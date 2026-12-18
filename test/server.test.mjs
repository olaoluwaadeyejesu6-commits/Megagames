import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "../server.mjs";

async function startTestServer(t) {
  const directory = await mkdtemp(join(tmpdir(), "megaplay-test-"));
  const server = createServer({ dataFile: join(directory, "store.json") });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  return base;
}

async function request(base, path, { method = "GET", body, cookie } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json", Origin: base } : {}),
      ...(cookie ? { Cookie: cookie } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const payload = await response.json();
  return { response, payload };
}

test("serves only the real game catalog and local app shell", async (t) => {
  const base = await startTestServer(t);
  const { response, payload } = await request(base, "/api/games");
  assert.equal(response.status, 200);
  assert.equal(payload.games.length, 5);
  assert.ok(payload.games.every((game) => game.renderer));
  assert.equal(payload.categories.length, 18);

  const page = await fetch(base);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /MegaPlay/);
  assert.match(html, /Privacy settings/);
  assert.doesNotMatch(html, /Sign in|Email address|Password/);
  const client = await fetch(`${base}/app.js?v=3`);
  assert.equal(client.status, 200);
  const clientSource = await client.text();
  assert.doesNotMatch(clientSource, /\/api\/login|\/api\/register|name="email"|name="password"/);
  const privacy = await fetch(`${base}/privacy.html`);
  assert.equal(privacy.status, 200);
  assert.match(await privacy.text(), /privacy notice/i);
  const terms = await fetch(`${base}/terms.html`);
  assert.equal(terms.status, 200);
  assert.match(await terms.text(), /terms of use/i);
});

test("registers securely, persists profile actions, and aggregates ratings", async (t) => {
  const base = await startTestServer(t);
  const registration = await request(base, "/api/register", {
    method: "POST",
    body: { username: "Player_1", email: "player@example.test", password: "a-secure-passphrase" }
  });
  assert.equal(registration.response.status, 201);
  assert.equal(registration.payload.user.email, "player@example.test");
  assert.equal("passwordHash" in registration.payload.user, false);
  assert.equal(registration.payload.user.privacyConsent, null);
  assert.match(registration.response.headers.get("set-cookie"), /HttpOnly/);
  const cookie = registration.response.headers.get("set-cookie").split(";")[0];

  const consent = await request(base, "/api/me/privacy", {
    method: "POST",
    body: { acceptPolicy: true, policyVersion: "2026-12-18", personalizedRecommendations: false },
    cookie
  });
  assert.equal(consent.response.status, 200);
  assert.equal(consent.payload.user.privacyConsent.personalizedRecommendations, false);

  const favorite = await request(base, "/api/me/favorites", {
    method: "POST", body: { gameId: "neon-snake" }, cookie
  });
  assert.deepEqual(favorite.payload.user.favorites, ["neon-snake"]);
  const history = await request(base, "/api/me/history", {
    method: "POST", body: { gameId: "neon-snake" }, cookie
  });
  assert.equal(history.payload.user.history[0].gameId, "neon-snake");
  const rating = await request(base, "/api/me/ratings", {
    method: "POST", body: { gameId: "neon-snake", rating: 5 }, cookie
  });
  assert.equal(rating.payload.user.ratings["neon-snake"], 5);
  const catalog = await request(base, "/api/games");
  const ratedGame = catalog.payload.games.find((game) => game.id === "neon-snake");
  assert.equal(ratedGame.rating, 5);
  assert.equal(ratedGame.ratingCount, 1);
  assert.equal(ratedGame.plays, 1);
});

test("requires current privacy acceptance before player data can be saved", async (t) => {
  const base = await startTestServer(t);
  const registration = await request(base, "/api/register", {
    method: "POST",
    body: { username: "PrivacyPlayer", email: "privacy@example.test", password: "a-secure-passphrase" }
  });
  const cookie = registration.response.headers.get("set-cookie").split(";")[0];

  const blocked = await request(base, "/api/me/history", {
    method: "POST", body: { gameId: "neon-snake" }, cookie
  });
  assert.equal(blocked.response.status, 403);

  const staleNotice = await request(base, "/api/me/privacy", {
    method: "POST",
    body: { acceptPolicy: true, policyVersion: "old-version", personalizedRecommendations: false },
    cookie
  });
  assert.equal(staleNotice.response.status, 400);

  const accepted = await request(base, "/api/me/privacy", {
    method: "POST",
    body: { acceptPolicy: true, policyVersion: "2026-12-18", personalizedRecommendations: false },
    cookie
  });
  assert.equal(accepted.response.status, 200);
  const acceptedAt = accepted.payload.user.privacyConsent.acceptedAt;

  const history = await request(base, "/api/me/history", {
    method: "POST", body: { gameId: "neon-snake" }, cookie
  });
  assert.equal(history.response.status, 200);

  const preferenceUpdate = await request(base, "/api/me/privacy", {
    method: "POST", body: { personalizedRecommendations: true }, cookie
  });
  assert.equal(preferenceUpdate.response.status, 200);
  assert.equal(preferenceUpdate.payload.user.privacyConsent.personalizedRecommendations, true);
  assert.equal(preferenceUpdate.payload.user.privacyConsent.acceptedAt, acceptedAt);
});

test("validates credentials, game IDs, and same-origin mutations", async (t) => {
  const base = await startTestServer(t);
  const shortPassword = await request(base, "/api/register", {
    method: "POST",
    body: { username: "Player", email: "player@example.test", password: "short" }
  });
  assert.equal(shortPassword.response.status, 400);

  const wrongOrigin = await fetch(`${base}/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://attacker.example" },
    body: JSON.stringify({ email: "player@example.test", password: "not-a-password" })
  });
  assert.equal(wrongOrigin.status, 403);

  const unauthenticated = await request(base, "/api/me/favorites", {
    method: "POST", body: { gameId: "not-a-game" }
  });
  assert.equal(unauthenticated.response.status, 401);
});
