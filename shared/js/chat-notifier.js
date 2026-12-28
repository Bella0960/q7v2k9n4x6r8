/* ============================================================
 * chat-notifier.js — 跨页未读角标 + 顶部消息弹窗（仿 QQ/微信 heads-up）
 *
 * 原理（last-read 指针，不依赖页面常驻）：
 *   - 每个会话一个 last-read 时间戳：localStorage['chat_lastread_<id>']
 *   - 聊天详情页打开某会话时把指针推到最新一条消息；
 *     之后该会话再落库的 role==='assistant' 消息，全部视为未读。
 *   - 其它带底部导航的页面（聊天列表/联系人/空间/我的）每 1.5s 轮询一次：
 *       1) 汇总所有会话未读总数 → 刷底部「聊天」Tab 的红色数字角标；
 *       2) 发现一条比上次弹窗更新的未读消息 → 从手机顶部滑下通知条，
 *          点头像/卡片直接跳回该会话。
 *
 * 被两处加载：
 *   - nav.js 动态注入 → 负责刷角标 + 弹通知；
 *   - chat-detail.html 直接 <script> → 负责 markOpen / markSeen / 中途退出保文。
 * ============================================================ */
(function (global) {
    'use strict';

    var scriptEl = document.currentScript;
    // chat-notifier.js 位于 <root>/shared/js/，故站点根 = 再上两级
    var appBase = scriptEl ? new URL('../../', scriptEl.src).pathname : '/';
    // 去除可能的尾斜杠，方便拼接
    if (appBase.length > 1 && appBase.charAt(appBase.length - 1) === '/') {
        appBase = appBase.slice(0, -1);
    }

    var POLL_MS = 1500;
    var POPUP_DURATION_MS = 3600;
    var POPUP_SEEN_KEY = 'chat_popup_seen_ts'; // sessionStorage，关页面即忘
    var BADGE_ID = 'navChatBadge';

    var ChatNotifier = {};

    /* ---------- 小工具 ---------- */
    // Withdrawn segments (hiddenSegments) must not reach previews or
    // proactive/follow-up AI context raw; fail closed without the policy.
    function visibleRawText(message, raw) {
        var segMark = message && message.hiddenSegments;
        if (segMark == null || segMark === false || segMark === 0 || segMark === '' ||
            (Array.isArray(segMark) && !segMark.length)) return raw;
        var policy = global.ChatMessagePolicy;
        if (!policy || typeof policy.visibleSegmentText !== 'function') return '';
        var visible = policy.visibleSegmentText(message);
        return visible === null ? '' : visible;
    }
    function safeGet(key) {
        try { return localStorage.getItem(key); } catch (e) { return null; }
    }
    function safeSet(key, val) {
        try { localStorage.setItem(key, typeof val === 'string' ? val : JSON.stringify(val)); return true; }
        catch (e) { return false; }
    }
    function safeJsonParse(s) {
        if (!s) return null;
        try { return JSON.parse(s); } catch (e) { return null; }
    }
    // Master gate from settings 04. Missing key keeps legacy per-role behavior;
    // an explicit false pauses every role, including roles with their own true.
    function proactiveGlobalEnabled() {
        var devices = safeJsonParse(safeGet('cloud_devices'));
        return !devices || devices.contact !== false;
    }
    // Settings 04 narrows local automatic generation only. Keep the previous
    // quiet-hour rules as an additional safeguard; no permission can authorize
    // cross-role archives or widen the existing scheduler.
    function scheduledPolicy(now) {
        var raw = safeGet('cloud_devices'), cfg = safeJsonParse(raw);
        if (raw !== null && (!cfg || typeof cfg !== 'object' || Array.isArray(cfg))) return {allowed:false};
        cfg = cfg || {};
        var permissions = cfg.permissions;
        if (permissions != null && (!Array.isArray(permissions) || permissions.length !== 5 ||
            permissions.some(function(v){return typeof v !== 'boolean';}))) return {allowed:false};
        var sources = permissions || [true,true,true,true,false];
        var scope=global.__MAO_ACCOUNT_SCOPE__, declared=global.document?.querySelector?.('meta[name="mao-account-id"]')?.content || '';
        var account=scope?String(scope.accountId||''):'';
        var allowed = proactiveGlobalEnabled() && sources[0] && sources[2] &&
            (!scope||scope.ready===true) && (!declared||declared===account);
        // Persona and current conversation are identity/continuity prerequisites.
        // Do not generate a generic or context-free substitute when either is off.
        function minutes(value) {
            if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
            return Number(value.slice(0,2))*60+Number(value.slice(3));
        }
        var start = minutes(cfg.start), end = minutes(cfg.end);
        if (cfg.start != null || cfg.end != null) {
            if (start === null || end === null || start === end) allowed=false;
            else {
                var date = new Date(now == null ? Date.now() : now), minute = date.getHours()*60+date.getMinutes();
                allowed=allowed && Number.isFinite(minute) && (start<end ? minute>=start&&minute<end : minute>=start||minute<end);
            }
        }
        return {allowed:!!allowed,worldbook:sources[1],memory:sources[3],
            stamp:JSON.stringify([account,cfg.contact!==false,cfg.start||null,cfg.end||null,cfg.policyRevision||null,sources.slice(0,4)])};
    }
    function scheduledAllowed(now, stamp) {
        var policy=scheduledPolicy(now);
        return policy.allowed && (stamp===undefined || policy.stamp===stamp);
    }
    function safeImgSrc(u) {
        var s = String(u == null ? '' : u).trim().replace(/[\u0000-\u001F\u007F-\u009F]/g, '');
        if (!s) return '';
        if (/^data\s*:\s*image\/(?:png|jpe?g|gif|webp|bmp|svg\+xml|avif);/i.test(s)) return s;
        if (/^https?:\/\//i.test(s)) return s;
        if (/^blob:/i.test(s)) return s;
        if (/^(?:\.|\/)/.test(s)) return s;
        return '';
    }
    function escapeHtml(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function readHistory(roleId) {
        var arr = safeJsonParse(safeGet('chat_history_' + roleId));
        return Array.isArray(arr) ? arr : [];
    }
    // Automatic AI generation must never treat a broken or unavailable chat
    // history as a new conversation: it would spend API money but fail to save.
    // Unlike the read-only unread badge, automatic writes require a valid
    // existing primary history, with no old phone_data_v2 fallback.
    function readAutomaticHistory(roleId) {
        try {
            var raw = localStorage.getItem('chat_history_' + roleId);
            if (raw === null) return null;
            var parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : null;
        } catch (error) { return null; }
    }
    function automaticStorageReady() {
        if (!(global.navigator && global.navigator.locks &&
            typeof global.navigator.locks.request === 'function')) return false;
        // A protected account page must not pay for AI generation before its
        // localStorage proxy has been bound to the declared identity.
        try {
            var declared = global.document && typeof global.document.querySelector === 'function'
                ? global.document.querySelector('meta[name="mao-account-id"]') : null;
            var id = declared && String(declared.content || '').trim();
            if (id) {
                var scope = global.__MAO_ACCOUNT_SCOPE__;
                if (!scope || scope.ready !== true || scope.accountId !== id) return false;
            }
            return true;
        } catch (e) { return false; }
    }
    function readCharacters() {
        var arr = safeJsonParse(safeGet('ai_custom_characters'));
        return Array.isArray(arr) ? arr : [];
    }
    function readGroups() {
        var arr = safeJsonParse(safeGet('phone_groups'));
        return Array.isArray(arr) ? arr : [];
    }
    // 判断当前页面是不是某个会话的聊天详情页
    function isR21Detail() {
        return /\/chat\/v21\/r21\.html$/i.test(location.pathname);
    }
    function currentDetailRoleId() {
        if (isR21Detail()) {
            var current = global.MaoV21Chat && global.MaoV21Chat.current && global.MaoV21Chat.current();
            if (current && current.id != null) return String(current.id);
            var query = new URLSearchParams(location.search);
            // R21 is a detail document even before its role has hydrated.
            return query.get('id') || query.get('chat') || '__r21__';
        }
        if (location.pathname.replace(/\\/g, '/').toLowerCase().indexOf('chat-detail.html') === -1) return '';
        try {
            var p = new URLSearchParams(window.location.search);
            return p.get('id') || '';
        } catch (e) { return ''; }
    }

    /* ---------- 会话展示信息（角色/群聊统一） ---------- */
    function buildContactIndex() {
        var map = {}; // id -> {id, name, avatar, isGroup}
        readCharacters().forEach(function (c) {
            if (c && c.id != null) {
                map[String(c.id)] = {
                    id: String(c.id),
                    name: c.name || c.nickname || '角色',
                    avatar: c.avatar || '',
                    persona: c.persona || c.prompt || '',
                    relationship: c.relationship || c.relationshipType || c.relationshipStage || 'friend',
                    isGroup: false
                };
            }
        });
        readGroups().forEach(function (g) {
            if (g && g.id != null) {
                map[String(g.id)] = {
                    id: String(g.id),
                    name: g.name || '群聊',
                    avatar: g.avatar || '',
                    groupMuted: !!(g.preferences && g.preferences.muted === true),
                    isGroup: true
                };
            }
        });
        return map;
    }

    /* ---------- 未读统计 ---------- */
    // 统计单个会话未读：该会话里 time > lastread 的 assistant 消息条数。
    // 多气泡回复按 turnId 去重：同一轮回复拆成多条消息也只算 1 条未读。
    var unreadCache = new Map();
    var unreadCacheScope;
    var unreadCacheAccountId;
    var unreadCacheUnits = 0;
    // Aggregate only the compact unread results; immutable history records
    // remain in storage and continue using the existing bounded parse cache.
    var unreadSummary = null, notifierParked = false;
    var MAX_UNREAD_CACHE_ENTRIES = 32;
    var MAX_UNREAD_CACHE_UNITS = 2 * 1024 * 1024;

    function clearUnreadCache() {
        unreadCache.clear();
        unreadCacheUnits = 0;
        unreadCacheScope = null;
        unreadCacheAccountId = '';
        unreadSummary = null;
    }

    function syncUnreadCacheScope() {
        // The account proxy can be revoked without changing the scope object.
        var scope = global.__MAO_ACCOUNT_SCOPE__;
        var scopeKey = scope && scope.ready === true ? scope : null;
        var accountId = scopeKey ? String(scopeKey.accountId || '') : '';
        if (unreadCacheScope !== scopeKey || unreadCacheAccountId !== accountId) {
            clearUnreadCache();
            unreadCacheScope = scopeKey;
            unreadCacheAccountId = accountId;
        }
    }

    function unreadOf(contact) {
        // Reuse only read-only badge/preview results for byte-identical local data.
        var scopeKey = unreadCacheAccountId;
        var key = contact.id;
        var raw = safeGet('chat_history_' + key);
        var lastread = Number(safeGet('chat_lastread_' + key)) || 0;
        var previous = scopeKey ? unreadCache.get(key) : null;
        if (previous && previous.raw === raw && previous.lastread === lastread) return previous.result;
        if (previous) {
            unreadCache.delete(key);
            unreadCacheUnits -= previous.raw.length;
        }
        var parsed = safeJsonParse(raw);
        var history = Array.isArray(parsed) ? parsed : [];
        var count = 0, newest = null;
        var seenTurns = Object.create(null);
        for (var i = 0; i < history.length; i++) {
            var m = history[i];
            if (!m) continue;
            if (m.role !== 'assistant') continue;
            if (m.isError || m.type === 'call' || m.type === 'system') continue;
            var t = Number(m.time) || 0;
            if (t > lastread) {
                // 老记录没有 turnId，保持逐条计数；新记录按整轮回复去重。
                if (m.turnId) {
                    var turnKey = 'turn:' + String(m.turnId);
                    if (seenTurns[turnKey]) {
                        if (!newest || t > Number(newest.time)) newest = m;
                        continue;
                    }
                    seenTurns[turnKey] = true;
                }
                count++;
                if (!newest || t > Number(newest.time)) newest = m;
            }
        }
        var result = { count: count, newest: newest };
        // Leave unusually large histories uncached rather than retaining them all.
        if (scopeKey && typeof raw === 'string' && raw.length + unreadCacheUnits <= MAX_UNREAD_CACHE_UNITS &&
            unreadCache.size < MAX_UNREAD_CACHE_ENTRIES) {
            unreadCache.set(key, { raw: raw, lastread: lastread, result: result });
            unreadCacheUnits += raw.length;
        }
        return result;
    }

    function isMuted(contact) {
        if (safeGet('chat_mute_' + contact.id) === 'true') return true;
        return contact.isGroup && contact.groupMuted;
    }

    /* ---------- 聊天详情页调用：打开会话 = 全部已读 ---------- */
    ChatNotifier.markOpen = function (roleId) {
        if (!roleId) return;
        var history = readHistory(roleId);
        var lastT = 0;
        for (var i = 0; i < history.length; i++) {
            var t = Number(history[i] && history[i].time) || 0;
            if (t > lastT) lastT = t;
        }
        safeSet('chat_lastread_' + roleId, String(lastT || Date.now()));
    };

    /* ---------- 聊天详情页调用：用户正在看的这条回复算已读 ---------- */
    ChatNotifier.markSeen = function (roleId, time) {
        if (!roleId) return;
        var cur = Number(safeGet('chat_lastread_' + roleId)) || 0;
        var t = Number(time) || Date.now();
        if (t > cur) safeSet('chat_lastread_' + roleId, String(t));
    };

    /* ---------- 底部角标 ---------- */
    function ensureBadgeEl() {
        var navTab = document.querySelector('.archive-v19-rootnav [data-archive-nav-key="chat"], .floating-nav .nav-tab[href*="chat/chat/chat.html"]');
        if (!navTab) return null;
        var badge = document.getElementById(BADGE_ID);
        if (!badge) {
            badge = document.createElement('span');
            badge.id = BADGE_ID;
            badge.className = 'nav-chat-badge';
            badge.style.cssText = [
                'position:absolute',
                'top:-4px',
                'right:-8px',
                'min-width:16px',
                'height:16px',
                'padding:0 4px',
                'border-radius:999px',
                'background:#FA5151',
                'color:#fff',
                'font-size:10px',
                'font-weight:700',
                'line-height:16px',
                'text-align:center',
                'box-shadow:0 0 0 1.5px #fff',
                'display:none',
                'z-index:10',
                'box-sizing:border-box'
            ].join(';');
            navTab.appendChild(badge);
        }
        return badge;
    }
    function refreshBadge(total) {
        var badge = ensureBadgeEl();
        if (!badge) return;
        if (total > 0) {
            var label = total > 99 ? '99+' : String(total);
            if (badge.textContent !== label) badge.textContent = label;
            if (badge.style.display !== 'block') badge.style.display = 'block';
        } else {
            if (badge.style.display !== 'none') badge.style.display = 'none';
        }
    }

    /* ---------- 顶部通知弹窗 ---------- */
    function ensurePopupStyles() {
        if (document.getElementById('chatNotifierStyles')) return;
        var style = document.createElement('style');
        style.id = 'chatNotifierStyles';
        style.textContent = [
            '.cn-popup {',
            '  position:absolute;',
            '  top:8px; left:10px; right:10px;',
            '  display:flex; align-items:center; gap:10px;',
            '  padding:10px 12px;',
            '  background:rgba(255,255,255,0.92);',
            '  backdrop-filter:blur(18px); -webkit-backdrop-filter:blur(18px);',
            '  border:1px solid rgba(0,0,0,0.06);',
            '  border-radius:16px;',
            '  box-shadow:0 8px 28px rgba(0,0,0,0.14);',
            '  z-index:900;',
            '  cursor:pointer;',
            '  transform:translateY(-140%);',
            '  opacity:0;',
            '  transition:transform .32s cubic-bezier(.22,.9,.3,1.1), opacity .28s ease;',
            '  -webkit-tap-highlight-color:transparent;',
            '}',
            '.cn-popup.show { transform:translateY(0); opacity:1; }',
            '.cn-popup .cn-avatar {',
            '  width:38px; height:38px; border-radius:9px; flex:0 0 38px;',
            '  background:#dedede; overflow:hidden;',
            '  display:flex; align-items:center; justify-content:center;',
            '  font-size:16px; font-weight:700; color:#666;',
            '}',
            '.cn-popup .cn-avatar img { width:100%; height:100%; object-fit:cover; }',
            '.cn-popup .cn-body { flex:1; min-width:0; }',
            '.cn-popup .cn-name {',
            '  font-size:13px; font-weight:600; color:#111;',
            '  white-space:nowrap; overflow:hidden; text-overflow:ellipsis;',
            '}',
            '.cn-popup .cn-text {',
            '  font-size:12px; color:#888; margin-top:2px;',
            '  white-space:nowrap; overflow:hidden; text-overflow:ellipsis;',
            '}',
            '.cn-popup .cn-tag {',
            '  flex:0 0 auto; font-size:10px; color:#aaa; margin-left:4px;',
            '}'
        ].join('\n');
        document.head.appendChild(style);
    }

    var popupEl = null;
    var popupTimer = null;

    function dismissPopup() {
        if (!popupEl) return;
        popupEl.classList.remove('show');
        var el = popupEl;
        setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 320);
        popupEl = null;
        if (popupTimer) { clearTimeout(popupTimer); popupTimer = null; }
    }

    function showPopup(contact, message) {
        ensurePopupStyles();
        dismissPopup();

        var host = document.querySelector('.phone-mockup') || document.body;
        popupEl = document.createElement('div');
        popupEl.className = 'cn-popup';

        var avSrc = safeImgSrc(contact.avatar);
        var avatarInner = avSrc
            ? '<img src="' + escapeHtml(avSrc) + '" alt="">'
            : '';

        var preview = String(visibleRawText(message, message.text || '')).replace(/\s+/g, ' ').trim();
        if (message.type === 'image') preview = '[图片]';
        else if (message.type === 'gift') preview = '[礼物] ' + (message.gift && message.gift.name ? message.gift.name : '');
        else if (message.type === 'redpacket') preview = '[红包]';
        else if (message.type === 'transfer') preview = '[转账]';

        var dispName = contact.name;
        if (contact.isGroup && message.name) dispName = message.name + ' 在' + contact.name;

        popupEl.innerHTML =
            '<div class="cn-avatar">' + avatarInner + '</div>' +
            '<div class="cn-body">' +
              '<div class="cn-name">' + escapeHtml(dispName) + '</div>' +
              '<div class="cn-text">' + escapeHtml(preview) + '</div>' +
            '</div>' +
            '<div class="cn-tag">现在</div>';

        popupEl.addEventListener('click', function () {
            var id = encodeURIComponent(contact.id);
            dismissPopup();
            window.location.href = appBase + '/chat/v21/r21.html?id=' + id;
        });

        host.appendChild(popupEl);
        // 下一帧再加 show，触发过渡
        requestAnimationFrame(function () {
            requestAnimationFrame(function () {
                if (popupEl) popupEl.classList.add('show');
            });
        });
        popupTimer = setTimeout(dismissPopup, POPUP_DURATION_MS);
    }

    /* ---------- 轮询：刷角标 + 发现新未读就弹窗 ---------- */
    function supportsUnreadEvents() {
        var scope = global.__MAO_ACCOUNT_SCOPE__;
        return !!(scope && scope.ready === true && scope.notifierEvents === true);
    }

    function unreadEventId(key) {
        var prefixes = ['chat_history_', 'chat_lastread_', 'chat_mute_'];
        for (var i = 0; i < prefixes.length; i++) {
            if (key.indexOf(prefixes[i]) === 0) return key.slice(prefixes[i].length);
        }
        return '';
    }

    function compactUnreadMessage(message) {
        if (!message) return null;
        // Project here: the compact copy drops hiddenSegments, so a later
        // projection in showPopup would no longer see the mark.
        var withdrawn = message.hiddenInV21 === true || message.deleted ||
            message.recalled || message.type === 'recalled';
        return {time:message.time, type:message.type,
            text: withdrawn ? '' : visibleRawText(message, message.text || ''),
            name:message.name,
            gift:message.gift && {name:message.gift.name}};
    }

    function refreshUnreadSummaryEntry(id) {
        var contact = unreadSummary.contacts[id];
        if (!contact) return;
        var u = unreadOf(contact);
        unreadSummary.rows.set(id, {
            count:u.count, newest:compactUnreadMessage(u.newest), muted:u.count > 0 && isMuted(contact)
        });
    }

    function tick(dirtyKeys) {
        if (notifierParked || document.visibilityState === 'hidden') return;
        syncUnreadCacheScope();
        var detailId = currentDetailRoleId();
        var eventScope = supportsUnreadEvents();
        var full = !eventScope || !unreadSummary || !Array.isArray(dirtyKeys) ||
            dirtyKeys.some(function (key) { return key === 'ai_custom_characters' || key === 'phone_groups'; });
        if (full) {
            var contacts = buildContactIndex();
            // Keep only compact label data between events; personas and avatar
            // images need not stay resident with every unread summary.
            unreadSummary = {contacts:Object.create(null), rows:new Map()};
            Object.keys(contacts).forEach(function (id) {
                var c = contacts[id];
                unreadSummary.contacts[id] = {id:c.id,name:c.name,isGroup:c.isGroup,groupMuted:c.groupMuted};
                refreshUnreadSummaryEntry(id);
            });
        } else {
            var changed = new Set();
            dirtyKeys.forEach(function (key) {
                var id = unreadEventId(key); if (id) changed.add(id);
            });
            changed.forEach(refreshUnreadSummaryEntry);
        }
        var total = 0;
        var newest = null; // {contact, message, time}
        unreadSummary.rows.forEach(function (u,id) {
            if (u.count > 0) {
                total += u.count;
                if (!u.muted && id !== detailId && u.newest) {
                    var t = Number(u.newest.time) || 0;
                    if (!newest || t > newest.time) {
                        newest = {contact:unreadSummary.contacts[id],message:u.newest,time:t};
                    }
                }
            }
        });

        refreshBadge(total);

        // 决定是否弹窗：只对"本次页面生命周期内第一次见到的更新消息"弹一次。
        // 门槛放宽松：页面加载前 4 秒内落库的消息（典型就是刚退出聊天页时
        // pagehide 把流式半截消息存下来那一下）也弹；更早的历史未读不弹，避免一进页面就吓人一跳。
        var seen = 0;
        try { seen = Number(sessionStorage.getItem(POPUP_SEEN_KEY)) || 0; } catch (e) {}
        if (newest && newest.time > seen) {
            try { sessionStorage.setItem(POPUP_SEEN_KEY, String(newest.time)); } catch (e) {}
            if (newest.time > bootTs - 4000) {
                var contact = buildContactIndex()[newest.contact.id] || newest.contact;
                showPopup(contact, newest.message);
            }
        }
    }


    /* ---------- 自主联系：仅在 MAOMAO 前台打开时检查 ---------- */
    var PROACTIVE_CHECK_MS = 5 * 60 * 1000;
    var PROACTIVE_GLOBAL_COOLDOWN_MS = 24 * 60 * 60 * 1000;
    var PROACTIVE_MIN_IDLE_MS = 8 * 60 * 60 * 1000;
    var PROACTIVE_LOCK_KEY = 'chat_proactive_request_lock';
    var proactiveSchedulerStarted = false;
    var proactiveRequestPending = false;
    var proactiveDependenciesPromise = null;

    function proactiveAsset(path) {
        return appBase + (appBase.charAt(appBase.length - 1) === '/' ? '' : '/') + path;
    }

    function loadProactiveScript(src, ready) {
        if (ready()) return Promise.resolve(true);
        return new Promise(function (resolve) {
            var script = document.createElement('script');
            script.src = src;
            script.async = true;
            script.onload = function () { resolve(!!ready()); };
            script.onerror = function () { resolve(false); };
            document.head.appendChild(script);
        });
    }

    function ensureProactiveDependencies() {
        // Dynamically initiated proactive chats must load the shared JSON parser
        // before PhoneAPI.completeJSON (normal pages include it synchronously).
        if (!global.AIResponseParser || typeof global.AIResponseParser.parseJSON !== 'function') {
            return loadProactiveScript(
                proactiveAsset('shared/js/phone/ai-response-parser.js?v=20261120parser1'),
                function () { return !!global.AIResponseParser &&
                    typeof global.AIResponseParser.parseJSON === 'function'; }
            ).then(function (ready) {
                return ready ? ensureProactiveDependencies() : false;
            });
        }
        if (global.PhoneStorage && global.PhoneAPI && typeof global.PhoneAPI.completeJSON === 'function' &&
            global.ChatPresencePolicy && typeof global.ChatPresencePolicy.evaluateProactiveContact === 'function') {
            return loadProactiveScript(
                proactiveAsset('shared/js/phone/chat-history-atomic.js?v=20261129atomic1'),
                function () { return !!global.ChatHistoryAtomic && typeof global.ChatHistoryAtomic.appendIf === 'function'; }
            );
        }
        if (proactiveDependenciesPromise) return proactiveDependenciesPromise;
        proactiveDependenciesPromise = loadProactiveScript(
            proactiveAsset('shared/js/phone/phone_storage.js'),
            function () { return !!global.PhoneStorage; }
        ).then(function (ok) {
            if (!ok) return false;
            return loadProactiveScript(
                proactiveAsset('shared/js/phone/phone_api.js'),
                function () { return !!global.PhoneAPI && typeof global.PhoneAPI.completeJSON === 'function'; }
            );
        }).then(function (ok) {
            if (!ok) return false;
            return loadProactiveScript(
                proactiveAsset('shared/js/phone/chat-presence-policy.js?v=20261119scheduled1'),
                function () { return !!global.ChatPresencePolicy && typeof global.ChatPresencePolicy.evaluateProactiveContact === 'function'; }
            );
        }).then(function (ok) {
            if (!ok) return false;
            return loadProactiveScript(
                proactiveAsset('shared/js/phone/chat-history-atomic.js?v=20261129atomic1'),
                function () { return !!global.ChatHistoryAtomic && typeof global.ChatHistoryAtomic.appendIf === 'function'; }
            );
        }).then(function (ok) {
            if (!ok) proactiveDependenciesPromise = null;
            return ok;
        }).catch(function () {
            proactiveDependenciesPromise = null;
            return false;
        });
        return proactiveDependenciesPromise;
    }


    // Lazy load the same canonical persona/protocol/worldbook reader as online
    // and offline chat. If any source fails, scheduled messages fail closed.
    var scheduledSourcesPromise = null;
    function ensureScheduledSources() {
        var maskReady = function () { return !!global.MaskSystem && typeof global.MaskSystem.getActiveIdentity === 'function'; };
        if (maskReady() && global.ChatScheduledRoleContext && typeof global.ChatScheduledRoleContext.build === 'function')
            return Promise.resolve(true);
        if (scheduledSourcesPromise) return scheduledSourcesPromise;
        var required = [
            ['shared/js/mask.js', maskReady],
            ['shared/js/phone/rp-default-protocol.js?v=20261118v1', function () { return !!global.MAOMAO_RP_DEFAULT_PROTOCOL; }],
            ['shared/js/phone/worldbook-trigger-policy.js', function () { return !!global.WorldbookTriggerPolicy; }],
            ['shared/js/phone/chat-context-policy.js?v=20261118historybudget1', function () { return !!global.ChatContextPolicy && typeof global.ChatContextPolicy.buildWorldbookInjectionText === 'function'; }],
            ['shared/js/phone/role-worldbook-bindings.js?v=20261119-qa1', function () { return !!global.RoleWorldbookBindings && typeof global.RoleWorldbookBindings.filterBooks === 'function'; }],
            ['shared/js/phone/chat-role-context.js?v=20261119source3', function () { return !!global.MAOMAOChatRoleContext && typeof global.MAOMAOChatRoleContext.buildSavedSourceEnvelope === 'function'; }],
            ['shared/js/phone/chat-scheduled-role-context.js?v=20261119scheduled1', function () { return !!global.ChatScheduledRoleContext && typeof global.ChatScheduledRoleContext.build === 'function'; }]
        ];
        scheduledSourcesPromise = required.reduce(function (promise, step) {
            return promise.then(function (ok) {
                return ok ? loadProactiveScript(proactiveAsset(step[0]), step[1]) : false;
            });
        }, Promise.resolve(true)).then(function (ok) {
            if (!ok) scheduledSourcesPromise = null;
            return ok;
        }).catch(function () {
            scheduledSourcesPromise = null;
            return false;
        });
        return scheduledSourcesPromise;
    }

    function buildScheduledSource(roleId, conversation, history, contextText, isGroup, policy) {
        if (!policy || !policy.allowed) return {ok:false,code:'context-permission'};
        var characters = readCharacters();
        var role = characters.find(function (item) { return item && String(item.id) === String(roleId); });
        if (!role || !global.ChatScheduledRoleContext) return { ok: false, code: 'missing-role' };
        var profile = safeJsonParse(safeGet('myProfile')) || {};
        if (global.MaskSystem && typeof global.MaskSystem.getActiveIdentity === 'function') {
            try {
                var effective = global.MaskSystem.getActiveIdentity(profile);
                if (effective && effective.profile) profile = effective.profile;
            } catch (_) {}
        }
        var userPersona = String(profile.about || profile.persona || '').trim();
        var roleMemories = [];
        try {
            if (policy.memory && global.PhoneStorage && typeof global.PhoneStorage.getMemories === 'function')
                roleMemories = global.PhoneStorage.getMemories(String(roleId)) || [];
        } catch (_) { return {ok:false,code:'memory-read'}; }
        if (!Array.isArray(roleMemories)) return {ok:false,code:'memory-invalid'};
        return global.ChatScheduledRoleContext.build({
            role: role, storage: localStorage, history: history,
            currentText: contextText, userName: String(profile.nickname || ''),
            userPersona: userPersona,
            memories: roleMemories, sourcePermissions:{worldbook:policy.worldbook,memory:policy.memory},
            groupId: isGroup ? String(conversation.id) : '',
            groupMembers: isGroup ? conversation.members : undefined,
            roleLoader: isGroup ? function (id) {
                return characters.find(function (item) { return item && String(item.id) === String(id); }) || null;
            } : undefined
        });
    }

    function scheduledReplyMatchesIdentity(role, text, isGroup, latestUserText) {
        var policy = global.MAOMAOChatRoleContext;
        var method = isGroup ? 'validateGroupOnlineReply' : 'validateDirectOnlineReply';
        return !!(policy && typeof policy[method] === 'function' &&
            policy[method]({role:role,text:text,latestUserText:latestUserText}).ok === true);
    }

    function ensureFollowUpDependencies() {
        return ensureProactiveDependencies().then(function (ok) {
            if (!ok) return false;
            if (global.ChatFollowUpPolicy && typeof global.ChatFollowUpPolicy.calculateDelay === 'function') return true;
            return loadProactiveScript(
                proactiveAsset('shared/js/phone/chat-followup-policy.js?v=20261122stop1'),
                function () { return !!global.ChatFollowUpPolicy && typeof global.ChatFollowUpPolicy.calculateDelay === 'function'; }
            );
        });
    }

    function proactiveIntervalHours(roleId) {
        var value = parseInt(safeGet('chat_proactive_interval_' + roleId), 10);
        return [24, 48, 72].indexOf(value) !== -1 ? value : 24;
    }

    function getBlockedIds() {
        var ids = safeJsonParse(safeGet('chat_blocked_ids'));
        return Array.isArray(ids) ? ids.map(String) : [];
    }

    function newestMeaningfulMessage(history) {
        for (var i = history.length - 1; i >= 0; i--) {
            var item = history[i];
            if (!item || item.silent || item.isError || item.role === 'system_error') continue;
            if (item.hidden || item.hiddenInV21 || item.deleted || item.recalled) continue;
            if (item.type && item.type !== 'text') continue;
            if (item.mode === 'date' || item.mode === 'narration' || item.mode === 'offline' ||
                item.voiceMode === 'date' || item.voiceMode === 'narration' || item.voiceMode === 'offline') continue;
            if (item.role !== 'user' && item.role !== 'sent' &&
                item.role !== 'assistant' && item.role !== 'received') continue;
            var text = String(visibleRawText(item, item.text || item.content || '')).trim();
            if (text.length < 2) continue;
            return { time: Number(item.time || item.timestamp) || 0, text: text, role: item.role };
        }
        return null;
    }

    function proactiveRoleAllowed(id) {
        if (safeGet('chat_proactive_contact_' + id) !== 'true') return false;
        var settings = safeJsonParse(safeGet('v21_chat_settings_' + id));
        return !(settings && (settings.replyTiming==='手动续写' || /^累计 [2-5] 条$/.test(settings.replyTiming))) && !(settings && settings.blocked === true) && !getBlockedIds().includes(String(id));
    }

    function chooseProactiveCandidate(now) {
        if (!scheduledAllowed(now)) return null;
        var globalAttemptAt = Number(safeGet('chat_proactive_global_attempt_at')) || 0;
        if (globalAttemptAt && now - globalAttemptAt >= 0 &&
            now - globalAttemptAt < PROACTIVE_GLOBAL_COOLDOWN_MS) return null;

        var contacts = buildContactIndex();
        var candidates = [];
        Object.keys(contacts).forEach(function (id) {
            var contact = contacts[id];
            if (!contact || contact.isGroup || !proactiveRoleAllowed(id)) return;

            var history = readAutomaticHistory(id);
            if (!history) return;
            var intervalMs = proactiveIntervalHours(id) * 60 * 60 * 1000;
            var roleAttemptAt = Number(safeGet('chat_proactive_last_attempt_' + id)) || 0;
            var evaluation = global.ChatPresencePolicy.evaluateProactiveContact(history, {
                enabled: true,
                blocked: false,
                pageVisible: true,
                now: now,
                minIdleMs: PROACTIVE_MIN_IDLE_MS,
                maxInactiveMs: 30 * 24 * 60 * 60 * 1000,
                globalCooldownMs: PROACTIVE_GLOBAL_COOLDOWN_MS,
                roleCooldownMs: intervalMs,
                globalLastAttemptAt: globalAttemptAt,
                roleLastAttemptAt: roleAttemptAt,
                quietStartHour: 9,
                quietEndHour: 22
            });
            if (!evaluation.eligible) return;
            var latest = newestMeaningfulMessage(history);
            if (!latest || latest.time !== evaluation.lastMessageAt) return;
            candidates.push({
                contact: contact,
                history: history,
                evaluation: evaluation,
                latest: latest,
                lastUserMessageAt: evaluation.lastUserMessageAt
            });
        });

        candidates.sort(function (a, b) {
            return b.lastUserMessageAt - a.lastUserMessageAt;
        });
        return candidates[0] || null;
    }

    function historyForProactivePrompt(history) {
        var result = [];
        (Array.isArray(history) ? history : []).slice(-14).forEach(function (item) {
            if (!item || item.silent || item.isError || item.role === 'system_error') return;
            if (item.hidden || item.hiddenInV21 || item.deleted || item.recalled) return;
            if (item.type && item.type !== 'text') return;
            if (item.role !== 'user' && item.role !== 'sent' &&
                item.role !== 'assistant' && item.role !== 'received') return;
            var content = String(visibleRawText(item, item.text || item.content || ''))
                .replace(/<(think|reasoning|analysis)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ')
                .replace(/<narratage\b[^>]*>[\s\S]*?(?:<\/narratage\s*>|$)/gi, ' ')
                .replace(/\[中译[:：][^\]]{0,800}\]/g, ' ')
                .replace(/\[(?:记住|心声|红包|转账|图片|亲属卡|亲密付|调整亲属卡|撤销亲属卡|发起语音通话|群关系互动|群关系变化|群私聊|群动作|群投票|群接龙)[^\]]*\]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
            if (content.length < 2) return;
            result.push({
                role: item.role === 'user' || item.role === 'sent' ? 'user' : 'assistant',
                content: content.slice(0, 700)
            });
        });
        return result;
    }

    function cleanProactiveMessage(value) {
        var text = String(value == null ? '' : value)
            .replace(/<[^>]*>/g, ' ')
            .replace(/\[(?:红包|转账|图片|亲属卡|亲密付|心声|记住|发起语音通话|群动作|群投票|群接龙|群私聊)[^\]]*\]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (text.length < 2 || text.length > 220) return '';
        if (/\[[^\]]{1,100}\]/.test(text) || /https?:\/\//i.test(text)) return '';
        return text;
    }

    async function checkProactiveContacts() {
        if (!automaticStorageReady()) return;
        if (!scheduledAllowed()) return;
        if (proactiveRequestPending || followUpRequestPending || document.visibilityState === 'hidden' || currentDetailRoleId()) return;
        var now = Date.now();
        var lockAt = Number(safeGet(PROACTIVE_LOCK_KEY)) || 0;
        if (lockAt && now - lockAt >= 0 && now - lockAt < 20 * 60 * 1000) return;
        if (safeGet(PROACTIVE_LOCK_KEY)) safeSet(PROACTIVE_LOCK_KEY, '');
        if (!Object.keys(buildContactIndex()).some(function (id) {
            return safeGet('chat_proactive_contact_' + id) === 'true';
        })) return;

        var globalAttemptAt = Number(safeGet('chat_proactive_global_attempt_at')) || 0;
        if (globalAttemptAt && now - globalAttemptAt >= 0 &&
            now - globalAttemptAt < PROACTIVE_GLOBAL_COOLDOWN_MS) return;

        var ready = await ensureProactiveDependencies();
        if (!ready || !(await ensureScheduledSources()) || !global.ChatPresencePolicy ||
            typeof global.ChatPresencePolicy.evaluateProactiveContact !== 'function' ||
            typeof global.ChatPresencePolicy.buildProactiveContactPrompt !== 'function' ||
            !global.PhoneAPI || typeof global.PhoneAPI.completeJSON !== 'function') return;

        var currentLockAt = Number(safeGet(PROACTIVE_LOCK_KEY)) || 0;
        if (currentLockAt && Date.now() - currentLockAt >= 0 &&
            Date.now() - currentLockAt < 20 * 60 * 1000) return;
        var candidate = chooseProactiveCandidate(Date.now());
        if (!candidate) return;
        var config = global.PhoneStorage && global.PhoneStorage.getApiConfig
            ? global.PhoneStorage.getApiConfig() : {};
        if (!config || !String(config.apiKey || '').trim()) return;

        proactiveRequestPending = true;
        var requestAt = Date.now();
        safeSet(PROACTIVE_LOCK_KEY, String(requestAt));
        safeSet('chat_proactive_global_attempt_at', String(requestAt));
        safeSet('chat_proactive_last_attempt_' + candidate.contact.id, String(requestAt));

        try {
            var voiceProfile = null;
            try {
                var voiceKey = 'chat_voice_habits_v1_' +
                    encodeURIComponent(String(candidate.contact.id)) + '_direct';
                voiceProfile = safeJsonParse(safeGet(voiceKey));
            } catch (e) {}

            var currentTime = new Date();
            var localTime = currentTime.getFullYear() + '-' +
                String(currentTime.getMonth() + 1).padStart(2, '0') + '-' +
                String(currentTime.getDate()).padStart(2, '0') + ' ' +
                String(currentTime.getHours()).padStart(2, '0') + ':' +
                String(currentTime.getMinutes()).padStart(2, '0');

            var policy = scheduledPolicy();
            if (!policy.allowed) return;
            var scheduled = buildScheduledSource(
                candidate.contact.id, candidate.contact, candidate.history,
                candidate.latest.text, false, policy
            );
            if (!scheduled.ok) return;
            var system = scheduled.system + '\n\n' +
                global.ChatPresencePolicy.buildProactiveContactPrompt(
                    scheduled.role, scheduled.history,
                    { localTime: localTime, voiceProfile: voiceProfile }
                );
            var messages = [{ role: 'system', content: system }];
            messages.push.apply(messages, historyForProactivePrompt(scheduled.history));
            messages.push({
                role: 'user',
                content: '请判断现在是否真的有值得主动分享的一件事。若没有，请明确返回 send=false。只按系统要求输出 JSON。'
            });

            if (!scheduledAllowed(undefined,policy.stamp) || !proactiveRoleAllowed(candidate.contact.id)) return;
            var result = await global.PhoneAPI.completeJSON({
                messages: messages,
                usageContext:{feature:'notification',roleId:candidate.contact.id,conversationId:candidate.contact.id},
                temperature: 0.78,
                timeoutMs: 15000
            });
            if (!result || result.ok !== true || !result.data || result.data.send !== true) return;

            var content = cleanProactiveMessage(result.data.text);
            if (!scheduledAllowed(undefined,policy.stamp)) return;
            if (!content || !scheduledReplyMatchesIdentity(scheduled.role, content, false, candidate.latest.text) ||
                !proactiveRoleAllowed(candidate.contact.id)) return;
            if (document.visibilityState === 'hidden') return;

            // 只在同一会话独占锁内复核历史锚点与开关，绝不覆盖其他标签页刚写入的消息。
            var newMessage = {
                role: 'assistant',
                text: content,
                time: Date.now(),
                voiceMode: 'online',
                proactiveContact: true
            };
            var saved = await global.ChatHistoryAtomic.appendIf(candidate.contact.id, newMessage, function (latest) {
                if (!scheduledAllowed(undefined,policy.stamp)) return false;
                if (document.visibilityState === 'hidden' ||
                    !proactiveRoleAllowed(candidate.contact.id)) return false;
                var last = newestMeaningfulMessage(latest);
                return !!last && last.time === candidate.latest.time && last.text === candidate.latest.text;
            });
            if (!saved.ok) return;
            tick();
        } catch (error) {
            // 自动联系失败不打断当前页面；本次尝试已有冷却记录，避免重复消耗 API。
            try { console.warn('[ChatNotifier] proactive contact skipped:', error && error.message ? error.message : error); } catch (e) {}
        } finally {
            proactiveRequestPending = false;
            safeSet(PROACTIVE_LOCK_KEY, '');
        }
    }


    /* ---------- 独立追问调度：私聊与群聊分别保存状态 ---------- */
    var FOLLOW_UP_LOCK_KEY = 'chat_followup_request_lock';
    var followUpRequestPending = false;
    var followUpSchedulerStarted = false;

    function followUpStateKey(scope, id) {
        return 'chat_followup_state_' + scope + '_' + String(id);
    }
    function readFollowUpState(scope, id) {
        var value = safeJsonParse(safeGet(followUpStateKey(scope, id)));
        return value && typeof value === 'object' ? value : {
            followUpCount: 0,
            ignoredCount: 0,
            userReceptivityScore: 0.7,
            dueAt: 0,
            anchorMessageAt: 0,
            lastFollowUpAt: 0,
            lastFollowUpTopic: '',
            cooldownUntil: 0,
            pausedByUser: false
        };
    }
    function saveFollowUpState(scope, id, state) {
        safeSet(followUpStateKey(scope, id), state);
    }
    function followUpMessages(history) {
        return (Array.isArray(history) ? history : []).filter(function (item) {
            if (!item || item.silent || item.isError || item.hiddenInV21 === true || item.inviteId || item.role === 'system_error') return false;
            if (item.type === 'group_private' || item.type === 'group_game_private' ||
                item.visibility === 'private' || item.visibility === 'role_only') return false;
            if (item.role !== 'user' && item.role !== 'sent' && item.role !== 'assistant' && item.role !== 'received') return false;
            if (!(Number(item.time || item.timestamp) > 0)) return false;
            var isUserMessage = item.role === 'user' || item.role === 'sent';
            var text = String(item.text || item.content || '').trim();
            // Any real user reply, including a one-character reply or an attachment,
            // cancels the pending chain. Internal silent turns remain excluded above.
            if (isUserMessage) return text.length >= 1 || !!item.type || !!item.image || !!item.voice;
            if (item.type && item.type !== 'text') return false;
            if (item.mode === 'date' || item.mode === 'narration' || item.mode === 'offline' ||
                item.voiceMode === 'date' || item.voiceMode === 'narration' || item.voiceMode === 'offline') return false;
            return text.length >= 2;
        });
    }
    function followUpHistoryContext(history, isGroup) {
        return followUpMessages(history).slice(-8).map(function (item) {
            var role = item.role === 'user' || item.role === 'sent' ? '用户' :
                (isGroup && item.name ? String(item.name).slice(0, 24) : '角色');
            var text = String(visibleRawText(item, item.text || item.content || ''))
                .replace(/<(think|reasoning|analysis)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ')
                .replace(/<narratage\b[^>]*>[\s\S]*?(?:<\/narratage\s*>|$)/gi, ' ')
                .replace(/\[(?:记住|心声|红包|转账|图片|亲属卡|亲密付|发起语音通话|群关系互动|群关系变化|群动作|群投票|群接龙|群私聊)[^\]]*\]/g, ' ')
                .replace(/\s+/g, ' ').trim();
            if (!text && item.type) text = item.type === 'image' ? '[图片]' : item.type === 'audio' ? '[语音]' : '[附件]';
            text = text.slice(0, 360);
            return role + '：' + text;
        }).join('\n');
    }
    function followUpRoleForGroup(group, lastAssistant) {
        var memberId = String(lastAssistant && lastAssistant.memberId || '');
        if (!memberId || !group || !Array.isArray(group.members)) return null;
        var member = group.members.find(function (item) { return item && String(item.id) === memberId; });
        if (!member || member.isUser === true || member.type === 'user') return null;
        var muted = typeof member.muted === 'boolean' ? member.muted :
            typeof member.isMuted === 'boolean' ? member.isMuted : !!(member.meta && member.meta.muted === true);
        if (muted && (!(Number(member.mutedUntil)>0) || Number(member.mutedUntil)>Date.now())) return null;
        var characters = readCharacters();
        var character = characters.find(function (item) { return item && String(item.id) === memberId; });
        return {
            id: memberId,
            name: member.groupName || member.nickname || member.name || (character && character.name) || lastAssistant.name || '群成员',
            persona: character && (character.persona || character.prompt || character.description) || '',
            relationship: '群友'
        };
    }
    function getFollowUpCandidate(scope, contact, history, now) {
        var messages = followUpMessages(history);
        if (messages.length < 2) return null;
        var last = messages[messages.length - 1];
        var lastUser = null;
        var lastAssistant = null;
        for (var i = messages.length - 1; i >= 0; i--) {
            if (!lastUser && (messages[i].role === 'user' || messages[i].role === 'sent')) lastUser = messages[i];
            if (!lastAssistant && (messages[i].role === 'assistant' || messages[i].role === 'received')) lastAssistant = messages[i];
            if (lastUser && lastAssistant) break;
        }
        if (!lastUser || !lastAssistant) return null;
        var state = readFollowUpState(scope, contact.id);
        var policy = global.ChatFollowUpPolicy;
        var userTime = Number(lastUser.time || lastUser.timestamp) || 0;
        var assistantTime = Number(lastAssistant.time || lastAssistant.timestamp) || 0;

        if (userTime > Number(state.lastUserMessageAt || 0)) {
            var isReplyToPendingChain = !!state.anchorMessageAt && userTime > Number(state.anchorMessageAt);
            var intent = policy.applyUserIntent(state, lastUser.text || lastUser.content, now);
            if (intent.intent === 'normal' && isReplyToPendingChain) policy.noteUserReply(state);
            state.lastUserMessageAt = userTime;
            saveFollowUpState(scope, contact.id, state);
        }
        if (last.role !== 'assistant' && last.role !== 'received') {
            state.dueAt = 0;
            saveFollowUpState(scope, contact.id, state);
            return null;
        }
        if (userTime > assistantTime) return null;
        // Do not resurrect a stale conversation when the app or feature was off for days.
        if (now - assistantTime > 12 * 60 * 60 * 1000) {
            state.dueAt = 0;
            state.lastObservedAssistantAt = assistantTime;
            saveFollowUpState(scope, contact.id, state);
            return null;
        }
        if (!state.anchorMessageAt || assistantTime > Number(state.lastObservedAssistantAt || 0)) {
            var isFollowUpMessage = lastAssistant.proactiveFollowUp === true;
            var messageRound = Math.max(0, Number(lastAssistant.followUpRound) || 0);
            if (!isFollowUpMessage) {
                var newChain = assistantTime !== Number(state.anchorMessageAt);
                if (newChain) {
                    state.anchorMessageAt = assistantTime;
                    state.followUpCount = 0;
                    state.topicKey = policy.normalizeTopic(lastUser.text || lastAssistant.text || '');
                    var sameTopic = state.lastFollowUpTopic && state.lastFollowUpTopic === state.topicKey &&
                        now - Number(state.lastFollowUpAt || 0) < 12 * 60 * 60 * 1000;
                    if (sameTopic) {
                        state.dueAt = 0;
                        state.lastObservedAssistantAt = assistantTime;
                        saveFollowUpState(scope, contact.id, state);
                        return null;
                    }
                    var firstDelay = policy.calculateDelay(1, contact.relationship || 'friend', Math.random(), state.userReceptivityScore);
                    state.dueAt = assistantTime + firstDelay * 60 * 1000;
                    state.nextRound = 1;
                }
            } else if (messageRound > 0) {
                state.followUpCount = messageRound;
                state.lastObservedAssistantAt = assistantTime;
                if (messageRound >= 3) {
                    state.cooldownUntil = now + 24 * 60 * 60 * 1000;
                    state.dueAt = 0;
                    state.ignoredCount = 0;
                } else {
                    var nextRound = messageRound + 1;
                    state.nextRound = nextRound;
                    state.dueAt = assistantTime + policy.calculateDelay(nextRound, contact.relationship || 'friend', Math.random(), state.userReceptivityScore) * 60 * 1000;
                }
            }
            state.lastObservedAssistantAt = assistantTime;
            saveFollowUpState(scope, contact.id, state);
        }
        var blocked = policy.shouldBlock(state, now);
        if (blocked.blocked) {
            state.dueAt = 0;
            saveFollowUpState(scope, contact.id, state);
            return null;
        }
        if (!state.dueAt || Number(state.dueAt) > now) return null;
        if (now - assistantTime < 15 * 60 * 1000) return null;
        if (policy.isQuietTime(now)) {
            state.dueAt = policy.nextAllowedTime(now);
            saveFollowUpState(scope, contact.id, state);
            return null;
        }
        return {
            scope: scope,
            contact: contact,
            history: history,
            state: state,
            lastAssistantAt: assistantTime,
            lastUserAt: userTime,
            round: Math.max(1, Math.min(3, Number(state.nextRound) || 1)),
            topic: state.topicKey || policy.normalizeTopic(lastUser.text || ''),
            lastAssistant: lastAssistant,
            lastUser: lastUser
        };
    }
    function followUpRoleEnabled(scope, id) {
        if (isR21Detail()) {
            var runtime=global.MaoV21Chat, active=runtime&&runtime.current&&runtime.current();
            if (!active || String(active.id)!==String(id) || (active.type==='group')!==(scope==='group')) return false;
            if (runtime.isBusy && runtime.isBusy(id)) return false;
            if (scope==='private' && runtime.chatSettings && runtime.chatSettings(id).blocked===true) return false;
        }
        if (getBlockedIds().indexOf(String(id))!==-1) return false;
        if(scope==='private') {
            var role=readCharacters().find(function(v){return v&&String(v.id)===String(id);});
            var canonical=safeJsonParse(safeGet('v21_chat_settings_'+id));
            return !!role && !(canonical && (canonical.replyTiming==='手动续写' || /^累计 [2-5] 条$/.test(canonical.replyTiming))) && !(canonical&&canonical.blocked===true) &&
                (canonical && typeof canonical.followUp==='boolean' ? canonical.followUp : safeGet('chat_followup_enabled_'+id)==='true');
        }
        var group=readGroups().find(function(v){return v&&String(v.id)===String(id);});
        return !!(group&&group.settings&&group.settings.followUpEnabled===true&&group.settings.chatMode!=='offline' &&
            group.userMembership!=='left' && group.userMembership!=='removed');
    }
    function followUpContactList() {
        var contacts = buildContactIndex();
        var result = [];
        Object.keys(contacts).forEach(function (id) {
            var contact = contacts[id];
            if (!contact || !followUpRoleEnabled(contact.isGroup?'group':'private',id)) return;
            if (contact.isGroup) {
                var group = readGroups().find(function (item) { return item && String(item.id) === String(id); });
                if (!group || !group.settings || group.settings.followUpEnabled !== true || group.settings.chatMode === 'offline') return;
                contact.group = group;
                contact.relationship = 'friend';
                result.push({ scope: 'group', contact: contact });
            } else {
                result.push({ scope: 'private', contact: contact });
            }
        });
        return result;
    }
    async function runFollowUpCandidate(candidate) {
        var scope = candidate.scope;
        var contact = candidate.contact;
        var role = scope === 'group' ? followUpRoleForGroup(contact.group, candidate.lastAssistant) : {
            id: contact.id, name: contact.name, persona: contact.persona || '', relationship: contact.relationship || '朋友'
        };
        if (!role || !followUpRoleEnabled(scope,contact.id)) {
            var missingRoleState = readFollowUpState(scope, contact.id);
            missingRoleState.dueAt = 0;
            saveFollowUpState(scope, contact.id, missingRoleState);
            return;
        }
        var config = global.PhoneStorage && global.PhoneStorage.getApiConfig ? global.PhoneStorage.getApiConfig() : {};
        if (!config || !String(config.apiKey || '').trim()) {
            var noKeyState = readFollowUpState(scope, contact.id);
            noKeyState.dueAt = Date.now() + 30 * 60 * 1000;
            saveFollowUpState(scope, contact.id, noKeyState);
            return;
        }
        var latestText = candidate.lastUser && String(candidate.lastUser.text || candidate.lastUser.content || '') || '';
        var policy = scheduledPolicy();
        if (!policy.allowed) return;
        var scheduled = buildScheduledSource(
            role.id, scope === 'group' ? contact.group : contact, candidate.history,
            latestText, scope === 'group', policy
        );
        if (!scheduled.ok) return;
        var prompt = scheduled.system + '\n\n' + global.ChatFollowUpPolicy.buildPrompt({
            name: scheduled.role.name,
            persona: scheduled.source.persona,
            relationship: role.relationship,
            round: candidate.round,
            context: followUpHistoryContext(scheduled.history, scope === 'group')
        });
        var messages = [{ role: 'system', content: prompt }];
        messages.push({
            role: 'user',
            content: '请根据上面的对话生成这一次追问。不要解释，只返回 JSON。'
        });
        if (!scheduledAllowed(undefined,policy.stamp) || !followUpRoleEnabled(scope,contact.id)) return;
        var result = await global.PhoneAPI.completeJSON({
            messages: messages,
            usageContext:{feature:'notification',roleId:role.id,conversationId:contact.id},
            temperature: 0.72,
            timeoutMs: 15000
        });
        if (!scheduledAllowed(undefined,policy.stamp)) return;
        if (!result || result.ok !== true || !result.data) {
            var retryState = readFollowUpState(scope, contact.id);
            retryState.dueAt = Date.now() + 30 * 60 * 1000;
            saveFollowUpState(scope, contact.id, retryState);
            return;
        }
        if (result.data.send !== true) {
            var skipped = readFollowUpState(scope, contact.id);
            skipped.dueAt = 0;
            saveFollowUpState(scope, contact.id, skipped);
            return;
        }
        var content = String(result.data.text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        if (content.length < 2 || Array.from(content).length > 20 || /\[[^\]]{1,100}\]/.test(content) || /https?:\/\//i.test(content) ||
            !scheduledReplyMatchesIdentity(scheduled.role, content, scope === 'group', latestText)) {
            var invalidState = readFollowUpState(scope, contact.id);
            invalidState.dueAt = 0;
            saveFollowUpState(scope, contact.id, invalidState);
            return;
        }

        if (!scheduledAllowed(undefined,policy.stamp) || !followUpRoleEnabled(scope,contact.id)) return;
        if (scope === 'group') {
            var currentGroup = readGroups().find(function (item) { return item && String(item.id) === String(contact.id); });
            if (!followUpRoleForGroup(currentGroup,candidate.lastAssistant)) return;
        }
        var now = Date.now();
        var newMessage = {
            role: 'assistant',
            mid: global.crypto&&typeof global.crypto.randomUUID==='function'?'followup_'+global.crypto.randomUUID():'followup_'+String(contact.id)+'_'+now+'_'+candidate.round,
            type: 'text',
            text: content,
            time: now,
            voiceMode: 'online',
            name: scope === 'group' ? role.name : undefined,
            memberId: scope === 'group' ? role.id : undefined,
            proactiveFollowUp: true,
            followUpRound: candidate.round,
            followUpTopic: candidate.topic
        };
        var saved = await global.ChatHistoryAtomic.appendIf(contact.id, newMessage, function (freshHistory) {
            if (!scheduledAllowed(undefined,policy.stamp)) return false;
            if (global.document.visibilityState === 'hidden') return false;
            if (!followUpRoleEnabled(scope,contact.id)) return false;
            if (scope === 'group') {
                var group = readGroups().find(function (item) { return item && String(item.id) === String(contact.id); });
                if (!followUpRoleForGroup(group,candidate.lastAssistant)) return false;
            }
            var messages = followUpMessages(freshHistory);
            var last = messages[messages.length - 1];
            // Rounds 2/3 use the previous follow-up as their real anchor. Match
            // that exact round and content rather than rejecting every follow-up.
            if (!last || Number(last.time || last.timestamp) !== candidate.lastAssistantAt ||
                (last.proactiveFollowUp===true)!==(candidate.lastAssistant.proactiveFollowUp===true) ||
                (Number(last.followUpRound)||0)!==(Number(candidate.lastAssistant.followUpRound)||0) ||
                String(last.mid||'')!==String(candidate.lastAssistant.mid||'') ||
                String(last.text||last.content||'')!==String(candidate.lastAssistant.text||candidate.lastAssistant.content||'')) return false;
            var user = null;
            for (var i = messages.length - 1; i >= 0; i--) {
                if (messages[i].role === 'user' || messages[i].role === 'sent') { user = messages[i]; break; }
            }
            return !!user && Number(user.time || user.timestamp) === candidate.lastUserAt;
        });
        if (!saved.ok) return;
        try {
            if (typeof global.CustomEvent === 'function') {
                global.dispatchEvent(new global.CustomEvent('maomao:followup-message', {
                    detail: { contactId: String(contact.id), message: newMessage, scope: scope }
                }));
            }
        } catch (eventError) {}
        var state = readFollowUpState(scope, contact.id);
        global.ChatFollowUpPolicy.noteFollowUpSent(state, candidate.round, now, candidate.topic);
        state.lastObservedAssistantAt = candidate.lastAssistantAt;
        state.anchorMessageAt = candidate.state.anchorMessageAt;
        state.nextRound = candidate.round >= 3 ? 0 : candidate.round + 1;
        state.dueAt = 0;
        if (candidate.round >= 3) {
            state.cooldownUntil = now + 24 * 60 * 60 * 1000;
            state.ignoredCount = 0;
        }
        saveFollowUpState(scope, contact.id, state);
        tick();
    }
    async function checkFollowUpTasks() {
        if (!automaticStorageReady() || !scheduledAllowed() || followUpRequestPending || proactiveRequestPending ||
            document.visibilityState==='hidden') return;
        // Same-account Web Lock covers dependency loads and model request, not
        // merely the later history write. Old storage lock remains crash guard.
        var scope=global.__MAO_ACCOUNT_SCOPE__;
        var account=scope&&typeof scope.accountId==='string'?scope.accountId:'legacy';
        try { await global.navigator.locks.request('mao-followup-scheduler:'+account,{ifAvailable:true},async function(lock){
            if(lock && automaticStorageReady() && scheduledAllowed()) await checkFollowUpTasksLocked();
        }); } catch (_) { /* no request without a lock */ }
    }
    async function checkFollowUpTasksLocked() {
        if (followUpRequestPending || proactiveRequestPending || document.visibilityState === 'hidden') return;
        var now = Date.now();
        var lockAt = Number(safeGet(FOLLOW_UP_LOCK_KEY)) || 0;
        if (lockAt && now - lockAt >= 0 && now - lockAt < 2 * 60 * 1000) return;
        var enabled = followUpContactList();
        if (!enabled.length) return;
        var ready = await ensureFollowUpDependencies();
        if (!ready || !(await ensureScheduledSources()) || !global.ChatFollowUpPolicy || !global.PhoneAPI ||
            typeof global.PhoneAPI.completeJSON !== 'function') return;
        if (document.visibilityState === 'hidden' || !automaticStorageReady() || !scheduledAllowed()) return;
        var candidates = [];
        enabled.forEach(function (entry) {
            if (!followUpRoleEnabled(entry.scope,entry.contact.id)) return;
            var history = readAutomaticHistory(entry.contact.id);
            if (!history) return;
            var candidate = getFollowUpCandidate(entry.scope, entry.contact, history, Date.now());
            if (candidate) candidates.push(candidate);
        });
        if (!candidates.length) return;
        candidates.sort(function (a, b) { return Number(a.state.dueAt) - Number(b.state.dueAt); });
        var candidate = candidates[0];
        followUpRequestPending = true;
        safeSet(FOLLOW_UP_LOCK_KEY, String(Date.now()));
        try {
            await runFollowUpCandidate(candidate);
        } catch (error) {
            try {
                var retryState = readFollowUpState(candidate.scope, candidate.contact.id);
                retryState.dueAt = Date.now() + 30 * 60 * 1000;
                saveFollowUpState(candidate.scope, candidate.contact.id, retryState);
            } catch (stateError) {}
            try { console.warn('[ChatNotifier] follow-up skipped:', error && error.message ? error.message : error); } catch (e) {}
        } finally {
            followUpRequestPending = false;
            safeSet(FOLLOW_UP_LOCK_KEY, '');
        }
    }

    function startFollowUpScheduler() {
        if (followUpSchedulerStarted) return;
        followUpSchedulerStarted = true;
        checkFollowUpTasks();
        setInterval(checkFollowUpTasks, PROACTIVE_CHECK_MS);
        global.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'visible') checkFollowUpTasks();
        });
        if(isR21Detail()){
            global.addEventListener('mao:conversation-open',checkFollowUpTasks);
            global.addEventListener('mao:chat-setting-change',function(event){
                var d=event&&event.detail;
                if(d&&(d.key==='followUp'||d.key==='followUpEnabled')&&d.value===true)checkFollowUpTasks();
            });
        }
    }

    function startProactiveScheduler() {
        if (proactiveSchedulerStarted) return;
        proactiveSchedulerStarted = true;
        checkProactiveContacts();
        setInterval(checkProactiveContacts, PROACTIVE_CHECK_MS);
        startFollowUpScheduler();
        global.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'visible') checkProactiveContacts();
        });
        global.addEventListener('storage', function (event) {
            if (event && event.key && event.key.indexOf('chat_proactive_contact_') === 0 &&
                event.newValue === 'true') checkProactiveContacts();
        });
    }

    // Worker releases may attach both existing account storage adapters.
    // Decode only the current validated account namespace, never another
    // namespace or a value carried by the event itself.
    function scopedNotifierNativeKey(raw) {
        if (typeof raw !== 'string') return '';
        var scope = global.__MAO_ACCOUNT_SCOPE__;
        if (scope && scope.ready !== true) return '';
        var namespace = '__mao_account_v1__';
        if (scope && scope.role === 'user') {
            var prefix = namespace + encodeURIComponent(scope.accountId) + '__';
            if (raw.indexOf(prefix) !== 0) return '';
            while (raw.indexOf(prefix) === 0) raw = raw.slice(prefix.length);
        }
        return raw.indexOf(namespace) === 0 ? '' : raw;
    }

    var notifierTickQueued = false, pendingFullUnread = false, pendingUnreadKeys = new Set();
    function queueNotifierTick(keys) {
        if (!supportsUnreadEvents()) { tick(); return; }
        if (!Array.isArray(keys)) pendingFullUnread = true;
        else keys.forEach(function (key) { pendingUnreadKeys.add(key); });
        if (notifierTickQueued) return;
        notifierTickQueued = true;
        Promise.resolve().then(function () {
            notifierTickQueued = false;
            var dirty = pendingFullUnread ? undefined : Array.from(pendingUnreadKeys);
            pendingFullUnread = false; pendingUnreadKeys.clear();
            var scope = global.__MAO_ACCOUNT_SCOPE__;
            if (!scope || scope.ready === true) tick(dirty);
            else { clearUnreadCache(); refreshBadge(0); dismissPopup(); }
        });
    }

    function isUnreadDirtyKey(key) {
        return /^(?:chat_history_|chat_lastread_|chat_mute_)/.test(key) ||
            key === 'ai_custom_characters' || key === 'phone_groups';
    }

    var bootTs = Date.now();

    /* ---------- 启动 ---------- */
    ChatNotifier.proactiveGlobalEnabled = proactiveGlobalEnabled;
    ChatNotifier.scheduledPolicy = scheduledPolicy;
    var unreadPollingStarted = false;
    ChatNotifier.start = function () {
        // 聊天详情页不轮询未读角标/主动联系，但仍运行追问调度，
        // 新追问通过自定义事件回到当前聊天界面。
        if (currentDetailRoleId()) {
            startFollowUpScheduler();
            return;
        }
        if (unreadPollingStarted) return;
        unreadPollingStarted = true;
        tick();
        // A switched or parked page should not retain any cached old-account previews.
        global.addEventListener('pagehide', function () {
            notifierParked = supportsUnreadEvents(); clearUnreadCache();
            pendingFullUnread = false; pendingUnreadKeys.clear();
        });
        // Authenticated Worker pages cover every logical localStorage
        // write and receive same-account native cross-tab changes. Older
        // unscoped/standalone pages keep the compatibility fallback.
        if (!supportsUnreadEvents()) setInterval(tick, POLL_MS);
        global.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'visible') queueNotifierTick();
        });
        global.addEventListener('pageshow', function (event) {
            if (event.persisted) {
                notifierParked = false;
                if (document.visibilityState === 'visible') queueNotifierTick();
            }
        });
        global.addEventListener('focus', function () { if (document.visibilityState === 'visible') queueNotifierTick(); });
        global.addEventListener('online', function () { if (document.visibilityState === 'visible') queueNotifierTick(); });
        startProactiveScheduler();
        // 其它标签页/localStorage 变化时立刻响应
        global.addEventListener('storage', function (e) {
            var key = scopedNotifierNativeKey(e && e.key);
            if (key && isUnreadDirtyKey(key)) queueNotifierTick([key]);
            // Keep previous business eligibility exactly as it was. Only the
            // unread presentation recognizes the account-scoped event keys.
            if (e && e.key && (e.key.indexOf('chat_history_') === 0 ||
                e.key.indexOf('chat_followup_enabled_') === 0 || e.key === 'phone_groups')) checkFollowUpTasks();
        });
        global.addEventListener('mao:local-notifier-dirty', function (event) {
            var scope = global.__MAO_ACCOUNT_SCOPE__, detail = event && event.detail;
            if (!scope || scope.ready !== true || !detail || scope.accountId !== detail.accountId ||
                !Array.isArray(detail.keys)) return;
            // This signal only refreshes presentation. Do not add any model
            // request or new proactive-contact trigger for same-document writes.
            var keys = detail.keys.filter(function (key) {
                return typeof key === 'string' && isUnreadDirtyKey(key);
            });
            if (keys.length) queueNotifierTick(keys);
        });
    };

    global.ChatNotifier = ChatNotifier;

    // nav.js 动态注入与 chat-detail 直接引入时均启动；详情页只运行追问调度。
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', ChatNotifier.start);
    } else {
        ChatNotifier.start();
    }
})(window);
