import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH});
try{
 for(const root of [process.env.BASE,'dist'].filter(Boolean)){
  const server=await startPwaBuiltServer({root}),ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'});
  let unblock,held=false;const gate=new Promise(ok=>{unblock=ok});
  try{
    await ctx.route('**/*',async r=>{
      const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();
      if(u.pathname==='/shared/js/theme-studio-live.js'&&r.request().frame().url().includes('/chat/v21/home.html')){held=true;await gate;}
      try{await r.continue();}catch{}
    });
    const p=await ctx.newPage();p.setDefaultTimeout(10000);
    await p.goto(server.origin+'/chat/v21/home.html',{waitUntil:'commit'});
    const button=p.locator('.r21-desktop-return');
    await button.waitFor({state:'visible'});
    await p.waitForFunction(()=>document.readyState==='interactive'&&performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd===0);
    assert.equal(held,true,'actually held one deferred script, not the route or button');
    const pt=await button.boundingBox();await p.touchscreen.tap(pt.x+pt.width/2,pt.y+pt.height/2);
    if(root==='dist'){
      await p.waitForURL(url=>url.pathname==='/index.html',{waitUntil:'commit',timeout:3500});
    }else{
      await p.getByText('独立样机 · 桌面接口待接入',{exact:true}).waitFor({state:'visible',timeout:1500});
      assert.equal(new URL(p.url()).pathname,'/chat/v21/home.html');
    }
    console.log(JSON.stringify({root,engine:apple?'webkit':'chromium',held,afterTap:new URL(p.url()).pathname}));
  } finally{unblock();await ctx.close();await server.close();}
 }
}finally{await browser.close();}
