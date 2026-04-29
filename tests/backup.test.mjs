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
  assert.match(r.reason, /верс/i);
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
  assert.deepEqual(r.data.settings, {});
});


test('round-trip: buildExport -> validateImport -> replaceAllState yields identical state', () => {
  reset();
  storage.saveSettings({ dailyNewCap: 7, examTimerSec: 600 });
  storage.saveCard(42, { box: 3, dueAt: 1000, lastSeen: 500, reps: 2, wrongCount: 1 });
  storage.appendHistory({ ts: 100, qid: 42, result: 'good' });
  storage.appendExam({ ts: 200, score: 18, total: 20, durationSec: 900, passed: true });
  storage.incrementDaily('2026-01-01', { newCount: 1, reviewCount: 0, correctCount: 1 });
  storage.addMistakes([7, 8]);

  const exported = buildExport();
  assert.equal(exported.app, 'pdr-trainer');
  assert.equal(exported.version, 1);

  reset();
  const v = validateImport(JSON.parse(JSON.stringify(exported)));
  assert.equal(v.ok, true);
  storage.replaceAllState(v.data);

  assert.equal(storage.getSettings().dailyNewCap, 7);
  assert.deepEqual(storage.getCards()['42'], { box: 3, dueAt: 1000, lastSeen: 500, reps: 2, wrongCount: 1 });
  assert.deepEqual(storage.getHistory(), [{ ts: 100, qid: 42, result: 'good' }]);
  assert.equal(storage.getExams().length, 1);
  assert.deepEqual(storage.getDaily()['2026-01-01'], { newCount: 1, reviewCount: 0, correctCount: 1 });
  assert.deepEqual(storage.getMistakes().sort(), [7, 8]);
});
