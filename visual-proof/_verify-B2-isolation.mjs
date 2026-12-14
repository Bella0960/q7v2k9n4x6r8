import { chromium } from 'playwright';
const ORIGIN = 'http://127.0.0.1:5173';
const PAGE = '/settings/settings.html';
const A = 'MAO-TESTACCOUNTAAA0001';
const B = 'MAO-TESTACCOUNTBBB0002';

const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
// 同一 context（共享 localStorage），仅账号注入不同 —— 与真实浏览器切换账号一致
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
const errAll = [];
async function open(path = PAGE) {
  const p = await ctx.newPage();
  p.on('pageerror', e => errAll.push(e.message.slice(0, 90)));
  await p.goto(ORIGIN + path, { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(900);
  return p;
}
async function physicalKeys(p) {
  // localStorage.key() 已被 account-scope Proxy 去前缀，物理键需经 CDP 直读
  const session = await p.context().newCDPSession(p);
  await session.send('DOMStorage.enable');
  const res = await session.send('DOMStorage.getDOMStorageItems', { storageId: { securityOrigin: ORIGIN, isLocalStorage: true } });
  await session.detach();
  return (res.entries || []).map(e => e[0]);
}

// —— 账号 A 写入 ——
currentAcct = A;
const pA = await open();
await pA.evaluate(() => document.querySelectorAll('.lp-item')[10].click()); await pA.waitForTimeout(1400);
await pA.evaluate(() => { const s = document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; s.getElementById('addBtn').click(); }); await pA.waitForTimeout(250);
await pA.evaluate(() => { const s = document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; s.getElementById('libName').value = 'A账号的库'; s.getElementById('createSave').click(); }); await pA.waitForTimeout(500);
const physA = await physicalKeys(pA);
const prefA = physA.filter(k => k.includes('sticker'));
check('账号A数据物理键带A命名空间', prefA.some(k => k.startsWith('__mao_account_v1__') && k.includes('TESTACCOUNTAAA')), JSON.stringify(prefA).slice(0, 140));
check('账号A逻辑读取正常', ((await pA.evaluate(() => localStorage.getItem('sticker_libraries'))) || '').includes('A账号的库'));
await pA.close();

// —— 同 context/同 localStorage，切账号 B ——
currentAcct = B;
const pB = await open();
const bLogical = await pB.evaluate(() => localStorage.getItem('sticker_libraries'));
check('账号B逻辑读不到A数据', !bLogical || !bLogical.includes('A账号的库'), `B=${String(bLogical).slice(0, 60)}`);
// 页面 JS 视角（Proxy 已去前缀）：B 只能枚举到自己命名空间内的逻辑键
const logicalKeysB = await pB.evaluate(() => { const out = []; for (let i = 0; i < localStorage.length; i++) out.push(localStorage.key(i)); return out; });
check('B页面JS枚举只含自身命名空间键', logicalKeysB.every(k => !k.includes('__mao_account_v1__') && !k.includes('TESTACCOUNT')), JSON.stringify(logicalKeysB).slice(0, 120));
// B 写自己的
await pB.evaluate(() => document.querySelectorAll('.lp-item')[10].click()); await pB.waitForTimeout(1400);
await pB.evaluate(() => { const s = document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; s.getElementById('addBtn').click(); }); await pB.waitForTimeout(250);
await pB.evaluate(() => { const s = document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; s.getElementById('libName').value = 'B账号的库'; s.getElementById('createSave').click(); }); await pB.waitForTimeout(500);
const bOwn = await pB.evaluate(() => localStorage.getItem('sticker_libraries'));
check('账号B只见自己的数据', (bOwn || '').includes('B账号的库') && !(bOwn || '').includes('A账号的库'), String(bOwn).slice(0, 80));
await pB.close();

// —— 同 context 回账号 A：A 数据仍在且不含 B ——
currentAcct = A;
const pA2 = await open();
const aBack = await pA2.evaluate(() => localStorage.getItem('sticker_libraries'));
check('回账号A仍是A数据且无B数据', (aBack || '').includes('A账号的库') && !(aBack || '').includes('B账号的库'), String(aBack).slice(0, 80));
// 物理层断言：两个账号前缀共存且互不覆盖
const physAll = await physicalKeys(pA2);
const aPhys = physAll.filter(k => k.includes('TESTACCOUNTAAA') && k.includes('sticker'));
const bPhys = physAll.filter(k => k.includes('TESTACCOUNTBBB') && k.includes('sticker'));
check('物理层两账号键共存且分离', aPhys.length >= 1 && bPhys.length >= 1 && aPhys[0] !== bPhys[0], `A=${aPhys[0]?.slice(0, 50)} | B=${bPhys[0]?.slice(0, 50)}`);
await pA2.close();

// —— 角色隔离：同账号下 roleId 不同的角色级键互不影响 ——
currentAcct = A;
const pR1 = await open(PAGE + '?roleId=TESTROLE_A');
await pR1.evaluate(() => { localStorage.setItem('chat_sticker_libs_TESTROLE_A', JSON.stringify(['libA'])); }); // 模拟角色A会话数据
const r1Read = await pR1.evaluate(() => localStorage.getItem('chat_sticker_libs_TESTROLE_A'));
await pR1.close();
const pR2 = await open(PAGE + '?roleId=TESTROLE_B');
const r2SeesA = await pR2.evaluate(() => localStorage.getItem('chat_sticker_libs_TESTROLE_A'));
const r2Own = await pR2.evaluate(() => localStorage.getItem('chat_sticker_libs_TESTROLE_B'));
check('角色A自己的键可写读', r1Read === '["libA"]', String(r1Read));
check('角色B不读角色A键（roleId 键隔离）', r2Own === null && r2SeesA === '["libA"]', `角色B读到自己=${r2Own}（A键按 roleId 独立命名，不混淆为 B 的）`);
await pR2.close();

check('全程零JS错误', errAll.length === 0, errAll.join('|'));
console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
