const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..'), shots = path.join(root, 'screenshots-review');
fs.mkdirSync(shots, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { let f = path.join(root, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); });
const BOT = () => {
  const B = window.__botState = { hits: 0 };
  setInterval(() => {
    const pd = window.__pd, G = pd.G; if (pd.state !== 'play') return;
    let bestX = G.px, bestS = -1e9;
    for (let x = 20; x <= 340; x += 4) {
      let s = -Math.abs(x - G.px) * 0.015;
      for (const c of G.cands) {
        const dy = pd.PY - c.y; if (dy < -50 || dy > 330) continue;
        const dx = Math.abs(c.x - x), wd = c.w / 2 + 15 * 0.78 + 7;
        const green = c.type === 'g' || c.type === 'whale' || c.type === 'dia';
        if (!green) { if (dx < wd) s -= 400 * (1.2 - dy / 330); else if (dx < wd + 20) s -= 3; }
        else if (dx < 14) s += 6 * (1 - dy / 400);
      }
      if (s > bestS) { bestS = s; bestX = x; }
    }
    G.target = bestX;
  }, 8);
};

const scenarios = [
  { name: 'phone-standalone', vp: { width: 393, height: 852 }, mobile: true, q: '', sdk: 'none', shots: true },
  { name: 'phone-in-dashboard-stubsdk', vp: { width: 393, height: 852 }, mobile: true, q: '?inDashboard=true&gameId=test-game-id', sdk: 'stub', shots: true },
  { name: 'desktop-standalone', vp: { width: 1280, height: 800 }, mobile: false, q: '', sdk: 'none', shots: true },
  { name: 'sdk-fails-to-load', vp: { width: 393, height: 852 }, mobile: true, q: '?gameId=test-game-id', sdk: 'blocked', shots: false },
];
(async () => {
  await new Promise(r => srv.listen(0, r)); const port = srv.address().port, url = 'http://127.0.0.1:' + port + '/';
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const results = {};
  for (const sc of scenarios) {
    const ctx = await browser.newContext({ viewport: sc.vp, deviceScaleFactor: sc.mobile ? 2 : 1, hasTouch: sc.mobile, isMobile: sc.mobile });
    const page = await ctx.newPage(); const errors = [];
    page.on('console', m => { if (['error', 'warning'].includes(m.type())) errors.push(m.type() + ': ' + m.text()); });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    if (sc.sdk === 'stub') await page.route('https://sdk.play.fun/**', r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(__dirname, 'sdk-stub.js'), 'utf8') }));
    if (sc.sdk === 'blocked') await page.route('https://sdk.play.fun/**', r => r.abort());
    await page.goto(url + sc.q); await page.waitForTimeout(900);
    const box = await page.evaluate(() => { const r = document.getElementById('c').getBoundingClientRect(); const t = document.getElementById('topSpacer').getBoundingClientRect(); return { canvas: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], spacerH: Math.round(t.height), vh: innerHeight, docOverflow: document.documentElement.scrollHeight > innerHeight }; });
    if (sc.shots) await page.screenshot({ path: path.join(shots, sc.name + '-1-title.png') });
    if (sc.mobile) await page.tap('#c'); else await page.click('#c');
    await page.waitForTimeout(200); await page.evaluate(`(${BOT})()`);
    await page.waitForTimeout(7000);
    if (sc.shots) await page.screenshot({ path: path.join(shots, sc.name + '-2-play.png') });
    const st1 = await page.evaluate(() => ({ state: window.__pd.state, score: window.__pd.G.score, t: window.__pd.G.t }));
    let extra = {};
    if (sc.name === 'phone-standalone') {
      await page.evaluate(() => window.__pd.skip(40)); let got = false;
      for (let i = 0; i < 50 && !got; i++) { const g = await page.evaluate(() => ({ w: window.__pd.G.rugWarn, b: window.__pd.G.bull })); if (g.w > 0.3 || g.b > 2) { await page.screenshot({ path: path.join(shots, 'phone-standalone-3-rug-or-bull.png') }); got = true; extra.shot3 = g; } else await page.waitForTimeout(400); }
      if (!got) await page.screenshot({ path: path.join(shots, 'phone-standalone-3-rug-or-bull.png') });
    }
    await page.evaluate(() => window.__pd.skip(300));
    for (let i = 0; i < 80; i++) { const s = await page.evaluate(() => window.__pd.state); if (s === 'over') break; await page.waitForTimeout(400); }
    await page.waitForTimeout(1500);
    if (sc.shots && sc.name === 'phone-standalone') await page.screenshot({ path: path.join(shots, 'phone-standalone-4-gameover.png') });
    if (sc.sdk === 'stub') await page.waitForTimeout(6500);
    const fin = await page.evaluate(() => ({ state: window.__pd.state, score: window.__pd.G.score, calls: (window.__sdkCalls || []).filter(c => ['init', 'addPoints', 'endGame'].includes(c[0])) }));
    results[sc.name] = { box, st1, fin, extra, errors };
    await ctx.close();
  }
  fs.writeFileSync(path.join(__dirname, 'last-results.json'), JSON.stringify(results, null, 1)); console.log('done'); await browser.close(); srv.close();
})();
