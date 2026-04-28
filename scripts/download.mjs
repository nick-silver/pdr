#!/usr/bin/env node
import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = join(ROOT, 'data');
const IMAGES_DIR = join(DATA_DIR, 'images');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const THEMES_URL = 'https://pdr.infotech.gov.ua/tests/themes';
const API = 'https://api.testpdr.com/v1';

async function fetchDemoToken() {
  const res = await fetch(THEMES_URL, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Themes page ${res.status}`);
  const html = await res.text();
  const m = html.match(/user_demo_token":"([^"]+)"/);
  if (!m) throw new Error('user_demo_token not found in themes page HTML');
  return m[1];
}

async function apiGet(path, token) {
  const res = await fetch(API + path, {
    headers: {
      'User-Agent': UA,
      'Accept': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(`GET ${path} → ${res.status}`);
  const j = await res.json();
  if (j.status !== 'success') throw new Error(`GET ${path} → status=${j.status}`);
  return j.data;
}

function stripExplanation(s) {
  if (!s) return '';
  // Remove `#(youtube_url)` markers; keep the rest as-is.
  return s.replace(/#\([^)]*\)/g, '').trim();
}

function buildDb(visible, master) {
  const visibleIds = new Set(visible.map((t) => t.id));

  // Index answers by questionId, sorted by order.
  const answersByQ = new Map();
  for (const a of master.answers) {
    if (!answersByQ.has(a.questionId)) answersByQ.set(a.questionId, []);
    answersByQ.get(a.questionId).push(a);
  }
  for (const list of answersByQ.values()) {
    list.sort((x, y) => (x.order ?? 0) - (y.order ?? 0));
  }

  const questions = {};
  const themeQuestionIds = new Map(); // themeId -> qid[]
  let dropped = 0;

  for (const q of master.questions) {
    if (!visibleIds.has(q.topicId)) continue;
    const rawAnswers = answersByQ.get(q.id) ?? [];
    const answers = rawAnswers.map((a) => ({
      id: a.id,
      text: a.name?.uk ?? '',
      correct: a.correct === 1,
    }));
    const correctCount = answers.filter((a) => a.correct).length;
    if (answers.length < 2 || correctCount < 1) {
      dropped++;
      continue;
    }
    questions[q.id] = {
      themeId: q.topicId,
      text: q.name?.uk ?? '',
      explanation: stripExplanation(q.explanation?.uk ?? ''),
      image: q.picture ? `QNS_${q.id}.jpg` : null,
      answers,
    };
    if (!themeQuestionIds.has(q.topicId)) themeQuestionIds.set(q.topicId, []);
    themeQuestionIds.get(q.topicId).push(q.id);
  }

  const themes = visible
    .map((t) => ({
      id: t.id,
      number: String(t.number),
      name: t.name?.uk ?? '',
      questionIds: themeQuestionIds.get(t.id) ?? [],
    }))
    .sort((a, b) => {
      const an = parseFloat(a.number);
      const bn = parseFloat(b.number);
      return an - bn;
    });

  return {
    db: {
      version: 1,
      generatedAt: new Date().toISOString(),
      themes,
      questions,
    },
    dropped,
  };
}

async function main() {
  console.log('Fetching demo token...');
  const token = await fetchDemoToken();

  console.log('Fetching visible themes...');
  const visible = await apiGet('/user-themes-with-progress', token);
  console.log(`  ${visible.length} visible themes`);

  console.log('Fetching master question dump (this is ~37 MB)...');
  const master = await apiGet('/questions', token);
  console.log(`  topics=${master.topics?.length} questions=${master.questions?.length} answers=${master.answers?.length}`);

  console.log('Building db.json...');
  const { db, dropped } = buildDb(visible, master);
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(join(DATA_DIR, 'db.json'), JSON.stringify(db, null, 2), 'utf8');
  const qCount = Object.keys(db.questions).length;
  console.log(`  themes=${db.themes.length} questions=${qCount} dropped=${dropped}`);
}

main().catch((err) => {
  console.error('FATAL:', err.message);
  process.exit(1);
});
