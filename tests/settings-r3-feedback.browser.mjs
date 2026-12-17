import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const server=await startPwaBuiltServer(),browser=await chromium.launch();
try{
 const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
 p.setDefaultTimeout(6000);
 const errors=[];
 p.on('pageerror',e=>errors.push(e.name));
 await p.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.pathname==='/v1/t2a_v2') return r.fulfill({status:503,json:{},headers:{'Access-Control-Allow-Origin':'*'}});
   if(u.pathname==='/v1/chat/completions')return r.fulfill({contentType:'text/event-stream',body:'data: {"choices":[{"delta":{"content":"SSE-R3"}}]}\n\ndata: [DONE]\n\n'});
   return u.origin===server.origin?r.continue():r.abort();
 });
 await p.goto(server.origin+'/settings/settings.html');
 await p.evaluate(origin=>{
   localStorage.ai_custom_characters=JSON.stringify([{id:'r3',name:'Demo',persona:'test'}]);
   localStorage.chat_voice_id_r3='voice-example';
   localStorage.minimax_tts_config=JSON.stringify({apiKey:'example',groupId:'group',model:'speech-01',enabled:true});
   localStorage.chat_history_r3=JSON.stringify([{role:'assistant',type:'text',text:'TEST',mid:'example',time:Date.now()}]);
   localStorage.api_settings=JSON.stringify({model:'demo',apiKey:'example',baseUrl:origin+'/v1'});
   localStorage.chat_longpress_r3='quote';
   localStorage.chat_stream_r3='1';
   localStorage.chat_stream_enabled='0';
   localStorage.chat_haptics_r3='0';
 },server.origin);
 if(!process.env.CHAT_ONLY){
   await p.locator('.lp-item[data-idx="2"]').tap();
   await p.waitForTimeout(1500);
   const h=p.locator('[data-v9-page="03"]');
   assert.match(await h.locator('.preview-foot small').innerText(),/发送至 MiniMax/);
   await h.locator('#powerToggle').tap();
   assert.equal(await p.evaluate(()=>JSON.parse(localStorage.minimax_tts_config).enabled),false);
   await h.locator('#powerToggle').tap();
   assert.equal(await p.evaluate(()=>JSON.parse(localStorage.minimax_tts_config).enabled),true);
   if(process.env.POWER_ONLY){console.log('PASS voice power and disclosure')}
   if(!process.env.POWER_ONLY){
   await h.locator('#previewText').fill('demo');
   const sent=p.waitForRequest(r=>r.url().includes('t2a_v2') && r.method()==='POST').catch(()=>null);
   await h.locator('#previewButton').tap();
   assert.equal((await sent).postDataJSON().voice_setting.voice_id,'voice-example');
   await h.locator('#toast').filter({hasText:'试听失败'}).waitFor();
   console.log('PASS TTS request and unavailable response');
   }
 }
 if(!process.env.POWER_ONLY){
 await p.goto(server.origin+'/chat/v21/r21.html?chat=r3');
 await p.waitForTimeout(1300);
 const result=await p.evaluate(async()=>{
   const sounds=[];
   SoundSystem.play=event=>sounds.push(event);
   const r=await MaoV21Chat.sendText('example');
   return [r.ok,r.code,sounds,MAOMAOHaptics.isEnabled(),JSON.parse(localStorage.chat_history_r3).at(-1).text==='SSE-R3'];
 });
 console.log('feedback',result);
 assert.deepEqual(result.slice(2),[['send','receive'],false,true]);
 const action=await p.evaluate(()=>{
   let clicked;
   window.messageAction=(i,a)=>{clicked=a};
   const s=window.__MAO_V21_R21_STATE__;
   window.messageMenu(s.messages[s.contact].findIndex(m=>m.text==='TEST'));
   return clicked;
 });
 assert.equal(action,1);
 console.log('PASS role-specific stream, quote, haptics and sound dispatch');
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();await server.close()}
