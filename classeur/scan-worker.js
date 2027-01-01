import { recognise } from './vision.js';
let game = '', index = null;
onmessage = async ({ data: m }) => {
  try {
    if (m.game !== game || !index) { const r = await fetch(m.url); if (!r.ok) throw 0; index = new Uint32Array(await r.arrayBuffer()); game = m.game; }
    postMessage({ id: m.id, hits: m.frame ? recognise(m.frame, index, m.fills) : [] });
  } catch { index = null; postMessage({ id: m.id, error: 'Impossible de charger la base d’illustrations. Vérifie ta connexion.' }); }
};
