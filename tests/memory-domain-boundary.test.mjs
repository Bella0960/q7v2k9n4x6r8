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
 *  2. 记忆空间既有落点（worldbook/memory/memory-legacy.html，域内 UI）；
 *     记忆空间 V5（memory.html + memory-v5-runtime.js）只经 PhoneStorage/MemoryRecall 域通道访问；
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
  'worldbook/memory/memory-legacy.html',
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

test('diary 记忆读取经记忆领域结果契约（增量 12：等价保护成立后原始守卫归位）', () => {
  const diary = read('diary/diary.html');
  // 增量 12：MemoryRecall.getMemoriesResult 具备等价损坏保护（缺键空态/CORRUPT_DATA/
  // DB_UNAVAILABLE），diary 的 raw chat_memories_ 直读已清零。
  const rawReads = diary.match(/localStorage\.getItem\(\s*['"]chat_memories_/g) || [];
  assert.equal(rawReads.length, 0,
    'diary 不得直读记忆原始键（结果契约已具备等价保护能力）');
  assert.match(diary, /MemoryRecall\.getMemoriesResult\(role\.id\)/,
    'diary 记忆读取必须经记忆领域结果契约');
  assert.match(diary, /角色记忆资料异常，未发出请求/,
    '损坏仍必须在请求发出前失败闭口（CORRUPT_DATA 分支，原文案保留）');
  assert.match(diary, /memCode==='NOT_FOUND'\)\{memories=\[\];\}/,
    '缺键按合法空态放行（与原 null 键语义一致）');
});

test('记忆空间 V5 经记忆域通道访问，不持有 raw 键', () => {
  const v5 = read('worldbook/memory/memory.html');
  const runtime = read('worldbook/memory/memory-v5-runtime.js');
  assert.doesNotMatch(v5, /localStorage\.(getItem|setItem|removeItem)\(\s*['"]chat_memories_/);
  assert.doesNotMatch(runtime, /localStorage\.(getItem|setItem|removeItem)\(\s*['"]chat_memories_/,
    'V5 不得直读/直写记忆原始键');
  assert.match(runtime, /S\.saveMemories\(roleId, list\)/, '写入必须经 PhoneStorage.saveMemories');
  assert.match(runtime, /R\.upsertMemory/, '索引加入长期记忆必须经 MemoryRecall');
  assert.match(runtime, /R\.readSummaryMemories/, '整理读取必须经 MemoryRecall 结果契约');
});

test('raw 键所有权清单与仓库实际一致（新增消费方必须先审计）', () => {
  for (const path of RAW_KEY_DOMAIN_OWNERS) {
    const source = read(path);
    assert.match(source, /chat_memories_/, path + ' 登记为 raw 键所有者，必须仍持有该键逻辑');
  }
});
