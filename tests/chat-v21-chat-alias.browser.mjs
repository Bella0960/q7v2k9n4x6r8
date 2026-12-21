// Live R21 single-chat entry and real settings controls, with local synthetic records.
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple = process.env.ENGINE === 'webkit';
const browser = await (apple ? webkit.launch() : chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const server = await startPwaBuiltServer({root:process.env.DIST||'dist'});
try {
  const ctx = await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
  await ctx.route('**/*',r => new URL(r.request().url()).origin === server.origin ? r.continue() : r.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(server.origin + '/index.html');
  await page.evaluate(() => {
    localStorage.setItem('myProfile',JSON.stringify({nickname:'原本人'}));
    localStorage.setItem('ai_custom_characters', JSON.stringify([{id:'alias-a',name:'原角色甲'}, {id:'alias-b',name:'原角色乙'}]));
    localStorage.setItem('chat_alias_alias-a', JSON.stringify({otherAlias:'旧备注甲'}));
    localStorage.setItem('v21_chat_settings_alias-a', JSON.stringify({chatAvatar:true}));
    localStorage.setItem('chat_history_alias-a', JSON.stringify([
      {mid:'a1',role:'assistant',type:'text',text:'消息甲',time:Date.now()-3000},
      {mid:'a2',role:'user',type:'text',text:'原消息',time:Date.now()-2000}
    ]));
  });
  async function open(id) {
    await page.goto(server.origin+'/chat/chat/chat-detail.html?id='+id);
    await page.waitForURL(u => u.pathname.endsWith('/chat/v21/r21.html') && u.searchParams.get('id')===id);
    await page.waitForFunction(id => window.MaoV21Chat?.current?.()?.id===id && document.querySelector('#p-chat.active #chatName')?.textContent,id);
  }
  async function enterRemarks() {
    await page.getByRole('button',{name:'[ MENU ]',exact:true}).click();
    const settings = page.locator('#p-chatSettings.active');
    for (const folder of [settings.locator('.folder.settings-index-root > .folder-head'), settings.locator('.folder-head',{hasText:'基本设置'})]) {
      if (!(await folder.evaluate(e=>e.parentElement.classList.contains('open')))) await folder.click();
    }
    await settings.getByRole('button',{name:/双方备注/}).click();
    await page.locator('#aliasOther').waitFor();
  }
  async function save(mine, other) {
    await page.locator('#aliasMine').fill(mine);
    await page.locator('#aliasOther').fill(other);
    await page.locator('#overlay.active').getByRole('button',{name:'[ SAVE ]',exact:true}).click();
  }
  const name = page.locator('#p-chat #chatName');
  const back = () => page.locator('#p-chatSettings.active').getByRole('button',{name:'[ BACK ]',exact:true}).click();
  await open('alias-a');
  // Read the old field as well as the current roleAlias key.
  assert.equal(await name.textContent(),'旧备注甲');
  await enterRemarks();
  assert.equal(await page.locator('#aliasOther').inputValue(),'旧备注甲');
  await save('我的备注甲','对方备注甲');
  assert.equal(await page.locator('#p-chatSettings.active #settingsName').textContent(),'我的备注甲');
  await back();
  assert.equal(await name.textContent(),'对方备注甲');
  assert.equal(await page.locator('.msg.me .chat-avatar-mini').getAttribute('aria-label'),'我的头像：我的备注甲');
  assert.equal(await page.locator('.msg.them .chat-avatar-mini').getAttribute('aria-label'),'角色头像：对方备注甲');
  assert.equal(await page.evaluate(()=>MaoV21Chat.current().name),'原角色甲','alias must not change the runtime conversation identity');
  assert.match(await page.locator('#chatStream').innerText(),/原消息/);
  await open('alias-b');
  assert.equal(await name.textContent(),'原角色乙');
  await open('alias-a');
  assert.equal(await name.textContent(),'对方备注甲','reopen uses the saved alias');
  await enterRemarks();
  await save('','');
  await back();
  assert.equal(await name.textContent(),'原角色甲','clearing the alias restores original name');
  assert.equal(await page.locator('.msg.me .chat-avatar-mini').getAttribute('aria-label'),'我的头像');
  assert.deepEqual(errors,[]);
  console.log('PASS R21 aliases: save/back, both avatar labels, reopen, role isolation, and clear',apple?'WebKit':'Chromium');
} finally {
  await browser.close();
  await server.close();
}
