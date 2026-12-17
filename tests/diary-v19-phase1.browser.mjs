import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const PORT = process.env.DIARY_PHASE1_PORT || '4413';
const BASE_URL = process.env.PHASE1_BASE_URL || `http://127.0.0.1:${PORT}`;
const PAGE_URL = `${BASE_URL}/diary/diary-v19-hidden-functions-v4.html`;
const WIDTHS = [
  [360, 740], [375, 812], [390, 844], [393, 852],
  [412, 915], [430, 932], [600, 960], [768, 1024],
];

let server;
if (!process.env.PHASE1_BASE_URL) {
  server = spawn(process.execPath, [
    'node_modules/vite/bin/vite.js', '--host', '127.0.0.1',
    '--port', PORT, '--strictPort',
  ], { cwd: new URL('../', import.meta.url), stdio: 'ignore' });
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitReady() {
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(PAGE_URL);
      if (response.ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`Diary preview server did not become ready: ${PAGE_URL}`);
}

async function geometry(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const root = document.documentElement;
    const activePage = document.querySelector('.page.active');
    const offenders = [];
    const visible = el => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 1 && rect.height > 1 &&
        style.display !== 'none' && style.visibility !== 'hidden' &&
        Number(style.opacity) > 0;
    };
    for (const el of document.querySelectorAll('.page.active button, .page.active input, .page.active textarea, .page.active img, .page.active .bigdate, .page.active .quote, .page.active .write-entry, .overlay.active .overlay-content')) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1 || r.left < -1 || r.bottom > vh + 1 || r.top < -1) {
        offenders.push({
          tag: el.tagName, id: el.id || '', cls: String(el.className || '').slice(0, 80),
          left: Math.round(r.left), top: Math.round(r.top),
          right: Math.round(r.right), bottom: Math.round(r.bottom), vw, vh,
        });
      }
    }
    const horizontalScrollers = [];
    for (const el of document.querySelectorAll('.page.active .scroll, .page.active .diary-home, #diary-panel')) {
      if (el.scrollWidth > el.clientWidth + 1) {
        horizontalScrollers.push({ id: el.id || '', cls: String(el.className).slice(0, 80), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth });
      }
    }
    const write = document.querySelector('#p-diary.active .write-entry')?.getBoundingClientRect();
    const phone = document.querySelector('.phone')?.getBoundingClientRect();
    return {
      vw, vh,
      rootScrollWidth: root.scrollWidth,
      rootClientWidth: root.clientWidth,
      pageScrollWidth: activePage?.scrollWidth || 0,
      pageClientWidth: activePage?.clientWidth || 0,
      offenders,
      horizontalScrollers,
      write: write ? { bottom: Math.round(write.bottom), top: Math.round(write.top) } : null,
      phone: phone ? { left: Math.round(phone.left), width: Math.round(phone.width), right: Math.round(phone.right) } : null,
    };
  });
}

const browser = await chromium.launch({ headless: true });
const errors = [];
try {
  await waitReady();

  for (const [width, height] of WIDTHS) {
    const context = await browser.newContext({
      viewport: { width, height }, isMobile: width < 600, hasTouch: width < 600,
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(`${width}x${height}: ${error.message}`));
    await context.addInitScript(() => {
      const fixture = [{
        id: 'phase1-existing',
        date: '2026-10-24',
        title: '静寂观测站',
        content: '窗外有雪，观测站的灯还亮着。',
        mood: '平静',
        noteType: '日记',
        tags: ['雪', '观测站'],
        favorite: false,
        pinned: false,
        charComments: [],
        createdAt: '2026-10-24T21:30:00.000Z',
        updatedAt: '2026-10-24T21:30:00.000Z'
      }];
      localStorage.setItem('maomao_diary_entries_v1', JSON.stringify(fixture));
    });
    await page.addInitScript(()=>{
      if(!localStorage.maomao_diary_entries_v1) localStorage.maomao_diary_entries_v1=JSON.stringify([{id:'day',date:'2026-10-24',content:'观测站'}]);
    });
    await page.goto(PAGE_URL, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelector('script[data-maomao-diary-app]')?.dataset.started === '1', null, { timeout: 10000 });
    await page.waitForSelector('#p-diary.active', { timeout: 10000 });

    const visual = await page.evaluate(() => {
      const bigDate = document.querySelector('.bigdate');
      const quote = document.querySelector('#p-diary.active .quote');
      const bg = document.querySelector('#p-diary .diary-bg');
      const lang = document.querySelector('[data-zh-toggle]');
      return {
        dateFont: getComputedStyle(bigDate).fontFamily,
        quoteFont: getComputedStyle(quote).fontFamily,
        background: getComputedStyle(bg).backgroundImage,
        lang: lang?.textContent.trim(),
      };
    });
    assert.match(visual.dateFont, /Songti|Noto Serif|SimSun|serif/i, `${width}: 宋体体系丢失`);
    assert.match(visual.background, /url\(/i, `${width}: 雪景背景变量丢失`);
    assert.ok(visual.lang, `${width}: 日记语言切换入口缺失`);

    let g = await geometry(page);
    assert.ok(g.rootScrollWidth <= g.rootClientWidth + 1, `${width}: 根节点横向滚动 ${JSON.stringify(g)}`);
    assert.equal(g.pageScrollWidth <= g.pageClientWidth + 1, true, `${width}: 页面横向溢出 ${JSON.stringify(g)}`);
    assert.deepEqual(g.offenders, [], `${width}: 关键元素越界 ${JSON.stringify(g.offenders)}`);
    assert.deepEqual(g.horizontalScrollers, [], `${width}: 内部容器横向滚动 ${JSON.stringify(g.horizontalScrollers)}`);
    if (g.write) assert.ok(g.write.bottom <= height + 1, `${width}: 新建入口被底部裁切 ${JSON.stringify(g.write)}`);
    if (width >= 600) {
      assert.ok(g.phone.width <= (width === 600 ? 461 : 501), `${width}: 平板被拉伸 ${JSON.stringify(g.phone)}`);
      assert.ok(g.phone.left > 0, `${width}: 平板内容未保留居中边距`);
    } else {
      assert.ok(Math.abs(g.phone.left) <= 1 && g.phone.width >= width - 1, `${width}: 手机壳未铺满 ${JSON.stringify(g.phone)}`);
    }

    await page.locator('.bigdate').click();
    await page.waitForSelector('#diary-layer.open .d-cal', { timeout: 5000 });
    g = await geometry(page);
    assert.deepEqual(g.offenders, [], `${width} 日历浮层越界 ${JSON.stringify(g.offenders)}`);
    await page.locator('#diary-layer [data-close]').click();
    await page.waitForSelector('#diary-layer:not(.open)');

    if (width === 412) {
      await page.locator('[data-zh-toggle]').click();
      assert.equal(await page.locator('[data-zh-toggle]').getAttribute('aria-pressed'), 'true');
      assert.match(await page.locator('#p-diary.active .quote').innerText(), /雪|声音|静/i);

      await page.locator('#p-diary.active .quote .sub').click();
      await page.waitForSelector('#d-query', { timeout: 5000 });
      await page.locator('#d-query').fill('观测站');
      await page.locator('#d-filter-save').click();
      await page.waitForSelector('#p-diaryTimeline.active');
      assert.match(await page.locator('#p-diaryTimeline').innerText(), /观测站|ARCHIVE|日记/i);
      await page.goto(PAGE_URL);
      await page.waitForSelector('#p-diary.active');

      await page.locator('#p-diary.active .fragment').first().click();
      await page.waitForSelector('#p-diaryRead.active');
      await page.locator('#d-reader-notes-shortcut').click();
      await page.waitForSelector('.d-annotation');
      await page.locator('#d-role-comment').click();
      await page.waitForFunction(() => /CHAR \/ NOTES|角色留言/.test(document.querySelector('#diary-panel')?.innerText || ''));
      await page.locator('#diary-layer [data-close]').click();

      await page.locator('#p-diaryRead .nav button').first().click();
      await page.waitForSelector('#p-diary.active');
      await page.locator('.write-entry').click();
      await page.waitForSelector('#p-diaryCompose.active');
      await page.locator('#wordCount').click();
      await page.waitForSelector('#d-pick-photo');
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=', 'base64');
      await page.locator('#d-photo').setInputFiles({ name: 'pixel.png', mimeType: 'image/png', buffer: png });
      await page.waitForSelector('.d-photos img', { timeout: 8000 });
      assert.ok(await page.locator('.d-photos img').count() >= 1, '写作页隐藏照片入口未能生成预览');

      await page.locator('#diaryBody').fill('键盘适配检查');
      await page.locator('#diaryBody').focus();
      assert.equal(await page.evaluate(() => document.documentElement.classList.contains('mao-keyboard-open')), true);
      await page.locator('#diaryTitle').focus();
      assert.equal(await page.evaluate(() => document.documentElement.classList.contains('mao-keyboard-open')), true);
    }

    await context.close();
  }

  assert.deepEqual(errors, [], `Diary 页面存在脚本错误: ${errors.join('\n')}`);
  console.log(`Diary phase1 responsive/interaction passed: ${WIDTHS.map(([w]) => w).join(', ')}`);
} finally {
  await browser.close();
  server?.kill();
}
