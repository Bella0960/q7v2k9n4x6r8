// Ported Stage 11 browser regression suite. Run with STAGE11_BASE and optional STAGE11_OUT / STAGE11_BROWSER.
import { chromium } from 'playwright';
const BASE=process.env.STAGE11_BASE||'http://127.0.0.1:4188', EXE=process.env.STAGE11_BROWSER||undefined;
const results=[];function check(name,ok,detail){results.push({name,ok:!!ok,detail});console.log((ok?'PASS ':'FAIL ')+name+(ok?'':' :: '+JSON.stringify(detail).slice(0,500)));}
const browser=await chromium.launch({headless:true,...(EXE?{executablePath:EXE}:{})});
const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
const SEED={
 ai_custom_characters:JSON.stringify([{id:'r1',name:'林晚',persona:'插画师',tone:'自然',replyBubbleMode:'single',createdAt:1}]),
 myProfile:JSON.stringify({nickname:'阿毛'}),phone_worldbooks:'[]',chat_worldbooks_r1:'[]',phone_groups:'[]',chat_history_r1:'[]'
};
await ctx.addInitScript(seed=>{if(localStorage.getItem('__musicseed'))return;localStorage.setItem('__musicseed','1');for(const[k,v]of Object.entries(seed))localStorage.setItem(k,v);},SEED);
const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept().catch(()=>{}));
const hist=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_r1')||'[]'));
const invites=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('music_listen_invites_v1')||'[]'));
async function waitFor(fn,t=9000){const end=Date.now()+t;while(Date.now()<end){const v=await fn();if(v)return v;await new Promise(r=>setTimeout(r,150));}return null;}
try{
 await p.goto(BASE+'/chat/chat/chat-detail.html?id=r1',{waitUntil:'domcontentloaded'});await p.waitForSelector('#chat-input');await p.waitForTimeout(1500);
 await p.locator('#plus-action-btn').click();await p.waitForTimeout(400);
 const musicBtn=p.locator('#archiveV19Matrix [data-archive-action="music-app"]');
 check('V19 加号矩阵音乐入口可见',await musicBtn.isVisible()&&!(await musicBtn.isDisabled()),null);
 await musicBtn.click();await p.waitForTimeout(1500);
 check('从聊天进入音乐页携带角色上下文',p.url().includes('/music/music.html')&&p.url().includes('from=chat')&&p.url().includes('roleId=r1'),p.url());
 // open full screen and menu
 await p.waitForTimeout(600);
 if(!(await p.locator('#npOverlay.show').count())){await p.locator('.mini-player').click().catch(()=>{});await p.waitForTimeout(500);}
 const menuTrigger=p.locator('#npOverlay .navbar .icon-btn').nth(1);
 await menuTrigger.click();await p.waitForTimeout(250);
 await p.locator('#npMenu div').filter({hasText:'导入本地音乐'}).click();await p.waitForTimeout(350);
 const selected=await p.locator('#musicInviteRoleSelect').inputValue();
 check('音乐页邀请角色自动选中当前聊天角色',selected==='r1',selected);
 await p.locator('#importSheet button').filter({hasText:'邀请角色一起听'}).click();
 const back=await waitFor(async()=>p.url().includes('/chat/chat/chat-detail.html?id=r1')&&!p.url().includes('musicInvite'),7000);
 check('发送邀请后返回聊天并清理一次性参数',!!back,p.url());
 await p.waitForTimeout(1200);
 const msg=await waitFor(async()=>(await hist()).find(m=>m.type==='music_invite'||String(m.text||'').includes('一起听歌')),5000);
 const inv=await invites();
 check('一起听歌邀请写入聊天记录',!!msg&&String(msg.text).includes('一起听歌'),msg);
 check('邀请记录更新为已送达并关联消息',Array.isArray(inv)&&inv.length===1&&inv[0].delivered===true&&inv[0].status==='delivered'&&inv[0].messageId===msg?.mid,inv);
 check('聊天页显示一起听歌消息',(await p.locator('#chat-messages').innerText()).includes('一起听歌'),await p.locator('#chat-messages').innerText());
 await p.reload({waitUntil:'domcontentloaded'});await p.waitForTimeout(1400);
 check('刷新后一起听歌消息仍从聊天记录恢复',(await p.locator('#chat-messages').innerText()).includes('一起听歌'),await p.locator('#chat-messages').innerText());
 const before=(await hist()).length;
 await p.goto(BASE+'/chat/chat/chat-detail.html?id=r1&musicInvite=missing-id',{waitUntil:'domcontentloaded'});await p.waitForTimeout(1200);
 check('无效邀请参数不写入消息且页面可正常打开',(await hist()).length===before&&await p.locator('#chat-input').count()===1,{len:(await hist()).length});
 check('一起听歌无 pageerror',errs.filter(e=>!/favicon/.test(e)).length===0,errs.slice(0,3));
 await p.screenshot({path:((process.env.STAGE11_OUT||'.')+'/chat-v19-music.png')});
}catch(e){check('一起听歌套件执行',false,String(e));}
const fail=results.filter(r=>!r.ok);console.log(`\nSUMMARY total=${results.length} pass=${results.length-fail.length} fail=${fail.length}`);
await browser.close();process.exit(fail.length?1:0);
