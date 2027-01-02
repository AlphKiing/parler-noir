// Serveur personnel de Classeur : sauvegarde et synchronisation de la collection, photos, ventes Cardmarket.
// Aucune dépendance. Écoute en local ; Caddy s'occupe du HTTPS. Le code d'accès est dans CLASSEUR_CODE.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';
import { webSales } from './ventes-web.mjs';

const DIR = process.env.CLASSEUR_DIR || '/var/lib/classeur', PORT = +process.env.CLASSEUR_PORT || 8787;
const ORIGIN = process.env.CLASSEUR_ORIGIN || 'https://alphkiing.github.io', KEEP = 60, DAY = 864e5;
const flat = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), sha = s => createHash('sha256').update(s).digest();
if (flat(process.env.CLASSEUR_CODE).length < 16) throw new Error('CLASSEUR_CODE manquant ou trop court.');
const CODE = sha(flat(process.env.CLASSEUR_CODE)), p = (...a) => path.join(DIR, ...a);
for (const d of ['copies', 'photos', 'ventes']) fs.mkdirSync(p(d), { recursive: true });

const read = f => { try { return JSON.parse(fs.readFileSync(f)); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const write = (f, data) => { const t = f + '.tmp', h = fs.openSync(t, 'w', 0o600); try { fs.writeFileSync(h, data); fs.fsyncSync(h); } finally { fs.closeSync(h); } fs.renameSync(t, f); };
const fails = new Map(); // tentatives ratées par adresse : 10 en 10 minutes au plus
setInterval(() => fails.clear(), 6e5).unref();

const body = (req, max) => new Promise((ok, ko) => {
  const l = []; let n = 0;
  req.on('data', d => { n += d.length; if (n > max) { l.length = 0; ko(Object.assign(new Error('Trop lourd.'), { status: 413 })); } else l.push(d); });
  req.on('end', () => ok(Buffer.concat(l))); req.on('error', ko);
});
const json = b => { try { return JSON.parse(b); } catch { throw Object.assign(new Error('Données illisibles.'), { status: 400 }); } };

// Efface les photos qui ne servent plus à la collection ni à aucune copie, après deux jours.
function sweep() {
  const used = new Set(), add = o => { for (const i of [...(o?.db?.items || []), ...(o?.db?.sales || [])]) for (const x of i.photos || []) used.add(x); };
  add(read(p('collection.json'))); for (const f of fs.readdirSync(p('copies'))) if (f.endsWith('.json')) add(read(p('copies', f)));
  for (const f of fs.readdirSync(p('photos'))) if (!used.has(f) && Date.now() - fs.statSync(p('photos', f)).mtimeMs > 2 * DAY) fs.unlinkSync(p('photos', f));
}
const tidy = () => { try { sweep(); } catch (e) { console.error('Ménage annulé :', e.message); } }; // une copie illisible : on ne supprime rien
tidy(); setInterval(tidy, DAY).unref();

async function handle(req, res) {
  const send = (s, d, type = 'application/json') => { res.writeHead(s, { 'Content-Type': type }); res.end(d === undefined ? '' : Buffer.isBuffer(d) || typeof d === 'string' ? d : JSON.stringify(d)); };
  const u = new URL(req.url, 'http://x').pathname, m = req.method;
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.headers.origin === ORIGIN) { res.setHeader('Access-Control-Allow-Origin', ORIGIN); res.setHeader('Vary', 'Origin'); }
  if (m === 'OPTIONS') { res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type'); res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST'); res.setHeader('Access-Control-Max-Age', '7200'); return send(204); }
  if (u === '/') return send(200, 'Le serveur de Classeur fonctionne.', 'text/plain; charset=utf-8');
  const ip = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress;
  if ((fails.get(ip) || 0) >= 10) return send(429, { error: 'Trop d’essais.' });
  if (!timingSafeEqual(sha(flat((req.headers.authorization || '').replace(/^Bearer\s+/i, ''))), CODE)) { fails.set(ip, (fails.get(ip) || 0) + 1); return send(401, { error: 'Code refusé.' }); }

  if (u === '/v1/etat' && m === 'GET') return send(200, { ok: true, rev: read(p('collection.json'))?.rev || 0, ventes: read(p('ventes', 'meta.json')), copies: fs.readdirSync(p('copies')).length });
  if (u === '/v1/collection' && m === 'GET') return send(200, read(p('collection.json')) || { rev: 0, db: null });
  if (u === '/v1/collection' && m === 'PUT') {
    const b = json(await body(req, 40e6)); if (b?.db?.v !== 1 || !Array.isArray(b.db.items) || !Number.isInteger(b.rev)) return send(400, { error: 'Collection illisible.' });
    const cur = read(p('collection.json')) || { rev: 0, db: null }; // lecture et écriture sans pause entre les deux : pas de mélange possible
    if (b.rev !== cur.rev) return send(409, cur);
    const day = new Date().toISOString().slice(0, 10), copy = p('copies', day + '.json');
    // Copie du jour : l'état d'avant la première modification du jour.
    if (cur.db && !fs.existsSync(copy)) { write(copy, JSON.stringify(cur)); for (const f of fs.readdirSync(p('copies')).filter(x => x.endsWith('.json')).sort().slice(0, -KEEP)) fs.unlinkSync(p('copies', f)); }
    write(p('collection.json'), JSON.stringify({ rev: cur.rev + 1, at: Date.now(), db: b.db })); return send(200, { rev: cur.rev + 1 });
  }
  if (u === '/v1/photos' && m === 'GET') return send(200, fs.readdirSync(p('photos')).filter(f => !f.endsWith('.tmp')));
  const ph = /^\/v1\/photos\/([\w-]{1,40})$/.exec(u);
  if (ph && m === 'GET') { try { return send(200, fs.readFileSync(p('photos', ph[1])), 'image/jpeg'); } catch { return send(404, { error: 'Photo absente.' }); } }
  if (ph && m === 'PUT') { const b = await body(req, 5e6); if (b[0] !== 0xff || b[1] !== 0xd8) return send(400, { error: 'Ce n’est pas une photo JPEG.' }); write(p('photos', ph[1]), b); return send(200, { ok: true }); }
  if (u === '/v1/prix' && m === 'POST') {
    const ids = json(await body(req, 1e5))?.ids; if (!Array.isArray(ids) || ids.length > 2000) return send(400, { error: 'Liste illisible.' });
    const out = {}, shards = new Map();
    for (const id of ids) { if (!Number.isInteger(id) || id < 1) continue; const k = Math.floor(id / 1000); if (!shards.has(k)) shards.set(k, read(p('ventes', k + '.json')) || {}); const r = shards.get(k)[id]; if (r) out[id] = r; }
    return send(200, { at: read(p('ventes', 'meta.json')), prix: out });
  }
  if (u === '/v1/ventes-web' && m === 'POST') { try { return send(200, await webSales(p('web'), json(await body(req, 1e4)))); } catch (e) { if (!e.code || !e.status) throw e; return send(e.status, { error: e.message, code: e.code }); } }
  send(404, { error: 'Adresse inconnue.' });
}
http.createServer((req, res) => handle(req, res).catch(e => {
  if (!e.status) console.error(req.method, req.url, e); if (res.headersSent) return res.destroy();
  res.writeHead(e.status || 500, { 'Content-Type': 'application/json', Connection: 'close' }); res.end(JSON.stringify({ error: e.status ? e.message : 'Erreur du serveur.' }));
})).listen(PORT, '127.0.0.1', () => console.log(`Classeur : prêt sur le port ${PORT}`));
