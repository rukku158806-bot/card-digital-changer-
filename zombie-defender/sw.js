// Caches everything on first visit so the game runs with no internet.
const CACHE = 'lastgate-v1';
const FILES = [
  "./",
  "index.html",
  "game.js",
  "manifest.webmanifest",
  "icon-192.png",
  "icon-512.png",
  "assets/hero_gun.png",
  "assets/hero_machine.png",
  "assets/soldier1.png",
  "assets/soldier2.png",
  "assets/soldier3.png",
  "assets/soldier4.png",
  "assets/zombie1.png",
  "assets/zombie2.png",
  "assets/robot.png",
  "assets/grass.png",
  "assets/dirt.png",
  "assets/stone.png",
  "assets/sand.png",
  "assets/block.png",
  "assets/block2.png",
  "assets/bush.png",
  "assets/bushs.png",
  "assets/rock1.png",
  "assets/rock2.png",
  "assets/rock3.png",
  "assets/tbase.png",
  "assets/tgun.png",
  "assets/tdouble.png",
  "assets/tcannon.png",
  "assets/rocket.png",
  "assets/rocket2.png",
  "assets/splat.png",
  "assets/splat2.png",
  "assets/spark.png",
  "assets/fire.png"
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).then(resp => {
    const copy = resp.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy));
    return resp;
  }).catch(() => caches.match('index.html'))));
});
