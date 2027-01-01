/* MAO account data namespace.
 * Injected by the authenticated Worker before any app script executes.
 * The sole super-admin keeps the pre-account creator data; every normal account
 * receives its own localStorage, sessionStorage, IndexedDB and CacheStorage namespace.
 */
(function (global) {
  'use strict';

  var idMeta = document.querySelector('meta[name="mao-account-id"]');
  var roleMeta = document.querySelector('meta[name="mao-account-role"]');
  var accountId = idMeta && String(idMeta.content || '').trim();
  var role = roleMeta && String(roleMeta.content || '').trim();

  // A document owns exactly one account namespace for its entire lifetime.
  // Never wrap already-scoped storage or swap identity in the same document.
  var runtimeKey = Symbol.for('mao.account.scope.runtime.v1');
  var previousRuntime = global[runtimeKey];
  var scopeReady = false;
  // Open-page gate: the Worker authenticated this document just before
  // serving it, so the page starts ready; any later loss of confirmed
  // authorization (offline, stale auth, BFCache return, unconfirmed
  // probe) pauses protected content, interaction and reads/writes until
  // the latest probe generation confirms the same account+role active.
  var gateState = 'ready'; // ready | paused | revoked
  var lastVerifiedAt = Date.now();
  var hiddenAt = 0;
  var AUTH_FRESH_MS = 75000;
  var pauseOverlay = null;
  var redirectingToAccountEntry = false;
  var latestSessionProbe = 0;
  var sessionProbeInFlight = null;
  var sessionProbeController = null;
  var lastSessionProbeAt = 0;
  var sessionProbeInterval = null;
  var recoveryProbeTimer = null;
  var recoveryProbeAttempts = 0;
  var RECOVERY_PROBE_DELAYS = [1200, 3000];
  // 失效前已打开的 IndexedDB 连接必须一并撤销：仅在 open() 时校验
  // 挡不住页面持有的旧句柄继续 transaction()/put()。
  var openedDatabases = [];
  var revokedHandleError = null;

  function revokeOpenedHandles() {
    var error = new Error('MAO 账号会话已失效，存储访问被拒绝');
    revokedHandleError = error;
    for (var i = 0; i < openedDatabases.length; i += 1) {
      try { openedDatabases[i].close(); } catch (closeError) {}
    }
    openedDatabases = [];
  }

  function invalidateScope() {
    clearRecoveryProbe();
    scopeReady = false;
    gateState = 'revoked';
    removePauseOverlay();
    redirectingToAccountEntry = true;
    latestSessionProbe += 1;
    if (sessionProbeController) sessionProbeController.abort();
    sessionProbeController = null;
    sessionProbeInFlight = null;
    if (sessionProbeInterval !== null && typeof global.clearInterval === 'function') {
      global.clearInterval(sessionProbeInterval);
    }
    sessionProbeInterval = null;
    revokeOpenedHandles();
  }

  function removePauseOverlay() {
    if (pauseOverlay && pauseOverlay.parentNode) {
      pauseOverlay.parentNode.removeChild(pauseOverlay);
    }
    pauseOverlay = null;
    try {
      if (document.body) {
        document.body.inert = false;
        document.body.removeAttribute('aria-hidden');
      }
    } catch (error) {}
  }

  function showPauseOverlay(reason) {
    if (typeof document === 'undefined' || !document.documentElement) return;
    if (!pauseOverlay) {
      pauseOverlay = document.createElement('div');
      pauseOverlay.id = 'mao-account-gate';
      pauseOverlay.setAttribute('role', 'alertdialog');
      pauseOverlay.setAttribute('aria-live', 'polite');
      pauseOverlay.style.cssText =
        'position:fixed;inset:0;z-index:2147483647;display:flex;' +
        'align-items:center;justify-content:center;padding:32px;' +
        'background:rgba(247,247,248,.97);color:#222;' +
        'font:16px/1.8 -apple-system,BlinkMacSystemFont,sans-serif;text-align:center';
      var box = document.createElement('div');
      var title = document.createElement('h2');
      title.textContent = '连接暂时中断';
      title.style.cssText = 'font-size:20px;margin:0 0 8px';
      var text = document.createElement('p');
      text.id = 'mao-account-gate-text';
      text.style.cssText = 'margin:0 0 20px;color:#555';
      var button = document.createElement('button');
      button.type = 'button';
      button.id = 'mao-account-gate-retry';
      button.textContent = '重新连接';
      button.style.cssText =
        'padding:10px 22px;border:1px solid #222;border-radius:999px;' +
        'background:#222;color:#fff;font-size:15px';
      button.addEventListener('click', function () { verifyAccountSession(true); });
      box.appendChild(title);
      box.appendChild(text);
      box.appendChild(button);
      pauseOverlay.appendChild(box);
    }
    var label = pauseOverlay.querySelector('#mao-account-gate-text');
    if (label) {
      label.textContent = reason === 'offline'
        ? '当前处于离线状态，为保护账号数据已暂停页面。网络恢复后会自动确认登录状态。'
        : '暂时无法确认登录状态，为保护账号数据已暂停页面。请重新连接后继续。';
    }
    if (!pauseOverlay.parentNode) {
      document.documentElement.appendChild(pauseOverlay);
    }
    try {
      if (document.body) {
        if (document.activeElement && document.activeElement.blur) {
          document.activeElement.blur();
        }
        document.body.inert = true;
        document.body.setAttribute('aria-hidden', 'true');
      }
    } catch (error) {}
  }

  function pauseGate(reason) {
    if (gateState === 'revoked' || redirectingToAccountEntry) return;
    gateState = 'paused';
    scopeReady = false;
    showPauseOverlay(reason);
    try {
      global.dispatchEvent(new CustomEvent('mao:account-scope-paused', {
        detail: { accountId: accountId, reason: reason || 'unconfirmed' }
      }));
    } catch (error) {}
  }

  function unlockGate() {
    clearRecoveryProbe();
    recoveryProbeAttempts = 0;
    lastVerifiedAt = Date.now();
    if (gateState === 'revoked' || redirectingToAccountEntry) return;
    var wasPaused = gateState === 'paused';
    gateState = 'ready';
    scopeReady = true;
    removePauseOverlay();
    if (wasPaused) {
      try {
        global.dispatchEvent(new CustomEvent('mao:account-scope-ready', {
          detail: { accountId: accountId }
        }));
      } catch (error) {}
    }
  }

  function scopeInactiveError() {
    return new Error('MAO 账号会话已失效，存储访问被拒绝');
  }
  function assertScopeActive() {
    if (!scopeReady || !maskContextFresh()) throw scopeInactiveError();
  }

  if (previousRuntime) {
    if (previousRuntime.accountId === accountId && previousRuntime.role === role) return;
    previousRuntime.invalidate();
    stopUnsafeAccountPage();
    return;
  }
  if (!accountId || !/^MAO-[A-Z0-9]{12,24}$/.test(accountId) ||
      !['user', 'super_admin'].includes(role)) {
    if (idMeta || roleMeta) stopUnsafeAccountPage();
    return;
  }
  try {
    Object.defineProperty(global, runtimeKey, {
      value: Object.freeze({ accountId: accountId, role: role, invalidate: invalidateScope })
    });
  } catch (error) {
    stopUnsafeAccountPage();
    return;
  }

  // 仅在账号 API 和所有存储命名空间安装成功后声明 ready，避免半初始化误放行。

  // Bind every same-origin API request to the MAO account whose data namespace
  // this page opened with. This closes the interval before the 30-second tab
  // recheck when another tab signs into a different account on the same device.
  function installAccountBoundFetch() {
    if (typeof global.fetch !== 'function' ||
        typeof global.Headers !== 'function' ||
        typeof global.URL !== 'function' ||
        !global.location) return false;
    try {
      var nativeFetch = global.fetch.bind(global);
      var wrappedFetch = function (input, init) {
        var requestUrl;
        try {
          var rawUrl = typeof input === 'string' ? input : (input && input.url ? input.url : String(input));
          requestUrl = new global.URL(rawUrl, global.location.href);
        } catch (error) {
          return nativeFetch(input, init);
        }
        if (maskDocumentChanged || (scopeReady && !maskContextFresh())) return Promise.reject(scopeInactiveError());
        if (requestUrl.origin !== global.location.origin) {
          return nativeFetch(input, init);
        }

        var headers = new global.Headers(input && input.headers ? input.headers : undefined);
        if (init && init.headers) {
          new global.Headers(init.headers).forEach(function (value, key) {
            headers.set(key, value);
          });
        }
        headers.set('x-mao-account-context', accountId);
        headers.delete('x-mao-mask-context');
        if(maskContext&&maskContext.activeId!==maskContext.legacyOwnerId)headers.set('x-mao-mask-context',maskContext.activeId);
        if (!scopeReady && !redirectingToAccountEntry) {
          // Paused pages issue no further same-origin reads/writes. Only
          // the identity probe itself and logout may pass, so recovery
          // and signing out stay possible while everything else waits.
          var method = String((init && init.method) ||
            (input && input.method) || 'GET').toUpperCase();
          var isProbe = method === 'GET' &&
            requestUrl.pathname === '/api/accounts/me' &&
            headers.get('x-mao-session-probe') === '1';
          var isLogout = method === 'POST' &&
            requestUrl.pathname === '/api/accounts/logout';
          if (!isProbe && !isLogout) {
            var pausedError = scopeInactiveError();
            pausedError.code = 'ACCOUNT_SCOPE_PAUSED';
            return Promise.reject(pausedError);
          }
        }
        var nextInit = Object.assign({}, init || {});
        nextInit.headers = headers;
        return nativeFetch(input, nextInit);
      };
      Object.defineProperty(global, 'fetch', {
        configurable: true,
        enumerable: true,
        writable: true,
        value: wrappedFetch
      });
      return true;
    } catch (error) {
      console.error('[MAO account scope] unable to bind API requests to the account');
      return false;
    }
  }

  // Older screens still use XMLHttpRequest in a few legacy modules. Bind those
  // same-origin API calls too; the server rejects authenticated private requests
  // that arrive without an explicit page-account context.
  function installAccountBoundXHR() {
    var XHR = global.XMLHttpRequest;
    if (!XHR || !XHR.prototype) return true;
    var prototype = XHR.prototype;
    var nativeOpen = prototype.open;
    var nativeSend = prototype.send;
    var nativeSetRequestHeader = prototype.setRequestHeader;
    if (typeof nativeOpen !== 'function' ||
        typeof nativeSend !== 'function' ||
        typeof nativeSetRequestHeader !== 'function') return false;

    var marker = '__maoAccountBoundApiV1';
    try {
      prototype.open = function (method, url) {
        var bindContext = false;
        var requestPath = '';
        try {
          var requestUrl = new global.URL(String(url), global.location.href);
          bindContext = requestUrl.origin === global.location.origin &&
            /^\/api(?:\/|$)/.test(requestUrl.pathname);
          requestPath = requestUrl.pathname;
        } catch (error) {}
        this[marker] = bindContext;
        this[marker + 'Path'] = requestPath;
        this[marker + 'Method'] = String(method || 'GET').toUpperCase();
        return nativeOpen.apply(this, arguments);
      };
      prototype.send = function () {
        if (maskDocumentChanged || (scopeReady && !maskContextFresh())) {
          try { this.abort(); } catch (_) {}
          throw scopeInactiveError();
        }
        if (this[marker] && !scopeReady && !redirectingToAccountEntry &&
            !(this[marker + 'Method'] === 'POST' &&
              this[marker + 'Path'] === '/api/accounts/logout')) {
          try { this.abort(); } catch (abortError) {}
          throw scopeInactiveError();
        }
        if (this[marker]) {
          try {
            nativeSetRequestHeader.call(this, 'x-mao-account-context', accountId);
            if(maskContext&&maskContext.activeId!==maskContext.legacyOwnerId)nativeSetRequestHeader.call(this,'x-mao-mask-context',maskContext.activeId);
          } catch (error) {
            try { this.abort(); } catch (abortError) {}
            throw error;
          }
        }
        return nativeSend.apply(this, arguments);
      };
      return true;
    } catch (error) {
      console.error('[MAO account scope] unable to bind XMLHttpRequest to the account');
      return false;
    }
  }

  if (!installAccountBoundFetch() || !installAccountBoundXHR()) {
    // Do not open app storage if same-origin requests cannot be account-bound.
    invalidateScope();
    try {
      global.stop();
      document.open();
      document.write('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MAO</title><body style="margin:0;padding:12vh 8vw;font:16px/1.8 -apple-system,BlinkMacSystemFont,sans-serif;color:#222;background:#f7f7f8"><h2>账号会话隔离暂不可用</h2><p>为保护不同账号的数据，MAO 已阻止打开此页面。请更新浏览器后重试。</p></body></html>');
      document.close();
    } catch (error) {}
    return;
  }

  // Focus/visibility/heartbeat probes can overlap. Ignore an older reply
  // after a newer session check has started, even if it arrives last.
  function redirectToAccountEntry(query) {
    if (redirectingToAccountEntry) return;
    invalidateScope();
    var destination = '/account/index.html' + (query ? '?' + query : '');
    if (global.location && typeof global.location.replace === 'function') {
      global.location.replace(destination);
    }
  }

  function clearRecoveryProbe() {
    if (recoveryProbeTimer !== null) global.clearTimeout(recoveryProbeTimer);
    recoveryProbeTimer = null;
  }

  function scheduleRecoveryProbe() {
    // Stay fail-closed during short transport failures. Only the original
    // authenticated probe can unlock; never infer permission from a timer.
    // Two bounded, foreground-only retries per interruption; persistent
    // failures keep the original 30s check/manual retry, not a new loop.
    if (gateState !== 'paused' || redirectingToAccountEntry ||
        global.navigator?.onLine === false || document.hidden ||
        recoveryProbeTimer !== null || recoveryProbeAttempts >= RECOVERY_PROBE_DELAYS.length) return;
    recoveryProbeTimer = global.setTimeout(function () {
      recoveryProbeTimer = null;
      if (gateState !== 'paused' || redirectingToAccountEntry ||
          global.navigator?.onLine === false || document.hidden || sessionProbeInFlight) return;
      recoveryProbeAttempts += 1;
      verifyAccountSession();
    }, RECOVERY_PROBE_DELAYS[recoveryProbeAttempts]);
  }

  function verifyAccountSession(force) {
    if (typeof global.fetch !== 'function' || redirectingToAccountEntry) return;
    var now = Date.now();
    // Merge concurrent checks: a startup/focus/visibility burst shares one
    // in-flight probe. An independent later trigger (or an explicit retry /
    // BFCache return) supersedes it, and only the latest generation may
    // unlock, redirect or pause the page; stale replies are discarded.
    if (sessionProbeInFlight && !force && now - lastSessionProbeAt < 1000) {
      return sessionProbeInFlight;
    }
    clearRecoveryProbe(); // a newer real probe supersedes the pending recovery timer
    lastSessionProbeAt = now;
    var probe = ++latestSessionProbe;
    if (sessionProbeController) sessionProbeController.abort();
    var controller = typeof global.AbortController === 'function' ? new global.AbortController() : null;
    sessionProbeController = controller;
    var options = {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'accept': 'application/json', 'x-mao-session-probe': '1' }
    };
    if (controller) options.signal = controller.signal;
    var timer = controller ? global.setTimeout(function () { controller.abort(); }, 8000) : null;
    var request;
    try { request = global.fetch('/api/accounts/me', options); }
    catch (error) { request = Promise.reject(error); }
    sessionProbeInFlight = Promise.resolve(request).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (payload) {
        if (probe !== latestSessionProbe || redirectingToAccountEntry) return null;
        var current = payload && payload.account;
        if (response.ok &&
            current &&
            current.id === accountId &&
            current.role === role &&
            current.status === 'active') {
          unlockGate();
          return null;
        }
        var errorCode = payload && payload.error && payload.error.code;
        if (response.ok && current && (current.id !== accountId || current.role !== role)) {
          // Account switched elsewhere: discard this page's async results
          // and leave both accounts' local data intact.
          redirectToAccountEntry('switched=1');
        } else if (errorCode === 'ACCOUNT_DISABLED' ||
                   (response.ok && current && (current.status === 'disabled' || current.status === 'revoked'))) {
          redirectToAccountEntry('disabled=1');
        } else if (response.status === 401 &&
                   (errorCode === 'ACCOUNT_SESSION_REQUIRED' || errorCode === 'LOGIN_REQUIRED')) {
          redirectToAccountEntry('');
        } else if (errorCode === 'IDENTITY_AUTHORITY_CHANGED' ||
                   (response.status === 403 && errorCode === 'QA_FOUNDER_MISMATCH') ||
                   (response.status === 409 && errorCode === 'ACCOUNT_CONTEXT_CHANGED')) {
          redirectToAccountEntry('switched=1');
        } else if (response.ok && current && current.status !== 'active') {
          redirectToAccountEntry('');
        } else {
          // Network-shaped failures, 5xx, unconfirmed 401/403 and invalid
          // payloads do not prove logout, but they no longer leave the
          // page usable either: pause content/interaction/reads/writes
          // behind a retryable state until a probe confirms active.
          pauseGate('unconfirmed');
          scheduleRecoveryProbe();
        }
        return null;
      });
    }).catch(function () {
      if (probe !== latestSessionProbe || redirectingToAccountEntry) return;
      // Offline / timeout / aborted-by-timeout: pause, keep local data,
      // retry via the overlay button, online/focus, or the existing
      // 30-second interval. No new polling is added.
      pauseGate(global.navigator && global.navigator.onLine === false
        ? 'offline' : 'unconfirmed');
      scheduleRecoveryProbe();
    }).then(function () {
      if (timer !== null) global.clearTimeout(timer);
      if (probe === latestSessionProbe) {
        sessionProbeInFlight = null;
        sessionProbeController = null;
      }
    });
    return sessionProbeInFlight;
  }

  function revalidateAfterAbsence() {
    // Returning to a page whose authorization is stale: pause first,
    // then let only a fresh same-account active probe unlock it.
    if (Date.now() - lastVerifiedAt > AUTH_FRESH_MS) {
      pauseGate('stale');
      verifyAccountSession(true);
    } else {
      verifyAccountSession();
    }
  }

  function publishReadyScope() {
    // The Worker has already authenticated the private HTML, so the
    // namespace is ready synchronously for app initialization; the probe
    // below and every later trigger can pause or revoke it. Storage,
    // fetch/XHR, IndexedDB and Cache guards all key off scopeReady, so
    // pausing is enforced in the data layer, not only by the overlay.
    try {
      // Dynamic gate fields stay directly readable but non-enumerable:
      // business code persists JSON.stringify(scope) as a stable account
      // token (books, diary, backup lock, novel owner), so state and
      // lastVerifiedAt must not change that serialized identity. The
      // enumerable shape stays the pre-existing accountId/role/
      // notifierEvents/ready, keeping already-stored tokens compatible.
      var publishedScope = {
        accountId: accountId, role: role, notifierEvents: true,
        get ready() { return scopeReady; }
      };
      Object.defineProperties(publishedScope, {
        state: { enumerable: false, get: function () { return gateState; } },
        maskId: { enumerable: false, get: function () { return maskContext ? maskContext.activeId : null; } },
        legacyMaskId: { enumerable: false, get: function () { return maskContext ? maskContext.legacyOwnerId : null; } },
        switchMaskPartition: { enumerable: false, value: switchMaskPartition },
        isCurrentMask: { enumerable: false, value: function(){return scopeReady&&maskContextFresh();} },
        decodeStorageEventKey: { enumerable: false, value: function(key){
          if(!scopeReady||typeof key!=='string'||!maskContextFresh())return '';
          return storageLogical(key,rawLocalStorage)||'';
        } },
        storageEventKey: { enumerable: false, value: function(key){
          if(!scopeReady||!maskContextFresh()||typeof key!=='string'||reservedLogical(key))return null;
          return storagePhysical(key,rawLocalStorage);
        } },
        lastVerifiedAt: { enumerable: false, get: function () { return lastVerifiedAt; } },
        retry: { enumerable: false, value: function () { return verifyAccountSession(true); } }
      });
      global.__MAO_ACCOUNT_SCOPE__ = Object.freeze(publishedScope);
      scopeReady = true;
      gateState = 'ready';
      lastVerifiedAt = Date.now();
      if(maskContext)void synchronizeMaskRouting().catch(function(){});
      verifyAccountSession();
      if (typeof global.setInterval === 'function') {
        sessionProbeInterval = global.setInterval(function () {
          verifyAccountSession();
        }, 30000);
      }
      if (global.addEventListener) {
        global.addEventListener('focus', revalidateAfterAbsence);
        global.addEventListener('online', function () {
          verifyAccountSession(true);
        });
        global.addEventListener('offline', function () {
          // Discard any in-flight result: it predates the disconnect.
          clearRecoveryProbe();
          latestSessionProbe += 1;
          if (sessionProbeController) sessionProbeController.abort();
          sessionProbeController = null;
          sessionProbeInFlight = null;
          pauseGate('offline');
        });
        global.addEventListener('pageshow', function (event) {
          // BFCache return: authorization may have changed while frozen.
          if (event && event.persisted) {
            pauseGate('stale');
            verifyAccountSession(true);
          }
        });
      }
      if (document.addEventListener) {
        document.addEventListener('visibilitychange', function () {
          if (document.hidden) {
            hiddenAt = Date.now();
          } else if (hiddenAt && Date.now() - hiddenAt > AUTH_FRESH_MS) {
            pauseGate('stale');
            verifyAccountSession(true);
          } else {
            revalidateAfterAbsence();
          }
        });
        // Interaction pause is enforced even if inert is unsupported:
        // capture-phase events outside the gate overlay never reach
        // the protected page while paused.
        ['click', 'keydown', 'input', 'submit', 'touchstart'].forEach(function (type) {
          document.addEventListener(type, function (event) {
            if (gateState !== 'paused') return;
            if (pauseOverlay && event.target &&
                pauseOverlay.contains(event.target)) return;
            event.preventDefault();
            event.stopPropagation();
          }, true);
        });
      }
    } catch (error) {
      stopUnsafeAccountPage();
    }
  }

  // 唯一创始管理员继续使用原始键（prefix 为空，物理名即逻辑名，数据不迁移），
  // 但同样安装失效守卫：会话失效后不允许旧页面再用已持有的
  // localStorage / IndexedDB / Cache 句柄读写创作者数据。
  // Keep the physical name that the deployed old-first + new-second runtime
  // actually used. This is a compatibility namespace, not a second wrapper.
  // Older single-runtime documents/tests without the generation marker retain
  // their one-prefix storage; never mix or silently resurrect those values.
  var generationMeta = document.querySelector('meta[name="mao-storage-generation"]');
  var legacyPath = false;
  try { legacyPath = new global.URL(document.currentScript?.src || '', global.location.href).pathname === '/account/account-scope.js'; } catch (_) {}
  var useDeployedGeneration = generationMeta?.content === 'dual-v1' || legacyPath || global.__MAO_STORAGE_GENERATION_COMPAT_V1__ === 'dual-v1';
  var accountPrefix = role === 'super_admin' ? '' : '__mao_account_v1__' + encodeURIComponent(accountId) + '__';
  var prefix = useDeployedGeneration ? accountPrefix + accountPrefix : accountPrefix;
  // A manifest is only created by explicit identity migration (never at page
  // startup). Until then the old shared data remains exactly where it was.
  var MASK_MANIFEST = '__mao_mask_partition_v1__';
  var MASK_PREFIX = '__mao_mask_v1__';
  var MASK_ROUTING_DB='__mao_mask_routing_v1__';
  var maskManifestRaw = null;
  var maskContext = null;
  var maskDocumentChanged = false;
  var businessPrefix = prefix;
  var accountGlobalKeys = new Set(['user_masks', 'active_mask_id', 'mao.cloud.device', 'cloud_device_v1']);
  function stopStaleMaskDocument() {
    if (maskDocumentChanged) return false;
    maskDocumentChanged = true;
    invalidateScope();
    try { global.location.replace('/chat/v21/home.html'); } catch (_) {}
    return false;
  }
  function maskContextFresh() {
    if (maskDocumentChanged) return false;
    if (!rawLocalStorage) return true;
    try {
      if (rawLocalStorage.getItem(prefix + MASK_MANIFEST) !== maskManifestRaw) return stopStaleMaskDocument();
      return true;
    } catch (_) { return stopStaleMaskDocument(); }
  }
  function maskPhysicalPrefix(id){return prefix+MASK_PREFIX+id.length+'_'+id+'__';}
  function validMaskId(id) {
    return typeof id === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(id);
  }
  function parseMaskDirectory(raw) {
    var rows = JSON.parse(raw || '[]');
    if (!Array.isArray(rows) || !rows.length || rows.some(function (x) { return !x || !validMaskId(x.id); }) ||
        new Set(rows.map(function (x) { return x.id; })).size !== rows.length) {
      throw new Error('Invalid mask directory');
    }
    return rows;
  }
  function maskRoutingEnabled(){return !!global.navigator?.serviceWorker;}
  function activeRouting(activeId,legacyOwnerId){
    return {version:1,accountId:accountId,state:'active',activeId:activeId,legacyOwnerId:legacyOwnerId};
  }
  function mutateMaskRouting(change){
    if(!maskRoutingEnabled())return Promise.resolve(true);
    return new Promise(function(resolve,reject){
      var request,db,tx,timer,settled=false;
      function finish(ok){if(settled)return;settled=true;if(timer)global.clearTimeout(timer);try{db?.close();}catch(_){}resolve(ok);}
      try{
        timer=global.setTimeout(function(){try{tx?.abort();}catch(_){}finish(false);},2500);
        request=nativeIndexedDB.open(prefix+MASK_ROUTING_DB,1);
        request.onupgradeneeded=function(){if(!request.result.objectStoreNames.contains('routing'))request.result.createObjectStore('routing',{keyPath:'accountId'});};
        request.onerror=request.onblocked=function(){finish(false);};
        request.onsuccess=function(){
          db=request.result;if(settled){db.close();return;}
          try{tx=db.transaction('routing','readwrite');var store=tx.objectStore('routing'),get=store.get(accountId),changed=false;
            get.onsuccess=function(){
              try{var next=change(get.result||null);if(next){store.put(next);changed=true;}}catch(_){try{tx.abort();}catch(__){}}
            };
            tx.oncomplete=function(){finish(changed);};tx.onerror=tx.onabort=function(){finish(false);};
          }catch(_){finish(false);}
        };
      }catch(_){finish(false);}
    });
  }
  function synchronizeMaskRouting(){
    if(!maskContext||!maskRoutingEnabled())return Promise.resolve(true);
    return mutateMaskRouting(function(prior){
      if(!scopeReady||!maskContextFresh())return null;
      if(prior?.state==='pending'&&prior.targetId!==maskContext.activeId&&Date.now()-prior.at<10000)return null;
      if(prior?.state==='active'&&prior.activeId===maskContext.activeId&&prior.legacyOwnerId===maskContext.legacyOwnerId)return null;
      return activeRouting(maskContext.activeId,maskContext.legacyOwnerId);
    });
  }
  async function verifyMaskAwareWorker(){
    var serviceWorker=global.navigator?.serviceWorker;
    var controller=serviceWorker?.controller;
    if(!controller&&typeof serviceWorker?.getRegistration==='function'){
      try{controller=(await serviceWorker.getRegistration())?.active;}catch(_){return false;}
    }
    if(!controller)return Promise.resolve(true);
    if(typeof global.MessageChannel!=='function')return Promise.resolve(false);
    return new Promise(function(resolve){
      var channel=new global.MessageChannel(),done=false,timer=global.setTimeout(function(){finish(false);},1000);
      function finish(ok){if(done)return;done=true;global.clearTimeout(timer);channel.port1.close();resolve(ok);}
      channel.port1.onmessage=function(e){finish(e.data?.type==='MAO_MASK_ROUTING_READY'&&e.data.version===1);};
      try{controller.postMessage({type:'MAO_MASK_ROUTING_CAPABILITY',version:1},[channel.port2]);}catch(_){finish(false);}
    });
  }
  async function switchMaskPartition(targetId, expectedId, confirmedLegacyOwnerId) {
    // A true switch creates a durable push fence before publishing the
    // local manifest. Old service workers cannot safely follow new masks.
    if (!scopeReady || !maskContextFresh() || !validMaskId(targetId)) return false;
    var token=null,encoded=null,committed=false,oldOwner=null;
    try {
      var raw = rawLocalStorage.getItem(prefix + 'user_masks');
      var catalog = parseMaskDirectory(raw);
      var exists = function (id) { return catalog.some(function (row) { return row.id === id; }); };
      var previous = maskContext ? maskContext.activeId : rawLocalStorage.getItem(prefix + 'active_mask_id');
      if (!previous || !exists(previous) || previous !== expectedId || !exists(targetId)) return false;
      if (targetId === previous) return true;
      var owner = maskContext ? maskContext.legacyOwnerId : confirmedLegacyOwnerId;
      oldOwner=maskContext?.legacyOwnerId||null;
      if (!exists(owner) || (maskContext && confirmedLegacyOwnerId && confirmedLegacyOwnerId !== owner)) return false;
      if (!await verifyMaskAwareWorker())return false;
      if (!maskContextFresh() || rawLocalStorage.getItem(prefix + 'user_masks') !== raw) return false;
      if(maskRoutingEnabled()){
        token=String(Date.now())+':'+String(Math.random());
        if(!await mutateMaskRouting(function(prior){
          if(!scopeReady||!maskContextFresh()||prior?.state==='pending'&&Date.now()-prior.at<10000)return null;
          return {version:1,accountId:accountId,state:'pending',targetId:targetId,token:token,at:Date.now()};
        })){token=null;return false;}
      }
      var originalProfileOwner=maskContext?.legacyProfileOwnerId||(!maskContext&&previous!==owner?previous:null);
      if(!maskContext&&originalProfileOwner){
        // The user explicitly attributed formerly shared history to a different
        // identity. Keep original physical profile byte-for-byte; place the
        // original active identity's own profile in its new compartment and
        // initialize the history owner's separate identity profile only.
        var rawProfile=rawLocalStorage.getItem(prefix+'myProfile');
        var originalKey=maskPhysicalPrefix(originalProfileOwner)+'myProfile';
        if(rawProfile!==null&&rawLocalStorage.getItem(originalKey)===null){
          rawLocalStorage.setItem(originalKey,rawProfile);
          if(rawLocalStorage.getItem(originalKey)!==rawProfile)throw Error('原资料保留失败');
        }
        seedMaskProfile(rawLocalStorage,maskPhysicalPrefix(owner),catalog.find(function(row){return row.id===owner;}));
      }
      if (targetId !== owner) {
        var targetPrefix=maskPhysicalPrefix(targetId);
        seedMaskProfile(rawLocalStorage,targetPrefix,catalog.find(function(row){return row.id===targetId;}));
      }
      if (!maskContextFresh() || rawLocalStorage.getItem(prefix + 'user_masks') !== raw) return false;
      encoded = JSON.stringify({version:1,activeId:targetId,legacyOwnerId:owner,...(originalProfileOwner?{legacyProfileOwnerId:originalProfileOwner}:{})});
      rawLocalStorage.setItem(prefix + MASK_MANIFEST, encoded);
      if (rawLocalStorage.getItem(prefix + MASK_MANIFEST) !== encoded) return stopStaleMaskDocument();
      committed=true;
      // The manifest has changed; all old storage/API writes fail instantly.
      // The new page may also reconcile the pending routing record after load.
      if(token)await mutateMaskRouting(function(prior){
        if(rawLocalStorage.getItem(prefix+MASK_MANIFEST)!==encoded)return null;
        if(prior?.state==='pending'&&prior.token===token)return activeRouting(targetId,owner);
        return null;
      });
      stopStaleMaskDocument();
      return true;
    } catch (_) {
      if(committed){stopStaleMaskDocument();return true;}
      return false;
    } finally {
      if(token&&!committed)await mutateMaskRouting(function(prior){
        if(prior?.state!=='pending'||prior.token!==token||rawLocalStorage.getItem(prefix+MASK_MANIFEST)!==maskManifestRaw)return null;
        return activeRouting(expectedId,oldOwner||expectedId);
      });
    }
  }
  function readMaskManifest(storage) {
    var raw = storage.getItem(prefix + MASK_MANIFEST);
    if (raw === null) return;
    var value = JSON.parse(raw);
    var catalog = parseMaskDirectory(storage.getItem(prefix + 'user_masks'));
    if (!value || value.version !== 1 || !validMaskId(value.activeId) ||
        !validMaskId(value.legacyOwnerId) || (value.legacyProfileOwnerId!=null&&!validMaskId(value.legacyProfileOwnerId)) || !Array.isArray(catalog) ||
        !catalog.some(function (x) { return x && x.id === value.activeId; }) ||
        !catalog.some(function (x) { return x && x.id === value.legacyOwnerId; })) {
      throw new Error('Invalid mask partition manifest');
    }
    maskManifestRaw = raw;
    maskContext = Object.freeze({ activeId: value.activeId, legacyOwnerId: value.legacyOwnerId,legacyProfileOwnerId:value.legacyProfileOwnerId||null });
    if (value.activeId !== value.legacyOwnerId) {
      businessPrefix = maskPhysicalPrefix(value.activeId);
      // Profile initialization is optional on a subsequent page load (e.g.
      // after an explicit business-data reset). Never read another profile.
      try { seedMaskProfile(storage,businessPrefix,catalog.find(function(row){return row.id===value.activeId;})); } catch (_) {}
    }else if(maskContext.legacyProfileOwnerId){
      try{seedMaskProfile(storage,maskPhysicalPrefix(value.activeId),catalog.find(function(row){return row.id===value.activeId;}));}catch(_){}
    }
  }
  function seedMaskProfile(storage,targetPrefix,definition) {
      // New partitions start with their own persona only, never the former
      // profile object, history, settings, or any other identity's keys.
      var key = targetPrefix + 'myProfile';
      if (storage.getItem(key) === null && ['nickname','name','persona','about','avatar'].some(function (k) {
        return typeof definition[k] === 'string' && definition[k].length;
      })) {
        var own = function (keys) {
          for (var i=0;i<keys.length;i++) {
            if (Object.prototype.hasOwnProperty.call(definition, keys[i])) return typeof definition[keys[i]] === 'string' ? definition[keys[i]] : '';
          }
          return '';
        };
        var nickname=own(['nickname','name']), avatar=own(['avatar']), persona=own(['persona','about']);
        var sign=own(['sign','signature','signatureText','bio']), gender=own(['gender','sex']), dob=own(['birthday','dob']), handle=own(['wechatId','wechat_id']);
        var profile={nickname:nickname,name:nickname,avatar:avatar,avatarUrl:avatar,portrait:avatar,about:persona,persona:persona,
          sign:sign,signature:sign,signatureText:sign,bio:sign,gender:gender,sex:gender,birthday:dob,dob:dob,
          region:own(['region']),wechatId:handle,wechat_id:handle,age:own(['age']),hobbies:own(['hobbies']),
          likes:own(['likes']),dislikes:own(['dislikes']),cover:own(['cover'])};
        if(!avatar){delete profile.avatarUrl;delete profile.portrait;}
        // A second tab may have already populated its own profile.
        if (storage.getItem(key) === null) {
          var encoded=JSON.stringify(profile);storage.setItem(key,encoded);
          if(storage.getItem(key)!==encoded)throw new Error('Mask profile storage unavailable');
        }
      }
  }
  function reservedLogical(name) {
    return name.indexOf('__mao_mask_') === 0 || name === MASK_MANIFEST ||
      name.indexOf('__mao_account_v1__') === 0;
  }
  function businessLogical(name) {
    if (typeof name !== 'string' || name.indexOf(businessPrefix) !== 0) return null;
    var logical = name.slice(businessPrefix.length);
    if (reservedLogical(logical)) return null;
    return logical;
  }
  function businessPhysical(name) {
    name = String(name);
    if (reservedLogical(name)) throw new Error('Reserved MAO storage namespace');
    return businessPrefix + name;
  }
  function legacyProfileRemapped(storage){
    return !!(maskContext?.legacyProfileOwnerId&&maskContext.activeId===maskContext.legacyOwnerId&&storage===rawLocalStorage);
  }
  function storageLogical(name, storage) {
    if(legacyProfileRemapped(storage)){
      if(name===prefix+'myProfile')return null;
      if(name===maskPhysicalPrefix(maskContext.activeId)+'myProfile')return 'myProfile';
    }
    if (maskContext && storage === rawLocalStorage && name.indexOf(prefix) === 0 &&
        accountGlobalKeys.has(name.slice(prefix.length))) return null; // never included in a mask backup/clear
    return businessLogical(name);
  }
  function storagePhysical(name, storage) {
    name = String(name);
    if(legacyProfileRemapped(storage)&&name==='myProfile')return maskPhysicalPrefix(maskContext.activeId)+'myProfile';
    if (maskContext && storage === rawLocalStorage && accountGlobalKeys.has(name)) return prefix + name;
    return businessPhysical(name);
  }


  // Notify only the owning document after a successful logical localStorage
  // mutation. Cross-tab updates still use the actual native storage event.
  // No message contents or storage values cross this event boundary.
  var notifierKeys = new Set(), notifierSignalPending = false;
  function notifyLocalChange(storage, key) {
    if (storage !== rawLocalStorage || !scopeReady) return;
    key = String(key);
    if (!/^(?:chat_history_|chat_lastread_|chat_mute_)/.test(key) &&
        key !== 'ai_custom_characters' && key !== 'phone_groups') return;
    notifierKeys.add(key);
    if (notifierSignalPending) return;
    notifierSignalPending = true;
    Promise.resolve().then(function () {
      notifierSignalPending = false;
      var keys = Array.from(notifierKeys);
      notifierKeys.clear();
      if (!scopeReady || !keys.length) return;
      try {
        global.dispatchEvent(new CustomEvent('mao:local-notifier-dirty', {
          detail: {accountId:accountId, keys:keys}
        }));
      } catch (_) {}
    });
  }

  // Enumeration cache: length/key(i)/ownKeys each used to rescan the whole
  // physical namespace, so a plain Object.keys(localStorage) loop was O(n^2)
  // (worse under the current double wrapping, where each layer rescans).
  // The cached list is invalidated by any key-set change through this proxy,
  // by storage events from other tabs, and by a native length change.
  // Value-only writes to existing keys keep the cache. Callers must not
  // mutate the returned array.
  var keyCacheBusters = [];
  function bustKeyCaches() {
    keyCacheBusters.forEach(function (bust) { bust(); });
  }

  function scopedStorage(nativeStorage) {
    var cachedKeys = null;
    var cachedNativeLength = -1;
    keyCacheBusters.push(function () { cachedKeys = null; });
    function keys() {
      var nativeLength = nativeStorage.length;
      if (cachedKeys && nativeLength === cachedNativeLength) return cachedKeys;
      var result = [];
      for (var i = 0; i < nativeLength; i += 1) {
        var key = nativeStorage.key(i);
        if (key && storageLogical(key, nativeStorage) !== null) result.push(key);
      }
      cachedKeys = result;
      cachedNativeLength = nativeLength;
      return result;
    }
    function noteKeyAdded(physicalKey) {
      if (cachedKeys && cachedKeys.indexOf(physicalKey) === -1) cachedKeys = null;
    }
    function noteKeyRemoved(physicalKey) {
      if (cachedKeys && cachedKeys.indexOf(physicalKey) !== -1) cachedKeys = null;
    }
    function physical(key, write) {
      if (write && maskContext && nativeStorage === rawLocalStorage &&
          String(key) === 'active_mask_id') throw new Error('Switch mask through the identity controller');
      return storagePhysical(key, nativeStorage);
    }
    function validateWrite(key, value, remove) {
      key = String(key);
      if (!maskContext || nativeStorage !== rawLocalStorage) return true;
      if (key === 'active_mask_id') {
        if (!remove && String(value) === maskContext.activeId) return false;
        throw new Error('Switch mask through the identity controller');
      }
      if (key === 'user_masks') {
        if (remove) throw new Error('Mask directory cannot be cleared from a business partition');
        var rows = parseMaskDirectory(String(value));
        if (!rows.some(function(x){ return x.id === maskContext.activeId; }) ||
            !rows.some(function(x){ return x.id === maskContext.legacyOwnerId; })) {
          throw new Error('Current or legacy history owner cannot be removed');
        }
      }
      return true;
    }
    function readValue(key) {
      if (maskContext && nativeStorage === rawLocalStorage && String(key) === 'active_mask_id') return maskContext.activeId;
      if (reservedLogical(String(key))) return null;
      return nativeStorage.getItem(physical(key));
    }

    return new Proxy(nativeStorage, {
      get: function (target, property) {
        if (property === 'length') return scopeReady ? keys().length : 0;
        if (property === 'getItem') return function (key) {
          if (!scopeReady) return null;
          var value = readValue(key);
          return value == null ? null : value;
        };
        if (property === 'setItem') return function (key, value) {
          assertScopeActive();
          if (!validateWrite(key, value, false)) return;
          var physicalKey = physical(key, true);
          nativeStorage.setItem(physicalKey, String(value));
          noteKeyAdded(physicalKey);
          notifyLocalChange(nativeStorage, key);
        };
        if (property === 'removeItem') return function (key) {
          assertScopeActive();
          validateWrite(key, null, true);
          var physicalKey = physical(key, true);
          nativeStorage.removeItem(physicalKey);
          noteKeyRemoved(physicalKey);
          notifyLocalChange(nativeStorage, key);
        };
        if (property === 'clear') return function () {
          assertScopeActive();
          keys().forEach(function (key) { nativeStorage.removeItem(key); cachedKeys=null; notifyLocalChange(nativeStorage, storageLogical(key, nativeStorage)); });
          cachedKeys = null;
        };
        if (property === 'key') return function (index) {
          if (!scopeReady) return null;
          var list = keys();
          var key = list[Number(index)];
          return key == null ? null : storageLogical(key, nativeStorage);
        };
        if (property === Symbol.toStringTag) return 'Storage';
        if (property === Symbol.iterator) return function () {
          if (!scopeReady) return [][Symbol.iterator]();
          return keys().map(function (key) { return storageLogical(key, nativeStorage); })[Symbol.iterator]();
        };
        if (typeof property === 'string') {
          if (!scopeReady) return undefined;
          var value = readValue(property);
          return value == null ? undefined : value;
        }
        return Reflect.get(target, property, target);
      },
      set: function (target, property, value) {
        if (typeof property !== 'string') return false;
        assertScopeActive();
        if (!validateWrite(property, value, false)) return true;
        var physicalKey = physical(property, true);
        nativeStorage.setItem(physicalKey, String(value));
        noteKeyAdded(physicalKey);
        notifyLocalChange(nativeStorage, property);
        return true;
      },
      deleteProperty: function (target, property) {
        if (typeof property === 'string') {
          assertScopeActive();
          validateWrite(property, null, true);
          var physicalKey = physical(property, true);
          nativeStorage.removeItem(physicalKey);
          noteKeyRemoved(physicalKey);
          notifyLocalChange(nativeStorage, property);
        }
        return true;
      },
      has: function (target, property) {
        return scopeReady && typeof property === 'string' &&
          readValue(property) !== null;
      },
      ownKeys: function () {
        if (!scopeReady) return [];
        return keys().map(function (key) { return storageLogical(key, nativeStorage); });
      },
      getOwnPropertyDescriptor: function (target, property) {
        if (!scopeReady || typeof property !== 'string') return undefined;
        var value = readValue(property);
        if (value === null) return undefined;
        return { configurable: true, enumerable: true, writable: true, value: value };
      },
      defineProperty: function (target, property, descriptor) {
        if (typeof property !== 'string' || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) {
          return false;
        }
        assertScopeActive();
        if (!validateWrite(property, descriptor.value, false)) return true;
        var physicalKey = physical(property, true);
        nativeStorage.setItem(physicalKey, String(descriptor.value));
        noteKeyAdded(physicalKey);
        notifyLocalChange(nativeStorage, property);
        return true;
      }
    });
  }

  function replaceWindowProperty(name, value) {
    try {
      Object.defineProperty(global, name, {
        configurable: true,
        enumerable: true,
        get: function () { return value; }
      });
      return true;
    } catch (error) {
      console.error('[MAO account scope] unable to protect ' + name);
      return false;
    }
  }

  function stopUnsafeAccountPage() {
    invalidateScope();
    try {
      global.stop();
      var blockedPage = '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MAO</title></head><body style="margin:0;padding:12vh 8vw;font:16px/1.8 -apple-system,BlinkMacSystemFont,sans-serif;color:#222;background:#f7f7f8"><h2>账号数据隔离暂不可用</h2><p>为保护不同账号的私人数据，MAO 已阻止打开此页面。请更新浏览器后重试，或联系创作者。</p></body>';
      // Chromium can ignore document.open() while a parser-blocking script runs.
      if (document.documentElement && typeof document.documentElement.innerHTML === 'string') {
        document.documentElement.lang = 'zh-CN';
        document.documentElement.innerHTML = blockedPage;
      } else {
        document.open();
        document.write('<!doctype html><html lang="zh-CN">' + blockedPage + '</html>');
        document.close();
      }
    } catch (error) {}
  }

  var rawLocalStorage;
  var rawSessionStorage;
  try {
    rawLocalStorage = global.localStorage;
    rawSessionStorage = global.sessionStorage;
    // Getting a Storage object alone does not prove that reads are allowed.
    // Verify a non-mutating operation before installing either namespace.
    void rawLocalStorage.length;
    void rawSessionStorage.length;
    rawLocalStorage.key(0);
    readMaskManifest(rawLocalStorage);
    rawSessionStorage.key(0);
    if (!replaceWindowProperty('localStorage', scopedStorage(rawLocalStorage))) {
      stopUnsafeAccountPage();
      return;
    }
    if (!replaceWindowProperty('sessionStorage', scopedStorage(rawSessionStorage))) {
      stopUnsafeAccountPage();
      return;
    }
  } catch (error) {
    console.error('[MAO account scope] storage namespace unavailable');
    stopUnsafeAccountPage();
    return;
  }

  // Native storage events are shared across same-origin tabs. Hide events
  // from other MAO namespaces so a page cannot read another account's changed
  // key/value through the StorageEvent payload.
  if (global.addEventListener) {
    global.addEventListener('storage', function (event) {
      // Bust unconditionally: under double wrapping the outer layer's
      // rawLocalStorage is the inner proxy, so storageArea (the native
      // object) never matches it and a guarded bust would never run.
      bustKeyCaches();
      if (event.storageArea !== rawLocalStorage && event.storageArea !== rawSessionStorage) return;
      if (event.storageArea === rawLocalStorage && (!event.key || event.key === prefix + MASK_MANIFEST)) {
        maskContextFresh();
        if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
        return;
      }
      if (!event.key || (storageLogical(event.key,event.storageArea) === null && !(maskContext && event.storageArea === rawLocalStorage && accountGlobalKeys.has(event.key.slice(prefix.length)) && event.key.indexOf(prefix) === 0))) {
        if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
      }
    }, true);
  }

  // 失效前已打开的句柄必须一并守卫：IDBDatabase.transaction / objectStore 的读写、
  // Cache 的 put/add/delete/match 在会话失效后立即拒绝，不能只拦 open()。
  function defineGuarded(target, name, impl) {
    try {
      Object.defineProperty(target, name, { configurable: true, writable: true, value: impl });
    } catch (error) {
      try { target[name] = impl; } catch (assignError) {}
    }
    return target;
  }

  function guardObjectStore(store) {
    ['get', 'getAll', 'getAllKeys', 'count', 'put', 'add', 'delete', 'clear',
      'openCursor', 'openKeyCursor'].forEach(function (method) {
      if (!store || typeof store[method] !== 'function') return;
      var native = store[method];
      defineGuarded(store, method, function () {
        assertScopeActive();
        return native.apply(store, arguments);
      });
    });
    return store;
  }

  function guardTransaction(tx) {
    if (!tx || typeof tx.objectStore !== 'function') return tx;
    var nativeObjectStore = tx.objectStore;
    defineGuarded(tx, 'objectStore', function () {
      assertScopeActive();
      return guardObjectStore(nativeObjectStore.apply(tx, arguments));
    });
    return tx;
  }

  function guardDatabase(db) {
    if (!db || db.__maoScopeGuarded) return db;
    var nativeTransaction = db.transaction;
    if (typeof nativeTransaction === 'function') {
      defineGuarded(db, 'transaction', function () {
        assertScopeActive();
        return guardTransaction(nativeTransaction.apply(db, arguments));
      });
    }
    try { db.__maoScopeGuarded = true; } catch (error) {}
    return db;
  }

  function guardCache(cache) {
    if (!cache || cache.__maoScopeGuarded) return cache;
    ['put', 'add', 'addAll', 'delete', 'match', 'matchAll', 'keys'].forEach(function (method) {
      if (typeof cache[method] !== 'function') return;
      var native = cache[method];
      defineGuarded(cache, method, function () {
        if (!scopeReady || !maskContextFresh()) return Promise.reject(scopeInactiveError());
        return native.apply(cache, arguments);
      });
    });
    try { cache.__maoScopeGuarded = true; } catch (error) {}
    return cache;
  }

  // Every local IndexedDB database is account-prefixed. The one super-admin
  // deliberately retains the original database names to preserve creator data.
  var nativeIndexedDB;
  try { nativeIndexedDB = global.indexedDB; }
  catch (error) { stopUnsafeAccountPage(); return; }
  if (nativeIndexedDB) {
    var idbProxy = new Proxy(nativeIndexedDB, {
      get: function (target, property) {
        if (property === 'open') return function (name, version) {
          assertScopeActive();
          var nextName = businessPhysical(name);
          var request = version === undefined ? target.open(nextName) : target.open(nextName, version);
          // 登记并守卫已打开的连接：会话失效时统一 close，
          // 且旧句柄上的 transaction()/objectStore 读写立即被拒绝。
          if (request && typeof request.addEventListener === 'function') {
            request.addEventListener('success', function () {
              var db = request.result;
              if (!db) return;
              guardDatabase(db);
              if (!scopeReady || !maskContextFresh()) { try { db.close(); } catch (_) {} return; }
              if (openedDatabases.indexOf(db) === -1) openedDatabases.push(db);
            });
          }
          return request;
        };
        if (property === 'deleteDatabase') return function (name) {
          assertScopeActive();
          return target.deleteDatabase(businessPhysical(name));
        };
        if (property === 'databases' && typeof target.databases === 'function') {
          return function () {
            if (!scopeReady || !maskContextFresh()) return Promise.reject(scopeInactiveError());
            return target.databases().then(function (items) {
              return items.filter(function (item) {
                return businessLogical(String(item.name || '')) !== null;
              }).map(function (item) {
                return { name: businessLogical(String(item.name)), version: item.version };
              });
            });
          };
        }
        var value = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      }
    });
    if (!replaceWindowProperty('indexedDB', idbProxy)) {
      stopUnsafeAccountPage();
      return;
    }
  } else {
    stopUnsafeAccountPage();
    return;
  }

  // Imported fonts and user-generated style assets also use CacheStorage from pages.
  // Prefix page-created named caches while leaving the service worker's own shell cache
  // untouched (the service worker has a separate global scope).
  var nativeCaches;
  try { nativeCaches = global.caches; }
  catch (error) { stopUnsafeAccountPage(); return; }
  if (nativeCaches) {
    var cacheProxy = new Proxy(nativeCaches, {
      get: function (target, property) {
        if (property === 'open') return function (name) {
          if (!scopeReady || !maskContextFresh()) return Promise.reject(scopeInactiveError());
          return target.open(businessPhysical(name)).then(guardCache);
        };
        if (property === 'delete') return function (name) {
          if (!scopeReady || !maskContextFresh()) return Promise.reject(scopeInactiveError());
          return target.delete(businessPhysical(name));
        };
        if (property === 'has') return function (name) {
          if (!scopeReady || !maskContextFresh()) return Promise.reject(scopeInactiveError());
          return target.has(businessPhysical(name));
        };
        if (property === 'keys') return function () {
          if (!scopeReady || !maskContextFresh()) return Promise.reject(scopeInactiveError());
          return target.keys().then(function (items) {
            return items.filter(function (name) { return businessLogical(name) !== null; })
              .map(function (name) { return businessLogical(name); });
          });
        };
        // CacheStorage.match() searches the origin-wide cache list by
        // default. Walk only this account's physical caches so a shared shell
        // cache or another account's Cache cannot leak a private Response.
        if (property === 'match') return function (request, options) {
          if (!scopeReady || !maskContextFresh()) return Promise.reject(scopeInactiveError());
          var queryOptions = options ? Object.assign({}, options) : {};
          return target.keys().then(function (items) {
            var scopedNames = items.filter(function (name) { return businessLogical(name) !== null; });
            return scopedNames.reduce(function (chain, name) {
              return chain.then(function (found) {
                if (!scopeReady || !maskContextFresh()) throw scopeInactiveError();
                if (found) return found;
                return target.open(name).then(function (cache) {
                  return cache.match(request, queryOptions);
                });
              });
            }, Promise.resolve(null));
          });
        };
        var value = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      }
    });
    if (!replaceWindowProperty('caches', cacheProxy)) {
      stopUnsafeAccountPage();
      return;
    }
  } else {
    stopUnsafeAccountPage();
    return;
  }

  publishReadyScope();

})(window);
