# PUMP & DODGE

A 60–180 second portrait arcade game for [play.fun](https://play.fun). You are a gold coin with a rocket flame.
Wager part of your **daily 1,000-point bankroll**, catch **green candles** (multiplier up), dodge **red dumps** (multiplier down), survive the **RUG PULL**, and finish the day with the biggest balance.

**Points only.** No real money, no purchases, no tokens, no deposits or withdrawals. Not financial advice, not an investment.

No build step, no assets, no libraries: `index.html` + `game.js` + `config.js`. Art and audio are generated in code (Canvas 2D + WebAudio).

## How it plays
1. **Daily bankroll.** Every unique player starts each UTC day with **1,000 points**. It resets at **00:00 UTC** (the game shows the countdown). Identity = the play.fun player ID from the SDK (`pf-<playerId>`), or a random id in localStorage (`anon-…`) when standalone.
2. **Coin select** before every round (including after a result, and for practice rounds when busted): pick **BTC**, **ETH**, or **SOL**. Each row shows the live USD price and the short-term up/down %. The last choice is preselected — one tap on **CONTINUE WITH <coin>** (or on the selected row, or `Enter`) keeps it and moves on. The live feed switches to that coin before the wager screen and the round start.
3. **Wager screen** after the coin pick: chips **10% / 25% / 50% / ALL IN**, a slider, ±1/±10/±100 buttons, or type any amount (1 … balance; keyboard digits work too). The stake leaves the bankroll when the round starts (saved immediately, so reloading mid-round does not refund it). A “change market” line returns to coin select.
4. **Play the round.** The multiplier starts at **1.00x** and is built from gameplay. Payout = `floor(stake × final multiplier)`, credited to the bankroll. The live payout shows on the HUD.
5. **Cash out** any time (CASH OUT pill, two taps to avoid accidents, or `C`). Dying (3 hearts), the 3:00 market close, or hitting the cap also ends the round at the current multiplier.
6. **Busted?** At 0 points: "busted for today, come back after the reset". Free **practice rounds** follow the same coin-select → start flow and never change the balance.
7. Goal: finish the day with the largest balance. Balance is capped at 50,000.

## Multiplier rules (exact)
| Event | Effect on multiplier |
|---|---|
| Round start | 1.00x |
| Green candle | **+0.04x** × gain |
| Whale (gold star) | **+0.30x** × gain |
| Red candle hit (costs a heart, resets streak) | **−0.40x** (shield absorbs the hit and the loss) |
| Rug pull dodged | **+0.25x** |
| Close call (near miss on a red) | +0.02x |
| Bull run starts (25-streak, then every +25) | +0.15x, and gains are doubled for 8 s |
| Time drain (outside bull run) | −0.003x per second |
| Floor / cap | 0.00x (stake lost) / **6.00x** (auto cash-out) |

*gain* = `(1 + 0.25 × min(6, floor(streak/5)))` × (2 in a bull run), so a long streak raises gains up to 2.5x (5x in a bull run). A missed green costs 2 streak. Live-price momentum changes the green/red mix (25–75% red), never the multiplier values.
Measured with bots: a stationary bot dies at ≈0.3x, a weak dodger bot ≈ 2–3x after 70 s, a near-perfect bot hits 6.00x in 15–30 s (humans will not).

## Look and hitboxes
Falling candles and the background chart use a TradingView-style look: crisp rectangular bodies, thin centered upper and lower wicks of varying length (including dojis and pin bars), and flat exchange colors (`#26a69a` green, `#ef5350` red) with no glow or gradient on the bodies. Whales are gold-outlined candles with a star, diamonds are faceted cyan candles, and a rug pull is a wide red bar with a long lower wick (a dump candle) and a “RUG” label.

**Hitboxes use the rectangular body plus a small margin only.** Upper and lower wicks are visual; they do not collect, damage, or count as a close call. The rug wall’s long wick is also visual — only the wide body can hit you.

The background chart (when ticks are in) draws a short OHLC history with a faint price grid, right-hand axis labels, and a dashed current-price line. Copy still does not pitch tokens as investments or profit.

## Controls
Drag (touch) / mouse / `← →` or `A D` · `Space`/`Enter`/tap = next screen · `C` cash out · `P` pause · `M` mute. On the coin-select screen: `← →` / `1 2 3` pick a market, `Enter` continues. On the wager screen: digits type an amount, `← →` ±10, `↑ ↓` ±100, `Esc` returns to coin select.

## Live prices
Every round starts on a **coin-select** screen for **BTC**, **ETH**, or **SOL** (the last choice is remembered). The game streams live USD prices for all three from Coinbase Exchange's public ticker WebSocket (`wss://ws-feed.exchange.coinbase.com`, no API key) so each row can show a price and short-term %. If the socket drops, it polls Coinbase's public spot REST endpoint for all three, then CoinGecko's public `simple/price` as a second fallback. Binance is not used. Switching coins binds the already-cached feed for that symbol — no reconnect — before the wager screen and the round start.

Short-term momentum is the percent change over a rolling ~45s window, smoothed. A rising price shifts the falling mix toward more green candles; a falling price shifts it toward more red, clamped between 25% and 75% red so a run stays playable. Sensitivity is scaled per coin (BTC is calmer than SOL). A sharp pump can bring the next bull run a little sooner; a sharp dump can bring the next telegraphed rug pull a little sooner — still with a gap and a warning. If the feed fails, the mix goes back to the usual difficulty curve and the ticker shows **offline**. The game never waits on the network.

The background chart uses the live price when ticks are available. Copy does not pitch tokens as investments or profit.

## play.fun integration (code is wired, config is empty)
Without a game ID the game runs standalone: the SDK is never loaded, nothing is sent anywhere, and the leaderboard is off.

### Scoring mapping
* **Leaderboard score = the best balance reached after any round today** (`bank.peak`, UTC day). Total points play.fun holds for the player today equals that peak (e.g. a day that peaks at 2,000 shows 2,000, even if they later lose some).
* `flushScore` runs after a staked round ends: `delta = peak − max(submittedToday, getPoints()) − buffered`. If `delta > 0` it calls `addPoints(delta)` then `endGame()` (a blocking modal, so never mid-round) and waits out the SDK's ~5 s rate limit. Rounds that do not raise the day's peak submit nothing. Practice rounds never submit.
* New UTC day: bankroll, peak and submitted counters reset.

### Suggested anti-cheat limits (set when registering the game)
* `maxScorePerSession` ≈ **50000** (balance cap is 50,000 and one round can pay at most 6.00x of the stake, so any bigger delta is impossible)
* `maxCumulativePointsPerDay` ≈ **50000**
* `maxSessionsPerDay` ≈ **30**
Tighten after watching real data: a 6x ALL-IN streak is only realistic for a few players per day, so ≈ 6000–12000 for both point limits is a sensible first guess.

### Tamper note (honest)
Balance lives in a checksummed localStorage blob. A hand-edited blob fails the check and the player gets a practice-only day. This is basic anti-tamper only: client-side JS can always be cheated (clear storage for a fresh 1,000, call functions in the console). The real guard is play.fun's server-side limits above plus its per-day point dedupe.

### Setup steps
1. Host the game (GitHub Pages: `https://<user>.github.io/<repo>/`).
2. On play.fun, create the game with that URL (portrait, platform `web`) and the limits above.
3. Put your **public creator API key** in `<meta name="x-ogp-key">` in `index.html` (or `PLAYFUN_API_KEY` in `config.js`). Never a secret key.
4. Put the **Game UUID** in `PLAYFUN_GAME_ID` in `config.js` (or rely on `?gameId=` in the iframe URL).
5. Push; wait 1–3 min for Pages; `curl -s <pages-url> | grep PRO-CANDLES-v1`.

The game pauses on the SDK's `GamePause`/`GameResume` events. If the SDK fails to load, the game stays fully playable.

Layout follows the play.fun iframe rules: full-height flex column, `#main` is the only shrinking element, a 90 px top spacer
appears when the URL has `?inDashboard=true` (clears play.fun's header), SDK `--ogp-safe-top-inset` is honoured, no `position:fixed`.

## Tests
`tests/bank-test.js` (Playwright): the 1,000-point bankroll suite (stake UI, payout math, 6.00x cap, red −0.40x, bust/practice, daily reset, checksum, SDK deltas, bots), plus the coin-select flow (appears before betting on every round, including the second and third, and switching coins changes the feed symbol), 393×852 / 1280×800 layout, and zero console errors. `tests/feed-test.js` covers the live price mapping. Screenshots go to `screenshots-review/` (git-ignored).

Copy rule: points only; never pitch tokens as profit or an investment.
