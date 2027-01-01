import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const A='MAO-AAAAAAAAAAAA', B='MAO-BBBBBBBBBBBB';
const prefix=id=>'__mao_account_v1__'+id+'__';
const fixture=(text)=>[{id:'local-moment',authorName:'本机角色',content:text,visibility:'public'}];

for(const [name,engine] of [['chromium',chromium],['webkit',webkit]]) {
  if(process.env.MAO_TEST_ENGINE && process.env.MAO_TEST_ENGINE!==name)continue;
  test('R34 latest moment reacts only to its own trusted storage events: '+name,{timeout:120000},async()=>{
    const server=await startPwaBuiltServer();let browser;
    try{
      browser=await engine.launch(name==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
      const ctx=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
      let account=A,dual=false;
      await ctx.route('**/*',async r=>{
        const u=new URL(r.request().url());
        if(['data:','blob:'].includes(u.protocol))return r.continue();
        if(u.origin!==server.origin)return r.abort();
        if(u.pathname==='/writer')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Physical key writer</title>'});
        if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});
        if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
        if(u.pathname!=='/chat/v21/home.html')return r.continue();
        const resp=await r.fetch();const html=await resp.text();
        const injected=html.replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user">'+(dual?'<meta name="mao-storage-generation" content="dual-v1">':'')+'<script src="/shared/js/mao-account-scope.js"></script>');
        assert.notEqual(injected,html);
        return r.fulfill({response:resp,body:injected});
      });
      const w=await ctx.newPage();await w.goto(server.origin+'/writer');
      const write=(key,value)=>w.evaluate(([k,v])=>localStorage.setItem(k,JSON.stringify(v)),[key,value]);
      const p=await ctx.newPage();p.setDefaultTimeout(12000);
      await p.addInitScript(()=>addEventListener('storage',e=>{if(e.isTrusted&&e.key?.endsWith('moments'))(window.momentSignals??=[]).push(e.key)},true));
      const text=()=>p.locator('.drawer-moments .moment-card .m-text').textContent();
      async function open(id,own){
        account=id;await write(own+'moments',fixture('原文 '+id));
        await p.bringToFront();
        await p.goto(server.origin+'/chat/v21/home.html',{waitUntil:'domcontentloaded'});
        await p.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.__MAO_ACCOUNT_SCOPE__.accountId===id,id);
        await p.waitForFunction(t=>document.querySelector('.drawer-moments .m-text')?.textContent===t,'原文 '+id);
        const box=await p.locator('#phone').boundingBox();
        await p.mouse.move(box.x+5,box.y+box.height/2);
        await p.mouse.down();await p.mouse.move(box.x+80,box.y+box.height/2,{steps:5});await p.mouse.up();
        await p.waitForFunction(()=>document.querySelector('#drawer').getAttribute('aria-hidden')==='false');
        await p.locator('.drawer-moments .moment-card').scrollIntoViewIfNeeded();
        assert.equal(await p.locator('.drawer-moments .moment-card').isVisible(),true);
        await p.evaluate(()=>{window.cardBefore=document.querySelector('.drawer-moments .moment-card')});
      }
      for(const [id,deployed,masked] of [[A,false,false],[B,true,false],[A,true,true]]){
        dual=deployed;
        const one=prefix(id),two=one+one,base=dual?two:one,other=prefix(id===A?B:A);
        const own=masked?base+'__mao_mask_v1__9_next_mask__':base;
        const wrong=masked?base:dual?one:two;
        if(masked){
          await write(base+'user_masks',[{id:'default_mask'},{id:'next_mask'}]);
          await write(base+'active_mask_id','next_mask');
          await write(base+'__mao_mask_partition_v1__',{version:1,activeId:'next_mask',legacyOwnerId:'default_mask'});
        }
        await open(id,own);
        for(const key of [other+'moments',other+other+'moments',one+other+'moments',other+one+'moments','moments',wrong+'moments']){
          const count=await p.evaluate(()=>window.momentSignals?.length||0);
          await write(key,fixture('不应显示 '+id+' '+key));
          await p.waitForFunction(n=>(window.momentSignals?.length||0)>n,count);
          assert.equal(await p.evaluate(()=>window.cardBefore===document.querySelector('.drawer-moments .moment-card')),true);
          assert.equal(await text(),'原文 '+id);
        }
        await write(own+'moments',[
          {id:'private',content:'私密不显示',visibility:'private'},
          {id:'deleted',content:'已删除不显示',deletedInV21:true},
          ...fixture('同账号的新动态 '+id)
        ]);
        await p.waitForFunction(t=>document.querySelector('.drawer-moments .m-text')?.textContent===t,'同账号的新动态 '+id,{timeout:2500});
        // Current-generation/mask events are only a wake-up signal; the
        // payload must never replace the active repository's value.
        await p.evaluate(()=>{window.cardBefore=document.querySelector('.drawer-moments .moment-card')});
        await p.evaluate(([key,value])=>window.dispatchEvent(new StorageEvent('storage',{key,newValue:value})),[own+'moments',JSON.stringify(fixture('事件载荷不应成为内容'))]);
        await p.waitForFunction(()=>window.cardBefore!==document.querySelector('.drawer-moments .moment-card'));
        assert.equal(await text(),'同账号的新动态 '+id);
        assert.equal(await p.locator('.drawer-moments .moment-card').count(),1);
        console.log(name,id,'own single/double/mask; 6 negative keys PASS');
      }
    }finally{await browser?.close();await server.close()}
  });
}
