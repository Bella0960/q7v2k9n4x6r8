import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const A='MAO-AAAAAAAAAAAA', own='__mao_account_v1__'+A+'__', other='__mao_account_v1__MAO-BBBBBBBBBBBB__';
const server=await startPwaBuiltServer();
try {
 for (const engine of [chromium,webkit]) {
  const browser=await engine.launch({executablePath:engine===webkit?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH});
  try {
   const ctx=await browser.newContext({...devices[engine===webkit?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
   const unexpected=[];
   await ctx.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==server.origin){unexpected.push('external');return route.abort();}
    if(url.pathname==='/writer')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>writer</title>'});
    if(url.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account:{id:A,role:'user',status:'active'}}});
    if(url.pathname.startsWith('/api/')){unexpected.push(url.pathname);return route.abort();}
    if(url.pathname==='/listener')return route.fulfill({contentType:'text/html',body:`<!doctype html>
     <meta name="mao-account-id" content="${A}"><meta name="mao-account-role" content="user">
     <script src="/shared/js/mao-account-scope.js"></script>
     <script src="/shared/js/phone/chat-message-policy.js"></script>
     <body><script src="/shared/js/chat-notifier.js"></script>`});
    return route.continue();
   });
   const w=await ctx.newPage();await w.goto(server.origin+'/writer');
   const r=await ctx.newPage();
   await r.addInitScript(()=>{
    window.stats={reads:0,locks:[],keys:[]};
    const get=Storage.prototype.getItem,request=navigator.locks.request.bind(navigator.locks);
    Storage.prototype.getItem=function(k){
     if(k.endsWith('chat_proactive_request_lock'))stats.reads++;
     return get.call(this,k);
    };
    navigator.locks.request=function(name,...args){
     if(name.startsWith('mao-followup-scheduler:'))stats.locks.push(name);
     return request(name,...args);
    };
    addEventListener('storage',e=>{if(e.isTrusted)stats.keys.push(e.key)},true);
   });
   await r.goto(server.origin+'/listener');
   await r.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.ChatNotifier);
   await r.evaluate(()=>ChatNotifier.start());
   let n=0;
   async function probe(prefix,cfg,enabled,expired=false){
    if(!expired)await r.evaluate(c=>localStorage.setItem('cloud_devices',JSON.stringify(c)),cfg);
    await r.waitForTimeout(100);
    await r.evaluate(()=>{stats={reads:0,locks:[],keys:[]}});
    const id='probe'+(++n);
    await w.evaluate(({prefix,id})=>{
     localStorage.setItem(prefix+'chat_proactive_contact_'+id,'true');
     localStorage.setItem(prefix+'chat_followup_enabled_'+id,'true');
     localStorage.setItem(prefix+'chat_history_'+id,'[]');
    },{prefix,id});
    await r.waitForFunction(()=>stats.keys.length>=3,null,{timeout:3000});
    await r.waitForTimeout(100);
    const s=await r.evaluate(id=>({...stats,history:ChatMessagePolicy.isChatHistoryStorageKey(stats.keys.find(k=>k.endsWith('chat_history_'+id)),id)}),id);
    console.log(engine.name(),n,s.reads,s.locks.length,s.history);
    assert.equal(s.reads>0,enabled);
    assert.deepEqual(s.locks,enabled?Array(2).fill('mao-followup-scheduler:'+A):[]);
    assert.equal(s.history,!expired&&(prefix===own));
    assert.deepEqual(unexpected,[]);
   }
   await probe(own+own,{},false);
   await probe(own,{},true);
   for(const key of [other,other+other,other+own,own+other,''])await probe(key,{},false);
   await probe(own,{contact:false},false);
   await probe(own,{permissions:[true,true,false,true,false]},false);
   await r.clock.setFixedTime(new Date('2026-01-15T12:00:00'));
   await probe(own,{start:'13:00',end:'14:00'},false);
   await r.evaluate(()=>dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
   await probe(own,{},false);
   await probe(own+own,{},false);
   await r.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
   await r.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);
   await probe(own,{},true);
   await r.evaluate(()=>{localStorage.setItem('cloud_devices','{}');window[Symbol.for('mao.account.scope.runtime.v1')].invalidate()});
   await probe(own,{},false,true);
  } finally {await browser.close();}
 }
} finally {await server.close();}
