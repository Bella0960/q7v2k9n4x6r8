// DIST=... node perf/mobile-media.mjs   (after npm run build)
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from '../tests/helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer({root:process.env.DIST || 'dist'});

try {
  for (const engine of [chromium,webkit]) {
    if(process.env.ENGINE && engine.name()!==process.env.ENGINE)continue;
    const browser = engine===webkit ? null : await engine.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {});
    try {
      const n=500;
      const options = {...devices[engine===webkit?'iPhone 13':'Pixel 7'],
        viewport:{width:390,height:844},serviceWorkers:'block'};
      const ctx=browser ? await browser.newContext(options) : await webkit.launchPersistentContext('',{...options,...(process.env.WEBKIT_PATH?{executablePath:process.env.WEBKIT_PATH}:{})});
      try {
        await ctx.route('**/*',r=>{
          const u=new URL(r.request().url());
          if(u.origin!==server.origin)return r.abort();
          if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});
          if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
          return r.continue();
        });
        if(process.env.BASELINE_RUNTIME){
          const original=readFileSync(process.env.BASELINE_RUNTIME,'utf8');
          await ctx.route('**/chat-v21-chat-runtime.js*',route=>route.fulfill({status:200,contentType:'text/javascript',body:original}));
        }
        await ctx.addInitScript(n=>{
          if(sessionStorage.seeded)return;
          sessionStorage.seeded='1';
          localStorage.ai_custom_characters=JSON.stringify([{id:'A',name:'测试',createdAt:1}]);
          localStorage.v21_chat_settings_A=JSON.stringify({textSnow:false});
          localStorage.chat_history_A=JSON.stringify(Array.from({length:n},(_,i)=>({mid:'outperf-'+i,role:i%2?'assistant':'user',type:'text',text:'长历史对话 '+i+'。'.repeat(20),time:1700000000000+i*1000})));
        },n);
        const p=await ctx.newPage();
        p.setDefaultTimeout(30000);
        const report={engine:engine.name(),version:ctx.browser()?.version(),n};
        await p.goto(server.origin+'/chat/v21/r21.html?chat=A&type=role&name=测试');
        await p.waitForFunction(n=>window.chatLoadedRange?.()?.list.length===n&&document.querySelector('#chatStream').textContent.includes('长历史对话 '+(n-1)),n);
        await p.evaluate(async()=>{
          const canvas=document.createElement('canvas');
          canvas.width=canvas.height=32;
          const c=canvas.getContext('2d'),repo=new PhoneStorage.MediaRepository();
          const history=JSON.parse(localStorage.chat_history_A);
          for(let i=0;i<50;i++){
            c.fillStyle='rgb('+i+',30,60)';
            c.fillRect(0,0,32,32);
            const blob=await new Promise(resolve=>canvas.toBlob(resolve));
            const result=await repo.putBlob(blob,{type:'chat-media',mimeType:'image/png',ownerType:'chat-message',ownerId:'fixture-'+i});
            if(!result.ok)throw Error(JSON.stringify(result.error));
            Object.assign(history[history.length-1-i],{type:'image',photoAssetId:result.value.assetId,text:'[图片]'});
          }
          localStorage.chat_history_A=JSON.stringify(history);
        });
        await ctx.route('**/media-repository.js*',async route=>{
          const response=await route.fetch();
          await route.fulfill({response,body:await response.text()+`
            ;(()=>{
              const proto=PhoneStorage.MediaRepository.prototype,original=proto.toDataUrl;
              const probe=window.readProbe={active:0,peak:0,ids:[]};
              proto.toDataUrl=async function(id){
                probe.ids.push(id);
                probe.peak=Math.max(probe.peak,++probe.active);
                try{return await original.call(this,id)}finally{probe.active--}
              };
            })();`});
        });
        await p.reload();
        const baseline=process.env.BASELINE==='1';
        for(const rows of [28,46]){
          if(rows===46)await p.locator('#chatStream').evaluate(s=>s.scrollTop=0);
          await p.waitForFunction(({rows,baseline})=>{
            const s=document.querySelector('#chatStream'),box=s.getBoundingClientRect();
            const pics=[...s.querySelectorAll('.paperpic .photo')];
            const wanted=baseline?pics:pics.filter(el=>{const r=el.getBoundingClientRect();return r.bottom>box.top&&r.top<box.bottom;});
            return pics.length===rows&&wanted.length>0&&wanted.every(el=>el.style.backgroundImage.includes('data:image'))&&window.readProbe?.active===0;
          },{rows,baseline});
          report[rows]=await p.evaluate(()=>({peak:readProbe.peak,unique:new Set(readProbe.ids).size,rows:document.querySelectorAll('#chatStream [data-archive-message]').length}));
          assert.equal(report[rows].rows,rows);
          if(baseline)assert.equal(report[rows].unique,rows);
          else {assert.ok(report[rows].peak<=3,JSON.stringify(report));assert.ok(report[rows].unique<rows,JSON.stringify(report));}
        }
        // Seek outside the original viewport. Previously deferred media must become readable.
        await p.evaluate(()=>scrollToHistoryMid('outperf-450',0));
        await p.waitForFunction(()=>document.querySelector('#chatStream [data-archive-message="450"] .photo')?.style.backgroundImage.includes('data:image/png'));
        report.cache=await p.evaluate(async()=>{
          const ids=JSON.parse(localStorage.chat_history_A).slice(-50).map(m=>m.photoAssetId);
          const persisted=localStorage.chat_history_A;
          const urls=await Promise.all(ids.map(id=>MaoV21Chat.mediaDataUrl(id)));
          if(urls.some(u=>!u.startsWith('data:image/png;')))throw Error('lost original image');
          // Re-establish deterministic LRU order after concurrent completion.
          for(const id of ids)await MaoV21Chat.mediaDataUrl(id);
          const recent=ids.at(-1),old=ids[0];
          const before=readProbe.ids.length;await MaoV21Chat.mediaDataUrl(recent);
          const recentExtra=readProbe.ids.length-before;
          const preOld=readProbe.ids.length;if(old)await MaoV21Chat.mediaDataUrl(old);
          return {peak:readProbe.peak,recentExtra,oldExtra:readProbe.ids.length-preOld,historyUnchanged:persisted===localStorage.chat_history_A};
        });
        assert.equal(report.cache.recentExtra,0);
        assert.equal(report.cache.historyUnchanged,true);
        if(!baseline){assert.equal(report.cache.oldExtra,1);assert.ok(report.cache.peak<=3);}
        console.log(JSON.stringify(report));
      } finally {await ctx.close();}
    } finally {await browser?.close();}
  }
} finally {await server.close();}
