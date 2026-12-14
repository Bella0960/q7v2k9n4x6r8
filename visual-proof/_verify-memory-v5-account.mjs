/* 记忆空间 V5 账号隔离核验：同一 localStorage，不同账号命名空间互不可见（真实物理键为证） */
import { chromium } from 'playwright';
const ORIGIN = 'http://127.0.0.1:5173';
const PAGE = '/worldbook/memory/memory.html';
const A = 'MAO-TESTACCOUNTAAA0001';
const B = 'MAO-TESTACCOUNTBBB0002';

const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block' });
let currentAcct = A;
await ctx.route('**/*', async route => {
  const u = route.request().url();
  if (!u.startsWith(ORIGIN)) return route.abort();
  if (u.includes('/api/')) return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  if (u.split('?')[0] === ORIGIN + PAGE) {
    const res = await route.fetch();
    let html = await res.text();
    const inject = `<meta name="mao-account-id" content="${currentAcct}"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>`;
    html = html.replace(/<head([^>]*)>/i, '<head$1>' + inject);
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
  }
  return route.continue();
});

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + n + (x ? ' :: ' + x : '')); ok ? pass++ : fail++; };
const errs = [];

// 账号作用域下，addInitScript 早于 scope 代理，写入需自行加物理前缀
const prefixOf = id => '__mao_account_v1__' + encodeURIComponent(id) + '__';
async function open(seedFn) {
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message.slice(0, 120)));
  if (seedFn) await p.addInitScript(seedFn, prefixOf(currentAcct));
  await p.goto(ORIGIN + PAGE, { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(1000);
  return p;
}
async function physicalKeys(p) {
  const session = await p.context().newCDPSession(p);
  await session.send('DOMStorage.enable');
  const res = await session.send('DOMStorage.getDOMStorageItems', { storageId: { securityOrigin: ORIGIN, isLocalStorage: true } });
  await session.detach();
  return (res.entries || []).map(e => e[0]);
}

// 账号 A：真实 UI 把一条聊天记录 KEEP 成记忆
const pA = await open((prefix) => {
  localStorage.setItem(prefix + 'ai_custom_characters', JSON.stringify([{ id: 'SHARED_ROLE', name: 'Aki' }]));
  localStorage.setItem(prefix + 'chat_history_SHARED_ROLE', JSON.stringify([{ role: 'user', text: 'A账号的秘密对话内容在这里', time: Date.now() }]));
});
await pA.click('#maoIndexTrigger');
await pA.waitForTimeout(300);
await pA.click('#browse > summary');
await pA.waitForTimeout(300);
await pA.fill('#query', '秘密');
await pA.dispatchEvent('#query', 'input');
await pA.waitForTimeout(400);
await pA.click('#history .record .op');
await pA.waitForTimeout(500);
const aLogical = await pA.evaluate(() => localStorage.getItem('chat_memories_SHARED_ROLE'));
const keysA = await physicalKeys(pA);
const aMemKeys = keysA.filter(k => k.includes('chat_memories_SHARED_ROLE'));
check('A 账号写入真实落库（逻辑键可读）', !!aLogical && aLogical.includes('秘密'), String(aLogical).slice(0, 120));
check('A 账号数据物理键带 A 命名空间', aMemKeys.length > 0 && aMemKeys.every(k => k.startsWith('__mao_account_v1__' + encodeURIComponent(A) + '__')), JSON.stringify(aMemKeys).slice(0, 160));
await pA.close();

// 账号 B：同一浏览器、同一 localStorage，切账号
currentAcct = B;
const pB = await open((prefix) => {
  localStorage.setItem(prefix + 'ai_custom_characters', JSON.stringify([{ id: 'SHARED_ROLE', name: 'Aki' }]));
  localStorage.setItem(prefix + 'chat_memories_SHARED_ROLE', JSON.stringify([{ id: 'b1', content: 'B账号自己的记忆', category: 'detail', importance: 3, status: 'confirmed', createdAt: Date.now() }]));
});
const bState = await pB.evaluate(() => {
  const logical = localStorage.getItem('chat_memories_SHARED_ROLE') || '[]';
  return {
    logical,
    visible: Array.from(document.querySelectorAll('.mem-block')).map(b => (b.querySelector('.m-text, .encrypted-text') || {}).textContent.trim()),
    blocks: document.querySelectorAll('.mem-block').length
  };
});
const keysB = await physicalKeys(pB);
const bMemKeys = keysB.filter(k => k.includes('chat_memories_SHARED_ROLE'));
check('B 账号看不到 A 的记忆（逻辑键隔离）', !bState.logical.includes('秘密') && bState.logical.includes('B账号自己的记忆'), bState.logical.slice(0, 120));
check('B 账号页面只渲染自己的 1 条记忆', bState.blocks === 1 && bState.visible[0] === 'B账号自己的记忆', JSON.stringify(bState.visible));
const aPrefixKey = '__mao_account_v1__' + encodeURIComponent(A) + '__chat_memories_SHARED_ROLE';
const bPrefixKey = '__mao_account_v1__' + encodeURIComponent(B) + '__chat_memories_SHARED_ROLE';
check('B 账号数据物理键带 B 命名空间，且与 A 的键并存不覆盖',
  bMemKeys.includes(bPrefixKey) && bMemKeys.includes(aPrefixKey), JSON.stringify(bMemKeys));
await pB.close();

// 回到账号 A：A 的数据仍然在，且不受 B 影响
currentAcct = A;
const pA2 = await open();
const a2 = await pA2.evaluate(() => ({
  logical: localStorage.getItem('chat_memories_SHARED_ROLE') || '[]',
  blocks: document.querySelectorAll('.mem-block').length,
  visible: Array.from(document.querySelectorAll('.mem-block')).map(b => (b.querySelector('.m-text, .encrypted-text') || {}).textContent.trim())
}));
check('切回 A 账号后 A 的记忆仍在且不含 B 数据', a2.logical.includes('秘密') && !a2.logical.includes('B账号自己的记忆') && a2.blocks >= 1, JSON.stringify(a2).slice(0, 200));
await pA2.close();

check('零 JS 错误', errs.length === 0, errs.join('|'));
console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
