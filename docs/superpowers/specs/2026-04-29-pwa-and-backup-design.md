# PWA + Backup design

Status: approved (brainstorming, 2026-04-29).
Scope: turn the existing browser app into an installable PWA with full
offline support, and add manual JSON export/import for cross-device
state transfer. No backend, no accounts, no native build.

## Goals

1. App installable to the home screen on Android and iOS, runs in
   standalone mode without browser chrome.
2. Fully offline after a one-time "offline pack" download — including
   all question images.
3. User can export complete app state to a JSON file and import it on
   another device, replacing local state.

## Non-goals

- Cloud sync, accounts, or any backend.
- Automatic cross-device sync.
- App-store distribution (would require Capacitor; can be layered on
  top of this design later without changes).
- Smart-merge import semantics.
- Native UI (React Native, Flutter, etc.).

## Architecture

Two new concerns are added to the existing app, each isolated in its
own module. No existing module's responsibilities change.

```
index.html  ──────► <link manifest>, <meta theme-color>
                         │
app.js  ──────► pwa.register()
                         │
js/pwa.js  ─────► registerServiceWorker, installOfflinePack,
                  clearOfflinePack, getOfflinePackStatus
                         │
                         ▼
                       sw.js  (caches: pdr-shell-v1, pdr-assets-v1)

js/backup.js  ──► buildExport, exportToFile, importFromFile
                         │
                         ▼
                  js/storage.js (replaceAllState)
```

## PWA layer

### `manifest.webmanifest`

```json
{
  "name": "ПДР Trainer",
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

`index.html` `<head>` additions:

- `<link rel="manifest" href="manifest.webmanifest">`
- `<meta name="theme-color" content="#0b69ff">`
- `<link rel="apple-touch-icon" href="icons/icon-192.png">`
- `<meta name="apple-mobile-web-app-capable" content="yes">`
- `<meta name="apple-mobile-web-app-title" content="ПДР">`

### `sw.js` — caching strategy

Two named caches with versioned keys; bumping the version invalidates
cleanly.

- `pdr-shell-v1`: precached on the SW `install` event. Contains
  `index.html`, `app.js`, `styles.css`, every file under `js/`,
  `manifest.webmanifest`, the three icons, and `data/db.json`. Fetch
  handler for shell URLs: **stale-while-revalidate** — serve cached
  immediately, refresh in background.
- `pdr-assets-v1`: starts empty. Populated by an explicit user action
  ("Завантажити офлайн-пак"). Fetch handler for `data/images/*.jpg`:
  **cache-first, network fallback** — if cached return it, otherwise
  fetch and (on 200) put. So images opportunistically cache as the
  user encounters them, even without the bulk download.

The shell precache list is a hardcoded array at the top of `sw.js`.
It rarely changes; no build step needed. When a shell file changes,
bump `pdr-shell-v1` → `pdr-shell-v2` in one place.

`activate` event deletes any cache whose name doesn't match the
current versioned names.

### `js/pwa.js`

Exports:

- `register()` — called from `app.js` `init()`. Registers `sw.js`
  if `'serviceWorker' in navigator`. Silent no-op otherwise so
  `file://` and `node --test` keep working.
- `installOfflinePack({ onProgress })` — collects every `imageUrl`
  from `getDb().questions` (deduped), then `fetch()` each with a
  concurrency limit of 6 and `caches.open('pdr-assets-v1').put(...)`.
  Calls `onProgress({ done, total, failed })` after each. Resolves
  when finished. Already-cached URLs are skipped, so re-running
  resumes a partial download.
- `clearOfflinePack()` — `caches.delete('pdr-assets-v1')`.
- `getOfflinePackStatus()` — opens `pdr-assets-v1`, returns
  `{ count, totalImages }`. Used by the Settings UI to show
  "завантажено N з M".

This module lives on the page side (not inside `sw.js`) because it
needs the DB to know the image list and the DOM to update progress.
It uses Cache Storage directly, which is shared with the SW.

### Settings UI — Офлайн section

- Status line: `Офлайн-пак: не завантажено` /
  `завантажено N з M зображень`.
- Button "Завантажити" → `installOfflinePack`, shows a progress bar
  `done / total` and a "failed: K" counter.
- Button "Очистити" → `clearOfflinePack` after confirm.

Failure modes:

- Network error mid-download — increments `failed` counter; user can
  click "Завантажити" again to resume.
- `QuotaExceededError` — caught, shown as
  "Недостатньо місця на пристрої".

## Backup layer

### File format

Versioned JSON envelope:

```json
{
  "app": "pdr-trainer",
  "version": 1,
  "exportedAt": "2026-04-29T12:34:56.000Z",
  "data": {
    "settings": { ... },
    "cards":    { ... },
    "history":  [ ... ],
    "exams":    [ ... ],
    "daily":    { ... },
    "mistakes": [ ... ]
  }
}
```

Six data keys correspond 1:1 to the existing localStorage keys in
`js/storage.js:3-8`. No transformation: what's in storage is what's
in the file.

### `js/backup.js`

- `buildExport()` — pure. Reads via existing `getSettings`,
  `getCards`, `getHistory`, `getExams`, `getDaily`, `getMistakes`
  accessors and returns the envelope.
- `validateImport(parsed)` — pure. Returns
  `{ ok: true, data }` or `{ ok: false, reason }`. Checks
  `app === 'pdr-trainer'`, `version === 1`, `data` is an object,
  each of the six keys has the right type if present (missing
  optional keys are tolerated and filled with sensible empties).
- `exportToFile()` — calls `buildExport()`, `JSON.stringify(_, null, 2)`,
  builds a `Blob`, triggers download via temporary `<a download>`.
  Filename: `pdr-backup-YYYY-MM-DD.json`.
- `importFromFile(file)` — async. `FileReader` → `JSON.parse` →
  `validateImport`. On success returns the validated data; caller
  decides whether to confirm and apply.

### `js/storage.js` addition

- `replaceAllState(data)` — writes the six localStorage keys
  sequentially in a fixed order (settings, cards, history, exams,
  daily, mistakes). Keeps storage.js as the only module that touches
  localStorage.

`importFromFile` does NOT call `replaceAllState` itself — the
Settings UI does, after `confirm()`. Then `location.reload()` so
all in-memory state (DB cache, current quiz) resets cleanly.

### Settings UI — Резервна копія section

- Button "Експортувати" → `exportToFile()`. No confirmation.
- Button "Імпортувати" → triggers a hidden
  `<input type="file" accept="application/json">`. On file pick:
  call `importFromFile`. If invalid → show inline error
  ("Невірний формат файлу" / "Несумісна версія (X)"). If valid →
  `confirm("Замінити всі локальні дані з файлу від <exportedAt>? Ця дія незворотна.")`.
  On OK → `replaceAllState(data)` → `location.reload()`.

### Edge cases

- Missing optional keys (old export) → filled with empty
  array/object; import succeeds.
- Extra unknown keys → ignored (forward-compat).
- Non-JSON or malformed file → "Невірний формат файлу".

## File layout

New files:

```
manifest.webmanifest
sw.js
icons/icon-192.png
icons/icon-512.png
icons/icon-maskable-512.png
js/pwa.js
js/backup.js
tests/backup.test.js
```

Modified files:

- `index.html` — head additions listed above.
- `app.js` — call `pwa.register()` in `init()` after `loadDb()`.
- `js/storage.js` — add `replaceAllState`.
- `js/render.js` — render Офлайн and Резервна копія sections.
- `README.md` — add "Install on phone" section.

## Tests

`tests/backup.test.js` (Node `--test`):

- `buildExport` returns envelope with `app === 'pdr-trainer'`,
  `version === 1`, and all six data keys.
- `validateImport` rejects bad `app`, bad `version`, missing `data`,
  wrong types.
- `validateImport` accepts envelope with missing optional keys
  (fills empties).
- Round-trip: `buildExport` → `validateImport` → identical data.

`validateImport` is pure (input → result) and tested directly.
`buildExport` reads through the storage accessors, which read
`localStorage`. Tests stub `globalThis.localStorage` with a tiny
in-memory `{ getItem, setItem, removeItem }` shim before importing
`storage.js`. Same shim is used by the round-trip test to verify
`replaceAllState` writes round-trip back through the accessors.

The PWA layer (`sw.js`, `pwa.js`) is not unit-tested; it's exercised
manually in a browser. It is structured so a future test pass can
mock `caches` and `fetch`.

## Risks and limits

- **iOS Safari quotas.** iOS evicts caches aggressively when storage
  is tight; full ~50–200 MB image pack may not fully persist.
  Mitigation: Settings shows real cached count; cache-first-network-
  fallback means evicted images silently re-download online.
- **Service worker scope.** `sw.js` sits at project root and must be
  served same-origin as `index.html`. Current `python -m http.server`
  setup works. `file://` does not (already true today).
- **HTTPS in production.** SW requires HTTPS except on `localhost`.
  Any static HTTPS host works (GitHub Pages, Netlify, Cloudflare
  Pages, self-hosted with TLS).
- **Cache versioning is manual.** When a shell file changes, bump
  `pdr-shell-v1` in `sw.js`. Acceptable for project size.

## Future-compat notes

- Adding Capacitor later: this same PWA becomes the WebView content;
  no rewrite needed.
- Adding cloud sync later: `buildExport` / `replaceAllState` are the
  ready-made hooks; a sync engine would call them on a schedule.
- Bumping export `version` later: `validateImport` becomes a router
  to per-version migrators.
