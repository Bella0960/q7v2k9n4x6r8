import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer();
const browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--no-proxy-server']}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 const calls=[];
 await ctx.route('**/*',async route=>{const url=route.request().url();if(url.startsWith(server.origin+'/'))return route.continue();if(!url.startsWith('https://fixture.invalid/'))return route.abort();if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Authorization,Content-Type'}});const payload=route.request().postDataJSON();calls.push({url,payload});if(url!=='https://fixture.invalid/v1/chat/completions')return route.fulfill({status:404,json:{error:{message:'missing route'}},headers:{'Access-Control-Allow-Origin':'*'}});return route.fulfill({status:200,json:{choices:[{message:{content:payload.stream?'我刚回来。':'好的。'},finish_reason:'stop'}]},headers:{'Access-Control-Allow-Origin':'*'}});});
 const p=await ctx.newPage();p.setDefaultTimeout(15000);
 await p.goto(server.origin+'/settings/settings.html');
 await p.evaluate(()=>{const fixture={id:'fixture',name:'fixture',provider:'custom',baseUrl:'https://fixture.invalid/v1',model:'mock',apiKey:'synthetic-fixture-only'};localStorage.setItem('api_profiles_v1',JSON.stringify([fixture]));localStorage.setItem('api_active_profile','fixture');localStorage.setItem('api_settings',JSON.stringify(fixture));localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'api-c',name:'沈一',persona:'PERSONA_MARK_1227 有事直接说，喜欢安静。',tone:'TONE_MARK_1227 简明、略冷淡，不用客套话。',createdAt:1}]));localStorage.setItem('chat_rp_protocol_','你是{{char}}，只以角色消息和{{user}}交流。');localStorage.setItem('chat_history_api-c','[]');});
 await p.locator('.lp-item[data-idx="1"]').tap();const host=p.locator('[data-v9-page="02"]');await host.locator('#genTestButton').waitFor();
 await host.locator('#baseUrl').fill('https://fixture.invalid/v1/models');await host.locator('#saveConfig').tap();
 await p.waitForFunction(()=>JSON.parse(localStorage.getItem('api_settings')).baseUrl==='https://fixture.invalid/v1/models');
 await host.locator('#genTestButton').tap();await p.waitForFunction(()=>/GENERATION OK/.test(document.querySelector('[data-v9-page="02"]').shadowRoot.getElementById('pingStatus').textContent));
 assert.equal(calls.length,1);assert.equal(calls[0].url,'https://fixture.invalid/v1/chat/completions');assert.equal(calls[0].payload.stream,false);
 await p.goto(server.origin+'/chat/v21/r21.html?id=api-c&type=role&name='+encodeURIComponent('沈一'));
 const msg=p.locator('#p-chat.active #messageInput');await msg.waitFor();await p.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='api-c');
 // Edit the currently open role from storage; actual generation must use the live new record, not opened old copy.
 await p.evaluate(()=>{const rows=JSON.parse(localStorage.getItem('ai_custom_characters'));rows[0].persona='PERSONA_FRESH_1227 刚下班，喜欢真实直言。';rows[0].tone='TONE_FRESH_1227 说话简短。';localStorage.setItem('ai_custom_characters',JSON.stringify(rows));});
 await msg.fill('你回来了吗？');await p.evaluate(()=>document.querySelector('#messageInput')?.closest('form')?.requestSubmit());
 await p.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_history_api-c')||'[]').some(m=>m.role==='assistant'&&m.text==='我刚回来。'));
 assert.equal(calls.length,2,'one diagnostic and exactly one actual chat request');assert.equal(calls[1].url,calls[0].url);assert.equal(calls[1].payload.stream,true);
 const system=calls[1].payload.messages.find(m=>m.role==='system').content;
 assert.match(system,/PERSONA_FRESH_1227/);assert.match(system,/TONE_FRESH_1227/);assert.doesNotMatch(system,/PERSONA_MARK_1227/);
 assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_api-c')).filter(m=>m.role==='user').length),1);
 await p.evaluate(()=>localStorage.setItem('chat_stream_api-c','0'));await msg.fill('再告诉我一遍');await p.evaluate(()=>document.querySelector('#messageInput')?.closest('form')?.requestSubmit());
 await p.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_history_api-c')||'[]').some(m=>m.role==='assistant'&&m.text==='好的。'));
 assert.equal(calls.length,3);assert.equal(calls[2].url,calls[0].url);assert.equal(calls[2].payload.stream,false);
 console.log(apple?'WPE':'Chromium','PASS saved endpoints with /models normalize identically; probe succeeds, real R21 sends one JSON compatibility request and persists one role reply; fresh persona/tone preserved under custom protocol');
 await ctx.close();
}finally{await browser.close();await server.close();}
