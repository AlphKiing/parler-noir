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
test('scan : le numéro lu départage, même entouré de parasites', () => {
  assert.ok(c.numberFits('onepiece', '0P11-02903', { num: 'OP11-029' }));
  assert.ok(c.numberFits('pokemon', 'K 110198 BOINVB', { num: '110', tot: 198 }));
  assert.ok(c.numberFits('pokemon', '006/088', { num: '6', tot: 88 }));
  assert.ok(!c.numberFits('pokemon', '14/102', { num: '4', tot: 102 }));
  assert.ok(c.numberFits('magic', 'U 0472\nC21 EN', { num: '472' }));
  assert.equal(c.readNumber('onepiece', 'X 0P01-0O1'), 'OP01-001'); assert.equal(c.readNumber('pokemon', 'J 004/102 X'), '4/102'); assert.equal(c.readNumber('pokemon', '2024 BLABLA'), null);
});
test('scan : fusion illustration et numéro', () => {
  const a = { ref: 'a', num: '4', tot: 102, d: 20 }, b = { ref: 'b', num: '4', tot: 130, d: 18 }, far = { ref: 'z', num: '9', tot: 102, d: 99 };
  const ok = c.fuse('pokemon', [b, a, far], '4/102'); assert.equal(ok.list[0].ref, 'a'); assert.equal(ok.sure, true);
  const no = c.fuse('pokemon', [b, a, far], ''); assert.equal(no.sure, false); assert.equal(no.list.length, 2);
  assert.equal(c.fuse('pokemon', [a, far], '').sure, true);
  assert.deepEqual(c.fuse('pokemon', [far], '9/102').list, []);
  const normale = { ref: 'n', num: 'OP01-001', d: 50 }, parallele = { ref: 'p', num: 'OP01-001', d: 22 };
  assert.equal(c.fuse('onepiece', [parallele, normale], 'OP01-001').list[0].ref, 'p');
});
test('état : décote sur la cote, jamais sur un prix manuel', () => {
  const db = c.emptyDb(); db.rate = 1;
  assert.equal(c.unit({ cond: 'Good', prices: { normal: q(10) } }, db), 7);
  assert.equal(c.unit({ cond: 'Good', manual: 10 }, db), 10);
  assert.equal(c.unit({ cond: 'Near Mint', prices: { normal: q(10) } }, db), 10);
});
test('vente : frais déduits du résultat', () => {
  const db = c.emptyDb(); db.items = [{ id: '1', name: 'A', qty: 2, paid: 10 }];
  const fees = c.saleFees(20, 2, db.cfg); assert.equal(fees, 2.3);
  c.sell(db, '1', 2, 20, '2027-01-01', fees); assert.ok(Math.abs(c.realised(db.sales) - 17.7) < 1e-9);
});
test('lot : unité, vrac, prix maximum et verdict', () => {
  const db = c.emptyDb(); const lot = { id: 'L', name: 'Lot', ask: 60, lines: [{ id: 'a', ref: 'a', qty: 1, manual: 100 }, { id: 'b', ref: 'b', qty: 10, manual: .5 }, { id: 'c', ref: 'c', qty: 1, grade: 'PSA 9' }] }; db.lots = [lot];
  const t = c.lotStats(lot, db);
  assert.ok(Math.abs(t.net - (88 * .95 - .3 + .3)) < 1e-9); assert.deepEqual([t.value, t.singles, t.bulk, t.unpriced, t.count], [105, 1, 10, 1, 12]);
  assert.ok(Math.abs(t.max - 83.6 / 1.3) < 1e-9); assert.equal(t.verdict, 'buy');
  assert.equal(c.lotStats({ ...lot, ask: 80 }, db).verdict, 'deal'); assert.equal(c.lotStats({ ...lot, ask: 90 }, db).verdict, 'pass');
  assert.deepEqual(c.cleanDb(JSON.parse(JSON.stringify(db))).lots[0].lines.length, 3);
  assert.ok(c.buyLot(db, 'L', { paid: 60, folder: 'Ma collection', date: '2027-01-01' }));
  assert.ok(Math.abs(db.items.reduce((s, i) => s + (i.paid || 0) * i.qty, 0) - 60) < .01); assert.equal(db.lots.length, 0); assert.equal(db.items.find(i => i.grade).paid, null);
});
test('liens : fiche exacte ou recherche', () => {
  assert.equal(c.cardmarketUrl({ game: 'pokemon', prices: { cm: 273699 } }), 'https://www.cardmarket.com/fr/Pokemon/Products?idProduct=273699');
  assert.ok(c.cardmarketUrl({ game: 'onepiece', number: 'OP01-001', name: 'Z' }).endsWith('searchString=OP01-001'));
  assert.equal(c.cardmarketUrl({ game: 'autre' }), null);
});
test('ancienne base : réglages et lots ajoutés sans rien perdre', () => {
  const db = c.withDefaults({ items: [1], cfg: { fee: 3 } }); assert.equal(db.cfg.fee, 3); assert.equal(db.cfg.cond.Good, 70); assert.deepEqual(db.lots, []);
});
test('extension : raretés, filtres et tri', () => {
  const k = (number, rarity, v) => ({ game: 'magic', ref: number, number, rarity, prices: { normal: v === null ? null : q(v) } });
  const l = [k('1', 'rare', 5), k('2', 'common', null), k('3', 'mythic', 1), k('4', 'common', 9)], go = o => c.arrange(l, { rate: 1, has: x => x.ref === '3', ...o }).map(x => x.c.number).join('');
  assert.deepEqual(c.rarities(l).map(x => [x.name, x.n]), [['Mythique', 1], ['Rare', 1], ['Commune', 2]]);
  assert.equal(go({}), '1234'); assert.equal(go({ sort: 'rare' }), '3124'); assert.equal(go({ sort: 'common' }), '2413');
  assert.equal(go({ sort: 'high' }), '4132'); assert.equal(go({ sort: 'low' }), '3142');
  assert.equal(go({ own: 'yes' }), '3'); assert.equal(go({ own: 'no', rarity: 'Commune' }), '24');
  assert.equal(c.arrange(l, { sort: 'high', rate: 1 })[0].k, 3);
});
test('journal des ventes : une vente par changement, trois gardées', () => {
  let r = c.recordSale(undefined, { low: 9999, d1: 2400, d7: 1800, d30: 1700 }, null);
  assert.deepEqual(r, [9999, 1700, 1800, null, 2400]);
  assert.deepEqual(c.recordSale(r, { low: 9000, d1: 2400, d7: 1800, d30: 1700 }, '2027-01-01'), [9000, 1700, 1800, null, 2400]);
  r = c.recordSale(r, { low: 9999, d1: 2700, d7: 1944, d30: 1786 }, '2027-01-02');
  r = c.recordSale(r, { low: 9999, d1: 2700, d7: 2000, d30: 1790 }, '2027-01-03'); // même prix, mais la moyenne a bougé
  r = c.recordSale(r, { low: null, d1: 1500, d7: 1900, d30: 1750 }, '2027-01-04');
  assert.deepEqual(c.readSales(r).sales, [{ date: '2027-01-04', price: 1500 }, { date: '2027-01-03', price: 2700 }, { date: '2027-01-02', price: 2700 }]);
  assert.deepEqual(c.recordSale(r, { low: 1, d1: null, d7: null, d30: null }, '2027-01-05').slice(3), r.slice(3));
  assert.equal(c.recordSale(undefined, {}, null), null);
});
test('recherches : cartes doubles et numérotées', () => {
  const it = { game: 'magic', name: 'Elesh Norn // The Argent Etchings', set: 'March of the Machine', number: '338', prices: { serial: true } };
  assert.ok(c.ebaySoldUrl(it).includes('_nkw=Elesh%20Norn%20serialized&')); assert.ok(c.priceChartingUrl(it).endsWith('q=Elesh%20Norn%20serialized%20March%20of%20the%20Machine'));
});
test('extension : set de base et coût pour finir', () => {
  const k = (number, v, game = 'pokemon', name = 'A') => ({ game, ref: number + name, number, name, prices: v === undefined ? null : { normal: v === null ? null : q(v) } });
  const l = [k('001', 1), k('002', 2), k('102', null), k('103', 50), k('TG01', 9), k('004', undefined)];
  assert.deepEqual(c.mainCards(l, 102).map(x => x.number), ['001', '002', '102', '004']); assert.equal(c.mainCards(l, null).length, 6);
  const t = c.completion(l, x => x.number === '001', 1);
  assert.deepEqual([t.n, t.tot, t.miss.length, t.cost, t.unpriced, t.todo], [1, 6, 5, 61, 1, 1]);
  const o = [k('OP01-001', 5, 'onepiece', 'Zoro (001) (Parallel)'), k('OP01-001', 1, 'onepiece', 'Zoro (001)'), k('OP01-002', 1, 'onepiece', 'Law')];
  assert.deepEqual(c.mainCards(o).map(x => x.name), ['Zoro (001)', 'Law']);
  assert.deepEqual(c.mainCards(o, null, x => /Parallel/.test(x.name)).map(x => x.name), ['Zoro (001) (Parallel)', 'Law']);
  const m = [k('338', 1800, 'magic', 'Elesh'), k('12', 6, 'magic', 'Elesh'), k('12p', 9, 'magic', 'Elesh')]; assert.deepEqual(c.mainCards(m).map(x => x.number), ['12']);
});
test('extension : foil ou non', () => {
  const l = [{ number: '1', fins: ['normal', 'foil'], prices: { normal: q(5), foil: q(2) } }, { number: '2', fins: ['foil'], prices: { normal: null, foil: q(9) } }, { number: '3', prices: { normal: q(1), foil: null } }];
  assert.deepEqual(['', 'normal', 'foil'].map(f => c.completion(l.filter(x => c.inFinish(x, f)), () => false, 1, f)).map(t => [t.tot, t.cost, t.unpriced]), [[3, 12, 0], [2, 6, 0], [3, 11, 1]]);
});
test('cartes numérotées : lecture, mentions, certificat', () => {
  for (const t of ['263/500', ' 263 / 500 ', '#263/500', 'n° 263 sur 500', '0263/0500']) assert.deepEqual(c.parseSerial(t), { sn: 263, sof: 500 });
  assert.deepEqual(c.parseSerial('7'), { sn: 7, sof: null }); assert.deepEqual(c.parseSerial(' '), { sn: null, sof: null });
  for (const t of ['501/500', '0/500', 'abc', '12/']) assert.equal(c.parseSerial(t), undefined);
  assert.deepEqual([[1, 500], [1, 1], [500, 500], [7, 500], [222, 500], [353, 500], [263, 500], [44, null]].map(x => c.serialNote(...x)), ['Premier exemplaire', 'Exemplaire unique', 'Dernier exemplaire', 'Parmi les 10 premiers', 'Chiffres identiques', 'Se lit dans les deux sens', '', 'Chiffres identiques']);
  assert.equal(c.certUrl('PSA 10', '1234 5678'), 'https://www.psacard.com/cert/12345678'); assert.equal(c.certUrl('CGC 9.5', '1234567890'), 'https://www.cgccards.com/certlookup/1234567890/');
  assert.equal(c.certUrl('PCA 10', '12345678'), null); assert.equal(c.certUrl('PSA 10', 'x"y'), null);
});
test('cartes numérotées : jamais regroupées, suivies à la vente et dans la sauvegarde', () => {
  const b = { ref: 'a', game: 'magic', name: 'E', set: 'M', qty: 1, prices: null, hist: [] }, d = c.emptyDb();
  c.addItem(d.items, { ...b, id: '1', sn: 263, sof: 500, cert: '9', photos: ['p-1'], grade: 'PSA 9' }); c.addItem(d.items, { ...b, id: '2', sn: 12, sof: 500 }); c.addItem(d.items, { ...b, id: '3' }); c.addItem(d.items, { ...b, id: '4' });
  assert.deepEqual(d.items.map(i => i.qty), [1, 1, 2]);
  const r = c.cleanDb(JSON.parse(JSON.stringify({ ...d, items: [{ ...d.items[0], photos: ['p-1', '../x', 5] }, ...d.items.slice(1)] })));
  assert.deepEqual([r.items[0].sn, r.items[0].sof, r.items[0].cert, r.items[0].photos, r.items[2].sn], [263, 500, '9', ['p-1'], null]);
  assert.ok(c.sell(r, '1', 1, 2000, '2027-01-02')); const s = c.cleanDb(JSON.parse(JSON.stringify(r))).sales[0];
  assert.deepEqual([s.sn, s.sof, s.cert, s.photos, s.grade], [263, 500, '9', ['p-1'], 'PSA 9']);
});
test('cote : les ventes avant la tendance, jamais le 1er vendeur', () => {
  const p = x => c.pokemonPrices({ cardmarket: { low: 80, ...x } });
  const a = p({ trend: 399, avg1: 604, avg7: 393, avg30: 450 }); assert.deepEqual(a.normal, { v: 450, cur: 'EUR', src: 'Cardmarket', sales: true }); assert.deepEqual([a.stats.normal.t, a.stats.normal.low], [399, 80]);
  assert.equal(p({ trend: 20, avg1: 9999, avg7: 21, avg30: 19 }).normal.v, 21);
  assert.deepEqual(p({ trend: 20, avg1: 18, avg7: 0, avg30: 19 }).normal, { v: 20, cur: 'EUR', src: 'Cardmarket' }); assert.equal(p({}).normal, null);
  const r = c.cleanDb({ v: 1, items: [{ name: 'A', prices: a }] }).items[0].prices; assert.equal(r.normal.sales, true); assert.equal(r.stats.normal.t, 399);
});
test('serveur : fusion de deux appareils', () => {
  const D = (items, x = {}) => ({ ...c.emptyDb(), items, ...x }), I = (id, x = {}) => ({ id, name: id, qty: 1, folder: 'Ma collection', prices: null, at: 1, hist: [['2027-01-01', 1]], ...x }), ids = d => d.items.map(i => i.id).sort().join();
  const b = D([I('a'), I('b'), I('c')]);
  // suppression ici + prix actualisés là-bas : la carte reste supprimée ; ajouts des deux côtés gardés
  let m = c.merge3(b, D([I('b'), I('c'), I('l')]), D([I('a', { at: 9, prices: { cm: 1 } }), I('b'), I('c'), I('r')])); assert.equal(ids(m), 'b,c,l,r');
  // supprimée là-bas mais modifiée ici : gardée
  m = c.merge3(b, D([I('a', { paid: 5 }), I('b'), I('c')]), D([I('b'), I('c')])); assert.equal(ids(m), 'a,b,c');
  // deux champs différents de la même carte, prix le plus récent
  m = c.merge3(b, D([I('a', { paid: 5, at: 2, hist: [['2027-01-01', 1], ['2027-01-02', 2]] })]), D([I('a', { notes: 'x', at: 3, prices: { cm: 7 }, hist: [['2027-01-01', 1], ['2027-01-03', 3]] })]));
  assert.deepEqual([m.items[0].paid, m.items[0].notes, m.items[0].prices.cm, m.items[0].hist.length], [5, 'x', 7, 3]);
  // première connexion : union, jamais de perte ni de doublon
  const s = { name: 'v', date: '2027-01-01', price: 1, qty: 1 }; m = c.merge3(null, D([I('a')], { sales: [s] }), D([I('a'), I('z')], { sales: [s, { ...s, name: 'w' }] })); assert.equal(ids(m), 'a,z'); assert.equal(m.sales.length, 2);
  // ventes : identiques ajoutées des deux côtés, retrait respecté
  const B = D([], { sales: [s] }); assert.equal(c.merge3(B, D([], { sales: [s, s] }), D([], { sales: [s] })).sales.length, 2); assert.equal(c.merge3(B, D([], { sales: [] }), D([], { sales: [s] })).sales.length, 0);
  // classeur supprimé ici mais encore utilisé là-bas
  const F = D([], { folders: ['A', 'B'] }); m = c.merge3(F, D([], { folders: ['A'] }), D([I('n', { folder: 'B' })], { folders: ['A', 'B'] })); assert.deepEqual(m.folders, ['A', 'B']);
  const g = D([], { cfg: { ...c.CFG, fee: 7 } }); assert.equal(c.merge3(null, D([]), g).cfg.fee, 7);
  const same = c.cleanDb(D([I('a')])); assert.equal(c.canon(c.cleanDb(c.merge3(same, same, same))), c.canon(same));
});
test('serveur : adresse et prix Magic', () => {
  assert.equal(c.serverUrl(' 82.165.1.2 '), 'https://82-165-1-2.sslip.io'); assert.equal(c.serverUrl('https://Cartes.exemple.fr/x'), 'https://cartes.exemple.fr'); for (const t of ['', '1.2.3', '300.1.1.1', 'a b.fr', 'x@y.fr']) assert.equal(c.serverUrl(t), null);
  const p = c.withSales(c.magicPrices({ eur_foil: '1829.81' }, 706609, ['serialized']), [[9999, null, null], [9999, 1786.6, 1944.14, null, 2700]]);
  assert.deepEqual(p.foil, { v: 1944.14, cur: 'EUR', src: 'Cardmarket', sales: true }); assert.deepEqual([p.stats.foil.t, p.stats.foil.low, p.normal, p.serial], [1829.81, 9999, null, true]); assert.equal(c.withSales(p, null), p);
});
