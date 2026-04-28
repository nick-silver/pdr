# SRS + Stats Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Leitner-box spaced repetition and a stats dashboard to ПДР Trainer, with a hero-card home screen and per-question history.

**Architecture:** Two new pure modules (`js/srs.js` scheduler, `js/stats.js` aggregators) with TDD. Storage layer extends with cards/history/exams/daily. Render layer extends with hero card, stats screen, grading row, history footer. App.js wires the new "review" action and stats screen.

**Tech Stack:** Vanilla JS ES modules, no framework. `node --test` for unit tests. localStorage for persistence.

**Reference spec:** `docs/superpowers/specs/2026-04-29-srs-and-stats-design.md`

---

## File map

| File | Action | Responsibility |
|------|--------|----------------|
| `js/srs.js` | Create | Pure Leitner scheduler: `gradeCard`, `pickSession`, `BOX_INTERVALS_MS` |
| `js/stats.js` | Create | Pure aggregators: `computeKpis`, `boxDistribution`, `themeStats`, `heatmapBuckets`, `getHomeData` |
| `js/storage.js` | Modify | Add cards/history/exams/daily/settings accessors, v2 migration |
| `js/render.js` | Modify | Add `renderHero`, `renderStats`, grading row, history footer |
| `js/db.js` | Unchanged | — |
| `js/quiz.js` | Unchanged | — |
| `app.js` | Modify | Wire review action, stats screen, grading callback, exam append |
| `index.html` | Modify | Add hero card markup, stats section, grading-row container |
| `styles.css` | Modify | Hero card, KPIs, box bar, heatmap, theme table, grading row |
| `tests/srs.test.mjs` | Create | Leitner transitions, session composition |
| `tests/stats.test.mjs` | Create | KPI math, theme aggregation, heatmap buckets |

---

## Task 1: Leitner scheduler — `gradeCard` (TDD)

**Files:**
- Create: `js/srs.js`
- Test: `tests/srs.test.mjs`

- [ ] **Step 1: Write the failing tests for `gradeCard`**

Create `tests/srs.test.mjs`:

```js
// tests/srs.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradeCard, BOX_INTERVALS_MS } from '../js/srs.js';

const NOW = 1_700_000_000_000;
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

function baseCard(box) {
  return { box, dueAt: NOW - DAY, lastSeen: NOW - DAY, reps: 3, wrongCount: 0 };
}

test('BOX_INTERVALS_MS matches spec', () => {
  assert.deepEqual(BOX_INTERVALS_MS, [10 * MIN, 1 * DAY, 2 * DAY, 4 * DAY, 7 * DAY]);
});

test('gradeCard wrong from any box resets to box 1, dueAt=now+10min', () => {
  for (let b = 1; b <= 5; b++) {
    const c = gradeCard(baseCard(b), 'wrong', NOW);
    assert.equal(c.box, 1, `from box ${b}`);
    assert.equal(c.dueAt, NOW + 10 * MIN);
    assert.equal(c.wrongCount, 1);
    assert.equal(c.reps, 4);
    assert.equal(c.lastSeen, NOW);
  }
});

test('gradeCard hard keeps box, dueAt=now+interval[box]', () => {
  for (let b = 1; b <= 5; b++) {
    const c = gradeCard(baseCard(b), 'hard', NOW);
    assert.equal(c.box, b);
    assert.equal(c.dueAt, NOW + BOX_INTERVALS_MS[b - 1]);
    assert.equal(c.wrongCount, 0);
    assert.equal(c.reps, 4);
  }
});

test('gradeCard good promotes box by 1, clamped to 5', () => {
  assert.equal(gradeCard(baseCard(1), 'good', NOW).box, 2);
  assert.equal(gradeCard(baseCard(4), 'good', NOW).box, 5);
  assert.equal(gradeCard(baseCard(5), 'good', NOW).box, 5);
});

test('gradeCard easy promotes box by 2, clamped to 5', () => {
  assert.equal(gradeCard(baseCard(1), 'easy', NOW).box, 3);
  assert.equal(gradeCard(baseCard(3), 'easy', NOW).box, 5);
  assert.equal(gradeCard(baseCard(4), 'easy', NOW).box, 5);
  assert.equal(gradeCard(baseCard(5), 'easy', NOW).box, 5);
});

test('gradeCard easy uses interval of NEW box', () => {
  const c = gradeCard(baseCard(1), 'easy', NOW); // box 1 -> box 3
  assert.equal(c.dueAt, NOW + BOX_INTERVALS_MS[2]); // 2 days
});

test('gradeCard throws on unknown result', () => {
  assert.throws(() => gradeCard(baseCard(1), 'maybe', NOW), /unknown result/i);
});
```

- [ ] **Step 2: Run tests, verify they fail**

Run: `node --test tests/srs.test.mjs`
Expected: FAIL with "Cannot find module '../js/srs.js'".

- [ ] **Step 3: Implement `js/srs.js` to satisfy `gradeCard` tests**

Create `js/srs.js`:

```js
// js/srs.js — pure Leitner scheduler. No DOM, no storage, no network.

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

export const BOX_INTERVALS_MS = [10 * MIN, 1 * DAY, 2 * DAY, 4 * DAY, 7 * DAY];

/**
 * @param {{box:1|2|3|4|5,dueAt:number,lastSeen:number,reps:number,wrongCount:number}} card
 * @param {'wrong'|'hard'|'good'|'easy'} result
 * @param {number} now epoch ms
 * @returns {object} new card (does not mutate input)
 */
export function gradeCard(card, result, now) {
  let box = card.box;
  let wrongCount = card.wrongCount;
  switch (result) {
    case 'wrong':
      box = 1;
      wrongCount += 1;
      break;
    case 'hard':
      // box unchanged
      break;
    case 'good':
      box = Math.min(box + 1, 5);
      break;
    case 'easy':
      box = Math.min(box + 2, 5);
      break;
    default:
      throw new Error(`unknown result: ${result}`);
  }
  const interval = result === 'wrong' ? 10 * MIN : BOX_INTERVALS_MS[box - 1];
  return {
    box,
    dueAt: now + interval,
    lastSeen: now,
    reps: card.reps + 1,
    wrongCount,
  };
}
```

- [ ] **Step 4: Run tests, verify pass**

Run: `node --test tests/srs.test.mjs`
Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add js/srs.js tests/srs.test.mjs
git commit -m "feat(srs): add Leitner gradeCard scheduler"
```

---

## Task 2: Session composition — `pickSession` (TDD)

**Files:**
- Modify: `js/srs.js`
- Modify: `tests/srs.test.mjs`

- [ ] **Step 1: Append failing tests for `pickSession`**

Append to `tests/srs.test.mjs`:

```js
import { pickSession } from '../js/srs.js';

function makeCards(entries) {
  // entries = [[qid, dueAt], ...]
  const cards = {};
  for (const [qid, dueAt] of entries) {
    cards[qid] = { box: 1, dueAt, lastSeen: 0, reps: 1, wrongCount: 0 };
  }
  return cards;
}

test('pickSession returns due-then-new, capped at sessionMax, shuffled deterministically', () => {
  const cards = makeCards([
    [1, NOW - 10],  // due
    [2, NOW - 5],   // due
    [3, NOW + DAY], // not due
  ]);
  const allQids = [1, 2, 3, 4, 5, 6, 7];
  const out = pickSession({
    cards, allQids, now: NOW,
    dailyNewCap: 20, newToday: 0, sessionMax: 30,
    rand: () => 0.5, // deterministic-ish
  });
  // contains the 2 due cards + up to 4 new (4,5,6,7), capped at sessionMax
  const set = new Set(out);
  assert.ok(set.has(1) && set.has(2), 'must include due cards');
  assert.equal(set.size, out.length, 'no duplicates');
  for (const id of out) assert.ok(allQids.includes(id));
});

test('pickSession excludes not-due cards', () => {
  const cards = makeCards([[1, NOW + DAY]]);
  const out = pickSession({
    cards, allQids: [1, 2, 3], now: NOW,
    dailyNewCap: 0, newToday: 0, sessionMax: 30,
    rand: () => 0,
  });
  assert.deepEqual(out, []);
});

test('pickSession respects sessionMax, dropping newest-due overflow', () => {
  // 5 due cards, sessionMax 3, no new
  const cards = makeCards([
    [1, NOW - 50],
    [2, NOW - 40],
    [3, NOW - 30],
    [4, NOW - 20],
    [5, NOW - 10],
  ]);
  const out = pickSession({
    cards, allQids: [1, 2, 3, 4, 5], now: NOW,
    dailyNewCap: 0, newToday: 0, sessionMax: 3,
    rand: () => 0,
  });
  assert.equal(out.length, 3);
  // oldest due (1, 2, 3) must be present; 4 and 5 dropped
  const set = new Set(out);
  assert.ok(set.has(1) && set.has(2) && set.has(3));
  assert.ok(!set.has(4) && !set.has(5));
});

test('pickSession respects dailyNewCap minus newToday', () => {
  const cards = {};
  const out = pickSession({
    cards, allQids: [1, 2, 3, 4, 5], now: NOW,
    dailyNewCap: 5, newToday: 3, sessionMax: 30,
    rand: () => 0,
  });
  assert.equal(out.length, 2, 'only 2 new slots remaining');
});

test('pickSession with newToday >= cap returns only due', () => {
  const cards = makeCards([[1, NOW - 1]]);
  const out = pickSession({
    cards, allQids: [1, 2, 3], now: NOW,
    dailyNewCap: 5, newToday: 5, sessionMax: 30,
    rand: () => 0,
  });
  assert.deepEqual(out, [1]);
});

test('pickSession returns empty when no due and no new available', () => {
  const cards = makeCards([[1, NOW + DAY]]);
  const out = pickSession({
    cards, allQids: [1], now: NOW,
    dailyNewCap: 5, newToday: 0, sessionMax: 30,
    rand: () => 0,
  });
  assert.deepEqual(out, []);
});
```

- [ ] **Step 2: Run tests, verify they fail**

Run: `node --test tests/srs.test.mjs`
Expected: FAIL with "pickSession is not exported".

- [ ] **Step 3: Append `pickSession` to `js/srs.js`**

Append to `js/srs.js`:

```js
/**
 * Build a session: due cards (oldest-due first) then up to N new cards,
 * capped at sessionMax, then shuffled.
 *
 * @param {object} args
 * @param {Object<string, object>} args.cards   keyed by qid
 * @param {number[]} args.allQids               every qid in the db
 * @param {number} args.now                     epoch ms
 * @param {number} args.dailyNewCap
 * @param {number} args.newToday
 * @param {number} args.sessionMax
 * @param {() => number} [args.rand]            injectable RNG (default Math.random)
 * @returns {number[]}                          ordered qids for the session
 */
export function pickSession({
  cards, allQids, now, dailyNewCap, newToday, sessionMax, rand = Math.random,
}) {
  // 1. due cards, sorted by dueAt ascending (oldest first)
  const due = [];
  for (const qidStr of Object.keys(cards)) {
    const c = cards[qidStr];
    if (c.dueAt <= now) due.push({ qid: Number(qidStr), dueAt: c.dueAt });
  }
  due.sort((a, b) => a.dueAt - b.dueAt);

  // 2. cap due at sessionMax (drop newest-due overflow)
  const dueCapped = due.slice(0, sessionMax).map((d) => d.qid);

  // 3. new slots
  const newSlotsBudget = Math.max(0, dailyNewCap - newToday);
  const remainingSessionSlots = Math.max(0, sessionMax - dueCapped.length);
  const newSlots = Math.min(newSlotsBudget, remainingSessionSlots);

  // 4. choose new candidates (no card record yet)
  const newCandidates = [];
  for (const qid of allQids) {
    if (!Object.prototype.hasOwnProperty.call(cards, String(qid))) {
      newCandidates.push(qid);
    }
  }
  const newPicked = shuffle(newCandidates, rand).slice(0, newSlots);

  // 5. concat and shuffle
  return shuffle([...dueCapped, ...newPicked], rand);
}

function shuffle(arr, rand) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
```

- [ ] **Step 4: Run tests, verify pass**

Run: `node --test tests/srs.test.mjs`
Expected: PASS (13 tests).

- [ ] **Step 5: Commit**

```bash
git add js/srs.js tests/srs.test.mjs
git commit -m "feat(srs): add pickSession composition with daily cap"
```

---

## Task 3: Stats aggregators — `computeKpis` & `boxDistribution` (TDD)

**Files:**
- Create: `js/stats.js`
- Create: `tests/stats.test.mjs`

- [ ] **Step 1: Write failing tests**

Create `tests/stats.test.mjs`:

```js
// tests/stats.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeKpis, boxDistribution } from '../js/stats.js';

const T = (date) => new Date(date + 'T12:00:00').getTime();

test('boxDistribution counts cards per box, indices 0..4 = boxes 1..5', () => {
  const cards = {
    1: { box: 1 }, 2: { box: 1 }, 3: { box: 3 }, 4: { box: 5 }, 5: { box: 5 }, 6: { box: 5 },
  };
  assert.deepEqual(boxDistribution(cards), [2, 0, 1, 0, 3]);
});

test('boxDistribution with no cards returns all zeros', () => {
  assert.deepEqual(boxDistribution({}), [0, 0, 0, 0, 0]);
});

test('computeKpis with empty inputs returns zeros/nulls', () => {
  const k = computeKpis({ cards: {}, history: [], daily: {}, totalQuestions: 100, today: '2026-04-29' });
  assert.equal(k.readiness, null);
  assert.equal(k.accuracy, null);
  assert.equal(k.streak, 0);
  assert.deepEqual(k.seenOf, { seen: 0, total: 100 });
});

test('computeKpis readiness = sum(box*count) / (5*seen)', () => {
  const cards = { 1: { box: 5 }, 2: { box: 5 }, 3: { box: 5 }, 4: { box: 5 } }; // all box 5
  const k = computeKpis({ cards, history: [], daily: {}, totalQuestions: 10, today: '2026-04-29' });
  assert.equal(k.readiness, 1.0);
});

test('computeKpis accuracy = correct / total (correct = result !== "wrong")', () => {
  const history = [
    { ts: T('2026-04-28'), qid: 1, result: 'good' },
    { ts: T('2026-04-28'), qid: 2, result: 'wrong' },
    { ts: T('2026-04-28'), qid: 3, result: 'hard' },
    { ts: T('2026-04-28'), qid: 4, result: 'easy' },
  ];
  const k = computeKpis({ cards: {}, history, daily: {}, totalQuestions: 10, today: '2026-04-29' });
  assert.equal(k.accuracy, 0.75);
});

test('computeKpis streak counts consecutive days ending today (today must have activity)', () => {
  const daily = {
    '2026-04-27': { newCount: 1, reviewCount: 0, correctCount: 1 },
    '2026-04-28': { newCount: 0, reviewCount: 5, correctCount: 4 },
    '2026-04-29': { newCount: 2, reviewCount: 3, correctCount: 5 },
  };
  const k = computeKpis({ cards: {}, history: [], daily, totalQuestions: 10, today: '2026-04-29' });
  assert.equal(k.streak, 3);
});

test('computeKpis streak = 0 when today has no activity', () => {
  const daily = { '2026-04-28': { newCount: 1, reviewCount: 0, correctCount: 1 } };
  const k = computeKpis({ cards: {}, history: [], daily, totalQuestions: 10, today: '2026-04-29' });
  assert.equal(k.streak, 0);
});

test('computeKpis streak breaks on a gap day', () => {
  const daily = {
    '2026-04-26': { newCount: 1, reviewCount: 0, correctCount: 1 },
    // 27 missing
    '2026-04-28': { newCount: 1, reviewCount: 0, correctCount: 1 },
    '2026-04-29': { newCount: 1, reviewCount: 0, correctCount: 1 },
  };
  const k = computeKpis({ cards: {}, history: [], daily, totalQuestions: 10, today: '2026-04-29' });
  assert.equal(k.streak, 2);
});

test('computeKpis seenOf = number of cards / totalQuestions', () => {
  const cards = { 1: { box: 1 }, 2: { box: 2 }, 3: { box: 3 } };
  const k = computeKpis({ cards, history: [], daily: {}, totalQuestions: 100, today: '2026-04-29' });
  assert.deepEqual(k.seenOf, { seen: 3, total: 100 });
});
```

- [ ] **Step 2: Run tests, verify they fail**

Run: `node --test tests/stats.test.mjs`
Expected: FAIL with "Cannot find module '../js/stats.js'".

- [ ] **Step 3: Implement `js/stats.js` (KPIs + box distribution)**

Create `js/stats.js`:

```js
// js/stats.js — pure aggregators. No DOM, no storage.

/**
 * @param {Object<string,{box:number}>} cards
 * @returns {[number,number,number,number,number]}
 */
export function boxDistribution(cards) {
  const out = [0, 0, 0, 0, 0];
  for (const k of Object.keys(cards)) {
    const b = cards[k].box;
    if (b >= 1 && b <= 5) out[b - 1] += 1;
  }
  return out;
}

/**
 * @param {object} args
 * @param {Object<string,{box:number}>} args.cards
 * @param {{ts:number,qid:number,result:string}[]} args.history
 * @param {Object<string,{newCount:number,reviewCount:number,correctCount:number}>} args.daily
 * @param {number} args.totalQuestions
 * @param {string} args.today  YYYY-MM-DD
 * @returns {{readiness:number|null,accuracy:number|null,streak:number,seenOf:{seen:number,total:number}}}
 */
export function computeKpis({ cards, history, daily, totalQuestions, today }) {
  const seen = Object.keys(cards).length;

  // readiness: sum(box * count) / (5 * seen)
  let readiness = null;
  if (seen > 0) {
    const dist = boxDistribution(cards);
    let weighted = 0;
    for (let i = 0; i < 5; i++) weighted += (i + 1) * dist[i];
    readiness = weighted / (5 * seen);
  }

  // accuracy: correct / total over all history
  let accuracy = null;
  if (history.length > 0) {
    let correct = 0;
    for (const h of history) if (h.result !== 'wrong') correct += 1;
    accuracy = correct / history.length;
  }

  // streak: walk back from `today` while daily[date] exists
  let streak = 0;
  let cursor = today;
  while (daily[cursor]) {
    streak += 1;
    cursor = prevDate(cursor);
  }

  return { readiness, accuracy, streak, seenOf: { seen, total: totalQuestions } };
}

/**
 * @param {string} ymd  YYYY-MM-DD
 * @returns {string}    previous calendar day in same format (UTC-safe)
 */
function prevDate(ymd) {
  const d = new Date(ymd + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
```

- [ ] **Step 4: Run tests, verify pass**

Run: `node --test tests/stats.test.mjs`
Expected: PASS (9 tests).

- [ ] **Step 5: Commit**

```bash
git add js/stats.js tests/stats.test.mjs
git commit -m "feat(stats): add computeKpis and boxDistribution"
```

---

## Task 4: Stats aggregators — `themeStats` & `heatmapBuckets` (TDD)

**Files:**
- Modify: `js/stats.js`
- Modify: `tests/stats.test.mjs`

- [ ] **Step 1: Append failing tests**

Append to `tests/stats.test.mjs`:

```js
import { themeStats, heatmapBuckets } from '../js/stats.js';

const mockDb = {
  themes: [
    { id: 1, number: '1', name: 'Alpha', questionIds: [10, 11, 12] },
    { id: 2, number: '2', name: 'Beta', questionIds: [20, 21] },
  ],
  questions: {
    10: { themeId: 1 }, 11: { themeId: 1 }, 12: { themeId: 1 },
    20: { themeId: 2 }, 21: { themeId: 2 },
  },
};

test('themeStats aggregates seen/correct/weak per theme', () => {
  const cards = {
    10: { box: 1 }, 11: { box: 5 }, // 2 of 3 in theme 1
    20: { box: 2 },                 // 1 of 2 in theme 2
  };
  const history = [
    { ts: 1, qid: 10, result: 'wrong' },
    { ts: 2, qid: 10, result: 'good' },
    { ts: 3, qid: 11, result: 'good' },
    { ts: 4, qid: 20, result: 'wrong' },
  ];
  const rows = themeStats({ cards, history, db: mockDb });
  const t1 = rows.find((r) => r.themeId === 1);
  const t2 = rows.find((r) => r.themeId === 2);
  assert.equal(t1.seen, 2);
  assert.equal(t1.totalInTheme, 3);
  assert.equal(t1.accuracy, 2 / 3); // 2 correct / 3 history
  assert.equal(t1.weakCount, 1); // box 1 only (box 5 is not weak)
  assert.equal(t2.seen, 1);
  assert.equal(t2.totalInTheme, 2);
  assert.equal(t2.accuracy, 0);
  assert.equal(t2.weakCount, 1); // box 2 is ≤ 2
});

test('themeStats accuracy null when zero answers', () => {
  const rows = themeStats({ cards: {}, history: [], db: mockDb });
  for (const r of rows) {
    assert.equal(r.accuracy, null);
    assert.equal(r.seen, 0);
    assert.equal(r.weakCount, 0);
  }
});

test('themeStats includes theme number and name for sorting/display', () => {
  const rows = themeStats({ cards: {}, history: [], db: mockDb });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].number, '1');
  assert.equal(rows[0].name, 'Alpha');
});

test('heatmapBuckets returns N days, oldest first, today last', () => {
  const daily = {
    '2026-04-28': { newCount: 5, reviewCount: 5, correctCount: 8 },   // bucket 2 (10)
    '2026-04-27': { newCount: 0, reviewCount: 50, correctCount: 40 },  // bucket 3 (50)
  };
  const out = heatmapBuckets({ daily, today: '2026-04-29', days: 3 });
  assert.equal(out.length, 3);
  assert.equal(out[0].date, '2026-04-27');
  assert.equal(out[2].date, '2026-04-29');
  assert.equal(out[0].bucket, 3);
  assert.equal(out[1].bucket, 2);
  assert.equal(out[2].bucket, 0);
});

test('heatmapBuckets bucket thresholds: 0/1-9/10-29/30-79/80+', () => {
  const cases = [
    [0, 0], [1, 1], [9, 1], [10, 2], [29, 2], [30, 3], [79, 3], [80, 4], [200, 4],
  ];
  for (const [total, expectedBucket] of cases) {
    const daily = { '2026-04-29': { newCount: total, reviewCount: 0, correctCount: 0 } };
    const out = heatmapBuckets({ daily, today: '2026-04-29', days: 1 });
    assert.equal(out[0].bucket, expectedBucket, `total=${total} should be bucket ${expectedBucket}`);
    assert.equal(out[0].total, total);
  }
});

test('heatmapBuckets exposes correct count and total', () => {
  const daily = { '2026-04-29': { newCount: 3, reviewCount: 7, correctCount: 8 } };
  const out = heatmapBuckets({ daily, today: '2026-04-29', days: 1 });
  assert.equal(out[0].total, 10);
  assert.equal(out[0].correct, 8);
});
```

- [ ] **Step 2: Run tests, verify they fail**

Run: `node --test tests/stats.test.mjs`
Expected: FAIL with "themeStats is not exported".

- [ ] **Step 3: Append to `js/stats.js`**

Append to `js/stats.js`:

```js
/**
 * @param {object} args
 * @param {Object<string,{box:number}>} args.cards
 * @param {{ts:number,qid:number,result:string}[]} args.history
 * @param {{themes:any[],questions:object}} args.db
 * @returns {Array<{themeId:number,number:string,name:string,seen:number,totalInTheme:number,accuracy:number|null,weakCount:number}>}
 */
export function themeStats({ cards, history, db }) {
  // Pre-index: which theme does each qid belong to?
  const qidToTheme = new Map();
  for (const t of db.themes) {
    for (const qid of t.questionIds) qidToTheme.set(qid, t.id);
  }

  const rows = [];
  for (const t of db.themes) {
    let seen = 0;
    let weakCount = 0;
    for (const qid of t.questionIds) {
      const c = cards[qid];
      if (c) {
        seen += 1;
        if (c.box <= 2) weakCount += 1;
      }
    }

    let answers = 0;
    let correct = 0;
    for (const h of history) {
      if (qidToTheme.get(h.qid) === t.id) {
        answers += 1;
        if (h.result !== 'wrong') correct += 1;
      }
    }
    const accuracy = answers === 0 ? null : correct / answers;

    rows.push({
      themeId: t.id,
      number: t.number,
      name: t.name,
      seen,
      totalInTheme: t.questionIds.length,
      accuracy,
      weakCount,
    });
  }
  return rows;
}

/**
 * @param {object} args
 * @param {Object<string,{newCount:number,reviewCount:number,correctCount:number}>} args.daily
 * @param {string} args.today  YYYY-MM-DD
 * @param {number} args.days   how many days back (inclusive of today)
 * @returns {Array<{date:string,total:number,correct:number,bucket:0|1|2|3|4}>}
 */
export function heatmapBuckets({ daily, today, days }) {
  const out = [];
  let cursor = today;
  for (let i = 0; i < days; i++) {
    const d = daily[cursor] || { newCount: 0, reviewCount: 0, correctCount: 0 };
    const total = d.newCount + d.reviewCount;
    out.push({ date: cursor, total, correct: d.correctCount, bucket: bucketOf(total) });
    cursor = prevDateExported(cursor);
  }
  return out.reverse(); // oldest first
}

function bucketOf(total) {
  if (total === 0) return 0;
  if (total < 10) return 1;
  if (total < 30) return 2;
  if (total < 80) return 3;
  return 4;
}

// reuse prevDate without exporting it twice
function prevDateExported(ymd) {
  const d = new Date(ymd + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
```

- [ ] **Step 4: Run tests, verify pass**

Run: `node --test tests/stats.test.mjs`
Expected: PASS (15 tests total in this file).

- [ ] **Step 5: Commit**

```bash
git add js/stats.js tests/stats.test.mjs
git commit -m "feat(stats): add themeStats and heatmapBuckets"
```

---

## Task 5: Home-screen aggregator — `getHomeData` (TDD)

**Files:**
- Modify: `js/stats.js`
- Modify: `tests/stats.test.mjs`

- [ ] **Step 1: Append failing tests**

Append to `tests/stats.test.mjs`:

```js
import { getHomeData } from '../js/stats.js';

test('getHomeData reports dueCount, newCount (capped), readiness', () => {
  const cards = {
    10: { box: 1, dueAt: 1 },           // due
    11: { box: 5, dueAt: 9999999999999 }, // not due
  };
  const allQids = [10, 11, 12, 13, 14, 15]; // 4 new available
  const daily = { '2026-04-29': { newCount: 1, reviewCount: 0, correctCount: 1 } };
  const out = getHomeData({
    cards, allQids, totalQuestions: 6, daily, today: '2026-04-29',
    now: 100, dailyNewCap: 3,
  });
  assert.equal(out.dueCount, 1);
  assert.equal(out.newCount, 2); // cap=3 minus newToday=1
  // readiness with 2 cards (box 1, box 5) = (1+5)/10 = 0.6
  assert.equal(out.readiness, 0.6);
});

test('getHomeData newCount clamped to available new', () => {
  const out = getHomeData({
    cards: {}, allQids: [1, 2], totalQuestions: 2,
    daily: {}, today: '2026-04-29', now: 0, dailyNewCap: 100,
  });
  assert.equal(out.newCount, 2);
});

test('getHomeData readiness null when no cards', () => {
  const out = getHomeData({
    cards: {}, allQids: [1], totalQuestions: 1,
    daily: {}, today: '2026-04-29', now: 0, dailyNewCap: 5,
  });
  assert.equal(out.readiness, null);
});
```

- [ ] **Step 2: Run tests, verify they fail**

Run: `node --test tests/stats.test.mjs`
Expected: FAIL on `getHomeData` import.

- [ ] **Step 3: Append `getHomeData` to `js/stats.js`**

Append:

```js
/**
 * Compute hero-card data for the home screen.
 *
 * @param {object} args
 * @param {Object<string,{box:number,dueAt:number}>} args.cards
 * @param {number[]} args.allQids
 * @param {number} args.totalQuestions
 * @param {Object<string,{newCount:number,reviewCount:number,correctCount:number}>} args.daily
 * @param {string} args.today
 * @param {number} args.now
 * @param {number} args.dailyNewCap
 * @returns {{dueCount:number,newCount:number,readiness:number|null}}
 */
export function getHomeData({
  cards, allQids, totalQuestions, daily, today, now, dailyNewCap,
}) {
  let dueCount = 0;
  for (const k of Object.keys(cards)) {
    if (cards[k].dueAt <= now) dueCount += 1;
  }

  const newAvailable = allQids.reduce(
    (n, qid) => (Object.prototype.hasOwnProperty.call(cards, String(qid)) ? n : n + 1),
    0,
  );
  const newToday = (daily[today]?.newCount) || 0;
  const newSlots = Math.max(0, dailyNewCap - newToday);
  const newCount = Math.min(newSlots, newAvailable);

  const k = computeKpis({ cards, history: [], daily, totalQuestions, today });
  return { dueCount, newCount, readiness: k.readiness };
}
```

- [ ] **Step 4: Run tests, verify pass**

Run: `node --test tests/stats.test.mjs`
Expected: PASS (18 tests in stats file).

- [ ] **Step 5: Commit**

```bash
git add js/stats.js tests/stats.test.mjs
git commit -m "feat(stats): add getHomeData hero aggregator"
```

---

## Task 6: Storage layer — cards, history, exams, daily, settings, migration

**Files:**
- Modify: `js/storage.js`

- [ ] **Step 1: Replace `js/storage.js` with extended version**

Overwrite `js/storage.js`:

```js
// js/storage.js — only place that touches localStorage.

const KEY_MISTAKES = 'pdr.mistakes';
const KEY_SETTINGS = 'pdr.settings';
const KEY_CARDS    = 'pdr.cards';
const KEY_HISTORY  = 'pdr.history';
const KEY_EXAMS    = 'pdr.exams';
const KEY_DAILY    = 'pdr.daily';

const HISTORY_CAP = 5000;
const EXAMS_CAP = 50;
const DAILY_RETAIN_DAYS = 30;

const DEFAULT_SETTINGS = {
  examTimerSec: 1200,
  timerEnabled: true,
  selectedThemeIds: null,
  dailyNewCap: 20,
  sessionMax: 30,
  migration: { v2: false },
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
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    // Quota exceeded — try pruning history once and retry
    if (key === KEY_HISTORY && Array.isArray(value) && value.length > 1000) {
      const pruned = value.slice(-1000);
      try { localStorage.setItem(key, JSON.stringify(pruned)); return; }
      catch { /* fall through */ }
    }
    console.warn('storage write failed', key, e);
  }
}

// ---------- mistakes (legacy, untouched) ----------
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

// ---------- settings ----------
export function getSettings() {
  const stored = readJson(KEY_SETTINGS, {});
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    migration: { ...DEFAULT_SETTINGS.migration, ...(stored.migration || {}) },
  };
}
export function saveSettings(patch) {
  writeJson(KEY_SETTINGS, { ...getSettings(), ...patch });
}

// ---------- cards ----------
export function getCards() {
  const obj = readJson(KEY_CARDS, {});
  return obj && typeof obj === 'object' ? obj : {};
}
export function saveCard(qid, card) {
  const all = getCards();
  all[String(qid)] = card;
  writeJson(KEY_CARDS, all);
}

// ---------- history ----------
export function getHistory() {
  const arr = readJson(KEY_HISTORY, []);
  return Array.isArray(arr) ? arr : [];
}
export function appendHistory(entry) {
  const arr = getHistory();
  arr.push(entry);
  if (arr.length > HISTORY_CAP) arr.splice(0, arr.length - HISTORY_CAP);
  writeJson(KEY_HISTORY, arr);
}

// ---------- exams ----------
export function getExams() {
  const arr = readJson(KEY_EXAMS, []);
  return Array.isArray(arr) ? arr : [];
}
export function appendExam(entry) {
  const arr = getExams();
  arr.push(entry);
  if (arr.length > EXAMS_CAP) arr.splice(0, arr.length - EXAMS_CAP);
  writeJson(KEY_EXAMS, arr);
}

// ---------- daily ----------
export function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDaily() {
  const obj = readJson(KEY_DAILY, {});
  return obj && typeof obj === 'object' ? obj : {};
}

export function incrementDaily(date, patch) {
  const all = getDaily();
  const cur = all[date] || { newCount: 0, reviewCount: 0, correctCount: 0 };
  all[date] = {
    newCount: cur.newCount + (patch.newCount || 0),
    reviewCount: cur.reviewCount + (patch.reviewCount || 0),
    correctCount: cur.correctCount + (patch.correctCount || 0),
  };
  pruneDaily(all);
  writeJson(KEY_DAILY, all);
}

function pruneDaily(all) {
  const keys = Object.keys(all).sort();
  while (keys.length > DAILY_RETAIN_DAYS) {
    const drop = keys.shift();
    delete all[drop];
  }
}

// ---------- migration v2: seed cards from mistakes ----------
export function runMigrationV2(now = Date.now()) {
  const s = getSettings();
  if (s.migration.v2) return false;
  const mistakes = getMistakes();
  const cards = getCards();
  for (const qid of mistakes) {
    if (!cards[String(qid)]) {
      cards[String(qid)] = {
        box: 1,
        dueAt: now,
        lastSeen: 0,
        reps: 0,
        wrongCount: 1,
      };
    }
  }
  writeJson(KEY_CARDS, cards);
  saveSettings({ migration: { ...s.migration, v2: true } });
  return true;
}
```

- [ ] **Step 2: Sanity-check existing quiz tests still pass**

Run: `node --test tests/`
Expected: PASS (existing 7 quiz tests + 13 srs + 18 stats = 38 tests).

- [ ] **Step 3: Commit**

```bash
git add js/storage.js
git commit -m "feat(storage): add cards, history, exams, daily + v2 migration"
```

---

## Task 7: HTML — hero card, stats screen, grading row

**Files:**
- Modify: `index.html`

- [ ] **Step 1: Update home section, add stats section, add grading row**

Replace `<section id="screen-home">` block (lines 23–30) with:

```html
    <section id="screen-home" class="hidden">
      <div id="home-hero" class="hero-card" data-action="review">
        <div class="hero-label">На сьогодні</div>
        <div class="hero-main" id="hero-main">—</div>
        <div class="hero-sub" id="hero-sub"></div>
      </div>
      <div class="grid-2">
        <button data-action="random20">Випадкові 20</button>
        <button data-action="exam">Іспит</button>
        <button data-action="pick-themes">Обрати теми</button>
        <button data-action="mistakes" id="btn-mistakes">Помилки</button>
      </div>
      <div class="grid-2">
        <button data-action="stats">Статистика</button>
        <button data-action="browse">Переглянути теми</button>
      </div>
      <button data-action="settings">Налаштування</button>
    </section>
```

Replace `<section id="screen-quiz">` block (lines 42–48) with:

```html
    <section id="screen-quiz" class="hidden">
      <div id="quiz-progress"></div>
      <div id="quiz-question"></div>
      <div id="quiz-answers"></div>
      <div id="quiz-feedback" class="hidden"></div>
      <div id="quiz-grading" class="hidden">
        <div class="grading-label">Як було?</div>
        <div class="row">
          <button data-grade="hard">Складно</button>
          <button data-grade="good" class="primary">Добре</button>
          <button data-grade="easy">Легко</button>
        </div>
      </div>
      <button id="quiz-next" class="hidden primary">Далі</button>
    </section>
```

Add new section before `<section id="screen-settings">`:

```html
    <section id="screen-stats" class="hidden">
      <h2>Статистика</h2>
      <div id="stats-kpis" class="kpi-row"></div>
      <h4 class="stats-h">Розподіл по boxes</h4>
      <div id="stats-boxbar" class="box-bar"></div>
      <div class="box-legend"><span>1 (10хв)</span><span>2 (1д)</span><span>3 (2д)</span><span>4 (4д)</span><span>5 (7д)</span></div>
      <h4 class="stats-h">Активність (14 днів)</h4>
      <div id="stats-heatmap" class="heatmap"></div>
      <div class="hm-legend">
        <span>менше</span>
        <div class="hm-day hm-0"></div>
        <div class="hm-day hm-1"></div>
        <div class="hm-day hm-2"></div>
        <div class="hm-day hm-3"></div>
        <div class="hm-day hm-4"></div>
        <span>більше</span>
      </div>
      <h4 class="stats-h">Слабкі теми</h4>
      <div id="stats-themes"></div>
      <h4 class="stats-h">Останні іспити</h4>
      <div id="stats-exams"></div>
      <button data-action="home">Назад</button>
    </section>
```

- [ ] **Step 2: Smoke test in browser**

Run a static server (e.g. `python -m http.server 8000`) and load
`http://localhost:8000`. Existing screens should still render. New
`screen-stats` and hero card markup should be present in DOM (Stats
screen is empty — that's fine; we'll wire it next).

- [ ] **Step 3: Commit**

```bash
git add index.html
git commit -m "feat(ui): add hero card, stats screen, grading row markup"
```

---

## Task 8: CSS — hero, KPIs, box bar, heatmap, themes table, grading

**Files:**
- Modify: `styles.css`

- [ ] **Step 1: Append new styles**

Append to `styles.css`:

```css
/* ---- hero card ---- */
.hero-card {
  display: block;
  width: 100%;
  margin: 8px 0 16px;
  padding: 18px 20px;
  border-radius: 10px;
  background: linear-gradient(135deg, var(--primary), #0d47a1);
  color: white;
  cursor: pointer;
  text-align: left;
  border: none;
}
.hero-card[aria-disabled="true"] { opacity: 0.6; cursor: default; }
.hero-label {
  font-size: 0.75rem;
  text-transform: uppercase;
  letter-spacing: 1px;
  opacity: 0.8;
}
.hero-main { font-size: 1.7rem; font-weight: 600; margin: 4px 0; }
.hero-sub { font-size: 0.85rem; opacity: 0.9; }

/* ---- 2-col button grid ---- */
.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 8px 0; }
.grid-2 button { margin: 0; }

/* ---- grading row ---- */
#quiz-grading { margin-top: 16px; }
.grading-label {
  font-size: 0.85rem;
  color: var(--muted);
  margin-bottom: 6px;
}

/* ---- stats screen ---- */
.stats-h {
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 1px;
  color: var(--muted);
  margin: 24px 0 10px;
  font-weight: 600;
}

.kpi-row {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
}
@media (max-width: 600px) { .kpi-row { grid-template-columns: repeat(2, 1fr); } }
.kpi {
  background: white;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px;
}
.kpi .lbl { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.5px; color: var(--muted); }
.kpi .val { font-size: 1.4rem; font-weight: 600; margin-top: 4px; }
.kpi .sub { font-size: 0.75rem; color: var(--muted); margin-top: 2px; }

/* box bar */
.box-bar { display: flex; height: 32px; border-radius: 6px; overflow: hidden; }
.box-seg { display: flex; align-items: center; justify-content: center; font-size: 0.8rem; font-weight: 600; color: white; }
.box-seg.b1 { background: #dc2626; }
.box-seg.b2 { background: #ea580c; }
.box-seg.b3 { background: #ca8a04; }
.box-seg.b4 { background: #65a30d; }
.box-seg.b5 { background: #16a34a; }
.box-legend { display: flex; justify-content: space-between; font-size: 0.7rem; color: var(--muted); margin-top: 4px; }

/* heatmap */
.heatmap { display: flex; gap: 4px; align-items: center; }
.hm-day { width: 24px; height: 24px; border-radius: 4px; flex-shrink: 0; }
.hm-day.hm-0 { background: #ebedf0; }
.hm-day.hm-1 { background: #9be9a8; }
.hm-day.hm-2 { background: #40c463; }
.hm-day.hm-3 { background: #30a14e; }
.hm-day.hm-4 { background: #216e39; }
.hm-day.hm-today { outline: 2px solid var(--primary); outline-offset: 1px; }
.hm-legend { display: flex; align-items: center; gap: 6px; margin-top: 8px; font-size: 0.7rem; color: var(--muted); }
.hm-legend .hm-day { width: 14px; height: 14px; }

/* themes table */
table.themes { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
table.themes th { text-align: left; padding: 6px 8px; font-size: 0.7rem; text-transform: uppercase; color: var(--muted); border-bottom: 1px solid var(--border); font-weight: 500; }
table.themes td { padding: 8px; border-bottom: 1px solid var(--border); }
table.themes tr { cursor: pointer; }
table.themes tr:hover td { background: #f5f5f5; }
.acc-good { color: var(--correct); }
.acc-bad  { color: var(--wrong); }
.weak-pill { background: var(--wrong-bg); color: var(--wrong); padding: 2px 8px; border-radius: 10px; font-size: 0.75rem; }

/* exams list */
.exam-row {
  display: flex;
  justify-content: space-between;
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
  font-size: 0.9rem;
}
.exam-row .pass { color: var(--correct); }
.exam-row .fail { color: var(--wrong); }

/* per-question history footer */
.q-history-foot {
  margin-top: 8px;
  font-size: 0.8rem;
  color: var(--muted);
}
.q-history-list {
  margin-top: 6px;
  font-size: 0.8rem;
  font-family: monospace;
}
.q-history-list .ok { color: var(--correct); }
.q-history-list .ko { color: var(--wrong); }
```

- [ ] **Step 2: Smoke test in browser**

Reload the page. Home screen now shows hero card placeholder + 2-col grids. Stats screen (empty inside) loads via `screen-stats`. No layout breaks on mobile width.

- [ ] **Step 3: Commit**

```bash
git add styles.css
git commit -m "feat(style): add hero, KPIs, box bar, heatmap, table, grading"
```

---

## Task 9: Render layer — `renderHero`, grading row, history footer

**Files:**
- Modify: `js/render.js`

- [ ] **Step 1: Add `renderHero` and update `renderHome`**

In `js/render.js`, replace the existing `renderHome` (lines 30–33):

```js
export function renderHome({ hasMistakes, hero }) {
  document.getElementById('btn-mistakes').disabled = !hasMistakes;
  renderHero(hero);
  showScreen('home');
}

function renderHero(hero) {
  const card = document.getElementById('home-hero');
  const main = document.getElementById('hero-main');
  const sub  = document.getElementById('hero-sub');
  if (!hero || (hero.dueCount === 0 && hero.newCount === 0)) {
    card.setAttribute('aria-disabled', 'true');
    main.textContent = 'Все вивчено на сьогодні';
    sub.textContent = '';
    return;
  }
  card.removeAttribute('aria-disabled');
  if (hero.dueCount > 0) {
    main.textContent = `${hero.dueCount} повторити`;
  } else {
    main.textContent = `${hero.newCount} нових`;
  }
  const parts = [];
  if (hero.dueCount > 0 && hero.newCount > 0) parts.push(`+ ${hero.newCount} нових`);
  if (hero.readiness != null) parts.push(`готовність ${Math.round(hero.readiness * 100)}%`);
  sub.textContent = parts.join(' · ');
}
```

- [ ] **Step 2: Update `renderQuestion` and `showFeedback` to support grading**

Modify `renderQuestion` to hide grading row on every render. Find the
existing block (lines 82–85) that hides feedback / quiz-next; just
below `document.getElementById('quiz-next').classList.add('hidden');`
add:

```js
  document.getElementById('quiz-grading').classList.add('hidden');
```

Modify `showFeedback` to accept an `onGrade` callback and reveal the
grading row when the answer is correct. Replace the existing
`showFeedback` (lines 90–105) with:

```js
export function showFeedback(qid, chosenId, opts = {}) {
  const q = getQuestion(qid);
  const correct = q.answers.find((a) => a.correct);
  const wasCorrect = chosenId === correct.id;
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
  if (wasCorrect && opts.onGrade) {
    const grading = document.getElementById('quiz-grading');
    grading.classList.remove('hidden');
    grading.querySelectorAll('button[data-grade]').forEach((btn) => {
      btn.onclick = () => {
        grading.classList.add('hidden');
        opts.onGrade(btn.dataset.grade);
      };
    });
  } else {
    document.getElementById('quiz-next').classList.remove('hidden');
  }
}
```

- [ ] **Step 3: Add `renderBrowse` per-question history footer**

Replace the existing `renderBrowse` (lines 124–141) with:

```js
export function renderBrowse({ cards, history } = { cards: {}, history: [] }) {
  const box = document.getElementById('browse-content');
  box.innerHTML = '';
  // index history by qid for quick lookup
  const byQid = new Map();
  for (const h of history) {
    if (!byQid.has(h.qid)) byQid.set(h.qid, []);
    byQid.get(h.qid).push(h);
  }
  for (const t of getDb().themes) {
    const det = el('details');
    det.append(el('summary', {}, `${t.number}. ${t.name} (${t.questionIds.length})`));
    for (const qid of t.questionIds) {
      const q = getQuestion(qid);
      const card = el('div', { className: 'wrong-card' });
      card.append(el('div', {}, q.text));
      const correct = q.answers.find((a) => a.correct);
      card.append(el('div', { style: 'color:var(--correct);margin-top:6px;' }, `✓ ${correct.text}`));
      card.append(historyFoot(qid, cards[qid], byQid.get(qid)));
      det.append(card);
    }
    box.append(det);
  }
  showScreen('browse');
}

function historyFoot(qid, card, hist) {
  const wrap = el('div', { className: 'q-history-foot' });
  if (!card) {
    wrap.textContent = 'Ще не показували';
    return wrap;
  }
  const last = card.lastSeen ? humanAgo(card.lastSeen) : '—';
  wrap.textContent = `Box: ${card.box} · Бачено ${card.reps}× · Останнє: ${last} · Помилок: ${card.wrongCount}`;
  if (hist && hist.length) {
    const detail = el('details');
    detail.append(el('summary', {}, 'Історія'));
    const list = el('div', { className: 'q-history-list' });
    for (const h of hist.slice(-10).reverse()) {
      const dt = new Date(h.ts).toISOString().slice(0, 16).replace('T', ' ');
      const ok = h.result !== 'wrong';
      list.append(el('div', { className: ok ? 'ok' : 'ko' }, `${dt}  ${ok ? '✓' : '✗'} ${h.result}`));
    }
    detail.append(list);
    wrap.append(detail);
  }
  return wrap;
}

function humanAgo(ts) {
  const sec = Math.floor((Date.now() - ts) / 1000);
  if (sec < 60) return 'щойно';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} хв тому`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} год тому`;
  const d = Math.floor(hr / 24);
  return `${d} дн тому`;
}
```

- [ ] **Step 4: Add `renderStats`**

Append to `js/render.js`:

```js
export function renderStats({ kpis, boxes, heatmap, themes, exams, today }) {
  // KPIs
  const kpiBox = document.getElementById('stats-kpis');
  kpiBox.innerHTML = '';
  kpiBox.append(
    kpiCard('Готовність', kpis.readiness == null ? '—' : `${Math.round(kpis.readiness * 100)}%`, 'box-weighted'),
    kpiCard('Точність', kpis.accuracy == null ? '—' : `${Math.round(kpis.accuracy * 100)}%`, ''),
    kpiCard('Серія', String(kpis.streak), 'днів поспіль'),
    kpiCard('Бачено', `${kpis.seenOf.seen}`, `з ${kpis.seenOf.total}`),
  );

  // Box bar
  const bar = document.getElementById('stats-boxbar');
  bar.innerHTML = '';
  const total = boxes.reduce((a, b) => a + b, 0) || 1;
  for (let i = 0; i < 5; i++) {
    if (boxes[i] === 0) continue;
    const seg = el('div', { className: `box-seg b${i + 1}` }, String(boxes[i]));
    seg.style.width = `${(boxes[i] / total) * 100}%`;
    bar.append(seg);
  }
  if (boxes.every((b) => b === 0)) {
    bar.append(el('div', { style: 'padding:8px;color:var(--muted);font-size:0.85rem;' }, 'Поки порожньо'));
  }

  // Heatmap
  const hm = document.getElementById('stats-heatmap');
  hm.innerHTML = '';
  for (const day of heatmap) {
    const sq = el('div', { className: `hm-day hm-${day.bucket}` });
    if (day.date === today) sq.classList.add('hm-today');
    sq.title = `${day.date} · ${day.total} відповідей · ${day.correct} правильних`;
    hm.append(sq);
  }

  // Themes table
  const themesBox = document.getElementById('stats-themes');
  themesBox.innerHTML = '';
  const tbl = el('table', { className: 'themes' });
  const head = el('tr', {});
  for (const h of ['Тема', 'Бачено', 'Точність', 'Слабкі']) head.append(el('th', {}, h));
  tbl.append(head);
  // sort: weakCount desc, then accuracy asc (worst first)
  const sorted = themes.slice().sort((a, b) => {
    if (b.weakCount !== a.weakCount) return b.weakCount - a.weakCount;
    const aAcc = a.accuracy ?? 1;
    const bAcc = b.accuracy ?? 1;
    return aAcc - bAcc;
  });
  for (const t of sorted) {
    const tr = el('tr', {});
    tr.append(el('td', {}, `${t.number}. ${t.name}`));
    tr.append(el('td', {}, `${t.seen} / ${t.totalInTheme}`));
    const accCell = el('td', {}, t.accuracy == null ? '—' : `${Math.round(t.accuracy * 100)}%`);
    if (t.accuracy != null) accCell.classList.add(t.accuracy >= 0.8 ? 'acc-good' : 'acc-bad');
    tr.append(accCell);
    const weakCell = el('td', {});
    if (t.weakCount > 0) weakCell.append(el('span', { className: 'weak-pill' }, String(t.weakCount)));
    tr.append(weakCell);
    tbl.append(tr);
  }
  themesBox.append(tbl);

  // Exams
  const examsBox = document.getElementById('stats-exams');
  examsBox.innerHTML = '';
  if (exams.length === 0) {
    examsBox.append(el('div', { style: 'color:var(--muted);font-size:0.9rem;padding:8px 0;' }, 'Іспитів ще не було'));
  } else {
    for (const ex of exams.slice(-10).reverse()) {
      const row = el('div', { className: 'exam-row' });
      const date = new Date(ex.ts).toISOString().slice(0, 10);
      const dur = `${Math.floor(ex.durationSec / 60)}:${String(ex.durationSec % 60).padStart(2, '0')}`;
      row.append(el('span', {}, date));
      row.append(el('span', {}, `${ex.score} / ${ex.total} · ${dur}`));
      row.append(el('span', { className: ex.passed ? 'pass' : 'fail' }, ex.passed ? '✓ Склав' : '✗ Не склав'));
      examsBox.append(row);
    }
  }

  showScreen('stats');
}

function kpiCard(label, value, sub) {
  const k = el('div', { className: 'kpi' });
  k.append(el('div', { className: 'lbl' }, label));
  k.append(el('div', { className: 'val' }, value));
  if (sub) k.append(el('div', { className: 'sub' }, sub));
  return k;
}
```

Also update the `SCREENS` array at the top to include `'stats'`:

```js
const SCREENS = ['loading', 'error', 'home', 'themes', 'quiz', 'results', 'browse', 'settings', 'stats'];
```

- [ ] **Step 5: Manual smoke**

Reload page. With no SRS data the home hero shows "Все вивчено
на сьогодні" (since cards is empty). No JS errors in console.

- [ ] **Step 6: Commit**

```bash
git add js/render.js
git commit -m "feat(render): add hero, stats screen, grading row, history footer"
```

---

## Task 10: app.js — wire review, stats, grading, exam recording

**Files:**
- Modify: `app.js`

- [ ] **Step 1: Replace `app.js` with extended version**

Overwrite `app.js`:

```js
// app.js — entry point. Wires screens and user actions.

import { loadDb, getDb } from './js/db.js';
import { newQuiz, pickRandom, score, retryWrong } from './js/quiz.js';
import { gradeCard, pickSession } from './js/srs.js';
import {
  computeKpis, boxDistribution, themeStats, heatmapBuckets, getHomeData,
} from './js/stats.js';
import {
  getMistakes, addMistakes, removeMistakes, clearMistakes,
  getSettings, saveSettings,
  getCards, saveCard, getHistory, appendHistory,
  getExams, appendExam, getDaily, incrementDaily, todayKey,
  runMigrationV2,
} from './js/storage.js';
import * as ui from './js/render.js';

const HEATMAP_DAYS = 14;
const EXAM_PASS_THRESHOLD = 18;

let state = {
  quiz: null,
  idx: 0,
  timerId: null,
  pendingGradeQid: null, // qid waiting for hard/good/easy click
};

function allQids() {
  const out = [];
  for (const t of getDb().themes) out.push(...t.questionIds);
  return out;
}

function go(screen) {
  switch (screen) {
    case 'home': {
      const s = getSettings();
      const hero = getHomeData({
        cards: getCards(),
        allQids: allQids(),
        totalQuestions: allQids().length,
        daily: getDaily(),
        today: todayKey(),
        now: Date.now(),
        dailyNewCap: s.dailyNewCap,
      });
      ui.renderHome({ hasMistakes: getMistakes().length > 0, hero });
      break;
    }
    case 'themes':
      ui.renderThemePicker(getSettings().selectedThemeIds);
      break;
    case 'browse':
      ui.renderBrowse({ cards: getCards(), history: getHistory() });
      break;
    case 'settings':
      ui.renderSettings(getSettings());
      break;
    case 'stats': {
      const cards = getCards();
      const history = getHistory();
      const daily = getDaily();
      const today = todayKey();
      const total = allQids().length;
      ui.renderStats({
        kpis: computeKpis({ cards, history, daily, totalQuestions: total, today }),
        boxes: boxDistribution(cards),
        heatmap: heatmapBuckets({ daily, today, days: HEATMAP_DAYS }),
        themes: themeStats({ cards, history, db: getDb() }),
        exams: getExams(),
        today,
      });
      break;
    }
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

function onAnswer(qid, answerId) {
  state.quiz.userAnswers[qid] = answerId;
  if (state.quiz.mode === 'training' || state.quiz.mode === 'review') {
    const q = getDb().questions[qid];
    const correctAns = q.answers.find((a) => a.correct);
    const wasCorrect = answerId === correctAns.id;

    if (state.quiz.mode === 'review') {
      // Auto-grade wrongs immediately; correct waits for hard/good/easy
      if (!wasCorrect) {
        recordReview(qid, 'wrong');
        ui.showFeedback(qid, answerId);
        document.getElementById('quiz-next').onclick = advance;
      } else {
        state.pendingGradeQid = qid;
        ui.showFeedback(qid, answerId, {
          onGrade: (grade) => {
            recordReview(qid, grade);
            state.pendingGradeQid = null;
            advance();
          },
        });
      }
    } else {
      // training mode (no SRS effects)
      ui.showFeedback(qid, answerId);
      document.getElementById('quiz-next').onclick = advance;
    }
  } else {
    // exam mode: silent advance
    advance();
  }
}

function recordReview(qid, result) {
  const cards = getCards();
  const isNew = !cards[String(qid)];
  const cur = cards[String(qid)] || {
    box: 1, dueAt: 0, lastSeen: 0, reps: 0, wrongCount: 0,
  };
  const next = gradeCard(cur, result, Date.now());
  saveCard(qid, next);
  appendHistory({ ts: Date.now(), qid, result });
  incrementDaily(todayKey(), {
    newCount: isNew ? 1 : 0,
    reviewCount: isNew ? 0 : 1,
    correctCount: result === 'wrong' ? 0 : 1,
  });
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
  // Legacy mistakes list (preserves existing "Помилки" button)
  if (r.wrongIds.length) addMistakes(r.wrongIds);
  const correctIds = state.quiz.questionIds.filter((id) => !r.wrongIds.includes(id));
  if (correctIds.length) removeMistakes(correctIds);
  // Record exam result
  if (state.quiz.mode === 'exam') {
    const durationSec = Math.floor((Date.now() - state.quiz.startedAt) / 1000);
    appendExam({
      ts: Date.now(),
      score: r.correct,
      total: r.total,
      durationSec,
      passed: r.correct >= EXAM_PASS_THRESHOLD,
    });
  }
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

function startReview() {
  const s = getSettings();
  const cards = getCards();
  const today = todayKey();
  const newToday = (getDaily()[today]?.newCount) || 0;
  const qids = pickSession({
    cards, allQids: allQids(), now: Date.now(),
    dailyNewCap: s.dailyNewCap, newToday, sessionMax: s.sessionMax,
  });
  if (qids.length === 0) return;
  state.quiz = { questionIds: qids, userAnswers: {}, mode: 'review', startedAt: Date.now() };
  state.idx = 0;
  showCurrent();
}

function handleAction(action) {
  switch (action) {
    case 'review':
      startReview();
      break;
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
    case 'stats':
      go('stats');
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
    if (t && !t.hasAttribute('aria-disabled')) handleAction(t.dataset.action);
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
    runMigrationV2();
    go('home');
  } catch (e) {
    ui.showError(e.message);
  }
}

init();
```

- [ ] **Step 2: Manual smoke test (no SRS data)**

In a fresh browser profile (or after clearing localStorage), serve the
project and load the page.
- Home hero card shows "Все вивчено на сьогодні" (no due, no
  pre-existing mistakes → no migration seed).
- Click "Випадкові 20" → quiz works as before.
- Finish a wrong answer → `pdr.mistakes` populated (DevTools).
- Reload → migration v2 runs, hero now shows "N повторити" with the
  previously-wrong questions.
- Click hero → review session starts.
- Wrong answer → red feedback, "Далі" button.
- Correct answer → green feedback, grading row (Складно/Добре/Легко)
  appears. Click "Добре" → next question.
- Finish session → results screen.
- Reload home → due count decreased; readiness updated.

- [ ] **Step 3: Smoke test stats screen**

Click "Статистика" from home.
- KPI cards populated.
- Box bar shows distribution.
- Heatmap shows today's square highlighted.
- Themes table sorted weakest first.
- Recent exams list (or "Іспитів ще не було").

- [ ] **Step 4: Smoke test exam recording**

Click "Іспит", finish a 20-question exam. Open Stats screen → exam
appears in "Останні іспити" with correct score and pass/fail.

- [ ] **Step 5: Smoke test browse history footer**

Click "Переглянути теми" → expand any theme → cards show "Box: N · ..."
footer for seen questions, "Ще не показували" for the rest. Expand
"Історія" on a seen question → last 10 entries shown.

- [ ] **Step 6: Run all tests**

Run: `node --test tests/`
Expected: PASS, no regressions.

- [ ] **Step 7: Commit**

```bash
git add app.js
git commit -m "feat(app): wire SRS review, stats screen, grading, exam record"
```

---

## Task 11: Final verification

- [ ] **Step 1: Run full test suite**

Run: `node --test tests/`
Expected: PASS — quiz tests + 13 srs tests + 18 stats tests = 38 passing.

- [ ] **Step 2: End-to-end manual checklist**

In a clean browser profile, serve the project (`python -m http.server 8000`):

1. ✅ Fresh load: hero says "Все вивчено на сьогодні", no errors in console.
2. ✅ Do a Random-20 with wrong answers; reload → hero now shows due count from migration.
3. ✅ Run a review session; verify wrong → reset to box 1, correct + "Добре" → box 2 (check `pdr.cards` in DevTools).
4. ✅ Stats screen renders all sections without empty-state crashes.
5. ✅ Heatmap today square has outline; tooltip shows correct counts.
6. ✅ Themes table sorted weakest-first.
7. ✅ Run an exam → Stats shows it in "Останні іспити".
8. ✅ Browse → expand theme → history footer correct on a seen question.
9. ✅ Settings persists correctly (no breakage to existing controls).
10. ✅ Empty state: clear localStorage → reload → app works, no JS errors.

- [ ] **Step 3: Final commit if any cleanup required**

Should be a no-op if previous commits were clean.

```bash
git status
# expect: nothing to commit, working tree clean
```

---

## Out of scope (future work, not implemented here)

- Keyboard shortcuts (1–4, Enter, Esc)
- Export/import progress JSON
- PWA / installable / service worker
- A11y pass (ARIA, focus management, visible focus rings)
- Per-question detail page (full history, not last 10)
- Configurable Leitner intervals from Settings UI
- A "Daily new cap" / "Session max" UI control in Settings (currently
  changeable only by editing localStorage)
