import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const PORT = process.env.TUTORIAL_PHASE1_PORT || '4415';
const BASE_URL = process.env.PHASE1_BASE_URL || `http://127.0.0.1:${PORT}`;
const PAGE_URL = `${BASE_URL}/tutorial/tutorial-v19-guide-v4.html`;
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
      if ((await fetch(PAGE_URL)).ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`Tutorial preview server did not become ready: ${PAGE_URL}`);
}

async function geometry(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const root = document.documentElement;
    const phone = document.querySelector('.phone');
    const active = document.querySelector('.page-view.active');
    const offenders = [];
    const visible = el => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 1 && r.height > 1 && s.display !== 'none' &&
        s.visibility !== 'hidden' && Number(s.opacity) > 0;
    };
    const selector = [
      '.scene-header *', '.page-view.active .intro-title',
      '.page-view.active .intro-desc', '.page-view.active .menu-item',
      '.page-view.active .acc-header', '.page-view.active .step-text',
      '.page-view.active .api-explanation', '.guide-footer *',
      '#searchPanel:not([hidden]) *',
    ].join(',');
    for (const el of document.querySelectorAll(selector)) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1 || r.left < -1) {
        offenders.push({
          tag: el.tagName, id: el.id || '', cls: String(el.className || '').slice(0, 80),
          text: (el.textContent || '').trim().slice(0, 48),
          left: Math.round(r.left), top: Math.round(r.top),
          right: Math.round(r.right), bottom: Math.round(r.bottom), vw, vh,
        });
      }
    }
    return {
      vw, vh,
      rootScrollWidth: root.scrollWidth,
      rootClientWidth: root.clientWidth,
      activeScrollWidth: active?.scrollWidth || 0,
      activeClientWidth: active?.clientWidth || 0,
      activeScrollHeight: active?.scrollHeight || 0,
      activeClientHeight: active?.clientHeight || 0,
      offenders,
      phone: (() => {
        const r = phone.getBoundingClientRect();
        return { left: Math.round(r.left), width: Math.round(r.width), right: Math.round(r.right) };
      })(),
      titleFont: getComputedStyle(document.querySelector('.intro-title')).fontFamily,
      bodyFont: getComputedStyle(document.querySelector('.intro-desc')).fontFamily,
      monoFont: getComputedStyle(document.querySelector('.menu-tag')).fontFamily,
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
    });
    await context.addInitScript(() => {
      try { localStorage.setItem('tutorial.snow', 'off'); } catch {}
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(`${width}x${height}: ${error.message}`));
    await page.goto(PAGE_URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('#menuList .menu-item', { timeout: 10000 });
    await page.waitForTimeout(420);

    const visual = await page.evaluate(() => ({
      categories: document.querySelectorAll('#menuList .menu-item').length,
      entries: document.querySelectorAll('.acc-item').length,
      footer: document.querySelector('.guide-footer span').textContent.trim(),
      title: document.querySelector('#index-title').textContent.trim(),
      snowPressed: document.querySelector('#snowToggle').getAttribute('aria-pressed'),
      snowHidden: document.querySelector('#snowCanvas').hidden,
    }));
    assert.equal(visual.categories, 11, `${width}: 分类数量不是 11`);
    assert.equal(visual.entries, 65, `${width}: 内容数量不是 65`);
    assert.equal(visual.footer, 'GUIDE / 11');
    assert.equal(visual.title, '保姆级生存指南');
    assert.equal(visual.snowPressed, 'false');
    assert.equal(visual.snowHidden, true);

    let box = await geometry(page);
    assert.equal(box.rootScrollWidth, box.rootClientWidth, `${width}: 根节点横向溢出`);
    assert.equal(box.activeScrollWidth, box.activeClientWidth, `${width}: 首页内部横向溢出`);
    assert.deepEqual(box.offenders, [], `${width}: 首页元素越界: ${JSON.stringify(box.offenders.slice(0, 3))}`);
    assert.match(box.titleFont, /Songti|Noto Serif|SimSun|serif/i, `${width}: 宋体标题字体丢失`);
    assert.match(box.monoFont, /Courier New|monospace/i, `${width}: Courier New 标签字体丢失`);
    if (width >= 600) {
      assert.ok(box.phone.width <= 420, `${width}: 平板被拉伸成宽网页`);
      assert.ok(box.phone.left > 0, `${width}: 平板居中列左侧异常`);
    } else {
      assert.equal(box.phone.left, 0, `${width}: 手机左侧出现白边`);
      assert.equal(box.phone.width, width, `${width}: 手机宽度未铺满`);
    }

    await page.evaluate(() => {
      const view = document.querySelector('#view-index');
      view.scrollTop = view.scrollHeight;
    });
    await page.waitForTimeout(120);
    const footerBox = await page.evaluate(() => {
      const r = document.querySelector('.guide-footer').getBoundingClientRect();
      return { bottom: Math.round(r.bottom), vh: window.innerHeight };
    });
    assert.ok(footerBox.bottom <= footerBox.vh + 1,
      `${width}: 滚动到底部后操作区被裁切: ${JSON.stringify(footerBox)}`);

    await page.click('[data-target="api"]');
    await page.waitForSelector('#view-api.active', { timeout: 5000 });
    await page.waitForTimeout(420);
    box = await geometry(page);
    assert.equal(box.activeScrollWidth, box.activeClientWidth, `${width}: API 分类横向溢出`);
    assert.deepEqual(box.offenders, [], `${width}: API 页元素越界: ${JSON.stringify(box.offenders.slice(0, 3))}`);
    assert.equal(await page.locator('#view-api .acc-item').count(), 10);
    assert.equal(await page.locator('#view-api .api-explanation').count(), 8);

    await page.click('#searchBtn');
    await page.waitForSelector('#searchPanel:not([hidden])');
    await page.fill('#query', '401');
    await page.waitForTimeout(120);
    box = await geometry(page);
    assert.deepEqual(box.offenders, [], `${width}: 搜索浮层越界: ${JSON.stringify(box.offenders.slice(0, 3))}`);

    await context.close();
  }

  const context = await browser.newContext({
    viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true,
  });
  await context.addInitScript(() => {
    try { localStorage.setItem('tutorial.snow', 'off'); } catch {}
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(`interaction: ${error.message}`));
  await page.goto(PAGE_URL, { waitUntil: 'networkidle' });
  await page.waitForSelector('#menuList .menu-item');

  await page.evaluate(() => document.querySelector('#view-index').scrollTo({ top: 320 }));
  await page.waitForTimeout(120);
  const expectedIndexScroll = await page.evaluate(() => document.querySelector('#view-index').scrollTop);
  await page.click('[data-target="start"]');
  await page.waitForSelector('#view-start.active');
  const categoryScroll = await page.evaluate(() => {
    const view = document.querySelector('#view-start');
    view.scrollTop = 420;
    const before = view.scrollTop;
    document.querySelector('#start-entry-2 .acc-header').click();
    return before;
  });
  await page.waitForTimeout(430);
  const afterToggleScroll = await page.evaluate(() => document.querySelector('#view-start').scrollTop);
  assert.ok(Math.abs(afterToggleScroll - categoryScroll) <= 3,
    `展开后分类滚动位置跳动过大: ${categoryScroll} -> ${afterToggleScroll}`);
  assert.equal(await page.locator('#start-entry-2.active').count(), 1);
  assert.equal((await page.locator('#start-entry-2 .acc-icon').textContent()).trim(), '[ − ]');

  await page.click('#backBtn');
  await page.waitForSelector('#view-index.active');
  await page.waitForTimeout(430);
  const restoredIndexScroll = await page.evaluate(() => document.querySelector('#view-index').scrollTop);
  assert.ok(Math.abs(restoredIndexScroll - expectedIndexScroll) <= 3,
    `返回目录后未保留滚动位置: expected ${expectedIndexScroll}, got ${restoredIndexScroll}`);

  await page.click('[data-target="api"]');
  await page.waitForSelector('#view-api.active');
  await page.click('#searchBtn');
  await page.waitForSelector('#searchPanel:not([hidden])');
  await page.fill('#query', '401');
  await page.waitForTimeout(120);
  await page.click('.search-result');
  await page.waitForSelector('#view-api.active #api-entry-3.active');
  const deepLink = await page.evaluate(() => ({
    panelHidden: document.querySelector('#searchPanel').hidden,
    text: document.querySelector('#api-entry-3 .api-explanation').textContent,
    expanded: document.querySelector('#api-entry-3').classList.contains('active'),
  }));
  assert.equal(deepLink.panelHidden, true);
  assert.equal(deepLink.expanded, true);
  assert.match(deepLink.text, /原因：[\s\S]*解决：/);

  await page.click('#backBtn');
  await page.waitForSelector('#view-index.active');
  await page.click('#snowToggle');
  assert.equal(await page.getAttribute('#snowToggle', 'aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => localStorage.getItem('tutorial.snow')), 'on');
  await page.click('#snowToggle');
  assert.equal(await page.getAttribute('#snowToggle', 'aria-pressed'), 'false');
  assert.equal(await page.evaluate(() => localStorage.getItem('tutorial.snow')), 'off');
  assert.equal(await page.evaluate(() => document.querySelector('#snowCanvas').hidden), true);
  assert.equal(await page.evaluate(() => document.querySelector('#snowPileCanvas').hidden), true);

  assert.equal(await page.getAttribute('#headerTag', 'data-home-action'), 'true');
  await page.click('#headerTag');
  await page.waitForURL('**/index.html', { timeout: 5000 });

  const desktopPage = await context.newPage();
  desktopPage.on('pageerror', error => errors.push(`desktop-entry: ${error.message}`));
  await desktopPage.goto(`${BASE_URL}/index.html`, { waitUntil: 'networkidle' });
  await desktopPage.click('[data-drag="app_tutorial"]');
  await desktopPage.waitForURL('**/tutorial/tutorial-v19-guide-v4.html', { timeout: 5000 });
  await desktopPage.waitForSelector('#menuList .menu-item');

  assert.deepEqual(errors, [], `浏览器页面错误: ${errors.join('\n')}`);
  console.log('Tutorial V4 phase1 responsive/interaction passed: 8 viewports + desktop entry/search/accordion/scroll/snow/home.');
} finally {
  await browser.close();
  if (server) server.kill();
}
