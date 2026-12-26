import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const account='MAO-AAAAAAAAAAAA';
const roles=[{id:'life-a',name:'旧档案角色甲',persona:'角色甲设定',lifeEvents:[
 {title:'旧记录一',detail:'只属于第一条',date:'2026-12-24'},
 {title:'旧记录二',detail:'只属于第二条',date:'2026-12-25'},
 {id:'duplicate',title:'重复编号甲',detail:'甲的内容',date:'2026-12-23'},
 {id:'duplicate',title:'重复编号乙',detail:'乙的内容',date:'2026-12-22'},null]},
 {id:'life-b',name:'独立角色乙',persona:'角色乙设定',lifeEvents:[{id:'b',title:'乙角色记录',detail:'只属于乙角色'}]}];
for(const [name,engine] of [['chromium',chromium],['webkit',webkit]])test('legacy personal life records preserve unique opening/deletion and role isolation: '+name,{timeout:120000},async()=>{
 const server=await startPwaBuiltServer();let browser;
 try{
  browser=await engine.launch(name==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage();page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async r=>{const u=new URL(r.request().url());if(['blob:','data:'].includes(u.protocol))return r.continue();if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch({maxRetries:2}),h=await res.text(),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script>(function(){if(localStorage.getItem("life-fixture-seeded"))return;localStorage.setItem("ai_custom_characters",'+JSON.stringify(JSON.stringify(roles))+');localStorage.setItem("life-fixture-seeded","1");})();</script>';const body=h.replace(/<head\b[^>]*>/i,x=>x+tags);assert.notEqual(body,h);return r.fulfill({response:res,body});});
  page.on('dialog',d=>d.accept());
  const url=server.origin+'/worldbook/characters/characters.html';
  await page.goto(url);await page.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.ready===true&&window.__MAO_ACCOUNT_SCOPE__?.accountId===id,account);
  const open=async id=>{await page.locator('.role-slim-bar[data-id="'+id+'"]').tap();await page.locator('#profileView').waitFor({state:'visible'});await page.locator('[data-profile-action="life"]').tap();await page.locator('#lifeView').waitFor({state:'visible'})};
  const snapshot=()=>page.evaluate(()=>window.PhoneStorage.result.getCharacters().value.map(r=>({id:r.id,life:r.lifeEvents})));
  const card=title=>page.locator('#lifeEventList .life-event').filter({has:page.locator('.life-event-title',{hasText:title})});
  const detail=page.locator('#lifeRecordContent');
  await open('life-a');const before=await snapshot();
  await card('旧记录二').locator('.life-event-open').tap();await page.locator('#lifeRecordView').waitFor({state:'visible'});
  assert.match(await detail.innerText(),/只属于第二条/);assert.doesNotMatch(await detail.innerText(),/只属于第一条/);
  assert.deepEqual(await snapshot(),before);
  for(const width of [360,375,390,393,412,430,600,768]){
    await page.setViewportSize({width,height:width>=600?960:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.ok(await detail.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  }
  await page.setViewportSize({width:390,height:844});
  await page.locator('#btnBackLifeRecord').tap();await card('重复编号乙').locator('.life-event-open').tap();
  assert.match(await detail.innerText(),/乙的内容/);assert.doesNotMatch(await detail.innerText(),/甲的内容/);
  await page.locator('#btnBackLifeRecord').tap();await card('重复编号乙').locator('.life-event-delete').tap();
  await page.waitForFunction(()=>!document.querySelector('#lifeEventList').textContent.includes('重复编号乙'));
  const after=await snapshot(),a=after.find(x=>x.id==='life-a'),b=after.find(x=>x.id==='life-b');
  assert.ok(a.life.some(x=>x?.title==='重复编号甲'));assert.equal(a.life.filter(x=>x?.id==='duplicate').length,1);
  assert.deepEqual(b,before.find(x=>x.id==='life-b'));assert.deepEqual(a.life,before.find(x=>x.id==='life-a').life.filter(x=>x?.title!=='重复编号乙'));
  // A concurrent record edit between list display and click must never open a different record.
  await page.evaluate(()=>{const p=PhoneStorage.result.getCharacters();const role=p.value.find(x=>x.id==='life-a');role.lifeEvents[1]={...role.lifeEvents[1],detail:'已更新的第二条'};if(!PhoneStorage.result.saveCharacters(p.value).ok)throw Error('fixture save failed')});
  await card('旧记录二').locator('.life-event-open').tap();await page.waitForFunction(()=>document.querySelector('#lifeSaveStatus').textContent.includes('已更新'));
  assert.equal(await page.locator('#lifeView').isVisible(),true);
  await card('旧记录二').locator('.life-event-open').tap();await page.locator('#lifeRecordView').waitFor({state:'visible'});assert.match(await detail.innerText(),/已更新的第二条/);
  await page.locator('#btnBackLifeRecord').tap();await page.locator('#btnBackLife').tap();await page.locator('#btnBackProfile').tap();
  await open('life-b');await card('乙角色记录').locator('.life-event-open').tap();assert.match(await detail.innerText(),/只属于乙角色/);assert.doesNotMatch(await detail.innerText(),/第二条|甲的内容/);
  assert.deepEqual(errors,[]);
  await ctx.close();
 }finally{if(browser)await browser.close();await server.close()}
});
