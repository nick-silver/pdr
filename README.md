# ПДР Trainer

Local Ukrainian driving rules test trainer. Recreates the dataset from
https://pdr.infotech.gov.ua/tests/themes locally and runs an offline
training app in the browser.

## Setup

1. **Download data** (one-time, requires Node 18+ and internet):

       node scripts/download.mjs

   Produces `data/db.json` (~few MB) and `data/images/*.jpg` (~50–200 MB).

2. **Open the app**: serve the directory and open `index.html`. Easiest:

       python -m http.server 8000

   Then visit http://localhost:8000

   (Opening `index.html` directly with `file://` will not work — browsers
   block `fetch()` of local files. Any static server works.)

## Tests

    node --test tests/

## Install on phone (PWA)

The app is a Progressive Web App — you can install it on your phone and use
it offline like a native app.

**Prerequisite:** the app must be served over HTTPS (or `http://localhost`).
Hosting options that work out of the box: GitHub Pages, Netlify, Cloudflare
Pages, any static host with HTTPS.

1. Open the app URL in **Chrome** (Android) or **Safari** (iOS).
2. Install:
   - **Android / Chrome:** menu (⋮) → *Install app* / *Add to Home screen*.
   - **iOS / Safari:** Share button → *Add to Home Screen*.
3. Launch the installed app from the home-screen icon. It opens full-screen
   without browser chrome.
4. Open **Налаштування → Офлайн → Завантажити офлайн-пак** to cache all
   question images on the device (~50–200 MB). After this the app works
   fully offline.

To remove cached images: **Налаштування → Офлайн → Очистити**.

## Sync state across devices

There is no cloud sync. Move your progress (answered cards, mistakes,
exam history, daily streak, settings) between devices manually:

1. On the source device: **Налаштування → Резервна копія → Експортувати**.
   Saves a `pdr-backup-YYYY-MM-DD.json` file.
2. Transfer the file (email, messenger, USB, cloud drive, ...).
3. On the target device: **Налаштування → Резервна копія → Імпортувати**
   and pick the file. **Import replaces all existing state** — confirm the
   prompt only if you want to overwrite.

## Spec

See `docs/superpowers/specs/2026-04-29-pdr-trainer-design.md`.
