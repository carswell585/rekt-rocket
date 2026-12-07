// Shared live board tests (BOARD-LIVE-v1). Run: node board-test.js
// Part A: pure schedule checks in Node (no browser): two independent observers always agree.
// Part B: the real game in browsers: different frame rates / join times / separate pages see identical candles.
// Part C: two tabs (BroadcastChannel) playing a real-time round on the same coin see the same candles.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const checks = []; const errors = [];
const ok = (name, cond, detail) => { checks.push({ name, pass: !!cond, detail }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? '  ' + JSON.stringify(detail) : '')); };

/* ───────── Part A: pure ───────── */
global.window = global; require(path.join(root, 'board.js'));
const Bd = global.RektBoard;
const T0 = 1790000040;   // a minute boundary (…040 % 60 === 0)
ok('A0 marker', Bd.MARKER === 'BOARD-LIVE-v1' && T0 % 60 === 0);
const d1 = Bd.digest(Bd.range('BTC', T0, T0 + 180)), d2 = Bd.digest(Bd.range('BTC', T0, T0 + 180));
ok('A1 two independent observers: identical spawn sequence (3 min, BTC)', d1 === d2 && d1.length > 4000, { len: d1.length });
for (const coin of ['BTC', 'ETH', 'SOL']) {   // frame-by-frame consumption with different dt == one-shot range
  const ref = Bd.range(coin, T0, T0 + 120);
  for (const dt of [1 / 144, 1 / 60, 1 / 30, 0.25, 0.9]) {
    const cur = new Bd.Cursor(coin), got = [];
    for (let t = T0; t < T0 + 120; t += dt) for (const it of cur.advance(t)) got.push(it);
    for (const it of cur.advance(T0 + 120 - 1e-6)) got.push(it);
    ok('A2 ' + coin + ' cursor dt=' + dt.toFixed(3) + ' == range', Bd.digest(got.filter(i => i.t < T0 + 120)) === Bd.digest(ref), { n: ref.length });
  }
}
{ // late join: a cursor created mid-minute returns exactly the items the early observer saw (replay) up to that moment
  const early = new Bd.Cursor('ETH'), seen = []; for (let t = T0; t <= T0 + 33.7; t += 1 / 60) for (const it of early.advance(t)) seen.push(it);
  const late = new Bd.Cursor('ETH'), first = late.advance(T0 + 33.7);
  const upTo = seen.filter(i => i.t <= T0 + 33.7);
  ok('A3 late joiner replays the minute: same items as the early observer', Bd.digest(first) === Bd.digest(upTo), { n: first.length });
  const lateY = first.filter(i => i.c).map(i => Bd.yAt(i.c, T0 + 33.7).toFixed(2)).join(), earlyY = upTo.filter(i => i.c).map(i => Bd.yAt(i.c, T0 + 33.7).toFixed(2)).join();
  ok('A3b in-flight candle positions at the same instant are identical', lateY === earlyY && lateY.length > 100);
}
{ // different coins / times differ
  const D = (c, t) => Bd.digest(Bd.range(c, t, t + 30));
  const sets = [D('BTC', T0 + 10), D('ETH', T0 + 10), D('SOL', T0 + 10), D('BTC', T0 + 70), D('BTC', T0 + 130), D('BTC', T0 + 3610)];
  ok('A4 different coins and different minutes give different boards', new Set(sets).size === sets.length);
  const same = (a, b) => a.split('|').filter(x => b.split('|').includes(x)).length;
  ok('A4b …and share (almost) no spawn', same(sets[0], sets[1]) < 3 && same(sets[0], sets[3]) < 3, { btcEth: same(sets[0], sets[1]), btcNext: same(sets[0], sets[3]) });
}
{ // safe zone is aligned to the UTC minute
  let bad = 0, late = 0, n = 0;
  for (let k = 0; k < 20; k++) for (const it of Bd.range('BTC', T0 + k * 60, T0 + k * 60 + 60)) { n++; const m = it.t - (T0 + k * 60); if (m < 5.5 - 1e-9) bad++; if (m > 52 + 4.5) late++; }
  ok('A5 nothing spawns in the first 5.5 s of any UTC minute', bad === 0 && n > 2000, { bad, n });
  ok('A5b spawns stop so the field drains before the next zone', late === 0, { late });
  ok('A5c phase(): calm flag follows the UTC minute', Bd.phase(T0 + 3).calm && !Bd.phase(T0 + 6).calm && Bd.phase(T0 + 55).pre && Bd.phase(T0 + 59).toZone <= 1.01);
}
{ // bias: quantized, shared, identical inside a second
  const series = (coin, s) => 46000 * (1 + 0.0008 * Math.sin(s / 23)), pa = (c, s) => series(c, s);
  let vals = new Set(), inconsistent = 0;
  for (let s = T0; s < T0 + 600; s++) { const b = Bd.biasFrom('BTC', s, pa); vals.add(b); const cur = new Bd.Cursor('BTC', pa); if (cur.bias(s + 0.4) !== b || cur.bias(s + 0.99) !== b) inconsistent++; }
  ok('A6 bias is quantized to −1…+1 in halves and constant inside a second', [...vals].every(v => [-1, -0.5, 0, 0.5, 1].includes(v)) && vals.size >= 3 && !inconsistent, { vals: [...vals] });
  ok('A6b no price data → bias 0 (same on every no-data client)', Bd.biasFrom('BTC', T0, () => null) === 0 && Bd.biasFrom('BTC', T0, null) === 0);
  const up = Bd.digest(Bd.range('BTC', T0 + 10, T0 + 50, { biasFn: () => 1 })), dn = Bd.digest(Bd.range('BTC', T0 + 10, T0 + 50, { biasFn: () => -1 }));
  const cnt = (d, k) => d.split('|').filter(x => x.includes(':' + k + ',')).length;
  ok('A6c bias moves the red share (up = fewer reds), schedule timing stays', cnt(up, 'r') < cnt(dn, 'r') && up.split('|').filter(x => x.startsWith('rugwarn')).join() === dn.split('|').filter(x => x.startsWith('rugwarn')).join(), { redsUp: cnt(up, 'r'), redsDown: cnt(dn, 'r') });
  const skA = JSON.stringify(Bd.skeleton('BTC', 29833334).slots.map(s => [s.kind, +s.t.toFixed(3)])), skB = JSON.stringify(Bd.skeleton('BTC', 29833334).slots.map(s => [s.kind, +s.t.toFixed(3)]));
  ok('A6d skeleton (timing) does not depend on any price', skA === skB);
}
{ // liquidation / rug sanity
  const items = []; for (let k = 0; k < 30; k++) items.push(...Bd.range('SOL', T0 + k * 60, T0 + k * 60 + 60));
  const w = items.filter(i => i.kind === 'liqwarn'), liq = items.filter(i => i.c && i.c.type === 'liq'), rug = items.filter(i => i.kind === 'rugwarn');
  ok('A7 every liquidation candle is telegraphed 0.70–1.00 s', w.length > 15 && w.length === liq.length && w.every(x => x.dur >= 0.7 - 1e-9 && x.dur <= 1.0 + 1e-9), { warns: w.length });
  ok('A7b rug pulls happen about twice a minute', rug.length / 30 > 1.2 && rug.length / 30 < 3.2, { perMin: rug.length / 30 });
}

/* ───────── browser parts ───────── */
const mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const f = path.join(root, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); });
async function page(ctx, tag) {
  const p = await ctx.newPage();
  p.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|ERR_BLOCKED|Failed to load resource/.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
  p.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message));
  return p;
}
const runBoard = (p, args) => p.evaluate(({ coin, wStart, joinAt, dt, until }) => {
  const pd = window.__pd, Bd = pd.Bd; pd.FEED.coin = coin;
  pd.enterBet(); pd.setStake(100); pd.startRound(); pd.setBoardLog(true);
  const G = pd.G; G.cands = []; G.spawnLog = []; G.noSync = true; G.w0 = wStart; G.t = 0; G.cur = pd.makeCursor(coin); G.joined = false;
  const wt0 = wStart + joinAt; G.w0 = wt0; G.t = 0; G.cur = pd.makeCursor(coin);   // join the live board at wStart+joinAt
  let t = 0; const snaps = {};
  while (wt0 + t < wStart + until) {
    t += dt; G.t = t; pd.boardAdvance();
    const wt = pd.wtNow();
    for (const k of [20, 33.7, 44.1]) if (!snaps[k] && wt >= wStart + k) snaps[k] = G.cands.map(c => [c.type, +c.x.toFixed(2), c.lev || 0, +Bd.yAt(c, wStart + k).toFixed(1)]).filter(a => a[3] > -60 && a[3] < 700).sort().join(';');
  }
  return { log: G.spawnLog.filter(e => e[0] >= wStart + 8), snaps, n: G.spawnLog.length };
}, args);
(async () => {
  await new Promise(r => srv.listen(0, r));
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await chromium.launch();
  // Part B
  const mkCtx = async () => { const c = await browser.newContext({ viewport: { width: 393, height: 852 } }); await c.addInitScript(() => { window.__NO_FEED = true; }); return c; };
  const cA = await mkCtx(), cB = await mkCtx(), cC = await mkCtx();
  const pA = await page(cA, 'A'), pB = await page(cB, 'B'), pC = await page(cC, 'C');
  for (const p of [pA, pB, pC]) { await p.goto(base); await p.waitForTimeout(300); }
  const W = T0 + 3600 * 5;   // an arbitrary shared minute
  ok('B0 page sees board.js + markers', await pA.evaluate(() => window.__pd.BOARD_MARKER === 'BOARD-LIVE-v1' && window.__pd.REKT_FUEL_MARKER === 'REKT-FUEL-v1' && window.RektBoard.MARKER === 'BOARD-LIVE-v1') && (await pA.evaluate(() => document.documentElement.outerHTML.includes('BOARD-LIVE-v1') && document.documentElement.outerHTML.includes('REKT-FUEL-v1'))));
  const a = await runBoard(pA, { coin: 'BTC', wStart: W, joinAt: 0, dt: 1 / 60, until: 58 });
  const b = await runBoard(pB, { coin: 'BTC', wStart: W, joinAt: 0, dt: 1 / 25, until: 58 });
  const c = await runBoard(pC, { coin: 'BTC', wStart: W, joinAt: 17.3, dt: 1 / 144, until: 58 });
  ok('B1 two separate pages, 60 fps vs 25 fps: identical spawn logs', JSON.stringify(a.log) === JSON.stringify(b.log) && a.log.length > 150, { n: a.log.length });
  const aFrom = a.log.filter(e => e[0] >= W + 17.3 + 4), cFrom = c.log.filter(e => e[0] >= W + 17.3 + 4);
  ok('B2 a player who joins 17.3 s later sees the same spawns from then on (144 fps)', JSON.stringify(aFrom) === JSON.stringify(cFrom) && aFrom.length > 80, { n: aFrom.length });
  ok('B3 in-flight candles at +20 s / +33.7 s / +44.1 s are identical for early and late joiners', ['20', '33.7', '44.1'].every(k => a.snaps[k] && a.snaps[k] === c.snaps[k] && a.snaps[k] === b.snaps[k]), { len20: (a.snaps['20'] || '').length });
  const e1 = await runBoard(pA, { coin: 'ETH', wStart: W, joinAt: 0, dt: 1 / 60, until: 58 }), s1 = await runBoard(pB, { coin: 'SOL', wStart: W, joinAt: 0, dt: 1 / 60, until: 58 }), n1 = await runBoard(pC, { coin: 'BTC', wStart: W + 60, joinAt: 0, dt: 1 / 60, until: 58 });
  ok('B4 other coin / other minute → different board', new Set([JSON.stringify(a.log), JSON.stringify(e1.log), JSON.stringify(s1.log), JSON.stringify(n1.log)]).size === 4);
  { // real-world check: the same board with a skewed device clock is shifted, not different
    const r = await pA.evaluate(() => { const pd = window.__pd; const a = pd.worldNow(); pd.setNetSkew(2500); const b = pd.worldNow(); pd.setNetSkew(0); return b - a; });
    ok('B5 device clock skew correction shifts world time (netSkew)', Math.abs(r - 2.5) < 0.05, r);
  }
  { // safe zone seen in the game: nothing live in the first seconds of a UTC minute, banner state
    const r = await pA.evaluate((W) => { const pd = window.__pd; pd.enterBet(); pd.setStake(100); pd.startRound(); const G = pd.G; G.noSync = true; G.w0 = W - 2; G.t = 0; G.cands = []; G.cur = pd.makeCursor('BTC'); pd.boardAdvance();
      const out = {}; for (let i = 0; i < 400; i++) { G.t += 1 / 60; pd.update(1 / 60); G.lives = 3; G.hurt = 0; if (i === 60) out.inZone = [G.calmPh, G.cands.length]; if (i === 380) out.after = [G.calmPh, G.cands.length]; } return out; }, W + 60);
    ok('B6 game: safe zone at the UTC minute (in zone: empty field; after 5.5 s: spawning)', r.inZone[0] === 'on' && r.inZone[1] === 0 && r.after[0] !== 'on' && r.after[1] > 0, r);
  }
  await cA.close(); await cB.close(); await cC.close();

  // Part C: two tabs in one browser, real-time round on the same coin; they talk over a BroadcastChannel
  const live = await browser.newContext({ viewport: { width: 393, height: 852 } }); await live.addInitScript(() => { window.__NO_FEED = true; });
  const t1 = await page(live, 'T1'), t2 = await page(live, 'T2');
  await t1.goto(base); await t2.goto(base); await t1.waitForTimeout(300);
  const sec = new Date().getUTCSeconds(); if (sec > 40 || sec < 2) await t1.waitForTimeout(((62 - sec) % 60) * 1000);   // start in the middle of the minute's active window
  const arm = (p, id) => p.evaluate((id) => {
    const pd = window.__pd, bc = new BroadcastChannel('rekt-board-test'); window.__bc = { id, own: [], other: [], mismatch: [], common: 0 };
    pd.feedMock && 0; pd.enterBet(); pd.setStake(100); pd.startRound(); pd.setBoardLog(true); pd.G.lives = 3;
    window.__w0 = pd.G.w0;
    bc.onmessage = (m) => { window.__bc.other.push(...m.data.log); };
    setInterval(() => { const G = pd.G; G.lives = 3; G.invuln = 9; const log = G.spawnLog || []; const fresh = log.slice(window.__bc.sent || 0); window.__bc.sent = log.length; if (fresh.length) bc.postMessage({ log: fresh }); }, 250);
  }, id);
  await arm(t1, 1); await t1.waitForTimeout(3000); await arm(t2, 2);   // the second tab joins 3 s later
  await t1.waitForTimeout(10000);
  const r1 = await t1.evaluate(() => ({ w0: window.__w0, own: window.__pd.G.spawnLog, other: window.__bc.other, st: window.__pd.state }));
  const r2 = await t2.evaluate(() => ({ w0: window.__w0, own: window.__pd.G.spawnLog, other: window.__bc.other, st: window.__pd.state }));
  const key = e => JSON.stringify(e);
  const cutoff = Math.max(r1.w0, r2.w0) + 0.6;
  const own1 = new Set(r1.own.filter(e => e[0] >= cutoff).map(key)), seen2 = new Set(r1.other.filter(e => e[0] >= cutoff).map(key));
  const bothSeen = [...own1].filter(k => seen2.has(k)).length, onlyOne = [...own1].filter(k => !seen2.has(k)).length, onlyTwo = [...seen2].filter(k => !own1.has(k)).length;
  ok('C1 two live tabs (BroadcastChannel): same candles at the same time', bothSeen > 15 && onlyOne <= 1 && onlyTwo <= 1, { common: bothSeen, onlyOne, onlyTwo, join1: r1.w0 % 60, join2: r2.w0 % 60 });
  await live.close();
  await browser.close(); srv.close();
  ok('Z console errors: 0', errors.length === 0, errors.slice(0, 5));
  const failed = checks.filter(c => !c.pass);
  fs.writeFileSync(path.join(__dirname, 'board-results.json'), JSON.stringify({ at: new Date().toISOString(), pass: checks.length - failed.length, fail: failed.length, checks }, null, 1));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' passed');
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
