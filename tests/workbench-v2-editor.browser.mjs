import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{
 const c=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:process.env.WB_R7_SCREENSHOT?{width:411,height:818}:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
 await c.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
 if(!u.pathname.endsWith('.html'))return r.continue();const resp=await r.fetch({maxRetries:2});const tags='<meta name="mao-account-id" content="MAO-FOUNDER000001"><meta name="mao-account-role" content="super_admin"><script src="/account/account-scope.js?v=2" data-mao-account-scope></script><script src="/shared/js/mao-account-scope.js?v=4&mao_rev='+server.release+'" data-mao-account-scope></script>';return r.fulfill({response:resp,body:(await resp.text()).replace(/<head\b[^>]*>/i,h=>h+tags)});});
 const p=await c.newPage();p.setDefaultTimeout(20000);
 // Reset is global and destructive to active overrides, not to saved works.
 // Exercise the dialog a real user sees; Playwright otherwise dismisses it.
 async function chooseGlobalReset(accept){
  const [observed]=await Promise.all([
   p.waitForEvent('dialog').then(async dialog=>{
    const result={kind:dialog.type(),message:dialog.message()};
    if(accept&&result.kind==='confirm'&&result.message.includes('所有角色和群聊'))await dialog.accept();else await dialog.dismiss();
    return result;
   }),
   p.locator('#disableButton').tap()
  ]);
  assert.equal(observed.kind,'confirm');assert.match(observed.message,/所有角色和群聊/);assert.match(observed.message,/保留已保存的作品/);
  if(accept)await p.waitForFunction(()=>MaoBubbleStyle.resolve('global','')===null&&document.querySelector('#previewSurface')?.getAttribute('data-native-messages')==='true');
 }

 await p.goto(server.origin+'/theme-studio/workbench.html?area=overview');await p.locator('[data-select-area="chat"].object').tap();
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

 await p.locator('[data-tab="bubble"]').tap();
 const previewStyle=()=>p.evaluate(()=>{const pick=q=>{const s=getComputedStyle(document.querySelector(q));return{background:s.backgroundColor,color:s.color,radius:s.borderRadius,border:s.borderTopWidth,font:s.fontSize}};return{mine:pick('.mock-bubble-row.mine .mock-bubble'),partner:pick('.mock-bubble-row.partner .mock-bubble')}});
 // The user-approved editor now opens with all parameter groups folded.
 // Prove that state first, then exercise the real selected group as before.
 assert.equal(await p.locator('.field-folder[open]').count(),0,'new tab starts with all parameter folders folded');
 assert.equal(await p.locator('.edit-section-rail button[aria-pressed=true]').count(),0,'no group is selected before user interaction');
 const neutral=await p.evaluate(()=>['.studio','.editor-tabs','.edit-section-rail button','.actions .primary'].map(q=>getComputedStyle(document.querySelector(q)).backgroundColor));
 for(const color of neutral){const m=color.match(/\d+/g).map(Number);assert.equal(m[0],m[1],color);assert.equal(m[1],m[2],color);}
 await p.locator('#editSectionRail [data-section-target="我的气泡"]').tap();
 assert.equal(await p.locator('.field-folder[open]').count(),1);
 const activeColor=await p.locator('.edit-section-rail button[aria-pressed=true]').evaluate(e=>getComputedStyle(e).backgroundColor);
 const activeRGB=activeColor.match(/\d+/g).map(Number);assert.equal(activeRGB[0],activeRGB[1],activeColor);assert.equal(activeRGB[1],activeRGB[2],activeColor);
 const native=await previewStyle();assert.equal(await p.locator('#previewSurface').getAttribute('data-native-messages'),'true');
 for(const x of [native.mine,native.partner]){assert.equal(x.background,'rgba(0, 0, 0, 0)');assert.equal(x.border,'0px');assert.equal(x.radius,'0px');assert.equal(x.font,'14px');}
 assert.equal(native.mine.color,'rgb(102, 102, 102)');assert.equal(native.partner.color,'rgb(51, 51, 51)');
 assert.equal(await p.locator('#edit-myBubbleOpacity').inputValue(),'0');assert.equal(await p.locator('#edit-partnerBubbleOpacity').inputValue(),'0');
 if(process.env.WB_R7_SCREENSHOT){await p.locator('#notice.show').waitFor({state:'detached'});await p.screenshot({path:process.env.WB_R7_SCREENSHOT});}
 await p.locator('#applyButton').tap();assert.equal(await p.evaluate(()=>MaoBubbleStyle.resolve('global','')),null,'untouched native preview must not opt in');
 await p.locator('.mock-bubble-row.partner .mock-bubble').tap();await p.locator('.field-folder[open][data-section="对方气泡"]').waitFor();
 await p.locator('.mock-bubble-row.partner .mock-bubble-avatar').tap();
 assert.equal(await p.locator('.field-folder[open]').getAttribute('data-section'),'整体布局');
 assert.equal(await p.locator('#edit-avatarRadius').count(),1);
 await p.locator('#edit-avatarRadius').fill('8');
 assert.equal(await p.locator('.mock-bubble-avatar').first().evaluate(e=>getComputedStyle(e).borderRadius),'8%');
 assert.match((await previewStyle()).mine.background,/rgba\([^)]*, 0\)/);
 await p.locator('#editSectionRail [data-section-target="我的气泡"]').tap();
 await p.locator('#edit-myBubbleOpacity').fill('42');
 assert.match((await previewStyle()).mine.background,/0\.42/);
 assert.equal(await p.evaluate(()=>MaoBubbleStyle.resolve('global','')),null,'preview draft is not persisted');
 await p.locator('#applyButton').tap();assert.equal(await p.evaluate(()=>MaoBubbleStyle.resolve('global','').myBubbleOpacity),42);
 await p.reload();await p.locator('[data-tab="bubble"]').tap();assert.equal(await p.locator('#edit-myBubbleOpacity').inputValue(),'42');assert.match((await previewStyle()).mine.background,/0\.42/);
 const snapshot=()=>p.evaluate(()=>({
  applied:MaoBubbleStyle.resolve('global',''),
  entries:Object.fromEntries(Object.keys(localStorage).filter(k=>/^(?:beauty_|maomao_theme_|mao_theme_|chat_history_)/.test(k)).sort().map(k=>[k,localStorage.getItem(k)])),
  saved:window.MAOMAOThemeStudio.read().presets
 }));
 const kept=await snapshot(),beforeCancel=await previewStyle();
 await chooseGlobalReset(false);assert.deepEqual(await snapshot(),kept,'cancel must preserve styles, saved work and history');assert.deepEqual(await previewStyle(),beforeCancel);assert.equal(await p.locator('#previewSurface').getAttribute('data-native-messages'),'false');
 await chooseGlobalReset(true);assert.deepEqual((await snapshot()).saved,kept.saved,'restoring styles is not deleting saved works');assert.equal(await p.locator('#previewSurface').getAttribute('data-native-messages'),'true');assert.deepEqual(await previewStyle(),native);
 // Compare clean native editor with the actual R21 chat, then verify scoped
 // custom preview persists to the real rendered text bubble without touching messages.
 await p.evaluate(()=>{localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'r7-role',name:'合成测试',persona:'synthetic'}]));localStorage.setItem('chat_history_r7-role',JSON.stringify([{mid:'r7-in',role:'assistant',type:'text',text:'你看窗外，今天很安静。',time:1700000000000},{mid:'r7-out',role:'user',type:'text',text:'嗯，阳光刚刚好。',time:1700000001000}]))});
 const editorURL=p.url();await p.goto(server.origin+'/chat/v21/r21.html?chat=r7-role');
 await p.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='r7-role'&&document.querySelector('#chatStream .msg.me > [data-mao-text-bubble]')&&document.querySelector('#chatStream .msg.them > [data-mao-text-bubble]'));
 const actual=await p.evaluate(()=>{const pick=q=>{const s=getComputedStyle(document.querySelector(q));return{background:s.backgroundColor,color:s.color,radius:s.borderRadius,border:s.borderTopWidth,font:s.fontSize}};return{mine:pick('#chatStream .msg.me > [data-mao-text-bubble]'),partner:pick('#chatStream .msg.them > [data-mao-text-bubble]')}});
 assert.deepEqual(actual,native,'native preview must match actual signed R21 colors, fill, border, radius and font');
 await p.goto(editorURL);await p.locator('[data-tab="bubble"]').tap();
 await p.locator('#editSectionRail [data-section-target="我的气泡"]').tap();await p.locator('#edit-myBubbleOpacity').fill('42');await p.locator('#applyButton').tap();
 await p.goto(server.origin+'/chat/v21/r21.html?chat=r7-role');await p.waitForFunction(()=>document.querySelector('#p-chat[data-mao-bubble-custom]')&&document.querySelector('#chatStream .msg.me > [data-mao-text-bubble]'));
 assert.match(await p.locator('#chatStream .msg.me > [data-mao-text-bubble]').evaluate(e=>getComputedStyle(e).backgroundColor),/0\.42/);
 await p.goto(editorURL);await p.locator('[data-tab="bubble"]').tap();await chooseGlobalReset(true);assert.deepEqual(await previewStyle(),native);

 await p.locator('.wb-preview-float-toggle').tap();await p.locator('.wb-float-window #previewSurface').waitFor();await p.locator('.wb-preview-float-restore').tap();await p.locator('.preview-area #previewSurface').waitFor();
 await p.locator('a.back').tap();await p.waitForURL(u=>u.pathname==='/theme-studio/workbench.html');assert.equal(await p.locator('[data-area="chat"]').getAttribute('aria-pressed'),'true');
 await p.locator('[data-area="overview"]').tap();await p.locator('[data-workbench-panel="global-theme"]').tap();await p.locator('#themeClassicOption').waitFor();assert.equal(await p.locator('#wallpaperPreviewBox').isVisible(),false);
 await p.locator('#appBack').tap();await p.locator('[data-area="desktop"]').tap();await p.locator('[data-workbench-panel="desktop"]').tap();await p.locator('#wallpaperPreviewBox').waitFor();assert.equal(await p.locator('#themeClassicOption').isVisible(),false);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 console.log('PASS Workbench V2 direct editing, visual choice, actual save, real floating preview, independent appearance and return',apple?'WebKit':'Chromium');await c.close();
}finally{await browser.close();await server.close();}
