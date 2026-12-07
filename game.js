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
const M_START = 1.0, M_CAP = 100; // absolute max (3 lives); see lifeCap()
const CAP_AT = [0, 10, 50, 100];  // max multiplier by remaining lives: 1→10x, 2→50x, 3→100x
const M_GREEN = 0.035, M_GREEN_PCT = 0.005;   // additive + % of current, % scales with streak only
const M_WHALE = 0.22, M_WHALE_PCT = 0.04;
const M_RED_FLAT = 1.0, M_RED_FRAC = 0.35;    // red hits take max(1.00x, 35% of current)
const M_RUG = 0.25, M_RUG_PCT = 0.03;
const M_CLOSE = 0.005, M_BULLSTART = 0.20, M_BULL_PCT = 0.03, M_DRAIN = 0.003;
// Leveraged candles: reward = additive×gainF + current×pct (pct is not streak-scaled).
// 3x is a juicy bump, 10x a solid jump, 100x a huge leap — life caps still apply.
const LEV_ADD = { 3: 0.10, 10: 0.40, 100: 1.80 };
const LEV_PCT = { 3: 0.08, 10: 0.22, 100: 0.70 };
const LEV_P3 = 0.12;          // per normal row, 3x green (easy)
const LEV_P10 = 0.028;        // per row after 12s, 10x green (uncommon, flanked)
const LEV_PTRAP = 0.07;       // per normal row, red trap (shifted by live momentum)
const LEV_TRAP_MIX = [3, 3, 3, 3, 3, 3, 3, 10, 10, 100];  // 70% 3x, 20% 10x, 10% 100x
const PATH_PAD = 20;          // extra px beyond 2×PR for a cage/10x lane to count as reachable
const LAT_PAD = 24;           // extra px of lateral travel required between zig-zag cage rows
const LAT_BASE = 620;         // keyboard lateral speed at 1.00× game speed, px/s
const MOVE_BOOST_K = 0.70;    // rocket move boost = 1 + K×(speedF−1)
const SPEED_KNEE = 10;        // multiplier at or below this: original speed
const SPEED_MAX = 1.90;       // speed factor at 100x
const SPEED_EASE_DOWN = 1.0;  // seconds time-constant when the multiplier drops
const SPEED_EASE_UP = 0.35;   // faster ease-in after a gain
const LEV_P100 = 0.30;        // per-round chance a 100x cage is even allowed
const LEV100_T0 = 45, LEV100_TSPAN = 45;  // only after a random time in 45–90s
const LEV100_RM = 8, LEV100_STREAK = 12;  // need rm≥8 or streak≥12
const CAGE_ROWS = 5, CAGE_FALL = 1.22, CAGE_GAP_W = 2, CAGE_RED_W = 22;
const BANK_SALT = 'pd1|candles|';
const LS_COIN = 'pumpdodge_coin_v1';
const WAGER_MARKER = 'WAGER-BANK-v1';
const LIVE_MARKER = 'LIVE-TICKER-CB-v1';
const PRO_MARKER = 'PRO-CANDLES-v1';
const LIFE_MARKER = 'LIFE-ROCKET-v1';
const LEV_MARKER = 'LEV-CANDLES-v1';
const REKT_MARKER = 'REKT-ROCKET-v1';
const SPEED_MARKER = 'SPEED-100X-v1';   // Pages deploy marker — also in index.html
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
  ws: null, pollTimer: 0, reconnectT: 0, backoff: 1000, resting: false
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
function feedApplyPrice(price, ts, coin) {
  if (!(price > 0) || !isFinite(price)) return;
  const id = (coin && COINS[coin]) ? coin : FEED.coin;
  const Q = qof(id);
  const t = ts || Date.now();
  Q.price = price; Q.lastTick = t;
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
async function feedRest() {
  if (FEED.mock || FEED.resting) return;
  FEED.resting = true;
  try {
    await Promise.all(COIN_ORDER.map(async id => {
      try {
        const r = await withTO(fetch('https://api.coinbase.com/v2/prices/' + COINS[id].id + '/spot'), 4000);
        const j = await r.json();
        const p = parseFloat(j && j.data && j.data.amount);
        if (p > 0) feedApplyPrice(p, Date.now(), id);
      } catch (e) { /* try batch fallback below */ }
    }));
    const missing = COIN_ORDER.filter(id => !qof(id).price);
    if (missing.length) {
      const ids = missing.map(id => COINS[id].gecko).join(',');
      const r = await withTO(fetch('https://api.coingecko.com/api/v3/simple/price?ids=' + ids + '&vs_currencies=usd'), 4000);
      const j = await r.json();
      for (const id of missing) {
        const p = j && j[COINS[id].gecko] && j[COINS[id].gecko].usd;
        if (p > 0) feedApplyPrice(+p, Date.now(), id);
      }
    }
  } catch (e) { /* stay quiet; stale logic marks offline */ }
  finally { FEED.resting = false; }
}
function startPolling() {
  if (FEED.mock || FEED.pollTimer) return;
  feedRest();
  FEED.pollTimer = setInterval(() => { if (!FEED.mock) feedRest(); }, 2500);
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
      try { ws.send(JSON.stringify({ type: 'subscribe', product_ids: ALL_PRODUCTS, channels: ['ticker'] })); } catch (e) {}
    };
    ws.onmessage = ev => {
      try {
        const m = JSON.parse(ev.data);
        const id = m.product_id && PRODUCT_TO_COIN[m.product_id];
        if (m.type === 'ticker' && id && m.price) {
          feedApplyPrice(+m.price, Date.now(), id);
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
      PF.ogp.on('GamePause', () => { if (state === 'play') { PF.sdkPaused = true; togglePause(); } });
      PF.ogp.on('GameResume', () => { if (PF.sdkPaused && state === 'pause') togglePause(); PF.sdkPaused = false; });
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
let best = parseFloat(localStorage.getItem(LS_BEST) || '0') || 0;   // best round multiplier
let G = null, overT = 0, newBest = false, time = 0;
const bg = { grid: 0, ghosts: [], stars: [] };
for (let i = 0; i < 10; i++) bg.ghosts.push({ x: rand(0, W), y: rand(0, H), h: rand(14, 42), w: rand(6, 12), wickUp: rand(4, 18), wickDn: rand(4, 18), up: Math.random() < 0.55, v: rand(0.25, 0.6) });
for (let i = 0; i < 50; i++) bg.stars.push({ x: rand(0, W), y: rand(0, H), r: rand(0.4, 1.4), v: rand(8, 28) });
const bgStreaks = [];
for (let i = 0; i < 18; i++) bgStreaks.push({ x: rand(0, W), y: rand(0, H), len: rand(22, 56), v: rand(1.15, 1.85), a: rand(0.1, 0.22) });

function newGame() {
  return { t: 0, score: 0, lives: 3, streak: 0, bestStreak: 0, shield: false, invuln: 0, bull: 0, bullNext: 25, bullCount: 0,
    cands: [], parts: [], texts: [], shake: 0, flash: 0, flashCol: '#fff', spawnT: 0.6, rugT: 17, rugWarn: 0, rugGap: 2, gapCol: 2,
    px: W / 2, vx: 0, target: W / 2, hist: [100], histT: 0, rm: M_START, peakM: M_START, stake: 0, practice: false, reason: '', day: utcDay(), cashArm: 0, final: 1, payout: 0, net: 0, caught: 0, dodged: 0, rugs: 0, hitstop: 0, combo: 0, banner: '', bannerT: 0, rugPending: false, capFlash: 0, capUp: 0, crashT: 0, crashFrom: M_START, crashDur: 0, speedF: 1, lev100: false, lev100Ok: Math.random() < LEV_P100, lev100At: LEV100_T0 + Math.random() * LEV100_TSPAN, trapCD: 0, cageUntil: 0 };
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
const baseRed = () => clamp(0.28 + (G ? G.t : 0) * 0.0028, 0.28, 0.62);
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
  const add = (LEV_ADD[lev] || 0) * gainF();
  const pct = LEV_PCT[lev] || 0;
  return add + (G.rm || 0) * pct;
}
function trapLoss(lev, rm) {
  if (lev >= 100) return rm || 0;                         // liquidate: drop to 0
  if (lev >= 10) return Math.max(3.0, (rm || 0) * 0.70);
  return Math.max(1.5, (rm || 0) * 0.50);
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

const BET = { stake: 100, typed: '', drag: false };
function clampStake() { BET.stake = bank.bal <= 0 ? 0 : clamp(Math.round(BET.stake || 1), 1, bank.bal); }
function setStake(n, keepTyped) { BET.stake = bank.bal <= 0 ? 0 : clamp(Math.round(n), 1, bank.bal); if (!keepTyped) BET.typed = ''; }
function enterCoin() {
  checkDay(); G = newGame(); state = 'coin'; A.musicOn = false;
}
function confirmCoin() {
  if (state !== 'coin' && state !== 'title') return;
  enterBet();
}
function enterBet() {
  checkDay(); G = newGame(); state = 'bet'; A.musicOn = false; BET.typed = ''; BET.drag = false;
  setStake(bank.lastStake || 100);
}
function startRound() {
  if (state !== 'bet') return;
  checkDay();
  const practice = bank.bal <= 0;
  const stake = practice ? 0 : clamp(Math.round(BET.stake || 1), 1, bank.bal);
  if (!practice) { bank.bal -= stake; bank.lastStake = stake; bankSave(); }   // stake leaves the bankroll up front
  startRun();
  G.stake = stake; G.practice = practice; G.day = bank.day;
  if (!practice) sfx.allin(); else sfx.start();
}
function startRun() {
  audioInit(); G = newGame(); state = 'play'; newBest = false; A.musicOn = true; A.nextT = 0;
  G.px = G.target = W / 2; sfx.start(); banner('GO!', 0.8);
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
  G.lev100 = true;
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
}

/* ───────────────────────── effects ───────────────────────── */
function burst(x, y, col, n, spd = 160, life = 0.6, size = 3) {
  for (let i = 0; i < n; i++) { const a = rand(0, 6.283), s = rand(0.3, 1) * spd;
    G.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 30, life: rand(0.4, 1) * life, max: life, col, size: rand(size * 0.5, size * 1.4) }); }
}
function floatText(txt, x, y, col = '#fff', size = 16) { G.texts.push({ txt, x, y, col, size, t: 0, life: 0.9 }); }
function shake(v) { G.shake = Math.max(G.shake, v); }
function flash(col, v) { G.flash = v; G.flashCol = col; }
function addMult(d, x, y, col, label) {
  if (state !== 'play') return;
  const cap = lifeCap();
  G.rm = clamp(G.rm + d, 0, cap); G.peakM = Math.max(G.peakM, G.rm);
  floatText((label ? label + ' ' : '') + (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(2) + 'x', x, y, col || '#fff', label ? 14 : 16);
  if (d > 0 && G.rm >= cap - 1e-9) endRound('max');
}

/* ───────────────────────── update ───────────────────────── */
function hit(c) {
  if (G.invuln > 0) return;
  c.dead = true; burst(c.x, c.y, RED, 36, 340, 0.9, 4.5);
  if (G.shield) { G.shield = false; G.invuln = 0.9; sfx.shield(); shake(7); flash(CYAN, 0.25); floatText('SHIELD BROKEN', G.px, PY - 40, CYAN, 15); burst(G.px, PY, CYAN, 18, 220); return; }
  const before = G.rm, lev = c.lev || 0;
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
  else floatText((lev ? ('TRAP ' + lev + 'x −') : 'RED −') + (before - next).toFixed(2) + 'x', c.x, PY - 64, RED, lev ? 20 : 18);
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
// Settle the round: payout = floor(stake × final multiplier) goes back into the bankroll (stake was deducted at the start).
function endRound(reason) {
  if (state !== 'play') return;
  state = 'over'; overT = 0; G.reason = reason; G.closed = reason === 'closed'; G.bannerT = 0; G.rugWarn = 0; G.cashArm = 0; A.musicOn = false;
  const m = clamp(G.rm, 0, M_CAP); G.final = m;   // absolute 100x ceiling; a death still pays the post-hit multiplier
  if (G.practice) { G.payout = 0; G.net = 0; }
  else {
    G.payout = Math.floor(G.stake * m + 1e-9); G.net = G.payout - G.stake;
    if (G.day !== utcDay()) { G.rolled = true; checkDay(); G.payout = 0; G.net = -G.stake; }   // 00:00 UTC passed mid-round: round isn't counted
    else {
      bank.bal = Math.min(BANK_CAP, bank.bal + G.payout); G.capped = bank.bal >= BANK_CAP;
      bank.rounds++; bank.peak = Math.max(bank.peak || 0, bank.bal); bankSave();
    }
  }
  G.balAfter = bank.bal;
  if (reason === 'max' || G.net > 0) sfx.best(); else sfx.over();
  if (m > best) { best = m; newBest = true; try { localStorage.setItem(LS_BEST, String(best)); } catch (e) { } }
  if (PF.ogp && !G.practice) setTimeout(flushScore, 900);
}
function cashOut() { if (state === 'play') endRound('cash'); }
function cashPress() { if (state !== 'play') return; if (G.cashArm > 0) cashOut(); else { G.cashArm = 1.6; sfx.chip(); } }
function collect(c) {
  c.dead = true;
  if (c.type === 'dia') { G.shield = true; sfx.gem(); burst(c.x, c.y, CYAN, 20, 200); floatText('DIAMOND HANDS', c.x, c.y - 20, CYAN, 15); flash(CYAN, 0.15); return; }
  G.streak++; G.caught++; G.bestStreak = Math.max(G.bestStreak, G.streak);
  const gf = gainF();
  if (c.lev && c.type === 'g') {
    const d = levGain(c.lev);
    sfx.lev(c.lev); shake(c.lev >= 100 ? 12 : c.lev >= 10 ? 8 : 5);
    flash(c.lev >= 100 ? GOLD : GREEN, c.lev >= 100 ? 0.4 : 0.22);
    burst(c.x, c.y, c.lev >= 100 ? GOLD : GREEN, c.lev >= 100 ? 42 : 24, 320, 0.9, 4);
    banner('LEVERAGE ' + c.lev + 'x!', c.lev >= 100 ? 1.8 : 1.3);
    floatText('LEVERAGE ' + c.lev + 'x!', c.x, c.y - 28, c.lev >= 100 ? GOLD : GREEN, c.lev >= 100 ? 26 : 20);
    addMult(d, c.x, c.y - 50, c.lev >= 100 ? GOLD : GREEN);
  } else if (c.type === 'whale') { addMult(growth(M_WHALE, M_WHALE_PCT), c.x, c.y - 20, GOLD, 'WHALE'); sfx.whale(); burst(c.x, c.y, GOLD, 30, 280, 0.8, 4); shake(6); flash(GOLD, 0.15); }
  else { addMult(growth(M_GREEN, M_GREEN_PCT), c.x, c.y - 16, GREEN); sfx.catch(G.streak - 1); burst(c.x, c.y, GREEN, 10, 150); }
  if (state !== 'play') return;
  if (G.streak > 0 && G.streak % 5 === 0) { floatText('GAIN ×' + gainF().toFixed(2).replace(/0$/, ''), G.px, PY - 56, GOLD, 18); shake(3); }
  if (G.streak >= G.bullNext && G.bull <= 0) { G.bull = 8; G.bullNext += 25; G.bullCount++; banner('BULL RUN!  gains 2x', 1.4); sfx.bull(); flash(GREEN, 0.3); shake(8); addMult(M_BULLSTART + G.rm * M_BULL_PCT, G.px, PY - 80, GREEN, 'BULL RUN');
    for (const k of G.cands) if (k.type === 'r') { k.type = 'g'; k.bullG = true; k.lev = 0; burst(k.x, k.y, GREEN, 6, 120); } }
}
function update(dt) {
  G.t += dt;
  if (G.t >= TIME_LIMIT) { G.t = TIME_LIMIT; endRound('closed'); return; }
  if (G.hitstop > 0) { G.hitstop -= dt; dt = 0; }
  G.cashArm = Math.max(0, G.cashArm - dt);
  G.capFlash = Math.max(0, (G.capFlash || 0) - dt);
  G.capUp = Math.max(0, (G.capUp || 0) - dt);
  G.crashT = Math.max(0, (G.crashT || 0) - dt);
  if (G.bull <= 0) G.rm = Math.max(0, G.rm - M_DRAIN * dt);      // slow time drain: sitting still slowly bleeds the multiplier
  tickSpeedF(dt);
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
    if (G.rugT <= 0 && G.t > 12 && !(G.cageUntil && G.t < G.cageUntil)) { G.rugT = rand(16, 22); G.rugGap = clamp(G.gapCol + ri(-2, 2), 0, COLS - (G.t > 90 ? 1 : 2)); G.rugWarn = 1.15; sfx.warn(); banner('RUG PULL INCOMING!', 1.4); flash(RED, 0.2); }
    else if (G.spawnT <= 0) { spawnRow(false); G.spawnT += rowInterval(); }
  }
  // candles
  for (const c of G.cands) {
    c.y += sp * dt * (c.fall || 1);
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
    for (const c of G.cands) if (c.lev && !c.dead && Math.random() < 0.35) {
      const col = isGreen(c) ? (c.lev >= 100 ? GOLD : GREEN) : RED;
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
  if (state === 'play' || state === 'pause' || state === 'over') drawPriceChart();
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
function drawPriceChart() {
  const Q = qof ? qof() : null;
  const bars = Q && Q.ohlc && Q.ohlc.length > 2 ? Q.ohlc : null;
  const liveH = FEED.hist.length > 1 ? FEED.hist : null;
  const top = 122, bot = 214, x0 = 8, x1 = W - 46;
  let lo, hi;
  if (bars) {
    lo = Infinity; hi = -Infinity;
    for (const b of bars) { if (b.l < lo) lo = b.l; if (b.h > hi) hi = b.h; }
  } else if (liveH) {
    lo = Infinity; hi = -Infinity;
    for (const s of liveH) { if (s.p < lo) lo = s.p; if (s.p > hi) hi = s.p; }
  } else if (G.hist.length > 1) {
    lo = 0; hi = Math.max(60, ...G.hist);
  } else return;
  const pad = (hi - lo) * 0.16 || (lo * 0.0004) || 1;
  lo -= pad; hi += pad;
  const Y = pv => lerp(bot, top, (pv - lo) / (hi - lo));
  ctx.fillStyle = 'rgba(6,10,20,0.28)'; ctx.fillRect(0, top - 10, W, bot - top + 20);
  ctx.strokeStyle = 'rgba(140,160,200,0.10)'; ctx.lineWidth = 1;
  const steps = 4;
  for (let i = 0; i <= steps; i++) {
    const py = lerp(bot, top, i / steps), pv = lo + (hi - lo) * (i / steps);
    ctx.beginPath(); ctx.moveTo(x0, Math.round(py) + 0.5); ctx.lineTo(W - 6, Math.round(py) + 0.5); ctx.stroke();
    if (bars || liveH) text(fmtAxis(pv), W - 6, py - 2, 8, 'rgba(180,195,230,0.50)', 'right', 600, false);
  }
  if (bars) {
    const n = bars.length, slots = 48, slot = (x1 - x0) / slots, bw = Math.min(5.5, slot * 0.68);
    const origin = x1 - n * slot;   // right-aligned, so early ticks stay small
    ctx.globalAlpha = 0.82;
    for (let i = 0; i < n; i++) {
      const b = bars[i], x = origin + slot * (i + 0.5);
      const col = b.c >= b.o ? C_UP : C_DN;
      const yO = Y(b.o), yC = Y(b.c);
      ctx.strokeStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, Y(b.h)); ctx.lineTo(x, Y(b.l)); ctx.stroke();
      ctx.fillStyle = col; ctx.fillRect(x - bw / 2, Math.min(yO, yC), bw, Math.max(1, Math.abs(yC - yO)));
    }
    ctx.globalAlpha = 1;
    const last = bars[n - 1].c, y = Y(last), up = last >= bars[0].o;
    ctx.strokeStyle = up ? 'rgba(38,166,154,0.55)' : 'rgba(239,83,80,0.55)';
    ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); ctx.setLineDash([]);
    const tag = fmtAxis(last), tw = Math.max(36, tag.length * 5.2 + 6);
    ctx.fillStyle = up ? C_UP : C_DN; ctx.fillRect(W - 8 - tw, y - 7, tw, 13);
    text(tag, W - 11, y + 3, 8, '#071016', 'right', 800, false);
  } else if (liveH) {
    const n = liveH.length, X = i => lerp(x0, x1, n <= 1 ? 1 : i / (n - 1));
    const up = liveH[n - 1].p >= liveH[0].p, col = up ? C_UP : C_DN;
    ctx.beginPath(); ctx.moveTo(X(0), bot);
    for (let k = 0; k < n; k++) ctx.lineTo(X(k), Y(liveH[k].p));
    ctx.lineTo(X(n - 1), bot); ctx.closePath();
    ctx.fillStyle = up ? 'rgba(38,166,154,0.08)' : 'rgba(239,83,80,0.08)'; ctx.fill();
    ctx.beginPath(); for (let k = 0; k < n; k++) k ? ctx.lineTo(X(k), Y(liveH[k].p)) : ctx.moveTo(X(k), Y(liveH[k].p));
    ctx.strokeStyle = up ? 'rgba(38,166,154,0.55)' : 'rgba(239,83,80,0.55)'; ctx.lineWidth = 1.25; ctx.stroke();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(X(n - 1), Y(liveH[n - 1].p), 2.2, 0, 6.283); ctx.fill();
  } else if (G.hist.length > 1) {
    const h = G.hist, mx = hi, X = k => lerp(x0, x1, k / Math.max(h.length - 1, 1) * Math.min(1, h.length / 40));
    ctx.beginPath(); ctx.moveTo(x0, bot);
    for (let k = 0; k < h.length; k++) ctx.lineTo(X(k), lerp(bot, top, h[k] / mx));
    const ex = X(h.length - 1), ey = lerp(bot, top, h[h.length - 1] / mx);
    ctx.lineTo(ex, bot); ctx.closePath(); ctx.fillStyle = 'rgba(38,166,154,0.07)'; ctx.fill();
    ctx.beginPath(); for (let k = 0; k < h.length; k++) { const px = X(k), py = lerp(bot, top, h[k] / mx); k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.strokeStyle = 'rgba(38,166,154,0.35)'; ctx.lineWidth = 1.25; ctx.stroke();
    ctx.fillStyle = C_UP; ctx.beginPath(); ctx.arc(ex, ey, 2.2, 0, 6.283); ctx.fill();
  }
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
    if (!green && c.lev >= 100) text('LIQ', x, y + 5, 11, '#fff', 'center', 800, false);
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
  sv.forEach((v, i) => L.steps.push({ v, x: sx0 + i * (sw + sg), y: 292, w: sw, h: 28 }));
  const cl = [['10%', 0.1], ['25%', 0.25], ['50%', 0.5], ['ALL IN', 1]], cw = 74, cg = 8, cx0 = (W - (4 * cw + 3 * cg)) / 2;
  cl.forEach(([l, f], i) => L.chips.push({ l, f, x: cx0 + i * (cw + cg), y: 332, w: cw, h: 34 }));
  return L;
})();
function betPointer(x, y, down) {
  if (down) {
    if (inRect(BL.start, x, y)) { startRound(); return; }
    if (inRect(BL.market, x, y)) { enterCoin(); sfx.chip(); return; }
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
  text(fmt(bank.bal) + ' pts', W / 2, 146, 36, busted ? RED : GOLD);
  text('resets in ' + fmtClock(msToReset()) + '  (00:00 UTC)', W / 2, 166, 11, '#7f93c9', 'center', 700, false);
  if (bank.forfeit) text('bankroll check failed — practice only until reset', W / 2, 184, 11, RED, 'center', 700, false);
  if (busted) {
    text('BUSTED FOR TODAY', W / 2, 258, 30, RED);
    text('Come back after the reset for a fresh 1,000.', W / 2, 288, 13, '#cfd8ff', 'center', 600, false);
    text('Free practice rounds don’t touch your balance.', W / 2, 310, 12, '#8fa3d9', 'center', 600, false);
    text('Round multiplier shows how a stake would have done.', W / 2, 330, 11, '#7f93c9', 'center', 600, false);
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
    text('Greens raise the multiplier, reds cut it hard. Starts at 1.00x.', W / 2, 396, 11, '#9fb3e8', 'center', 600, false);
    text('Max 100x with 3 lives · 50x with 2 · 10x with 1  (auto cash-out)', W / 2, 412, 11, GOLD, 'center', 700, false);
    text('1.00x returns ' + fmt(BET.stake) + '   ·   3-life 100x pays ' + fmt(Math.min(BET.stake * 100, 1e12)), W / 2, 428, 11, '#cfd8ff', 'center', 700, false);
    text('Payout = stake × final multiplier (0.00x loses the stake)', W / 2, 442, 11, '#7f93c9', 'center', 600, false);
  }
  const pulse = 1 + Math.sin(time * 4) * 0.03;
  ctx.save(); ctx.translate(W / 2, 488); ctx.scale(pulse, pulse); ctx.translate(-W / 2, -488);
  pill(BL.start, busted ? 'rgba(143,163,217,0.15)' : 'rgba(25,240,160,0.18)', busted ? '#8fa3d9' : GREEN, 2.5);
  text(busted ? 'PRACTICE ROUND' : 'START ROUND', W / 2, 496, 21, busted ? '#cfd8ff' : GREEN, 'center', 800, false);
  ctx.restore();
  const mom = FEED.hasMomentum, mcol = !mom ? '#9fb3e8' : FEED.smoothed > 0.02 ? C_UP : FEED.smoothed < -0.02 ? C_DN : '#cfd8ff';
  text(FEED.coin + '  ' + fmtPrice(FEED.price) + (mom ? '  ' + fmtPct(FEED.smoothed) : '') + '   ·  change market', W / 2, 92, 11, mcol, 'center', 700, false);
  text('green +0.035x and 0.5%  ·  red loses max(1.00x, 35%)  ·  grab 3x / 10x / 100x leverage, dodge traps', W / 2, 580, 9, '#6f82b8', 'center', 600, false);
  text('Stake leaves your bankroll when the round starts.', W / 2, 594, 10, '#6f82b8', 'center', 600, false);
  drawTicker(620);
}

const CASH_R = { x: W / 2 - 76, y: 76, w: 152, h: 26 };
function drawHUD() {
  if (state !== 'over') drawTicker(state === 'play' && G.t > TIME_LIMIT - 30 ? 600 : 614);
  ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(0, 0, W, 3); ctx.fillStyle = G.t > TIME_LIMIT - 30 ? GOLD : GREEN; ctx.fillRect(0, 0, W * clamp(G.t / TIME_LIMIT, 0, 1), 3);
  if (state === 'play' && G.t > TIME_LIMIT - 30) text('MARKET CLOSES IN ' + Math.ceil(TIME_LIMIT - G.t) + 's', W / 2, 630, 12, GOLD, 'center', 800, true);
  const cap = lifeCap(), crashing = (G.crashT || 0) > 0;
  const crashDur = G.crashDur || 0.6;
  const shown = crashing ? lerp(G.rm, G.crashFrom, clamp(G.crashT / crashDur, 0, 1)) : G.rm;
  const mcol = crashing ? RED : (shown >= 1.0 ? GREEN : shown >= 0.5 ? GOLD : RED);
  const mSize = crashing ? 38 + G.crashT * 14 : 38;
  text(shown.toFixed(2) + 'x', W / 2, 48, mSize, mcol);
  text(G.practice ? 'PRACTICE · NO STAKE' : 'PAYOUT ' + fmt(G.stake * shown), W / 2, 66, 12, G.practice ? '#8fa3d9' : GOLD, 'center', 800, false);
  for (let i = 0; i < 3; i++) heart(18 + i * 22, 24, 1.15, i < G.lives);
  const capFlash = G.capFlash || 0, capUp = G.capUp || 0;
  const capCol = capFlash > 0 ? RED : (capUp > 0 ? GOLD : '#cfd8ff');
  const capShake = capFlash > 0 ? Math.sin(time * 40) * 3 * capFlash : 0;
  const capSize = 11 + (capFlash > 0 ? capFlash * 5 : 0) + (capUp > 0 ? capUp * 3 : 0);
  text('MAX ' + cap + 'x', 84 + capShake, 28, capSize, capCol, 'left', 800, true);
  if (G.shield) { ctx.fillStyle = CYAN; ctx.beginPath(); ctx.moveTo(18, 41); ctx.lineTo(28, 46); ctx.lineTo(18, 58); ctx.lineTo(8, 46); ctx.closePath(); ctx.fill(); }
  if (!G.practice) text('STAKE ' + fmt(G.stake), 12, 80, 11, '#8fa3d9', 'left', 700, false);
  const smHud = speedMult();
  if ((state === 'play' || state === 'pause') && smHud > 1.02) text('SPEED ' + smHud.toFixed(1) + 'x', 12, 96, 11, GOLD, 'left', 800, false);
  const gf = gainF();
  text('×' + gf.toFixed(2).replace(/0$/, ''), W - 52, 48, 26, gf >= 2 ? GOLD : gf > 1 ? GREEN : '#cfd8ff', 'right');
  const into = (G.streak % 5) / 5; ctx.fillStyle = 'rgba(255,255,255,0.12)'; rr(W - 112, 56, 60, 6, 3); ctx.fill();
  ctx.fillStyle = GREEN; rr(W - 112, 56, 60 * (Math.floor(G.streak / 5) >= 6 ? 1 : into), 6, 3); ctx.fill();
  text('STREAK ' + G.streak, W - 52, 76, 11, '#8fa3d9', 'right', 700, false);
  if (state === 'play' || state === 'pause') {
    const armed = G.cashArm > 0, r = CASH_R;
    pill(r, armed ? 'rgba(255,210,74,0.28)' : 'rgba(255,210,74,0.1)', armed ? GOLD : 'rgba(255,210,74,0.5)', armed ? 2.5 : 1.5);
    text(armed ? 'TAP AGAIN TO CASH OUT' : 'CASH OUT', r.x + r.w / 2, r.y + 18, armed ? 11 : 13, GOLD, 'center', 800, false);
  }
  if (G.bull > 0) { ctx.fillStyle = 'rgba(25,240,160,0.2)'; rr(60, 110, W - 120, 8, 4); ctx.fill(); ctx.fillStyle = GREEN; rr(60, 110, (W - 120) * (G.bull / 8), 8, 4); ctx.fill(); text('BULL RUN · gains ×2', W / 2, 132, 12, GREEN, 'center', 800, false); }
  if (G.rugWarn > 0) {
    const a = 0.35 + Math.abs(Math.sin(time * 14)) * 0.5, gw = (G.t > 90 ? 1 : 2) * CW;
    ctx.fillStyle = 'rgba(25,240,160,' + (a * 0.22) + ')'; ctx.fillRect(G.rugGap * CW, 0, gw, H);
    ctx.strokeStyle = 'rgba(25,240,160,' + a + ')'; ctx.lineWidth = 2; ctx.strokeRect(G.rugGap * CW + 1, 1, gw - 2, H - 2);
    text('SAFE', G.rugGap * CW + gw / 2, 160, 16, GREEN, 'center', 800, true);
    ctx.fillStyle = 'rgba(255,59,92,' + (a * 0.12) + ')'; ctx.fillRect(0, 0, W, H);
  }
  if (G.bannerT > 0) { const k = G.bannerT / G.bannerD, s = 24 + Math.sin((1 - k) * Math.PI) * 6; ctx.globalAlpha = Math.min(1, k * 3);
    text(G.banner, W / 2, 250, s, G.banner.startsWith('RUG') || G.banner.startsWith('MAX') || G.banner.startsWith('LIQ') ? RED : (G.banner.startsWith('LEVERAGE') ? GOLD : GREEN)); ctx.globalAlpha = 1; }
}
function drawFx() {
  ctx.globalCompositeOperation = 'lighter';
  for (const p of G.parts) { ctx.globalAlpha = clamp(p.life / p.max, 0, 1); ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 6.283); ctx.fill(); }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  for (const t of G.texts) { ctx.globalAlpha = clamp(1 - t.t / t.life, 0, 1); text(t.txt, t.x, t.y, t.size * (1 + Math.max(0, 0.3 - t.t) * 1.5), t.col); }
  ctx.globalAlpha = 1;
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
  text(bank.bal > 0 ? 'BANKROLL  ' + fmt(bank.bal) + ' pts' : 'BUSTED · practice rounds still pick a market', W / 2, 548, 13, bank.bal > 0 ? GOLD : RED, 'center', 700, false);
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
  text('drag / ← → to move   ·   M = mute   ·   P = pause', W / 2, 522, 12, '#7f93c9', 'center', 600, false);
  text(bank.bal > 0 ? 'BANKROLL  ' + fmt(bank.bal) + ' pts' : 'BUSTED FOR TODAY', W / 2, 554, 18, bank.bal > 0 ? GOLD : RED);
  text('daily bankroll resets in ' + fmtClock(msToReset()) + ' (00:00 UTC)', W / 2, 572, 10, '#7f93c9', 'center', 600, false);
  text(PF.enabled ? (PF.ogp ? 'play.fun leaderboard ON' : 'connecting to play.fun…') : 'STANDALONE · LEADERBOARD OFF', W / 2, 592, 11, '#5f729f', 'center', 700, false);
  text("Points only. No real money. Not financial advice.", W / 2, 624, 10, '#4b5c88', 'center', 600, false);
}
function drawOver() {
  const k = clamp(overT / 0.35, 0, 1); ctx.fillStyle = 'rgba(4,6,14,' + (0.8 * k) + ')'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = k; ctx.translate(0, (1 - k) * 30);
  const T = { dead: ['RUGGED', RED, 54], closed: ['MARKET CLOSED', GOLD, 40], cash: ['CASHED OUT', GREEN, 46], max: ['MAX PAYOUT!', GOLD, 44] }[G.reason] || ['ROUND OVER', '#fff', 40];
  text('REKT ROCKET', W / 2, 36, 11, GOLD, 'center', 800, false);
  text(T[0], W / 2, 96, T[2], T[1]);
  const mc = G.final >= 1 ? GREEN : G.final >= 0.5 ? GOLD : RED;
  text(G.final.toFixed(2) + 'x', W / 2, 168, 62, mc);
  if (newBest && G.final > 1) text('★ BEST MULTIPLIER ★', W / 2, 190, 13, GOLD, 'center', 800, false);
  if (G.practice) {
    text('PRACTICE ROUND — bankroll unchanged', W / 2, 232, 15, '#cfd8ff', 'center', 700, false);
    text('At ' + G.final.toFixed(2) + 'x a 100-pt stake would return ' + Math.floor(100 * G.final), W / 2, 254, 12, '#8fa3d9', 'center', 600, false);
  } else if (G.rolled) {
    text('00:00 UTC passed mid-round — round not counted', W / 2, 232, 13, RED, 'center', 700, false);
  } else {
    text('STAKE ' + fmt(G.stake) + '   →   PAYOUT ' + fmt(G.payout), W / 2, 224, 14, '#cfd8ff', 'center', 700, false);
    text((G.net >= 0 ? '+' : '−') + fmt(G.net) + ' pts', W / 2, 262, 30, G.net > 0 ? GREEN : G.net < 0 ? RED : '#fff');
    text('BANKROLL  ' + fmt(G.balAfter) + ' pts' + (G.capped ? '  · TABLE LIMIT' : ''), W / 2, 290, 15, GOLD, 'center', 800, false);
  }
  const rows = [['Survived', Math.floor(G.t) + 's'], ['Green candles', G.caught], ['Best streak', G.bestStreak], ['Rugs dodged', G.rugs], ['Highest multiplier', G.peakM.toFixed(2) + 'x']];
  rows.forEach((r, i) => { text(r[0], 80, 332 + i * 24, 13, '#8fa3d9', 'left', 600, false); text(String(r[1]), W - 80, 332 + i * 24, 14, '#fff', 'right', 800, false); });
  text("TODAY'S PEAK " + fmt(bank.peak || 0) + ' · resets in ' + fmtClock(msToReset()), W / 2, 468, 11, '#7f93c9', 'center', 700, false);
  if (PF.statusT > 0) text(PF.status, W / 2, 488, 12, GREEN, 'center', 700, false);
  else if (PF.enabled && PF.busy) text('saving score to play.fun…', W / 2, 488, 12, '#8fa3d9', 'center', 700, false);
  if (overT > 0.4) { const p = 1 + Math.sin(time * 5) * 0.04; ctx.save(); ctx.translate(W / 2, 552); ctx.scale(p, p);
    ctx.fillStyle = 'rgba(25,240,160,0.15)'; rr(-120, -28, 240, 56, 28); ctx.fill(); ctx.strokeStyle = GREEN; ctx.lineWidth = 2.5; rr(-120, -28, 240, 56, 28); ctx.stroke();
    text(bank.bal > 0 ? 'NEXT WAGER' : 'BACK TO THE TABLE', 0, 8, 20, GREEN, 'center', 800, false); ctx.restore(); text('space / enter', W / 2, 604, 11, '#5f729f', 'center', 600, false); }
  ctx.restore();
}
function drawPause() {
  ctx.fillStyle = 'rgba(4,6,14,0.75)'; ctx.fillRect(0, 0, W, H); text('PAUSED', W / 2, 300, 44, '#fff'); text('tap or press P to resume', W / 2, 340, 15, '#9fb3e8', 'center', 600, false);
}

/* ───────────────────────── main loop ───────────────────────── */
let last = performance.now(), lastDayCheck = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.033, (now - last) / 1000); last = now; time += dt;
  try { feedUpdate(dt); } catch (e) {}
  if (time - lastDayCheck > 0.5) { lastDayCheck = time; try { checkDay(); } catch (e) {} }
  if (PF.statusT > 0) PF.statusT -= dt;
  if (state === 'play') update(dt);
  else if (state === 'title' || state === 'bet' || state === 'coin') { demoUpdate(dt); }
  else if (state === 'over') { overT += dt; G.shake = Math.max(0, G.shake - dt * 40); G.flash = Math.max(0, G.flash - dt * 1.6); G.cands.forEach(c => c.y += speed() * dt * 0.15); }
  if (state !== 'pause') updateFx(dt);
  const sp = state === 'pause' ? 0 : (state === 'over' ? 60 : speed());
  ctx.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
  const sh = G.shake; ctx.save(); if (sh > 0) ctx.translate(rand(-sh, sh) * 0.6, rand(-sh, sh) * 0.6);
  drawBackground(sp, state === 'pause' ? 0 : dt);
  for (const c of G.cands) drawCand(c);
  if (state === 'play' || state === 'pause' || state === 'over') drawPlayer();
  drawFx(); ctx.restore();
  if (G.flash > 0) { ctx.globalAlpha = G.flash * 0.6; ctx.fillStyle = G.flashCol; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
  // vignette
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.75); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.45)'); ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  if (state === 'play' || state === 'pause') drawHUD();
  if (state === 'title') drawTitle(); else if (state === 'coin') drawCoinSelect(); else if (state === 'bet') drawBet(); else if (state === 'over') drawOver(); else if (state === 'pause') drawPause();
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
  else if (state === 'over' && overT > 0.4) enterCoin();
  else if (state === 'pause') togglePause();
}
cv.addEventListener('pointerdown', e => {
  e.preventDefault(); cv.setPointerCapture && cv.setPointerCapture(e.pointerId); audioInit();
  const x = toLogicalX(e), y = toLogicalY(e);
  if (state === 'coin') { coinPointer(x, y); return; }
  if (state === 'bet') { betPointer(x, y, true); return; }
  if (state === 'play' && inRect(CASH_R, x, y)) { cashPress(); return; }
  drag = { id: e.pointerId, x0: x, p0: G.px, type: e.pointerType };
  tapAction();
  if (state === 'play') { drag.p0 = G.px; drag.x0 = x; if (e.pointerType === 'mouse') G.target = x; }
});
cv.addEventListener('pointermove', e => {
  if (state === 'bet') { if (BET.drag) betPointer(toLogicalX(e), toLogicalY(e), false); return; }
  if (state !== 'play') return; const x = toLogicalX(e);
  if (e.pointerType === 'mouse') G.target = x;                   // mouse: follow cursor
  else if (drag && drag.id === e.pointerId) G.target = drag.p0 + (x - drag.x0) * 1.15;   // touch: relative drag
});
const endDrag = e => { BET.drag = false; if (drag && drag.id === e.pointerId) drag = null; };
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
    if (k === 'escape') { enterCoin(); return; }
  }
  if (state === 'coin') {
    if (k === 'arrowleft' || k === 'a' || k === 'arrowup') { setCoin(COIN_ORDER[(COIN_ORDER.indexOf(FEED.coin) + 2) % 3]); return; }
    if (k === 'arrowright' || k === 'd' || k === 'arrowdown') { setCoin(COIN_ORDER[(COIN_ORDER.indexOf(FEED.coin) + 1) % 3]); return; }
    if (k === '1') setCoin('BTC'); if (k === '2') setCoin('ETH'); if (k === '3') setCoin('SOL');
    if (k === 'enter' || k === ' ') { if (!e.repeat) confirmCoin(); return; }
    if (k === 'escape') { state = 'title'; return; }
  }
  if (state === 'play' && k === 'c' && !e.repeat) { cashPress(); return; }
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
  FEED, pRed, baseRed, setCoin, coinChipBoxes, feedApplyPrice, feedMock, feedGoOffline, LIVE_MARKER, PRO_MARKER, LIFE_MARKER, LEV_MARKER, REKT_MARKER, SPEED_MARKER, qof,
  get bank() { return bank; }, BET, BL, CL, CASH_R, enterCoin, confirmCoin, enterBet, startRound, endRound, cashOut, cashPress, checkDay, switchIdentity, setStake, addMult, hit, lifeCap, redLoss, growth, levGain, trapLoss, spawnRow, spawnCage100, spawn10x, planCage100, validateCagePlan, laneClearance, gapClearance, pathNeed, pickTrapLev, momUnit, isGreen, hash53, bankSave, bankLoad, addCand, COLS, CW,
  speed, speedTarget, tickSpeedF, speedMult, moveBoost, latSpeed, baseFall, planFallSpeed, cageRowDy, lev100Ready, rowInterval,
  setClock(ms) { clockOffset = ms; }, msToReset, utcDay, fmt, bankKey,
  consts: { START_BANK, BANK_CAP, M_START, M_CAP, CAP_AT, M_GREEN, M_GREEN_PCT, M_WHALE, M_WHALE_PCT, M_RED_FLAT, M_RED_FRAC, M_RUG, M_RUG_PCT, M_CLOSE, M_BULLSTART, M_BULL_PCT, M_DRAIN, LEV_ADD, LEV_PCT, LEV_P3, LEV_P10, LEV_PTRAP, LEV_P100, PATH_PAD, LAT_PAD, LAT_BASE, MOVE_BOOST_K, SPEED_KNEE, SPEED_MAX, SPEED_EASE_DOWN, SPEED_EASE_UP, CAGE_ROWS, CAGE_FALL, CAGE_GAP_W, CAGE_RED_W, LEV100_T0, LEV100_TSPAN, LEV100_RM, LEV100_STREAK }
};

initPlayFun();
feedInit();
requestAnimationFrame(frame);
})();
