/* MAOMAOContextAssembler v1 — unified context coordination entry (scene adapters).
 *
 * 归属：上下文协调层。只负责账号/角色/会话身份验证、按 12 步顺序协调既有领域
 * 接口（PhoneStorage.getCharacters 角色库、MAOMAOChatRoleContext 角色上下文与
 * 世界书解析、RoleWorldbookBindings 绑定桥），并把各段结果（含错误）交给场景
 * 调用方。不拥有角色库、世界书、记忆、钱包、聊天消息的数据；不拼装最终
 * Prompt（场景 Prompt Builder 仍归各场景）；不做 IO 缓存、不复制任何领域算法。
 *
 * v1 场景：chat-single（单聊）。群聊/赴约/其他应用场景返回
 * SCENE_ADAPTER_UNAVAILABLE，由各自后续增量接入。
 *
 * 硬失败（fail-closed，build 直接返回 {ok:false}）：账号身份无效、角色缺失、
 * 会话身份不匹配。软失败：各 section 内部错误被捕获为 {ok:false, error} 交给
 * 调用方按既有错误路径处理（如聊天页的失败消息标记/重试），协调层不吞错、
 * 不降级重试。
 */
(function (global) {
  'use strict';

  var NS = global.MAOMAOContextAssembler = { version: 1 };

  var CONTEXT_VERSION = 1;
  var ACCOUNT_ID_PATTERN = /^MAO-[A-Z0-9]{12,24}$/;
  var CHAT_SINGLE = 'chat-single';

  function readAccountIdentity() {
    var doc = global.document;
    var meta = doc && typeof doc.querySelector === 'function'
      ? doc.querySelector('meta[name="mao-account-id"]') : null;
    var declared = meta && typeof meta.getAttribute === 'function'
      ? String(meta.getAttribute('content') || '').trim() : '';
    if (!declared) return { ok: true, accountId: '', mode: 'local' };
    var scope = global.__MAO_ACCOUNT_SCOPE__;
    if (!scope || scope.ready !== true) return { ok: false, code: 'ACCOUNT_SCOPE_UNAVAILABLE' };
    if (!ACCOUNT_ID_PATTERN.test(declared)) return { ok: false, code: 'ACCOUNT_IDENTITY_INVALID' };
    if (String(scope.accountId || '') !== declared) return { ok: false, code: 'ACCOUNT_SCOPE_MISMATCH' };
    return { ok: true, accountId: declared, mode: 'account' };
  }

  function charactersLoader() {
    var storage = global.PhoneStorage;
    if (!storage || typeof storage.getCharacters !== 'function') return null;
    try {
      var list = storage.getCharacters();
      return Array.isArray(list) ? list : null;
    } catch (_) {
      return null;
    }
  }

  function findRoleById(list, roleId) {
    var id = String(roleId == null ? '' : roleId);
    if (!id) return null;
    for (var i = 0; i < list.length; i += 1) {
      var role = list[i];
      if (role && !Array.isArray(role) && String(role.id) === id) return role;
    }
    return null;
  }

  function capture(fn) {
    try {
      return { ok: true, value: fn() };
    } catch (error) {
      return { ok: false, error: error };
    }
  }

  /* build(opts) — 唯一入口。
   * opts: {
   *   scene: 'chat-single',
   *   accountId:   调用方自报账号（仅校验用；权威来源是页面 meta + 作用域），
   *   actingRoleId, conversationId,
   *   fallbackRole:   页面既有角色快照（resolveRole 语义的 fallback），
   *   worldbook:   { role, speakerId, currentText, recentMessages, validateAlias },
   *   socialRole:  人物关系/生活线所属角色（chat-single = 当前发言角色）
   * }
   */
  NS.build = function (opts) {
    opts = opts || {};
    var warnings = [];

    // ---- 场景适配器（v1 仅 chat-single）----
    var scene = String(opts.scene || '');
    if (scene !== CHAT_SINGLE) {
      return { ok: false, code: 'SCENE_ADAPTER_UNAVAILABLE',
        message: 'ContextAssembler v1 仅支持 chat-single 场景' };
    }

    // ---- 第 1 步：验证账号身份（权威来源 = meta + __MAO_ACCOUNT_SCOPE__）----
    var identity = readAccountIdentity();
    if (!identity.ok) return { ok: false, code: identity.code };
    var accountId = identity.accountId;
    var callerAccount = String(opts.accountId == null ? '' : opts.accountId).trim();
    if (callerAccount && accountId && callerAccount !== accountId) {
      return { ok: false, code: 'ACCOUNT_SCOPE_MISMATCH' };
    }

    // ---- 第 2 步：验证当前角色（经角色库接口，不直读原始键）----
    var actingRoleId = String(opts.actingRoleId == null ? '' : opts.actingRoleId).trim();
    if (!actingRoleId) return { ok: false, code: 'ROLE_NOT_SPECIFIED' };
    var list = charactersLoader();
    if (list === null) return { ok: false, code: 'CHARACTER_SERVICE_UNAVAILABLE' };
    var storedRole = findRoleById(list, actingRoleId);
    if (!storedRole) return { ok: false, code: 'ROLE_NOT_FOUND' };

    // ---- 第 3 步：验证会话身份（chat-single 不变量：会话 = 角色本人）----
    var conversationId = String(opts.conversationId == null ? '' : opts.conversationId).trim();
    if (!conversationId) return { ok: false, code: 'CONVERSATION_NOT_SPECIFIED' };
    if (conversationId !== actingRoleId) return { ok: false, code: 'CONVERSATION_MISMATCH' };

    // ---- 第 4 步：数据读取权限 ----
    // 单聊自身数据由第 2 步角色归属覆盖；世界书绑定桥（RoleWorldbookBindings）
    // 内建 accountGuard，buildWorldbookContext 结果原样透传其 ok/code。

    var roleContext = global.MAOMAOChatRoleContext;
    var policy = global.MAOMAOChatRoleContext;

    // ---- 第 5 步：读取角色人设（存在性验证记录；fresh resolve 由页面既有
    // resolveRole 调用完成，避免同轮双读造成行为分叉）----
    var characterSection = { ok: true, roleId: actingRoleId,
      resolvedVia: 'PhoneStorage.getCharacters' };

    // ---- 第 8 步（先行捕获）：人物关系与生活线（聊天域纯函数直通）----
    var socialRole = opts.socialRole || storedRole;
    var relationships = { ok: false, code: 'SECTION_UNAVAILABLE' };
    if (!roleContext || typeof roleContext.buildCharacterSocialPrompt !== 'function') {
      relationships = { ok: false, code: 'CHAT_ROLE_CONTEXT_UNAVAILABLE' };
    } else {
      var social = capture(function () {
        return { text: roleContext.buildCharacterSocialPrompt(socialRole) };
      });
      relationships = social.ok ? { ok: true, text: social.value.text } :
        { ok: false, code: 'RELATIONSHIPS_READ_FAILED', error: social.error };
    }

    // ---- 第 6 步：解析世界书（MAOMAOChatRoleContext.buildWorldbookContext
    // 直通；参数由场景传入，错误结果原样透传给调用方既有处理路径）----
    var worldbook = { ok: false, code: 'SECTION_UNAVAILABLE' };
    var wb = opts.worldbook || {};
    if (!roleContext || typeof roleContext.buildWorldbookContext !== 'function') {
      worldbook = { ok: false, code: 'CHAT_ROLE_CONTEXT_UNAVAILABLE' };
    } else {
      worldbook = capture(function () {
        return roleContext.buildWorldbookContext({
          role: wb.role,
          group: false,
          speakerId: undefined,
          conversationId: conversationId,
          validateAlias: String(wb.validateAlias == null ? conversationId : wb.validateAlias),
          currentText: String(wb.currentText || ''),
          recentMessages: Array.isArray(wb.recentMessages) ? wb.recentMessages : []
        });
      });
      if (worldbook.ok) worldbook = worldbook.value;
    }

    // ---- 第 7 步：个人记忆（v1 边界：召回文本由聊天场景经 MemoryRecall
    // 构建——其参数依赖回合内历史与查询；本层不复制召回算法，只登记边界）----
    if (!(global.MemoryRecall && typeof global.MemoryRecall.buildHistoricalRecallText === 'function')) {
      warnings.push('memory-recall-module-unavailable');
    }

    // ---- 第 8 步：关系与角色状态 ----
    var personaIncomplete = { ok: false, code: 'SECTION_UNAVAILABLE' };
    if (!policy || typeof policy.isPersonaIncomplete !== 'function') {
      personaIncomplete = { ok: false, code: 'CHAT_ROLE_CONTEXT_UNAVAILABLE' };
    } else {
      var state = capture(function () {
        return { personaIncomplete: !!policy.isPersonaIncomplete(socialRole) };
      });
      personaIncomplete = state.ok ? { ok: true, personaIncomplete: state.value.personaIncomplete } :
        { ok: false, code: 'ROLE_STATE_READ_FAILED', error: state.error };
    }

    // ---- 第 9/10 步：跨应用事件与应用上下文（v1 单聊暂不消费，如实登记）----
    warnings.push('cross-app-events-not-consumed-v1');
    warnings.push('app-context-delegated-to-page-v1');
    warnings.push('user-profile-delegated-to-page-v1');
    warnings.push('personal-memory-recall-built-by-chat-scene-v1');
    warnings.push('group-memory-not-applicable-chat-single');
    warnings.push('life-events-included-in-relationships-text');

    return {
      ok: true,
      accountId: accountId,
      accountMode: identity.mode,
      actingRoleId: actingRoleId,
      conversationId: conversationId,
      scene: CHAT_SINGLE,
      contextVersion: CONTEXT_VERSION,
      sections: {
        character: characterSection,
        userProfile: null,
        worldbook: worldbook,
        personalMemory: null,
        groupMemory: null,
        relationships: relationships,
        roleState: personaIncomplete,
        lifeEvents: null,
        appContext: null
      },
      warnings: warnings
    };
  };
})(window);
