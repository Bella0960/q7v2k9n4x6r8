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
 * ─── 返回值契约（历史遗留，本阶段不改动）───────────────────
 *   rawSet            → boolean（写入是否成功）
 *   rawRemove         → undefined
 *   _setRoot / setData / deleteData /
 *   saveCharacters / saveGroups / saveWorldbooks /
 *   saveMyProfile / saveFinanceRecords / ...
 *                     → undefined（调用方无反馈）
 *   getCharacters / getGroups / getWorldbooks /
 *   getChatHistory / getMemories / getFinanceRecords ...
 *                     → 数组（JSON 解析失败时退化为空数组，
 *                        调用方无法区分"无数据"与"数据损坏"）
 *
 *   如需区分 NOT_FOUND / CORRUPT_DATA / QUOTA_EXCEEDED 等显式状态，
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

    NS.rawGet = function (key, fallback) {
        try {
            var v = localStorage.getItem(key);
            if (v == null) return fallback;
            // 尝试 JSON 解析，失败则返回原始字符串
            try { return JSON.parse(v); }
            catch (e) { return v; }
        } catch (e) { return fallback; }
    };

    // Generic storage APIs must not bypass the memory-domain write policy.
    function memoryRoleFromKey(key) {
        var prefix = 'chat_memories_';
        return typeof key === 'string' && key.indexOf(prefix) === 0 ? key.slice(prefix.length) : null;
    }
    function memoryArray(value) {
        if (typeof value === 'string') {
            try { value = JSON.parse(value); } catch (_) { return null; }
        }
        return Array.isArray(value) ? value : null;
    }
    function writeLegacyRaw(key, value) {
        try {
            if (typeof value === 'string') {
                localStorage.setItem(key, value);
            } else {
                localStorage.setItem(key, JSON.stringify(value));
            }
            return true;
        } catch (e) {
            console.warn('[PhoneStorage] set failed', key, e);
            emitStorageFailure(key, (e && e.name) || 'Error');
            return false;
        }
    }

    NS.rawSet = function (key, value, expectedSnapshot) {
        var role = memoryRoleFromKey(key);
        if (role === null) return writeLegacyRaw(key,value);
        var list = memoryArray(value);
        if (!role.trim() || !list) { emitStorageFailure(key,'ValidationFailed'); return false; }
        // Route through the existing domain save including revision integrity,
        // corruption checks, legacy recovery and optional caller snapshot.
        return NS.saveMemories(role,list,expectedSnapshot);
    };

    NS.rawRemove = function (key) {
        if (memoryRoleFromKey(key) !== null) {
            // Removing the primary directly can revive an obsolete fallback.
            // Explicit memory clear/removal belongs to the domain API.
            emitStorageFailure(key,'MemoryDomainRequired'); return;
        }
        try { localStorage.removeItem(key); } catch (e) {}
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
        NS.rawSet(PHONE_DATA_KEY, root);
    };

    // phoneData[contactId][appId]
    NS.getData = function (contactId, appId) {
        var root = null, bucket;
        function legacyBucket() {
            if (root === null) {
                root = NS._getRoot();
                bucket = root && typeof root === 'object' && !Array.isArray(root) &&
                    Object.prototype.hasOwnProperty.call(root, contactId)
                    ? root[contactId] : null;
            }
            return bucket;
        }

        // 聊天记录/记忆以现有旧 key 为主，避免读取到旧的重复副本。
        if (appId === 'chat') {
            var primary = _inspectChatPrimary(contactId);
            if (primary.state === 'ok') return { history: primary.value };
            // A damaged/unavailable primary must not be hidden by a stale v2 copy.
            if (primary.state !== 'missing') return null;
            var legacy = _inspectLegacyChat(contactId);
            if (legacy.state === 'ok') return { history: legacy.value };
            return null;
        }
        if (appId === 'memories') {
            var memories = NS.rawGet('chat_memories_' + contactId, null);
            if (Array.isArray(memories)) return { items: memories };
            bucket = legacyBucket();
            if (bucket && bucket.memories != null) return bucket.memories;
        } else {
            bucket = legacyBucket();
        }

        if (bucket && bucket[appId] != null) return bucket[appId];
        return null;
    };

    NS.setData = function (contactId, appId, value) {
        var root = NS._getRoot();
        if (!root[contactId]) root[contactId] = {};
        root[contactId][appId] = value;
        NS._setRoot(root);
    };

    NS.deleteData = function (contactId, appId) {
        var root = NS._getRoot();
        if (root[contactId] && root[contactId][appId] != null) {
            delete root[contactId][appId];
            NS._setRoot(root);
        }
    };

    NS.listAppIds = function (contactId) {
        var root = NS._getRoot();
        if (!root[contactId]) return [];
        return Object.keys(root[contactId]);
    };

    /* ========== 当前选中角色 ========== */

    NS.getCurrentContactId = function () {
        var v = localStorage.getItem(CONTACT_KEY);
        return v || null;
    };

    NS.setCurrentContactId = function (id) {
        if (id) {
            localStorage.setItem(CONTACT_KEY, String(id));
        } else {
            localStorage.removeItem(CONTACT_KEY);
        }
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
        NS.rawSet('ai_custom_characters', list || []);
    };

    // 我（玩家 profile）
    // 新安装或旧资料没有头像时，从三款内置头像中自动分配一款。
    // 只补空头像；用户已上传或选择的头像永远优先。
    var DEFAULT_AVATAR_PRESETS = [
        { id: "bunny", name: "兔子", dataUrl: "data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20200%20200%22%20width%3D%22200%22%20height%3D%22200%22%3E%0A%20%20%3Cellipse%20cx%3D%2268.75%22%20cy%3D%2250%22%20rx%3D%2215.625%22%20ry%3D%2243.75%22%20fill%3D%22%23e8e8ea%22%20transform%3D%22rotate(-8%2068.75%2050)%22%2F%3E%0A%20%20%3Cellipse%20cx%3D%22131.25%22%20cy%3D%2250%22%20rx%3D%2215.625%22%20ry%3D%2243.75%22%20fill%3D%22%23e8e8ea%22%20transform%3D%22rotate(8%20131.25%2050)%22%2F%3E%0A%20%20%3Cellipse%20cx%3D%22100%22%20cy%3D%22118.75%22%20rx%3D%2262.5%22%20ry%3D%2256.25%22%20fill%3D%22%23f5f5f6%22%2F%3E%0A%20%20%3Ccircle%20cx%3D%2278.125%22%20cy%3D%22118.75%22%20r%3D%226.25%22%20fill%3D%22%23555%22%2F%3E%0A%20%20%3Ccircle%20cx%3D%22121.875%22%20cy%3D%22118.75%22%20r%3D%226.25%22%20fill%3D%22%23555%22%2F%3E%0A%3C%2Fsvg%3E" },
        { id: "cat", name: "眼镜猫", dataUrl: "data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20200%20200%22%20width%3D%22200%22%20height%3D%22200%22%3E%0A%20%20%3Ccircle%20cx%3D%22100%22%20cy%3D%22100%22%20r%3D%22100%22%20fill%3D%22%23f5f5f6%22%2F%3E%0A%20%20%3Cpath%20d%3D%22M44%2068%20L32%2020%20L76%2044%20Z%22%20fill%3D%22%23e8e8ea%22%2F%3E%0A%20%20%3Cpath%20d%3D%22M156%2068%20L168%2020%20L124%2044%20Z%22%20fill%3D%22%23e8e8ea%22%2F%3E%0A%20%20%3Cellipse%20cx%3D%22100%22%20cy%3D%22106%22%20rx%3D%2268%22%20ry%3D%2262%22%20fill%3D%22%23fafafb%22%2F%3E%0A%20%20%3Crect%20x%3D%2244%22%20y%3D%2286%22%20width%3D%2250%22%20height%3D%2238%22%20rx%3D%2212%22%20fill%3D%22none%22%20stroke%3D%22%23222%22%20stroke-width%3D%226%22%2F%3E%0A%20%20%3Crect%20x%3D%22106%22%20y%3D%2286%22%20width%3D%2250%22%20height%3D%2238%22%20rx%3D%2212%22%20fill%3D%22none%22%20stroke%3D%22%23222%22%20stroke-width%3D%226%22%2F%3E%0A%20%20%3Cline%20x1%3D%2294%22%20y1%3D%22103%22%20x2%3D%22106%22%20y2%3D%22103%22%20stroke%3D%22%23222%22%20stroke-width%3D%226%22%2F%3E%0A%20%20%3Ccircle%20cx%3D%2272%22%20cy%3D%22103%22%20r%3D%226%22%20fill%3D%22%23222%22%2F%3E%0A%20%20%3Ccircle%20cx%3D%22128%22%20cy%3D%22103%22%20r%3D%226%22%20fill%3D%22%23222%22%2F%3E%0A%3C%2Fsvg%3E" },
        { id: "cat-dark", name: "深色眼镜猫", dataUrl: "data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20200%20200%22%20width%3D%22200%22%20height%3D%22200%22%3E%0A%20%20%3Ccircle%20cx%3D%22100%22%20cy%3D%22100%22%20r%3D%22100%22%20fill%3D%22%23e8e8ea%22%2F%3E%0A%20%20%3Cpath%20d%3D%22M44%2068%20L32%2020%20L76%2044%20Z%22%20fill%3D%22%23c8c8ca%22%2F%3E%0A%20%20%3Cpath%20d%3D%22M156%2068%20L168%2020%20L124%2044%20Z%22%20fill%3D%22%23c8c8ca%22%2F%3E%0A%20%20%3Cellipse%20cx%3D%22100%22%20cy%3D%22106%22%20rx%3D%2268%22%20ry%3D%2262%22%20fill%3D%22%23e0e0e2%22%2F%3E%0A%20%20%3Crect%20x%3D%2244%22%20y%3D%2286%22%20width%3D%2250%22%20height%3D%2238%22%20rx%3D%2212%22%20fill%3D%22none%22%20stroke%3D%22%23333%22%20stroke-width%3D%226%22%2F%3E%0A%20%20%3Crect%20x%3D%22106%22%20y%3D%2286%22%20width%3D%2250%22%20height%3D%2238%22%20rx%3D%2212%22%20fill%3D%22none%22%20stroke%3D%22%23333%22%20stroke-width%3D%226%22%2F%3E%0A%20%20%3Cline%20x1%3D%2294%22%20y1%3D%22103%22%20x2%3D%22106%22%20y2%3D%22103%22%20stroke%3D%22%23333%22%20stroke-width%3D%226%22%2F%3E%0A%20%20%3Ccircle%20cx%3D%2272%22%20cy%3D%22103%22%20r%3D%226%22%20fill%3D%22%23333%22%2F%3E%0A%20%20%3Ccircle%20cx%3D%22128%22%20cy%3D%22103%22%20r%3D%226%22%20fill%3D%22%23333%22%2F%3E%0A%3C%2Fsvg%3E" }
    ];

    NS.getDefaultAvatarPresets = function () {
        return DEFAULT_AVATAR_PRESETS.map(function (item) {
            return { id: item.id, name: item.name, dataUrl: item.dataUrl };
        });
    };

    NS.ensureDefaultMyAvatar = function () {
        var profile = NS.rawGet('myProfile', null);
        if (!profile || typeof profile !== 'object' || Array.isArray(profile)) profile = {};
        if (typeof profile.avatar === 'string' && profile.avatar.trim()) return profile;

        var index = 0;
        try {
            index = Math.floor(Math.random() * DEFAULT_AVATAR_PRESETS.length);
        } catch (error) {}
        if (index < 0 || index >= DEFAULT_AVATAR_PRESETS.length) index = 0;

        profile.avatar = DEFAULT_AVATAR_PRESETS[index].dataUrl;
        if (!NS.rawSet('myProfile', profile)) {
            console.warn('[PhoneStorage] default avatar could not be persisted');
        }
        return profile;
    };

    NS.getMyProfile = function () {
        return NS.ensureDefaultMyAvatar();
    };

    NS.saveMyProfile = function (profile) {
        NS.rawSet('myProfile', profile || {});
    };

    // 早期初始化：让直接读取 myProfile 的旧页面也能拿到已分配头像。
    try { NS.ensureDefaultMyAvatar(); } catch (error) {
        console.warn('[PhoneStorage] default avatar initialization skipped', error);
    }

    // 世界书
    NS.getWorldbooks = function () {
        var v = NS.rawGet('phone_worldbooks', null);
        if (Array.isArray(v)) return v;
        return [];
    };

    NS.saveWorldbooks = function (list) {
        NS.rawSet('phone_worldbooks', list || []);
    };

    // 群组（全局）
    NS.getGroups = function () {
        var v = NS.rawGet('phone_groups', null);
        if (Array.isArray(v)) return v;
        return [];
    };

    NS.saveGroups = function (list) {
        NS.rawSet('phone_groups', list || []);
    };

    // 聊天记录（按角色）。JSON 数组中的 null/原始值同样属于损坏，
    // 不能把它们当成可继续追加的有效消息。
    function _validChatMessage(message) {
        return !!message && typeof message === 'object' && !Array.isArray(message);
    }
    function _validChatHistory(list) {
        return Array.isArray(list) && list.every(_validChatMessage);
    }
    function _inspectChatPrimary(contactId) {
        try {
            var raw = localStorage.getItem('chat_history_' + contactId);
            if (raw === null) return { state: 'missing', raw: null };
            try {
                var parsed = JSON.parse(raw);
                return _validChatHistory(parsed)
                    ? { state: 'ok', value: parsed, raw: raw }
                    : { state: 'corrupt', raw: raw };
            } catch (err) {
                return { state: 'corrupt', raw: raw };
            }
        } catch (err) {
            return { state: 'unavailable' };
        }
    }

    // Validate only the requested contact's legacy chat bucket. A damaged
    // global root is always an error; unrelated buckets remain untouched.
    // This function is read-only and never migrates or deletes v2 data.
    function _inspectLegacyChat(contactId) {
        var raw;
        try { raw = localStorage.getItem(PHONE_DATA_KEY); }
        catch (err) { return { state: 'unavailable' }; }
        if (raw === null) return { state: 'missing', raw: null, rootRaw: null };
        var root;
        try { root = JSON.parse(raw); }
        catch (err) { return { state: 'corrupt', raw: raw, rootRaw: raw }; }
        if (!root || typeof root !== 'object' || Array.isArray(root)) {
            return { state: 'corrupt', raw: raw, rootRaw: raw };
        }
        if (!Object.prototype.hasOwnProperty.call(root, contactId)) {
            return { state: 'missing', raw: raw, rootRaw: raw };
        }
        var bucket = root[contactId];
        if (bucket == null || typeof bucket !== 'object' || Array.isArray(bucket)) {
            return { state: 'corrupt', raw: raw, rootRaw: raw };
        }
        if (!Object.prototype.hasOwnProperty.call(bucket, 'chat')) {
            return { state: 'missing', raw: raw, rootRaw: raw };
        }
        var chat = bucket.chat;
        if (chat == null || typeof chat !== 'object' || Array.isArray(chat)) {
            return { state: 'corrupt', raw: raw, rootRaw: raw };
        }
        if (!Object.prototype.hasOwnProperty.call(chat, 'history')) {
            return { state: 'missing', raw: raw, rootRaw: raw };
        }
        if (!_validChatHistory(chat.history)) {
            return { state: 'corrupt', raw: raw, rootRaw: raw };
        }
        return { state: 'ok', value: chat.history, raw: raw, rootRaw: raw };
    }

    NS.getChatHistory = function (contactId) {
        var primary = _inspectChatPrimary(contactId);
        if (primary.state === 'ok') return primary.value;
        // Keep the legacy [] return contract, but never surface a stale duplicate
        // when the authoritative record is present, corrupt, or cannot be read.
        if (primary.state !== 'missing') return [];
        var legacy = _inspectLegacyChat(contactId);
        // The synchronous compatibility API cannot distinguish malformed from
        // absent data, but it must never expose damaged rows as valid history.
        return legacy.state === 'ok' ? legacy.value : [];
    };

    NS.saveChatHistory = function (contactId, list) {
        // Reject missing/invalid targets before constructing any storage key.
        if (typeof contactId !== 'string' || !contactId.trim()) return false;
        // Do not silently coerce invalid payloads to [], or overwrite broken data.
        if (!Array.isArray(list)) return false;
        var primary = _inspectChatPrimary(contactId);
        if (primary.state !== 'ok' && primary.state !== 'missing') return false;
        var key = 'chat_history_' + contactId;
        var expected;
        try { expected = JSON.stringify(list); } catch (err) { return false; }
        var saved = NS.rawSet(key, expected);
        if (!saved) return false;
        // rawSet may report success even when a browser/storage shim drops the write.
        // Only a verified primary write authorizes v2 duplicate cleanup.
        try {
            if (localStorage.getItem(key) !== expected) return false;
        } catch (err) {
            return false;
        }
        var root = NS._getRoot();
        var bucket = root[contactId];
        if (bucket && bucket.chat != null) {
            delete bucket.chat;
            if (!Object.keys(bucket).length) delete root[contactId];
            NS.rawSet(PHONE_DATA_KEY, root);
        }
        return true;
    };

    // 记忆（按角色）
    NS.getMemories = function (contactId) {
        var v = NS.rawGet('chat_memories_' + contactId, null);
        if (Array.isArray(v)) return v;
        var root = NS._getRoot();
        var bucket = root[contactId];
        if (bucket && bucket.memories && Array.isArray(bucket.memories.items)) return bucket.memories.items;
        return [];
    };

    // Prompt projection is read-only: keep raw records for memory management and backup.
    NS.selectActiveMemories = function (list, contactId, options) {
        if (contactId == null || !String(contactId).trim()) return [];
        var owner = String(contactId);
        return (Array.isArray(list) ? list : []).filter(function (m) {
            if (typeof m === 'string') return !!(options && options.allowScopedLegacyText === true && m.trim());
            if (!m || typeof m !== 'object' || Array.isArray(m)) return false;
            if ((m.sourceRoleId != null && String(m.sourceRoleId) !== owner) ||
                (m.roleId != null && String(m.roleId) !== owner)) return false;
            if (m.privateFromGroup === true || m.type === 'group_private' ||
                m.type === 'group_game_private' || m.visibility === 'private' ||
                m.visibility === 'role_only') return false;
            return (m.status == null || m.status === 'confirmed' || m.status === 'fixed') &&
                typeof (m.content || m.text) === 'string' && !!(m.content || m.text).trim();
        });
    };

    function protectedMemoryRecords(list) {
        var ids = new Set();
        list.forEach(function(m) {
            if (!m || typeof m !== 'object') return;
            if (m.source === 'user-correction' || ['superseded-fixed','superseded-confirmed','withdrawn'].indexOf(m.status) >= 0) {
                if (m.id != null) ids.add(String(m.id));
                if (Array.isArray(m.sourceMemoryIds)) m.sourceMemoryIds.forEach(function(id) { ids.add(String(id)); });
            }
        });
        return list.filter(function(m) {
            return m && typeof m === 'object' &&
                (m.source === 'user-correction' || ['superseded-fixed','superseded-confirmed','withdrawn'].indexOf(m.status) >= 0 || ids.has(String(m.id)));
        });
    }
    // Prepare a guarded primary-only mutation under the asynchronous memory
    // lock. Do not compact the shared v2 root: its unrelated writers do not yet
    // participate in this transaction. The primary remains authoritative.
    NS.planMemoryPrimaryMutation = function (contactId, raw, operation) {
        function fail(code,reason) { return {ok:false,error:{code:code},reason:reason}; }
        if (!contactId || ['__proto__','prototype','constructor'].includes(String(contactId)) ||
            typeof operation !== 'function') return fail('VALIDATION_FAILED');
        var rootRaw, list;
        try {
            if (raw !== null) list = JSON.parse(raw);
            else {
                rootRaw = localStorage.getItem(PHONE_DATA_KEY);
                var root = rootRaw === null ? {} : JSON.parse(rootRaw);
                if (!root || typeof root !== 'object' || Array.isArray(root)) return fail('CORRUPT_DATA');
                var bucket = Object.prototype.hasOwnProperty.call(root,contactId) ? root[contactId] : null;
                if (bucket != null && (typeof bucket !== 'object' || Array.isArray(bucket))) return fail('CORRUPT_DATA');
                list = bucket && bucket.memories != null ? bucket.memories.items : [];
            }
            if (!Array.isArray(list)) return fail('CORRUPT_DATA');
        } catch (e) { return fail(e && e.name === 'SyntaxError' ? 'CORRUPT_DATA':'DB_UNAVAILABLE'); }
        var oldList = JSON.stringify(list), protectedBytes = JSON.stringify(protectedMemoryRecords(list));
        try {
            var decision = operation(list,oldList);
            if (!decision || !decision.ok) return decision || fail('VALIDATION_FAILED');
            if (!Array.isArray(decision.list)) return fail('VALIDATION_FAILED');
            if (JSON.stringify(protectedMemoryRecords(decision.list)) !== protectedBytes) return fail('CONFLICT','revision-protected');
            var bytes = JSON.stringify(decision.list);
            if (decision.noWrite && bytes !== oldList) return fail('VALIDATION_FAILED');
            return {ok:true,bytes:decision.noWrite ? raw : bytes,changed:!decision.noWrite && (raw === null || bytes !== raw),output:decision.output,
                verifySource:function() { return raw !== null || localStorage.getItem(PHONE_DATA_KEY) === rootRaw; }};
        } catch (_) { return fail('VALIDATION_FAILED'); }
    };

    NS.replaceMemoriesAtomic = async function(contactId,list,expectedSnapshot,guard) {
        var atomic = global.ChatHistoryAtomic;
        if (!atomic || typeof atomic.replaceMemories !== 'function') return {ok:false,error:{code:'LOCK_UNAVAILABLE'}};
        return atomic.replaceMemories(contactId,list,expectedSnapshot,guard);
    };

    NS.saveMemories = function (contactId, list, expectedSnapshot) {
        // A missing primary may be initialized; a malformed primary must not be overwritten.
        if (contactId == null || !String(contactId).trim() || !Array.isArray(list)) return false;
        var key = 'chat_memories_' + contactId;
        try {
            var oldBytes = localStorage.getItem(key), oldList;
            var oldRootRaw = localStorage.getItem(PHONE_DATA_KEY);
            var oldRoot = oldRootRaw == null ? {} : JSON.parse(oldRootRaw);
            if (!oldRoot || typeof oldRoot !== 'object' || Array.isArray(oldRoot)) throw new SyntaxError('invalid memory root');
            var oldBucket = Object.prototype.hasOwnProperty.call(oldRoot,contactId) ? oldRoot[contactId] : null;
            if (oldBytes !== null && !Array.isArray(JSON.parse(oldBytes))) {
                emitStorageFailure(key, 'CorruptPrimary');
                return false;
            }
            if (oldBytes !== null) oldList = JSON.parse(oldBytes);
            else if (oldBucket && oldBucket.memories != null) {
                if (!Array.isArray(oldBucket.memories.items)) throw new SyntaxError('invalid legacy memories');
                oldList = oldBucket.memories.items;
            } else oldList = [];
            if (expectedSnapshot !== undefined && JSON.stringify(oldList) !== expectedSnapshot) {
                emitStorageFailure(key, 'RevisionConflict'); return false;
            }
            if (JSON.stringify(protectedMemoryRecords(oldList)) !== JSON.stringify(protectedMemoryRecords(list))) {
                emitStorageFailure(key, 'RevisionConflict'); return false;
            }
        } catch (error) {
            emitStorageFailure(key, error && error.name === 'SyntaxError' ? 'CorruptPrimary' : 'PrimaryUnavailable');
            return false;
        }
        var serialized;
        try { serialized = JSON.stringify(list); } catch (error) { return false; }
        try {
            if (localStorage.getItem(key)!==oldBytes || (oldBytes===null && localStorage.getItem(PHONE_DATA_KEY)!==oldRootRaw)) {
                emitStorageFailure(key,'RevisionConflict'); return false;
            }
        } catch (error) { emitStorageFailure(key,'PrimaryUnavailable'); return false; }
        if (!writeLegacyRaw(key, serialized)) return false;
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
        var root = NS._getRoot();
        var bucket = root[contactId];
        if (bucket && bucket.memories && Array.isArray(bucket.memories.items) &&
            JSON.stringify(bucket.memories.items) === JSON.stringify(oldList)) {
            delete bucket.memories;
            if (!Object.keys(bucket).length) delete root[contactId];
            NS.rawSet(PHONE_DATA_KEY, root);
        }
        return true;
    };

    NS.memoryRevisionGuard = function(contactId,options) {
        var account = global.__MAO_ACCOUNT_SCOPE__;
        var accountId = account && account.accountId;
        return function authorized() {
            try {
                return !!(account && account.ready === true && typeof account.accountId === 'string' &&
                    accountId && account.accountId === accountId && global.__MAO_ACCOUNT_SCOPE__ === account &&
                    options && options.confirmed === true && options.accountId === account.accountId &&
                    typeof options.getCurrentRoleId === 'function' && String(options.getCurrentRoleId()) === contactId &&
                    validRevisionRole(contactId));
            } catch (_) { return false; }
        };
    };
    function validRevisionRole(contactId) {
        var roles = NS.result.getCharacters();
        return roles.ok && roles.value.some(function(role) { return role && String(role.id) === contactId; });
    }
    NS.planMemoryRevision = function(contactId, operation, expected, replacement, raw, authorized) {
        function fail(reason) { return {ok:false,reason:reason}; }
        if (typeof contactId !== 'string' || !contactId.trim() || contactId !== contactId.trim() ||
            ['__proto__','prototype','constructor'].includes(contactId) ||
            !authorized() || !['revise','undo'].includes(operation)) return fail('invalid-scope');
        var records;
        try {
            if (typeof raw !== 'string') return fail('primary-unavailable');
            records = JSON.parse(raw);
        } catch (_) { return fail('read-failed'); }
        if (!Array.isArray(records) || records.some(function(m) {return !m || typeof m !== 'object' || Array.isArray(m);}))
            return fail('invalid-existing-data');
        function owned(m) {
            return m && typeof m.id === 'string' && !!m.id && String(m.sourceRoleId || '') === contactId &&
                (m.roleId == null || String(m.roleId) === contactId) &&
                m.privateFromGroup !== true && m.type !== 'group_private' && m.type !== 'group_game_private' &&
                m.visibility !== 'private' && m.visibility !== 'role_only';
        }
        function active(m) { return m && ['fixed','confirmed'].includes(m.status); }
        function superseded(m) { return m && ['superseded-fixed','superseded-confirmed'].includes(m.status); }
        function inspectChain(list) {
            var ids = new Map(), links = new Map(), children = new Map();
            for (var m of list) {
                if (m.id == null) continue;
                var id = String(m.id);
                ids.set(id,ids.has(id)?null:m);
            }
            for (var m of list) {
                if (m.source !== 'user-correction' && !superseded(m) && m.status !== 'withdrawn') continue;
                if (!owned(m) || ids.get(m.id) !== m) return null;
                if (m.source !== 'user-correction') {
                    if (m.status === 'withdrawn') return null;
                    continue;
                }
                if ((!active(m) && !superseded(m) && m.status !== 'withdrawn') ||
                    !Array.isArray(m.sourceMemoryIds) || m.sourceMemoryIds.length !== 1 ||
                    typeof m.sourceMemoryIds[0] !== 'string') return null;
                var parent = ids.get(m.sourceMemoryIds[0]);
                if (!owned(parent) || parent === m) return null;
                links.set(m.id,parent.id);
                if (m.status !== 'withdrawn') {
                    if (!superseded(parent) || children.has(parent.id) ||
                        (m.status !== parent.status && m.status !== parent.status.slice('superseded-'.length))) return null;
                    children.set(parent.id,m.id);
                }
            }
            for (var m of list) if (superseded(m) && !children.has(m.id)) return null;
            for (var id of links.keys()) {
                var seen = new Set(), cur = id;
                while (links.has(cur)) {
                    if (seen.has(cur)) return null;
                    seen.add(cur); cur = links.get(cur);
                }
            }
            return {ids:ids,children:children};
        }
        var chain = inspectChain(records);
        if (!chain) return fail('revision-conflict');
        var target = expected && chain.ids.get(expected.id);
        if (!owned(target) || !active(target) || JSON.stringify(target) !== JSON.stringify(expected)) return fail('stale-memory');
        var next = records.slice(), index = records.indexOf(target), result;
        if (operation === 'revise') {
            if (typeof replacement !== 'string' || !replacement.trim() || replacement.length > 600) return fail('invalid-content');
            var content = replacement.trim();
            if (content === String(target.content || target.text || '').trim()) return fail('unchanged');
            if (records.length >= 300) return fail('capacity');
            var now = Date.now(), n = records.length, id;
            do { id = 'mem_revision_' + now.toString(36) + '_' + (n++).toString(36); } while (chain.ids.has(id));
            next[index] = Object.assign({},target,{status:'superseded-' + target.status});
            result = {id:id,content:content,category:target.category || 'detail',
                importance:Math.max(1,Math.min(5,Number(target.importance)||3)),
                status:target.status,source:'user-correction',sourceRoleId:contactId,
                sourceMemoryIds:[target.id],createdAt:now,lastReinforcedAt:now,reinforcementCount:1};
            next.push(result);
        } else {
            if (target.source !== 'user-correction') return fail('not-revision');
            var parent = chain.ids.get(target.sourceMemoryIds[0]);
            if (!owned(parent) || !superseded(parent) || chain.children.get(parent.id) !== target.id) return fail('revision-conflict');
            result = Object.assign({},parent,{status:parent.status.slice('superseded-'.length)});
            next[records.indexOf(parent)] = result;
            next[index] = Object.assign({},target,{status:'withdrawn'});
        }
        if (!inspectChain(next)) return fail('revision-conflict');
        return {ok:true,bytes:JSON.stringify(next),changed:true,output:{ok:true,memory:result}};
    };

    NS.reviewMemoryRevision = function(contactId,operation,expected,replacement,options) {
        var authorized = NS.memoryRevisionGuard(contactId,options);
        if (!authorized()) return {ok:false,reason:'invalid-scope'};
        var key = 'chat_memories_' + contactId,raw;
        try { raw=localStorage.getItem(key); } catch (_) { return {ok:false,reason:'read-failed'}; }
        var plan=NS.planMemoryRevision(contactId,operation,expected,replacement,raw,authorized);
        if (!plan.ok) return plan;
        try {
            if (!authorized() || localStorage.getItem(key)!==raw) return {ok:false,reason:'stale-memory'};
            localStorage.setItem(key,plan.bytes);
            if (localStorage.getItem(key)!==plan.bytes) return {ok:false,reason:'readback-failed'};
        } catch (_) { return {ok:false,reason:'save-failed'}; }
        return plan.output;
    };

    NS.reviewMemoryRevisionAtomic = async function(contactId,operation,expected,replacement,options) {
        var atomic=global.ChatHistoryAtomic;
        if (!atomic || typeof atomic.reviewMemoryRevision !== 'function') return {ok:false,reason:'lock-unavailable'};
        var result=await atomic.reviewMemoryRevision(contactId,operation,expected,replacement,options);
        return result.ok ? result.value : {ok:false,reason:result.reason || (result.error && result.error.code) || 'save-failed',meta:result.meta};
    };

    NS.deleteMemoryEntry = function (contactId, expected) {
        if (!contactId || !expected) return false;
        var list = NS.getMemories(contactId);
        var baseline = JSON.stringify(list), snapshot = JSON.stringify(expected);
        var index = list.findIndex(function (entry) { return JSON.stringify(entry) === snapshot; });
        if (index < 0) return false;
        list.splice(index, 1);
        return NS.saveMemories(contactId, list, baseline);
    };

    function archiveKey(contactId) { return 'chat_memory_archive_v1_' + contactId; }

    function parseMemoryArchive(raw) {
        if (raw === null) return { revision: '', hidden: [] };
        var state = JSON.parse(raw);
        if (!state || typeof state !== 'object' || Array.isArray(state) ||
            !Array.isArray(state.hidden) || state.hidden.some(function(k) { return typeof k !== 'string'; }) ||
            (state.revision != null && typeof state.revision !== 'string')) throw Error('invalid archive');
        return state;
    }

    function memoryAccountGuard() {
        var scope = global.__MAO_ACCOUNT_SCOPE__, id = scope && scope.accountId;
        return function () {
            return scope ? global.__MAO_ACCOUNT_SCOPE__ === scope && scope.ready === true &&
                !!id && scope.accountId === id : !global.__MAO_ACCOUNT_SCOPE__;
        };
    }

    NS.getMemoryArchive = function (contactId) {
        try { return parseMemoryArchive(localStorage.getItem(archiveKey(contactId))); }
        catch (_) { return { revision: '', hidden: [] }; }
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
        try {
            var hidden = new Set(parseMemoryArchive(localStorage.getItem(archiveKey(contactId))).hidden);
            return archiveEntries(history || NS.getChatHistory(contactId)).filter(function (entry) {
                return !hidden.has(entry.key);
            });
        } catch (_) { return []; } // Unknown hidden state must not expose old entries.
    };

    // Pure archive update planner shared by the compatibility and locked writers.
    NS.planMemoryArchiveHide = function (raw, entryKey) {
        if (typeof entryKey !== 'string' || !entryKey) return {ok:false,error:{code:'VALIDATION_FAILED'}};
        try {
            var state = parseMemoryArchive(raw);
            if (state.hidden.includes(entryKey)) return {ok:true,bytes:raw,changed:false};
            state.hidden.push(entryKey);
            state.revision = newArchiveRevision();
            return {ok:true,bytes:JSON.stringify(state),changed:true};
        } catch (_) { return {ok:false,error:{code:'CORRUPT_DATA'}}; }
    };

    NS.hideMemoryArchiveEntry = function (contactId, entryKey) {
        if (!contactId || typeof entryKey !== 'string' || !entryKey) return false;
        var key = archiveKey(contactId), authorized = memoryAccountGuard();
        try {
            if (!authorized()) return false;
            var raw = localStorage.getItem(key), plan = NS.planMemoryArchiveHide(raw,entryKey);
            if (!plan.ok) { emitStorageFailure(key,'ArchiveUnavailable'); return false; }
            if (!authorized() || localStorage.getItem(key) !== raw) {
                emitStorageFailure(key,'RevisionConflict'); return false;
            }
            if (!plan.changed) return true;
            if (!NS.rawSet(key,plan.bytes)) return false;
            if (!authorized() || localStorage.getItem(key) !== plan.bytes) {
                emitStorageFailure(key,'WriteNotPersisted'); return false;
            }
            return true;
        } catch (_) { emitStorageFailure(key,'ArchiveUnavailable'); return false; }
    };

    NS.hideMemoryArchiveEntryAtomic = async function (contactId, entryKey, guard) {
        var coordinator = global.ChatHistoryAtomic;
        if (!coordinator || typeof coordinator.hideMemoryArchiveEntry !== 'function')
            return {ok:false,error:{code:'LOCK_UNAVAILABLE'}};
        return coordinator.hideMemoryArchiveEntry(contactId,entryKey,guard);
    };

    function newArchiveRevision() { return Date.now().toString(36) + Math.random().toString(36).slice(2); }

    // Explicit clear keeps the existing synchronous API and key formats.
    // Snapshot every dependency first; conditional rollback must not overwrite a
    // value written by another page. This is not a cross-tab atomic transaction.
    NS.clearConversationMemory = function (contactId, includeChat) {
        if (contactId == null || String(contactId).trim() === '') return false;
        var changes = new Map(), before = new Map(), applied = [];
        var authorized = memoryAccountGuard();
        var historyKey = 'chat_history_' + contactId, memoryKey = 'chat_memories_' + contactId;
        var lastKey = 'chat_last_summary_' + contactId, cursorKey = 'chat_summary_processed_' + contactId;
        var hiddenKey = archiveKey(contactId);
        function matches() {
            if (!authorized()) return false;
            for (var pair of before) {
                var key = pair[0], expected = applied.indexOf(key) >= 0 ? changes.get(key) : pair[1];
                if (localStorage.getItem(key) !== expected) return false;
            }
            return true;
        }
        try {
            if (!authorized()) return false;
            [PHONE_DATA_KEY,historyKey,memoryKey,lastKey,cursorKey,hiddenKey].forEach(function(key) {
                before.set(key,localStorage.getItem(key));
            });
            var raw = before.get(PHONE_DATA_KEY);
            var root = raw === null ? {} : JSON.parse(raw);
            if (!root || typeof root !== 'object' || Array.isArray(root)) return false;
            var bucket = Object.hasOwn(root,contactId) ? root[contactId] : null;
            if (bucket != null && (typeof bucket !== 'object' || Array.isArray(bucket))) return false;
            var history = [];
            if (!includeChat) {
                var primary = before.get(historyKey);
                if (primary !== null) history = JSON.parse(primary);
                else if (bucket && bucket.chat != null) history = bucket.chat.history;
                if (!Array.isArray(history)) return false;
            }
            if (bucket) {
                delete bucket.memories;
                if (includeChat) delete bucket.chat;
                if (!Object.keys(bucket).length) delete root[contactId];
                changes.set(PHONE_DATA_KEY, JSON.stringify(root));
            }
            changes.set(memoryKey, null);
            if (includeChat) changes.set(historyKey, null);
            changes.set(lastKey, null);
            changes.set(cursorKey, includeChat ? null : String(history.length));
            changes.set(hiddenKey, JSON.stringify({
                revision: newArchiveRevision(),
                hidden: archiveEntries(history).map(function(entry) { return entry.key; })
            }));
            for (var change of changes) {
                if (!matches()) throw Error('memory clear snapshot changed');
                var key = change[0], value = change[1];
                if (before.get(key) === value) continue;
                // Record the attempt before calling the adapter: a write may
                // commit and then throw. Verify actual bytes during rollback.
                applied.push(key);
                if (value === null) localStorage.removeItem(key);
                else localStorage.setItem(key,value);
                if (!matches()) throw Error('memory clear not verified');
            }
            if (!matches()) throw Error('memory clear not verified');
            return true;
        } catch (error) {
            while (applied.length) {
                var key = applied.pop(), original = before.get(key);
                try {
                    if (!authorized()) { emitStorageFailure(key,'RollbackAccountChanged'); continue; }
                    var current = localStorage.getItem(key);
                    if (current === original) continue;
                    if (current !== changes.get(key)) {
                        emitStorageFailure(key,'RollbackConflict'); continue;
                    }
                    if (original === null) localStorage.removeItem(key);
                    else localStorage.setItem(key,original);
                    if (localStorage.getItem(key) !== original) throw Error('rollback not verified');
                } catch (_) { emitStorageFailure(key,'RollbackFailed'); }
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
            if (!ok) console.warn('[PhoneStorage] duplicate-data compaction could not be saved');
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
        NS.rawSet('moments', list || []);
    };

    // 动态通知
    NS.getMomentsNotifications = function () {
        var v = NS.rawGet('moments_notifications', null);
        if (Array.isArray(v)) return v;
        return [];
    };

    NS.saveMomentsNotifications = function (list) {
        NS.rawSet('moments_notifications', list || []);
    };

    NS.pushMomentsNotification = function (entry) {
        var arr = NS.getMomentsNotifications();
        arr.unshift(entry);
        while (arr.length > 100) arr.pop();
        NS.saveMomentsNotifications(arr);
    };

    // 论坛通知
    NS.getForumNotifications = function () {
        var v = NS.rawGet('forum_notifications', null);
        if (Array.isArray(v)) return v;
        return [];
    };

    NS.saveForumNotifications = function (list) {
        NS.rawSet('forum_notifications', list || []);
    };

    // 财务记录（钱包）
    NS.getFinanceRecords = function () {
        var v = NS.rawGet('finance_records', null);
        if (Array.isArray(v)) return v;
        return [];
    };

    NS.saveFinanceRecords = function (list) {
        NS.rawSet('finance_records', list || []);
    };

    // API 配置
    NS.getApiConfig = function () {
        return NS.rawGet('api_settings', null) || {};
    };

    NS.saveApiConfig = function (cfg) {
        NS.rawSet('api_settings', cfg || {});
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
        NS.rawSet('api_profiles_v1', Array.isArray(list) ? list : []);
    };

    NS.getActiveProfileId = function () {
        var v = NS.rawGet('api_active_profile', '');
        return v ? String(v) : '';
    };

    NS.setActiveProfileId = function (id) {
        if (id) NS.rawSet('api_active_profile', String(id));
        else NS.rawRemove('api_active_profile');
    };

    // API 调用日志
    NS.getApiLogs = function () {
        var v = NS.rawGet('api_call_logs', null);
        if (Array.isArray(v)) return v;
        return [];
    };

    NS.pushApiLog = function (entry) {
        var logs = NS.getApiLogs();
        entry = entry || {};
        // 统一补齐展示所需字段，避免写入方遗漏导致时间/耗时显示异常
        if (entry.time == null) entry.time = Date.now();
        if (entry.duration == null) entry.duration = 0;
        logs.unshift(entry);
        while (logs.length > 50) logs.pop();
        NS.rawSet('api_call_logs', logs);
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
            VALIDATION_FAILED:'VALIDATION_FAILED'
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
                localStorage.setItem(key, serialized);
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
            try { localStorage.removeItem(key); return { state: 'ok' }; }
            catch (e) { return { state: 'error', error: e }; }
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
            return _probeToResult(probe, expectedShape);
        };

        R.rawSet = function (key, value, expectedSnapshot) {
            var role = memoryRoleFromKey(key);
            if (role !== null) {
                var list = memoryArray(value);
                if (!role.trim() || !list) return failResult(ERR.VALIDATION_FAILED,'memory requires a target and an array',false);
                return R.saveMemories(role,list,expectedSnapshot);
            }
            var out = _write(key, value);
            return _writeToResult(out, key);
        };

        R.rawRemove = function (key) {
            if (memoryRoleFromKey(key) !== null) return failResult(ERR.CONFLICT,'memory removal requires the domain API',false);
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

        // setRoot
        R.setRoot = function (root) {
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
                if (mem.state === 'ok') {
                    if (Array.isArray(mem.parsed)) {
                        return okResult({ items: mem.parsed },
                            { found: true, source: 'chat_memories_' + contactId });
                    }
                }
                if (mem.state === 'corrupt') {
                    return failResult(ERR.CORRUPT_DATA,
                        'chat_memories_' + contactId + ' corrupt', false, { raw: mem.raw });
                }
                if (bucket && bucket.memories != null) {
                    return okResult(bucket.memories, { found: true, source: 'phone_data_v2' });
                }
                return failResult(ERR.NOT_FOUND, 'memories data not found for ' + contactId, false);
            }

            if (bucket && bucket[appId] != null) {
                return okResult(bucket[appId],
                    { found: true, source: 'phone_data_v2' });
            }
            return failResult(ERR.NOT_FOUND, appId + ' not found for ' + contactId, false);
        };

        // setData —— 写入 phone_data_v2
        R.setData = function (contactId, appId, value) {
            var rootRes = R.getRoot();
            if (!rootRes.ok && rootRes.error.code !== ERR.NOT_FOUND) return rootRes;
            var root = rootRes.value || {};
            if (!root[contactId]) root[contactId] = {};
            root[contactId][appId] = value;
            return R.setRoot(root);
        };

        R.deleteData = function (contactId, appId) {
            var rootRes = R.getRoot();
            if (!rootRes.ok && rootRes.error.code !== ERR.NOT_FOUND) return rootRes;
            var root = rootRes.value || {};
            if (root[contactId] && root[contactId][appId] != null) {
                delete root[contactId][appId];
                if (!Object.keys(root[contactId]).length) delete root[contactId];
                return R.setRoot(root);
            }
            return okResult(true, { deleted: false });  // 本来就没有
        };

        /* ---------- 全局数组：characters / groups / worldbooks / moments / financeRecords ---------- */

        function _arrayGet(key) {
            var probe = _probe(key);
            return _probeToResult(probe, 'array');
        }
        function _arraySave(key, list) {
            return R.rawSet(key, Array.isArray(list) ? list : []);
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
            return okResult(probe.parsed, { found: true, source: 'myProfile' });
        };
        R.saveMyProfile = function (profile) {
            return R.rawSet('myProfile', profile || {});
        };

        /* ---------- Chat history / Memories（per-contact，旧 key 为主） ---------- */

        R.getChatHistory = function (contactId) {
            var key = 'chat_history_' + contactId;
            var probe = _probe(key);
            if (probe.state === 'unavailable') {
                return failResult(ERR.DB_UNAVAILABLE, 'chat history unavailable', true);
            }
            if (probe.state === 'corrupt' ||
                (probe.state === 'ok' && !_validChatHistory(probe.parsed))) {
                return failResult(ERR.CORRUPT_DATA, key + ' corrupt', false, { raw: probe.raw });
            }
            if (probe.state === 'ok') {
                return okResult(probe.parsed,
                    { found: true, source: key, raw: probe.raw });
            }

            // Only an absent primary permits a legacy read. Never inspect or
            // repair the old root to mask a damaged authoritative record.
            var legacy = _inspectLegacyChat(contactId);
            if (legacy.state === 'unavailable') {
                return failResult(ERR.DB_UNAVAILABLE, 'legacy chat storage unavailable', true);
            }
            if (legacy.state === 'corrupt') {
                return failResult(ERR.CORRUPT_DATA,
                    'phone_data_v2 chat history for ' + contactId + ' corrupt', false,
                    { raw: legacy.rootRaw });
            }
            if (legacy.state === 'ok') {
                return okResult(legacy.value,
                    { found: true, source: 'phone_data_v2', raw: legacy.rootRaw });
            }
            return failResult(ERR.NOT_FOUND, 'chat history not found for ' + contactId, false);
        };

        R.saveChatHistory = function (contactId, list, expectedPrimary, options) {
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
                (before.state === 'ok' && !_validChatHistory(before.parsed))) {
                return failResult(ERR.CORRUPT_DATA, 'chat history primary is corrupt', false);
            }
            if (expectedPrimary !== undefined && before.raw !== expectedPrimary) {
                return failResult(ERR.CONFLICT, 'chat history changed before append', true);
            }
            // A missing primary is not permission to initialize over a broken
            // or unreadable legacy recovery source. Callers that already read
            // and validated it may pass the exact original root for a CAS.
            var legacy = null;
            if (before.state === 'missing') {
                legacy = _inspectLegacyChat(contactId);
                if (legacy.state === 'unavailable') {
                    return failResult(ERR.DB_UNAVAILABLE, 'legacy chat storage unavailable', true);
                }
                if (legacy.state === 'corrupt') {
                    return failResult(ERR.CORRUPT_DATA, 'legacy chat history is corrupt', false);
                }
                if (options && options.expectedLegacyRoot !== undefined &&
                    legacy.rootRaw !== options.expectedLegacyRoot) {
                    return failResult(ERR.CONFLICT, 'legacy chat history changed before write', true);
                }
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
            // 普通保存沿用既有重复副本清理；显式旧同步追加要求原样保留 v2。
            if (!options || options.preserveLegacy !== true) {
                var rootRes = R.getRoot();
                if (rootRes.ok && rootRes.value) {
                    var root = rootRes.value;
                    var bucket = Object.prototype.hasOwnProperty.call(root, contactId)
                        ? root[contactId] : null;
                    if (bucket && bucket.chat != null) {
                        delete bucket.chat;
                        if (!Object.keys(bucket).length) delete root[contactId];
                        var sub = _write(PHONE_DATA_KEY, root);
                        if (sub.state !== 'ok') {
                            // 主 key 已写成功，phone_data_v2 写不回去不算致命
                            console.warn('[PhoneStorage.result] phone_data_v2 cleanup failed', sub.error);
                        }
                    }
                }
            }
            return okResult(true, { written: 'chat_history_' + contactId });
        };

        R.appendChatHistory = function (contactId, message) {
            if (typeof contactId !== 'string' || !contactId.trim() ||
                !_validChatMessage(message)) {
                return failResult(ERR.VALIDATION_FAILED, 'chat append requires a target and message', false);
            }
            var primary = _probe('chat_history_' + contactId);
            var history = [];
            var legacy = null;
            if (primary.state === 'unavailable') {
                return failResult(ERR.DB_UNAVAILABLE, 'chat history unavailable', true);
            }
            if (primary.state === 'corrupt' ||
                (primary.state === 'ok' && !_validChatHistory(primary.parsed))) {
                // Do not read phone_data_v2 after a bad primary.
                return failResult(ERR.CORRUPT_DATA,
                    'chat_history_' + contactId + ' corrupt', false, { raw: primary.raw });
            }
            if (primary.state === 'ok') {
                history = primary.parsed;
            } else {
                legacy = _inspectLegacyChat(contactId);
                if (legacy.state === 'unavailable') {
                    return failResult(ERR.DB_UNAVAILABLE, 'legacy chat storage unavailable', true);
                }
                if (legacy.state === 'corrupt') {
                    return failResult(ERR.CORRUPT_DATA, 'legacy chat history corrupt', false,
                        { raw: legacy.rootRaw });
                }
                if (legacy.state === 'ok') history = legacy.value;
            }
            if (message.mid != null && String(message.mid) !== '') {
                var mid = String(message.mid);
                var serializedMessage = JSON.stringify(message);
                for (var i = 0; i < history.length; i++) {
                    var existing = history[i];
                    if (existing && existing.mid != null && String(existing.mid) === mid) {
                        if (JSON.stringify(existing) !== serializedMessage) {
                            return failResult(ERR.CONFLICT, 'chat message mid already exists with different content', false);
                        }
                        return okResult(true, {
                            written: 'chat_history_' + contactId, alreadyPersisted: true, appended: 0
                        });
                    }
                }
            }
            return R.saveChatHistory(contactId, history.concat([message]), primary.raw, {
                preserveLegacy: true,
                expectedLegacyRoot: legacy ? legacy.rootRaw : undefined
            });
        };

        function validMemoryContact(contactId) {
            return (typeof contactId === 'string' && !!contactId.trim()) ||
                (typeof contactId === 'number' && Number.isFinite(contactId) && contactId !== 0);
        }

        R.getMemories = function (contactId) {
            if (!validMemoryContact(contactId)) {
                return failResult(ERR.VALIDATION_FAILED, 'memory requires a target', false);
            }
            var key = 'chat_memories_' + contactId;
            var probe = _probe(key);
            if (probe.state !== 'missing') return _probeToResult(probe, 'array');
            var rootRes = R.getRoot();
            if (!rootRes.ok) return rootRes;
            var root = rootRes.value;
            var bucket = Object.prototype.hasOwnProperty.call(root, contactId) ? root[contactId] : null;
            if (bucket != null && (typeof bucket !== 'object' || Array.isArray(bucket))) {
                return failResult(ERR.CORRUPT_DATA, 'legacy memory scope is invalid', false);
            }
            if (bucket && bucket.memories != null) {
                if (!Array.isArray(bucket.memories.items)) {
                    return failResult(ERR.CORRUPT_DATA, 'legacy memories must be an array', false);
                }
                return okResult(bucket.memories.items, { found: true, source: 'phone_data_v2' });
            }
            return failResult(ERR.NOT_FOUND, 'memories not found for ' + contactId, false);
        };

        R.saveMemories = function (contactId, list, expectedSnapshot) {
            if (!validMemoryContact(contactId) || !Array.isArray(list)) {
                return failResult(ERR.VALIDATION_FAILED, 'memory requires a target and an array', false);
            }
            var key = 'chat_memories_' + contactId;
            var before = _probe(key), previousList = [];
            if (before.state !== 'missing') {
                var existing = _probeToResult(before, 'array');
                if (!existing.ok) return existing;
                previousList = existing.value;
            } else {
                // Never initialize a new primary if the only recovery source is unreadable.
                var legacy = R.getMemories(contactId);
                if (!legacy.ok && legacy.error.code !== ERR.NOT_FOUND) return legacy;
                // Do not overwrite a primary that appeared during the legacy check.
                if (legacy.ok) previousList = legacy.value;
                if (legacy.ok && legacy.meta.source === key) {
                    return failResult(ERR.CONFLICT, 'memory primary appeared during migration', true);
                }
            }
            if (expectedSnapshot !== undefined && JSON.stringify(previousList)!==expectedSnapshot) {
                return failResult(ERR.CONFLICT,'memory snapshot changed',true);
            }
            if (JSON.stringify(protectedMemoryRecords(previousList)) !== JSON.stringify(protectedMemoryRecords(list))) {
                return failResult(ERR.CONFLICT, 'memory revision records require explicit review', false);
            }
            var expected;
            try { expected = JSON.stringify(list); } catch (error) {
                return failResult(ERR.VALIDATION_FAILED, 'memories cannot be serialized', false);
            }
            var latest = _probe(key);
            if (latest.state !== before.state || latest.raw !== before.raw) return failResult(ERR.CONFLICT,'memory primary changed',true);
            if (before.state==='missing') {
                var current = R.getMemories(contactId);
                if ((!current.ok && (!current.error || current.error.code!==ERR.NOT_FOUND)) ||
                    JSON.stringify(current.ok?current.value:[])!==JSON.stringify(previousList) ||
                    _probe(key).state!=='missing') return failResult(ERR.CONFLICT,'memory recovery source changed',true);
            }
            var out = _write(key, expected);
            if (out.state !== 'ok') return _writeToResult(out, key);
            var verified = _probe(key);
            if (verified.state !== 'ok' || verified.raw !== expected || !Array.isArray(verified.parsed)) {
                return failResult(ERR.DB_UNAVAILABLE, 'memory write not verified', true, {
                    writeMayHavePersisted: verified.state === 'unavailable' || verified.raw !== before.raw
                });
            }
            // Only a verified primary can authorize cleanup of a legacy duplicate.
            var rootRes = R.getRoot();
            if (rootRes.ok && rootRes.value) {
                var root = rootRes.value;
                var bucket = Object.prototype.hasOwnProperty.call(root, contactId) ? root[contactId] : null;
                if (bucket && typeof bucket === 'object' && !Array.isArray(bucket) && bucket.memories && Array.isArray(bucket.memories.items) &&
                    JSON.stringify(bucket.memories.items) === JSON.stringify(previousList)) {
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
            return R.rawSet('api_settings', cfg || {});
        };

        R.getActiveProfileId = function () {
            var probe = _probe('api_active_profile');
            if (probe.state === 'missing') return okResult('', { found: false });
            if (probe.state === 'corrupt') {
                // 这个 key 历史上可能直接存字符串而非 JSON，"corrupt" 不一定是真损坏
                return okResult(probe.raw, { found: true, source: 'api_active_profile', raw: probe.raw });
            }
            return okResult(String(probe.parsed || ''),
                { found: true, source: 'api_active_profile' });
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

    // 启动时安全回收旧版本双份保存的聊天/记忆数据，其他内容不作改动。
    try { NS.compactDuplicateData(); } catch (error) {
        console.warn('[PhoneStorage] storage compaction skipped', error);
    }

})(window);
