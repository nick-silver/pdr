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
  for (const [id, n] of counts) {
    assert.ok(n > 200, `id ${id} picked only ${n} times`);
  }
  assert.equal(counts.size, 7, 'every available id should appear at least once');
});

test('score counts correct answers and lists wrong question IDs', () => {
  const quiz = {
    questionIds: [10, 11, 20],
    userAnswers: { 10: 1, 11: 3, 20: 8 },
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
