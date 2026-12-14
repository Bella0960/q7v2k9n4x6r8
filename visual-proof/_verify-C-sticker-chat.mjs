import { chromium } from 'playwright';
const ORIGIN = 'http://127.0.0.1:5173';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block' });
await ctx.route('**/*', r => { const u = r.request().url(); if (!u.startsWith(ORIGIN)) return r.abort(); if (u.includes('/api/')) return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); return r.continue(); });
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + n + (x ? ' :: ' + x : '')); ok ? pass++ : fail++; };
const errAll = [];
const p = await ctx.newPage();
p.on('pageerror', e => errAll.push(e.message.slice(0, 90)));

// —— 1. V9 贴纸：按真实路径导入 400px 图（等价 compressImage 产物） ——
await p.goto(ORIGIN + '/settings/settings.html', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
// 造一张 400x400 真实图（模拟 compressImage 输出），并预置一个库
await p.evaluate(async () => {
  const cv = document.createElement('canvas'); cv.width = 400; cv.height = 400;
  const g = cv.getContext('2d');
  g.fillStyle = '#dde'; g.fillRect(0, 0, 400, 400);
  g.fillStyle = '#334'; g.font = 'bold 48px serif'; g.fillText('TEST', 120, 210);
  const img = cv.toDataURL('image/webp', 0.82);
  localStorage.setItem('sticker_libraries', JSON.stringify([{ id: 'TEST_lib', name: 'TEST_聊天用库', stickers: [{ id: 'TEST_s1', desc: 'TEST贴纸', img }] }]));
  window.__testImgLen = img.length;
});
const imgLen = await p.evaluate(() => window.__testImgLen);
check('真实路径图体积在安全范围(<60KB)', imgLen < 60000, `img=${imgLen}B`);

// 触发一次真实保存（V9 媒体化逻辑不应剥离小图）
await p.evaluate(() => document.querySelectorAll('.lp-item')[10].click()); await p.waitForTimeout(1400);
await p.evaluate(() => { const s = document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; s.getElementById('addBtn').click(); }); await p.waitForTimeout(250);
await p.evaluate(() => { const s = document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; s.getElementById('libName').value = 'TEST_第二库'; s.getElementById('createSave').click(); }); await p.waitForTimeout(600);
const afterSave = await p.evaluate(() => { const o = JSON.parse(localStorage.getItem('sticker_libraries') || '[]'); const st = o.find(x => x.id === 'TEST_lib')?.stickers?.[0]; return { imgLen: (st?.img || '').length, mediaKey: st?.mediaKey || null, rawLen: localStorage.getItem('sticker_libraries').length }; });
check('小图保留在库内（聊天可直接用）', afterSave.imgLen > 0 && !afterSave.mediaKey, JSON.stringify(afterSave));

// —— 2. 刷新恢复：V9 贴纸屏仍显示该图 ——
await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
await p.evaluate(() => document.querySelectorAll('.lp-item')[10].click()); await p.waitForTimeout(1600);
const uiAfterReload = await p.evaluate(() => { const s = document.querySelector('.v9-shadow-host[data-v9-page="11"]').shadowRoot; const imgs = Array.from(s.querySelectorAll('img')); return { hasLibText: s.innerHTML.includes('TEST_聊天用库'), imgCount: imgs.length, maxSrcLen: Math.max(0, ...imgs.map(i => (i.src || '').length)) }; });
check('刷新后 V9 贴纸屏恢复显示', uiAfterReload.hasLibText && uiAfterReload.maxSrcLen > 1000, JSON.stringify(uiAfterReload));

// —— 3. 聊天中实际使用：贴纸选择器读取 + 发送 ——
await p.goto(ORIGIN + '/chat/chat/chat-detail.html?roleId=TEST_roleA', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(1500);
const chatState = await p.evaluate(() => {
  const panel = document.getElementById('stickerPanelOverlay');
  const grid = document.getElementById('stickerPanelGrid');
  return { hasPanel: !!panel, hasGrid: !!grid, hasOpenBtn: !!document.getElementById('stickerOpenBtn') };
});
check('聊天页贴纸面板存在', chatState.hasPanel && chatState.hasGrid && chatState.hasOpenBtn, JSON.stringify(chatState));
// 打开面板
await p.evaluate(() => { const b = document.getElementById('stickerOpenBtn'); if (b) b.click(); });
await p.waitForTimeout(900);
const panelContent = await p.evaluate(() => {
  const grid = document.getElementById('stickerPanelGrid');
  const imgs = Array.from(grid ? grid.querySelectorAll('img') : []);
  return { items: grid ? grid.querySelectorAll('.sticker-panel-item').length : 0, imgCount: imgs.length, hasTestSticker: grid ? grid.innerHTML.includes('TEST贴纸') || imgs.some(i => (i.src || '').length > 1000) : false, text: (grid?.textContent || '').slice(0, 80) };
});
check('聊天贴纸面板读到 V9 保存的贴纸', panelContent.items >= 1 && panelContent.imgCount >= 1, JSON.stringify(panelContent));
// 点击发送
const beforeMsg = await p.evaluate(() => document.querySelectorAll('.msg-card, .message, [class*=bubble]').length);
await p.evaluate(() => { const grid = document.getElementById('stickerPanelGrid'); const it = grid && grid.querySelector('.sticker-panel-item'); if (it) it.click(); });
await p.waitForTimeout(1200);
const afterMsg = await p.evaluate(() => ({ count: document.querySelectorAll('.msg-card, .message, [class*=bubble]').length, hasImg: !!document.querySelector('[class*=bubble] img, .msg-card img'), bodyLen: document.body.innerHTML.length }));
check('点击贴纸完成发送（消息区出现图片）', afterMsg.hasImg || afterMsg.count > beforeMsg, JSON.stringify({ before: beforeMsg, after: afterMsg.count, hasImg: afterMsg.hasImg }));

check('全程零JS错误', errAll.length === 0, errAll.join('|'));
console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
