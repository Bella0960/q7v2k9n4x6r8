import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer({root:process.env.DIST||'dist'}),profile=apple?mkdtempSync(join(tmpdir(),'music-media-wpe-')):null,opts={...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'};
const browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
const ctx=apple?await webkit.launchPersistentContext(profile,opts):await browser.newContext(opts);
const wav=()=>{const n=64000,b=Buffer.alloc(44+n*2);b.write('RIFF');b.writeUInt32LE(36+n*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);return b;};
try{
 await ctx.route('**/*',r=>{let u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MUSIC-MEDIA-TEST',role:'user',status:'active'}}});return r.continue();});
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(server.origin+'/music/music.html');
 await page.locator('#musicImport').setInputFiles(['A','B'].map(name=>({name:name+'.wav',mimeType:'audio/wav',buffer:wav()})));
 await page.waitForFunction(()=>tracks.length===2&&playing&&!audio.paused);
 const ids=await page.evaluate(()=>Object.fromEntries(tracks.map(t=>[t.name,t.id])));
 await page.evaluate(id=>playTrack(id),ids.A);
 const png=async(color,name)=>({name:name+'.png',mimeType:'image/png',buffer:Buffer.from(await page.evaluate(color=>{let c=document.createElement('canvas');c.width=32;c.height=32;let g=c.getContext('2d');g.fillStyle=color;g.fillRect(0,0,32,32);return c.toDataURL('image/png').split(',')[1];},color),'base64')});
 const red=await png('red','red'),green=await png('green','green'),blue=await png('blue','blue'),yellow=await png('yellow','yellow'),bad={name:'bad.png',mimeType:'image/png',buffer:Buffer.from('not PNG')};
 const selectCover=async(id,file)=>{await page.evaluate(id=>{musicPendingCoverTrackId=musicAssetToken('cover',id);},id);await page.locator('#coverUpload').setInputFiles(file);};
 const map=()=>page.evaluate(()=>musicReadMap(MUSIC_COVERS_KEY));
 const waitMap=async(id,old)=>page.waitForFunction(({id,old})=>!!musicAssetValue('cover',id)&&musicAssetValue('cover',id)!==old,{id,old});
 const readBytes=async(id)=>page.evaluate(async id=>{let r=await musicMedia.getBlob(id);return r.ok?Array.from(new Uint8Array(await r.value.arrayBuffer())):null;},id);
 await selectCover(ids.A,red);await waitMap(ids.A,null);const old=(await map())[ids.A];assert.deepEqual(await readBytes(old),Array.from(red.buffer));
 await selectCover(ids.A,bad);await page.waitForFunction(()=>document.getElementById('musicToast').textContent.includes('图片无法解码'));assert.equal((await map())[ids.A],old);assert.deepEqual(await readBytes(old),Array.from(red.buffer));
 // delay real completed putBlob for selected filenames; stores genuine bytes before waiting
 await page.evaluate(()=>{window.gates={};const put=musicMedia.putBlob.bind(musicMedia);musicMedia.putBlob=async(file,opts)=>{const result=await put(file,opts);if(/^green|^blue|^yellow/.test(file.name))await new Promise(resolve=>gates[file.name]=resolve);return result;};});
 await selectCover(ids.A,green);await page.waitForFunction(()=>typeof gates['green.png']==='function');
 await selectCover(ids.A,blue);await page.waitForFunction(()=>typeof gates['blue.png']==='function');
 await page.evaluate(()=>gates['blue.png']());await waitMap(ids.A,old);const winner=(await map())[ids.A];
 await page.evaluate(()=>gates['green.png']());await page.waitForTimeout(250);assert.equal((await map())[ids.A],winner);assert.deepEqual(await readBytes(winner),Array.from(blue.buffer));
 // distinct tracks concurrent, finishing reverse order preserves both fields
 await selectCover(ids.A,yellow);await page.waitForFunction(()=>typeof gates['yellow.png']==='function');
 await selectCover(ids.B,red);await waitMap(ids.B,null);const other=(await map())[ids.B];
 await page.evaluate(()=>gates['yellow.png']());await waitMap(ids.A,winner);const next=(await map())[ids.A];
 assert.equal((await map())[ids.B],other);assert.deepEqual(await readBytes(next),Array.from(yellow.buffer));assert.deepEqual(await readBytes(other),Array.from(red.buffer));
 // Simulate a competing tab committing a valid referenced asset before the old write completes.
 await page.evaluate(()=>{delete gates['green.png'];});await selectCover(ids.A,green);await page.waitForFunction(()=>typeof gates['green.png']==='function');
 await page.evaluate(async ({id,asset})=>{const linked=await musicMedia.addRef(asset,'music-cover',id);if(!linked.ok)throw Error('could not stage second tab');const m=musicReadMap(MUSIC_COVERS_KEY);m[id]=asset;musicWriteMap(MUSIC_COVERS_KEY,m);},{id:ids.A,asset:other});
 await page.evaluate(()=>gates['green.png']());await page.waitForTimeout(250);assert.equal((await map())[ids.A],other);assert.deepEqual(await readBytes(other),Array.from(red.buffer));
 // Force the map write itself to fail; old valid mapping and bytes must survive.
 await page.evaluate(()=>{window.originalWriteMap=musicWriteMap;musicWriteMap=function(key,map){if(key===MUSIC_COVERS_KEY)throw Error('test storage write failure');return originalWriteMap(key,map);};delete gates['blue.png'];});
 await selectCover(ids.A,blue);await page.waitForFunction(()=>typeof gates['blue.png']==='function');await page.evaluate(()=>gates['blue.png']());
 await page.waitForFunction(()=>document.getElementById('musicToast').textContent.includes('test storage write failure'));
 await page.evaluate(()=>musicWriteMap=originalWriteMap);assert.equal((await map())[ids.A],other);assert.deepEqual(await readBytes(other),Array.from(red.buffer));
 // Simulated scope turnover during a pending upload: use a different identity object but
 // do not operate on a real account. The old result must not write a map in the new scope.
 await page.evaluate(()=>{delete gates['green.png'];});await selectCover(ids.A,green);await page.waitForFunction(()=>typeof gates['green.png']==='function');
 await page.evaluate(()=>{window.testOldAccount=window.__MAO_ACCOUNT_SCOPE__;window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:'OTHER-SYNTHETIC'};gates['green.png']();});
 await page.waitForTimeout(250);await page.evaluate(()=>window.__MAO_ACCOUNT_SCOPE__=testOldAccount);
 assert.equal((await map())[ids.A],other);assert.deepEqual(await readBytes(other),Array.from(red.buffer));
 // Give A a new distinct valid cover again for the late-read scenario.
 await page.evaluate(()=>{delete gates['yellow.png'];});await selectCover(ids.A,yellow);await page.waitForFunction(()=>typeof gates['yellow.png']==='function');await page.evaluate(()=>gates['yellow.png']());await waitMap(ids.A,other);
 // late cover read on A cannot paint after B selected
 await page.evaluate(()=>{const get=musicMedia.getBlob.bind(musicMedia);window.readGate=null;musicMedia.getBlob=async(id)=>{const v=await get(id);if(id===musicAssetValue('cover',tracks.find(t=>t.name==='A').id)&&!window.readGate)await new Promise(resolve=>readGate=resolve);return v;};});
 await page.evaluate(id=>{musicDisplayedCoverAsset=null;musicApplyCurrentCover();},ids.A);await page.waitForFunction(()=>typeof readGate==='function');
 await page.evaluate(id=>playTrack(id),ids.B);await page.waitForFunction(id=>musicDisplayedCoverTrack===id&&musicDisplayedCoverAsset===musicAssetValue('cover',id),ids.B);
 await page.evaluate(()=>readGate());await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>musicDisplayedCoverAsset),other);
 // lyrics target bound before picker; file.text resolution intentionally follows track switch
 await page.evaluate(id=>{musicPendingLyrics=musicAssetToken('lyrics',id);const read=File.prototype.text;File.prototype.text=function(){const p=read.call(this);return p.then(text=>new Promise(resolve=>window.lyricGate=()=>resolve(text)));};},ids.A);
 await page.locator('#lyricsUpload').setInputFiles({name:'A.lrc',mimeType:'text/plain',buffer:Buffer.from('[00:01]独立歌词 A')});
 await page.waitForFunction(()=>typeof lyricGate==='function');await page.evaluate(()=>lyricGate());
 await page.waitForFunction(id=>musicReadMap(MUSIC_LYRICS_KEY)[id]?.lines[0]==='独立歌词 A',ids.A);
 assert.doesNotMatch(await page.locator('#lyrics').textContent(),/独立歌词 A/);
 // background reset overtakes a slower upload, valid original is never overwritten.
 await page.locator('#musicBackgroundUpload').setInputFiles(red);await page.waitForFunction(()=>localStorage.getItem(MUSIC_BACKGROUND_KEY));
 const bgOld=await page.evaluate(()=>localStorage.getItem(MUSIC_BACKGROUND_KEY));assert.deepEqual(await readBytes(bgOld),Array.from(red.buffer));
 await page.evaluate(()=>{musicPendingBackground=musicAssetToken('background','music-page');delete gates['green.png'];});
 await page.locator('#musicBackgroundUpload').setInputFiles(green);await page.waitForFunction(()=>typeof gates['green.png']==='function');
 page.once('dialog',d=>d.accept());await page.evaluate(()=>resetMusicBackground());await page.evaluate(()=>gates['green.png']());await page.waitForTimeout(250);
 assert.equal(await page.evaluate(()=>localStorage.getItem(MUSIC_BACKGROUND_KEY)),null);
 assert.equal(await page.locator('.app').evaluate(el=>el.style.backgroundImage),'');
 assert.deepEqual(errors,[]);console.log(JSON.stringify({engine:apple?'webkit':'chromium',realPng:4,invalidPreserved:true,sameTrackLastWins:true,otherTrackMerged:true,lateReadRejected:true,lyricsTarget:true,backgroundResetWins:true,crossTabCompare:true,storageFailurePreserved:true,scopeChangeRejected:true}));
}finally{await ctx.close();await browser?.close();if(profile)rmSync(profile,{recursive:true,force:true});await server.close();}
