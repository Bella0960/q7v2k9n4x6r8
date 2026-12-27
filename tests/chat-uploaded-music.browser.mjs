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
  await ctx.addInitScript(()=>{ if (!localStorage.getItem('ai_custom_characters')) localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'music-test',name:'测试角色',persona:'最喜欢夜雨钢琴，不爱摇滚'}])); });
  const p=await ctx.newPage();
  await p.goto(server.origin+'/music/music.html');
  await p.locator('#musicImport').setInputFiles([{name:'本地测试歌.wav',mimeType:'audio/wav',buffer:sample},{name:'夜雨钢琴.wav',mimeType:'audio/wav',buffer:sample}]);
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('music_local_tracks')||'[]').length===2);
  if(process.env.UPLOAD_ONLY==='1'){console.log('PASS real desktop upload on baseline');process.exitCode=0;}
  else {
  const id=await p.evaluate(()=>JSON.parse(localStorage.getItem('music_local_tracks'))[0].id);
  await p.goto(server.origin+'/chat/v21/r21.html?type=role&chat=music-test&name='+encodeURIComponent('测试角色'));
  await p.locator('#messageInput').waitFor();
  await p.locator('#plusBtn').tap();
  await p.locator('#matrixExtra .folder-head').first().tap();
  await p.locator('#matrixExtra button[data-main="3"]').tap();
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
  await p.goto(server.origin+'/chat/v21/r21.html?type=role&chat=music-test&name='+encodeURIComponent('测试角色'));
  await p.locator('#messageInput').waitFor();
  await p.evaluate(()=>{
    const original=HTMLMediaElement.prototype.play;
    window.__roleMusicAttempts=[];
    HTMLMediaElement.prototype.play=function(){
      window.__roleMusicAttempts.push(this.currentSrc||this.src);
      if(window.__roleMusicAttempts.length===1)
        return Promise.reject(new DOMException('synthetic autoplay policy','NotAllowedError'));
      return original.call(this);
    };
  });
  await p.locator('#messageInput').fill('我们一起听歌吧');
  await p.locator('#p-chat .send-pair button').filter({hasText:'SEND'}).tap();
  const picked=p.locator('#chatStream .music-ticket').filter({hasText:'夜雨钢琴'});
  await picked.getByRole('button',{name:'[ 播放 ]',exact:true}).waitFor();
  await p.waitForFunction(()=>window.__roleMusicAttempts.length===1);
  const generated=await p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_music-test')).filter(m=>m.music?.rolePicked));
  assert.equal(generated.length,1);
  assert.equal(generated[0].text,'[一起听歌]');
  assert.equal(generated[0].music.trackName,'夜雨钢琴');
  await picked.getByRole('button',{name:'[ 播放 ]',exact:true}).tap();
  await picked.getByRole('button',{name:'[ 暂停 ]',exact:true}).waitFor();
  assert.match(await p.evaluate(()=>window.__roleMusicAttempts[1]),/^blob:/);
  assert.match(p.url(),/chat\/v21\/r21/);
  await p.locator('#messageInput').fill('不想说“我们一起听歌吧”');
  await p.locator('#p-chat .send-pair button').filter({hasText:'SEND'}).tap();
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_history_music-test')).some(m=>m.text==='不想说“我们一起听歌吧”'));
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_music-test')).filter(m=>m.music?.rolePicked).length),1);
  // Ordinary no-key requests may show the existing API setup dialog.
  if(await p.locator('#overlay.active').count()) {
    await p.keyboard.press('Escape');
    if(await p.locator('#overlay.active').count()) await p.evaluate(()=>window.closeOverlay());
  }
  // Complete a second fresh request with native play behavior unmodified after the one injected failure.
  await p.locator('#messageInput').fill('陪我一起听歌吧');
  await p.locator('#p-chat .send-pair button').filter({hasText:'SEND'}).tap();
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_history_music-test')).filter(m=>m.music?.rolePicked).length===2);
  await p.waitForFunction(()=>window.__roleMusicAttempts.length===3);
  // WPE may still require a fresh direct gesture after asynchronous IDB read.
  const second=picked.last().getByRole('button',{name:'[ 暂停 ]',exact:true});
  if (!await second.isVisible()) {
    const play=picked.last().getByRole('button',{name:'[ 播放 ]',exact:true});
    await Promise.any([second.waitFor({timeout:2500}),p.getByText('浏览器需要你先点一下卡片上的播放',{exact:true}).waitFor({timeout:2500})]).catch(()=>{});
    if (!await second.isVisible()) await play.tap();
  }
  await second.waitFor();
  const sentPlayback=await p.evaluate(()=>window.__roleMusicAttempts.length);
  await p.reload();
  await p.locator('#chatStream .music-ticket').filter({hasText:'夜雨钢琴'}).last().getByRole('button',{name:'[ 播放 ]',exact:true}).waitFor();
  assert.ok(sentPlayback===3 || sentPlayback===4);
  assert.equal(await p.evaluate(()=>window.__roleMusicAttempts),undefined);
  console.log('PASS scoped local persona choice, in-chat native playback, autoplay fallback, quotation/reload never trigger');
  }
} finally { await ctx?.close(); await browser?.close(); await server.close(); if(profile)await rm(profile,{force:true,recursive:true}); }
