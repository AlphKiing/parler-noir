// Met à jour la base d'empreintes du scan : ajoute les cartes absentes de scan/<jeu>.bin et scan/<jeu>.txt.
//   npm install --no-save sharp && node tools/index.mjs [pokemon] [magic] [onepiece]
// Seules les empreintes (40 octets par image) sont gardées, jamais les images. Magic : compter 10 minutes pour la liste.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { fingerprint, shrink, WORDS } from '../vision.js';

const dir = new URL('../scan/', import.meta.url), H = { 'User-Agent': 'card-collection-app/1.0', Accept: '*/*' }, wait = ms => new Promise(r => setTimeout(r, ms));
async function get(u, json = true) {
  for (let i = 0; i < 5; i++) {
    try { const r = await fetch(u, { headers: H, signal: AbortSignal.timeout(40000) }); if (r.ok) return json ? await r.json() : Buffer.from(await r.arrayBuffer()); if (r.status === 404) return null; } catch { /* nouvel essai */ }
    await wait(1500 * (i + 1));
  }
  throw new Error('Pas de réponse : ' + u);
}
const list = {
  async pokemon() { // l'anglais est le plus complet en images ; les identifiants sont communs aux langues occidentales
    const m = new Map();
    for (const l of ['en', 'fr']) {
      const tot = new Map((await get(`https://api.tcgdex.net/v2/${l}/sets`)).map(s => [s.id, s.cardCount?.official || '']));
      for (const c of await get(`https://api.tcgdex.net/v2/${l}/cards`)) if (c.image && !m.has(c.id) && !/\/tcgp\//.test(c.image)) m.set(c.id, { ref: c.id, num: c.localId, tot: tot.get(c.id.slice(0, c.id.length - String(c.localId).length - 1)) || '', img: c.image + '/low.webp' });
    }
    return [...m.values()];
  },
  async magic() {
    const out = []; let u = 'https://api.scryfall.com/cards/search?unique=art&order=set&q=game%3Apaper';
    while (u) {
      const r = await get(u); u = r.has_more ? r.next_page : null;
      for (const c of r.data) if (!['missing', 'placeholder'].includes(c.image_status)) for (const f of c.image_uris ? [c] : c.card_faces || []) if (f.image_uris) out.push({ ref: c.id, num: '', tot: '', img: f.image_uris.small });
      await wait(510);
    }
    return out;
  },
  async onepiece() {
    const out = [];
    for (const [k, p] of [['sets', 'allSetCards'], ['decks', 'allSTCards'], ['promos', 'allPromos']]) for (const c of await get(`https://optcgapi.com/api/${p}/`)) if (c.card_image) out.push({ ref: `${k}|${c.card_set_id}|${c.card_image_id || ''}|${c.card_name}`, num: c.card_set_id, tot: '', img: c.card_image });
    return out;
  },
};
const read = f => { try { return fs.readFileSync(new URL(f, dir)); } catch { return null; } };
const meta = JSON.parse(read('meta.json') || '{}');
for (const g of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(list)) {
  const lines = (read(g + '.txt')?.toString() || '').split('\n').filter(Boolean), old = read(g + '.bin'), known = new Set(lines.map(l => l.split('\t')[0]));
  const todo = (await list[g]()).filter(c => !known.has(c.ref)), res = []; let k = 0, bad = 0;
  await Promise.all(Array.from({ length: 12 }, async () => {
    for (; k < todo.length;) {
      const n = k++, c = todo[n];
      try {
        const b = await get(c.img, false); if (!b) { bad++; continue; }
        let s = sharp(b); const d = await s.metadata(); if (d.width > d.height) s = s.rotate(90);
        const { data, info } = await s.flatten({ background: '#111' }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
        const im = shrink({ data, w: info.width, h: info.height, ch: info.channels }, 128);
        res[n] = fingerprint(im, [[0, 0], [im.w, 0], [im.w, im.h], [0, im.h]]);
      } catch { bad++; }
    }
  }));
  const add = res.map((p, n) => p && [todo[n], p]).filter(Boolean);
  if (add.length) {
    const bin = Buffer.concat([old || Buffer.alloc(0), ...add.map(([, p]) => Buffer.from(p.buffer, p.byteOffset, WORDS * 4))]);
    fs.writeFileSync(new URL(g + '.bin', dir), bin);
    fs.writeFileSync(new URL(g + '.txt', dir), [...lines, ...add.map(([c]) => [c.ref, c.num, c.tot].map(v => String(v).replace(/[\t\n]/g, ' ')).join('\t'))].join('\n'));
    meta[g] = { v: createHash('sha256').update(bin).digest('hex').slice(0, 10), n: bin.length / WORDS / 4 };
    fs.writeFileSync(new URL('meta.json', dir), JSON.stringify(meta, null, 1) + '\n');
  }
  console.log(`${g} : ${add.length} ajoutées, ${bad} images indisponibles, ${meta[g]?.n || 0} au total`);
}
