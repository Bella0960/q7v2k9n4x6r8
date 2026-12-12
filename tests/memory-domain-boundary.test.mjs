import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/* P0 记忆空间归位边界契约（2026-12-12 架构整改）。
 *
 * 记忆权威实现 = MemoryRecall（shared/js/phone/memory_recall.js）与
 * PhoneStorage 的 memories 通道（含 result 命名空间的探测 API）。
 * raw 键 `chat_memories_<roleId>` 只允许存在于：
 *  1. 共享记忆域模块（memory_recall.js / memory_space_v2.js / phone_context.js /
 *     phone_storage.js / storage/memory-repository.js）；
 *  2. 记忆空间应用本体（worldbook/memory/memory.html，域内 UI）；
 *  3. 备份基础设施（settings/js/backup-modules.js，导出/导入需要原键）；
 *  4. diary.html 的一处 fail-closed 损坏守卫（见下）。
 * 聊天页（chat-detail）不得直接读写 raw 键：读取经 PhoneStorage.getMemories
 * 优先、MemoryRecall 兜底；写入经 PhoneStorage.saveMemories、MemoryRecall 兜底。
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(resolve(root, p), 'utf8');

const RAW_KEY_DOMAIN_OWNERS = [
  'shared/js/phone/memory_recall.js',
  'shared/js/phone/memory_space_v2.js',
  'shared/js/phone/phone_context.js',
  'shared/js/phone/phone_storage.js',
  'shared/js/phone/storage/memory-repository.js',
  'worldbook/memory/memory.html',
  'settings/js/backup-modules.js'
];

const chatDetail = read('chat/chat/chat-detail.html');
const recall = read('shared/js/phone/memory_recall.js');

test('聊天页记忆读写统一经记忆域（MemoryRecall 兜底），不再持有 raw 键', () => {
  assert.doesNotMatch(chatDetail,
    /localStorage\.(getItem|setItem|removeItem)\(\s*['"]chat_memories_/,
    '聊天页不得直接读写 chat_memories_ raw 键');
  assert.match(chatDetail, /window\.MemoryRecall\.getMemories\s*\(/,
    '无 PhoneStorage 时读取必须兜底经 MemoryRecall.getMemories');
  assert.match(chatDetail, /window\.MemoryRecall\.saveMemories\s*\(/,
    '无 PhoneStorage 时写入必须兜底经 MemoryRecall.saveMemories');
  assert.match(chatDetail, /_storage\.getMemories\s*\(/,
    '主路径保持 PhoneStorage.getMemories');
});

test('MemoryRecall 仍是 raw 键兜底的唯一实现（域内）', () => {
  assert.match(recall, /localStorage\.getItem\(\s*['"]chat_memories_' \+ roleId/,
    'MemoryRecall.getMemories 持有 raw 键兜底');
  assert.match(recall, /PhoneStorage\.getMemories/,
    'MemoryRecall 主路径经 PhoneStorage');
  // 聊天页必须真的加载记忆域模块（兜底才可用）。
  const html = chatDetail;
  assert.match(html, /memory_recall\.js/,
    'chat-detail 必须引入 memory_recall.js');
});

test('diary 的 raw 记忆访问仅限一处 fail-closed 损坏守卫', () => {
  const diary = read('diary/diary.html');
  const rawReads = diary.match(/localStorage\.getItem\(\s*['"]chat_memories_/g) || [];
  assert.equal(rawReads.length, 1,
    'diary 只保留一处损坏守卫 raw 读（fail-closed），新增访问必须先归位');
  assert.match(diary, /角色记忆资料异常，未发出请求/,
    '损坏守卫必须在请求发出前失败闭口');
  // 守卫之后的正式读取仍走领域接口。
  assert.match(diary, /PhoneStorage\.getMemories\s*\(/,
    'diary 正式记忆读取经 PhoneStorage.getMemories');
});

test('raw 键所有权清单与仓库实际一致（新增消费方必须先审计）', () => {
  for (const path of RAW_KEY_DOMAIN_OWNERS) {
    const source = read(path);
    assert.match(source, /chat_memories_/, path + ' 登记为 raw 键所有者，必须仍持有该键逻辑');
  }
});
