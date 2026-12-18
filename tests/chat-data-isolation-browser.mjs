/**
 * 聊天数据隔离：真实浏览器读写验证（本机优先 msedge，CI 回退内置 chromium）。
 * 覆盖：角色 A/B/全局聊天背景、聊天名片按会话隔离、聊天列表封面与我的主页封面互不覆盖。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml'
};

function startServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const filePath = path.resolve(ROOT, '.' + urlPath);
    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403);
      res.end('forbidden');
      return;
    }
    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      fs.createReadStream(filePath).pipe(res);
    });
  });
  return new Promise((done) => {
    server.listen(0, '127.0.0.1', () => done(server));
  });
}

const image = (label) => 'data:image/png;base64,' + label;

const SEED = {
  ai_custom_characters: JSON.stringify([{id:'iso_A',name:'甲'},{id:'iso_B',name:'乙'}]),
  phone_groups: JSON.stringify([{id:'iso_G',groupName:'测试群',members:['iso_A','iso_B']}]),
  chat_history_iso_G: JSON.stringify([{mid:'group-1',role:'received',memberId:'iso_B',text:'群聊独立消息',time:1}]),
  beauty_chat_global_v1: JSON.stringify({
    v: 1,
    updatedAt: 1,
    vars: { chatBg: 'idb-image:beauty_chat_bg_global' }
  }),
  beauty_chat_bg_global: image('GLOBALIMG'),
  beauty_chat_bg_role_iso_A: image('ROLEAIMG'),
  chat_history_iso_A: JSON.stringify([
    {
      role: 'user',
      type: 'card',
      card: { id: 'card-1', name: '卡片甲', avatar: '' },
      text: '',
      time: 1,
      mid: 'mid-card-1'
    },
    { role: 'received', text: 'A 会话的普通消息', time: 2, mid: 'mid-a-2' }
  ]),
  chat_history_iso_B: JSON.stringify([
    { role: 'received', text: 'B 会话的普通消息', time: 3, mid: 'mid-b-3' }
  ]),
  chat_list_cover_v1: image('CHATCOVER'),
  chat_list_cover_migrated_v1: '1',
  my_home_cover_v1: image('HOMECOVER'),
  my_home_cover_migrated_v1: '1',
  myProfile: JSON.stringify({ nickname: '我', cover: image('PROFILECOVER') })
};

async function waitForStyleValue(page, needle) {
  await page.waitForFunction(
    (value) => {
      const el = document.getElementById('p-chat');
      if (!el) return false;
      return el.style.backgroundImage.indexOf(value) !== -1;
    },
    needle,
    { timeout: 6000 }
  );
}

async function waitForText(page, text, present) {
  await page.waitForFunction(
    (arg) => document.body.innerText.indexOf(arg.text) !== -1 === arg.present,
    { text, present },
    { timeout: 6000, polling: 100 }
  );
}

async function main() {
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch (err) {
    console.error('NOT RUN: Playwright 不可用 ->', err && err.message);
    process.exit(1);
  }

  let browser;
  let browserLabel;
  try {
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    browserLabel = 'msedge';
  } catch (err) {
    browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}) });
    browserLabel = 'bundled-chromium (msedge 不可用，已回退)';
  }
  console.log('[browser]', browserLabel);

  const server = await startServer();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const results = [];

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block'
  });
  await context.addInitScript((seed) => {
    Object.keys(seed).forEach((key) => {
      if (window.localStorage.getItem(key) === null) {
        window.localStorage.setItem(key, seed[key]);
      }
    });
  }, SEED);

  const page = await context.newPage();

  try {
    // 1. 全局聊天背景：无角色配置时 A/B 都显示全局图
    await page.goto(origin + '/chat/v21/r21.html?id=iso_A', { waitUntil: 'domcontentloaded' });
    await waitForStyleValue(page, 'GLOBALIMG');
    results.push('A 会话显示全局聊天背景');

    await page.goto(origin + '/chat/v21/r21.html?id=iso_B', { waitUntil: 'domcontentloaded' });
    await waitForStyleValue(page, 'GLOBALIMG');
    results.push('B 会话显示全局聊天背景');

    // 2. 角色 A 覆盖：A 显示角色图，B 仍显示全局图（不串）
    await page.evaluate(() => {
      localStorage.setItem('beauty_chat_iso_A', JSON.stringify({
        v: 1,
        updatedAt: 2,
        vars: { chatBg: 'idb-image:beauty_chat_bg_role_iso_A' }
      }));
    });
    await page.goto(origin + '/chat/v21/r21.html?id=iso_A', { waitUntil: 'domcontentloaded' });
    await waitForStyleValue(page, 'ROLEAIMG');
    results.push('A 会话优先显示角色专属背景');

    await page.goto(origin + '/chat/v21/r21.html?id=iso_B', { waitUntil: 'domcontentloaded' });
    await waitForStyleValue(page, 'GLOBALIMG');
    results.push('B 会话未被 A 的角色背景覆盖');

    // 3. 名片快照只在所属会话渲染
    await page.goto(origin + '/chat/v21/r21.html?id=iso_A', { waitUntil: 'domcontentloaded' });
    await waitForText(page, '卡片甲', true);
    results.push('A 会话渲染名片快照');

    await page.goto(origin + '/chat/v21/r21.html?id=iso_B', { waitUntil: 'domcontentloaded' });
    await waitForText(page, 'B 会话的普通消息', true);
    assert.equal(await page.evaluate(() => document.body.innerText.includes('卡片甲')), false);
    results.push('B 会话不出现 A 的名片');

    await page.goto(origin+'/chat/v21/r21.html?id=iso_G&type=group');
    await waitForText(page,'群聊独立消息',true);
    await waitForStyleValue(page,'GLOBALIMG');
    assert.equal(await page.locator('#p-chat').innerText().then(t=>/卡片甲|B 会话的普通消息/.test(t)),false);
    assert.equal(await page.evaluate(()=>window.MaoV21Chat.current().type),'group');
    results.push('群聊没有混入单聊消息或专属背景');

    // 4. 聊天列表封面与我的主页封面互不覆盖
    await page.goto(origin + '/chat/v21/home.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => {
        const box = document.getElementById('homeCover');
        return !!box && box.style.backgroundImage.indexOf('CHATCOVER') !== -1;
      },
      undefined, { timeout: 6000 }
    );
    assert.equal(await page.evaluate(() => document.getElementById('homeCover').style.backgroundImage.includes('HOMECOVER')), false);
    results.push('聊天列表显示自己的封面');

    await page.goto(origin + '/chat/v21/r21.html?page=moments', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => {
        const img = document.querySelector('#p-moments .moment-cover>.photo');
        return !!img && img.style.backgroundImage.indexOf('HOMECOVER') !== -1;
      },
      undefined, { timeout: 6000 }
    );
    assert.equal(await page.evaluate(() => document.querySelector('#p-moments .moment-cover>.photo').style.backgroundImage.includes('CHATCOVER')), false);
    results.push('我的主页显示自己的封面');

    // 5. 编辑共享 myProfile.cover 后，两套独立封面保持不变
    await page.evaluate(() => {
      localStorage.setItem('myProfile', JSON.stringify({ nickname: '我', cover: 'data:image/png;base64,PROFILECOVER2' }));
    });
    await page.goto(origin + '/chat/v21/home.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => {
        const box = document.getElementById('homeCover');
        return !!box && box.style.backgroundImage.indexOf('CHATCOVER') !== -1;
      },
      undefined, { timeout: 6000 }
    );
    await page.goto(origin + '/chat/v21/r21.html?page=moments', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => {
        const img = document.querySelector('#p-moments .moment-cover>.photo');
        return !!img && img.style.backgroundImage.indexOf('HOMECOVER') !== -1;
      },
      undefined, { timeout: 6000 }
    );
    results.push('编辑 myProfile.cover 不覆盖两套独立封面');
  } finally {
    await context.close();
    await browser.close();
    await new Promise((done) => server.close(done));
  }

  results.forEach((line) => console.log('PASS -', line));
  console.log('ALL PASS:', results.length);
}

main().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
