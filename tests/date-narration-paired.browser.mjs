
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const engine=process.env.ENGINE||'chromium', apple=engine==='webkit';
const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH)||undefined});
const server=await startPwaBuiltServer();
const account='MAO-PROBEACCOUNT01', role='paired-role-test', zh='他望向窗外。', enA='He looked through the snowy window.', enB='He gazed outside again.', old='桌边有一盏旧灯。';
try {
 const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 const external=[];
 await context.route(/^https?:\/\//,r=>{const u=r.request().url();if(u.startsWith(server.origin+'/')) return r.continue(); if(u.includes('date-pairs.invalid')) external.push(u); return r.abort()});
 await context.route('**/api/accounts/me',r=>r.fulfill({json:{ok:true,account:{id:account,role:'super_admin',status:'active'}}}));
 await context.addInitScript(({account,role,zh,enA,enB,old})=>{
   window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:account,role:'super_admin'};
   if(localStorage.getItem('__date_pair_fixture')) return;
   localStorage.setItem('__date_pair_fixture','1');
   localStorage.setItem('ai_custom_characters',JSON.stringify([{id:role,name:'双语角色',persona:'测试用，不使用任何供应商。'}]));
   localStorage.setItem('api_settings',JSON.stringify({apiKey:'test-only',baseUrl:'https://date-pairs.invalid/v1',model:'fixture'}));
   localStorage.setItem('chat_history_'+role,JSON.stringify([
     {mid:'p1',role:'assistant',mode:'date',text:zh+'\n\n“先喝一点吧。”\n\n'+zh+'\n\n“窗外很好看。”',time:1700000000000,dateNarrationPairs:[{zh,en:enA},{zh,en:enB}]},
     {mid:'p2',role:'assistant',mode:'date',text:old,time:1700000000001,dateNarrationPairs:[{zh:'错帖不能借用',en:'This must never appear.'}]}
   ]));
 },{account,role,zh,enA,enB,old});
 const page=await context.newPage(); page.setDefaultTimeout(15000);
 const errors=[]; page.on('pageerror',e=>errors.push(e.message));
 await page.goto(server.origin+'/chat/date/date.html?id='+role+'&from=chat');
 const notes=page.locator('#story .v10-narration > .narration'); await notes.nth(2).waitFor();
 const narratorStyle = await notes.first().evaluate(el=>({
  left:getComputedStyle(el).borderLeftStyle, bottom:getComputedStyle(el.parentElement).borderBottomStyle,
  italic:getComputedStyle(el).fontStyle
 }));
 assert.deepEqual(narratorStyle,{left:'solid',bottom:'none',italic:'italic'});
 const before=await page.evaluate(role=>localStorage.getItem('chat_history_'+role),role);
 const tap=async (n)=>{ const loc=notes.nth(n); await loc.evaluate(el=>el.scrollIntoView({block:'center'})); await loc.tap(); };
 await tap(0); assert.equal(await notes.nth(0).textContent(),enA);
 assert.equal(await notes.nth(1).textContent(),zh);
 assert.equal(await notes.nth(0).getAttribute('lang'),'en');
 await tap(1); assert.equal(await notes.nth(1).textContent(),enB);
 assert.equal(await page.locator('#story .v10-dialogue .text').first().textContent(),'“先喝一点吧。”');
 assert.deepEqual(await page.locator('#story .narration-idx').allTextContents(),['[ RECORD_01 ]','[ RECORD_02 ]','[ RECORD_03 ]']);
 assert.deepEqual(await page.locator('#story .v10-dialogue .meta .channel').allTextContents(),['[ CH-01 ]','[ CH-02 ]']);
 assert.equal(await page.locator('#story .v10-dialogue .meta .name').first().textContent(),'双语角色');
 const clock=await page.evaluate(()=>{const d=new Date(1700000000000);return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');});
 assert.equal(await page.locator('#story .v10-dialogue .meta .time').first().textContent(),clock);
 await tap(0); assert.equal(await notes.nth(0).textContent(),zh);
 assert.equal(await notes.nth(0).getAttribute('lang'),null);
 assert.equal(await notes.nth(1).textContent(),enB);
 await tap(2); assert.equal(await notes.nth(2).textContent(),old);
 assert.match(await page.locator('#dateToast').textContent(),/没有英文译文.*原文/);
 assert.equal(await page.evaluate(role=>localStorage.getItem('chat_history_'+role),role),before);
 assert.deepEqual(external,[]);
 await page.reload(); await notes.nth(2).waitFor();
 await tap(0); assert.equal(await notes.nth(0).textContent(),enA);
 assert.deepEqual(external,[]);
 assert.deepEqual(errors,[]);
 console.log('PASS '+engine+' real taps: exact same-source order, independent bilingual toggle, unpaired original, zero model calls');
} finally {await browser.close();await server.close();}
