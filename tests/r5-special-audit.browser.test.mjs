// 第五轮：特殊消息组件正式业务审计（位置分享 / 虚拟亲属卡 / 心声 / 正在输入 / 纪念日）
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await context.route('**/api/accounts/me', r => r.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
  // Match the server-injected identity for this synthetic, loopback-only protected page.
  await context.route(url=>url.origin===server.origin&&url.pathname==='/chat/v21/r21.html',async route=>{
    const response=await route.fetch();
    const html=(await response.text()).replace(/<head>/i,'$&<meta name="mao-account-id" content="MAO-FOUNDER000001"><meta name="mao-account-role" content="super_admin"><script src="/shared/js/mao-account-scope.js"><'+'/script>');
    await route.fulfill({response,body:html});
  });
  await context.addInitScript(() => {
    if (localStorage.getItem('__r5_special_seed')) return;
    localStorage.setItem('__r5_special_seed', '1');
    localStorage.setItem('myProfile', JSON.stringify({ nickname: '本人' }));
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'A', name: '林深', persona: '安静' }]));
    localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'k', model: 'm' }));
    const t = Date.now() - 10000;
    localStorage.setItem('chat_history_A', JSON.stringify([
      { mid: 'loc_seed', role: 'assistant', type: 'location', text: '札幌钟楼', address: '大通西 1 丁目', coord: '43.0600, 141.3500', location: { virtual: true }, time: t },
      { mid: 'fam_seed', role: 'assistant', type: 'family', gift: { name: '2,000.00', tag: '亲属卡' }, text: '[亲属卡] 2,000.00', accepted: false, time: t + 1000 },
      { mid: 'fam_live', role: 'assistant', senderName: '林深', type: 'family', actionId: 'r5-synthetic-linked', familyWallet: { id: 'rfc_r21:' + JSON.stringify(['A', 'r5-synthetic-linked']), amount: 1800 }, gift: { name: '1,800.00', tag: '亲属卡' }, text: '[亲属卡] 1,800.00', accepted: false, time: t + 1500 },
      { mid: 'anni_seed', role: 'assistant', type: 'anniversary', anniversary: { name: '相识纪念日', date: '2026-12-19' }, text: '[纪念日] 相识纪念日', time: t + 2000 }
    ]));
    try { Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition() { window.__r5GeoCalled = true; throw new Error('must not request real GPS'); } } }); } catch (_) {}
  });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(server.origin + '/chat/v21/r21.html?id=A&type=role', { waitUntil: 'domcontentloaded' });
  await page.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 15000 });
  if (!(await page.locator('#p-chat.active').count())) { await page.evaluate(() => window.openChat('A')); await page.locator('#p-chat.active').waitFor({ timeout: 8000 }); }
  await page.waitForTimeout(450);

  // 位置分享原稿组件：.location-slip / 坐标；点击查看详情
  const loc = page.locator('#chatStream .location-slip').first();
  await loc.waitFor({ timeout: 5000 });
  assert.match(await loc.innerText(), /札幌钟楼/);
  assert.match(await loc.innerText(), /43\.0600/);
  await loc.tap();
  await page.locator('#overlay.active').waitFor({ timeout: 3000 });
  assert.match(await page.locator('#overlay').innerText(), /大通西 1 丁目/);
  await page.locator('#overlay .close').tap();
  await page.waitForTimeout(200);

  // Unlinked legacy history is still visible. It must not claim activation
  // or create a wallet card just by toggling a chat flag.
  const oldFamily = page.locator('#chatStream .ticket.family').filter({ hasText: '2,000.00' });
  assert.match(await oldFamily.innerText(), /RELATIVE CARD/);
  await oldFamily.tap();
  await page.locator('#overlay button', { hasText: '激活' }).tap();
  await page.getByText('这张旧聊天卡未关联钱包，请让角色重新发卡',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_A')||'[]').find(m=>m.mid==='fam_seed').accepted),false);
  assert.equal(await page.evaluate(()=>window.RoleFamilyCards.readAll().length),0);
  await page.locator('#overlay button.close',{hasText:'[ CLOSE ]'}).tap();

  // A linked role-issued card must activate in the real wallet and mirror
  // into the chat, and remain active exactly once across refresh.
  const family = page.locator('#chatStream .ticket.family').filter({ hasText: '1,800.00' });
  await family.tap();
  await page.locator('#overlay button', { hasText: '激活' }).tap();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').some(m => m.mid === 'fam_live' && m.accepted === true), null, { timeout: 5000 });
  assert.match(await family.innerText(), /\[ 已激活 \]/);
  const walletSnapshot=()=>page.evaluate(()=>window.RoleFamilyCards.readAll().map(c=>({roleId:c.roleId,status:c.status,amount:c.monthlyLimit})));
  assert.deepEqual(await walletSnapshot(),[{roleId:'A',status:'active',amount:1800}]);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 10000 });
  if (!(await page.locator('#p-chat.active').count())) { await page.evaluate(() => window.openChat('A')); await page.locator('#p-chat.active').waitFor({ timeout: 8000 }); }
  await family.waitFor();
  assert.match(await family.innerText(), /\[ 已激活 \]/);
  assert.deepEqual(await walletSnapshot(),[{roleId:'A',status:'active',amount:1800}]);

  // 纪念日原稿 .anniversary
  assert.match(await page.locator('#chatStream .anniversary').first().innerText(), /12 \. 19/);
  assert.match(await page.locator('#chatStream .anniversary').first().innerText(), /相识纪念日/);

  // 正式虚拟位置发送：不调用真实 GPS，写入正式历史并渲染 .location-slip
  await page.evaluate(() => window.matrixAction(7));
  await page.locator('#r4LocName').fill('旧书店二楼');
  await page.locator('#r4LocDesc').fill('窗边靠街的位置');
  await page.locator('#overlay button.primary').tap();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').some(m => m.type === 'location' && m.text === '旧书店二楼'), null, { timeout: 5000 });
  await page.waitForTimeout(250);
  const lastLoc = page.locator('#chatStream .location-slip').last();
  assert.match(await lastLoc.innerText(), /旧书店二楼/);
  assert.match(await lastLoc.innerText(), /窗边靠街的位置/);
  assert.equal(await page.evaluate(() => window.__r5GeoCalled === true), false, '虚拟位置不得请求真实 GPS');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 10000 });
  if (!(await page.locator('#p-chat.active').count())) { await page.evaluate(() => window.openChat('A')); await page.locator('#p-chat.active').waitFor({ timeout: 8000 }); }
  await page.waitForTimeout(350);
  assert.match(await page.locator('#chatStream .location-slip').last().innerText(), /旧书店二楼/);
  assert.deepEqual(errors, []);
  console.log('PASS R5 special message components formal wiring');
} finally {
  await browser?.close();
  await server.close();
}
