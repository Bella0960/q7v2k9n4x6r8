import assert from 'node:assert/strict';
import {chromium, webkit} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
// Explicit two-engine proof on the built user's settings routes (not a device).
const engine=process.env.QA_SWITCH_ENGINE||'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const server=await startPwaBuiltServer();
let browser;
try {
  browser=await ({chromium,webkit})[engine].launch();
  for(const width of [375,430]){
    const page=await browser.newPage({viewport:{width,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
    await page.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
    await page.addInitScript(()=>{
      if(localStorage.getItem('phone_groups'))return;
      const peer={id:'switch-peer',name:'测试角色'};
      localStorage.setItem('myProfile',JSON.stringify({nickname:'本人'}));
      localStorage.setItem('ai_custom_characters',JSON.stringify([peer]));
      localStorage.setItem('phone_groups',JSON.stringify([{id:'g-switch-group',name:'测试群',ownerId:'__user',members:[peer]}]));
    });
    const label=el=>getComputedStyle(el,'::after').content.replace(/^["']|["']$/g,'');
    const expand=async loc=>loc.evaluate(el=>{for(let n=el;n;n=n.parentElement)if(n.tagName==='DETAILS')n.open=true;});
    await page.goto(server.origin+'/chat/chat/chat-settings.html?roleId=switch-peer');
    const pin=page.locator('#actionPin'), track=pin.locator('.toggle-track');
    await expand(pin); assert.equal(await track.evaluate(label),'[ 关 ]');
    await pin.locator('.action-title').click();
    assert.equal(await page.locator('#pinToggle').isChecked(),true); assert.equal(await track.evaluate(label),'[ 开 ]');
    await page.reload(); await expand(pin);
    assert.equal(await page.locator('#pinToggle').isChecked(),true);assert.equal(await track.evaluate(label),'[ 开 ]');
    await pin.locator('.action-title').click(); assert.equal(await track.evaluate(label),'[ 关 ]');
    await page.goto(server.origin+'/chat/chat/group-play.html?id=g-switch-group');
    assert.equal(new URL(page.url()).searchParams.get('id'),'g-switch-group');
    assert.equal(await page.locator('.group-home-name').innerText(),'测试群');
    const expandGroup=page.locator('[data-group-action="expand"]');
    if(await expandGroup.getAttribute('aria-expanded')==='false')await expandGroup.click();
    const group=page.getByRole('switch',{name:'保存到通讯录'}), gt=group.locator('.group-home-track');
    await expand(group);assert.equal(await group.getAttribute('aria-checked'),'false');assert.equal(await gt.evaluate(label),'[ 关 ]');
    await group.click();assert.equal(await group.getAttribute('aria-checked'),'true');assert.equal(await gt.evaluate(label),'[ 开 ]');
    await page.reload();
    if(await expandGroup.getAttribute('aria-expanded')==='false')await expandGroup.click();
    await expand(group);assert.equal(await group.getAttribute('aria-checked'),'true');assert.equal(await gt.evaluate(label),'[ 开 ]');
    await group.click();assert.equal(await gt.evaluate(label),'[ 关 ]');await page.close();
    console.log('SWITCH_COPY_OK',engine,width,'private=off-on-reload-off group=off-on-reload-off');
  }
} finally {await browser?.close();await server.close();}
