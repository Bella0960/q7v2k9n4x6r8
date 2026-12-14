import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:5173/settings/settings.html';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const c = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
await c.route('**/*', r => { const u = r.request().url(); if (!u.startsWith('http://127.0.0.1:5173/')) return r.abort(); if (u.includes('/api/')) return r.fulfill({status:200,contentType:'application/json',body:'{}'}); return r.continue(); });
const p = await c.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 120)));
await p.goto(BASE, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(500);
let pass = 0, fail = 0;
const check = (name, ok, extra='') => { console.log((ok?'PASS':'FAIL')+' '+name+(extra?' :: '+extra:'')); ok?pass++:fail++; };

// 进入贴纸屏（第11项，index 10）
await p.evaluate(() => document.querySelectorAll('.lp-item')[10].click());
await p.waitForTimeout(1200);
check('进入贴纸管理屏', await p.evaluate(() => document.querySelector('.screen:not([inert]) .scr-title')?.textContent === '贴纸管理'));
check('真实账号ID注入', await p.evaluate(() => !!window.__V9_DIAG__), await p.evaluate(() => JSON.stringify(window.__V9_DIAG__)));

// 空态
check('贴纸库真实空态', await p.evaluate(() => document.querySelectorAll('#stickerLibraries .sticker-item').length === 1 && document.querySelector('#stickerLibraries').textContent.includes('尚无贴纸库')));

// 打开新建浮层
await p.evaluate(() => window.createStickerLibrary());
await p.waitForTimeout(300);
check('打开新建浮层', await p.evaluate(() => document.getElementById('stickerAddOverlay').classList.contains('active')));

// 退出方式1：取消按钮
await p.click('#stickerAddCancel');
await p.waitForTimeout(200);
check('取消按钮退出', await p.evaluate(() => !document.getElementById('stickerAddOverlay').classList.contains('active')));

// 退出方式2：Escape
await p.evaluate(() => window.createStickerLibrary());
await p.waitForTimeout(200);
await p.keyboard.press('Escape');
await p.waitForTimeout(200);
check('Escape退出', await p.evaluate(() => !document.getElementById('stickerAddOverlay').classList.contains('active')));

// 退出方式3：点遮罩
await p.evaluate(() => window.createStickerLibrary());
await p.waitForTimeout(200);
await p.mouse.click(10, 10);
await p.waitForTimeout(200);
check('点遮罩退出', await p.evaluate(() => !document.getElementById('stickerAddOverlay').classList.contains('active')));

// 创建真实库
await p.evaluate(() => window.createStickerLibrary());
await p.waitForTimeout(200);
await p.fill('#stickerLibName', '冬季测试库');
await p.click('#stickerAddConfirm');
await p.waitForTimeout(300);
const created = await p.evaluate(() => ({
  libs: JSON.parse(localStorage.getItem('sticker_libraries') || '[]'),
  shown: document.querySelector('#stickerLibraries').textContent,
  overlayClosed: !document.getElementById('stickerAddOverlay').classList.contains('active')
}));
check('创建库真实落盘', created.libs.length === 1 && created.libs[0].name === '冬季测试库', JSON.stringify(created.libs));
check('创建后浮层关闭', created.overlayClosed);
check('创建后UI刷新', created.shown.includes('冬季测试库'));

// 刷新恢复
await p.reload({ waitUntil: 'domcontentloaded' });
await p.waitForTimeout(500);
await p.evaluate(() => document.querySelectorAll('.lp-item')[10].click());
await p.waitForTimeout(1200);
check('刷新后库恢复', await p.evaluate(() => document.querySelector('#stickerLibraries').textContent.includes('冬季测试库')));

// 逐级返回：贴纸屏 -> back to launchpad
await p.evaluate(() => backToIndex ? backToIndex() : document.getElementById('backBtn')?.click());
await p.waitForTimeout(1000);
check('贴纸屏返回桌面', await p.evaluate(() => !document.getElementById('deck').classList.contains('active')), await p.evaluate(() => document.getElementById('deck').classList.contains('active')+' active'));

check('零JS错误', errs.length === 0, errs.join('|'));
console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
