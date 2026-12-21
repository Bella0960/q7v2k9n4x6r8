import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const engine = process.env.ENGINE || 'chromium', apple = engine === 'webkit';
const browser = await (apple ? webkit : chromium).launch({
  executablePath: (apple ? process.env.WEBKIT_PATH : process.env.CHROMIUM_PATH) || undefined,
});
const server = await startPwaBuiltServer({ root: process.env.DIST || 'dist' });
const roles = [
  { id: 'fixture-east', name: '测试角色甲', avatar: '/fixture/one.svg', prose: '“只在甲的赴约里。”' },
  { id: 'fixture-west', name: '测试角色乙', avatar: '/fixture/two.svg', prose: '“只在乙的赴约里。”' },
];
const stale = 'fixture-deleted';
try {
  const ctx = await browser.newContext({ ...devices[apple ? 'iPhone 13' : 'Pixel 7'], serviceWorkers: 'block' });
  let unexpectedApi = 0;
  await ctx.route(/^https?:\/\//, r => r.request().url().startsWith(server.origin + '/') ? r.continue() : r.abort());
  await ctx.route('**/api/accounts/me', r => r.fulfill({ json: { ok:true, account:{ id:'MAO-FOUNDER000001', role:'super_admin',status:'active' } } }));
  await ctx.route('**/fixture/*.svg', r => r.fulfill({ contentType:'image/svg+xml', body:'<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><rect width="12" height="12" fill="gray"/></svg>' }));
  await ctx.route('**/api/**', r => {
    if (r.request().url().endsWith('/api/accounts/me')) return r.fallback();
    if (r.request().method() === 'POST' && /generate|completions/i.test(r.request().url())) unexpectedApi++;
    return r.fulfill({ status:404, json:{ ok:false } });
  });
  await ctx.addInitScript(({ roles, stale }) => {
    if (localStorage.getItem('__date_role_fixture')) return;
    localStorage.setItem('__date_role_fixture','1');
    localStorage.setItem('ai_custom_characters',JSON.stringify(roles));
    for (const [i,r] of roles.entries()) {
      const entries = Array.from({length:i+1}, (_,j) => ({mid:r.id+j,role:'assistant',mode:'date',text:r.prose,time:1700000000000+j}));
      localStorage.setItem('chat_history_'+r.id,JSON.stringify(entries));
    }
    localStorage.setItem('chat_history_'+stale,JSON.stringify([{mid:'stale',role:'assistant',mode:'date',text:'“不得显示的已删除数据。”',time:1700000000000}]));
  },{ roles, stale });
  const page = await ctx.newPage();
  page.setDefaultTimeout(14000);
  for (const [i,r] of roles.entries()) {
    const other = roles[1-i];
    await page.goto(server.origin + '/chat/v21/r21.html?' + new URLSearchParams({ type:'role', chat:r.id, name:r.name }));
    await page.waitForFunction(() => typeof window.openRoleDate === 'function');
    await page.locator('#p-chat .chat-head').getByText(r.name,{exact:true}).first().tap();
    await page.evaluate(id => localStorage.setItem('phone_current_contact',id), other.id);
    await page.locator('#chatModeSheet [data-chat-mode=offline]').tap();
    await page.waitForURL(url => url.pathname.endsWith('/chat/date/date.html') && url.searchParams.get('id')===r.id);
    await page.locator('#story .v10-dialogue .text').first().waitFor();
    assert.equal(await page.locator('#byName').textContent(),r.name);
    assert.equal(await page.locator('#characterPortrait img').getAttribute('src'),r.avatar);
    assert.ok(await page.locator('#characterPortrait img').evaluate(img=>img.complete&&img.naturalWidth>0));
    const original = await page.locator('#story .v10-dialogue .text').allTextContents();
    assert.deepEqual(original,Array(i+1).fill(r.prose));
    const snapshot = await page.evaluate(ids => ids.map(id => localStorage.getItem('chat_history_'+id)),roles.map(x=>x.id));
    await page.keyboard.press('Alt+ArrowRight');
    const drawer = page.locator('#drawer');
    await drawer.locator('summary').filter({hasText:'生成与叙事'}).tap();
    await drawer.locator('summary').filter({hasText:'回复长度'}).tap();
    for (const length of [200,1200]) {
      await drawer.locator(`[data-length="${length}"]`).tap();
      assert.equal(await page.locator('#wordCount').inputValue(),String(length));
      assert.deepEqual(await page.locator('#story .v10-dialogue .text').allTextContents(), original);
    }
    await page.keyboard.press('Escape');
    assert.deepEqual(await page.evaluate(ids => ids.map(id => localStorage.getItem('chat_history_'+id)),roles.map(x=>x.id)),snapshot);
    await page.locator('#backLink').tap();
    await page.waitForURL(url=>url.pathname.endsWith('/chat/v21/r21.html')&&url.searchParams.get('chat')===r.id&&url.searchParams.get('name')===r.name);
  }

  await page.evaluate(({ valid, stale }) => {
    localStorage.setItem('phone_current_contact',valid);
    localStorage.removeItem('chat_mode_'+stale);
  },{ valid:roles[0].id, stale });
  const old = await page.evaluate(id=>localStorage.getItem('chat_history_'+id),stale);
  await page.goto(server.origin+'/chat/date/date.html?id='+stale+'&from=chat');
  await page.getByText('这位角色已不存在或不可用。',{exact:true}).waitFor();
  assert.equal(await page.locator('#dateForm').isVisible(),false);
  assert.equal(await page.locator('#story .v10-dialogue').count(),0);
  assert.equal(await page.evaluate(id=>localStorage.getItem('chat_mode_'+id),stale),null);
  assert.equal(await page.evaluate(id=>localStorage.getItem('chat_history_'+id),stale),old);
  assert.match(await page.locator('#backLink').getAttribute('href'),/index\.html$/);

  // Only the intentional desktop entry may choose a fallback. Here the current
  // and previous IDs are stale, so the valid role with more records wins.
  await page.evaluate(id=>{
    localStorage.setItem('phone_current_contact',id);
    localStorage.setItem('date_last_role',JSON.stringify(id));
  },stale);
  await page.goto(server.origin+'/index.html');
  const tile=page.locator('[data-drag="app_date"]').first();
  await tile.scrollIntoViewIfNeeded();
  await tile.tap();
  await page.waitForURL(url=>url.pathname.endsWith('/chat/date/date.html')&&url.searchParams.get('id')===roles[1].id);
  assert.equal(await page.locator('#byName').textContent(),roles[1].name);
  assert.deepEqual(await page.locator('#story .v10-dialogue .text').allTextContents(),Array(2).fill(roles[1].prose));
  assert.equal(unexpectedApi,0);
  console.log('PASS',engine,'two role-title entries, title/avatar/history/back identity, length presets, stale-ID guard, desktop fallback');
} finally {
  await browser.close();
  await server.close();
}
