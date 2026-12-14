/**
 * 第六阶段 · V9 角色可联系时段真实接入验收
 *
 * 验证桥接在 V9「角色聊天偏好」子页注入的作息块：
 *   - 打开子页触发真实 GET /api/characters/{id}/schedule 并回填
 *   - 切换角色 → 按角色隔离读取
 *   - 保存 → PUT body 结构（active/busy/asleep/away + timeZone）
 *   - 跨午夜窗口可通过；非法时间与必填缺失在前端被拦
 * 用法：node visual-proof/_verify-v9-role-schedule.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'visual-proof', '_v9-proof');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';

const calls = { get: [], put: [] };
const report = { base: BASE, steps: {}, verdict: 'PASS', fail: [] };

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'zh-CN' });
await ctx.addInitScript(() => {
  try {
    localStorage.setItem('ai_custom_characters', JSON.stringify([
      { id: 'r1', name: '角色一' }, { id: 'r2', name: '角色二' }
    ]));
    localStorage.setItem('cloud_device_v1', JSON.stringify({ deviceId: 'dev-verify-1', secret: 'secret-verify-1' }));
  } catch (e) {}
});
await ctx.route('**/api/accounts/me', r => r.fulfill({
  status: 200, contentType: 'application/json',
  body: JSON.stringify({ ok: true, account: { id: 'MAO-VERIFY000001', role: 'user', status: 'active' } })
}));
await ctx.route('**/api/characters/*/schedule', async route => {
  const req = route.request();
  const id = decodeURIComponent(new URL(req.url()).pathname.split('/')[3] || '');
  if (req.method() === 'PUT') {
    calls.put.push({ id, body: JSON.parse(req.postData() || '{}') });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  }
  calls.get.push({ id });
  const payload = id === 'r1'
    ? { ok: true, configured: true, timeZone: 'Asia/Shanghai', schedule: { active: [{ start: '09:00', end: '22:00' }], busy: [], asleep: [{ start: '23:00', end: '07:00' }], away: false } }
    : { ok: true, configured: false };
  return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
});

const page = await ctx.newPage();
await page.goto(BASE + '/settings/settings.html', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(800);

await page.locator('.lp-item[data-idx="8"]').click({ timeout: 8000 });
await page.waitForSelector('#sub-role-chat-preferences', { timeout: 8000, state: 'attached' });
await page.locator('#sub-role-chat-preferences').evaluate(el => { el.classList.add('active'); el.removeAttribute('inert'); });
await page.waitForSelector('#rsRole', { timeout: 8000, state: 'attached' });
await page.locator('#roleScheduleBlock').evaluate(el => { el.open = true; });
await page.waitForTimeout(800);

const injected = {
  blockExists: await page.locator('#roleScheduleBlock').count() > 0,
  roleCount: await page.locator('#rsRole option').count(),
  roles: await page.locator('#rsRole option').evaluateAll(opts => opts.map(o => o.value))
};
report.steps.injected = injected;
if (!injected.blockExists) report.fail.push('作息折叠块未注入');
if (injected.roleCount < 2) report.fail.push('真实角色未填入作息角色选择');

// r1 回填
report.steps.r1 = {
  state: await page.locator('#rsState').textContent(),
  tz: await page.locator('#rsTimeZone').inputValue(),
  activeStart: await page.locator('#rsActiveStart').inputValue(),
  activeEnd: await page.locator('#rsActiveEnd').inputValue(),
  asleepStart: await page.locator('#rsAsleepStart').inputValue(),
  asleepEnd: await page.locator('#rsAsleepEnd').inputValue()
};
if (report.steps.r1.tz !== 'Asia/Shanghai' || report.steps.r1.activeStart !== '09:00') {
  report.fail.push('r1 作息未按 GET 回填');
}

// 切到 r2 → 隔离读取
await page.selectOption('#rsRole', 'r2');
await page.waitForTimeout(700);
report.steps.r2 = {
  state: await page.locator('#rsState').textContent(),
  activeStart: await page.locator('#rsActiveStart').inputValue(),
  activeEnd: await page.locator('#rsActiveEnd').inputValue()
};
if (report.steps.r2.activeStart !== '') report.fail.push('r2 未按角色隔离读取（仍残留 r1 的值）');

// r2 填跨午夜窗口并保存
await page.locator('#rsActiveStart').fill('22:00');
await page.locator('#rsActiveEnd').fill('06:00');
await page.locator('#rsTimeZone').fill('Asia/Shanghai');
await page.locator('#rsSave').click();
await page.waitForTimeout(800);

const lastPut = calls.put[calls.put.length - 1];
if (!lastPut || lastPut.id !== 'r2') report.fail.push('保存未以 r2 为目标');
else {
  const s = lastPut.body.schedule || {};
  if (!s.active || s.active[0].start !== '22:00' || s.active[0].end !== '06:00') report.fail.push('跨午夜窗口未按 22:00→06:00 提交');
  if (s.away !== false) report.fail.push('away 字段缺失或不是布尔 false');
  if (lastPut.body.timeZone !== 'Asia/Shanghai') report.fail.push('timeZone 未提交');
}
report.steps.put = calls.put.slice();

// 非法时间被前端拦
const before1 = calls.put.length;
await page.locator('#rsActiveStart').fill('25:00');
await page.locator('#rsActiveEnd').fill('06:00');
await page.locator('#rsSave').click();
await page.waitForTimeout(400);
report.steps.invalidTime = { state: await page.locator('#rsState').textContent(), newPut: calls.put.length - before1 };
if (report.steps.invalidTime.newPut !== 0) report.fail.push('非法时间仍发出了 PUT');

// 清空必填被拦
await page.locator('#rsActiveStart').fill('');
await page.locator('#rsActiveEnd').fill('');
const before2 = calls.put.length;
await page.locator('#rsSave').click();
await page.waitForTimeout(400);
report.steps.missingActive = { state: await page.locator('#rsState').textContent(), newPut: calls.put.length - before2 };
if (report.steps.missingActive.newPut !== 0) report.fail.push('缺少允许时段仍发出了 PUT');

report.steps.gets = calls.get.slice();
report.verdict = report.fail.length ? 'FAIL' : 'PASS';
fs.writeFileSync(path.join(OUT, 'role-schedule-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ verdict: report.verdict, fail: report.fail, injected: report.steps.injected, r1: report.steps.r1, r2: report.steps.r2, put: lastPut && lastPut.body, invalid: report.steps.invalidTime, missing: report.steps.missingActive }, null, 2));
await browser.close();