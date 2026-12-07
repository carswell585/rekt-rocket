// Shared bot controllers for liquidation calibration and tests.
module.exports = `function makeAct(mode, cashAt, aware) {
  let lastThink = -99, held = null;
  const ignored = {};
  return function (pd) {
    const G = pd.G;
    if (mode === 'idle') return { target: G.px };
    if (cashAt === 'cap') {
      const cap = pd.lifeCap();
      const winning = pd.pickLive().st === 'right';
      if (G.rm >= cap - 1e-9 && G.t > 2 && (winning || G.t > 170)) return { cash: true, target: held != null ? held : G.px };
    } else if (cashAt && G.rm >= cashAt && G.t > 2 && (!aware || pd.pickLive().st === 'right' || G.t > 170)) return { cash: true, target: held != null ? held : G.px };
    const typ = mode === 'typical', skill = mode === 'skilled' || mode === 'capWait', dodge = mode === 'dodger';
    if (typ && held != null && G.t - lastThink < 0.18) return { target: held };
    let bestX = G.px, bestS = -1e9;
    const missedWarn = (w) => {
      const id = w.col + ':' + w.born;
      if (ignored[id] === undefined) ignored[id] = Math.random() < 0.50;
      return ignored[id];
    };
    for (let x = 20; x <= 340; x += 4) {
      let s = -Math.abs(x - G.px) * (skill ? 0.01 : 0.022);
      for (const c of G.cands) {
        const dy = pd.PY - c.y; if (dy < -50 || dy > 430) continue;
        const dx = Math.abs(c.x - x), wd = c.w / 2 + (pd.PR || 17) * 0.78 + 8;
        const green = c.type === 'g' || c.type === 'whale' || c.type === 'dia';
        const liq = c.type === 'liq', lev = c.lev || 0, trap = !green && !liq && lev;
        if (liq) {
          if (dx < wd + 10) s -= 5000 * (1.35 - Math.max(dy, 0) / 520);
          else if (dx < wd + 40) s -= 60;
        } else if (!green) {
          const danger = trap ? (lev >= 100 ? 30 : lev >= 10 ? 10 : 4) : 1;
          if (dx < wd) s -= 550 * danger * (1.2 - dy / 330);
          else if (dx < wd + 26) s -= 8 * danger;
        } else if (skill && lev) s += (lev >= 100 ? 36 : lev >= 10 ? 14 : 7) * (1 - dy / 400);
        else if (skill && dx < 14) s += 6 * (1 - dy / 400);
        else if (typ && green && dx < 12 && dy > 50) s += 2.5 * (1 - dy / 400);
        else if (dodge && green) { if (dx < wd) s -= (lev ? 320 : 200) * (1.2 - dy / 330); }
      }
      for (const w of (G.liqWarns || [])) {
        if (typ && missedWarn(w)) continue;
        const dx = Math.abs(w.x - x);
        if (dx < pd.CW * 0.55) s -= 2800 * (0.35 + 0.65 * (w.t / Math.max(0.2, w.dur)));
      }
      if (G.rugWarn > 0) {
        const g0 = G.rugGap * pd.CW, gw = (G.t > 90 ? 1 : 2) * pd.CW;
        if (x >= g0 && x <= g0 + gw) s += 800;
      }
      if (s > bestS) { bestS = s; bestX = x; }
    }
    if (typ) {
      const liq = G.cands.find(c => c.type === 'liq' && !c.dead);
      const warn = (G.liqWarns || []).find(w => !missedWarn(w));
      const threat = liq || warn;
      if (threat) {
        const tx = threat.x;
        let side = G.px <= tx ? -1 : 1;
        if (Math.random() < 0.20) side = -side;
        const dist = 28 + Math.random() * 42;
        bestX = G.px + side * dist + (Math.random() - 0.5) * 18;
      } else {
        bestX += (Math.random() - 0.5) * 16;
      }
      lastThink = G.t; held = bestX;
    }
    return { target: bestX };
  };
}`;
