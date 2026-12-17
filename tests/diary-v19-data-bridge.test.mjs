import test from 'node:test';
import assert from 'node:assert/strict';

const bridge = await import('../diary/js/diary-v19-data-bridge.js');
const api = globalThis.MaoDiaryV19Bridge || bridge.default;

test('正式日记映射为 V19 模型时保留日期、标签数组和角色留言', () => {
  const v19 = api.toV19Entry({
    id: 'd1',
    date: '2026-12-17',
    title: '标题',
    content: '正文',
    tags: ['雪', '日记'],
    noteType: '日记',
    charComments: [{ id: 'c1', text: '留言' }]
  });

  assert.equal(v19.day, '2026-12-17');
  assert.equal(v19.date, '17.12');
  assert.equal(v19.tags, '雪, 日记');
  assert.deepEqual(v19.tagList, ['雪', '日记']);
  assert.equal(v19.charComments.length, 1);
});

test('V19 保存映射回正式结构，照片不进入文字存储', () => {
  const mapped = api.toOfficialEntry({
    id: 'd1',
    day: '2026-12-17',
    title: '新标题',
    content: '新正文',
    body: '新标题\n\n新正文',
    kind: '日记',
    time: '21:08',
    tags: '雪, 备忘',
    mood: '平静',
    favorite: true,
    pinned: false,
    remark: '备注',
    photos: ['data:image/jpeg;base64,AAA']
  }, {
    id: 'd1',
    createdAt: '2026-12-17T12:00:00.000Z',
    charComments: [{ id: 'old', text: '旧留言' }]
  });

  assert.equal(mapped.entry.date, '2026-12-17');
  assert.equal(mapped.entry.noteType, '日记');
  assert.deepEqual(mapped.entry.tags, ['雪', '备忘']);
  assert.equal(mapped.entry.photoCount, 1);
  assert.equal('photos' in mapped.entry, false);
  assert.equal('photo' in mapped.entry, false);
  assert.deepEqual(mapped.entry.charComments.map(c => c.id), ['old']);
  assert.equal(mapped.photos[0], 'data:image/jpeg;base64,AAA');
});

test('合并初始数据时不把 V19 内置 sample 演示记录迁移为正式日记', () => {
  const merged = api.mergeInitialRecords(
    [{ id: 'real', date: '2026-12-17' }],
    [
      { id: 'sample-0', day: '2026-10-24', body: '演示', time: '22:00' },
      { id: 'local-1', day: '2026-12-17', body: '用户新建', time: '21:00' }
    ]
  );
  assert.deepEqual(merged.map(e => e.id), ['real', 'local-1']);
});

test('IndexedDB 照片行按 entryId::index 分组', () => {
  const grouped = api.groupPhotos([
    { key: 'd1::0', data: 'a' },
    { key: 'd1::2', data: 'c' },
    { key: 'd2::0', data: 'b' }
  ]);
  assert.deepEqual([...grouped.d1], ['a', undefined, 'c']);
  assert.deepEqual(grouped.d2, ['b']);
});
