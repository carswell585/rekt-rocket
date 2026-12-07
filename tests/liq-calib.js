// Fast headless calibration of liquidation-candle balance. Run: node liq-calib.js
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const f = path.join(root, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); });

const AI = require('./liq-ai');
 

(async () => {
  await new Promise(r => srv.listen(0, r));
  const url = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PE', e.message));
  await page.goto(url);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForTimeout(500);
  await page.evaluate(() => { const n = Date.now(), s = Math.floor(n / 86400000) * 86400000; window.__pd.setClock(s + 12 * 3600 * 1000 - n); });
  const nArg = parseInt(process.argv[2] || '200', 10);
  const res = await page.evaluate(async ({ AI, nArg }) => {
    eval(AI);
    const pd = window.__pd;
    const run = (mode, n, extra) => {
      const out = [];
      for (let i = 0; i < n; i++) {
        pd.bank.bal = 20000; pd.bankSave();
        const cashAt = mode === 'typical' ? (1.5 + Math.random() * 3.5) : 0;
        const ai = { reactMs: mode === 'typical' ? 0.25 : (mode === 'skilled' ? 0.04 : 0), act: makeAct(mode, cashAt) };
        const r = pd.simRound(ai, { stake: 100, dt: 1 / 30, fastLiq: true });
        out.push(r);
      }
      const loss = out.filter(r => r.payout < r.stake).length;
      const win = out.filter(r => r.payout > r.stake).length;
      const even = out.filter(r => r.payout === r.stake).length;
      const liq = out.filter(r => r.liq).length;
      const ret = out.reduce((a, r) => a + r.payout / r.stake, 0) / out.length;
      const reasons = {};
      out.forEach(r => { reasons[r.reason] = (reasons[r.reason] || 0) + 1; });
      const finals = out.map(r => r.final).sort((a, b) => a - b);
      return {
        n, loss: loss / n, win: win / n, even: even / n, liq: liq / n, avgReturn: +ret.toFixed(3),
        reasons, medFinal: finals[Math.floor(n / 2)], meanFinal: +(out.reduce((a, r) => a + r.final, 0) / n).toFixed(2),
        meanT: +(out.reduce((a, r) => a + r.t, 0) / n).toFixed(1)
      };
    };
    const typN = nArg, idN = Math.max(80, Math.floor(nArg * 0.4)), skN = Math.max(80, Math.floor(nArg * 0.4));
    return { typical: run('typical', typN), idle: run('idle', idN), skilled: run('skilled', skN), p0: pd.consts.LIQ_P0 };
  }, { AI, nArg });
  console.log(JSON.stringify(res, null, 2));
  await browser.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
