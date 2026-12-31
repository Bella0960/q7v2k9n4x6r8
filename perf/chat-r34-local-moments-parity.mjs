// Exact R21 contacts extraction parity; both rendered source versions from local builds.
// No real accounts, providers, network data or formal QA deployment.
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from '../tests/helpers/pwa-built-server.mjs';
const roots=[process.env.BASE,process.env.DIST||'dist'];
assert.ok(roots[0],'Set BASE to built Me baseline');
const account='MAO-ROOTCONTACT0001',foreign='MAO-OTHERCONTACT0002';
const data=[{id:'r1',name:'苏北川',persona:'合成角色',createdAt:1},{id:'r2',name:'夏景辞',createdAt:1},{id:'r3',name:'Aki',createdAt:1},{id:'r4',name:'123 档案',createdAt:1},{id:'r5',name:'zoe',createdAt:1}];
const groups=[{id:'g1',groupName:'测试群聊',members:[]}];
const prefix=id=>'__mao_account_v1__'+encodeURIComponent(id)+'__';
const widths=(process.env.MOMENTS_WIDTHS||'360,390,430,600').split(',').map(Number);
assert.ok(widths.every(w=>[360,390,430,600].includes(w)));


const picData='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const liveDir=mkdtempSync(join(tmpdir(),'mao-local-moments-'));
execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=size=160x120:rate=12','-t','2','-an','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',join(liveDir,'clip.mp4')]);
execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=size=160x120:rate=1','-frames:v','1','-threads','1',join(liveDir,'cover.png')]);
const liveFixture={cover:readFileSync(join(liveDir,'cover.png')).toString('base64'),clip:readFileSync(join(liveDir,'clip.mp4')).toString('base64')};
const postRows=[
 {id:'self-post',authorId:'me',author:'合成用户',content:'合成旧多图',images:[picData,'blob:expired',picData],time:1700000000000,date:'11.14',likes:0,comments:2,commentList:[{id:'own-comment',authorId:'me',authorName:'合成用户',content:'自己的旧评论'},{id:'role-comment',authorId:'r1',authorName:'苏北川',content:'对方旧评论'}]},
 {id:'role-post',authorId:'r1',author:'苏北川',content:'另一条动态',imageData:picData,time:1699999000000,date:'11.13',likes:0,comments:0,commentList:[]}
];
async function capture(browser,engine,root,width,candidate){
 const server=await startPwaBuiltServer({root});
 const ctx=await browser.newContext({...devices[engine==='webkit'?'iPhone 13':'Pixel 7'],viewport:{width,height:844},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce'});
 let p,errors=[],status='active';
 try{
  await ctx.addInitScript(({account,foreign,data,groups,picData,postRows})=>{
   const prefix=id=>'__mao_account_v1__'+encodeURIComponent(id)+'__';
   if(localStorage.getItem('__moments_continuity_seed'))return;
   localStorage.setItem('__moments_continuity_seed','1');
   localStorage.setItem(prefix(account)+'ai_custom_characters',JSON.stringify(data));localStorage.setItem(prefix(account)+'phone_groups',JSON.stringify(groups));
   localStorage.setItem(prefix(account)+'myProfile',JSON.stringify({nickname:'合成用户',wechatId:'@check_01',sign:'薄雾和雪',avatar:picData}));
   localStorage.setItem(prefix(account)+'moments',JSON.stringify(postRows));
   localStorage.setItem(prefix(foreign)+'moments',JSON.stringify([{id:'foreign',author:'另一账号不应出现',content:'其他秘密'}]));
   localStorage.setItem('moments',JSON.stringify([{id:'raw',author:'裸键不应出现',content:'裸键秘密'}]));
  },{account,foreign,data,groups,picData,postRows});
  await ctx.route('**/*',route=>{
   const url=new URL(route.request().url());if(url.origin!==server.origin)return route.abort();
   if(url.pathname==='/api/accounts/me')return route.fulfill({json:{ok:true,account:{id:account,role:'user',status}}});
   if(url.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false}});
   return route.continue();
  });
  await ctx.route(server.origin+'/chat/**/*.html*',async route=>{
   const response=await route.fetch();
   const tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';
   const html=(await response.text()).replace(/<head[^>]*>/i,h=>h+tags);
   return route.fulfill({response,body:html});
  });
  p=await ctx.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));
  await p.goto(server.origin+'/chat/v21/home.html');
  await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.MaoV21Chat?.listContacts&&document.querySelectorAll('#p-home.active .conversation').length===6);
  await p.waitForFunction(()=>getComputedStyle(document.querySelector('#p-home.active')).opacity==='1');await p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));window.__momentsDocumentToken=1;});
  const beforeHome=await p.screenshot({animations:'disabled',caret:'hide',mask:[p.locator('#mbTime'),p.locator('#mbBar'),p.locator('#lyricFloat')]});
  const nav=name=>p.locator('.page.active .tabs button').filter({hasText:new RegExp('^'+name+'$')});
  const enterAt=Date.now();await nav('MOMENTS').tap();
  await p.waitForFunction(()=>document.querySelectorAll('#p-moments.active #postList .timeline-item').length===2&&getComputedStyle(document.querySelector('#p-moments.active')).opacity==='1');
  const own=p.locator('#postList .timeline-item').filter({hasText:'合成旧多图'});
  await own.locator('.moment-photo-slot[data-missing=true]').waitFor();
  await p.waitForFunction(()=>document.querySelector('#postList .moment-photo-slot .photo')?.style.backgroundImage.includes('data:image'));
  await own.locator('.momentbar button').first().tap({trial:true});
  await p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
  const enter=Date.now()-enterAt;assert.equal(await p.evaluate(()=>window.__momentsDocumentToken===1),candidate);
  const rootNode=p.locator('#p-moments.active');
  assert.doesNotMatch(await rootNode.innerText(),/另一账号不应出现|裸键不应出现/);
  const geo=await p.evaluate(()=>[...document.querySelectorAll('#p-moments.active .rootnav,#p-moments.active .moment-cover,#p-moments.active .profile-head,#p-moments.active .timeline-item,#p-moments.active .moment-photo-grid,#p-moments.active .moment-photo-slot')].map(x=>{const r=x.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(v=>Math.round(v*100)/100)}));
  const png=await p.screenshot({animations:'disabled',caret:'hide'});
  await own.locator('.momentbar button').first().tap();
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('moments')).find(p=>p.id==='self-post').liked),true);
  await own.locator('.momentbar [data-fold]').tap();await own.locator('.comment-form input').fill('本轮自己的评论');
  await own.locator('.comment-form button').filter({hasText:'SEND'}).tap();
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('moments')).find(x=>x.id==='self-post').commentList.some(c=>c.content==='本轮自己的评论'));
  await own.locator('[data-comment-index="1"]').tap();
  await own.locator('.b3-reply-draft').waitFor();await own.locator('.comment-form input').fill('回复的内容');await own.locator('.comment-form button').filter({hasText:'SEND'}).tap();
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('moments')).find(x=>x.id==='self-post').commentList.some(c=>c.content==='回复的内容'&&c.replyToId==='role-comment'));
  const ret=Date.now();await nav('CHATS').tap();await p.waitForFunction(()=>document.querySelector('#p-home.active')&&getComputedStyle(document.querySelector('#p-home.active')).opacity==='1');await p.locator('#p-home.active .conversation').first().tap({trial:true});const exit=Date.now()-ret;
  assert.equal(await p.evaluate(()=>window.__momentsDocumentToken===1),candidate);
  if(width===390&&candidate){
    await nav('CONTACTS').tap();await p.locator('#p-contacts.active .contact').first().waitFor();
    await nav('MOMENTS').tap();await p.locator('#p-moments.active').waitFor();assert.equal(await p.evaluate(()=>window.__momentsDocumentToken),1);
    await nav('ME').tap();await p.locator('#p-me.active').waitFor();await nav('MOMENTS').tap();await p.locator('#p-moments.active').waitFor();assert.equal(await p.evaluate(()=>window.__momentsDocumentToken),1);
    console.log('MOMENTS_STAGE Real own-comment deletion');
    // Real own-comment deletion, not a prototype or a peer's comment.
    const ownSaved=p.locator('#postList .timeline-item').filter({hasText:'合成旧多图'}).locator('.b3-comment').filter({hasText:'本轮自己的评论'});await ownSaved.scrollIntoViewIfNeeded();const bounds=await ownSaved.boundingBox();await p.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);await p.mouse.down();await p.waitForTimeout(620);await p.mouse.up();await p.locator('#overlay.active .setting-row').filter({hasText:'删除这条评论'}).tap();
    await p.waitForFunction(()=>!JSON.parse(localStorage.getItem('moments')).find(x=>x.id==='self-post').commentList.some(c=>c.content==='本轮自己的评论'));
    console.log('MOMENTS_STAGE Real protected MediaRepository');
    // Real protected MediaRepository binary from the formal publish runtime.
    const binary=await p.evaluate(async image=>{const result=await MaoV21Chat.createMomentWithMedia({text:'正式二进制动态',images:[image],authorId:'me'});return {ok:result.ok,id:result.post?.id};},picData);
    assert.equal(binary.ok,true);
    await nav('MOMENTS').tap();const binaryPost=p.locator('#postList .timeline-item').filter({hasText:'正式二进制动态'});
    await binaryPost.locator('.moment-photo-slot').waitFor();await p.waitForFunction(()=>[...document.querySelectorAll('#postList .timeline-item')].find(e=>e.textContent.includes('正式二进制动态'))?.querySelector('.moment-photo-slot .photo').style.backgroundImage.includes('blob:'));
    const thumb=await binaryPost.locator('.moment-photo-slot .photo').evaluate(e=>e.style.backgroundImage.match(/url\(["']?(.*?)["']?\)/)[1]);
    await binaryPost.locator('.moment-photo-slot').tap();await p.waitForFunction(()=>document.querySelector('#overlay.active #momentFullPhoto')?.style.backgroundImage.includes('blob:'));
    const preview=await p.locator('#momentFullPhoto').evaluate(e=>e.style.backgroundImage.match(/url\(["']?(.*?)["']?\)/)[1]);
    await p.locator('#overlay.active button.close').tap();assert.equal(await p.evaluate(async u=>fetch(u).then(()=>false,()=>true),preview),true);
    await nav('CHATS').tap();await p.locator('#p-home.active').waitFor();assert.equal(await p.evaluate(async u=>fetch(u).then(()=>false,()=>true),thumb),true);
    await nav('MOMENTS').tap();await p.locator('#p-moments.active').waitFor();assert.equal(await p.evaluate(()=>window.__momentsDocumentToken),1);
    const live=await p.evaluate(async f=>{const blob=(data,mime)=>new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:mime});const result=await MaoV21Chat.createMomentWithMedia({text:'本地真实动态照片',images:[{kind:'livePhoto',photo:blob(f.cover,'image/png'),clip:blob(f.clip,'video/mp4')}],authorId:'me'});return {ok:result.ok,code:result.code};},liveFixture);assert.equal(live.ok,true,live.code);
    await nav('MOMENTS').tap();await p.locator('#postList .timeline-item').filter({hasText:'本地真实动态照片'}).locator('.moment-photo-slot').tap();await p.locator('#momentLivePlay').tap();await p.waitForFunction(()=>!document.querySelector('#momentLiveVideo')?.hidden&&document.querySelector('#momentLiveVideo')?.src.startsWith('blob:'));const videoUrl=await p.locator('#momentLiveVideo').getAttribute('src');
    const videoBytes=await p.evaluate(async u=>{const bytes=new Uint8Array(await (await fetch(u)).arrayBuffer());let str='';for(const n of bytes)str+=String.fromCharCode(n);return btoa(str)},videoUrl);assert.equal(videoBytes,liveFixture.clip);await p.locator('#overlay.active button.close').tap();assert.equal(await p.evaluate(async u=>fetch(u).then(()=>false,()=>true),videoUrl),true);
    console.log('MOMENTS_STAGE Delete only the new own post');
    // Delete only the new own post through the real formal confirm action.
    await p.locator('#postList .timeline-item').filter({hasText:'正式二进制动态'}).locator('.momentbar .delete').tap();await p.locator('#confirmAction').tap();await p.waitForFunction(()=>JSON.parse(localStorage.getItem('moments')).some(x=>x.content==='正式二进制动态'&&x.deletedInV21===true));
    console.log('MOMENTS_STAGE A text comment draft');
    // A text comment draft must survive the original full composer handoff;
    // a retained composer draft remains in its original R21 document.
    const draftPost=p.locator('#postList .timeline-item').filter({hasText:'合成旧多图'});
    if(!(await draftPost.locator('.comment-form input').isVisible()))await draftPost.locator('.momentbar [data-fold]').tap();
    await draftPost.locator('.comment-form input').fill('不发送的评论草稿');
    await nav('CHATS').tap();await p.locator('#p-home.active').waitFor();await nav('MOMENTS').tap();await draftPost.locator('.comment-form input').waitFor();assert.equal(await draftPost.locator('.comment-form input').inputValue(),'不发送的评论草稿');
    console.log('MOMENTS_STAGE A currently unsupported image comment');
    // A currently unsupported image comment is never silently discarded when
    // crossing into the separate R21 composer document.
    const chosen=p.waitForEvent('filechooser');await draftPost.locator('.comment-add').tap();await (await chosen).setFiles({name:'draft.png',mimeType:'image/png',buffer:Buffer.from(picData.split(',')[1],'base64')});await draftPost.locator('.comment-draft .comment-paper').waitFor();await p.locator('#p-moments.active .rootactions button').tap();await p.getByText('请先处理待发送的图片评论草稿，避免切换后丢失。',{exact:true}).waitFor();assert.equal(await draftPost.locator('.comment-draft .comment-paper').count(),1);await draftPost.locator('.comment-draft .comment-paper').tap();
    console.log('MOMENTS_STAGE composer open');await p.locator('#p-moments.active .rootactions button').tap();await p.locator('#p-composeMoment.active').waitFor();await p.locator('#postText').fill('保留的发布草稿');
    await p.locator('#p-composeMoment.active .nav button').first().tap();await p.locator('#overlay.active button').filter({hasText:/^\[\s*保\s*留\s*\]$/}).tap();
    await p.locator('#p-moments.active').waitFor();assert.equal(await p.locator('#postList .timeline-item').filter({hasText:'合成旧多图'}).locator('.comment-form input').inputValue(),'不发送的评论草稿');
    await p.locator('#p-moments.active .rootactions button').tap();assert.equal(await p.locator('#postText').inputValue(),'保留的发布草稿');
    console.log('MOMENTS_STAGE Original deep-link composer');
    // Original deep-link composer is retained; no duplicate publication.
    await p.goto(server.origin+'/chat/v21/home.html?page=moments');await p.locator('#p-moments.active').waitFor();
    await ctx.setOffline(true);await p.waitForFunction(()=>!window.__MAO_ACCOUNT_SCOPE__.ready&&document.body.inert);
    assert.deepEqual(await p.evaluate(()=>{let write=false;try{localStorage.setItem('__moment_guard','x')}catch{write=true};return{read:localStorage.getItem('moments')===null,write,root:!!document.getElementById('p-moments')}}),{read:true,write:true,root:false});
    await ctx.setOffline(false);await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__.ready&&!document.body.inert&&document.querySelector('#p-moments.active #postList .timeline-item'));
    status='disabled';await nav('CHATS').tap();await p.waitForURL('**/account/index.html?disabled=1');
  }
  assert.deepEqual(errors,[]);return{enter,exit,png,beforeHome,geo};
 }catch(e){console.error('MOMENTS_LOCAL_FAIL '+JSON.stringify({engine,width,candidate,path:p?.url(),reason:e.message.slice(0,500),stack:String(e.stack||'').slice(0,1800),errors}));throw e;}
 finally{await ctx.close();await server.close()}
}
async function diffPixels(browser,a,b){
 const p=await browser.newPage();
 try{
  return await p.evaluate(async({a,b})=>{
   const load=src=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=reject;image.src='data:image/png;base64,'+src});
   const [x,y]=await Promise.all([load(a),load(b)]);
   if(x.width!==y.width||x.height!==y.height)throw Error('screenshot dimensions differ');
   const canvas=document.createElement('canvas');canvas.width=x.width;canvas.height=x.height;const g=canvas.getContext('2d');
   g.drawImage(x,0,0);const A=g.getImageData(0,0,x.width,x.height).data;g.clearRect(0,0,x.width,x.height);
   g.drawImage(y,0,0);const B=g.getImageData(0,0,y.width,y.height).data;
   let sum=0,n=0,tiles={};for(let i=0;i<A.length;i+=4){let max=0;for(let c=0;c<3;c++){const d=Math.abs(A[i+c]-B[i+c]);sum+=d;max=Math.max(max,d)}if(max>8){n++;const col=(i/4)%x.width,row=Math.floor(i/4/x.width),key=Math.floor(col/40)*40+':'+Math.floor(row/40)*40;tiles[key]=(tiles[key]||0)+1;}}
   return {mean:sum/(x.width*x.height*3),fraction:n/(x.width*x.height),width:x.width,height:x.height,tiles:Object.fromEntries(Object.entries(tiles).sort((a,b)=>b[1]-a[1]).slice(0,30))};
  },{a:a.toString('base64'),b:b.toString('base64')});
 }finally{await p.close()}
}



const failures=[];
for(const engine of [chromium,webkit]){
 const browser=await engine.launch();
 try{for(const width of widths){
  try{
   const before=await capture(browser,engine.name(),roots[0],width,false),after=await capture(browser,engine.name(),roots[1],width,true);
   const moments=await diffPixels(browser,before.png,after.png),chats=await diffPixels(browser,before.beforeHome,after.beforeHome);
   console.log('MOMENTS_LOCAL_PARITY '+JSON.stringify({engine:engine.name(),width,before:{enter:before.enter,exit:before.exit},after:{enter:after.enter,exit:after.exit},moments,chats,geo:{before:before.geo,after:after.geo}}));
   assert.deepEqual(after.geo,before.geo,'Moments geometry');assert.ok(moments.mean<=.25&&moments.fraction<=.001,'Moments pixels '+JSON.stringify(moments));assert.ok(chats.mean<=.25&&chats.fraction<=.001,'CHATS pixels '+JSON.stringify(chats));
  }catch(e){failures.push({engine:engine.name(),width,error:e.message.slice(0,500)});}
 }}finally{await browser.close()}
}
rmSync(liveDir,{recursive:true,force:true});assert.deepEqual(failures,[]);
