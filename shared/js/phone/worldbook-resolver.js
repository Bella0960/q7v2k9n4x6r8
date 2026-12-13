/* ============================================================
 * worldbook-resolver.js  —— 决定「一次模型请求该注入哪些世界书」
 *
 * 【2026-12-13 归并裁定（ARCH-DOMAIN-BOUNDARIES-20261212 增量 10 任务 04）】
 * 本模块为「挂载→选书」决策的未接线实现：全仓零生产消费者（增量 6 清单 +
 * context-consumer-contract 锁定）。生产链路唯一所有者是
 * RoleWorldbookBindings.filterBooks（经 MAOMAOChatRoleContext.buildWorldbookContext，
 * 服务 chat-detail 单聊/群聊、date/journey 线下 envelope、diary 消费方）。
 * 两套实现职责重叠：resolve({contactId, speakerContactId, ...}) 与
 * filterBooks 的挂载过滤语义等价（R54 显式挂载契约），本模块差异仅在
 * diagnostics 更丰富（bindingState/boundBy/includedIds）。
 * 处置：保留源码与本测试（worldbook-resolver.round25 / binding-scope），
 * 由 context-consumer-contract 锁定「零生产消费者」状态——防止其静默变成
 * 第二个决策源。如未来需要 diagnostics 能力，应把诊断字段并入
 * RoleWorldbookBindings.filterBooks 返回值，而不是复活本模块。
 *
 * 背景：
 *   世界书定义存在 phone_worldbooks（整库，所有角色共享同一份主数据），
 *   每本带 scope 字段：'global'（全局）| 'local'（局部）。
 *   挂载关系存在 chat_worldbooks_<contactId>（该会话挂载了哪几本）。
 *
 *   修复前 chat-detail.html 只在群聊分支过滤挂载，单聊直接注入整库；
 *   且 scope 字段在注入路径从未被读取 —— 结果是标记为「局部」的世界书
 *   会串进所有角色的对话，违反「禁止不同角色之间串人设」。
 *
 * 解析规则（唯一，单聊与群聊一致；R54 起统一为「显式挂载」契约）：
 *   1. scope === 'global' 的世界书也只有被显式挂载到本会话时才生效 ——
 *      不再无条件注入整库。未挂载的全局书与局部书一样不进入提示词，
 *      保证「不复活旧挂载」且不同会话之间不串设定。
 *   2. scope === 'local' 的世界书，**只有被显式挂载到本会话时才生效**。
 *   3. 挂载记录缺失 / 损坏 / 无 contactId → 视为「未挂载」，
 *      不注入任何书（fail-closed：宁可少注入，不可串角色）。
 *   4. 没有 scope 字段的旧数据同样按「需显式挂载」处理 ——
 *      与 worldbook.html 的 normalizeBook 兼容，老用户的书不会消失，
 *      但也不会绕过挂载校验自动进入其他角色。
 *   5. 群聊额外允许「本轮发言成员」用自己的挂载集合：
 *      传 speakerContactId 时，该成员本人挂载的局部书会并入本轮上下文，
 *      其它成员的局部书一律不读。同一本书被两级都挂载时只出现一次。
 *
 * 挂载记录兼容三种形态：
 *   ['wb_1', 'wb_2']              —— 当前写入形态
 *   { worldbookIds: ['wb_1'] }    —— WorldbookRepository 兼容形态
 *   其它（空对象 / 字符串 / 非数组）→ 视为损坏，按未挂载处理
 * ============================================================ */

(function (global) {
    'use strict';

    var BIND_PREFIX = 'chat_worldbooks_';

    function bindingKey(contactId) {
        return BIND_PREFIX + contactId;
    }

    /** 把挂载记录的原始值归一化为 { state, ids } */
    function normalizeBindings(raw) {
        if (raw === null || raw === undefined) {
            return { state: 'missing', ids: [] };
        }
        var value = raw;
        if (typeof value === 'string') {
            try { value = JSON.parse(value); } catch (e) {
                return { state: 'corrupt', ids: [] };
            }
        }
        if (Array.isArray(value)) {
            return {
                state: 'bound',
                ids: value
                    .filter(function (id) { return id !== null && id !== undefined && String(id) !== ''; })
                    .map(function (id) { return String(id); })
            };
        }
        if (value && typeof value === 'object' && Array.isArray(value.worldbookIds)) {
            // R25-03: 与 role-worldbook-bindings.getState 的 suspended 语义一致 ——
            // 显式 enabled:false 是用户 opt-out，不是"忘记填 scope"，不得据此放行局部书。
            if (value.enabled === false) {
                return { state: 'disabled', ids: [] };
            }
            return {
                state: 'bound',
                ids: value.worldbookIds
                    .filter(function (id) { return id !== null && id !== undefined && String(id) !== ''; })
                    .map(function (id) { return String(id); })
            };
        }
        return { state: 'corrupt', ids: [] };
    }

    /** 默认读取器：从 localStorage 读该会话的挂载记录 */
    function readBindingsFromStorage(contactId) {
        if (!contactId) return { state: 'missing', ids: [] };
        var raw = null;
        try {
            raw = global.localStorage ? global.localStorage.getItem(bindingKey(contactId)) : null;
        } catch (e) {
            return { state: 'corrupt', ids: [] };
        }
        return normalizeBindings(raw);
    }

    function isLocalOnly(book) {
        return !!book && typeof book === 'object' && book.scope === 'local';
    }

    // R25-01/02: 书本身被显式禁用时，无论 scope 或挂载状态都不进入注入。
    // 与 ChatContextPolicy.buildWorldbookInjectionText 的 book.enabled === false 跳过
    // 保持同一语义，让诊断 includedIds 与真实注入结果一致。
    function isDisabledBook(book) {
        return !!book && typeof book === 'object' && book.enabled === false;
    }

    /**
     * @param {Object} options
     *   books             {Array}    世界书全库（phone_worldbooks 的值）
     *   contactId         {String}   会话标识：单聊 = 角色 id，群聊 = 群 id
     *   speakerContactId  {String}   可选：本轮发言成员 id（仅群聊使用）
     *                                用来把该成员自己的局部书并入本轮上下文，
     *                                其它成员的局部书一律不读。
     *   readBindings      {Function} 可选，测试注入用；返回 { state, ids }
     * @returns {{ok:boolean, books:Array, diagnostics:Object}}
     */
    function resolve(options) {
        options = options || {};
        var books = Array.isArray(options.books) ? options.books : [];
        var contactId = options.contactId == null ? '' : String(options.contactId);
        var speakerContactId = options.speakerContactId == null ? '' : String(options.speakerContactId);
        var read = typeof options.readBindings === 'function'
            ? options.readBindings
            : global.RoleWorldbookBindings?.read
                ? function (id) {
                    var state = global.RoleWorldbookBindings.read(id);
                    return state.ok
                        ? { state: state.hasBinding ? 'bound' : 'missing', ids: state.ids }
                        : { state: 'corrupt', ids: [] };
                }
                : readBindingsFromStorage;

        // R25-05/06: 读取器抛错或返回异步对象时 fail-closed，不能让异常冒泡
        // 打断整轮聊天，也不能把 Promise 当成"已挂载"放行局部书。
        function safeReadBinding(id) {
            try {
                return normalizeBindingsResult(read(id));
            } catch (e) {
                return { state: 'corrupt', ids: [] };
            }
        }
        var binding = safeReadBinding(contactId);
        var speakerBinding = (speakerContactId && speakerContactId !== contactId)
            ? safeReadBinding(speakerContactId)
            : { state: 'not_provided', ids: [] };

        if (binding.state === 'corrupt' || speakerBinding.state === 'corrupt') {
            return { ok: false, code: 'worldbook-storage', books: [],
                diagnostics: { bindingState: binding.state, speakerBindingState: speakerBinding.state } };
        }
        var mounted = Object.create(null);
        function addIds(ids) { ids.forEach(function (id) { mounted[id] = true; }); }
        if (binding.state === 'bound') addIds(binding.ids);
        if (speakerBinding.state === 'bound') addIds(speakerBinding.ids);

        var conversationBound = binding.state === 'bound';
        var speakerBound = speakerBinding.state === 'bound';
        var anyBound = conversationBound || speakerBound;

        var conversationIds = Object.create(null);
        if (conversationBound) binding.ids.forEach(function (id) { conversationIds[id] = true; });
        var speakerIds = Object.create(null);
        if (speakerBound) speakerBinding.ids.forEach(function (id) { speakerIds[id] = true; });

        var kept = [];
        var includedIds = [];
        var excludedLocalIds = [];
        var speakerOnlyIds = [];
        var emittedIds = Object.create(null);

        var select = global.RoleWorldbookBindings?.selectMountedBooks;
        var candidates = select ? select(books, Object.keys(mounted)) : books;
        var selected = select ? new Set(candidates) : null;
        books.forEach(function (book) {
            if (!book || typeof book !== 'object') return;
            // R25-01/02: 禁用的书整本跳过，保留原库不变。
            if (isDisabledBook(book)) return;
            var id = book.id === null || book.id === undefined ? '' : String(book.id);
            // R25-04: 同一 id 即使重复出现在整库中，也只注入一次。
            if (id && emittedIds[id]) return;
            if (id) emittedIds[id] = true;

            // 局部书：必须被本会话（或本轮发言成员本人）显式挂载
            if (id && mounted[id] && (!selected || selected.has(book))) {
                kept.push(book);
                includedIds.push(id);
                if (!conversationIds[id] && speakerIds[id]) speakerOnlyIds.push(id);
                return;
            }
            if (id && isLocalOnly(book)) excludedLocalIds.push(id);
        });

        return {
            ok: true,
            books: kept,
            diagnostics: {
                contactId: contactId,
                speakerContactId: speakerContactId,
                bindingState: binding.state,
                speakerBindingState: speakerBinding.state,
                source: (binding.state === 'disabled' && speakerBinding.state === 'not_provided')
                    ? 'none' : (anyBound ? 'bound' : 'none'),
                boundBy: conversationBound && speakerBound
                    ? 'both'
                    : (speakerBound ? 'speaker' : (conversationBound ? 'conversation' : 'none')),
                mountedCount: binding.ids.length,
                speakerMountedCount: speakerBinding.ids.length,
                includedIds: includedIds,
                excludedLocalIds: excludedLocalIds,
                speakerOnlyIds: speakerOnlyIds
            }
        };
    }

    /** 允许注入的读取器直接返回原始记录或归一化结果 */
    function normalizeBindingsResult(result) {
        if (result && typeof result === 'object' && typeof result.state === 'string') return result;
        return normalizeBindings(result);
    }

    var api = {
        bindingKey: bindingKey,
        normalizeBindings: normalizeBindings,
        resolve: resolve
    };

    global.WorldbookResolver = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;

})(typeof window !== 'undefined' ? window : globalThis);
