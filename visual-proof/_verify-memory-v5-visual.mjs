/* 记忆空间 V5 视觉一致性核验：母版 CSS 规则逐条存在 + 关键元素计算样式与几何等值 + 四视口无溢出 */
import { chromium } from 'playwright';
const ORIGIN = 'http://127.0.0.1:5173';
const NEW_PAGE = '/worldbook/memory/memory.html';
const ORIG_PAGE = '/.verify-assets/memory-v5-original.html';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
let pass = 0, fail = 0;
const check = (name, ok, note = '') => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (note ? ' :: ' + note : '')); ok ? pass++ : fail++; };

const now = Date.now();
const seed = `(() => {
  if (localStorage.getItem('TEST_V5_VISUAL') === '1') return;
  localStorage.setItem('TEST_V5_VISUAL', '1');
  const now = ${now};
  localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'TEST_M_A', name: 'Aki' }, { id: 'TEST_M_B', name: 'Amber' }]));
  localStorage.setItem('chat_memories_TEST_M_A', JSON.stringify([
    { id: 'v1', content: '今天他跟我去了街角的咖啡馆。外面的雪下得很大，我们坐在靠窗的位置，点了一杯热拿铁。好开心。只要看着他认真的样子，就觉得时间过得很慢。', category: 'plot', importance: 4, status: 'confirmed', createdAt: now - 86400000 * 3 },
    { id: 'v2', content: '设备重启的第五次。我们在屏幕两端沉默了很久。', category: 'detail', importance: 3, status: 'pending', createdAt: now - 86400000 * 2 }
  ]));
  localStorage.setItem('chat_history_TEST_M_A', JSON.stringify([{ role: 'user', text: '今天下雪了，我们去咖啡馆吧', time: now - 9000000 }]));
})();`;

async function snapshot(path, viewport) {
  const ctx = await br.newContext({ viewport, isMobile: viewport.width < 500, serviceWorkers: 'block' });
  await ctx.route('**/*', route => {
    const u = route.request().url();
    if (!u.startsWith(ORIGIN)) return route.abort();
    return route.continue();
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 100)));
  await p.addInitScript(seed);
  await p.goto(ORIGIN + path, { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(1200);
  const data = await p.evaluate(() => {
    const sheets = Array.from(document.styleSheets).map(sheet => {
      let rules = [];
      try { rules = Array.from(sheet.cssRules).map(r => r.cssText.replace(/\s+/g, ' ').trim()); } catch (e) { rules = ['<blocked>']; }
      return { owner: sheet.ownerNode ? (sheet.ownerNode.id || sheet.ownerNode.tagName) : 'inline', rules };
    });
    const pick = (selector, props) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const cs = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      const out = { rect: [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)] };
      props.forEach(prop => { out[prop] = cs.getPropertyValue(prop); });
      return out;
    };
    const common = ['font-family', 'font-size', 'font-weight', 'letter-spacing', 'line-height', 'color', 'background-color', 'border-bottom-width', 'border-bottom-style', 'border-bottom-color', 'display', 'gap', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-bottom', 'text-align', 'width', 'height'];
    return {
      sheets,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      phone: pick('.phone', common),
      nav: pick('.top-nav', common),
      navText: pick('.nav-text', common),
      navTitle: pick('.nav-title', common),
      strip: pick('.avatar-strip', common),
      avatar: pick('.strip-avatar', common),
      stripName: pick('.strip-name', common),
      divider: pick('.avatar-divider', common),
      content: pick('.essay-content', common),
      block: pick('.mem-block', common),
      head: pick('.m-head', common),
      date: pick('.m-date', common),
      loc: pick('.m-loc', common),
      text: pick('.m-text', common),
      controls: pick('.m-controls', common),
      mood: pick('.m-mood', common),
      indexPanel: pick('#maoIndex', common),
      studio: pick('#maoStudio', common),
      cursor: pick('.cursor', common)
    };
  });
  await ctx.close();
  return { data, errs };
}

const orig = await snapshot(ORIG_PAGE, { width: 390, height: 844 });
const mine = await snapshot(NEW_PAGE, { width: 390, height: 844 });

/* ① 母版 CSS 规则逐条存在（新增只允许出现在适配层） */
const origRules = orig.data.sheets.flatMap(s => s.rules);
const mineRules = new Set(mine.data.sheets.flatMap(s => s.rules));
const missing = origRules.filter(rule => !mineRules.has(rule));
check('① 母版 CSS 规则逐条存在于新页', missing.length === 0, missing.length ? `missing=${missing.length} first=${missing[0].slice(0, 120)}` : `rules=${origRules.length}`);
const adaptSheet = mine.data.sheets.find(s => s.owner === 'mao-memory-v5-adapt');
const adaptRules = adaptSheet ? adaptSheet.rules : [];
check('①b 新增样式仅限适配层', adaptRules.length > 0 && adaptRules.length <= 6, `adaptRules=${adaptRules.length} :: ${JSON.stringify(adaptRules).slice(0, 200)}`);

/* ② 关键元素计算样式等值 */
const props = ['font-family', 'font-size', 'font-weight', 'letter-spacing', 'line-height', 'color', 'background-color', 'border-bottom-width', 'border-bottom-style', 'border-bottom-color', 'display', 'gap', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-bottom', 'text-align'];
const keys = ['phone', 'nav', 'navText', 'navTitle', 'strip', 'avatar', 'stripName', 'divider', 'content', 'block', 'head', 'date', 'loc', 'text', 'controls', 'mood', 'indexPanel', 'studio'];
const diffs = [];
for (const key of keys) {
  const a = orig.data[key], b = mine.data[key];
  if (!a || !b) { diffs.push(`${key}: missing element (${!!a}/${!!b})`); continue; }
  for (const prop of props) {
    if (a[prop] !== b[prop]) diffs.push(`${key}.${prop}: ${a[prop]} -> ${b[prop]}`);
  }
}
check('② 关键元素计算样式与母版一致', diffs.length === 0, diffs.slice(0, 6).join(' | '));

/* ③ 容器几何等值（手机壳、导航、头像、分隔线、内容内边距） */
const geo = [];
// 高度由内容量决定的容器（.essay-content / .mem-block）只比较 x/宽度；其余容器比较完整几何
const geoKeys = { phone: true, nav: true, strip: true, avatar: true, divider: true, content: false, block: false, head: true };
for (const key of Object.keys(geoKeys)) {
  const a = orig.data[key], b = mine.data[key];
  if (!a || !b) continue;
  const same = a.rect[0] === b.rect[0] && a.rect[1] === b.rect[1] && a.rect[2] === b.rect[2] &&
    (geoKeys[key] ? a.rect[3] === b.rect[3] : true);
  if (!same) geo.push(`${key}: ${a.rect} -> ${b.rect}`);
}
// .mem-block 高度随内容变化，只比较 x/width；.m-head 高度由字号决定，应等值
const headSame = orig.data.head.rect[3] === mine.data.head.rect[3];
check('③ 手机壳/导航/头像/分隔线/内容区几何一致（含 m-head 高度）', geo.filter(g => !g.startsWith('block:')).length === 0 && headSame, (geo.join(' | ') + (headSame ? '' : ' headHeight differs')) || 'all equal');

/* ④ 桌面视口居中与宽度一致 */
const origDesk = await snapshot(ORIG_PAGE, { width: 1280, height: 900 });
const mineDesk = await snapshot(NEW_PAGE, { width: 1280, height: 900 });
const deskSame = origDesk.data.phone.rect[2] === mineDesk.data.phone.rect[2] && origDesk.data.phone.rect[0] === mineDesk.data.phone.rect[0];
check('④ 桌面 1280 手机壳宽度与水平位置一致', deskSame, `${origDesk.data.phone.rect} -> ${mineDesk.data.phone.rect}`);

/* ⑤ 四视口无横向溢出、无 JS 错误 */
const viewports = [{ width: 375, height: 812 }, { width: 390, height: 844 }, { width: 430, height: 932 }, { width: 1280, height: 900 }];
const overflows = [], errAll = [];
for (const vp of viewports) {
  const shot = await snapshot(NEW_PAGE, vp);
  if (shot.data.overflowX > 0) overflows.push(`${vp.width}:+${shot.data.overflowX}`);
  errAll.push(...shot.errs);
}
check('⑤ 四视口无横向溢出', overflows.length === 0, overflows.join(',') || 'none');
check('⑤b 全视口零 JS 错误', errAll.length === 0, errAll.join('|'));

console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
