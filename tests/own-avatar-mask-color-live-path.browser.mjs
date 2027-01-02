import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {webkit,chromium,devices} from 'playwright';
import worker from '../worker.js';
import {maskRoleWireId} from '../worker/lib/mask-role-partition.js';
const engine=process.env.ENGINE||"chromium";
const folder=process.env.DIST||'dist';
const fixture={id:'MAO-TESTTESTTEST0001',username:'QA Synthetic',role:'user',status:'active'};
const assets={async fetch(request){
 const u=new URL(request.url);const name=u.pathname.replace(/^\//,'')||'index.html';
 if(name.includes('..'))return new Response(null,{status:400});
 const types={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',png:'image/png',svg:'image/svg+xml',woff2:'font/woff2'};
 const type=types[name.split('.').at(-1)]||'application/octet-stream';
 try{return new Response(await fs.readFile(folder+'/'+name),{headers:{'content-type':type,'access-control-allow-origin':'*'}})}
 catch{return new Response(null,{status:404})}
}};
const env={ASSETS:assets,CLOUD_DB:{idFromName:()=>1,get:()=>({fetch:async r=>{
 if(new URL(r.url).pathname==='/api/accounts/me')return r.headers.get('cookie')?.includes('mao_synthetic=1')?Response.json({ok:true,account:fixture}):Response.json({error:{code:'LOGIN_REQUIRED'}},{status:401});
 return Response.json({ok:false},{status:404});
 }})}};
const server=http.createServer(async(req,res)=>{
 try{const r=await worker.fetch(new Request('http://'+req.headers.host+req.url,{headers:req.headers,method:req.method}),env);
 res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}
 catch(e){console.error(e);res.writeHead(500).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const apple=engine==='webkit';
const profileDir=await fs.mkdtemp('/tmp/mao-avatar-');
const options={...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'allow',reducedMotion:'reduce'};
if(!apple){options.executablePath=process.env.CHROMIUM_PATH;options.args=['--no-sandbox'];}
const ctx=await (apple?webkit:chromium).launchPersistentContext(profileDir,options);
try {
  await ctx.addCookies([{name:'mao_synthetic',value:'1',url:origin}]);
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1:)/,r=>r.abort());
  const page=ctx.pages()[0] || await ctx.newPage();
  page.setDefaultTimeout(14000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/index.html');
  await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready && navigator.serviceWorker.controller);
  const initialImage=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=c.height=60;
    const x=c.getContext('2d');x.fillStyle='#ed1d24';x.fillRect(0,0,60,60);
    const image=c.toDataURL('image/png');
    const a={id:'mask_a',name:'合成面具甲',nickname:'头像审核人甲',avatar:image};
    const b={id:'mask_b',name:'合成面具乙',nickname:'头像审核人乙',avatar:''};
    for (const [k,v] of Object.entries({myProfile:JSON.stringify(a),user_masks:JSON.stringify([a,b]),active_mask_id:a.id,
      ai_custom_characters:JSON.stringify([{id:'gray-peer',name:'合成对方',avatar:image}]),
      'chat_history_gray-peer':JSON.stringify([{mid:'1',role:'assistant',type:'text',text:'合成角色消息',time:Date.now()-4000},{mid:'2',role:'user',type:'text',text:'合成本人消息',time:Date.now()-2000}]),
      'v21_chat_settings_gray-peer':JSON.stringify({chatAvatar:true,chatPortraits:{role:true,self:true}})})) localStorage.setItem(k,v);
    return image;
  });
  async function setGray(enabled) {
    await page.goto(origin+'/settings/settings.html');
    await page.locator('.lp-item[data-idx="4"]').tap();
    await page.waitForFunction(()=>window.__V9_MOUNT__?.mounted.includes('05'));
    const toggle=page.getByRole('switch',{name:'聊天外的本人头像灰滤镜'});
    if((await toggle.getAttribute('aria-checked'))!==String(enabled)) await toggle.tap();
    assert.equal(await toggle.getAttribute('aria-checked'),String(enabled));
    if(!enabled) assert.equal(await page.evaluate(()=>localStorage.getItem('mao_own_avatar_grayscale')),'0');
  }
  const chatUrl=origin+'/chat/v21/r21.html?chat=gray-peer&type=role&name='+encodeURIComponent('合成对方');
  const portrait=page.locator('#p-editRecord.active #recordPortrait');
  async function editor() {
    await page.goto(origin+'/chat/v21/home.html?page=me');
    await page.locator('#p-me.active [data-personal-record-entry]').tap();
    await portrait.waitFor();
  }
  async function rgb(locator) {
    const png=(await locator.screenshot({animations:'disabled'})).toString('base64');
    return page.evaluate(async p=>{
      const i=new Image();i.src='data:image/png;base64,'+p;await i.decode();
      const canvas=document.createElement('canvas');canvas.width=i.width;canvas.height=i.height;
      const x=canvas.getContext('2d');x.drawImage(i,0,0);
      return Array.from(x.getImageData(Math.floor(i.width/2),Math.floor(i.height/2),1,1).data.slice(0,3));
    },png);
  }
  const saturation=px=>Math.max(...px)-Math.min(...px);
  await setGray(true);
  await editor();
  await page.getByRole('button',{name:'[ SWITCH MASK ]',exact:true}).tap();
  const maskAvatar=page.locator('#recordMaskForm #recordMaskAvatar');
  await page.locator('#recordMaskManager .record-mask-line',{hasText:'合成面具甲'}).getByText('[ 编辑 ]',{exact:true}).tap();
  assert.ok(saturation(await rgb(maskAvatar))<5,'existing mask editor respects own gray');
  const [maskPicker]=await Promise.all([page.waitForEvent('filechooser'),maskAvatar.tap()]);
  await maskPicker.setFiles({name:'red.png',mimeType:'image/png',buffer:Buffer.from(initialImage.split(',')[1],'base64')});
  await page.waitForFunction(()=>document.getElementById('recordMaskAvatar').style.backgroundImage.includes('jpeg'));
  assert.ok(saturation(await rgb(maskAvatar))<5,'new upload respects own gray');
  await page.locator('#recordMaskForm button',{hasText:'CANCEL'}).tap();
  await page.locator('#recordMaskManager .record-mask-line',{hasText:'合成面具乙'}).locator('.record-mask-select').tap();
  await page.locator('#recordMaskSwitch [data-history-owner="0"]').tap();
  await page.waitForURL('**/chat/v21/home.html');
  await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.maskId==='mask_b'&&window.__MAO_ACCOUNT_SCOPE__.ready);
  assert.equal(await page.evaluate(()=>localStorage.getItem('ai_custom_characters')),null);
  await page.evaluate(image=>{
    localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'gray-peer',name:'合成对方',avatar:image}]));
    localStorage.setItem('chat_history_gray-peer',JSON.stringify([{mid:'1',role:'assistant',type:'text',text:'合成角色消息',time:Date.now()-4000},{mid:'2',role:'user',type:'text',text:'合成本人消息',time:Date.now()-2000}]));
    localStorage.setItem('v21_chat_settings_gray-peer',JSON.stringify({chatAvatar:true,chatPortraits:{role:true,self:true}}));
  },initialImage);
  // A stale notification from another mask must not open its same-name role.
  const wrongWire=await maskRoleWireId('mask_a','gray-peer');
  await page.goto(origin+'/chat/v21/home.html?cloudWire='+encodeURIComponent(wrongWire)+'&account='+fixture.id);
  await page.waitForURL('**/chat/v21/home.html');
  const rightWire=await maskRoleWireId('mask_b','gray-peer');
  await page.goto(origin+'/chat/v21/home.html?cloudWire='+encodeURIComponent(rightWire)+'&account='+fixture.id);
  await page.waitForURL(u=>u.pathname.endsWith('/chat/v21/r21.html')&&u.searchParams.get('chat')==='gray-peer'&&u.searchParams.get('maskRoute')==='mask_b');
  await page.locator('#p-chat.active').waitFor();
  await setGray(true);await editor();
  const [choose]=await Promise.all([page.waitForEvent('filechooser'),portrait.tap()]);
  await choose.setFiles({name:'synthetic-color.png',mimeType:'image/png',buffer:Buffer.from(initialImage.split(',')[1],'base64')});
  await page.waitForFunction(()=>document.getElementById('recordPortrait').style.backgroundImage.includes('data:image/jpeg'));
  assert.ok(saturation(await rgb(portrait))<5,'gray setting actually desaturates freshly uploaded mask');
  await page.locator('#p-editRecord.active').getByRole('button',{name:'[ SAVE ]',exact:true}).tap();
  await page.locator('#p-me.active [data-personal-record-entry]').waitFor();
  await page.waitForFunction(()=>localStorage.getItem('active_mask_id')==='mask_b');
  const original=await page.evaluate(()=>JSON.parse(localStorage.myProfile).avatar);
  assert.ok(original.startsWith('data:image/jpeg'));
  await setGray(false);
  await editor();
  const off=await rgb(portrait);
  if(process.env.BASELINE==='1'){
    assert.ok(saturation(off)<5,'live source regression: off still displays gray in the mask upload editor');
    console.log('REPRO:',apple?'WebKit':'Chromium','Settings remembers off; actual saved mask portrait still gray',off);
  } else {
    assert.ok(off[0]-Math.max(off[1],off[2])>90,'off restores actual red pixels in same saved mask portrait: '+off);
    assert.equal(await page.evaluate(()=>MaskSystem.getActiveIdentity().profile.avatar),original,'changing filter did not rewrite the stored mask photo');
    await page.getByRole('button',{name:'[ SWITCH MASK ]',exact:true}).tap();
    await page.locator('#recordMaskManager .record-mask-line',{hasText:'合成面具乙'}).getByText('[ 编辑 ]',{exact:true}).tap();
    assert.ok(saturation(await rgb(maskAvatar))>90,'reopened mask retains color with own gray off');
    await page.goto(origin+'/worldbook/mask/mask.html');
    await page.locator('#recordMaskManager').waitFor();
    await page.reload();
    await page.locator('#recordMaskManager .record-mask-line',{hasText:'合成面具乙'}).getByText('[ 编辑 ]',{exact:true}).tap();
    assert.ok(saturation(await rgb(maskAvatar))>90,'mask avatar stays colored across refresh');
    assert.equal(await page.evaluate(()=>MaskSystem.getActiveIdentity().profile.avatar),original);
    const [again]=await Promise.all([page.waitForEvent('filechooser'),maskAvatar.tap()]);
    await again.setFiles({name:'green.png',mimeType:'image/png',buffer:Buffer.from((await page.evaluate(()=>{
      const c=document.createElement('canvas');c.width=c.height=32;
      const x=c.getContext('2d');x.fillStyle='#14ce25';x.fillRect(0,0,32,32);
      return c.toDataURL().split(',')[1];
    })),'base64')});
    await page.waitForFunction(src=>!document.getElementById('recordMaskAvatar').style.backgroundImage.includes(src),original);
    const green=await rgb(maskAvatar);
    assert.ok(green[1]-Math.max(green[0],green[2])>90,'replacement upload stays green with filter off');
    await page.locator('#recordMaskForm button',{hasText:'CANCEL'}).tap();
    assert.equal(await page.evaluate(()=>MaskSystem.getActiveIdentity().profile.avatar),original,'cancel keeps original bytes');
    await page.goto(chatUrl);
    await page.waitForFunction(()=>typeof window.MaoV21Chat?.current==='function');
    await page.evaluate(()=>window.go('me',true));
    const mePhoto=page.locator('#p-me.active .me-portrait .sheet-photo');
    await mePhoto.waitFor();
    assert.ok(saturation(await rgb(mePhoto))>90,'R21 My archive resolves the active mask avatar again after reload');
    await mePhoto.locator('..').tap();
    assert.ok(saturation(await rgb(page.locator('#overlayContent .fullphoto')))>90,'own fullscreen portrait also shows the actual saved colors');
    await page.goto(origin+'/profile/profile.html');
    assert.ok(saturation(await rgb(page.locator('#profileAvatar')))>90,'formal 我的 still shows color');
    await page.goto(chatUrl);
    const self=page.locator('#p-chat.active .msg.me .chat-avatar-mini .photo').first();
    const peer=page.locator('#p-chat.active .msg.them .chat-avatar-mini .photo').first();
    await self.waitFor();
    assert.ok(saturation(await rgb(self))>90,'R21 own chat thumbnail shows color');
    assert.ok(saturation(await rgb(peer))>90,'the other chat thumbnail also follows default OFF');
    await page.evaluate(()=>window.go('avatarArchive'));
    const left=page.locator('#p-avatarArchive.active #imgLeft'),right=page.locator('#p-avatarArchive.active #imgRight');
    await right.waitFor();
    assert.equal(await left.evaluate(e=>getComputedStyle(e).filter),'none','role archive follows the general chat filter default OFF');
    await page.evaluate(()=>{localStorage.setItem('mao_chat_ui_grayscale','1');window.MaoChatGrayscale.syncRoute();});
    assert.match(await left.evaluate(e=>getComputedStyle(e).filter),/grayscale/,'left is a role and follows general chat gray ON, not the current user');
    assert.equal(await right.evaluate(e=>getComputedStyle(e).filter),'none','right belongs to current user');
    await setGray(true);
    await editor();
    assert.ok(saturation(await rgb(portrait))<5,'turning gray back on still works after refresh');
    assert.deepEqual(errors,[]);
    console.log('PASS:',apple?'WebKit':'Chromium','actual mask upload + saved pixels, profile, own chat, paired sides, toggle survives navigation');
  }
} finally {
  await ctx.close();
  await fs.rm(profileDir,{recursive:true,force:true});
  await new Promise(r=>{server.close(r);server.closeAllConnections?.();});
}
