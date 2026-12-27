import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const paths=readdirSync('dist',{recursive:true}).filter(p=>p.endsWith('.html')&&!/^(admin|design|shared)\//.test(p));
for(const path of paths){
  const doc=readFileSync('dist/'+path,'utf8');
  assert.match(doc,/data-mao-touch-defaults/,path);
}
console.log('Covered HTML entries:',paths.length);
const server=await startPwaBuiltServer();
const browser=await webkit.launch();
try {
  for(const [name,width] of [['iPhone 13',390],['iPad Mini',768]]){
    const page=await browser.newPage({...devices[name],viewport:{width,height:900},hasTouch:true,serviceWorkers:'block'});
    await page.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
    for(const path of ['index.html','chat/v21/r21.html?id=test&type=role&name=Test','library/library.html','settings/settings.html']){
      await page.goto(server.origin+'/'+path,{waitUntil:'load'});
      const state=await page.evaluate(()=>{
        const panel=document.createElement('div');
        panel.style.cssText='position:fixed;top:30px;left:20px;width:220px;height:110px;overflow:auto;z-index:2147483647;background:white';
        panel.innerHTML='<p style="height:300px;margin:0">正文</p><div style="touch-action:none"></div><div style="touch-action:pan-y"></div>';
        panel.id='gesture-test';
        panel.dataset.count='0';
        panel.onclick=()=>panel.dataset.count=String(+panel.dataset.count+1);
        document.body.appendChild(panel);
        return [document.documentElement,document.body,panel,...panel.children].map(el=>getComputedStyle(el).touchAction);
      });
      assert.deepEqual(state,['manipulation','manipulation','manipulation','manipulation','none','pan-y'],path);
      const scale=await page.evaluate(()=>visualViewport.scale);
      await page.touchscreen.tap(80,70);
      await page.touchscreen.tap(80,70);
      await page.waitForTimeout(350);
      assert.equal(await page.locator('#gesture-test').getAttribute('data-count'),'2',path);
      assert.equal(await page.evaluate(()=>visualViewport.scale),scale,path);
      console.log('PASS',width,path);
    }
    await page.close();
  }
} finally {await browser.close();await server.close();}
