import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import vm from 'node:vm';

/* APP-MUSIC-002: 断点保存限频
 * 原实现 Math.floor(currentTime) % 5 === 0 在整个第 5、10、15… 秒内每次 timeupdate 都写一次
 * music_state（同步读+解析+序列化+写+回读校验）。这里按真实合成时间序列验证：
 * 同曲目同一 5 秒断点只允许一次写入；换歌、跨断点、拖动后仍能保存。 */

const root = fileURLToPath(new URL('../', import.meta.url));
const page = readFileSync(resolve(root, 'music/music.html'), 'utf8');

const start = page.indexOf("  var lastAutoSaveKey = '';");
const end = page.indexOf("  window.audio.addEventListener('seeked'", start);
assert.ok(start > 0 && end > start, 'cannot slice checkpoint throttle block');
const block = page.slice(start, end);

const sandbox = { Number, String, Math };
vm.createContext(sandbox);
vm.runInContext(block, sandbox);
const shouldSave = sandbox.shouldAutoSaveCheckpoint;

test('同一曲目同一 5 秒断点只保存一次', () => {
  const decisions = [5.0, 5.2, 5.6, 5.99].map(t => shouldSave('demo_1', t));
  assert.deepEqual(decisions, [true, false, false, false]);
});

test('跨断点保存，旧逻辑 5 的倍数整秒内会重复写', () => {
  assert.equal(shouldSave('demo_1', 9.9), false); // 仍在第 1 个断点内
  assert.equal(shouldSave('demo_1', 10.0), true);
  assert.equal(shouldSave('demo_1', 10.4), false);
  assert.equal(shouldSave('demo_1', 14.9), false);
  assert.equal(shouldSave('demo_1', 15.0), true);
});

test('同一时间点换曲目仍会保存新曲目的断点', () => {
  assert.equal(shouldSave('demo_1', 20.0), true);
  assert.equal(shouldSave('demo_2', 20.0), true);
});

test('拖动后允许立即重存同一断点', () => {
  assert.equal(shouldSave('demo_2', 30.0), true);
  sandbox.lastAutoSaveKey = ''; // seeked 事件的真实效果
  assert.equal(shouldSave('demo_2', 30.2), true);
});

test('时间缺失时按 0 秒处理且不产生 NaN key', () => {
  sandbox.lastAutoSaveKey = '';
  assert.equal(shouldSave(null, undefined), true);
  assert.equal(shouldSave(null, undefined), false);
});
