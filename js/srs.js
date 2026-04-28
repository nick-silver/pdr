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
