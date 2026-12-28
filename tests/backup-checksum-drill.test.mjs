import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Load the real backup engine the same way tests/backup-modules.test.mjs does,
// with a probe exposing the checksum + restore internals.
const registrySource = readFileSync(new URL('../settings/js/backup-modules.js', import.meta.url), 'utf8');
const backupSource = readFileSync(new URL('../settings/js/backup.js', import.meta.url), 'utf8');
const injection = '    // 新功能使用 MAOMAOBackupRegistry.register()';
assert.ok(backupSource.includes(injection), 'test hook must match the real backup script');

function makeLocalStorage(initial = {}) {
  const storage = Object.assign(Object.create(null), initial);
  Object.defineProperties(storage, {
    getItem: { value(k) { return Object.hasOwn(this, k) ? this[k] : null; } },
    setItem: { value(k, v) { this[k] = String(v); } },
    removeItem: { value(k) { delete this[k]; } },
    clear: { value() { for (const k of Object.keys(this)) delete this[k]; } },
    key: { value(i) { return Object.keys(this)[i] || null; } },
    length: { get() { return Object.keys(this).length; } }
  });
  return storage;
}

function browser(initial = {}, opts = {}) {
  const storage = makeLocalStorage(initial);
  const win = {};
  const downloads = [];
  const toasts = [];
  const prompts = [];
  if (opts.accountId) {
    win.__MAO_ACCOUNT_SCOPE__ = { accountId: opts.accountId, ready: true };
  }
  if (opts.diagnostic) win.MAOMAOStorageDiagnostic = opts.diagnostic;
  class FakeFileReader {
    readAsText(file) {
      this.result = String(file && file._text != null ? file._text : '');
      queueMicrotask(() => this.onload && this.onload({ target: { result: this.result } }));
    }
    readAsDataURL() { queueMicrotask(() => this.onerror && this.onerror(new Error('no blob'))); }
  }
  const ctx = {
    window: win,
    document: {
      getElementById: () => null,
      createElement: () => ({ href: '', download: '', click() {}, remove() {}, style: {} }),
      body: { appendChild() {} }
    },
    localStorage: storage,
    console, Date, Promise, Blob, setTimeout, clearTimeout,
    URL: {
      createObjectURL(blob) { downloads.push(blob); return 'blob:mock/' + downloads.length; },
      revokeObjectURL() {}
    },
    FileReader: FakeFileReader,
    alert: (msg) => toasts.push(String(msg)),
    confirm: (msg) => { prompts.push(String(msg)); return opts.confirm !== false; },
    crypto: globalThis.crypto,
    TextEncoder
  };
  runInNewContext(registrySource, ctx, { filename: 'backup-modules.js' });
  const source = backupSource.replace(injection,
    '    window.__probe = { buildChecksums, verifyBackupChecksums, restore, verifyRestore, snapshot, backupTargets, validateBackupPayload, doExport, validateBackup, isRescueOnlyBackup, handleImportFile, manifestChecksumCore, coverageFromScan, unknownCoverage, finalBackupComplete, hasExportableContent };\n' + injection);
  runInNewContext(source, ctx, { filename: 'backup.js' });
  return { reg: win.MAOMAOBackupRegistry, tools: win.__probe, storage, downloads, toasts, prompts };
}

const scanStub = (report) => ({
  scanCurrentPage: async () => ({
    verdict: 'DOUBLE_ONLY', blindSingle: 0, blindIndexedDB: 0,
    blindChatHistories: 0, conflicts: [], blindValues: {},
    counts: { unscoped: 0, 'other-account': 0, 'foreign-prefixed': 0 },
    idbCounts: { unscoped: 0, 'other-account': 0, 'foreign-prefixed': 0 },
    idbEnumeration: 'scanned',
    ...report
  })
});

async function exportedFile(env) {
  assert.ok(env.downloads.length >= 1, 'export must download a file; toasts=' + env.toasts.join(' | '));
  return JSON.parse(await env.downloads[env.downloads.length - 1].text());
}

const DATA = {
  ai_custom_characters: '[{"id":"r1","name":"合成角色"}]',
  chat_history_r1: '[{"mid":"m1","text":"你好"},{"mid":"m2","text":"在吗"}]',
  phone_data_v2: '{"r1":{}}'
};
const IDB = { 'maomao-fanwai-v1': { episodes: [{ id: 'ep1', kind: 'episode', text: '番外' }] } };

async function packaged(tools, data = DATA, idb = IDB, blindSpot = null) {
  const checksums = await tools.buildChecksums(data, idb, blindSpot);
  assert.ok(checksums, 'checksums must be computable in this environment');
  const obj = {
    __backup: { app: 'phone-app', schema: 2, count: Object.keys(data).length,
      manifest: { checksums } },
    data: JSON.parse(JSON.stringify(data)),
    indexedDB: JSON.parse(JSON.stringify(idb))
  };
  if (blindSpot) obj.blindSpot = JSON.parse(JSON.stringify(blindSpot));
  return obj;
}

test('fanwai database is registered for full and chats-module backup', () => {
  const { tools } = browser();
  assert.ok(tools.backupTargets('').some(t => t.db === 'maomao-fanwai-v1'));
  assert.ok(tools.backupTargets('chats').some(t => t.db === 'maomao-fanwai-v1'));
  const fanwai = tools.backupTargets('').find(t => t.db === 'maomao-fanwai-v1');
  assert.equal(fanwai.clearOnRestore, true);
  assert.equal(JSON.stringify(fanwai.stores.map(s => [s.store, s.keyPath])), JSON.stringify([['episodes', 'id']]));
});

test('checksum round-trip: intact backup verifies ok', async () => {
  const { tools } = browser();
  const obj = await packaged(tools);
  const report = await tools.verifyBackupChecksums(obj);
  assert.equal(report.verdict, 'ok');
  assert.equal(report.problems.length, 0);
});

test('tamper detection: same keys/counts, altered value is corrupt', async () => {
  const { tools } = browser();
  const obj = await packaged(tools);
  obj.data.chat_history_r1 = '[{"mid":"m1","text":"被改过"}]';
  const report = await tools.verifyBackupChecksums(obj);
  assert.equal(report.verdict, 'corrupt');
  assert.ok(report.problems.some(p => p.includes('localStorage')));
});

test('tamper detection: dropped record and added section are corrupt', async () => {
  const { tools } = browser();
  const dropped = await packaged(tools);
  dropped.indexedDB['maomao-fanwai-v1'].episodes = [];
  assert.equal((await tools.verifyBackupChecksums(dropped)).verdict, 'corrupt');
  const added = await packaged(tools);
  added.indexedDB['maomao-assets'] = { assets: [] };
  assert.equal((await tools.verifyBackupChecksums(added)).verdict, 'corrupt');
});

test('legacy backup without checksums is a distinct verdict, not ok', async () => {
  const { tools } = browser();
  const legacy = { __backup: { app: 'phone-app', schema: 2 }, data: DATA, indexedDB: IDB };
  assert.equal((await tools.verifyBackupChecksums(legacy)).verdict, 'legacy-no-checksums');
  const noManifest = { __backup: { app: 'phone-app', schema: 1 }, data: DATA };
  assert.equal((await tools.verifyBackupChecksums(noManifest)).verdict, 'legacy-no-checksums');
});

test('secret keys never enter the checksum (no guessing oracle)', async () => {
  const { tools } = browser();
  const withSecret = { ...DATA, api_settings: '{"key":"sk-synthetic"}' };
  const a = await tools.buildChecksums(withSecret, {}, null);
  const b = await tools.buildChecksums({ ...DATA, api_settings: '{"key":"different"}' }, {}, null);
  assert.equal(a.sections.localStorage.sha256, b.sections.localStorage.sha256);
  assert.equal(a.secretKeysExcluded, 1);
  assert.ok(!JSON.stringify(a).includes('sk-synthetic'));
});

test('blindSpot section is checksummed and tamper-evident', async () => {
  const { tools } = browser();
  const obj = await packaged(tools, DATA, IDB, { chat_history_old: '[{"mid":"x"}]' });
  assert.equal((await tools.verifyBackupChecksums(obj)).verdict, 'ok');
  obj.blindSpot.chat_history_old = '[]';
  assert.equal((await tools.verifyBackupChecksums(obj)).verdict, 'corrupt');
});

/* Restore drill (sandbox): export-shaped package -> wipe -> restore ->
 * reconcile per-conversation counts; then rollback drill: restore the
 * pre-import snapshot and reconcile again. IndexedDB legs need a real
 * browser and are covered by tests/backup-restore-midimport-rollback.browser.mjs
 * (not run here). */
test('restore drill: wipe + restore reconciles; rollback restores pre-import state', async () => {
  const before = {
    ai_custom_characters: '[{"id":"keep"}]',
    chat_history_keep: '[{"mid":"a"},{"mid":"b"},{"mid":"c"}]'
  };
  const { tools, storage } = browser(before);
  const preImport = tools.snapshot(false, false, true);

  const obj = await packaged(tools);
  assert.equal((await tools.verifyBackupChecksums(obj)).verdict, 'ok');

  // Tampered package must be rejected before any write: storage untouched.
  const tampered = JSON.parse(JSON.stringify(obj));
  tampered.data.chat_history_r1 = '[]';
  assert.equal((await tools.verifyBackupChecksums(tampered)).verdict, 'corrupt');
  assert.equal(storage.getItem('chat_history_keep'), before.chat_history_keep);

  // Restore the verified package into the wiped namespace.
  assert.equal(tools.restore(obj.data), true);
  const verify = tools.verifyRestore(obj.data);
  assert.equal(verify.ok, true);
  assert.equal(JSON.parse(storage.getItem('chat_history_r1')).length, 2);
  assert.equal(storage.getItem('chat_history_keep'), null);

  // Rollback drill: pre-import snapshot brings the original state back exactly.
  assert.equal(tools.restore(preImport), true);
  assert.equal(tools.verifyRestore(preImport).ok, true);
  assert.equal(JSON.parse(storage.getItem('chat_history_keep')).length, 3);
  assert.equal(storage.getItem('chat_history_r1'), null);
});

/* ---- round3 review remediation (M1/M2/M4/M5 + minors) ---- */

async function packagedWithManifest(tools, { data = DATA, idb = IDB, blindSpot = null } = {}) {
  const manifest = {
    schema: 2, scope: null,
    account: { id: 'MAO-AAAAAAAAAAAA' },
    localStorage: { count: Object.keys(data).length, keys: Object.keys(data).sort() },
    databases: {}, media: { errors: [], warnings: [], missingAudio: [], missingImages: [], missingFonts: [] },
    complete: false,
    coverage: { status: 'scanned', verdict: 'DUAL_GENERATION', blindSingle: 1, blindIndexedDB: 1, blindChatHistories: 1, conflicts: 0, unscoped: 0, otherAccount: 0, foreignPrefixed: 0 },
    excluded: [], notBackedUp: [],
    blindSpot: blindSpot
      ? { count: Object.keys(blindSpot).length, keys: Object.keys(blindSpot).sort(), filteredSecretKeys: 0 }
      : null,
    checksums: null
  };
  const meta = {
    app: 'phone-app', schema: 2, count: Object.keys(data).length,
    indexedDB: { 'maomao-fanwai-v1': 1 }, complete: false,
    warnings: { coverageUnknown: false, blindIndexedDB: 1, checksumsUnavailable: false },
    manifest
  };
  manifest.checksums = await tools.buildChecksums(data, idb, blindSpot,
    tools.manifestChecksumCore(meta));
  assert.ok(manifest.checksums);
  const obj = { __backup: meta, data: JSON.parse(JSON.stringify(data)),
    indexedDB: JSON.parse(JSON.stringify(idb)) };
  if (blindSpot) obj.blindSpot = JSON.parse(JSON.stringify(blindSpot));
  return obj;
}
const clone = (o) => JSON.parse(JSON.stringify(o));

test('M4 manifest key fields are inside the checksum', async () => {
  const { tools } = browser();
  const obj = await packagedWithManifest(tools, { blindSpot: { chat_history_old: '[]' } });
  const ok = await tools.verifyBackupChecksums(obj);
  assert.equal(ok.verdict, 'ok');
  assert.equal(ok.manifestCovered, true);
  const tampers = [
    ['account id', (o) => { o.__backup.manifest.account.id = 'MAO-BBBBBBBBBBBB'; }],
    ['manifest complete false->true', (o) => { o.__backup.manifest.complete = true; }],
    ['top-level complete false->true', (o) => { o.__backup.complete = true; }],
    ['scope injected', (o) => { o.__backup.scope = 'chats'; }],
    ['manifest scope injected', (o) => { o.__backup.manifest.scope = 'chats'; }],
    ['coverage blindIndexedDB erased', (o) => { o.__backup.manifest.coverage.blindIndexedDB = 0; }],
    ['blindSpot key list altered', (o) => { o.__backup.manifest.blindSpot.keys = []; }],
    ['warnings altered', (o) => { o.__backup.warnings.blindIndexedDB = 0; }],
    ['unknown top-level section', (o) => { o.evil = { x: 1 }; }]
  ];
  for (const [label, mutate] of tampers) {
    const tampered = clone(obj);
    mutate(tampered);
    assert.equal((await tools.verifyBackupChecksums(tampered)).verdict, 'corrupt', label);
  }
});

test('M4 malformed checksums are corrupt, never downgraded to legacy', async () => {
  const { tools } = browser();
  const obj = await packagedWithManifest(tools);
  for (const bad of ['garbage', {}, [], 42,
      { algorithm: 'sha256', sections: {}, wholeSha256: 'x' },
      { algorithm: 'md5', sections: obj.__backup.manifest.checksums.sections,
        wholeSha256: obj.__backup.manifest.checksums.wholeSha256 }]) {
    const tampered = clone(obj);
    tampered.__backup.manifest.checksums = bad;
    assert.equal((await tools.verifyBackupChecksums(tampered)).verdict, 'corrupt',
      JSON.stringify(bad));
  }
  const badEntry = clone(obj);
  badEntry.__backup.manifest.checksums.sections.localStorage.sha256 = 'zz';
  assert.equal((await tools.verifyBackupChecksums(badEntry)).verdict, 'corrupt');
  // null is the legitimate "export environment had no SubtleCrypto" value.
  const nulled = clone(obj);
  nulled.__backup.manifest.checksums = null;
  assert.equal((await tools.verifyBackupChecksums(nulled)).verdict, 'legacy-no-checksums');
  // Pre-manifest-coverage files still verify, but report the gap.
  const oldStyle = await packaged(tools);
  const oldReport = await tools.verifyBackupChecksums(oldStyle);
  assert.equal(oldReport.verdict, 'ok');
  assert.equal(oldReport.manifestCovered, false);
});

test('minor: blindSpot secret keys are excluded from hashing at function level', async () => {
  const { tools } = browser();
  const a = await tools.buildChecksums(DATA, {},
    { chat_history_old: '[]', api_settings: '{"key":"one"}', access_token: 't1' });
  const b = await tools.buildChecksums(DATA, {},
    { chat_history_old: '[]', api_settings: '{"key":"two"}', access_token: 't2' });
  assert.equal(a.sections.blindSpot.sha256, b.sections.blindSpot.sha256);
  assert.equal(a.sections.blindSpot.count, 1);
  assert.equal(a.secretKeysExcluded, 2);
  const obj = await packaged(tools, { ...DATA, api_settings: '{"key":"x"}' }, {});
  const report = await tools.verifyBackupChecksums(obj);
  assert.equal(report.secretKeysPresent, 1);
});

test('minor: __proto__ key is counted and tamper-evident, snapshot keeps it', async () => {
  const { tools } = browser(JSON.parse('{"__proto__":"proto-value","ai_custom_characters":"[]"}'));
  const snap = tools.snapshot(true, true);
  assert.deepEqual(Object.keys(snap).sort(), ['__proto__', 'ai_custom_characters']);
  const data = JSON.parse('{"__proto__":"proto-value","ai_custom_characters":"[]"}');
  const obj = await packaged(tools, data, {});
  assert.equal(obj.__backup.manifest.checksums.sections.localStorage.count, 2);
  assert.equal((await tools.verifyBackupChecksums(obj)).verdict, 'ok');
  const tampered = clone(obj);
  tampered.data = JSON.parse('{"__proto__":"changed","ai_custom_characters":"[]"}');
  assert.equal((await tools.verifyBackupChecksums(tampered)).verdict, 'corrupt');
});

test('M1 pure SINGLE_BLIND export produces a rescue backup with blindSpot', async () => {
  const env = browser({}, {
    accountId: 'MAO-AAAAAAAAAAAA',
    diagnostic: scanStub({
      verdict: 'SINGLE_BLIND', blindSingle: 2, blindChatHistories: 1,
      blindValues: { chat_history_r1: '[{"mid":"old"}]', myProfile: '{}' }
    })
  });
  await env.tools.doExport('');
  const file = await exportedFile(env);
  assert.deepEqual(Object.keys(file.data), []);
  assert.equal(file.blindSpot.chat_history_r1, '[{"mid":"old"}]');
  assert.equal(file.__backup.manifest.coverage.verdict, 'SINGLE_BLIND');
  assert.ok(file.__backup.manifest.checksums.sections.manifest);
  assert.ok(file.__backup.manifest.checksums.sections.blindSpot);
  assert.equal((await env.tools.verifyBackupChecksums(file)).verdict, 'ok');
  assert.equal(env.tools.validateBackup(file), '');
  assert.equal(env.tools.isRescueOnlyBackup(file), true);
  assert.ok(env.toasts.some(t => t.includes('救援备份')), env.toasts.join(' | '));
  assert.ok(env.toasts.some(t => t.includes('blindSpot')), env.toasts.join(' | '));
});

test('M1/M2 only single-generation IDB: rescue file, complete=false, toast says uncollected', async () => {
  const env = browser({}, {
    accountId: 'MAO-AAAAAAAAAAAA',
    diagnostic: scanStub({ verdict: 'SINGLE_BLIND', blindIndexedDB: 2 })
  });
  await env.tools.doExport('');
  const file = await exportedFile(env);
  assert.equal(file.__backup.complete, false);
  assert.equal(file.__backup.manifest.complete, false);
  assert.equal(file.__backup.manifest.coverage.blindIndexedDB, 2);
  assert.ok(env.toasts.some(t => t.includes('单代 IndexedDB') && t.includes('未收进')),
    env.toasts.join(' | '));
  assert.equal(env.tools.isRescueOnlyBackup(file), true);
});

test('M2 completeness helpers: uncollected single IDB blocks complete (full export)', () => {
  const { tools } = browser();
  assert.equal(tools.finalBackupComplete(true, { blindIndexedDB: 1 }, ''), false);
  assert.equal(tools.finalBackupComplete(true, { blindIndexedDB: 0 }, ''), true);
  assert.equal(tools.finalBackupComplete(true, { blindIndexedDB: null }, ''), true);
  assert.equal(tools.finalBackupComplete(true, { blindIndexedDB: 1 }, 'chats'), true);
  assert.equal(tools.finalBackupComplete(false, { blindIndexedDB: 0 }, ''), false);
  assert.equal(tools.hasExportableContent(0, 0, { a: '1' }, {}, ''), true);
  assert.equal(tools.hasExportableContent(0, 0, null, { blindIndexedDB: 1 }, ''), true);
  assert.equal(tools.hasExportableContent(0, 0, { a: '1' }, {}, 'chats'), false);
  assert.equal(tools.hasExportableContent(0, 0, null, { blindIndexedDB: 0 }, ''), false);
  const partial = tools.coverageFromScan({
    verdict: 'IDB_UNKNOWN', blindSingle: 0, blindIndexedDB: null,
    blindChatHistories: 0, conflicts: [], idbEnumeration: 'unknown',
    counts: { unscoped: 1 }, idbCounts: {}
  });
  assert.equal(partial.status, 'partial');
  assert.equal(partial.blindIndexedDB, null);
  assert.equal(partial.unscoped, 1);
});

test('M2 visible data + uncollected single IDB: complete=false and toast explicit', async () => {
  const env = browser({ ...DATA }, {
    accountId: 'MAO-AAAAAAAAAAAA',
    diagnostic: scanStub({ verdict: 'DUAL_GENERATION', blindIndexedDB: 1 })
  });
  await env.tools.doExport('');
  const file = await exportedFile(env);
  assert.equal(file.__backup.complete, false);
  assert.equal(file.__backup.manifest.coverage.blindIndexedDB, 1);
  assert.ok(env.toasts.some(t => t.includes('单代 IndexedDB') && t.includes('不完整')),
    env.toasts.join(' | '));
});

test('M5 IDB enumeration failure: coverage partial, never reported as no blind spot', async () => {
  const env = browser({ ...DATA }, {
    accountId: 'MAO-AAAAAAAAAAAA',
    diagnostic: scanStub({
      verdict: 'IDB_UNKNOWN', blindIndexedDB: null, idbEnumeration: 'unknown'
    })
  });
  await env.tools.doExport('');
  const file = await exportedFile(env);
  assert.equal(file.__backup.manifest.coverage.status, 'partial');
  assert.equal(file.__backup.manifest.coverage.blindIndexedDB, null);
  assert.equal(file.__backup.warnings.coverageUnknown, true);
  assert.ok(env.toasts.some(t => t.includes('IndexedDB 枚举失败')), env.toasts.join(' | '));
  assert.ok(!env.toasts.some(t => t.includes('已导出完整备份')), env.toasts.join(' | '));
});

test('minor: scoped export does not collect blindSpot and says so', async () => {
  const env = browser({ chat_history_r1: '[{"mid":"m1"}]', ai_custom_characters: '[]' }, {
    accountId: 'MAO-AAAAAAAAAAAA',
    diagnostic: scanStub({ verdict: 'DUAL_GENERATION', blindSingle: 2, blindIndexedDB: 1 })
  });
  await env.tools.doExport('chats');
  const file = await exportedFile(env);
  assert.equal(file.__backup.scope, 'chats');
  assert.equal(file.blindSpot, undefined);
  assert.ok(env.toasts.some(t => t.includes('分类备份不收存盲区')), env.toasts.join(' | '));
});

test('minor: unscoped legacy keys are disclosed on full export', async () => {
  const env = browser({ ...DATA }, {
    accountId: 'MAO-AAAAAAAAAAAA',
    diagnostic: scanStub({
      counts: { unscoped: 3, 'other-account': 0, 'foreign-prefixed': 0 }
    })
  });
  await env.tools.doExport('');
  const file = await exportedFile(env);
  assert.equal(file.__backup.manifest.coverage.unscoped, 3);
  assert.ok(env.toasts.some(t => t.includes('无账号前缀')), env.toasts.join(' | '));
});

test('M1 rescue backup import is a no-op that never touches local data', async () => {
  const exporter = browser({}, {
    accountId: 'MAO-AAAAAAAAAAAA',
    diagnostic: scanStub({
      verdict: 'SINGLE_BLIND', blindSingle: 1, blindChatHistories: 1,
      blindValues: { chat_history_r1: '[{"mid":"old"}]' }
    })
  });
  await exporter.tools.doExport('');
  const file = await exportedFile(exporter);

  const importer = browser({ chat_history_keep: '[{"mid":"keep"}]' }, {
    accountId: 'MAO-AAAAAAAAAAAA'
  });
  importer.tools.handleImportFile({ _text: JSON.stringify(file) });
  for (let i = 0; i < 100 && !importer.toasts.length; i++) {
    await new Promise(r => setTimeout(r, 20));
  }
  assert.equal(importer.storage.getItem('chat_history_keep'), '[{"mid":"keep"}]');
  assert.ok(importer.toasts.some(t => t.includes('救援备份')), importer.toasts.join(' | '));
  assert.equal(importer.prompts.length, 0);
});

test('M1 scoped export with only blind data guides to full export, downloads nothing', async () => {
  const env = browser({}, {
    accountId: 'MAO-AAAAAAAAAAAA',
    diagnostic: scanStub({ verdict: 'SINGLE_BLIND', blindSingle: 2, blindIndexedDB: 1 })
  });
  await env.tools.doExport('chats');
  assert.equal(env.downloads.length, 0);
  assert.ok(env.toasts.some(t => t.includes('请改用全量导出')), env.toasts.join(' | '));
});
