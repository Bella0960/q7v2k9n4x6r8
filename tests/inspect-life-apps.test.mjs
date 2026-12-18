import test from 'node:test';
import assert from 'node:assert/strict';
import { createLifeCore } from '../inspect-phone/life/index.js';

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
  setItem(key, value) { this.map.set(key, String(value)); }
  removeItem(key) { this.map.delete(key); }
}

const NOW = new Date('2026-12-18T10:00:00+08:00').getTime();

function createCore(roleId = 'role-a', storage = new MemoryStorage(), accountId = 'MAO-TEST0000000001') {
  const core = createLifeCore({
    roleId,
    accountId,
    storage,
    contextStorage: null,
    role: { id: roleId, name: roleId === 'role-a' ? '小林' : '阿澈' },
    clock: () => NOW
  });
  core.initialize();
  return core;
}

test('备忘录支持创建、搜索、待办完成和事件记录', async () => {
  const storage = new MemoryStorage();
  const core = createCore('notes-role', storage);

  const note = await core.notes.create({
    title: '买猫粮',
    content: '下班顺路买鸡肉味',
    category: 'todo',
    tags: ['猫', '购物']
  });
  assert.match(note.id, /^notes_note_/);
  assert.equal(note.completed, false);
  assert.ok(note.lifeEventId);

  const done = await core.notes.toggleCompleted(note.id, true);
  assert.equal(done.completed, true);

  const found = core.notes.list({ query: '猫粮' });
  assert.equal(found.length, 1);
  assert.equal(core.notes.list({ category: 'todo', completed: true }).length, 1);

  const events = core.events.list({ sourceApp: 'notes' });
  assert.ok(events.some(event => event.type === 'notes.created'));
  assert.ok(events.some(event => event.type === 'notes.updated'));
});

test('日历区分未来安排、完成和取消状态，刷新后仍可恢复', async () => {
  const storage = new MemoryStorage();
  const core = createCore('calendar-role', storage);
  const tomorrow = NOW + 24 * 3600_000;

  const schedule = await core.calendar.create({
    title: '明天和朋友吃饭',
    startsAt: tomorrow,
    endsAt: tomorrow + 2 * 3600_000,
    category: 'date',
    location: '武汉'
  });
  assert.equal(schedule.derivedStatus, undefined); // create 返回原始记录，列表负责派生
  assert.equal(core.calendar.list({ status: 'upcoming' }).length, 1);

  await core.calendar.complete(schedule.id);
  assert.equal(core.calendar.list({ status: 'completed' }).length, 1);

  const reopened = createCore('calendar-role', storage);
  assert.equal(reopened.calendar.list().length, 1);
  assert.equal(reopened.calendar.list({ status: 'completed' }).length, 1);
  assert.equal(reopened.events.list({ sourceApp: 'calendar' }).length >= 2, true);
});

test('相册保存分类、拍摄时间、相册名和描述并支持检索', async () => {
  const storage = new MemoryStorage();
  const core = createCore('album-role', storage);

  const photo = await core.album.create({
    description: '傍晚的江滩，雾很大',
    category: 'travel',
    albums: ['武汉', '冬天'],
    location: '汉口江滩',
    takenAt: NOW - 3600_000
  });

  assert.ok(photo.id.startsWith('album_photo_'));
  assert.equal(core.album.list({ category: 'travel' }).length, 1);
  assert.equal(core.album.list({ album: '武汉' }).length, 1);
  assert.equal(core.album.list({ query: '江滩' }).length, 1);
  assert.deepEqual(core.album.albums(), ['冬天', '武汉']);
});

test('一次联动活动在日历、备忘录、相册和时间线中共享 correlationId', async () => {
  const storage = new MemoryStorage();
  const core = createCore('activity-role', storage);
  const correlationId = 'cor_shared_activity_001';

  const result = await core.activity.recordActivity({
    correlationId,
    title: '周末出门拍照',
    occurredAt: NOW,
    calendar: { title: '出门拍照', startsAt: NOW + 3600_000, category: 'personal' },
    note: { title: '想拍雾中的街', category: 'idea' },
    album: { description: '提前整理相机', category: 'daily' }
  });

  assert.equal(result.ok, true);
  assert.equal(result.errors.length, 0);
  assert.equal(result.calendar.correlationId, correlationId);
  assert.equal(result.note.correlationId, correlationId);
  assert.equal(result.album.correlationId, correlationId);

  const correlated = core.events.correlation(correlationId);
  assert.equal(correlated.length, 4);
  assert.deepEqual(
    correlated.map(event => event.sourceApp).sort(),
    ['album', 'calendar', 'life-activity', 'notes']
  );
  assert.ok(correlated.every(event => event.correlationId === correlationId));
});

test('不同角色和认证账号的应用数据互相隔离', async () => {
  const storage = new MemoryStorage();
  const a = createCore('role-a', storage, 'account-1');
  const b = createCore('role-b', storage, 'account-1');
  const a2 = createCore('role-a', storage, 'account-2');

  await a.notes.create({ title: 'A账号1的私人记录', category: 'note' });
  await b.notes.create({ title: 'B账号1的私人记录', category: 'note' });
  await a2.notes.create({ title: 'A账号2的私人记录', category: 'note' });

  assert.equal(a.notes.list().length, 1);
  assert.equal(b.notes.list().length, 1);
  assert.equal(a2.notes.list().length, 1);
  assert.notEqual(a.notes.list()[0].title, b.notes.list()[0].title);
  assert.notEqual(a.storageKey, a2.storageKey);
  assert.notEqual(a.notes.repository.key, b.notes.repository.key);
  assert.notEqual(a.notes.repository.key, a2.notes.repository.key);

  const reopenedA = createCore('role-a', storage, 'account-1');
  assert.equal(reopenedA.notes.list()[0].title, 'A账号1的私人记录');
});

test('非法输入不会写入半成品业务记录', async () => {
  const storage = new MemoryStorage();
  const core = createCore('validation-role', storage);

  await assert.rejects(() => core.notes.create({ title: '', content: '' }), error => error.code === 'NOTE_EMPTY');
  await assert.rejects(() => core.calendar.create({ title: '无效时间' }), error => error.code === 'CALENDAR_TIME_REQUIRED');
  await assert.rejects(() => core.album.create({ description: '未来照片', takenAt: NOW + 999_999_999 }), error => error.code === 'PHOTO_TIME_IN_FUTURE');

  assert.equal(core.notes.list().length, 0);
  assert.equal(core.calendar.list().length, 0);
  assert.equal(core.album.list().length, 0);
});
