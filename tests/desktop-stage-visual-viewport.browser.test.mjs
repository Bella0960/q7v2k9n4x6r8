import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

// Actual built desktop, both engines, eight requested widths. VisualViewport
// toolbar events are simulated; this does not claim native Safari chrome.
for(const [name,engine] of [['Chromium',chromium],['WebKit',webkit]])test(name+' desktop measured stage and true inner pager',{timeout:180000},async()=>{
  const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
  let browser;
  try{
    browser=await engine.launch(name==='Chromium'?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
    const ctx=await browser.newContext({...devices[name==='Chromium'?'Pixel 7':'iPhone 13'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
    await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({status:404,json:{ok:false}});return r.continue()});
    const page=await ctx.newPage();
    await page.goto(server.origin+'/index.html',{waitUntil:'load'});
    await page.locator('[data-drag="app_settings"]').waitFor({state:'attached'});
    await page.waitForFunction(()=>document.querySelectorAll('#homeScreen > .home-page').length>=2&&window.__maoSafeAreaReady===true);
    for(const width of [360,375,390,393,412,430,600,768]){
      const height=width>=600?960:844;
      await page.setViewportSize({width,height});
      const result=await page.evaluate(async({height})=>{
        const vv=visualViewport, root=document.documentElement, style=root.style;
        const original=Object.getOwnPropertyDescriptor(vv,'height');
        function frame(){return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))}
        const deck=document.querySelector('#homeScreen'),home=deck.querySelector('.home-page'),dock=document.querySelector('.dock-wrapper'),stage=document.querySelector('.simulator-stage'),phone=stage.querySelector('.phone');
        function measure(){const r=stage.getBoundingClientRect(),p=phone.getBoundingClientRect(),d=dock.getBoundingClientRect();return {visible:Math.round(vv.height),stageTop:r.top,stageBottom:r.bottom,phoneTop:p.top,phoneBottom:p.bottom,docWidth:document.documentElement.scrollWidth,innerWidth,dockBottom:d.bottom,cssHeight:style.getPropertyValue('--mao-viewport-height'),stagePos:getComputedStyle(stage).position}}
        await frame();
        const normal=measure();
        Object.defineProperty(vv,'height',{configurable:true,get:()=>height-110});vv.dispatchEvent(new Event('resize'));
        await frame();await frame();
        const short=measure();
        window.scrollTo(0,120);
        const anchored=measure(),rootY=window.scrollY;
        deck.scrollTo({left:0,behavior:'instant'});await frame();
        const extra=document.createElement('div');extra.style.cssText='flex:0 0 1000px;min-height:1000px';home.append(extra);home.scrollTop=120;
        const innerScroll=home.scrollTop>0;
        home.scrollTop=0;extra.remove();
        deck.scrollTo({left:deck.clientWidth,behavior:'instant'});await frame();
        const horizontal=deck.scrollLeft>=deck.clientWidth-2;
        deck.scrollTo({left:0,behavior:'instant'});
        if(original)Object.defineProperty(vv,'height',original);else delete vv.height;
        vv.dispatchEvent(new Event('resize'));await frame();await frame();
        const restored=measure();
        return {normal,short,anchored,rootY,innerScroll,horizontal,restored};
      },{height});
      for(const r of [result.normal,result.short,result.anchored,result.restored]){
        assert.ok(Math.abs(r.stageTop)<=1&&Math.abs(r.phoneTop)<=1,JSON.stringify(result));
        assert.ok(Math.abs(r.stageBottom-r.visible)<=2&&Math.abs(r.phoneBottom-r.visible)<=2,JSON.stringify(result));
        assert.ok(r.docWidth<=width+1&&r.dockBottom<=r.visible+1,JSON.stringify(result));
        if(name==='WebKit')assert.equal(r.stagePos,'fixed',JSON.stringify(result));
        else assert.equal(r.stagePos,'static',JSON.stringify(result));
      }
      assert.equal(result.rootY,0,JSON.stringify(result));
      assert.ok(result.innerScroll&&result.horizontal,JSON.stringify(result));
      console.log(JSON.stringify({engine:name,width,height,...result}));
    }
    await ctx.close();
  }finally{await browser?.close();await server.close()}
});
