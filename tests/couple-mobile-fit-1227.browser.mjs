import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer();
const apple=process.env.ENGINE==='webkit';
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{
 const page=await browser.newPage({viewport:{width:411,height:818},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 await page.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
 const full='冬日来信的收件人很长的昵称';
 await page.addInitScript(full=>{
  localStorage.setItem('phone_current_contact','qa-A');
  localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'qa-A',name:'小满'}]));
  localStorage.setItem('myProfile',JSON.stringify({nickname:full}));
 },full);
 await page.goto(server.origin+'/couple/couple.html?roleId=qa-A');
 await page.waitForFunction(full=>document.querySelector('.name-aki').textContent===full,full);
 for(const [width,height] of [[411,818],[360,780],[390,844],[430,932],[600,960],[768,1024]]){
  await page.setViewportSize({width,height});
  await page.waitForFunction(h=>document.querySelector(".phone").getBoundingClientRect().height===h,height,{timeout:3000});
  const m=await page.evaluate(()=>{
   const name=document.querySelector('.name-aki'),css=getComputedStyle(name),r=name.getBoundingClientRect(),box=document.querySelector('.phone').getBoundingClientRect();
   return {width:box.width,height:box.height,name:name.textContent,font:css.fontFamily,size:css.fontSize,left:r.left,right:r.right,lines:Math.round(r.height/parseFloat(css.lineHeight))};
  });
  console.log(width,m);
  assert.equal(m.name,full);assert.equal(m.width,width);assert.equal(m.height,height);
  assert.match(m.font,/Songti SC/);assert.equal(m.size,'48px');
  assert.ok(m.left>=0 && m.right<=width);assert.equal(m.lines,1);
 }
}finally{await browser.close();await server.close();}
