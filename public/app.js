const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const main = $("#main-content");
const categoryNav = $("#category-nav");
const accountDialog = $("#account-dialog");
const gameDialog = $("#game-dialog");
const privacyPolicyVersion = "2026-12-18";

const CATEGORY_SYMBOLS = {
  Action: "✦", Adventure: "⌁", Racing: "⌁", Football: "⚽", Basketball: "◉",
  Fighting: "⚔", Shooting: "◎", Puzzle: "▦", Brain: "◈", Strategy: "♟",
  Multiplayer: "♧", Sports: "⌁", Arcade: "▱", Horror: "☾", Simulation: "⌘",
  "3D": "◇", Classic: "▣", Kids: "✿"
};
const DEFAULT_CATEGORIES = Object.keys(CATEGORY_SYMBOLS);
const ART_CLASS = { mint: "art-mint", violet: "art-violet", amber: "art-amber", blue: "art-blue", pink: "art-pink" };
const localKey = "megaplay-guest";
let games = [];
let categories = DEFAULT_CATEGORIES;
let user = null;
let guest = { favorites: [], history: [], ratings: {} };
let currentView = "home";
let selectedCategory = "";
let accountMode = "login";
let activeGame = null;
let cleanupGame = null;
let pendingGameId = null;
let searchQuery = "";
let sortMode = "popular";
let toastTimer;

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function loadGuest() {
  try {
    const saved = JSON.parse(localStorage.getItem(localKey) || "{}");
    guest = {
      favorites: Array.isArray(saved.favorites) ? saved.favorites : [],
      history: Array.isArray(saved.history) ? saved.history : [],
      ratings: saved.ratings && typeof saved.ratings === "object" ? saved.ratings : {}
    };
  } catch {
    guest = { favorites: [], history: [], ratings: {} };
  }
}

function saveGuest() {
  try {
    localStorage.setItem(localKey, JSON.stringify(guest));
  } catch {
    showToast("Browser storage is unavailable. Your guest activity may not be saved.", true);
  }
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers },
    credentials: "same-origin"
  });
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("The server returned an unreadable response.");
  }
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
  return payload;
}

function showToast(message, isError = false) {
  const node = document.createElement("div");
  node.className = `toast${isError ? " error" : ""}`;
  node.textContent = message;
  $("#toast-region").append(node);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => node.remove(), 3400);
}

function currentFavorites() {
  return user ? user.favorites || [] : guest.favorites;
}
function currentHistory() {
  return user ? user.history || [] : guest.history;
}
function currentRatings() {
  return user ? user.ratings || {} : guest.ratings;
}

function renderAccountButton() {
  const label = $("#account-label");
  const avatar = $("#account-avatar");
  label.textContent = user ? user.username : "Sign in";
  avatar.textContent = user ? user.username.slice(0, 1).toUpperCase() : "↗";
  $("#profile-shortcut-label").textContent = user ? "Your profile" : "Sign in";
}

function gameById(id) {
  return games.find((game) => game.id === id);
}

function gameCard(game) {
  const favorite = currentFavorites().includes(game.id);
  const rating = Number(game.rating || 0);
  const userRating = currentRatings()[game.id];
  return `<article class="game-card">
    <div class="game-art ${ART_CLASS[game.accent] || "art-mint"}">
      <span class="card-tag">${escapeHTML(game.category)}</span>
      <button class="favorite-toggle${favorite ? " is-favorite" : ""}" data-favorite="${escapeHTML(game.id)}" aria-label="${favorite ? "Remove from" : "Add to"} favorites" aria-pressed="${favorite}">${favorite ? "♥" : "♡"}</button>
      <button class="art-play" data-play="${escapeHTML(game.id)}" aria-label="Play ${escapeHTML(game.title)}">
        <span class="art-icon" aria-hidden="true">${escapeHTML(game.icon)}</span>
        <span class="play-hover" aria-hidden="true">▶</span>
      </button>
    </div>
    <div class="card-info">
      <div class="card-title-line"><h3>${escapeHTML(game.title)}</h3><span class="card-rating">${rating ? `★ ${rating.toFixed(1)}` : "★ New"}</span></div>
      <p>${escapeHTML(game.description)}</p>
      <div class="card-meta"><span>${escapeHTML(game.players)}${userRating ? " · Rated" : ""}</span><button class="text-button play-link" data-play="${escapeHTML(game.id)}">Play now&nbsp; ↗</button></div>
    </div>
  </article>`;
}

function filteredGames(list = games) {
  let result = [...list];
  if (selectedCategory) result = result.filter((game) => game.categories.includes(selectedCategory));
  if (searchQuery) {
    const query = searchQuery.toLowerCase();
    result = result.filter((game) =>
      [game.title, game.category, game.description, ...game.categories].some((value) => value.toLowerCase().includes(query))
    );
  }
  if (sortMode === "rating") result.sort((a, b) => b.rating - a.rating || b.plays - a.plays);
  else if (sortMode === "newest") result.sort((a, b) => b.added.localeCompare(a.added));
  else result.sort((a, b) => b.plays - a.plays || b.added.localeCompare(a.added));
  return result;
}

function section(title, description, list, action = "") {
  if (!list.length) return "";
  return `<section class="section">
    <div class="section-heading"><div><h2>${title}</h2><p>${description}</p></div>${action ? `<button class="text-button" data-view="discover">${action} &nbsp;→</button>` : ""}</div>
    <div class="game-grid">${list.map(gameCard).join("")}</div>
  </section>`;
}

function emptyState(title, message, icon = "✦") {
  return `<div class="empty-state"><span class="empty-icon">${icon}</span><strong>${title}</strong><p>${message}</p></div>`;
}

function renderCategoryNav() {
  const counts = Object.fromEntries(categories.map((category) => [category, games.filter((game) => game.categories.includes(category)).length]));
  categoryNav.innerHTML = categories.map((category) => {
    const count = counts[category] || 0;
    return `<button class="category-link" data-category="${escapeHTML(category)}" ${count ? "" : "disabled"} title="${count ? `Browse ${category} games` : `No ${category.toLowerCase()} games yet`}>
      <span class="category-symbol">${CATEGORY_SYMBOLS[category] || "◇"}</span>${escapeHTML(category)}<span class="category-count">${count || "—"}</span>
    </button>`;
  }).join("");
}

function setView(view, category = "") {
  currentView = view;
  selectedCategory = category;
  searchQuery = "";
  $("#search-input").value = "";
  $$(".nav-link[data-view]").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  const label = category || ({
    home: "Home", discover: "Discover", favorites: "My favorites", recent: "Recently played"
  })[view] || "Home";
  $("#breadcrumb-current").textContent = label;
  renderMain();
  $("#sidebar").classList.remove("open");
  $("#sidebar-scrim").classList.remove("visible");
  main.focus({ preventScroll: true });
}

function renderCategoryChips() {
  return `<div class="category-chips">${categories.map((category) => {
    const count = games.filter((game) => game.categories.includes(category)).length;
    return `<button class="category-chip${selectedCategory === category ? " selected" : ""}" data-category="${escapeHTML(category)}" ${count ? "" : "disabled"}>${CATEGORY_SYMBOLS[category] || "◇"} ${escapeHTML(category)} <span>${count || "0"}</span></button>`;
  }).join("")}</div>`;
}

function renderHome() {
  const visible = filteredGames();
  if (searchQuery) {
    return `<div class="page-heading"><div><span class="eyebrow">GAME SEARCH</span><h1>Search results</h1><p>${visible.length} playable ${visible.length === 1 ? "game" : "games"} found for “${escapeHTML(searchQuery)}”.</p></div></div>
      ${visible.length ? `<div class="game-grid">${visible.map(gameCard).join("")}</div>` : emptyState("No games found", "Try another title or category. We only show games that are playable right now.", "⌕")}`;
  }
  const featured = gameById("neon-snake") || games[0];
  const recentIds = currentHistory().map((entry) => entry.gameId);
  const recentUnique = [...new Set(recentIds)].map(gameById).filter(Boolean).slice(0, 4);
  const trending = [...games].sort((a, b) => b.plays - a.plays || b.added.localeCompare(a.added)).slice(0, 4);
  const personalized = user?.privacyConsent?.personalizedRecommendations === true;
  const preferenceIds = personalized ? [...new Set([...recentIds, ...currentFavorites()])] : [];
  const preferredCategories = new Set(preferenceIds.flatMap((id) => gameById(id)?.categories || []));
  const recommended = [...games]
    .filter((game) => !recentIds.includes(game.id))
    .sort((a, b) =>
      Number(preferredCategories.has(b.category)) - Number(preferredCategories.has(a.category)) ||
      b.rating - a.rating || b.plays - a.plays || b.added.localeCompare(a.added)
    ).slice(0, 3);
  const newGames = [...games].sort((a, b) => b.added.localeCompare(a.added)).slice(0, 4);
  const chips = categories.filter((category) => games.some((game) => game.categories.includes(category)));
  return `<section class="hero">
      <div class="hero-copy"><span class="eyebrow">YOUR NEXT FAVORITE IS HERE</span>
        <h1>Press play.<br><span>Find your fun.</span></h1>
        <p>Original, free-to-play games. No downloads, no waiting — just a good time in your browser.</p>
        <div class="hero-actions"><button class="button-primary" data-play="${escapeHTML(featured.id)}">▶ &nbsp; Play ${escapeHTML(featured.title)}</button><button class="button-secondary" data-view="discover">Explore games &nbsp;→</button></div>
      </div>
      <button class="hero-game-art" data-play="${escapeHTML(featured.id)}" aria-label="Play ${escapeHTML(featured.title)}"><span>${escapeHTML(featured.icon)}</span></button>
      <div class="hero-bottom" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    </section>
    <section class="section"><div class="section-heading"><div><h2>Find your kind of fun</h2><p>Pick a mood and jump straight in.</p></div></div>${renderCategoryChips()}</section>
    ${section("Most played", "The games players are coming back to.", trending, "See all")}
    ${recentUnique.length ? section("Pick up where you left off", "Your recent games are right here.", recentUnique) : ""}
    ${section("Recommended for you", personalized && preferredCategories.size ? "Picked from the games and genres you enjoy." : "Popular picks to get you started.", recommended)}
    ${section("Freshly added", "New little worlds to explore.", newGames, "Explore all")}
    ${section("All games", `${games.length} original games, all free to play.`, visible)}
    <p class="catalog-note">We only list games that work here today. More original games are in the works.</p>`;
}

function renderDiscover() {
  const visible = filteredGames();
  const title = selectedCategory || "Discover games";
  const description = selectedCategory
    ? `${visible.length} playable ${selectedCategory.toLowerCase()} ${visible.length === 1 ? "game" : "games"} in the collection.`
    : `${games.length} original browser games, ready to play.`;
  return `<div class="page-heading"><div><span class="eyebrow">THE PLAYROOM</span><h1>${escapeHTML(title)}</h1><p>${description}${searchQuery ? ` Matching “${escapeHTML(searchQuery)}”.` : ""}</p></div>
    <select class="filter-select" id="sort-select" aria-label="Sort games">
      <option value="popular" ${sortMode === "popular" ? "selected" : ""}>Most popular</option>
      <option value="newest" ${sortMode === "newest" ? "selected" : ""}>Recently added</option>
      <option value="rating" ${sortMode === "rating" ? "selected" : ""}>Top rated</option>
    </select></div>
    ${selectedCategory ? `<button class="text-button clear-filter" data-view="discover">← All categories</button>` : renderCategoryChips()}
    <section class="section">${visible.length ? `<div class="game-grid">${visible.map(gameCard).join("")}</div>` : emptyState("Nothing in this category just yet", "We keep categories visible as the collection grows. For now, try a category with games available.", "◇")}</section>`;
}

function renderCollection(view) {
  const history = currentHistory();
  const ids = view === "favorites" ? currentFavorites() : [...new Set(history.map((entry) => entry.gameId))];
  const list = ids.map(gameById).filter(Boolean);
  const title = view === "favorites" ? "My favorites" : "Recently played";
  const desc = view === "favorites" ? "Your personal little hall of fame." : "A shortcut back to the fun.";
  return `<div class="page-heading"><div><span class="eyebrow">YOUR LIBRARY</span><h1>${title}</h1><p>${desc}</p></div></div>
    ${list.length ? `<div class="game-grid">${list.map(gameCard).join("")}</div>` : emptyState(
      view === "favorites" ? "Save the ones you love" : "Your next favorite is one play away",
      view === "favorites" ? "Tap the heart on any game to keep it close." : "Start a game and it will show up here next time.",
      view === "favorites" ? "♡" : "◷"
    )}`;
}

function renderMain() {
  if (!games.length) return;
  if (currentView === "home") main.innerHTML = renderHome();
  else if (currentView === "discover") main.innerHTML = renderDiscover();
  else main.innerHTML = renderCollection(currentView);
  const sortSelect = $("#sort-select");
  if (sortSelect) sortSelect.addEventListener("change", () => { sortMode = sortSelect.value; renderMain(); });
}

function updateUser(userData) {
  user = userData;
  renderAccountButton();
  renderMain();
}

async function toggleFavorite(gameId) {
  try {
    if (user) {
      const result = await api("/api/me/favorites", { method: "POST", body: JSON.stringify({ gameId }) });
      updateUser(result.user);
    } else {
      guest.favorites = guest.favorites.includes(gameId)
        ? guest.favorites.filter((id) => id !== gameId) : [...guest.favorites, gameId];
      saveGuest();
      renderMain();
    }
    if (activeGame?.id === gameId) updateGameFavorite();
  } catch (error) {
    showToast(error.message, true);
  }
}

async function recordPlay(gameId) {
  try {
    if (user) {
      const result = await api("/api/me/history", { method: "POST", body: JSON.stringify({ gameId }) });
      user = result.user;
    } else {
      guest.history.unshift({ gameId, playedAt: new Date().toISOString() });
      guest.history = guest.history.slice(0, 100);
      saveGuest();
    }
    const game = gameById(gameId);
    if (game) game.plays += 1;
    renderMain();
  } catch (error) {
    showToast(error.message, true);
  }
}

function hasCurrentPrivacyConsent() {
  return user?.privacyConsent?.policyVersion === privacyPolicyVersion;
}

function openGame(gameId) {
  const game = gameById(gameId);
  if (!game) return;
  if (!user) {
    pendingGameId = gameId;
    openAccount("login");
    showToast("Sign in or create a free account before playing.");
    return;
  }
  if (!hasCurrentPrivacyConsent()) {
    pendingGameId = gameId;
    openAccount("privacy-required");
    return;
  }
  if (cleanupGame) cleanupGame();
  activeGame = game;
  $("#game-title").textContent = game.title;
  $("#game-category-label").textContent = `MEGAPLAY ORIGINAL  ·  ${game.category.toUpperCase()}`;
  $("#game-toolbar").classList.add("instructions-mode");
  $("#rating-control").hidden = true;
  showGameInstructions(game);
  $("#game-description-label").textContent = "Review the instructions, then choose Start game.";
  $("#rating-stars").innerHTML = [1, 2, 3, 4, 5].map((score) =>
    `<button class="star-button${currentRatings()[game.id] >= score ? " selected" : ""}" data-rating="${score}" aria-label="Rate ${score} out of 5" title="${score} out of 5">★</button>`
  ).join("");
  updateGameFavorite();
  gameDialog.showModal();
}

function showGameInstructions(game) {
  const instructions = {
    snake: {
      objective: "Eat the glowing dots to grow and earn points. Avoid the walls and your own tail.",
      controls: ["Keyboard: Arrow keys or W A S D", "Touch: use the directional buttons below the board", "Pause or restart with the game controls"]
    },
    memory: {
      objective: "Find all eight matching pairs. Flip two cards per turn and remember where each symbol is.",
      controls: ["Mouse or touch: tap two cards to reveal them", "Match every pair in as few turns as you can", "Shuffle cards to start a fresh round"]
    },
    "2048": {
      objective: "Slide equal-numbered tiles together. Keep the board open and try to create the 2048 tile.",
      controls: ["Keyboard: Arrow keys", "Touch: swipe up, down, left, or right on the board", "New game resets the board"]
    },
    "tic-tac-toe": {
      objective: "Take turns with a friend on the same screen. Be the first player to line up three marks.",
      controls: ["Tap or click an empty square to place your mark", "X takes the first turn; O follows", "Play again starts a new match"]
    },
    breakout: {
      objective: "Bounce the ball off your paddle to clear every brick. Keep the ball in play; you have three lives.",
      controls: ["Keyboard: Arrow keys or A and D", "Touch: use the arrow buttons or drag on the board", "New game resets the bricks and score"]
    }
  };
  const guide = instructions[game.renderer];
  if (!guide) {
    showToast("Instructions for this game are not available.", true);
    return;
  }
  $("#game-toolbar").classList.add("instructions-mode");
  $("#rating-control").hidden = true;
  $("#game-stage").innerHTML = `<section class="game-instructions">
    <span class="instruction-icon" aria-hidden="true">${escapeHTML(game.icon)}</span>
    <span class="eyebrow">HOW TO PLAY</span>
    <h3>${escapeHTML(game.title)}</h3>
    <p class="instruction-objective">${escapeHTML(guide.objective)}</p>
    <ul class="instruction-controls">${guide.controls.map((item) => `<li>${escapeHTML(item)}</li>`).join("")}</ul>
    <button class="button-primary" id="start-game-button">I understand — start game</button>
  </section>`;
}

function beginGame() {
  if (!activeGame || !user || !hasCurrentPrivacyConsent()) {
    if (activeGame) openGame(activeGame.id);
    return;
  }
  const game = activeGame;
  $("#game-toolbar").classList.remove("instructions-mode");
  $("#rating-control").hidden = false;
  $("#rating-control").querySelector("span").textContent = "Your rating";
  cleanupGame = startGame(game);
  void recordPlay(game.id);
}

function updateGameFavorite() {
  const button = $("#game-favorite");
  const isFavorite = activeGame && currentFavorites().includes(activeGame.id);
  button.classList.toggle("is-favorite", Boolean(isFavorite));
  button.textContent = isFavorite ? "♥" : "♡";
  button.setAttribute("aria-label", isFavorite ? "Remove from favorites" : "Add to favorites");
}

async function rateGame(score) {
  if (!activeGame) return;
  if (!user) {
    showToast("Sign in to save your ratings. Guest favorites and history stay in this browser.");
    openAccount("login");
    return;
  }
  try {
    const result = await api("/api/me/ratings", {
      method: "POST",
      body: JSON.stringify({ gameId: activeGame.id, rating: score })
    });
    updateUser(result.user);
    const refreshed = await api("/api/games");
    games = refreshed.games;
    renderMain();
    activeGame = gameById(activeGame.id) || activeGame;
    $("#rating-stars").innerHTML = [1, 2, 3, 4, 5].map((value) =>
      `<button class="star-button${score >= value ? " selected" : ""}" data-rating="${value}" aria-label="Rate ${value} out of 5" title="${value} out of 5">★</button>`
    ).join("");
    showToast("Thanks for rating this game!");
  } catch (error) {
    showToast(error.message, true);
  }
}

function openAccount(mode = "login") {
  accountMode = user && !hasCurrentPrivacyConsent() && mode !== "privacy-required"
    ? "privacy-required" : mode;
  renderAccountDialog();
  accountDialog.showModal();
}

function renderAccountDialog(errorMessage = "") {
  const content = $("#account-dialog-content");
  if (user) {
    if (accountMode === "privacy-required" || accountMode === "privacy-settings") {
      const required = accountMode === "privacy-required";
      accountDialog.classList.toggle("required-consent", required);
      content.innerHTML = `<span class="account-kicker">${required ? "BEFORE YOU PLAY" : "PRIVACY SETTINGS"}</span>
        <h2 id="account-dialog-title">${required ? "Your choices matter." : "Your privacy choices"}</h2>
        <p class="account-intro">MegaPlay uses essential account data to provide sign-in, save your favorites and game history, and keep the service working. We do not use advertising or third-party analytics trackers.</p>
        <div class="privacy-links"><a href="/privacy.html" target="_blank" rel="noopener noreferrer">Read the privacy notice</a><a href="/terms.html" target="_blank" rel="noopener noreferrer">Read the terms</a></div>
        ${required ? `<label class="privacy-required-choice"><input type="checkbox" id="accept-privacy"><span>I have read the privacy notice and terms and agree to the essential processing needed to provide my account and game features.</span></label>` : ""}
        <label class="privacy-optional-choice"><input type="checkbox" id="personalized-recommendations" ${user.privacyConsent?.personalizedRecommendations ? "checked" : ""}><span><strong>Personalized recommendations</strong><small>Use my saved favorites and game history to suggest games. Optional; you can change this anytime.</small></span></label>
        <p class="form-error" id="privacy-error" role="alert">${escapeHTML(errorMessage)}</p>
        <button class="button-primary" id="save-privacy-button" ${required ? "disabled" : ""}>${required ? "Accept and continue" : "Save privacy choices"} &nbsp; →</button>
        ${required ? `<button class="text-button privacy-signout" id="privacy-signout">Sign out instead</button>` : ""}`;
      const acceptance = $("#accept-privacy");
      acceptance?.addEventListener("change", () => { $("#save-privacy-button").disabled = !acceptance.checked; });
      $("#save-privacy-button").addEventListener("click", submitPrivacyChoices);
      $("#privacy-signout")?.addEventListener("click", signOut);
      return;
    }
    accountDialog.classList.remove("required-consent");
    const history = currentHistory();
    const uniqueGames = new Set(history.map((entry) => entry.gameId));
    const playedToday = history.some((entry) => new Date(entry.playedAt).toDateString() === new Date().toDateString());
    const firstPlay = history.length > 0;
    const threeGames = uniqueGames.size >= 3;
    const collector = games.length > 0 && uniqueGames.size >= games.length;
    const achievements = [
      [firstPlay, "✦ First steps"],
      [threeGames, "◈ Curious explorer"],
      [collector, "▣ Game collector"]
    ];
    content.innerHTML = `<span class="account-kicker">PLAYER PROFILE</span>
      <div class="profile-header"><span class="profile-avatar">${escapeHTML(user.username.slice(0, 1).toUpperCase())}</span><div><h2 id="account-dialog-title">${escapeHTML(user.username)}</h2><p>${escapeHTML(user.email)}</p></div></div>
      <div class="profile-stats"><div class="profile-stat"><strong>${history.length}</strong><span>Games played</span></div><div class="profile-stat"><strong>${currentFavorites().length}</strong><span>Favorites</span></div><div class="profile-stat"><strong>${uniqueGames.size}</strong><span>Different games</span></div></div>
      <section class="profile-block"><h3>Daily challenge</h3><div class="challenge-card"><strong>Play a game today</strong><p>${playedToday ? "Challenge complete — nice work. Come back tomorrow for another." : "Play any game today to keep your streak alive."}</p><div class="progress-track"><div class="progress-fill${playedToday ? " complete" : ""}"></div></div></div></section>
      <section class="profile-block"><h3>Achievements</h3><div class="achievement-list">${achievements.map(([unlocked, label]) => `<span class="achievement${unlocked ? "" : " locked"}">${unlocked ? "✓ " : "◇ "}${label}</span>`).join("")}</div></section>
      <button class="button-secondary privacy-settings-button" id="privacy-settings">Privacy settings</button>
      <button class="button-secondary logout-button" id="logout-button">Sign out</button>`;
    return;
  }

  const registering = accountMode === "register";
  accountDialog.classList.remove("required-consent");
  content.innerHTML = `<span class="account-kicker">YOUR MEGAPLAY ACCOUNT</span>
    <h2 id="account-dialog-title">${registering ? "Make it yours." : "Welcome back."}</h2>
    <p class="account-intro">${registering ? "Create a free account to keep your favorites, game history, ratings, and achievements across visits." : "Sign in to bring your favorites, game history, and achievements with you."}</p>
    <form class="account-form" id="account-form" novalidate>
      ${registering ? `<div class="form-field"><label for="username">Username</label><input id="username" name="username" autocomplete="username" minlength="2" maxlength="20" required><span class="form-help">2–20 letters, numbers, underscores, or hyphens.</span></div>` : ""}
      <div class="form-field"><label for="email">Email address</label><input id="email" name="email" type="email" autocomplete="email" maxlength="254" required></div>
      <div class="form-field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="${registering ? "new-password" : "current-password"}" minlength="${registering ? "10" : "1"}" maxlength="128" required>${registering ? `<span class="form-help">Use at least 10 characters.</span>` : ""}</div>
      <p class="form-error" id="form-error" role="alert">${escapeHTML(errorMessage)}</p>
      <button class="button-primary" type="submit">${registering ? "Create free account" : "Sign in"} &nbsp; →</button>
    </form>
    <p class="account-switch">${registering ? "Already have an account?" : "New to MegaPlay?"} <button type="button" id="account-mode-toggle">${registering ? "Sign in" : "Create a free account"}</button></p>`;
  $("#account-mode-toggle").addEventListener("click", () => {
    accountMode = registering ? "login" : "register";
    renderAccountDialog();
  });
  $("#account-form").addEventListener("submit", submitAccountForm);
}

async function submitAccountForm(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const payload = Object.fromEntries(formData.entries());
  const button = $("button[type=submit]", form);
  const error = $("#form-error", form);
  button.disabled = true;
  button.textContent = accountMode === "register" ? "Creating account..." : "Signing in...";
  error.textContent = "";
  try {
    const result = await api(accountMode === "register" ? "/api/register" : "/api/login", {
      method: "POST", body: JSON.stringify(payload)
    });
    user = result.user;
    renderAccountButton();
    renderMain();
    if (!hasCurrentPrivacyConsent()) {
      accountMode = "privacy-required";
      renderAccountDialog();
      return;
    }
    accountDialog.close();
    showToast(`Welcome${accountMode === "register" ? " to MegaPlay" : " back"}, ${user.username}!`);
    continuePendingGame();
  } catch (requestError) {
    button.disabled = false;
    button.textContent = accountMode === "register" ? "Create free account  →" : "Sign in  →";
    error.textContent = requestError.message;
  }
}

async function submitPrivacyChoices() {
  const required = accountMode === "privacy-required";
  const accepted = $("#accept-privacy");
  if (required && !accepted?.checked) return;
  const button = $("#save-privacy-button");
  const error = $("#privacy-error");
  button.disabled = true;
  error.textContent = "";
  try {
    const result = await api("/api/me/privacy", {
      method: "POST",
      body: JSON.stringify({
        ...(required ? { acceptPolicy: true, policyVersion: privacyPolicyVersion } : {}),
        personalizedRecommendations: $("#personalized-recommendations").checked
      })
    });
    user = result.user;
    renderAccountButton();
    renderMain();
    if (required) {
      accountDialog.close();
      showToast("Privacy choices saved. Read the game instructions before starting.");
      continuePendingGame();
    } else {
      accountMode = "profile";
      renderAccountDialog();
      showToast("Privacy choices saved.");
    }
  } catch (requestError) {
    button.disabled = false;
    error.textContent = requestError.message;
  }
}

function continuePendingGame() {
  const gameId = pendingGameId;
  pendingGameId = null;
  if (gameId && user && hasCurrentPrivacyConsent()) openGame(gameId);
}

async function signOut() {
  try {
    await api("/api/logout", { method: "POST", body: "{}" });
    user = null;
    pendingGameId = null;
    renderAccountButton();
    renderMain();
    accountDialog.close();
    showToast("You’ve signed out. Guest activity stays on this device.");
  } catch (error) {
    showToast(error.message, true);
  }
}

function createGameMarkup(game) {
  if (game.renderer === "snake") return `<div class="mini-game">
    <h3>Neon Snake</h3><p>Eat the glowing dots. Don’t hit the walls or your tail.</p>
    <div class="game-score">SCORE &nbsp;<strong id="snake-score">0</strong></div>
    <canvas class="snake-canvas" id="snake-canvas" width="360" height="360" aria-label="Snake game board"></canvas>
    <div class="control-row"><button class="game-action" id="snake-restart">New run</button><button class="game-action" id="snake-pause">Pause</button></div>
    <div class="snake-controls" aria-label="Snake touch controls"><button data-dir="up" aria-label="Up">↑</button><button data-dir="left" aria-label="Left">←</button><button data-dir="down" aria-label="Down">↓</button><button data-dir="right" aria-label="Right">→</button></div>
  </div>`;
  if (game.renderer === "memory") return `<div class="mini-game">
    <h3>Flip Frenzy</h3><p>Find all eight matching pairs in as few turns as you can.</p>
    <div class="game-score">TURNS &nbsp;<strong id="memory-turns">0</strong> &nbsp; · &nbsp; MATCHED &nbsp;<strong id="memory-matches">0 / 8</strong></div>
    <div class="memory-board" id="memory-board"></div><button class="game-action" id="memory-restart">Shuffle cards</button>
  </div>`;
  if (game.renderer === "2048") return `<div class="mini-game">
    <h3>Merge 2048</h3><p>Use arrow keys or swipe to slide. Matching numbers merge.</p>
    <div class="game-score">SCORE &nbsp;<strong id="tile-score">0</strong> &nbsp; · &nbsp; BEST &nbsp;<strong id="tile-best">0</strong></div>
    <div class="tile-board" id="tile-board" aria-label="2048 game board"></div><button class="game-action" id="tile-restart">New game</button>
  </div>`;
  if (game.renderer === "tic-tac-toe") return `<div class="mini-game">
    <h3>Tic-Tac-Toe</h3><p>A friendly, same-screen match. X goes first.</p><div class="game-score" id="tic-status">X’s turn</div>
    <div class="tic-board" id="tic-board" role="grid" aria-label="Tic-tac-toe board"></div><button class="game-action" id="tic-restart">Play again</button>
  </div>`;
  if (game.renderer === "breakout") return `<div class="mini-game">
    <h3>Pixel Breaker</h3><p>Move the paddle with ← → or the controls. Keep the ball alive!</p>
    <div class="game-score">SCORE &nbsp;<strong id="breaker-score">0</strong> &nbsp; · &nbsp; LIVES &nbsp;<strong id="breaker-lives">3</strong></div>
    <canvas class="breaker-canvas" id="breaker-canvas" width="420" height="280" aria-label="Breakout game board"></canvas>
    <div class="breaker-controls"><button id="breaker-left" aria-label="Move paddle left">←</button><button id="breaker-right" aria-label="Move paddle right">→</button></div>
    <button class="game-action" id="breaker-restart">New game</button>
  </div>`;
  return `<div class="empty-state"><strong>Game unavailable</strong><p>This game is not playable right now.</p></div>`;
}

function startGame(game) {
  const stage = $("#game-stage");
  stage.innerHTML = createGameMarkup(game);
  const controller = new AbortController();
  const { signal } = controller;
  const listen = (element, type, callback, options = {}) => element?.addEventListener(type, callback, { ...options, signal });
  let timer = null;
  const timeouts = new Set();
  const later = (callback, delay) => {
    const id = window.setTimeout(() => { timeouts.delete(id); callback(); }, delay);
    timeouts.add(id);
    return id;
  };
  const stop = () => {
    controller.abort();
    if (timer !== null) window.clearInterval(timer);
    clearTimeouts();
  };
  const clearTimeouts = () => {
    timeouts.forEach(window.clearTimeout);
    timeouts.clear();
  };

  if (game.renderer === "snake") {
    const canvas = $("#snake-canvas", stage);
    const ctx = canvas.getContext("2d");
    const size = 20;
    const cells = canvas.width / size;
    let snake, food, direction, nextDirection, score, running, ended;
    const draw = () => {
      ctx.fillStyle = "#0d1414";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = "rgba(201,239,196,.035)";
      for (let i = 0; i <= cells; i++) {
        ctx.beginPath(); ctx.moveTo(i * size, 0); ctx.lineTo(i * size, canvas.height); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i * size); ctx.lineTo(canvas.width, i * size); ctx.stroke();
      }
      ctx.fillStyle = "#f4a8d1";
      ctx.shadowColor = "#f275b6"; ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.arc((food.x + .5) * size, (food.y + .5) * size, 6, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      snake.forEach((part, index) => {
        ctx.fillStyle = index ? "#82b54f" : "#c4f36a";
        ctx.shadowColor = "#c4f36a"; ctx.shadowBlur = index ? 7 : 12;
        ctx.beginPath(); ctx.roundRect(part.x * size + 2, part.y * size + 2, size - 4, size - 4, 6); ctx.fill();
      });
      ctx.shadowBlur = 0;
    };
    const placeFood = () => {
      do { food = { x: Math.floor(Math.random() * cells), y: Math.floor(Math.random() * cells) }; }
      while (snake.some((part) => part.x === food.x && part.y === food.y));
    };
    const end = () => {
      ended = true; running = false; window.clearInterval(timer); timer = null;
      $("#snake-pause", stage).textContent = "Paused";
      $("#game-description-label").textContent = `Run over — you scored ${score}. Start a new run to play again.`;
    };
    const tick = () => {
      direction = nextDirection;
      const head = { x: snake[0].x + direction.x, y: snake[0].y + direction.y };
      if (head.x < 0 || head.y < 0 || head.x >= cells || head.y >= cells || snake.some((part) => part.x === head.x && part.y === head.y)) {
        end(); return;
      }
      snake.unshift(head);
      if (head.x === food.x && head.y === food.y) {
        score += 10;
        $("#snake-score", stage).textContent = String(score);
        placeFood();
      } else snake.pop();
      draw();
    };
    const setDirection = (name) => {
      const directions = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
      const wanted = directions[name];
      if (wanted && !(wanted.x === -direction.x && wanted.y === -direction.y)) nextDirection = wanted;
    };
    const reset = () => {
      window.clearInterval(timer); timer = null;
      snake = [{ x: 9, y: 9 }, { x: 8, y: 9 }, { x: 7, y: 9 }];
      direction = { x: 1, y: 0 }; nextDirection = direction; score = 0; running = true; ended = false;
      $("#snake-score", stage).textContent = "0"; $("#snake-pause", stage).textContent = "Pause";
      $("#game-description-label").textContent = "Use arrow keys or touch controls to steer.";
      placeFood(); draw(); timer = window.setInterval(tick, 125);
    };
    listen(document, "keydown", (event) => {
      const map = { ArrowUp: "up", w: "up", ArrowDown: "down", s: "down", ArrowLeft: "left", a: "left", ArrowRight: "right", d: "right" };
      if (map[event.key]) { event.preventDefault(); setDirection(map[event.key]); }
    });
    listen($(".snake-controls", stage), "click", (event) => {
      const button = event.target.closest("[data-dir]");
      if (button) setDirection(button.dataset.dir);
    });
    listen($("#snake-restart", stage), "click", reset);
    listen($("#snake-pause", stage), "click", (event) => {
      if (ended) return;
      running = !running;
      if (running) timer = window.setInterval(tick, 125);
      else { window.clearInterval(timer); timer = null; }
      event.currentTarget.textContent = running ? "Pause" : "Resume";
    });
    reset();
  }

  if (game.renderer === "memory") {
    const symbols = ["✦", "◈", "⌁", "▣", "♟", "☾", "⚡", "❋"];
    let deck, flipped, matched, turns, locked;
    const board = $("#memory-board", stage);
    const draw = () => {
      board.innerHTML = deck.map((symbol, index) => {
        const open = flipped.includes(index) || matched.includes(index);
        return `<button class="memory-card${open ? " revealed" : ""}${matched.includes(index) ? " matched" : ""}" data-card="${index}" aria-label="${open ? `Card ${symbol}` : "Hidden card"}">${open ? symbol : "?"}</button>`;
      }).join("");
      $("#memory-turns", stage).textContent = String(turns);
      $("#memory-matches", stage).textContent = `${matched.length / 2} / 8`;
    };
    const reset = () => {
      clearTimeouts();
      deck = [...symbols, ...symbols].sort(() => Math.random() - .5);
      flipped = []; matched = []; turns = 0; locked = false;
      $("#game-description-label").textContent = "Find all eight pairs to win.";
      draw();
    };
    listen(board, "click", (event) => {
      const button = event.target.closest("[data-card]");
      if (!button || locked) return;
      const index = Number(button.dataset.card);
      if (flipped.includes(index) || matched.includes(index)) return;
      flipped.push(index);
      if (flipped.length === 2) {
        turns++;
        if (deck[flipped[0]] === deck[flipped[1]]) {
          matched.push(...flipped); flipped = [];
          if (matched.length === deck.length) $("#game-description-label").textContent = `All pairs found in ${turns} turns — brilliant!`;
        } else {
          locked = true;
          later(() => { flipped = []; locked = false; draw(); }, 680);
        }
      }
      draw();
    });
    listen($("#memory-restart", stage), "click", reset);
    reset();
  }

  if (game.renderer === "2048") {
    const board = $("#tile-board", stage);
    let grid, score, best;
    try { best = Number(localStorage.getItem("megaplay-2048-best") || 0); } catch { best = 0; }
    const draw = () => {
      board.innerHTML = grid.flat().map((value) => `<div class="tile-cell" data-value="${value || ""}">${value || ""}</div>`).join("");
      $("#tile-score", stage).textContent = String(score);
      $("#tile-best", stage).textContent = String(best);
    };
    const addTile = () => {
      const empty = [];
      grid.forEach((row, y) => row.forEach((value, x) => { if (!value) empty.push([x, y]); }));
      if (empty.length) {
        const [x, y] = empty[Math.floor(Math.random() * empty.length)];
        grid[y][x] = Math.random() < .9 ? 2 : 4;
      }
    };
    const reset = () => {
      grid = Array.from({ length: 4 }, () => Array(4).fill(0)); score = 0;
      addTile(); addTile(); draw();
      $("#game-description-label").textContent = "Reach 2048 — or keep going for a bigger tile.";
    };
    const slide = (line) => {
      const values = line.filter(Boolean);
      for (let i = 0; i < values.length - 1; i++) {
        if (values[i] === values[i + 1]) {
          values[i] *= 2; score += values[i]; values.splice(i + 1, 1);
        }
      }
      while (values.length < 4) values.push(0);
      return values;
    };
    const move = (direction) => {
      const before = JSON.stringify(grid);
      for (let i = 0; i < 4; i++) {
        let line = [];
        for (let j = 0; j < 4; j++) line.push(direction === "left" || direction === "right" ? grid[i][j] : grid[j][i]);
        if (direction === "right" || direction === "down") line.reverse();
        line = slide(line);
        if (direction === "right" || direction === "down") line.reverse();
        for (let j = 0; j < 4; j++) {
          if (direction === "left" || direction === "right") grid[i][j] = line[j];
          else grid[j][i] = line[j];
        }
      }
      if (before === JSON.stringify(grid)) return;
      addTile();
      if (score > best) {
        best = score;
        try { localStorage.setItem("megaplay-2048-best", String(best)); } catch {}
      }
      draw();
      if (grid.flat().includes(2048)) $("#game-description-label").textContent = "2048 reached! Keep playing or start a fresh board.";
      else if (!grid.some((row) => row.includes(0)) && !grid.some((row, y) => row.some((value, x) =>
        (x < 3 && value === row[x + 1]) || (y < 3 && value === grid[y + 1][x])))) {
        $("#game-description-label").textContent = "No moves left. Start a new game and go again.";
      }
    };
    const map = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
    listen(document, "keydown", (event) => { if (map[event.key]) { event.preventDefault(); move(map[event.key]); } });
    let touchStart;
    listen(board, "touchstart", (event) => { touchStart = [event.changedTouches[0].clientX, event.changedTouches[0].clientY]; }, { passive: true });
    listen(board, "touchend", (event) => {
      if (!touchStart) return;
      const dx = event.changedTouches[0].clientX - touchStart[0];
      const dy = event.changedTouches[0].clientY - touchStart[1];
      if (Math.max(Math.abs(dx), Math.abs(dy)) > 22) move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up"));
      touchStart = null;
    }, { passive: true });
    listen($("#tile-restart", stage), "click", reset);
    reset();
  }

  if (game.renderer === "tic-tac-toe") {
    const board = $("#tic-board", stage);
    let cells, turn, finished;
    const winningLines = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
    const draw = () => {
      const winner = winningLines.find((line) => line.every((index) => cells[index] && cells[index] === cells[line[0]]));
      if (winner || cells.every(Boolean)) finished = true;
      board.innerHTML = cells.map((cell, index) => `<button class="tic-cell" data-cell="${index}" role="gridcell" aria-label="${cell ? cell : `Empty cell ${index + 1}`}" ${cell || finished ? "disabled" : ""}>${cell || ""}</button>`).join("");
      $("#tic-status", stage).textContent = winner ? `${cells[winner[0]]} wins!` : cells.every(Boolean) ? "It’s a draw!" : `${turn}’s turn`;
      if (winner || cells.every(Boolean)) {
        $("#game-description-label").textContent = winner ? `${cells[winner[0]]} wins this round.` : "A draw — well played by both.";
      }
    };
    const reset = () => { cells = Array(9).fill(""); turn = "X"; finished = false; draw(); $("#game-description-label").textContent = "Play with a friend on the same screen."; };
    listen(board, "click", (event) => {
      const button = event.target.closest("[data-cell]");
      if (!button || finished) return;
      const index = Number(button.dataset.cell);
      if (cells[index]) return;
      cells[index] = turn; turn = turn === "X" ? "O" : "X"; draw();
    });
    listen($("#tic-restart", stage), "click", reset);
    reset();
  }

  if (game.renderer === "breakout") {
    const canvas = $("#breaker-canvas", stage);
    const ctx = canvas.getContext("2d");
    const width = canvas.width, height = canvas.height;
    let paddle, ball, bricks, score, lives, running, left, right;
    const reset = () => {
      paddle = { x: width / 2 - 43, y: height - 19, w: 86, h: 8 };
      ball = { x: width / 2, y: height - 35, dx: 2.6, dy: -2.7, r: 6 };
      bricks = Array.from({ length: 4 }, (_, row) => Array.from({ length: 8 }, (_, col) => ({ x: 17 + col * 49, y: 23 + row * 22, w: 41, h: 12, alive: true })));
      score = 0; lives = 3; running = true;
      $("#breaker-score", stage).textContent = "0"; $("#breaker-lives", stage).textContent = "3";
      $("#game-description-label").textContent = "Move with ← → or use the on-screen controls.";
      draw();
    };
    const draw = () => {
      ctx.fillStyle = "#10131a"; ctx.fillRect(0, 0, width, height);
      bricks.forEach((row, r) => row.forEach((brick) => {
        if (!brick.alive) return;
        ctx.fillStyle = ["#c4f36a", "#a68aff", "#f0b765", "#ff8db8"][r];
        ctx.beginPath(); ctx.roundRect(brick.x, brick.y, brick.w, brick.h, 4); ctx.fill();
      }));
      ctx.fillStyle = "#c4f36a"; ctx.shadowColor = "#c4f36a"; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.roundRect(paddle.x, paddle.y, paddle.w, paddle.h, 5); ctx.fill();
      ctx.fillStyle = "#fff0bc"; ctx.beginPath(); ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
    };
    const step = () => {
      if (!running) return;
      if (left) paddle.x -= 5; if (right) paddle.x += 5;
      paddle.x = Math.max(0, Math.min(width - paddle.w, paddle.x));
      ball.x += ball.dx; ball.y += ball.dy;
      if (ball.x < ball.r || ball.x > width - ball.r) ball.dx *= -1;
      if (ball.y < ball.r) ball.dy = Math.abs(ball.dy);
      if (ball.dy > 0 && ball.y + ball.r >= paddle.y && ball.y < paddle.y + paddle.h && ball.x >= paddle.x && ball.x <= paddle.x + paddle.w) {
        ball.dy = -Math.abs(ball.dy);
        ball.dx = ((ball.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2)) * 3.8;
      }
      outer: for (const row of bricks) for (const brick of row) {
        if (brick.alive && ball.x > brick.x && ball.x < brick.x + brick.w && ball.y > brick.y && ball.y < brick.y + brick.h) {
          brick.alive = false; ball.dy *= -1; score += 10;
          $("#breaker-score", stage).textContent = String(score);
          break outer;
        }
      }
      if (bricks.every((row) => row.every((brick) => !brick.alive))) {
        running = false; $("#game-description-label").textContent = `Board cleared! You scored ${score}.`; return;
      }
      if (ball.y > height) {
        lives--;
        $("#breaker-lives", stage).textContent = String(lives);
        if (!lives) { running = false; $("#game-description-label").textContent = `Game over — you scored ${score}.`; return; }
        ball = { x: width / 2, y: height - 35, dx: 2.6 * (Math.random() > .5 ? 1 : -1), dy: -2.7, r: 6 };
      }
      draw();
    };
    const movePaddle = (event) => {
      const rect = canvas.getBoundingClientRect();
      const scale = width / rect.width;
      paddle.x = Math.max(0, Math.min(width - paddle.w, (event.clientX - rect.left) * scale - paddle.w / 2));
    };
    const press = (direction, value) => { if (direction === "left") left = value; else right = value; };
    listen(document, "keydown", (event) => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") event.preventDefault();
      if (event.key === "ArrowLeft" || event.key.toLowerCase() === "a") left = true;
      if (event.key === "ArrowRight" || event.key.toLowerCase() === "d") right = true;
    });
    listen(document, "keyup", (event) => {
      if (event.key === "ArrowLeft" || event.key.toLowerCase() === "a") left = false;
      if (event.key === "ArrowRight" || event.key.toLowerCase() === "d") right = false;
    });
    listen(canvas, "pointermove", movePaddle);
    for (const direction of ["left", "right"]) {
      const button = $(`#breaker-${direction}`, stage);
      listen(button, "pointerdown", (event) => { event.preventDefault(); press(direction, true); });
      listen(button, "pointerup", () => press(direction, false));
      listen(button, "pointerleave", () => press(direction, false));
      listen(button, "pointercancel", () => press(direction, false));
    }
    listen($("#breaker-restart", stage), "click", reset);
    reset(); timer = window.setInterval(step, 16);
  }

  return stop;
}

function closeGame() {
  if (cleanupGame) cleanupGame();
  cleanupGame = null;
  activeGame = null;
  gameDialog.close();
}

main.addEventListener("click", (event) => {
  const favorite = event.target.closest("[data-favorite]");
  if (favorite) { event.stopPropagation(); void toggleFavorite(favorite.dataset.favorite); return; }
  const play = event.target.closest("[data-play]");
  if (play) { openGame(play.dataset.play); return; }
  const category = event.target.closest("[data-category]");
  if (category && !category.disabled) { setView("discover", category.dataset.category); return; }
  const view = event.target.closest("[data-view]");
  if (view) setView(view.dataset.view);
});
categoryNav.addEventListener("click", (event) => {
  const button = event.target.closest("[data-category]");
  if (button && !button.disabled) setView("discover", button.dataset.category);
});

$("#rating-stars").addEventListener("click", (event) => {
  const button = event.target.closest("[data-rating]");
  if (button) void rateGame(Number(button.dataset.rating));
});
$("#game-favorite").addEventListener("click", () => {
  if (activeGame) void toggleFavorite(activeGame.id);
});
$("#close-game").addEventListener("click", closeGame);
gameDialog.addEventListener("close", () => {
  if (cleanupGame) cleanupGame();
  cleanupGame = null;
  activeGame = null;
});
$("#fullscreen-button").addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await $(".game-frame").requestFullscreen();
  } catch {
    showToast("Fullscreen is unavailable in this browser.", true);
  }
});
$("#account-button").addEventListener("click", () => openAccount(user ? "profile" : "login"));
$("#profile-shortcut").addEventListener("click", () => openAccount(user ? "profile" : "login"));
$("#close-account").addEventListener("click", () => accountDialog.close());
$("#account-dialog-content").addEventListener("click", (event) => {
  if (event.target.closest("#logout-button")) void signOut();
  if (event.target.closest("#privacy-settings")) {
    accountMode = "privacy-settings";
    renderAccountDialog();
  }
});
$("#game-stage").addEventListener("click", (event) => {
  if (event.target.closest("#start-game-button")) beginGame();
});
accountDialog.addEventListener("cancel", (event) => {
  if (accountDialog.classList.contains("required-consent")) event.preventDefault();
});
$("#mobile-menu").addEventListener("click", () => {
  $("#sidebar").classList.add("open");
  $("#sidebar-scrim").classList.add("visible");
});
$("#sidebar-scrim").addEventListener("click", () => {
  $("#sidebar").classList.remove("open");
  $("#sidebar-scrim").classList.remove("visible");
});
$$(".nav-link[data-view]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
$("#search-input").addEventListener("input", (event) => {
  searchQuery = event.target.value.trim();
  if (searchQuery) {
    currentView = "discover";
    selectedCategory = "";
    $$(".nav-link[data-view]").forEach((button) => button.classList.toggle("active", button.dataset.view === "discover"));
    $("#breadcrumb-current").textContent = "Discover";
  } else if (currentView === "discover") {
    currentView = "home";
    $$(".nav-link[data-view]").forEach((button) => button.classList.toggle("active", button.dataset.view === "home"));
    $("#breadcrumb-current").textContent = "Home";
  }
  renderMain();
});
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    $("#search-input").focus();
  }
  if (event.key === "Escape") {
    $("#sidebar").classList.remove("open");
    $("#sidebar-scrim").classList.remove("visible");
  }
});

async function initialize() {
  loadGuest();
  try {
    const [catalog, session] = await Promise.all([api("/api/games"), api("/api/me")]);
    games = catalog.games;
    categories = catalog.categories;
    user = session.user;
    renderAccountButton();
    renderCategoryNav();
    renderMain();
  } catch (error) {
    main.innerHTML = `<div class="empty-state"><span class="empty-icon">!</span><strong>We couldn’t load the games</strong><p>${escapeHTML(error.message)} Check your connection and try again.</p><button class="button-primary" id="retry-load">Try again</button></div>`;
    $("#retry-load").addEventListener("click", initialize);
  }
}

void initialize();
