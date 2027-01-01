import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../calc.js';
const q = (v, cur = 'EUR') => ({ v, cur, src: 'x' });

test('prix Pokémon : Cardmarket d’abord, zéro = inconnu, repli TCGplayer', () => {
  const p = c.pokemonPrices({ cardmarket: { trend: 12.5, 'trend-holo': 0, avg7: 11 }, tcgplayer: { 'reverse-holofoil': { marketPrice: 4 } } });
  assert.deepEqual([p.normal.v, p.normal.cur, p.foil.v, p.foil.cur, p.stats.normal.d7], [12.5, 'EUR', 4, 'USD', 11]);
  assert.equal(c.pokemonPrices(null).normal, null);
});
test('valeur : dollars convertis, prix manuel prioritaire, gradée sans prix = inconnue', () => {
  assert.equal(c.unit({ prices: { normal: q(10, 'USD') } }, 0.5), 5);
  assert.equal(c.unit({ manual: 0, prices: { normal: q(10) } }, 1), 0);
  assert.equal(c.unit({ grade: 'PSA 10', prices: { normal: q(10) } }, 1), null);
  assert.equal(c.unit({ finish: 'foil', prices: { normal: q(10), foil: null } }, 1), null);
});
test('totaux : la plus-value ignore les cartes sans prix d’achat ou sans cote', () => {
  const t = c.totals([{ qty: 2, paid: 5, prices: { normal: q(8) } }, { qty: 1, paid: null, prices: { normal: q(100) } }, { qty: 1, paid: 30, grade: 'PSA 9' }], 1);
  assert.deepEqual(t, { value: 116, count: 4, unpriced: 1, cost: 40, gain: 6, gainBase: 10 });
});
test('ajout identique regroupé, vente partielle puis totale', () => {
  const db = c.emptyDb(), mk = (id, paid) => ({ id, ref: 'a', name: 'A', qty: 1, paid, folder: 'Ma collection' });
  c.addItem(db.items, mk('1', 5)); c.addItem(db.items, mk('2', 5)); c.addItem(db.items, mk('3', 6));
  assert.deepEqual(db.items.map(i => i.qty), [2, 1]);
  assert.equal(c.sell(db, '1', 3, 9, '2027-01-01'), false);
  c.sell(db, '1', 1, 9, '2027-01-01'); c.sell(db, '1', 1, 4, '2027-01-01');
  assert.equal(db.items.length, 1); assert.equal(c.realised(db.sales), 3);
});
test('recherche : nom et numéro', () => {
  assert.deepEqual(c.parseQuery('dracaufeu 4/102'), { text: 'dracaufeu', number: '4', total: 102 });
  assert.deepEqual(c.parseQuery('4/102'), { text: '', number: '4', total: 102 });
  assert.deepEqual(c.parseQuery('Mewtwo GX'), { text: 'Mewtwo GX', number: null, total: null });
  assert.deepEqual(c.parseQuery('pikachu TG05'), { text: 'pikachu', number: 'TG05', total: null });
  assert.deepEqual(c.parseQuery('porygon2'), { text: 'porygon2', number: null, total: null });
  assert.ok(c.sameNumber('004', '4'));
});
test('CSV : séparateur, guillemets, formules neutralisées', () => {
  assert.equal(c.toCsv([['a;b', '=1+1', 2.5, null]]), '\ufeff"a;b";\'=1+1;2,5;');
});
test('sauvegarde : aller-retour et nettoyage', () => {
  const db = c.emptyDb(); db.items.push({ id: '1', game: 'magic', ref: 'r', name: '<b>', qty: 2, folder: 'x', img: 'javascript:1', finish: 'foil', prices: { normal: q(3) }, hist: [['2027-01-01', 3], ['x', 1]] });
  const r = c.cleanDb(JSON.parse(JSON.stringify(db)));
  assert.equal(r.items[0].img, ''); assert.equal(r.items[0].folder, 'Ma collection'); assert.equal(r.items[0].hist.length, 1);
  assert.deepEqual(c.cleanDb(r), r);
  assert.throws(() => c.cleanDb({}));
});
test('historique : un point par jour, courbe par classeur', () => {
  let h = c.addPoint([], '2027-01-01', 1); h = c.addPoint(h, '2027-01-01', 2); h = c.addPoint(h, '2027-01-02', 3);
  assert.deepEqual(h, [['2027-01-01', 2], ['2027-01-02', 3]]);
  const s = { '2027-01-02': { a: 1, b: 2 }, '2027-01-01': { a: 5 } };
  assert.deepEqual(c.series(s, null), [['2027-01-01', 5], ['2027-01-02', 3]]);
  assert.deepEqual(c.series(s, 'b'), [['2027-01-02', 2]]);
});
test('classement : nom exact en tête, accents ignorés', () => {
  const r = c.rank(['Solemn Offering', 'Évoli VMAX', 'Évoli'].map(name => ({ name })), 'evoli');
  assert.deepEqual(r.map(x => x.name), ['Évoli', 'Évoli VMAX', 'Solemn Offering']);
});
