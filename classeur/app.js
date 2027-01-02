import * as C from './calc.js';
import { sources, usdRate, cardmarketSales } from './sources.js';
import { createSync } from './sync.js';

const $ = (s, r = document) => r.querySelector(s), main = $('#main'), sheet = $('#sheet');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const eurF = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const eur = v => v === null || v === undefined ? '—' : eurF.format(v);
const signed = v => (v > 0 ? '▲ +' : v < 0 ? '▼ −' : '') + eurF.format(Math.abs(v));
const cls = v => v > 0 ? 'up' : v < 0 ? 'down' : '';
const date = d => d ? new Date(d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const GAMES = { pokemon: 'Pokémon', magic: 'Magic', onepiece: 'One Piece', autre: 'Autre' };
const CONDS = ['Mint', 'Near Mint', 'Excellent', 'Good', 'Light Played', 'Played', 'Poor'];
const LANGS = { fr: 'Français', en: 'Anglais', ja: 'Japonais', de: 'Allemand', es: 'Espagnol', it: 'Italien', pt: 'Portugais' };
const finName = (g, f) => g === 'pokemon' ? (f === 'foil' ? 'Reverse' : 'Normale / holo') : f === 'foil' ? 'Foil' : 'Normale';

/* ---------- Données : IndexedDB, sur cet appareil seulement ---------- */
let db = C.emptyDb(), idb = null, loaded = false, chain = Promise.resolve();
const open = () => new Promise((ok, ko) => { const r = indexedDB.open('classeur', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const kv = (mode, f) => new Promise((ok, ko) => { const t = idb.transaction('kv', mode), r = f(t.objectStore('kv')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => ko(t.error); });
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('classeur') : null;
function save() {
  C.snapshot(db, C.day());
  const copy = structuredClone(db);
  return chain = chain.then(() => kv('readwrite', s => s.put(copy, 'db'))).then(() => { channel?.postMessage(1); sync.later(); })
    .catch(() => toast('Enregistrement impossible : fais une sauvegarde depuis « Gérer ».'));
}
// Photos : rangées à part, une entrée par photo, pour que la collection reste légère à enregistrer.
const pKey = id => 'photo:' + id;
const putPhotos = l => { if (l.length) chain = chain.then(() => kv('readwrite', s => { let r; for (const [id, b] of l) r = s.put(b, pKey(id)); return r; })); };
const localPhoto = id => kv('readonly', s => s.get(pKey(id)));
const getPhoto = async id => await localPhoto(id) || await sync.photo(id).catch(() => null);
const sync = createSync({
  kv, getDb: () => db, wait: () => chain, localPhoto, putPhoto: (id, b) => kv('readwrite', s => s.put(b, pKey(id))),
  setDb: d => { db = d; C.snapshot(db, C.day()); const copy = structuredClone(db); chain = chain.then(() => kv('readwrite', s => s.put(copy, 'db'))).then(() => channel?.postMessage(1)); if (!sheet.open && !main.contains(document.activeElement?.closest('input,textarea,select'))) render(); },
  onState: () => { const e = $('#srv'); if (e && !e.contains(document.activeElement?.closest('input'))) e.innerHTML = serverBox(); },
});
const ago = t => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `le ${new Date(t).toLocaleDateString('fr-FR')}`; };
function serverBox() {
  const s = sync.state(); if (!s) return `<h2>Mon serveur</h2><p>Relie ton serveur pour sauvegarder ta collection toute seule, la retrouver sur tous tes appareils et voir les ventes Cardmarket.</p><form id="srvf" class="f"><label class="full">Adresse<input id="sv-url" placeholder="82.165.1.2" autocomplete="off" autocapitalize="none" spellcheck="false"></label><label class="full">Code d’accès<input id="sv-code" placeholder="ABCD-EFGH-JKLM-NPQR" autocomplete="off" autocapitalize="characters" spellcheck="false"></label><p class="down full" id="sv-err" role="alert"></p><div class="row full"><button class="b">Relier</button></div></form>`;
  return `<h2>Mon serveur</h2><p role="status">${s.busy ? 'Synchronisation en cours…' : s.error ? `<span class="down">${esc(s.error)}</span> Tes cartes restent enregistrées ici, et partiront au prochain essai.` : s.at ? `Collection sauvegardée ${ago(s.at)}.` : 'Relié.'}</p><p class="dim sm">${esc(s.url.replace('https://', ''))}</p><div class="row"><button class="b" data-a="syncnow" ${s.busy ? 'disabled' : ''}>Synchroniser</button><button class="b alt" data-a="unsync">Délier</button></div>`;
}
// Efface les photos que plus aucune carte ni vente n'utilise. Appelé seulement après un retrait voulu.
function prune() {
  const keep = new Set([...db.items, ...db.sales].flatMap(i => i.photos || []).map(pKey));
  chain = chain.then(() => kv('readonly', s => s.getAllKeys())).then(k => { const l = k.filter(x => String(x).startsWith('photo:') && !keep.has(x)); return l.length ? kv('readwrite', s => { let r; for (const x of l) r = s.delete(x); return r; }) : null; }).catch(() => { });
}
channel && (channel.onmessage = async () => { db = C.withDefaults(await kv('readonly', s => s.get('db')) || db); if (!sheet.open) render(); });

const ui = { view: 'home', folder: '', range: 30, game: '', sort: 'value', find: '', sGame: 'pokemon', lang: 'fr', q: '', results: null, shown: 60, sets: null, set: null, setQ: '', err: '', busy: false, lot: null, addLot: null, sSort: 'num', sRar: '', sOwn: '', sLoad: '', sMain: false, sFin: '', mine: false, sAll: '' };
try { Object.assign(ui, JSON.parse(localStorage.getItem('classeur-ui') || '{}')); } catch { /* préférences illisibles : valeurs par défaut */ }
const saveUi = () => { try { localStorage.setItem('classeur-ui', JSON.stringify({ folder: ui.folder, range: ui.range, sort: ui.sort, sGame: ui.sGame, lang: ui.lang, sMain: ui.sMain, sFin: ui.sFin, mine: ui.mine })); } catch { /* sans gravité */ } };

let tt; const toast = m => { $('#toast').textContent = m; clearTimeout(tt); tt = setTimeout(() => $('#toast').textContent = '', 4200); };

/* ---------- Morceaux d'interface ---------- */
const opts = (o, sel) => Object.entries(o).map(([v, t]) => `<option value="${esc(v)}"${v === String(sel ?? '') ? ' selected' : ''}>${esc(t)}</option>`).join('');
const same = a => Object.fromEntries(a.map(x => [x, x]));
const pic = (c, big, extra = '') => `<span class="pic${c.finish === 'foil' ? ' foil' : ''}"><span class="ph">${esc(c.name)}</span>${(big ? c.big || c.img : c.img) ? `<img src="${esc(big ? c.big || c.img : c.img)}" alt="" loading="lazy" decoding="async">` : ''}${extra}</span>`;
main.addEventListener('error', e => e.target.tagName === 'IMG' && e.target.remove(), true);
sheet.addEventListener('error', e => e.target.tagName === 'IMG' && e.target.remove(), true);
const ICO = {
  x: '<path d="M6 6l12 12M18 6 6 18"/>', scan: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M4 12h16"/>',
  find: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>', sync: '<path d="M20 11a8 8 0 0 0-14.500-3.500L4 9M4 4v5h5M4 13a8 8 0 0 0 14.500 3.500L20 15M20 20v-5h-5"/>',
  gear: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.500"/><circle cx="8" cy="17" r="2.500"/>', plus: '<path d="M12 5v14M5 12h14"/>', back: '<path d="m14 6-6 6 6 6"/>', lot: '<path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"/>', out: '<path d="M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4"/>',
};
const ico = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICO[n]}</svg>`;
const closeBtn = `<button type="button" class="x" data-a="close" aria-label="Fermer">${ico('x')}</button>`;
const scanBtn = `<button class="b sun" data-a="scan">${ico('scan')}Scanner</button>`;
const seg = (act, o, sel) => `<div class="seg">${Object.entries(o).map(([v, t]) => `<button data-a="${act}" data-v="${esc(v)}" aria-pressed="${v === String(sel)}">${esc(t)}</button>`).join('')}</div>`;

const charts = new Map();
const chart = (id, pts) => { charts.set(id, pts); return `<div class="chart" id="${id}"></div>`; };
const ro = new ResizeObserver(es => es.forEach(e => draw(e.target)));
function draw(el) {
  const pts = charts.get(el.id), W = el.clientWidth, H = el.clientHeight;
  if (!pts || !W) return;
  const t = pts.map(p => +new Date(p[0] + 'T12:00')), v = pts.map(p => p[1]), lo = Math.min(...v), hi = Math.max(...v), pad = (hi - lo) * .1 || hi * .1 || 1;
  const a = Math.max(0, lo - pad), b = hi + pad, X = i => 6 + (t[i] - t[0]) / (t.at(-1) - t[0]) * (W - 12), Y = n => H - 24 - (n - a) / (b - a) * (H - 52);
  const last = pts.length - 1, d = pts.map((_, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v[i]).toFixed(1)}`).join('');
  el.innerHTML = `<svg role="img" aria-label="De ${esc(eur(v[0]))} le ${esc(date(pts[0][0]))} à ${esc(eur(v[last]))} le ${esc(date(pts[last][0]))}"><defs><linearGradient id="${el.id}-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".22"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><path d="${d}L${X(last)} ${H - 24}L${X(0)} ${H - 24}Z" fill="url(#${el.id}-g)" stroke="none"/><path d="${d}" stroke-width="2.500"/><circle cx="${X(last)}" cy="${Y(v[last])}" r="4.500" fill="currentColor"/><line class="cur" y1="26" y2="${H - 24}" stroke-width="1" visibility="hidden"/><circle class="dot" r="5" fill="currentColor" visibility="hidden"/><text x="4" y="${H - 4}">${esc(date(pts[0][0]))}</text><text x="${W - 4}" y="${H - 4}" text-anchor="end">${esc(date(pts[last][0]))}</text></svg><div class="tip" hidden></div>`;
  const tip = $('.tip', el), cur = $('.cur', el), dot = $('.dot', el);
  el.onpointermove = e => {
    const x = e.clientX - el.getBoundingClientRect().left; let i = 0;
    for (let k = 1; k <= last; k++) if (Math.abs(X(k) - x) < Math.abs(X(i) - x)) i = k;
    for (const n of [cur, dot]) n.setAttribute('visibility', 'visible');
    cur.setAttribute('x1', X(i)); cur.setAttribute('x2', X(i)); dot.setAttribute('cx', X(i)); dot.setAttribute('cy', Y(v[i]));
    tip.hidden = false; tip.textContent = `${eur(v[i])} · ${date(pts[i][0])}`;
    const half = tip.offsetWidth / 2; tip.style.left = Math.min(W - half, Math.max(half, X(i))) + 'px';
  };
  el.onpointerleave = () => { tip.hidden = true; cur.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); };
}
const mount = root => root.querySelectorAll('.chart').forEach(el => ro.observe(el));

/* ---------- Écrans ---------- */
const inFolder = () => db.items.filter(i => !ui.folder || i.folder === ui.folder);
function home() {
  const all = inFolder(), t = C.totals(all, db);
  const from = new Date(); from.setDate(from.getDate() - ui.range);
  const pts = C.series(db.snaps, ui.folder).filter(p => !+ui.range || p[0] >= C.day(from));
  const by = Object.keys(GAMES).map(g => [g, C.totals(all.filter(i => i.game === g), db)]).filter(x => x[1].count).sort((a, b) => b[1].value - a[1].value);
  const ages = all.filter(i => i.at && i.ref).map(i => i.at), old = ages.length ? Math.min(...ages) : null;
  const top = all.filter(i => i.img).sort((a, b) => (C.unit(b, db) ?? -1) - (C.unit(a, db) ?? -1)).slice(0, 3);
  const money = eur(t.value), ranges = seg('range', { 7: '7 j', 30: '30 j', 365: '1 an', 9999: 'Tout' }, ui.range);
  return `<header class="hero"><div class="w">
  <div class="row sp bar1"><select class="auto" id="folder" aria-label="Classeur affiché">${opts({ '': 'Tous les classeurs', ...same(db.folders) }, ui.folder)}</select>
  <span class="row"><button class="x${ui.busy ? ' spin' : ''}" data-a="refresh" aria-label="${ui.busy ? 'Mise à jour des prix en cours' : 'Actualiser les prix'}" title="Actualiser les prix" ${ui.busy || !db.items.some(i => i.ref) ? 'disabled' : ''}>${ico('sync')}</button><button class="x phone" data-go="more" aria-label="Gérer" title="Gérer">${ico('gear')}</button></span></div>
  <div class="lead${top.length ? '' : ' solo'}"><div><p class="lbl">Valeur de la collection</p><h1 class="total n" style="--len:${money.length}">${money}</h1>
  ${t.gainBase ? `<p class="gain n"><span class="pill">${signed(t.gain)}</span> <b>${t.gain > 0 ? '+' : ''}${(t.gain / t.gainBase * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %</b> sur tes achats</p>` : ''}
  <p class="dim sm n">${t.count > 1 ? t.count + ' cartes et produits' : t.count ? '1 carte ou produit' : 'Rien à compter pour l’instant'}${t.unpriced ? ` · ${t.unpriced} sans prix, non compté${t.unpriced > 1 ? 's' : ''}` : ''}${old ? ` · prix du ${new Date(old).toLocaleDateString('fr-FR')}` : ''}</p></div>
  ${top.length ? `<div class="hand n${top.length}">${top.map(c => `<button data-a="item" data-v="${esc(c.id)}" aria-label="${esc(c.name)}, ${eur(C.unit(c, db))}">${pic(c)}</button>`).join('')}</div>` : ''}</div>
  ${pts.length > 1 ? chart('ch-all', pts) + ranges : all.length ? `<p class="sm first">La courbe démarre demain : un point est gardé chaque jour où tu ouvres l’appli.</p>${Object.keys(db.snaps).length > 1 ? ranges : ''}` : ''}
  </div></header>
  ${!db.items.length ? `<section class="w empty"><div class="fan" aria-hidden="true"><i></i><i></i><i></i></div><h2>Ton classeur est vide</h2><p>Scanne une carte Pokémon, Magic ou One Piece, ou cherche-la par son nom : sa cote se remplit toute seule.</p><div class="row">${scanBtn}<button class="b alt" data-go="search">${ico('find')}Chercher</button><button class="b alt" data-a="manual">${ico('plus')}Ajouter à la main</button><button class="b alt" data-go="lots">${ico('lot')}Évaluer un lot</button></div></section>` : `
  <section class="w sec on-bg stack">
  ${by.length > 1 ? `<div class="games">${by.map(([g, x]) => `<button data-a="only" data-v="${g}" aria-pressed="${ui.game === g}" class="n"><span>${GAMES[g]}</span><b>${eur(x.value)}</b><i><u style="width:${t.value ? x.value / t.value * 100 : 0}%"></u></i><small>${x.count} carte${x.count > 1 ? 's' : ''}</small></button>`).join('')}</div>` : ''}
  <button class="lotlink" data-go="lots">${ico('lot')}<span><b>Évaluer un lot</b><span>${db.lots.length ? `${db.lots.length} lot${db.lots.length > 1 ? 's' : ''} en cours` : 'Scanne un lot avant de l’acheter : net de revente et prix maximum.'}</span></span></button>
  <div class="row sp"><h2>Mes cartes</h2><button class="b alt" data-a="manual">${ico('plus')}Ajouter à la main</button></div>
  <div class="row tools"><span class="sbox">${ico('find')}<input id="find" type="search" placeholder="Filtrer par nom ou extension" aria-label="Filtrer" value="${esc(ui.find)}"></span>
  <select class="auto" id="fgame" aria-label="Jeu">${opts({ '': 'Tous les jeux', ...GAMES, ...(db.items.some(i => i.sn) ? { num: 'Numérotées' } : {}) }, ui.game)}</select>
  <select class="auto" id="fsort" aria-label="Tri">${opts({ value: 'Plus chères', gain: 'Meilleures plus-values', recent: 'Ajouts récents', name: 'Nom' }, ui.sort)}</select></div>
  <div id="list">${list()}</div></section>`}`;
}
function list() {
  const f = ui.find.toLowerCase(), u = i => C.unit(i, db), g = i => u(i) === null || i.paid == null ? -Infinity : (u(i) - i.paid) * i.qty;
  const s = { value: (a, b) => (u(b) ?? -1) - (u(a) ?? -1), gain: (a, b) => g(b) === g(a) ? 0 : g(b) - g(a), recent: (a, b) => (b.date || '').localeCompare(a.date || ''), name: (a, b) => a.name.localeCompare(b.name, 'fr') }[ui.sort];
  const l = inFolder().filter(i => (!ui.game || (ui.game === 'num' ? i.sn : i.game === ui.game)) && (!f || `${i.name} ${i.set} ${i.number} ${C.serialText(i)} ${i.cert || ''}`.toLowerCase().includes(f))).sort(s);
  return l.length ? `<div class="grid">${l.slice(0, ui.shown).map(i => `<button class="it" data-a="item" data-v="${esc(i.id)}">${pic(i, false, i.sn ? `<span class="qty n">${C.serialText(i)}</span>` : i.qty > 1 ? `<span class="qty">×${i.qty}</span>` : '')}<span class="nm">${esc(i.name)}</span><span class="dim sm">${esc([i.set, i.grade || (i.finish === 'foil' ? finName(i.game, 'foil') : '')].filter(Boolean).join(' · '))}</span><span class="foot n"><span class="pr">${u(i) === null ? 'Prix à saisir' : eur(u(i))}</span>${g(i) !== -Infinity ? `<span class="chg ${cls(g(i))}">${signed(g(i))}</span>` : ''}</span></button>`).join('')}</div>${more(l.length)}` : '<p class="dim">Aucune carte ne correspond à ce filtre.</p>';
}
const more = n => n > ui.shown ? `<p style="margin-top:20px"><button class="b alt" data-a="more">Afficher la suite (${n - ui.shown})</button></p>` : '';
const owned = () => { const m = new Map(); for (const i of db.items) if (i.ref) m.set(i.game + i.ref, (m.get(i.game + i.ref) || 0) + i.qty); return m; };
const tile = (c, k, q, sub, miss, f) => { const e = C.setPrice(c, db.rate, f); return `<button class="it${miss && !q ? ' miss' : ''}" data-a="found" data-v="${k}">${pic(c, false, q ? `<span class="qty">×${q}</span>` : '')}<span class="nm">${esc(c.name)}</span><span class="dim sm">${esc(sub.filter(Boolean).join(' · '))}</span>${e !== null ? `<span class="pr n">${eur(e)}</span>` : ''}</button>`; };
const found = cards => { const o = owned(); return `<div class="grid">${cards.slice(0, ui.shown).map((c, k) => tile(c, k, o.get(c.game + c.ref), [c.set, c.number])).join('')}</div>${more(cards.length)}`; };
// Cartes d'une extension : tri, rareté, possédées ou manquantes.
// Finition choisie dans les extensions. One Piece n'en a qu'une.
const fin = () => ui.sGame === 'onepiece' ? '' : ui.sFin;
const ownedIn = f => { const m = new Map(); for (const i of db.items) if (i.ref && (!f || (i.finish || 'normal') === f)) m.set(i.game + i.ref, (m.get(i.game + i.ref) || 0) + i.qty); return m; };
const has = () => { const o = ownedIn(fin()); return c => o.has(c.game + c.ref); };
const pickSet = (cards, set) => { const l = cards.filter(c => C.inFinish(c, fin())); return ui.sMain ? C.mainCards(l, set.official, has()) : l; };
const base = () => pickSet(ui.results, ui.set);
const plural = (n, t) => `${n} ${t}${n > 1 ? 's' : ''}`;
// Derniers coûts calculés, pour les montrer dans la liste des extensions. Se recalculent, donc hors de la sauvegarde.
const costs = (() => { try { return JSON.parse(localStorage.getItem('classeur-sets')) || {}; } catch { return {}; } })();
const costKey = s => `${ui.sGame}/${ui.sGame === 'pokemon' ? ui.lang : ''}/${s.id}/${ui.sMain ? 1 : 0}${fin()}`;
function keepCost(s, t) { if (t.todo) return; costs[costKey(s)] = { n: t.n, tot: t.tot, cost: Math.round(t.cost * 100) / 100, unpriced: t.unpriced, at: C.day() }; try { localStorage.setItem('classeur-sets', JSON.stringify(costs)); } catch { /* sans gravité */ } }
const verPick = () => `<select class="auto" id="sver" aria-label="Versions">${opts({ all: 'Toutes les versions', base: 'Set de base' }, ui.sMain ? 'base' : 'all')}</select>${ui.sGame === 'onepiece' ? '' : `<select class="auto" id="sfin" aria-label="Finition">${opts({ '': 'Foil ou non', normal: ui.sGame === 'pokemon' ? 'Normale / holo' : 'Non foil', foil: ui.sGame === 'pokemon' ? 'Reverse' : 'Foil' }, ui.sFin)}</select>`}`;
const finWord = () => ({ normal: ui.sGame === 'pokemon' ? ' en normale ou holo' : ' non foil', foil: ui.sGame === 'pokemon' ? ' en reverse' : ' en foil' }[fin()] || '');
function setCost() {
  const t = C.completion(base(), has(), db.rate, fin()), m = t.miss.length; if (!t.tot) return `<div class="panel finish"><p>Cette extension n’a aucune carte${finWord()}.</p></div>`; keepCost(ui.set, t);
  if (!m) return `<div class="panel finish"><h2>Extension complète</h2><p>Tu as les ${t.tot} cartes${finWord()}. Bravo !</p></div>`;
  return `<div class="panel finish"><p>Il te manque <b class="n">${plural(m, 'carte')}</b>${finWord()}</p>${t.todo ? `<div class="row"><button class="b sun" data-a="setcost" ${ui.sLoad ? 'disabled' : ''}>${ui.sLoad ? 'Calcul en cours…' : 'Calculer le coût pour la finir'}</button></div>` : `<p class="total n">${eur(t.cost)}</p><p class="dim sm">Coût estimé pour la finir, ${fin() || ui.sGame === 'onepiece' ? 'au prix de la cote' : 'dans la finition la moins chère'} et sans les frais de port.${t.unpriced ? ` ${plural(t.unpriced, 'carte')} sans cote, non comptée${t.unpriced > 1 ? 's' : ''}.` : ''}</p><div class="row"><button class="b" data-a="buylist">Copier la liste d’achat</button></div>`}</div>`;
}
const setHead = () => { const t = C.completion(base(), has(), db.rate); return `<p class="n"><b>${t.n} sur ${t.tot}</b> cartes</p><div class="prog"><i style="width:${t.tot ? t.n / t.tot * 100 : 0}%"></i></div>`; };
const setTools = () => { const r = C.rarities(base()); return `<div class="stack filters">${seg('sown', { '': 'Toutes', yes: 'Possédées', no: 'Manquantes' }, ui.sOwn)}<div class="row tools">${verPick()}${r.length > 1 ? `<select class="auto" id="srar" aria-label="Rareté">${opts({ '': 'Rareté : toutes', ...Object.fromEntries(r.map(x => [x.name, `${x.name} (${x.n})`])) }, ui.sRar)}</select>` : ''}<select class="auto" id="ssort" aria-label="Tri">${opts({ num: 'Par numéro', ...(r.length > 1 ? { rare: 'Plus rares', common: 'Plus communes' } : {}), high: 'Plus chères', low: 'Moins chères' }, ui.sSort)}</select></div></div>`; };
function setGrid() {
  const o = ownedIn(fin()), l = C.arrange(ui.results, { sort: ui.sSort, rarity: ui.sRar, own: ui.sOwn, has: has(), rate: db.rate, only: new Set(base()), fin: fin() });
  return `<p class="dim sm" id="setst" role="status">${ui.sLoad || `${l.length} carte${l.length > 1 ? 's' : ''}`}</p>${l.length ? `<div class="grid">${l.slice(0, ui.shown).map(({ c, k }) => tile(c, k, o.get(c.game + c.ref), [c.number, C.rarityName(c)], ui.sOwn !== 'no', fin())).join('')}</div>${more(l.length)}` : `<p>${ui.sOwn === 'yes' && !ui.sRar ? 'Tu n’as encore aucune carte de cette extension.' : ui.sOwn === 'no' && !ui.sRar ? 'Tu as toutes les cartes de cette extension.' : 'Aucune carte ne correspond à ces filtres.'}</p>`}`;
}
const drawSet = () => { if (ui.view === 'sets' && ui.set && ui.results?.length) { $('#setgrid').innerHTML = setGrid(); $('#setcost').innerHTML = setCost(); } };
// La liste Pokémon arrive sans prix : ils sont demandés carte par carte, seulement quand on trie par prix.
async function setPrices() {
  const cards = ui.results, set = ui.set, todo = base().filter(c => !c.prices); if (ui.sGame !== 'pokemon' || !todo.length || ui.sLoad) return;
  const here = () => ui.set === set && ui.results === cards; let n = 0;
  ui.sLoad = 'Chargement des prix…'; drawSet();
  const { out, err } = await sources.pokemon.refresh(todo, () => { if (!here()) return false; n++; ui.sLoad = `Chargement des prix : ${n} sur ${todo.length}`; if ($('#setst')) $('#setst').textContent = ui.sLoad; });
  for (const c of todo) if (out.has(c.ref)) c.prices = out.get(c.ref);
  if (!here()) return;
  ui.sLoad = ''; drawSet(); if (err) toast(`${todo.length - out.size} prix non chargés. ${err.message}`);
}
const gameBar = () => `<div class="row sp">${seg('sgame', { pokemon: 'Pokémon', magic: 'Magic', onepiece: 'One Piece' }, ui.sGame)}${ui.sGame === 'pokemon' ? `<select class="auto" id="lang" aria-label="Langue des cartes">${opts(LANGS, ui.lang)}</select>` : ''}</div>`;
const state = (wide) => ui.err ? `<p class="down" role="alert">${esc(ui.err)}</p>` : ui.busySearch ? `<p class="sr" role="status">Recherche en cours…</p><div class="${wide ? 'sets' : 'grid'}" aria-hidden="true">${`<span class="sk${wide ? ' wide' : ''}"></span>`.repeat(8)}</div>` : '';
const TRY = { pokemon: ['Dracaufeu', 'Évoli', 'Pikachu', '4/102'], magic: ['Sol Ring', 'Anneau solaire', 'Lightning Bolt'], onepiece: ['Luffy', 'Zoro', 'OP01-001'] };
const HINT = { pokemon: 'dracaufeu, ou 4/102', magic: 'Sol Ring, ou Anneau solaire', onepiece: 'Zoro, ou OP01-001' };
const search = () => `<section class="w sec on-bg stack"><h1>Chercher une carte</h1>${ui.addLot ? `<div class="note row sp"><span>Ajout au lot « ${esc(lotOf(ui.addLot)?.name)} » : touche une carte.</span><button class="b" data-a="lot" data-v="${esc(ui.addLot)}">Retour au lot</button></div>` : ''}${gameBar()}
  <form id="sf" class="row"><span class="sbox big">${ico('find')}<input id="q" type="search" value="${esc(ui.q)}" placeholder="${HINT[ui.sGame]}" aria-label="Nom ou numéro" enterkeyhint="search" autocomplete="off"></span><button class="b">Chercher</button></form>
  ${!ui.results && !ui.busySearch && !ui.err ? `<div class="row chips">${TRY[ui.sGame].map(t => `<button type="button" data-a="try" data-v="${esc(t)}">${esc(t)}</button>`).join('')}</div>
  <button class="promo" data-a="scan"><span class="lens" aria-hidden="true"><i></i><i></i><i></i></span><span><b>Scanne ta carte</b><span>Montre-la à l’appareil photo : elle est reconnue par son image et son numéro.</span></span></button>` : ''}
  ${ui.sGame === 'onepiece' ? '<p class="dim sm">One Piece : noms en anglais, prix TCGplayer convertis en euros.</p>' : ''}
  ${state()}${ui.results ? ui.results.length ? `<p class="${ui.note ? 'note' : 'dim sm'}">${ui.note ? esc(ui.note) : `${ui.results.length} résultat${ui.results.length > 1 ? 's' : ''}`}</p>${found(ui.results)}` : '<div class="stack"><p>Aucune carte trouvée. Essaie un nom plus court ou une autre langue.</p><button class="b alt" data-a="manual">Ajouter à la main</button></div>' : ''}</section>`;
function sets() {
  if (ui.set) {
    const tot = ui.results?.length || 0;
    return `<header class="hero slim"><div class="w"><button class="x" data-a="back" aria-label="Toutes les extensions">${ico('back')}</button><div class="sethead">${ui.set.logo && ui.sGame === 'pokemon' ? `<img src="${esc(ui.set.logo)}" alt="">` : ''}<h1>${esc(ui.set.name)}</h1></div>${tot ? setHead() : ''}</div></header><section class="w sec on-bg stack">${state()}${tot ? `<div id="setcost">${setCost()}</div>${setTools()}<div id="setgrid">${setGrid()}</div>` : ui.results ? '<p>Cette extension n’a pas encore de cartes dans la source.</p>' : ''}</section>`;
  }
  return `<section class="w sec on-bg stack"><h1>Extensions</h1>${gameBar()}<span class="sbox">${ico('find')}<input id="setq" type="search" placeholder="Filtrer les extensions" aria-label="Filtrer les extensions" value="${esc(ui.setQ)}"></span>${state(true)}${ui.sets ? `${seg('smine', { '': 'Toutes', on: 'Commencées' }, ui.mine ? 'on' : '')}<div id="sall">${allBox()}</div><div id="setl">${setList()}</div>` : ''}</section>`;
}
// Cartes différentes possédées par extension. Pokémon : l'identifiant suffit, quelle que soit la langue.
function started() {
  const m = new Map(); for (const i of db.items) if (i.ref && i.game === ui.sGame) { const k = i.game === 'pokemon' ? i.ref.slice(0, i.ref.lastIndexOf('-')) : i.set; m.set(k, (m.get(k) || new Set()).add(i.ref)); }
  return s => m.get(ui.sGame === 'pokemon' ? s.id : s.name)?.size || 0;
}
function setList() {
  const have = started(), f = ui.setQ.toLowerCase();
  let l = (ui.sets || []).map((s, k) => [s, k, have(s)]).filter(([s, , n]) => s.name.toLowerCase().includes(f) && (!ui.mine || n));
  if (ui.mine) l.sort((a, b) => b[2] / (b[0].total || 999) - a[2] / (a[0].total || 999));
  l = l.slice(0, 300);
  if (!l.length) return `<p>${ui.mine && !f ? 'Tu n’as encore aucune carte de ce jeu. Ajoute-en une, ou choisis une extension dans « Toutes ».' : 'Aucune extension ne correspond.'}</p>`;
  const word = s => esc(ui.sGame === 'pokemon' ? s.name.split(/[\s:–-]+/).filter(w => w.length > 2 || /\d/.test(w)).slice(0, 3).map(w => /^\d/.test(w) ? w : w[0]).join('').toUpperCase() : String(s.id).toUpperCase());
  return `<div class="sets">${l.map(([s, k, n]) => { const t = costs[costKey(s)], fresh = t && (n || !t.n); return `<button data-a="set" data-v="${k}"><span class="logo ${ui.sGame}">${s.logo ? `<img src="${esc(s.logo)}" alt="" loading="lazy" decoding="async">` : ''}<span>${word(s)}</span></span><b>${esc(s.name)}</b><small class="n">${n ? `${n}${s.total ? ` sur ${s.total}` : ''} dans ta collection` : s.total ? s.total + ' cartes' : ''}</small>${n && s.total ? `<i><u style="width:${Math.min(100, n / s.total * 100)}%"></u></i>` : ''}${fresh ? `<span class="chg n${t.tot === t.n ? ' up' : ''}">${t.tot === t.n ? 'Complète' : `${eur(t.cost)} pour la finir`}</span>` : ''}</button>`; }).join('')}</div>`;
}
// Calcule le coût de toutes les extensions commencées du jeu, l'une après l'autre. Quitter l'écran arrête le calcul.
async function allCosts() {
  const have = started(), l = (ui.sets || []).filter(have), me = token, game = ui.sGame, here = () => me === token && ui.view === 'sets' && !ui.set; if (!l.length || ui.sAll) return;
  const say = t => { ui.sAll = t; if (here() && $('#sall')) $('#sall').innerHTML = allBox(); }; let bad = 0;
  for (const [k, s] of l.entries()) {
    say(`${k + 1} sur ${l.length} : ${s.name}`);
    try {
      let cards = await sources[game].setCards(s.id, ui.lang); if (!here()) break; cards = pickSet(cards, s);
      const t0 = cards.filter(c => !c.prices && !has()(c));
      if (t0.length) { const { out, err } = await sources[game].refresh(t0, () => here()); for (const c of t0) if (out.has(c.ref)) c.prices = out.get(c.ref); if (err) bad++; }
      if (!here()) break; if (cards.length) keepCost(s, C.completion(cards, has(), db.rate, fin()));
      $('#setl').innerHTML = setList();
    } catch { bad++; }
  }
  say(''); if (here()) toast(bad ? `Calcul terminé, mais ${plural(bad, 'extension')} à refaire : la source n’a pas tout donné.` : 'Coûts à jour.');
}
const allBox = () => ui.sAll ? `<p class="note" role="status">Calcul ${esc(ui.sAll)}</p>` : ui.mine && (ui.sets || []).some(started()) ? `<div class="stack"><div class="row tools">${verPick()}</div><div class="row"><button class="b sun" data-a="allcosts">Calculer le coût de toutes</button></div></div>` : '';
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* ancien navigateur : sélection à la main */ }
  const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* refusé */ } t.remove(); return ok;
}
const wishes = () => `<section class="w sec stack on-bg"><h1>Envies</h1>${db.wishes.length ? `<div class="grid">${db.wishes.map(w => { const u = C.unit(w, db), hit = u !== null && w.target != null && u <= w.target; return `<button class="it" data-a="wish" data-v="${esc(w.id)}">${pic(w)}<span class="nm">${esc(w.name)}</span><span class="dim sm">${esc(w.set)}</span><span class="foot n"><span class="pr">${eur(u)}</span></span>${w.target != null ? `<span class="chg n ${hit ? 'up' : ''}">${hit ? '✓ Sous ton prix cible' : 'Cible'} ${eur(w.target)}</span>` : ''}</button>`; }).join('')}</div>` : '<div class="empty"><div class="fan" aria-hidden="true"><i></i><i></i><i></i></div><h2>Aucune envie pour l’instant</h2><p>Ajoute une carte à tes envies depuis la recherche et fixe un prix cible : elle sera signalée ici quand la cote passe dessous.</p><button class="b" data-go="search">Chercher une carte</button></div>'}</section>`;
const lotOf = id => db.lots.find(l => l.id === id);
const VERDICT = { buy: ['up', 'Acheter'], deal: ['', 'Négocier'], pass: ['down', 'Passer'] };
function lots() {
  const lot = lotOf(ui.lot);
  if (!lot) return `<section class="w sec stack on-bg"><div class="row sp"><h1>Évaluer un lot</h1><button class="b sun" data-a="newlot">${ico('plus')}Nouveau lot</button></div>${db.lots.length ? `<div class="sets">${db.lots.map(l => { const t = C.lotStats(l, db), v = VERDICT[t.verdict]; return `<button data-a="lot" data-v="${esc(l.id)}"><span class="lotthumb">${t.lines.filter(x => x.it.img).slice(0, 3).map(x => pic(x.it)).join('') || ico('lot')}</span><b>${esc(l.name)}</b><small class="n">${t.count} carte${t.count > 1 ? 's' : ''} · cote ${eur(t.value)}</small>${v ? `<small><span class="chg ${v[0]}">${v[1]}</span></small>` : ''}</button>`; }).join('')}</div>` : `<div class="empty"><div class="fan" aria-hidden="true"><i></i><i></i><i></i></div><h2>Un lot en vue ?</h2><p>Scanne ses cartes à la suite, sans toucher à ta collection. Tu verras ce qu’il vaut, ce qu’il te rapporterait net et jusqu’où monter.</p><button class="b sun" data-a="newlot">${ico('plus')}Nouveau lot</button></div>`}</section>`;
  const g = db.cfg;
  return `<header class="hero slim"><div class="w"><div class="row sp"><button class="x" data-a="lot" data-v="" aria-label="Tous les lots">${ico('back')}</button><button class="x" data-go="more" aria-label="Réglages de revente" title="Réglages de revente">${ico('gear')}</button></div>
  <input id="lotname" class="ttl" maxlength="80" aria-label="Nom du lot" value="${esc(lot.name)}"><div id="lothead">${lotHead(lot)}</div></div></header>
  <section class="w sec stack on-bg"><div class="row lotbar"><button class="b sun" data-a="scan">${ico('scan')}Scanner à la suite</button><button class="b alt" data-a="lotfind">${ico('find')}Chercher</button><label class="cnd">État par défaut<select id="lotcond">${opts(same(CONDS), lot.cond)}</select></label></div>
  <div id="lotlines">${lotLines(lot)}</div>
  <form id="lf" class="row manual"><input id="l-name" maxlength="200" aria-label="Carte ou produit à ajouter à la main" placeholder="Ajouter à la main : nom"><input id="l-val" inputmode="decimal" aria-label="Valeur unitaire" placeholder="Valeur €"><button class="b alt">${ico('plus')}Ajouter</button></form>
  <div class="panel stack"><h2>Conclure</h2><div class="row"><button class="b" data-a="buy" ${lot.lines.length ? '' : 'disabled'}>J’ai acheté ce lot</button><button class="b alt" data-a="lotcsv" ${lot.lines.length ? '' : 'disabled'}>Exporter en CSV</button><button class="b bad" data-a="rmlot">Supprimer le lot</button></div>
  <p class="dim sm">Calcul : à l’unité dès ${eur(g.min)} (décote ${nb(g.quick)} % pour vendre vite, commission ${nb(g.fee)} %, ${eur(g.ship)} de frais par carte), le reste en vrac à ${eur(g.bulk)}. Marge visée : ${nb(g.margin)} %. Le port que tu paies à l’achat est à inclure dans le prix demandé.</p></div></section>`;
}
const nb = v => Number(v).toLocaleString('fr-FR');
function lotHead(lot) {
  const t = C.lotStats(lot, db), v = VERDICT[t.verdict];
  return `<div class="lotnums n"><div><span>Cote totale</span><b>${eur(t.value)}</b></div><div><span>Net de revente</span><b>${eur(t.net)}</b></div><div><span>Prix maximum</span><b>${eur(t.max)}</b></div></div>
  <div class="askbox"><label>Prix demandé, port compris<input id="ask" inputmode="decimal" placeholder="€" autocomplete="off" value="${lot.ask == null ? '' : String(lot.ask).replace('.', ',')}"></label><div id="verdict">${verdict(t, v, lot)}</div></div>
  <p class="sm n">${t.count} carte${t.count > 1 ? 's' : ''} : ${t.singles} à l’unité, ${t.bulk} en vrac${t.unpriced ? `, ${t.unpriced} sans cote (non comptée${t.unpriced > 1 ? 's' : ''})` : ''}${t.top5 ? ` · les 5 premières lignes font ${Math.round(t.top5 * 100)} % de la valeur` : ''}</p>`;
}
const verdict = (t, v, lot) => !v ? '<p>Saisis le prix demandé pour savoir s’il faut acheter.</p>' : `<p><b class="vd">${t.verdict === 'buy' ? 'Acheter' : t.verdict === 'deal' ? `Négocier à ${eur(t.max)}` : `Passer, sauf à ${eur(t.max)}`}</b><span class="n">${t.gain >= 0 ? 'Marge estimée' : 'Perte estimée'} : ${signed(t.gain)}${lot.ask > 0 ? ` (${Math.round(t.gain / lot.ask * 100)} %)` : ''}</span></p>`;
const lotLines = lot => lot.lines.length ? C.lotStats(lot, db).lines.map(({ it, u, net, single }) => `<div class="ll"><span class="th">${pic(it)}</span><div><b>${esc(it.name)}</b><span class="dim sm">${esc([it.set, it.number].filter(Boolean).join(' · '))}</span><span class="foot n"><span class="pr">${u === null ? 'Sans cote' : eur(u)}</span>${u === null ? '' : `<span class="chg">${single ? `À l’unité · net ${eur(net)}` : 'Vrac'}</span>`}${C.cardmarketUrl(it) ? `<a class="chg" target="_blank" rel="noopener noreferrer" href="${esc(C.cardmarketUrl(it))}">Cardmarket</a>` : ''}</span>
  <span class="row ctrl">${it.ref ? `<select data-l="cond" data-id="${esc(it.id)}" aria-label="État">${opts(same(CONDS), it.cond)}</select>${it.game === 'onepiece' ? '' : `<select data-l="finish" data-id="${esc(it.id)}" aria-label="Finition">${opts({ normal: it.game === 'pokemon' ? 'Normale' : 'Normale', foil: finName(it.game, 'foil') }, it.finish)}</select>`}` : ''}<span class="step"><button data-a="lq" data-v="-${esc(it.id)}" aria-label="Retirer une carte">−</button><b class="n">${it.qty}</b><button data-a="lq" data-v="+${esc(it.id)}" aria-label="Ajouter une carte">+</button></span></span></div></div>`).join('') : '<p class="dim">Le lot est vide. Scanne les cartes l’une après l’autre, ou cherche-les.</p>';
function drawLot() { const l = lotOf(ui.lot); if (ui.view !== 'lots' || !l) return; $('#lothead').innerHTML = lotHead(l); $('#lotlines').innerHTML = lotLines(l); main.querySelectorAll('[data-a=buy],[data-a=lotcsv]').forEach(b => b.disabled = !l.lines.length); }
async function toLot(id, c) {
  if (!c.prices) { const d = await sources[c.game].card(c.ref, c.api); if (d) c = { ...c, prices: d.prices, rarity: d.rarity }; }
  const lot = lotOf(id); if (!lot) throw new Error('Ce lot n’existe plus.');
  const p = c.prices || {}, it = C.addLine(lot, { id: crypto.randomUUID(), kind: 'card', game: c.game, ref: c.ref, api: c.api, lang: c.game === 'pokemon' ? c.api : c.game === 'onepiece' ? 'en' : 'fr', name: c.name, set: c.set, number: c.number, rarity: c.rarity || '', img: c.img, big: c.big, prices: c.prices || null, finish: c.finishes || (!p.normal && p.foil ? 'foil' : 'normal'), cond: lot.cond, grade: '', qty: 1, paid: null, manual: null, at: Date.now(), hist: [] });
  save(); drawLot(); return `✓ ${c.name} · ${eur(C.unit(it, db))}${it.qty > 1 ? ` (×${it.qty})` : ''}. Total : ${eur(C.lotStats(lot, db).value)}`;
}

const moreView = () => `<div class="w sec manage"><h1>Gérer</h1><section class="panel stack"><h2>Classeurs</h2>${db.folders.map((f, k) => `<div class="line"><b>${esc(f)}</b><span class="row"><button class="b alt" data-a="ren" data-v="${k}">Renommer</button>${db.folders.length > 1 && !db.items.some(i => i.folder === f) ? `<button class="b bad" data-a="rmf" data-v="${k}">Supprimer</button>` : ''}</span></div>`).join('')}
  <form id="ff" class="row"><input id="newf" style="flex:1" maxlength="60" required placeholder="Nom du nouveau classeur" aria-label="Nom du nouveau classeur"><button class="b">Créer</button></form></section>
  <section class="panel stack"><h2>Ventes</h2>${db.sales.length ? `<p>Résultat réalisé, frais déduits : <b class="n ${cls(C.realised(db.sales))}">${signed(C.realised(db.sales))}</b></p>${db.sales.map((s, k) => [s, k]).reverse().slice(0, 100).map(([s, k]) => `<div class="line"><span><b>${esc(s.name)}</b> ${s.sn ? C.serialText(s) : `×${s.qty}`}<br><span class="dim sm">${esc(s.set)} · ${esc(date(s.date))}</span></span><span class="row n"><span>${eur(s.price * s.qty)}${s.fees ? `<br><span class="dim sm">net ${eur(s.price * s.qty - s.fees)}</span>` : ''}</span>${s.photos?.length ? `<button class="b alt" data-a="salepics" data-v="${k}">Photos</button>` : ''}<button class="b bad" data-a="rms" data-v="${k}">Retirer</button></span></div>`).join('')}` : '<p class="dim">Quand tu vends une carte depuis sa fiche, la vente s’inscrit ici.</p>'}</section>
  <section class="panel stack" id="srv">${serverBox()}</section>
  <section class="panel stack"><h2>Sauvegarde</h2><p>${sync.state() ? 'Ton serveur garde déjà ta collection et une copie par jour. Tu peux aussi en télécharger une ici.' : 'Ta collection est enregistrée sur cet appareil uniquement. Télécharge une sauvegarde de temps en temps, ou pour passer sur un autre appareil.'}</p><div class="row"><button class="b" data-a="json">Télécharger la sauvegarde</button><label class="b alt" style="display:inline-grid;place-items:center;font-size:16px;cursor:pointer">Restaurer<input id="imp" type="file" accept=".json,application/json" style="position:absolute;width:1px;height:1px;min-height:0;opacity:0;padding:0"></label><button class="b alt" data-a="csv">Exporter en CSV</button></div></section>
  <section class="panel stack"><h2>Revente et marge</h2><div class="f">${[['fee', 'Commission (%)'], ['ship', 'Frais par vente (€)'], ['min', 'Vendre à l’unité dès (€)'], ['bulk', 'Prix du vrac par carte (€)'], ['quick', 'Décote vente rapide (%)'], ['margin', 'Marge visée sur un lot (%)']].map(([k, t]) => `<label>${t}<input data-cfg="${k}" id="c-${k}" inputmode="decimal" value="${esc(String(db.cfg[k]).replace('.', ','))}"></label>`).join('')}</div><p class="dim sm">La commission Cardmarket est d’environ 5 % : vérifie le taux de ton compte. Les frais par vente sont ceux que tu paies toi-même (enveloppe, pochette, port non remboursé).</p></section>
  <section class="panel stack"><h2>Décote selon l’état</h2><p class="sm">Part de la cote retenue pour chaque état, en %. Un prix manuel n’est jamais modifié.</p><div class="f">${CONDS.map((k, i) => `<label>${k}<input data-cond="${k}" id="w-${i}" inputmode="decimal" value="${esc(String(db.cfg.cond[k]).replace('.', ','))}"></label>`).join('')}</div></section>
  <section class="panel stack"><h2>Prix</h2><label style="max-width:260px">1 dollar vaut (en euros)<input id="rate" inputmode="decimal" value="${esc(String(db.rate).replace('.', ','))}"></label><p class="dim sm">${db.rateAt ? `Taux mis à jour le ${date(db.rateAt)}.` : 'Taux approximatif, il se met à jour avec les prix.'}</p>
  <p class="sm">Pokémon : cote des dernières ventes Cardmarket, fournies par TCGdex. C’est la valeur du milieu entre le dernier jour de vente et les moyennes sur 7 et 30 jours ; s’il en manque une, la tendance la remplace. Magic : ${sync.state() ? 'même calcul, avec le fichier de nuit de Cardmarket lu par ton serveur' : 'tendance Cardmarket, fournie par Scryfall'}. Le prix du 1er vendeur est affiché à titre d’information et ne compte pas dans la valeur. One Piece : prix de marché TCGplayer, fourni par OPTCG API. La cote ne tient pas compte de la langue ; l’état est pris en compte par les décotes ci-dessus. Ajuste avec un prix manuel si besoin.</p><p class="dim sm">Application de fan, sans lien avec les éditeurs de ces jeux ni avec Cardmarket ou TCGplayer.</p></section></div>`;

const VIEWS = { lots, home, search, sets, wishes, more: moreView };
function render() {
  if (ui.folder && !db.folders.includes(ui.folder)) ui.folder = '';
  main.innerHTML = VIEWS[ui.view]();
  document.querySelectorAll('#nav button').forEach(b => b.dataset.go === ui.view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  mount(main);
  $('meta[name=theme-color]').content = ui.view === 'home' || ui.set || ui.view === 'lots' && ui.lot ? '#ffd02b' : getComputedStyle(document.body).backgroundColor;
}
let token = 0;
async function load(fn) {
  const me = ++token; ui.err = ''; ui.results = null; ui.busySearch = true; render();
  try { const r = await fn(); if (me !== token) return; r(); } catch (e) { if (me !== token) return; ui.err = e.message; }
  ui.busySearch = false; render();
}
const loadSets = () => { ui.sets = null; return load(async () => { const s = await sources[ui.sGame].sets(ui.lang); return () => { ui.sets = s; if (!s.length) ui.err = 'Aucune extension disponible dans cette langue.'; }; }); };
function go(v) { token++; if (!['search', 'sets'].includes(v)) ui.addLot = null; if (v === 'lots') ui.lot = null; Object.assign(ui, { view: v, note: '', results: null, set: null, err: '', busySearch: false, shown: 60 }); v === 'sets' ? loadSets() : render(); scrollTo(0, 0); main.classList.remove('in'); void main.offsetWidth; main.classList.add('in'); if (v === 'search') $('#q').focus({ preventScroll: true }); }

/* ---------- Fiches ---------- */
let cur = null, mode = '';
const statsOf = c => c.prices?.stats?.[c.finish || 'normal'] || C.readSales(c.log?.[c.finish === 'foil' ? 1 : 0])?.stats;
const facts = c => { const s = statsOf(c); return s && [s.t, s.d1, s.d7, s.d30].some(x => x != null) ? `<div class="facts n">${[['Tendance', s.t], ['Moy. 1 j', s.d1], ['Moy. 7 j', s.d7], ['Moy. 30 j', s.d30]].filter(x => x[1] !== undefined).map(([a, b]) => `<span class="sm">${a}<b>${eur(b)}</b></span>`).join('')}</div>` : ''; };
// Prix d'entrée sur Cardmarket : affiché à côté de la cote, jamais compté dans la valeur.
const firstAsk = c => { const v = statsOf(c)?.low; return v ? `<p class="n"><b>${eur(v)}</b></p><p class="dim sm">1er vendeur Cardmarket, tous états et langues</p>` : ''; };
const field = (id, t, v, x = '') => `<label>${t}<input id="${id}" value="${esc(v ?? '')}" ${x}></label>`;
const money = (id, t, v) => field(id, t, v == null ? '' : String(v).replace('.', ','), 'inputmode="decimal" placeholder="€" autocomplete="off"');
// Trois dernières ventes Cardmarket connues pour cette finition.
function soldBox(c) {
  if (c.game === 'onepiece' || !c.prices || c.log === undefined) return '';
  const l = C.readSales(c.log?.[c.finish === 'foil' ? 1 : 0])?.sales || [];
  return `<div class="soldbox"><h3>Dernières ventes Cardmarket</h3>${l.length ? `<ol>${l.map((s, k) => `<li class="n"><b>${eur(s.price)}</b><span class="dim sm">${s.date ? esc(date(s.date)) : k ? 'Plus ancienne' : 'Dernière vente, date inconnue'}</span></li>`).join('')}</ol><p class="dim sm">Prix moyen du jour de vente, tous états confondus.${l.length < 3 ? ' Les prochaines ventes s’ajouteront ici, avec leur date.' : ''}</p>` : '<p class="dim sm">Aucune vente connue pour cette finition.</p>'}</div>`;
}
// Ventes eBay et TCGplayer, à la demande. web : état du bloc pour la fiche ouverte.
let web = null;
const WEB = { ebay: 'eBay', tcg: 'TCGplayer', alt: 'Toutes les maisons (Alt)', goldin: 'Goldin', fanatics: 'Fanatics Collect', pristine: 'Pristine Auction', myslabs: 'MySlabs' }, HOUSE = ['alt', 'goldin', 'fanatics', 'pristine', 'myslabs'];
const webName = s => s === 'alt' ? 'Alt' : WEB[s];
// Un serveur installé avant les enchères ne connaît pas ces sources.
const webErr = (e, src) => HOUSE.includes(src) && e.code === 'params' && /^Écris/.test(e.message) && web?.q[src].trim() ? { code: 'old', message: 'Ton serveur a besoin d’une mise à jour pour les enchères.' } : e;
const rowsOf = c => C.webRows(web.res[web.src], live(c), web.src, web.q[web.src]);
const sorted = c => C.sortSales(rowsOf(c), live(c), web.src);
const webLi = (x, r) => `<li><span class="n"><b>${eur(x.price * db.rate)}</b><span class="dim sm">${esc(date(x.date))}${x.qty > 1 ? ` · moyenne de ${x.qty}` : ''}${x.why ? ` · ${esc(x.why)}` : ''}</span></span>${x.id || x.url ? `<a class="sm" href="${x.id ? `https://www.ebay.com/itm/${x.id}` : esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title || 'Voir l’annonce')}</a>` : `<span class="sm">${esc(x.title)}</span>`}</li>`;
const webAsk = (c, src, q) => { const w = C.webQuery(live(c), src); return w && (q === undefined || w.id ? w : { ...w, q }); };
const live = c => ({ ...c, grade: $('#i-grade')?.value.trim() ?? c.grade, finish: $('#i-fin')?.value || c.finish });
function webBox(c) {
  if (!web) return '';
  const s = web.src, r = web.res[s], l = rowsOf(c), cut = (r?.rows.length || 0) - l.length, tcg = C.webQuery(live(c), 'tcg'), e = web.err, { sure, maybe } = sorted(c), wide = r && s === 'ebay' && c.game === 'magic' && !c.prices?.serial && !web.wide && sure.length < 3, id = C.webQuery(live(c), s)?.id;
  const help = { nokey: 'Il manque la clé CompSniper sur ton serveur. Connecte-toi dessus et tape : classeur-cle', badkey: 'Connecte-toi à ton serveur et tape : classeur-cle', old: 'Connecte-toi dessus et relance la commande d’installation.' }[e?.code] || '';
  return `<div class="soldbox web"><h3>Ventes une par une</h3><label>Où chercher<select id="websrc">${opts(Object.fromEntries(Object.entries(WEB).filter(([k]) => k !== 'tcg' || tcg)), s)}</select></label>${id ? '' : `<label>Recherche ${webName(s)}<input id="webq" value="${esc(web.q[s])}" maxlength="200" enterkeyhint="search" autocomplete="off"></label>`}
  ${l.length ? `${(s === 'tcg' || s === 'alt') && r.name ? `<p class="sm"><b>${esc(r.name)}</b>${r.set ? ` · ${esc(r.set)}` : ''}</p>` : ''}${sure.length ? `<ul>${sure.slice(0, web.all ? 20 : 3).map(webLi).join('')}</ul>` : '<p>Aucune vente sûre : aucun titre ne confirme que c’est exactement ta carte.</p>'}${maybe.length ? `<details ${web.more ? 'open' : ''}><summary data-a="webmore">Peut-être une autre version (${maybe.length})</summary><ul>${maybe.slice(0, 20).map(webLi).join('')}</ul></details>` : ''}` : r ? `<p>Aucune vente trouvée${s === 'ebay' ? ' en 3 ans. Essaie avec moins de mots.' : s === 'tcg' ? ' pour cette finition.' : ' pour cette carte. Seules les cartes chères passent aux enchères.'}</p>` : ''}
  ${e ? `<p class="down sm" role="alert">${esc(e.message)} ${esc(help)}</p>` : ''}
  <div class="row"><button type="button" class="b${r ? ' alt' : ''}" data-a="webgo" ${web.busy ? 'disabled' : ''}>${web.busy ? 'Recherche…' : r ? 'Actualiser' : `Chercher sur ${webName(s)}`}</button>${wide ? '<button type="button" class="b alt" data-a="webwide">Chercher sans l’édition</button>' : ''}${sure.length > 3 && !web.all ? `<button type="button" class="b alt" data-a="weball">Voir ${Math.min(20, sure.length)} ventes</button>` : ''}${l.length && $('#i-manual') ? '<button type="button" class="b alt" data-a="webuse">Mettre en prix manuel</button>' : ''}</div>
  ${wide ? '<p class="dim sm">Peu de ventes sûres. Certains vendeurs n’écrivent pas le nom complet de l’édition : une recherche plus large peut en trouver d’autres, pour 1 recherche de ton quota.</p>' : ''}<p class="dim sm">${r ? `${r.at ? `Cherché ${ago(r.at)}. ` : ''}${s === 'alt' ? 'Ventes relevées par Alt sur eBay, Goldin, Heritage, Fanatics et d’autres. Vérifie que la carte trouvée est bien la tienne. Prix convertis' : HOUSE.includes(s) ? 'Prix payé, frais d’acheteur compris, converti' : 'Prix hors port, convertis'} du dollar au taux du jour.${cut && s !== 'tcg' ? ` ${plural(cut, 'résultat')} d’une autre carte ${cut > 1 ? 'écartés' : 'écarté'}.` : ''}${s === 'alt' ? ' ' : s === 'ebay' && !r.clean ? ' Vérifie les titres : le tri automatique n’a pas répondu.' : ' Vérifie les titres, une autre version peut s’y glisser.'} ` : ''}${web.left != null ? `Il te reste ${web.left} recherche${web.left > 1 ? 's' : ''}.` : 'Chaque recherche compte dans ton quota CompSniper.'}</p></div>`;
}
const drawWeb = () => { if (cur && $('#web')) $('#web').innerHTML = webBox(cur); };
async function webSaved(src) {
  const w = web, c = cur, q = webAsk(c, src, w.q[src]); if (!q) return;
  try { const r = await sync.web({ ...q, saved: true }); if (web !== w || w.busy) return; w.res[src] = r.found ? r : null; w.err = r.key ? null : { code: 'nokey', message: '' }; } catch (e) { if (web !== w) return; w.err = webErr(e, src); }
  drawWeb();
}
function startWeb(c) { web = sync.state() && c.game !== 'autre' ? { src: 'ebay', q: Object.fromEntries(Object.keys(WEB).map(k => [k, webAsk(c, k)?.q || ''])), res: {}, err: null, busy: false, all: false, left: null } : null; drawWeb(); if (web) webSaved('ebay'); }
// Gradation ou finition changée : la recherche proposée suit, sauf si elle a été réécrite à la main.
function webFollow() { if (!web || web.busy || web.own) return; const c = web.en ? { ...cur, name: web.en } : cur, q = Object.fromEntries(Object.keys(WEB).map(k => [k, webAsk(HOUSE.includes(k) ? c : cur, k)?.q || ''])); if (JSON.stringify(q) !== JSON.stringify(web.q) || web.src === 'tcg') { for (const k in q) if (q[k] !== web.q[k]) delete web.res[k]; web.q = q; drawWeb(); clearTimeout(web.t); web.t = setTimeout(() => web && webSaved(web.src), 600); } }
async function loadSold(c) {
  if (c.log !== undefined || c.game === 'onepiece' || !c.prices?.cm) return;
  let log; try { log = await cardmarketSales(c.prices.cm); } catch { return; } // hors ligne : la fiche reste complète sans ce bloc
  if (cur !== c) return; c.log = log; livePrice();
}
const mine = c => { const l = db.sales.filter(s => s.ref && s.ref === c.ref).slice(-4).reverse(); return l.length ? `<div class="facts one n"><span class="sm">Tes ventes de cette carte</span>${l.map(s => `<b>${eur(s.price)} <small>${s.sn ? C.serialText(s) + ' · ' : ''}${esc(date(s.date))}${s.qty > 1 ? ` · ×${s.qty}` : ''}</small></b>`).join('')}</div>` : ''; };
// Plaque de l'exemplaire, mise à jour pendant la saisie.
function plate(c) {
  if (!c.sn) return '';
  const n = C.serialNote(c.sn, c.sof), u = C.certUrl(c.grade, c.cert);
  return `<div class="plate"><p>Ton exemplaire</p><p class="num n"><b>${c.sn}</b>${c.sof ? `<span>sur ${c.sof}</span>` : ''}</p>${n || c.grade || c.cert ? `<p class="tags">${n ? `<span>${n}</span>` : ''}${c.grade ? `<span>${esc(c.grade)}</span>` : ''}${c.cert ? u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">Certificat ${esc(c.cert)}${ico('out')}</a>` : `<span>Certificat ${esc(c.cert)}</span>` : ''}</p>` : ''}</div>`;
}
const livePlate = () => { const s = C.parseSerial($('#i-sn').value) || {}; $('#plate').innerHTML = plate({ ...s, grade: $('#i-grade').value.trim(), cert: $('#i-cert').value.trim() }); };
// Photos de la fiche ouverte : { id, blob, url, isNew }. Écrites seulement à l'enregistrement.
let pics = [];
const picStrip = () => `${pics.map((p, k) => p.url ? `<button type="button" data-a="pic" data-v="${k}" aria-label="Voir la photo ${k + 1}"><img src="${p.url}" alt=""></button>` : '<span></span>').join('')}${pics.length < C.PHOTOS ? `<label class="addpic">${ico('plus')}<span>${pics.length ? 'Ajouter' : 'Ajouter une photo'}</span><input id="i-pics" type="file" accept="image/*" multiple></label>` : ''}`;
const drawPics = () => { if ($('#pics')) $('#pics').innerHTML = picStrip(); };
const freePics = () => { pics.forEach(p => p.url && URL.revokeObjectURL(p.url)); pics = []; };
async function fillPics(l) {
  for (const p of l) { try { p.blob = await getPhoto(p.id); } catch { continue; } if (p.blob) p.url = URL.createObjectURL(p.blob); else p.gone = true; }
  if (pics !== l) { l.forEach(p => p.url && URL.revokeObjectURL(p.url)); return false; }
  for (let k = l.length; k--;) if (l[k].gone) l.splice(k, 1); return true;
}
async function addPics(files) {
  const c = cur, l = pics; let bad = 0, over = 0;
  for (const f of files) {
    if (l.length >= C.PHOTOS) { over++; continue; }
    try {
      const b = await createImageBitmap(f, { imageOrientation: 'from-image' }), k = Math.min(1, 1600 / Math.max(b.width, b.height)), v = document.createElement('canvas'); v.width = Math.round(b.width * k); v.height = Math.round(b.height * k);
      v.getContext('2d').drawImage(b, 0, 0, v.width, v.height); b.close(); const blob = await new Promise(ok => v.toBlob(ok, 'image/jpeg', .85)); if (!blob) throw 0;
      if (cur !== c || pics !== l) return; l.push({ id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob), isNew: true }); drawPics();
    } catch { bad++; }
  }
  if (bad) toast('Une photo n’a pas pu être lue. Essaie en JPEG ou en PNG.'); else if (over) toast(`${C.PHOTOS} photos au maximum par carte.`);
}
const view = $('#view');
function showPics(l, at, edit, name) {
  view.innerHTML = `<div class="vw">${closeBtn.replace('"close"', '"vclose"')}${l.map((p, k) => `<figure><img src="${p.url}" alt="Photo ${k + 1} de ${esc(name)}"><figcaption class="row"><button type="button" class="b alt" data-a="vsave" data-v="${k}">Télécharger</button>${edit ? `<button type="button" class="b bad" data-a="vdel" data-v="${k}">Retirer</button>` : ''}</figcaption></figure>`).join('')}</div>`;
  view.pics = l; view.label = name; if (!view.open) view.showModal(); view.querySelectorAll('figure')[at]?.scrollIntoView();
}
view.addEventListener('close', () => { if (view.own) view.pics.forEach(p => p.url && URL.revokeObjectURL(p.url)); view.own = false; view.innerHTML = ''; });
function openSheet(c, m) {
  freePics(); pics = (m === 'edit' && c.photos || []).map(id => ({ id })); if (pics.length) fillPics(pics).then(ok => ok && drawPics());
  cur = c; mode = m;
  const man = !c.ref, u = C.unit({ ...c, grade: c.grade || '' }, db), q = c.prices?.[c.finish || 'normal'], ed = m === 'edit', wish = m === 'wish';
  const art = c.big || c.img;
  sheet.innerHTML = `<form class="sheet${man ? ' plain' : ''}" id="cf" novalidate>${closeBtn}
  ${man ? '' : `<div class="stage">${art ? `<img class="glow" src="${esc(art)}" alt="">` : ''}<div class="tilt">${pic(c, true)}<span class="shine" aria-hidden="true"></span></div></div>`}<div class="stack on-bg body">
  <div><h2 id="sheet-t">${esc(c.name || 'Ajouter à la main')}</h2><p class="dim sm">${esc([c.set, c.number, c.rarity].filter(Boolean).join(' · '))}</p></div>
  ${wish ? '' : `<div id="plate">${plate(c)}</div>`}
  ${man ? '' : `<div><p class="total n" id="price">${eur(u)}</p><p class="dim sm" id="src">${esc(srcText(c, q))}</p><div id="ask">${firstAsk(c)}</div></div><div id="facts">${facts(c)}</div><div id="sold">${soldBox(c)}</div><div id="web"></div><div class="row links"><a class="b alt" id="cmlink" target="_blank" rel="noopener noreferrer" href="${esc(C.cardmarketUrl(c))}">${ico('out')}Cardmarket</a><a class="b alt" target="_blank" rel="noopener noreferrer" href="${esc(C.ebaySoldUrl(c))}">${ico('out')}Ventes eBay</a><a class="b alt" target="_blank" rel="noopener noreferrer" href="${esc(C.priceChartingUrl(c))}">${ico('out')}PriceCharting</a></div>${mine(c)}`}
  ${ed && c.hist?.length > 1 ? chart('ch-it', c.hist) : ''}
  <div class="f">
  ${man ? `<div class="full">${field('i-name', 'Nom', c.name, 'maxlength="200"')}</div>${field('i-set', 'Extension', c.set)}<label>Jeu<select id="i-game">${opts(GAMES, c.game)}</select></label><label class="full">Type<select id="i-kind">${opts({ card: 'Carte', sealed: 'Produit scellé (display, coffret…)' }, c.kind)}</select></label>` : ''}
  ${!man && c.game !== 'onepiece' ? `<label>Finition<select id="i-fin">${opts({ normal: finName(c.game, 'normal'), foil: finName(c.game, 'foil') }, c.finish)}</select></label>` : ''}
  ${wish ? money('i-target', 'Prix cible', c.target) : `
  ${field('i-qty', 'Quantité', c.qty || 1, 'inputmode="numeric"')}
  ${money('i-paid', 'Prix payé (unité)', c.paid)}
  ${field('i-date', 'Date d’achat', c.date || (ed ? '' : C.day()), 'type="date"')}
  <label>État<select id="i-cond">${opts(same(CONDS), c.cond || 'Near Mint')}</select></label>
  <label>Langue<select id="i-lang">${opts(LANGS, c.lang || 'fr')}</select></label>
  ${field('i-grade', 'Gradation', c.grade, 'placeholder="PSA 10" maxlength="40"')}
  ${money('i-manual', man ? 'Valeur actuelle' : 'Prix manuel', c.manual)}
  <label>Classeur<select id="i-folder">${opts(same(db.folders), c.folder || ui.folder || db.folders[0])}</select></label>
  <p class="full dim sm">${man ? 'Sans cote automatique : mets la valeur à jour toi-même.' : 'Le prix manuel remplace la cote. Il est nécessaire pour une carte gradée, qui n’a pas de cote automatique.'}</p>
  <details class="full one" ${c.prices?.serial || c.sn || c.cert || c.photos?.length ? 'open' : ''}><summary>Numéro, certificat et photos</summary><div class="f">
  ${field('i-sn', 'Numéro de l’exemplaire', c.sn ? c.sof ? `${c.sn}/${c.sof}` : c.sn : '', 'placeholder="263/500" maxlength="20" autocomplete="off"')}
  ${field('i-cert', 'Certificat de gradation', c.cert, 'maxlength="40" autocomplete="off"')}
  <div class="full"><span class="lab">Tes photos</span><div class="pics" id="pics">${picStrip()}</div></div></div></details>
  <label class="full">Notes<textarea id="i-notes" rows="2">${esc(c.notes)}</textarea></label>`}
  </div><p class="down" id="ferr" role="alert"></p>
  <div class="row acts"><button class="b sun">${ed || (wish && c.id) ? 'Enregistrer' : wish ? 'Ajouter aux envies' : 'Ajouter à ma collection'}</button>${m === 'add' && ui.note ? '<button class="b alt" value="next">Ajouter et scanner la suivante</button>' : ''}
  ${m === 'add' && !man ? '<button type="button" class="b alt" data-a="towish">Mettre dans mes envies</button>' : ''}
  ${wish && c.id ? '<button type="button" class="b alt" data-a="got">Je l’ai achetée</button>' : ''}
  ${ed ? '<button type="button" class="b alt" data-a="sell">Vendre</button>' : ''}${c.id && m !== 'add' ? '<button type="button" class="b bad" data-a="del">Supprimer</button>' : ''}</div>
  <div id="sellbox"></div></div></form>`;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0; mount(sheet); loadSold(c); if (m === 'wish' || man) web = null; else startWeb(c);
}
const srcText = (c, q) => baseText(c, q) + (q && c.manual == null && !c.grade && !c.loading && C.wear(c, db) !== 1 ? ` · état ${c.cond} : ${nb(C.wear(c, db) * 100)} % de ${eur(C.toEur(q, db.rate))}` : '');
const baseText = (c, q) => c.loading ? 'Chargement du prix…' : c.grade && c.manual == null ? 'Carte gradée : saisis son prix' : c.manual != null ? 'Prix manuel' : !q ? 'Pas de cote pour cette finition' : q.cur === 'USD' ? `${q.src} · ${q.v.toLocaleString('fr-FR', { style: 'currency', currency: 'USD' })} converti` : q.sales ? `Cote des dernières ventes ${q.src}` : `Tendance ${q.src}`;
function livePrice() {
  if (!cur?.ref || !$('#price')) return;
  const c = { ...cur, finish: $('#i-fin')?.value || cur.finish || 'normal', cond: $('#i-cond')?.value || cur.cond, grade: $('#i-grade')?.value.trim() || '', manual: $('#i-manual') ? C.num($('#i-manual').value) : cur.manual ?? null };
  $('#price').textContent = eur(C.unit(c, db)); $('#src').textContent = srcText(c, c.prices?.[c.finish]); $('#facts').innerHTML = facts(c); $('#ask').innerHTML = firstAsk(c); $('#sold').innerHTML = soldBox(c); $('#cmlink').href = C.cardmarketUrl(c);
}
async function openFound(c) {
  const full = { ...c, lang: c.game === 'pokemon' ? c.api : c.game === 'onepiece' ? 'en' : 'fr', finish: c.finishes || 'normal', loading: !c.prices };
  openSheet(full, 'add');
  if (c.prices) return;
  try {
    const d = await sources[c.game].card(c.ref, c.api);
    if (cur !== full) return;
    if (d) { full.prices = d.prices; full.rarity = d.rarity; if (!d.prices.normal && d.prices.foil && $('#i-fin')) $('#i-fin').value = full.finish = 'foil'; }
    full.loading = false; livePrice(); loadSold(full); startWeb(full);
  } catch (e) { if (cur === full) { full.loading = false; $('#src').textContent = e.message; } }
}
function submit(next) {
  const v = id => $('#i-' + id)?.value.trim(), bad = m => { $('#ferr').textContent = m; };
  const man = !cur.ref, out = {};
  for (const [id, t] of [['paid', 'prix payé'], ['manual', man ? 'valeur' : 'prix manuel'], ['target', 'prix cible']]) {
    if (v(id) === undefined) continue;
    out[id] = C.num(v(id)); if (v(id) && out[id] === null) return bad(`Le champ « ${t} » doit être un montant, par exemple 12,50.`);
  }
  if (man) { if (!v('name')) return bad('Donne un nom à la carte ou au produit.'); Object.assign(out, { name: v('name'), set: v('set'), game: v('game'), kind: v('kind') }); }
  if (v('fin')) out.finish = v('fin');
  const now = Date.now();
  const base = () => ({ kind: 'card', finish: 'normal', hist: [], at: cur.prices ? now : null, ...Object.fromEntries(['game', 'ref', 'api', 'lang', 'name', 'set', 'number', 'rarity', 'img', 'big', 'prices', 'finish'].map(k => [k, cur[k] ?? null])), id: crypto.randomUUID() });
  if (mode === 'wish') {
    if (cur.id) Object.assign(db.wishes.find(w => w.id === cur.id) || {}, out); else db.wishes.push({ ...base(), qty: 1, ...out });
  } else {
    const qty = Number(v('qty')); if (!Number.isInteger(qty) || qty < 1) return bad('La quantité doit être un nombre entier, au moins 1.');
    const s = C.parseSerial(v('sn')); if (!s) return bad('Écris le numéro de l’exemplaire comme sur la carte, par exemple 263/500.');
    if (s.sn && qty > 1) return bad('Un exemplaire numéroté est unique : mets la quantité à 1, et ajoute les autres un par un.');
    if (s.sn && cur.ref && db.items.some(i => i.ref === cur.ref && i.sn === s.sn && !(mode === 'edit' && i.id === cur.id))) return bad(`Tu as déjà le numéro ${s.sn} de cette carte dans ta collection.`);
    Object.assign(out, s, { cert: v('cert'), photos: pics.map(p => p.id) }); const fresh = pics.filter(p => p.isNew).map(p => [p.id, p.blob]);
    Object.assign(out, { qty, cond: v('cond'), lang: v('lang'), grade: v('grade'), folder: v('folder'), date: v('date') || null, notes: v('notes') });
    let it;
    if (mode === 'edit') {
      it = db.items.find(i => i.id === cur.id); if (!it) return bad('Cette carte a été supprimée dans un autre onglet.'); putPhotos(fresh);
      if (it.finish !== (out.finish || it.finish) || it.cond !== out.cond || (it.grade || '') !== out.grade) it.hist = [];
      Object.assign(it, out);
    } else { putPhotos(fresh); it = C.addItem(db.items, { ...base(), ...out }); if (cur.fromWish) db.wishes = db.wishes.filter(w => w.id !== cur.fromWish); }
    const u = C.unit(it, db); if (u !== null) it.hist = C.addPoint(it.hist || [], C.day(), u);
  }
  save(); if (mode === 'edit') prune(); const m = mode; sheet.close(); render(); toast(m === 'add' ? 'Ajoutée à ta collection.' : 'Enregistré.'); if (next) scan();
}

/* ---------- Scan ---------- */
async function scan() {
  const dialog = $('#scan'), lot = ui.view === 'lots' ? ui.lot : ui.addLot;
  const batch = lot && lotOf(lot) ? async (r, pick) => {
    const { cards, sure } = await resolve(r), c = sure ? cards[0] : cards.length ? await pick(cards) : null;
    return c ? toLot(lot, c) : cards.length ? 'Carte ignorée. Passe à la suivante.' : 'Carte introuvable dans la source.';
  } : null;
  try { (await import('./scanner.js')).openScanner({ dialog, batch, games: { pokemon: 'Pokémon', magic: 'Magic', onepiece: 'One Piece' }, game: ui.sGame, onGame: g => { ui.sGame = g; saveUi(); }, onResult: r => { dialog.close(); scanned(r); } }); }
  catch { toast('Le scan n’a pas pu démarrer. Vérifie ta connexion.'); }
}
// Du résultat du scan aux cartes cotées, la plus probable en premier.
async function resolve({ game, list, sure, text, number }) {
  let cards;
  if (number) return { cards: (await sources[game].search(number, ui.lang)).slice(0, 12), sure: false };
  if (game === 'magic') {
    const all = []; for (const c of list.slice(0, 3)) all.push(...await sources.magic.prints(c.ref));
    const seen = new Set(), fit = c => (C.numberFits('magic', text, { num: c.number }) ? 2 : 0) + (text.toUpperCase().split(/[^A-Z0-9]+/).includes(c.code.toUpperCase()) ? 1 : 0);
    const l = all.filter(c => !seen.has(c.ref) && seen.add(c.ref)).map(c => [fit(c), c]).sort((a, b) => b[0] - a[0]);
    return { cards: l.map(x => x[1]), sure: l.length === 1 || l[0]?.[0] === 3 && l[1]?.[0] < 3 };
  }
  const res = await Promise.allSettled(list.slice(0, 8).map(async c => await sources[game].card(c.ref, ui.lang) || (game === 'pokemon' && ui.lang !== 'en' ? sources.pokemon.card(c.ref, 'en') : null)));
  cards = res.map(r => r.value).filter(Boolean); if (!cards.length && res.some(r => r.reason)) throw res.find(r => r.reason).reason;
  return { cards, sure: sure && cards[0]?.ref === list[0].ref };
}
async function scanned(r) {
  go('search'); document.activeElement?.blur(); ui.note = 'Touche ta carte pour l’ajouter.'; ui.q = r.number || '';
  let open = false;
  await load(async () => {
    const { cards, sure } = await resolve(r);
    return () => { ui.results = cards; open = sure && cards.length > 0; if (cards.length > 1) ui.note = open ? 'Mauvaise carte ? Voici les plus proches.' : 'Plusieurs cartes se ressemblent : touche la tienne.'; };
  });
  if (open && ui.view === 'search') openFound(ui.results[0]);
}

/* ---------- Prix ---------- */
const tracked = () => [...db.items, ...db.wishes, ...db.lots.flatMap(l => l.lines)];
async function refresh(force) {
  if (ui.busy) return;
  const stale = tracked().filter(i => i.ref && sources[i.game] && (force || i.prices && i.prices.cm === undefined && i.game !== 'onepiece' || !(Date.now() - i.at < 20 * 36e5)));
  if (!stale.length) return;
  ui.busy = true; if (ui.view === 'home' && !sheet.open) render();
  let miss = 0, err;
  try { const r = await usdRate(); if (r) { db.rate = r; db.rateAt = C.day(); } } catch { /* on garde le dernier taux connu */ }
  await Promise.all(Object.keys(sources).map(async g => {
    const l = [...new Map(stale.filter(i => i.game === g).map(i => [i.ref, i])).values()]; if (!l.length) return;
    const { out, err: e } = await sources[g].refresh(l); if (e) err = e;
    for (const i of tracked()) if (i.game === g && out.has(i.ref)) {
      i.prices = out.get(i.ref); i.at = Date.now();
    }
    miss += l.filter(i => !out.has(i.ref)).length;
  }));
  for (const i of db.items) { const u = C.unit(i, db); if (u !== null) i.hist = C.addPoint(i.hist || [], C.day(), u); }
  ui.busy = false; save(); drawLot(); if (!sheet.open && ['home', 'wishes'].includes(ui.view)) render();
  if (miss) toast(`${miss} prix non mis à jour. ${err?.message || 'Carte absente de la source.'}`); else if (force) toast('Prix à jour.');
}
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); }

function sellNet() {
  const qty = Number($('#s-qty').value), price = C.num($('#s-price').value), fee = C.num($('#s-fee').value), ship = C.num($('#s-ship').value || 0);
  if (!Number.isInteger(qty) || qty < 1 || qty > cur.qty || price === null || fee === null || ship === null) { $('#s-net').textContent = ''; return null; }
  const fees = Math.round(C.saleFees(price, qty, { fee }, ship) * 100) / 100, net = price * qty - fees, gain = cur.paid == null ? null : net - cur.paid * qty;
  $('#s-net').innerHTML = `Net pour toi : <b>${eur(net)}</b> (frais ${eur(fees)})${gain === null ? '' : ` · marge nette <b class="${cls(gain)}">${signed(gain)}</b>`}`;
  return { qty, price, fees };
}

/* ---------- Actions ---------- */
const acts = {
  only: v => { ui.game = ui.game === v ? '' : v; render(); }, try: v => { $('#q').value = v; $('#sf').requestSubmit(); },
  scan,
  websrc: async v => {
    const w = web, c = cur; w.src = v; w.err = null; w.all = false;
    // Les enchères sont en anglais : on va chercher le nom anglais d'une carte Pokémon.
    if (HOUSE.includes(v) && c.game === 'pokemon' && (c.api || 'fr') !== 'en' && !w.en && !w.own) {
      drawWeb(); try { w.en = (await sources.pokemon.card(c.ref, 'en'))?.name; } catch { /* le nom reste modifiable à la main */ }
      if (web !== w) return; if (w.en && !w.own) for (const k of HOUSE) w.q[k] = webAsk({ ...c, name: w.en }, k).q;
    }
    if (w.src !== v) return; drawWeb(); if (!w.res[v]) webSaved(v);
  }, weball: () => { web.all = true; drawWeb(); },
  webuse: () => { const { sure, maybe } = sorted(cur), v = C.median((sure.length ? sure : maybe).slice(0, 3).map(x => x.price)) * db.rate; $('#i-manual').value = v.toFixed(2).replace('.', ','); $('#i-manual').scrollIntoView({ block: 'center' }); toast(!sure.length ? 'Attention, aucune de ces ventes n’est sûre. Vérifie le prix avant d’enregistrer.' : sure.length < 3 ? 'Prix tiré des ventes sûres. Enregistre pour le garder.' : 'Prix du milieu des 3 dernières ventes sûres. Enregistre pour le garder.'); },
  webmore: () => { web.more = !web.more; },
  webwide: async () => { const w = web, old = w.res.ebay?.rows || []; w.q.ebay = webAsk({ ...cur, set: '' }, 'ebay').q; w.own = true; await acts.webgo(); if (w.err) return; w.wide = true; w.res.ebay.rows = C.mergeSales(old, w.res.ebay.rows); if (web === w) drawWeb(); },
  webgo: async () => {
    const w = web, c = cur, s = w.src, q = webAsk(c, s, w.q[s]); if (w.busy) return; w.busy = true; w.err = null; drawWeb();
    try { const r = await sync.web({ ...q, fresh: true }); w.res[s] = r; w.left = r.left ?? w.left; w.all = false; w.more = s !== 'tcg' && s !== 'alt' && !C.sortSales(C.webRows(r, live(c), s, w.q[s]), live(c), s).sure.length; } catch (e) { w.err = webErr(e, s); }
    w.busy = false; if (web === w) drawWeb();
  },
  syncnow: () => sync.now(), unsync: async () => { if (!confirm('Délier cet appareil ? Ta collection reste ici et sur ton serveur, mais les deux ne se mettront plus à jour.')) return; await sync.stop(); render(); },
  close: () => sheet.close(), vclose: () => view.close(), pic: v => showPics(pics, +v, true, cur.name),
  vsave: v => download(`${view.label.replace(/[^\p{L}\d]+/gu, '-').slice(0, 60)}-${+v + 1}.jpg`, view.pics[v].blob, 'image/jpeg'),
  vdel: v => { if (!confirm('Retirer cette photo ? Elle sera effacée quand tu enregistreras la fiche.')) return; URL.revokeObjectURL(pics[v].url); pics.splice(+v, 1); drawPics(); pics.length ? showPics(pics, 0, true, cur.name) : view.close(); },
  salepics: async v => { const s = db.sales[v], l = s.photos.map(id => ({ id })), ok = []; for (const p of l) { try { p.blob = await getPhoto(p.id); } catch { /* photo absente */ } if (p.blob) { p.url = URL.createObjectURL(p.blob); ok.push(p); } } if (!ok.length) return toast('Ces photos ne sont plus sur cet appareil.'); showPics(ok, 0, false, s.name); view.own = true; }, refresh: () => refresh(true), manual: () => openSheet({ game: 'pokemon', kind: 'card' }, 'add'),
  range: v => { ui.range = +v; saveUi(); render(); }, more: () => { ui.shown += 60; ui.view === 'home' ? $('#list').innerHTML = list() : render(); },
  sgame: v => { ui.sGame = v; ui.setQ = ''; saveUi(); go(ui.view); },
  item: v => openSheet(db.items.find(i => i.id === v), 'edit'), found: v => ui.addLot ? toLot(ui.addLot, ui.results[v]).then(toast, e => toast(e.message)) : openFound(ui.view === 'sets' && fin() === 'foil' ? { ...ui.results[v], finishes: 'foil' } : ui.results[v]), wish: v => openSheet(db.wishes.find(w => w.id === v), 'wish'),
  smine: v => { ui.mine = !!v; saveUi(); render(); }, allcosts: () => allCosts(), setcost: () => setPrices(),
  buylist: async () => {
    const t = C.completion(base(), has(), db.rate, fin()), P = c => C.setPrice(c, db.rate, fin()), text = [`${ui.set.name} : ${plural(t.miss.length, 'carte')} à acheter${finWord()}`, ...t.miss.map(c => `1x ${c.name} - n° ${c.number}${P(c) === null ? '' : ` - ${eur(P(c))}`}`), `Total estimé : ${eur(t.cost)}`].join('\n');
    toast(await copy(text) ? 'Liste copiée. Colle-la où tu veux.' : 'La copie est bloquée sur cet appareil.');
  },
  sown: v => { ui.sOwn = v; ui.shown = 60; render(); },
  set: v => { ui.set = ui.sets[v]; ui.shown = 60; Object.assign(ui, { sSort: 'num', sRar: '', sOwn: '', sLoad: '' }); scrollTo(0, 0); load(async () => { const r = await sources[ui.sGame].setCards(ui.set.id, ui.lang); return () => { ui.results = r; }; }); },
  back: () => { token++; ui.set = ui.results = null; ui.err = ''; ui.busySearch = false; ui.sets ? render() : loadSets(); },
  towish: () => openSheet({ ...cur, finish: $('#i-fin')?.value || cur.finish, id: null }, 'wish'),
  got: () => openSheet({ ...cur, fromWish: cur.id, id: null }, 'add'),
  del: () => { const wish = mode === 'wish'; if (!confirm(`Supprimer « ${cur.name} » ${wish ? 'de tes envies' : 'de ta collection'} ?`)) return; const k = wish ? 'wishes' : 'items'; db[k] = db[k].filter(i => i.id !== cur.id); save(); prune(); sheet.close(); render(); },
  sell: () => { const u = C.unit(cur, db); $('#sellbox').innerHTML = `<h3 style="margin-bottom:10px">Vendre</h3><div class="f">${field('s-qty', `Quantité (sur ${cur.qty})`, 1, 'inputmode="numeric"')}${money('s-price', 'Prix de vente (unité)', u === null ? null : Math.round(u * 100) / 100)}${money('s-fee', 'Commission (%)', db.cfg.fee).replace('placeholder="€"', '')}${money('s-ship', 'Frais à ta charge', db.cfg.ship)}<p class="full n" id="s-net" role="status"></p><button type="button" class="b full" data-a="sellok">Confirmer la vente</button></div>`; sellNet(); $('#s-qty').focus(); },
  sellok: () => { const s = sellNet(); if (!s || !C.sell(db, cur.id, s.qty, s.price, C.day(), s.fees)) { $('#ferr').textContent = 'Vérifie la quantité, le prix et les frais.'; return; } save(); sheet.close(); render(); toast('Vente enregistrée.'); },
  newlot: () => { const l = { id: crypto.randomUUID(), name: `Lot du ${new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`.replace('du 1 ', 'du 1er '), date: C.day(), ask: null, cond: 'Excellent', lines: [] }; db.lots.unshift(l); save(); acts.lot(l.id); },
  lot: v => { go('lots'); ui.lot = v || null; render(); },
  lotfind: () => { const id = ui.lot; go('search'); ui.addLot = id; render(); $('#q').focus(); },
  lq: v => { const l = lotOf(ui.lot), it = l.lines.find(x => x.id === v.slice(1)); if (!it) return; it.qty += v[0] === '+' ? 1 : -1; if (!it.qty) l.lines = l.lines.filter(x => x !== it); save(); drawLot(); },
  rmlot: () => { const l = lotOf(ui.lot); if (!confirm(`Supprimer « ${l.name} » et ses ${l.lines.length} lignes ?`)) return; db.lots = db.lots.filter(x => x !== l); ui.lot = null; save(); render(); },
  buy: () => { const l = lotOf(ui.lot); sheet.innerHTML = `<form class="sheet plain" id="bf" novalidate>${closeBtn}<div class="stack body"><div><h2 id="sheet-t">J’ai acheté ce lot</h2><p class="dim sm">Les cartes passent dans ta collection. Le prix payé est réparti selon la valeur de chacune.</p></div><div class="f">${money('b-paid', 'Prix payé, port compris', l.ask)}${field('b-date', 'Date d’achat', C.day(), 'type="date"')}<label class="full">Classeur<select id="b-folder">${opts(same(db.folders), ui.folder || db.folders[0])}</select></label></div><p class="down" id="ferr" role="alert"></p><div class="row acts"><button class="b sun">Ajouter à ma collection</button></div></div></form>`; sheet.showModal(); },
  lotcsv: () => { const l = lotOf(ui.lot), t = C.lotStats(l, db), r = v => v == null ? null : Math.round(v * 100) / 100; download(`lot-${C.day()}.csv`, C.toCsv([['Jeu', 'Nom', 'Extension', 'Numéro', 'Finition', 'État', 'Quantité', 'Valeur unitaire', 'Total', 'Net estimé', 'Vente'], ...t.lines.map(({ it, u, net, single }) => [GAMES[it.game], it.name, it.set, it.number, finName(it.game, it.finish), it.ref ? it.cond : '', it.qty, r(u), u === null ? null : r(u * it.qty), r(net), u === null ? 'Sans cote' : single ? 'Unité' : 'Vrac']), [], ['', 'Cote totale', '', '', '', '', t.count, null, r(t.value), r(t.net)], ['', 'Prix maximum conseillé', '', '', '', '', null, null, r(t.max)], ['', 'Prix demandé', '', '', '', '', null, null, l.ask]]), 'text/csv;charset=utf-8'); },
  rms: v => { if (!confirm('Retirer cette vente de l’historique ? La carte ne revient pas dans ta collection.')) return; db.sales.splice(+v, 1); save(); prune(); render(); },
  ren: v => { const o = db.folders[v], n = prompt('Nouveau nom du classeur', o)?.trim().slice(0, 60); if (!n || n === o) return; if (db.folders.includes(n)) return toast('Ce nom existe déjà.'); db.folders[v] = n; db.items.forEach(i => i.folder === o && (i.folder = n)); for (const s of Object.values(db.snaps)) if (o in s) { s[n] = s[o]; delete s[o]; } if (ui.folder === o) ui.folder = n; save(); render(); },
  rmf: v => { if (!confirm(`Supprimer le classeur « ${db.folders[v]} » ?`)) return; db.folders.splice(+v, 1); save(); render(); },
  json: async () => {
    const photos = {}, ids = new Set([...db.items, ...db.sales].flatMap(i => i.photos || [])); if (ids.size) toast('Préparation de la sauvegarde avec tes photos…');
    try { await chain; for (const id of ids) { const b = await getPhoto(id); if (b) photos[id] = await new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(b); }); } } catch { return toast('Une photo est illisible : la sauvegarde n’a pas été créée.'); }
    download(`classeur-${C.day()}.json`, JSON.stringify(ids.size ? { ...db, photos } : db), 'application/json');
  },
  csv: () => download(`classeur-${C.day()}.csv`, C.toCsv([['Classeur', 'Jeu', 'Nom', 'Extension', 'Numéro', 'Finition', 'État', 'Langue', 'Gradation', 'Quantité', 'Prix payé', 'Valeur unitaire', 'Date d’achat', 'Notes', 'Exemplaire', 'Certificat'], ...db.items.map(i => { const u = C.unit(i, db); return [i.folder, GAMES[i.game], i.name, i.set, i.number, i.kind === 'sealed' ? 'Scellé' : finName(i.game, i.finish), i.cond, LANGS[i.lang] || i.lang, i.grade, i.qty, i.paid, u === null ? null : Math.round(u * 100) / 100, i.date, i.notes, i.sn ? i.sof ? `${i.sn} sur ${i.sof}` : i.sn : '', i.cert || '']; })]), 'text/csv;charset=utf-8'),
};
document.addEventListener('click', e => {
  if (e.target === sheet) return sheet.close();
  const b = e.target.closest('button[data-a],button[data-go]'); if (!b) return;
  if (b.type === 'submit' && b.form) e.preventDefault();
  b.dataset.go ? go(b.dataset.go) : acts[b.dataset.a](b.dataset.v);
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'srvf') return; e.preventDefault(); const f = e.target, b = $('button', f); b.disabled = true; b.textContent = 'Connexion…'; $('#sv-err').textContent = '';
  try { await sync.connect($('#sv-url').value, $('#sv-code').value); document.activeElement?.blur(); render(); toast('Serveur relié, collection sauvegardée.'); refresh(true); }
  catch (x) { if (sync.state()) return render(); if ($('#sv-err')) $('#sv-err').textContent = x.message; b.disabled = false; b.textContent = 'Relier'; }
});
document.addEventListener('submit', e => {
  e.preventDefault(); const id = e.target.id;
  if (id === 'cf') submit(e.submitter?.value === 'next');
  if (id === 'lf') { const n = $('#l-name').value.trim(), v = C.num($('#l-val').value), l = lotOf(ui.lot); if (!n || v === null) return toast('Indique un nom et une valeur.'); l.lines.push({ id: crypto.randomUUID(), kind: 'card', game: 'autre', ref: null, api: '', lang: 'fr', name: n, set: '', number: '', rarity: '', img: '', big: '', prices: null, finish: 'normal', cond: l.cond, grade: '', qty: 1, paid: null, manual: v, hist: [] }); save(); drawLot(); e.target.reset(); $('#l-name').focus(); }
  if (id === 'bf') { const paid = C.num($('#b-paid').value); if (paid === null) { $('#ferr').textContent = 'Indique le prix payé.'; return; } const n = lotOf(ui.lot).name; if (C.buyLot(db, ui.lot, { paid, folder: $('#b-folder').value, date: $('#b-date').value || C.day() })) { save(); sheet.close(); ui.lot = null; go('home'); toast(`« ${n} » est dans ta collection.`); } }
  if (id === 'sf') { ui.q = $('#q').value.trim(); if (ui.q.length < 2) return toast('Tape au moins deux caractères.'); ui.shown = 60; ui.note = ''; $('#q').blur(); load(async () => { const r = await sources[ui.sGame].search(ui.q, ui.lang); return () => { ui.results = C.rank(r, ui.q); }; }); }
  if (id === 'ff') { const n = $('#newf').value.trim(); if (!n) return; if (db.folders.includes(n)) return toast('Ce nom existe déjà.'); db.folders.push(n); save(); render(); }
});
document.addEventListener('input', e => {
  const { id, value } = e.target;
  if (id === 'webq' && web) { web.q[web.src] = value; web.own = true; }
  if (id === 'websrc' && web) acts.websrc(value);
  if (id === 'i-grade' || id === 'i-fin') webFollow();
  if (id.startsWith('i-') && $('#ferr')) $('#ferr').textContent = '';
  if (['i-sn', 'i-cert', 'i-grade'].includes(id) && $('#i-sn')) livePlate();
  if (id === 'find') { ui.find = value; ui.shown = 60; $('#list').innerHTML = list(); }
  if (/^s-/.test(id)) sellNet();
  if (id === 'ask') { const l = lotOf(ui.lot), n = C.num(value); l.ask = n; const t = C.lotStats(l, db); $('#verdict').innerHTML = verdict(t, VERDICT[t.verdict], l); }
  if (id === 'setq') { ui.setQ = value; $('#setl').innerHTML = setList(); }
  if (['i-fin', 'i-grade', 'i-manual'].includes(id)) livePrice();
});
document.addEventListener('change', async e => {
  const { id, value } = e.target;
  if (id === 'i-cond') livePrice();
  if (id === 'folder') { ui.folder = value; saveUi(); render(); }
  if (id === 'sver' || id === 'sfin') { if (id === 'sver') ui.sMain = value === 'base'; else ui.sFin = value; ui.sRar = ''; ui.shown = 60; saveUi(); render(); if (ui.set && ['high', 'low'].includes(ui.sSort)) setPrices(); }
  if (id === 'srar' || id === 'ssort') { ui[id === 'srar' ? 'sRar' : 'sSort'] = value; ui.shown = 60; drawSet(); if (['high', 'low'].includes(ui.sSort)) setPrices(); }
  if (id === 'fgame' || id === 'fsort') { ui[id.slice(1)] = value; saveUi(); $('#list').innerHTML = list(); }
  if (id === 'lang') { ui.lang = value; saveUi(); go(ui.view); }
  const L = lotOf(ui.lot), D = e.target.dataset;
  if (id === 'ask') save();
  if (id === 'lotname') { L.name = value.trim() || 'Lot'; save(); }
  if (id === 'lotcond') { L.cond = value; save(); }
  if (D.l) { const it = L.lines.find(x => x.id === D.id); if (it) { it[D.l] = value; save(); drawLot(); } }
  if (D.cfg || D.cond) {
    const n = C.num(value), pc = D.cond || ['fee', 'quick'].includes(D.cfg); if (n === null || pc && n > 100) { e.target.value = String(D.cond ? db.cfg.cond[D.cond] : db.cfg[D.cfg]).replace('.', ','); return toast('Saisis un nombre valable.'); }
    if (D.cond) db.cfg.cond[D.cond] = n; else db.cfg[D.cfg] = n; save(); toast('Réglage enregistré.');
  }
  if (id === 'rate') { const n = C.num(value); if (!n) return toast('Saisis un taux, par exemple 0,9.'); db.rate = n; db.rateAt = null; save(); toast('Taux enregistré.'); }
  if (id === 'i-pics') { const l = [...e.target.files]; e.target.value = ''; addPics(l); }
  if (id === 'imp' && e.target.files[0]) {
    try { const raw = JSON.parse(await e.target.files[0].text()), d = C.cleanDb(raw); if (confirm(`Remplacer ta collection actuelle (${db.items.length} lignes) par la sauvegarde (${d.items.length} lignes) ?`)) { putPhotos(Object.entries(raw.photos || {}).filter(([id, u]) => /^[\w-]{1,40}$/.test(id) && /^data:image\/jpeg;base64,[\w+/=]+$/.test(u)).map(([id, u]) => [id, new Blob([Uint8Array.from(atob(u.slice(23)), x => x.charCodeAt(0))], { type: 'image/jpeg' })])); db = d; save(); prune(); toast('Sauvegarde restaurée.'); } }
    catch (x) { toast(x instanceof SyntaxError ? 'Ce fichier n’est pas une sauvegarde de Classeur.' : x.message); }
    render();
  }
});
// La carte de la fiche suit le doigt ou la souris, comme quand on l'incline pour voir l'holo.
if (!matchMedia('(prefers-reduced-motion:reduce)').matches) {
  sheet.addEventListener('pointermove', e => { const t = e.target.closest('.tilt'); if (!t) return; const r = t.parentElement.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5; t.style.transform = `perspective(900px) rotateY(${x * 24}deg) rotateX(${-y * 18}deg)`; t.lastElementChild.style.transform = `translateX(${x * 90}%)`; });
  for (const ev of ['pointerout', 'pointerup', 'pointercancel']) sheet.addEventListener(ev, e => { const t = e.target.closest('.tilt'); if (t && !t.contains(e.relatedTarget)) t.style.transform = t.lastElementChild.style.transform = ''; });
}
sheet.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'webq') { e.preventDefault(); acts.webgo(); } });
sheet.addEventListener('close', () => { cur = null; web = null; freePics(); sheet.innerHTML = ''; });

/* ---------- Démarrage ---------- */
try { idb = await open(); db = C.withDefaults(await kv('readonly', s => s.get('db')) || db); loaded = true; } catch { toast('Stockage indisponible : ta collection ne sera pas gardée (navigation privée ?).'); }
render();
if (db.items.length && idb) save();
navigator.storage?.persist?.();
if (loaded) await sync.start().catch(() => { });
if (ui.view === 'more') render();
addEventListener('online', () => sync.now());
document.addEventListener('visibilitychange', () => sync.now());
refresh(false);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
