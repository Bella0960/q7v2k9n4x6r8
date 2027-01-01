import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const A='MAO-AAAAAAAAAAAA', B='MAO-BBBBBBBBBBBB';
const prefix=id=>'__mao_account_v1__'+id+'__';
const group=name=>[{id:'g-scoped',name,ownerId:'__user',members:[{id:'r',name:'角色'}],preferences:{}}];
for(const [name,engine] of [['chromium',chromium],['webkit',webkit]]) {
  if(process.env.MAO_TEST_ENGINE&&process.env.MAO_TEST_ENGINE!==name)continue;
  test('group overview refreshes only current-account group and pin events: '+name,{timeout:120000},async()=>{
    const server=await startPwaBuiltServer();let browser;
    try {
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
        if(u.pathname!=='/chat/chat/group-play.html')return r.continue();
        const resp=await r.fetch(),html=await resp.text();
        const injected=html.replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user">'+(dual?'<meta name="mao-storage-generation" content="dual-v1">':'')+'<script src="/shared/js/mao-account-scope.js"></script>');
        assert.notEqual(injected,html);
        return r.fulfill({response:resp,body:injected});
      });
      const w=await ctx.newPage();await w.goto(server.origin+'/writer');
      const write=(key,value)=>w.evaluate(([k,v])=>localStorage.setItem(k,v),[key,typeof value==='string'?value:JSON.stringify(value)]);
      const p=await ctx.newPage();p.setDefaultTimeout(12000);
      await p.addInitScript(()=>addEventListener('storage',e=>{if(e.isTrusted&&(e.key?.includes('phone_groups')||e.key?.includes('chat_pin_')))(window.groupSignals??=[]).push(e.key)},true));
      const pin=p.getByRole('switch',{name:'置顶聊天'});
      const waitName=(t,timeout=3000)=>p.waitForFunction(t=>document.querySelector('.group-home-name')?.textContent===t,t,{timeout});
      for(const [id,deployed,masked] of [[A,false,false],[B,true,false],[A,true,true]]){
        account=id;dual=deployed;
        const one=prefix(id), two=one+one, base=dual?two:one, other=prefix(id===A?B:A);
        const own=masked?base+'__mao_mask_v1__9_next_mask__':base;
        const wrong=masked?base:dual?one:two;
        if(masked){
          await write(base+'user_masks',[{id:'default_mask'},{id:'next_mask'}]);
          await write(base+'active_mask_id','next_mask');
          await write(base+'__mao_mask_partition_v1__',{version:1,activeId:'next_mask',legacyOwnerId:'default_mask'});
        }
        await write(own+'phone_groups',group('群聊 '+id));
        await write(own+'chat_pin_g-scoped','false');
        await p.bringToFront();
        await p.goto(server.origin+'/chat/chat/group-play.html?id=g-scoped',{waitUntil:'domcontentloaded'});
        await p.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.__MAO_ACCOUNT_SCOPE__.accountId===id,id);
        await waitName('群聊 '+id,12000); // page startup; live update below retains 3-second deadline
        await p.locator('[data-group-action="expand"]').click();
        await p.locator('.archive-group-settings details[data-archive-folder="02"] > summary').click();
        assert.equal(await pin.getAttribute('aria-checked'),'false');
        await p.evaluate(()=>{window.groupBefore=document.querySelector('.group-home-name')});
        for(const key of [other+'phone_groups',other+other+'phone_groups',one+other+'phone_groups',other+one+'phone_groups','phone_groups',own+'phone_groups-other',own+'chat_pin_other',wrong+'phone_groups',wrong+'chat_pin_g-scoped']){
          const n=await p.evaluate(()=>window.groupSignals?.length||0);
          await write(key,group('不应显示 '+id+' '+String(deployed)+' '+String(masked)+' '+key));
          await p.waitForFunction(n=>(window.groupSignals?.length||0)>n,n);
          assert.equal(await p.evaluate(()=>window.groupBefore===document.querySelector('.group-home-name')),true);
        }
        await write(own+'phone_groups',group('更新群聊 '+id));
        await waitName('更新群聊 '+id);
        await p.evaluate(()=>{window.groupBefore=document.querySelector('.group-home-name')});
        await p.evaluate(([key,value])=>window.dispatchEvent(new StorageEvent('storage',{key,newValue:value})),[own+'phone_groups',JSON.stringify(group('事件载荷不应当作内容'))]);
        await p.waitForFunction(()=>window.groupBefore!==document.querySelector('.group-home-name'));
        assert.equal(await p.locator('.group-home-name').innerText(),'更新群聊 '+id);
        await write(own+'chat_pin_g-scoped','true');
        await p.waitForFunction(()=>document.querySelector('[data-target="pinned"]')?.getAttribute('aria-checked')==='true');
        await p.evaluate(()=>{window.groupBefore=document.querySelector('.group-home-name')});
        await p.evaluate(key=>window.dispatchEvent(new StorageEvent('storage',{key,newValue:'false'})),own+'chat_pin_g-scoped');
        await p.waitForFunction(()=>window.groupBefore!==document.querySelector('.group-home-name'));
        assert.equal(await pin.getAttribute('aria-checked'),'true');
        assert.equal(await p.locator('[data-group-action="expand"]').getAttribute('aria-expanded'),'true');
        assert.equal(await p.locator('.archive-group-settings details[data-archive-folder="02"]').getAttribute('open'),'');
        console.log(name,id,'group and pin exact generation/mask; nine negative signals; retain open folders PASS');
      }
    }finally{await browser?.close();await server.close()}
  });
}
