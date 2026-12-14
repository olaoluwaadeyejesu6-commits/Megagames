# MegaPlay

MegaPlay is a responsive, self-hosted browser-game platform. Its catalog contains five original games that run locally in the browser: Neon Snake, Flip Frenzy, Merge 2048, Tic-Tac-Toe, and Pixel Breaker. There are no external game embeds, downloads, paid gates, or placeholder play links.

## Run locally

Requires Node.js 20 or newer. No npm dependencies are needed.

```powershell
node server.mjs
```

Open [http://localhost:3000](http://localhost:3000). Set `PORT` to change the port. Run `npm test` for the API tests and `npm run check` for JavaScript syntax checks.

## Catalog and adding games

`data/games.json` is the editable catalog. The server reads it on each catalog request, so metadata, categories, and entries using an existing game renderer can be changed without rebuilding or restarting the app. A game entry must specify one of the implemented `renderer` values (`snake`, `memory`, `2048`, `tic-tac-toe`, `breakout`) or the server rejects the catalog instead of advertising an unplayable game. To add a new game mechanic, implement its renderer in `public/app.js` and then add its catalog entry. All category names must be from the category list in `server.mjs`.

The app renders only playable catalog entries. Categories without games are visible but disabled. Game artwork is drawn with CSS; game logic and assets are served locally.

## Accounts and data

Accounts are stored in `data/store.json`, which is created on first use and intentionally excluded from version control. Passwords are salted and hashed with Node's built-in scrypt, sessions use random opaque tokens in HttpOnly, SameSite=Lax cookies, and state-changing API requests validate the request origin. Guest favorites and play history are stored in that browser's local storage; registered player favorites, recent history, and ratings are persisted by the server.

This dependency-free starter is intended for local or small self-hosted deployments. Before exposing it to the public internet, deploy behind HTTPS, configure `NODE_ENV=production` so session cookies are Secure, and add operational controls such as rate limiting, database backups, and a production-grade database.
