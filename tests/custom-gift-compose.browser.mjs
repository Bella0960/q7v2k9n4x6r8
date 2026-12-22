import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const wk=process.env.ENGINE==='webkit';
const browser=await (wk?webkit:chromium).launch(wk?{}:{executablePath:process.env.CHROMIUM_PATH||undefined});
const server=await startPwaBuiltServer();
try{
 const ctx=await browser.newContext({...devices[wk?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 let external=0;
 await ctx.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==server.origin){external++;return route.abort();}
   if(url.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});
   if(url.pathname==='/chat/v21/r21.html'){
     const response=await route.fetch();
     const body=(await response.text()).replace('<head>','<head><meta name="mao-account-id" content="MAO-FOUNDER000001"><script>window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:"MAO-FOUNDER000001",role:"super_admin"}</script>');
     return route.fulfill({response,body});
   }
   return route.continue();
 });
 await ctx.addInitScript(()=>{
  if(localStorage.__giftFixture)return; localStorage.__giftFixture='1';
  localStorage.ai_custom_characters=JSON.stringify([{id:'A',name:'林深',persona:'验收角色'},{id:'B',name:'星云'}]);
  localStorage.phone_groups=JSON.stringify([{id:'G',name:'验收群',groupName:'验收群',type:'group',owner:'me',members:[{id:'A',name:'林深'}],settings:{autoTalkEnabled:false}}]);
 });
 const page=await ctx.newPage();
 page.setDefaultTimeout(12000);
 for(const [type,id,role,gift] of [['role','A','林深','自己做的纸星星'],['group','G','验收群','群里的手工糖果']]){
  await page.goto(server.origin+'/chat/v21/r21.html?type='+type+'&chat='+id+'&name='+encodeURIComponent(role));
  await page.locator('#p-chat.active #plusBtn').tap();
  await page.locator('#matrix [data-extra="1"]').evaluate(e=>e.click());
  const input=page.locator('#overlay.active #specialText');
  const send=page.locator('#overlay.active .actions button.primary');
  await input.fill('    ');
  await send.tap();
  assert.equal(await input.isVisible(),true);
  await input.fill('  '+gift+'  ');
  await send.tap();
  await page.locator('#chatStream .ticket').filter({hasText:gift}).waitFor();
  await page.locator('#p-chat.active #plusBtn').tap();
  await page.locator('#matrix [data-extra="1"]').evaluate(e=>e.click());
  await page.locator('#overlay.active button.setting-row').filter({hasText:'一束花'}).tap();
  await page.locator("#chatStream .ticket").filter({hasText:"一束花"}).waitFor();
  const gifts=await page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)).filter(m=>m.type==='gift').map(m=>m.gift.name),id);
  assert.deepEqual(gifts,[gift,'一束花']);
  await page.reload();
  await page.locator('#chatStream .ticket').filter({hasText:gift}).waitFor();
 }
 assert.equal(await page.evaluate(()=>localStorage.getItem('chat_history_B')),null);
 console.log('PASS custom/preset gift, trimmed and empty guard, actual role/group menu, persisted reload');
}finally{await browser.close();await server.close();}
