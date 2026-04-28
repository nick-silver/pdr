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
