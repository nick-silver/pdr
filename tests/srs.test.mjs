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
