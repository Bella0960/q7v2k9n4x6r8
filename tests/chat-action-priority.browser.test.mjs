import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

for(const [engineName,engine] of Object.entries({chromium,webkit}))test('R21 menu priority, actual action IDs and receipt copy: '+engineName,{timeout:150000},async()=>{
 const srv=await startPwaBuiltServer({root:process.env.DIST||'dist'});let browser;
 try{
  browser=await engine.launch({executablePath:engineName==='webkit'?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH});
  const ctx=await browser.newContext({...devices[engineName==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block'});let microphone=0;
  await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==srv.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-AAAAAAAAAAAA',role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch();return r.fulfill({response:res,body:(await res.text()).replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="MAO-AAAAAAAAAAAA"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>')});});
  await ctx.exposeBinding('testUnexpectedMic',()=>{microphone++;});await ctx.addInitScript(()=>{if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:()=>{window.testUnexpectedMic();return Promise.reject(new Error('not requested'));}});});
  const p=await ctx.newPage();p.setDefaultTimeout(11000);const base=srv.origin+'/chat/v21/r21.html';
  await p.goto(base);await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);
  await p.evaluate(()=>{localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'A',name:'测试角色',persona:'清楚直接'}]));localStorage.setItem('phone_groups',JSON.stringify([{id:'G',groupName:'测试群',members:[{id:'A',name:'测试角色'}],owner:'me'}]));});
  for(const [id,type] of [['A','role'],['G','group']]){
    await p.goto(base+'?chat='+id+'&type='+type);await p.waitForFunction(id=>MaoV21Chat.current()?.id===id&&document.querySelector('#p-chat.active'),id);
    const open=async()=>{await p.locator('#plusBtn').tap();await p.locator('#matrix.active').waitFor();};
    await p.locator('#messageInput').fill('原有草稿');await open();
    const primary=p.locator('#matrixGrid'), more=p.locator('#matrixExtra .folder').first();
    const keys=await primary.locator('button').evaluateAll(bs=>bs.map(b=>b.hasAttribute('data-main')?'m'+b.dataset.main:'x'+b.dataset.extra));
    assert.deepEqual(keys,['m0','x2','m1','x18','x15','m5','x0','m9','m6','m7','x5','x10']);
    assert.equal(await more.locator('[data-main="2"],[data-main="4"],[data-main="8"]').count(),3);
    assert.equal(await p.locator('#matrixExtra [data-extra="13"]').count(),type==='group'?1:0);
    const handlers=()=>p.locator('#matrix .matrix-grid button').evaluateAll(bs=>bs.map(b=>b.getAttribute('onclick')));
    const en=await handlers();await p.locator('#matrixLang').tap();
    assert.deepEqual(await handlers(),en);for(const [k,t] of [[2,'表情包'],[0,'转账'],[15,'朋友圈分享'],[18,'动态照片'],[5,'重玩'],[10,'继续聊天']])assert.match(await primary.locator('[data-extra="'+k+'"]').innerText(),new RegExp(t));
    assert.match(await primary.locator('[data-main="5"]').innerText(),/语音消息/);
    const ord=await p.locator('#matrix .matrix-grid button .idx').allTextContents();assert.deepEqual(ord,ord.map((_,i)=>String(i+1).padStart(2,'0')));
    const rc=await primary.locator('button').evaluateAll(bs=>bs.map(b=>{const r=b.getBoundingClientRect();return [r.x,r.y,r.width,r.height]}));for(let i=0;i<rc.length;i+=2){assert.ok(Math.abs(rc[i][1]-rc[i+1][1])<2&&rc[i+1][0]>rc[i][0]+rc[i][2]-1);assert.ok(rc[i][2]>=80&&rc[i][3]>=30);}
    for(const [k,expected] of [[2,/表情|STICKER/],[0,/虚拟余额/],[5,/重玩上一条回复/],[15,/MOMENTS|可分享动态|动态/]]){
      await primary.locator('[data-extra="'+k+'"]').tap();await p.locator('#overlay.active').waitFor();
      assert.match(await p.locator('#overlayContent').innerText(),expected);await p.evaluate(()=>closeOverlay());await open();
    }
    // The continue target is exercised without sending a real model request.
    await p.evaluate(()=>{window.__priorGen=window.v19GenerateReply;window.__continueTapped=0;window.v19GenerateReply=()=>{window.__continueTapped++;};});
    await primary.locator('[data-extra="10"]').tap();assert.equal(await p.evaluate(()=>window.__continueTapped),1);
    await p.evaluate(()=>{window.v19GenerateReply=window.__priorGen;});await open();
    await primary.locator('[data-main="5"]').tap();await p.locator('#r11VoiceForm').waitFor();
    assert.ok(await p.locator('#r11VoiceSeconds').isVisible());assert.ok(await p.locator('#r11VoiceText').isVisible());await p.evaluate(()=>closeOverlay());
    await open();await more.locator('.folder-head').tap();await more.locator('[data-extra="3"]').tap();await p.locator('#b1Transcript').fill('补充内容');
    await p.locator('[onclick="b1InsertTranscript()"]').tap();assert.equal(await p.locator('#messageInput').inputValue(),'原有草稿 补充内容');
    assert.ok(!(await p.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').some(m=>m.text?.includes('补充内容')),id)));
    await open();await primary.locator('[data-extra="18"]').tap();await p.locator('#chatLivePhotoPicker').waitFor();await p.evaluate(()=>closeOverlay());
    const vals=await p.evaluate(()=>['paid','pending','legacy'].map(st=>{takeoutDetail({mid:'synthetic',takeout:{shop:'测试店',items:[{name:'牛肉面',qty:1,price:22}],label:st==='paid'?'已代付':'测试',amount:'¥22.00',state:st,delivery:'30分钟'}},0);const content=document.querySelector('#overlayContent');const text=[content.innerText,content.querySelector('p.sub')?.textContent,!!content.querySelector('[data-mid]')];closeOverlay();return text;}));
    assert.match(vals[0][0],/牛肉面/);assert.match(vals[0][0],/22\.00/);assert.equal(vals[0][1],'30分钟');assert.equal(vals[0][2],false);assert.match(vals[1][1],/虚拟余额。 · 30分钟/);assert.equal(vals[1][2],true);assert.match(vals[2][1],/旧版转发记录，仅供查看。 · 30分钟/);
  }
  assert.equal(microphone,0,'neither action requests a microphone');
 }finally{await browser?.close();await srv.close();}
});
