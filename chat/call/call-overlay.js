/* MAOMAO call overlay. Reuses the existing chat send pipeline and chat-history contract. */
(function (global) {
  'use strict';

  if (global.MAOMAOCallExperience) return;

  var activeSession = null;
  var activeInvitation = null;

  function safeImageSource(value) {
    var source = String(value || '').trim();
    if (!source || /^\s*(?:javascript|vbscript):/i.test(source)) return '';
    return source;
  }

  function readProfile() {
    try {
      var raw = global.localStorage.getItem('myProfile');
      return raw ? JSON.parse(raw) || {} : {};
    } catch (error) {
      return {};
    }
  }

  function readHistory() {
    try {
      return typeof loadMessages === 'function' ? loadMessages() : [];
    } catch (error) {
      return [];
    }
  }

  function formatTime(totalSeconds) {
    var seconds = Math.max(0, Number(totalSeconds) || 0);
    var minutes = Math.floor(seconds / 60);
    var rest = seconds % 60;
    return (minutes < 10 ? '0' : '') + minutes + ':' + (rest < 10 ? '0' : '') + rest;
  }

  function messageText(message) {
    if (!message || message.hiddenInV21 || message.deleted || message.recalled) return '';
    var text = typeof message.text === 'string' ? message.text : (typeof message.content === 'string' ? message.content : '');
    var segMark = message.hiddenSegments;
    if (segMark != null && segMark !== false && segMark !== 0 && segMark !== '' &&
        !(Array.isArray(segMark) && !segMark.length)) {
      var policy = global.ChatMessagePolicy;
      text = policy && typeof policy.visibleSegmentText === 'function'
        ? (policy.visibleSegmentText(message) || '') : '';
    }
    if (text.trim()) return text.trim();
    if (message.type === 'image') return '发送了一张图片';
    if (message.type === 'voice') return '发送了一条语音消息';
    if (message.type === 'sticker') return '发送了一个表情';
    if (message.type === 'location') return '分享了一个位置';
    return '';
  }

  function createAvatar(target, source, name) {
    target.replaceChildren();
    var safeSource = safeImageSource(source);
    if (safeSource) {
      var image = document.createElement('img');
      image.src = safeSource;
      image.alt = '';
      image.loading = 'eager';
      image.referrerPolicy = 'no-referrer';
      target.appendChild(image);
      return;
    }
    target.textContent = Array.from(String(name || '聊'))[0] || '聊';
  }

  function readGroupData(groupId) {
    try {
      var groups = JSON.parse(global.localStorage.getItem('phone_groups') || '[]');
      if (!Array.isArray(groups)) return null;
      return groups.find(function (group) { return group && String(group.id) === String(groupId); }) || null;
    } catch (error) {
      return null;
    }
  }

  function readCharacters() {
    try {
      var storage = global.PhoneStorage;
      var roles = storage && typeof storage.getCharacters === 'function'
        ? storage.getCharacters()
        : JSON.parse(global.localStorage.getItem('ai_custom_characters') || '[]');
      return Array.isArray(roles) ? roles : [];
    } catch (error) {
      return [];
    }
  }

  function resolveGroupParticipants(group) {
    var roles = readCharacters();
    var members = group && Array.isArray(group.members) ? group.members : [];
    return members.filter(Boolean).map(function (member) {
      var id = String(member.id != null ? member.id : member.roleId || '');
      var role = roles.find(function (item) { return item && String(item.id) === id; }) || null;
      return {
        id: id,
        name: String(member.nickname || member.name || (role && role.name) || '群成员'),
        avatar: safeImageSource(member.avatar || member.avatarUrl || (role && (role.avatar || role.avatarUrl)) || ''),
        title: String(member.title || (member.isAdmin ? '管理员' : '群成员'))
      };
    });
  }

  // call_default_type：未显式指定类型的通话入口（AI 来电接听等）按用户默认类型执行。
  function defaultCallType() {
    try { return localStorage.getItem('call_default_type') === 'video' ? 'video' : 'voice'; }
    catch (error) { return 'voice'; }
  }
  // call_video_bg：视频通话背景模式。默认 plain 保持既有签收画面不变。
  function videoBackgroundMode() {
    try {
      var mode = localStorage.getItem('call_video_bg');
      return mode === 'gradient' || mode === 'blur' ? mode : 'plain';
    } catch (error) {
      return 'plain';
    }
  }
  // call_ringtone：来电铃声开关（签收默认开启）。用 SoundSystem 既有 'call' 音，不新增音频文件。
  var inviteRingTimer = null;
  function startInviteRing() {
    try {
      if (localStorage.getItem('call_ringtone') === 'false') return;
    } catch (error) { /* 读取失败按默认开启处理 */ }
    if (typeof global.SoundSystem === 'undefined' || typeof global.SoundSystem.play !== 'function') return;
    stopInviteRing();
    try { global.SoundSystem.play('call'); } catch (error) {}
    inviteRingTimer = setInterval(function () {
      try { global.SoundSystem.play('call'); } catch (error) {}
    }, 2600);
  }
  function stopInviteRing() {
    if (inviteRingTimer !== null) { clearInterval(inviteRingTimer); inviteRingTimer = null; }
  }

  function start(mode, character, groupAdapter) {
    var isGroupCall = mode === 'group' || mode === 'group-video';
    var type = mode === 'video' || mode === 'group-video' ? 'video' : 'voice';
    if (!character || !character.id) return false;
    var formalGroup=isGroupCall&&groupAdapter;
    if(formalGroup&&!groupAdapter.valid())return false;
    var groupData=isGroupCall&&!formalGroup?readGroupData(character.id):null;
    var groupParticipants=formalGroup?groupAdapter.participants():(isGroupCall?resolveGroupParticipants(groupData):[]);
    function historyForCall(){return formalGroup?groupAdapter.history():readHistory();}

    if (activeSession) {
      activeSession.open();
      return true;
    }
    // An explicit outgoing call supersedes an unanswered incoming invitation.
    if (activeInvitation) activeInvitation.close();

    var host = document.querySelector('.phone-mockup') || document.body;
    var fixedLayer = host === document.body;
    var profile = readProfile();
    var displayName = String(character.name || '联系人');
    var roleAvatar = character.avatar || character.avatarUrl || '';
    var myName = String(profile.nickname || '我');
    var myAvatar = profile.avatar || '';
    var initialHistory=historyForCall(),resume=formalGroup&&groupAdapter.resume;
    var historyStart=initialHistory.length;
    var initialCount=historyStart;
    var historyAnchor=historyStart?String(initialHistory[historyStart-1]?.mid||''):'';
    if(resume){var anchorIndex=resume.anchor?initialHistory.findIndex(function(m){return String(m?.mid||'')===resume.anchor;}):-1;historyStart=resume.anchor?(anchorIndex>=0?anchorIndex+1:initialHistory.length):(resume.initialCount===0?0:initialHistory.length);historyAnchor=resume.anchor;initialCount=resume.initialCount;}
    var connected = false;
    var finished = false;
    var sending = false;
    var hiddenSelfView = false;
    var flippedSelfView = false;
    var startedAt = Date.now();
    var connectedAt = 0;
    var duration = 0;
    var connectTimer = null;
    var tickTimer = null;
    var callType = type;

    var layer = document.createElement('section');
    layer.className = 'maomao-call-layer' + (fixedLayer ? ' is-fixed' : '') + (type === 'video' ? ' is-video' : '') + (isGroupCall ? ' is-group' : '');
    layer.setAttribute('data-video-bg', videoBackgroundMode());
    if(formalGroup)layer.setAttribute('data-formal-group','');
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', type === 'video' ? '视频通话' : '语音通话');
    layer.innerHTML = [
      '<header class="maomao-call-topbar">',
        '<button class="maomao-call-icon-button" type="button" data-call-action="minimize" aria-label="收起通话">',
          '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
        '</button>',
        '<div class="maomao-call-heading">',
          '<span class="maomao-call-kicker">MAOMAO / CALL</span>',
          '<strong class="maomao-call-title" data-call-title>语音通话</strong>',
        '</div>',
        '<span class="maomao-call-timer" data-call-timer>00:00</span>',
      '</header>',
      '<section class="maomao-call-stage">',
        '<div class="maomao-call-voice-view">',
          '<div class="maomao-call-avatar-wrap">',
            '<span class="maomao-call-ripple"></span><span class="maomao-call-ripple r2"></span>',
            '<div class="maomao-call-avatar" data-role-avatar></div>',
          '</div>',
          '<div class="maomao-call-voice-name" data-role-name></div>',
          '<div class="maomao-call-state" data-call-state>正在连接…</div>',
          '<div class="maomao-call-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>',
        '</div>',
        '<div class="maomao-call-video-view">',
          '<div class="maomao-call-video-image" data-role-video></div>',
          '<span class="maomao-call-video-label">VIDEO CALL</span>',
          '<span class="maomao-call-video-caption" data-video-caption></span>',
          '<div class="maomao-call-self-pip" data-self-pip>',
            '<div class="maomao-call-self-avatar" data-self-avatar></div>',
            '<span class="maomao-call-self-label">我</span>',
          '</div>',
        '</div>',
        '<div class="maomao-call-group-view" data-group-view hidden>',
          '<div class="maomao-call-group-head"><span>GROUP / PARTICIPANTS</span><strong data-group-count></strong></div>',
          '<div class="maomao-call-group-grid" data-group-grid></div>',
          '<div class="maomao-call-group-state" data-group-state>正在邀请群成员…</div>',
        '</div>',
      '</section>',
      '<section class="maomao-call-conversation">',
        '<div class="maomao-call-conversation-head">',
          '<strong class="maomao-call-conversation-title">通话文字</strong>',
          '<span class="maomao-call-conversation-note">同步保存到当前聊天</span>',
        '</div>',
        '<div class="maomao-call-transcript" data-call-transcript role="log" aria-live="polite">',
          '<div class="maomao-call-empty">连线后，直接在这里打字。<br>你和 TA 的消息会同步进入原聊天记录。</div>',
        '</div>',
      '</section>',
      '<form class="maomao-call-composer" data-call-form>',
        '<textarea class="maomao-call-input" data-call-input rows="1" maxlength="2000" placeholder="正在接通…" disabled></textarea>',
        '<button class="maomao-call-send" type="submit" data-call-send aria-label="发送消息" disabled>',
          '<svg viewBox="0 0 24 24"><path d="M4 12 20 4l-5 16-3-7-8-1Z"/><path d="m12 13 8-9"/></svg>',
        '</button>',
      '</form>',
      '<footer class="maomao-call-actions">',
        '<button class="maomao-call-action" type="button" data-call-action="switch-mode">',
          '<span class="maomao-call-action-icon"><svg viewBox="0 0 24 24"><rect x="2" y="5" width="14" height="14" rx="2"/><path d="m16 10 6-4v12l-6-4"/></svg></span>',
          '<span data-switch-label>切换视频</span>',
        '</button>',
        '<button class="maomao-call-action maomao-call-video-only" type="button" data-call-action="self-view">',
          '<span class="maomao-call-action-icon"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 9h8M8 13h5"/></svg></span>',
          '<span data-self-label>关闭小窗</span>',
        '</button>',
        '<button class="maomao-call-action" type="button" data-call-action="minimize">',
          '<span class="maomao-call-action-icon"><svg viewBox="0 0 24 24"><path d="M4 12h16"/></svg></span>',
          '<span>收起</span>',
        '</button>',
        '<button class="maomao-call-action is-end" type="button" data-call-action="end">',
          '<span class="maomao-call-action-icon"><svg viewBox="0 0 24 24"><path d="M4 12h16"/><path d="m7 8-3 4 3 4M17 8l3 4-3 4"/></svg></span>',
          '<span>结束</span>',
        '</button>',
      '</footer>'
    ].join('');

    var mini = document.createElement('div');
    mini.className = 'maomao-call-mini' + (fixedLayer ? ' is-fixed' : '');
    mini.hidden = true;
    mini.innerHTML = [
      '<div class="maomao-call-mini-copy">',
        '<strong class="maomao-call-mini-name" data-mini-name></strong>',
        '<span class="maomao-call-mini-meta" data-mini-meta>通话中 · 00:00</span>',
      '</div>',
      '<button type="button" data-call-action="open">返回通话</button>',
      '<button type="button" data-call-action="end" aria-label="结束通话">',
        '<svg viewBox="0 0 24 24"><path d="M4 12h16"/><path d="m7 8-3 4 3 4M17 8l3 4-3 4"/></svg>',
      '</button>'
    ].join('');

    host.appendChild(layer);
    host.appendChild(mini);

    var titleEl = layer.querySelector('[data-call-title]');
    // Initialize the visible title for both private and group calls before any
    // connection/switch event; the template default is voice-only.
    titleEl.textContent = isGroupCall
      ? (type === 'video' ? '群视频通话' : '群语音通话')
      : (type === 'video' ? '视频通话' : '语音通话');
    layer.setAttribute('aria-label', titleEl.textContent);
    var switchLabel = layer.querySelector('[data-switch-label]');
    // The template defaults to a voice call ("切换视频"); video entry must offer
    // the actual inverse action immediately, before the first updateMode().
    if (switchLabel) switchLabel.textContent = type === 'video' ? '切换语音' : '切换视频';
    var timerEl = layer.querySelector('[data-call-timer]');
    var stateEl = layer.querySelector('[data-call-state]');
    var roleNameEl = layer.querySelector('[data-role-name]');
    var videoCaptionEl = layer.querySelector('[data-video-caption]');
    var transcriptEl = layer.querySelector('[data-call-transcript]');
    var form = layer.querySelector('[data-call-form]');
    var input = layer.querySelector('[data-call-input]');
    var sendButton = layer.querySelector('[data-call-send]');
    var groupView = layer.querySelector('[data-group-view]');
    var groupGrid = layer.querySelector('[data-group-grid]');
    var groupCount = layer.querySelector('[data-group-count]');
    var groupState = layer.querySelector('[data-group-state]');
    var selfPip = layer.querySelector('[data-self-pip]');
    var selfLabel = layer.querySelector('[data-self-label]');
    var miniName = mini.querySelector('[data-mini-name]');
    var miniMeta = mini.querySelector('[data-mini-meta]');

    // 悬浮窗拖动功能
    var isDragging = false;
    var dragStartX = 0, dragStartY = 0;
    var initialLeft = 0, initialTop = 0;
    var hasMoved = false;
    var parentRect = null;

    function getParentRect() {
      if (mini.classList.contains('is-fixed')) return { left: 0, top: 0 };
      return mini.parentElement.getBoundingClientRect();
    }

    mini.addEventListener('mousedown', function(e) {
      isDragging = true;
      hasMoved = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      parentRect = getParentRect();
      var rect = mini.getBoundingClientRect();
      initialLeft = rect.left - parentRect.left;
      initialTop = rect.top - parentRect.top;
      e.preventDefault();
    });

    document.addEventListener('mousemove', function(e) {
      if (!isDragging) return;
      var dx = e.clientX - dragStartX;
      var dy = e.clientY - dragStartY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) hasMoved = true;
      var newLeft = initialLeft + dx;
      var newTop = initialTop + dy;
      // 边界限制
      var maxLeft = (mini.classList.contains('is-fixed') ? window.innerWidth : mini.parentElement.clientWidth) - 52;
      var maxTop = (mini.classList.contains('is-fixed') ? window.innerHeight : mini.parentElement.clientHeight) - 52;
      newLeft = Math.max(0, Math.min(newLeft, maxLeft));
      newTop = Math.max(0, Math.min(newTop, maxTop));
      mini.style.left = newLeft + 'px';
      mini.style.top = newTop + 'px';
      mini.style.right = 'auto';
    });

    document.addEventListener('mouseup', function() {
      if (!isDragging) return;
      isDragging = false;
      if (!hasMoved) {
        var openBtn = mini.querySelector('[data-call-action="open"]');
        if (openBtn) openBtn.click();
      }
    });

    // 触屏拖动
    mini.addEventListener('touchstart', function(e) {
      isDragging = true;
      hasMoved = false;
      var touch = e.touches[0];
      dragStartX = touch.clientX;
      dragStartY = touch.clientY;
      parentRect = getParentRect();
      var rect = mini.getBoundingClientRect();
      initialLeft = rect.left - parentRect.left;
      initialTop = rect.top - parentRect.top;
    }, { passive: true });

    mini.addEventListener('touchmove', function(e) {
      if (!isDragging) return;
      var touch = e.touches[0];
      var dx = touch.clientX - dragStartX;
      var dy = touch.clientY - dragStartY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) hasMoved = true;
      var newLeft = initialLeft + dx;
      var newTop = initialTop + dy;
      var maxLeft = (mini.classList.contains('is-fixed') ? window.innerWidth : mini.parentElement.clientWidth) - 52;
      var maxTop = (mini.classList.contains('is-fixed') ? window.innerHeight : mini.parentElement.clientHeight) - 52;
      newLeft = Math.max(0, Math.min(newLeft, maxLeft));
      newTop = Math.max(0, Math.min(newTop, maxTop));
      mini.style.left = newLeft + 'px';
      mini.style.top = newTop + 'px';
      mini.style.right = 'auto';
      e.preventDefault();
    }, { passive: false });

    mini.addEventListener('touchend', function() {
      isDragging = false;
      if (!hasMoved) {
        var openBtn = mini.querySelector('[data-call-action="open"]');
        if (openBtn) openBtn.click();
      }
    });

    roleNameEl.textContent = displayName;
    videoCaptionEl.textContent = displayName;
    miniName.textContent = displayName;
    createAvatar(layer.querySelector('[data-role-avatar]'), roleAvatar, displayName);
    createAvatar(layer.querySelector('[data-role-video]'), roleAvatar, displayName);
    createAvatar(layer.querySelector('[data-self-avatar]'), myAvatar, myName);
    if (isGroupCall) {
      layer.querySelector('.maomao-call-kicker').textContent = 'MAOMAO / GROUP CALL';
      if(formalGroup){
        var avatarTop=document.createElement('span');
        avatarTop.className='maomao-call-group-header-avatar';
        avatarTop.setAttribute('data-group-header-avatar','');
        avatarTop.setAttribute('aria-hidden','true');
        createAvatar(avatarTop,roleAvatar,displayName);
        titleEl.parentNode.insertBefore(avatarTop,titleEl);
        var groupNameLabel=document.createElement('span');groupNameLabel.className='maomao-call-group-header-name';groupNameLabel.textContent=displayName;titleEl.parentNode.insertBefore(groupNameLabel,titleEl);
      }
      groupView.hidden = false;
      groupCount.textContent = groupParticipants.length + ' 位角色';
      var roster = groupParticipants.concat([{ id: '__self__', name: myName, avatar: safeImageSource(myAvatar), title: '你' }]);
      groupGrid.dataset.rosterCount=String(roster.length);
      if (!roster.length) {
        groupGrid.textContent = '还没有群成员';
      } else {
        roster.forEach(function (participant) {
          var tile = global.document.createElement('div');
          tile.className = 'maomao-call-group-tile';
          tile.setAttribute('data-participant-id', participant.id);
          var avatar = global.document.createElement('div');
          avatar.className = 'maomao-call-group-avatar';
          createAvatar(avatar, participant.avatar, participant.name);
          var name = global.document.createElement('strong');
          name.className = 'maomao-call-group-name';
          name.textContent = participant.name;
          var status = global.document.createElement('span');
          status.className = 'maomao-call-group-role';
          status.textContent = participant.title || '已加入';
          tile.appendChild(avatar);
          tile.appendChild(name);
          tile.appendChild(status);
          groupGrid.appendChild(tile);
        });
      }
    }

    function currentMessages() {
      return historyForCall().slice(historyStart).filter(function (item) {
        return item && !item.silent && item.type !== 'call' && (!formalGroup ||
          (!item.hiddenInV21 && !item.deleted && !item.recalled && !item.privateRoleId && item.mode !== 'date' && (!item.type || item.type==='text')));
      });
    }

    function syncFormalSpeaker(){
      if(!formalGroup)return;
      var speaker=connected&&groupAdapter.speaker?groupAdapter.speaker():'';
      var match=groupParticipants.find(function(p){return p.id===speaker;});
      Array.prototype.forEach.call(groupGrid.querySelectorAll('[data-participant-id]'),function(tile){
        var id=tile.getAttribute('data-participant-id'),speaking=!!match&&id===speaker;
        tile.classList.toggle('is-speaking',speaking);
        tile.querySelector('.maomao-call-group-role').textContent=speaking?'发言中':(!connected||id==='__self__'?'已加入':'在线');
      });
      groupState.textContent=connected?(match?match.name+' 发言中 · 文字交流':groupParticipants.length+' 位角色已加入 · 文字交流中'):'正在邀请群成员…';
    }
    function renderTranscript() {
      if(formalGroup&&!groupAdapter.valid()){finish(true);return;}
      if(formalGroup){
        groupParticipants=groupAdapter.participants();
        Array.prototype.forEach.call(groupGrid.querySelectorAll('[data-participant-id]'),function(tile){
          var id=tile.getAttribute('data-participant-id');
          if(id==='__self__')return;
          var m=groupParticipants.find(function(p){return p.id===id;});
          if(!m){tile.remove();return;}
          var name=tile.querySelector('.maomao-call-group-name');
          var avatar=tile.querySelector('.maomao-call-group-avatar');
          if(name.textContent!==m.name){name.textContent=m.name;}
          if(avatar.dataset.callSource!==(m.avatar||'')){
            createAvatar(avatar,m.avatar,m.name);avatar.dataset.callSource=m.avatar||'';
          }
        });
      }
      if(formalGroup){groupGrid.dataset.rosterCount=String(groupGrid.children.length);syncFormalSpeaker();}
      var messages = currentMessages().slice(-36);
      transcriptEl.replaceChildren();
      if (!messages.length) {
        var empty = document.createElement('div');
        empty.className = 'maomao-call-empty';
        empty.textContent = '你们的通话文字会显示在这里。';
        transcriptEl.appendChild(empty);
        return;
      }
      messages.forEach(function (message) {
        var text = messageText(message);
        if (!text && !message.isError) return;
        var mine = message.role === 'user' || message.role === 'sent';
        var row = document.createElement('div');
        row.className = 'maomao-call-message' + (mine ? ' is-mine' : '') + (message.isError ? ' is-error' : '');
        var meta = document.createElement('span');
        meta.className = 'maomao-call-message-meta';
        var speakerName=formalGroup?'群成员':String(message.name||'');
        var memberId=message.memberId!=null?message.memberId:(formalGroup?message.senderId:null);
        if(isGroupCall&&!mine&&!message.isError&&memberId!=null){
          var matchedSpeaker=groupParticipants.find(function(participant){return participant.id===String(memberId);});
          if (matchedSpeaker) speakerName = matchedSpeaker.name;
        }
        meta.textContent = message.isError ? '系统提示' : (mine ? '我' : (speakerName || displayName));
        var bubble = document.createElement('div');
        bubble.className = 'maomao-call-message-bubble';
        bubble.textContent = text || '暂时无法显示这条消息';
        if(formalGroup&&!mine&&!message.isError&&matchedSpeaker){var speakerLine=document.createElement('div');speakerLine.className='maomao-call-message-speaker';var speakerAvatar=document.createElement('span');speakerAvatar.className='maomao-call-message-avatar';createAvatar(speakerAvatar,matchedSpeaker.avatar,matchedSpeaker.name);speakerLine.append(speakerAvatar,meta);row.appendChild(speakerLine);}
        else if(!formalGroup||!mine) row.appendChild(meta);
        row.appendChild(bubble);
        transcriptEl.appendChild(row);
      });
      transcriptEl.scrollTop = transcriptEl.scrollHeight;
      if (isGroupCall&&!formalGroup) {
        var messagesForSpeaker = currentMessages();
        var latestSpeaker = null;
        for (var i = messagesForSpeaker.length - 1; i >= 0; i--) {
          var latest = messagesForSpeaker[i];
          if (!latest || latest.isError || (latest.role !== 'assistant' && latest.role !== 'received')) continue;
          latestSpeaker = latest;
          break;
        }
        var latestSpeakerId = latestSpeaker && latestSpeaker.memberId != null ? String(latestSpeaker.memberId) : '';
        var latestMember=formalGroup&&groupParticipants.find(function(p){return p.id===latestSpeakerId;});
        var latestSpeakerName=formalGroup?(latestMember?.name||''):String(latestSpeaker&&latestSpeaker.name||'');
        Array.prototype.forEach.call(groupGrid.querySelectorAll('[data-participant-id]'), function (tile) {
          tile.classList.remove('is-speaking');
          var id = tile.getAttribute('data-participant-id');
          var match = groupParticipants.find(function (participant) { return participant.id === id; });
          var isSpeaker = !!latestSpeaker && ((latestSpeakerId && id === latestSpeakerId) || (!formalGroup && latestSpeakerName && match && match.name === latestSpeakerName));
          var role = tile.querySelector('.maomao-call-group-role');
          if (isSpeaker) {
            tile.classList.add('is-speaking');
            if (role) role.textContent = '刚刚发言';
          } else if (role) {
            role.textContent = id === '__self__' ? '你' : ((match && match.title) || '已加入');
          }
        });
        groupState.textContent = connected
          ? (latestSpeakerName ? latestSpeakerName + ' 刚刚发言 · 文字交流中' : groupParticipants.length + ' 位角色已加入 · 文字交流中')
          : '正在邀请群成员…';
      }
    }

    function updateMode(nextType) {
      callType = nextType === 'video' ? 'video' : 'voice';
      layer.classList.toggle('is-video', callType === 'video');
      titleEl.textContent = isGroupCall
        ? (callType === 'video' ? '群视频通话' : '群语音通话')
        : (callType === 'video' ? '视频通话' : '语音通话');
      switchLabel.textContent = callType === 'video' ? '切换语音' : '切换视频';
      layer.setAttribute('aria-label', titleEl.textContent);
      if(formalGroup)syncFormalSpeaker();
      if (connected) {
        stateEl.textContent = '已连接 · 文字交流';
        if (isGroupCall&&!formalGroup) groupState.textContent = groupParticipants.length + ' 位角色已加入 · 文字交流中';
      }
    }

    function updateTimer() {
      if(formalGroup&&!groupAdapter.valid()){finish(true);return;}
      if (connectedAt) duration = Math.max(0, Math.floor((Date.now() - connectedAt) / 1000));
      var shown = formatTime(duration);
      timerEl.textContent = shown;
      miniMeta.textContent = (connected ? '通话中 · ' : '正在连接 · ') + shown;
    }

    function open() {
      if (finished) return;
      layer.hidden = false;
      mini.hidden = true;
      if(formalGroup)groupAdapter.forget?.();
      if (connected) {
        try { input.focus({ preventScroll: true }); } catch (error) { input.focus(); }
      }
    }

    function minimize() {
      if (finished) return;
      layer.hidden = true;
      mini.hidden = false;
      if(formalGroup&&connected&&groupAdapter.valid())groupAdapter.remember?.({mode:callType,connectedAt:connectedAt,anchor:historyAnchor,initialCount:initialCount});
    }

    async function addCallRecord() {
      var visibleMessages = currentMessages();
      var record = {
        role: 'user',
        type: 'call',
        time: Date.now(),
        call: {
          type: callType,
          title: isGroupCall ? (callType === 'video' ? '群视频通话' : '群语音通话') : (callType === 'video' ? '视频通话' : '语音通话'),
          group: !!isGroupCall,
          participants: isGroupCall ? groupParticipants.map(function (participant) { return participant.name; }) : [],
          participantCount: isGroupCall ? groupParticipants.length + 1 : 2,
          connected: !!connected,
          duration: connected ? duration : 0,
          messageCount: visibleMessages.length,
          text: connected
            ? (isGroupCall ? groupParticipants.length + ' 位角色参与 · ' : '') + '通话时长 ' + formatTime(duration) + ' · 文字交流 ' + visibleMessages.length + ' 条'
            : '已取消'
        }
      };
      try {
        if(formalGroup)return await groupAdapter.save(record);
        var history = readHistory();
        // Never mutate a potentially shared history array before persistence succeeds.
        var next = Array.isArray(history) ? history.concat([record]) : null;
        if (!next || typeof appendChatSafely !== 'function' || !await appendChatSafely([record])) {
          if (typeof showToast === 'function') showToast('通话已结束，但通话记录保存失败');
          return false;
        }
        if (typeof appendMessageToDOM === 'function') appendMessageToDOM(record);
        else global.dispatchEvent(new CustomEvent('maomao:followup-message', {
          detail: { contactId: String(character.id) }
        }));
        var chatList = global.document.getElementById('chat-messages');
        if (chatList) chatList.scrollTop = chatList.scrollHeight;
        return true;
      } catch (error) {
        if (global.console && typeof global.console.warn === 'function') {
          global.console.warn('[MAOMAO call] call record was not saved', error);
        }
        if (typeof showToast === 'function') showToast('通话已结束，但通话记录保存失败');
        return false;
      }
    }

    function finish(stale) {
      if (finished) return;
      finished = true;
      if (connectTimer) global.clearTimeout(connectTimer);
      if (tickTimer) global.clearInterval(tickTimer);
      duration = connected ? Math.max(0, Math.floor((Date.now() - connectedAt) / 1000)) : 0;
      if(formalGroup&&!stale)groupAdapter.forget?.();
      if(!stale)addCallRecord().catch(function () {
        if (typeof showToast === 'function') showToast('通话记录保存失败');
      });
      layer.remove();
      mini.remove();
      global.document.removeEventListener('keydown', onKeydown);
      if(formalGroup){global.removeEventListener('mao:conversation-open',verifyGroupCallOwner);global.removeEventListener('mao:group-call-turn',syncFormalSpeaker);}
      activeSession = null;
    }

    function onKeydown(event) {
      if (event.key === 'Escape' && !layer.hidden) minimize();
    }

    layer.addEventListener('click', function (event) {
      var button = event.target.closest ? event.target.closest('[data-call-action]') : null;
      if (!button || !layer.contains(button)) return;
      var action = button.getAttribute('data-call-action');
      if (action === 'minimize') minimize();
      else if (action === 'end') finish();
      else if (action === 'switch-mode') updateMode(callType === 'video' ? 'voice' : 'video');
      else if (action === 'self-view') {
        hiddenSelfView = !hiddenSelfView;
        selfPip.classList.toggle('is-hidden', hiddenSelfView);
        selfLabel.textContent = hiddenSelfView ? '打开小窗' : '关闭小窗';
      }
    });

    mini.addEventListener('click', function (event) {
      var button = event.target.closest ? event.target.closest('[data-call-action]') : null;
      if (!button) return;
      var action = button.getAttribute('data-call-action');
      if (action === 'open') open();
      else if (action === 'end') finish();
    });

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var text = input.value.trim();
      if (!connected || !text || sending || finished) return;
      if(formalGroup&&!groupAdapter.valid()){finish(true);return;}
      if (!formalGroup && typeof global.sendMsg !== 'function') {
        stateEl.textContent = '聊天服务暂不可用';
        return;
      }
      sending = true;
      sendButton.disabled = true;
      input.disabled = true;
      stateEl.textContent = '对方正在回复…';
      var beforeSendCount = historyForCall().length;
      var chatDraftInput = global.document.getElementById('chat-input');
      var savedChatDraft = chatDraftInput ? chatDraftInput.value : '';
      var request;
      try {
        request=formalGroup?groupAdapter.send(text,function(){if(!finished)renderTranscript();}):global.sendMsg({text:text});
      } catch (error) {
        request = Promise.reject(error);
      }
      input.value = '';
      input.style.height = 'auto';
      var pending = request && typeof request.then === 'function' ? request : Promise.resolve();
      pending.then(function (result) {
        if (chatDraftInput && savedChatDraft && !chatDraftInput.value) {
          chatDraftInput.value = savedChatDraft;
          chatDraftInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
        if (finished) return;
        if(formalGroup&&!groupAdapter.valid()){finish(true);return;}
        var nextHistory = historyForCall().slice(beforeSendCount);
        var accepted = nextHistory.some(function (item) {
          return item && (item.role === 'user' || item.role === 'sent') && String(item.text || '').trim() === text;
        });
        var hasError = nextHistory.some(function (item) { return item && item.isError; });
        renderTranscript();
        if (accepted || (formalGroup&&result?.persisted)) stateEl.textContent = '已连接 · 文字交流';
        else if (hasError) {
          stateEl.textContent = '聊天服务暂不可用，消息已保留';
          input.value = text;
          input.style.height = 'auto';
        } else {
          stateEl.textContent = 'TA 正在回复中，请稍后再发';
          input.value = text;
          input.style.height = 'auto';
        }
      }).catch(function (error) {
        if (chatDraftInput && savedChatDraft && !chatDraftInput.value) {
          chatDraftInput.value = savedChatDraft;
          chatDraftInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
        if (finished) return;
        stateEl.textContent = '回复暂时中断';
        if (global.console && typeof global.console.warn === 'function') {
          global.console.warn('[MAOMAO call] message send failed', error);
        }
        renderTranscript();
      }).finally(function () {
        sending = false;
        if (!finished && connected) {
          input.disabled = false;
          sendButton.disabled = !input.value.trim();
          try { input.focus(); } catch (error) {}
        }
      });
    });

    input.addEventListener('input', function () {
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 76) + 'px';
      sendButton.disabled = !connected || !input.value.trim() || sending;
    });

    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        if (typeof form.requestSubmit === 'function') form.requestSubmit();
        else sendButton.click();
      }
    });

    function verifyGroupCallOwner(){if(formalGroup&&!groupAdapter.valid())finish(true);}
    if(formalGroup){global.addEventListener('mao:conversation-open',verifyGroupCallOwner);global.addEventListener('mao:group-call-turn',syncFormalSpeaker);}
    global.document.addEventListener('keydown', onKeydown);
    activeSession = { open: open, minimize: minimize, finish: finish, element: layer };

    connectTimer = global.setTimeout(function () {
      if (finished) return;
      connected = true;
      connectedAt = resume?resume.connectedAt:Date.now();
      if(formalGroup){groupAdapter.forget?.();renderTranscript();}
      layer.classList.add('is-connected');
      stateEl.textContent = '已连接 · 文字交流';
      input.disabled = false;
      input.placeholder = '输入消息，和 TA 继续聊…';
      sendButton.disabled = !input.value.trim();
      updateTimer();
      try { input.focus({ preventScroll: true }); } catch (error) {}
    }, resume?0:1400);

    tickTimer = global.setInterval(updateTimer, 1000);
    updateTimer();
    return true;
  }

  // Incoming calls use the same in-chat engine; never navigate to the legacy call page.
  // A call may start only after the person taps Accept.
  function invite(character, onAccept) {
    if (!character || !character.id || activeSession) return false;
    var roleId = String(character.id);
    var inviteType = defaultCallType();
    var onDecline = arguments[2];
    if (activeInvitation) {
      if (activeInvitation.roleId === roleId) return true;
      activeInvitation.close();
    }
    var host = document.querySelector('.phone-mockup') || document.body;
    var panel = document.createElement('section');
    panel.className = 'maomao-call-invite' + (host === document.body ? ' is-fixed' : '');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', inviteType === 'video' ? '视频来电' : '语音来电');
    startInviteRing();
    panel.innerHTML = [
      '<div class="maomao-call-invite-card">',
        '<div class="maomao-call-invite-avatar" data-invite-avatar></div>',
        '<strong class="maomao-call-invite-name" data-invite-name></strong>',
        '<p class="maomao-call-invite-caption">' + (inviteType === 'video' ? '邀请你视频通话' : '邀请你语音通话') + '</p>',
        '<div class="maomao-call-invite-actions">',
          '<button type="button" data-invite-action="decline">拒绝</button>',
          '<button type="button" data-invite-action="accept">接听</button>',
        '</div>',
      '</div>'
    ].join('');
    panel.querySelector('[data-invite-name]').textContent = String(character.name || '联系人');
    createAvatar(panel.querySelector('[data-invite-avatar]'),
      character.avatar || character.avatarUrl || '', character.name);
    function onKeydown(event) {
      if (event.key === 'Escape') dismiss();
    }
    function dismiss() {
      stopInviteRing();
        panel.remove();
      document.removeEventListener('keydown', onKeydown);
      if (activeInvitation && activeInvitation.element === panel) activeInvitation = null;
    }
    panel.addEventListener('click', function (event) {
      var button = event.target.closest ? event.target.closest('[data-invite-action]') : null;
      if (!button || !panel.contains(button)) return;
      var action = button.getAttribute('data-invite-action');
      dismiss();
      if (action === 'decline' && onDecline) onDecline(inviteType);
      if (action === 'accept' && typeof onAccept === 'function') {
        onAccept(inviteType);
        return;
      }
      if (action === 'accept' && !start(inviteType, character)) {
        if (typeof global.showToast === 'function') global.showToast('语音通话暂不可用');
      }
    });
    host.appendChild(panel);
    document.addEventListener('keydown', onKeydown);
    activeInvitation = { roleId: roleId, element: panel, close: dismiss };
    return true;
  }

  global.MAOMAOCallExperience = { start: start, invite: invite };
})(window);
