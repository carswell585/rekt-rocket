// Screenshots for the REKT FUEL + shared live board build. Run: node board-shots.js  → ../screenshots-review/fuel-*.png
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..'), shots = path.join(root, 'screenshots-review'); fs.mkdirSync(shots, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const f = path.join(root, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); });
const errors = [];
async function client(browser, tag) {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => { window.__NO_FEED = true; });
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|ERR_BLOCKED|Failed to load resource/.test(m.text())) errors.push(tag + ': ' + m.text()); });
  page.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message));
  return { ctx, page };
}
const prime = (page, p0 = 46012.5) => page.evaluate((p0) => { const pd = window.__pd; pd.feedMock([{ p: p0, at: 0 }]); pd.feedApplyPrice(p0, Date.now()); }, p0);
(async () => {
  await new Promise(r => srv.listen(0, r)); const url = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const { ctx, page } = await client(browser, 'A'); await page.goto(url); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(500);
  await prime(page);
  // wait for the active part of the UTC minute so the board is busy
  const sec = await page.evaluate(() => Math.floor(window.__pd.worldNow()) % 60); if (sec > 38 || sec < 8) await page.waitForTimeout(((68 - sec) % 60) * 1000);
  await page.evaluate(() => { const pd = window.__pd; pd.enterCoin(); }); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, 'fuel-1-coin-pick.png') });
  await page.evaluate(() => { const pd = window.__pd; pd.confirmCoin(); }); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, 'fuel-2-call-pick.png') });
  await page.evaluate(() => { const pd = window.__pd; pd.setPick('long'); pd.setStake(250); }); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, 'fuel-3-wager.png') });
  await page.evaluate(() => { const pd = window.__pd; pd.startRound(); });
  await page.waitForTimeout(6000);
  await page.evaluate(() => { const pd = window.__pd, G = pd.G; G.invuln = 1e9; G.lives = 3; G.rm = 12.3; G.peakM = 12.3; pd.feedApplyPrice(G.open.p * 1.0006, Date.now() + 5); });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(shots, 'fuel-4-hud-live-board.png') });
  await page.evaluate(() => window.__pd.cashPress()); await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(shots, 'fuel-5-pack.png') });
  await page.evaluate(() => { window.__pd.packSkip && window.__pd.packSkip(); }); await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(shots, 'fuel-6-score-card-result.png') });
  await ctx.close();
  // two clients on the same board (the second joins ~3 s later); screenshots taken at the same instant
  const A = await client(browser, 'P1'), B = await client(browser, 'P2');
  for (const c of [A, B]) { await c.page.goto(url); await c.page.evaluate(() => localStorage.clear()); await c.page.reload(); await c.page.waitForTimeout(400); await prime(c.page); }
  const s2 = await A.page.evaluate(() => Math.floor(window.__pd.worldNow()) % 60); if (s2 > 33 || s2 < 6) await A.page.waitForTimeout(((66 - s2) % 60) * 1000);
  const go = (p, px) => p.evaluate((px) => { const pd = window.__pd; pd.enterBet(); pd.setStake(100); pd.setPick('long'); pd.startRound(); const G = pd.G; G.invuln = 1e9; G.lives = 3; G.px = G.target = px; }, px);
  await go(A.page, 90); await A.page.waitForTimeout(3000); await go(B.page, 270); await B.page.waitForTimeout(9000);
  const info = await Promise.all([A.page, B.page].map(p => p.evaluate(() => ({ wt: window.__pd.wtNow(), n: window.__pd.G.cands.length }))));
  await Promise.all([A.page.screenshot({ path: path.join(shots, 'fuel-7a-client-A.png') }), B.page.screenshot({ path: path.join(shots, 'fuel-7b-client-B.png') })]);
  console.log('clients', JSON.stringify(info));
  await A.ctx.close(); await B.ctx.close(); await browser.close(); srv.close();
  console.log('errors', errors.length, errors.slice(0, 3));
})().catch(e => { console.error(e); process.exit(1); });
