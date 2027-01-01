import * as C from './calc.js';
import { sources, usdRate } from './sources.js';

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
let db = C.emptyDb(), idb = null, chain = Promise.resolve();
const open = () => new Promise((ok, ko) => { const r = indexedDB.open('classeur', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const kv = (mode, f) => new Promise((ok, ko) => { const t = idb.transaction('kv', mode), r = f(t.objectStore('kv')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => ko(t.error); });
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('classeur') : null;
function save() {
  C.snapshot(db, C.day());
  const copy = structuredClone(db);
  return chain = chain.then(() => kv('readwrite', s => s.put(copy, 'db'))).then(() => channel?.postMessage(1))
    .catch(() => toast('Enregistrement impossible : fais une sauvegarde depuis « Gérer ».'));
}
channel && (channel.onmessage = async () => { db = await kv('readonly', s => s.get('db')) || db; if (!sheet.open) render(); });

const ui = { view: 'home', folder: '', range: 30, game: '', sort: 'value', find: '', sGame: 'pokemon', lang: 'fr', q: '', results: null, shown: 60, sets: null, set: null, setQ: '', err: '', busy: false };
try { Object.assign(ui, JSON.parse(localStorage.getItem('classeur-ui') || '{}')); } catch { /* préférences illisibles : valeurs par défaut */ }
const saveUi = () => { try { localStorage.setItem('classeur-ui', JSON.stringify({ folder: ui.folder, range: ui.range, sort: ui.sort, sGame: ui.sGame, lang: ui.lang })); } catch { /* sans gravité */ } };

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
  gear: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.500"/><circle cx="8" cy="17" r="2.500"/>', plus: '<path d="M12 5v14M5 12h14"/>', back: '<path d="m14 6-6 6 6 6"/>',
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
  const all = inFolder(), t = C.totals(all, db.rate);
  const from = new Date(); from.setDate(from.getDate() - ui.range);
  const pts = C.series(db.snaps, ui.folder).filter(p => !+ui.range || p[0] >= C.day(from));
  const by = Object.keys(GAMES).map(g => [g, C.totals(all.filter(i => i.game === g), db.rate)]).filter(x => x[1].count).sort((a, b) => b[1].value - a[1].value);
  const ages = all.filter(i => i.at && i.ref).map(i => i.at), old = ages.length ? Math.min(...ages) : null;
  const top = all.filter(i => i.img).sort((a, b) => (C.unit(b, db.rate) ?? -1) - (C.unit(a, db.rate) ?? -1)).slice(0, 3);
  const money = eur(t.value), ranges = seg('range', { 7: '7 j', 30: '30 j', 365: '1 an', 9999: 'Tout' }, ui.range);
  return `<header class="hero"><div class="w">
  <div class="row sp bar1"><select class="auto" id="folder" aria-label="Classeur affiché">${opts({ '': 'Tous les classeurs', ...same(db.folders) }, ui.folder)}</select>
  <span class="row"><button class="x${ui.busy ? ' spin' : ''}" data-a="refresh" aria-label="${ui.busy ? 'Mise à jour des prix en cours' : 'Actualiser les prix'}" title="Actualiser les prix" ${ui.busy || !db.items.some(i => i.ref) ? 'disabled' : ''}>${ico('sync')}</button><button class="x phone" data-go="more" aria-label="Gérer" title="Gérer">${ico('gear')}</button></span></div>
  <div class="lead${top.length ? '' : ' solo'}"><div><p class="lbl">Valeur de la collection</p><h1 class="total n" style="--len:${money.length}">${money}</h1>
  ${t.gainBase ? `<p class="gain n"><span class="pill">${signed(t.gain)}</span> <b>${t.gain > 0 ? '+' : ''}${(t.gain / t.gainBase * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %</b> sur tes achats</p>` : ''}
  <p class="dim sm n">${t.count > 1 ? t.count + ' cartes et produits' : t.count ? '1 carte ou produit' : 'Rien à compter pour l’instant'}${t.unpriced ? ` · ${t.unpriced} sans prix, non compté${t.unpriced > 1 ? 's' : ''}` : ''}${old ? ` · prix du ${new Date(old).toLocaleDateString('fr-FR')}` : ''}</p></div>
  ${top.length ? `<div class="hand n${top.length}">${top.map(c => `<button data-a="item" data-v="${esc(c.id)}" aria-label="${esc(c.name)}, ${eur(C.unit(c, db.rate))}">${pic(c)}</button>`).join('')}</div>` : ''}</div>
  ${pts.length > 1 ? chart('ch-all', pts) + ranges : all.length ? `<p class="sm first">La courbe démarre demain : un point est gardé chaque jour où tu ouvres l’appli.</p>${Object.keys(db.snaps).length > 1 ? ranges : ''}` : ''}
  </div></header>
  ${!db.items.length ? `<section class="w empty"><div class="fan" aria-hidden="true"><i></i><i></i><i></i></div><h2>Ton classeur est vide</h2><p>Scanne une carte Pokémon, Magic ou One Piece, ou cherche-la par son nom : sa cote se remplit toute seule.</p><div class="row">${scanBtn}<button class="b alt" data-go="search">${ico('find')}Chercher</button><button class="b alt" data-a="manual">${ico('plus')}Ajouter à la main</button></div></section>` : `
  <section class="w sec on-bg stack">
  ${by.length > 1 ? `<div class="games">${by.map(([g, x]) => `<button data-a="only" data-v="${g}" aria-pressed="${ui.game === g}" class="n"><span>${GAMES[g]}</span><b>${eur(x.value)}</b><i><u style="width:${t.value ? x.value / t.value * 100 : 0}%"></u></i><small>${x.count} carte${x.count > 1 ? 's' : ''}</small></button>`).join('')}</div>` : ''}
  <div class="row sp"><h2>Mes cartes</h2><button class="b alt" data-a="manual">${ico('plus')}Ajouter à la main</button></div>
  <div class="row tools"><span class="sbox">${ico('find')}<input id="find" type="search" placeholder="Filtrer par nom ou extension" aria-label="Filtrer" value="${esc(ui.find)}"></span>
  <select class="auto" id="fgame" aria-label="Jeu">${opts({ '': 'Tous les jeux', ...GAMES }, ui.game)}</select>
  <select class="auto" id="fsort" aria-label="Tri">${opts({ value: 'Plus chères', gain: 'Meilleures plus-values', recent: 'Ajouts récents', name: 'Nom' }, ui.sort)}</select></div>
  <div id="list">${list()}</div></section>`}`;
}
function list() {
  const f = ui.find.toLowerCase(), u = i => C.unit(i, db.rate), g = i => u(i) === null || i.paid == null ? -Infinity : (u(i) - i.paid) * i.qty;
  const s = { value: (a, b) => (u(b) ?? -1) - (u(a) ?? -1), gain: (a, b) => g(b) === g(a) ? 0 : g(b) - g(a), recent: (a, b) => (b.date || '').localeCompare(a.date || ''), name: (a, b) => a.name.localeCompare(b.name, 'fr') }[ui.sort];
  const l = inFolder().filter(i => (!ui.game || i.game === ui.game) && (!f || `${i.name} ${i.set} ${i.number}`.toLowerCase().includes(f))).sort(s);
  return l.length ? `<div class="grid">${l.slice(0, ui.shown).map(i => `<button class="it" data-a="item" data-v="${esc(i.id)}">${pic(i, false, i.qty > 1 ? `<span class="qty">×${i.qty}</span>` : '')}<span class="nm">${esc(i.name)}</span><span class="dim sm">${esc([i.set, i.grade || (i.finish === 'foil' ? finName(i.game, 'foil') : '')].filter(Boolean).join(' · '))}</span><span class="foot n"><span class="pr">${u(i) === null ? 'Prix à saisir' : eur(u(i))}</span>${g(i) !== -Infinity ? `<span class="chg ${cls(g(i))}">${signed(g(i))}</span>` : ''}</span></button>`).join('')}</div>${more(l.length)}` : '<p class="dim">Aucune carte ne correspond à ce filtre.</p>';
}
const more = n => n > ui.shown ? `<p style="margin-top:20px"><button class="b alt" data-a="more">Afficher la suite (${n - ui.shown})</button></p>` : '';
const owned = () => { const m = new Map(); for (const i of db.items) if (i.ref) m.set(i.game + i.ref, (m.get(i.game + i.ref) || 0) + i.qty); return m; };
const found = (cards, miss) => { const o = owned(); return `<div class="grid">${cards.slice(0, ui.shown).map((c, k) => { const q = o.get(c.game + c.ref), e = C.toEur(c.prices?.normal || c.prices?.foil, db.rate); return `<button class="it${miss && !q ? ' miss' : ''}" data-a="found" data-v="${k}">${pic(c, false, q ? `<span class="qty">×${q}</span>` : '')}<span class="nm">${esc(c.name)}</span><span class="dim sm">${esc([c.set, c.number].filter(Boolean).join(' · '))}</span>${e !== null ? `<span class="pr n">${eur(e)}</span>` : ''}</button>`; }).join('')}</div>${more(cards.length)}`; };
const gameBar = () => `<div class="row sp">${seg('sgame', { pokemon: 'Pokémon', magic: 'Magic', onepiece: 'One Piece' }, ui.sGame)}${ui.sGame === 'pokemon' ? `<select class="auto" id="lang" aria-label="Langue des cartes">${opts(LANGS, ui.lang)}</select>` : ''}</div>`;
const state = (wide) => ui.err ? `<p class="down" role="alert">${esc(ui.err)}</p>` : ui.busySearch ? `<p class="sr" role="status">Recherche en cours…</p><div class="${wide ? 'sets' : 'grid'}" aria-hidden="true">${`<span class="sk${wide ? ' wide' : ''}"></span>`.repeat(8)}</div>` : '';
const TRY = { pokemon: ['Dracaufeu', 'Évoli', 'Pikachu', '4/102'], magic: ['Sol Ring', 'Anneau solaire', 'Lightning Bolt'], onepiece: ['Luffy', 'Zoro', 'OP01-001'] };
const HINT = { pokemon: 'dracaufeu, ou 4/102', magic: 'Sol Ring, ou Anneau solaire', onepiece: 'Zoro, ou OP01-001' };
const search = () => `<section class="w sec on-bg stack"><h1>Chercher une carte</h1>${gameBar()}
  <form id="sf" class="row"><span class="sbox big">${ico('find')}<input id="q" type="search" value="${esc(ui.q)}" placeholder="${HINT[ui.sGame]}" aria-label="Nom ou numéro" enterkeyhint="search" autocomplete="off"></span><button class="b">Chercher</button></form>
  ${!ui.results && !ui.busySearch && !ui.err ? `<div class="row chips">${TRY[ui.sGame].map(t => `<button type="button" data-a="try" data-v="${esc(t)}">${esc(t)}</button>`).join('')}</div>
  <button class="promo" data-a="scan"><span class="lens" aria-hidden="true"><i></i></span><span><b>Scanne ta carte</b><span>Montre-la à l’appareil photo : elle est reconnue par son image et son numéro.</span></span></button>` : ''}
  ${ui.sGame === 'onepiece' ? '<p class="dim sm">One Piece : noms en anglais, prix TCGplayer convertis en euros.</p>' : ''}
  ${state()}${ui.results ? ui.results.length ? `<p class="${ui.note ? 'note' : 'dim sm'}">${ui.note ? esc(ui.note) : `${ui.results.length} résultat${ui.results.length > 1 ? 's' : ''}`}</p>${found(ui.results)}` : '<div class="stack"><p>Aucune carte trouvée. Essaie un nom plus court ou une autre langue.</p><button class="b alt" data-a="manual">Ajouter à la main</button></div>' : ''}</section>`;
function sets() {
  if (ui.set) {
    const o = owned(), n = ui.results?.filter(c => o.has(c.game + c.ref)).length || 0, tot = ui.results?.length || 0;
    return `<header class="hero slim"><div class="w"><button class="x" data-a="back" aria-label="Toutes les extensions">${ico('back')}</button><div class="sethead">${ui.set.logo && ui.sGame === 'pokemon' ? `<img src="${esc(ui.set.logo)}" alt="">` : ''}<h1>${esc(ui.set.name)}</h1></div>${tot ? `<p class="n"><b>${n} sur ${tot}</b> cartes</p><div class="prog"><i style="width:${n / tot * 100}%"></i></div>` : ''}</div></header><section class="w sec on-bg stack">${state()}${tot ? found(ui.results, true) : ui.results ? '<p>Cette extension n’a pas encore de cartes dans la source.</p>' : ''}</section>`;
  }
  return `<section class="w sec on-bg stack"><h1>Extensions</h1>${gameBar()}<span class="sbox">${ico('find')}<input id="setq" type="search" placeholder="Filtrer les extensions" aria-label="Filtrer les extensions" value="${esc(ui.setQ)}"></span>${state(true)}<div id="setl">${setList()}</div></section>`;
}
function setList() {
  const have = new Map(); for (const i of db.items) if (i.ref && i.game === ui.sGame) have.set(i.set, (have.get(i.set) || new Set()).add(i.ref));
  const l = (ui.sets || []).map((s, k) => [s, k]).filter(([s]) => s.name.toLowerCase().includes(ui.setQ.toLowerCase())).slice(0, 300);
  return `<div class="sets">${l.map(([s, k]) => { const n = have.get(s.name)?.size || 0; return `<button data-a="set" data-v="${k}"><span class="logo ${ui.sGame}">${s.logo ? `<img src="${esc(s.logo)}" alt="" loading="lazy" decoding="async">` : ''}<span>${esc(ui.sGame === 'pokemon' ? s.name.split(/[\s:–-]+/).filter(w => w.length > 2 || /\d/.test(w)).slice(0, 3).map(w => /^\d/.test(w) ? w : w[0]).join('').toUpperCase() : String(s.id).toUpperCase())}</span></span><b>${esc(s.name)}</b><small class="n">${n ? `${n}${s.total ? ` sur ${s.total}` : ''} dans ta collection` : s.total ? s.total + ' cartes' : ''}</small>${n && s.total ? `<i><u style="width:${Math.min(100, n / s.total * 100)}%"></u></i>` : ''}</button>`; }).join('')}</div>`;
}
const wishes = () => `<section class="w sec stack on-bg"><h1>Envies</h1>${db.wishes.length ? `<div class="grid">${db.wishes.map(w => { const u = C.unit(w, db.rate), hit = u !== null && w.target != null && u <= w.target; return `<button class="it" data-a="wish" data-v="${esc(w.id)}">${pic(w)}<span class="nm">${esc(w.name)}</span><span class="dim sm">${esc(w.set)}</span><span class="foot n"><span class="pr">${eur(u)}</span></span>${w.target != null ? `<span class="chg n ${hit ? 'up' : ''}">${hit ? '✓ Sous ton prix cible' : 'Cible'} ${eur(w.target)}</span>` : ''}</button>`; }).join('')}</div>` : '<div class="empty"><div class="fan" aria-hidden="true"><i></i><i></i><i></i></div><h2>Aucune envie pour l’instant</h2><p>Ajoute une carte à tes envies depuis la recherche et fixe un prix cible : elle sera signalée ici quand la cote passe dessous.</p><button class="b" data-go="search">Chercher une carte</button></div>'}</section>`;
const moreView = () => `<div class="w sec manage"><h1>Gérer</h1><section class="panel stack"><h2>Classeurs</h2>${db.folders.map((f, k) => `<div class="line"><b>${esc(f)}</b><span class="row"><button class="b alt" data-a="ren" data-v="${k}">Renommer</button>${db.folders.length > 1 && !db.items.some(i => i.folder === f) ? `<button class="b bad" data-a="rmf" data-v="${k}">Supprimer</button>` : ''}</span></div>`).join('')}
  <form id="ff" class="row"><input id="newf" style="flex:1" maxlength="60" required placeholder="Nom du nouveau classeur" aria-label="Nom du nouveau classeur"><button class="b">Créer</button></form></section>
  <section class="panel stack"><h2>Ventes</h2>${db.sales.length ? `<p>Résultat réalisé : <b class="n ${cls(C.realised(db.sales))}">${signed(C.realised(db.sales))}</b></p>${db.sales.map((s, k) => [s, k]).reverse().slice(0, 100).map(([s, k]) => `<div class="line"><span><b>${esc(s.name)}</b> ×${s.qty}<br><span class="dim sm">${esc(s.set)} · ${esc(date(s.date))}</span></span><span class="row n">${eur(s.price * s.qty)}<button class="b bad" data-a="rms" data-v="${k}">Retirer</button></span></div>`).join('')}` : '<p class="dim">Quand tu vends une carte depuis sa fiche, la vente s’inscrit ici.</p>'}</section>
  <section class="panel stack"><h2>Sauvegarde</h2><p>Ta collection est enregistrée sur cet appareil uniquement. Télécharge une sauvegarde de temps en temps, ou pour passer sur un autre appareil.</p><div class="row"><button class="b" data-a="json">Télécharger la sauvegarde</button><label class="b alt" style="display:inline-grid;place-items:center;font-size:16px;cursor:pointer">Restaurer<input id="imp" type="file" accept=".json,application/json" style="position:absolute;width:1px;height:1px;min-height:0;opacity:0;padding:0"></label><button class="b alt" data-a="csv">Exporter en CSV</button></div></section>
  <section class="panel stack"><h2>Prix</h2><label style="max-width:260px">1 dollar vaut (en euros)<input id="rate" inputmode="decimal" value="${esc(String(db.rate).replace('.', ','))}"></label><p class="dim sm">${db.rateAt ? `Taux mis à jour le ${date(db.rateAt)}.` : 'Taux approximatif, il se met à jour avec les prix.'}</p>
  <p class="sm">Pokémon et Magic : tendance Cardmarket, fournie par TCGdex et Scryfall. One Piece : prix de marché TCGplayer, fourni par OPTCG API. La cote ne tient pas compte de l’état ni de la langue : ajuste-la avec un prix manuel si besoin.</p><p class="dim sm">Application de fan, sans lien avec les éditeurs de ces jeux ni avec Cardmarket ou TCGplayer.</p></section></div>`;

const VIEWS = { home, search, sets, wishes, more: moreView };
function render() {
  if (ui.folder && !db.folders.includes(ui.folder)) ui.folder = '';
  main.innerHTML = VIEWS[ui.view]();
  document.querySelectorAll('#nav button').forEach(b => b.dataset.go === ui.view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  mount(main);
  $('meta[name=theme-color]').content = ui.view === 'home' || ui.set ? '#ffd02b' : getComputedStyle(document.body).backgroundColor;
}
let token = 0;
async function load(fn) {
  const me = ++token; ui.err = ''; ui.results = null; ui.busySearch = true; render();
  try { const r = await fn(); if (me !== token) return; r(); } catch (e) { if (me !== token) return; ui.err = e.message; }
  ui.busySearch = false; render();
}
const loadSets = () => { ui.sets = null; return load(async () => { const s = await sources[ui.sGame].sets(ui.lang); return () => { ui.sets = s; if (!s.length) ui.err = 'Aucune extension disponible dans cette langue.'; }; }); };
function go(v) { token++; Object.assign(ui, { view: v, note: '', results: null, set: null, err: '', busySearch: false, shown: 60 }); v === 'sets' ? loadSets() : render(); scrollTo(0, 0); main.classList.remove('in'); void main.offsetWidth; main.classList.add('in'); if (v === 'search') $('#q').focus({ preventScroll: true }); }

/* ---------- Fiches ---------- */
let cur = null, mode = '';
const facts = c => { const s = c.prices?.stats?.[c.finish || 'normal']; return s && Object.values(s).some(x => x !== null) ? `<div class="facts n">${[['Dès', s.low], ['Moy. 1 j', s.d1], ['Moy. 7 j', s.d7], ['Moy. 30 j', s.d30]].map(([a, b]) => `<span class="sm">${a}<b>${eur(b)}</b></span>`).join('')}</div>` : ''; };
const field = (id, t, v, x = '') => `<label>${t}<input id="${id}" value="${esc(v ?? '')}" ${x}></label>`;
const money = (id, t, v) => field(id, t, v == null ? '' : String(v).replace('.', ','), 'inputmode="decimal" placeholder="€" autocomplete="off"');
function openSheet(c, m) {
  cur = c; mode = m;
  const man = !c.ref, u = C.unit({ ...c, grade: c.grade || '' }, db.rate), q = c.prices?.[c.finish || 'normal'], ed = m === 'edit', wish = m === 'wish';
  const art = c.big || c.img;
  sheet.innerHTML = `<form class="sheet${man ? ' plain' : ''}" id="cf" novalidate>${closeBtn}
  ${man ? '' : `<div class="stage">${art ? `<img class="glow" src="${esc(art)}" alt="">` : ''}<div class="tilt">${pic(c, true)}<span class="shine" aria-hidden="true"></span></div></div>`}<div class="stack on-bg body">
  <div><h2 id="sheet-t">${esc(c.name || 'Ajouter à la main')}</h2><p class="dim sm">${esc([c.set, c.number, c.rarity].filter(Boolean).join(' · '))}</p></div>
  ${man ? '' : `<div><p class="total n" id="price">${eur(u)}</p><p class="dim sm" id="src">${esc(srcText(c, q))}</p></div><div id="facts">${facts(c)}</div>`}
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
  <label class="full">Notes<textarea id="i-notes" rows="2">${esc(c.notes)}</textarea></label>`}
  </div><p class="down" id="ferr" role="alert"></p>
  <div class="row acts"><button class="b sun">${ed || (wish && c.id) ? 'Enregistrer' : wish ? 'Ajouter aux envies' : 'Ajouter à ma collection'}</button>${m === 'add' && ui.note ? '<button class="b alt" value="next">Ajouter et scanner la suivante</button>' : ''}
  ${m === 'add' && !man ? '<button type="button" class="b alt" data-a="towish">Mettre dans mes envies</button>' : ''}
  ${wish && c.id ? '<button type="button" class="b alt" data-a="got">Je l’ai achetée</button>' : ''}
  ${ed ? '<button type="button" class="b alt" data-a="sell">Vendre</button>' : ''}${c.id && m !== 'add' ? '<button type="button" class="b bad" data-a="del">Supprimer</button>' : ''}</div>
  <div id="sellbox"></div></div></form>`;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0; mount(sheet);
}
const srcText = (c, q) => c.loading ? 'Chargement du prix…' : c.grade && c.manual == null ? 'Carte gradée : saisis son prix' : c.manual != null ? 'Prix manuel' : !q ? 'Pas de cote pour cette finition' : q.cur === 'USD' ? `${q.src} · ${q.v.toLocaleString('fr-FR', { style: 'currency', currency: 'USD' })} converti` : `Tendance ${q.src}`;
function livePrice() {
  if (!cur?.ref || !$('#price')) return;
  const c = { ...cur, finish: $('#i-fin')?.value || cur.finish || 'normal', grade: $('#i-grade')?.value.trim() || '', manual: $('#i-manual') ? C.num($('#i-manual').value) : cur.manual ?? null };
  $('#price').textContent = eur(C.unit(c, db.rate)); $('#src').textContent = srcText(c, c.prices?.[c.finish]); $('#facts').innerHTML = facts(c);
}
async function openFound(c) {
  const full = { ...c, lang: c.game === 'pokemon' ? c.api : c.game === 'onepiece' ? 'en' : 'fr', finish: c.finishes || 'normal', loading: !c.prices };
  openSheet(full, 'add');
  if (c.prices) return;
  try {
    const d = await sources[c.game].card(c.ref, c.api);
    if (cur !== full) return;
    if (d) { full.prices = d.prices; full.rarity = d.rarity; if (!d.prices.normal && d.prices.foil && $('#i-fin')) $('#i-fin').value = full.finish = 'foil'; }
    full.loading = false; livePrice();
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
    Object.assign(out, { qty, cond: v('cond'), lang: v('lang'), grade: v('grade'), folder: v('folder'), date: v('date') || null, notes: v('notes') });
    let it;
    if (mode === 'edit') {
      it = db.items.find(i => i.id === cur.id); if (!it) return bad('Cette carte a été supprimée dans un autre onglet.');
      if (it.finish !== (out.finish || it.finish) || (it.grade || '') !== out.grade) it.hist = [];
      Object.assign(it, out);
    } else { it = C.addItem(db.items, { ...base(), ...out }); if (cur.fromWish) db.wishes = db.wishes.filter(w => w.id !== cur.fromWish); }
    const u = C.unit(it, db.rate); if (u !== null) it.hist = C.addPoint(it.hist || [], C.day(), u);
  }
  save(); const m = mode; sheet.close(); render(); toast(m === 'add' ? 'Ajoutée à ta collection.' : 'Enregistré.'); if (next) scan();
}

/* ---------- Scan ---------- */
async function scan() {
  const dialog = $('#scan');
  try { (await import('./scanner.js')).openScanner({ dialog, games: { pokemon: 'Pokémon', magic: 'Magic', onepiece: 'One Piece' }, game: ui.sGame, onGame: g => { ui.sGame = g; saveUi(); }, onResult: r => { dialog.close(); scanned(r); } }); }
  catch { toast('Le scan n’a pas pu démarrer. Vérifie ta connexion.'); }
}
async function scanned({ game, list, sure, text, number }) {
  go('search'); document.activeElement?.blur(); ui.note = 'Touche ta carte pour l’ajouter.'; ui.q = number || '';
  let open = false;
  await load(async () => {
    let cards;
    if (number) cards = await sources[game].search(number, ui.lang);
    else if (game === 'magic') {
      const all = []; for (const c of list.slice(0, 3)) all.push(...await sources.magic.prints(c.ref));
      const seen = new Set(), fit = c => (C.numberFits('magic', text, { num: c.number }) ? 2 : 0) + (text.toUpperCase().split(/[^A-Z0-9]+/).includes(c.code.toUpperCase()) ? 1 : 0);
      cards = all.filter(c => !seen.has(c.ref) && seen.add(c.ref)).map(c => [fit(c), c]).sort((a, b) => b[0] - a[0]);
      sure = cards.length === 1 || cards[0]?.[0] === 3 && cards[1]?.[0] < 3; cards = cards.map(x => x[1]);
    } else {
      const res = await Promise.allSettled(list.slice(0, 8).map(async c => await sources[game].card(c.ref, ui.lang) || (game === 'pokemon' && ui.lang !== 'en' ? sources.pokemon.card(c.ref, 'en') : null)));
      cards = res.map(r => r.value).filter(Boolean); if (!cards.length && res.some(r => r.reason)) throw res.find(r => r.reason).reason;
      if (cards[0]?.ref !== list[0].ref) sure = false;
    }
    return () => { ui.results = cards; open = sure && !number && cards.length > 0; if (cards.length > 1) ui.note = open ? 'Mauvaise carte ? Voici les plus proches.' : 'Plusieurs cartes se ressemblent : touche la tienne.'; };
  });
  if (open && ui.view === 'search') openFound(ui.results[0]);
}

/* ---------- Prix ---------- */
async function refresh(force) {
  if (ui.busy) return;
  const stale = [...db.items, ...db.wishes].filter(i => i.ref && sources[i.game] && (force || !(Date.now() - i.at < 20 * 36e5)));
  if (!stale.length) return;
  ui.busy = true; if (ui.view === 'home' && !sheet.open) render();
  let miss = 0, err;
  try { const r = await usdRate(); if (r) { db.rate = r; db.rateAt = C.day(); } } catch { /* on garde le dernier taux connu */ }
  await Promise.all(Object.keys(sources).map(async g => {
    const l = [...new Map(stale.filter(i => i.game === g).map(i => [i.ref, i])).values()]; if (!l.length) return;
    const { out, err: e } = await sources[g].refresh(l); if (e) err = e;
    for (const i of [...db.items, ...db.wishes]) if (i.game === g && out.has(i.ref)) {
      i.prices = out.get(i.ref); i.at = Date.now();
    }
    miss += l.filter(i => !out.has(i.ref)).length;
  }));
  for (const i of db.items) { const u = C.unit(i, db.rate); if (u !== null) i.hist = C.addPoint(i.hist || [], C.day(), u); }
  ui.busy = false; save(); if (!sheet.open && ['home', 'wishes'].includes(ui.view)) render();
  if (miss) toast(`${miss} prix non mis à jour. ${err?.message || 'Carte absente de la source.'}`); else if (force) toast('Prix à jour.');
}
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); }

/* ---------- Actions ---------- */
const acts = {
  only: v => { ui.game = ui.game === v ? '' : v; render(); }, try: v => { $('#q').value = v; $('#sf').requestSubmit(); },
  scan,
  close: () => sheet.close(), refresh: () => refresh(true), manual: () => openSheet({ game: 'pokemon', kind: 'card' }, 'add'),
  range: v => { ui.range = +v; saveUi(); render(); }, more: () => { ui.shown += 60; ui.view === 'home' ? $('#list').innerHTML = list() : render(); },
  sgame: v => { ui.sGame = v; ui.setQ = ''; saveUi(); go(ui.view); },
  item: v => openSheet(db.items.find(i => i.id === v), 'edit'), found: v => openFound(ui.results[v]), wish: v => openSheet(db.wishes.find(w => w.id === v), 'wish'),
  set: v => { ui.set = ui.sets[v]; ui.shown = 60; scrollTo(0, 0); load(async () => { const r = await sources[ui.sGame].setCards(ui.set.id, ui.lang); return () => { ui.results = r; }; }); },
  back: () => { token++; ui.set = ui.results = null; ui.err = ''; ui.busySearch = false; ui.sets ? render() : loadSets(); },
  towish: () => openSheet({ ...cur, finish: $('#i-fin')?.value || cur.finish, id: null }, 'wish'),
  got: () => openSheet({ ...cur, fromWish: cur.id, id: null }, 'add'),
  del: () => { const wish = mode === 'wish'; if (!confirm(`Supprimer « ${cur.name} » ${wish ? 'de tes envies' : 'de ta collection'} ?`)) return; const k = wish ? 'wishes' : 'items'; db[k] = db[k].filter(i => i.id !== cur.id); save(); sheet.close(); render(); },
  sell: () => { const u = C.unit(cur, db.rate); $('#sellbox').innerHTML = `<h3 style="margin-bottom:10px">Vendre</h3><div class="f">${field('s-qty', `Quantité (sur ${cur.qty})`, 1, 'inputmode="numeric"')}${money('s-price', 'Prix de vente (unité)', u === null ? null : Math.round(u * 100) / 100)}<button type="button" class="b full" data-a="sellok">Confirmer la vente</button></div>`; $('#s-qty').focus(); },
  sellok: () => { if (!C.sell(db, cur.id, Number($('#s-qty').value) | 0, C.num($('#s-price').value), C.day())) { $('#ferr').textContent = 'Vérifie la quantité et le prix de vente.'; return; } save(); sheet.close(); render(); toast('Vente enregistrée.'); },
  rms: v => { if (!confirm('Retirer cette vente de l’historique ? La carte ne revient pas dans ta collection.')) return; db.sales.splice(+v, 1); save(); render(); },
  ren: v => { const o = db.folders[v], n = prompt('Nouveau nom du classeur', o)?.trim().slice(0, 60); if (!n || n === o) return; if (db.folders.includes(n)) return toast('Ce nom existe déjà.'); db.folders[v] = n; db.items.forEach(i => i.folder === o && (i.folder = n)); for (const s of Object.values(db.snaps)) if (o in s) { s[n] = s[o]; delete s[o]; } if (ui.folder === o) ui.folder = n; save(); render(); },
  rmf: v => { if (!confirm(`Supprimer le classeur « ${db.folders[v]} » ?`)) return; db.folders.splice(+v, 1); save(); render(); },
  json: () => download(`classeur-${C.day()}.json`, JSON.stringify(db), 'application/json'),
  csv: () => download(`classeur-${C.day()}.csv`, C.toCsv([['Classeur', 'Jeu', 'Nom', 'Extension', 'Numéro', 'Finition', 'État', 'Langue', 'Gradation', 'Quantité', 'Prix payé', 'Valeur unitaire', 'Date d’achat', 'Notes'], ...db.items.map(i => { const u = C.unit(i, db.rate); return [i.folder, GAMES[i.game], i.name, i.set, i.number, i.kind === 'sealed' ? 'Scellé' : finName(i.game, i.finish), i.cond, LANGS[i.lang] || i.lang, i.grade, i.qty, i.paid, u === null ? null : Math.round(u * 100) / 100, i.date, i.notes]; })]), 'text/csv;charset=utf-8'),
};
document.addEventListener('click', e => {
  if (e.target === sheet) return sheet.close();
  const b = e.target.closest('button[data-a],button[data-go]'); if (!b) return;
  if (b.type === 'submit' && b.form) e.preventDefault();
  b.dataset.go ? go(b.dataset.go) : acts[b.dataset.a](b.dataset.v);
});
document.addEventListener('submit', e => {
  e.preventDefault(); const id = e.target.id;
  if (id === 'cf') submit(e.submitter?.value === 'next');
  if (id === 'sf') { ui.q = $('#q').value.trim(); if (ui.q.length < 2) return toast('Tape au moins deux caractères.'); ui.shown = 60; ui.note = ''; $('#q').blur(); load(async () => { const r = await sources[ui.sGame].search(ui.q, ui.lang); return () => { ui.results = C.rank(r, ui.q); }; }); }
  if (id === 'ff') { const n = $('#newf').value.trim(); if (!n) return; if (db.folders.includes(n)) return toast('Ce nom existe déjà.'); db.folders.push(n); save(); render(); }
});
document.addEventListener('input', e => {
  const { id, value } = e.target;
  if (id === 'find') { ui.find = value; ui.shown = 60; $('#list').innerHTML = list(); }
  if (id === 'setq') { ui.setQ = value; $('#setl').innerHTML = setList(); }
  if (['i-fin', 'i-grade', 'i-manual'].includes(id)) livePrice();
});
document.addEventListener('change', async e => {
  const { id, value } = e.target;
  if (id === 'folder') { ui.folder = value; saveUi(); render(); }
  if (id === 'fgame' || id === 'fsort') { ui[id.slice(1)] = value; saveUi(); $('#list').innerHTML = list(); }
  if (id === 'lang') { ui.lang = value; saveUi(); go(ui.view); }
  if (id === 'rate') { const n = C.num(value); if (!n) return toast('Saisis un taux, par exemple 0,9.'); db.rate = n; db.rateAt = null; save(); toast('Taux enregistré.'); }
  if (id === 'imp' && e.target.files[0]) {
    try { const d = C.cleanDb(JSON.parse(await e.target.files[0].text())); if (confirm(`Remplacer ta collection actuelle (${db.items.length} lignes) par la sauvegarde (${d.items.length} lignes) ?`)) { db = d; save(); toast('Sauvegarde restaurée.'); } }
    catch (x) { toast(x instanceof SyntaxError ? 'Ce fichier n’est pas une sauvegarde de Classeur.' : x.message); }
    render();
  }
});
// La carte de la fiche suit le doigt ou la souris, comme quand on l'incline pour voir l'holo.
if (!matchMedia('(prefers-reduced-motion:reduce)').matches) {
  sheet.addEventListener('pointermove', e => { const t = e.target.closest('.tilt'); if (!t) return; const r = t.parentElement.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5; t.style.transform = `perspective(900px) rotateY(${x * 24}deg) rotateX(${-y * 18}deg)`; t.lastElementChild.style.transform = `translateX(${x * 90}%)`; });
  for (const ev of ['pointerout', 'pointerup', 'pointercancel']) sheet.addEventListener(ev, e => { const t = e.target.closest('.tilt'); if (t && !t.contains(e.relatedTarget)) t.style.transform = t.lastElementChild.style.transform = ''; });
}
sheet.addEventListener('close', () => { cur = null; sheet.innerHTML = ''; });

/* ---------- Démarrage ---------- */
try { idb = await open(); db = await kv('readonly', s => s.get('db')) || db; } catch { toast('Stockage indisponible : ta collection ne sera pas gardée (navigation privée ?).'); }
render();
if (db.items.length && idb) save();
navigator.storage?.persist?.();
refresh(false);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
