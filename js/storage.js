// js/storage.js — only place that touches localStorage.

const KEY_MISTAKES = 'pdr.mistakes';
const KEY_SETTINGS = 'pdr.settings';
const KEY_CARDS    = 'pdr.cards';
const KEY_HISTORY  = 'pdr.history';
const KEY_EXAMS    = 'pdr.exams';
const KEY_DAILY    = 'pdr.daily';

const HISTORY_CAP = 5000;
const EXAMS_CAP = 50;
const DAILY_RETAIN_DAYS = 30;

const DEFAULT_SETTINGS = {
  examTimerSec: 1200,
  timerEnabled: true,
  selectedThemeIds: null,
  dailyNewCap: 20,
  sessionMax: 30,
  migration: { v2: false },
};

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    // Quota exceeded — try pruning history once and retry
    if (key === KEY_HISTORY && Array.isArray(value) && value.length > 1000) {
      const pruned = value.slice(-1000);
      try { localStorage.setItem(key, JSON.stringify(pruned)); return; }
      catch { /* fall through */ }
    }
    console.warn('storage write failed', key, e);
  }
}

// ---------- mistakes (legacy, untouched) ----------
export function getMistakes() {
  const arr = readJson(KEY_MISTAKES, []);
  return Array.isArray(arr) ? arr : [];
}
export function addMistakes(ids) {
  const set = new Set(getMistakes());
  for (const id of ids) set.add(id);
  writeJson(KEY_MISTAKES, [...set]);
}
export function removeMistakes(ids) {
  const drop = new Set(ids);
  writeJson(KEY_MISTAKES, getMistakes().filter((id) => !drop.has(id)));
}
export function clearMistakes() {
  localStorage.removeItem(KEY_MISTAKES);
}

// ---------- settings ----------
export function getSettings() {
  const stored = readJson(KEY_SETTINGS, {});
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    migration: { ...DEFAULT_SETTINGS.migration, ...(stored.migration || {}) },
  };
}
export function saveSettings(patch) {
  writeJson(KEY_SETTINGS, { ...getSettings(), ...patch });
}

// ---------- cards ----------
export function getCards() {
  const obj = readJson(KEY_CARDS, {});
  return obj && typeof obj === 'object' ? obj : {};
}
export function saveCard(qid, card) {
  const all = getCards();
  all[String(qid)] = card;
  writeJson(KEY_CARDS, all);
}

// ---------- history ----------
export function getHistory() {
  const arr = readJson(KEY_HISTORY, []);
  return Array.isArray(arr) ? arr : [];
}
export function appendHistory(entry) {
  const arr = getHistory();
  arr.push(entry);
  if (arr.length > HISTORY_CAP) arr.splice(0, arr.length - HISTORY_CAP);
  writeJson(KEY_HISTORY, arr);
}

// ---------- exams ----------
export function getExams() {
  const arr = readJson(KEY_EXAMS, []);
  return Array.isArray(arr) ? arr : [];
}
export function appendExam(entry) {
  const arr = getExams();
  arr.push(entry);
  if (arr.length > EXAMS_CAP) arr.splice(0, arr.length - EXAMS_CAP);
  writeJson(KEY_EXAMS, arr);
}

// ---------- daily ----------
export function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDaily() {
  const obj = readJson(KEY_DAILY, {});
  return obj && typeof obj === 'object' ? obj : {};
}

export function incrementDaily(date, patch) {
  const all = getDaily();
  const cur = all[date] || { newCount: 0, reviewCount: 0, correctCount: 0 };
  all[date] = {
    newCount: cur.newCount + (patch.newCount || 0),
    reviewCount: cur.reviewCount + (patch.reviewCount || 0),
    correctCount: cur.correctCount + (patch.correctCount || 0),
  };
  pruneDaily(all);
  writeJson(KEY_DAILY, all);
}

function pruneDaily(all) {
  const keys = Object.keys(all).sort();
  while (keys.length > DAILY_RETAIN_DAYS) {
    const drop = keys.shift();
    delete all[drop];
  }
}

// ---------- migration v2: seed cards from mistakes ----------
export function runMigrationV2(now = Date.now()) {
  const s = getSettings();
  if (s.migration.v2) return false;
  const mistakes = getMistakes();
  const cards = getCards();
  for (const qid of mistakes) {
    if (!cards[String(qid)]) {
      cards[String(qid)] = {
        box: 1,
        dueAt: now,
        lastSeen: 0,
        reps: 0,
        wrongCount: 1,
      };
    }
  }
  writeJson(KEY_CARDS, cards);
  saveSettings({ migration: { ...s.migration, v2: true } });
  return true;
}

// ---------- bulk replace (used by backup import) ----------
export function replaceAllState(data) {
  // Writes all six user-state keys in a fixed order.
  // Caller is expected to reload the page after this.
  if (data.settings !== undefined) writeJson(KEY_SETTINGS, data.settings);
  if (data.cards    !== undefined) writeJson(KEY_CARDS,    data.cards);
  if (data.history  !== undefined) writeJson(KEY_HISTORY,  data.history);
  if (data.exams    !== undefined) writeJson(KEY_EXAMS,    data.exams);
  if (data.daily    !== undefined) writeJson(KEY_DAILY,    data.daily);
  if (data.mistakes !== undefined) writeJson(KEY_MISTAKES, data.mistakes);
}
