# PDR Trainer — Design

Local Ukrainian driving rules (ПДР) test trainer. Recreates the dataset
from https://pdr.infotech.gov.ua/tests/themes locally and provides a
browser-based training app with random 20-question sessions, exam mode,
theme filtering, mistakes review, and offline images.

## Goals

- Download all themes, questions, answers, and question images from the
  upstream API once and store them locally.
- Run a fully offline web app from `C:\Projects\Claude\pdr` that lets the
  user train on random 20-question sets drawn from any subset of themes.
- Persist mistakes across sessions for focused review.

## Non-goals

- No account system, no sync, no server. Everything is static + localStorage.
- Russian and English translations are dropped — Ukrainian only.
- No video/YouTube embeds in explanations (the `#(...)` markers in
  explanations are stripped or shown as plain links).
- No mobile app packaging.

## Data source

- **API base**: `https://api.testpdr.com/v1`
- **Master endpoint**: `GET /v1/questions` returns the full dump
  (themes, questions, answers with `correct: 0/1`, categories) as ~37 MB JSON.
- **Auth**: `Authorization: Bearer <demo_token>`. The token is embedded
  in `https://pdr.infotech.gov.ua/tests/themes` HTML at
  `__NEXT_DATA__.props.initialState.app.app.user_demo_token`. The
  downloader extracts it on each run (regex
  `user_demo_token":"([^"]+)"`).
- **Images**: `https://web.testpdr.com/storage/questions/QNS_<questionId>.jpg`
  when the question's `picture` field is non-empty.
- **Visible themes**: filter to the 49 themes returned by
  `/v1/user-themes-with-progress` so the local set matches the website's
  UI exactly. Questions are kept only if their `topicId` is in that set
  (~1756 questions).

## Architecture

Three layers, no server:

1. **Downloader** (`scripts/download.mjs`, Node 18+): one-time data fetch.
   Produces `data/db.json` and `data/images/*.jpg`.
2. **Static web app** (`index.html`, `styles.css`, `js/*.js`): loads
   `data/db.json` once and runs all quiz logic in the browser.
3. **localStorage**: stores user state (mistakes, settings, current
   in-progress quiz).

```
pdr/
├── index.html
├── styles.css
├── app.js                  # entry point: routing between screens
├── js/
│   ├── db.js               # loads db.json; theme/question lookup helpers
│   ├── quiz.js             # pickRandom, scoring, modes
│   ├── storage.js          # localStorage wrapper
│   └── render.js           # screen renderers
├── data/                   # generated, gitignored
│   ├── db.json
│   └── images/
├── scripts/
│   ├── download.mjs
│   └── README.md
├── tests/
│   └── quiz.test.mjs       # node --test unit tests for quiz.js
├── .gitignore
└── README.md
```

## Data shape (`data/db.json`)

```json
{
  "version": 1,
  "generatedAt": "2026-04-29T12:00:00Z",
  "themes": [
    {
      "id": 5,
      "number": "1",
      "name": "ЗАГАЛЬНІ ПОЛОЖЕННЯ",
      "questionIds": [3867, 3868, 3869]
    }
  ],
  "questions": {
    "3867": {
      "themeId": 5,
      "text": "Що означає...",
      "explanation": "ПДР 5.1. ...",
      "image": "QNS_3867.jpg",
      "answers": [
        {"id": 12860, "text": "Так.", "correct": true},
        {"id": 12861, "text": "Ні.", "correct": false}
      ]
    }
  }
}
```

Notes:
- `themes[].number` is a string because real values include `33.1`–`33.7`.
- `image` is `null` when the upstream `picture` field is empty.
- `explanation` is the raw markdown-ish Ukrainian text with
  `#(youtube_url)` markers stripped. Bold/headings remain as-is and the
  app renders it as preformatted text (no markdown parser).
- Answers preserve upstream `order`. Each question has at least one
  `correct: true` (validated by downloader).

## Downloader (`scripts/download.mjs`)

Steps:

1. `GET https://pdr.infotech.gov.ua/tests/themes` and extract demo token
   via regex. Fail with a clear error if not found.
2. `GET https://api.testpdr.com/v1/user-themes-with-progress` with
   bearer token → get the 49 visible theme IDs and their display number.
3. `GET https://api.testpdr.com/v1/questions` → master dump.
4. Build `db.json`:
   - Keep only themes whose `id` is in the visible-49 set.
   - For each question with `topicId` in that set, keep `name.uk`,
     `explanation.uk` (with `#(...)` stripped), `topicId`, `picture`.
   - Join answers by `questionId`; keep `name.uk`, `correct`, `order`,
     sorted by `order`.
   - Validate: every question has ≥2 answers and exactly ≥1 correct.
     Drop and log any that fail.
5. Download images:
   - For every question with non-empty `picture`, fetch
     `https://web.testpdr.com/storage/questions/QNS_<id>.jpg` to
     `data/images/QNS_<id>.jpg`.
   - Skip if file already exists (idempotent re-runs).
   - Concurrency limit: 8 parallel fetches.
   - Retry up to 3 times with exponential backoff on network errors.
   - Failures are appended to `data/_failed_images.txt` and the script
     continues (image-less questions still work in the app).
6. Write `data/db.json` (pretty-printed) and print a summary
   (#themes, #questions, #answers, #images downloaded, #failures).

User agent: a normal browser UA string. No cookies needed.

## Web app

### Screens (single page, `<section>` toggled by JS)

- **Home**: buttons →
  - "Випадкові 20 питань (усі теми)"
  - "Іспит (20, з таймером, без підказок)"
  - "Обрати теми" (opens theme picker, then random 20 from selection)
  - "Робота над помилками" (disabled when no mistakes saved)
  - "Переглянути теми" (browse all themes/questions, no scoring)
  - "Налаштування" (timer on/off, exam timer length, clear mistakes)
- **Theme picker**: 49 checkboxes grouped by `number`, "Обрати всі" /
  "Очистити" buttons, "Почати" button starts the quiz.
- **Quiz**: progress `N / 20`, optional countdown, question text, image
  (if any, lazy `<img loading="lazy">`), answer buttons (2–4).
  - *Training mode*: click → green for correct, red for wrong (and
    highlight the actual correct one in green), show explanation
    block, "Далі" button.
  - *Exam mode*: click answer → immediately advance to next question,
    no feedback. Timer (default 20 min, configurable) auto-submits when
    it hits zero.
- **Results**: score `X / 20`, time taken (exam), list of wrong
  questions (collapsed cards: question text, your wrong answer, correct
  answer, explanation), buttons "Повторити з помилками",
  "Новий тест", "На головну". Wrong question IDs auto-saved to
  mistakes store.
- **Mistakes review**: count, "Тренувати з помилками" (loads them as a
  quiz, training mode), "Очистити список".
- **Browse**: list of themes; click → list of questions with answers
  revealed (read-only study mode).

### State (localStorage keys)

- `pdr.mistakes` → `number[]` of question IDs ever answered wrong
  (de-duped). Removed when user gets the same question right in a
  subsequent quiz.
- `pdr.settings` → `{ examTimerSec: 1200, timerEnabled: true, selectedThemeIds: number[] | null }`.
- `pdr.currentQuiz` → in-progress quiz snapshot for crash recovery
  (cleared on completion or "На головну").

### Quiz engine (`js/quiz.js`)

- `pickRandom(db, themeIds, count = 20)`: pool = union of `questionIds`
  from selected themes (or all if `null`). Shuffle (Fisher-Yates), take
  first `count`. Throws if pool < `count`.
- `Quiz` object holds: `questions[]`, `answers: Map<qid, answerId>`,
  `mode: 'training' | 'exam'`, `startedAt`.
- `score(quiz, db)` → `{ correct, total, wrongIds[] }`.
- "Retry wrong only" rebuilds a quiz from a given `wrongIds[]`.

## Error handling

- Missing `data/db.json`: app shows a one-screen error with the exact
  command to run (`node scripts/download.mjs`).
- Image 404 in browser: `<img onerror>` hides the image silently;
  question is still answerable.
- Token expired during download: downloader retries token extraction
  once; if still 401, fails with a clear message.
- LocalStorage quota: settings/mistakes are tiny (<10 KB); no special
  handling needed.

## Testing

- **Unit tests** (`tests/quiz.test.mjs`, `node --test`):
  - `pickRandom` returns `count` unique IDs only from the requested
    themes; throws when pool too small; distribution looks random over
    1000 runs.
  - `score` correctly counts and lists wrong IDs.
  - "Retry wrong only" produces a quiz containing exactly the given
    wrong IDs.
  - Use a small in-memory mock db (3 themes, ~10 questions).
- **Downloader spot-check** (run after first download, manual):
  - `themes.length === 49`.
  - `Object.keys(questions).length` ≈ 1756 (allow ±5% tolerance).
  - Every question has ≥2 answers and ≥1 correct.
  - At least 80% of questions with `picture` have a corresponding file
    in `data/images/`.
- **Manual smoke test**: run each screen once after a fresh download.

## .gitignore

```
data/
node_modules/
```

The dataset is ~tens of MB and is regenerable from the API; keeping it
out of git keeps the repo clean.

## Out of scope (future ideas)

- Spaced repetition / SM-2 over wrong answers.
- Per-theme statistics dashboard.
- Russian/English UI.
- PWA / installable.
