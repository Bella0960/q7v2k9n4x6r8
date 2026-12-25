import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',browser=await(apple?webkit:chromium).launch({executablePath:apple?undefined:process.env.CHROMIUM_PATH,args:apple?[]:['--no-sandbox']});
const server=await startPwaBuiltServer();
try{
 for(const [width,height] of [[360,640],[375,812],[390,844],[393,852],[411,915],[430,932],[600,960],[768,1024]]){
  const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width,height},serviceWorkers:'block'});
  await context.route('**/*',async r=>{if(new URL(r.request().url()).origin!==server.origin)return r.abort();return r.continue()});
  const p=await context.newPage();await p.goto(server.origin+'/encounter/encounter.html');
  await p.waitForFunction(()=>document.querySelector('#frontCard .name')?.textContent,undefined,{polling:100});
  const x=await p.evaluate(()=>{const rect=s=>document.querySelector(s).getBoundingClientRect().toJSON();return {height:innerHeight,width:innerWidth,scroll:document.documentElement.scrollHeight,scrollX:document.documentElement.scrollWidth,card:rect('#frontCard'),deck:rect('#deckArea'),footer:rect('.bottom'),cardFooter:rect('.card-footer'),intro:rect('.intro')}});
  assert.ok(x.scroll<=x.height+1,JSON.stringify(x));assert.ok(x.scrollX<=x.width+1,JSON.stringify(x));assert.ok(x.card.top-x.intro.bottom<28,JSON.stringify(x));assert.ok(x.cardFooter.bottom<=x.card.bottom+1,JSON.stringify(x));assert.ok(x.footer.bottom<=x.height+1,JSON.stringify(x));
  await context.close();console.log('PASS encounter non-scrolling fit',apple?'WebKit':'Chromium',width,height);
 }
}finally{await browser.close();await server.close()}
