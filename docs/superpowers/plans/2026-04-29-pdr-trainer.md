# PDR Trainer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local Ukrainian ПДР test trainer: a Node downloader that mirrors the upstream API into `data/db.json` + `data/images/`, plus a static web app that runs random 20-question quizzes with training/exam modes, theme filtering, mistakes review, and offline images.

**Architecture:** No server. One-time Node downloader populates a slim local JSON DB. Static `index.html` + ES modules load `db.json` once, run all logic in the browser, persist user state in `localStorage`.

**Tech Stack:** Node 18+ (built-in `fetch`, `node:test`, `node:fs/promises`), vanilla HTML/CSS/JS (ES modules), no bundler, no framework, no npm dependencies.

---

## File Structure

```
pdr/
├── index.html                       # app shell, screens as <section>s
├── styles.css                       # mobile-first CSS
├── app.js                           # entry: routing + screen wiring
├── js/
│   ├── db.js                        # load db.json, theme/question lookups
│   ├── quiz.js                      # pickRandom, scoring, modes (pure logic)
│   ├── storage.js                   # localStorage wrapper (mistakes, settings)
│   └── render.js                    # screen render functions
├── scripts/
│   ├── download.mjs                 # downloader: token + master dump + images
│   └── README.md                    # downloader usage
├── tests/
│   └── quiz.test.mjs                # node --test unit tests
├── data/                            # generated, gitignored
├── .gitignore
└── README.md
```

Each file has one responsibility:
- `db.js` — data access only.
- `quiz.js` — pure functions, no DOM, no storage. Easy to unit-test.
- `storage.js` — only place that touches `localStorage`.
- `render.js` — only place that builds DOM.
- `app.js` — wires screens together; no quiz logic, no rendering details.

---

## Task 1: Repo skeleton and .gitignore

**Files:**
- Create: `.gitignore`
- Create: `README.md`

- [ ] **Step 1: Write `.gitignore`**

```
data/
node_modules/
.DS_Store
Thumbs.db
```

- [ ] **Step 2: Write `README.md`**

```markdown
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
```

- [ ] **Step 3: Commit**

```bash
git add .gitignore README.md
git commit -m "chore: add gitignore and README"
```

---

## Task 2: Downloader — token extraction

**Files:**
- Create: `scripts/download.mjs`
- Create: `scripts/README.md`

- [ ] **Step 1: Write `scripts/README.md`**

```markdown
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
```

- [ ] **Step 2: Create `scripts/download.mjs` with token extraction only**

```javascript
#!/usr/bin/env node
// PDR Trainer — data downloader.
// Usage: node scripts/download.mjs

import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = join(ROOT, 'data');
const IMAGES_DIR = join(DATA_DIR, 'images');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const THEMES_URL = 'https://pdr.infotech.gov.ua/tests/themes';

async function fetchDemoToken() {
  const res = await fetch(THEMES_URL, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Themes page ${res.status}`);
  const html = await res.text();
  const m = html.match(/user_demo_token":"([^"]+)"/);
  if (!m) throw new Error('user_demo_token not found in themes page HTML');
  return m[1];
}

async function main() {
  console.log('Fetching demo token...');
  const token = await fetchDemoToken();
  console.log('Token OK:', token.slice(0, 24) + '...');
}

main().catch((err) => {
  console.error('FATAL:', err.message);
  process.exit(1);
});
```

- [ ] **Step 3: Run it to verify token extraction works**

Run: `node scripts/download.mjs`
Expected: `Token OK: eyJ...` printed (any JWT-looking prefix). Exit code 0.

- [ ] **Step 4: Commit**

```bash
git add scripts/
git commit -m "feat(downloader): extract demo token from themes page"
```

---

## Task 3: Downloader — fetch visible themes and master dump

**Files:**
- Modify: `scripts/download.mjs`

- [ ] **Step 1: Add API fetchers and call them from main**

Replace `scripts/download.mjs` with:

```javascript
#!/usr/bin/env node
import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = join(ROOT, 'data');
const IMAGES_DIR = join(DATA_DIR, 'images');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const THEMES_URL = 'https://pdr.infotech.gov.ua/tests/themes';
const API = 'https://api.testpdr.com/v1';

async function fetchDemoToken() {
  const res = await fetch(THEMES_URL, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Themes page ${res.status}`);
  const html = await res.text();
  const m = html.match(/user_demo_token":"([^"]+)"/);
  if (!m) throw new Error('user_demo_token not found in themes page HTML');
  return m[1];
}

async function apiGet(path, token) {
  const res = await fetch(API + path, {
    headers: {
      'User-Agent': UA,
      'Accept': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(`GET ${path} → ${res.status}`);
  return res.json();
}

async function main() {
  console.log('Fetching demo token...');
  const token = await fetchDemoToken();

  console.log('Fetching visible themes...');
  const visible = await apiGet('/user-themes-with-progress', token);
  console.log(`  ${visible.length} visible themes`);

  console.log('Fetching master question dump (this is ~37 MB)...');
  const master = await apiGet('/questions', token);
  console.log(`  topics=${master.topics?.length} questions=${master.questions?.length} answers=${master.answers?.length}`);
}

main().catch((err) => {
  console.error('FATAL:', err.message);
  process.exit(1);
});
```

- [ ] **Step 2: Run and verify counts**

Run: `node scripts/download.mjs`
Expected output similar to:
```
Fetching demo token...
Fetching visible themes...
  49 visible themes
Fetching master question dump (this is ~37 MB)...
  topics=69 questions=2336 answers=7521
```

The exact numbers may drift slightly upstream; what matters is the script completes without errors and the visible themes count is around 49.

- [ ] **Step 3: Commit**

```bash
git add scripts/download.mjs
git commit -m "feat(downloader): fetch visible themes and master dump"
```

---

## Task 4: Downloader — build slim db.json

**Files:**
- Modify: `scripts/download.mjs`

- [ ] **Step 1: Add `buildDb()` function and write the file**

Add the following function above `main()`:

```javascript
function stripExplanation(s) {
  if (!s) return '';
  // Remove `#(youtube_url)` markers; keep the rest as-is.
  return s.replace(/#\([^)]*\)/g, '').trim();
}

function buildDb(visible, master) {
  const visibleIds = new Set(visible.map((t) => t.id));

  // Index answers by questionId, sorted by order.
  const answersByQ = new Map();
  for (const a of master.answers) {
    if (!answersByQ.has(a.questionId)) answersByQ.set(a.questionId, []);
    answersByQ.get(a.questionId).push(a);
  }
  for (const list of answersByQ.values()) {
    list.sort((x, y) => (x.order ?? 0) - (y.order ?? 0));
  }

  const questions = {};
  const themeQuestionIds = new Map(); // themeId -> qid[]
  let dropped = 0;

  for (const q of master.questions) {
    if (!visibleIds.has(q.topicId)) continue;
    const rawAnswers = answersByQ.get(q.id) ?? [];
    const answers = rawAnswers.map((a) => ({
      id: a.id,
      text: a.name?.uk ?? '',
      correct: a.correct === 1,
    }));
    const correctCount = answers.filter((a) => a.correct).length;
    if (answers.length < 2 || correctCount < 1) {
      dropped++;
      continue;
    }
    questions[q.id] = {
      themeId: q.topicId,
      text: q.name?.uk ?? '',
      explanation: stripExplanation(q.explanation?.uk ?? ''),
      image: q.picture ? `QNS_${q.id}.jpg` : null,
      answers,
    };
    if (!themeQuestionIds.has(q.topicId)) themeQuestionIds.set(q.topicId, []);
    themeQuestionIds.get(q.topicId).push(q.id);
  }

  const themes = visible
    .map((t) => ({
      id: t.id,
      number: String(t.number),
      name: t.name?.uk ?? '',
      questionIds: themeQuestionIds.get(t.id) ?? [],
    }))
    .sort((a, b) => {
      const an = parseFloat(a.number);
      const bn = parseFloat(b.number);
      return an - bn;
    });

  return {
    db: {
      version: 1,
      generatedAt: new Date().toISOString(),
      themes,
      questions,
    },
    dropped,
  };
}
```

Then update `main()`:

```javascript
async function main() {
  console.log('Fetching demo token...');
  const token = await fetchDemoToken();

  console.log('Fetching visible themes...');
  const visible = await apiGet('/user-themes-with-progress', token);
  console.log(`  ${visible.length} visible themes`);

  console.log('Fetching master question dump (this is ~37 MB)...');
  const master = await apiGet('/questions', token);
  console.log(`  topics=${master.topics?.length} questions=${master.questions?.length} answers=${master.answers?.length}`);

  console.log('Building db.json...');
  const { db, dropped } = buildDb(visible, master);
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(join(DATA_DIR, 'db.json'), JSON.stringify(db, null, 2), 'utf8');
  const qCount = Object.keys(db.questions).length;
  console.log(`  themes=${db.themes.length} questions=${qCount} dropped=${dropped}`);
}
```

- [ ] **Step 2: Run and verify counts**

Run: `node scripts/download.mjs`
Expected: `themes=49 questions=~1750 dropped=0` (give or take a few). `data/db.json` exists and is valid JSON.

- [ ] **Step 3: Sanity check the output**

Run:
```bash
node -e "const db=require('./data/db.json'); const ks=Object.keys(db.questions); console.log('themes',db.themes.length,'questions',ks.length); const q=db.questions[ks[0]]; console.log('sample',JSON.stringify(q,null,2).slice(0,400));"
```
Expected: themes=49, questions count > 1500, sample question has `text`, `answers` array with ≥2 entries, exactly some `correct:true`.

- [ ] **Step 4: Commit**

```bash
git add scripts/download.mjs
git commit -m "feat(downloader): build slim Ukrainian-only db.json"
```

---

## Task 5: Downloader — image downloads with concurrency and retry

**Files:**
- Modify: `scripts/download.mjs`

- [ ] **Step 1: Add image downloader**

Add these functions above `main()`:

```javascript
const IMAGE_BASE = 'https://web.testpdr.com/storage/questions/';

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

async function downloadOne(filename, attempt = 1) {
  const dest = join(IMAGES_DIR, filename);
  if (await exists(dest)) return { filename, status: 'skip' };
  try {
    const res = await fetch(IMAGE_BASE + filename, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    await writeFile(dest, buf);
    return { filename, status: 'ok' };
  } catch (err) {
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 500 * attempt));
      return downloadOne(filename, attempt + 1);
    }
    return { filename, status: 'fail', error: err.message };
  }
}

async function downloadImages(db) {
  await mkdir(IMAGES_DIR, { recursive: true });
  const queue = [];
  for (const q of Object.values(db.questions)) {
    if (q.image) queue.push(q.image);
  }
  console.log(`Downloading ${queue.length} images (8 concurrent)...`);
  const failures = [];
  let done = 0;
  let next = 0;
  const CONCURRENCY = 8;

  async function worker() {
    while (true) {
      const i = next++;
      if (i >= queue.length) return;
      const r = await downloadOne(queue[i]);
      done++;
      if (r.status === 'fail') failures.push(`${r.filename}\t${r.error}`);
      if (done % 100 === 0 || done === queue.length) {
        process.stdout.write(`\r  ${done}/${queue.length}`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  process.stdout.write('\n');

  if (failures.length) {
    await writeFile(join(DATA_DIR, '_failed_images.txt'), failures.join('\n') + '\n', 'utf8');
    console.log(`  ${failures.length} failures logged to data/_failed_images.txt`);
  } else {
    console.log('  all images downloaded');
  }
}
```

Append a call at the end of `main()`:

```javascript
  await downloadImages(db);
  console.log('Done.');
```

- [ ] **Step 2: Run end-to-end**

Run: `node scripts/download.mjs`
Expected: progress counter advances to ~1500/1500 (give or take), `Done.` printed. `data/images/` populated.

- [ ] **Step 3: Verify image count**

Run (PowerShell):
```powershell
(Get-ChildItem data\images\*.jpg).Count
```
Expected: > 1000 (the exact number depends on how many questions have pictures).

- [ ] **Step 4: Commit**

```bash
git add scripts/download.mjs scripts/README.md
git commit -m "feat(downloader): download question images with retry"
```

---

## Task 6: Quiz engine unit tests (TDD setup)

**Files:**
- Create: `tests/quiz.test.mjs`

- [ ] **Step 1: Write failing tests for `pickRandom` and `score`**

```javascript
// tests/quiz.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickRandom, score, retryWrong } from '../js/quiz.js';

const mockDb = {
  themes: [
    { id: 1, number: '1', name: 'A', questionIds: [10, 11, 12] },
    { id: 2, number: '2', name: 'B', questionIds: [20, 21, 22, 23] },
    { id: 3, number: '3', name: 'C', questionIds: [30] },
  ],
  questions: {
    10: { themeId: 1, text: 'q10', answers: [{ id: 1, text: 'a', correct: true }, { id: 2, text: 'b', correct: false }], explanation: '', image: null },
    11: { themeId: 1, text: 'q11', answers: [{ id: 3, text: 'a', correct: false }, { id: 4, text: 'b', correct: true }], explanation: '', image: null },
    12: { themeId: 1, text: 'q12', answers: [{ id: 5, text: 'a', correct: true }, { id: 6, text: 'b', correct: false }], explanation: '', image: null },
    20: { themeId: 2, text: 'q20', answers: [{ id: 7, text: 'a', correct: true }, { id: 8, text: 'b', correct: false }], explanation: '', image: null },
    21: { themeId: 2, text: 'q21', answers: [{ id: 9, text: 'a', correct: false }, { id: 10, text: 'b', correct: true }], explanation: '', image: null },
    22: { themeId: 2, text: 'q22', answers: [{ id: 11, text: 'a', correct: true }, { id: 12, text: 'b', correct: false }], explanation: '', image: null },
    23: { themeId: 2, text: 'q23', answers: [{ id: 13, text: 'a', correct: true }, { id: 14, text: 'b', correct: false }], explanation: '', image: null },
    30: { themeId: 3, text: 'q30', answers: [{ id: 15, text: 'a', correct: true }, { id: 16, text: 'b', correct: false }], explanation: '', image: null },
  },
};

test('pickRandom returns N unique question IDs from selected themes', () => {
  const ids = pickRandom(mockDb, [1, 2], 5);
  assert.equal(ids.length, 5);
  assert.equal(new Set(ids).size, 5, 'ids must be unique');
  for (const id of ids) {
    const q = mockDb.questions[id];
    assert.ok([1, 2].includes(q.themeId), `id ${id} themeId=${q.themeId} not in [1,2]`);
  }
});

test('pickRandom with null themeIds uses all themes', () => {
  const ids = pickRandom(mockDb, null, 8);
  assert.equal(ids.length, 8);
  assert.equal(new Set(ids).size, 8);
});

test('pickRandom throws when pool smaller than count', () => {
  assert.throws(() => pickRandom(mockDb, [3], 5), /pool/i);
});

test('pickRandom looks random over many runs', () => {
  const counts = new Map();
  for (let i = 0; i < 1000; i++) {
    for (const id of pickRandom(mockDb, [1, 2], 3)) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  // 7 questions, 3 picked per run, 1000 runs → expected ~ 3000/7 ≈ 428 per id.
  // Be loose: every id picked at least 200 times.
  for (const [id, n] of counts) {
    assert.ok(n > 200, `id ${id} picked only ${n} times`);
  }
  assert.equal(counts.size, 7, 'every available id should appear at least once');
});

test('score counts correct answers and lists wrong question IDs', () => {
  const quiz = {
    questionIds: [10, 11, 20],
    // answer ids: 10's correct=1, 11's correct=4, 20's correct=7
    userAnswers: { 10: 1, 11: 3, 20: 8 }, // got 10 right; 11 and 20 wrong
  };
  const r = score(quiz, mockDb);
  assert.equal(r.correct, 1);
  assert.equal(r.total, 3);
  assert.deepEqual(r.wrongIds.sort(), [11, 20]);
});

test('score treats unanswered questions as wrong', () => {
  const quiz = { questionIds: [10, 11], userAnswers: { 10: 1 } };
  const r = score(quiz, mockDb);
  assert.equal(r.correct, 1);
  assert.deepEqual(r.wrongIds, [11]);
});

test('retryWrong builds a quiz containing exactly the given wrong IDs', () => {
  const q = retryWrong([11, 20]);
  assert.deepEqual(q.questionIds.sort(), [11, 20]);
  assert.deepEqual(q.userAnswers, {});
  assert.equal(q.mode, 'training');
});
```

- [ ] **Step 2: Run tests to verify they fail (no `js/quiz.js` yet)**

Run: `node --test tests/`
Expected: all 7 tests fail with `Cannot find module ../js/quiz.js` or similar.

- [ ] **Step 3: Commit failing tests**

```bash
git add tests/
git commit -m "test(quiz): add failing unit tests for quiz engine"
```

---

## Task 7: Quiz engine implementation

**Files:**
- Create: `js/quiz.js`

- [ ] **Step 1: Implement the engine to make tests pass**

```javascript
// js/quiz.js — pure quiz logic. No DOM, no storage, no network.

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Pick `count` random question IDs from the union of the given themes.
 * @param {object} db   - full db.json structure
 * @param {number[]|null} themeIds - selected theme IDs, or null for all
 * @param {number} count
 * @returns {number[]}
 */
export function pickRandom(db, themeIds, count) {
  const allowed = themeIds === null
    ? new Set(db.themes.map((t) => t.id))
    : new Set(themeIds);
  const pool = [];
  for (const t of db.themes) {
    if (allowed.has(t.id)) pool.push(...t.questionIds);
  }
  if (pool.length < count) {
    throw new Error(`pool too small: have ${pool.length}, need ${count}`);
  }
  return shuffle(pool).slice(0, count);
}

/**
 * Score a quiz. Unanswered questions count as wrong.
 * @param {{questionIds:number[], userAnswers:Object<number,number>}} quiz
 * @param {object} db
 * @returns {{correct:number,total:number,wrongIds:number[]}}
 */
export function score(quiz, db) {
  let correct = 0;
  const wrongIds = [];
  for (const qid of quiz.questionIds) {
    const q = db.questions[qid];
    const chosen = quiz.userAnswers[qid];
    const isCorrect = q.answers.some((a) => a.id === chosen && a.correct);
    if (isCorrect) correct++;
    else wrongIds.push(qid);
  }
  return { correct, total: quiz.questionIds.length, wrongIds };
}

/**
 * Build a fresh training quiz from a list of wrong question IDs.
 * @param {number[]} wrongIds
 * @returns {{questionIds:number[], userAnswers:Object, mode:'training'|'exam', startedAt:number}}
 */
export function retryWrong(wrongIds) {
  return {
    questionIds: shuffle(wrongIds),
    userAnswers: {},
    mode: 'training',
    startedAt: Date.now(),
  };
}

/**
 * Build a fresh quiz of the given question IDs.
 * @param {number[]} questionIds
 * @param {'training'|'exam'} mode
 */
export function newQuiz(questionIds, mode) {
  return {
    questionIds,
    userAnswers: {},
    mode,
    startedAt: Date.now(),
  };
}
```

- [ ] **Step 2: Run tests to verify they pass**

Run: `node --test tests/`
Expected: all 7 tests pass.

- [ ] **Step 3: Commit**

```bash
git add js/quiz.js
git commit -m "feat(quiz): implement pickRandom, score, retryWrong, newQuiz"
```

---

## Task 8: Storage and DB modules

**Files:**
- Create: `js/storage.js`
- Create: `js/db.js`

- [ ] **Step 1: Write `js/storage.js`**

```javascript
// js/storage.js — only place that touches localStorage.

const KEY_MISTAKES = 'pdr.mistakes';
const KEY_SETTINGS = 'pdr.settings';

const DEFAULT_SETTINGS = {
  examTimerSec: 1200,        // 20 min
  timerEnabled: true,
  selectedThemeIds: null,    // null = all
};

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

export function getMistakes() {
  const arr = readJson(KEY_MISTAKES, []);
  return Array.isArray(arr) ? arr : [];
}

export function addMistakes(ids) {
  const set = new Set(getMistakes());
  for (const id of ids) set.add(id);
  writeJson(KEY_MISTAKES, [...set]);
}

export function removeMistakes(ids) {
  const drop = new Set(ids);
  writeJson(KEY_MISTAKES, getMistakes().filter((id) => !drop.has(id)));
}

export function clearMistakes() {
  localStorage.removeItem(KEY_MISTAKES);
}

export function getSettings() {
  return { ...DEFAULT_SETTINGS, ...readJson(KEY_SETTINGS, {}) };
}

export function saveSettings(patch) {
  writeJson(KEY_SETTINGS, { ...getSettings(), ...patch });
}
```

- [ ] **Step 2: Write `js/db.js`**

```javascript
// js/db.js — load and query db.json.

let _db = null;

export async function loadDb() {
  if (_db) return _db;
  const res = await fetch('data/db.json');
  if (!res.ok) {
    throw new Error(
      `Не вдалося завантажити data/db.json (${res.status}). ` +
      `Запустіть: node scripts/download.mjs`
    );
  }
  _db = await res.json();
  return _db;
}

export function getDb() {
  if (!_db) throw new Error('DB not loaded');
  return _db;
}

export function getQuestion(id) {
  const q = getDb().questions[id];
  if (!q) throw new Error(`Unknown question ${id}`);
  return q;
}

export function getTheme(id) {
  const t = getDb().themes.find((x) => x.id === id);
  if (!t) throw new Error(`Unknown theme ${id}`);
  return t;
}

export function imageUrl(question) {
  return question.image ? `data/images/${question.image}` : null;
}
```

- [ ] **Step 3: Quick syntax check**

Run: `node --check js/storage.js; node --check js/db.js`
Expected: no output, exit code 0 for both.

- [ ] **Step 4: Commit**

```bash
git add js/storage.js js/db.js
git commit -m "feat: add storage and db modules"
```

---

## Task 9: HTML shell and CSS

**Files:**
- Create: `index.html`
- Create: `styles.css`

- [ ] **Step 1: Write `index.html`**

```html
<!DOCTYPE html>
<html lang="uk">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>ПДР Тренер</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <header>
    <h1><a href="#" id="home-link">ПДР Тренер</a></h1>
    <div id="timer" class="hidden"></div>
  </header>

  <main id="app">
    <section id="screen-loading"><p>Завантаження…</p></section>

    <section id="screen-error" class="hidden">
      <h2>Помилка</h2>
      <pre id="error-msg"></pre>
    </section>

    <section id="screen-home" class="hidden">
      <button data-action="random20">Випадкові 20 питань (усі теми)</button>
      <button data-action="exam">Іспит (20, з таймером)</button>
      <button data-action="pick-themes">Обрати теми</button>
      <button data-action="mistakes" id="btn-mistakes">Робота над помилками</button>
      <button data-action="browse">Переглянути теми</button>
      <button data-action="settings">Налаштування</button>
    </section>

    <section id="screen-themes" class="hidden">
      <h2>Оберіть теми</h2>
      <div class="row">
        <button data-action="themes-all">Обрати всі</button>
        <button data-action="themes-none">Очистити</button>
      </div>
      <div id="theme-list"></div>
      <button data-action="themes-start" class="primary">Почати</button>
    </section>

    <section id="screen-quiz" class="hidden">
      <div id="quiz-progress"></div>
      <div id="quiz-question"></div>
      <div id="quiz-answers"></div>
      <div id="quiz-feedback" class="hidden"></div>
      <button id="quiz-next" class="hidden primary">Далі</button>
    </section>

    <section id="screen-results" class="hidden">
      <h2>Результат</h2>
      <div id="results-score"></div>
      <div id="results-wrong"></div>
      <div class="row">
        <button data-action="retry-wrong" id="btn-retry-wrong">Повторити з помилками</button>
        <button data-action="new-random">Новий тест</button>
        <button data-action="home">На головну</button>
      </div>
    </section>

    <section id="screen-browse" class="hidden">
      <h2>Перегляд тем</h2>
      <div id="browse-content"></div>
      <button data-action="home">Назад</button>
    </section>

    <section id="screen-settings" class="hidden">
      <h2>Налаштування</h2>
      <label><input type="checkbox" id="set-timer-enabled" /> Таймер у режимі іспиту</label>
      <label>Тривалість іспиту (хв):
        <input type="number" id="set-timer-min" min="1" max="120" />
      </label>
      <button data-action="clear-mistakes">Очистити список помилок</button>
      <button data-action="home">Назад</button>
    </section>
  </main>

  <script type="module" src="app.js"></script>
</body>
</html>
```

- [ ] **Step 2: Write `styles.css`**

```css
:root {
  --bg: #fafafa;
  --fg: #222;
  --muted: #666;
  --border: #ddd;
  --primary: #1565c0;
  --correct: #2e7d32;
  --wrong: #c62828;
  --correct-bg: #e8f5e9;
  --wrong-bg: #ffebee;
}

* { box-sizing: border-box; }

html, body {
  margin: 0;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  font-size: 16px;
  color: var(--fg);
  background: var(--bg);
}

header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
  background: white;
  position: sticky;
  top: 0;
  z-index: 10;
}

header h1 { margin: 0; font-size: 1.2rem; }
header h1 a { color: inherit; text-decoration: none; }

#timer { font-variant-numeric: tabular-nums; font-weight: 600; }
#timer.warn { color: var(--wrong); }

main {
  max-width: 720px;
  margin: 0 auto;
  padding: 16px;
}

section { display: block; }
.hidden { display: none !important; }

button {
  display: block;
  width: 100%;
  margin: 8px 0;
  padding: 14px 16px;
  font-size: 1rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: white;
  cursor: pointer;
  text-align: left;
}

button:hover { background: #f0f0f0; }
button:disabled { opacity: 0.5; cursor: not-allowed; }
button.primary { background: var(--primary); color: white; border-color: var(--primary); }
button.primary:hover { background: #0d47a1; }

.row { display: flex; gap: 8px; }
.row button { flex: 1; }

#quiz-progress {
  font-size: 0.9rem;
  color: var(--muted);
  margin-bottom: 12px;
}

#quiz-question {
  font-size: 1.1rem;
  line-height: 1.5;
  margin-bottom: 16px;
}

#quiz-question img {
  max-width: 100%;
  height: auto;
  display: block;
  margin: 12px 0;
  border-radius: 8px;
}

#quiz-answers button.correct { background: var(--correct-bg); border-color: var(--correct); color: var(--correct); }
#quiz-answers button.wrong   { background: var(--wrong-bg);   border-color: var(--wrong);   color: var(--wrong); }
#quiz-answers button:disabled { opacity: 1; cursor: default; }

#quiz-feedback {
  margin-top: 16px;
  padding: 12px;
  border-radius: 8px;
  background: #fffde7;
  white-space: pre-wrap;
  font-size: 0.95rem;
  line-height: 1.5;
}

#results-score { font-size: 1.5rem; margin-bottom: 16px; }
#results-wrong .wrong-card {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px;
  margin: 8px 0;
  background: white;
}

#theme-list label {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px;
  border-bottom: 1px solid var(--border);
}

label { display: block; margin: 8px 0; }
input[type="number"] { width: 80px; padding: 4px; font-size: 1rem; }
```

- [ ] **Step 3: Commit**

```bash
git add index.html styles.css
git commit -m "feat: add HTML shell and CSS"
```

---

## Task 10: Render module (screen renderers)

**Files:**
- Create: `js/render.js`

- [ ] **Step 1: Implement renderers**

```javascript
// js/render.js — DOM rendering helpers. The only place that builds HTML.

import { getDb, getQuestion, getTheme, imageUrl } from './db.js';

const SCREENS = ['loading', 'error', 'home', 'themes', 'quiz', 'results', 'browse', 'settings'];

export function showScreen(name) {
  for (const s of SCREENS) {
    document.getElementById(`screen-${s}`).classList.toggle('hidden', s !== name);
  }
  document.getElementById('timer').classList.add('hidden');
  window.scrollTo(0, 0);
}

export function showError(msg) {
  document.getElementById('error-msg').textContent = msg;
  showScreen('error');
}

function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  for (const c of children) {
    if (c == null) continue;
    e.append(c.nodeType ? c : document.createTextNode(c));
  }
  return e;
}

export function renderHome({ hasMistakes }) {
  document.getElementById('btn-mistakes').disabled = !hasMistakes;
  showScreen('home');
}

export function renderThemePicker(selectedIds) {
  const list = document.getElementById('theme-list');
  list.innerHTML = '';
  const sel = new Set(selectedIds ?? getDb().themes.map((t) => t.id));
  for (const t of getDb().themes) {
    const cb = el('input', { type: 'checkbox', value: String(t.id) });
    cb.checked = sel.has(t.id);
    cb.dataset.themeId = String(t.id);
    list.append(el('label', {}, cb, ` ${t.number}. ${t.name} (${t.questionIds.length})`));
  }
  showScreen('themes');
}

export function getCheckedThemeIds() {
  return Array.from(document.querySelectorAll('#theme-list input:checked'))
    .map((cb) => Number(cb.dataset.themeId));
}

export function setAllThemes(checked) {
  for (const cb of document.querySelectorAll('#theme-list input')) cb.checked = checked;
}

export function renderQuestion(quiz, idx, opts) {
  const qid = quiz.questionIds[idx];
  const q = getQuestion(qid);
  document.getElementById('quiz-progress').textContent = `Питання ${idx + 1} з ${quiz.questionIds.length}`;

  const qBox = document.getElementById('quiz-question');
  qBox.innerHTML = '';
  qBox.append(el('div', {}, q.text));
  const url = imageUrl(q);
  if (url) {
    const img = el('img', { loading: 'lazy', alt: '' });
    img.src = url;
    img.onerror = () => { img.style.display = 'none'; };
    qBox.append(img);
  }

  const aBox = document.getElementById('quiz-answers');
  aBox.innerHTML = '';
  for (const a of q.answers) {
    const btn = el('button', {}, a.text);
    btn.dataset.answerId = String(a.id);
    btn.addEventListener('click', () => opts.onAnswer(qid, a.id, btn));
    aBox.append(btn);
  }

  const fb = document.getElementById('quiz-feedback');
  fb.classList.add('hidden');
  fb.textContent = '';
  document.getElementById('quiz-next').classList.add('hidden');

  showScreen('quiz');
}

export function showFeedback(qid, chosenId) {
  const q = getQuestion(qid);
  const correct = q.answers.find((a) => a.correct);
  for (const btn of document.querySelectorAll('#quiz-answers button')) {
    btn.disabled = true;
    const aid = Number(btn.dataset.answerId);
    if (aid === correct.id) btn.classList.add('correct');
    else if (aid === chosenId) btn.classList.add('wrong');
  }
  if (q.explanation) {
    const fb = document.getElementById('quiz-feedback');
    fb.textContent = q.explanation;
    fb.classList.remove('hidden');
  }
  document.getElementById('quiz-next').classList.remove('hidden');
}

export function renderResults({ correct, total, wrongIds }, db) {
  document.getElementById('results-score').textContent = `${correct} / ${total}`;
  document.getElementById('btn-retry-wrong').disabled = wrongIds.length === 0;
  const box = document.getElementById('results-wrong');
  box.innerHTML = '';
  for (const id of wrongIds) {
    const q = db.questions[id];
    const correctAns = q.answers.find((a) => a.correct);
    const card = el('div', { className: 'wrong-card' });
    card.append(el('div', {}, q.text));
    card.append(el('div', { style: 'color:var(--correct);margin-top:6px;' }, `✓ ${correctAns.text}`));
    if (q.explanation) card.append(el('div', { style: 'color:var(--muted);margin-top:6px;white-space:pre-wrap;' }, q.explanation));
    box.append(card);
  }
  showScreen('results');
}

export function renderBrowse() {
  const box = document.getElementById('browse-content');
  box.innerHTML = '';
  for (const t of getDb().themes) {
    const det = el('details');
    det.append(el('summary', {}, `${t.number}. ${t.name} (${t.questionIds.length})`));
    for (const qid of t.questionIds) {
      const q = getQuestion(qid);
      const card = el('div', { className: 'wrong-card' });
      card.append(el('div', {}, q.text));
      const correct = q.answers.find((a) => a.correct);
      card.append(el('div', { style: 'color:var(--correct);margin-top:6px;' }, `✓ ${correct.text}`));
      det.append(card);
    }
    box.append(det);
  }
  showScreen('browse');
}

export function renderSettings(settings) {
  document.getElementById('set-timer-enabled').checked = settings.timerEnabled;
  document.getElementById('set-timer-min').value = Math.round(settings.examTimerSec / 60);
  showScreen('settings');
}

export function showTimer(secondsLeft) {
  const t = document.getElementById('timer');
  const m = Math.floor(secondsLeft / 60);
  const s = secondsLeft % 60;
  t.textContent = `${m}:${String(s).padStart(2, '0')}`;
  t.classList.remove('hidden');
  t.classList.toggle('warn', secondsLeft <= 60);
}

export function hideTimer() {
  document.getElementById('timer').classList.add('hidden');
}
```

- [ ] **Step 2: Syntax check**

Run: `node --check js/render.js`
Expected: no output, exit 0.

- [ ] **Step 3: Commit**

```bash
git add js/render.js
git commit -m "feat: add render module"
```

---

## Task 11: App entry — wire everything together

**Files:**
- Create: `app.js`

- [ ] **Step 1: Implement `app.js`**

```javascript
// app.js — entry point. Wires screens and user actions.

import { loadDb, getDb } from './js/db.js';
import { newQuiz, pickRandom, score, retryWrong } from './js/quiz.js';
import {
  getMistakes, addMistakes, removeMistakes, clearMistakes,
  getSettings, saveSettings,
} from './js/storage.js';
import * as ui from './js/render.js';

let state = {
  quiz: null,
  idx: 0,
  timerId: null,
};

function go(screen) {
  switch (screen) {
    case 'home':
      ui.renderHome({ hasMistakes: getMistakes().length > 0 });
      break;
    case 'themes':
      ui.renderThemePicker(getSettings().selectedThemeIds);
      break;
    case 'browse':
      ui.renderBrowse();
      break;
    case 'settings':
      ui.renderSettings(getSettings());
      break;
  }
}

function startQuiz(questionIds, mode) {
  state.quiz = newQuiz(questionIds, mode);
  state.idx = 0;
  if (mode === 'exam' && getSettings().timerEnabled) startTimer();
  showCurrent();
}

function showCurrent() {
  ui.renderQuestion(state.quiz, state.idx, { onAnswer });
}

function onAnswer(qid, answerId, btn) {
  state.quiz.userAnswers[qid] = answerId;
  if (state.quiz.mode === 'training') {
    ui.showFeedback(qid, answerId);
    document.getElementById('quiz-next').onclick = advance;
  } else {
    advance();
  }
}

function advance() {
  state.idx++;
  if (state.idx >= state.quiz.questionIds.length) finishQuiz();
  else showCurrent();
}

function finishQuiz() {
  stopTimer();
  const db = getDb();
  const r = score(state.quiz, db);
  if (r.wrongIds.length) addMistakes(r.wrongIds);
  // remove correctly answered ones from the mistakes list
  const correctIds = state.quiz.questionIds.filter((id) => !r.wrongIds.includes(id));
  if (correctIds.length) removeMistakes(correctIds);
  ui.renderResults(r, db);
  state.lastWrong = r.wrongIds;
}

function startTimer() {
  let left = getSettings().examTimerSec;
  ui.showTimer(left);
  state.timerId = setInterval(() => {
    left--;
    ui.showTimer(left);
    if (left <= 0) {
      stopTimer();
      finishQuiz();
    }
  }, 1000);
}

function stopTimer() {
  if (state.timerId) clearInterval(state.timerId);
  state.timerId = null;
  ui.hideTimer();
}

function handleAction(action) {
  const s = getSettings();
  switch (action) {
    case 'random20':
      startQuiz(pickRandom(getDb(), null, 20), 'training');
      break;
    case 'exam':
      startQuiz(pickRandom(getDb(), null, 20), 'exam');
      break;
    case 'pick-themes':
      go('themes');
      break;
    case 'themes-all':
      ui.setAllThemes(true);
      break;
    case 'themes-none':
      ui.setAllThemes(false);
      break;
    case 'themes-start': {
      const ids = ui.getCheckedThemeIds();
      if (!ids.length) { alert('Оберіть хоча б одну тему'); return; }
      saveSettings({ selectedThemeIds: ids });
      try {
        startQuiz(pickRandom(getDb(), ids, 20), 'training');
      } catch (e) {
        alert(e.message);
      }
      break;
    }
    case 'mistakes': {
      const m = getMistakes();
      if (!m.length) return;
      startQuiz(retryWrong(m).questionIds, 'training');
      break;
    }
    case 'browse':
      go('browse');
      break;
    case 'settings':
      go('settings');
      break;
    case 'clear-mistakes':
      if (confirm('Очистити список помилок?')) {
        clearMistakes();
        go('home');
      }
      break;
    case 'retry-wrong':
      if (state.lastWrong?.length) startQuiz(retryWrong(state.lastWrong).questionIds, 'training');
      break;
    case 'new-random':
      startQuiz(pickRandom(getDb(), null, 20), 'training');
      break;
    case 'home':
      stopTimer();
      go('home');
      break;
  }
}

function bindEvents() {
  document.body.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (t) handleAction(t.dataset.action);
  });
  document.getElementById('home-link').addEventListener('click', (e) => {
    e.preventDefault(); handleAction('home');
  });
  document.getElementById('set-timer-enabled').addEventListener('change', (e) => {
    saveSettings({ timerEnabled: e.target.checked });
  });
  document.getElementById('set-timer-min').addEventListener('change', (e) => {
    const min = Math.max(1, Math.min(120, Number(e.target.value) || 20));
    saveSettings({ examTimerSec: min * 60 });
  });
}

async function init() {
  bindEvents();
  try {
    await loadDb();
    go('home');
  } catch (e) {
    ui.showError(e.message);
  }
}

init();
```

- [ ] **Step 2: Syntax check**

Run: `node --check app.js`
Expected: no output, exit 0.

- [ ] **Step 3: Commit**

```bash
git add app.js
git commit -m "feat: add app entry, wire all screens"
```

---

## Task 12: Manual smoke test and final verification

**Files:** none (verification only)

- [ ] **Step 1: Make sure data is generated**

Run: `node scripts/download.mjs`
Expected: completes successfully, `data/db.json` and `data/images/*.jpg` exist.

- [ ] **Step 2: Run all unit tests**

Run: `node --test tests/`
Expected: all tests pass.

- [ ] **Step 3: Start a static server and load the app**

Run (in a separate terminal): `python -m http.server 8000`
Open http://localhost:8000 in a browser.

- [ ] **Step 4: Smoke-test each screen**

Verify manually:
- Home loads, all 6 buttons visible, "Робота над помилками" disabled (no mistakes yet).
- "Випадкові 20 питань" → 20-question training quiz, click answers, see green/red, see explanation, "Далі" advances, results screen at end.
- Make at least one wrong answer → results screen lists it; "Робота над помилками" on home is now enabled.
- "Іспит" → timer appears in header counting down from 20:00, no feedback per question, results at end.
- "Обрати теми" → 49 checkboxes shown with question counts; pick a few; "Почати" runs a quiz from that subset only.
- "Переглянути теми" → expandable list of all themes with questions and correct answers visible.
- "Налаштування" → toggle timer, change timer minutes, "Очистити список помилок" works after confirming.
- Reload the page → mistakes list and settings persist.
- A question with an image displays the image from `data/images/`.

- [ ] **Step 5: Tag final commit**

```bash
git add -A
git diff --cached --quiet || git commit -m "chore: final touches after smoke test"
git tag v1.0.0
```

---

## Self-review

- **Spec coverage**: Each spec section maps to a task —
  - Data source / endpoints → Tasks 2–4.
  - Slim db.json shape → Task 4.
  - Image strategy (full offline) → Task 5.
  - Architecture (3 layers, file structure) → Task 1 + module tasks (6–11).
  - Screens (Home, Themes, Quiz, Results, Browse, Settings, Mistakes) → Tasks 9, 10, 11.
  - Quiz engine (`pickRandom`, `score`, `retryWrong`) → Tasks 6–7.
  - Storage keys (`pdr.mistakes`, `pdr.settings`) → Task 8.
  - Error handling (missing db.json, image 404, token expiry) → Tasks 5 (retries), 8 (db error), 10 (img onerror).
  - Testing strategy (unit tests + manual smoke) → Tasks 6–7, 12.
  - `.gitignore` (data/, node_modules/) → Task 1.
- **Placeholder scan**: No TBD/TODO; every code step has full code; commands are exact.
- **Type consistency**: `pickRandom`, `score`, `retryWrong`, `newQuiz` signatures and the quiz/db shapes are consistent across `quiz.js`, `render.js`, `app.js`, and the tests.
- One spec item — `pdr.currentQuiz` for crash recovery — is intentionally not implemented (YAGNI for v1; quiz lives in memory). Noted as out of scope.
