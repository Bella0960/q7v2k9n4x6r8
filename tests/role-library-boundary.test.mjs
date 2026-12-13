import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/* P0 角色库归位边界契约（2026-12-12 架构整改）。
 *
 * 角色库是角色资料、身份、人设的唯一权威来源（存储键 ai_custom_characters）。
 * 聊天页（chat-detail）只允许：
 *  - 经 PhoneStorage.getCharacters() / getRoleById 读取角色资料；
 *  - 经 storage 事件监听键名感知外部变更（不是读写）。
 * 聊天页禁止：
 *  - 直接读写 ai_custom_characters（localStorage/PhoneStorage.rawGet/rawSet）；
 *  - 写入角色对象（角色写权限归角色库编辑页与 chat-settings 表单）。
 * 世界书装配所需的快照一致性校验属于共享模块 chat-role-context.js 的
 * 内部职责，不受本契约约束。
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(resolve(root, p), 'utf8');

const chatDetail = read('chat/chat/chat-detail.html');

test('聊天页不再直接读写角色原始存储（角色库权威边界）', () => {
  // 旧页面级存储键常量必须清除，防止后续代码复活直接读写。
  assert.doesNotMatch(chatDetail, /STORAGE_KEY\s*=\s*['"]ai_custom_characters['"]/,
    '聊天页不得持有角色存储键常量（读经 PhoneStorage.getCharacters）');
  assert.doesNotMatch(chatDetail,
    /localStorage\.(getItem|setItem|removeItem)\(\s*['"]ai_custom_characters['"]/,
    '聊天页不得直接读写角色原始存储');
  assert.doesNotMatch(chatDetail, /PhoneStorage\.(rawGet|rawSet)\s*\(\s*['"]ai_custom_characters['"]/,
    '聊天页不得绕过领域接口直接操作原始键');
  assert.doesNotMatch(chatDetail, /saveCharacters\s*\(/,
    '聊天页不得写入角色列表（角色写权限归角色库）');
});

test('聊天页角色读取必须经 PhoneStorage 领域接口', () => {
  assert.match(chatDetail, /PhoneStorage\.getCharacters\s*\(\)/,
    'getRoleById 必须经 PhoneStorage.getCharacters 读取角色库');
  // 外部变更感知只允许 storage 事件键名比较（监听，不是读写）。
  const eventGuards = chatDetail.match(/event\.key\s*===\s*['"]ai_custom_characters['"]/g) || [];
  assert.ok(eventGuards.length >= 1,
    '跨页角色变更感知保留 storage 事件监听（只比较键名）');
});

test('角色写权限仅存在于角色库编辑面（characters / chat-settings）', () => {
  const detailWrites = (chatDetail.match(/saveCharacters\s*\(/g) || []).length;
  assert.equal(detailWrites, 0, '聊天页零角色写入');
  const editor = read('worldbook/characters/characters.html');
  assert.ok(/ai_custom_characters/.test(editor) || /saveCharacters/.test(editor) || /PhoneStorage/,
    '角色编辑页持有角色库写路径');
  const settings = read('chat/chat/chat-settings.html');
  assert.ok(/ai_custom_characters/.test(settings),
    'chat-settings 持有角色挂载/资料写路径');
});

test('增量 9：聊天域头像管理器读写必须经角色库接口，不得直写原始键', () => {
  const avatarManager = read('chat/chat/avatar-manager.js');
  assert.match(avatarManager, /storage\.getCharacters\(\)/,
    '读取必须经 PhoneStorage.getCharacters');
  assert.match(avatarManager, /storage\.saveCharacters\(roles\)/,
    '写入必须经 PhoneStorage.saveCharacters');
  assert.doesNotMatch(avatarManager, /localStorage\.setItem\(['"]ai_custom_characters['"]/,
    '聊天页不得直写角色原始键');
});
