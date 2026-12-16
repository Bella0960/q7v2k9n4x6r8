// Portable Stage 11 six-size mobile/tablet layout audit. Env: STAGE11_BASE, STAGE11_OUT. Args: outDir, viewports JSON.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const BASE=process.env.STAGE11_BASE||'http://127.0.0.1:4188';
const OUT=process.argv[2]||((process.env.STAGE11_OUT||'.')+'/stage11-mobile-audit');
const VPS=JSON.parse(process.argv[3]||'[[360,800],[375,812],[390,844],[393,852],[412,915],[430,932]]');
fs.mkdirSync(OUT,{recursive:true});
const ROLES=[{id:'r1',name:'林晚',persona:'自由插画师，温柔但嘴硬，养了一只白猫叫团子。',tone:'自然简短',replyBubbleMode:'single',worldBookIds:['wb1'],createdAt:1},{id:'r2',name:'陈屿',persona:'船舶维修师，说话直接。',tone:'直爽',replyBubbleMode:'single',createdAt:2}];
const SEED={
 ai_custom_characters:JSON.stringify(ROLES),
 myProfile:JSON.stringify({name:'阿毛',nickname:'阿毛',signature:'今天也在慢慢生活。'}),
 phone_worldbooks:JSON.stringify([{id:'wb1',title:'白猫团子',content:'林晚养了一只白猫叫团子。'}]),
 phone_groups:JSON.stringify([{id:'g1',name:'测试群',ownerId:'__user',members:[{id:'r1',name:'林晚'},{id:'r2',name:'陈屿'}],settings:{autoTalkEnabled:false}}]),
 chat_history_r1:JSON.stringify(Array.from({length:20},(_,i)=>({role:i%2?'assistant':'user',text:'这是第 '+(i+1)+' 条较长的消息内容，用于验证聊天列表和消息区域滚动。',time:Date.now()-(20-i)*60000}))),
 chat_history_g1:JSON.stringify([{role:'user',text:'群里晚上好',time:1},{role:'assistant',name:'林晚',text:'晚上好呀。',time:2}]),
 chat_memories_r1:JSON.stringify([{id:'m1',content:'林晚住在海边的小城，白猫叫团子。',category:'日常',importance:3,status:'confirmed',createdAt:Date.now()-86400000},{id:'m2',content:'她喜欢在午后画速写。',category:'兴趣',importance:2,status:'pending',createdAt:Date.now()-172800000}]),
 maomao_diary_entries_v1:JSON.stringify([{id:'d1',date:'2026-12-15',title:'冬日午后',content:'今天阳光很好，在窗边写了一小段。',mood:'平静',author:'user',createdAt:Date.now()-3600000},{id:'d2',date:'2026-12-14',title:'团子的下午',content:'团子在暖气边睡了一下午。',mood:'温柔',author:'r1',createdAt:Date.now()-86400000}]),
 chat_group_alias_g1:'测试群',chat_group_notice_g1:'每周三聚餐。',
 chat_worldbooks_r1:JSON.stringify(['wb1']),chat_worldbooks_g1:JSON.stringify(['wb1']),
 api_settings:JSON.stringify({apiKey:'sk-test-key',baseUrl:'https://mock-maomao.test/v1',model:'mock-model'})
};
const ROUTES=[
 ['home','/index.html'],
 ['chat-list','/chat/chat/chat.html'],
 ['chat-detail','/chat/chat/chat-detail.html?id=r1'],
 ['contacts','/chat/contacts/contacts.html'],
 ['moments','/chat/moments/moments.html'],
 ['profile','/profile/profile.html'],
 ['chat-settings','/chat/chat/chat-settings.html?roleId=r1'],
 ['settings','/settings/settings.html'],
 ['diary','/diary/diary.html'],
 ['date','/chat/date/date.html?roleId=r1'],
 ['memory','/worldbook/memory/memory.html?roleId=r1']
];
const results=[];
const browser=await chromium.launch({headless:true});
for(const [w,h] of VPS){
 const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:true,hasTouch:true,deviceScaleFactor:2});
 await ctx.addInitScript((seed)=>{try{if(!localStorage.getItem('__stage11_mobile_seed')){localStorage.setItem('__stage11_mobile_seed','1');for(const [k,v] of Object.entries(seed))localStorage.setItem(k,v);}}catch(e){}},SEED);
 for(const [name,route] of ROUTES){
  const page=await ctx.newPage(); const errs=[]; const bad=[];
  page.on('pageerror',e=>errs.push('pageerror:'+e.message));
  page.on('response',r=>{if(r.status()>=400)bad.push(r.status()+' '+new URL(r.url()).pathname);});
  page.on('console',m=>{if(m.type()==='error')errs.push('console:'+m.text().slice(0,160));});
  let status=0;
  try{
   const resp=await page.goto(BASE+route,{waitUntil:'domcontentloaded',timeout:25000});status=resp?resp.status():0;
   await page.waitForTimeout(800);
   if(name==='chat-settings'){await page.evaluate(()=>{const sm=document.querySelector('#archiveSettingsIndex > summary');if(sm)sm.click();});await page.waitForTimeout(350);}
   const geo=await page.evaluate((name)=>{
    const q=s=>document.querySelector(s);
    let mainSel='';
    if(name==='home')mainSel='.home-page';
    else if(name==='chat-list')mainSel='.main-stage';
    else if(name==='chat-detail')mainSel='#chat-messages';
    else if(name==='contacts')mainSel='#contactStage';
    else if(name==='moments')mainSel='.space-stage';
    else if(name==='profile')mainSel='.mine-stage, .profile-stage, .me-stage, main';
    else if(name==='chat-settings')mainSel='.cs-stage';
    else if(name==='settings')mainSel='#phone';
    else if(name==='diary')mainSel='#appScroll';
    else if(name==='date')mainSel='.page';
    else if(name==='memory')mainSel='.phone, .shell, main, body';
    const el=q(mainSel)||q('.phone-mockup')||q('#phone')||q('main');
    const r=el?el.getBoundingClientRect():null;
    const shell=q('.phone-mockup')||q('#phone')||q('.page')||q('.app-shell');
    const sr=shell?shell.getBoundingClientRect():null;
    return {vw:innerWidth,vh:innerHeight,docSW:document.documentElement.scrollWidth,bodySW:document.body.scrollWidth,main:r?{l:Math.round(r.left),t:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height),b:Math.round(r.bottom)}:null,shell:sr?{l:Math.round(sr.left),t:Math.round(sr.top),w:Math.round(sr.width),h:Math.round(sr.height),b:Math.round(sr.bottom)}:null,bodyClass:document.body.className.slice(0,120),title:document.title,visibleFixed:[...document.querySelectorAll('body *')].filter(e=>{const cs=getComputedStyle(e);const b=e.getBoundingClientRect();return cs.position==='fixed'&&cs.display!=='none'&&cs.visibility!=='hidden'&&b.width>0&&b.height>0&&b.bottom>innerHeight+2;}).slice(0,4).map(e=>({tag:e.tagName,id:e.id,cls:String(e.className).slice(0,50),b:Math.round(e.getBoundingClientRect().bottom)}))};
   },name);
   if(name==='chat-settings'){await page.evaluate(()=>{const i=document.querySelector('#archiveSettingsIndex');if(i&&i.open)i.open=false;for(const sel of ['.cs-stage','#chat-messages','.main-stage','#lpList','#appScroll','#story']){const el=document.querySelector(sel);if(el)el.scrollTop=0;}});await page.waitForTimeout(120);}
   await page.screenshot({path:path.join(OUT,`${w}x${h}-${name}.png`),fullPage:false});
   results.push({vw:w,vh:h,name,status,...geo,errs:errs.slice(0,6),badResponses:bad.slice(0,6),pageErrors:errs.filter(e=>e.startsWith('pageerror:')).slice(0,6)});
  }catch(e){results.push({vw:w,vh:h,name,status,error:String(e).slice(0,300),errs:errs.slice(0,6),badResponses:bad.slice(0,6),pageErrors:errs.filter(e=>e.startsWith('pageerror:')).slice(0,6)});await page.screenshot({path:path.join(OUT,`${w}x${h}-${name}-ERR.png`),fullPage:false}).catch(()=>{});}
  await page.close();
 }
 await ctx.close();
}
fs.writeFileSync(path.join(OUT,'results.json'),JSON.stringify(results,null,1));
for(const r of results){const unexpectedBad=(r.badResponses||[]).filter(x=>!/^\d+ \/api\//.test(x)); const issue=r.error||r.status!==200||r.docSW>r.vw+1||r.pageErrors?.length||unexpectedBad.length||(r.main&&(r.main.l< -1||r.main.l+r.main.w>r.vw+1));console.log((issue?'ISSUE ':'OK    ')+`${r.vw}x${r.vh} ${r.name} status=${r.status} sw=${r.docSW}/${r.vw} main=${JSON.stringify(r.main)} shell=${JSON.stringify(r.shell)} pageerrors=${r.pageErrors?.length||0} api404=${(r.badResponses||[]).filter(x=>/^\d+ \/api\//.test(x)).length}`+(r.error?' ERR='+r.error:''));}
await browser.close();