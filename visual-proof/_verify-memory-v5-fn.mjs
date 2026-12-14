/* 记忆空间 V5 真实功能核验：真实读写、状态/固定/删除/编辑、刷新恢复、角色隔离、检索、聊天召回、失败保护 */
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
const check = (name, ok, note = '') => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (note ? ' :: ' + note : '')); ok ? pass++ : fail++; };
const errs = [];

const now = Date.now();
const seed = `(() => {
  if (localStorage.getItem('TEST_M_SEEDED') === '1') return;
  localStorage.setItem('TEST_M_SEEDED', '1');
  const now = ${now};
  localStorage.setItem('ai_custom_characters', JSON.stringify([
    { id: 'TEST_M_A', name: 'Aki' },
    { id: 'TEST_M_B', name: 'Amber' }
  ]));
  localStorage.setItem('chat_memories_TEST_M_A', JSON.stringify([
    { id: 'mA1', content: '今天他跟我去了街角的咖啡馆，外面的雪下得很大。', category: 'plot', importance: 4, status: 'confirmed', createdAt: now - 259200000 },
    { id: 'mA2', content: '设备重启的第五次。我们在屏幕两端沉默了很久。', category: 'detail', importance: 3, status: 'pending', createdAt: now - 172800000 }
  ]));
  localStorage.setItem('chat_memories_TEST_M_B', JSON.stringify([
    { id: 'mB1', content: 'Amber 递给我一张老唱片，底片上什么也没有。', category: 'detail', importance: 3, status: 'confirmed', createdAt: now - 1000 }
  ]));
  localStorage.setItem('chat_history_TEST_M_A', JSON.stringify([
    { role: 'user', text: '今天下雪了，我们去街角的咖啡馆吧', time: now - 90000000 },
    { role: 'received', text: '好啊，我记得你喜欢靠窗的位置，雪落在玻璃上很好看。', time: now - 89900000 },
    { role: 'user', text: '观测站的雪也很安静', time: now - 80000000 }
  ]));
})();`;

async function open(extra = '') {
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message.slice(0, 120)));
  await p.addInitScript(seed + extra);
  await p.goto(ORIGIN + PAGE, { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(900);
  return p;
}
const readMem = (p, key) => p.evaluate(k => JSON.parse(localStorage.getItem(k) || '[]'), key);

/* ① 页面与结构 */
const p = await open();
const base = await p.evaluate(() => ({
  nav: !!document.querySelector('#phoneTheme .top-nav'),
  strip: document.querySelectorAll('.strip-item').length,
  blocks: document.querySelectorAll('.mem-block').length,
  index: !!document.getElementById('maoIndex'),
  studio: !!document.getElementById('maoStudio'),
  menu: !!document.getElementById('maoRecordMenu'),
  runtime: window.MAOMemorySpace && window.MAOMemorySpace.version,
  role: window.MAOMemorySpace && window.MAOMemorySpace.roleId()
}));
check('① V5 结构齐全且运行层就绪', base.nav && base.blocks === 2 && base.index && base.studio && base.menu && base.role === 'TEST_M_A', JSON.stringify(base));

/* ② 真实记忆渲染（日期/分类/状态/来源均为存储数据） */
const render = await p.evaluate(() => Array.from(document.querySelectorAll('.mem-block')).map(b => ({
  date: b.querySelector('.m-date').textContent,
  loc: b.querySelector('.m-loc').textContent,
  mood: b.querySelector('.m-mood').textContent,
  text: (b.querySelector('.m-text, .encrypted-text') || {}).textContent.trim().slice(0, 30)
})));
check('② 列表渲染真实记忆（母版形态：日期 + 地点 + 情绪主题）',
  render.length === 2 && render.every(r => /^\d{2}\.\d{2}$/.test(r.date)) &&
  render.every(r => r.loc === 'UNRECORDED' && r.mood.includes('MOOD')) &&
  render.some(r => r.text.includes('设备重启')) && render.some(r => r.text.includes('咖啡馆')),
  JSON.stringify(render));

/* ③ 情绪按钮只切换阅读主题，不写记忆（母版语义） */
await p.click('#block_0 .m-mood');
await p.waitForTimeout(1100);
const moodState = await p.evaluate(() => ({
  warm: document.getElementById('phoneTheme').classList.contains('theme-warm'),
  label: document.querySelector('#block_0 .m-mood').textContent
}));
const afterMood = await readMem(p, 'chat_memories_TEST_M_A');
check('③ 情绪按钮切换阅读主题且记忆数据不变',
  moodState.warm && afterMood.find(m => m.id === 'mA2').status === 'pending',
  JSON.stringify({ moodState, statuses: afterMood.map(m => [m.id, m.status]) }));

/* ④ 菜单固定真实落库（母版设计：仅展开项可操作） */
await p.click('#block_1 .m-head');
await p.waitForTimeout(600);
await p.click('#block_1 .mao-record-trigger');
await p.waitForTimeout(250);
const menuOpen = await p.evaluate(() => document.getElementById('maoRecordMenu').open);
await p.evaluate(() => Array.from(document.querySelectorAll('#maoRecordOps button')).find(b => b.textContent.includes('固定记忆')).click());
await p.waitForTimeout(500);
const afterPin = await readMem(p, 'chat_memories_TEST_M_A');
check('④ 记录菜单可打开且「固定」真实落库', menuOpen && afterPin.find(m => m.id === 'mA1').status === 'fixed', JSON.stringify(afterPin.map(m => [m.id, m.status])));

/* ⑤ 刷新恢复（重新加载后状态仍在，来自存储而非内存） */
await p.reload({ waitUntil: 'domcontentloaded' });
await p.waitForTimeout(1000);
const afterReload = await p.evaluate(() => ({
  highlight: document.querySelectorAll('.mem-block .m-text .highlight').length,
  moodLabel: (document.querySelector('.m-mood') || {}).textContent,
  warm: document.getElementById('phoneTheme').classList.contains('theme-warm')
}));
const reloadedStore = await readMem(p, 'chat_memories_TEST_M_A');
check('⑤ 刷新恢复：固定态以首句高亮重建 + 阅读主题恢复',
  afterReload.highlight >= 1 && afterReload.warm && afterReload.moodLabel.includes('WARM') &&
  reloadedStore.find(m => m.id === 'mA1').status === 'fixed',
  JSON.stringify(afterReload));

/* ⑥ 编辑真实落库 */
await p.click('#block_0 .mao-record-trigger');
await p.waitForTimeout(200);
await p.evaluate(() => Array.from(document.querySelectorAll('#maoRecordOps button')).find(b => b.textContent.includes('编辑内容')).click());
await p.waitForTimeout(200);
const hasInput = await p.evaluate(() => !!document.getElementById('maoEditInput'));
await p.fill('#maoEditInput', '把这句话改成真实编辑后的内容。');
await p.click('#modal #confirm');
await p.waitForTimeout(400);
const edited = (await readMem(p, 'chat_memories_TEST_M_A')).find(m => m.id === 'mA2');
check('⑥ 编辑对话框写入真实记忆', hasInput && edited.content === '把这句话改成真实编辑后的内容。', edited && edited.content);

/* ⑦ 删除真实落库（二次确认） */
await p.click('#block_0 .mao-record-trigger');
await p.waitForTimeout(200);
await p.evaluate(() => Array.from(document.querySelectorAll('#maoRecordOps button')).find(b => b.textContent.includes('删除记忆')).click());
await p.waitForTimeout(200);
await p.click('#modal #confirm');
await p.waitForTimeout(400);
const afterDelete = await readMem(p, 'chat_memories_TEST_M_A');
const chatIntact = await p.evaluate(() => JSON.parse(localStorage.getItem('chat_history_TEST_M_A') || '[]').length);
check('⑦ 删除只删记忆、保留聊天原文', afterDelete.length === 1 && afterDelete[0].id === 'mA1' && chatIntact === 3, `mem=${afterDelete.length} chat=${chatIntact}`);

/* ⑧ 角色隔离：切到 B，列表随之切换，互不串 */
await p.evaluate(() => document.querySelectorAll('.strip-item')[1].click());
await p.waitForTimeout(600);
const roleB = await p.evaluate(() => ({
  blocks: Array.from(document.querySelectorAll('.mem-block')).map(b => (b.querySelector('.m-text, .encrypted-text') || {}).textContent.trim()),
  role: window.MAOMemorySpace.roleId()
}));
const bMem = await readMem(p, 'chat_memories_TEST_M_B');
check('⑧ 角色隔离：切换角色后只显示该角色记忆', roleB.role === 'TEST_M_B' && roleB.blocks.length === 1 && roleB.blocks[0].includes('老唱片') && bMem.length === 1, JSON.stringify(roleB).slice(0, 200));

/* ⑨ 索引检索真实命中 + KEEP 落库 */
await p.evaluate(() => document.querySelectorAll('.strip-item')[0].click());
await p.waitForTimeout(500);
await p.click('#maoIndexTrigger');
await p.waitForTimeout(400);
await p.click('#browse > summary');
await p.waitForTimeout(300);
await p.fill('#query', '咖啡馆');
await p.dispatchEvent('#query', 'input');
await p.waitForTimeout(400);
const hits = await p.evaluate(() => Array.from(document.querySelectorAll('#history .record p')).map(x => x.textContent));
await p.click('#history .record .op');
await p.waitForTimeout(500);
const kept = await readMem(p, 'chat_memories_TEST_M_A');
check('⑨ 索引检索命中真实聊天并 KEEP 入库',
  hits.length === 1 && hits[0].includes('咖啡馆') && kept.some(m => String(m.content).includes('咖啡馆') && m.source === 'manual'),
  `hits=${JSON.stringify(hits)} total=${kept.length}`);

/* ⑩ 索引统计来自真实数据 */
const stats = await p.evaluate(() => Array.from(document.querySelectorAll('#stats > div')).map(d => d.textContent.trim()));
check('⑩ 档案概览统计真实（聊天 3 / 记忆 2）', stats[0].startsWith('3') && stats[1].startsWith('2'), JSON.stringify(stats));

/* ⑪ 整理提醒与阈值写入聊天侧消费键 */
await p.click('#maoIndexTrigger');
await p.waitForTimeout(300);
await p.click('#phoneTheme .top-nav .nav-text:last-child');
await p.waitForTimeout(500);
await p.click('#summary > summary');
await p.waitForTimeout(200);
const autoBefore = await p.evaluate(() => localStorage.getItem('chat_summary_auto_TEST_M_A'));
await p.click('#remind');
await p.waitForTimeout(300);
const autoAfter = await p.evaluate(() => localStorage.getItem('chat_summary_auto_TEST_M_A'));
await p.fill('#interval', '7');
await p.dispatchEvent('#interval', 'change');
await p.waitForTimeout(300);
const interval = await p.evaluate(() => localStorage.getItem('chat_summary_interval_TEST_M_A'));
check('⑪ 整理提醒/阈值写入聊天实际消费键', autoBefore === null && autoAfter === '0' && interval === '7', `auto=${autoAfter} interval=${interval}`);

/* ⑫ 无 API Key 时总结被拒绝且进度不推进 */
await p.click('#recentBtn');
await p.waitForTimeout(600);
const sumGuard = await p.evaluate(() => ({
  status: document.getElementById('status').textContent,
  processed: localStorage.getItem('chat_summary_processed_TEST_M_A'),
  pending: localStorage.getItem('chat_summary_pending_v1_TEST_M_A')
}));
check('⑫ 无 API Key 时整理被拒绝，不写进度', sumGuard.status.includes('API Key') && sumGuard.processed === null && sumGuard.pending === null, JSON.stringify(sumGuard));

/* ⑬ 高级参数保存真实落盘 */
await p.click('#advanced > summary');
await p.waitForTimeout(200);
const rangeCount = await p.evaluate(() => document.querySelectorAll('#ranges input[type=range]').length);
await p.evaluate(() => { const el = document.getElementById('range_maxOutput'); el.value = '900'; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); });
await p.click('#saveConfig');
await p.waitForTimeout(300);
const savedConfig = await p.evaluate(() => { try { return JSON.parse(localStorage.getItem('memory_summary_config') || 'null'); } catch (e) { return null; } });
check('⑬ 高级参数真实保存（maxOutput=900）', rangeCount === 7 && savedConfig && savedConfig.maxOutput === 900, JSON.stringify(savedConfig));

/* ⑭ 存储失败保护：写入失败必须提示且库不变 */
await p.click('#maoStudioDone');
await p.waitForTimeout(400);
const failGuard = await p.evaluate(async () => {
  const before = localStorage.getItem('chat_memories_TEST_M_A');
  const orig = Storage.prototype.setItem;
  Storage.prototype.setItem = function () { throw new DOMException('QuotaExceededError'); };
  let statusText = '';
  try {
    document.querySelector('#block_0 .mao-record-trigger').click();
    await new Promise(r => setTimeout(r, 250));
    const target = Array.from(document.querySelectorAll('#maoRecordOps button'))
      .find(b => b.textContent.includes('固定记忆') || b.textContent.includes('取消固定'));
    if (target) target.click();
    await new Promise(r => setTimeout(r, 500));
    statusText = document.getElementById('status').textContent;
  } finally {
    Storage.prototype.setItem = orig;
  }
  return { before, after: localStorage.getItem('chat_memories_TEST_M_A'), statusText };
});
check('⑭ 写入失败时提示且不假装成功', failGuard.statusText.includes('保存失败') && failGuard.before === failGuard.after, JSON.stringify({ status: failGuard.statusText, same: failGuard.before === failGuard.after }));

/* ⑮ 空态：无角色 */
const pEmpty = await ctx.newPage();
pEmpty.on('pageerror', e => errs.push(e.message.slice(0, 120)));
await pEmpty.addInitScript(() => { localStorage.setItem('ai_custom_characters', '[]'); });
await pEmpty.goto(ORIGIN + PAGE, { waitUntil: 'domcontentloaded' });
await pEmpty.waitForTimeout(700);
const empty = await pEmpty.evaluate(() => ({
  strip: document.querySelector('.avatar-strip').textContent.trim(),
  body: document.querySelector('#memList').textContent.trim(),
  errors: document.querySelectorAll('.mem-block').length
}));
check('⑮ 无角色时空态明确、不残留样机数据', empty.body.includes('NO ARCHIVE') && empty.errors === 0 && !/AKI|AMBER|SAPPORO/.test(empty.strip + empty.body), JSON.stringify(empty));
await pEmpty.close();

/* ⑯ 聊天侧真实召回 */
const pc = await ctx.newPage();
pc.on('pageerror', e => errs.push('chat:' + e.message.slice(0, 100)));
await pc.addInitScript(seed);
await pc.goto(ORIGIN + '/chat/chat/chat-detail.html?roleId=TEST_M_A', { waitUntil: 'domcontentloaded' });
await pc.waitForTimeout(1600);
const recall = await pc.evaluate(() => {
  const api = window.MemoryRecall;
  const mems = api && api.getMemories('TEST_M_A') || [];
  const history = window.PhoneStorage ? window.PhoneStorage.getChatHistory('TEST_M_A') : [];
  const text = api && api.buildHistoricalRecallText ? api.buildHistoricalRecallText(history, '咖啡馆', {}) : '';
  return {
    loaded: !!api, count: mems.length,
    hasKept: mems.some(m => String(m.content || '').includes('咖啡馆')),
    recallText: String(text),
    recallHasHit: String(text).includes('咖啡馆'),
    historyCount: history.length
  };
});
check('⑯ 聊天页读取同一记忆存储并可构建历史召回', recall.loaded && recall.count >= 2 && recall.hasKept && recall.recallHasHit, JSON.stringify({ loaded: recall.loaded, count: recall.count, hasKept: recall.hasKept, hit: recall.recallHasHit, head: recall.recallText.slice(0, 120) }));
await pc.close();

check('零 JS 错误', errs.length === 0, errs.join('|'));
console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
