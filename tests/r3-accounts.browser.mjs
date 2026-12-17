import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
import fs from 'node:fs/promises';

const output = process.env.R3_OUT;
const server = await startPwaBuiltServer();
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
const page = await context.newPage();
const results = [], errors = [];
let account = 'MAO-SYNTHSCOPEA001';
const origin = server.origin;
page.setDefaultTimeout(3500);
page.on('pageerror', e => errors.push(e.name));
page.on('console', m => { if (m.type() === 'error') errors.push('console error'); });
await page.route('**/*', async route => {
  const url = new URL(route.request().url());
  if (url.origin !== origin) return route.abort();
  if (url.pathname === '/api/accounts/me') return route.fulfill({json:{ account:{id:account,role:'user',status:'active'} }});
  if (url.pathname.startsWith('/api/')) return route.fulfill({json:{ok:false}});
  if (!['/settings/settings.html','/index.html'].includes(url.pathname)) return route.continue();
  const response = await route.fetch();
  const injection = '<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';
  await route.fulfill({ response, body:(await response.text()).replace(/<head[^>]*>/i, head=>head+injection) });
});
const root = key => page.locator('.v9-shadow-host[data-v9-page="'+key+'"]');
async function enter(key) {
  await page.goto(origin+'/settings/settings.html',{waitUntil:'domcontentloaded',timeout:12000});
  await page.locator('.lp-item[data-idx="'+(Number(key)-1)+'"]').tap();
  await page.waitForFunction(k => !!document.querySelector('.v9-shadow-host[data-v9-page="'+k+'"]')?.shadowRoot, key);
  await page.waitForTimeout(600);
  return root(key);
}
const read = key => page.evaluate(k => localStorage.getItem(k), key);
async function run(name, fn) {
  try { await fn(); results.push('PASS '+name); }
  catch (e) { console.log(e.name, new URL(page.url()).pathname); results.push('FAIL '+name+' '+e.name+' '+e.stack.split('\n').find(l=>l.includes('r3-accounts.browser.mjs:'))?.split(':').slice(-2).join(':')); }
  console.log(results.at(-1));
}
async function shot(name) {
  if (output) await page.screenshot({path:output+'/'+name+'.png',mask:[page.locator('#apiSecret,#apiKey')]});
}
try {
  await run('02 profile selection and refresh', async () => {
    await enter('02');
    await page.evaluate(() => {
      const profiles = ['one','two'].map(id=>({id,baseUrl:'https://example.invalid/'+id,model:id}));
      localStorage.setItem('api_profiles_v1',JSON.stringify(profiles));
      localStorage.setItem('api_active_profile','two');
      localStorage.setItem('api_settings',JSON.stringify(profiles[1]));
    });
    const host = await enter('02');
    await host.locator('#modelName').fill('changed');
    await host.locator('#saveConfig').click();
    assert.deepEqual(JSON.parse(await read('api_profiles_v1')).map(x=>x.model),['one','changed']);
    await enter('02');
    assert.equal(await host.locator('#modelName').inputValue(),'changed');
  });
  await run('02 stale form must not overwrite another profile', async () => {
    const host = await enter('02');
    await host.locator('#modelName').fill('stale');
    const before = await read('api_profiles_v1');
    const mirror = await read('api_settings');
    await page.evaluate(()=>localStorage.setItem('api_active_profile','one'));
    await host.locator('#saveConfig').click();
    await shot('02-stale');
    assert.equal(await read('api_profiles_v1'),before);
    assert.equal(await read('api_settings'),mirror);
    assert.equal(await host.locator('#modelName').inputValue(),'stale');
    assert.match(await host.locator('#toast').textContent(),/方案已变化/);
  });
  await run('01 profile name reload', async () => {
    const host = await enter('01');
    await host.locator('#nameTrigger').click();
    await host.locator('#nameInput').fill('test-A');
    await host.locator('#nameInput').press('Enter');
    await page.waitForTimeout(450);
    await enter('01');
    assert.equal(JSON.parse(await read('myProfile')).name,'test-A');
    assert.match(await host.locator('#nameTrigger').innerText(),/test-A/);
    await shot('01-restored');
  });
  await run('03 TTS reload', async () => {
    const host = await enter('03');
    await host.locator('.model-pick[data-model="speech-01"]').evaluate(el=>el.click());
    await host.locator('#saveAll').evaluate(el=>el.click());
    await page.waitForTimeout(400);
    await enter('03');
    assert.equal(JSON.parse(await read('minimax_tts_config')).model,'speech-01');
    assert.equal(await host.locator('.model-pick.selected').getAttribute('data-model'),'speech-01');
  });
  await run('06 regex reload', async () => {
    const host = await enter('06');
    await host.locator('#addRuleButton').click();
    await host.locator('#ruleNameInput').fill('RuleFixture');
    await host.locator('#rulePatternInput').fill('sample');
    await host.locator('#ruleReplacementInput').fill('output');
    await host.locator('#ruleForm').evaluate(el=>el.requestSubmit());
    await page.waitForTimeout(350);
    await enter('06');
    assert.match(await read('regex_rules'),/RuleFixture/);
    assert.ok(await host.getByText('RuleFixture',{exact:true}).count());
  });
  await run('09 language reload', async () => {
    const host = await enter('09');
    await host.locator('#languageRow').click();
    await host.locator('#languageOptions button').filter({hasText:/english/i}).first().click();
    await page.waitForTimeout(450);
    await enter('09');
    assert.equal(await read('chat_reply_language'),'en');
    assert.match(await host.locator('#languageValue').innerText(),/English/i);
  });
  await run('04 contact master reload keeps role preferences', async()=>{
    await enter('04');
    await page.evaluate(()=>{
      localStorage.setItem('chat_proactive_contact_test','true');
      localStorage.setItem('cloud_devices',JSON.stringify({contact:true,push:false}));
    });
    const host=await enter('04');
    await host.locator('#contactSwitch').click();
    await host.locator('#saveSettings').click();
    await page.waitForTimeout(500);
    await enter('04');
    assert.equal(JSON.parse(await read('cloud_devices')).contact,false);
    assert.equal(await host.locator('#contactSwitch').getAttribute('aria-pressed'),'false');
    assert.equal(await read('chat_proactive_contact_test'),'true');
    await shot('04-restored');
  });
  await run('05 custom font and desktop wallpaper real consumption', async () => {
    const host = await enter('05');
    const png = await page.screenshot({clip:{x:0,y:0,width:32,height:32}});
    await host.locator('.wall-slot[data-slot="desktop"] input[type=file]').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});
    await page.waitForFunction(async()=>!!await window.MAOMAOWallpaperStore.getByKey('home_custom_wallpaper'));
    const fonts = 'node_modules/playwright-core/lib/vite/traceViewer';
    const name = (await fs.readdir(fonts)).find(s=>s.endsWith('.ttf'));
    await host.locator('#fontFile').setInputFiles(fonts+'/'+name);
    await page.waitForFunction(()=>!!localStorage.getItem('active_font_preset_id'));
    const active = await read('active_font_preset_id');
    await enter('05');
    assert.equal(await read('active_font_preset_id'),active);
    assert.ok(await page.evaluate(async()=>!!await window.MAOMAOWallpaperStore.getByKey('home_custom_wallpaper')));
    await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>getComputedStyle(document.documentElement).getPropertyValue('--desktop-bg-img').includes('url('));
    await page.waitForFunction(()=>getComputedStyle(document.body).fontFamily.includes('MAOMAOUserFont'));
    assert.ok(await page.evaluate(async()=>(await document.fonts.load('14px MAOMAOUserFont')).length>0));
  });
  await run('11 create, reload, cancel deletion', async()=>{
    const host=await enter('11');
    await host.locator('#emptyCreate').click();
    await host.locator('#libName').fill('R3 test');
    await host.locator('#createSave').click();
    await enter('11');
    const before=await read('sticker_libraries');
    assert.match(before,/R3 test/);
    await host.locator('#main button').last().click();
    await host.locator('#confirmDelete').waitFor();
    assert.equal(await read('sticker_libraries'),before);
    await shot('11-confirm');
    await host.locator('#confirmOverlay button:not(#confirmDelete)').first().evaluate(el=>el.click());
    await enter('11');
    assert.equal(await read('sticker_libraries'),before);
  });
  await run('12 module selection',async()=>{
    const host=await enter('12');
    await host.locator('#chooseModuleBtn').click();
    await host.locator('#moduleList button').last().click();
    await host.locator('#moduleList').waitFor({state:'hidden'});
    assert.ok(await host.locator('#selectedModuleName').innerText());
  });
  await run('13 scan and report',async()=>{
    const host=await enter('13');
    await host.locator('#rescanBtn').click();
    await host.locator('#copyBtn').click();
    await host.locator('#reportText').waitFor();
    assert.ok((await host.locator('#reportText').evaluate(el=>el.value||el.innerText)).length>10);
    await host.locator('#closeReport').click();
  });
  await run('same origin A-B-A isolation',async()=>{
    const snapshot = () => page.evaluate(()=>['myProfile','api_profiles_v1','api_settings','minimax_tts_config','regex_rules','chat_reply_language','active_font_preset_id','sticker_libraries'].map(k=>localStorage.getItem(k)));
    const hasWall = () => page.evaluate(async()=>!!await window.MAOMAOWallpaperStore.getByKey('home_custom_wallpaper'));
    assert.ok(await hasWall());
    const a = await snapshot();
    account='MAO-SYNTHSCOPEB001';
    await enter('02');
    const b = await snapshot();
    assert.equal(await hasWall(),false);
    assert.ok(a.every((v,i)=>v && v!==b[i]));
    await page.evaluate(()=>localStorage.setItem('myProfile',JSON.stringify({name:'B'})));
    account='MAO-SYNTHSCOPEA001';
    await enter('01');
    assert.deepEqual(await snapshot(),a);
    assert.ok(await hasWall());
  });
  console.log('errors',errors.length);
  if(output) await fs.writeFile(output+'/accounts.json',JSON.stringify({results,errors},null,2));
  assert.equal(results.filter(x=>x.startsWith('FAIL')).length+errors.length,0);
} finally { await browser.close(); await server.close(); }
