/* ============================================================
 * conversation-migration.js — explicit, resumable localStorage → IDB shadow
 *
 * Safety contract:
 * - no work happens on script load; migrate/verify/rollback are explicit;
 * - the legacy chat_history_<id> value is only read, never removed or written;
 * - each copied batch is exactly one readwrite transaction over
 *   conversations + migration_state, with conversations.put() issued before
 *   migration_state.put() in the same transaction;
 * - a cursor advances only after that transaction commits;
 * - count, mid order and deterministic full-record serialization are verified;
 * - success means only `shadow-verified`, never cutover;
 * - failures are persisted as `failed` when the core DB is available;
 * - Web Locks are used when available, otherwise withLock is mandatory.
 *
 * conversations record (one per source conversation):
 * {
 *   conversationId, sourceKey, schemaVersion, shadowVersion,
 *   messages: [complete legacy objects in source order],
 *   count, totalCount, sourceHash, status, updatedAt
 * }
 *
 * The aggregate record intentionally preserves the legacy message array and
 * every unknown field. The source array is already fully resident in
 * localStorage; batching bounds parsing/copy progress and cursor commits.
 * ============================================================ */

(function (global) {
    'use strict';

    var root = typeof globalThis !== 'undefined' ? globalThis : global;
    var DB_NAME = 'maomao-core-data';
    var DB_VERSION = 1;
    var STATE_STORE = 'migration_state';
    var CONVERSATION_STORE = 'conversations';
    var SOURCE_PREFIX = 'chat_history_';
    var TARGET_VERSION = 1;
    var SHADOW_VERSION = 1;
    var DEFAULT_BATCH_SIZE = 100;
    var LOCK_PREFIX = 'maomao:core-data:conversation-migration:';

    function isObject(value) {
        return !!value && typeof value === 'object' && !Array.isArray(value);
    }

    function migrationError(code, message, details) {
        var error = new Error(message || code);
        error.name = 'ConversationMigrationError';
        error.code = code || 'MIGRATION_ERROR';
        if (details !== undefined) error.details = details;
        return error;
    }

    function failure(code, message, extra) {
        var result = {
            ok: false,
            valid: false,
            status: extra && extra.status ? extra.status : 'failed',
            error: { code: code, message: message || code, retryable: false }
        };
        if (extra) {
            Object.keys(extra).forEach(function (key) {
                if (key !== 'status') result[key] = extra[key];
            });
        }
        return result;
    }

    function success(state, extra) {
        var result = {
            ok: true,
            valid: true,
            complete: true,
            cutover: false,
            status: state && state.status,
            state: state,
            value: state
        };
        if (extra) Object.keys(extra).forEach(function (key) { result[key] = extra[key]; });
        return result;
    }

    function now(options) {
        if (options && typeof options.now === 'function') return options.now();
        return Date.now();
    }

    function normalizeId(value, options) {
        if (isObject(value)) {
            // Support both migrate({conversationId, ...options}) and
            // migrate({conversationId}, options). Explicit identity fields in
            // the first object win, while the second argument supplies the
            // remaining adapters.
            options = Object.assign({}, options || {}, value);
            value = value.conversationId !== undefined ? value.conversationId :
                (value.contactId !== undefined ? value.contactId :
                    (value.id !== undefined ? value.id : value.sourceKey));
        }
        options = options || {};
        if (typeof value !== 'string' && typeof value !== 'number') {
            throw migrationError('VALIDATION_FAILED', 'conversationId is required');
        }
        var id = String(value);
        if (id.indexOf(SOURCE_PREFIX) === 0) id = id.slice(SOURCE_PREFIX.length);
        if (!id || id.length > 200 || /[\u0000-\u001f\u007f]/.test(id)) {
            throw migrationError('VALIDATION_FAILED', 'Invalid conversationId');
        }
        var sourceKey = options.sourceKey || SOURCE_PREFIX + id;
        if (typeof sourceKey !== 'string' || sourceKey !== SOURCE_PREFIX + id) {
            throw migrationError('SOURCE_KEY_MISMATCH', 'sourceKey must match chat_history_<conversationId>');
        }
        return { conversationId: id, sourceKey: sourceKey, options: options };
    }

    function lockName(info, options) {
        if (options.lockName) return options.lockName;
        var scope = options.accountId;
        var accountScope = global.__MAO_ACCOUNT_SCOPE__ || root.__MAO_ACCOUNT_SCOPE__;
        if (!scope && accountScope && accountScope.accountId) {
            scope = accountScope.accountId;
        }
        var prefix = scope ? LOCK_PREFIX + encodeURIComponent(String(scope)) + ':' : LOCK_PREFIX;
        return prefix + encodeURIComponent(info.sourceKey);
    }

    async function withMigrationLock(info, options, operation) {
        var name = lockName(info, options);
        if (typeof options.withLock === 'function') {
            // Support the three common explicit adapter signatures:
            //   withLock(work), withLock(name, work),
            //   withLock(name, { mode:'exclusive' }, work).
            if (options.withLock.length === 1) return options.withLock(operation);
            if (options.withLock.length === 2) return options.withLock(name, operation);
            return options.withLock(name, { mode: 'exclusive' }, operation);
        }
        if (options.withLock !== undefined && options.withLock !== null) {
            return failure('LOCK_UNAVAILABLE', 'withLock must be a function');
        }
        var navigator = global.navigator || root.navigator;
        var manager = options.lockManager || (navigator && navigator.locks);
        if (!manager || typeof manager.request !== 'function') {
            return failure('LOCK_UNAVAILABLE',
                'Web Locks are unavailable; an explicit withLock adapter is required',
                { status: 'not-started', resumable: false });
        }
        return manager.request(name, { mode: 'exclusive' }, operation);
    }

    /* ---------- deterministic serialization / non-crypto hashes ---------- */

    function stableSerialize(value, seen) {
        seen = seen || [];
        if (value === null) return 'null';
        var type = typeof value;
        if (type === 'string') return 's' + JSON.stringify(value);
        if (type === 'boolean') return value ? 'b1' : 'b0';
        if (type === 'number') {
            if (!Number.isFinite(value)) throw migrationError('UNSERIALIZABLE_RECORD', 'Non-finite number in message');
            return 'n' + (Object.is(value, -0) ? '-0' : JSON.stringify(value));
        }
        if (type === 'undefined') return 'u';
        if (type === 'bigint' || type === 'function' || type === 'symbol') {
            throw migrationError('UNSERIALIZABLE_RECORD', 'Unsupported value type in message: ' + type);
        }
        if (type !== 'object') throw migrationError('UNSERIALIZABLE_RECORD', 'Unsupported message value');
        var intrinsicTag = Object.prototype.toString.call(value);
        if (intrinsicTag !== '[object Object]' && intrinsicTag !== '[object Array]') {
            throw migrationError('UNSUPPORTED_RECORD_VALUE',
                'Only JSON-like message objects are supported, not ' + intrinsicTag);
        }
        if (seen.indexOf(value) >= 0) throw migrationError('CYCLIC_RECORD', 'Cyclic message value');
        seen.push(value);
        var out;
        if (Array.isArray(value)) {
            var arrayParts = [];
            // Visit holes explicitly so they cannot collapse into empty text
            // or become indistinguishable from actual entries.
            for (var a = 0; a < value.length; a += 1) {
                arrayParts.push(stableSerialize(value[a], seen));
            }
            out = 'a[' + arrayParts.join(',') + ']';
        } else {
            var keys = Object.keys(value).sort();
            var parts = [];
            keys.forEach(function (key) {
                var serialized = stableSerialize(value[key], seen);
                parts.push(JSON.stringify(key) + ':' + serialized);
            });
            out = 'o{' + parts.join(',') + '}';
        }
        seen.pop();
        return out;
    }

    // cyrb53: small deterministic 53-bit string hash. It is an integrity
    // fingerprint for accidental corruption, not a cryptographic signature.
    function hashString(input, seed) {
        var str = String(input);
        var h1 = 0xdeadbeef ^ (seed || 0);
        var h2 = 0x41c6ce57 ^ (seed || 0);
        for (var i = 0; i < str.length; i += 1) {
            var ch = str.charCodeAt(i);
            h1 = Math.imul(h1 ^ ch, 2654435761);
            h2 = Math.imul(h2 ^ ch, 1597334677);
        }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
        return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(13, '0');
    }

    function hashRecord(record) {
        return hashString(stableSerialize(record));
    }

    function sourceFingerprint(raw, messages) {
        var mids = messages.map(function (message) { return message.mid; });
        return {
            sourceHash: hashString(raw, 1),
            sourceLength: raw.length,
            count: messages.length,
            midOrderHash: hashString(stableSerialize(mids), 2),
            recordsHash: hashString(messages.map(hashRecord).join('|'), 3)
        };
    }

    function validateMessages(messages) {
        for (var i = 0; i < messages.length; i += 1) {
            var message = messages[i];
            if (!isObject(message)) {
                return { ok: false, code: 'CORRUPT_DATA', index: i,
                    message: 'Legacy history contains a non-object message at index ' + i };
            }
            if (message.mid === undefined || message.mid === null || message.mid === '') {
                return { ok: false, code: 'MISSING_MID', index: i,
                    message: 'Legacy message has no stable mid at index ' + i };
            }
            try { stableSerialize(message); }
            catch (error) {
                return { ok: false, code: error.code || 'CORRUPT_DATA', index: i,
                    message: 'Legacy message cannot be serialized at index ' + i };
            }
        }
        return { ok: true };
    }

    /* ---------- IndexedDB helpers ---------- */

    function idbFactory(options) {
        return options.indexedDB || global.indexedDB || root.indexedDB;
    }

    function validateDatabase(db) {
        if (!db || typeof db.transaction !== 'function') {
            throw migrationError('DB_UNAVAILABLE', 'No IndexedDB database handle');
        }
        var names = db.objectStoreNames;
        function contains(name) {
            if (!names) return false;
            if (typeof names.contains === 'function') return names.contains(name);
            return Array.prototype.indexOf.call(names, name) >= 0;
        }
        if (!contains(STATE_STORE) || !contains(CONVERSATION_STORE)) {
            throw migrationError('SCHEMA_MISMATCH',
                'core-data must contain migration_state and conversations');
        }
        return db;
    }

    function openCoreDatabase(options) {
        options = options || {};
        if (options.db) {
            try { return Promise.resolve(validateDatabase(options.db)); }
            catch (error) { return Promise.reject(error); }
        }
        var factory = idbFactory(options);
        if (!factory || typeof factory.open !== 'function') {
            return Promise.reject(migrationError('DB_UNAVAILABLE', 'IndexedDB is unavailable'));
        }
        return new Promise(function (resolve, reject) {
            var request;
            try { request = factory.open(DB_NAME, DB_VERSION); }
            catch (error) { reject(error); return; }
            request.onupgradeneeded = function () {
                var db = request.result;
                if (!db.objectStoreNames.contains(STATE_STORE)) {
                    db.createObjectStore(STATE_STORE, { keyPath: 'sourceKey' });
                }
                if (!db.objectStoreNames.contains(CONVERSATION_STORE)) {
                    db.createObjectStore(CONVERSATION_STORE, { keyPath: 'conversationId' });
                }
            };
            request.onsuccess = function () {
                var db = request.result;
                try { resolve(validateDatabase(db)); }
                catch (error) {
                    try { db.close(); } catch (closeError) {}
                    reject(error);
                }
            };
            request.onerror = function () {
                reject(request.error || migrationError('DB_OPEN_FAILED', 'Cannot open core-data'));
            };
            request.onblocked = function () {
                reject(migrationError('DB_BLOCKED', 'core-data open was blocked'));
            };
        });
    }

    function requestResult(request) {
        return new Promise(function (resolve, reject) {
            request.onsuccess = function () { resolve(request.result); };
            request.onerror = function () {
                reject(request.error || migrationError('DB_REQUEST_FAILED', 'IndexedDB request failed'));
            };
        });
    }

    function transactionDone(tx) {
        var promise = new Promise(function (resolve, reject) {
            tx.oncomplete = function () { resolve(); };
            tx.onabort = function () {
                reject(tx.error || migrationError('TRANSACTION_ABORTED', 'IndexedDB transaction aborted'));
            };
            tx.onerror = function () {
                // The transaction normally aborts after request error; onabort
                // remains the single rejection path. If it does not, abort now.
                if (typeof tx.abort === 'function') {
                    try { tx.abort(); } catch (error) {}
                }
            };
        });
        // Callers may discover a synchronous queueing error before awaiting the
        // transaction promise. Prevent an unhandled rejection in that window.
        promise.catch(function () {});
        return promise;
    }

    function abortTransaction(tx) {
        if (!tx || typeof tx.abort !== 'function') return;
        try { tx.abort(); } catch (error) {}
    }

    async function readState(db, sourceKey) {
        var tx = db.transaction(STATE_STORE, 'readonly');
        var state = await requestResult(tx.objectStore(STATE_STORE).get(sourceKey));
        await transactionDone(tx);
        return state || null;
    }

    async function readConversation(db, conversationId) {
        var tx = db.transaction(CONVERSATION_STORE, 'readonly');
        var record = await requestResult(tx.objectStore(CONVERSATION_STORE).get(conversationId));
        await transactionDone(tx);
        return record || null;
    }

    async function putState(db, state) {
        var tx = db.transaction(STATE_STORE, 'readwrite');
        tx.objectStore(STATE_STORE).put(state);
        await transactionDone(tx);
        return state;
    }

    function baseState(info, fingerprint, options) {
        var timestamp = now(options);
        return {
            sourceKey: info.sourceKey,
            conversationId: info.conversationId,
            target: DB_NAME,
            targetDatabase: DB_NAME,
            targetVersion: TARGET_VERSION,
            status: 'copying',
            cursor: 0,
            batches: 0,
            copied: 0,
            verified: 0,
            total: fingerprint.count,
            sourceHash: fingerprint.sourceHash,
            sourceLength: fingerprint.sourceLength,
            midOrderHash: fingerprint.midOrderHash,
            recordsHash: fingerprint.recordsHash,
            createdAt: timestamp,
            updatedAt: timestamp,
            verifiedAt: null,
            error: null,
            cutover: false,
            sourceDeleted: false,
            rollback: null
        };
    }

    function recoverableState(state) {
        if (!state) return false;
        return ['copying', 'failed', 'verifying', 'paused'].indexOf(state.status) >= 0;
    }

    function sameSource(state, fingerprint) {
        return state && state.sourceHash === fingerprint.sourceHash &&
            state.total === fingerprint.count;
    }

    async function markFailed(db, previous, info, fingerprint, error, options) {
        if (!db) return null;
        var current = previous;
        try { current = await readState(db, info.sourceKey); }
        catch (readError) { current = previous; }
        if (current && ['rolling-back', 'rolled-back', 'rollback-requested', 'cut-over']
            .indexOf(current.status) >= 0) return current;
        var timestamp = now(options);
        var state = Object.assign({}, current || baseState(info, fingerprint || {
            count: current && current.total || 0,
            sourceHash: current && current.sourceHash || null,
            sourceLength: current && current.sourceLength || 0,
            midOrderHash: current && current.midOrderHash || null,
            recordsHash: current && current.recordsHash || null
        }, options));
        state.status = 'failed';
        state.updatedAt = timestamp;
        state.cutover = false;
        state.error = {
            code: error.code || 'MIGRATION_FAILED',
            message: String(error.message || 'Migration failed').slice(0, 300),
            at: timestamp,
            retryable: error.retryable !== false
        };
        if (error.index !== undefined) state.error.index = error.index;
        if (fingerprint) {
            state.observedSourceHash = fingerprint.sourceHash;
            state.observedTotal = fingerprint.count;
        }
        try { return await putState(db, state); }
        catch (writeError) {
            return {
                _statusWriteFailed: true,
                attempted: state,
                error: writeError
            };
        }
    }

    /* ---------- source access ---------- */

    async function readSource(info, options) {
        var storage = options.storage || global.localStorage || root.localStorage;
        if (!storage || typeof storage.getItem !== 'function') {
            throw migrationError('STORAGE_UNAVAILABLE', 'localStorage adapter is unavailable');
        }
        var raw;
        try { raw = await storage.getItem(info.sourceKey); }
        catch (error) {
            throw migrationError('STORAGE_UNAVAILABLE', 'Cannot read legacy source key');
        }
        if (raw === null || raw === undefined) {
            throw migrationError('NOT_FOUND', 'Legacy source key does not exist');
        }
        if (typeof raw !== 'string') {
            throw migrationError('CORRUPT_DATA', 'Legacy source value is not a string');
        }
        var messages;
        try { messages = JSON.parse(raw); }
        catch (error) { throw migrationError('CORRUPT_DATA', 'Legacy source JSON is invalid'); }
        if (!Array.isArray(messages)) {
            throw migrationError('CORRUPT_DATA', 'Legacy source must contain a message array');
        }
        var valid = validateMessages(messages);
        if (!valid.ok) throw migrationError(valid.code, valid.message, { index: valid.index });
        return { raw: raw, messages: messages, fingerprint: sourceFingerprint(raw, messages) };
    }

    async function confirmSourceUnchanged(info, original, options) {
        var latest = await readSource(info, options);
        if (latest.raw !== original.raw ||
            latest.fingerprint.sourceHash !== original.fingerprint.sourceHash) {
            throw migrationError('SOURCE_CHANGED',
                'Legacy source changed before verification; refusing to certify mixed snapshots');
        }
        return latest;
    }

    /* ---------- batch transaction ---------- */

    async function commitBatch(db, info, state, messages, start, end, fingerprint, options) {
        var tx = null;
        var done = null;
        try {
            tx = db.transaction([CONVERSATION_STORE, STATE_STORE], 'readwrite');
            done = transactionDone(tx);
            var conversations = tx.objectStore(CONVERSATION_STORE);
            var stateStore = tx.objectStore(STATE_STORE);

            // Re-read inside the write transaction. The cursor compare is a
            // fail-closed guard against a second non-cooperating writer.
            var currentState = await requestResult(stateStore.get(info.sourceKey));
            if (!currentState || currentState.status === 'rolled-back' ||
                currentState.cursor !== start || currentState.sourceHash !== fingerprint.sourceHash) {
                throw migrationError('CURSOR_CONFLICT', 'Migration cursor changed before batch commit',
                    { expected: start, actual: currentState && currentState.cursor });
            }
            var record = await requestResult(conversations.get(info.conversationId));
            if (record) {
                if (record.shadowVersion !== SHADOW_VERSION || record.sourceKey !== info.sourceKey) {
                    throw migrationError('TARGET_RECORD_CONFLICT',
                        'Shadow conversation identity is invalid; explicit rollback required');
                }
                var rewindAfterVerification = currentState.status === 'failed' &&
                    currentState.verification &&
                    currentState.verification.recoveryCursor === start &&
                    (!currentState.error || currentState.error.recoveryCursor === start);
                if (!Array.isArray(record.messages)) {
                    if (start !== 0 || (!rewindAfterVerification && currentState.status !== 'copying')) {
                        throw migrationError('TARGET_CURSOR_MISMATCH',
                            'Shadow messages are corrupted and cannot be rebuilt at this cursor');
                    }
                    record.messages = [];
                }
                if (record.messages.length !== start && !rewindAfterVerification) {
                    throw migrationError('TARGET_CURSOR_MISMATCH',
                        'Shadow conversation does not match the resumable cursor',
                        { expected: start, actual: record.messages.length });
                }
                if (record.messages.length > start) record.messages = record.messages.slice(0, start);
                if (record.sourceHash && record.sourceHash !== fingerprint.sourceHash) {
                    throw migrationError('TARGET_SOURCE_MISMATCH', 'Shadow record belongs to another source version');
                }
            } else if (start !== 0) {
                throw migrationError('TARGET_MISSING', 'Shadow conversation is missing at a nonzero cursor');
            } else {
                record = {
                    conversationId: info.conversationId,
                    sourceKey: info.sourceKey,
                    schemaVersion: TARGET_VERSION,
                    shadowVersion: SHADOW_VERSION,
                    createdAt: now(options)
                };
            }

            var timestamp = now(options);
            var allMessages = record.messages ? record.messages.concat(messages.slice(start, end)) :
                messages.slice(start, end);
            var nextRecord = Object.assign({}, record, {
                conversationId: info.conversationId,
                sourceKey: info.sourceKey,
                schemaVersion: TARGET_VERSION,
                shadowVersion: SHADOW_VERSION,
                messages: allMessages,
                count: allMessages.length,
                totalCount: fingerprint.count,
                sourceHash: fingerprint.sourceHash,
                midOrderHash: fingerprint.midOrderHash,
                status: 'copying',
                updatedAt: timestamp
            });

            var nextState = Object.assign({}, currentState, {
                status: 'copying',
                cursor: end,
                copied: end,
                batches: (currentState.batches || 0) + 1,
                verified: 0,
                total: fingerprint.count,
                updatedAt: timestamp,
                error: null
            });

            // Required order within one atomic transaction: conversations first,
            // migration_state second. Both requests are queued before commit.
            conversations.put(nextRecord);
            stateStore.put(nextState);

            try { await done; }
            catch (error) {
                throw migrationError('BATCH_TRANSACTION_ABORTED',
                    error && error.message ? error.message : 'Batch transaction aborted');
            }
            return { state: nextState, record: nextRecord };
        } catch (error) {
            abortTransaction(tx);
            throw error;
        }
    }

    async function writeEmptyConversationAndVerify(db, info, state, source, verification, options) {
        var tx = db.transaction([CONVERSATION_STORE, STATE_STORE], 'readwrite');
        var done = transactionDone(tx);
        var timestamp = now(options);
        tx.objectStore(CONVERSATION_STORE).put({
            conversationId: info.conversationId,
            sourceKey: info.sourceKey,
            schemaVersion: TARGET_VERSION,
            shadowVersion: SHADOW_VERSION,
            createdAt: state.createdAt || timestamp,
            updatedAt: timestamp,
            messages: [],
            count: 0,
            totalCount: 0,
            sourceHash: source.fingerprint.sourceHash,
            midOrderHash: source.fingerprint.midOrderHash,
            status: 'shadow-verified'
        });
        var verifiedState = Object.assign({}, state, {
            status: 'shadow-verified',
            cursor: 0,
            copied: 0,
            verified: 0,
            verifiedAt: timestamp,
            updatedAt: timestamp,
            error: null,
            verification: verification
        });
        tx.objectStore(STATE_STORE).put(verifiedState);
        await done;
        return verifiedState;
    }

    /* ---------- verification ---------- */

    function compareMessages(sourceMessages, targetMessages) {
        if (!Array.isArray(targetMessages)) {
            return { ok: false, code: 'TARGET_CORRUPT_DATA', index: null, recoveryCursor: 0,
                message: 'Shadow conversation messages are missing or not an array' };
        }
        if (sourceMessages.length !== targetMessages.length) {
            var prefixLength = Math.min(sourceMessages.length, targetMessages.length);
            var firstPrefixDivergence = prefixLength;
            for (var p = 0; p < prefixLength; p += 1) {
                var sourcePrefix = sourceMessages[p];
                var targetPrefix = targetMessages[p];
                if (!isObject(targetPrefix) || sourcePrefix.mid !== targetPrefix.mid ||
                    stableSerialize(sourcePrefix) !== stableSerialize(targetPrefix)) {
                    firstPrefixDivergence = p;
                    break;
                }
            }
            return { ok: false, code: 'COUNT_MISMATCH', index: firstPrefixDivergence,
                expected: sourceMessages.length, actual: targetMessages.length,
                recoveryCursor: firstPrefixDivergence,
                message: 'Shadow message count does not match source' };
        }
        for (var i = 0; i < sourceMessages.length; i += 1) {
            var sourceMessage = sourceMessages[i];
            var targetMessage = targetMessages[i];
            if (!isObject(targetMessage)) {
                return { ok: false, code: 'TARGET_CORRUPT_DATA', index: i, recoveryCursor: i,
                    message: 'Shadow message is not an object at index ' + i };
            }
            if (sourceMessage.mid !== targetMessage.mid) {
                return { ok: false, code: 'MID_ORDER_MISMATCH', index: i, recoveryCursor: i,
                    expectedMid: sourceMessage.mid, actualMid: targetMessage.mid,
                    message: 'Shadow mid/order mismatch at index ' + i };
            }
            var expectedHash;
            var actualHash;
            try {
                expectedHash = hashRecord(sourceMessage);
                actualHash = hashRecord(targetMessage);
            } catch (error) {
                return { ok: false, code: 'RECORD_HASH_ERROR', index: i, recoveryCursor: i,
                    message: 'Shadow message cannot be serialized at index ' + i };
            }
            if (expectedHash !== actualHash || stableSerialize(sourceMessage) !== stableSerialize(targetMessage)) {
                return { ok: false, code: 'RECORD_HASH_MISMATCH', index: i, recoveryCursor: i,
                    expected: expectedHash, actual: actualHash,
                    message: 'Full message record differs at index ' + i };
            }
        }
        var recordHashes = sourceMessages.map(hashRecord);
        return {
            ok: true,
            count: sourceMessages.length,
            verified: sourceMessages.length,
            midOrderHash: hashString(stableSerialize(sourceMessages.map(function (message) {
                return message.mid;
            })), 2),
            recordsHash: hashString(recordHashes.join('|'), 3)
        };
    }

    async function verifyAndCommit(db, info, state, source, options) {
        var record = await readConversation(db, info.conversationId);
        var timestamp = now(options);
        if (!record || record.sourceKey !== info.sourceKey || record.shadowVersion !== SHADOW_VERSION) {
            var identityCode = record ? 'TARGET_RECORD_CONFLICT' : 'TARGET_MISSING';
            var identityMessage = record ? 'Shadow record identity mismatch' : 'Shadow conversation is missing';
            var identityFailure = {
                ok: false, code: identityCode, message: identityMessage,
                index: null, recoveryCursor: 0, verifiedAt: timestamp
            };
            var identityState = Object.assign({}, state, {
                status: 'failed', updatedAt: timestamp, verified: 0, cutover: false,
                cursor: 0, copied: 0, verification: identityFailure,
                error: { code: identityCode, message: identityMessage, at: timestamp, retryable: true }
            });
            await putState(db, identityState);
            return { ok: false, code: identityCode, message: identityMessage,
                state: identityState, verification: identityFailure };
        }
        var comparison = compareMessages(source.messages, record.messages);
        if (!comparison.ok) {
            var verificationFailure = Object.assign({}, comparison, { verifiedAt: timestamp });
            var recoveryCursor = comparison.recoveryCursor == null ? 0 : comparison.recoveryCursor;
            var failedState = Object.assign({}, state, {
                status: 'failed',
                updatedAt: timestamp,
                cursor: recoveryCursor,
                copied: recoveryCursor,
                verified: 0,
                cutover: false,
                verification: verificationFailure,
                error: {
                    code: comparison.code,
                    message: comparison.message,
                    index: comparison.index,
                    at: timestamp,
                    retryable: true,
                    recoveryCursor: recoveryCursor
                }
            });
            await putState(db, failedState);
            return { ok: false, code: comparison.code, message: comparison.message,
                state: failedState, verification: verificationFailure };
        }

        var verification = {
            ok: true,
            count: comparison.count,
            verified: comparison.verified,
            midOrderHash: comparison.midOrderHash,
            recordsHash: comparison.recordsHash,
            verifiedAt: timestamp,
            algorithm: 'stable-json-cyrb53-v1'
        };
        var verifiedState = Object.assign({}, state, {
            status: 'shadow-verified',
            cursor: source.messages.length,
            copied: source.messages.length,
            verified: comparison.verified,
            total: source.messages.length,
            verifiedAt: timestamp,
            updatedAt: timestamp,
            error: null,
            cutover: false,
            sourceDeleted: false,
            verification: verification
        });
        var verifiedRecord = Object.assign({}, record, {
            status: 'shadow-verified',
            count: comparison.count,
            totalCount: source.messages.length,
            updatedAt: timestamp,
            verifiedAt: timestamp,
            verification: verification
        });
        // Commit the target marker and migration ledger together. A crash
        // between them cannot leave a "verified" ledger with a copying record.
        var tx = db.transaction([CONVERSATION_STORE, STATE_STORE], 'readwrite');
        var done = transactionDone(tx);
        tx.objectStore(CONVERSATION_STORE).put(verifiedRecord);
        tx.objectStore(STATE_STORE).put(verifiedState);
        await done;
        return { ok: true, state: verifiedState, verification: verification, record: verifiedRecord };
    }

    function shouldPauseAfter(options, completedBatches, cursor, total) {
        if (!Number.isSafeInteger(options.maxBatches)) return false;
        return completedBatches >= options.maxBatches && cursor < total;
    }

    /* ---------- public migration operation ---------- */

    async function runMigration(value, maybeOptions, verifyOnly) {
        var info;
        var options;
        try { info = normalizeId(value, maybeOptions); options = info.options; }
        catch (error) { return failure(error.code || 'VALIDATION_FAILED', error.message); }
        options = options || {};

        var lockResult = await withMigrationLock(info, options, async function () {
            var db = null;
            var owned = false;
            var source = null;
            var state = null;
            try {
                try {
                    db = await openCoreDatabase(options);
                    owned = !options.db;
                } catch (error) {
                    return failure(error.code || 'DB_OPEN_FAILED', error.message,
                        { resumable: true, status: 'not-started' });
                }

                try { source = await readSource(info, options); }
                catch (error) {
                    var failedForSource = await markFailed(db, null, info, null, error, options);
                    if (failedForSource && failedForSource._statusWriteFailed) {
                        return failure(error.code, error.message, {
                            stateStatusWriteFailed: true,
                            statusUpdateError: failedForSource.error && failedForSource.error.message
                        });
                    }
                    return failure(error.code, error.message, { state: failedForSource });
                }

                try { state = await readState(db, info.sourceKey); }
                catch (error) {
                    return failure('STATE_READ_FAILED', 'Cannot read migration state', { resumable: true });
                }

                if (state && state.status === 'rolled-back') {
                    if (options.restart !== true && !verifyOnly) {
                        return failure('ROLLBACK_REQUIRES_RESTART',
                            'Migration was rolled back; pass restart:true to create a new shadow copy',
                            { state: state, status: state.status, resumable: true });
                    }
                    if (verifyOnly) {
                        return failure('NOT_SHADOW_VERIFIED', 'Migration state is rolled back', { state: state });
                    }
                    state = null;
                }
                if (state && state.status === 'rollback-requested') {
                    return failure('ROLLBACK_REQUESTED',
                        'Rollback has been requested; finish explicit rollback before migration or verification',
                        { state: state, status: state.status, resumable: true });
                }
                if (state && state.status === 'cut-over') {
                    return failure('ALREADY_CUT_OVER',
                        'This source is already marked authoritative; shadow migration will not overwrite it',
                        { state: state, status: state.status, resumable: false });
                }

                if (state && !sameSource(state, source.fingerprint)) {
                    var safeZeroRestart = state.cursor === 0 && (state.batches || 0) === 0;
                    if (safeZeroRestart) {
                        var zeroRecord = await readConversation(db, info.conversationId);
                        safeZeroRestart = !zeroRecord ||
                            (Array.isArray(zeroRecord.messages) && zeroRecord.messages.length === 0);
                    }
                    if (!safeZeroRestart) {
                        var sourceError = migrationError('SOURCE_CHANGED',
                            'Legacy source changed after shadow batches; explicitly roll back before restarting');
                        var changedState = await markFailed(db, state, info, source.fingerprint, sourceError, options);
                        return failure('SOURCE_CHANGED', sourceError.message, {
                            state: changedState && !changedState._statusWriteFailed ? changedState : state,
                            status: 'failed', resumable: false, requiresExplicitRollback: true
                        });
                    }
                    // No messages were copied. Replacing the zero-cursor
                    // fingerprint cannot mix two versions of a conversation.
                    var previousCreatedAt = state.createdAt;
                    state = baseState(info, source.fingerprint, options);
                    state.createdAt = previousCreatedAt || state.createdAt;
                    state = await putState(db, state);
                }

                if (!state) {
                    state = baseState(info, source.fingerprint, options);
                    try { state = await putState(db, state); }
                    catch (error) {
                        return failure('STATE_WRITE_FAILED', 'Cannot initialize migration state',
                            { resumable: true });
                    }
                }

                if (state.status === 'shadow-verified') {
                    // Re-verify on every explicit repeat. No recopy and no
                    // cutover; a damaged target is reported as failed.
                    source = await confirmSourceUnchanged(info, source, options);
                    var repeated = await verifyAndCommit(db, info, state, source, options);
                    if (!repeated.ok) {
                        return failure(repeated.code || 'VERIFICATION_FAILED',
                            repeated.verification && repeated.verification.message || 'Verification failed',
                            { state: repeated.state || state, verification: repeated.verification });
                    }
                    return success(repeated.state, { verification: repeated.verification, idempotent: true });
                }

                if (verifyOnly) {
                    source = await confirmSourceUnchanged(info, source, options);
                    if (state.cursor !== source.messages.length) {
                        return failure('MIGRATION_INCOMPLETE',
                            'All batches must be copied before verification',
                            { state: state, cursor: state.cursor, total: source.messages.length,
                                resumable: true, status: state.status });
                    }
                    var verifiedOnly = await verifyAndCommit(db, info, state, source, options);
                    if (!verifiedOnly.ok) {
                        return failure(verifiedOnly.code || 'VERIFICATION_FAILED',
                            verifiedOnly.verification && verifiedOnly.verification.message || 'Verification failed',
                            { state: verifiedOnly.state || state, verification: verifiedOnly.verification });
                    }
                    return success(verifiedOnly.state, { verification: verifiedOnly.verification });
                }

                var batchSize = options.batchSize === undefined ? DEFAULT_BATCH_SIZE : options.batchSize;
                if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 10000) {
                    return failure('VALIDATION_FAILED', 'batchSize must be an integer from 1 to 10000',
                        { state: state });
                }

                var cursor = state.cursor || 0;
                // Recover a partially deleted target by lowering the ledger to
                // its actual prefix. Only truncation is inferred; a longer or
                // incompatible target still fails closed in commitBatch.
                var existingTarget = await readConversation(db, info.conversationId);
                var targetLength = existingTarget && Array.isArray(existingTarget.messages) ?
                    existingTarget.messages.length : null;
                var verificationRecovery = state.status === 'failed' && state.verification &&
                    Number.isSafeInteger(state.verification.recoveryCursor);
                var targetNeedsCursorRepair = !existingTarget || targetLength === null || targetLength < cursor;
                var canUseVerificationRecovery = verificationRecovery &&
                    targetLength !== null && targetLength >= state.cursor;
                if (canUseVerificationRecovery) {
                    // verifyAndCommit already moved the ledger to the first
                    // divergence. Do not infer a shorter prefix here.
                    cursor = state.cursor;
                } else if (targetNeedsCursorRepair && cursor > 0) {
                    cursor = targetLength === null ? 0 : targetLength;
                    state = Object.assign({}, state, {
                        status: 'copying', cursor: cursor, copied: cursor,
                        verified: 0, updatedAt: now(options), error: null
                    });
                    state = await putState(db, state);
                }
                var completedThisRun = 0;
                var needsZeroBatchRepair = (verificationRecovery &&
                    (targetLength === null || targetLength !== cursor)) ||
                    (source.messages.length === 0 && !existingTarget);
                if (needsZeroBatchRepair) {
                    // This covers an overlong target whose first divergence is
                    // exactly source.length: there is no new message batch to
                    // append, but the unverified tail still has to be truncated
                    // in the same conversations/state transaction.
                    try {
                        var repairedPrefix = await commitBatch(db, info, state, source.messages,
                            cursor, cursor, source.fingerprint, options);
                        state = repairedPrefix.state;
                        completedThisRun += 1;
                    } catch (repairError) {
                        var repairFailed = await markFailed(db, state, info, source.fingerprint,
                            repairError, options);
                        return failure(repairError.code || 'TARGET_REPAIR_FAILED', repairError.message, {
                            state: repairFailed && !repairFailed._statusWriteFailed ? repairFailed : state,
                            resumable: true
                        });
                    }
                }
                while (cursor < source.messages.length) {
                    var end = Math.min(source.messages.length, cursor + batchSize);
                    try {
                        var committed = await commitBatch(db, info, state, source.messages,
                            cursor, end, source.fingerprint, options);
                        state = committed.state;
                        cursor = end;
                        completedThisRun += 1;
                    } catch (error) {
                        var code = error.code || 'BATCH_FAILED';
                        // markFailed re-reads the current ledger and preserves
                        // terminal rollback/cutover statuses. It never moves
                        // the cursor backwards or touches the legacy source.
                        var failedState = await markFailed(db, state, info, source.fingerprint, error, options);
                        if (failedState && failedState._statusWriteFailed) {
                            return failure(code, error.message, {
                                stateStatusWriteFailed: true,
                                statusUpdateError: failedState.error && failedState.error.message
                            });
                        }
                        return failure(code, error.message, {
                            state: failedState || state,
                            cursor: cursor,
                            resumable: true
                        });
                    }

                    if (shouldPauseAfter(options, completedThisRun, cursor, source.messages.length)) {
                        return {
                            ok: false,
                            valid: true,
                            complete: false,
                            paused: true,
                            resumable: true,
                            status: 'copying',
                            state: state,
                            value: state,
                            cursor: cursor,
                            error: { code: 'MIGRATION_PAUSED', message: 'Batch limit reached; rerun to resume',
                                retryable: true }
                        };
                    }
                }

                // Re-read the legacy source immediately before certification.
                // Cooperating writers are excluded by the lock; this also
                // catches non-cooperating direct writes during the copy.
                var latestSource = await confirmSourceUnchanged(info, source, options);

                // Final verification compares the target with the same source
                // bytes and commits both verification markers atomically.
                var verificationResult = await verifyAndCommit(db, info, state, latestSource, options);
                if (!verificationResult.ok) {
                    return failure(verificationResult.code || 'VERIFICATION_FAILED',
                        verificationResult.verification && verificationResult.verification.message ||
                            'Shadow verification failed',
                        { state: verificationResult.state || state,
                            status: verificationResult.state ? verificationResult.state.status : 'failed',
                            verification: verificationResult.verification,
                            resumable: true });
                }
                return success(verificationResult.state, {
                    verification: verificationResult.verification,
                    batchesThisRun: completedThisRun
                });
            } catch (error) {
                var unexpectedCode = error.code || 'MIGRATION_FAILED';
                var unexpectedState = null;
                if (db) {
                    try {
                        unexpectedState = await markFailed(db, state, info,
                            source && source.fingerprint, error, options);
                    } catch (markError) {
                        unexpectedState = null;
                    }
                }
                return failure(unexpectedCode, error.message || 'Migration failed', {
                    state: unexpectedState && !unexpectedState._statusWriteFailed ? unexpectedState : state,
                    status: unexpectedState && unexpectedState.status || 'failed',
                    stateStatusWriteFailed: !unexpectedState || !!unexpectedState._statusWriteFailed,
                    resumable: unexpectedCode !== 'SOURCE_CHANGED',
                    requiresExplicitRollback: unexpectedCode === 'SOURCE_CHANGED',
                    legacySourceModified: false
                });
            } finally {
                if (owned && db && typeof db.close === 'function') {
                    try { db.close(); } catch (closeError) {}
                }
            }
        });

        try {
            return await lockResult;
        } catch (error) {
            return failure(error.code || 'LOCK_FAILED', error.message || 'Migration lock failed',
                { status: 'not-started', resumable: true });
        }
    }

    /* ---------- explicit read / rollback helpers ---------- */

    function normalizeStateQuery(value, maybeOptions) {
        var info = normalizeId(value, maybeOptions);
        return { info: info, options: info.options || {} };
    }

    async function getMigrationState(value, maybeOptions) {
        var query;
        try { query = normalizeStateQuery(value, maybeOptions); }
        catch (error) { return failure(error.code || 'VALIDATION_FAILED', error.message); }
        var options = query.options;
        if (!options.db) {
            return failure('DB_HANDLE_REQUIRED',
                'Pass an opened core-data db (openCoreDatabase) to read state without creating a database',
                { status: 'not-opened' });
        }
        try {
            var state = await readState(options.db, query.info.sourceKey);
            return { ok: true, value: state, state: state, exists: !!state };
        } catch (error) {
            return failure(error.code || 'STATE_READ_FAILED', 'Cannot read migration state');
        }
    }

    async function getConversation(value, maybeOptions) {
        var query;
        try { query = normalizeStateQuery(value, maybeOptions); }
        catch (error) { return failure(error.code || 'VALIDATION_FAILED', error.message); }
        if (!query.options.db) {
            return failure('DB_HANDLE_REQUIRED', 'Pass an opened core-data db');
        }
        try {
            var record = await readConversation(query.options.db, query.info.conversationId);
            return { ok: true, value: record, record: record, exists: !!record };
        } catch (error) {
            return failure(error.code || 'CONVERSATION_READ_FAILED', 'Cannot read shadow conversation');
        }
    }

    async function rollbackConversation(value, maybeOptions) {
        var info;
        var options;
        try { info = normalizeId(value, maybeOptions); options = info.options; }
        catch (error) { return failure(error.code || 'VALIDATION_FAILED', error.message); }
        options = options || {};
        if (!options.db && !(options.indexedDB || idbFactory(options))) {
            return failure('DB_UNAVAILABLE', 'No core-data database available for rollback');
        }
        if (options.deleteShadow !== true && options.deleteTarget !== true) {
            return failure('EXPLICIT_SHADOW_DELETION_REQUIRED',
                'Pass deleteShadow:true to delete only the target shadow; legacy keys are never touched',
                { status: 'unchanged' });
        }
        if (options.deleteMetadata === true && options.explicit !== true) {
            return failure('EXPLICIT_METADATA_DELETION_REQUIRED',
                'Deleting migration_state also requires explicit:true',
                { status: 'unchanged' });
        }

        return withMigrationLock(info, options, async function () {
            var db = null;
            var owned = false;
            try {
                db = await openCoreDatabase(options);
                owned = !options.db;
                var tx = db.transaction([CONVERSATION_STORE, STATE_STORE], 'readwrite');
                var done = transactionDone(tx);
                var stateStore = tx.objectStore(STATE_STORE);
                var existing = await requestResult(stateStore.get(info.sourceKey));
                var timestamp = now(options);

                // Delete target data first, then persist rollback metadata (or
                // delete metadata) in the same transaction.
                tx.objectStore(CONVERSATION_STORE).delete(info.conversationId);
                var rollbackInfo = {
                    at: timestamp,
                    reason: options.reason || 'explicit-shadow-rollback',
                    deletedShadow: true,
                    deletedMetadata: options.deleteMetadata === true,
                    legacySourceModified: false
                };
                var nextState = null;
                if (options.deleteMetadata === true) {
                    stateStore.delete(info.sourceKey);
                } else {
                    nextState = Object.assign({}, existing || baseState(info, {
                        count: 0, sourceHash: null, sourceLength: 0,
                        midOrderHash: null, recordsHash: null
                    }, options), {
                        status: 'rolled-back',
                        updatedAt: timestamp,
                        cutover: false,
                        verified: 0,
                        error: null,
                        rollback: rollbackInfo
                    });
                    stateStore.put(nextState);
                }
                await done;
                return {
                    ok: true,
                    valid: true,
                    complete: false,
                    migrationComplete: false,
                    rollbackComplete: true,
                    cutover: false,
                    status: nextState ? nextState.status : 'metadata-deleted',
                    state: nextState,
                    value: nextState,
                    rollback: rollbackInfo,
                    deletedShadow: true,
                    deletedMetadata: options.deleteMetadata === true,
                    legacySourceModified: false
                };
            } catch (error) {
                return failure(error.code || 'ROLLBACK_FAILED', error.message || 'Rollback failed',
                    { legacySourceModified: false });
            } finally {
                if (owned && db) {
                    try { db.close(); } catch (closeError) {}
                }
            }
        });
    }

    async function markRollbackRequested(value, maybeOptions) {
        var info;
        var options;
        try { info = normalizeId(value, maybeOptions); options = info.options; }
        catch (error) { return failure(error.code || 'VALIDATION_FAILED', error.message); }
        if (!options.db) {
            return failure('DB_HANDLE_REQUIRED', 'Pass an opened core-data db');
        }
        try {
            var state = await readState(options.db, info.sourceKey);
            if (!state) return failure('NOT_FOUND', 'No migration metadata to update');
            var next = Object.assign({}, state, {
                status: 'rollback-requested',
                updatedAt: now(options),
                cutover: false,
                rollbackRequestedAt: now(options),
                rollbackReason: options.reason || 'explicit-request'
            });
            await putState(options.db, next);
            return success(next, { legacySourceModified: false });
        } catch (error) {
            return failure(error.code || 'ROLLBACK_METADATA_FAILED', 'Cannot record rollback request');
        }
    }

    var api = {
        DB_NAME: DB_NAME,
        DB_VERSION: DB_VERSION,
        STORES: { migration_state: STATE_STORE, conversations: CONVERSATION_STORE },
        SOURCE_PREFIX: SOURCE_PREFIX,
        STATUS: {
            COPYING: 'copying', FAILED: 'failed', VERIFYING: 'verifying',
            VERIFIED: 'shadow-verified', ROLLED_BACK: 'rolled-back', CUT_OVER: 'cut-over'
        },
        openCoreDatabase: openCoreDatabase,
        migrateConversation: function (id, options) { return runMigration(id, options, false); },
        migrate: function (id, options) { return runMigration(id, options, false); },
        resume: function (id, options) { return runMigration(id, options, false); },
        verifyConversation: function (id, options) { return runMigration(id, options, true); },
        verify: function (id, options) { return runMigration(id, options, true); },
        getMigrationState: getMigrationState,
        readState: getMigrationState,
        getConversation: getConversation,
        readConversation: getConversation,
        rollbackConversation: rollbackConversation,
        rollback: rollbackConversation,
        deleteShadowData: rollbackConversation,
        markRollbackRequested: markRollbackRequested,
        stableSerialize: stableSerialize,
        hashRecord: hashRecord,
        hashString: hashString,
        _internal: {
            compareMessages: compareMessages,
            sourceFingerprint: sourceFingerprint,
            validateMessages: validateMessages
        }
    };

    function install(target) {
        if (!target) return;
        target.ConversationMigration = api;
        target.MAOMAOConversationMigration = api;
        target.PhoneStorage = target.PhoneStorage || {};
        target.PhoneStorage.ConversationMigration = api;
    }

    var root = typeof globalThis !== 'undefined' ? globalThis : global;
    install(global);
    if (root !== global) install(root);
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
