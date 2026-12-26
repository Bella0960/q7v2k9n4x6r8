// DIST=... node perf/mobile-r21.mjs   (after npm run build)
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from '../tests/helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer({root:process.env.DIST || 'dist'});
const widths = [360,375,390,393,412,430,600,768];
try {
  for (const engine of [chromium,webkit]) {
    const browser = await engine.launch();
    try {
      for (const n of [500,3000]) {
        const ctx = await browser.newContext({...devices[engine===webkit?'iPhone 13':'Pixel 7'],
          viewport:{width:390,height:844},serviceWorkers:'block'});
        await ctx.route('**/*',r=>{
          const u=new URL(r.request().url());
          if(u.origin!==server.origin)return r.abort();
          if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});
          if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
          return r.continue();
        });
        await ctx.addInitScript(n=>{
          if(sessionStorage.seeded)return;
          sessionStorage.seeded='1';
          localStorage.ai_custom_characters=JSON.stringify([{id:'A',name:'测试',createdAt:1}]);
          localStorage.v21_chat_settings_A=JSON.stringify({textSnow:false});
          localStorage.chat_history_A=JSON.stringify(Array.from({length:n},(_,i)=>({mid:'outperf-'+i,role:i%2?'assistant':'user',type:'text',text:'长历史对话 '+i+'。'.repeat(20),time:1700000000000+i*1000})));
        },n);
        const p=await ctx.newPage();
        p.setDefaultTimeout(12000);
        const report={engine:engine.name(),version:browser.version(),n};
        await p.goto(server.origin+'/chat/v21/r21.html?chat=A&type=role&name=测试');
        await p.waitForFunction(n=>window.chatLoadedRange?.()?.list.length===n&&document.querySelector('#chatStream').textContent.includes('长历史对话 '+(n-1)),n);
        const input=p.locator('#messageInput');
        await input.tap();
        report.keyboard=[];
        for(const width of n===500?widths:[390]){
          await p.setViewportSize({width,height:844});
          const sample=await p.evaluate(async()=>{
            const vv=visualViewport, phone=document.querySelector('#phone');
            const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            await frame();
            const height=innerHeight-300;
            Object.defineProperty(vv,'height',{configurable:true,value:height});
            let changes=0;
            const count=new MutationObserver(records=>changes+=records.length);
            count.observe(phone,{attributes:true,attributeFilter:['data-v21-keyboard']});
            const start=performance.now();
            for(let i=0;i<60;i++)vv.dispatchEvent(new Event(i%2?'scroll':'resize'));
            const dispatch=performance.now()-start;
            await frame();
            const bottom=document.querySelector('#messageInput').getBoundingClientRect().bottom;
            const safe=getComputedStyle(document.documentElement).getPropertyValue('--mao-safe-bottom');
            count.disconnect();
            delete vv.height;
            vv.dispatchEvent(new Event('resize'));
            return {changes,dispatch,bottom,height,safe};
          });
          report.keyboard.push({width,...sample});
          assert.ok(sample.bottom>0 && sample.bottom<=sample.height+1,JSON.stringify(sample));
          if(process.env.CHECK_KEYBOARD==='1')assert.equal(sample.changes,1);
          await p.waitForFunction(()=>!document.querySelector('[data-v21-keyboard="open"]'));
        }

        await p.setViewportSize({width:390,height:844});
        async function timed(key,el,done,value){
          await el.evaluate((node,event)=>node.addEventListener(event,()=>window.beginSample=performance.now(),{capture:true,once:true}),value?'input':'click');
          if(value)await el.fill(value);else await el.tap();
          await p.waitForFunction(done,value);
          const ms=await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>r(performance.now()-window.beginSample))));
          assert.ok(Number.isFinite(ms));
          (report[key]??=[]).push(ms);
        }
        for(let i=0;i<5;i++){
          await timed('input',input,v=>document.querySelector('#messageInput').value===v,'合成输入'+i);
          await timed('send',p.locator('.composer-row .send'),()=>!document.querySelector('#messageInput').value&&document.querySelector('#chatStream').textContent.includes('合成输入'));
          await p.waitForFunction(i=>document.querySelector('#chatStream').textContent.includes('合成输入'+i),i);
          await p.locator('#overlay.active button[onclick="closeOverlay()"]').tap();
        }
        await p.locator('#p-chat.active .chat-head > button:last-child').tap();
        const panel=p.locator('#p-chatSettings.active');
        const folder=panel.locator('.folder-head').filter({hasText:'角色与记忆'});
        if(!await folder.evaluate(el=>el.parentElement.classList.contains('open')))await folder.tap();
        const row=panel.locator('.setting-row').filter({hasText:'上下文条数'});
        for(let i=0;i<5;i++){
          const value=i%2?'50 条':'10 条';
          await row.tap();
          await timed('toggle',p.locator('#overlay .setting-row').filter({hasText:value}),()=>!document.querySelector('#overlay.active'));
          assert.match(await row.innerText(),new RegExp(value.split(' ')[0]));
        }
        console.log(JSON.stringify(report));
        if(n===500){
          await p.goto(server.origin+'/settings/settings.html');
          const settings={engine:engine.name()};
          for(let i=0;i<5;i++){
            await timed('enter',p.locator('.lp-item[data-idx="4"]'),()=>opened&&!isAnimating&&currentIdx===4&&window.__V9_MOUNT__?.mounted.includes(PAGE_LABELS[4]));
            await timed('exit',p.locator('#deckUi > #backBtn'),()=>!opened&&!isAnimating);
          }
          settings.enter=report.enter;settings.exit=report.exit;
          console.log(JSON.stringify(settings));
        }
        await ctx.close();
      }
    } finally {await browser.close();}
  }
} finally {await server.close();}
