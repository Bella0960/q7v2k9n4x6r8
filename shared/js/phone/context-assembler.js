/* MAOMAOContextAssembler v1 — unified context coordination entry (scene adapters).
 *
 * 归属：上下文协调层。只负责账号/角色/会话/群身份验证、按 12 步顺序协调既有领域
 * 接口（PhoneStorage.getCharacters / PhoneStorage.result 角色与群组读取、
 * MAOMAOChatRoleContext 角色上下文与世界书解析、RoleWorldbookBindings 绑定桥、
 * GroupMemoryEvents 群公开记忆白名单），并把各段结果（含错误）交给场景
 * 调用方。不拥有角色库、世界书、记忆、钱包、聊天消息的数据；不选择群发言者
 * （GroupChatPolicy/GroupGovernance/GroupGameSessions 既有机制负责）、不拼装
 * 最终 Prompt（场景 Prompt Builder 仍归各场景）、不做 IO 缓存、不复制领域算法。
 *
 * v1 场景：chat-single（单聊）、chat-group（群聊，增量 8）。赴约/其他应用场景
 * 返回 SCENE_ADAPTER_UNAVAILABLE，由各自后续增量接入。
 *
 * 硬失败（fail-closed，build 直接返回 {ok:false}）：账号身份无效、角色缺失、
 * 会话/群身份不匹配、发言者不属于群、群数据损坏或不可用（经 PhoneStorage.result
 * 真实契约区分 NOT_FOUND / CORRUPT_DATA / DB_UNAVAILABLE，不用退化为空数组的
 * 旧 getter 掩盖损坏）。软失败：各 section 内部错误被捕获为 {ok:false, code/error}
 * 交给调用方按既有错误路径处理，协调层不吞错、不降级重试。
 */
(function (global) {
  'use strict';

  var NS = global.MAOMAOContextAssembler = { version: 1 };

  var CONTEXT_VERSION = 1;
  var ACCOUNT_ID_PATTERN = /^MAO-[A-Z0-9]{12,24}$/;
  var CHAT_SINGLE = 'chat-single';
  var CHAT_GROUP = 'chat-group';
  var OFFLINE_WRITING = 'offline-writing';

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

  /* PhoneStorage.result 真实契约读取：区分 NOT_FOUND / CORRUPT_DATA /
   * DB_UNAVAILABLE，绝不退化成空数组掩盖损坏。result 适配器缺失时返回 null
   * 由调用方决定语义。 */
  function resultArray(storage, method) {
    if (!storage || !storage.result || typeof storage.result[method] !== 'function') return null;
    try {
      return storage.result[method]();
    } catch (_) {
      return { ok: false, error: { code: 'STORAGE_UNAVAILABLE' } };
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

  /* PhoneStorage.result 错误码 → 领域失败码映射（区分不存在/损坏/读取失败）。 */
  function mapStorageCode(code, domain) {
    if (code === 'NOT_FOUND') return domain + '_NOT_FOUND';
    if (code === 'CORRUPT_DATA') return domain + '_DATA_CORRUPT';
    return 'STORAGE_UNAVAILABLE';
  }

  function findGroupById(list, groupId) {
    var id = String(groupId == null ? '' : groupId);
    if (!id) return null;
    for (var i = 0; i < list.length; i += 1) {
      var group = list[i];
      if (group && !Array.isArray(group) && String(group.id) === id) return group;
    }
    return null;
  }

  function findMember(group, roleId) {
    var members = group && Array.isArray(group.members) ? group.members : [];
    var id = String(roleId == null ? '' : roleId);
    for (var i = 0; i < members.length; i += 1) {
      var member = members[i];
      if (member && !Array.isArray(member) && String(member.id) === id) return member;
    }
    return null;
  }

  /* offline-writing 场景（赴约/线下写作）：账号与角色身份验证后，把既有
   * MAOMAOChatRoleContext.buildSavedSourceEnvelope 的完整结果原样透传给调用方。
   * 赴约/线下业务（叙事、文风、历史快照、界面）仍归各自应用；协调层只验证
   * 身份并协调 envelope，不复制 envelope 内的世界书/协议/人设算法。
   * opts: { accountId, actingRoleId, conversationId, socialRole,
   *         envelope: buildSavedSourceEnvelope 的原始参数对象 } */
  function buildOfflineWriting(opts) {
    var warnings = [];

    // ---- 第 1 步：验证账号身份 ----
    var identity = readAccountIdentity();
    if (!identity.ok) return { ok: false, code: identity.code };
    var accountId = identity.accountId;
    var callerAccount = String(opts.accountId == null ? '' : opts.accountId).trim();
    if (callerAccount && accountId && callerAccount !== accountId) {
      return { ok: false, code: 'ACCOUNT_SCOPE_MISMATCH' };
    }

    // ---- 第 2 步：验证当前角色（result 契约，损坏不掩盖）----
    var actingRoleId = String(opts.actingRoleId == null ? '' : opts.actingRoleId).trim();
    if (!actingRoleId) return { ok: false, code: 'ROLE_NOT_SPECIFIED' };
    var storage = global.PhoneStorage;
    var rolesResult = resultArray(storage, 'getCharacters');
    if (rolesResult === null) return { ok: false, code: 'CHARACTER_SERVICE_UNAVAILABLE' };
    if (!rolesResult.ok) {
      return { ok: false, code: mapStorageCode(rolesResult.error && rolesResult.error.code, 'ROLE') };
    }
    var storedRole = findRoleById(rolesResult.value || [], actingRoleId);
    if (!storedRole) return { ok: false, code: 'ROLE_NOT_FOUND' };

    var roleContext = global.MAOMAOChatRoleContext;

    // ---- 第 5 步：角色人设 + 世界书 + 协议（buildSavedSourceEnvelope 直通；
    // envelope 内部已含账号作用域校验、群发言者校验、绑定桥与注入策略）----
    var envelope = { ok: false, code: 'SECTION_UNAVAILABLE' };
    if (!roleContext || typeof roleContext.buildSavedSourceEnvelope !== 'function') {
      envelope = { ok: false, code: 'CHAT_ROLE_CONTEXT_UNAVAILABLE' };
    } else {
      var env = capture(function () {
        return roleContext.buildSavedSourceEnvelope(opts.envelope || {});
      });
      envelope = env.ok ? env.value : { ok: false, code: 'ENVELOPE_READ_FAILED', error: env.error };
    }

    // ---- 边界登记 ----
    warnings.push('offline-writing-business-owned-by-date-app');
    warnings.push('history-snapshot-authority-remains-with-page');
    warnings.push('life-events-included-in-envelope-output');

    return {
      ok: true,
      accountId: accountId,
      accountMode: identity.mode,
      actingRoleId: actingRoleId,
      conversationId: String(opts.conversationId == null ? '' : opts.conversationId).trim(),
      scene: OFFLINE_WRITING,
      contextVersion: CONTEXT_VERSION,
      sections: {
        character: { ok: true, roleId: actingRoleId, resolvedVia: 'PhoneStorage.result.getCharacters' },
        userProfile: null,
        worldbook: envelope.ok ? { ok: true, worldbook: envelope.worldbook,
          activeBookCount: envelope.activeBookCount, worldbookPolicyReady: envelope.worldbookPolicyReady === true }
          : envelope,
        personalMemory: null,
        groupMemory: null,
        relationships: null,
        roleState: { ok: true, personaIncomplete: !!(envelope && envelope.persona === undefined &&
          roleContext && typeof roleContext.isPersonaIncomplete === 'function' &&
          roleContext.isPersonaIncomplete(opts.socialRole || storedRole)) },
        lifeEvents: null,
        appContext: null,
        sourceEnvelope: envelope
      },
      warnings: warnings
    };
  }

  /* chat-group 场景：本轮发言角色上下文 + 群身份/归属验证 + 群公开记忆白名单。
   * 发言者选择由既有机制（GroupChatPolicy/GroupGovernance/GroupGameSessions）
   * 完成——本适配器只验证，不重选。opts: {
   *   accountId, actingRoleId（本轮发言角色）, conversationId（=群 ID）, groupId,
   *   socialRole（发言角色档案，页面 resolveRole 结果）,
   *   worldbook: { role, speakerId, currentText, recentMessages, validateAlias },
   *   groupMemory: { activeGame, maxChars }
   * } */
  function buildChatGroup(opts) {
    var warnings = [];

    // ---- 第 1 步：验证账号身份 ----
    var identity = readAccountIdentity();
    if (!identity.ok) return { ok: false, code: identity.code };
    var accountId = identity.accountId;
    var callerAccount = String(opts.accountId == null ? '' : opts.accountId).trim();
    if (callerAccount && accountId && callerAccount !== accountId) {
      return { ok: false, code: 'ACCOUNT_SCOPE_MISMATCH' };
    }

    // ---- 第 2 步：验证当前发言角色（result 契约读取，损坏不掩盖）----
    var actingRoleId = String(opts.actingRoleId == null ? '' : opts.actingRoleId).trim();
    if (!actingRoleId) return { ok: false, code: 'ROLE_NOT_SPECIFIED' };
    var storage = global.PhoneStorage;
    var rolesResult = resultArray(storage, 'getCharacters');
    if (rolesResult === null) return { ok: false, code: 'CHARACTER_SERVICE_UNAVAILABLE' };
    if (!rolesResult.ok) {
      return { ok: false, code: mapStorageCode(rolesResult.error && rolesResult.error.code, 'ROLE') };
    }
    var storedRole = findRoleById(rolesResult.value || [], actingRoleId);
    if (!storedRole) return { ok: false, code: 'ROLE_NOT_FOUND' };

    // ---- 第 3 步：验证会话与群身份（群 ID 绝不能当成角色 ID；
    // conversationId 与 groupId 必须一致且指向真实存在的群）----
    var conversationId = String(opts.conversationId == null ? '' : opts.conversationId).trim();
    var groupId = String(opts.groupId == null ? '' : opts.groupId).trim();
    if (!groupId) return { ok: false, code: 'GROUP_NOT_SPECIFIED' };
    if (!conversationId) return { ok: false, code: 'CONVERSATION_NOT_SPECIFIED' };
    if (conversationId !== groupId) return { ok: false, code: 'CONVERSATION_MISMATCH' };
    var groupsResult = resultArray(storage, 'getGroups');
    if (groupsResult === null) return { ok: false, code: 'STORAGE_SERVICE_UNAVAILABLE' };
    if (!groupsResult.ok) {
      return { ok: false, code: mapStorageCode(groupsResult.error && groupsResult.error.code, 'GROUP') };
    }
    var group = findGroupById(groupsResult.value || [], groupId);
    if (!group) return { ok: false, code: 'GROUP_NOT_FOUND' };

    // ---- 第 4 步：发言者确实属于该群 ----
    var member = findMember(group, actingRoleId);
    if (!member) return { ok: false, code: 'SPEAKER_NOT_IN_GROUP' };

    var roleContext = global.MAOMAOChatRoleContext;

    // ---- 第 5 步：本轮发言角色资料（验证记录；fresh resolve 仍由页面既有调用完成）----
    var characterSection = { ok: true, roleId: actingRoleId,
      resolvedVia: 'PhoneStorage.result.getCharacters' };

    // ---- 群身份与发言者归属验证结果 ----
    var groupSection = { ok: true, groupId: groupId, speakerIsMember: true,
      memberCount: Array.isArray(group.members) ? group.members.length : 0 };

    // ---- 第 8 步：发言角色的人物关系与生活线（聊天域纯函数直通；
    // 其他成员的私人人设不进入本上下文——socialRole 只来自页面本轮发言者）----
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

    // ---- 第 6 步：本群及发言角色有权使用的世界书（group:true 直通；
    // 私人书隔离由 RoleWorldbookBindings/绑定桥负责，结果原样透传）----
    var worldbook = { ok: false, code: 'SECTION_UNAVAILABLE' };
    var wb = opts.worldbook || {};
    if (!roleContext || typeof roleContext.buildWorldbookContext !== 'function') {
      worldbook = { ok: false, code: 'CHAT_ROLE_CONTEXT_UNAVAILABLE' };
    } else {
      worldbook = capture(function () {
        return roleContext.buildWorldbookContext({
          role: wb.role,
          group: true,
          speakerId: String(wb.speakerId == null ? actingRoleId : wb.speakerId),
          conversationId: conversationId,
          validateAlias: String(wb.validateAlias == null ? conversationId : wb.validateAlias),
          currentText: String(wb.currentText || ''),
          recentMessages: Array.isArray(wb.recentMessages) ? wb.recentMessages : []
        });
      });
      if (worldbook.ok) worldbook = worldbook.value;
    }

    // ---- 第 7 步：群共同记忆（GroupMemoryEvents 公开白名单直通；
    // 发言者本人单聊记忆仍由页面按 memorySharing 规则处理，不在本段）----
    var groupMemory = { ok: false, code: 'SECTION_UNAVAILABLE' };
    var gm = opts.groupMemory || {};
    if (!(global.GroupMemoryEvents && typeof global.GroupMemoryEvents.getPublicPrompt === 'function')) {
      groupMemory = { ok: false, code: 'GROUP_MEMORY_UNAVAILABLE' };
    } else {
      var gmRead = capture(function () {
        return { text: global.GroupMemoryEvents.getPublicPrompt({
          groupId: groupId,
          activeGame: !!gm.activeGame,
          maxChars: Number(gm.maxChars) > 0 ? Number(gm.maxChars) : 440
        }) || '' };
      });
      groupMemory = gmRead.ok ? { ok: true, text: gmRead.value.text } :
        { ok: false, code: 'GROUP_MEMORY_READ_FAILED', error: gmRead.error };
    }

    // ---- 第 8 步：发言角色人设完整性 ----
    var personaIncomplete = { ok: false, code: 'SECTION_UNAVAILABLE' };
    if (!roleContext || typeof roleContext.isPersonaIncomplete !== 'function') {
      personaIncomplete = { ok: false, code: 'CHAT_ROLE_CONTEXT_UNAVAILABLE' };
    } else {
      var state = capture(function () {
        return { personaIncomplete: !!roleContext.isPersonaIncomplete(socialRole) };
      });
      personaIncomplete = state.ok ? { ok: true, personaIncomplete: state.value.personaIncomplete } :
        { ok: false, code: 'ROLE_STATE_READ_FAILED', error: state.error };
    }

    // ---- 第 7/9/10 步边界登记 ----
    if (!(global.MemoryRecall && typeof global.MemoryRecall.buildHistoricalRecallText === 'function')) {
      warnings.push('memory-recall-module-unavailable');
    }
    warnings.push('speaker-own-memory-handled-by-page-memory-sharing-rule');
    warnings.push('cross-app-events-not-consumed-v1');
    warnings.push('app-context-delegated-to-page-v1');
    warnings.push('user-profile-delegated-to-page-v1');
    warnings.push('life-events-included-in-relationships-text');

    return {
      ok: true,
      accountId: accountId,
      accountMode: identity.mode,
      actingRoleId: actingRoleId,
      conversationId: conversationId,
      groupId: groupId,
      scene: CHAT_GROUP,
      contextVersion: CONTEXT_VERSION,
      sections: {
        character: characterSection,
        userProfile: null,
        worldbook: worldbook,
        personalMemory: null,
        groupMemory: groupMemory,
        relationships: relationships,
        roleState: personaIncomplete,
        lifeEvents: null,
        appContext: null,
        group: groupSection
      },
      warnings: warnings
    };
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

    // ---- 场景适配器分发（chat-single / chat-group）----
    var scene = String(opts.scene || '');
    if (scene !== CHAT_SINGLE && scene !== CHAT_GROUP && scene !== OFFLINE_WRITING) {
      return { ok: false, code: 'SCENE_ADAPTER_UNAVAILABLE',
        message: 'ContextAssembler v1 支持 chat-single / chat-group / offline-writing 场景' };
    }
    if (scene === CHAT_GROUP) return buildChatGroup(opts);
    if (scene === OFFLINE_WRITING) return buildOfflineWriting(opts);

    var warnings = [];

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
