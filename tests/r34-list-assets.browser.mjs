import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',engine=apple?webkit:chromium;
const browser=await engine.launch({executablePath:apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH}),server=await startPwaBuiltServer();
const helpers=['bridge','p0'].map(s=>'shared/js/chat-v21-'+s);
try{
 // Observe which executable files the page actually asks for, independent of
 // optional service-worker prefetches. Then exercise the full group detail.
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 try{
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
  const p=await ctx.newPage();p.setDefaultTimeout(16000);const reqs=[],errors=[];
  p.on('request',r=>reqs.push(new URL(r.url())));p.on('pageerror',e=>errors.push(e.message));
  await p.goto(server.origin+'/index.html');
  await p.evaluate(()=>{localStorage.ai_custom_characters=JSON.stringify([{id:'A',name:'Alpha'},{id:'B',name:'Beta'}]);});
  await p.locator('[data-drag="app_chat"]').tap();await p.waitForURL('**/chat/v21/home.html');
  await p.locator('[data-conversation="A"]').waitFor();
  for(const h of helpers){assert.deepEqual(reqs.filter(u=>u.pathname==='/'+h+'.r34.js').map(u=>u.searchParams.get('mao_rev')),[server.release]);assert.equal(reqs.some(u=>u.pathname==='/'+h+'.js'),false);}
  await p.locator('#p-home .rootactions button').last().tap();await p.getByRole('button',{name:/发起群聊/}).tap();
  await p.locator('#v21GroupName').fill('Synthetic Local Group');
  await p.locator('[data-v21-group-member][value="A"]').check();await p.locator('[data-v21-group-member][value="B"]').check();await p.locator('#v21GroupCreate').tap();
  await p.waitForURL(u=>u.pathname==='/chat/v21/r21.html');
  await p.waitForFunction(()=>window.MaoV21Chat?.current()?.type==='group'&&document.querySelector('#p-chat.active'));
  for(const h of helpers)assert.deepEqual(reqs.filter(u=>u.pathname==='/'+h+'.js').map(u=>u.searchParams.get('mao_rev')),[server.release]);
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.phone_groups)[0].groupName),'Synthetic Local Group');assert.deepEqual(errors,[]);
  console.log('PASS actual stamped list requests, both role choices, new group created, full R21 group entry and no page errors',engine.name());
 }finally{await ctx.close();}
 // Static code is public and version-bound. No private page is read offline.
 const offline=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'allow'});
 try{
  const p=await offline.newPage();await p.goto(server.origin+'/index.html');await p.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:25000});
  const urls=helpers.map(h=>'/'+h+'.r34.js?mao_rev='+server.release);
  await p.waitForFunction(async urls=>{for(const u of urls)if(!await caches.match(u))return false;return true;},urls,{timeout:25000});
  await offline.setOffline(true);
  const values=await p.evaluate(async urls=>Promise.all(urls.map(async u=>{const r=await fetch(u);return [r.status,r.headers.get('x-mao-release'),(await r.text()).length]})),urls);
  for(const [code,release,length] of values){assert.equal(code,200);assert.equal(release,server.release);assert.ok(length>100);}
  console.log('PASS installed SW serves both exact-release public helpers offline',engine.name());
 }finally{await offline.close();}
}finally{await browser.close();await server.close();}
