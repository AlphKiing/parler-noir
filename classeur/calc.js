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

// Forme commune : { normal, foil, stats } — un prix absent reste null, jamais deviné.
export function pokemonPrices(p) {
  const cm = p?.cardmarket, tp = p?.tcgplayer;
  const tcg = (...ks) => { for (const k of ks) { const q = quote(tp?.[k]?.marketPrice, 'USD', 'TCGplayer'); if (q) return q; } return null; };
  const avg = s => ({ low: pos(cm?.['low' + s]), d1: pos(cm?.['avg1' + s]), d7: pos(cm?.['avg7' + s]), d30: pos(cm?.['avg30' + s]) });
  return {
    normal: quote(cm?.trend, 'EUR', 'Cardmarket') || tcg('normal', 'holofoil', 'unlimited-holofoil'),
    foil: quote(cm?.['trend-holo'], 'EUR', 'Cardmarket') || tcg('reverse-holofoil', 'reverse'),
    stats: { normal: avg(''), foil: avg('-holo') },
  };
}
export const magicPrices = p => ({
  normal: quote(p?.eur, 'EUR', 'Cardmarket') || quote(p?.usd, 'USD', 'TCGplayer'),
  foil: quote(p?.eur_foil, 'EUR', 'Cardmarket') || quote(p?.usd_foil, 'USD', 'TCGplayer'),
});
export const onePiecePrices = c => ({ normal: quote(c?.market_price, 'USD', 'TCGplayer'), foil: null });

export const toEur = (q, rate) => !q ? null : q.cur === 'USD' ? q.v * rate : q.v;
// Une carte gradée ne vaut pas le prix de la carte brute : sans prix saisi, sa valeur est inconnue.
export const unit = (it, rate) => it.manual ?? (it.grade ? null : toEur(it.prices?.[it.finish || 'normal'], rate));

export function totals(items, rate) {
  const t = { value: 0, count: 0, unpriced: 0, cost: 0, gain: 0, gainBase: 0 };
  for (const it of items) {
    const u = unit(it, rate);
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
  const same = items.find(o => KEY.every(k => (o[k] ?? '') === (it[k] ?? '')));
  if (same) { same.qty += it.qty; return same; }
  items.push(it);
  return it;
}

export function sell(db, id, qty, price, date) {
  const it = db.items.find(i => i.id === id);
  if (!it || !(qty > 0) || qty > it.qty || price == null) return false;
  db.sales.push({ name: it.name, set: it.set, qty, price, paid: it.paid, date });
  it.qty -= qty;
  if (!it.qty) db.items = db.items.filter(i => i.id !== id);
  return true;
}
export const realised = sales => sales.reduce((s, x) => x.paid == null ? s : s + (x.price - x.paid) * x.qty, 0);

export function addPoint(hist, d, v) {
  const r = Math.round(v * 100) / 100, last = hist[hist.length - 1];
  if (last && last[0] === d) last[1] = r; else hist.push([d, r]);
  return hist.length > 730 ? hist.slice(-730) : hist;
}
export function snapshot(db, d) {
  const s = {};
  for (const f of db.folders) s[f] = Math.round(totals(db.items.filter(i => i.folder === f), db.rate).value * 100) / 100;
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

export const emptyDb = () => ({ v: 1, folders: ['Ma collection'], items: [], wishes: [], sales: [], snaps: {}, rate: 0.94, rateAt: null });

// Une sauvegarde importée est du contenu extérieur : on ne garde que les champs connus, au bon type.
export function cleanDb(raw) {
  if (!raw || raw.v !== 1 || !Array.isArray(raw.items)) throw new Error('Ce fichier n’est pas une sauvegarde de Classeur.');
  const db = emptyDb(), str = v => typeof v === 'string' ? v.slice(0, 2000) : '', dt = v => /^\d{4}-\d\d-\d\d$/.test(v) ? v : null;
  const https = v => typeof v === 'string' && v.startsWith('https://') ? v : '';
  const q = p => p && num(p.v) !== null ? { v: num(p.v), cur: p.cur === 'USD' ? 'USD' : 'EUR', src: str(p.src) } : null;
  const st = s => s ? { low: num(s.low), d1: num(s.d1), d7: num(s.d7), d30: num(s.d30) } : undefined;
  const fold = (Array.isArray(raw.folders) ? raw.folders : []).map(str).filter(Boolean);
  if (fold.length) db.folders = [...new Set(fold)];
  const item = i => ({
    id: str(i.id) || crypto.randomUUID(), game: ['pokemon', 'magic', 'onepiece'].includes(i.game) ? i.game : 'autre',
    ref: str(i.ref) || null, api: str(i.api), lang: str(i.lang), kind: i.kind === 'sealed' ? 'sealed' : 'card',
    name: str(i.name), set: str(i.set), number: str(i.number), rarity: str(i.rarity), img: https(i.img), big: https(i.big),
    folder: db.folders.includes(i.folder) ? i.folder : db.folders[0], qty: Math.max(1, Math.floor(num(i.qty) || 1)),
    cond: str(i.cond), finish: i.finish === 'foil' ? 'foil' : 'normal', grade: str(i.grade), paid: num(i.paid), manual: num(i.manual),
    target: num(i.target), date: dt(i.date), notes: str(i.notes), at: num(i.at),
    prices: i.prices ? { normal: q(i.prices.normal), foil: q(i.prices.foil), stats: i.prices.stats ? { normal: st(i.prices.stats.normal), foil: st(i.prices.stats.foil) } : undefined } : null,
    hist: (Array.isArray(i.hist) ? i.hist : []).filter(h => dt(h?.[0]) && num(h[1]) !== null).map(h => [h[0], num(h[1])]),
  });
  db.items = raw.items.map(item);
  db.wishes = (Array.isArray(raw.wishes) ? raw.wishes : []).map(item);
  db.sales = (Array.isArray(raw.sales) ? raw.sales : []).map(s => ({ name: str(s.name), set: str(s.set), qty: num(s.qty) || 1, price: num(s.price) || 0, paid: num(s.paid), date: dt(s.date) }));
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
