/* REKT ROCKET — shared live board (BOARD-LIVE-v1).
   The candle stream is a pure function of (coin, absolute UTC time): every player on the same coin at the same
   moment sees the same spawns (positions, types, boosts, traps, liquidations, rug pulls, 100x cage, safe zones).
   No server. Time is cut into UTC minutes; each (coin, minute) has a seeded schedule ("skeleton": WHEN things
   happen, independent of anything live) and each slot is "realized" with its own seeded RNG and one quantized
   shared market-bias level (-1…+1 in steps of 0.5, from the coin's per-second candle opens).
   Nothing here reads player state (leverage, lives, streak, position, speed). */
(function (root) {
'use strict';
const K = { W: 360, H: 640, COLS: 6, CW: 60, PY: 548, PR: 17, PATH_PAD: 20, LAT_PAD: 24, LAT_BASE: 620,
  CAGE_ROWS: 5, CAGE_FALL: 1.22, CAGE_GAP_W: 2, CAGE_RED_W: 22 };
// Tunables (the calibration script may change them; they never depend on a player).
const T = {
  CALM_DUR: 5.5,            // SAFE ZONE = the first 5.5 s of every UTC minute
  ACTIVE_END: 52,           // no new spawns after this second of the minute (the field drains before the next zone)
  V0: 250, VSL: 1.8,        // fall speed (px/s) = V0 + VSL × (second of the minute)
  RI0: 0.80, RIS: 0.0030, RIMIN: 0.40,     // seconds between rows = max(RIMIN, RI0 − RIS × second)
  RED0: 0.26, REDS: 0.0020, RED_EASE: 0, BIAS_RED: 0.25,   // plain-red share = RED0 + REDS × second − bias × BIAS_RED
  P3: 0.12, P10: 0.028, P10_M0: 12, PTRAP: 0.07, TRAP_EVERY: 3, WHALE_M: 15, GAP3_M: 24,
  TRAP_MIX: [3, 3, 3, 3, 3, 3, 3, 10, 10, 100],
  P_CAGE: 0.30, CAGE_T0: 16, CAGE_T1: 38,
  RUG_T0: 14, RUG_TSPAN: 6, RUG_GAP0: 16, RUG_GAPSPAN: 6, RUG_WARN: 1.15, RUG_LAST: 44, RUG_LIFE: 3.4,
  LIQ_T0: 9, LIQ_SLOT: 4.5, LIQ_Q: 0.55, LIQ_LAST: 46, LIQ_TSPAN: 28, LIQ_WARN_MIN: 0.70, LIQ_WARN_MAX: 1.00, LIQ_LIFE: 3.6
};
const MIN = 60;

/* ───────── seeded RNG ───────── */
function hash32(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  h ^= h >>> 16; h = Math.imul(h, 2246822507) >>> 0; h ^= h >>> 13; h = Math.imul(h, 3266489909) >>> 0; h ^= h >>> 16;
  return h >>> 0;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = (coin, mi, key) => mulberry32(hash32('rekt-board-v1|' + coin + '|' + mi + '|' + key));
const rnd = (R, a, b) => a + R() * (b - a);
const ri = (R, a, b) => Math.floor(rnd(R, a, b + 1));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ───────── shared physics ───────── */
const vAt = (m) => Math.min(630, T.V0 + T.VSL * m);                 // fall speed at second m of the minute
const F1 = (m) => T.V0 * m + T.VSL * m * m / 2;                      // distance fallen since the minute began
const Fabs = (wt) => { const mi = Math.floor(wt / MIN), m = wt - mi * MIN; return mi * F1(MIN) + F1(m); };
const minuteOf = (wt) => Math.floor(wt / MIN);
const secOf = (wt) => wt - Math.floor(wt / MIN) * MIN;
const yAt = (c, wt) => c.y0 + (Fabs(wt) - Fabs(c.ts)) * (c.fall || 1);   // a spawned candle's y at world time wt
const rowInterval = (m) => Math.max(T.RIMIN, T.RI0 - T.RIS * m);
const baseRed = (m) => clamp(T.RED0 + m * T.REDS - T.RED_EASE, 0.12, 0.62);
const pRed = (m, x) => clamp(baseRed(m) - (x || 0) * T.BIAS_RED, 0.12, 0.75);
const pathNeed = () => 2 * K.PR + K.PATH_PAD;
function gapClearance(xL, wL, xR, wR) {
  const left = (wL > 0) ? (xL + wL / 2 + K.PR * 0.78) : (K.PR + 2);
  const right = (wR > 0) ? (xR - wR / 2 - K.PR * 0.78) : (K.W - K.PR - 2);
  return right - left;
}
function laneClearance(gapCol, gapW, redW) {
  const leftCol = gapCol - 1, rightCol = gapCol + gapW;
  const xL = leftCol >= 0 ? leftCol * K.CW + K.CW / 2 : 0, xR = rightCol < K.COLS ? rightCol * K.CW + K.CW / 2 : K.W;
  return gapClearance(xL, leftCol >= 0 ? redW : 0, xR, rightCol < K.COLS ? redW : 0);
}

/* ───────── candle specs (seeded; plain objects, same fields the game draws) ───────── */
function mk(R, type, x, y, extra) {
  const c = { type, x, y, w: ri(R, 20, 28), h: ri(R, 22, 62), wickUp: 0, wickDn: 0, passed: false, near: false, seed: R() * 6.28 };
  const roll = R();
  if (roll < 0.10) { c.h = ri(R, 3, 9); c.wickUp = ri(R, 12, 28); c.wickDn = ri(R, 12, 28); }
  else if (roll < 0.22) {
    if (type === 'r') { c.wickUp = ri(R, Math.floor(c.h * 0.7), Math.floor(c.h * 1.5) + 8); c.wickDn = ri(R, 3, 10); }
    else { c.wickDn = ri(R, Math.floor(c.h * 0.7), Math.floor(c.h * 1.5) + 8); c.wickUp = ri(R, 3, 10); }
  } else { c.wickUp = ri(R, 4, Math.max(8, Math.floor(c.h * 0.7))); c.wickDn = ri(R, 4, Math.max(8, Math.floor(c.h * 0.7))); }
  if (type === 'whale') { c.w = 42; c.h = 70; c.wickUp = ri(R, 8, 22); c.wickDn = ri(R, 10, 28); }
  if (type === 'dia') { c.w = 26; c.h = 26; c.wickUp = 10; c.wickDn = 10; }
  if (type === 'rug') { c.w = K.CW - 8; c.h = 44; c.wickUp = ri(R, 6, 14); c.wickDn = ri(R, 48, 88); }
  if (type === 'liq') { c.w = 34; c.h = 70; c.wickUp = 16; c.wickDn = 18; c.x0 = c.x; }
  if (extra) Object.assign(c, extra);
  if (c.lev) {
    if (c.lev >= 100) { c.w = 32; c.h = 64; c.wickUp = ri(R, 10, 22); c.wickDn = ri(R, 10, 24); }
    else if (c.lev >= 10) { c.w = 30; c.h = 54; c.wickUp = ri(R, 8, 20); c.wickDn = ri(R, 8, 20); }
    else { c.w = 28; c.h = 48; }
  }
  return c;
}

/* ───────── 100x zig-zag cage (a 5-row red cage with a reachable 2-column lane) ───────── */
function cageDy(m) { return Math.max(84, Math.ceil((K.CW + K.LAT_PAD) / Math.max(80, K.LAT_BASE) * vAt(m) * K.CAGE_FALL)); }
function validateCagePlan(plan, m) {
  if (!plan || !plan.gaps) return { ok: false, reason: 'empty' };
  const gapW = plan.gapW || K.CAGE_GAP_W, redW = plan.redW || K.CAGE_RED_W, need = pathNeed();
  const vFall = vAt(m == null ? 20 : m) * (plan.fall || K.CAGE_FALL);
  const minDy = (K.CW + K.LAT_PAD) / Math.max(80, K.LAT_BASE) * vFall;
  if ((plan.dy || 0) + 1e-6 < minDy) return { ok: false, reason: 'dy', minDy, dy: plan.dy };
  if (plan.gaps.length !== K.CAGE_ROWS) return { ok: false, reason: 'rows' };
  for (let i = 0; i < plan.gaps.length; i++) {
    const g = plan.gaps[i];
    if (g < 0 || g > K.COLS - gapW) return { ok: false, reason: 'bounds' };
    if (laneClearance(g, gapW, redW) < need) return { ok: false, reason: 'clear' };
    if (i && Math.abs(g - plan.gaps[i - 1]) !== 1) return { ok: false, reason: 'shift' };
  }
  const mid = plan.levRow != null ? plan.levRow : 2, gMid = plan.gaps[mid], gPrev = plan.gaps[mid - 1], overlap = [];
  for (let c = gMid; c < gMid + gapW; c++) if (c >= gPrev && c < gPrev + gapW) overlap.push(c);
  if (!overlap.includes(plan.levCol)) return { ok: false, reason: 'levCol' };
  for (const tr of plan.traps || []) {
    const g = plan.gaps[tr.row];
    if (tr.col >= g && tr.col < g + gapW) return { ok: false, reason: 'trapInLane' };
    if (tr.lev >= 100) return { ok: false, reason: 'liqTrap' };
  }
  return { ok: true, minDy, need, clear: laneClearance(gMid, gapW, redW), overlap };
}
function planCage(R, m) {
  const gapW = K.CAGE_GAP_W, redW = K.CAGE_RED_W, dy = cageDy(m), n = K.CAGE_ROWS;
  for (let attempt = 0; attempt < 32; attempt++) {
    const gaps = []; let g = ri(R, 0, K.COLS - gapW); gaps.push(g);
    for (let r = 1; r < n; r++) {
      const opts = []; if (g - 1 >= 0) opts.push(g - 1); if (g + 1 <= K.COLS - gapW) opts.push(g + 1);
      if (!opts.length) break; g = opts[ri(R, 0, opts.length - 1)]; gaps.push(g);
    }
    if (gaps.length !== n) continue;
    const levRow = 2, gMid = gaps[levRow], gPrev = gaps[levRow - 1], overlap = [];
    for (let c = gMid; c < gMid + gapW; c++) if (c >= gPrev && c < gPrev + gapW) overlap.push(c);
    if (!overlap.length) continue;
    const levCol = overlap[ri(R, 0, overlap.length - 1)], traps = [];
    const maybeTrap = (row) => {
      const g0 = gaps[row], spots = [];
      for (let c = 0; c < K.COLS; c++) { if (c >= g0 && c < g0 + gapW) continue; if (c === g0 - 1 || c === g0 + gapW) continue; spots.push(c); }
      if (spots.length) traps.push({ row, col: spots[ri(R, 0, spots.length - 1)], lev: R() < 0.7 ? 3 : 10 });
    };
    maybeTrap(0); maybeTrap(n - 1);
    const plan = { gaps, levCol, levRow, dy, fall: K.CAGE_FALL, redW, gapW, traps, rows: n };
    const v = validateCagePlan(plan, m);
    if (v.ok) return Object.assign(plan, v, { gapCol: gaps[0] });
  }
  return null;
}
const cageTransit = (plan, m) => (90 + (plan.rows - 1) * plan.dy + 140) / Math.max(80, vAt(m) * plan.fall) + 0.5;

/* ───────── per-(coin, minute) skeleton: WHEN things happen (no live input) ───────── */
const skCache = new Map();
function skeleton(coin, mi) {
  const key = coin + '|' + mi + '|' + JSON.stringify(T);
  if (skCache.has(key)) return skCache.get(key);
  const R = rng(coin, mi, 'tl'), Rg = rng(coin, mi, 'gap'), Rc = rng(coin, mi, 'cage');
  const slots = [], forb = [];
  const A0 = T.CALM_DUR + 0.25, A1 = T.ACTIVE_END;
  const cageOn = R() < T.P_CAGE, cageAt = T.CAGE_T0 + R() * (T.CAGE_T1 - T.CAGE_T0);
  let rugAt = T.RUG_T0 + R() * T.RUG_TSPAN, cageDone = false, t = A0, k = 0, gap = 2, guard = 0, cage = null;
  while (t < A1 && guard++ < 400) {
    if (cageOn && !cageDone && t >= cageAt) {
      cageDone = true;
      const plan = planCage(Rc, t);
      if (plan) {
        const tr = cageTransit(plan, t);
        slots.push({ kind: 'cage', t, plan }); cage = { t, plan, until: t + tr };
        const cols = new Set(); for (const g of plan.gaps) for (let c = g; c < g + plan.gapW; c++) cols.add(c);
        forb.push({ t0: t - 0.5, t1: t + tr + 3.2, cols, what: 'cage' });
        gap = plan.gaps[plan.gaps.length - 1]; rugAt = Math.max(rugAt, t + tr + 2); t = t + tr; continue;
      }
    }
    if (t >= rugAt && t >= 12 && t <= T.RUG_LAST && !(cageOn && !cageDone && cageAt - t < 3.5)) {
      const rg = clamp(gap + ri(R, -2, 2), 0, K.COLS - 2), tr = t + T.RUG_WARN;
      slots.push({ kind: 'rugwarn', t, gap: rg, dur: T.RUG_WARN });
      slots.push({ kind: 'rug', t: tr, gap: rg });
      forb.push({ t0: t, t1: tr + T.RUG_LIFE, cols: new Set([rg, rg + 1]), what: 'rug' });
      gap = rg; rugAt = t + T.RUG_GAP0 + R() * T.RUG_GAPSPAN; t = tr + 2.2 * rowInterval(tr); continue;
    }
    const gapW = t < T.GAP3_M ? 3 : 2;
    gap = clamp(gap + ri(Rg, -2, 2), 0, K.COLS - gapW);
    slots.push({ kind: 'row', k: k++, t, gap, gapW });
    t += rowInterval(t);
  }
  for (let j = 0, tl = T.LIQ_T0; tl <= T.LIQ_LAST; j++, tl = T.LIQ_T0 + j * T.LIQ_SLOT) slots.push({ kind: 'liq', j, t: tl });
  slots.forEach((s, i) => { s._i = i; });
  slots.sort((a, b) => a.t - b.t || a._i - b._i);
  const sk = { coin, mi, slots, forb, cage };
  if (skCache.size > 64) skCache.clear();
  skCache.set(key, sk);
  return sk;
}

/* ───────── realize one slot into timed items (uses that slot's own RNG + one bias level x) ───────── */
const pickTrapLev = (R) => T.TRAP_MIX[ri(R, 0, T.TRAP_MIX.length - 1)];
function realizeRow(coin, mi, s, x) {
  const R = rng(coin, mi, 'row' + s.k), m = s.t, t0 = mi * MIN + s.t, out = [];
  const p3 = T.P3 * (1 + 0.35 * x), p10 = (m >= T.P10_M0 ? T.P10 : 0) * (1 + 0.35 * x);
  const pTrap = s.k % T.TRAP_EVERY === 0 ? clamp(T.PTRAP * T.TRAP_EVERY * (1 - 0.35 * x), 0, 0.5) : 0;
  const push = (c) => out.push({ t: t0, kind: 'cand', c });
  if (R() < p10) {   // 10x green flanked by reds, with a reachable 2-column lane
    const gapW = 2, redW = 22, need = pathNeed(), opts = [];
    for (let g0 = 0; g0 <= K.COLS - gapW; g0++) if (laneClearance(g0, gapW, redW) >= need) opts.push(g0);
    if (opts.length) {
      let g0 = opts[0], bd = 1e9; for (const o of opts) { const d = Math.abs(o - s.gap); if (d < bd) { bd = d; g0 = o; } }
      const tenCol = g0 + (R() < 0.5 ? 0 : 1);
      for (let c = 0; c < K.COLS; c++) {
        const cx = c * K.CW + K.CW / 2, inGap = c >= g0 && c < g0 + gapW;
        if (c === tenCol) push(mk(R, 'g', cx, -70, { lev: 10, fall: 1.16, w: 30, h: 54 }));
        else if (!inGap) push(mk(R, 'r', cx, -70, { w: redW, h: 40, wickUp: 8, wickDn: 10 }));
      }
      return out;
    }
  }
  const pr = pRed(m, x), g0 = s.gap, gapW = s.gapW, row = [];
  for (let c = 0; c < K.COLS; c++) {
    const inGap = c >= g0 && c < g0 + gapW, cx = c * K.CW + K.CW / 2, r = R(), jx = cx + rnd(R, -9, 9);
    if (!inGap) {
      if (r < pr) row.push(mk(R, 'r', jx, -50 - rnd(R, 0, 20), { plain: true }));
      else if (r < pr + 0.13) row.push(mk(R, 'g', jx, -50 - rnd(R, 0, 20)));
    } else if (r < 0.55) {
      const q = R();
      if (q < 0.035) row.push(mk(R, 'dia', jx, -50));
      else if (q < 0.07 && m >= T.WHALE_M) row.push(mk(R, 'whale', jx, -60));
      else row.push(mk(R, 'g', jx, -50 - rnd(R, 0, 20)));
    }
  }
  if (R() < p3) {
    const greens = row.filter(k => k.type === 'g' && !k.lev);
    if (greens.length) { const tg = greens[ri(R, 0, greens.length - 1)]; tg.lev = 3; tg.w = 28; tg.h = 48; }
  }
  if (pTrap > 0 && R() < pTrap) {
    const spots = [];
    for (let c = 0; c < K.COLS; c++) {
      if (c >= g0 && c < g0 + gapW) continue;
      const cx = c * K.CW + K.CW / 2, taken = row.find(k => Math.abs(k.x - cx) < K.CW * 0.4);
      if (taken && (taken.lev || taken.type === 'dia' || taken.type === 'whale' || taken.type === 'g')) continue;
      spots.push({ c, cx, taken });
    }
    if (spots.length) {
      const sp = spots[ri(R, 0, spots.length - 1)], lev = pickTrapLev(R);
      if (sp.taken && sp.taken.type === 'r') { const tk = sp.taken; tk.lev = lev; tk.plain = false; tk.y = Math.min(tk.y, -110); tk.w = lev >= 100 ? 32 : 28; tk.h = lev >= 100 ? 60 : 50; }
      else row.push(mk(R, 'r', sp.cx, lev >= 100 ? -140 : -110, { lev, fall: lev >= 10 ? 1.05 : 1 }));
    }
  }
  for (const c of row) push(c);
  return out;
}
function realizeRug(coin, mi, s) {
  const R = rng(coin, mi, 'rug' + s.t.toFixed(3)), t0 = mi * MIN + s.t, out = [{ t: t0, kind: 'rugrow' }], g0 = s.gap, gapW = 2;
  for (let c = 0; c < K.COLS; c++) {
    const inGap = c >= g0 && c < g0 + gapW, cx = c * K.CW + K.CW / 2;
    if (!inGap) out.push({ t: t0, kind: 'cand', c: mk(R, 'rug', cx, -50) });
    else if (c === g0) out.push({ t: t0, kind: 'cand', c: mk(R, 'whale', cx + (gapW > 1 ? K.CW / 2 : 0), -60) });
  }
  return out;
}
function realizeCage(coin, mi, s) {
  const R = rng(coin, mi, 'cagec'), plan = s.plan, t0 = mi * MIN + s.t, out = [{ t: t0, kind: 'cageflag' }];
  for (let r = 0; r < plan.rows; r++) {
    const y = -90 - r * plan.dy, g0 = plan.gaps[r], withLev = r === plan.levRow;
    for (let c = 0; c < K.COLS; c++) {
      const cx = c * K.CW + K.CW / 2, inGap = c >= g0 && c < g0 + plan.gapW, trap = (plan.traps || []).find(tp => tp.row === r && tp.col === c);
      if (withLev && c === plan.levCol) out.push({ t: t0, kind: 'cand', c: mk(R, 'g', cx, y, { lev: 100, cage: true, fall: plan.fall, w: 32, h: 64 }) });
      else if (!inGap) {
        const extra = { w: plan.redW, h: 40, cage: true, wickUp: 8, wickDn: 10, fall: plan.fall };
        if (trap) { extra.lev = trap.lev; extra.h = 50; }
        out.push({ t: t0, kind: 'cand', c: mk(R, 'r', cx, y, extra) });
      }
    }
  }
  return out;
}
function realizeLiq(coin, mi, s, x, sk) {
  const m = s.t, R = rng(coin, mi, 'liq' + s.j);
  const timeF = 0.50 + 0.50 * clamp((m - T.LIQ_T0) / T.LIQ_TSPAN, 0, 1), fallF = 1 + 0.40 * Math.max(0, -x);
  const q = clamp(T.LIQ_Q * timeF * fallF, 0, 0.9);
  const roll = R(), dur = T.LIQ_WARN_MIN + R() * (T.LIQ_WARN_MAX - T.LIQ_WARN_MIN), pickR = R();
  if (roll >= q) return [];
  const bad = new Set();
  for (const f of sk.forb) if (f.t1 >= m && f.t0 <= m + dur + T.LIQ_LIFE) for (const c of f.cols) bad.add(c);
  const opts = []; for (let c = 0; c < K.COLS; c++) if (!bad.has(c)) opts.push(c);
  if (!opts.length) return [];
  const col = opts[Math.min(opts.length - 1, Math.floor(pickR * opts.length))], cx = col * K.CW + K.CW / 2, t0 = mi * MIN + m;
  const Rc = rng(coin, mi, 'liqc' + s.j);
  return [{ t: t0, kind: 'liqwarn', col, x: cx, dur },
          { t: t0 + dur, kind: 'cand', c: mk(Rc, 'liq', cx, Math.min(-70, K.PY - 0.95 * vAt(m + dur) - 30), { w: 34, h: 70, wickUp: 16, wickDn: 18, fall: 1, x0: cx, home: 0, liq: true }) }];
}

/* ───────── shared market bias: quantized price change from per-second candle opens ───────── */
// priceAt(coin, absSecond) → the coin's price at the open of that UTC second (or null). The bias for a slot at second s
// compares the opens at s−2 and s−17 (completed seconds only), scales by the coin and rounds to −1, −.5, 0, .5, 1.
const SCALE = { BTC: 0.22, ETH: 0.32, SOL: 0.50 };
const BIAS = { WIN: 15, LAG: 2, K: 0.55 };
function biasFrom(coin, absSec, priceAt) {
  if (!priceAt) return 0;
  const a = priceAt(coin, absSec - BIAS.LAG - BIAS.WIN), b = priceAt(coin, absSec - BIAS.LAG);
  if (!(a > 0) || !(b > 0)) return 0;
  const x = clamp(((b - a) / a * 100) / ((SCALE[coin] || 0.3) * BIAS.K), -1, 1);
  return Math.round(x * 2) / 2 + 0;
}

/* ───────── cursor: turns the schedule into the items due by world time wt (join anywhere, same result) ───────── */
class Cursor {
  constructor(coin, priceAt) { this.coin = coin; this.priceAt = priceAt || null; this.mi = null; this.i = 0; this.pend = []; this.last = -1; }
  bias(absT) { return this.biasFn ? this.biasFn(this.coin, Math.floor(absT)) : biasFrom(this.coin, Math.floor(absT), this.priceAt); }
  advance(wt) {
    const mi = Math.floor(wt / MIN);
    if (this.mi !== mi || wt < this.last) { this.mi = mi; this.sk = skeleton(this.coin, mi); this.i = 0; this.pend = []; }
    this.last = wt;
    const sk = this.sk, slots = sk.slots, base = mi * MIN;
    while (this.i < slots.length && base + slots[this.i].t <= wt) {
      const s = slots[this.i++];
      let items = [];
      if (s.kind === 'row') items = realizeRow(this.coin, mi, s, this.bias(base + s.t));
      else if (s.kind === 'rugwarn') items = [{ t: base + s.t, kind: 'rugwarn', gap: s.gap, dur: s.dur }];
      else if (s.kind === 'rug') items = realizeRug(this.coin, mi, s);
      else if (s.kind === 'cage') items = realizeCage(this.coin, mi, s);
      else if (s.kind === 'liq') items = realizeLiq(this.coin, mi, s, this.bias(base + s.t), sk);
      for (const it of items) this.pend.push(it);
    }
    const due = [], keep = [];
    for (const it of this.pend) (it.t <= wt ? due : keep).push(it);
    this.pend = keep;
    due.sort((a, b) => a.t - b.t);
    return due;
  }
}
// every item in [t0, t1) for a coin, as a fresh independent observer would see it (used by tests)
function range(coin, t0, t1, opt) {
  opt = opt || {};
  const out = [];
  for (let mi = minuteOf(t0); mi <= minuteOf(t1 - 1e-6); mi++) {
    const end = Math.min(t1 - 1e-6, mi * MIN + MIN - 1e-6); if (end < mi * MIN) continue;
    const c = new Cursor(coin, opt.priceAt); if (opt.biasFn) c.biasFn = opt.biasFn;
    for (const it of c.advance(end)) if (it.t >= t0 && it.t < t1 && minuteOf(it.t) === mi) out.push(it);
  }
  return out;
}
const f3 = (v) => (Math.round(v * 1000) / 1000).toFixed(3);
function digest(items) {
  return items.map(i => i.kind + '@' + f3(i.t) + (i.c ? ':' + [i.c.type, f3(i.c.x), f3(i.c.y), i.c.w, i.c.h, i.c.lev || 0, i.c.fall || 1, f3(i.c.seed)].join(',') : (i.col != null ? ':' + i.col + ',' + f3(i.dur) : (i.gap != null ? ':' + i.gap : '')))).join('|');
}
const phase = (wt) => { const m = secOf(wt); return { mi: minuteOf(wt), m, calm: m < T.CALM_DUR, pre: m >= T.ACTIVE_END, toZone: MIN - m, calmLeft: Math.max(0, T.CALM_DUR - m) }; };

root.RektBoard = { K, T, MIN, hash32, mulberry32, rng, vAt, F1, Fabs, yAt, minuteOf, secOf, rowInterval, baseRed, pRed, pathNeed, laneClearance,
  validateCagePlan, planCage, cageTransit, cageDy, skeleton, Cursor, range, digest, phase, biasFrom, BIAS, SCALE, mk, MARKER: 'BOARD-LIVE-v1' };
})(typeof window !== 'undefined' ? window : globalThis);
