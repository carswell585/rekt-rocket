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
| **100x** | Extremely rare. **30% of rounds** even roll a chance, and only after a random time in **45–90s**, and only if the multiplier is **≥ 8x** or the streak is **≥ 12**. A tighter 5-row zig-zag red **cage** (lane shifts one column per row, faster fall, flanking traps outside the path). Still always geometrically reachable. | First eligible non-rug row after those gates; at most once | **+1.80x × gain** plus **70% of current** |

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
* Allowed in **30% of rounds** (`LEV_P100 = 0.30`), rolled at the start of the round. Never more than once.
* Only after a random time in **45–90s**, and only if **rm ≥ 8** or **streak ≥ 12**. Never during a rug wall, or if a rug is due in the next 3.5s; rugs are held back until the cage has passed.
* **5 rows**, 2-column travel lane. The lane **shifts by exactly one column** between consecutive rows (a zig-zag). Neighbouring reds use a fixed 22px body and no jitter.
* All cage candles fall **22% faster** (`CAGE_FALL = 1.22`) on top of the current game speed.
* The 100x sits on the middle row, in the **overlap column** of that row and the previous row, so you pass through it while weaving.
* Flanking **3x or 10x traps** may sit on the far outside of the entrance and exit rows. They are never in a travel lane and never 100x (liquidate) traps.
* The free space in each lane is at least **2 × rocket radius + 20px** (54px at the current 17px hitbox). Row spacing is at least **84px** and is grown if needed so that, at the current fall speed (using the faster of the current and target speed factors) and the rocket’s boosted lateral speed, a one-column shift has **24px of extra travel margin**. Every cage is validated against those rules before it is committed.

## Speed
At a multiplier of **10x or below**, fall speed and spawn cadence follow the original time-based ramp: fall `min(630, 250 + t × 2.3)` px/s (plus 70 in a bull run), row interval `max(0.27, 0.8 − t × 0.0045)` s.

Above 10x, both are multiplied by a speed factor that eases in from **1.00× at 10x** to **1.90× at 100x**:

`factor = 1 + 0.90 × ((rm − 10) / 90)^1.25`

Exact points on the curve: **5x and 10x = 1.000**, **11x = 1.003**, **50x = 1.327**, **99x = 1.888**, **100x = 1.900**. Spawn cadence is divided by the same factor so visual density stays similar.

When the multiplier drops (a red, a trap, or a life-cap clamp), the factor eases down with a **1s time constant** instead of snapping. It eases up faster (**0.35s**) after a gain. Rocket steering gets a modest boost: move speed and follow tightness scale by `1 + 0.70 × (factor − 1)` (about **1.63×** at 100x) so a zig-zag stays reachable. Once the factor is above ~1.02, the HUD shows **SPEED 1.6x** and faint motion streaks appear in the background.

## Look and hitboxes
Falling candles and the background chart use a TradingView-style look: crisp rectangular bodies, thin centered upper and lower wicks of varying length (including dojis and pin bars), and flat exchange colors (`#26a69a` green, `#ef5350` red) with no glow or gradient on the bodies. Whales are gold-outlined candles with a star, diamonds are faceted cyan candles, and a rug pull is a wide red bar with a long lower wick (a dump candle) and a “RUG” label.

You fly a small rocket (body, nose cone, fins, window, and a flickering exhaust that burns harder in a bull run), about 20% bigger than the old coin/bolt. **The rocket hitbox is a circle of radius 17 at the body center** (the old coin was 15) — a modest, fair bump. The nose sticks out a little past that circle; the exhaust is visual only and never collects or gets hit.

**Candle hitboxes use the rectangular body plus a small margin only.** Upper and lower wicks are visual; they do not collect, damage, or count as a close call. The rug wall’s long wick is also visual — only the wide body can hit you.

The background chart (when ticks are in) draws a short OHLC history with a faint price grid, right-hand axis labels, and a dashed current-price line. Copy still does not pitch tokens as investments or profit.

## Liquidation candles (`LIQ-CANDLES-v1`)
A **liquidation candle** is a new hazard, distinct from the existing 100x red trap (that trap only zeroes the multiplier and costs one life). Touching a liquidation candle ends the round at once: all three lives are lost, the multiplier is set to 0, the payout is 0, and the full stake is lost. The pack still tears open and you still get a score card — it is always REKT-styled, carries a **LIQUIDATED** badge, and records the cause (`reason: liq`).

**The diamond shield does not block it**, and neither does the short invuln after a normal hit. Cashing out before contact still keeps the winnings.

**Look and telegraph.** Black-and-red body, a skull, a pulsing crimson glow, and a **LIQ** tag. A column warning (skull, LIQ label, downward chevrons, pulsing red shaft) appears at the top of its column **0.70–1.00s** before the candle itself. After it appears, travel time down to the rocket is at least **0.95s** at the current fall speed, so there is always a fair reaction window. At 4x and above it may drift slightly toward the rocket (capped at 40px, under one column) — noticeable at high multipliers, still beatable.

**Fair spawn.** It is never placed in the only escape lane of a rug wall, and never in the 100x cage path. If a pending warning's column becomes a rug escape lane while the telegraph is up, the spawn is cancelled. At most one live liquidation candle (plus one pending warning). Grace period: no liquidation can be armed in the first **6s** of a round.

**Spawn rate** (per normal row, after the grace period, and never while a live liq or warning is already out, or inside the 2.7s cooldown):

`p = 0.22 × timeFactor × greedFactor × fallFactor`, clamped to 45%.

- `timeFactor` = 0.50 + 0.50 × clamp((t − 6) / 28, 0, 1) — ramps in over the next 28 seconds.
- `greedFactor` = 0.60 + 0.80 × clamp((multiplier − 1) / 4, 0, 1) — hanging around at 3–5x is riskier than cashing early.
- `fallFactor` = 1 + 0.40 × max(0, −momentum) — a falling live price raises the chance slightly (0 when the feed is offline).

**Measured balance** (fast simulated rounds, stake 100 pts; "loss" = payout < stake; recorded in `tests/liq-test.js`):

- **Typical human** (250ms reaction delay, imperfect aim, cashes at a target drawn uniformly from 1.5x–5x): **320 rounds**, loss rate **54.4%** (win 45.6%), liquidated in 23.1%, average return **1.229×** the stake. Target band is 45–55% losses.
- **Idle** (never moves, never cashes): **120 rounds**, loss rate **100.0%**, liquidated in 65.8%, average return **0×**.
- **Skilled** (tight aim, short delay, plays for a big multiplier / the 100x cap): **140 rounds**, win rate **58.6%** (loss 41.4%), still liquidated in 27.9%, average return **3.089×** the stake.

Copy rule still holds: points only; never pitch tokens as profit or an investment.

## Score-card packs & collection (`CARD-PACKS-v1`)
Every round ends on a sealed foil pack themed to the coin you played (BTC gold, ETH indigo, SOL violet/green). Tear it open to reveal that round's **score card**.

**Opening.** Swipe or drag across the pack (about 75% of its width finishes the tear, letting go past 70% completes it). Fallbacks: tap-and-hold the pack, tap **TEAR OPEN**, or press `Space`/`Enter`. The foil peels with particles and a rip sound, the card slides up, flips and flashes in its rarity colour (about 2.5s). Players who have opened a pack before get a **SKIP** button. After the reveal: **SHARE**, **COLLECTION**, **NEXT WAGER**. Drag over the card to tilt the holo.

**What is on a card.** OPEN and CLOSE price with % change and an up/down colour (shows `--` and "OFFLINE" when no live price was available; the sparkline then draws your multiplier path), wager, final multiplier, payout, net, bankroll after, peak multiplier, time survived, greens caught, best streak, reds hit, traps dodged, traps hit, 3x/10x/100x grabs, rugs dodged, bull runs, lives left, max speed reached, result (cashed out / rugged / 100x cap / market close), date and time, a short pilot hash, a serial like `#A7F3-0291`, a generated title, badges and the rarity.

**Unique by design.** A card is derived from a seed made of the round's stats plus a random salt (deterministic: same seed = same card, pixel for pixel). The seed picks the background pattern (grid, hex, rays, waves, circuit, rain, ...), frame style, rocket trail, planet and glow, and a holo effect per rarity. The sparkline is the real price path from OPEN to CLOSE as mini candlesticks. Busted or liquidated rounds still give a **REKT** card.

**Rarity** (highest match wins): Mythic = 100x cap hit or a 100x grab; Legendary = final >= 25x or peak >= 50x; Epic = final >= 10x, peak >= 20x or three 10x grabs; Rare = final >= 3x, peak >= 6x, a 10x grab, a bull run or a 25+ streak; otherwise Common.

**Badges:** 100X CAP, 100X HUNTER, LIQUIDATED / REKT, DIAMOND HANDS, BULL RIDER, CASHED OUT, MARKET SURVIVOR, FLAWLESS, IRON STREAK, LEVERAGE JUNKIE, TRAP DODGER, RUG RUNNER, SPEED DEMON.

**Collection.** Cards are saved to `localStorage` (`rekt_cards_v1`) as seed + stats + price path, never images, and re-drawn on demand. Capped at 200 cards: oldest Common/Rare/Epic go first, **Legendary and Mythic are always kept**. Open it from the title (`COLLECTION` / `C`) or the result card. Sort by rarity or newest, drag/scroll, tap a card for the large view (arrow keys to flip). Practice cards (marked PRACTICE) and rounds that crossed the 00:00 UTC reset are shown but not saved. **EXPORT JSON** downloads the collection; the importer re-derives every card's id/seed and rejects edited cards, so this is ready for cross-device collecting later. No backend.

**Sharing.** SHARE renders the card to a 640x960 PNG with the canvas and uses the Web Share API with the file (plus text and the game URL) when the browser supports it, otherwise downloads the PNG. Points only, no real money.

**play.fun timing.** The `addPoints`/`endGame` submit is queued at round end and fired about 0.7s after the reveal (or when leaving the result screen, or after 25s of an unopened pack), so the SDK save modal never collides with the animation. While the SDK modal is open (`GamePause`) the pack animation is held. If `cards.js` fails to load the old result screen is used.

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
5. Push; wait 1–3 min for Pages; `curl -sL https://carswell585.github.io/rekt-rocket/ | grep LIQ-CANDLES-v1`.

The game pauses on the SDK's `GamePause`/`GameResume` events. If the SDK fails to load, the game stays fully playable.

Layout follows the play.fun iframe rules: full-height flex column, `#main` is the only shrinking element, a 90 px top spacer
appears when the URL has `?inDashboard=true` (clears play.fun's header), SDK `--ogp-safe-top-inset` is honoured, no `position:fixed`.

## Tests
`tests/bank-test.js` (Playwright): the bankroll suite (stake UI, payout math, life caps, red penalty, bust/practice, daily reset, checksum, SDK deltas, bots, coin-select flow), leveraged-candle rates, 100x rarity over many simulated rounds, 100x cage geometry (200+ generated zig-zag cages, all reachable at the current speed), the multiplier speed curve and drop easing, reward and trap/liquidation math, the shield on traps, 393×852 / 1280×800 layout, and zero console errors. `tests/feed-test.js` covers the live price mapping. `tests/liq-test.js` covers liquidation candles (instant wipe, shield/invuln do not block, cash-out-before-contact, telegraph and fair-spawn guarantees, rug/cage escape lanes, bot calibration, and the phone/desktop screenshots). `tests/cards-test.js` covers the packs: OPEN/CLOSE capture with a mocked feed (live and offline), every stat drawn on the card, determinism and 50-round pixel-hash uniqueness, rarity mapping, tear by drag/hold/button/keyboard, skip, collection save/sort/cap/protected/export/import/tamper, PNG export and share, SDK queueing and modal pause, and the phone/desktop card screenshots. Screenshots go to `screenshots-review/` (git-ignored).

Copy rule: points only; never pitch tokens as profit or an investment.
