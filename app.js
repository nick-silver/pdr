// app.js — entry point. Wires screens and user actions.

import { loadDb, getDb } from './js/db.js';
import { newQuiz, pickRandom, score, retryWrong } from './js/quiz.js';
import {
  getMistakes, addMistakes, removeMistakes, clearMistakes,
  getSettings, saveSettings,
} from './js/storage.js';
import * as ui from './js/render.js';

let state = {
  quiz: null,
  idx: 0,
  timerId: null,
};

function go(screen) {
  switch (screen) {
    case 'home':
      ui.renderHome({ hasMistakes: getMistakes().length > 0 });
      break;
    case 'themes':
      ui.renderThemePicker(getSettings().selectedThemeIds);
      break;
    case 'browse':
      ui.renderBrowse();
      break;
    case 'settings':
      ui.renderSettings(getSettings());
      break;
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

function onAnswer(qid, answerId, btn) {
  state.quiz.userAnswers[qid] = answerId;
  if (state.quiz.mode === 'training') {
    ui.showFeedback(qid, answerId);
    document.getElementById('quiz-next').onclick = advance;
  } else {
    advance();
  }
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
  if (r.wrongIds.length) addMistakes(r.wrongIds);
  // remove correctly answered ones from the mistakes list
  const correctIds = state.quiz.questionIds.filter((id) => !r.wrongIds.includes(id));
  if (correctIds.length) removeMistakes(correctIds);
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

function handleAction(action) {
  const s = getSettings();
  switch (action) {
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
    case 'home':
      stopTimer();
      go('home');
      break;
  }
}

function bindEvents() {
  document.body.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (t) handleAction(t.dataset.action);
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
}

async function init() {
  bindEvents();
  try {
    await loadDb();
    go('home');
  } catch (e) {
    ui.showError(e.message);
  }
}

init();
