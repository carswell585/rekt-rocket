# Rekt Rocket

A 60–180 second portrait arcade game for [play.fun](https://play.fun). You fly a small rocket through falling market candles in **Rekt Rocket**.
Wager part of your **daily 1,000-point bankroll**, catch **green candles** (leverage up), dodge **red dumps** (leverage down), survive the **RUG PULL**, and finish the day with the biggest balance.

**Points only.** No real money, no purchases, no tokens, no deposits or withdrawals. Not financial advice, not an investment.

No build step, no assets, no libraries: `index.html` + `game.js` + `config.js`. Art and audio are generated in code (Canvas 2D + WebAudio).

## How it plays
1. **Daily bankroll.** Every unique player starts each UTC day with **1,000 points**. It resets at **00:00 UTC** (the game shows the countdown). Identity = the play.fun player ID from the SDK (`pf-<playerId>`), or a random id in localStorage (`anon-…`) when standalone.
2. **Coin select** before every round (including after a result, and for practice rounds when busted): pick **BTC**, **ETH**, or **SOL**. Each row shows the live USD price and the short-term up/down %. The last choice is preselected — one tap on **CONTINUE WITH <coin>** (or on the selected row, or `Enter`) keeps it and moves on. The live feed switches to that coin before the wager screen and the round start.
3. **Call it: LONG or SHORT** (`LEVERAGE-CALL-v1`, `CAP-HOLD-v1`) after the coin pick: one tap on **▲ LONG** (right if the close ends *above* the open) or **▼ SHORT** (right if it ends *below*). Keys `L`/`←` and `S`/`→`. There is no default, you must choose. The pick screen (and a brief round-start banner) reminds you: **LONG OR SHORT, THE ROCKET ALWAYS WANTS GREEN CANDLES.** Greens build leverage; your call decides if that leverage wins or loses. Details in "Long / short call" below.
4. **Wager screen** after the call: chips **10% / 25% / 50% / ALL IN**, a slider, ±1/±10/±100 buttons, or type any amount (1 … balance; keyboard digits work too). The stake leaves the bankroll when the round starts (saved immediately, so reloading mid-round does not refund it). A “change market” line returns to coin select.
5. **Play the round.** Your **LEVERAGE** starts at **0x** and is collected by catching candles (greens +1 unit each, boosts +3 / +10 / +100). The round settles in two steps: **LEVERAGE × %MOVE = LEVERAGED %**, then **LEVERAGED % × WAGER = POINTS**. %MOVE is open→close, signed by your call (positive if you were right, negative if wrong), and a loss is capped at −100% of the wager. The live projected result (what a cash-out right now would give) shows on the HUD and on the cash-out button.
6. **Cash out** any time with **one tap** on the big **CASH OUT** button (or `C` / `X`): no confirmation, no hold. Dying (3 hearts), the 3:00 market close, or hitting the cap also ends the round at the leverage you hold.
7. **Busted?** At 0 points: "busted for today, come back after the reset". Free **practice rounds** follow the same coin-select → start flow and never change the balance.
8. Goal: finish the day with the largest balance. Balance is capped at 500,000.

## Leverage rules (exact)
**LEVERAGE** is the one number the round builds (the old "multiplier", renamed). A normal green adds **+0.1x** (`GREEN_UNIT` in `config.js`). **10 greens = 1x, 20 greens = 2x** (times streak gain). The **3x / 10x / 100x boost candles** add a full **+3 / +10 / +100**, independent of `GREEN_UNIT` — a 10x boost is actually +10x, not 10 × 0.1. `LEV_UNIT` is kept at 1 for compatibility and is not used for greens or boosts.

| Event | Effect on LEVERAGE |
|---|---|
| Round start | **0x** |
| Green candle | **+0.1x × gain** (ten greens = 1x at gain 1) |
| 3x / 10x / 100x boost candle (green) | **+3 / +10 / +100** (full value, not scaled by `GREEN_UNIT` or by gain) |
| Whale (gold star) | **+0.6x × gain** (six greens) |
| Red candle hit (costs a heart, resets streak) | loses the larger of **0.5x** or **35% of current leverage**. A diamond shield absorbs the hit and the loss. |
| 3x / 10x red trap | loses the larger of **3x** or **50%** / the larger of **10x** or **70%** of current |
| 100x red trap | **everything** (leverage to 0), costs a heart |
| Rug pull dodged | **+0.7x × gain** |
| Close call (near miss on a red) | +0.015x |
| Bull run starts (25-streak, then every +25) | +0.6x, and *additive* gains are doubled for 8 s |
| Time drain (outside bull run and safe zones) | −0.006x per second (paused while leverage is pinned at the life cap) |
| Life caps (pin, play continues) | **100x** with 3 lives, **50x** with 2 lives, **10x** with 1 life. Reaching the cap pins leverage there: greens and boosts cannot push it higher. A **CAPPED / MAX LEV** badge appears, with a hint to cash out when your call is winning. The round does **not** auto cash out — you keep playing until you cash out (one tap), die, get liquidated, or the market closes. Reds, traps, and life loss still apply (losing a life immediately clamps leverage down to the new cap). If a bull run restores a life, the cap goes back up; the leverage itself is not restored. |
| Floor | 0x |

*gain* = `(1 + 0.25 × min(6, floor(streak/5)))` × (2 in a bull run). A missed green costs 2 streak. Live-price momentum changes the green/red mix (25–75% red), never the leverage values.

**Unit mapping.** Greens are the slow drip (0.1x each); boosts are the jumps. Thresholds that were "N greens" in the previous 1-unit build are the same number of greens, so they now sit at 0.1× that leverage: the 100x cage unlocks at **3.0x** (about 30 greens, or a 3x boost) or streak ≥ 12; liquidation drift and greed start around **2.0x** (about 20 greens). The speed knee stays at **10x**, so the field only speeds up after a 10x boost or a very long greens-only run. Life caps stay 10 / 50 / 100. HUD leverage is shown to **1 decimal** (e.g. `2.3x LEV`).

The HUD shows **MAX 100x LEV** (or 50x / 10x) next to the hearts. When leverage is pinned at the cap it reads **CAPPED · MAX 100x LEV** in gold, and a small hint says “Capped, cash out when your call is winning.” When the cap drops (a lost life), the label slams red and a banner reads “MAX DROPPED TO 50x”. The leverage number visibly crashes on a red hit.

## Leverage candles (boosts and traps)
Random juiced-up candles with a glowing outline, a pulsing `3x` / `10x` / `100x` tag, sparks, and a distinct sound. They are **not** the overall leverage: a green one is a **boost** that adds that many bips to your leverage; a red one is a **trap**. Live-price momentum shifts the rates: a rising market multiplies green-boost chances by up to **1.35×** and red-trap chances by as little as **0.65×**; a falling market does the opposite.

### Green boosts (grab these)
| Tier | How it appears | Base chance | Reward (then the life cap pins; play continues) |
|---|---|---|---|
| **3x** | Easy. A normal green in ordinary surroundings, no extra reds. | **12% per normal row** from the start of the round | **+3 leverage** (3 bips) |
| **10x** | Uncommon, after 12s. Its own row: the 10x sits in a 2-column lane, reds flank the outside, and it falls **16% faster**. | **2.8% per row** after 12s | **+10 leverage** |
| **100x** | Extremely rare. **30% of rounds** even roll a chance, and only after a random time in **45–90s**, and only if leverage is **≥ 3.0x** or the streak is **≥ 12**. A tighter 5-row zig-zag red **cage** (lane shifts one column per row, faster fall, flanking traps outside the path). Still always geometrically reachable. | First eligible non-rug row after those gates; at most once | **+100 leverage** (usually straight to the cap) |

A grab shows a big **10x BOOST!** (or 3x / 100x) float, a banner, and a celebration burst.

### Red leverage traps (avoid these)
Random traps, never placed inside a green boost lane or cage, never spawned on top of the player (they appear at the top of the screen, 100x traps even higher at y≈−140 so they’re telegraphed earlier). A glowing red outline and a pulsing leverage tag; 100x traps also say **LIQ**.

| Trap | Mix among traps | Penalty (plus a heart; shield still absorbs the whole hit) |
|---|---|---|
| **3x** | 70% | loses the larger of **3x** or **50% of current leverage** |
| **10x** | 20% | loses the larger of **10x** or **70% of current** |
| **100x** | 10% | **LIQUIDATED**: leverage goes to **0**, a heart is lost, “LIQUIDATED” banner |

Base trap chance is **7% per normal row**, with a 2-row cooldown so they don’t stack, and the same live-price shift as above (more traps in a falling market). Hitting one does not auto cash out.

### 100x cage rules
* Allowed in **30% of rounds** (`LEV_P100 = 0.30`), rolled at the start of the round. Never more than once.
* Only after a random time in **45–90s**, and only if **leverage ≥ 3.0x** or **streak ≥ 12**. Never during a rug wall, or if a rug is due in the next 3.5s; rugs are held back until the cage has passed.
* **5 rows**, 2-column travel lane. The lane **shifts by exactly one column** between consecutive rows (a zig-zag). Neighbouring reds use a fixed 22px body and no jitter.
* All cage candles fall **22% faster** (`CAGE_FALL = 1.22`) on top of the current game speed.
* The 100x sits on the middle row, in the **overlap column** of that row and the previous row, so you pass through it while weaving.
* Flanking **3x or 10x traps** may sit on the far outside of the entrance and exit rows. They are never in a travel lane and never 100x (liquidate) traps.
* The free space in each lane is at least **2 × rocket radius + 20px** (54px at the current 17px hitbox). Row spacing is at least **84px** and is grown if needed so that, at the current fall speed (using the faster of the current and target speed factors) and the rocket’s boosted lateral speed, a one-column shift has **24px of extra travel margin**. Every cage is validated against those rules before it is committed.

## Speed
At a leverage of **10x or below**, fall speed and spawn cadence follow the original time-based ramp: fall `min(630, 250 + t × 2.3)` px/s (plus 70 in a bull run), row interval `max(0.27, 0.8 − t × 0.0045)` s.

Above 10x LEV, both are multiplied by a speed factor that eases in from **1.00× at 10x** to **1.90× at 100x**:

`factor = 1 + 0.90 × ((leverage − 10) / 90)^1.25`

Exact points on the curve: **5x and 10x = 1.000**, **11x = 1.003**, **50x = 1.327**, **99x = 1.888**, **100x = 1.900**. Spawn cadence is divided by the same factor so visual density stays similar.

When leverage drops (a red, a trap, or a life-cap clamp), the factor eases down with a **1s time constant** instead of snapping. It eases up faster (**0.35s**) after a gain. Rocket steering gets a modest boost: move speed and follow tightness scale by `1 + 0.70 × (factor − 1)` (about **1.63×** at 100x) so a zig-zag stays reachable. Once the factor is above ~1.02, the HUD shows **SPEED 1.6x** and faint motion streaks appear in the background.

## Look and hitboxes
Falling candles and the background chart use a TradingView-style look: crisp rectangular bodies, thin centered upper and lower wicks of varying length (including dojis and pin bars), and flat exchange colors (`#26a69a` green, `#ef5350` red) with no glow or gradient on the bodies. Whales are gold-outlined candles with a star, diamonds are faceted cyan candles, and a rug pull is a wide red bar with a long lower wick (a dump candle) and a “RUG” label.

You fly a small rocket (body, nose cone, fins, window, and a flickering exhaust that burns harder in a bull run), about 20% bigger than the old coin/bolt. **The rocket hitbox is a circle of radius 17 at the body center** (the old coin was 15) — a modest, fair bump. The nose sticks out a little past that circle; the exhaust is visual only and never collects or gets hit.

**Candle hitboxes use the rectangular body plus a small margin only.** Upper and lower wicks are visual; they do not collect, damage, or count as a close call. The rug wall’s long wick is also visual — only the wide body can hit you.

The background chart (when ticks are in) draws a short OHLC history with a faint price grid, right-hand axis labels, and a dashed current-price line. Copy still does not pitch tokens as investments or profit.

## Liquidation candles (`LIQ-CANDLES-v1`)
A **liquidation candle** is a new hazard, distinct from the existing 100x red trap (that trap only zeroes the leverage and costs one life). Touching a liquidation candle ends the round at once: all three lives are lost, leverage is set to 0, and the round settles at **−100%**: the full wager is lost. The pack still tears open and you still get a score card — it is always REKT-styled, carries a **LIQUIDATED** badge, and records the cause (`reason: liq`).

**The diamond shield does not block it**, and neither does the short invuln after a normal hit. Cashing out before contact still settles normally.

**Look and telegraph.** Black-and-red body, a skull, a pulsing crimson glow, and a **LIQ** tag. A column warning (skull, LIQ label, downward chevrons, pulsing red shaft) appears at the top of its column **0.70–1.00s** before the candle itself. After it appears, travel time down to the rocket is at least **0.95s** at the current fall speed, so there is always a fair reaction window. At 2.0x LEV and above it may drift slightly toward the rocket (capped at 40px, under one column) — noticeable at high leverage, still beatable.

**Fair spawn.** It is never placed in the only escape lane of a rug wall, and never in the 100x cage path. If a pending warning's column becomes a rug escape lane while the telegraph is up, the spawn is cancelled. At most one live liquidation candle (plus one pending warning). Grace period: no liquidation can be armed in the first **6s** of a round.

**Spawn rate** (per normal row, after the grace period, and never while a live liq or warning is already out, inside the 2.7s cooldown, or within 1.4s of a safe zone): `LIQ_P0 = 0.18` in `LEVERAGE-CALL-v1` (it was 0.22 in the first liquidation build, 0.08 while a wrong call lost the whole wager). Now that a wrong call only loses a leveraged %, liquidation is the main way to lose the whole wager, so it is back up.

`p = 0.18 × timeFactor × greedFactor × fallFactor`, clamped to 45%.

- `timeFactor` = 0.50 + 0.50 × clamp((t − 6) / 28, 0, 1) — ramps in over the next 28 seconds.
- `greedFactor` = 0.60 + 0.80 × clamp(leverage / 2.0, 0, 1) — hanging around at high leverage is riskier than cashing early.
- `fallFactor` = 1 + 0.40 × max(0, −momentum) — a falling live price raises the chance slightly (0 when the feed is offline).

**Measured balance** lives in the long/short section below (it includes the call and the leverage settlement). Liquidation alone: a typical bot is liquidated in about 7% of rounds, an idle bot in ~66%, a skilled price-aware bot in ~16% (playing longer, including holding at the cap until the call is winning, raises that risk).

Copy rule still holds: points only; never pitch tokens as profit or an investment.

## Long / short call and leverage settlement (`LEVERAGE-CALL-v1`)
Points only. Flow: market → **LONG / SHORT** → wager → round. The **open price** and its timestamp are recorded when the round starts (if the feed comes up within the first 6s it is recorded then); the **close price** and timestamp when it ends (cash-out, death, market close, or liquidation). Hitting a life cap no longer ends the round.

**Settlement.** %MOVE = (close − open) / open, signed by the call (LONG: positive when price rose; SHORT: positive when price fell).
1. `LEVERAGE × %MOVE = LEVERAGED %`, e.g. **37x × +0.42% = +15.54%**
2. `LEVERAGED % × WAGER = POINTS`, e.g. **+15.54% × 100 pts = +15.54 pts**; return = wager + points

| Outcome | Rule |
|---|---|
| **Right call** | leveraged % is positive; points = wager × leveraged %; no upper cap |
| **Wrong call** | leveraged % is **negative** (leverage × the negative call-signed move). Capped at **−100%** of the wager, so a loss can never exceed the wager and the return is never below 0 |
| **Flat** (close == open at feed precision) | 0 points, wager returned |
| **Liquidation** | −100%, return 0, on any call |
| **No price** (feed offline for the whole round) | void call: 0 points, wager returned (a dead feed never punishes anyone) |
| **Practice** (busted) | no wager, no points, the call is still recorded on the card |

There is no price bonus formula any more (the old `PRICE_BONUS_K` is gone) and a wrong call no longer wipes the wager by itself. Bankroll and returns are now fractional (rounded to 0.01); the play.fun submit uses the whole-point peak. Sub-1-point dust is swept to 0 so "busted" is exact.

**HUD** (compact, over a dark backing so falling candles never muddy it; it ends at y≈134 of 640, versus ~240 before): hearts and `MAX 100x LEV`, the big overall **`37.0x LEV`**, the projected **P&L** with its first step (`37.0x × +0.050% = +1.85%`), a call chip **`▲ LONG ✔ WINNING` / `▼ SHORT ✘ LOSING`** (green/red by whether your call is right at that moment), the live price in **green when above the round's open and red when below** (independent of your call), `▲ ABOVE OPEN +0.050%` / `▼ BELOW OPEN`, the open price, and a **mini chart strip** with the live price line, the dashed OPEN line (washed green above, red below), a start marker, and a **▲ LONG / ▼ SHORT** tag at the open. The cash-out button shows step 2: `+1.85% × 100 pts = +1.85 pts → returns 101.85`.

**One-click cash out.** A full-width 332×48 button at the bottom of the screen, always reachable. One tap/click, no confirmation, no hold. Keys `C` and `X`. A tap that lands within the first 0.2s of a round is ignored (it is the tap from the wager screen).

**Safe zones.** Every 60s of play (at 60s and 120s) spawning stops, the field empties (no new candle of any kind, no red/boost/liquidation, no telegraph — rug and liquidation warnings are never armed in the 1.4s before it), then a **SAFE ZONE** band with a countdown holds for **5.5s** with the field completely empty. The leverage drain is paused inside it. Use it to cash out or check price, points and leverage. The HUD shows `SAFE ZONE IN Ns` for the last 15s before one.

**Score card.** The math is big and in two steps: `[LEVERAGE 37.0x] × [LONG % MOVE +0.34%] = [LEVERAGED % +12.69%]`, then `[LEVERAGED % +12.69%] × [WAGER 100 pts] = [POINTS +12.69 pts · RETURN 112.69]`. A wrong call shows negative numbers (the box says `LEVERAGED % (CAP)` when it hit −100%), a liquidation says `LIQUIDATED · FULL LOSS`. Above it: OPEN and CLOSE price each with local date, time (seconds) and zone label, `▲ LONG ✓ WIN` or `▼ SHORT ✗ LOSE` (a liquidated card shows LOSE even if the price moved in the call's favour; flat stays FLAT), and the mini chart with the dashed open line, the LONG/SHORT marker, winning/losing shading and START/END clock times. Badges `CALLED IT` / `WRONG CALL`; a round that lost half the wager or more (or was liquidated) is REKT-styled. Older cards (no call) render with a plain "FINAL LEVERAGE / wager / return / net" block.

**Measured balance** (fast simulated rounds, `GREEN_UNIT = 0.1`, boosts +3/+10/+100, life cap pins and play continues, random-walk price at 0.03%/√s, wager 100; `tests/liq-calib.js`, n = 400 typical / 240 aware / 200 skilled / 200 skilled-aware / 200 cap-wait / 160 idle; "win" = return above the wager, "avg return" = average return ÷ wager; results in `tests/pick-calib-results.json`):

| Bot | Win | Lose | Liquidated | Avg return | Median leverage | Mean time |
|---|---|---|---|---|---|---|
| Typical (250 ms reaction, imperfect aim, random call, cashes at 1.5–4x) | 48% | 49% | 7% | 0.93 | 3.5x | 13s |
| Typical, price-aware (cashes only while its call is winning) | 55% | 41% | 16% | 0.84 | 3.4x | 17s |
| Skilled (never cashes; plays until death, liquidation, or market close) | 30% | 70% | 37% | 0.63 | 2.8x | 47s |
| Skilled, price-aware (cashes at 2–8x while the call is winning) | 66% | 30% | 17% | 0.84 | 4.8x | 26s |
| Capped, waits for the call to be winning, then cashes | 39% | 59% | 35% | 0.66 | 2.7x | 37s |
| Idle (never moves) | 7% | 70% | 61% | 0.39 | 0x | 20s |

Honest read: the call is a coin flip (price is a random walk in the sim), so a typical player's average return sits near 1.0 (0.93 here). Skill shows up as a higher *win rate* when you only bank while your call is ahead (55% vs 48%), not as free money — holding longer also means more liquidations, so the average return is a bit lower (0.84). A skilled bot that cashes early while winning is the strongest skilled line (66% wins, 0.84). Playing all the way without cashing is worse now that the cap no longer auto-cashes (0.63, ~47s, 37% liquidated; about 47% of those bots actually hit the cap). The new cap-and-wait bot — hold until the life cap, then cash only when the call is winning — wins 39% with an average return of 0.66: it banks some bigger hits (mean leverage 6.8x) but only about 38% reach the cap, and holding that long leaves more time for liquidation (35%). An idle player loses about 60% of what they wager.

**Feed.** See "Live prices": Coinbase Exchange ticker WebSocket, free, no key. Real rates measured from a browser (`tests/feed-live.js`, 20s per coin, this box): **BTC ~28–34 updates/s, ETH ~6.5/s, SOL ~3–5/s**, and every second covered by at least one tick thanks to the 0.85s REST top-up (max tick age 0.67–0.86s). The REST fallback at 1 req/s per coin covered 40/40 seconds with 0 errors and 0 HTTP 429 in a 40s node run (`tests/feed-rate.js`).

## Score-card packs & collection (`CARD-PACKS-v1`)
Every round ends on a sealed foil pack themed to the coin you played (BTC gold, ETH indigo, SOL violet/green). Tear it open to reveal that round's **score card**.

**Opening.** Swipe or drag across the pack (about 75% of its width finishes the tear, letting go past 70% completes it). Fallbacks: tap-and-hold the pack, tap **TEAR OPEN**, or press `Space`/`Enter`. The foil peels with particles and a rip sound, the card slides up, flips and flashes in its rarity colour (about 2.5s). Players who have opened a pack before get a **SKIP** button. After the reveal: **SHARE**, **COLLECTION**, **NEXT WAGER**. Drag over the card to tilt the holo.

**What is on a card.** OPEN and CLOSE price with % change and an up/down colour (shows `--` and "OFFLINE" when no live price was available; the sparkline then draws your leverage path), the two-step leverage math (leverage × %move = leveraged %, × wager = points), wager, return, net, bankroll after, peak leverage, time survived, greens caught, best streak, reds hit, traps dodged, traps hit, 3x/10x/100x boosts, rugs dodged, bull runs, lives left, max speed reached, result (cashed out / rugged / market close / liquidated; a 100X CAP badge still appears if you hit the cap and later cashed out), date and time, a short pilot hash, a serial like `#A7F3-0291`, a generated title, badges and the rarity.

**Unique by design.** A card is derived from a seed made of the round's stats plus a random salt (deterministic: same seed = same card, pixel for pixel). The seed picks the background pattern (grid, hex, rays, waves, circuit, rain, ...), frame style, rocket trail, planet and glow, and a holo effect per rarity. The sparkline is the real price path from OPEN to CLOSE as mini candlesticks. Busted or liquidated rounds still give a **REKT** card.

**Rarity** (highest match wins, judged on the leverage collected): Mythic = 100x cap hit or a 100x boost; Legendary = final ≥ 25x or peak ≥ 50x; Epic = final ≥ 10x, peak ≥ 20x or three 10x boosts; Rare = final ≥ 3x, peak ≥ 6x, a 10x boost, a bull run or a 25+ streak; otherwise Common.

**Badges:** 100X CAP, 100X HUNTER, LIQUIDATED / REKT, DIAMOND HANDS, BULL RIDER, CASHED OUT, CALLED IT, WRONG CALL, MARKET SURVIVOR, FLAWLESS, IRON STREAK, BOOST JUNKIE, TRAP DODGER, RUG RUNNER, SPEED DEMON.

**Collection.** Cards are saved to `localStorage` (`rekt_cards_v1`) as seed + stats + price path, never images, and re-drawn on demand. Capped at 200 cards: oldest Common/Rare/Epic go first, **Legendary and Mythic are always kept**. Open it from the title (`COLLECTION` / `C`) or the result card. Sort by rarity or newest, drag/scroll, tap a card for the large view (arrow keys to flip). Practice cards (marked PRACTICE) and rounds that crossed the 00:00 UTC reset are shown but not saved. **EXPORT JSON** downloads the collection; the importer re-derives every card's id/seed and rejects edited cards, so this is ready for cross-device collecting later. No backend.

**Sharing.** SHARE renders the card to a 640x960 PNG with the canvas and uses the Web Share API with the file (plus text and the game URL) when the browser supports it, otherwise downloads the PNG. Points only, no real money.

**play.fun timing.** The `addPoints`/`endGame` submit is queued at round end and fired about 0.7s after the reveal (or when leaving the result screen, or after 25s of an unopened pack), so the SDK save modal never collides with the animation. While the SDK modal is open (`GamePause`) the pack animation is held. If `cards.js` fails to load the old result screen is used.

## Controls
Drag (touch) / mouse / `← →` or `A D` · `Space`/`Enter`/tap = next screen · `C` or `X` (or one tap on the CASH OUT button) cash out · `P` pause · `M` mute. On the coin-select screen: `← →` / `1 2 3` pick a market, `Enter` continues. On the pick screen: `L` / `←` / `1` = LONG, `S` / `→` / `2` = SHORT, `Esc` goes back. On the wager screen: digits type an amount, `← →` ±10, `↑ ↓` ±100, `L` / `S` flip the call, `Esc` returns to the pick screen.

## Live prices
Every round starts on a **coin-select** screen for **BTC**, **ETH**, or **SOL** (the last choice is remembered). The game streams live USD prices for all three from Coinbase Exchange's public ticker WebSocket (`wss://ws-feed.exchange.coinbase.com`, no API key) so each row can show a price and short-term %. **1 update per second, guaranteed.** The socket sends a ticker message on every trade, which is busy for BTC (about 30/s) but sparse for ETH and SOL (a few per second, sometimes a quiet second). The socket also subscribes to the `heartbeat` channel (1/s, used to detect a silent socket). If the active coin has had no tick for 0.85s, the game fetches Coinbase Exchange's public REST ticker (`/products/<id>/ticker`, no key, CORS-enabled) for that one coin, so the HUD price is refreshed at least once per second even when nobody trades. If the socket drops (or stays silent for 6s) the game polls all three coins from that REST ticker every second (3 requests/s total, against a public limit of 10/s per IP), with fallbacks per coin: Coinbase v2 spot → Kraken public ticker (one request for all three) → CoinGecko (throttled to once per 10s). All are free and need no key. Binance is not used. The HUD shows `LIVE 0.4s` (age of the last tick). Switching coins binds the already-cached feed for that symbol — no reconnect — before the wager screen and the round start.

Short-term momentum is the percent change over a rolling ~45s window, smoothed. A rising price shifts the falling mix toward more green candles; a falling price shifts it toward more red, clamped between 25% and 75% red so a run stays playable. Sensitivity is scaled per coin (BTC is calmer than SOL). A sharp pump can bring the next bull run a little sooner; a sharp dump can bring the next telegraphed rug pull a little sooner — still with a gap and a warning. If the feed fails, the mix goes back to the usual difficulty curve and the ticker shows **offline**. The game never waits on the network.

The background chart uses the live price when ticks are available. Copy does not pitch tokens as investments or profit.

## play.fun integration (code is wired, config is empty)
Without a game ID the game runs standalone: the SDK is never loaded, nothing is sent anywhere, and the leaderboard is off.

### Scoring mapping
* **Leaderboard score = the best balance reached after any round today** (`bank.peak`, UTC day). Total points play.fun holds for the player today equals that peak (e.g. a day that peaks at 2,000 shows 2,000, even if they later lose some).
* `flushScore` runs after a staked round ends: `delta = peak − max(submittedToday, getPoints()) − buffered`. If `delta > 0` it calls `addPoints(delta)` then `endGame()` (a blocking modal, so never mid-round) and waits out the SDK's ~5 s rate limit. Rounds that do not raise the day's peak submit nothing. Practice rounds never submit.
* New UTC day: bankroll, peak and submitted counters reset.

### Suggested anti-cheat limits (set when registering the game)
* `maxScorePerSession` ≈ **500000** (the table cap is 500,000; a round can never pay more than wager × (1 + leverage × %move), so a 1,000-point start stays far below it)
* `maxCumulativePointsPerDay` ≈ **500000**
* `maxSessionsPerDay` ≈ **30**
Tighten after watching real data. Real price moves are small (a BTC minute is ~0.05–0.1%), so even 100x leverage rarely pays more than ~+10% of the wager; **10,000–50,000** for both point limits is a sensible first guess.

### Tamper note (honest)
Balance lives in a checksummed localStorage blob. A hand-edited blob fails the check and the player gets a practice-only day. This is basic anti-tamper only: client-side JS can always be cheated (clear storage for a fresh 1,000, call functions in the console). The real guard is play.fun's server-side limits above plus its per-day point dedupe.

### Setup steps
1. Host the game (GitHub Pages: `https://carswell585.github.io/rekt-rocket/`).
2. On play.fun, create the game with that URL (portrait, platform `web`) and the limits above.
3. Put your **public creator API key** in `<meta name="x-ogp-key">` in `index.html` (or `PLAYFUN_API_KEY` in `config.js`). Never a secret key.
4. Put the **Game UUID** in `PLAYFUN_GAME_ID` in `config.js` (or rely on `?gameId=` in the iframe URL).
5. Push; wait 1–3 min for Pages; `curl -sL https://carswell585.github.io/rekt-rocket/ | grep CALL-WIN-LOSE-v1`.

The game pauses on the SDK's `GamePause`/`GameResume` events. If the SDK fails to load, the game stays fully playable.

Layout follows the play.fun iframe rules: full-height flex column, `#main` is the only shrinking element, a 90 px top spacer
appears when the URL has `?inDashboard=true` (clears play.fun's header), SDK `--ogp-safe-top-inset` is honoured, no `position:fixed`.

## Tests
`tests/bank-test.js` (Playwright): the bankroll suite (stake UI, payout math, life caps, red penalty, bust/practice, daily reset, checksum, SDK deltas, bots, coin-select flow), leveraged-candle rates, 100x rarity over many simulated rounds, 100x cage geometry (200+ generated zig-zag cages, all reachable at the current speed), the leverage speed curve and drop easing, boost and trap/liquidation math, the shield on traps, 393×852 / 1280×800 layout, and zero console errors. `tests/feed-test.js` covers the live price mapping. `tests/liq-test.js` covers liquidation candles (instant wipe, shield/invuln do not block, cash-out-before-contact, telegraph and fair-spawn guarantees, rug/cage escape lanes, bot calibration (win rate, average return, liquidation), and the phone/desktop screenshots). `tests/pick-test.js` covers the long/short call and leverage settlement (judge + two-step payout table, right/wrong/flat/liquidation/void, the −100% cap, open and close price and timestamps, the compact HUD: price green above open / red below, WINNING/LOSING chip, projected P&L text, mini chart strip tags, one-click cash-out by mouse and keys C/X, the two safe zones with the no-candle / no-telegraph guarantee, the 1 Hz feed heartbeat and REST fallbacks with faked sockets, the two-step math on the score card) and the phone/desktop screenshots. `tests/feed-rate.js` and `tests/feed-live.js` measure the real feed rates (need network). `tests/liq-calib.js` is the balance simulator. `tests/cards-test.js` covers the packs: OPEN/CLOSE capture with a mocked feed (live and offline), every stat drawn on the card, determinism and 50-round pixel-hash uniqueness, rarity mapping, tear by drag/hold/button/keyboard, skip, collection save/sort/cap/protected/export/import/tamper, PNG export and share, SDK queueing and modal pause, and the phone/desktop card screenshots. Screenshots go to `screenshots-review/` (git-ignored).

Copy rule: points only; never pitch tokens as profit or an investment.
