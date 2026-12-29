// Run with a real browser available in the repository: node tests/second-chapter-indexeddb.browser.mjs
// No production site or API. Local ephemeral server + separate browser context.
import { createRequire } from 'node:module';
const {chromium,webkit}=createRequire(import.meta.url)('playwright');
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const server=createServer(async(req,res)=>{
  try{
    const path=new URL(req.url,'http://localhost').pathname;
    if(path==='/'){res.writeHead(200,{'content-type':'text/html'});res.end('<!doctype html><title>Second Chapter test</title>');return}
    if(!/^\/second-chapter\/[a-z-]+\.js$/.test(path)){res.writeHead(404).end();return}
    res.writeHead(200,{'content-type':'text/javascript'});res.end(await readFile(resolve(root,'.'+path)));
  }catch{res.writeHead(500).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
try{
  for(const [name,launcher] of [['chromium',chromium],['webkit',webkit]]){
    const browser=await launcher.launch({headless:true});
    try{
      const ctx=await browser.newContext(),a=await ctx.newPage(),b=await ctx.newPage();
      const url='http://127.0.0.1:'+server.address().port;
      await Promise.all([a.goto(url),b.goto(url)]);
      const init=async()=>{
        const {IndexedCampaignStore,DurableQuickTravel}=await import('/second-chapter/persistence.js');
        const {approveCasting}=await import('/second-chapter/quick-travel.js');
        const accountId='MAO-AAAAAAAAAAAA',campaignId='world',isCurrentAccount=id=>id===accountId;
        const store=await IndexedCampaignStore.open({indexedDB,isCurrentAccount,accountId,name:'sc-browser-test'});
        const roles=[approveCasting({id:'origin',name:'顾言',persona:'守诺'},{locations:['court']},{actorId:'actor',proposal:{name:'顾言',personality:['守诺'],values:[],speech:'平静',identity:'世子',nativeHistory:[],goals:[],location:'court'}})];
        const options={store,accountId,campaignId,isCurrentAccount,profile:{profileRef:'story',tokenLimit:100000},
          spec:{title:'剧本',worlds:[{id:'first',title:'长安',genre:'古代',locations:['court'],entryLocation:'court',roles,player:{name:'来客',cover:'访客'}}]},
          transport:async()=>{window.paid=(window.paid??0)+1;return {text:'{"dialogue":"你好","narration":"看向来客","memories":[],"relationshipDelta":1}',usage:25}}};
        window.sc={store,options,DurableQuickTravel,IndexedCampaignStore};
      };
      await a.evaluate(init);
      await a.evaluate(async()=>{window.sc.session=await sc.DurableQuickTravel.create(sc.options)});
      await b.evaluate(init);
      await b.evaluate(async()=>{window.sc.session=await sc.DurableQuickTravel.open(sc.options)});
      await a.evaluate(()=>sc.session.chat({actorId:'actor',input:'第一轮'}));
      const conflict=await b.evaluate(async()=>{try{await sc.session.chat({actorId:'actor',input:'抢写'});return false}catch(e){return /conflict/.test(e.message)&&!window.paid}});
      assert.equal(conflict,true);
      await a.reload();await a.evaluate(init);
      const restored=await a.evaluate(async()=>{sc.session=await sc.DurableQuickTravel.open(sc.options);return {history:sc.session.history(),view:sc.session.view()}});
      assert.equal(restored.history.length,1);assert.equal(restored.history[0].input,'第一轮');assert.equal(restored.view.budget.used,25);
      const isolation=await a.evaluate(async()=>{
        const other='MAO-BBBBBBBBBBBB',scope=id=>id===other;
        const otherStore=await sc.IndexedCampaignStore.open({indexedDB,isCurrentAccount:scope,accountId:other,name:'sc-browser-test'});
        const absent=await otherStore.read(other,'world')===null;let blocked=false;
        try{await otherStore.read(sc.options.accountId,'world')}catch{blocked=true}
        otherStore.close();return absent&&blocked;
      });
      assert.equal(isolation,true); console.log(name+': real IndexedDB reload / CAS / account scope passed');
      await ctx.close();
    }finally{await browser.close()}
  }
}finally{await new Promise(r=>server.close(r))}
