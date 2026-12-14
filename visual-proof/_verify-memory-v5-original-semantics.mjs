/* 记忆空间 V5 母版语义保留核验：地点翻译 / 情绪主题 / 打字解密 / 墨水晕染与酒红高亮 /
 * 分类走隐藏管理入口 / 入口角色定位与返回路径 */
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

const seed = `(() => {
  if (localStorage.getItem('TEST_SEM_SEEDED') === '1') return;
  localStorage.setItem('TEST_SEM_SEEDED', '1');
  const now = ${now};
  localStorage.setItem('ai_custom_characters', JSON.stringify([
    { id: 'TEST_SEM_A', name: 'Aki' }, { id: 'TEST_SEM_B', name: 'Amber' }
  ]));
  localStorage.setItem('chat_memories_TEST_SEM_A', JSON.stringify([
    { id: 'f1', content: '他记住了我不喜欢太吵的地方。后来我们再没去过那家店。', category: 'preference', importance: 5, status: 'fixed', createdAt: now - 3600000, place: 'SAPPORO COFFEE' },
    { id: 'p1', content: '设备重启的第五次。我们在屏幕两端沉默了很久。那种不用说话也能感受到的安静，比任何语言都让我觉得踏实。', category: 'detail', importance: 3, status: 'pending', createdAt: now - 7200000 },
    { id: 'c1', content: '今天他跟我去了街角的咖啡馆，外面的雪下得很大。', category: 'plot', importance: 4, status: 'confirmed', createdAt: now - 10800000 }
  ]));
  localStorage.setItem('chat_memories_TEST_SEM_B', JSON.stringify([
    { id: 'b1', content: 'Amber 递给我一张老唱片。', category: 'detail', importance: 3, status: 'confirmed', createdAt: now - 1000 }
  ]));
})();`;

async function open(url = PAGE) {
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message.slice(0, 120)));
  await p.addInitScript(seed);
  await p.goto(ORIGIN + url, { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(1300);
  return p;
}

/* ① 地点翻译保留：EN ↔ 中文，颜色切换 */
const p = await open();
const locBefore = await p.evaluate(() => {
  const el = document.querySelector('.mem-block .m-loc');
  return { text: el.textContent, color: getComputedStyle(el).color };
});
await p.click('.mem-block .m-loc');
await p.waitForTimeout(500); // 母版 m-loc 有 color .3s 过渡，等过渡结束再读计算色
const locAfter = await p.evaluate(() => {
  const el = document.querySelector('.mem-block .m-loc');
  return { text: el.textContent, color: getComputedStyle(el).color };
});
await p.click('.mem-block .m-loc');
await p.waitForTimeout(500);
const locBack = await p.evaluate(() => document.querySelector('.mem-block .m-loc').textContent);
check('① 地点翻译保留（英文 → 中文 → 英文，选中色 #886060）',
  locBefore.text === 'SAPPORO COFFEE' && locBefore.color === 'rgb(136, 136, 136)' &&
  locAfter.text.includes('SAPPORO COFFEE') && locAfter.color === 'rgb(136, 96, 96)' && locBack === 'SAPPORO COFFEE',
  JSON.stringify({ locBefore, locAfter, locBack }));

/* ② 默认酒红色高亮（fixed 记忆首句 + 墨水晕染样式） */
const highlight = await p.evaluate(() => {
  const el = document.querySelector('.m-text .highlight');
  if (!el) return null;
  const cs = getComputedStyle(el);
  return { color: cs.color, animation: cs.animationName, display: cs.display };
});
check('② 酒红色高亮与墨水晕染保留（#886060 / inkSpread）',
  highlight && highlight.color === 'rgb(136, 96, 96)' && highlight.animation.includes('inkSpread'),
  JSON.stringify(highlight));

/* ③ 情绪主题切换：默认酒红 → WARM → QUIET */
await p.click('.mem-block .m-mood');
await p.waitForTimeout(1000);
const warm = await p.evaluate(() => ({
  cls: document.getElementById('phoneTheme').className,
  label: document.querySelector('.m-mood').textContent,
  color: getComputedStyle(document.querySelector('.m-text .highlight')).color
}));
await p.click('.mem-block .m-mood');
await p.waitForTimeout(1000);
const quiet = await p.evaluate(() => ({
  cls: document.getElementById('phoneTheme').className,
  label: document.querySelector('.m-mood').textContent,
  color: getComputedStyle(document.querySelector('.m-text .highlight')).color,
  style: getComputedStyle(document.querySelector('.m-text .highlight')).fontStyle
}));
check('③ 情绪主题切换保留（WARM #D29999 → QUIET 灰斜体）',
  warm.cls.includes('theme-warm') && warm.label.includes('WARM') && warm.color === 'rgb(210, 153, 153)' &&
  quiet.cls.includes('theme-sad') && quiet.label.includes('QUIET') && quiet.color === 'rgb(119, 119, 119)' && quiet.style === 'italic',
  JSON.stringify({ warm, quiet }));

/* ④ 主题刷新恢复（真实持久化，非假按钮） */
await p.reload({ waitUntil: 'domcontentloaded' });
await p.waitForTimeout(1200);
const restored = await p.evaluate(() => ({
  cls: document.getElementById('phoneTheme').className,
  label: document.querySelector('.m-mood').textContent
}));
check('④ 阅读主题刷新后恢复', restored.cls.includes('theme-sad') && restored.label.includes('QUIET'), JSON.stringify(restored));

/* ⑤ 主题不写记忆数据 */
const dataIntact = await p.evaluate(() => JSON.parse(localStorage.getItem('chat_memories_TEST_SEM_A') || '[]')
  .map(m => [m.id, m.status, m.category, !!m.mood]));
check('⑤ 情绪主题不修改任何记忆字段', JSON.stringify(dataIntact) === JSON.stringify([['f1', 'fixed', 'preference', false], ['p1', 'pending', 'detail', false], ['c1', 'confirmed', 'plot', false]]), JSON.stringify(dataIntact));

/* ⑥ 打字解密保留：待确认条目展开后由加密态变为正文 */
const decrypt = await p.evaluate(async () => {
  const block = Array.from(document.querySelectorAll('.mem-block')).find(b => b.querySelector('.encrypted-text'));
  if (!block) return { found: false };
  const before = block.querySelector('.encrypted-text') ? 'encrypted' : 'text';
  block.querySelector('.m-head').click();
  await new Promise(r => setTimeout(r, 1600));
  const textEl = block.querySelector('.m-text, .encrypted-text');
  return {
    found: true, before,
    after: textEl.className,
    hasCursor: !!block.querySelector('.cursor'),
    body: textEl.textContent.slice(0, 20)
  };
});
check('⑥ 打字解密保留（加密态 → 正文，使用真实内容）',
  decrypt.found && decrypt.before === 'encrypted' && decrypt.after === 'm-text' && decrypt.body.includes('设备重启'),
  JSON.stringify(decrypt));

/* ⑦ 分类调整走隐藏管理入口（[ ... ]），真实落库（首条默认展开，无需再点头部） */
await p.click('.mem-block .mao-record-trigger');
await p.waitForTimeout(250);
const menuText = await p.evaluate(() => document.getElementById('maoRecordOps').textContent);
const catLabel = await p.evaluate(() => {
  const btn = Array.from(document.querySelectorAll('#maoRecordOps button')).find(b => b.textContent.includes('分类'));
  return btn ? btn.textContent : '';
});
await p.evaluate(() => {
  const btn = Array.from(document.querySelectorAll('#maoRecordOps button')).find(b => b.textContent.includes('分类'));
  if (btn) btn.click();
});
await p.waitForTimeout(500);
const catAfter = await p.evaluate(() => JSON.parse(localStorage.getItem('chat_memories_TEST_SEM_A') || '[]').find(m => m.id === 'f1').category);
check('⑦ 分类调整经隐藏管理入口（[ ... ]）真实写库',
  catLabel.includes('分类') && menuText.includes('固定') && ['key', 'detail', 'anniversary', 'preference', 'plot'].includes(catAfter) && catAfter !== 'preference',
  JSON.stringify({ catLabel, catAfter }));
await p.close();

/* ⑧ 聊天设置入口：定位当前角色（referrer roleId），不是默认第一个 */
const pChat = await ctx.newPage();
pChat.on('pageerror', e => errs.push('chat-settings:' + e.message.slice(0, 80)));
await pChat.addInitScript(seed);
await pChat.goto(ORIGIN + '/chat/chat/chat-settings.html?roleId=TEST_SEM_B', { waitUntil: 'domcontentloaded' });
await pChat.waitForTimeout(1600);
const entryClick = await pChat.evaluate(() => {
  const btn = document.getElementById('actionMemoryArchive');
  if (!btn) return false;
  btn.click();
  return true;
});
await pChat.waitForTimeout(1600);
const fromChat = await pChat.evaluate(() => ({
  url: location.pathname,
  role: window.MAOMemorySpace ? window.MAOMemorySpace.roleId() : '',
  blocks: document.querySelectorAll('.mem-block').length
}));
check('⑧ 聊天设置进入时定位到当前角色（TEST_SEM_B）而非默认角色',
  entryClick && fromChat.url.includes('/worldbook/memory/memory.html') && fromChat.role === 'TEST_SEM_B' && fromChat.blocks === 1,
  JSON.stringify(fromChat));

/* ⑨ 返回路径：BACK 回到聊天设置原页 */
await pChat.click('#phoneTheme .top-nav .nav-text:first-child');
await pChat.waitForTimeout(1200);
const backTo = await pChat.evaluate(() => location.pathname);
check('⑨ BACK 返回来源页（chat-settings）', backTo.includes('/chat/chat/chat-settings.html'), backTo);
await pChat.close();

/* ⑩ 桌面入口：无 roleId 时沿用上次选择，BACK 回桌面 */
const pDesk = await ctx.newPage();
pDesk.on('pageerror', e => errs.push('index:' + e.message.slice(0, 80)));
await pDesk.addInitScript(seed);
await pDesk.goto(ORIGIN + '/index.html', { waitUntil: 'domcontentloaded' });
await pDesk.waitForTimeout(1200);
const deskEntry = await pDesk.evaluate(() => {
  const el = document.querySelector('[data-href="worldbook/memory/memory.html"]');
  if (!el) return false;
  el.click();
  return true;
});
await pDesk.waitForTimeout(1600);
const fromDesk = await pDesk.evaluate(() => ({
  path: location.pathname,
  role: window.MAOMemorySpace ? window.MAOMemorySpace.roleId() : ''
}));
await pDesk.click('#phoneTheme .top-nav .nav-text:first-child');
await pDesk.waitForTimeout(1200);
const deskBack = await pDesk.evaluate(() => location.pathname);
check('⑩ 桌面入口沿用上次角色并返回桌面',
  deskEntry && fromDesk.path.includes('/worldbook/memory/memory.html') &&
  (fromDesk.role === 'TEST_SEM_B' || fromDesk.role === 'TEST_SEM_A') && /\/index\.html$/.test(deskBack),
  JSON.stringify({ fromDesk, deskBack }));
await pDesk.close();

check('零 JS 错误', errs.length === 0, errs.join('|'));
console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
