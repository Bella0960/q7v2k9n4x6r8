import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const apple = process.env.ENGINE === 'webkit';
// Explicit independent coverage for installed font URL schemes. The default
// still exercises a real upload and never silently falls back on failure.
const fontUrlMode = process.env.FONT_URL_QA === '1';
const server = await startPwaBuiltServer({ root: process.env.DIST || 'dist' });
const account = { id: 'MAO-FONTFIXTURE01', role: 'user', status: 'active' };
const existingFixture = readFileSync(new URL('./font-import-safety.browser.mjs', import.meta.url), 'utf8');
const bytes = existingFixture.match(/name:'audit-triangle\.ttf'[^\n]*?Buffer\.from\('([A-Za-z\d+/=]+)','base64'\)/)?.[1];
assert.ok(bytes, 'existing synthetic TTF fixture');
const font = { name: 'audit-global-triangle.ttf', mimeType: 'font/ttf', buffer: Buffer.from(bytes, 'base64') };
const profile = await mkdtemp(join(tmpdir(), 'mao-font-navigation-'));
let context;

try {
  // An ephemeral WPE context rejects IDB Blob writes even on a blank page.
  // Use normal durable storage like an ordinary phone browser profile.
  const options = { ...devices[apple ? 'iPhone 13' : 'Pixel 7'], serviceWorkers: 'block' };
  context = apple
    ? await webkit.launchPersistentContext(profile, { ...options, executablePath: process.env.WEBKIT_PATH })
    : await chromium.launchPersistentContext(profile, { ...options, executablePath: process.env.CHROMIUM_PATH });
  let cacheDelay=0,cacheRequests=0;
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== server.origin) return route.abort();
    if (url.pathname === '/api/accounts/me') return route.fulfill({ json: { ok: true, account } });
    if(cacheDelay&&url.pathname.startsWith('/__maomao_fonts/')){
      cacheRequests++;assert.ok(url.pathname.includes('/'+account.id+'/'),'font cache URL must remain account-qualified');
      await new Promise(resolve=>setTimeout(resolve,cacheDelay));
      try{return await route.fulfill({status:200,contentType:'font/ttf',body:font.buffer});}catch(_){}return;
    }
    if (url.pathname === '/synthetic-font-fixture.ttf') {
      return route.fulfill({ status: 200, contentType: 'font/ttf', body: font.buffer });
    }
    if (route.request().resourceType() !== 'document') return route.continue();
    const res = await route.fetch();
    const accountTags = '<meta name="mao-account-id" content="' + account.id + '">' +
      '<meta name="mao-account-role" content="user"><script src="/account/account-scope.js?v=2"></script>' +
      '<script src="/shared/js/mao-account-scope.js?v=4&mao_rev=' + server.release + '"></script>';
    const html = (await res.text()).replace(/<head\b[^>]*>/i, head => head + accountTags);
    return route.fulfill({ response: res, body: html });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const settings = '/settings/settings.html?page=05&sub=font-manager';
  const open = route => page.goto(server.origin + route, { waitUntil: 'domcontentloaded' });
  const active = () => page.evaluate(() => localStorage.getItem('active_font_preset_id'));
  async function awaitFont(selector) {
    await page.waitForFunction(() => {
      const face = Array.from(document.fonts).find(f => f.family.includes('MAOMAOUserFont'));
      return face?.status === 'loaded';
    });
    const target = page.locator(selector).first();
    await target.waitFor({ state: 'attached' });
    assert.match(await target.evaluate(node => getComputedStyle(node).fontFamily), /MAOMAOUserFont/i);
  }
  await open(settings);
  assert.equal(await page.evaluate(() => window.__MAO_ACCOUNT_SCOPE__?.accountId), account.id);
  assert.equal(await active(), null);
  assert.equal(await page.locator('#maomao-global-custom-font-style').count(), 0);
  if (fontUrlMode) {
    await open('/settings/font-settings.html');
    await page.locator('#fontUrlInput').fill(server.origin + '/synthetic-font-fixture.ttf');
    await page.locator('#fontSchemeName').fill('Synthetic font URL preset');
    await page.locator('#saveFontPresetBtn').click();
    await page.locator('#fontHint').filter({ hasText: '已保存并应用' }).waitFor();
    await open(settings);
  } else {
    const input = page.locator('#fontFile.hidden-file');
    await input.waitFor({ state: 'attached' });
    await page.waitForFunction(() => window.__V9_MOUNT__?.mounted.includes('05'));
    await input.setInputFiles(font);
    await page.getByText(/自定义字体已启用/).last().waitFor();
  }
  const fontId = await active();
  assert.ok(fontId);
  await awaitFont('body');
  await page.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(await active(), fontId);
  await awaitFont('body');

  await open('/index.html');
  await awaitFont('body');
  await page.evaluate(() => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'font-probe', name: '字体样本' }]));
    localStorage.setItem('chat_history_font-probe', JSON.stringify([
      { mid: 'font-1', role: 'assistant', type: 'text', text: '字体样本 A', time: Date.now() - 1000 }
    ]));
  });
  await open('/chat/v21/r21.html?chat=font-probe&type=role');
  await awaitFont('#p-chat.active .msg-body');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await awaitFont('#p-chat.active .msg-body');
  await open('/wallet/finance.html');
  await awaitFont('body');
  assert.equal(await active(), fontId);
  // The current approved range reaches 24. Real font-only app content, not
  // just the settings label, must consume an account-scoped saved scale.
  await open(settings);
  const sizeRange=page.locator('#fontsPage.active #fontSize');
  await sizeRange.fill('24');await sizeRange.dispatchEvent('input');
  const sample=page.locator('#fontsPage.active #fontPreviewEn');
  assert.equal(await sample.evaluate(e=>getComputedStyle(e).fontSize),'24px');
  await awaitFont('#fontsPage.active #fontPreviewEn');
  await page.locator('#fontsPage [data-save-close]').tap();
  assert.equal(await page.evaluate(()=>localStorage.getItem('font_size_global')),'24');
  assert.equal(await active(),fontId,'size changes preserve uploaded face');

  await open('/chat/v21/r21.html?chat=font-probe&type=role');
  await awaitFont('#p-chat.active .msg-body');
  const size = await page.locator('#p-chat.active .msg-body').first().evaluate(el => ({scale:getComputedStyle(document.documentElement).getPropertyValue('--global-font-scale').trim(),px:parseFloat(getComputedStyle(el).fontSize)}));
  assert.equal(size.scale, '1.714');
  assert.ok(size.px > 20, 'real default chat message text must increase, got '+size.px);

  // Actual first frame on a newly navigated desktop: sample text-visible
  // frames before the face has loaded. The paint hold must never persist.
  // Deterministically delay only the actual persisted selected-font record's
  // success callback, not the page or font-loader itself. This reproduces a
  // valid slow IDB response while all other desktop/storage work is live.
  await page.addInitScript(({fontId,slowMs})=>{
    const delay=Number(new URLSearchParams(location.search).get('fontRaceDelay')||0);
    window.__fontDelayedCallbacks=0;
    if(!delay)return;
    const get=IDBObjectStore.prototype.get,onsuccess=Object.getOwnPropertyDescriptor(IDBRequest.prototype,'onsuccess');
    if(!onsuccess?.set||!onsuccess.get)throw Error('IDB callback delay fixture unsupported');
    IDBObjectStore.prototype.get=function(...args){
      const req=get.apply(this,args);
      if(this.name==='presets'&&String(this.transaction.db.name).includes('maomao-font-presets')&&args[0]===fontId){
        let userHandler;
        Object.defineProperty(req,'onsuccess',{configurable:true,get(){return userHandler;},set(handler){
          userHandler=handler;onsuccess.set.call(this,typeof handler==='function'?function(event){
            window.__fontDelayedCallbacks++; setTimeout(()=>handler.call(this,event),delay===1?slowMs:delay);
          }:handler);
        }});
      }
      return req;
    };
  },{fontId,slowMs:Number(process.env.FONT_RACE_DELAY_MS||650)});
  await page.addInitScript(()=>{
    window.__fontFirstFrames=[];
    const step=()=>{const el=document.querySelector('.app-tile .app-name');
      if(el&&document.body){const style=getComputedStyle(el),face=Array.from(document.fonts).find(f=>f.family.includes('MAOMAOUserFont'));
        window.__fontFirstFrames.push({t:performance.now(),visible:style.visibility==='visible'&&getComputedStyle(document.body).visibility==='visible',family:style.fontFamily,face:face?.status||'missing',fill:style.webkitTextFillColor,bodyVisible:getComputedStyle(document.body).visibility==='visible'});}
      if(performance.now()<3600&&window.__fontFirstFrames.length<220)requestAnimationFrame(step);
    };requestAnimationFrame(step);
  });
  await open('/index.html?fontRaceDelay=1'); await awaitFont('.app-tile .app-name');
  assert.ok(await page.evaluate(()=>window.__fontDelayedCallbacks>0),'actual persisted font callback delay was exercised');
  await page.waitForFunction(()=>window.__fontFirstFrames.some(f=>f.visible&&f.face==='loaded'));
  const paint = await page.evaluate(()=>({frames:window.__fontFirstFrames,pending:document.documentElement.hasAttribute('data-mao-font-pending'),display:Array.from(document.fonts).find(f=>f.family.includes('MAOMAOUserFont'))?.display}));
  assert.equal(paint.pending,false);
  assert.equal(paint.display,'block');
  assert.ok(!paint.frames.some(f=>f.visible&&!f.family.includes('MAOMAOUserFont')), 'first-paint default-font frame: '+JSON.stringify(paint.frames));
  assert.ok(!paint.frames.some(f=>f.visible&&f.face!=='loaded'), 'visible text must use decoded face, not pending glyphs: '+JSON.stringify(paint.frames));
  assert.ok(paint.frames.some(f=>f.bodyVisible&&!f.visible), 'slow selected font should leave app shell visible while label glyph waits');
  console.log('Desktop sampled first visible loaded-font frame:',paint.frames.find(f=>f.visible&&f.face==='loaded')?.t,'ms (local simulation, not physical phone)');
  // Exercise real FontFace network decoding with a delayed cache-resource
  // route. SW interception itself is a local synthetic fixture here; existing
  // SW security tests independently cover the real account authorization path.
  if(!fontUrlMode){
    await page.addInitScript(()=>{if(new URLSearchParams(location.search).has('fontCacheDelay')&&navigator.serviceWorker){
      Object.defineProperty(navigator.serviceWorker,'controller',{configurable:true,value:{postMessage(){}}});
    }});
    cacheDelay=1100;
    await open('/index.html?fontCacheDelay=1');await awaitFont('.app-tile .app-name');
    assert.ok(cacheRequests>0,'delayed account-qualified cache resource needs actual browser request');
    await page.waitForFunction(()=>window.__fontFirstFrames.some(f=>f.visible&&f.face==='loaded'));
    const cachePaint=await page.evaluate(()=>window.__fontFirstFrames);
    assert.ok(!cachePaint.some(f=>f.visible&&(!f.family.includes('MAOMAOUserFont')||f.face!=='loaded')),'cache fallback must never display default or undecoded label: '+JSON.stringify(cachePaint));
    cacheDelay=0;
  }
  // Exceed the hard deadline. Keep the shell/control hit target available,
  // reveal stable local default text without a late font flip, and preserve
  // the chosen preset so the next normal navigation restores it.
  await open('/index.html?fontRaceDelay=2600');
  await page.waitForFunction(()=>window.__fontDelayedCallbacks>0);
  const pending=await page.evaluate(()=>{const tile=document.querySelector('#dockBar [data-drag="app_chat"]'),r=tile.getBoundingClientRect();return {pending:document.documentElement.hasAttribute('data-mao-font-pending'),body:getComputedStyle(document.body).visibility,hit:tile.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),fill:getComputedStyle(tile.querySelector('.app-name')).webkitTextFillColor,accessible:tile.title};});
  assert.equal(pending.pending,true);assert.equal(pending.body,'visible');assert.equal(pending.hit,true);assert.match(pending.fill,/rgba\(0, 0, 0, 0\)|transparent/);assert.ok(pending.accessible);
  await page.waitForFunction(()=>!document.documentElement.hasAttribute('data-mao-font-pending'));
  assert.equal(await page.locator('#maomao-global-custom-font-style').count(),0);
  assert.equal(await active(),fontId);
  await page.waitForTimeout(1800);
  assert.equal(await page.locator('#maomao-global-custom-font-style').count(),0,'late actual IDB callback must not reapply the font after source deadline');
  assert.equal(await active(),fontId);
  await open('/index.html');await awaitFont('.app-tile .app-name');
  // A genuinely trusted app tap works while the slow font's text gate is
  // pending; pointer navigation is not made to wait for the 1.5s deadline.
  await open('/index.html?fontRaceDelay=2600');
  const hit=await page.waitForFunction(()=>{const tile=document.querySelector('#dockBar [data-drag="app_chat"]');if(!tile)return null;const r=tile.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return document.documentElement.hasAttribute('data-mao-font-pending')&&tile.contains(document.elementFromPoint(x,y))?{x,y}:null;});
  const point=await hit.jsonValue(),tapStart=Date.now();await page.touchscreen.tap(point.x,point.y);await page.waitForURL('**/chat/v21/home.html');
  console.log('Pending-font actual app tap to navigation:',Date.now()-tapStart,'ms (local)');


  await open('/inspect-phone/phone.html?id=font-probe');
  await awaitFont('#homeOwner');
  await page.locator('#lock').tap();
  await page.locator('#appLayer.open').waitFor();
  const grant=page.locator('[data-action="grant"]'); if(await grant.count())await grant.tap();
  const start=page.locator('[data-action="start"]');
  if(await start.count()){await page.locator('[data-action="all"]').tap();await start.tap();}
  else{const close=page.locator('[data-action="close"]'); if(await close.count())await close.tap();}
  await page.locator('#appLayer.open').waitFor({state:'hidden'});
  await page.locator('[data-app="notes"]').tap();
  await awaitFont('.native-surface .nv-app');
  const nativeFont=await page.locator('.native-surface .nv-app').first().evaluate(node=>getComputedStyle(node).fontFamily);
  assert.match(nativeFont,/MAOMAOUserFont/i);
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--global-font-scale').trim()),'1.714');
  // Missing/corrupt selected font cannot leave the app invisible; the source
  // preference remains recoverable instead of being silently overwritten.
  await page.evaluate(()=>localStorage.setItem('active_font_preset_id','missing-font-fixture'));
  await open('/index.html');
  await page.waitForFunction(()=>!document.documentElement.hasAttribute('data-mao-font-pending')&&getComputedStyle(document.body).visibility==='visible');
  assert.equal(await active(),'missing-font-fixture');
  await page.evaluate(id=>localStorage.setItem('active_font_preset_id',id),fontId);
  console.log('PASS ordinary account: ' + (fontUrlMode ? 'font URL preset → Settings 05' : 'Settings 05 font upload') +
    ' → reload → desktop → R21 real chat body → wallet on ' + (apple ? 'iPhone WebKit' : 'Android Chromium'));
} finally {
  try {
    if (context) await context.close();
  } finally {
    await server.close();
    await rm(profile, { recursive: true, force: true });
  }
}
