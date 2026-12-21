import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.js';

const site='https://qa.example.test';
const html='<!doctype html><html><head><meta name="mao-build-release" content="1234567890abcdef12345678"></head><body>STATIC-SHELL</body></html>';
const deferred=()=>{let resolve; const promise=new Promise(r=>{resolve=r});return {resolve,promise};};
const tick=()=>new Promise(r=>setImmediate(r));
const req=(pathname='/settings/settings.html',cookie='MAO_SESSION=synthetic',method='GET')=>new Request(site+pathname,{method,headers:{cookie,'sec-fetch-dest':'document','if-none-match':'"old"'}});
const session=(id='MAO-AAAAAAAAAAAA')=>Response.json({account:{id,role:'user',status:'active'}});
const rejected=(status,code)=>Response.json({error:{code}},{status});
const validAsset=()=>new Response(html,{headers:{'content-type':'text/html; charset=utf-8',etag:'"built"'}});
function envFor(auth, asset) {
 const got=[];
 const env={ASSETS:{fetch: async r=>{got.push(r);return asset(r,got.length);}},CLOUD_DB:{idFromName:()=>0,get:()=>({fetch:auth})}};
 return {env,got};
}
test('mobile document lookup overlaps auth, but no protected HTML is served before session verification',async()=>{
 const gate=deferred();
 const {env,got}=envFor(()=>gate.promise,validAsset);
 let finished=false;
 const result=worker.fetch(req(),env).then(r=>{finished=true;return r});
 await tick();
 assert.equal(got.length,1,'static shell lookup starts while the session request is still held');
 assert.equal(finished,false,'private HTML must still wait for verified identity');
 assert.equal(got[0].headers.get('cookie'),null);
 assert.equal(got[0].headers.get('if-none-match'),null);
 gate.resolve(session());
 const res=await result;
 assert.equal(res.status,200);
 assert.match(res.headers.get('cache-control'),/private, no-store/);
 assert.equal(res.headers.get('vary'),'Cookie');
 assert.match(await res.text(),/mao-account-id" content="MAO-AAAAAAAAAAAA"/);
 assert.equal(got.length,1,'do not fetch the same static shell twice on success');
});
test('the fast path never reuses another account scope or an earlier document response',async()=>{
 const {env,got}=envFor(r=>session(r.headers.get('cookie').endsWith('other')?'MAO-BBBBBBBBBBBB':'MAO-AAAAAAAAAAAA'),validAsset);
 const first=await worker.fetch(req(),env), second=await worker.fetch(req('/settings/settings.html','MAO_SESSION=other'),env);
 assert.match(await first.text(),/MAO-AAAAAAAAAAAA/);
 const secondHtml=await second.text();
 assert.match(secondHtml,/MAO-BBBBBBBBBBBB/);
 assert.doesNotMatch(secondHtml,/MAO-AAAAAAAAAAAA/);
 assert.equal(got.length,2);
});
test('invalid or revoked sessions and identity outages never receive the static response',async()=>{
 for(const [status,code,out] of [[401,'LOGIN_REQUIRED',302],[403,'ACCOUNT_DISABLED',302],[403,'IDENTITY_AUTHORITY_CHANGED',302],[503,'IDENTITY_AUTHORITY_UNAVAILABLE',503]]) {
   const {env}=envFor(()=>rejected(status,code),validAsset);
   const res=await worker.fetch(req(),env);
   assert.equal(res.status,out);
   assert.match(res.headers.get('cache-control'),/no-store/);
   assert.doesNotMatch(await res.text(),/STATIC-SHELL|mao-account-id/);
 }
});
test('anonymous, admin, query-string requests and HEAD keep the existing path',async()=>{
 const gate=deferred();
 const {env,got}=envFor(r=>r.headers.get('cookie')?gate.promise.then(()=>session()):rejected(401,'LOGIN_REQUIRED'),validAsset);
 const noCookie=await worker.fetch(req('/settings/settings.html',''),env);
 const pending=[req('/admin/admin-center.html'),req('/settings/settings.html?page=05'),req('/settings/settings.html','MAO_SESSION=synthetic','HEAD')].map(r=>worker.fetch(r,env));
 await tick();
 assert.equal(noCookie.status,302);
 assert.equal(got.length,0);
 gate.resolve(session());
 const [admin,query,head]=await Promise.all(pending);
 assert.equal(admin.status,302);
 assert.equal(query.status,200);
 assert.equal(head.status,200);
 assert.equal(await head.text(),'');
});
test('unexpected optimization response falls back; missing head still fails closed',async()=>{
 const {env,got}=envFor(()=>session(),(r,n)=>n===1?new Response(null,{status:304}):validAsset());
 const res=await worker.fetch(req(),env);
 assert.equal(res.status,200);
 assert.equal(got.length,2);
 const broken=envFor(()=>session(),()=>new Response('<html><body>STATIC-SHELL</body></html>',{headers:{'content-type':'text/html'}}));
 const safe=await worker.fetch(req(),broken.env);
 assert.equal(safe.status,503);
 assert.doesNotMatch(await safe.text(),/STATIC-SHELL/);
});


test('the direct R21 chat lookup keeps the original URL but does not pass conversation names to the asset binding',async()=>{
 const gate=deferred();
 const {env,got}=envFor(()=>gate.promise,validAsset);
 const result=worker.fetch(req('/chat/v21/r21.html?chat=role-1&name=Local+Fixture&type=role'),env);
 await tick();
 assert.equal(got.length,1);
 assert.equal(new URL(got[0].url).pathname,'/chat/v21/r21.html');
 assert.equal(new URL(got[0].url).search,'');
 gate.resolve(session());
 const res=await result;
 assert.equal(res.status,200);
 assert.match(await res.text(),/mao-account-id/);
});
