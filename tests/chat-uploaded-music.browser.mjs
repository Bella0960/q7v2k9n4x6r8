import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer();
const apple = process.env.ENGINE === 'webkit';
const mobile = {...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block'};
const profile = apple ? await mkdtemp(join(tmpdir(),'music-webkit-')) : null;
const browser = apple ? null : await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
let ctx;
const sample = Buffer.alloc(16044);
sample.write('RIFF'); sample.writeUInt32LE(sample.length-8,4); sample.write('WAVEfmt ',8); sample.writeUInt32LE(16,16);
sample.writeUInt16LE(1,20); sample.writeUInt16LE(1,22); sample.writeUInt32LE(8000,24); sample.writeUInt32LE(16000,28);
sample.writeUInt16LE(2,32); sample.writeUInt16LE(16,34); sample.write('data',36); sample.writeUInt32LE(sample.length-44,40);
try {
  // WPE ephemeral contexts reject real IndexedDB Blob storage; a disposable
  // on-disk profile still tests the actual upload with no mocked storage.
  ctx=apple?await webkit.launchPersistentContext(profile,mobile):await browser.newContext(mobile);
  await ctx.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin!==server.origin)return r.abort();
    if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-FOUNDER000001',role:'super_admin',status:'active'}}});
    return r.continue();
  });
  await ctx.addInitScript(()=>{ if (!localStorage.getItem('ai_custom_characters')) localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'music-test',name:'测试角色',persona:'喜欢一起听音乐'}])); });
  const p=await ctx.newPage();
  await p.goto(server.origin+'/music/music.html');
  await p.locator('#musicImport').setInputFiles({name:'本地测试歌.wav',mimeType:'audio/wav',buffer:sample});
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('music_local_tracks')||'[]').some(t=>t.name==='本地测试歌'));
  if(process.env.UPLOAD_ONLY==='1'){console.log('PASS real desktop upload on baseline');process.exitCode=0;}
  else {
  const id=await p.evaluate(()=>JSON.parse(localStorage.getItem('music_local_tracks'))[0].id);
  await p.goto(server.origin+'/chat/v21/r21.html?type=role&chat=music-test&name='+encodeURIComponent('测试角色'));
  await p.locator('#messageInput').waitFor();
  await p.locator('#plusBtn').tap();
  await p.locator('#matrixGrid button').filter({hasText:'MUSIC'}).tap();
  await p.locator('#r4LocalSong').selectOption(id);
  await p.locator('#overlayContent').getByRole('button',{name:'[ SEND ]',exact:true}).tap();
  await p.waitForFunction(id=>JSON.parse(localStorage.getItem('chat_history_music-test')||'[]').some(m=>m.type==='music_invite'&&m.music?.trackId===id&&m.music.status==='pending'),id);
  await p.reload();
  const card=p.locator('#chatStream .music-ticket').filter({hasText:'本地测试歌'});
  await card.getByRole('button',{name:'[ 一起听 ]',exact:true}).tap();
  await p.waitForURL('**/music/music.html?listenTrack='+id);
  await p.locator('#npOverlay.show').waitFor();
  assert.equal(await p.locator('#npTitle').textContent(),'本地测试歌');
  assert.equal(await p.evaluate(()=>window.audio.paused&&!window.audio.currentSrc),true);
  await p.evaluate(()=>window.audio.addEventListener('playing',()=>window.__uploadedWavPlaying=true,{once:true}));
  await p.locator('#npPlayBtn').tap();
  await p.waitForFunction(()=>window.audio.currentSrc.startsWith('blob:'));
  await p.waitForFunction(()=>window.__uploadedWavPlaying===true);
  console.log('PASS real upload→R21 invitation→reload→same local track→gesture loads audio Blob');
  }
} finally { await ctx?.close(); await browser?.close(); await server.close(); if(profile)await rm(profile,{force:true,recursive:true}); }
