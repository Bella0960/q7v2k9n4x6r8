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
 await page.evaluate(ids=>{localStorage.setItem(MUSIC_PLAYLISTS_KEY,JSON.stringify({'冬夜唱片':[ids.B,ids.A]}));hideNP();switchTab('search');},ids);
 await page.locator('#searchInput').fill('冬夜唱片');
 if(process.env.BASELINE==='1'){
   assert.equal(await page.locator('#search-results .track-item').count(),0);
   assert.equal(await page.getByText('冬夜唱片',{exact:true}).count(),0);
   console.log(JSON.stringify({engine:apple?'webkit':'chromium',baseline:true,realPlaylistSearchMissing:true}));
 }else{
   const playlist=page.locator('#search-collections .music-collection-result').filter({hasText:'冬夜唱片'});
   assert.equal(await playlist.count(),1);await playlist.tap();
   assert.equal(await page.locator('#musicPlaylistTitle').textContent(),'冬夜唱片');await page.getByRole('button',{name:/B —/}).tap();
   await page.waitForFunction(()=>tracks[currentIdx]?.name==='B'&&playing);
   assert.deepEqual(await page.evaluate(()=>musicPlaybackQueue.ids),[ids.B,ids.A]);
   await page.evaluate(()=>{hideNP();switchTab('search');});await page.locator('#searchInput').fill('本地音乐');
   await page.locator('#search-collections .music-collection-result').filter({hasText:'本地音乐'}).tap();
   await page.locator('#page-library.active').waitFor();assert.equal(await page.locator('#album-songs .song-row').count(),2);
   await page.locator('[data-tab=search]').tap();await page.locator('#searchInput').fill('A');
   assert.equal(await page.locator('#search-results .t-name').textContent(),'A');
   await page.locator('#searchInput').fill('不存在的专辑');assert.equal(await page.locator('#search-collections .music-collection-result').count(),0);assert.equal(await page.locator('#search-results .track-item').count(),0);
   console.log(JSON.stringify({engine:apple?'webkit':'chromium',baseline:false,realPlaylistFound:true,playlistQueueCorrect:true,libraryFound:true,songSearchPreserved:true,noFabricatedCollection:true}));
 }
 assert.deepEqual(errors,[]);
}finally{await ctx.close();await browser?.close();if(profile)rmSync(profile,{recursive:true,force:true});await server.close();}
