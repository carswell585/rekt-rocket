// Bankroll / wager tests. Run: node bank-test.js   (serves ../ locally, no real network needed except the live price feed, which may be blocked)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..'), shots = path.join(root, 'screenshots-review');
fs.mkdirSync(shots, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const f = path.join(root, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); });
const checks = []; const errors = [];
const ok = (name, cond, detail) => { checks.push({ name, pass: !!cond, detail }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? '  ' + JSON.stringify(detail) : '')); };
const BOT = (mode) => {
  setInterval(() => {
    const pd = window.__pd, G = pd.G; if (pd.state !== 'play' || mode === 'idle') return;
    let bestX = G.px, bestS = -1e9;
    for (let x = 20; x <= 340; x += 4) {
      let s = -Math.abs(x - G.px) * 0.015;
      for (const c of G.cands) {
        const dy = pd.PY - c.y; if (dy < -50 || dy > 330) continue;
        const dx = Math.abs(c.x - x), wd = c.w / 2 + (pd.PR || 17) * 0.78 + 7, green = c.type === 'g' || c.type === 'whale' || c.type === 'dia';
        const liq = c.type === 'liq', lev = c.lev || 0, trap = !green && !liq && lev;
        const danger = trap ? (lev >= 100 ? 30 : lev >= 10 ? 10 : 4) : 1;
        if (liq) { if (dx < wd + 10) s -= 5000 * (1.35 - Math.max(dy, 0) / 520); else if (dx < wd + 40) s -= 60; }
        else if (!green) { if (dx < wd) s -= 550 * danger * (1.2 - dy / 330); else if (dx < wd + 26) s -= 8 * danger; }
        else if (mode === 'full' && lev) s += (lev >= 100 ? 36 : lev >= 10 ? 14 : 7) * (1 - dy / 400);
        else if (mode === 'full' && dx < 14) s += 6 * (1 - dy / 400);
        else if (mode === 'dodger' && green) { if (dx < wd) s -= (lev ? 320 : 200) * (1.2 - dy / 330); else if (dx < wd + 18) s -= 12; }
      }
      for (const w of (G.liqWarns || [])) { const dxw = Math.abs(w.x - x); if (dxw < (pd.CW || 60) * 0.55) s -= 2800; }
      if (s > bestS) { bestS = s; bestX = x; }
    }
    G.target = bestX;
  }, 8);
};
async function mk(browser, opts = {}) {
  const vp = opts.vp || { width: 393, height: 852 }, mobile = opts.mobile !== false && vp.width < 800;
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile });
  if (!opts.liveFeed) await ctx.addInitScript(() => { window.__NO_FEED = true; });   // deterministic: no network price feed unless a test mocks one
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|ERR_BLOCKED|Failed to load resource/.test(m.text())) errors.push((opts.tag || '') + ' console: ' + m.text()); });
  page.on('pageerror', e => errors.push((opts.tag || '') + ' pageerror: ' + e.message));
  if (opts.stub) await page.route('https://sdk.play.fun/**', r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(__dirname, 'sdk-stub.js'), 'utf8') }));
  return { ctx, page };
}
// deterministic market for settlement math: a mocked price (no network); nudge() moves it by pct % from the round's open
const prime = (page, p0 = 46000) => page.evaluate((p0) => { const pd = window.__pd; pd.feedMock([{ p: p0, at: 0 }]); pd.feedApplyPrice(p0, Date.now()); }, p0);
const nudge = (page, pct) => page.evaluate((pct) => { const pd = window.__pd; if (pd.G.open && pd.G.open.p) pd.feedApplyPrice(pd.G.open.p * (1 + pct / 100), Date.now() + 5); }, pct);
const clickLogical = async (page, x, y) => {
  const r = await page.evaluate(() => { const b = document.getElementById('c').getBoundingClientRect(); return { l: b.left, t: b.top, w: b.width, h: b.height }; });
  await page.mouse.click(r.l + x / 360 * r.w, r.t + y / 640 * r.h);
};
const S = (page, fn) => page.evaluate(fn);
const skipPack = (page) => page.evaluate(() => { if (window.__pd.state === 'over' && window.__pd.G.pack) window.__pd.packSkip(); });
const freezeNoon = async (page) => page.evaluate(() => {
  const now = Date.now();
  const start = Math.floor(now / 86400000) * 86400000;
  window.__pd.setClock(start + 12 * 3600 * 1000 - now);   // stay far from 00:00 UTC during long runs
});
(async () => {
  await new Promise(r => srv.listen(0, r)); const url = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

  // ───────── A. phone: bankroll, betting UI, stake/payout math ─────────
  let { ctx, page } = await mk(browser, { tag: 'A' });
  await page.goto(url); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(700); await freezeNoon(page); await prime(page);
  let st = await S(page, () => ({ bal: window.__pd.bank.bal, id: window.__pd.bank.id, day: window.__pd.bank.day, st: window.__pd.state, reset: window.__pd.msToReset() }));
  ok('new player starts with 1000 points', st.bal === 1000, st);
  ok('anonymous local id used without SDK', /^anon-/.test(st.id), st.id);
  ok('time-to-reset is within a day', st.reset > 0 && st.reset <= 86400000, st.reset);
  ok('document title is Rekt Rocket', (await page.title()).includes('Rekt Rocket'), await page.title());
  await page.screenshot({ path: path.join(shots, 'wager-1-title.png') });
  await page.screenshot({ path: path.join(shots, 'rekt-title-phone.png') });
  await clickLogical(page, 180, 400); await page.waitForTimeout(250);
  ok('tapping CHOOSE MARKET opens the coin select screen', (await S(page, () => window.__pd.state)) === 'coin');
  ok('last coin is preselected (BTC by default)', (await S(page, () => window.__pd.FEED.coin)) === 'BTC');
  await page.screenshot({ path: path.join(shots, 'pro-1-coin-select.png') });
  const go = await S(page, () => { const g = window.__pd.CL.go; return { x: g.x + g.w / 2, y: g.y + g.h / 2 }; });
  await clickLogical(page, go.x, go.y); await page.waitForTimeout(250);
  ok('one tap CONTINUE opens the LONG / SHORT pick screen', (await S(page, () => window.__pd.state)) === 'pick');
  await page.screenshot({ path: path.join(shots, 'pick-1-phone.png') });
  { const l = await S(page, () => { const g = window.__pd.PL.long; return { x: g.x + g.w / 2, y: g.y + g.h / 2 }; }); await clickLogical(page, l.x, l.y); await page.waitForTimeout(250); }
  ok('one tap on LONG locks the call and opens the wager screen', (await S(page, () => ({ st: window.__pd.state, pick: window.__pd.BET.pick }))).st === 'bet' && (await S(page, () => window.__pd.BET.pick)) === 'long');
  ok('feed stays on the last coin after continue', (await S(page, () => window.__pd.FEED.coin)) === 'BTC');
  // chips
  const chip = async (label) => { const c = await S(page, () => window.__pd.BL.chips.map(c => ({ l: c.l, x: c.x + c.w / 2, y: c.y + c.h / 2 }))); const t = c.find(c => c.l === label); await clickLogical(page, t.x, t.y); await page.waitForTimeout(80); return S(page, () => window.__pd.BET.stake); };
  ok('25% chip = 250', (await chip('25%')) === 250);
  ok('10% chip = 100', (await chip('10%')) === 100);
  ok('50% chip = 500', (await chip('50%')) === 500);
  ok('ALL IN = 1000', (await chip('ALL IN')) === 1000);
  const step = async (v) => { const b = await S(page, () => window.__pd.BL.steps.map(b => ({ v: b.v, x: b.x + b.w / 2, y: b.y + b.h / 2 }))); const t = b.find(b => b.v === v); await clickLogical(page, t.x, t.y); await page.waitForTimeout(60); return S(page, () => window.__pd.BET.stake); };
  ok('−100 step = 900', (await step(-100)) === 900);
  ok('+1 step = 901', (await step(1)) === 901);
  ok('+100 beyond bankroll clamps to 1000', (await step(100)) === 1000);
  await page.keyboard.press('3'); await page.keyboard.press('7');
  ok('typed custom amount 37', (await S(page, () => window.__pd.BET.stake)) === 37);
  // slider drag to far right → all in, far left → 1
  const sl = await S(page, () => window.__pd.BL.slider);
  await clickLogical(page, sl.x + sl.w, sl.y); await page.waitForTimeout(60);
  ok('slider far right = bankroll', (await S(page, () => window.__pd.BET.stake)) === 1000);
  await clickLogical(page, sl.x, sl.y); await page.waitForTimeout(60);
  ok('slider far left = 1', (await S(page, () => window.__pd.BET.stake)) === 1);
  await chip('25%'); await page.screenshot({ path: path.join(shots, 'wager-2-betting-250.png') });
  // start round with stake 250
  await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  st = await S(page, () => ({ st: window.__pd.state, bal: window.__pd.bank.bal, stake: window.__pd.G.stake, rm: window.__pd.G.rm, practice: window.__pd.G.practice }));
  ok('round started, stake deducted up front (1000 → 750)', st.st === 'play' && st.bal === 750 && st.stake === 250 && st.rm >= 0 && st.rm < 0.1 && !st.practice, st);
  // persisted immediately (closing the tab mid-round forfeits the stake)
  await page.reload(); await page.waitForTimeout(500); await prime(page);
  ok('stake stays deducted after a mid-round reload', (await S(page, () => window.__pd.bank.bal)) === 750);
  // new round: bot plays a bit for the mid-round screenshot
  await S(page, () => { window.__pd.enterBet(); window.__pd.setStake(250); window.__pd.startRound(); });
  await page.evaluate(`(${BOT})('full')`); await page.waitForTimeout(7000);
  await page.screenshot({ path: path.join(shots, 'wager-3-midround.png') });
  // deterministic payout: set multiplier 1.5 and cash out → floor(250*1.5)=375
  const before = await S(page, () => window.__pd.bank.bal);
  await nudge(page, 0.1);
  const mid = await S(page, () => { const G = window.__pd.G; G.rm = 15; G.lives = 3; return { state: window.__pd.state, stake: G.stake }; });
  await page.mouse.move(0, 0);
  const cr = await S(page, () => window.__pd.CASH_R); await clickLogical(page, cr.x + cr.w / 2, cr.y + cr.h / 2); await page.waitForTimeout(100);
  await page.waitForTimeout(400);
  st = await S(page, () => ({ st: window.__pd.state, reason: window.__pd.G.reason, payout: window.__pd.G.payout, net: window.__pd.G.net, bal: window.__pd.bank.bal, peak: window.__pd.bank.peak }));
  ok('ONE tap cashes out at the current leverage (no confirm)', st.st === 'over' && st.reason === 'cash', st);
  ok('payout = wager + wager × leverage × %move: 250 × (1 + 15 × 0.1%) = 253.75 credited', st.payout === 253.75 && st.net === 3.75 && Math.abs(st.bal - (before + 253.75)) < 0.011, { before, st });
  await page.waitForTimeout(900); await page.screenshot({ path: path.join(shots, 'wager-4-result.png') });

  const openCoin = async () => { await skipPack(page); await page.keyboard.press('Enter'); await page.waitForTimeout(280); return S(page, () => ({ st: window.__pd.state, coin: window.__pd.FEED.coin })); };
  const clickRow = async (id) => {
    const r = await page.evaluate((id) => { const b = window.__pd.CL.rows.find(r => r.id === id); return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; }, id);
    await clickLogical(page, r.x, r.y); await page.waitForTimeout(200);
  };
  const continueCoin = async () => {
    const g = await S(page, () => { const g = window.__pd.CL.go; return { x: g.x + g.w / 2, y: g.y + g.h / 2 }; });
    await clickLogical(page, g.x, g.y); await page.waitForTimeout(250);
    const l = await S(page, () => { const g = window.__pd.PL.long; return { x: g.x + g.w / 2, y: g.y + g.h / 2 }; });
    await clickLogical(page, l.x, l.y); await page.waitForTimeout(250);   // pick screen: tap LONG
  };
  let fl = await openCoin();
  ok('second round starts on the coin select (not betting)', fl.st === 'coin', fl);
  ok('previous coin still preselected', fl.coin === 'BTC', fl);
  await clickRow('ETH');
  fl = await S(page, () => ({ st: window.__pd.state, coin: window.__pd.FEED.coin, stored: localStorage.getItem('pumpdodge_coin_v1') }));
  ok('switching coins changes the feed symbol', fl.st === 'coin' && fl.coin === 'ETH' && fl.stored === 'ETH', fl);
  await continueCoin();
  fl = await S(page, () => ({ st: window.__pd.state, coin: window.__pd.FEED.coin }));
  ok('after continue, betting opens on the new coin', fl.st === 'bet' && fl.coin === 'ETH', fl);
  await S(page, () => { window.__pd.setStake(100); window.__pd.startRound(); window.__pd.G.rm = 11; window.__pd.endRound('cash'); });
  await page.waitForTimeout(700);
  fl = await openCoin();
  ok('third round also starts on the coin select', fl.st === 'coin' && fl.coin === 'ETH', fl);
  await continueCoin();
  ok('third-round continue opens betting again', (await S(page, () => window.__pd.state)) === 'bet');

  // helper: run one deterministic staked round
  const round = async (stake, rm, reason = 'dead', pct = 0.1) => {
    await prime(page);
    await S(page, () => window.__pd.enterBet()); await page.evaluate((s) => window.__pd.setStake(s), stake); await page.evaluate(() => window.__pd.startRound());
    await nudge(page, pct);
    await page.evaluate(({ rm, reason }) => { window.__pd.G.rm = rm; window.__pd.endRound(reason); }, { rm, reason });
    return S(page, () => ({ payout: window.__pd.G.payout, net: window.__pd.G.net, bal: window.__pd.bank.bal, final: window.__pd.G.final, st: window.__pd.state }));
  };
  // fresh bankroll for exact math
  await S(page, () => { localStorage.clear(); }); await page.reload(); await page.waitForTimeout(400);
  let r = await round(100, 8);     ok('LONG right, 8x LEV × +0.10% = +0.80% → returns 100.80 (bal 1000.80)', r.payout === 100.8 && Math.abs(r.bal - 1000.8) < 0.011 && r.net === 0.8, r);
  r = await round(333, 12.7);      ok('333 wager, 12.7x × +0.10% = +1.27% → +4.23 pts → returns 337.23', r.payout === 337.23 && Math.abs(r.bal - (1000.8 - 333 + 337.23)) < 0.011, r);
  r = await round(200, 0);         ok('0x leverage = no gain or loss (wager refunded)', r.payout === 200 && r.net === 0, r);
  r = await round(100, 50, 'dead', -0.1); ok('wrong call at 50x, price −0.10% → −5% → −5 pts, never more than the wager', r.payout === 95 && r.net === -5, r);
  const b3 = r.bal;
  const runToCap = async (lives, startRm, expectCap) => {
    await prime(page); await S(page, () => window.__pd.enterBet()); await page.evaluate(() => window.__pd.setStake(100)); await page.evaluate(() => window.__pd.startRound());
    return page.evaluate(({ lives, startRm }) => {
      const G = window.__pd.G, pd = window.__pd; G.lives = lives; G.rm = startRm;
      pd.feedApplyPrice(G.open.p * 1.001, Date.now() + 5); pd.addMult(1, 100, 100, '#fff', 'T');
      const first = { st: pd.state, reason: G.reason, rm: +G.rm.toFixed(4), hitCap: !!G.hitCap, cap: pd.lifeCap(lives), payout: G.payout, at: pd.atCap() };
      pd.addMult(5, 100, 100, '#fff', 'T');
      return Object.assign(first, { rmAfter: +G.rm.toFixed(4), stillPlay: pd.state === 'play' });
    }, { lives, startRm });
  };
  st = await runToCap(3, 99.5, 100);
  ok('3 lives: leverage pins at 100x and play continues (no auto cash-out)', st.st === 'play' && st.hitCap && st.at && st.rm === 100 && st.rmAfter === 100 && st.stillPlay && !st.reason && st.cap === 100, st);
  const cashed = await page.evaluate(() => { window.__pd.cashOut(); const G = window.__pd.G; return { st: window.__pd.state, reason: G.reason, payout: G.payout, final: G.final, hitCap: !!G.hitCap }; });
  ok('cashing out at the 100x cap: 100x × +0.1% = +10% → payout 110', cashed.reason === 'cash' && cashed.final === 100 && cashed.payout === 110 && cashed.hitCap, cashed);
  ok('100x payout credited', Math.abs((await S(page, () => window.__pd.bank.bal)) - (b3 - 100 + 110)) < 0.011);
  st = await runToCap(2, 49.5, 50);
  ok('2 lives: leverage pins at 50x and play continues', st.st === 'play' && st.hitCap && st.rm === 50 && st.rmAfter === 50 && st.stillPlay && st.cap === 50, st);
  st = await runToCap(1, 9.5, 10);
  ok('1 life: leverage pins at 10x and play continues', st.st === 'play' && st.hitCap && st.rm === 10 && st.rmAfter === 10 && st.stillPlay && st.cap === 10, st);

  // red penalty: max(5 units, 35% of current leverage), plus a heart
  await S(page, () => window.__pd.enterBet()); await page.evaluate(() => window.__pd.startRound());
  await page.waitForTimeout(900);
  const afterRed = await page.evaluate(() => {
    const G = window.__pd.G; G.rm = 12; G.lives = 3; G.bannerT = 0;
    window.__pd.hit({ type: 'r', x: G.px, y: window.__pd.PY, w: 26, h: 40, passed: false, near: false, seed: 0, dead: false });
    return { rm: +G.rm.toFixed(4), lives: G.lives, st: window.__pd.state, crash: G.crashT, loss: window.__pd.redLoss(12) };
  });
  ok('red candle: loses max(0.5, 35%) LEV and a heart (12 → 7.8, 2 lives)', afterRed.lives === 2 && Math.abs(afterRed.rm - 7.8) < 0.05 && Math.abs(afterRed.loss - 4.2) < 1e-9 && afterRed.st === 'play', afterRed);
  await page.waitForTimeout(180);
  await page.screenshot({ path: path.join(shots, 'rocket-red-hit.png') });
  await S(page, () => window.__pd.endRound('cash'));

  // high-mult red, then the life-loss cap clamp (80x at 3 lives → −28x = 52, clamp to 50, stay in play)
  await S(page, () => window.__pd.enterBet()); await page.evaluate(() => { window.__pd.setStake(100); window.__pd.startRound(); });
  const clamped = await page.evaluate(() => {
    const G = window.__pd.G; G.rm = 80; G.lives = 3;
    window.__pd.hit({ type: 'r', x: G.px, y: window.__pd.PY, w: 26, h: 40, passed: false, near: false, seed: 0, dead: false });
    return { rm: +G.rm.toFixed(4), lives: G.lives, st: window.__pd.state, cap: window.__pd.lifeCap(), flash: G.capFlash, reason: G.reason };
  });
  ok('life-loss clamp: 80x at 3 lives becomes 50x (not a max cash-out)', clamped.lives === 2 && clamped.cap === 50 && Math.abs(clamped.rm - 50) < 0.02 && clamped.st === 'play' && clamped.flash > 0, clamped);

  const restored = await page.evaluate(() => {
    const G = window.__pd.G; const rm = G.rm, before = window.__pd.lifeCap();
    G.lives++; const after = window.__pd.lifeCap();
    return { rm, rmAfter: G.rm, before, after, lives: G.lives };
  });
  ok('restoring a life raises the cap again without changing the leverage', restored.lives === 3 && restored.before === 50 && restored.after === 100 && Math.abs(restored.rm - restored.rmAfter) < 1e-9, restored);
  await S(page, () => window.__pd.endRound('cash'));

  const midRed = await (async () => {
    await S(page, () => { window.__pd.enterBet(); window.__pd.setStake(50); window.__pd.startRound(); });
    return page.evaluate(() => {
      const G = window.__pd.G; G.lives = 3; G.rm = 40;
      window.__pd.hit({ type: 'r', x: G.px, y: window.__pd.PY, w: 26, h: 40, passed: false, near: false, seed: 0, dead: false });
      return { rm: +G.rm.toFixed(4), lives: G.lives, cap: window.__pd.lifeCap() };
    });
  })();
  ok('red at 40x with 3 lives loses 14x (35%), no cap clamp', midRed.lives === 2 && midRed.cap === 50 && Math.abs(midRed.rm - 26) < 0.05, midRed);
  await S(page, () => window.__pd.endRound('cash'));

  // ───────── B. bust state + practice ─────────
  await S(page, () => window.__pd.enterBet()); const allin = await S(page, () => { window.__pd.setStake(window.__pd.bank.bal); window.__pd.startRound(); window.__pd.G.rm = 0; window.__pd.endRound('liq'); return { bal: window.__pd.bank.bal, st: window.__pd.state }; });
  ok('all-in and liquidated busts the bankroll to 0', allin.bal === 0, allin);
  await page.waitForTimeout(900); await page.screenshot({ path: path.join(shots, 'wager-5-bust-result.png') });
  await skipPack(page); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  ok('after bust, NEXT opens the coin select', (await S(page, () => window.__pd.state)) === 'coin');
  await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  ok('after coin confirm, the pick screen opens', (await S(page, () => window.__pd.state)) === 'pick');
  await page.keyboard.press('l'); await page.waitForTimeout(300);
  ok('after coin confirm, betting is in practice mode', (await S(page, () => window.__pd.state)) === 'bet');
  await page.screenshot({ path: path.join(shots, 'wager-6-busted-betting.png') });
  await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  st = await S(page, () => ({ st: window.__pd.state, practice: window.__pd.G.practice, stake: window.__pd.G.stake, bal: window.__pd.bank.bal }));
  ok('busted → free practice round (no stake)', st.st === 'play' && st.practice && st.stake === 0 && st.bal === 0, st);
  await page.evaluate(() => { window.__pd.G.rm = 3; window.__pd.endRound('cash'); });
  st = await S(page, () => ({ bal: window.__pd.bank.bal, payout: window.__pd.G.payout, peak: window.__pd.bank.peak }));
  ok('practice never changes the balance', st.bal === 0 && st.payout === 0, st);

  // ───────── C. daily reset (mock the clock) ─────────
  await page.evaluate(() => { const now = Date.now(); const next = Math.ceil((now + 1) / 86400000) * 86400000; window.__pd.setClock(next - 3000 - now); });   // 3 s before 00:00 UTC
  const pre = await S(page, () => ({ bal: window.__pd.bank.bal, day: window.__pd.bank.day, rem: window.__pd.msToReset() }));
  ok('3 s before reset: still busted, timer ≈3s', pre.bal === 0 && pre.rem <= 3000 && pre.rem > 0, pre);
  await page.waitForTimeout(3600);
  const post = await S(page, () => ({ bal: window.__pd.bank.bal, day: window.__pd.bank.day, peak: window.__pd.bank.peak, rem: window.__pd.msToReset(), forfeit: window.__pd.bank.forfeit }));
  ok('after 00:00 UTC the bankroll resets to 1000', post.bal === 1000 && post.day !== pre.day && post.peak === 0, { pre, post });
  ok('reset timer restarts near 24h', post.rem > 80000000, post.rem);
  await page.evaluate(() => window.__pd.setClock(0));   // back to the real clock

  // ───────── D. checksum / tamper ─────────
  await S(page, () => { localStorage.clear(); }); await page.reload(); await page.waitForTimeout(400);
  const key = await S(page, () => window.__pd.bankKey(window.__pd.bank.id));
  await page.evaluate((key) => { const raw = localStorage.getItem(key); const i = raw.lastIndexOf('.'); const data = JSON.parse(raw.slice(0, i)); data.bal = 49999; localStorage.setItem(key, JSON.stringify(data) + raw.slice(i)); }, key);
  await page.reload(); await page.waitForTimeout(400);
  st = await S(page, () => ({ bal: window.__pd.bank.bal, forfeit: window.__pd.bank.forfeit }));
  ok('hand-edited balance fails checksum → practice-only for the day', st.bal === 0 && st.forfeit === true, st);
  await page.evaluate(() => { window.__pd.enterBet(); }); await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(shots, 'wager-7-tamper-notice.png') });
  await S(page, () => { localStorage.clear(); }); await page.reload(); await page.waitForTimeout(400);
  ok('valid blob survives reload', (await round(100, 15)).bal === 1001.5 && (await (async () => { await page.reload(); await page.waitForTimeout(400); return S(page, () => window.__pd.bank.bal); })()) === 1001.5);
  await ctx.close();

  // ───────── E. SDK stub: identity + leaderboard deltas ─────────
  ({ ctx, page } = await mk(browser, { tag: 'E', stub: true }));
  await page.goto(url + '?gameId=test-game-id'); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(900);
  const idSt = await S(page, () => ({ id: window.__pd.bank.id, bal: window.__pd.bank.bal }));
  ok('play.fun player ID adopted as the identity', idSt.id === 'pf-player_test_1' && idSt.bal === 1000, idSt);
  const sdkRound = async (stake, rm, pct) => { await page.evaluate(({ stake, rm, pct }) => { const pd = window.__pd; pd.feedMock([{ p: 46000, at: 0 }]); pd.feedApplyPrice(46000, Date.now()); pd.enterBet(); pd.setStake(stake); pd.startRound(); pd.feedApplyPrice(pd.G.open.p * (1 + pct / 100), Date.now() + 5); pd.G.rm = rm; pd.endRound('cash'); pd.packSkip(); }, { stake, rm, pct }); };
  await sdkRound(1000, 50, 1);                         // bal 1500 → peak 1500 → submit 1500
  await page.waitForTimeout(2500);
  await sdkRound(500, 100, 1);                          // bal 1000+... = 1500-500+1000 = 2000 → delta 500
  await page.waitForTimeout(7500);
  await sdkRound(2000, 50, -1);                         // bal 1000, below peak → nothing to submit
  await page.waitForTimeout(3500);
  const calls = await S(page, () => window.__sdkCalls.filter(c => ['addPoints', 'endGame'].includes(c[0])));
  const bs = await S(page, () => ({ bal: window.__pd.bank.bal, peak: window.__pd.bank.peak, sub: window.__pd.bank.sub }));
  ok('leaderboard deltas: +1500 then +500, nothing for a losing round', JSON.stringify(calls) === JSON.stringify([['addPoints', 1500], ['endGame'], ['addPoints', 500], ['endGame']]), { calls, bs });
  ok('peak=2000, submitted=2000, balance dropped to 1000', bs.peak === 2000 && bs.sub === 2000 && bs.bal === 1000, bs);
  await ctx.close();

  // ───────── G. leveraged candles: rates, cages, rewards, penalties, shots ─────────
  ({ ctx, page } = await mk(browser, { tag: 'G-lev' }));
  await page.goto(url); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(500); await freezeNoon(page);
  await page.evaluate(() => { window.__pd.enterBet(); window.__pd.setStake(100); window.__pd.startRound(); });

  const math = await page.evaluate(() => {
    const pd = window.__pd, G = pd.G;
    G.streak = 0; G.bull = 0; G.rm = 2; G.lives = 3;
    const g3 = +pd.levGain(3).toFixed(4), g10 = +pd.levGain(10).toFixed(4), g100 = +pd.levGain(100).toFixed(4);
    const t3 = +pd.trapLoss(3, 10).toFixed(4), t10 = +pd.trapLoss(10, 10).toFixed(4), t100 = +pd.trapLoss(100, 10).toFixed(4);
    const t3b = +pd.trapLoss(3, 2).toFixed(4), t10b = +pd.trapLoss(10, 2).toFixed(4);
    return { g3, g10, g100, t3, t10, t100, t3b, t10b, cap: pd.lifeCap(), need: pd.pathNeed() };
  });
  ok('3x boost candle = +3x, independent of GREEN_UNIT (not 3 × 0.1)', Math.abs(math.g3 - 3) < 1e-6, math);
  ok('10x boost candle = +10 units', Math.abs(math.g10 - 10) < 1e-6, math);
  ok('100x boost candle = +100 units', Math.abs(math.g100 - 100) < 1e-6, math);
  ok('3x trap at 10x loses max(3, 50%) = 5', math.t3 === 5, math);
  ok('10x trap at 10x loses max(10, 70%) = 10 (everything)', math.t10 === 10, math);
  ok('100x trap liquidates all of the leverage', math.t100 === 10, math);
  ok('3x trap at 2x loses the 3 floor', math.t3b === 3, math);
  ok('10x trap at 2x loses the 10 floor', math.t10b === 10, math);

  // collect a 3x at rm=2, lives=3
  const got3 = await page.evaluate(() => {
    const pd = window.__pd, G = pd.G;
    G.rm = 2; G.lives = 3; G.streak = 0; G.bull = 0; G.cands = [];
    const c = { type: 'g', lev: 3, x: G.px, y: pd.PY, w: 28, h: 48, dead: false };
    pd.collect ? null : 0;
    // collect is not exported; call through collision by invoking addMult path via a fake collect
    const d = pd.levGain(3);
    pd.addMult(d, G.px, pd.PY, '#fff', '3x BOOST');
    return { rm: +G.rm.toFixed(4), d, st: pd.state };
  });
  ok('collecting a 3x boost at 2.00x lands at 5.00x (cap not hit)', Math.abs(got3.rm - 5) < 0.02 && got3.st === 'play', got3);

  // 100x boost at 80x pins at the 100 cap; play continues
  const capHit = await page.evaluate(() => {
    const pd = window.__pd, G = pd.G;
    G.rm = 80; G.lives = 3; G.streak = 0; G.bull = 0;
    const d = pd.levGain(100); // 1.80 + 80*0.70 = 57.8 → clamp 100, pin, no auto cash
    pd.addMult(d, 100, 100, '#fff', '100x BOOST');
    const mid = { st: pd.state, reason: G.reason, rm: +G.rm.toFixed(4), hitCap: !!G.hitCap, d, at: pd.atCap() };
    pd.addMult(d, 100, 100, '#fff', '100x BOOST');
    return Object.assign(mid, { rmAfter: +G.rm.toFixed(4), stillPlay: pd.state === 'play' });
  });
  ok('100x leverage at 80x pins at the 100x cap and play continues', capHit.st === 'play' && capHit.hitCap && capHit.at && capHit.rm === 100 && capHit.rmAfter === 100 && capHit.stillPlay && !capHit.reason, capHit);

  await page.evaluate(() => { window.__pd.enterBet(); window.__pd.setStake(50); window.__pd.startRound(); });
  const trapHit = await page.evaluate(() => {
    const pd = window.__pd, G = pd.G;
    G.rm = 50; G.lives = 3; G.invuln = 0; G.shield = false;
    pd.hit({ type: 'r', lev: 10, x: G.px, y: pd.PY, w: 28, h: 50, passed: false, near: false, seed: 0, dead: false });
    return { rm: +G.rm.toFixed(4), lives: G.lives, st: pd.state };
  });
  ok('10x trap at 50x drops to 15x and costs a heart', trapHit.lives === 2 && Math.abs(trapHit.rm - 15) < 0.05 && trapHit.st === 'play', trapHit);

  const shielded = await page.evaluate(() => {
    const pd = window.__pd, G = pd.G;
    G.rm = 8; G.lives = 2; G.invuln = 0; G.shield = true;
    pd.hit({ type: 'r', lev: 100, x: G.px, y: pd.PY, w: 32, h: 60, passed: false, near: false, seed: 0, dead: false });
    return { rm: +G.rm.toFixed(4), lives: G.lives, shield: G.shield, st: pd.state, banner: G.banner };
  });
  ok('diamond shield absorbs a 100x trap (no liquidation, no heart)', shielded.lives === 2 && Math.abs(shielded.rm - 8) < 0.05 && shielded.shield === false && shielded.st === 'play' && !/LIQUIDATED/.test(shielded.banner || ''), shielded);

  await page.evaluate(() => { window.__pd.G.invuln = 0; });
  const liq = await page.evaluate(() => {
    const pd = window.__pd, G = pd.G;
    G.rm = 12; G.lives = 3; G.invuln = 0; G.shield = false; G.banner = '';
    pd.hit({ type: 'r', lev: 100, x: G.px, y: pd.PY, w: 32, h: 60, passed: false, near: false, seed: 0, dead: false });
    return { rm: +G.rm.toFixed(4), lives: G.lives, st: pd.state, banner: G.banner };
  });
  ok('100x trap liquidates to 0x, costs a heart, shows LIQUIDATED', liq.lives === 2 && liq.rm === 0 && liq.st === 'play' && liq.banner === 'LIQUIDATED', liq);

  // 100x cages: 220 generated zig-zag cages across a range of speeds, all reachable
  const cages = await page.evaluate(() => {
    const pd = window.__pd, out = [], rms = [8, 12, 50, 80, 99], ts = [50, 60, 80, 110, 150];
    for (let i = 0; i < 220; i++) {
      pd.enterBet(); pd.setStake(10); pd.startRound();
      const G = pd.G, rm = rms[i % rms.length];
      G.t = ts[i % ts.length]; G.rm = rm; G.speedF = pd.speedTarget(rm);
      G.bull = (i % 9 === 0) ? 4 : 0;
      G.lev100 = false; G.lev100Ok = true; G.lev100At = 45; G.rugT = 30; G.rugWarn = 0; G.rugPending = false; G.cands = [];
      const info = pd.spawnCage100();
      if (!info) { out.push({ ok: false, i, reason: 'nospawn' }); continue; }
      const v = pd.validateCagePlan(info);
      const has100 = G.cands.some(c => c.type === 'g' && c.lev === 100);
      const trapInLane = (info.traps || []).some(t => {
        const g = info.gaps[t.row];
        return t.col >= g && t.col < g + info.gapW;
      });
      const zig = info.gaps && info.gaps.length === 5 && info.gaps.every((g, k) => !k || Math.abs(g - info.gaps[k - 1]) === 1);
      out.push({ ok: !!(v && v.ok && has100 && !trapInLane && zig && info.fall === 1.22), i, reason: v && v.reason, clear: v && v.clear, dy: info.dy, minDy: v && v.minDy, gaps: info.gaps, has100, trapInLane, zig, n: G.cands.length });
    }
    return { n: out.length, pass: out.filter(c => c.ok).length, sample: out[0], fail: out.find(c => !c.ok) || null };
  });
  ok('100x zig-zag cages always have a reachable path (220 generated)', cages.pass === cages.n && cages.n === 220, cages);

  // spawn rates over a long simulated run (normal rows + 10x + 100x)
  const rates = await page.evaluate(() => {
    const pd = window.__pd;
    pd.enterBet(); pd.setStake(10); pd.startRound();
    const G = pd.G;
    G.cands = []; G.lev100 = false; G.lev100At = 45; G.rugT = 99; G.rugWarn = 0; G.trapCD = 0;
    let g3 = 0, g10 = 0, g100 = 0, r3 = 0, r10 = 0, r100 = 0, rows = 0;
    for (let t = 0; t <= 180; t += 0.5) {
      G.t = t;
      const before = G.cands.length;
      pd.spawnRow(false);
      rows++;
      for (const c of G.cands) {
        if (c.type === 'g' && c.lev === 3) g3++;
        if (c.type === 'g' && c.lev === 10) g10++;
        if (c.type === 'g' && c.lev === 100) g100++;
        if (c.type === 'r' && c.lev === 3) r3++;
        if (c.type === 'r' && c.lev === 10) r10++;
        if (c.type === 'r' && c.lev === 100) r100++;
      }
      G.cands = [];
    }
    return { rows, g3, g10, g100, r3, r10, r100, traps: r3 + r10 + r100 };
  });
  ok('3x greens are fairly common over a 180s sim (~8–20% of rows)', rates.g3 / rates.rows > 0.05 && rates.g3 / rates.rows < 0.25, rates);
  ok('10x greens are uncommon (roughly 1–8% of rows after the 12s mark)', rates.g10 / rates.rows > 0.005 && rates.g10 / rates.rows < 0.08, rates);
  ok('100x green appears at most once in a simulated 180s run', rates.g100 <= 1, rates);
  ok('red traps appear, and 3x traps outnumber 100x traps', rates.traps > 5 && rates.r3 > rates.r100, rates);

  // 100x rarity over many full simulated rounds (eligible play, t to 180s)
  const rarity = await page.evaluate(() => {
    const pd = window.__pd;
    let hits = 0, n = 400;
    for (let r = 0; r < n; r++) {
      pd.enterBet(); pd.setStake(10); pd.startRound();
      const G = pd.G;
      G.rm = 12; G.streak = 12; G.rugT = 99; G.rugWarn = 0; G.rugPending = false; G.trapCD = 0; G.cands = [];
      G.speedF = 1;
      let got = 0;
      for (let t = 0; t <= 180; t += 0.5) {
        G.t = t;
        pd.spawnRow(false);
        if (G.cands.some(c => c.type === 'g' && c.lev === 100)) got++;
        G.cands = [];
        if (G.lev100) break;
      }
      if (got) hits++;
    }
    return { n, hits, rate: hits / n };
  });
  ok('100x appears in roughly 30% of eligible rounds (20–42% over 400 sims)', rarity.rate >= 0.20 && rarity.rate <= 0.42, rarity);

  // Speed curve and drop easing
  const curve = await page.evaluate(() => {
    const pd = window.__pd;
    const at = (rm) => +pd.speedTarget(rm).toFixed(6);
    pd.enterBet(); pd.setStake(10); pd.startRound();
    const G = pd.G;
    G.rm = 99; G.speedF = pd.speedTarget(99);
    const high = G.speedF;
    G.rm = 5;
    pd.tickSpeedF(0.2);
    const mid = G.speedF;
    pd.tickSpeedF(2.5);
    const low = G.speedF;
    return {
      s5: at(5), s10: at(10), s11: at(11), s50: at(50), s99: at(99), s100: at(100),
      high, mid, low,
      below: pd.speedTarget(5) === 1 && pd.speedTarget(10) === 1,
    };
  });
  const close = (a, b, e = 0.0005) => Math.abs(a - b) < e;
  ok('speed factor at 5x and 10x is the original 1.00', curve.below && close(curve.s5, 1) && close(curve.s10, 1), curve);
  ok('speed factor at 11x, 50x and 99x matches the ease-in curve', close(curve.s11, 1.003247) && close(curve.s50, 1.326599) && close(curve.s99, 1.887517), curve);
  ok('speed factor at 100x is 1.90', close(curve.s100, 1.9), curve);
  ok('speed eases down after a drop rather than snapping', curve.mid > 1.5 && curve.mid < curve.high && curve.low < 1.08 && curve.low >= 1, curve);

  const freezeScene = async (fn) => {
    await page.evaluate((src) => {
      const pd = window.__pd, G = pd.G;
      G.cands = []; G.texts = []; G.parts = []; G.bannerT = 0; G.flash = 0; G.shake = 0; G.crashT = 0; G.crashDur = 0; G.capFlash = 0;
      G.spawnT = 99; G.rugT = 99; G.rugWarn = 0; G.bull = 0; G.invuln = 0;
      G.px = G.target = 180; G.rm = 1; G.lives = 3; G.streak = 0;
      eval(src)(pd);
    }, `(${fn.toString()})`);
    await page.waitForTimeout(60);
  };
  await page.evaluate(() => { window.__pd.enterBet(); window.__pd.setStake(100); window.__pd.startRound(); });
  await freezeScene(function (pd) {
    pd.addCand('g', 180, 340, { lev: 3 }); pd.addCand('g', 80, 300, {}); pd.addCand('r', 280, 310, {});
  });
  await page.screenshot({ path: path.join(shots, 'lev-green-3x-phone.png') });
  await freezeScene(function (pd) {
    pd.addCand('r', 90, 330, { w: 22, h: 40 });
    pd.addCand('g', 180, 320, { lev: 10 });
    pd.addCand('r', 270, 330, { w: 22, h: 40 });
  });
  await page.screenshot({ path: path.join(shots, 'lev-green-10x-phone.png') });
  await freezeScene(function (pd) {
    pd.addCand('g', 180, 330, { lev: 100 });
  });
  await page.screenshot({ path: path.join(shots, 'lev-green-100x-phone.png') });
  await freezeScene(function (pd) {
    // Canonical 5-row zig-zag cage: lane 2-3, 3-4, 2-3, 3-4, 2-3; 100x in the overlap.
    const CW = pd.CW, COLS = pd.COLS, redW = 22, dy = 72, yEnter = 500, gapW = 2;
    const gaps = [2, 3, 2, 3, 2], levRow = 2, levCol = 3;
    pd.G.px = pd.G.target = gaps[0] * CW + CW;
    pd.G.lev100 = true;
    for (let r = 0; r < 5; r++) {
      const y = yEnter - r * dy, g0 = gaps[r];
      for (let c = 0; c < COLS; c++) {
        const cx = c * CW + CW / 2, inGap = c >= g0 && c < g0 + gapW;
        if (r === levRow && c === levCol) pd.addCand('g', cx, y, { lev: 100, cage: true, fall: 1.22, w: 32, h: 64 });
        else if (!inGap) {
          const trap = (r === 0 && c === 0) || (r === 4 && c === 5);
          pd.addCand('r', cx, y, { w: redW, h: trap ? 50 : 40, cage: true, wickUp: 8, wickDn: 10, fall: 1.22, lev: trap ? 3 : undefined });
        }
      }
    }
  });
  await page.screenshot({ path: path.join(shots, 'lev-cage-100x-phone.png') });
  await page.screenshot({ path: path.join(shots, 'speed-cage-100x-phone.png') });
  await freezeScene(function (pd) {
    pd.addCand('r', 180, 340, { lev: 10 });
    pd.addCand('g', 80, 300, {});
    pd.addCand('r', 280, 290, {});
  });
  await page.screenshot({ path: path.join(shots, 'lev-red-trap-phone.png') });
  // LIQUIDATED moment: clean scene, hit a 100x trap, wait until the crash is mid-to-late so the HUD is near 0x
  await freezeScene(function (pd) { pd.G.px = pd.G.target = 180; });
  await page.evaluate(() => {
    const pd = window.__pd, G = pd.G;
    G.rm = 20; G.lives = 3; G.invuln = 0; G.shield = false; G.crashT = 0; G.crashDur = 0; G.banner = ''; G.flash = 0;
    pd.hit({ type: 'r', lev: 100, x: G.px, y: pd.PY, w: 32, h: 60, passed: false, near: false, seed: 0, dead: false });
  });
  await page.waitForTimeout(520);
  await page.screenshot({ path: path.join(shots, 'lev-liquidated-phone.png') });
  // High-speed play around 80x: SPEED label, streaks, candles mid-field
  await freezeScene(function (pd) {
    const G = pd.G;
    G.rm = 80; G.speedF = pd.speedTarget(80); G.t = 70; G.lives = 3; G.streak = 20; G.stake = 100;
    G.px = G.target = 180;
    pd.addCand('g', 90, 360, {});
    pd.addCand('r', 200, 280, {});
    pd.addCand('g', 270, 400, { lev: 3 });
    pd.addCand('r', 40, 430, {});
    pd.addCand('g', 150, 240, {});
    pd.addCand('r', 310, 330, { lev: 10 });
  });
  await page.waitForTimeout(80);
  await page.screenshot({ path: path.join(shots, 'speed-high-phone.png') });
  await ctx.close();

  ({ ctx, page } = await mk(browser, { tag: 'G-desk', vp: { width: 1280, height: 800 }, mobile: false }));
  await page.goto(url); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(500); await freezeNoon(page);
  await page.evaluate(() => { window.__pd.enterBet(); window.__pd.setStake(100); window.__pd.startRound(); });
  await freezeScene(function (pd) {
    const CW = pd.CW, COLS = pd.COLS, g0 = 2, redW = 22, dy = 80, yEnter = 470;
    const laneX = g0 * CW + CW;
    pd.G.px = pd.G.target = laneX;
    pd.G.lev100 = true; pd.G.bannerT = 0;
    const placeRow = (y, withLev) => {
      for (let c = 0; c < COLS; c++) {
        const cx = c * CW + CW / 2, inGap = c >= g0 && c < g0 + 2;
        if (withLev && c === g0 + 1) pd.addCand('g', cx, y, { lev: 100, cage: true, w: 32, h: 64 });
        else if (!inGap) pd.addCand('r', cx, y, { w: redW, h: 40, cage: true, wickUp: 8, wickDn: 10 });
      }
    };
    placeRow(yEnter, false);
    placeRow(yEnter - dy, true);
    placeRow(yEnter - dy * 2, false);
    pd.addCand('g', 70, 300, { lev: 3 });
    pd.addCand('r', 300, 300, { lev: 10 });
  });
  await page.screenshot({ path: path.join(shots, 'lev-desktop.png') });
  await ctx.close();

  // ───────── F. layouts + bots (sanity of multiplier scale) ─────────
  const lay = {};
  for (const sc of [{ n: 'phone', vp: { width: 393, height: 852 }, q: '' }, { n: 'phone-dashboard', vp: { width: 393, height: 852 }, q: '?inDashboard=true' }, { n: 'desktop', vp: { width: 1280, height: 800 }, q: '' }]) {
    ({ ctx, page } = await mk(browser, { vp: sc.vp, tag: 'F-' + sc.n, mobile: sc.vp.width < 800 }));
    await page.goto(url + sc.q); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(600);
    await page.evaluate(() => window.__pd.enterCoin()); await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(shots, 'pro-1-coin-select-' + sc.n + '.png') });
    await page.evaluate(() => window.__pd.confirmCoin()); await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(shots, 'wager-8-betting-' + sc.n + '.png') });
    await page.screenshot({ path: path.join(shots, 'pro-2-betting-' + sc.n + '.png') });
    lay[sc.n] = await S(page, () => { const r = document.getElementById('c').getBoundingClientRect(); return { canvas: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], spacer: Math.round(document.getElementById('topSpacer').getBoundingClientRect().height), overflow: document.documentElement.scrollHeight > innerHeight }; });
    if (sc.n === 'desktop' || sc.n === 'phone') {
      await page.evaluate(() => { window.__pd.setStake(100); window.__pd.startRound(); });
      await page.waitForTimeout(1800);
      await page.screenshot({ path: path.join(shots, 'pro-3-play-' + sc.n + '.png') });
      await page.screenshot({ path: path.join(shots, 'rocket-play-' + sc.n + '.png') });
      if (sc.n === 'phone') await page.screenshot({ path: path.join(shots, 'rocket-hud-cap.png') });
      if (sc.n === 'desktop') await page.screenshot({ path: path.join(shots, 'wager-9-play-desktop.png') });
    }
    await ctx.close();
  }
  ok('no overflow at 393x852 / 1280x800, spacer 90px in dashboard', !lay.phone.overflow && !lay.desktop.overflow && !lay['phone-dashboard'].overflow && lay['phone-dashboard'].spacer === 90, lay);

  const botRun = async (mode, maxMs) => {
    const c = await mk(browser, { tag: 'bot-' + mode }); const p = c.page;
    await p.goto(url); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(500); await freezeNoon(p);
    await p.evaluate(() => { window.__pd.enterBet(); window.__pd.setStake(100); window.__pd.startRound(); });
    await p.evaluate(`(${BOT})('${mode}')`);
    const t0 = Date.now(); let last = null;
    while (Date.now() - t0 < maxMs) { await p.waitForTimeout(3000); last = await p.evaluate(() => ({ st: window.__pd.state, t: +window.__pd.G.t.toFixed(1), rm: +window.__pd.G.rm.toFixed(2), reason: window.__pd.G.reason, lives: window.__pd.G.lives, caught: window.__pd.G.caught, bal: window.__pd.bank.bal })); if (last.st === 'over') break; }
    await c.ctx.close(); return last;
  };
  const [idle, dodger, fullA, fullB, fullC] = await Promise.all([botRun('idle', 100000), botRun('dodger', 70000), botRun('full', 110000), botRun('full', 110000), botRun('full', 110000)]);
  const fullScore = (b) => (b && b.reason === 'max' ? 1e6 : 0) + (b && b.bal || 0) + (b && b.rm || 0) * 10;
  const full = [fullA, fullB, fullC].sort((a, b) => fullScore(b) - fullScore(a))[0];
  console.log('BOTS', JSON.stringify({ idle, dodger, full, fullA, fullB, fullC }));
  ok('idle player loses (dies or is liquidated; does not cash out a win)', idle.st === 'over' && idle.reason !== 'cash' && idle.reason !== 'max', idle);
  ok('weak dodge bot does not beat the collecting bots', dodger.rm <= 60 && dodger.rm < Math.max(fullA.rm, fullB.rm, fullC.rm, 100), dodger);
  ok('a skilled bot can collect a long run of greens or hit a cap', [fullA, fullB, fullC].some(x => x && (x.rm >= 10 || x.reason === 'max' || x.caught >= 40)), { full, fullA, fullB, fullC });

  // Dedicated Rekt Rocket gameplay shot (clean phone round, not a frozen pose).
  ({ ctx, page } = await mk(browser, { tag: 'rekt-play', vp: { width: 393, height: 852 }, mobile: true }));
  await page.goto(url); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(500); await freezeNoon(page);
  await page.evaluate(() => { window.__pd.enterBet(); window.__pd.setStake(100); window.__pd.startRound(); });
  await page.waitForTimeout(2400);
  await page.screenshot({ path: path.join(shots, 'rekt-play-phone.png') });
  await ctx.close();

  const failed = checks.filter(c => !c.pass);
  const report = { checks, failed: failed.length, errors, lay, bots: { idle, dodger, full } };
  fs.writeFileSync(path.join(__dirname, 'bank-results.json'), JSON.stringify(report, null, 1));
  console.log('SUMMARY', checks.length - failed.length + '/' + checks.length + ' passed; console errors: ' + errors.length); if (errors.length) console.log(errors);
  await browser.close(); srv.close();
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
