import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const source=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
const origin='https://maomao.test';
const entries=['./index.html','./account/index.html','./account/bootstrap.html','./shared/js/font-loader.js','./asset.png','./private.png','./vary.png','./wrong.js','./manifest.json','./admin/admin.js'];
const fixtureSource=source.replace(/const APP_SHELL = \[[\s\S]*?\n\];/,'const APP_SHELL = '+JSON.stringify(entries)+';');
function fixture({cached=null,stall=false}={}){
 const handlers={},writes=[],calls=[];
 let active=0,peak=0,skipped=0;
 const response=(type,headers={})=>new Response('fixture',{headers:{'content-type':type,...headers}});
 const cache={put:async(req,res)=>{writes.push(req.url)},match:async()=>cached,add:()=>{throw Error('unguarded Cache.add')}};
 const self={location:new URL(origin),registration:{scope:origin+'/'},addEventListener:(k,f)=>handlers[k]=f,skipWaiting:async()=>{skipped++}};
 const fetch=async(input,options={})=>{
  const url=new URL(typeof input==='string'?input:input.url,origin);
  calls.push(url.pathname);
  if(url.pathname==='/pwa-pages.json'){
   if(stall)return new Promise(()=>{});
   return {ok:true,json:async()=>['./chat/chat/chat.html','./account/index.html']};
  }
  active++;peak=Math.max(peak,active);await Promise.resolve();active--;
  if(url.pathname.endsWith('/private.png'))return response('image/png',{'cache-control':'private="Set-Cookie"'});
  if(url.pathname.endsWith('/vary.png'))return response('image/png',{vary:'*'});
  if(url.pathname.endsWith('/wrong.js'))return response('text/html');
  if(url.pathname.endsWith('.js'))return response('text/javascript');
  if(url.pathname.endsWith('.png'))return response('image/png');
  if(url.pathname.endsWith('.json'))return response('application/manifest+json');
  return response('text/html');
 };
 runInNewContext(fixtureSource,{self,caches:{open:async()=>cache},fetch,URL,Request,Response,AbortController,setTimeout:(fn,ms)=>setTimeout(fn,stall?5:ms),clearTimeout});
 return {writes,calls,get peak(){return peak},get skipped(){return skipped},
   install(){let done;handlers.install({waitUntil:p=>done=p});return done},
   request(url){let done;handlers.fetch({request:new Request(origin+url),respondWith:p=>done=p,waitUntil(){}});return done}};
}
test('unstamped install uses at most four parallel requests and admits only public typed resources',async()=>{
 const f=fixture();await f.install();
 assert.equal(f.skipped,1);assert.ok(f.peak<=4);
 assert.deepEqual(f.writes.map(url=>new URL(url).pathname).sort(),['/account/bootstrap.html','/account/index.html','/asset.png','/manifest.json','/shared/js/font-loader.js'].sort());
 assert.ok(!f.calls.includes('/index.html'));assert.ok(!f.calls.includes('/chat/chat/chat.html'));assert.ok(!f.calls.includes('/admin/admin.js'));
});
test('stalled optional manifest cannot block unstamped install',async()=>{
 const f=fixture({stall:true});await f.install();assert.equal(f.skipped,1);assert.equal(f.writes.length,0);
});
test('legacy font-loader alias refuses cached private or non-JavaScript bytes',async()=>{
 for(const cached of [new Response('old',{headers:{'content-type':'text/html'}}),new Response('old',{headers:{'content-type':'text/javascript','cache-control':'private="X"'}})]){
  const f=fixture({cached});const res=await f.request('/shared/js/font-loader.js?v=old');assert.equal(await res.text(),'fixture');assert.equal(f.calls.length,1);
 }
 const cached=new Response('valid',{headers:{'content-type':'text/javascript'}});
 const f=fixture({cached});assert.equal(await f.request('/shared/js/font-loader.js?v=old'),cached);assert.equal(f.calls.length,0);
});
