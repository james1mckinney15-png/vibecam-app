// Offline: cache every app file on install, serve cache first, refresh the cache in the background.
const V = 'vibecam-v14';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'vendor/dxf-parser.js', 'ver.js',
  'fonts/figtree-latin-400-normal.woff2', 'fonts/figtree-latin-600-normal.woff2', 'fonts/figtree-latin-700-normal.woff2', 'fonts/figtree-latin-800-normal.woff2',
  'src/ui/app.js', 'src/ui/util.js', 'src/ui/grid.js', 'src/ui/paths.js', 'src/ui/jobs.js', 'src/ui/ai.js', 'src/ui/icons.js',
  'src/core/geom.js', 'src/core/shapes.js', 'src/core/offsets.js', 'src/core/haas.js', 'src/core/macrosim.js', 'src/core/pocket.js', 'src/core/toolpaths.js', 'src/core/dxf.js', 'src/core/edit.js', 'src/core/jobtree.js', 'src/core/airead.js', 'src/core/samples.js',
];
// cache: 'reload' skips the browser's HTTP cache so a new version never stores an old file.
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
// A copy older than POPUP_FROM has no update popup yet, so it is moved to this version once, at once.
// From POPUP_FROM on, ver.js asks Yes / No before a clean reinstall. Saved jobs are never touched (they live in localStorage).
const POPUP_FROM = 14;
const num = k => +(/(\d+)$/.exec(k) || [0, 0])[1];
// The reload runs after activation ends: page loads wait for an activating worker, so waiting on them here would deadlock.
self.addEventListener('activate', e => {
  const p = caches.keys().then(ks => { const old = ks.filter(k => k !== V && /^vibeca[dm]-/.test(k)); return Promise.all(old.map(k => caches.delete(k))).then(() => self.clients.claim()).then(() => old.some(k => /^vibecam-v/.test(k) && num(k) < POPUP_FROM)); });
  e.waitUntil(p);
  p.then(move => move && self.clients.matchAll({ type: 'window' }).then(cs => cs.forEach(c => c.navigate(c.url).catch(() => {})))).catch(() => {});
});
self.addEventListener('message', e => { if (e.data && e.data.type === 'version' && e.ports[0]) e.ports[0].postMessage(V); }); // page's version label and Update ready notice (ver.js)
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.searchParams.has('live')) return;   // ver.js reads the live sw.js; never from or into the saved copy
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => {
    const net = fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); } return r; }).catch(() => hit);
    if (hit) return hit;
    // Offline and not cached: a page load gets the app shell (never the browser's offline page); anything else fails cleanly.
    return net.then(r => r || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))
      .then(r => r || Response.error());
  }));
});
