import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const WIDTHS = [360, 375, 390, 393, 412, 430, 600, 768];
const server = await startPwaBuiltServer();
const browser = await chromium.launch();
const errors = [];

try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block'
  });
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === server.origin) route.continue();
    else route.abort();
  });

  await page.addInitScript(() => {
    if (sessionStorage.getItem('qa-novel-workshop-seeded')) return;
    sessionStorage.setItem('qa-novel-workshop-seeded', '1');
    localStorage.clear();
    localStorage.setItem('maomao_novel_author_v1', JSON.stringify({
      activeId: 'w1',
      works: [{
        id: 'w1',
        title: '雾雨山庄测试稿',
        genre: '悬疑',
        status: '连载中',
        updated: 1000,
        chapters: [{
          id: 'c1',
          title: '第一章',
          body: '最初的正文',
          updated: 1000
        }],
        notes: [{
          id: 'n1',
          type: '读者',
          reader: '读者甲',
          text: '这一章的悬念很自然。',
          at: 1001
        }]
      }]
    }));
  });

  await page.goto(`${server.origin}/novel/workshop.html`);
  await page.waitForSelector('.page-library.active .book-item');
  assert.match(await page.locator('.page-library .book-title').first().innerText(), /雾雨山庄测试稿/);

  for (const target of ['studio', 'readers', 'author', 'library']) {
    await page.locator(`.global-nav [data-target="${target}"]`).tap();
    await page.waitForSelector(`.page-${target}.active`);
    assert.equal(await page.locator(`.global-nav [data-target="${target}"]`).getAttribute('aria-current'), 'page');
  }

  await page.locator('.page-library .book-item').first().tap();
  await page.waitForSelector('.page-studio.active');
  await page.waitForFunction(() => document.querySelector('.page-studio.active #scrollArea')?.dataset.chapterId === 'c1');

  const editor = page.locator('.page-studio #scrollArea .text-content').first();
  await editor.evaluate(element => {
    element.replaceChildren();
    element.textContent = '第三轮自动保存后的第一章正文。';
    element.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });
  await page.waitForTimeout(900);

  await page.locator('.page-studio .chapter-tag').tap();
  await page.waitForSelector('.novel-modal-shade.open [data-add-chapter]');
  await page.locator('[data-add-chapter]').tap();
  await page.waitForFunction(() => {
    const area = document.querySelector('.page-studio #scrollArea');
    return area?.dataset.chapterId && area.dataset.chapterId !== 'c1';
  });
  const secondChapterId = await page.locator('.page-studio #scrollArea').getAttribute('data-chapter-id');
  const secondEditor = page.locator('.page-studio #scrollArea .text-content').first();
  await secondEditor.evaluate(element => {
    element.replaceChildren();
    element.textContent = '新增第二章并自动保存。';
    element.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });
  await page.waitForTimeout(900);

  await page.reload();
  await page.waitForSelector('.page-library.active .book-item');
  await page.locator('.page-library .book-item').first().tap();
  await page.waitForSelector('.page-studio.active');
  await page.waitForFunction(chapterId => document.querySelector('.page-studio.active #scrollArea')?.dataset.chapterId === chapterId, secondChapterId);
  assert.match(await page.locator('.page-studio #scrollArea').innerText(), /新增第二章并自动保存/);

  await page.locator('.page-studio .chapter-tag').tap();
  await page.waitForSelector('.novel-modal-shade.open [data-open-chapter="c1"]');
  assert.equal(await page.locator('[data-open-chapter]').count(), 2);
  await page.locator('[data-modal-ok]').tap();

  await page.locator('.global-nav [data-target="readers"]').tap();
  await page.waitForSelector('.page-readers.active');
  await page.locator('.page-readers .header-status .clickable-text').tap();
  await page.waitForSelector('.novel-modal-shade.open [data-rreply]');
  assert.match(await page.locator('.novel-modal-body').innerText(), /这一章的悬念很自然/);
  await page.locator('[data-rreply]').tap();
  await page.waitForSelector('[data-rreply] >> text=REPLIED');
  await page.locator('[data-modal-ok]').tap();

  await page.reload();
  await page.waitForSelector('.page-library.active');
  await page.locator('.global-nav [data-target="readers"]').tap();
  await page.locator('.page-readers .header-status .clickable-text').tap();
  await page.waitForSelector('[data-rreply] >> text=REPLIED');
  await page.locator('[data-modal-ok]').tap();

  await page.locator('.global-nav [data-target="studio"]').tap();
  await page.waitForSelector('.page-studio.active');
  await page.locator('[data-export-manuscript]').tap();
  await page.waitForSelector('[data-safe-export]');
  await page.waitForSelector('[data-safe-history]');
  await page.locator('[data-modal-ok]').tap();

  for (const width of WIDTHS) {
    const height = width >= 600 ? 1024 : 844;
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(120);
    const overflow = await page.evaluate(() => ({
      document: document.documentElement.scrollWidth - innerWidth,
      body: document.body.scrollWidth - innerWidth
    }));
    assert.ok(overflow.document <= 1 && overflow.body <= 1, `${width}px overflow: ${JSON.stringify(overflow)}`);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.global-nav [data-target="library"]').tap();
  await page.waitForSelector('.page-library.active');
  await page.locator('#novelDesktopReturn').tap();
  await page.waitForURL(url => url.pathname === '/index.html' || url.pathname === '/');

  assert.deepEqual(errors, []);
  console.log('PASS novel workshop tabs, autosave, chapters, readers, safety, widths and desktop return');
} finally {
  await browser.close();
  await server.close();
}
