import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:5173/settings/settings.html';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const c = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
await c.route('**/*', r => { const u = r.request().url(); if (!u.startsWith('http://127.0.0.1:5173/')) return r.abort(); if (u.includes('/api/')) return r.fulfill({status:200,contentType:'application/json',body:'{}'}); return r.continue(); });
const p = await c.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 120)));
await p.goto(BASE, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(500);
let pass=0, fail=0; const check=(n,ok,x='')=>{console.log((ok?'PASS':'FAIL')+' '+n+(x?' :: '+x:''));ok?pass++:fail++;};
const S = () => p.evaluate(() => document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot);

// 进入贴纸屏
await p.evaluate(() => document.querySelectorAll('.lp-item')[10].click());
await p.waitForTimeout(1300);
check('贴纸屏挂载', await p.evaluate(() => window.__V9_MOUNT__.mounted.includes('11')));
check('真实存储键', (await p.evaluate(() => window.__stickerPreview?.storageKey)) === 'sticker_libraries');

// 新建贴纸集（通过 shadow DOM）
let sr = await S();
await p.evaluate(() => { const sr = document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; sr.getElementById('addBtn').click(); });
await p.waitForTimeout(200);
sr = await S();
// addBtn 直接开 createOverlay? 看逻辑：addBtn→若currentLibId则open methodOverlay，否则createOverlay
check('新建浮层打开', await p.evaluate(() => { const sr=document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; return sr.getElementById('createOverlay').getAttribute('aria-hidden')==='false'; }));

await p.evaluate(() => { const sr=document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; sr.getElementById('libName').value='冬季表情'; sr.getElementById('createSave').click(); });
await p.waitForTimeout(300);
const created = await p.evaluate(() => ({ libs: window.__stickerPreview.getLibraries(), stored: JSON.parse(localStorage.getItem('sticker_libraries')||'[]') }));
check('新建集真实落盘', created.libs.length===1 && created.libs[0].name==='冬季表情', JSON.stringify(created.libs));
check('本地键与预览键同源', created.stored.length===1);

// 进入库（逐级深入）
await p.evaluate(() => { const sr=document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; const row=sr.querySelector('.main .library-row,[data-lib-id]'); if(row)row.click(); });
await p.waitForTimeout(300);
check('进入库后返回键可见', await p.evaluate(() => { const sr=document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; return getComputedStyle(sr.getElementById('backBtn')).visibility==='visible'; }));

// 逐级返回
await p.evaluate(() => { const sr=document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; sr.getElementById('backBtn').click(); });
await p.waitForTimeout(300);
check('逐级返回到库列表', await p.evaluate(() => { const sr=document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; return getComputedStyle(sr.getElementById('backBtn')).visibility==='hidden'; }));

// Escape 关闭浮层
await p.evaluate(() => { const sr=document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; sr.getElementById('addBtn').click(); });
await p.waitForTimeout(150);
await p.keyboard.press('Escape');
await p.waitForTimeout(200);
check('Escape关闭浮层', await p.evaluate(() => { const sr=document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; return sr.getElementById('createOverlay').getAttribute('aria-hidden')==='true'; }));

// 刷新恢复
await p.reload({waitUntil:'domcontentloaded'});await p.waitForTimeout(500);
await p.evaluate(() => document.querySelectorAll('.lp-item')[10].click());await p.waitForTimeout(1300);
check('刷新后库恢复', await p.evaluate(() => window.__stickerPreview.getLibraries().length===1));
check('零JS错误', errs.length===0, errs.join('|'));
console.log('RESULT pass='+pass+' fail='+fail);
await br.close();
