# PWA + Backup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the existing PDR Trainer browser app installable as a PWA with full offline support, and add manual JSON export/import for cross-device state transfer.

**Architecture:** Two new isolated layers added to the existing vanilla-JS app. PWA layer = `manifest.webmanifest` + `sw.js` (service worker with two named caches: shell precache + on-demand image pack) + `js/pwa.js` (page-side helpers). Backup layer = `js/backup.js` (pure build/validate functions + thin file-IO wrappers) using a versioned JSON envelope and a new `replaceAllState` helper in `js/storage.js`. UI changes are confined to two new sections in the Settings screen.

**Tech Stack:** Browser-native — Service Worker API, Cache Storage, Blob, FileReader. ES modules, no build step. Tests via `node --test`.

**Spec:** `docs/superpowers/specs/2026-04-29-pwa-and-backup-design.md`

---

## File Structure

**New files:**
- `manifest.webmanifest` — PWA manifest.
- `sw.js` — service worker; handles both caches.
- `icons/icon-192.png`, `icons/icon-512.png`, `icons/icon-maskable-512.png` — app icons.
- `js/pwa.js` — page-side: SW registration, offline-pack install/clear/status.
- `js/backup.js` — `buildExport`, `validateImport` (pure), `exportToFile`, `importFromFile` (file-IO wrappers).
- `tests/backup.test.mjs` — unit tests for `buildExport` and `validateImport`.

**Modified files:**
- `index.html` — manifest link, theme-color, Apple meta tags, two new Settings sections, hidden file input.
- `app.js` — call `pwa.register()` from `init()`; wire new Settings buttons.
- `js/storage.js` — add `replaceAllState(data)`.
- `js/render.js` — render Офлайн status, Резервна копія status, progress bar, error messages.
- `README.md` — add "Install on phone" section.

Each file has one clear responsibility; no module's existing role changes.

---

## Task 1: Add `replaceAllState` to storage.js (TDD)

**Files:**
- Modify: `js/storage.js`
- Test: `tests/backup.test.mjs` (created in Task 6 — for now we only manually verify; Task 6 will retro-test it)

This task makes a tiny addition first so later tasks can call it. The full test for `replaceAllState` is part of the round-trip test in Task 6.

- [ ] **Step 1: Add `replaceAllState` export to `js/storage.js`**

Append this to `js/storage.js` after the `runMigrationV2` function:

```js
// ---------- bulk replace (used by backup import) ----------
export function replaceAllState(data) {
  // Writes all six user-state keys in a fixed order.
  // Caller is expected to reload the page after this.
  if (data.settings !== undefined) writeJson(KEY_SETTINGS, data.settings);
  if (data.cards    !== undefined) writeJson(KEY_CARDS,    data.cards);
  if (data.history  !== undefined) writeJson(KEY_HISTORY,  data.history);
  if (data.exams    !== undefined) writeJson(KEY_EXAMS,    data.exams);
  if (data.daily    !== undefined) writeJson(KEY_DAILY,    data.daily);
  if (data.mistakes !== undefined) writeJson(KEY_MISTAKES, data.mistakes);
}
```

- [ ] **Step 2: Verify existing tests still pass**

Run: `node --test tests/`
Expected: all existing tests pass (this addition is purely additive, no module imports `replaceAllState` yet).

- [ ] **Step 3: Commit**

```bash
git add js/storage.js
git commit -m "feat(storage): add replaceAllState for bulk import"
```

---

## Task 2: Backup module — pure functions (`buildExport`, `validateImport`)

**Files:**
- Create: `js/backup.js`
- Test: `tests/backup.test.mjs`

Pure logic first, written test-first. File-IO wrappers added in Task 3.

- [ ] **Step 1: Write failing tests for `validateImport`**

Create `tests/backup.test.mjs`:

```js
// tests/backup.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

// Minimal localStorage shim so importing storage.js doesn't crash.
const memStore = new Map();
globalThis.localStorage = {
  getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
  setItem: (k, v) => { memStore.set(k, String(v)); },
  removeItem: (k) => { memStore.delete(k); },
  clear: () => { memStore.clear(); },
};

const { buildExport, validateImport } = await import('../js/backup.js');
const storage = await import('../js/storage.js');

function reset() { memStore.clear(); }

test('validateImport rejects non-object', () => {
  const r = validateImport(null);
  assert.equal(r.ok, false);
});

test('validateImport rejects wrong app field', () => {
  const r = validateImport({ app: 'other', version: 1, data: {} });
  assert.equal(r.ok, false);
  assert.match(r.reason, /app/i);
});

test('validateImport rejects wrong version', () => {
  const r = validateImport({ app: 'pdr-trainer', version: 999, data: {} });
  assert.equal(r.ok, false);
  assert.match(r.reason, /version/i);
});

test('validateImport rejects missing data field', () => {
  const r = validateImport({ app: 'pdr-trainer', version: 1 });
  assert.equal(r.ok, false);
  assert.match(r.reason, /data/i);
});

test('validateImport rejects wrong types in data', () => {
  const r = validateImport({
    app: 'pdr-trainer', version: 1,
    data: { cards: 'not-an-object' },
  });
  assert.equal(r.ok, false);
});

test('validateImport accepts envelope with all fields', () => {
  const r = validateImport({
    app: 'pdr-trainer', version: 1,
    data: {
      settings: { dailyNewCap: 10 },
      cards: { '5': { box: 1, dueAt: 0, lastSeen: 0, reps: 0, wrongCount: 0 } },
      history: [{ ts: 1, qid: 5, result: 'good' }],
      exams: [],
      daily: { '2026-01-01': { newCount: 1, reviewCount: 0, correctCount: 1 } },
      mistakes: [42],
    },
  });
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.mistakes, [42]);
});

test('validateImport fills missing optional keys with empties', () => {
  const r = validateImport({ app: 'pdr-trainer', version: 1, data: {} });
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.cards, {});
  assert.deepEqual(r.data.history, []);
  assert.deepEqual(r.data.exams, []);
  assert.deepEqual(r.data.daily, {});
  assert.deepEqual(r.data.mistakes, []);
  // settings can be empty object — caller layers defaults
  assert.deepEqual(r.data.settings, {});
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/backup.test.mjs`
Expected: FAIL — `Cannot find module '../js/backup.js'`.

- [ ] **Step 3: Implement `buildExport` and `validateImport`**

Create `js/backup.js`:

```js
// js/backup.js — export/import the full app state as a JSON envelope.
// Pure functions live up top so they're easy to unit-test under node --test.

import {
  getSettings, getCards, getHistory, getExams, getDaily, getMistakes,
  replaceAllState,
} from './storage.js';

export const APP_ID = 'pdr-trainer';
export const EXPORT_VERSION = 1;

export function buildExport(now = new Date()) {
  return {
    app: APP_ID,
    version: EXPORT_VERSION,
    exportedAt: now.toISOString(),
    data: {
      settings: getSettings(),
      cards:    getCards(),
      history:  getHistory(),
      exams:    getExams(),
      daily:    getDaily(),
      mistakes: getMistakes(),
    },
  };
}

function isPlainObject(x) {
  return x != null && typeof x === 'object' && !Array.isArray(x);
}

export function validateImport(parsed) {
  if (!isPlainObject(parsed)) return { ok: false, reason: 'Не об\u02bcект' };
  if (parsed.app !== APP_ID) return { ok: false, reason: `Невірне поле app: ${parsed.app}` };
  if (parsed.version !== EXPORT_VERSION) return { ok: false, reason: `Несумісна версія: ${parsed.version}` };
  if (!isPlainObject(parsed.data)) return { ok: false, reason: 'Відсутнє поле data' };

  const d = parsed.data;
  if (d.settings !== undefined && !isPlainObject(d.settings)) return { ok: false, reason: 'settings має бути об\u02bcектом' };
  if (d.cards    !== undefined && !isPlainObject(d.cards))    return { ok: false, reason: 'cards має бути об\u02bcектом' };
  if (d.daily    !== undefined && !isPlainObject(d.daily))    return { ok: false, reason: 'daily має бути об\u02bcектом' };
  if (d.history  !== undefined && !Array.isArray(d.history))  return { ok: false, reason: 'history має бути масивом' };
  if (d.exams    !== undefined && !Array.isArray(d.exams))    return { ok: false, reason: 'exams має бути масивом' };
  if (d.mistakes !== undefined && !Array.isArray(d.mistakes)) return { ok: false, reason: 'mistakes має бути масивом' };

  const filled = {
    settings: d.settings ?? {},
    cards:    d.cards    ?? {},
    history:  d.history  ?? [],
    exams:    d.exams    ?? [],
    daily:    d.daily    ?? {},
    mistakes: d.mistakes ?? [],
  };
  return { ok: true, data: filled };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/backup.test.mjs`
Expected: PASS for all 7 tests.

- [ ] **Step 5: Add round-trip test**

Append to `tests/backup.test.mjs`:

```js
test('round-trip: buildExport -> validateImport -> replaceAllState yields identical state', () => {
  reset();
  // Seed via storage's own setters to simulate real state
  storage.saveSettings({ dailyNewCap: 7, examTimerSec: 600 });
  storage.saveCard(42, { box: 3, dueAt: 1000, lastSeen: 500, reps: 2, wrongCount: 1 });
  storage.appendHistory({ ts: 100, qid: 42, result: 'good' });
  storage.appendExam({ ts: 200, score: 18, total: 20, durationSec: 900, passed: true });
  storage.incrementDaily('2026-01-01', { newCount: 1, reviewCount: 0, correctCount: 1 });
  storage.addMistakes([7, 8]);

  const exported = buildExport();
  assert.equal(exported.app, 'pdr-trainer');
  assert.equal(exported.version, 1);

  // Wipe state, then re-import
  reset();
  const v = validateImport(JSON.parse(JSON.stringify(exported)));
  assert.equal(v.ok, true);
  storage.replaceAllState(v.data);

  // Verify we got the same things back through accessors
  assert.equal(storage.getSettings().dailyNewCap, 7);
  assert.deepEqual(storage.getCards()['42'], { box: 3, dueAt: 1000, lastSeen: 500, reps: 2, wrongCount: 1 });
  assert.deepEqual(storage.getHistory(), [{ ts: 100, qid: 42, result: 'good' }]);
  assert.equal(storage.getExams().length, 1);
  assert.deepEqual(storage.getDaily()['2026-01-01'], { newCount: 1, reviewCount: 0, correctCount: 1 });
  assert.deepEqual(storage.getMistakes().sort(), [7, 8]);
});
```

- [ ] **Step 6: Run tests to verify all pass**

Run: `node --test tests/`
Expected: all tests pass (existing + 8 new).

- [ ] **Step 7: Commit**

```bash
git add js/backup.js tests/backup.test.mjs
git commit -m "feat(backup): pure buildExport/validateImport with round-trip test"
```

---

## Task 3: Backup module — file-IO wrappers (`exportToFile`, `importFromFile`)

**Files:**
- Modify: `js/backup.js`

Browser-only wrappers; not unit-tested (verified manually in Task 7).

- [ ] **Step 1: Add `exportToFile` to `js/backup.js`**

Append to `js/backup.js`:

```js
// ---------- browser-only wrappers ----------

function todayStamp(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function exportToFile() {
  const env = buildExport();
  const json = JSON.stringify(env, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pdr-backup-${todayStamp()}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function importFromFile(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve({ ok: false, reason: 'Не вдалося прочитати файл' });
    reader.onload = () => {
      let parsed;
      try { parsed = JSON.parse(reader.result); }
      catch { return resolve({ ok: false, reason: 'Невірний формат файлу (не JSON)' }); }
      resolve(validateImport(parsed));
    };
    reader.readAsText(file);
  });
}

export function applyImport(data) {
  replaceAllState(data);
}
```

- [ ] **Step 2: Run existing tests to verify nothing broke**

Run: `node --test tests/`
Expected: all tests still pass (browser-only code is not exercised by node tests).

- [ ] **Step 3: Commit**

```bash
git add js/backup.js
git commit -m "feat(backup): add file-IO wrappers exportToFile/importFromFile/applyImport"
```

---

## Task 4: Settings UI — Backup section (markup + wiring)

**Files:**
- Modify: `index.html`
- Modify: `app.js`
- Modify: `js/render.js`

Backup UI is added BEFORE PWA UI because backup has no offline-pack dependency and is simpler to verify.

- [ ] **Step 1: Add markup to the Settings section in `index.html`**

Replace the `<section id="screen-settings">` block (lines 109–117) with:

```html
    <section id="screen-settings" class="hidden">
      <h2>Налаштування</h2>
      <label><input type="checkbox" id="set-timer-enabled" /> Таймер у режимі іспиту</label>
      <label>Тривалість іспиту (хв):
        <input type="number" id="set-timer-min" min="1" max="120" />
      </label>
      <button data-action="clear-mistakes">Очистити список помилок</button>

      <h3 class="settings-h">Резервна копія</h3>
      <div class="row">
        <button data-action="backup-export">Експортувати</button>
        <button data-action="backup-import">Імпортувати</button>
      </div>
      <div id="backup-msg" class="settings-msg"></div>
      <input type="file" id="backup-file" accept="application/json" hidden />

      <button data-action="home">Назад</button>
    </section>
```

- [ ] **Step 2: Add a small style for `.settings-h` and `.settings-msg`**

Append to `styles.css`:

```css
.settings-h { margin-top: 18px; margin-bottom: 6px; font-size: 1rem; }
.settings-msg { font-size: 0.85rem; color: var(--muted); min-height: 1.2em; margin-top: 6px; }
.settings-msg.error { color: var(--wrong, #c33); }
.settings-msg.ok { color: var(--correct, #2a8); }
```

- [ ] **Step 3: Add backup helpers to `js/render.js`**

Append these exports at the bottom of `js/render.js`:

```js
export function setBackupMessage(text, kind = '') {
  const el = document.getElementById('backup-msg');
  el.textContent = text || '';
  el.classList.remove('error', 'ok');
  if (kind) el.classList.add(kind);
}

export function openBackupFilePicker() {
  document.getElementById('backup-file').click();
}
```

- [ ] **Step 4: Wire the actions in `app.js`**

In `app.js`, add this import line near the other imports:

```js
import { exportToFile, importFromFile, applyImport } from './js/backup.js';
```

Add two cases inside `handleAction`'s switch statement (right before the `case 'home':` line):

```js
    case 'backup-export':
      try {
        exportToFile();
        ui.setBackupMessage('Файл збережено', 'ok');
      } catch (e) {
        ui.setBackupMessage(`Помилка: ${e.message}`, 'error');
      }
      break;
    case 'backup-import':
      ui.setBackupMessage('');
      ui.openBackupFilePicker();
      break;
```

Add this inside `bindEvents()` after the existing listeners:

```js
  document.getElementById('backup-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting same file later
    if (!file) return;
    const r = await importFromFile(file);
    if (!r.ok) {
      ui.setBackupMessage(`Невірний формат файлу: ${r.reason}`, 'error');
      return;
    }
    if (!confirm('Замінити всі локальні дані з обраного файлу? Ця дія незворотна.')) {
      ui.setBackupMessage('Імпорт скасовано');
      return;
    }
    applyImport(r.data);
    location.reload();
  });
```

- [ ] **Step 5: Verify tests still pass**

Run: `node --test tests/`
Expected: all tests pass.

- [ ] **Step 6: Manual verification**

1. Run `python -m http.server 8000` and open `http://localhost:8000`.
2. Solve a couple of questions to seed state.
3. Open Налаштування → click "Експортувати". A file `pdr-backup-YYYY-MM-DD.json` downloads.
4. Open the file: it should contain `{"app":"pdr-trainer","version":1,"exportedAt":"...","data":{...}}` with all six keys.
5. Click "Імпортувати", pick the same file. Confirm dialog appears. After OK, page reloads. State should look unchanged.
6. Edit the file's `app` field to `"other"`, try import again. Inline error "Невірний формат файлу: Невірне поле app: other" appears, no reload.

- [ ] **Step 7: Commit**

```bash
git add index.html styles.css js/render.js app.js
git commit -m "feat(ui): add backup export/import to Settings"
```

---

## Task 5: Service worker — shell precache + activate cleanup

**Files:**
- Create: `sw.js`

This task creates the SW with shell caching only. Image-pack caching is added in Task 7 along with `js/pwa.js`.

- [ ] **Step 1: Create `sw.js`**

```js
// sw.js — service worker. Two named caches.
// Bump versions to invalidate.

const SHELL_CACHE = 'pdr-shell-v1';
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
  './icons/icon-maskable-512.png',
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
```

- [ ] **Step 2: Manual verification**

Cannot fully verify without `js/pwa.js` and the manifest yet, but check syntax:

Run: `node --check sw.js`
Expected: no output (syntax OK).

- [ ] **Step 3: Commit**

```bash
git add sw.js
git commit -m "feat(pwa): add service worker with shell + assets caches"
```

---

## Task 6: PWA manifest, icons, and `<head>` wiring

**Files:**
- Create: `manifest.webmanifest`
- Create: `icons/icon-192.png`, `icons/icon-512.png`, `icons/icon-maskable-512.png`
- Modify: `index.html`

- [ ] **Step 1: Create `manifest.webmanifest`**

```json
{
  "name": "ПДР Тренер",
  "short_name": "ПДР",
  "start_url": "./index.html",
  "scope": "./",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#0b69ff",
  "lang": "uk",
  "icons": [
    { "src": "icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```

- [ ] **Step 2: Create the icons directory and three icon files**

Generate three PNG icons with a simple "ПДР" wordmark on the brand color background. Use any of:
- Online: https://maskable.app/editor (drop in any source image, export both purposes).
- Programmatic (Node, requires the `canvas` package — DO NOT add it as a project dependency; use it as a one-off).
- Hand-make in any image editor: 192×192, 512×512, and a 512×512 with the icon centered in the inner 80% safe zone for `maskable`.

Place at:
- `icons/icon-192.png`
- `icons/icon-512.png`
- `icons/icon-maskable-512.png`

If you don't have an editor handy, generate placeholder PNGs with a Node one-off script (run once, then delete it):

```js
// scripts/make-placeholder-icons.mjs — one-off, do not commit dependencies
// Requires: npm i -D pngjs   (run only here, then `npm uninstall pngjs`)
import { PNG } from 'pngjs';
import { writeFileSync, mkdirSync } from 'node:fs';

mkdirSync('icons', { recursive: true });
function makeSquare(size, file) {
  const png = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (size * y + x) << 2;
      // brand background
      png.data[i] = 0x0b; png.data[i + 1] = 0x69; png.data[i + 2] = 0xff; png.data[i + 3] = 0xff;
      // simple white rounded square in center
      const inset = size * 0.25;
      if (x > inset && x < size - inset && y > inset && y < size - inset) {
        png.data[i] = 0xff; png.data[i + 1] = 0xff; png.data[i + 2] = 0xff;
      }
    }
  }
  writeFileSync(file, PNG.sync.write(png));
}
makeSquare(192, 'icons/icon-192.png');
makeSquare(512, 'icons/icon-512.png');
makeSquare(512, 'icons/icon-maskable-512.png');
console.log('icons written');
```

Once icons exist, delete the script and uninstall the dependency. Real icons can replace the placeholders later without code changes.

- [ ] **Step 3: Update `index.html` `<head>`**

Replace the head block (lines 3–8) with:

```html
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>ПДР Тренер</title>
  <link rel="stylesheet" href="styles.css" />
  <link rel="manifest" href="manifest.webmanifest" />
  <meta name="theme-color" content="#0b69ff" />
  <link rel="apple-touch-icon" href="icons/icon-192.png" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-title" content="ПДР" />
</head>
```

- [ ] **Step 4: Manual verification**

1. Run `python -m http.server 8000`, open `http://localhost:8000`.
2. DevTools → Application → Manifest: should show name "ПДР Тренер", three icons rendered, `display: standalone`.
3. No console errors. App still works as before.

- [ ] **Step 5: Commit**

```bash
git add manifest.webmanifest icons/ index.html
git commit -m "feat(pwa): add manifest and icons; wire head tags"
```

---

## Task 7: `js/pwa.js` — registration, install/clear/status of offline pack

**Files:**
- Create: `js/pwa.js`
- Modify: `app.js`

- [ ] **Step 1: Create `js/pwa.js`**

```js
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
```

- [ ] **Step 2: Register the SW from `app.js`**

In `app.js`, add this import:

```js
import * as pwa from './js/pwa.js';
```

Inside `init()`, after `runMigrationV2();` and before `go('home');`, add:

```js
    pwa.register();
```

- [ ] **Step 3: Run tests to confirm nothing broke**

Run: `node --test tests/`
Expected: all tests pass. (`pwa.js` is not imported by any test.)

- [ ] **Step 4: Commit**

```bash
git add js/pwa.js app.js
git commit -m "feat(pwa): add page-side helpers and register SW"
```

---

## Task 8: Settings UI — Offline pack section

**Files:**
- Modify: `index.html`
- Modify: `js/render.js`
- Modify: `app.js`

- [ ] **Step 1: Add markup to the Settings screen in `index.html`**

Insert this block immediately BEFORE the `<h3 class="settings-h">Резервна копія</h3>` heading inserted in Task 4:

```html
      <h3 class="settings-h">Офлайн</h3>
      <div id="offline-status" class="settings-msg">—</div>
      <div class="row">
        <button data-action="offline-install">Завантажити офлайн-пак</button>
        <button data-action="offline-clear">Очистити</button>
      </div>
      <progress id="offline-progress" class="hidden" value="0" max="1"></progress>
```

- [ ] **Step 2: Add styles for the progress bar**

Append to `styles.css`:

```css
#offline-progress { width: 100%; margin-top: 8px; }
```

- [ ] **Step 3: Add helpers to `js/render.js`**

Append:

```js
export function setOfflineStatus(text) {
  document.getElementById('offline-status').textContent = text || '';
}

export function setOfflineProgress({ done, total, failed }) {
  const p = document.getElementById('offline-progress');
  p.classList.remove('hidden');
  p.max = total || 1;
  p.value = done;
  setOfflineStatus(`Завантаження: ${done} / ${total}${failed ? ` (помилок: ${failed})` : ''}`);
}

export function hideOfflineProgress() {
  document.getElementById('offline-progress').classList.add('hidden');
}
```

- [ ] **Step 4: Wire actions in `app.js`**

Add this import:

```js
import { installOfflinePack, clearOfflinePack, getOfflinePackStatus } from './js/pwa.js';
```

Add a helper function (near other top-level helpers):

```js
async function refreshOfflineStatus() {
  try {
    const s = await getOfflinePackStatus();
    if (!s.supported) {
      ui.setOfflineStatus('Кешування не підтримується у цьому браузері');
      return;
    }
    ui.setOfflineStatus(
      s.count === 0
        ? `Офлайн-пак: не завантажено (${s.totalImages} зображень)`
        : `Офлайн-пак: ${s.count} / ${s.totalImages} зображень`,
    );
  } catch (e) {
    ui.setOfflineStatus(`Помилка: ${e.message}`);
  }
}
```

Update the `go('settings')` case in `go()` to also refresh the status:

```js
    case 'settings':
      ui.renderSettings(getSettings());
      refreshOfflineStatus();
      break;
```

Add cases in `handleAction`'s switch (next to the backup ones):

```js
    case 'offline-install':
      (async () => {
        try {
          await installOfflinePack({ onProgress: ui.setOfflineProgress });
          ui.hideOfflineProgress();
          await refreshOfflineStatus();
        } catch (e) {
          ui.hideOfflineProgress();
          ui.setOfflineStatus(`Помилка: ${e.message}`);
        }
      })();
      break;
    case 'offline-clear':
      if (confirm('Очистити офлайн-пак?')) {
        (async () => {
          await clearOfflinePack();
          await refreshOfflineStatus();
        })();
      }
      break;
```

- [ ] **Step 5: Run tests to verify nothing broke**

Run: `node --test tests/`
Expected: all tests pass.

- [ ] **Step 6: Manual end-to-end verification**

1. Run `python -m http.server 8000`, open `http://localhost:8000` in Chrome.
2. DevTools → Application → Service Workers: should show `sw.js` activated.
3. DevTools → Application → Cache Storage: should show `pdr-shell-v1` populated, `pdr-assets-v1` empty.
4. Open Налаштування. Status line shows "Офлайн-пак: не завантажено (N зображень)".
5. Click "Завантажити офлайн-пак". Progress bar advances; on completion, status updates to "N / N зображень".
6. DevTools → Network → check "Offline". Reload the page. App still loads. Open a question with an image — image still appears.
7. Click "Очистити", confirm. Status returns to "не завантажено".
8. Take the dev server offline (stop `python`). Reload. App still loads from shell cache.
9. DevTools → Application → Manifest → "Install" button works (Chrome desktop). On Android, the "Add to Home screen" prompt should appear in the menu.

- [ ] **Step 7: Commit**

```bash
git add index.html styles.css js/render.js app.js
git commit -m "feat(ui): add offline-pack controls to Settings"
```

---

## Task 9: README — install-on-phone guide

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Append a new section to `README.md`**

Add at the end of `README.md`:

```markdown
## Install on a phone (PWA)

The app is a Progressive Web App. To install on a phone you need to
serve it over HTTPS (or `localhost`). Three ways:

### Option A — quick test on the same Wi-Fi (no install)

```
python -m http.server 8000 --bind 0.0.0.0
```

Find your LAN IP (`ipconfig` / `ifconfig`) and open
`http://<your-ip>:8000` on the phone. The page loads but the service
worker won't register on plain HTTP, so install/offline won't work.

### Option B — local HTTPS via a tunnel (recommended for dev)

Install [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/),
then:

```
python -m http.server 8000
cloudflared tunnel --url http://localhost:8000
```

Open the printed `https://*.trycloudflare.com` URL on the phone.

### Option C — permanent hosting

Push to GitHub and enable GitHub Pages, or deploy to Netlify /
Cloudflare Pages. Any static HTTPS host works. Note: `data/images/`
can be 50–200 MB.

### Installing from the phone

**Android (Chrome):** open the site, tap ⋮ → "Install app" (or accept
the prompt that appears). The icon lands on the home screen.

**iOS (must use Safari):** open the site, tap Share → "Add to Home
Screen" → "Add". The icon lands on the home screen.

After install, open the app, go to **Налаштування → Офлайн →
Завантажити офлайн-пак** to cache all question images for fully
offline use.

## Sync state across devices

The app does not sync automatically. To copy your progress:

1. On the source device: **Налаштування → Резервна копія →
   Експортувати**. A file `pdr-backup-YYYY-MM-DD.json` is saved.
2. Move the file to the target device (AirDrop, email, USB, cloud
   storage — whatever).
3. On the target device: **Налаштування → Резервна копія →
   Імпортувати**, pick the file, confirm. The app reloads with the
   imported state.

Import REPLACES local state. There is no merge.
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: add install-on-phone and sync instructions"
```

---

## Task 10: Final smoke test and PWA audit

**Files:** none — verification only.

- [ ] **Step 1: Full test suite**

Run: `node --test tests/`
Expected: all tests pass.

- [ ] **Step 2: Lighthouse PWA audit**

In Chrome on `http://localhost:8000`: DevTools → Lighthouse → category "Progressive Web App" → Analyze.

Expected: passes the install criteria (manifest, icons, theme color, start_url, service worker controls page). Some categories (HTTPS) will be N/A on localhost — that's fine.

- [ ] **Step 3: End-to-end on a phone**

Follow the README's "Option B" or "Option C" to expose the app over HTTPS, then install on a real phone (Android Chrome or iOS Safari). Verify:
- Install prompt appears.
- Installed app opens in standalone mode (no URL bar).
- Offline pack downloads to completion.
- Airplane mode → app still loads, all features work, images visible.
- Export → AirDrop/email to another device → import → state replaced.

- [ ] **Step 4: If everything passes, no further commit needed.**

---

## Self-review notes

Spec coverage check:

- "App installable to home screen" — Tasks 6, 7 (manifest, register).
- "Fully offline after one-time pack" — Tasks 5, 7, 8 (SW caches, install pack, UI).
- "Export complete app state to JSON" — Tasks 2, 3, 4.
- "Import replacing local state" — Tasks 1, 2, 3, 4.
- "Versioned envelope" — Task 2 (`APP_ID`, `EXPORT_VERSION`, `validateImport`).
- "Forward-compat (extra keys ignored)" — Task 2 — `validateImport` only checks types of known keys; unknown keys are dropped because we build `filled` explicitly. Confirmed.
- "Six storage keys map 1:1" — Tasks 1, 2.
- "Offline pack resumable" — Task 7 (`installOfflinePack` skips already-cached URLs).
- "Quota error handling" — Task 7 (catches `QuotaExceededError`).
- "Stale-while-revalidate for shell" — Task 5.
- "Cache-first for images" — Task 5.
- "iOS Safari quotas note" — README doesn't mention. Spec says it's a documented risk; user-facing docs only need install steps. Acceptable.
- "Tests for buildExport/validateImport + round-trip" — Task 2.

Type/name consistency:
- `replaceAllState` (Task 1) is called with the same field names by `applyImport` (Task 3) and tests (Task 2). ✓
- `pdr-shell-v1` / `pdr-assets-v1` cache names match between `sw.js` (Task 5) and `js/pwa.js` (Task 7). ✓
- `data-action` strings (`backup-export`, `backup-import`, `offline-install`, `offline-clear`) match between HTML (Tasks 4, 8) and `app.js` switch cases. ✓
- `imageUrl` import in `js/pwa.js` matches the export from `js/db.js`. ✓

No placeholders. No TBDs. Plan is ready.
