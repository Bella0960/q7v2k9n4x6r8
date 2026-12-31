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
  // Legacy keys the batch already found missing migrate from that state;
  // delegating to the single-icon read would re-read each one individually.
  assert.doesNotMatch(fn, /getDesktopIcon\(/, 'no per-legacy-key single read after the batch');
  assert.match(fn, /migrateDesktopIconLegacy\(k,legacy\)/, 'legacy keys migrate directly');
  assert.match(store, /getDesktopIcons: getDesktopIcons/, 'batch API exported');
});

test('legacy desktop-icon migration does not re-read the known-missing key', () => {
  const fn = store.slice(store.indexOf('function migrateDesktopIconLegacy'), store.indexOf('function getDesktopIcon('));
  assert.match(fn, /migrateLegacyIfCurrent\(key,legacy/, 'CAS migration is the only guard read');
  assert.doesNotMatch(fn, /getByKey\(|getDesktopIcon\(/, 'no duplicate single-read round trip');
  assert.equal((fn.match(/readDB\(/g) || []).length, 1, 'one fallback read, only after migration failure');
});

test('desktop visible-icon refresh uses the batch, not per-tile reads', () => {
  const fn = index.slice(index.indexOf('function readVisibleIcons'), index.indexOf('function scheduleIconRefresh'));
  assert.match(fn, /store\.getDesktopIcons\(appIds\.map/);
  assert.match(fn, /requestedIcons\.get\(btn\) === revision/, 'revision dedupe preserved');
  assert.match(fn, /applyIcon\(source, entry\.iconEl, revision\)/, 'apply path unchanged');
  // Stores without the batch API still read once per app, not per tile:
  // duplicate tiles for one app share the compat-path read.
  assert.match(fn, /if \(!reads\.has\(entry\.appId\)\) reads\.set\(entry\.appId/);
  assert.match(fn, /source = reads\.get\(entry\.appId\)/);
});
