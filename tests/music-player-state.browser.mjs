/**
 * APP-MUSIC-002 / APP-MUSIC-003: 真实浏览器验收
 * 覆盖：断点保存限频、最近播放即时排序、Play Now/专辑 Shuffle 真播放、
 * 搜索标签筛选、专辑歌曲数、歌词显示与自动滚动设置持久化、三视口横向溢出。
 * 不请求真实音频源：仅替换 HTMLMediaElement 的播放与时间读数。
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
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });

  for (const width of [375, 390, 430]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block'
    });
    try {
      await context.route('**/*', route => route.request().url().startsWith(origin + '/')
        ? route.continue() : route.abort());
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
      assert.equal((await page.locator('#heroSub').textContent()).trim(), '5 songs · 2012');
      assert.equal((await page.locator('#albumMetaLine').textContent()).trim(), 'Album · 5 songs · 2012');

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
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
console.log('MUSIC_PLAYER_STATE_BROWSER_OK');
