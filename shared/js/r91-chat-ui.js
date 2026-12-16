
(function (global, document) {
  'use strict';
  var r91Routes = ['/chat/chat/chat.html', '/chat/chat/chat-detail.html', '/chat/contacts/contacts.html', '/chat/moments/moments.html', '/chat/moments/my-moments.html', '/profile/profile.html'];
  var route = global.location && global.location.pathname;
  if (r91Routes.indexOf(route) === -1) return;
  if (global.__MAOMAO_R91_CHAT_UI__) return;
  global.__MAOMAO_R91_CHAT_UI__ = true;

  var currentScript = document.currentScript;
  var scriptUrl = currentScript && currentScript.src ? currentScript.src : new URL('r91-chat-ui.js', document.baseURI).href;
  var parentRev = '';
  try { parentRev = new URL(scriptUrl).searchParams.get('mao_rev') || ''; } catch (_) { parentRev = ''; }
  var flowerUrl = new URL('../../assets/mao-soft/round02/flower-white.svg', scriptUrl).href;
  var starUrl = new URL('../../assets/mao-soft/round02/star-white.svg', scriptUrl).href;
  var videoUrl = new URL('../../assets/mao-soft/round02/moon-white.svg', scriptUrl).href;
  var cssObj = new URL('../css/r91-chat-ui.css?v=20261206delivery037', scriptUrl);
  if (parentRev && !cssObj.searchParams.has('mao_rev')) cssObj.searchParams.set('mao_rev', parentRev);
  var cssUrl = cssObj.href;

  function addStyles() {
    var existing = document.querySelector('link[data-r91-chat-ui-css]');
    if (existing) {
      // The document may already contain the stylesheet asynchronously. If a
      // previous load failed, recover without duplicating the link.
      if (existing.dataset.r91Delivery037Retry === '1') return;
      existing.addEventListener('error', function () {
        existing.dataset.r91Delivery037Retry = '1';
        existing.href = cssUrl;
        existing.media = 'all';
      }, { once: true });
      return;
    }
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = cssUrl;
    link.setAttribute('data-r91-chat-ui-css', '1');
    document.head.appendChild(link);
  }

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn, { once: true });
    else fn();
  }

  function haptic(ms) {
    try {
      if (global.navigator && typeof global.navigator.vibrate === 'function') global.navigator.vibrate(ms || 7);
    } catch (error) {}
  }

  function safeGet(key) {
    try { return global.localStorage.getItem(key); } catch (error) { return null; }
  }

  // Read all affected keys before writing. Roll back only our own changes.
  function saveRowSettings(changes) {
    var written = [];
    try {
      var storage = global.localStorage;
      var before = changes.map(function (entry) { return storage.getItem(entry[0]); });
      changes.forEach(function (entry, index) {
        if (before[index] === entry[1]) return;
        storage.setItem(entry[0], entry[1]);
        written.push(index);
        if (storage.getItem(entry[0]) !== entry[1]) throw new Error('readback');
      });
      return true;
    } catch (error) {
      written.reverse().forEach(function (index) {
        try {
          var entry = changes[index];
          if (storage.getItem(entry[0]) !== entry[1]) return;
          if (before[index] === null) storage.removeItem(entry[0]);
          else storage.setItem(entry[0], before[index]);
        } catch (rollbackError) { /* The caller reports failure even if recovery fails. */ }
      });
      return false;
    }
  }

  function safeJson(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      if (!raw) return fallback;
      var value = JSON.parse(raw);
      return value == null ? fallback : value;
    } catch (error) { return fallback; }
  }

  function toast(message) {
    var existing = document.querySelector('.r91-toast');
    if (!existing) {
      existing = document.createElement('div');
      existing.className = 'r91-toast';
      existing.setAttribute('role', 'status');
      existing.style.cssText = 'position:fixed;left:50%;bottom:calc(88px + env(safe-area-inset-bottom,0px));transform:translate(-50%,8px);z-index:9999;padding:9px 14px;border-radius:18px;background:rgba(55,55,53,.88);color:#fff;font-size:11px;opacity:0;pointer-events:none;transition:opacity .18s ease,transform .18s ease;white-space:nowrap;max-width:86vw;overflow:hidden;text-overflow:ellipsis';
      document.body.appendChild(existing);
    }
    existing.textContent = message;
    existing.style.opacity = '1';
    existing.style.transform = 'translate(-50%,0)';
    clearTimeout(existing._r91Timer);
    existing._r91Timer = setTimeout(function () {
      existing.style.opacity = '0';
      existing.style.transform = 'translate(-50%,8px)';
    }, 1800);
  }

  function initCoverPlaceholders() {
    var mainStage = document.querySelector('.main-stage');
    var coverBox = document.getElementById('coverBox');
    if (mainStage && coverBox) {
      function syncChatCover() {
        var inlineImage = String(coverBox.style.backgroundImage || '');
        var hasImage = /url\(/i.test(inlineImage) && !/gradient/i.test(inlineImage);
        mainStage.classList.toggle('r91-empty-cover', !hasImage);
      }
      syncChatCover();
      try {
        new MutationObserver(syncChatCover).observe(coverBox, { attributes: true, attributeFilter: ['style'] });
      } catch (error) {}
    }

    var profileCover = document.querySelector('.profile-cover');
    if (profileCover) {
      function syncProfileCover() {
        var hasImage = /url\(/i.test(String(profileCover.style.backgroundImage || '')) || !!profileCover.querySelector('img');
        profileCover.classList.toggle('r91-empty-cover', !hasImage);
      }
      syncProfileCover();
      try { new MutationObserver(syncProfileCover).observe(profileCover, { attributes: true, attributeFilter: ['style'], childList: true, subtree: true }); } catch (error) {}
    }

    var momentsCover = document.querySelector('.cover-block');
    if (momentsCover) {
      function syncMomentsCover() {
        var hasImage = /url\(/i.test(String(momentsCover.style.backgroundImage || '')) || !!momentsCover.querySelector('img');
        momentsCover.classList.toggle('r91-empty-cover', !hasImage);
      }
      syncMomentsCover();
      try { new MutationObserver(syncMomentsCover).observe(momentsCover, { attributes: true, attributeFilter: ['style'], childList: true, subtree: true }); } catch (error) {}
    }

    var wallpaper = document.querySelector('.page-wallpaper');
    if (wallpaper) {
      wallpaper.classList.add('r91-clear-wallpaper');
      var wallpaperImg = wallpaper.querySelector('img');
      function syncWallpaper() {
        var hasImage = !!(wallpaperImg && wallpaperImg.getAttribute('src') && wallpaperImg.getAttribute('src') !== '');
        wallpaper.classList.toggle('r91-empty-wallpaper', !hasImage);
      }
      syncWallpaper();
      if (wallpaperImg) {
        try { new MutationObserver(syncWallpaper).observe(wallpaperImg, { attributes: true, attributeFilter: ['src', 'style'] }); } catch (error) {}
      }
    }
  }

  // V19: no illustrated default avatars, including cached former built-in rabbit.
  // Only display nodes are normalized; uploaded images, pair avatars and stored profiles are untouched.
  function isRetiredBuiltinAvatar(src) {
    src=String(src||'').trim();
    if(/^data:image\/svg\+xml[;,]/i.test(src)){
      var a=2166136261,b=0;
      for(var i=0;i<src.length;i++){var c=src.charCodeAt(i);a=Math.imul(a^c,16777619)>>>0;b=(Math.imul(b,31)+c)>>>0;}
      return ["855:575332027:3708955492","1271:2464494304:2778812715","1271:3050287874:3216348523"].includes(src.length+':'+a+':'+b);
    }
    try { var url=new URL(src,document.baseURI);return url.origin===new URL(document.baseURI).origin && /\/assets\/avatar-(?:bunny|cat|cat-dark)\.svg$/i.test(url.pathname); }
    catch (_) { return false; }
  }
  function isRetiredRabbit(img) {return isRetiredBuiltinAvatar(img.getAttribute('src'));}
  function replaceDefaultAvatar(element) {
    if (!element) return;
    if (element.classList.contains('group-avatar')) {
      Array.prototype.forEach.call(element.querySelectorAll('img'),function(img){if(isRetiredRabbit(img)){var tile=document.createElement('span');tile.className='archive-gray-group-tile';tile.setAttribute('aria-hidden','true');img.replaceWith(tile);}});
      Array.prototype.forEach.call(element.querySelectorAll('svg'),function(icon){var tile=document.createElement('span');tile.className='archive-gray-group-tile';tile.setAttribute('aria-hidden','true');icon.replaceWith(tile);});
      if(!element.children.length&&!element.classList.contains('archive-gray-avatar')){element.replaceChildren();element.classList.add('archive-gray-avatar');}
      return;
    }
    var images=Array.from(element.querySelectorAll('img'));
    images.filter(isRetiredRabbit).forEach(function(img){img.remove();});
    var realImage=element.querySelector('img');
    var background = String(element.style && element.style.backgroundImage || '');
    if (/avatar-(?:bunny|cat|cat-dark)\.svg(?:[?#'")]|$)/i.test(background) || isRetiredBuiltinAvatar(background.replace(/^url\(["']?|["']?\)$/g,''))) { element.style.backgroundImage='none'; background=''; }
    element.classList.remove('r91-bunny-avatar');
    delete element.dataset.r91Bunny;
    if (realImage || (background && background !== 'none' && /url\(/i.test(background))) {
      element.classList.remove('archive-gray-avatar');
      return;
    }
    if(element.children.length || element.textContent.trim())element.replaceChildren();
    element.classList.add('archive-gray-avatar');
  }

  function applyGrayAvatars(root) {
    root = root || document;
    var selector = '.chat-avatar,.msg-avatar,.chat-header-avatar,.contact-avatar,.profile-avatar,.avatar-circle,.cover-avatar-left,.moment-avatar,#profileAvatar,#avatarBox';
    var elements = [];
    if (root.matches && root.matches(selector)) elements.push(root);
    Array.prototype.forEach.call(root.querySelectorAll(selector), function (element) { elements.push(element); });
    elements.forEach(replaceDefaultAvatar);
  }

  function removeRedundantContactCopy(root) {
    var phrase = '把重要的人放进自己的分组';
    root = root || document;
    function removeFrom(element) {
      if (!element) return;
      if (element.nodeType === 1 && element.matches && element.matches('p,small,span,div') &&
          element.children.length === 0 && String(element.textContent || '').trim() === phrase) {
        element.remove();
        return;
      }
      Array.prototype.forEach.call(element.querySelectorAll ? element.querySelectorAll('p,small,span,div') : [], function (item) {
        if (item.children.length === 0 && String(item.textContent || '').trim() === phrase) item.remove();
      });
    }
    removeFrom(root);
  }

  function initChatDetail() {
    var videoButton = document.getElementById('btn-header-video');
    if (videoButton && !videoButton.querySelector('.r91-header-icon')) {
      var videoIcon = document.createElement('img');
      videoIcon.src = starUrl;
      videoIcon.alt = '';
      videoIcon.setAttribute('aria-hidden', 'true');
      videoIcon.className = 'r91-header-icon';
      videoButton.replaceChildren(videoIcon);
      videoButton.setAttribute('aria-label', '视频通话');
      videoButton.title = '视频通话';
    }

    var videoAction = document.querySelector('.plus-item[data-feat="video"] .plus-icon-circle');
    if (videoAction && !videoAction.querySelector('.r91-video-icon')) {
      var menuVideoIcon = document.createElement('img');
      menuVideoIcon.src = videoUrl;
      menuVideoIcon.alt = '';
      menuVideoIcon.setAttribute('aria-hidden', 'true');
      menuVideoIcon.className = 'r91-video-icon';
      videoAction.replaceChildren(menuVideoIcon);
    }

    var imageAction = document.querySelector('.plus-item[data-feat="img"] .plus-icon-circle');
    if (imageAction && !imageAction.querySelector('.r91-photo-icon')) {
      var photoIcon = document.createElement('img');
      photoIcon.src = flowerUrl;
      photoIcon.alt = '';
      photoIcon.setAttribute('aria-hidden', 'true');
      photoIcon.className = 'r91-photo-icon';
      imageAction.replaceChildren(photoIcon);
    }
  }

  function hiddenGroupIds() {
    var values = safeJson('hidden_chat_group_ids', []);
    return Array.isArray(values) ? values.map(String) : [];
  }

  function hideChat(key, id) {
    try {
      var raw = global.localStorage.getItem(key);
      var values = raw === null ? [] : JSON.parse(raw);
      if (!Array.isArray(values)) return false;
      if (values.map(String).indexOf(String(id)) !== -1) return true;
      values.push(String(id));
      return saveRowSettings([[key, JSON.stringify(values)]]);
    } catch (error) { return false; }
  }

  function addHiddenRoleId(id) {
    return hideChat('hidden_chat_dialog_ids', id);
  }

  function actionButton(action, label, icon) {
    if (document.body.classList.contains('archive-v19-root')) {
      var names={pin:label==='取消置顶'?'UNPIN':'PIN',mute:label==='取消免打扰'?'UNMUTE':'MUTE',unread:label==='取消未读'?'READ':'UNREAD',delete:'DELETE'};
      return '<button type="button"'+(action==='delete'?' class="r91-delete-action"':'')+' data-r91-action="'+action+'" aria-label="'+label+'">[ '+names[action]+' ]</button>';
    }
    return '<button type="button"' + (action === 'delete' ? ' class="r91-delete-action"' : '') + ' data-r91-action="' + action + '">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true">' + icon + '</svg><span>' + label + '</span></button>';
  }

  function initChatListSwipe() {
    var container = document.getElementById('chatListContainer');
    if (!container || container.dataset.r91SwipeInit === '1') return;
    container.dataset.r91SwipeInit = '1';
    var activeId = null;

    function closeRow(row) {
      if (!row) return;
      row.classList.remove('revealed', 'r91-dragging');
      var card = row.querySelector('.chat-slim-card');
      if (card) card.style.transform = '';
      if (activeId === row.dataset.r91Id) activeId = null;
    }

    function closeOtherRows(row) {
      var rowWasOpen = !!(row && row.classList.contains('revealed'));
      Array.prototype.forEach.call(container.querySelectorAll('.r91-chat-row.revealed'), function (other) {
        if (other !== row) closeRow(other);
      });
      activeId = row && rowWasOpen ? String(row.dataset.r91Id || '') : null;
    }

    function closeAllRows() {
      pointer = null;
      activeId = null;
      Array.prototype.forEach.call(container.querySelectorAll('.r91-chat-row'), function (row) {
        row.classList.remove('revealed', 'r91-dragging');
        var card = row.querySelector('.chat-slim-card');
        if (card) card.style.transform = '';
      });
    }

    global.addEventListener('maomao:chat-list-close-actions', closeAllRows);
    global.addEventListener('pagehide', closeAllRows);
    global.addEventListener('blur', closeAllRows);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') closeAllRows();
    });
    var scrollHost = container.closest('.main-stage') || container;
    scrollHost.addEventListener('scroll', closeAllRows, { passive: true });

    function decorate() {
      var restoredId = activeId;
      var hidden, mutedGroups;
      Array.prototype.forEach.call(container.querySelectorAll('.chat-slim-card'), function (card) {
        if (card.closest('.r91-chat-row')) return;
        var id = card.getAttribute('data-id') || card.getAttribute('data-gid');
        if (!id) return;
        var isGroup = card.classList.contains('chat-group-card') || !!card.getAttribute('data-gid');
        if (isGroup && !hidden) {
          hidden = new Set(hiddenGroupIds());
          mutedGroups = new Set();
          var groups = safeJson('phone_groups', []);
          if (Array.isArray(groups)) groups.forEach(function (group) {
            if (group && group.preferences && group.preferences.muted === true) mutedGroups.add(String(group.id));
          });
        }
        if (isGroup && hidden.has(id)) {
          card.remove();
          return;
        }
        var pinnedRole = safeGet('chat_pin_' + id) === 'true';
        var unreadRole = safeGet('r91_unread_' + id) === '1';
        var mutedRole = safeGet('chat_mute_' + id) === 'true' || (isGroup && mutedGroups.has(id));
        var row = document.createElement('div');
        row.className = 'r91-chat-row';
        row.dataset.r91Id = String(id);
        row.dataset.r91Type = isGroup ? 'group' : 'role';
        if (restoredId === String(id)) row.classList.add('revealed');
        var actions = document.createElement('div');
        actions.className = 'r91-chat-actions';
        var archiveSwipe = document.body.classList.contains('archive-v19-root');
        actions.innerHTML =
          actionButton('pin', pinnedRole ? '取消置顶' : '置顶', '<path d="M8 4h8l-1 6 3 3v2H6v-2l3-3-1-6Z"/><path d="M12 15v6"/>') +
          actionButton('unread', unreadRole ? '取消未读' : '未读', '<path d="M4 5h16v12H7l-3 3V5Z"/><path d="M8 9h8M8 13h5"/>') +
          // R34 定稿会话侧滑仅保留 PIN / READ / DELETE。免打扰仍可在设置中管理。
          (archiveSwipe ? '' : actionButton('mute', (mutedRole) ? '取消免打扰' : '免打扰', '<path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z"/><path d="m9 21 6 0"/>')) +
          actionButton('delete', '删除', '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3"/>');
        var parent = card.parentNode;
        parent.insertBefore(row, card);
        row.appendChild(actions);
        row.appendChild(card);
        if(document.body.classList.contains('archive-v19-root')){
          row.classList.add('archive-v19-swipe');
          var ordered=['pin','unread','delete'];
          ordered.forEach(function(kind){var control=actions.querySelector('[data-r91-action="'+kind+'"]');if(control)actions.appendChild(control);});
          var unreadControl=actions.querySelector('[data-r91-action="unread"]');
          if(unreadControl&&card.querySelector('.group-unread-dot,.r91-unread-badge'))unreadControl.textContent='[ READ ]';
          var title=card.querySelector('.chat-name');
          if(title&&pinnedRole){var pinned=document.createElement('span');pinned.className='archive-pinned';pinned.textContent='[ PINNED ]';title.appendChild(pinned);}
        }
        if (unreadRole) addUnreadBadge(card);
        if (mutedRole) addMutedBadge(card);
      });
    }

    function addUnreadBadge(card) {
      if (card.querySelector('.r91-unread-badge,.group-unread-dot')) return;
      var title = card.querySelector('.chat-time') || card.querySelector('.chat-name,.chat-title,.chat-slim-name,strong,.contact-name');
      if (!title) title = card;
      var badge = document.createElement('span');
      badge.className = 'r91-unread-badge';
      badge.setAttribute('aria-label', '未读');
      title.appendChild(badge);
    }

    function addMutedBadge(card) {
      if (card.querySelector('.r91-muted-badge')) return;
      var title = card.querySelector('.chat-name,.chat-title,.chat-slim-name,strong,.contact-name');
      if (!title) return;
      var badge = document.createElement('span');
      badge.className = 'r91-muted-badge';
      badge.textContent = '免打扰';
      title.appendChild(badge);
    }

    var pointer = null;
    var suppressClick = null;

    function findRowById(id) {
      var rows = container.querySelectorAll('.r91-chat-row');
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].dataset.r91Id === id) return rows[i];
      }
      return null;
    }

    container.addEventListener('pointerdown', function (event) {
      if (!event.isPrimary || event.button !== 0) return;
      // A new deliberate interaction is not the trailing click of an old swipe.
      suppressClick = null;
      Array.prototype.forEach.call(container.querySelectorAll('[data-r91-just-swiped]'), function(row) {
        delete row.dataset.r91JustSwiped;
      });
      if (event.target.closest('[data-r91-action]')) return;
      var row = event.target.closest('.r91-chat-row');
      if (!row) return;
      closeOtherRows(row);
      pointer = { id: String(row.dataset.r91Id || ''), pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    }, true);

    // Listen on the document so release outside the list and replacement of
    // a row during a gesture cannot leave a detached drag active.
    document.addEventListener('pointermove', function (event) {
      if (!pointer || event.pointerId !== pointer.pointerId) return;
      var dx = event.clientX - pointer.x;
      var dy = event.clientY - pointer.y;
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      var row = findRowById(pointer.id);
      if (!row) { pointer = null; return; }
      pointer.moved = true;
      row.classList.add('r91-dragging');
      var width = parseFloat(getComputedStyle(row).getPropertyValue('--r91-actions-width')) || 248;
      if (dx < 0) {
        row.querySelector('.chat-slim-card').style.transform = 'translateX(' + Math.max(-width, dx) + 'px)';
      } else if (row.classList.contains('revealed')) {
        row.querySelector('.chat-slim-card').style.transform = 'translateX(' + Math.min(0, -width + dx) + 'px)';
      }
      if (event.cancelable) event.preventDefault();
    }, { capture: true, passive: false });

    function finishPointer(event) {
      if (!pointer || event.pointerId !== pointer.pointerId) return;
      var gesture = pointer;
      pointer = null;
      var row = findRowById(gesture.id);
      if (!row) return;
      if (event.type === 'pointercancel') {
        closeRow(row);
        return;
      }
      var dx = event.clientX - gesture.x;
      // A short horizontal drag also generates a click on desktop and some WebViews.
      row.classList.remove('r91-dragging');
      if (gesture.moved) {
        row.dataset.r91JustSwiped = '1';
        suppressClick = { id: gesture.id, until: Date.now() + 400 };
        setTimeout(function () { delete row.dataset.r91JustSwiped; }, 350);
      }
      if (gesture.moved && dx < -58) { row.classList.add('revealed'); activeId = gesture.id; }
      else if (gesture.moved && dx > 48) closeRow(row);
      else if (gesture.moved && Math.abs(dx) > 10) {
        if (dx < 0) { row.classList.add('revealed'); activeId = gesture.id; }
      }
      var card = row.querySelector('.chat-slim-card');
      if (card) card.style.transform = '';
    }
    document.addEventListener('pointerup', finishPointer, true);
    document.addEventListener('pointercancel', finishPointer, true);

    container.addEventListener('click', function (event) {
      var clickedRow = event.target.closest('.r91-chat-row');
      if (suppressClick && Date.now() <= suppressClick.until &&
          !event.target.closest('[data-r91-action]') &&
          (!clickedRow || clickedRow.dataset.r91Id === suppressClick.id)) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        suppressClick = null;
        return;
      }
      suppressClick = null;
      if (!event.target.closest('[data-r91-action]') &&
          !event.target.closest('.r91-chat-row.revealed') &&
          !event.target.closest('.r91-chat-row.r91-dragging')) {
        closeAllRows();
      }
      var action = event.target.closest('[data-r91-action]');
      if (action) {
        event.preventDefault();
        event.stopPropagation();
        var row = action.closest('.r91-chat-row');
        if (!row) return;
        var id = String(row.dataset.r91Id || '');
        var type = row.dataset.r91Type;
        var kind = action.dataset.r91Action;
        activeId = null;
        haptic(7);
        if (kind === 'pin') {
          var key = 'chat_pin_' + id;
          var next = safeGet(key) !== 'true';
          if (!saveRowSettings([[key, next ? 'true' : 'false']])) { toast('置顶保存失败，请重试'); activeId = id; return; }
          if(document.body.classList.contains('archive-v19-root'))action.textContent=next?'[ UNPIN ]':'[ PIN ]';else action.innerHTML = action.innerHTML.replace(next ? '置顶' : '取消置顶', next ? '取消置顶' : '置顶');
          if (typeof global.renderChatList === 'function') global.renderChatList();
          else if (next) container.insertBefore(row, container.firstElementChild);
          toast(next ? '已置顶' : '已取消置顶');
        } else if (kind === 'unread') {
          var unread = !(safeGet('r91_unread_' + id) === '1' || (document.body.classList.contains('archive-v19-root') && row.querySelector('.group-unread-dot')));
          var readPointer = unread ? '0' : String(Date.now());
          var changes = [['r91_unread_' + id, unread ? '1' : '0'], ['chat_lastread_' + id, readPointer]];
          if (type === 'group') changes.push(['chat_group_read_' + id, readPointer]);
          if (!saveRowSettings(changes)) { toast('未读状态保存失败，请重试'); activeId = id; return; }
          if (typeof global.renderChatList === 'function') global.renderChatList();
          else if (unread) addUnreadBadge(row.querySelector('.chat-slim-card'));
          else {
            var badge = row.querySelector('.r91-unread-badge');
            if (badge) badge.remove();
          }
          if(document.body.classList.contains('archive-v19-root'))action.textContent=unread?'[ READ ]':'[ UNREAD ]';else action.innerHTML = action.innerHTML.replace(unread ? '未读' : '取消未读', unread ? '取消未读' : '未读');
          toast(unread ? '已标记未读' : '已取消未读');
        } else if (kind === 'mute') {
          var muted = safeGet('chat_mute_' + id) !== 'true';
          var muteChanges = [];
          if (type === 'group') {
            var rawGroups = safeGet('phone_groups');
            var groups;
            try { groups = rawGroups ? JSON.parse(rawGroups) : []; } catch (error) { toast('群聊资料无法读取，未修改设置'); activeId = id; return; }
            if (!Array.isArray(groups)) { toast('群聊资料格式异常，未修改设置'); activeId = id; return; }
            var targetGroup = groups.find(function (group) { return group && String(group.id) === id; });
            if (!targetGroup) { toast('找不到这个群聊，未修改设置'); activeId = id; return; }
            if (targetGroup.preferences != null && (typeof targetGroup.preferences !== 'object' || Array.isArray(targetGroup.preferences))) {
              toast('群聊设置格式异常，未修改设置'); activeId = id; return;
            }
            targetGroup.preferences = targetGroup.preferences || {};
            muted = muted && targetGroup.preferences.muted !== true;
            targetGroup.preferences.muted = muted;
            muteChanges.push(['phone_groups', JSON.stringify(groups)]);
          }
          muteChanges.push(['chat_mute_' + id, muted ? 'true' : 'false']);
          if (!saveRowSettings(muteChanges)) { toast('免打扰保存失败，请重试'); activeId = id; return; }
          var mutedBadge = row.querySelector('.r91-muted-badge');
          if (muted && !mutedBadge) addMutedBadge(row.querySelector('.chat-slim-card'));
          if (!muted && mutedBadge) mutedBadge.remove();
          if(document.body.classList.contains('archive-v19-root'))action.textContent=muted?'[ UNMUTE ]':'[ MUTE ]';else action.innerHTML = action.innerHTML.replace(muted ? '免打扰' : '取消免打扰', muted ? '取消免打扰' : '免打扰');
          global.dispatchEvent(new CustomEvent('maomao:chat-mute-change', { detail: { id: id, muted: muted, type: type } }));
          toast(muted ? '已开启免打扰' : '已关闭免打扰');
        } else if (kind === 'delete') {
          var confirmed = global.confirm('仅从聊天列表移除？聊天记录和原始数据会保留。');
          if (!confirmed) { activeId = id; return; }
          var ok = type === 'group'
            ? hideChat('hidden_chat_group_ids', id)
            : addHiddenRoleId(id);
          if (!ok) { toast('暂时无法移除，请检查存储空间'); activeId = id; return; }
          row.remove();
          toast('已从列表移除，聊天记录保留');
        }
        row.classList.remove('revealed');
        if (activeId === row.dataset.r91Id) activeId = null;
        return;
      }

      var row = event.target.closest('.r91-chat-row');
      if (row && row.dataset.r91JustSwiped === '1') {
        delete row.dataset.r91JustSwiped;
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (row && row.classList.contains('revealed')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        row.classList.remove('revealed');
        if (activeId === row.dataset.r91Id) activeId = null;
        return;
      }
      var card = event.target.closest('.chat-slim-card');
      if (card) {
        var id = card.getAttribute('data-id') || card.getAttribute('data-gid');
        if (id) {
          try { global.localStorage.removeItem('r91_unread_' + id); } catch (error) {}
          var badge = card.querySelector('.r91-unread-badge');
          if (badge) badge.remove();
        }
      }
    }, true);

    try {
      new MutationObserver(decorate).observe(container, { childList: true, subtree: true });
    } catch (error) {}
    decorate();
  }

  function init() {
    addStyles();
    initCoverPlaceholders();
    if (route === '/chat/chat/chat-detail.html') initChatDetail();
    if (route === '/chat/chat/chat.html') initChatListSwipe();
    if (route === '/chat/contacts/contacts.html') removeRedundantContactCopy(document);
    applyGrayAvatars(document);
    // Broken user images get the same gray display fallback without deleting saved URLs.
    document.addEventListener('error',function(event){
      var img=event.target;
      if(!img || img.tagName!=='IMG')return;
      var host=img.closest('.chat-avatar,.msg-avatar,.chat-header-avatar,.contact-avatar,.profile-avatar,.avatar-circle,.cover-avatar-left,.moment-avatar,#profileAvatar,#avatarBox');
      if(!host)return;
      if(host.classList.contains('group-avatar') && !host.classList.contains('group-avatar-custom')){
        var tile=document.createElement('span');tile.className='archive-gray-group-tile';tile.setAttribute('aria-hidden','true');img.replaceWith(tile);
      }else{img.remove();replaceDefaultAvatar(host);}
    },true);

    try {
      new MutationObserver(function (records) {
        records.forEach(function (record) {
          Array.prototype.forEach.call(record.addedNodes || [], function (node) {
            if (node.nodeType !== 1) return;
            applyGrayAvatars(node);
            if (record.target.matches && record.target.matches('.chat-avatar,.msg-avatar,.chat-header-avatar,.contact-avatar,.profile-avatar,.avatar-circle,.cover-avatar-left,.moment-avatar,#avatarBox,#profileAvatar')) replaceDefaultAvatar(record.target);
            if (route === '/chat/contacts/contacts.html') removeRedundantContactCopy(node);
          });
        });
      }).observe(document.body, { childList: true, subtree: true });
    } catch (error) {}
  }

  ready(init);
  global.addEventListener('pageshow', function (event) {
    addStyles();
    applyGrayAvatars(document);
    // The initial pageshow can arrive late on slow resources, after the user
    // has already swiped. Only a persisted bfcache restoration needs a reset;
    // a normal new document starts with fresh, closed rows.
    if (event && event.persisted) {
      try { global.dispatchEvent(new CustomEvent('maomao:chat-list-close-actions')); } catch (error) {}
    }
  });
})(window, document);
