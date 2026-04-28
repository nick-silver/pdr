// js/quiz.js — pure quiz logic. No DOM, no storage, no network.

export const EXAM_PASS_THRESHOLD = 18; // ≥18/20 to pass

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
