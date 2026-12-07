/* REKT ROCKET — a tiny, original arcade game. No assets, no build step.
   Everything (art, sound) is generated in code. */
(() => {
'use strict';
const CFG = window.REKTROCKET_CONFIG || window.PUMPDODGE_CONFIG || {};
const W = 360, H = 640;           // logical portrait resolution
const COLS = 6, CW = W / COLS;
const PY = 548, PR = 17;          // player y and hitbox radius (rocket is ~20% bigger than the old 15px coin; hitbox is the body, not the flame)
const GREEN = '#19f0a0', RED = '#ff3b5c', GOLD = '#ffd24a', CYAN = '#5be7ff';
const TIME_LIMIT = 180;   // seconds: "market close" — hard cap so every session is 1–3 minutes
// localStorage keys keep the original pumpdodge_* names so existing bankrolls, mute, pid, and coin picks still load.
const LS_BEST = 'pumpdodge_bestmult_v1';
// Wager rules (points only — no real money, nothing is bought or sold)
const START_BANK = 1000;          // daily bankroll per player, resets 00:00 UTC
const BANK_CAP = 500000;          // table limit on the daily balance
const M_START = 0, M_CAP = 100;   // LEVERAGE (internally still 'rm'): starts at 0x, absolute max 100x (3 lives); see lifeCap()
const CAP_AT = [0, 10, 50, 100];  // max leverage by remaining lives: 1→10x, 2→50x, 3→100x
// LEVERAGE starts at 0x. A normal green adds GREEN_UNIT (0.1x). Boost candles add a full +3 / +10 / +100, independent of that unit.
const LEV_UNIT = (() => { const k = +CFG.LEV_UNIT; return isFinite(k) && k > 0 && k <= 10 ? k : 1; })();   // kept at 1; not used for greens or boosts
const GREEN_UNIT = (() => { const k = +CFG.GREEN_UNIT; return isFinite(k) && k > 0 && k <= 1 ? k : 0.1; })();
const BOOST = { 3: +CFG.BOOST_3 > 0 ? +CFG.BOOST_3 : 3, 10: +CFG.BOOST_10 > 0 ? +CFG.BOOST_10 : 10, 100: +CFG.BOOST_100 > 0 ? +CFG.BOOST_100 : 100 };
const M_GREEN = GREEN_UNIT, M_GREEN_PCT = 0;              // +0.1x (× streak gain); 10 greens = 1x
const M_WHALE = 6 * GREEN_UNIT, M_WHALE_PCT = 0;          // whale = 6 greens = 0.6x
const M_RED_FLAT = 5 * GREEN_UNIT, M_RED_FRAC = 0.35;     // red hits take max(0.5x, 35% of current leverage)
const M_RUG = 7 * GREEN_UNIT, M_RUG_PCT = 0;
const M_CLOSE = 0.15 * GREEN_UNIT, M_BULLSTART = 6 * GREEN_UNIT, M_BULL_PCT = 0, M_DRAIN = 0.06 * GREEN_UNIT;
// Leveraged candles: reward = additive×gainF + current×pct (pct is not streak-scaled).
// 3x is a juicy bump, 10x a solid jump, 100x a huge leap — life caps still apply.
// Long / short call, settled as leveraged % of the wager (points only).
const PICK_MARKER = 'LEVERAGE-CALL-v1';
const CAP_HOLD_MARKER = 'CAP-HOLD-v1';
const CALM_EVERY = 60, CALM_DUR = 5.5, CALM_LIQ_LEAD = 1.4;   // SAFE ZONE every 60 s of play: ~5.5 s with no candles of any kind
const LEV_ADD = { 3: BOOST[3], 10: BOOST[10], 100: BOOST[100] };              // boost candles: full +3 / +10 / +100, not 3×GREEN_UNIT
const LEV_PCT = { 3: 0, 10: 0, 100: 0 };
const LEV_P3 = 0.12;          // per normal row, 3x green (easy)
const LEV_P10 = 0.028;        // per row after 12s, 10x green (uncommon, flanked)
const LEV_PTRAP = 0.07;       // per normal row, red trap (shifted by live momentum)
const LEV_TRAP_MIX = [3, 3, 3, 3, 3, 3, 3, 10, 10, 100];  // 70% 3x, 20% 10x, 10% 100x
const PATH_PAD = 20;          // extra px beyond 2×PR for a cage/10x lane to count as reachable
const LAT_PAD = 24;           // extra px of lateral travel required between zig-zag cage rows
const LAT_BASE = 620;         // keyboard lateral speed at 1.00× game speed, px/s
const MOVE_BOOST_K = 0.70;    // rocket move boost = 1 + K×(speedF−1)
const SPEED_KNEE = 10;        // leverage at or below this: original speed
const SPEED_MAX = 1.90;       // speed factor at 100x
const SPEED_EASE_DOWN = 1.0;  // seconds time-constant when leverage drops
const SPEED_EASE_UP = 0.35;   // faster ease-in after a gain
const LEV_P100 = 0.30;        // per-round chance a 100x cage is even allowed
const LEV100_T0 = 45, LEV100_TSPAN = 45;  // only after a random time in 45–90s
const LEV100_RM = 30 * GREEN_UNIT, LEV100_STREAK = 12;  // need leverage ≥3.0x (≈30 greens or a 3x boost) or streak ≥12
const CAGE_ROWS = 5, CAGE_FALL = 1.22, CAGE_GAP_W = 2, CAGE_RED_W = 22;
const BANK_SALT = 'pd1|candles|';
const LS_COIN = 'pumpdodge_coin_v1';
const WAGER_MARKER = 'WAGER-BANK-v1';
const LIVE_MARKER = 'LIVE-TICKER-CB-v1';
const PRO_MARKER = 'PRO-CANDLES-v1';
const LIFE_MARKER = 'LIFE-ROCKET-v1';
const LEV_MARKER = 'LEV-CANDLES-v1';
const REKT_MARKER = 'REKT-ROCKET-v1';
const SPEED_MARKER = 'SPEED-100X-v1';
const C_UP = '#26a69a', C_DN = '#ef5350', C_WHALE = '#e8b923', C_DIA = '#26c6da';  // TradingView-style candle colors
const COIN_ORDER = ['BTC', 'ETH', 'SOL'];
const COINS = {
  BTC: { id: 'BTC-USD', gecko: 'bitcoin', scalePct: 0.22 },
  ETH: { id: 'ETH-USD', gecko: 'ethereum', scalePct: 0.32 },
  SOL: { id: 'SOL-USD', gecko: 'solana', scalePct: 0.50 }
};
const PRODUCT_TO_COIN = Object.fromEntries(COIN_ORDER.map(id => [COINS[id].id, id]));
const ALL_PRODUCTS = COIN_ORDER.map(id => COINS[id].id);
const WINDOW_MS = 45000, MIN_MOM_MS = 12000, STALE_MS = 8000, OFFLINE_MS = 15000;
const WS_URL = 'wss://ws-feed.exchange.coinbase.com';


const rand = (a, b) => a + Math.random() * (b - a);
const ri = (a, b) => Math.floor(rand(a, b + 1));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* ───────────────────────── live price feed (Coinbase, no API key) ───────────────────────── */
function freshQuote() { return { price: 0, rawPct: 0, smoothed: 0, hasMomentum: false, samples: [], hist: [], ohlc: [], lastTick: 0 }; }
const FEED = {
  coin: (function () { try { const s = localStorage.getItem(LS_COIN); if (s && COINS[s]) return s; } catch (e) {} return 'BTC'; })(),
  quotes: Object.fromEntries(COIN_ORDER.map(id => [id, freshQuote()])),
  price: 0, rawPct: 0, smoothed: 0, hasMomentum: false,
  live: false, offline: false, mock: false,
  samples: [], hist: [], lastTick: 0,
  ws: null, pollTimer: 0, reconnectT: 0, backoff: 1000, resting: false,
  stat: {}, lastWsMsg: 0, topAt: 0, topping: false, startedAt: 0
};
function coinCfg() { return COINS[FEED.coin]; }
function qof(id) { return FEED.quotes[id || FEED.coin]; }
function bindQuote() {
  const Q = qof();
  FEED.price = Q.price; FEED.rawPct = Q.rawPct; FEED.smoothed = Q.smoothed; FEED.hasMomentum = Q.hasMomentum;
  FEED.samples = Q.samples; FEED.hist = Q.hist; FEED.lastTick = Q.lastTick;
}
function recomputeMomentumQ(Q, now) {
  const s = Q.samples;
  if (s.length < 2 || s[s.length - 1].t - s[0].t < MIN_MOM_MS) { Q.hasMomentum = false; Q.rawPct = 0; return; }
  const target = now - WINDOW_MS;
  let a = s[0]; for (let i = 0; i < s.length; i++) { if (s[i].t <= target) a = s[i]; else break; }
  const b = s[s.length - 1];
  if (!(a.p > 0)) return;
  Q.rawPct = (b.p - a.p) / a.p * 100;
  Q.hasMomentum = true;
}
function pushOhlc(Q, price, t) {
  const bucket = 1000;
  const barT = Math.floor(t / bucket) * bucket;
  const bar = Q.ohlc[Q.ohlc.length - 1];
  if (!bar || bar.t !== barT) {
    Q.ohlc.push({ t: barT, o: price, h: price, l: price, c: price });
    while (Q.ohlc.length > 56) Q.ohlc.shift();
  } else {
    if (price > bar.h) bar.h = price; if (price < bar.l) bar.l = price; bar.c = price;
  }
}
function feedApplyPrice(price, ts, coin, src) {
  if (!(price > 0) || !isFinite(price)) return;
  const id = (coin && COINS[coin]) ? coin : FEED.coin;
  const Q = qof(id);
  const t = ts || Date.now();
  Q.price = price; Q.lastTick = t; Q.src = src || Q.src || 'ws';
  const st = FEED.stat[id] || (FEED.stat[id] = []); st.push(t); while (st.length && st[0] < t - 60000) st.shift();
  if (!FEED.mock) { FEED.live = true; FEED.offline = false; }
  const samples = Q.samples, last = samples[samples.length - 1];
  if (last && t - last.t < 80 && last.p === price) { recomputeMomentumQ(Q, t); if (id === FEED.coin) bindQuote(); return; }
  samples.push({ t, p: price });
  const cut = t - 90000; while (samples.length && samples[0].t < cut) samples.shift();
  if (!Q.hist.length || t - Q.hist[Q.hist.length - 1].t > 400) {
    Q.hist.push({ t, p: price }); while (Q.hist.length > 160) Q.hist.shift();
  }
  pushOhlc(Q, price, t);
  recomputeMomentumQ(Q, t);
  if (id === FEED.coin) bindQuote();
}
function feedUpdate(dt) {
  for (const id of COIN_ORDER) {
    const Q = qof(id);
    const target = Q.hasMomentum ? Q.rawPct : 0;
    Q.smoothed += (target - Q.smoothed) * (1 - Math.exp(-(dt || 0.016) / 2.8));
  }
  const Q = qof();
  FEED.smoothed = Q.smoothed; FEED.rawPct = Q.rawPct; FEED.hasMomentum = Q.hasMomentum; FEED.price = Q.price; FEED.lastTick = Q.lastTick;
  if (!FEED.mock) {
    const ref = FEED.lastTick || FEED.startedAt;
    if (ref && Date.now() - ref > OFFLINE_MS) { FEED.live = false; FEED.offline = true; FEED.hasMomentum = false; }
    else if (FEED.lastTick && Date.now() - FEED.lastTick > STALE_MS) startPolling();
    const now = Date.now();
    // silent socket (no ticker/heartbeat for 6 s): drop it; onclose starts 1 Hz REST polling and reconnects
    if (FEED.ws && FEED.ws.readyState === 1 && FEED.lastWsMsg && now - FEED.lastWsMsg > 6000) { try { FEED.ws.close(); } catch (e) {} }
    // 1 Hz heartbeat: no trade in the last second (SOL/ETH are often quiet) → refresh the active coin from the REST ticker
    if (!FEED.pollTimer && FEED.startedAt && FEED.lastTick && now - FEED.lastTick >= 850 && now - FEED.topAt >= 850) feedTopUp();
  }
  if (state === 'play' && G && FEED.live && FEED.hasMomentum) applyMarketEvents();
}
function applyMarketEvents() {
  const intensity = FEED.smoothed / coinCfg().scalePct;
  if (intensity > 0.85) {
    if (!G._pumpLatch) {
      G._pumpLatch = 1;
      if (G.bull <= 0 && G.bullNext - G.streak > 8) G.bullNext = Math.max(G.streak + 8, G.bullNext - 8);
    }
  } else if (intensity < 0.4) G._pumpLatch = 0;
  if (intensity < -0.85) {
    if (!G._dumpLatch) {
      G._dumpLatch = 1;
      if (G.rugWarn <= 0 && G.rugT > 7) G.rugT = Math.max(6, G.rugT - 7);
    }
  } else if (intensity > -0.4) G._dumpLatch = 0;
}
function withTO(p, ms) { return Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error('timeout')), ms))]); }
async function restPrice(id) {
  // free, key-less public REST: Coinbase Exchange ticker (limit 10 req/s/IP, we use ≤3/s) → Coinbase v2 spot
  try { const r = await withTO(fetch('https://api.exchange.coinbase.com/products/' + COINS[id].id + '/ticker'), 3000); const j = await r.json(); const p = parseFloat(j && j.price); if (p > 0) return p; } catch (e) {}
  try { const r = await withTO(fetch('https://api.coinbase.com/v2/prices/' + COINS[id].id + '/spot'), 3000); const j = await r.json(); const p = parseFloat(j && j.data && j.data.amount); if (p > 0) return p; } catch (e) {}
  return 0;
}
async function feedTopUp() {
  if (FEED.mock || FEED.topping) return;
  FEED.topping = true; FEED.topAt = Date.now();
  const id = FEED.coin;
  try { const p = await restPrice(id); if (p > 0) feedApplyPrice(p, Date.now(), id, 'rest'); } catch (e) {}
  finally { FEED.topping = false; }
}
async function feedRest() {
  if (FEED.mock || FEED.resting) return;
  FEED.resting = true;
  try {
    const failed = [];
    await Promise.all(COIN_ORDER.map(async id => { const p = await restPrice(id); if (p > 0) feedApplyPrice(p, Date.now(), id, 'rest'); else failed.push(id); }));
    if (failed.length) {   // Kraken public ticker: one request covers every coin that the Coinbase endpoints could not serve
      try {
        const r = await withTO(fetch('https://api.kraken.com/0/public/Ticker?pair=XBTUSD,ETHUSD,SOLUSD'), 3000);
        const j = await r.json(), res = (j && j.result) || {};
        for (const k of Object.keys(res)) { const id = /XBT/.test(k) ? 'BTC' : /ETH/.test(k) ? 'ETH' : /SOL/.test(k) ? 'SOL' : ''; const p = parseFloat(res[k] && res[k].c && res[k].c[0]); if (id && failed.includes(id) && p > 0) feedApplyPrice(p, Date.now(), id, 'rest'); }
      } catch (e) {}
      const still = failed.filter(id => !(qof(id).lastTick && Date.now() - qof(id).lastTick < 1500));
      if (still.length && Date.now() - (FEED.geckoAt || 0) > 10000) {   // last resort, throttled (CoinGecko's free tier is strict)
        FEED.geckoAt = Date.now();
        const ids = still.map(id => COINS[id].gecko).join(',');
        const r = await withTO(fetch('https://api.coingecko.com/api/v3/simple/price?ids=' + ids + '&vs_currencies=usd'), 4000);
        const j = await r.json();
        for (const id of still) { const p = j && j[COINS[id].gecko] && j[COINS[id].gecko].usd; if (p > 0) feedApplyPrice(+p, Date.now(), id, 'rest'); }
      }
    }
  } catch (e) { /* stay quiet; stale logic marks offline */ }
  finally { FEED.resting = false; }
}
function feedRates(win) {   // measured updates/sec per coin over the last `win` ms (default 30 s)
  win = win || 30000; const now = Date.now(), out = {};
  for (const id of COIN_ORDER) {
    const a = (FEED.stat[id] || []).filter(t => t >= now - win), secs = new Set(a.map(t => Math.floor(t / 1000)));
    out[id] = { n: a.length, perSec: +(a.length / (win / 1000)).toFixed(2), secsCovered: Math.min(1, secs.size / (win / 1000)), ageMs: qof(id).lastTick ? now - qof(id).lastTick : null, src: qof(id).src || null };
  }
  return out;
}
function startPolling() {
  if (FEED.mock || FEED.pollTimer) return;
  feedRest();
  FEED.pollTimer = setInterval(() => { if (!FEED.mock) feedRest(); }, 1000);   // 1 Hz: 3 req/s total, well inside public limits
}
function stopPolling() { if (FEED.pollTimer) { clearInterval(FEED.pollTimer); FEED.pollTimer = 0; } }
function feedCloseWs() {
  const ws = FEED.ws; FEED.ws = null;
  if (FEED.reconnectT) { clearTimeout(FEED.reconnectT); FEED.reconnectT = 0; }
  if (ws) { try { ws.onclose = null; ws.close(); } catch (e) {} }
}
function feedConnectWs() {
  if (FEED.mock || FEED.ws) return;
  try {
    const ws = new WebSocket(WS_URL);
    FEED.ws = ws;
    ws.onopen = () => {
      FEED.backoff = 1000;
      try { ws.send(JSON.stringify({ type: 'subscribe', product_ids: ALL_PRODUCTS, channels: ['ticker', 'heartbeat'] })); } catch (e) {}
    };
    ws.onmessage = ev => {
      try {
        const m = JSON.parse(ev.data);
        FEED.lastWsMsg = Date.now();
        const id = m.product_id && PRODUCT_TO_COIN[m.product_id];
        if (m.type === 'ticker' && id && m.price) {
          feedApplyPrice(+m.price, Date.now(), id, 'ws');
          if (id === FEED.coin && FEED.pollTimer) stopPolling();
        }
      } catch (e) {}
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      if (FEED.ws === ws) FEED.ws = null;
      if (FEED.mock) return;
      startPolling();
      const wait = FEED.backoff || 1000;
      FEED.backoff = Math.min(15000, wait * 1.7);
      FEED.reconnectT = setTimeout(feedConnectWs, wait);
    };
  } catch (e) { FEED.ws = null; startPolling(); }
}
function setCoin(id) {
  if (!COINS[id] || id === FEED.coin) return;
  FEED.coin = id;
  try { localStorage.setItem(LS_COIN, id); } catch (e) {}
  bindQuote();
  // Keep each coin's history; the socket already subscribes to all three, so no reconnect.
  if (!FEED.mock && !qof().price) feedRest();
}
function feedInit() {
  if (window.__NO_FEED || /[?&]feed=off\b/.test(location.search)) { feedMock([], { offline: true }); return; }   // demo / test mode: no network price feed
  if (FEED.mock) return;
  FEED.startedAt = Date.now();
  bindQuote();
  feedRest();
  feedConnectWs();
}
function feedMock(series, opts) {
  FEED.mock = true; feedCloseWs(); stopPolling();
  const Q = qof();
  Q.samples = []; Q.hist = []; Q.ohlc = []; Q.smoothed = 0; Q.hasMomentum = false; Q.rawPct = 0; Q.price = 0; Q.lastTick = 0;
  bindQuote();
  FEED.offline = !!(opts && opts.offline); FEED.live = !FEED.offline;
  const now = Date.now();
  for (const s of series || []) {
    const t = s.t != null ? s.t : now + (s.at || 0);
    feedApplyPrice(s.p != null ? s.p : s, t);
  }
  if (!opts || opts.snap !== false) { FEED.smoothed = FEED.rawPct; qof().smoothed = FEED.rawPct; }
}
function feedGoOffline() { feedMock(FEED.price > 0 ? [{ p: FEED.price, at: 0 }] : [], { offline: true }); }

/* ───────────────────────── canvas / scaling ───────────────────────── */
const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
const mainEl = document.getElementById('main');
let scale = 1, dpr = 1;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 3);
  const r = mainEl.getBoundingClientRect();           // size from the parent box, not window.innerHeight
  scale = Math.max(0.1, Math.min(r.width / W, r.height / H));
  const cw = Math.floor(W * scale), ch = Math.floor(H * scale);
  cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
  cv.width = Math.floor(cw * dpr); cv.height = Math.floor(ch * dpr);
}
addEventListener('resize', () => { resize(); setTimeout(resize, 120); }); resize(); setTimeout(resize, 120); setTimeout(resize, 600);

/* ───────────────────────── audio (WebAudio, procedural) ───────────────────────── */
const A = { ctx: null, master: null, muted: localStorage.getItem('pumpdodge_mute') === '1', noiseBuf: null, musicOn: false, nextT: 0, step: 0 };
function audioInit() {
  if (A.ctx) { if (A.ctx.state === 'suspended') A.ctx.resume(); return; }
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    A.ctx = new AC();
    const comp = A.ctx.createDynamicsCompressor();
    A.master = A.ctx.createGain(); A.master.gain.value = A.muted ? 0 : 0.55;
    A.master.connect(comp); comp.connect(A.ctx.destination);
    const n = A.ctx.sampleRate; A.noiseBuf = A.ctx.createBuffer(1, n, n);
    const d = A.noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) { A.ctx = null; }
}
function tone(f, dur, type = 'sine', vol = 0.2, slide = 0, delay = 0) {
  if (!A.ctx || A.muted) return;
  const t = A.ctx.currentTime + delay, o = A.ctx.createOscillator(), g = A.ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(A.master); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.3, fc = 1000, type = 'lowpass', delay = 0) {
  if (!A.ctx || A.muted) return;
  const t = A.ctx.currentTime + delay, s = A.ctx.createBufferSource(), f = A.ctx.createBiquadFilter(), g = A.ctx.createGain();
  s.buffer = A.noiseBuf; f.type = type; f.frequency.value = fc;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(A.master); s.start(t); s.stop(t + dur + 0.02);
}
const PENT = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
const sfx = {
  catch(streak) { const f = 330 * Math.pow(2, PENT[streak % PENT.length] / 12) * (1 + Math.floor(streak / PENT.length) * 0.5);
    tone(f, 0.13, 'triangle', 0.26); tone(f * 2, 0.09, 'sine', 0.1, 0, 0.02); },
  whale() { [0, 4, 7, 12].forEach((s, i) => tone(392 * Math.pow(2, s / 12), 0.3, 'triangle', 0.22, 0, i * 0.05)); },
  hit() { noise(0.4, 0.55, 900); tone(140, 0.4, 'sawtooth', 0.3, -100); },
  shield() { tone(880, 0.25, 'sine', 0.25, -500); noise(0.15, 0.2, 3000, 'highpass'); },
  gem() { [0, 7, 12, 19].forEach((s, i) => tone(660 * Math.pow(2, s / 12), 0.18, 'sine', 0.2, 0, i * 0.04)); },
  near() { noise(0.18, 0.18, 2500, 'bandpass'); tone(700, 0.12, 'sine', 0.08, 500); },
  warn() { for (let i = 0; i < 4; i++) tone(i % 2 ? 520 : 780, 0.14, 'square', 0.12, 0, i * 0.16); },
  rugDodged() { [0, 5, 9, 14].forEach((s, i) => tone(523 * Math.pow(2, s / 12), 0.22, 'triangle', 0.22, 0, i * 0.06)); },
  bull() { for (let i = 0; i < 8; i++) tone(262 * Math.pow(2, PENT[i] / 12), 0.12, 'square', 0.12, 0, i * 0.05); },
  miss() { tone(220, 0.15, 'sine', 0.12, -60); },
  over() { [0, -3, -7, -12].forEach((s, i) => tone(330 * Math.pow(2, s / 12), 0.4, 'sawtooth', 0.16, -20, i * 0.16)); noise(0.8, 0.25, 400, 'lowpass', 0.1); },
  chip() { tone(740, 0.05, 'square', 0.07); },
  allin() { [0, 7, 12, 19].forEach((s, i) => tone(440 * Math.pow(2, s / 12), 0.09, 'sawtooth', 0.12, 0, i * 0.04)); },
  start() { [0, 7, 12].forEach((s, i) => tone(392 * Math.pow(2, s / 12), 0.12, 'triangle', 0.2, 0, i * 0.06)); },
  best() { [0, 4, 7, 12, 16, 19].forEach((s, i) => tone(523 * Math.pow(2, s / 12), 0.2, 'triangle', 0.2, 0, i * 0.07)); },
  lev(n) {
    const root = n >= 100 ? 523 : n >= 10 ? 440 : 392;
    const notes = n >= 100 ? [0, 4, 7, 12, 16, 19, 24] : n >= 10 ? [0, 4, 7, 12, 16] : [0, 4, 7, 12];
    notes.forEach((s, i) => tone(root * Math.pow(2, s / 12), n >= 100 ? 0.28 : 0.18, 'triangle', n >= 100 ? 0.24 : 0.2, 0, i * (n >= 100 ? 0.055 : 0.045)));
    if (n >= 100) noise(0.25, 0.12, 4000, 'highpass', 0.05);
  },
  trapHit() { noise(0.5, 0.62, 700); tone(110, 0.45, 'sawtooth', 0.34, -90); tone(55, 0.35, 'square', 0.16, -20); },
  liqWarn() { for (let i = 0; i < 3; i++) tone(i % 2 ? 880 : 610, 0.11, 'square', 0.11, 0, i * 0.13); },
  liqKill() {
    tone(880, 0.38, 'square', 0.2, -220, 0);
    tone(440, 0.42, 'square', 0.18, 180, 0.16);
    tone(220, 0.85, 'sawtooth', 0.22, -90, 0.08);
    tone(70, 1.15, 'sine', 0.3, 25);
    noise(1.05, 0.58, 480, 'lowpass');
    noise(0.55, 0.4, 2200, 'highpass', 0.18);
  },
  liqBoom() { noise(0.55, 0.7, 700); tone(90, 0.5, 'sawtooth', 0.28, -50); tone(45, 0.7, 'sine', 0.22); },
  tear(p) { noise(0.07, 0.14, 3200 + p * 3200, 'highpass'); tone(260 + p * 760, 0.05, 'square', 0.035); },
  rip() { noise(0.5, 0.42, 2400, 'bandpass'); tone(170, 0.28, 'sawtooth', 0.12, 520); tone(900, 0.14, 'triangle', 0.12, -420, 0.05); },
  flip() { tone(520, 0.09, 'sine', 0.1, 320); },
  reveal(rank, rekt) {
    const R = [[0, 7], [0, 4, 7], [0, 4, 7, 12], [0, 4, 7, 12, 16, 19, 24], [0, 7, 12, 16, 19, 24, 28, 31]][rank] || [0, 7];
    const root = [523, 523, 440, 392, 330][rank] || 523;
    if (rekt && rank < 2) { [0, -1, -3, -6].forEach((s, i) => tone(300 * Math.pow(2, s / 12), 0.34, 'sawtooth', 0.14, -30, i * 0.2)); noise(0.7, 0.3, 380, 'lowpass', 0.1); return; }
    R.forEach((s, i) => tone(root * Math.pow(2, s / 12), 0.2 + rank * 0.06, rank >= 3 ? 'triangle' : 'sine', 0.2, 0, i * (0.05 - rank * 0.004)));
    if (rank >= 2) noise(0.35 + rank * 0.1, 0.1 + rank * 0.02, 5000, 'highpass', 0.05);
    if (rank >= 4) { tone(55, 0.9, 'sine', 0.3, 80); tone(110, 0.7, 'square', 0.1, 220, 0.1); }
    if (rekt && rank >= 2) { noise(0.5, 0.25, 500, 'lowpass', 0.25); tone(120, 0.5, 'sawtooth', 0.12, -60, 0.2); }
  },
  liq() { noise(0.85, 0.7, 500); tone(180, 0.7, 'sawtooth', 0.38, -150); tone(70, 0.9, 'square', 0.28, -40); tone(40, 0.6, 'sine', 0.2, -15, 0.1); },
};

// tiny groove: kick / hat / bass / (bull-run) arp, tempo rises with time
const ROOTS = [110, 87.31, 130.81, 98];
function musicTick() {
  if (!A.ctx || A.muted || !A.musicOn || state !== 'play') { A.nextT = 0; return; }
  const now = A.ctx.currentTime; if (!A.nextT || A.nextT < now - 0.2) { A.nextT = now + 0.05; A.step = 0; }
  const bpm = Math.min(170, 112 + G.t * 0.35) * (G.bull > 0 ? 1.0 : 1);
  const sd = 60 / bpm / 4;
  while (A.nextT < now + 0.15) {
    const s = A.step % 16, bar = Math.floor(A.step / 16) % 4, d = A.nextT - now, root = ROOTS[bar];
    if (s % 4 === 0) { tone(150, 0.14, 'sine', 0.3, -110, d); }
    if (s % 2 === 1) noise(0.04, 0.06, 7000, 'highpass', d);
    if ([0, 3, 6, 8, 11, 14].includes(s)) tone(root, sd * 1.6, 'sawtooth', 0.09, 0, d);
    if (G.bull > 0 || G.t > 40) tone(root * 4 * Math.pow(2, PENT[(s * 3) % 5] / 12), sd * 0.9, 'square', G.bull > 0 ? 0.045 : 0.025, 0, d);
    A.nextT += sd; A.step++;
  }
}
setInterval(musicTick, 40);
function setMute(m) {
  A.muted = m; localStorage.setItem('pumpdodge_mute', m ? '1' : '0');
  if (A.master) A.master.gain.value = m ? 0 : 0.55;
  document.getElementById('mute').textContent = m ? '✕' : '♪';
}
document.getElementById('mute').addEventListener('pointerdown', e => { e.stopPropagation(); audioInit(); setMute(!A.muted); });
document.getElementById('mute').textContent = A.muted ? '✕' : '♪';

/* ───────────────────────── play.fun integration ───────────────────────── */
const GAME_ID = CFG.PLAYFUN_GAME_ID || new URLSearchParams(location.search).get('gameId') || '';
const PF = { ogp: null, ready: false, enabled: !!GAME_ID, sdkPaused: false, daily: 0, unsaved: 0, busy: false, lastSave: 0, buffered: 0, pendingTarget: 0, status: '', statusT: 0, loggedIn: false };
function pfStatus(s, t = 4) { PF.status = s; PF.statusT = t; }
function initPlayFun() {
  if (!PF.enabled) return;
  const s = document.createElement('script');
  s.src = CFG.PLAYFUN_SDK_URL || 'https://sdk.play.fun';
  s.onload = () => {
    try {
      const opts = { ui: { usePointsWidget: true, theme: CFG.SDK_THEME || 'dark' }, logLevel: 'warn' };
      if (CFG.PLAYFUN_API_KEY) opts.apiKey = CFG.PLAYFUN_API_KEY;
      PF.ogp = new window.OpenGameSDK(opts);
      // The SDK's save/login/claim modals block the screen: pause the game while any modal is open.
      PF.ogp.on('GamePause', () => { PF.modal = true; if (state === 'play') { PF.sdkPaused = true; togglePause(); } });
      PF.ogp.on('GameResume', () => { PF.modal = false; if (PF.sdkPaused && state === 'pause') togglePause(); PF.sdkPaused = false; });
      PF.ogp.on('SavePointsCancelled', () => pfStatus('SAVE CANCELLED — IT WILL RETRY AFTER YOUR NEXT ROUND'));
      PF.ogp.on('OnReady', () => { PF.ready = true; refreshDaily(); if (PF.ogp.playerId) switchIdentity(PF.ogp.playerId); });
      PF.ogp.on('LoginSuccess', () => { PF.loggedIn = true; refreshDaily(); if (PF.ogp.playerId) switchIdentity(PF.ogp.playerId); });
      PF.ogp.on('SavePointsSuccess', () => { pfStatus('SCORE SAVED TO LEADERBOARD ✓'); bank.sub = Math.max(bank.sub || 0, PF.pendingTarget || 0); PF.buffered = 0; bankSave(); refreshDaily(); });
      PF.ogp.on('SavePointsFailed', () => pfStatus('SAVE FAILED — IT WILL RETRY AFTER YOUR NEXT ROUND'));
      PF.ogp.init({ gameId: GAME_ID });
    } catch (e) { console.warn('play.fun SDK init failed', e); PF.ogp = null; }
  };
  s.onerror = () => console.warn('play.fun SDK failed to load');
  document.head.appendChild(s);
}
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error('timeout')), ms))]);
async function refreshDaily() {
  if (!PF.ogp) return;
  try { const r = await withTimeout(PF.ogp.getPoints(), 2500); PF.daily = Number(r && r.points) || 0; } catch (e) { /* not logged in yet */ }
}
// Leaderboard = today's peak balance. We only ever add the *improvement* above what play.fun already has
// (server-side getPoints) and above what we already submitted; endGame() only at the end of a round.
function pfRunQueued() { if (!PF.flushQueued) return; PF.flushQueued = false; setTimeout(flushScore, 700); }
async function flushScore() {
  if (!PF.ogp || PF.busy || state === 'play') return;
  const target = Math.floor(bank.peak || 0);
  if (target <= 0) return;
  PF.busy = true;
  try {
    await refreshDaily();
    const base = Math.max(bank.sub || 0, PF.daily || 0);
    const delta = target - base - PF.buffered;
    if (delta <= 0) { if (PF.buffered <= 0) pfStatus("TODAY'S PEAK: " + fmt(Math.max(base, target))); return; }
    const wait = PF.lastSave + 5200 - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
    if (state === 'play') return;               // player already started another round; try again after it
    await PF.ogp.addPoints(delta);
    PF.buffered += delta; PF.pendingTarget = target; PF.lastSave = Date.now();
    pfStatus('SAVING SCORE…', 8);
    await PF.ogp.endGame();                      // opens play.fun's blocking modal (login if needed)
  } catch (e) { console.warn('play.fun save error', e); pfStatus('SAVE FAILED — IT WILL RETRY AFTER YOUR NEXT ROUND'); }
  finally { PF.busy = false; }
}

/* ───────────────────────── daily bankroll (points only) ───────────────────────── */
let clockOffset = 0;                              // test hook: shifts "now" to check the 00:00 UTC reset
const nowMs = () => Date.now() + clockOffset;
const utcDay = (t0) => new Date(t0 == null ? nowMs() : t0).toISOString().slice(0, 10);
function msToReset() { const n = nowMs(), d = new Date(n); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - n; }
function fmtClock(ms) { const s = Math.max(0, Math.floor(ms / 1000)), p = v => String(v).padStart(2, '0'); return p(Math.floor(s / 3600)) + ':' + p(Math.floor(s % 3600 / 60)) + ':' + p(s % 60); }
const fmtUnits = (x) => x < 1 ? x.toFixed(2) : x < 10 ? x.toFixed(1) : String(Math.round(x));
const fmtLev = (x) => (x >= 99.95 ? '100' : x.toFixed(1)) + 'x';
const fmtPnl = (x) => (x > 0.004 ? '+' : x < -0.004 ? '−' : '') + Math.abs(x).toFixed(Math.abs(x) >= 1000 ? 0 : Math.abs(x) >= 100 ? 1 : 2);
const fmtPctS = (x) => (x > 0.0004 ? '+' : x < -0.0004 ? '−' : '') + Math.abs(x).toFixed(Math.abs(x) >= 100 ? 1 : 2) + '%';
const fmtPts = (n) => { const f = Math.floor(Math.abs(n) * 100 + 1e-6) / 100; return (f % 1 ? f.toFixed(2).replace(/0$/, '') : String(f)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
function fmt(n) { return String(Math.floor(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function hash53(str, seed = 0) {                  // cyrb53 — tamper-evident, not secret
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0, ch; i < str.length; i++) { ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
function localId() {
  try { let id = localStorage.getItem('pumpdodge_pid'); if (!id) { id = 'anon-' + Math.random().toString(16).slice(2, 10) + Date.now().toString(16); localStorage.setItem('pumpdodge_pid', id); } return id; }
  catch (e) { return 'anon-session'; }
}
const bankKey = id => 'pumpdodge_bank_v1:' + id;
function freshBank(id, forfeit) { return { v: 1, id, day: utcDay(), bal: forfeit ? 0 : START_BANK, peak: 0, sub: 0, rounds: 0, lastStake: 100, forfeit: !!forfeit }; }
function bankSave() {
  try { const data = JSON.stringify(bank); localStorage.setItem(bankKey(bank.id), data + '.' + hash53(BANK_SALT + data)); } catch (e) { /* storage blocked: bankroll lives in memory */ }
}
function bankLoad(id) {
  let raw = null; try { raw = localStorage.getItem(bankKey(id)); } catch (e) { return null; }
  if (!raw) return null;
  const i = raw.lastIndexOf('.'), data = raw.slice(0, i), sum = raw.slice(i + 1);
  if (String(hash53(BANK_SALT + data)) !== sum) return { tampered: true };
  try { const b = JSON.parse(data); if (b.v !== 1 || b.id !== id || typeof b.bal !== 'number' || !(b.bal >= 0) || b.bal > BANK_CAP) return { tampered: true }; return b; }
  catch (e) { return { tampered: true }; }
}
function bankInit(id) {
  const b = bankLoad(id);
  let out;
  if (!b) out = freshBank(id);
  else if (b.tampered) out = freshBank(id, true);                 // failed checksum → practice-only until the daily reset
  else if (b.day !== utcDay()) out = freshBank(id);               // new UTC day → fresh 1,000
  else out = b;
  return out;
}
let bank = bankInit(localId());
bankSave();
function checkDay() {
  if (bank.day !== utcDay()) { bank = freshBank(bank.id); PF.buffered = 0; PF.pendingTarget = 0; bankSave(); if (typeof BET !== 'undefined') clampStake(); return true; }
  return false;
}
// Identify the player by their play.fun player ID once the SDK has one; until then a local random ID.
function switchIdentity(pid) {
  if (!pid) return; const id = 'pf-' + pid;
  if (bank.id === id) return;
  const existing = bankLoad(id);
  if (existing && !existing.tampered && existing.day === utcDay()) bank = existing;
  else if (existing && existing.tampered) bank = freshBank(id, true);
  else { bank = Object.assign({}, bank, { id }); }                // first login today: carry today's local bankroll over
  if (bank.day !== utcDay()) bank = freshBank(id);
  bankSave(); PF.buffered = 0; if (typeof BET !== 'undefined') clampStake();
}

/* ───────────────────────── game state ───────────────────────── */
let state = 'title';   // title | bet | play | over | pause
let best = parseFloat(localStorage.getItem(LS_BEST) || '0') || 0;   // best round leverage
let G = null, overT = 0, newBest = false, time = 0;
const bg = { grid: 0, ghosts: [], stars: [] };
for (let i = 0; i < 10; i++) bg.ghosts.push({ x: rand(0, W), y: rand(0, H), h: rand(14, 42), w: rand(6, 12), wickUp: rand(4, 18), wickDn: rand(4, 18), up: Math.random() < 0.55, v: rand(0.25, 0.6) });
for (let i = 0; i < 50; i++) bg.stars.push({ x: rand(0, W), y: rand(0, H), r: rand(0.4, 1.4), v: rand(8, 28) });
const bgStreaks = [];
for (let i = 0; i < 18; i++) bgStreaks.push({ x: rand(0, W), y: rand(0, H), len: rand(22, 56), v: rand(1.15, 1.85), a: rand(0.1, 0.22) });

// Price used for a card's OPEN/CLOSE: only a live (non-stale) tick counts; offline shows "--".
function priceNow() { return (FEED.live && !FEED.offline && FEED.price > 0) ? FEED.price : null; }
// ---- LONG / SHORT call, judged against the open price recorded at round start
const round2 = (x) => Math.round(x * 100) / 100;
function judgePick(openP, closeP, pick) {
  if (!(openP > 0) || !(closeP > 0)) return { state: 'void', pct: null, cpct: null };
  const pct = (closeP - openP) / openP * 100;                 // raw open→close move, %
  if (closeP === openP) return { state: 'flat', pct: 0, cpct: 0 };
  const cpct = pick === 'short' ? -pct : pct;                 // signed by the call: + if right, − if wrong
  return { state: cpct > 0 ? 'right' : 'wrong', pct, cpct };
}
// Step 1: LEVERAGE × %MOVE (signed by the call) = LEVERAGED %  (a loss is capped at −100% of the wager)
// Step 2: LEVERAGED % × WAGER = POINTS.  Return = wager + points, never below 0.  Flat / no price = 0 points.  Liquidation = −100%.
function settlePayout(stake, lev, j, liq) {
  if (liq) return { pay: 0, pnl: -stake, levPct: -100, cpct: j.cpct };
  if (j.state !== 'right' && j.state !== 'wrong') return { pay: stake, pnl: 0, levPct: 0, cpct: j.cpct || 0 };
  const levPct = Math.max(-100, lev * j.cpct);
  const pnl = stake * levPct / 100;
  return { pay: Math.max(0, round2(stake + pnl)), pnl: round2(Math.max(-stake, pnl)), levPct, cpct: j.cpct };
}
function pickLive() {      // where the round stands right now vs the open price
  const o = G && G.open && G.open.p, p = priceNow();
  if (!(o > 0) || !(p > 0) || (G.open.coin && G.open.coin !== FEED.coin)) return { st: 'void', pct: null, cpct: null, p: p || null, open: o || null, above: null };
  const j = judgePick(o, p, G.pick);
  return { st: j.state, pct: j.pct, cpct: j.cpct, p, open: o, above: p > o ? true : p < o ? false : null };
}
function newGame() {
  return { t: 0, score: 0, lives: 3, streak: 0, bestStreak: 0, shield: false, invuln: 0, bull: 0, bullNext: 25, bullCount: 0,
    cands: [], parts: [], texts: [], shake: 0, flash: 0, flashCol: '#fff', spawnT: 0.6, rugT: 17, rugWarn: 0, rugGap: 2, gapCol: 2,
    px: W / 2, vx: 0, target: W / 2, hist: [100], histT: 0, rm: M_START, peakM: M_START, stake: 0, practice: false, reason: '', day: utcDay(), cashArm: 0, hitCap: false, pick: null, pickRes: null, pct: null, cpct: null, levPct: 0, calmPh: 'none', calmT: 0, nextCalm: CALM_EVERY, calmN: 0, final: 1, payout: 0, net: 0, caught: 0, dodged: 0, rugs: 0, hitstop: 0, combo: 0, banner: '', bannerT: 0, rugPending: false, capFlash: 0, capUp: 0, crashT: 0, crashFrom: M_START, crashDur: 0, speedF: 1, maxSpeed: 1, redsHit: 0, trapsHit: 0, trapsDodged: 0, lg: { 3: 0, 10: 0, 100: 0 }, dias: 0, shieldSaves: 0, liqs: 0, path: { p: [], m: [] }, pathT: 0, open: null, closeInfo: null, card: null, pack: null, lev100: false, lev100Ok: Math.random() < LEV_P100, lev100At: LEV100_T0 + Math.random() * LEV100_TSPAN, trapCD: 0, cageUntil: 0, cageGaps: null, liqCD: 0, liqWarns: [], liqSeqT: 0, liqFast: false, liqKill: false, liqBits: [], liqCracks: [], exploded: false };
}
G = newGame();
const level = () => Math.floor(G.t / 12);
function speedTarget(rm) {
  rm = rm == null ? (G && G.rm) || 0 : rm;
  if (!(rm > SPEED_KNEE)) return 1;
  const t = clamp((rm - SPEED_KNEE) / (M_CAP - SPEED_KNEE), 0, 1);
  return 1 + (SPEED_MAX - 1) * Math.pow(t, 1.25);
}
function tickSpeedF(dt) {
  if (!G) return 1;
  const tgt = speedTarget(G.rm);
  const cur = G.speedF == null ? 1 : G.speedF;
  if (Math.abs(tgt - cur) < 1e-6) { G.speedF = tgt; return tgt; }
  const tau = tgt < cur ? SPEED_EASE_DOWN : SPEED_EASE_UP;
  const k = 1 - Math.exp(-Math.max(0, dt) / Math.max(1e-4, tau));
  G.speedF = cur + (tgt - cur) * k;
  return G.speedF;
}
function speedMult() { return (G && G.speedF) || 1; }
function moveBoost() { return 1 + (speedMult() - 1) * MOVE_BOOST_K; }
function latSpeed() { return LAT_BASE * moveBoost(); }
function baseFall() { return Math.min(630, 250 + ((G && G.t) || 0) * 2.3) + (G && G.bull > 0 ? 70 : 0); }
const speed = () => baseFall() * speedMult();
const rowInterval = () => Math.max(0.27, 0.8 - G.t * 0.0045) / Math.max(0.5, speedMult());
function planFallSpeed() { return baseFall() * Math.max(speedMult(), speedTarget(G && G.rm)); }
function cageRowDy() {
  const vFall = planFallSpeed() * CAGE_FALL;
  return Math.max(84, Math.ceil((CW + LAT_PAD) / Math.max(80, latSpeed()) * vFall));
}
function lev100Ready() {
  return !!(G && !G.lev100 && G.lev100Ok && G.t >= (G.lev100At || LEV100_T0) && (G.rm >= LEV100_RM || G.streak >= LEV100_STREAK)
    && !(G.rugWarn > 0 || G.rugPending || G.rugT < 3.5));
}
let RED_EASE = 0;   // balance knob: shifts the red-candle share down (see README balance section)
const baseRed = () => clamp(0.28 + (G ? G.t : 0) * 0.0028 - RED_EASE, 0.12, 0.62);
function pRed() {
  if (!FEED.live || FEED.offline || !FEED.hasMomentum) return baseRed();
  const shift = clamp(FEED.smoothed / coinCfg().scalePct, -1, 1) * 0.25;
  return clamp(0.50 - shift, 0.25, 0.75);
}
const streakF = () => 1 + 0.25 * Math.min(6, Math.floor(G.streak / 5));            // streak scales gains: x1 … x2.5
const gainF = () => streakF() * (G.bull > 0 ? 2 : 1);                              // bull run doubles additive gains
const lifeCap = (n) => CAP_AT[clamp(n == null ? (G && G.lives) || 0 : n, 0, 3)];
const redLoss = (rm) => Math.max(M_RED_FLAT, (rm || 0) * M_RED_FRAC);
const growth = (add, pct) => add * gainF() + (G.rm || 0) * pct * streakF();         // % growth uses streak, not the bull 2x
function momUnit() {
  if (!FEED.live || FEED.offline || !FEED.hasMomentum) return 0;
  return clamp(FEED.smoothed / coinCfg().scalePct, -1, 1);
}
function levGain(lev) {
  return (LEV_ADD[lev] || 0);      // 3x / 10x / 100x boost = exactly 3 / 10 / 100 units
}
function trapLoss(lev, rm) {
  if (lev >= 100) return rm || 0;                         // liquidate: drop to 0
  if (lev >= 10) return Math.max(BOOST[10], (rm || 0) * 0.70);        // 10x trap: max(10, 70%)
  return Math.max(BOOST[3], (rm || 0) * 0.50);                       // 3x trap: max(3, 50%)
}
function isGreen(c) { return c.type === 'g' || c.type === 'whale' || c.type === 'dia'; }
function pathNeed() { return 2 * PR + PATH_PAD; }          // 54px at PR=17
function gapClearance(xL, wL, xR, wR) {
  // Free space between the collision boxes of two bodies (or a wall if w is 0).
  const left = (wL > 0) ? (xL + wL / 2 + PR * 0.78) : (PR + 2);
  const right = (wR > 0) ? (xR - wR / 2 - PR * 0.78) : (W - PR - 2);
  return right - left;
}
function laneClearance(gapCol, gapW, redW) {
  // 2-col (or more) empty lane from gapCol, reds of width redW in the neighbouring columns.
  const leftCol = gapCol - 1, rightCol = gapCol + gapW;
  const xL = leftCol >= 0 ? leftCol * CW + CW / 2 : 0;
  const xR = rightCol < COLS ? rightCol * CW + CW / 2 : W;
  const wL = leftCol >= 0 ? redW : 0, wR = rightCol < COLS ? redW : 0;
  return gapClearance(xL, wL, xR, wR);
}

const BET = { stake: 100, typed: '', drag: false, pick: 'long' };
function clampStake() { BET.stake = bank.bal <= 0 ? 0 : clamp(Math.round(BET.stake || 1), 1, bank.bal); }
function setStake(n, keepTyped) { BET.stake = bank.bal <= 0 ? 0 : clamp(Math.round(n), 1, bank.bal); if (!keepTyped) BET.typed = ''; }
function enterCoin() {
  pfRunQueued(); checkDay(); G = newGame(); state = 'coin'; A.musicOn = false;
}
function confirmCoin() {
  if (state !== 'coin' && state !== 'title') return;
  enterPick();
}
function enterPick() {
  pfRunQueued(); checkDay(); G = newGame(); state = 'pick'; A.musicOn = false; BET.pick = null;
}
function setPick(p) {          // tapping LONG or SHORT locks the call and moves on to the wager
  if (state !== 'pick' || (p !== 'long' && p !== 'short')) return;
  BET.pick = p; sfx.chip(); enterBet();
}
function flipPick() { if (state === 'bet') { BET.pick = BET.pick === 'short' ? 'long' : 'short'; sfx.chip(); } }
function enterBet() {
  if (BET.pick !== 'long' && BET.pick !== 'short') BET.pick = 'long';
  pfRunQueued(); checkDay(); G = newGame(); state = 'bet'; A.musicOn = false; BET.typed = ''; BET.drag = false;
  setStake(bank.lastStake || 100);
}
function startRound() {
  if (state !== 'bet') return;
  checkDay();
  const practice = bank.bal <= 0;
  const stake = practice ? 0 : clamp(Math.round(BET.stake || 1), 1, bank.bal);
  if (!practice) { bank.bal = round2(bank.bal - stake); if (bank.bal < 1) bank.bal = 0; bank.lastStake = stake; bankSave(); }   // sub-1-point dust is swept so 'busted' is always exactly 0   // stake leaves the bankroll up front
  startRun();
  G.stake = stake; G.practice = practice; G.day = bank.day;
  if (!practice) sfx.allin(); else sfx.start();
}
function startRun() {
  audioInit(); G = newGame(); state = 'play'; newBest = false; A.musicOn = true; A.nextT = 0;
  G.px = G.target = W / 2; sfx.start(); banner('GO!\nTHE ROCKET ALWAYS WANTS\nGREEN CANDLES', 2.4);
  G.pick = BET.pick === 'short' ? 'short' : 'long';
  { const pp = priceNow(); G.open = { p: pp, coin: FEED.coin, ts: Date.now() }; G.path.p.push(pp); G.path.m.push(G.rm); }
  if (PF.ogp) refreshDaily();
}
function banner(t, d = 1.2) { G.banner = t; G.bannerT = d; G.bannerD = d; }

/* ───────────────────────── spawning ───────────────────────── */
function addCand(type, x, y, extra) {
  // w/h are the rectangular BODY. Wicks are visual only and are not part of the hitbox.
  const c = { type, x, y, w: ri(20, 28), h: ri(22, 62), wickUp: 0, wickDn: 0, passed: false, near: false, seed: Math.random() * 6.28 };
  const roll = Math.random();
  if (roll < 0.10) { c.h = ri(3, 9); c.wickUp = ri(12, 28); c.wickDn = ri(12, 28); }             // doji
  else if (roll < 0.22) {                                                                      // pin bar / long wick
    if (type === 'r') { c.wickUp = ri(Math.floor(c.h * 0.7), Math.floor(c.h * 1.5) + 8); c.wickDn = ri(3, 10); }
    else { c.wickDn = ri(Math.floor(c.h * 0.7), Math.floor(c.h * 1.5) + 8); c.wickUp = ri(3, 10); }
  } else { c.wickUp = ri(4, Math.max(8, Math.floor(c.h * 0.7))); c.wickDn = ri(4, Math.max(8, Math.floor(c.h * 0.7))); }
  if (type === 'whale') { c.w = 42; c.h = 70; c.wickUp = ri(8, 22); c.wickDn = ri(10, 28); }
  if (type === 'dia') { c.w = 26; c.h = 26; c.wickUp = 10; c.wickDn = 10; }
  if (type === 'rug') { c.w = CW - 8; c.h = 44; c.wickUp = ri(6, 14); c.wickDn = ri(48, 88); }   // long-wick dump
  if (type === 'liq') { c.w = 34; c.h = 70; c.wickUp = 16; c.wickDn = 18; c.x0 = c.x; }
  if (extra) Object.assign(c, extra);
  if (c.lev) {
    if (c.lev >= 100) { c.w = 32; c.h = 64; c.wickUp = ri(10, 22); c.wickDn = ri(10, 24); }
    else if (c.lev >= 10) { c.w = 30; c.h = 54; c.wickUp = ri(8, 20); c.wickDn = ri(8, 20); }
    else { c.w = 28; c.h = 48; }
  }
  G.cands.push(c);
  return c;
}
function pickTrapLev() { return LEV_TRAP_MIX[ri(0, LEV_TRAP_MIX.length - 1)]; }

// 100x green inside a 5-row zig-zag red cage. The 2-col lane shifts by exactly one
// column between rows; the 100x sits in the overlap so the path is always reachable
// at the current fall and lateral speed. At most once per eligible round (see lev100Ready).
function validateCagePlan(plan) {
  if (!plan || !plan.gaps) return { ok: false, reason: 'empty' };
  const gapW = plan.gapW || CAGE_GAP_W, redW = plan.redW || CAGE_RED_W, need = pathNeed();
  const vFall = planFallSpeed() * (plan.fall || CAGE_FALL);
  const lat = latSpeed();
  const minDy = (CW + LAT_PAD) / Math.max(80, lat) * vFall;
  if ((plan.dy || 0) + 1e-6 < minDy) return { ok: false, reason: 'dy', minDy, dy: plan.dy };
  if (plan.gaps.length !== CAGE_ROWS) return { ok: false, reason: 'rows' };
  for (let i = 0; i < plan.gaps.length; i++) {
    const g = plan.gaps[i];
    if (g < 0 || g > COLS - gapW) return { ok: false, reason: 'bounds' };
    if (laneClearance(g, gapW, redW) < need) return { ok: false, reason: 'clear' };
    if (i && Math.abs(g - plan.gaps[i - 1]) !== 1) return { ok: false, reason: 'shift' };
  }
  const mid = plan.levRow != null ? plan.levRow : 2;
  const gMid = plan.gaps[mid], gPrev = plan.gaps[mid - 1];
  const overlap = [];
  for (let c = gMid; c < gMid + gapW; c++) if (c >= gPrev && c < gPrev + gapW) overlap.push(c);
  if (!overlap.includes(plan.levCol)) return { ok: false, reason: 'levCol' };
  for (const tr of plan.traps || []) {
    const g = plan.gaps[tr.row];
    if (tr.col >= g && tr.col < g + gapW) return { ok: false, reason: 'trapInLane' };
    if (tr.lev >= 100) return { ok: false, reason: 'liqTrap' };
  }
  return { ok: true, minDy, need, clear: laneClearance(gMid, gapW, redW), overlap, lat, vFall };
}
function planCage100() {
  const gapW = CAGE_GAP_W, redW = CAGE_RED_W, dy = cageRowDy(), fall = CAGE_FALL, n = CAGE_ROWS;
  for (let attempt = 0; attempt < 32; attempt++) {
    const gaps = [];
    let g = ri(0, COLS - gapW);
    gaps.push(g);
    for (let r = 1; r < n; r++) {
      const opts = [];
      if (g - 1 >= 0) opts.push(g - 1);
      if (g + 1 <= COLS - gapW) opts.push(g + 1);
      if (!opts.length) break;
      g = opts[ri(0, opts.length - 1)];
      gaps.push(g);
    }
    if (gaps.length !== n) continue;
    const levRow = 2, gMid = gaps[levRow], gPrev = gaps[levRow - 1];
    const overlap = [];
    for (let c = gMid; c < gMid + gapW; c++) if (c >= gPrev && c < gPrev + gapW) overlap.push(c);
    if (!overlap.length) continue;
    const levCol = overlap[ri(0, overlap.length - 1)];
    const traps = [];
    const maybeTrap = (row) => {
      const g0 = gaps[row], spots = [];
      for (let c = 0; c < COLS; c++) {
        if (c >= g0 && c < g0 + gapW) continue;
        if (c === g0 - 1 || c === g0 + gapW) continue; // cage wall stays a normal red
        spots.push(c);
      }
      if (spots.length) traps.push({ row, col: spots[ri(0, spots.length - 1)], lev: Math.random() < 0.7 ? 3 : 10 });
    };
    maybeTrap(0);
    maybeTrap(n - 1);
    const plan = { gaps, levCol, levRow, dy, fall, redW, gapW, traps, rows: n };
    const v = validateCagePlan(plan);
    if (v.ok) return Object.assign(plan, v, { gapCol: gaps[0] });
  }
  return null;
}
function spawnCage100() {
  if (!G || G.lev100) return false;
  if (G.rugWarn > 0 || G.rugPending || G.rugT < 3.5) return false;
  const plan = planCage100();
  if (!plan) return false;
  const y0 = -90, dy = plan.dy;
  for (let r = 0; r < plan.rows; r++) {
    const y = y0 - r * dy, g0 = plan.gaps[r], withLev = r === plan.levRow;
    for (let c = 0; c < COLS; c++) {
      const cx = c * CW + CW / 2, inGap = c >= g0 && c < g0 + plan.gapW;
      const trap = (plan.traps || []).find(t => t.row === r && t.col === c);
      if (withLev && c === plan.levCol) addCand('g', cx, y, { lev: 100, cage: true, fall: plan.fall, w: 32, h: 64 });
      else if (!inGap) {
        const extra = { w: plan.redW, h: 40, cage: true, wickUp: 8, wickDn: 10, fall: plan.fall };
        if (trap) { extra.lev = trap.lev; extra.h = 50; }
        addCand('r', cx, y, extra);
      }
    }
  }
  G.gapCol = plan.gaps[plan.rows - 1];
  G.lev100 = true; G.cageGaps = plan.gaps.slice();
  const transit = (90 + (plan.rows - 1) * plan.dy + 140) / Math.max(80, planFallSpeed() * plan.fall) + 0.5;
  G.cageUntil = G.t + transit;
  G.spawnT = Math.max(0.8, transit * 0.4);
  if (G.rugT < transit + 2) G.rugT = transit + 2;
  return plan;
}

// 10x green flanked by reds, with a 2-col reachable gap. Slightly faster fall.
function spawn10x() {
  const gapW = 2, redW = 22, need = pathNeed();
  const opts = [];
  for (let g0 = 0; g0 <= COLS - gapW; g0++) if (laneClearance(g0, gapW, redW) >= need) opts.push(g0);
  if (!opts.length) return false;
  const g0 = opts[ri(0, opts.length - 1)];
  const tenCol = g0 + (Math.random() < 0.5 ? 0 : 1);
  for (let c = 0; c < COLS; c++) {
    const cx = c * CW + CW / 2, inGap = c >= g0 && c < g0 + gapW;
    if (c === tenCol) addCand('g', cx, -70, { lev: 10, fall: 1.16, w: 30, h: 54 });
    else if (!inGap) addCand('r', cx, -70, { w: redW, h: 40, wickUp: 8, wickDn: 10 });
  }
  G.gapCol = g0;
  return { gapCol: g0, tenCol, clearance: laneClearance(g0, gapW, redW), need };
}

function spawnRow(rug) {
  const gapW = rug ? (G.t > 90 ? 1 : 2) : (G.t < 36 ? 3 : 2);
  if (rug) {
    G.gapCol = G.rugGap;
    const g0 = G.gapCol;
    for (let c = 0; c < COLS; c++) {
      const inGap = c >= g0 && c < g0 + gapW, cx = c * CW + CW / 2;
      if (!inGap) addCand('rug', cx, -50);
      else if (c === g0) addCand('whale', cx + (gapW > 1 ? CW / 2 : 0), -60);
    }
    return;
  }
  if (G.cageUntil && G.t < G.cageUntil) return;
  const mu = momUnit();
  // Rising markets slightly boost green leverage; falling markets slightly boost red traps.
  const p3 = LEV_P3 * (1 + 0.35 * mu);
  const p10 = (G.t > 12 ? LEV_P10 : 0) * (1 + 0.35 * mu);
  const pTrap = LEV_PTRAP * (1 - 0.35 * mu);
  if (lev100Ready() && spawnCage100()) return;
  if (Math.random() < p10 && spawn10x()) { G.trapCD = 2; return; }

  G.gapCol = clamp(G.gapCol + ri(-2, 2), 0, COLS - gapW);
  const g0 = G.gapCol, pr = pRed();
  for (let c = 0; c < COLS; c++) {
    const inGap = c >= g0 && c < g0 + gapW, cx = c * CW + CW / 2;
    const r = Math.random(), jx = cx + rand(-9, 9);
    if (!inGap) {
      if (r < pr) addCand(G.bull > 0 ? 'g' : 'r', jx, -50 - rand(0, 20), G.bull > 0 ? { bullG: true } : null);
      else if (r < pr + 0.13) addCand('g', jx, -50 - rand(0, 20));
    } else if (r < 0.55) {
      const q = Math.random();
      if (q < 0.035 && !G.shield) addCand('dia', jx, -50);
      else if (q < 0.07 && G.t > 15) addCand('whale', jx, -60);
      else addCand('g', jx, -50 - rand(0, 20));
    }
  }
  // Exactly one 3x attempt per normal row (easy: no extra reds), rate p3 after momentum.
  if (Math.random() < p3) {
    const greens = G.cands.filter(k => k.type === 'g' && !k.lev && k.y < 0);
    if (greens.length) { const t = greens[ri(0, greens.length - 1)]; t.lev = 3; t.w = 28; t.h = 48; }
  }
  // Red leveraged traps: random column, never inside the travel gap, never on a green-lev row cluster
  if ((G.trapCD || 0) <= 0 && Math.random() < pTrap) {
    const spots = [];
    for (let c = 0; c < COLS; c++) {
      if (c >= g0 && c < g0 + gapW) continue;
      const cx = c * CW + CW / 2;
      const taken = G.cands.find(k => Math.abs(k.x - cx) < CW * 0.4 && k.y < 0);
      if (taken && (taken.lev || taken.type === 'dia' || taken.type === 'whale' || taken.type === 'g')) continue;
      spots.push({ c, cx, taken });
    }
    if (spots.length) {
      const spt = spots[ri(0, spots.length - 1)];
      const lev = pickTrapLev();
      if (spt.taken && spt.taken.type === 'r') { spt.taken.lev = lev; spt.taken.y = Math.min(spt.taken.y, -110); spt.taken.w = lev >= 100 ? 32 : 28; spt.taken.h = lev >= 100 ? 60 : 50; }
      else addCand('r', spt.cx, lev >= 100 ? -140 : -110, { lev, fall: lev >= 10 ? 1.05 : 1 });
      G.trapCD = 2;
    }
  } else if (G.trapCD > 0) G.trapCD--;
  tryArmLiq();
}

/* ───────────────────────── liquidation candles ─────────────────────────
   A 'liq' candle is NOT the 100x red trap (that only zeroes leverage and costs a life).
   Touching one ends the round at once: all lives gone, leverage 0, payout 0, the full stake is lost.
   The diamond shield and hit invuln do not block it — cashing out before contact still keeps the winnings.
   Fairness: a 0.7–1.0s column telegraph, a minimum post-appear travel time, and never in the only
   escape lane of a rug wall or a 100x cage path. */
const LIQ_MARKER = 'LIQ-CANDLES-v1';
const LIQ_T0 = 6;                 // grace period (s) before the first liquidation can be armed
const LIQ_CD = 2.7;               // min seconds between warnings
const LIQ_WARN_MIN = 0.70, LIQ_WARN_MAX = 1.00;
const LIQ_MIN_TRAVEL = 0.95;      // min seconds from appear-y to the rocket, given current fall speed
let LIQ_P0 = 0.18;              // base per-row chance; scaled by time, greed (rm) and falling momentum (retuned 0.22→0.08 with the long/short pick: the wrong-call loss now supplies the other half of the 50/50)
const LIQ_HOME_RM = 20 * GREEN_UNIT;          // drift starts at ≈20 greens (2.0x)            // slight horizontal drift toward the player starts here
const LIQ_HOME_SPD = 24;          // max drift, px/s (does not fully track)
const LIQ_HOME_MAX = 40;          // total drift cap, px (under one column)
const LIQ_SEQ = 1.55;             // "LIQUIDATED" crash sequence before the pack reveal
const LIQ_MAX_LIVE = 1;           // at most one live liq candle (plus one pending warning)

function liqTimeF() { return 0.50 + 0.50 * clamp(((G && G.t) || 0) - LIQ_T0, 0, 28) / 28; }
function liqGreedF() { return 0.60 + 0.80 * clamp(((G && G.rm) || 0) / (20 * GREEN_UNIT), 0, 1); }
function liqFallF() { return 1 + 0.40 * Math.max(0, -momUnit()); }
function liqChance() {
  if (!G || G.t < LIQ_T0) return 0;
  if (G.calmPh && G.calmPh !== 'none') return 0;
  if (G.t > G.nextCalm - CALM_LIQ_LEAD) return 0;   // no liquidation telegraph may reach into a safe zone
  if ((G.liqCD || 0) > 0) return 0;
  if ((G.liqWarns && G.liqWarns.length) || G.cands.filter(c => c.type === 'liq' && !c.dead).length >= LIQ_MAX_LIVE) return 0;
  return clamp(LIQ_P0 * liqTimeF() * liqGreedF() * liqFallF(), 0, 0.45);
}
function liqForbiddenCols() {
  const bad = new Set();
  const rugUp = !!(G.rugWarn > 0 || G.rugPending || G.cands.some(c => c.type === 'rug' && !c.dead));
  if (rugUp) {
    const gw = G.t > 90 ? 1 : 2, g0 = G.rugGap;
    for (let c = g0; c < g0 + gw && c < COLS; c++) bad.add(c);
  }
  if (G.cageUntil && G.t < G.cageUntil && G.cageGaps) {
    const gw = CAGE_GAP_W;
    for (const g of G.cageGaps) for (let c = g; c < g + gw && c < COLS; c++) bad.add(c);
  }
  return bad;
}
function liqColFree(col) {
  const x = col * CW + CW / 2;
  return !G.cands.some(k => k.type === 'liq' && !k.dead && Math.abs(k.x - x) < CW * 0.45)
    && !(G.liqWarns || []).some(w => w.col === col);
}
function pickLiqCol() {
  const bad = liqForbiddenCols();
  const opts = [];
  for (let c = 0; c < COLS; c++) if (!bad.has(c) && liqColFree(c)) opts.push(c);
  if (!opts.length) return -1;
  const pcol = clamp(Math.floor(G.px / CW), 0, COLS - 1);
  const bias = 0.22 + 0.28 * clamp(G.rm / (40 * GREEN_UNIT), 0, 1);
  if (opts.includes(pcol) && Math.random() < bias) return pcol;
  return opts[ri(0, opts.length - 1)];
}
function liqAppearY() {
  const v = Math.max(80, speed() * 1);
  return Math.min(-70, PY - LIQ_MIN_TRAVEL * v - 30);
}
function armLiqWarn(col) {
  if (col == null || col < 0) col = pickLiqCol();
  if (col < 0) return null;
  const dur = LIQ_WARN_MIN + Math.random() * (LIQ_WARN_MAX - LIQ_WARN_MIN);
  const w = { col, x: col * CW + CW / 2, t: 0, dur, born: G.t };
  (G.liqWarns = G.liqWarns || []).push(w);
  G.liqCD = LIQ_CD;
  sfx.liqWarn();
  return w;
}
function spawnLiqAt(col, y) {
  const cx = col * CW + CW / 2;
  return addCand('liq', cx, y == null ? liqAppearY() : y, {
    w: 34, h: 70, wickUp: 16, wickDn: 18, fall: 1, x0: cx, home: 0, liq: true
  });
}
function releaseLiq(w) {
  if (liqForbiddenCols().has(w.col)) return null;          // column became the only escape lane while the warning was up
  return spawnLiqAt(w.col, liqAppearY());
}
function tickLiqWarns(dt) {
  if (G.liqCD > 0) G.liqCD = Math.max(0, G.liqCD - dt);
  const keep = [];
  for (const w of (G.liqWarns || [])) {
    w.t += dt;
    if (w.t >= w.dur) releaseLiq(w);
    else keep.push(w);
  }
  G.liqWarns = keep;
}
function tryArmLiq() {
  if (Math.random() < liqChance()) armLiqWarn();
}
function steerLiq(c, dt) {
  if (!(G.rm >= LIQ_HOME_RM) || !c || c.dead) return;
  const max = LIQ_HOME_SPD * clamp(0.4 + (G.rm - LIQ_HOME_RM) / (60 * GREEN_UNIT), 0.4, 1);
  const vx = clamp((G.px - c.x) * 1.15, -max, max);
  const next = c.x + vx * dt, origin = c.x0 != null ? c.x0 : c.x;
  if (Math.abs(next - origin) <= LIQ_HOME_MAX) { c.home = (c.home || 0) + (next - c.x); c.x = next; }
}

function beginLiq(c) {
  if (state !== 'play') return;
  if (c) c.dead = true;
  G.lives = 0; G.rm = 0; G.liqs = (G.liqs || 0) + 1; G.liqKill = true;
  G.exploded = false; G.liqBits = []; G.liqCracks = [];
  const cx = G.px, cy = PY;
  for (let i = 0; i < 7; i++) {
    const a = rand(-0.4, 3.54), len = rand(70, 280);
    const pts = [{ x: cx, y: cy }];
    let x = cx, y = cy, ang = a;
    for (let k = 0; k < 7; k++) {
      ang += rand(-0.55, 0.55); x += Math.cos(ang) * len / 7; y += Math.sin(ang) * len / 7;
      pts.push({ x, y });
    }
    G.liqCracks.push(pts);
  }
  A.musicOn = false;
  sfx.liqKill();
  G.bannerT = 0;
  flash('#ff1030', 1);
  shake(42);
  burst(G.px, PY, '#ff1030', 48, 420, 1.1, 5);
  burst(G.px, PY, GOLD, 28, 360, 0.9, 4);
  burst(G.px, PY, '#fff', 16, 280, 0.7, 3);
  try { navigator.vibrate && navigator.vibrate([80, 40, 80, 40, 140]); } catch (e) {}
  G.cands = (G.cands || []).filter(k => !k.dead);
  G.liqWarns = [];
  if (G.liqFast) { endRound('liq'); return; }
  state = 'liqseq'; G.liqSeqT = 0;
}
function updateLiqSeq(dt) {
  if (PF.modal) dt = 0;
  G.liqSeqT = (G.liqSeqT || 0) + dt;
  const k = clamp(G.liqSeqT / LIQ_SEQ, 0, 1);
  G.shake = Math.max(G.shake, 22 * (1 - k));
  G.shake = Math.max(0, G.shake - dt * 18);
  G.flash = 0.85 * (1 - k) + 0.15 * Math.abs(Math.sin(G.liqSeqT * 18));
  G.flashCol = (Math.floor(G.liqSeqT * 14) % 2) ? '#ff1030' : '#140000';
  G.banner = ''; G.bannerT = 0;
  if (!G.exploded && G.liqSeqT > 0.12) {
    G.exploded = true;
    for (let i = 0; i < 14; i++) {
      const a = rand(0, 6.283), s = rand(80, 320);
      G.liqBits.push({ x: G.px, y: PY, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 80, rot: rand(0, 6), vr: rand(-14, 14), life: 1.2, col: i % 3 ? '#ff3b5c' : '#ffd24a', w: rand(5, 13), h: rand(4, 10) });
    }
    burst(G.px, PY, '#ff6a1a', 40, 480, 1.0, 6);
    sfx.liqBoom();
  }
  for (const b of (G.liqBits || [])) { b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 380 * dt; b.rot += b.vr * dt; b.life -= dt; }
  G.liqBits = (G.liqBits || []).filter(b => b.life > 0);
  updateFx(dt);
  if (G.liqSeqT >= (G.liqFast ? 0 : LIQ_SEQ)) endRound('liq');
}
function skipLiqSeq() { if (state === 'liqseq') { G.liqFast = true; endRound('liq'); } }
function drawSkull(x, y, s, col) {
  s = s || 1; col = col || '#fff';
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.fillStyle = col;
  ctx.beginPath(); ctx.arc(0, -2, 8, Math.PI, 0); ctx.lineTo(7, 6); ctx.lineTo(-7, 6); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#140000';
  ctx.beginPath(); ctx.arc(-3.2, -1.5, 2.3, 0, 6.283); ctx.fill();
  ctx.beginPath(); ctx.arc(3.2, -1.5, 2.3, 0, 6.283); ctx.fill();
  ctx.beginPath(); ctx.moveTo(0, 0.4); ctx.lineTo(1.5, 3.4); ctx.lineTo(-1.5, 3.4); ctx.closePath(); ctx.fill();
  ctx.fillRect(-5, 6, 10, 3.2);
  ctx.fillStyle = col;
  for (let i = 0; i < 3; i++) ctx.fillRect(-4 + i * 3, 6.3, 1.6, 2.6);
  ctx.restore();
}
function drawLiqWarns() {
  for (const w of (G.liqWarns || [])) {
    const a = 0.45 + 0.55 * Math.abs(Math.sin(time * 12 + w.col));
    const x = w.x, ww = CW - 4;
    ctx.save();
    ctx.fillStyle = 'rgba(255,16,32,' + (a * 0.22) + ')'; ctx.fillRect(x - ww / 2, 0, ww, H);
    ctx.strokeStyle = 'rgba(255,40,50,' + a + ')'; ctx.lineWidth = 2; ctx.setLineDash([6, 5]);
    ctx.strokeRect(x - ww / 2, 1, ww, H - 2); ctx.setLineDash([]);
    ctx.globalAlpha = a;
    drawSkull(x, 118, 1.5, '#fff');
    text('LIQ', x, 148, 16, '#ff3b5c', 'center', 800, true);
    ctx.strokeStyle = '#ff3b5c'; ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const y = 162 + i * 16 + (time * 50) % 16;
      ctx.beginPath(); ctx.moveTo(x - 8, y); ctx.lineTo(x, y + 8); ctx.lineTo(x + 8, y); ctx.stroke();
    }
    ctx.restore();
  }
}
function drawLiqSeq() {
  const t = G.liqSeqT || 0, k = clamp(t / LIQ_SEQ, 0, 1);
  // screen cracks
  ctx.save(); ctx.strokeStyle = 'rgba(255,230,230,' + (0.9 - k * 0.4) + ')'; ctx.lineWidth = 1.6;
  ctx.shadowColor = '#ff1030'; ctx.shadowBlur = 8;
  for (const pts of (G.liqCracks || [])) {
    ctx.beginPath();
    pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.stroke();
  }
  ctx.shadowBlur = 0;
  // fragments of the rocket
  for (const b of (G.liqBits || [])) {
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot); ctx.globalAlpha = clamp(b.life / 0.6, 0, 1);
    ctx.fillStyle = b.col; ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); ctx.restore();
  }
  ctx.restore();
  const pulse = 1 + Math.sin(t * 20) * 0.08;
  ctx.save(); ctx.translate(W / 2, 300); ctx.scale(pulse, pulse);
  text('LIQUIDATED', 0, 0, 48, RED); ctx.restore();
  text('STAKE LOST', W / 2, 340, 16, GOLD, 'center', 800, true);
}

function simRound(ai, opts) {
  opts = opts || {}; ai = ai || {};
  const dt = opts.dt || 1 / 30, maxT = opts.maxT || (TIME_LIMIT + 2);
  const prevBal = bank.bal;
  let px = 0, lastPx = -1; const vol = opts.vol != null ? opts.vol : 0.0003;   // fractional price σ per √second of play (≈ a lively crypto minute)
  if (opts.walk !== false) {
    px = opts.p0 || (FEED.mock && !FEED.offline && FEED.price > 0 ? FEED.price : 46000);
    if (!FEED.mock || FEED.offline || !(FEED.price > 0)) feedMock([{ p: px, at: 0 }]);
    feedApplyPrice(px, Date.now(), FEED.coin);
  }
  enterPick(); BET.pick = opts.pick === 'short' ? 'short' : opts.pick === 'long' ? 'long' : (Math.random() < 0.5 ? 'long' : 'short');
  enterBet(); setStake(opts.stake || 100); startRound();
  if (opts.fastLiq !== false) G.liqFast = true;
  if (opts.seedFeed) { /* caller may have mocked the feed already */ }
  let tAcc = 0;
  const delay = ai.reactMs || 0;
  const q = [];
  while (state === 'play' || state === 'liqseq') {
    if (state === 'play' && ai.act) {
      const decision = ai.act(window.__pd) || {};
      if (delay <= 0) {
        if (decision.target != null) G.target = clamp(decision.target, PR + 2, W - PR - 2);
        if (decision.cash) cashOut();
      } else {
        q.push({ at: tAcc + delay, d: decision });
      }
    }
    if (delay > 0) {
      while (q.length && q[0].at <= tAcc) {
        const d = q.shift().d;
        if (state === 'play') {
          if (d.target != null) G.target = clamp(d.target, PR + 2, W - PR - 2);
          if (d.cash) cashOut();
        }
      }
    }
    if (px > 0 && tAcc - lastPx >= 0.2 && state === 'play') { lastPx = tAcc; const z = Math.sqrt(-2 * Math.log(Math.random() || 1e-9)) * Math.cos(6.283185 * Math.random()); px = Math.max(0.01, +(px * Math.exp(vol * Math.sqrt(0.2) * z)).toFixed(px >= 1000 ? 2 : 4)); feedApplyPrice(px, Date.now(), FEED.coin); }
    if (state === 'play') update(dt);
    else if (state === 'liqseq') updateLiqSeq(dt);
    tAcc += dt;
    if (tAcc > maxT) break;
  }
  if (state === 'liqseq') endRound('liq');
  return {
    reason: G.reason, final: G.final, payout: G.payout, net: G.net, stake: G.stake, pick: G.pick, pickRes: G.pickRes, pct: G.pct, cpct: G.cpct, levPct: G.levPct, calms: G.calmN,
    t: +G.t.toFixed(2), lives: G.lives, peak: +G.peakM.toFixed(2), liq: G.reason === 'liq',
    bal: bank.bal, caught: G.caught, prevBal, rm: +G.final.toFixed(3),
    win: G.payout > G.stake, loss: G.payout < G.stake, even: G.payout === G.stake, hitCap: !!G.hitCap
  };
}

/* ───────────────────────── effects ───────────────────────── */
function burst(x, y, col, n, spd = 160, life = 0.6, size = 3) {
  for (let i = 0; i < n; i++) { const a = rand(0, 6.283), s = rand(0.3, 1) * spd;
    G.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 30, life: rand(0.4, 1) * life, max: life, col, size: rand(size * 0.5, size * 1.4) }); }
}
function floatText(txt, x, y, col = '#fff', size = 16) { G.texts.push({ txt, x, y, col, size, t: 0, life: 0.9 }); }
function shake(v) { G.shake = Math.max(G.shake, v); }
function flash(col, v) { G.flash = v; G.flashCol = col; }
const atCap = () => !!(G && G.rm >= lifeCap() - 1e-9);
function addMult(d, x, y, col, label) {
  if (state !== 'play') return;
  const cap = lifeCap(), was = G.rm;
  if (d > 0 && was >= cap - 1e-9) {   // already pinned: greens and boosts can't push higher; play continues
    G.rm = cap; G.peakM = Math.max(G.peakM, G.rm); G.hitCap = true;
    floatText('MAX LEV', x, y, GOLD, 14);
    return;
  }
  G.rm = clamp(G.rm + d, 0, cap); G.peakM = Math.max(G.peakM, G.rm);
  floatText((label ? label + ' ' : '') + (d >= 0 ? '+' : '−') + fmtUnits(Math.abs(d)) + 'x', x, y, col || '#fff', label ? 14 : 16);
  if (d > 0 && G.rm >= cap - 1e-9) {   // just reached the cap: pin it, do not auto cash out
    G.hitCap = true; G.capFlash = 1.6;
    banner('MAX LEV', 1.6);
    floatText('CAPPED', x, y - 22, GOLD, 18);
    sfx.best();
  }
}

/* ───────────────────────── update ───────────────────────── */
function hit(c) {
  if (c && c.type === 'liq') { beginLiq(c); return; }
  if (G.invuln > 0) return;
  c.dead = true; burst(c.x, c.y, RED, 36, 340, 0.9, 4.5);
  if (G.shield) { G.shield = false; G.shieldSaves++; G.invuln = 0.9; sfx.shield(); shake(7); flash(CYAN, 0.25); floatText('SHIELD BROKEN', G.px, PY - 40, CYAN, 15); burst(G.px, PY, CYAN, 18, 220); return; }
  const before = G.rm, lev = c.lev || 0;
  if (lev) G.trapsHit++; else G.redsHit++;
  if (lev >= 100) G.liqs++;
  const loss = lev ? trapLoss(lev, before) : redLoss(before);
  const liq = lev >= 100;
  G.lives--; G.invuln = 1.45; G.hitstop = liq ? 0.22 : 0.14; shake(liq ? 36 : (lev ? 32 : 28)); flash(RED, liq ? 0.95 : 0.75);
  if (liq) sfx.liq(); else if (lev) sfx.trapHit(); else sfx.hit();
  let next = Math.max(0, before - loss);
  if (liq) next = 0;
  const cap = lifeCap();
  let clamped = false;
  if (G.lives > 0 && next > cap) { next = cap; clamped = true; }   // life loss drops the cap; do not auto cash out
  G.crashFrom = before; G.crashDur = liq ? 0.85 : 0.6; G.crashT = G.crashDur; G.rm = next;
  if (liq) { banner('LIQUIDATED', 1.8); floatText('LIQUIDATED', G.px, PY - 72, RED, 26); }
  else floatText((lev ? ('TRAP ' + lev + 'x −') : 'RED −') + fmtUnits(before - next) + 'x', c.x, PY - 64, RED, lev ? 20 : 18);
  if (clamped) {
    G.capFlash = 1.6;
    banner('MAX DROPPED TO ' + cap + 'x', 1.6);
    floatText('MAX ' + cap + 'x', G.px, PY - 88, GOLD, 18);
  }
  if (G.streak >= 5) floatText('STREAK LOST', G.px, PY - 40, RED, 15);
  G.streak = 0; if (navigator.vibrate) try { navigator.vibrate(80); } catch (e) { }
  burst(G.px, PY, GOLD, 22, 280);
  if (G.lives <= 0) endRound('dead');
}
function gameOver(closed) { endRound(closed ? 'closed' : 'dead'); }
// Settle the round: payout = stake + stake × (leverage × %move) goes back into the bankroll (stake was deducted at the start).
function endRound(reason) {
  if (state !== 'play' && state !== 'liqseq') return;
  if (reason === 'liq') { G.lives = 0; G.rm = 0; G.liqKill = true; }
  state = 'over'; overT = 0; G.reason = reason; G.closed = reason === 'closed'; G.bannerT = 0; G.rugWarn = 0; G.cashArm = 0; A.musicOn = false; G.calmPh = 'none';
  const m = reason === 'liq' ? 0 : clamp(G.rm, 0, M_CAP); G.final = m;   // liquidation wipes the payout; other deaths settle with the leverage they still hold
  G.closeInfo = { p: priceNow(), ts: Date.now() }; G.path.p.push(G.closeInfo.p); G.path.m.push(G.rm);   // CLOSE price + time
  if (G.open && !(G.open.p > 0)) G.open = { p: null, coin: G.open.coin, ts: G.open.ts };
  const j = G.open ? judgePick(G.open.p, (G.open.coin && G.open.coin !== FEED.coin) ? null : G.closeInfo.p, G.pick) : { state: 'void', pct: null };
  const sp = settlePayout(G.stake, m, j, reason === 'liq');
  G.pickRes = j.state; G.pct = j.pct; G.cpct = j.cpct; G.levPct = sp.levPct;
  if (G.practice) { G.payout = 0; G.net = 0; }
  else {
    G.payout = sp.pay; G.net = round2(G.payout - G.stake);
    if (G.day !== utcDay()) { G.rolled = true; checkDay(); G.payout = 0; G.net = -G.stake; }   // 00:00 UTC passed mid-round: round isn't counted
    else {
      bank.bal = Math.min(BANK_CAP, round2(bank.bal + G.payout)); if (bank.bal < 1) bank.bal = 0; G.capped = bank.bal >= BANK_CAP;
      bank.rounds++; bank.peak = Math.max(bank.peak || 0, bank.bal); bankSave();
    }
  }
  G.balAfter = bank.bal;
  if (reason === 'max' || G.net > 0) sfx.best(); else sfx.over();
  if (m > best) { best = m; newBest = true; try { localStorage.setItem(LS_BEST, String(best)); } catch (e) { } }
  cardsAtRoundEnd();
  PF.flushQueued = !!(PF.ogp && !G.practice);          // submit AFTER the pack reveal so the SDK modal never collides with the animation
}
function cashOut() { if (state === 'play') endRound('cash'); }
function cashPress() { if (state === 'play') cashOut(); }   // ONE click/tap/key: no confirm, no hold. (Too late once the liquidation sequence began.)
function collect(c) {
  c.dead = true;
  if (c.type === 'dia') { G.shield = true; G.dias++; sfx.gem(); burst(c.x, c.y, CYAN, 20, 200); floatText('DIAMOND HANDS', c.x, c.y - 20, CYAN, 15); flash(CYAN, 0.15); return; }
  G.streak++; G.caught++; G.bestStreak = Math.max(G.bestStreak, G.streak);
  const gf = gainF();
  if (c.lev && c.type === 'g') {
    if (G.lg[c.lev] != null) G.lg[c.lev]++;
    const d = levGain(c.lev);
    sfx.lev(c.lev); shake(c.lev >= 100 ? 12 : c.lev >= 10 ? 8 : 5);
    flash(c.lev >= 100 ? GOLD : GREEN, c.lev >= 100 ? 0.4 : 0.22);
    burst(c.x, c.y, c.lev >= 100 ? GOLD : GREEN, c.lev >= 100 ? 42 : 24, 320, 0.9, 4);
    banner(c.lev + 'x BOOST!', c.lev >= 100 ? 1.8 : 1.3);
    floatText(c.lev + 'x BOOST!', c.x, c.y - 28, c.lev >= 100 ? GOLD : GREEN, c.lev >= 100 ? 26 : 20);
    addMult(d, c.x, c.y - 50, c.lev >= 100 ? GOLD : GREEN);
  } else if (c.type === 'whale') { addMult(growth(M_WHALE, M_WHALE_PCT), c.x, c.y - 20, GOLD, 'WHALE'); sfx.whale(); burst(c.x, c.y, GOLD, 30, 280, 0.8, 4); shake(6); flash(GOLD, 0.15); }
  else { addMult(growth(M_GREEN, M_GREEN_PCT), c.x, c.y - 16, GREEN); sfx.catch(G.streak - 1); burst(c.x, c.y, GREEN, 10, 150); }
  if (state !== 'play') return;
  if (G.streak > 0 && G.streak % 5 === 0) { floatText('GAIN ×' + gainF().toFixed(2).replace(/0$/, ''), G.px, PY - 56, GOLD, 18); shake(3); }
  if (G.streak >= G.bullNext && G.bull <= 0) { G.bull = 8; G.bullNext += 25; G.bullCount++; banner('BULL RUN!  gains 2x', 1.4); sfx.bull(); flash(GREEN, 0.3); shake(8); addMult(M_BULLSTART + G.rm * M_BULL_PCT, G.px, PY - 80, GREEN, 'BULL RUN');
    for (const k of G.cands) if (k.type === 'r') { k.type = 'g'; k.bullG = true; k.lev = 0; burst(k.x, k.y, GREEN, 6, 120); } }
}
// SAFE ZONE: every CALM_EVERY seconds of play spawning stops, the field empties, and a CALM_DUR band with no candles of any kind
// (no reds, liquidations or leverage) lets the player cash out or check price / points / leverage. Warnings are cleared first.
const calmHold = () => !!G && (G.calmPh === 'pre' || G.calmPh === 'on');
function fieldClear() { return !G.cands.some(c => !c.dead && c.y < H + 70) && !(G.rugWarn > 0) && !G.rugPending && !(G.liqWarns && G.liqWarns.length); }
function updateCalm(dt) {
  if (G.calmPh === 'none') {
    if (G.t >= G.nextCalm && G.t < TIME_LIMIT - 10) { G.calmPh = 'pre'; G.calmT = 0; banner('SAFE ZONE INCOMING', 1.4); }
  } else if (G.calmPh === 'pre') {
    G.calmT += dt; G.liqWarns = []; G.liqCD = Math.max(G.liqCD || 0, 5);
    if (G.rugWarn <= 0 && fieldClear()) { G.calmPh = 'on'; G.calmT = CALM_DUR; G.calmN++; G.calmStartT = G.t; G.cands = []; sfx.gem(); }
  } else if (G.calmPh === 'on') {
    G.calmT -= dt; G.liqWarns = [];
    if (G.calmT <= 0) {
      G.calmPh = 'none'; G.calmT = 0; G.nextCalm += CALM_EVERY;
      G.spawnT = 0.25; G.rugT = Math.max(G.rugT, 10); G.liqCD = Math.max(G.liqCD || 0, 3);
      banner('GO!', 0.9); sfx.start();
    }
  }
}
function update(dt) {
  G.t += dt;
  if (G.t >= TIME_LIMIT) { G.t = TIME_LIMIT; endRound('closed'); return; }
  if (G.hitstop > 0) { G.hitstop -= dt; dt = 0; }
  G.cashArm = Math.max(0, G.cashArm - dt);
  G.capFlash = Math.max(0, (G.capFlash || 0) - dt);
  G.capUp = Math.max(0, (G.capUp || 0) - dt);
  G.crashT = Math.max(0, (G.crashT || 0) - dt);
  if (G.open && !(G.open.p > 0) && G.t < 6) { const pp = priceNow(); if (pp) { G.open.p = pp; G.open.coin = FEED.coin; G.open.ts = Date.now(); G.open.late = true; if (G.path.p.length) G.path.p[0] = pp; } }   // feed came up just after launch
  updateCalm(dt);
  if (G.bull <= 0 && G.calmPh !== 'on' && !atCap()) G.rm = Math.max(0, G.rm - M_DRAIN * dt);      // slow time drain (paused in a safe zone, and pinned at the life cap)
  tickSpeedF(dt);
  if (G.speedF > G.maxSpeed) G.maxSpeed = G.speedF;
  G.pathT += dt; if (G.pathT >= 0.5) { G.pathT = 0; G.path.p.push(priceNow()); G.path.m.push(G.rm); }
  const sp = speed();
  // player — follow tightness scales modestly with game speed so zig-zags stay reachable
  G.target = clamp(G.target, PR + 2, W - PR - 2);
  const old = G.px; G.px = lerp(G.px, G.target, Math.min(1, dt * 22 * moveBoost())); G.vx = (G.px - old) / Math.max(dt, 1e-4);
  G.invuln = Math.max(0, G.invuln - dt);
  if (G.bull > 0) { G.bull -= dt; if (G.bull <= 0) { G.bull = 0; for (const k of G.cands) if (k.bullG) k.bullG = false;
    if (G.lives < 3) { G.lives++; G.capUp = 1.0; floatText('+1 LIFE', G.px, PY - 40, '#ff7aa2', 16); floatText('MAX ' + lifeCap() + 'x', G.px, PY - 62, GOLD, 14); sfx.gem(); } banner('BULL RUN OVER', 1); } }
  // spawning
  if (G.rugWarn > 0) {
    G.rugWarn -= dt;
    if (G.rugWarn <= 0) { spawnRow(true); G.rugPending = true; G.spawnT = rowInterval() * 2.2; shake(5); }
  } else {
    G.spawnT -= dt; G.rugT -= dt;
    if (calmHold()) { /* SAFE ZONE: nothing new spawns */ }
    else if (G.rugT <= 0 && G.t > 12 && !(G.cageUntil && G.t < G.cageUntil)) { G.rugT = rand(16, 22); G.rugGap = clamp(G.gapCol + ri(-2, 2), 0, COLS - (G.t > 90 ? 1 : 2)); G.rugWarn = 1.15; sfx.warn(); banner('RUG PULL INCOMING!', 1.4); flash(RED, 0.2); }
    else if (G.spawnT <= 0) { spawnRow(false); G.spawnT += rowInterval(); }
  }
  tickLiqWarns(dt);
  // candles
  for (const c of G.cands) {
    c.y += sp * dt * (c.fall || 1);
    if (c.type === 'liq') steerLiq(c, dt);
    const green = isGreen(c);
    const dx = Math.abs(c.x - G.px), dy = Math.abs(c.y - PY);
    // Hitbox = body + a small margin. Upper/lower wicks are visual only and never punish or reward.
    const hw = c.w / 2 + PR * 0.78;
    const hh = c.type === 'dia' ? c.h / 2 + PR : c.h / 2 + PR * 0.6;
    if (!c.dead && dx < hw && dy < hh) {
      if (green) collect(c); else if (c.type !== 'whale') hit(c);
    } else if (!c.dead && !green && !c.near && dx < hw + 11 && dx >= hw && dy < c.h / 2 + PR) {
      c.near = true; G.dodged++; addMult(M_CLOSE, c.x, PY - 30, '#ffb3c1', 'CLOSE'); sfx.near();
    }
    if (!c.dead && c.y > PY + 60 && !c.passed) {
      c.passed = true;
      if (c.type === 'r' && c.lev) G.trapsDodged++;
      if (c.type === 'liq') G.liqDodged = (G.liqDodged || 0) + 1;
      if (c.type === 'g' && !c.bullG && G.bull <= 0 && c.y > PY + 60) { if (c.lev) floatText('MISSED ' + c.lev + 'x', c.x, PY + 28, '#ffffffcc', 14); if (G.streak >= 3) { floatText('MISS -2', c.x, PY + 44, '#ffffffaa', 12); sfx.miss(); } G.streak = Math.max(0, G.streak - 2); }
      if (c.type === 'rug' && G.rugPending) { G.rugPending = false; G.rugs++; addMult(growth(M_RUG, M_RUG_PCT), W / 2, PY - 70, GOLD, 'RUG DODGED'); sfx.rugDodged(); burst(W / 2, PY, GOLD, 24, 240); shake(4); }
    }
    if (c.y > H + 120) c.dead = true;
  }
  G.cands = G.cands.filter(c => !c.dead);
  // juice
  G.shake = Math.max(0, G.shake - dt * 40); G.flash = Math.max(0, G.flash - dt * 1.6);
  G.bannerT = Math.max(0, G.bannerT - dt);
  G.histT += dt; if (G.histT > 0.5) { G.histT = 0; G.hist.push(G.rm * 100); if (G.hist.length > 240) G.hist.shift(); }
  if (G.t % 0.04 < dt && state === 'play') G.parts.push({ x: G.px + rand(-4, 4), y: PY + 14, vx: rand(-15, 15), vy: rand(60, 120), life: 0.35, max: 0.35, col: G.bull > 0 ? GREEN : '#ff9a3c', size: rand(1.5, 3) });
  if (state === 'play') {
    for (const c of G.cands) if ((c.lev || c.type === 'liq') && !c.dead && Math.random() < (c.type === 'liq' ? 0.7 : 0.35)) {
      const col = c.type === 'liq' ? '#ff1030' : (isGreen(c) ? (c.lev >= 100 ? GOLD : GREEN) : RED);
      G.parts.push({ x: c.x + rand(-c.w / 2, c.w / 2), y: c.y + rand(-c.h / 2, c.h / 2), vx: rand(-30, 30), vy: rand(-40, 10), life: 0.35, max: 0.35, col, size: rand(1.2, 2.6) });
    }
  }
}

function updateFx(dt) {
  for (const p of G.parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; }
  G.parts = G.parts.filter(p => p.life > 0);
  for (const t of G.texts) { t.t += dt; t.y -= 38 * dt; }
  G.texts = G.texts.filter(t => t.t < t.life);
}

/* ───────────────────────── drawing ───────────────────────── */
function drawBackground(sp, dt) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  const bullMix = G.bull > 0 ? 1 : 0;
  g.addColorStop(0, bullMix ? '#06201a' : '#070b1c'); g.addColorStop(1, bullMix ? '#031410' : '#0d1226');
  ctx.fillStyle = g; ctx.fillRect(-20, -20, W + 40, H + 40);
  for (const s of bg.stars) { s.y += s.v * dt * (sp / 300); if (s.y > H) { s.y = 0; s.x = rand(0, W); } ctx.fillStyle = 'rgba(190,210,255,' + (0.25 + s.r * 0.2) + ')'; ctx.fillRect(s.x, s.y, s.r, s.r); }
  const smBg = (state === 'play' || state === 'pause') ? speedMult() : 1;
  if (smBg > 1.02) {
    const a0 = Math.min(0.32, (smBg - 1) * 0.28);
    ctx.lineWidth = 1.15;
    for (const st of bgStreaks) {
      st.y += st.v * sp * dt * 1.35;
      if (st.y - st.len > H) { st.y = -st.len; st.x = rand(8, W - 8); st.len = rand(24, 70); }
      ctx.strokeStyle = 'rgba(210,225,255,' + (a0 * st.a / 0.22) + ')';
      ctx.beginPath(); ctx.moveTo(st.x, st.y - st.len); ctx.lineTo(st.x, st.y); ctx.stroke();
    }
  }
  bg.grid = (bg.grid + sp * dt * 0.5) % 64;
  ctx.strokeStyle = 'rgba(120,150,255,0.07)'; ctx.lineWidth = 1; ctx.beginPath();
  for (let y = bg.grid; y < H; y += 64) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  for (let x = 0; x <= W; x += 60) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  ctx.stroke();
  for (const c of bg.ghosts) {
    c.y += sp * dt * c.v; if (c.y - c.h - (c.wickDn || 0) > H) { c.y = -c.h - 20; c.x = rand(0, W); c.h = rand(14, 42); c.w = rand(6, 12); c.wickUp = rand(4, 18); c.wickDn = rand(4, 18); c.up = Math.random() < 0.55; }
    const col = c.up ? 'rgba(38,166,154,0.07)' : 'rgba(239,83,80,0.07)';
    ctx.strokeStyle = col; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(c.x, c.y - c.h / 2 - (c.wickUp || 8)); ctx.lineTo(c.x, c.y + c.h / 2 + (c.wickDn || 8)); ctx.stroke();
    ctx.fillStyle = col; ctx.fillRect(c.x - c.w / 2, c.y - c.h / 2, c.w, Math.max(1, c.h));
  }
  
}
function quotePct(Q) {
  if (!Q) return null;
  if (Q.hasMomentum) return Q.smoothed;
  const a = Q.samples;
  if (!a || a.length < 2 || !(a[0].p > 0)) return null;
  return (a[a.length - 1].p - a[0].p) / a[0].p * 100;
}
function fmtAxis(p) {
  if (!(p > 0)) return '';
  if (p >= 1000) return p.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (p >= 100) return p.toFixed(1);
  return p.toFixed(p >= 10 ? 2 : 3);
}
const STRIP = { x: 8, y: 94, w: W - 16, h: 40 };
// compact mini chart at the top of the round: live price line, dashed OPEN line, LONG▲/SHORT▼ marker at the open; the side above the open is green, below red
function drawPriceChart() {
  const Q = qof(), R = STRIP;
  const op = (G && G.open && G.open.p > 0 && (!G.open.coin || G.open.coin === FEED.coin)) ? G.open.p : 0;
  ctx.fillStyle = 'rgba(6,10,20,0.78)'; rr(R.x, R.y, R.w, R.h, 8); ctx.fill();
  const bars = Q && Q.ohlc && Q.ohlc.length > 1 ? Q.ohlc : null;
  if (!bars) { text(op ? 'waiting for price feed…' : 'no live price — scored on leverage only', W / 2, R.y + R.h / 2 + 4, 10, '#7f93c9', 'center', 700, false); return; }
  const px0 = R.x + 6, px1 = R.x + R.w - 52, top = R.y + 5, bot = R.y + R.h - 5;
  let lo = Infinity, hi = -Infinity;
  for (const b of bars) { if (b.l < lo) lo = b.l; if (b.h > hi) hi = b.h; }
  if (op) { if (op < lo) lo = op; if (op > hi) hi = op; }
  const pad = (hi - lo) * 0.12 || lo * 0.0003 || 1; lo -= pad; hi += pad;
  const Y = pv => lerp(bot, top, (pv - lo) / (hi - lo));
  const n = bars.length, slots = 56, step = (px1 - px0) / slots, origin = px1 - n * step;
  const X = i => origin + step * (i + 0.5);
  const last = bars[n - 1].c, up = op ? last >= op : true;
  const vcol = !op ? '#cfd8ff' : last > op ? C_UP : last < op ? C_DN : '#cfd8ff';
  if (op) {   // washes: above the open green, below red
    const yo = clamp(Y(op), top, bot);
    ctx.fillStyle = 'rgba(38,166,154,0.12)'; ctx.fillRect(R.x + 1, R.y + 1, R.w - 2, Math.max(0, yo - R.y - 1));
    ctx.fillStyle = 'rgba(239,83,80,0.12)'; ctx.fillRect(R.x + 1, yo, R.w - 2, Math.max(0, R.y + R.h - 1 - yo));
  }
  ctx.beginPath(); for (let k = 0; k < n; k++) k ? ctx.lineTo(X(k), Y(bars[k].c)) : ctx.moveTo(X(k), Y(bars[k].c));
  ctx.strokeStyle = vcol; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.fillStyle = vcol; ctx.beginPath(); ctx.arc(X(n - 1), Y(last), 2.6, 0, 6.283); ctx.fill();
  if (op) {
    const yo = Y(op);
    ctx.strokeStyle = 'rgba(255,236,160,0.95)'; ctx.lineWidth = 1.2; ctx.setLineDash([5, 3]);
    ctx.beginPath(); ctx.moveTo(R.x + 2, yo); ctx.lineTo(R.x + R.w - 2, yo); ctx.stroke(); ctx.setLineDash([]);
    // round-start marker (where the call was made); if the open scrolled off the left edge it pins to the edge
    const t0 = G.open.ts || 0, k0 = bars.findIndex(b => b.t + 1000 > t0);
    const mx = k0 < 0 ? X(n - 1) : (k0 === 0 && bars[0].t > t0 + 1000 ? px0 : X(k0)), long = G.pick !== 'short';
    ctx.strokeStyle = 'rgba(255,236,160,0.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(mx, top - 2); ctx.lineTo(mx, bot + 2); ctx.stroke();
    ctx.fillStyle = '#ffeca0'; ctx.beginPath();
    if (long) { ctx.moveTo(mx, yo - 7); ctx.lineTo(mx - 5.5, yo + 1); ctx.lineTo(mx + 5.5, yo + 1); } else { ctx.moveTo(mx, yo + 7); ctx.lineTo(mx - 5.5, yo - 1); ctx.lineTo(mx + 5.5, yo - 1); }
    ctx.closePath(); ctx.fill();
    const tag = (long ? '▲ LONG' : '▼ SHORT'), tw = 44, tx = clamp(mx + 8, R.x + 2, px1 - tw - 2), ty = yo > R.y + R.h / 2 ? R.y + 3 : R.y + R.h - 14;
    ctx.fillStyle = 'rgba(255,236,160,0.95)'; rr(tx, ty, tw, 11, 4); ctx.fill();
    text(tag, tx + tw / 2, ty + 8.5, 8.5, '#1a1405', 'center', 900, false);
    text(fmtAxis(op), R.x + R.w - 4, yo + 3, 8, 'rgba(255,236,160,0.95)', 'right', 800, false);
  }
  const yl = Y(last), tg = fmtAxis(last), tgw = Math.max(34, tg.length * 5 + 6);
  ctx.fillStyle = vcol; rr(R.x + R.w - 4 - tgw, clamp(yl - 6, R.y + 1, R.y + R.h - 13), tgw, 12, 3); ctx.fill();
  text(tg, R.x + R.w - 7, clamp(yl - 6, R.y + 1, R.y + R.h - 13) + 9, 8.5, '#071016', 'right', 900, false);
}
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function drawCand(c) {
  const x = c.x, y = c.y;
  const wu = c.wickUp == null ? 10 : c.wickUp, wd = c.wickDn == null ? 10 : c.wickDn;
  if (c.type === 'dia') {
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(time * 3 + c.seed) * 0.18);
    ctx.strokeStyle = C_DIA; ctx.lineWidth = 1.25;
    ctx.beginPath(); ctx.moveTo(0, -15 - wu * 0.4); ctx.lineTo(0, 15 + wd * 0.4); ctx.stroke();
    ctx.fillStyle = C_DIA;
    ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(13, -4); ctx.lineTo(0, 15); ctx.lineTo(-13, -4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#b2ebf2';
    ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(13, -4); ctx.lineTo(0, -4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#00838f';
    ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(-13, -4); ctx.lineTo(0, 15); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#e0f7fa'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(13, -4); ctx.lineTo(0, 15); ctx.lineTo(-13, -4); ctx.closePath(); ctx.stroke();
    ctx.restore(); return;
  }
  if (c.type === 'liq') {
    const w = c.w, h = c.h, pulse = 0.55 + 0.45 * Math.sin(time * 11 + (c.seed || 0));
    const wu = c.wickUp || 16, wd = c.wickDn || 18;
    ctx.save();
    ctx.shadowColor = '#ff1030'; ctx.shadowBlur = 16 + pulse * 10;
    ctx.strokeStyle = '#ff1030'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y - h / 2 - wu); ctx.lineTo(x, y + h / 2 + wd); ctx.stroke();
    ctx.shadowBlur = 22;
    const grd = ctx.createLinearGradient(x, y - h / 2, x, y + h / 2);
    grd.addColorStop(0, '#3a0008'); grd.addColorStop(0.45, '#140000'); grd.addColorStop(1, '#7a0014');
    ctx.fillStyle = grd; ctx.fillRect(Math.round(x - w / 2), Math.round(y - h / 2), w, h);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#ff3b5c'; ctx.lineWidth = 2 + pulse * 1.6;
    ctx.strokeRect(Math.round(x - w / 2) - 1.5, Math.round(y - h / 2) - 1.5, w + 3, h + 3);
    ctx.fillStyle = 'rgba(255,16,32,' + (0.10 + 0.12 * pulse) + ')';
    ctx.beginPath(); ctx.arc(x, y, 28 + pulse * 10, 0, 6.283); ctx.fill();
    drawSkull(x, y - 6, 1.15, '#ffe8e8');
    const tagY = y - h / 2 - wu - 18, tw = 44;
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#140000'; rr(x - tw / 2, tagY - 14, tw, 20, 5); ctx.fill();
    ctx.strokeStyle = '#ff3b5c'; ctx.lineWidth = 1.6; rr(x - tw / 2, tagY - 14, tw, 20, 5); ctx.stroke();
    text('LIQ', x, tagY, 15, '#fff', 'center', 800, false);
    ctx.restore();
    return;
  }
  if (c.type === 'rug') {
    const w = c.w, h = c.h;
    ctx.strokeStyle = C_DN; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x, y - h / 2 - wu); ctx.lineTo(x, y + h / 2 + wd); ctx.stroke();
    ctx.fillStyle = C_DN; ctx.fillRect(Math.round(x - w / 2), Math.round(y - h / 2), w, h);
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(Math.round(x - w / 2), Math.round(y), w, Math.max(1, h / 2));
    text('RUG', x, y + 4, 11, '#fff5f5', 'center', 800, false);
    return;
  }
  const whale = c.type === 'whale', green = c.type === 'g' || whale;
  const col = whale ? C_WHALE : (green ? C_UP : C_DN);
  const w = c.w, h = Math.max(1, c.h);
  ctx.strokeStyle = col; ctx.lineWidth = whale ? 1.5 : 1.25;
  ctx.beginPath(); ctx.moveTo(x, y - h / 2 - wu); ctx.lineTo(x, y + h / 2 + wd); ctx.stroke();
  ctx.fillStyle = col;
  ctx.fillRect(Math.round(x - w / 2), Math.round(y - h / 2), w, h);
  if (whale) {
    ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 1.25;
    ctx.strokeRect(Math.round(x - w / 2) + 0.5, Math.round(y - h / 2) + 0.5, w - 1, h - 1);
    text('★', x, y + 5, 14, '#3a2a00', 'center', 800, false);
  }
  if (c.lev) {
    const glow = green ? (c.lev >= 100 ? GOLD : C_UP) : C_DN;
    const pulse = 0.55 + 0.45 * Math.sin(time * (c.lev >= 100 ? 10 : 7) + (c.seed || 0));
    ctx.save();
    ctx.shadowColor = glow; ctx.shadowBlur = c.lev >= 100 ? 18 : c.lev >= 10 ? 13 : 11;
    ctx.strokeStyle = glow; ctx.lineWidth = 2 + pulse * 1.4;
    ctx.strokeRect(Math.round(x - w / 2) - 1.5, Math.round(y - h / 2) - 1.5, w + 3, h + 3);
    ctx.shadowBlur = 0;
    const tag = c.lev + 'x', tagY = y - h / 2 - wu - 11, ts = c.lev >= 100 ? 16 : 14;
    const tw = tag.length * (ts * 0.62) + 10;
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = 'rgba(4,6,14,0.82)'; rr(x - tw / 2, tagY - ts + 2, tw, ts + 4, 4); ctx.fill();
    ctx.globalAlpha = 0.78 + 0.22 * pulse;
    text(tag, x, tagY, ts, glow, 'center', 800, false);
    if (!green && c.lev >= 100) text('0x', x, y + 5, 11, '#fff', 'center', 800, false);
    ctx.restore();
  }
}

function drawRocketAt(x, y, s, opt) {
  opt = opt || {};
  const bull = !!opt.bull, tilt = opt.tilt || 0;
  ctx.save(); ctx.translate(x, y); ctx.rotate(tilt); ctx.scale(s, s);
  if (opt.exhaust !== false) {
    const flicker = 0.72 + Math.random() * 0.28 + 0.12 * Math.sin(time * 32);
    const fl = (bull ? 24 : 15) * flicker, fw = bull ? 9 : 6.5;
    ctx.fillStyle = bull ? GREEN : '#ff6a1a';
    ctx.beginPath(); ctx.moveTo(-fw, 13); ctx.lineTo(0, 13 + fl); ctx.lineTo(fw, 13); ctx.closePath(); ctx.fill();
    ctx.fillStyle = bull ? '#deffef' : '#fff4b8';
    ctx.beginPath(); ctx.moveTo(-fw * 0.45, 13); ctx.lineTo(0, 13 + fl * 0.58); ctx.lineTo(fw * 0.45, 13); ctx.closePath(); ctx.fill();
    ctx.fillStyle = bull ? 'rgba(25,240,160,0.55)' : 'rgba(255,90,20,0.55)';
    ctx.beginPath(); ctx.moveTo(-2.4, 13); ctx.lineTo(Math.sin(time * 42) * 2.2, 13 + fl * 0.88); ctx.lineTo(2.4, 13); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#d24b32';
  ctx.beginPath(); ctx.moveTo(-8, 5); ctx.lineTo(-16, 16); ctx.lineTo(-7, 13); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(8, 5); ctx.lineTo(16, 16); ctx.lineTo(7, 13); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#8a2a1c';
  ctx.beginPath(); ctx.moveTo(-8, 7); ctx.lineTo(-13.5, 14.5); ctx.lineTo(-7.4, 12.5); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(8, 7); ctx.lineTo(13.5, 14.5); ctx.lineTo(7.4, 12.5); ctx.closePath(); ctx.fill();
  const bw = 20, top = -11, bot = 14;
  const g = ctx.createLinearGradient(-bw / 2, 0, bw / 2, 0);
  g.addColorStop(0, '#8b95ad'); g.addColorStop(0.32, '#f6f8ff'); g.addColorStop(0.7, '#cfd6ea'); g.addColorStop(1, '#5c657c');
  ctx.fillStyle = g; rr(-bw / 2, top, bw, bot - top, 6); ctx.fill();
  ctx.strokeStyle = '#3a4256'; ctx.lineWidth = 1.3; rr(-bw / 2, top, bw, bot - top, 6); ctx.stroke();
  ctx.fillStyle = bull ? 'rgba(25,240,160,0.55)' : 'rgba(70,110,200,0.4)';
  ctx.fillRect(-2.2, top + 7, 4.4, bot - top - 12);
  ctx.fillStyle = '#e14b4b';
  ctx.beginPath();
  ctx.moveTo(-bw / 2 + 1.2, top + 2);
  ctx.quadraticCurveTo(-bw / 2 + 2, top - 7, 0, top - 16);
  ctx.quadraticCurveTo(bw / 2 - 2, top - 7, bw / 2 - 1.2, top + 2);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#8e1f1f'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = '#ff8f86';
  ctx.beginPath(); ctx.moveTo(-3, top - 2); ctx.lineTo(0, top - 13); ctx.lineTo(1.6, top - 2); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#102838'; ctx.beginPath(); ctx.arc(0, -1.5, 5.4, 0, 6.283); ctx.fill();
  ctx.fillStyle = bull ? '#9fffe0' : '#7fe8ff'; ctx.beginPath(); ctx.arc(0, -1.5, 4.3, 0, 6.283); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.beginPath(); ctx.arc(-1.6, -2.9, 1.5, 0, 6.283); ctx.fill();
  ctx.strokeStyle = '#e8eefc'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(0, -1.5, 5.4, 0, 6.283); ctx.stroke();
  if (opt.shield) {
    ctx.strokeStyle = CYAN; ctx.lineWidth = 2.5; ctx.globalAlpha = 0.7 + Math.sin(time * 10) * 0.3;
    ctx.beginPath(); ctx.arc(0, 0, PR + 7, 0, 6.283); ctx.stroke(); ctx.globalAlpha = 1;
  }
  ctx.restore();
}
function drawPlayer() {
  if (G.invuln > 0 && Math.floor(time * 20) % 2 === 0 && !G.shield) return;
  drawRocketAt(G.px, PY, 1, { tilt: clamp(G.vx * 0.0007, -0.35, 0.35), bull: G.bull > 0, shield: G.shield });
}
function heart(x, y, s, on) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.beginPath(); ctx.moveTo(0, 4); ctx.bezierCurveTo(-10, -3, -6, -11, 0, -6); ctx.bezierCurveTo(6, -11, 10, -3, 0, 4);
  ctx.fillStyle = on ? '#ff5d8f' : 'rgba(255,255,255,0.12)'; if (on) { ctx.shadowColor = '#ff5d8f'; ctx.shadowBlur = 8; } ctx.fill(); ctx.restore();
}
function text(t, x, y, size, col, align = 'center', weight = 800, stroke = true) {
  ctx.font = weight + ' ' + size + 'px system-ui,-apple-system,"Segoe UI",sans-serif'; ctx.textAlign = align;
  if (stroke) { ctx.lineWidth = Math.max(2, size / 6); ctx.strokeStyle = 'rgba(4,6,14,0.85)'; ctx.lineJoin = 'round'; ctx.strokeText(t, x, y); }
  ctx.fillStyle = col; ctx.fillText(t, x, y);
}
function fmtPrice(p) {
  if (!(p > 0)) return '—';
  if (p >= 1) return '$' + p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return '$' + p.toFixed(4);
}
function fmtPct(x) {
  const a = Math.abs(x).toFixed(2);
  return (x > 0.0005 ? '+' : x < -0.0005 ? '−' : '') + a + '%';
}
function drawTicker(y) {
  const live = FEED.live && !FEED.offline;
  const mom = FEED.hasMomentum;
  const col = !mom ? '#9fb3e8' : FEED.smoothed > 0.02 ? GREEN : FEED.smoothed < -0.02 ? RED : '#cfd8ff';
  ctx.fillStyle = live ? GREEN : '#5f729f';
  ctx.beginPath(); ctx.arc(18, y - 4, 3.2, 0, 6.283); ctx.fill();
  if (live) { ctx.globalAlpha = 0.3 + 0.3 * Math.sin(time * 4); ctx.beginPath(); ctx.arc(18, y - 4, 6, 0, 6.283); ctx.fill(); ctx.globalAlpha = 1; }
  text(live ? 'LIVE' : 'offline', 26, y, 10, live ? GREEN : '#7f93c9', 'left', 800, false);
  text(FEED.coin + '  ' + fmtPrice(FEED.price), W / 2, y, 12, '#e8eefc', 'center', 700, false);
  const arrow = !mom ? '—' : FEED.smoothed > 0.02 ? '▲ ' : FEED.smoothed < -0.02 ? '▼ ' : '▬ ';
  text(mom ? arrow + fmtPct(FEED.smoothed) : '—', W - 14, y, 12, col, 'right', 800, false);
}
function coinChipBoxes(y = 368, w = 86, h = 36) {
  const gap = w > 70 ? 10 : 8, total = 3 * w + 2 * gap, x0 = (W - total) / 2;
  return COIN_ORDER.map((id, i) => ({ id, x: x0 + i * (w + gap), y, w, h }));
}
function drawCoinChips(boxes, caption) {
  for (const b of boxes) {
    const on = b.id === FEED.coin;
    ctx.fillStyle = on ? 'rgba(25,240,160,0.18)' : 'rgba(15,22,40,0.85)';
    rr(b.x, b.y, b.w, b.h, b.h / 2); ctx.fill();
    ctx.strokeStyle = on ? GREEN : 'rgba(255,255,255,0.2)'; ctx.lineWidth = on ? 2 : 1; rr(b.x, b.y, b.w, b.h, b.h / 2); ctx.stroke();
    text(b.id, b.x + b.w / 2, b.y + b.h / 2 + (b.h > 30 ? 6 : 5), b.h > 30 ? 15 : 12, on ? GREEN : '#cfd8ff', 'center', 800, false);
  }
  if (caption) text(caption, W / 2, boxes[0].y + boxes[0].h + 14, 11, '#7f93c9', 'center', 600, false);
}
function pill(r, fill, stroke, lw = 2) { ctx.fillStyle = fill; rr(r.x, r.y, r.w, r.h, r.h / 2); ctx.fill(); if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; rr(r.x, r.y, r.w, r.h, r.h / 2); ctx.stroke(); } }
const inRect = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/* ───────── betting screen ───────── */
const BL = (() => {
  const L = { slider: { x: 40, y: 272, w: 280 }, steps: [], chips: [], start: { x: W / 2 - 120, y: 462, w: 240, h: 52 }, market: { x: 20, y: 80, w: 320, h: 22 } };
  const sv = [-100, -10, -1, 1, 10, 100], sw = 48, sg = 6, sx0 = (W - (6 * sw + 5 * sg)) / 2;
  L.pick = { x: W / 2 - 88, y: 176, w: 176, h: 22 };
  sv.forEach((v, i) => L.steps.push({ v, x: sx0 + i * (sw + sg), y: 292, w: sw, h: 28 }));
  const cl = [['10%', 0.1], ['25%', 0.25], ['50%', 0.5], ['ALL IN', 1]], cw = 74, cg = 8, cx0 = (W - (4 * cw + 3 * cg)) / 2;
  cl.forEach(([l, f], i) => L.chips.push({ l, f, x: cx0 + i * (cw + cg), y: 332, w: cw, h: 34 }));
  return L;
})();
function betPointer(x, y, down) {
  if (down) {
    if (inRect(BL.start, x, y)) { startRound(); return; }
    if (inRect(BL.market, x, y)) { enterCoin(); sfx.chip(); return; }
    if (inRect(BL.pick, x, y)) { flipPick(); return; }
    if (bank.bal <= 0) return;
    for (const s of BL.steps) if (inRect(s, x, y)) { setStake(BET.stake + s.v); sfx.chip(); return; }
    for (const c2 of BL.chips) if (inRect(c2, x, y)) { setStake(Math.max(1, Math.floor(bank.bal * c2.f))); c2.f === 1 ? sfx.allin() : sfx.chip(); return; }
    if (y >= BL.slider.y - 18 && y <= BL.slider.y + 18 && x >= BL.slider.x - 16 && x <= BL.slider.x + BL.slider.w + 16) { BET.drag = true; }
  }
  if (BET.drag && bank.bal > 0) { const f = clamp((x - BL.slider.x) / BL.slider.w, 0, 1); setStake(1 + f * (bank.bal - 1)); }
}
function drawBet() {
  ctx.fillStyle = 'rgba(4,6,14,0.58)'; ctx.fillRect(0, 0, W, H);
  text('PLACE YOUR WAGER', W / 2, 54, 27, '#fff');
  text('Points only · no real money · nothing to buy', W / 2, 74, 11, '#8fa3d9', 'center', 700, false);
  const busted = bank.bal <= 0;
  text('BANKROLL', W / 2, 108, 11, '#8fa3d9', 'center', 800, false);
  text(fmtPts(bank.bal) + ' pts', W / 2, 140, 32, busted ? RED : GOLD);
  text('resets in ' + fmtClock(msToReset()) + '  (00:00 UTC)', W / 2, 156, 10, '#7f93c9', 'center', 700, false);
  if (bank.forfeit) text('bankroll check failed — practice only until reset', W / 2, 169, 10, RED, 'center', 700, false);
  { const lg = BET.pick !== 'short', pc = lg ? GREEN : RED;
    pill(BL.pick, lg ? 'rgba(25,240,160,0.14)' : 'rgba(255,59,92,0.14)', pc, 2);
    text('YOUR CALL  ' + (lg ? '▲ LONG' : '▼ SHORT') + '  · tap to flip', W / 2, BL.pick.y + 15, 11, pc, 'center', 800, false); }
  if (busted) {
    text('BUSTED FOR TODAY', W / 2, 258, 30, RED);
    text('Come back after the reset for a fresh 1,000.', W / 2, 288, 13, '#cfd8ff', 'center', 600, false);
    text('Free practice rounds don’t touch your balance.', W / 2, 310, 12, '#8fa3d9', 'center', 600, false);
    text('Leverage shows how a stake would have done.', W / 2, 330, 11, '#7f93c9', 'center', 600, false);
  } else {
    text('STAKE', W / 2, 206, 11, '#8fa3d9', 'center', 800, false);
    const typed = BET.typed ? ' ' : '';
    text(fmt(BET.stake) + typed, W / 2, 250, 44, '#fff');
    // slider
    const s = BL.slider, f = bank.bal <= 1 ? 1 : (BET.stake - 1) / (bank.bal - 1);
    ctx.fillStyle = 'rgba(255,255,255,0.14)'; rr(s.x, s.y - 3, s.w, 6, 3); ctx.fill();
    ctx.fillStyle = GREEN; rr(s.x, s.y - 3, Math.max(6, s.w * f), 6, 3); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.shadowColor = GREEN; ctx.shadowBlur = BET.drag ? 16 : 8; ctx.beginPath(); ctx.arc(s.x + s.w * f, s.y, 11, 0, 6.283); ctx.fill(); ctx.shadowBlur = 0;
    for (const b of BL.steps) { pill(b, 'rgba(15,22,40,0.9)', 'rgba(255,255,255,0.22)', 1); text((b.v > 0 ? '+' : '−') + Math.abs(b.v), b.x + b.w / 2, b.y + 19, 12, '#cfd8ff', 'center', 800, false); }
    for (const c of BL.chips) {
      const all = c.f === 1, on = BET.stake === Math.max(1, Math.floor(bank.bal * c.f));
      pill(c, all ? 'rgba(255,210,74,0.16)' : (on ? 'rgba(25,240,160,0.2)' : 'rgba(15,22,40,0.9)'), all ? GOLD : (on ? GREEN : 'rgba(255,255,255,0.25)'), 2);
      text(c.l, c.x + c.w / 2, c.y + 22, 14, all ? GOLD : (on ? GREEN : '#e8eefc'), 'center', 800, false);
    }
    const pb = { x: 20, y: 380, w: 320, h: 66 };
    ctx.fillStyle = 'rgba(15,22,40,0.7)'; rr(pb.x, pb.y, pb.w, pb.h, 12); ctx.fill();
    text('Each green adds +0.1x (10 greens = 1x). Boosts add a full +3 / +10 / +100.', W / 2, 396, 10.5, '#9fb3e8', 'center', 600, false);
    text('Max 100x with 3 lives · 50x with 2 · 10x with 1  (pinned, play continues)', W / 2, 412, 11, GOLD, 'center', 700, false);
    text('Points = wager × leverage × % move (right +, wrong −)', W / 2, 428, 11, '#cfd8ff', 'center', 700, false);
    text('Loss capped at −100% of wager · flat = 0 · liquidation = −100%', W / 2, 442, 10.5, '#ff9aa9', 'center', 700, false);
  }
  const pulse = 1 + Math.sin(time * 4) * 0.03;
  ctx.save(); ctx.translate(W / 2, 488); ctx.scale(pulse, pulse); ctx.translate(-W / 2, -488);
  pill(BL.start, busted ? 'rgba(143,163,217,0.15)' : 'rgba(25,240,160,0.18)', busted ? '#8fa3d9' : GREEN, 2.5);
  text(busted ? 'PRACTICE ROUND' : 'START ROUND', W / 2, 496, 21, busted ? '#cfd8ff' : GREEN, 'center', 800, false);
  ctx.restore();
  const mom = FEED.hasMomentum, mcol = !mom ? '#9fb3e8' : FEED.smoothed > 0.02 ? C_UP : FEED.smoothed < -0.02 ? C_DN : '#cfd8ff';
  text(FEED.coin + '  ' + fmtPrice(FEED.price) + (mom ? '  ' + fmtPct(FEED.smoothed) : '') + '   ·  change market', W / 2, 92, 11, mcol, 'center', 700, false);
  text('green +0.1x · red loses max(0.5, 35%) · boosts +3 / +10 / +100 · dodge the traps', W / 2, 580, 9, '#6f82b8', 'center', 600, false);
  text('Stake leaves your bankroll when the round starts.', W / 2, 594, 10, '#6f82b8', 'center', 600, false);
  drawTicker(620);
}

const CASH_R = { x: 14, y: 586, w: 332, h: 48 };
const fmtP = (p) => p == null ? '—' : (p >= 1000 ? p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : p >= 1 ? p.toFixed(2) : p.toFixed(4));
const fmtMovePct = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(Math.abs(x) >= 0.1 ? 2 : 3) + '%';
function liveAge() { return FEED.lastTick ? Math.max(0, (Date.now() - FEED.lastTick) / 1000) : null; }
function projected() {      // what a cash-out right now would settle to: leverage × %move = leveraged %, × wager = points
  const pl = pickLive(), j = { state: pl.st, pct: pl.pct, cpct: pl.cpct }, lev = clamp(G.rm, 0, M_CAP);
  return Object.assign({ pl, lev }, settlePayout(G.stake, lev, j, false));
}
function drawCash() {
  const r = CASH_R, pr = projected(), st = pr.pl.st, hot = st === 'wrong' && pr.pnl < 0;
  ctx.fillStyle = hot ? 'rgba(80,12,26,0.92)' : 'rgba(40,32,6,0.92)'; rr(r.x, r.y, r.w, r.h, 14); ctx.fill();
  ctx.fillStyle = hot ? 'rgba(255,59,92,0.22)' : 'rgba(255,210,74,0.28)'; rr(r.x, r.y, r.w, r.h, 14); ctx.fill();
  ctx.strokeStyle = hot ? RED : GOLD; ctx.lineWidth = 3; rr(r.x, r.y, r.w, r.h, 14); ctx.stroke();
  text('CASH OUT', W / 2, r.y + 23, 22, hot ? '#ffd0d8' : GOLD, 'center', 900, false);
  const sub = G.practice ? 'practice · tap to end the round' : (st === 'right' || st === 'wrong') ? fmtPctS(pr.levPct) + ' × ' + fmtPts(G.stake) + ' pts = ' + fmtPnl(pr.pnl) + ' pts  → returns ' + fmtPts(pr.pay) : 'no move yet · returns ' + fmtPts(pr.pay) + ' pts';
  text(sub, W / 2, r.y + 40, 11, hot ? '#ff9aa9' : (pr.pnl > 0 ? '#9ff5c9' : '#ffe9a8'), 'center', 700, false);
}
function drawCalm() {
  if (G.calmPh === 'pre') return;
  const y0 = 246, y1 = 478, k = clamp(G.calmT / CALM_DUR, 0, 1), a = clamp(Math.min(1, (CALM_DUR - G.calmT) * 4, G.calmT * 3), 0, 1);
  ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(25,240,160,0.075)'; ctx.fillRect(0, y0, W, y1 - y0);
  ctx.strokeStyle = 'rgba(25,240,160,0.75)'; ctx.lineWidth = 2; ctx.setLineDash([10, 6]);
  ctx.beginPath(); ctx.moveTo(0, y0); ctx.lineTo(W, y0); ctx.moveTo(0, y1); ctx.lineTo(W, y1); ctx.stroke(); ctx.setLineDash([]);
  text('SAFE ZONE', W / 2, y0 + 56, 40, GREEN);
  text(G.calmT.toFixed(1) + 's', W / 2, y0 + 106, 34, '#fff');
  text('no candles · cash out or check your price, points and leverage', W / 2, y0 + 138, 11, '#bfeedd', 'center', 700, false);
  ctx.fillStyle = 'rgba(255,255,255,0.14)'; rr(60, y0 + 154, W - 120, 8, 4); ctx.fill();
  ctx.fillStyle = GREEN; rr(60, y0 + 154, (W - 120) * k, 8, 4); ctx.fill();
  const pr = projected();
  text(G.practice ? 'LEVERAGE ' + fmtLev(pr.lev) : 'CASH OUT NOW = ' + fmtPnl(pr.pnl) + ' pts  ·  ' + fmtLev(pr.lev) + ' LEV', W / 2, y0 + 190, 13, GOLD, 'center', 800, false);
  ctx.globalAlpha = 1;
}
function drawHUD() {
  ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(0, 0, W, 3); ctx.fillStyle = G.t > TIME_LIMIT - 30 ? GOLD : GREEN; ctx.fillRect(0, 0, W * clamp(G.t / TIME_LIMIT, 0, 1), 3);
  if (state === 'play' && G.t > TIME_LIMIT - 30) text('MARKET CLOSES IN ' + Math.ceil(TIME_LIMIT - G.t) + 's', W / 2, 13, 10, GOLD, 'center', 800, false);
  else if ((state === 'play' || state === 'pause') && G.calmPh === 'none') { const nz = G.nextCalm - G.t; if (nz > 0 && nz <= 15 && G.nextCalm < TIME_LIMIT - 10) text('SAFE ZONE IN ' + Math.ceil(nz) + 's', W / 2, 13, 10, GREEN, 'center', 800, false); }
  const cap = lifeCap(), crashing = (G.crashT || 0) > 0, crashDur = G.crashDur || 0.6;
  const shown = crashing ? lerp(G.rm, G.crashFrom, clamp(G.crashT / crashDur, 0, 1)) : G.rm;
  const lcol = crashing ? RED : (atCap() ? GOLD : (shown > 0.05 ? GREEN : '#8fa3d9'));
  const live = state === 'play' || state === 'pause' || state === 'liqseq';
  if (live) {   // dark backing so falling candles never muddy the readouts, then the mini chart strip
    const bg = ctx.createLinearGradient(0, 0, 0, 142); bg.addColorStop(0, 'rgba(5,8,18,0.92)'); bg.addColorStop(0.85, 'rgba(5,8,18,0.86)'); bg.addColorStop(1, 'rgba(5,8,18,0)');
    ctx.fillStyle = bg; ctx.fillRect(0, 3, W, 140);
    drawPriceChart();
  }
  // row 1: lives · overall LEVERAGE · projected P&L
  for (let i = 0; i < 3; i++) heart(18 + i * 22, 22, 1.0, i < G.lives);
  const capFlash = G.capFlash || 0, capUp = G.capUp || 0;
  const pinned = atCap() && !crashing, capCol = capFlash > 0 && !pinned ? RED : (pinned || capUp > 0 ? GOLD : '#9fb3e8');
  text((pinned ? 'CAPPED · ' : '') + 'MAX ' + cap + 'x LEV', 12 + (capFlash > 0 ? Math.sin(time * 40) * 3 * capFlash : 0), 43, 9 + (capFlash > 0 || pinned ? 1 : 0) + (capUp > 0 ? capUp * 2 : 0), capCol, 'left', 800, true);
  if (G.shield) { ctx.fillStyle = C_DIA; ctx.beginPath(); ctx.moveTo(86, 12); ctx.lineTo(93, 16); ctx.lineTo(86, 26); ctx.lineTo(79, 16); ctx.closePath(); ctx.fill(); }
  text(fmtLev(shown) + ' LEV', W / 2, 36, crashing ? 24 + G.crashT * 10 : 24, lcol, 'center', 900, false);
  const gf = gainF(), smHud = speedMult();
  text('GAIN ×' + gf.toFixed(2).replace(/0$/, '') + ' · STREAK ' + G.streak + (smHud > 1.02 ? ' · SPD ' + smHud.toFixed(1) + 'x' : ''), W / 2, 49, 9, gf > 1 ? '#9fe8c9' : '#7f93c9', 'center', 700, false);
  if (live) {
    const pr = projected(), up = pr.pnl > 0.004, dn = pr.pnl < -0.004, pc = up ? GREEN : dn ? RED : '#cfd8ff';
    if (G.practice) text('PRACTICE', W - 12, 28, 12, '#8fa3d9', 'right', 800, false);
    else {
      text('P&L ' + fmtPnl(pr.pnl) + ' pts', W - 12, 28, 14, pc, 'right', 900, false);
      text((pr.pl.st === 'right' || pr.pl.st === 'wrong') ? fmtLev(pr.lev) + ' × ' + fmtMovePct(pr.pl.cpct) + ' = ' + fmtPctS(pr.levPct) : 'wager ' + fmtPts(G.stake) + ' pts', W - 12, 41, 8.5, pc, 'right', 700, false);
    }
    // row 2: call status chip + big live price (green above open, red below)
    const pl = pr.pl, win = pl.st === 'right', lose = pl.st === 'wrong', long = G.pick !== 'short';
    const ccol = win ? GREEN : lose ? RED : '#cfd8ff';
    const c1 = { x: 8, y: 58, w: 156, h: 21 };
    pill(c1, 'rgba(6,10,20,0.82)', ccol, 1.5);
    text((long ? '▲ LONG ' : '▼ SHORT ') + (win ? '✔ WINNING' : lose ? '✘ LOSING' : pl.st === 'flat' ? '= EVEN' : 'NO PRICE'), c1.x + c1.w / 2, c1.y + 14.5, 11, ccol, 'center', 900, false);
    const pcol = pl.above === true ? GREEN : pl.above === false ? RED : '#e8eefc';
    const ps = pl.p != null ? '$' + fmtP(pl.p) : (FEED.price > 0 ? '$' + fmtP(FEED.price) : '— —');
    text(ps, W - 10, 77, 21, pcol, 'right', 900, false);
    const pw = ctx.measureText(ps).width; text(FEED.coin, W - 14 - pw, 76, 10, '#9fb3e8', 'right', 800, false);
    // row 3: open · above/below + live ±% · feed age
    if (pl.open) {
      text('OPEN $' + fmtP(pl.open), 10, 90, 9.5, 'rgba(255,236,160,0.95)', 'left', 800, false);
      text((pl.above === true ? '▲ ABOVE OPEN ' : pl.above === false ? '▼ BELOW OPEN ' : '▬ AT OPEN ') + (pl.pct != null ? fmtMovePct(pl.pct) : ''), W / 2 + 12, 90, 9.5, pcol, 'center', 900, false);
    } else text('open price not captured (feed offline)', 10, 90, 9.5, '#7f93c9', 'left', 700, false);
    const age = liveAge(), fl = FEED.live && !FEED.offline;
    text(fl ? 'LIVE ' + (age != null ? age.toFixed(1) + 's' : '') : 'offline', W - 10, 90, 9, fl ? '#7fe8b5' : '#7f93c9', 'right', 700, false);
    if (pinned) {
      ctx.fillStyle = 'rgba(255,210,74,0.16)'; rr(8, 136, W - 16, 16, 8); ctx.fill();
      text('CAPPED · cash out when your call is winning', W / 2, 148, 9.5, GOLD, 'center', 800, false);
    }
  }
  if (state === 'play' || state === 'pause') drawCash();
  if ((state === 'play' || state === 'pause') && G.calmPh === 'on') drawCalm();
  if ((state === 'play' || state === 'pause' || state === 'liqseq') && G.liqWarns && G.liqWarns.length) drawLiqWarns();
  if (G.bull > 0) { ctx.fillStyle = 'rgba(25,240,160,0.2)'; rr(60, 142, W - 120, 8, 4); ctx.fill(); ctx.fillStyle = GREEN; rr(60, 142, (W - 120) * (G.bull / 8), 8, 4); ctx.fill(); text('BULL RUN · gains ×2', W / 2, 164, 12, GREEN, 'center', 800, false); }
  if (G.rugWarn > 0) {
    const a = 0.35 + Math.abs(Math.sin(time * 14)) * 0.5, gw = (G.t > 90 ? 1 : 2) * CW;
    ctx.fillStyle = 'rgba(25,240,160,' + (a * 0.22) + ')'; ctx.fillRect(G.rugGap * CW, 0, gw, H);
    ctx.strokeStyle = 'rgba(25,240,160,' + a + ')'; ctx.lineWidth = 2; ctx.strokeRect(G.rugGap * CW + 1, 1, gw - 2, H - 2);
    text('SAFE', G.rugGap * CW + gw / 2, 190, 16, GREEN, 'center', 800, true);
    ctx.fillStyle = 'rgba(255,59,92,' + (a * 0.12) + ')'; ctx.fillRect(0, 0, W, H);
  }
  if (G.bannerT > 0) { const k = G.bannerT / G.bannerD, lines = String(G.banner).split('\n'), long = lines.length > 1, sz = (long ? 16 : 24) + Math.sin((1 - k) * Math.PI) * (long ? 3 : 6);
    const bcol = G.banner.startsWith('RUG') || G.banner.startsWith('MAX DROPPED') || G.banner.startsWith('LIQ') ? RED : (/BOOST|MAX LEV|CAPPED/.test(G.banner) ? GOLD : GREEN);
    ctx.globalAlpha = Math.min(1, k * 3);
    lines.forEach((ln, i) => text(ln, W / 2, (long ? 268 : 290) + i * (sz + 6), sz, bcol)); ctx.globalAlpha = 1; }
}
function drawFx() {
  ctx.globalCompositeOperation = 'lighter';
  for (const p of G.parts) { ctx.globalAlpha = clamp(p.life / p.max, 0, 1); ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 6.283); ctx.fill(); }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  for (const t of G.texts) { ctx.globalAlpha = clamp(1 - t.t / t.life, 0, 1); text(t.txt, t.x, t.y, t.size * (1 + Math.max(0, 0.3 - t.t) * 1.5), t.col); }
  ctx.globalAlpha = 1;
}

/* ───────── LONG / SHORT pick (after the market, before the wager) ───────── */
const PL = { long: { x: 20, y: 204, w: 320, h: 90 }, short: { x: 20, y: 300, w: 320, h: 90 }, back: { x: 100, y: 590, w: 160, h: 26 } };
function pickPointer(x, y) {
  if (inRect(PL.long, x, y)) { setPick('long'); return; }
  if (inRect(PL.short, x, y)) { setPick('short'); return; }
  if (inRect(PL.back, x, y)) { enterCoin(); sfx.chip(); }
}
function drawPick() {
  ctx.fillStyle = 'rgba(4,6,14,0.62)'; ctx.fillRect(0, 0, W, H);
  text('CALL THE ROUND', W / 2, 42, 24, '#fff');
  text('Points only · no real money · the open price locks when you start', W / 2, 60, 10, '#8fa3d9', 'center', 700, false);
  const age = liveAge(), live = FEED.live && !FEED.offline && FEED.price > 0;
  text(FEED.coin + '  ' + (FEED.price > 0 ? '$' + fmtP(FEED.price) : '—'), W / 2, 100, 28, '#fff', 'center', 800, false);
  if (live) { ctx.fillStyle = GREEN; ctx.beginPath(); ctx.arc(W / 2 - 54, 118, 3, 0, 6.283); ctx.fill(); text('LIVE · updated ' + (age != null ? age.toFixed(1) : '0.0') + 's ago', W / 2 - 46, 122, 11, GREEN, 'left', 700, false); }
  else text('offline — no open price, rounds settle at 0 points', W / 2, 122, 11, '#8fa3d9', 'center', 700, false);
  // the rocket always wants greens, no matter which way you call the price
  ctx.fillStyle = 'rgba(25,240,160,0.12)'; rr(16, 132, W - 32, 64, 12); ctx.fill();
  ctx.strokeStyle = GREEN; ctx.lineWidth = 1.6; rr(16, 132, W - 32, 64, 12); ctx.stroke();
  text('LONG OR SHORT, THE ROCKET ALWAYS', W / 2, 152, 12, GOLD, 'center', 800, false);
  text('WANTS GREEN CANDLES', W / 2, 168, 16, GREEN, 'center', 900, false);
  text('Greens build leverage; your call decides if that leverage wins or loses.', W / 2, 186, 9.5, '#cfd8ff', 'center', 700, false);
  for (const k of ['long', 'short']) {
    const r = PL[k], g = k === 'long', col = g ? GREEN : RED, on = BET.pick === k;
    ctx.fillStyle = g ? 'rgba(25,240,160,0.13)' : 'rgba(255,59,92,0.13)'; rr(r.x, r.y, r.w, r.h, 16); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = on ? 4 : 2.5; rr(r.x, r.y, r.w, r.h, 16); ctx.stroke();
    text((g ? '▲ LONG' : '▼ SHORT'), W / 2, r.y + 44, 34, col, 'center', 900, false);
    text(g ? 'right if the close is ABOVE the open' : 'right if the close is BELOW the open', W / 2, r.y + 70, 12, '#e8eefc', 'center', 700, false);
  }
  const pb = { x: 20, y: 398, w: 320, h: 136 };
  ctx.fillStyle = 'rgba(15,22,40,0.78)'; rr(pb.x, pb.y, pb.w, pb.h, 12); ctx.fill();
  text('HOW IT PAYS', W / 2, pb.y + 20, 11, GOLD, 'center', 800, false);
  text('Open price locks at the start, close price at cash-out.', W / 2, pb.y + 38, 10.5, '#cfd8ff', 'center', 600, false);
  text('1)  LEVERAGE × % MOVE  =  LEVERAGED %', W / 2, pb.y + 58, 11.5, GREEN, 'center', 800, false);
  text('2)  LEVERAGED %  ×  WAGER  =  POINTS', W / 2, pb.y + 76, 11.5, GREEN, 'center', 800, false);
  text('e.g. 37x × +0.42% = +15.54%  →  +15.54 pts on 100', W / 2, pb.y + 93, 10.5, '#9fe8c9', 'center', 700, false);
  text('WRONG call = negative %, capped at −100% of the wager.', W / 2, pb.y + 111, 10.5, RED, 'center', 800, false);
  text('Flat = 0 · liquidation = full loss', W / 2, pb.y + 125, 10, '#ff9aa9', 'center', 700, false);
  text('BANKROLL  ' + fmtPts(bank.bal) + ' pts', W / 2, 548, 13, bank.bal > 0 ? GOLD : RED, 'center', 700, false);
  pill(PL.back, 'rgba(15,22,40,0.85)', 'rgba(255,255,255,0.22)', 1);
  text('‹ CHANGE MARKET', PL.back.x + PL.back.w / 2, PL.back.y + 17, 11, '#cfd8ff', 'center', 800, false);
  text('← / L = long   ·   → / S = short', W / 2, 632, 10, '#6f82b8', 'center', 600, false);
}


/* ───────── coin select (every round, before betting) ───────── */
const CL = (() => {
  const rows = [], w = 300, h = 86, gap = 10, x = (W - w) / 2, y0 = 156;
  COIN_ORDER.forEach((id, i) => rows.push({ id, x, y: y0 + i * (h + gap), w, h }));
  return { rows, go: { x: W / 2 - 130, y: 476, w: 260, h: 52 } };
})();
function coinPointer(x, y) {
  for (const r of CL.rows) if (inRect(r, x, y)) {
    if (r.id === FEED.coin) { confirmCoin(); return; }
    setCoin(r.id); sfx.chip(); return;
  }
  if (inRect(CL.go, x, y)) confirmCoin();
}
function drawCoinSelect() {
  ctx.fillStyle = 'rgba(4,6,14,0.58)'; ctx.fillRect(0, 0, W, H);
  text('CHOOSE YOUR MARKET', W / 2, 54, 24, '#fff');
  text('Points only · no real money · candles follow this live price', W / 2, 74, 11, '#8fa3d9', 'center', 700, false);
  text('Last pick is selected. One tap continues.', W / 2, 94, 11, '#7f93c9', 'center', 600, false);
  for (const r of CL.rows) {
    const on = r.id === FEED.coin, Q = qof(r.id);
    const pct = quotePct(Q), mom = pct != null;
    const up = mom && pct > 0.02, dn = mom && pct < -0.02;
    const col = up ? C_UP : dn ? C_DN : '#cfd8ff';
    ctx.fillStyle = on ? 'rgba(38,166,154,0.16)' : 'rgba(12,16,30,0.88)';
    rr(r.x, r.y, r.w, r.h, 10); ctx.fill();
    ctx.strokeStyle = on ? C_UP : 'rgba(255,255,255,0.16)'; ctx.lineWidth = on ? 2 : 1;
    rr(r.x, r.y, r.w, r.h, 10); ctx.stroke();
    text(r.id, r.x + 18, r.y + 38, 26, on ? '#fff' : '#e8eefc', 'left', 800, false);
    text(Q.price > 0 ? fmtPrice(Q.price) : '—', r.x + r.w - 16, r.y + 34, 18, '#fff', 'right', 700, false);
    const arrow = !mom ? '—' : up ? '▲ ' : dn ? '▼ ' : '▬ ';
    text(mom ? arrow + fmtPct(pct) : '—', r.x + r.w - 16, r.y + 58, 13, col, 'right', 800, false);
    text(on ? 'SELECTED' : 'TAP TO SELECT', r.x + 18, r.y + 62, 10, on ? C_UP : '#7f93c9', 'left', 700, false);
  }
  const pulse = 1 + Math.sin(time * 4) * 0.03;
  ctx.save(); ctx.translate(W / 2, CL.go.y + CL.go.h / 2); ctx.scale(pulse, pulse); ctx.translate(-W / 2, -(CL.go.y + CL.go.h / 2));
  pill(CL.go, 'rgba(25,240,160,0.18)', GREEN, 2.5);
  text('CONTINUE WITH ' + FEED.coin, W / 2, CL.go.y + 34, 18, GREEN, 'center', 800, false);
  ctx.restore();
  text(bank.bal > 0 ? 'BANKROLL  ' + fmtPts(bank.bal) + ' pts' : 'BUSTED · practice rounds still pick a market', W / 2, 548, 13, bank.bal > 0 ? GOLD : RED, 'center', 700, false);
  text('resets in ' + fmtClock(msToReset()) + '  (00:00 UTC)', W / 2, 566, 10, '#7f93c9', 'center', 700, false);
  drawTicker(620);
}

function drawWordmark(cx, yRekt, s) {
  s = s || 1;
  drawRocketAt(cx, yRekt - 92 * s, 1.55 * s, { tilt: Math.sin(time * 1.5) * 0.1, exhaust: true });
  ctx.save();
  ctx.font = '800 ' + Math.round(58 * s) + 'px system-ui,-apple-system,"Segoe UI",sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(255,59,92,0.9)'; ctx.shadowBlur = 24 * s;
  ctx.lineWidth = Math.max(3.5, 8 * s); ctx.strokeStyle = GOLD; ctx.strokeText('REKT', cx, yRekt);
  ctx.shadowBlur = 0; ctx.fillStyle = '#ff3b5c'; ctx.fillText('REKT', cx, yRekt);
  const barW = 108 * s;
  ctx.fillStyle = GOLD; rr(cx - barW / 2, yRekt + 9 * s, barW, 2.6 * s, 1.4 * s); ctx.fill();
  const letters = 'ROCKET', size = 32 * s, track = 6.5 * s;
  ctx.font = '800 ' + Math.round(size) + 'px system-ui,-apple-system,"Segoe UI",sans-serif';
  const widths = []; let total = 0;
  for (const ch of letters) { const w = ctx.measureText(ch).width; widths.push(w); total += w; }
  total += track * (letters.length - 1);
  let x = cx - total / 2;
  ctx.lineWidth = Math.max(2, size / 6); ctx.strokeStyle = 'rgba(4,6,14,0.85)'; ctx.fillStyle = '#fff8e7';
  for (let i = 0; i < letters.length; i++) {
    const mid = x + widths[i] / 2;
    ctx.strokeText(letters[i], mid, yRekt + 50 * s);
    ctx.fillText(letters[i], mid, yRekt + 50 * s);
    x += widths[i] + track;
  }
  ctx.restore();
}
function drawTitle() {
  drawWordmark(W / 2, 186, 1);
  text("Catch green. Dodge red. Don't get rekt.", W / 2, 268, 14, '#9fb3e8', 'center', 600, false);
  drawTicker(300);
  const pulse = 1 + Math.sin(time * 4) * 0.05;
  ctx.save(); ctx.translate(W / 2, 400); ctx.scale(pulse, pulse); ctx.fillStyle = 'rgba(25,240,160,0.15)'; rr(-110, -28, 220, 56, 28); ctx.fill();
  ctx.strokeStyle = GREEN; ctx.lineWidth = 2.5; rr(-110, -28, 220, 56, 28); ctx.stroke(); text('CHOOSE MARKET', 0, 8, 19, GREEN, 'center', 800, false); ctx.restore();
  text('BTC, ETH or SOL  ·  then place your wager', W / 2, 448, 12, '#7f93c9', 'center', 600, false);
  if (RC) { pill(TL.coll, 'rgba(255,210,74,0.1)', 'rgba(255,210,74,0.7)', 1.8); text('COLLECTION' + (COLL.n ? ' (' + COLL.n + ')' : ''), TL.coll.x + TL.coll.w / 2, TL.coll.y + 21, 13, GOLD, 'center', 800, false); }
  text('drag / ← → to move   ·   M = mute   ·   P = pause', W / 2, 520, 12, '#7f93c9', 'center', 600, false);
  text(bank.bal > 0 ? 'BANKROLL  ' + fmtPts(bank.bal) + ' pts' : 'BUSTED FOR TODAY', W / 2, 554, 18, bank.bal > 0 ? GOLD : RED);
  text('daily bankroll resets in ' + fmtClock(msToReset()) + ' (00:00 UTC)', W / 2, 572, 10, '#7f93c9', 'center', 600, false);
  text(PF.enabled ? (PF.ogp ? 'play.fun leaderboard ON' : 'connecting to play.fun…') : 'STANDALONE · LEADERBOARD OFF', W / 2, 592, 11, '#5f729f', 'center', 700, false);
  text("Points only. No real money. Not financial advice.", W / 2, 624, 10, '#4b5c88', 'center', 600, false);
}
function drawOverLegacy() {
  const k = clamp(overT / 0.35, 0, 1); ctx.fillStyle = 'rgba(4,6,14,' + (0.8 * k) + ')'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = k; ctx.translate(0, (1 - k) * 30);
  const T = { dead: ['RUGGED', RED, 54], closed: ['MARKET CLOSED', GOLD, 40], cash: ['CASHED OUT', GREEN, 46], max: ['MAX PAYOUT!', GOLD, 44], liq: ['LIQUIDATED', RED, 50] }[G.reason] || ['ROUND OVER', '#fff', 40];
  text('REKT ROCKET', W / 2, 36, 11, GOLD, 'center', 800, false);
  text(T[0], W / 2, 96, T[2], T[1]);
  const mc = G.net > 0 ? GREEN : G.net < 0 ? RED : GOLD;
  text(fmtLev(G.final) + ' LEV', W / 2, 168, 52, mc);
  if (newBest && G.final > 1) text('★ BEST LEVERAGE ★', W / 2, 190, 13, GOLD, 'center', 800, false);
  if (G.practice) {
    text('PRACTICE ROUND — bankroll unchanged', W / 2, 232, 15, '#cfd8ff', 'center', 700, false);
    text('At ' + fmtLev(G.final) + ' LEV a 100-pt wager would return ' + fmtPts(settlePayout(100, G.final, { state: G.pickRes, cpct: G.cpct }, G.reason === 'liq').pay), W / 2, 254, 12, '#8fa3d9', 'center', 600, false);
  } else if (G.rolled) {
    text('00:00 UTC passed mid-round — round not counted', W / 2, 232, 13, RED, 'center', 700, false);
  } else {
    text('WAGER ' + fmtPts(G.stake) + '   →   RETURN ' + fmtPts(G.payout), W / 2, 224, 14, '#cfd8ff', 'center', 700, false);
    text(fmtPnl(G.net) + ' pts', W / 2, 262, 30, G.net > 0 ? GREEN : G.net < 0 ? RED : '#fff');
    text('BANKROLL  ' + fmtPts(G.balAfter) + ' pts' + (G.capped ? '  · TABLE LIMIT' : ''), W / 2, 290, 15, GOLD, 'center', 800, false);
  }
  const rows = [['Survived', Math.floor(G.t) + 's'], ['Green candles', G.caught], ['Best streak', G.bestStreak], ['Rugs dodged', G.rugs], ['Highest leverage', fmtLev(G.peakM)]];
  rows.forEach((r, i) => { text(r[0], 80, 332 + i * 24, 13, '#8fa3d9', 'left', 600, false); text(String(r[1]), W - 80, 332 + i * 24, 14, '#fff', 'right', 800, false); });
  text("TODAY'S PEAK " + fmt(bank.peak || 0) + ' · resets in ' + fmtClock(msToReset()), W / 2, 468, 11, '#7f93c9', 'center', 700, false);
  if (PF.statusT > 0) text(PF.status, W / 2, 488, 12, GREEN, 'center', 700, false);
  else if (PF.enabled && PF.busy) text('saving score to play.fun…', W / 2, 488, 12, '#8fa3d9', 'center', 700, false);
  if (overT > 0.4) { const p = 1 + Math.sin(time * 5) * 0.04; ctx.save(); ctx.translate(W / 2, 552); ctx.scale(p, p);
    ctx.fillStyle = 'rgba(25,240,160,0.15)'; rr(-120, -28, 240, 56, 28); ctx.fill(); ctx.strokeStyle = GREEN; ctx.lineWidth = 2.5; rr(-120, -28, 240, 56, 28); ctx.stroke();
    text(bank.bal > 0 ? 'NEXT WAGER' : 'BACK TO THE TABLE', 0, 8, 20, GREEN, 'center', 800, false); ctx.restore(); text('space / enter', W / 2, 604, 11, '#5f729f', 'center', 600, false); }
  ctx.restore();
}
function drawOver() { if (resultActive()) drawResult(); else drawOverLegacy(); }
function drawPause() {
  ctx.fillStyle = 'rgba(4,6,14,0.75)'; ctx.fillRect(0, 0, W, H); text('PAUSED', W / 2, 300, 44, '#fff'); text('tap or press P to resume', W / 2, 340, 15, '#9fb3e8', 'center', 600, false);
}

/* ───────────────────────── score-card packs · collection · share ───────────────────────── */
const RC = window.RektCards || null;            // cards.js — if it fails to load the legacy result screen is used
const CARDS_MARKER = 'CARD-PACKS-v1';
const LS_PACKS = 'rekt_packs_opened_v1';
const PK = { x: 78, y: 96, w: 204, h: 340, ty: 54 };            // foil pack + tear line (local y)
const CARD_BOX = { x: 30, y: 40, w: 300 };                      // revealed card is 300 x 450
const OL = { tear: { x: 90, y: 458, w: 180, h: 42 }, skip: { x: 120, y: 510, w: 120, h: 28 }, share: { x: 30, y: 500, w: 146, h: 34 }, coll: { x: 184, y: 500, w: 146, h: 34 }, next: { x: 60, y: 542, w: 240, h: 48 } };
const TL = { coll: { x: 100, y: 462, w: 160, h: 32 } };
const REVEAL_T = 1.65;
const RANKS = ['common', 'rare', 'epic', 'legendary', 'mythic'];
const COLL = { from: 'title', sort: 'rarity', scroll: 0, cards: [], n: 0, pressed: false, moved: 0, y0: 0, s0: 0, sel: 0, top: 100,
  back: { x: 10, y: 12, w: 78, h: 28 }, sorts: [{ id: 'rarity', t: 'RARITY', x: 14, y: 60, w: 74, h: 24 }, { id: 'date', t: 'NEWEST', x: 94, y: 60, w: 74, h: 24 }], exp: { x: 252, y: 60, w: 94, h: 24 },
  prev: { x: 2, y: 250, w: 26, h: 40 }, next: { x: 332, y: 250, w: 26, h: 40 }, tx: 0, ty: 0, tilting: false };
const TOAST = { msg: '', t: 0 };
const toast = (m, d) => { TOAST.msg = m; TOAST.t = d || 2.4; };
function packsOpened() { try { return parseInt(localStorage.getItem(LS_PACKS) || '0', 10) || 0; } catch (e) { return 0; } }
function packsBump() { try { localStorage.setItem(LS_PACKS, String(packsOpened() + 1)); } catch (e) {} }
function collRefresh() { try { COLL.n = RC ? RC.load().length : 0; } catch (e) { COLL.n = 0; } return COLL.n; }
collRefresh();
const easeOut = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const rarCol = c => (RC && RC.RARITY && RC.RARITY[c.rarity] && RC.RARITY[c.rarity].col) || GOLD;
const rankOf = c => Math.max(0, RANKS.indexOf(c.rarity));
function pidShort() { return hash53('pid|' + (bank.id || bank.pid || '')).toString(16).slice(-6).toUpperCase().padStart(6, '0'); }

function cardStatsFromRound() {
  const op = G.open || {}, cl = G.closeInfo || {};
  const live = op.p != null || cl.p != null;
  return { coin: op.coin || FEED.coin, ts: Date.now(), practice: !!G.practice, rolled: !!G.rolled, reason: G.reason, src: live ? 'live' : 'offline',
    open: op.p != null ? op.p : null, close: cl.p != null ? cl.p : null, pid: pidShort(),
    stake: G.stake || 0, final: G.final, payout: G.payout || 0, net: G.net || 0, balAfter: G.balAfter != null ? G.balAfter : bank.bal, peak: G.peakM, time: G.t,
    caught: G.caught, bestStreak: G.bestStreak, redsHit: G.redsHit, trapsDodged: G.trapsDodged, trapsHit: G.trapsHit,
    lev3: G.lg[3], lev10: G.lg[10], lev100: G.lg[100], rugs: G.rugs, bulls: G.bullCount || 0, lives: Math.max(0, G.lives), maxSpeed: G.maxSpeed,
    liq: G.liqs, dias: G.dias, shieldSaves: G.shieldSaves,
    pick: G.pick || null, pickRes: G.pickRes || null, hitCap: !!G.hitCap, levPct: G.levPct != null ? G.levPct : null, openTs: op.ts || null, closeTs: cl.ts || null };
}
function roundPath() {                              // prefer the real tick stream between OPEN and CLOSE; fall back to the 0.5s samples
  const mp = G.path.p.filter(v => v != null);
  try {
    const Q = qof(G.open && G.open.coin), t0 = G.open && G.open.ts;
    if (t0 && !FEED.offline && Q && Q.samples) {
      const live = Q.samples.filter(q => q.t >= t0 - 50).map(q => q.p);
      if (live.length >= 2 && live.length > mp.length) { const arr = live.slice(); if (G.open.p != null && arr[0] !== G.open.p) arr.unshift(G.open.p); if (G.closeInfo && G.closeInfo.p != null) arr.push(G.closeInfo.p); return RC.buildPath(arr, G.path.m); }
    }
  } catch (e) { /* fall through */ }
  return RC.buildPath(G.path.p, G.path.m);
}
function cardsAtRoundEnd() {
  G.card = null; G.pack = null;
  if (!RC) return;
  try {
    const salt = Math.floor(Math.random() * 0xFFFFFFFF);
    G.card = RC.build(cardStatsFromRound(), salt, roundPath());
    if (!G.practice && !G.rolled) { RC.add(G.card); collRefresh(); }
    G.pack = { phase: 'sealed', p: 0, t: 0, auto: false, held: false, moved: false, holdT: 0, startX: 0, startP: 0, parts: [], flash: 0, fired: false, tx: 0, ty: 0, tilting: false,
      jag: Array.from({ length: 48 }, () => Math.random()), repeat: packsOpened() > 0, born: time, tickAcc: 0 };
  } catch (e) { G.card = null; G.pack = null; try { console.warn('card build failed', e); } catch (_) {} }
}
const resultActive = () => !!(G.card && G.pack && RC);

/* ---- pack mechanics ---- */
function packParts(K, x, y, n, cols, spread, up) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (0.3 + Math.random()) * spread;
    K.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (up || 0), g: 420, life: 0.5 + Math.random() * 0.7, max: 1.2, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 16, s: 2 + Math.random() * 3.5, col: cols[Math.floor(Math.random() * cols.length)], glow: Math.random() < 0.4 });
  }
}
const packCols = () => { const h = packHues(FEED.coin); return ['#ffffff', '#fff3b0', hslc(h[0], 90, 62), hslc(h[1], 95, 66), GOLD]; };
const hslc = (h, s, l) => 'hsl(' + h + ',' + s + '%,' + l + '%)';
function packHues(coin) { return { BTC: [28, 44], ETH: [226, 262], SOL: [272, 156] }[coin] || [28, 44]; }
function tearAdvance(dp) {
  const K = G.pack; if (!K || K.phase !== 'sealed' || dp <= 0) return;
  const old = K.p; K.p = Math.min(1, K.p + dp);
  const d = K.p - old; K.tickAcc += d;
  const hx = PK.x + K.p * PK.w, hy = PK.y + PK.ty;
  packParts(K, hx, hy, Math.max(1, Math.round(d * 160)), packCols(), 90, 90);
  if (K.tickAcc >= 0.045) { K.tickAcc = 0; sfx.tear(K.p); try { navigator.vibrate && navigator.vibrate(6); } catch (e) {} }
  if (K.p >= 1) packBurst();
}
function packBurst() {
  const K = G.pack; if (K.phase !== 'sealed') return;
  K.phase = 'reveal'; K.t = 0; K.held = false; K.auto = false;
  packParts(K, PK.x + PK.w / 2, PK.y + PK.ty, 70, packCols(), 260, 140);
  sfx.rip(); G.shake = 8; try { navigator.vibrate && navigator.vibrate([30, 20, 30]); } catch (e) {}
}
function revealFx(K) {
  K.fired = true; K.flash = 1;
  const c = G.card, r = rankOf(c), col = rarCol(c);
  const cols = r >= 4 ? ['#ff5ea8', '#ffd24a', '#53f2ff', '#8d6bff', '#19f0a0', '#fff'] : [col, '#ffffff', col];
  packParts(K, W / 2, CARD_BOX.y + 225, 26 + r * 26, cols, 220 + r * 40, 60);
  sfx.reveal(r, c.rekt); G.shake = Math.max(G.shake, c.rekt ? 12 : 4 + r * 3);
  try { navigator.vibrate && navigator.vibrate(r >= 3 ? [40, 30, 80] : 25); } catch (e) {}
}
function packFinish() {
  const K = G.pack; if (!K || K.phase === 'card') return;
  if (!K.fired) { K.fired = true; }
  K.phase = 'card'; K.t = 0; K.p = 1; packsBump();
  setTimeout(pfRunQueued, 0);                      // card is on screen: now it is safe to open the SDK save modal
}
function packSkipNow() {                           // repeat players: jump to the card flip
  const K = G.pack; if (!K || !K.repeat) return;
  if (K.phase === 'sealed') { K.p = 1; packBurst(); K.t = 0.62; }
  else if (K.phase === 'reveal' && K.t < 0.7) K.t = 0.7;
}
function packSkip() {                              // test / instant: straight to the revealed card
  const K = G.pack; if (!K) return; if (K.phase === 'sealed') { K.p = 1; K.phase = 'reveal'; }
  K.fired = true; packFinish(); K.t = 1;
}
function packUpdate(dt) {
  const K = G.pack; if (!K) return;
  if (PF.modal) dt = 0;                            // SDK modal open: hold the animation
  K.t += dt; K.flash = Math.max(0, K.flash - dt * 1.8);
  for (const q of K.parts) { q.x += q.vx * dt; q.y += q.vy * dt; q.vy += q.g * dt; q.life -= dt; q.rot += q.vr * dt; }
  K.parts = K.parts.filter(q => q.life > 0);
  if (K.phase === 'sealed') {
    if (K.held && !K.moved) { K.holdT += dt; if (K.holdT > 0.25) tearAdvance(dt / 1.15); }
    if (K.auto) tearAdvance(dt / 0.85);
    if (PF.flushQueued && time - K.born > 25) pfRunQueued();      // never leave a score unsaved if the player wanders off
  } else if (K.phase === 'reveal') {
    if (K.t >= 1.05 && !K.fired) revealFx(K);
    if (K.t >= REVEAL_T) packFinish();
  } else {
    const tx = K.tilting ? K.tx : Math.sin(time * 0.9) * 0.35, ty = K.tilting ? K.ty : Math.cos(time * 0.7) * 0.25;
    K.cx = (K.cx || 0) + (tx - (K.cx || 0)) * Math.min(1, dt * 8); K.cy = (K.cy || 0) + (ty - (K.cy || 0)) * Math.min(1, dt * 8);
  }
}

/* ---- pack art ---- */
function packOutline(w, h) {
  ctx.beginPath(); ctx.moveTo(0, 6);
  for (let x = 0; x < w; x += 6) { ctx.lineTo(x + 3, 0); ctx.lineTo(x + 6, 6); }
  ctx.lineTo(w, h - 6);
  for (let x = w; x > 0; x -= 6) { ctx.lineTo(x - 3, h); ctx.lineTo(x - 6, h - 6); }
  ctx.closePath();
}
function paintPack(coin) {                          // paints the whole pack at (0,0)
  const w = PK.w, h = PK.h, hu = packHues(coin);
  ctx.save(); packOutline(w, h); ctx.clip();
  const g = ctx.createLinearGradient(0, 0, w, h);
  [[0, 30], [0.22, 56], [0.46, 26], [0.7, 58], [1, 28]].forEach((st, i) => g.addColorStop(st[0], hslc(hu[i % 2], i % 2 ? 88 : 72, st[1])));
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.09)'; ctx.lineWidth = 1; ctx.beginPath();
  for (let i = -h; i < w + h; i += 26) { ctx.moveTo(i, 0); ctx.lineTo(i + h, h); ctx.moveTo(i + h, 0); ctx.lineTo(i, h); } ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; for (let x = 2; x < w; x += 4) { ctx.fillRect(x, 7, 1.4, 12); ctx.fillRect(x, h - 19, 1.4, 12); }
  ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(0, 20, w, 2); ctx.fillRect(0, h - 22, w, 2);
  ctx.save(); ctx.translate(w / 2, 0); drawWordmark(0, 178, 0.8); ctx.restore();
  // coin ribbon + labels
  ctx.fillStyle = 'rgba(4,6,14,0.62)'; rr(14, 232, w - 28, 34, 10); ctx.fill();
  ctx.strokeStyle = hslc(hu[1], 95, 66); ctx.lineWidth = 2; rr(14, 232, w - 28, 34, 10); ctx.stroke();
  text(coin + ' EDITION', w / 2, 256, 18, '#fff', 'center', 800, false);
  text('SCORE CARD PACK', w / 2, 288, 12, '#fff8e7', 'center', 800, true);
  text('ONE CARD  ·  RARITY SEALED', w / 2, h - 28, 9, 'rgba(255,255,255,0.7)', 'center', 700, false);
  // tear strip with running chevrons
  ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(0, PK.ty); ctx.lineTo(w, PK.ty); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fillRect(0, PK.ty - 12, w, 24);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) { const x = ((time * 70 + i * 44) % (w + 30)) - 10; ctx.globalAlpha = 0.35 + 0.65 * Math.sin(Math.PI * clamp(x / w, 0, 1)); ctx.beginPath(); ctx.moveTo(x, PK.ty - 6); ctx.lineTo(x + 6, PK.ty); ctx.lineTo(x, PK.ty + 6); ctx.stroke(); }
  ctx.globalAlpha = 1;
  text('TEAR HERE', 40, PK.ty - 17, 8, 'rgba(255,255,255,0.85)', 'center', 800, false);
  // foil shimmer
  ctx.globalCompositeOperation = 'screen';
  const sx = ((time * 90) % (w + h)) - h * 0.5;
  const sg = ctx.createLinearGradient(sx - 30, 0, sx + 30, h * 0.5); sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, 'rgba(255,255,255,0.32)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2; packOutline(w, h); ctx.stroke();
  ctx.restore();
}
function tornEdge(K, x1, x2, y, dir) {              // white inner-foil strip along a torn edge
  ctx.fillStyle = '#eef1ff'; ctx.beginPath(); ctx.moveTo(x1, y);
  let i = 0; for (let x = x1; x <= x2; x += 5, i++) ctx.lineTo(x, y + dir * (1 + K.jag[i % 48] * 6));
  ctx.lineTo(x2, y); ctx.closePath(); ctx.fill();
}
function drawPackSealed(K) {
  const coin = G.card.stats.coin, hu = packHues(coin);
  const bob = Math.sin(time * 2) * 3, tear = K.p > 0.001;
  ctx.save();
  ctx.translate(PK.x + PK.w / 2, PK.y + PK.h / 2 + bob);
  ctx.rotate(Math.sin(time * 1.3) * 0.02 + (tear ? Math.sin(time * 60) * 0.006 : 0));
  ctx.translate(-PK.w / 2, -PK.h / 2);
  ctx.shadowColor = hslc(hu[1], 95, 55); ctx.shadowBlur = 26; ctx.fillStyle = 'rgba(0,0,0,0.01)'; packOutline(PK.w, PK.h); ctx.fill(); ctx.shadowBlur = 0;
  if (!tear) paintPack(coin);
  else {
    const hx = K.p * PK.w, ty = PK.ty;
    // card back peeking out of the opening
    ctx.save(); ctx.beginPath(); ctx.rect(-10, -60, PK.w + 20, ty + 64); ctx.clip();
    ctx.save(); ctx.beginPath(); ctx.rect(0, -60, hx, ty + 62); ctx.clip();
    RC.drawBack(ctx, PK.w / 2 - 72, ty - 70 * easeOut(K.p * 1.2), 144, G.card); ctx.restore(); ctx.restore();
    // body (below the cut)
    ctx.save(); ctx.beginPath(); ctx.rect(-10, ty, PK.w + 20, PK.h); ctx.clip(); paintPack(coin); ctx.restore();
    tornEdge(K, 0, hx, ty, 1);
    // intact flap (right of the tear head)
    ctx.save(); ctx.beginPath(); ctx.rect(hx, -20, PK.w + 20, ty + 20); ctx.clip(); paintPack(coin); ctx.restore();
    // torn flap peeled up around the tear head
    const th = Math.min(1.15, 0.1 + K.p * 1.1);
    ctx.save(); ctx.translate(hx, ty); ctx.rotate(th); ctx.translate(-hx, -ty);
    ctx.beginPath(); ctx.rect(-20, -20, hx + 20, ty + 20); ctx.clip(); paintPack(coin); tornEdge(K, 0, hx, ty, -1); ctx.restore();
    // light spilling from the opening
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const gl = ctx.createRadialGradient(hx / 2, ty, 2, hx / 2, ty, 20 + hx * 0.55); gl.addColorStop(0, 'rgba(255,240,180,' + 0.75 * Math.min(1, K.p * 2) + ')'); gl.addColorStop(1, 'rgba(255,240,180,0)');
    ctx.fillStyle = gl; ctx.fillRect(-60, ty - 90, PK.w + 120, 140); ctx.restore();
  }
  ctx.restore();
}
function drawParticles(K) {
  for (const q of K.parts) {
    ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.rot); ctx.globalAlpha = clamp(q.life / 0.4, 0, 1);
    if (q.glow) ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = q.col; ctx.fillRect(-q.s, -q.s * 0.5, q.s * 2, q.s); ctx.restore();
  }
}
function drawPackPhase(K) {
  const c = G.card, coin = c.stats.coin;
  text('REKT ROCKET', W / 2, 30, 11, GOLD, 'center', 800, false);
  text(K.phase === 'sealed' ? 'YOUR SCORE CARD' : 'OPENING\u2026', W / 2, 62, 24, '#fff');
  text(c.stats.practice ? 'practice round pack' : (c.stats.coin + ' round  \u00b7  open it to see your call, open, close, leverage & P&L'), W / 2, 82, 10, '#8fa3d9', 'center', 600, false);
  if (K.phase === 'sealed') {
    drawPackSealed(K);
    const pulse = 1 + Math.sin(time * 5) * 0.04;
    ctx.save(); ctx.translate(OL.tear.x + OL.tear.w / 2, OL.tear.y + OL.tear.h / 2); ctx.scale(pulse, pulse); ctx.translate(-OL.tear.w / 2, -OL.tear.h / 2);
    pill({ x: 0, y: 0, w: OL.tear.w, h: OL.tear.h }, 'rgba(255,210,74,0.16)', GOLD, 2.5); text('TEAR OPEN', OL.tear.w / 2, 27, 18, GOLD, 'center', 800, false); ctx.restore();
    text('swipe across the pack  \u00b7  or hold  \u00b7  or space', W / 2, 500 + 8, 11, '#7f93c9', 'center', 600, false);
    if (K.repeat) { pill(OL.skip, 'rgba(255,255,255,0.06)', 'rgba(255,255,255,0.3)', 1.5); text('SKIP', OL.skip.x + OL.skip.w / 2, OL.skip.y + 18, 12, '#cfd8ff', 'center', 800, false); }
    if (K.p > 0.02) { ctx.fillStyle = 'rgba(255,255,255,0.15)'; rr(PK.x, PK.y + PK.h + 12, PK.w, 5, 2.5); ctx.fill(); ctx.fillStyle = GOLD; rr(PK.x, PK.y + PK.h + 12, PK.w * K.p, 5, 2.5); ctx.fill(); }
  } else {
    const t = K.t, hu = packHues(coin);
    // remaining pack body sinks away; the top strip flies off
    const e1 = easeOut((t - 0.12) / 0.7), pa = 1 - clamp((t - 0.1) / 0.5, 0, 1);
    if (pa > 0) {
      ctx.save(); ctx.globalAlpha = pa; ctx.translate(PK.x, PK.y + e1 * 80);
      ctx.beginPath(); ctx.rect(-10, PK.ty, PK.w + 20, PK.h); ctx.clip(); paintPack(coin); tornEdge(K, 0, PK.w, PK.ty, 1); ctx.restore();
    }
    if (t < 0.9) {
      ctx.save(); ctx.globalAlpha = 1 - clamp(t / 0.8, 0, 1);
      ctx.translate(PK.x + PK.w / 2 + t * 220, PK.y + PK.ty / 2 - t * 380 + t * t * 700); ctx.rotate(t * 4.5); ctx.translate(-PK.w / 2, -PK.ty / 2);
      ctx.beginPath(); ctx.rect(-10, -10, PK.w + 20, PK.ty + 10); ctx.clip(); paintPack(coin); ctx.restore();
    }
    // the card rises out, then flips face-up
    const cw = 150 + 150 * e1, cx0 = W / 2 - cw / 2, ch = cw * 1.5, cy0 = PK.y + 120 + (CARD_BOX.y - PK.y - 120) * e1;
    const tf = clamp((t - 0.8) / 0.5, 0, 1), sx = Math.max(0.02, Math.abs(Math.cos(tf * Math.PI)));
    ctx.save(); ctx.globalAlpha = clamp((t - 0.08) / 0.12, 0, 1);
    ctx.translate(W / 2, cy0 + ch / 2); ctx.scale(sx, 1); ctx.translate(-W / 2, -(cy0 + ch / 2));
    ctx.shadowColor = tf >= 0.5 ? rarCol(c) : hslc(hu[1], 95, 60); ctx.shadowBlur = 30;
    if (tf < 0.5) RC.drawBack(ctx, cx0, cy0, cw, c); else RC.drawCard(ctx, c, cx0, cy0, cw, { t: time });
    ctx.restore();
  }
  drawParticles(K);
  if (K.flash > 0) {
    const col = rarCol(c), cx = W / 2, cy = CARD_BOX.y + 225;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = K.flash * 0.7;
    const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 380); g.addColorStop(0, col); g.addColorStop(0.35, col); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = K.flash * 0.5; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2 + time * 0.4, r0 = 40 + (1 - K.flash) * 200, r1 = r0 + 90 + rankOf(c) * 40; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.stroke(); }
    ctx.restore();
    if (K.t > 1.0) text(c.rarity.toUpperCase() + (c.rekt ? ' \u00b7 REKT' : '') + '!', W / 2, CARD_BOX.y + 470 + 20, 22 + rankOf(c) * 2, rarCol(c));
  }
}
function drawCardPhase(K) {
  const c = G.card, k = clamp(K.t / 0.3, 0, 1);
  text('YOUR SCORE CARD', W / 2, 26, 10, '#8fa3d9', 'center', 800, false);
  RC.drawCard(ctx, c, CARD_BOX.x, CARD_BOX.y, CARD_BOX.w, { t: time, tx: K.cx || 0, ty: K.cy || 0 });
  ctx.save(); ctx.globalAlpha = k;
  pill(OL.share, 'rgba(83,242,255,0.14)', '#53f2ff', 2); text('SHARE', OL.share.x + OL.share.w / 2, OL.share.y + 23, 14, '#53f2ff', 'center', 800, false);
  pill(OL.coll, 'rgba(255,210,74,0.12)', GOLD, 2); text('COLLECTION' + (COLL.n ? ' (' + COLL.n + ')' : ''), OL.coll.x + OL.coll.w / 2, OL.coll.y + 23, 13, GOLD, 'center', 800, false);
  const p = 1 + Math.sin(time * 5) * 0.03; ctx.save(); ctx.translate(OL.next.x + OL.next.w / 2, OL.next.y + OL.next.h / 2); ctx.scale(p, p);
  ctx.fillStyle = 'rgba(25,240,160,0.15)'; rr(-OL.next.w / 2, -OL.next.h / 2, OL.next.w, OL.next.h, 24); ctx.fill(); ctx.strokeStyle = GREEN; ctx.lineWidth = 2.5; rr(-OL.next.w / 2, -OL.next.h / 2, OL.next.w, OL.next.h, 24); ctx.stroke();
  text(bank.bal > 0 ? 'NEXT WAGER' : 'BACK TO THE TABLE', 0, 7, 19, GREEN, 'center', 800, false); ctx.restore();
  const note = c.stats.practice ? 'PRACTICE card \u2014 not saved to your collection' : c.stats.rolled ? 'round not counted \u2014 card not saved' : 'saved to your collection  \u00b7  legendary & mythic are always kept';
  text(note, W / 2, 606, 10, '#7f93c9', 'center', 600, false);
  if (PF.statusT > 0) text(PF.status, W / 2, 622, 11, GREEN, 'center', 700, false);
  else if (PF.enabled && PF.busy) text('saving score to play.fun\u2026', W / 2, 622, 11, '#8fa3d9', 'center', 700, false);
  else text("TODAY'S PEAK " + fmt(bank.peak || 0) + '  \u00b7  resets in ' + fmtClock(msToReset()), W / 2, 622, 10, '#5f729f', 'center', 600, false);
  ctx.restore();
  if (K.flash > 0) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = K.flash * 0.4; ctx.fillStyle = rarCol(c); ctx.fillRect(0, 0, W, H); ctx.restore(); }
}
function drawToast() {
  if (TOAST.t <= 0) return;
  const a = clamp(TOAST.t / 0.4, 0, 1); ctx.save(); ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(4,6,14,0.92)'; rr(W / 2 - 110, 6, 220, 28, 14); ctx.fill(); ctx.strokeStyle = GREEN; ctx.lineWidth = 1.5; rr(W / 2 - 110, 6, 220, 28, 14); ctx.stroke();
  text(TOAST.msg, W / 2, 25, 12, GREEN, 'center', 800, false); ctx.restore();
}
function drawResult() {
  const K = G.pack, k = clamp(overT / 0.35, 0, 1);
  ctx.fillStyle = 'rgba(4,6,14,' + ((K.phase === 'card' ? 0.93 : 0.86) * k) + ')'; ctx.fillRect(0, 0, W, H);
  if (K.phase === 'card') drawCardPhase(K); else drawPackPhase(K);
  drawToast();
}

/* ---- result / pack input ---- */
function shareCard(card) {
  card = card || G.card; if (!card || !RC) return;
  toast('preparing card\u2026', 1.5);
  RC.share(card).then(r => { toast(r && r.how === 'share' ? 'SHARED \u2713' : r && r.how === 'download' ? 'PNG SAVED \u2713' : 'share cancelled', 2.4); }).catch(() => toast('could not export card', 2.4));
}
function packTearZone(x, y) { return x >= PK.x - 24 && x <= PK.x + PK.w + 24 && y >= PK.y - 24 && y <= PK.y + PK.h + 24; }
function overDown(x, y, e) {
  const K = G.pack; audioInit();
  if (K.phase === 'sealed') {
    if (inRect(OL.tear, x, y)) { K.auto = true; sfx.chip(); return; }
    if (K.repeat && inRect(OL.skip, x, y)) { packSkipNow(); return; }
    if (packTearZone(x, y)) { K.held = true; K.moved = false; K.holdT = 0; K.startX = x; K.startP = K.p; K.pid = e && e.pointerId; }
  } else if (K.phase === 'reveal') { if (K.repeat) packSkipNow(); }
  else if (K.t > 0.35) {
    if (inRect(OL.share, x, y)) shareCard(); else if (inRect(OL.coll, x, y)) openCollection('over'); else if (inRect(OL.next, x, y)) enterCoin();
    else if (x >= CARD_BOX.x && x <= CARD_BOX.x + CARD_BOX.w && y >= CARD_BOX.y && y <= CARD_BOX.y + 450) { K.tilting = true; overMove(x, y, e); }
  }
}
function overMove(x, y) {
  const K = G.pack; if (!K) return;
  if (K.phase === 'sealed' && K.held) {
    const dx = Math.abs(x - K.startX); if (dx > 14) K.moved = true;
    if (K.moved) { const np = Math.min(1, K.startP + dx / (PK.w * 0.75)); if (np > K.p) tearAdvance(np - K.p); }
  } else if (K.phase === 'card' && K.tilting) { K.tx = clamp((x - W / 2) / 150, -1, 1); K.ty = clamp((y - (CARD_BOX.y + 225)) / 225, -1, 1); }
}
function overUp() { const K = G.pack; if (K) { if (K.phase === 'sealed' && K.held && K.moved && K.p >= 0.7) K.auto = true; K.held = false; K.tilting = false; } }
function packKey(k, e) {
  const K = G.pack; if (!K) { if ((k === ' ' || k === 'enter') && overT > 0.4) enterCoin(); return; }
  if (K.phase === 'sealed') { if (k === ' ' || k === 'enter' || k === 'arrowright') { K.auto = true; sfx.chip(); } else if (k === 's' && K.repeat) packSkipNow(); }
  else if (K.phase === 'reveal') { if (K.repeat && (k === ' ' || k === 'enter')) packSkipNow(); }
  else if (K.t > 0.5) { if (k === ' ' || k === 'enter') enterCoin(); else if (k === 's') shareCard(); else if (k === 'c') openCollection('over'); }
}

/* ---- collection gallery ---- */
function openCollection(from) {
  audioInit(); COLL.from = from; COLL.scroll = 0; COLL.pressed = false; COLL.cards = RC.list(COLL.sort); COLL.n = RC.load().length; state = 'collection'; sfx.chip();
}
function collBack() { state = COLL.from === 'over' && G.card ? 'over' : 'title'; if (state === 'title') G = newGame(); }
function collLayout() {
  const cols = 3, tw = 104, th = 156, gx = 10, gy = 12, x0 = (W - (cols * tw + (cols - 1) * gx)) / 2, y0 = COLL.top + 4;
  return COLL.cards.map((c, i) => ({ c, i, x: x0 + (i % cols) * (tw + gx), y: y0 + Math.floor(i / cols) * (th + gy) - COLL.scroll, w: tw, h: th }));
}
const collMax = () => Math.max(0, Math.ceil(COLL.cards.length / 3) * 168 - (H - COLL.top - 12));
function collSort(id) { COLL.sort = id; COLL.cards = RC.list(id); COLL.scroll = 0; sfx.chip(); }
function exportCollection() {
  try {
    const blob = new Blob([RC.exportJSON()], { type: 'application/json' }), url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = 'rekt-rocket-collection.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('EXPORTED ' + RC.load().length + ' CARDS \u2713', 2.4);
  } catch (e) { toast('export failed', 2); }
}
function viewCard(i) { if (!COLL.cards.length) return; COLL.sel = (i + COLL.cards.length) % COLL.cards.length; COLL.tilting = false; state = 'cardview'; sfx.flip(); }
function collDown(x, y) { COLL.pressed = true; COLL.moved = 0; COLL.y0 = y; COLL.s0 = COLL.scroll; }
function collMove(x, y) { if (!COLL.pressed) return; const dy = y - COLL.y0; COLL.moved = Math.max(COLL.moved, Math.abs(dy)); if (COLL.moved > 6) COLL.scroll = clamp(COLL.s0 - dy, 0, collMax()); }
function collUp(x, y) {
  if (!COLL.pressed) return; COLL.pressed = false; if (COLL.moved > 8) return;
  if (inRect(COLL.back, x, y)) { collBack(); return; }
  for (const s of COLL.sorts) if (inRect(s, x, y)) { collSort(s.id); return; }
  if (inRect(COLL.exp, x, y)) { exportCollection(); return; }
  if (y < COLL.top) return;
  const hit = collLayout().find(t => x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h);
  if (hit) viewCard(hit.i);
}
function drawCollection() {
  ctx.fillStyle = 'rgba(4,6,14,0.9)'; ctx.fillRect(0, 0, W, H);
  text('COLLECTION', W / 2, 34, 22, '#fff');
  const cnt = {}; COLL.cards.forEach(c => cnt[c.rarity] = (cnt[c.rarity] || 0) + 1);
  text(COLL.cards.length + ' card' + (COLL.cards.length === 1 ? '' : 's') + '  \u00b7  ' + ['mythic', 'legendary', 'epic', 'rare', 'common'].filter(r => cnt[r]).map(r => cnt[r] + ' ' + r).join('  \u00b7  '), W / 2, 50, 9, '#8fa3d9', 'center', 700, false);
  pill(COLL.back, 'rgba(255,255,255,0.06)', 'rgba(255,255,255,0.3)', 1.5); text('\u2190 BACK', COLL.back.x + COLL.back.w / 2, COLL.back.y + 19, 12, '#cfd8ff', 'center', 800, false);
  COLL.sorts.forEach(s => { const on = COLL.sort === s.id; pill(s, on ? 'rgba(255,210,74,0.2)' : 'rgba(255,255,255,0.05)', on ? GOLD : 'rgba(255,255,255,0.25)', 1.5); text(s.t, s.x + s.w / 2, s.y + 16, 10, on ? GOLD : '#9fb3e8', 'center', 800, false); });
  pill(COLL.exp, 'rgba(83,242,255,0.1)', '#53f2ff', 1.5); text('EXPORT JSON', COLL.exp.x + COLL.exp.w / 2, COLL.exp.y + 16, 10, '#53f2ff', 'center', 800, false);
  ctx.save(); ctx.beginPath(); ctx.rect(0, COLL.top, W, H - COLL.top); ctx.clip();
  if (!COLL.cards.length) {
    text('No cards yet', W / 2, 300, 20, '#cfd8ff'); text('Finish a wagered round and rip open your first pack.', W / 2, 326, 12, '#8fa3d9', 'center', 600, false);
  }
  for (const t of collLayout()) {
    if (t.y > H || t.y + t.h < COLL.top) continue;
    ctx.save(); ctx.shadowColor = rarCol(t.c); ctx.shadowBlur = rankOf(t.c) >= 3 ? 12 : 0;
    RC.drawCard(ctx, t.c, t.x, t.y, t.w, { t: time * 0.7 }); ctx.restore();
  }
  ctx.restore();
  const mx = collMax(); if (mx > 0) { const bh = (H - COLL.top - 12) * ((H - COLL.top - 12) / (mx + H - COLL.top - 12)); ctx.fillStyle = 'rgba(255,255,255,0.25)'; rr(W - 5, COLL.top + 4 + (COLL.scroll / mx) * (H - COLL.top - 20 - bh), 3, bh, 1.5); ctx.fill(); }
  text('tap a card to view  \u00b7  drag to scroll  \u00b7  legendary & mythic are never removed', W / 2, 636, 9, '#5f729f', 'center', 600, false);
  drawToast();
}
function drawCardView() {
  const c = COLL.cards[COLL.sel]; if (!c) { state = 'collection'; return; }
  ctx.fillStyle = 'rgba(4,6,14,0.93)'; ctx.fillRect(0, 0, W, H);
  text((COLL.sel + 1) + ' / ' + COLL.cards.length, W / 2, 26, 10, '#8fa3d9', 'center', 800, false);
  const tx = COLL.tilting ? COLL.tx : Math.sin(time * 0.9) * 0.35, ty = COLL.tilting ? COLL.ty : Math.cos(time * 0.7) * 0.25;
  RC.drawCard(ctx, c, CARD_BOX.x, CARD_BOX.y, CARD_BOX.w, { t: time, tx, ty });
  pill(OL.coll, 'rgba(255,255,255,0.06)', 'rgba(255,255,255,0.3)', 2); text('\u2190 BACK', OL.coll.x + OL.coll.w / 2, OL.coll.y + 23, 14, '#cfd8ff', 'center', 800, false);
  pill(OL.share, 'rgba(83,242,255,0.14)', '#53f2ff', 2); text('SHARE', OL.share.x + OL.share.w / 2, OL.share.y + 23, 14, '#53f2ff', 'center', 800, false);
  if (COLL.cards.length > 1) { text('\u2039', 15, 278, 34, '#cfd8ff', 'center', 800, false); text('\u203a', W - 15, 278, 34, '#cfd8ff', 'center', 800, false); }
  text('#' + c.id.replace('#', '') + '  \u00b7  ' + c.rarity.toUpperCase(), W / 2, 560, 11, rarCol(c), 'center', 800, false);
  drawToast();
}
function viewDown(x, y) {
  if (inRect(OL.coll, x, y)) { state = 'collection'; return; }
  if (inRect(OL.share, x, y)) { shareCard(COLL.cards[COLL.sel]); return; }
  if (COLL.cards.length > 1 && x < 30 && y > 200 && y < 340) { viewCard(COLL.sel - 1); return; }
  if (COLL.cards.length > 1 && x > W - 30 && y > 200 && y < 340) { viewCard(COLL.sel + 1); return; }
  if (x >= CARD_BOX.x && x <= CARD_BOX.x + CARD_BOX.w && y >= CARD_BOX.y && y <= CARD_BOX.y + 450) { COLL.tilting = true; viewMove(x, y); }
}
function viewMove(x, y) { if (COLL.tilting) { COLL.tx = clamp((x - W / 2) / 150, -1, 1); COLL.ty = clamp((y - (CARD_BOX.y + 225)) / 225, -1, 1); } }
function uiDown(x, y, e) { if (state === 'over') overDown(x, y, e); else if (state === 'collection') collDown(x, y); else if (state === 'cardview') viewDown(x, y); }
function uiMove(x, y, e) { if (state === 'over') overMove(x, y, e); else if (state === 'collection') collMove(x, y); else if (state === 'cardview') viewMove(x, y); }
function uiUp(x, y) { if (state === 'over') overUp(); else if (state === 'collection') collUp(x, y); else if (state === 'cardview') COLL.tilting = false; }
function cardsKey(k) {
  if (state === 'collection') {
    if (k === 'escape' || k === 'backspace') collBack(); else if (k === 'arrowdown') COLL.scroll = clamp(COLL.scroll + 120, 0, collMax()); else if (k === 'arrowup') COLL.scroll = clamp(COLL.scroll - 120, 0, collMax());
    else if (k === 'enter' && COLL.cards.length) viewCard(0);
    return true;
  }
  if (state === 'cardview') {
    if (k === 'escape' || k === 'backspace') state = 'collection'; else if (k === 'arrowleft') viewCard(COLL.sel - 1); else if (k === 'arrowright') viewCard(COLL.sel + 1); else if (k === 's') shareCard(COLL.cards[COLL.sel]);
    return true;
  }
  return false;
}
cv.addEventListener('wheel', e => { if (state === 'collection') { e.preventDefault(); COLL.scroll = clamp(COLL.scroll + e.deltaY, 0, collMax()); } }, { passive: false });

/* ───────────────────────── main loop ───────────────────────── */
let last = performance.now(), lastDayCheck = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.033, (now - last) / 1000); last = now; time += dt;
  try { feedUpdate(dt); } catch (e) {}
  if (time - lastDayCheck > 0.5) { lastDayCheck = time; try { checkDay(); } catch (e) {} }
  if (PF.statusT > 0) PF.statusT -= dt;
  if (state === 'play') update(dt);
  else if (state === 'liqseq') updateLiqSeq(dt);
  else if (state === 'title' || state === 'bet' || state === 'coin' || state === 'pick') { demoUpdate(dt); }
  else if (state === 'collection' || state === 'cardview') { if (COLL.from === 'title') demoUpdate(dt); else G.cands.forEach(c => c.y += speed() * dt * 0.15); if (TOAST.t > 0) TOAST.t -= dt; }
  else if (state === 'over') { overT += dt; if (TOAST.t > 0) TOAST.t -= dt; if (resultActive()) packUpdate(dt); G.shake = Math.max(0, G.shake - dt * 40); G.flash = Math.max(0, G.flash - dt * 1.6); G.cands.forEach(c => c.y += speed() * dt * 0.15); }
  if (state !== 'pause') updateFx(dt);
  const sp = state === 'pause' ? 0 : (state === 'over' || state === 'collection' || state === 'cardview' ? 60 : speed());
  ctx.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
  const sh = G.shake; ctx.save(); if (sh > 0) ctx.translate(rand(-sh, sh) * 0.6, rand(-sh, sh) * 0.6);
  drawBackground(sp, state === 'pause' ? 0 : dt);
  for (const c of G.cands) drawCand(c);
  if ((state === 'play' || state === 'pause' || state === 'over' || state === 'liqseq') && !G.exploded) drawPlayer();
  drawFx(); ctx.restore();
  if (G.flash > 0) { ctx.globalAlpha = G.flash * 0.6; ctx.fillStyle = G.flashCol; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
  // vignette
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.75); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.45)'); ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  if (state === 'play' || state === 'pause' || state === 'liqseq') drawHUD();
  if (state === 'liqseq') drawLiqSeq();
  if (state === 'title') drawTitle(); else if (state === 'coin') drawCoinSelect(); else if (state === 'pick') drawPick(); else if (state === 'bet') drawBet(); else if (state === 'over') drawOver(); else if (state === 'collection') drawCollection(); else if (state === 'cardview') drawCardView(); else if (state === 'pause') drawPause();
}
// title screen: falling candles only
let demoT = 0;
function demoUpdate(dt) {
  demoT -= dt; if (demoT <= 0) { demoT = 0.45; const c = Math.floor(rand(0, COLS)); addCand(Math.random() < 0.5 ? 'g' : 'r', c * CW + CW / 2, -50); }
  for (const c of G.cands) { c.y += 230 * dt; if (c.y > H + 100) c.dead = true; } G.cands = G.cands.filter(c => !c.dead);
}

/* ───────────────────────── input ───────────────────────── */
const keys = {};
function toLogicalX(e) { const r = cv.getBoundingClientRect(); return (e.clientX - r.left) / r.width * W; }
function toLogicalY(e) { const r = cv.getBoundingClientRect(); return (e.clientY - r.top) / r.height * H; }
function hitCoinAt(x, y, boxes) { return (boxes || coinChipBoxes()).find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h); }
let drag = null;
function tapAction() {
  audioInit();
  if (state === 'title') enterCoin();
  else if (state === 'over' && overT > 0.4 && !resultActive()) enterCoin();
  else if (state === 'pause') togglePause();
}
cv.addEventListener('pointerdown', e => {
  e.preventDefault(); try { cv.setPointerCapture && cv.setPointerCapture(e.pointerId); } catch (err) { /* synthetic / already-released pointer */ } audioInit();
  const x = toLogicalX(e), y = toLogicalY(e);
  if (state === 'coin') { coinPointer(x, y); return; }
  if (state === 'pick') { pickPointer(x, y); return; }
  if (state === 'bet') { betPointer(x, y, true); return; }
  if (state === 'play' && inRect(CASH_R, x, y)) { if (G.t > 0.2) cashPress(); return; }   // one tap, no confirm (0.2 s guard swallows a carried-over tap)
  if (state === 'over' || state === 'collection' || state === 'cardview') { uiDown(x, y, e); return; }
  if (state === 'title' && RC && inRect(TL.coll, x, y)) { openCollection('title'); return; }
  drag = { id: e.pointerId, x0: x, p0: G.px, type: e.pointerType };
  tapAction();
  if (state === 'play') { drag.p0 = G.px; drag.x0 = x; if (e.pointerType === 'mouse') G.target = x; }
});
cv.addEventListener('pointermove', e => {
  if (state === 'over' || state === 'collection' || state === 'cardview') { uiMove(toLogicalX(e), toLogicalY(e), e); return; }
  if (state === 'bet') { if (BET.drag) betPointer(toLogicalX(e), toLogicalY(e), false); return; }
  if (state !== 'play') return; const x = toLogicalX(e);
  if (e.pointerType === 'mouse') G.target = x;                   // mouse: follow cursor
  else if (drag && drag.id === e.pointerId) G.target = drag.p0 + (x - drag.x0) * 1.15;   // touch: relative drag
});
const endDrag = e => { if (state === 'over' || state === 'collection' || state === 'cardview') uiUp(toLogicalX(e), toLogicalY(e)); BET.drag = false; if (drag && drag.id === e.pointerId) drag = null; };
cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['arrowleft', 'arrowright', ' ', 'arrowup', 'arrowdown'].includes(k)) e.preventDefault();
  if (state === 'bet') {
    if (/^[0-9]$/.test(k)) { BET.typed = (BET.typed + k).replace(/^0+/, '').slice(0, 7); setStake(+BET.typed || 1, true); sfx.chip(); return; }
    if (k === 'backspace') { BET.typed = BET.typed.slice(0, -1); setStake(+BET.typed || 1, true); return; }
    if (k === 'arrowleft') { setStake(BET.stake - 10); return; } if (k === 'arrowright') { setStake(BET.stake + 10); return; }
    if (k === 'arrowdown') { setStake(BET.stake - 100); return; } if (k === 'arrowup') { setStake(BET.stake + 100); return; }
    if (k === 'enter' || k === ' ') { if (!e.repeat) startRound(); return; }
    if (k === 'l' || k === 's') { if (!e.repeat) { BET.pick = k === 'l' ? 'long' : 'short'; sfx.chip(); } return; }
    if (k === 'escape') { enterPick(); return; }
  }
  if (state === 'pick') {
    if (k === 'arrowleft' || k === 'l' || k === 'arrowup' || k === '1') { if (!e.repeat) setPick('long'); return; }
    if (k === 'arrowright' || k === 's' || k === 'arrowdown' || k === '2') { if (!e.repeat) setPick('short'); return; }
    if (k === 'escape' || k === 'backspace') { enterCoin(); return; }
    return;
  }
  if (state === 'coin') {
    if (k === 'arrowleft' || k === 'a' || k === 'arrowup') { setCoin(COIN_ORDER[(COIN_ORDER.indexOf(FEED.coin) + 2) % 3]); return; }
    if (k === 'arrowright' || k === 'd' || k === 'arrowdown') { setCoin(COIN_ORDER[(COIN_ORDER.indexOf(FEED.coin) + 1) % 3]); return; }
    if (k === '1') setCoin('BTC'); if (k === '2') setCoin('ETH'); if (k === '3') setCoin('SOL');
    if (k === 'enter' || k === ' ') { if (!e.repeat) confirmCoin(); return; }
    if (k === 'escape') { state = 'title'; return; }
  }
  if (state === 'over' && !e.repeat) { if (k === ' ' || k === 'enter' || k === 'arrowright' || k === 's' || k === 'c') { packKey(k, e); return; } }
  if ((state === 'collection' || state === 'cardview') && cardsKey(k)) return;
  if (state === 'title' && k === 'c' && RC) { openCollection('title'); return; }
  if (state === 'play' && (k === 'c' || k === 'x') && !e.repeat) { cashPress(); return; }
  if (k === 'arrowleft' || k === 'a') keys.l = true; if (k === 'arrowright' || k === 'd') keys.r = true;
  if (e.repeat) return;
  if (k === ' ' || k === 'enter') tapAction();
  if (k === 'p' || k === 'escape') togglePause();
  if (k === 'm') { audioInit(); setMute(!A.muted); }
});
addEventListener('keyup', e => { const k = e.key.toLowerCase(); if (k === 'arrowleft' || k === 'a') keys.l = false; if (k === 'arrowright' || k === 'd') keys.r = false; });
setInterval(() => { /* fixed-rate keyboard steering independent of frame rate */ if (state === 'play' && (keys.l || keys.r)) G.target += ((keys.r ? 1 : 0) - (keys.l ? 1 : 0)) * latSpeed() * 0.008; }, 8);
function togglePause() { if (state === 'play') { state = 'pause'; A.musicOn = false; } else if (state === 'pause') { state = 'play'; last = performance.now(); A.musicOn = true; } }
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') togglePause(); });
addEventListener('blur', () => { if (state === 'play') togglePause(); });

// handy for automated tests
window.__pd = {
  get state() { return state; }, get G() { return G; }, PF, startRun, W, H, PY, PR,
  skip(t) { G.t += t; }, setBest(v) { best = v; },
  tune(o) { if (o.LIQ_P0 != null) LIQ_P0 = o.LIQ_P0; if (o.RED_EASE != null) RED_EASE = o.RED_EASE; }, FEED, update, pRed, baseRed, setCoin, coinChipBoxes, feedApplyPrice, feedMock, feedGoOffline, LIVE_MARKER, PRO_MARKER, LIFE_MARKER, LEV_MARKER, REKT_MARKER, SPEED_MARKER, LIQ_MARKER, qof,
  get bank() { return bank; }, BET, BL, CL, CASH_R, enterCoin, confirmCoin, enterPick, setPick, flipPick, enterBet, PL, PICK_MARKER, CAP_HOLD_MARKER, LEV_UNIT, GREEN_UNIT, atCap, CALM_EVERY, CALM_DUR, judgePick, settlePayout, pickLive, projected, feedRates, feedTopUp, feedRest, restPrice, fieldClear, calmHold, startRound, endRound, cashOut, cashPress, checkDay, switchIdentity, setStake, addMult, hit, lifeCap, redLoss, growth, levGain, trapLoss, spawnRow, spawnCage100, spawn10x, planCage100, validateCagePlan, laneClearance, gapClearance, pathNeed, pickTrapLev, momUnit, isGreen, hash53, bankSave, bankLoad, addCand, COLS, CW,
  speed, speedTarget, tickSpeedF, speedMult, moveBoost, latSpeed, baseFall, planFallSpeed, cageRowDy, lev100Ready, rowInterval,
  liqChance, liqForbiddenCols, pickLiqCol, armLiqWarn, spawnLiqAt, releaseLiq, beginLiq, updateLiqSeq, skipLiqSeq, simRound, liqAppearY, liqTimeF, liqGreedF, liqFallF, steerLiq, tryArmLiq, tickLiqWarns, drawLiqWarns,
  RC, CARDS_MARKER, PK, OL, TL, COLL, TOAST, packSkip, packSkipNow, packUpdate, tearAdvance, packFinish, openCollection, collBack, collLayout, collSort, viewCard, shareCard, exportCollection, cardStatsFromRound, cardsAtRoundEnd, priceNow, packsOpened, pfRunQueued, collRefresh,
  setClock(ms) { clockOffset = ms; }, msToReset, utcDay, fmt, bankKey,
  consts: { START_BANK, BANK_CAP, M_START, M_CAP, CAP_AT, M_GREEN, M_GREEN_PCT, M_WHALE, M_WHALE_PCT, M_RED_FLAT, M_RED_FRAC, M_RUG, M_RUG_PCT, M_CLOSE, M_BULLSTART, M_BULL_PCT, M_DRAIN, LEV_ADD, LEV_PCT, LEV_P3, LEV_P10, LEV_PTRAP, LEV_P100, PATH_PAD, LAT_PAD, LAT_BASE, MOVE_BOOST_K, SPEED_KNEE, SPEED_MAX, SPEED_EASE_DOWN, SPEED_EASE_UP, CAGE_ROWS, CAGE_FALL, CAGE_GAP_W, CAGE_RED_W, LEV100_T0, LEV100_TSPAN, LEV100_RM, LEV100_STREAK, LIQ_T0, LIQ_CD, LIQ_WARN_MIN, LIQ_WARN_MAX, LIQ_MIN_TRAVEL, LIQ_P0, LIQ_HOME_RM, LIQ_HOME_SPD, LIQ_HOME_MAX, LIQ_SEQ, TIME_LIMIT }
};

initPlayFun();
feedInit();
requestAnimationFrame(frame);
})();
