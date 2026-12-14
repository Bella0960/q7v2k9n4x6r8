import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:5173/settings/settings.html';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const c = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block' });
await c.route('**/*', r => { const u = r.request().url(); if (!u.startsWith('http://127.0.0.1:5173/')) return r.abort(); if (u.includes('/api/')) return r.fulfill({status:200,contentType:'application/json',body:'{}'}); return r.continue(); });
const p = await c.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 120)));
await p.goto(BASE, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(500);
let pass=0,fail=0; const check=(n,ok,x='')=>{console.log((ok?'PASS':'FAIL')+' '+n+(x?' :: '+x:''));ok?pass++:fail++;};

const titles = ['账户安全','AI 与连接','语音合成','云端与设备','外观与显示','正则过滤','伴侣协议','外部工具与插件','对话体验','通话设置','贴纸管理','数据与备份','高级工具'];
// 逐屏进入→返回
for (let i=0;i<13;i++){
  await p.evaluate(idx => document.querySelectorAll('.lp-item')[idx].click(), i);
  await p.waitForTimeout(1250);
  const t = await p.evaluate(() => document.querySelector('.screen:not([inert]) .scr-title')?.textContent);
  const ok = t === titles[i];
  check('屏'+(i+1)+' '+titles[i], ok, t||'(空)');
  // 返回
  await p.evaluate(() => { if (window.backToIndex) backToIndex(); });
  await p.waitForTimeout(1250);
}
// 二级子页：随便找几个 [ CONFIG ] 打开再返回
await p.evaluate(() => document.querySelectorAll('.lp-item')[0].click());
await p.waitForTimeout(1250);
await p.evaluate(() => openSubPage('api-profiles'));
await p.waitForTimeout(300);
check('二级页打开', await p.evaluate(() => !!document.getElementById('sub-api-profiles')?.classList.contains('active')));
await p.evaluate(() => closeSubPage());
await p.waitForTimeout(300);
check('二级页返回', await p.evaluate(() => !document.getElementById('sub-api-profiles')?.classList.contains('active')));
check('零JS错误', errs.length===0, errs.join('|'));
console.log('RESULT pass='+pass+' fail='+fail);
await br.close();
