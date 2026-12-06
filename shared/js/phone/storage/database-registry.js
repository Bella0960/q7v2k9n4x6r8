/* ============================================================
 * database-registry.js — MAOMAO IndexedDB source registry
 *
 * Native classic script. No imports, no IndexedDB access and no side effects
 * beyond installing the registry namespace. In particular, loading this file
 * never opens or creates a database.
 *
 * The entries below describe databases verified from the current source tree.
 * `backup.status` records actual wiring, not an aspiration: a database that is
 * absent from settings/js/backup.js is marked `not-registered`.
 *
 * Security defaults:
 * - duplicate names never overwrite an existing registration;
 * - unknown databases/stores fail source and import validation;
 * - maomao-real-chat-keys-v1 private key material is never exportable;
 * - maomao-core-data is inactive/planned and cannot be exported until its
 *   lifecycle is explicitly changed to active by a reviewed registration
 *   extension (this module provides no automatic activation).
 * ============================================================ */

(function (global) {
    'use strict';

    var VERSION = '1.0.0';
    var CORE_DB = 'maomao-core-data';

    function isObject(value) {
        return !!value && typeof value === 'object' && !Array.isArray(value);
    }

    function copy(value) {
        if (Array.isArray(value)) return value.map(copy);
        if (isObject(value)) {
            var out = {};
            Object.keys(value).forEach(function (key) { out[key] = copy(value[key]); });
            return out;
        }
        return value;
    }

    function freezeDeep(value) {
        if (value && typeof value === 'object' && !Object.isFrozen(value)) {
            Object.keys(value).forEach(function (key) { freezeDeep(value[key]); });
            Object.freeze(value);
        }
        return value;
    }

    function RegistryError(code, message, details) {
        var error = new Error(message);
        error.name = 'DatabaseRegistryError';
        error.code = code;
        if (details !== undefined) error.details = details;
        return error;
    }

    function failure(code, message, extra) {
        var result = { ok: false, valid: false, error: { code: code, message: message } };
        if (extra) Object.keys(extra).forEach(function (key) { result[key] = extra[key]; });
        return result;
    }

    function validName(name) {
        return typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/.test(name);
    }

    function normalizeStore(store) {
        if (typeof store === 'string') {
            if (!validName(store)) throw RegistryError('INVALID_STORE', 'Invalid IndexedDB store name');
            return { store: store, name: store, keyPath: null, outOfLine: true, keyPathKnown: false };
        }
        if (!isObject(store)) throw RegistryError('INVALID_STORE', 'Store definition must be a string or object');
        var storeName = store.store || store.name;
        if (!validName(storeName)) throw RegistryError('INVALID_STORE', 'Invalid IndexedDB store name');

        var keyPath = store.keyPath;
        if (keyPath === undefined) keyPath = null;
        if (keyPath !== null && typeof keyPath !== 'string' &&
            !(Array.isArray(keyPath) && keyPath.length && keyPath.every(function (part) {
                return typeof part === 'string' && part.length > 0;
            }))) {
            throw RegistryError('INVALID_KEY_PATH', 'Store keyPath must be null, a string or string array');
        }
        if (typeof keyPath === 'string' && !keyPath) {
            throw RegistryError('INVALID_KEY_PATH', 'Store keyPath cannot be an empty string');
        }

        var normalized = {
            store: storeName,
            name: storeName,
            keyPath: keyPath,
            outOfLine: keyPath === null,
            keyPathKnown: typeof store === 'object' && store.keyPath !== undefined
        };
        if (store.autoIncrement !== undefined) normalized.autoIncrement = !!store.autoIncrement;
        if (store.indexes !== undefined) normalized.indexes = copy(store.indexes);
        if (store.blobFields !== undefined) normalized.blobFields = copy(store.blobFields);
        return normalized;
    }

    function normalizeStores(stores) {
        if (!Array.isArray(stores) || stores.length === 0) {
            throw RegistryError('INVALID_STORES', 'Database registration requires at least one store');
        }
        var seen = Object.create(null);
        return stores.map(normalizeStore).map(function (store) {
            if (seen[store.store]) {
                throw RegistryError('DUPLICATE_STORE', 'Duplicate store in database registration: ' + store.store);
            }
            seen[store.store] = true;
            return store;
        });
    }

    function normalizeBackup(backup) {
        if (backup === true) return { status: 'registered', registered: true, included: true, exportAllowed: true };
        if (backup === false || backup == null) {
            return { status: 'not-registered', registered: false, included: false, exportAllowed: false };
        }
        if (typeof backup === 'string') backup = { status: backup };
        if (!isObject(backup)) throw RegistryError('INVALID_BACKUP_POLICY', 'backup must be an object');
        var out = copy(backup);
        if (!out.status) out.status = out.registered ? 'registered' : 'not-registered';
        if (out.registered === undefined) out.registered = out.status === 'registered';
        if (out.included === undefined) out.included = !!out.registered;
        if (out.exportAllowed === undefined) out.exportAllowed = !!out.included;
        return out;
    }

    function normalizeExportPolicy(policy, status) {
        if (typeof policy === 'string') policy = { mode: policy };
        if (policy == null) policy = {};
        if (!isObject(policy)) throw RegistryError('INVALID_EXPORT_POLICY', 'exportPolicy must be an object');
        var out = copy(policy);
        if (!out.mode) out.mode = out.neverExport ? 'never' : 'unspecified';
        if (out.neverExport === undefined) {
            out.neverExport = out.mode === 'never' || out.mode === 'secret' || out.mode === 'internal-only';
        }
        if (out.defaultExport === undefined) out.defaultExport = false;
        if (out.explicitExport === undefined) out.explicitExport = false;
        if (out.allowed === undefined) {
            // Registration alone does not grant export permission. Extensions
            // must opt in explicitly (or set defaultExport/explicitExport).
            out.allowed = status === 'active' && !out.neverExport &&
                out.mode !== 'inactive' && out.mode !== 'unspecified' &&
                (out.defaultExport === true || out.explicitExport === true);
        }
        return out;
    }

    function normalizeMigrationPolicy(policy) {
        if (typeof policy === 'string') policy = { status: policy };
        if (policy == null) policy = {};
        if (!isObject(policy)) throw RegistryError('INVALID_MIGRATION_POLICY', 'migrationPolicy must be an object');
        var out = copy(policy);
        if (!out.status) out.status = 'planned';
        if (out.autoCreate === undefined) out.autoCreate = false;
        if (out.destructive === undefined) out.destructive = false;
        if (out.deleteSource === undefined) out.deleteSource = false;
        return out;
    }

    function normalizeEntry(definition, source) {
        if (!isObject(definition)) throw RegistryError('INVALID_DATABASE', 'Database definition must be an object');
        var name = definition.name || definition.db || definition.database;
        if (!validName(name)) throw RegistryError('INVALID_DATABASE_NAME', 'Invalid or missing database name');
        var version = definition.version;
        if (!Number.isSafeInteger(version) || version < 1) {
            throw RegistryError('INVALID_DATABASE_VERSION', 'Database version must be a positive integer: ' + name);
        }
        var status = definition.status || 'active';
        if (['active', 'inactive', 'deprecated', 'retired'].indexOf(status) < 0) {
            throw RegistryError('INVALID_DATABASE_STATUS', 'Unknown database status for ' + name);
        }
        var accountScope = definition.accountScope == null ? 'unknown' : copy(definition.accountScope);
        if (typeof accountScope === 'string' &&
            ['account-namespace', 'record-accountId', 'account-namespace+record-accountId',
                'global', 'unknown'].indexOf(accountScope) < 0) {
            throw RegistryError('INVALID_ACCOUNT_SCOPE', 'Unknown accountScope for ' + name);
        }

        var backup = normalizeBackup(definition.backup);
        var exportPolicy = normalizeExportPolicy(definition.exportPolicy, status);
        if (status !== 'active' && exportPolicy.allowed === true && name === CORE_DB) {
            throw RegistryError('FAIL_CLOSED_EXPORT', 'Inactive core database cannot be exportable');
        }
        if (exportPolicy.allowed === true && accountScope === 'unknown') {
            throw RegistryError('UNKNOWN_ACCOUNT_SCOPE',
                'An exportable database must declare an explicit accountScope: ' + name);
        }

        var stores = normalizeStores(definition.stores);
        var entry = {
            name: name,
            db: name,
            version: version,
            status: status,
            owner: definition.owner || 'unassigned',
            stores: stores,
            storeNames: stores.map(function (store) { return store.store; }),
            keyPaths: stores.reduce(function (map, store) {
                map[store.store] = store.keyPath;
                return map;
            }, {}),
            backup: backup,
            exportPolicy: exportPolicy,
            accountScope: accountScope,
            migrationPolicy: normalizeMigrationPolicy(definition.migrationPolicy),
            source: source || 'extension'
        };
        if (definition.description !== undefined) entry.description = definition.description;
        if (definition.cleanupPolicy !== undefined) entry.cleanupPolicy = copy(definition.cleanupPolicy);
        if (definition.notes !== undefined) entry.notes = copy(definition.notes);
        if (definition.activation !== undefined) entry.activation = definition.activation;
        return freezeDeep(entry);
    }

    function userExport(extra) {
        var policy = {
            mode: 'user-content',
            allowed: true,
            defaultExport: true,
            explicitExport: true,
            neverExport: false,
            secrets: false
        };
        if (extra) Object.keys(extra).forEach(function (key) { policy[key] = extra[key]; });
        return policy;
    }

    var accountNamespace = 'account-namespace';
    var retained = { status: 'current', strategy: 'retain', autoCreate: false, destructive: false, deleteSource: false };

    var builtins = [
        {
            name: 'maomao-media-store', version: 2, status: 'active',
            owner: 'shared/js/wallpaper-store.js; music/music.html',
            description: 'Wallpaper and local music audio media.',
            stores: [
                { store: 'wallpapers', keyPath: null },
                { store: 'audio', keyPath: 'id', blobFields: ['blob'] }
            ],
            backup: {
                status: 'registered', registered: true, included: true, target: 'settings/js/backup.js',
                clearOnRestore: true, atomicExport: true
            },
            exportPolicy: userExport({
                notes: 'audio.blob is exported through the registered Blob codec; skips must remain explicit.'
            }),
            accountScope: accountNamespace,
            migrationPolicy: retained
        },
        {
            name: 'maomao-assets', version: 2, status: 'active',
            owner: 'shared/js/phone/storage/media-repository.js',
            description: 'Assets, Blob payloads, references and generated-image records.',
            stores: [
                { store: 'assets', keyPath: 'assetId' },
                { store: 'blobs', keyPath: 'assetId', blobFields: ['blob'] },
                { store: 'refs', keyPath: 'assetId' },
                { store: 'image_records', keyPath: 'id' }
            ],
            backup: {
                status: 'registered', registered: true, included: true, target: 'settings/js/backup.js',
                clearOnRestore: true, atomicExport: true
            },
            exportPolicy: userExport(),
            accountScope: accountNamespace,
            migrationPolicy: retained
        },
        {
            name: 'maomao-font-presets', version: 1, status: 'active',
            owner: 'shared/js/font-loader.js; settings/font-settings.html',
            stores: [{ store: 'presets', keyPath: 'id', blobFields: ['blob'] }],
            backup: {
                status: 'registered', registered: true, included: true, target: 'settings/js/backup.js',
                clearOnRestore: true
            },
            exportPolicy: userExport(),
            accountScope: accountNamespace,
            migrationPolicy: retained
        },
        {
            name: 'maomao-reading-library', version: 1, status: 'active',
            owner: 'library/library.html',
            stores: [
                { store: 'books', keyPath: 'id' },
                { store: 'comments', keyPath: 'id' }
            ],
            backup: {
                status: 'registered', registered: true, included: true, target: 'settings/js/backup.js',
                clearOnRestore: true
            },
            exportPolicy: userExport(),
            accountScope: accountNamespace,
            migrationPolicy: retained
        },
        {
            name: 'maomao_diary_photo_store_v1', version: 1, status: 'active',
            owner: 'diary/diary.html',
            stores: [{ store: 'photos', keyPath: 'key' }],
            backup: {
                status: 'registered', registered: true, included: true, target: 'settings/js/backup.js',
                clearOnRestore: true
            },
            exportPolicy: userExport(),
            accountScope: accountNamespace,
            migrationPolicy: retained
        },
        {
            name: 'maomao-moments-cover', version: 1, status: 'active',
            owner: 'shared/js/phone/moments-cover-store.js',
            stores: [{ store: 'covers', keyPath: null }],
            backup: {
                status: 'registered', registered: true, included: true, target: 'settings/js/backup.js',
                clearOnRestore: true
            },
            exportPolicy: userExport(),
            accountScope: accountNamespace,
            migrationPolicy: retained
        },
        {
            name: 'maomao-restore-point', version: 1, status: 'active',
            owner: 'settings/js/backup.js',
            description: 'Temporary pre-restore safety snapshots; not ordinary user content.',
            stores: [{ store: 'restores', keyPath: 'role' }],
            backup: {
                status: 'excluded-internal', registered: false, included: false,
                target: null, reason: 'internal restore safety mechanism'
            },
            exportPolicy: {
                mode: 'internal-only', allowed: false, defaultExport: false,
                explicitExport: false, neverExport: true
            },
            accountScope: accountNamespace,
            migrationPolicy: { status: 'internal', strategy: 'replace-latest-role', destructive: true, deleteSource: false }
        },
        {
            name: 'maomao-fanwai-v1', version: 1, status: 'active',
            owner: 'chat/chat/js/chat-fanwai.js',
            description: 'Fanwai episodes and settings records in the episodes store.',
            stores: [{ store: 'episodes', keyPath: 'id' }],
            backup: {
                status: 'not-registered', registered: false, included: false,
                target: null, reason: 'No settings/js/backup.js target currently registered'
            },
            exportPolicy: {
                mode: 'user-content', allowed: false, defaultExport: false,
                explicitExport: false, neverExport: false,
                reason: 'Register and test backup coverage before enabling export'
            },
            accountScope: accountNamespace,
            migrationPolicy: retained
        },
        {
            name: 'maomao-real-chat-keys-v1', version: 1, status: 'active',
            owner: 'chat/contacts/real-chat-crypto.mjs',
            description: 'Device private/public key material. Secret fields must never be exported.',
            stores: [{ store: 'keys', keyPath: 'accountId' }],
            backup: {
                status: 'excluded-secret', registered: false, included: false,
                target: null, reason: 'device secret key material'
            },
            exportPolicy: {
                mode: 'never', allowed: false, defaultExport: false,
                explicitExport: false, neverExport: true, secrets: true,
                secretFields: ['privateKey', 'sk', 'rk', 'secret'],
                reason: 'Private chat keys are never included in ordinary or explicit backups'
            },
            accountScope: 'account-namespace+record-accountId',
            migrationPolicy: { status: 'secret-stable', strategy: 'retain-device-only', destructive: false, deleteSource: false }
        },
        {
            name: CORE_DB, version: 1, status: 'inactive', activation: 'planned',
            owner: 'shared/js/phone/storage/conversation-migration.js',
            description: 'Target core metadata and non-destructive conversation shadow copies.',
            stores: [
                { store: 'migration_state', keyPath: 'sourceKey' },
                { store: 'conversations', keyPath: 'conversationId' }
            ],
            backup: {
                status: 'planned-inactive', registered: false, included: false,
                exportAllowed: false, target: null,
                reason: 'Inactive/planned target must not appear in backups'
            },
            exportPolicy: {
                mode: 'inactive', allowed: false, defaultExport: false,
                explicitExport: false, neverExport: false,
                allowWhenStatus: 'active',
                reason: 'Only an explicitly activated core database may be exported'
            },
            accountScope: accountNamespace,
            migrationPolicy: {
                status: 'planned', strategy: 'shadow-copy', autoCreate: false,
                explicitOpenOnly: true, cutover: 'manual', destructive: false,
                deleteSource: false, sourceRetention: 'never-delete-automatically'
            }
        }
    ];

    var entries = Object.create(null);
    var order = [];

    function commit(entry) {
        if (entries[entry.name]) {
            throw RegistryError('DUPLICATE_DATABASE',
                'Database already registered; refusing to overwrite: ' + entry.name,
                { name: entry.name });
        }
        entries[entry.name] = entry;
        order.push(entry.name);
        return entry;
    }

    // Built-ins are committed one by one. This is a closed local list, so a
    // programming error here stops script initialization rather than replacing
    // an existing policy.
    builtins.forEach(function (definition) { commit(normalizeEntry(definition, 'builtin')); });

    function register(definition) {
        var batch = Array.isArray(definition) ? definition : [definition];
        if (!batch.length) throw RegistryError('INVALID_DATABASE', 'No database definition supplied');
        var normalized = batch.map(function (item) { return normalizeEntry(item, 'extension'); });
        var prospective = Object.create(null);
        normalized.forEach(function (entry) {
            if (entries[entry.name] || prospective[entry.name]) {
                throw RegistryError('DUPLICATE_DATABASE',
                    'Database registration conflict; refusing to overwrite: ' + entry.name,
                    { name: entry.name, code: 'DUPLICATE_DATABASE' });
            }
            prospective[entry.name] = true;
        });
        // Atomic batch: all validation/conflict checks happen before mutation.
        return normalized.map(commit);
    }

    function get(name) {
        return entries[name] || null;
    }

    function requireEntry(name) {
        var entry = get(name);
        if (!entry) throw RegistryError('UNKNOWN_DATABASE', 'Unknown database: ' + String(name));
        return entry;
    }

    function list() {
        return order.map(function (name) { return entries[name]; });
    }

    function names() {
        return order.slice();
    }

    function canExport(name) {
        var entry = get(name);
        if (!entry) {
            return { ok: false, allowed: false, code: 'UNKNOWN_DATABASE', reason: 'UNKNOWN_DATABASE' };
        }
        if (entry.exportPolicy.secrets === true) {
            return {
                ok: false, allowed: false, code: 'SECRET_EXPORT_FORBIDDEN',
                reason: entry.exportPolicy.reason || 'secret export forbidden by policy'
            };
        }
        if (entry.exportPolicy.mode === 'internal-only') {
            return { ok: false, allowed: false, code: 'INTERNAL_DATABASE_NOT_EXPORTABLE', reason: 'INTERNAL_ONLY' };
        }
        if (entry.exportPolicy.neverExport || entry.exportPolicy.mode === 'never') {
            return {
                ok: false, allowed: false, code: 'EXPORT_FORBIDDEN',
                reason: entry.exportPolicy.reason || 'export forbidden by policy'
            };
        }
        if (entry.status !== 'active') {
            return { ok: false, allowed: false, code: 'DATABASE_INACTIVE', reason: 'DATABASE_INACTIVE' };
        }
        if (entry.name === CORE_DB && entry.status === 'inactive') {
            return { ok: false, allowed: false, code: 'CORE_DATABASE_INACTIVE', reason: 'CORE_DATABASE_INACTIVE' };
        }
        if (entry.exportPolicy.allowed !== true || entry.backup.exportAllowed === false) {
            return {
                ok: false, allowed: false, code: 'EXPORT_NOT_REGISTERED',
                reason: entry.exportPolicy.reason || 'EXPORT_NOT_ALLOWED'
            };
        }
        return { ok: true, allowed: true, code: null, reason: null, entry: entry };
    }

    function validateExport(name, options) {
        var result = canExport(name);
        if (!result.ok && options && options.throwOnError) {
            throw RegistryError(result.code, 'Database export refused: ' + name, { name: name });
        }
        return result;
    }

    function filterExportTargets(requestedNames) {
        var requested = requestedNames === undefined ? names() : requestedNames;
        if (!Array.isArray(requested)) return failure('INVALID_EXPORT_SELECTION', 'Database names must be an array');
        var allowed = [];
        var skipped = [];
        for (var i = 0; i < requested.length; i += 1) {
            var name = requested[i];
            var decision = canExport(name);
            if (!decision.ok) {
                if (decision.code === 'UNKNOWN_DATABASE') {
                    return failure('UNKNOWN_DATABASE', 'Refusing export with unknown database: ' + String(name),
                        { unknownDatabases: [String(name)] });
                }
                skipped.push({ name: name, code: decision.code, reason: decision.reason });
            } else {
                allowed.push(name);
            }
        }
        return { ok: true, valid: true, allowed: allowed, skipped: skipped };
    }

    function normalizeActualStore(store) {
        if (typeof store === 'string') return { name: store, keyPath: undefined };
        if (!isObject(store)) return { name: null, keyPath: undefined };
        return {
            name: store.store || store.name || null,
            keyPath: store.keyPath
        };
    }

    function normalizeInventoryItem(item, fallbackName) {
        if (typeof item === 'string') return { name: item, version: undefined, stores: null };
        if (typeof item === 'number' && fallbackName) return { name: fallbackName, version: item, stores: null };
        if (!isObject(item)) return { name: fallbackName || null, version: undefined, stores: null, invalid: true };
        var rawStores = item.stores !== undefined ? item.stores : item.storeNames;
        var stores = null;
        if (Array.isArray(rawStores)) stores = rawStores.map(normalizeActualStore);
        else if (isObject(rawStores)) {
            stores = Object.keys(rawStores).map(function (name) {
                var value = rawStores[name];
                if (isObject(value)) return { name: name, keyPath: value.keyPath };
                return { name: name, keyPath: undefined };
            });
        }
        return {
            name: item.name || item.db || item.database || fallbackName || null,
            version: item.version,
            stores: stores,
            invalid: false
        };
    }

    function inventoryItems(input) {
        var source = input;
        if (isObject(input) && input.databases !== undefined) source = input.databases;
        else if (isObject(input) && input.indexedDB !== undefined) source = input.indexedDB;

        if (Array.isArray(source)) return source.map(function (item) { return normalizeInventoryItem(item); });
        if (isObject(source)) {
            return Object.keys(source).map(function (name) {
                return normalizeInventoryItem(source[name], name);
            });
        }
        if (typeof source === 'string') return [normalizeInventoryItem(source)];
        return [];
    }

    function validateSourceInventory(actual, options) {
        options = options || {};
        var errors = [];
        var warnings = [];
        var unknown = [];
        var missingStores = [];
        var unknownStores = [];
        var mismatches = [];
        var seen = Object.create(null);
        var items = inventoryItems(actual);

        if (!items.length && options.requireNonEmpty === true) {
            errors.push({ code: 'EMPTY_SOURCE_INVENTORY', message: 'No databases were supplied' });
        }

        items.forEach(function (item) {
            if (!item.name || !validName(item.name) || item.invalid) {
                errors.push({ code: 'INVALID_SOURCE_ENTRY', message: 'Invalid database inventory entry' });
                return;
            }
            if (seen[item.name]) {
                errors.push({ code: 'DUPLICATE_SOURCE_DATABASE', db: item.name,
                    message: 'Duplicate runtime database inventory entry' });
                return;
            }
            seen[item.name] = true;
            var entry = get(item.name);
            if (!entry) {
                unknown.push(item.name);
                errors.push({ code: 'UNKNOWN_DATABASE', db: item.name,
                    message: 'Runtime database is not registered: ' + item.name });
                return;
            }
            if (item.version !== undefined && item.version !== null && item.version !== entry.version) {
                var mismatch = {
                    code: 'DATABASE_VERSION_MISMATCH', db: item.name,
                    expected: entry.version, actual: item.version
                };
                mismatches.push(mismatch);
                errors.push(mismatch);
            }
            if (!item.stores) {
                warnings.push({ code: 'STORE_INVENTORY_NOT_PROVIDED', db: item.name });
                return;
            }

            var actualStoreNames = Object.create(null);
            item.stores.forEach(function (store) {
                if (!store.name || !validName(store.name)) {
                    errors.push({ code: 'INVALID_STORE_INVENTORY', db: item.name,
                        message: 'Invalid store name in runtime inventory' });
                    return;
                }
                if (actualStoreNames[store.name]) {
                    errors.push({ code: 'DUPLICATE_SOURCE_STORE', db: item.name, store: store.name });
                }
                actualStoreNames[store.name] = store;
                var expectedStore = null;
                for (var i = 0; i < entry.stores.length; i += 1) {
                    if (entry.stores[i].store === store.name) { expectedStore = entry.stores[i]; break; }
                }
                if (!expectedStore) {
                    unknownStores.push({ db: item.name, store: store.name });
                    errors.push({ code: 'UNKNOWN_STORE', db: item.name, store: store.name });
                    return;
                }
                if (store.keyPath !== undefined && expectedStore.keyPathKnown &&
                    JSON.stringify(store.keyPath) !== JSON.stringify(expectedStore.keyPath)) {
                    var keyMismatch = {
                        code: 'KEY_PATH_MISMATCH', db: item.name, store: store.name,
                        expected: expectedStore.keyPath, actual: store.keyPath
                    };
                    mismatches.push(keyMismatch);
                    errors.push(keyMismatch);
                }
            });
            entry.stores.forEach(function (store) {
                if (!actualStoreNames[store.store]) {
                    missingStores.push({ db: item.name, store: store.store });
                    errors.push({ code: 'MISSING_EXPECTED_STORE', db: item.name, store: store.store });
                }
            });
        });

        var notObserved = order.filter(function (name) { return !seen[name]; });
        var result = {
            ok: errors.length === 0,
            valid: errors.length === 0,
            checked: items.length,
            known: Object.keys(seen).filter(function (name) { return !!get(name); }),
            unknownDatabases: unknown,
            unknownStores: unknownStores,
            missingStores: missingStores,
            mismatches: mismatches,
            notObserved: notObserved,
            errors: errors,
            warnings: warnings
        };
        if (!result.ok && options.throwOnError) {
            throw RegistryError('SOURCE_INVENTORY_INVALID', 'Source database inventory validation failed', result);
        }
        return result;
    }

    function addName(set, value) {
        var name = value && typeof value === 'object' ? (value.db || value.name || value.database) : value;
        if (typeof name === 'string' && name) set[name] = true;
    }

    function collectImportNames(input, names) {
        if (input == null) return;
        if (typeof input === 'string') { addName(names, input); return; }
        if (Array.isArray(input)) {
            input.forEach(function (item) {
                if (typeof item === 'string') addName(names, item);
                else if (isObject(item)) addName(names, item);
            });
            return;
        }
        if (!isObject(input)) return;

        ['indexedDB', 'databases'].forEach(function (key) {
            if (input[key] !== undefined) {
                var section = input[key];
                if (Array.isArray(section)) collectImportNames(section, names);
                else if (isObject(section)) Object.keys(section).forEach(function (name) { addName(names, name); });
            }
        });
        if (input.__backup && isObject(input.__backup.manifest)) {
            collectImportNames(input.__backup.manifest.databases, names);
        }
        if (input.manifest && isObject(input.manifest)) {
            collectImportNames(input.manifest.databases, names);
        }

        var envelopeKeys = {
            __backup: true, data: true, indexedDB: true, databases: true,
            manifest: true, schema: true, exportedAt: true, count: true,
            complete: true, warnings: true
        };
        var looksLikeEnvelope = Object.keys(input).some(function (key) { return envelopeKeys[key]; });
        if (!looksLikeEnvelope) {
            Object.keys(input).forEach(function (name) { addName(names, name); });
        }
    }

    function validateImport(input, options) {
        options = options || {};
        var namesMap = Object.create(null);
        var unknown = [];
        var known = [];
        var secret = [];
        var inactive = [];
        var errors = [];
        var warnings = [];
        var storeErrors = [];

        collectImportNames(input, namesMap);
        Object.keys(namesMap).forEach(function (name) {
            var entry = get(name);
            if (!entry) {
                unknown.push(name);
                errors.push({ code: 'UNKNOWN_DATABASE', db: name,
                    message: 'Refusing import containing an unregistered database' });
                return;
            }
            known.push(name);
            if (entry.exportPolicy.secrets || entry.exportPolicy.neverExport) {
                secret.push(name);
                if (options.allowSensitiveImport === true) {
                    warnings.push({ code: 'SENSITIVE_DATABASE_IMPORT_REVIEW', db: name,
                        message: 'Sensitive/internal database import explicitly allowed for review' });
                } else {
                    errors.push({ code: 'SENSITIVE_DATABASE_IMPORT_FORBIDDEN', db: name,
                        message: 'Refusing import of secret/internal database without explicit allowSensitiveImport' });
                }
            }
            if (entry.status !== 'active') {
                inactive.push(name);
                warnings.push({ code: 'INACTIVE_DATABASE_IMPORT_REVIEW', db: name,
                    message: 'Inactive database data must not trigger cutover or authoritative activation' });
            }
        });

        var databaseData = null;
        if (isObject(input) && isObject(input.indexedDB)) databaseData = input.indexedDB;
        else if (isObject(input) && !input.__backup && !input.data && !input.databases) databaseData = input;

        if (databaseData) {
            Object.keys(databaseData).forEach(function (dbName) {
                var entry = get(dbName);
                var value = databaseData[dbName];
                if (!entry || !isObject(value) || Array.isArray(value)) return;
                var allowedStores = Object.create(null);
                entry.stores.forEach(function (store) { allowedStores[store.store] = true; });
                Object.keys(value).forEach(function (storeName) {
                    if (!allowedStores[storeName]) {
                        storeErrors.push({ code: 'UNKNOWN_STORE', db: dbName, store: storeName });
                        errors.push({ code: 'UNKNOWN_STORE', db: dbName, store: storeName });
                    }
                });
                entry.stores.forEach(function (store) {
                    if (value[store.store] === undefined) {
                        warnings.push({ code: 'MISSING_IMPORT_STORE', db: dbName, store: store.store });
                    }
                });
            });
        }

        var result = {
            ok: errors.length === 0,
            valid: errors.length === 0,
            knownDatabases: known,
            unknownDatabases: unknown,
            unknownStores: storeErrors,
            sensitiveDatabases: secret,
            inactiveDatabases: inactive,
            errors: errors,
            warnings: warnings
        };
        if (!result.ok && options.throwOnError) {
            throw RegistryError('IMPORT_INVENTORY_INVALID', 'Import database validation failed', result);
        }
        return result;
    }

    var api = {
        VERSION: VERSION,
        CORE_DB: CORE_DB,
        register: register,
        get: get,
        require: requireEntry,
        list: list,
        names: names,
        listNames: names,
        canExport: canExport,
        validateExport: validateExport,
        assertExportAllowed: function (name, options) {
            var result = validateExport(name, options);
            if (!result.ok) throw RegistryError(result.code, 'Database export refused: ' + name, { name: name });
            return result;
        },
        filterExportTargets: filterExportTargets,
        validateSourceInventory: validateSourceInventory,
        validateImport: validateImport,
        validateImportInventory: validateImport,
        validateUnknownImport: validateImport,
        isRegistered: function (name) { return !!get(name); },
        _internal: { normalizeEntry: normalizeEntry, stableName: validName }
    };

    function install(target) {
        if (!target) return;
        target.DatabaseRegistry = api;
        target.MAOMAODatabaseRegistry = api;
        target.PhoneStorage = target.PhoneStorage || {};
        target.PhoneStorage.DatabaseRegistry = api;
        target.PhoneStorage.databaseRegistry = api;
    }

    var root = typeof globalThis !== 'undefined' ? globalThis : global;
    install(global);
    if (root !== global) install(root);
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
