import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const server=await startPwaBuiltServer();
const browser=await chromium.launch();
const folder=process.env.R3_OUT;
const requests=[], errors=[];
const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
page.setDefaultTimeout(4500);
const id='MAO-SYNTHSCOPEA001';
let securityOffline=false,offline=false;
await page.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.testCopy=value;}}});
});
page.on('pageerror',e=>errors.push(e.name));
page.on('console',m=>{if(m.type()==='error')errors.push('console error')});
await page.route('**/*',async r=>{
  const url=new URL(r.request().url());
  if(url.origin!==server.origin)return r.abort();
  if(!url.pathname.startsWith('/api/'))return r.continue();
  const path=url.pathname.replace('/api/accounts/','');
  requests.push(path);
  const fail=offline||(securityOffline&&path==='security');
  const data=path==='me'?{account:{id,username:'测试用户',qqEmail:'fixture@example.invalid',qqEmailVerified:true}}:
    path==='security'?{currentSessionId:'cur',devices:['20','10','3','4'].map(i=>({id:i,label:'设备 '+i})),sessions:[{id:'cur'},{id:'test-old'}]}:
    {changed:true};
  await r.fulfill({json:fail?{ok:false,error:{message:'offline'}}:{ok:true,...data},status:fail?503:200});
});
const host=page.locator('[data-v9-page="01"]');
const el=s=>host.locator(s);
async function enter(){
  await page.goto(server.origin+'/settings/settings.html',{waitUntil:'domcontentloaded',timeout:15000});
  await page.locator('.lp-item[data-idx="0"]').tap();
  await el('#nameTrigger').waitFor();
  await page.waitForTimeout(1000);
}
async function shot(name){if(folder)await page.screenshot({path:folder+'/01-'+name+'.png'})}
async function form(trigger,kind){
  await el(trigger).tap();
  await el('#'+kind+'Form').waitFor();
  await page.waitForTimeout(420);
  const box=await el('.glass-panel').boundingBox();
  assert.ok(Math.abs(box.x+box.width/2-page.viewportSize().width/2)<2 && Math.abs(box.y+box.height/2-422)<2,JSON.stringify(box));
}
try {
  await enter();
  await shot('after');
  assert.equal(await el('#nameTrigger').textContent(),'测试用户');
  assert.equal(await el('.identity-id').textContent(),'MAO ID: '+id);
  await el('.identity-id').tap();
  assert.equal(await page.evaluate(()=>window.testCopy),id);
  assert.equal(await el('.score-number').textContent(),'—');
  assert.equal(await el('#deviceList .revoke').count(),5);
  assert.equal(await el('#deviceList .revoke').first().getAttribute('data-account-id'),'20');
  console.log('PASS account ID, name, device/session list');
  await form('#nameTrigger','name');
  await shot('after-form');
  await el('#nameInput').fill('取消测试');
  await el('#nameForm [data-cancel]').tap();
  assert.equal(await el('#nameTrigger').textContent(),'测试用户');
  await form('#nameTrigger','name');
  await el('#nameInput').fill('本机昵称');
  await page.evaluate(()=>{
    const orig=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){if(k==='myProfile')throw new Error('offline');return orig.call(this,k,v)};
    window.restoreTestStorage=()=>{Storage.prototype.setItem=orig};
  });
  await el('#nameForm [type=submit]').tap();
  assert.match(await el('#nameForm .form-error').textContent(),/未保存/);
  assert.equal(await el('#nameTrigger').textContent(),'测试用户');
  await page.evaluate(()=>window.restoreTestStorage());
  await el('#nameForm [type=submit]').tap();
  await page.waitForTimeout(350);
  const png=await page.screenshot({clip:{x:0,y:0,width:32,height:32}});
  await el('#avatarInput').setInputFiles({name:'local.png',mimeType:'image/png',buffer:png});
  await page.waitForFunction(()=>!!JSON.parse(localStorage.getItem('myProfile')||'{}').avatar);
  await enter();
  assert.equal(await el('#nameTrigger').textContent(),'本机昵称');
  assert.ok(await el('#avatarButton').evaluate(b=>b.style.backgroundImage.includes('data:image/jpeg')));
  console.log('PASS cancel, failed write, retry, avatar/name reload');
  const email=await el('#emailValue').textContent();
  assert.ok(email.includes('***')&&!email.includes('fixture'));
  await form('#emailRow','email');
  await el('#emailInput').fill('another@example.invalid');
  await el('#emailForm [type=submit]').tap();
  assert.match(await el('#emailForm .form-error').textContent(),/不支持/);
  assert.equal(await el('#emailValue').textContent(),email);
  await shot('email');
  await el('#emailForm [data-cancel]').tap();
  await form('#passwordRow','password');
  await el('#passwordForm [type=submit]').tap();
  assert.ok(await el('#passwordForm .form-error').textContent());
  assert.ok(!requests.includes('password/change'));
  await shot('password');
  for(const selector of ['#oldPassword','#newPassword','#confirmPassword'])await el(selector).fill(selector==='#oldPassword'?'synthetic-old':'synthetic-change');
  await el('#passwordForm [type=submit]').tap();
  await el('#passwordForm').waitFor({state:'hidden'});
  assert.equal(requests.filter(p=>p==='password/change').length,1);
  console.log('PASS email blocked and password validation + mock submit');
  for(const [kind,target] of [['device','devices/20/revoke'],['session','sessions/test-old/revoke']]){
    const button=el('#deviceList [data-kind="'+kind+'"]').first();
    await button.tap();
    assert.ok(!requests.includes(target));
    await button.tap();
    await page.waitForTimeout(350);
    assert.equal(requests.filter(p=>p===target).length,1);
  }
  await el('#logoutButton').tap();
  assert.ok(!requests.includes('logout'));
  await el('#logoutButton').tap();
  await page.waitForTimeout(320);
  assert.equal(requests.filter(p=>p==='logout').length,1);
  await page.waitForURL('**/account/index.html');
  console.log('PASS two-step device/session revoke + logout');
  assert.deepEqual(errors,[]);
  securityOffline=true;
  await enter();
  assert.equal(await el('.identity-id').textContent(),'MAO ID: '+id);
  assert.equal(await el('.revoke').count(),0);
  offline=true;
  await page.evaluate(()=>localStorage.setItem('myProfile','{invalid'));
  await enter();
  assert.doesNotMatch(await el('.page').innerText(),/Una\.|004-891|99\.8|una\*\*\*|VERIFIED/);
  await form('#nameTrigger','name');
  await el('#nameInput').fill('不要覆盖');
  await el('#nameForm [type=submit]').tap();
  assert.equal(await page.evaluate(()=>localStorage.getItem('myProfile')),'{invalid');
  assert.match(await el('#nameForm .form-error').textContent(),/未保存/);
  console.log('PASS partial outage, unavailable account and invalid storage retained');
} finally {
  if(folder)await fs.writeFile(folder+'/account-check.json',JSON.stringify({requests,errors},null,2));
  await browser.close();await server.close();
}
