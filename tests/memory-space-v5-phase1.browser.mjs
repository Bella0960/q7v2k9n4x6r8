import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const PORT = process.env.MEMORY_PHASE1_PORT || '4414';
const BASE_URL = process.env.PHASE1_BASE_URL || `http://127.0.0.1:${PORT}`;
const PAGE_URL = `${BASE_URL}/memory-space/memory-original-plus-v5.html`;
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
  throw new Error(`Memory preview server did not become ready: ${PAGE_URL}`);
}

async function geometry(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const root = document.documentElement;
    const phone = document.querySelector('#phoneTheme');
    const container = document.querySelector('.memory-container');
    const offenders = [];
    const visible = el => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 1 && r.height > 1 && s.display !== 'none' &&
        s.visibility !== 'hidden' && Number(s.opacity) > 0;
    };
    for (const el of document.querySelectorAll('.top-nav *, .avatar-strip *, .mem-block.active .m-head *, .mem-block.active .m-text, .mem-block.active button, #maoIndex:not([hidden]) *, #maoStudio:not([hidden]) *')) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1 || r.left < -1) {
        offenders.push({
          tag: el.tagName, id: el.id || '', cls: String(el.className || '').slice(0, 80),
          text: (el.textContent || '').trim().slice(0, 40),
          left: Math.round(r.left), top: Math.round(r.top),
          right: Math.round(r.right), bottom: Math.round(r.bottom), vw, vh,
        });
      }
    }
    return {
      vw, vh,
      rootScrollWidth: root.scrollWidth,
      rootClientWidth: root.clientWidth,
      containerScrollWidth: container?.scrollWidth || 0,
      containerClientWidth: container?.clientWidth || 0,
      offenders,
      phone: (() => {
        const r = phone.getBoundingClientRect();
        return { left: Math.round(r.left), width: Math.round(r.width), right: Math.round(r.right) };
      })(),
      baseline: getComputedStyle(document.querySelector('.m-head')).alignItems,
    };
  });
}

const browser = await chromium.launch({ headless: true, executablePath:process.env.CHROMIUM_PATH||undefined });
const errors = [];
try {
  await waitReady();

  for (const [width, height] of WIDTHS) {
    const context = await browser.newContext({
      viewport: { width, height }, isMobile: width < 600, hasTouch: width < 600,
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(`${width}x${height}: ${error.message}`));
    await page.addInitScript(()=>{
      localStorage.ai_custom_characters=JSON.stringify([{id:'aki',name:'Aki'},{id:'amber',name:'Amber'}]);
      localStorage.chat_history_aki=JSON.stringify([{text:'first'},{text:'second'}]);
      localStorage.chat_history_amber=JSON.stringify([{text:'third',time:'2026-09-15T12:00:00'}]);
      const episode=(content,episodeAt)=>({content,episode:true,episodeAt,category:'detail',status:'pending'});
      localStorage.chat_memories_aki=JSON.stringify([episode('我们聊了新书，计划周日去图书馆。','2026-09-13T12:00:00'),episode('我们聊到工作，还约了明天一起吃午饭。','2026-09-14T12:00:00')]);
      localStorage.chat_memories_amber=JSON.stringify([episode('今天我们聊了猫，彼此分享了照料心得。','2026-09-15T12:00:00')]);
    });
    await page.goto(PAGE_URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('#phoneTheme .avatar-strip .strip-item', { timeout: 10000 });
    await page.waitForTimeout(450);

    const visual = await page.evaluate(() => ({
      title: getComputedStyle(document.querySelector('.nav-title')).fontFamily,
      date: getComputedStyle(document.querySelector('.m-date')).fontFamily,
      avatarCount: document.querySelectorAll('.avatar-strip .strip-avatar').length,
      titleText: document.querySelector('.nav-title').textContent.trim(),
      names: [...document.querySelectorAll('.strip-name')].map(x => x.textContent.trim()),
    }));
    assert.equal(visual.avatarCount, 2, `${width}: 顶部双头像缺失`);
    assert.match(visual.title, /Courier New|monospace/i, `${width}: 顶部英文标题字体丢失`);
    assert.match(visual.date, /Songti|SimSun|serif/i, `${width}: 记忆日期宋体丢失`);
    assert.deepEqual(visual.names, ['01 / AKI', '02 / AMBER']);

    let g = await geometry(page);
    assert.ok(g.rootScrollWidth <= g.rootClientWidth + 1, `${width}: 根横向滚动 ${JSON.stringify(g)}`);
    assert.ok(g.containerScrollWidth <= g.containerClientWidth + 1, `${width}: 列表横向溢出 ${JSON.stringify(g)}`);
    assert.deepEqual(g.offenders, [], `${width}: 元素越界 ${JSON.stringify(g.offenders.slice(0, 5))}`);
    assert.equal(g.baseline, 'baseline', `${width}: 日期/地点未使用基线对齐`);
    if (width < 600) {
      assert.ok(Math.abs(g.phone.left) <= 1 && g.phone.width >= width - 1, `${width}: 手机未铺满 ${JSON.stringify(g.phone)}`);
    } else {
      assert.ok(g.phone.width <= 421 && g.phone.left > 0, `${width}: 平板布局被拉伸 ${JSON.stringify(g.phone)}`);
    }

    if (width === 412) {
      await page.locator('#block_entry1 .m-head').click();
      await page.waitForFunction(() => {
        const content = document.querySelector('#block_entry1 .m-content');
        return document.querySelector('#block_entry1').classList.contains('active') &&
          content.getBoundingClientRect().height > 40;
      }, null, { timeout: 3000 });

      await page.locator('.mao-index-trigger').click();
      await page.waitForSelector('#maoIndex:not([hidden])');
      await page.locator('#browse > summary').click();
      await page.waitForSelector('#query', { state: 'visible' });
      g = await geometry(page);
      assert.deepEqual(g.offenders, [], `索引层越界 ${JSON.stringify(g.offenders.slice(0, 5))}`);
      await page.locator('.mao-index-trigger').click();
      await page.waitForSelector('#maoIndex', { state: 'hidden' });

      await page.locator('#block_entry0 .mao-record-trigger').click();
      await page.waitForSelector('#maoRecordMenu[open]');
      await page.locator('#maoRecordClose').click();
      await page.waitForSelector('#maoRecordMenu', { state: 'hidden' });

      await page.locator('#phoneTheme > .top-nav .nav-text:last-child').click();
      await page.waitForSelector('#maoStudio:not([hidden]) .studio-heading');
      g = await geometry(page);
      assert.deepEqual(g.offenders, [], `Studio 越界 ${JSON.stringify(g.offenders.slice(0, 5))}`);
      await page.locator('#maoStudioBack').click();
      await page.waitForSelector('#maoStudio', { state: 'hidden' });

      await page.locator('.strip-item').nth(1).click();
      await page.waitForFunction(() => {
        return document.querySelector('.strip-item.active').dataset.role==='amber' &&
          document.querySelector('#memList .m-text').textContent==='今天我们聊了猫，彼此分享了照料心得。';
      });
      assert.match(await page.locator('#memList .m-date').first().innerText(), /09\.15/);

      await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'networkidle' });
      await page.locator('[data-name="记忆"]').click();
      await page.waitForURL(/memory-original-plus-v5\.html/, { timeout: 10000 });
      await page.waitForSelector('#phoneTheme .avatar-strip');
    }

    await context.close();
  }

  assert.deepEqual(errors, [], `Memory 页面脚本错误: ${errors.join('\n')}`);
  console.log(`Memory phase1 responsive/interaction passed: ${WIDTHS.map(([w]) => w).join(', ')}`);
} finally {
  await browser.close();
  server?.kill();
}
