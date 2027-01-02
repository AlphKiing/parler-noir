// Ventes eBay, TCGplayer, maisons d'enchères et Alt (qui rassemble les ventes de toutes), une par une, par l'API CompSniper. Chaque recherche compte dans le quota du compte :
// une réponse est donc gardée sur le serveur et resservie gratuitement, jusqu'à ce qu'on demande à l'actualiser.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const API = process.env.CLASSEUR_COMPSNIPER_URL || 'https://api.compsniper.com', KEY = (process.env.CLASSEUR_COMPSNIPER || '').trim();
const no = (status, code, message) => Object.assign(new Error(message), { status, code });
const day = d => d.toISOString().slice(0, 10), n = v => { const x = Number(v); return v != null && Number.isFinite(x) && x >= 0 ? x : null; };
const dt = v => /^\d{4}-\d\d-\d\d/.test(v) ? v.slice(0, 10) : null, str = (v, l = 200) => typeof v === 'string' ? v.slice(0, l) : '';

// Maisons d'enchères, et le seul site vers lequel un lien de vente peut pointer.
const HOUSES = { __proto__: null, goldin: /^https:\/\/(www\.)?goldin\.co\//, fanatics: /^https:\/\/([\w-]+\.)*fanaticscollect\.com\//, pristine: /^https:\/\/([\w-]+\.)*pristineauction\.com\//, myslabs: /^https:\/\/([\w-]+\.)*myslabs\.com\// };

// Une demande propre, ou une erreur claire : rien d'autre ne part vers CompSniper.
export function plan(b) {
  const q = str(b?.q).replace(/\s+/g, ' ').trim();
  if (b?.src === 'tcg') {
    if (Number.isInteger(b.id) && b.id > 0) return { src: 'tcg', path: '/v1/tcgplayer/sold', params: { productId: b.id, count: 100 } };
    if (!/[\p{L}\d]/u.test(q)) throw no(400, 'params', 'Écris ce que tu cherches.'); return { src: 'tcg', path: '/v1/tcgplayer/sold', params: { keyword: q, count: 100 } };
  }
  if (b?.src === 'alt' && /[\p{L}\d]/u.test(q)) {
    const g = /^([A-Z]{2,6}) ?(\d{1,2}(?:\.5)?)$/.exec(str(b.grade).trim().toUpperCase());
    return { src: 'alt', path: '/v1/alt/sales', params: { keyword: q, includeSkipped: false, count: 100, ...(g ? { grader: g[1], grade: g[2] } : b.cond === 'raw' ? { grader: 'raw' } : {}) } };
  }
  if (HOUSES[b?.src] && /[\p{L}\d]/u.test(q)) return { src: b.src, path: `/v1/${b.src}/sold`, params: { keyword: q, sortBy: 'recent' } };
  if (b?.src !== 'ebay' || !/(^|\s)[^-\s]*[\p{L}\d]/u.test(q)) throw no(400, 'params', 'Écris ce que tu cherches.');
  return { src: 'ebay', path: '/v1/research/sold', params: { keyword: q, ebaySite: b.site === 'fr' ? 'ebay.fr' : 'ebay.com', allListingSites: true, sort: 'lastSoldDescending', limit: 50, relevance: true, ...(b.cond === 'graded' ? { conditionId: 2750 } : b.cond === 'raw' ? { conditionId: 4000 } : {}) } };
}
export function tidy(src, d) {
  if (src === 'alt') return {
    name: str(d.card?.name), rows: (Array.isArray(d.items) ? d.items : []).map(r => ({ date: dt(r.soldDate), price: n(r.price), qty: 1, title: [r.venue, r.grade ? `${str(r.grader, 20)} ${str(String(r.grade), 10)}` : 'non gradée'].map(x => str(x, 60)).filter(Boolean).join(' · '), url: /^https:\/\/[\w.-]+\//.test(r.url) ? str(r.url, 500) : null })).filter(r => r.date && r.price).sort((a, b) => b.date.localeCompare(a.date)),
  };
  if (HOUSES[src]) return { rows: (Array.isArray(d.items) ? d.items : []).filter(r => (r.currency || 'USD') === 'USD').map(r => ({ date: dt(r.soldAt), price: n(r.price), qty: 1, title: str(r.title), url: HOUSES[src].test(r.url) ? str(r.url, 500) : null })).filter(r => r.date && r.price) };
  if (src === 'tcg') return {
    name: str(d.product?.name || d.product?.title), set: str(d.product?.setName), rows: (Array.isArray(d.items) ? d.items : []).map(r => ({ date: dt(r.soldAt), price: n(r.price), qty: n(r.quantity) || 1, title: [r.condition, r.variant, r.language].map(x => str(x, 60)).filter(Boolean).join(' · '), variant: str(r.variant, 60) })).filter(r => r.date && r.price),
  };
  return { clean: d.relevanceApplied === true, rows: (Array.isArray(d.results) ? d.results : []).filter(r => (r.displayCurrency || r.averageSoldPrice?.currency || 'USD') === 'USD').map(r => ({ date: dt(r.soldDate || r.lastSoldDate), price: n(r.soldPrice?.amount ?? r.averageSoldPrice?.amount), ship: n(r.averageShipping?.amount), qty: n(r.soldUnits) || 1, title: str(r.title), id: /^\d{6,20}$/.test(r.itemId) ? r.itemId : null })).filter(r => r.date && r.price) };
}
export async function webSales(dir, b) {
  const p = plan(b), file = path.join(dir, createHash('sha256').update(JSON.stringify([p.path, p.params])).digest('hex').slice(0, 32) + '.json');
  fs.mkdirSync(dir, { recursive: true }); let old = null; try { old = JSON.parse(fs.readFileSync(file)); } catch { /* jamais cherché, ou illisible : on redemandera */ }
  if (b.saved || old && !b.fresh) return { ...old, found: !!old, key: !!KEY };
  if (!KEY) throw no(501, 'nokey', 'Aucune clé CompSniper sur le serveur.');
  const now = new Date(), q = new URLSearchParams(p.params);
  if (p.src === 'ebay') { const from = new Date(now); from.setUTCFullYear(from.getUTCFullYear() - 3); from.setUTCDate(from.getUTCDate() + 1); q.set('startDate', day(from)); q.set('endDate', day(now)); }
  let r, d; try { r = await fetch(`${API}${p.path}?${q}`, { headers: { Authorization: 'Bearer ' + KEY }, signal: AbortSignal.timeout(75000) }); d = await r.json(); } catch { throw no(502, 'source', 'CompSniper ne répond pas. Réessaie dans un moment.'); }
  if (!r.ok) {
    console.error('CompSniper', r.status, d?.code);
    if (r.status === 401 || r.status === 403) throw no(501, 'badkey', 'CompSniper refuse la clé du serveur.');
    if (d?.code === 'quota_exceeded' || r.status === 402) throw no(503, 'quota', `Tes recherches CompSniper sont épuisées${dt(d?.reset_at) ? ` jusqu’au ${dt(d.reset_at).split('-').reverse().join('/')}` : ''}.`);
    if (r.status === 404) throw no(502, 'none', 'Carte introuvable sur cette source.');
    if (r.status === 400) throw no(400, 'params', 'CompSniper refuse cette recherche. Raccourcis-la.');
    throw no(503, 'source', 'La source est occupée. Réessaie dans une minute, cette recherche n’a pas été comptée.');
  }
  const left = ['x-usage-remaining', 'x-rollover-balance', 'x-credit-balance'].map(h => r.headers.get(h)).filter(x => x !== null && x !== '').map(Number).filter(Number.isFinite);
  const out = { at: now.getTime(), ...tidy(p.src, d) };
  fs.writeFileSync(file + '.tmp', JSON.stringify(out), { mode: 0o600 }); fs.renameSync(file + '.tmp', file);
  return { ...out, found: true, key: true, left: left.length ? left.reduce((a, x) => a + x, 0) : null };
}
