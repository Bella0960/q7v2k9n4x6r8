/* 语音 / 视频通话 —— 交互逻辑移植自用户签收原稿 V19-R21(2).html
 * 原稿函数：startCall(type) / endCall() / callSend(e) / 输入框 focus→.typing
 * 保留的业务接线（不改视觉）：角色昵称头像读取、接通计时、取消/挂断、通话记录写入、返回原聊天。
 * 不伪造 AI 回复、不伪装真实音视频连接：本机没有实时通话通道时只记录用户发出的文字。
 */
(function () {
  'use strict';
  var params = new URLSearchParams(location.search);
  var screen = document.getElementById('callScreen');
  var isVideo = !!(screen && screen.classList.contains('video'));
  var type = isVideo ? 'video' : 'voice';
  var roleId = String(params.get('id') || '').trim();
  var paramName = String(params.get('name') || '').trim();
  var incomingFirst = params.get('mode') === 'incoming' || params.get('incoming') === '1';
  var $ = function (s) { return document.querySelector(s); };

  function readJSON(key, fallback) {
    try { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (_) { return fallback; }
  }
  function role() {
    var list = [];
    try { if (window.PhoneStorage && window.PhoneStorage.getCharacters) list = window.PhoneStorage.getCharacters(); } catch (_) {}
    if (!Array.isArray(list)) list = readJSON('ai_custom_characters', []);
    for (var i = 0; i < list.length; i += 1) {
      if (String(list[i] && list[i].id) === roleId) return list[i];
    }
    return null;
  }
  function safeAvatar(v) {
    var src = String(v || '').trim();
    if (!src) return '';
    if (/\/assets\/avatar-(?:bunny|cat|cat-dark)\.svg/i.test(src)) return '';
    try { if (window.PhoneStorage && PhoneStorage.isRetiredBuiltinAvatar && PhoneStorage.isRetiredBuiltinAvatar(src)) return ''; } catch (_) {}
    return /^(data:image\/|https?:\/\/|blob:|\/|\.\.?\/)/i.test(src) ? src : '';
  }
  function myAvatar() {
    try {
      var me = window.PhoneStorage && PhoneStorage.getMyProfile ? PhoneStorage.getMyProfile() : null;
      return safeAvatar(me && (me.avatar || me.avatarUrl || me.portrait));
    } catch (_) { return ''; }
  }
  function formatTime(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
  }
  function bg(url) {
    return url ? 'url("' + url.replace(/"/g, '\\"') + '")' : '';
  }

  var r = role() || {};
  var name = paramName || String(r.name || r.nickname || r.title || '未命名角色');
  var avatar = safeAvatar(r.avatar || r.avatarUrl || r.portrait || params.get('avatar') || '');

  var state = 'CALLING';           // CALLING → ONGOING → ENDED
  var startedAt = 0;
  var connectedAt = 0;
  var ended = false;
  var moveTimer = 0;
  var tickTimer = 0;
  var connectTimer = 0;

  /* ---------- 跨页面最小化会话（原稿 [ MIN ] / [ RESUME ] / [ END ]） ----------
   * 退出全屏通话界面 ≠ 挂断：会话快照存 localStorage，返回聊天/桌面后计时按
   * startedAt 时间戳连续；RESUME 回到通话页恢复，HANG UP / END 才写记录并清理。 */
  var SESSION_KEY = 'mao_call_session';
  var hangupRequested = params.get('hangup') === '1';
  var savedSession = null;
  try { savedSession = readJSON(SESSION_KEY, null); } catch (_) { savedSession = null; }
  var restored = !!(savedSession && savedSession.roleId === roleId && savedSession.type === type);

  function saveSession(messages) {
    var snapshot = {
      roleId: roleId, name: name, type: type,
      startedAt: startedAt, connectedAt: connectedAt, state: state,
      messages: messages || [], savedAt: Date.now(), version: 1
    };
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(snapshot)); } catch (_) {}
  }
  function clearSession() {
    try { localStorage.removeItem(SESSION_KEY); } catch (_) {}
  }
  function snapshotMessages() {
    var host = $('#callMsgs');
    if (!host) return [];
    return Array.prototype.slice.call(host.querySelectorAll('p')).map(function (p) {
      return { from: p.classList.contains('me') ? 'me' : 'them', text: p.textContent || '' };
    });
  }
  function restoreMessages(messages) {
    var host = $('#callMsgs');
    if (!host || !Array.isArray(messages)) return;
    host.innerHTML = '';
    messages.forEach(function (m) {
      if (!m || !m.text) return;
      var p = document.createElement('p');
      p.className = m.from === 'me' ? 'me' : 'them';
      p.textContent = m.text;
      host.appendChild(p);
    });
  }

  /* ---------- 原稿视觉：把角色头像写进 --aki，自己写进 --una ---------- */
  function renderProfile() {
    var root = $('#callRoot');
    if (root) {
      root.style.setProperty('--aki', avatar ? bg(avatar) : 'none');
      root.style.setProperty('--una', myAvatar() ? bg(myAvatar()) : 'none');
    }
    var nm = $('#callTitle'); if (nm) nm.textContent = name;
    var inm = $('#incomingName'); if (inm) inm.textContent = name;
  }

  function renderStatus() {
    var s = $('#callStatus');
    if (s) s.textContent = state === 'CALLING' ? 'CALLING' : (state === 'ONGOING' ? 'ONGOING' : 'ENDED');
  }

  function tick() {
    var t = $('#timer');
    if (!t) return;
    var base = startedAt || Date.now();
    t.textContent = formatTime((Date.now() - base) / 1000);
  }

  /* ---------- 原稿 startCall(type) ---------- */
  function startCall() {
    if (ended || state === 'ONGOING') return;
    // 新通话与旧快照角色/类型不一致时，先清掉过期会话，避免跨角色串状态。
    if (savedSession && !(savedSession.roleId === roleId && savedSession.type === type)) clearSession();
    startedAt = startedAt || Date.now();
    state = 'CALLING';
    // 原稿：新通话先复位头像，再在 1.5s 后加上 .moved 执行缩小位移动效。
    var avatarReset = $('#callAvatar'); if (avatarReset) avatarReset.classList.remove('moved');
    renderStatus();
    var input = $('#callInput'); if (input) input.value = '';
    var timerEl = $('#timer'); if (timerEl) timerEl.textContent = '00:00';
    clearInterval(tickTimer); tickLoop();
    clearTimeout(connectTimer);
    // 本机没有实时通话通道：按原稿节奏 2.8s 进入通话中状态（只是状态机，不声称已建立音视频连接）
    connectTimer = setTimeout(connect, 2800);
    var voice = !isVideo;
    if (voice) {
      moveTimer = setTimeout(function () {
        var av = $('#callAvatar'); if (av) av.classList.add('moved');
      }, 1500);
    }
  }
  function tickLoop() {
    tick();
    tickTimer = setInterval(tick, 1000);
  }
  function connect() {
    if (ended) return;
    state = 'ONGOING';
    connectedAt = connectedAt || Date.now();
    renderStatus();
  }

  /* ---------- 原稿 endCall()：挂断才结束会话、写记录、清理状态 ---------- */
  function endCall(byUser) {
    if (ended) return;
    ended = true;
    clearSession();
    clearTimeout(connectTimer); clearTimeout(moveTimer); clearInterval(tickTimer);
    var wasConnected = state === 'ONGOING' && connectedAt > 0;
    var duration = wasConnected ? Math.max(0, Math.floor((Date.now() - connectedAt) / 1000)) : 0;
    state = 'ENDED';
    renderStatus();
    var label = wasConnected ? '通话时长 ' + formatTime(duration) : '已取消';
    var record = { type: type, connected: wasConnected, duration: duration, text: label, endedAt: Date.now() };
    appendCallRecord(record).then(function () {
      var query = new URLSearchParams({ chat: roleId, name: name, type: 'role' });
      location.replace('../v21/r21.html?' + query.toString() + '&callReturn=1');
    });
  }

  function appendCallRecord(record) {
    var message = {
      mid: 'mid_call_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
      role: 'user', from: 'me', type: 'call', time: Date.now(), call: record
    };
    function fallback() {
      try {
        var list = readJSON('chat_history_' + roleId, []);
        if (!Array.isArray(list)) list = [];
        list.push(message);
        localStorage.setItem('chat_history_' + roleId, JSON.stringify(list));
        return true;
      } catch (_) { return false; }
    }
    if (window.ChatHistoryAtomic && typeof window.ChatHistoryAtomic.appendManyIf === 'function') {
      return window.ChatHistoryAtomic.appendManyIf(roleId, [message], null, []).then(function (result) {
        return result && result.ok ? true : fallback();
      }).catch(fallback);
    }
    return Promise.resolve(fallback());
  }

  /* ---------- 原稿 [ MIN ]：退出全屏通话界面，会话保留 ----------
   * 不停止计时、不写挂断记录、不清理会话；只把快照存下并返回聊天详情页，
   * 由共享的最小化通话条提供 [ RESUME ] / [ END ] 入口。 */
  function minimizeCall() {
    if (ended || state === 'ENDED') return;
    var input = $('#callInput'); if (input) input.blur();
    saveSession(snapshotMessages());
    var query = new URLSearchParams({ chat: roleId, name: name, type: 'role', minCall: '1' });
    location.href = '../v21/r21.html?' + query.toString();
  }
  window.__MAO_MINIMIZE_CALL__ = minimizeCall;

  /* ---------- 原稿 callSend(e)：只本地追加、滚动到底，不伪造对方回复 ---------- */
  window.callSend = function (event) {
    if (event && event.preventDefault) event.preventDefault();
    var input = $('#callInput');
    var value = input ? input.value.trim() : '';
    if (!value) return;
    if (state === 'ENDED') return;
    var host = $('#callMsgs');
    if (host) {
      var p = document.createElement('p');
      p.className = 'me';
      p.textContent = value;
      host.appendChild(p);
      host.scrollTop = host.scrollHeight;
    }
    if (input) input.value = '';
  };

  /* ---------- 原稿：输入框 focus 给 #callScreen 加 .typing ---------- */
  function bindTyping() {
    var input = $('#callInput');
    if (!input || !screen) return;
    input.addEventListener('focus', function () { screen.classList.add('typing'); });
    input.addEventListener('blur', function () { screen.classList.remove('typing'); });
  }

  /* ---------- [真机适配] 键盘弹起：只在布局视口不跟着缩的内核上整体上移 ---------- */
  function syncKeyboard() {
    var vv = window.visualViewport;
    if (!vv || !screen) return;
    var layoutH = document.documentElement.clientHeight || window.innerHeight || 0;
    var gap = Math.max(0, layoutH - vv.height);
    var stickLayout = gap - vv.offsetTop > 80;
    var lift = Math.round(Math.max(0, gap - vv.offsetTop));
    document.documentElement.style.setProperty('--mao-kb', (stickLayout ? lift : 0) + 'px');
    screen.classList.toggle('kb-up', stickLayout && lift > 40);
  }
  function bindKeyboard() {
    var vv = window.visualViewport;
    if (!vv) return;
    vv.addEventListener('resize', syncKeyboard);
    vv.addEventListener('scroll', syncKeyboard);
    var input = $('#callInput');
    if (input) {
      input.addEventListener('focus', function () { setTimeout(syncKeyboard, 60); });
      input.addEventListener('blur', function () { setTimeout(syncKeyboard, 60); });
    }
    syncKeyboard();
  }

  /* ---------- 来电页（原稿 #incoming） ---------- */
  function bindIncoming() {
    var box = $('#incoming');
    if (!box) return;
    var decline = $('#incomingDecline');
    var accept = $('#incomingAccept');
    if (decline) decline.addEventListener('click', function () {
      box.classList.remove('active');
      // 拒接 = 未接通取消，写一条取消记录后返回聊天
      state = 'CALLING'; ended = false;
      var t = setTimeout(function () { endCall(true); }, 120);
      if (t) {}
    });
    if (accept) accept.addEventListener('click', function () {
      box.classList.remove('active');
      startCall();
      // 原稿的来电接听即通话中：直接进入 ONGOING 计时
      clearTimeout(connectTimer);
      connect();
    });
  }

  window.__MAO_CALL_STATE__ = function () {
    return { type: type, roleId: roleId, name: name, state: state, connectedAt: connectedAt, ended: ended, restored: restored };
  };

  function restoreSession() {
    if (!restored) return;
    startedAt = savedSession.startedAt || Date.now();
    connectedAt = savedSession.connectedAt || 0;
    state = savedSession.state === 'ONGOING' ? 'ONGOING' : 'CALLING';
    restoreMessages(savedSession.messages);
    renderStatus();
    clearInterval(tickTimer); tickLoop();
    if (state === 'ONGOING') {
      clearTimeout(connectTimer);
      // RESUME 恢复已接通的语音通话：头像必须保持在左上角小尺寸状态，
      // 不能因为页面重新加载又回到页面中央（新建通话才重新执行初始位移动效）。
      if (!isVideo) {
        var restoredAvatar = $('#callAvatar');
        if (restoredAvatar) restoredAvatar.classList.add('moved');
      }
    } else {
      connectTimer = setTimeout(connect, 2800);
      if (!isVideo) {
        clearTimeout(moveTimer);
        moveTimer = setTimeout(function () {
          var av = $('#callAvatar'); if (av) av.classList.add('moved');
        }, 1500);
      }
    }
  }

  function init() {
    renderProfile();
    bindTyping();
    bindKeyboard();
    bindIncoming();
    var form = $('#callForm');
    if (form) form.addEventListener('submit', window.callSend);
    var hang = $('#callHangup');
    if (hang) hang.addEventListener('click', function (event) { event.preventDefault(); endCall(true); });
    var min = $('#callMin');
    if (min) min.addEventListener('click', function (event) { event.preventDefault(); minimizeCall(); });
    var status = $('#callStatus');
    if (status) status.addEventListener('click', function (event) { event.preventDefault(); });
    var box = $('#incoming');

    if (restored) restoreSession();

    if (hangupRequested) {
      // 最小化条上的 [ END ]：回到通话页走正式挂断流程，只在这里写一次记录。
      endCall(true);
      return;
    }

    if (incomingFirst && box) {
      box.classList.add('active');
    } else if (!restored) {
      startCall();
    }

    try { history.pushState({ call: true }, '', location.href); } catch (_) {}
    window.addEventListener('popstate', function () { if (!ended) endCall(false); });
    window.addEventListener('pagehide', function () {
      clearTimeout(connectTimer); clearTimeout(moveTimer); clearInterval(tickTimer);
    });
    document.addEventListener('DOMContentLoaded', syncKeyboard);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
