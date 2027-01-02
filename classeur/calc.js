// Calculs purs (aucun accès au réseau ni à la page) : testés par tests/calc.test.mjs
export const day = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const num = v => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/[\s\u202f]/g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const pos = v => { const n = num(v); return n > 0 ? n : null; };
const quote = (v, cur, src) => pos(v) === null ? null : { v: pos(v), cur, src };

// Cote d'après les ventes : la valeur du milieu entre le dernier jour de vente, la moyenne des 7 et celle des 30 derniers.
// Une vente aberrante ou une tendance décrochée ne la déplace pas. S'il manque une des trois, la tendance sert de secours.
// Le prix du 1er vendeur n'y entre pas : il mélange états et langues, et n'est pas un prix payé.
export const salesPrice = s => { const l = [s?.d1, s?.d7, s?.d30]; return l.every(v => pos(v) !== null) ? l.sort((a, b) => a - b)[1] : null; };
const cmQuote = s => { const v = salesPrice(s); return v === null ? quote(s.t, 'EUR', 'Cardmarket') : { ...quote(v, 'EUR', 'Cardmarket'), sales: true }; };

// Forme commune : { normal, foil, stats } — un prix absent reste null, jamais deviné.
export function pokemonPrices(p) {
  const cm = p?.cardmarket, tp = p?.tcgplayer;
  const tcg = (...ks) => { for (const k of ks) { const q = quote(tp?.[k]?.marketPrice, 'USD', 'TCGplayer'); if (q) return q; } return null; };
  const avg = s => ({ t: pos(cm?.['trend' + s]), low: pos(cm?.['low' + s]), d1: pos(cm?.['avg1' + s]), d7: pos(cm?.['avg7' + s]), d30: pos(cm?.['avg30' + s]) });
  const stats = { normal: avg(''), foil: avg('-holo') };
  return {
    cm: pos(cm?.idProduct), stats,
    normal: cmQuote(stats.normal) || tcg('normal', 'holofoil', 'unlimited-holofoil'),
    foil: cmQuote(stats.foil) || tcg('reverse-holofoil', 'reverse'),
  };
}
// Mots qu'un vendeur emploie pour chaque version d'une carte Magic.
const VERS = { borderless: /borderless|sans bord/, showcase: /showcase/, extended: /extended|ext(\.|ended)? ?art/, etched: /etched/, retro: /retro|old (frame|border)/, halo: /halo/, surge: /surge/, textured: /textured/, galaxy: /galaxy/, fullart: /full ?-?art/, prerelease: /prerelease|pre-release|avant.premiere/, promo: /promo ?pack/, oilslick: /oil ?slick/, concept: /concept/ };
export function versionsOf(c) {
  const fx = c.frame_effects || [], p = c.promo_types || [], has = k => fx.includes(k) || p.includes(k);
  return Object.entries({ borderless: c.border_color === 'borderless', showcase: has('showcase'), extended: has('extendedart'), etched: has('etched') || (c.finishes || []).every(f => f === 'etched') && !!c.finishes?.length, retro: c.frame === '1997' && p.includes('boosterfun'), halo: p.includes('halofoil'), surge: p.includes('surgefoil'), textured: p.includes('textured'), galaxy: p.includes('galaxyfoil'), fullart: !!c.full_art, prerelease: p.includes('prerelease'), promo: p.includes('promopack'), oilslick: p.includes('oilslick'), concept: p.includes('concept') }).filter(x => x[1]).map(x => x[0]);
}
export const magicPrices = (p, id, promo, tcg, c) => ({
  ...(c ? { code: c.set, vers: versionsOf(c) } : {}),
  cm: pos(id), tcg: pos(tcg), serial: !!promo?.includes('serialized'),
  normal: quote(p?.eur, 'EUR', 'Cardmarket') || quote(p?.usd, 'USD', 'TCGplayer'),
  foil: quote(p?.eur_foil, 'EUR', 'Cardmarket') || quote(p?.usd_foil, 'USD', 'TCGplayer'),
});
export const onePiecePrices = c => ({ normal: quote(c?.market_price, 'USD', 'TCGplayer'), foil: null });

export const toEur = (q, rate) => !q ? null : q.cur === 'USD' ? q.v * rate : q.v;
// Une carte gradée ne vaut pas le prix de la carte brute : sans prix saisi, sa valeur est inconnue.
// ctx : la base (taux du dollar + décotes d'état), ou juste un taux. La décote ne touche que la cote automatique.
export const wear = (it, ctx) => (ctx?.cfg?.cond?.[it.cond] ?? 100) / 100;
export function unit(it, ctx) {
  if (it.manual != null) return it.manual;
  const v = it.grade ? null : toEur(it.prices?.[it.finish || 'normal'], typeof ctx === 'number' ? ctx : ctx.rate);
  return v === null ? null : v * wear(it, ctx);
}

// Réglages de revente, tous modifiables dans « Gérer ».
export const CFG = { fee: 5, ship: .3, min: 2, bulk: .03, quick: 12, margin: 30, cond: { Mint: 100, 'Near Mint': 100, Excellent: 85, Good: 70, 'Light Played': 60, Played: 50, Poor: 30 } };
export const saleFees = (price, qty, cfg, ship = cfg.ship) => price * qty * cfg.fee / 100 + ship;
export const withDefaults = db => { db.lots ||= []; db.cfg = { ...CFG, ...db.cfg, cond: { ...CFG.cond, ...db.cfg?.cond } }; return db; };

// Lot : à l'unité au-dessus du seuil (décote pour vendre vite, commission, frais par vente), le reste au prix du vrac.
export function lotStats(lot, db) {
  const g = db.cfg, t = { value: 0, count: 0, unpriced: 0, net: 0, singles: 0, bulk: 0, lines: [] };
  for (const it of lot.lines) {
    const u = unit(it, db); t.count += it.qty;
    if (u === null) { t.unpriced += it.qty; t.lines.push({ it, u, net: null, single: false }); continue; }
    const price = u * (1 - g.quick / 100), one = price - saleFees(price, 1, g), vrac = Math.min(g.bulk, u), single = u >= g.min && one > vrac, net = (single ? one : vrac) * it.qty;
    t.value += u * it.qty; t.net += net; t[single ? 'singles' : 'bulk'] += it.qty; t.lines.push({ it, u, net, single });
  }
  t.lines.sort((a, b) => (b.u ?? Infinity) * b.it.qty - (a.u ?? Infinity) * a.it.qty || 0);
  t.max = t.net / (1 + g.margin / 100);
  t.gain = lot.ask == null ? null : t.net - lot.ask;
  t.verdict = lot.ask == null || !t.count ? null : lot.ask <= t.max ? 'buy' : lot.ask <= t.net ? 'deal' : 'pass';
  const v = t.lines.filter(l => l.u !== null).map(l => l.u * l.it.qty).sort((a, b) => b - a); t.top5 = t.value && v.length > 5 ? v.slice(0, 5).reduce((a, b) => a + b, 0) / t.value : null;
  return t;
}
export function addLine(lot, it) {
  const o = it.ref && lot.lines.find(l => l.ref === it.ref && l.finish === it.finish && l.cond === it.cond);
  if (o) { o.qty += it.qty; return o; }
  lot.lines.push(it); return it;
}
// Achat : le prix payé est réparti selon la valeur de chaque carte ; une carte sans cote garde un prix d'achat vide.
export function buyLot(db, id, { paid, folder, date }) {
  const lot = db.lots.find(l => l.id === id); if (!lot?.lines.length || paid == null) return false;
  const s = lotStats(lot, db);
  for (const { it, u } of s.lines) addItem(db.items, { ...it, folder, date, notes: lot.name, hist: u === null ? [] : [[date, Math.round(u * 100) / 100]], paid: s.value ? (u === null ? null : Math.round(paid * u / s.value * 1e4) / 1e4) : Math.round(paid / s.count * 1e4) / 1e4 });
  db.lots = db.lots.filter(l => l.id !== id);
  return true;
}

// Liens de recherche : fiche exacte si l'identifiant Cardmarket est connu, sinon recherche.
export function cardmarketUrl(it) {
  const g = { pokemon: 'Pokemon', magic: 'Magic', onepiece: 'OnePiece' }[it.game]; if (!g) return null;
  if (it.prices?.cm) return `https://www.cardmarket.com/fr/${g}/Products?idProduct=${it.prices.cm}`;
  return `https://www.cardmarket.com/fr/${g}/Products/Search?searchString=${encodeURIComponent(it.game === 'onepiece' ? it.number : it.name)}`;
}
// Nom court : « Elesh Norn // The Argent Etchings » et « (Parallel) » feraient échouer les recherches.
const short = it => it.name.replace(/\s*\/\/.*/, '').replace(/\s*\(.*?\)/g, '');
export const ebaySoldUrl = it => `https://www.ebay.fr/sch/i.html?_nkw=${encodeURIComponent([short(it), it.prices?.serial ? 'serialized' : it.game === 'magic' ? it.set : it.number, it.grade].filter(Boolean).join(' '))}&LH_Complete=1&LH_Sold=1${it.prices?.serial ? '&LH_PrefLoc=2' : ''}`;
export const priceChartingUrl = it => `https://www.pricecharting.com/search-products?type=prices&q=${encodeURIComponent([short(it), it.prices?.serial ? 'serialized' : '', it.game === 'onepiece' ? it.number : it.game === 'magic' ? it.set : '#' + it.number.replace(/^0+(?=\d)/, '')].filter(Boolean).join(' '))}`;

// Journal des ventes Cardmarket, par carte et finition : [prix le plus bas, moy. 30, moy. 7, date, prix, date, prix, date, prix], la plus récente d'abord.
// Un prix de dernier jour ou une moyenne sur 7 qui bouge : il y a eu une vente. Date null = vente antérieure au début du suivi.
export function recordSale(prev, g, day) {
  const low = pos(g.low), p = pos(g.d1), d7 = pos(g.d7), d30 = pos(g.d30);
  if (p === null) return prev ? [low, d30 ?? prev[1], d7 ?? prev[2], ...prev.slice(3)] : low === null ? null : [low, d30, d7];
  const old = prev?.slice(3) || [], same = old.length > 0 && old[1] === p && (d7 === null || d7 === prev[2]);
  return [low, d30, d7, ...(same || old[0] && old[0] === day ? old : [day, p, ...old]).slice(0, 6)];
}
export function readSales(rec) {
  if (!rec) return null; const l = []; for (let i = 3; i < rec.length; i += 2) l.push({ date: rec[i], price: rec[i + 1] });
  return { stats: { low: rec[0], d1: l[0]?.price ?? null, d7: rec[2], d30: rec[1] }, sales: l };
}

export function totals(items, ctx) {
  const t = { value: 0, count: 0, unpriced: 0, cost: 0, gain: 0, gainBase: 0 };
  for (const it of items) {
    const u = unit(it, ctx);
    t.count += it.qty;
    if (it.paid != null) t.cost += it.paid * it.qty;
    if (u === null) { t.unpriced += it.qty; continue; }
    t.value += u * it.qty;
    if (it.paid != null) { t.gain += (u - it.paid) * it.qty; t.gainBase += it.paid * it.qty; }
  }
  return t;
}

const KEY = ['ref', 'game', 'kind', 'name', 'finish', 'cond', 'lang', 'grade', 'folder', 'paid', 'manual', 'date', 'notes'];
export function addItem(items, it) {
  const uniq = o => o.sn || o.cert || o.photos?.length, same = !uniq(it) && items.find(o => !uniq(o) && KEY.every(k => (o[k] ?? '') === (it[k] ?? '')));
  if (same) { same.qty += it.qty; return same; }
  items.push(it);
  return it;
}

export function sell(db, id, qty, price, date, fees = 0) {
  const it = db.items.find(i => i.id === id);
  if (!it || !(qty > 0) || qty > it.qty || price == null) return false;
  db.sales.push({ name: it.name, set: it.set, ref: it.ref || null, qty, price, paid: it.paid, date, fees, ...Object.fromEntries(['sn', 'sof', 'grade', 'cert', 'photos'].filter(k => it[k]?.length || it[k] > 0).map(k => [k, it[k]])) });
  it.qty -= qty;
  if (!it.qty) db.items = db.items.filter(i => i.id !== id);
  return true;
}
export const realised = sales => sales.reduce((s, x) => x.paid == null ? s : s + (x.price - x.paid) * x.qty - (x.fees || 0), 0);

export function addPoint(hist, d, v) {
  const r = Math.round(v * 100) / 100, last = hist[hist.length - 1];
  if (last && last[0] === d) last[1] = r; else hist.push([d, r]);
  return hist.length > 730 ? hist.slice(-730) : hist;
}
export function snapshot(db, d) {
  const s = {};
  for (const f of db.folders) s[f] = Math.round(totals(db.items.filter(i => i.folder === f), db).value * 100) / 100;
  db.snaps[d] = s;
}
export const series = (snaps, folder) => Object.keys(snaps).sort()
  .map(d => [d, folder ? snaps[d][folder] : Object.values(snaps[d]).reduce((a, b) => a + b, 0)])
  .filter(p => p[1] !== undefined);

// « dracaufeu 4/102 » → { text:'dracaufeu', number:'4', total:102 }
export function parseQuery(q) {
  const m = q.trim().match(/^(.*?)\s*#?\b([A-Za-z]{0,4}\d{1,4}[a-z]?)(?:\/([A-Za-z]{0,4}\d+))?$/);
  if (!m || (!m[3] && /[A-Za-z]/.test(m[2][0]) && !/^(TG|GG|SV|SWSH|SM|XY|BW)\d/i.test(m[2]))) return { text: q.trim(), number: null, total: null };
  return { text: m[1].trim(), number: m[2], total: m[3] ? parseInt(m[3].replace(/\D/g, ''), 10) : null };
}
export const sameNumber = (a, b) => String(a).replace(/^0+(?=.)/, '').toLowerCase() === String(b).replace(/^0+(?=.)/, '').toLowerCase();

// Nom exact d'abord, puis « commence par », puis le reste, sans changer l'ordre à l'intérieur de chaque groupe.
const plain = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s*\(.*$/, '').trim();
export function rank(cards, q) {
  const t = plain(parseQuery(q).text), r = c => { const n = plain(c.name); return n === t ? 0 : n.startsWith(t) ? 1 : 2; };
  return t ? [...cards].sort((a, b) => r(a) - r(b)) : cards;
}

const cell = v => {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'number' ? String(v).replace('.', ',') : String(v);
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // pas de formule à l'ouverture dans un tableur
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = rows => '\ufeff' + rows.map(r => r.map(cell).join(';')).join('\r\n');

export const emptyDb = () => ({ v: 1, folders: ['Ma collection'], items: [], wishes: [], sales: [], snaps: {}, rate: 0.94, rateAt: null, lots: [], cfg: { ...CFG, cond: { ...CFG.cond } } });

// Une sauvegarde importée est du contenu extérieur : on ne garde que les champs connus, au bon type.
export function cleanDb(raw) {
  if (!raw || raw.v !== 1 || !Array.isArray(raw.items)) throw new Error('Ce fichier n’est pas une sauvegarde de Classeur.');
  const db = emptyDb(), str = v => typeof v === 'string' ? v.slice(0, 2000) : '', dt = v => /^\d{4}-\d\d-\d\d$/.test(v) ? v : null;
  const https = v => typeof v === 'string' && v.startsWith('https://') ? v : '';
  const q = p => p && num(p.v) !== null ? { v: num(p.v), cur: p.cur === 'USD' ? 'USD' : 'EUR', src: str(p.src), ...(p.sales === true ? { sales: true } : {}) } : null;
  const st = s => s ? { t: num(s.t), low: num(s.low), d1: num(s.d1), d7: num(s.d7), d30: num(s.d30) } : undefined;
  const fold = (Array.isArray(raw.folders) ? raw.folders : []).map(str).filter(Boolean);
  if (fold.length) db.folders = [...new Set(fold)];
  const own = i => ({ sn: pos(num(i.sn)), sof: pos(num(i.sof)), cert: str(i.cert).slice(0, 40), photos: (Array.isArray(i.photos) ? i.photos : []).filter(p => typeof p === 'string' && /^[\w-]{1,40}$/.test(p)).slice(0, PHOTOS) });
  const item = i => ({
    ...own(i),
    id: str(i.id) || crypto.randomUUID(), game: ['pokemon', 'magic', 'onepiece'].includes(i.game) ? i.game : 'autre',
    ref: str(i.ref) || null, api: str(i.api), lang: str(i.lang), kind: i.kind === 'sealed' ? 'sealed' : 'card',
    name: str(i.name), set: str(i.set), number: str(i.number), rarity: str(i.rarity), img: https(i.img), big: https(i.big),
    folder: db.folders.includes(i.folder) ? i.folder : db.folders[0], qty: Math.max(1, Math.floor(num(i.qty) || 1)),
    cond: str(i.cond), finish: i.finish === 'foil' ? 'foil' : 'normal', grade: str(i.grade), paid: num(i.paid), manual: num(i.manual),
    target: num(i.target), date: dt(i.date), notes: str(i.notes), at: num(i.at),
    prices: i.prices ? { cm: num(i.prices.cm), tcg: num(i.prices.tcg), code: str(i.prices.code), vers: Array.isArray(i.prices.vers) ? i.prices.vers.filter(v => VERS[v]) : undefined, serial: i.prices.serial === true, normal: q(i.prices.normal), foil: q(i.prices.foil), stats: i.prices.stats ? { normal: st(i.prices.stats.normal), foil: st(i.prices.stats.foil) } : undefined } : null,
    hist: (Array.isArray(i.hist) ? i.hist : []).filter(h => dt(h?.[0]) && num(h[1]) !== null).map(h => [h[0], num(h[1])]),
  });
  db.items = raw.items.map(item);
  db.wishes = (Array.isArray(raw.wishes) ? raw.wishes : []).map(item);
  db.sales = (Array.isArray(raw.sales) ? raw.sales : []).map(s => ({ name: str(s.name), set: str(s.set), qty: num(s.qty) || 1, price: num(s.price) || 0, paid: num(s.paid), date: dt(s.date), ref: str(s.ref) || null, fees: num(s.fees) || 0, grade: str(s.grade), ...own(s) }));
  db.lots = (Array.isArray(raw.lots) ? raw.lots : []).map(l => ({ id: str(l.id) || crypto.randomUUID(), name: str(l.name) || 'Lot', date: dt(l.date), ask: num(l.ask), cond: str(l.cond) || 'Excellent', lines: (Array.isArray(l.lines) ? l.lines : []).map(item) }));
  for (const k of Object.keys(CFG)) if (k !== 'cond' && num(raw.cfg?.[k]) !== null) db.cfg[k] = num(raw.cfg[k]);
  for (const k of Object.keys(CFG.cond)) if (num(raw.cfg?.cond?.[k]) !== null) db.cfg.cond[k] = num(raw.cfg.cond[k]);
  for (const [d, s] of Object.entries(raw.snaps || {})) if (dt(d) && s) db.snaps[d] = Object.fromEntries(Object.entries(s).filter(e => num(e[1]) !== null).map(e => [e[0], num(e[1])]));
  db.rate = num(raw.rate) || db.rate; db.rateAt = dt(raw.rateAt);
  return db;
}

/* ---------- Scan : numéro lu + illustration ---------- */
const digits = s => s.replace(/[OQD]/g, '0').replace(/[IL|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/G/g, '6');
const squash = s => digits(String(s).toUpperCase().replace(/[^A-Z0-9]/g, ''));
const words = t => String(t).toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
// Le texte lu (bruité) contient-il le numéro de cette carte ?
export function numberFits(game, text, c) {
  if (!text || !c.num) return false;
  if (game === 'magic') return words(text).some(w => { const m = digits(w).match(/^\D?0*(\d{1,4})$/); return m && m[1] === String(c.num).replace(/\D/g, ''); });
  const lines = String(text).split(/\n/).map(squash);
  if (game === 'onepiece') return lines.some(l => l.includes(squash(c.num)));
  const n = squash(c.num), bare = n.replace(/^0+(?=.)/, ''), letters = /^[A-Z]/i.test(c.num);
  if (letters) return n.length >= 4 && lines.some(l => l.includes(n));
  const t = String(c.tot || ''); if (!Number(t)) return false;
  return lines.some(l => [bare + t, bare + t.padStart(3, '0')].some(k => { const p = l.indexOf(k); return p >= 0 && !/[1-9]/.test(l[p - 1] || ''); }));
}
// Sans image ressemblante, il faut un numéro lu proprement pour interroger la source.
export function readNumber(game, text) {
  const t = String(text || '').toUpperCase();
  if (game === 'onepiece') {
    const m = t.match(/([O0]P|[S5]T|E[B8]|PR[B8])\s?([0-9OQDILSBZ]{2})\s?[-–—]\s?([0-9OQDILSBZ]{3})/);
    if (m) return m[1].replace('0P', 'OP').replace('5T', 'ST').replace('8', 'B') + digits(m[2]) + '-' + digits(m[3]);
    const p = t.match(/(?:^|[^A-Z0-9])P\s?[-–—]\s?(\d{3})(?!\d)/);
    return p ? 'P-' + p[1] : null;
  }
  if (game === 'pokemon') { const m = t.match(/(?:^|[^\d/])(\d{1,3})\s?\/\s?(\d{2,3})(?!\d)/); return m && +m[1] > 0 && +m[2] >= 9 ? `${+m[1]}/${m[2]}` : null; }
  return null;
}

export const NEAR = 76; // au-delà, la ressemblance n'est plus distinguable du hasard
// cands : [{ ref, num, tot, d }], du plus au moins ressemblant. Le numéro départage ; il n'impose jamais une image qui ne colle pas.
export function fuse(game, cands, text) {
  const near = cands.filter(c => c.d <= NEAR), fits = near.filter(c => c.d <= near[0].d + 30 && numberFits(game, text, c));
  if (fits.length) { // même numéro : l'illustration choisit, par exemple entre normale et parallèle
    const next = fits[1];
    return { list: [...fits, ...near.filter(c => !fits.includes(c) && c.d <= near[0].d + 18)].slice(0, 12), sure: !next || next.d - fits[0].d >= 8, byNumber: true };
  }
  if (!near.length) { const weak = cands.filter(c => c.d <= 92 && numberFits(game, text, c)); return { list: weak.slice(0, 12), sure: false, byNumber: weak.length > 0 }; }
  const list = near.filter(c => c.d <= near[0].d + 18).slice(0, 12);
  return { list, sure: list.length === 1 && near[0].d <= 60, byNumber: false };
}

// Raretés, de la plus courante à la plus rare. Pokémon : noms anglais de TCGdex, les seuls stables d'une langue à l'autre.
const RARITY = {
  pokemon: ['None', 'Common', 'Uncommon', 'Promo', 'Rare', 'Rare Holo', 'Holo Rare', 'Classic Collection', 'Radiant Rare', 'Amazing Rare', 'ACE SPEC Rare', 'Rare Holo LV.X', 'Rare PRIME', 'LEGEND', 'Holo Rare V', 'Double rare', 'Holo Rare VMAX', 'Holo Rare VSTAR', 'Pikachu Rare', 'Shiny rare', 'Shiny rare V', 'Shiny rare VMAX', 'Ultra Rare', 'Full Art Trainer', 'Shiny Ultra Rare', 'Illustration rare', 'Futuristic Rare', 'RGB Rare', 'Mega Attack Rare', 'Special illustration rare', 'Black White Rare', 'Hyper rare', 'Secret Rare', 'Mega Hyper Rare'],
  magic: ['common', 'uncommon', 'rare', 'mythic', 'special', 'bonus'],
  onepiece: ['PR', 'C', 'UC', 'R', 'L', 'SR', 'SEC', 'TR'],
};
const RARITY_FR = { common: 'Commune', uncommon: 'Peu commune', rare: 'Rare', mythic: 'Mythique', special: 'Spéciale', bonus: 'Bonus', PR: 'Promo', C: 'Commune', UC: 'Peu commune', R: 'Rare', L: 'Leader', SR: 'Super rare', SEC: 'Secrète', TR: 'Treasure rare' };
export const rarityRank = c => (RARITY[c.game] || []).indexOf(c.rarityEn || c.rarity);
export const rarityName = c => c.game !== 'pokemon' && RARITY_FR[c.rarity] || c.rarity || '';
export function rarities(cards) {
  const m = new Map();
  for (const c of cards) { const n = rarityName(c); if (n) m.set(n, { n: (m.get(n)?.n || 0) + 1, rank: Math.max(m.get(n)?.rank ?? -1, rarityRank(c)) }); }
  return [...m].map(([name, x]) => ({ name, ...x })).sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name, 'fr'));
}
// fin : '' (peu importe, la moins chère des deux), 'normal' ou 'foil'.
export function setPrice(c, rate, fin = '') {
  if (fin) return toEur(c.prices?.[fin], rate);
  const l = [c.prices?.normal, c.prices?.foil].map(q => toEur(q, rate)).filter(v => v !== null); return l.length ? Math.min(...l) : null;
}
// La carte existe-t-elle dans cette finition ? fins est donné par la source ; inconnu = oui.
export const inFinish = (c, fin) => !fin || !c.fins || c.fins.includes(fin);
// Cartes d'une extension filtrées puis triées, avec leur place d'origine. own : '' | 'yes' | 'no'. Sans cote : toujours à la fin.
export function arrange(cards, { sort = 'num', rarity = '', own = '', has = () => false, rate, only, fin }) {
  const l = cards.map((c, k) => ({ c, k, p: setPrice(c, rate, fin), r: rarityRank(c) })).filter(({ c }) => (!only || only.has(c)) && (!rarity || rarityName(c) === rarity) && (!own || has(c) === (own === 'yes')));
  const price = s => (a, b) => a.p === null || b.p === null ? (a.p === null) - (b.p === null) : s * (a.p - b.p);
  const by = { rare: (a, b) => b.r - a.r, common: (a, b) => a.r - b.r, high: price(-1), low: price(1) }[sort];
  return by ? l.sort((a, b) => by(a, b) || a.k - b.k) : l;
}

// Set de base. Pokémon : sans les secrètes (official = nombre imprimé, 4/102). Magic et One Piece : une seule version
// de chaque carte, celle que tu possèdes sinon la plus simple (plus petit numéro, ou nom sans « (Parallel) »).
export function mainCards(cards, official, has = () => false) {
  const g = cards[0]?.game;
  if (g === 'pokemon') { const l = official ? cards.filter(c => /^\d+$/.test(c.number) && +c.number <= official) : []; return l.length ? l : cards; }
  const m = new Map(), rank = c => g === 'magic' ? (/^\d+$/.test(c.number) ? +c.number : 1e6) : c.name.length;
  for (const c of cards) { const k = g === 'magic' ? c.name : c.number, o = m.get(k); if (!o || has(c) - has(o) > 0 || has(c) === has(o) && rank(c) < rank(o)) m.set(k, c); }
  const keep = new Set(m.values()); return cards.filter(c => keep.has(c));
}
// Où en est une extension : cost = prix des cartes manquantes cotées, unpriced = manquantes sans cote, todo = prix pas encore demandés.
export function completion(cards, has, rate, fin) {
  const t = { n: 0, tot: cards.length, miss: [], cost: 0, unpriced: 0, todo: 0 };
  for (const c of cards) { if (has(c)) { t.n++; continue; } const p = setPrice(c, rate, fin); t.miss.push(c); if (!c.prices) t.todo++; else if (p === null) t.unpriced++; else t.cost += p; }
  return t;
}

/* ---------- Cartes numérotées ---------- */
export const PHOTOS = 6;
// « 263/500 », « n° 263 sur 500 » ou « 263 » : { sn, sof }. Vide : null. Illisible ou impossible : undefined.
export function parseSerial(t) {
  if (!String(t ?? '').trim()) return { sn: null, sof: null };
  const m = /^\s*(?:n°|nº|#)?\s*(\d{1,6})(?:\s*(?:\/|sur)\s*(\d{1,6}))?\s*$/i.exec(t), sn = m && +m[1], sof = m?.[2] ? +m[2] : null;
  return !sn || sof !== null && sof < sn ? undefined : { sn, sof };
}
export const serialText = i => i.sn ? i.sof ? `${i.sn}/${i.sof}` : `n° ${i.sn}` : '';
// Numéros que les collectionneurs recherchent plus que les autres.
export function serialNote(sn, sof) {
  const s = String(sn);
  if (sn === 1) return sof === 1 ? 'Exemplaire unique' : 'Premier exemplaire'; if (sn === sof) return 'Dernier exemplaire'; if (sn <= 10) return 'Parmi les 10 premiers';
  if (s.length > 1 && new Set(s).size === 1) return 'Chiffres identiques'; if (s.length > 2 && s === [...s].reverse().join('')) return 'Se lit dans les deux sens';
  return '';
}
// Page officielle de vérification du certificat, pour les sociétés qui acceptent le numéro dans l'adresse.
export function certUrl(grade, cert) {
  const n = String(cert || '').replace(/\s/g, ''), g = String(grade || '').toUpperCase(); if (!/^\d{5,14}$/.test(n)) return null;
  return /\bPSA\b/.test(g) ? `https://www.psacard.com/cert/${n}` : /\bCGC\b/.test(g) ? `https://www.cgccards.com/certlookup/${n}/` : null;
}

/* ---------- Serveur personnel ---------- */
// Ajoute aux prix Magic ce que Scryfall ne donne pas : ventes et 1er vendeur, lus dans le journal Cardmarket.
export function withSales(p, recs) {
  if (!p || !recs) return p;
  const o = { ...p, stats: {} };
  ['normal', 'foil'].forEach((f, k) => {
    const s = readSales(recs[k])?.stats; if (!s) return;
    const v = salesPrice(s), q = p[f]; o.stats[f] = { t: q && q.cur === 'EUR' && !q.sales ? q.v : null, ...s };
    if (v !== null) o[f] = { v, cur: 'EUR', src: 'Cardmarket', sales: true };
  });
  return o;
}
// « 82.165.1.2 » ou « mondomaine.fr » → adresse HTTPS du serveur. null si illisible.
export function serverUrl(t) {
  const h = String(t || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''), ip = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ip) return ip.slice(1).every(n => +n < 256) ? `https://${ip.slice(1).map(Number).join('-')}.sslip.io` : null;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(h) ? 'https://' + h : null;
}
export const canon = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(n => [n, x[n]])) : x) ?? '';
const eq = (a, b) => canon(a ?? null) === canon(b ?? null);
const three = (b, l, r) => eq(l, b) ? r : l; // les deux ont changé : cet appareil l'emporte
const LIVE = ['prices', 'at', 'hist']; // bougent tout seuls : ne comptent pas comme une modification de la carte
const core = i => Object.fromEntries(Object.entries(i).filter(([k]) => !LIVE.includes(k)));
function mergeItem(b, l, r) {
  const o = {}; for (const k of new Set([...Object.keys(r), ...Object.keys(l)])) if (!LIVE.includes(k)) o[k] = k === 'lines' ? mergeList(b?.lines, l.lines, r.lines) : three(b?.[k], l[k], r[k]);
  if (!('prices' in l) && !('prices' in r)) return o;
  const [old, neu] = (l.at || 0) >= (r.at || 0) ? [r, l] : [l, r];
  const reset = !l.hist?.length || !r.hist?.length; // historique vidé par un changement d'état ou de finition
  o.prices = neu.prices ?? null; o.at = neu.at ?? null; o.hist = reset ? three(b?.hist, l.hist, r.hist) || [] : Object.entries({ ...Object.fromEntries(old.hist), ...Object.fromEntries(neu.hist) }).sort((x, y) => x[0] < y[0] ? -1 : 1);
  return o;
}
function mergeList(b = [], l = [], r = []) {
  const m = a => new Map(a.map(i => [i.id, i])), B = m(b), L = m(l), R = m(r), out = [];
  // Supprimée d'un côté : elle disparaît, sauf si l'autre côté l'a modifiée entre-temps.
  const alone = i => !B.has(i.id) || !eq(core(i), core(B.get(i.id)));
  for (const i of l) { if (R.has(i.id)) out.push(mergeItem(B.get(i.id), i, R.get(i.id))); else if (alone(i)) out.push(i); }
  for (const i of r) if (!L.has(i.id) && alone(i)) out.push(i);
  return out;
}
// Réunit cet appareil (l) et le serveur (r), à partir de leur dernier état commun (b).
export function merge3(b, l, r) {
  b ||= { folders: [], items: [], wishes: [], sales: [], lots: [], snaps: {}, cfg: {} };
  const o = { ...l }; for (const k of ['items', 'wishes', 'lots']) o[k] = mergeList(b[k], l[k], r[k]);
  o.folders = [...new Set([...l.folders, ...r.folders])].filter(f => l.folders.includes(f) && r.folders.includes(f) || !b.folders.includes(f) || o.items.some(i => i.folder === f));
  if (!o.folders.length) o.folders = l.folders;
  for (const i of o.items) if (!o.folders.includes(i.folder)) i.folder = o.folders[0];
  // Les ventes n'ont pas d'identifiant : on compte les lignes identiques.
  const count = a => { const m = new Map(); for (const s of a) { const k = canon(s); m.set(k, (m.get(k) || 0) + 1); } return m; }, sb = count(b.sales), sl = count(l.sales), sr = count(r.sales), seen = new Set();
  o.sales = [...l.sales, ...r.sales].flatMap(s => { const k = canon(s); if (seen.has(k)) return []; seen.add(k); const n = b.sales.length ? (sl.get(k) || 0) + (sr.get(k) || 0) - (sb.get(k) || 0) : Math.max(sl.get(k) || 0, sr.get(k) || 0); return Array(Math.max(0, n)).fill(s); }).sort((x, y) => (x.date || '') < (y.date || '') ? -1 : (x.date || '') > (y.date || '') ? 1 : 0);
  o.snaps = {}; for (const d of new Set([...Object.keys(l.snaps), ...Object.keys(r.snaps)])) o.snaps[d] = l.snaps[d] && r.snaps[d] ? three(b.snaps[d], l.snaps[d], r.snaps[d]) : l.snaps[d] || r.snaps[d];
  o.cfg = { ...l.cfg, cond: { ...l.cfg.cond } }; const d = b.cfg?.cond ? b.cfg : CFG;
  for (const k of Object.keys(CFG)) if (k !== 'cond') o.cfg[k] = three(d[k], l.cfg[k], r.cfg[k]);
  for (const k of Object.keys(CFG.cond)) o.cfg.cond[k] = three(d.cond[k], l.cfg.cond[k], r.cfg.cond[k]);
  if ((r.rateAt || '') > (l.rateAt || '')) { o.rate = r.rate; o.rateAt = r.rateAt; }
  return o;
}

/* ---------- Ventes eBay et TCGplayer ---------- */
// Recherche proposée : courte, car eBay veut tous les mots dans le titre. Modifiable avant l'envoi.
export function webQuery(it, src) {
  const s = it.prices?.serial, id = it.prices?.tcg;
  if (src === 'tcg') return it.game === 'magic' && id ? { src, id } : it.game === 'onepiece' ? { src, q: `${it.name} ${it.number}` } : null;
  // Alt choisit une carte dans son catalogue : il lui faut l'édition. La gradation part à côté.
  if (src === 'alt') return { src, q: [short(it).replace(/-/g, ' '), it.game === 'magic' ? it.set : it.number, s ? 'serialized' : ''].filter(Boolean).join(' '), grade: it.grade || '', cond: it.grade || s ? '' : 'raw' };
  // Enchères : titres en anglais, souvent sans le mot « serialized ». webRows fait le tri.
  if (src !== 'ebay') return { src, q: [short(it).replace(/-/g, ' '), it.game === 'pokemon' ? it.number.replace(/^0+(?=\d)/, '') : it.game === 'onepiece' ? it.number : '', it.grade].filter(Boolean).join(' ') };
  const q = [short(it).replace(/-/g, ' '), s ? 'serialized' : it.game === 'magic' ? it.set : it.number, !s && it.finish === 'foil' ? it.game === 'pokemon' ? 'reverse' : 'foil' : '', it.grade].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  return { src: 'ebay', q, site: it.game === 'pokemon' && (it.api || it.lang) === 'fr' ? 'fr' : 'com', cond: it.grade ? 'graded' : s || it.kind === 'sealed' || !it.ref ? '' : 'raw' };
}
// TCGplayer mélange les finitions : on garde celle de la fiche. Les maisons d'enchères cherchent large : on exige
// tous les mots demandés dans le titre, et pour une numérotée la trace d'un numéro (« serial », « 478/500 »).
const bare = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function webRows(r, it, src, q = '') {
  const l = r?.rows || []; if (src === 'tcg') return it.game === 'magic' ? l.filter(x => /foil|etched/i.test(x.variant) === (it.finish === 'foil')) : l;
  if (src === 'ebay' || src === 'alt') return l;
  const need = bare(q).split(/[^a-z0-9]+/).filter(Boolean);
  return l.filter(x => { const w = new Set(bare(x.title).split(/[^a-z0-9]+/)); return need.every(k => w.has(k)) && (!it.prices?.serial || /serial|\b\d{1,4}\s*\/\s*\d{2,4}\b/i.test(x.title)); });
}
// Une vente est-elle bien celle de cette carte ? Rend '' si le titre le confirme, sinon la raison du doute.
const toks = t => bare(t).split(/[^a-z0-9]+/).filter(Boolean);
export function doubt(title, it) {
  const t = bare(title), w = toks(title), set = new Set(w), p = it.prices || {}, num = bare(it.number).replace(/^0+(?=\d)/, ''), magic = it.game === 'magic';
  if (/\bprox(y|ies)\b|\bcustom\b|\breplica\b|\bfake\b/.test(t)) return 'copie ou proxy';
  if (/\blots?\b|\bplayset\b|\bbundle\b|(^|\s)([2-9]|1\d)x\b|\bx([2-9]|1\d)\b/.test(t)) return 'plusieurs cartes';
  if (!toks(short(it).split(',')[0]).every(k => set.has(k))) return 'nom différent';
  const g = /\b(psa|bgs|cgc|sgc|beckett|pca)\b[^0-9]{0,16}(10|[1-9](?:\.5)?)(?![\d/])/.exec(t), mine = /([a-z]+)[^0-9]*(\d+(?:\.5)?)/.exec(bare(it.grade));
  if (g && !mine) return `gradée ${g[1].toUpperCase()} ${g[2]}`;
  if (mine && (!g || g[1].replace('beckett', 'bgs') !== mine[1].replace('beckett', 'bgs') || g[2] !== mine[2])) return g ? `gradée ${g[1].toUpperCase()} ${g[2]}` : 'note non précisée';
  const lang = it.lang || it.api; if (/\b(japanese|japonaise?|jpn|jap|jp)\b/.test(t) && lang !== 'ja') return 'japonaise'; if (/\b(chinese|chinoise?|korean|coreenne?)\b/.test(t)) return 'autre langue';
  const serial = /serial|numerote/.test(t) && !/\b(non?|not|un)[ -]?serial/.test(t);
  if (p.serial) return serial || /\b\d{1,4}\s*\/\s*\d{2,4}\b/.test(t) ? '' : 'numérotation non précisée';
  if (serial) return 'numérotée';
  // « #338 », « 199/165 » ou un nombre d'au moins 3 chiffres. « 12 » tout seul ne prouve rien.
  const esc = num.replace(/[^a-z0-9]+/g, '[^a-z0-9]?'), sure = !!num && (new RegExp(`(#\\s?|n[o°] ?)0*${esc}(?![a-z0-9])|(^|[^a-z0-9/])0*${esc}\\s?/\\s?[a-z]*\\d`).test(t) || num.length > 2 && new RegExp(`(^|[^a-z0-9/$])0*${esc}(?![a-z0-9])`).test(t));
  const fin = magic ? /(?<!non[ -]?)foil/.test(t.replace(/\bnf\b/g, 'nonfoil')) : /reverse/.test(t);
  if (it.game !== 'onepiece' && !(magic && p.normal === null && p.foil)) {
    if (it.finish === 'foil' && !fin) return magic ? 'foil non précisé' : 'reverse non précisée'; if (it.finish !== 'foil' && fin) return magic ? 'foil' : 'reverse';
  }
  if (!magic) {
    if (!sure) return 'numéro non précisé';
    const alt = x => /parallel|alt(ernate|ernative)?[ .-]?art|manga|\bsp\b|\baa\b/.test(bare(x)); if (it.game === 'onepiece' && alt(title) !== alt(it.name)) return alt(title) ? 'version alternative' : 'version non précisée';
    if (it.game === 'pokemon' && /1st ed|1ere ed|first ed|edition 1\b/.test(t)) return '1re édition';
    return '';
  }
  const named = Object.keys(VERS).filter(k => VERS[k].test(t)), v = p.vers, extra = named.filter(k => !v?.includes(k));
  if (sure) return '';
  // L'édition : son nom entier, ou son code écrit en majuscules (« ONE » et « WAR » sont aussi des mots).
  const ed = toks(it.set), full = ed.length && ` ${w.join(' ')} `.includes(` ${ed.join(' ')} `), code = p.code && title !== title.toUpperCase() && new RegExp(`(^|[^A-Za-z0-9])${p.code.toUpperCase().replace(/[^A-Z0-9]/g, '')}(?![A-Za-z0-9])`).test(title);
  if (!full && !code) return 'édition non confirmée';
  if (!v) return 'version à vérifier'; if (extra.length) return extra[0] === 'fullart' ? 'full art' : extra[0];
  return v.length && !named.length ? 'version non précisée' : '';
}
export function sortSales(rows, it, src) {
  if (src === 'tcg' || src === 'alt') return { sure: rows, maybe: [] };
  const sure = [], maybe = []; for (const r of rows) { const why = doubt(r.title, it); why ? maybe.push({ ...r, why }) : sure.push(r); } return { sure, maybe };
}
export const mergeSales = (a, b) => { const seen = new Set(), k = r => r.id ? `${r.id} ${r.date}` : JSON.stringify([r.date, r.price, r.title]); return [...a, ...b].filter(r => !seen.has(k(r)) && seen.add(k(r))).sort((x, y) => y.date.localeCompare(x.date)); };
export const median = l => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return !s.length ? null : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
