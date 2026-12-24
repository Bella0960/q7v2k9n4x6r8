import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{
 const c=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
 await c.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
 if(!u.pathname.endsWith('.html'))return r.continue();const resp=await r.fetch({maxRetries:2});const tags='<meta name="mao-account-id" content="MAO-FOUNDER000001"><meta name="mao-account-role" content="super_admin"><script src="/account/account-scope.js?v=2" data-mao-account-scope></script><script src="/shared/js/mao-account-scope.js?v=4&mao_rev='+server.release+'" data-mao-account-scope></script>';return r.fulfill({response:resp,body:(await resp.text()).replace(/<head\b[^>]*>/i,h=>h+tags)});});
 const p=await c.newPage();p.setDefaultTimeout(20000);
 await p.goto(server.origin+'/theme-studio/workbench.html');await p.locator('[data-select-area="chat"].object').tap();
 await p.locator('[data-workbench-panel="chat-list"]').tap();await p.waitForURL('**/theme-studio/theme-studio.html?**');
 await p.locator('#edit-nameAlign').waitFor({state:'attached'});
 const before=await p.evaluate(()=>window.MAOMAOThemeStudio.read().list.nameAlign);
 await p.locator('.mock-list .mock-avatar').first().tap();
 await p.locator('.field-folder[open][data-section="头像与文字"]').waitFor();
 const choose=before==='right'?'center':'right';await p.locator('.visual-choice-strip [data-choice="'+choose+'"]').tap();
 assert.equal(await p.locator('#edit-nameAlign').inputValue(),choose);
 assert.equal(await p.locator('.visual-choice-strip [data-choice="'+choose+'"]').getAttribute('aria-pressed'),'true');
 assert.equal(await p.evaluate(()=>window.MAOMAOThemeStudio.read().list.nameAlign),before,'draft is not auto applied');
 assert.equal(await p.locator('#previewSurface').evaluate(el=>el.style.getPropertyValue('--p-list-name-justify')),choose==='right'?'flex-end':'center');
 await p.locator('#applyButton').tap();assert.equal(await p.evaluate(()=>window.MAOMAOThemeStudio.read().list.nameAlign),choose);
 await p.locator('[data-tab="detail"]').tap();await p.locator('.mock-composer').tap();await p.locator('.field-folder[open][data-section="底部输入"]').waitFor();
 assert.equal(await p.locator('#previewSurface').getAttribute('data-native-messages'),'true');
 assert.equal(await p.locator('.mock-bubble-row.mine .mock-bubble').evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)');
 await p.locator('#editSectionRail [data-section-target="顶部栏"]').tap();
 assert.equal(await p.locator('.field-folder[open]').count(),1);
 assert.equal(await p.locator('.field-folder[open]').getAttribute('data-section'),'顶部栏');

 await p.locator('[data-tab="bubble"]').tap();await p.locator('.mock-bubble-row.partner .mock-bubble').tap();await p.locator('.field-folder[open][data-section="对方气泡"]').waitFor();
 await p.locator('.mock-bubble-row.partner .mock-bubble-avatar').tap();
 assert.equal(await p.locator('.field-folder[open]').getAttribute('data-section'),'整体布局');
 assert.equal(await p.locator('#edit-avatarRadius').count(),1);
 await p.locator('#edit-avatarRadius').fill('8');
 assert.equal(await p.locator('.mock-bubble-avatar').first().evaluate(e=>getComputedStyle(e).borderRadius),'8%');

 await p.locator('.wb-preview-float-toggle').tap();await p.locator('.wb-float-window #previewSurface').waitFor();await p.locator('.wb-preview-float-restore').tap();await p.locator('.preview-area #previewSurface').waitFor();
 await p.locator('a.back').tap();await p.waitForURL(u=>u.pathname==='/theme-studio/workbench.html');assert.equal(await p.locator('[data-area="chat"]').getAttribute('aria-pressed'),'true');
 await p.locator('[data-area="overview"]').tap();await p.locator('[data-workbench-panel="global-theme"]').tap();await p.locator('#themeClassicOption').waitFor();assert.equal(await p.locator('#wallpaperPreviewBox').isVisible(),false);
 await p.locator('#appBack').tap();await p.locator('[data-area="desktop"]').tap();await p.locator('[data-workbench-panel="desktop"]').tap();await p.locator('#wallpaperPreviewBox').waitFor();assert.equal(await p.locator('#themeClassicOption').isVisible(),false);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 console.log('PASS Workbench V2 direct editing, visual choice, actual save, real floating preview, independent appearance and return',apple?'WebKit':'Chromium');await c.close();
}finally{await browser.close();await server.close();}
