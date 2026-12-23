import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer(),browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const A={id:'A',name:'Fixture A',baseUrl:'https://a.example.test/v1',apiKey:'fixture-a',model:'model-a',memoryCount:20};
const B={...A,id:'B',name:'Fixture B',apiKey:'fixture-b',memoryCount:80};
try {
const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
await ctx.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
const p=await ctx.newPage();p.setDefaultTimeout(12000);await p.goto(server.origin+'/settings/settings.html');
await p.evaluate(([a,b])=>{localStorage.api_profiles_v1=JSON.stringify([a,b]);localStorage.api_active_profile=a.id;localStorage.api_settings=JSON.stringify(a);localStorage.chat_experience_settings=JSON.stringify({memory:20,stream:true,haptics:true});},[A,B]);
await p.locator('.lp-item[data-idx="8"]').tap();const root=p.locator('.v9-shadow-host[data-v9-page="09"]'),el=s=>root.locator(s);await el('#memoryTrack').waitFor();assert.equal(await el('#memoryNumber').textContent(),'20');
const select=async row=>p.evaluate(r=>{localStorage.api_active_profile=r.id;localStorage.api_settings=JSON.stringify(r);},row);
const read=()=>p.evaluate(()=>({rows:JSON.parse(localStorage.api_profiles_v1),active:localStorage.api_active_profile,mirror:JSON.parse(localStorage.api_settings),exp:JSON.parse(localStorage.chat_experience_settings),stream:localStorage.chat_stream_enabled}));
await select(B);const old=await read();
// Opening a submenu, no changed field, must not write any settings.
await el('#languageRow').tap();await el('[data-close-glass]').first().evaluate(e=>e.click());assert.deepEqual(await read(),old);
// A direct stale memory keyboard edit is rejected and reloads current profile.
await el('#memoryTrack').press('ArrowRight');assert.deepEqual(await read(),old);assert.equal(await el('#memoryNumber').textContent(),'80');
// Now the user is editing the real profile B, A remains unchanged.
await el('#memoryTrack').press('ArrowLeft');let v=await read();assert.equal(v.rows[0].memoryCount,20);assert.equal(v.rows[1].memoryCount,79);assert.equal(v.mirror.memoryCount,79);
// Stale page unrelated toggle must not carry old memory, even after switch.
await select(A);await el('#streamState').tap();v=await read();assert.equal(v.rows[0].memoryCount,20);assert.equal(v.rows[1].memoryCount,79);assert.equal(v.mirror.memoryCount,20);assert.equal(v.stream,'0');assert.equal(await el('#memoryNumber').textContent(),'20');
// Failure after first write must roll back profile and mirror.
await p.evaluate(()=>{const old=Storage.prototype.setItem;window.restoreFixtureSet=()=>{Storage.prototype.setItem=old};let failed=false;Storage.prototype.setItem=function(k,v){if(k==='api_settings'&&!failed){failed=true;throw new DOMException('fixture','QuotaExceededError')}return old.call(this,k,v)}});let before=await read();await el('#memoryTrack').press('ArrowRight');assert.deepEqual(await read(),before);await p.evaluate(()=>restoreFixtureSet());assert.equal(await el('#memoryNumber').textContent(),'20');
// Real touch changes only selected memory.
const bounds=await el('#memoryTrack').boundingBox();await p.touchscreen.tap(bounds.x+bounds.width*.5,bounds.y+bounds.height/2);v=await read();assert.ok(v.mirror.memoryCount>=40&&v.mirror.memoryCount<=45);assert.equal(v.rows[1].memoryCount,79);
console.log(apple?'webkit':'chromium','actual 09 stale memory, unrelated toggle, rollback, real touch, separate profile PASS');await ctx.close();
}finally{await browser.close();await server.close();}
