import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const server=await startPwaBuiltServer();
try {
  for (const [engine,device] of [[webkit,'iPhone 13'],[webkit,'iPad Mini'],[chromium,'Pixel 5']]) {
    const browser=await engine.launch({executablePath:engine.executablePath()});
    try {
      const page=await browser.newPage({...devices[device],serviceWorkers:'block'});
      await page.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
      await page.goto(server.origin+'/index.html',{waitUntil:'load'});
      const result=await page.evaluate(()=>{
        const form=document.createElement('div');
        form.innerHTML='<input style="font-size:12px!important"><textarea style="font-size:20px"></textarea><input type="checkbox" style="font-size:10px">';
        document.body.append(form);
        const [small,large,box]=form.children;
        small.focus();
        const sizes=[small,large,box].map(el=>getComputedStyle(el).fontSize);
        const home=document.querySelector('#homeScreen');
        const touch=()=>getComputedStyle(home).touchAction;
        const gesture=()=>home.dispatchEvent(new Event('gesturestart',{bubbles:true,cancelable:true}));
        const normal=touch(), idleZoom=gesture();
        document.body.classList.add('home-dragging');
        const dragZoom=gesture();
        document.body.classList.remove('home-dragging');
        document.body.classList.add('home-paging');
        const paging=touch();
        document.body.classList.remove('home-paging');
        home.setAttribute('data-mao-launching','');
        return {idleZoom,dragZoom,normal,paging,launch:touch(),sizes};
      });
      assert.equal(result.idleZoom,true);
      assert.equal(result.dragZoom,engine!==webkit);
      assert.deepEqual(result.sizes,[engine===webkit?'16px':'12px','20px','10px']);
      assert.equal(result.normal,'manipulation');
      assert.equal(result.paging,'pan-x pan-y');
      assert.equal(result.launch,'pan-y');
      const scale=await page.evaluate(()=>{
        const panel=document.createElement('div');
        panel.style.cssText='position:fixed;inset:0;z-index:2147483647;overflow:auto';
        panel.innerHTML='<p style="height:200vh">测试</p>';
        panel.id='tap-test';
        panel.dataset.taps='0';
        panel.onclick=()=>panel.dataset.taps=String(+panel.dataset.taps+1);
        document.body.append(panel);
        return visualViewport.scale;
      });
      await page.touchscreen.tap(90,90);
      await page.touchscreen.tap(90,90);
      await page.waitForTimeout(350);
      assert.equal(await page.locator('#tap-test').getAttribute('data-taps'),'2');
      assert.equal(await page.evaluate(()=>visualViewport.scale),scale);
      console.log(device,result);
    } finally {await browser.close();}
  }
} finally {await server.close();}
