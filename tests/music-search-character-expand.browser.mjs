/** Actual mobile music search and role editor text expansion across browser engines. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium,webkit} from 'playwright';
const root=fileURLToPath(new URL('../',import.meta.url));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'};
const server=createServer(async(req,res)=>{try{const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);const file=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));if(!file.startsWith(root)){res.writeHead(403).end();return;}const data=await readFile(file);res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'}).end(data);}catch{res.writeHead(404).end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let count=0;
try{
 const engines=process.env.MAO_ENGINE==='webkit'?[['webkit',webkit]]:process.env.MAO_ENGINE==='chromium'?[['chromium',chromium]]:[['chromium',chromium],['webkit',webkit]];
 for(const [name,engine] of engines){
  const browser=await engine.launch({headless:true,...(name==='chromium'?{args:['--no-sandbox'],executablePath:process.env.CHROMIUM_PATH||undefined}: {})});
  try{
   const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
   await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
   const page=await context.newPage();
   await page.goto(origin+'/music/music.html');
   await page.evaluate(()=>switchTab('search'));
   const search=page.locator('#searchInput');
   await search.fill('测试关键字');
   const before=await page.locator('.phone').boundingBox();
   await search.evaluate(input=>{input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',keyCode:229,isComposing:true,bubbles:true,cancelable:true}));});
   assert.equal(await search.evaluate(el=>document.activeElement===el),true,'IME composition Enter does not dismiss focus');
   await search.press('Enter');
   assert.equal(await search.evaluate(el=>document.activeElement===el),false,'Enter dismisses keyboard focus');
   const after=await page.locator('.phone').boundingBox();
   assert.ok(Math.abs(before.y-after.y)<=1&&Math.abs(before.height-after.height)<=1,'search Enter preserves shell geometry');
   assert.equal(await search.inputValue(),'测试关键字');
   count+=1;console.log(`${name}: actual music search Enter/IME and shell geometry OK`);
   await page.goto(origin+'/worldbook/characters/characters.html');
   await page.locator('#btnAddRole').click();
   const fields=['editRolePersona','editRoleTone','editRoleAppearance','editRoleStyleKeywords'];
   for(const id of fields){
     const input=page.locator('#'+id);const button=page.locator(`.editor-text-expand[aria-controls="${id}"]`);
     const content=('保留原文与换行\n').repeat(15);await input.fill(content);
     const h=(await input.boundingBox()).height;
     await button.click();assert.equal(await button.getAttribute('aria-expanded'),'true');
     assert.ok((await input.boundingBox()).height>h+70,'field expands');
     assert.equal(await input.inputValue(),content);
     await button.click();assert.equal(await button.getAttribute('aria-expanded'),'false');
     assert.ok(Math.abs((await input.boundingBox()).height-h)<=1,'collapse restores original geometry');
     assert.equal(await input.inputValue(),content);
   }
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');
   count+=1;console.log(`${name}: actual New Character editor all four expandable fields OK`);
   await context.close();
  }finally{await browser.close();}
 }
 console.log(`PASS ${count}/${engines.length*2} browser workflows`);
}finally{await new Promise(resolve=>server.close(resolve));}
