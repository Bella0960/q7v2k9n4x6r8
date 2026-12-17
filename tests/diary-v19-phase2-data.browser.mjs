import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const PORT = process.env.DIARY_PHASE2_PORT || '4423';
const BASE_URL = process.env.PHASE2_BASE_URL || `http://127.0.0.1:${PORT}`;
const PAGE_URL = `${BASE_URL}/diary/diary-v19-hidden-functions-v4.html`;

let server;
if (!process.env.PHASE2_BASE_URL) {
  server = spawn(process.execPath, [
    'node_modules/vite/bin/vite.js', '--host', '127.0.0.1',
    '--port', PORT, '--strictPort',
  ], { cwd: new URL('../', import.meta.url), stdio: 'ignore' });
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitReady() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const response = await fetch(PAGE_URL);
      if (response.ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`Diary phase2 server did not become ready: ${PAGE_URL}`);
}

async function waitApp(page) {
  await page.waitForFunction(
    () => document.querySelector('script[data-maomao-diary-app]')?.dataset.started === '1',
    null,
    { timeout: 10000 }
  );
  await page.waitForSelector('#p-diary.active', { timeout: 10000 });
}

function readOfficial(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('maomao_diary_entries_v1') || '[]'));
}

function idbPhotoKeys(page, entryId) {
  return page.evaluate((id) => new Promise((resolve, reject) => {
    const request = indexedDB.open('maomao_diary_photo_store_v1', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('photos', 'readonly');
      const store = tx.objectStore('photos');
      const all = store.getAll();
      all.onsuccess = () => {
        db.close();
        resolve((all.result || [])
          .filter(row => String(row.key || '').startsWith(id + '::'))
          .map(row => row.key));
      };
      all.onerror = () => { db.close(); reject(all.error); };
    };
  }), entryId);
}

const browser = await chromium.launch({ headless: true });
try {
  await waitReady();
  const context = await browser.newContext({
    viewport: { width: 412, height: 915 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  const unique = `PHASE2_${Date.now().toString(36)}`;
  await context.addInitScript(() => {
    if (sessionStorage.getItem('diary-phase2-seeded') === '1') return;
    sessionStorage.setItem('diary-phase2-seeded', '1');
    const fixture = [{
      id: 'phase2-existing',
      date: '2026-10-24',
      title: '旧日记必须保留',
      content: '这里有旧正文、标签和角色留言。',
      mood: '平静',
      noteType: '日记',
      tags: ['旧标签'],
      favorite: false,
      pinned: false,
      charComments: [{
        id: 'char-note-existing',
        characterId: 'role-a',
        characterName: 'Aki',
        text: '旧角色留言不能在保存时丢失。',
        createdAt: '2026-10-24T13:00:00.000Z'
      }],
      createdAt: '2026-10-24T12:00:00.000Z',
      updatedAt: '2026-10-24T13:00:00.000Z'
    }];
    localStorage.setItem('maomao_diary_entries_v1', JSON.stringify(fixture));
  });

  await page.goto(PAGE_URL, { waitUntil: 'networkidle' });
  await waitApp(page);
  await page.waitForSelector('.fragment', { timeout: 5000 });
  assert.match(await page.locator('#fragments').innerText(), /旧日记必须保留/);

  // 新建带照片的日记。
  await page.locator('.write-entry').click();
  await page.waitForSelector('#p-diaryCompose.active');
  await page.locator('#diaryTitle').fill(unique);
  await page.locator('#diaryBody').fill('第二阶段真实保存正文。');
  await page.locator('#wordCount').click();
  await page.waitForSelector('#d-pick-photo');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
    'base64'
  );
  await page.locator('#d-photo').setInputFiles({ name: 'pixel.png', mimeType: 'image/png', buffer: png });
  await page.waitForSelector('.d-photos img', { timeout: 8000 });
  await page.locator('#d-details-save').click();
  await page.locator('#p-diaryCompose .nav button.accent').click();
  await page.waitForSelector('#p-diaryTimeline.active');
  assert.match(await page.locator('#diaryHistory').innerText(), new RegExp(unique));

  let official = await readOfficial(page);
  let created = official.find(entry => entry.title === unique);
  assert.ok(created, '新日记必须写入 maomao_diary_entries_v1');
  assert.equal(created.date, await page.evaluate(()=>new Date().toLocaleDateString('sv-SE')));
  assert.deepEqual(created.tags, []);
  assert.equal(created.photoCount, 1);
  assert.equal('photos' in created, false, '照片 dataURL 不应写进文字存储');
  await page.waitForFunction(async (id) => {
    return new Promise(resolve => {
      const request = indexedDB.open('maomao_diary_photo_store_v1', 1);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('photos', 'readonly');
        const get = tx.objectStore('photos').get(id + '::0');
        get.onsuccess = () => { db.close(); resolve(!!get.result?.data); };
        get.onerror = () => { db.close(); resolve(false); };
      };
      request.onerror = () => resolve(false);
    });
  }, created.id, { timeout: 8000 });

  // 刷新后从正式存储和 IndexedDB 恢复。
  await page.reload({ waitUntil: 'networkidle' });
  await waitApp(page);
  await page.waitForSelector('.fragment', { timeout: 5000 });
  assert.match(await page.locator('#fragments').innerText(), new RegExp(unique));
  official = await readOfficial(page);
  assert.ok(official.some(entry => entry.id === 'phase2-existing' && entry.charComments?.length === 1));

  // 收藏状态写回正式存储。
  await page.locator('.fragment', { hasText: unique }).first().click();
  await page.waitForSelector('#p-diaryRead.active');
  await page.locator('#d-record-menu').click();
  await page.waitForSelector('#d-star');
  await page.locator('#d-star').click();
  await page.waitForFunction(() => {
    const entries = JSON.parse(localStorage.getItem('maomao_diary_entries_v1') || '[]');
    const current = entries.find(entry => entry.title?.includes('PHASE2_'));
    return current?.favorite === true;
  }, null, { timeout: 5000 });

  // 删除新建日记，并清理对应照片键。
  const createdId = await page.evaluate(() => {
    const entries = JSON.parse(localStorage.getItem('maomao_diary_entries_v1') || '[]');
    return entries.find(entry => entry.title?.includes('PHASE2_'))?.id;
  });
  await page.locator('#d-del').click();
  await page.waitForSelector('#d-yes');
  await page.locator('#d-yes').click();
  await page.waitForSelector('#p-diaryTimeline.active');
  await page.waitForFunction(() => {
    const entries = JSON.parse(localStorage.getItem('maomao_diary_entries_v1') || '[]');
    return !entries.some(entry => entry.title?.includes('PHASE2_'));
  }, null, { timeout: 5000 });
  await page.waitForFunction(async (id) => {
    const keys = await new Promise(resolve => {
      const request = indexedDB.open('maomao_diary_photo_store_v1', 1);
      request.onsuccess = () => {
        const db = request.result;
        const req = db.transaction('photos', 'readonly').objectStore('photos').getAllKeys();
        req.onsuccess = () => { db.close(); resolve(req.result || []); };
        req.onerror = () => { db.close(); resolve([]); };
      };
      request.onerror = () => resolve([]);
    });
    return !keys.some(key => String(key).startsWith(id + '::'));
  }, createdId, { timeout: 8000 });

  // 第二个浏览器上下文代表独立本机存储，不能读到第一上下文数据。
  const isolated = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const isolatedPage = await isolated.newPage();
  await isolatedPage.goto(PAGE_URL, { waitUntil: 'networkidle' });
  await waitApp(isolatedPage);
  const isolatedEntries = await readOfficial(isolatedPage);
  assert.deepEqual(isolatedEntries, []);
  await isolated.close();

  assert.deepEqual(errors, [], `Diary phase2 页面错误: ${errors.join('\n')}`);
  console.log('Diary phase2 storage/photo/refresh/favorite/delete/isolation passed.');
} finally {
  await browser.close();
  server?.kill();
}
