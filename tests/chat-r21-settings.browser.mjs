import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const server = await startPwaBuiltServer();
let browser;
try {
  browser = await chromium.launch();
  for (const width of [375,390,430]) {
    const page = await browser.newPage({viewport:{width,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',error=>{errors.push(error.message);console.log(error.message);});
    await page.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
    await page.addInitScript(()=>{
      if(localStorage.getItem('phone_groups')) return;
      localStorage.setItem('myProfile',JSON.stringify({nickname:'本人',avatar:'./assets/r21-snow.jpg'}));
      const peer={id:'peer',name:'对方',avatar:'./assets/r21-ridge.jpg'};
      localStorage.setItem('ai_custom_characters',JSON.stringify([peer]));
      localStorage.setItem('phone_groups',JSON.stringify([{id:'g1',name:'群名',avatar:'./assets/r21-forest.jpg',members:[peer]}]));
    });
    const base=server.origin+'/chat/chat/';
    const settings=base+'chat-settings.html?roleId=';
    async function openWallpaper() {
      await page.locator('#actionBackground').evaluate(button=>{
        for(let el=button.parentElement;el;el=el.parentElement) if(el.tagName==='DETAILS') el.open=true;
      });
      await page.tap('#actionBackground');
      await page.locator('#archiveWallpaper[open]').waitFor();
    }
    const read=key=>page.evaluate(k=>MAOMAOWallpaperStore.getByKey('chat_bg_'+k),key);
    for (const group of [false,true]) {
      await page.goto(settings+(group?'g1&groupOptions=1':'peer'));
      assert.equal(await page.innerText('#archiveSettingsName'),group?'群名':'本人');
      assert.match(await page.getAttribute('#archiveSettingsPortrait img','src'),group?/forest/:/snow/);
      const cover=page.locator('.cs-stage .archive-settings-cover');
      const style=await cover.evaluate(el=>[getComputedStyle(el).maskImage,getComputedStyle(el).backgroundImage]);
      assert.match(style[0],/linear-gradient/);
      assert.match(style[1],group?/snow/:/forest/);
      if(process.env.R21_SHOTS) await page.screenshot({path:'/tmp/r21-'+width+'-'+group+'.png'});
      if(group){
        await cover.tap();
        await page.reload();
        assert.match(await cover.evaluate(el=>getComputedStyle(el).backgroundImage),/forest/);
        assert.equal(await read('g1'),'');
      }
      await openWallpaper();
      await page.tap('[data-photo="02"]');
      if(process.env.R21_SHOTS) await page.screenshot({path:'/tmp/r21-wp-'+width+'.png'});
      await page.tap('#archiveWallpaper [data-back]');
      assert.equal(await read(group?'g1':'peer'),'');
      await openWallpaper();
      await page.tap(group?'[data-photo="01"]':'[data-photo="03"]');
      await page.tap('#archiveWallpaper [data-save]');
      await page.locator('#archiveWallpaper').waitFor({state:'hidden'});
      assert.match(await read(group?'g1':'peer'),/^data:image\/jpeg/);
      await page.reload();
      await openWallpaper();
      await page.waitForFunction(()=>document.querySelector('.wallpaper-preview').style.backgroundImage.includes('data:image'));
      await page.tap('#archiveWallpaper [data-back]');
    }
    assert.notEqual(await read('g1'),await read('peer'));
    await page.goto(base+'group-play.html?id=g1');
    await page.locator('.group-home-photo').waitFor();
    assert.match(await page.getAttribute('.group-home-photo','src'),/forest/);
    assert.equal(await page.innerText('.group-home-name'),'群名');
    await page.tap('.archive-group-folder[data-archive-folder="03"] > summary');
    await page.tap('[data-group-action="background"]');
    await page.locator('#archiveWallpaper[open]').waitFor();
    await page.tap('#archiveWallpaper [data-back]');
    await page.waitForURL(base+'group-play.html?id=g1');
    await page.goto(base+'chat-detail.html?id=g1');
    await page.waitForURL('**/chat/v21/r21.html*');
    await page.waitForFunction(async ()=>{
      const expected=await window.MAOMAOWallpaperStore?.getByKey('chat_bg_g1');
      return !!expected && getComputedStyle(document.getElementById('p-chat')).backgroundImage.includes(expected);
    });
    await page.goto(base+'chat-detail.html?id=peer');
    await page.waitForURL('**/chat/v21/r21.html*');
    await page.waitForFunction(async ()=>{
      const expected=await window.MAOMAOWallpaperStore?.getByKey('chat_bg_peer');
      return !!expected && getComputedStyle(document.getElementById('p-chat')).backgroundImage.includes(expected);
    });
    await page.goto(settings+'peer');
    await openWallpaper();
    await page.tap('[data-photo=""]');
    await page.tap('#archiveWallpaper [data-save]');
    await page.locator('#archiveWallpaper').waitFor({state:'hidden'});
    assert.equal(await read('peer'),'');
    assert.ok(await read('g1'));
    await page.evaluate(()=>localStorage.removeItem('myProfile'));
    await page.reload();
    assert.equal(await page.innerText('#archiveSettingsName'),'身份未确认');
    assert.equal(await page.locator('#archiveSettingsPortrait img').count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS settings and wallpaper',width);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
