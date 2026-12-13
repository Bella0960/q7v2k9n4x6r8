/* MAOMAO Chat Send Policy
 * Pure normalization of sendMsg's legacy options. No DOM, storage, or API calls.
 */
(function (global) {
  'use strict';

  function normalizeOptions(opts, inputValue) {
    var customText = (opts && typeof opts.text === 'string') ? opts.text.trim() : '';
    var silent = !!(opts && opts.silent);
    var contextOnly = !!(opts && opts.contextOnly);
    var regenDirection = (opts && typeof opts.regenDirection === 'string') ? opts.regenDirection.trim() : '';
    var isRegen = !!(opts && opts.isRegenerate);
    var isGroupFollowup = !!(opts && opts.groupFollowup);
    var groupAutoDepth = Math.max(0, parseInt(opts && opts.groupAutoDepth, 10) || 0);
    // A draft is not a sent message: retries/regeneration must consult saved history only.
    // Explicit opts.text remains authoritative for intentional internal prompts.
    var text = customText || ((contextOnly || isRegen) ? '' :
      (typeof inputValue === 'string' ? inputValue.trim() : ''));

    return {
      customText: customText,
      silent: silent,
      contextOnly: contextOnly,
      regenDirection: regenDirection,
      isRegen: isRegen,
      isGroupFollowup: isGroupFollowup,
      groupAutoDepth: groupAutoDepth,
      text: text
    };
  }

  // Keep sendMsg's guard order intact. Query callbacks are lazy so blocked/busy
  // paths do not trigger later checks (especially group member availability).
  function evaluatePreflight(options) {
    options = options || {};
    if (!options.text && !options.isRegen && !options.contextOnly) return 'empty';

    if (typeof options.isBlocked === 'function' && options.isBlocked()) return 'blocked';
    if (typeof options.isSending === 'function' && options.isSending()) return 'busy';

    var isGroupChat = typeof options.isGroupChat === 'function'
      ? options.isGroupChat()
      : !!options.isGroupChat;
    if (!isGroupChat) return 'ready';

    var hasGroup = typeof options.hasGroup === 'function'
      ? options.hasGroup()
      : !!options.hasGroup;
    if (!hasGroup || options.isRegen || options.contextOnly) return 'ready';

    var availableMembers = typeof options.getAvailableGroupMembers === 'function'
      ? options.getAvailableGroupMembers()
      : [];
    if (!availableMembers.length) return 'group-unavailable';
    return 'ready';
  }

  function locateUserMessage(history, mid, time, failedOnly) {
    if (!Array.isArray(history)) return -1;
    var hasId = mid != null && String(mid) !== '';
    var matches = [];
    for (var i = 0; i < history.length; i++) {
      var m = history[i];
      if (!m || typeof m !== 'object') continue;
      if (hasId ? (m.mid != null && String(m.mid) === String(mid))
                : ((m.mid == null || m.mid === '') && time != null && String(m.time) === String(time))) matches.push(i);
    }
    if (matches.length !== 1) return -1;
    var target = history[matches[0]];
    if (target.role !== 'user' || (failedOnly && !target.sendFailed)) return -1;
    return matches[0];
  }

  function buildRetryModelHistory(history, target) {
    if (!target) return history;
    var index = locateUserMessage(history, target.mid, target.time, true);
    if (index < 0) return null;
    var projected = history.slice();
    var copy = Object.assign({}, projected[index]);
    delete copy.sendFailed;
    delete copy.sendFailedReason;
    projected[index] = copy;
    return projected;
  }

  global.ChatSendPolicy = {
    normalizeOptions: normalizeOptions,
    evaluatePreflight: evaluatePreflight,
    locateUserMessage: locateUserMessage,
    buildRetryModelHistory: buildRetryModelHistory
  };
})(typeof window !== 'undefined' ? window : globalThis);
