import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const baseline=process.env.BASELINE==='1';
const counts=(process.env.COUNTS||'500,3000').split(',').map(Number);
for(const [engineName,engine] of [['chromium',chromium],['webkit',webkit]]) {
  test('real R21 gift append keeps history DOM and saved bytes: '+engineName,{timeout:120000},async()=>{
    const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
    let browser;
    try {
      browser=await engine.launch(engineName==='chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
      for(const n of counts){
        const ctx=await browser.newContext({...devices[engineName==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
        try {
          await ctx.route('**/*',r=>{
            const u=new URL(r.request().url());
            if(u.origin!==server.origin)return r.abort();
            if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});
            if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
            return r.continue();
          });
          await ctx.addInitScript(({n})=>{
            if(sessionStorage.getItem('_append_perf_seeded'))return;
            sessionStorage.setItem('_append_perf_seeded','1');
            localStorage.ai_custom_characters=JSON.stringify([{id:'A',name:'同名测试角色',createdAt:1},{id:'B',name:'同名测试角色',createdAt:2}]);
            localStorage.v21_chat_settings_A=JSON.stringify({textSnow:false});
            localStorage.chat_history_A=JSON.stringify(Array.from({length:n},(_,i)=>({mid:'outperf-'+i,role:i%2?'assistant':'user',type:'text',text:'长历史对话 '+i+'。'.repeat(20),time:1700000000000+i*1000})));
            localStorage.chat_history_B=JSON.stringify([{mid:'B-owner-only',role:'assistant',type:'text',text:'另一角色独立历史',time:1700000000000}]);
          },{n});
          const page=await ctx.newPage(),url=server.origin+'/chat/v21/r21.html?chat=A&type=role&name='+encodeURIComponent('同名测试角色');
          await page.goto(url);
          await page.waitForFunction(n=>window.MaoV21Chat?.current()?.id==='A'&&window.chatLoadedRange?.()?.list.length===n&&document.querySelector('#chatStream').textContent.includes('长历史对话 '+(n-1)),n);
          const original=await page.evaluate(()=>JSON.parse(localStorage.chat_history_A));
          const other=await page.evaluate(()=>localStorage.chat_history_B);
          const timings=[],reads=[];
          for(let i=0;i<4;i++){
            // The real feature menu and gift composer, not a synthetic render call.
            await page.locator('#plusBtn').click();
            const gift=page.locator('#matrixExtra [data-extra="1"]');
            if(!await gift.evaluate(el=>el.closest('.folder')?.classList.contains('open')))await page.locator('#matrixExtra .folder-head').first().click();
            await gift.click();
            await page.locator('#specialText').fill('合成礼物 '+i);
            const start=await page.evaluate(()=>{
              const s=document.querySelector('#chatStream'),range=window.chatLoadedRange();
              window.__oldOutgoingRow=s.querySelector('[data-archive-message="'+(range.end-1)+'"]');
              const p=window.__outProbe={active:true,reads:0,click:0};
              if(!window.__outProbeInstalled){
                window.__outProbeInstalled=true;
                const get=Storage.prototype.getItem;
                Storage.prototype.getItem=function(key){if(window.__outProbe?.active&&String(key).endsWith('chat_history_A'))window.__outProbe.reads++;return get.call(this,key)};
              }
              const btn=document.querySelector('#overlay.active button[onclick="window.v21R4SendGift()"]');
              btn.addEventListener('click',()=>{p.click=performance.now()},{capture:true,once:true});
              return {old:!!window.__oldOutgoingRow,count:range.list.length};
            });
            assert.equal(start.old,true);
            assert.equal(start.count,n+i);
            await page.locator('#overlay.active button[onclick="window.v21R4SendGift()"]').click();
            await page.waitForFunction(({n,i})=>window.chatLoadedRange?.()?.list.length===n+i+1&&document.querySelector('#chatStream').textContent.includes('合成礼物 '+i),{n,i});
            const result=await page.evaluate(async()=>{
              await new Promise(requestAnimationFrame);
              const p=window.__outProbe;
              p.active=false;
              return {retained:window.__oldOutgoingRow.isConnected,ms:performance.now()-p.click,reads:p.reads,clicked:p.click>0};
            });
            assert.equal(result.clicked,true);
            if(!baseline)assert.equal(result.retained,true,'append must preserve actual already-rendered DOM');
            timings.push(result.ms);reads.push(result.reads);
          }
          const now=await page.evaluate(()=>JSON.parse(localStorage.chat_history_A));
          assert.deepEqual(now.slice(0,n),original,'existing history unchanged');
          assert.deepEqual(now.slice(n).map(m=>[m.type,m.text,m.gift.name]),Array.from({length:4},(_,i)=>['gift','[礼物] 合成礼物 '+i,'合成礼物 '+i]));
          assert.equal(await page.evaluate(()=>localStorage.chat_history_B),other);
          await page.reload();
          await page.waitForFunction(()=>document.querySelector('#chatStream').textContent.includes('合成礼物 3'));
          assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.chat_history_A)),now);
          await page.goto(server.origin+'/chat/v21/r21.html?chat=B&type=role&name='+encodeURIComponent('同名测试角色'));
          await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='B'&&document.querySelector('#chatStream').textContent.includes('另一角色独立历史'));
          assert.equal(await page.locator('#chatStream').getByText('合成礼物 3',{exact:true}).count(),0);
          const sorted=timings.slice().sort((a,b)=>a-b);
          console.log('R21_OUTGOING_PERF '+JSON.stringify({engine:engineName,baseline,n,reads,timings,medianMs:(sorted[1]+sorted[2])/2,maxMs:sorted.at(-1)}));
        }finally{await ctx.close();}
      }
    }finally{await browser?.close();await server.close();}
  });
}
