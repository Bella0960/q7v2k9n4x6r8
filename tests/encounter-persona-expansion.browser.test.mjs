import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
for(const [name,engine] of [['chromium',chromium],['webkit',webkit]])test('encounter original creator flow preserves facts and enriches real editable role fields: '+name,{timeout:110000},async()=>{
 const server=await startPwaBuiltServer();let browser;
 try{
  browser=await engine.launch(name==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  const account='MAO-AAAAAAAAAAAA';
  await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const resp=await r.fetch({maxRetries:2}),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/account/account-scope.js?v=2" data-mao-account-scope></script><script src="/shared/js/mao-account-scope.js?v=4&mao_rev='+server.release+'" data-mao-account-scope></script>';return r.fulfill({response:resp,body:(await resp.text()).replace(/<head\b[^>]*>/i,h=>h+tags)});});
  const page=await ctx.newPage();page.setDefaultTimeout(20000);await page.goto(server.origin+'/encounter/encounter.html');await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true&&document.querySelector('#frontCard .name'));
  const card=await page.evaluate(()=>{const api=window.MAOMAOEncounter;api.savePreferences({world:'修仙仙侠',type:'普通相遇',gender:'男'});const c=api.generate();if(!c.ok)throw Error(c.error);const saved=api.saveCandidate(c.value);if(!saved.ok)throw Error(saved.error);return c.value;});
  await page.locator('#savedButton').click();await page.locator('[data-create="'+card.id+'"]').click();await page.waitForURL('**/worldbook/characters/characters.html?encounterDraft=*');await page.locator('#editorView').waitFor({state:'visible'});
  assert.equal(await page.locator('#editRoleName').inputValue(),card.name);
  const source=await page.locator('#editRolePersona').inputValue();assert.match(source,/修仙仙侠/);assert.ok(source.includes(String(card.age)+'岁'));assert.ok(source.includes(card.job));
  assert.equal(await page.locator('#editRoleStyleKeywords').inputValue(),'');
  await page.locator('#btnExpandEncounterPersona').waitFor({state:'visible'});
  await page.evaluate(()=>{window.__testEncounterCalls=0;window.PhoneAPI.complete=async function(request){window.__testEncounterCalls++;window.__testEncounterRequest=request;return JSON.stringify({persona:'幼年在山间修习，每日清晨在山门临帖。',tone:'说话克制，称呼相识的人为道友。',appearance:'乌发、深色眼睛，佩戴素色玉簪。'});};});
  page.on('dialog',async d=>{await d.accept();});
  await page.locator('#btnExpandEncounterPersona').click();await page.waitForFunction(before=>document.querySelector('#editRolePersona').value.startsWith(before+'\n\n')&&document.querySelector('#editRoleAppearance').value.includes('玉簪'),source);
  assert.equal(await page.evaluate(()=>window.__testEncounterCalls),1);
  assert.match(await page.locator('#editRoleTone').inputValue(),/道友/);
  assert.equal(await page.locator('#editRoleName').inputValue(),card.name);
  assert.equal(await page.evaluate(()=>window.__testEncounterRequest.user.includes('era：修仙仙侠')),true);
  await page.locator('#btnSaveRole').click();await page.waitForFunction(id=>document.querySelector('#editRoleId').value==='role_'+id,card.id);
  const saved=await page.evaluate(id=>{const list=window.PhoneStorage.result.getCharacters();return list.ok&&list.value.find(x=>x.id==='role_'+id);},card.id);assert.ok(saved);assert.equal(saved.encounterOrigin.age,card.age);assert.equal(saved.encounterOrigin.quote,card.quote);assert.equal(saved.encounterOrigin.era,card.era);assert.ok(saved.persona.startsWith(source));assert.match(saved.appearanceDescription,/玉簪/);assert.match(saved.tone,/道友/);
  assert.equal(await page.evaluate(id=>window.MAOMAOEncounter.getCandidates().value.some(c=>c.id===id),card.id),false);
  await ctx.close();
 }finally{if(browser)await browser.close();await server.close()}
});
