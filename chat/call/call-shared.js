/* 新版语音/视频通话状态机 —— 由 call-voice.html / call-video.html 共用
 * 原稿来源：D:\MAOMAO\reference\ai-virtual-phone123\components\chat\voice-call-screen.tsx / video-call-screen.tsx
 * 真实接入：角色资料读取、本地呼叫状态、取消/接通/挂断、正式聊天通话记录、返回原聊天。
 */
(function () {
  'use strict';
  var params = new URLSearchParams(location.search);
  var type = document.body.getAttribute('data-call-type') === 'video' ? 'video' : 'voice';
  var roleId = String(params.get('id') || '').trim();
  var paramName = String(params.get('name') || '').trim();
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
  function formatTime(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
  }

  var r = role() || {};
  var name = paramName || String(r.name || r.nickname || r.title || '未命名角色');
  var avatar = safeAvatar(r.avatar || r.avatarUrl || r.portrait || params.get('avatar') || '');
  var letter = (name || '?').trim().charAt(0).toUpperCase() || '?';

  var state = 'CONNECTING';
  var connectTimer = 0;
  var tickTimer = 0;
  var connectedAt = 0;
  var ended = false;
  var muted = false;
  var speaker = true;
  var textMode = false;
  var subtitles = [];

  function renderProfile() {
    var title = $('#callTitle'); if (title) title.textContent = name;
    var nameEl = $('#callName'); if (nameEl) nameEl.textContent = name;
    var imgHost = $('#callAvatar');
    if (imgHost) {
      imgHost.innerHTML = avatar
        ? '<img src="' + avatar.replace(/"/g, '&quot;') + '" alt="' + name.replace(/"/g, '&quot;') + '">'
        : '<span class="avatar-letter">' + letter.replace(/</g, '&lt;') + '</span>';
    }
    if (type === 'video') {
      var bg = $('#videoBlur');
      if (bg) bg.style.backgroundImage = avatar ? 'url("' + avatar.replace(/"/g, '\\"') + '")' : 'radial-gradient(circle at 50% 38%, #4a4a4a 0%, #202020 62%, #090909 100%)';
      var frame = $('#videoAvatar');
      if (frame) {
        frame.innerHTML = avatar
          ? '<img src="' + avatar.replace(/"/g, '&quot;') + '" alt="">'
          : '<span class="avatar-letter">' + letter.replace(/</g, '&lt;') + '</span>';
      }
    }
  }

  function statusText() {
    if (state === 'CONNECTING') return '正在呼叫…';
    if (state === 'CONNECTED') return (connectedAt ? formatTime((Date.now() - connectedAt) / 1000) + ' · ' : '') + '通话中';
    if (state === 'ENDED') return '通话结束';
    return '';
  }
  function renderState() {
    var s = $('#callStatus');
    if (s) {
      s.textContent = statusText();
      if (state === 'CONNECTING') s.setAttribute('data-anim', ''); else s.removeAttribute('data-anim');
    }
    var btn = $('#callCancel');
    if (btn) {
      var label = state === 'CONNECTING' ? '取消' : '挂断';
      btn.setAttribute('aria-label', label + (type === 'video' ? '视频通话' : '语音通话'));
      btn.dataset.action = state === 'CONNECTING' ? 'cancel' : 'hangup';
      var lab = $('#callCancelLabel'); if (lab) lab.textContent = label;
    }
    var rings = document.querySelectorAll('.call-ring');
    Array.prototype.forEach.call(rings, function (ring) { ring.classList.toggle('hidden', state !== 'CONNECTING'); });
    var hint = $('#callHint');
    if (hint) hint.textContent = state === 'CONNECTING' ? 'WAITING FOR ANSWER' : (state === 'CONNECTED' ? 'CONNECTED' : 'CALL ENDED');
  }

  function pushSubtitle(roleValue, text) {
    subtitles.push({ role: roleValue, text: text });
    renderSubtitles();
  }
  function renderSubtitles() {
    var host = type === 'video' ? $('#videoSubtitles') : $('#voiceSubtitles');
    if (!host) return;
    if (!subtitles.length) {
      host.innerHTML = type === 'video'
        ? '<div class="call-empty-hint">VIDEO CALL · ' + (state === 'CONNECTING' ? 'WAITING FOR ANSWER' : 'CONNECTED') + '</div>'
        : '<div class="call-empty-hint">VOICE CALL · ' + (state === 'CONNECTING' ? 'WAITING FOR ANSWER' : 'CONNECTED') + '</div>';
      return;
    }
    host.innerHTML = subtitles.map(function (item) {
      return '<div class="call-subtitle" data-role="' + item.role + '">' +
        '<div class="call-subtitle-sender">' + (item.role === 'user' ? 'ME' : name.toUpperCase()) + '</div>' +
        '<div>' + item.text.replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }) + '</div></div>';
    }).join('');
    host.scrollTop = host.scrollHeight;
  }

  function connect() {
    if (state !== 'CONNECTING' || ended) return;
    clearTimeout(connectTimer); connectTimer = 0;
    state = 'CONNECTED';
    connectedAt = Date.now();
    renderState();
    renderSubtitles();
    tickTimer = setInterval(function () { renderState(); }, 1000);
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

  function finish(byUser) {
    if (ended) return;
    ended = true;
    clearTimeout(connectTimer); clearInterval(tickTimer);
    var wasConnected = state === 'CONNECTED' && connectedAt > 0;
    var duration = wasConnected ? Math.max(0, Math.floor((Date.now() - connectedAt) / 1000)) : 0;
    state = 'ENDED';
    renderState();
    var label = wasConnected ? '通话时长 ' + formatTime(duration) : '已取消';
    var record = { type: type, connected: wasConnected, duration: duration, text: label, endedAt: Date.now() };
    appendCallRecord(record).then(function () {
      var query = new URLSearchParams({ chat: roleId, name: name, type: 'role' });
      location.replace('../v21/r21.html?' + query.toString() + '&callReturn=1');
    });
  }

  window.__MAO_CALL_STATE__ = function () {
    return { type: type, roleId: roleId, name: name, state: state, connectedAt: connectedAt, ended: ended };
  };

  function init() {
    renderProfile();
    renderState();
    renderSubtitles();
    connectTimer = setTimeout(connect, 2800);
    var btn = $('#callCancel');
    if (btn) btn.addEventListener('click', function (event) { event.preventDefault(); finish(true); });

    var miniVoice = $('#callMute');
    if (miniVoice) miniVoice.addEventListener('click', function () {
      muted = !muted; miniVoice.setAttribute('aria-pressed', String(muted));
      miniVoice.dataset.checked = muted ? 'true' : 'false';
      if (type === 'voice') miniVoice.dataset.state = muted ? 'idle-muted' : 'idle';
      if ($('#callToast')) { $('#callToast').textContent = muted ? '麦克风已静音（本机）' : '麦克风已开启'; $('#callToast').classList.remove('hidden'); setTimeout(function () { var t = $('#callToast'); if (t) t.classList.add('hidden'); }, 1200); }
    });
    var spk = $('#callSpeaker');
    if (spk) spk.addEventListener('click', function () {
      speaker = !speaker; spk.setAttribute('aria-pressed', String(speaker));
    });
    var textToggle = $('#callTextToggle');
    var panel = $('#callTextPanel');
    function syncTextMode() {
      if (!panel) return;
      panel.classList.toggle('hidden', !textMode || state === 'CONNECTING' || state === 'ENDED');
      if (textToggle) {
        textToggle.setAttribute('aria-pressed', String(textMode));
        if (type === 'voice') textToggle.dataset.state = textMode ? 'text' : 'idle';
      }
      if (textMode && state === 'CONNECTED') { var input = $('#callTextInput'); if (input) setTimeout(function () { input.focus(); }, 50); }
    }
    if (textToggle) textToggle.addEventListener('click', function () {
      if (state !== 'CONNECTED') { var t = $('#callToast'); if (t) { t.textContent = '接通后可输入文字'; t.classList.remove('hidden'); setTimeout(function () { t.classList.add('hidden'); }, 1400); } return; }
      textMode = !textMode; syncTextMode();
    });
    var form = $('#callTextForm');
    if (form) form.addEventListener('submit', function (event) {
      event.preventDefault();
      var input = $('#callTextInput'); var value = input ? input.value.trim() : '';
      if (!value || state !== 'CONNECTED') return;
      pushSubtitle('user', value);
      if (input) input.value = '';
      // 不伪造 AI 回复：本机没有配置通话实时 AI 时只记录用户文字，进入历史会话后可继续正式生成。
    });
    var panelClose = $('#callTextClose');
    if (panelClose) panelClose.addEventListener('click', function () { textMode = false; syncTextMode(); });
    // 接通后同步更新字幕占位
    var timer = setInterval(function () {
      if (state !== 'CONNECTING') { clearInterval(timer); renderSubtitles(); }
    }, 200);

    // 系统返回 / 浏览器返回：视为取消或挂断，立即结束并释放所有资源。
    try { history.pushState({ call: true }, '', location.href); } catch (_) {}
    window.addEventListener('popstate', function () { if (!ended) finish(false); });
    window.addEventListener('pagehide', function () { clearTimeout(connectTimer); clearInterval(tickTimer); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();