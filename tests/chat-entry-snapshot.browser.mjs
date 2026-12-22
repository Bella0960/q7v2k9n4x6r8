import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',baseline=process.env.BASELINE==='1';
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'}),browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {for(const n of (process.env.COUNTS||'800,1600,5000').split(',').map(Number))for(const variant of (process.env.VARIANTS||'stable,changed,invalid,group,owner-change,scope-change').split(',')){
 const profile=apple?mkdtempSync(join(tmpdir(),'mao-entry-wpe-')):null,opts={...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'};
 const ctx=apple?await webkit.launchPersistentContext(profile,opts):await browser.newContext(opts);
 const id=variant==='group'?'G':'A',name=variant==='group'?'合成群聊':'合成同名角色',type=variant==='group'?'group':'role';
 const account='MAO-ENTRYSNAP001';
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(/\/(?:profile\/profile|chat\/v21\/r21)\.html$/.test(u.pathname)){const resp=await r.fetch(),html=await resp.text(),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/account/account-scope.js?v=2" data-mao-account-scope></script><script src="/shared/js/mao-account-scope.js?v=4"></script>';return r.fulfill({response:resp,body:html.replace(/<head[^>]*>/i,x=>x+tags)});}if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});return r.continue()});
 const page=await ctx.newPage();
 await page.goto(server.origin+'/profile/profile.html');await page.waitForFunction(ac=>window.__MAO_ACCOUNT_SCOPE__?.ready===true&&window.__MAO_ACCOUNT_SCOPE__.accountId===ac,account);
 await page.evaluate(({n,id,variant})=>{
  localStorage.ai_custom_characters=JSON.stringify([{id:'A',name:'合成同名角色',createdAt:1},{id:'B',name:'合成同名角色',createdAt:2}]);
  localStorage.phone_groups=JSON.stringify([{id:'G',name:'合成群聊',groupName:'合成群聊',type:'group',owner:'me',members:[{id:'A',name:'合成同名角色'},{id:'B',name:'另成员'}],settings:{secretIdentity:true}}]);
  localStorage.v21_chat_settings_A=JSON.stringify({textSnow:false});localStorage.v21_chat_settings_G=JSON.stringify({textSnow:false});
  const rows=Array.from({length:n},(_,i)=>({mid:'entry-'+id+'-'+i,role:i%2?'user':'assistant',senderId:i%2?'me':'A',senderName:i%2?'我':'合成同名角色',type:'text',text:'合成历史 '+i,content:i%7===0?'合成历史 '+i:undefined,time:1700000000000+i*1000}));
  if(variant==='invalid')rows.splice(n-5,0,null);
  localStorage.setItem('chat_history_'+id,JSON.stringify(rows));localStorage.chat_history_B=JSON.stringify([{mid:'other-entry',role:'assistant',type:'text',text:'独立角色数据',time:1}]);
 },{n,id,variant});
 await page.addInitScript(({id,variant})=>{
  if(!location.pathname.endsWith('/chat/v21/r21.html'))return;
  const p=window.__entrySnapshotStats={parses:[],reads:[],renders:[],changed:false,previewMutation:false};
  const jp=JSON.parse,js=JSON.stringify,get=Storage.prototype.getItem;
  const path=()=>String(new Error().stack||'');
  const isHistoryCall=stack=>/historyForR21|prepareR21HistoryBootstrap|readRenderRaw/.test(stack);
  JSON.parse=function(v,...a){const st=path();if(typeof v==='string'&&v.length>10000&&v.includes('"mid":"entry-'+id+'-')&&isHistoryCall(st))p.parses.push(st.includes('prepareR21HistoryBootstrap')?'prepare':st.includes('historyForR21')?'bridge':'render');return jp.call(this,v,...a)};
  Storage.prototype.getItem=function(k){const st=path();if(String(k).endsWith('chat_history_'+id)&&isHistoryCall(st)&&!st.includes('wrappedGetItem'))p.reads.push(st.includes('prepareR21HistoryBootstrap')?'prepare':st.includes('historyForR21')?'bridge':'render');return get.call(this,k)};
  const d=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');
  Object.defineProperty(Element.prototype,'innerHTML',{...d,set(value){const result=d.set.call(this,value);if(this.id!=='chatStream')return result;const num=this.querySelectorAll('[data-archive-message]').length;
    if(!num)return result;p.renders.push(num);
    if(p.renders.length===1){
      const preview=window.__MAO_V21_INITIAL_MESSAGES__;
      if(Array.isArray(preview)&&preview.length){preview[preview.length-1].text='仅引导文字篡改';p.previewMutation=true;}
      if(variant==='changed'&&!p.changed){p.changed=true;const key='chat_history_'+id;const h=jp(localStorage.getItem(key));h[h.length-1].text='引导后真实存储更新';h[h.length-1].content='引导后真实存储更新';localStorage.setItem(key,js(h));}
      if(variant==='owner-change')window.MaoV21Chat.open({id:'B',type:'role',name:'合成同名角色'});
      if(variant==='scope-change')window.__MAO_ACCOUNT_SCOPE__=Object.freeze({...window.__MAO_ACCOUNT_SCOPE__});
    }
    return result;
  }});
 },{id,variant});
 await page.goto(server.origin+'/chat/v21/r21.html?chat='+id+'&type='+type+'&name='+encodeURIComponent(name));
 await page.waitForFunction(({id,n,variant})=>window.MaoV21Chat?.current()?.id===id&&window.chatLoadedRange?.()?.list.length===n&&document.querySelector('#chatStream')?.textContent.includes(variant==='changed'?'引导后真实存储更新':'合成历史 '+(n-1)),{id,n,variant});
 const stats=await page.evaluate(()=>({...window.__entrySnapshotStats,actual:window.chatLoadedRange().list.length,text:document.querySelector('#chatStream').textContent}));
 console.log(JSON.stringify({n,variant,engine:apple?'webkit':'chromium',parses:stats.parses,reads:stats.reads,renders:stats.renders,actual:stats.actual}));
 assert.equal(stats.actual,n);assert.equal(stats.renders.length,2);assert.equal(stats.renders.at(-1),28);assert.ok(stats.previewMutation);assert.ok(!stats.text.includes('仅引导文字篡改'));
 const want=baseline||['changed','invalid','owner-change','scope-change'].includes(variant)?2:1;
 assert.equal(stats.parses.length,want,'initial whole-history parses');assert.equal(stats.reads.length,2,'always confirm the latest storage bytes');
 await page.evaluate(()=>MaoV21Chat.refresh());
 assert.equal(await page.evaluate(()=>window.__entrySnapshotStats.parses.length),want+1,'snapshot must be one-shot');
 if(variant==='stable'){await page.goto(server.origin+'/chat/v21/r21.html?chat=B&type=role&name='+encodeURIComponent(name));await page.waitForFunction(()=>MaoV21Chat?.current()?.id==='B'&&document.querySelector('#chatStream')?.textContent.includes('独立角色数据'));assert.equal(await page.locator('#chatStream [data-archive-message]').count(),1);}
 await ctx.close();if(profile)rmSync(profile,{recursive:true,force:true});
}}finally{await browser?.close();await server.close()}
