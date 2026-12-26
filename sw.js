// Service worker : met l'app en cache pour qu'elle marche hors ligne.
const VERSION='parler-noir-v28';
const FILES=["./", "index.html", "words.json", "phrases.json", "tr.json", "manifest.webmanifest", "fonts/fonts.css", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png", "images/r1.webp", "images/r2.webp", "images/r3.webp", "images/r4.webp", "images/r5.webp", "images/r6.webp", "images/r7.webp", "images/r8.webp", "images/r9.webp", "images/r10.webp", "images/orc1.webp", "images/orc2.webp", "images/spectre.webp", "fonts/AlegreyaSans-400-latin-ext.woff2", "fonts/AlegreyaSans-400-latin.woff2", "fonts/AlegreyaSans-500-latin-ext.woff2", "fonts/AlegreyaSans-500-latin.woff2", "fonts/AlegreyaSans-700-latin-ext.woff2", "fonts/AlegreyaSans-700-latin.woff2", "fonts/AlegreyaSans-800-latin-ext.woff2", "fonts/AlegreyaSans-800-latin.woff2", "fonts/PirataOne-400-latin-ext.woff2", "fonts/PirataOne-400-latin.woff2", "fonts/AlcarinTengwar-Regular.woff2", "sw.js"];
self.addEventListener('install',e=>{e.waitUntil(caches.open(VERSION).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==VERSION&&k!=='pn-voice2').map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(r=>r||fetch(e.request).then(res=>{
    if(res.ok&&new URL(e.request.url).origin===location.origin){const cp=res.clone();caches.open(/\/voice\//.test(e.request.url)?'pn-voice2':VERSION).then(c=>c.put(e.request,cp))}
    return res;
  }).catch(()=>/\/voice\//.test(e.request.url)?Response.error():caches.match('index.html'))));
});
