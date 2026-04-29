// js/render.js — DOM rendering helpers. The only place that builds HTML.

import { getDb, getQuestion, imageUrl } from './db.js';

const SCREENS = ['loading', 'error', 'home', 'themes', 'quiz', 'results', 'browse', 'settings', 'stats'];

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

export function renderHome({ hasMistakes, hero }) {
  document.getElementById('btn-mistakes').disabled = !hasMistakes;
  renderHero(hero);
  showScreen('home');
}

function renderHero(hero) {
  const card = document.getElementById('home-hero');
  const main = document.getElementById('hero-main');
  const sub  = document.getElementById('hero-sub');
  if (!hero || (hero.dueCount === 0 && hero.newCount === 0)) {
    card.setAttribute('aria-disabled', 'true');
    main.textContent = 'Все вивчено на сьогодні';
    sub.textContent = '';
    return;
  }
  card.removeAttribute('aria-disabled');
  if (hero.dueCount > 0) {
    main.textContent = `${hero.dueCount} повторити`;
  } else {
    main.textContent = `${hero.newCount} нових`;
  }
  const parts = [];
  if (hero.dueCount > 0 && hero.newCount > 0) parts.push(`+ ${hero.newCount} нових`);
  if (hero.readiness != null) parts.push(`готовність ${Math.round(hero.readiness * 100)}%`);
  sub.textContent = parts.join(' · ');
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
  document.getElementById('quiz-grading').classList.add('hidden');

  showScreen('quiz');
}

export function showFeedback(qid, chosenId, opts = {}) {
  const q = getQuestion(qid);
  const correct = q.answers.find((a) => a.correct);
  const wasCorrect = chosenId === correct.id;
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
  if (wasCorrect && opts.onGrade) {
    const grading = document.getElementById('quiz-grading');
    grading.classList.remove('hidden');
    grading.querySelectorAll('button[data-grade]').forEach((btn) => {
      btn.onclick = () => {
        grading.classList.add('hidden');
        opts.onGrade(btn.dataset.grade);
      };
    });
  } else {
    document.getElementById('quiz-next').classList.remove('hidden');
  }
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

export function renderBrowse({ cards, history } = { cards: {}, history: [] }) {
  const box = document.getElementById('browse-content');
  box.innerHTML = '';
  // index history by qid for quick lookup
  const byQid = new Map();
  for (const h of history) {
    if (!byQid.has(h.qid)) byQid.set(h.qid, []);
    byQid.get(h.qid).push(h);
  }
  for (const t of getDb().themes) {
    const det = el('details');
    det.append(el('summary', {}, `${t.number}. ${t.name} (${t.questionIds.length})`));
    for (const qid of t.questionIds) {
      const q = getQuestion(qid);
      const card = el('div', { className: 'wrong-card' });
      card.append(el('div', {}, q.text));
      const correct = q.answers.find((a) => a.correct);
      card.append(el('div', { style: 'color:var(--correct);margin-top:6px;' }, `✓ ${correct.text}`));
      card.append(historyFoot(qid, cards[qid], byQid.get(qid)));
      det.append(card);
    }
    box.append(det);
  }
  showScreen('browse');
}

function historyFoot(qid, card, hist) {
  const wrap = el('div', { className: 'q-history-foot' });
  if (!card) {
    wrap.textContent = 'Ще не показували';
    return wrap;
  }
  const last = card.lastSeen ? humanAgo(card.lastSeen) : '—';
  wrap.textContent = `Box: ${card.box} · Бачено ${card.reps}× · Останнє: ${last} · Помилок: ${card.wrongCount}`;
  if (hist && hist.length) {
    const detail = el('details');
    detail.append(el('summary', {}, 'Історія'));
    const list = el('div', { className: 'q-history-list' });
    for (const h of hist.slice(-10).reverse()) {
      const dt = new Date(h.ts).toISOString().slice(0, 16).replace('T', ' ');
      const ok = h.result !== 'wrong';
      list.append(el('div', { className: ok ? 'ok' : 'ko' }, `${dt}  ${ok ? '✓' : '✗'} ${h.result}`));
    }
    detail.append(list);
    wrap.append(detail);
  }
  return wrap;
}

function humanAgo(ts) {
  const sec = Math.floor((Date.now() - ts) / 1000);
  if (sec < 60) return 'щойно';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} хв тому`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} год тому`;
  const d = Math.floor(hr / 24);
  return `${d} дн тому`;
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

export function renderStats({ kpis, boxes, heatmap, themes, exams, today }) {
  // KPIs
  const kpiBox = document.getElementById('stats-kpis');
  kpiBox.innerHTML = '';
  kpiBox.append(
    kpiCard('Готовність', kpis.readiness == null ? '—' : `${Math.round(kpis.readiness * 100)}%`, 'box-weighted'),
    kpiCard('Точність', kpis.accuracy == null ? '—' : `${Math.round(kpis.accuracy * 100)}%`, ''),
    kpiCard('Серія', String(kpis.streak), 'днів поспіль'),
    kpiCard('Бачено', `${kpis.seenOf.seen}`, `з ${kpis.seenOf.total}`),
  );

  // Box bar
  const bar = document.getElementById('stats-boxbar');
  bar.innerHTML = '';
  const total = boxes.reduce((a, b) => a + b, 0) || 1;
  for (let i = 0; i < 5; i++) {
    if (boxes[i] === 0) continue;
    const seg = el('div', { className: `box-seg b${i + 1}` }, String(boxes[i]));
    seg.style.width = `${(boxes[i] / total) * 100}%`;
    bar.append(seg);
  }
  if (boxes.every((b) => b === 0)) {
    bar.append(el('div', { style: 'padding:8px;color:var(--muted);font-size:0.85rem;' }, 'Поки порожньо'));
  }

  // Heatmap
  const hm = document.getElementById('stats-heatmap');
  hm.innerHTML = '';
  for (const day of heatmap) {
    const sq = el('div', { className: `hm-day hm-${day.bucket}` });
    if (day.date === today) sq.classList.add('hm-today');
    sq.title = `${day.date} · ${day.total} відповідей · ${day.correct} правильних`;
    hm.append(sq);
  }

  // Themes table
  const themesBox = document.getElementById('stats-themes');
  themesBox.innerHTML = '';
  const tbl = el('table', { className: 'themes' });
  const head = el('tr', {});
  for (const h of ['Тема', 'Бачено', 'Точність', 'Слабкі']) head.append(el('th', {}, h));
  tbl.append(head);
  // sort: weakCount desc, then accuracy asc (worst first)
  const sorted = themes.slice().sort((a, b) => {
    if (b.weakCount !== a.weakCount) return b.weakCount - a.weakCount;
    const aAcc = a.accuracy ?? 1;
    const bAcc = b.accuracy ?? 1;
    return aAcc - bAcc;
  });
  for (const t of sorted) {
    const tr = el('tr', {});
    tr.append(el('td', {}, `${t.number}. ${t.name}`));
    tr.append(el('td', {}, `${t.seen} / ${t.totalInTheme}`));
    const accCell = el('td', {}, t.accuracy == null ? '—' : `${Math.round(t.accuracy * 100)}%`);
    if (t.accuracy != null) accCell.classList.add(t.accuracy >= 0.8 ? 'acc-good' : 'acc-bad');
    tr.append(accCell);
    const weakCell = el('td', {});
    if (t.weakCount > 0) weakCell.append(el('span', { className: 'weak-pill' }, String(t.weakCount)));
    tr.append(weakCell);
    tbl.append(tr);
  }
  themesBox.append(tbl);

  // Exams
  const examsBox = document.getElementById('stats-exams');
  examsBox.innerHTML = '';
  if (exams.length === 0) {
    examsBox.append(el('div', { style: 'color:var(--muted);font-size:0.9rem;padding:8px 0;' }, 'Іспитів ще не було'));
  } else {
    for (const ex of exams.slice(-10).reverse()) {
      const row = el('div', { className: 'exam-row' });
      const date = new Date(ex.ts).toISOString().slice(0, 10);
      const dur = `${Math.floor(ex.durationSec / 60)}:${String(ex.durationSec % 60).padStart(2, '0')}`;
      row.append(el('span', {}, date));
      row.append(el('span', {}, `${ex.score} / ${ex.total} · ${dur}`));
      row.append(el('span', { className: ex.passed ? 'pass' : 'fail' }, ex.passed ? '✓ Склав' : '✗ Не склав'));
      examsBox.append(row);
    }
  }

  showScreen('stats');
}

function kpiCard(label, value, sub) {
  const k = el('div', { className: 'kpi' });
  k.append(el('div', { className: 'lbl' }, label));
  k.append(el('div', { className: 'val' }, value));
  if (sub) k.append(el('div', { className: 'sub' }, sub));
  return k;
}

export function setBackupMessage(text, kind = '') {
  const node = document.getElementById('backup-msg');
  node.textContent = text || '';
  node.classList.remove('error', 'ok');
  if (kind) node.classList.add(kind);
}

export function openBackupFilePicker() {
  document.getElementById('backup-file').click();
}

export function setOfflineStatus(text) {
  document.getElementById('offline-status').textContent = text || '';
}

export function setOfflineProgress({ done, total, failed }) {
  const p = document.getElementById('offline-progress');
  p.classList.remove('hidden');
  p.max = total || 1;
  p.value = done;
  setOfflineStatus(`Завантаження: ${done} / ${total}${failed ? ` (помилок: ${failed})` : ''}`);
}

export function hideOfflineProgress() {
  document.getElementById('offline-progress').classList.add('hidden');
}
