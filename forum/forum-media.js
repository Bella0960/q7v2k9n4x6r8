/* ============================================================
 * forum-media.js — 论坛图片适配层
 * 业务数据只保存 assetId；原始图片 Blob 统一存入 MediaRepository。
 * ============================================================ */
(function (global) {
  'use strict';

  var MAX_FILES = 4;
  var MAX_FILE_BYTES = 8 * 1024 * 1024;
  var MAX_TOTAL_BYTES = 24 * 1024 * 1024;
  var ALLOWED_TYPES = {
    'image/jpeg': true,
    'image/png': true,
    'image/webp': true,
    'image/gif': true,
    'image/avif': true,
    'image/heic': true,
    'image/heif': true
  };

  function getRepository() {
    var storage = global.PhoneStorage;
    if (!storage || !storage.repository || typeof storage.repository.media !== 'function') {
      throw new Error('论坛图片仓库尚未加载，请刷新页面后重试');
    }
    return storage.repository.media(storage.result);
  }

  function normalizeFiles(files) {
    var list = Array.prototype.slice.call(files || []);
    if (list.length > MAX_FILES) throw new Error('一条内容最多添加 4 张图片');
    var total = 0;
    list.forEach(function (file) {
      if (!file || !ALLOWED_TYPES[file.type]) {
        throw new Error('图片仅支持 JPG、PNG、WebP、GIF、AVIF 和 HEIC 格式');
      }
      if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
        throw new Error('单张图片需大于 0 且不超过 8 MB');
      }
      total += file.size;
    });
    if (total > MAX_TOTAL_BYTES) throw new Error('本次图片总大小不能超过 24 MB');
    return list;
  }

  function release(assetIds, ownerType, ownerId) {
    var list = Array.from(new Set(Array.isArray(assetIds) ? assetIds : []));
    if (!list.length) return Promise.resolve([]);
    var repo;
    try { repo = getRepository(); } catch (error) { return Promise.resolve([]); }
    return Promise.all(list.map(function (assetId) {
      return repo.removeRef(assetId, ownerType, ownerId).then(function () { return repo.removeAsset(assetId); }).catch(function () { return null; });
    }));
  }

  function upload(files, ownerType, ownerId) {
    var list;
    try {
      list = normalizeFiles(files);
      if (!ownerType || !ownerId) throw new Error('图片归属信息缺失，请重试');
    } catch (error) {
      return Promise.reject(error);
    }
    if (!list.length) return Promise.resolve([]);
    var repo;
    try { repo = getRepository(); } catch (error) { return Promise.reject(error); }
    var assetIds = [];
    var chain = Promise.resolve();
    list.forEach(function (file) {
      chain = chain.then(function () {
        return repo.putBlob(file, {
          type: 'image',
          mimeType: file.type,
          ownerType: ownerType,
          ownerId: ownerId
        }).then(function (result) {
          if (!result || !result.ok || !result.value || !result.value.assetId) {
            throw new Error(result && result.error && result.error.message
              ? result.error.message : '图片保存失败');
          }
          if (assetIds.indexOf(result.value.assetId) < 0) assetIds.push(result.value.assetId);
        });
      });
    });
    return chain.then(function () {
      return assetIds;
    }).catch(function (error) {
      return release(assetIds, ownerType, ownerId).then(function () { throw error; });
    });
  }

  function markup(assetIds, extraClass) {
    var ids = (Array.isArray(assetIds) ? assetIds : []).filter(function (id) {
      return typeof id === 'string' && /^as_[A-Z2-7]{32}$/.test(id);
    }).slice(0, MAX_FILES);
    if (!ids.length) return '';
    var allowedClasses = { 'comment-media': true, 'post-media': true, 'post-detail-media': true };
    var className = allowedClasses[extraClass] ? ' ' + extraClass : '';
    return '<div class="forum-media-grid' + className + '">' + ids.map(function (id, index) {
      return '<figure class="forum-media-item"><img data-forum-media-asset="' + id +
        '" alt="图片 ' + (index + 1) + '" loading="lazy" decoding="async"></figure>';
    }).join('') + '</div>';
  }

  // A render owns its visible image work. Do not read every Blob before
  // its card is near the viewport; all generations share a bounded queue.
  var renderSessions = new Map();
  var activeReads = 0;
  var MAX_READS = 4;
  var parked = false;
  var resumeRoots = [];
  function accountMarker() {
    var doc = global.document;
    var meta = doc && doc.querySelector && doc.querySelector('meta[name="mao-account-id"]');
    var scope = global.__MAO_ACCOUNT_SCOPE__;
    return { scope:scope, id:meta && meta.content || '', scopeId:scope && String(scope.accountId || '') };
  }
  function sameAccount(session) {
    var now = accountMarker();
    return session.scope === now.scope && session.account === now.id && session.scopeId === now.scopeId && (!now.scope || now.scope.ready === true);
  }
  function canWork() { return !parked && !(global.document && global.document.hidden); }
  function valid(session, entry) {
    return !session.closed && renderSessions.get(session.root) === session && sameAccount(session) &&
      entry.img.isConnected && session.root.contains(entry.img) &&
      entry.img.getAttribute('data-forum-media-asset') === entry.assetId;
  }
  function nearViewport(entry) {
    var rect = entry.img.getBoundingClientRect();
    var h = global.innerHeight || global.document.documentElement.clientHeight;
    var w = global.innerWidth || global.document.documentElement.clientWidth;
    return rect.width > 0 && rect.height > 0 && rect.bottom >= -160 && rect.top <= h + 160 &&
      rect.right >= -160 && rect.left <= w + 160;
  }
  function releaseUrl(resource) {
    if (!resource || !resource.url) return;
    try {
      if (typeof resource.revoke === 'function') resource.revoke();
      else if (global.URL && global.URL.revokeObjectURL) global.URL.revokeObjectURL(resource.url);
    } catch (_) {}
  }
  function cancelSession(session) {
    if (session.closed) return;
    session.closed = true;
    if (session.observer) session.observer.disconnect();
    if (session.fallback) { global.removeEventListener('scroll', session.fallback, true); global.removeEventListener('resize', session.fallback); }
    session.queue.length = 0;
    session.entries.forEach(function(entry) {
      if (!entry.resource) return;
      releaseUrl(entry.resource);
      entry.resource = null;
      delete entry.img.dataset.forumObjectUrl;
      entry.img.removeAttribute('src');
    });
    session.entries.clear();
    if (renderSessions.get(session.root) === session) renderSessions.delete(session.root);
  }
  function loadEntry(session, entry) {
    if (!valid(session, entry) || !canWork()) return;
    entry.status = 'pending';
    activeReads++;
    Promise.resolve().then(function() {
      if (!valid(session, entry) || !canWork()) return null;
      return session.repository.toObjectUrl(entry.assetId);
    }).then(function(result) {
      var resource = result && result.ok && result.value && result.value.url ? result.value : null;
      if (!valid(session, entry) || !canWork()) {
        releaseUrl(resource);
        if (valid(session, entry)) entry.status = 'idle';
        if (!session.closed && !sameAccount(session)) cancelSession(session);
        return;
      }
      if (!resource) {
        entry.status = 'failed';
        entry.img.alt = '图片暂时无法读取';
        entry.img.classList.add('media-load-failed');
        return;
      }
      entry.resource = resource;
      entry.status = 'loaded';
      entry.img.src = resource.url;
      entry.img.dataset.forumObjectUrl = resource.url;
      entry.img.addEventListener('error', function() {
        if (!valid(session, entry) || entry.resource !== resource) return;
        entry.img.alt = '图片暂时无法显示';
      }, { once: true });
    }).catch(function() {
      if (!valid(session, entry) || !canWork()) {
        if (valid(session, entry)) entry.status = 'idle';
        return;
      }
      entry.status = 'failed';
      entry.img.alt = '图片暂时无法读取';
      entry.img.classList.add('media-load-failed');
    }).finally(function() {
      activeReads--;
      drainQueue();
    });
  }
  function drainQueue() {
    if (!canWork()) return;
    while (activeReads < MAX_READS) {
      var next = null, owner = null;
      for (var session of renderSessions.values()) {
        if (!sameAccount(session)) { cancelSession(session); continue; }
        while (session.queue.length) {
          var entry = session.queue.shift();
          if (valid(session, entry) && entry.status === 'queued') {
            if (!nearViewport(entry)) { entry.status = 'idle'; observeEntry(session, entry); continue; }
            next = entry; owner = session; break;
          }
        }
        if (next) break;
      }
      if (!next) return;
      loadEntry(owner, next);
    }
  }
  function scheduleEntry(session, entry) {
    if (!valid(session, entry) || !canWork() || entry.status !== 'idle') return;
    if (session.observer) session.observer.unobserve(entry.img);
    entry.status = 'queued';
    session.queue.push(entry);
    drainQueue();
  }
  function observeEntry(session, entry) {
    if (!valid(session, entry) || entry.status !== 'idle') return;
    if (session.observer) session.observer.observe(entry.img);
    else if (nearViewport(entry)) scheduleEntry(session, entry);
  }
  function hydrate(root) {
    if (!root || !root.querySelectorAll) return Promise.resolve([]);
    var session = renderSessions.get(root);
    if (session && !sameAccount(session)) { cancelSession(session); session = null; }
    if (!session || session.closed) {
      var repo;
      try { repo = getRepository(); } catch (_) { return Promise.resolve([]); }
      var account = accountMarker();
      if (account.scope && account.scope.ready !== true) return Promise.resolve([]);
      session = { root:root, scope:account.scope, account:account.id, scopeId:account.scopeId, repository:repo,
        entries:new Map(), queue:[], observer:null, closed:false };
      var current = session;
      if (typeof global.IntersectionObserver === 'function') {
        session.observer = new global.IntersectionObserver(function(entries) {
          if (!canWork() || current.closed) return;
          entries.forEach(function(item) {
            var entry = current.entries.get(item.target);
            if (item.isIntersecting && entry) scheduleEntry(current, entry);
          });
        }, { rootMargin:'160px' });
      }
      if (!session.observer) {
        session.fallback = function() {
          if (!canWork() || current.closed) return;
          current.entries.forEach(function(entry) { observeEntry(current, entry); });
        };
        global.addEventListener('scroll', session.fallback, { capture:true, passive:true });
        global.addEventListener('resize', session.fallback, { passive:true });
      }
      renderSessions.set(root, session);
    }
    Array.prototype.forEach.call(root.querySelectorAll('img[data-forum-media-asset]'), function(img) {
      if (session.entries.has(img) || img.dataset.forumObjectUrl) return;
      var entry = {img:img, assetId:img.getAttribute('data-forum-media-asset'), status:'idle',resource:null};
      session.entries.set(img, entry);
      if (canWork()) observeEntry(session, entry);
    });
    // Registration completes immediately; offscreen rows have no pending
    // promise or Blob read until they actually enter the viewport margin.
    return Promise.resolve([]);
  }

  function revokeIn(root) {
    if (!root || !root.querySelectorAll) return;
    for (var session of renderSessions.values()) {
      if (session.root === root || (root.contains && root.contains(session.root))) cancelSession(session);
    }
    // Also release older images which predate the current registration.
    Array.prototype.forEach.call(root.querySelectorAll('img[data-forum-object-url]'), function(img) {
      var url = img.dataset.forumObjectUrl;
      if (url) releaseUrl({url:url});
      delete img.dataset.forumObjectUrl;
      img.removeAttribute('src');
    });
  }

  function preview(files, container) {
    if (!container) return;
    clearPreview(container);
    var list;
    try { list = normalizeFiles(files); }
    catch (error) {
      container.textContent = error.message || '图片格式不支持';
      return;
    }
    container._forumPreviewUrls = [];
    list.forEach(function (file, index) {
      var figure = document.createElement('figure');
      figure.className = 'forum-preview-item';
      var img = document.createElement('img');
      var url = global.URL.createObjectURL(file);
      container._forumPreviewUrls.push(url);
      img.src = url;
      img.alt = '待上传图片 ' + (index + 1);
      figure.appendChild(img);
      container.appendChild(figure);
    });
  }

  function clearPreview(container) {
    if (!container) return;
    (container._forumPreviewUrls || []).forEach(function (url) {
      try { global.URL.revokeObjectURL(url); } catch (error) {}
    });
    container._forumPreviewUrls = [];
    container.textContent = '';
  }

  function toDataUrls(assetIds) {
    var ids = (Array.isArray(assetIds) ? assetIds : []).filter(function (id) {
      return typeof id === 'string' && /^as_[A-Z2-7]{32}$/.test(id);
    }).slice(0, MAX_FILES);
    if (!ids.length) return Promise.resolve([]);
    var repo;
    try { repo = getRepository(); } catch (error) { return Promise.reject(error); }
    return Promise.all(ids.map(function (assetId) {
      return repo.toDataUrl(assetId).then(function (result) {
        if (!result || !result.ok || typeof result.value !== 'string' ||
            result.value.indexOf('data:image/') !== 0) {
          throw new Error('有图片暂时无法读取，AI 看图回复未发送');
        }
        return result.value;
      });
    }));
  }

  global.ForumMedia = {
    maxFiles: MAX_FILES,
    maxFileBytes: MAX_FILE_BYTES,
    validateFiles: normalizeFiles,
    upload: upload,
    release: release,
    markup: markup,
    hydrate: hydrate,
    revokeIn: revokeIn,
    preview: preview,
    clearPreview: clearPreview,
    toDataUrls: toDataUrls
  };

  global.addEventListener('pagehide', function () {
    parked = true;
    resumeRoots = Array.from(renderSessions.keys());
    revokeIn(global.document);
  });
  global.addEventListener('pageshow', function (event) {
    parked = false;
    if (event.persisted) {
      var roots = resumeRoots; resumeRoots = [];
      roots.forEach(function(root) { if (root.isConnected) hydrate(root); });
    } else resumeRoots = [];
    drainQueue();
  });
  if (global.document && global.document.addEventListener) {
    global.document.addEventListener('visibilitychange', function() {
      if (!canWork()) {
        for (var session of renderSessions.values()) {
          if (session.observer) session.observer.disconnect();
          session.queue.forEach(function(entry) { if (entry.status === 'queued') entry.status = 'idle'; });
          session.queue.length = 0;
        }
        return;
      }
      for (var session of renderSessions.values()) {
        if (!sameAccount(session)) { cancelSession(session); continue; }
        session.entries.forEach(function(entry) { observeEntry(session, entry); });
      }
      drainQueue();
    });
  }
})(window);
