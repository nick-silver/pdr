// js/pwa.js — page-side helpers for the service worker and image cache.

import { getDb, imageUrl } from './db.js';

const ASSETS_CACHE = 'pdr-assets-v1';
const CONCURRENCY = 6;

export function register() {
  if (typeof navigator === 'undefined') return;
  if (!('serviceWorker' in navigator)) return;
  // Register lazily — don't block init
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((e) => {
      console.warn('SW registration failed:', e);
    });
  });
}

function imageUrlsFromDb() {
  const out = new Set();
  for (const q of Object.values(getDb().questions)) {
    const u = imageUrl(q);
    if (u) out.add(u);
  }
  return [...out];
}

export async function getOfflinePackStatus() {
  if (!('caches' in self)) return { count: 0, totalImages: imageUrlsFromDb().length, supported: false };
  const cache = await caches.open(ASSETS_CACHE);
  const keys = await cache.keys();
  return { count: keys.length, totalImages: imageUrlsFromDb().length, supported: true };
}

export async function clearOfflinePack() {
  if (!('caches' in self)) return;
  await caches.delete(ASSETS_CACHE);
}

export async function installOfflinePack({ onProgress } = {}) {
  if (!('caches' in self)) {
    throw new Error('Cache Storage не підтримується у цьому браузері');
  }
  const urls = imageUrlsFromDb();
  const cache = await caches.open(ASSETS_CACHE);
  let done = 0;
  let failed = 0;

  // Skip URLs already cached (resume support)
  const todo = [];
  for (const url of urls) {
    if (await cache.match(url)) { done++; continue; }
    todo.push(url);
  }
  if (onProgress) onProgress({ done, total: urls.length, failed });

  // Process with bounded concurrency
  let i = 0;
  async function worker() {
    while (i < todo.length) {
      const idx = i++;
      const url = todo[idx];
      try {
        const res = await fetch(url);
        if (res.ok) {
          await cache.put(url, res.clone());
          done++;
        } else {
          failed++;
        }
      } catch (e) {
        if (e && e.name === 'QuotaExceededError') {
          throw new Error('Недостатньо місця на пристрої');
        }
        failed++;
      }
      if (onProgress) onProgress({ done, total: urls.length, failed });
    }
  }
  const workers = Array.from({ length: Math.min(CONCURRENCY, todo.length) }, () => worker());
  await Promise.all(workers);
  return { done, total: urls.length, failed };
}
