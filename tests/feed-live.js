// Measures the REAL price-update rate the game sees per coin (browser → Coinbase, no key, no mocks).
// Run: node feed-live.js [secondsPerCoin]   — needs outbound network; prints + saves feed-live-results.json
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const f = path.join(root, u === '/' ? 'index.html' : u); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': u.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); } }); });
(async () => {
  const SECS = parseInt(process.argv[2] || '20', 10);
  await new Promise(r => srv.listen(0, r)); const url = 'http://127.0.0.1:' + srv.address().port + '/';
  const b = await chromium.launch(); const out = { secondsPerCoin: SECS, coins: {} };
  for (const coin of ['BTC', 'ETH', 'SOL']) {
    const ctx = await b.newContext({ viewport: { width: 393, height: 852 } });
    await ctx.addInitScript((c) => { try { localStorage.setItem('pumpdodge_coin_v1', c); } catch (e) {} }, coin);
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto(url); await page.waitForTimeout(4000);          // warm-up: socket connect + first ticks
    await page.evaluate(() => { window.__ages = []; window.__t0 = Date.now(); setInterval(() => { const f = window.__pd.FEED; window.__ages.push(f.lastTick ? Date.now() - f.lastTick : 99999); }, 100); window.__pd.FEED.stat = {}; window.__rq = { n: 0 }; });
    await page.waitForTimeout(SECS * 1000);
    const r = await page.evaluate((SECS) => { const pd = window.__pd, now = Date.now(), a = (pd.FEED.stat[pd.FEED.coin] || []).filter(t => t >= window.__t0), secs = new Set(a.map(t => Math.floor(t / 1000))), ages = window.__ages.slice().sort((x, y) => x - y);
      return { coin: pd.FEED.coin, updates: a.length, perSec: +(a.length / SECS).toFixed(2), secondsWithUpdate: secs.size + '/' + SECS, maxTickAgeMs: ages[ages.length - 1], p95TickAgeMs: ages[Math.floor(ages.length * 0.95)], live: pd.FEED.live, offline: pd.FEED.offline, lastSrc: pd.qof().src, ws: !!pd.FEED.ws }; }, SECS);
    r.errors = errs; out.coins[coin] = r; console.log(coin, JSON.stringify(r));
    await ctx.close();
  }
  fs.writeFileSync(path.join(__dirname, 'feed-live-results.json'), JSON.stringify(out, null, 1));
  await b.close(); srv.close();
})();
