// app.js — entry point. Wires screens and user actions.

import { loadDb, getDb } from './js/db.js';
import { newQuiz, pickRandom, score, retryWrong, EXAM_PASS_THRESHOLD } from './js/quiz.js';
import { gradeCard, pickSession } from './js/srs.js';
import {
  computeKpis, boxDistribution, themeStats, heatmapBuckets, getHomeData,
} from './js/stats.js';
import {
  getMistakes, addMistakes, removeMistakes, clearMistakes,
  getSettings, saveSettings,
  getCards, saveCard, getHistory, appendHistory,
  getExams, appendExam, getDaily, incrementDaily, todayKey,
  runMigrationV2,
} from './js/storage.js';
import * as ui from './js/render.js';
import { exportToFile, importFromFile, applyImport } from './js/backup.js';
import * as pwa from './js/pwa.js';
import { installOfflinePack, clearOfflinePack, getOfflinePackStatus, clearShellCache } from './js/pwa.js';

const HEATMAP_DAYS = 14;

let state = {
  quiz: null,
  idx: 0,
  timerId: null,
};

function allQids() {
  const out = [];
  for (const t of getDb().themes) out.push(...t.questionIds);
  return out;
}

async function refreshOfflineStatus() {
  try {
    const s = await getOfflinePackStatus();
    if (!s.supported) {
      ui.setOfflineStatus('Кешування не підтримується у цьому браузері');
      return;
    }
    ui.setOfflineStatus(
      s.count === 0
        ? `Офлайн-пак: не завантажено (${s.totalImages} зображень)`
        : `Офлайн-пак: ${s.count} / ${s.totalImages} зображень`,
    );
  } catch (e) {
    ui.setOfflineStatus(`Помилка: ${e.message}`);
  }
}

function go(screen) {
  switch (screen) {
    case 'home': {
      const s = getSettings();
      const hero = getHomeData({
        cards: getCards(),
        allQids: allQids(),
        totalQuestions: allQids().length,
        daily: getDaily(),
        today: todayKey(),
        now: Date.now(),
        dailyNewCap: s.dailyNewCap,
      });
      ui.renderHome({ hasMistakes: getMistakes().length > 0, hero });
      break;
    }
    case 'themes':
      ui.renderThemePicker(getSettings().selectedThemeIds);
      break;
    case 'browse':
      ui.renderBrowse({ cards: getCards(), history: getHistory() });
      break;
    case 'settings':
      ui.renderSettings(getSettings());
      refreshOfflineStatus();
      break;
    case 'stats': {
      const cards = getCards();
      const history = getHistory();
      const daily = getDaily();
      const today = todayKey();
      const total = allQids().length;
      ui.renderStats({
        kpis: computeKpis({ cards, history, daily, totalQuestions: total, today }),
        boxes: boxDistribution(cards),
        heatmap: heatmapBuckets({ daily, today, days: HEATMAP_DAYS }),
        themes: themeStats({ cards, history, db: getDb() }),
        exams: getExams(),
        today,
      });
      break;
    }
  }
}

function startQuiz(questionIds, mode) {
  state.quiz = newQuiz(questionIds, mode);
  state.idx = 0;
  if (mode === 'exam' && getSettings().timerEnabled) startTimer();
  showCurrent();
}

function showCurrent() {
  ui.renderQuestion(state.quiz, state.idx, { onAnswer });
}

function onAnswer(qid, answerId) {
  state.quiz.userAnswers[qid] = answerId;
  if (state.quiz.mode === 'training' || state.quiz.mode === 'review') {
    const q = getDb().questions[qid];
    const correctAns = q.answers.find((a) => a.correct);
    const wasCorrect = answerId === correctAns.id;

    if (state.quiz.mode === 'review') {
      // Auto-grade wrongs immediately; correct waits for hard/good/easy
      if (!wasCorrect) {
        recordReview(qid, 'wrong');
        ui.showFeedback(qid, answerId);
        document.getElementById('quiz-next').onclick = advance;
      } else {
        ui.showFeedback(qid, answerId, {
          onGrade: (grade) => {
            recordReview(qid, grade);
            advance();
          },
        });
      }
    } else {
      // training mode (no SRS effects)
      ui.showFeedback(qid, answerId);
      document.getElementById('quiz-next').onclick = advance;
    }
  } else {
    // exam mode: silent advance
    advance();
  }
}

function recordReview(qid, result) {
  const cards = getCards();
  const isNew = !cards[String(qid)];
  const cur = cards[String(qid)] || {
    box: 1, dueAt: 0, lastSeen: 0, reps: 0, wrongCount: 0,
  };
  const next = gradeCard(cur, result, Date.now());
  saveCard(qid, next);
  appendHistory({ ts: Date.now(), qid, result });
  incrementDaily(todayKey(), {
    newCount: isNew ? 1 : 0,
    reviewCount: isNew ? 0 : 1,
    correctCount: result === 'wrong' ? 0 : 1,
  });
}

function advance() {
  state.idx++;
  if (state.idx >= state.quiz.questionIds.length) finishQuiz();
  else showCurrent();
}

function finishQuiz() {
  stopTimer();
  const db = getDb();
  const r = score(state.quiz, db);
  // Legacy mistakes list (preserves existing "Помилки" button)
  if (r.wrongIds.length) addMistakes(r.wrongIds);
  const correctIds = state.quiz.questionIds.filter((id) => !r.wrongIds.includes(id));
  if (correctIds.length) removeMistakes(correctIds);
  // Record exam result
  if (state.quiz.mode === 'exam') {
    const durationSec = Math.floor((Date.now() - state.quiz.startedAt) / 1000);
    appendExam({
      ts: Date.now(),
      score: r.correct,
      total: r.total,
      durationSec,
      passed: r.correct >= EXAM_PASS_THRESHOLD,
    });
  }
  ui.renderResults(r, db);
  state.lastWrong = r.wrongIds;
}

function startTimer() {
  let left = getSettings().examTimerSec;
  ui.showTimer(left);
  state.timerId = setInterval(() => {
    left--;
    ui.showTimer(left);
    if (left <= 0) {
      stopTimer();
      finishQuiz();
    }
  }, 1000);
}

function stopTimer() {
  if (state.timerId) clearInterval(state.timerId);
  state.timerId = null;
  ui.hideTimer();
}

function startReview() {
  const s = getSettings();
  const cards = getCards();
  const today = todayKey();
  const newToday = (getDaily()[today]?.newCount) || 0;
  const qids = pickSession({
    cards, allQids: allQids(), now: Date.now(),
    dailyNewCap: s.dailyNewCap, newToday, sessionMax: s.sessionMax,
  });
  if (qids.length === 0) return;
  state.quiz = { questionIds: qids, userAnswers: {}, mode: 'review', startedAt: Date.now() };
  state.idx = 0;
  showCurrent();
}

function handleAction(action) {
  switch (action) {
    case 'review':
      startReview();
      break;
    case 'random20':
      startQuiz(pickRandom(getDb(), null, 20), 'training');
      break;
    case 'exam':
      startQuiz(pickRandom(getDb(), null, 20), 'exam');
      break;
    case 'pick-themes':
      go('themes');
      break;
    case 'themes-all':
      ui.setAllThemes(true);
      break;
    case 'themes-none':
      ui.setAllThemes(false);
      break;
    case 'themes-start': {
      const ids = ui.getCheckedThemeIds();
      if (!ids.length) { alert('Оберіть хоча б одну тему'); return; }
      saveSettings({ selectedThemeIds: ids });
      try {
        startQuiz(pickRandom(getDb(), ids, 20), 'training');
      } catch (e) {
        alert(e.message);
      }
      break;
    }
    case 'mistakes': {
      const m = getMistakes();
      if (!m.length) return;
      startQuiz(retryWrong(m).questionIds, 'training');
      break;
    }
    case 'browse':
      go('browse');
      break;
    case 'settings':
      go('settings');
      break;
    case 'stats':
      go('stats');
      break;
    case 'clear-mistakes':
      if (confirm('Очистити список помилок?')) {
        clearMistakes();
        go('home');
      }
      break;
    case 'retry-wrong':
      if (state.lastWrong?.length) startQuiz(retryWrong(state.lastWrong).questionIds, 'training');
      break;
    case 'new-random':
      startQuiz(pickRandom(getDb(), null, 20), 'training');
      break;
    case 'backup-export':
      try {
        exportToFile();
        ui.setBackupMessage('Файл збережено', 'ok');
      } catch (e) {
        ui.setBackupMessage(`Помилка: ${e.message}`, 'error');
      }
      break;
    case 'backup-import':
      ui.setBackupMessage('');
      ui.openBackupFilePicker();
      break;
    case 'offline-install':
      (async () => {
        try {
          const result = await installOfflinePack({ onProgress: ui.setOfflineProgress });
          ui.hideOfflineProgress();
          if (result.failed > 0) {
            ui.setOfflineStatus(
              `Завантажено ${result.done} з ${result.total} (помилок: ${result.failed}). Спробуйте ще раз.`,
            );
          } else {
            await refreshOfflineStatus();
          }
        } catch (e) {
          ui.hideOfflineProgress();
          ui.setOfflineStatus(`Помилка: ${e.message}`);
        }
      })();
      break;
    case 'offline-clear':
      if (confirm('Очистити офлайн-пак?')) {
        (async () => {
          await clearOfflinePack();
          await refreshOfflineStatus();
        })();
      }
      break;
    case 'shell-reset':
      if (confirm('Скинути кеш оболонки та перезавантажити? Завантажений офлайн-пак збережеться.')) {
        (async () => {
          try {
            await clearShellCache();
            location.reload();
          } catch (e) {
            ui.setOfflineStatus(`Помилка: ${e.message}`);
          }
        })();
      }
      break;
    case 'home':
      stopTimer();
      go('home');
      break;
  }
}

function bindEvents() {
  document.body.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (t && !t.hasAttribute('aria-disabled')) handleAction(t.dataset.action);
  });
  document.getElementById('home-link').addEventListener('click', (e) => {
    e.preventDefault(); handleAction('home');
  });
  document.getElementById('set-timer-enabled').addEventListener('change', (e) => {
    saveSettings({ timerEnabled: e.target.checked });
  });
  document.getElementById('set-timer-min').addEventListener('change', (e) => {
    const min = Math.max(1, Math.min(120, Number(e.target.value) || 20));
    saveSettings({ examTimerSec: min * 60 });
  });
  document.getElementById('backup-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting same file later
    if (!file) return;
    try {
      const r = await importFromFile(file);
      if (!r.ok) {
        ui.setBackupMessage(`Невірний формат файлу: ${r.reason}`, 'error');
        return;
      }
      if (!confirm('Замінити всі локальні дані з обраного файлу? Ця дія незворотна.')) {
        ui.setBackupMessage('Імпорт скасовано');
        return;
      }
      applyImport(r.data);
      location.reload();
    } catch (err) {
      ui.setBackupMessage(`Помилка: ${err.message}`, 'error');
    }
  });
}

async function init() {
  bindEvents();
  try {
    await loadDb();
    runMigrationV2();
    pwa.register();
    go('home');
  } catch (e) {
    ui.showError(e.message);
  }
}

init();
