import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const server=await startPwaBuiltServer({root:'dist'});
let browser;
try {
  browser=await chromium.launch();
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  await ctx.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
  await ctx.addInitScript(()=>{
    localStorage.setItem('chat_history_A',JSON.stringify([
      {mid:'1',role:'assistant',text:'Alice public'},
      {mid:'2',role:'user',text:'Alice offline',mode:'date'},
      {mid:'3',role:'assistant',text:'Alice silent',silent:true},
      {mid:'4',role:'user',text:'Alice newer'}
    ]));
    localStorage.setItem('chat_history_B',JSON.stringify([{role:'user',text:'Alice other'}]));
  });
  const page=await ctx.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(server.origin+'/chat/chat/chat-search.html?roleId=A');
  const input=page.locator('#searchInput');
  await input.fill(' aLiCe ');
  const cards=page.locator('#searchResults .sr-card');
  await cards.nth(1).waitFor();
  assert.equal(await cards.count(),2);
  assert.match(await cards.first().innerText(),/Alice newer/);
  assert.match(await cards.last().innerText(),/Alice public/);
  assert.doesNotMatch(await page.locator('#searchResults').innerText(),/offline|silent|other/);
  await input.fill('missing-contact-98765');
  await page.getByText('没有找到相关记录',{exact:true}).waitFor();
  assert.equal(await cards.count(),0);
  await ctx.close();
} finally {await browser?.close(); await server.close();}
