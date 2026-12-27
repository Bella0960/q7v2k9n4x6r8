import {test} from 'node:test';import assert from 'node:assert/strict';import {chromium,webkit,devices} from 'playwright';import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
for(const [name,engine] of Object.entries({chromium,webkit}))test('R21 user-directed real image payload and grounded reply: '+name,{timeout:150000},async()=>{
 const srv=await startPwaBuiltServer({root:process.env.DIST||'dist'});let browser;
 try{browser=await engine.launch({executablePath:name==='chromium'?process.env.CHROMIUM_PATH:process.env.WEBKIT_PATH});const c=await browser.newContext({...devices[name==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
 const calls=[];let reject=false,account='MAO-AAAAAAAAAAAA',reply='湖面上有一座喷泉。\n[表情]\n[[MAOMAO_STICKER:1]]\n[角色思考:这片花圃很安静。]';
 await c.route('**/*',async r=>{const req=r.request(),u=new URL(req.url());
 if(u.hostname==='fixture.invalid'){const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST, OPTIONS'};if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});const body=req.postDataJSON();calls.push(body);if(reject)return r.fulfill({status:400,headers,body:'{"error":{"message":"image input unsupported"}}'});
 return body.stream?r.fulfill({headers:{...headers,'Content-Type':'text/event-stream'},body:'data: '+JSON.stringify({choices:[{delta:{content:reply}}]})+'\n\ndata: [DONE]\n\n'}):r.fulfill({headers,json:{choices:[{message:{content:reply,reasoning_content:'PRIVATE-DO-NOT-RENDER'}}]}});}
 if(u.origin!==srv.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch();return r.fulfill({response:res,body:(await res.text()).replace(/<head\b[^>]*>/i,h=>h+'<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>')});});
 const p=await c.newPage();p.setDefaultTimeout(12000);const base=srv.origin+'/chat/v21/r21.html';
 const seed=async()=>{await p.goto(base);await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);await p.evaluate(()=>{
  const profile={id:'pic',provider:'custom',baseUrl:'https://fixture.invalid/v1',apiKey:'test-placeholder',model:'fixture-multimodal',stream:false,maxTokens:320,fallbackModels:['undesired-fallback']};
  localStorage.setItem('api_settings',JSON.stringify(profile));localStorage.setItem('api_profiles_v1',JSON.stringify([profile]));localStorage.setItem('api_active_profile',profile.id);
  localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'A',name:'甲',persona:'言简意赅。'},{id:'B',name:'乙',persona:'温和。'}]));localStorage.setItem('phone_groups',JSON.stringify([{id:'G',name:'群',groupName:'群',type:'group',ownerId:'__user',userMembership:'joined',settings:{autoTalkEnabled:false},members:[{id:'A',name:'甲',type:'character'}]}]));
  localStorage.setItem('v21_chat_settings_A',JSON.stringify({roleThoughtDisplay:true,bubbleMode:'自动',autoChat:false,stickerScope:'全部表情'}));
  let canvas=document.createElement('canvas');canvas.width=96;canvas.height=72;const b=canvas.getContext('2d');b.fillStyle='#cbdde5';b.fillRect(0,0,96,72);b.fillStyle='#557f71';b.fillRect(0,46,96,26);b.fillStyle='#c09aa5';b.fillRect(44,16,8,34);b.fillRect(30,44,36,8);const fountain=canvas.toDataURL();
  b.fillStyle='#242424';b.fillRect(1,2,6,8);const sticker=canvas.toDataURL();sessionStorage.testPic=fountain;sessionStorage.testSticker=sticker;localStorage.setItem('sticker_libraries',JSON.stringify([{id:'lib',name:'合成图库',stickers:[{id:'sticker_one',desc:'轻轻点头',img:sticker}]}]));
 });};
 const enter=async(id='A',type='role')=>{await p.goto(base+'?chat='+id+'&type='+type);await p.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id&&document.querySelector('#p-chat.active'),id);};
 const rows=id=>p.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]'),id);
 const text=t=>p.evaluate(t=>MaoV21Chat.sendText(t),t);const parts=b=>b.messages.flatMap(m=>Array.isArray(m.content)?m.content.filter(k=>k.type==='image_url'):[]);
 async function upload(id){const prior=(await rows(id)).filter(m=>m.type==='image').length;await p.locator('#plusBtn').click();const f=p.waitForEvent('filechooser');await p.locator('#matrixGrid [onclick="matrixAction(0)"]').click();const image=Buffer.from(await p.evaluate(()=>sessionStorage.testPic.split(',')[1]),'base64');await(await f).setFiles({name:'fountain.png',mimeType:'image/png',buffer:image});await p.waitForFunction(({id,prior})=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').filter(m=>m.type==='image'&&m.photoAssetId).length>prior,{id,prior});}
 await seed();await enter();await upload('A');const ref=(await rows('A')).find(m=>m.type==='image');const photo=await p.evaluate(id=>MaoV21Chat.mediaDataUrl(id),ref.photoAssetId);
 let n=calls.length;await text('你看到我发你的照片了吗？');assert.equal(calls.length,n+1);assert.equal(parts(calls.at(-1)).length,1,'real API body must contain actual pixels, not just [图片]');assert.equal(parts(calls.at(-1))[0].image_url.url,photo);assert.equal(calls.at(-1).model,'fixture-multimodal');assert.match(calls.at(-1).messages[0].content,/不等于用户本人/);
 const after=await rows('A');assert.equal(after.filter(m=>m.role==='assistant'&&m.type==='sticker'&&m.stickerId==='sticker_one').length,1);assert.doesNotMatch(after.filter(m=>m.role==='assistant'&&(!m.type||m.type==='text')).map(m=>m.text).join(''),/\[表情\]|PRIVATE-DO-NOT-RENDER|MAOMAO_STICKER/);
 const details=p.locator('#chatStream .mao-role-thought').first();await details.waitFor();assert.equal(await details.getAttribute('open'),null);assert.equal(await details.locator('summary').evaluate(el=>getComputedStyle(el).listStyleType),'none');await details.locator('summary').click();assert.match(await details.innerText(),/很安静/);assert.equal(await details.locator('p').evaluate(e=>getComputedStyle(e).borderLeftWidth),'0px');
 await p.reload();await p.waitForFunction(()=>MaoV21Chat.current()?.id==='A');assert.equal((await rows('A')).filter(m=>m.stickerId==='sticker_one').length,1);
 reply='好的。';await text('晚饭吃什么？');assert.equal(parts(calls.at(-1)).length,0,'do not keep retransmitting private pictures');
 await text('刚才我发给你的照片里有什么？');assert.equal(parts(calls.at(-1))[0].image_url.url,photo,'explicit historical reference uses own image');
 await upload('A');await upload('A');await text('看看刚发的两张照片。');assert.equal(parts(calls.at(-1)).length,2);
 await text('不要看我刚发的照片。');assert.equal(parts(calls.at(-1)).length,0);
 await enter('B');await text('看看我刚发的照片');assert.equal(parts(calls.at(-1)).length,0);assert.match(calls.at(-1).messages[0].content,/无可读照片/);
 // A copied foreign media ID cannot authorize export without its own account+chat+message reference.
 await p.evaluate(other=>{const a=JSON.parse(localStorage.getItem('chat_history_B')||'[]');a.push({role:'user',type:'image',mid:'foreign',time:Date.now(),photoAssetId:other});localStorage.setItem('chat_history_B',JSON.stringify(a));},ref.photoAssetId);
 n=calls.length;const blocked=await text('看看这张图片');assert.equal(calls.length,n);assert.equal(blocked.code,'CHAT_PHOTO_UNAVAILABLE');
 await enter('A');await upload('A');reject=true;n=calls.length;const denied=await text('这张照片里有什么？');reject=false;assert.equal(calls.length,n+1,'no silent image fallback or second request');assert.equal(denied.code,'CHAT_PHOTO_REJECTED');
 // Disable the assigned library without deleting existing real stickers; no made-up action or visible placeholder.
 await p.evaluate(()=>{RoleStickerLibrary.assignPack('lib',[]);});reply='我在。\n[表情]\n[[MAOMAO_STICKER:1]]';
 const stBefore=(await rows('A')).filter(m=>m.type==='sticker').length;await text('在吗？');assert.equal((await rows('A')).filter(m=>m.type==='sticker').length,stBefore);assert.equal((await rows('A')).at(-1).text,'我在。');
 await enter('G','group');await upload('G');reply='水池旁有花。';await text('你看到我发的照片了吗');assert.equal(parts(calls.at(-1)).length,1,'group uses only its own uploaded image');
 await enter('A');await upload('A');await p.evaluate(()=>{window.MAOMAOPromptDiagnostic={isEnabled:()=>true,beforeSend:async()=>{MaoV21Chat.open({id:'B',type:'role',name:'乙'});}};});
 n=calls.length;await text('请看这张照片');assert.equal(calls.length,n,'role switch before dispatch revokes photo');
 account='MAO-BBBBBBBBBBBB';await seed();await enter('A');reply='请再发给我看看。';await text('你看到我发的照片了吗？');assert.equal(parts(calls.at(-1)).length,0);
 await c.close();console.log(name,'actual wire, original image bytes, single/multi, old turn, fresh and absent photos, role/account boundaries, unsupported model, no fallback, real sticker, reflection and reload');
 }finally{await browser?.close();await srv.close();}
});
