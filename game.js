/* PUMP & DODGE — a tiny, original arcade game. No assets, no build step.
   Everything (art, sound) is generated in code. */
(() => {
'use strict';
const CFG = window.PUMPDODGE_CONFIG || {};
const W = 360, H = 640;           // logical portrait resolution
const COLS = 6, CW = W / COLS;
const PY = 548, PR = 15;          // player y and radius
const GREEN = '#19f0a0', RED = '#ff3b5c', GOLD = '#ffd24a', CYAN = '#5be7ff';
const TIME_LIMIT = 180;   // seconds: "market close" — hard cap so every session is 1–3 minutes
const LS_BEST = 'pumpdodge_best_v1';
const LS_COIN = 'pumpdodge_coin_v1';
const LIVE_MARKER = 'LIVE-TICKER-CB-v1';   // Pages deploy marker — also in index.html
const COIN_ORDER = ['BTC', 'ETH', 'SOL'];
const COINS = {
  BTC: { id: 'BTC-USD', gecko: 'bitcoin', scalePct: 0.22 },
  ETH: { id: 'ETH-USD', gecko: 'ethereum', scalePct: 0.32 },
  SOL: { id: 'SOL-USD', gecko: 'solana', scalePct: 0.50 }
};
const WINDOW_MS = 45000, MIN_MOM_MS = 12000, STALE_MS = 8000, OFFLINE_MS = 15000;
const WS_URL = 'wss://ws-feed.exchange.coinbase.com';


const rand = (a, b) => a + Math.random() * (b - a);
const ri = (a, b) => Math.floor(rand(a, b + 1));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* ───────────────────────── live price feed (Coinbase, no API key) ───────────────────────── */
const FEED = {
  coin: (function () { try { const s = localStorage.getItem(LS_COIN); if (s && COINS[s]) return s; } catch (e) {} return 'BTC'; })(),
  price: 0, rawPct: 0, smoothed: 0, hasMomentum: false,
  live: false, offline: false, mock: false,
  samples: [], hist: [], lastTick: 0,
  ws: null, pollTimer: 0, reconnectT: 0, backoff: 1000, resting: false
};
function coinCfg() { return COINS[FEED.coin]; }
function feedApplyPrice(price, ts) {
  if (!(price > 0) || !isFinite(price)) return;
  const t = ts || Date.now();
  FEED.price = price; FEED.lastTick = t;
  if (!FEED.mock) { FEED.live = true; FEED.offline = false; }
  const samples = FEED.samples, last = samples[samples.length - 1];
  if (last && t - last.t < 80 && last.p === price) { recomputeMomentum(t); return; }
  samples.push({ t, p: price });
  const cut = t - 90000; while (samples.length && samples[0].t < cut) samples.shift();
  if (!FEED.hist.length || t - FEED.hist[FEED.hist.length - 1].t > 400) {
    FEED.hist.push({ t, p: price }); while (FEED.hist.length > 160) FEED.hist.shift();
  }
  recomputeMomentum(t);
}
function recomputeMomentum(now) {
  const s = FEED.samples;
  if (s.length < 2 || s[s.length - 1].t - s[0].t < MIN_MOM_MS) { FEED.hasMomentum = false; FEED.rawPct = 0; return; }
  const target = now - WINDOW_MS;
  let a = s[0]; for (let i = 0; i < s.length; i++) { if (s[i].t <= target) a = s[i]; else break; }
  const b = s[s.length - 1];
  if (!(a.p > 0)) return;
  FEED.rawPct = (b.p - a.p) / a.p * 100;
  FEED.hasMomentum = true;
}
function feedUpdate(dt) {
  const target = FEED.hasMomentum ? FEED.rawPct : 0;
  FEED.smoothed += (target - FEED.smoothed) * (1 - Math.exp(-(dt || 0.016) / 2.8));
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
  const c = coinCfg();
  try {
    const r = await withTO(fetch('https://api.coinbase.com/v2/prices/' + c.id + '/spot'), 4000);
    const j = await r.json();
    const p = parseFloat(j && j.data && j.data.amount);
    if (p > 0) feedApplyPrice(p);
  } catch (e) {
    try {
      const r = await withTO(fetch('https://api.coingecko.com/api/v3/simple/price?ids=' + c.gecko + '&vs_currencies=usd'), 4000);
      const j = await r.json();
      const p = j && j[c.gecko] && j[c.gecko].usd;
      if (p > 0) feedApplyPrice(+p);
    } catch (e2) { /* stay quiet; stale logic marks offline */ }
  } finally { FEED.resting = false; }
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
      try { ws.send(JSON.stringify({ type: 'subscribe', product_ids: [coinCfg().id], channels: ['ticker'] })); } catch (e) {}
    };
    ws.onmessage = ev => {
      try {
        const m = JSON.parse(ev.data);
        if (m.type === 'ticker' && m.product_id === coinCfg().id && m.price) {
          feedApplyPrice(+m.price);
          if (FEED.pollTimer) stopPolling();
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
  FEED.samples = []; FEED.hist = []; FEED.smoothed = 0; FEED.rawPct = 0; FEED.hasMomentum = false; FEED.price = 0; FEED.lastTick = 0;
  if (!FEED.mock) { feedCloseWs(); feedRest(); feedConnectWs(); }
}
function feedInit() {
  if (FEED.mock) return;
  FEED.startedAt = Date.now();
  feedRest();
  feedConnectWs();
}
function feedMock(series, opts) {
  FEED.mock = true; feedCloseWs(); stopPolling();
  FEED.samples = []; FEED.hist = []; FEED.smoothed = 0; FEED.hasMomentum = false;
  FEED.offline = !!(opts && opts.offline); FEED.live = !FEED.offline;
  const now = Date.now();
  for (const s of series || []) {
    const t = s.t != null ? s.t : now + (s.at || 0);
    feedApplyPrice(s.p != null ? s.p : s, t);
  }
  if (!opts || opts.snap !== false) FEED.smoothed = FEED.rawPct;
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
  start() { [0, 7, 12].forEach((s, i) => tone(392 * Math.pow(2, s / 12), 0.12, 'triangle', 0.2, 0, i * 0.06)); },
  best() { [0, 4, 7, 12, 16, 19].forEach((s, i) => tone(523 * Math.pow(2, s / 12), 0.2, 'triangle', 0.2, 0, i * 0.07)); },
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
const PF = { ogp: null, ready: false, enabled: !!GAME_ID, sdkPaused: false, daily: 0, unsaved: 0, busy: false, lastSave: 0, status: '', statusT: 0, loggedIn: false };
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
      PF.ogp.on('SavePointsCancelled', () => pfStatus('SAVE CANCELLED — BEAT IT AGAIN TO RETRY'));
      PF.ogp.on('OnReady', () => { PF.ready = true; refreshDaily(); });
      PF.ogp.on('LoginSuccess', () => { PF.loggedIn = true; refreshDaily(); });
      PF.ogp.on('SavePointsSuccess', () => { pfStatus('SCORE SAVED TO LEADERBOARD ✓'); refreshDaily(); });
      PF.ogp.on('SavePointsFailed', () => pfStatus('SAVE FAILED — PLAY AGAIN TO RETRY'));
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
// Docs best-practice: only add the *improvement* over today's saved points, call endGame() only at end of a round.
async function flushScore() {
  if (!PF.ogp || PF.busy || state === 'play' || PF.unsaved <= 0) return;
  PF.busy = true;
  try {
    await refreshDaily();
    const delta = PF.unsaved - PF.daily;
    if (delta <= 0) { PF.unsaved = 0; pfStatus('TODAY\'S BEST: ' + PF.daily); return; }
    const wait = PF.lastSave + 5200 - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
    if (state === 'play') return;               // player already restarted; try again after the next run
    await PF.ogp.addPoints(delta);
    PF.unsaved = 0; PF.lastSave = Date.now();
    pfStatus('SAVING SCORE…', 8);
    await PF.ogp.endGame();                      // opens play.fun's blocking modal (login if needed)
  } catch (e) { console.warn('play.fun save error', e); pfStatus('SAVE FAILED — PLAY AGAIN TO RETRY'); }
  finally { PF.busy = false; }
}

/* ───────────────────────── game state ───────────────────────── */
let state = 'title';   // title | play | over | pause
let best = parseInt(localStorage.getItem(LS_BEST) || '0', 10) || 0;
let G = null, overT = 0, newBest = false, time = 0;
const bg = { grid: 0, ghosts: [], stars: [] };
for (let i = 0; i < 14; i++) bg.ghosts.push({ x: rand(0, W), y: rand(0, H), h: rand(30, 110), w: rand(10, 18), up: Math.random() < 0.55, v: rand(0.25, 0.6) });
for (let i = 0; i < 50; i++) bg.stars.push({ x: rand(0, W), y: rand(0, H), r: rand(0.4, 1.4), v: rand(8, 28) });

function newGame() {
  return { t: 0, score: 0, lives: 3, streak: 0, bestStreak: 0, shield: false, invuln: 0, bull: 0, bullNext: 25, bullCount: 0,
    cands: [], parts: [], texts: [], shake: 0, flash: 0, flashCol: '#fff', spawnT: 0.6, rugT: 17, rugWarn: 0, rugGap: 2, gapCol: 2,
    px: W / 2, vx: 0, target: W / 2, hist: [0], histT: 0, caught: 0, dodged: 0, rugs: 0, hitstop: 0, combo: 0, banner: '', bannerT: 0, rugPending: false };
}
G = newGame();
const level = () => Math.floor(G.t / 12);
const speed = () => Math.min(630, 250 + G.t * 2.3) + (G.bull > 0 ? 70 : 0);
const rowInterval = () => Math.max(0.27, 0.8 - G.t * 0.0045);
const baseRed = () => clamp(0.28 + (G ? G.t : 0) * 0.0028, 0.28, 0.62);
function pRed() {
  if (!FEED.live || FEED.offline || !FEED.hasMomentum) return baseRed();
  const shift = clamp(FEED.smoothed / coinCfg().scalePct, -1, 1) * 0.25;
  return clamp(0.50 - shift, 0.25, 0.75);
}
const mult = () => Math.min(6, 1 + Math.floor(G.streak / 5)) * (G.bull > 0 ? 2 : 1);

function startRun() {
  audioInit(); G = newGame(); state = 'play'; newBest = false; A.musicOn = true; A.nextT = 0;
  G.px = G.target = W / 2; sfx.start(); banner('GO!', 0.8);
  if (PF.ogp) refreshDaily();
}
function banner(t, d = 1.2) { G.banner = t; G.bannerT = d; G.bannerD = d; }

/* ───────────────────────── spawning ───────────────────────── */
function addCand(type, x, y, extra) {
  const c = { type, x, y, w: 26, h: rand(34, 74), passed: false, near: false, seed: Math.random() * 6.28 };
  if (type === 'whale') { c.w = 40; c.h = 86; }
  if (type === 'dia') { c.w = 28; c.h = 28; }
  if (type === 'rug') { c.w = CW - 4; c.h = 36; }
  if (extra) Object.assign(c, extra); G.cands.push(c);
}
function spawnRow(rug) {
  const gapW = rug ? (G.t > 90 ? 1 : 2) : (G.t < 36 ? 3 : 2);
  if (rug) G.gapCol = G.rugGap; else G.gapCol = clamp(G.gapCol + ri(-2, 2), 0, COLS - gapW);
  const g0 = G.gapCol, pr = pRed();
  for (let c = 0; c < COLS; c++) {
    const inGap = c >= g0 && c < g0 + gapW, cx = c * CW + CW / 2;
    if (rug) {
      if (!inGap) addCand('rug', cx, -50);
      else if (c === g0) addCand('whale', cx + (gapW > 1 ? CW / 2 : 0), -60);
      continue;
    }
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
}

/* ───────────────────────── effects ───────────────────────── */
function burst(x, y, col, n, spd = 160, life = 0.6, size = 3) {
  for (let i = 0; i < n; i++) { const a = rand(0, 6.283), s = rand(0.3, 1) * spd;
    G.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 30, life: rand(0.4, 1) * life, max: life, col, size: rand(size * 0.5, size * 1.4) }); }
}
function floatText(txt, x, y, col = '#fff', size = 16) { G.texts.push({ txt, x, y, col, size, t: 0, life: 0.9 }); }
function shake(v) { G.shake = Math.max(G.shake, v); }
function flash(col, v) { G.flash = v; G.flashCol = col; }
function addScore(p, x, y, col, label) {
  G.score += p; floatText((label ? label + ' ' : '') + '+' + p, x, y, col || '#fff', label ? 15 : 18);
}

/* ───────────────────────── update ───────────────────────── */
function hit(c) {
  if (G.invuln > 0) return;
  c.dead = true; burst(c.x, c.y, RED, 22, 260, 0.7, 3.5);
  if (G.shield) { G.shield = false; G.invuln = 0.9; sfx.shield(); shake(7); flash(CYAN, 0.25); floatText('SHIELD BROKEN', G.px, PY - 40, CYAN, 15); burst(G.px, PY, CYAN, 18, 220); return; }
  G.lives--; G.invuln = 1.3; G.hitstop = 0.07; shake(16); flash(RED, 0.4); sfx.hit();
  if (G.streak >= 5) floatText('STREAK LOST', G.px, PY - 40, RED, 15);
  G.streak = 0; if (navigator.vibrate) try { navigator.vibrate(40); } catch (e) { }
  burst(G.px, PY, GOLD, 16, 220);
  if (G.lives <= 0) gameOver();
}
function gameOver(closed) {
  state = 'over'; overT = 0; G.closed = !!closed; G.bannerT = 0; G.rugWarn = 0; A.musicOn = false; sfx.over();
  if (G.score > best) { best = G.score; newBest = true; localStorage.setItem(LS_BEST, String(best)); setTimeout(sfx.best, 900); }
  if (PF.ogp) { PF.unsaved = Math.max(PF.unsaved, G.score); setTimeout(flushScore, 900); }
}
function collect(c) {
  c.dead = true;
  if (c.type === 'dia') { G.shield = true; sfx.gem(); burst(c.x, c.y, CYAN, 20, 200); floatText('DIAMOND HANDS', c.x, c.y - 20, CYAN, 15); flash(CYAN, 0.15); return; }
  G.streak++; G.caught++; G.bestStreak = Math.max(G.bestStreak, G.streak);
  const m = mult();
  if (c.type === 'whale') { addScore(25 * m, c.x, c.y - 20, GOLD, 'WHALE'); sfx.whale(); burst(c.x, c.y, GOLD, 30, 280, 0.8, 4); shake(6); flash(GOLD, 0.15); }
  else { addScore(5 * m, c.x, c.y - 16, GREEN); sfx.catch(G.streak - 1); burst(c.x, c.y, GREEN, 10, 150); }
  if (G.streak > 0 && G.streak % 5 === 0) { floatText('x' + mult(), G.px, PY - 56, GOLD, 22); shake(3); }
  if (G.streak >= G.bullNext && G.bull <= 0) { G.bull = 8; G.bullNext += 25; G.bullCount++; banner('BULL RUN!  2x', 1.4); sfx.bull(); flash(GREEN, 0.3); shake(8);
    for (const k of G.cands) if (k.type === 'r') { k.type = 'g'; k.bullG = true; burst(k.x, k.y, GREEN, 6, 120); } }
}
function update(dt) {
  G.t += dt;
  if (G.t >= TIME_LIMIT) { G.t = TIME_LIMIT; gameOver(true); return; }
  if (G.hitstop > 0) { G.hitstop -= dt; dt = 0; }
  const sp = speed();
  // player
  G.target = clamp(G.target, PR + 2, W - PR - 2);
  const old = G.px; G.px = lerp(G.px, G.target, Math.min(1, dt * 22)); G.vx = (G.px - old) / Math.max(dt, 1e-4);
  G.invuln = Math.max(0, G.invuln - dt);
  if (G.bull > 0) { G.bull -= dt; if (G.bull <= 0) { G.bull = 0; for (const k of G.cands) if (k.bullG) k.bullG = false;
    if (G.lives < 3) { G.lives++; floatText('+1 LIFE', G.px, PY - 40, '#ff7aa2', 16); sfx.gem(); } banner('BULL RUN OVER', 1); } }
  // spawning
  if (G.rugWarn > 0) {
    G.rugWarn -= dt;
    if (G.rugWarn <= 0) { spawnRow(true); G.rugPending = true; G.spawnT = rowInterval() * 2.2; shake(5); }
  } else {
    G.spawnT -= dt; G.rugT -= dt;
    if (G.rugT <= 0 && G.t > 12) { G.rugT = rand(16, 22); G.rugGap = clamp(G.gapCol + ri(-2, 2), 0, COLS - (G.t > 90 ? 1 : 2)); G.rugWarn = 1.15; sfx.warn(); banner('RUG PULL INCOMING!', 1.4); flash(RED, 0.2); }
    else if (G.spawnT <= 0) { spawnRow(false); G.spawnT += rowInterval(); }
  }
  // candles
  for (const c of G.cands) {
    c.y += sp * dt;
    const green = c.type === 'g' || c.type === 'whale' || c.type === 'dia';
    const dx = Math.abs(c.x - G.px), dy = Math.abs(c.y - PY);
    const hw = c.w / 2 + PR * 0.78, hh = c.h / 2 + 12 + PR * 0.6;   // body + a little wick forgiveness
    if (!c.dead && dx < hw && dy < (c.type === 'dia' ? c.h / 2 + PR : (c.type === 'rug' ? c.h / 2 + PR * 0.6 : c.h / 2 + PR * 0.6))) {
      if (green) collect(c); else if (c.type !== 'whale') hit(c);
    } else if (!c.dead && !green && !c.near && dx < hw + 11 && dx >= hw && dy < c.h / 2 + PR) {
      c.near = true; G.dodged++; const m = mult(); addScore(3 * m, c.x, PY - 30, '#ffb3c1', 'CLOSE'); sfx.near();
    }
    if (!c.dead && c.y > PY + 60 && !c.passed) {
      c.passed = true;
      if (c.type === 'g' && !c.bullG && G.bull <= 0 && c.y > PY + 60) { if (G.streak >= 3) { floatText('MISS -2', c.x, PY + 30, '#ffffffaa', 12); sfx.miss(); } G.streak = Math.max(0, G.streak - 2); }
      if (c.type === 'rug' && G.rugPending) { G.rugPending = false; G.rugs++; addScore(30 * mult(), W / 2, PY - 70, GOLD, 'RUG DODGED'); sfx.rugDodged(); burst(W / 2, PY, GOLD, 24, 240); shake(4); }
    }
    if (c.y > H + 120) c.dead = true;
  }
  G.cands = G.cands.filter(c => !c.dead);
  // juice
  G.shake = Math.max(0, G.shake - dt * 40); G.flash = Math.max(0, G.flash - dt * 1.6);
  G.bannerT = Math.max(0, G.bannerT - dt);
  G.histT += dt; if (G.histT > 0.5) { G.histT = 0; G.hist.push(G.score); if (G.hist.length > 240) G.hist.shift(); }
  if (G.t % 0.04 < dt && state === 'play') G.parts.push({ x: G.px + rand(-4, 4), y: PY + 14, vx: rand(-15, 15), vy: rand(60, 120), life: 0.35, max: 0.35, col: G.bull > 0 ? GREEN : '#ff9a3c', size: rand(1.5, 3) });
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
  bg.grid = (bg.grid + sp * dt * 0.5) % 64;
  ctx.strokeStyle = 'rgba(120,150,255,0.07)'; ctx.lineWidth = 1; ctx.beginPath();
  for (let y = bg.grid; y < H; y += 64) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  for (let x = 0; x <= W; x += 60) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  ctx.stroke();
  for (const c of bg.ghosts) {
    c.y += sp * dt * c.v; if (c.y - c.h > H) { c.y = -c.h - 20; c.x = rand(0, W); c.h = rand(30, 110); c.up = Math.random() < 0.55; }
    ctx.fillStyle = c.up ? 'rgba(25,240,160,0.06)' : 'rgba(255,59,92,0.06)'; ctx.fillRect(c.x - c.w / 2, c.y - c.h, c.w, c.h);
    ctx.fillRect(c.x - 1, c.y - c.h - 14, 2, c.h + 28);
  }
  // live price chart when we have ticks, otherwise the run's score history
  const liveH = FEED.hist.length > 1 ? FEED.hist : null;
  if (liveH) {
    const prices = liveH.map(s => s.p);
    let lo = Math.min.apply(null, prices), hi = Math.max.apply(null, prices);
    const pad = (hi - lo) * 0.18 || (lo * 0.0004) || 1;
    lo -= pad; hi += pad;
    const x0 = 10, x1 = W - 10, top = 96, bot = 190, n = liveH.length;
    const X = i => lerp(x0, x1, n <= 1 ? 1 : i / (n - 1));
    const Y = pv => lerp(bot, top, (pv - lo) / (hi - lo));
    const up = liveH[n - 1].p >= liveH[0].p, col = up ? GREEN : RED;
    ctx.beginPath(); ctx.moveTo(X(0), bot);
    for (let k = 0; k < n; k++) ctx.lineTo(X(k), Y(liveH[k].p));
    ctx.lineTo(X(n - 1), bot); ctx.closePath();
    ctx.fillStyle = up ? 'rgba(25,240,160,0.08)' : 'rgba(255,59,92,0.08)'; ctx.fill();
    ctx.beginPath(); for (let k = 0; k < n; k++) k ? ctx.lineTo(X(k), Y(liveH[k].p)) : ctx.moveTo(X(k), Y(liveH[k].p));
    ctx.strokeStyle = up ? 'rgba(25,240,160,0.5)' : 'rgba(255,59,92,0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(X(n - 1), Y(liveH[n - 1].p), 2.5, 0, 6.283); ctx.fill();
  } else if (G.hist.length > 1) {
    const h = G.hist, mx = Math.max(60, ...h), x0 = 10, x1 = W - 10, top = 96, bot = 190;
    ctx.beginPath(); ctx.moveTo(x0, bot);
    for (let k = 0; k < h.length; k++) ctx.lineTo(lerp(x0, x1, k / Math.max(h.length - 1, 1) * Math.min(1, h.length / 40)), lerp(bot, top, h[k] / mx));
    const ex = lerp(x0, x1, Math.min(1, h.length / 40)), ey = lerp(bot, top, h[h.length - 1] / mx);
    ctx.lineTo(ex, bot); ctx.closePath(); ctx.fillStyle = 'rgba(25,240,160,0.07)'; ctx.fill();
    ctx.beginPath(); for (let k = 0; k < h.length; k++) { const px = lerp(x0, x1, k / Math.max(h.length - 1, 1) * Math.min(1, h.length / 40)), py = lerp(bot, top, h[k] / mx); k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.strokeStyle = 'rgba(25,240,160,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = GREEN; ctx.beginPath(); ctx.arc(ex, ey, 2.5, 0, 6.283); ctx.fill();
  }
}
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function drawCand(c) {
  const x = c.x, y = c.y;
  if (c.type === 'dia') {
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(time * 3 + c.seed) * 0.3); ctx.shadowColor = CYAN; ctx.shadowBlur = 16;
    ctx.fillStyle = CYAN; ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(13, -4); ctx.lineTo(0, 15); ctx.lineTo(-13, -4); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0; ctx.fillStyle = '#c9f7ff'; ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(13, -4); ctx.lineTo(0, -4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2aa9c4'; ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(-13, -4); ctx.lineTo(0, 15); ctx.closePath(); ctx.fill(); ctx.restore(); return;
  }
  if (c.type === 'rug') {
    const w = c.w, h = c.h; ctx.save(); ctx.shadowColor = RED; ctx.shadowBlur = 14;
    ctx.fillStyle = '#c1203e'; rr(x - w / 2, y - h / 2, w, h, 5); ctx.fill(); ctx.shadowBlur = 0;
    ctx.save(); rr(x - w / 2, y - h / 2, w, h, 5); ctx.clip(); ctx.fillStyle = '#2a0710';
    for (let i = -h; i < w + h; i += 16) { ctx.beginPath(); ctx.moveTo(x - w / 2 + i, y + h / 2); ctx.lineTo(x - w / 2 + i + 8, y + h / 2); ctx.lineTo(x - w / 2 + i + 8 + h, y - h / 2); ctx.lineTo(x - w / 2 + i + h, y - h / 2); ctx.fill(); }
    ctx.restore(); ctx.restore(); return;
  }
  const green = c.type === 'g' || c.type === 'whale', col = green ? GREEN : RED, dark = green ? '#0b8f5e' : '#a3122f';
  const w = c.w, h = c.h, big = c.type === 'whale';
  ctx.save(); ctx.shadowColor = big ? GOLD : col; ctx.shadowBlur = big ? 22 : 12;
  ctx.fillStyle = col; ctx.fillRect(x - 1.5, y - h / 2 - 14, 3, h + 28);               // wick
  const g = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0); g.addColorStop(0, dark); g.addColorStop(0.35, col); g.addColorStop(1, dark);
  ctx.fillStyle = g; rr(x - w / 2, y - h / 2, w, h, 4); ctx.fill(); ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.fillRect(x - w / 2 + 3, y - h / 2 + 3, 3, h - 6);
  if (big) { ctx.strokeStyle = GOLD; ctx.lineWidth = 2.5; rr(x - w / 2, y - h / 2, w, h, 5); ctx.stroke();
    ctx.fillStyle = GOLD; ctx.font = '800 15px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.fillText('★', x, y + 5); }
  else if (!green) { ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - 4, y - 5); ctx.lineTo(x + 4, y + 3); ctx.moveTo(x + 4, y - 5); ctx.lineTo(x - 4, y + 3); ctx.stroke(); }
  ctx.restore();
}
function drawPlayer() {
  if (G.invuln > 0 && Math.floor(time * 20) % 2 === 0 && !G.shield) return;
  const x = G.px, y = PY; ctx.save(); ctx.translate(x, y); ctx.rotate(clamp(G.vx * 0.0007, -0.35, 0.35));
  const fl = 10 + Math.random() * 8 + (G.bull > 0 ? 8 : 0);
  ctx.fillStyle = G.bull > 0 ? GREEN : '#ff9a3c'; ctx.beginPath(); ctx.moveTo(-7, PR - 3); ctx.lineTo(0, PR + fl); ctx.lineTo(7, PR - 3); ctx.fill();
  ctx.fillStyle = '#fff3b0'; ctx.beginPath(); ctx.moveTo(-3.5, PR - 3); ctx.lineTo(0, PR + fl * 0.55); ctx.lineTo(3.5, PR - 3); ctx.fill();
  ctx.shadowColor = G.bull > 0 ? GREEN : GOLD; ctx.shadowBlur = G.bull > 0 ? 26 : 14;
  const g = ctx.createRadialGradient(-4, -5, 2, 0, 0, PR); g.addColorStop(0, '#fff2a8'); g.addColorStop(0.6, GOLD); g.addColorStop(1, '#d9962b');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, PR, 0, 6.283); ctx.fill(); ctx.shadowBlur = 0;
  ctx.strokeStyle = '#a8701a'; ctx.lineWidth = 2; ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, PR - 4, 0, 6.283); ctx.strokeStyle = 'rgba(168,112,26,0.6)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = '#8a5a12'; ctx.beginPath(); ctx.moveTo(2, -8); ctx.lineTo(-5, 1.5); ctx.lineTo(-0.5, 1.5); ctx.lineTo(-2, 8); ctx.lineTo(5, -1.5); ctx.lineTo(0.5, -1.5); ctx.closePath(); ctx.fill();
  if (G.shield) { ctx.strokeStyle = CYAN; ctx.lineWidth = 2.5; ctx.shadowColor = CYAN; ctx.shadowBlur = 14; ctx.globalAlpha = 0.7 + Math.sin(time * 10) * 0.3; ctx.beginPath(); ctx.arc(0, 0, PR + 7, 0, 6.283); ctx.stroke(); }
  ctx.restore();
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
function coinChipBoxes() {
  const w = 86, h = 36, gap = 10, total = 3 * w + 2 * gap, x0 = (W - total) / 2, y = 368;
  return COIN_ORDER.map((id, i) => ({ id, x: x0 + i * (w + gap), y, w, h }));
}
function drawCoinChips() {
  for (const b of coinChipBoxes()) {
    const on = b.id === FEED.coin;
    ctx.fillStyle = on ? 'rgba(25,240,160,0.18)' : 'rgba(15,22,40,0.85)';
    rr(b.x, b.y, b.w, b.h, 18); ctx.fill();
    ctx.strokeStyle = on ? GREEN : 'rgba(255,255,255,0.2)'; ctx.lineWidth = on ? 2 : 1; rr(b.x, b.y, b.w, b.h, 18); ctx.stroke();
    text(b.id, b.x + b.w / 2, b.y + 24, 15, on ? GREEN : '#cfd8ff', 'center', 800, false);
  }
  text('Candles follow this live price.', W / 2, 420, 11, '#7f93c9', 'center', 600, false);
}
function drawHUD() {
  drawTicker(state === 'over' ? 94 : (state === 'play' && G.t > TIME_LIMIT - 30 ? 600 : 614));
  ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(0, 0, W, 3); ctx.fillStyle = G.t > TIME_LIMIT - 30 ? GOLD : GREEN; ctx.fillRect(0, 0, W * clamp(G.t / TIME_LIMIT, 0, 1), 3);
  if (state === 'play' && G.t > TIME_LIMIT - 30) text('MARKET CLOSES IN ' + Math.ceil(TIME_LIMIT - G.t) + 's', W / 2, 628, 12, GOLD, 'center', 800, true);
  text(String(Math.floor(G.score)).replace(/\B(?=(\d{3})+(?!\d))/g, ','), W / 2, 52, 40, '#fff');
  text('BEST ' + best, W / 2, 72, 12, '#8fa3d9', 'center', 700, false);
  for (let i = 0; i < 3; i++) heart(18 + i * 22, 24, 1.15, i < G.lives);
  if (G.shield) { ctx.fillStyle = CYAN; ctx.beginPath(); ctx.moveTo(18, 41); ctx.lineTo(28, 46); ctx.lineTo(18, 58); ctx.lineTo(8, 46); ctx.closePath(); ctx.fill(); }
  const m = mult();
  text('x' + m, W - 52, 50, 30, m >= 6 ? GOLD : m > 1 ? GREEN : '#cfd8ff', 'right');
  // streak bar toward next multiplier tier
  const into = (G.streak % 5) / 5; ctx.fillStyle = 'rgba(255,255,255,0.12)'; rr(W - 112, 58, 60, 6, 3); ctx.fill();
  ctx.fillStyle = GREEN; rr(W - 112, 58, 60 * (mult() >= 6 && G.bull <= 0 ? 1 : into), 6, 3); ctx.fill();
  text('STREAK ' + G.streak, W - 52, 78, 11, '#8fa3d9', 'right', 700, false);
  if (G.bull > 0) { ctx.fillStyle = 'rgba(25,240,160,0.2)'; rr(60, 86, W - 120, 8, 4); ctx.fill(); ctx.fillStyle = GREEN; rr(60, 86, (W - 120) * (G.bull / 8), 8, 4); ctx.fill(); text('BULL RUN', W / 2, 112, 12, GREEN, 'center', 800, false); }
  if (G.rugWarn > 0) {
    const a = 0.35 + Math.abs(Math.sin(time * 14)) * 0.5, gw = (G.t > 90 ? 1 : 2) * CW;
    ctx.fillStyle = 'rgba(25,240,160,' + (a * 0.22) + ')'; ctx.fillRect(G.rugGap * CW, 0, gw, H);
    ctx.strokeStyle = 'rgba(25,240,160,' + a + ')'; ctx.lineWidth = 2; ctx.strokeRect(G.rugGap * CW + 1, 1, gw - 2, H - 2);
    text('SAFE', G.rugGap * CW + gw / 2, 150, 16, GREEN, 'center', 800, true);
    ctx.fillStyle = 'rgba(255,59,92,' + (a * 0.12) + ')'; ctx.fillRect(0, 0, W, H);
  }
  if (G.bannerT > 0) { const k = G.bannerT / G.bannerD, s = 24 + Math.sin((1 - k) * Math.PI) * 6; ctx.globalAlpha = Math.min(1, k * 3);
    text(G.banner, W / 2, 250, s, G.banner.startsWith('RUG') ? RED : GREEN); ctx.globalAlpha = 1; }
}
function drawFx() {
  ctx.globalCompositeOperation = 'lighter';
  for (const p of G.parts) { ctx.globalAlpha = clamp(p.life / p.max, 0, 1); ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 6.283); ctx.fill(); }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  for (const t of G.texts) { ctx.globalAlpha = clamp(1 - t.t / t.life, 0, 1); text(t.txt, t.x, t.y, t.size * (1 + Math.max(0, 0.3 - t.t) * 1.5), t.col); }
  ctx.globalAlpha = 1;
}
function drawTitle() {
  text('PUMP', W / 2, 168, 64, GREEN); text('& DODGE', W / 2, 226, 46, '#fff');
  text("Catch green. Dodge red. Don't get rugged.", W / 2, 258, 14, '#9fb3e8', 'center', 600, false);
  drawTicker(292);
  drawCoinChips();
  const pulse = 1 + Math.sin(time * 4) * 0.05;
  ctx.save(); ctx.translate(W / 2, 470); ctx.scale(pulse, pulse); ctx.fillStyle = 'rgba(25,240,160,0.15)'; rr(-110, -28, 220, 56, 28); ctx.fill();
  ctx.strokeStyle = GREEN; ctx.lineWidth = 2.5; rr(-110, -28, 220, 56, 28); ctx.stroke(); text('TAP TO START', 0, 8, 22, GREEN, 'center', 800, false); ctx.restore();
  text('drag / ← → to move   ·   M = mute   ·   P = pause', W / 2, 522, 12, '#7f93c9', 'center', 600, false);
  text('BEST  ' + best, W / 2, 556, 18, GOLD);
  text(PF.enabled ? (PF.ogp ? 'play.fun leaderboard ON' : 'connecting to play.fun…') : 'PRACTICE MODE', W / 2, 584, 12, '#5f729f', 'center', 700, false);
  text("Not financial advice. It's a game.", W / 2, 624, 10, '#4b5c88', 'center', 600, false);
}
function drawOver() {
  const k = clamp(overT / 0.35, 0, 1); ctx.fillStyle = 'rgba(4,6,14,' + (0.72 * k) + ')'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = k; ctx.translate(0, (1 - k) * 30);
  if (G.closed) text('MARKET CLOSED', W / 2, 150, 42, GOLD); else text('RUGGED', W / 2, 150, 54, RED);
  text(String(G.score).replace(/\B(?=(\d{3})+(?!\d))/g, ','), W / 2, 240, 64, '#fff');
  text(newBest ? '★ NEW BEST ★' : 'BEST ' + best, W / 2, 272, 18, newBest ? GOLD : '#9fb3e8');
  const rows = [['Survived', Math.floor(G.t) + 's'], ['Green candles', G.caught], ['Best streak', G.bestStreak], ['Close calls', G.dodged], ['Rugs dodged', G.rugs], ['Bull runs', G.bullCount]];
  rows.forEach((r, i) => { text(r[0], 80, 322 + i * 26, 14, '#8fa3d9', 'left', 600, false); text(String(r[1]), W - 80, 322 + i * 26, 15, '#fff', 'right', 800, false); });
  if (PF.statusT > 0) text(PF.status, W / 2, 500, 12, GREEN, 'center', 700, false);
  else if (PF.enabled && PF.unsaved > 0) text('saving score to play.fun…', W / 2, 500, 12, '#8fa3d9', 'center', 700, false);
  if (overT > 0.4) { const p = 1 + Math.sin(time * 5) * 0.04; ctx.save(); ctx.translate(W / 2, 560); ctx.scale(p, p);
    ctx.fillStyle = 'rgba(25,240,160,0.15)'; rr(-120, -28, 240, 56, 28); ctx.fill(); ctx.strokeStyle = GREEN; ctx.lineWidth = 2.5; rr(-120, -28, 240, 56, 28); ctx.stroke();
    text('TAP TO RETRY', 0, 8, 22, GREEN, 'center', 800, false); ctx.restore(); text('space / enter', W / 2, 612, 11, '#5f729f', 'center', 600, false); }
  ctx.restore();
}
function drawPause() {
  ctx.fillStyle = 'rgba(4,6,14,0.75)'; ctx.fillRect(0, 0, W, H); text('PAUSED', W / 2, 300, 44, '#fff'); text('tap or press P to resume', W / 2, 340, 15, '#9fb3e8', 'center', 600, false);
}

/* ───────────────────────── main loop ───────────────────────── */
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.033, (now - last) / 1000); last = now; time += dt;
  try { feedUpdate(dt); } catch (e) {}
  if (PF.statusT > 0) PF.statusT -= dt;
  if (state === 'play') update(dt);
  else if (state === 'title') { G.t += dt * 0; demoUpdate(dt); }
  else if (state === 'over') { overT += dt; G.shake = Math.max(0, G.shake - dt * 40); G.flash = Math.max(0, G.flash - dt * 1.6); G.cands.forEach(c => c.y += speed() * dt * 0.15); }
  if (state !== 'pause') updateFx(dt);
  const sp = state === 'pause' ? 0 : (state === 'over' ? 60 : speed());
  ctx.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
  const sh = G.shake; ctx.save(); if (sh > 0) ctx.translate(rand(-sh, sh) * 0.6, rand(-sh, sh) * 0.6);
  drawBackground(sp, state === 'pause' ? 0 : dt);
  for (const c of G.cands) drawCand(c);
  if (state !== 'title') drawPlayer();
  drawFx(); ctx.restore();
  if (G.flash > 0) { ctx.globalAlpha = G.flash * 0.6; ctx.fillStyle = G.flashCol; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
  // vignette
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.75); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.45)'); ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  if (state === 'play' || state === 'pause' || state === 'over') drawHUD();
  if (state === 'title') drawTitle(); else if (state === 'over') drawOver(); else if (state === 'pause') drawPause();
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
function hitCoinAt(x, y) { return coinChipBoxes().find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h); }
let drag = null;
function tapAction() {
  audioInit();
  if (state === 'title') startRun();
  else if (state === 'over' && overT > 0.4) startRun();
  else if (state === 'pause') togglePause();
}
cv.addEventListener('pointerdown', e => {
  e.preventDefault(); cv.setPointerCapture && cv.setPointerCapture(e.pointerId); audioInit();
  const x = toLogicalX(e), y = toLogicalY(e);
  if (state === 'title') {
    const hit = hitCoinAt(x, y);
    if (hit) { setCoin(hit.id); return; }
  }
  drag = { id: e.pointerId, x0: x, p0: G.px, type: e.pointerType };
  tapAction();
  if (state === 'play') { drag.p0 = G.px; drag.x0 = x; if (e.pointerType === 'mouse') G.target = x; }
});
cv.addEventListener('pointermove', e => {
  if (state !== 'play') return; const x = toLogicalX(e);
  if (e.pointerType === 'mouse') G.target = x;                   // mouse: follow cursor
  else if (drag && drag.id === e.pointerId) G.target = drag.p0 + (x - drag.x0) * 1.15;   // touch: relative drag
});
const endDrag = e => { if (drag && drag.id === e.pointerId) drag = null; };
cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['arrowleft', 'arrowright', ' ', 'arrowup', 'arrowdown'].includes(k)) e.preventDefault();
  if (state === 'title') {
    if (k === 'arrowleft' || k === 'a') { setCoin(COIN_ORDER[(COIN_ORDER.indexOf(FEED.coin) + 2) % 3]); return; }
    if (k === 'arrowright' || k === 'd') { setCoin(COIN_ORDER[(COIN_ORDER.indexOf(FEED.coin) + 1) % 3]); return; }
    if (k === '1') setCoin('BTC'); if (k === '2') setCoin('ETH'); if (k === '3') setCoin('SOL');
  }
  if (k === 'arrowleft' || k === 'a') keys.l = true; if (k === 'arrowright' || k === 'd') keys.r = true;
  if (e.repeat) return;
  if (k === ' ' || k === 'enter') tapAction();
  if (k === 'p' || k === 'escape') togglePause();
  if (k === 'm') { audioInit(); setMute(!A.muted); }
});
addEventListener('keyup', e => { const k = e.key.toLowerCase(); if (k === 'arrowleft' || k === 'a') keys.l = false; if (k === 'arrowright' || k === 'd') keys.r = false; });
setInterval(() => { /* fixed-rate keyboard steering independent of frame rate */ if (state === 'play' && (keys.l || keys.r)) G.target += ((keys.r ? 1 : 0) - (keys.l ? 1 : 0)) * 620 * 0.008; }, 8);
function togglePause() { if (state === 'play') { state = 'pause'; A.musicOn = false; } else if (state === 'pause') { state = 'play'; last = performance.now(); A.musicOn = true; } }
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') togglePause(); });
addEventListener('blur', () => { if (state === 'play') togglePause(); });

// handy for automated tests
window.__pd = {
  get state() { return state; }, get G() { return G; }, PF, startRun, W, H, PY,
  skip(t) { G.t += t; }, setBest(v) { best = v; },
  FEED, pRed, baseRed, setCoin, coinChipBoxes, feedApplyPrice, feedMock, feedGoOffline, LIVE_MARKER
};

initPlayFun();
feedInit();
requestAnimationFrame(frame);
})();
