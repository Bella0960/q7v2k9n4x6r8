// THEME-STUDIO-001 real Chromium mobile smoke. Synthetic local HTTP origin; no private data/API.
import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer();
const origin=server.origin;
const url=origin+'/theme-studio/workbench.html?area=chat';
const account='MAO-TESTSTUDIO001';
let browser;
try{
  const engine=process.env.STUDIO_PROBE_ENGINE||'chromium';
  assert.ok(['chromium','webkit'].includes(engine));browser=await ({chromium,webkit})[engine].launch({headless:true});
  for(const width of [375,390,430]){
    const page=await browser.newPage({viewport:{width,height:812},isMobile:true,hasTouch:true,deviceScaleFactor:2,serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    page.setDefaultTimeout(9000);
    await page.route('**/*',async route=>{
      const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
      if(u.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});
      if(u.pathname.startsWith('/api/'))return route.fulfill({status:404,json:{ok:false}});
      if(route.request().resourceType()!=='document')return route.continue();
      const response=await route.fetch();
      return route.fulfill({response,body:(await response.text()).replace(/<head\b[^>]*>/i,head=>head+'<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>')});
    });
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.locator('[data-workbench-panel="chat-list"]:visible').first().click();
    await page.waitForURL(u=>u.pathname.endsWith('/theme-studio/theme-studio.html')&&u.searchParams.get('workbench')==='1');
    await page.locator('#editorFields input').first().waitFor({state:'attached'});
    assert.equal(await page.evaluate(()=>window.__MAO_ACCOUNT_SCOPE__?.ready),true);
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('#editorFields input').first().waitFor({state:'attached'});
    const dims=await page.evaluate(()=>{
      const app=document.querySelector('.studio'),stage=document.querySelector('.preview-surface');
      return {body:document.documentElement.scrollWidth,app:app.getBoundingClientRect().width,preview:stage.getBoundingClientRect().height};
    });
    assert.ok(dims.body<=width+2,'horizontal overflow at '+width+': '+JSON.stringify(dims));
    assert.ok(dims.preview>=165,'preview is hidden or collapsed at '+width);
    assert.equal(await page.locator('#mockList').isVisible(),true);
    await page.locator('[data-tab="detail"]').click();
    assert.equal(await page.locator('#mockDetail').isVisible(),true);
    const hdr=page.locator('#edit-headerBg'),section=hdr.locator('xpath=ancestor::details[1]');
    if(!await hdr.isVisible())await section.locator('summary').first().click();
    await hdr.fill('#ffffff');
    await page.locator('#applyButton').click();
    const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('maomao_theme_studio_v1')));
    assert.equal(saved.enabled.detail,true);assert.equal(saved.detail.headerBg.toUpperCase(),'#FFFFFF');
    await page.locator('#disableButton').click();
    const disabled=await page.evaluate(()=>JSON.parse(localStorage.getItem('maomao_theme_studio_v1')));
    assert.equal(disabled.enabled.detail,false);
    await page.locator('[data-tab="bubble"]').click();
    assert.equal(await page.locator('#mockDetail').isVisible(),true);
    assert.ok(await page.locator('#editorFields input').count()>=8);
    // The gallery preview is an inert reconstruction of the existing native chat home.
    await page.locator('[data-tab="list"]').click();
    assert.equal(await page.locator('#previewSwitch').isVisible(),false);
    assert.equal(await page.locator('#mockWechatHeader').isVisible(),false);
    assert.equal(await page.locator('#mockNativeHeader').isVisible(),true);
    assert.equal(await page.locator('.mock-archive-tabs').isVisible(),true);
    assert.equal(await page.locator('#mockCover').isVisible(),true);
    assert.equal(await page.locator('.mock-music-card,.mock-profile-avatar').count(),0,'removed legacy preview widgets are not faked');
    // A generated synthetic canvas image: no private user assets or photo fixtures.
    const imageData=await page.evaluate(()=>{
      const canvas=document.createElement('canvas');
      canvas.width=16;canvas.height=12;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#777777';ctx.fillRect(0,0,16,12);
      return canvas.toDataURL('image/png');
    });
    const buffer=Buffer.from(imageData.slice(imageData.indexOf(',')+1),'base64');
    if(!await page.locator('#imageSlots button').first().isVisible()) await page.locator('[data-section-target="@images"],[data-direct-edit="@images"]').first().click();
    await page.locator('#imageSlots .image-slot').first().locator('button').first().click();
    await page.locator('#imageFile').setInputFiles({name:'synthetic-qa.png',mimeType:'image/png',buffer});
    await page.waitForFunction(()=>
      getComputedStyle(document.querySelector('#mockCover')).backgroundImage.includes('blob:'),
      {timeout:15000});
    const storageBefore=await page.evaluate(()=>JSON.parse(localStorage.getItem('maomao_theme_studio_v1')));
    assert.equal(storageBefore.enabled.list,false,'image upload must remain a draft until Apply');
    await page.locator('#applyButton').click();
    const savedImage=await page.evaluate(()=>JSON.parse(localStorage.getItem('maomao_theme_studio_v1')));
    assert.equal(savedImage.enabled.list,true);
    assert.match(savedImage.list.coverImage,/^as_[A-Z2-7]{32}$/);
    assert.ok(!JSON.stringify(savedImage).includes('data:image'));
    // The archived .phone-mockup path intentionally opts out now. Verify the
    // actual account-scoped R34 home adapter rather than constructing fake DOM.
    await page.goto(origin+'/chat/v21/home.html',{waitUntil:'domcontentloaded'});
    await page.locator('#p-home.active #homeCover').waitFor();
    await page.waitForFunction(()=>document.documentElement.getAttribute('data-mao-live-studio-list')==='1'&&document.documentElement.getAttribute('data-ts-list-cover')==='1'&&getComputedStyle(document.querySelector('#p-home #homeCover')).backgroundImage.includes('blob:'));
    const applied=await page.evaluate(()=>({avatar:document.documentElement.style.getPropertyValue('--mao-studio-list-avatar-size'),expected:window.MAOMAOThemeStudio.read().list.avatarSize+'px'}));
    assert.equal(applied.avatar,'32px');assert.equal(applied.avatar,applied.expected);
    assert.equal(errors.length,0,'page JS errors at '+width+': '+errors.join('; '));
    await page.close();
    console.log('THEME_STUDIO_MOBILE_PASS '+width);
  }
}finally{
  if(browser)await browser.close();
  await server.close();
}
