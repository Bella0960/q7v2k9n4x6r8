// 设置 V9 十三屏导航核验（适配 V9 正式界面：13 个 Shadow DOM 签收页，无 iframe）
import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:5173/settings/settings.html';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const c = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block' });
await c.route('**/*', r => {
  const u = r.request().url();
  if (!u.startsWith('http://127.0.0.1:5173/')) return r.abort();
  if (u.includes('/api/')) return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":false,"error":{"code":"UNAUTHENTICATED"}}' });
  return r.continue();
});
const p = await c.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 120)));
await p.goto(BASE, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(500);
let pass = 0, fail = 0; const check = (n, ok, x = '') => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + n + (x ? ' :: ' + x : '')); ok ? pass++ : fail++; };

const titles = ['账户安全', 'AI 与连接', '语音合成', '云端与设备', '外观与显示', '正则过滤', '伴侣协议', '外部工具与插件', '对话体验', '通话设置', '贴纸管理', '数据与备份', '高级工具'];
const goto = async index => {
  const key = String(index + 1).padStart(2, '0');
  for (let attempt = 0; attempt < 3; attempt++) {
    await p.evaluate(() => { if (typeof backToIndex === 'function') backToIndex(); });
    await p.waitForTimeout(700);
    await p.evaluate(idx => {
      const item = document.querySelector(`.lp-item[data-idx="${idx}"]`);
      if (typeof enterPage === 'function' && item) enterPage(idx, item);
    }, index);
    await p.waitForTimeout(1000);
    const ready = await p.evaluate(k => {
      const host = document.querySelector(`.v9-shadow-host[data-v9-page="${k}"]`);
      if (!host) return false;
      if (!host.shadowRoot && window.__V9_MOUNT__) window.__V9_MOUNT__.mountPage(k);
      return Boolean(host.shadowRoot);
    }, key);
    if (ready) return;
  }
};

// 逐屏进入 → 校验 shadow 层标题与可见性 → 返回
for (let i = 0; i < 13; i++) {
  await goto(i);
  const key = String(i + 1).padStart(2, '0');
  const state = await p.evaluate(k => {
    const host = document.querySelector(`.v9-shadow-host[data-v9-page="${k}"]`);
    if (!host || !host.shadowRoot) return { mounted: false, visible: false, title: '' };
    const rect = host.getBoundingClientRect();
    const heading = host.shadowRoot.querySelector('h1, .nav-title');
    return {
      mounted: true,
      visible: rect.height > 0 && getComputedStyle(host).display !== 'none',
      title: heading ? String(heading.textContent || '').trim() : ''
    };
  }, key);
  // 10 屏签收版标题为「通话」（副标 CALL / SETTINGS），与索引名「通话设置」并存，属冻结设计。
  const accept = i === 9 ? ['通话设置', '通话'] : [titles[i]];
  const ok = state.mounted && state.visible && accept.some(text => state.title.includes(text));
  check('屏' + (i + 1) + ' ' + titles[i], ok, `${state.title || '(空)'} visible=${state.visible}`);
}

// 二级子页：打开 → 返回（外观页 05 的壁纸管理）
await goto(4);
await p.evaluate(() => {
  const root = document.querySelector('.v9-shadow-host[data-v9-page="05"]').shadowRoot;
  root.querySelector('[data-open="wallpaperPage"]').click();
});
await p.waitForTimeout(400);
const opened = await p.evaluate(() => {
  const root = document.querySelector('.v9-shadow-host[data-v9-page="05"]').shadowRoot;
  const page = root.getElementById('wallpaperPage');
  return page.classList.contains('active') && page.getAttribute('aria-hidden') === 'false';
});
check('二级页打开（壁纸管理）', opened, String(opened));
await p.evaluate(() => {
  const root = document.querySelector('.v9-shadow-host[data-v9-page="05"]').shadowRoot;
  root.querySelector('#wallpaperPage [data-close]').click();
});
await p.waitForTimeout(300);
const closed = await p.evaluate(() => {
  const page = document.querySelector('.v9-shadow-host[data-v9-page="05"]').shadowRoot.getElementById('wallpaperPage');
  return !page.classList.contains('active');
});
check('二级页返回', closed, String(closed));

check('零JS错误', errs.length === 0, errs.join('|'));
console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
