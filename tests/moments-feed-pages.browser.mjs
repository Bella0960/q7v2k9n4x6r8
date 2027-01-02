// Formal R21 Moments from both live links; no model or external image requests.
import assert from 'node:assert/strict';
import { chromium, devices, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const browser=apple ? await webkit.launch() : await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
 for(const route of ['/chat/v21/r21.html?page=moments','/chat/moments/moments.html']){
  const requests=[];
  const page=await browser.newPage({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
  page.setDefaultTimeout(10000);
  await page.route('**/*', async interceptor=>{
    const url=new URL(interceptor.request().url());
    if(url.origin!==server.origin)return interceptor.abort();
    if(url.pathname==='/api/accounts/me')return interceptor.fulfill({json:{ok:true,account:{id:'MAO-MOMENTQA001',role:'user',status:'active'}}});
    if(url.pathname.startsWith('/__moment-test/')){
      requests.push(url.pathname);
      const color=url.pathname.endsWith('me.svg')?'#555':'#999';
      return interceptor.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36"><rect width="36" height="36" fill="'+color+'"/></svg>'});
    }
    return interceptor.continue();
  });
  await page.addInitScript(origin=>{
    if(localStorage.getItem('__stable_moment_fixture'))return;
    localStorage.setItem('__stable_moment_fixture','1');
    const me=origin+'/__moment-test/me.svg', role=origin+'/__moment-test/role.svg';
    localStorage.setItem('myProfile',JSON.stringify({nickname:'本机作者',avatar:me}));
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'role-stable',name:'另一位作者',avatar:role}]));
    localStorage.setItem('moments',JSON.stringify(Array.from({length:105},(_,i)=>({
      id:'page-'+i,authorId:'me',author:'作者',content:'动态编号 '+i,time:1000-i,commentList:[]
    }))));
  },server.origin);
  await page.goto(server.origin+route);
  const rows=page.locator('#postList .timeline-item');
  await rows.first().waitFor();
  console.log(route,await rows.count(),await page.locator('#postCount').innerText());
  assert.equal(await rows.count(),24);
  assert.equal(await page.locator('#postCount').innerText(),'105');
  await rows.first().locator('[data-fold]').tap();
  await rows.first().locator('form input').fill('保留草稿');
  const first=await rows.first().elementHandle();
  for(const count of [48,72,96,105]){
    await page.locator('#p-moments .scroll').evaluate(el=>el.scrollTop=el.scrollHeight);
    await rows.nth(count-1).waitFor();
    assert.equal(await rows.count(),count);
  }
  assert.ok(await first.evaluate(el=>el.isConnected));
  assert.equal(await rows.first().locator('form input').inputValue(),'保留草稿');
  assert.equal(await rows.first().locator('.b2-hint').count(),1);
  const last=rows.last();
  await last.locator('[data-fold]').tap();
  await last.locator('form input').fill('末条评论');
  await last.locator('form button.text-action').tap();
  await last.getByText(/末条评论/).waitFor();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.moments).at(-1).commentList[0].content),'末条评论');
  await page.close();
 }
} finally {await browser.close();await server.close();}
