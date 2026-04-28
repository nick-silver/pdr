// js/storage.js — only place that touches localStorage.

const KEY_MISTAKES = 'pdr.mistakes';
const KEY_SETTINGS = 'pdr.settings';

const DEFAULT_SETTINGS = {
  examTimerSec: 1200,        // 20 min
  timerEnabled: true,
  selectedThemeIds: null,    // null = all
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
  localStorage.setItem(key, JSON.stringify(value));
}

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

export function getSettings() {
  return { ...DEFAULT_SETTINGS, ...readJson(KEY_SETTINGS, {}) };
}

export function saveSettings(patch) {
  writeJson(KEY_SETTINGS, { ...getSettings(), ...patch });
}
