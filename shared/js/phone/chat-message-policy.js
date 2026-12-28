/* MAOMAO Chat Message Policy
 * Pure message predicates and reply-text cleanup shared by chat pages.
 * Keep these functions free of DOM, storage, and API side effects.
 */
(function (global) {
  'use strict';

  // Remove model-only reasoning blocks while preserving visible prose.
  // Keep the original regular-expression order: changing it can alter legacy output.
  function stripInternalReasoning(raw) {
    return String(raw || '')
      .replace(/<think\b[^>]*>[\s\S]*?(?:<\/think\s*>|$)/gi, '')
      .replace(/<\/?think\b[^>]*>/gi, '')
      .replace(/<reasoning\b[^>]*>[\s\S]*?(?:<\/reasoning\s*>|$)/gi, '')
      .replace(/<\/?reasoning\b[^>]*>/gi, '')
      .replace(/<analysis\b[^>]*>[\s\S]*?(?:<\/analysis\s*>|$)/gi, '')
      .replace(/<\/?analysis\b[^>]*>/gi, '');
  }

  // Extract [记住:...] markers without performing any storage writes.
  function extractMemoryMarkers(raw) {
    var markerRegex = /\[记住:([^\]]+)\]/g;
    var text = String(raw || '');
    var memories = [];
    var m;
    markerRegex.lastIndex = 0;
    while ((m = markerRegex.exec(text)) !== null) {
      var memory = m[1] && m[1].trim();
      if (memory) memories.push(memory);
    }
    var cleaned = text.replace(markerRegex, '')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/\s+$/, '');
    return { text: cleaned, memories: memories };
  }

  // Parse model output into narration blocks and visible chat bubbles.
  // The output shape intentionally matches parseReplyContent's legacy contract.
  // Each bubble may carry a parallel Chinese translation extracted from [中译:...] markers.
  var TRANSLATION_MARKER_REGEX = /\[中译[:：]([^\]]{1,800})\]/g;

  function stripTranslationMarkers(raw) {
    return String(raw || '').replace(TRANSLATION_MARKER_REGEX, '').replace(/\n{3,}/g, '\n\n').trim();
  }

  // 单次回复的气泡上限。超出部分合并进最后一条，保证正文不丢失。
  var REPLY_BUBBLE_MAX = 5;

  // 角色级回复模式：single（单条）/ auto（自动）/ multi（连续多条）。
  // 缺失或未知值一律按 auto，保持老角色现状。
  function normalizeReplyBubbleMode(value) {
    var mode = String(value || '').trim().toLowerCase();
    if (mode === 'single') return 'single';
    if (mode === 'multi') return 'multi';
    return 'auto';
  }

  // 已存内容的渲染始终按 auto 解析：角色模式只影响生成/落库，
  // 切换单条模式不会把历史里的多气泡消息合并掉。
  function splitReplySegments(text, mode) {
    var normalized = String(text || '').replace(/\n{3,}/g, '\n\n');
    // 连续多条：每个换行都视为一条独立消息（包括单换行）。
    if (mode === 'multi') return normalized.split(/\n+/);
    // 自动 / 单条：只有双回车才拆段；单条稍后由 mergeReplyBubbles 合并。
    return normalized.split(/\n\n+/);
  }

  function mergeReplyBubbles(bubbles, translations, mode, legacyUncapped) {
    if (!bubbles.length) return { bubbles: bubbles, translations: translations };
    if (mode === 'single' && bubbles.length > 1) {
      return {
        bubbles: [bubbles.join('\n')],
        translations: [translations.filter(Boolean).join('\n')]
      };
    }
    // Missing replyBubbleMode is passed as 'legacy' by the chat page.
    // Keep its original segment count; the five-bubble cap applies only to explicit modes.
    if (!legacyUncapped && bubbles.length > REPLY_BUBBLE_MAX) {
      var keep = REPLY_BUBBLE_MAX - 1;
      var head = bubbles.slice(0, keep).concat([bubbles.slice(keep).join('\n')]);
      var headTr = translations.slice(0, keep).concat([translations.slice(keep).filter(Boolean).join('\n')]);
      return { bubbles: head, translations: headTr };
    }
    return { bubbles: bubbles, translations: translations };
  }

  // @param {String|Object} [modeOrOptions] 'auto' | 'single' | 'multi' | internal 'legacy'
  // or { mode: ..., legacyUncapped: true } for stored legacy content.
  function parseReplyContent(raw, modeOrOptions) {
    var isOptions = !!(modeOrOptions && typeof modeOrOptions === 'object');
    var requestedMode = isOptions ? modeOrOptions.mode : modeOrOptions;
    var legacyUncapped = requestedMode === 'legacy' ||
      (isOptions && modeOrOptions.legacyUncapped === true);
    var mode = normalizeReplyBubbleMode(requestedMode);
    var text = stripInternalReasoning(raw);
    var narrRegex = /<narratage>([\s\S]*?)<\/narratage>/gi;
    var narrations = [];
    var m;
    while ((m = narrRegex.exec(text)) !== null) {
      var narration = String(m[1] || '').trim();
      if (narration) narrations.push(narration);
    }
    text = text.replace(/<narratage>[\s\S]*?<\/narratage>/gi, '');
    var segments = splitReplySegments(text, mode);
    var bubbles = [];
    var translations = [];
    segments.forEach(function (segment) {
      var bubble = segment.trim();
      if (!bubble) return;
      // Pull out [中译:...] from this bubble; the translation renders as a small grey strip under the bubble.
      var translation = '';
      TRANSLATION_MARKER_REGEX.lastIndex = 0;
      bubble = bubble.replace(TRANSLATION_MARKER_REGEX, function (_, t) {
        translation = String(t || '').trim();
        return '';
      }).replace(/[ \t]*\n[ \t]*(?=\n|$)/g, '\n').trim();
      if (bubble) {
        bubbles.push(bubble);
        translations.push(translation);
      }
    });
    var merged = mergeReplyBubbles(bubbles, translations, mode, legacyUncapped);
    return { thinks: [], narrations: narrations, bubbles: merged.bubbles, translations: merged.translations };
  }

  /* ================= 气泡级身份与逐条落库（纯函数，无 DOM / 无存储副作用） ================= */

  // 渲染/交互用的气泡身份：
  //   一条消息只解析出 1 个气泡（新存储的逐条消息）时 bubbleId = mid；
  //   一条消息解析出 K>1 个气泡（老记录）时 bubbleId = mid + '#' + index。
  function bubbleIdFor(mid, index, count) {
    var base = String(mid || '');
    if (!base) return '';
    return count > 1 ? base + '#' + index : base;
  }

  function parseBubbleId(bubbleId) {
    var raw = String(bubbleId || '');
    var hash = raw.lastIndexOf('#');
    if (hash > 0) {
      var suffix = raw.slice(hash + 1);
      if (/^\d+$/.test(suffix)) {
        return { mid: raw.slice(0, hash), index: parseInt(suffix, 10) };
      }
    }
    return { mid: raw, index: 0 };
  }

  // 把轮次 ID 纳入消息主键：同一毫秒内的并发回复也不会共用 mid。
  // 额外编码轮次 ID，避免其中的 # 被旧版 mid#index 解析器误认为气泡分隔符。
  function buildReplyMessageMid(turnId, time, index) {
    var turnKey = encodeURIComponent(String(turnId || ('t' + time)));
    return 'm' + String(time) + '-' + turnKey + '-' + String(index);
  }

  // New replies respect intentional message boundaries, never sentence punctuation.
  // Temporarily protect structured blocks so their internal newlines/markers
  // are not interpreted as message boundaries (including a literal translation
  // marker inside quoted source code). Only the new generation path opts in.
  function protectReplyBlocks(raw) {
    var text = String(raw || '');
    var prefix = '\u0000MAO_BLOCK_';
    while (text.indexOf(prefix) !== -1) prefix += '_';
    var blocks = [];
    var marker = /(^|\n)[ \t]*(`{3,}|~{3,}|[\[{])(?=[^\n]*|$)/g;
    var output = '', cursor = 0, match;
    while ((match = marker.exec(text)) !== null) {
      var start = match.index + match[1].length;
      var token = match[2], end = -1;
      if (token.charAt(0) === '`' || token.charAt(0) === '~') {
        var lineEnd = text.indexOf('\n', marker.lastIndex);
        var closing = new RegExp('\\n[ \\t]*' + token.charAt(0) + '{' + token.length + ',}[ \\t]*(?=\\n|$)', 'g');
        closing.lastIndex = lineEnd < 0 ? text.length : lineEnd;
        var close = closing.exec(text);
        end = close ? closing.lastIndex : text.length;
      } else {
        var openAt = marker.lastIndex - 1;
        // A marker such as [中译:...] is not JSON.
        if (token === '[' && !/^\s*(?:["{\[\d-]|true|false|null|\])/.test(text.slice(openAt + 1))) continue;
        var stack = [token], quoted = false, escaped = false;
        for (var i = openAt + 1; i < text.length; i++) {
          var ch = text.charAt(i);
          if (quoted) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === '"') quoted = false;
          } else if (ch === '"') quoted = true;
          else if (ch === '{' || ch === '[') stack.push(ch);
          else if (ch === '}' || ch === ']') {
            var opening = stack.pop();
            if ((ch === '}' ? '{' : '[') !== opening) break;
            if (!stack.length) {
              try { JSON.parse(text.slice(openAt, i + 1)); end = i + 1; } catch (_) {}
              break;
            }
          }
        }
      }
      if (end < 0) continue;
      output += text.slice(cursor, start) + prefix + blocks.length + '\u0000';
      blocks.push(text.slice(start, end));
      cursor = end;
      marker.lastIndex = end;
    }
    output += text.slice(cursor);
    return { text: output, restore: function (value) {
      return String(value || '').replace(new RegExp(prefix + '(\\d+)\u0000', 'g'), function (_, n) { return blocks[Number(n)]; });
    } };
  }

  // The new-generation path may recognize deliberately independent single-line
  // speech and a clear change of topic inside a long paragraph. The old stored
  // message reader still uses splitReplySegments alone, and explicit single /
  // multi modes keep their existing behavior.
  function splitNaturalAuto(text) {
    var topic = /^(?:对了(?:[，、：]|$)|另外(?:[，、：]|$)|还有(?:[，、：]|$)|换个话题|说起来(?:[，、：]|$)|By the way\b|On another note\b|One more thing\b)/i;
    var continuation = /^(?:因为|所以|但是|不过|因此|如果|虽然|尽管|而且|并且|或者|也就是|比如|例如|这意味着|and\b|but\b|because\b|so\b|or\b)/i;
    var structuredLine = /^\s*(?:\u0000MAO_BLOCK_|[>]|#{1,6}\s|[-+*]\s|\d+[.)、]\s*|[一二三四五六七八九十]+[、.]\s*)/;
    var terminal = /[。！？!?…][”’」』】）"]*$/;
    var paired = /[“”‘’「」『』《》()[\]{}]|https?:\/\/|www\.|[‘’]/;
    var isTranslation = /^\s*\[中译[:：]/;
    var out = [];
    text.split(/\n\n+/).forEach(function (paragraph) {
      var lines = paragraph.split('\n'), current = '';
      var structural = lines.some(function(line){return structuredLine.test(line);});
      function emit(part) {
        // No punctuation-only fragmentation. Only accept a clearly signalled
        // change of topic when the paragraph already contains a substantial,
        // independently finished speech unit. Quotes/URLs/code keep their unit.
        if (!structural && part.length >= 72 && !paired.test(part) && part.indexOf('\u0000') < 0) {
          var p=0;
          for(var i=0;i<part.length;i++){
            if(i-p<28||part.length-i<10||!/[。！？!?]/.test(part.charAt(i)))continue;
            var tail=part.slice(i+1).replace(/^\s+/,'');
            if(!topic.test(tail))continue;
            out.push(part.slice(p,i+1));
            p=i+1;
          }
          if(p){if(part.slice(p).trim())out.push(part.slice(p));return;}
        }
        out.push(part);
      }
      for (var j=0;j<lines.length;j++) {
        var line=lines[j], prior=j?lines[j-1].trim():'', next=line.trim();
        if (isTranslation.test(prior) && j>1) prior=lines[j-2].trim();
        // A single line break in a poem, list, quote or protected block is not
        // evidence of a new chat bubble. Keep translations with their speech.
        var independent=j>0 && !structural && !isTranslation.test(next) && !isTranslation.test(prior) &&
          !paired.test(prior) && !paired.test(next) && !continuation.test(next) &&
          (terminal.test(prior)||topic.test(next));
        if(independent && current.trim()){emit(current);current=line;}
        else current += (j?'\n':'') + line;
      }
      if(current)emit(current);
    });
    return out;
  }

  function parseNaturalReply(raw, mode) {
    var protectedText = protectReplyBlocks(raw);
    var text = stripInternalReasoning(protectedText.text);
    var narrations = [];
    text = text.replace(/<narratage>([\s\S]*?)<\/narratage>/gi, function (_, body) {
      if (body.trim()) narrations.push(body.trim());
      return '';
    });
    text = text.replace(/\r\n/g, '\n');
    var segments = mode === 'auto' ? splitNaturalAuto(text) : splitReplySegments(text, mode);
    var bubbles = [], translations = [];
    segments.forEach(function (segment) {
      var parts = [];
      var body = segment.replace(TRANSLATION_MARKER_REGEX, function (_, translation) {
        if (translation.trim()) parts.push(translation.trim());
        return '';
      }).trim();
      if (!body && parts.length && bubbles.length) {
        var last = translations.length - 1;
        translations[last] = [translations[last]].concat(parts).filter(Boolean).join('\n');
      } else if (body) {
        bubbles.push(body);
        translations.push(parts.join('\n'));
      }
    });
    var merged = mergeReplyBubbles(bubbles, translations, mode, false);
    return {
      thinks: [], narrations: narrations.map(protectedText.restore),
      bubbles: merged.bubbles.map(protectedText.restore),
      translations: merged.translations.map(protectedText.restore)
    };
  }

  function naturalReplyPrompt(mode) {
    mode = normalizeReplyBubbleMode(mode);
    var common = '按角色人设、当前情绪与语义决定长短；简短回应可以只有几个字，复杂表达可以是多句完整一条。不要按标点每句拆开，不要机械凑数或统一字数；同一想法、引语、链接、代码及译文应保持完整。日常聊天先回答对方刚问的那一点，说清就停；不要换说法反复夸同一件事、硬接旧话题或补一大段旁白。用户要细讲、长文或角色确实需要多说时再展开，优先遵从本轮明确的篇幅要求。';
    if (mode === 'single') return common + ' 本轮只发一条完整消息。';
    if (mode === 'multi') return common + ' 有自然独立的发言节点时以换行分隔多条消息，最多5条；没有则一条即可。';
    return common + ' 自动节奏没有固定条数：一个完整想法自然说完就是一条；若当前角色先回应、另起一个话题、再问一个独立问题等，可按实际需要分成两条、三条或更多，最多5条。每个独立话语用空行分隔；同一想法的补充、引号内文字、链接和代码保留在原条内。没有独立话语就不拆，不为凑数补问或改写人设。';
  }

  // 把一次 AI 回复拆成逐条消息：一个气泡 = 一条消息，身份各自稳定。
  // 首条气泡携带 <narratage> 旁白，保证整轮旁白只渲染一次。
  // 新增字段 turnId / bubbleIndex / bubbleCount 全部是可选的，老记录读取不受影响。
  function buildReplyMessages(rawText, mode, meta) {
    meta = meta && typeof meta === 'object' ? meta : {};
    var natural = meta.naturalSplit === true && mode !== 'legacy';
    var parsed = natural ? parseNaturalReply(rawText, normalizeReplyBubbleMode(mode)) : parseReplyContent(rawText, mode);
    var baseTime = Number(meta.time) || Date.now();
    var turnId = String(meta.turnId || ('t' + baseTime));
    var pass = {};
    ['voiceMode', 'name', 'memberId', 'nameColor'].forEach(function (key) {
      if (meta[key] !== undefined) pass[key] = meta[key];
    });

    var bubbles = parsed.bubbles;
    if (!bubbles.length) {
      // 只有旁白/思维块：保留一条消息，渲染层仍只显示旁白、不生成气泡行。
      var only = {
        role: 'assistant',
        text: String(rawText || '').trim(),
        time: baseTime,
        mid: buildReplyMessageMid(turnId, baseTime, 0),
        turnId: turnId,
        bubbleIndex: 0,
        bubbleCount: 1
      };
      Object.keys(pass).forEach(function (key) { only[key] = pass[key]; });
      return [only];
    }

    var count = bubbles.length;
    var narrationHead = parsed.narrations.length
      ? parsed.narrations.map(function (narration) {
        return '<narratage>' + narration + '</narratage>';
      }).join('\n')
      : '';

    return bubbles.map(function (bubble, index) {
      var text = bubble;
      if (index === 0 && narrationHead) text = narrationHead + '\n\n' + text;
      var message = {
        role: 'assistant',
        text: text,
        time: baseTime + index,
        mid: buildReplyMessageMid(turnId, baseTime, index),
        turnId: turnId,
        bubbleIndex: index,
        bubbleCount: count
      };
      if (natural && /\n[ \t]*\n/.test(bubble)) message.naturalBubble = true;
      if (parsed.translations[index]) message.translation = parsed.translations[index];
      Object.keys(pass).forEach(function (key) { message[key] = pass[key]; });
      return message;
    });
  }

  // 解析已存消息时不套用生成上限，兼容旧记录中超过 5 段的正文。
  function getMessageBubbles(message) {
    var mid = String((message && message.mid) || '');
    var raw = String((message && (message.text || message.content)) || '');
    var parsed = message && message.naturalBubble === true ? parseNaturalReply(raw, 'single') : parseReplyContent(raw, 'legacy');
    var bubbles = parsed.bubbles;
    var translations = parsed.translations;
    if (!bubbles.length) {
      // 非文本/空正文消息仍保留一个逻辑气泡，让删除等操作能定位到整条消息。
      if (raw.trim()) {
        bubbles = [raw.trim()];
        translations = [''];
      } else {
        return { mid: mid, narrations: parsed.narrations, bubbles: [] };
      }
    }
    var count = bubbles.length;
    return {
      mid: mid,
      narrations: parsed.narrations,
      bubbles: bubbles.map(function (text, index) {
        return {
          id: bubbleIdFor(mid, index, count),
          index: index,
          text: text,
          translation: translations[index] || ''
        };
      })
    };
  }

  // Segment-level hide (legacy multi-bubble delete): the stored text stays
  // intact and hiddenSegments marks withdrawn projected bubbles. Every
  // cross-module reader (AI context, memory recall, search, export,
  // favorites, notifications) must project through here instead of reading
  // message.text raw, or the withdrawn segment leaks back. Indices refer to
  // the getMessageBubbles order and never shift.
  function hiddenSegmentSet(message) {
    if (!message) return null;
    var raw = message.hiddenSegments;
    if (raw == null || raw === false || raw === 0 || raw === '') return null;
    // A non-empty but unparseable mark (corrupt/migrated data: ["1"], [-1],
    // [1.5], a bare string...) must fail closed, never fall back to the raw
    // text: the returned set claims every index, so projections withhold
    // the whole message and quote checks suppress.
    var malformed = !Array.isArray(raw) || !raw.length;
    var set = new Set();
    if (Array.isArray(raw)) {
      raw.forEach(function (index) {
        if (Number.isInteger(index) && index >= 0) set.add(index);
        else malformed = true;
      });
      if (!raw.length) return null;
    }
    if (malformed) {
      set.has = function () { return true; };
      return set;
    }
    return set.size ? set : null;
  }
  // Returns null when nothing is hidden (caller keeps its raw text path);
  // otherwise the visible bubbles joined exactly like the chat runtime.
  function visibleSegmentText(message) {
    var hidden = hiddenSegmentSet(message);
    if (!hidden) return null;
    var group;
    try { group = getMessageBubbles(message); } catch (_) { return ''; }
    var bubbles = group && Array.isArray(group.bubbles) ? group.bubbles : [];
    return bubbles.filter(function (bubble) { return !hidden.has(bubble.index); })
      .map(function (bubble) { return bubble.text; }).join('\n\n');
  }
  // Shallow clone safe to hand to other modules: visible text only, no
  // segment marks (indices would no longer match), no whole-message
  // translation that may still contain the withdrawn segment.
  function projectVisibleMessage(message) {
    var visible = visibleSegmentText(message);
    if (visible === null) return message;
    var clone = Object.assign({}, message);
    if (clone.content != null && clone.text == null) clone.content = visible;
    else clone.text = visible;
    if ('content' in clone && clone.text != null) clone.content = visible;
    delete clone.hiddenSegments;
    delete clone.hiddenSegmentsAt;
    delete clone.translationHiddenSegments;
    delete clone.translation;
    delete clone.sampleTranslation;
    // Nested/parallel text carriers may still hold the withdrawn segment
    // (quote snapshot, voice transcript, card body, caption, inner voice);
    // a projected clone handed to other modules must not carry them.
    delete clone.quote;
    delete clone.transcript;
    delete clone.card;
    delete clone.desc;
    delete clone.roleThoughtText;
    delete clone.innerVoice;
    if (typeof clone.message === 'string') delete clone.message;
    return clone;
  }
  // A quote snapshot taken before the source bubble was hidden still holds
  // the withdrawn text; suppress it when the source is known withdrawn.
  function isQuoteWithdrawn(quote, sourceMessage) {
    if (!quote || !sourceMessage) return false;
    if (sourceMessage.hiddenInV21 === true || sourceMessage.type === 'recalled' ||
        sourceMessage.deleted || sourceMessage.recalled) return true;
    var hidden = hiddenSegmentSet(sourceMessage);
    if (!hidden) return false;
    // Without an explicit #index the quoted segment cannot be located
    // (legacy snapshots and the runtime's bubbleId||mid fallback); when the
    // source has any withdrawn segment, suppress conservatively instead of
    // assuming segment 0. A bubbleId naming another message while quote.mid
    // resolved here is contradictory data: also suppress.
    var rawBubble = quote.bubbleId == null ? '' : String(quote.bubbleId);
    var hash = rawBubble.lastIndexOf('#');
    if (!(hash > 0 && /^\d+$/.test(rawBubble.slice(hash + 1)))) return true;
    var info = parseBubbleId(rawBubble);
    if (String(info.mid) !== String(sourceMessage.mid == null ? '' : sourceMessage.mid)) return true;
    // A non-canonical (#01) or out-of-range (#99) segment id cannot be
    // verified against the visible bubbles; when the source has withdrawn
    // segments the snapshot may be a relabelled hidden segment, so fail
    // closed instead of trusting the index.
    if (rawBubble.slice(hash + 1) !== String(info.index)) return true;
    var group;
    try { group = getMessageBubbles(sourceMessage); } catch (_) { return true; }
    var count = group && Array.isArray(group.bubbles) ? group.bubbles.length : 0;
    if (info.index >= count) return true;
    return hidden.has(info.index);
  }

  function rebuildReplyText(narrations, bubbles, translations) {
    var parts = [];
    if (narrations && narrations.length) {
      parts.push(narrations.map(function (narration) {
        return '<narratage>' + narration + '</narratage>';
      }).join('\n'));
    }
    (bubbles || []).forEach(function (text, index) {
      var body = String(text || '');
      if (translations && translations[index]) body += '\n[中译:' + translations[index] + ']';
      if (body) parts.push(body);
    });
    return parts.join('\n\n');
  }

  // 老记录（一条消息含多个气泡）编辑单个气泡：只替换该段，其余段原样重建。
  function replaceBubbleInText(raw, index, newText) {
    var parsed = parseReplyContent(raw, 'legacy');
    if (index < 0 || index >= parsed.bubbles.length) return String(raw || '');
    var bubbles = parsed.bubbles.slice();
    var translations = parsed.translations.slice();
    bubbles[index] = String(newText || '').trim();
    if (!bubbles[index]) {
      bubbles.splice(index, 1);
      translations.splice(index, 1);
    }
    return rebuildReplyText(parsed.narrations, bubbles, translations);
  }

  function removeBubbleFromText(raw, index) {
    var parsed = parseReplyContent(raw, 'legacy');
    if (index < 0 || index >= parsed.bubbles.length) return String(raw || '');
    var bubbles = parsed.bubbles.slice();
    var translations = parsed.translations.slice();
    bubbles.splice(index, 1);
    translations.splice(index, 1);
    if (!bubbles.length) return '';
    return rebuildReplyText(parsed.narrations, bubbles, translations);
  }

  function applyBubbleTranslation(raw, index, translation) {
    var parsed = parseReplyContent(raw, 'legacy');
    if (index < 0 || index >= parsed.bubbles.length) return String(raw || '');
    var translations = parsed.translations.slice();
    translations[index] = String(translation || '').trim();
    return rebuildReplyText(parsed.narrations, parsed.bubbles.slice(), translations);
  }

  // 按气泡删除：新存储一个气泡一条消息；老记录部分删除时重建文本，兄弟气泡保留。
  function removeBubblesFromHistory(history, bubbleIds) {
    var wanted = Object.create(null);
    (Array.isArray(bubbleIds) ? bubbleIds : [bubbleIds]).forEach(function (id) {
      if (id) wanted[String(id)] = true;
    });
    var out = [];
    (Array.isArray(history) ? history : []).forEach(function (message) {
      if (!message) { out.push(message); return; }
      var mid = String(message.mid || '');
      var group = getMessageBubbles(message);
      var count = group.bubbles.length || 1;
      var hit = [];
      for (var i = 0; i < count; i++) {
        if (wanted[bubbleIdFor(mid, i, count)]) hit.push(i);
      }
      if (!hit.length) { out.push(message); return; }
      if (hit.length >= count) return; // 整条消息的气泡都被选中 → 删除消息
      var bubbles = group.bubbles.map(function (bubble) { return bubble.text; });
      var translations = group.bubbles.map(function (bubble) { return bubble.translation; });
      for (var j = hit.length - 1; j >= 0; j--) {
        bubbles.splice(hit[j], 1);
        translations.splice(hit[j], 1);
      }
      var text = rebuildReplyText(group.narrations, bubbles, translations);
      if (!text) return;
      var clone = {};
      Object.keys(message).forEach(function (key) { clone[key] = message[key]; });
      if (message.content != null && message.text == null) clone.content = text; else clone.text = text;
      out.push(clone);
    });
    return out;
  }

  // 重生成：按 turnId 删除整轮；老记录无 turnId 时只删目标消息（与上一轮行为一致）。
  function removeTurnFromHistory(history, bubbleId) {
    var list = Array.isArray(history) ? history.slice() : [];
    var info = parseBubbleId(bubbleId);
    var targetIndex = -1;
    for (var i = 0; i < list.length; i++) {
      if (String(list[i] && list[i].mid) === info.mid) { targetIndex = i; break; }
    }
    if (targetIndex === -1) return list;
    var target = list[targetIndex];
    if (target && target.turnId) {
      return list.filter(function (message) {
        return !(message && message.turnId === target.turnId);
      });
    }
    list.splice(targetIndex, 1);
    return list;
  }

  // 交互层统一入口：按 bubbleId 定位到具体气泡，不依赖 DOM。
  function resolveBubble(history, bubbleId) {
    var info = parseBubbleId(bubbleId);
    var list = Array.isArray(history) ? history : [];
    var message = null;
    var messageIndex = -1;
    for (var i = 0; i < list.length; i++) {
      if (String(list[i] && list[i].mid) === info.mid) { message = list[i]; messageIndex = i; break; }
    }
    if (!message || message.type === 'recalled') return null;
    var group = getMessageBubbles(message);
    var count = group.bubbles.length || 1;
    var index = Math.min(Math.max(info.index, 0), count - 1);
    var bubble = group.bubbles[index];
    return {
      mid: info.mid,
      message: message,
      messageIndex: messageIndex,
      index: index,
      count: count,
      text: bubble ? bubble.text : String(message.text || message.content || ''),
      translation: bubble ? bubble.translation : ''
    };
  }

  // Protect narration and think blocks while the existing page cleanup rules run.
  // The callback remains owned by the page, so user regex rules and settings stay unchanged.
  function cleanupReplyPreservingBlocks(raw, cleanupText) {
    var THINK_PH = '\u0000THINK_BLOCK\u0000';
    var NARR_PH = '\u0000NARR_BLOCK\u0000';
    var thinks = [];
    var narrations = [];
    var text = String(raw || '');
    var m;
    var thinkRegex = /<think>[\s\S]*?<\/think>/gi;
    while ((m = thinkRegex.exec(text)) !== null) thinks.push(m[0]);
    text = text.replace(thinkRegex, THINK_PH);
    var narrRegex = /<narratage>[\s\S]*?<\/narratage>/gi;
    while ((m = narrRegex.exec(text)) !== null) narrations.push(m[0]);
    text = text.replace(narrRegex, NARR_PH);
    text = cleanupText(text);
    var idx = 0;
    text = text.replace(new RegExp(THINK_PH.replace(/\u0000/g, '\\u0000'), 'g'), function () {
      return thinks[idx++] || '';
    });
    idx = 0;
    text = text.replace(new RegExp(NARR_PH.replace(/\u0000/g, '\\u0000'), 'g'), function () {
      return narrations[idx++] || '';
    });
    return text;
  }

  function isHiddenFromOnlineTimeline(message) {
    if (!message) return false;
    // 线下剧情消息、静默指令、线下到达开场（老数据可能没打 mode 但带 arrivalStart）
    if (message.mode === 'date' || message.silent || message.arrivalStart) return true;
    // 老数据里 type 没标 voice 但 text 以 [语音消息] 开头的占位文本，不进气泡流
    var t = String(message.text || message.content || '');
    if (t.indexOf('[语音消息]') === 0) return true;
    return false;
  }

  // Search indices must match renderAllMessages' visible-row indices exactly.
  // Keep error messages in the index (but not search results); exclude hidden
  // arrival and legacy-voice placeholders just like the chat timeline.
  function isOnlineSearchIndexVisible(message) {
    if (!message || isHiddenFromOnlineTimeline(message)) return false;
    var text = String((message && (message.text || message.content)) || '');
    return text.indexOf('定位失败') === -1 && text.indexOf('Timeout expired') === -1;
  }

  function isErrorMessage(message) {
    return !!(message && (message.isError || message.role === 'system_error'));
  }

  function isChatHistoryStorageKey(key, contactId) {
    if (typeof key !== 'string') return false;
    var scope = global.__MAO_ACCOUNT_SCOPE__;
    if (scope && !scope.ready) return false;
    var prefix = scope && scope.role !== 'super_admin'
      ? '__mao_account_v1__' + encodeURIComponent(scope.accountId) + '__' : '';
    var logical = prefix + 'chat_history_';
    return contactId == null ? key.startsWith(logical) : key === logical + contactId;
  }

  function recallNotice(message) {
    return message.recallBy ? message.recallBy + ' 撤回了一条消息' : '你撤回了一条消息';
  }

  function recallMessage(history, index, author) {
    var target = history[index];
    if (!target || target.type === 'recalled') return history;
    return history.map(function (message, i) {
      if (i === index) return {
        mid: target.mid, time: target.time, role: 'system', type: 'recalled', recallBy: author
      };
      // A damaged quote may carry only bubbleId (no mid); match its prefix.
      var quoteMid = message && message.quote && message.quote.mid != null &&
          String(message.quote.mid) !== '' ? String(message.quote.mid)
        : (message && message.quote && message.quote.bubbleId != null
            ? String(message.quote.bubbleId).replace(/#\d+$/, '') : '');
      if (message && message.quote && target.mid != null &&
          quoteMid === String(target.mid)) {
        return Object.assign({}, message, { quote: { mid: target.mid, recalled: true } });
      }
      return message;
    });
  }

  function getMessageText(message) {
    if (!message || message.hiddenInV21 === true || message.type === 'recalled' ||
        message.deleted || message.recalled) return '';
    var visible = visibleSegmentText(message);
    if (visible !== null) return visible;
    return String((message.text || message.content) || '');
  }

  function isSentMessage(message) {
    return !!(message && (message.role === 'sent' || message.role === 'user'));
  }

  function isSearchableMessage(message) {
    return isOnlineSearchIndexVisible(message) && message.type !== 'recalled' &&
      !isErrorMessage(message) &&
      getMessageText(message).length > 0;
  }

  global.ChatMessagePolicy = {
    REPLY_BUBBLE_MAX: REPLY_BUBBLE_MAX,
    normalizeReplyBubbleMode: normalizeReplyBubbleMode,
    naturalReplyPrompt: naturalReplyPrompt,
    parseNaturalReply: parseNaturalReply,
    splitReplySegments: splitReplySegments,
    stripInternalReasoning: stripInternalReasoning,
    extractMemoryMarkers: extractMemoryMarkers,
    parseReplyContent: parseReplyContent,
    buildReplyMessages: buildReplyMessages,
    bubbleIdFor: bubbleIdFor,
    parseBubbleId: parseBubbleId,
    getMessageBubbles: getMessageBubbles,
    rebuildReplyText: rebuildReplyText,
    replaceBubbleInText: replaceBubbleInText,
    removeBubbleFromText: removeBubbleFromText,
    applyBubbleTranslation: applyBubbleTranslation,
    removeBubblesFromHistory: removeBubblesFromHistory,
    removeTurnFromHistory: removeTurnFromHistory,
    resolveBubble: resolveBubble,
    stripTranslationMarkers: stripTranslationMarkers,
    cleanupReplyPreservingBlocks: cleanupReplyPreservingBlocks,
    isHiddenFromOnlineTimeline: isHiddenFromOnlineTimeline,
    isOnlineSearchIndexVisible: isOnlineSearchIndexVisible,
    isErrorMessage: isErrorMessage,
    isChatHistoryStorageKey: isChatHistoryStorageKey,
    recallMessage: recallMessage,
    recallNotice: recallNotice,
    hiddenSegmentSet: hiddenSegmentSet,
    visibleSegmentText: visibleSegmentText,
    projectVisibleMessage: projectVisibleMessage,
    isQuoteWithdrawn: isQuoteWithdrawn,
    getMessageText: getMessageText,
    isSentMessage: isSentMessage,
    isSearchableMessage: isSearchableMessage
  };
})(typeof window !== 'undefined' ? window : globalThis);
