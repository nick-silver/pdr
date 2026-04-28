# PDR Trainer — SRS + Stats Design

Add Leitner-box spaced repetition and a stats dashboard to the existing
ПДР Trainer. Goal: turn the random-drilling app into a focused 1–2 week
cram tool that surfaces weak questions and shows progress toward exam
readiness.

## Goals

- Schedule each question with growing intervals (10 min → 7 days) so the
  user can drill weak items without manually tracking them.
- Single "Повторити" (Review) entry point on home that mixes due cards
  and a capped number of new (never-seen) cards.
- Stats screen showing exam readiness, accuracy, weak themes, box
  distribution, recent exams, and a 14-day activity heatmap.
- Per-question history visible from Browse mode.
- Seed the SRS from existing `pdr.mistakes` on first run; no data loss.

## Non-goals

- No long-term retention (intervals capped at 7 days; user is cramming
  for the upcoming exam).
- No theme filter for SRS — the queue spans all themes.
- No SM-2 ease factors, no half-life regression. Leitner is sufficient.
- No cross-device sync or export/import in this iteration.
- Existing `Робота над помилками` button stays as-is. The legacy
  `pdr.mistakes` list continues to be maintained by the existing
  `finishQuiz` logic (add wrongs, remove corrects), so that button keeps
  working independently of the SRS. SRS only reads `pdr.mistakes` once
  during the v2 migration.

## Algorithm: Leitner 5-box

### Card state

```ts
{
  box: 1 | 2 | 3 | 4 | 5,
  dueAt: number,        // epoch ms
  lastSeen: number,     // epoch ms
  reps: number,         // total reviews including wrongs
  wrongCount: number,   // total wrong answers
}
```

### Box intervals

| Box | Interval after review |
|-----|-----------------------|
| 1   | 10 minutes            |
| 2   | 1 day                 |
| 3   | 2 days                |
| 4   | 4 days                |
| 5   | 7 days                |

### Transitions

After each answer, given current `card` and `result ∈ {wrong, hard, good, easy}`:

- **wrong** → `box = 1`, `wrongCount++`, `dueAt = now + 10min`
- **hard** (correct) → `box` unchanged, `dueAt = now + interval[box]`
- **good** (correct) → `box = min(box + 1, 5)`, `dueAt = now + interval[new box]`
- **easy** (correct) → `box = min(box + 2, 5)`, `dueAt = now + interval[new box]`

Always: `reps++`, `lastSeen = now`, append
`{ts: now, qid, result}` to `pdr.history` (where
`result ∈ {'wrong', 'hard', 'good', 'easy'}`; "correct" for accuracy
metrics is defined as `result !== 'wrong'`).

### Seeding

On first load after the migration runs (gated by
`pdr.migration.v2 === true` in `pdr.settings`):

- For each `qid` in `pdr.mistakes`: create a card with
  `{box: 1, dueAt: now, lastSeen: 0, reps: 0, wrongCount: 1}`.
- All other questions remain without a card record. They become "new"
  candidates, materialised lazily on first encounter.

Migration is one-shot and idempotent.

## Session model: "Повторити" (Review)

### Composition

When the user clicks "Повторити":

1. Take all cards with `dueAt <= now`, sort by `dueAt` ascending
   (oldest-due first).
2. Compute `newSlots = max(0, dailyNewCap - newAnsweredToday)`.
3. Append up to `newSlots` new (no-card) question IDs, randomly chosen
   from the full question pool.
4. Cap the assembled list at `sessionMax` (default 30) by truncating
   excess due cards (newest-due drop first; the truncated cards remain
   due and surface in the next session).
5. Shuffle the assembled list so new cards are interleaved with reviews.

### During the session

Reuses existing quiz screen with two changes:

- **Variable length** — runs until the assembled list is empty.
  Progress shows `N / total`.
- **Grading row** — after a correct answer, three buttons appear:
  `Складно / Добре / Легко`. Click advances. After a **wrong** answer
  the existing red/green feedback shows, "Далі" advances; the card is
  auto-graded as `wrong` (no manual grading).

A card encountered in the session **does not re-appear within the same
session** even if its 10-minute interval would land in-window. Keeps
the session deterministic and bounded.

### Daily counters

`pdr.daily` keyed by local-date string `YYYY-MM-DD`:

```ts
{
  newCount: number,      // new cards introduced today
  reviewCount: number,   // existing-card reviews today
  correctCount: number,  // total correct answers today
}
```

`newAnsweredToday` is read from `pdr.daily[today].newCount`. Date string
is computed from `Date` in the user's local timezone.

### Empty states

- 0 due, 0 new available (all questions seen, none due) →
  "Все вивчено на сьогодні" placeholder, button disabled.
- 0 due, new available → button reads "Нові (M)".
- M due, 0 new (cap reached) → button reads "Повторити (N)".

## Stats screen

New screen `screen-stats`. Reached via "Статистика" Home button. Pure
read of stored data — no mutations.

### Layout (top → bottom)

#### KPI row (4 cards)

| Card           | Value                                  | Source                       |
|----------------|----------------------------------------|------------------------------|
| Готовність     | `Σ(box_i × count_i) / (5 × seenCount)` | cards                        |
| Точність       | `correctTotal / answersTotal`          | history                      |
| Серія          | consecutive days with ≥1 answer ending today | daily                  |
| Бачено         | `seenCount / totalCount`               | cards / db                   |

`seenCount = number of cards`. If `seenCount === 0`, "Готовність" shows
`—`.

#### Box distribution

Single horizontal stacked bar, 5 segments coloured red→green (boxes
1–5), each labelled with its count. Below the bar, axis legend:
`1 (10хв) · 2 (1д) · 3 (2д) · 4 (4д) · 5 (7д)`.

#### Activity heatmap (14 days)

Row of 14 squares (oldest left, today right). Today's square has a
subtle outline. Tooltip on each square: `YYYY-MM-DD · X відповідей · Y правильних`.

Colour buckets by total answers (`newCount + reviewCount`):

| Bucket | Range | Hex      |
|--------|-------|----------|
| 0      | 0     | #262626  |
| 1      | 1–9   | #0e4429  |
| 2      | 10–29 | #006d32  |
| 3      | 30–79 | #26a641  |
| 4      | 80+   | #39d353  |

Below: legend `менше [□□□□□] більше`.

Days with no data (gap in `pdr.daily`) render as bucket 0.

#### Слабкі теми (weak themes)

Sortable table with columns:

| Column     | Definition                                              |
|------------|---------------------------------------------------------|
| Тема       | `${theme.number}. ${theme.name}`                        |
| Бачено     | `seenInTheme / totalInTheme`                            |
| Точність   | `correctAnswersInTheme / totalAnswersInTheme` %         |
| Слабкі     | count of cards in this theme with `box ≤ 2`             |

Default sort: descending by `Слабкі`, secondary descending by inverse
of `Точність`. Click row → opens Browse pre-filtered to that theme.

Themes with `seenInTheme === 0` are still listed (so the user can
explore unseen themes) but their accuracy shows `—`.

#### Останні іспити

Last 10 entries from `pdr.exams`, newest first:

```
2026-04-28    18 / 20 · 14:32    ✓ Склав
2026-04-27    16 / 20 · 18:05    ✗ Не склав
```

`Склав` = `score >= 18` (official Ukrainian theory pass threshold;
matches the existing exam mode's 20-question session).

## Per-question history

In Browse mode, each question card gets a small expandable footer:

```
Box: 3 · Бачено 7× · Останнє: 2 дні тому · Помилок: 2
[ ▸ Історія ]
```

Click "Історія" → reveals up to last 10 entries from `pdr.history`
filtered to this `qid`:

```
2026-04-28 14:32  ✓ good
2026-04-26 09:14  ✗ wrong
2026-04-25 21:02  ✓ hard
```

Cards without history: footer reads "Ще не показували".

## Home screen redesign (option C)

Replaces the current vertical button list. Layout:

```
┌──────────────────────────────────────┐
│  ПДР Trainer                         │
│                                      │
│  ┌────────────────────────────────┐  │
│  │ НА СЬОГОДНІ                    │  │
│  │ 23 повторити                   │  │
│  │ + 5 нових · готовність 67%     │  │   ◄─ hero card, click = start review
│  └────────────────────────────────┘  │
│                                      │
│  [Випадкові 20]  [Іспит]             │
│  [Обрати теми]   [Помилки]           │
│                                      │
│  [Статистика]    [Переглянути теми]  │
│                                      │
│  [Налаштування]                      │
└──────────────────────────────────────┘
```

Hero card content updates on every Home render from `getHomeData()`:

```ts
{
  dueCount: number,
  newCount: number,        // capped by remaining daily allowance
  readiness: number | null // 0..1 or null when seenCount === 0
}
```

When `dueCount === 0 && newCount === 0`: hero card shows
"Все вивчено на сьогодні" and is non-clickable.

The "Помилки" button retains existing behaviour (training quiz from
`pdr.mistakes`). Disabled when list empty.

## Storage (localStorage keys)

| Key                  | Shape                                                   | Cap                |
|----------------------|---------------------------------------------------------|--------------------|
| `pdr.mistakes`       | `number[]` (existing)                                   | unbounded (small)  |
| `pdr.settings`       | existing + `{ dailyNewCap: 20, sessionMax: 30, migration: { v2: bool } }` | tiny |
| `pdr.cards`          | `{ [qid: string]: Card }`                               | up to 1756 entries |
| `pdr.history`        | `{ts, qid, result}[]` (oldest first)                    | ring buffer, 5000  |
| `pdr.exams`          | `{ts, score, total, durationSec, passed}[]`             | ring buffer, 50    |
| `pdr.daily`          | `{ [YYYY-MM-DD]: {newCount, reviewCount, correctCount} }` | last 30 days kept; older entries pruned on write |
| `pdr.currentQuiz`    | existing in-progress snapshot (unchanged)               | tiny               |

Total worst-case footprint: ~1756 cards × ~80 bytes ≈ 140 KB +
5000 history × ~40 bytes ≈ 200 KB → comfortably under the 5 MB
localStorage quota.

## Architecture

Two new pure modules join the existing structure:

```
pdr/
├── app.js                  # routing + orchestration (modified)
├── js/
│   ├── db.js               # unchanged
│   ├── quiz.js             # unchanged
│   ├── srs.js              # NEW: pure scheduler
│   ├── stats.js            # NEW: pure aggregators
│   ├── storage.js          # extended
│   └── render.js           # extended
├── tests/
│   ├── quiz.test.mjs       # unchanged
│   ├── srs.test.mjs        # NEW
│   └── stats.test.mjs      # NEW
├── index.html              # extended (new section, hero markup)
├── styles.css              # extended
├── .gitignore              # add `.superpowers/`
└── (data/, scripts/, etc.) unchanged
```

### Module boundaries

- `srs.js` — no DOM, no storage, no network. Exports
  `gradeCard(card, result, now) → newCard`,
  `pickSession({cards, allQids, now, dailyNewCap, newToday, sessionMax}) → qid[]`,
  `BOX_INTERVALS_MS`.
- `stats.js` — no DOM, no storage. Exports
  `computeKpis({cards, history, daily, totalQuestions}) → {readiness, accuracy, streak, seenOf}`,
  `boxDistribution(cards) → number[5]`,
  `themeStats({cards, history, db}) → ThemeRow[]`,
  `heatmapBuckets({daily, today, days}) → {date, bucket, total, correct}[]`.
- `storage.js` — only place that touches localStorage. Adds card,
  history, exam, daily, settings accessors. Migration v2 runs once on
  first call.
- `render.js` — only place that builds DOM. Adds `renderHero`,
  `renderStats`, grading-row in `showFeedback`, history footer in
  `renderBrowse`.
- `app.js` — wires actions, calls modules, never builds DOM directly.

### Data flow

```
                ┌─────────────┐
                │  storage.js │  ◄── only touches localStorage
                └──────┬──────┘
                       │
      ┌────────────────┼─────────────────┐
      ▼                ▼                 ▼
  ┌────────┐      ┌─────────┐      ┌─────────┐
  │ srs.js │      │ stats.js│      │ quiz.js │
  └────┬───┘      └────┬────┘      └────┬────┘
       │               │                │
       └───────┬───────┴────────────────┘
               ▼
          ┌─────────┐
          │ app.js  │  ◄── orchestrates
          └────┬────┘
               ▼
         ┌──────────┐
         │render.js │  ◄── only touches DOM
         └──────────┘
```

## Error handling

- Corrupt JSON in any storage key → log to console, treat as empty
  (existing pattern in `storage.js`).
- Migration failure (e.g. read of `pdr.mistakes` throws) → migration
  flag is **not** set, so a future load retries. App still works without
  seeded SRS.
- localStorage quota exceeded on history write → catch, prune the
  oldest 1000 entries, retry once. If still failing, log and skip.
- Unknown `result` value passed to `gradeCard` → throw (programmer
  error, surfaces in tests).

## Testing

### Unit (`node --test`)

`tests/srs.test.mjs`:
- `gradeCard`: each transition (wrong/hard/good/easy) from each starting
  box (1–5) produces the expected new box and `dueAt`.
- `gradeCard`: `easy` from box 5 stays at box 5 (clamp).
- `gradeCard`: `wrong` resets to box 1 from any starting box.
- `gradeCard`: appends to history shape verified.
- `pickSession`: returns due cards before new cards (then shuffles).
- `pickSession`: respects `sessionMax` cap, drops newest-due overflow.
- `pickSession`: respects `dailyNewCap - newToday` for new slots.
- `pickSession`: with no due and no new → empty array.
- `pickSession`: with `newToday >= dailyNewCap` → only due cards.

`tests/stats.test.mjs`:
- `computeKpis`: readiness math, accuracy math, streak counting (today
  only, gap breaks streak, full 7-day streak).
- `computeKpis`: empty inputs → `{readiness: null, accuracy: null,
  streak: 0, seenOf: 0}`.
- `boxDistribution`: counts per box.
- `themeStats`: aggregates per-theme counts and accuracy; themes with
  zero answers show `accuracy: null`.
- `heatmapBuckets`: 14 days returned, oldest first, today last; bucket
  thresholds verified at 0/1/10/30/80; missing dates → bucket 0.

Use small in-memory mock db (3 themes, ~10 questions) and synthetic
card/history/daily fixtures.

### Manual smoke test

After implementation:

1. Fresh localStorage → home shows "Все вивчено на сьогодні", hero card
   inert. (No mistakes seeded → no due cards yet.)
2. With seeded `pdr.mistakes` (set manually in DevTools) → hero card
   shows due count; clicking starts review session; grading buttons
   appear after correct answer; wrong answer auto-grades.
3. Complete a session → daily counters increment; hero card updates;
   stats screen reflects changes.
4. Run an exam → `pdr.exams` gets an entry; "Останні іспити" shows it.
5. Browse → expand a question → history footer shows correct data.

## Rollout

Single PR, single commit per logical step (TDD: tests for `srs.js`,
implementation, tests for `stats.js`, implementation, storage layer,
UI wiring, styles). No feature flags needed — migration is the only
one-shot action and is gated by `pdr.settings.migration.v2`.

## Out of scope (future)

- Keyboard shortcuts (1–4 to answer, Enter to advance, Esc home).
- Export/import progress JSON.
- PWA / installable.
- A11y pass (ARIA, focus management, visible focus).
- Per-question detail page (modal with full history, not just last 10).
- Configurable Leitner intervals.
