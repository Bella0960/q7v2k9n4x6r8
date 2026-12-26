/** Real built-page navigation with the existing synthetic account-scope fixture.
 * ENGINE=webkit WEBKIT_PATH=/path/to/browser node tests/inspect-exit-navigation.browser.mjs
 */
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
import { installLifeFixture } from './life-browser-scope.mjs';
const apple=process.env.ENGINE==='webkit';
const executablePath=apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH;
const browser=await (apple?webkit:chromium).launch({...(executablePath?{executablePath}:{}),...(apple?{}:{args:['--no-sandbox']})});
const server=await startPwaBuiltServer();
const origin=server.origin;
const roleList=[{id:'role-1',name:'测试甲',description:'愿意与好友分享',affection:90},{id:'role-2',name:'测试乙',description:'愿意与好友分享',affection:90}];
try {
 for(const width of [375,390,430]){
  const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  try{
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
   await installLifeFixture(ctx);
   await ctx.addInitScript(roles=>{if(!localStorage.getItem('ai_custom_characters'))localStorage.setItem('ai_custom_characters',JSON.stringify(roles));},roleList);
   const page=await ctx.newPage();page.setDefaultTimeout(15000);
   await page.goto(origin+'/index.html');
   await page.locator('[data-drag="app_inspect"]').first().tap();
   await page.waitForURL('**/inspect-phone/select.html');
   const pick=async id=>{await page.locator('.role[data-id="'+id+'"]').tap();await page.waitForURL('**/phone.html?id='+id);assert.equal(await page.locator('#homeOwner').innerText(),roleList.find(r=>r.id===id).name);assert.equal(await page.evaluate(()=>InspectPhoneAccountGuard.state().accountId),'MAO-TEST0000000001');};
   const unlock=async()=>{await page.locator('#lock').tap();await page.locator('#appLayer.open').waitFor();const grant=page.locator('[data-action="grant"]');if(await grant.count())await grant.tap();const start=page.locator('[data-action="start"]');if(await start.count()){await page.locator('[data-action="all"]').tap();await start.tap();}else{await page.locator('[data-action="close"]').tap();}await page.locator('#appLayer.open').waitFor({state:'hidden'});};
   await pick('role-1');await page.locator('#lockExit').tap();await page.waitForURL('**/inspect-phone/select.html');
   await pick('role-2');await unlock();assert.equal(await page.locator('#lockExit').isVisible(),false);
   const story=await page.evaluate(()=>localStorage.getItem(InspectPhoneAccountGuard.storyKey('role-2')));assert.ok(story);assert.equal(JSON.parse(story).ownerAccountId,'MAO-TEST0000000001');
   await page.locator('.home-switch').tap();await page.waitForURL('**/inspect-phone/select.html');
   await page.locator('#backHome').tap();await page.waitForURL('**/index.html');
   assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('ai_custom_characters'))),roleList);
   assert.equal(await page.evaluate(()=>window.__MAO_ACCOUNT_SCOPE__.accountId),'MAO-TEST0000000001');
   assert.equal(await page.evaluate(()=>localStorage.getItem('inspect_story_v2:MAO-TEST0000000001:role-2')),story);
   // A direct/reloaded phone entry has no usable picker in history. Its
   // fallback must still lead to the picker and then the main desktop.
   const direct=await ctx.newPage();await direct.goto(origin+'/inspect-phone/phone.html?id=role-1');await direct.locator('#lockExit').tap();await direct.waitForURL('**/inspect-phone/select.html');await direct.locator('#backHome').tap();await direct.waitForURL('**/index.html');
   // A same-origin non-desktop referrer (e.g. a link opened from another app)
   // must not override the explicit 返回桌面 destination.
   await direct.goto(origin+'/profile/profile.html');
   await direct.evaluate(()=>{location.href='../inspect-phone/select.html';});
   await direct.waitForURL('**/inspect-phone/select.html');
   await direct.locator('#backHome').tap();
   await direct.waitForURL('**/index.html',{timeout:5000});
   // A damaged role-list record must not disable the existing desktop exit.
   await direct.evaluate(()=>localStorage.setItem('ai_custom_characters','{}'));
   await direct.goto(origin+'/inspect-phone/select.html');
   await direct.locator('.empty').waitFor({timeout:5000});
   assert.match(await direct.locator('.empty').innerText(),/角色记录暂不可读取/);
   assert.equal(await direct.evaluate(()=>localStorage.getItem('ai_custom_characters')),'{}');
   await direct.locator('#backHome').tap();await direct.waitForURL('**/index.html');
   // Restore the test fixture; external image values are treated as values,
   // not markup or executable attributes.
   await direct.evaluate(roles=>localStorage.setItem('ai_custom_characters',JSON.stringify(roles)),roleList.map((r,i)=>i? r : {...r,avatar:'https://example.invalid/a" data-probe="injected'}));
   await direct.goto(origin+'/inspect-phone/select.html');
   assert.equal(await direct.locator('.role').count(),2);
   assert.equal(await direct.locator('.role img[data-probe]').count(),0);
   assert.equal(await direct.locator('.role img').first().getAttribute('src'),'https://example.invalid/a" data-probe="injected');
   await direct.evaluate(roles=>localStorage.setItem('ai_custom_characters',JSON.stringify(roles)),roleList);
   console.log('PASS inspect exit',apple?'WebKit':'Chromium',width);
  }finally{await ctx.close();}
 }
}finally{await browser.close();await server.close();}
