import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import vm from 'node:vm';

/* APP-MUSIC-002: 断点保存限频
 * 原实现 Math.floor(currentTime) % 5 === 0 在整个第 5、10、15… 秒内每次 timeupdate 都写一次
 * music_state（同步读+解析+序列化+写+回读校验）。这里按真实合成时间序列验证：
 * 同曲目同一 5 秒断点成功写入后只允许一次；失败不标记成功，同桶最多每秒重试一次；
 * 换歌、跨断点、拖动后仍能保存。 */

const root = fileURLToPath(new URL('../', import.meta.url));
const page = readFileSync(resolve(root, 'music/music.html'), 'utf8');

const start = page.indexOf('  // ===== 断点保存限频');
const end = page.indexOf("  window.audio.addEventListener('seeked'", start);
assert.ok(start > 0 && end > start, 'cannot slice checkpoint throttle block');
const block = page.slice(start, end);

const sandbox = { Number, String, Math, Date };
vm.createContext(sandbox);
vm.runInContext(block, sandbox);
const shouldSave = sandbox.shouldAutoSaveCheckpoint;
const markSaved = sandbox.markAutoSaveCheckpoint;
const reset = sandbox.resetAutoSaveCheckpoint;

// 成功写入的路径：判定为 true 后模拟写盘成功并标记。
function attempt(trackId, timeSec, nowMs) {
  if (!shouldSave(trackId, timeSec, nowMs)) return false;
  markSaved(trackId, timeSec);
  return true;
}

test('同一曲目同一 5 秒断点成功写入后不再重复保存', () => {
  reset();
  assert.equal(attempt('demo_1', 5.0, 0), true);
  assert.equal(attempt('demo_1', 5.2, 100), false);
  assert.equal(attempt('demo_1', 5.6, 200), false);
  assert.equal(attempt('demo_1', 5.99, 300), false);
});

test('跨断点保存，旧逻辑 5 的倍数整秒内会重复写', () => {
  reset();
  assert.equal(attempt('demo_1', 5.0, 0), true);
  assert.equal(attempt('demo_1', 9.9, 100), false);
  assert.equal(attempt('demo_1', 10.0, 200), true);
  assert.equal(attempt('demo_1', 10.4, 300), false);
  assert.equal(attempt('demo_1', 14.9, 400), false);
  assert.equal(attempt('demo_1', 15.0, 500), true);
});

test('写入失败不标记成功，同桶每秒最多重试一次', () => {
  reset();
  assert.equal(shouldSave('demo_1', 20.0, 0), true); // 首次尝试，未写成功
  assert.equal(shouldSave('demo_1', 20.2, 100), false, '失败后同桶不得每帧重试');
  assert.equal(shouldSave('demo_1', 20.6, 900), false);
  assert.equal(shouldSave('demo_1', 20.9, 1100), true, '超过 1 秒应允许同桶重试');
  assert.equal(shouldSave('demo_1', 21.0, 1200), false);
  markSaved('demo_1', 20.9);
  assert.equal(shouldSave('demo_1', 21.4, 1300), false, '成功标记后同桶不再重试');
});

test('同一时间点换曲目仍会保存新曲目的断点', () => {
  reset();
  assert.equal(attempt('demo_1', 20.0, 0), true);
  assert.equal(attempt('demo_2', 20.0, 100), true);
});

test('拖动后允许立即重存同一断点', () => {
  reset();
  assert.equal(attempt('demo_2', 30.0, 0), true);
  reset(); // seeked 事件的真实效果
  assert.equal(attempt('demo_2', 30.2, 100), true);
});

test('时间缺失时按 0 秒处理且不产生 NaN key', () => {
  reset();
  assert.equal(attempt(null, undefined, 0), true);
  assert.equal(attempt(null, undefined, 100), false);
});
