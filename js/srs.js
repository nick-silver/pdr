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
