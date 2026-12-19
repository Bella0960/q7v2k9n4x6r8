import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer(), browser=await chromium.launch();
try {
  const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  const errors=[],requests=[];
  p.setDefaultTimeout(5000);
  p.on('pageerror',e=>{errors.push(e.message);console.log('PAGE',e.message.slice(0,95))});
  await p.route('**/*',r=>{
    const url=r.request().url();
    if(url.endsWith('/chat/completions')){
      requests.push(r.request().postDataJSON());
      return r.fulfill({json:{choices:[{message:{content:'R3 test'}}]}});
    }
    return url.startsWith(server.origin+'/')?r.continue():r.abort();
  });
  const url=server.origin+'/settings/settings.html';
  await p.goto(url);
  await p.evaluate(origin=>{
    localStorage.ai_custom_characters=JSON.stringify([{id:'r3',name:'测试角色',persona:'test'}]);
    const rows=['A','B'].map((id,i)=>({id,name:id,baseUrl:origin+'/v1',apiKey:'synthetic',model:'test-'+id,maxTokens:1024*(i+1),memoryCount:2}));
    localStorage.api_profiles_v1=JSON.stringify(rows);
    localStorage.api_active_profile='A';
    localStorage.api_settings=JSON.stringify(rows[0]);
  },server.origin);
  async function enter(n){
    await p.goto(url);
    await p.locator('.lp-item[data-idx="'+(n-1)+'"]').tap();
    await p.waitForTimeout(1200);
    return p.locator('[data-v9-page="'+String(n).padStart(2,'0')+'"]');
  }
  const run=async(name,fn)=>{
    if(process.env.ONLY&&!process.env.ONLY.split(',').includes(name))return;
    try{await fn();console.log('PASS',name)}catch(e){console.log('FAIL',name,e.message.slice(0,220),e.stack.split('\n').filter(l=>l.includes('.mjs:')).slice(0,2));process.exitCode=1}
  };
  await run('sections',async()=>{
    for(const [idx,count] of [[1,5],[2,1],[3,1],[4,5],[7,1],[8,3],[9,1],[11,2],[12,1]]){
      await p.locator('.lp-item[data-idx="'+idx+'"]').press('Shift+Enter');
      assert.equal(await p.locator('#holoOverlay.active .holo-item').count(),count);
      if(idx===11){
        await p.locator('#holoOverlay .holo-item').first().click();
        assert.equal(await p.locator('#backupModuleSelect option').count(),16);
        await p.locator('#sub-module-backup [data-sub-back]').click();
      } else await p.keyboard.press('Escape');
    }
  });
  await run('02',async()=>{
    const h=await enter(2);
    await h.locator('#providerTrigger').tap();
    await h.locator('.holo-option').last().tap();
    await h.locator('#tokenUp').tap();
    await h.locator('#saveConfig').tap();
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.api_settings).maxTokens),2304);
    assert.equal(await p.evaluate(()=>localStorage.api_active_profile),'B');
  });
  await run('03',async()=>{
    const h=await enter(3);
    await h.locator('#openBindings').tap();
    await h.locator('#bindingsList input').first().fill('voice-test');
    await h.locator('#saveBindings').tap();
    assert.equal(await p.evaluate(()=>localStorage.chat_voice_id_r3),'voice-test');
  });
  await run('07',async()=>{
    const h=await enter(7);
    await h.locator('#protocolText').fill('R3-PROTOCOL-TEST');
    await h.locator('#saveButton').tap();
    assert.equal(await p.evaluate(()=>localStorage.chat_rp_protocol_),'R3-PROTOCOL-TEST');
  });
  await run('11',async()=>{
    let h=await enter(11);
    await h.locator('#addBtn').tap();
    await h.locator('#libName').fill('test');
    await h.locator('#createSave').tap();
    if(await h.locator('.library-row').count())await h.locator('.library-row .row-actions button').first().tap();
    await h.locator('#addBtn').tap();
    await h.locator('[data-close="methodOverlay"]').tap();
    await h.locator('#addBtn').tap();
    await h.locator('#chooseLocal').tap();
    const png=await p.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
    await h.locator('#fileInput').setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await h.locator('#batchDesc').fill('test');
    await h.locator('#batchNext').tap();
    await p.waitForFunction(()=>JSON.parse(localStorage.sticker_libraries)[0].stickers.length);
    assert.ok(await p.evaluate(async()=>{const st=JSON.parse(localStorage.sticker_libraries)[0].stickers[0];return !st.img && !!await MAOMAOWallpaperStore.getByKey(st.mediaKey)}));
    h=await enter(11);
    await h.locator('.library-row .row-actions button').first().tap();
    await p.waitForFunction(()=>document.querySelector('[data-v9-page="11"]').shadowRoot.querySelector('.sticker-grid img')?.naturalWidth>0);
    await h.locator('.sticker-remove').tap();
    await h.locator('#confirmDelete').tap();
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.sticker_libraries)[0].stickers.length),0);
  });
  await run('chat',async()=>{
    await p.evaluate(async()=>{
      localStorage.chat_reply_language_r3='en';
      localStorage.chat_stream_enabled='0';
      localStorage.chat_history_r3=JSON.stringify([1,2,3].map(i=>({mid:'x'+i,time:Date.now(),role:'user',text:'old'+i,type:'text'})));
      localStorage.beauty_chat_global_v1=JSON.stringify({vars:{chatBg:'idb-image:beauty_chat_bg_global'}});
      await MAOMAOWallpaperStore.saveByKey('beauty_chat_bg_global',document.createElement('canvas').toDataURL());
    });
    await p.goto(server.origin+'/chat/v21/r21.html?chat=r3');
    await p.waitForTimeout(1500);
    assert.ok(await p.locator('#p-chat').evaluate(e=>e.style.backgroundImage.includes('data:image')));
    console.log('PASS wallpaper');
    const result=await p.evaluate(async()=>{const r=await MaoV21Chat.sendText('test');return [r.ok,r.code]});
    assert.ok(requests.length,JSON.stringify(result));
    // 第五轮 P0-09：外语回复会自动追加一条中文译文请求；这里断言聊天生成请求本身的流式/语言设置。
    const req=requests.find(r=>Array.isArray(r.messages)&&r.messages.some(m=>String(m.content||'').includes('old1')))||requests[0];
    assert.equal(req.stream,false);
    assert.match(req.messages[0].content,/英语/);
    assert.ok(req.messages.length<=3);
    assert.ok(await p.evaluate(()=>JSON.parse(localStorage.chat_history_r3).some(m=>m.text==='R3 test')));
  });
  assert.deepEqual(errors,[]);
}finally{await browser.close();await server.close()}
