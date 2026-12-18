import {chromium} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import assert from 'node:assert/strict';
const server=await startPwaBuiltServer(),browser=await chromium.launch(process.env.EDGE_TEST ? {channel:'msedge'} : {});
try {
 const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 const errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.log('runtime',e.message.slice(0,110))});
 p.setDefaultTimeout(3800);
 await p.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
 const home=server.origin+'/index.html';
 const apps=[
 ['diary',2,'diary/diary-v19-hidden-functions-v4.html','#diary-layer','#p-diary .nav button:first-child'],
 ['memory',0,'memory-space/memory-original-plus-v5.html','.mao-index-trigger','#phoneTheme>.top-nav .nav-text:first-child'],
 ['tutorial',1,'tutorial/tutorial-v19-guide-v4.html','#menuList .menu-item','#headerTag'],
 ['settings',1,'settings/settings.html','.lp-item','.lp-title'],
 ['couple',1,'couple/couple.html','.poster-stage','.nav button:first-child'],
 ['chat',0,'chat/v21/home.html','#p-home','[aria-label="返回桌面"]'],
 ['novelstudio',2,'novel/workshop.html','.global-nav','#novelDesktopReturn'],
 ['inspect',0,'inspect-phone/select.html','#roles','#backHome'],
 ['live_room',1,'companion/live.html','.live-room','#backBtn']];
 await p.goto(home);
 await p.evaluate(()=>{
  localStorage.ai_custom_characters=JSON.stringify([{id:'a',name:'A'}]);
  localStorage.chat_history_a=JSON.stringify([{text:'history'}]);
  localStorage.maomao_diary_entries_v1=JSON.stringify([{id:'real',author:'me',content:'existing',date:'2026-12-18',favorite:true}]);
 });
 for(const [id,index,url,ready,back] of apps){
   if(process.env.ONLY && !process.env.ONLY.includes(id))continue;
   await p.goto(home);
   const tile=p.locator('[data-drag="app_'+id+'"]').first();
   assert.equal(await tile.getAttribute('data-href'),url);
   if(index)await p.locator('.page-dots .dot').nth(index).click();
   await p.waitForTimeout(400);
   await tile.tap();await p.waitForURL('**/'+url+'*');
   await p.waitForSelector(ready,{state:'attached'});
   console.log('OPEN',id);
   if(back)await p.locator(back).first().tap();else await p.goBack();
   console.log('landing',p.url().split('/').at(-1).split('?')[0]);
   await p.waitForURL(u=>u.pathname==='/index.html'||u.pathname==='/'); console.log('RETURN',id);
 }
 await p.evaluate(()=>localStorage.removeItem('ai_custom_characters'));
 await p.goto(server.origin+'/inspect-phone/select.html');
 await p.waitForSelector('#backHome');
 await p.tap('#backHome');
 await p.waitForURL(u=>u.pathname==='/index.html'||u.pathname==='/');
 console.log('RETURN inspect-empty');
 if(!process.env.ONLY||process.env.ONLY.includes('sizes')){
 for(const [, ,url,ready] of [...apps.slice(0,6),['',0,'inspect-phone/select.html','#roles'],['',0,'companion/live.html','.live-room'],['',0,'novel/workshop.html','.global-nav']]){
   await p.goto(server.origin+'/'+url);await p.waitForSelector(ready,{state:'attached'});
   const issues=[];
   for(const width of [360,375,390,393,412,430,600,768]){
     await p.setViewportSize({width,height:width>=600?1024:812});await p.waitForTimeout(120);
     const geo=await p.evaluate(()=>[document.documentElement.scrollWidth,document.body.scrollWidth,innerWidth]);
     if(geo[0]>geo[2]+1||geo[1]>geo[2]+1||geo[2]>width+1)issues.push([width,...geo]);
   }
   console.log('widths',url,JSON.stringify(issues));assert.deepEqual(issues,[]);
 }
 await p.goto(server.origin+'/'+apps[0][2]+'?archiveEntry=real');
 await p.waitForSelector('#p-diaryRead.active');assert.match(await p.innerText('#diaryReadBody'),/existing/);
 await p.goto(server.origin+'/'+apps[0][2]+'#favorites');
 await p.waitForSelector('#p-diaryTimeline.active');assert.match(await p.innerText('#diaryHistory'),/existing/);
 console.log('PASS favorites and deep links');
 }
 assert.deepEqual(errors,[]);
} finally {await browser.close();await server.close()}
