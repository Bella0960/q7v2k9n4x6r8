/**
 * 角色可联系时段 · 纯策略回归（第六阶段）
 *
 * 覆盖：时区换算、跨午夜窗口、状态优先级、关闭语义、授权压制、
 * 以及服务端按 (user_id, character_id) 隔离的静态契约。
 * 运行：node --test tests/character-schedule-policy.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');
const source = fs.readFileSync(path.join(root, 'shared/js/phone/character-schedule-policy.js'), 'utf8');
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(source, sandbox);
const P = sandbox.window.CharacterSchedulePolicy;

test('时区：合法 IANA 通过，伪造时区被拒', () => {
  assert.equal(P.isValidTimeZone('Asia/Shanghai'), true);
  assert.equal(P.isValidTimeZone('America/New_York'), true);
  assert.equal(P.isValidTimeZone('UTC'), true);
  assert.equal(P.isValidTimeZone('Mars/Base'), false);
  assert.equal(P.isValidTimeZone(''), false);
});

test('时区换算：同一 UTC 时刻在上海与纽约的小时不同', () => {
  const nowMs = Date.UTC(2026, 11, 14, 0, 0, 0);
  const sh = P.getTimeZoneParts(nowMs, 'Asia/Shanghai');
  const ny = P.getTimeZoneParts(nowMs, 'America/New_York');
  assert.equal(sh.ok, true);
  assert.equal(ny.ok, true);
  assert.equal(sh.hour, 8);
  assert.equal(ny.hour, 19); // 12/13 19:00 EST
  assert.notEqual(sh.minutesOfDay, ny.minutesOfDay);
});

test('跨午夜窗口：22:00→06:00 在 23:30 与 02:00 命中，12:00 不命中', () => {
  const tz = 'Asia/Shanghai';
  const at = (h, m) => Date.UTC(2026, 11, 14, h - 8, m, 0); // 上海本地 → UTC
  const win = { start: '22:00', end: '06:00' };
  assert.equal(P.isWithinWindow(at(23, 30), tz, win).matches, true);
  assert.equal(P.isWithinWindow(at(2, 0), tz, win).matches, true);
  assert.equal(P.isWithinWindow(at(12, 0), tz, win).matches, false);
});

test('状态优先级：外出 > 休息 > 忙碌 > 允许 > 未配置', () => {
  const tz = 'Asia/Shanghai';
  const partsAt = (h, m) => P.getTimeZoneParts(Date.UTC(2026, 11, 14, h - 8, m, 0), tz);
  const schedule = {
    active: [{ start: '08:00', end: '23:00' }],
    busy: [{ start: '12:00', end: '13:00' }],
    asleep: [{ start: '23:00', end: '07:00' }],
    away: false
  };
  assert.equal(P.resolveCharacterState(partsAt(18, 0), schedule).state, P.CHARACTER_STATES.ACTIVE);
  assert.equal(P.resolveCharacterState(partsAt(12, 30), schedule).state, P.CHARACTER_STATES.BUSY);
  assert.equal(P.resolveCharacterState(partsAt(2, 0), schedule).state, P.CHARACTER_STATES.ASLEEP);
  assert.equal(P.resolveCharacterState(partsAt(18, 0), Object.assign({}, schedule, { away: true })).state, P.CHARACTER_STATES.AWAY);
});

test('关闭语义：没有 active 窗口的角色为 inactive，不会主动联系', () => {
  const parts = P.getTimeZoneParts(Date.UTC(2026, 11, 14, 6, 0, 0), 'Asia/Shanghai');
  const state = P.resolveCharacterState(parts, { active: [], busy: [], asleep: [], away: false });
  assert.equal(state.state, P.CHARACTER_STATES.INACTIVE);
});

test('授权压制：全局自治关闭时，角色开关无法放大权限', () => {
  const off = P.resolveAutonomy({ globalAutonomyEnabled: false, characterAutonomyEnabled: true });
  assert.equal(off.allowed, false);
  assert.equal(off.reason, 'global-autonomy-off');
  const notSet = P.resolveAutonomy({ characterAutonomyEnabled: true });
  assert.equal(notSet.allowed, false, '缺少全局开关视为未授权，不猜默认值');
  const both = P.resolveAutonomy({ globalAutonomyEnabled: true, characterAutonomyEnabled: true });
  assert.equal(both.allowed, true);
});

test('服务端隔离契约：作息按 (user_id, character_id) 读写', () => {
  const store = fs.readFileSync(path.join(root, 'worker/lib/store.js'), 'utf8');
  const setFn = store.match(/\n  setCharacterSchedule\([\s\S]{0,1200}?\n  \}/);
  const getFn = store.match(/\n  getCharacterSchedule\(userId[\s\S]{0,900}?\n  \}/);
  assert.ok(setFn, 'store.setCharacterSchedule 必须存在');
  assert.ok(getFn, 'store.getCharacterSchedule 必须存在');
  for (const [name, body] of [['set', setFn[0]], ['get', getFn[0]]]) {
    assert.match(body, /character_schedules/, name + ' 必须读写 character_schedules 表');
    assert.match(body, /userId/, name + ' 必须以 userId 为作用域');
    assert.match(body, /characterId/, name + ' 必须以 characterId 为作用域');
  }
});