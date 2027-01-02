import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../calc.js';
import { plan, tidy } from '../serveur/ventes-web.mjs';
test('recherches proposées', () => {
  const m = { game: 'magic', ref: 'x', name: 'Elesh Norn // The Argent Etchings', set: 'March of the Machine', number: '338', finish: 'foil', prices: { serial: true, tcg: 492732 } };
  assert.deepEqual(c.webQuery(m, 'ebay'), { src: 'ebay', q: 'Elesh Norn serialized', site: 'com', cond: '' }); assert.deepEqual(c.webQuery(m, 'tcg'), { src: 'tcg', id: 492732 });
  assert.equal(c.webQuery({ ...m, prices: {}, finish: 'foil' }, 'ebay').q, 'Elesh Norn March of the Machine foil');
  const p = { game: 'pokemon', ref: 'y', api: 'fr', name: 'Dracaufeu-ex', set: '151', number: '199', finish: 'normal', grade: 'PSA 10' }; assert.deepEqual(c.webQuery(p, 'ebay'), { src: 'ebay', q: 'Dracaufeu ex 199 PSA 10', site: 'fr', cond: 'graded' }); assert.equal(c.webQuery(p, 'tcg'), null);
  assert.equal(c.webQuery({ game: 'onepiece', ref: 'z', name: 'Zoro (001) (Parallel)', number: 'OP01-001' }, 'tcg').q, 'Zoro (001) (Parallel) OP01-001');
  assert.equal(c.median([3, 1, 2]), 2); assert.equal(c.median([]), null);
});
test('demandes et réponses CompSniper', () => {
  assert.equal(plan({ src: 'ebay', q: ' Elesh  Norn ', cond: 'graded' }).params.conditionId, 2750); assert.equal(plan({ src: 'ebay', q: 'a b', site: 'https://x' }).params.ebaySite, 'ebay.com');
  for (const b of [null, {}, { src: 'ebay', q: '-psa' }, { src: 'ebay', q: ' ' }, { src: 'x', q: 'a' }]) assert.throws(() => plan(b), { code: 'params' });
  const r = tidy('ebay', { relevanceApplied: true, results: [{ itemId: '267809186741', title: 'T', soldUnits: 1, soldPrice: { amount: '184.00', currency: 'USD' }, soldDate: '2026-10-09', averageShipping: { amount: '10.00' } }, { itemId: 'x"y', title: 5, soldUnits: 3, averageSoldPrice: { amount: '20.5', currency: 'USD' }, soldPrice: null, soldDate: null, lastSoldDate: '2026-10-08' }, { itemId: '1', averageSoldPrice: null }] });
  assert.deepEqual(r, { clean: true, rows: [{ date: '2026-10-09', price: 184, ship: 10, qty: 1, title: 'T', id: '267809186741' }, { date: '2026-10-08', price: 20.5, ship: null, qty: 3, title: '', id: null }] });
  const t = tidy('tcg', { product: { name: 'E', setName: 'S' }, items: [{ condition: 'Near Mint', variant: 'Foil', language: 'English', quantity: 1, price: 73, soldAt: '2026-10-09T18:22:41Z' }, { variant: 'Normal', price: 1, soldAt: '2026-10-08T18:22:41Z' }] });
  assert.equal(c.webRows(t, { game: 'magic', finish: 'foil' }, 'tcg').length, 1); assert.equal(c.webRows(t, { game: 'magic', finish: 'normal' }, 'tcg')[0].price, 1);
});
test('enchères : tri des titres et liens', () => {
  const it = { game: 'magic', name: 'Elesh Norn // The Argent Etchings', set: 'M', number: '338', prices: { serial: true } };
  assert.deepEqual(c.webQuery(it, 'goldin'), { src: 'goldin', q: 'Elesh Norn' }); assert.equal(c.webQuery({ game: 'pokemon', name: 'Charizard-ex', number: '006', grade: 'PSA 10' }, 'fanatics').q, 'Charizard ex 6 PSA 10');
  assert.deepEqual(plan({ src: 'goldin', q: 'Elesh Norn' }), { src: 'goldin', path: '/v1/goldin/sold', params: { keyword: 'Elesh Norn', sortBy: 'recent' } }); assert.throws(() => plan({ src: 'goldin', q: '' })); assert.throws(() => plan({ src: 'constructor', q: 'a' }));
  const r = tidy('goldin', { items: [['2023 Magic Elesh Norn #478/500 - PSA 10', 'https://goldin.co/item/x'], ['Elesh Norn Serialized', 'javascript:alert(1)'], ['Elesh Norn Borderless PSA 10', 'https://goldin.co.evil.com/x'], ['Norn 1/500', 'https://goldin.co/y']].map(([title, url]) => ({ title, url, price: 10, currency: 'USD', soldAt: '2026-12-17T04:05:54.000Z' })) });
  assert.deepEqual(r.rows.map(x => x.url), ['https://goldin.co/item/x', null, null, 'https://goldin.co/y']); assert.deepEqual(c.webRows(r, it, 'goldin', 'Elesh Norn').map(x => x.title), ['2023 Magic Elesh Norn #478/500 - PSA 10', 'Elesh Norn Serialized']);
});
test('Alt : gradation séparée, ventes triées', () => {
  const it = { game: 'pokemon', name: 'Charizard-ex', number: '199', prices: {} };
  assert.deepEqual(plan(c.webQuery({ ...it, grade: 'psa 10' }, 'alt')).params, { keyword: 'Charizard ex 199', includeSkipped: false, count: 100, grader: 'PSA', grade: '10' });
  assert.equal(plan(c.webQuery(it, 'alt')).params.grader, 'raw'); assert.equal(plan({ src: 'alt', q: 'a', grade: 'x&y=1' }).params.grader, undefined); assert.equal(plan({ src: 'pristine', q: 'a' }).path, '/v1/pristine/sold');
  const r = tidy('alt', { card: { name: 'C' }, items: [{ soldDate: '2026-01-01', price: 5, venue: 'Heritage Auctions', grader: 'PSA', grade: '10', url: 'javascript:x' }, { soldDate: '2026-02-01', price: 6, venue: 'eBay', grader: 'Raw', grade: null, url: 'https://www.ebay.com/itm/1' }] });
  assert.deepEqual(r.rows.map(x => [x.title, x.url]), [['eBay · non gradée', 'https://www.ebay.com/itm/1'], ['Heritage Auctions · PSA 10', null]]);
});
test('tri des ventes : sûres ou douteuses', () => {
  const m = { game: 'magic', name: 'Ragavan, Nimble Pilferer', set: 'Modern Horizons 2', number: '138', finish: 'normal', prices: { code: 'mh2', vers: [], normal: {}, foil: {} } }, b = { ...m, number: '315', prices: { ...m.prices, vers: ['borderless'] } };
  const all = (it, o) => { for (const [t, why] of Object.entries(o)) assert.equal(c.doubt(t, it), why, t); };
  all(m, { 'MTG Ragavan, Nimble Pilferer Modern Horizons 2 NM': '', 'Ragavan Nimble Pilferer MH2 Mythic': '', 'Ragavan, Nimble Pilferer #138': '', 'Ragavan Nimble Pilferer MH2 Non-Foil': '', 'Ragavan Nimble Pilferer MH2 Borderless': 'borderless', 'Ragavan Nimble Pilferer MH2 Foil': 'foil', 'Ragavan Nimble Pilferer Multiverse Legends': 'édition non confirmée', 'Ragavan Nimble Pilferer MH2 PSA 10': 'gradée PSA 10', 'Ragavan MH2 Japanese': 'japonaise', '4x Ragavan MH2': 'plusieurs cartes', 'Ragavan Serialized 12/500 MH2': 'numérotée', 'Monkey MH2': 'nom différent', 'Ragavan MH2 proxy': 'copie ou proxy' });
  all(b, { 'Ragavan Nimble Pilferer MH2 Borderless': '', 'Ragavan Nimble Pilferer 315/303 MH2': '', 'Ragavan Nimble Pilferer MH2': 'version non précisée' });
  all({ ...m, finish: 'foil' }, { 'Ragavan MH2 Foil': '', 'Ragavan MH2': 'foil non précisé' }); all({ ...m, grade: 'PSA 10' }, { 'Ragavan MH2 PSA GEM MT 10': '', 'Ragavan MH2 PSA 9': 'gradée PSA 9', 'Ragavan MH2': 'note non précisée' });
  all({ ...m, prices: {} }, { 'Ragavan Modern Horizons 2': 'version à vérifier', 'Ragavan #138': '' });
  all({ game: 'magic', name: 'Elesh Norn // The Argent Etchings', set: 'March of the Machine', number: '338', finish: 'foil', prices: { serial: true } }, { 'Elesh Norn Serialized 204/500': '', 'Elesh Norn Borderless 77/500 MOM': '', 'Elesh Norn Serialized 478/500 PSA 10': 'gradée PSA 10', 'Elesh Norn MOM foil': 'numérotation non précisée' });
  all({ game: 'pokemon', api: 'fr', name: 'Dracaufeu-ex', set: '151', number: '199', finish: 'normal' }, { 'Dracaufeu EX 199/165 EV3.5 151': '', 'Dracaufeu ex 151': 'numéro non précisé', 'Dracaufeu ex 199/165 japonais': 'japonaise' }); all({ game: 'pokemon', api: 'en', name: 'Charizard', number: '004' }, { 'Charizard 4/102 Base Set': '', 'Charizard 1999 Base 4': 'numéro non précisé', 'Charizard 4/102 1st Edition': '1re édition' });
  all({ game: 'onepiece', name: 'Roronoa Zoro (001) (Parallel)', number: 'OP01-001' }, { 'Roronoa Zoro OP01-001 Alt Art': '', 'Roronoa Zoro OP01-001': 'version non précisée' });
  const a = { date: '2026-01-01', price: 1, title: 'x', id: '1' }, z = { date: '2026-02-01', price: 2, title: 'y', id: '2' }; assert.deepEqual(c.mergeSales([a], [z, { ...a }]), [z, a]);
  assert.deepEqual(c.versionsOf({ border_color: 'borderless', frame_effects: ['showcase'], finishes: ['nonfoil'] }), ['borderless', 'showcase']);
});
