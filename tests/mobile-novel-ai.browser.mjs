import {chromium} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import assert from 'node:assert/strict';
const server=await startPwaBuiltServer(),browser=await chromium.launch();
try{
 const p=await browser.newPage({viewport:{width:375,height:812},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 p.setDefaultTimeout(4500);
 const errors=[],requests=[];
 p.on('pageerror',e=>errors.push(e.message));
 let release;
 await p.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.origin!==server.origin)return r.abort();
   if(!u.pathname.endsWith('/chat/completions'))return r.continue();
   requests.push(r.request().postDataJSON());
   if(requests.length===2)await new Promise(resolve=>{release=resolve});
   return r.fulfill({json:{choices:[{message:{content:'generated-'+requests.length}}]}});
 });
 await p.addInitScript(()=>{
   if(localStorage.maomao_novel_author_v1)return;
   localStorage.api_settings=JSON.stringify({apiKey:'test-only',baseUrl:location.origin+'/v1',model:'test'});
   localStorage.maomao_novel_author_v1=JSON.stringify({activeId:'w',drafts:{w:'draft-1'},works:[
     {id:'w',title:'work',people:[{name:'persona-one'}],timeline:[{title:'time-one'}],foreshadow:[{title:'clue-one'}],chapterPlans:[{goal:'plan-one'}],
       chapters:[{id:'c',title:'test',body:'start',versions:[{body:'previous'}]}]},
     {id:'other',title:'other',chapters:[{id:'a',title:'a',body:'other-private'}]}
   ]});
 });
 await p.goto(server.origin+'/novel/workshop.html');
 const tap=s=>p.locator(s).first().tap();
 await tap('[data-book-id=w] .book-desc');
 const generate=async()=>{await p.fill('#ai-input','continue');await tap('.page-studio .gen-btn')};
 await generate();
 await p.waitForFunction(()=>JSON.parse(localStorage.maomao_novel_author_v1).works[0].chapters[0].body.includes('generated-1'));
 assert.equal(requests.length,1);
 for(const x of ['persona-one','time-one','clue-one'])assert.ok(JSON.stringify(requests[0]).includes(x));
 assert.ok(!JSON.stringify(requests[0]).includes('other-private'));
 await generate();await tap('.global-nav [data-target=library]');await tap('[data-book-id=other] .book-desc');
 release();
 await p.waitForSelector('.novel-modal-shade.open');
 const data=await p.evaluate(()=>JSON.parse(localStorage.maomao_novel_author_v1));
 assert.equal(data.works[1].chapters[0].body,'other-private');
 assert.equal(data.works[0].chapters[0].versions[0].body,'previous');
 assert.equal(data.works[0].chapterPlans[0].goal,'plan-one');
 assert.equal(data.drafts.w,'draft-1');assert.deepEqual(errors,[]);
 console.log('PASS one request, scoped prompt, persisted draft/version/plans, stale response rejected');
}finally{await browser.close();await server.close()}