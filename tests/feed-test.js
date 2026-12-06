const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const shots = path.join(root, 'screenshots-review');
fs.mkdirSync(shots, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => {
  const u = q.url.split('?')[0];
  const f = path.join(root, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => {
    if (e) { r.writeHead(404); r.end(); }
    else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); }
  });
});
function rising(pct, base = 100, span = 45000) {
  const now = Date.now(), n = 20, out = [];
  for (let i = 0; i <= n; i++) out.push({ t: now - span + (span * i) / n, p: base * (1 + (pct / 100) * (i / n)) });
  return out;
}
(async () => {
  await new Promise(r => srv.listen(0, r));
  const url = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const report = { errors: [], mapping: {}, live: {}, layout: {}, picker: {} };

  // ── 1. Phone title: live feed, picker, mapping, offline, screenshots ──
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error') report.errors.push('console: ' + m.text()); });
  page.on('pageerror', e => report.errors.push('pageerror: ' + e.message));
  await page.goto(url);
  await page.evaluate(() => localStorage.removeItem('pumpdodge_coin_v1'));
  await page.reload();
  await page.waitForTimeout(400);
  const marker = await page.evaluate(() => window.__pd.LIVE_MARKER);
  if (marker !== 'LIVE-TICKER-CB-v1') report.errors.push('missing marker ' + marker);

  // wait for a live (or REST) price
  let liveOk = false;
  for (let i = 0; i < 20; i++) {
    const f = await page.evaluate(() => ({ price: window.__pd.FEED.price, live: window.__pd.FEED.live, offline: window.__pd.FEED.offline, coin: window.__pd.FEED.coin, src: window.__pd.FEED.ws ? 'ws' : (window.__pd.FEED.pollTimer ? 'poll' : 'none') }));
    report.live = f;
    if (f.price > 0 && f.live) { liveOk = true; break; }
    await page.waitForTimeout(500);
  }
  report.live.connected = liveOk;
  const box = await page.evaluate(() => {
    const r = document.getElementById('c').getBoundingClientRect();
    const t = document.getElementById('topSpacer').getBoundingClientRect();
    return { canvas: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], spacerH: Math.round(t.height), vh: innerHeight, overflow: document.documentElement.scrollHeight > innerHeight, state: window.__pd.state };
  });
  report.layout.phoneTitle = box;
  if (liveOk) await page.screenshot({ path: path.join(shots, 'live-phone-title-btc.png') });
  else {
    await page.evaluate(() => window.__pd.feedMock([{ p: 46250, at: -45000 }, { p: 46320, at: 0 }]));
    await page.waitForTimeout(100);
    await page.screenshot({ path: path.join(shots, 'live-phone-title-btc.png') });
  }

  // coin picker lives on the coin-select screen (every round)
  await page.evaluate(() => window.__pd.enterCoin());
  await page.waitForTimeout(200);
  const clickChip = async (id) => {
    const info = await page.evaluate((id) => {
      const b = window.__pd.CL.rows.find(c => c.id === id);
      const r = document.getElementById('c').getBoundingClientRect();
      return { x: r.left + (b.x + b.w / 2) / 360 * r.width, y: r.top + (b.y + b.h / 2) / 640 * r.height };
    }, id);
    await page.mouse.click(info.x, info.y);
  };
  await clickChip('ETH');
  await page.waitForTimeout(200);
  report.picker.afterEth = await page.evaluate(() => ({ coin: window.__pd.FEED.coin, state: window.__pd.state, stored: localStorage.getItem('pumpdodge_coin_v1') }));
  await page.screenshot({ path: path.join(shots, 'live-phone-title-eth.png') });
  await page.reload();
  await page.waitForTimeout(400);
  report.picker.afterReload = await page.evaluate(() => ({ coin: window.__pd.FEED.coin, stored: localStorage.getItem('pumpdodge_coin_v1') }));

  // mapping with mocked series (BTC scale 0.22). Snap smoothed to rawPct.
  const mapOne = async (pct, label) => {
    // switch to BTC in mock mode after injecting — setCoin before mock so samples aren't wiped after
    return page.evaluate(({ pct, label }) => {
      const now = Date.now(), span = 45000, n = 20, series = [];
      const base = 100;
      for (let i = 0; i <= n; i++) series.push({ t: now - span + (span * i) / n, p: base * (1 + (pct / 100) * (i / n)) });
      window.__pd.feedMock(series);
      return { label, pct, pRed: +window.__pd.pRed().toFixed(4), raw: +window.__pd.FEED.rawPct.toFixed(4), smoothed: +window.__pd.FEED.smoothed.toFixed(4), has: window.__pd.FEED.hasMomentum, live: window.__pd.FEED.live, scale: 0.22 };
    }, { pct, label });
  };
  // If still ETH, setCoin('BTC') will reset and try network unless we mock first... setCoin on non-mock reconnects.
  // Order: feedMock (sets mock) then we need to set coin without clearing. setCoin clears samples.
  // So: change to BTC first while still live, THEN mock.
  await page.evaluate(() => { if (window.__pd.FEED.coin !== 'BTC') window.__pd.setCoin('BTC'); });
  await page.waitForTimeout(50);
  // Re-enter mock after setCoin: wrap a helper that mocks without needing setCoin
  report.mapping.upFull = await mapOne(0.22, 'upFull');      // +scale → pRed 0.25
  report.mapping.upHalf = await mapOne(0.11, 'upHalf');      // → ~0.375
  report.mapping.flat = await mapOne(0, 'flat');             // → 0.50
  report.mapping.downHalf = await mapOne(-0.11, 'downHalf'); // → ~0.625
  report.mapping.downFull = await mapOne(-0.22, 'downFull'); // → 0.75
  report.mapping.upHuge = await mapOne(5, 'upHuge');         // clamp 0.25
  report.mapping.downHuge = await mapOne(-5, 'downHuge');    // clamp 0.75

  report.mapping.offline = await page.evaluate(() => {
    window.__pd.feedGoOffline();
    return { pRed: +window.__pd.pRed().toFixed(4), base: +window.__pd.baseRed().toFixed(4), offline: window.__pd.FEED.offline, live: window.__pd.FEED.live, state: window.__pd.state };
  });
  await page.screenshot({ path: path.join(shots, 'live-phone-title-offline.png') });

  // start a run under a falling market (more red) and screenshot gameplay with ticker
  await page.evaluate(() => {
    const now = Date.now(), span = 45000, n = 20, series = [], base = 100;
    for (let i = 0; i <= n; i++) series.push({ t: now - span + (span * i) / n, p: base * (1 - 0.22 * (i / n) / 100 * 100 / 0.22 * 0.22) });
    // simpler: -0.22%
  });
  await page.evaluate(() => {
    const now = Date.now(), span = 45000, n = 20, series = [];
    for (let i = 0; i <= n; i++) series.push({ t: now - span + (span * i) / n, p: 100 * (1 - 0.0022 * (i / n)) });
    window.__pd.feedMock(series);
  });
  await page.click('#c'); // this might click a chip if we aren't careful — TAP is lower. click canvas center is the start button area? Canvas click uses the event position. page.click('#c') clicks center of canvas, which is mid - coin chips are at y=368/640, center is 320/640. TAP is at 470. Center might be around the chips or just above TAP.
  // Safer: start via API
  const st = await page.evaluate(() => window.__pd.state);
  if (st === 'title') await page.evaluate(() => window.__pd.startRun());
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(shots, 'live-phone-play-dump.png') });
  report.play = await page.evaluate(() => ({ state: window.__pd.state, score: window.__pd.G.score, pRed: +window.__pd.pRed().toFixed(3), t: +window.__pd.G.t.toFixed(2) }));

  // pump screenshot
  await page.evaluate(() => {
    const now = Date.now(), span = 45000, n = 20, series = [];
    for (let i = 0; i <= n; i++) series.push({ t: now - span + (span * i) / n, p: 100 * (1 + 0.0022 * (i / n)) });
    window.__pd.feedMock(series);
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(shots, 'live-phone-play-pump.png') });

  await ctx.close();

  // ── 2. Desktop 1280x800 ──
  const dtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const desk = await dtx.newPage();
  desk.on('console', m => { if (m.type() === 'error') report.errors.push('desk console: ' + m.text()); });
  desk.on('pageerror', e => report.errors.push('desk pageerror: ' + e.message));
  await desk.goto(url);
  await desk.waitForTimeout(1500);
  report.layout.desktop = await desk.evaluate(() => {
    const r = document.getElementById('c').getBoundingClientRect();
    return { canvas: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], vh: innerHeight, overflow: document.documentElement.scrollHeight > innerHeight, coin: window.__pd.FEED.coin, price: window.__pd.FEED.price };
  });
  await desk.evaluate(() => {
    if (!(window.__pd.FEED.price > 0)) window.__pd.feedMock([{ p: 46250, at: -45000 }, { p: 46320, at: 0 }]);
  });
  await desk.waitForTimeout(100);
  await desk.screenshot({ path: path.join(shots, 'live-desktop-title.png') });
  await desk.evaluate(() => window.__pd.startRun());
  await desk.waitForTimeout(1500);
  await desk.screenshot({ path: path.join(shots, 'live-desktop-play.png') });
  await dtx.close();

  // ── 3. Game still works if feed is blocked ──
  const btx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 });
  const bp = await btx.newPage();
  bp.on('console', m => { if (m.type() === 'error') report.errors.push('blocked: ' + m.text()); });
  bp.on('pageerror', e => report.errors.push('blocked pageerror: ' + e.message));
  await bp.route('https://api.coinbase.com/**', r => r.abort());
  await bp.route('https://api.coingecko.com/**', r => r.abort());
  await bp.route('wss://ws-feed.exchange.coinbase.com/**', r => r.abort());
  await bp.goto(url);
  await bp.waitForTimeout(800);
  const blocked = await bp.evaluate(() => {
    window.__pd.startRun();
    return { state: window.__pd.state, offline: window.__pd.FEED.offline || !window.__pd.FEED.live, pRed: +window.__pd.pRed().toFixed(3) };
  });
  await bp.waitForTimeout(1200);
  blocked.after = await bp.evaluate(() => ({ state: window.__pd.state, score: window.__pd.G.score, t: window.__pd.G.t }));
  report.blocked = blocked;
  await bp.screenshot({ path: path.join(shots, 'live-phone-feed-blocked.png') });
  await btx.close();

  fs.writeFileSync(path.join(__dirname, 'feed-results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
