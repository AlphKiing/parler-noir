// Sources de cartes et de prix, appelées directement depuis le navigateur, sans clé.
//   Pokémon   : TCGdex   (Cardmarket, sinon TCGplayer)
//   Magic     : Scryfall (Cardmarket, sinon TCGplayer)
//   One Piece : OPTCG API (TCGplayer, en dollars)
import { pokemonPrices, magicPrices, onePiecePrices, parseQuery, sameNumber, withSales } from './calc.js';

const TD = 'https://api.tcgdex.net/v2', SF = 'https://api.scryfall.com', OP = 'https://optcgapi.com/api';
const wait = ms => new Promise(r => setTimeout(r, ms));

async function get(url, opt = {}) {
  let r;
  try { r = await fetch(url, { ...opt, signal: AbortSignal.timeout(20000) }); }
  catch { throw new Error(navigator.onLine === false ? 'Tu es hors ligne.' : 'La source ne répond pas.'); }
  if (r.status === 404) return null;
  if (r.status === 429) throw new Error('Trop de demandes d’un coup. Réessaie dans une minute.');
  if (!r.ok) throw new Error(`La source a répondu par une erreur (${r.status}).`);
  return r.json();
}
const memo = new Map();
const once = (k, f) => { if (!memo.has(k)) memo.set(k, f().catch(e => { memo.delete(k); throw e; })); return memo.get(k); };

// Serveur personnel, s'il est relié : donne les ventes et le 1er vendeur Cardmarket par identifiant.
let server = null;
export const setServer = f => { server = f || null; };
async function boost(cards, strict) {
  const ids = [...new Set(cards.map(c => c.prices?.cm).filter(Boolean))]; if (!server || !ids.length) return cards;
  try { const t = {}; for (let i = 0; i < ids.length; i += 1000) Object.assign(t, await server(ids.slice(i, i + 1000))); for (const c of cards) c.prices = withSales(c.prices, t[c.prices?.cm]); }
  catch (e) { if (strict) throw e; } // recherche : la tendance suffit en attendant
  return cards;
}

/* ---------- Pokémon ---------- */
// Les cartes du jeu mobile Pokémon TCG Pocket n'existent pas en papier.
const pocket = o => /\/tcgp\//.test(o.image || o.logo || o.symbol || '') || /^([AB]\d+[a-z]?|P-[AB])(-|$)/.test(o.id);
const pkSets = lang => once('pk' + lang, async () => (await get(`${TD}/${lang}/sets`) || []).filter(s => !pocket(s))
  .map(s => ({ id: s.id, name: s.name, total: s.cardCount?.total, official: s.cardCount?.official, logo: s.logo ? s.logo + '.webp' : '' })).reverse());
const pkBrief = (c, set, lang) => ({
  game: 'pokemon', ref: c.id, api: lang, name: c.name, number: String(c.localId), set: set?.name || '',
  img: c.image ? c.image + '/low.webp' : '', big: c.image ? c.image + '/high.webp' : '', prices: null,
});
// La liste d'une extension ne donne pas la rareté : une seule demande GraphQL la complète. Sans réponse, la liste s'affiche quand même.
const pkFins = v => { const l = v ? [v.normal || v.holo ? 'normal' : '', v.reverse ? 'foil' : ''].filter(Boolean) : []; return l.length ? l : null; };
const pkRarity = async (id, lang) => {
  try {
    const query = `{cards(filters:{id:${JSON.stringify(id + '-')}}) @locale(lang:${JSON.stringify(lang)}){id rarity variants{normal reverse holo}}}`;
    const r = await get(`${TD}/graphql`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
    return new Map((r?.data?.cards || []).map(c => [c.id, c]));
  } catch { return new Map(); }
};
const pokemon = {
  sets: pkSets,
  setCards: (id, lang) => once(`pkc${lang}/${id}`, async () => {
    const [s, en, loc] = await Promise.all([get(`${TD}/${lang}/sets/${encodeURIComponent(id)}`), pkRarity(id, 'en'), lang === 'en' ? null : pkRarity(id, lang)]);
    return (s?.cards || []).map(c => ({ ...pkBrief(c, s, lang), rarity: loc?.get(c.id)?.rarity || en.get(c.id)?.rarity || '', rarityEn: en.get(c.id)?.rarity || '', fins: pkFins(en.get(c.id)?.variants) }));
  }),
  async search(q, lang) {
    const { text, number, total } = parseQuery(q);
    if (!text && !total) throw new Error('Ajoute le nom de la carte, ou son numéro complet comme 4/102.');
    const sets = await pkSets(lang), byId = new Map(sets.map(s => [s.id, s]));
    let cards;
    if (text) cards = await get(`${TD}/${lang}/cards?name=${encodeURIComponent(text)}`) || [];
    else {
      const hit = sets.filter(s => s.official === total).slice(0, 8);
      cards = (await Promise.all(hit.map(s => get(`${TD}/${lang}/sets/${encodeURIComponent(s.id)}`)))).flatMap(s => s?.cards || []);
    }
    const setOf = c => byId.get(c.id.slice(0, c.id.length - String(c.localId).length - 1));
    return cards.filter(c => !pocket(c) && (!number || sameNumber(c.localId, number)) && (!total || setOf(c)?.official === total))
      .reverse().map(c => pkBrief(c, setOf(c), lang));
  },
  async card(ref, lang) {
    const c = await get(`${TD}/${lang || 'fr'}/cards/${encodeURIComponent(ref)}`);
    return c && { ...pkBrief(c, c.set, lang), rarity: c.rarity || '', prices: pokemonPrices(c.pricing) };
  },
  async refresh(list, step) {
    const out = new Map(), todo = [...list];
    let err;
    await Promise.all(Array.from({ length: step ? 8 : 5 }, async () => {
      for (let i; (i = todo.shift());) try { const c = await pokemon.card(i.ref, i.api); if (c) out.set(i.ref, c.prices); } catch (e) { err = e; } finally { if (step?.(out.size) === false) todo.length = 0; }
    }));
    return { out, err };
  },
};

/* ---------- Magic ---------- */
const mg = c => ({
  game: 'magic', ref: c.id, api: '', name: c.name, number: c.collector_number, set: c.set_name, rarity: c.rarity || '', code: c.set,
  img: (c.image_uris || c.card_faces?.[0]?.image_uris)?.small || '', big: (c.image_uris || c.card_faces?.[0]?.image_uris)?.normal || '',
  finishes: (c.finishes || []).some(f => f !== 'foil') ? null : 'foil', fins: [...new Set((c.finishes || []).map(f => f === 'nonfoil' ? 'normal' : 'foil'))], prices: magicPrices(c.prices, c.cardmarket_id, c.promo_types, c.tcgplayer_id, c),
});
const sfList = (q, extra = '') => get(`${SF}/cards/search?q=${encodeURIComponent(q)}&unique=prints${extra}`);
async function sfCollection(ids) {
  const data = [];
  for (let i = 0; i < ids.length; i += 75) {
    if (i) await wait(550);
    const r = await get(`${SF}/cards/collection`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifiers: ids.slice(i, i + 75) }) });
    data.push(...(r?.data || []));
  }
  return data;
}
const magic = {
  sets: () => once('mg', async () => ((await get(`${SF}/sets`))?.data || []).filter(s => !s.digital && s.card_count)
    .map(s => ({ id: s.code, name: s.name, total: s.card_count, logo: s.icon_svg_uri }))),
  async setCards(id) {
    const all = [];
    for (let p = 1; p < 12; p++) {
      if (p > 1) await wait(550);
      const r = await sfList(`set:${id} game:paper`, `&order=set&page=${p}`);
      all.push(...(r?.data || []));
      if (!r?.has_more) break;
    }
    return boost(all.map(mg));
  },
  async search(q) {
    const { text, number } = parseQuery(q);
    if (!text) throw new Error('Ajoute le nom de la carte.');
    const tail = (number ? ` cn:${number}` : '') + ' game:paper';
    const en = await sfList(text + tail, '&order=released');
    if (en?.data?.length) return boost(en.data.map(mg));
    // Nom français : Scryfall ne cote que l'impression anglaise, on y revient par extension + numéro.
    await wait(300);
    const fr = await sfList(text + tail + ' lang:fr', '&order=released');
    if (!fr?.data?.length) return [];
    const key = c => c.set + '/' + c.collector_number;
    const printed = new Map(fr.data.map(c => [key(c), c.printed_name || c.card_faces?.[0]?.printed_name]));
    const cards = await sfCollection([...printed.keys()].map(k => ({ set: k.split('/')[0], collector_number: k.slice(k.indexOf('/') + 1) })));
    return boost(cards.map(c => ({ ...mg(c), name: printed.get(key(c)) || c.name })));
  },
  async card(ref) { const c = await get(`${SF}/cards/${encodeURIComponent(ref)}`); return c && (await boost([mg(c)]))[0]; },
  // Toutes les éditions qui portent la même illustration.
  async prints(ref) {
    const art = c => c.illustration_id || c.card_faces?.[0]?.illustration_id, c = await get(`${SF}/cards/${encodeURIComponent(ref)}`);
    if (!c) return [];
    await wait(120);
    const r = await sfList(`oracleid:${c.oracle_id || c.card_faces?.[0]?.oracle_id} game:paper`, '&order=released'), same = (r?.data || []).filter(x => art(x) === art(c));
    return boost((same.length ? same : [c]).map(mg));
  },
  async refresh(list) {
    const out = new Map();
    try { for (const c of await boost((await sfCollection(list.map(i => ({ id: i.ref })))).map(mg), true)) out.set(c.ref, c.prices); return { out }; }
    catch (err) { return { out, err }; }
  },
};

/* ---------- One Piece ---------- */
// Une même référence (OP01-001) couvre plusieurs illustrations : image et nom complètent l'identifiant.
const op = (c, kind) => ({
  game: 'onepiece', ref: `${kind}|${c.card_set_id}|${c.card_image_id || ''}|${c.card_name}`, api: '', name: c.card_name, number: c.card_set_id,
  set: c.set_name || '', rarity: c.rarity || '', img: String(c.card_image || '').replace(/^http:/, 'https:'), big: String(c.card_image || '').replace(/^http:/, 'https:'),
  prices: onePiecePrices(c),
});
const arr = r => Array.isArray(r) ? r : [];
const onepiece = {
  sets: () => once('op', async () => arr(await get(`${OP}/allSets/`)).map(s => ({ id: s.set_id, name: s.set_name })).reverse()),
  async setCards(id) { return arr(await get(`${OP}/sets/${encodeURIComponent(id)}/`)).map(c => op(c, 'sets')); },
  async byNumber(kind, n) { return arr(await get(`${OP}/${kind}/card/${encodeURIComponent(n)}/`)).map(c => op(c, kind)); },
  async search(q) {
    const code = q.trim().toUpperCase().match(/^(OP|ST|EB|PRB|P)-?(\d{2})?-?(\d{3})$/);
    const kinds = ['sets', 'decks', 'promos'];
    const res = await Promise.allSettled(kinds.map(k => code
      ? onepiece.byNumber(k, `${code[1]}${code[2] || ''}-${code[3]}`)
      : get(`${OP}/${k}/filtered/?card_name=${encodeURIComponent(q.trim())}`).then(r => arr(r).map(c => op(c, k)))));
    const ok = res.filter(r => r.status === 'fulfilled');
    if (!ok.length) throw code ? new Error('Numéro introuvable, ou source injoignable.') : res[0].reason; // un numéro inconnu et une panne se ressemblent ici
    return ok.flatMap(r => r.value);
  },
  async card(ref) { const [k, n] = ref.split('|'); return (await onepiece.byNumber(k, n)).find(c => c.ref === ref) || null; },
  async refresh(list) {
    const out = new Map(); let err;
    for (const key of new Set(list.map(i => i.ref.split('|').slice(0, 2).join('|')))) {
      try { const [k, n] = key.split('|'); for (const c of await onepiece.byNumber(k, n)) out.set(c.ref, c.prices); } catch (e) { err = e; }
      await wait(150);
    }
    return { out, err };
  },
};

export const sources = { pokemon, magic, onepiece };
export async function usdRate() { const r = await get('https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR'); return r?.rates?.EUR ?? null; }

// Dernières ventes Cardmarket d'une carte : journal tenu chaque nuit par le serveur. undefined = pas de serveur, le bloc reste masqué.
export async function cardmarketSales(cm) { return server ? (await server([cm]))[cm] || null : undefined; }
