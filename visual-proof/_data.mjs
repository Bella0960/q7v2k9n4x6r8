import { chromium } from "playwright";
const B="http://127.0.0.1:5173/";
const br=await chromium.launch({headless:true,args:["--no-sandbox"]});
const c=await br.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:"block"});
await c.route("**/*",r=>{const u=r.request().url();if(!u.startsWith(B))return r.abort();if(u.includes("/api/"))return r.fulfill({status:200,contentType:"application/json",body:"{}"});return r.continue();});
await c.addInitScript(()=>{localStorage.setItem("maomao_diary_entries_v1",JSON.stringify([
 {id:"d1",date:"2026-12-13",time:"21:04",content:"今天观测站的设备又重启了。外面的雪下得很大。",title:"归档",mood:"平静",tags:[]},
 {id:"d2",date:"2026-12-12",time:"11:30",content:"收到了一封没有署名的信件，信封上只有一句话。",title:"",mood:"平静",tags:[]},
 {id:"d3",date:"2026-12-11",time:"09:20",content:"底层排版架构参考图看了一整天。",title:"",mood:"疲惫",tags:[]}
]));});
const p=await c.newPage();await p.goto(B+"diary/diary.html",{waitUntil:"domcontentloaded"});await p.waitForTimeout(400);
await p.screenshot({path:"visual-proof/diary-DATA-390.png"});
// test fragment click opens reader
await p.locator(".fragment").first().click();await p.waitForTimeout(300);
const readerOpen=await p.evaluate(()=>document.getElementById("readerBackdrop")?.classList.contains("show"));
console.log("readerOpen="+readerOpen);
await br.close();
