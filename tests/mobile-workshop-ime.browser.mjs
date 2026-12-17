import {chromium} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import assert from 'node:assert/strict';
const browser=await chromium.launch(),server=await startPwaBuiltServer();
try{
 const p=await browser.newPage({viewport:{width:360,height:740},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 p.setDefaultTimeout(4500);
 p.on('pageerror',e=>console.log('PAGE',e.message.slice(0,70)));
 await p.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
 await p.addInitScript(()=>{localStorage.maomao_novel_author_v1=JSON.stringify({activeId:'w',works:[{id:'w',title:'Keyboard',chapters:[{id:'c',title:'test',body:'chapter'}]}]})});
 const tap=s=>p.locator(s).first().tap();
 const cdp=await p.context().newCDPSession(p);
 await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:34,bottom:24}});
 for(const width of [360,430,768]){
   const height=width>500?1024:740;
   await p.setViewportSize({width,height});
   await p.goto(server.origin+'/novel/workshop.html');
   await tap('.book-desc');await tap('#ai-input');await p.waitForTimeout(450);
   const measure=()=>p.evaluate(()=>{
      const rect=s=>document.querySelector(s).getBoundingClientRect();
      return [rect('#novelApp').y,rect('#novelApp').height,rect('#ai-input').bottom,visualViewport.height,rect('.global-nav').bottom,rect('#novelApp').width];
   });
   const before=await measure();
   await p.evaluate(()=>{Object.defineProperty(visualViewport,'height',{configurable:true,value:innerHeight-290});visualViewport.dispatchEvent(new Event('resize'))});
   await p.waitForTimeout(400);
   const after=await measure();
   console.log('SIMULATED',width,before,after);
   assert.deepEqual(before.slice(0,2),after.slice(0,2));
   assert.ok(after[2]<=after[3]+1&&after[2]>0&&after[5]===width&&before[4]<=height+1);
 }
}finally{await browser.close();await server.close()}