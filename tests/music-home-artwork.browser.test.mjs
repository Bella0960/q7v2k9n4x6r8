import {test} from 'node:test';import assert from 'node:assert/strict';import {chromium,webkit,devices} from 'playwright';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const main='MAO-FOUNDER000001',alt='MAO-OTHERUSER00001';
const hero='.hero-cover[data-music-collection]',album='#musicAlbumRow .album-cover[data-music-collection]';
for(const [name,engine] of [['Android',chromium],['Apple',webkit]])test('collection and ranking artwork via real picker: '+name,{timeout:120000},async()=>{
 const server=await startPwaBuiltServer(),dir=mkdtempSync(join(tmpdir(),'mao-music-art-')),ctx=await engine.launchPersistentContext(dir,{...devices[name==='Android'?'Pixel 7':'iPhone 13'],headless:true,...(name==='Android'?{executablePath:process.env.CHROMIUM_PATH}:{}),viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 let owner=main;
 try{
 await ctx.route('**/*',async r=>{let u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();const role=owner===main?'super_admin':'user';
   if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:owner,role,status:'active'}}});
   if(u.pathname==='/music/music.html'){const v=await r.fetch();return r.fulfill({response:v,body:(await v.text()).replace(/<head>/i,'$&<meta name="mao-account-id" content="'+owner+'"><meta name="mao-account-role" content="'+role+'"><script src="/shared/js/mao-account-scope.js"><'+'/script>')});}
   return r.continue();});
 const page=await ctx.newPage();page.setDefaultTimeout(10000);let errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(server.origin+'/music/music.html');
 await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready);
 const img=async color=>({name:'pattern.png',mimeType:'image/png',buffer:Buffer.from(await page.evaluate(color=>{let c=document.createElement('canvas');c.width=240;c.height=80;let x=c.getContext('2d');for(const [i,v] of ['#e00000',color,'#0000e0'].entries()){x.fillStyle=v;x.fillRect(i*80,0,80,80);}return c.toDataURL().split(',')[1]},color),'base64')});
 const green=await img('#00c900'),pink=await img('#cd00ce');
 const map=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('music_cover_assets_v1')||'{}'));
 const choose=async (sel,file)=>{const q=page.waitForEvent('filechooser');await page.locator(sel).tap();const picker=await q;await picker.setFiles(file);};
 const painted=sel=>page.waitForFunction(sel=>{const i=document.querySelector(sel+' img');return i&&i.complete&&i.naturalWidth>0;},sel);
 await choose(hero,green);await painted(hero);const heroId=(await map())['collection:records'];assert.match(heroId,/^as_/);
 // Seed a real local catalog row in the same account; no commercial track or network audio.
 await page.evaluate(()=>{const x={id:'local_art_fixture',name:'合成曲目',artist:'本机',album:'本地音乐',source:'local',tags:['local'],duration:5};localStorage.setItem('music_local_tracks',JSON.stringify([x]));localStorage.setItem('music_recent',JSON.stringify([x.id]));localStorage.setItem('music_fav_list',JSON.stringify([x.id]));});
 await page.reload();await painted(hero);const catalog=await page.evaluate(()=>localStorage.getItem('music_local_tracks'));
 await choose(album,pink);await painted(album);const albumId=(await map())['collection:library'];assert.notEqual(heroId,albumId);
 assert.equal(await page.locator('#page-home').evaluate(e=>e.classList.contains('active')),true);
 for(const sel of [hero,album]){
   const src=await page.locator(sel).screenshot({type:'png'});
   const samples=await page.evaluate(async payload=>{const im=new Image();im.src='data:image/png;base64,'+payload;await im.decode();const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const g=c.getContext('2d');g.drawImage(im,0,0);return [.2,.5,.8].map(v=>[...g.getImageData(Math.round(v*c.width),Math.round(.5*c.height),1,1).data].slice(0,3))},src.toString('base64'));
   for(const [r,g,b] of samples)assert.ok(sel===hero?g>160&&r<70&&b<70:r>150&&b>150&&g<70,JSON.stringify(samples)); // center band fills square
 }
 const h=await map();await choose(hero,[]);assert.deepEqual(await map(),h);
 await choose(hero,{name:'invalid.png',mimeType:'image/png',buffer:Buffer.from('not an image')});await page.waitForFunction(()=>document.querySelector('#musicToast')?.textContent.includes('封面保存失败'));assert.deepEqual(await map(),h);
 await page.locator('.music-library-open').tap();await page.locator('#page-library.active').waitFor();await painted('.big-cover');
 await page.evaluate(()=>switchTab('home'));
 // Reuse one already-selected image for the song. Rankings must use the song ID and existing thumbnail pipeline, not a second blob.
 await page.evaluate(()=>{musicPendingCoverTrackId=musicAssetToken('cover','local_art_fixture');});
 await page.locator('#coverUpload').setInputFiles(green);await page.waitForFunction(()=>JSON.parse(localStorage.music_cover_assets_v1).local_art_fixture===JSON.parse(localStorage.music_cover_assets_v1)['collection:records']);
 await page.locator('.tab[data-tab="hotlist"]').tap();await painted('#hotlist .t-cover');
 assert.equal(await page.locator('#hotlist .t-cover').getAttribute('data-music-asset-id'),heroId);assert.equal((await map())['collection:library'],albumId);
 for(const width of [360,430,600,768]){await page.setViewportSize({width,height:width>=600?960:844});await page.evaluate(()=>switchTab('home'));await painted(hero);await painted(album);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
 await page.reload();await painted(hero);await painted(album);
 owner=alt;await page.reload();await page.waitForFunction(alt=>window.__MAO_ACCOUNT_SCOPE__?.accountId===alt,alt);assert.deepEqual(await map(),{});assert.equal(await page.locator(hero+' img').count(),0);
 owner=main;await page.reload();await painted(hero);assert.equal((await map())['collection:library'],albumId);
 await page.evaluate(()=>showImportSheet());page.once('dialog',x=>x.accept());await page.getByRole('button',{name:'恢复我的唱片默认封面'}).tap();
 await page.waitForFunction(()=>!JSON.parse(localStorage.music_cover_assets_v1)['collection:records']&&!document.querySelector('.hero-cover img'));assert.equal(await page.locator(hero+' img').count(),0);assert.equal((await map()).local_art_fixture,heroId);
 await page.evaluate(()=>closeImportSheet());await painted(album);assert.equal((await map())['collection:library'],albumId);assert.equal(await page.evaluate(()=>localStorage.music_local_tracks),catalog);
 await page.evaluate(()=>showImportSheet());page.once('dialog',x=>x.accept());await page.getByRole('button',{name:'恢复本地音乐默认封面'}).tap();
 await page.waitForFunction(()=>!JSON.parse(localStorage.music_cover_assets_v1)['collection:library']&&!document.querySelector('#musicAlbumRow .album-cover img'));
 assert.equal((await map()).local_art_fixture,heroId);assert.equal(await page.evaluate(()=>JSON.parse(localStorage.music_fav_list).length),1);assert.deepEqual(errors,[]);
 console.log(name,'two independent covers, real center-crop pixel samples, same-asset hotlist, cancel/error, reload/reset/account and tablet pass');
 }finally{await ctx.close();await server.close();rmSync(dir,{recursive:true,force:true})}
});
