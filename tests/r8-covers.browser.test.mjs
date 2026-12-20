import assert from 'node:assert/strict';
import { withChat } from './helpers/r8-chat.mjs';
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
await withChat([],async ({page})=>{
  for(const [id,route,selector,key] of [
    ['A','chatSettings','#p-chatSettings .hero > .photo','role_cover_A'],
    ['G','groupSettings','#groupCover','group_cover_G'],
    ['','moments','#p-moments .moment-cover > .photo','moments_cover_bg']
  ]) {
    if(id==='G') await page.goto(new URL('?chat=G&type=group',page.url()).href);
    if(!id) await page.goto(new URL('?page=moments',page.url()).href);
    if(id) {
      await page.locator('#p-chat.active').waitFor();
      await page.evaluate(id=>window.v21R4SaveBgValue('chat_bg_'+id,'sentinel-'+id),id);
      await page.evaluate(route=>window.go(route),route);
    }
    const photo=page.locator(selector);
    await photo.waitFor();
    const chooser=page.waitForEvent('filechooser');
    await photo.evaluate(el=>el.click());
    await (await chooser).setFiles({name:'cover.png',mimeType:'image/png',buffer:image});
    await page.waitForFunction(sel=>document.querySelector(sel)?.style.backgroundImage.includes('data:image'),selector);
    assert.equal(await page.locator('#overlay.active').count(),0);
    const saved=await page.evaluate(key=>window.v21R4LoadBgValue(key),key);
    assert.match(saved,/^data:image/);
    await page.reload();
    if(id) {
      await page.locator('#p-chat.active').waitFor();
      await page.evaluate(route=>window.go(route),route);
      assert.equal(await page.evaluate(id=>window.v21R4LoadBgValue('chat_bg_'+id),id),'sentinel-'+id);
    }
    await page.waitForFunction(sel=>document.querySelector(sel)?.style.backgroundImage.includes('data:image'),selector);
  }
});
