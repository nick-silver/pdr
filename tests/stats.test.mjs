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
