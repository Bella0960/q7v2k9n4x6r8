
(function (global, document) {
  'use strict';
  if (global.__MAOMAO_R91_CHAT_UI__) return;
  global.__MAOMAO_R91_CHAT_UI__ = true;

  var currentScript = document.currentScript;
  var scriptUrl = currentScript && currentScript.src ? currentScript.src : new URL('r91-chat-ui.js', document.baseURI).href;
  var bunnyUrl = new URL('../../assets/avatar-bunny.svg', scriptUrl).href;
  var flowerUrl = new URL('../../assets/mao-soft/round02/flower-white.svg', scriptUrl).href;
  var wallpaperStoreUrl = new URL('wallpaper-store.js?v=20261204r91v1', scriptUrl).href;
  var cssUrl = new URL('../css/r91-chat-ui.css?v=20261204r91v1', scriptUrl).href;

  function addStyles() {
    if (document.querySelector('link[data-r91-chat-ui-css]')) return;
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

  function safeSet(key, value) {
    try { global.localStorage.setItem(key, String(value)); return true; } catch (error) { return false; }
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

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var existing = Array.prototype.find.call(document.scripts, function (item) { return item.src === src; });
      if (existing) {
        if (global.MAOMAOWallpaperStore && typeof global.MAOMAOWallpaperStore.saveByKeyStrict === 'function') return resolve(global.MAOMAOWallpaperStore);
        if (existing.dataset.r91Loaded === '1') return reject(new Error('安全图片存储不可用'));
        existing.addEventListener('load', function () {
          existing.dataset.r91Loaded = '1';
          resolve(global.MAOMAOWallpaperStore);
        }, { once: true });
        existing.addEventListener('error', reject, { once: true });
        return;
      }
      var script = document.createElement('script');
      script.src = src;
      script.async = false;
      script.onload = function () {
        script.dataset.r91Loaded = '1';
        resolve(global.MAOMAOWallpaperStore);
      };
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }

  function ensureWallpaperStore() {
    if (global.MAOMAOWallpaperStore && typeof global.MAOMAOWallpaperStore.saveByKeyStrict === 'function') return Promise.resolve(global.MAOMAOWallpaperStore);
    return loadScript(wallpaperStoreUrl).then(function (store) {
      if (!store || typeof store.saveByKeyStrict !== 'function') throw new Error('安全图片存储不可用');
      return store;
    });
  }

  function readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function compressImage(file) {
    if (!file || !/^image\//i.test(file.type || '')) return Promise.reject(new Error('请选择图片文件'));
    if (file.size > 18 * 1024 * 1024) return Promise.reject(new Error('图片不能超过 18MB'));
    return readFileAsDataUrl(file).then(function (dataUrl) {
      return new Promise(function (resolve, reject) {
        var image = new Image();
        image.onload = function () {
          var maxSide = 1600;
          var scale = Math.min(1, maxSide / Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height));
          var canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round((image.naturalWidth || image.width) * scale));
          canvas.height = Math.max(1, Math.round((image.naturalHeight || image.height) * scale));
          var context = canvas.getContext('2d');
          if (!context) return reject(new Error('图片处理不可用'));
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          try { resolve(canvas.toDataURL('image/jpeg', .86)); }
          catch (error) { reject(error); }
        };
        image.onerror = function () { reject(new Error('图片读取失败')); };
        image.src = dataUrl;
      });
    });
  }

  function imageIcon() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3.5" width="18" height="17" rx="2.5"></rect><circle cx="8.5" cy="9" r="1.5"></circle><path d="m4 18 5-5 3 3 3-4 5 6"></path></svg>';
  }

  function initHomeFeatureSlots() {
    var stream = document.querySelector('.tier4-floating-stream');
    if (!stream || stream.querySelector('.r91-home-feature-grid')) return;

    var grid = document.createElement('section');
    grid.className = 'r91-home-feature-grid';
    grid.setAttribute('aria-label', '主页图片');
    grid.innerHTML =
      '<article class="r91-home-feature">' +
        '<div class="r91-feature-heading"><strong>今日碎片</strong><a href="../../diary/diary.html">日记</a></div>' +
        '<button class="r91-photo-slot" type="button" data-r91-photo="today" aria-label="点击添加今日碎片图片"><span class="r91-photo-empty">' + imageIcon() + '<span>点击添加图片</span></span></button>' +
        '<input type="file" accept="image/*" data-r91-file="today" aria-label="选择今日碎片图片">' +
      '</article>' +
      '<article class="r91-home-feature">' +
        '<div class="r91-feature-heading"><strong>分享时刻</strong><a href="../moments/moments.html">朋友圈</a></div>' +
        '<button class="r91-photo-slot" type="button" data-r91-photo="share" aria-label="点击添加分享时刻图片"><span class="r91-photo-empty">' + imageIcon() + '<span>点击添加图片</span></span></button>' +
        '<input type="file" accept="image/*" data-r91-file="share" aria-label="选择分享时刻图片">' +
      '</article>';
    stream.insertBefore(grid, stream.firstChild);

    var keyMap = { today: 'r91_home_today_fragment_v1', share: 'r91_home_share_moment_v1' };
    function paint(slot, source) {
      if (!slot) return;
      var old = slot.querySelector('img');
      if (old) old.remove();
      var empty = slot.querySelector('.r91-photo-empty');
      if (source) {
        var img = document.createElement('img');
        img.src = source;
        img.alt = '';
        img.draggable = false;
        slot.insertBefore(img, slot.firstChild);
        slot.classList.add('has-image');
        if (empty) empty.innerHTML = '<span>更换图片</span>';
        slot.setAttribute('aria-label', '更换图片');
      } else {
        slot.classList.remove('has-image');
        if (empty) empty.innerHTML = imageIcon() + '<span>点击添加图片</span>';
        slot.setAttribute('aria-label', '点击添加图片');
      }
    }

    grid.addEventListener('click', function (event) {
      var slot = event.target.closest('[data-r91-photo]');
      if (!slot) return;
      var kind = slot.getAttribute('data-r91-photo');
      var input = grid.querySelector('[data-r91-file="' + kind + '"]');
      if (input) {
        haptic(6);
        input.click();
      }
    });

    Array.prototype.forEach.call(grid.querySelectorAll('[data-r91-file]'), function (input) {
      input.addEventListener('change', function () {
        var file = input.files && input.files[0];
        var kind = input.getAttribute('data-r91-file');
        var slot = grid.querySelector('[data-r91-photo="' + kind + '"]');
        if (!file || !slot) return;
        compressImage(file).then(function (dataUrl) {
          return ensureWallpaperStore().then(function (store) {
            if (!store || typeof store.saveByKeyStrict !== 'function') throw new Error('安全图片存储不可用');
            return store.saveByKeyStrict(keyMap[kind], dataUrl);
          }).then(function () { paint(slot, dataUrl); toast('图片已保存'); });
        }).catch(function (error) {
          toast(error && error.message ? error.message : '图片保存失败');
        }).finally(function () { input.value = ''; });
      });
    });

    ensureWallpaperStore().then(function (store) {
      if (!store || typeof store.getByKey !== 'function') return;
      Object.keys(keyMap).forEach(function (kind) {
        Promise.resolve(store.getByKey(keyMap[kind])).then(function (source) {
          if (source) paint(grid.querySelector('[data-r91-photo="' + kind + '"]'), source);
        }).catch(function () {});
      });
    }).catch(function () {});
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

  function replaceDefaultAvatar(element) {
    if (!element || element.dataset.r91Bunny === '1') return;
    if (element.classList.contains('group-avatar')) return;
    if (element.closest('.chat-group-card') && element.classList.contains('chat-avatar')) return;
    var contactItem = element.closest('.contact-item');
    if (contactItem) {
      var savedGroups = safeJson('phone_groups', []);
      if (Array.isArray(savedGroups) && savedGroups.some(function (group) { return String(group && group.id || '') === String(contactItem.getAttribute('data-id') || ''); })) return;
    }
    if (element.querySelector('img')) return;
    var background = String(element.style && element.style.backgroundImage || '');
    if (background && background !== 'none' && /url\(/i.test(background)) return;
    var img = document.createElement('img');
    img.src = bunnyUrl;
    img.alt = '';
    img.setAttribute('aria-hidden', 'true');
    img.draggable = false;
    img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block';
    element.replaceChildren(img);
    element.classList.add('r91-bunny-avatar');
    element.dataset.r91Bunny = '1';
  }

  function applyBunnyAvatars(root) {
    root = root || document;
    var selector = '.chat-avatar:not(.group-avatar),.msg-avatar,.chat-header-avatar,.contact-avatar,.profile-avatar,.avatar-circle,.cover-avatar-left,.moment-avatar,#profileAvatar,#avatarBox';
    var elements = [];
    if (root.matches && root.matches(selector)) elements.push(root);
    Array.prototype.forEach.call(root.querySelectorAll(selector), function (element) { elements.push(element); });
    elements.forEach(function (element) {
      if (element.closest('.chat-group-card') && element.classList.contains('chat-avatar')) return;
      replaceDefaultAvatar(element);
    });
  }

  function removeRedundantContactCopy() {
    var phrase = '把重要的人放进自己的分组';
    Array.prototype.forEach.call(document.querySelectorAll('p,small,span,div'), function (element) {
      if (element.children.length === 0 && String(element.textContent || '').trim() === phrase) element.remove();
    });
  }

  function initChatDetail() {
    var videoButton = document.getElementById('btn-header-video');
    if (videoButton) videoButton.remove();

    var form = document.getElementById('chat-form');
    if (form && !form.querySelector('.r91-photo-shortcut')) {
      var photo = document.createElement('button');
      photo.type = 'button';
      photo.className = 'r91-photo-shortcut';
      photo.setAttribute('aria-label', '添加照片');
      photo.title = '添加照片';
      var icon = document.createElement('img');
      icon.src = flowerUrl;
      icon.alt = '';
      icon.className = 'r91-mao-icon';
      photo.appendChild(icon);
      var send = form.querySelector('.send-icon-btn');
      form.insertBefore(photo, send || null);
      photo.addEventListener('click', function () {
        haptic(7);
        var imageAction = document.querySelector('.plus-item[data-feat="img"]');
        if (imageAction) imageAction.click();
        else {
          var plus = document.getElementById('plus-action-btn');
          if (plus) plus.click();
        }
      });
    }

    var imageAction = document.querySelector('.plus-item[data-feat="img"] .plus-icon-circle');
    if (imageAction && !imageAction.querySelector('img')) {
      imageAction.innerHTML = '';
      var image = document.createElement('img');
      image.src = flowerUrl;
      image.alt = '';
      image.className = 'r91-mao-icon';
      imageAction.appendChild(image);
    }

    var stage = document.getElementById('chat-messages');
    if (stage && !stage.dataset.r91DoubleTap) {
      stage.dataset.r91DoubleTap = '1';
      var lastTapAt = 0;
      var lastTapRow = null;
      stage.addEventListener('pointerup', function (event) {
        var row = event.target.closest('.msg-row');
        if (!row || row.classList.contains('selecting')) return;
        var now = Date.now();
        if (row === lastTapRow && now - lastTapAt < 330) {
          var heart = document.createElement('span');
          heart.className = 'r91-double-heart';
          heart.textContent = '♥';
          row.style.position = 'relative';
          row.appendChild(heart);
          setTimeout(function () { if (heart.parentNode) heart.remove(); }, 850);
          haptic(8);
          lastTapAt = 0;
          lastTapRow = null;
        } else {
          lastTapAt = now;
          lastTapRow = row;
        }
      });
    }
  }

  function hiddenGroupIds() {
    var values = safeJson('r91_hidden_chat_group_ids_v1', []);
    return Array.isArray(values) ? values.map(String) : [];
  }

  function isHiddenGroup(id) {
    return hiddenGroupIds().indexOf(String(id)) !== -1;
  }

  function readHiddenRoleIds() {
    var values = safeJson('hidden_chat_dialog_ids', []);
    return Array.isArray(values) ? values.map(String) : [];
  }

  function addHiddenRoleId(id) {
    var raw = safeGet('hidden_chat_dialog_ids');
    if (raw) { try { var parsed = JSON.parse(raw); if (!Array.isArray(parsed)) return false; } catch (error) { return false; } }
    var values = readHiddenRoleIds();
    if (values.indexOf(String(id)) === -1) values.push(String(id));
    try { global.localStorage.setItem('hidden_chat_dialog_ids', JSON.stringify(values)); return true; } catch (error) { return false; }
  }

  function actionButton(action, label, icon) {
    return '<button type="button" class="' + (action === 'delete' ? 'r91-delete-action' : '') + '" data-r91-action="' + action + '">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true">' + icon + '</svg><span>' + label + '</span></button>';
  }

  function initChatListSwipe() {
    var container = document.getElementById('chatListContainer');
    if (!container || container.dataset.r91SwipeInit === '1') return;
    container.dataset.r91SwipeInit = '1';

    function decorate() {
      Array.prototype.forEach.call(container.querySelectorAll('.chat-slim-card'), function (card) {
        if (card.closest('.r91-chat-row')) return;
        var id = card.getAttribute('data-id') || card.getAttribute('data-gid');
        if (!id) return;
        var isGroup = card.classList.contains('chat-group-card') || !!card.getAttribute('data-gid');
        if (isGroup && isHiddenGroup(id)) {
          card.remove();
          return;
        }
        var row = document.createElement('div');
        row.className = 'r91-chat-row';
        row.dataset.r91Id = String(id);
        row.dataset.r91Type = isGroup ? 'group' : 'role';
        var actions = document.createElement('div');
        actions.className = 'r91-chat-actions';
        actions.innerHTML =
          actionButton('pin', safeGet('chat_pin_' + id) === 'true' ? '取消置顶' : '置顶', '<path d="M8 4h8l-1 6 3 3v2H6v-2l3-3-1-6Z"/><path d="M12 15v6"/>') +
          actionButton('unread', safeGet('r91_unread_' + id) === '1' ? '取消未读' : '未读', '<path d="M4 5h16v12H7l-3 3V5Z"/><path d="M8 9h8M8 13h5"/>') +
          actionButton('mute', safeGet('chat_mute_' + id) === 'true' ? '取消免打扰' : '免打扰', '<path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z"/><path d="m9 21 6 0"/>') +
          actionButton('delete', '删除', '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3"/>');
        var parent = card.parentNode;
        parent.insertBefore(row, card);
        row.appendChild(actions);
        row.appendChild(card);
        if (safeGet('r91_unread_' + id) === '1') addUnreadBadge(card);
        if (safeGet('chat_mute_' + id) === 'true') addMutedBadge(card);
      });
    }

    function addUnreadBadge(card) {
      if (card.querySelector('.r91-unread-badge')) return;
      var title = card.querySelector('.chat-name,.chat-title,.chat-slim-name,strong,.contact-name');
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
    container.addEventListener('pointerdown', function (event) {
      if (event.target.closest('[data-r91-action]')) return;
      var row = event.target.closest('.r91-chat-row');
      if (!row) return;
      pointer = { row: row, x: event.clientX, y: event.clientY, moved: false };
    }, true);

    container.addEventListener('pointermove', function (event) {
      if (!pointer) return;
      var dx = event.clientX - pointer.x;
      var dy = event.clientY - pointer.y;
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      pointer.moved = true;
      pointer.row.classList.add('r91-dragging');
      var width = parseFloat(getComputedStyle(pointer.row).getPropertyValue('--r91-actions-width')) || 248;
      if (dx < 0) {
        pointer.row.querySelector('.chat-slim-card').style.transform = 'translateX(' + Math.max(-width, dx) + 'px)';
      } else if (pointer.row.classList.contains('revealed')) {
        pointer.row.querySelector('.chat-slim-card').style.transform = 'translateX(' + Math.min(0, -width + dx) + 'px)';
      }
      if (event.cancelable) event.preventDefault();
    }, { passive: false });

    function finishPointer(event) {
      if (!pointer) return;
      var row = pointer.row;
      var dx = event.clientX - pointer.x;
      var completedSwipe = pointer.moved && Math.abs(dx) > 50;
      row.classList.remove('r91-dragging');
      if (completedSwipe) {
        row.dataset.r91JustSwiped = '1';
        setTimeout(function () { delete row.dataset.r91JustSwiped; }, 350);
      }
      if (dx < -58) row.classList.add('revealed');
      else if (dx > 48) row.classList.remove('revealed');
      else if (pointer.moved && Math.abs(dx) > 10) {
        if (dx < 0) row.classList.add('revealed');
      }
      var card = row.querySelector('.chat-slim-card');
      if (card) card.style.transform = '';
      pointer = null;
    }
    container.addEventListener('pointerup', finishPointer, true);
    container.addEventListener('pointercancel', finishPointer, true);

    container.addEventListener('click', function (event) {
      var action = event.target.closest('[data-r91-action]');
      if (action) {
        event.preventDefault();
        event.stopPropagation();
        var row = action.closest('.r91-chat-row');
        if (!row) return;
        var id = String(row.dataset.r91Id || '');
        var type = row.dataset.r91Type;
        var kind = action.dataset.r91Action;
        haptic(7);
        if (kind === 'pin') {
          var key = 'chat_pin_' + id;
          var next = safeGet(key) !== 'true';
          safeSet(key, next ? 'true' : 'false');
          action.innerHTML = action.innerHTML.replace(next ? '置顶' : '取消置顶', next ? '取消置顶' : '置顶');
          if (next) container.insertBefore(row, container.firstElementChild);
          toast(next ? '已置顶' : '已取消置顶');
        } else if (kind === 'unread') {
          var unread = safeGet('r91_unread_' + id) !== '1';
          safeSet('r91_unread_' + id, unread ? '1' : '0');
          if (unread) addUnreadBadge(row.querySelector('.chat-slim-card'));
          else {
            var badge = row.querySelector('.r91-unread-badge');
            if (badge) badge.remove();
          }
          action.innerHTML = action.innerHTML.replace(unread ? '未读' : '取消未读', unread ? '取消未读' : '未读');
          toast(unread ? '已标记未读' : '已取消未读');
        } else if (kind === 'mute') {
          var muted = safeGet('chat_mute_' + id) !== 'true';
          safeSet('chat_mute_' + id, muted ? 'true' : 'false');
          if (type === 'group') {
            var groups = safeJson('phone_groups', []);
            if (Array.isArray(groups)) {
              groups.forEach(function (group) {
                if (String(group.id) === id) {
                  group.preferences = group.preferences && typeof group.preferences === 'object' ? group.preferences : {};
                  group.preferences.muted = muted;
                }
              });
              try { global.localStorage.setItem('phone_groups', JSON.stringify(groups)); } catch (error) {}
            }
          }
          var mutedBadge = row.querySelector('.r91-muted-badge');
          if (muted && !mutedBadge) addMutedBadge(row.querySelector('.chat-slim-card'));
          if (!muted && mutedBadge) mutedBadge.remove();
          action.innerHTML = action.innerHTML.replace(muted ? '免打扰' : '取消免打扰', muted ? '取消免打扰' : '免打扰');
          global.dispatchEvent(new CustomEvent('maomao:chat-mute-change', { detail: { id: id, muted: muted, type: type } }));
          toast(muted ? '已开启免打扰' : '已关闭免打扰');
        } else if (kind === 'delete') {
          var confirmed = global.confirm('仅从聊天列表移除？聊天记录和原始数据会保留。');
          if (!confirmed) return;
          var ok = type === 'group'
            ? (function () {
                var rawHidden = safeGet('r91_hidden_chat_group_ids_v1');
                if (rawHidden) { try { if (!Array.isArray(JSON.parse(rawHidden))) return false; } catch (error) { return false; } }
                var values = hiddenGroupIds();
                if (values.indexOf(id) === -1) values.push(id);
                try { global.localStorage.setItem('r91_hidden_chat_group_ids_v1', JSON.stringify(values)); return true; } catch (error) { return false; }
              })()
            : addHiddenRoleId(id);
          if (!ok) { toast('暂时无法移除，请检查存储空间'); return; }
          row.remove();
          toast('已从列表移除，聊天记录保留');
        }
        row.classList.remove('revealed');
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

  function getContactRoles() {
    try {
      if (global.PhoneStorage && typeof global.PhoneStorage.getCharacters === 'function') {
        var fromStorage = global.PhoneStorage.getCharacters();
        if (Array.isArray(fromStorage)) return fromStorage;
      }
    } catch (error) {}
    var roles = safeJson('ai_custom_characters', []);
    return Array.isArray(roles) ? roles : [];
  }

  function readContactGroups() {
    var raw;
    try { raw = global.localStorage.getItem('contact_groups_v1'); }
    catch (error) { return { ok: false, groups: [], error: 'storage_unavailable' }; }
    if (!raw) return { ok: true, groups: [] };
    try {
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return { ok: false, groups: [], error: 'corrupt_data' };
      return {
        ok: true,
        groups: parsed.filter(function (group) { return group && typeof group === 'object' && group.id && group.name; })
          .map(function (group) {
            var memberIds = Array.isArray(group.memberIds) ? group.memberIds.map(String) : [];
            var refs = Array.isArray(group.memberRefs) ? group.memberRefs.map(String) : [];
            refs.forEach(function (ref) {
              if (ref.indexOf('ai_role:') !== 0) return;
              try {
                var id = decodeURIComponent(ref.slice('ai_role:'.length));
                if (id && memberIds.indexOf(id) === -1) memberIds.push(id);
              } catch (error) {}
            });
            return Object.assign({}, group, { id: String(group.id), name: String(group.name).slice(0, 24), memberIds: memberIds, memberRefs: refs });
          })
      };
    } catch (error) { return { ok: false, groups: [], error: 'corrupt_data' }; }
  }

  function saveContactGroups(groups) {
    var current = readContactGroups();
    if (!current.ok) return current;
    try {
      global.localStorage.setItem('contact_groups_v1', JSON.stringify(groups));
      return { ok: true };
    } catch (error) { return { ok: false, error: 'storage_unavailable' }; }
  }

  function initContactGroups() {
    var list = document.getElementById('contactList');
    var stage = document.getElementById('contactStage');
    var top = document.querySelector('.top-nav');
    if (!list || !stage || stage.dataset.r91GroupsInit === '1') return;
    stage.dataset.r91GroupsInit = '1';

    var bar = document.createElement('div');
    bar.className = 'r91-contact-group-bar';
    bar.setAttribute('aria-label', '联系人分组筛选');
    stage.insertBefore(bar, list);

    var manageButton = document.createElement('button');
    manageButton.type = 'button';
    manageButton.className = 'r91-contact-group-manage';
    manageButton.textContent = '管理分组';
    manageButton.setAttribute('aria-label', '管理联系人分组');
    

    var overlay = document.createElement('div');
    overlay.className = 'r91-contact-group-overlay';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.innerHTML =
      '<div class="r91-contact-group-backdrop" data-r91-close></div>' +
      '<section class="r91-contact-group-sheet" aria-label="联系人分组管理">' +
        '<div class="r91-contact-group-head"><strong data-r91-sheet-title>通讯录分组</strong><button type="button" data-r91-close>完成</button></div>' +
        '<div class="r91-contact-group-list" data-r91-manager-list></div>' +
        '<div class="r91-contact-group-field" data-r91-editor hidden><label for="r91GroupName">分组名称</label><input id="r91GroupName" type="text" maxlength="24" placeholder="例如：亲友、常用、角色"></div>' +
        '<div class="r91-contact-group-members" data-r91-editor hidden></div>' +
        '<div class="r91-contact-group-status" data-r91-status aria-live="polite"></div>' +
        '<button type="button" class="r91-contact-group-primary" data-r91-primary>新建分组</button>' +
      '</section>';
    var phone = document.querySelector('.phone-mockup') || document.body;
    phone.appendChild(overlay);

    var activeFilter = 'all';
    var editingId = '';
    var editingOtherRefs = [];
    var editorOpen = false;

    function currentGroups() {
      var result = readContactGroups();
      if (!result.ok) {
        var status = overlay.querySelector('[data-r91-status]');
        if (status) status.textContent = '分组数据无法安全读取，原始记录已保留，没有覆盖。';
        return [];
      }
      return result.groups;
    }

    function groupChatIds() {
      var groups = safeJson('phone_groups', []);
      return Array.isArray(groups) ? groups.map(function (group) { return String(group && group.id || ''); }) : [];
    }

    function isRoleItem(item) {
      var id = String(item.getAttribute('data-id') || '');
      return !!id && groupChatIds().indexOf(id) === -1;
    }

    function renderBar() {
      var groups = currentGroups();
      var roles = getContactRoles();
      var membership = Object.create(null);
      groups.forEach(function (group) { group.memberIds.forEach(function (id) { membership[id] = true; }); });
      var ungrouped = roles.filter(function (role) { return !membership[String(role.id)]; }).length;
      var html = '<button type="button" class="r91-contact-group-chip' + (activeFilter === 'all' ? ' active' : '') + '" data-r91-filter="all">全部<span class="count">' + roles.length + '</span></button>' +
        '<button type="button" class="r91-contact-group-chip' + (activeFilter === 'ungrouped' ? ' active' : '') + '" data-r91-filter="ungrouped">未分组<span class="count">' + ungrouped + '</span></button>';
      groups.forEach(function (group) {
        html += '<button type="button" class="r91-contact-group-chip' + (activeFilter === group.id ? ' active' : '') + '" data-r91-filter="' + escapeAttr(group.id) + '">' +
          escapeHtml(group.name) + '<span class="count">' + group.memberIds.length + '</span></button>';
      });
      bar.innerHTML = html;
      bar.appendChild(manageButton);
    }

    function escapeHtml(value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
      });
    }
    function escapeAttr(value) { return escapeHtml(value); }

    function applyFilter() {
      var groups = currentGroups();
      var selected = groups.find(function (group) { return group.id === activeFilter; });
      var allMembers = Object.create(null);
      groups.forEach(function (group) { group.memberIds.forEach(function (id) { allMembers[id] = true; }); });
      Array.prototype.forEach.call(list.querySelectorAll('.contact-item[data-id]'), function (item) {
        if (!isRoleItem(item)) {
          item.style.display = activeFilter === 'all' ? '' : 'none';
          return;
        }
        var id = String(item.getAttribute('data-id'));
        var visible = activeFilter === 'all' ||
          (activeFilter === 'ungrouped' && !allMembers[id]) ||
          (!!selected && selected.memberIds.indexOf(id) !== -1);
        item.style.display = visible ? '' : 'none';
      });
      renderBar();
    }

    function showOverlay() {
      editorOpen = false;
      overlay.classList.add('open');
      overlay.setAttribute('aria-hidden', 'false');
      overlay.querySelector('[data-r91-manager-list]').hidden = false;
      overlay.querySelectorAll('[data-r91-editor]').forEach(function (element) { element.hidden = true; });
      overlay.querySelector('[data-r91-sheet-title]').textContent = '通讯录分组';
      overlay.querySelector('[data-r91-primary]').textContent = '新建分组';
      overlay.querySelector('[data-r91-status]').textContent = '';
      renderManager();
    }

    function closeOverlay() {
      overlay.classList.remove('open');
      overlay.setAttribute('aria-hidden', 'true');
    }

    function renderManager() {
      var target = overlay.querySelector('[data-r91-manager-list]');
      var groups = currentGroups();
      if (!groups.length) {
        target.innerHTML = '<div class="r91-contact-group-status">还没有分组，创建后可以把联系人放进多个分组。</div>';
        return;
      }
      target.innerHTML = groups.map(function (group) {
        return '<div class="r91-contact-group-row"><span class="name">' + escapeHtml(group.name) + ' · ' + group.memberIds.length + '人</span>' +
          '<button type="button" data-r91-edit="' + escapeAttr(group.id) + '">编辑</button><button type="button" class="delete" data-r91-delete="' + escapeAttr(group.id) + '">删除</button></div>';
      }).join('');
    }

    function openEditor(groupId) {
      var groups = currentGroups();
      var existing = groups.find(function (group) { return group.id === groupId; });
      editingId = existing ? existing.id : '';
      editingOtherRefs = existing ? existing.memberRefs.filter(function (ref) { return ref.indexOf('ai_role:') !== 0; }) : [];
      var nameInput = overlay.querySelector('#r91GroupName');
      nameInput.value = existing ? existing.name : '';
      var chosen = existing ? existing.memberIds.slice() : [];
      var roles = getContactRoles().slice().sort(function (a, b) {
        return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
      });
      var memberBox = overlay.querySelector('.r91-contact-group-members');
      if (!roles.length) {
        memberBox.innerHTML = '<div class="r91-contact-group-status">目前没有可分组的联系人。</div>';
      } else {
        memberBox.innerHTML = roles.map(function (role) {
          var id = String(role.id);
          return '<label class="r91-contact-group-member"><input type="checkbox" value="' + escapeAttr(id) + '"' + (chosen.indexOf(id) !== -1 ? ' checked' : '') + '><span>' + escapeHtml(role.name || '角色') + '</span></label>';
        }).join('');
      }
      overlay.querySelector('[data-r91-manager-list]').hidden = true;
      overlay.querySelectorAll('[data-r91-editor]').forEach(function (element) { element.hidden = false; });
      overlay.querySelector('[data-r91-sheet-title]').textContent = existing ? '编辑分组' : '新建分组';
      overlay.querySelector('[data-r91-primary]').textContent = '保存分组';
      overlay.querySelector('[data-r91-status]').textContent = '';
      editorOpen = true;
    }

    function saveEditor() {
      var name = String(overlay.querySelector('#r91GroupName').value || '').trim().slice(0, 24);
      if (!name) {
        overlay.querySelector('[data-r91-status]').textContent = '先填写分组名称。';
        return;
      }
      var selected = Array.prototype.map.call(overlay.querySelectorAll('.r91-contact-group-members input:checked'), function (input) { return String(input.value); });
      var groups = currentGroups();
      var id = editingId || ('r91g_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
      var memberRefs = editingOtherRefs.slice();
      selected.forEach(function (memberId) {
        var ref = 'ai_role:' + encodeURIComponent(memberId);
        if (memberRefs.indexOf(ref) === -1) memberRefs.push(ref);
      });
      var next = { id: id, name: name, memberIds: selected, memberRefs: memberRefs };
      var index = groups.findIndex(function (group) { return group.id === id; });
      if (index >= 0) groups[index] = Object.assign({}, groups[index], next);
      else groups.push(next);
      var result = saveContactGroups(groups);
      if (!result.ok) {
        overlay.querySelector('[data-r91-status]').textContent = '保存失败，原有分组没有覆盖。';
        return;
      }
      haptic(7);
      editorOpen = false;
      overlay.querySelector('[data-r91-manager-list]').hidden = false;
      overlay.querySelectorAll('[data-r91-editor]').forEach(function (element) { element.hidden = true; });
      overlay.querySelector('[data-r91-sheet-title]').textContent = '通讯录分组';
      overlay.querySelector('[data-r91-primary]').textContent = '新建分组';
      renderManager();
      applyFilter();
      toast('分组已保存');
    }

    bar.addEventListener('click', function (event) {
      var chip = event.target.closest('[data-r91-filter]');
      if (!chip) return;
      activeFilter = chip.getAttribute('data-r91-filter');
      haptic(5);
      applyFilter();
    });
    manageButton.addEventListener('click', function () { haptic(6); showOverlay(); });
    overlay.addEventListener('click', function (event) {
      if (event.target.closest('[data-r91-close]')) { closeOverlay(); return; }
      var edit = event.target.closest('[data-r91-edit]');
      if (edit) { openEditor(edit.getAttribute('data-r91-edit')); return; }
      var remove = event.target.closest('[data-r91-delete]');
      if (remove) {
        var groupId = remove.getAttribute('data-r91-delete');
        if (!global.confirm('删除这个分组？不会删除联系人。')) return;
        var groups = currentGroups().filter(function (group) { return group.id !== groupId; });
        var result = saveContactGroups(groups);
        if (!result.ok) { overlay.querySelector('[data-r91-status]').textContent = '删除失败，原始数据已保留。'; return; }
        if (activeFilter === groupId) activeFilter = 'all';
        renderManager();
        applyFilter();
        toast('分组已删除');
        return;
      }
      var primary = event.target.closest('[data-r91-primary]');
      if (primary) {
        if (editorOpen) saveEditor();
        else openEditor('');
      }
    });
    overlay.querySelector('[data-r91-primary]').addEventListener('click', function (event) {
      event.stopPropagation();
      if (editorOpen) saveEditor();
      else openEditor('');
    });
    overlay.querySelector('#r91GroupName').addEventListener('keydown', function (event) {
      if (event.key === 'Enter') { event.preventDefault(); saveEditor(); }
    });

    try {
      new MutationObserver(applyFilter).observe(list, { childList: true, subtree: true });
    } catch (error) {}
    renderBar();
    applyFilter();
  }

  function initProfileSimplification() {
    var avatar = document.getElementById('profileAvatar') || document.getElementById('avatarBox') || document.querySelector('.profile-avatar');
    if (!avatar) return;
    var profileSuffix = '/profile/profile.html';
    if (String(global.location.pathname || '').slice(-profileSuffix.length) !== profileSuffix) return;
    avatar.removeAttribute('onclick');
    avatar.removeAttribute('role');
    avatar.removeAttribute('tabindex');
    avatar.style.cursor = 'default';
    avatar.addEventListener('click', function (event) { event.preventDefault(); event.stopImmediatePropagation(); }, true);
  }

  function initGlobalPressFeedback() {
    document.addEventListener('pointerdown', function (event) {
      var target = event.target.closest('button,.contact-item,.action-row,.chat-slim-card');
      if (!target || target.closest('.r91-chat-actions')) return;
      target.classList.add('r91-pressing');
    }, true);
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (name) {
      document.addEventListener(name, function (event) {
        var target = event.target && event.target.closest ? event.target.closest('.r91-pressing') : null;
        if (target) target.classList.remove('r91-pressing');
      }, true);
    });
  }

  function init() {
    addStyles();
    initHomeFeatureSlots();
    initCoverPlaceholders();
    initChatDetail();
    initChatListSwipe();
    initContactGroups();
    initProfileSimplification();
    removeRedundantContactCopy();
    applyBunnyAvatars(document);
    initGlobalPressFeedback();

    try {
      new MutationObserver(function (records) {
        records.forEach(function (record) {
          Array.prototype.forEach.call(record.addedNodes || [], function (node) {
            if (node.nodeType === 1) applyBunnyAvatars(node);
          });
        });
      }).observe(document.body, { childList: true, subtree: true });
    } catch (error) {}
  }

  function isTargetPage() {
    var pathname = String(global.location && global.location.pathname || '');
    return pathname.endsWith('/chat.html') ||
      pathname.endsWith('/chat-detail.html') ||
      pathname.endsWith('/contacts/contacts.html') ||
      pathname.endsWith('/moments/moments.html') ||
      pathname.endsWith('/moments/my-moments.html') ||
      pathname.endsWith('/profile/profile.html');
  }

  ready(function () { if (isTargetPage()) init(); });
  global.addEventListener('pageshow', function () {
    if (!isTargetPage()) return;
    applyBunnyAvatars(document);
    initCoverPlaceholders();
  });
})(window, document);
