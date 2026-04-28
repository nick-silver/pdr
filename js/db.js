// js/db.js — load and query db.json.

let _db = null;

export async function loadDb() {
  if (_db) return _db;
  const res = await fetch('data/db.json');
  if (!res.ok) {
    throw new Error(
      `Не вдалося завантажити data/db.json (${res.status}). ` +
      `Запустіть: node scripts/download.mjs`
    );
  }
  _db = await res.json();
  return _db;
}

export function getDb() {
  if (!_db) throw new Error('DB not loaded');
  return _db;
}

export function getQuestion(id) {
  const q = getDb().questions[id];
  if (!q) throw new Error(`Unknown question ${id}`);
  return q;
}

export function getTheme(id) {
  const t = getDb().themes.find((x) => x.id === id);
  if (!t) throw new Error(`Unknown theme ${id}`);
  return t;
}

export function imageUrl(question) {
  return question.image ? `data/images/${question.image}` : null;
}
