import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',server=await startPwaBuiltServer({root:'dist'}),profile=apple?mkdtempSync(join(tmpdir(),'music-thumb-wpe-')):null,opts={...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'};
const browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
const ctx=apple?await webkit.launchPersistentContext(profile,opts):await browser.newContext(opts);
const wav=()=>{const n=80000,b=Buffer.alloc(44+n*2);b.write('RIFF');b.writeUInt32LE(36+n*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);return b;};
try{
 await ctx.route('**/*',r=>{let u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MUSIC-LIFECYCLE-TEST',role:'user',status:'active'}}});return r.continue();});
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(server.origin+'/music/music.html');
 await page.locator('#musicImport').setInputFiles(Array.from({length:20},(_,i)=>({name:'Song'+i+'.wav',mimeType:'audio/wav',buffer:wav()})));
 await page.waitForFunction(()=>tracks.length===20&&playing&&!audio.paused);
 await page.evaluate(async()=>{
   const map={};let i=0;
   for(const t of tracks){let c=document.createElement('canvas');c.width=c.height=256;let g=c.getContext('2d');g.fillStyle='hsl('+((i++)*17)+',70%,40%)';g.fillRect(0,0,256,256);
   let b=await new Promise(r=>c.toBlob(r,'image/png'));let stored=await musicMedia.putBlob(b,{type:'image',mimeType:'image/png',ownerType:'music-cover',ownerId:t.id});if(!stored.ok)throw Error(stored.error.message);map[t.id]=stored.value.assetId;}
   musicWriteMap(MUSIC_COVERS_KEY,map);
   window.reads=0;const original=musicMedia.getBlob.bind(musicMedia);musicMedia.getBlob=async id=>{reads++;const result=await original(id);if(window.holdNext){window.holdNext=false;await new Promise(resolve=>window.releaseRead=resolve);}return result;};
   hideNP();switchTab('search');applySearchFilter();
 });
 await page.waitForFunction(()=>document.querySelectorAll('#search-results .t-cover img').length>=4&&!musicThumbBusy);
 const first=await page.evaluate(()=>({count:document.querySelectorAll('#search-results .t-cover img').length,read:reads,bytes:musicThumbBytes,cache:musicCoverUrlCache.size,first:!!document.querySelector('#search-results .t-cover img')}));
 assert.ok(first.count<20&&first.cache===first.count&&first.bytes<=4*1024*1024);
 await page.locator('#page-search .content').evaluate(el=>el.scrollTop=el.scrollHeight);
 await page.waitForFunction(()=>!document.querySelector('#search-results .track-item:first-child .t-cover img')&&document.querySelector('#search-results .track-item:last-child .t-cover img')&&!musicThumbBusy);
 await page.evaluate(()=>{window.holdNext=true;window.releaseRead=null;document.querySelector('#page-search .content').scrollTop=0;});
 await page.waitForFunction(()=>typeof releaseRead==='function');
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});
 const hidden=await page.evaluate(()=>({read:reads,cache:musicCoverUrlCache.size,bytes:musicThumbBytes,queue:musicThumbQueue.length}));assert.deepEqual({...hidden,read:0},{read:0,cache:0,bytes:0,queue:0});
 await page.evaluate(()=>releaseRead());await page.waitForTimeout(300);
 assert.deepEqual(await page.evaluate(()=>({read:reads,cache:musicCoverUrlCache.size,bytes:musicThumbBytes})),{read:hidden.read,cache:0,bytes:0});
 await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
 await page.waitForFunction(()=>document.querySelectorAll('#search-results .t-cover img').length>=4&&!musicThumbBusy);
 // Filter remains selected when artwork refreshes, and hidden lyrics cannot scroll.
 await page.locator('#searchInput').fill('Song3');await page.waitForFunction(()=>document.querySelectorAll('#search-results .track-item').length===1);
 await page.evaluate(()=>{renderRecent();applySearchFilter();renderFav();});
 assert.equal(await page.locator('#search-results .track-item').count(),1);
 await page.evaluate(()=>{const t=tracks[currentIdx];t.lyrics=['one','two','three'];t.lyricTimes=[0,2,4];renderTrackLyrics(t);window.showLyrics=true;applyLyricsVisibility();window.lyricScrolls=0;const old=Element.prototype.scrollIntoView;Element.prototype.scrollIntoView=function(args){if(this.classList.contains('lyric-line'))lyricScrolls++;return old.call(this,args);};window.lastLyricLine=-1;showNP();audio.currentTime=3;musicSyncPlaybackUI();});
 const visibleScroll=await page.evaluate(()=>lyricScrolls);assert.ok(visibleScroll>0);
 await page.evaluate(()=>{hideNP();audio.currentTime=5;musicSyncPlaybackUI();});assert.equal(await page.evaluate(()=>lyricScrolls),visibleScroll);
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));audio.currentTime=1;musicSyncPlaybackUI();});
 assert.equal(await page.evaluate(()=>lyricScrolls),visibleScroll);
 await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
 assert.deepEqual(errors,[]);console.log(JSON.stringify({engine:apple?'webkit':'chromium',first: first,hidden: hidden,realPng:20,actualWav:20,scrollOutRelease:true,lateReadCanceled:true,hiddenLyricsStopped:true}));
}finally{await ctx.close();await browser?.close();if(profile)rmSync(profile,{recursive:true,force:true});await server.close();}
