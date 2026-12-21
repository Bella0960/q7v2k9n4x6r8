/* 语音 / 视频通话 —— 交互逻辑移植自用户签收原稿 V19-R21(2).html
 * 原稿函数：startCall(type) / endCall() / callSend(e) / 输入框 focus→.typing
 * 保留的业务接线（不改视觉）：角色昵称头像读取、接通计时、取消/挂断、通话记录写入、返回原聊天。
 * 不伪造 AI 回复、不伪装真实音视频连接：文字请求走正式聊天服务，音频使用现有 TTS。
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
  var resumeRequested = params.get('resume') === '1';
  var requestedCallId = String(params.get('callId') || '');
  var callOwner = window.MaoV21Chat?.callAccountId?.() || '';
  var savedSession = null;
  try { savedSession = readJSON(SESSION_KEY, null); } catch (_) { savedSession = null; }
  var restored = !!(savedSession && savedSession.roleId === roleId && savedSession.type === type &&
    (requestedCallId ? savedSession.callId === requestedCallId : resumeRequested || hangupRequested) &&
    (!savedSession.accountId || savedSession.accountId === callOwner));
  var originatedHere = !incomingFirst && params.get('accepted') !== '1' &&
    (restored ? savedSession.userInitiated === true : params.get('origin') === 'user');
  var openingAttempted = !!(restored && (savedSession.openingAttempted || savedSession.connectedAt));
  var callId = String(params.get('callId') || (restored && savedSession.callId) || ('call_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8)));

  function saveSession(messages) {
    var snapshot = {
      roleId: roleId, name: name, type: type, callId: callId,
      startedAt: startedAt, connectedAt: connectedAt, state: state,
      messages: messages || [], savedAt: Date.now(), version: 1,
      accountId: callOwner, userInitiated: originatedHere, openingAttempted: openingAttempted
    };
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(snapshot)); } catch (_) {}
  }
  function clearSession(expectedCallId) {
    try {
      var saved = readJSON(SESSION_KEY, null);
      if (saved && saved.callId === (expectedCallId || callId) && (!saved.accountId || saved.accountId === callOwner)) localStorage.removeItem(SESSION_KEY);
    } catch (_) {}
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

    function toastCall(text) {
      var old = document.querySelector('.r4-call-toast'); if (old) old.remove();
      var el = document.createElement('div');
      el.className = 'r4-call-toast'; el.textContent = text;
      el.style.cssText = 'position:fixed;left:50%;bottom:120px;transform:translateX(-50%);background:rgba(17,17,17,.82);color:#f7f7f7;padding:8px 14px;font:11px "Songti SC","STSong",serif;letter-spacing:1px;z-index:1001;pointer-events:none';
      document.body.appendChild(el); setTimeout(function () { el.remove(); }, 1600);
    }
  var replyController = null;
  var replyPhase = '';
  function stopReply() {
    if (replyController) replyController.abort();
    replyController = null;
    replyPhase = '';
    if (window.MaomaoTTS) window.MaomaoTTS.stop();
  }
  async function reply(phase) {
    if (phase && (!callOwner || window.MaoV21Chat?.callAccountId?.() !== callOwner)) return;
    var controller = replyController = new AbortController();
    replyPhase = phase;
    try {
      var text = await window.MaoV21Chat.callReply(roleId, type, snapshotMessages(), controller.signal, phase);
      if (ended || controller.signal.aborted || replyController !== controller) return;
      var host = $('#callMsgs'), line = document.createElement('p');
      line.className = 'them';
      line.textContent = text;
      host.appendChild(line);
      host.scrollTop = host.scrollHeight;
      // Outbound simulated persona calls are text-only. Previously configured
      // speech still applies to typed replies on the existing incoming path.
      if (!phase) {
        var tts = window.MaomaoTTS;
        if (!tts || !tts.isConfigured(roleId)) toastCall('语音未配置或已关闭，已显示文字');
        else {
          var failed = function () { if (!ended && !controller.signal.aborted) toastCall('语音播放失败，已保留文字'); };
          tts.speak(text, { roleId: roleId, onState: function (status) { if (status === 'error') failed(); } }).catch(failed);
        }
      }
    } catch (error) {
      if (phase !== 'opening' && !ended && !controller.signal.aborted) toastCall(error.message === 'MISSING_API_KEY' ? '请先配置聊天 API' : '通话回复失败，请重试');
    } finally {
      if (replyController === controller) { replyController = null; replyPhase = ''; }
    }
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
    if (savedSession && !(savedSession.roleId === roleId && savedSession.type === type)) clearSession(savedSession.callId);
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
    if (originatedHere && roleId && callOwner && !openingAttempted && window.MaoV21Chat?.claimCallOpening?.(callOwner, callId)) {
      openingAttempted = true;
      reply('opening');
    }
  }

  /* ---------- 原稿 endCall()：挂断才结束会话、写记录、清理状态 ---------- */
  function endCall(byUser) {
    if (ended) return;
    ended = true;
    stopReply();
    clearSession();
    clearTimeout(connectTimer); clearTimeout(moveTimer); clearInterval(tickTimer);
    var wasConnected = state === 'ONGOING' && connectedAt > 0;
    var duration = wasConnected ? Math.max(0, Math.floor((Date.now() - connectedAt) / 1000)) : 0;
    state = 'ENDED';
    renderStatus();
    var label = wasConnected ? '通话时长 ' + formatTime(duration) : '已取消';
    var record = { type: type, callId: callId, sessionId: callId, connected: wasConnected, duration: duration, text: label, endedAt: Date.now() };
    var transcript = byUser && wasConnected && originatedHere && callOwner ? snapshotMessages() : null;
    appendCallRecord(record).then(function (saved) {
      if (saved && transcript) window.MaoV21Chat?.queueEndedCall?.(callOwner, roleId, record, transcript);
      var query = new URLSearchParams({ chat: roleId, name: name, type: 'role' });
      location.replace('../v21/r21.html?' + query.toString() + '&callReturn=1');
    });
  }

  function appendCallRecord(record) {
    var message = {
      mid: 'mid_call_' + encodeURIComponent(callId),
      callId: callId,
      role: 'user', from: 'me', type: 'call', time: Date.now(), call: Object.assign({ callId: callId, sessionId: callId }, record)
    };
    function hasExisting(list) {
      return Array.isArray(list) && list.some(function (m) {
        return m && (String(m.callId || '') === callId || String(m.mid || '') === message.mid ||
          (m.call && (String(m.call.callId || '') === callId || String(m.call.sessionId || '') === callId)));
      });
    }
    function ownerStillSame() { return !callOwner || window.MaoV21Chat?.callAccountId?.() === callOwner; }
    function fallback() {
      if (!ownerStillSame()) return false;
      try {
        var list = readJSON('chat_history_' + roleId, []);
        if (!Array.isArray(list)) list = [];
        if (hasExisting(list)) return true;
        list.push(message);
        localStorage.setItem('chat_history_' + roleId, JSON.stringify(list));
        return true;
      } catch (_) { return false; }
    }
    if (window.ChatHistoryAtomic && typeof window.ChatHistoryAtomic.appendManyIf === 'function') {
      return window.ChatHistoryAtomic.appendManyIf(roleId, [message], function (latest) {
        return ownerStillSame() && !hasExisting(latest);
      }, []).then(function (result) {
        if (result && result.ok) return true;
        // STALE_CONTEXT means the same call session record already exists in another tab/tick.
        if (result && ((result.error && result.error.code === 'STALE_CONTEXT') || result.code === 'STALE_CONTEXT')) return true;
        return fallback();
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
    stopReply();
    saveSession(snapshotMessages());
    var query = new URLSearchParams({ chat: roleId, name: name, type: 'role', minCall: '1' });
    location.href = '../v21/r21.html?' + query.toString();
  }
  window.__MAO_MINIMIZE_CALL__ = minimizeCall;

  /* ---------- 原稿 callSend(e)：保留原稿输入与滚动，接通后请求角色回复 ---------- */
  window.callSend = function (event) {
    if (event && event.preventDefault) event.preventDefault();
    var input = $('#callInput');
    var value = input ? input.value.trim() : '';
    if (!value) return;
    if (state === 'ONGOING' && replyPhase === 'opening') stopReply();
    if (state !== 'ONGOING' || replyController) {
      toastCall(replyController ? '正在回复，请稍候' : '请等待接通');
      return;
    }
    var host = $('#callMsgs');
    if (host) {
      var p = document.createElement('p');
      p.className = 'me';
      p.textContent = value;
      host.appendChild(p);
      host.scrollTop = host.scrollHeight;
    }
    if (input) input.value = '';
    reply(originatedHere ? 'typed' : undefined);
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
      if (params.get('accepted') === '1') { clearTimeout(connectTimer); connect(); }
    }

    try { history.pushState({ call: true }, '', location.href); } catch (_) {}
    window.addEventListener('popstate', function () { if (!ended) endCall(false); });
    window.addEventListener('pagehide', function () {
      stopReply();
      clearTimeout(connectTimer); clearTimeout(moveTimer); clearInterval(tickTimer);
    });
    document.addEventListener('DOMContentLoaded', syncKeyboard);
    installCallBgPicker();
  }

  /* 第四轮补充专项：通话背景点击更换与持久化（复用 MAOMAOWallpaperStore；语音/视频分别按 key 隔离） */
  function installCallBgPicker() {
    var bg = document.getElementById('callBg');
    if (!bg || window.__r4CallBgInstalled) return;
    window.__r4CallBgInstalled = true;
    var legacyKey = isVideo ? 'call_bg_video' : 'call_bg_voice';
    var key = legacyKey + '_' + (roleId || 'default'); // 按角色 + 通话类型隔离
    var draft = '';
    function ensureStore(cb) {
      if (window.MAOMAOWallpaperStore) return cb(window.MAOMAOWallpaperStore);
      var sc = document.createElement('script');
      sc.src = '../../shared/js/wallpaper-store.js';
      sc.onload = function () { cb(window.MAOMAOWallpaperStore || null); };
      sc.onerror = function () { cb(null); };
      document.head.appendChild(sc);
    }
    function lsGet(k) { try { return localStorage.getItem('r4bg_' + (k || key)) || ''; } catch (_) { return ''; } }
    function apply(data) {
      if (data) { bg.style.backgroundImage = 'url("' + data + '")'; bg.dataset.r4BgApplied = '1'; }
      else { bg.style.backgroundImage = ''; delete bg.dataset.r4BgApplied; }
    }
    function readStore(k) {
      var store = window.MAOMAOWallpaperStore;
      if (store && typeof store.getByKey === 'function') return Promise.resolve().then(function () { return store.getByKey(k); }).catch(function () { return ''; });
      return Promise.resolve(lsGet(k));
    }
    ensureStore(function () {
      var suppressed = false;
      try { suppressed = !!localStorage.getItem('r4bg_scoped_reset_' + key); } catch (_) {}
      readStore(key).then(function (data) {
        if (data) { apply(data); return; }
        if (suppressed) { apply(''); return; }
        // 兼容旧版全局 call_bg_voice / call_bg_video：仅在本角色未单独设置时回退读取，不删除旧数据
        return readStore(legacyKey).then(function (old) { apply(old || lsGet(legacyKey)); });
      });
    });
    function closeSheet() { var old = document.getElementById('r4CallBgSheet'); if (old) old.remove(); }
    function sheet(html) {
      closeSheet();
      var wrap = document.createElement('div');
      wrap.id = 'r4CallBgSheet';
      wrap.style.cssText = 'position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.38);display:flex;align-items:center;justify-content:center;padding:24px';
      wrap.innerHTML = '<div style="width:100%;max-width:300px;background:#f7f7f7;border:1px solid #d0d0d0;padding:18px 16px;color:#111;font-family:\'Songti SC\',\'STSong\',serif">' + html + '</div>';
      wrap.addEventListener('click', function (e) { if (e.target === wrap) closeSheet(); });
      document.body.appendChild(wrap);
      return wrap;
    }
    function openMenu() {
      draft = '';
      var w = sheet('<p style="font:10px \'Courier New\',monospace;letter-spacing:1.4px;color:#999;margin-bottom:12px">BACKGROUND / ' + (isVideo ? 'VIDEO' : 'VOICE') + '</p>' +
        '<button type="button" data-r4="pick" style="display:flex;justify-content:space-between;width:100%;padding:12px 0;border:0;border-bottom:1px solid #eaeaea;background:none;font-size:14px;color:#111"><span>更换背景</span><span style="font:10px \'Courier New\',monospace">[ SELECT ]</span></button>' +
        '<button type="button" data-r4="reset" style="display:flex;justify-content:space-between;width:100%;padding:12px 0;border:0;border-bottom:1px solid #eaeaea;background:none;font-size:14px;color:#111"><span>恢复默认</span><span style="font:10px \'Courier New\',monospace">[ RESET ]</span></button>' +
        '<button type="button" data-r4="cancel" style="display:block;width:100%;padding:14px 0 2px;border:0;background:none;font:10px \'Courier New\',monospace;letter-spacing:1px;color:#666">[ CANCEL ]</button>' +
        '<input id="r4CallBgFile" type="file" accept="image/*" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0">');
      w.querySelector('[data-r4="pick"]').onclick = function () { var i = document.getElementById('r4CallBgFile'); if (i) { i.value = ''; i.click(); } };
      w.querySelector('[data-r4="reset"]').onclick = function () {
        ensureStore(function (store) {
          try { localStorage.removeItem('r4bg_' + key); } catch (_) {}
          // 仅本角色恢复默认：保留旧版全局键，只写本角色/本类型的抑制标记
          try { localStorage.setItem('r4bg_scoped_reset_' + key, '1'); } catch (_) {}
          var done = function () { apply(''); closeSheet(); toastCall('已恢复默认背景'); };
          if (store && typeof store.removeByKey === 'function') { try { Promise.resolve(store.removeByKey(key)).then(done, done); return; } catch (_) {} }
          done();
        });
      };
      w.querySelector('[data-r4="cancel"]').onclick = closeSheet;
      w.querySelector('#r4CallBgFile').onchange = function (e) { readFile(e.target.files && e.target.files[0]); };
    }
    function readFile(file) {
      if (!file) return;
      if (!/^image\//i.test(file.type || '')) { toastCall('请选择图片文件'); return; }
      var reader = new FileReader();
      reader.onerror = function () { toastCall('图片读取失败'); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { toastCall('图片读取失败'); };
        img.onload = function () {
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, scale = Math.min(1, 1600 / Math.max(w, h || 1)), out;
          try {
            var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); out = c.toDataURL('image/jpeg', 0.86);
          } catch (_) { out = String(reader.result || ''); }
          draft = out;
          var box = sheet('<p style="font:10px \'Courier New\',monospace;letter-spacing:1.4px;color:#999;margin-bottom:12px">PREVIEW / ' + (isVideo ? 'VIDEO' : 'VOICE') + '</p>' +
            '<div style="width:100%;height:170px;margin-bottom:14px;background:url(&quot;' + out + '&quot;) center/cover no-repeat;border:1px solid #eaeaea"></div>' +
            '<div style="display:flex;justify-content:space-between;gap:12px">' +
            '<button type="button" data-r4="back" style="flex:1;padding:12px 0;border:1px solid #d0d0d0;background:none;font:10px \'Courier New\',monospace;letter-spacing:1px;color:#333">[ BACK ]</button>' +
            '<button type="button" data-r4="save" style="flex:1;padding:12px 0;border:1px solid #111;background:#111;font:10px \'Courier New\',monospace;letter-spacing:1px;color:#f7f7f7">[ SAVE ]</button></div>');
          box.querySelector('[data-r4="back"]').onclick = openMenu;
          box.querySelector('[data-r4="save"]').onclick = function () {
            var data = draft; if (!data) return;
            ensureStore(function (store) {
              var persist = (store && typeof store.saveByKey === 'function')
                ? Promise.resolve().then(function () { return store.saveByKey(key, data); }).then(function () { return true; }).catch(function () { return false; })
                : Promise.resolve(false);
              persist.then(function (ok) {
                if (!ok) { try { localStorage.setItem('r4bg_' + key, data); ok = true; } catch (_) { ok = false; } }
                if (!ok) { toastCall('背景保存失败，请重试'); return; }
                try { localStorage.removeItem('r4bg_' + key); localStorage.removeItem('r4bg_scoped_reset_' + key); } catch (_) {}
                apply(data); closeSheet(); toastCall('背景已保存');
              });
            });
          };
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    }
    // 只有点在背景本身（非按钮、输入框、头像等交互元素）才打开浮层。
    bg.addEventListener('click', function (e) { if (e.target === bg) { e.stopPropagation(); openMenu(); } });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
