// Same-machine A/B: actual R34 -> R21 root taps; no network routing / no real data.
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from '../tests/helpers/pwa-built-server.mjs';
import assert from 'node:assert/strict';
const engine=process.env.ENGINE==='webkit'?webkit:chromium;
const apple=engine===webkit;
const dirs=[process.env.BASE,process.env.DIST||'dist'].filter(Boolean);
const browser=await engine.launch();
const sizes=[[20,30],[100,120]];
const labels={home:'CHATS',contacts:'CONTACTS',moments:'MOMENTS',me:'ME'};
const results=[];
const targetFor=id=>'#p-'+id+'.active .rootnav .tabs button.active';
const roundCount=3;
async function run(root,roles,posts,round){
 const server=await startPwaBuiltServer({root});
 const p=await browser.newPage({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block'});
 p.setDefaultTimeout(20000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 try{
  await p.addInitScript(()=>{
   document.addEventListener('click',e=>{
    const button=e.target.closest('.rootnav .tabs button');
    if(!button)return;
    sessionStorage.tabClick=JSON.stringify({at:Date.now(),origin:performance.timeOrigin});
    if(window.__tabStats){window.__tabStats={contactsN:0,contactsMs:0,routeN:0,routeMs:0,settleN:0,settleMs:0,labelsN:0,labelsMs:0};}
   },true);
  });
  await p.goto(server.origin+'/index.html');
  await p.evaluate(({roles,posts})=>{
   const people=Array.from({length:roles},(_,i)=>({id:'probe-'+i,name:'角色'+i,createdAt:1,persona:'模拟人设。'.repeat(200)}));
   localStorage.setItem('ai_custom_characters',JSON.stringify(people));
   localStorage.setItem('phone_groups','[]');
   localStorage.setItem('myProfile',JSON.stringify({name:'测试用户',nickname:'测试用户',wechatId:'test-tab'}));
   localStorage.setItem('moments',JSON.stringify(Array.from({length:posts},(_,i)=>({id:'moment-'+i,authorId:'probe-'+i%roles,content:'合成动态'+i,createdAt:1700000000000+i,likes:0,comments:[{id:'c-'+i,authorName:'合成评论',content:'评论内容'}]}))));
  },{roles,posts});
  await p.locator('[data-drag="app_chat"]').tap();
  await p.waitForURL('**/chat/v21/home.html*');
  await p.waitForFunction(()=>document.querySelector('#p-home .tabs button')&&document.querySelector('#conversationList [data-conversation="probe-0"]'));
  async function instrument(){
   await p.evaluate(()=>{
    if(window.__tabStats)return;
    window.__tabStats={contactsN:0,contactsMs:0,routeN:0,routeMs:0,settleN:0,settleMs:0,labelsN:0,labelsMs:0};
    const wrap=(obj,name,key)=>{
     if(typeof obj?.[name]!=='function')return;
     const original=obj[name];
     obj[name]=function(...args){const start=performance.now();try{return original.apply(this,args)}finally{window.__tabStats[key+'N']++;window.__tabStats[key+'Ms']+=performance.now()-start}};
    };
    wrap(window.MaoV21Chat,'listContacts','contacts');
    wrap(window,'renderRoute','route');wrap(window,'settleRoutes','settle');
    wrap(window,'enableLabelTranslations','labels');
   });
  }
  async function tap(id){
   const current=await p.locator('.page.active').first().getAttribute('id');
   const nav=p.locator('#'+current+' .rootnav .tabs button').filter({hasText:new RegExp('^'+labels[id]+'$')});
   // The R34 CHATS page may expose rootnav outside #p-home on some widths.
   let button=nav;
   if(await button.count()!==1)button=p.locator('.rootnav .tabs button').filter({hasText:new RegExp('^'+labels[id]+'$')}).filter({visible:true}).first();
   await button.tap();
   await p.waitForFunction(({id,roles,posts})=>{
    const page=document.querySelector('#p-'+id+'.active');
    if(!page||page.inert||document.body.inert)return false;
    if(id==='contacts'&&page.querySelectorAll('[data-v21-contact]').length!==roles)return false;
    if(id==='moments'&&page.querySelectorAll('#postList .timeline-item').length!==posts)return false;
    if(id==='me'){const stats=page.querySelectorAll('.me-stats .stat strong');if(page.querySelector('.me-portrait .name')?.textContent!=='测试用户'||Number(stats[0]?.textContent)!==roles||Number(stats[1]?.textContent)!==posts)return false;}
    if(id==='home'&&!page.querySelector('#conversationList [data-conversation="probe-0"]'))return false;
    const target=page.querySelector('.rootnav .tabs button.active')||page.querySelector('.rootnav .tabs button');
    if(!target)return false;
    const pos=target.getBoundingClientRect(),x=pos.x+pos.width/2,y=pos.y+pos.height/2;
    return pos.width>0&&pos.height>0&&target.contains(document.elementFromPoint(x,y));
   },{id,roles,posts});
   const data=await p.evaluate(async()=>{
    const click=JSON.parse(sessionStorage.tabClick);
    const ready=Date.now()-click.at;
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return {ready,painted:Date.now()-click.at,documentChanged:click.origin!==performance.timeOrigin,
      contactsN:window.__tabStats?.contactsN??null,contactsMs:window.__tabStats?.contactsMs??null,
      routeMs:window.__tabStats?.routeMs??null,settleMs:window.__tabStats?.settleMs??null,labelsN:window.__tabStats?.labelsN??null,labelsMs:window.__tabStats?.labelsMs??null,
      nav:performance.getEntriesByType('navigation')[0]?.transferSize};
   });
   await p.waitForFunction(()=>document.querySelectorAll('.page.active').length===1&&!document.querySelector('.page.route-exit,.page.route-enter'));
   const settled=await p.evaluate(()=>Date.now()-JSON.parse(sessionStorage.tabClick).at);
   await p.evaluate(id=>{
    for(const page of document.querySelectorAll('.page')) {
      const active=page.id==='p-'+id;
      if(page.classList.contains('active')!==active||page.inert!==!active||page.getAttribute('aria-hidden')!==String(!active)){
        // R34 home is a singleton and may omit ARIA/inert in its original HTML.
        if(id==='home'&&active&&page.classList.contains('active'))continue;
        throw Error('page visibility/inert invariant: '+page.id+' expected '+active);
      }
    }
   },id);
   const row={root,engine:engine.name(),roles,posts,round,from:current,to:id,...data,settled};
   results.push(row);console.log('TAB_PROBE '+JSON.stringify(row));
  }
  await tap('contacts'); // full navigation
  // Ensure contact labels remain actionable after the real renderer replaces rows.
  const roleLabel=p.locator('#p-contacts [data-v21-contact="probe-0"] .role-label');
  const labelBefore=await roleLabel.innerText();
  const translated=await roleLabel.evaluate(el=>el.classList.contains('translate-label'));
  assert.equal(translated,true);
  await roleLabel.tap();assert.notEqual(await roleLabel.innerText(),labelBefore);
  await instrument();
  await tap('moments');await tap('me');await tap('contacts');await tap('moments');
  // Verify the real route reads fresh account data and preserves an in-progress comment draft.
  const first=p.locator('#postList .timeline-item').first();
  const firstId=await p.evaluate(()=>window.__MAO_V21_R21_STATE__.posts[0].formalId);
  assert.equal(firstId,'moment-0');
  assert.match(await first.locator('.author').innerText(),/角色0/);
  await first.locator('[data-fold]').tap();
  const comment=first.locator('input[aria-label="评论"]');
  await comment.fill('未发送草稿');
  await tap('me');
  await p.evaluate(()=>{
   const people=JSON.parse(localStorage.getItem('ai_custom_characters'));people[0].name='改名之后的角色';
   localStorage.setItem('ai_custom_characters',JSON.stringify(people));
  });
  await tap('contacts');
  assert.equal(await p.locator('[data-v21-contact="probe-0"] .name').innerText(),'改名之后的角色');
  await tap('moments');
  assert.match(await p.locator('#postList .timeline-item').first().locator('.author').innerText(),/改名之后的角色/);
  assert.equal(await p.locator('#postList .timeline-item').first().locator('input[aria-label="评论"]').inputValue(),'未发送草稿');
  await tap('home'); // full navigation to exact same original R34 layout
  assert.deepEqual(errors,[]);
 }catch(e){console.error('TAB_PROBE_FAIL '+JSON.stringify({root,engine:engine.name(),roles,posts,round,path:new URL(p.url()).pathname,reason:e.message.slice(0,300),errors}));throw e}
 finally{await p.close();await server.close();}
}
try{
 for(const [roles,posts] of sizes)for(let round=0;round<roundCount;round++)for(const root of (round%2?[...dirs].reverse():dirs))await run(root,roles,posts,round);
 console.log('TAB_PROBE_COMPLETE '+JSON.stringify({engine:engine.name(),samples:results.length,rootCount:dirs.length}));
}finally{await browser.close();}
