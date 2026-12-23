// One-time real legacy/optimized renderer parity probe using exact predecessor build.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const prior=await startPwaBuiltServer({root:process.env.BASE_DIST||'../mao-batch12/dist'}),next=await startPwaBuiltServer();
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(![prior.origin,next.origin].includes(u.origin))return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});return r.continue();});
 await ctx.addInitScript(()=>{
  if(localStorage.getItem('__legacy_beauty_seed'))return;localStorage.setItem('__legacy_beauty_seed','1');
  localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'A',name:'角色甲',persona:'测试'}]));
  localStorage.setItem('v21_chat_settings_A',JSON.stringify({chatAvatar:true,textSnow:false}));
  localStorage.setItem('chat_history_A',JSON.stringify([{mid:'one',role:'assistant',type:'text',text:'旧配置测试',time:1700000000000},{mid:'two',role:'user',type:'text',text:'我的文字',time:1700000000001},{mid:'three',role:'assistant',type:'sticker',text:'未加载表情',time:1700000000002},{mid:'four',role:'assistant',type:'gift',gift:{name:'白花'},text:'白花',time:1700000000003}]));
  const vars={avatarSize:42,avatarRadius:16,bubbleGap:24,bubbleGapX:8,bubbleMaxWidth:72,bubblePadding:12,
  myBubbleBg:'#123456',myBubbleColor:'#FEDCBA',myBubbleOpacity:73,myBubbleRadiusTL:12,myBubbleRadiusTR:6,myBubbleRadiusBR:20,myBubbleRadiusBL:3,myBubblePadding:8,myBubbleFontSize:16,myBubbleFontFamily:'mono',myBubbleLineHeight:1.65,myBubbleBorderWidth:1,myBubbleBorderColor:'#597A91',myBubbleBorderStyle:'dashed',myBubbleShadowVisible:true,myBubbleShadowX:2,myBubbleShadowY:3,myBubbleShadowBlur:5,myBubbleShadowSpread:1,myBubbleShadowColor:'#333333',
  partnerBubbleBg:'#455566',partnerBubbleColor:'#DDEEFF',partnerBubbleOpacity:78,partnerBubbleRadiusTL:6,partnerBubbleRadiusTR:14,partnerBubbleRadiusBR:3,partnerBubbleRadiusBL:21,partnerBubblePadding:11,partnerBubbleFontSize:15,partnerBubbleFontFamily:'serif',partnerBubbleLineHeight:1.75,partnerBubbleBorderWidth:0.5,partnerBubbleBorderColor:'#668899',partnerBubbleBorderStyle:'dotted',partnerBubbleShadowVisible:false};
  localStorage.setItem('beauty_chat_global_v1',JSON.stringify({v:1,vars}));localStorage.setItem('beauty_chat_A',JSON.stringify({v:1,vars:{myBubbleOpacity:66,partnerBubblePadding:7,partnerBubbleRadiusTL:10}}));
 });
 async function run(origin){const p=await ctx.newPage();p.setDefaultTimeout(30000);await p.goto(origin+'/chat/v21/r21.html?chat=A&name='+encodeURIComponent('角色甲')+'&type=role');await p.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='A'&&document.querySelector('#chatStream .msg.me .msg-body')&&getComputedStyle(document.querySelector('#chatStream .msg.me .msg-body')).backgroundColor.includes('0.66'));const result=await p.evaluate(()=>{const get=(q,keys)=>Array.from(document.querySelectorAll(q)).map(n=>{const s=getComputedStyle(n);return Object.fromEntries(keys.map(k=>[k,s[k]]));});return {body:get('#chatStream .msg-body',['backgroundColor','color','borderRadius','padding','fontSize','fontFamily','lineHeight','borderWidth','borderColor','borderStyle','boxShadow']),row:get('#chatStream .msg',['maxWidth','marginLeft','marginRight']),avatar:get('#chatStream .chat-avatar-mini',['width','height','borderRadius']),stream:get('#chatStream',['gap']),gift:get('#chatStream .ticket',['backgroundColor','color','borderRadius','padding','fontSize'])};});assert.ok(result.body.length>=3,'normal and sticker fallback');assert.ok(result.avatar.length>=2);await p.close();return result;}
 const before=await run(prior.origin),after=await run(next.origin);assert.deepEqual(after,before,'every real effective old style remains identical, including sticker fallback and avatars');console.log('PASS exact old/new computed legacy body/row/avatar/stream/gift parity',apple?'WebKit':'Chromium');
 await ctx.close();
}finally{await browser.close();await next.close();await prior.close();}
