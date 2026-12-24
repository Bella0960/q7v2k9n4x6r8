import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const temp=mkdtempSync(join(tmpdir(),'mao-android-motion-'));
execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=size=160x120:rate=12','-t','2','-an','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',join(temp,'clip.mp4')]);
execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=size=160x120:rate=12','-t','7','-an','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',join(temp,'long.mp4')]);
execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','sine=frequency=440:sample_rate=44100','-t','1','-c:a','aac','-vn','-movflags','+faststart',join(temp,'audio.mp4')]);
execFileSync('python',['-c',`from PIL import Image
import random,sys
r=random.Random(107)
im=Image.frombytes('RGB',(160,120),bytes(r.randrange(256) for _ in range(160*120*3)))
im.save(sys.argv[1],quality=90,restart_marker_blocks=3)
im.save(sys.argv[2],quality=87,progressive=True)`,join(temp,'base.jpg'),join(temp,'progressive.jpg')]);
const base=readFileSync(join(temp,'base.jpg')),progressive=readFileSync(join(temp,'progressive.jpg')),clip=readFileSync(join(temp,'clip.mp4')),audio=readFileSync(join(temp,'audio.mp4'));
assert.ok(base.includes(Buffer.from([255,0])),'fixture includes JPEG stuffed bytes');
assert.ok(Array.from({length:8},(_,i)=>Buffer.from([255,208+i])).some(x=>base.includes(x)),'fixture includes restart markers');
assert.ok(progressive.includes(Buffer.from([255,194])),'fixture contains progressive SOF');
const standard='http://ns.adobe.com/xap/1.0/\0',extension='http://ns.adobe.com/xmp/extension/\0';
function app(marker,bytes){const h=Buffer.alloc(4);h[0]=255;h[1]=marker;h.writeUInt16BE(bytes.length+2,2);return Buffer.concat([h,bytes]);}
function xml(n=clip.length,padding=0,flag='1',version='1',namespace='http://ns.google.com/photos/1.0/container/'){
return `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:Camera="http://ns.google.com/photos/1.0/camera/" xmlns:Container="${namespace}" xmlns:Item="http://ns.google.com/photos/1.0/container/item/" Camera:MotionPhoto="${flag}" Camera:MotionPhotoVersion="${version}"><Container:Directory><rdf:Seq><rdf:li rdf:parseType="Resource"><Container:Item Item:Semantic="Primary" Item:Mime="image/jpeg" Item:Length="0" Item:Padding="${padding}"/></rdf:li><rdf:li rdf:parseType="Resource"><Container:Item Item:Semantic="MotionPhoto" Item:Mime="video/mp4" Item:Length="${n}"/></rdf:li></rdf:Seq></Container:Directory></rdf:Description></rdf:RDF></x:xmpmeta>`;
}
function make({still=base,motion=clip,pad=0,text=xml(motion.length,pad),extra=[],prefix=standard}={}){
 const packet=app(225,Buffer.concat([Buffer.from(prefix),Buffer.from(text)]));
 // APP2 contains false EOI-like bytes. A raw FFD9 scan would truncate this image.
 const falseEoi=app(226,Buffer.from([65,66,255,217,67,68]));
 const jpeg=Buffer.concat([still.subarray(0,2),falseEoi,packet,...extra,still.subarray(2)]);
 return {jpeg,file:Buffer.concat([jpeg,Buffer.alloc(pad,0),motion]),motion};
}
const valid=make({pad:13}),validProgressive=make({still:progressive});
const brokenVideo=Buffer.from(clip);
for(let at=0;at<brokenVideo.length;){const size=brokenVideo.readUInt32BE(at);assert.ok(size>=8);if(brokenVideo.toString('ascii',at+4,at+8)==='mdat')brokenVideo.fill(0,at+8,at+size);at+=size;}
const largeFree=Buffer.alloc(12*1024*1024);largeFree.writeUInt32BE(largeFree.length,0);largeFree.write('free',4);
const invalidForAdd=[['corrupt-H264',make({motion:brokenVideo}).file],['long',make({motion:readFileSync(join(temp,'long.mp4'))}).file],['oversize',make({motion:Buffer.concat([clip,largeFree])}).file]];

const invalid=[
 ['no-app1',Buffer.concat([base,clip])],
 ['missing-motion',make({motion:Buffer.alloc(0),text:xml(clip.length)}).file],
 ['length-minus-one',make({text:xml(clip.length-1)}).file],
 ['length-plus-one',make({text:xml(clip.length+1)}).file],
 ['incorrect-padding',make({pad:7,text:xml(clip.length,6)}).file],
 ['opaque-padding',(()=>{const f=make({pad:7});f.file[f.jpeg.length]=1;return f.file})()],
 ['orphan-container',make({text:xml().replace('<Container:Directory>','</rdf:Description><Container:Directory>').replace('</Container:Directory></rdf:Description>','</Container:Directory>')}).file],
 ['flag-zero',make({text:xml(clip.length,0,'0')}).file],
 ['version-two',make({text:xml(clip.length,0,'1','2')}).file],
 ['wrong-namespace',make({text:xml(clip.length,0,'1','1','https://wrong.invalid/container/')}).file],
 ['duplicate-xmp',make({extra:[app(225,Buffer.concat([Buffer.from(standard),Buffer.from(xml())]))]}).file],
 ['extended-xmp',make({extra:[app(225,Buffer.from(extension+'fake'))]}).file],
 ['xml-dtd',make({text:'<!DOCTYPE x [<!ENTITY evil "abc">]>'+xml()}).file],
 ['legacy-offset-only',make({text:'<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:Camera="http://ns.google.com/photos/1.0/camera/" Camera:MicroVideoOffset="'+clip.length+'"/></rdf:RDF>'}).file],
 ['gainmap',make({text:xml().replace('</rdf:Seq>','<rdf:li><Container:Item Item:Semantic="GainMap" Item:Mime="image/jpeg" Item:Length="12"/></rdf:li></rdf:Seq>')}).file],
 ['trailing-byte',Buffer.concat([valid.file,Buffer.from([0])])],
 ['audio-not-video',make({motion:audio}).file],
 ['wrong-ftyp',make({motion:Buffer.alloc(clip.length,0)}).file],
 ['bad-marker-length',Buffer.concat([base.subarray(0,2),Buffer.from([255,225,255,255]),base.subarray(2),clip])],
 ['no-eoi',make({still:base.subarray(0,base.length-2)}).file]
];
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer();
const browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 let identity='MAO-AAAAAAAAAAAA',completions=0;
 await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.pathname.includes('/chat/completions'))completions++;
   if(u.origin!==server.origin)return r.abort();
   if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:identity,role:'user',status:'active'}}});
   if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});
   if(!u.pathname.endsWith('.html'))return r.continue();
   const response=await r.fetch(),tags='<meta name="mao-account-id" content="'+identity+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';
   return r.fulfill({response,body:(await response.text()).replace(/<head[^>]*>/i,h=>h+tags)});
 });
 const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(server.origin+'/chat/v21/r21.html?page=moments');
 await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true&&window.MaoLivePhoto);
 await p.evaluate(()=>{localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'a',name:'甲',persona:'安静'},{id:'b',name:'乙',persona:'活泼'}]));localStorage.setItem('myProfile',JSON.stringify({nickname:'测试者'}));});
 for(const fixture of [valid,validProgressive]){
   const parsed=await p.evaluate(async base64=>{const file=new File([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],'original.MP.jpg',{type:'image/jpeg'});const pair=await MaoLivePhoto.prepareMotion(file,()=>true);return {source:pair.source,duration:pair.durationMs,photo:Array.from(new Uint8Array(await pair.photo.arrayBuffer())),clip:Array.from(new Uint8Array(await pair.clip.arrayBuffer()))};},fixture.file.toString('base64'));
   assert.equal(parsed.source,'android-motion-jpeg-v1');assert.equal(parsed.duration,2000);assert.deepEqual(Buffer.from(parsed.photo),fixture.jpeg);assert.deepEqual(Buffer.from(parsed.clip),fixture.motion);
 }
 for(const [name,file] of invalid){
   const reason=await p.evaluate(async base64=>{try{await MaoLivePhoto.splitMotion(new File([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],'bad.jpg',{type:'image/jpeg'}));return null;}catch(e){return e.message;}},file.toString('base64'));
   assert.ok(reason,'accepted invalid fixture '+name);
 }
 // Unsupported image formats (no automatic HEIC/AVIF conversion, no guessed MP4 suffix).
 assert.ok(await p.evaluate(async()=>{try{await MaoLivePhoto.splitMotion(new File([new Uint8Array(128)],'bad.heic',{type:'image/heic'}));return false}catch(e){return true}}));
 const open=async id=>{await p.goto(server.origin+'/chat/v21/r21.html?chat='+id+'&type=role');await p.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id&&document.querySelector('#p-chat.active'),id);};
 await open('a');
 const choose=async file=>{await p.locator('#plusBtn').click();await p.locator('#matrixExtra .folder .folder-head').first().click();await p.locator('#matrixExtra [data-extra="18"]').click();await p.locator('#chatLiveMotionFile').setInputFiles({name:'original.MP.jpg',mimeType:'image/jpeg',buffer:file});};
 await choose(valid.file);
 const originalViewport=p.viewportSize();
 async function fitPicker(input,action){
   for(const width of [360,375,390,393,412,430,600,768]){
     await p.setViewportSize({width,height:width>=600?960:844});await p.locator(action).scrollIntoViewIfNeeded();
     const fit=await p.evaluate(({input,action})=>{const box=document.querySelector('#overlayContent'),r=box.getBoundingClientRect(),i=document.querySelector(input).getBoundingClientRect(),b=document.querySelector(action).getBoundingClientRect();return {over:box.scrollWidth-box.clientWidth,inside:i.left>=r.left-1&&i.right<=r.right+1&&b.left>=r.left-1&&b.right<=r.right+1};},{input,action});
     assert.ok(fit.inside&&fit.over<=1,JSON.stringify({width,fit}));
   }
   await p.setViewportSize(originalViewport);
 }
 await fitPicker('#chatLiveMotionFile','#chatLiveSend');await p.locator('#chatLiveSend').click();
 await p.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_history_a')||'[]').some(x=>x.livePhoto?.source==='android-motion-jpeg-v1'),null,{timeout:20000});
 const row=await p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_a')).find(x=>x.livePhoto));
 const ids=[row.photoAssetId,row.livePhoto.videoAssetId];
 const read=async ids=>p.evaluate(async ids=>Promise.all(ids.map(async id=>{const r=await new PhoneStorage.MediaRepository().getBlob(id);return Array.from(new Uint8Array(await r.value.arrayBuffer()));})),ids);
 const exact=await read(ids);assert.deepEqual(Buffer.from(exact[0]),valid.jpeg);assert.deepEqual(Buffer.from(exact[1]),clip);
 await open('a');await p.locator('.live-photo-chat').click();await p.waitForFunction(()=>document.querySelector('#chatLiveVideo')?.src.startsWith('blob:'));
 const player=p.locator('#chatLiveVideo');await player.evaluate(v=>{v.muted=true;return v.play()});await p.waitForFunction(()=>document.querySelector('#chatLiveVideo')?.currentTime>0.12);await p.locator('#overlay.active .close').click();
 await choose(invalid[0][1]);await p.locator('#chatLiveSend').click();await p.locator('#chatLivePhotoError').getByText('原文件不是支持的标准JPEG动态照片',{exact:false}).waitFor();
 assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_a')).filter(x=>x.livePhoto).length),1);await p.locator('#overlay.active .close').click();
 await choose(validProgressive.file);
 await p.evaluate(()=>{const C=PhoneStorage.MediaRepository.prototype;window.__put=C.putBlob;C.putBlob=async function(b,o){if(o.livePhotoVideo)return {ok:false};const r=await window.__put.call(this,b,o);window.__fresh=r.value?.assetId;return r;};});
 await p.locator('#chatLiveSend').click();await p.locator('#chatLivePhotoError').getByText('未发送：',{exact:false}).waitFor();
 assert.equal(await p.evaluate(async()=>{PhoneStorage.MediaRepository.prototype.putBlob=window.__put;return !(await new PhoneStorage.MediaRepository().getBlob(window.__fresh)).ok;}),true);
 await p.locator('#overlay.active .close').click();
 // Real async read held while backgrounded: no posting, editor becomes usable
 // again rather than getting stuck disabled after the guard rejects the result.
 const delayRead=async()=>p.evaluate(()=>{const prior=File.prototype.arrayBuffer;window.__arrayBuffer=prior;File.prototype.arrayBuffer=function(){const f=this;if(f.name==='original.MP.jpg')return new Promise(resolve=>{window.__releaseMotion=()=>resolve(prior.call(f));});return prior.call(f);};});
 const restoreRead=async()=>p.evaluate(()=>{File.prototype.arrayBuffer=window.__arrayBuffer;delete window.__releaseMotion;});
 await choose(valid.file);await delayRead();await p.locator('#chatLiveSend').click();await p.waitForFunction(()=>typeof window.__releaseMotion==='function');
 await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));window.__releaseMotion();});
 await p.waitForFunction(()=>!document.querySelector('#chatLiveSend')?.disabled);await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});await restoreRead();
 assert.match(await p.locator('#chatLivePhotoError').textContent(),/已暂停/);assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_a')).filter(x=>x.livePhoto).length),1);await p.locator('#overlay.active .close').click();
 await choose(valid.file);await delayRead();await p.locator('#chatLiveSend').click();await p.waitForFunction(()=>typeof window.__releaseMotion==='function');
 await p.evaluate(()=>{MaoV21Chat.open({id:'b',type:'role',name:'乙'});window.__releaseMotion();});await p.waitForTimeout(150);await restoreRead();
 assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_a')).filter(x=>x.livePhoto).length),1);
 assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_b')||'[]')),[]);
 // Normal photo tool remains static even if handed the same standard MP JPEG.
 await open('a');const [ordinaryPicker]=await Promise.all([p.waitForEvent('filechooser'),p.evaluate(()=>window.matrixAction(0))]);
 await ordinaryPicker.setFiles({name:'same-original.MP.jpg',mimeType:'image/jpeg',buffer:valid.file});
 await p.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_history_a')).some(x=>x.type==='image'&&!x.livePhoto&&x.photoAssetId));
 assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_a')).filter(x=>x.livePhoto).length),1);
 // Moments mixed media slot uses the exact extracted JPEG and video, not a poster-only conversion.
 await p.goto(server.origin+'/chat/v21/r21.html?page=moments');await p.locator('#p-moments.active').waitFor();
 await p.locator('#p-moments .rootnav button[onclick="go(\'composeMoment\')"]').click();
 // Eight existing still slots remain untouched if original motion cannot actually decode,
 // exceeds six seconds or its video exceeds twelve MiB. Structure alone is not an acceptance.
 await p.locator('#momentFilePicker').setInputFiles([]); // attach picker listener through the real add tile
 const [pick]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#mediaGrid button.media-tile').click()]);
 await pick.setFiles(Array.from({length:8},(_,i)=>({name:'existing-'+i+'.jpg',mimeType:'image/jpeg',buffer:base})));
 await p.waitForFunction(()=>document.querySelectorAll('#mediaGrid>.filled').length===8);
 const existing=await p.locator('#mediaGrid>.filled .photo').evaluateAll(els=>els.map(el=>el.style.backgroundImage));
 for(const [name,file] of invalidForAdd){
   if(name!=='oversize')assert.equal(await p.evaluate(async base64=>{
     try{await MaoLivePhoto.splitMotion(new File([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],'structural.jpg',{type:'image/jpeg'}));return true}catch(e){return false}
   },file.toString('base64')),true,'valid structure does not imply valid decoded clip '+name);
   await p.locator('#momentLiveAdd').click();
   await p.locator('#momentLiveMotionFile').setInputFiles({name:name+'.MP.jpg',mimeType:'image/jpeg',buffer:file});
   await p.locator('#momentLiveConfirm').click();
   await p.locator('#momentLiveError').getByText('原文件格式、大小、时长或视频解码不符合要求',{exact:false}).waitFor({timeout:20000});
   assert.equal(await p.locator('#momentLiveConfirm').isEnabled(),true,name);
   assert.equal(await p.locator('#overlay.active').count(),1,name);
   assert.equal(await p.locator('#mediaGrid .live-photo-mark').count(),0,name);
   assert.deepEqual(await p.locator('#mediaGrid>.filled .photo').evaluateAll(els=>els.map(el=>el.style.backgroundImage)),existing,name);
   await p.locator('#overlay.active .close').click();
 }
 await p.locator('#momentLiveAdd').click();
 await p.locator('#momentLiveMotionFile').setInputFiles({name:'valid.MP.jpg',mimeType:'image/jpeg',buffer:valid.file});
 await p.locator('#momentLiveCover').setInputFiles({name:'still.jpg',mimeType:'image/jpeg',buffer:base});
 await p.locator('#momentLiveConfirm').click();
 await p.locator('#momentLiveError').getByText('请取消后重新选择',{exact:false}).waitFor();
 assert.deepEqual(await p.locator('#mediaGrid>.filled .photo').evaluateAll(els=>els.map(el=>el.style.backgroundImage)),existing);
 await p.locator('#overlay.active .close').click();
 // Fill ninth with ordinary still: entry hidden, original nine tile URLs unchanged.
 const [ninth]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#mediaGrid button.media-tile').click()]);
 await ninth.setFiles({name:'ninth.jpg',mimeType:'image/jpeg',buffer:base});
 await p.waitForFunction(()=>document.querySelectorAll('#mediaGrid>.filled').length===9);
 assert.equal(await p.locator('#momentLiveAdd').isVisible(),false);
 for(let i=0;i<9;i++)await p.locator('#mediaGrid .remove').last().click();
 await p.locator('#momentLiveAdd').click();await fitPicker('#momentLiveMotionFile','#momentLiveConfirm');await p.locator('#momentLiveMotionFile').setInputFiles({name:'progressive.MP.jpg',mimeType:'image/jpeg',buffer:validProgressive.file});
 await p.locator('#momentLiveConfirm').click();await p.waitForFunction(()=>document.querySelectorAll('#mediaGrid>.filled').length===1);
 assert.equal(await p.locator('#mediaGrid .live-photo-mark').count(),1);
 await p.locator('#postText').fill('安卓原始动态照片');await p.locator('#p-composeMoment header button').last().click();
 await p.waitForFunction(()=>document.querySelector('#p-moments.active')&&JSON.parse(localStorage.getItem('moments')||'[]').some(x=>x.mediaItemsV1?.[0]?.livePhoto?.source==='android-motion-jpeg-v1'),null,{timeout:20000});
 const post=await p.evaluate(()=>JSON.parse(localStorage.getItem('moments')).find(x=>x.content==='安卓原始动态照片'));
 const momentIds=[post.imageAssetIds[0],post.mediaItemsV1[0].livePhoto.videoAssetId];
 const exactM=await read(momentIds);assert.deepEqual(Buffer.from(exactM[0]),validProgressive.jpeg);assert.deepEqual(Buffer.from(exactM[1]),clip);
 await p.reload();await p.locator('#p-moments.active').waitFor();await p.locator('#postList .moment-photo-slot').click();await p.locator('#momentLivePlay').click();
 await p.waitForFunction(()=>document.querySelector('#momentLiveVideo')?.src.startsWith('blob:'));await p.locator('#momentLiveVideo').evaluate(v=>{v.muted=true;return v.play()});await p.waitForFunction(()=>document.querySelector('#momentLiveVideo')?.currentTime>0.12);await p.locator('#overlay.active .close').click();
 // Backup format accepts the new provenance with the same exact two resources.
 const settings=await ctx.newPage();settings.on('dialog',d=>d.accept());await settings.goto(server.origin+'/settings/settings.html');await settings.waitForFunction(()=>window.MAOMAOBackupEngine);
 await settings.evaluate(()=>{window.exports=[];const orig=URL.createObjectURL.bind(URL);URL.createObjectURL=function(b){if(b.type==='application/json')window.exports.push(b.text());return orig(b)};HTMLAnchorElement.prototype.click=function(){};});
 for(const scope of ['chats','moments']){
   const backup=await settings.evaluate(async scope=>{await MAOMAOBackupEngine.exportScope(scope);return JSON.parse(await window.exports.at(-1));},scope);
   assert.ok(backup.__backup.complete,JSON.stringify(backup.__backup.manifest));
   assert.equal(backup.indexedDB['maomao-assets'].blobs.find(x=>x.assetId===ids[1]).blob,clip.toString('base64'));
   const damaged=structuredClone(backup),motion=damaged.indexedDB['maomao-assets'].blobs.find(x=>x.assetId===ids[1]);const bytes=Buffer.from(motion.blob,'base64');bytes[bytes.length-1]^=1;motion.blob=bytes.toString('base64');
   await settings.evaluate(({damaged,scope})=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(damaged)],'bad-android-motion.json',{type:'application/json'}),scope),{damaged,scope});
   await settings.waitForFunction(()=>document.querySelector('#toastMsg,#toastBox')?.textContent.includes('SHA-256'),null,{timeout:15000});
   assert.deepEqual(Buffer.from((await read([ids[1]]))[0]),clip,'tampered import cannot replace the original video');

 }
 await settings.close();
 identity='MAO-BBBBBBBBBBBB';await p.goto(server.origin+'/chat/v21/r21.html?page=moments');await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.accountId==='MAO-BBBBBBBBBBBB'&&window.PhoneStorage?.MediaRepository);
 assert.equal(await p.evaluate(async id=>(await new PhoneStorage.MediaRepository().getBlob(id)).ok,ids[1]),false);
 assert.equal(completions,0);assert.deepEqual(errors,[]);
 console.log('PASS',apple?'WebKit':'Chromium','standard JPEG/APP1 XMP + padding, stuffed/restart and progressive JPEG, exact original parts, rejected '+invalid.length+' unsafe/invalid variants, 8 viewport fit, rejected corrupt-H264/7s/oversize original before draft add (eight existing unchanged), conflict, nine-full cap, real chat/moments playback, failed storage rollback, hidden editor retry, stale conversation, ordinary static path, backup and account isolation, 0 API');
}finally{await browser.close();await server.close();rmSync(temp,{recursive:true,force:true});}
