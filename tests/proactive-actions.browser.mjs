import {chromium,webkit,devices} from 'playwright';
import assert from 'node:assert/strict';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer({navigationAccountFixture:false});
const apple=process.env.ENGINE==='webkit';
const browser=await (apple?webkit:chromium).launch();
try{
 const c=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
 await c.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:'MAO-TEST0000000001',role:'user',status:'active'}}}));
 const p=await c.newPage();
 p.setDefaultTimeout(6500);
 const source=await (await import("node:fs/promises")).readFile(new URL("../shared/js/chat-notifier.js",import.meta.url),"utf8");
 const literal=source.split("async function checkProactiveContacts()")[1].split("var newMessage = ")[1].split(";")[0];
 const make=(crypto)=>Function("global","candidate","requestAt","content","return "+literal)({crypto},{contact:{id:"A"}},Date.now(),"主动分享");
 const message=make(globalThis.crypto);
 assert.ok(message.mid);assert.ok(make(null).mid);
 await p.addInitScript(message=>{
  if(sessionStorage.seed)return;
  sessionStorage.seed='1';
  localStorage.ai_custom_characters=JSON.stringify([{id:'A',name:'测试角色',persona:'合成角色'}]);
  localStorage.chat_history_A=JSON.stringify([message]);
 },message);
 await p.goto(server.origin+'/chat/v21/r21.html?chat=A&type=role');
 const row=p.locator('#chatStream [data-archive-message]').filter({hasText:'主动分享'}).last();
 async function act(name){
  await row.waitFor();
  await row.scrollIntoViewIfNeeded();
  const r=await row.boundingBox();
  await p.mouse.move(r.x+r.width/2,r.y+r.height/2);
  await p.mouse.down();
  const menu=p.locator('#r12Menu');
  await menu.waitFor();
  await p.mouse.up();
  await menu.locator('.add-option').filter({hasText:name}).tap();
 }
 await act('收藏');
 await p.waitForFunction(()=>JSON.parse(localStorage.chat_history_A)[0].favorite);
 await p.reload();
 await act('引用');
 assert.match(await p.locator('#quoteDraft').innerText(),/主动分享/);
 await p.reload();
 await act('删除');
 await p.locator('#confirmAction').tap();
 await p.waitForFunction(()=>JSON.parse(localStorage.chat_history_A)[0].hiddenInV21);
 assert.equal(await p.evaluate(()=>JSON.parse(localStorage.chat_history_A)[0].mid),message.mid);
}finally{await browser.close();await server.close()}
