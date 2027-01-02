// Liaison avec le serveur personnel : sauvegarde, synchronisation entre appareils, photos et ventes Cardmarket.
import { canon, cleanDb, merge3, serverUrl } from './calc.js';
import { setServer } from './sources.js';

// env : { kv, getDb, setDb, wait, localPhoto, putPhoto, onState }. cfg : { url, code, rev, base, at }, rangé hors de la sauvegarde.
export function createSync(env) {
  let cfg = null, running = null, again = false, timer, error = '';
  const call = async (path, opt = {}, c = cfg) => {
    let r;
    try { r = await fetch(c.url + path, { ...opt, headers: { Authorization: 'Bearer ' + c.code, ...opt.headers }, signal: AbortSignal.timeout(opt.ms || 30000) }); }
    catch { throw new Error(navigator.onLine === false ? 'Tu es hors ligne.' : 'Ton serveur ne répond pas.'); }
    if (r.status === 401) throw new Error('Ton serveur refuse ce code.');
    if (r.status === 429) throw new Error('Trop d’essais. Attends dix minutes.');
    if (!r.ok && r.status !== 409 && r.status !== 404) throw new Error(`Ton serveur a répondu par une erreur (${r.status}).`);
    return r;
  };
  const post = (path, method, data) => call(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const keep = () => env.kv('readwrite', s => cfg ? s.put(cfg, 'sync') : s.delete('sync'));
  const use = () => setServer(cfg && (async ids => (await (await post('/v1/prix', 'POST', { ids })).json()).prix));
  const same = (a, b) => canon(a) === canon(b);

  async function pass() {
    const me = cfg;
    for (let k = 0; k < 5; k++) {
      await env.wait(); const r = await (await call('/v1/collection')).json(); if (cfg !== me) return;
      const remote = r.db && cleanDb(r.db);
      if (remote && r.rev !== me.rev) { // le serveur a changé depuis la dernière fois
        const before = cleanDb(env.getDb()), merged = cleanDb(merge3(me.base, before, remote)); if (!same(merged, before)) env.setDb(merged);
        me.base = remote; me.rev = r.rev; await env.wait(); await keep();
      }
      const sent = cleanDb(env.getDb()); if (remote && same(sent, remote)) break;
      const w = await post('/v1/collection', 'PUT', { rev: r.rev, db: sent }); if (cfg !== me) return;
      if (w.status === 409) continue; // un autre appareil vient d'écrire : on reprend avec sa version
      me.rev = (await w.json()).rev; me.base = sent; await keep(); break;
    }
    const d = env.getDb(), ids = new Set([...d.items, ...d.sales].flatMap(i => i.photos || []));
    if (ids.size) {
      const there = new Set(await (await call('/v1/photos')).json());
      for (const id of ids) if (!there.has(id)) { const b = await env.localPhoto(id); if (b) await call('/v1/photos/' + id, { method: 'PUT', body: b, headers: { 'Content-Type': 'image/jpeg' }, ms: 60000 }); if (cfg !== me) return; }
    }
    me.at = Date.now(); await keep();
  }
  function now() {
    if (!cfg) return Promise.resolve(); clearTimeout(timer);
    if (running) { again = true; return running; }
    const lock = f => navigator.locks ? navigator.locks.request('classeur-sync', async () => { const k = await env.kv('readonly', s => s.get('sync')); if (cfg && k?.code === cfg.code && k.url === cfg.url) Object.assign(cfg, k); return f(); }) : f();
    running = lock(pass).then(() => { error = ''; }, e => { error = e.message; }).finally(() => { running = null; env.onState(); if (again) { again = false; later(); } });
    env.onState(); return running;
  }
  const later = () => { if (cfg) { clearTimeout(timer); timer = setTimeout(now, 4000); } };
  return {
    now, later, state: () => cfg && { url: cfg.url, at: cfg.at, busy: !!running, error },
    async start() { cfg = await env.kv('readonly', s => s.get('sync')) || null; use(); now(); },
    async connect(address, code) {
      const url = serverUrl(address); if (!url) throw new Error('Écris l’adresse comme 82.165.1.2, ou ton nom de domaine.');
      const c = { url, code: code.toUpperCase().replace(/[^A-Z0-9]/g, ''), rev: 0, base: null, at: null }; if (!c.code) throw new Error('Il manque le code affiché à la fin de l’installation.');
      const r = await call('/v1/etat', { ms: 15000 }, c); if (!r.ok || !(await r.json()).ok) throw new Error('Cette adresse n’est pas celle d’un serveur Classeur.');
      cfg = c; await keep(); use(); await now(); if (error) throw new Error(error);
    },
    async stop() { cfg = null; error = ''; clearTimeout(timer); use(); await keep(); },
    // Ventes eBay et TCGplayer. saved : seulement ce que le serveur a déjà, sans rien dépenser.
    async web(b) {
      let r; try { r = await fetch(cfg.url + '/v1/ventes-web', { method: 'POST', headers: { Authorization: 'Bearer ' + cfg.code, 'Content-Type': 'application/json' }, body: JSON.stringify(b), signal: AbortSignal.timeout(90000) }); } catch { throw new Error('Ton serveur ne répond pas.'); }
      if (r.status === 404) throw Object.assign(new Error('Ton serveur a besoin d’une mise à jour pour les ventes eBay.'), { code: 'old' });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(d.error || `Ton serveur a répondu par une erreur (${r.status}).`), { code: d.code }); return d;
    },
    // Photo prise sur un autre appareil : on la récupère, puis on la garde ici.
    async photo(id) { if (!cfg) return null; const r = await call('/v1/photos/' + id, { ms: 60000 }); if (!r.ok) return null; const b = new Blob([await r.arrayBuffer()], { type: 'image/jpeg' }); await env.putPhoto(id, b); return b; },
  };
}
