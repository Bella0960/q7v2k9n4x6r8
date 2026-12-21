import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const apple=process.env.ENGINE==='webkit';
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
try{
 const c=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 await c.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
 const p=await c.newPage(), errors=[];p.setDefaultTimeout(10000);
 p.on('pageerror',e=>errors.push(e.message));
 await p.goto(server.origin+'/index.html',{waitUntil:'load'});
 const sources=await p.evaluate(()=>{
  const draw=color=>{
    const c=document.createElement('canvas');c.width=c.height=12;
    const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,12,12);
    return c.toDataURL('image/png');
  };
  const images=['#f03121','#10a555','#d9845a','#2b8eb7'].map(draw);
  localStorage.setItem('myProfile',JSON.stringify({nickname:'合成名字',avatar:images[0]}));
  localStorage.setItem('ai_custom_characters',JSON.stringify([
    {id:'pair-a',name:'同名角色',avatar:images[1]},
    {id:'pair-b',name:'同名角色',avatar:images[3]}
  ]));
  for(const id of ['pair-a','pair-b']){
    localStorage.setItem('v21_chat_settings_'+id,JSON.stringify({chatPortraits:{role:true,self:true}}));
    localStorage.setItem('chat_history_'+id,JSON.stringify([
      {mid:id+'1',role:'assistant',type:'text',text:'对方消息',time:Date.now()-3000},
      {mid:id+'2',role:'user',type:'text',text:'我的消息',time:Date.now()-2000}
    ]));
  }
  return images;
 });
 async function open(id,settings=false){
  await p.goto(server.origin+'/chat/v21/r21.html?chat='+id+'&type=role'+(settings?'&page=chatSettings':''));
  await p.waitForFunction(id=>window.MaoV21Chat?.current?.()?.id===id,id);
  if(settings){await p.locator('#p-chatSettings.active').getByRole('button',{name:'[ BACK ]',exact:true}).tap();}
  await p.locator('#p-chat.active .msg.me .chat-avatar-mini .photo').waitFor();
 }
 const side=mine=>p.locator('#p-chat.active .msg.'+(mine?'me':'them')+' .chat-avatar-mini .photo').first();
 const read=mine=>side(mine).evaluate(e=>e.style.backgroundImage);
 const check=async(mine,url)=>{const loc=side(mine);await p.waitForFunction(([sel,img])=>document.querySelector(sel)?.style.backgroundImage.includes(img),[mine?'#p-chat.active .msg.me .chat-avatar-mini .photo':'#p-chat.active .msg.them .chat-avatar-mini .photo',url]);assert.ok((await loc.evaluate(e=>e.style.backgroundImage)).includes(url));};
 await open('pair-a');
 const old=[await read(true),await read(false)];
 if(process.env.BASELINE){
  assert.equal(old[0],'none','baseline chat ignores the saved personal avatar');
  console.log('Baseline personal portrait reproduces gray placeholder',apple?'WebKit':'Chromium');
 }else{
  await check(true,sources[0]); await check(false,sources[1]);
  if(process.env.BASIC==='1'){
   assert.deepEqual(errors,[]);
   console.log('PASS R21 saved Char/User profile portraits',apple?'WebKit':'Chromium');
  }else{

  // Use the formal avatar manager's own media and apply path, not a mock lookup.
  await p.goto(server.origin+'/chat/chat/avatar-manager.html?roleId=pair-a');
  await p.waitForFunction(()=>!!window.RoleAvatarLibrary?.applyPairToChat);
  const pair=await p.evaluate(async images=>{
    const l=RoleAvatarLibrary;
    const a=await l.add('pair-a',images[2]),b=await l.add('pair-a',images[3]);
    if(!a.ok||!b.ok)throw Error(JSON.stringify([a.error,b.error]));
    const t=l.linkPair('pair-a',a.value.id,b.value.id,{label:'合成情头'});
    if(!t.ok)throw Error(t.error.code);
    const applied=await l.applyPairToChat('pair-a',t.value.id);
    if(!applied.ok)throw Error(applied.error.code);
    const role=PhoneStorage.getCharacters().find(i=>i.id==='pair-a');
    const user=l.getChatPairDisplayedUserSelection('pair-a');
    return [role.avatar,(await l.toDataUrl(user.assetId)).value];
  },sources);
  await open('pair-a',true); await check(false,pair[0]); await check(true,pair[1]);
  await p.reload();
  await p.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='pair-a');
  if(await p.locator('#p-chatSettings.active').count())await p.locator('#p-chatSettings.active').getByRole('button',{name:'[ BACK ]',exact:true}).tap();
  await check(true,pair[1]); await check(false,pair[0]);
  await open('pair-b'); await check(true,sources[0]); await check(false,sources[3]);
  const otherId='pair-b';
  // Exercise the in-chat portrait archive's existing local chooser too.
  await p.evaluate(()=>window.go('avatarArchive'));
  await p.locator('#p-avatarArchive.active').waitFor();
  for(const [panel,img,key] of [['左侧',sources[2],'role'],['右侧',sources[1],'self']]){
    await p.getByRole('button',{name:'替换'+panel+'头像'}).tap();
    const [chooser]=await Promise.all([
      p.waitForEvent('filechooser'),
      p.getByRole('button',{name:'本地相册导入'}).tap()
    ]);
    await chooser.setFiles({name:key+'.png',mimeType:'image/png',buffer:Buffer.from(img.split(',')[1],'base64')});
    await p.waitForFunction(([id,side])=>{
      return JSON.parse(localStorage.getItem('v21_chat_settings_'+id)).chatPortraitImages?.[side]?.url;
    },[otherId,key]);
  }
  await open(otherId);
  const manual=await p.evaluate(id=>JSON.parse(localStorage.getItem('v21_chat_settings_'+id)).chatPortraitImages,otherId);
  await check(true,manual.self.url); await check(false,manual.role.url);
  await open('pair-a'); await check(true,pair[1]); await check(false,pair[0]);
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('myProfile')).avatar),sources[0]);
  assert.deepEqual(errors,[]);
  console.log('PASS R21 saved Char/User portraits, formal matching pair, refresh, same-name chat isolation',apple?'WebKit':'Chromium');
  }
 }
}finally{await browser.close();await server.close();}
