import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const ROOT=resolve('.');
const APPROVED=resolve(ROOT,'.verify-assets/approved');
const BASE='http://127.0.0.1:5173/';
const VIEWPORTS=[[375,844],[390,844],[430,844],[1280,900]];
const targets=[
  {key:'diary',orig:'diary-v19-hidden-functions-v4.html',app:'diary/diary.html',hashtag:''},
  {key:'offline',orig:'offline-cinematic-v10-sidebar-v5.html',app:'chat/date/date.html',hashtag:''},
  {key:'appearance',orig:'appearance-display-v19-cold-mist-v4-icon-only.html',app:'settings/appearance.html',hashtag:''},
];
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--force-color-profile=srgb']});
for(const t of targets){
  for(const [w,h] of VIEWPORTS){
    // original (file://) — capture full document at phone width; 1280 shows centered mockup
    const c1=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:1});
    const p1=await c1.newPage();
    await p1.goto(pathToFileURL(resolve(APPROVED,t.orig)).href,{waitUntil:'domcontentloaded'});
    await p1.waitForTimeout(400);
    await p1.screenshot({path:`visual-proof/${t.key}-ORIGINAL-${w}.png`,fullPage:false});
    await c1.close();
    // product (http) — stub backend api to keep console clean
    const c2=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:1,isMobile:w<500,hasTouch:w<500,serviceWorkers:'block'});
    await c2.route('**/*',r=>{const u=r.request().url();if(!u.startsWith(BASE))return r.abort();if(u.includes('/api/'))return r.fulfill({status:200,contentType:'application/json',body:'{}'});return r.continue();});
    const p2=await c2.newPage();
    await p2.goto(BASE+t.app,{waitUntil:'domcontentloaded'});
    await p2.waitForTimeout(400);
    await p2.screenshot({path:`visual-proof/${t.key}-CURRENT-${w}.png`,fullPage:false});
    await c2.close();
  }
}
await browser.close();
console.log('screenshots done');
