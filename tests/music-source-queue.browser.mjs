import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit', server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const profile=apple?mkdtempSync(join(tmpdir(),'music-queue-wpe-')):null, opts={...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'};
const browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
const ctx=apple?await webkit.launchPersistentContext(profile,opts):await browser.newContext(opts);
const wav=()=>{const n=48000,b=Buffer.alloc(44+n*2);b.write('RIFF');b.writeUInt32LE(36+n*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);return b;};
try {
 await ctx.route('**/*',r=>{let u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MUSIC-QUEUE-TEST',role:'user',status:'active'}}});return r.continue();});
 const page=await ctx.newPage(), errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(server.origin+'/music/music.html');
 await page.locator('.mini-player .m-ctrl').tap();await page.locator('#npOverlay.show').waitFor();
 assert.equal(await page.locator('#importSheet').evaluate(e=>getComputedStyle(e).pointerEvents),'auto','empty mini opens visible import');
 await page.locator('#musicImport').setInputFiles(['A','B','C'].map(name=>({name:name+'.wav',mimeType:'audio/wav',buffer:wav()})));
 await page.waitForFunction(()=>tracks.length===3&&playing&&!audio.paused);
 const ids=await page.evaluate(()=>Object.fromEntries(tracks.map(t=>[t.name,t.id])));
 // Force RNG to pick the current full-library position; Shuffle must still start a different track.
 const oldId=await page.evaluate(()=>tracks[currentIdx].id);
 await page.evaluate(()=>{let at=currentIdx,n=tracks.length,old=Math.random;Math.random=()=>Math.min(.999,(at+.1)/n);try{shufflePlay();}finally{Math.random=old;}});
 await page.waitForFunction(id=>tracks[currentIdx]?.id!==id&&playing&&!audio.paused,oldId);
 await page.evaluate(()=>toggleShuffle());

 const actual=async (name)=>page.waitForFunction(name=>tracks[currentIdx]?.name===name&&playing&&!audio.paused,name);
 const queue=async()=>page.evaluate(()=>({ids:musicPlaybackQueue.ids,order:musicPlaybackQueue.order,source:musicPlaybackQueue.source}));
 await page.evaluate(ids=>{localStorage.music_playlists_v1=JSON.stringify({'Two':[ids.C,ids.A]});hideNP();switchTab('library');},ids);
 await page.locator('[aria-label="曲库选项"]').tap();await page.getByRole('button',{name:'Two · 2 首'}).tap();
 assert.equal(await page.locator('#musicPlaylistTitle').innerText(),'Two');
 await page.locator('#musicPlaylistView .navbar button').first().tap();
 await page.getByRole('button',{name:'Two · 2 首'}).tap();await page.getByRole('button',{name:/C —/}).tap();
 await actual('C');assert.deepEqual((await queue()).ids,[ids.C,ids.A]);
 await page.evaluate(()=>showQueue());assert.equal(await page.locator('#queueBody .queue-item').count(),2);await page.evaluate(()=>closeQueue());
 await page.evaluate(()=>nextTrack());await actual('A');
 // actual media event: seek close to end, loop off must stop, not wrap
 await page.evaluate(()=>audio.currentTime=audio.duration-.15);
 await page.waitForFunction(()=>!playing&&audio.paused&&audio.ended);
 assert.equal(await page.evaluate(()=>tracks[currentIdx].name),'A');
 // list loop: resume last song then wrap on actual end
 await page.evaluate(()=>toggleLoop());await page.evaluate(()=>togglePlay());await actual('A');
 await page.evaluate(()=>audio.currentTime=audio.duration-.15);await actual('C');
 // single: actual native loop resumes same id when crossing end
 await page.evaluate(()=>toggleLoop());assert.equal(await page.evaluate(()=>audio.loop),true);
 await page.evaluate(()=>audio.currentTime=audio.duration-.15);
 await page.waitForFunction(()=>audio.currentTime<2&&playing&&!audio.paused);
 assert.equal(await page.evaluate(()=>tracks[currentIdx].name),'C');
 await page.evaluate(()=>toggleLoop());assert.equal(await page.evaluate(()=>audio.loop),false);
 // favorites closes layer and queues only real selected songs
 await page.evaluate(ids=>{hideNP();localStorage.music_fav_list=JSON.stringify([ids.A,ids.B]);showFav();},ids);
 await page.locator('#favList .track-item').first().tap();await actual('A');
 assert.equal(await page.locator('#favView').evaluate(e=>getComputedStyle(e).display),'none');assert.equal((await queue()).source,'favorites');
 await page.evaluate(()=>nextTrack());await actual('B');assert.deepEqual((await queue()).ids,[ids.A,ids.B]);
 // actual filtered search and continuation remain on the sole matched item
 await page.evaluate(()=>{hideNP();switchTab('search');});
 await page.locator('#searchInput').fill('C');await page.locator('#search-results .track-item').tap();await actual('C');
 assert.deepEqual((await queue()).ids,[ids.C]);await page.evaluate(()=>nextTrack());await actual('C');
 // Recent and Hotlist use pre-click history order and exclude unplayed B.
 await page.evaluate(ids=>{hideNP();localStorage.music_recent=JSON.stringify([ids.C,ids.A]);renderRecent();renderHotlist();switchTab('hotlist');},ids);
 await page.locator('#hotlist .rank-item').first().tap();await actual('C');
 assert.equal((await queue()).source,'hotlist');assert.deepEqual((await queue()).ids,[ids.C,ids.A]);
 await page.evaluate(()=>prevTrack());await actual('A');
 await page.evaluate(ids=>{hideNP();localStorage.music_recent=JSON.stringify([ids.C,ids.A]);renderRecent();renderHotlist();switchTab('home');},ids);
 await page.locator('#recent-list .track-item').first().tap();await actual('C');
 assert.equal((await queue()).source,'recent');assert.deepEqual((await queue()).ids,[ids.C,ids.A]);
 // Shuffle order contains all selected tracks exactly once; next/prev retraces actual order.
 await page.evaluate(ids=>{playTrack(ids.A,{source:'playlist',name:'Three',ids:[ids.A,ids.B,ids.C]});},ids);await actual('A');
 await page.evaluate(()=>toggleShuffle());const shuffle=await queue();
 assert.equal(shuffle.order[0],ids.A);assert.equal(new Set(shuffle.order).size,3);
 await page.evaluate(()=>nextTrack());await page.waitForFunction(id=>tracks[currentIdx]?.id===id&&playing,shuffle.order[1]);
 await page.evaluate(()=>prevTrack());await actual('A');
 await page.reload();await page.waitForFunction(()=>tracks.length===3&&tracks[currentIdx]?.name==='A');
 assert.deepEqual(await queue(),shuffle);assert.equal(await page.evaluate(()=>window.isShuffle),true);
 await page.locator('.mini-player .m-ctrl').tap();await actual('A');
 // A deliberately hidden document suppresses UI ticks, but real audio stops at the absolute deadline.
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});showTimer();setTimer(15);musicSleepDeadline=Date.now()+350;musicScheduleSleep();document.dispatchEvent(new Event('visibilitychange'));});
 assert.equal(await page.evaluate(()=>musicSleepUI),null);
 await page.waitForFunction(()=>!playing&&audio.paused&&musicSleepDeadline===0);
 await page.evaluate(()=>{delete document.hidden;closeTimer();});
 // history clearing asks, doesnt erase playback checkpoint or catalogue, including actual imported audio.
 const before=await page.evaluate(()=>({catalog:localStorage.music_local_tracks,state:localStorage.music_state}));
 page.once('dialog',d=>d.dismiss());await page.evaluate(()=>clearHistory());
 assert.ok(await page.evaluate(()=>readRecentIds().length));
 page.once('dialog',d=>d.accept());await page.evaluate(()=>clearHistory());
 const after=await page.evaluate(()=>({catalog:localStorage.music_local_tracks,state:localStorage.music_state,history:readRecentIds().length}));
 assert.deepEqual(after,{...before,history:0});assert.deepEqual(errors,[]);
 console.log(JSON.stringify({engine:apple?'webkit':'chromium',trueWav:3,sourceQueue:true,loop:true,sleep:true,history:true,entry:true}));
} finally {await ctx.close();await browser?.close();if(profile)rmSync(profile,{recursive:true,force:true});await server.close();}
