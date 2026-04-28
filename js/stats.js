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

/**
 * @param {object} args
 * @param {Object<string,{box:number}>} args.cards
 * @param {{ts:number,qid:number,result:string}[]} args.history
 * @param {{themes:any[],questions:object}} args.db
 * @returns {Array<{themeId:number,number:string,name:string,seen:number,totalInTheme:number,accuracy:number|null,weakCount:number}>}
 */
export function themeStats({ cards, history, db }) {
  // Pre-index: which theme does each qid belong to?
  const qidToTheme = new Map();
  for (const t of db.themes) {
    for (const qid of t.questionIds) qidToTheme.set(qid, t.id);
  }

  const rows = [];
  for (const t of db.themes) {
    let seen = 0;
    let weakCount = 0;
    for (const qid of t.questionIds) {
      const c = cards[qid];
      if (c) {
        seen += 1;
        if (c.box <= 2) weakCount += 1;
      }
    }

    let answers = 0;
    let correct = 0;
    for (const h of history) {
      if (qidToTheme.get(h.qid) === t.id) {
        answers += 1;
        if (h.result !== 'wrong') correct += 1;
      }
    }
    const accuracy = answers === 0 ? null : correct / answers;

    rows.push({
      themeId: t.id,
      number: t.number,
      name: t.name,
      seen,
      totalInTheme: t.questionIds.length,
      accuracy,
      weakCount,
    });
  }
  return rows;
}

/**
 * @param {object} args
 * @param {Object<string,{newCount:number,reviewCount:number,correctCount:number}>} args.daily
 * @param {string} args.today  YYYY-MM-DD
 * @param {number} args.days   how many days back (inclusive of today)
 * @returns {Array<{date:string,total:number,correct:number,bucket:0|1|2|3|4}>}
 */
export function heatmapBuckets({ daily, today, days }) {
  const out = [];
  let cursor = today;
  for (let i = 0; i < days; i++) {
    const d = daily[cursor] || { newCount: 0, reviewCount: 0, correctCount: 0 };
    const total = d.newCount + d.reviewCount;
    out.push({ date: cursor, total, correct: d.correctCount, bucket: bucketOf(total) });
    cursor = prevDate(cursor);
  }
  return out.reverse(); // oldest first
}

function bucketOf(total) {
  if (total === 0) return 0;
  if (total < 10) return 1;
  if (total < 30) return 2;
  if (total < 80) return 3;
  return 4;
}

/**
 * Compute hero-card data for the home screen.
 *
 * @param {object} args
 * @param {Object<string,{box:number,dueAt:number}>} args.cards
 * @param {number[]} args.allQids
 * @param {number} args.totalQuestions
 * @param {Object<string,{newCount:number,reviewCount:number,correctCount:number}>} args.daily
 * @param {string} args.today
 * @param {number} args.now
 * @param {number} args.dailyNewCap
 * @returns {{dueCount:number,newCount:number,readiness:number|null}}
 */
export function getHomeData({
  cards, allQids, totalQuestions, daily, today, now, dailyNewCap,
}) {
  let dueCount = 0;
  for (const k of Object.keys(cards)) {
    if (cards[k].dueAt <= now) dueCount += 1;
  }

  const newAvailable = allQids.reduce(
    (n, qid) => (Object.prototype.hasOwnProperty.call(cards, String(qid)) ? n : n + 1),
    0,
  );
  const newToday = (daily[today]?.newCount) || 0;
  const newSlots = Math.max(0, dailyNewCap - newToday);
  const newCount = Math.min(newSlots, newAvailable);

  const k = computeKpis({ cards, history: [], daily, totalQuestions, today });
  return { dueCount, newCount, readiness: k.readiness };
}
