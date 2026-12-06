# PUMP & DODGE

A 60–180 second portrait arcade game for [play.fun](https://play.fun). You are a gold coin with a rocket flame.
Catch **green candles**, dodge **red dumps**, survive the **RUG PULL**.

No build step, no assets, no libraries: `index.html` + `game.js` + `config.js`. Art and audio are generated in code (Canvas 2D + WebAudio).

## Play
Drag (touch) / move mouse / `← →` or `A D` · `Space`/tap = start & instant retry · `P` pause · `M` mute

* Green candle = points × multiplier. Every 5-streak raises the multiplier (max x6). Missing a green costs 2 streak.
* Red candle = lose a heart (3 hearts), streak resets. Near-misses ("CLOSE") give bonus points.
* Diamond = one-hit shield. Gold star whale = 6× candle. 25-streak = **BULL RUN** (8 s, reds turn green, 2× score, +1 life after).
* Every ~16–22 s a **RUG PULL** wall drops with a telegraphed safe lane; dodge it for a bonus.
* Difficulty ramps continuously (speed, density, narrower gaps) and the **market closes at 3:00**, so every session is 1–3 minutes.


## Live prices
On the title screen pick **BTC**, **ETH**, or **SOL** (remembered). The game streams a live USD price from Coinbase Exchange's public ticker WebSocket (`wss://ws-feed.exchange.coinbase.com`, no API key). If the socket drops, it polls Coinbase's public spot REST endpoint, then CoinGecko's public `simple/price` as a second fallback. Binance is not used.

Short-term momentum is the percent change over a rolling ~45s window, smoothed. A rising price shifts the falling mix toward more green candles; a falling price shifts it toward more red, clamped between 25% and 75% red so a run stays playable. Sensitivity is scaled per coin (BTC is calmer than SOL). A sharp pump can bring the next bull run a little sooner; a sharp dump can bring the next telegraphed rug pull a little sooner — still with a gap and a warning. If the feed fails, the mix goes back to the usual difficulty curve and the ticker shows **offline**. The game never waits on the network.

The background chart uses the live price when ticks are available. Copy does not pitch tokens as investments or profit.

## play.fun integration (code is wired, config is empty)
Without a game ID the game runs in **practice mode**: the SDK is never loaded and nothing is sent anywhere.

Flow once registered:
1. Host the game (GitHub Pages: `https://<user>.github.io/<repo>/`).
2. On play.fun, create the game with that URL (portrait, platform `web`). Suggested anti-cheat limits (skill-based game):
   `maxScorePerSession` ≈ 75000 (a flawless bot scores ~68k at the 3:00 market close; real players score far less — tighten after watching real data), `maxSessionsPerDay` 5–10, `maxCumulativePointsPerDay` ≈ 10000 (tune after watching real scores).
3. Put your **public creator API key** in `<meta name="x-ogp-key">` in `index.html` (or `PLAYFUN_API_KEY` in `config.js`). Never a secret key.
4. Put the **Game UUID** in `PLAYFUN_GAME_ID` in `config.js` (or rely on play.fun passing `?gameId=` in the iframe URL).
5. Push; wait 1–3 min for Pages; `curl -s <pages-url> | grep <marker>`.

How scoring is sent (`game.js`, `flushScore`): points are submitted **only at game over**, as the *improvement over today's
saved points* (`getPoints()` → `addPoints(delta)` → `endGame()`), never mid-run, because `endGame()` opens a blocking modal.
The game pauses on the SDK's `GamePause`/`GameResume` events. If the SDK fails to load, the game stays fully playable.

Layout follows the play.fun iframe rules: full-height flex column, `#main` is the only shrinking element, a 90 px top spacer
appears when the URL has `?inDashboard=true` (clears play.fun's header), SDK `--ogp-safe-top-inset` is honoured, no `position:fixed`.

## Tests
`tests/bot-test.js` (Playwright) plays the game with a bot at 393×852 and 1280×800, with the SDK absent, stubbed
(`tests/sdk-stub.js`, no network) and blocked. Screenshots go to `screenshots-review/`.
