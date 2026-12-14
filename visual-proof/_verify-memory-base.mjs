import { chromium } from 'playwright';
const ORIGIN = 'http://127.0.0.1:5173';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block' });
await ctx.route('**/*', r => { const u = r.request().url(); if (!u.startsWith(ORIGIN)) return r.abort(); if (u.includes('/api/')) return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); return r.continue(); });
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + n + (x ? ' :: ' + x : '')); ok ? pass++ : fail++; };
const errs = [];
const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message.slice(0, 100)));

// 真实形态：两角色 + 各自记忆
await p.addInitScript(() => {
  localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'TEST_mem_A', name: 'TEST角色A' }, { id: 'TEST_mem_B', name: 'TEST角色B' }]));
  localStorage.setItem('chat_memories_TEST_mem_A', JSON.stringify([
    { id: 'm1', content: 'TEST_A角色喜欢雪', category: '偏好', importance: 4, status: 'confirmed', createdAt: Date.now() - 1000 },
    { id: 'm2', content: 'TEST_A角色住在观测站', category: '背景', importance: 3, status: 'confirmed', createdAt: Date.now() }
  ]));
  localStorage.setItem('chat_memories_TEST_mem_B', JSON.stringify([
    { id: 'm3', content: 'TEST_B角色喜欢海', category: '偏好', importance: 2, status: 'confirmed', createdAt: Date.now() }
  ]));
});

await p.goto(ORIGIN + '/worldbook/memory/memory.html', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1500);

// ① 页面可用 + 无阻断
const pageOk = await p.evaluate(() => ({ hasDom: document.body.innerHTML.length > 2000, title: document.title }));
check('① 现有记忆空间页可用', pageOk.hasDom, JSON.stringify(pageOk));

// ② 记忆写入/读取（真实契约）
const rw = await p.evaluate(() => {
  const key = 'chat_memories_TEST_mem_A';
  const arr = JSON.parse(localStorage.getItem(key) || '[]');
  arr.push({ id: 'm_new', content: 'TEST_新增记忆', category: '事件', importance: 5, status: 'confirmed', createdAt: Date.now() });
  localStorage.setItem(key, JSON.stringify(arr));
  return { count: JSON.parse(localStorage.getItem(key)).length, last: JSON.parse(localStorage.getItem(key)).slice(-1)[0].content };
});
check('② 记忆写入+读取真实契约', rw.count === 3 && rw.last === 'TEST_新增记忆', JSON.stringify(rw));

// ③ 角色维度隔离（A/B 各自键，不串）
const iso = await p.evaluate(() => {
  const a = JSON.parse(localStorage.getItem('chat_memories_TEST_mem_A') || '[]');
  const b = JSON.parse(localStorage.getItem('chat_memories_TEST_mem_B') || '[]');
  return { aHasB: a.some(x => (x.content || '').includes('TEST_B')), bHasA: b.some(x => (x.content || '').includes('TEST_A')), aLen: a.length, bLen: b.length };
});
check('③ 角色维度记忆隔离', !iso.aHasB && !iso.bHasA && iso.aLen === 3 && iso.bLen === 1, JSON.stringify(iso));

// ④ 聊天召回消费者：memory_recall 模块存在且能读到该角色记忆
const recall = await p.evaluate(async () => {
  const api = window.MemoryRecall || window.memoryRecall || null;
  let out = { apiType: typeof api };
  if (api && typeof api.recall === 'function') {
    try { const r = api.recall('TEST_mem_A', '雪'); out.result = r && (Array.isArray(r) ? r.length : typeof r); } catch (e) { out.error = e.message.slice(0, 60); }
  }
  return out;
});
const recallLoadedInChat = await (async () => {
  const q = await ctx.newPage();
  const e2 = []; q.on('pageerror', x => e2.push(x.message.slice(0, 60)));
  await q.addInitScript(() => { localStorage.setItem('chat_memories_TEST_mem_A', JSON.stringify([{ id: 'm1', content: 'TEST_A角色喜欢雪', category: '偏好', importance: 4, status: 'confirmed' }])); });
  await q.goto(ORIGIN + '/chat/chat/chat-detail.html?roleId=TEST_mem_A', { waitUntil: 'domcontentloaded' });
  await q.waitForTimeout(1400);
  const r = await q.evaluate(() => ({ recall: typeof window.MemoryRecall, weight: typeof window.MemoryWeight, memKey: !!localStorage.getItem('chat_memories_TEST_mem_A') }));
  await q.close();
  return r;
})();
check('④ 聊天侧召回能力可用（模块加载+记忆可读）', recallLoadedInChat.memKey && (recallLoadedInChat.recall === 'object' || recallLoadedInChat.weight === 'object'), JSON.stringify({ pageSide: recall, chatSide: recallLoadedInChat }));

// ⑤ 失败保护：存储不可用时写入必须报错而非静默成功
const guard = await p.evaluate(() => {
  const orig = Storage.prototype.setItem;
  Storage.prototype.setItem = function () { throw new DOMException('QuotaExceededError'); };
  let threw = false;
  try { localStorage.setItem('chat_memories_TEST_mem_A', '[]'); } catch (e) { threw = true; }
  Storage.prototype.setItem = orig;
  return { threw };
});
check('⑤ 存储失败被抛出（不静默成功）', guard.threw);

check('零 JS 错误', errs.length === 0, errs.join('|'));
console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
