// Measures the real update rate of the free, key-less Coinbase Exchange feeds for BTC/ETH/SOL.
// Run: node feed-rate.js [seconds]   (Node 22+ has a global WebSocket)
const SECS = parseInt(process.argv[2] || '30', 10);
const IDS = ['BTC-USD', 'ETH-USD', 'SOL-USD'];
const out = { seconds: SECS, ws: {}, wsHeartbeat: {}, rest: {}, wsConnectMs: null };
const t0 = Date.now();
const stat = (o, id, t) => { const s = o[id] = o[id] || { n: 0, t: [] }; s.n++; s.t.push(t); };
const summarize = (o) => Object.fromEntries(Object.entries(o).map(([id, s]) => {
  const gaps = s.t.slice(1).map((t, i) => t - s.t[i]).sort((a, b) => a - b);
  const secs = new Set(s.t.map(t => Math.floor((t - t0) / 1000)));
  const span = Math.max(1, (s.t[s.t.length - 1] - s.t[0]) / 1000);
  return [id, { updates: s.n, perSec: +(s.n / span).toFixed(2), maxGapMs: gaps.length ? gaps[gaps.length - 1] : null, medGapMs: gaps.length ? gaps[Math.floor(gaps.length / 2)] : null, p95GapMs: gaps.length ? gaps[Math.floor(gaps.length * 0.95)] : null, secondsWithAnUpdate: secs.size + '/' + SECS }];
}));
(async () => {
  const wsDone = new Promise((res) => {
    const ws = new WebSocket('wss://ws-feed.exchange.coinbase.com');
    ws.onopen = () => { out.wsConnectMs = Date.now() - t0; ws.send(JSON.stringify({ type: 'subscribe', product_ids: IDS, channels: ['ticker', 'heartbeat'] })); };
    ws.onmessage = (ev) => { const m = JSON.parse(ev.data); const t = Date.now(); if (m.type === 'ticker') stat(out.ws, m.product_id, t); else if (m.type === 'heartbeat') stat(out.wsHeartbeat, m.product_id, t); };
    ws.onerror = (e) => { out.wsError = String(e.message || e.type); };
    setTimeout(() => { try { ws.close(); } catch (e) {} res(); }, SECS * 1000);
  });
  const restDone = (async () => {
    // 1 request / second / coin pattern (3 req/s total, well under Coinbase's 10 req/s public limit)
    const end = Date.now() + SECS * 1000; let errs = 0, lim = 0;
    while (Date.now() < end) {
      const tick = Date.now();
      await Promise.all(IDS.map(async id => { try { const r = await fetch('https://api.exchange.coinbase.com/products/' + id + '/ticker'); if (r.status === 429) lim++; const j = await r.json(); if (+j.price > 0) stat(out.rest, id, Date.now()); else errs++; } catch (e) { errs++; } }));
      await new Promise(r => setTimeout(r, Math.max(0, 1000 - (Date.now() - tick))));
    }
    out.restErrors = errs; out.rest429 = lim;
  })();
  await Promise.all([wsDone, restDone]);
  const res = { seconds: SECS, wsConnectMs: out.wsConnectMs, wsError: out.wsError, wsTicker: summarize(out.ws), wsHeartbeat: summarize(out.wsHeartbeat), restTicker1s: summarize(out.rest), restErrors: out.restErrors, rest429: out.rest429 };
  console.log(JSON.stringify(res, null, 2));
  require('fs').writeFileSync(__dirname + '/feed-rate-results.json', JSON.stringify(res, null, 1));
  process.exit(0);
})();
