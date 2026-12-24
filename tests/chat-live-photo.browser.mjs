import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const fixture=mkdtempSync(join(tmpdir(),'mao-live-fixture-'));
execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=size=160x120:rate=12','-t','2','-an','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',join(fixture,'clip.mp4')]);
execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=size=160x120:rate=1','-frames:v','1','-threads','1',join(fixture,'cover.png')]);
const photo=readFileSync(join(fixture,'cover.png')),clip=readFileSync(join(fixture,'clip.mp4'));
const photoFile={name:'cover.png',mimeType:'image/png',buffer:photo},clipFile={name:'clip.mp4',mimeType:'video/mp4',buffer:clip};
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer();
const browser=await(apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'});
 let identity='MAO-AAAAAAAAAAAA',apiCalls=0;
 await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();
   if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:identity,role:'user',status:'active'}}});
   if(u.pathname.startsWith('/api/')){apiCalls++;return r.fulfill({json:{ok:false}});}
   if(!u.pathname.endsWith('.html'))return r.continue();
   const response=await r.fetch(),tags='<meta name="mao-account-id" content="'+identity+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>';
   return r.fulfill({response,body:(await response.text()).replace(/<head[^>]*>/i,h=>h+tags)});
 });
 const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(server.origin+'/chat/v21/r21.html');
 await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true);
 await p.evaluate(()=>{localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'a',name:'甲',persona:'安静'},{id:'b',name:'乙',persona:'活泼'}]));localStorage.setItem('myProfile',JSON.stringify({nickname:'测试者'}));});
 const open=async id=>{await p.goto(server.origin+'/chat/v21/r21.html?chat='+id+'&type=role');await p.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id&&document.querySelector('#p-chat.active'),id);};
 await open('a');
 console.log('decoder',await p.evaluate(()=>document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"')));
 const select=async(pf=photoFile,vf=clipFile)=>{
   await p.locator('#plusBtn').click();
   const btn=p.locator('#matrixExtra [data-extra="18"]');
   await p.locator('#matrixExtra .folder .folder-head').first().click();
   await btn.click();
   await p.locator('#chatLiveCover').setInputFiles(pf);await p.locator('#chatLiveClip').setInputFiles(vf);
 };
 const send=()=>p.locator('#chatLiveSend').click();
 const raw=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_a')||'[]'));
 await p.evaluate(()=>{let orig=MaoV21Chat.sendLivePhoto;MaoV21Chat.sendLivePhoto=async function(...args){window.__liveOutcome=await orig.apply(this,args);return window.__liveOutcome};});
 await select();await send();
 await p.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_history_a')||'[]').some(x=>x.livePhoto),null,{timeout:12000}).catch(async e=>{console.log('FAILED SEND',await p.evaluate(()=>({error:document.querySelector('#chatLivePhotoError')?.textContent,outcome:window.__liveOutcome,scope:window.__MAO_ACCOUNT_SCOPE__?.accountId,history:localStorage.getItem('chat_history_a')})),errors);throw e});
 await p.waitForFunction(()=>!document.querySelector('#overlay.active #chatLivePhotoPicker'));
 const row=(await raw()).find(x=>x.livePhoto);assert.equal(row.type,'image');assert.equal(row.livePhoto.durationMs,2000);assert.equal(row.livePhoto.source,'paired-files');
 const ids=[row.photoAssetId,row.livePhoto.videoAssetId];
 const bytes=await p.evaluate(async ids=>{const repo=new PhoneStorage.MediaRepository();return Promise.all(ids.map(async id=>{const r=await repo.getBlob(id);return Array.from(new Uint8Array(await r.value.arrayBuffer()));}));},ids);
 assert.deepEqual(Buffer.from(bytes[0]),photo);assert.deepEqual(Buffer.from(bytes[1]),clip);
 await open('a');
 const thumb=p.locator('.live-photo-chat');await thumb.waitFor();
 assert.equal(await p.locator('video[src]').count(),0,'no automatic video loading');
 await thumb.click();const video=p.locator('#chatLiveVideo');await video.waitFor();
 await p.waitForFunction(()=>document.querySelector('#chatLiveVideo')?.src.startsWith('blob:'));
 const url=await video.evaluate(v=>v.src);
 await video.evaluate(v=>{v.muted=true;return v.play()});await p.waitForFunction(()=>document.querySelector('#chatLiveVideo')?.currentTime>0.12);
 await p.locator('#overlay.active .close').click();
 assert.equal(await video.evaluate(v=>v.paused&&!v.hasAttribute('src')),true);
 assert.equal(await p.evaluate(u=>fetch(u).then(()=>false,()=>true),url),true);
 // Invalid MP4 rejects; editor remains and nothing new persisted.
 await select(photoFile,{name:'bad.mp4',mimeType:'video/mp4',buffer:Buffer.from('invalid')});await send();
 await p.locator('#chatLivePhotoError').getByText('未发送：', {exact:false}).waitFor();
 assert.equal((await raw()).filter(x=>x.livePhoto).length,1);
 await p.locator('#overlay.active .close').click();
 // Actual second resource write failure rolls back first ref but preserves shared originals.
 await select();await p.evaluate(()=>{const C=PhoneStorage.MediaRepository.prototype;window.origPut=C.putBlob;C.putBlob=function(bytes,o){if(o.livePhotoVideo)return Promise.resolve({ok:false});return window.origPut.call(this,bytes,o)}});
 await send();await p.locator('#chatLivePhotoError').getByText('未发送：',{exact:false}).waitFor();
 assert.equal((await raw()).filter(x=>x.livePhoto).length,1);
 await p.evaluate(()=>PhoneStorage.MediaRepository.prototype.putBlob=window.origPut);await p.locator('#overlay.active .close').click();
 assert.equal(await p.evaluate(async ids=>(await Promise.all(ids.map(x=>new PhoneStorage.MediaRepository().getBlob(x)))).every(x=>x.ok),ids),true);
 // Two identical pairs are two messages but share immutable assets.
 await select();await send();await p.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_history_a')||'[]').filter(x=>x.livePhoto).length===2);
 assert.deepEqual((await raw()).filter(x=>x.livePhoto).map(x=>x.photoAssetId),[ids[0],ids[0]]);
 const baseline=apiCalls;
 // Changing conversation while a delayed stage is pending must never send.
 await select();await p.evaluate(()=>{const C=PhoneStorage.MediaRepository.prototype;window.origPut=C.putBlob;C.putBlob=async function(bytes,o){const r=await window.origPut.call(this,bytes,o);if(o.livePhotoVideo)await new Promise(resolve=>{window.__releaseLiveStage=resolve});return r};});
 await send();await p.waitForFunction(()=>typeof window.__releaseLiveStage==='function');
 await p.evaluate(()=>{MaoV21Chat.open({id:'b',type:'role',name:'乙'});window.__releaseLiveStage();PhoneStorage.MediaRepository.prototype.putBlob=window.origPut});
 await p.waitForTimeout(400);assert.equal((await raw()).filter(x=>x.livePhoto).length,2);assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_b')||'[]')),[]);
 assert.equal(apiCalls,baseline);
 await open('a');
 const settings=await ctx.newPage();settings.on('dialog',d=>d.accept());await settings.goto(server.origin+'/settings/settings.html');await settings.waitForFunction(()=>!!window.MAOMAOBackupEngine);
 await settings.evaluate(()=>{window.exports=[];const orig=URL.createObjectURL.bind(URL);URL.createObjectURL=function(b){if(b.type==='application/json')window.exports.push(b.text());return orig(b)};HTMLAnchorElement.prototype.click=function(){};});
 const backup=await settings.evaluate(async()=>{await MAOMAOBackupEngine.exportScope('chats');return JSON.parse(await window.exports.at(-1))});
 assert.ok(backup.__backup.complete,JSON.stringify(backup.__backup.manifest));
 assert.ok(JSON.parse(backup.data.chat_history_a).some(x=>x.livePhoto));
 for(const [i,id] of ids.entries())assert.equal(backup.indexedDB['maomao-assets'].blobs.find(x=>x.assetId===id).blob,(i?clip:photo).toString('base64'));
 const bad=structuredClone(backup);const body=bad.indexedDB['maomao-assets'].blobs.find(x=>x.assetId===ids[1]);let altered=Buffer.from(body.blob,'base64');altered[altered.length-1]^=1;body.blob=altered.toString('base64');
 await settings.evaluate(b=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(b)],'bad-live.json',{type:'application/json'}),'chats'),bad);
 await settings.waitForFunction(()=>document.querySelector('#toastMsg,#toastBox')?.textContent.includes('SHA-256'),null,{timeout:15000});
 const absent=structuredClone(backup);absent.indexedDB['maomao-assets'].blobs=absent.indexedDB['maomao-assets'].blobs.filter(x=>x.assetId!==ids[1]);
 await settings.evaluate(b=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(b)],'missing-live.json',{type:'application/json'}),'chats'),absent);
 const rejected=await settings.evaluate(()=>document.querySelector('#toastMsg,#toastBox')?.textContent||'');assert.match(rejected,/动态照片|媒体|完整|缺失|数量|校验|拒绝|无法|错误/);assert.ok(!rejected.includes('导入成功'));
 assert.equal(await p.evaluate(async id=>(await new PhoneStorage.MediaRepository().getBlob(id)).ok,ids[1]),true);
 await settings.close();
 // Lifecycle audit through the formal message menu, actual asset references and real playback.
 await open('a');
 const refOwner=(id,mid)=>'MAO-AAAAAAAAAAAA:role:'+id+':'+mid;
 const references=async(id,mid)=>p.evaluate(async owner=>{const r=await new PhoneStorage.MediaRepository().listByOwner('chat-message',owner);return r.value.map(x=>x.assetId).sort();},refOwner(id,mid));
 const viewIndex=async mid=>p.evaluate(mid=>{const s=window.__MAO_V21_R21_STATE__;return s.messages[s.contact].findIndex(x=>x.mid===mid);},mid);
 const menu=async mid=>{const index=await viewIndex(mid);assert.ok(index>=0);await p.evaluate(i=>window.messageMenu(i),index);await p.locator('#overlay.active #r12Menu').waitFor();};
 const recall=async mid=>{
   await menu(mid);await p.locator('#r12Menu button').filter({hasText:'撤回'}).click();await p.locator('#confirmAction').click();
   await p.waitForFunction(mid=>{const r=JSON.parse(localStorage.getItem('chat_history_'+MaoV21Chat.current().id)||'[]').find(x=>x.mid===mid);return r?.type==='recalled'&&!r.livePhoto&&!r.photoAssetId;},mid);
 };
 const oldA=(await raw()).filter(x=>x.livePhoto);assert.equal(oldA.length,2);
 assert.deepEqual(await references('a',oldA[0].mid),[...ids].sort());assert.deepEqual(await references('a',oldA[1].mid),[...ids].sort());
 // Ordinary photo uses the same existing blob through the formal old media API.
 const ordinary=await p.evaluate(async({base})=>{const blob=await(await fetch(base)).blob(),media=await MaoV21Chat.prepareOutgoingMedia(blob,'image/png');if(!media.ok)throw Error('old media write failed');return (await MaoV21Chat.appendOutgoing({type:'image',mid:media.mid,photoAssetId:media.assetId,text:'[普通共享原图]'})).message;},{base:'data:image/png;base64,'+photo.toString('base64')});
 assert.equal(ordinary.photoAssetId,ids[0]);assert.deepEqual(await references('a',ordinary.mid),[ids[0]]);
 await menu(oldA[0].mid);await p.locator('#r12Menu button').filter({hasText:'转发'}).click();
 await p.locator('#overlay.active .add-option').filter({hasText:'乙'}).click();
 await p.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_history_b')||'[]').some(x=>x.livePhoto&&x.forwarded));
 const forwarded=await p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_b')).find(x=>x.livePhoto&&x.forwarded));
 assert.equal(forwarded.photoAssetId,ids[0]);assert.equal(forwarded.livePhoto.videoAssetId,ids[1]);
 assert.deepEqual(await references('b',forwarded.mid),[...ids].sort());
 await recall(oldA[0].mid);
 await p.waitForFunction(async owner=>(await new PhoneStorage.MediaRepository().listByOwner('chat-message',owner)).value.length===0,refOwner('a',oldA[0].mid));
 assert.deepEqual(await references('a',oldA[1].mid),[...ids].sort());
 async function playMid(mid){
   const index=await viewIndex(mid);await p.locator('#chatStream [data-archive-message="'+index+'"] .live-photo-chat').click();
   const video=p.locator('#chatLiveVideo');await p.waitForFunction(()=>document.querySelector('#chatLiveVideo')?.src.startsWith('blob:'));
   await video.evaluate(v=>{v.muted=true;return v.play()});await p.waitForFunction(()=>document.querySelector('#chatLiveVideo')?.currentTime>0.12);
   await p.locator('#overlay.active .close').click();
 }
 await playMid(oldA[1].mid);
 await recall(oldA[1].mid);await p.waitForFunction(async owner=>(await new PhoneStorage.MediaRepository().listByOwner('chat-message',owner)).value.length===0,refOwner('a',oldA[1].mid));
 await open('b');await playMid(forwarded.mid);assert.deepEqual(await references('b',forwarded.mid),[...ids].sort());
 await recall(forwarded.mid);await p.waitForFunction(async id=>!(await new PhoneStorage.MediaRepository().getBlob(id)).ok,ids[1]);
 assert.deepEqual(await references('b',forwarded.mid),[]);
 assert.equal(await p.evaluate(async id=>(await new PhoneStorage.MediaRepository().getBlob(id)).ok,ids[0]),true,'shared ordinary image stays after last Live recall');
 await open('a');assert.deepEqual(await references('a',ordinary.mid),[ids[0]]);await recall(ordinary.mid);
 await p.waitForFunction(async id=>!(await new PhoneStorage.MediaRepository().getBlob(id)).ok,ids[0]);
 assert.deepEqual(await references('a',ordinary.mid),[]);
 await select();await send();await p.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_history_a')||'[]').some(x=>x.livePhoto));
 assert.equal(await p.evaluate(async id=>(await new PhoneStorage.MediaRepository().getBlob(id)).ok,ids[1]),true);
 identity='MAO-BBBBBBBBBBBB';await p.goto(server.origin+'/chat/v21/r21.html?page=moments');await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.accountId==='MAO-BBBBBBBBBBBB'&&window.__MAO_ACCOUNT_SCOPE__?.ready===true&&typeof window.PhoneStorage?.MediaRepository==='function');
 assert.equal(await p.evaluate(async id=>(await new PhoneStorage.MediaRepository().getBlob(id)).ok,ids[1]),false);
 assert.deepEqual(errors,[]);
 console.log('PASS',apple?'WebKit':'Chromium','actual H264 pair, exact both blobs, no preload, real playback, release, broken/failed pair, repeat dedup, stale conversation, actual menu forward and dual-owner refs, recall shared assets preserve/clean lifecycle, account isolation, real backup tamper guard');
}finally{await browser.close();await server.close();rmSync(fixture,{recursive:true,force:true});}
