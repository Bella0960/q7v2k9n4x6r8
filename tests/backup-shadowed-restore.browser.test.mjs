// Loopback-only real settings/file input tests. No production accounts,
// external requests, paid API calls or real user data.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const account='MAO-BACKUPTEST001',mask='next_mask';
const one='__mao_account_v1__'+account+'__',base=one+one,own=base+'__mao_mask_v1__9_next_mask__';
const other='__mao_account_v1__MAO-OTHERTEST001__'.repeat(2);
const legacy=JSON.stringify({a:{chat:{history:[{mid:'stale-chat',text:'deleted'}]},memories:{items:[{text:'deleted-memory'}]}}});
const initial={chat_history_a:'[]',chat_memories_a:'[]',phone_data_v2:legacy,diary_entry_a:'KEEP',ai_custom_characters:'[{"id":"a","name":"Test"}]'};
const pkg=(scope,data,maskId=mask)=>({__backup:{app:'phone-app',schema:1,...(scope?{scope}:{}),complete:true,manifest:{account:{id:account,maskId},localStorage:{keys:Object.keys(data)}}},data});
for(const [name,browserType] of [['chromium',chromium],['webkit',webkit]]) {
 if(process.env.MAO_TEST_ENGINE&&process.env.MAO_TEST_ENGINE!==name)continue;
 test('real settings restore rejects stale chat/memory and concurrent writes in independent mask: '+name,{timeout:120000},async()=>{
  const server=await startPwaBuiltServer();let browser,ctx;
  try{
   browser=await browserType.launch(name==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
   ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',acceptDownloads:true,reducedMotion:'reduce'});
   await ctx.route('**/*', async route=>{
    const u=new URL(route.request().url());
    if(['data:','blob:'].includes(u.protocol))return route.continue();
    if(u.origin!==server.origin)return route.abort();
    if(u.pathname==='/raw-fixture')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>synthetic native storage fixture</title>'});
    if(u.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});
    if(u.pathname.startsWith('/api/'))return route.fulfill({status:404,json:{ok:false}});
    if(u.pathname!=='/settings/settings.html')return route.continue();
    const res=await route.fetch(),html=await res.text();
    const injected=html.replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><meta name="mao-storage-generation" content="dual-v1"><script src="/shared/js/mao-account-scope.js"></script>');
    assert.notEqual(injected,html);return route.fulfill({response:res,body:injected});
   });
   const raw=await ctx.newPage();await raw.goto(server.origin+'/raw-fixture');
   await raw.evaluate(({base,own,other,initial})=>{
    localStorage.setItem(base+'user_masks',JSON.stringify([{id:'default_mask'},{id:'next_mask'}]));
    localStorage.setItem(base+'active_mask_id','next_mask');
    localStorage.setItem(base+'__mao_mask_partition_v1__',JSON.stringify({version:1,activeId:'next_mask',legacyOwnerId:'default_mask'}));
    for(const [key,value] of Object.entries(initial))localStorage.setItem(own+key,value);
    localStorage.setItem(base+'chat_history_a','[{"mid":"owner-must-stay"}]');
    localStorage.setItem(other+'chat_history_a','[{"mid":"other-account-must-stay"}]');
   },{base,own,other,initial});
   const page=await ctx.newPage();page.setDefaultTimeout(12000);
   // Keep the browser's real confirmation and simulate an overlapping native
   // storage write at its boundary. No cross-page evaluation while a modal
   // is open (WebKit may suspend the other page).
   await page.addInitScript(()=>{
    const native=window.confirm;
    window.__backupFixtureRace=false;
    window.confirm=function(message){
     if(window.__backupFixtureRace&&message.includes('覆盖当前全部数据')){
      window.__backupFixtureRace=false;
      localStorage.setItem('diary_entry_a','CONCURRENT-WRITE');
     }
     return native.call(window,message);
    };
    window.__backupFixtureToasts=[];
    const observer=new MutationObserver(()=>{
     const t=document.getElementById('toastMsg')||document.getElementById('toastBox')||document.getElementById('toast');
     if(t?.textContent&&window.__backupFixtureToasts.at(-1)!==t.textContent)window.__backupFixtureToasts.push(t.textContent);
    });
    observer.observe(document,{subtree:true,childList:true,characterData:true});
   });
   page.on('dialog',async d=>{console.log(name,'dialog',d.type(),d.message().slice(0,100));await d.accept();});
   page.on('pageerror',e=>console.log(name,'pageerror',e.message.slice(0,200)));
   const ready=()=>page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.__MAO_ACCOUNT_SCOPE__.maskId==='next_mask');
   const openSettings=async()=>{await page.goto(server.origin+'/settings/settings.html',{waitUntil:'domcontentloaded'});await ready();};
   await openSettings();
   await page.locator('[data-idx="11"]').press('Shift+Enter');
   await page.locator('#holoOverlay .holo-item').first().click();
   await page.waitForFunction(()=>document.getElementById('sub-module-backup')?.classList.contains('active')&&!!window.MAOMAOBackupEngine);
   const snapshot=()=>raw.evaluate(({own,base,other})=>({active:Object.fromEntries(Object.keys(localStorage).filter(k=>k.startsWith(own)).map(k=>[k.slice(own.length),localStorage.getItem(k)])),owner:localStorage.getItem(base+'chat_history_a'),other:localStorage.getItem(other+'chat_history_a')}),{own,base,other});
   const assertUnchanged=async()=>{const s=await snapshot();for(const [k,v] of Object.entries(initial))assert.equal(s.active[k],v,k);assert.equal(s.owner,'[{"mid":"owner-must-stay"}]');assert.equal(s.other,'[{"mid":"other-account-must-stay"}]');};
   const setFile=async(selector,obj)=>{await page.evaluate(()=>{window.__backupFixtureToasts=[];const t=document.getElementById('toastMsg')||document.getElementById('toastBox')||document.getElementById('toast');if(t)t.textContent='';});await page.locator(selector).setInputFiles({name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(obj))});};
   const waitToast=async(fragment)=>{try{await page.waitForFunction(s=>window.__backupFixtureToasts.some(t=>t.includes(s))||[...document.querySelectorAll('#toastMsg,#toastBox,[class*=toast]')].some(el=>el.textContent.includes(s)),fragment,{timeout:12000});}catch(e){throw Error('Expected '+fragment+'; observed '+JSON.stringify(await page.evaluate(()=>window.__backupFixtureToasts)),{cause:e});}};
   await page.selectOption('#backupModuleSelect','chats');
   await setFile('#moduleRestoreInput',pkg('chats',{chat_history_b:'[]'}));
   await waitToast('旧聊天重新出现');await assertUnchanged();
   await page.selectOption('#backupModuleSelect','characters');
   await setFile('#moduleRestoreInput',pkg('characters',{ai_custom_characters:initial.ai_custom_characters,phone_data_v2:legacy}));
   await waitToast('旧记忆重新出现');await assertUnchanged();
   await setFile('#moduleRestoreInput',pkg('characters',{ai_custom_characters:'[]'},'default_mask'));
   await waitToast('备份属于其他面具');await assertUnchanged();
   // Test the actual full restore file control, not a direct helper call.
   await openSettings();await page.locator('.lp-item[data-idx="11"]').click();
   await page.locator('[data-v9-page="12"] #fullFile').waitFor({state:'attached'});
   await page.waitForFunction(()=>!!window.MAOMAOBackupEngine);
   await setFile('[data-v9-page="12"] #fullFile',pkg('',{phone_data_v2:legacy,ai_custom_characters:initial.ai_custom_characters,chat_memories_a:'[]'}));
   await waitToast('旧聊天重新出现');await assertUnchanged();
   await setFile('[data-v9-page="12"] #fullFile',pkg('',{phone_data_v2:legacy,ai_custom_characters:initial.ai_custom_characters,chat_history_a:'[]'}));
   await waitToast('旧记忆重新出现');await assertUnchanged();
   const valid=pkg('',{...initial,diary_entry_a:'RESTORED'});
   await page.evaluate(()=>{window.__backupFixtureRace=true;});await setFile('[data-v9-page="12"] #fullFile',valid);
   await waitToast('恢复期间本机数据有变化');
   let s=await snapshot();assert.equal(s.active.diary_entry_a,'CONCURRENT-WRITE');assert.equal(s.active.chat_history_a,'[]');
   assert.equal(s.owner,'[{"mid":"owner-must-stay"}]');assert.equal(s.other,'[{"mid":"other-account-must-stay"}]');
   await setFile('[data-v9-page="12"] #fullFile',valid);
   await raw.waitForFunction(k=>localStorage.getItem(k)==='RESTORED',own+'diary_entry_a',{timeout:15000});
   await page.waitForLoadState('domcontentloaded');s=await snapshot();
   assert.equal(s.active.chat_history_a,'[]');assert.equal(s.active.chat_memories_a,'[]');assert.equal(s.active.phone_data_v2,legacy);
   assert.equal(s.owner,'[{"mid":"owner-must-stay"}]');assert.equal(s.other,'[{"mid":"other-account-must-stay"}]');
   console.log(name,'actual classified/full FileReader, stale chat/remember rejection, cross-mask refusal, native storage confirmation-boundary conflict, legitimate restore and both other identities PASS');
  }finally{await ctx?.close();await browser?.close();await server.close();}
 });
}
