const CACHE = 'ceiling-v19';
const ASSETS = ['./', './index.html', './styles.css', './app.js', './core.js', './themes.js', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
const INDEX = new Request('./index.html');

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('ceiling-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(req);
        if (response.ok) e.waitUntil(cache.put(INDEX, response.clone()));
        return response;
      } catch (_) {
        return (await cache.match(req)) || (await cache.match(INDEX)) ||
          new Response('Ceiling is offline.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
      }
    })());
    return;
  }

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    if (hit) {
      e.waitUntil(fetch(req).then(res => { if (res.ok) return cache.put(req, res.clone()); }).catch(() => {}));
      return hit;
    }
    try {
      const response = await fetch(req);
      if (response.ok) e.waitUntil(cache.put(req, response.clone()));
      return response;
    } catch (_) {
      return new Response('', { status: 504 });
    }
  })());
});
