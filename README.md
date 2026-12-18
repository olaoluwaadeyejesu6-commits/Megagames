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

Accounts are stored in `data/store.json`, which is created on first use and intentionally excluded from version control. Passwords are salted and hashed with Node's built-in scrypt, sessions use random opaque tokens in HttpOnly, SameSite=Lax cookies, and state-changing API requests validate the request origin.

Anyone can browse the catalog, but starting a game requires an account. Before a player can save account activity or play, they must review and accept the current privacy notice and terms. They can separately opt in to recommendations based on their saved favorites and history; the choice can be changed later in their profile. The instructions for each game appear before its play session begins. Guest favorites/history remain in browser storage, but guests cannot start a game.

The privacy and terms pages describe this starter's current behavior. They are not a substitute for legal review: before public deployment, add the operator's contact details, account deletion and support workflows, data retention rules, and any disclosures required by the actual hosting environment and jurisdiction.

This dependency-free starter is intended for local or small self-hosted deployments. Before exposing it to the public internet, deploy behind HTTPS, configure `NODE_ENV=production` so session cookies are Secure, and add operational controls such as rate limiting, database backups, and a production-grade database.

## Google Play readiness

The current project is a website, not an Android app, and has not been submitted to Google Play. To publish it there, first deploy the site at a stable HTTPS domain. A Trusted Web Activity (TWA) wrapper can then be created and signed for Android, with a matching Digital Asset Links file hosted at `/.well-known/assetlinks.json`. Publication also requires a Play Console developer account, store listing and screenshots, an Android app bundle, Data safety disclosures, a public privacy policy, and policy-compliant account/data deletion and age/content handling. Verify current Play Console target API requirements before release. These release steps require the owner's domain, Play Console, signing, support, and privacy details and cannot be completed from this local repository alone.
