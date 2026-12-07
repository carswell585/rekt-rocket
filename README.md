# Rekt Rocket

A 60–180 second portrait arcade game for [play.fun](https://play.fun). You fly a small rocket through falling market candles in **Rekt Rocket**.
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
7. Goal: finish the day with the largest balance. Balance is capped at 500,000.

## Multiplier rules (exact)
| Event | Effect on multiplier |
|---|---|
| Round start | 1.00x |
| Green candle | **+0.035x × gain** plus **0.5% of the current multiplier × streak** |
| Whale (gold star) | **+0.22x × gain** plus **4% of current × streak** |
| Red candle hit (costs a heart, resets streak) | loses the larger of **1.00x** or **35% of the current multiplier**. A diamond shield absorbs the hit and the loss. |
| Rug pull dodged | **+0.25x × gain** plus **3% of current × streak** |
| Close call (near miss on a red) | +0.005x |
| Bull run starts (25-streak, then every +25) | +0.20x + 3% of current, and *additive* gains are doubled for 8 s |
| Time drain (outside bull run) | −0.003x per second |
| Life caps (auto cash-out at the cap) | **100x** with 3 lives, **50x** with 2 lives, **10x** with 1 life. Losing a life immediately clamps the multiplier down to the new cap if it's above it (this does not cash out). If a bull run restores a life, the cap goes back up; the multiplier itself is not restored. |
| Floor | 0.00x (stake lost) |

*gain* = `(1 + 0.25 × min(6, floor(streak/5)))` × (2 in a bull run), so a long streak raises additive gains up to 2.5x (5x in a bull run). The percentage term uses only the streak factor, not the bull 2x, so late-game growth is exciting but not explosive during a bull run. A missed green costs 2 streak. Live-price momentum changes the green/red mix (25–75% red), never the multiplier values.

Measured with bots (this build): a stationary bot dies at 0x (900 left after a 100-pt stake), a weak dodge-only bot stays at or below ~1x without cashing out (below break-even), and a skilled bot can hit the 100x cap in about a minute (10,900 after a 100-pt stake) — rare for a human, and a 100x trap can still wipe a run.

The HUD shows **MAX 100x** (or 50x / 10x) next to the hearts. When the cap drops, the label slams red and a banner reads “MAX DROPPED TO 50x”. The multiplier number visibly crashes on a red hit.

## Leveraged candles
Random juiced-up candles with a glowing outline, a pulsing `3x` / `10x` / `100x` tag, sparks, and a distinct sound. The pro-candle body stays; the juice makes them unmistakable. Live-price momentum shifts the rates: a rising market multiplies green-leverage chances by up to **1.35×** and red-trap chances by as little as **0.65×**; a falling market does the opposite (`±0.35 ×` the 45s momentum unit, same clamp as the candle mix).

### Green leverage (grab these)
| Tier | How it appears | Base chance | Reward (then the life cap applies, auto cash-out at the cap) |
|---|---|---|---|
| **3x** | Easy. A normal green in ordinary surroundings, no extra reds. | **12% per normal row** from the start of the round | **+0.10x × gain** plus **8% of the current multiplier** |
| **10x** | Uncommon, after 12s. Its own row: the 10x sits in a 2-column lane, reds flank the outside, and it falls **16% faster**. | **2.8% per row** after 12s | **+0.40x × gain** plus **22% of current** |
| **100x** | Very rare. At most **once per round**, only after a random time in **30–60s**. A 3-row red **cage** (entrance, the 100x in the lane, exit) with a guaranteed path. | First eligible non-rug row after that window | **+1.80x × gain** plus **70% of current** |

A grab shows a big **LEVERAGE 10x!** (or 3x / 100x) float, a banner, and a celebration burst.

### Red leverage traps (avoid these)
Random traps, never placed inside a green 3x/10x/100x lane or cage, never spawned on top of the player (they appear at the top of the screen, 100x traps even higher at y≈−140 so they’re telegraphed earlier). A glowing red outline and a pulsing leverage tag; 100x traps also say **LIQ**.

| Trap | Mix among traps | Penalty (plus a heart; shield still absorbs the whole hit) |
|---|---|---|
| **3x** | 70% | loses the larger of **1.50x** or **50% of current** |
| **10x** | 20% | loses the larger of **3.00x** or **70% of current** |
| **100x** | 10% | **LIQUIDATED**: multiplier goes to **0**, a heart is lost, “LIQUIDATED” banner |

Base trap chance is **7% per normal row**, with a 2-row cooldown so they don’t stack, and the same live-price shift as above (more traps in a falling market). Hitting one does not auto cash out.

### 100x cage rules
* 2-column travel lane. Neighbouring reds use a fixed 22px body and no jitter.
* The free space between collision boxes is at least **2 × rocket radius + 20px** (54px at the current 17px hitbox). Every cage is validated before it is committed.
* Never spawned during a rug wall, or if a rug is due in the next 3.5s; rugs are also held back until the cage has passed.
* Always a reachable path: entrance row (open lane), middle row (100x in the lane), exit row (open lane). The same lane is used on all three rows so you don’t have to cut through a red.


## Look and hitboxes
Falling candles and the background chart use a TradingView-style look: crisp rectangular bodies, thin centered upper and lower wicks of varying length (including dojis and pin bars), and flat exchange colors (`#26a69a` green, `#ef5350` red) with no glow or gradient on the bodies. Whales are gold-outlined candles with a star, diamonds are faceted cyan candles, and a rug pull is a wide red bar with a long lower wick (a dump candle) and a “RUG” label.

You fly a small rocket (body, nose cone, fins, window, and a flickering exhaust that burns harder in a bull run), about 20% bigger than the old coin/bolt. **The rocket hitbox is a circle of radius 17 at the body center** (the old coin was 15) — a modest, fair bump. The nose sticks out a little past that circle; the exhaust is visual only and never collects or gets hit.

**Candle hitboxes use the rectangular body plus a small margin only.** Upper and lower wicks are visual; they do not collect, damage, or count as a close call. The rug wall’s long wick is also visual — only the wide body can hit you.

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
* `maxScorePerSession` ≈ **500000** (the table cap is 500,000; a 100x ALL-IN on a 1,000-point start pays 100,000, and later rounds can compound up to the table cap)
* `maxCumulativePointsPerDay` ≈ **500000**
* `maxSessionsPerDay` ≈ **30**
Tighten after watching real data. A 100x run with all three lives is rare, so **100,000–250,000** for both point limits is a sensible first guess (100,000 is the most a first-round all-in can pay).

### Tamper note (honest)
Balance lives in a checksummed localStorage blob. A hand-edited blob fails the check and the player gets a practice-only day. This is basic anti-tamper only: client-side JS can always be cheated (clear storage for a fresh 1,000, call functions in the console). The real guard is play.fun's server-side limits above plus its per-day point dedupe.

### Setup steps
1. Host the game (GitHub Pages: `https://carswell585.github.io/rekt-rocket/`).
2. On play.fun, create the game with that URL (portrait, platform `web`) and the limits above.
3. Put your **public creator API key** in `<meta name="x-ogp-key">` in `index.html` (or `PLAYFUN_API_KEY` in `config.js`). Never a secret key.
4. Put the **Game UUID** in `PLAYFUN_GAME_ID` in `config.js` (or rely on `?gameId=` in the iframe URL).
5. Push; wait 1–3 min for Pages; `curl -sL https://carswell585.github.io/rekt-rocket/ | grep REKT-ROCKET-v1`.

The game pauses on the SDK's `GamePause`/`GameResume` events. If the SDK fails to load, the game stays fully playable.

Layout follows the play.fun iframe rules: full-height flex column, `#main` is the only shrinking element, a 90 px top spacer
appears when the URL has `?inDashboard=true` (clears play.fun's header), SDK `--ogp-safe-top-inset` is honoured, no `position:fixed`.

## Tests
`tests/bank-test.js` (Playwright): the bankroll suite (stake UI, payout math, life caps, red penalty, bust/practice, daily reset, checksum, SDK deltas, bots, coin-select flow), leveraged-candle rates, 100x cage geometry (many generated cages, all reachable), reward and trap/liquidation math, the shield on traps, 393×852 / 1280×800 layout, and zero console errors. `tests/feed-test.js` covers the live price mapping. Screenshots go to `screenshots-review/` (git-ignored).

Copy rule: points only; never pitch tokens as profit or an investment.
