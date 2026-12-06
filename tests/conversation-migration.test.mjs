import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const migrationSource = readFileSync(
  new URL('../shared/js/phone/storage/conversation-migration.js', import.meta.url),
  'utf8'
);

function dataEqual(actual, expected, message) {
  const normalize = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  assert.deepEqual(normalize(actual), normalize(expected), message);
}

function clone(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

const KEY_PATHS = {
  migration_state: 'sourceKey',
  conversations: 'conversationId'
};

class FakeTransaction {
  constructor(db, storeNames, mode) {
    this.db = db;
    this.storeNames = storeNames;
    this.mode = mode;
    this.pending = Object.create(null);
    this.finished = false;
    this.aborted = false;
    this.pendingRequests = 0;
    this.commitTimer = null;
    this.putOrder = [];
    this.requests = 0;
    db.transactions.push(this);
  }

  objectStore(name) {
    if (!this.storeNames.includes(name)) throw new Error('store not in transaction: ' + name);
    const tx = this;
    const keyPath = KEY_PATHS[name];
    if (!this.pending[name]) this.pending[name] = new Map();

    function pendingLookup(key) {
      const map = tx.pending[name];
      if (map.has(key)) return map.get(key);
      if (tx.db.data[name].has(key)) return { value: clone(tx.db.data[name].get(key)) };
      return { deleted: true };
    }

    function request(result) {
      tx.requests += 1;
      tx.pendingRequests += 1;
      if (tx.commitTimer) {
        clearTimeout(tx.commitTimer);
        tx.commitTimer = null;
      }
      const req = { result, error: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        if (tx.aborted) return;
        tx.pendingRequests -= 1;
        if (req.onsuccess) req.onsuccess();
        tx.scheduleCommit();
      });
      return req;
    }

    return {
      get(key) {
        const found = pendingLookup(key);
        return request(found.deleted ? undefined : found.value);
      },
      put(value) {
        if (tx.mode !== 'readwrite') throw new Error('put in readonly transaction');
        if (tx.db.onPut) tx.db.onPut(tx, name, value);
        const key = value[keyPath];
        tx.putOrder.push(name);
        tx.pending[name].set(key, { value: clone(value) });
        return request(key);
      },
      delete(key) {
        if (tx.mode !== 'readwrite') throw new Error('delete in readonly transaction');
        tx.pending[name].set(key, { deleted: true });
        return request(undefined);
      }
    };
  }

  scheduleCommit() {
    if (this.finished || this.aborted || this.pendingRequests > 0 || this.commitTimer) return;
    this.commitTimer = setTimeout(() => {
      this.commitTimer = null;
      if (this.finished || this.aborted || this.pendingRequests > 0) return;
      if (this.mode === 'readwrite' && this.db.beforeCommit) {
        try { this.db.beforeCommit(this); }
        catch (error) { this.abort(error); return; }
      }
      this.finished = true;
      if (this.mode === 'readwrite') {
        for (const name of Object.keys(this.pending)) {
          for (const [key, change] of this.pending[name]) {
            if (change.deleted) this.db.data[name].delete(key);
            else this.db.data[name].set(key, clone(change.value));
          }
        }
      }
      if (this.oncomplete) this.oncomplete();
    }, 0);
  }

  abort(error) {
    if (this.finished || this.aborted) return;
    this.aborted = true;
    this.finished = true;
    this.error = error || new Error('fake transaction aborted');
    if (this.commitTimer) clearTimeout(this.commitTimer);
    queueMicrotask(() => { if (this.onabort) this.onabort(); });
  }
}

function createDB(options = {}) {
  const stores = options.stores || ['migration_state', 'conversations'];
  const db = {
    data: {
      migration_state: new Map(),
      conversations: new Map()
    },
    transactions: [],
    onPut: options.onPut || null,
    beforeCommit: options.beforeCommit || null,
    objectStoreNames: {
      contains(name) { return stores.includes(name); }
    },
    transaction(storeNames, mode) {
      const names = Array.isArray(storeNames) ? storeNames : [storeNames];
      return new FakeTransaction(db, names, mode);
    },
    close() { db.closed = true; },
    rawState(sourceKey) {
      const value = db.data.migration_state.get(sourceKey);
      return value ? clone(value) : null;
    },
    rawConversation(id) {
      const value = db.data.conversations.get(id);
      return value ? clone(value) : null;
    },
    setConversation(record) {
      db.data.conversations.set(record.conversationId, clone(record));
    },
    setState(state) {
      db.data.migration_state.set(state.sourceKey, clone(state));
    }
  };
  return db;
}

function createFactory(db) {
  const factory = {
    opens: [],
    open(name, version) {
      const request = { result: db, error: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
      factory.opens.push({ name, version, request });
      queueMicrotask(() => {
        if (request.onupgradeneeded && !db.upgraded) {
          db.upgraded = true;
          request.onupgradeneeded();
        }
        if (request.onsuccess) request.onsuccess();
      });
      return request;
    }
  };
  return factory;
}

function createStorage(seed = {}) {
  const values = new Map(Object.entries(seed));
  const calls = { get: 0, set: 0, remove: 0 };
  return {
    calls,
    getItem(key) {
      calls.get += 1;
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      calls.set += 1;
      values.set(key, String(value));
    },
    removeItem(key) {
      calls.remove += 1;
      values.delete(key);
    },
    raw(key) { return values.get(key); },
    setRaw(key, value) { values.set(key, value); }
  };
}

function loadMigration() {
  const context = { console, Date, JSON, Object, Array, Error, TypeError, setTimeout, clearTimeout };
  runInNewContext(migrationSource, context, { filename: 'conversation-migration.js' });
  return context.ConversationMigration;
}

function lockAdapter(records) {
  return async function withLock(name, options, work) {
    records.push({ name, options });
    assert.equal(options.mode, 'exclusive');
    return work();
  };
}

let clock = 1700000000000;
function now() { clock += 1000; return clock; }

function optionsFor(db, storage, locks, extra = {}) {
  return { db, storage, withLock: lockAdapter(locks), now, ...extra };
}

function messages(count) {
  return Array.from({ length: count }, (_, i) => ({
    mid: `mid-${i}`,
    type: i % 3 === 0 ? 'image' : 'text',
    text: `message ${i}`,
    senderRole: i % 2 ? 'npc' : 'user',
    createdAt: 1700000000000 + i,
    unknownExtension: { index: i, keep: ['all', 'unknown', `field-${i}`] },
    metadata: { nested: { value: i, nullable: null, bool: !!(i % 2) } }
  }));
}

function sourceKey(id) { return 'chat_history_' + id; }

test('module load is side-effect free; missing Web Locks/withLock fails closed before open', async () => {
  const migration = loadMigration();
  assert.equal(migration.DB_NAME, 'maomao-core-data');
  dataEqual(migration.STORES, {
    migration_state: 'migration_state', conversations: 'conversations'
  });

  const db = createDB();
  const factory = createFactory(db);
  const storage = createStorage({ [sourceKey('r0')]: JSON.stringify(messages(1)) });
  const result = await migration.migrateConversation('r0', {
    indexedDB: factory,
    storage,
    now
    // no withLock and no navigator.locks
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'LOCK_UNAVAILABLE');
  assert.equal(factory.opens.length, 0, 'lock failure happens before opening/creating core DB');
  assert.equal(storage.calls.set + storage.calls.remove, 0);
  assert.equal(storage.raw(sourceKey('r0')), JSON.stringify(messages(1)));

  const opened = await migration.openCoreDatabase({ indexedDB: factory });
  assert.equal(opened, db);
  assert.equal(factory.opens[0].name, 'maomao-core-data');
  assert.equal(factory.opens[0].version, 1);
  assert.deepEqual([...db.objectStoreNames.contains('migration_state') && ['migration_state']], ['migration_state']);
});

test('full rich messages are copied in ordered atomic batches and repeat is idempotent', async () => {
  const migration = loadMigration();
  const db = createDB();
  const locks = [];
  const rich = messages(5);
  rich[1].customCard = { transfer: { amount: 88, unknown: { currency: 'CNY' } } };
  rich[3].extraArray = [null, true, '中文', { x: 1 }];
  const raw = JSON.stringify(rich);
  const storage = createStorage({ [sourceKey('role-a')]: raw });

  const result = await migration.migrateConversation('role-a',
    optionsFor(db, storage, locks, { batchSize: 2 }));

  assert.equal(result.ok, true, result.error && result.error.code);
  assert.equal(result.status, 'shadow-verified');
  assert.equal(result.complete, true);
  assert.equal(result.cutover, false);
  assert.equal(result.state.sourceKey, sourceKey('role-a'));
  assert.equal(result.state.target, 'maomao-core-data');
  assert.equal(result.state.targetVersion, 1);
  assert.equal(result.state.cursor, 5);
  assert.equal(result.state.copied, 5);
  assert.equal(result.state.verified, 5);
  assert.equal(result.state.total, 5);
  assert.equal(result.state.batches, 3);
  assert.ok(result.state.sourceHash);
  assert.ok(result.state.midOrderHash);
  assert.ok(result.state.recordsHash);
  assert.ok(result.state.verifiedAt);
  assert.equal(result.state.cutover, false);

  const record = db.rawConversation('role-a');
  assert.equal(record.conversationId, 'role-a');
  assert.equal(record.sourceKey, sourceKey('role-a'));
  assert.equal(record.status, 'shadow-verified');
  assert.equal(record.count, 5);
  dataEqual(record.messages, rich, 'all fields, including unknown extensions, survive exactly');
  assert.equal(storage.raw(sourceKey('role-a')), raw, 'legacy value is byte-for-byte untouched');
  assert.equal(storage.calls.set + storage.calls.remove, 0);
  assert.equal(locks.length, 1);
  assert.match(locks[0].name, /role-a/);

  const batchTransactions = db.transactions.filter(tx =>
    tx.storeNames.includes('conversations') && tx.storeNames.includes('migration_state') &&
    tx.putOrder.filter(name => name === 'migration_state').length === 1 &&
    tx.pending.migration_state && tx.pending.migration_state.get(sourceKey('role-a')) &&
    tx.pending.migration_state.get(sourceKey('role-a')).value &&
    tx.pending.migration_state.get(sourceKey('role-a')).value.status === 'copying');
  assert.equal(batchTransactions.length, 3, 'one readwrite transaction per nonempty batch');
  for (const tx of batchTransactions) {
    assert.equal(tx.mode, 'readwrite');
    dataEqual(tx.storeNames, ['conversations', 'migration_state']);
    const firstConversationPut = tx.putOrder.indexOf('conversations');
    const firstStatePut = tx.putOrder.indexOf('migration_state');
    assert.ok(firstConversationPut >= 0 && firstStatePut > firstConversationPut,
      'conversations write must precede migration_state write');
  }

  const beforeRepeat = db.rawState(sourceKey('role-a'));
  const repeated = await migration.migrateConversation({ contactId: 'role-a' },
    optionsFor(db, storage, locks, { batchSize: 2 }));
  assert.equal(repeated.ok, true, JSON.stringify(repeated.error || null) + ' ' + (repeated.state && repeated.state.status));
  assert.equal(repeated.idempotent, true);
  assert.equal(repeated.status, 'shadow-verified');
  assert.equal(repeated.state.batches, beforeRepeat.batches, 'verification repeat does not copy again');
  assert.equal(db.rawConversation('role-a').messages.length, 5);
  dataEqual(db.rawConversation('role-a').messages, rich);
  assert.equal(storage.raw(sourceKey('role-a')), raw);
});

test('maxBatches pause resumes in a fresh module instance without duplicates', async () => {
  const firstMigration = loadMigration();
  const db = createDB();
  const locks = [];
  const rich = messages(7);
  const raw = JSON.stringify(rich);
  const storage = createStorage({ [sourceKey('group-7')]: raw });

  const paused = await firstMigration.migrateConversation('group-7',
    optionsFor(db, storage, locks, { batchSize: 2, maxBatches: 2 }));
  assert.equal(paused.ok, false);
  assert.equal(paused.paused, true);
  assert.equal(paused.resumable, true);
  assert.equal(paused.status, 'copying');
  assert.equal(paused.cursor, 4);
  assert.equal(paused.state.cursor, 4);
  assert.equal(paused.state.copied, 4);
  assert.equal(paused.state.batches, 2);
  assert.equal(db.rawConversation('group-7').messages.length, 4);
  assert.equal(db.rawState(sourceKey('group-7')).status, 'copying');

  // Simulate refresh: another VM instance, same durable IDB/storage.
  const secondMigration = loadMigration();
  const resumed = await secondMigration.resume('group-7',
    optionsFor(db, storage, locks, { batchSize: 2 }));
  assert.equal(resumed.ok, true, resumed.error && resumed.error.code);
  assert.equal(resumed.status, 'shadow-verified');
  assert.equal(resumed.state.cursor, 7);
  assert.equal(resumed.state.batches, 4);
  assert.equal(resumed.state.verified, 7);
  assert.equal(db.rawConversation('group-7').messages.length, 7);
  dataEqual(db.rawConversation('group-7').messages, rich);
  assert.equal(storage.raw(sourceKey('group-7')), raw);
});

test('failed batch commit rolls back whole transaction and resumes from last committed cursor', async () => {
  const migration = loadMigration();
  const rich = messages(7);
  const raw = JSON.stringify(rich);
  const storage = createStorage({ [sourceKey('crash')]: raw });
  const db = createDB();
  const locks = [];
  let failOnce = true;
  db.beforeCommit = function (tx) {
    if (failOnce && tx.mode === 'readwrite') {
      const pendingState = tx.pending.migration_state && tx.pending.migration_state.get(sourceKey('crash'));
      if (pendingState && !pendingState.deleted && pendingState.value.cursor === 4) {
        failOnce = false;
        throw new Error('synthetic crash before second batch commit');
      }
    }
  };

  const failed = await migration.migrateConversation('crash',
    optionsFor(db, storage, locks, { batchSize: 2 }));
  assert.equal(failed.ok, false);
  assert.equal(failed.error.code, 'BATCH_TRANSACTION_ABORTED');
  assert.equal(failed.resumable, true);
  assert.equal(failed.state.status, 'failed');
  assert.equal(failed.state.cursor, 2, 'failed second batch does not advance cursor');
  assert.equal(failed.state.copied, 2);
  assert.equal(failed.state.error.code, 'BATCH_TRANSACTION_ABORTED');
  assert.equal(db.rawConversation('crash').messages.length, 2,
    'conversation put in aborted batch is rolled back with state cursor');
  assert.equal(db.rawState(sourceKey('crash')).status, 'failed');

  const resumed = await loadMigration().migrate('crash',
    optionsFor(db, storage, locks, { batchSize: 2 }));
  assert.equal(resumed.ok, true, resumed.error && resumed.error.code);
  assert.equal(resumed.state.batches, 4);
  assert.equal(resumed.state.cursor, 7);
  assert.equal(resumed.status, 'shadow-verified');
  dataEqual(db.rawConversation('crash').messages, rich);
  assert.equal(storage.raw(sourceKey('crash')), raw);
});

test('state put failure aborts the same batch and a later retry commits exactly once', async () => {
  const migration = loadMigration();
  const rich = messages(5);
  const raw = JSON.stringify(rich);
  const storage = createStorage({ [sourceKey('state-write-fail')]: raw });
  const db = createDB();
  const locks = [];
  let injected = false;
  db.onPut = function (tx, storeName, value) {
    if (!injected && storeName === 'migration_state' && value.status === 'copying' && value.cursor === 2) {
      injected = true;
      throw new Error('synthetic migration_state put failure');
    }
  };

  const failed = await migration.migrateConversation('state-write-fail',
    optionsFor(db, storage, locks, { batchSize: 2 }));
  assert.equal(failed.ok, false);
  assert.equal(failed.error.code, 'BATCH_FAILED');
  assert.equal(failed.state.status, 'failed');
  assert.equal(failed.state.cursor, 0);
  assert.equal(db.rawConversation('state-write-fail'), null,
    'conversations put before the failing state put must not commit alone');
  assert.equal(db.rawState(sourceKey('state-write-fail')).status, 'failed');

  const resumed = await migration.migrate('state-write-fail',
    optionsFor(db, storage, locks, { batchSize: 2 }));
  assert.equal(resumed.ok, true, resumed.error && resumed.error.code);
  assert.equal(resumed.status, 'shadow-verified');
  dataEqual(db.rawConversation('state-write-fail').messages, rich);
  assert.equal(storage.raw(sourceKey('state-write-fail')), raw);
});

test('corrupt source and missing mid are failed, not falsely successful; zero-copy fix can resume', async () => {
  const migration = loadMigration();
  const db = createDB();
  const locks = [];
  const storage = createStorage({
    [sourceKey('bad-json')]: '{not-json',
    [sourceKey('bad-shape')]: JSON.stringify({ messages: [] }),
    [sourceKey('bad-mid')]: JSON.stringify([{ text: 'no mid' }])
  });

  for (const [id, code] of [
    ['bad-json', 'CORRUPT_DATA'],
    ['bad-shape', 'CORRUPT_DATA'],
    ['bad-mid', 'MISSING_MID']
  ]) {
    const raw = storage.raw(sourceKey(id));
    const result = await migration.migrateConversation(id, optionsFor(db, storage, locks));
    assert.equal(result.ok, false);
    assert.equal(result.error.code, code);
    assert.equal(result.state.status, 'failed');
    assert.ok(result.state.error);
    assert.equal(db.rawConversation(id), null);
    assert.equal(storage.raw(sourceKey(id)), raw);
  }

  const fixed = messages(2);
  const fixedRaw = JSON.stringify(fixed);
  storage.setRaw(sourceKey('bad-json'), fixedRaw);
  const recovered = await migration.migrateConversation('bad-json', optionsFor(db, storage, locks));
  assert.equal(recovered.ok, true, recovered.error && recovered.error.code);
  assert.equal(recovered.status, 'shadow-verified');
  dataEqual(db.rawConversation('bad-json').messages, fixed);
  assert.equal(storage.raw(sourceKey('bad-json')), fixedRaw);
});

async function seedVerified(migration, id, count = 3) {
  const db = createDB();
  const rich = messages(count);
  const raw = JSON.stringify(rich);
  const storage = createStorage({ [sourceKey(id)]: raw });
  const locks = [];
  const result = await migration.migrateConversation(id, optionsFor(db, storage, locks, { batchSize: 2 }));
  assert.equal(result.ok, true);
  return { db, rich, raw, storage, locks };
}

test('count, mid/order and full-record hash verification failures mark failed and never claim success', async (t) => {
  const migration = loadMigration();

  await t.test('count mismatch', async () => {
    const { db, rich, storage, raw, locks } = await seedVerified(migration, 'verify-count', 3);
    const record = db.rawConversation('verify-count');
    record.messages.pop();
    record.count = 2;
    db.setConversation(record);

    const result = await migration.verifyConversation('verify-count', optionsFor(db, storage, locks));
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'COUNT_MISMATCH');
    assert.equal(result.state.status, 'failed');
    assert.equal(result.state.verified, 0);
    assert.equal(result.state.cutover, false);
    assert.equal(result.verification.code, 'COUNT_MISMATCH');
    assert.equal(storage.raw(sourceKey('verify-count')), raw);
    assert.equal(rich.length, 3);
  });

  await t.test('mid/order mismatch', async () => {
    const { db, storage, raw, locks } = await seedVerified(migration, 'verify-mid', 3);
    const record = db.rawConversation('verify-mid');
    record.messages[1].mid = 'replacement-mid';
    db.setConversation(record);

    const result = await migration.migrateConversation('verify-mid', optionsFor(db, storage, locks));
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'MID_ORDER_MISMATCH');
    assert.equal(result.state.status, 'failed');
    assert.equal(result.state.verification.index, 1);
    assert.equal(storage.raw(sourceKey('verify-mid')), raw);
  });

  await t.test('unknown nested field/hash mismatch', async () => {
    const { db, rich, storage, raw, locks } = await seedVerified(migration, 'verify-hash', 5);
    const record = db.rawConversation('verify-hash');
    record.messages[3].unknownExtension.keep.push('tampered');
    db.setConversation(record);

    const result = await migration.verify('verify-hash', optionsFor(db, storage, locks));
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'RECORD_HASH_MISMATCH');
    assert.equal(result.state.status, 'failed');
    assert.equal(result.state.verification.index, 3);
    assert.equal(result.state.cursor, 3);
    assert.ok(result.state.verification.expected);
    assert.notEqual(result.state.verification.actual, result.state.verification.expected);
    assert.equal(storage.raw(sourceKey('verify-hash')), raw);

    const repaired = await migration.migrateConversation('verify-hash',
      optionsFor(db, storage, locks, { batchSize: 2 }));
    assert.equal(repaired.ok, true, repaired.error && repaired.error.code);
    assert.equal(repaired.status, 'shadow-verified');
    assert.equal(repaired.state.cursor, 5);
    dataEqual(db.rawConversation('verify-hash').messages, rich);
    assert.equal(storage.raw(sourceKey('verify-hash')), raw);
  });
});

test('overlong or non-array target is recoverable without touching legacy source', async (t) => {
  const migration = loadMigration();

  await t.test('extra unverified tail at source length is truncated', async () => {
    const { db, rich, storage, raw, locks } = await seedVerified(migration, 'extra-tail', 3);
    const record = db.rawConversation('extra-tail');
    record.messages.push({ mid: 'injected-extra', text: 'should be removed' });
    db.setConversation(record);

    const failed = await migration.verify('extra-tail', optionsFor(db, storage, locks));
    assert.equal(failed.ok, false);
    assert.equal(failed.error.code, 'COUNT_MISMATCH');
    assert.equal(failed.state.cursor, 3);

    const repaired = await migration.migrateConversation('extra-tail', optionsFor(db, storage, locks));
    assert.equal(repaired.ok, true, repaired.error && repaired.error.code);
    assert.equal(repaired.status, 'shadow-verified');
    dataEqual(db.rawConversation('extra-tail').messages, rich);
    assert.equal(storage.raw(sourceKey('extra-tail')), raw);
  });

  await t.test('non-array messages rebuild from zero', async () => {
    const { db, rich, storage, raw, locks } = await seedVerified(migration, 'bad-array', 3);
    const record = db.rawConversation('bad-array');
    record.messages = null;
    db.setConversation(record);

    const failed = await migration.verify('bad-array', optionsFor(db, storage, locks));
    assert.equal(failed.ok, false);
    assert.equal(failed.error.code, 'TARGET_CORRUPT_DATA');
    assert.equal(failed.state.cursor, 0);

    const repaired = await migration.migrateConversation('bad-array',
      optionsFor(db, storage, locks, { batchSize: 2 }));
    assert.equal(repaired.ok, true, repaired.error && repaired.error.code);
    dataEqual(db.rawConversation('bad-array').messages, rich);
    assert.equal(storage.raw(sourceKey('bad-array')), raw);
  });
});

test('source changes after copied batches fail closed instead of mixing histories', async () => {
  const migration = loadMigration();
  const db = createDB();
  const rich = messages(5);
  const storage = createStorage({ [sourceKey('changed')]: JSON.stringify(rich) });
  const locks = [];

  const paused = await migration.migrateConversation('changed',
    optionsFor(db, storage, locks, { batchSize: 2, maxBatches: 1 }));
  assert.equal(paused.cursor, 2);

  const changed = rich.slice();
  changed.push({ mid: 'late-new-message', text: 'added by another writer' });
  const changedRaw = JSON.stringify(changed);
  storage.setRaw(sourceKey('changed'), changedRaw);

  const result = await migration.migrateConversation('changed', optionsFor(db, storage, locks));
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'SOURCE_CHANGED');
  assert.equal(result.requiresExplicitRollback, true);
  assert.equal(result.state.status, 'failed');
  assert.equal(db.rawConversation('changed').messages.length, 2);
  assert.equal(storage.raw(sourceKey('changed')), changedRaw);
});

test('legacy source changed during final copy is not certified as a consistent shadow', async () => {
  const migration = loadMigration();
  const rich = messages(5);
  const storage = createStorage({ [sourceKey('late-change')]: JSON.stringify(rich) });
  const db = createDB();
  const locks = [];
  let changed = false;
  db.beforeCommit = function (tx) {
    if (changed || tx.mode !== 'readwrite') return;
    const stateChange = tx.pending.migration_state && tx.pending.migration_state.get(sourceKey('late-change'));
    if (stateChange && !stateChange.deleted && stateChange.value.status === 'copying' &&
        stateChange.value.cursor === 5) {
      changed = true;
      const next = rich.concat({ mid: 'direct-writer-after-read', text: 'non-cooperating append' });
      storage.setRaw(sourceKey('late-change'), JSON.stringify(next));
    }
  };

  const result = await migration.migrateConversation('late-change',
    optionsFor(db, storage, locks, { batchSize: 2 }));
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'SOURCE_CHANGED');
  assert.equal(result.status, 'failed');
  assert.equal(result.requiresExplicitRollback, true);
  assert.equal(result.state.status, 'failed');
  assert.equal(db.rawState(sourceKey('late-change')).status, 'failed');
  assert.equal(db.rawConversation('late-change').messages.length, 5);
  assert.equal(JSON.parse(storage.raw(sourceKey('late-change'))).length, 6,
    'new legacy value is retained, never overwritten by migration');

  const blocked = await migration.migrateConversation('late-change', optionsFor(db, storage, locks));
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, 'SOURCE_CHANGED');
});

test('explicit rollback deletes only target shadow and optionally metadata; legacy key survives', async () => {
  const migration = loadMigration();
  const { db, rich, raw, storage, locks } = await seedVerified(migration, 'rollback-id', 4);

  const refused = await migration.rollbackConversation('rollback-id', optionsFor(db, storage, locks));
  assert.equal(refused.ok, false);
  assert.equal(refused.error.code, 'EXPLICIT_SHADOW_DELETION_REQUIRED');
  assert.ok(db.rawConversation('rollback-id'));
  assert.equal(db.rawState(sourceKey('rollback-id')).status, 'shadow-verified');

  const rolledBack = await migration.rollback('rollback-id',
    optionsFor(db, storage, locks, { deleteShadow: true, reason: 'test rollback' }));
  assert.equal(rolledBack.ok, true);
  assert.equal(rolledBack.deletedShadow, true);
  assert.equal(rolledBack.deletedMetadata, false);
  assert.equal(rolledBack.legacySourceModified, false);
  assert.equal(rolledBack.state.status, 'rolled-back');
  assert.equal(db.rawConversation('rollback-id'), null);
  assert.equal(db.rawState(sourceKey('rollback-id')).status, 'rolled-back');
  assert.equal(storage.raw(sourceKey('rollback-id')), raw);
  assert.equal(storage.calls.set + storage.calls.remove, 0);

  const blocked = await migration.migrateConversation('rollback-id', optionsFor(db, storage, locks));
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, 'ROLLBACK_REQUIRES_RESTART');

  const restarted = await migration.migrateConversation('rollback-id',
    optionsFor(db, storage, locks, { restart: true }));
  assert.equal(restarted.ok, true);
  assert.equal(restarted.status, 'shadow-verified');
  dataEqual(db.rawConversation('rollback-id').messages, rich);

  const metadataRefused = await migration.rollbackConversation('rollback-id',
    optionsFor(db, storage, locks, { deleteShadow: true, deleteMetadata: true }));
  assert.equal(metadataRefused.ok, false);
  assert.equal(metadataRefused.error.code, 'EXPLICIT_METADATA_DELETION_REQUIRED');

  const deletedAll = await migration.deleteShadowData('rollback-id',
    optionsFor(db, storage, locks, {
      deleteShadow: true, deleteMetadata: true, explicit: true
    }));
  assert.equal(deletedAll.ok, true);
  assert.equal(deletedAll.deletedMetadata, true);
  assert.equal(db.rawConversation('rollback-id'), null);
  assert.equal(db.rawState(sourceKey('rollback-id')), null);
  assert.equal(storage.raw(sourceKey('rollback-id')), raw);
});

test('empty history verifies with zero counts and no messages', async () => {
  const migration = loadMigration();
  const db = createDB();
  const raw = '[]';
  const storage = createStorage({ [sourceKey('empty')]: raw });
  const locks = [];
  const result = await migration.migrateConversation('empty', optionsFor(db, storage, locks));
  assert.equal(result.ok, true);
  assert.equal(result.status, 'shadow-verified');
  assert.equal(result.state.cursor, 0);
  assert.equal(result.state.copied, 0);
  assert.equal(result.state.verified, 0);
  assert.equal(result.state.total, 0);
  assert.deepEqual(db.rawConversation('empty').messages, []);
  assert.equal(storage.raw(sourceKey('empty')), raw);
});
