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

async function main() {
  console.log('Fetching demo token...');
  const token = await fetchDemoToken();

  console.log('Fetching visible themes...');
  const visible = await apiGet('/user-themes-with-progress', token);
  console.log(`  ${visible.length} visible themes`);

  console.log('Fetching master question dump (this is ~37 MB)...');
  const master = await apiGet('/questions', token);
  console.log(`  topics=${master.topics?.length} questions=${master.questions?.length} answers=${master.answers?.length}`);
}

main().catch((err) => {
  console.error('FATAL:', err.message);
  process.exit(1);
});
