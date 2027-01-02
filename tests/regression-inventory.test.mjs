import test from 'node:test';
import assert from 'node:assert/strict';
import {inventory,select} from '../scripts/browser-inventory.mjs';

test('browser inventory separates fixtures, node defaults and standalone scripts',()=>{
  const rows=inventory(), all=select(rows,'all');
  assert.equal(new Set(rows.map(r=>r.path)).size,rows.length);
  assert.equal(all.length,select(rows,'supplemental').length+select(rows,'node-default').length);
  assert.equal(all.length,['data','core','feature'].flatMap(r=>select(rows,r)).length);
  assert.ok(!all.some(r=>r.path==='tests/life-browser-scope.mjs'));
  for(const file of ['tests/chat-group-generation.browser.mjs','tests/chat-group-context.browser.mjs',
    'tests/mobile-novel.browser.cjs','tests/fanwai-build-browser.smoke.mjs']) {
    assert.equal(select(rows,file)[0].lane,'supplemental');
  }
  assert.equal(select(rows,'tests/memory-index-spacing.browser.test.mjs')[0].lane,'node-default');
  assert.equal(select(rows,'tests/backup-music-clear-guard.browser.mjs')[0].risk,'data');
  assert.throws(()=>select(rows,'missing'));
});
