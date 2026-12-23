import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer({root:'dist'}),profile=apple?mkdtempSync(join(tmpdir(),'music-disc-wpe-')):null,opts={...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'no-preference'};
const browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
const ctx=apple?await webkit.launchPersistentContext(profile,opts):await browser.newContext(opts);
const wav=()=>{const n=80000,b=Buffer.alloc(44+n*2);b.write('RIFF');b.writeUInt32LE(36+n*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);return b;};
try{
 await ctx.route('**/*',r=>{let u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MUSIC-DISC-TEST',role:'user',status:'active'}}});return r.continue();});
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(server.origin+'/music/music.html');
 await page.locator('#musicImport').setInputFiles(['A','B'].map(name=>({name:name+'.wav',mimeType:'audio/wav',buffer:wav()})));await page.waitForFunction(()=>tracks.length===2&&playing&&!audio.paused);
 const ids=await page.evaluate(()=>Object.fromEntries(tracks.map(t=>[t.name,t.id])));
 await page.evaluate(()=>{hideNP();switchTab('search');});
 if(process.env.BASELINE==='1'){
   assert.equal(await page.locator('#chipRow .chip[data-tag=ambient]').count(),1);
   await page.locator('#chipRow .chip[data-tag=ambient]').tap();assert.equal(await page.locator('#search-results .track-item').count(),0);
   assert.equal(await page.evaluate(()=>tracks.some(t=>Array.isArray(t.tags)&&t.tags.length>0)),false);
   console.log(JSON.stringify({engine:apple?'webkit':'chromium',baseline:true,realImportedTracks:2,deadAmbientChip:true}));
 }else{
   assert.equal(await page.locator('#chipRow .chip[data-tag=ambient]').count(),0,'no invented category for untagged songs');
   await page.evaluate(id=>playTrack(id),ids.B);await page.waitForFunction(()=>tracks[currentIdx]?.name==='B'&&playing);
   page.once('dialog',d=>d.accept('ambient, 冬天, piano, ambient'));await page.evaluate(()=>editMusicTags());
   assert.deepEqual(await page.evaluate(()=>tracks[currentIdx].tags),['ambient','冬天','piano']);
   await page.evaluate(()=>{hideNP();switchTab('search');});
   await page.locator('#chipRow .chip[data-tag=ambient]').tap();assert.equal(await page.locator('#search-results .track-item .t-name').textContent(),'B');
   await page.locator('#chipRow .chip[data-tag="冬天"]').tap();assert.equal(await page.locator('#search-results .track-item .t-name').textContent(),'B');
   await page.evaluate(()=>{applySearchFilter();});assert.equal(await page.locator('#search-results .track-item .t-name').textContent(),'B');
   await page.reload();await page.waitForFunction(()=>tracks.length===2);assert.deepEqual(await page.evaluate(()=>tracks.find(t=>t.name==='B').tags),['ambient','冬天','piano']);
   await page.evaluate(id=>playTrack(id),ids.B);await page.waitForFunction(()=>tracks[currentIdx]?.name==='B'&&playing);
   page.once('dialog',d=>d.dismiss());await page.evaluate(()=>editMusicTags());assert.deepEqual(await page.evaluate(()=>tracks[currentIdx].tags),['ambient','冬天','piano']);
   // Existing tag metadata survives a storage write rejection.
   await page.evaluate(()=>{window.oldMusicTagSave=saveLocalTracksMeta;saveLocalTracksMeta=()=>{throw Error('storage denied');};});
   page.once('dialog',d=>d.accept('other'));await page.evaluate(()=>editMusicTags());assert.deepEqual(await page.evaluate(()=>tracks[currentIdx].tags),['ambient','冬天','piano']);
   await page.evaluate(()=>saveLocalTracksMeta=oldMusicTagSave);
   console.log(JSON.stringify({engine:apple?'webkit':'chromium',baseline:false,realImportedTracks:2,multipleTags:true,tagFilter:true,persisted:true,cancelPreserved:true,rejectedWritePreserved:true}));
 }
 assert.deepEqual(errors,[]);
}finally{await ctx.close();await browser?.close();if(profile)rmSync(profile,{recursive:true,force:true});await server.close();}
