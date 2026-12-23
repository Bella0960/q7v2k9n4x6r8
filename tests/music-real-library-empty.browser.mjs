import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit', server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
const demo=/Charcoal|Brambles|Nightfall|Grey Skies|Deep Blue|Unsayable|SoundHelix|2012/;
function wav(){let n=24000,b=Buffer.alloc(44+n*2);b.write('RIFF');b.writeUInt32LE(36+n*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);return b;}
try{
 for(const width of [360,375,390,393,412,430,600,768]){
  const profile=apple?mkdtempSync(join(tmpdir(),'music-clean-wpe-')):null;
  const opts={...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width,height:844},serviceWorkers:'block'};
  const ctx=apple?await webkit.launchPersistentContext(profile,opts):await browser.newContext(opts);
  try {
   let requests=[],errors=[];
   await ctx.route('**/*',r=>{const u=new URL(r.request().url());requests.push(u.href);if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-MUSIC-CLEAN-001',role:'user',status:'active'}}});return r.continue();});
   await ctx.addInitScript(()=>{if(!sessionStorage.getItem('music_clean_seed')){sessionStorage.setItem('music_clean_seed','1');localStorage.music_local_tracks=JSON.stringify([{id:'demo_1',source:'remote',url:'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',name:'To Speak Of Solitude',artist:'Brambles'}]);localStorage.music_state=JSON.stringify({id:'demo_2',idx:1,time:64,playing:true});localStorage.music_recent=JSON.stringify(['demo_2']);localStorage.music_fav_list=JSON.stringify(['demo_3']);localStorage.music_playlists_v1=JSON.stringify({'旧演示引用':['demo_1']});}});
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(server.origin+'/music/music.html');
   await page.locator('#page-home.active').waitFor();await page.waitForFunction(()=>typeof window.MAOMAOMusicPlayback?.getState==='function');
   assert.equal(await page.evaluate(()=>tracks.length),0);
   assert.equal(await page.evaluate(()=>window.MAOMAOMusicPlayback.getState()),null);
   assert.equal(await page.locator('#recent-list .track-item').count(),0);
   // All tabs reachable by real touch; no visible fake placeholders or remote audio.
   for(const tab of ['search','library','hotlist','home']){
    await page.locator('[data-tab='+tab+']').tap();await page.locator('#page-'+tab+'.active').waitFor();
    assert.doesNotMatch(await page.locator('#page-'+tab).innerText(),demo);
   }
   assert.doesNotMatch(await page.locator('.mini-player').innerText(),demo);
   const geom=await page.evaluate(()=>{
     const hit=document.querySelector('.maomao-global-home-indicator-hit-target'),bar=document.querySelector('.tabbar'),mini=document.querySelector('.mini-player'),tabs=[...document.querySelectorAll('.tab')];
     const r=el=>{let x=el.getBoundingClientRect();return {top:x.top,bottom:x.bottom,height:x.height,left:x.left,right:x.right}};
     return {hit:r(hit),bar:r(bar),mini:r(mini),tabs:tabs.map(r),innerHeight:innerHeight,innerWidth:innerWidth,scrollWidth:document.documentElement.scrollWidth};
   });
   assert.ok(geom.tabs.every(t=>t.bottom<=geom.hit.top+0.5),'home line overlays navigation '+JSON.stringify(geom));
   assert.ok(geom.mini.bottom<=geom.bar.top+1,'mini overlays nav '+JSON.stringify(geom));
   assert.ok(geom.hit.bottom<=geom.innerHeight+.5 && geom.scrollWidth<=geom.innerWidth+1,JSON.stringify(geom));
   assert.ok(!requests.some(x=>/soundhelix/i.test(x)));
   if(width===390){
    // Explicit actual file import with a real name equal to the old example. Must preserve it!
    await page.locator('#musicImport').setInputFiles({name:'Unsayable.wav',mimeType:'audio/wav',buffer:wav()});
    await page.waitForFunction(()=>tracks.length===1&&tracks[0].name==='Unsayable');
    await page.waitForFunction(()=>window.MAOMAOMusicPlayback.getState()?.trackId===tracks[0].id);
    const imported=await page.evaluate(()=>({id:tracks[0].id,source:tracks[0].source,name:tracks[0].name,legacy:JSON.parse(localStorage.music_playlists_v1)}));
    assert.equal(imported.source,'local');assert.equal(imported.name,'Unsayable');assert.deepEqual(imported.legacy,{'旧演示引用':['demo_1']});
    const saved=await page.evaluate(async id=>({blob:!!await getAudioBlob(id),data:JSON.parse(localStorage.music_local_tracks)}),imported.id);
    assert.equal(saved.blob,true);assert.equal(saved.data.length,2);assert.equal(saved.data[0].id,'demo_1');assert.equal(saved.data[1].id,imported.id);
    // Reload actual persistently imported track and use original search, playlist and queue functions.
    await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>tracks.length===1);
    await page.evaluate(()=>hideNP());await page.locator('[data-tab=search]').tap();
    await page.locator('#searchInput').fill('Unsayable');assert.equal(await page.locator('#search-results .t-name').count(),1);
    await page.locator('[data-tab=library]').tap();assert.equal(await page.locator('#album-songs .s-name').textContent(),'Unsayable');
    await page.locator('#album-songs .song-row').tap();await page.waitForFunction(()=>document.getElementById('npTitle').textContent==='Unsayable');
    await page.evaluate(()=>{hideNP();switchTab('hotlist');});await page.waitForFunction(()=>document.querySelector('#hotlist .rank-item')?.textContent.includes('Unsayable'));
    assert.equal(await page.evaluate(()=>window.MAOMAOMusicPlayback.getState()?.trackId),imported.id);
    assert.ok(!requests.some(x=>/soundhelix/i.test(x)));
   } else {
    const raw=await page.evaluate(()=>JSON.parse(localStorage.music_state));assert.equal(raw.id,'demo_2','old state not falsely mapped');
   }
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({engine:apple?'webkit':'chromium',width,geom,passed:true}));
  } finally {await ctx.close();if(profile)rmSync(profile,{recursive:true,force:true});}
 }
}finally{await browser?.close();await server.close();}
