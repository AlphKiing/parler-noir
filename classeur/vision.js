// Reconnaissance d'une carte par son illustration : redressement, empreinte, comparaison.
// Fonctions pures, utilisées à l'identique par l'appli (scan-worker.js) et par l'outil qui fabrique l'index (tools/index.mjs).
// Une image est { data: RGBA ou RGB, w, h, ch }. Un quadrilatère est [hautGauche, hautDroit, basDroit, basGauche] en pixels.

export const BYTES = 40, WORDS = BYTES / 4; // 256 bits de lumière + 64 bits de couleur
const S = 32, K = 16;
const COS = Array.from({ length: K }, (_, u) => Float32Array.from({ length: S }, (_, x) => Math.cos((2 * x + 1) * u * Math.PI / (2 * S))));

// Réduction par moyenne de surface : même résultat dans le navigateur et à la fabrication.
export function shrink(img, w) {
  const h = Math.round(img.h * w / img.w), out = new Uint8ClampedArray(w * h * 3), fx = img.w / w, fy = img.h / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor(x * fx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * fx)), y0 = Math.floor(y * fy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * fy));
    let r = 0, g = 0, b = 0, n = 0;
    for (let j = y0; j < y1 && j < img.h; j++) for (let i = x0; i < x1 && i < img.w; i++) { const p = (j * img.w + i) * img.ch; r += img.data[p]; g += img.data[p + 1]; b += img.data[p + 2]; n++; }
    const o = (y * w + x) * 3; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
  }
  return { data: out, w, h, ch: 3 };
}

// Homographie du carré unité vers un quadrilatère.
export function homography([a, b, c, d]) {
  const dx1 = b[0] - c[0], dx2 = d[0] - c[0], sx = a[0] - b[0] + c[0] - d[0], dy1 = b[1] - c[1], dy2 = d[1] - c[1], sy = a[1] - b[1] + c[1] - d[1];
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9, g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det;
  return [b[0] - a[0] + g * b[0], d[0] - a[0] + h * d[0], a[0], b[1] - a[1] + g * b[1], d[1] - a[1] + h * d[1], a[1], g, h];
}
export const at = (H, u, v) => { const z = H[6] * u + H[7] * v + 1; return [(H[0] * u + H[1] * v + H[2]) / z, (H[3] * u + H[4] * v + H[5]) / z]; };

// Empreinte : signes des basses fréquences (DCT) de la luminosité et de la couleur, peu sensibles à l'éclairage et au flou.
const INSET = .035, lum = new Float32Array(S * S), cb = new Float32Array(S * S), cr = new Float32Array(S * S), tmp = new Float32Array(K * S);
function dct(src, k, out) {
  for (let u = 0; u < k; u++) for (let y = 0; y < S; y++) { let s = 0; const c = COS[u]; for (let x = 0; x < S; x++) s += src[y * S + x] * c[x]; tmp[u * S + y] = s; }
  for (let v = 0; v < k; v++) for (let u = 0; u < k; u++) { let s = 0; const c = COS[v]; for (let y = 0; y < S; y++) s += tmp[u * S + y] * c[y]; out[v * k + u] = s; }
  out[0] = 0;
}
const L = new Float32Array(K * K), C1 = new Float32Array(36), C2 = new Float32Array(36);
export function fingerprint(img, quad, out = new Uint32Array(WORDS), off = 0) {
  const H = homography(quad), { data, w, h, ch } = img, M = S * 2;
  lum.fill(0); cb.fill(0); cr.fill(0);
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const [X, Y] = at(H, INSET + (i + .5) / M * (1 - 2 * INSET), INSET + (j + .5) / M * (1 - 2 * INSET));
    const px = Math.min(w - 1.001, Math.max(0, X - .5)), py = Math.min(h - 1.001, Math.max(0, Y - .5)), ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy;
    const p = (iy * w + ix) * ch, q = p + w * ch, k = (j >> 1) * S + (i >> 1);
    const a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy;
    const R = data[p] * a + data[p + ch] * b + data[q] * c + data[q + ch] * d, G = data[p + 1] * a + data[p + ch + 1] * b + data[q + 1] * c + data[q + ch + 1] * d, B = data[p + 2] * a + data[p + ch + 2] * b + data[q + 2] * c + data[q + ch + 2] * d;
    const l = .299 * R + .587 * G + .114 * B; lum[k] += l; cb[k] += B - l; cr[k] += R - l;
  }
  dct(lum, K, L); dct(cb, 6, C1); dct(cr, 6, C2);
  for (let i = 0; i < WORDS; i++) out[off + i] = 0;
  let n = 0; const bit = v => { if (v > 0) out[off + (n >> 5)] |= 1 << (n & 31); n++; };
  for (let i = 0; i < 256; i++) bit(L[i]);
  for (let i = 1; i < 33; i++) bit(C1[i]);
  for (let i = 1; i < 33; i++) bit(C2[i]);
  return out;
}

/* ---------- Recherche des bords de la carte autour du cadre affiché ---------- */
export function guide(w, h, fill = .84) { const ch = Math.min(h * fill, w * fill * 88 / 63), cw = ch * 63 / 88, x = (w - cw) / 2, y = (h - ch) / 2; return [[x, y], [x + cw, y], [x + cw, y + ch], [x, y + ch]]; }

export function findQuad(img, g, reach = .13) {
  const { data, w, h, ch } = img, cw = g[1][0] - g[0][0], cc = [(g[0][0] + g[2][0]) / 2, (g[0][1] + g[2][1]) / 2];
  const px = (x, y, c) => data[(Math.max(0, Math.min(h - 1, y | 0)) * w + Math.max(0, Math.min(w - 1, x | 0))) * ch + c];
  const lines = [];
  for (let s = 0; s < 4; s++) {
    const A = g[s], B = g[(s + 1) % 4], len = Math.hypot(B[0] - A[0], B[1] - A[1]), t = [(B[0] - A[0]) / len, (B[1] - A[1]) / len];
    let nrm = [t[1], -t[0]]; if ((cc[0] - A[0]) * nrm[0] + (cc[1] - A[1]) * nrm[1] > 0) nrm = [-nrm[0], -nrm[1]]; // vers l'extérieur
    const R = Math.round(cw * reach), pts = [];
    for (let k = 0; k < 36; k++) {
      const u = len * (.08 + .84 * k / 35), ox = A[0] + t[0] * u, oy = A[1] + t[1] * u, e = [];
      for (let r = -R; r <= R; r++) {
        let m = 0;
        for (let c = 0; c < 3; c++) {
          let o = 0, i = 0;
          for (let q = 1; q <= 2; q++) for (let z = -1; z <= 1; z++) { o += px(ox + nrm[0] * (r + q) + t[0] * z, oy + nrm[1] * (r + q) + t[1] * z, c); i += px(ox + nrm[0] * (r - q) + t[0] * z, oy + nrm[1] * (r - q) + t[1] * z, c); }
          m += Math.abs(o - i) / 6;
        }
        e.push(m);
      }
      for (let i = 1; i < e.length - 1; i++) if (e[i] > 14 && e[i] >= e[i - 1] && e[i] > e[i + 1]) pts.push([u, i - R, Math.min(e[i], 90)]);
    }
    // Droite qui passe par le plus de points ; à égalité, la plus à l'extérieur (le bord, pas le cadre imprimé).
    let best = null;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j += 1 + (pts.length >> 6)) {
      const du = pts[j][0] - pts[i][0]; if (Math.abs(du) < len * .3) continue;
      const m = (pts[j][1] - pts[i][1]) / du; if (Math.abs(m) > .14) continue;
      const q = pts[i][1] - m * pts[i][0]; let sc = 0;
      for (const p of pts) if (Math.abs(p[1] - m * p[0] - q) < 1.3) sc += 30 + p[2];
      sc *= 1 + .5 * (q + m * len / 2) / R;
      if (!best || sc > best.sc) best = { sc, m, q };
    }
    if (!best || best.sc < 36 * 22) best = { m: 0, q: 0, weak: true };
    const P = u => [A[0] + t[0] * u + nrm[0] * (best.m * u + best.q), A[1] + t[1] * u + nrm[1] * (best.m * u + best.q)];
    lines.push({ p: P(0), q: P(len), weak: best.weak });
  }
  const X = (a, b) => { const [x1, y1] = a.p, [x2, y2] = a.q, [x3, y3] = b.p, [x4, y4] = b.q, d = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4), e = x1 * y2 - y1 * x2, f = x3 * y4 - y3 * x4; return [(e * (x3 - x4) - (x1 - x2) * f) / d, (e * (y3 - y4) - (y1 - y2) * f) / d]; };
  return { quad: [X(lines[3], lines[0]), X(lines[0], lines[1]), X(lines[1], lines[2]), X(lines[2], lines[3])], weak: lines.filter(l => l.weak).length };
}

const moved = (q, s, dx, dy, a) => {
  const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4, w = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), c = Math.cos(a) * s, n = Math.sin(a) * s;
  return q.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * n + dx * w, cy + (x - cx) * n + (y - cy) * c + dy * w]);
};
// Petites variations de position autour de chaque hypothèse : rattrape un cadrage approximatif.
export function variants(quad, wide) {
  const out = [quad];
  for (const s of wide ? [.92, .96, 1, 1.04, 1.08] : [.97, 1, 1.03]) for (const [dx, dy] of wide ? [[0, 0], [.03, 0], [-.03, 0], [0, .03], [0, -.03]] : [[0, 0], [.015, 0], [-.015, 0], [0, .015], [0, -.015]]) for (const a of wide ? [-.035, 0, .035] : [0]) out.push(moved(quad, s, dx, dy, a));
  return out;
}

const pop = v => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; };
export function search(index, prints, top = 40) {
  const n = index.length / WORDS, m = prints.length / WORDS, dist = new Uint16Array(n).fill(999), by = new Uint16Array(n);
  for (let q = 0; q < m; q++) {
    const o = q * WORDS;
    for (let i = 0, p = 0; i < n; i++, p += WORDS) {
      let d = pop(index[p] ^ prints[o]) + pop(index[p + 1] ^ prints[o + 1]) + pop(index[p + 2] ^ prints[o + 2]) + pop(index[p + 3] ^ prints[o + 3]);
      if (d >= 58) continue; // déjà trop loin sur les fréquences les plus basses
      for (let k = 4; k < WORDS; k++) d += pop(index[p + k] ^ prints[o + k]);
      if (d < dist[i]) { dist[i] = d; by[i] = q; }
    }
  }
  const ids = []; for (let i = 0; i < n; i++) if (dist[i] < 999) ids.push(i);
  return ids.sort((a, b) => dist[a] - dist[b]).slice(0, top).map(i => ({ i, d: dist[i], q: by[i] }));
}

// Toutes les hypothèses pour une photo, puis les cartes les plus proches.
export function recognise(frame, index, fills = [.84]) {
  const quads = [];
  for (const f of fills) {
    const small = shrink(frame, Math.round(150 / (guide(1000, 1000 * frame.h / frame.w, f)[1][0] - guide(1000, 1000 * frame.h / frame.w, f)[0][0]) * 1000)), g = guide(small.w, small.h, f), e = findQuad(small, g);
    const k = frame.w / small.w, add = (q, wide) => variants(q, wide).forEach(v => quads.push({ small, v, full: v.map(p => [p[0] * k, p[1] * k]) }));
    add(e.quad, false); add(g, true);
  }
  const prints = new Uint32Array(quads.length * WORDS);
  quads.forEach((q, i) => fingerprint(q.small, q.v, prints, i * WORDS));
  return search(index, prints).map(r => ({ i: r.i, d: r.d, quad: quads[r.q].full }));
}

/* ---------- Bande du bas, redressée, pour lire le numéro ---------- */
export const ZONES = { // zones où chaque jeu imprime son numéro, puis zone de secours plus large
  pokemon: [[[.03, .935, .42, .985], [.6, .935, .97, .985]], [[.03, .925, .97, .99]]],
  onepiece: [[[.72, .925, .94, .988]], [[.5, .92, .96, .995]]],
  magic: [[[.03, .925, .45, .985]], [[.03, .905, .6, .995]]],
};
export function strip(img, quad, [u0, v0, u1, v1], cardW = 1500) {
  const w = Math.round((u1 - u0) * cardW), h = Math.round((v1 - v0) * cardW * 88 / 63), H = homography(quad), g = new Float32Array(w * h), { data, ch } = img;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [X, Y] = at(H, u0 + (x + .5) / w * (u1 - u0), v0 + (y + .5) / h * (v1 - v0)), px = Math.min(img.w - 1.001, Math.max(0, X - .5)), py = Math.min(img.h - 1.001, Math.max(0, Y - .5));
    const ix = px | 0, iy = py | 0, a = px - ix, b = py - iy, p = (iy * img.w + ix) * ch, q = p + img.w * ch, l = i => .299 * data[i] + .587 * data[i + 1] + .114 * data[i + 2];
    g[y * w + x] = (l(p) * (1 - a) + l(p + ch) * a) * (1 - b) + (l(q) * (1 - a) + l(q + ch) * a) * b;
  }
  return { data: g, w, h };
}
// Contraste local : texte sombre sur fond blanc, quel que soit l'éclairage. light = le texte imprimé est clair.
export function legible({ data, w, h }, light, pad = 12, rad = 18) {
  const I = new Float64Array((w + 1) * (h + 1)), D = new Float32Array(w * h), W = w + 2 * pad, HH = h + 2 * pad, out = new Uint8ClampedArray(W * HH * 4).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0, r = 0; x < w; x++) { r += data[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + r; }
  let sd = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - rad), x1 = Math.min(w, x + rad + 1), y0 = Math.max(0, y - rad), y1 = Math.min(h, y + rad + 1);
    const d = (data[y * w + x] - (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0))) * (light ? -1 : 1);
    D[y * w + x] = d; sd += d * d;
  }
  sd = Math.sqrt(sd / D.length) || 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = ((y + pad) * W + x + pad) * 4; out[o] = out[o + 1] = out[o + 2] = 200 + D[y * w + x] / sd * 80; }
  return { data: out, w: W, h: HH };
}
