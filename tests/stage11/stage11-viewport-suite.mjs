// Ported Stage 11 browser regression suite. Run with STAGE11_BASE and optional STAGE11_OUT / STAGE11_BROWSER.
import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE=process.env.STAGE11_BASE||'http://127.0.0.1:4188',EXE=process.env.STAGE11_BROWSER||undefined;
const results=[];function check(name,ok,detail){results.push({name,ok:!!ok,detail});console.log((ok?'PASS ':'FAIL ')+name+(ok?'':' :: '+JSON.stringify(detail).slice(0,700)));}
const browser=await chromium.launch({headless:true,...(EXE?{executablePath:EXE}:{})});
const SHOTDIR=((process.env.STAGE11_OUT||'.')+'/viewport-shots');fs.mkdirSync(SHOTDIR,{recursive:true});
const routes=[
 ['home','/index.html'],
 ['chat-list','/chat/chat/chat.html'],
 ['chat-detail','/chat/chat/chat-detail.html?id=r1'],
 ['chat-settings','/chat/chat/chat-settings.html?roleId=r1'],
 ['contacts','/chat/contacts/contacts.html'],
 ['moments','/chat/moments/moments.html'],
 ['settings','/settings/settings.html'],
 ['diary','/diary/diary.html'],
 ['date','/chat/date/date.html'],
];
function seedScript(){
 if(sessionStorage.getItem('__vpseed'))return;sessionStorage.setItem('__vpseed','1');
 const chars=[];for(let i=1;i<=20;i++)chars.push({id:'r'+i,name:i===1?'林晚':('角色'+i),persona:'测试人设'+i,worldBookIds:i===1?['wb1']:[],replyBubbleMode:'single'});
 localStorage.setItem('ai_custom_characters',JSON.stringify(chars));
 localStorage.setItem('myProfile',JSON.stringify({nickname:'阿毛'}));
 localStorage.setItem('phone_worldbooks',JSON.stringify([{id:'wb1',title:'旧城雨夜',content:'雨夜设定'}]));
 for(let i=1;i<=20;i++){
  const h=[];for(let j=0;j<26;j++)h.push({mid:'m'+i+'_'+j,role:j%2===0?'user':'assistant',text:(j===0?'今天天气不错，聊两句。':'这是第 '+j+' 条较长的消息内容，用于验证聊天列表和消息区域滚动。'),time:Date.now()-j*1000});
  localStorage.setItem('chat_history_r'+i,JSON.stringify(h));
 }
 localStorage.setItem('phone_groups',JSON.stringify([{id:'g1',name:'测试群',ownerId:'__user',members:[{id:'r1',name:'林晚'}],settings:{}}]));
}
const viewports=[[360,800,'phone'],[375,812,'phone'],[390,844,'phone'],[430,932,'phone'],[600,960,'tablet'],[960,600,'tablet-land'],[768,1024,'tablet'],[1024,768,'tablet-land'],[834,1112,'tablet'],[1112,834,'tablet-land']];
for(const [w,h,kind] of viewports){
 const ctx=await browser.newContext({viewport:{width:w,height:h},hasTouch:true,isMobile:true,deviceScaleFactor:1});
 await ctx.addInitScript(seedScript);
 const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));
 for(const [name,route] of routes){
  const tag=`${w}x${h} ${name}`;
  try{
   const resp=await page.goto(BASE+route,{waitUntil:'domcontentloaded',timeout:20000});await page.waitForTimeout(650);
   if(name==='chat-settings'){await page.evaluate(()=>{const sm=document.querySelector('#archiveSettingsIndex > summary');if(sm)sm.click();});await page.waitForTimeout(350);}
   const ev=await page.evaluate((name)=>{
    const r=el=>{if(!el)return null;const b=el.getBoundingClientRect();const cs=getComputedStyle(el);if(cs.display==='none'||cs.visibility==='hidden')return {hidden:true};return {l:+b.left.toFixed(1),t:+b.top.toFixed(1),r:+b.right.toFixed(1),b:+b.bottom.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)};};
    const one=s=>r(document.querySelector(s));
    const all=s=>[...document.querySelectorAll(s)].map(r).filter(x=>x&&!x.hidden);
    const vw=innerWidth,vh=innerHeight;
    const res={vw,vh,sw:document.documentElement.scrollWidth,bw:document.body.scrollWidth,bg:getComputedStyle(document.body).backgroundColor};
    if(name==='home'){
     res.shell=one('.phone');res.screen=one('.phone-screen');res.main=one('.home-page');
     res.grid=one('#gridPage0');
     const grid=document.querySelector('#gridPage0');
     res.cols=grid?getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length:0;
     res.widgets=all('#gridPage0 > .ds-widget');
     res.dock=one('.dock-wrapper');res.dockItems=all('.dock-wrapper .dock-item');
    }else if(name==='chat-list'){res.shell=one('.phone-mockup');res.main=one('.main-stage');
     const m=document.querySelector('.main-stage');res.canScroll=m?m.scrollHeight>m.clientHeight+4:false;
     if(m){const before=m.scrollTop;m.scrollTop=120;res.scrolled=m.scrollTop>before||m.scrollHeight<=m.clientHeight+4;}
    }else if(name==='chat-detail'){res.shell=one('.phone-mockup');res.main=one('#chat-messages');res.form=one('#chat-form');res.input=one('#chat-input');
     const m=document.querySelector('#chat-messages');res.canScroll=m?m.scrollHeight>m.clientHeight+4:false;
     if(m){m.scrollTop=80;res.scrolled=m.scrollTop>0||m.scrollHeight<=m.clientHeight+4;}
    }else if(name==='chat-settings'){res.shell=one('.phone-mockup');res.main=one('.cs-stage');
     const candidates=[document.querySelector('.cs-stage'),...document.querySelectorAll('.cs-stage *')].filter(e=>{const cs=getComputedStyle(e);return e.scrollHeight>e.clientHeight+4&&/(auto|scroll)/.test(cs.overflowY);});
     candidates.sort((a,b)=>(b.scrollHeight-b.clientHeight)-(a.scrollHeight-a.clientHeight));
     const m=candidates[0]||document.querySelector('.cs-stage');res.canScroll=!!candidates.length;
     const stage=document.querySelector('.cs-stage');res.fits=!!stage&&stage.scrollHeight<=stage.clientHeight+4;
     const folders=[...document.querySelectorAll('#archiveSettingsIndex details')];const last=folders[folders.length-1];
     res.foldersVisible=folders.length>=7&&folders.every(f=>f.getBoundingClientRect().height>20)&&!!last&&last.getBoundingClientRect().bottom<=Math.max(stage.scrollHeight,stage.clientHeight)+2;
     if(m){m.scrollTop=120;res.scrolled=m.scrollTop>0||!candidates.length;res.scrollEl={id:m.id,cls:String(m.className).slice(0,40),sh:m.scrollHeight,ch:m.clientHeight,top:m.scrollTop};}
    }else if(name==='contacts'){res.shell=one('.phone-mockup');res.main=one('#contactStage');}
    else if(name==='moments'){res.shell=one('.phone-mockup');res.main=one('.space-stage');}
    else if(name==='settings'){res.shell=one('#phone');res.main=one('#launchpad');res.list=one('#lpList');
     const l=document.querySelector('#lpList');res.canScroll=l?l.scrollHeight>l.clientHeight+4:false;
     if(l){l.scrollTop=80;res.scrolled=l.scrollTop>0||l.scrollHeight<=l.clientHeight+4;}
    }else if(name==='diary'){res.shell=one('.phone-mockup');res.main=one('#appScroll');}
    else if(name==='date'){res.shell=one('.page');res.main=one('#story');res.canvas=one('#snowCanvas');res.form=one('#dateForm');res.input=one('#dateInput');}
    return res;
   },name);
   const shell=ev.shell,main=ev.main;
   check(`${tag} 页面加载成功`,resp&&resp.status()===200,resp&&resp.status());
   check(`${tag} 无横向滚动`,ev.sw<=ev.vw+1&&ev.bw<=ev.vw+1,{sw:ev.sw,bw:ev.bw,vw:ev.vw});
   check(`${tag} 主壳铺满可用宽度`,shell&&!shell.hidden&&Math.abs(shell.w-ev.vw)<=2&&shell.l>=-1&&shell.r<=ev.vw+1,{shell,vw:ev.vw});
   check(`${tag} 主壳铺满可用高度`,shell&&!shell.hidden&&Math.abs(shell.h-ev.vh)<=2,{shell,vh:ev.vh});
   check(`${tag} 主内容区全宽`,main&&!main.hidden&&main.w>=ev.vw-2&&main.h>ev.vh*0.45,{main,vw:ev.vw,vh:ev.vh});
   if(name==='home'){
    check(`${tag} 首页默认网格在屏幕内且非手机窄壳`,ev.grid&&!ev.grid.hidden&&ev.grid.l>=0&&ev.grid.r<=ev.vw+1&&(kind==='phone'?ev.cols>=2:ev.cols>=6),{grid:ev.grid,cols:ev.cols});
    let overlap=null;for(let i=0;i<ev.widgets.length;i++)for(let j=i+1;j<ev.widgets.length;j++){const a=ev.widgets[i],b=ev.widgets[j];const ox=Math.min(a.r,b.r)-Math.max(a.l,b.l),oy=Math.min(a.b,b.b)-Math.max(a.t,b.t);if(ox>1&&oy>1){overlap={i,j,ox:+ox.toFixed(1),oy:+oy.toFixed(1),a,b};}}
    check(`${tag} 首页默认组件无重叠`,ev.widgets.length>=2&&!overlap,{count:ev.widgets.length,overlap});
    const dockOk=ev.dock&&!ev.dock.hidden&&ev.dock.l>=-1&&ev.dock.r<=ev.vw+1&&ev.dock.b<=ev.vh+1&&ev.dockItems.length>0&&ev.dockItems.every(x=>x.hidden||(x.l>=-1&&x.r<=ev.vw+1&&x.t>=ev.dock.t-2&&x.b<=ev.dock.b+2));
    check(`${tag} 底部快捷栏在视口内且按钮对齐`,dockOk,{dock:ev.dock,items:ev.dockItems.length});
   }
   if(name==='chat-list'){check(`${tag} 长列表可正常滚动`,ev.scrolled,{canScroll:ev.canScroll});}
   if(name==='chat-detail'){check(`${tag} 输入区在视口内可用`,ev.form&&!ev.form.hidden&&ev.form.b<=ev.vh+1&&ev.form.l>=0&&ev.form.r<=ev.vw+1,{form:ev.form,vh:ev.vh});check(`${tag} 消息长列表可滚动`,ev.scrolled,{canScroll:ev.canScroll});}
   if(name==='chat-settings'){check(`${tag} 聊天设置目录完整可访问`,ev.foldersVisible&&(ev.fits||(ev.canScroll&&ev.scrolled)),{main,scrollEl:ev.scrollEl,fits:ev.fits,foldersVisible:ev.foldersVisible});}
   if(name==='settings'){check(`${tag} 设置分类列表在视口内且可滚动`,ev.list&&!ev.list.hidden&&ev.list.l>=0&&ev.list.r<=ev.vw+1&&ev.scrolled,{list:ev.list,canScroll:ev.canScroll});}
   if(name==='date'){
    check(`${tag} 赴约不是白屏且故事区可见`,ev.main&&!ev.main.hidden&&ev.main.t<ev.vh-100&&ev.main.b>ev.vh*0.35&&ev.main.w>=ev.vw-2,{main:ev.main});
    check(`${tag} 赴约落雪画布铺满视口且不变形`,ev.canvas&&!ev.canvas.hidden&&ev.canvas.w>=ev.vw-2&&ev.canvas.h>=ev.vh-2&&Math.abs(ev.canvas.w/ev.canvas.h-ev.vw/ev.vh)<0.05,{canvas:ev.canvas,vw:ev.vw,vh:ev.vh});
    check(`${tag} 赴约输入区在视口内可见`,ev.form&&!ev.form.hidden&&ev.form.b<=ev.vh+1&&ev.form.l>=0&&ev.form.r<=ev.vw+1&&ev.input&&!ev.input.hidden,{form:ev.form,input:ev.input});
   }
   // screenshots: representative
   if((w===360||w===390||w===430||w===600||w===768||w===834||w===1024||w===960||w===1112)&&['home','chat-detail','settings','date'].includes(name)){
    await page.evaluate(()=>{for(const sel of ['.main-stage','#chat-messages','.cs-stage','#lpList','#appScroll','#story']){const el=document.querySelector(sel);if(el)el.scrollTop=0;}const idx=document.querySelector('#archiveSettingsIndex');if(idx&&idx.open)idx.open=false;});await page.waitForTimeout(150);
    const fn=`${w}x${h}-${name}.png`;if(!fs.existsSync(SHOTDIR+'/'+fn))await page.screenshot({path:SHOTDIR+'/'+fn});
   }
  }catch(e){check(`${tag} 检查执行`,false,String(e));}
 }
 // interactions per viewport: home -> chat list -> back; modal on chat detail; pageerror overall
 try{
  await page.goto(BASE+'/index.html',{waitUntil:'domcontentloaded'});await page.waitForTimeout(500);
  const tile=page.locator('.app-tile[data-href="chat/chat/chat.html"]').first();
  await tile.click();await page.waitForTimeout(700);
  check(`${w}x${h} 首页进入聊天列表导航正常`,page.url().includes('/chat/chat/chat.html'),page.url());
  await page.goBack();await page.waitForTimeout(600);
  check(`${w}x${h} 返回首页恢复`,page.url().includes('/index.html')||page.url()===BASE+'/',page.url());
  await page.reload({waitUntil:'domcontentloaded'});await page.waitForTimeout(600);
  check(`${w}x${h} 首页刷新正常`,await page.locator('.phone').count()>0,null);
  await page.goto(BASE+'/chat/chat/chat-detail.html?id=r1',{waitUntil:'domcontentloaded'});await page.waitForTimeout(700);
  await page.locator('#plus-action-btn').click();await page.waitForTimeout(450);
  const sheet=await page.evaluate(()=>{const e=document.getElementById('plusPanelSheet');if(!e)return null;const b=e.getBoundingClientRect();return {l:b.left,r:b.right,t:b.top,b:b.bottom,w:b.width,h:b.height,vw:innerWidth,vh:innerHeight};});
  const centered=sheet&&sheet.l>=-1&&sheet.r<=sheet.vw+1&&sheet.t>=-1&&sheet.b<=sheet.vh+1&&Math.abs((sheet.l+sheet.r)/2-sheet.vw/2)<=3;
  check(`${w}x${h} 聊天下拉弹层居中且不越界`,centered,sheet);
 }catch(e){check(`${w}x${h} 交互切换检查执行`,false,String(e));}
 check(`${w}x${h} 全流程无 pageerror`,errs.filter(e=>!/favicon/.test(e)).length===0,errs.slice(0,3));
 await ctx.close();
}
const fail=results.filter(r=>!r.ok);console.log(`\nSUMMARY total=${results.length} pass=${results.length-fail.length} fail=${fail.length}`);
fs.writeFileSync(((process.env.STAGE11_OUT||'.')+'/stage11-viewport-results.json'),JSON.stringify(results,null,2));
await browser.close();process.exit(fail.length?1:0);
