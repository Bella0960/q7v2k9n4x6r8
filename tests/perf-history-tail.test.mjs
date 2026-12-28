// History tail parsing: conversation previews and the r21 initial window must
// not require full JSON.parse of every stored history on page entry.
// The function under test is extracted from the bridge source so this test
// always exercises the shipped implementation.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const bridge = fs.readFileSync(new URL('../shared/js/chat-v21-bridge.js', import.meta.url), 'utf8');
const start = bridge.indexOf('function parseArrayTail');
assert.ok(start >= 0, 'parseArrayTail exists in bridge');
const end = bridge.indexOf('\n  // Last maxItems entries', start);
assert.ok(end > start, 'parseArrayTail block located');
const parseArrayTail = new Function(
  bridge.slice(start, end) + '\nreturn parseArrayTail;'
)();

const cases = [
  [],
  [{ a: 1 }],
  [{ a: 1 }, { b: 'x,y{z}["]\\"q' }, { c: [1, { d: '}]' }] }],
  Array.from({ length: 500 }, (_, i) => ({
    role: i % 2 ? 'user' : 'assistant',
    text: 'msg ' + i + ' "quoted" \\ slash } ] ,',
    time: i
  })),
  [1, 'two', true, null, { x: 1 }, [1, 2], 'three'],
  [{ text: 'emoji 😀 and \n newline \t tab' }, { text: 'ends with backslash \\\\' }]
];

test('tail parse returns exactly the last N elements', () => {
  for (const arr of cases) {
    const raw = JSON.stringify(arr);
    for (const n of [1, 2, 3, 10, 200, 10000]) {
      const got = parseArrayTail(raw, n);
      assert.ok(got, `null for n=${n}`);
      assert.deepEqual(got.items, arr.slice(-n), `mismatch n=${n}`);
      if (arr.length < n) assert.equal(got.complete, true);
      if (arr.length > n) assert.equal(got.complete, false);
    }
  }
});

test('tail parse handles pretty-printed JSON', () => {
  const arr = cases[3];
  const got = parseArrayTail(JSON.stringify(arr, null, 2), 5);
  assert.deepEqual(got.items, arr.slice(-5));
});

test('tail parse rejects non-array or corrupt input for full-parse fallback', () => {
  for (const raw of ['', 'not json', '{"a":1}', '[{', '[]x', null, undefined, 42]) {
    assert.equal(parseArrayTail(raw, 5), null, 'should null: ' + raw);
  }
  assert.deepEqual(parseArrayTail('[]', 5), { items: [], complete: true });
});

test('tail parse rejects truncation ending at a nested close (no pseudo-tail)', () => {
  // Missing outer ']': full parse fails, so the tail must fall back (null),
  // not invent items from the nested array.
  for (const n of [2, 5, 20, 28, 200]) {
    assert.equal(parseArrayTail('[[1,2]', n), null, 'n=' + n);
    assert.equal(parseArrayTail('[1,[2,3]', n), null, 'n=' + n);
  }
  assert.equal(parseArrayTail('x[1,2]', 5), null);
  // Exact-fit tails are complete, not incomplete.
  assert.deepEqual(parseArrayTail('[1,2]', 2), { items: [1, 2], complete: true });
  assert.deepEqual(parseArrayTail('[[1,2,3]]', 1), { items: [[1, 2, 3]], complete: true });
});

test('bridge uses tail parsing for previews and the initial window', () => {
  assert.match(bridge, /readArrayTail\('chat_history_' \+ id, 20\)/);
  assert.match(bridge, /readArrayTail\('chat_history_' \+ id, 28\)/);
  assert.match(bridge, /runtime.prepareR21HistoryBootstrap/);
});
