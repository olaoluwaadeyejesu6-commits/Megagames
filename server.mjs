import { randomBytes, scrypt as scryptCallback, timingSafeEqual, randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { createServer as createHttpServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const scrypt = promisify(scryptCallback);
const root = fileURLToPath(new URL(".", import.meta.url));
const publicRoot = resolve(root, "public");
const SESSION_COOKIE = "megaplay_session";
const SESSION_MAX_AGE = 7 * 24 * 60 * 60;
const MAX_BODY_BYTES = 16 * 1024;
const PRIVACY_POLICY_VERSION = "2026-12-18";
const CATEGORIES = [
  "Action", "Adventure", "Racing", "Football", "Basketball", "Fighting",
  "Shooting", "Puzzle", "Brain", "Strategy", "Multiplayer", "Sports",
  "Arcade", "Horror", "Simulation", "3D", "Classic", "Kids"
];

export const games = [
  {
    id: "neon-snake", title: "Neon Snake", category: "Arcade", categories: ["Arcade", "Classic", "Kids"],
    description: "A quick, glowing twist on the arcade classic. Eat, grow, and beat your best.", renderer: "snake",
    players: "1 player", accent: "mint", icon: "↗", featured: true, added: "2026-12-10"
  },
  {
    id: "flip-frenzy", title: "Flip Frenzy", category: "Brain", categories: ["Brain", "Puzzle", "Kids"],
    description: "Flip the cards, find every pair, and see how sharp your memory is.", renderer: "memory",
    players: "1 player", accent: "violet", icon: "◈", added: "2026-12-08"
  },
  {
    id: "merge-2048", title: "Merge 2048", category: "Puzzle", categories: ["Puzzle", "Brain", "Classic"],
    description: "Slide matching tiles together and keep the board alive as long as you can.", renderer: "2048",
    players: "1 player", accent: "amber", icon: "▦", added: "2026-12-06"
  },
  {
    id: "tic-tac-toe", title: "Tic-Tac-Toe", category: "Strategy", categories: ["Strategy", "Multiplayer", "Classic", "Kids"],
    description: "A pocket-sized strategy showdown. Challenge a friend on the same screen.", renderer: "tic-tac-toe",
    players: "2 players", accent: "blue", icon: "×", added: "2026-12-04"
  },
  {
    id: "pixel-breaker", title: "Pixel Breaker", category: "Action", categories: ["Action", "Arcade", "Classic"],
    description: "Keep the ball in play, clear the bricks, and chase a new high score.", renderer: "breakout",
    players: "1 player", accent: "pink", icon: "▰", added: "2026-12-02"
  }
];

function jsonResponse(response, status, payload, headers = {}) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...headers });
  response.end(JSON.stringify(payload));
}

function safeUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    favorites: user.favorites,
    history: user.history,
    ratings: user.ratings,
    privacyConsent: user.privacyConsent || null
  };
}

async function readBody(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error("Request body is too large.");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.status = 400;
    throw error;
  }
}

function getCookie(request, name) {
  const cookies = request.headers.cookie || "";
  const entry = cookies.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : null;
}

function validMutationOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

function validPassword(password) {
  return typeof password === "string" && password.length >= 10 && password.length <= 128;
}

export function createServer({ dataFile = resolve(root, "data", "store.json"), secureCookies = false } = {}) {
  const sessions = new Map();
  let storePromise;

  async function getStore() {
    if (!storePromise) {
      storePromise = (async () => {
        await mkdir(resolve(dataFile, ".."), { recursive: true });
        try {
          const parsed = JSON.parse(await readFile(dataFile, "utf8"));
          if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.users)) {
            throw new Error("The user database has an invalid format.");
          }
          return parsed;
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
          return { users: [] };
        }
      })();
    }
    return storePromise;
  }

  async function getGames() {
    const catalogFile = resolve(root, "data", "games.json");
    try {
      const catalog = JSON.parse(await readFile(catalogFile, "utf8"));
      if (!Array.isArray(catalog)) throw new Error("The game catalog must be a JSON array.");
      const seen = new Set();
      for (const game of catalog) {
        if (!game || !/^[a-z0-9-]{2,60}$/.test(game.id || "") || seen.has(game.id) ||
            typeof game.title !== "string" || !game.title.trim() ||
            game.title.length > 100 ||
            typeof game.description !== "string" || !game.description.trim() ||
            game.description.length > 500 ||
            !CATEGORIES.includes(game.category) || !Array.isArray(game.categories) ||
            !game.categories.length || game.categories.some((category) => !CATEGORIES.includes(category)) ||
            !["snake", "memory", "2048", "tic-tac-toe", "breakout"].includes(game.renderer) ||
            !["mint", "violet", "amber", "blue", "pink"].includes(game.accent) ||
            typeof game.icon !== "string" || !game.icon ||
            typeof game.players !== "string" || !game.players ||
            typeof game.added !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(game.added)) {
          throw new Error(`Invalid or unsupported game entry in ${catalogFile}.`);
        }
        seen.add(game.id);
      }
      return catalog;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await mkdir(resolve(catalogFile, ".."), { recursive: true });
      try {
        await writeFile(catalogFile, `${JSON.stringify(games, null, 2)}\n`, { flag: "wx" });
      } catch (writeError) {
        if (writeError.code !== "EEXIST") throw writeError;
        return JSON.parse(await readFile(catalogFile, "utf8"));
      }
      return games;
    }
  }

  async function saveStore(store) {
    await writeFile(dataFile, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 });
  }

  function sessionCookie(token, maxAge = SESSION_MAX_AGE) {
    return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secureCookies ? "; Secure" : ""}`;
  }

  const server = createHttpServer(async (request, response) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    response.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");

    try {
      const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
      if (url.pathname.startsWith("/api/") && !validMutationOrigin(request) && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
        jsonResponse(response, 403, { error: "Request origin is not allowed." });
        return;
      }

      if (url.pathname === "/api/games" && request.method === "GET") {
        const [store, sourceGames] = await Promise.all([getStore(), getGames()]);
        const catalog = sourceGames.map((game) => {
          const ratings = store.users.map((user) => user.ratings?.[game.id]).filter(Number.isInteger);
          const average = ratings.length ? ratings.reduce((sum, score) => sum + score, 0) / ratings.length : 0;
          const plays = store.users.reduce((sum, user) => sum + (user.history || []).filter((entry) => entry.gameId === game.id).length, 0);
          return { ...game, rating: Number(average.toFixed(1)), ratingCount: ratings.length, plays };
        });
        jsonResponse(response, 200, { games: catalog, categories: CATEGORIES });
        return;
      }

      if (url.pathname === "/api/register" && request.method === "POST") {
        const body = await readBody(request);
        const username = typeof body.username === "string" ? body.username.trim() : "";
        const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
        if (!/^[\p{L}\p{N}_-]{2,20}$/u.test(username)) {
          jsonResponse(response, 400, { error: "Choose a username with 2–20 letters, numbers, underscores, or hyphens." });
          return;
        }
        if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          jsonResponse(response, 400, { error: "Enter a valid email address." });
          return;
        }
        if (!validPassword(body.password)) {
          jsonResponse(response, 400, { error: "Your password must be between 10 and 128 characters." });
          return;
        }
        const store = await getStore();
        if (store.users.some((user) => user.email === email || user.username.toLowerCase() === username.toLowerCase())) {
          jsonResponse(response, 409, { error: "That email or username is already registered." });
          return;
        }
        const salt = randomBytes(16).toString("hex");
        const passwordHash = (await scrypt(body.password, salt, 64)).toString("hex");
        const user = { id: randomUUID(), username, email, salt, passwordHash, favorites: [], history: [], ratings: {}, privacyConsent: null };
        store.users.push(user);
        await saveStore(store);
        const token = randomBytes(32).toString("hex");
        sessions.set(token, user.id);
        jsonResponse(response, 201, { user: safeUser(user) }, { "Set-Cookie": sessionCookie(token) });
        return;
      }

      if (url.pathname === "/api/login" && request.method === "POST") {
        const body = await readBody(request);
        const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
        const store = await getStore();
        const user = store.users.find((item) => item.email === email);
        if (!user || typeof body.password !== "string" || body.password.length > 128) {
          jsonResponse(response, 401, { error: "Email or password is incorrect." });
          return;
        }
        const attempted = await scrypt(body.password, user.salt, 64);
        const expected = Buffer.from(user.passwordHash, "hex");
        if (attempted.length !== expected.length || !timingSafeEqual(attempted, expected)) {
          jsonResponse(response, 401, { error: "Email or password is incorrect." });
          return;
        }
        const token = randomBytes(32).toString("hex");
        sessions.set(token, user.id);
        jsonResponse(response, 200, { user: safeUser(user) }, { "Set-Cookie": sessionCookie(token) });
        return;
      }

      if (url.pathname === "/api/logout" && request.method === "POST") {
        const token = getCookie(request, SESSION_COOKIE);
        if (token) sessions.delete(token);
        jsonResponse(response, 200, { ok: true }, { "Set-Cookie": sessionCookie("", 0) });
        return;
      }

      if (url.pathname === "/api/me" && request.method === "GET") {
        const userId = sessions.get(getCookie(request, SESSION_COOKIE));
        if (!userId) {
          jsonResponse(response, 200, { user: null });
          return;
        }
        const store = await getStore();
        const user = store.users.find((item) => item.id === userId);
        jsonResponse(response, 200, { user: user ? safeUser(user) : null });
        return;
      }

      if (url.pathname === "/api/me/privacy" && request.method === "POST") {
        const userId = sessions.get(getCookie(request, SESSION_COOKIE));
        if (!userId) {
          jsonResponse(response, 401, { error: "Sign in to save your privacy choices." });
          return;
        }
        const body = await readBody(request);
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          jsonResponse(response, 400, { error: "Privacy choices must be sent as a JSON object." });
          return;
        }
        const store = await getStore();
        const user = store.users.find((item) => item.id === userId);
        if (!user) {
          jsonResponse(response, 401, { error: "Your session has expired. Please sign in again." });
          return;
        }
        if (typeof body.personalizedRecommendations !== "boolean") {
          jsonResponse(response, 400, { error: "Choose whether to allow personalized recommendations." });
          return;
        }
        const isFirstConsent = user.privacyConsent?.policyVersion !== PRIVACY_POLICY_VERSION;
        if (isFirstConsent && (body.acceptPolicy !== true || body.policyVersion !== PRIVACY_POLICY_VERSION)) {
          jsonResponse(response, 400, { error: "Review and accept the current privacy notice and terms before playing." });
          return;
        }
        user.privacyConsent = {
          policyVersion: PRIVACY_POLICY_VERSION,
          acceptedAt: isFirstConsent ? new Date().toISOString() : user.privacyConsent.acceptedAt,
          personalizedRecommendations: body.personalizedRecommendations
        };
        await saveStore(store);
        jsonResponse(response, 200, { user: safeUser(user) });
        return;
      }

      const actionMatch = url.pathname.match(/^\/api\/me\/(favorites|history|ratings)$/);
      if (actionMatch && request.method === "POST") {
        const userId = sessions.get(getCookie(request, SESSION_COOKIE));
        if (!userId) {
          jsonResponse(response, 401, { error: "Sign in to save your games." });
          return;
        }
        const body = await readBody(request);
        const [store, catalog] = await Promise.all([getStore(), getGames()]);
        const user = store.users.find((item) => item.id === userId);
        if (!user) {
          jsonResponse(response, 401, { error: "Your session has expired. Please sign in again." });
          return;
        }
        if (user.privacyConsent?.policyVersion !== PRIVACY_POLICY_VERSION) {
          jsonResponse(response, 403, { error: "Review and accept the privacy notice and terms before saving player data or playing." });
          return;
        }
        if (actionMatch[1] === "favorites") {
          if (!catalog.some((game) => game.id === body.gameId)) {
            jsonResponse(response, 404, { error: "Game not found." });
            return;
          }
          user.favorites = user.favorites || [];
          user.favorites = user.favorites.includes(body.gameId)
            ? user.favorites.filter((id) => id !== body.gameId)
            : [...user.favorites, body.gameId];
        } else if (actionMatch[1] === "history") {
          if (!catalog.some((game) => game.id === body.gameId)) {
            jsonResponse(response, 404, { error: "Game not found." });
            return;
          }
          user.history = user.history || [];
          user.history.unshift({ gameId: body.gameId, playedAt: new Date().toISOString() });
          user.history = user.history.slice(0, 100);
        } else {
          if (!catalog.some((game) => game.id === body.gameId) || !Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5) {
            jsonResponse(response, 400, { error: "Choose a rating from 1 to 5 for a valid game." });
            return;
          }
          user.ratings = user.ratings || {};
          user.ratings[body.gameId] = body.rating;
        }
        await saveStore(store);
        jsonResponse(response, 200, { user: safeUser(user) });
        return;
      }

      if (request.method !== "GET" && request.method !== "HEAD") {
        jsonResponse(response, 404, { error: "Not found." });
        return;
      }
      const requestedPath = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
      const filePath = resolve(publicRoot, `.${requestedPath}`);
      if (filePath !== publicRoot && !filePath.startsWith(`${publicRoot}${sep}`)) {
        jsonResponse(response, 404, { error: "Not found." });
        return;
      }
      let contents;
      try {
        contents = await readFile(filePath);
      } catch {
        jsonResponse(response, 404, { error: "Not found." });
        return;
      }
      const types = {
        ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml",
        ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp"
      };
      response.writeHead(200, {
        "Content-Type": types[extname(filePath)] || "application/octet-stream",
        "Cache-Control": filePath.endsWith(".html") ? "no-cache" : "public, max-age=3600"
      });
      response.end(request.method === "HEAD" ? undefined : contents);
    } catch (error) {
      if (response.headersSent) {
        response.destroy(error);
        return;
      }
      const status = error.status || 500;
      if (status === 500) console.error("Request failed:", error);
      jsonResponse(response, status, { error: status === 500 ? "Something went wrong. Please try again." : error.message });
    }
  });

  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT) || 3000;
  const server = createServer({ secureCookies: process.env.NODE_ENV === "production" });
  server.listen(port, () => console.log(`MegaPlay is running at http://localhost:${port}`));
}
