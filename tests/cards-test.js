// Score-card pack tests. Run: node cards-test.js  (serves ../ locally; price feed is mocked, play.fun SDK is the local stub)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..'), shots = path.join(root, 'screenshots-review');
fs.mkdirSync(shots, { recursive: true });
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const f = path.join(root, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); });
const checks = [], errors = [];
const ok = (name, cond, detail) => { checks.push({ name, pass: !!cond, detail }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 300) : '')); };
async function mk(browser, opts = {}) {
  const vp = opts.vp || { width: 393, height: 852 }, mobile = vp.width < 800;
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, hasTouch: false, acceptDownloads: true });
  if (!opts.liveFeed) await ctx.addInitScript(() => { window.__NO_FEED = true; });   // deterministic: no network price feed unless a test mocks one
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|ERR_BLOCKED|Failed to load resource/.test(m.text())) errors.push((opts.tag || '') + ' console: ' + m.text()); });
  page.on('pageerror', e => errors.push((opts.tag || '') + ' pageerror: ' + e.message));
  if (opts.stub) await page.route('https://sdk.play.fun/**', r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(__dirname, 'sdk-stub.js'), 'utf8') }));
  return { ctx, page };
}
const S = (page, fn, arg) => page.evaluate(fn, arg);
const pos = async (page, x, y) => { const r = await page.evaluate(() => { const b = document.getElementById('c').getBoundingClientRect(); return { l: b.left, t: b.top, w: b.width, h: b.height }; }); return [r.l + x / 360 * r.w, r.t + y / 640 * r.h]; };
const click = async (page, x, y) => { const [px, py] = await pos(page, x, y); await page.mouse.click(px, py); };
const fresh = async (page, url) => { await page.goto(url); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(500); await page.evaluate(() => { const n = Date.now(), s = Math.floor(n / 86400000) * 86400000; window.__pd.setClock(s + 12 * 3600 * 1000 - n); }); };
const mock = (page, p0 = 46000) => S(page, (p) => window.__pd.feedMock([{ p, at: -45000 }, { p, at: 0 }]), p0);
// run a wagered round that ends with the given stats; leaves state 'over' with the sealed pack
const roundWith = (page, o) => S(page, (o) => {
  const pd = window.__pd; pd.enterBet(); pd.setStake(o.stake || 250); pd.startRound(); const G = pd.G;
  Object.assign(G, o.g || {}); if (o.lg) Object.assign(G.lg, o.lg); G.rm = o.rm; G.peakM = o.peak != null ? o.peak : Math.max(o.rm, 1); G.t = o.t || 94;
  if (o.price) pd.feedApplyPrice(o.price);
  pd.endRound(o.reason || 'cash'); return { st: pd.state, card: pd.G.card && pd.G.card.id };
}, o);
const phase = (page) => S(page, () => window.__pd.G.pack && window.__pd.G.pack.phase);
const hashCanvas = (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 5381; for (let i = 0; i < d.length; i += 3) h = ((h << 5) + h + d[i]) | 0; return h; };

(async () => {
  await new Promise(r => srv.listen(0, r)); const url = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  let { ctx, page } = await mk(browser, { tag: 'cards' });
  await fresh(page, url);
  ok('cards.js loaded and marker present', await S(page, () => !!window.__pd.RC && window.__pd.CARDS_MARKER === 'CARD-PACKS-v1'));

  // ───────── 1. OPEN / CLOSE capture with a mocked price feed ─────────
  await mock(page, 46000);
  const r1 = await roundWith(page, { rm: 2.4, peak: 3.1, price: 46500 });
  const c1 = await S(page, () => { const G = window.__pd.G; return { open: G.open && G.open.p, close: G.closeInfo.p, st: G.card.stats, id: G.card.id, rar: G.card.rarity, pathKind: G.card.path.kind, n: G.card.path.c.length }; });
  ok('round OPEN price captured at round start', c1.open === 46000, c1.open);
  ok('round CLOSE price captured at round end', c1.close === 46500, c1.close);
  ok('card stores open/close, live source, and % change is derivable (+1.09%)', c1.st.open === 46000 && c1.st.close === 46500 && c1.st.src === 'live' && Math.abs(c1.st.pricePct - 1.087) < 0.01, { open: c1.st.open, close: c1.st.close, pct: c1.st.pricePct, src: c1.st.src });
  ok('state is over with a sealed pack after the round', r1.st === 'over' && (await phase(page)) === 'sealed');
  ok('card sparkline is built from the real price path', c1.pathKind === 'price' && c1.n >= 1, { kind: c1.pathKind, n: c1.n });

  // ───────── 2. offline round shows "--" ─────────
  await S(page, () => window.__pd.packSkip());
  await S(page, () => window.__pd.feedMock([], { offline: true }));
  await roundWith(page, { rm: 1.3, peak: 1.4 });
  const off = await S(page, () => {
    const G = window.__pd.G, strs = []; const ft = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (t) { strs.push(String(t)); return ft.apply(this, arguments); };
    const R = window.RektCards; R.renderCanvas(R.build(G.card.stats, 777, G.card.path), 1); CanvasRenderingContext2D.prototype.fillText = ft;
    return { open: G.card.stats.open, close: G.card.stats.close, src: G.card.stats.src, kind: G.card.path.kind, dashes: strs.filter(s => s === '--').length, strs };
  });
  ok('offline round: open/close are null, source offline, card shows "--"', off.open === null && off.close === null && off.src === 'offline' && off.dashes >= 2, { open: off.open, src: off.src, dashes: off.dashes });
  ok('offline round falls back to a leverage path sparkline', off.kind === 'mult', off.kind);
  await S(page, () => window.__pd.packSkip());

  // ───────── 3. every stat is drawn on the card ─────────
  const stats = { coin: 'ETH', ts: Date.now(), practice: false, reason: 'cash', src: 'live', open: 3150.25, close: 3188.4, pid: 'A1B2C3', stake: 250, final: 24, payout: 600, net: 350, balAfter: 1350, peak: 31, time: 94, caught: 52, bestStreak: 14, redsHit: 1, trapsDodged: 3, trapsHit: 0, lev3: 2, lev10: 1, lev100: 0, rugs: 2, bulls: 1, lives: 2, maxSpeed: 1.3, liq: 0, dias: 0 };
  const draw = await S(page, (st) => {
    const strs = []; const ft = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (t) { strs.push(String(t)); return ft.apply(this, arguments); };
    const R = window.RektCards, c = R.build(st, 4242, R.buildPath([3150, 3160, 3170, 3188], [0, 10, 18, 24])); R.renderCanvas(c, 1); CanvasRenderingContext2D.prototype.fillText = ft;
    return { strs, title: c.title, id: c.id };
  }, stats);
  const want = ['OPEN', 'CLOSE', '$3,150.25', '$3,188.40', 'FINAL LEVERAGE', '24.0x', 'WAGER', '250 FUEL', 'RETURN', '600 FUEL', 'NET', '+350.0 FUEL', 'PEAK LEV', '31.0x', 'SURVIVED', '1:34', 'GREENS', '52', 'BEST STREAK', '14', 'REDS HIT', 'TRAPS DODGED', 'TRAPS HIT', 'RUGS DODGED', '3x BOOSTS', '10x BOOSTS', '100x BOOSTS', 'BULL RUNS', 'LIVES LEFT', '2 / 3', 'MAX SPEED', '1.3x', 'BALANCE', '1,350', 'RESULT', 'CASHED OUT', 'PILOT A1B2C3', 'ETH', draw.title, draw.id];
  const missing = want.filter(w => !draw.strs.includes(w));
  ok('all stats (open, close, wager, leverage, return, net, + 16 more) are drawn on the card', missing.length === 0, { missing });
  ok('% change drawn with direction arrow and live tag', draw.strs.some(s => /^\u25b2 \+1\.2\d%$/.test(s)) && draw.strs.some(s => /LIVE/.test(s)), draw.strs.filter(s => /%|LIVE/.test(s)));
  ok('date/time stamp and REKT FUEL disclaimer drawn', draw.strs.some(s => /\d{1,2}:\d\d/.test(s)) && draw.strs.some(s => /NO CASH VALUE/.test(s)));

  // ───────── 4. determinism + uniqueness ─────────
  const uni = await S(page, () => {
    const R = window.RektCards; let seedN = 7; const rnd = () => { seedN = (seedN * 1664525 + 1013904223) >>> 0; return seedN / 4294967296; };
    const mkStats = () => ({ coin: ['BTC', 'ETH', 'SOL'][Math.floor(rnd() * 3)], ts: 1.7e12 + Math.floor(rnd() * 1e9), reason: ['cash', 'dead', 'max'][Math.floor(rnd() * 3)] , src: 'live', open: 40000 + rnd() * 9000, close: 40000 + rnd() * 9000, pid: 'ABC123', stake: Math.floor(rnd() * 900) + 10, final: rnd() * rnd() * 30, peak: rnd() * 40, time: rnd() * 120, caught: Math.floor(rnd() * 90), bestStreak: Math.floor(rnd() * 45), redsHit: Math.floor(rnd() * 4), trapsDodged: Math.floor(rnd() * 8), trapsHit: Math.floor(rnd() * 2), lev3: Math.floor(rnd() * 4), lev10: Math.floor(rnd() * 3), lev100: rnd() < 0.05 ? 1 : 0, rugs: Math.floor(rnd() * 4), bulls: Math.floor(rnd() * 3), lives: Math.floor(rnd() * 4), maxSpeed: 1 + rnd() * 0.9, liq: 0, dias: Math.floor(rnd() * 2) });
    const pathOf = (s) => { const a = []; let p = s.open; for (let i = 0; i < 60; i++) { p += (rnd() - 0.5) * 60; a.push(p); } a.push(s.close); return R.buildPath(a, a.map((_, i) => 1 + i / 20)); };
    const same1 = (() => { const s = mkStats(), pth = pathOf(s); const a = R.build(s, 99, pth), b = R.build(s, 99, pth); return { json: JSON.stringify(a) === JSON.stringify(b), ha: hash(R.renderCanvas(a, 1)), hb: hash(R.renderCanvas(b, 1)) }; })();
    function hash(c) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 5381; for (let i = 0; i < d.length; i += 3) h = ((h << 5) + h + d[i]) | 0; return h; }
    const hs = new Set(), ids = new Set(), titles = new Set(), patterns = new Set(), frames = new Set(), rars = {}; let n = 50;
    for (let i = 0; i < n; i++) { const s = mkStats(), c = R.build(s, Math.floor(rnd() * 4294967296), pathOf(s)); hs.add(hash(R.renderCanvas(c, 1))); ids.add(c.id); titles.add(c.title); const inf = R.cardInfo(c); patterns.add(inf.pattern); frames.add(inf.style); rars[c.rarity] = (rars[c.rarity] || 0) + 1; }
    // identical round stats but different salts -> different cards
    const s0 = mkStats(), p0 = pathOf(s0), hs2 = new Set(); for (let i = 0; i < 12; i++) hs2.add(hash(R.renderCanvas(R.build(s0, 1000 + i * 7919, p0), 1)));
    return { same1, uniq: hs.size, ids: ids.size, titles: titles.size, patterns: patterns.size, frames: frames.size, rars, saltDiff: hs2.size };
  });
  ok('same stats + same salt -> identical card JSON and identical pixels', uni.same1.json && uni.same1.ha === uni.same1.hb, uni.same1);
  ok('50 different rounds -> 50 different card images (pixel hash)', uni.uniq === 50, { unique: uni.uniq, ids: uni.ids });
  ok('identical stats with different salts still look different (12/12)', uni.saltDiff === 12, uni.saltDiff);
  ok('card art varies: multiple patterns, frames and titles across rounds', uni.patterns >= 4 && uni.frames >= 3 && uni.titles >= 10, { patterns: uni.patterns, frames: uni.frames, titles: uni.titles, rars: uni.rars });

  // ───────── 5. rarity mapping ─────────
  const rar = await S(page, () => {
    const R = window.RektCards, base = { coin: 'BTC', ts: 1, reason: 'cash', final: 1.5, peak: 2, lev3: 0, lev10: 0, lev100: 0, bulls: 0, bestStreak: 0 };
    const f = (o) => R.rarityOf(R.normStats(Object.assign({}, base, o)));
    return { common: f({}), rare1: f({ final: 3 }), rare2: f({ lev10: 1 }), rare3: f({ bulls: 1 }), epic1: f({ final: 10 }), epic2: f({ lev10: 3 }), leg1: f({ final: 25 }), leg2: f({ peak: 50, final: 4 }), myCap: f({ reason: 'max', final: 100 }), my100: f({ lev100: 1, final: 5 }), rektLow: f({ reason: 'dead', final: 0, peak: 1.1 }), rektHigh: f({ reason: 'dead', final: 0, peak: 60, liq: 1 }) };
  });
  ok('rarity: Common below 3x; Rare 3x / a 10x boost / bull run', rar.common === 'common' && rar.rare1 === 'rare' && rar.rare2 === 'rare' && rar.rare3 === 'rare', rar);
  ok('rarity: Epic 10x or three 10x boosts; Legendary 25x (or 50x peak)', rar.epic1 === 'epic' && rar.epic2 === 'epic' && rar.leg1 === 'legendary' && rar.leg2 === 'legendary', rar);
  ok('rarity: 100x cap hit or a 100x grab is Mythic', rar.myCap === 'mythic' && rar.my100 === 'mythic', rar);
  const held = await S(page, () => {
    const R = window.RektCards, s = R.normStats({ coin: 'BTC', ts: 1, reason: 'cash', hitCap: true, final: 100, peak: 100, stake: 100, payout: 110, net: 10, lev3: 0, lev10: 0, lev100: 0, bulls: 0, bestStreak: 0 });
    return { r: R.rarityOf(s), b: R.badgesOf(s), hit: s.hitCap };
  });
  ok('cashing out after hitting the cap still earns Mythic and the 100X CAP badge', held.r === 'mythic' && held.b.includes('100X CAP') && held.hit, held);

  ok('rarity: a busted round is still a card (REKT is common, a high-peak bust ranks up)', rar.rektLow === 'common' && ['epic', 'legendary'].includes(rar.rektHigh), rar);
  const real = await S(page, () => { const c = window.__pd.G.card; return { badges: c.badges, rekt: c.rekt, title: c.title }; });
  ok('badges and generated title exist on a real round card', real.badges.length >= 1 && real.title.length > 3, real);
  await S(page, () => window.__pd.packSkip());

  // ───────── 6. tear interaction: drag, hold, button, keyboard ─────────
  const tearTest = async (label, act) => {
    await roundWith(page, { rm: 2.0 }); await page.waitForTimeout(450);
    const before = await phase(page); await act(); await page.waitForTimeout(200);
    const mid = await S(page, () => ({ ph: window.__pd.G.pack.phase, p: window.__pd.G.pack.p }));
    await page.waitForTimeout(3300);
    const end = await phase(page);
    ok('tear by ' + label + ': sealed -> pack opens -> card revealed', before === 'sealed' && (mid.ph !== 'sealed' || mid.p > 0) && end === 'card', { before, mid, end });
    await S(page, () => { window.__pd.packSkip(); });
  };
  await tearTest('swipe/drag across the pack', async () => {
    const [x0, y0] = await pos(page, 90, 160), [x1, y1] = await pos(page, 270, 150); await page.mouse.move(x0, y0); await page.mouse.down();
    for (let i = 1; i <= 14; i++) { await page.mouse.move(x0 + (x1 - x0) * i / 14, y0 + (y1 - y0) * i / 14); await page.waitForTimeout(25); } await page.mouse.up();
  });
  await roundWith(page, { rm: 2.0 }); await page.waitForTimeout(400);
  { const [x0, y0] = await pos(page, 90, 150), [x1] = await pos(page, 170, 150); await page.mouse.move(x0, y0); await page.mouse.down(); for (let i = 1; i <= 6; i++) { await page.mouse.move(x0 + (x1 - x0) * i / 6, y0); await page.waitForTimeout(25); } await page.mouse.up();
    const half = await S(page, () => window.__pd.G.pack.p); ok('partial drag leaves a half-torn pack (progress is gradual)', half > 0.15 && half < 0.9, half);
    await page.screenshot({ path: path.join(shots, 'cards-2-midtear-phone.png') }); await S(page, () => window.__pd.packSkip()); }
  await tearTest('tap-and-hold', async () => { const [x, y] = await pos(page, 180, 260); await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(1700); await page.mouse.up(); });
  await tearTest('TEAR OPEN button', async () => { const b = await S(page, () => window.__pd.OL.tear); await click(page, b.x + b.w / 2, b.y + b.h / 2); });
  await tearTest('keyboard (space)', async () => { await page.keyboard.press('Space'); });

  // ───────── 7. repeat players can skip; first time cannot ─────────
  await S(page, () => localStorage.removeItem('rekt_packs_opened_v1'));
  await roundWith(page, { rm: 2.0 });
  ok('first-ever pack: no skip offered', (await S(page, () => window.__pd.G.pack.repeat)) === false);
  await S(page, () => { window.__pd.packSkip(); });
  ok('opening a pack is remembered (packs opened >= 1)', (await S(page, () => window.__pd.packsOpened())) >= 1);
  await roundWith(page, { rm: 2.0 }); await page.waitForTimeout(400);
  ok('repeat player is offered SKIP', (await S(page, () => window.__pd.G.pack.repeat)) === true);
  { const b = await S(page, () => window.__pd.OL.skip); await click(page, b.x + b.w / 2, b.y + b.h / 2); const t0 = Date.now(); while ((await phase(page)) !== 'card' && Date.now() - t0 < 3000) await page.waitForTimeout(100);
    ok('SKIP reaches the revealed card in under ~1.6s', (await phase(page)) === 'card' && Date.now() - t0 < 1700, Date.now() - t0); }

  // ───────── 8. flow buttons after reveal ─────────
  { const b = await S(page, () => window.__pd.OL.next); await page.waitForTimeout(400); await click(page, b.x + b.w / 2, b.y + b.h / 2); await page.waitForTimeout(300);
    ok('NEXT WAGER from the card goes to coin select', (await S(page, () => window.__pd.state)) === 'coin'); }

  // ───────── 9. collection: save/load/sort/cap/protected/export-import ─────────
  const col = await S(page, () => {
    const R = window.RektCards; R.clear(); const mkc = (i, over) => R.build(Object.assign({ coin: 'BTC', ts: 1.7e12 + i * 1000, reason: 'cash', src: 'live', open: 46000, close: 46100, pid: 'ABC123', stake: 100, final: 1.2, payout: 120, net: 20, balAfter: 1020, peak: 1.3, time: 30, caught: 10, bestStreak: 3, redsHit: 0, trapsDodged: 0, trapsHit: 0, lev3: 0, lev10: 0, lev100: 0, rugs: 0, bulls: 0, lives: 3, maxSpeed: 1, liq: 0, dias: 0 }, over || {}), 1000 + i, R.buildPath([46000, 46100], [1, 1.2]));
    const out = {}; R.add(mkc(1, { final: 100, reason: 'max', lev100: 1, ts: 1.6e12 })); R.add(mkc(2, { final: 80, ts: 1.6e12 + 5 })); R.add(mkc(3, { final: 15, ts: 1.6e12 + 9 }));
    out.three = R.load().length; out.sortRarity = R.list('rarity').map(c => c.rarity); out.sortDate = R.list('date').map(c => c.stats.ts);
    for (let i = 10; i < 240; i++) R.add(mkc(i));
    const all = R.load(); out.cap = all.length; out.mythic = all.filter(c => c.rarity === 'mythic').length; out.leg = all.filter(c => c.rarity === 'legendary').length; out.epic = all.filter(c => c.rarity === 'epic').length;
    out.oldestCommonGone = !all.some(c => c.stats.ts === 1.7e12 + 10 * 1000); out.newestKept = all.some(c => c.stats.ts === 1.7e12 + 239 * 1000);
    const json = R.exportJSON(); R.clear(); out.cleared = R.load().length; const imp = R.importJSON(json); out.imported = imp; out.afterImport = R.load().length;
    const j = JSON.parse(json); j.cards[0].stats.final = 99; const tamper = R.importJSON(JSON.stringify({ cards: [j.cards[0]] })); out.tamperAdded = tamper.added; out.tamperBad = tamper.bad;
    out.persisted = JSON.parse(localStorage.getItem('rekt_cards_v1')).length; out.noImages = !/data:image/.test(localStorage.getItem('rekt_cards_v1'));
    R.clear(); return out;
  });
  ok('collection: save + load + sort by rarity (mythic first) and by date (newest first)', col.three === 3 && col.sortRarity.join() === 'mythic,legendary,epic' && col.sortDate[0] > col.sortDate[2], { r: col.sortRarity, d: col.sortDate });
  ok('collection is capped at 200 cards', col.cap === 200, col.cap);
  ok('legendary/mythic/epic-old cards survive the cap while old commons are dropped', col.mythic === 1 && col.leg === 1 && col.oldestCommonGone && col.newestKept, col);
  ok('collection stores seed+stats only (no images) and persists', col.persisted === 200 && col.noImages, { persisted: col.persisted });
  ok('export JSON -> clear -> import restores all cards; a tampered card is rejected', col.cleared === 0 && col.afterImport === 200 && col.tamperAdded === 0 && col.tamperBad >= 1, { cleared: col.cleared, after: col.afterImport, tamper: [col.tamperAdded, col.tamperBad] });

  // ───────── 10. PNG export + share ─────────
  const png = await S(page, async () => {
    const R = window.RektCards; const c = R.build({ coin: 'SOL', ts: Date.now(), reason: 'cash', src: 'live', open: 150, close: 158, pid: 'ZZ99', stake: 100, final: 5.5, payout: 550, net: 450, balAfter: 1450, peak: 6, time: 80, caught: 40, bestStreak: 9, redsHit: 0, trapsDodged: 1, trapsHit: 0, lev3: 1, lev10: 1, lev100: 0, rugs: 0, bulls: 1, lives: 3, maxSpeed: 1.2, liq: 0, dias: 0 }, 31337, R.buildPath([150, 152, 151, 158], [1, 2, 4, 5.5]));
    const blob = await R.toBlob(c); const bm = await createImageBitmap(blob); const hdr = new Uint8Array(await blob.arrayBuffer()).slice(0, 4);
    return { type: blob.type, size: blob.size, w: bm.width, h: bm.height, magic: Array.from(hdr).join(), file: R.fileName(c), text: R.shareText(c) };
  });
  ok('PNG export renders a real 640x960 PNG', png.type === 'image/png' && png.w === 640 && png.h === 960 && png.size > 20000 && png.magic === '137,80,78,71', png);
  ok('share text includes the game URL and "no cash value"', /rekt-rocket/.test(png.text) && /no cash value/i.test(png.text), png.text);
  await roundWith(page, { rm: 3.3, peak: 4 }); await S(page, () => window.__pd.packSkip()); await page.waitForTimeout(500);
  { const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }).catch(() => null), (async () => { const b = await S(page, () => window.__pd.OL.share); await click(page, b.x + b.w / 2, b.y + b.h / 2); })()]);
    ok('SHARE falls back to downloading the PNG when Web Share is unavailable', !!dl && /\.png$/.test(dl.suggestedFilename()), dl && dl.suggestedFilename()); }
  await S(page, () => { window.__shared = null; navigator.canShare = () => true; navigator.share = async (d) => { window.__shared = { n: (d.files || []).length, name: d.files && d.files[0] && d.files[0].name, type: d.files && d.files[0] && d.files[0].type, text: d.text || '' }; }; });
  { const b = await S(page, () => window.__pd.OL.share); await click(page, b.x + b.w / 2, b.y + b.h / 2); await page.waitForTimeout(1500);
    const sh = await S(page, () => window.__shared); ok('SHARE uses Web Share with the PNG file + game URL when available', sh && sh.n === 1 && sh.type === 'image/png' && /rekt-rocket/.test(sh.text), sh); }

  // ───────── 11. practice card + not saved; collection via UI ─────────
  await S(page, () => { window.RektCards.clear(); window.__pd.collRefresh(); });
  await S(page, () => { const pd = window.__pd; pd.enterBet(); pd.setStake(pd.bank.bal); pd.startRound(); pd.G.rm = 0; pd.endRound('liq'); pd.packSkip(); });
  ok('a busted all-in still yields a REKT card, and it is saved', await S(page, () => { const c = window.__pd.G.card; return c.rekt && c.badges.some(b => /REKT|LIQUIDATED/.test(b)) && window.RektCards.load().length === 1; }));
  await page.screenshot({ path: path.join(shots, 'cards-5-rekt-phone.png') });
  await page.keyboard.press('Enter'); await page.waitForTimeout(300); await page.keyboard.press('Enter'); await page.waitForTimeout(300); await page.keyboard.press('l'); await page.waitForTimeout(300); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  const pr = await S(page, () => { const pd = window.__pd; const s = { st: pd.state, practice: pd.G.practice }; pd.G.rm = 4; pd.G.peakM = 4; pd.endRound('cash'); pd.packSkip(); return Object.assign(s, { card: pd.G.card.stats.practice, saved: window.RektCards.load().length }); });
  ok('practice round card is marked PRACTICE and is not saved to the collection', pr.st === 'play' && pr.practice && pr.card && pr.saved === 1, pr);
  await page.screenshot({ path: path.join(shots, 'cards-practice-phone.png') });

  // ───────── 12. SDK flush is queued until the pack is revealed; modal pauses the animation ─────────
  await ctx.close();
  ({ ctx, page } = await mk(browser, { tag: 'cards-sdk', stub: true }));
  await page.goto(url + '?gameId=test-game-id'); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(900);
  await S(page, () => { const n = Date.now(), s = Math.floor(n / 86400000) * 86400000; window.__pd.setClock(s + 12 * 3600 * 1000 - n); });
  await roundWith(page, { stake: 500, rm: 3, peak: 3 }); await page.waitForTimeout(2500);
  const gated = await S(page, () => ({ calls: window.__sdkCalls.filter(c => c[0] === 'addPoints' || c[0] === 'endGame').length, q: window.__pd.PF.flushQueued, ph: window.__pd.G.pack.phase }));
  ok('SDK score submission is withheld while the pack is still sealed', gated.calls === 0 && gated.q === true && gated.ph === 'sealed', gated);
  await S(page, () => { window.__pd.PF.modal = true; }); const t0 = await S(page, () => { window.__pd.G.pack.auto = true; return window.__pd.G.pack.p; }); await page.waitForTimeout(500);
  const frozen = await S(page, () => window.__pd.G.pack.p);
  ok('animation is held while the SDK modal is open (GamePause)', Math.abs(frozen - t0) < 0.01, { t0, frozen });
  await S(page, () => { window.__pd.PF.modal = false; }); await page.waitForTimeout(3600);
  const done = await S(page, () => ({ calls: window.__sdkCalls.filter(c => c[0] === 'addPoints' || c[0] === 'endGame').map(c => c[0]), ph: window.__pd.G.pack.phase, q: window.__pd.PF.flushQueued }));
  ok('after the reveal the score is submitted (addPoints + endGame)', done.ph === 'card' && done.calls.includes('addPoints') && done.calls.includes('endGame') && !done.q, done);
  await ctx.close();

  // ───────── 13. phone screenshots + collection UI ─────────
  ({ ctx, page } = await mk(browser, { tag: 'cards-shots' }));
  await fresh(page, url); await mock(page, 46012.5);
  const feedPath = async (n) => { for (let i = 0; i < n; i++) { await S(page, (i) => window.__pd.feedApplyPrice(46012.5 + Math.sin(i / 2) * 60 + i * 6), i); await page.waitForTimeout(30); } };
  const pk = async (name, o, packFirst) => { await roundWith(page, o); await page.waitForTimeout(500); if (packFirst) await page.screenshot({ path: path.join(shots, packFirst) }); await S(page, () => window.__pd.packSkip()); await page.waitForTimeout(700); await page.screenshot({ path: path.join(shots, name) }); };
  await S(page, () => { const pd = window.__pd; pd.enterBet(); pd.setStake(250); pd.startRound(); });
  await feedPath(24);
  await S(page, () => { const G = window.__pd.G; G.caught = 31; G.bestStreak = 12; G.rugs = 1; G.trapsDodged = 2; G.t = 71; G.rm = 2.4; G.peakM = 2.9; window.__pd.endRound('cash'); });
  await page.waitForTimeout(600); await page.screenshot({ path: path.join(shots, 'cards-1-sealed-phone.png') });
  await S(page, () => window.__pd.packSkip()); await page.waitForTimeout(700); await page.screenshot({ path: path.join(shots, 'cards-3-common-phone.png') });
  await S(page, () => window.__pd.enterCoin()); await mock(page, 46012.5);
  await pk('cards-4-legendary-phone.png', { stake: 400, rm: 38, peak: 44, lg: { 3: 3, 10: 2 }, g: { caught: 88, bestStreak: 41, rugs: 3, bullCount: 2, trapsDodged: 6, maxSpeed: 1.62, dias: 1 }, t: 118, price: 47110 });
  await S(page, () => window.__pd.enterCoin()); await mock(page, 46012.5);
  await pk('cards-4b-mythic-phone.png', { stake: 100, rm: 100, peak: 100, reason: 'max', lg: { 3: 4, 10: 3, 100: 1 }, g: { caught: 140, bestStreak: 62, rugs: 4, bullCount: 4, trapsDodged: 9, maxSpeed: 1.9 }, t: 150, price: 48500 });
  await S(page, () => window.__pd.enterCoin());
  // fill collection with a spread of rarities for the gallery shot
  await S(page, () => { const R = window.RektCards; R.clear(); const base = { coin: 'BTC', ts: Date.now(), reason: 'cash', src: 'live', open: 46000, close: 46300, pid: 'ABC123', stake: 100, final: 1.2, payout: 120, net: 20, balAfter: 1020, peak: 1.3, time: 40, caught: 20, bestStreak: 5, redsHit: 1, trapsDodged: 1, trapsHit: 0, lev3: 0, lev10: 0, lev100: 0, rugs: 1, bulls: 0, lives: 2, maxSpeed: 1.1, liq: 0, dias: 0 };
    const vs = [{ final: 100, reason: 'max', lev100: 1 }, { final: 80 }, { final: 15, coin: 'SOL' }, { final: 30, coin: 'ETH', bulls: 1 }, { final: 0, reason: 'dead', liq: 1, coin: 'SOL' }, { final: 12 }, { final: 3, reason: 'dead', coin: 'ETH' }, { final: 22, coin: 'SOL' }, { final: 15, coin: 'ETH' }, { final: 46, coin: 'BTC', lev10: 3 }, { final: 5 }, { final: 28, coin: 'ETH' }];
    vs.forEach((v, i) => { const s = Object.assign({}, base, v, { ts: Date.now() - i * 3600000, peak: Math.max(v.final, 1) }); const a = []; let p = 46000; for (let k = 0; k < 40; k++) { p += (Math.sin(k * (i + 2) / 5) + (i % 2 ? 0.2 : -0.2)) * 40; a.push(p); } R.add(R.build(s, 5000 + i * 131, R.buildPath(a, a.map((_, k) => 1 + k / 10)))); }); window.__pd.collRefresh(); });
  await page.waitForTimeout(300);
  await page.reload(); await page.waitForTimeout(600);
  ok('collection count survives a reload (12 cards) and title shows COLLECTION (12)', (await S(page, () => window.RektCards.load().length)) === 12 && (await S(page, () => window.__pd.state)) === 'title' && (await S(page, () => window.__pd.COLL.n)) === 12);
  await page.waitForTimeout(300);
  { const b = await S(page, () => window.__pd.TL.coll); await page.screenshot({ path: path.join(shots, 'cards-title-phone.png') }); await click(page, b.x + b.w / 2, b.y + b.h / 2); await page.waitForTimeout(400);
    ok('tapping COLLECTION on the title opens the gallery', (await S(page, () => window.__pd.state)) === 'collection'); }
  await page.waitForTimeout(500); await page.screenshot({ path: path.join(shots, 'cards-6-collection-phone.png') });
  { const lay = await S(page, () => window.__pd.collLayout().map(t => ({ x: t.x + t.w / 2, y: t.y + t.h / 2, r: t.c.rarity }))); ok('gallery lists mythic first when sorted by rarity', lay[0].r === 'mythic', lay.slice(0, 4).map(l => l.r));
    // scroll by dragging
    const [x0, y0] = await pos(page, 180, 500), [x1, y1] = await pos(page, 180, 300); await page.mouse.move(x0, y0); await page.mouse.down(); for (let i = 1; i <= 8; i++) { await page.mouse.move(x0, y0 + (y1 - y0) * i / 8); await page.waitForTimeout(20); } await page.mouse.up();
    ok('gallery scrolls by dragging', (await S(page, () => window.__pd.COLL.scroll)) > 50);
    await S(page, () => { window.__pd.COLL.scroll = 0; });
    await click(page, lay[0].x, lay[0].y); await page.waitForTimeout(400);
    ok('tapping a thumbnail opens the large card view', (await S(page, () => window.__pd.state)) === 'cardview');
    await page.waitForTimeout(300); await page.screenshot({ path: path.join(shots, 'cards-7-cardview-phone.png') });
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(200); ok('arrow keys flip between cards in the large view', (await S(page, () => window.__pd.COLL.sel)) === 1);
    await page.keyboard.press('Escape'); await page.waitForTimeout(150); ok('Escape returns from large view to gallery, then to title', (await S(page, () => window.__pd.state)) === 'collection');
    await page.keyboard.press('Escape'); await page.waitForTimeout(250); ok('back from gallery to title works', (await S(page, () => window.__pd.state)) === 'title'); }
  { const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 6000 }).catch(() => null), S(page, () => { window.__pd.openCollection('title'); window.__pd.exportCollection(); })]);
    ok('EXPORT JSON downloads the collection file', !!dl && /\.json$/.test(dl.suggestedFilename()), dl && dl.suggestedFilename()); }
  await ctx.close();

  // ───────── 14. desktop 1280x800: card shot, layout rules ─────────
  ({ ctx, page } = await mk(browser, { tag: 'cards-desktop', vp: { width: 1280, height: 800 } }));
  await fresh(page, url); await mock(page, 46012.5);
  await roundWith(page, { rm: 12.6, peak: 14, lg: { 3: 2, 10: 1 }, g: { caught: 66, bestStreak: 21, rugs: 2, bullCount: 1, trapsDodged: 4, maxSpeed: 1.2 }, price: 46410 });
  await S(page, () => window.__pd.packSkip()); await page.waitForTimeout(800); await page.screenshot({ path: path.join(shots, 'cards-desktop-1280.png') });
  const lay = await S(page, () => { const c = document.getElementById('c').getBoundingClientRect(); const fixed = [...document.querySelectorAll('*')].filter(e => getComputedStyle(e).position === 'fixed').length; return { w: c.width, h: c.height, fixed, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }; });
  ok('desktop: canvas fits the viewport, no position:fixed, no horizontal scroll', lay.h <= 800 && lay.fixed === 0 && lay.sw <= lay.cw, lay);
  await ctx.close();

  const failed = checks.filter(c => !c.pass);
  fs.writeFileSync(path.join(__dirname, 'cards-results.json'), JSON.stringify({ checks, failed: failed.length, errors }, null, 1));
  console.log('SUMMARY', checks.length - failed.length + '/' + checks.length + ' passed; console errors: ' + errors.length); if (errors.length) console.log(errors);
  await browser.close(); srv.close();
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
