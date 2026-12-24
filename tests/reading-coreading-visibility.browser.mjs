import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { chromium, webkit } from 'playwright';

const root=resolve(new URL('..',import.meta.url).pathname);
const server=createServer(async(req,res)=>{
 try {
  const pathname=new URL(req.url,'http://localhost').pathname;
  const path=resolve(root,'.'+pathname);
  if(!path.startsWith(root+sep)){res.writeHead(403).end();return;}
  let body=await readFile(path);
  if(pathname==='/library/library.html') body=body.toString().replace('  function readingTick() {',`  window.fixtureAutomatic=()=>{updateCoReadSettings({auto:true});var t=visibleReadingTarget();return t&&generateParagraphComment({auto:true,target:t,roleId:'r1'});};
  function readingTick() {`);
  res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':path.endsWith('.js')?'application/javascript':'application/octet-stream'}).end(body);
 } catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
let browser;
try {
 browser=await (process.env.ENGINE==='webkit'?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']}));
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const page=await ctx.newPage();
 let posts=0, delayed;
 const mockProvider=base+'/fixture/v1';
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if (u.origin!==base) return route.abort();
  if(u.pathname.endsWith('/phone_storage.js')) return route.fulfill({contentType:'application/javascript',body:'window.PhoneStorage={getCharacters:()=>[{id:"r1",name:"Synthetic",worldBookIds:[]}],getApiConfig:()=>({apiKey:"mock-only",baseUrl:'+JSON.stringify(mockProvider)+',model:"mock"}),getChatHistory:()=>[],getMemories:()=>[],getWorldbooks:()=>[]};'});
  if(u.pathname==='/fixture/v1/chat/completions'){
   assert.equal(route.request().method(),'POST'); posts++;
   return new Promise((resolve,reject)=>{delayed=()=>route.fulfill({json:{choices:[{message:{content:'本机合成回复'}}]}}).then(resolve,reject);});
  }
  return route.continue();
 });
 await ctx.addInitScript(()=>{
  localStorage.setItem('maomao_reader_settings_v1',JSON.stringify({comments:true,commentRoleId:'r1',mode:'scroll'}));
  let hidden=false;
  Object.defineProperty(document,'hidden',{get:()=>hidden,configurable:true});
  window.setFixtureHidden=(next)=>{hidden=next;document.dispatchEvent(new Event('visibilitychange'));};
  const si=window.setInterval,ci=window.clearInterval;window.readerTimers=new Set();
  window.setInterval=(fn,ms,...args)=>{const id=si(fn,ms,...args);if(fn.name==='readingTick')readerTimers.add(id);return id;};
  window.clearInterval=id=>{readerTimers.delete(id);ci(id);};
  const transaction=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(store,mode,...args){
   const tx=transaction.call(this,store,mode,...args);
   if(store==='comments' && mode==='readonly' && window.gateReadingRead){
    window.gateReadingRead=false;
    return new Proxy(tx,{set(target,key,value){
     if(key==='oncomplete'){target[key]=event=>{window.releaseReadingRead=()=>value.call(target,event);};return true;}
     target[key]=value;return true;
    },get:(target,key)=>typeof target[key]==='function'?target[key].bind(target):target[key]});
   }
   return tx;
  };
  const realFetch=window.fetch;
  window.fetch=function(url,opts){
   if(String(url).endsWith('/fixture/v1/chat/completions')){
    window.sawAbort=false;opts.signal.addEventListener('abort',()=>{window.sawAbort=true;},{once:true});
   }
   return realFetch.apply(this,arguments);
  };
 });
 await page.goto(base+'/library/library.html#shelf');
 const timers=()=>page.evaluate(()=>readerTimers.size);
 const budget=()=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes('maomao_reader_budget_v1:')).map(k=>JSON.parse(localStorage.getItem(k)).count).reduce((a,b)=>a+b,0));
 assert.equal(await timers(),0);
 await page.locator('#importFile').setInputFiles({name:'Visibility fixture.txt',mimeType:'text/plain',buffer:Buffer.from('第一章 起点\n　　第一段测试。\n　　第二段测试。\n第二章 后续\n　　未读内容测试。')});
 await page.locator('#confirmBookImport').click();
 await page.locator('#shelfGrid .book-card').filter({hasText:'Visibility fixture'}).click();
 await page.locator('#readerView[aria-hidden=false]').waitFor();
 assert.equal(await timers(),1);
 const first=page.locator('.chapter-page[data-ch="0"] [data-reader-paragraph="0"]');
 await page.evaluate(()=>{window.gateReadingRead=true;window.fixtureDone=false;Promise.resolve(window.fixtureAutomatic()).finally(()=>{window.fixtureDone=true;});});
 await page.waitForFunction(()=>typeof window.releaseReadingRead==='function');
 await page.evaluate(()=>{setFixtureHidden(true);releaseReadingRead();});
 await page.waitForFunction(()=>window.fixtureDone);
 assert.equal(posts,0);assert.equal(await budget(),0);assert.equal(await timers(),0);
 await page.evaluate(()=>{window.releaseReadingRead=null;setFixtureHidden(false);});
 await first.locator('.reader-paragraph').press('Enter');
 await page.locator('#paragraphInvite summary').click();
 const complete=page.locator('#generateParagraphComment');
 await page.evaluate(()=>window.gateReadingRead=true);
 await complete.click();
 await page.waitForFunction(()=>typeof window.releaseReadingRead==='function');
 await page.evaluate(()=>{setFixtureHidden(true);releaseReadingRead();});
 await page.waitForFunction(()=>document.getElementById('generateParagraphComment').disabled===false);
 assert.equal(posts,0); assert.equal(await budget(),0); assert.equal(await timers(),0);
 await page.evaluate(()=>{setFixtureHidden(false);setFixtureHidden(false);});
 assert.equal(await timers(),1);
 await complete.click();
 await page.waitForFunction(()=>typeof window.sawAbort==='boolean');
 for(let n=0;n<100&&posts<1;n++)await new Promise(r=>setTimeout(r,50));
 assert.equal(posts,1);
 await page.evaluate(()=>setFixtureHidden(true));
 await page.waitForFunction(()=>window.sawAbort && !document.getElementById('generateParagraphComment').disabled);
 if(delayed) await delayed().catch(()=>{});
 assert.equal(posts,1);assert.equal(await budget(),1);
 assert.doesNotMatch(await page.locator('#paragraphCommentThread').textContent(),/本机合成回复/);
 await page.evaluate(()=>setFixtureHidden(false));
 await complete.click();
 for(let n=0;n<100&&posts<2;n++) await new Promise(r=>setTimeout(r,50));
 assert.equal(posts,2);
 await delayed();
 await page.locator('#paragraphCommentThread').getByText('本机合成回复',{exact:false}).waitFor();
 assert.equal(await budget(),2);assert.equal(await timers(),1);
 // A second tab deletes the actual book while the first retains a stale reader.
 const other=await ctx.newPage();other.on('dialog',d=>d.accept());await other.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 await other.goto(base+'/library/library.html#shelf');await other.locator('#shelfGrid .book-card').filter({hasText:'Visibility fixture'}).waitFor();
 await other.locator('.tab-item[data-route="settings"]').click();await other.locator('#clearRow').click();
 await other.waitForFunction(()=>document.querySelector('#toast').textContent.includes('已清空本地书籍'));await other.close();await page.bringToFront();
 await complete.click();await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('书籍已从书架移除'),null,{timeout:8000});
 assert.equal(posts,2);assert.equal(await budget(),2);
 await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
 assert.equal(await timers(),0);
 console.log(process.env.ENGINE||'chromium','real PhoneAPI fixture: pre-dispatch hidden zero POST/no budget; inflight abort/no write; foreground saves once; lifecycle timer passes');
 await ctx.close();
}finally{await browser?.close();await new Promise(r=>server.close(r));}
