import assert from 'node:assert/strict';
/**
 * 线上 V19 截图取证：会话列表 + 私聊详情，375、390、430 与 1280 四视口。
 * 只使用合成角色与消息，不读取任何真实用户数据。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = 5181;
const OUT = process.env.OUT || '/tmp/mao-v19-online-shots';
fs.mkdirSync(OUT, { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(PORT, r));
const BASE = `http://127.0.0.1:${PORT}`;

const ROLE = 'shot-role';
const msgs = [
  { mid: 'm1', role: 'user', text: '今天下班有点晚，你吃过了吗？', time: Date.now() - 3600e3 },
  { mid: 'm2', role: 'assistant', text: '还没，等你一起。我把汤又热了一遍，火关小了。', time: Date.now() - 3500e3 },
  { mid: 'm3', role: 'assistant', text: '路上风大，围巾记得围上。', time: Date.now() - 3400e3 },
  { mid: 'm4', role: 'user', text: '好，我快到了。', time: Date.now() - 3300e3 },
  { mid: 'm5', role: 'assistant', text: '嗯，我在窗边看着楼下。', time: Date.now() - 3200e3 }
];

const browser = await chromium.launch();
for (const vp of [{ n: '375x812', w: 375, h: 812 }, { n: '430x932', w: 430, h: 932 }, { n: '390x844', w: 390, h: 844 }, { n: '1280x800', w: 1280, h: 800 }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: 2, isMobile: vp.w < 500, hasTouch: vp.w < 500, serviceWorkers: 'block' });
  await ctx.addInitScript(({ roleId, history }) => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: roleId, name: '林深', persona: '截图用合成角色。', avatar: '' }]));
    localStorage.setItem('phone_current_contact', roleId);
    localStorage.setItem('chat_history_' + roleId, JSON.stringify(history));
    localStorage.setItem('myProfile', JSON.stringify({ name: '我', avatar: '', bio: '' }));
    localStorage.setItem('phone_data_v2', JSON.stringify({}));
  }, { roleId: ROLE, history: msgs });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('requestfailed', r => errors.push(r.url() + ' ' + r.failure()?.errorText));
  page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
  page.on('pageerror', e => errors.push(String(e).slice(0, 160)));
  await page.route(/\/api\/|chat\/completions|openai|deepseek/i, r => r.abort());

  // Synthetic signed-out account. Unexpected API and model traffic still fails.
  await page.route('**/api/accounts/me', r => r.fulfill({ json: { account: null, authenticated: false } }));
  await page.goto(`${BASE}/chat/chat/chat.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  await page.getByText('林深', { exact: true }).first().waitFor();
  await page.screenshot({ path: `${OUT}/chat-list-${vp.n}.png` });

  await page.goto(`${BASE}/chat/chat/chat-detail.html?id=${ROLE}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/chat-detail-${vp.n}.png` });

  // 长按菜单（V19 中置浮层 + 独立撤回入口）
  const row = page.locator('.msg-row.received, .msg-row.sent').last();
  const box = await row.boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/chat-menu-${vp.n}.png` });
  const menu = await page.evaluate(() => {
    const list = document.getElementById('msgSheetList');
    return list ? Array.from(list.querySelectorAll('.msg-sheet-item span')).map(s => s.textContent.trim()) : [];
  });
  assert.ok(menu.includes('撤回'), JSON.stringify(menu));
  assert.ok(await page.locator('#msgSheetList').isVisible());
  console.log(vp.n, 'menu:', JSON.stringify(menu), 'errors:', errors.length);
  assert.deepEqual(errors, []);
  await ctx.close();
}
await browser.close();
server.close();
