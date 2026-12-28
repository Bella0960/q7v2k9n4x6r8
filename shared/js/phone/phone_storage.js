/* ============================================================
 * phone_storage.js  —  公共存储层
 *
 * 职责：
 *   1. 统一 localStorage 读写（加 try/catch + JSON 安全）
 *   2. 新结构：phoneData[contactId][appId] = {...}（键名 phone_data_v2）
 *   3. 兼容旧 key：ai_custom_characters / chat_history_xxx / finance_records / moments ...
 *      旧 key 不会自动删除；读取时部分 getter 会先查新结构再回退旧 key，
 *      但并非所有写入方法都双写——多数全局数据（角色/群组/世界书/财务等）
 *      目前只写各自的旧键，phone_data_v2 主要承载 per-contact 的 appId 分桶。
 *
 * 被 phone_context / phone_api / phone_engine 等上层引用，
 * 不依赖任何业务页面。
 *
 * ─── 返回值契约 ─────────────────────────────────────────────
 *   rawSet / rawRemove / _setRoot / setData / deleteData /
 *   saveCharacters / saveGroups / saveWorldbooks / saveMyProfile /
 *   saveFinanceRecords / pushApiLog / ...（全部旧式写 API）
 *                     → boolean：true 仅当写入已落盘且读回校验一致；
 *                        配额满、静默丢写、目标数据已损坏/不可读、
 *                        入参形状非法时一律 false，绝不误报成功，
 *                        也绝不把损坏的原始字节当空数据覆盖掉。
 *   getCharacters / getGroups / ...（旧式读 API）
 *                     → 数组（兼容旧调用方；损坏时退化为空数组，
 *                        但写路径会拒绝覆盖损坏数据）
 *
 *   如需区分 NOT_FOUND / CORRUPT_DATA / DB_UNAVAILABLE /
 *   QUOTA_EXCEEDED / CONFLICT 等显式状态，
 *   请使用追加在本文件末尾的 PhoneStorage.result 命名空间。
 * ============================================================ */

(function (global) {
    'use strict';

    var NS = global.PhoneStorage = {};

    // Storage diagnostics extension hook: never emit private content or credentials.
    function emitStorageFailure(key, errorName) {
        try {
            if (typeof global.dispatchEvent === 'function' && typeof global.CustomEvent === 'function') {
                global.dispatchEvent(new global.CustomEvent('phone:storage-failure', {
                    detail: { key: String(key), error: String(errorName || 'Error') }
                }));
            }
        } catch (ignored) { /* Failure reporting must never mask the original write result. */ }
    }

    /* ========== 原始读写 ========== */

    function _isPlainObject(v) {
        return !!v && typeof v === 'object' && !Array.isArray(v);
    }

    // Distinguish missing / ok / corrupt / unavailable without touching bytes.
    function _probeRaw(key) {
        try {
            var raw = localStorage.getItem(key);
            if (raw === null) return { state: 'missing', raw: null, parsed: null };
            try { return { state: 'ok', raw: raw, parsed: JSON.parse(raw) }; }
            catch (e) { return { state: 'corrupt', raw: raw, parsed: null }; }
        } catch (e) {
            return { state: 'unavailable', raw: null, parsed: null };
        }
    }

    // A write counts only when the exact serialized bytes read back.
    function _writeVerified(key, serialized) {
        if (typeof serialized !== 'string') return false;
        if (!NS.rawSet(key, serialized)) return false;
        try {
            if (localStorage.getItem(key) === serialized) return true;
        } catch (e) { /* fall through to failure */ }
        emitStorageFailure(key, 'WriteNotPersisted');
        return false;
    }

    // Whole-table array save that refuses to (a) coerce an invalid payload
    // to [] over good data, or (b) overwrite a corrupt/unreadable primary
    // as if it were empty. Missing primary may be initialized.
    function _saveArray(key, list) {
        if (!Array.isArray(list)) return false;
        var before = _probeRaw(key);
        if (before.state === 'unavailable') { emitStorageFailure(key, 'PrimaryUnavailable'); return false; }
        if (before.state === 'corrupt' || (before.state === 'ok' && !Array.isArray(before.parsed))) {
            emitStorageFailure(key, 'CorruptPrimary'); return false;
        }
        var serialized;
        try { serialized = JSON.stringify(list); } catch (e) { return false; }
        return _writeVerified(key, serialized);
    }

    function _saveObject(key, value) {
        if (!_isPlainObject(value)) return false;
        var before = _probeRaw(key);
        if (before.state === 'unavailable') { emitStorageFailure(key, 'PrimaryUnavailable'); return false; }
        if (before.state === 'corrupt' || (before.state === 'ok' && !_isPlainObject(before.parsed))) {
            emitStorageFailure(key, 'CorruptPrimary'); return false;
        }
        var serialized;
        try { serialized = JSON.stringify(value); } catch (e) { return false; }
        return _writeVerified(key, serialized);
    }

    // Read-modify-write of one bucket inside phone_data_v2. Re-probes the
    // root immediately before writing and re-merges if another tab changed
    // it, so a stale whole-root snapshot cannot erase other buckets.
    // A corrupt root is preserved, never replaced with {}.
    function _mutateRoot(contactId, appId, apply) {
        if (contactId == null || !String(contactId).trim() ||
            appId == null || !String(appId).trim() ||
            contactId === '__proto__' || appId === '__proto__') return false;
        for (var attempt = 0; attempt < 3; attempt++) {
            var probe = _probeRaw(PHONE_DATA_KEY);
            if (probe.state === 'unavailable') { emitStorageFailure(PHONE_DATA_KEY, 'PrimaryUnavailable'); return false; }
            if (probe.state === 'corrupt' || (probe.state === 'ok' && !_isPlainObject(probe.parsed))) {
                emitStorageFailure(PHONE_DATA_KEY, 'CorruptPrimary'); return false;
            }
            var root = probe.state === 'ok' ? probe.parsed : {};
            var bucket = Object.prototype.hasOwnProperty.call(root, contactId) ? root[contactId] : null;
            if (bucket != null && !_isPlainObject(bucket)) {
                emitStorageFailure(PHONE_DATA_KEY, 'CorruptBucket'); return false;
            }
            if (!apply(root, bucket)) return true; // nothing to change
            var serialized;
            try { serialized = JSON.stringify(root); } catch (e) { return false; }
            var latest = _probeRaw(PHONE_DATA_KEY);
            if (latest.state !== probe.state || latest.raw !== probe.raw) continue; // re-merge on fresh root
            return _writeVerified(PHONE_DATA_KEY, serialized);
        }
        emitStorageFailure(PHONE_DATA_KEY, 'Conflict');
        return false;
    }

    NS.rawGet = function (key, fallback) {
        try {
            var v = localStorage.getItem(key);
            if (v == null) return fallback;
            // 尝试 JSON 解析，失败则返回原始字符串
            try { return JSON.parse(v); }
            catch (e) { return v; }
        } catch (e) { return fallback; }
    };

    NS.rawSet = function (key, value) {
        var serialized;
        try {
            serialized = typeof value === 'string' ? value : JSON.stringify(value);
            if (typeof serialized !== 'string') return false;
            localStorage.setItem(key, serialized);
        } catch (e) {
            console.warn('[PhoneStorage] set failed', key, e);
            emitStorageFailure(key, (e && e.name) || 'Error');
            return false;
        }
        // Silent-drop shims must not be reported as a successful save.
        try {
            if (localStorage.getItem(key) === serialized) return true;
        } catch (e) {
            emitStorageFailure(key, 'ReadbackUnavailable');
            return false;
        }
        emitStorageFailure(key, 'WriteNotPersisted');
        return false;
    };

    NS.rawRemove = function (key) {
        try {
            localStorage.removeItem(key);
            if (localStorage.getItem(key) === null) return true;
        } catch (e) { /* fall through */ }
        emitStorageFailure(key, 'RemoveNotPersisted');
        return false;
    };

    /* ========== 角色 App 层级 ========== */

    var PHONE_DATA_KEY = 'phone_data_v2';
    var CONTACT_KEY = 'phone_current_contact';

    NS._getRoot = function () {
        var v = NS.rawGet(PHONE_DATA_KEY, null);
        if (!v || typeof v !== 'object') { v = {}; }
        return v;
    };

    NS._setRoot = function (root) {
        return _saveObject(PHONE_DATA_KEY, root);
    };

    // phoneData[contactId][appId]
    NS.getData = function (contactId, appId) {
        var root = NS._getRoot();
        var bucket = root[contactId];

        // 聊天记录/记忆以现有旧 key 为主，避免读取到旧的重复副本。
        if (appId === 'chat') {
            var primary = _inspectChatPrimary(contactId);
            if (primary.state === 'ok') return { history: primary.value };
            // A damaged/unavailable primary must not be hidden by a stale v2 copy.
            if (primary.state !== 'missing') return null;
            if (bucket && bucket.chat != null) return bucket.chat;
        }
        if (appId === 'memories') {
            var memProbe = _probeRaw('chat_memories_' + contactId);
            if (memProbe.state === 'ok' && Array.isArray(memProbe.parsed)) {
                return { items: memProbe.parsed };
            }
            // Corrupt/unreadable primary must not be hidden by a stale copy.
            if (memProbe.state !== 'missing') return null;
            if (bucket && bucket.memories != null) return bucket.memories;
        }

        if (bucket && _isPlainObject(bucket) && bucket[appId] != null) return bucket[appId];
        return null;
    };

    NS.setData = function (contactId, appId, value) {
        if (value === undefined) return false;
        try { if (typeof JSON.stringify(value) !== 'string') return false; }
        catch (e) { return false; }
        return _mutateRoot(contactId, appId, function (root, bucket) {
            if (!bucket) { bucket = {}; root[contactId] = bucket; }
            bucket[appId] = value;
            return true;
        });
    };

    NS.deleteData = function (contactId, appId) {
        return _mutateRoot(contactId, appId, function (root, bucket) {
            if (!bucket || !Object.prototype.hasOwnProperty.call(bucket, appId)) return false;
            delete bucket[appId];
            if (!Object.keys(bucket).length) delete root[contactId];
            return true;
        });
    };

    NS.listAppIds = function (contactId) {
        var root = NS._getRoot();
        if (!_isPlainObject(root[contactId])) return [];
        return Object.keys(root[contactId]);
    };

    /* ========== 当前选中角色 ========== */

    NS.getCurrentContactId = function () {
        try { return localStorage.getItem(CONTACT_KEY) || null; }
        catch (e) { return null; }
    };

    NS.setCurrentContactId = function (id) {
        if (id) return NS.rawSet(CONTACT_KEY, String(id));
        return NS.rawRemove(CONTACT_KEY);
    };

    /* ========== 旧 key 兼容读取 ==========
     * 文档要求 phoneData[contactId][appId] 统一管理，
     * 但现有项目是散装 key，所以每个 getter 做新旧双查：
     *   先查 phoneData[contactId][appId]，
     *   没有再查旧 key（localStorage 顶层 key）。
     * 这样重构期间新旧两套都能跑。
     */

    // 角色列表（全局）
    NS.getCharacters = function () {
        var v = NS.rawGet('ai_custom_characters', null);
        if (Array.isArray(v)) return v;
        return [];
    };

    NS.saveCharacters = function (list) {
        return _saveArray('ai_custom_characters', list);
    };

    // 我（玩家 profile）
    // 2026-12-18: 系统内置兔子/眼镜猫默认头像已彻底移除。
    // 新资料默认头像为空，由界面统一显示纯灰 #dedede；绝不随机分配任何动物、人物、Emoji 或网图。
    // 旧的兔子/猫预设头像仍可识别并仅清理这些系统内置值；用户上传头像与角色自定义头像原样保留。
    var RETIRED_AVATAR_HASHES = [
        "855:575332027:3708955492",
        "1271:2464494304:2778812715",
        "1271:3050287874:3216348523"
    ];
    function retiredAvatarHash(src) {
        var a = 2166136261, b = 0;
        for (var i = 0; i < src.length; i++) {
            var c = src.charCodeAt(i);
            a = Math.imul(a ^ c, 16777619) >>> 0;
            b = (Math.imul(b, 31) + c) >>> 0;
        }
        return src.length + ':' + a + ':' + b;
    }
    NS.isRetiredBuiltinAvatar = function (value) {
        var src = String(value == null ? '' : value).trim();
        if (!src) return false;
        if (/^data:image\/svg\+xml[;,]/i.test(src)) {
            if (RETIRED_AVATAR_HASHES.indexOf(retiredAvatarHash(src)) !== -1) return true;
            var decoded = src;
            try { decoded = decodeURIComponent(src); } catch (error) {}
            if (/viewBox\s*=\s*["']0 0 200 200["']/i.test(decoded) && (
                /<ellipse[^>]*cx\s*=\s*["']68\.75["']/i.test(decoded) ||
                /M44\s+68\s+L32\s+20\s+L76\s+44\s+Z/i.test(decoded) ||
                /M156\s+68\s+L168\s+20\s+L124\s+44\s+Z/i.test(decoded)
            )) return true;
        }
        if (/\/assets\/avatar-(?:bunny|cat|cat-dark)\.svg(?:[?#]|$)/i.test(src)) return true;
        try {
            var base = (typeof document !== 'undefined' && document.baseURI) ? document.baseURI : 'http://127.0.0.1/';
            var url = new URL(src, base);
            var baseUrl = new URL(base);
            if (url.origin === baseUrl.origin && /\/assets\/avatar-(?:bunny|cat|cat-dark)\.svg$/i.test(url.pathname)) return true;
        } catch (error) {}
        return false;
    };
    NS.getDefaultAvatarPresets = function () { return []; };
    NS.ensureDefaultMyAvatar = function () {
        var raw = null;
        try { raw = localStorage.getItem('myProfile'); } catch (error) {}
        if (raw == null) return {};
        var profile;
        try { profile = JSON.parse(raw); } catch (error) { return {}; }
        if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return {};
        if (NS.isRetiredBuiltinAvatar(profile.avatar)) {
            profile.avatar = '';
            if (!NS.rawSet('myProfile', profile)) {
                console.warn('[PhoneStorage] retired avatar cleanup could not be persisted');
            }
        }
        return profile;
    };
    NS.migrateRetiredBuiltinAvatars = function () {
        NS.ensureDefaultMyAvatar();
        var chars = NS.rawGet('ai_custom_characters', null);
        if (Array.isArray(chars)) {
            var charsChanged = false;
            chars.forEach(function (item) {
                if (item && typeof item === 'object' && !Array.isArray(item) && NS.isRetiredBuiltinAvatar(item.avatar)) {
                    item.avatar = '';
                    charsChanged = true;
                }
            });
            if (charsChanged) NS.rawSet('ai_custom_characters', chars);
        }
        var groups = NS.rawGet('phone_groups', null);
        if (Array.isArray(groups)) {
            var groupsChanged = false;
            groups.forEach(function (group) {
                if (group && typeof group === 'object' && !Array.isArray(group) && NS.isRetiredBuiltinAvatar(group.avatar)) {
                    group.avatar = '';
                    groupsChanged = true;
                }
            });
            if (groupsChanged) NS.rawSet('phone_groups', groups);
        }
    };
    NS.getMyProfile = function () {
        return NS.ensureDefaultMyAvatar();
    };

    NS.saveMyProfile = function (profile) {
        return _saveObject('myProfile', profile);
    };

    // 早期初始化：清理历史遗留的系统内置动物头像（仅清系统值，保留自定义头像），不自动分配新头像。
    try { NS.migrateRetiredBuiltinAvatars(); } catch (error) {
        console.warn('[PhoneStorage] retired avatar migration skipped', error);
    }

    // 世界书
    NS.getWorldbooks = function () {
        var v = NS.rawGet('phone_worldbooks', null);
        if (Array.isArray(v)) return v;
        return [];
    };

    NS.saveWorldbooks = function (list) {
        return _saveArray('phone_worldbooks', list);
    };

    // 群组（全局）
    NS.getGroups = function () {
        var v = NS.rawGet('phone_groups', null);
        if (Array.isArray(v)) return v;
        return [];
    };

    NS.saveGroups = function (list) {
        return _saveArray('phone_groups', list);
    };

    // 聊天记录（按角色）
    function _inspectChatPrimary(contactId) {
        try {
            var raw = localStorage.getItem('chat_history_' + contactId);
            if (raw === null) return { state: 'missing' };
            try {
                var parsed = JSON.parse(raw);
                return Array.isArray(parsed)
                    ? { state: 'ok', value: parsed, raw: raw }
                    : { state: 'corrupt' };
            } catch (err) {
                return { state: 'corrupt' };
            }
        } catch (err) {
            return { state: 'unavailable' };
        }
    }

    NS.getChatHistory = function (contactId) {
        var primary = _inspectChatPrimary(contactId);
        if (primary.state === 'ok') return primary.value;
        // Keep the legacy [] return contract, but never surface a stale duplicate
        // when the authoritative record is present, corrupt, or cannot be read.
        if (primary.state !== 'missing') return [];
        var root = NS._getRoot();
        var bucket = root[contactId];
        if (bucket && bucket.chat && Array.isArray(bucket.chat.history)) return bucket.chat.history;
        return [];
    };

    NS.saveChatHistory = function (contactId, list) {
        // Reject missing/invalid targets before constructing any storage key.
        if (typeof contactId !== 'string' || !contactId.trim()) return false;
        // Do not silently coerce invalid payloads to [], or overwrite broken data.
        if (!Array.isArray(list)) return false;
        var primary = _inspectChatPrimary(contactId);
        if (primary.state !== 'ok' && primary.state !== 'missing') return false;
        if (primary.state === 'missing') {
            // Legacy-only history is readable, but this synchronous facade cannot
            // prove recovery. Never migrate it or delete its original bytes.
            var legacyRead = NS.result && typeof NS.result.getChatHistory === 'function'
                ? NS.result.getChatHistory(contactId) : null;
            if (!legacyRead || legacyRead.ok ||
                !legacyRead.error || legacyRead.error.code !== 'NOT_FOUND') return false;
        }
        var key = 'chat_history_' + contactId;
        var expected;
        try { expected = JSON.stringify(list); } catch (err) { return false; }
        var saved = NS.rawSet(key, expected);
        if (!saved) return false;
        // A successful primary write is not permission to erase the legacy source.
        try {
            if (localStorage.getItem(key) !== expected) return false;
        } catch (err) {
            return false;
        }
        return true;
    };

    // 记忆（按角色）
    NS.getMemories = function (contactId) {
        var probe = _probeRaw('chat_memories_' + contactId);
        if (probe.state === 'ok' && Array.isArray(probe.parsed)) return probe.parsed;
        if (probe.state !== 'missing') return [];
        var root = NS._getRoot();
        var bucket = root[contactId];
        if (bucket && bucket.memories && Array.isArray(bucket.memories.items)) return bucket.memories.items;
        return [];
    };

    NS.saveMemories = function (contactId, list) {
        // A missing primary may be initialized; a malformed primary must not be overwritten.
        if (contactId == null || !String(contactId).trim() || !Array.isArray(list)) return false;
        var key = 'chat_memories_' + contactId;
        try {
            var oldBytes = localStorage.getItem(key);
            if (oldBytes !== null && !Array.isArray(JSON.parse(oldBytes))) {
                emitStorageFailure(key, 'CorruptPrimary');
                return false;
            }
        } catch (error) {
            emitStorageFailure(key, error && error.name === 'SyntaxError' ? 'CorruptPrimary' : 'PrimaryUnavailable');
            return false;
        }
        var serialized;
        try { serialized = JSON.stringify(list); } catch (error) { return false; }
        if (!NS.rawSet(key, serialized)) return false;
        // Silent drops and storage-shim success must not authorize deleting a legacy duplicate.
        try {
            if (localStorage.getItem(key) !== serialized) {
                emitStorageFailure(key, 'WriteNotPersisted');
                return false;
            }
        } catch (error) {
            emitStorageFailure(key, 'ReadbackUnavailable');
            return false;
        }
        cleanupLegacyMemories(contactId);
        return true;
    };

    function cleanupLegacyMemories(contactId) {
        var root = NS._getRoot();
        var bucket = root[contactId];
        if (bucket && bucket.memories != null) {
            delete bucket.memories;
            if (!Object.keys(bucket).length) delete root[contactId];
            NS.rawSet(PHONE_DATA_KEY, root);
        }
    }

    // Serialize only synchronous storage work. IndexedDB readwrite transactions
    // also order tabs where Web Locks is missing. No user data goes into IDB.
    function summaryExclusive(id, scope, operation) {
        var name = 'maomao:memory-summary:' + JSON.stringify([scope && scope.accountId, String(id)]);
        function run() {
            if (!global.indexedDB) return locks ? operation() : false;
            return new Promise(function (resolve) {
                var open = global.indexedDB.open('maomao-summary-guard-v1', 1);
                var stopped = false;
                var timer = setTimeout(function () { stopped = true; resolve(false); }, 5000);
                function done(ok) { clearTimeout(timer); stopped = true; resolve(ok); }
                open.onupgradeneeded = function () { open.result.createObjectStore('guard'); };
                open.onerror = open.onblocked = function () { done(false); };
                open.onsuccess = function () {
                    var db = open.result;
                    db.onversionchange = function () { try { db.close(); } catch (_) {} };
                    try {
                        if (stopped) return;
                        var tx = db.transaction('guard', 'readwrite');
                        tx.onabort = function () { done(false); };
                        tx.objectStore('guard').get(name).onsuccess = function () {
                            if (stopped) return;
                            try { done(operation()); } catch (_) { done(false); }
                        };
                    } catch (_) { done(false); }
                    finally { try { db.close(); } catch (_) {} }
                };
            });
        }
        var locks = global.navigator && global.navigator.locks;
        if (!locks || typeof locks.request !== 'function') { locks = null; return run(); }
        return locks.request(name, run);
    }

    function summaryActive(scope, accountId) {
        var meta = global.document?.querySelector?.('meta[name="mao-account-id"]');
        return global.__MAO_ACCOUNT_SCOPE__ === scope &&
            (!scope || (scope.ready === true && scope.accountId === accountId)) &&
            (!meta || (scope && meta.content === accountId));
    }

    // A closed tab cannot run catch/finally. Only undo an incomplete batch
    // whose values still match its exact before/after images, in reverse order.
    NS.recoverMemorySummary = async function (id) {
        var scope = global.__MAO_ACCOUNT_SCOPE__, accountId = scope && scope.accountId;
        var pending = 'chat_summary_pending_v1_' + id;
        try {
            if (!summaryActive(scope, accountId)) return false;
            if (localStorage.getItem(pending) === null) return true;
            return await summaryExclusive(id, scope, function () {
                if (!summaryActive(scope, accountId)) return false;
                var raw = localStorage.getItem(pending);
                if (raw === null) return true;
                var rows = JSON.parse(raw);
                var keys = ['chat_memories_' + id, 'chat_summary_processed_' + id, 'chat_last_summary_' + id];
                if (!Array.isArray(rows) || rows.length !== 3) return false;
                var complete = true;
                for (var i = 0; i < keys.length; i++) {
                    var pair = rows[i], current = localStorage.getItem(keys[i]);
                    if (!Array.isArray(pair) || pair.length !== 2 ||
                        !pair.every(function (v) { return v === null || typeof v === 'string'; }) ||
                        (current !== pair[0] && current !== pair[1])) return false;
                    if (current !== pair[1]) complete = false;
                }
                if (!complete) {
                    for (var j = keys.length - 1; j >= 0; j--) {
                        var key = keys[j], old = rows[j][0];
                        if (!summaryActive(scope, accountId)) return false;
                        if (localStorage.getItem(key) === old) continue;
                        if (localStorage.getItem(key) !== rows[j][1]) return false;
                        if (old === null) localStorage.removeItem(key);
                        else localStorage.setItem(key, old);
                        if (localStorage.getItem(key) !== old) return false;
                    }
                }
                if (!summaryActive(scope, accountId) || localStorage.getItem(pending) !== raw) return false;
                localStorage.removeItem(pending);
                return localStorage.getItem(pending) === null;
            });
        } catch (_) { return false; }
    };

    // Capture the request's inputs before waiting on the model. Both summary
    // entry points serialize only the short commit, never the network call.
    NS.beginMemorySummary = function (contactId) {
        if (contactId == null || !String(contactId).trim()) return null;
        var scope = global.__MAO_ACCOUNT_SCOPE__;
        var accountId = scope && scope.accountId;
        var memories = 'chat_memories_' + contactId;
        var cursor = 'chat_summary_processed_' + contactId;
        var last = 'chat_last_summary_' + contactId;
        var history = 'chat_history_' + contactId;
        var pending = 'chat_summary_pending_v1_' + contactId;
        var before = new Map();
        try {
            if (!summaryActive(scope, accountId) || localStorage.getItem(pending) !== null) return null;
            [pending, memories, cursor, last, history, archiveKey(contactId)].forEach(function (key) {
                before.set(key, localStorage.getItem(key));
            });
            if (before.get(memories) === null || before.get(history) === null) {
                before.set(PHONE_DATA_KEY, localStorage.getItem(PHONE_DATA_KEY));
            }
            if (before.get(memories) !== null && !Array.isArray(JSON.parse(before.get(memories)))) return null;
        } catch (_) { return null; }

        function active() {
            return summaryActive(scope, accountId);
        }
        if (!active()) return null;
        return async function commitSummary(list, end, now) {
            if ((list !== null && !Array.isArray(list)) || !Number.isSafeInteger(now) ||
                (end !== null && (!Number.isSafeInteger(end) || end < 0))) return false;
            function commit() {
                if (!active()) return false;
                for (var pair of before) {
                    if (localStorage.getItem(pair[0]) !== pair[1]) return false;
                }
                var writes = new Map();
                if (list !== null) writes.set(memories, JSON.stringify(list));
                if (end !== null) writes.set(cursor, String(end));
                writes.set(last, String(now));
                var journal = JSON.stringify([memories, cursor, last].map(function (key) {
                    return [before.get(key), writes.has(key) ? writes.get(key) : before.get(key)];
                }));
                var attempted = [];
                try {
                    localStorage.setItem(pending, journal);
                    if (localStorage.getItem(pending) !== journal) throw new Error('JournalNotPersisted');
                    for (var entry of writes) {
                        var key = entry[0], value = entry[1];
                        if (value === before.get(key)) continue;
                        if (!active() || localStorage.getItem(key) !== before.get(key)) throw new Error('Conflict');
                        attempted.push(key);
                        if (!NS.rawSet(key, value) || localStorage.getItem(key) !== value) throw new Error('WriteNotPersisted');
                    }
                } catch (_) {
                    // Never undo a different writer's value or cross into a new scope.
                    var uncertain = false;
                    while (attempted.length) {
                        var changed = attempted.pop();
                        try {
                            if (!active()) { uncertain = true; break; }
                            var current = localStorage.getItem(changed);
                            if (current === before.get(changed)) continue;
                            if (current !== writes.get(changed)) { uncertain = true; continue; }
                            if (before.get(changed) === null) localStorage.removeItem(changed);
                            else localStorage.setItem(changed, before.get(changed));
                            if (localStorage.getItem(changed) !== before.get(changed)) uncertain = true;
                        } catch (_) { uncertain = true; }
                    }
                    try {
                        if (!uncertain && active() && localStorage.getItem(pending) === journal) localStorage.removeItem(pending);
                    } catch (_) { uncertain = true; }
                    emitStorageFailure(memories, uncertain ? 'RollbackUnverified' : 'SummaryNotSaved');
                    return false;
                }
                if (!active() || localStorage.getItem(pending) !== journal) return false;
                try { localStorage.removeItem(pending); } catch (_) { /* recover verifies completed batches */ }
                // Legacy data must stay available until all writes were verified.
                if (list !== null) cleanupLegacyMemories(contactId);
                return true;
            }
            try {
                return await summaryExclusive(contactId, scope, commit);
            } catch (_) { return false; }
        };
    };

    NS.deleteMemoryEntry = function (contactId, expected) {
        if (!contactId || !expected) return false;
        var list = NS.getMemories(contactId);
        var snapshot = JSON.stringify(expected);
        var index = list.findIndex(function (entry) { return JSON.stringify(entry) === snapshot; });
        if (index < 0) return false;
        list.splice(index, 1);
        return NS.saveMemories(contactId, list);
    };

    function archiveKey(contactId) { return 'chat_memory_archive_v1_' + contactId; }

    NS.getMemoryArchive = function (contactId) {
        var state = NS.rawGet(archiveKey(contactId), null);
        return state && Array.isArray(state.hidden) ? state : { revision: '', hidden: [] };
    };

    function archiveEntries(history) {
        var occurrences = new Map();
        return history.map(function (message, index) {
            var m = message || {};
            var identity = m.mid ?? m.id ?? m.messageId;
            if (identity == null) {
                var text = String(m.text || m.content || m.desc || '');
                var hash = 2166136261;
                for (var i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
                identity = JSON.stringify([m.time || m.timestamp || 0, m.role, text.length, hash >>> 0]);
                identity = 'legacy:' + identity;
            } else {
                identity = 'id:' + identity;
            }
            var occurrence = (occurrences.get(identity) || 0) + 1;
            occurrences.set(identity, occurrence);
            return { key: identity + ':' + occurrence, index: index, message: message };
        });
    }

    NS.getMemoryArchiveEntries = function (contactId, history) {
        if (!contactId) return [];
        var hidden = new Set(NS.getMemoryArchive(contactId).hidden);
        return archiveEntries(history || NS.getChatHistory(contactId)).filter(function (entry) {
            var m = entry.message;
            return !hidden.has(entry.key) && !(m && m.mode === 'date' && m.dateStoryMemoryScope === 'story-only');
        });
    };

    NS.hideMemoryArchiveEntry = function (contactId, entryKey) {
        if (!contactId || !entryKey) return false;
        var state = NS.getMemoryArchive(contactId);
        if (state.hidden.includes(entryKey)) return true;
        state.hidden.push(entryKey);
        state.revision = newArchiveRevision();
        return NS.rawSet(archiveKey(contactId), state);
    };

    function newArchiveRevision() { return Date.now().toString(36) + Math.random().toString(36).slice(2); }

    // Narrow history-only clear for delete-conversation / dismiss-group /
    // repository remove: removes ONLY chat_history_<id> and the
    // phone_data_v2 bucket.chat legacy copy (anti-resurrection).
    // Memories (chat_memories_<id> + bucket.memories), summary cursors
    // (chat_summary_pending/last/processed) and the memory archive are
    // deliberately preserved; clearing those requires the explicit
    // clearConversationMemory path whose confirm copy names memory.
    // Atomic with rollback + readback verification; a corrupt root or
    // malformed bucket fails closed and preserves every byte.
    NS.clearConversationHistory = function (contactId) {
        if (contactId == null || String(contactId).trim() === '') return false;
        var historyKey = 'chat_history_' + contactId;
        for (var attempt = 0; attempt < 3; attempt++) {
            var changes = new Map();
            var before = new Map();
            var applied = [];
            var rootRaw;
            try {
                rootRaw = localStorage.getItem(PHONE_DATA_KEY);
                var root = rootRaw == null ? {} : JSON.parse(rootRaw);
                if (!root || typeof root !== 'object' || Array.isArray(root)) return false;
                var bucket = Object.hasOwn(root, contactId) ? root[contactId] : null;
                if (bucket != null && !_isPlainObject(bucket)) return false;
                if (bucket && Object.prototype.hasOwnProperty.call(bucket, 'chat')) {
                    delete bucket.chat;
                    if (!Object.keys(bucket).length) delete root[contactId];
                    changes.set(PHONE_DATA_KEY, JSON.stringify(root));
                }
                changes.set(historyKey, null);
                changes.forEach(function (_, key) { before.set(key, localStorage.getItem(key)); });
                // Re-check the root snapshot: a concurrent bucket landing
                // since our read must be re-merged, not erased.
                if (changes.has(PHONE_DATA_KEY) &&
                    localStorage.getItem(PHONE_DATA_KEY) !== rootRaw) continue;
            } catch (error) {
                return false;
            }
            try {
                changes.forEach(function (value, key) {
                    if (before.get(key) === value) return;
                    if (value === null) localStorage.removeItem(key);
                    else localStorage.setItem(key, value);
                    applied.push(key);
                    if (localStorage.getItem(key) !== value) throw new Error('Storage did not apply the change');
                });
                return true;
            } catch (error) {
                var rollbackFailed = false;
                while (applied.length) {
                    var key = applied.pop();
                    var original = before.get(key);
                    try {
                        if (original === null) localStorage.removeItem(key);
                        else localStorage.setItem(key, original);
                        if (localStorage.getItem(key) !== original) rollbackFailed = true;
                    } catch (rollbackError) {
                        rollbackFailed = true;
                    }
                }
                if (rollbackFailed) {
                    console.warn('[PhoneStorage] Conversation history rollback failed');
                    emitStorageFailure(historyKey, 'RollbackUnverified');
                }
                return false;
            }
        }
        emitStorageFailure(PHONE_DATA_KEY, 'Conflict');
        return false;
    };

    // Clear primary keys and their legacy fallback as a single synchronous operation.
    // Restore already-written keys if a later localStorage call fails.
    // Scope: memories + summary cursors + archive hidden (+ chat when
    // includeChat). Only call from paths whose confirm copy explicitly
    // names clearing memory; delete/dismiss use clearConversationHistory.
    NS.clearConversationMemory = function (contactId, includeChat) {
        if (contactId == null || String(contactId).trim() === '') return false;
        var changes = new Map();
        var before = new Map();
        var applied = [];
        try {
            var raw = localStorage.getItem(PHONE_DATA_KEY);
            var root = raw == null ? {} : JSON.parse(raw);
            if (!root || typeof root !== 'object' || Array.isArray(root)) return false;
            var bucket = Object.hasOwn(root, contactId) ? root[contactId] : null;
            if (bucket != null && !_isPlainObject(bucket)) return false;
            if (bucket) {
                delete bucket.memories;
                if (includeChat) delete bucket.chat;
                if (!Object.keys(bucket).length) delete root[contactId];
                changes.set(PHONE_DATA_KEY, JSON.stringify(root));
            }
            changes.set('chat_memories_' + contactId, null);
            if (includeChat) changes.set('chat_history_' + contactId, null);
            changes.set('chat_summary_pending_v1_' + contactId, null);
            changes.set('chat_last_summary_' + contactId, null);
            var history = includeChat ? [] : NS.getChatHistory(contactId);
            changes.set('chat_summary_processed_' + contactId, includeChat ? null : String(history.length));
            changes.set(archiveKey(contactId), JSON.stringify({
                revision: newArchiveRevision(),
                hidden: archiveEntries(history).map(function (entry) { return entry.key; })
            }));
            changes.forEach(function (_, key) { before.set(key, localStorage.getItem(key)); });
            changes.forEach(function (value, key) {
                if (before.get(key) === value) return;
                if (value === null) localStorage.removeItem(key);
                else localStorage.setItem(key, value);
                applied.push(key);
                if (localStorage.getItem(key) !== value) throw new Error('Storage did not apply the change');
            });
            return true;
        } catch (error) {
            var rollbackFailed = false;
            while (applied.length) {
                var key = applied.pop();
                var original = before.get(key);
                try {
                    if (original === null) localStorage.removeItem(key);
                    else localStorage.setItem(key, original);
                    if (localStorage.getItem(key) !== original) rollbackFailed = true;
                } catch (rollbackError) {
                    rollbackFailed = true;
                }
            }
            if (rollbackFailed) {
                console.warn('[PhoneStorage] Conversation memory rollback failed');
                emitStorageFailure('chat_history_' + contactId, 'RollbackUnverified');
            }
            return false;
        }
    };

    /* ========== 本地空间整理 ========== */

    // 删除 phone_data_v2 中与旧 key 完全相同的聊天/记忆副本。
    // 只有确认另一份副本存在且内容完全一致时才删除，不碰角色头像、世界书、其他应用数据。
    NS.compactDuplicateData = function () {
        var root = NS._getRoot();
        var changed = false;
        Object.keys(root).forEach(function (contactId) {
            var bucket = root[contactId];
            if (!bucket || typeof bucket !== 'object') return;

            var legacyHistory = NS.rawGet('chat_history_' + contactId, null);
            if (Array.isArray(legacyHistory) && bucket.chat &&
                Array.isArray(bucket.chat.history) &&
                JSON.stringify(legacyHistory) === JSON.stringify(bucket.chat.history)) {
                delete bucket.chat;
                changed = true;
            }

            var legacyMemories = NS.rawGet('chat_memories_' + contactId, null);
            if (Array.isArray(legacyMemories) && bucket.memories &&
                Array.isArray(bucket.memories.items) &&
                JSON.stringify(legacyMemories) === JSON.stringify(bucket.memories.items)) {
                delete bucket.memories;
                changed = true;
            }

            if (!Object.keys(bucket).length) delete root[contactId];
        });

        if (changed) {
            var ok = NS.rawSet(PHONE_DATA_KEY, root);
            if (!ok) {
                console.warn('[PhoneStorage] duplicate-data compaction could not be saved');
                return false;
            }
        }
        return changed;
    };

    // 统计 localStorage 当前占用，方便设置页后续展示；只计算 UTF-16 粗略字节数。
    NS.getLocalStorageUsage = function () {
        var total = 0;
        var entries = [];
        try {
            for (var i = 0; i < localStorage.length; i++) {
                var key = localStorage.key(i);
                var value = key == null ? '' : (localStorage.getItem(key) || '');
                var bytes = ((key || '').length + value.length) * 2;
                total += bytes;
                entries.push({ key: key, bytes: bytes });
            }
        } catch (error) {}
        entries.sort(function (a, b) { return b.bytes - a.bytes; });
        return { usedBytes: total, entries: entries };
    };

    // 动态（moments）
    NS.getMoments = function () {
        var v = NS.rawGet('moments', null);
        if (Array.isArray(v)) return v;
        return [];
    };

    NS.saveMoments = function (list) {
        return _saveArray('moments', list);
    };

    // 动态通知
    NS.getMomentsNotifications = function () {
        var v = NS.rawGet('moments_notifications', null);
        if (Array.isArray(v)) return v;
        return [];
    };

    NS.saveMomentsNotifications = function (list) {
        return _saveArray('moments_notifications', list);
    };

    NS.pushMomentsNotification = function (entry) {
        if (!_isPlainObject(entry)) return false;
        var probe = _probeRaw('moments_notifications');
        if (probe.state !== 'missing' &&
            !(probe.state === 'ok' && Array.isArray(probe.parsed))) return false;
        var arr = probe.state === 'ok' ? probe.parsed : [];
        arr.unshift(entry);
        while (arr.length > 100) arr.pop();
        return NS.saveMomentsNotifications(arr);
    };

    // 论坛通知
    NS.getForumNotifications = function () {
        var v = NS.rawGet('forum_notifications', null);
        if (Array.isArray(v)) return v;
        return [];
    };

    NS.saveForumNotifications = function (list) {
        return _saveArray('forum_notifications', list);
    };

    // 财务记录（钱包）
    NS.getFinanceRecords = function () {
        var v = NS.rawGet('finance_records', null);
        if (Array.isArray(v)) return v;
        return [];
    };

    NS.saveFinanceRecords = function (list) {
        return _saveArray('finance_records', list);
    };

    // API 配置
    // A selected profile is the authoritative transport identity. Never borrow
    // a stale mirror's credential/model when the active id disappeared.
    NS.resolveActiveApiConfig = function (storage) {
        var store=storage||global.localStorage;
        var unavailable=function(){return {apiKey:'',configurationError:'API_PROFILE_SELECTION_REQUIRED'};};
        var obj=function(v){return v&&typeof v==='object'&&!Array.isArray(v);};
        try {
            var mirrorRaw=store.getItem('api_settings'),listRaw=store.getItem('api_profiles_v1');
            var mirror=mirrorRaw==null?{}:JSON.parse(mirrorRaw);
            if(listRaw==null)return obj(mirror)?mirror:unavailable();
            var rows=JSON.parse(listRaw),id=String(store.getItem('api_active_profile')||'');
            if(!Array.isArray(rows)||!rows.length||!id||!rows.every(function(r){return obj(r)&&r.id!=null&&String(r.id).trim();})||new Set(rows.map(function(r){return String(r.id);})).size!==rows.length)return unavailable();
            var active=rows.find(function(r){return String(r.id)===id;});
            if(!active)return unavailable();
            if(typeof active.apiKey!=='string'||typeof active.baseUrl!=='string'||typeof active.model!=='string'||(active.apiKey.trim()&&(!/^https?:\/\//i.test(active.baseUrl.trim())||!active.model.trim())))return unavailable();
            // Old mirror-only optional settings (e.g. image preferences) are
            // retained only when the transport identity is demonstrably the same.
            var norm=function(v){return String(v==null?'':v).trim();};
            var same=obj(mirror)&&(String(mirror.id)===id||((mirror.id==null||mirror.id==='')&&rows.length===1))&&['apiKey','baseUrl','model'].every(function(k){return norm(mirror[k])===norm(active[k]);});
            return Object.assign({},same?mirror:{},active,{apiKey:norm(active.apiKey),baseUrl:norm(active.baseUrl),model:norm(active.model)});
        } catch (_) {return unavailable();}
    };
    NS.getApiConfig = function () { return NS.resolveActiveApiConfig(); };

    NS.saveApiConfig = function (cfg) {
        return _saveObject('api_settings', cfg);
    };

    // ===== API 多方案（profiles）=====
    // 结构：api_profiles_v1 = [{id, name, provider, baseUrl, apiKey, model, temperature,
    //                          maxTokens, topP, prompt, createdAt, updatedAt }]
    //       api_active_profile = 激活方案 id
    //       api_settings = 激活方案的镜像（由 settings.js 双写维护）——
    //       chat-detail / forum / memory 等全站读取方继续直接读镜像，零改动兼容。
    NS.getApiProfiles = function () {
        var v = NS.rawGet('api_profiles_v1', null);
        return Array.isArray(v) ? v : [];
    };

    NS.saveApiProfiles = function (list) {
        return _saveArray('api_profiles_v1', list);
    };

    NS.getActiveProfileId = function () {
        var v = NS.rawGet('api_active_profile', '');
        return v ? String(v) : '';
    };

    NS.setActiveProfileId = function (id) {
        if (id) return NS.rawSet('api_active_profile', String(id));
        return NS.rawRemove('api_active_profile');
    };

    // API 调用日志
    NS.getApiLogs = function () {
        var v = NS.rawGet('api_call_logs', null);
        if (Array.isArray(v)) return v;
        return [];
    };

    NS.pushApiLog = function (entry) {
        if (!_isPlainObject(entry)) return false;
        var probe = _probeRaw('api_call_logs');
        if (probe.state !== 'missing' &&
            !(probe.state === 'ok' && Array.isArray(probe.parsed))) return false;
        var logs = probe.state === 'ok' ? probe.parsed : [];
        // 统一补齐展示所需字段，避免写入方遗漏导致时间/耗时显示异常
        if (entry.time == null) entry.time = Date.now();
        if (entry.duration == null) entry.duration = 0;
        logs.unshift(entry);
        while (logs.length > 50) logs.pop();
        return _saveArray('api_call_logs', logs);
    };

    /* ============================================================
     * Result 协议：对现有 getter/setter 的显式状态封装
     *
     * 目标：
     *   - 读路径区分三态：NOT_FOUND / CORRUPT_DATA / ok
     *   - 写路径带回 QUOTA_EXCEEDED / DB_UNAVAILABLE 等真实结果
     *   - 原有 rawSet/saveCharacters/getCharacters 等签名与返回值不变，
     *     旧页面零改动即可继续工作
     * ============================================================ */

    NS.result = (function () {

        /* ---------- 错误码集合 ---------- */
        var ERR = {
            NOT_FOUND:       'NOT_FOUND',
            CORRUPT_DATA:    'CORRUPT_DATA',
            QUOTA_EXCEEDED:  'QUOTA_EXCEEDED',
            DB_BLOCKED:      'DB_BLOCKED',
            DB_UNAVAILABLE:  'DB_UNAVAILABLE',
            CONFLICT:        'CONFLICT',
            VALIDATION_FAILED:'VALIDATION_FAILED',
            BACKUP_VERIFICATION_REQUIRED:'BACKUP_VERIFICATION_REQUIRED'
        };

        /* ---------- 构造函数 ---------- */
        function okResult(value, meta) {
            return { ok: true, value: value, meta: meta || {} };
        }
        function failResult(code, message, retryable, extra) {
            var r = {
                ok: false,
                error: {
                    code: code,
                    message: message || code,
                    retryable: !!retryable
                }
            };
            if (extra) r.meta = extra;
            return r;
        }

        /* ---------- 私有：带状态的原始读取 ----------
         * 返回 { state, raw, parsed, error, key }
         *   state: 'missing' | 'unavailable' | 'corrupt' | 'ok'
         */
        function _probe(key) {
            var result = { key: key, state: 'missing', raw: null, parsed: null, error: null };
            try {
                var raw = localStorage.getItem(key);
                if (raw == null) { result.state = 'missing'; return result; }
                try {
                    result.parsed = JSON.parse(raw);
                    result.raw = raw;
                    result.state = 'ok';
                } catch (pe) {
                    result.raw = raw;
                    result.state = 'corrupt';
                    result.error = pe;
                }
            } catch (le) {
                result.state = 'unavailable';
                result.error = le;
            }
            return result;
        }

        /* ---------- 私有：写入，捕获配额 ---------- */
        function _write(key, value) {
            try {
                var serialized = typeof value === 'string' ? value : JSON.stringify(value);
                if (typeof serialized !== 'string') {
                    return { state: 'error', error: new Error('value is not serializable') };
                }
                localStorage.setItem(key, serialized);
                if (localStorage.getItem(key) !== serialized) {
                    emitStorageFailure(key, 'WriteNotPersisted');
                    return { state: 'error', error: new Error('write could not be verified') };
                }
                return { state: 'ok' };
            } catch (e) {
                var name = (e && e.name) || '';
                if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
                    name === 'QUOTA_EXCEEDED_ERR') {
                    return { state: 'quota', error: e };
                }
                return { state: 'error', error: e };
            }
        }

        function _remove(key) {
            try {
                localStorage.removeItem(key);
                if (localStorage.getItem(key) !== null) {
                    emitStorageFailure(key, 'RemoveNotPersisted');
                    return { state: 'error', error: new Error('removal could not be verified') };
                }
                return { state: 'ok' };
            } catch (e) { return { state: 'error', error: e }; }
        }

        /* ---------- 私有：把 probe 结果映射为最终 Result ---------- */
        function _probeToResult(probe, expectedShape) {
            expectedShape = expectedShape || 'any';
            if (probe.state === 'missing') {
                return failResult(ERR.NOT_FOUND, 'key not found: ' + probe.key, false);
            }
            if (probe.state === 'unavailable') {
                return failResult(ERR.DB_UNAVAILABLE,
                    'localStorage unavailable: ' + (probe.error && probe.error.message || probe.key), true);
            }
            if (probe.state === 'corrupt') {
                return failResult(ERR.CORRUPT_DATA,
                    'JSON parse failed: ' + probe.key, false, { raw: probe.raw });
            }
            // state === 'ok'，再检查形状
            if (expectedShape === 'array' && !Array.isArray(probe.parsed)) {
                return failResult(ERR.CORRUPT_DATA,
                    'expected array, got ' + typeof probe.parsed + ': ' + probe.key, false,
                    { raw: probe.raw });
            }
            if (expectedShape === 'object' &&
                (probe.parsed == null || typeof probe.parsed !== 'object' || Array.isArray(probe.parsed))) {
                return failResult(ERR.CORRUPT_DATA,
                    'expected object, got ' + typeof probe.parsed + ': ' + probe.key, false,
                    { raw: probe.raw });
            }
            return okResult(probe.parsed, { found: true, source: probe.key });
        }

        function _writeToResult(writeOutcome, key) {
            if (writeOutcome.state === 'ok') {
                return okResult(true, { written: key });
            }
            if (writeOutcome.state === 'quota') {
                return failResult(ERR.QUOTA_EXCEEDED,
                    'localStorage quota exceeded on ' + key, false);
            }
            // error 或 unavailable 都归 DB_UNAVAILABLE
            return failResult(ERR.DB_UNAVAILABLE,
                'localStorage write failed on ' + key + ': ' +
                (writeOutcome.error && writeOutcome.error.message || 'unknown'),
                true);
        }

        /* ============================================================
         * 暴露方法
         * ============================================================ */
        var R = {};
        R.ERR = ERR;  // 便于外部对照错误码

        /* ---------- 原始读写 ---------- */

        // rawGet: 返回结果对象，不再返回 fallback 或原始字符串
        R.rawGet = function (key, expectedShape) {
            var probe = _probe(key);
            if (expectedShape === 'string' &&
                (probe.state === 'ok' || probe.state === 'corrupt')) {
                return okResult(probe.raw, { found: true, source: key });
            }
            return _probeToResult(probe, expectedShape);
        };

        R.rawSet = function (key, value) {
            var out = _write(key, value);
            return _writeToResult(out, key);
        };

        R.rawRemove = function (key) {
            var out = _remove(key);
            if (out.state === 'ok') return okResult(true, { removed: key });
            return failResult(ERR.DB_UNAVAILABLE,
                'localStorage remove failed on ' + key, true);
        };

        /* ---------- phone_data_v2 根 ---------- */

        function _probeRoot() { return _probe(NS._PHONE_DATA_KEY || 'phone_data_v2'); }

        // getRoot —— 三态
        R.getRoot = function () {
            // 需要先知道 PHONE_DATA_KEY 的值，它在 NS 闭包里
            // 用 NS._getRoot() 间接读取是可以的，但要先 probe
            // 因为闭包外拿不到 PHONE_DATA_KEY 常量，所以用 _probe 里动态查找
            var probe = _probe('phone_data_v2');
            var r = _probeToResult(probe, 'object');
            // 如果 NOT_FOUND，value 给 {} 方便调用方，meta 里仍然标记 found:false
            if (!r.ok && r.error.code === ERR.NOT_FOUND) {
                return okResult({}, { found: false, source: 'phone_data_v2' });
            }
            return r;
        };

        // setRoot: never replace a corrupt root, never coerce invalid input.
        R.setRoot = function (root) {
            if (!_isPlainObject(root)) {
                return failResult(ERR.VALIDATION_FAILED, 'phone_data_v2 root must be an object', false);
            }
            var before = _probe('phone_data_v2');
            if (before.state === 'unavailable') return _probeToResult(before);
            if (before.state === 'corrupt' ||
                (before.state === 'ok' && !_isPlainObject(before.parsed))) {
                return failResult(ERR.CORRUPT_DATA, 'phone_data_v2 corrupt; preserved', false);
            }
            return R.rawSet('phone_data_v2', root);
        };

        /* ---------- 角色 App 层级 ---------- */

        // getData —— 重现 getData 的双查逻辑，但给结果对象
        R.getData = function (contactId, appId) {
            // 先查 phone_data_v2
            var rootRes = R.getRoot();
            var bucket;
            if (rootRes.ok && rootRes.value) bucket = rootRes.value[contactId];

            if (appId === 'chat') {
                var hist = _probe('chat_history_' + contactId);
                // Only an absent primary permits the legacy v2 fallback. A readable
                // but non-array primary, or an unavailable read, must fail closed.
                if (hist.state === 'ok' && Array.isArray(hist.parsed)) {
                    return okResult({ history: hist.parsed },
                        { found: true, source: 'chat_history_' + contactId });
                }
                if (hist.state === 'unavailable') {
                    return failResult(ERR.DB_UNAVAILABLE, 'chat history unavailable', true);
                }
                if (hist.state !== 'missing') {
                    return failResult(ERR.CORRUPT_DATA,
                        'chat history primary is not a valid array', false);
                }
                if (!rootRes.ok) return rootRes;
                if (bucket && bucket.chat != null) {
                    if (!Array.isArray(bucket.chat.history)) {
                        return failResult(ERR.CORRUPT_DATA, 'legacy chat history is not an array', false);
                    }
                    return okResult(bucket.chat, { found: true, source: 'phone_data_v2' });
                }
                return failResult(ERR.NOT_FOUND, 'chat data not found for ' + contactId, false);
            }
            if (appId === 'memories') {
                var mem = _probe('chat_memories_' + contactId);
                if (mem.state === 'ok' && Array.isArray(mem.parsed)) {
                    return okResult({ items: mem.parsed },
                        { found: true, source: 'chat_memories_' + contactId });
                }
                if (mem.state === 'unavailable') {
                    return failResult(ERR.DB_UNAVAILABLE, 'memories unavailable', true);
                }
                if (mem.state !== 'missing') {
                    return failResult(ERR.CORRUPT_DATA,
                        'chat_memories_' + contactId + ' corrupt', false, { raw: mem.raw });
                }
                if (!rootRes.ok) return rootRes;
                if (bucket != null && !_isPlainObject(bucket)) {
                    return failResult(ERR.CORRUPT_DATA, 'legacy bucket corrupt', false);
                }
                if (bucket && bucket.memories != null) {
                    if (!_isPlainObject(bucket.memories) || !Array.isArray(bucket.memories.items)) {
                        return failResult(ERR.CORRUPT_DATA, 'legacy memories corrupt', false);
                    }
                    return okResult(bucket.memories, { found: true, source: 'phone_data_v2' });
                }
                return failResult(ERR.NOT_FOUND, 'memories data not found for ' + contactId, false);
            }

            if (!rootRes.ok) return rootRes;
            if (bucket != null && !_isPlainObject(bucket)) {
                return failResult(ERR.CORRUPT_DATA, 'legacy bucket corrupt', false);
            }
            if (bucket && bucket[appId] != null) {
                return okResult(bucket[appId],
                    { found: true, source: 'phone_data_v2' });
            }
            return failResult(ERR.NOT_FOUND, appId + ' not found for ' + contactId, false);
        };

        // setData/deleteData: merge one bucket into the freshest root.
        // If another tab changed the root between probe and write, re-merge
        // instead of overwriting its buckets with a stale whole-root copy.
        function _mutateRootResult(contactId, appId, apply) {
            if (contactId == null || !String(contactId).trim() ||
                appId == null || !String(appId).trim() ||
                contactId === '__proto__' || appId === '__proto__') {
                return failResult(ERR.VALIDATION_FAILED, 'contactId and appId are required', false);
            }
            for (var attempt = 0; attempt < 3; attempt++) {
                // Single probe: root and beforeRaw come from the SAME read.
                // (Previously getRoot() then a second probe for beforeRaw:
                // a concurrent bucket landing between the two reads made
                // beforeRaw the new root while root stayed the old snapshot,
                // so the stale whole root was written back and the
                // concurrent bucket was erased with an ok result.)
                var probe = _probe('phone_data_v2');
                if (probe.state === 'unavailable') return _probeToResult(probe);
                if (probe.state === 'corrupt' ||
                    (probe.state === 'ok' && !_isPlainObject(probe.parsed))) {
                    return failResult(ERR.CORRUPT_DATA, 'phone_data_v2 corrupt; preserved', false);
                }
                var root = probe.state === 'ok' ? probe.parsed : {};
                var bucket = Object.prototype.hasOwnProperty.call(root, contactId) ? root[contactId] : null;
                if (bucket != null && !_isPlainObject(bucket)) {
                    return failResult(ERR.CORRUPT_DATA, 'legacy bucket corrupt; preserved', false);
                }
                if (!apply(root, bucket)) return okResult(true, { deleted: false });
                var latest = _probe('phone_data_v2');
                if (latest.state !== probe.state || latest.raw !== probe.raw) continue;
                return R.rawSet('phone_data_v2', root);
            }
            return failResult(ERR.CONFLICT, 'phone_data_v2 changed repeatedly; retry', true);
        }

        R.setData = function (contactId, appId, value) {
            if (value === undefined) {
                return failResult(ERR.VALIDATION_FAILED, 'value is required', false);
            }
            try {
                if (typeof JSON.stringify(value) !== 'string') {
                    return failResult(ERR.VALIDATION_FAILED, 'value is not serializable', false);
                }
            } catch (e) {
                return failResult(ERR.VALIDATION_FAILED, 'value is not serializable', false);
            }
            return _mutateRootResult(contactId, appId, function (root, bucket) {
                if (!bucket) { bucket = {}; root[contactId] = bucket; }
                bucket[appId] = value;
                return true;
            });
        };

        R.deleteData = function (contactId, appId) {
            return _mutateRootResult(contactId, appId, function (root, bucket) {
                if (!bucket || !Object.prototype.hasOwnProperty.call(bucket, appId)) return false;
                delete bucket[appId];
                if (!Object.keys(bucket).length) delete root[contactId];
                return true;
            });
        };

        /* ---------- 全局数组：characters / groups / worldbooks / moments / financeRecords ---------- */

        function _arrayGet(key) {
            var probe = _probe(key);
            return _probeToResult(probe, 'array');
        }
        function _arraySave(key, list) {
            if (!Array.isArray(list)) {
                return failResult(ERR.VALIDATION_FAILED, key + ' must be an array', false);
            }
            var before = _probe(key);
            if (before.state === 'unavailable') return _probeToResult(before);
            if (before.state === 'corrupt' ||
                (before.state === 'ok' && !Array.isArray(before.parsed))) {
                return failResult(ERR.CORRUPT_DATA, key + ' corrupt; preserved', false);
            }
            return R.rawSet(key, list);
        }
        function _objectSave(key, value) {
            if (!_isPlainObject(value)) {
                return failResult(ERR.VALIDATION_FAILED, key + ' must be an object', false);
            }
            var before = _probe(key);
            if (before.state === 'unavailable') return _probeToResult(before);
            if (before.state === 'corrupt' ||
                (before.state === 'ok' && !_isPlainObject(before.parsed))) {
                return failResult(ERR.CORRUPT_DATA, key + ' corrupt; preserved', false);
            }
            return R.rawSet(key, value);
        }

        R.getCharacters = function ()    { return _arrayGet('ai_custom_characters'); };
        R.saveCharacters = function (l)  { return _arraySave('ai_custom_characters', l); };

        R.getGroups = function ()        { return _arrayGet('phone_groups'); };
        R.saveGroups = function (l)      { return _arraySave('phone_groups', l); };

        R.getWorldbooks = function ()    { return _arrayGet('phone_worldbooks'); };
        R.saveWorldbooks = function (l)  { return _arraySave('phone_worldbooks', l); };

        R.getMoments = function ()       { return _arrayGet('moments'); };
        R.saveMoments = function (l)     { return _arraySave('moments', l); };

        R.getFinanceRecords = function ()  { return _arrayGet('finance_records'); };
        R.saveFinanceRecords = function (l){ return _arraySave('finance_records', l); };

        R.getForumNotifications = function ()   { return _arrayGet('forum_notifications'); };
        R.saveForumNotifications = function (l){ return _arraySave('forum_notifications', l); };

        R.getMomentsNotifications = function ()   { return _arrayGet('moments_notifications'); };
        R.saveMomentsNotifications = function (l){ return _arraySave('moments_notifications', l); };

        /* ---------- MyProfile（对象） ---------- */

        R.getMyProfile = function () {
            var probe = _probe('myProfile');
            if (probe.state === 'missing') {
                // 历史行为：rawGet 返回 null。这里按对象处理，NOT_FOUND 返回 null 值便于调用方
                return failResult(ERR.NOT_FOUND, 'myProfile not found', false);
            }
            if (probe.state === 'corrupt') {
                return failResult(ERR.CORRUPT_DATA, 'myProfile corrupt', false, { raw: probe.raw });
            }
            if (probe.state === 'unavailable') {
                return failResult(ERR.DB_UNAVAILABLE, 'localStorage unavailable', true);
            }
            return _probeToResult(probe, 'object');
        };
        R.saveMyProfile = function (profile) {
            return _objectSave('myProfile', profile);
        };

        /* ---------- Chat history / Memories（per-contact，旧 key 为主） ---------- */

        R.getChatHistory = function (contactId) {
            function validHistory(value) {
                return Array.isArray(value) && value.every(function (row) {
                    return row !== null && typeof row === 'object' && !Array.isArray(row);
                });
            }
            function damagedLegacy() {
                return failResult(ERR.CORRUPT_DATA, 'legacy chat history corrupt', false);
            }
            var key = 'chat_history_' + contactId;
            var probe = _probe(key);
            if (probe.state === 'unavailable') {
                return failResult(ERR.DB_UNAVAILABLE, 'chat history unavailable', true);
            }
            if (probe.state === 'corrupt' || (probe.state === 'ok' && !validHistory(probe.parsed))) {
                return failResult(ERR.CORRUPT_DATA, key + ' corrupt', false);
            }
            if (probe.state === 'ok') {
                return okResult(probe.parsed, { found: true, source: key, raw: probe.raw });
            }

            var rootRes = R.getRoot();
            if (!rootRes.ok) return rootRes;
            var root = rootRes.value;
            var bucket = Object.prototype.hasOwnProperty.call(root, contactId) ? root[contactId] : null;
            if (bucket != null && (typeof bucket !== 'object' || Array.isArray(bucket))) return damagedLegacy();
            var chat = bucket && bucket.chat;
            if (chat != null && (typeof chat !== 'object' || Array.isArray(chat))) return damagedLegacy();
            var history = chat && chat.history;
            if (history != null) {
                if (!validHistory(history)) return damagedLegacy();
                return okResult(history, { found: true, source: 'phone_data_v2' });
            }
            return failResult(ERR.NOT_FOUND, 'chat history not found for ' + contactId, false);
        };

        R.saveChatHistory = function (contactId, list, expectedPrimary) {
            if (typeof contactId !== 'string' || !contactId.trim()) {
                return failResult(ERR.VALIDATION_FAILED, 'chat history requires a target', false);
            }
            var key = 'chat_history_' + contactId;
            if (!Array.isArray(list)) {
                return failResult(ERR.VALIDATION_FAILED, 'chat history must be an array', false);
            }
            var before = _probe(key);
            if (before.state === 'unavailable') {
                return failResult(ERR.DB_UNAVAILABLE, 'chat history unavailable', true);
            }
            if (before.state === 'corrupt' ||
                (before.state === 'ok' && !Array.isArray(before.parsed))) {
                return failResult(ERR.CORRUPT_DATA, 'chat history primary is corrupt', false);
            }
            if (before.state === 'missing') {
                var legacyRead = R.getChatHistory(contactId);
                if (!legacyRead || legacyRead.ok) {
                    return failResult(ERR.BACKUP_VERIFICATION_REQUIRED,
                        'legacy chat history requires verified recovery', false);
                }
                if (!legacyRead.error || legacyRead.error.code !== ERR.NOT_FOUND) return legacyRead;
            }
            if (expectedPrimary !== undefined && before.raw !== expectedPrimary) {
                return failResult(ERR.CONFLICT, 'chat history changed before append', true);
            }
            var expected;
            try { expected = JSON.stringify(list); } catch (err) {
                return failResult(ERR.VALIDATION_FAILED, 'chat history cannot be serialized', false);
            }
            var out = _write(key, expected);
            if (out.state !== 'ok') return _writeToResult(out, key);
            var verified = _probe(key);
            if (verified.state !== 'ok' || verified.raw !== expected) {
                return failResult(ERR.DB_UNAVAILABLE, 'chat history write not verified', true, {
                    writeMayHavePersisted: verified.state === 'unavailable' || verified.raw !== before.raw
                });
            }
            // Keep phone_data_v2 untouched until an explicit verified recovery.
            return okResult(true, { written: key });
        };

        R.appendChatHistory = function (contactId, message) {
            if (typeof contactId !== 'string' || !contactId.trim() ||
                !message || typeof message !== 'object' || Array.isArray(message)) {
                return failResult(ERR.VALIDATION_FAILED, 'chat append requires a target and message', false);
            }
            // Merge-retry: if a concurrent writer lands between our snapshot
            // and the guarded write, re-read and append onto the fresh
            // history instead of losing either message. A message whose mid
            // is already present is an idempotent no-op, not a duplicate.
            var lastConflict = null;
            for (var attempt = 0; attempt < 3; attempt++) {
                var primary = _probe('chat_history_' + contactId);
                var history = [];
                if (primary.state === 'missing') {
                    var legacyRead = R.getChatHistory(contactId);
                    if (!legacyRead || legacyRead.ok) {
                        return failResult(ERR.BACKUP_VERIFICATION_REQUIRED,
                            'legacy chat history requires verified recovery', false);
                    }
                    if (!legacyRead.error || legacyRead.error.code !== ERR.NOT_FOUND) return legacyRead;
                } else {
                    var read = _probeToResult(primary, 'array');
                    if (!read.ok) return read;
                    history = read.value;
                }
                if (message.mid != null && history.some(function (m) {
                    return m && m.mid === message.mid;
                })) {
                    return okResult(true, { written: 'chat_history_' + contactId, alreadyPresent: true });
                }
                var saved = R.saveChatHistory(contactId, history.concat([message]), primary.raw);
                if (saved.ok) return saved;
                if (!saved.error || saved.error.code !== ERR.CONFLICT) return saved;
                lastConflict = saved;
            }
            return lastConflict;
        };

        R.getMemories = function (contactId) {
            var probe = _probe('chat_memories_' + contactId);
            if (probe.state === 'unavailable') {
                return failResult(ERR.DB_UNAVAILABLE, 'memories unavailable', true);
            }
            if (probe.state === 'corrupt' ||
                (probe.state === 'ok' && !Array.isArray(probe.parsed))) {
                return failResult(ERR.CORRUPT_DATA,
                    'chat_memories_' + contactId + ' corrupt', false, { raw: probe.raw });
            }
            if (probe.state === 'ok') {
                return okResult(probe.parsed,
                    { found: true, source: 'chat_memories_' + contactId });
            }
            var rootRes = R.getRoot();
            if (!rootRes.ok) return rootRes;
            var bucket = rootRes.value &&
                Object.prototype.hasOwnProperty.call(rootRes.value, contactId)
                ? rootRes.value[contactId] : null;
            if (bucket != null && !_isPlainObject(bucket)) {
                return failResult(ERR.CORRUPT_DATA, 'legacy bucket corrupt', false);
            }
            if (bucket && bucket.memories != null) {
                if (!_isPlainObject(bucket.memories) || !Array.isArray(bucket.memories.items)) {
                    return failResult(ERR.CORRUPT_DATA, 'legacy memories corrupt', false);
                }
                return okResult(bucket.memories.items,
                    { found: true, source: 'phone_data_v2' });
            }
            return failResult(ERR.NOT_FOUND, 'memories not found for ' + contactId, false);
        };

        R.saveMemories = function (contactId, list) {
            if ((typeof contactId !== 'string' && typeof contactId !== 'number') ||
                (typeof contactId === 'number' && !Number.isFinite(contactId)) ||
                !String(contactId).trim() || !Array.isArray(list)) {
                return failResult(ERR.VALIDATION_FAILED, 'memories require a target and an array', false);
            }
            var key = 'chat_memories_' + contactId;
            var before = _probe(key);
            if (before.state === 'unavailable') {
                return failResult(ERR.DB_UNAVAILABLE, 'memory primary unavailable', true);
            }
            if (before.state === 'corrupt' ||
                (before.state === 'ok' && !Array.isArray(before.parsed))) {
                return failResult(ERR.CORRUPT_DATA, 'memory primary corrupt', false);
            }
            var serialized;
            try { serialized = JSON.stringify(list); }
            catch (error) { return failResult(ERR.VALIDATION_FAILED, 'memories cannot be serialized', false); }
            if (typeof serialized !== 'string' || serialized.charAt(0) !== '[') {
                return failResult(ERR.VALIDATION_FAILED, 'memories must serialize to an array', false);
            }
            var current = _probe(key);
            if (current.state !== before.state || current.raw !== before.raw) {
                return failResult(ERR.CONFLICT, 'memory primary changed before write', true);
            }
            var out = _write(key, serialized);
            if (out.state !== 'ok') return _writeToResult(out, key);
            var after = _probe(key);
            if (after.state !== 'ok' || after.raw !== serialized) {
                emitStorageFailure(key, 'WriteNotPersisted');
                return failResult(ERR.DB_UNAVAILABLE, 'memory write could not be verified', true);
            }
            var rootRes = R.getRoot();
            if (rootRes.ok && rootRes.value) {
                var root = rootRes.value;
                var bucket = Object.prototype.hasOwnProperty.call(root, contactId) ? root[contactId] : null;
                if (bucket && bucket.memories != null) {
                    delete bucket.memories;
                    if (!Object.keys(bucket).length) delete root[contactId];
                    var sub = _write('phone_data_v2', root);
                    if (sub.state !== 'ok') {
                        console.warn('[PhoneStorage.result] phone_data_v2 cleanup failed', sub.error);
                    }
                }
            }
            return okResult(true, { written: key });
        };

        /* ---------- API profiles / config ---------- */

        R.getApiProfiles = function () { return _arrayGet('api_profiles_v1'); };
        R.saveApiProfiles = function (l) { return _arraySave('api_profiles_v1', l); };

        R.getApiLogs = function () { return _arrayGet('api_call_logs'); };
        R.saveApiLogs = function (l) { return _arraySave('api_call_logs', l); };

        R.pushApiLog = function (entry) {
            var logs;
            var res = R.getApiLogs();
            if (res.ok) logs = res.value;
            else if (res.error.code === ERR.NOT_FOUND) logs = [];
            else return res;
            entry = entry || {};
            if (entry.time == null) entry.time = Date.now();
            if (entry.duration == null) entry.duration = 0;
            logs.unshift(entry);
            while (logs.length > 50) logs.pop();
            return R.saveApiLogs(logs);
        };

        R.getApiConfig = function () {
            var probe = _probe('api_settings');
            if (probe.state === 'missing') {
                return okResult({}, { found: false, source: 'api_settings' });
            }
            return _probeToResult(probe, 'object');
        };
        R.saveApiConfig = function (cfg) {
            return _objectSave('api_settings', cfg);
        };

        R.rawSetVerified = function (key, serialized) {
            if (typeof serialized !== 'string') return failResult(ERR.VALIDATION_FAILED, 'serialized string required', false);
            var before = _probe(key);
            if (before.state === 'unavailable') return _probeToResult(before);
            var out = _write(key, serialized);
            if (out.state !== 'ok') return _writeToResult(out, key);
            var after = _probe(key);
            if (after.state === 'unavailable' || after.raw !== serialized)
                return failResult(ERR.DB_UNAVAILABLE, 'storage write could not be verified: ' + key, true);
            return okResult(true, { written: key });
        };
        R.rawRemoveVerified = function (key) {
            var before = _probe(key);
            if (before.state === 'unavailable') return _probeToResult(before);
            var out = _remove(key);
            if (out.state !== 'ok') return failResult(ERR.DB_UNAVAILABLE, 'storage remove failed: ' + key, true);
            if (_probe(key).state !== 'missing')
                return failResult(ERR.DB_UNAVAILABLE, 'storage removal could not be verified: ' + key, true);
            return okResult(true, { removed: key });
        };
        R.getActiveProfileId = function () {
            var probe = _probe('api_active_profile');
            if (probe.state === 'missing') return okResult('', { found: false });
            if (probe.state === 'unavailable') return _probeToResult(probe);
            return okResult(probe.raw, { found: true, source: 'api_active_profile' });
        };
        R.setActiveProfileId = function (id) {
            if (id) return R.rawSet('api_active_profile', String(id));
            return R.rawRemove('api_active_profile');
        };

        R.pushMomentsNotification = function (entry) {
            var res = R.getMomentsNotifications();
            var arr;
            if (res.ok) arr = res.value;
            else if (res.error.code === ERR.NOT_FOUND) arr = [];
            else return res;
            entry = entry || {};
            arr.unshift(entry);
            while (arr.length > 100) arr.pop();
            return R.saveMomentsNotifications(arr);
        };

        return R;
    })();

    // One compatibility boundary for the existing R21 and legacy blacklist keys.
    // No migration on read; malformed records are never overwritten by a toggle.
    NS.BlockedRoles = (function () {
        var legacyKey = 'chat_blocked_ids';
        function read(key, fallback) {
            var bytes = global.localStorage.getItem(key);
            return { bytes: bytes, value: bytes === null ? fallback : JSON.parse(bytes) };
        }
        function legacy() {
            var entry = read(legacyKey, []);
            if (!Array.isArray(entry.value) || entry.value.some(function(id){return typeof id !== 'string' && typeof id !== 'number';})) throw Error('invalid blacklist');
            return entry;
        }
        function settings(id) {
            var entry=read('v21_chat_settings_'+String(id), {});
            if (!entry.value || typeof entry.value !== 'object' || Array.isArray(entry.value)) throw Error('invalid role settings');
            return entry;
        }
        function isBlocked(id) {
            // Either existing explicit block must be respected.
            try { if (settings(id).value.blocked === true) return true; } catch (_) {}
            try { return legacy().value.some(function(value){return String(value) === String(id);}); } catch (_) { return false; }
        }
        function list(roles) {
            var ids=legacy().value.map(String);
            (roles||[]).forEach(function(role){if(role&&role.id!=null&&settings(role.id).value.blocked===true)ids.push(String(role.id));});
            return Array.from(new Set(ids));
        }
        function set(id, blocked) {
            id=String(id); if (!id) return false;
            var scope=global.__MAO_ACCOUNT_SCOPE__, account=scope&&scope.accountId;
            function owns(){return global.__MAO_ACCOUNT_SCOPE__===scope&&(!scope||(scope.ready&&scope.accountId===account));}
            if(!owns())return false;
            var old,oldRole,changes=[],written=[];
            try {
                old=legacy(); oldRole=settings(id);
                var next=old.value.filter(function(value){return String(value)!==id;});
                if(blocked)next.push(id);
                if(JSON.stringify(next)!==JSON.stringify(old.value))changes.push({key:legacyKey,before:old.bytes,after:JSON.stringify(next)});
                if(oldRole.value.blocked!==blocked&&(blocked||oldRole.value.blocked===true))changes.push({key:'v21_chat_settings_'+id,before:oldRole.bytes,after:JSON.stringify(Object.assign({},oldRole.value,{blocked:blocked}))});
                for(var i=0;i<changes.length;i++){
                    var change=changes[i];
                    if(!owns()||global.localStorage.getItem(change.key)!==change.before)throw Error('changed');
                    global.localStorage.setItem(change.key,change.after);written.push(change);
                    if(!owns()||global.localStorage.getItem(change.key)!==change.after)throw Error('unverified');
                }
                return owns()&&isBlocked(id)===blocked;
            } catch (_) {
                // Restore only our own bytes, never overwrite another account or concurrent edit.
                if(owns())for(var j=written.length-1;j>=0;j--){try{var c=written[j];if(global.localStorage.getItem(c.key)===c.after){if(c.before===null)global.localStorage.removeItem(c.key);else global.localStorage.setItem(c.key,c.before);}}catch(ignored){}}
                return false;
            }
        }
        return { isBlocked:isBlocked, list:list, set:set };
    })();

    // 启动时安全回收旧版本双份保存的聊天/记忆数据，其他内容不作改动。
    try { NS.compactDuplicateData(); } catch (error) {
        console.warn('[PhoneStorage] storage compaction skipped', error);
    }

})(window);
