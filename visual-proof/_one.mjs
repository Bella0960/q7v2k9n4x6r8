import { chromium } from 'playwright';
import { resolve } from 'node:path';
const B='http://127.0.0.1:5173/';
const br=await chromium.launch({headless:true,args:['--no-sandbox']});
for(const w of [375,390,430,1280]){
 const c=await br.newContext({viewport:{width:w,height:844},isMobile:w<500,hasTouch:w<500,serviceWorkers:'block'});
 await c.route('**/*',r=>{const u=r.request().url();if(!u.startsWith(B))return r.abort();if(u.includes('/api/'))return r.fulfill({status:200,contentType:'application/json',body:'{}'});return r.continue();});
 const p=await c.newPage();await p.goto(B+'diary/diary.html',{waitUntil:'domcontentloaded'});await p.waitForTimeout(300);
 await p.screenshot({path:`visual-proof/diary-FIXED-${w}.png`});await c.close();
}
await br.close();console.log('done');
