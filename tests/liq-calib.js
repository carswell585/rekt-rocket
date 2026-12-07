// Fast headless calibration of liquidation-candle balance. Run: node liq-calib.js
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const f = path.join(root, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (!e && process.env.LEV_UNIT && u === '/config.js') d = Buffer.from(String(d).replace('LEV_UNIT: 1', 'LEV_UNIT: ' + process.env.LEV_UNIT)); if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); });

const AI = require('./liq-ai');
 

(async () => {
  await new Promise(r => srv.listen(0, r));
  const url = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const ctx0 = await browser.newContext(); await ctx0.addInitScript(() => { window.__NO_FEED = true; });
  const page = await ctx0.newPage();
  page.on('pageerror', e => console.log('PE', e.message));
  await page.goto(url);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForTimeout(500);
  await page.evaluate(() => { const n = Date.now(), s = Math.floor(n / 86400000) * 86400000; window.__pd.setClock(s + 12 * 3600 * 1000 - n); });
  const nArg = parseInt(process.argv[2] || '200', 10);
  const TUNE = process.argv[3] ? JSON.parse(process.argv[3]) : null;
  const res = await page.evaluate(async ({ AI, nArg, TUNE }) => {
    eval(AI);
    const pd = window.__pd; const CASH_ARGS = TUNE; if (TUNE && (TUNE.LIQ_P0 != null || TUNE.RED_EASE != null)) pd.tune(TUNE);
    const run = (mode, n, cfg) => {
      cfg = cfg || {};
      const out = [];
      for (let i = 0; i < n; i++) {
        pd.bank.bal = 20000; pd.bankSave();
        const cashAt = cfg.cash ? cfg.cash() : 0;
        const ai = { reactMs: mode === 'typical' ? 0.25 : 0.04, act: makeAct(mode === 'capWait' ? 'skilled' : mode, cashAt, !!cfg.aware) };
        const r = pd.simRound(ai, { stake: 100, dt: 1 / 30, fastLiq: true, vol: cfg.vol });
        out.push(r);
      }
      const loss = out.filter(r => r.payout < r.stake).length;
      const win = out.filter(r => r.payout > r.stake).length;
      const even = out.filter(r => r.payout === r.stake).length;
      const liq = out.filter(r => r.liq).length;
      const ret = out.reduce((a, r) => a + r.payout / r.stake, 0) / out.length;
      const reasons = {}, picks = {};
      out.forEach(r => { reasons[r.reason] = (reasons[r.reason] || 0) + 1; picks[r.pickRes] = (picks[r.pickRes] || 0) + 1; });
      const finals = out.map(r => r.final).sort((a, b) => a - b);
      return {
        n, loss: +(loss / n).toFixed(3), win: +(win / n).toFixed(3), even: +(even / n).toFixed(3), liq: +(liq / n).toFixed(3), avgReturn: +ret.toFixed(3),
        reasons, picks, medFinal: +finals[Math.floor(n / 2)].toFixed(2), meanFinal: +(out.reduce((a, r) => a + r.final, 0) / n).toFixed(2),
        meanT: +(out.reduce((a, r) => a + r.t, 0) / n).toFixed(1), calms: +(out.reduce((a, r) => a + (r.calms || 0), 0) / n).toFixed(2), hitCap: +(out.filter(r => r.hitCap).length / n).toFixed(3)
      };
    };
    const CASH_T = (TUNE && TUNE.cashT) || [15 * pd.GREEN_UNIT, 40 * pd.GREEN_UNIT], CASH_S = (TUNE && TUNE.cashS) || [20 * pd.GREEN_UNIT, 80 * pd.GREEN_UNIT]; if (TUNE) { delete TUNE.cashT; delete TUNE.cashS; }
    const typN = nArg, idN = Math.max(80, Math.floor(nArg * 0.4)), skN = Math.max(80, Math.floor(nArg * 0.5));
    const tc = () => CASH_T[0] + Math.random() * (CASH_T[1] - CASH_T[0]), sc = () => CASH_S[0] + Math.random() * (CASH_S[1] - CASH_S[0]);
    return {
      typicalNaive: run('typical', typN, { cash: tc }),
      typicalAware: run('typical', Math.floor(typN * 0.6), { cash: tc, aware: true }),
      skilledNaive: run('skilled', skN),
      skilledAware: run('skilled', skN, { cash: sc, aware: true }),
      capWait: run('capWait', skN, { cash: () => 'cap', aware: true }),
      idle: run('idle', idN),
      tune: TUNE, LEV_UNIT: pd.LEV_UNIT, GREEN_UNIT: pd.GREEN_UNIT
    };
  }, { AI, nArg, TUNE });
  const fs2 = require('fs'); fs2.writeFileSync(__dirname + '/pick-calib-results.json', JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res, null, 2));
  await browser.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
