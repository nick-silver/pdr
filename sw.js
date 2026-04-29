// sw.js — service worker. Two named caches.
//
// IMPORTANT: When you change SHELL_URLS or ship any update to a shell file
// (HTML/CSS/JS/manifest), bump SHELL_CACHE (e.g. v1 → v2). Otherwise users
// keep the old cached copy until they manually clear cache.
//
// ASSETS_CACHE holds /data/images/* and is invalidated only when its
// version bumps; image bytes are immutable so this is rare.

const SHELL_CACHE = 'pdr-shell-v2';
const ASSETS_CACHE = 'pdr-assets-v1';

// Files that make up the app shell. Hardcoded list — update when files
// are added/removed/renamed (and bump SHELL_CACHE version).
const SHELL_URLS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.webmanifest',
  './js/db.js',
  './js/quiz.js',
  './js/render.js',
  './js/srs.js',
  './js/stats.js',
  './js/storage.js',
  './js/backup.js',
  './js/pwa.js',
  './data/db.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // Use individual adds so a single missing file doesn't abort install
    await Promise.all(SHELL_URLS.map(async (url) => {
      try { await cache.add(url); }
      catch (e) { console.warn('shell precache miss:', url, e); }
    }));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL_CACHE, ASSETS_CACHE]);
    const names = await caches.keys();
    await Promise.all(names.map((n) => (keep.has(n) ? null : caches.delete(n))));
    await self.clients.claim();
  })());
});

function isImageRequest(url) {
  return url.pathname.includes('/data/images/');
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (isImageRequest(url)) {
    // cache-first, network fallback (writes to ASSETS_CACHE)
    event.respondWith((async () => {
      const cache = await caches.open(ASSETS_CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      } catch (e) {
        return new Response('', { status: 504, statusText: 'offline' });
      }
    })());
    return;
  }

  // shell: stale-while-revalidate
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const hit = await cache.match(req);
    const networkPromise = fetch(req).then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    }).catch(() => null);
    return hit || (await networkPromise) || new Response('', { status: 504 });
  })());
});
