// js/backup.js — export/import the full app state as a JSON envelope.
// Pure functions live up top so they're easy to unit-test under node --test.

import {
  getSettings, getCards, getHistory, getExams, getDaily, getMistakes,
  replaceAllState,
} from './storage.js';

export const APP_ID = 'pdr-trainer';
export const EXPORT_VERSION = 1;

export function buildExport(now = new Date()) {
  return {
    app: APP_ID,
    version: EXPORT_VERSION,
    exportedAt: now.toISOString(),
    data: {
      settings: getSettings(),
      cards:    getCards(),
      history:  getHistory(),
      exams:    getExams(),
      daily:    getDaily(),
      mistakes: getMistakes(),
    },
  };
}

function isPlainObject(x) {
  return x != null && typeof x === 'object' && !Array.isArray(x);
}

export function validateImport(parsed) {
  if (!isPlainObject(parsed)) return { ok: false, reason: 'Не об\u02bcект' };
  if (parsed.app !== APP_ID) return { ok: false, reason: `Невірне поле app: ${parsed.app}` };
  if (parsed.version !== EXPORT_VERSION) return { ok: false, reason: `Несумісна версія: ${parsed.version}` };
  if (!isPlainObject(parsed.data)) return { ok: false, reason: 'Відсутнє поле data' };

  const d = parsed.data;
  if (d.settings !== undefined && !isPlainObject(d.settings)) return { ok: false, reason: 'settings має бути об\u02bcектом' };
  if (d.cards    !== undefined && !isPlainObject(d.cards))    return { ok: false, reason: 'cards має бути об\u02bcектом' };
  if (d.daily    !== undefined && !isPlainObject(d.daily))    return { ok: false, reason: 'daily має бути об\u02bcектом' };
  if (d.history  !== undefined && !Array.isArray(d.history))  return { ok: false, reason: 'history має бути масивом' };
  if (d.exams    !== undefined && !Array.isArray(d.exams))    return { ok: false, reason: 'exams має бути масивом' };
  if (d.mistakes !== undefined && !Array.isArray(d.mistakes)) return { ok: false, reason: 'mistakes має бути масивом' };

  const filled = {
    settings: d.settings ?? {},
    cards:    d.cards    ?? {},
    history:  d.history  ?? [],
    exams:    d.exams    ?? [],
    daily:    d.daily    ?? {},
    mistakes: d.mistakes ?? [],
  };
  return { ok: true, data: filled };
}
