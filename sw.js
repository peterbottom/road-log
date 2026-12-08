// Keeps the app opening without reception. Fresh files are used whenever there is a connection.
const CACHE = 'roadlog-v1';
const FILES = ['./', 'index.html', 'styles.css', 'config.js', 'core.js', 'app.js', 'reports.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith('roadlog-') && k !== CACHE).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 4000);   // weak signal: don't hang
    try {
      const res = await fetch(e.request.url, {signal: ctl.signal, cache: 'no-cache'});
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch {
      return (await cache.match(e.request, {ignoreSearch: true})) || (await cache.match('index.html'));
    } finally { clearTimeout(timer); }
  })());
});
