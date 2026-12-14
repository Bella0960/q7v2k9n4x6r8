/**
 * 第七阶段 · 角色「可联系时段」注入块视觉留档
 *
 * 目的：把第六阶段注入的未签收 UI 单独截取，连同 HTML/CSS 与度量数据交所有者/GPT 审阅。
 * 不修改任何界面，只读截图。
 * 用法：BASE_URL=http://127.0.0.1:5177 node visual-proof/_capture-role-schedule-ui.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'visual-proof', '_v9-proof');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';
const report = { base: BASE, shots: [], block: null, geometry: null, fail: [], verdict: 'PASS' };

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'zh-CN', deviceScaleFactor: 2 });
await ctx.addInitScript(() => {
  try {
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'r1', name: '沈青禾' }, { id: 'r2', name: '周叙' }]));
    localStorage.setItem('cloud_device_v1', JSON.stringify({ deviceId: 'dev-ui-review', secret: 'secret-ui-review' }));
  } catch (e) {}
});
await ctx.route('**/api/accounts/me', r => r.fulfill({
  status: 200, contentType: 'application/json',
  body: JSON.stringify({ ok: true, account: { id: 'MAO-UIREVIEW0001', role: 'user', status: 'active' } })
}));
await ctx.route('**/api/characters/*/schedule', async route => {
  const req = route.request();
  const id = decodeURIComponent(new URL(req.url()).pathname.split('/')[3] || '');
  if (req.method() === 'PUT') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  const payload = id === 'r1'
    ? { ok: true, configured: true, timeZone: 'Asia/Shanghai', schedule: { active: [{ start: '09:00', end: '22:00' }], busy: [], asleep: [{ start: '23:00', end: '07:00' }], away: false } }
    : { ok: true, configured: false };
  return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
});

const page = await ctx.newPage();
await page.goto(BASE + '/settings/settings.html', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(900);
await page.locator('.lp-item[data-idx="8"]').click({ timeout: 8000 });
await page.waitForSelector('#sub-role-chat-preferences', { timeout: 8000, state: 'attached' });
await page.locator('#sub-role-chat-preferences').evaluate(el => { el.classList.add('active'); el.removeAttribute('inert'); });
await page.waitForSelector('#roleScheduleBlock', { timeout: 8000, state: 'attached' });
await page.waitForTimeout(1200); // 等子页滑入过渡结束，避免截到过渡中位置

// 1) 默认收起
await page.screenshot({ path: path.join(OUT, 'role-schedule-collapsed.png'), fullPage: false });
report.shots.push('role-schedule-collapsed.png');

// 2) 展开（r1 已回填）
await page.locator('#roleScheduleBlock').evaluate(el => { el.open = true; el.scrollIntoView({ block: 'center' }); });
await page.waitForTimeout(900);
await page.screenshot({ path: path.join(OUT, 'role-schedule-expanded.png'), fullPage: false });
report.shots.push('role-schedule-expanded.png');

// 3) 折叠块局部
const block = page.locator('#roleScheduleBlock');
await block.screenshot({ path: path.join(OUT, 'role-schedule-block.png') });
report.shots.push('role-schedule-block.png');

// 结构化留档：HTML / CSS / 关键度量
report.block = await page.evaluate(() => {
  const el = document.getElementById('roleScheduleBlock');
  const style = document.getElementById('roleScheduleStyle');
  const cs = getComputedStyle(el);
  const summary = el.querySelector('summary');
  const input = el.querySelector('input');
  const scs = summary ? getComputedStyle(summary) : null;
  const ics = input ? getComputedStyle(input) : null;
  const r = el.getBoundingClientRect();
  return {
    outerHTML: el.outerHTML,
    css: style ? style.textContent : '',
    geometry: {
      width: Math.round(r.width), height: Math.round(r.height),
      fontFamily: cs.fontFamily, fontSize: cs.fontSize, color: cs.color,
      background: cs.backgroundColor, border: cs.border,
      summaryFontSize: scs && scs.fontSize, summaryLetterSpacing: scs && scs.letterSpacing,
      inputFontSize: ics && ics.fontSize, inputBorder: ics && ics.border
    }
  };
});
report.geometry = report.block.geometry;

// 4) 375 宽度适配
const ctx2 = await browser.newContext({ viewport: { width: 375, height: 812 }, serviceWorkers: 'block', locale: 'zh-CN', deviceScaleFactor: 2 });
await ctx2.addInitScript(() => {
  try {
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'r1', name: '沈青禾' }]));
    localStorage.setItem('cloud_device_v1', JSON.stringify({ deviceId: 'dev-ui-review', secret: 'secret-ui-review' }));
  } catch (e) {}
});
await ctx2.route('**/api/accounts/me', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"account":{"id":"MAO-UIREVIEW0001","role":"user","status":"active"}}' }));
await ctx2.route('**/api/characters/*/schedule', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"configured":false}' }));
const p2 = await ctx2.newPage();
await p2.goto(BASE + '/settings/settings.html', { waitUntil: 'domcontentloaded' });
await p2.waitForTimeout(900);
await p2.locator('.lp-item[data-idx="8"]').click({ timeout: 8000 });
await p2.waitForSelector('#sub-role-chat-preferences', { timeout: 8000, state: 'attached' });
await p2.locator('#sub-role-chat-preferences').evaluate(el => { el.classList.add('active'); el.removeAttribute('inert'); });
await p2.waitForSelector('#roleScheduleBlock', { timeout: 8000, state: 'attached' });
await p2.waitForTimeout(1200);
await p2.locator('#roleScheduleBlock').evaluate(el => { el.open = true; el.scrollIntoView({ block: 'center' }); });
await p2.waitForTimeout(700);
await p2.screenshot({ path: path.join(OUT, 'role-schedule-page-375.png') });
report.shots.push('role-schedule-page-375.png');
const overflow = await p2.evaluate(() => {
  const el = document.getElementById('roleScheduleBlock');
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.x), right: Math.round(r.right), vw: window.innerWidth, overflowX: document.documentElement.scrollWidth > window.innerWidth };
});
report.viewport375 = overflow;
if (overflow.right > overflow.vw + 1 || overflow.overflowX) report.fail.push('375 宽度下折叠块横向溢出');

if (!report.block || !report.block.outerHTML) report.fail.push('未取到注入块 HTML');
report.verdict = report.fail.length ? 'FAIL' : 'PASS';
fs.writeFileSync(path.join(OUT, 'role-schedule-ui.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ verdict: report.verdict, shots: report.shots, geometry: report.geometry, viewport375: report.viewport375, fail: report.fail }, null, 2));
await browser.close();