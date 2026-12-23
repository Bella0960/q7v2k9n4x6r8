/**
 * APP-MUSIC-002 / APP-MUSIC-003: 真实浏览器验收
 * 覆盖：断点保存限频、最近播放即时排序、Play Now/专辑 Shuffle 真播放、
 * 搜索标签筛选、专辑歌曲数、歌词显示与自动滚动设置持久化、三视口横向溢出。
 * 主循环使用受控媒体读数验证状态；末尾额外用本地合成 WAV 验证 Play Now/Shuffle 的真实媒体播放。
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const port = Number(process.env.MUSIC_PLAYER_QA_PORT || 4179);
const origin = 'http://127.0.0.1:' + port;
const url = origin + '/music/music.html';
const vite = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const server = spawn(process.execPath,
  [vite, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
  { stdio: 'ignore' });

function makeWav(seconds = 1) {
  const sampleRate = 44100;
  const samples = sampleRate * seconds;
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    buffer.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / sampleRate) * 8000), 44 + i * 2);
  }
  return buffer;
}

// Explicit test-only synthetic catalogue. The product no longer contains built-in
// demonstration tracks. Route the synthetic media to generated WAV in real steps.
async function seedFixture(context) {
  await context.addInitScript(() => {
    if (sessionStorage.getItem('music-player-fixture')) return;
    sessionStorage.setItem('music-player-fixture','1');
    const names=['To Speak Of Solitude','Unsayable','In The Androgynous Dark','Salt Photographs','Pink And Golden Billows'];
    const tags=['ambient','piano','lo-fi','cinematic','focus'];
    const rows=names.map((name,i)=>({id:'demo_'+(i+1),name,artist:'Fixture',source:'remote',
      tags:[tags[i]],dur:'3:20',durSec:200,url:'https://example.invalid/SoundHelix-Song-'+(i+1)+'.mp3',
      lyrics:['Synthetic lyric one','Synthetic lyric two']}));
    localStorage.setItem('music_local_tracks',JSON.stringify(rows));
    localStorage.setItem('music_recent',JSON.stringify(rows.map(t=>t.id)));
    localStorage.setItem('music_state',JSON.stringify({id:'demo_2',idx:1,time:64,playing:false}));
  });
}

let browser;
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw new Error('Vite preview exited');
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(500) });
      if (response.status === 200) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  assert.equal(ready, true, 'Vite preview must serve music page');
  browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH||undefined, headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });

  for (const width of [375, 390, 430]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block'
    });
    try {
      await context.route('**/*', route => route.request().url().startsWith(origin + '/')
        ? route.continue() : route.abort());
      await seedFixture(context);
      await context.addInitScript(() => {
        const proto = HTMLMediaElement.prototype;
        Object.defineProperty(proto, 'currentTime', {
          configurable: true,
          get() { return this.__ct || 0; },
          set(value) { this.__ct = Number(value) || 0; }
        });
        Object.defineProperty(proto, 'duration', {
          configurable: true,
          get() { return this.__dur === undefined ? 200 : this.__dur; }
        });
        proto.play = function () { this.__playing = true; return Promise.resolve(); };
        proto.pause = function () { this.__playing = false; };
        window.__stateWrites = 0;
        window.__unhandled = 0;
        window.addEventListener('unhandledrejection', () => { window.__unhandled += 1; });
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === 'music_state') window.__stateWrites += 1;
          return original.call(this, key, value);
        };
      });
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(error.message));
      const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
      assert.equal(response.status(), 200);
      await page.locator('#recent-list .track-item').first().waitFor();

      // 专辑/首页歌曲数来自真实 tracks
      assert.equal((await page.locator('#heroSub').textContent()).trim(), '5 songs');
      assert.equal((await page.locator('#albumMetaLine').textContent()).trim(), 'Album · 5 songs');

      // 搜索标签真实筛选（先切到 Search 页）
      await page.evaluate(() => switchTab('search'));
      await page.locator('#chipRow .chip[data-tag="ambient"]').waitFor({ state: 'visible' });
      await page.locator('#chipRow .chip[data-tag="ambient"]').click();
      assert.equal(await page.locator('#search-results .track-item').count(), 1);
      assert.equal((await page.locator('#search-results .t-name').textContent()).trim(), 'To Speak Of Solitude');
      await page.locator('#chipRow .chip[data-tag="piano"]').click();
      assert.equal((await page.locator('#search-results .t-name').textContent()).trim(), 'Unsayable');
      await page.locator('#chipRow .chip[data-tag="all"]').click();
      assert.equal(await page.locator('#search-results .track-item').count(), 5);

      // Play Now 必须真的开始播放第一首（回到首页）
      await page.evaluate(() => switchTab('home'));
      await page.locator('.hero-btn').click();
      await page.locator('#npOverlay.show').waitFor({ timeout: 3000 });
      assert.equal((await page.locator('#npTitle').textContent()).trim(), 'To Speak Of Solitude');
      assert.ok(await page.evaluate(() => window.__stateWrites >= 1), 'Play Now 应写入起始断点');

      // 同一 5 秒断点内 4 次 timeupdate 只写一次
      const firstBurst = await page.evaluate(() => {
        window.__stateWrites = 0;
        const audio = window.audio;
        [5.0, 5.2, 5.6, 5.9].forEach(t => {
          audio.__ct = t;
          audio.dispatchEvent(new Event('timeupdate'));
        });
        return window.__stateWrites;
      });
      assert.equal(firstBurst, 1, '同一断点重复 timeupdate 不应重复保存');

      // 跨到下一断点保存一次
      const nextBucket = await page.evaluate(() => {
        window.__stateWrites = 0;
        const audio = window.audio;
        audio.__ct = 10.1;
        audio.dispatchEvent(new Event('timeupdate'));
        audio.__ct = 10.4;
        audio.dispatchEvent(new Event('timeupdate'));
        return window.__stateWrites;
      });
      assert.equal(nextBucket, 1, '跨断点应保存且只保存一次');

      // 拖动后同一断点允许重存
      const afterSeek = await page.evaluate(() => {
        window.__stateWrites = 0;
        const audio = window.audio;
        audio.dispatchEvent(new Event('seeked'));
        audio.__ct = 10.8;
        audio.dispatchEvent(new Event('timeupdate'));
        audio.__ct = 11.0;
        audio.dispatchEvent(new Event('timeupdate'));
        return window.__stateWrites;
      });
      assert.equal(afterSeek, 1, 'seeked 后应允许立即保存一次断点');

      // 最近播放立即更新顺序（无需刷新）
      const recentFirst = await page.evaluate(async () => {
        await playTrack('demo_3');
        return document.querySelector('#recent-list .t-name').textContent.trim();
      });
      assert.equal(recentFirst, 'In The Androgynous Dark');

      // 专辑页 Shuffle 按钮真实生效
      const shuffleResult = await page.evaluate(async () => {
        switchTab('library');
        const before = document.querySelector('#npTitle').textContent.trim();
        document.querySelector('.play-btns .btn-light').click();
        await new Promise(resolve => setTimeout(resolve, 50));
        return { shuffle: window.isShuffle, before, after: document.querySelector('#npTitle').textContent.trim() };
      });
      assert.equal(shuffleResult.shuffle, true, '专辑 Shuffle 必须打开随机播放');
      assert.notEqual(shuffleResult.after, shuffleResult.before, 'Shuffle 应切到其它曲目');

      // 暂停与页面退出必须立即落盘
      const pauseSaved = await page.evaluate(async () => {
        await playTrack('demo_2');
        window.audio.__ct = 44.5;
        togglePlay();
        return JSON.parse(localStorage.getItem('music_state'));
      });
      assert.equal(pauseSaved.playing, false, '暂停后状态应为未播放');
      assert.equal(pauseSaved.time, 44.5, '暂停应立即保存当前秒数');
      const pagehideSaved = await page.evaluate(() => {
        window.audio.__ct = 47.25;
        window.dispatchEvent(new Event('pagehide'));
        return JSON.parse(localStorage.getItem('music_state')).time;
      });
      assert.equal(pagehideSaved, 47.25, '页面退出/刷新应兜底保存断点');

      // 断点写入失败：不得提前标记成功，恢复存储后同桶应重试并成功
      if (width === 375) {
        const retry = await page.evaluate(async () => {
          await playTrack('demo_1');
          const audio = window.audio;
          audio.__ct = 20.0;
          const original = Storage.prototype.setItem;
          let failures = 0, retryWrites = 0, restored = false;
          Storage.prototype.setItem = function (key, value) {
            if (key === 'music_state' && !restored) {
              failures += 1;
              throw Object.assign(new Error('SyntheticQuotaExceeded'), { name: 'QuotaExceededError' });
            }
            if (key === 'music_state' && restored) retryWrites += 1;
            return original.call(this, key, value);
          };
          audio.dispatchEvent(new Event('timeupdate'));
          const afterFailure = JSON.parse(localStorage.getItem('music_state') || 'null');
          await new Promise(resolve => setTimeout(resolve, 1100));
          restored = true;
          audio.dispatchEvent(new Event('timeupdate'));
          Storage.prototype.setItem = original;
          return {
            failures,
            retryWrites,
            afterFailure,
            final: JSON.parse(localStorage.getItem('music_state') || 'null'),
            toast: (document.getElementById('musicToast') || {}).textContent || ''
          };
        });
        assert.ok(retry.failures >= 1, '必须真实触发 music_state 写入失败');
        assert.ok(retry.retryWrites >= 1, '失败后同桶必须有一次重试写入');
        assert.equal(retry.final.time, 20, '重试成功后应保存当前断点');
        assert.equal(retry.final.playing, true, '重试成功后播放状态应为 true');
      }

      // 歌词设置拒写：保留原设置、明确提示，不得假称已持久化
      if (width === 390) {
        const lyricFailure = await page.evaluate(() => {
          localStorage.setItem('music_lyrics_visible', '0');
          localStorage.setItem('music_lyrics_auto', '1');
          window.showLyrics = false;
          window.autoLyrics = true;
          const original = Storage.prototype.setItem;
          Storage.prototype.setItem = function (key, value) {
            if (key === 'music_lyrics_visible' || key === 'music_lyrics_auto') {
              throw Object.assign(new Error('SyntheticQuotaExceeded'), { name: 'QuotaExceededError' });
            }
            return original.call(this, key, value);
          };
          const row = document.getElementById('settingLyrics').parentElement;
          toggleLyrics();
          toggleAutoLyrics(row);
          Storage.prototype.setItem = original;
          return {
            show: window.showLyrics,
            auto: window.autoLyrics,
            visible: localStorage.getItem('music_lyrics_visible'),
            autoRaw: localStorage.getItem('music_lyrics_auto'),
            text: document.getElementById('settingLyrics').textContent.trim(),
            toast: (document.getElementById('musicToast') || {}).textContent || ''
          };
        });
        assert.equal(lyricFailure.show, false, '歌词显示拒写后必须保留原状态');
        assert.equal(lyricFailure.auto, true, '自动滚动拒写后必须保留原状态');
        assert.equal(lyricFailure.visible, '0', '歌词显示持久化值不得被假写');
        assert.equal(lyricFailure.autoRaw, '1', '自动滚动持久化值不得被假写');
        assert.equal(lyricFailure.text, '开 ›', '自动滚动设置文案不得假称已关闭');
        assert.match(lyricFailure.toast, /设置保存失败/);
      }

      // 播放失败不得显示为正在播放
      if (width === 390) {
        const playFailed = await page.evaluate(async () => {
          await playTrack('demo_2');
          const audio = window.audio;
          const originalPlay = audio.play;
          audio.play = () => Promise.reject(new Error('NotAllowedError'));
          await playTrack('demo_3');
          const state = {
            pauseIcon: document.getElementById('npPauseIcon').style.display,
            playIcon: document.getElementById('npPlayIcon').style.display,
            toast: (document.getElementById('musicToast') || {}).textContent || ''
          };
          audio.play = originalPlay;
          return state;
        });
        assert.equal(playFailed.pauseIcon, 'none', '播放拒绝时不得显示暂停图标');
        assert.equal(playFailed.playIcon, 'block', '播放拒绝时应显示播放图标');
        assert.match(playFailed.toast, /播放失败/);
      }

      // 快速切歌：旧 play() promise 迟到不得覆盖新曲目的状态/历史
      if (width === 390) {
        const stale = await page.evaluate(async () => {
          await playTrack('demo_2');
          const audio = window.audio;
          const originalPlay = audio.play;
          let releaseOld;
          audio.play = () => new Promise(resolve => { releaseOld = resolve; });
          const oldPlay = playTrack('demo_1');
          await new Promise(resolve => setTimeout(resolve, 20));
          audio.play = () => Promise.resolve();
          await playTrack('demo_3');
          releaseOld();
          await oldPlay;
          await new Promise(resolve => setTimeout(resolve, 20));
          audio.play = originalPlay;
          return {
            recent: JSON.parse(localStorage.getItem('music_recent') || '[]'),
            title: document.getElementById('npTitle').textContent.trim(),
            pauseIcon: document.getElementById('npPauseIcon').style.display
          };
        });
        assert.equal(stale.recent[0], 'demo_3', '过期 play promise 不得把旧曲目写回最近播放首位');
        assert.equal(stale.title, 'In The Androgynous Dark');
        assert.equal(stale.pauseIcon, 'block', '新曲目应保持播放状态');
      }

      // 切歌加载中点暂停：暂停意图必须使旧 play() 请求过期，不能被迟到成功覆盖
      if (width === 390) {
        const interrupted = await page.evaluate(async () => {
          await playTrack('demo_2');
          const audio = window.audio;
          const originalPlay = audio.play;
          let releaseOld;
          audio.play = () => new Promise(resolve => { releaseOld = resolve; });
          const switching = playTrack('demo_1');
          await new Promise(resolve => setTimeout(resolve, 20));
          togglePlay();
          const during = {
            pauseIcon: document.getElementById('npPauseIcon').style.display,
            playIcon: document.getElementById('npPlayIcon').style.display,
            paused: audio.__playing,
            state: JSON.parse(localStorage.getItem('music_state') || 'null')
          };
          releaseOld();
          await switching;
          await new Promise(resolve => setTimeout(resolve, 30));
          audio.play = originalPlay;
          return {
            during,
            after: {
              pauseIcon: document.getElementById('npPauseIcon').style.display,
              playIcon: document.getElementById('npPlayIcon').style.display,
              paused: audio.__playing,
              state: JSON.parse(localStorage.getItem('music_state') || 'null'),
              title: document.getElementById('npTitle').textContent.trim()
            }
          };
        });
        assert.equal(interrupted.during.paused, false, '切歌加载中暂停必须立即停止媒体');
        assert.equal(interrupted.during.state.playing, false, '切歌加载中暂停必须立即持久化为未播放');
        assert.equal(interrupted.after.paused, false, '过期 play() 成功不得把媒体改回播放');
        assert.equal(interrupted.after.pauseIcon, 'none', '过期 play() 成功不得显示暂停图标');
        assert.equal(interrupted.after.playIcon, 'block', '过期 play() 成功后应保持播放图标');
        assert.equal(interrupted.after.state.playing, false, '过期 play() 成功后持久化仍应为未播放');
        assert.equal(interrupted.after.title, 'To Speak Of Solitude', '暂停不应回退正在加载的新曲目');
      }

      // 连续播放：ended 正常推进到下一首，仍保持播放
      if (width === 390) {
        const continuous = await page.evaluate(async () => {
          window.isShuffle = false;
          window.loopState = 0;
          await playTrack('demo_2');
          const before = document.getElementById('npTitle').textContent.trim();
          window.audio.dispatchEvent(new Event('ended'));
          await new Promise(resolve => setTimeout(resolve, 40));
          return {
            before,
            after: document.getElementById('npTitle').textContent.trim(),
            pauseIcon: document.getElementById('npPauseIcon').style.display,
            paused: window.audio.__playing
          };
        });
        assert.notEqual(continuous.after, continuous.before, '连续播放必须切到下一首');
        assert.equal(continuous.paused, true, '连续播放后媒体应仍在播放');
        assert.equal(continuous.pauseIcon, 'block', '连续播放后应显示暂停图标');
      }

      // 单曲循环播放失败：异常必须被捕获，不得假显示暂停；恢复后继续播放
      if (width === 390) {
        const loopFailure = await page.evaluate(async () => {
          await playTrack('demo_2');
          const audio = window.audio;
          const originalPlay = audio.play;
          window.loopState = 2;
          audio.play = function () { this.__playing = false; return Promise.reject(new Error('LoopRejected')); };
          audio.dispatchEvent(new Event('ended'));
          await new Promise(resolve => setTimeout(resolve, 40));
          const failed = {
            pauseIcon: document.getElementById('npPauseIcon').style.display,
            playIcon: document.getElementById('npPlayIcon').style.display,
            paused: audio.__playing,
            state: JSON.parse(localStorage.getItem('music_state') || 'null'),
            toast: (document.getElementById('musicToast') || {}).textContent || ''
          };
          audio.play = function () { this.__playing = true; return Promise.resolve(); };
          audio.dispatchEvent(new Event('ended'));
          await new Promise(resolve => setTimeout(resolve, 40));
          const recovered = {
            pauseIcon: document.getElementById('npPauseIcon').style.display,
            playIcon: document.getElementById('npPlayIcon').style.display,
            paused: audio.__playing,
            state: JSON.parse(localStorage.getItem('music_state') || 'null')
          };
          audio.play = originalPlay;
          window.loopState = 0;
          return { failed, recovered, unhandled: window.__unhandled };
        });
        assert.equal(loopFailure.failed.paused, false, '单曲循环失败不得保持媒体播放');
        assert.equal(loopFailure.failed.pauseIcon, 'none', '单曲循环失败不得显示暂停图标');
        assert.equal(loopFailure.failed.playIcon, 'block', '单曲循环失败应显示播放图标');
        assert.equal(loopFailure.failed.state.playing, false, '单曲循环失败应持久化为未播放');
        assert.match(loopFailure.failed.toast, /播放失败/);
        assert.equal(loopFailure.recovered.paused, true, '单曲循环失败后重新播放应恢复');
        assert.equal(loopFailure.recovered.pauseIcon, 'block', '恢复后应显示暂停图标');
        assert.equal(loopFailure.recovered.state.playing, true, '恢复后应持久化为播放');
        assert.equal(loopFailure.unhandled, 0, '播放失败不得产生未处理 Promise 异常');
      }

      // 睡眠定时停止：与暂停共用统一停止，迟到 play() 不得恢复播放
      if (width === 390) {
        const timerStop = await page.evaluate(async () => {
          await playTrack('demo_2');
          const audio = window.audio;
          const originalPlay = audio.play;
          let release;
          audio.play = () => new Promise(resolve => { release = resolve; });
          const pending = playTrack('demo_1');
          await new Promise(resolve => setTimeout(resolve, 20));
          const originalSetInterval = window.setInterval;
          let tick;
          window.setInterval = function (fn) { tick = fn; return 1; };
          setTimer(1);
          window.setInterval = originalSetInterval;
          for (let i = 0; i < 60; i++) tick();
          const stopped = {
            paused: audio.__playing,
            pauseIcon: document.getElementById('npPauseIcon').style.display,
            playIcon: document.getElementById('npPlayIcon').style.display,
            state: JSON.parse(localStorage.getItem('music_state') || 'null'),
            status: document.getElementById('timerStatus').textContent.trim()
          };
          release();
          await pending;
          await new Promise(resolve => setTimeout(resolve, 30));
          audio.play = originalPlay;
          return {
            stopped,
            after: {
              paused: audio.__playing,
              pauseIcon: document.getElementById('npPauseIcon').style.display,
              playIcon: document.getElementById('npPlayIcon').style.display,
              state: JSON.parse(localStorage.getItem('music_state') || 'null')
            }
          };
        });
        assert.equal(timerStop.stopped.paused, false, '定时停止必须立即停止媒体');
        assert.equal(timerStop.stopped.state.playing, false, '定时停止必须立即持久化为未播放');
        assert.equal(timerStop.stopped.status, '已停止播放');
        assert.equal(timerStop.after.paused, false, '定时停止后迟到 play() 不得恢复媒体');
        assert.equal(timerStop.after.pauseIcon, 'none', '定时停止后不得显示暂停图标');
        assert.equal(timerStop.after.playIcon, 'block', '定时停止后应保持播放图标');
        assert.equal(timerStop.after.state.playing, false, '定时停止后持久化仍应为未播放');
      }

      // legacy 本地曲缺少 source 时仍按 local 兼容，IndexedDB 音频可播放
      if (width === 430) {
        await page.evaluate(async () => {
          await putAudioBlob({
            id: 'legacy_local_1', name: '旧本地曲', artist: '本地导入',
            mimeType: 'audio/mpeg', size: 3, blob: new Blob(['abc'], { type: 'audio/mpeg' })
          });
          localStorage.setItem('music_local_tracks', JSON.stringify(JSON.parse(localStorage.getItem('music_local_tracks')||'[]').concat([{
            id: 'legacy_local_1', name: '旧本地曲', artist: '本地导入', dur: '本地', durSec: 0, lyrics: ['旧本地曲']
          }])));
        });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#recent-list .track-item').first().waitFor();
        const legacy = await page.evaluate(async () => {
          const t = getTrackById('legacy_local_1');
          await playTrack('legacy_local_1');
          return {
            source: t && t.source,
            tags: t && t.tags,
            src: String(window.audio.src || ''),
            hero: document.getElementById('heroSub').textContent.trim(),
            pauseIcon: document.getElementById('npPauseIcon').style.display
          };
        });
        assert.equal(legacy.source, 'local', 'legacy 本地曲必须补回 source:local 默认');
        assert.ok(Array.isArray(legacy.tags) && legacy.tags.includes('local'), 'legacy 本地曲应保留 local 标签');
        assert.ok(legacy.src.startsWith('blob:'), '本地曲必须从 IndexedDB 取到 blob 并播放');
        assert.equal(legacy.hero, '6 songs', '本地曲应计入专辑歌曲数');
        assert.equal(legacy.pauseIcon, 'block', '本地曲播放成功应显示暂停图标');
      }

      // 歌词显示 / 自动滚动设置持久化
      if (width === 390) {
        await page.evaluate(() => { toggleLyrics(); toggleAutoLyrics(document.getElementById('settingLyrics').parentElement); });
        assert.equal(await page.evaluate(() => localStorage.getItem('music_lyrics_visible')), '1');
        assert.equal(await page.evaluate(() => localStorage.getItem('music_lyrics_auto')), '0');
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#recent-list .track-item').first().waitFor();
        assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('npCover')).display), 'none');
        assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('lyricView')).display), 'block');
        assert.equal((await page.locator('#settingLyrics').textContent()).trim(), '关 ›');
      }

      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true,
        width + 'px 视口不得横向溢出');
      assert.deepEqual(pageErrors, [], '页面不得有未捕获异常');
      assert.equal(await page.evaluate(() => window.__unhandled), 0, '页面不得有未处理 Promise 异常');
    } finally {
      await context.close();
    }
  }

  // 真实媒体播放：本地合成 WAV 经路由返回，验证 Play Now / Shuffle 不是只改 UI。
  const realContext = await browser.newContext({
    viewport: { width: 375, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block'
  });
  try {
    await seedFixture(realContext);
    const wav = makeWav(1);
    await realContext.route('**/SoundHelix-Song-*.mp3', route => route.fulfill({
      status: 200, contentType: 'audio/wav', body: wav,
      headers: { 'accept-ranges': 'bytes', 'content-length': String(wav.length) }
    }));
    const page = await realContext.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.locator('#recent-list .track-item').first().waitFor();

    await page.locator('.hero-btn').tap();
    await page.waitForFunction(() => window.audio && !window.audio.paused && window.audio.currentTime > 0.05, null, { timeout: 10000 });
    const played = await page.evaluate(() => ({
      title: document.getElementById('npTitle').textContent.trim(),
      src: String(window.audio.src || ''),
      paused: window.audio.paused,
      time: window.audio.currentTime,
      ready: window.audio.readyState,
      error: window.audio.error && window.audio.error.code,
      pauseIcon: document.getElementById('npPauseIcon').style.display
    }));
    assert.equal(played.title, 'To Speak Of Solitude');
    assert.match(played.src, /SoundHelix-Song-1\.mp3/);
    assert.equal(played.paused, false, 'Play Now 必须让真实媒体进入播放状态');
    assert.ok(played.time > 0.05, 'Play Now 后真实媒体时间必须前进');
    assert.ok(played.ready >= 2, '真实媒体必须完成解码准备');
    assert.equal(played.error, null);
    assert.equal(played.pauseIcon, 'block', '真实播放成功应显示暂停图标');

    await page.evaluate(() => { document.getElementById('npOverlay').classList.remove('show'); switchTab('library'); });
    const beforeTitle = await page.evaluate(() => document.getElementById('npTitle').textContent.trim());
    await page.locator('button:has-text("Shuffle")').first().click();
    await page.waitForFunction(title => window.isShuffle === true && document.getElementById('npTitle').textContent.trim() !== title, beforeTitle, { timeout: 10000 });
    await page.waitForFunction(() => window.audio && !window.audio.paused && window.audio.currentTime > 0.05, null, { timeout: 10000 });
    const shuffled = await page.evaluate(() => ({
      title: document.getElementById('npTitle').textContent.trim(),
      shuffle: window.isShuffle,
      idx: currentIdx,
      paused: window.audio.paused,
      time: window.audio.currentTime,
      pauseIcon: document.getElementById('npPauseIcon').style.display
    }));
    assert.equal(shuffled.shuffle, true);
    assert.notEqual(shuffled.title, beforeTitle, 'Shuffle 必须切换到另一首曲目');
    assert.notEqual(shuffled.idx, 0, 'Shuffle 不得继续播放当前首曲');
    assert.equal(shuffled.paused, false, 'Shuffle 必须让真实媒体进入播放状态');
    assert.ok(shuffled.time > 0.05, 'Shuffle 后真实媒体时间必须前进');
    assert.equal(shuffled.pauseIcon, 'block');
    assert.deepEqual(pageErrors, [], '真实媒体播放不得有未捕获异常');
  } finally {
    await realContext.close();
  }

  // 本地曲真实 IndexedDB：异步切歌取消后重试必须加载目标曲，不得复播旧源。
  const localContext = await browser.newContext({
    viewport: { width: 375, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block'
  });
  try {
    await seedFixture(localContext);
    const localWav = makeWav(2);
    await localContext.route('**/SoundHelix-Song-*.mp3', route => route.fulfill({
      status: 200, contentType: 'audio/wav', body: localWav,
      headers: { 'accept-ranges': 'bytes', 'content-length': String(localWav.length) }
    }));
    const page = await localContext.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.locator('#recent-list .track-item').first().waitFor();
    const localId = 'local_real_1';
    const b64 = localWav.toString('base64');
    await page.evaluate(async ({ id, b64 }) => {
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: 'audio/wav' });
      await putAudioBlob({ id, name: '本地测试曲', artist: '本地', mimeType: 'audio/wav', size: blob.size, blob });
      const list = JSON.parse(localStorage.getItem('music_local_tracks') || '[]');
      list.push({ id, name: '本地测试曲', artist: '本地', dur: '本地', durSec: 0, source: 'local', lyrics: ['本地测试曲'] });
      localStorage.setItem('music_local_tracks', JSON.stringify(list));
    }, { id: localId, b64 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#recent-list .track-item').first().waitFor();

    const switched = await page.evaluate(async id => {
      await playTrack('demo_1');
      const audio = window.audio;
      const originalGet = window.getAudioBlob;
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      window.getAudioBlob = function (tid) {
        if (tid === id) return gate.then(() => originalGet(tid));
        return originalGet(tid);
      };
      const switching = playTrack(id);
      await new Promise(resolve => setTimeout(resolve, 80));
      const during = {
        title: document.getElementById('npTitle').textContent.trim(),
        src: String(audio.src || ''),
        paused: audio.paused,
        state: JSON.parse(localStorage.getItem('music_state') || 'null'),
        pauseIcon: document.getElementById('npPauseIcon').style.display,
        curTime: document.getElementById('curTime').textContent.trim(),
        progress: document.getElementById('progressFill').style.width
      };
      togglePlay();
      const cancelled = {
        src: String(audio.src || ''),
        paused: audio.paused,
        state: JSON.parse(localStorage.getItem('music_state') || 'null'),
        pauseIcon: document.getElementById('npPauseIcon').style.display
      };
      release();
      await switching;
      await new Promise(resolve => setTimeout(resolve, 80));
      const afterCancel = {
        src: String(audio.src || ''),
        paused: audio.paused,
        state: JSON.parse(localStorage.getItem('music_state') || 'null'),
        pauseIcon: document.getElementById('npPauseIcon').style.display
      };
      window.getAudioBlob = originalGet;
      togglePlay();
      await new Promise(resolve => setTimeout(resolve, 600));
      const resumed = {
        title: document.getElementById('npTitle').textContent.trim(),
        src: String(audio.src || ''),
        paused: audio.paused,
        time: audio.currentTime,
        state: JSON.parse(localStorage.getItem('music_state') || 'null'),
        pauseIcon: document.getElementById('npPauseIcon').style.display
      };
      return { during, cancelled, afterCancel, resumed };
    }, localId);
    assert.equal(switched.during.title, '本地测试曲');
    assert.equal(switched.during.src, '', '本地异步切歌加载中不得保留上一首音源');
    assert.equal(switched.during.paused, true, '本地异步切歌加载中必须停止旧媒体');
    assert.equal(switched.during.state.id, localId, '加载中状态必须指向目标曲目');
    assert.equal(switched.during.state.playing, false, '加载中状态不得假称播放中');
    assert.equal(switched.during.state.time, 0, '加载中状态不得沿用上一首断点');
    assert.equal(switched.during.curTime, '0:00', '本地切歌加载中进度显示应归零');
    assert.equal(switched.during.progress, '0%', '本地切歌加载中进度条应归零');
    assert.equal(switched.cancelled.paused, true);
    assert.equal(switched.cancelled.state.playing, false);
    assert.equal(switched.afterCancel.src, '', '取消加载后迟到 blob 不得挂载旧源');
    assert.equal(switched.afterCancel.paused, true, '取消加载后不得恢复播放');
    assert.equal(switched.afterCancel.state.playing, false);
    assert.equal(switched.resumed.src.startsWith('blob:'), true, '重试必须挂载目标本地曲 blob');
    assert.equal(switched.resumed.paused, false, '重试后真实本地曲必须播放');
    assert.equal(switched.resumed.state.id, localId);
    assert.equal(switched.resumed.state.playing, true);
    assert.equal(switched.resumed.pauseIcon, 'block');

    // 刷新后从迷你播放器恢复本地曲及断点。
    await page.evaluate(id => {
      if (!window.audio.paused) togglePlay();
      localStorage.setItem('music_state', JSON.stringify({ id, idx: 0, time: 0.45, playing: false }));
    }, localId);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#recent-list .track-item').first().waitFor();
    await page.locator('.m-ctrl').tap();
    await page.waitForFunction(() => {
      const s = JSON.parse(localStorage.getItem('music_state') || 'null');
      return window.audio && !window.audio.paused && window.audio.currentTime > 0.2 && s.playing === true && document.getElementById('npPauseIcon').style.display === 'block';
    }, null, { timeout: 10000 });
    const miniRestore = await page.evaluate(() => ({
      title: document.getElementById('npTitle').textContent.trim(),
      src: String(window.audio.src || ''),
      paused: window.audio.paused,
      time: window.audio.currentTime,
      state: JSON.parse(localStorage.getItem('music_state') || 'null'),
      pauseIcon: document.getElementById('npPauseIcon').style.display
    }));
    assert.equal(miniRestore.title, '本地测试曲');
    assert.equal(miniRestore.src.startsWith('blob:'), true, '迷你播放器必须加载 IndexedDB 本地曲');
    assert.equal(miniRestore.paused, false, '迷你播放器恢复后应播放');
    assert.ok(miniRestore.time > 0.2, '迷你播放器恢复应回到保存断点');
    assert.equal(miniRestore.state.id, localId);
    assert.equal(miniRestore.pauseIcon, 'block');

    // 刷新后从完整播放器恢复同一本地曲及另一断点。
    await page.evaluate(id => {
      if (!window.audio.paused) togglePlay();
      localStorage.setItem('music_state', JSON.stringify({ id, idx: 0, time: 0.35, playing: false }));
    }, localId);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#recent-list .track-item').first().waitFor();
    await page.evaluate(() => showNP());
    await page.locator('#npPlayBtn').tap();
    await page.waitForFunction(() => {
      const s = JSON.parse(localStorage.getItem('music_state') || 'null');
      return window.audio && !window.audio.paused && window.audio.currentTime > 0.15 && s.playing === true && document.getElementById('npPauseIcon').style.display === 'block';
    }, null, { timeout: 10000 });
    const npRestore = await page.evaluate(() => ({
      title: document.getElementById('npTitle').textContent.trim(),
      src: String(window.audio.src || ''),
      paused: window.audio.paused,
      time: window.audio.currentTime,
      state: JSON.parse(localStorage.getItem('music_state') || 'null'),
      pauseIcon: document.getElementById('npPauseIcon').style.display
    }));
    assert.equal(npRestore.title, '本地测试曲');
    assert.equal(npRestore.src.startsWith('blob:'), true, '完整播放器必须加载 IndexedDB 本地曲');
    assert.equal(npRestore.paused, false, '完整播放器恢复后应播放');
    assert.ok(npRestore.time > 0.15, '完整播放器恢复应回到保存断点');
    assert.equal(npRestore.state.id, localId);
    assert.equal(npRestore.pauseIcon, 'block');
    assert.deepEqual(pageErrors, [], '本地曲恢复不得有未捕获异常');
  } finally {
    await localContext.close();
  }
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
console.log('MUSIC_PLAYER_STATE_BROWSER_OK');
