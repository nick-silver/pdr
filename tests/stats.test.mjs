// tests/stats.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeKpis, boxDistribution } from '../js/stats.js';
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
  assert.equal(t1.accuracy, 2 / 3);
  assert.equal(t1.weakCount, 1);
  assert.equal(t2.seen, 1);
  assert.equal(t2.totalInTheme, 2);
  assert.equal(t2.accuracy, 0);
  assert.equal(t2.weakCount, 1);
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
    '2026-04-28': { newCount: 5, reviewCount: 5, correctCount: 8 },
    '2026-04-27': { newCount: 0, reviewCount: 50, correctCount: 40 },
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
