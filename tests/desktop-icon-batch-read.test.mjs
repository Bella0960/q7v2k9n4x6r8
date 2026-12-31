import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const store = fs.readFileSync('shared/js/wallpaper-store.js', 'utf8');
const index = fs.readFileSync('index.html', 'utf8');

test('desktop icons batch-read in one readonly transaction', () => {
  const fn = store.slice(store.indexOf('function getDesktopIcons'), store.indexOf('function getExistingKeys'));
  assert.match(fn, /db\.transaction\(STORE_NAME,'readonly'\)/);
  assert.equal((fn.match(/\.transaction\(/g) || []).length, 1, 'exactly one transaction for the batch');
  assert.match(fn, /isDesktopIconKey/, 'keys stay validated');
  assert.match(fn, /getDesktopIcon\(k\)/, 'legacy migration still delegates per legacy key');
  assert.match(store, /getDesktopIcons: getDesktopIcons/, 'batch API exported');
});

test('desktop visible-icon refresh uses the batch, not per-tile reads', () => {
  const fn = index.slice(index.indexOf('function readVisibleIcons'), index.indexOf('function scheduleIconRefresh'));
  assert.match(fn, /store\.getDesktopIcons\(appIds\.map/);
  assert.match(fn, /requestedIcons\.get\(btn\) === revision/, 'revision dedupe preserved');
  assert.match(fn, /applyIcon\(source, entry\.iconEl, revision\)/, 'apply path unchanged');
});
