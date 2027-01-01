// Écran de scan : l'illustration est cherchée en continu, puis le numéro est lu pour départager. Tout se passe sur l'appareil.
import { guide, strip, legible, ZONES } from './vision.js';
import { fuse, numberFits, readNumber, NEAR } from './calc.js';

const dir = new URL('scan/', import.meta.url).href;
let worker, seq = 0, ocrP, meta;
const pending = new Map(), lists = new Map();
function ask(msg, transfer = []) {
  if (!worker) {
    worker = new Worker(new URL('scan-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { const p = pending.get(data.id); pending.delete(data.id); data.error ? p?.[1](new Error(data.error)) : p?.[0](data.hits); };
    worker.onerror = () => { for (const p of pending.values()) p[1](new Error('La reconnaissance d’image ne fonctionne pas sur ce navigateur.')); pending.clear(); worker = null; };
  }
  return new Promise((ok, ko) => { pending.set(++seq, [ok, ko]); worker.postMessage({ ...msg, id: seq }, transfer); });
}
const need = async (u, o) => { const r = await fetch(u, o).catch(() => null); if (!r?.ok) throw new Error('Impossible de charger le scan. Vérifie ta connexion.'); return r; };
async function prepare(game) {
  meta ||= await (await need(dir + 'meta.json', { cache: 'no-cache' })).json();
  const v = meta[game].v, url = `${dir}${game}.bin?v=${v}`;
  await Promise.all([ask({ game, url }), lists.has(game) || need(`${dir}${game}.txt?v=${v}`).then(r => r.text()).then(t => lists.set(game, t.split('\n').map(l => { const [ref, num, tot] = l.split('\t'); return { ref, num, tot }; })))]);
  return url;
}
const ocr = () => ocrP ||= (async () => {
  const T = (await import(dir + 'ocr/tesseract.esm.min.js')).default;
  const w = await T.createWorker('eng', 1, { workerPath: dir + 'ocr/worker.min.js', corePath: dir + 'ocr/tesseract-core-simd-lstm.wasm.js', langPath: dir + 'ocr' });
  await w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ/-', user_defined_dpi: '300' });
  return w;
})().catch(e => { ocrP = null; throw e; });
async function readText(game, frame, quad, enough) {
  const w = await ocr(); let txt = '';
  for (const pass of ZONES[game]) {
    for (const z of pass) for (const light of [false, true]) {
      const s = legible(strip(frame, quad, z), light), c = document.createElement('canvas'); c.width = s.w; c.height = s.h;
      c.getContext('2d').putImageData(new ImageData(s.data, s.w, s.h), 0, 0);
      txt += (await w.recognize(c)).data.text + '\n';
    }
    if (enough(txt)) break;
  }
  return txt;
}

const pixels = (src, sx, sy, sw, sh, max) => {
  const k = Math.min(1, max / sw), c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return { canvas: c, get: () => { const d = g.getImageData(0, 0, c.width, c.height); return { data: d.data, w: c.width, h: c.height, ch: 4 }; } };
};

// batch(r, pick) : mode continu pour les lots ; renvoie le message à afficher, et le scan reprend tout seul.
// onResult({ game, list, sure, text, number }) : list = [{ ref, num, d }], number = numéro lu seul quand aucune image ne correspond.
export function openScanner({ dialog, games, game, onGame, onResult, batch }) {
  dialog.innerHTML = `<div class="cam"><video playsinline muted autoplay></video><canvas hidden></canvas><svg aria-hidden="true"><path fill-rule="evenodd"/><path class="cor"/></svg><span class="beam" aria-hidden="true"></span>
  <button class="x" data-s="close" aria-label="Fermer le scan"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg></button></div>
  <div class="ctl"><p role="status" aria-live="polite"></p><div class="picks" hidden></div><div class="seg">${Object.entries(games).map(([k, t]) => `<button data-s="game" data-v="${k}" aria-pressed="${k === game}">${t}</button>`).join('')}</div>
  <div class="row"><button class="b alt" data-s="torch" hidden>Lampe</button><button class="b" data-s="shot">Prendre</button><label class="b alt">Choisir une photo<input type="file" accept="image/*" id="scanfile"></label></div></div>`;
  const q = s => dialog.querySelector(s), video = q('video'), still = q('canvas'), cam = q('.cam'), say = t => { q('[role=status]').textContent = t; };
  let stream, url, closed = false, busy = false, last = [], ready = false, since = 0, run = 0, timer, turn = 0, done = [], gone = 0, chosen = null, camErr = 'Choisis une photo de la carte.';
  const stop = () => { closed = true; clearTimeout(timer); stream?.getTracks().forEach(t => t.stop()); ro.disconnect(); document.removeEventListener('visibilitychange', vis); dialog.onclick = dialog.onchange = dialog.onclose = null; dialog.innerHTML = ''; };
  const ro = new ResizeObserver(() => {
    const w = cam.clientWidth, h = cam.clientHeight, g = guide(w, h), a = { x: g[0][0], y: g[0][1], width: g[1][0] - g[0][0], height: g[3][1] - g[0][1] };
    const x = a.x, y = a.y, X = x + a.width, Y = y + a.height, l = a.width * .16, c = 14, b = q('.beam').style;
    q('.cor').setAttribute('d', `M${x} ${y + l}V${y + c}Q${x} ${y} ${x + c} ${y}H${x + l}M${X - l} ${y}H${X - c}Q${X} ${y} ${X} ${y + c}V${y + l}M${X} ${Y - l}V${Y - c}Q${X} ${Y} ${X - c} ${Y}H${X - l}M${x + l} ${Y}H${x + c}Q${x} ${Y} ${x} ${Y - c}V${Y - l}`);
    Object.assign(b, { left: x + 'px', top: y + 'px', width: a.width + 'px' }); b.setProperty('--h', a.height + 'px');
    q('.cam>svg path').setAttribute('d', `M0 0H${w}V${h}H0ZM${a.x} ${a.y}h${a.width}v${a.height}h${-a.width}Z`);
  });
  ro.observe(cam);

  // Ce que la personne voit à l'écran (la vidéo déborde du cadre), pour que le cadre affiché et le cadre analysé coïncident.
  const grab = () => {
    const W = cam.clientWidth, H = cam.clientHeight, vw = video.videoWidth, vh = video.videoHeight; if (!vw) return null;
    const k = Math.max(W / vw, H / vh), sw = W / k, sh = H / k; return pixels(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 1500);
  };
  const look = async (shot, fills) => {
    const sm = pixels(shot.canvas, 0, 0, shot.canvas.width, shot.canvas.height, 480).get(), k = shot.canvas.width / sm.w;
    const hits = await ask({ game, url, frame: sm, fills }, [sm.data.buffer]), L = lists.get(game);
    return hits.map(h => ({ ...L[h.i], d: h.d, quad: h.quad.map(p => p.map(v => v * k)) }));
  };
  async function finish(shot, cands) {
    const me = run; busy = true; say(cands[0]?.d <= NEAR ? 'Carte reconnue, lecture du numéro…' : 'Lecture du numéro…');
    still.width = shot.canvas.width; still.height = shot.canvas.height; still.getContext('2d').drawImage(shot.canvas, 0, 0); still.hidden = false; cam.classList.add('hit');
    let text = '', frame = shot.get();
    const near = cands.filter(c => c.d <= NEAR), q0 = near.length ? cands[0].quad : guide(frame.w, frame.h);
    try { text = await readText(game, frame, q0, t => game === 'magic' ? true : near.length ? near.some(c => numberFits(game, t, c)) : !!readNumber(game, t)); } catch { /* sans lecture du numéro, l'illustration suffit souvent */ }
    if (closed || me !== run) return;
    const f = fuse(game, cands, text), number = f.list.length ? null : readNumber(game, text);
    if (!f.list.length && !number) { busy = false; still.hidden = true; cam.classList.remove('hit'); last = []; since = Date.now(); say('Carte non reconnue. Remplis bien le cadre et évite les reflets.'); return loop(1500); }
    const r = { game, list: f.list, sure: f.sure, text, number };
    if (!batch) return onResult(r);
    say('Recherche de la cote…'); let msg;
    try { msg = await batch(r, pick); } catch (e) { msg = e.message; }
    if (closed || me !== run) return;
    done = near.map(c => c.ref); gone = 0; busy = false; last = []; since = Date.now(); still.hidden = true; cam.classList.remove('hit'); say(msg); loop(600);
  }
  // Plusieurs cartes possibles : on montre les images, la personne touche la sienne.
  const pick = cards => new Promise(ok => {
    const box = q('.picks'); say('Touche ta carte.'); box.hidden = false; box.innerHTML = '<button class="b alt" data-s="pick" data-v="-1">Aucune</button>';
    cards.slice(0, 12).forEach((c, i) => { const b = document.createElement('button'), im = new Image(), t = document.createElement('span'); b.dataset.s = 'pick'; b.dataset.v = i; im.src = c.img; im.alt = c.name; t.textContent = [c.set, c.number].filter(Boolean).join(' · '); b.append(im, t); box.insertBefore(b, box.lastChild); });
    box.scrollLeft = 0; chosen = i => { chosen = null; box.hidden = true; box.innerHTML = ''; ok(cards[i] || null); };
  });
  const loop = ms => { clearTimeout(timer); if (!closed && stream) timer = setTimeout(tick, ms); };
  async function tick() {
    if (closed || busy || !ready || document.hidden) return loop(400);
    const shot = grab(), me = run; if (!shot) return loop(200);
    try {
      // une fois sur deux la taille du cadre, sinon une carte tenue trop loin ou trop près
      const c = await look(shot, [[.84], [.7], [.84], [1]][turn++ % 4]); if (closed || busy || me !== run) return;
      const top = c.filter(x => x.d <= 66 && x.d <= c[0].d + 6).map(x => x.ref);
      // Mode continu : la même carte n'est recomptée qu'après avoir quitté le cadre.
      if (done.length) { if (top.some(r => done.includes(r))) { gone = 0; return loop(200); } if (!top.length && ++gone < 6) return loop(120); if (!top.length) done = []; }
      if (top.some(r => last.includes(r))) return finish(shot, c);
      if (top.length || turn % 4 === 0) last = top;
      if (Date.now() - since > 9000) { since = Date.now(); say('Toujours rien ? Approche la carte, évite les reflets, ou touche « Prendre ».'); }
    } catch (e) { if (!closed) say(e.message); return loop(3000); }
    loop(120);
  }
  async function load() {
    const me = ++run; chosen?.(-1); ready = false; busy = false; last = []; done = []; still.hidden = true; cam.classList.remove('hit'); say('Préparation du scan… La première fois, quelques secondes de téléchargement.');
    ocr().catch(() => { });
    try { const u = await prepare(game); if (closed || me !== run) return; url = u; ready = true; since = Date.now(); say(stream ? 'Place la carte dans le cadre.' : camErr); loop(0); } catch (e) { if (!closed && me === run) say(e.message); }
  }
  async function start() {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw 0;
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (closed) return s.getTracks().forEach(t => t.stop());
      stream = s; video.srcObject = s; await video.play().catch(() => { });
      const t = s.getVideoTracks()[0]; if (t.getCapabilities?.().torch) q('[data-s=torch]').hidden = false;
      if (ready) { say('Place la carte dans le cadre.'); loop(0); }
    } catch (e) { if (closed) return; q('[data-s=shot]').hidden = true; cam.classList.add('off'); camErr = e?.name === 'NotAllowedError' ? 'L’accès à l’appareil photo est refusé. Autorise-le dans les réglages du navigateur, ou choisis une photo.' : 'Appareil photo indisponible. Choisis une photo de la carte.'; if (ready) say(camErr); }
  }
  const vis = () => { if (!document.hidden) { video.play?.().catch(() => { }); loop(300); } };
  document.addEventListener('visibilitychange', vis);
  async function shoot(shot, fills) { if (!ready || busy || !shot) return; const me = run; busy = true; clearTimeout(timer); say('Analyse…'); try { const c = await look(shot, fills); if (!closed && me === run) await finish(shot, c); } catch (e) { busy = false; if (!closed) { say(e.message); loop(3000); } } }
  let torch = false;
  dialog.onclick = e => {
    const b = e.target.closest('[data-s]'); if (!b) return; const a = b.dataset.s;
    if (a === 'close') dialog.close();
    if (a === 'pick') chosen?.(+b.dataset.v);
    if (a === 'shot') shoot(grab(), [.84, .7, 1]);
    if (a === 'torch') { torch = !torch; stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch }] }).catch(() => { }); b.setAttribute('aria-pressed', torch); }
    if (a === 'game') { game = b.dataset.v; onGame(game); dialog.querySelectorAll('[data-s=game]').forEach(x => x.setAttribute('aria-pressed', x === b)); load(); }
  };
  dialog.onchange = async e => {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
    if (!ready) return say('Encore un instant, le scan se prépare.');
    try { const im = await createImageBitmap(f); await shoot(pixels(im, 0, 0, im.width, im.height, 1500), [.98, .84, .68]); } catch { say('Cette image ne peut pas être lue.'); }
  };
  dialog.onclose = stop;
  dialog.showModal(); start(); load();
}
