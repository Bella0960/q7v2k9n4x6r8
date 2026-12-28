/* MAOMAO Chat Context Policy
 * Pure conversion of saved chat messages into the legacy OpenAI history format.
 * No DOM, storage, API calls, or mutations of the original message objects.
 */
(function (global) {
  'use strict';
  // Withdrawn segments (hiddenSegments) must never reach this reader raw;
  // project via ChatMessagePolicy, fail closed when it is not loaded.
  function hasHiddenSegments(message) {
    var raw = message && message.hiddenSegments;
    return raw != null && raw !== false && raw !== 0 && raw !== '' &&
      !(Array.isArray(raw) && !raw.length);
  }
  function visibleRawText(message, raw) {
    if (!hasHiddenSegments(message)) return raw;
    var policy = global.ChatMessagePolicy;
    if (!policy || typeof policy.visibleSegmentText !== 'function') return '';
    var visible = policy.visibleSegmentText(message);
    // A mark is present but the policy projected nothing (malformed mark):
    // fail closed instead of falling back to the raw text.
    return visible === null ? '' : visible;
  }
  // Quote suppression must not depend on ChatMessagePolicy being loaded:
  // several pages load this file without it. Local mirror of
  // ChatMessagePolicy.isQuoteWithdrawn (keep semantics in sync): whole-
  // message withdrawal, malformed marks, and quotes whose segment cannot
  // be located (no #index) all suppress when the source has hidden marks.
  function quoteWithdrawnLocal(quote, source) {
    if (!quote || !source) return false;
    if (source.hiddenInV21 === true || source.type === 'recalled' ||
        source.deleted || source.recalled) return true;
    if (!hasHiddenSegments(source)) return false;
    var raw = source.hiddenSegments;
    if (!Array.isArray(raw)) return true;
    var hidden = new Set();
    for (var i = 0; i < raw.length; i++) {
      if (Number.isInteger(raw[i]) && raw[i] >= 0) hidden.add(raw[i]);
      else return true;
    }
    var rawBubble = quote.bubbleId == null ? '' : String(quote.bubbleId);
    var hash = rawBubble.lastIndexOf('#');
    if (!(hash > 0 && /^\d+$/.test(rawBubble.slice(hash + 1)))) return true;
    if (rawBubble.slice(0, hash) !== String(source.mid == null ? '' : source.mid)) return true;
    var index = parseInt(rawBubble.slice(hash + 1), 10);
    // Non-canonical (#01) or out-of-range (#99) ids cannot be verified
    // against the visible bubbles: fail closed (policy mirror).
    if (rawBubble.slice(hash + 1) !== String(index)) return true;
    if (index >= segmentCount(source)) return true;
    return hidden.has(index);
  }
  // Bubble count without the policy: legacy blank-line segments minus
  // reasoning/narration/translation-only parts, matching the policy parse
  // closely enough that an unverifiable index suppresses, never leaks.
  function segmentCount(source) {
    var raw = String((source && (source.text || source.content)) || '')
      .replace(/<(?:think|reasoning|analysis)\b[^>]*>[\s\S]*?(?:<\/(?:think|reasoning|analysis)\s*>|$)/gi, '')
      .replace(/<narratage>[\s\S]*?<\/narratage>/gi, '');
    if (source && source.naturalBubble === true) return raw.trim() ? 1 : 0;
    return raw.split(/\n\n+/).filter(function (segment) {
      return segment.replace(/\[中译[:：][^\]]{1,800}\]/g, '').trim();
    }).length;
  }
  // A damaged quote may carry only bubbleId (no mid); resolve its source
  // from the bubbleId prefix instead of treating it as source-less.
  function quoteSourceMid(quote) {
    if (!quote || typeof quote !== 'object') return '';
    if (quote.mid != null && String(quote.mid) !== '') return String(quote.mid);
    var rawBubble = quote.bubbleId == null ? '' : String(quote.bubbleId);
    var hash = rawBubble.lastIndexOf('#');
    return hash > 0 ? rawBubble.slice(0, hash) : rawBubble;
  }
  function quoteWithdrawn(quote, source) {
    var policy = global.ChatMessagePolicy;
    if (policy && typeof policy.isQuoteWithdrawn === 'function') {
      return !!policy.isQuoteWithdrawn(quote, source);
    }
    return quoteWithdrawnLocal(quote, source);
  }

  function mapHistoryToApiMessages(history, stripInternalReasoning, options) {
    var apiMessages = [];
    var list = Array.isArray(history) ? history : [];
    var recalled = new Set(list.filter(function (message) {
      return message && message.type === 'recalled' && message.mid != null;
    }).map(function (message) { return String(message.mid); }));
    var byMid = new Map(list.filter(function (message) {
      return message && message.mid != null;
    }).map(function (message) { return [String(message.mid), message]; }));
    options = options && typeof options === 'object' ? options : {};
    var isGroupChat = options.isGroupChat === true;
    var groupMode = options.groupMode === 'offline' ? 'offline' : 'online';
    var groupMembers = Array.isArray(options.groupMembers) ? options.groupMembers : [];
    // The model represents ONE selected speaker. Other characters' past lines
    // are participants' input, never this speaker's own assistant history.
    // Without a speakerId, keep the previous mapping for legacy callers.
    var selectedSpeakerId = isGroupChat && options.speakerId != null
      ? String(options.speakerId).trim() : '';
    var selectedSpeakerName = isGroupChat ? String(options.speakerName || '').trim() : '';
    var cleanReasoning = typeof stripInternalReasoning === 'function'
      ? stripInternalReasoning
      : function (raw) { return String(raw || ''); };

    function memberForMessage(message) {
      if (!message || message.memberId == null || String(message.memberId).trim() === '') return null;
      return groupMembers.find(function (item) {
        return item && String(item.id) === String(message.memberId);
      }) || null;
    }

    function groupSpeakerPrefix(message) {
      if (!isGroupChat) return '';
      var member = memberForMessage(message);
      // Stable memberId takes priority over an obsolete or incorrect saved nickname.
      var speakerName = String(member && (member.nickname || member.name) ||
        message && message.name || '').trim();
      return '【群成员' + (speakerName ? ' ' + speakerName : '') + '】\n';
    }

    function historyRoleForGroupMember(message) {
      if (!isGroupChat || !selectedSpeakerId) return 'assistant';
      var memberId = message && message.memberId == null ? '' :
        String(message && message.memberId || '').trim();
      if (memberId) return memberId === selectedSpeakerId ? 'assistant' : 'user';
      // Legacy messages sometimes had a name but no memberId. Match only the
      // SELECTED member's known aliases; unknown speakers cannot impersonate it.
      var chosen = groupMembers.find(function (member) {
        return member && String(member.id) === selectedSpeakerId;
      });
      var name = String(message && message.name || '').trim();
      if (!name) return 'user';
      var aliases = [selectedSpeakerName];
      if (chosen) aliases.push(String(chosen.nickname || ''), String(chosen.name || ''));
      var matchesSelected = aliases.some(function (alias) {
        return alias && alias.trim() === name;
      });
      if (!matchesSelected) return 'user';
      // Names are not identifiers: an ambiguous legacy nickname must never
      // turn another person's old line into this role's first-person memory.
      var ambiguous = groupMembers.some(function (member) {
        return member && String(member.id) !== selectedSpeakerId &&
          (String(member.nickname || '').trim() === name ||
            String(member.name || '').trim() === name);
      });
      return ambiguous ? 'user' : 'assistant';
    }

    // 多气泡回复逐条落库后，同一 turnId 的连续 assistant 消息要合并回一条，
    // 保持改动前的上下文语义；老记录没有 turnId，行为完全不变。
    var lastAssistantTurnId = null;
    list.forEach(function (m) {
      var previousAssistantTurnId = lastAssistantTurnId;
      lastAssistantTurnId = null;
      if (!m || m.type === 'recalled' || m.isError || m.role === 'system_error' || m.sendFailed) return;
      if (m.hiddenInV21 === true || m.deleted || m.recalled) return;
      if (!isGroupChat && (m.type === 'group_private' || m.type === 'group_game_private')) return;
      // The original group welcome is UI chrome, not a real member's message.
      // Do not prime later AI turns with this artificial line. Keep all stored
      // historical messages untouched; older groups may lack the type flag.
      if (isGroupChat && (m.type === 'group_welcome' ||
          (!m.memberId && !m.name && (m.role === 'received' || m.role === 'assistant') &&
            /^欢迎来到「[^」]*」群聊，一起聊聊吧。$/.test(String(m.text || m.content || '').trim())))) return;
      // A group-private message belongs only to its author's direct conversation.
      // Never feed this private payload into the shared group transcript.
      if (isGroupChat && (m.type === 'group_private' ||
          m.type === 'group_game_private' ||
          m.visibility === 'private' ||
          m.visibility === 'role_only')) return;

      // Stickers are represented as short semantic instructions to the model,
      // not by sending the UI's image metadata into the text context.
      if (m.type === 'sticker') {
        var stickerMeaning = String(m.desc || '').trim();
        var stickerRole = (m.role === 'received' || m.role === 'assistant')
          ? historyRoleForGroupMember(m) : 'user';
        var stickerContent = stickerMeaning
          ? '[发送了一张表情包，表达的意思是：' + stickerMeaning + '。请理解其含义并自然回应，不要复述这段说明。]'
          : '[发送了一张表情包，请结合语境自然回应。]';
        if (!isGroupChat) stickerContent = stickerContent.replace(/^\[发送/, '[用户发送');
        apiMessages.push({
          role: stickerRole,
          content: isGroupChat && (m.role === 'received' || m.role === 'assistant')
            ? groupSpeakerPrefix(m) + stickerContent : stickerContent
        });
        if (stickerRole === 'assistant' && m.turnId) lastAssistantTurnId = String(m.turnId);
        return;
      }

      var content = cleanReasoning(visibleRawText(m, m.text || m.content || '')).trim();
      if (!content) return; // Pure display cards (location/call etc.) do not enter model context.
      // Keep a reply's source message in context so the character knows exactly what is being answered.
      var quoteMid = quoteSourceMid(m.quote);
      var quoteSource = quoteMid ? byMid.get(quoteMid) : null;
      var withdrawn = !!(quoteSource && quoteWithdrawn(m.quote, quoteSource));
      if (m.quote && typeof m.quote === 'object' && m.quote.text && !recalled.has(quoteMid) && !withdrawn) {
        var quoteText = String(m.quote.text).trim().slice(0, 500);
        var quoteAuthor = String(m.quote.authorName || '').trim();
        if (quoteText) {
          content = '[引用回复上下文' + (quoteAuthor ? '，原消息来自' + quoteAuthor : '') +
            '：「' + quoteText + '」]\n' + content;
        }
      }
      // In offline group mode, narration carries scene continuity and stays in context.
      // Online narration remains a UI-only layer as before.
      if ((isGroupChat && groupMode === 'offline') || (!isGroupChat && m.mode === 'date')) {
        content = content.replace(/<\/?narratage\b[^>]*>/gi, '');
      } else {
        content = content.replace(/<narratage>[\s\S]*?<\/narratage>/gi, '');
      }
      // Bilingual chat: [中译:...] is a UI strip, not part of the dialogue the model sees.
      content = content.replace(/\[中译[:：][^\]]{0,800}\]/g, '');
      content = content.replace(/\n{3,}/g, '\n\n').trim();
      if (!content) return;
      // Earlier face-to-face actions are recollections, not present online action.
      if (!isGroupChat && m.mode === 'date') content = '【此前线下相处' + (m.scene ? '：' + String(m.scene) : '') + '，仅供回忆；当前仍是线上聊天】\n' + content;

      if (m.role === 'sent' || m.role === 'user') {
        var userContent = content;
        // Only an explicitly hydrated current-turn image is sent as multimodal data.
        // Legacy image messages stay textual unless the caller deliberately resolves them.
        var visionDataUrl = String(m.visionDataUrl || '');
        if (m.type === 'image' &&
            /^data:image\/(?:jpeg|jpg|png|webp|gif|avif);base64,[A-Za-z0-9+/=\r\n]+$/i.test(visionDataUrl) &&
            visionDataUrl.length <= 4 * 1024 * 1024 + 128) {
          var visionIndex = Math.max(0, parseInt(m.visionIndex, 10) || 0);
          var visionLabel = visionIndex ? '\n[本轮图片编号：' + visionIndex + ']' : '';
          userContent = [
            { type: 'text', text: (content || '[用户分享了一张图片]') + visionLabel },
            { type: 'image_url', image_url: { url: visionDataUrl, detail: 'auto' } }
          ];
        }
        apiMessages.push({ role: 'user', content: userContent });
      } else if (m.role === 'received' || m.role === 'assistant') {
        var mappedRole = historyRoleForGroupMember(m);
        var previous = apiMessages[apiMessages.length - 1];
        if (mappedRole === 'assistant' && m.turnId &&
            String(m.turnId) === previousAssistantTurnId && previous && previous.role === 'assistant') {
          // Only the SAME speaker's continuous bubbles merge into its assistant turn.
          previous.content = previous.content + '\n\n' + content;
        } else {
          apiMessages.push({ role: mappedRole, content: groupSpeakerPrefix(m) + content });
        }
        lastAssistantTurnId = mappedRole === 'assistant' && m.turnId ? String(m.turnId) : null;
      } else {
        // 其它角色（如系统提示）不参与合并。
        lastAssistantTurnId = null;
      }
    });

    // Legacy guard: some retry states end with an assistant message.
    var lastCheck = apiMessages[apiMessages.length - 1];
    if (lastCheck && lastCheck.role === 'assistant') {
      apiMessages.push({ role: 'user', content: '(继续)' });
    }

    return apiMessages;
  }

  function resolveMemoryLimit(roleSettingValue, configuredMemoryCount) {
    var roleLimit = parseInt(roleSettingValue, 10);
    if ([10, 20, 30, 50].indexOf(roleLimit) !== -1) return roleLimit;
    // Match the original page's fallback exactly, including values supplied by config.
    return configuredMemoryCount || 20;
  }

  function selectRecentHistory(history, memoryLimit) {
    var list = Array.isArray(history) ? history : [];
    var slice = list.slice(-memoryLimit);
    if (!slice.length) return slice;
    // 多气泡逐条落库会让一轮回复占用多个历史槽位；
    // 若窗口起点落在某轮回复中间，向前补齐整轮，避免上下文被截断。
    var firstIndex = list.length - slice.length;
    var first = list[firstIndex];
    if (first && first.turnId && firstIndex > 0) {
      var start = firstIndex;
      while (start > 0 && list[start - 1] && list[start - 1].turnId === first.turnId) start--;
      slice = list.slice(start);
    }
    return slice;
  }

  // Model-only recent context budget. A fixed message count is insufficient:
  // a handful of pasted documents or long assistant replies can crowd out
  // the user's authored persona, protocol and worldbook. Never mutate storage.
  // Keep the newest contiguous turn intact; if it alone cannot fit, stop.
  function budgetRecentHistory(history, maxCharacters) {
    var list = Array.isArray(history) ? history : [];
    var max = Number(maxCharacters);
    if (!isFinite(max) || max < 2000) max = 9000;
    max = Math.min(24000, Math.floor(max));
    if (!list.length) return { history: [], omitted: 0, tooLong: false, usedChars: 0 };
    var groups = [];
    list.forEach(function (message, index) {
      var turn = message && message.turnId != null ? String(message.turnId) : '';
      var prev = groups[groups.length - 1];
      if (turn && prev && prev.turnId === turn && prev.last === index - 1) {
        prev.messages.push(message);
        prev.last = index;
      } else {
        groups.push({ turnId: turn, first: index, last: index, messages: [message] });
      }
    });
    function sizeOf(message) {
      if (!message) return 0;
      var val = message.text != null ? message.text : message.content;
      if (Array.isArray(val)) {
        val = val.map(function (item) { return item && item.type === 'text' ? item.text : ''; }).join('');
      }
      // A small allowance covers role/quote metadata without counting images twice.
      return String(val == null ? '' : val).length +
        String(message.quote && message.quote.text || '').length + 64;
    }
    var kept = [], used = 0, tooLong = false;
    for (var i = groups.length - 1; i >= 0; i--) {
      var group = groups[i];
      var size = group.messages.reduce(function (sum, item) {
        return sum + sizeOf(item);
      }, 0);
      if (used + size > max) {
        if (!kept.length) tooLong = true;
        break;
      }
      used += size;
      kept.unshift.apply(kept, group.messages);
    }
    return {
      history: kept,
      omitted: list.length - kept.length,
      tooLong: tooLong,
      usedChars: used
    };
  }

  function buildHistoricalRecallRequest(history, currentText, recentHistoryLength) {
    history = Array.isArray(history) ? history : [];
    var query = currentText || '';
    if (!query) {
      for (var i = history.length - 1; i >= 0; i--) {
        var entry = history[i];
        if (entry && (entry.role === 'user' || entry.role === 'sent') && (entry.text || entry.content)) {
          query = String(visibleRawText(entry, entry.text || entry.content));
          break;
        }
      }
    }
    return {
      query: query,
      options: {
        excludeRecent: Math.max(0, Number(recentHistoryLength) || 0),
        maxItems: 2,
        maxChars: 540,
        maxScan: 2500
      }
    };
  }
  
  // Role memory is never global. Unscoped legacy entries remain in storage,
  // but cannot enter any role's AI context without an explicit sourceRoleId.
  function filterUserMemoriesForRole(memories, roleId) {
    if (!Array.isArray(memories)) return [];
    var activeRoleId = String(roleId == null ? '' : roleId).trim();
    if (!activeRoleId) return [];
    return memories.filter(function (memory) {
      return memory && typeof memory === 'object' && memory.sourceRoleId != null &&
        String(memory.sourceRoleId).trim() === activeRoleId;
    });
  }

  // Compose the long-term memory prompt from already-loaded records. Weight calculation,
  // storage access, and record lifecycle remain owned by the chat detail page.
  function buildWeightedMemoryInjectionText(memories, fallbackText, getMemoryWeight) {
    var mems = Array.isArray(memories) ? memories : [];
    var oldText = (fallbackText || '').trim();
    var oldValid = oldText && oldText !== '暂无记忆';
    if (!mems.length) return oldValid ? oldText : '暂无记忆';

    var fixed = mems.filter(function (m) { return m.status === 'fixed'; });
    var confirmed = mems.filter(function (m) { return !m.status || m.status === 'confirmed'; });
    var weightOf = typeof getMemoryWeight === 'function'
      ? getMemoryWeight
      : function () { return 0; };
    var lines = [];

    if (fixed.length) {
      lines.push('【你一直记得的事】（钉住的记忆，绝对不会忘，可自然提及）');
      fixed.forEach(function (m) { lines.push('· ' + m.content); });
    }

    var weighted = confirmed.map(function (m) {
      return { content: m.content, weight: weightOf(m) };
    }).filter(function (m) { return m.content && m.weight > 0.12; });
    weighted.sort(function (a, b) { return b.weight - a.weight; });

    var clear = weighted.filter(function (m) { return m.weight >= 0.5; });
    var vague = weighted.filter(function (m) { return m.weight < 0.5; });
    if (clear.length) {
      lines.push('【你清晰记得的事】（可以自然地提及）');
      clear.forEach(function (m) { lines.push('· ' + m.content); });
    }
    if (vague.length) {
      lines.push('【你隐约记得的事】（只有当对方主动提起相关话题时，你才回忆起来；平时不要主动提起）');
      vague.forEach(function (m) { lines.push('· ' + m.content); });
    }
    if (oldValid) lines.push('【过往长期记忆】' + oldText);
    return lines.length ? lines.join('\n') : '暂无记忆';
  }


  // Select lore entries for the current conversational moment.
  // Legacy books with only a top-level content field remain supported.
  function buildWorldbookInjectionText(worldbooks, options) {
    options = options || {};
    var books = Array.isArray(worldbooks) ? worldbooks : [];
    var recent = Array.isArray(options.recentMessages)
      ? options.recentMessages
      : (Array.isArray(options.history) ? options.history : []);
    var contextParts = [String(options.currentText || '')];
    recent.slice(-8).forEach(function (message) {
      if (!message || typeof message !== 'object') return;
      if (message.hiddenInV21 === true || message.deleted || message.recalled) return;
      var value = visibleRawText(message, message.text != null ? message.text : message.content);
      if (value != null) contextParts.push(String(value));
    });
    var searchable = contextParts.join('\n').toLocaleLowerCase();
    var random = typeof options.random === 'function' ? options.random : Math.random;
    var maxEntries = parseInt(options.maxEntries, 10);
    if (!isFinite(maxEntries) || maxEntries < 1) maxEntries = 32;
    var maxChars = parseInt(options.maxChars, 10);
    if (!isFinite(maxChars) || maxChars < 1) maxChars = 8000;
    var selected = [];
    var seen = Object.create(null);

    books.forEach(function (book, bookIndex) {
      if (!book || typeof book !== 'object' || book.enabled === false) return;
      var bookTitle = String(book.title || book.name || '未命名世界书').trim();
      var entries;
      if (Array.isArray(book.entries) && book.entries.length) {
        entries = book.entries;
      } else if (String(book.content || book.text || '').trim()) {
        entries = [{
          name: '正文',
          content: book.content || book.text,
          injectMode: 'always',
          position: 'middle'
        }];
      } else {
        return;
      }

      entries.forEach(function (entry, entryIndex) {
        if (!entry || typeof entry !== 'object' || entry.enabled === false) return;
        var content = String(entry.content != null ? entry.content : (entry.text || '')).trim();
        if (!content) return;

        var mode = entry.injectMode === 'keyword' || entry.injectMode === 'probability'
          ? entry.injectMode : 'always';
        if (options.onlyAlways && mode !== 'always') return;

        var entryKeywords = Array.isArray(entry.keywords)
          ? entry.keywords.map(function (word) { return String(word || '').trim(); }).filter(Boolean)
          : [];
        if (!entryKeywords.length && Array.isArray(book.keywords)) {
          entryKeywords = book.keywords.map(function (word) {
            return String(word || '').trim();
          }).filter(Boolean);
        }

        if (mode === 'keyword') {
          var matched = entryKeywords.some(function (keyword) {
            if (!keyword) return false;
            if (entry.type === 'regex') return !!global.WorldbookTriggerPolicy &&
              global.WorldbookTriggerPolicy.matches(keyword, contextParts);
            return searchable.indexOf(keyword.toLocaleLowerCase()) !== -1;
          });
          if (!matched) return;
        } else if (mode === 'probability') {
          var probability = Number(entry.probability);
          if (!isFinite(probability)) probability = 50;
          probability = Math.max(0, Math.min(100, probability));
          if (probability <= 0 || random() * 100 >= probability) return;
        }

        var position = entry.position === 'front' ? 'front' : (entry.position === 'back' ? 'back' : 'middle');
        var entryName = String(entry.name || entry.title || ('条目 ' + (entryIndex + 1))).trim();
        var block = '【' + bookTitle + ' · ' + entryName + '】\n' + content;
        var dedupeKey = '::' + block;
        if (seen[dedupeKey]) return;
        seen[dedupeKey] = true;
        selected.push({
          positionRank: position === 'front' ? 0 : (position === 'middle' ? 1 : 2),
          bookIndex: bookIndex,
          entryIndex: entryIndex,
          text: block
        });
      });
    });

    selected.sort(function (a, b) {
      return a.positionRank - b.positionRank ||
        a.bookIndex - b.bookIndex ||
        a.entryIndex - b.entryIndex;
    });
    if (options.completeEntries) {
      var entriesWithinBudget = [];
      var remainingChars = maxChars;
      for (var entry of selected) {
        if (entriesWithinBudget.length >= maxEntries) break;
        var cost = Array.from(entry.text).length + (entriesWithinBudget.length ? 2 : 0);
        if (cost > remainingChars) continue;
        entriesWithinBudget.push(entry.text);
        remainingChars -= cost;
      }
      return entriesWithinBudget.join('\n\n');
    }

    selected = selected.slice(0, maxEntries);

    var chunks = [];
    var usedChars = 0;
    selected.forEach(function (item) {
      if (usedChars >= maxChars) return;
      var separator = chunks.length ? '\n\n' : '';
      var remaining = maxChars - usedChars - separator.length;
      if (remaining <= 0) return;
      var value = item.text;
      if (value.length > remaining) {
        var cut = Math.max(0, remaining - 1);
        if (cut > 0) {
          var code = value.charCodeAt(cut - 1);
          if (code >= 0xD800 && code <= 0xDBFF) cut -= 1;
        }
        value = value.slice(0, cut).trimEnd() + '…';
      }
      if (!value) return;
      chunks.push(value);
      usedChars += separator.length + value.length;
    });
    return chunks.join('\n\n');
  }

  global.ChatContextPolicy = {
    mapHistoryToApiMessages: mapHistoryToApiMessages,
    resolveMemoryLimit: resolveMemoryLimit,
    selectRecentHistory: selectRecentHistory,
    budgetRecentHistory: budgetRecentHistory,
    buildHistoricalRecallRequest: buildHistoricalRecallRequest,
    filterUserMemoriesForRole: filterUserMemoriesForRole,
    buildWeightedMemoryInjectionText: buildWeightedMemoryInjectionText,
    buildWorldbookInjectionText: buildWorldbookInjectionText
  };
})(typeof window !== 'undefined' ? window : globalThis);
