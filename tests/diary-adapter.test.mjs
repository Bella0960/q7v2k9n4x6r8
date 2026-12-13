import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/* P0 增量 11 任务 B：日记真实适配器源码契约。
 *
 * 锁定：diary 页注册自己的 manifest（应用业务留在应用内）；日记写作生产路径
 * generatePersonRecord 经 MAOMAOAppAdapters.prepareContext 消费适配器（真实
 * 用户操作路径，非测试桩）；diaryWritingPrompt 预计算上下文与直调路径输出
 * 逐字节一致；缓存版本同步；适配层不可用与失败闭口不静默降级。
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(resolve(root, p), 'utf8');
const diary = read('diary/diary.html');
const sw = read('sw.js');

test('diary 页注册自己的 manifest（应用业务归属日记应用）', () => {
  assert.match(diary, /MAOMAOAppAdapters\.register\(/, 'diary 必须注册自己的适配器');
  assert.match(diary, /appId:\s*'diary'/, '');
  assert.match(diary, /scene === 'diary-generation'/, '场景门槛限定 diary-generation');
  assert.match(diary, /diaryRoleContext\(role, target\.topic, target\.requirePersona === true\)/,
    'prepareContext 必须复用 diaryRoleContext 既有实现（不复制业务）');
  assert.match(diary, /ownerType:\s*'role'/, 'ownership 必须声明角色归属');
});

test('日记写作生产路径经适配器消费（真实用户操作路径）', () => {
  assert.match(diary, /MAOMAOAppAdapters\.prepareContext\(\{[\s\S]*?appId:\s*'diary'[\s\S]*?scene:\s*'diary-generation'/,
    'generatePersonRecord 必须经适配器取得上下文');
  assert.match(diary, /应用适配层不可用，本轮生成已停止/,
    '适配层缺失必须用户可见停止，不得静默降级');
  assert.match(diary, /日记上下文不可用（/,
    '适配失败必须用户可见停止');
  assert.match(diary, /system=diaryWritingPrompt\(role,kind,prepared\.sections\.contextText\)/,
    '写作提示词必须消费适配器返回的 contextText');
  assert.doesNotMatch(diary,
    /system=diaryWritingPrompt\(role,kind\)\s*;[\s\S]*?PhoneAPI\.complete\(\{system:system[\s\S]*?temperature:0\.85/,
    '写作路径不得绕过适配器直调 diaryWritingPrompt');
});

test('diaryWritingPrompt 预计算与直调路径输出一致（等价性契约）', () => {
  assert.match(diary, /function diaryWritingPrompt\(role,kind,preparedContext\)/,
    '必须支持预计算上下文参数');
  assert.match(diary, /var contextText=preparedContext!==undefined\?preparedContext:diaryRoleContext\(role,'角色日常'\+kind\+' '\+todayKey\(\),true\)/,
    '未提供预计算时保持原直调行为（同一参数）');
  assert.doesNotMatch(diary, /仅输出备忘录正文。\\n'\+diaryRoleContext\(role/,
    '备忘录嵌入必须改用 contextText');
  assert.doesNotMatch(diary, /格式说明或前言。\\n'\+diaryRoleContext\(role/,
    '日记嵌入必须改用 contextText');
});

test('缓存版本同步：diary script 标签与 sw 预缓存一致（ca 反复遗漏教训）', () => {
  const pin = /app-adapters\.js\?v=(\d+\w+)/.exec(diary);
  assert.ok(pin, 'diary 必须给 app-adapters.js 版本参数');
  assert.ok(sw.includes('app-adapters.js?v=' + pin[1]),
    'sw 预缓存必须与页面版本参数一致：' + pin[1]);

});
