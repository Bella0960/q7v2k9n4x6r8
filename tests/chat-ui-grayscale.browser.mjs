import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {webkit,chromium,devices} from 'playwright';
import worker from '../worker.js';
const engine=process.env.ENGINE||'webkit';
const folder=process.env.DIST||'dist';
const accountA={id:'MAO-TESTTESTTEST0001',username:'Synthetic A',role:'user',status:'active'};
const accountB={id:'MAO-TESTTESTTEST0002',username:'Synthetic B',role:'user',status:'active'};
const assets={async fetch(request){
 const u=new URL(request.url);const name=u.pathname.replace(/^\//,'')||'index.html';
 if(name.includes('..'))return new Response(null,{status:400});
 const types={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',png:'image/png',svg:'image/svg+xml',woff2:'font/woff2'};
 const type=types[name.split('.').at(-1)]||'application/octet-stream';
 try{return new Response(await fs.readFile(folder+'/'+name),{headers:{'content-type':type,'access-control-allow-origin':'*'}})}
 catch{return new Response(null,{status:404})}
}};
const env={ASSETS:assets,CLOUD_DB:{idFromName:()=>1,get:()=>({fetch:async r=>{
 if(new URL(r.url).pathname==='/api/accounts/me')return r.headers.get('cookie')?.includes('mao_synthetic=1')?Response.json({ok:true,account:r.headers.get('cookie')?.includes('gray_account=2')?accountB:accountA}):Response.json({error:{code:'LOGIN_REQUIRED'}},{status:401});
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
const profileDir=await fs.mkdtemp('/tmp/mao-chat-grayscale-');
const settings={...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'};
const requestedWidth=Number(process.env.CHAT_GRAYSCALE_WIDTH||0);
if(requestedWidth) settings.viewport={...settings.viewport,width:requestedWidth};
if(!apple){settings.executablePath=process.env.CHROMIUM_PATH;settings.args=['--no-sandbox'];}
const ctx=await (apple?webkit:chromium).launchPersistentContext(profileDir,settings);
try {
  await ctx.addCookies([{name:'mao_synthetic',value:'1',url:origin}]);
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1:)/,r=>r.abort());
  const page=ctx.pages()[0] || await ctx.newPage();
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const homeUrl=origin+'/chat/v21/home.html';
  const chatUrl=origin+'/chat/v21/r21.html?chat=gray-peer&type=role&name='+encodeURIComponent('合成角色');
  const groupUrl=origin+'/chat/v21/r21.html?chat=gray-room&type=group&name='+encodeURIComponent('合成群聊');
  const active=()=>page.evaluate(()=>document.getElementById('phone')?.getAttribute('data-mao-chat-gray-active') ?? null);
  const selector='#p-me.active .setting-row[role=switch][aria-label="灰度滤镜"]';

  await page.goto(origin+'/index.html');
  await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);
  const original=await page.evaluate(()=>{
    const cv=document.createElement('canvas'); cv.width=cv.height=80;
    const cx=cv.getContext('2d'); cx.fillStyle='#ea192a'; cx.fillRect(0,0,80,80);
    const img=cv.toDataURL('image/png');
    const self={id:'mask_a',name:'合成用户',nickname:'合成用户',avatar:img};
    const messages=[
      {mid:'sticker-case',role:'user',from:'me',type:'sticker',photo:img,imageUrl:img,src:img,content:img,time:Date.now()-3000},
      {mid:'photo-case',role:'assistant',from:'them',type:'image',photo:img,imageUrl:img,src:img,content:img,text:'合成图片',time:Date.now()-1000}
    ];
    for (const [key,v] of Object.entries({myProfile:JSON.stringify(self),user_masks:JSON.stringify([self]),active_mask_id:self.id,
      ai_custom_characters:JSON.stringify([{id:'gray-peer',name:'合成角色',avatar:img}]),
      phone_groups:JSON.stringify([{id:'gray-room',name:'合成群聊',type:'group',owner:'me',members:[{id:'gray-peer',name:'合成角色'}]}]),
      'chat_history_gray-peer':JSON.stringify(messages),'chat_history_gray-room':JSON.stringify(messages),
      'v21_chat_settings_gray-peer':JSON.stringify({chatAvatar:true,chatPortraits:{role:true,self:true}}),
      mao_own_avatar_grayscale:'1',home_chat_cover_v1:img,chat_bg_gray_peer:img})) localStorage.setItem(key,v);
    return img;
  });
  async function rgbImage(buf) {
    const png=buf.toString('base64');
    return page.evaluate(async p=>{
      const i=new Image();i.src='data:image/png;base64,'+p;await i.decode();
      const c=document.createElement('canvas');c.width=i.width;c.height=i.height;
      const x=c.getContext('2d');x.drawImage(i,0,0);
      return Array.from(x.getImageData(Math.floor(i.width/2),Math.floor(i.height/2),1,1).data.slice(0,3));
    },png);
  }
  const rgb=async locator=>rgbImage(await locator.screenshot({animations:'disabled'}));
  async function wallpaperPixel() {
    const stage=page.locator('#p-chat.active.r3-wallpaper-active');
    const box=await stage.boundingBox();
    assert.ok(box,'the original chat wallpaper engine applied the real fixture');
    return rgbImage(await page.screenshot({animations:'disabled',clip:{
      x:Math.floor(box.x)+6,y:Math.floor(box.y+box.height*.46),width:8,height:8
    }}));
  }
  const sat=rgb=>Math.max(...rgb)-Math.min(...rgb);
  const red=async (locator,label)=>{ const p=await rgb(locator); assert.ok(p[0]-Math.max(p[1],p[2])>95,label+' '+p); };
  const gray=async (locator,label)=>{ const p=await rgb(locator); assert.ok(sat(p)<6,label+' '+p); };

  async function chat(url=chatUrl) {
    await page.goto(url);
    await page.waitForFunction(()=>document.querySelector('#p-chat.active')&&window.MaoV21Chat?.current?.());
  }
  async function ownSwitch() {
    await page.evaluate(()=>window.go('home',true));
    await page.locator('#p-home.active button').filter({hasText:/^ME$/}).first().tap();
    await page.locator('#p-me.active .folder-head').filter({hasText:'个人功能'}).tap();
    const toggle=page.locator(selector);
    await toggle.waitFor();
    assert.deepEqual(await toggle.evaluate(e=>[e.previousElementSibling.getAttribute('data-i'),e.getAttribute('data-i'),e.nextElementSibling.getAttribute('data-i')]),['01','02','03']);
    const rows=await toggle.evaluate(control=>{
      const candidates=[control.previousElementSibling,control,control.nextElementSibling,control.nextElementSibling.nextElementSibling];
      function baseline(node){
        const marker=document.createElement('i');
        marker.style.cssText='display:inline-block;width:0;height:0;padding:0;margin:0;border:0;vertical-align:baseline';
        node.append(marker);
        const y=marker.getBoundingClientRect().bottom;
        marker.remove();
        return y;
      }
      return candidates.map(row=>{
        const index=row.querySelector('.mao-chat-gray-index'), label=index.nextElementSibling, value=row.querySelector('.value');
        const a=index.getBoundingClientRect(),b=label.getBoundingClientRect(),c=value.getBoundingClientRect();
        return {index:index.textContent,x:a.x,labelX:b.x,right:c.right,points:[baseline(index),baseline(label),baseline(value)],
          height:row.getBoundingClientRect().height,border:getComputedStyle(row).borderTopStyle};
      });
    });
    assert.deepEqual(rows.map(r=>r.index),['01','02','03','04']);
    for(const r of rows){
      assert.ok(Math.max(...r.points)-Math.min(...r.points)<.75,'index/label/value share a text baseline: '+JSON.stringify(r));
      assert.ok(Math.abs(r.x-rows[0].x)<.5&&Math.abs(r.labelX-rows[0].labelX)<.5&&Math.abs(r.right-rows[0].right)<.5,'same three horizontal columns');
      assert.ok(Math.abs(r.labelX-r.x-22)<.75,'preserve the 22px index column');
      assert.ok(Math.abs(r.height-rows[0].height)<.5&&r.height>=44&&r.border==='dashed','preserve row sizes and separators');
    }
    return toggle;
  }
  function decorateActualChat() {
    return page.evaluate(async img=>{
      // Use the actual wallpaper setter when exposed; the synthetic color
      // goes through no external request and never touches another account.
      if(typeof window.v21R4SaveBgValue==='function') {
        const key=window.r3WallpaperKey();
        await window.v21R4SaveBgValue(key,img);
        window.v21R4ApplyBgValue(key,img);
      }
      const stage=document.querySelector('#p-chat.active');
      const poster=stage.querySelector('.chat-head');
      poster.style.backgroundColor='#ea192a';
    },original);
  }
  async function geometry() {
    return page.evaluate(()=>{
      const q=s=>{const el=document.querySelector(s),r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,position:getComputedStyle(el).position};};
      return [q('#p-chat .composer'),q('#p-chat #messageInput')];
    });
  }
  const chatHead=page.locator('#p-chat.active .chat-head');
  const selfPhoto=page.locator('#p-chat.active .msg.me .chat-avatar-mini .photo').first();
  const peerPhoto=page.locator('#p-chat.active .msg.them .chat-avatar-mini .photo').first();
  await chat();
  console.log('GRAY_STAGE initial',engine);
  assert.equal(await active(),'0','unchecked default shows original colors');
  await red(selfPhoto,'unchecked OFF restores own avatar even with old outside-chat ON');
  await red(peerPhoto,'unchecked OFF also restores peer avatar');
  assert.equal(await page.evaluate(()=>window.MaoAvatarAppearance.setEnabled(false)),true);
  let toggle=await ownSwitch();
  assert.equal(await toggle.getAttribute('aria-checked'),'false');
  if(process.env.CHAT_GRAYSCALE_SCREENSHOT) await toggle.locator('..').screenshot({path:process.env.CHAT_GRAYSCALE_SCREENSHOT,animations:'disabled'});
  if(process.env.ALIGN_ONLY==='1') {
    console.log('PASS Personal Functions baseline',engine,requestedWidth,'01/02/03 measure common baselines and column positions');
    process.exitCode=0;
  } else {
  await toggle.tap();
  console.log('GRAY_STAGE on',engine);
  assert.equal(await toggle.getAttribute('aria-checked'),'true');
  assert.equal(await active(),null,'My archive is not a globally filtered containing block');
  assert.equal(await page.locator('#phone').getAttribute('data-mao-chat-gray-media'),'1');
  const archivePhoto=page.locator('#p-me.active .me-portrait .photo').first();
  await gray(archivePhoto,'personal archive portrait follows the same switch');
  await page.evaluate(()=>window.go('avatarArchive',true));
  await page.locator('#p-avatarArchive.active #imgLeft').waitFor();
  assert.equal(await page.locator('#p-avatarArchive.active #imgLeft').evaluate(e=>getComputedStyle(e).filter),'grayscale(1)','pair archive inherits total ON');
  await chat();
  await page.evaluate(()=>window.go('chatSettings',true));
  await page.locator('#p-chatSettings.active .photo').first().waitFor({state:'attached'});
  const settingColorsOn=await page.locator('#p-chatSettings.active .photo').evaluateAll(es=>es.map(e=>getComputedStyle(e).filter));
  assert.ok(settingColorsOn.length&&settingColorsOn.every(x=>x==='grayscale(1)'),'conversation settings portraits also ON '+JSON.stringify(settingColorsOn));
  await chat();
  await decorateActualChat();
  assert.equal(await active(),'1');
  const dim=await geometry();
  await gray(chatHead,'whole chat surface on');
  await gray(selfPhoto,'chat ON wins over old outside-chat OFF');
  await gray(peerPhoto,'chat ON covers peer');
  const grayWall=await wallpaperPixel();
  assert.ok(sat(grayWall)<6 && grayWall[0]<230,'visible wallpaper turns gray, not a blank replacement '+grayWall);
  const photo=page.locator('#p-chat.active .paperpic > .photo').first();
  await photo.waitFor();
  await gray(photo,'message photo on');
  const sticker=page.locator('#p-chat.active .sticker-image').first();
  await sticker.waitFor();
  await gray(sticker,'sticker on');
  await page.locator('#p-chat.active #messageInput').fill('合成可输入');
  assert.equal(await page.locator('#p-chat.active #messageInput').inputValue(),'合成可输入');
  await page.locator('#p-chat.active #plusBtn').tap();
  await page.locator('#matrix.active').waitFor();
  await page.evaluate(()=>window.closeMatrix());
  await page.goto(homeUrl);
  assert.equal(await active(),'1','standalone dock chat home picks same account preference');
  const homeCover=page.locator('#phone .homebanner .photo').first();
  await homeCover.waitFor();
  await homeCover.evaluate((e,img)=>{e.style.backgroundImage='url('+JSON.stringify(img)+')';},original);
  await gray(homeCover,'chat-home cover on');
  console.log('GRAY_STAGE home on',engine);
  await chat(groupUrl);
  assert.equal(await page.evaluate(()=>window.MaoV21Chat.current().type),'group');
  await decorateActualChat();
  await gray(chatHead,'group chat on');
  await page.evaluate(()=>window.go('groupSettings',true));
  await page.locator('#p-groupSettings.active .photo').first().waitFor({state:'attached'});
  const groupColorOn=await page.locator('#p-groupSettings.active .photo').evaluateAll(es=>es.map(e=>getComputedStyle(e).filter));
  assert.ok(groupColorOn.length&&groupColorOn.every(x=>x==='grayscale(1)'),'group settings cover and members ON');
  await chat();
  assert.equal(await page.evaluate(()=>window.MaoAvatarAppearance.setEnabled(true)),true);
  toggle=await ownSwitch();
  assert.equal(await toggle.getAttribute('aria-checked'),'true');
  await toggle.tap();
  console.log('GRAY_STAGE off',engine);
  assert.equal(await toggle.getAttribute('aria-checked'),'false');
  await chat();
  await decorateActualChat();
  assert.equal(await active(),'0','explicit off remains after navigation');
  assert.deepEqual(await geometry(),dim,'filtered and unfiltered composer and input geometry are identical');
  await red(chatHead,'whole chat surface off');
  const redWall=await wallpaperPixel();
  assert.ok(redWall[0]-Math.max(redWall[1],redWall[2])>110,'custom wallpaper is no longer washed out and returns to source color '+redWall);
  assert.equal(await page.evaluate(()=>window.v21R4LoadBgValue(window.r3WallpaperKey())),original,'wallpaper bytes remain original after gray toggles');
  console.log('PASS wallpaper source color comparison',engine,{grayWall,redWall});
  await red(photo,'explicit off restores ordinary message color');
  await red(sticker,'explicit off restores sticker color');
  await photo.locator('..').tap();
  const largePhoto=page.locator('#overlay.active .fullphoto');
  await largePhoto.waitFor();
  await red(largePhoto,'explicit off restores opened chat photo');
  await page.evaluate(()=>window.closeOverlay());
  await selfPhoto.waitFor();
  await red(selfPhoto,'chat OFF wins over the old outside-chat ON');
  await red(peerPhoto,'chat OFF restores peer as well');
  assert.equal(await page.evaluate(()=>localStorage.getItem('mao_own_avatar_grayscale')),'1');
  await page.goto(homeUrl);
  await homeCover.evaluate((e,img)=>{e.style.backgroundImage='url('+JSON.stringify(img)+')';},original);
  await red(homeCover,'explicit off restores chat-home banner color');
  await chat(groupUrl);
  await decorateActualChat();
  await red(chatHead,'group chat off');
  await page.evaluate(()=>window.go('groupSettings',true));
  await page.locator('#p-groupSettings.active .photo').first().waitFor({state:'attached'});
  const groupColorOff=await page.locator('#p-groupSettings.active .photo').evaluateAll(es=>es.map(e=>getComputedStyle(e).filter));
  assert.ok(groupColorOff.length&&groupColorOff.every(x=>x==='none'),'group settings cover and members OFF');
  await chat();
  await page.evaluate(()=>window.go('chatSettings',true));
  await page.locator('#p-chatSettings.active .photo').first().waitFor({state:'attached'});
  const settingsColorsOff=await page.locator('#p-chatSettings.active .photo').evaluateAll(es=>es.map(e=>getComputedStyle(e).filter));
  assert.ok(settingsColorsOff.length&&settingsColorsOff.every(x=>x==='none'),'conversation settings portraits OFF '+JSON.stringify(settingsColorsOff));
  await page.evaluate(()=>window.go('avatarArchive',true));
  await page.locator('#p-avatarArchive.active #imgLeft').waitFor();
  assert.equal(await page.locator('#p-avatarArchive.active #imgLeft').evaluate(e=>getComputedStyle(e).filter),'none','pair archive OFF beats original enforced gray');
  await page.evaluate(()=>window.go('me',true));
  await red(page.locator('#p-me.active .me-portrait .photo').first(),'personal archive avatar original color');
  console.log('GRAY_STAGE archive off',engine);
  await page.goto(origin+'/profile/profile.html');
  assert.equal(await active(),null,'other apps unaffected');
  assert.equal(await page.locator('html').evaluate(()=>document.getElementById('phone')?.getAttribute('data-mao-chat-gray-media')??null),null,'no chat-wide filter spills to profile app');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('myProfile')).avatar),original);
  assert.equal(await page.evaluate(()=>localStorage.getItem('mao_chat_ui_grayscale')),'0');
  await ctx.addCookies([{name:'gray_account',value:'2',url:origin}]);
  await page.goto(homeUrl);
  assert.equal(await page.evaluate(()=>window.__MAO_ACCOUNT_SCOPE__?.accountId),accountB.id);
  assert.equal(await page.evaluate(()=>localStorage.getItem('mao_chat_ui_grayscale')),null,'account switching never reveals another account preference');
  assert.equal(await active(),'0','new account has its own default off presentation');
  assert.deepEqual(errors,[]);
  console.log('PASS chat grayscale',engine,'default OFF, exact 02 entry, whole view pixels, photo/sticker, group, home, unchanged composer/overlays, account and avatar independence');
  }
} finally {
  await ctx.close();
  await fs.rm(profileDir,{recursive:true,force:true});
  await new Promise(r=>{server.close(r);server.closeAllConnections?.();});
}
