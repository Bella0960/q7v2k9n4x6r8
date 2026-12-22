import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import { performance } from 'node:perf_hooks';
import {chromium,webkit,devices} from 'playwright';
import worker from '../worker.js';

const engine=process.env.ENGINE||'chromium', apple=engine==='webkit';
const base=process.env.BASELINE==='1';
const delay=Number(process.env.RUNTIME_DELAY||0);
const samples=Number(process.env.SAMPLES||3);
const root=process.env.DIST||'dist';
const fixture={id:'MAO-TESTTESTTEST0001',username:'QA Synthetic',role:'user',status:'active'};
const env={ASSETS:{async fetch(req){
 const u=new URL(req.url), name=u.pathname.replace(/^\//,'')||'index.html';
 if(name.includes('..'))return new Response(null,{status:400});
 const types={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',png:'image/png',svg:'image/svg+xml',woff2:'font/woff2',webp:'image/webp'};
 try{return new Response(await fs.readFile(root+'/'+name),{headers:{'content-type':types[name.split('.').at(-1)]||'application/octet-stream','access-control-allow-origin':'*'}})}catch{return new Response(null,{status:404});}
}},CLOUD_DB:{idFromName:()=>1,get:()=>({fetch:async r=>new URL(r.url).pathname==='/api/accounts/me'&&r.headers.get('cookie')?.includes('mao_synthetic=1')?Response.json({ok:true,account:fixture}):Response.json({ok:false},{status:401})})}};
const server=http.createServer(async(req,res)=>{
 try{
 const r=await worker.fetch(new Request('http://'+req.headers.host+req.url,{headers:req.headers,method:req.method}),env);
 res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 }catch{res.writeHead(500).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const rows=[];
try{
 for(let i=0;i<samples;i++){
  const c=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
  await c.addCookies([{name:'mao_synthetic',value:'1',url:origin}]);
  await c.route(/^https?:\/\/(?!127\.0\.0\.1:)/,r=>r.abort());
  let intercepted=0, releaseSearch;
  const searchGate = process.env.ASSERT_PENDING==='1'&&!base ? new Promise(r=>{releaseSearch=r}) : null;
  await c.route(u=>u.pathname==='/shared/js/chat-v21-chat-runtime.js',async r=>{
   if(r.request().headers().referer?.includes('/chat/v21/home.html')){intercepted++;if(delay)await new Promise(x=>setTimeout(x,delay));if(searchGate)await searchGate;}
   await r.continue();
  });
  await c.addInitScript(()=>{
    if(!location.pathname.includes('/chat/v21/home.html'))return;
    const d=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');
    window.__r34ListPaints=0;
    Object.defineProperty(Element.prototype,'innerHTML',{...d,set(v){
      if(this.id==='conversationList')window.__r34ListPaints++;
      return d.set.call(this,v);
    }});
  });
  const p=await c.newPage(), errors=[];
  p.setDefaultTimeout(10000);
  p.on('pageerror',e=>errors.push(String(e)));
  await p.goto(origin+'/index.html',{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);
  await p.evaluate(()=>{
    if(localStorage.getItem('__perf_r34'))return;
    localStorage.setItem('__perf_r34','1');
    localStorage.setItem('myProfile',JSON.stringify({nickname:'合成档案成员',cover:'ridge'}));
    localStorage.setItem('chat_list_cover_v1','forest');
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'A',name:'专属合成联系人',createdAt:1,avatar:'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path fill="#876" d="M0 0h8v8H0z"/></svg>')}]));
    localStorage.setItem('chat_history_A',JSON.stringify([{mid:'p-1',role:'assistant',name:'专属合成联系人',type:'text',text:'搜索测试消息',time:1700000000000}]));
  });

  await p.locator('[data-drag="app_chat"]').waitFor({state:'visible'});
  const t=performance.now();
  await p.locator('[data-drag="app_chat"]').tap({noWaitAfter:true});
  await p.waitForURL('**/chat/v21/home.html',{waitUntil:'commit'});
  const row=p.locator('[data-conversation="A"] .conversation');
  await row.waitFor({state:'visible'}).catch(async e=>{console.error('HOME',await p.evaluate(()=>({scope:window.__MAO_ACCOUNT_SCOPE__,keys:Object.keys(localStorage),ready:document.readyState,rows:window.__MAO_V21_CONVERSATIONS__,body:document.body?.innerText.slice(0,150)})),errors);throw e;});
  const first=Math.round(performance.now()-t);
  const initially=await p.evaluate(()=>({searchReady:typeof window.MaoV21Chat?.search==='function',name:window.__MAO_V21_STATE__.name,cover:window.__MAO_V21_STATE__.cover}));
  assert.equal(initially.cover,'forest');
  if(!base)assert.equal(initially.name,'合成档案成员');
  if(!base){
    assert.match(await row.locator('.photo').evaluate(el=>el.style.backgroundImage),/data:image\/svg/);
    await p.waitForFunction(()=>performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd>0);
    assert.equal(await p.evaluate(()=>window.__r34ListPaints),1,'avatar is correct on first draw, no full replacement on DOMContentLoaded');
  }
  if(searchGate)assert.equal(initially.searchReady,false,'the real list must be usable before search finishes');
  if(base)assert.equal(initially.searchReady,true,'baseline parser waits for the search runtime');
  const navToRowMs=Math.round(await p.evaluate(()=>performance.now()));
  assert.ok(intercepted>0 || !delay); // Verify the impairment was actually applied.
  await p.locator('#p-home .rootactions button').first().tap();
  await p.locator('#overlaySearch').fill('搜索测试消息');
  if(searchGate){await p.getByText('正在加载档案搜索…',{exact:true}).waitFor(); releaseSearch();}
  await p.locator('.search-result').filter({hasText:'搜索测试消息'}).waitFor();
  await p.locator('.search-result').filter({hasText:'搜索测试消息'}).tap({noWaitAfter:true});
  await p.waitForURL('**/chat/v21/r21.html?**',{waitUntil:'commit'});
  await p.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='A'&&document.querySelector('#chatStream')?.textContent.includes('搜索测试消息')).catch(async e=>{console.error('ROLE',await p.evaluate(()=>({url:location.href, active:window.MaoV21Chat?.current()?.id, rows:document.querySelector('#chatStream')?.textContent?.slice(0,150),home:document.querySelector('#p-home')?.className,keys:Object.keys(localStorage)})),errors);throw e;});
  await p.locator('#p-chat .chat-head button').first().tap({noWaitAfter:true});
  await p.waitForURL('**/chat/v21/home.html',{waitUntil:'commit'});
  await p.locator('[aria-label="返回桌面"]').tap({noWaitAfter:true});
  await p.waitForURL('**/index.html',{waitUntil:'commit'});
  const settingsStart=performance.now();
  await p.locator('[data-drag="app_settings"]').tap({noWaitAfter:true});
  await p.waitForURL('**/settings/settings.html',{waitUntil:'commit'});
  const title=p.locator('a[aria-label="SYSTEM TERMINAL，返回桌面"]');
  await title.waitFor({state:'visible'});
  const settingsMs=Math.round(performance.now()-settingsStart);
  const returnStart=performance.now();
  await title.tap({noWaitAfter:true});
  await p.waitForURL('**/index.html',{waitUntil:'commit'});
  await p.locator('[data-drag="app_chat"]').waitFor({state:'visible'});
  const returnMs=Math.round(performance.now()-returnStart);
  assert.deepEqual(errors,[]);
  rows.push({first,navToRowMs,settingsMs,returnMs,searchReadyAtFirstRow:initially.searchReady,intercepted});
  await c.close();
 }
 console.log(JSON.stringify({engine,base,delay,rows}));
}finally{await browser.close();await new Promise(r=>server.close(r));}
