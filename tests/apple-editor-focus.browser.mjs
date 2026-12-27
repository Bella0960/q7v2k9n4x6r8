import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',engine=apple?webkit:chromium,b=await engine.launch({executablePath:apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH});
const state=f=>f.evaluate(e=>({size:getComputedStyle(e).fontSize,inline:e.style.getPropertyValue('font-size'),priority:e.style.getPropertyPriority('font-size'),family:getComputedStyle(e).fontFamily}));
try{
 for(const dir of [process.env.BASE,'dist'].filter(Boolean)){
 const expected=dir==='dist'&&apple?'16px':'12px',s=await startPwaBuiltServer({root:dir});
 const c=await b.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});const p=await c.newPage();p.setDefaultTimeout(15000);
 try{
  await c.route('**/*',r=>new URL(r.request().url()).origin===s.origin?r.continue():r.abort());
  await c.addInitScript(()=>{localStorage.ai_custom_characters=JSON.stringify([{id:'A',name:'甲'}]);localStorage.chat_history_A=JSON.stringify([{id:'m',role:'user',text:'合成测试'}]);});
  await p.goto(s.origin+'/chat/v21/r21.html?chat=A&type=role&name=A');await p.waitForFunction(()=>window.MaoV21Chat?.current?.()?.id==='A');
  const input=p.locator('#messageInput');await input.evaluate(e=>e.style.setProperty('font-size','12px','important'));const before=await state(input);
  const htmlFont=()=>p.evaluate(()=>[getComputedStyle(document.documentElement).fontSize,document.querySelector('meta[name="viewport"]').content]);
  const root=await htmlFont();await input.tap();assert.equal((await state(input)).size,expected);await input.fill('合成草稿');assert.equal(await input.inputValue(),'合成草稿');assert.equal((await state(input)).family,before.family);
  assert.deepEqual(await htmlFont(),root);await input.blur();assert.deepEqual(await state(input),before);
  if(dir==='dist'){
   await input.evaluate(e=>e.style.setProperty('font-size','24px'));await input.tap();assert.equal((await state(input)).size,'24px');await input.blur();assert.equal((await state(input)).inline,'24px');
   await input.evaluate(e=>e.style.setProperty('font-size','12px'));await input.tap();await input.evaluate(e=>e.style.setProperty('font-size','20px'));await input.blur();assert.equal((await state(input)).size,'20px');
   await input.evaluate(e=>{e.style.setProperty('font-size','12px');e.readOnly=true;e.focus()});assert.equal((await state(input)).size,'12px');await input.evaluate(e=>{e.blur();e.readOnly=false;e.setAttribute('inputmode','none');e.focus()});assert.equal((await state(input)).size,'12px');
   await input.evaluate(e=>{e.blur();e.removeAttribute('inputmode')});
   const gesture=(mode)=>input.evaluate((e,m)=>{function send(t,x){e.dispatchEvent(new PointerEvent(t,{bubbles:true,composed:true,pointerId:5,pointerType:'touch',isPrimary:true,clientX:x,clientY:90}));}send('pointerdown',80);if(m==='cancel')send('pointercancel',80);send('pointerup',m==='drag'?110:80);},mode);
   for(const m of ['drag','cancel']){await gesture(m);assert.equal((await state(input)).size,'12px');}await gesture('tap');assert.equal((await state(input)).size,expected);await p.waitForTimeout(550);assert.equal((await state(input)).size,'12px');
   const ce=await p.evaluateHandle(()=>{const wrapper=document.createElement('div');wrapper.style.fontSize='12px';const e=document.createElement('div');e.contentEditable='true';e.textContent='初稿';wrapper.appendChild(e);document.body.appendChild(wrapper);e.focus();return e;});
   assert.equal(await ce.evaluate(e=>getComputedStyle(e).fontSize),expected);await ce.evaluate(e=>e.blur());assert.equal(await ce.evaluate(e=>e.style.getPropertyValue('font-size')),'');
   await p.goto(s.origin+'/settings/settings.html');await p.locator('.lp-item[data-idx="1"]').tap();
   const key=p.locator('[data-v9-page="02"]').locator('#apiSecret');await key.waitFor();await key.evaluate(e=>e.style.setProperty('font-size','12px','important'));const ks=await state(key);await key.tap();assert.equal((await state(key)).size,expected);await key.fill('synthetic-only');await key.blur();assert.deepEqual(await state(key),ks);assert.equal(await key.inputValue(),'synthetic-only');
  }
  console.log(JSON.stringify({engine:engine.name(),root:dir,editing:expected,restored:before.size,realChat:true,settingsShadow:dir==='dist'}));
 }finally{await c.close();await s.close();}
 }
}finally{await b.close();}
