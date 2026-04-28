// js/render.js — DOM rendering helpers. The only place that builds HTML.

import { getDb, getQuestion, getTheme, imageUrl } from './db.js';

const SCREENS = ['loading', 'error', 'home', 'themes', 'quiz', 'results', 'browse', 'settings'];

export function showScreen(name) {
  for (const s of SCREENS) {
    document.getElementById(`screen-${s}`).classList.toggle('hidden', s !== name);
  }
  document.getElementById('timer').classList.add('hidden');
  window.scrollTo(0, 0);
}

export function showError(msg) {
  document.getElementById('error-msg').textContent = msg;
  showScreen('error');
}

function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  for (const c of children) {
    if (c == null) continue;
    e.append(c.nodeType ? c : document.createTextNode(c));
  }
  return e;
}

export function renderHome({ hasMistakes }) {
  document.getElementById('btn-mistakes').disabled = !hasMistakes;
  showScreen('home');
}

export function renderThemePicker(selectedIds) {
  const list = document.getElementById('theme-list');
  list.innerHTML = '';
  const sel = new Set(selectedIds ?? getDb().themes.map((t) => t.id));
  for (const t of getDb().themes) {
    const cb = el('input', { type: 'checkbox', value: String(t.id) });
    cb.checked = sel.has(t.id);
    cb.dataset.themeId = String(t.id);
    list.append(el('label', {}, cb, ` ${t.number}. ${t.name} (${t.questionIds.length})`));
  }
  showScreen('themes');
}

export function getCheckedThemeIds() {
  return Array.from(document.querySelectorAll('#theme-list input:checked'))
    .map((cb) => Number(cb.dataset.themeId));
}

export function setAllThemes(checked) {
  for (const cb of document.querySelectorAll('#theme-list input')) cb.checked = checked;
}

export function renderQuestion(quiz, idx, opts) {
  const qid = quiz.questionIds[idx];
  const q = getQuestion(qid);
  document.getElementById('quiz-progress').textContent = `Питання ${idx + 1} з ${quiz.questionIds.length}`;

  const qBox = document.getElementById('quiz-question');
  qBox.innerHTML = '';
  qBox.append(el('div', {}, q.text));
  const url = imageUrl(q);
  if (url) {
    const img = el('img', { loading: 'lazy', alt: '' });
    img.src = url;
    img.onerror = () => { img.style.display = 'none'; };
    qBox.append(img);
  }

  const aBox = document.getElementById('quiz-answers');
  aBox.innerHTML = '';
  for (const a of q.answers) {
    const btn = el('button', {}, a.text);
    btn.dataset.answerId = String(a.id);
    btn.addEventListener('click', () => opts.onAnswer(qid, a.id, btn));
    aBox.append(btn);
  }

  const fb = document.getElementById('quiz-feedback');
  fb.classList.add('hidden');
  fb.textContent = '';
  document.getElementById('quiz-next').classList.add('hidden');

  showScreen('quiz');
}

export function showFeedback(qid, chosenId) {
  const q = getQuestion(qid);
  const correct = q.answers.find((a) => a.correct);
  for (const btn of document.querySelectorAll('#quiz-answers button')) {
    btn.disabled = true;
    const aid = Number(btn.dataset.answerId);
    if (aid === correct.id) btn.classList.add('correct');
    else if (aid === chosenId) btn.classList.add('wrong');
  }
  if (q.explanation) {
    const fb = document.getElementById('quiz-feedback');
    fb.textContent = q.explanation;
    fb.classList.remove('hidden');
  }
  document.getElementById('quiz-next').classList.remove('hidden');
}

export function renderResults({ correct, total, wrongIds }, db) {
  document.getElementById('results-score').textContent = `${correct} / ${total}`;
  document.getElementById('btn-retry-wrong').disabled = wrongIds.length === 0;
  const box = document.getElementById('results-wrong');
  box.innerHTML = '';
  for (const id of wrongIds) {
    const q = db.questions[id];
    const correctAns = q.answers.find((a) => a.correct);
    const card = el('div', { className: 'wrong-card' });
    card.append(el('div', {}, q.text));
    card.append(el('div', { style: 'color:var(--correct);margin-top:6px;' }, `✓ ${correctAns.text}`));
    if (q.explanation) card.append(el('div', { style: 'color:var(--muted);margin-top:6px;white-space:pre-wrap;' }, q.explanation));
    box.append(card);
  }
  showScreen('results');
}

export function renderBrowse() {
  const box = document.getElementById('browse-content');
  box.innerHTML = '';
  for (const t of getDb().themes) {
    const det = el('details');
    det.append(el('summary', {}, `${t.number}. ${t.name} (${t.questionIds.length})`));
    for (const qid of t.questionIds) {
      const q = getQuestion(qid);
      const card = el('div', { className: 'wrong-card' });
      card.append(el('div', {}, q.text));
      const correct = q.answers.find((a) => a.correct);
      card.append(el('div', { style: 'color:var(--correct);margin-top:6px;' }, `✓ ${correct.text}`));
      det.append(card);
    }
    box.append(det);
  }
  showScreen('browse');
}

export function renderSettings(settings) {
  document.getElementById('set-timer-enabled').checked = settings.timerEnabled;
  document.getElementById('set-timer-min').value = Math.round(settings.examTimerSec / 60);
  showScreen('settings');
}

export function showTimer(secondsLeft) {
  const t = document.getElementById('timer');
  const m = Math.floor(secondsLeft / 60);
  const s = secondsLeft % 60;
  t.textContent = `${m}:${String(s).padStart(2, '0')}`;
  t.classList.remove('hidden');
  t.classList.toggle('warn', secondsLeft <= 60);
}

export function hideTimer() {
  document.getElementById('timer').classList.add('hidden');
}
