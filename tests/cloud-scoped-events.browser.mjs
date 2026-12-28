import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const A='MAO-AAAAAAAAAAAA', B='MAO-BBBBBBBBBBBB';
const prefix=id=>'__mao_account_v1__'+id+'__';
const pending='cloud_context_pending_v1:role';
const srv=await startPwaBuiltServer();
try {
 for(const engine of [chromium,webkit]){
  const browser=await engine.launch({executablePath:engine===webkit?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH});
  try {
   const ctx=await browser.newContext({...devices[engine===webkit?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
   let account=A;
   const posts=[];
   await ctx.route('**/*', async route=>{
    const req=route.request(), u=new URL(req.url());
    if(u.origin!==srv.origin)return route.abort();
    if(u.pathname==='/writer')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>physical storage writer</title>'});
    if(u.pathname==='/listener')return route.fulfill({contentType:'text/html',body:`<!doctype html><meta name="mao-account-id" content="${account}"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script src="/shared/js/cloud-push-client.js"></script>`});
    if(!u.pathname.startsWith('/api/'))return route.continue();
    if(u.pathname.endsWith('/context-version'))posts.push([req.headers()['x-mao-account-context'],u.pathname,req.postDataJSON().eventId]);
    return route.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'},heartbeatTtlMs:120000,leaseDurationMs:120000}});
   });
   const w=await ctx.newPage();await w.goto(srv.origin+'/writer');
   const r=await ctx.newPage();
   const write=(key,value)=>w.evaluate(([k,v])=>localStorage.setItem(k,v),[key,value]);
   const arm=value=>r.evaluate(([k,v])=>localStorage.setItem(k,v),[pending,value]);
   for(const [i,id] of [A,A,B].entries()){
    account=id;
    await r.goto(srv.origin+'/listener?visit='+i);
    await r.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);
    await r.evaluate(async()=>{
     localStorage.setItem('cloud_device_v1',JSON.stringify({deviceId:'synthetic-device',secret:'s'.repeat(40)}));
     window.manager=await MaomaoCloud.startCharacterPresence('role',()=>true);
    });
    const own=prefix(id), other=prefix(id===A?B:A);
    // The preview must read the active role repository, not the event payload.
    await r.evaluate(async()=>{
     window.display='old';
     window.PhoneStorage={getCharacters:()=>[{id:'role',name:window.display,persona:'private'}]};
     await MaomaoCloud.setRolePreview(true);
     window.display='new';
     window.preview=()=>new Promise((resolve,reject)=>{
      const req=indexedDB.open('mao-local-role-preview-v1');
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{
       const db=req.result, read=db.transaction('preferences').objectStore('preferences').get(__MAO_ACCOUNT_SCOPE__.accountId);
       read.onsuccess=()=>{db.close();resolve(read.result?.roles)};
       read.onerror=()=>reject(read.error);
      };
     });
    });
    await write(own+other+'ai_custom_characters','ignored-'+i);
    await r.waitForTimeout(150);
    assert.deepEqual(await r.evaluate(()=>preview()),[['role','old']]);
    await write(own+own+'ai_custom_characters','untrusted-'+i);
    await r.waitForFunction(async()=> (await preview())?.[0]?.[1]==='new',null,{timeout:3000});
    assert.deepEqual(await r.evaluate(()=>preview()),[['role','new']]);
    await r.evaluate(()=>MaomaoCloud.setRolePreview(false));
    await write(own+'ai_custom_characters','ignored-'+i);
    await r.waitForTimeout(150);
    assert.equal(await r.evaluate(()=>preview()),undefined);
    const start=posts.length;
    await arm('pending-'+i);
    for(const k of [other,other+other,own+other,other+own,''])await write(k+pending,'ignored-'+i);
    await write(own+pending+'2','other-role-'+i);
    await r.waitForTimeout(250);
    assert.equal(posts.length,start,'foreign, mixed, raw or other role');
    // A physical key is a wake-up signal only. Never send its value.
    await write(own+own+pending,'untrusted-'+i);
    await r.waitForFunction(k=>localStorage.getItem(k)===null,pending,{timeout:2200});
    assert.deepEqual(posts.slice(start),[[id,'/api/characters/role/context-version','pending-'+i]]);
    await write(own+pending,'single-'+i);
    await r.waitForFunction(k=>localStorage.getItem(k)===null,pending,{timeout:2200});
    assert.deepEqual(posts.slice(start+1),[[id,'/api/characters/role/context-version','single-'+i]]);
    await r.evaluate(()=>manager.stop());
    await write(own+pending,'stopped-'+i);
    await r.waitForTimeout(200);
    assert.equal(posts.length,start+2);
    await w.evaluate(k=>localStorage.removeItem(k),own+pending);
    await w.evaluate(k=>localStorage.removeItem(k),other+pending);
    console.log(engine.name(),i,'PASS');
   }
  }finally{await browser.close();}
 }
}finally{await srv.close();}
