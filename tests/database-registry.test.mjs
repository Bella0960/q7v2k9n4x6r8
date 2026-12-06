import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(
  new URL('../shared/js/phone/storage/database-registry.js', import.meta.url),
  'utf8'
);

// The classic script runs in a separate VM realm; compare serialized data so
// Node's deepStrictEqual does not reject a different Object prototype.
function dataEqual(actual, expected, message) {
  const normalize = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  assert.deepEqual(normalize(actual), normalize(expected), message);
}

function loadRegistry() {
  const context = { console, Date, JSON, Object, Array, Set, Error, TypeError };
  runInNewContext(source, context, { filename: 'database-registry.js' });
  return context.DatabaseRegistry;
}

const expected = {
  'maomao-media-store': {
    version: 2,
    stores: { wallpapers: null, audio: 'id' },
    owner: /wallpaper-store|music/
  },
  'maomao-assets': {
    version: 2,
    stores: { assets: 'assetId', blobs: 'assetId', refs: 'assetId', image_records: 'id' },
    owner: /media-repository/
  },
  'maomao-font-presets': { version: 1, stores: { presets: 'id' } },
  'maomao-reading-library': { version: 1, stores: { books: 'id', comments: 'id' } },
  maomao_diary_photo_store_v1: { version: 1, stores: { photos: 'key' } },
  'maomao-moments-cover': { version: 1, stores: { covers: null } },
  'maomao-restore-point': { version: 1, stores: { restores: 'role' } },
  'maomao-fanwai-v1': { version: 1, stores: { episodes: 'id' } },
  'maomao-real-chat-keys-v1': { version: 1, stores: { keys: 'accountId' } }
};

test('registry contains all verified existing databases and exact store key paths', () => {
  const registry = loadRegistry();
  const list = registry.list();
  assert.equal(list.length, 10);

  for (const [name, contract] of Object.entries(expected)) {
    const entry = registry.get(name);
    assert.ok(entry, `missing ${name}`);
    assert.equal(entry.version, contract.version, name);
    assert.equal(entry.status, 'active', name);
    assert.equal(entry.db, name);
    assert.equal(entry.name, name);
    assert.equal(typeof entry.owner, 'string');
    assert.ok(entry.owner.length > 0);
    assert.ok(entry.backup && typeof entry.backup === 'object');
    assert.ok(entry.exportPolicy && typeof entry.exportPolicy === 'object');
    assert.ok(entry.accountScope, name);
    assert.ok(entry.migrationPolicy && typeof entry.migrationPolicy === 'object');
    dataEqual(entry.keyPaths, contract.stores, name);
    if (contract.owner) assert.match(entry.owner, contract.owner);
    assert.ok(Object.isFrozen(entry), 'registrations are immutable snapshots');
  }

  const core = registry.get('maomao-core-data');
  assert.ok(core);
  assert.equal(core.version, 1);
  assert.equal(core.status, 'inactive');
  assert.equal(core.activation, 'planned');
  dataEqual(core.keyPaths, {
    migration_state: 'sourceKey',
    conversations: 'conversationId'
  });
  assert.equal(core.migrationPolicy.autoCreate, false);
  assert.equal(core.migrationPolicy.deleteSource, false);
});

test('backup/export policy distinguishes covered, uncovered, internal and secret databases', () => {
  const registry = loadRegistry();

  for (const name of [
    'maomao-media-store', 'maomao-assets', 'maomao-font-presets',
    'maomao-reading-library', 'maomao_diary_photo_store_v1', 'maomao-moments-cover'
  ]) {
    assert.equal(registry.canExport(name).allowed, true, name);
    assert.equal(registry.get(name).backup.registered, true, name);
  }

  const fanwai = registry.get('maomao-fanwai-v1');
  assert.equal(fanwai.backup.status, 'not-registered');
  assert.equal(fanwai.backup.included, false);
  assert.equal(registry.canExport('maomao-fanwai-v1').code, 'EXPORT_NOT_REGISTERED');

  const restore = registry.canExport('maomao-restore-point');
  assert.equal(restore.allowed, false);
  assert.equal(restore.code, 'INTERNAL_DATABASE_NOT_EXPORTABLE');

  const keys = registry.get('maomao-real-chat-keys-v1');
  assert.equal(keys.exportPolicy.secrets, true);
  assert.equal(keys.exportPolicy.neverExport, true);
  assert.ok(keys.exportPolicy.secretFields.includes('privateKey'));
  const secret = registry.canExport('maomao-real-chat-keys-v1');
  assert.equal(secret.allowed, false);
  assert.equal(secret.code, 'SECRET_EXPORT_FORBIDDEN');
  assert.throws(() => registry.assertExportAllowed('maomao-real-chat-keys-v1'), e =>
    e.code === 'SECRET_EXPORT_FORBIDDEN');

  const core = registry.canExport('maomao-core-data');
  assert.equal(core.allowed, false);
  assert.equal(core.code, 'DATABASE_INACTIVE');
  assert.equal(registry.get('maomao-core-data').backup.included, false);

  const selected = registry.filterExportTargets([
    'maomao-assets', 'maomao-real-chat-keys-v1', 'maomao-core-data', 'maomao-fanwai-v1'
  ]);
  assert.equal(selected.ok, true);
  dataEqual(selected.allowed, ['maomao-assets']);
  dataEqual(selected.skipped.map(x => x.name), [
    'maomao-real-chat-keys-v1', 'maomao-core-data', 'maomao-fanwai-v1'
  ]);

  const unknown = registry.filterExportTargets(['maomao-assets', 'unregistered-db']);
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error.code, 'UNKNOWN_DATABASE');
  dataEqual(unknown.unknownDatabases, ['unregistered-db']);
});

test('register extension succeeds once and duplicate/conflicting registration fails closed', () => {
  const registry = loadRegistry();
  const definition = {
    name: 'maomao-extension-test',
    version: 3,
    owner: 'tests',
    accountScope: 'account-namespace',
    status: 'active',
    stores: [
      { store: 'items', keyPath: 'id' },
      { store: 'blobs', keyPath: 'itemId' }
    ],
    backup: { status: 'registered', registered: true, included: true },
    exportPolicy: { mode: 'user-content', allowed: true },
    migrationPolicy: { status: 'planned', deleteSource: false }
  };

  const [registered] = registry.register(definition);
  assert.equal(registered.name, definition.name);
  dataEqual(registered.keyPaths, { items: 'id', blobs: 'itemId' });
  assert.equal(registry.get(definition.name).version, 3);

  assert.throws(() => registry.register({ ...definition, version: 99 }), error =>
    error.code === 'DUPLICATE_DATABASE' && /refusing to overwrite/i.test(error.message));
  assert.equal(registry.get(definition.name).version, 3, 'failed duplicate does not mutate');

  assert.throws(() => registry.register({ ...registry.get('maomao-assets'), version: 99 }),
    error => error.code === 'DUPLICATE_DATABASE');
  assert.equal(registry.get('maomao-assets').version, 2);

  assert.throws(() => registry.register({
    name: 'maomao-bad-export',
    version: 1,
    accountScope: 'unknown',
    stores: ['items'],
    exportPolicy: { mode: 'user-content', allowed: true }
  }), error => error.code === 'UNKNOWN_ACCOUNT_SCOPE');

  assert.throws(() => registry.register([
    { name: 'maomao-batch-a', version: 1, stores: ['a'] },
    { name: 'maomao-assets', version: 2, stores: ['assets'] }
  ]), error => error.code === 'DUPLICATE_DATABASE');
  assert.equal(registry.get('maomao-batch-a'), null, 'batch conflict is atomic');
});

test('source inventory validates unknown DB/store, versions and key paths', () => {
  const registry = loadRegistry();
  const valid = registry.validateSourceInventory([
    {
      name: 'maomao-assets', version: 2,
      stores: [
        { name: 'assets', keyPath: 'assetId' },
        { name: 'blobs', keyPath: 'assetId' },
        { name: 'refs', keyPath: 'assetId' },
        { name: 'image_records', keyPath: 'id' }
      ]
    },
    { name: 'maomao-core-data', version: 1, stores: ['migration_state', 'conversations'] }
  ]);
  assert.equal(valid.ok, true, JSON.stringify(valid.errors));
  dataEqual(valid.unknownDatabases, []);
  assert.ok(valid.notObserved.includes('maomao-media-store'));

  const unknownDb = registry.validateSourceInventory([{ name: 'mystery-db', version: 1, stores: [] }]);
  assert.equal(unknownDb.ok, false);
  dataEqual(unknownDb.unknownDatabases, ['mystery-db']);
  assert.ok(unknownDb.errors.some(e => e.code === 'UNKNOWN_DATABASE'));

  const unknownStore = registry.validateSourceInventory({
    'maomao-reading-library': {
      version: 1,
      stores: { books: { keyPath: 'id' }, comments: { keyPath: 'id' }, extra: {} }
    }
  });
  assert.equal(unknownStore.ok, false);
  dataEqual(unknownStore.unknownStores, [{ db: 'maomao-reading-library', store: 'extra' }]);

  const missing = registry.validateSourceInventory([
    { name: 'maomao-font-presets', version: 1, stores: [] }
  ]);
  assert.equal(missing.ok, false);
  assert.ok(missing.missingStores.some(x => x.store === 'presets'));

  const version = registry.validateSourceInventory([{ name: 'maomao-assets', version: 1, stores: [] }]);
  assert.equal(version.ok, false);
  assert.ok(version.errors.some(e => e.code === 'DATABASE_VERSION_MISMATCH'));

  const keyPath = registry.validateSourceInventory([{
    name: 'maomao-real-chat-keys-v1', version: 1,
    stores: [{ name: 'keys', keyPath: 'deviceId' }]
  }]);
  assert.equal(keyPath.ok, false);
  assert.ok(keyPath.errors.some(e => e.code === 'KEY_PATH_MISMATCH'));

  const inferredStores = registry.validateSourceInventory([
    { name: 'maomao-moments-cover', version: 1, stores: ['covers'] }
  ]);
  assert.equal(inferredStores.ok, true, 'string store names do not invent keyPath evidence');

  assert.throws(() => registry.validateSourceInventory([{ name: 'unknown' }], { throwOnError: true }),
    e => e.code === 'SOURCE_INVENTORY_INVALID');
});

test('import helper rejects unknown databases/stores and secrets, allows explicit review only', () => {
  const registry = loadRegistry();

  const good = registry.validateImport({
    __backup: { schema: 2, manifest: { databases: { 'maomao-assets': {} } } },
    indexedDB: {
      'maomao-assets': {
        assets: [], blobs: [], refs: [], image_records: []
      }
    }
  });
  assert.equal(good.ok, true, JSON.stringify(good.errors));
  dataEqual(good.knownDatabases, ['maomao-assets']);

  const unknown = registry.validateImport({ indexedDB: { 'future-db': { items: [] } } });
  assert.equal(unknown.ok, false);
  dataEqual(unknown.unknownDatabases, ['future-db']);

  const unknownStore = registry.validateImport({
    indexedDB: { 'maomao-reading-library': { books: [], comments: [], private_things: [] } }
  });
  assert.equal(unknownStore.ok, false);
  assert.ok(unknownStore.errors.some(e => e.code === 'UNKNOWN_STORE' && e.store === 'private_things'));

  const secretInput = { indexedDB: { 'maomao-real-chat-keys-v1': { keys: [] } } };
  const rejected = registry.validateImport(secretInput);
  assert.equal(rejected.ok, false);
  assert.ok(rejected.errors.some(e => e.code === 'SENSITIVE_DATABASE_IMPORT_FORBIDDEN'));
  const allowed = registry.validateImport(secretInput, { allowSensitiveImport: true });
  assert.equal(allowed.ok, true);
  dataEqual(allowed.sensitiveDatabases, ['maomao-real-chat-keys-v1']);

  const core = registry.validateImport({
    indexedDB: { 'maomao-core-data': { migration_state: [], conversations: [] } }
  });
  assert.equal(core.ok, true);
  dataEqual(core.inactiveDatabases, ['maomao-core-data']);
  assert.ok(core.warnings.some(w => w.code === 'INACTIVE_DATABASE_IMPORT_REVIEW'));

  const manifestOnly = registry.validateImport({
    __backup: { manifest: { databases: ['maomao-assets', 'ghost-db'] } }
  });
  assert.equal(manifestOnly.ok, false);
  dataEqual(manifestOnly.unknownDatabases, ['ghost-db']);
});

test('classic VM load has no IDB side effects and exposes stable aliases', () => {
  const context = { console, Date, JSON, Object, Array, Error, TypeError, indexedDB: undefined };
  runInNewContext(source, context);
  assert.equal(context.MAOMAODatabaseRegistry, context.DatabaseRegistry);
  assert.equal(context.PhoneStorage.DatabaseRegistry, context.DatabaseRegistry);
  assert.equal(typeof context.DatabaseRegistry.register, 'function');
  assert.equal(context.DatabaseRegistry.CORE_DB, 'maomao-core-data');
});
