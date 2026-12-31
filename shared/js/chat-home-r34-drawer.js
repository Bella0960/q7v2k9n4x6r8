/* R34 chat-home drawer adapter.
 * Visual structure/CSS are generated from the signed handoff; all data wiring
 * below uses existing MAOMAO profile, cover, diary, music and moments stores.
 */
(function () {
  'use strict';

  var assets = window.CHAT_R34_DRAWER_ASSETS;
  var phone = document.querySelector('.phone-mockup');
  if (!assets || !phone || window.__maoR34DrawerMounted) return;
  window.__maoR34DrawerMounted = true;

  var HOST_STYLE = [
    ':host{position:absolute;inset:0;z-index:880;pointer-events:none;background:transparent!important;box-shadow:none!important;border:0!important;}',
    ':host::before,:host::after{content:none!important;background:none!important;}',
    ':host(.drawer-open),:host(.lyric-open){pointer-events:auto;}',
    '.drawer{pointer-events:auto;}',
    '.drawer-mask{pointer-events:none;}',
    ':host(.drawer-open) .drawer-mask{pointer-events:auto;}',
    '.drawer-wall .dw-photo{background-size:cover;background-position:center;}',
    '.r34-real-avatar{background-color:#dedede;background-size:cover;background-position:center;background-repeat:no-repeat;}',
    '.moment-photo{background-size:cover;background-position:center;}',
    '.r34-empty{padding:18px 2px 8px;font:11px/1.8 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#9a9a9a;}',
    '.r34-link-button{width:100%;border:0;background:transparent;text-align:left;color:inherit;font:inherit;cursor:pointer;padding:0;}',
    '.lyric-sheet{position:absolute;}',
    '#r34Overlay{z-index:900;}',
    ':host(.overlay-open){pointer-events:auto;}',
    '.r34-module-done{display:none;font:9px var(--mono,"Courier New",monospace);letter-spacing:1px;color:#888;min-height:38px;width:100%;text-align:right;padding:4px 0;background:transparent;border:0;}',
    '.drawer-editing .r34-module-done{display:block;}',
    '.r34-edit-space{min-height:44px;}',
    '@media (prefers-reduced-motion:reduce){.drawer,.drawer-mask{transition:none!important}}'
  ].join('\n');

  var host = document.createElement('div');
  host.className = 'mao-r34-drawer-host';
  host.setAttribute('aria-hidden', 'true');
  var shadow = host.attachShadow({ mode: 'open' });
  var style = document.createElement('style');
  style.textContent = assets.css + '\n' + HOST_STYLE;
  var wrap = document.createElement('div');
  wrap.innerHTML = assets.markup;
  wrap.querySelectorAll('*').forEach(function (node) {
    [...node.attributes].forEach(function (attr) {
      if (attr.name.toLowerCase().indexOf('on') === 0) node.removeAttribute(attr.name);
    });
  });
  shadow.append(style, wrap);
  phone.appendChild(host);

  var $ = function (id) { return shadow.getElementById(id); };
  var drawer = $('drawer');
  var mask = $('drawerMask');
  var edge = $('drawerEdge');
  var accountPop = $('accountPop');
  var lyricSheet = $('lyricSheet');
  var drawerScroll = shadow.querySelector('.drawer-scroll');
  var fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/*';
  fileInput.hidden = true;
  shadow.appendChild(fileInput);

  var overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.id = 'r34Overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  var overlayContent = document.createElement('div');
  overlayContent.className = 'overlay-content';
  overlayContent.id = 'overlayContent';
  overlay.appendChild(overlayContent);
  shadow.appendChild(overlay);

  var DIARY_KEY = 'maomao_diary_entries_v1';
  var COVER_KEY = 'chat_list_cover_v1';
  var PROFILE_KEY = 'myProfile';
  var MOMENTS_KEY = 'moments';
  var PLAYBACK_KEY = 'music_playback_state_v1';
  var LEGACY_MUSIC_KEY = 'music_state';
  var LYRICS_KEY = 'music_lyrics_v1';
  var OPEN_CLASS = 'drawer-open';
  var LYRIC_CLASS = 'lyric-open';
  var drag = null;
  var musicTimer = 0;

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) { return fallback; }
  }

  function profile() {
    if (window.PhoneStorage && typeof window.PhoneStorage.getMyProfile === 'function') {
      var p = window.PhoneStorage.getMyProfile();
      if (p && typeof p === 'object') return p.data && typeof p.data === 'object' ? p.data : p;
    }
    return readJSON(PROFILE_KEY, {}) || {};
  }

  function accountId() {
    var meta = document.querySelector('meta[name="mao-account-id"]');
    var scoped = window.__MAO_ACCOUNT_SCOPE__;
    if (meta && meta.content) return meta.content;
    if (scoped && scoped.accountId) return scoped.accountId;
    return 'local';
  }

  function openOverlay(html, focusSelector) {
    if (!overlay || !overlayContent) return;
    overlayContent.innerHTML = html;
    overlay.classList.add('active');
    host.classList.add('overlay-open');
    window.setTimeout(function () {
      var target = overlayContent.querySelector(focusSelector || 'input,textarea');
      if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
    }, 60);
  }

  function closeOverlay() {
    if (!overlay) return;
    overlay.classList.remove('active');
    host.classList.remove('overlay-open');
    if (overlay.contains(document.activeElement) && document.activeElement.blur) document.activeElement.blur();
  }

  function confirmOverlay(title, description, onConfirm) {
    openOverlay(
      '<div class="sysheader"><span>CONFIRM</span><span>ARCHIVE</span></div>' +
      '<p class="serif" style="font-size:14px;line-height:1.9">' + esc(title) + '</p>' +
      '<p class="sub">' + esc(description) + '</p>' +
      '<div class="actions"><button type="button" data-r34-cancel>[ 取消 ]</button>' +
      '<button type="button" class="primary" data-r34-confirm>[ 确认 ]</button></div>'
    );
    overlayContent.querySelector('[data-r34-cancel]').addEventListener('click', closeOverlay);
    overlayContent.querySelector('[data-r34-confirm]').addEventListener('click', function () {
      closeOverlay();
      onConfirm();
    });
  }

  function setText(id, text) {
    var el = $(id);
    if (el) el.textContent = text;
  }

  function setBackground(el, value) {
    if (!el) return;
    var url = '';
    if (/^(data:image\/|https?:\/\/|blob:|\/|\.\.?\/)/i.test(String(value || ''))) {
      url = 'url("' + String(value).replace(/"/g, '\\"') + '")';
    }
    el.style.backgroundImage = url;
  }

  function isRetiredDefaultAvatar(value) {
    var src = String(value || '');
    if (!src) return true;
    try {
      if (window.PhoneStorage && typeof window.PhoneStorage.isRetiredBuiltinAvatar === 'function') {
        return window.PhoneStorage.isRetiredBuiltinAvatar(src);
      }
    } catch (_) {}
    return /\/assets\/avatar-(?:bunny|cat|cat-dark)\.svg(?:[?#'")]|$)/i.test(src);
  }

  function setAvatar(el, value) {
    if (!el) return;
    el.replaceChildren();
    el.classList.add('r34-real-avatar');
    if (!isRetiredDefaultAvatar(value) && /^(data:image\/|https?:\/\/|blob:|\/|\.\.?\/)/i.test(String(value || ''))) {
      setBackground(el, value);
    } else {
      el.style.backgroundImage = 'none';
    }
  }

  function splitSignature(text) {
    var box = $('signatureWord');
    if (!box) return;
    var value = String(text || '').trim() || '未设置签名';
    box.replaceChildren();
    Array.from(value.slice(0, 8)).forEach(function (char, i) {
      var span = document.createElement('span');
      span.textContent = char;
      span.style.setProperty('--sig-i', String(i));
      box.appendChild(span);
    });
  }

  function renderAccount() {
    var p = profile();
    var name = p.nickname || '我';
    var handle = p.wechatId ? '@' + p.wechatId : 'ID:' + String(accountId()).slice(-8);
    setText('drawerName', name);
    setText('drawerHandle', handle);
    setAvatar($('drawerAvatar'), p.avatar || '');
    splitSignature(p.sign || '');

    if (accountPop) {
      accountPop.replaceChildren();
      var current = document.createElement('div');
      current.className = 'account-pop-item is-current';
      current.innerHTML = '<span class="mono">CURRENT</span><strong>' + esc(name) + '</strong>';
      var manage = document.createElement('button');
      manage.type = 'button';
      manage.className = 'account-pop-item';
      manage.textContent = '账号管理 / 切换';
      manage.addEventListener('click', function () {
        toggleAccountPop(false);
        openAccountWorkspace();
      });
      accountPop.append(current, manage);
    }
  }

  function toggleAccountPop(force) {
    if (!accountPop) return;
    var open = typeof force === 'boolean' ? force : !accountPop.classList.contains('open');
    accountPop.classList.toggle('open', open);
  }

  function openAccountWorkspace() {
    openOverlay(
      '<div class="sysheader"><span>ACCOUNT</span><span>SWITCH</span></div>' +
      '<iframe id="r34AccountFrame" title="账号管理" src="../../account/index.html" ' +
      'style="width:100%;height:min(62vh,520px);border:0;background:#fff;border-radius:14px"></iframe>' +
      '<div class="actions"><button type="button" data-r34-close>[ 完成 ]</button></div>'
    );
    overlayContent.querySelector('[data-r34-close]').addEventListener('click', function () {
      closeOverlay();
      renderAccount();
    });
  }

  function saveSignature(value) {
    var p = profile();
    p.sign = String(value || '').trim().slice(0, 8);
    p.updatedAt = new Date().toISOString();
    try {
      var saved;
      if (window.PhoneStorage && typeof window.PhoneStorage.saveMyProfile === 'function') {
        saved = window.PhoneStorage.saveMyProfile(p);
      } else {
        localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
        saved = localStorage.getItem(PROFILE_KEY) === JSON.stringify(p);
      }
      if (!saved) throw new Error('signature save not persisted');
      splitSignature(p.sign);
      document.dispatchEvent(new CustomEvent('maomao:profile-change', { detail: p }));
      return true;
    } catch (_) {
      window.alert('签名保存失败：存储空间不足或原资料异常，未保存。');
      return false;
    }
  }

  function editSignature() {
    var current = String(profile().sign || '').slice(0, 8);
    openOverlay(
      '<div class="sysheader"><span>SIGNATURE</span><span>EDIT</span></div>' +
      '<input id="r34SignatureInput" maxlength="8" value="' + esc(current) + '" placeholder="个性签名" aria-label="个性签名">' +
      '<div class="actions"><button type="button" data-r34-cancel>[ 取消 ]</button>' +
      '<button type="button" class="primary" data-r34-save>[ 保存 ]</button></div>',
      '#r34SignatureInput'
    );
    var input = overlayContent.querySelector('#r34SignatureInput');
    overlayContent.querySelector('[data-r34-cancel]').addEventListener('click', closeOverlay);
    overlayContent.querySelector('[data-r34-save]').addEventListener('click', function () {
      if (saveSignature(input.value)) closeOverlay();
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (saveSignature(input.value)) closeOverlay();
      }
    });
  }

  function compressCover(file, done) {
    var reader = new FileReader();
    reader.onload = function (event) {
      var img = new Image();
      img.onload = function () {
        var canvas = document.createElement('canvas');
        var scale = Math.min(1, 1080 / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        done(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.onerror = function () { done(''); };
      img.src = event.target.result;
    };
    reader.onerror = function () { done(''); };
    reader.readAsDataURL(file);
  }

  function applyCover(dataUrl) {
    setBackground($('drawerWallPhoto'), dataUrl);
    var coverBox = document.getElementById('coverBox');
    if (coverBox) {
      coverBox.style.backgroundImage = dataUrl ? 'url("' + dataUrl.replace(/"/g, '\\"') + '")' : '';
      var stage = coverBox.closest('.main-stage');
      if (stage) stage.toggleAttribute('data-has-cover', Boolean(dataUrl));
    }
  }

  function saveCover(dataUrl) {
    try {
      localStorage.setItem(COVER_KEY, dataUrl || '');
      localStorage.setItem('chat_list_cover_migrated_v1', '1');
      applyCover(dataUrl);
      window.dispatchEvent(new StorageEvent('storage', { key: COVER_KEY }));
    } catch (_) {
      window.alert('首页背景保存失败，请检查存储空间。');
    }
  }

  function renderCover() {
    var cover = '';
    try { cover = localStorage.getItem(COVER_KEY) || profile().cover || ''; } catch (_) {}
    applyCover(cover);
  }

  function formatTime(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function musicState() {
    var now = Date.now();
    var rich = readJSON(PLAYBACK_KEY, null);
    if (rich && rich.title && now - Number(rich.updatedAt || 0) < 60000) return rich;
    var legacy = readJSON(LEGACY_MUSIC_KEY, null);
    if (legacy) {
      return {
        title: '音乐',
        currentTime: legacy.time || 0,
        duration: 0,
        playing: !!legacy.playing,
        trackId: legacy.id || null
      };
    }
    return null;
  }

  function renderMusic() {
    var state = musicState();
    var name = $('drawerTrackName');
    var time = $('drawerTrackTime');
    var bar = $('drawerTrackBar');
    var lsName = $('lsTrackName');
    var lsTime = $('lsTime');
    var lsBar = $('lsBar');
    if (!state) {
      if (name) name.textContent = '暂无播放信息';
      if (time) time.textContent = '--:--';
      if (bar) bar.style.width = '0%';
      if (lsName) lsName.textContent = '音乐';
      if (lsTime) lsTime.textContent = '打开音乐应用查看真实曲目';
      if (lsBar) lsBar.style.width = '0%';
      var emptyPlay = $('lsPlay');
      if (emptyPlay) emptyPlay.textContent = '[ 播放 ]';
      renderLyrics(null);
      return;
    }
    var duration = Number(state.duration) || 0;
    var progress = duration ? Math.min(100, (Number(state.currentTime) || 0) / duration * 100) : 0;
    var label = state.title || '当前曲目';
    if (name) name.textContent = label;
    if (time) time.textContent = duration ? formatTime(state.currentTime) + ' / ' + formatTime(duration) : formatTime(state.currentTime);
    if (bar) bar.style.width = progress + '%';
    if (lsName) lsName.textContent = label;
    if (lsTime) lsTime.textContent = duration ? formatTime(state.currentTime) + ' / ' + formatTime(duration) : formatTime(state.currentTime);
    if (lsBar) lsBar.style.width = progress + '%';
    var playButton = $('lsPlay');
    if (playButton) playButton.textContent = state.playing ? '[ 暂停 ]' : '[ 播放 ]';
    renderLyrics(state);
  }

  function renderLyrics(state) {
    var box = $('lyricList');
    if (!box) return;
    box.replaceChildren();
    var lines = [];
    try {
      var map = readJSON(LYRICS_KEY, {});
      var saved = state && state.trackId ? map[state.trackId] : null;
      if (Array.isArray(saved)) lines = saved;
      else if (saved && Array.isArray(saved.lines)) lines = saved.lines;
    } catch (_) {}
    if (!lines.length) {
      var empty = document.createElement('div');
      empty.className = 'r34-empty';
      empty.textContent = '暂无已导入歌词。完整播放控制请进入音乐应用。';
      var open = document.createElement('button');
      open.type = 'button';
      open.className = 'q-row';
      open.innerHTML = '<span>打开音乐</span><span class="mono">MUSIC</span>';
      open.addEventListener('click', function () { window.location.href = '../../music/music.html'; });
      box.append(empty, open);
      return;
    }
    var times = null;
    try {
      var saved2 = state && state.trackId ? readJSON(LYRICS_KEY, {})[state.trackId] : null;
      times = saved2 && saved2.times;
    } catch (_) {}
    var active = -1;
    if (state && Array.isArray(times)) {
      for (var i = 0; i < times.length; i++) {
        if ((Number(times[i]) || 0) <= Number(state.currentTime || 0)) active = i;
      }
    }
    lines.forEach(function (line, i) {
      var row = document.createElement('div');
      var distance = active < 0 ? 99 : Math.abs(i - active);
      row.className = 'lyric-line' + (i === active ? ' on' : '');
      if (distance <= 3) row.dataset.distance = String(distance);
      row.textContent = String(line || '');
      if (active >= 0 && distance <= 3) {
        row.style.transform = 'scale(' + (i === active ? 1 : 0.92 + Math.max(0, 3 - distance) * 0.015) + ')';
        row.style.opacity = i === active ? '1' : String(Math.max(0.28, 0.72 - distance * 0.14));
      }
      box.appendChild(row);
    });
    if (active >= 0) {
      var activeRow = box.children[active];
      if (activeRow && activeRow.scrollIntoView) {
        activeRow.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
    syncLyricEffects();
  }

  function lyricEffect() {
    try {
      var mode = localStorage.getItem('v19.lyric.effect');
      return mode === 'fade' ? 'fade' : 'dust';
    } catch (_) { return 'dust'; }
  }

  function syncLyricEffects() {
    if (!shadow) return;
    shadow.querySelectorAll('.ls-effect [data-effect]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.effect === lyricEffect()));
    });
  }

  function setLyricEffect(mode) {
    if (mode !== 'dust' && mode !== 'fade') return;
    try { localStorage.setItem('v19.lyric.effect', mode); } catch (_) {}
    syncLyricEffects();
  }

  function sendMusicCommand(action) {
    var command = { action: action, at: Date.now(), nonce: Math.random().toString(36).slice(2) };
    try {
      localStorage.setItem('music_remote_command_v1', JSON.stringify(command));
      window.dispatchEvent(new CustomEvent('maomao:music-command', { detail: command }));
    } catch (_) {}
    if ('BroadcastChannel' in window) {
      try { new BroadcastChannel('maomao-music-control').postMessage(command); } catch (_) {}
    }
  }

  function diaryEntries() {
    var list = readJSON(DIARY_KEY, []);
    return Array.isArray(list) ? list : [];
  }

  function writeDiaryEntries(list) {
    localStorage.setItem(DIARY_KEY, JSON.stringify(list));
    window.dispatchEvent(new StorageEvent('storage', { key: DIARY_KEY }));
  }

  function memoItems() {
    return diaryEntries()
      .filter(function (e) {
        var deleted = e && e.meta && e.meta.chatDrawerDeleted === true;
        return !deleted && e && (e.noteType === '备忘' || (e.meta && e.meta.noteType === '备忘') || e.type === '备忘');
      })
      .sort(function (a, b) { return String(b.updatedAt || b.date || '').localeCompare(String(a.updatedAt || a.date || '')); })
      .slice(0, 30)
      .map(function (e) {
        var meta = e.meta && typeof e.meta === 'object' ? e.meta : {};
        return {
          id: String(e.id),
          text: String(e.title || e.body || '未命名备忘'),
          body: String(e.body || ''),
          done: meta.chatDrawerDone === true || e.chatDrawerDone === true,
          entry: e
        };
      });
  }

  function renderMemo() {
    var list = $('memoList');
    var archived = $('memoArchivedList');
    var archive = $('memoArchive');
    var count = $('memoCount');
    var archiveCount = $('memoArchiveCount');
    if (!list || !archived) return;
    var items = memoItems();
    var done = items.filter(function (m) { return m.done; });
    var active = items.filter(function (m) { return !m.done; });
    if (count) count.textContent = String(done.length).padStart(2, '0') + ' / ' + String(items.length).padStart(2, '0');
    if (archiveCount) archiveCount.textContent = String(done.length).padStart(2, '0');
    if (archive) archive.hidden = done.length === 0;
    list.replaceChildren();
    archived.replaceChildren();

    function row(item) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'memo-row' + (item.done ? ' done' : '');
      button.setAttribute('aria-pressed', String(item.done));
      var circle = document.createElement('span');
      circle.className = 'memo-circle';
      var textWrap = document.createElement('span');
      textWrap.className = 'memo-text';
      var ink = document.createElement('span');
      ink.className = 'memo-ink';
      ink.textContent = item.text;
      textWrap.appendChild(ink);
      button.append(circle, textWrap);
      var pressTimer = 0;
      var held = false;
      var startX = 0;
      var startY = 0;
      function stopPress() {
        if (pressTimer) window.clearTimeout(pressTimer);
        pressTimer = 0;
      }
      textWrap.addEventListener('pointerdown', function (event) {
        if (event.button !== 0 || host.classList.contains('drawer-editing')) return;
        held = false;
        startX = event.clientX;
        startY = event.clientY;
        stopPress();
        pressTimer = window.setTimeout(function () {
          held = true;
          editMemo(item);
        }, 510);
      });
      textWrap.addEventListener('pointermove', function (event) {
        if (Math.hypot(event.clientX - startX, event.clientY - startY) > 8) stopPress();
      });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (name) {
        textWrap.addEventListener(name, stopPress);
      });
      textWrap.addEventListener('contextmenu', function (event) { event.preventDefault(); });
      button.addEventListener('keydown', function (event) {
        if (event.key === 'F2') {
          event.preventDefault();
          editMemo(item);
        }
      });
      button.addEventListener('click', function () {
        if (held || host.classList.contains('drawer-editing')) {
          held = false;
          return;
        }
        toggleMemo(item.id, !item.done);
      });
      return button;
    }

    if (!active.length) {
      var empty = document.createElement('div');
      empty.className = 'r34-empty';
      empty.textContent = items.length ? '其余备忘已完成。' : '还没有备忘，点 [ + ] 记下一件事。';
      list.appendChild(empty);
    } else {
      active.forEach(function (item) { list.appendChild(row(item)); });
    }
    done.forEach(function (item) { archived.appendChild(row(item)); });
  }

  function toggleMemo(id, done) {
    var entries = diaryEntries();
    var target = entries.find(function (e) { return e && String(e.id) === id; });
    if (!target) return;
    if (!target.meta || typeof target.meta !== 'object') target.meta = {};
    target.meta.chatDrawerDone = done;
    target.updatedAt = new Date().toISOString();
    try {
      writeDiaryEntries(entries);
      renderMemo();
    } catch (_) { window.alert('备忘状态保存失败，请检查存储空间。'); }
  }

  function updateMemo(id, text) {
    var entries = diaryEntries();
    var target = entries.find(function (e) { return e && String(e.id) === id; });
    if (!target) return;
    var next = String(text || '').trim().slice(0, 80);
    if (!next) return;
    var oldTitle = String(target.title || '');
    target.title = next;
    if (!target.body || target.body === oldTitle) target.body = next;
    target.updatedAt = new Date().toISOString();
    writeDiaryEntries(entries);
    renderMemo();
  }

  function deleteMemoFromDrawer(id) {
    var entries = diaryEntries();
    var target = entries.find(function (e) { return e && String(e.id) === id; });
    if (!target) return;
    if (!target.meta || typeof target.meta !== 'object') target.meta = {};
    // 日记正文仍保留；这里只移除抽屉备忘索引，避免误删完整日记。
    target.meta.chatDrawerDeleted = true;
    target.meta.chatDrawerDeletedAt = new Date().toISOString();
    target.updatedAt = new Date().toISOString();
    writeDiaryEntries(entries);
    renderMemo();
  }

  function editMemo(item) {
    if (!item || !item.id) return;
    openOverlay(
      '<div class="sysheader"><span>MEMO</span><span>EDIT</span></div>' +
      '<input id="r34MemoInput" maxlength="80" value="' + esc(item.text) + '" aria-label="编辑备忘">' +
      '<div class="actions"><button type="button" class="r34-delete" data-r34-delete>[ 删除 ]</button>' +
      '<button type="button" data-r34-cancel>[ 取消 ]</button>' +
      '<button type="button" class="primary" data-r34-save>[ 保存 ]</button></div>',
      '#r34MemoInput'
    );
    var input = overlayContent.querySelector('#r34MemoInput');
    overlayContent.querySelector('[data-r34-cancel]').addEventListener('click', function () {
      closeOverlay();
      openDrawer();
    });
    overlayContent.querySelector('[data-r34-save]').addEventListener('click', function () {
      updateMemo(item.id, input.value);
      closeOverlay();
      openDrawer();
    });
    overlayContent.querySelector('[data-r34-delete]').addEventListener('click', function () {
      confirmOverlay('删除这条抽屉备忘？', '日记正文会保留，仅从首页抽屉移除。', function () {
        deleteMemoFromDrawer(item.id);
        openDrawer();
      });
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        updateMemo(item.id, input.value);
        closeOverlay();
        openDrawer();
      }
    });
  }

  function addMemo(text) {
    var entries = diaryEntries();
    var now = new Date();
    var date = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    entries.unshift({
      id: 'memo_' + now.getTime() + '_' + Math.random().toString(36).slice(2, 8),
      date: date,
      title: text.slice(0, 80),
      body: '',
      noteType: '备忘',
      meta: { noteType: '备忘', chatDrawerDone: false },
      createdAt: now.toISOString(),
      updatedAt: now.toISOString()
    });
    writeDiaryEntries(entries);
    renderMemo();
  }

  function momentName(item) {
    if (item.authorName || item.userName || item.name) return item.authorName || item.userName || item.name;
    if (item.isMe || item.authorId === 'me') return profile().nickname || '我';
    var characters = readJSON('ai_custom_characters', []);
    var id = String(item.authorId || item.roleId || item.characterId || '');
    var role = Array.isArray(characters) && characters.find(function (c) { return c && String(c.id) === id; });
    return role ? role.name : '朋友圈';
  }

  function renderMoments() {
    var box = host.querySelector('.drawer-moments');
    if (!box) return;
    var list = [];
    if (window.PhoneStorage && typeof window.PhoneStorage.getMoments === 'function') {
      var result = window.PhoneStorage.getMoments();
      list = Array.isArray(result) ? result : (result && Array.isArray(result.data) ? result.data : []);
    } else {
      list = readJSON(MOMENTS_KEY, []);
    }
    list = (Array.isArray(list) ? list : []).filter(function (m) { return m && (m.content || m.imageData || m.image); });
    var head = box.querySelector('.dm-head span:last-child');
    if (head) head.textContent = String(Math.min(list.length, 99)).padStart(2, '0');
    var old = box.querySelector('.moment-card,.r34-empty');
    if (old) old.remove();
    var item = list[0];
    if (!item) {
      var empty = document.createElement('button');
      empty.type = 'button';
      empty.className = 'r34-empty r34-link-button';
      empty.textContent = '暂无朋友圈，点击进入朋友圈。';
      empty.addEventListener('click', function () { window.location.href = '../v21/r21.html?page=moments'; });
      box.appendChild(empty);
      return;
    }
    var card = document.createElement('button');
    card.type = 'button';
    card.className = 'moment-card';
    var image = item.imageData || item.image || (Array.isArray(item.images) ? item.images[0] : '');
    card.innerHTML =
      '<span class="m-head"><span class="m-av"></span>' +
      '<span class="m-meta"><span class="serif"></span><span class="mono">LATEST MOMENT</span></span></span>' +
      '<span class="m-text"></span>' + (image ? '<span class="m-photo"><span class="r34-photo-date">MOMENT</span></span>' : '');
    card.querySelector('.serif').textContent = momentName(item);
    card.querySelector('.m-text').textContent = String(item.content || '');
    setAvatar(card.querySelector('.m-av'), item.avatar || '');
    if (image) setBackground(card.querySelector('.m-photo'), image);
    card.addEventListener('click', function () { window.location.href = '../v21/r21.html?page=moments'; });
    box.appendChild(card);
  }

  function openDrawer() {
    closeLyric(false);
    host.classList.add(OPEN_CLASS);
    phone.classList.add(OPEN_CLASS);
    host.setAttribute('aria-hidden', 'false');
    if (drawer) drawer.setAttribute('aria-hidden', 'false');
    renderAccount(); renderCover(); renderMusic(); renderMemo(); renderMoments();
    if (!musicTimer) musicTimer = window.setInterval(renderMusic, 1000);
  }

  function closeDrawer() {
    closeOverlay();
    if (moduleEditor && host.classList.contains('drawer-editing')) moduleEditor.finish();
    host.classList.remove(OPEN_CLASS);
    phone.classList.remove(OPEN_CLASS);
    host.setAttribute('aria-hidden', 'true');
    if (drawer) drawer.setAttribute('aria-hidden', 'true');
    toggleAccountPop(false);
    if (musicTimer) { window.clearInterval(musicTimer); musicTimer = 0; }
  }

  function openLyric() {
    renderMusic();
    host.classList.add(LYRIC_CLASS);
    phone.classList.add(LYRIC_CLASS);
    if (lyricSheet) lyricSheet.setAttribute('aria-hidden', 'false');
  }

  function closeLyric(closeDrawerToo) {
    host.classList.remove(LYRIC_CLASS);
    phone.classList.remove(LYRIC_CLASS);
    if (lyricSheet) lyricSheet.setAttribute('aria-hidden', 'true');
    if (closeDrawerToo !== false) openDrawer();
  }

  function isOpen() { return host.classList.contains(OPEN_CLASS); }

  function phonePoint(event) {
    var rect = phone.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top, width: rect.width };
  }

  var moduleEditor = null;

  function initModuleEditor() {
    if (!drawerScroll || moduleEditor) return;
    var orderKey = 'v19.r30.drawer.order';
    var hiddenKey = 'v19.r34.drawer.hidden';
    var labels = {
      'drawer-wall': '首页背景',
      'drawer-music': '音乐',
      'drawer-quick': '快捷功能',
      'drawer-memo': '备忘',
      'drawer-moments': '朋友圈'
    };
    var selectors = {
      'drawer-wall': '.r34-wall-module',
      'drawer-music': '.drawer-music',
      'drawer-quick': '.drawer-quick',
      'drawer-memo': '.drawer-memo',
      'drawer-moments': '.drawer-moments'
    };
    var modules = Object.keys(selectors).map(function (key) {
      var el = drawerScroll.querySelector(selectors[key]);
      if (!el) return null;
      el.classList.add('r30-module');
      el.dataset.module = key;
      return el;
    }).filter(Boolean);
    if (modules.length < 4) return;

    var done = document.createElement('button');
    done.type = 'button';
    done.className = 'r34-module-done';
    done.textContent = '[ DONE ]';
    drawerScroll.insertBefore(done, modules[0]);

    var editSpace = document.createElement('div');
    editSpace.className = 'r34-edit-space';
    drawerScroll.appendChild(editSpace);

    var restore = document.createElement('section');
    restore.className = 'r34-restore';
    drawerScroll.insertBefore(restore, editSpace);

    var footer = document.createElement('button');
    footer.type = 'button';
    footer.className = 'r34-footer';
    footer.textContent = 'Mao.';
    footer.setAttribute('aria-label', '管理抽屉组件');
    drawerScroll.insertBefore(footer, editSpace);

    var hidden = new Set();
    try {
      var savedHidden = JSON.parse(localStorage.getItem(hiddenKey) || '[]');
      if (Array.isArray(savedHidden)) hidden = new Set(savedHidden.filter(function (key) { return labels[key]; }));
    } catch (_) {}

    function orderedModules() {
      return Array.prototype.slice.call(drawerScroll.querySelectorAll(':scope > .r30-module'));
    }
    function refreshOrder() {
      orderedModules().forEach(function (el, i) {
        el.style.setProperty('--r30-order', String(55 + i * 45) + 'ms');
      });
    }
    function saveOrder() {
      try { localStorage.setItem(orderKey, JSON.stringify(orderedModules().map(function (el) { return el.dataset.module; }))); } catch (_) {}
    }
    function applyOrder() {
      var saved = null;
      try { saved = JSON.parse(localStorage.getItem(orderKey) || 'null'); } catch (_) {}
      if (!Array.isArray(saved)) return;
      var valid = saved.length >= 4 && new Set(saved).size === saved.length &&
        saved.every(function (key) { return modules.some(function (el) { return el.dataset.module === key; }); });
      if (!valid) return;
      saved.concat(modules.map(function (el) { return el.dataset.module; }).filter(function (key) { return saved.indexOf(key) === -1; }))
        .forEach(function (key) {
          var el = modules.find(function (node) { return node.dataset.module === key; });
          if (el) drawerScroll.insertBefore(el, editSpace);
        });
    }
    function renderHidden() {
      modules.forEach(function (el) { el.hidden = hidden.has(el.dataset.module); });
      restore.replaceChildren();
      restore.hidden = hidden.size === 0;
      if (!hidden.size) return;
      var title = document.createElement('div');
      title.className = 'r34-restore-title';
      title.textContent = 'HIDDEN / RESTORE';
      restore.appendChild(title);
      hidden.forEach(function (key) {
        var row = document.createElement('button');
        row.type = 'button';
        var label = document.createElement('span');
        label.textContent = labels[key] || key;
        var plus = document.createElement('span');
        plus.textContent = '[ + ]';
        row.append(label, plus);
        row.addEventListener('click', function () {
          hidden.delete(key);
          persistHidden();
        });
        restore.appendChild(row);
      });
    }
    function persistHidden() {
      try { localStorage.setItem(hiddenKey, JSON.stringify(Array.from(hidden))); } catch (_) {}
      renderHidden();
      refreshOrder();
    }
    modules.forEach(function (el) {
      var hide = document.createElement('button');
      hide.type = 'button';
      hide.className = 'r34-hide';
      hide.textContent = '[ − ]';
      hide.setAttribute('aria-label', '隐藏' + (labels[el.dataset.module] || el.dataset.module));
      hide.addEventListener('click', function (event) {
        event.stopPropagation();
        hidden.add(el.dataset.module);
        persistHidden();
      });
      el.appendChild(hide);
    });

    var gesture = null;
    var holdTimer = 0;
    var blockClickUntil = 0;
    function releaseDrag() {
      if (holdTimer) window.clearTimeout(holdTimer);
      holdTimer = 0;
      if (gesture && gesture.drag) {
        gesture.el.style.transform = '';
        gesture.el.classList.remove('r30-dragging');
        blockClickUntil = performance.now() + 420;
      }
      gesture = null;
    }
    function beginEdit() {
      host.classList.add('drawer-editing');
      phone.classList.add('drawer-editing');
      if (drawer) drawer.classList.add('drawer-editing');
      drawerScroll.classList.add('drawer-editing');
      refreshOrder();
    }
    function finishEdit() {
      releaseDrag();
      if (!host.classList.contains('drawer-editing')) return;
      host.classList.remove('drawer-editing');
      phone.classList.remove('drawer-editing');
      if (drawer) drawer.classList.remove('drawer-editing');
      drawerScroll.classList.remove('drawer-editing');
      saveOrder();
      refreshOrder();
    }
    function startDrag(g) {
      if (gesture !== g) return;
      beginEdit();
      g.drag = true;
      g.el.classList.add('r30-dragging');
      g.grab = g.y - g.el.getBoundingClientRect().top;
      blockClickUntil = Infinity;
    }
    function startHold(el, x, y) {
      releaseDrag();
      gesture = { el: el, x: x, y: y, drag: false, grab: 0 };
      if (host.classList.contains('drawer-editing')) startDrag(gesture);
      else holdTimer = window.setTimeout(function () { startDrag(gesture); }, 460);
    }
    function moveHold(x, y) {
      if (!gesture) return false;
      if (!gesture.drag) {
        if (Math.hypot(x - gesture.x, y - gesture.y) > 9) releaseDrag();
        return false;
      }
      var el = gesture.el;
      el.style.transform = '';
      var rect = el.getBoundingClientRect();
      var mid = y - gesture.grab + rect.height / 2;
      var siblings = orderedModules().filter(function (node) { return node !== el && !node.hidden; });
      var target = editSpace;
      for (var i = 0; i < siblings.length; i++) {
        var r = siblings[i].getBoundingClientRect();
        if (mid < r.top + r.height / 2) { target = siblings[i]; break; }
      }
      if (el.nextElementSibling !== target) drawerScroll.insertBefore(el, target);
      var box = drawerScroll.getBoundingClientRect();
      if (y > box.bottom - 32) drawerScroll.scrollTop += 12;
      else if (y < box.top + 32) drawerScroll.scrollTop -= 12;
      var top = el.getBoundingClientRect().top;
      el.style.transform = 'translateY(' + (y - gesture.grab - top) + 'px)';
      drawerScroll.insertBefore(restore, editSpace);
      drawerScroll.insertBefore(footer, editSpace);
      return true;
    }
    function moduleAt(target) { return target.closest ? target.closest('.r30-module') : null; }
    function holdTarget(target) {
      if (!target.closest || target.closest('.r34-hide,.r34-restore,.r34-footer,.r34-module-done')) return null;
      if (!host.classList.contains('drawer-editing') && target.closest('.memo-row,#memoForm,.memo-add,.memo-archive summary')) return null;
      return moduleAt(target);
    }

    done.addEventListener('click', finishEdit);
    footer.addEventListener('click', function () {
      if (host.classList.contains('drawer-editing')) finishEdit();
      else beginEdit();
    });
    drawerScroll.addEventListener('touchstart', function (event) {
      var el = holdTarget(event.target);
      if (!el || event.touches.length !== 1) return;
      var t = event.touches[0];
      startHold(el, t.clientX, t.clientY);
    }, { passive: true });
    drawerScroll.addEventListener('touchmove', function (event) {
      if (!gesture || event.touches.length !== 1) return;
      var t = event.touches[0];
      if (moveHold(t.clientX, t.clientY) && event.cancelable) event.preventDefault();
    }, { passive: false });
    drawerScroll.addEventListener('touchend', releaseDrag);
    drawerScroll.addEventListener('touchcancel', releaseDrag);
    drawerScroll.addEventListener('pointerdown', function (event) {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      var el = holdTarget(event.target);
      if (el) startHold(el, event.clientX, event.clientY);
    });
    window.addEventListener('pointermove', function (event) {
      if (event.pointerType === 'mouse' && moveHold(event.clientX, event.clientY) && event.cancelable) event.preventDefault();
    });
    window.addEventListener('pointerup', function (event) {
      if (event.pointerType === 'mouse') releaseDrag();
    });
    window.addEventListener('pointercancel', releaseDrag);
    drawerScroll.addEventListener('click', function (event) {
      if (!host.classList.contains('drawer-editing')) {
        if (moduleAt(event.target) && performance.now() < blockClickUntil) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (event.target === done || event.target.closest('.r34-hide,.r34-restore,.r34-footer')) return;
      event.preventDefault();
      event.stopPropagation();
      if (!moduleAt(event.target)) finishEdit();
    }, true);

    applyOrder();
    renderHidden();
    refreshOrder();
    moduleEditor = { begin: beginEdit, finish: finishEdit };
  }

  function bindGestures() {
    var edgeStart = null;
    phone.addEventListener('pointerdown', function (event) {
      if (!event.isPrimary || event.button !== 0 || isOpen()) return;
      var p = phonePoint(event);
      if (p.x <= Math.max(24, p.width * 0.08)) {
        edgeStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }
    }, true);

    phone.addEventListener('pointerup', function (event) {
      if (!edgeStart || event.pointerId !== edgeStart.id) return;
      var dx = event.clientX - edgeStart.x;
      var dy = event.clientY - edgeStart.y;
      edgeStart = null;
      if (dx > 52 && Math.abs(dx) > Math.abs(dy) * 1.2) openDrawer();
    }, true);

    if (mask) mask.addEventListener('click', function () {
      if (host.classList.contains('drawer-editing') && moduleEditor) moduleEditor.finish();
      else closeDrawer();
    });
    if (overlay) overlay.addEventListener('click', function (event) {
      if (event.target === overlay) closeOverlay();
    });
    if (drawer) {
      drawer.addEventListener('pointerdown', function (event) {
        if (!isOpen() || event.target.closest('button,input,textarea,summary,details')) return;
        drag = { x: event.clientX, y: event.clientY, active: false };
      });
      drawer.addEventListener('pointermove', function (event) {
        if (!drag) return;
        var dx = event.clientX - drag.x;
        var dy = event.clientY - drag.y;
        if (!drag.active && dx < -12 && Math.abs(dx) > Math.abs(dy)) drag.active = true;
        if (drag.active && event.cancelable) event.preventDefault();
      });
      drawer.addEventListener('pointerup', function (event) {
        if (drag && drag.active && event.clientX - drag.x < -52) closeDrawer();
        drag = null;
      });
      drawer.addEventListener('pointercancel', function () { drag = null; });
    }

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && isOpen()) closeDrawer();
    });
  }

  function bindControls() {
    var idBtn = $('drawerIdBtn');
    if (idBtn) {
      var avatarHold=null,avatarStart=null,avatarConsumed=false;
      function cancelAvatarHold(){if(avatarHold!==null)clearTimeout(avatarHold);avatarHold=null;avatarStart=null;}
      function openMaskManager(){var scope=window.__MAO_ACCOUNT_SCOPE__;if(!scope?.ready)return;avatarConsumed=true;cancelAvatarHold();location.href='r21.html?page=editRecord&fromRoot=me&manage=mask';}
      idBtn.addEventListener('pointerdown',function(e){if(!e.target.closest?.('#drawerAvatar')||e.button!==0)return;cancelAvatarHold();avatarConsumed=false;avatarStart={x:e.clientX,y:e.clientY};avatarHold=setTimeout(openMaskManager,520);});
      idBtn.addEventListener('pointermove',function(e){if(avatarStart&&Math.hypot(e.clientX-avatarStart.x,e.clientY-avatarStart.y)>10)cancelAvatarHold();});
      for(var eventName of ['pointerup','pointercancel','pointerleave'])idBtn.addEventListener(eventName,cancelAvatarHold);
      idBtn.addEventListener('contextmenu',function(e){if(e.target.closest?.('#drawerAvatar')){e.preventDefault();openMaskManager();}});
      idBtn.addEventListener('click',function(e){e.stopPropagation();if(avatarConsumed){e.preventDefault();return;}toggleAccountPop();});
    }
    var sig = shadow.querySelector('.drawer-signature');
    if (sig) sig.addEventListener('click', editSignature);
    document.addEventListener('pointerdown', function (event) {
      if (!accountPop || !accountPop.classList.contains('open')) return;
      if (event.composedPath && event.composedPath().indexOf(shadow) !== -1) return;
      toggleAccountPop(false);
    });

    var wall = shadow.querySelector('.drawer-wall');
    if (wall) wall.addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      if (file) compressCover(file, saveCover);
      fileInput.value = '';
    });

    var track = shadow.querySelector('.track-row');
    if (track) track.addEventListener('click', openLyric);
    var lsClose = shadow.querySelector('.ls-close');
    if (lsClose) lsClose.addEventListener('click', function () { closeLyric(true); });
    var lsPlay = $('lsPlay');
    if (lsPlay) lsPlay.addEventListener('click', function () { sendMusicCommand('toggle'); });
    shadow.querySelectorAll('.ls-controls .ls-btn').forEach(function (button) {
      var text = button.textContent || '';
      if (button.id === 'lsPlay') return;
      if (text.indexOf('上一首') !== -1) button.addEventListener('click', function () { sendMusicCommand('prev'); });
      if (text.indexOf('下一首') !== -1) button.addEventListener('click', function () { sendMusicCommand('next'); });
    });
    shadow.querySelectorAll('.ls-effect [data-effect]').forEach(function (button) {
      button.addEventListener('click', function () { setLyricEffect(button.dataset.effect); });
    });
    syncLyricEffects();

    var addMemo = shadow.querySelector('.memo-add');
    var form = $('memoForm');
    var input = $('memoInput');
    if (addMemo && form && input) {
      addMemo.addEventListener('click', function () {
        form.hidden = !form.hidden;
        if (!form.hidden) window.setTimeout(function () { input.focus(); }, 30);
      });
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        var value = input.value.trim();
        if (!value) return;
        addMemo(value);
        input.value = '';
        form.hidden = true;
      });
    }

    var quickNew = shadow.querySelector('.drawer-quick .q-row:nth-child(1)');
    if (quickNew) quickNew.addEventListener('click', function () {
      var btn = document.getElementById('silverGroupEntryBtn') || document.getElementById('wechatGroupEntryBtn');
      if (btn) btn.click();
      else window.location.href = '../v21/r21.html?page=contacts';
    });
    var quickScan = shadow.querySelector('.drawer-quick .q-row:nth-child(2)');
    if (quickScan) quickScan.addEventListener('click', function () { window.location.href = '../contacts/scan-friend.html'; });
    var quickAdd = shadow.querySelector('.drawer-quick .q-row:nth-child(3)');
    if (quickAdd) quickAdd.addEventListener('click', function () { window.location.href = '../v21/r21.html?page=contacts&add=1'; });

    shadow.querySelectorAll('.moment-card').forEach(function (card) {
      card.addEventListener('click', function () { window.location.href = '../v21/r21.html?page=moments'; });
    });

    window.addEventListener('storage', function (event) {
      if (!isOpen()) return;
      if ([PROFILE_KEY, COVER_KEY, DIARY_KEY, MOMENTS_KEY, PLAYBACK_KEY].indexOf(event.key) !== -1) {
        renderAccount(); renderCover(); renderMemo(); renderMoments(); renderMusic();
      }
    });
  }

  initModuleEditor();
  bindGestures();
  bindControls();
  renderAccount();
  renderCover();
  renderMemo();
  renderMoments();

  window.MAOMAOHomeDrawer = {
    open: openDrawer,
    close: closeDrawer,
    toggle: function () { isOpen() ? closeDrawer() : openDrawer(); },
    refresh: function () { renderAccount(); renderCover(); renderMemo(); renderMoments(); renderMusic(); }
  };

  // A small unobtrusive entry is only exposed if the current home header does
  // not already provide a menu/avatar control. R34's edge gesture remains primary.
  if (!document.querySelector('[data-mao-home-drawer-entry]')) {
    var existing = document.querySelector('.chat-header .avatar, .chat-header .user-avatar, .top-bar .avatar, header .avatar');
    if (existing) {
      existing.setAttribute('data-mao-home-drawer-entry', '1');
      existing.style.cursor = 'pointer';
      existing.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        openDrawer();
      }, true);
    }
  }
})();
