import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const apple=process.env.ENGINE==='webkit';
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const fixture='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#f03121"/><rect width="19" height="40" fill="#288caa"/></svg>');
try{
  const c=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
  await c.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
  const p=await c.newPage(), errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto(server.origin+'/index.html',{waitUntil:'load'});
  await p.evaluate(img=>{
    localStorage.setItem('myProfile',JSON.stringify({nickname:'本人合成',avatar:img}));
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'avatar-peer',name:'对方合成',avatar:img}]));
    localStorage.setItem('v21_chat_settings_avatar-peer',JSON.stringify({chatAvatar:true}));
    localStorage.setItem('chat_history_avatar-peer',JSON.stringify([
      {mid:'p1',role:'assistant',type:'text',text:'测试角色回复',time:Date.now()-61000},
      {mid:'u1',role:'user',type:'text',text:'测试本人回复',time:Date.now()-60000}
    ]));
  },fixture);
  await p.locator('[data-drag="app_settings"]').tap();
  await p.waitForURL('**/settings/settings.html');
  async function openDisplay(){
    await p.locator('.lp-item[data-idx="4"]').tap();
    await p.waitForFunction(()=>currentIdx===4&&!isAnimating&&window.__V9_MOUNT__?.mounted.includes('05'));
    return p.getByRole('switch',{name:'聊天外的本人头像灰滤镜'});
  }
  let toggle=await openDisplay();
  assert.equal(await toggle.getAttribute('aria-checked'),'true');
  await toggle.tap();
  assert.equal(await toggle.getAttribute('aria-checked'),'false');
  await p.reload();
  toggle=await openDisplay();
  assert.equal(await toggle.getAttribute('aria-checked'),'false','setting restores after refresh');
  async function profileFilter(){
    await p.goto(server.origin+'/profile/profile.html');
    const photo=p.locator('#profileAvatar');
    await photo.locator('img').waitFor();
    assert.equal(await photo.locator('img').getAttribute('src'),fixture,'original avatar bytes are not replaced');
    return photo.evaluate(e=>getComputedStyle(e).filter);
  }
  assert.equal(await profileFilter(),'none');
  await p.goto(server.origin+'/chat/v21/r21.html?chat=avatar-peer&type=role&name=对方合成');
  const own=p.locator('.msg.me .chat-avatar-mini .photo');
  const peer=p.locator('.msg.them .chat-avatar-mini .photo');
  await own.waitFor();
  assert.equal(await own.evaluate(e=>getComputedStyle(e).filter),'none');
  assert.equal(await peer.evaluate(e=>getComputedStyle(e).filter),'none','both chat avatars follow the default chat OFF state');
  await p.goto(server.origin+'/settings/settings.html');
  toggle=await openDisplay();
  await toggle.tap();
  assert.equal(await toggle.getAttribute('aria-checked'),'true');
  assert.match(await profileFilter(),/grayscale/);
  assert.deepEqual(errors,[]);
  console.log('PASS avatar filter: default gray, toggle, persist, own-only original color, original image intact',apple?'WebKit':'Chromium');
} finally { await browser.close(); await server.close(); }
