// Exercise actual desktop taps and the Worker in a synthetic slow fixture.
// No live QA logins, no API quota. TTFB here is not a real-device/network claim.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, webkit, devices } from 'playwright';
import current from '../worker.js';
import {pathToFileURL} from 'node:url';
const implementation=process.env.NAV_BASELINE ? (await import(pathToFileURL(process.env.NAV_BASELINE))).default : current;
const apple=process.env.ENGINE==='webkit';
const dist=process.env.DIST||'dist';
const lag=160;
const active={id:'MAO-AAAAAAAAAAAA',username:'Synthetic',role:'user',status:'active'};
const watched=new Set(['/settings/settings.html','/chat/v21/home.html','/chat/v21/r21.html']);
const types={html:'text/html; charset=utf-8',js:'application/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml',png:'image/png',webp:'image/webp',jpg:'image/jpeg'};
const env={
 ASSETS:{async fetch(r) {
  const u=new URL(r.url); const p=u.pathname;
  if (watched.has(p)) await sleep(lag);
  if (p.includes('..')) return new Response(null,{status:404});
  const type=types[p.split('.').at(-1)]||'application/octet-stream';
  try { return new Response(await fs.readFile(dist+p),{headers:{'content-type':type,'access-control-allow-origin':'*'}}); }
  catch { return new Response(null,{status:404}); }
 }},
 CLOUD_DB:{idFromName:()=>0,get:()=>({async fetch(req){
  const p=new URL(req.url).pathname;
  if(p!=='/api/accounts/me') return new Response(null,{status:404});
  await sleep(lag);
  if(req.headers.get('cookie')?.includes('MAO_SESSION=fixture')) return Response.json({account:active});
  return Response.json({error:{code:'LOGIN_REQUIRED'}},{status:401});
 }})}
};
const events=[];
const server=http.createServer(async (q,s)=>{
 const start=performance.now(); const u='http://'+q.headers.host+q.url;
 const r=await implementation.fetch(new Request(u,{headers:q.headers,method:q.method}),env);
 if (watched.has(new URL(u).pathname)&&q.headers['sec-fetch-dest']==='document') events.push({path:new URL(u).pathname,ms:Math.round(performance.now()-start)});
 s.writeHead(r.status,Object.fromEntries(r.headers));
 s.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await ctx.route('**/*',r => r.request().url().startsWith(base+'/')?r.continue():r.abort());
 await ctx.addCookies([{name:'MAO_SESSION',value:'fixture',url:base,httpOnly:true}]);
 for(const [selector,path,ready] of [
  ['[data-drag="app_settings"]','/settings/settings.html','.lp-item'],
  ['[data-drag="app_chat"]','/chat/v21/home.html','body']
 ]){
  const page=await ctx.newPage();
  await page.goto(base+'/index.html',{waitUntil:'load'});
  if(path==='/chat/v21/home.html') await page.evaluate(()=>{
   localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'bench-chat',name:'本地测试角色'}]));
   localStorage.setItem('chat_history_bench-chat',JSON.stringify([{mid:'test-chat',role:'assistant',type:'text',text:'仅本地内容',time:Date.now()}]));
  });
  await Promise.all([page.waitForURL(url=>url.pathname===path),page.locator(selector).tap()]);
  await page.locator(ready).first().waitFor({state:'visible'});
  assert.equal(await page.locator('meta[name="mao-account-id"]').getAttribute('content'),active.id);
  if(path==='/chat/v21/home.html'){
   const chat=page.locator('[data-conversation="bench-chat"] .conversation');
   await Promise.all([page.waitForURL(url=>url.pathname==='/chat/v21/r21.html'&&url.searchParams.get('chat')==='bench-chat'),chat.tap()]);
   await page.waitForFunction(()=>document.querySelector('#p-chat.active #chatName')?.textContent==='本地测试角色');
   assert.equal(new URL(page.url()).searchParams.get('name'),'本地测试角色');
   assert.match(await page.locator('#chatStream').innerText(),/仅本地内容/);
   await Promise.all([page.waitForURL(url=>url.pathname==='/chat/v21/home.html'),page.locator('#p-chat .chat-head > button').first().tap()]);
   await page.locator('[data-conversation="bench-chat"] .conversation').waitFor({state:'visible'});
  }
  await page.close();
 }
 assert.equal(events.length,4,JSON.stringify(events));
 console.log(apple?'iPhone WebKit':'Android Chromium',process.env.NAV_BASELINE?'BASE':'NEW',JSON.stringify(events));
 if(!process.env.NAV_BASELINE)assert.ok(events.every(e=>e.ms<lag*1.8),JSON.stringify(events));
 await ctx.close();
}finally{await browser.close();await new Promise(r=>{server.close(r);server.closeAllConnections?.()});}
