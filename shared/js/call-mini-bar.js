/* 最小化通话条（原稿 V19-R21(2).html 的 `.b3-callbar` 跨页面适配）
 *
 * 通话页点 [ MIN ] 后，会话快照存 localStorage（key `mao_call_session`），
 * 返回聊天详情 / 桌面后由本脚本挂出一条通话条：
 *   左：角色名 / 类型 + 连续计时；右：[ RESUME ] 回到通话页，[ END ] 走正式挂断。
 * [ END ] 不在这里写记录：跳回通话页由 call-shared.js 的 endCall() 统一写入一次，
 * 避免跨页面重复记录、避免退出与挂断共用结束逻辑。
 */
(function () {
  'use strict';
  var KEY = 'mao_call_session';

  function readSession() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (!s || !s.roleId || !s.type || !s.startedAt) return null;
      if (s.type !== 'voice' && s.type !== 'video') return null;
      return s;
    } catch (_) { return null; }
  }

  function formatTime(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
  }

  function callBase() {
    return location.pathname.indexOf('/chat/') !== -1 ? '../call/' : 'chat/call/';
  }

  function callUrl(s, action) {
    var q = new URLSearchParams({ id: s.roleId, name: s.name || '' });
    if (s.callId) q.set('callId', s.callId);
    if (action === 'resume') q.set('resume', '1');
    if (action === 'end') q.set('hangup', '1');
    var file = s.type === 'video' ? 'video-call.html' : 'voice-call.html';
    return callBase() + file + '?' + q.toString();
  }

  function injectStyle() {
    if (document.getElementById('mao-call-mini-bar-style')) return;
    var style = document.createElement('style');
    style.id = 'mao-call-mini-bar-style';
    style.textContent = [
      /* 原稿 .b3-callbar：background 用纸面变量（=纸面同色，视觉透明），无阴影无卡片底框 */
      '.mao-call-minibar{position:fixed;top:calc(env(safe-area-inset-top,0px) + 6px);left:0;right:0;z-index:130;',
      'display:flex;justify-content:space-between;align-items:center;gap:12px;min-height:32px;margin:0 25px;',
      'padding:3px 0;border-bottom:1px solid var(--line,#eaeaea);background:var(--paper,#f7f7f7);box-shadow:none;border-radius:0;',
      'font-family:var(--serif,"Songti SC","STSong",Georgia,serif);font-size:12px;letter-spacing:0;color:var(--ink,#111);}',
      '.mao-call-minibar.in-flow{position:static;flex-shrink:0;}',
      '.mao-call-minibar .mc-resume{display:flex;align-items:center;gap:10px;min-width:0;flex:1;text-align:left;font:12px var(--serif,"Songti SC","STSong",Georgia,serif);letter-spacing:0;color:var(--ink,#111);}',
      '.mao-call-minibar .mc-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.mao-call-minibar .mc-timer,.mao-call-minibar .mc-action,.mao-call-minibar .mc-end{font-family:var(--mono,"Courier New",monospace);font-size:9px;letter-spacing:.5px;white-space:nowrap;color:var(--ink,#111);}'
    ].join('');
    document.head.appendChild(style);
  }

  function mount() {
    if (location.pathname.indexOf('/call/') !== -1) return;
    var s = readSession();
    if (!s) return;
    injectStyle();

    var bar = document.createElement('div');
    bar.className = 'mao-call-minibar';
    bar.setAttribute('role', 'status');
    bar.setAttribute('aria-label', '进行中的通话');

    var resume = document.createElement('button');
    resume.type = 'button';
    resume.className = 'mc-resume';
    resume.setAttribute('aria-label', '恢复通话');
    var name = document.createElement('span');
    name.className = 'mc-name';
    name.textContent = s.name + ' / ' + (s.type === 'video' ? '视频' : '语音');
    var timer = document.createElement('span');
    timer.className = 'mc-timer';
    timer.textContent = '00:00';
    var resumeLabel = document.createElement('span');
    resumeLabel.className = 'mc-action';
    resumeLabel.textContent = '[ RESUME ]';
    resume.appendChild(name);
    resume.appendChild(timer);
    resume.appendChild(resumeLabel);

    var end = document.createElement('button');
    end.type = 'button';
    end.className = 'mc-end';
    end.setAttribute('aria-label', '结束通话');
    end.textContent = '[ END ]';

    resume.addEventListener('click', function () { location.href = callUrl(s, 'resume'); });
    end.addEventListener('click', function () { location.href = callUrl(s, 'end'); });

    bar.appendChild(resume);
    bar.appendChild(end);

    // 聊天详情页：跟在当前激活页的聊天头部后面，留在文档流里；桌面/其它页：固定顶部条。
    var head = document.querySelector('.page.active .chat-head') || document.querySelector('.chat-head');
    if (head && head.parentNode) {
      bar.classList.add('in-flow');
      head.parentNode.insertBefore(bar, head.nextSibling);
    } else {
      document.body.appendChild(bar);
    }

    function tick() {
      timer.textContent = formatTime((Date.now() - (s.startedAt || Date.now())) / 1000);
    }
    tick();
    var t = setInterval(tick, 1000);
    window.addEventListener('beforeunload', function () { clearInterval(t); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
