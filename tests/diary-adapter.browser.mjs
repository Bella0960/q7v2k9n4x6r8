/**
 * P0 增量 11 任务 B：日记真实应用适配器（APP-ADAPTERS 首个生产消费者）。
 *
 * 验证（真实 diary 页面加载后）：
 *   R1 diary 页启动时注册 diary manifest（MAOMAOAppAdapters.has('diary')）。
 *   R2 经真实页面的注册表调用 prepareContext → 归属校验通过 + contextText
 *      含人设/表达习惯/挂载世界书/记忆（复用 diaryRoleContext 既有实现）。
 *   R3 不支持的场景拒绝且不调用适配器。
 *   R4 数据损坏（人设缺失 requirePersona=true）→ 适配器失败携带原始 message
 *      （不吞错、不静默降级）。
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const repo = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const PORT = Number(process.env.DIARY_PORT || 8937);
const BASE = `http://127.0.0.1:${PORT}`;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

const ROLE = {
  id: 'role_x', name: '林晚', worldBookIds: ['wx'],
  persona: '林晚是一名自由插画师，住在老城区，主画水彩和分镜。',
  tone: '温柔但嘴硬'
};
const seedData = {
  ai_custom_characters: JSON.stringify([ROLE]),
  phone_worldbooks: JSON.stringify([
    { id: 'wx', title: 'X私设', scope: 'local', content: '林晚的私设：她的画具必须按颜色排列。' }
  ]),
  chat_worldbooks_role_x: JSON.stringify(['wx']),
  chat_memories_role_x: JSON.stringify([
    { source: 'manual', status: 'fixed', content: '林晚的私人记忆：上周去旧书店。', createdAt: 1 }
  ]),
  api_settings: JSON.stringify({ apiKey: 'sk-probe', baseUrl: 'https://probe.invalid/v1', model: 'probe-model' }),
  char_peek_enabled: '0',
  myProfile: JSON.stringify({ nickname: '阿毛' })
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, BASE);
  let filePath = path.join(repo, decodeURIComponent(url.pathname));
  if (!filePath.startsWith(repo)) { res.writeHead(403); res.end(); return; }
  if (filePath.endsWith('diary.html')) {
    const html = fs.readFileSync(filePath, 'utf8')
      .replace('<head>', '<head><meta name="mao-account-id" content="MAO-PROBEACCOUNT01">');
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    res.end(html);
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
});

async function main() {
  await new Promise(resolve => server.listen(PORT, '127.0.0.1', resolve));
  const browser = await chromium.launch({ headless: true });
  const findings = [];
  const check = (name, ok, detail) => {
    findings.push({ name, ok: !!ok, detail });
    console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  << ' + detail));
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e && e.message || e)));
    const completions = [];
    await page.route('**/*', route => /\/chat\/completions/.test(route.request().url())
      ? (completions.push(route.request().postDataJSON()),
        route.fulfill({ status: 200, contentType: 'application/json',
          body: JSON.stringify({ choices: [{ message: { content: '林晚的日记：今天在画室待了一整天，把那三张内页的底稿重新描了一遍，铅笔灰蹭了满手。傍晚去旧书店翻了翻画册，回来路上买了热豆浆，感觉不错。' } }] }) }))
      : route.continue());
    await page.addInitScript(`(() => {
      window.__MAO_ACCOUNT_SCOPE__ = { ready: true, accountId: 'MAO-PROBEACCOUNT01', role: 'super_admin' };
      const d = ${JSON.stringify(seedData)};
      for (const [k,v] of Object.entries(d)) localStorage.setItem(k,v);
    })();`);
    await page.goto(`${BASE}/diary/diary.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);

    const registered = await page.evaluate(() =>
      !!(window.MAOMAOAppAdapters && window.MAOMAOAppAdapters.has('diary')));
    check('R1: diary 页启动时注册适配器', registered, '');

    const prepared = await page.evaluate(async () => {
      const role = JSON.parse(localStorage.getItem('ai_custom_characters'))[0];
      return await window.MAOMAOAppAdapters.prepareContext({
        appId: 'diary',
        accountScope: { ready: true, accountId: 'MAO-PROBEACCOUNT01' },
        scene: 'diary-generation', taskType: 'diary-entry',
        actor: { roleId: role.id },
        target: { role: role, topic: '角色日常日记 2026-12-13', requirePersona: true }
      });
    });
    check('R2: prepareContext 归属校验通过', prepared.ok === true, JSON.stringify(prepared).slice(0, 200));
    check('R2: ownership 指向本账号与本角色', prepared.ownership &&
      prepared.ownership.accountId === 'MAO-PROBEACCOUNT01' &&
      prepared.ownership.ownerType === 'role' && prepared.ownership.ownerId === 'role_x', '');
    const contextText = prepared.sections && prepared.sections.contextText || '';
    check('R2: contextText 含人设', contextText.includes('自由插画师'), '');
    check('R2: contextText 含挂载世界书', contextText.includes('画具必须按颜色排列'), '');
    check('R2: contextText 含记忆', contextText.includes('上周去旧书店'), '');

    const rejected = await page.evaluate(async () => {
      const r = await window.MAOMAOAppAdapters.prepareContext({
        appId: 'diary', accountScope: { ready: true, accountId: 'MAO-PROBEACCOUNT01' },
        scene: 'chat-single', taskType: 'chat-reply', target: {}
      });
      return r;
    });
    check('R3: 非日记场景拒绝且不调用适配器', rejected.ok === false &&
      rejected.code === 'SCENE_NOT_SUPPORTED', JSON.stringify(rejected));

    const broken = await page.evaluate(async () => {
      const badRole = { id: 'role_x', name: '林晚', persona: '', prompt: '', personality: '',
        description: '', systemPrompt: '', characterPrompt: '', background: '', setting: '' };
      return await window.MAOMAOAppAdapters.prepareContext({
        appId: 'diary', accountScope: { ready: true, accountId: 'MAO-PROBEACCOUNT01' },
        scene: 'diary-generation', taskType: 'diary-entry',
        actor: { roleId: 'role_x' },
        target: { role: badRole, topic: 'x', requirePersona: true }
      });
    });
    check('R4: 人设缺失 → 适配器失败并携带原始 message（不吞错）', broken.ok === false &&
      broken.code === 'ADAPTER_FAILED' && broken.message.includes('人设档案'),
      JSON.stringify(broken).slice(0, 200));

    // ── D1 完整功能闭环：真实 UI 手动生成 → 适配器 → 实际请求 → 实际写盘 ──
    await page.click('#moreBtn');
    await page.waitForTimeout(400);
    await page.click('#personRecordOpen');
    await page.waitForTimeout(500);
    await page.click('#personNameSelect');
    await page.waitForTimeout(300);
    await page.click('#personNameOptions button');
    await page.waitForTimeout(300);
    await page.click('#personRecordGenerate');
    await page.waitForTimeout(7000);

    check('D1: 恰好 1 次模型请求', completions.length === 1, 'count=' + completions.length);
    const diaryBody = JSON.stringify(completions[0] || {});
    check('D1: 请求 system 含适配器上下文（人设）', diaryBody.includes('自由插画师'), '');
    check('D1: 请求 system 含挂载世界书', diaryBody.includes('画具必须按颜色排列'), '');
    check('D1: 请求 system 含授权记忆', diaryBody.includes('上周去旧书店'), '');
    check('D1: 请求 system 含日记任务提示', diaryBody.includes('创作一篇自己的私人日记'), '');
    const persisted = await page.evaluate(() => {
      const raw = localStorage.getItem('maomao_diary_entries_v1');
      try {
        const arr = JSON.parse(raw || '[]');
        const charEntries = arr.filter(e => e && e.charWritten === true && e.noteType === '日记');
        return { total: arr.length, charEntries: charEntries.map(e => ({ author: e.author, content: String(e.content || '').slice(0, 40) })) };
      } catch (_) { return { total: -1, charEntries: [] }; }
    });
    check('D1: 生成结果实际写盘', persisted.total > 0 && persisted.charEntries.length === 1,
      JSON.stringify(persisted));
    check('D1: 写盘内容来自模型回复', persisted.charEntries.length === 1 &&
      persisted.charEntries[0].content.includes('画室'), JSON.stringify(persisted.charEntries));
    check('D1: 写盘归属本角色', persisted.charEntries.length === 1 &&
      persisted.charEntries[0].author === 'role_x', '');
    check('页面无未捕获异常', errors.length === 0, JSON.stringify(errors));
    await ctx.close();
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
  const failed = findings.filter(f => !f.ok);
  console.log('---');
  console.log('total: ' + findings.length + ', pass: ' + (findings.length - failed.length) + ', fail: ' + failed.length);
  if (failed.length) process.exit(1);
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });
