// Long/short call settled as leveraged % (LEVERAGE × %MOVE = LEVERAGED %, × WAGER = POINTS), compact price HUD, one-click cash-out, safe zones, 1 Hz feed heartbeat, new score-card fields.
// Run: node pick-test.js   (serves ../ locally; price feed is mocked or faked per scenario — no real network needed)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..'), shots = path.join(root, 'screenshots-review');
fs.mkdirSync(shots, { recursive: true });
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const f = path.join(root, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); });
const checks = [], errors = [];
const ok = (name, cond, detail) => { checks.push({ name, pass: !!cond, detail }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 360) : '')); };
const TXT_HOOK = () => {   // record every fillText (string + fillStyle) so the HUD can be asserted without OCR
  window.__txt = []; const o = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (s, x, y, w) { if (window.__txt.length < 3000) window.__txt.push([String(s), String(this.fillStyle).toLowerCase()]); return w == null ? o.call(this, s, x, y) : o.call(this, s, x, y, w); };
};
async function mk(browser, opts = {}) {
  const vp = opts.vp || { width: 393, height: 852 }, mobile = vp.width < 800;
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, acceptDownloads: true });
  if (!opts.liveFeed) await ctx.addInitScript(() => { window.__NO_FEED = true; });
  await ctx.addInitScript(TXT_HOOK);
  if (opts.init) await ctx.addInitScript(opts.init);
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|ERR_BLOCKED|Failed to load resource/.test(m.text())) errors.push((opts.tag || '') + ' console: ' + m.text()); });
  page.on('pageerror', e => errors.push((opts.tag || '') + ' pageerror: ' + e.message));
  return { ctx, page };
}
const S = (page, fn, arg) => page.evaluate(fn, arg);
const pos = async (page, x, y) => { const r = await page.evaluate(() => { const b = document.getElementById('c').getBoundingClientRect(); return { l: b.left, t: b.top, w: b.width, h: b.height }; }); return [r.l + x / 360 * r.w, r.t + y / 640 * r.h]; };
const click = async (page, x, y) => { const [px, py] = await pos(page, x, y); await page.mouse.click(px, py); };
const fresh = async (page, url) => { await page.goto(url); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(500); await page.evaluate(() => { const n = Date.now(), s = Math.floor(n / 86400000) * 86400000; window.__pd.setClock(s + 12 * 3600 * 1000 - n); }); };
const mockSeries = (page, p0) => S(page, (p0) => { const now = Date.now(), ser = []; let p = p0; for (let i = 0; i < 56; i++) { p = +(p0 + Math.sin(i / 6) * p0 * 0.0002 + ((i % 3) - 1) * p0 * 0.00004).toFixed(2); ser.push({ p, t: now - (56 - i) * 1000 }); } ser.push({ p: p0, t: now }); window.__pd.feedMock(ser, {}); }, p0);
// one staged round: enterCoin → confirm → pick → stake → start; then move the price by `delta` (fraction), force a multiplier, settle
const roundWith = (page, o) => S(page, (o) => {
  const pd = window.__pd; pd.enterCoin(); pd.confirmCoin(); pd.setPick(o.pick); pd.setStake(o.stake || 100); const before = pd.bank.bal; pd.startRound();
  const G = pd.G, open = G.open && G.open.p;
  if (o.delta != null && open) pd.feedApplyPrice(+(open * (1 + o.delta)).toFixed(4), Date.now() + 5);
  G.lives = 3; G.rm = o.rm; G.peakM = Math.max(1, o.rm);
  pd.endRound(o.reason || 'cash');
  return { pick: G.pick, res: G.pickRes, pct: G.pct, levPct: G.levPct, cpct: G.cpct, payout: G.payout, net: G.net, stake: G.stake, before, after: pd.bank.bal, open, close: G.closeInfo && G.closeInfo.p, openTs: G.open.ts, closeTs: G.closeInfo.ts, reason: G.reason, card: G.card && G.card.stats };
}, o);
const skipPack = (page) => page.evaluate(() => { if (window.__pd.state === 'over' && window.__pd.G.pack) window.__pd.packSkip(); });
const txt = (page) => S(page, () => window.__txt.slice());
const clearTxt = async (page) => { await S(page, () => { window.__txt.length = 0; }); await page.waitForTimeout(160); };

(async () => {
  await new Promise(r => srv.listen(0, r)); const url = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

  /* ───────── A. phone 393×852 ───────── */
  let { ctx, page } = await mk(browser, { tag: 'A' });
  await fresh(page, url);
  ok('LEVERAGE-CALL-v1 marker is exported and in index.html', (await S(page, () => window.__pd.PICK_MARKER)) === 'LEVERAGE-CALL-v1' && (await S(page, () => fetch('index.html').then(r => r.text()))).includes('LEVERAGE-CALL-v1'));
  ok('CALL-WIN-LOSE-v1 marker is in index.html', (await S(page, () => fetch('index.html').then(r => r.text()))).includes('CALL-WIN-LOSE-v1'));
  ok('CAP-HOLD-v1 marker is exported and in index.html', (await S(page, () => window.__pd.CAP_HOLD_MARKER)) === 'CAP-HOLD-v1' && (await S(page, () => fetch('index.html').then(r => r.text()))).includes('CAP-HOLD-v1'));
  const U = await S(page, () => ({ u: window.__pd.LEV_UNIT, g: window.__pd.GREEN_UNIT, green: window.__pd.consts.M_GREEN, boost3: window.__pd.levGain(3), boost10: window.__pd.levGain(10), boost100: window.__pd.levGain(100) }));
  ok('LEV_UNIT stays 1; GREEN_UNIT is 0.1x per normal green; boosts are a full +3 / +10 / +100, not 3 × 0.1', U.u === 1 && U.g === 0.1 && U.green === 0.1 && U.boost3 === 3 && U.boost10 === 10 && U.boost100 === 100, U);

  // judge + payout tables
  const J = await S(page, () => { const pd = window.__pd, j = pd.judgePick; return [j(100, 101, 'long'), j(100, 101, 'short'), j(100, 99, 'short'), j(100, 99, 'long'), j(100, 100, 'long'), j(100, 100, 'short'), j(null, 100, 'long'), j(100, null, 'short')].map(x => [x.state, x.pct]); });
  ok('judgePick: long right/short wrong on a rise, short right/long wrong on a fall', J[0][0] === 'right' && J[1][0] === 'wrong' && J[2][0] === 'right' && J[3][0] === 'wrong', J);
  ok('judgePick: equal open/close is flat; missing price is void', J[4][0] === 'flat' && J[5][0] === 'flat' && J[6][0] === 'void' && J[7][0] === 'void', J);
  const P = await S(page, () => { const pd = window.__pd, sp = pd.settlePayout; const R = (c) => ({ state: 'right', cpct: c }), Wg = (c) => ({ state: 'wrong', cpct: c });
    return [sp(100, 37, R(0.42), false), sp(100, 37, Wg(-0.42), false), sp(100, 50, Wg(-5), false), sp(100, 7, { state: 'flat', cpct: 0 }, false), sp(100, 12, { state: 'void', cpct: null }, false), sp(100, 9, R(0.5), true), sp(100, 0, R(0.5), false), sp(100, 80, R(2), false)]; });
  ok('step 1: 37x × +0.42% = +15.54% leveraged; step 2: +15.54% × 100 = +15.54 pts → returns 115.54', Math.abs(P[0].levPct - 15.54) < 1e-9 && Math.abs(P[0].pnl - 15.54) < 1e-9 && P[0].pay === 115.54, P[0]);
  ok('wrong call = negative leveraged % (−15.54% → −15.54 pts, returns 84.46)', Math.abs(P[1].levPct + 15.54) < 1e-9 && P[1].pay === 84.46 && Math.abs(P[1].pnl + 15.54) < 1e-9, P[1]);
  ok('a loss is capped at −100% of the wager (50x × −5% = −250% → −100%, returns 0, never negative)', P[2].levPct === -100 && P[2].pay === 0 && P[2].pnl === -100, P[2]);
  ok('flat close and no-price (void) rounds = 0 points (wager refunded)', P[3].pay === 100 && P[3].pnl === 0 && P[4].pay === 100 && P[4].pnl === 0, [P[3], P[4]]);
  ok('liquidation = −100% (returns 0) even on a right call; 0x leverage = 0 points', P[5].pay === 0 && P[5].pnl === -100 && P[6].pay === 100 && P[6].pnl === 0, [P[5], P[6]]);
  ok('a win is not capped (80x × +2% = +160% → returns 260)', P[7].levPct === 160 && P[7].pay === 260, P[7]);

  // flow: coin → pick → wager
  await mockSeries(page, 46000);
  await S(page, () => window.__pd.enterCoin()); await page.waitForTimeout(250);
  await S(page, () => window.__pd.confirmCoin()); await page.waitForTimeout(350);
  ok('flow: coin select → LONG/SHORT pick screen', (await S(page, () => window.__pd.state)) === 'pick');
  await page.screenshot({ path: path.join(shots, 'pick-1-phone.png') });
  await page.screenshot({ path: path.join(shots, 'cap-hold-1-pick-reminder-phone.png') });
  let t = await txt(page);
  ok('pick screen shows the two-step math and the −100% cap', t.some(s => /LEVERAGE × % MOVE/.test(s[0])) && t.some(s => /LEVERAGED %\s+×\s+WAGER\s+=\s+REKT FUEL/.test(s[0])) && t.some(s => /capped at −100%/.test(s[0])), t.filter(s => /LEVERAGE|WRONG/.test(s[0])));
  ok('pick screen reminds: long or short, the rocket always wants green candles', t.some(s => /LONG OR SHORT, THE ROCKET ALWAYS/.test(s[0])) && t.some(s => /WANTS GREEN CANDLES/.test(s[0])) && t.some(s => /Greens build leverage; your call decides if that leverage wins or loses/.test(s[0])), t.filter(s => /ROCKET|GREEN CANDLES|Greens build/.test(s[0])));
  await page.keyboard.press('Enter'); await page.waitForTimeout(150);
  ok('Enter alone does not skip the call (a choice is required)', (await S(page, () => window.__pd.state)) === 'pick');
  await page.keyboard.press('s'); await page.waitForTimeout(250);
  ok('key S picks SHORT and opens the wager screen', (await S(page, () => ({ st: window.__pd.state, p: window.__pd.BET.pick }))).p === 'short' && (await S(page, () => window.__pd.state)) === 'bet');
  await page.screenshot({ path: path.join(shots, 'pick-2-wager-phone.png') });
  const pill = await S(page, () => window.__pd.BL.pick); await click(page, pill.x + pill.w / 2, pill.y + pill.h / 2); await page.waitForTimeout(150);
  ok('tapping the call pill on the wager screen flips SHORT → LONG', (await S(page, () => window.__pd.BET.pick)) === 'long');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  ok('Esc on the wager screen goes back to the pick screen', (await S(page, () => window.__pd.state)) === 'pick');
  const shortR = await S(page, () => window.__pd.PL.short); await click(page, shortR.x + shortR.w / 2, shortR.y + shortR.h / 2); await page.waitForTimeout(250);
  ok('one tap on the SHORT card locks the call', (await S(page, () => ({ st: window.__pd.state, p: window.__pd.BET.pick }))).p === 'short');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150); await page.keyboard.press('Backspace'); await page.waitForTimeout(200);
  ok('Back from the pick screen returns to the market select', (await S(page, () => window.__pd.state)) === 'coin');

  // settlement matrix (open recorded at start, close recorded at the end, both timestamped)
  const M = {};
  M.longRight = await roundWith(page, { pick: 'long', delta: 0.001, rm: 37 });
  ok('LONG, price +0.10%, 37x LEV → RIGHT: 37 × 0.1% = +3.7% → +3.7 pts → returns 103.7', M.longRight.res === 'right' && Math.abs(M.longRight.levPct - 3.7) < 1e-3 && M.longRight.payout === 103.7 && M.longRight.net === 3.7 && Math.abs(M.longRight.after - (M.longRight.before + 3.7)) < 0.011, M.longRight);
  ok('open price + time recorded at start, close price + time at the end', M.longRight.open === 46000 && M.longRight.close > 46000 && M.longRight.closeTs >= M.longRight.openTs && M.longRight.openTs > 1e12, { o: M.longRight.open, c: M.longRight.close, ots: M.longRight.openTs, cts: M.longRight.closeTs });
  ok('card stats carry pick, result, open/close timestamps and the leveraged %', M.longRight.card.pick === 'long' && M.longRight.card.pickRes === 'right' && M.longRight.card.openTs === M.longRight.openTs && M.longRight.card.closeTs === M.longRight.closeTs && Math.abs(M.longRight.card.levPct - 3.7) < 1e-3, M.longRight.card);
  await skipPack(page);
  M.shortRight = await roundWith(page, { pick: 'short', delta: -0.001, rm: 20 });
  ok('SHORT, price −0.10%, 20x → RIGHT: +2% → +2 pts, returns 102', M.shortRight.res === 'right' && M.shortRight.payout === 102 && M.shortRight.net === 2, M.shortRight);
  await skipPack(page);
  M.longWrong = await roundWith(page, { pick: 'long', delta: -0.001, rm: 50 });
  ok('LONG, price −0.10%, 50x → WRONG: −5% → −5 pts (not the whole wager), returns 95', M.longWrong.res === 'wrong' && M.longWrong.payout === 95 && M.longWrong.net === -5 && Math.abs(M.longWrong.levPct + 5) < 1e-3, M.longWrong);
  await skipPack(page);
  M.shortWrong = await roundWith(page, { pick: 'short', delta: 0.01, rm: 100 });
  ok('SHORT, price +1.00%, 100x → WRONG: −100% cap, wager lost (returns 0), never below', M.shortWrong.res === 'wrong' && M.shortWrong.payout === 0 && M.shortWrong.net === -100 && M.shortWrong.levPct <= -99.99, M.shortWrong);
  await skipPack(page);
  M.flat = await roundWith(page, { pick: 'long', delta: 0, rm: 7 });
  ok('flat close (close == open) = 0 points, wager refunded', M.flat.res === 'flat' && M.flat.payout === 100 && M.flat.net === 0 && M.flat.after === M.flat.before, M.flat);
  await skipPack(page);
  M.liq = await roundWith(page, { pick: 'long', delta: 0.005, rm: 9, reason: 'liq' });
  ok('liquidation loses the whole wager even on a right call', M.liq.payout === 0 && M.liq.net === -100 && M.liq.reason === 'liq', M.liq);
  await skipPack(page);
  M.lowLev = await roundWith(page, { pick: 'short', delta: -0.001, rm: 0.6, reason: 'dead' });
  ok('right call with 0.6x leverage pays only 0.06% (+0.06 pts)', M.lowLev.res === 'right' && M.lowLev.payout === 100.06 && M.lowLev.net === 0.06, M.lowLev);
  await skipPack(page);
  const V = await S(page, () => { const pd = window.__pd; pd.feedGoOffline(); pd.enterCoin(); pd.confirmCoin(); pd.setPick('long'); pd.setStake(100); pd.startRound(); pd.G.rm = 15; pd.G.lives = 3; pd.endRound('cash'); return { res: pd.G.pickRes, pay: pd.G.payout, open: pd.G.open.p }; });
  ok('offline feed → void pick: no open price, 0 points, wager refunded (leverage has nothing to multiply)', V.res === 'void' && V.pay === 100 && !(V.open > 0), V);
  await skipPack(page);
  const L = await S(page, () => new Promise(res => { const pd = window.__pd; pd.feedGoOffline(); pd.enterCoin(); pd.confirmCoin(); pd.setPick('short'); pd.setStake(100); pd.startRound(); pd.G.invuln = 1e9; setTimeout(() => { pd.feedMock([{ p: 46100, at: 0 }]); setTimeout(() => res({ open: pd.G.open.p, late: pd.G.open.late, st: pd.state }), 400); }, 900); }));
  ok('feed arriving within 6 s of launch still sets the open price', L.open === 46100 && L.late === true && L.st === 'play', L);
  await S(page, () => { window.__pd.G.rm = 20; window.__pd.endRound('cash'); }); await skipPack(page);

  // HUD: compact strip, live price green above the open / red below it, call status WINNING / LOSING, projected two-step P&L, LEV
  await mockSeries(page, 46000);
  await S(page, () => { const pd = window.__pd; pd.enterCoin(); pd.confirmCoin(); pd.setPick('long'); pd.setStake(100); pd.startRound(); pd.G.invuln = 1e9; pd.G.liqCD = 1e9; pd.G.nextCalm = 1e9; });
  const startBan = await S(page, () => window.__pd.G.banner);
  ok('round-start banner reminds that the rocket always wants green candles', /GREEN CANDLES/.test(startBan), startBan);
  await page.waitForTimeout(700);
  await S(page, () => { const pd = window.__pd; pd.feedApplyPrice(pd.G.open.p + 23, Date.now()); pd.G.rm = 37; });
  await clearTxt(page); t = await txt(page);
  const has = (re, col) => t.some(s => re.test(s[0]) && (!col || s[1] === col));
  ok('LONG above open: chip "▲ LONG ✔ WINNING" in green', has(/^▲ LONG ✔ WINNING$/, '#19f0a0'), t.filter(s => /LONG|SHORT|WINN|LOS/.test(s[0])));
  ok('big live price is GREEN above the open and the line says "▲ ABOVE OPEN +0.050%"', has(/^\$46,023\.00$/, '#19f0a0') && has(/^▲ ABOVE OPEN \+0\.050%$/, '#19f0a0') && has(/^OPEN \$46,000\.00$/), t.filter(s => /\$|OPEN/.test(s[0])).slice(0, 8));
  ok('mini chart strip draws the open tag and the LONG marker', has(/^46,000$/) && has(/^▲ LONG$/), t.filter(s => /^46|^▲|^▼/.test(s[0])));
  ok('HUD shows overall leverage as "37.0x LEV" (not "multiplier") and MAX cap', has(/^37\.0x LEV$/) && has(/^MAX 100x LEV$/) && !t.some(s => /multiplier|MULT/i.test(s[0])), t.filter(s => /LEV|MULT/i.test(s[0])));
  ok('projected P&L in two steps: "37.0x × +0.050% = +1.85%" and "P&L +1.85 pts"', has(/^37\.0x × \+0\.050% = \+1\.85%$/) && has(/^P&L \+1\.85 FUEL$/), t.filter(s => /P&L|×/.test(s[0])));
  ok('cash button shows leveraged % × wager = points', has(/^\+1\.85% × 100 = \+1\.85 FUEL  → returns 101\.85$/), t.filter(s => /returns/.test(s[0])));
  await page.screenshot({ path: path.join(shots, 'lev-3-hud-winning-phone.png') });
  await S(page, () => { const pd = window.__pd; pd.feedApplyPrice(pd.G.open.p - 31, Date.now() + 10); });
  await clearTxt(page); t = await txt(page);
  ok('LONG below open: chip "✘ LOSING" in red, price red, "▼ BELOW OPEN −0.067%"', has(/^▲ LONG ✘ LOSING$/, '#ff3b5c') && has(/^\$45,969\.00$/, '#ff3b5c') && has(/^▼ BELOW OPEN −0\.067%$/, '#ff3b5c'), t.filter(s => /OPEN|LONG|WINN|LOS|\$/.test(s[0])));
  ok('losing: negative leveraged % in red (37.0x × −0.067% = −2.49%) and P&L −2.49 pts', has(/^37\.0x × −0\.067% = −2\.49%$/, '#ff3b5c') && has(/^P&L −2\.49 FUEL$/, '#ff3b5c'), t.filter(s => /P&L|×/.test(s[0])));
  await page.screenshot({ path: path.join(shots, 'lev-4-hud-losing-phone.png') });
  // life cap pins leverage; play continues with a CAPPED badge
  await S(page, () => { const pd = window.__pd, G = pd.G; G.lives = 3; G.rm = 99.5; G.hitCap = false; pd.addMult(1, 180, 200, '#fff', 'T'); pd.addMult(5, 180, 200, '#fff', 'T'); });
  await clearTxt(page); t = await txt(page);
  const capHud = await S(page, () => { const pd = window.__pd, G = pd.G; return { st: pd.state, rm: +G.rm.toFixed(4), hitCap: !!G.hitCap, at: pd.atCap() }; });
  ok('at the 100x cap: play continues, leverage is pinned, further greens cannot raise it', capHud.st === 'play' && capHud.rm === 100 && capHud.hitCap && capHud.at, capHud);
  ok('capped HUD shows MAX LEV / CAPPED badge and the cash-out-when-winning hint', t.some(s => /CAPPED · MAX 100x LEV/.test(s[0])) && t.some(s => /CAPPED · cash out when your call is winning/.test(s[0])), t.filter(s => /CAPPED|MAX |LEV/.test(s[0])));
  await page.screenshot({ path: path.join(shots, 'cap-hold-2-capped-hud-phone.png') });

  await S(page, () => window.__pd.endRound('cash')); await skipPack(page);
  await S(page, () => { const pd = window.__pd; pd.enterCoin(); pd.confirmCoin(); pd.setPick('short'); pd.setStake(100); pd.startRound(); pd.G.invuln = 1e9; pd.G.liqCD = 1e9; pd.G.nextCalm = 1e9; pd.G.rm = 10; });
  await page.waitForTimeout(500);
  await S(page, () => { const pd = window.__pd; pd.feedApplyPrice(pd.G.open.p + 15, Date.now() + 10); });
  await clearTxt(page); t = await txt(page);
  ok('SHORT with price above open: price GREEN (above the open), chip "▼ SHORT ✘ LOSING" RED', t.some(s => /^\$[\d,]+\.00$/.test(s[0]) && s[1] === '#19f0a0') && has(/^▼ SHORT ✘ LOSING$/, '#ff3b5c'), t.filter(s => /SHORT|\$/.test(s[0])));
  await S(page, () => { const pd = window.__pd; pd.feedApplyPrice(pd.G.open.p - 15, Date.now() + 20); });
  await clearTxt(page); t = await txt(page);
  ok('SHORT with price below open: price RED, chip "▼ SHORT ✔ WINNING" GREEN, "▼ BELOW OPEN" red', t.some(s => /^\$[\d,]+\.00$/.test(s[0]) && s[1] === '#ff3b5c') && has(/^▼ SHORT ✔ WINNING$/, '#19f0a0') && has(/^▼ BELOW OPEN/, '#ff3b5c'), t.filter(s => /SHORT|\$|OPEN/.test(s[0])));
  await S(page, () => { const pd = window.__pd; pd.feedApplyPrice(pd.G.open.p, Date.now() + 30); });
  await clearTxt(page); t = await txt(page);
  ok('price exactly at the open: "= EVEN" and 0 points', has(/= EVEN$/) && has(/^P&L 0\.00 FUEL$/), t.filter(s => /EVEN|P&L/.test(s[0])));
  await S(page, () => window.__pd.endRound('cash')); await skipPack(page);

  // one-click cash out (large, no confirm, keys C and X)
  const CR = await S(page, () => window.__pd.CASH_R);
  ok('cash-out button is large and always on screen (≥300×44, inside 360×640)', CR.w >= 300 && CR.h >= 44 && CR.y + CR.h <= 640 && CR.x >= 0 && CR.x + CR.w <= 360, CR);
  const startPlay = (pick) => S(page, (pick) => { const pd = window.__pd; pd.enterCoin(); pd.confirmCoin(); pd.setPick(pick || 'long'); pd.setStake(100); pd.startRound(); pd.G.invuln = 1e9; pd.G.liqCD = 1e9; pd.G.nextCalm = 1e9; pd.G.rm = 18; }, pick);
  await startPlay(); await page.waitForTimeout(500);
  await click(page, CR.x + CR.w / 2, CR.y + CR.h / 2); await page.waitForTimeout(150);
  ok('ONE click on CASH OUT ends the round at once (no arm / confirm / hold)', (await S(page, () => ({ st: window.__pd.state, r: window.__pd.G.reason }))).st === 'over' && (await S(page, () => window.__pd.G.reason)) === 'cash');
  await skipPack(page);
  await startPlay(); await page.waitForTimeout(400); await page.keyboard.press('c'); await page.waitForTimeout(150);
  ok('key C cashes out in one press', (await S(page, () => window.__pd.state)) === 'over'); await skipPack(page);
  await startPlay(); await page.waitForTimeout(400); await page.keyboard.press('x'); await page.waitForTimeout(150);
  ok('key X cashes out in one press', (await S(page, () => window.__pd.state)) === 'over'); await skipPack(page);
  await startPlay(); await S(page, () => { window.__pd.G.t = 0.05; });
  await S(page, (c) => { const b = document.getElementById('c').getBoundingClientRect(); const e = new PointerEvent('pointerdown', { clientX: b.left + c.x / 360 * b.width + 5, clientY: b.top + (c.y + 10) / 640 * b.height, pointerId: 9, pointerType: 'touch', bubbles: true }); document.getElementById('c').dispatchEvent(e); }, CR);
  ok('a tap carried over from the wager screen (<0.2 s) is ignored', (await S(page, () => window.__pd.state)) === 'play');
  await S(page, () => window.__pd.endRound('cash')); await skipPack(page);

  // safe zones: aligned to the UTC minute (first 5.5 s), no candles of any kind, no liquidation telegraph, countdown, 5.5 s
  const Z = await S(page, () => {
    const pd = window.__pd, out = { tries: 0 };
    for (let tr = 0; tr < 40; tr++) {
      out.tries++;
      pd.enterCoin(); pd.confirmCoin(); pd.setPick('long'); pd.setStake(10); pd.startRound(); const G = pd.G;
      G.invuln = 1e9; G.rm = 5; G.noSync = true; G.cands = []; G.w0 = Math.floor(pd.worldNow() / 60) * 60 + 40; G.t = 0; G.cur = pd.makeCursor(pd.FEED.coin); pd.boardAdvance();   // join 20 s before a UTC minute boundary
      const seen = new Set(), zones = [], viol = [], pre = { newTypes: [], n: 0 }; let cur = null, lastPh = 'none', resumeAt = null, firstSpawnAfter = [], emptyRun = 0, maxEmpty = 0, runs = [];
      let steps = 0, dead = false, ctxn = 0;
      while (G.t < 135 && steps < 8000) {
        if (pd.state !== 'play') { dead = true; break; }
        G.lives = 3; G.invuln = 1e9; G.rm = Math.min(G.rm, 12);
        for (const c of G.cands) if (c.type === 'liq' && c.y > 380) c.dead = true;   // keep the bot alive (liquidation is not what this check is about)
        pd.update(1 / 30); steps++;
        const alive = G.cands.filter(c => !c.dead && c.y < pd.H + 70);   // on-screen candles
        const ph = G.calmPh;
        if (ph === 'pre' && lastPh !== 'pre') { pre.n++; alive.forEach(c => seen.add(c)); }
        if (ph === 'pre') for (const c of alive) if (!seen.has(c)) { seen.add(c); pre.newTypes.push(c.type); }
        if (ph === 'on') {
          if (lastPh !== 'on') { cur = { t0: G.t, n0: alive.length, ok: pd.fieldClear(), left: G.cands.length }; zones.push(cur); resumeAt = null; }
          if (alive.length) viol.push(['candle in zone', G.t, alive.map(c => c.type)]);
          if (G.liqWarns.length) viol.push(['liq warn in zone', G.t]);
          if (G.rugWarn > 0) viol.push(['rug warn in zone', G.t]);
          if (!(G.calmT >= 0 && G.calmT <= 5.51)) viol.push(['bad countdown', G.calmT]);
          cur.t1 = G.t;
        }
        if (lastPh === 'on' && ph !== 'on') { resumeAt = G.t; }
        if (resumeAt != null && alive.length && !firstSpawnAfter[zones.length - 1]) { firstSpawnAfter[zones.length - 1] = +(G.t - resumeAt).toFixed(2); }
        if (alive.length === 0) { emptyRun += 1 / 30; maxEmpty = Math.max(maxEmpty, emptyRun); } else { if (emptyRun > 3) runs.push(+emptyRun.toFixed(2)); emptyRun = 0; }
        for (const c of alive) seen.add(c);
        lastPh = ph;
      }
      if (!dead && G.t >= 135) { Object.assign(out, { zones: zones.map(z => ({ start: +z.t0.toFixed(2), dur: +(z.t1 - z.t0 + 1 / 30).toFixed(2), n0: z.n0, clear: z.ok })), viol, pre, calmN: G.calmN, firstSpawnAfter, runs, maxEmpty: +maxEmpty.toFixed(2) }); break; }
      pd.endRound('cash');
    }
    return out;
  });
  ok('two safe zones in 135 s of play, at the UTC minute boundaries (20 s and 80 s after joining at :40)', Z.zones && Z.zones.length === 2 && Z.zones[0].start >= 19.9 && Z.zones[0].start < 21.2 && Z.zones[1].start >= 79.9 && Z.zones[1].start < 81.2, Z);
  ok('safe zone lasts ~5.5 s', Z.zones && Z.zones.every(z => z.dur >= 5.4 && z.dur <= 5.7), Z.zones);
  ok('inside every safe zone: no candles of any kind, no liquidation/rug telegraph', Z.zones && Z.viol.length === 0 && Z.zones.every(z => z.n0 === 0 && z.clear), { viol: Z.viol, zones: Z.zones });
  ok('nothing new spawns while the field empties (only an already-announced rug row can)', Z.pre && Z.pre.newTypes.every(x => x === 'rug') && Z.pre.newTypes.length <= 1, Z.pre);
  ok('candles resume within ~1.5 s after the zone', Z.firstSpawnAfter && Z.firstSpawnAfter.length >= 2 && Z.firstSpawnAfter.every(x => x != null && x <= 1.6), Z.firstSpawnAfter);
  // visuals: real-time zone with the live render loop
  await S(page, () => { const pd = window.__pd; pd.enterCoin(); pd.confirmCoin(); pd.setPick('long'); pd.setStake(100); pd.startRound(); const G = pd.G; G.invuln = 1e9; G.rm = 21; G.lives = 3; pd.setBoardTime(Math.ceil(pd.wtNow() / 60) * 60 - 1.2); });
  let zoneSeen = false;
  for (let i = 0; i < 80 && !zoneSeen; i++) { await page.waitForTimeout(150); zoneSeen = await S(page, () => window.__pd.G.calmPh === 'on' && window.__pd.G.calmT < 4.6 && window.__pd.G.calmT > 3.4); }
  await clearTxt(page); t = await txt(page);
  ok('SAFE ZONE band is drawn with a countdown and the cash-out value', zoneSeen && has(/^SAFE ZONE$/) && has(/^\d\.\ds$/) && has(/CASH OUT NOW = [+−]?\d/), { zoneSeen, t: t.filter(s => /SAFE|\ds$|NOW/.test(s[0])) });
  await page.screenshot({ path: path.join(shots, 'pick-5-safe-zone-phone.png') });
  const cz = await S(page, () => ({ n: window.__pd.G.cands.filter(c => !c.dead).length, w: window.__pd.G.liqWarns.length }));
  ok('live render: zero candles and zero warnings on screen during the zone', cz.n === 0 && cz.w === 0, cz);
  await S(page, () => window.__pd.cashPress());
  ok('cash out works inside a safe zone (one click)', (await S(page, () => window.__pd.state)) === 'over');
  await page.waitForTimeout(500);
  const cardPhone = await S(page, () => window.__pd.G.card && window.__pd.G.card.id);
  ok('round end builds a score card', !!cardPhone);
  await skipPack(page); await page.waitForTimeout(2600);
  await page.screenshot({ path: path.join(shots, 'pick-6-card-phone.png') });

  // score card content
  const card = await S(page, () => {
    const pd = window.__pd, RC = window.RC || pd.RC; const stats = { coin: 'BTC', ts: Date.now(), reason: 'cash', src: 'live', open: 46012.5, close: 46170.27, pid: 'ABC123', stake: 100, final: 37, payout: 112.69, net: 12.69, balAfter: 1012.69, peak: 41, time: 62, caught: 40, bestStreak: 9, redsHit: 1, trapsDodged: 2, trapsHit: 0, lev3: 2, lev10: 0, lev100: 0, rugs: 1, bulls: 0, lives: 3, maxSpeed: 1.1, liq: 0, dias: 0, shieldSaves: 0, pick: 'long', pickRes: 'right', openTs: Date.UTC(2026, 11, 6, 17, 13, 2), closeTs: Date.UTC(2026, 11, 6, 17, 14, 4) };
    const mk = (extra) => RC.build(Object.assign({}, stats, extra), 12345, RC.buildPath([46012.5, 46030, 46044, 46021, 46090, 46120, 46101, 46170.27], [0, 4, 9, 7, 21, 33, 31, 37]));
    const draw = (c) => { window.__txt.length = 0; RC.renderCanvas(c, 1); return window.__txt.map(s => s[0]); };
    const right = mk({}), wrong = mk({ pick: 'short', pick: 'short', pickRes: 'wrong', stake: 250, payout: 207.14, net: -42.86, final: 50, close: 46170.27 }), flat = mk({ pickRes: 'flat', close: 46012.5 });
    return { right: { badges: right.badges, strs: draw(right), st: right.stats }, wrong: { badges: wrong.badges, strs: draw(wrong), rekt: wrong.rekt, st: wrong.stats }, flat: { strs: draw(flat) },
      keep: (() => { RC.clear(); RC.add(right); const l = RC.load(); const c = l[0]; const imp = RC.importJSON(RC.exportJSON()); return { n: l.length, pick: c.stats.pick, res: c.stats.pickRes, ots: c.stats.openTs, cts: c.stats.closeTs, levPct: c.stats.levPct, imp }; })() };
  });
  const rs = card.right.strs;
  ok('card shows OPEN and CLOSE prices', rs.includes('$46,012.50') && rs.includes('$46,170.27'), rs.filter(s => /\$4/.test(s)));
  ok('card shows open and close DATE + TIME (local, with seconds and zone label)', rs.filter(s => /^[A-Z]{3} \d{1,2} · \d{1,2}:\d{2}:\d{2} (AM|PM) [A-Z]{2,5}[+\-0-9:]*$/.test(s)).length === 2, rs.filter(s => /:\d\d:\d\d/.test(s)));
  ok('card mini chart labels START / END times and the OPEN line price', rs.some(s => /^START \d{1,2}:\d{2}:\d{2}$/.test(s)) && rs.some(s => /^END \d{1,2}:\d{2}:\d{2}$/.test(s)) && rs.some(s => /^OPEN \$46,012\.50$/.test(s)), rs.filter(s => /START|END|OPEN/.test(s)));
  ok('card YOUR CALL shows LONG ✓ WIN (not RIGHT), and step 1: LEVERAGE 37.0x × LONG % MOVE +0.34% = LEVERAGED % +12.69%', rs.some(s => /LONG ✓ WIN/.test(s)) && !rs.some(s => /RIGHT/.test(s)) && rs.includes('LEVERAGE') && rs.includes('37.0x') && rs.includes('LONG % MOVE') && rs.includes('+0.34%') && rs.filter(s => s === '+12.69%').length === 2, rs.filter(s => /LONG|%|LEVER|x$|WIN|RIGHT/.test(s)));
  ok('card step 2: LEVERAGED % +12.69% × WAGER 100 pts = POINTS +12.69 pts; badge CALLED IT', rs.includes('WAGER') && rs.includes('100 FUEL') && rs.includes('+12.69 FUEL') && rs.includes('REKT FUEL · RETURN 112.69') && card.right.badges.includes('CALLED IT') && !rs.some(s => /MULTIPLIER|BONUS/i.test(s)), { b: card.right.badges, r: rs.filter(s => /pts|POINTS|WAGER/.test(s)) });
  ok('wrong-call card: SHORT ✗ LOSE (not WRONG) in YOUR CALL, negative −17.14% × 250 = −42.86 pts, badge WRONG CALL, REKT styling off (loss < 50%)', card.wrong.strs.some(s => /SHORT ✗ LOSE/.test(s)) && !card.wrong.strs.some(s => /WRONG$/.test(s) && /SHORT|CALL/.test(s) && !/WRONG CALL/.test(s)) && card.wrong.strs.includes('−0.34%') && card.wrong.strs.includes('−17.14%') && card.wrong.strs.includes('−42.86 FUEL') && card.wrong.strs.includes('WRONG CALL') && card.wrong.badges.includes('WRONG CALL') && card.wrong.rekt === false, { s: card.wrong.strs.filter(x => /%|FUEL|WRONG|LOSE|WIN|RIGHT/.test(x)), rekt: card.wrong.rekt });
  ok('flat card says FLAT', card.flat.strs.some(s => /^FLAT$/.test(s)) && card.flat.strs.some(s => /· FLAT/.test(s)), card.flat.strs.filter(s => /FLAT/.test(s)));
  const liqCard = await S(page, () => { const RC = window.RC || window.__pd.RC; const c = RC.build({ coin: 'BTC', ts: Date.now(), reason: 'liq', src: 'live', open: 46000, close: 46184, pid: 'ABC123', stake: 100, final: 0, payout: 0, net: -100, balAfter: 900, peak: 40, time: 40, caught: 20, bestStreak: 8, redsHit: 0, trapsDodged: 1, trapsHit: 0, lev3: 1, lev10: 0, lev100: 0, rugs: 0, bulls: 0, lives: 0, maxSpeed: 1.2, liq: 1, dias: 0, shieldSaves: 0, pick: 'long', pickRes: 'right', openTs: Date.UTC(2026, 11, 6, 17, 13, 2), closeTs: Date.UTC(2026, 11, 6, 17, 13, 42) }, 779); window.__txt.length = 0; RC.renderCanvas(c, 1); return { strs: window.__txt.map(s => s[0]), badges: c.badges }; });
  ok('liquidated card YOUR CALL shows LOSE (even if the price call was right), and keeps the LIQUIDATED label', liqCard.strs.some(s => /LONG ✗ LOSE/.test(s)) && !liqCard.strs.some(s => /RIGHT/.test(s)) && liqCard.strs.includes('LIQUIDATED') && liqCard.badges.includes('LIQUIDATED'), { s: liqCard.strs.filter(x => /LONG|WIN|LOSE|RIGHT|LIQ/.test(x)), b: liqCard.badges });

  ok('collection round-trips pick, result, timestamps and leveraged %; import accepts the cards', card.keep.n === 1 && card.keep.pick === 'long' && card.keep.res === 'right' && card.keep.ots > 0 && card.keep.cts > card.keep.ots && Math.abs(card.keep.levPct - 12.686) < 0.01 && card.keep.imp && card.keep.imp.bad === 0, card.keep);
  const png = await S(page, () => { const RC = window.RC || window.__pd.RC; const c = RC.build({ coin: 'BTC', ts: Date.now(), reason: 'cash', src: 'live', open: 46012.5, close: 46170.27, pid: 'ABC123', stake: 100, final: 37, payout: 112.69, net: 12.69, balAfter: 1012.69, peak: 41, time: 62, caught: 40, bestStreak: 9, redsHit: 1, trapsDodged: 2, trapsHit: 0, lev3: 2, lev10: 0, lev100: 0, rugs: 1, bulls: 0, lives: 3, maxSpeed: 1.1, liq: 0, dias: 0, shieldSaves: 0, pick: 'long', pickRes: 'right', openTs: Date.UTC(2026, 11, 6, 17, 13, 2), closeTs: Date.UTC(2026, 11, 6, 17, 14, 4) }, 777, RC.buildPath([46012.5, 46030, 46044, 46021, 46090, 46120, 46101, 46170.27], [0, 4, 9, 7, 21, 33, 31, 37])); return RC.renderCanvas(c, 2).toDataURL('image/png'); });
  fs.writeFileSync(path.join(shots, 'pick-7-scorecard-right.png'), Buffer.from(png.split(',')[1], 'base64'));
  const png2 = await S(page, () => { const RC = window.RC || window.__pd.RC; const c = RC.build({ coin: 'ETH', ts: Date.now(), reason: 'cash', src: 'live', open: 3012.45, close: 3009.1, pid: 'ABC123', stake: 400, final: 60, payout: 373.31, net: -26.69, balAfter: 973.31, peak: 66, time: 71, caught: 52, bestStreak: 11, redsHit: 1, trapsDodged: 2, trapsHit: 0, lev3: 3, lev10: 1, lev100: 0, rugs: 1, bulls: 1, lives: 3, maxSpeed: 1.2, liq: 0, dias: 0, shieldSaves: 0, pick: 'long', pickRes: 'wrong', openTs: Date.UTC(2026, 11, 6, 17, 13, 2), closeTs: Date.UTC(2026, 11, 6, 17, 14, 13) }, 778, RC.buildPath([3012.45, 3014, 3011, 3008, 3010, 3007, 3009.1], [0, 12, 25, 31, 40, 52, 60])); return RC.renderCanvas(c, 2).toDataURL('image/png'); });
  fs.writeFileSync(path.join(shots, 'pick-8-scorecard-wrong.png'), Buffer.from(png2.split(',')[1], 'base64'));
  await ctx.close();

  /* ───────── B. feed heartbeat / fallback (faked sockets + routed REST, no real network) ───────── */
  const FAKE_WS = (mode) => `(() => {
    const MODE = ${JSON.stringify(mode)};
    window.__nf = { ws: 0 };
    window.WebSocket = class {
      constructor() { this.readyState = 0; window.__nf.ws++; setTimeout(() => { if (MODE === 'closed') { this.readyState = 3; this.onclose && this.onclose(); return; } this.readyState = 1; this.onopen && this.onopen(); this.t0 = 0;
        this.iv = setInterval(() => { this.t0 += 50; const send = (o) => this.onmessage && this.onmessage({ data: JSON.stringify(o) });
          if (MODE === 'quiet') { if (this.t0 % 1000 === 0) for (const p of ['BTC-USD', 'ETH-USD', 'SOL-USD']) send({ type: 'heartbeat', product_id: p });
            send({ type: 'ticker', product_id: 'BTC-USD', price: String(46000 + (this.t0 / 50)) });                    // BTC trades constantly
            if (this.t0 % 3000 === 0) send({ type: 'ticker', product_id: 'ETH-USD', price: String(3000 + this.t0 / 3000) }); }          // ETH every 3 s, SOL never
        }, 50); }, 20); }
      send() {} close() { clearInterval(this.iv); this.readyState = 3; this.onclose && this.onclose(); }
    };
  })();`;
  async function feedScenario(name, mode, coin, routeFn, ms) {
    const { ctx: c2, page: p2 } = await mk(browser, { tag: 'B-' + name, liveFeed: true, init: FAKE_WS(mode) });
    await c2.addInitScript((coin) => { try { localStorage.setItem('pumpdodge_coin_v1', coin); } catch (e) {} }, coin);
    const hits = { ex: { BTC: 0, ETH: 0, SOL: 0 }, v2: 0, kr: 0 }; let n = 0;
    await p2.route('https://api.exchange.coinbase.com/**', r => { const id = (r.request().url().match(/products\/(\w+)-USD/) || [])[1]; hits.ex[id]++; routeFn.ex ? routeFn.ex(r, id, ++n) : r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ price: String({ BTC: 46000, ETH: 3000, SOL: 140 }[id] + (++n) * 0.01) }) }); });
    await p2.route('https://api.coinbase.com/**', r => { hits.v2++; const id = (r.request().url().match(/prices\/(\w+)-USD/) || [])[1]; routeFn.v2 ? routeFn.v2(r, id, ++n) : r.abort(); });
    await p2.route('https://api.kraken.com/**', r => { hits.kr++; routeFn.kr ? routeFn.kr(r) : r.abort(); });
    await p2.route('https://api.coingecko.com/**', r => r.abort());
    await p2.goto(url); await p2.waitForTimeout(800);
    const ages = []; const t0 = Date.now();
    await p2.evaluate(() => { window.__ageLog = []; setInterval(() => { const f = window.__pd.FEED; window.__ageLog.push([Date.now(), f.lastTick ? Date.now() - f.lastTick : 99999]); }, 100); });
    const start = Date.now(); await p2.waitForTimeout(ms);
    const res = await p2.evaluate(() => { const pd = window.__pd; return { rates: pd.feedRates(10000), coin: pd.FEED.coin, price: pd.FEED.price, live: pd.FEED.live, offline: pd.FEED.offline, ages: window.__ageLog.filter(a => a[0] > Date.now() - 9000).map(a => a[1]), ws: window.__nf.ws }; });
    const maxAge = Math.max(...res.ages), secs = (ms) / 1000;
    await p2.screenshot({ path: path.join(shots, 'feed-hud-' + name + '.png') }).catch(() => {});
    await c2.close();
    return { res, hits, maxAge, secs };
  }
  const s1 = await feedScenario('rest1hz', 'closed', 'BTC', {}, 12000);
  const r1 = s1.res.rates;
  ok('REST fallback (socket down): each of BTC/ETH/SOL updates ≥ 0.9×/s', ['BTC', 'ETH', 'SOL'].every(c => r1[c].perSec >= 0.85), r1);
  ok('REST fallback: each coin refreshed every second (≥ 90% of seconds covered), max tick age ≤ 1.6 s', ['BTC', 'ETH', 'SOL'].every(c => r1[c].secsCovered >= 0.9) && s1.maxAge <= 1600, { maxAge: s1.maxAge, cov: ['BTC', 'ETH', 'SOL'].map(c => r1[c].secsCovered) });
  const dur = 12.8;
  ok('REST fallback stays inside public rate limits (≤ 1.3 req/s per coin, ≤ 4 req/s total)', ['BTC', 'ETH', 'SOL'].every(c => s1.hits.ex[c] / dur <= 1.3) && (s1.hits.ex.BTC + s1.hits.ex.ETH + s1.hits.ex.SOL) / dur <= 4, s1.hits);
  const s2 = await feedScenario('wsquiet', 'quiet', 'SOL', {}, 12000);
  const r2 = s2.res.rates;
  ok('quiet market (SOL never trades on the socket): heartbeat top-up keeps SOL updating ≥ 0.85×/s', r2.SOL.perSec >= 0.85 && r2.SOL.secsCovered >= 0.85, r2.SOL);
  ok('quiet market: SOL tick age never exceeds ~1.6 s', s2.maxAge <= 1600, s2.maxAge);
  ok('quiet market: only the ACTIVE coin is topped up over REST (≈1 req/s), not all three', s2.hits.ex.SOL / 12.8 <= 1.3 && s2.hits.ex.SOL >= 8 && s2.hits.ex.BTC <= 2 && s2.hits.ex.ETH <= 2, s2.hits.ex);
  ok('busy coin (BTC on the socket) updates far faster than 1/s', r2.BTC.perSec >= 10, r2.BTC);
  const s3 = await feedScenario('exfail', 'closed', 'ETH', { ex: (r) => r.fulfill({ status: 500, body: 'x' }), v2: (r, id, n) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ data: { amount: String({ BTC: 46000, ETH: 3000, SOL: 140 }[id] + n * 0.01) } }) }) }, 8000);
  ok('Coinbase Exchange REST down → falls back to Coinbase v2 spot, feed stays live ≥ 0.8×/s', s3.res.live && !s3.res.offline && s3.hits.v2 > 15 && s3.res.rates.ETH.perSec >= 0.8, { v2: s3.hits.v2, rates: s3.res.rates.ETH });
  const s4 = await feedScenario('kraken', 'closed', 'BTC', { ex: (r) => r.fulfill({ status: 500, body: 'x' }), v2: (r) => r.abort(), kr: (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: [], result: { XXBTZUSD: { c: ['46001.50', '1'] }, XETHZUSD: { c: ['3001.20', '1'] }, SOLUSD: { c: ['141.10', '1'] } } }) }) }, 6000);
  ok('Exchange and v2 both down → Kraken public ticker keeps all three coins live', s4.hits.kr >= 3 && s4.res.live && ['BTC', 'ETH', 'SOL'].every(c => s4.res.rates[c].n >= 3), { kr: s4.hits.kr, rates: s4.res.rates });

  /* ───────── C. desktop 1280×800 ───────── */
  ({ ctx, page } = await mk(browser, { tag: 'C', vp: { width: 1280, height: 800 } }));
  await fresh(page, url); await mockSeries(page, 3012.45);
  await S(page, () => { window.__pd.setCoin('ETH'); window.__pd.feedMock((() => { const n = Date.now(), a = []; let p = 3012; for (let i = 0; i < 56; i++) { p += Math.sin(i / 4) * 1.4 + (i % 3 - 1) * 0.5; a.push({ p: +p.toFixed(2), t: n - (56 - i) * 1000 }); } return a; })(), {}); window.__pd.enterCoin(); });
  await page.waitForTimeout(250); await S(page, () => window.__pd.confirmCoin()); await page.waitForTimeout(350);
  ok('desktop: pick screen renders', (await S(page, () => window.__pd.state)) === 'pick');
  await page.screenshot({ path: path.join(shots, 'pick-1-desktop.png') });
  await page.screenshot({ path: path.join(shots, 'cap-hold-1-pick-reminder-desktop.png') });
  const dt = await txt(page);
  ok('desktop pick screen shows the green-candle reminder', dt.some(s => /WANTS GREEN CANDLES/.test(s[0])) && dt.some(s => /Greens build leverage/.test(s[0])), dt.filter(s => /ROCKET|GREEN CANDLES|Greens build/.test(s[0])));

  await page.keyboard.press('l'); await page.waitForTimeout(250);
  await S(page, () => { const pd = window.__pd; pd.setStake(100); pd.startRound(); pd.G.invuln = 1e9; pd.G.liqCD = 1e9; pd.G.nextCalm = 1e9; });
  await page.waitForTimeout(800);
  await S(page, () => { const pd = window.__pd; pd.feedApplyPrice(pd.G.open.p + 3.4, Date.now() + 10); pd.G.rm = 31; });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, 'pick-3-hud-winning-desktop.png') });
  await S(page, () => { const pd = window.__pd, G = pd.G; G.lives = 3; G.rm = 99.5; G.hitCap = false; pd.addMult(1, 180, 200, '#fff', 'T'); });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(shots, 'cap-hold-2-capped-hud-desktop.png') });
  const dcap = await S(page, () => { const pd = window.__pd; return { st: pd.state, rm: +pd.G.rm.toFixed(4), at: pd.atCap() }; });
  ok('desktop: capped HUD stays in play at 100x', dcap.st === 'play' && dcap.rm === 100 && dcap.at, dcap);

  await S(page, () => { const pd = window.__pd; pd.setBoardTime(Math.ceil(pd.wtNow() / 60) * 60 - 1.2); });
  let zs = false; for (let i = 0; i < 90 && !zs; i++) { await page.waitForTimeout(150); zs = await S(page, () => window.__pd.G.calmPh === 'on' && window.__pd.G.calmT < 4.6); }
  await page.screenshot({ path: path.join(shots, 'pick-5-safe-zone-desktop.png') });
  ok('desktop: safe zone reached and rendered', zs);
  await page.keyboard.press('c'); await page.waitForTimeout(500);
  ok('desktop: key C cashes out in one press', (await S(page, () => window.__pd.state)) === 'over');
  await skipPack(page); await page.waitForTimeout(2600); await page.screenshot({ path: path.join(shots, 'pick-6-card-desktop.png') });
  await ctx.close();

  await browser.close(); srv.close();
  const passed = checks.filter(c => c.pass).length;
  console.log('SUMMARY ' + passed + '/' + checks.length + ' passed; console errors: ' + errors.length);
  if (errors.length) console.log(errors.slice(0, 10).join('\n'));
  fs.writeFileSync(path.join(__dirname, 'pick-results.json'), JSON.stringify({ passed, total: checks.length, errors, checks }, null, 1));
  process.exit(passed === checks.length && !errors.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
