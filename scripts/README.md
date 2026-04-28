# Downloader

`download.mjs` mirrors the upstream API into `data/db.json` + `data/images/`.

## Run

    node scripts/download.mjs

Re-runs are idempotent: existing images are skipped, `db.json` is overwritten.

## What it does

1. Fetches https://pdr.infotech.gov.ua/tests/themes and extracts the demo
   JWT from `__NEXT_DATA__.props.initialState.app.app.user_demo_token`.
2. GETs `https://api.testpdr.com/v1/user-themes-with-progress` to learn
   the 49 visible themes.
3. GETs `https://api.testpdr.com/v1/questions` (master dump).
4. Slims to Ukrainian only, validates, writes `data/db.json`.
5. Downloads all referenced question images to `data/images/`.

## Failure modes

- Token not found → upstream HTML changed. Update the regex.
- API returns 401 → demo token expired or rotated. Re-run will pick up a
  fresh one automatically.
- Image 404s are logged to `data/_failed_images.txt` and skipped.
