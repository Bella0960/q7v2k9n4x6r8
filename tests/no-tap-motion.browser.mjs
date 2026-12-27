import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {chromium} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const files = readdirSync('dist',{recursive:true}).filter(path=>/\.(js|css|html)$/.test(path));
assert.ok(files.includes('index.html'));
for(const path of files){
  const source=readFileSync('dist/'+path,'utf8');
  assert.doesNotMatch(source,/\bnavigator\s*\.\s*vibrate\b|:active\b[^{}]{0,150}\{[^{}]{0,500}\bscale\s*\(/,path);
}
const server=await startPwaBuiltServer();
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  for(const width of [375,411,768,1280]){
    const page=await browser.newPage({viewport:{width,height:844},hasTouch:true,serviceWorkers:'block'});
    await page.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
    await page.addInitScript(()=>{
      window.pulses=[];
      Object.defineProperty(navigator,'vibrate',{value:ms=>{window.pulses.push(ms);return true;}});
      window.motion=[];
      document.addEventListener('animationstart',e=>{
        if(e.target===document.documentElement||/^nf(Push|Pop|Tab)In$/.test(e.animationName))window.motion.push(e.animationName);
      },true);
    });
    await page.goto(server.origin+'/index.html');
    const tile=page.locator('.home-page[data-page="0"] button.app-tile[data-href]:visible').first();
    await tile.waitFor({timeout:5000});
    const read=()=>tile.evaluate(el=>[el,...el.querySelectorAll('img,svg')].map(n=>[getComputedStyle(n).transform,getComputedStyle(n).scale]));
    const before=await read();
    const box=await tile.boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.down();
    assert.equal(await tile.evaluate(el=>el.matches(':active')),true);
    await page.waitForTimeout(145);
    assert.deepEqual(await read(),before);
    await page.mouse.move(1,1);
    await page.mouse.up();
    await page.evaluate(()=>{
      const button=document.createElement('button');
      document.body.appendChild(button);
      button.click();
      button.remove();
    });
    assert.deepEqual(await page.evaluate(()=>[pulses,motion,getComputedStyle(document.documentElement).transform]),[[],[],'none']);
    await page.close();
    console.log('PASS',width);
  }
  console.log('Scanned',files.length,'built assets');
} finally {await browser.close();await server.close();}
