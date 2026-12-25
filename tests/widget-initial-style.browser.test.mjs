import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
for(const [name,engine] of [['chromium',chromium],['webkit',webkit]])test('widget restores style draft only, retains content and saved work: '+name,{timeout:90000},async()=>{
 const server=await startPwaBuiltServer();let browser;
 try{
  browser=await engine.launch(name==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  const account='MAO-AAAAAAAAAAAA';
  await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const resp=await r.fetch({maxRetries:2}),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/account/account-scope.js?v=2" data-mao-account-scope></script><script src="/shared/js/mao-account-scope.js?v=4&mao_rev='+server.release+'" data-mao-account-scope></script>';return r.fulfill({response:resp,body:(await resp.text()).replace(/<head\b[^>]*>/i,h=>h+tags)});});
  const page=await ctx.newPage();page.on('dialog',d=>d.accept());page.setDefaultTimeout(15000);await page.goto(server.origin+'/theme-studio/widget-studio.html?workbench=1');await page.waitForFunction(()=>window.MAOCustomWidgets?.account()&&window.__MAO_ACCOUNT_SCOPE__?.ready===true);
  async function openField(id){const input=page.locator('#'+id);const details=input.locator('xpath=ancestor::details');for(let i=0;i<await details.count();i++){const d=details.nth(i);if(!(await d.evaluate(x=>x.open)))await d.locator('summary').first().click();}return input;}
  await (await openField('cwName')).fill('保存的组件');await (await openField('cwTitle')).fill('保留我的文字');await (await openField('cwCols')).selectOption('4x4');await (await openField('cwBackground')).fill('#ffe4ee');await (await openField('cwBackgroundOpacity')).fill('35');await (await openField('cwBorderWidth')).fill('0');
  await page.locator('#cwSave').click();await page.waitForFunction(()=>MAOCustomWidgets.read().widgets.some(w=>w.name==='保存的组件'));const saved=await page.evaluate(()=>MAOCustomWidgets.read().widgets.find(w=>w.name==='保存的组件'));
  assert.equal(saved.backgroundOpacity,35);assert.equal(saved.cols,4);assert.equal(saved.rows,4);assert.equal(saved.title,'保留我的文字');
  await (await openField('cwInitial')).click();
  assert.equal(await page.locator('#cwBackgroundOpacity').inputValue(),'100');assert.equal(await page.locator('#cwBorderWidth').inputValue(),'1');assert.equal(await page.locator('#cwTitle').inputValue(),'保留我的文字');assert.equal(await page.locator('#cwCols').inputValue(),'4x4');assert.equal(await page.locator('#cwBackground').inputValue(),'#f7f7f7');
  assert.deepEqual(await page.evaluate(id=>MAOCustomWidgets.get(id),saved.id),saved);
  assert.equal(await page.locator('#cwPlace').isDisabled(),true,'must intentionally save before applying');
  await page.locator('#cwRevert').click();assert.equal(await page.locator('#cwBackgroundOpacity').inputValue(),'35');assert.equal(await page.locator('#cwBackground').inputValue(),'#ffe4ee');
  await ctx.close();
 }finally{if(browser)await browser.close();await server.close()}
});
