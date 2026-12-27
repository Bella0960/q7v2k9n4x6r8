import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',engine=apple?webkit:chromium,browser=await engine.launch({executablePath:apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH});
try{
 for(const root of [process.env.BASE,'dist'].filter(Boolean)){
  for(const mode of root==='dist'?['transient','permanent','wait-online','wrong-stamp']:['transient']){
   const s=await startPwaBuiltServer({root}),ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'});
   try{
    const urls=[],p=await ctx.newPage();p.setDefaultTimeout(16000);
    if(mode==='wait-online')await p.addInitScript(()=>{window.__networkBack=false;Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>window.__networkBack});});
    await ctx.route('**/*',async r=>{
      const u=new URL(r.request().url());if(u.origin!==s.origin)return r.abort();
      if(mode==='wrong-stamp'&&u.pathname==='/index.html'&&r.request().resourceType()==='document'){
        const res=await r.fetch();const html=(await res.text()).replace(/(href="[^"]*assets\/index-[^"]*?\.css\?mao_rev=)[a-f0-9]{24}/,'$1'+'0'.repeat(24));
        return r.fulfill({response:res,body:html});
      }
      if(!/\/assets\/index-[^/]+\.css$/.test(u.pathname))return r.continue();
      urls.push(u.href);
      if(mode==='permanent'||urls.length===1)return r.abort('connectionreset');
      return r.continue();
    });
    await p.goto(s.origin+'/index.html',{waitUntil:'load'});
    if(mode==='wait-online'){await p.waitForTimeout(650);assert.equal(urls.length,1);await p.evaluate(()=>{window.__networkBack=true;window.dispatchEvent(new Event('online'));});}
    if(root==='dist'&&['transient','wait-online'].includes(mode)){
      await p.waitForFunction(()=>(document.querySelector('link[data-mao-css-retry="done"]')?.sheet?.cssRules.length||0)>10&&homeScreen.scrollWidth>homeScreen.clientWidth*2);
      assert.deepEqual(urls,[urls[0],urls[0]]);assert.equal(new URL(urls[0]).searchParams.get('mao_rev'),s.release);
      await p.locator('[data-drag="app_chat"]').tap();await p.waitForURL(u=>u.pathname==='/chat/v21/home.html',{waitUntil:'commit'});
    }else {
      await p.waitForTimeout(1300);
      assert.equal(urls.length,mode==='permanent'?2:1);
      const rules=await p.evaluate(()=>{const el=[...document.querySelectorAll('link[rel="stylesheet"]')].find(l=>/\/assets\/index-[^/]+\.css$/.test(new URL(l.href).pathname));try{return el?.sheet?.cssRules?.length||0}catch{return 0}});
      assert.equal(rules,0,'transport-failed or wrong-stamp CSS must not be applied');
      if(mode==='wrong-stamp')assert.notEqual(new URL(urls[0]).searchParams.get('mao_rev'),s.release);
    }
    console.log(JSON.stringify({root,engine:engine.name(),mode,requests:urls.length,sameUrl:new Set(urls).size===1,route:new URL(p.url()).pathname}));
   }finally{await ctx.close();await s.close();}
  }
 }
}finally{await browser.close();}
