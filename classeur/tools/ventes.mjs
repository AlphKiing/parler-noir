// Journal des dernières ventes Cardmarket, tiré du guide de prix que Cardmarket publie chaque nuit (Magic et Pokémon).
//   node tools/ventes.mjs <dossier du journal>
// Le guide donne la moyenne du dernier jour de vente (avg1). Quand elle change d'une nuit à l'autre, la carte s'est vendue la veille.
import fs from 'node:fs';
import path from 'node:path';
import { recordSale } from '../calc.js';

const dir = process.argv[2], GAMES = { 1: '-foil', 6: '-holo' }; if (!dir) throw new Error('Dossier manquant.');
fs.mkdirSync(dir, { recursive: true });
const read = f => { try { return JSON.parse(fs.readFileSync(path.join(dir, f))); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const meta = read('meta.json') || {}, shards = new Map(); let sold = 0, news = false;
for (const [g, foil] of Object.entries(GAMES)) {
  const r = await fetch(`https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_${g}.json`, { headers: { 'User-Agent': 'card-collection-app/1.0' }, signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error(`Guide ${g} : erreur ${r.status}`);
  const d = await r.json(), l = d.priceGuides, old = meta[g];
  if (!Array.isArray(l) || l.length < Math.max(1000, (old?.n || 0) * .8)) throw new Error(`Guide ${g} incomplet : ${l?.length} produits`);
  if (!(d.createdAt > (old?.at || ''))) { console.log(`Guide ${g} : déjà traité (${d.createdAt})`); continue; }
  const day = new Date(Date.parse(d.createdAt.slice(0, 10)) - 864e5).toISOString().slice(0, 10); news = true;
  for (const p of l) {
    const k = Math.floor(p.idProduct / 1000); if (!shards.has(k)) shards.set(k, read(k + '.json') || {});
    const s = shards.get(k), prev = s[p.idProduct] || [];
    const rec = ['', foil].map((x, i) => { const n = recordSale(prev[i], { low: p['low' + x], d1: p['avg1' + x], d7: p['avg7' + x], d30: p['avg30' + x] }, old ? day : null); if (old && n && n[3] && n[3] === day && prev[i]?.[3] !== day) sold++; return n; });
    if (rec[0] || rec[1]) s[p.idProduct] = rec[1] ? rec : [rec[0]];
  }
  meta[g] = { at: d.createdAt, n: l.length, since: old?.since || day };
}
if (news) { const put = (f, o) => { fs.writeFileSync(path.join(dir, f + '.tmp'), JSON.stringify(o)); fs.renameSync(path.join(dir, f + '.tmp'), path.join(dir, f)); }; for (const [k, s] of shards) put(k + '.json', s); put('meta.json', meta); }
console.log(news ? `${shards.size} fichiers, ${sold} nouvelles ventes` : 'Rien de nouveau.');
