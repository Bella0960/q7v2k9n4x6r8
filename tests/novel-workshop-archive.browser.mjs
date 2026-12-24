import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']})),server=await startPwaBuiltServer();
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'});
 const requests=[];
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname.endsWith('/chat/completions')){requests.push(r.request().postDataJSON());return r.fulfill({json:{choices:[{message:{content:'本章生成测试'} }]}});}return r.continue();});
 await ctx.addInitScript(()=>{if(localStorage.maomao_novel_author_v1)return;localStorage.api_settings=JSON.stringify({apiKey:'fixture-only',baseUrl:location.origin+'/v1',model:'fixture'});localStorage.maomao_novel_author_v1=JSON.stringify({activeId:'w1',works:[{id:'w1',title:'作品一',status:'连载中',people:[{id:'existing',name:'旧人物',traits:'旧性格',custom:'留存'}],chapters:[{id:'c1',title:'第1章',body:'已有正文',versions:[{body:'旧稿'}]}]},{id:'w2',title:'作品二',setting:'另一作品私有设定',chapters:[{id:'b1',title:'另外',body:'另一作品正文'}]}]});});
 const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(server.origin+'/novel/workshop.html');await p.waitForFunction(()=>window.MaoWorkshop,null,{polling:100});
 const tap=async selector=>{const el=p.locator(selector).first();await el.tap();};
 const manage=()=>tap('[data-book-id=w1] .book-title');
 const save=async()=>{await tap('.novel-modal-shade.open [data-modal-ok]');await p.waitForTimeout(160)};
 const get=()=>p.evaluate(()=>JSON.parse(localStorage.maomao_novel_author_v1));
 await manage();await tap('[data-book-setting]');
 for(const width of [360,375,390,393,412,430,600,768]){
  const height=width>=600?960:844;await p.setViewportSize({width,height});await p.waitForTimeout(100);
  const dims=await p.locator('.novel-modal-shade.open .novel-modal').evaluate(e=>{const r=e.getBoundingClientRect(),b=e.querySelector('.novel-modal-body');return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,vw:innerWidth,vh:innerHeight,bodyWidth:b.clientWidth,bodyScroll:b.scrollWidth,bodyH:b.clientHeight,bodyScrollH:b.scrollHeight,docW:document.documentElement.scrollWidth}});
  assert.ok(dims.left>=0&&dims.right<=dims.vw+1&&dims.top>=0&&dims.bottom<=dims.vh+1&&dims.bodyScroll<=dims.bodyWidth+1&&dims.docW<=dims.vw+1,JSON.stringify(dims));assert.ok(dims.bodyH>0);
 }
 await p.setViewportSize({width:390,height:844});await p.waitForTimeout(150);await p.fill('#workField-setting','新世界设定');await p.fill('#workField-outline','新故事大纲');await save();assert.equal((await get()).works[0].setting,'新世界设定');
 await manage();await tap('[data-book-archive-story]');await tap('[data-story-edit="0"]');await p.fill('#workField-traits','新性格');await save();assert.equal((await get()).works[0].people[0].custom,'留存');assert.equal((await get()).works[0].people[0].traits,'新性格');
 await tap('[data-story-tab="timeline"]');await tap('[data-story-add]');await p.fill('#workField-title','真实时间线');await p.fill('#workField-detail','实事');await save();
 await tap('[data-story-tab="foreshadow"]');await tap('[data-story-add]');await p.fill('#workField-title','待回收伏笔');await p.fill('#workField-payoff','回收计划');await save();await save();
 await manage();await tap('[data-book-plan]');await tap('[data-plan-chapter="0"]');await p.fill('#workField-goal','本章实际计划');await p.fill('#workField-avoid','避免越界');await save();await save();
 let data=await get();assert.equal(data.works[0].chapterPlans[0].chapterId,'c1');assert.equal(data.works[0].chapterPlans[0].goal,'本章实际计划');assert.equal(data.works[0].timeline[0].title,'真实时间线');assert.equal(data.works[0].foreshadow[0].title,'待回收伏笔');assert.equal(data.works[1].setting,'另一作品私有设定');assert.equal(data.works[0].chapters[0].body,'已有正文');
 await p.reload();await p.waitForFunction(()=>window.MaoWorkshop,null,{polling:100});await manage();await tap('[data-book-plan]');await tap('[data-plan-chapter="0"]');assert.equal(await p.locator('#workField-goal').inputValue(),'本章实际计划');await p.fill('#workField-goal','不应保存');await tap('.novel-modal-shade.open [data-modal-cancel]');await p.waitForTimeout(150);assert.equal((await get()).works[0].chapterPlans[0].goal,'本章实际计划');
 await tap('[data-book-id=w1] .book-desc');await p.fill('#ai-input','继续写');await tap('.page-studio .gen-btn');await p.waitForFunction(()=>JSON.parse(localStorage.maomao_novel_author_v1).works[0].chapters[0].body.includes('本章生成测试'),null,{polling:100});
 assert.equal(requests.length,1);for(const x of ['新世界设定','新故事大纲','新性格','真实时间线','待回收伏笔','本章实际计划','避免越界'])assert.ok(JSON.stringify(requests[0]).includes(x),x);assert.ok(!JSON.stringify(requests[0]).includes('另一作品私有设定'));assert.equal((await get()).works[0].chapters[0].versions[0].body,'旧稿');assert.deepEqual(errors,[]);console.log('PASS real existing modal, canonical work settings/people/events/clues/chapter plan, cancellation, reload and scoped actual mock API context',apple?'WebKit':'Chromium');
}finally{await browser.close();await server.close()}
