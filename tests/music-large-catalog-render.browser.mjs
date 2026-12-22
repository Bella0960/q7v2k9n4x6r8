import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',baseline=process.env.BASELINE==='1';
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'}),browser=apple?null:await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try{for(const n of (process.env.COUNTS||'500,1000').split(',').map(Number)){
 const profile=apple?mkdtempSync(join(tmpdir(),'music-catalog-wpe-')):null,opts={...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'};
 const ctx=apple?await webkit.launchPersistentContext(profile,opts):await browser.newContext(opts);
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-MUSICCAT0001',role:'user',status:'active'}}});return r.continue()});
 await ctx.addInitScript(({n})=>{
  if(!sessionStorage.getItem('large_music_test_seeded')){
   sessionStorage.setItem('large_music_test_seeded','1');
   const rows=Array.from({length:n},(_,i)=>({id:'local_catalog_'+i,name:'合成曲目-'+String(i).padStart(4,'0')+(i===n-1?' <测试>':''),artist:'合成歌手',source:'local',durSec:61+i%50,tags:['local']}));
   localStorage.music_local_tracks=JSON.stringify(rows);
   localStorage.music_recent=JSON.stringify(rows.map(t=>t.id).reverse());
   localStorage.music_fav_list=JSON.stringify(rows.map(t=>t.id).reverse());
  }
  if(!location.pathname.endsWith('/music/music.html'))return;
  const ids=['recent-list','album-songs','search-results','favList'];
  const p=window.__catalogProbe=Object.fromEntries(ids.map(id=>[id,{writes:0,chars:0,ms:0}]));
  const d=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');
  Object.defineProperty(Element.prototype,'innerHTML',{...d,set(value){const stats=p[this.id];if(!stats)return d.set.call(this,value);const t=performance.now();const out=d.set.call(this,value);stats.writes++;stats.chars+=String(value).length;stats.ms+=performance.now()-t;return out;}});
 },{n});
 const page=await ctx.newPage();page.setDefaultTimeout(120000);
 await page.goto(server.origin+'/index.html');await page.locator('[data-drag=app_music]').tap();await page.waitForURL('**/music/music.html');
 await page.waitForFunction(n=>document.querySelectorAll('#recent-list .track-item').length===n&&document.querySelectorAll('#album-songs .song-row').length>=n&&document.querySelectorAll('#search-results .track-item').length>=n,n,{timeout:120000});
 const initial=await page.evaluate(()=>structuredClone(window.__catalogProbe));
 console.log(JSON.stringify({engine:apple?'webkit':'chromium',n,stage:'initial',...initial}));
 for(const id of ['recent-list','album-songs','search-results']){if(baseline)assert.ok(initial[id].writes>=n);else assert.equal(initial[id].writes,1);}
 assert.equal(await page.locator('#recent-list .t-name').first().textContent(),'合成曲目-'+String(n-1).padStart(4,'0')+' <测试>');
 assert.equal(await page.locator('#recent-list .t-name').last().textContent(),'合成曲目-0000');
 await page.locator('[data-tab=search]').tap();await page.locator('#searchInput').fill('合成曲目-0000');await page.waitForFunction(()=>document.querySelectorAll('#search-results .track-item').length===1);
 assert.equal(await page.locator('#search-results .t-name').textContent(),'合成曲目-0000');
 await page.locator('#searchInput').fill('合成曲目-');await page.waitForFunction(n=>document.querySelectorAll('#search-results .track-item').length===n,n);
 const search=await page.evaluate(()=>structuredClone(window.__catalogProbe['search-results']));console.log(JSON.stringify({engine:apple?'webkit':'chromium',n,stage:'search',...search}));
 if(!baseline)assert.ok(search.writes<=3);
 await page.locator('[data-tab=library]').tap();assert.equal(await page.locator('#album-songs .s-name').filter({hasText:'合成曲目-'}).count(),n);
 await page.locator('[data-tab=home]').tap();await page.locator('#musicHomeAvatar').tap();await page.locator('[onclick="showFav()"]').tap();
 await page.waitForFunction(n=>document.querySelectorAll('#favList .track-item').length===n,n);
 const fav=await page.evaluate(()=>structuredClone(window.__catalogProbe.favList));console.log(JSON.stringify({engine:apple?'webkit':'chromium',n,stage:'favorite',...fav}));
 if(baseline)assert.ok(fav.writes>=n);else assert.equal(fav.writes,1);
 assert.equal(await page.locator('#favList .t-name').first().textContent(),'合成曲目-'+String(n-1).padStart(4,'0')+' <测试>');
 const integrity=await page.evaluate(()=>({catalog:JSON.parse(localStorage.music_local_tracks).length,recent:JSON.parse(localStorage.music_recent).length,fav:JSON.parse(localStorage.music_fav_list).length}));
 assert.deepEqual(integrity,{catalog:n,recent:n,fav:n});
 await ctx.close();if(profile)rmSync(profile,{recursive:true,force:true});
}}finally{await browser?.close();await server.close()}
