import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync('shared/js/phone/phone_storage.js', 'utf8');
function read(seed, unavailable = false) {
  let legacyReads = 0;
  const writes = [];
  const localStorage = {
    getItem(key) {
      if (key === 'phone_data_v2') {
        legacyReads++;
        if (unavailable) throw new Error('denied');
      }
      return seed[key] ?? null;
    },
    setItem(key) { writes.push(key); },
    removeItem(key) { writes.push(key); }
  };
  const window = {};
  runInNewContext(source, { localStorage, window, console: { warn() {} } });
  legacyReads = 0;
  writes.length = 0;
  const value = window.PhoneStorage.result.getChatHistory('r');
  assert.deepEqual(writes, []);
  return { value, legacyReads };
}

test('malformed primary rows never trigger legacy reads', () => {
  for (const primary of ['[null]', '["bad"]', '{}', '{broken']) {
    const { value, legacyReads } = read({ chat_history_r: primary, phone_data_v2: '{}' });
    assert.equal(value.error?.code, 'CORRUPT_DATA');
    assert.equal(legacyReads, 0);
  }
});

test('old storage distinguishes damage, unavailability and valid empty history', () => {
  for (const legacy of ['{broken', '[]', '{"r":42}', '{"r":{"chat":[]}}', '{"r":{"chat":{"history":[null]}}}']) {
    assert.equal(read({ phone_data_v2: legacy }).value.error?.code, 'CORRUPT_DATA');
  }
  assert.equal(read({}, true).value.error?.code, 'DB_UNAVAILABLE');
  const empty = read({ phone_data_v2: '{"r":{"chat":{"history":[]}}}' }).value;
  assert.equal(empty.ok, true);
  assert.equal(empty.meta.source, 'phone_data_v2');
  assert.equal(empty.value.length, 0);
});
