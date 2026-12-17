import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(resolve(root, path), 'utf8');

const index = read('index.html');
const manifest = JSON.parse(read('manifest.json'));
const sw = read('sw.js');
const viteConfig = read('vite.config.js');
const legacyGuide = read('tutorial/tutorial.js');

const routes = {
  diary: 'diary/diary-v19-hidden-functions-v4.html',
  memory: 'memory-space/memory-original-plus-v5.html',
  tutorial: 'tutorial/tutorial-v19-guide-v4.html',
};

test('desktop tiles route to the confirmed candidate pages', () => {
  for (const [id, route] of Object.entries(routes)) {
    assert.match(index, new RegExp(`data-href="${route.replaceAll('/', '\\/')}"[^>]*data-drag="app_${id}"`));
    assert.ok(existsSync(resolve(root, route)), `missing candidate page: ${route}`);
  }
});

test('PWA shortcut and app shell do not explicitly launch retired visuals', () => {
  const diaryShortcut = manifest.shortcuts.find(item => item.name === '日记');
  assert.equal(diaryShortcut?.url, `./${routes.diary}`);
  assert.equal(manifest.shortcuts.some(item => item.url.includes('tutorial/tutorial.html')), false);
  assert.equal(manifest.shortcuts.some(item => item.url.includes('worldbook/memory/memory.html')), false);

  assert.match(sw, /const CACHE_NAME = 'phone-app-pwa-v208'/);
  for (const route of Object.values(routes)) {
    assert.ok(sw.includes(`'./${route}'`), `new route missing from APP_SHELL: ${route}`);
  }
  for (const retired of [
    "'./tutorial/tutorial.html'",
    "'./diary/diary.html'",
    "'./worldbook/memory/memory.html'",
  ]) {
    assert.ok(!sw.includes(retired), `retired route remains explicitly precached: ${retired}`);
  }
});

test('production PWA manifest excludes retired entry pages while retaining their files', () => {
  assert.match(viteConfig, /const retiredPrecachePages = new Set\(\[[\s\S]*tutorial\/tutorial\.html[\s\S]*diary\/diary\.html[\s\S]*worldbook\/memory\/memory\.html[\s\S]*\]\)/);
  assert.match(viteConfig, /!retiredPrecachePages\.has\(page \+ '\.html'\)/);

  for (const retired of [
    'tutorial/tutorial.html',
    'diary/diary.html',
    'worldbook/memory/memory.html',
  ]) {
    assert.ok(existsSync(resolve(root, retired)), `retired compatibility file was deleted: ${retired}`);
  }
});

test('legacy guide deep links also forward to current candidate routes', () => {
  assert.ok(legacyGuide.includes(`href:'../${routes.tutorial}'`));
  assert.ok(legacyGuide.includes(`href:'../${routes.diary}'`));
  assert.ok(legacyGuide.includes(`href:'../${routes.memory}'`));
  assert.ok(legacyGuide.includes(`'${routes.tutorial}'`));
  assert.ok(legacyGuide.includes(`'${routes.diary}'`));
  assert.ok(legacyGuide.includes(`'${routes.memory}'`));
});
