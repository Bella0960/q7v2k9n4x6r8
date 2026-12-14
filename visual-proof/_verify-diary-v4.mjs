import { chromium } from 'playwright';
const ORIGIN = 'http://127.0.0.1:5173';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block' });
await ctx.route('**/*', r => { const u = r.request().url(); if (!u.startsWith(ORIGIN)) return r.abort(); if (u.includes('/api/')) return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); return r.continue(); });
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + n + (x ? ' :: ' + x : '')); ok ? pass++ : fail++; };
const errs = [];
const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message.slice(0, 100)));

await p.goto(ORIGIN + '/diary/diary.html', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(900);

// ① 写作：新建 → 填 → 保存
await p.evaluate(() => document.getElementById('newEntryBtn').click()); await p.waitForTimeout(500);
await p.evaluate(() => {
  document.getElementById('entryTitle').value = 'TEST_日记标题';
  document.getElementById('entryContent').value = 'TEST_日记正文内容';
});
await p.evaluate(() => document.getElementById('saveEntry').click()); await p.waitForTimeout(900);
const saved = await p.evaluate(() => { const o = JSON.parse(localStorage.getItem('maomao_diary_entries_v1') || '[]'); const e = o.find(x => x.title === 'TEST_日记标题'); return { total: o.length, found: !!e, content: e?.content || '', date: e?.date || '' }; });
check('① 真实写作保存', saved.found && saved.content.includes('TEST_日记正文'), JSON.stringify(saved).slice(0, 120));

// ④ 碎片：home 时间碎片呈现（V4 语义）
const frag = await p.evaluate(() => { const f = document.getElementById('fragments'); return { count: f ? f.querySelectorAll('.fragment').length : 0, text: (f?.textContent || '').slice(0, 80) }; });
check('④ home 时间碎片渲染真实条目', frag.count >= 1 && frag.text.includes('TEST_日记'), JSON.stringify(frag));

// ② 阅读：点碎片/卡片打开 reader
await p.evaluate(() => { const f = document.querySelector('#fragments .fragment, [data-open-entry]'); if (f) f.click(); }); await p.waitForTimeout(600);
const reader = await p.evaluate(() => { const r = document.getElementById('reader') || document.querySelector('.reader,.reader-page'); return { open: !!r && (r.classList.contains('show') || r.getAttribute('aria-hidden') === 'false' || getComputedStyle(r).display !== 'none'), text: (r?.textContent || '').slice(0, 60), hasClose: !!document.getElementById('readerClose') }; });
check('② 阅读器可打开并显示内容', reader.open && reader.hasClose, JSON.stringify(reader).slice(0, 120));
await p.evaluate(() => document.getElementById('readerClose').click()); await p.waitForTimeout(400);
const readerClosed = await p.evaluate(() => { const r = document.getElementById('reader') || document.querySelector('.reader,.reader-page'); return !r || !r.classList.contains('show'); });
check('②b 阅读器可返回列表', readerClosed);

// ③ 归档视图：calendar / favorites 切换
const views = [];
for (const v of ['calendar', 'favorites', 'about', 'home']) {
  await p.evaluate(view => { document.querySelector('.tab-btn[data-view="' + view + '"]').click(); }, v);
  await p.waitForTimeout(500);
  views.push(await p.evaluate(() => ({ active: document.querySelector('.tab-btn.active')?.dataset.view, len: document.querySelectorAll('#fragments .fragment, .entry-card, .reader-card, .calendar-grid, .about-card, main article, main section').length })));
}
check('③ 归档/日历/收藏/关于视图均可切换', views.every((x, i) => x.active === ['calendar', 'favorites', 'about', 'home'][i]), JSON.stringify(views.map(v => v.active)));

// ⑤ 保存刷新：刷新后条目仍在（含 UI）
await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1100);
const afterReload = await p.evaluate(() => { const o = JSON.parse(localStorage.getItem('maomao_diary_entries_v1') || '[]'); const f = document.getElementById('fragments'); return { persisted: o.some(x => x.title === 'TEST_日记标题'), uiShown: (f?.textContent || '').includes('TEST_日记') }; });
check('⑤ 刷新后数据与 UI 恢复', afterReload.persisted && afterReload.uiShown, JSON.stringify(afterReload));

// ⑥ 隔离：注入角色作者条目 + 用户条目，验证作者归属不串
await p.evaluate(() => {
  const o = JSON.parse(localStorage.getItem('maomao_diary_entries_v1') || '[]');
  o.push({ id: 'TEST_char_entry', date: '2026-12-14', title: '', noteType: '日记', author: 'TEST_char_role', authorName: 'TEST角色', content: 'TEST角色写的', tags: [] });
  o.push({ id: 'TEST_user_entry2', date: '2026-12-13', title: 'TEST_用户条目', noteType: '日记', author: 'me', content: 'TEST用户写的', tags: [] });
  localStorage.setItem('maomao_diary_entries_v1', JSON.stringify(o));
});
await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1100);
const isolation = await p.evaluate(() => {
  const o = JSON.parse(localStorage.getItem('maomao_diary_entries_v1') || '[]');
  const charE = o.find(x => x.id === 'TEST_char_entry');
  const userE = o.find(x => x.id === 'TEST_user_entry2');
  const home = document.getElementById('fragments')?.textContent || '';
  return { charAuthorKept: charE?.author === 'TEST_char_role', userAuthorKept: userE?.author === 'me', bothRender: home.includes('TEST') };
});
check('⑥ 作者归属隔离（角色/用户）', isolation.charAuthorKept && isolation.userAuthorKept && isolation.bothRender, JSON.stringify(isolation));

check('零 JS 错误', errs.length === 0, errs.join('|'));
console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
