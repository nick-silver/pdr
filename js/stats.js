// js/stats.js — pure aggregators. No DOM, no storage.

/**
 * @param {Object<string,{box:number}>} cards
 * @returns {[number,number,number,number,number]}
 */
export function boxDistribution(cards) {
  const out = [0, 0, 0, 0, 0];
  for (const k of Object.keys(cards)) {
    const b = cards[k].box;
    if (b >= 1 && b <= 5) out[b - 1] += 1;
  }
  return out;
}

/**
 * @param {object} args
 * @param {Object<string,{box:number}>} args.cards
 * @param {{ts:number,qid:number,result:string}[]} args.history
 * @param {Object<string,{newCount:number,reviewCount:number,correctCount:number}>} args.daily
 * @param {number} args.totalQuestions
 * @param {string} args.today  YYYY-MM-DD
 * @returns {{readiness:number|null,accuracy:number|null,streak:number,seenOf:{seen:number,total:number}}}
 */
export function computeKpis({ cards, history, daily, totalQuestions, today }) {
  const seen = Object.keys(cards).length;

  // readiness: sum(box * count) / (5 * seen)
  let readiness = null;
  if (seen > 0) {
    const dist = boxDistribution(cards);
    let weighted = 0;
    for (let i = 0; i < 5; i++) weighted += (i + 1) * dist[i];
    readiness = weighted / (5 * seen);
  }

  // accuracy: correct / total over all history
  let accuracy = null;
  if (history.length > 0) {
    let correct = 0;
    for (const h of history) if (h.result !== 'wrong') correct += 1;
    accuracy = correct / history.length;
  }

  // streak: walk back from `today` while daily[date] exists
  let streak = 0;
  let cursor = today;
  while (daily[cursor]) {
    streak += 1;
    cursor = prevDate(cursor);
  }

  return { readiness, accuracy, streak, seenOf: { seen, total: totalQuestions } };
}

/**
 * @param {string} ymd  YYYY-MM-DD
 * @returns {string}    previous calendar day in same format (UTC-safe)
 */
function prevDate(ymd) {
  const d = new Date(ymd + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
