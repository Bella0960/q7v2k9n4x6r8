import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../worldbook/worldbook/worldbook.html', import.meta.url), 'utf8');
function mount(raw) {
  const ctx = {
    raw, window: {}, document: {querySelector: () => null},
    localStorage: {
      getItem: () => ctx.raw,
      setItem: (_, bytes) => { if (!ctx.drop) ctx.raw = bytes; }
    }
  };
  vm.runInNewContext(source.slice(source.indexOf('  var STORAGE_KEY ='), source.indexOf('  function genId()')), ctx);
  return ctx;
}

test('reading or adding a book preserves numeric titles and unknown legacy records', () => {
  const saved = [{id:'12', title:'12', content:'chapter'}, null, {legacy:true}];
  const ctx = mount(JSON.stringify(saved));
  const list = ctx.loadBooks();
  assert.equal(ctx.raw, JSON.stringify(saved));
  list.push({id:'next'});
  ctx.saveBooks(list);
  assert.deepEqual(JSON.parse(ctx.raw), [...saved, {id:'next'}]);
});

test('invalid source, replaced data, lost session and dropped writes cannot report success', () => {
  for (const raw of ['{bad','{}','null','']) {
    const ctx = mount(raw);
    assert.throws(() => ctx.saveBooks(ctx.loadBooks()), /CONFLICT/);
    assert.equal(ctx.raw, raw);
  }
  const ctx = mount(null);
  const list = ctx.loadBooks();
  list.push({id:'new'});
  ctx.drop = true;
  assert.throws(() => ctx.saveBooks(list), /NOT_SAVED/);
  ctx.raw = '[{"id":"other"}]';
  assert.throws(() => ctx.saveBooks(list), /CONFLICT/);
  const current = ctx.loadBooks();
  ctx.window.__MAO_ACCOUNT_SCOPE__ = {ready:true, accountId:'new'};
  assert.throws(() => ctx.saveBooks(current), /CONFLICT/);
});
