import { chromium } from "playwright";
const B="http://127.0.0.1:5173/";
const br=await chromium.launch({headless:true,args:["--no-sandbox","--force-color-profile=srgb"]});
const shots=[["diary","diary/diary.html"],["offline","chat/date/date.html"],["appearance","settings/appearance.html"]];
for(const [key,path] of shots){
 for(const w of [375,390,430,1280]){
  const c=await br.newContext({viewport:{width:w,height:844},isMobile:w<500,hasTouch:w<500,serviceWorkers:"block",deviceScaleFactor:1});
  await c.route("**/*",r=>{const u=r.request().url();if(!u.startsWith(B))return r.abort();if(u.includes("/api/"))return r.fulfill({status:200,contentType:"application/json",body:"{}"});return r.continue();});
  const p=await c.newPage();
  await p.goto(B+path,{waitUntil:"domcontentloaded"});
  await p.waitForTimeout(350);
  await p.screenshot({path:`visual-proof/${key}-AFTER-${w}.png`});
  await c.close();
 }
}
await br.close();console.log("shots done");
