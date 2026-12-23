import assert from 'node:assert/strict';import {chromium,webkit,devices} from 'playwright';import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try{
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce',colorScheme:'light'});await ctx.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
const p=await ctx.newPage();p.setDefaultTimeout(15000);await p.goto(server.origin+'/settings/settings.html');await p.evaluate(()=>{localStorage.maomao_color_mode='dark';localStorage.custom_font_family='heiti';localStorage.maomao_chat_theme_preset='fixture';});
await p.locator('.lp-item[data-idx="4"]').tap();const root=p.locator('.v9-shadow-host[data-v9-page="05"]'),el=s=>root.locator(s);
await el('[data-open="scopePage"]').tap();const switches=el('#scopePage .scope-switch');assert.equal(await switches.count(),3);await switches.nth(1).tap();await el('#scopePage [data-save-close]').tap();
assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.maomao_color_scope_v1)),{global:true,chat:false,desktop:true});
const locations=[['/index.html','dark'],['/chat/v21/home.html','system'],['/settings/appearance.html','dark']];
for(const [path,mode] of locations){const q=await ctx.newPage();await q.goto(server.origin+path);await q.waitForFunction(m=>document.documentElement.getAttribute('data-mao-color-mode')===m,mode);assert.equal(await q.evaluate(()=>localStorage.custom_font_family),'heiti');assert.equal(await q.evaluate(()=>localStorage.maomao_chat_theme_preset),'fixture');await q.close();}
await el('[data-open="scopePage"]').tap();assert.equal(await switches.nth(1).getAttribute('aria-pressed'),'false');await switches.nth(2).tap();
// Inject a storage failure; the subpage must stay open and old scope survive.
await p.evaluate(()=>{const set=Storage.prototype.setItem;window.__restoreScopeSet=()=>Storage.prototype.setItem=set;Storage.prototype.setItem=function(k,v){if(k==='maomao_color_scope_v1')throw new DOMException('fixture','QuotaExceededError');return set.call(this,k,v)}});
await el('#scopePage [data-save-close]').tap();assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.maomao_color_scope_v1)),{global:true,chat:false,desktop:true});assert.equal(await el('#scopePage').getAttribute('aria-hidden'),'false');assert.match(await el('#toast').textContent(),/未保存/);
await p.evaluate(()=>__restoreScopeSet());await el('#scopePage [data-save-close]').tap();
assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.maomao_color_scope_v1)),{global:true,chat:false,desktop:false});
const desktop=await ctx.newPage();await desktop.goto(server.origin+'/index.html');await desktop.waitForFunction(()=>document.documentElement.getAttribute('data-mao-color-mode')==='system');
await el('[data-open="statusPage"]').tap();assert.ok(await el('#statusPage .switch').isDisabled());assert.equal(await el('#statusPage .switch-state').textContent(),'AUTO');await el('#statusPage [data-save-close]').tap();
await el('[data-open="scopePage"]').tap();await el('#previewPreset').tap();await p.waitForURL('**/theme-studio/workbench.html');assert.ok(await p.locator('[data-workbench-panel="chat-list"]').count());
console.log(apple?'webkit':'chromium','05 actual three category color scope consumer, failure/retry, custom unchanged, native safety always AUTO and live workbench link PASS');await ctx.close();
}finally{await browser.close();await server.close();}
