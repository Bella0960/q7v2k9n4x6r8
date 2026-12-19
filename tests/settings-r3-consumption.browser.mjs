import {chromium} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import assert from 'node:assert/strict';
const server=await startPwaBuiltServer(),browser=await chromium.launch();
try{
 const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
 p.setDefaultTimeout(5500);
 const errors=[],calls=[];
 p.on('pageerror',e=>errors.push(e.message.slice(0,100)));
 await p.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin!==server.origin)return r.abort();
   if(u.pathname.endsWith('/chat/completions')){
     calls.push(r.request().postDataJSON());
     return r.fulfill({json:{choices:[{message:{content:r.request().postDataJSON().messages.at(-1).content==='call-test'?'alpha [发起语音通话]':'alpha'}}]}});
   }
   return r.continue();
 });
 const settings=server.origin+'/settings/settings.html';
 await p.goto(settings);
 await p.evaluate(async origin=>{
   localStorage.ai_custom_characters=JSON.stringify([{id:'aa',name:'Demo',persona:'Persona archive test - personal biography',memory:'hidden-memory'}]);
   localStorage.chat_history_aa=JSON.stringify([{mid:'x',role:'user',type:'text',text:'test',time:Date.now()}]);
   localStorage.api_profiles_v1=JSON.stringify(['a','b'].map(id=>({id,model:'model-'+id,baseUrl:origin+'/v1',apiKey:'example-'+id})));
   localStorage.api_active_profile='a';
   localStorage.chat_stream_enabled='0';
   localStorage.chat_rp_protocol_='R3 global {{persona}} / {{memory}} / {{worldbook}}';
   localStorage.regex_rules=JSON.stringify([{enabled:true,pattern:'[',replacement:'bad'},{enabled:true,pattern:'alpha',replacement:'beta'}]);
   localStorage.maomao_color_mode='dark';
   localStorage.custom_font_family='heiti';
   localStorage.font_size_global='17';
   const mediaKey='sticker_media_sticker_r3';
   await MAOMAOWallpaperStore.saveStickerImage(mediaKey,document.createElement('canvas').toDataURL());
   localStorage.sticker_libraries=JSON.stringify([{id:'l',stickers:[{id:'sticker_r3',mediaKey,desc:'test'}]}]);
 },server.origin);
 async function run(name,fn){
   if(process.env.ONLY&&!process.env.ONLY.split(',').includes(name))return;
   try{await fn();console.log('PASS',name)}catch(e){console.log('FAIL',name,e.message.slice(0,185),e.stack.split('\n').find(l=>l.includes('.mjs:')));process.exitCode=1}
 }
 await run('profiles',async()=>{
   await p.locator('[data-idx="1"]').tap();
   await p.waitForTimeout(1150);
   const h=p.locator('[data-v9-page="02"]');
   await h.locator('#providerTrigger').tap();
   await h.locator('.holo-option').last().tap();
   await p.evaluate(()=>{const a=JSON.parse(localStorage.api_profiles_v1);a[1].model='changed';localStorage.api_profiles_v1=JSON.stringify(a)});
   await h.locator('#saveConfig').tap();
   assert.equal(await p.evaluate(()=>JSON.parse(localStorage.api_profiles_v1)[1].model),'changed');
 });
 await run('depth',async()=>{
   await p.goto(settings);
   await p.locator('.lp-item[data-idx="1"]').press('Shift+Enter');
   await p.locator('#holoOverlay .holo-item').first().tap();
   await p.locator('#sub-role-depth [data-depth-source="memory"]').tap();
   await p.locator('#roleDepthSave').tap();
   assert.ok(!await p.evaluate(()=>JSON.parse(localStorage['system-terminal-role-depth-preview']).sources.includes('memory')));
 });
 const chat=server.origin+'/chat/v21/r21.html?chat=aa';
 await run('reply',async()=>{
   await p.goto(chat);await p.waitForTimeout(1200);
   await p.evaluate(()=>MaoV21Chat.sendText('hello'));
   assert.ok(calls.length);
   if(!process.env.ONLY)assert.equal(calls[0].model,'changed');
   const prompt=calls[0].messages[0].content;
   assert.ok(prompt.includes('R3 global'));
   if(!process.env.ONLY)assert.ok(!prompt.includes('hidden-memory'));
   assert.equal(await p.evaluate(()=>JSON.parse(localStorage.chat_history_aa).at(-1).text),'beta');
 });
 await run('stickers',async()=>{
   await p.goto(chat);await p.waitForTimeout(1000);
   await p.evaluate(()=>window.chatStickerMenu());
   await p.waitForFunction(()=>document.querySelector('.chat-sticker-grid img[alt="test"]')?.naturalWidth>0);
   await p.locator('.chat-sticker-grid img[alt="test"]').tap();
   await p.waitForFunction(()=>JSON.parse(localStorage.chat_history_aa).at(-1).stickerId==='sticker_r3');
   await p.reload();
   await p.waitForFunction(()=>Array.from(document.querySelectorAll('#chatStream img.sticker-image')).some(i=>i.naturalWidth>0));
   assert.ok(!await p.evaluate(()=>localStorage.chat_history_aa.includes('data:image')));
 });
 await run('calls',async()=>{
   await p.goto(chat);
   await p.waitForTimeout(1000);
   await p.evaluate(()=>{
     localStorage.call_default_type='voice';
     localStorage.call_ai_initiate='true';
     localStorage.call_dnd='true';
     localStorage.call_ringtone='false';
     window.rings=0;
     SoundSystem.play=e=>{if(e==='call')window.rings++};
   });
   const send=()=>p.evaluate(()=>MaoV21Chat.sendText('call-test'));
   await send();
   assert.equal(await p.locator('.maomao-call-invite').count(),0);
   await p.evaluate(()=>localStorage.call_dnd='false');
   await send();
   const panel=p.locator('.maomao-call-invite');
   await panel.waitFor();
   assert.equal(await panel.getAttribute('aria-label'),'语音来电');
   assert.equal(await p.evaluate(()=>window.rings),0);
   await panel.locator('[data-invite-action="decline"]').tap();
   await p.evaluate(()=>{localStorage.call_default_type='video';localStorage.call_ringtone='true'});
   await send();
   await panel.waitFor();
   assert.equal(await panel.getAttribute('aria-label'),'视频来电');
   assert.ok(await p.evaluate(()=>window.rings)>0);
   await panel.locator('[data-invite-action="accept"]').tap();
   // 第五轮基线适配：当前正式通话入口按类型进入 video-call.html/voice-call.html（#callHangup）或 call-ui.html（#btnFullHangup）/call.html（#btnHangup）。
   await p.waitForFunction(() => /\/chat\/call\/(video-call|voice-call|call-ui|call)\.html$/.test(location.pathname), null, { timeout: 8000 });
   const callPath = new URL(p.url()).pathname;
   const hangSel = callPath.endsWith('/call-ui.html') ? '#btnFullHangup' : (callPath.endsWith('/call.html') ? '#btnHangup' : '#callHangup');
   await p.locator(hangSel).tap();
   await p.waitForFunction(() => /\/r21\.html$/.test(location.pathname), null, { timeout: 8000 });
   assert.equal(await p.evaluate(()=>JSON.parse(localStorage.chat_history_aa).at(-1).type),'call');
 });
 await run('appearance',async()=>{
   await p.goto(server.origin+'/chat/v21/home.html');
   await p.waitForTimeout(1200);
   const read=()=>p.evaluate(()=>{
     const el=document.querySelector('.conversation');
     return el && [getComputedStyle(el).backgroundColor,getComputedStyle(el.querySelector('.name')).fontFamily,getComputedStyle(el.querySelector('.name')).fontSize];
   });
   const dark=await read();console.log('list',dark);
   assert.equal(dark[0],'rgb(24, 24, 24)');
   assert.match(dark[1],/PingFang/);
   assert.ok(parseFloat(dark[2])>16);
   await p.evaluate(()=>localStorage.maomao_color_mode='light');await p.reload();
   await p.waitForTimeout(900);
   assert.equal((await read())[0],'rgb(247, 247, 247)');
 });
 assert.deepEqual(errors,[]);
}finally{await browser.close();await server.close()}
