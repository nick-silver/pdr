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

## Spec

See `docs/superpowers/specs/2026-04-29-pdr-trainer-design.md`.
