/* Chat role turn context: read-only policy for per-role persona freshness and legacy drift filtering. */
(function (global) {
  'use strict';

  function resolveRole(roleId, fallback, loader) {
    var id = String(roleId == null ? '' : roleId);
    if (!id || typeof loader !== 'function') return fallback || null;
    try {
      var fresh = loader(id);
      if (fresh && typeof fresh === 'object' && !Array.isArray(fresh) &&
          String(fresh.id) === id) return fresh;
    } catch (_) { /* leave persisted data unchanged; use the page's initial role */ }
    return fallback || null;
  }

  function isDigitalCharacter(role) {
    if (!role || typeof role !== 'object') return false;
    var origin = role.encounterOrigin || {};
    // Respect explicit digital identities (including custom characters, not only encounters).
    // Do not infer "robot" identity from an unrelated hobby, job, or old AI message.
    var species = [origin.species, role.species, role.race, role.identityType]
      .map(function (value) { return String(value || ''); }).join(' ');
    if (/仿生人|机器人|数字生命|数字居民|人工智能|智能体|AI\s*(?:助手|系统|模型)|聊天机器人/i.test(species)) return true;
    var persona = String(role.persona || role.prompt || '');
    return /(?:【(?:身份|物种|种族|角色类型)】|(?:身份|物种|种族|角色类型)\s*[:：])\s*[^\n]{0,35}(?:仿生人|机器人|数字生命|数字居民|人工智能|智能体|AI\s*助手)/i.test(persona);
  }

  // Only authored non-human identities may use age/life-cycle claims that would
  // otherwise be a model inventing a digital persona for an ordinary role.
  function hasAuthoredNonHumanIdentity(role) {
    if (!role || typeof role !== 'object') return false;
    if (isDigitalCharacter(role)) return true;
    var origin = role.encounterOrigin || {};
    var species = [origin.species, role.species, role.race, role.identityType]
      .map(function (value) { return String(value || ''); }).join(' ');
    var nonHuman = /(?:精灵|妖怪|妖族|魔族|吸血鬼|人鱼|神族|神明|鬼魂|幽灵|外星|兽人|龙族|不死族)/;
    if (nonHuman.test(species)) return true;
    var persona = String(role.persona || role.prompt || '');
    return /(?:【(?:身份|物种|种族)】|(?:身份|物种|种族)\s*[:：])\s*[^\n]{0,35}(?:精灵|妖族|魔族|吸血鬼|人鱼|神明|鬼魂|幽灵|外星人|兽人|龙族)/.test(persona);
  }

  // These specific first-person identity substitutions were missed by the
  // original generic-AI phrase matcher. They must not become canonical
  // conversation or learned voice samples for an ordinary character.
  function isSyntheticIdentityDrift(message, role) {
    if (!message || (message.role !== 'assistant' && message.role !== 'received')) return false;
    if (message.type && message.type !== 'text') return false;
    if (hasAuthoredNonHumanIdentity(role)) return false;
    var text = String(message.text || message.content || '').replace(/\s+/g, '');
    return /(?:我|自己)[^。！？\n]{0,30}(?:没有|不存在|不具备|没有什么)[^。！？\n]{0,24}(?:人类[^。！？\n]{0,9}(?:年龄|岁数)|年龄概念)/.test(text) ||
      /(?:我是|我还是|我其实是|我算是|我属于)[^。！？\n]{0,18}(?:数字居民|云端居民|虚拟居民|虚拟生命|数字生命)/.test(text) ||
      /(?:你可以|可以)把我当(?:成|作)[^。！？\n]{0,38}(?:随时陪你聊天|解答问题|答疑|聊天百宝箱)/.test(text);
  }

  function isBrokenAssistantIdentity(message) {
    if (!message || (message.role !== 'assistant' && message.role !== 'received')) return false;
    if (message.type && message.type !== 'text') return false;
    var text = String(message.text || message.content || '');
    // Filter only self-claims or leaked runtime lore, not normal AI-related topics.
    // The real chat can contain "我今天看了人工智能新闻" without being removed.
    return /(?:作为(?:一个|一名|一种)?(?:人工智能|AI|语言模型)|我(?:就|其实|本来|不过|只)?是[^\n]{0,115}?(?:AI\s*(?:助手|助理|模型|系统)|人工智能(?:助手|模型|系统|智能体)?(?=$|[，。,！!？?\s])|智能(?:聊天)?助手|聊天机器人|语言模型)|我(?:作为|的身份是)[^\n]{0,55}(?:AI\s*(?:助手|助理)|人工智能|语言模型)|我的[“”"']?家[“”"']?.{0,40}(?:云端|数字世界|对话框)|(?:我|自己)(?:的)?(?:家|住处).{0,35}(?:云端|代码|对话框)|我[^\n]{0,55}(?:躺|住|待|生活|存在)[^\n]{0,35}(?:服务器|云端|代码|对话框)|(?:官方设定|系统提示|角色设定).{0,24}(?:吐出来|出错|卡壳)|(?:后台|系统).{0,18}(?:指令|代码).{0,18}(?:说漏|吐出来))/i.test(text);
  }

  // The previously shipped generic AI greetings must not be reused as
  // context evidence for a human role. The voice learner owns the precise
  // phrase recognizer; do not create a broad keyword blacklist here.
  function isGenericContextContamination(message) {
    if (!message || (message.role !== 'assistant' && message.role !== 'received')) return false;
    if (message.type && message.type !== 'text') return false;
    var policy = global.ChatPresencePolicy;
    return !!(policy && typeof policy.isGenericAssistantBoilerplate === 'function' &&
      policy.isGenericAssistantBoilerplate(message.text || message.content || ''));
  }

  // The first on-screen hello created by older versions is app UI copy,
  // not evidence of how this user-authored person talks. Keep the message
  // exactly as saved and visible, but do not teach its generic tone to the AI.
  // Only the exact generated first line is excluded; an authored greeting or
  // the same words later in a conversation remain ordinary history.
  function isInitialGeneratedGreeting(message, role, index) {
    if (index !== 0 || !message || !role) return false;
    if (message.role !== 'assistant' && message.role !== 'received') return false;
    if (message.type && message.type !== 'text') return false;
    var name = String(role.name || '').trim();
    if (!name) return false;
    return String(message.text || message.content || '').trim() ===
      '你好，我是' + name + '！很高兴和你聊天。';
  }

  // Only the model-input view is filtered. Never delete, edit or relabel the
  // original saved messages; explicitly authored digital identities remain.
  function getModelHistory(history, role) {
    if (!Array.isArray(history) || isDigitalCharacter(role)) return history;
    var filtered = history.filter(function (item, index) {
      return !isInitialGeneratedGreeting(item, role, index) &&
        !isBrokenAssistantIdentity(item) &&
        !isGenericContextContamination(item) &&
        !isSyntheticIdentityDrift(item, role);
    });
    return filtered.length === history.length ? history : filtered;
  }

  // Treat mistaken old "I'm the AI" replies as non-canonical evidence only
  // for HUMAN characters. This is a read-only model-context view: original
  // group messages, names and memories are NEVER edited or removed from storage.
  function getGroupModelHistory(history, groupMembers, loadRole) {
    if (!Array.isArray(history)) return history;
    var members = Array.isArray(groupMembers) ? groupMembers : [];
    var filtered = history.filter(function (message) {
      if (!isBrokenAssistantIdentity(message) && !isGenericContextContamination(message)) return true;
      var roleId = String(message && message.memberId == null ? '' :
        message && message.memberId || '').trim();
      if (!roleId) {
        var name = String(message && message.name || '').trim();
        if (!name) return true;
        var matched = members.filter(function (member) {
          return member && (String(member.nickname || '').trim() === name ||
            String(member.name || '').trim() === name);
        });
        if (matched.length !== 1) return true;
        roleId = String(matched[0].id);
      }
      if (typeof loadRole !== 'function') return true;
      var role = null;
      try { role = loadRole(roleId); } catch (_) { return true; }
      // Explicitly digital characters are allowed to discuss their true identity.
      return !role || isDigitalCharacter(role);
    });
    return filtered.length === history.length ? history : filtered;
  }

  // Group chats share global lore plus books explicitly mounted on this group.
  // Do not expose another character's private local books when the group has no mounts.
  function selectWorldbooksForGroup(worldbooks, groupMountedIds) {
    if (!Array.isArray(worldbooks)) return [];
    var mounted = Object.create(null);
    (Array.isArray(groupMountedIds) ? groupMountedIds : []).forEach(function (id) {
      if (id != null) mounted[String(id)] = true;
    });
    return dedupeBooks(worldbooks.filter(function (book) {
      return book && typeof book === 'object' &&
        mounted[String(book.id)] === true;
    }));
  }

  // R28: 显式禁用的书不进入本轮；整库同 id 重复书只保留第一本。
  // 这两条与 ChatContextPolicy.buildWorldbookInjectionText 的过滤保持一致，
  // 使调用方拿到的集合与最终注入结果同源，条数/字符预算不被禁用书占用。
  function dedupeBooks(list) {
    var emitted = Object.create(null);
    return list.filter(function (book) {
      if (!book || typeof book !== 'object') return false;
      if (book.enabled === false) return false;
      var id = String(book.id);
      if (emitted[id]) return false;
      emitted[id] = true;
      return true;
    });
  }

  // 全局世界书保持全局可见；局部世界书必须属于当前角色绑定或当前会话挂载。
  // 缺失 scope 的旧世界书按历史全局规则保留，不更改已有资料结构。
  function selectWorldbooksForRole(worldbooks, role, mountedIds) {
    if (!Array.isArray(worldbooks)) return [];
    var wanted = Object.create(null);
    var selections = [].concat(
      Array.isArray(role && role.worldBookIds) ? role.worldBookIds : [],
      Array.isArray(mountedIds) ? mountedIds : []
    );
    selections.forEach(function (id) { if (id != null) wanted[String(id)] = true; });
    return dedupeBooks(worldbooks.filter(function (book) {
      return book && typeof book === 'object' &&
        wanted[String(book.id)] === true;
    }));
  }

  // Historical WorldbookRepository accepts BOTH persisted shapes:
  // ['book-a'] and {worldbookIds:['book-a'], enabled:true}.
  // A valid legacy object must not make chats silently lose role context.
  function parseWorldbookMountIds(raw) {
    if (raw == null) return [];
    var value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object' && Array.isArray(value.worldbookIds))
      return value.worldbookIds;
    throw new Error('invalid-worldbook-mounts');
  }

  // A group speaker can use their OWN attached local worldbooks, the group's
  // explicitly mounted books and globally visible books. Other members' private
  // local books do not enter this turn.
  // R28: speakerRole.worldBookIds only covers the character record. A speaker may
  // have mounted books through the legacy chat_worldbooks_<id> key only; the shared
  // binding bridge already resolves both sources, so read it to avoid silently
  // dropping the speaker's own lore. Caller may pass an explicit list to skip the read.
  function selectWorldbooksForGroupSpeaker(worldbooks, groupMountedIds, speakerRole, speakerMountedIds) {
    if (!Array.isArray(worldbooks)) return [];
    var speakerIds = [];
    if (Array.isArray(speakerMountedIds)) {
      speakerIds = speakerMountedIds;
    } else {
      speakerIds = Array.isArray(speakerRole && speakerRole.worldBookIds)
        ? speakerRole.worldBookIds.slice() : [];
      var roleId = speakerRole && speakerRole.id != null ? String(speakerRole.id).trim() : '';
      var bridge = global.RoleWorldbookBindings;
      if (roleId && bridge && typeof bridge.read === 'function') {
        try {
          var own = bridge.read(roleId, speakerRole);
          if (!own || !own.ok || !Array.isArray(own.ids)) throw new Error('speaker-worldbook-storage');
          speakerIds = own.ids;
        } catch (_) { throw new Error('speaker-worldbook-storage'); }
      }
    }
    var allow = Object.create(null);
    (Array.isArray(groupMountedIds) ? groupMountedIds : []).concat(speakerIds)
      .forEach(function (id) {
        if (id != null && String(id).trim()) allow[String(id)] = true;
      });
    return dedupeBooks(worldbooks.filter(function (book) {
      return book && typeof book === 'object' &&
        allow[String(book.id)] === true;
    }));
  }

  // An empty or name-only dossier is not a personality. Do not invent one.
  var MINIMAL_PERSONA_PROMPT = '注意：当前角色档案缺失，请保持简短回应，绝对不要自行编造姓名或职业。';
  function isPersonaIncomplete(role) {
    if (!role || typeof role !== 'object') return true;
    var raw = stripEncounterEditorNote(String(role.persona || role.prompt || '').trim(), role).trim();
    if (!raw) return true;
    var name = String(role.name || '').trim();
    if (!name) return false;
    var nameOnly = raw.replace(/^(?:姓名|名字|角色名)\s*[:：]\s*/, '')
      .replace(/[\s。.!！]+$/g, '').trim();
    return nameOnly === name;
  }

  // A name-only character has one authoritative display name, never a self-chosen alias.
  // This is a dynamic prompt section; it is NOT persisted to the user's persona.
  function buildWeakPersonaNameGuard(name) {
    var exactName = String(name == null ? '' : name).trim();
    if (!exactName) return '';
    return '【空白人设姓名锁定】你的名字就是' + exactName +
      '，你绝对不能给自己捏造其他名字。被问姓名时只说' + exactName +
      '；不要根据聊天历史里曾经编造的别名，自称新名字、昵称或曾用名。' +
      '档案未写明的职业、关系与经历不要虚构。';
  }

  // Check the exact messages passed to PhoneStream.chat, not a preliminary
  // prompt string. Do not log or persist the user's private source text.
  function validateFinalApiMessages(input) {
    input = input && typeof input === 'object' ? input : {};
    var missing = [];
    var messages = Array.isArray(input.messages) ? input.messages : [];
    var system = messages.length && messages[0] && messages[0].role === 'system'
      ? String(messages[0].content || '') : '';
    var role = input.role;
    var speakerId = String(input.speakerId == null ? '' : input.speakerId);
    var persona = String(input.persona || '').trim();
    var tone = String(input.tone || '').trim();
    var protocol = String(input.protocol || '').trim();
    var expanded = String(input.expandedProtocol || '').trim();
    var worldbook = String(input.worldbook || '').trim();
    if (!speakerId || !role || String(role.id) !== speakerId) missing.push('speaker-identity');
    var savedPersona = String(role && (role.persona || role.prompt) || '').trim();
    if (role && role.encounterOrigin && role.encounterOrigin.version === 1) {
      savedPersona = stripEncounterEditorNote(savedPersona, role).trim();
    }
    // Allow only the exact, explicit minimal instruction for an existing role
    // whose saved dossier is empty/name-only. Any richer saved persona must match
    // verbatim; missing role IDs are rejected above.
    if (isPersonaIncomplete(role)) {
      var weakNameGuard = buildWeakPersonaNameGuard(role && role.name);
      if (persona !== MINIMAL_PERSONA_PROMPT || system.indexOf(MINIMAL_PERSONA_PROMPT) === -1 ||
          !weakNameGuard || system.indexOf(weakNameGuard) === -1)
        missing.push('saved-role-persona');
    } else if (!savedPersona || !persona || persona !== savedPersona ||
               system.indexOf(persona) === -1) {
      missing.push('saved-role-persona');
    }
    var savedTone = String(role && (role.tone || role.speechStyle || role.speech) || '').trim();
    if (savedTone !== tone || (tone && system.indexOf(tone) === -1))
      missing.push('saved-role-tone');
    if (!protocol || !expanded || system.indexOf(expanded) === -1)
      missing.push('global-protocol');
    // Check the effective global identity seal, not merely the stored agreement.
    var globalGuard = String(global.MAOMAO_RP_IDENTITY_GUARD || '').trim();
    if (globalGuard && system.indexOf(globalGuard) === -1)
      missing.push('global-identity-seal');
    if (worldbook && system.indexOf(worldbook) === -1) missing.push('activated-worldbook');
    if (input.worldbookPolicyReady !== true) missing.push('worldbook-policy');
    if (!system) missing.push('system-message');
    return {
      ok: missing.length === 0, missing: missing,
      evidence: {
        personaChars: persona.length, toneChars: tone.length,
        protocolChars: protocol.length, worldbookChars: worldbook.length
      }
    };
  }

  // Shared online/offline worldbook projection. Storage is read-only; binding
  // decisions remain owned by RoleWorldbookBindings, activation by ChatContextPolicy.
  function buildWorldbookContext(options) {
    options = options || {};
    var store = options.storage || global.localStorage;
    var bridge = options.bindingBridge || global.RoleWorldbookBindings;
    var policy = options.contextPolicy || global.ChatContextPolicy;
    var identity = global.document?.querySelector?.('meta[name="mao-account-id"]')?.content;
    if (identity && (global.__MAO_ACCOUNT_SCOPE__?.ready !== true ||
        global.__MAO_ACCOUNT_SCOPE__.accountId !== identity)) return {ok:false,code:'account-scope'};
    if (!store || !bridge || typeof bridge.filterBooks !== 'function')
      return {ok:false,code:'worldbook-binding-policy'};
    if (!policy || typeof policy.buildWorldbookInjectionText !== 'function')
      return {ok:false,code:'worldbook-policy'};
    var books, chosen, role = options.role;
    try {
      var raw = Object.prototype.hasOwnProperty.call(options, 'rawBooks')
        ? options.rawBooks : store.getItem('phone_worldbooks');
      books = raw == null ? [] : JSON.parse(raw);
      if (!Array.isArray(books)) throw Error('books');
      var conversationId = String(options.conversationId || (role && role.id) || '');
      if (options.validateAlias)
        parseWorldbookMountIds(store.getItem('chat_worldbooks_' + options.validateAlias));
      if (options.group) {
        var speakerId = String(options.speakerId == null ? (role && role.id || '') : options.speakerId);
        if (!speakerId || !conversationId || !role || String(role.id) !== speakerId ||
            typeof bridge.read !== 'function' || typeof bridge.selectMountedBooks !== 'function')
          throw Error('speaker');
        // Never let an override or a legacy mount resurrect a deleted role.
        // Check the current persisted group and character, not a page snapshot.
        var rolesRaw = store.getItem('ai_custom_characters');
        var groupsRaw = store.getItem('phone_groups');
        var roles = rolesRaw == null ? [] : JSON.parse(rolesRaw);
        var groups = groupsRaw == null ? [] : JSON.parse(groupsRaw);
        if (!Array.isArray(roles) || !Array.isArray(groups)) throw Error('group-source');
        var currentRoles = roles.filter(function (item) {
          return item && String(item.id) === speakerId;
        });
        var currentGroups = groups.filter(function (item) {
          return item && String(item.id) === conversationId;
        });
        if (currentRoles.length !== 1 || currentGroups.length !== 1 ||
            !Array.isArray(currentGroups[0].members) ||
            currentGroups[0].members.filter(function (member) {
              return member && String(member.id) === speakerId;
            }).length !== 1) return {ok:false,code:'group-speaker'};
        var own = bridge.read(speakerId);
        var group = bridge.read(conversationId);
        if (!own.ok || !own.role || String(own.role.id) !== speakerId ||
            !group.ok || !Array.isArray(own.ids) || !Array.isArray(group.ids)) throw Error('binding-read');
        if (store.getItem('ai_custom_characters') !== rolesRaw ||
            store.getItem('phone_groups') !== groupsRaw) return {ok:false,code:'group-speaker'};
        chosen = bridge.selectMountedBooks(books, group.ids.concat(own.ids));
      } else {
        var selected = bridge.filterBooks(conversationId, books, role);
        if (!selected || !selected.ok || !Array.isArray(selected.books)) throw Error('binding-read');
        chosen = selected.books;
      }
    } catch (_) { return {ok:false,code:'worldbook-storage'}; }
    var maxEntries = Math.max(1, chosen.reduce(function(total, book) {
      return total + (Array.isArray(book.entries) && book.entries.length ? book.entries.length : 1);
    }, 0));
    try {
      var worldbook = policy.buildWorldbookInjectionText(chosen, {
        completeEntries:true, currentText:String(options.currentText || ''),
        recentMessages:Array.isArray(options.recentMessages) ? options.recentMessages.slice(-8) : [],
        maxEntries:maxEntries, maxChars:1000000
      });
      return {ok:true,worldbook:worldbook,activeBookCount:chosen.length};
    } catch (_) { return {ok:false,code:'worldbook-activation'}; }
  }

  // All independent chat routes (including the two offline modes) use the same
  // verified persisted sources and the same activation/mount rules.
  function buildSavedSourceEnvelope(options) {
    options = options && typeof options === 'object' ? options : {};
    var store = options.storage || global.localStorage;
    var role = options.role;
    var policy = options.contextPolicy || global.ChatContextPolicy;
    if (!store || !role || !String(role.id || '').trim()) return {ok:false,code:'role'};
    var identity = global.document?.querySelector?.('meta[name="mao-account-id"]')?.content;
    if (identity && (global.__MAO_ACCOUNT_SCOPE__?.ready !== true ||
        global.__MAO_ACCOUNT_SCOPE__.accountId !== identity)) return {ok:false,code:'account-scope'};
    var group = options.group;
    if (group && (!group.id || !Array.isArray(group.members) ||
        !group.members.some(function (member) { return member && String(member.id) === String(role.id); }))) {
      return {ok:false,code:'group-speaker'};
    }
    var minimalPersona = isPersonaIncomplete(role);
    var persona = minimalPersona ? MINIMAL_PERSONA_PROMPT
      : stripEncounterEditorNote(String(role.persona || role.prompt || '').trim(), role).trim();
    var tone = String(role.tone || role.speechStyle || role.speech || '').trim();
    var rawProtocol, rawBooks;
    var sources = Array.isArray(options.settingsSources) ? options.settingsSources : null;
    var omitWorldbook = !!sources && !sources.includes('worldbook');
    try {
      rawProtocol = String(store.getItem('chat_rp_protocol_') || '').trim();
      rawBooks = omitWorldbook ? null : store.getItem('phone_worldbooks');
    } catch (_) { return {ok:false,code:'storage'}; }
    // An incomplete dossier may substitute only its persona, never the global RP contract.
    // Source switches can narrow the saved scope only. Identity guards remain mandatory.
    if (sources && !sources.includes('persona')) persona = MINIMAL_PERSONA_PROMPT;
    if (sources && !sources.includes('protocol')) rawProtocol = '';
    var protocol = rawProtocol ||
      String(options.defaultProtocol || global.MAOMAO_RP_DEFAULT_PROTOCOL || '').trim();
    if (!protocol) return {ok:false,code:'protocol'};
    if (!policy || typeof policy.buildWorldbookInjectionText !== 'function')
      return {ok:false,code:'worldbook-policy'};
    // The online editor, chat settings and offline routes must use the SAME
    // explicit binding decision. The legacy union reader here could resurrect
    // a role's stale worldBookIds after the user disabled/cleared the mount.
    var bridge = options.bindingBridge || global.RoleWorldbookBindings;
    if (!bridge || typeof bridge.filterBooks !== 'function')
      return {ok:false,code:'worldbook-binding-policy'};
    var lore = omitWorldbook ? {ok:true,worldbook:'',activeBookCount:0} : buildWorldbookContext({
      storage:store, rawBooks:rawBooks, role:role,
      conversationId:String(group ? group.id : (options.conversationId || role.id)),
      speakerId:role.id, group:!!group, bindingBridge:bridge, contextPolicy:policy,
      currentText:options.currentText, recentMessages:options.recentMessages
    });
    if (!lore.ok) return lore;
    var worldbook = sources && !sources.includes('worldbook') ? '' : lore.worldbook;
    if(worldbook.length>32000)return {ok:false,code:'worldbook-too-long'};
    var name = String(role.name || '').trim();
    var userName = String(options.userName || '').trim() || '未知';
    var memory = sources && !sources.includes('memory') ? '' : String(options.memory || role.memory || '').trim();
    var expanded = protocol
      .replace(/\{\{char\}\}/g,name)
      .replace(/\{\{user\}\}/g,userName)
      .replace(/\{\{persona\}\}/g,persona)
      .replace(/\{\{memory\}\}/g,memory || '暂无')
      .replace(/\{\{worldbook\}\}/g,worldbook || '暂无世界书');
    // The saved agreement remains byte-for-byte intact; only the effective turn
    // receives the global role seal ahead of custom or default protocol content.
    var globalGuard = String(global.MAOMAO_RP_IDENTITY_GUARD || '').trim();
    if (globalGuard && !expanded.startsWith(globalGuard))
      expanded = globalGuard + '\n\n' + expanded;
    if (minimalPersona) {
      var nameGuard = buildWeakPersonaNameGuard(name);
      if (!nameGuard) return {ok:false,code:'speaker-name'};
      expanded = nameGuard + '\n\n' + expanded;
    }
    return {ok:true,role:role,persona:persona,tone:tone,protocol:protocol,
      expandedProtocol:expanded,worldbook:worldbook,
      worldbookPolicyReady:true,activeBookCount:lore.activeBookCount,
      budgetPrompt: function (required, optional) {
        var context = global.PhoneContext;
        return context?.budgetPrompt
          ? context.budgetPrompt(required, optional)
          : {ok:false,code:'context-budget-unavailable'};
      }};
  }

  // Every generated message must use the user's saved context, not a generic fallback.
  // Validate the final payload, after all feature prompts have been appended.
  // Worldbooks can validly be empty when no entry is activated by the current topic.
  function validatePersonaRequest(input) {
    input = input && typeof input === 'object' ? input : {};
    var missing = [];
    var role = input.role;
    var persona = String(input.persona || '').trim();
    var protocol = String(input.protocol || '').trim();
    var expandedProtocol = String(input.expandedProtocol || '').trim();
    var worldbook = String(input.worldbook || '').trim();
    var systemPrompt = String(input.systemPrompt || '');
    if (!role || typeof role !== 'object' || !String(role.id || '').trim()) missing.push('character');
    if (isPersonaIncomplete(role) && persona !== MINIMAL_PERSONA_PROMPT)
      missing.push('minimal-persona');
    if (!persona) missing.push('persona');
    if (!protocol || !expandedProtocol || (expandedProtocol && systemPrompt.indexOf(expandedProtocol) < 0)) missing.push('protocol');
    if (persona && systemPrompt.indexOf(persona) < 0) missing.push('persona-not-in-request');
    if (input.worldbookPolicyReady !== true) missing.push('worldbook-policy');
    if (worldbook && systemPrompt.indexOf(worldbook) < 0) missing.push('worldbook-not-in-request');
    return { ok: missing.length === 0, missing: missing };
  }

  // 旧版邂逅人物档案末行含“创作说明/正式聊天前”等编辑器提示。
  // 它不是人物经历，不应被模型当成自我身份。只移除系统生成的那一行，不改已保存的人设。
  function stripEncounterEditorNote(persona, role) {
    var text = String(persona == null ? '' : persona);
    if (!role || !role.encounterOrigin || role.encounterOrigin.version !== 1) return text;
    return text.split(/\r?\n/).filter(function (line) {
      return !/^\s*【创作说明】以上为简要原创设定。正式聊天前可在角色档案补全经历、习惯、动机与表达方式。\s*$/.test(line);
    }).join('\n');
  }

  // Reinforce authored facts at the point of generation, not a fabricated age.
  // The saved persona, worldbooks and global protocol remain authoritative.
  function buildIdentityAnswerGuidance(role) {
    if (!role || typeof role !== 'object') return '';
    var lines = [
      '[角色身份答问边界]',
      '当对方问你是谁、几岁、做什么时，直接按当前已保存的角色资料、世界书和全局人设协议自然回答；不要改用客服介绍或功能推销。',
      '档案未给出的个人事实不能凭空编造；不知道年龄不等于没有人类年龄。'
    ];
    if (role.age != null && String(role.age).trim()) {
      lines.push('已保存年龄字段：' + String(role.age).trim().slice(0, 80) + '。回答年龄时以此字段及完整人设为准。');
    }
    if (!hasAuthoredNonHumanIdentity(role)) {
      lines.push('除非用户已保存的设定明确如此，不要凭空给角色新增“数字居民”“云端生命”“没有人类年龄概念”等身份。');
    }
    return lines.join('\n');
  }

  // Direct online replies need the same high-confidence role-identity barrier
  // as online groups. The system prompt and saved persona can be correct while
  // the model still emits a generic assistant introduction. This is a pure
  // check: never modify/delete stored history or a role's saved identity.
  function validateDirectOnlineReply(input) {
    input = input && typeof input === 'object' ? input : {};
    var role = input.role;
    var reply = String(input.text || '').trim();
    if (!role || role.id == null || !String(role.id).trim())
      return {ok:false,code:'speaker'};
    if (!reply) return {ok:false,code:'empty'};
    // A character explicitly authored as digital is allowed to identify as AI.
    if (isDigitalCharacter(role)) return {ok:true};
    var candidate = {role:'assistant',text:reply};
    if (isBrokenAssistantIdentity(candidate) || isGenericContextContamination(candidate) ||
        isSyntheticIdentityDrift(candidate, role))
      return {ok:false,code:'identity-drift'};
    return {ok:true};
  }

  // A successful HTTP response is not proof that the generated group message
  // actually belongs to its saved speaker. Only block clear, high-confidence
  // drift; never rewrite the person's persisted messages or custom persona.
  function validateGroupOnlineReply(input) {
    input = input && typeof input === 'object' ? input : {};
    var role = input.role;
    var reply = String(input.text || '').trim();
    if (!role || role.id == null || !String(role.id).trim()) return {ok:false,code:'speaker'};
    if (!reply) return {ok:false,code:'empty'};
    // Custom digital / robot characters are allowed to describe themselves as such.
    if (isDigitalCharacter(role)) return {ok:true};
    var candidate = {role:'assistant',text:reply};
    if (isBrokenAssistantIdentity(candidate) || isGenericContextContamination(candidate)) {
      return {ok:false,code:'identity-drift'};
    }

    // Casual invitations such as "有没有人想玩游戏" should elicit a personal
    // answer, not a model's numbered service catalogue. An explicit request
    // for a list, options, instructions or recommendations remains permitted.
    var question = String(input.latestUserText || '');
    var asksForList = /(?:列(?:出|表|举)|清单|菜单|推荐(?:几|一些|几款|几种)|有哪些|有哪几|多少种|分[几0-9一二三四五六七八九十]?(?:步|点)|步骤|攻略|教程|选项|规则|玩法介绍)/.test(question);
    var numbered = (reply.match(/(?:^|[\n\r]|\s)\d{1,2}[.、)]\s*\S/g) || []).length;
    var heavyBold = (reply.match(/\*\*[^*\n]{1,90}\*\*/g) || []).length;
    if (!asksForList && reply.length >= 150 && numbered >= 3 && heavyBold >= 2) {
      return {ok:false,code:'unsolicited-menu'};
    }
    return {ok:true};
  }

  /* ========== 聊天控制器契约：主角色社会上下文（chat-detail 委托） ========== */

  // 从 chat-detail 页面内联迁出（2026-12-12 ARCH-DOMAIN-BOUNDARIES-20261212 P0 增量 5）。
  // 归属：聊天域角色上下文模块（本文件），不是通用 PhoneContext——PhoneContext 继续只承担
  // 通用共享能力，聊天专属上下文归聊天域协调。与 phone_context.js 内 buildPhoneRoleContext
  // 专用变体（buildRelationshipNetworkText / buildCharacterLifeText）刻意保持各自线上输出：
  // 本契约输出逐字符一致（主角色前缀标题、逐字段 420/160/360 上限、30 名 NPC、
  // lifeLine 1100、12 条生活事件）。纯函数无 IO；聊天页在域模块缺失时失败闭口，
  // 禁止页面回退自建实现。
  function buildCharacterSocialPrompt(role) {
    if (!role || typeof role !== 'object') return '';
    var lines = [];
    var speechStyle = String(role.tone || role.speechStyle || role.speech || '').trim();
    if (speechStyle) lines.push('【主角色说话与表达习惯】\n' + speechStyle);
    var npcs = Array.isArray(role.npcCharacters) ? role.npcCharacters : [];
    var awarenessLabels = {
      known: '用户已认识此人',
      heard: '用户听说过此人，但不代表熟悉或见过',
      unknown: '用户尚未认识此人'
    };
    var categoryLabels = {
      family: '家人',
      friend: '朋友',
      work: '工作 / 学习',
      other: '其他关系'
    };

    if (npcs.length) {
      lines.push('【主角色的人物关系网络】');
      npcs.slice(0, 30).forEach(function (npc) {
        if (!npc || !String(npc.name || '').trim()) return;
        var relation = String(npc.relation || categoryLabels[npc.category] || '其他关系').trim();
        var category = categoryLabels[npc.category] || '其他关系';
        var awareness = awarenessLabels[npc.awareness] || awarenessLabels.known;
        lines.push('人物：' + String(npc.name).trim() + '；关系：' + relation + '；分类：' + category + '；' + awareness + '。');
        [
          ['身份 / 职业', npc.profession],
          ['性格', npc.personality],
          ['背景', npc.background],
          ['与主角色的相处方式', npc.relationNotes],
          ['与其他人物的关系', npc.connections],
          ['说话习惯', npc.speechStyle],
          ['个人生活与近况', npc.currentStatus]
        ].forEach(function (field) {
          var value = String(field[1] || '').trim();
          if (value) lines.push(field[0] + '：' + value.slice(0, 420));
        });
      });
      lines.push('人物关系规则：这些人是主角色生活中的独立个体，也有自己的生活与关系。严格依据档案，不擅自编造既成事实或共同经历。用户已认识的人可以在合适语境自然提起；用户听说过的人不代表熟悉；用户尚未认识的人不能被说成用户的熟人，若要引入应先自然介绍。不要每轮强行提 NPC，也不要逐条背诵档案。');
    }

    var lifeLine = String(role.lifeLine || '').trim();
    if (lifeLine) lines.push('【主角色生活状态与长期安排】\n' + lifeLine.slice(0, 1100));

    var events = Array.isArray(role.lifeEvents) ? role.lifeEvents.slice() : [];
    var statusLabels = { planned: '计划中', ongoing: '进行中', done: '已发生' };
    events.sort(function (a, b) {
      return String(b.date || '').localeCompare(String(a.date || ''))
        || Number(b.createdAt || 0) - Number(a.createdAt || 0);
    });
    if (events.length) {
      lines.push('【主角色近期生活事件】');
      events.slice(0, 12).forEach(function (item) {
        if (!item || !String(item.title || '').trim()) return;
        lines.push('事件：' + String(item.title).trim()
          + (item.date ? '；日期：' + String(item.date) : '')
          + (statusLabels[item.status] ? '；状态：' + statusLabels[item.status] : ''));
        if (item.people) lines.push('涉及人物：' + String(item.people).slice(0, 160));
        if (item.detail) lines.push('事件细节：' + String(item.detail).slice(0, 360));
      });
    }

    if (!lines.length) return '';
    lines.push('生活连续性规则：把人物关系和生活线当作持续背景，而不是固定播报任务。计划中的事件不能说成已完成，过去事件不能随意改写；仅在话题相关、角色确实想到或适合分享时自然提起。');
    return lines.join('\n');
  }

  global.MAOMAOChatRoleContext = Object.freeze({
    version: 1,
    resolveRole: resolveRole,
    stripEncounterEditorNote: stripEncounterEditorNote,
    getModelHistory: getModelHistory,
    getGroupModelHistory: getGroupModelHistory,
    MINIMAL_PERSONA_PROMPT: MINIMAL_PERSONA_PROMPT,
    buildWeakPersonaNameGuard: buildWeakPersonaNameGuard,
    isPersonaIncomplete: isPersonaIncomplete,
    selectWorldbooksForRole: selectWorldbooksForRole,
    selectWorldbooksForGroup: selectWorldbooksForGroup,
    selectWorldbooksForGroupSpeaker: selectWorldbooksForGroupSpeaker,
    parseWorldbookMountIds: parseWorldbookMountIds,
    buildWorldbookContext: buildWorldbookContext,
    buildSavedSourceEnvelope: buildSavedSourceEnvelope,
    validateFinalApiMessages: validateFinalApiMessages,
    validatePersonaRequest: validatePersonaRequest,
    isBrokenAssistantIdentity: isBrokenAssistantIdentity,
    buildIdentityAnswerGuidance: buildIdentityAnswerGuidance,
    validateDirectOnlineReply: validateDirectOnlineReply,
    validateGroupOnlineReply: validateGroupOnlineReply,
    buildCharacterSocialPrompt: buildCharacterSocialPrompt
  });
})(window);
