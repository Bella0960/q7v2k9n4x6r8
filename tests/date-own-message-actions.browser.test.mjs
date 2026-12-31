import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

for(const [name,engine] of Object.entries({chromium,webkit})) test('date own-message delete and recall preserve other story, account and online rows: '+name,{timeout:120000},async()=>{
 const server=await startPwaBuiltServer();let browser;
 try{
  browser=await engine.launch(name==='chromium'?{args:['--no-sandbox'],executablePath:process.env.CHROMIUM_PATH||undefined}:{});
  const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'});
  const account='MAO-AAAAAAAAAAAA',role='role_a',storyId='visit-1';let modelCalls=0;
  await ctx.route('**/*',async r=>{
    const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();
    if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});
    if(u.pathname.includes('/chat/completions')){modelCalls++;return r.fulfill({json:{ok:false}});}
    if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
    if(!u.pathname.endsWith('.html'))return r.continue();
    const response=await r.fetch();return r.fulfill({response,body:(await response.text()).replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>')});
  });
  const p=await ctx.newPage();p.setDefaultTimeout(12000);let rejectNext=false;const errors=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('dialog',async d=>{if(rejectNext){rejectNext=false;await d.dismiss();}else await d.accept();});
  const url=server.origin+'/chat/date/date.html?id='+role+'&story='+storyId;
  await p.goto(url);await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);
  const rows=[
    {mid:'online',role:'user',text:'线上不可删除',time:100},
    {mid:'other-story',role:'user',text:'其他剧情不可删除',mode:'date',dateSceneSessionId:'visit-2',scene:'咖啡馆',time:200},
    {mid:'own-delete',role:'user',text:'这句话需要删除',mode:'date',dateSceneSessionId:storyId,scene:'咖啡馆',time:300},
    {mid:'someone',role:'assistant',text:'角色的回答必须保留',mode:'date',dateSceneSessionId:storyId,scene:'咖啡馆',time:400},
    {mid:'own-recall',role:'sent',text:'* 我打错了一句话。',mode:'date',dateSceneSessionId:storyId,scene:'咖啡馆',time:500}
  ];
  const other=[{mid:'other-role',role:'user',mode:'date',dateSceneSessionId:storyId,text:'另一个角色的消息',time:1}];
  await p.evaluate(({rows,other})=>{localStorage.ai_custom_characters=JSON.stringify([{id:'role_a',name:'甲',persona:'图书管理员'},{id:'role_b',name:'乙',persona:'旅人'}]);localStorage.myProfile=JSON.stringify({nickname:'本人'});localStorage.chat_history_role_a=JSON.stringify(rows);localStorage.chat_history_role_b=JSON.stringify(other);},{rows,other});
  await p.reload();const owner=p.locator('#story .msg-block.p-you');await owner.filter({hasText:'这句话需要删除'}).waitFor();await owner.filter({hasText:'我打错了'}).waitFor();
  const raw=()=>p.evaluate(()=>JSON.parse(localStorage.chat_history_role_a));
  const menu=p.locator('#story .msg-ops');
  async function open(text,touch=false){
    const row=owner.filter({hasText:text});await row.scrollIntoViewIfNeeded();
    if(touch){await row.dispatchEvent('touchstart',{bubbles:true,cancelable:true});await menu.waitFor();await row.dispatchEvent('touchend',{bubbles:true});}
    else {await row.dispatchEvent('contextmenu',{bubbles:true,cancelable:true});await menu.waitFor();}
    assert.deepEqual(await menu.locator('button').allTextContents(),['撤回','删除']);
  }
  await open('这句话需要删除',true);rejectNext=true;await menu.getByRole('button',{name:'删除',exact:true}).tap();await menu.waitFor({state:'detached'});assert.deepEqual(await raw(),rows);
  await open('这句话需要删除');await menu.getByRole('button',{name:'删除',exact:true}).tap();await p.waitForFunction(()=>!JSON.parse(localStorage.chat_history_role_a).some(m=>m.mid==='own-delete'));await owner.filter({hasText:'这句话需要删除'}).waitFor({state:'detached'});
  await p.locator('#dateInput').fill('保留已有草稿');await open('我打错了');await menu.getByRole('button',{name:'撤回',exact:true}).tap();assert.equal(await p.locator('#dateInput').inputValue(),'保留已有草稿');assert.ok((await raw()).some(m=>m.mid==='own-recall'));
  await p.locator('#dateInput').fill('');await open('我打错了',true);await menu.getByRole('button',{name:'撤回',exact:true}).tap();await p.waitForFunction(()=>document.getElementById('dateInput').value==='* 我打错了一句话。');assert.deepEqual(await raw(),rows.filter(m=>!['own-delete','own-recall'].includes(m.mid)));assert.equal(modelCalls,0);
  assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.chat_history_role_b)),other);
  await p.reload();await p.locator('#story .p-ai').filter({hasText:'角色的回答必须保留'}).waitFor();assert.equal(await p.locator('#story .p-you').count(),0);assert.deepEqual(await raw(),rows.filter(m=>!['own-delete','own-recall'].includes(m.mid)));
  const ai=p.locator('#story .p-ai').filter({hasText:'角色的回答必须保留'});await ai.dispatchEvent('contextmenu',{bubbles:true,cancelable:true});await menu.waitFor();assert.deepEqual(await menu.locator('button').allTextContents(),['重写','编辑','删除']);
  assert.equal(modelCalls,0);assert.deepEqual(errors,[]);
 }finally{await browser?.close();await server.close();}
});
