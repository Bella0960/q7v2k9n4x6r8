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
 const png={name:'cover.png',mimeType:'image/png',buffer:Buffer.from(await page.evaluate(()=>{let c=document.createElement('canvas');c.width=256;c.height=256;let g=c.getContext('2d');g.fillStyle='#887766';g.fillRect(0,0,256,256);return c.toDataURL('image/png').split(',')[1];}),'base64')};
 await page.locator('#coverUpload').setInputFiles(png);await page.waitForFunction(()=>!!document.querySelector('#npCover img'));
 await page.evaluate(()=>{hideNP();switchTab('home');});
 const before=await page.evaluate(()=>({current:tracks[currentIdx].name,heroImage:!!document.querySelector('.hero-cover img'),libraryImage:!!document.querySelector('.big-cover img'),miniImage:!!document.querySelector('.m-cover img')}));
 assert.equal(before.current,'B');assert.equal(before.miniImage,true);assert.equal(before.heroImage,process.env.BASELINE==='1');assert.equal(before.libraryImage,process.env.BASELINE==='1');
 await page.locator('.hero-btn').tap();await page.waitForFunction(()=>tracks[currentIdx]?.name==='A'&&playing&&!audio.paused);
 console.log(JSON.stringify({engine:apple?'webkit':'chromium',baseline:process.env.BASELINE==='1',before,heroPlays:'A'}));assert.deepEqual(errors,[]);
}finally{await ctx.close();await browser?.close();if(profile)rmSync(profile,{recursive:true,force:true});await server.close();}
