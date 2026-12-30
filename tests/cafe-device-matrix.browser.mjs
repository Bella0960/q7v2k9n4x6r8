import {chromium,webkit,devices} from 'playwright';
import assert from 'node:assert/strict';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer();
try {
 for(const engine of [chromium,webkit]){
  const browser=await engine.launch();
  try {
   const apple=engine===webkit;
   const context=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
   await context.route('**/*',route=>new URL(route.request().url()).origin===server.origin?route.continue():route.abort());
   const page=await context.newPage();
   page.setDefaultTimeout(5000);
   for(const width of [360,375,390,393,412,430,600,768]){
    const height=width>=600?1024:844;
    await page.setViewportSize({width,height});
    await page.goto(server.origin+'/cafe/cafe.html',{waitUntil:'domcontentloaded'});
    await page.waitForSelector('.cafe-nav',{state:'attached'});
    const size=await page.evaluate(()=>{
      const field=document.createElement('textarea');
      field.id='fixture-field';field.style.fontSize='12px';document.body.appendChild(field);field.focus();
      return parseFloat(getComputedStyle(field).fontSize);
    });
    assert.equal(size,apple?16:12);
    await page.setViewportSize({width,height:height-230});
    await page.waitForSelector('.cafe-nav--keyboard',{state:'attached'});
    await page.setViewportSize({width,height});
    await page.locator('#fixture-field').blur();
    await page.waitForFunction(()=>!document.querySelector('.cafe-nav--keyboard'));
    assert.equal(await page.locator('#fixture-field').evaluate(e=>e.style.fontSize),'12px');
    await page.setViewportSize({width:height,height:width});
    await page.waitForFunction(()=>innerWidth>innerHeight && !document.querySelector('.cafe-nav--keyboard') &&
      parseFloat(getComputedStyle(document.querySelector('.cafe-nav')).bottom)===0);
    console.log(engine.name(),width,'PASS');
   }
  }finally{await browser.close();}
 }
}finally{await server.close();}
