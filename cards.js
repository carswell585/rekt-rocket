/* REKT ROCKET — procedural score cards. No assets, no network, no backend.
   window.RektCards: build(stats, salt, path) \u2192 card (plain JSON), render/draw, collection store, PNG share/export. */
(function () {
'use strict';
const CW = 320, CH = 480;                       // card logical size (PNG export renders at 2x = 640x960)
const GAME_URL = 'https://carswell585.github.io/rekt-rocket/';
const LS_KEY = 'rekt_cards_v1', CAP = 200, STATIC_T = 1.3;
const RARITY = {
  common:    { name: 'COMMON',    col: '#aeb8d0', rank: 0 },
  rare:      { name: 'RARE',      col: '#4aa8ff', rank: 1 },
  epic:      { name: 'EPIC',      col: '#b46bff', rank: 2 },
  legendary: { name: 'LEGENDARY', col: '#ffc63a', rank: 3 },
  mythic:    { name: 'MYTHIC',    col: '#ff5de6', rank: 4 }
};
const RANKS = ['common', 'rare', 'epic', 'legendary', 'mythic'];
const COIN_COL = { BTC: '#f7931a', ETH: '#8c9eff', SOL: '#19f0a0' };
const RESULT = { cash: 'CASHED OUT', dead: 'RUGGED', max: '100X CAP', closed: 'MKT CLOSE', liq: 'LIQUIDATED' };
const PICKRES = ['right', 'wrong', 'flat', 'void'];
// YOUR CALL wording: WIN if the call was correct, LOSE if it was wrong or the round was liquidated. Flat stays FLAT.
function callWin(s) { return s.reason !== 'liq' && s.pickRes === 'right'; }
function callLose(s) { return s.reason === 'liq' || s.pickRes === 'wrong'; }
function callTag(s) { return callWin(s) ? '\u2713 WIN' : callLose(s) ? '\u2717 LOSE' : s.pickRes === 'flat' ? '\u00B7 FLAT' : ''; }
function callNote(s) { return callWin(s) ? 'CALL WIN' : callLose(s) ? 'CALL LOSE' : s.pickRes === 'flat' ? 'FLAT' : ''; }
function callCol(s) { return callWin(s) ? '#26e0a4' : callLose(s) ? '#ff5c70' : '#cfd8ff'; }


/* ───────── hashing + seeded randomness ───────── */
function hash53(str, seed) {
  seed = seed || 0;
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0, ch; i < str.length; i++) { ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
function mulberry32(a) {
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const rngFor = (card, name) => mulberry32(hash53(card.seed + ':' + name) >>> 0);
const pick = (r, a) => a[Math.floor(r() * a.length) % a.length];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hsl = (h, s, l, a) => 'hsla(' + (((h % 360) + 360) % 360).toFixed(1) + ',' + s + '%,' + l + '%,' + (a == null ? 1 : a) + ')';
function mixHue(a, b, t) { const d = ((b - a + 540) % 360) - 180; return (a + d * t + 360) % 360; }

/* ───────── stats → rarity / badges / title ───────── */
const NUM_KEYS = ['stake', 'final', 'payout', 'net', 'balAfter', 'peak', 'time', 'caught', 'bestStreak', 'redsHit', 'trapsDodged', 'trapsHit', 'lev3', 'lev10', 'lev100', 'rugs', 'bulls', 'lives', 'maxSpeed', 'liq', 'dias', 'shieldSaves'];
function normStats(s) {
  const o = { coin: ['BTC', 'ETH', 'SOL'].includes(s.coin) ? s.coin : 'BTC', ts: +s.ts || 0, practice: !!s.practice, rolled: !!s.rolled,
    reason: ['cash', 'dead', 'closed', 'max', 'liq'].includes(s.reason) ? s.reason : 'closed', src: s.src === 'live' ? 'live' : 'offline',
    open: s.open > 0 ? +s.open : null, close: s.close > 0 ? +s.close : null, pid: String(s.pid || '------').slice(0, 8),
    pick: s.pick === 'long' || s.pick === 'short' ? s.pick : null, pickRes: PICKRES.includes(s.pickRes) ? s.pickRes : null,
    openTs: +s.openTs > 0 ? +s.openTs : null, closeTs: +s.closeTs > 0 ? +s.closeTs : null, hitCap: !!s.hitCap, levPct: isFinite(+s.levPct) && s.levPct !== null && s.levPct !== '' ? +s.levPct : null };
  for (const k of NUM_KEYS) o[k] = isFinite(+s[k]) ? +s[k] : 0;
  o.pricePct = (o.open != null && o.close != null) ? (o.close - o.open) / o.open * 100 : null;
  if (!o.maxSpeed) o.maxSpeed = 1;
  // call-signed % move and leveraged %: LEVERAGE × %MOVE = LEVERAGED % (a loss is capped at −100% of the wager)
  o.callPct = o.pricePct == null || !o.pick ? null : (o.pick === 'short' ? -o.pricePct : o.pricePct);
  if (o.levPct == null && o.callPct != null && (o.pickRes === 'right' || o.pickRes === 'wrong')) o.levPct = Math.max(-100, o.final * o.callPct);
  if (o.reason === 'liq') o.levPct = -100;
  return o;
}
const isRekt = (s) => s.reason === 'liq' || s.liq > 0 || (s.reason === 'dead' && (s.final < 0.5 || s.net < 0)) || (!s.practice && s.stake > 0 && s.net <= -0.5 * s.stake);
// rarity is judged on the leverage collected (0–100x; a typical round ends near 20–40x)
// rarity is judged on the leverage collected (0–100x). A typical greens-only round ends near 1–4x; boosts are what push into rare+ territory.
function rarityOf(s) {
  if (s.reason === 'max' || s.hitCap || s.lev100 > 0 || s.final >= 100) return 'mythic';
  if (s.final >= 25 || s.peak >= 50) return 'legendary';
  if (s.final >= 10 || s.peak >= 20 || s.lev10 >= 3) return 'epic';
  if (s.final >= 3 || s.peak >= 6 || s.lev10 >= 1 || s.bulls >= 1 || s.bestStreak >= 25) return 'rare';
  return 'common';
}
function badgesOf(s) {
  const b = [], rekt = isRekt(s);
  if (s.reason === 'max' || s.hitCap || s.final >= 100) b.push(['100X CAP', '#ff5de6']);
  if (s.lev100 > 0) b.push(['100X HUNTER', '#ffd24a']);
  if (s.reason === 'liq' || s.liq > 0) b.push(['LIQUIDATED', '#ff3b5c']);
  else if (rekt) b.push(['REKT', '#ff3b5c']);
  if (s.dias > 0 || s.shieldSaves > 0) b.push(['DIAMOND HANDS', '#5be7ff']);
  if (s.bulls > 0) b.push(['BULL RIDER', '#19f0a0']);
  if (s.pickRes === 'right' && s.pick) b.push(['CALLED IT', '#26e0a4']);
  else if (s.pickRes === 'wrong' && s.pick) b.push(['WRONG CALL', '#ff5c70']);
  if (s.reason === 'cash') b.push(['CASHED OUT', '#8dffd2']);
  if (s.reason === 'closed') b.push(['MARKET SURVIVOR', '#ffd24a']);
  if (s.trapsHit === 0 && s.redsHit === 0 && s.caught >= 15) b.push(['FLAWLESS', '#ffffff']);
  if (s.bestStreak >= 30) b.push(['IRON STREAK', '#ffb347']);
  if (s.lev3 + s.lev10 >= 4) b.push(['BOOST JUNKIE', '#7dffa8']);
  if (s.trapsDodged >= 4) b.push(['TRAP DODGER', '#9fb3e8']);
  if (s.rugs >= 2) b.push(['RUG RUNNER', '#ffd24a']);
  if (s.maxSpeed >= 1.5) b.push(['SPEED DEMON', '#ff8a5c']);
  if (!b.length) b.push(['ROOKIE ORBIT', '#9fb3e8']);
  return b.map(x => x[0]);
}
const BADGE_COL = { 'CALLED IT': '#26e0a4', 'WRONG CALL': '#ff5c70', '100X CAP': '#ff5de6', '100X HUNTER': '#ffd24a', 'LIQUIDATED': '#ff3b5c', 'REKT': '#ff3b5c', 'DIAMOND HANDS': '#5be7ff', 'BULL RIDER': '#19f0a0', 'CASHED OUT': '#8dffd2', 'MARKET SURVIVOR': '#ffd24a', 'FLAWLESS': '#ffffff', 'IRON STREAK': '#ffb347', 'BOOST JUNKIE': '#7dffa8', 'TRAP DODGER': '#9fb3e8', 'RUG RUNNER': '#ffd24a', 'SPEED DEMON': '#ff8a5c', 'ROOKIE ORBIT': '#9fb3e8' };
const TITLES = {
  rekt: ['Rekt at the Open', 'Liquidated Legend', 'Margin Call Hero', 'Wick of Doom', 'Down Bad Rocket', 'Rugged in Orbit', 'Zero Hour Survivor', 'Total Wipeout', 'Crash Test Pilot', 'Blown Up Beautifully', 'Dust to Dust', 'Max Pain Pilot', 'Fried at Altitude', 'Stopped Out in Style'],
  moon: [['Leveraged', 'Cosmic', 'Hyper', 'Galactic', 'Apex', 'Infinite', 'Supreme', 'Centurion'], ['Moonshot', 'Liftoff', 'Ascension', 'Singularity', 'Warp Run', 'Jackpot', 'Rocket Lord', 'Hundredfold']],
  bull: [['Raging', 'Stampeding', 'Charging', 'Golden', 'Unstoppable', 'Thundering', 'Emerald', 'Relentless'], ['Bull Run', 'Stampede', 'Green Wave', 'Pump Parade', 'Uptrend', 'Horn Blast', 'Breakout', 'Rally']],
  lev: [['Leveraged', 'Juiced', 'Overclocked', 'Turbo', 'Supercharged', 'Margin-Fueled', 'Redlined', 'Boosted'], ['Booster', 'Joyride', 'Gambit', 'Sprint', 'Surge', 'Overdrive', 'Thruster', 'Rocketeer']],
  diamond: [['Diamond', 'Crystal', 'Unbreakable', 'Frosted', 'Gem-Hulled', 'Iron-Willed', 'Faceted', 'Shielded'], ['Hands', 'Hull', 'Nerves', 'Pilot', 'Voyager', 'Hodl Run', 'Orbit', 'Resolve']],
  cash: [['Smooth', 'Clean', 'Calm', 'Cool', 'Sharp', 'Quiet', 'Precise', 'Timely'], ['Exit', 'Cash-Out', 'Getaway', 'Landing', 'Retreat', 'Eject', 'Touchdown', 'Bail-Out']],
  survivor: [['Closing Bell', 'Last Candle', 'Full Session', 'Marathon', 'Final Hour', 'Long Haul', 'Iron Orbit', 'Steady'], ['Survivor', 'Flyer', 'Veteran', 'Pilot', 'Endurance', 'Run', 'Voyage', 'Cruise']],
  plain: [['Rookie', 'Wobbly', 'Scrappy', 'Hopeful', 'Daring', 'Drifting', 'Bold', 'Lucky'], ['Launch', 'Orbit', 'Flyby', 'Hop', 'Trajectory', 'Test Flight', 'Ascent', 'Voyage']]
};
function themeOf(s) {
  if (isRekt(s)) return 'rekt';
  if (s.reason === 'max' || s.hitCap || s.lev100 > 0 || s.final >= 100) return 'moon';
  if (s.bulls > 0) return 'bull';
  if (s.lev3 + s.lev10 >= 2) return 'lev';
  if (s.dias > 0) return 'diamond';
  if (s.reason === 'cash') return 'cash';
  if (s.reason === 'closed') return 'survivor';
  return 'plain';
}
function titleOf(s, r) {
  const th = themeOf(s);
  if (th === 'rekt') { const t = pick(r, TITLES.rekt); return r() < 0.3 ? s.coin + ' ' + t : t; }
  const P = TITLES[th]; return pick(r, P[0]) + ' ' + pick(r, P[1]);
}

/* ───────── path (mini candlesticks of the actual round) ───────── */
function makeCandles(vals, n) {
  const v = (vals || []).filter(x => x != null && isFinite(x));
  if (v.length < 2) return [];
  n = Math.min(16, clamp(n || 16, 1, Math.max(1, Math.floor(v.length / 2))));
  const out = []; let prev = null;
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * v.length / n), b = Math.max(a + 1, Math.floor((i + 1) * v.length / n));
    const seg = v.slice(a, b); if (!seg.length) continue;
    const o = prev == null ? seg[0] : prev, c = seg[seg.length - 1];
    out.push([o, Math.max(o, c, ...seg), Math.min(o, c, ...seg), c]); prev = c;
  }
  return out.map(k => k.map(x => +x.toPrecision(8)));
}
function buildPath(priceSamples, multSamples) {
  const pc = makeCandles(priceSamples, 16);
  if (pc.length >= 2 || (pc.length === 1 && priceSamples.filter(x => x != null).length >= 2)) return { kind: 'price', c: pc };
  return { kind: 'mult', c: makeCandles(multSamples, 16) };
}

/* ───────── card construction ───────── */
const SEED_KEYS = ['coin', 'ts', 'stake', 'final', 'payout', 'peak', 'time', 'caught', 'bestStreak', 'redsHit', 'trapsDodged', 'trapsHit', 'lev3', 'lev10', 'lev100', 'rugs', 'bulls', 'reason', 'lives', 'maxSpeed', 'open', 'close', 'liq', 'dias'];
const sn = (v) => v == null ? 'n' : (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(4)) : String(v));
function build(rawStats, salt, path) {
  const stats = normStats(rawStats || {});
  salt = (salt >>> 0);
  const str = SEED_KEYS.map(k => k + '=' + sn(stats[k])).join('|') + '|salt=' + salt;
  const a = hash53(str, 1), b = hash53(str, 2);
  const seed = a.toString(16).padStart(14, '0');
  const hex4 = (b >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 4);
  const id = '#' + hex4 + '-' + String(salt % 10000).padStart(4, '0');
  const card = { v: 1, id, salt, seed, rarity: rarityOf(stats), rekt: isRekt(stats), stats, path: path && path.c ? { kind: path.kind === 'mult' ? 'mult' : 'price', c: path.c.slice(0, 16).map(k => k.slice(0, 4).map(Number)) } : { kind: 'mult', c: [] } };
  card.title = titleOf(stats, rngFor(card, 'title'));
  card.badges = badgesOf(stats);
  return card;
}
function validCard(c) {
  return !!(c && c.v === 1 && typeof c.id === 'string' && typeof c.seed === 'string' && RARITY[c.rarity] && c.stats && isFinite(c.stats.final) && isFinite(c.stats.ts) && Array.isArray(c.badges) && typeof c.title === 'string' && c.path && Array.isArray(c.path.c));
}

/* ───────── drawing helpers ───────── */
function rrPath(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function cutPath(ctx, x, y, w, h, c) {
  ctx.beginPath(); ctx.moveTo(x + c, y); ctx.lineTo(x + w - c, y); ctx.lineTo(x + w, y + c); ctx.lineTo(x + w, y + h - c); ctx.lineTo(x + w - c, y + h); ctx.lineTo(x + c, y + h); ctx.lineTo(x, y + h - c); ctx.lineTo(x, y + c); ctx.closePath();
}
const FONT = (w, s) => w + ' ' + s + 'px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
function T(ctx, str, x, y, size, col, align, weight, maxW) {
  let s = size; ctx.font = FONT(weight || 800, s);
  if (maxW) { while (s > 6 && ctx.measureText(str).width > maxW) { s -= 0.5; ctx.font = FONT(weight || 800, s); } }
  ctx.textAlign = align || 'left'; ctx.fillStyle = col; ctx.fillText(str, x, y);
}
const fmtInt = (n) => String(Math.floor(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
function fmtPrice(p) {
  if (p == null) return '--';
  if (p >= 1000) return '$' + p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (p >= 1) return '$' + p.toFixed(2);
  return '$' + p.toFixed(4);
}
const fmtTime = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
function fmtDate(ts) {
  const d = new Date(ts), h = d.getHours() % 12 || 12, m = String(d.getMinutes()).padStart(2, '0');
  return MON[d.getMonth()] + ' ' + d.getDate() + " '" + String(d.getFullYear()).slice(2) + ' \u00B7 ' + h + ':' + m + (d.getHours() >= 12 ? ' PM' : ' AM');
}
function tzLabel(d) { try { const p = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(d).find(x => x.type === 'timeZoneName'); return p ? p.value : ''; } catch (e) { return ''; } }
function fmtStamp(ts) {   // local date + time with seconds + zone label, e.g. "DEC 6 · 5:13:02 PM PST"
  if (!ts) return '--';
  const d = new Date(ts), h = d.getHours() % 12 || 12, pad = (n) => String(n).padStart(2, '0');
  return MON[d.getMonth()] + ' ' + d.getDate() + ' \u00B7 ' + h + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + (d.getHours() >= 12 ? ' PM' : ' AM') + ' ' + tzLabel(d);
}
function fmtClock(ts) { if (!ts) return ''; const d = new Date(ts), h = d.getHours() % 12 || 12, pad = (n) => String(n).padStart(2, '0'); return h + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
const fmtMove = (x) => (x >= 0 ? '\u25B2 +' : '\u25BC \u2212') + Math.abs(x).toFixed(Math.abs(x) >= 0.1 ? 2 : 3) + '%';
const fmtLev = (m) => (m >= 99.95 ? '100' : m.toFixed(1)) + 'x';
const fmtSgn = (x, d) => (x > 0.0004 ? '+' : x < -0.0004 ? '\u2212' : '') + Math.abs(x).toFixed(d);
const fmtPctS = (x) => fmtSgn(x, Math.abs(x) >= 100 ? 1 : 2) + '%';
const fmtMv = (x) => fmtSgn(x, Math.abs(x) >= 0.1 ? 2 : 3) + '%';
const fmtPnl = (x) => fmtSgn(x, Math.abs(x) >= 1000 ? 0 : Math.abs(x) >= 100 ? 1 : 2);
const fmtPts1 = (n) => { const f = Math.floor(Math.abs(n) * 100 + 1e-6) / 100; return (f % 1 ? f.toFixed(2).replace(/0$/, '') : String(f)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };

/* ───────── palette ───────── */
function palette(card) {
  const s = card.stats, r = rngFor(card, 'pal');
  const base = { BTC: [28, 44], ETH: [228, 262], SOL: [275, 158] }[s.coin];
  const dir = s.pricePct == null ? 0 : (s.pricePct > 0.0005 ? 1 : s.pricePct < -0.0005 ? -1 : 0);
  const dirHue = dir > 0 ? 150 : dir < 0 ? 352 : 195;
  let h0 = base[0] + (r() - 0.5) * 44, h1 = base[1] + (r() - 0.5) * 44;
  h0 = mixHue(h0, dirHue, 0.22); h1 = mixHue(h1, dirHue, 0.34);
  if (card.rekt) { h0 = 350 + (r() - 0.5) * 16; h1 = 12 + (r() - 0.5) * 24; }
  const rk = RARITY[card.rarity];
  return { h0, h1, dir, dirHue, rk, rank: rk.rank, bg0: hsl(h0, 58, 7), bg1: hsl(h1, 62, 17), sky0: hsl(h0, 66, 12), sky1: hsl(h1, 74, card.rekt ? 24 : 30), glow: hsl(h1, 92, 62), accent: hsl(dirHue, 90, 60) };
}

/* ───────── background patterns ───────── */
const PATTERNS = ['grid', 'diag', 'hex', 'circuit', 'rays', 'dots', 'waves', 'rain'];
function drawPattern(ctx, kind, r, x, y, w, h, col, a) {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.strokeStyle = col; ctx.fillStyle = col; ctx.globalAlpha = a; ctx.lineWidth = 1;
  if (kind === 'grid') {
    const vx = x + w * (0.3 + r() * 0.4), vy = y - h * (0.2 + r() * 0.4);
    ctx.beginPath();
    for (let i = 0; i < 14; i++) { const yy = y + h * Math.pow(i / 13, 1.8); ctx.moveTo(x, yy); ctx.lineTo(x + w, yy); }
    for (let i = -8; i <= 8; i++) { ctx.moveTo(vx + i * 8, vy); ctx.lineTo(vx + i * (w / 7), y + h); }
    ctx.stroke();
  } else if (kind === 'diag') {
    const sp = 9 + r() * 10, sl = r() < 0.5 ? 1 : -1; ctx.lineWidth = 2 + r() * 2; ctx.beginPath();
    for (let i = -h; i < w + h; i += sp) { ctx.moveTo(x + i, y); ctx.lineTo(x + i + sl * h, y + h); }
    ctx.stroke();
  } else if (kind === 'hex') {
    const s = 11 + r() * 9, hh = s * Math.sqrt(3) / 2; ctx.beginPath();
    for (let row = -1; row < h / hh + 1; row++) for (let c = -1; c < w / (s * 1.5) + 1; c++) {
      const cx = x + c * s * 1.5, cy = y + row * hh * 2 + (c % 2 ? hh : 0);
      for (let k = 0; k < 6; k++) { const an = k * Math.PI / 3; const px = cx + Math.cos(an) * s * 0.92, py = cy + Math.sin(an) * s * 0.92; if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
      ctx.closePath();
    }
    ctx.stroke();
  } else if (kind === 'circuit') {
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 26; i++) {
      let px = x + Math.floor(r() * w / 14) * 14, py = y + Math.floor(r() * h / 14) * 14, hz = r() < 0.5;
      ctx.beginPath(); ctx.moveTo(px, py);
      for (let k = 0; k < 2 + Math.floor(r() * 4); k++) { const len = (1 + Math.floor(r() * 4)) * 14; if (hz) px += len * (r() < 0.5 ? 1 : -1); else py += len * (r() < 0.5 ? 1 : -1); ctx.lineTo(px, py); hz = !hz; }
      ctx.stroke(); ctx.beginPath(); ctx.arc(px, py, 2.4, 0, 6.283); ctx.fill();
    }
  } else if (kind === 'rays') {
    const cx = x + w * (0.25 + r() * 0.5), cy = y + h * (0.4 + r() * 0.5), n = 14 + Math.floor(r() * 14), off = r() * 6.283;
    for (let i = 0; i < n; i += 2) { const a0 = off + i / n * 6.283, a1 = off + (i + 1) / n * 6.283; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a0) * 600, cy + Math.sin(a0) * 600); ctx.lineTo(cx + Math.cos(a1) * 600, cy + Math.sin(a1) * 600); ctx.closePath(); ctx.fill(); }
  } else if (kind === 'dots') {
    const s = 8 + r() * 5, fx = x + r() * w, fy = y + r() * h, mx = Math.hypot(w, h);
    for (let yy = y; yy < y + h + s; yy += s) for (let xx = x + ((Math.round((yy - y) / s) % 2) ? s / 2 : 0); xx < x + w + s; xx += s) {
      const d = 1 - Math.hypot(xx - fx, yy - fy) / mx; ctx.beginPath(); ctx.arc(xx, yy, Math.max(0.2, d * s * 0.42), 0, 6.283); ctx.fill();
    }
  } else if (kind === 'waves') {
    const n = 7 + Math.floor(r() * 5); ctx.lineWidth = 1.4;
    for (let i = 0; i < n; i++) { const f = 0.02 + r() * 0.04, ph = r() * 6.283, am = 4 + r() * 10, yy = y + (i + 0.5) / n * h; ctx.beginPath(); for (let xx = 0; xx <= w; xx += 4) { const py = yy + Math.sin(xx * f + ph) * am; xx ? ctx.lineTo(x + xx, py) : ctx.moveTo(x + xx, py); } ctx.stroke(); }
  } else if (kind === 'rain') {
    for (let i = 0; i < 38; i++) { const xx = x + r() * w, yy = y + r() * h, l = 10 + r() * 36; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(xx, yy); ctx.lineTo(xx, yy + l); ctx.stroke(); ctx.fillRect(xx - 2, yy + l * 0.25, 4, l * 0.4); }
  }
  ctx.restore();
}

/* ───────── rocket sprite + trails ───────── */
function rocketSprite(ctx, x, y, s, ang, o) {
  o = o || {};
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(s, s);
  ctx.fillStyle = '#d24b32';
  ctx.beginPath(); ctx.moveTo(-8, 5); ctx.lineTo(-16, 16); ctx.lineTo(-7, 13); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(8, 5); ctx.lineTo(16, 16); ctx.lineTo(7, 13); ctx.closePath(); ctx.fill();
  const bw = 20, top = -11, bot = 14;
  const g = ctx.createLinearGradient(-bw / 2, 0, bw / 2, 0);
  g.addColorStop(0, '#8b95ad'); g.addColorStop(0.32, '#f6f8ff'); g.addColorStop(0.7, '#cfd6ea'); g.addColorStop(1, '#5c657c');
  ctx.fillStyle = g; rrPath(ctx, -bw / 2, top, bw, bot - top, 6); ctx.fill();
  ctx.strokeStyle = '#3a4256'; ctx.lineWidth = 1.3; ctx.stroke();
  ctx.fillStyle = '#e14b4b';
  ctx.beginPath(); ctx.moveTo(-bw / 2 + 1.2, top + 2); ctx.quadraticCurveTo(-bw / 2 + 2, top - 7, 0, top - 16); ctx.quadraticCurveTo(bw / 2 - 2, top - 7, bw / 2 - 1.2, top + 2); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#8e1f1f'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = '#102838'; ctx.beginPath(); ctx.arc(0, -1.5, 5.4, 0, 6.283); ctx.fill();
  ctx.fillStyle = o.win || '#7fe8ff'; ctx.beginPath(); ctx.arc(0, -1.5, 4.3, 0, 6.283); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.beginPath(); ctx.arc(-1.6, -2.9, 1.5, 0, 6.283); ctx.fill();
  ctx.strokeStyle = '#e8eefc'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(0, -1.5, 5.4, 0, 6.283); ctx.stroke();
  if (o.crack) {
    ctx.strokeStyle = 'rgba(20,10,16,0.9)'; ctx.lineWidth = 1; ctx.beginPath();
    ctx.moveTo(-3, -9); ctx.lineTo(0, -3); ctx.lineTo(-4, 3); ctx.lineTo(1, 9); ctx.moveTo(0, -3); ctx.lineTo(5, 1); ctx.stroke();
  }
  ctx.restore();
}
const TRAILS = ['flame', 'comet', 'ribbon', 'sparkle', 'smoke', 'candles'];
function drawTrail(ctx, kind, r, x, y, s, ang, L, P, rank, rekt) {
  const tx = x - Math.sin(ang) * 14 * s, ty = y + Math.cos(ang) * 14 * s;
  ctx.save(); ctx.translate(tx, ty); ctx.rotate(ang);
  const w0 = 10 * s;
  if (kind === 'flame') {
    [['#ff4a1a', 1, 1], ['#ffb02e', 0.72, 0.7], ['#fff6c8', 0.42, 0.4]].forEach(([c, lm, wm]) => {
      const len = L * lm * (0.9 + r() * 0.2), w = w0 * wm;
      const g = ctx.createLinearGradient(0, 0, 0, len); g.addColorStop(0, c); g.addColorStop(1, 'rgba(255,90,20,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-w, 0); ctx.quadraticCurveTo(-w * 0.55, len * 0.55, 0, len); ctx.quadraticCurveTo(w * 0.55, len * 0.55, w, 0); ctx.closePath(); ctx.fill();
    });
  } else if (kind === 'comet') {
    const g = ctx.createLinearGradient(0, 0, 0, L * 1.2); g.addColorStop(0, hsl(P.h1, 100, 80, 0.95)); g.addColorStop(0.4, hsl(P.h0, 90, 60, 0.45)); g.addColorStop(1, hsl(P.h0, 90, 60, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-w0 * 0.8, 0); ctx.lineTo(0, L * 1.2); ctx.lineTo(w0 * 0.8, 0); ctx.closePath(); ctx.fill();
    ctx.shadowColor = hsl(P.h1, 100, 70); ctx.shadowBlur = 12; ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.ellipse(0, 3 * s, w0 * 0.35, w0 * 0.5, 0, 0, 6.283); ctx.fill(); ctx.shadowBlur = 0;
  } else if (kind === 'ribbon') {
    for (let k = 0; k < 3; k++) {
      const hue = P.h0 + k * 40 + r() * 20, ph = r() * 6.283, g = ctx.createLinearGradient(0, 0, 0, L * 1.1);
      g.addColorStop(0, hsl(hue, 95, 62, 0.95)); g.addColorStop(1, hsl(hue, 95, 62, 0));
      ctx.strokeStyle = g; ctx.lineWidth = (4.2 - k) * s * 0.9; ctx.lineCap = 'round'; ctx.beginPath();
      for (let yy = 0; yy <= L * 1.1; yy += 3) { const xx = Math.sin(yy * 0.1 + ph) * (2 + yy * 0.1) * s * 0.85; yy ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); }
      ctx.stroke();
    }
  } else if (kind === 'sparkle') {
    for (let i = 0; i < 28; i++) {
      const yy = r() * L * 1.15, xx = (r() - 0.5) * (6 + yy * 0.32) * s, f = 1 - yy / (L * 1.15), sz = (f * 2.8 + 0.5) * Math.min(1.6, s * 0.7);
      ctx.fillStyle = hsl(P.h0 + r() * 90, 95, 72, f); ctx.beginPath(); ctx.arc(xx, yy, sz, 0, 6.283); ctx.fill();
    }
  } else if (kind === 'smoke') {
    for (let i = 0; i < 10; i++) {
      const f = i / 9, rad = (3 + f * 11) * s * 0.8, xx = Math.sin(i * 1.7 + r()) * f * 6 * s;
      ctx.fillStyle = rekt ? 'rgba(40,24,30,' + (0.55 * (1 - f * 0.8)) + ')' : 'rgba(220,226,240,' + (0.38 * (1 - f)) + ')';
      ctx.beginPath(); ctx.arc(xx, f * L * 1.1, rad, 0, 6.283); ctx.fill();
    }
    ctx.fillStyle = '#ff7a1a'; ctx.beginPath(); ctx.moveTo(-w0 * 0.5, 0); ctx.lineTo(0, L * 0.3); ctx.lineTo(w0 * 0.5, 0); ctx.closePath(); ctx.fill();
  } else if (kind === 'candles') {
    for (let i = 0; i < 8; i++) {
      const f = i / 8, yy = 8 * s + f * L * 1.15, hh = (5 + r() * 12) * s * 0.7, ww = 4.2 * s * 0.8, xx = (r() - 0.5) * 7 * s, up = r() < 0.55;
      ctx.globalAlpha = (1 - f) * 0.95; ctx.fillStyle = up ? '#26a69a' : '#ef5350'; ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(xx, yy - hh * 0.9); ctx.lineTo(xx, yy + hh * 0.9); ctx.stroke(); ctx.fillRect(xx - ww / 2, yy - hh / 2, ww, hh);
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/* ───────── art window ───────── */
function drawArt(ctx, card, P, x, y, w, h) {
  const r = rngFor(card, 'art'), rp = rngFor(card, 'pat'), s = card.stats, rank = P.rank;
  ctx.save(); rrPath(ctx, x, y, w, h, 10); ctx.clip();
  const g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, P.sky0); g.addColorStop(1, P.sky1); ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  for (let i = 0; i < 34; i++) { ctx.fillStyle = 'rgba(255,255,255,' + (0.2 + r() * 0.6) + ')'; const sz = r() < 0.12 ? 1.8 : 1; ctx.fillRect(x + r() * w, y + r() * h * 0.8, sz, sz); }
  const pat = PATTERNS[Math.floor(rp() * PATTERNS.length)];
  drawPattern(ctx, pat, rp, x, y, w, h, hsl(P.h1, 90, 75), 0.16);
  // celestial body
  const cx = x + 30 + r() * (w - 60), cy = y + 22 + r() * 24, cr = 16 + r() * 18, kind = card.rekt ? 'giant' : (r() < 0.45 ? 'ringed' : 'moon');
  ctx.save(); ctx.shadowColor = card.rekt ? '#ff3b5c' : hsl(P.h1, 100, 75); ctx.shadowBlur = 22;
  const cg = ctx.createRadialGradient(cx - cr * 0.3, cy - cr * 0.3, cr * 0.1, cx, cy, cr);
  if (kind === 'giant') { cg.addColorStop(0, '#ffb085'); cg.addColorStop(1, '#a3202f'); } else { cg.addColorStop(0, hsl(P.h1, 40, 96)); cg.addColorStop(1, hsl(P.h1, 45, 62)); }
  ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(cx, cy, cr, 0, 6.283); ctx.fill(); ctx.restore();
  if (kind === 'ringed') { ctx.strokeStyle = hsl(P.h1, 70, 85, 0.75); ctx.lineWidth = 2.2; ctx.beginPath(); ctx.ellipse(cx, cy, cr * 1.7, cr * 0.42, -0.4, 0, 6.283); ctx.stroke(); }
  // candle skyline
  const up = P.dir >= 0;
  for (let xx = 0, i = 0; xx < w; xx += 9, i++) {
    const trend = up ? i / (w / 9) : 1 - i / (w / 9), hh = 8 + r() * 18 + trend * 26, green = r() < (up ? 0.65 : 0.35);
    ctx.fillStyle = green ? 'rgba(38,166,154,0.34)' : 'rgba(239,83,80,0.34)'; ctx.fillRect(x + xx, y + h - hh, 6, hh);
    ctx.fillRect(x + xx + 2.5, y + h - hh - 5, 1, 5);
  }
  // rocket pose + trail
  const scl = (card.rekt ? 1.35 : 1.15) + rank * 0.16 + r() * 0.25;
  const rx = x + w * (0.22 + r() * 0.56), ry = y + h * (card.rekt ? 0.42 : 0.5) + (r() - 0.5) * 8;
  const ang = card.rekt ? Math.PI + (r() - 0.5) * 1.3 : (r() - 0.5) * 1.3;
  const tk = card.rekt ? 'smoke' : pick(r, TRAILS), L = 36 + r() * 26 + rank * 9;
  if (rank >= 3) {      // halo rays behind the rocket
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.16 + rank * 0.03; ctx.fillStyle = rank === 4 ? hsl(310, 100, 70) : '#ffd24a';
    const n = 18, off = r() * 6; for (let i = 0; i < n; i += 2) { const a0 = off + i / n * 6.283, a1 = off + (i + 1) / n * 6.283; ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx + Math.cos(a0) * 140, ry + Math.sin(a0) * 140); ctx.lineTo(rx + Math.cos(a1) * 140, ry + Math.sin(a1) * 140); ctx.closePath(); ctx.fill(); }
    ctx.restore();
  }
  drawTrail(ctx, tk, r, rx, ry, scl, ang, L, P, rank, card.rekt);
  rocketSprite(ctx, rx, ry, scl, ang, { crack: card.rekt, win: card.rekt ? '#ff9aa8' : undefined });
  if (card.rekt) {  // cracked glass + fragments
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; const ix = rx + (r() - 0.5) * 20, iy = ry + (r() - 0.5) * 12;
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + r() * 0.4, l = 30 + r() * 70; ctx.beginPath(); ctx.moveTo(ix, iy); let px = ix, py = iy; for (let k = 1; k <= 3; k++) { px += Math.cos(a + (r() - 0.5) * 0.7) * l / 3; py += Math.sin(a + (r() - 0.5) * 0.7) * l / 3; ctx.lineTo(px, py); } ctx.stroke(); }
    for (let i = 0; i < 8; i++) { ctx.fillStyle = r() < 0.5 ? '#e14b4b' : '#cfd6ea'; ctx.save(); ctx.translate(rx + (r() - 0.5) * 90, ry + (r() - 0.5) * 60); ctx.rotate(r() * 6); ctx.fillRect(-2, -1.5, 3 + r() * 4, 2 + r() * 3); ctx.restore(); }
    ctx.save(); ctx.translate(x + w * 0.5, y + h * 0.5); ctx.rotate(-0.2); ctx.font = FONT(900, 44); ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,59,92,0.85)'; ctx.strokeText('REKT', 0, 14); ctx.fillStyle = 'rgba(255,59,92,0.22)'; ctx.fillText('REKT', 0, 14); ctx.restore();
  }
  // badges (3 max) along the bottom of the art window
  const bd = card.badges.slice(0, 3); ctx.font = FONT(800, 8.5);
  let bx = x + 8; const by = y + h - 18;
  for (const nm of bd) {
    const bw = ctx.measureText(nm).width + 14; if (bx + bw > x + w - 6) break;
    ctx.fillStyle = 'rgba(6,8,18,0.82)'; rrPath(ctx, bx, by, bw, 14, 7); ctx.fill();
    ctx.strokeStyle = BADGE_COL[nm] || '#9fb3e8'; ctx.lineWidth = 1; ctx.stroke();
    ctx.textAlign = 'left'; ctx.fillStyle = BADGE_COL[nm] || '#9fb3e8'; ctx.fillText(nm, bx + 7, by + 10.2); bx += bw + 4;
  }
  ctx.restore();
  ctx.strokeStyle = hsl(P.h1, 80, 70, 0.55); ctx.lineWidth = 1.4; rrPath(ctx, x, y, w, h, 10); ctx.stroke();
  return { pattern: pat, trail: tk };
}

/* ───────── sparkline panel ───────── */
function drawSpark(ctx, card, P, x, y, w, h) {
  const s = card.stats, cs = card.path.c;
  ctx.fillStyle = 'rgba(5,8,18,0.72)'; rrPath(ctx, x, y, w, h, 8); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1; ctx.stroke();
  const called = !!s.pick;
  const upc = s.pricePct == null ? '#9fb3e8' : s.pricePct >= 0 ? '#26e0a4' : '#ff5c70';
  const rc = callCol(s);
  T(ctx, 'OPEN', x + 8, y + 11, 7, '#7f93c9', 'left', 800);
  T(ctx, called ? 'YOUR CALL' : (s.src === 'live' ? 'CHANGE \u00B7 LIVE' : 'CHANGE \u00B7 OFFLINE'), x + w / 2, y + 11, 7, called ? '#9fb3e8' : (s.src === 'live' ? '#19f0a0' : '#7f93c9'), 'center', 800);
  T(ctx, 'CLOSE', x + w - 8, y + 11, 7, '#7f93c9', 'right', 800);
  T(ctx, fmtPrice(s.open), x + 8, y + 24, 12, '#ffffff', 'left', 800, 92);
  if (called) {
    const pt = (s.pick === 'long' ? '\u25B2 LONG' : '\u25BC SHORT') + (callTag(s) ? ' ' + callTag(s) : '');
    T(ctx, pt, x + w / 2, y + 24, 11, rc, 'center', 900, 96);
  } else T(ctx, s.pricePct == null ? '--' : (s.pricePct >= 0 ? '\u25B2 +' : '\u25BC ') + s.pricePct.toFixed(2) + '%', x + w / 2, y + 24, 12, upc, 'center', 800, 84);
  T(ctx, fmtPrice(s.close), x + w - 8, y + 24, 12, s.pricePct == null ? '#ffffff' : upc, 'right', 800, 92);
  if (called) {
    T(ctx, fmtStamp(s.openTs), x + 8, y + 34, 6.8, '#9fb3e8', 'left', 700, 96);
    T(ctx, s.pricePct == null ? 'NO PRICE' : fmtMove(s.pricePct), x + w / 2, y + 34, 8, upc, 'center', 800, 80);
    T(ctx, fmtStamp(s.closeTs), x + w - 8, y + 34, 6.8, '#9fb3e8', 'right', 700, 96);
  }
  const top0 = called ? 40 : 33, cx0 = x + 10, cy0 = y + top0, cw = w - 20, ch = h - top0 - (called ? 14 : 8);
  if (!cs.length) { T(ctx, '--', x + w / 2, cy0 + ch / 2 + 4, 12, '#5f729f', 'center', 800); return; }
  let lo = Infinity, hi = -Infinity; for (const c of cs) { if (c[2] < lo) lo = c[2]; if (c[1] > hi) hi = c[1]; }
  if (hi - lo < 1e-9) { const d = Math.abs(hi) * 0.001 || 1; hi += d; lo -= d; }
  const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
  const Y = (v) => cy0 + ch - (v - lo) / (hi - lo) * ch;
  ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1; ctx.beginPath(); for (let i = 0; i < 3; i++) { const yy = cy0 + ch * (i / 2); ctx.moveTo(cx0, yy); ctx.lineTo(cx0 + cw, yy); } ctx.stroke();
  const n = cs.length, step = cw / n, bw = clamp(step * 0.58, 3, 14);
  const yOpen = Y(cs[0][0]);
  if (called) {   // winning side of the open line is washed green, losing side red
    const winUp = s.pick === 'long', yy = clamp(yOpen, cy0, cy0 + ch);
    ctx.fillStyle = winUp ? 'rgba(38,224,164,0.08)' : 'rgba(255,92,112,0.08)'; ctx.fillRect(cx0, cy0, cw, yy - cy0);
    ctx.fillStyle = winUp ? 'rgba(255,92,112,0.08)' : 'rgba(38,224,164,0.08)'; ctx.fillRect(cx0, yy, cw, cy0 + ch - yy);
  }
  ctx.setLineDash([3, 3]); ctx.strokeStyle = called ? 'rgba(255,236,160,0.9)' : 'rgba(255,255,255,0.35)'; ctx.lineWidth = called ? 1.2 : 1; ctx.beginPath(); ctx.moveTo(cx0, yOpen); ctx.lineTo(cx0 + cw, yOpen); ctx.stroke(); ctx.setLineDash([]);
  cs.forEach((c, i) => {
    const xx = cx0 + step * (i + 0.5), col = c[3] >= c[0] ? '#26a69a' : '#ef5350';
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(xx, Y(c[1])); ctx.lineTo(xx, Y(c[2])); ctx.stroke();
    const yt = Y(Math.max(c[0], c[3])), yb = Y(Math.min(c[0], c[3])); ctx.fillRect(xx - bw / 2, yt, bw, Math.max(1.6, yb - yt));
  });
  const last = cs[n - 1], lx = cx0 + step * (n - 0.5), ly = Y(last[3]);
  ctx.fillStyle = '#fff'; ctx.shadowColor = upc; ctx.shadowBlur = 8; ctx.beginPath(); ctx.arc(lx, ly, 2.6, 0, 6.283); ctx.fill(); ctx.shadowBlur = 0;
  if (called) {   // chart markers: OPEN tag on the open line, start / close times on the time axis, call verdict
    T(ctx, 'OPEN ' + fmtPrice(s.open), cx0 + 17, yOpen - 3, 6.8, '#ffeca0', 'left', 800, 92);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx0 + 0.5, cy0 + ch); ctx.lineTo(cx0 + 0.5, cy0 + ch + 3); ctx.moveTo(cx0 + cw - 0.5, cy0 + ch); ctx.lineTo(cx0 + cw - 0.5, cy0 + ch + 3); ctx.stroke();
    T(ctx, 'START ' + fmtClock(s.openTs), cx0, y + h - 3, 6.8, '#9fb3e8', 'left', 700, 90);
    T(ctx, 'END ' + fmtClock(s.closeTs), cx0 + cw, y + h - 3, 6.8, '#9fb3e8', 'right', 700, 90);
    const long = s.pick === 'long', mx = cx0 + 7;      // LONG ▲ / SHORT ▼ marker on the open line, where the call was made
    ctx.fillStyle = '#ffeca0'; ctx.beginPath();
    if (long) { ctx.moveTo(mx, yOpen - 7); ctx.lineTo(mx - 5, yOpen + 1); ctx.lineTo(mx + 5, yOpen + 1); } else { ctx.moveTo(mx, yOpen + 7); ctx.lineTo(mx - 5, yOpen - 1); ctx.lineTo(mx + 5, yOpen - 1); }
    ctx.closePath(); ctx.fill();
    const tw = 40, ty = yOpen > cy0 + ch / 2 ? cy0 + 1 : cy0 + ch - 11;
    ctx.fillStyle = 'rgba(255,236,160,0.95)'; rrPath(ctx, mx + 9, ty, tw, 10, 4); ctx.fill();
    T(ctx, long ? '\u25B2 LONG' : '\u25BC SHORT', mx + 9 + tw / 2, ty + 7.6, 7, '#1a1405', 'center', 900, tw - 4);
    T(ctx, callNote(s), x + w / 2, y + h - 3, 6.8, callCol(s), 'center', 800, 100);
  }
  if (card.path.kind === 'mult') T(ctx, 'LEVERAGE PATH (NO PRICE FEED)', x + w - 8, y + h - 4, 6.5, '#5f729f', 'right', 700);
}

/* ───────── stats grid + footer ───────── */
function drawStats(ctx, card, P, y0) {
  const s = card.stats, x0 = 14, cw = 73, ch = 28;
  const res = s.rolled ? 'NOT COUNTED' : (s.pickRes === 'wrong' && s.reason !== 'liq' && !s.practice ? 'WRONG CALL' : (RESULT[s.reason] || 'ROUND OVER'));
  const rows = [
    [['PEAK LEV', fmtLev(s.peak), '#ffd24a'], ['SURVIVED', fmtTime(s.time)], ['GREENS', fmtInt(s.caught), '#26e0a4'], ['BEST STREAK', fmtInt(s.bestStreak)]],
    [['REDS HIT', fmtInt(s.redsHit), s.redsHit ? '#ff7b8a' : null], ['TRAPS DODGED', fmtInt(s.trapsDodged), '#9fe8ff'], ['TRAPS HIT', fmtInt(s.trapsHit), s.trapsHit ? '#ff5c70' : null], ['RUGS DODGED', fmtInt(s.rugs)]],
    [['3x BOOSTS', fmtInt(s.lev3), s.lev3 ? '#7dffa8' : null], ['10x BOOSTS', fmtInt(s.lev10), s.lev10 ? '#7dffa8' : null], ['100x BOOSTS', fmtInt(s.lev100), s.lev100 ? '#ffd24a' : null], ['BULL RUNS', fmtInt(s.bulls), s.bulls ? '#26e0a4' : null]],
    [['LIVES LEFT', s.lives + ' / 3', s.lives ? '#ff7aa2' : '#ff5c70'], ['MAX SPEED', s.maxSpeed.toFixed(1) + 'x', s.maxSpeed >= 1.5 ? '#ff9a5c' : null], ['BALANCE', s.practice ? '--' : fmtPts1(s.balAfter), '#ffd24a'], ['RESULT', res, s.reason === 'max' ? '#ff9af0' : (s.reason === 'dead' || s.reason === 'liq' || res === 'WRONG CALL') ? '#ff7b8a' : '#8dffd2']]
  ];
  rows.forEach((row, ri) => row.forEach((c, ci) => {
    const x = x0 + ci * cw, y = y0 + ri * ch;
    ctx.fillStyle = (ri + ci) % 2 ? 'rgba(255,255,255,0.045)' : 'rgba(255,255,255,0.075)'; ctx.fillRect(x + 1, y + 1, cw - 2, ch - 2);
    T(ctx, c[0], x + 6, y + 10.5, 6.6, '#8aa0d8', 'left', 800, cw - 10);
    T(ctx, c[1], x + 6, y + 23, 12.5, c[2] || '#ffffff', 'left', 800, cw - 10);
  }));
}
// The score card's math, in two steps:  LEVERAGE × % MOVE = LEVERAGED %   then   LEVERAGED % × WAGER = REKT FUEL
function eqBox(ctx, x, y, w, h, label, val, col, fill) {
  ctx.fillStyle = fill || 'rgba(255,255,255,0.07)'; rrPath(ctx, x, y, w, h, 5); ctx.fill();
  T(ctx, label, x + w / 2, y + 8.5, 6, '#8aa0d8', 'center', 800, w - 4);
  T(ctx, val, x + w / 2, y + h - 5, 13, col, 'center', 900, w - 6);
}
function drawMath(ctx, card, P, y0) {
  const s = card.stats, X0 = 14, BW = 84, OP = 20, BH = 29;
  const G = '#26e0a4', R = '#ff5c70', W = '#ffffff', Y = '#ffd24a';
  const lc = s.levPct == null ? W : s.levPct > 0.0004 ? G : s.levPct < -0.0004 ? R : W;
  const liq = s.reason === 'liq';
  if (!s.pick) {   // older cards (no call): leverage and the plain payout
    T(ctx, 'FINAL LEVERAGE', 20, y0 + 9, 7, '#8aa0d8', 'left', 800);
    T(ctx, fmtLev(s.final), 18, y0 + 41, 36, Y, 'left', 900, 160);
    const L = [['WAGER', s.practice ? 'PRACTICE' : fmtPts1(s.stake), W], ['RETURN', s.practice ? '--' : fmtPts1(s.payout), Y], ['NET', s.practice ? '--' : fmtPnl(s.net), s.net > 0 ? G : s.net < 0 ? R : W]];
    L.forEach((l, i) => { const yy = y0 + 12 + i * 16; T(ctx, l[0], 192, yy, 7.5, '#8aa0d8', 'left', 800); T(ctx, l[1] + (s.practice ? '' : ' FUEL'), 306, yy, 12, l[2], 'right', 800, 92); });
    return;
  }
  const rr1 = y0 + 1, rr2 = y0 + 1 + BH + 4;
  const moveTxt = s.callPct == null ? 'NO PRICE' : fmtMv(s.callPct);
  const mc = s.callPct == null ? '#9fb3e8' : s.callPct > 0 ? G : s.callPct < 0 ? R : W;
  const capped = s.callPct != null && s.final * s.callPct < -100 && !liq;
  const bx = (i) => X0 + i * (BW + OP);
  // step 1
  if (liq) {
    ctx.fillStyle = 'rgba(255,59,92,0.16)'; rrPath(ctx, X0, rr1, 292, BH, 5); ctx.fill();
    T(ctx, 'LIQUIDATED \u00B7 FULL LOSS', X0 + 146, rr1 + 12, 8, '#ff9aa9', 'center', 800, 280);
    T(ctx, 'LEVERAGE \u2192 0x  =  \u2212100%', X0 + 146, rr1 + 25, 13, R, 'center', 900, 280);
  } else {
    eqBox(ctx, bx(0), rr1, BW, BH, 'LEVERAGE', fmtLev(s.final), Y);
    eqBox(ctx, bx(1), rr1, BW, BH, (s.pick === 'long' ? 'LONG' : 'SHORT') + ' % MOVE', moveTxt, mc);
    eqBox(ctx, bx(2), rr1, BW, BH, capped ? 'LEVERAGED % (CAP)' : 'LEVERAGED %', s.levPct == null ? '--' : fmtPctS(s.levPct), lc, 'rgba(255,255,255,0.13)');
    T(ctx, '\u00D7', bx(0) + BW + OP / 2, rr1 + BH - 7, 14, '#cfd8ff', 'center', 900);
    T(ctx, '=', bx(1) + BW + OP / 2, rr1 + BH - 7, 14, '#cfd8ff', 'center', 900);
  }
  // step 2
  const pts = s.practice ? '--' : fmtPnl(s.net) + ' FUEL';
  eqBox(ctx, bx(0), rr2, BW, BH, 'LEVERAGED %', liq ? '\u2212100%' : (s.levPct == null ? '--' : fmtPctS(s.levPct)), liq ? R : lc);
  eqBox(ctx, bx(1), rr2, BW, BH, 'WAGER', s.practice ? 'PRACTICE' : fmtPts1(s.stake) + ' FUEL', W);
  eqBox(ctx, bx(2), rr2, BW, BH, s.practice ? 'REKT FUEL' : 'REKT FUEL \u00B7 RETURN ' + fmtPts1(s.payout), pts, s.practice ? '#8aa0d8' : s.net > 0 ? G : s.net < 0 ? R : W, s.net > 0 ? 'rgba(38,224,164,0.18)' : s.net < 0 ? 'rgba(255,92,112,0.18)' : 'rgba(255,255,255,0.13)');
  T(ctx, '\u00D7', bx(0) + BW + OP / 2, rr2 + BH - 7, 14, '#cfd8ff', 'center', 900);
  T(ctx, '=', bx(1) + BW + OP / 2, rr2 + BH - 7, 14, '#cfd8ff', 'center', 900);
}
function drawFooter(ctx, card, y0) {
  const s = card.stats;
  T(ctx, fmtDate(s.ts), 16, y0 + 11, 8, '#9fb3e8', 'left', 700);
  T(ctx, 'PILOT ' + s.pid, 304, y0 + 11, 8, '#9fb3e8', 'right', 700);
  T(ctx, 'carswell585.github.io/rekt-rocket \u00B7 REKT FUEL: NO CASH VALUE' + (s.practice ? ' \u00B7 PRACTICE' : ''), CW / 2, y0 + 24, 7, '#6f82b8', 'center', 700, 290);
}

/* ───────── frame ───────── */
const FRAMES = ['classic', 'notched', 'bracket', 'neon', 'riveted'];
function frameStyle(card) { return FRAMES[Math.floor(rngFor(card, 'frame')() * FRAMES.length)]; }
function shapePath(ctx, style, x, y, w, h) { style === 'notched' ? cutPath(ctx, x, y, w, h, 18) : rrPath(ctx, x, y, w, h, 16); }
function strokeStyleFor(ctx, card, P) {
  if (card.rarity === 'mythic') { const g = ctx.createLinearGradient(0, 0, CW, CH); ['#ff5de6', '#ffd24a', '#5bffb0', '#5bc8ff', '#b46bff', '#ff5de6'].forEach((c, i) => g.addColorStop(i / 5, c)); return g; }
  if (card.rarity === 'legendary') { const g = ctx.createLinearGradient(0, 0, CW, CH); ['#fff1b0', '#ffb81c', '#fff1b0', '#d9930d'].forEach((c, i) => g.addColorStop(i / 3, c)); return g; }
  return P.rk.col;
}
function drawFrame(ctx, card, P, style) {
  const col = strokeStyleFor(ctx, card, P), lw = [5, 4, 3, 3, 7][P.rank] + (style === 'riveted' ? 0 : 0);
  ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = lw; shapePath(ctx, style, lw / 2, lw / 2, CW - lw, CH - lw); ctx.stroke();
  const ins = lw + 3; ctx.lineWidth = 1; ctx.globalAlpha = 0.6; shapePath(ctx, style, ins, ins, CW - ins * 2, CH - ins * 2); ctx.stroke(); ctx.globalAlpha = 1;
  if (style === 'bracket') {
    ctx.lineWidth = 4; ctx.lineCap = 'round'; const m = 8, l = 26; ctx.beginPath();
    [[m, m, 1, 1], [CW - m, m, -1, 1], [m, CH - m, 1, -1], [CW - m, CH - m, -1, -1]].forEach(([x, y, dx, dy]) => { ctx.moveTo(x, y + dy * l); ctx.lineTo(x, y); ctx.lineTo(x + dx * l, y); });
    ctx.stroke();
  } else if (style === 'neon') {
    ctx.shadowColor = P.rank >= 3 ? '#ffd24a' : P.rk.col; ctx.shadowBlur = 14; ctx.lineWidth = 1.6; shapePath(ctx, style, 6, 6, CW - 12, CH - 12); ctx.stroke(); ctx.shadowBlur = 0;
  } else if (style === 'riveted') {
    ctx.fillStyle = col; for (let i = 1; i < 8; i++) { [[CW * i / 8, 3.5], [CW * i / 8, CH - 3.5]].forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x, y, 1.9, 0, 6.283); ctx.fill(); }); }
    for (let i = 1; i < 12; i++) { [[3.5, CH * i / 12], [CW - 3.5, CH * i / 12]].forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x, y, 1.9, 0, 6.283); ctx.fill(); }); }
  } else if (style === 'notched') {
    ctx.fillStyle = col; [[18, 0], [CW - 18, 0], [18, CH], [CW - 18, CH]].forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x, y ? y - 7 : 7, 2.2, 0, 6.283); ctx.fill(); });
  } else {  // classic: little corner diamonds
    ctx.fillStyle = col; [[14, 14], [CW - 14, 14], [14, CH - 14], [CW - 14, CH - 14]].forEach(([x, y]) => { ctx.save(); ctx.translate(x, y); ctx.rotate(0.785); ctx.fillRect(-2.2, -2.2, 4.4, 4.4); ctx.restore(); });
  }
  ctx.restore();
}

/* ───────── base layer (cached) + holo overlay (animated) ───────── */
function drawBaseInto(ctx, card) {
  const P = palette(card), s = card.stats, style = frameStyle(card);
  ctx.save(); shapePath(ctx, style, 0, 0, CW, CH); ctx.clip();
  const g = ctx.createLinearGradient(0, 0, 0, CH); g.addColorStop(0, P.bg0); g.addColorStop(0.55, hsl(P.h0, 50, 11)); g.addColorStop(1, P.bg1); ctx.fillStyle = g; ctx.fillRect(0, 0, CW, CH);
  const rg = ctx.createRadialGradient(CW / 2, 120, 10, CW / 2, 120, 260); rg.addColorStop(0, hsl(P.h1, 80, 40, 0.28)); rg.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = rg; ctx.fillRect(0, 0, CW, CH);
  drawPattern(ctx, PATTERNS[Math.floor(rngFor(card, 'bgpat')() * PATTERNS.length)], rngFor(card, 'bgpat2'), 0, 0, CW, CH, hsl(P.h1, 80, 70), 0.055);
  // header
  rocketSprite(ctx, 22, 17, 0.42, 0.5);
  T(ctx, 'REKT ROCKET', 34, 21, 10.5, '#ffd24a', 'left', 900);
  T(ctx, card.id, CW - 16, 21, 10, '#cfd8ff', 'right', 800);
  // rarity + coin chips
  const rk = P.rk; ctx.font = FONT(900, 9);
  const rw = ctx.measureText('\u2605 ' + rk.name).width + 16;
  ctx.fillStyle = 'rgba(5,8,18,0.8)'; rrPath(ctx, 14, 28, rw, 16, 8); ctx.fill(); ctx.strokeStyle = strokeStyleFor(ctx, card, P); ctx.lineWidth = 1.3; ctx.stroke();
  T(ctx, '\u2605 ' + rk.name, 22, 39.5, 9, rk.col, 'left', 900);
  const cc = COIN_COL[s.coin];
  ctx.font = FONT(900, 9); const cw2 = ctx.measureText(s.coin).width + 16;
  ctx.fillStyle = 'rgba(5,8,18,0.8)'; rrPath(ctx, CW - 14 - cw2, 28, cw2, 16, 8); ctx.fill(); ctx.strokeStyle = cc; ctx.stroke();
  T(ctx, s.coin, CW - 14 - cw2 / 2, 39.5, 9, cc, 'center', 900);
  if (s.practice) T(ctx, 'PRACTICE', CW / 2, 39.5, 9, '#9fb3e8', 'center', 900);
  T(ctx, card.title, CW / 2, 62, 18, '#ffffff', 'center', 900, 292);
  const art = drawArt(ctx, card, P, 14, 70, 292, 76);
  drawSpark(ctx, card, P, 14, 150, 292, 108);
  drawMath(ctx, card, P, 260);
  drawStats(ctx, card, P, 326);
  drawFooter(ctx, card, 442);
  if (s.practice) { ctx.save(); ctx.translate(CW / 2, CH / 2); ctx.rotate(-0.5); ctx.font = FONT(900, 52); ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fillText('PRACTICE', 0, 16); ctx.restore(); }
  ctx.restore();
  drawFrame(ctx, card, P, style);
  return { style, pattern: art.pattern, trail: art.trail };
}
const baseCache = new Map();
function baseCanvas(card, scale) {
  const key = card.id + '|' + card.seed + '@' + scale;
  let c = baseCache.get(key); if (c) { baseCache.delete(key); baseCache.set(key, c); return c; }
  c = document.createElement('canvas'); c.width = Math.round(CW * scale); c.height = Math.round(CH * scale);
  const x = c.getContext('2d'); x.scale(scale, scale); card._info = drawBaseInto(x, card);
  baseCache.set(key, c); if (baseCache.size > 40) baseCache.delete(baseCache.keys().next().value);
  return c;
}
function holo(ctx, card, t, tx, ty) {
  const P = palette(card), rank = P.rank, style = frameStyle(card), r = rngFor(card, 'holo'), ph = r() * 6.283;
  const u = tx != null ? tx * 0.5 + 0.5 : 0.5 + 0.5 * Math.sin(t * 0.8 + ph), v = ty != null ? ty * 0.5 + 0.5 : 0.5 + 0.5 * Math.cos(t * 0.6 + ph);
  ctx.save(); shapePath(ctx, style, 0, 0, CW, CH); ctx.clip();
  const band = (cols, alpha, wid, mode) => {
    ctx.globalCompositeOperation = mode || 'screen'; ctx.globalAlpha = alpha;
    const cx = -CW * 0.4 + u * CW * 1.8, g = ctx.createLinearGradient(cx - wid, 0, cx + wid, CH * 0.8);
    cols.forEach((c, i) => g.addColorStop(i / (cols.length - 1), c)); ctx.fillStyle = g; ctx.fillRect(0, 0, CW, CH);
  };
  if (rank === 0) band(['rgba(255,255,255,0)', 'rgba(255,255,255,0.8)', 'rgba(255,255,255,0)'], 0.07, 120);
  else if (rank === 1) {
    band(['rgba(80,170,255,0)', 'rgba(120,210,255,0.95)', 'rgba(80,170,255,0)'], 0.2, 110);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 0.05; ctx.fillStyle = '#fff'; for (let yy = 0; yy < CH; yy += 3) ctx.fillRect(0, yy, CW, 1);
  } else if (rank === 2) {
    ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = 0.17;
    for (let k = -14; k < 26; k++) { ctx.fillStyle = hsl(k * 24 + t * 40 + u * 220, 100, 62); ctx.beginPath(); const x0 = k * 22 - CH * 0.4 + u * 40; ctx.moveTo(x0, 0); ctx.lineTo(x0 + 13, 0); ctx.lineTo(x0 + 13 + CH * 0.42, CH); ctx.lineTo(x0 + CH * 0.42, CH); ctx.closePath(); ctx.fill(); }
  } else if (rank === 3) {
    band(['rgba(255,214,102,0)', 'rgba(255,236,160,1)', 'rgba(255,170,30,0.8)', 'rgba(255,214,102,0)'], 0.3, 130, 'lighter');
  } else {
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.24;
    const g = ctx.createLinearGradient(0, 0, CW, CH); for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, hsl(i * 60 + t * 70 + u * 160, 100, 55)); ctx.fillStyle = g; ctx.fillRect(0, 0, CW, CH);
    ctx.globalAlpha = 0.1; ctx.fillStyle = '#fff';
    for (let i = 0; i < 6; i++) { const a0 = t * 0.35 + i * 1.047, a1 = a0 + 0.2; ctx.beginPath(); ctx.moveTo(CW / 2, CH * 0.3); ctx.lineTo(CW / 2 + Math.cos(a0) * 520, CH * 0.3 + Math.sin(a0) * 520); ctx.lineTo(CW / 2 + Math.cos(a1) * 520, CH * 0.3 + Math.sin(a1) * 520); ctx.closePath(); ctx.fill(); }
  }
  if (rank >= 2) {   // sparkle glitter (positions are seeded; twinkle uses time)
    ctx.globalCompositeOperation = 'lighter'; const n = 30 + rank * 18;
    for (let i = 0; i < n; i++) {
      const x = r() * CW, y = r() * CH, p = r() * 6.283, tw = Math.pow(Math.max(0, Math.sin(t * (2 + r() * 2) + p)), 6);
      if (tw < 0.05) continue; ctx.globalAlpha = tw * 0.9; ctx.fillStyle = rank === 4 ? hsl(i * 40 + t * 60, 100, 80) : rank === 3 ? '#fff0b8' : '#ffffff'; const sz = 0.9 + r() * (rank >= 3 ? 2.2 : 1.4);
      ctx.fillRect(x - sz, y - 0.5, sz * 2, 1); ctx.fillRect(x - 0.5, y - sz, 1, sz * 2);
    }
  }
  if (card.rekt) {   // glitch bars
    const f = Math.floor(t * 7), rg = mulberry32(f * 97 + 13); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) { const y = rg() * CH, hh = 3 + rg() * 9, o = (rg() - 0.5) * 18; ctx.globalAlpha = 0.09; ctx.fillStyle = '#ff2a4a'; ctx.fillRect(o, y, CW, hh); ctx.fillStyle = '#2affff'; ctx.fillRect(-o, y + 2, CW, hh * 0.6); }
  }
  ctx.restore();
  if (rank === 4) {   // spinning rainbow border highlight
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineWidth = 3; ctx.globalAlpha = 0.85;
    const g = ctx.createLinearGradient(CW * u, 0, CW * (1 - u), CH); for (let i = 0; i <= 5; i++) g.addColorStop(i / 5, hsl(i * 72 + t * 90, 100, 62)); ctx.strokeStyle = g; shapePath(ctx, style, 2.5, 2.5, CW - 5, CH - 5); ctx.stroke(); ctx.restore();
  }
}
// Draw the card into ctx at (x,y) with width w (height = w*1.5). opts: {t, tx, ty, noHolo}
function drawCard(ctx, card, x, y, w, opts) {
  opts = opts || {};
  const sc = w >= 250 ? 2 : 1, base = baseCanvas(card, sc), k = w / CW;
  ctx.save(); ctx.translate(x, y); ctx.scale(k, k);
  ctx.drawImage(base, 0, 0, CW, CH);
  if (!opts.noHolo) holo(ctx, card, opts.t == null ? STATIC_T : opts.t, opts.tx, opts.ty);
  ctx.restore();
}
function renderCanvas(card, scale, t) {
  scale = scale || 2;
  const c = document.createElement('canvas'); c.width = Math.round(CW * scale); c.height = Math.round(CH * scale);
  const x = c.getContext('2d'); x.drawImage(baseCanvas(card, scale), 0, 0);
  x.save(); x.scale(scale, scale); holo(x, card, t == null ? STATIC_T : t); x.restore();
  return c;
}
function cardInfo(card) { baseCanvas(card, 1); return card._info; }
let backC = null;
function drawBack(ctx, x, y, w) {
  if (!backC) {
    backC = document.createElement('canvas'); backC.width = CW * 2; backC.height = CH * 2; const c = backC.getContext('2d'); c.scale(2, 2);
    c.save(); rrPath(c, 0, 0, CW, CH, 16); c.clip();
    const g = c.createLinearGradient(0, 0, CW, CH); g.addColorStop(0, '#0b1230'); g.addColorStop(1, '#1b0c2e'); c.fillStyle = g; c.fillRect(0, 0, CW, CH);
    c.strokeStyle = 'rgba(255,210,74,0.10)'; c.lineWidth = 1; c.beginPath();
    for (let i = -CH; i < CW + CH; i += 22) { c.moveTo(i, 0); c.lineTo(i + CH, CH); c.moveTo(i + CH, 0); c.lineTo(i, CH); } c.stroke();
    const rg = c.createRadialGradient(CW / 2, CH / 2, 10, CW / 2, CH / 2, 200); rg.addColorStop(0, 'rgba(255,93,230,0.3)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = rg; c.fillRect(0, 0, CW, CH);
    rocketSprite(c, CW / 2, CH / 2 - 30, 3.2, 0.12);
    c.font = FONT(900, 46); c.textAlign = 'center'; c.lineWidth = 6; c.strokeStyle = '#ffd24a'; c.lineJoin = 'round'; c.strokeText('REKT', CW / 2, CH / 2 + 78); c.fillStyle = '#ff3b5c'; c.fillText('REKT', CW / 2, CH / 2 + 78);
    T(c, 'R O C K E T', CW / 2, CH / 2 + 108, 22, '#fff8e7', 'center', 900);
    T(c, 'SCORE CARD', CW / 2, CH - 34, 11, '#8aa0d8', 'center', 800);
    c.restore();
    c.strokeStyle = '#ffd24a'; c.lineWidth = 5; rrPath(c, 2.5, 2.5, CW - 5, CH - 5, 16); c.stroke(); c.lineWidth = 1; c.globalAlpha = 0.5; rrPath(c, 9, 9, CW - 18, CH - 18, 12); c.stroke();
  }
  ctx.drawImage(backC, x, y, w, w * CH / CW);
}

/* ───────── collection (localStorage; seeds + stats only, never images) ───────── */
let memStore = null;
const PROTECT = (c) => c.rarity === 'legendary' || c.rarity === 'mythic';
function load() {
  try { const raw = localStorage.getItem(LS_KEY); if (raw == null) return memStore ? memStore.slice() : []; const a = JSON.parse(raw); return Array.isArray(a) ? a.filter(validCard) : []; }
  catch (e) { return memStore ? memStore.slice() : []; }
}
function persist(arr) { memStore = arr.slice(); try { localStorage.setItem(LS_KEY, JSON.stringify(arr)); } catch (e) { /* storage blocked: keep in memory */ } }
function enforceCap(arr) {
  while (arr.length > CAP) {
    let oi = -1; for (let i = 0; i < arr.length; i++) if (!PROTECT(arr[i]) && (oi < 0 || arr[i].stats.ts < arr[oi].stats.ts)) oi = i;
    if (oi < 0) break; arr.splice(oi, 1);
  }
  return arr;
}
function add(card) {
  if (!validCard(card)) return load();
  const arr = load().filter(c => c.id !== card.id || c.seed !== card.seed);
  arr.push({ v: card.v, id: card.id, salt: card.salt, seed: card.seed, rarity: card.rarity, rekt: card.rekt, title: card.title, badges: card.badges, stats: card.stats, path: card.path });
  enforceCap(arr); persist(arr); return arr;
}
function list(sort) {
  const a = load();
  if (sort === 'date') a.sort((p, q) => q.stats.ts - p.stats.ts);
  else a.sort((p, q) => (RARITY[q.rarity].rank - RARITY[p.rarity].rank) || (q.stats.final - p.stats.final) || (q.stats.ts - p.stats.ts));
  return a;
}
function clear() { memStore = []; try { localStorage.removeItem(LS_KEY); } catch (e) { } }
function exportJSON() { return JSON.stringify({ game: 'rekt-rocket', v: 1, exported: Date.now(), url: GAME_URL, cards: load() }); }
function importJSON(str) {      // future cross-device collecting: verifies each card re-derives to the same id/seed
  let added = 0, bad = 0;
  try {
    const j = JSON.parse(str); const arr = load();
    for (const c of (j && j.cards) || []) {
      if (!validCard(c)) { bad++; continue; }
      const re = build(c.stats, c.salt, c.path);
      if (re.id !== c.id || re.seed !== c.seed) { bad++; continue; }
      if (arr.some(x => x.id === re.id && x.seed === re.seed)) continue;
      arr.push(re); added++;
    }
    enforceCap(arr); persist(arr);
  } catch (e) { bad++; }
  return { added, bad };
}

/* ───────── PNG export + share ───────── */
const shareText = (card) => 'My Rekt Rocket ' + RARITY[card.rarity].name + ' card "' + card.title + '" \u2014 ' + fmtLev(card.stats.final) + ' leverage (' + card.stats.coin + ', REKT FUEL, no cash value) ' + GAME_URL;
const fileName = (card) => 'rekt-rocket-' + card.id.replace('#', '') + '.png';
function toBlob(card, scale) { const c = renderCanvas(card, scale || 2); return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('toBlob failed')), 'image/png')); }
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.style.display = 'none';
  document.body.appendChild(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href); }, 4000);
}
async function share(card) {
  const blob = await toBlob(card, 2), name = fileName(card), text = shareText(card);
  try {
    const file = new File([blob], name, { type: 'image/png' });
    if (navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Rekt Rocket \u00B7 ' + card.id, text }); return { how: 'share' }; }
  } catch (e) { if (e && e.name === 'AbortError') return { how: 'cancel' }; }
  download(blob, name); return { how: 'download' };
}

window.RektCards = { CW, CH, CAP, STATIC_T, GAME_URL, RARITY, RANKS, normStats, rarityOf, badgesOf, isRekt, themeOf, build, buildPath, makeCandles, validCard, palette, frameStyle, drawCard, renderCanvas, cardInfo, drawBack, hash53, load, add, list, clear, enforceCap, exportJSON, importJSON, toBlob, share, download, shareText, fileName, fmtPrice, fmtInt, fmtLev, fmtTime, fmtDate, PATTERNS, TRAILS, FRAMES };
})();
