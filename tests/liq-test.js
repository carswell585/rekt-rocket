// Liquidation-candle tests. Run: node liq-test.js
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const AI = require('./liq-ai');
const root = path.resolve(__dirname, '..'), shots = path.join(root, 'screenshots-review');
fs.mkdirSync(shots, { recursive: true });
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const f = path.join(root, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); });
const checks = [], errors = [];
const ok = (name, cond, detail) => { checks.push({ name, pass: !!cond, detail }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 360) : '')); };
async function mk(browser, opts = {}) {
  const vp = opts.vp || { width: 393, height: 852 }, mobile = vp.width < 800;
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, hasTouch: false });
  if (!opts.liveFeed) await ctx.addInitScript(() => { window.__NO_FEED = true; });   // deterministic: no network price feed unless a test mocks one
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|ERR_BLOCKED|Failed to load resource/.test(m.text())) errors.push((opts.tag || '') + ' console: ' + m.text()); });
  page.on('pageerror', e => errors.push((opts.tag || '') + ' pageerror: ' + e.message));
  return { ctx, page };
}
const S = (page, fn, arg) => page.evaluate(fn, arg);
const fresh = async (page, url) => {
  await page.goto(url); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(500);
  await page.evaluate(() => { const n = Date.now(), s = Math.floor(n / 86400000) * 86400000; window.__pd.setClock(s + 12 * 3600 * 1000 - n); });
};
const start = (page, stake) => S(page, (stake) => { const pd = window.__pd; pd.enterBet(); pd.setStake(stake || 250); pd.startRound(); pd.G.liqFast = false; return { bal: pd.bank.bal, stake: pd.G.stake, lives: pd.G.lives }; }, stake);

(async () => {
  await new Promise(r => srv.listen(0, r)); const url = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  let { ctx, page } = await mk(browser, { tag: 'liq' });
  await fresh(page, url);
  ok('LIQ-CANDLES-v1 marker is present', await S(page, () => window.__pd.LIQ_MARKER === 'LIQ-CANDLES-v1' && window.__pd.consts.LIQ_P0 > 0));

  // ───────── 1. contact ends the round, stake is lost, card is LIQUIDATED ─────────
  const pre = await start(page, 250);
  ok('stake leaves the bankroll at the start of the round', pre.bal === 750 && pre.stake === 250, pre);
  const hit = await S(page, () => {
    const pd = window.__pd, G = pd.G;
    G.rm = 4.2; G.peakM = 4.2; G.lives = 3; G.invuln = 0; G.shield = false; G.liqFast = true;
    G.px = G.target = 180;
    const c = pd.spawnLiqAt(3, pd.PY);
    pd.hit(c);
    return { st: pd.state, reason: G.reason, lives: G.lives, rm: G.rm, final: G.final, payout: G.payout, net: G.net, bal: pd.bank.bal, card: G.card && { reason: G.card.stats.reason, badges: G.card.badges, rekt: G.card.rekt, title: G.card.title, res: G.card.stats }, liq: G.liqs };
  });
  ok('touching a liquidation candle ends the round instantly (liqFast)', hit.st === 'over' && hit.reason === 'liq', hit);
  ok('all three lives are lost and the multiplier is zeroed', hit.lives === 0 && hit.rm === 0 && hit.final === 0, hit);
  ok('payout is 0 and the full stake is lost (balance = start − stake)', hit.payout === 0 && hit.net === -250 && hit.bal === 750, hit);
  ok('the score card is REKT-styled with a LIQUIDATED badge and records the cause', !!(hit.card && hit.card.rekt && hit.card.reason === 'liq' && hit.card.badges.includes('LIQUIDATED')), hit.card);
  await S(page, () => window.__pd.packSkip && window.__pd.packSkip());
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(shots, 'liq-3-card-phone.png') });

  // ───────── 2. the diamond shield and hit invuln do NOT block it ─────────
  await start(page, 200);
  const sh = await S(page, () => {
    const pd = window.__pd, G = pd.G;
    G.rm = 6; G.lives = 3; G.shield = true; G.invuln = 2; G.liqFast = true; G.px = G.target = 180;
    const c = pd.spawnLiqAt(3, pd.PY);
    pd.hit(c);
    return { reason: G.reason, lives: G.lives, payout: G.payout, shield: G.shield, final: G.final, bal: pd.bank.bal };
  });
  ok('the diamond shield does not block a liquidation candle', sh.reason === 'liq' && sh.lives === 0 && sh.payout === 0 && sh.final === 0, sh);

  await start(page, 200);
  const inv2 = await S(page, () => {
    const pd = window.__pd, G = pd.G;
    G.rm = 5; G.lives = 2; G.shield = false; G.invuln = 1.4; G.liqFast = true; G.px = G.target = 120; G.t = 10;
    G.cands = []; G.spawnT = 99; G.rugT = 99; G.liqWarns = [];
    pd.addCand('liq', G.px, pd.PY, { w: 34, h: 70 });
    pd.G.hitstop = 0;
    // one physics step: the update loop tests body overlap
    const step = 1 / 30;
    // call update via a tiny sim hook: use hit directly if overlap would
    const c = G.cands[0];
    const dx = Math.abs(c.x - G.px), dy = Math.abs(c.y - pd.PY);
    const hw = c.w / 2 + pd.PR * 0.78, hh = c.h / 2 + pd.PR * 0.6;
    const overlaps = dx < hw && dy < hh;
    pd.hit(c);
    return { overlaps, reason: G.reason, lives: G.lives, payout: G.payout, invulnWas: 1.4 };
  });
  ok('hit invuln does not block a liquidation candle', inv2.overlaps && inv2.reason === 'liq' && inv2.lives === 0 && inv2.payout === 0, inv2);

  // ───────── 3. cashing out before contact keeps the winnings ─────────
  await S(page, () => { window.__pd.bank.bal = 1000; window.__pd.bankSave(); });
  await start(page, 250);
  const cashed = await S(page, () => {
    const pd = window.__pd, G = pd.G;
    G.rm = 3.2; G.peakM = 3.2; G.lives = 3; G.liqWarns = []; G.spawnT = 99;
    pd.addCand('liq', 40, 200, { w: 34, h: 70 }); // on screen but not touching
    pd.cashOut();
    return { reason: G.reason, final: G.final, payout: G.payout, net: G.net, bal: pd.bank.bal, lives: G.lives };
  });
  ok('cashing out before contact keeps the leverage (3.2x LEV, no price feed in this test → 0 points, wager refunded)', cashed.reason === 'cash' && cashed.final === 3.2 && cashed.payout === 250 && cashed.bal === 1000 && cashed.lives === 3, cashed);

  // ───────── 4. telegraph duration and fair travel time ─────────
  await start(page, 100);
  const fair = await S(page, () => {
    const pd = window.__pd, G = pd.G, C = pd.consts;
    G.t = 20; G.rm = 3; G.px = G.target = 180; G.liqCD = 0; G.liqWarns = []; G.cands = []; G.rugWarn = 0; G.rugPending = false; G.cageUntil = 0;
    const durs = [], travels = [], cols = [];
    for (let i = 0; i < 80; i++) {
      G.liqWarns = []; G.liqCD = 0;
      const w = pd.armLiqWarn();
      if (!w) continue;
      durs.push(w.dur);
      const c = pd.releaseLiq(w);
      G.liqWarns = [];
      if (!c) continue;
      const v = Math.max(80, pd.speed() * (c.fall || 1));
      travels.push((pd.PY - c.y) / v);
      cols.push(Math.floor(c.x / pd.CW));
      c.dead = true; G.cands = G.cands.filter(k => !k.dead);
    }
    const minD = Math.min(...durs), maxD = Math.max(...durs), minT = Math.min(...travels);
    return { n: durs.length, minD, maxD, minT, meanT: travels.reduce((a, b) => a + b, 0) / travels.length, warnMin: C.LIQ_WARN_MIN, warnMax: C.LIQ_WARN_MAX, travelMin: C.LIQ_MIN_TRAVEL };
  });
  ok('every liquidation is telegraphed for 0.70–1.00s', fair.n >= 60 && fair.minD >= 0.70 - 1e-9 && fair.maxD <= 1.00 + 1e-9, fair);
  ok('appear-y always leaves at least 0.95s of travel time at the current fall speed', fair.minT >= 0.95 - 1e-6, fair);

  // ───────── 5. never in the only escape lane of a rug or a 100x cage ─────────
  const lanes = await S(page, () => {
    const pd = window.__pd, G = pd.G;
    const rugHits = [], cageHits = [];
    // rug: 2-col safe lane at gap 2–3
    G.t = 30; G.rm = 4; G.rugWarn = 1; G.rugPending = false; G.rugGap = 2; G.cands = []; G.cageUntil = 0; G.cageGaps = null; G.liqWarns = [];
    for (let i = 0; i < 200; i++) {
      G.px = (i % 6) * pd.CW + pd.CW / 2; G.liqCD = 0; G.liqWarns = [];
      const col = pd.pickLiqCol();
      if (col === 2 || col === 3) rugHits.push(col);
    }
    const rugForbidden = [...pd.liqForbiddenCols()];
    // cage path: gaps 1-2, 2-3, 1-2, 2-3, 1-2
    G.rugWarn = 0; G.rugPending = false; G.cands = []; G.cageUntil = G.t + 8; G.cageGaps = [1, 2, 1, 2, 1];
    for (let i = 0; i < 200; i++) {
      G.px = (i % 6) * pd.CW + pd.CW / 2; G.liqCD = 0; G.liqWarns = [];
      const col = pd.pickLiqCol();
      if (col === 1 || col === 2 || col === 3) cageHits.push(col);
    }
    const cageForbidden = [...pd.liqForbiddenCols()];
    // a warning that is in a lane which later becomes the rug escape is cancelled
    G.cageUntil = 0; G.cageGaps = null; G.rugWarn = 0; G.rugGap = 0; G.liqWarns = [];
    const w = pd.armLiqWarn(4);
    G.rugWarn = 1; G.rugGap = 4; // column 4–5 becomes the only escape (gapW=2 at t=30)
    const spawned = pd.releaseLiq(w);
    return { rugHits: rugHits.length, rugForbidden, cageHits: cageHits.length, cageForbidden, cancelled: !spawned, warnCol: w && w.col };
  });
  ok('liquidation candles never spawn in the only escape lane of a rug wall', lanes.rugHits === 0 && lanes.rugForbidden.includes(2) && lanes.rugForbidden.includes(3), lanes);
  ok('liquidation candles never spawn in a 100x cage path', lanes.cageHits === 0 && lanes.cageForbidden.includes(1) && lanes.cageForbidden.includes(2) && lanes.cageForbidden.includes(3), lanes);
  ok('a pending telegraph is cancelled if its column becomes a rug escape lane', lanes.cancelled === true, lanes);

  // ───────── 6. 100x red trap is still only a multiplier wipe (not this new candle) ─────────
  await S(page, () => { window.__pd.bank.bal = 1000; window.__pd.bankSave(); });
  await start(page, 100);
  const trap = await S(page, () => {
    const pd = window.__pd, G = pd.G;
    G.rm = 20; G.lives = 3; G.invuln = 0; G.shield = false; G.px = G.target = 180;
    pd.hit({ type: 'r', lev: 100, x: G.px, y: pd.PY, w: 32, h: 60, passed: false, near: false, seed: 0, dead: false });
    return { st: pd.state, lives: G.lives, rm: G.rm, reason: G.reason };
  });
  ok('a 100x red trap still only zeroes the leverage and costs one life (round continues)', trap.st === 'play' && trap.lives === 2 && trap.rm === 0 && trap.reason !== 'liq', trap);

  // ───────── 7. calibration: typical ~50/50, idle ~100% loss, skilled wins clearly more than 50% ─────────
  const calib = await S(page, ({ AI }) => {
    eval(AI);
    const pd = window.__pd;
    const run = (mode, n, cfg) => {
      cfg = cfg || {};
      const out = [];
      for (let i = 0; i < n; i++) {
        pd.bank.bal = 20000; pd.bankSave();
        const cashAt = cfg.cash ? cfg.cash() : 0;
        const ai = { reactMs: mode === 'typical' ? 0.25 : (mode === 'skilled' ? 0.04 : 0), act: makeAct(mode, cashAt, !!cfg.aware) };
        out.push(pd.simRound(ai, { stake: 100, dt: 1 / 30, fastLiq: true }));   // random-walk price feed + random long/short call unless the sim says otherwise
      }
      const loss = out.filter(r => r.payout < r.stake).length / n;
      const win = out.filter(r => r.payout > r.stake).length / n;
      const liq = out.filter(r => r.liq).length / n;
      const avgReturn = out.reduce((a, r) => a + r.payout / r.stake, 0) / n;
      const reasons = {}; out.forEach(r => { reasons[r.reason] = (reasons[r.reason] || 0) + 1; });
      const right = out.filter(r => r.pickRes === 'right').length / n;
      return { n, loss, win, even: 1 - loss - win, liq, avgReturn: +avgReturn.toFixed(3), rightCalls: +right.toFixed(3), reasons, meanT: +(out.reduce((a, r) => a + r.t, 0) / n).toFixed(1) };
    };
    const tc = () => 1.5 + Math.random() * 2.5, sk = () => 2 + Math.random() * 6;
    return { typical: run('typical', 320, { cash: tc }), typicalAware: run('typical', 160, { cash: tc, aware: true }), idle: run('idle', 120), skilled: run('skilled', 160, { cash: sk, aware: true }) };
  }, { AI });
  console.log('CALIBRATION', JSON.stringify(calib));
  ok('typical human bot (250ms delay, imperfect aim, cashes at 1.5–4x LEV, random long/short call, ignores price): loses its round 45–65% of the time', calib.typical.loss >= 0.45 && calib.typical.loss <= 0.65, calib.typical);
  ok('typical bot: average return per wager is near 1.0 (0.80–1.05) — the call is luck, so no free money', calib.typical.avgReturn >= 0.80 && calib.typical.avgReturn <= 1.05, calib.typical.avgReturn);
  ok('idle bot (never moves) is wiped: average return < 0.70 and it is liquidated or rugged often', calib.idle.avgReturn < 0.70 && calib.idle.liq + (calib.idle.reasons.dead || 0) / calib.idle.n >= 0.5, calib.idle);
  ok('skilled price-aware bot (cashes only while its call is winning) wins ≥ 55% and clearly more than the typical bot', calib.skilled.win >= 0.55 && calib.skilled.win >= calib.typical.win + 0.05, { skilled: calib.skilled.win, typical: calib.typical.win });
  ok('skilled bot is rarely liquidated (< 40%)', calib.skilled.liq < 0.40, calib.skilled);
  ok('skilled average return stays near 1.0 (0.85–1.15): wins are small, losses are bigger, no guaranteed profit', calib.skilled.avgReturn >= 0.85 && calib.skilled.avgReturn <= 1.15, { typical: calib.typical.avgReturn, skilled: calib.skilled.avgReturn, idle: calib.idle.avgReturn });
  fs.writeFileSync(path.join(__dirname, 'liq-calib-results.json'), JSON.stringify(calib, null, 1));

  // ───────── 8. screenshots: warning, liquidation moment, card ─────────
  await S(page, () => { window.__pd.bank.bal = 1000; window.__pd.bankSave(); });
  await start(page, 100);
  await S(page, () => {
    const pd = window.__pd, G = pd.G;
    G.cands = []; G.texts = []; G.parts = []; G.bannerT = 0; G.flash = 0; G.shake = 0;
    G.spawnT = 99; G.rugT = 99; G.rugWarn = 0; G.bull = 0; G.invuln = 0; G.liqCD = 0; G.liqWarns = [];
    G.px = G.target = 180; G.rm = 3.6; G.lives = 3; G.streak = 8; G.t = 22; G.speedF = 1; G.stake = 100;
    // a live liq mid-field + a telegraph in another column
    pd.spawnLiqAt(2, 300);
    const w = pd.armLiqWarn(0); if (w) w.t = w.dur * 0.4;
    pd.addCand('g', 200, 360, {}); pd.addCand('r', 80, 250, {});
  });
  await page.waitForTimeout(80);
  await page.screenshot({ path: path.join(shots, 'liq-1-warning-phone.png') });

  // liquidation moment: play the dramatic sequence, snap mid-crash
  await S(page, () => {
    const pd = window.__pd, G = pd.G;
    G.cands = []; G.liqWarns = []; G.liqFast = false; G.exploded = false;
    G.px = G.target = 180; G.rm = 8; G.lives = 3; G.invuln = 0; G.shield = false; G.bannerT = 0;
    const c = pd.spawnLiqAt(3, pd.PY);
    pd.hit(c); // begins liqseq
  });
  ok('contact without liqFast enters the LIQUIDATED sequence (not the pack yet)', (await S(page, () => window.__pd.state)) === 'liqseq');
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(shots, 'liq-2-moment-phone.png') });
  await S(page, () => { window.__pd.skipLiqSeq(); if (window.RektCards) { window.RektCards.clear(); if (window.__pd.G.card) window.RektCards.add(window.__pd.G.card); } window.__pd.collRefresh && window.__pd.collRefresh(); });
  await page.waitForTimeout(200);
  ok('after the sequence, the pack/result screen opens with a LIQUIDATED card', await S(page, () => window.__pd.state === 'over' && window.__pd.G.reason === 'liq' && window.__pd.G.card && window.__pd.G.card.badges.includes('LIQUIDATED')));
  await S(page, () => window.__pd.packSkip());
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(shots, 'liq-3-card-phone.png') });
  await ctx.close();

  // ───────── 9. desktop layout ─────────
  ({ ctx, page } = await mk(browser, { tag: 'liq-desk', vp: { width: 1280, height: 800 } }));
  await fresh(page, url);
  await start(page, 100);
  await S(page, () => {
    const pd = window.__pd, G = pd.G;
    G.cands = []; G.spawnT = 99; G.rugT = 99; G.px = G.target = 180; G.rm = 5; G.t = 20;
    pd.spawnLiqAt(2, 280); pd.armLiqWarn(5);
  });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(shots, 'liq-desktop-1280.png') });
  const lay = await S(page, () => { const c = document.getElementById('c').getBoundingClientRect(); const fixed = [...document.querySelectorAll('*')].filter(e => getComputedStyle(e).position === 'fixed').length; return { w: c.width, h: c.height, fixed, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }; });
  ok('desktop: canvas fits the viewport, no position:fixed, no horizontal scroll', lay.h <= 800 && lay.fixed === 0 && lay.sw <= lay.cw, lay);
  await ctx.close();

  const failed = checks.filter(c => !c.pass);
  fs.writeFileSync(path.join(__dirname, 'liq-results.json'), JSON.stringify({ checks, failed: failed.length, errors, calib }, null, 1));
  console.log('SUMMARY', checks.length - failed.length + '/' + checks.length + ' passed; console errors: ' + errors.length); if (errors.length) console.log(errors);
  await browser.close(); srv.close();
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
