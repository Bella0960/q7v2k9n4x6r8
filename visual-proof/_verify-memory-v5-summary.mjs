/* 记忆空间 V5 整理链路核验：去重真实删除、整理真实落库（注入模型返回，不触网）、提交失败保护 */
import { chromium } from 'playwright';
const ORIGIN = 'http://127.0.0.1:5173';
const PAGE = '/worldbook/memory/memory.html';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block' });
await ctx.route('**/*', route => {
  const u = route.request().url();
  if (!u.startsWith(ORIGIN)) return route.abort();
  if (u.includes('/api/')) return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  return route.continue();
});
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + n + (x ? ' :: ' + x : '')); ok ? pass++ : fail++; };
const errs = [];
const now = Date.now();

async function open(extra) {
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message.slice(0, 120)));
  await p.addInitScript(([now, extra]) => {
    if (localStorage.getItem('TEST_SUM_SEEDED') !== '1') {
      localStorage.setItem('TEST_SUM_SEEDED', '1');
      localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'TEST_S_A', name: 'Aki' }]));
      localStorage.setItem('chat_history_TEST_S_A', JSON.stringify([
        { role: 'user', text: '今天下雪了，我们去街角的咖啡馆吧。', time: now - 90000000 },
        { role: 'received', text: '好啊，我记得你喜欢靠窗的位置，雪落在玻璃上很好看。', time: now - 89900000 },
        { role: 'user', text: '观测站的雪也很安静，我们下次再去。', time: now - 80000000 }
      ]));
      localStorage.setItem('chat_memories_TEST_S_A', JSON.stringify([
        { id: 'd1', content: '他喜欢靠窗的位置，雪天的咖啡馆很适合久坐。', category: 'detail', importance: 3, status: 'confirmed', createdAt: now - 5000 },
        { id: 'd2', content: '他喜欢靠窗的位置，雪天的咖啡馆很适合久坐！', category: 'detail', importance: 3, status: 'confirmed', createdAt: now - 4000 }
      ]));
      localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'TEST_KEY_ONLY' }));
    }
    if (extra) eval(extra);
  }, [now, extra || '']);
  await p.goto(ORIGIN + PAGE, { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(900);
  return p;
}

/* ① 去重：真实预览 + 删除重复条目 */
const p = await open();
await p.click('#phoneTheme .top-nav .nav-text:last-child');
await p.waitForTimeout(400);
await p.click('#organize > summary');
await p.waitForTimeout(200);
await p.click('#dedup');
await p.waitForTimeout(400);
const dedupPreview = await p.evaluate(() => ({
  records: document.querySelectorAll('#toolResult .record').length,
  text: document.getElementById('toolResult').textContent.slice(0, 80)
}));
await p.click('#dedupApply');
await p.waitForTimeout(300);
await p.click('#modal #confirm');
await p.waitForTimeout(500);
const afterDedup = await p.evaluate(() => JSON.parse(localStorage.getItem('chat_memories_TEST_S_A') || '[]'));
check('① 去重预览来自真实相似度并真实删除重复条目', dedupPreview.records === 1 && afterDedup.length === 1 && afterDedup[0].id === 'd1', JSON.stringify({ preview: dedupPreview.records, left: afterDedup.map(m => m.id) }));

/* ② 整理 NEXT BATCH：注入模型返回，验证记忆落库 + 进度推进（真实 beginMemorySummary 提交） */
const batch = await p.evaluate(async () => {
  const original = window.PhoneAPI.complete;
  window.PhoneAPI.complete = async () => '[{"content":"用户喜欢雪天靠窗的咖啡馆。","category":"preference","importance":4}]';
  const before = {
    memories: JSON.parse(localStorage.getItem('chat_memories_TEST_S_A') || '[]').length,
    cursor: localStorage.getItem('chat_summary_processed_TEST_S_A')
  };
  document.getElementById('batchBtn').click();
  await new Promise(r => setTimeout(r, 1500));
  const after = {
    memories: JSON.parse(localStorage.getItem('chat_memories_TEST_S_A') || '[]'),
    cursor: localStorage.getItem('chat_summary_processed_TEST_S_A'),
    last: localStorage.getItem('chat_last_summary_TEST_S_A'),
    pending: localStorage.getItem('chat_summary_pending_v1_TEST_S_A'),
    status: document.getElementById('status').textContent
  };
  window.PhoneAPI.complete = original;
  return { before, after };
});
check('② 整理真实写入记忆并推进进度游标（原子提交）',
  batch.after.memories.length === batch.before.memories + 1 &&
  batch.after.memories.some(m => String(m.content).includes('雪天靠窗')) &&
  batch.after.cursor === '3' && !batch.after.pending && batch.after.status.includes('已整理'),
  JSON.stringify({ cursor: batch.after.cursor, len: batch.after.memories.length, status: batch.after.status }));

/* ③ 提交失败保护：进度键写入失败时提示且不推进 */
const guard = await p.evaluate(async () => {
  const original = window.PhoneAPI.complete;
  window.PhoneAPI.complete = async () => '[{"content":"这条不应被保存。","category":"plot","importance":5}]';
  // 重置游标并追加一条新消息，确保仍有待整理批次
  localStorage.removeItem('chat_summary_processed_TEST_S_A');
  const history = JSON.parse(localStorage.getItem('chat_history_TEST_S_A') || '[]');
  history.push({ role: 'user', text: '今晚的雪又下大了，我们在窗前看了很久。', time: Date.now() });
  window.PhoneStorage.saveChatHistory('TEST_S_A', history);
  document.getElementById('maoStudio').querySelectorAll('details').forEach(d => { d.open = true; });
  const beforeMem = localStorage.getItem('chat_memories_TEST_S_A');
  const beforeCursor = localStorage.getItem('chat_summary_processed_TEST_S_A');
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    if (String(key).indexOf('chat_summary_processed_') >= 0 || String(key).indexOf('chat_summary_pending_v1_') >= 0) {
      throw new DOMException('QuotaExceededError');
    }
    return setItem.call(this, key, value);
  };
  let status = '';
  try {
    document.getElementById('batchBtn').click();
    await new Promise(r => setTimeout(r, 1500));
    status = document.getElementById('status').textContent;
  } finally {
    Storage.prototype.setItem = setItem;
    window.PhoneAPI.complete = original;
  }
  return {
    status,
    memSame: localStorage.getItem('chat_memories_TEST_S_A') === beforeMem,
    cursorSame: localStorage.getItem('chat_summary_processed_TEST_S_A') === beforeCursor
  };
});
check('③ 提交失败时提示且记忆/进度都不推进', guard.status.includes('保存失败') && guard.memSame && guard.cursorSame, JSON.stringify(guard));

check('零 JS 错误', errs.length === 0, errs.join('|'));
console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
