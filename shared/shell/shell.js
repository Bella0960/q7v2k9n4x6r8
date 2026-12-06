/* ARCH-003 V2.0 — opt-in, brandless shell measurements.
 *
 * Load order: shared/shell/platform/web.js may be loaded first. This file also
 * has a small web fallback so it remains usable on its own in classic scripts.
 *
 * The shell owns exactly six root custom properties:
 *   --mao-inset-top/right/bottom/left : physical safe-area insets (px)
 *   --mao-viewport-h                  : visual viewport height (px)
 *   --mao-kb-h                        : occluded keyboard height (px)
 *
 * It never adds padding to page chrome, scales the document, creates a status
 * bar, moves existing DOM, or consumes an inset on behalf of an application.
 * A page/edge chooses one consumer explicitly with data-mao-safe-* (shell.css).
 */
(function (global) {
  'use strict';

  var VERSION = '1.0.0';
  var INSET_KEYS = ['top', 'right', 'bottom', 'left'];
  var VIEWPORT_KEYS = [
    'width', 'height', 'viewportH', 'layoutWidth', 'layoutHeight',
    'offsetTop', 'offsetLeft', 'scale', 'kbH'
  ];

  var state = {
    initialized: false,
    root: null,
    platform: null,
    viewport: null,
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
    viewportListeners: [],
    lifecycleListeners: [],
    stopViewport: null,
    stopLifecycle: null,
    lastLifecycle: null
  };

  function doc() {
    return global.document || null;
  }

  function number(value, fallback) {
    var n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  }

  function zeroInsets() {
    return { top: 0, right: 0, bottom: 0, left: 0 };
  }

  function normalizeInsets(value) {
    var source = value && typeof value === 'object' ? value : {};
    var nested = source.insets && typeof source.insets === 'object' ? source.insets : source;
    var out = zeroInsets();
    INSET_KEYS.forEach(function (key) {
      out[key] = number(nested[key], 0);
    });
    return out;
  }

  function normalizeViewport(value) {
    var source = value && typeof value === 'object' ? value : {};
    var height = number(source.height, number(source.viewportH, number(global.innerHeight, 0)));
    var layoutHeight = number(source.layoutHeight, number(global.innerHeight, height));
    var offsetTop = number(source.offsetTop, 0);
    var kbH = source.kbH === undefined && source.keyboardHeight === undefined
      ? Math.max(0, layoutHeight - height - offsetTop)
      : number(source.kbH !== undefined ? source.kbH : source.keyboardHeight, 0);
    return {
      width: number(source.width, number(global.innerWidth, 0)),
      height: height,
      viewportH: number(source.viewportH, height),
      layoutWidth: number(source.layoutWidth, number(global.innerWidth, 0)),
      layoutHeight: layoutHeight,
      offsetTop: offsetTop,
      offsetLeft: number(source.offsetLeft, 0),
      scale: number(source.scale, 1) || 1,
      kbH: kbH
    };
  }

  function readViewportFallback() {
    var vv = global.visualViewport;
    var root = doc() && doc().documentElement;
    var layoutHeight = number(global.innerHeight, root && root.clientHeight ? root.clientHeight : 0);
    var layoutWidth = number(global.innerWidth, root && root.clientWidth ? root.clientWidth : 0);
    var height = vv ? number(vv.height, layoutHeight) : layoutHeight;
    return normalizeViewport({
      width: vv ? vv.width : layoutWidth,
      height: height,
      layoutWidth: layoutWidth,
      layoutHeight: layoutHeight,
      offsetTop: vv ? vv.offsetTop : 0,
      offsetLeft: vv ? vv.offsetLeft : 0,
      scale: vv ? vv.scale : 1,
      kbH: Math.max(0, layoutHeight - height - (vv ? number(vv.offsetTop, 0) : 0))
    });
  }

  function readInsetsFallback() {
    var documentNode = doc();
    if (!documentNode || typeof documentNode.createElement !== 'function') return zeroInsets();
    var probe = documentNode.createElement('div');
    if (!probe || !probe.style) return zeroInsets();
    probe.setAttribute('data-mao-inset-probe', '');
    var style = probe.style;
    style.position = 'fixed';
    style.left = '0';
    style.top = '0';
    style.width = '0';
    style.height = '0';
    style.margin = '0';
    style.padding = '0';
    style.border = '0';
    style.visibility = 'hidden';
    style.pointerEvents = 'none';
    style.overflow = 'hidden';
    try {
      style.paddingTop = 'env(safe-area-inset-top, 0px)';
      style.paddingRight = 'env(safe-area-inset-right, 0px)';
      style.paddingBottom = 'env(safe-area-inset-bottom, 0px)';
      style.paddingLeft = 'env(safe-area-inset-left, 0px)';
    } catch (_error) { /* CSSOM may reject env() in a non-browser harness. */ }

    var parent = documentNode.body || documentNode.documentElement;
    if (!parent || typeof parent.appendChild !== 'function') return zeroInsets();
    var attached = false;
    var computed = null;
    try {
      parent.appendChild(probe);
      attached = true;
      if (typeof global.getComputedStyle === 'function') computed = global.getComputedStyle(probe);
      else if (documentNode.defaultView && typeof documentNode.defaultView.getComputedStyle === 'function') {
        computed = documentNode.defaultView.getComputedStyle(probe);
      }
      if (!computed) return zeroInsets();
      return normalizeInsets({
        top: parseFloat(computed.paddingTop),
        right: parseFloat(computed.paddingRight),
        bottom: parseFloat(computed.paddingBottom),
        left: parseFloat(computed.paddingLeft)
      });
    } catch (_error) {
      return zeroInsets();
    } finally {
      if (attached && probe.parentNode === parent && typeof parent.removeChild === 'function') {
        try { parent.removeChild(probe); } catch (_error) { /* best effort */ }
      }
    }
  }

  function resolvePlatform(candidate) {
    return candidate || state.platform || global.MaoPlatformWeb ||
      global.MAOPlatformWeb || global.MaoPlatform || null;
  }

  function readPlatformViewport(platform) {
    if (platform) {
      if (typeof platform.readViewport === 'function') return platform.readViewport();
      if (typeof platform.getViewport === 'function') return platform.getViewport();
    }
    return readViewportFallback();
  }

  function readPlatformInsets(platform) {
    if (platform) {
      if (typeof platform.getInsets === 'function') return platform.getInsets();
      if (typeof platform.readSafeAreaInsets === 'function') return platform.readSafeAreaInsets();
    }
    return readInsetsFallback();
  }

  function setRootProperty(name, value) {
    if (!state.root || !state.root.style || typeof state.root.style.setProperty !== 'function') return;
    try { state.root.style.setProperty(name, value); } catch (_error) { /* read-only root in tests */ }
  }

  function applyMetrics(viewport, insets) {
    state.viewport = normalizeViewport(viewport);
    state.insets = normalizeInsets(insets);
    INSET_KEYS.forEach(function (key) {
      setRootProperty('--mao-inset-' + key, state.insets[key] + 'px');
    });
    setRootProperty('--mao-viewport-h', state.viewport.height + 'px');
    setRootProperty('--mao-kb-h', state.viewport.kbH + 'px');
    return snapshot();
  }

  function measure() {
    var platform = resolvePlatform();
    var viewport;
    var insets;
    try { viewport = readPlatformViewport(platform); } catch (_error) { viewport = readViewportFallback(); }
    try { insets = readPlatformInsets(platform); } catch (_error) { insets = zeroInsets(); }
    return applyMetrics(viewport, insets);
  }

  function snapshot() {
    var viewport = state.viewport || normalizeViewport(null);
    var result = {
      type: 'viewport',
      width: viewport.width,
      height: viewport.height,
      viewportH: viewport.viewportH,
      layoutWidth: viewport.layoutWidth,
      layoutHeight: viewport.layoutHeight,
      offsetTop: viewport.offsetTop,
      offsetLeft: viewport.offsetLeft,
      scale: viewport.scale,
      kbH: viewport.kbH,
      keyboardHeight: viewport.kbH,
      insets: {
        top: state.insets.top,
        right: state.insets.right,
        bottom: state.insets.bottom,
        left: state.insets.left
      }
    };
    INSET_KEYS.forEach(function (key) { result['inset' + key.charAt(0).toUpperCase() + key.slice(1)] = state.insets[key]; });
    return result;
  }

  function on(target, type, handler) {
    if (!target || typeof target.addEventListener !== 'function') return function () {};
    target.addEventListener(type, handler);
    return function () {
      if (typeof target.removeEventListener === 'function') target.removeEventListener(type, handler);
    };
  }

  function ensureViewportSubscription() {
    if (state.stopViewport) return;
    var platform = resolvePlatform();
    if (platform && typeof platform.subscribeViewport === 'function') {
      state.stopViewport = platform.subscribeViewport(function (viewport, insets) {
        var next = applyMetrics(viewport, insets);
        emitViewport(next);
      });
      return;
    }

    var scheduled = false;
    function update() {
      scheduled = false;
      emitViewport(measure());
    }
    function schedule() {
      if (scheduled) return;
      scheduled = true;
      if (typeof global.requestAnimationFrame === 'function') global.requestAnimationFrame(update);
      else update();
    }
    var cleanups = [
      on(global, 'resize', schedule),
      on(global, 'orientationchange', schedule)
    ];
    var vv = global.visualViewport;
    if (vv) {
      cleanups.push(on(vv, 'resize', schedule));
      cleanups.push(on(vv, 'scroll', schedule));
    }
    state.stopViewport = function () {
      cleanups.forEach(function (stop) { try { stop(); } catch (_error) { /* ignore */ } });
    };
  }

  function lifecyclePayload(event) {
    var documentNode = doc();
    var type = event && event.type ? event.type : 'change';
    if (type === 'visibilitychange' && documentNode) {
      type = documentNode.visibilityState === 'hidden' ? 'hidden' : 'visible';
    }
    return {
      type: type,
      persisted: !!(event && event.persisted),
      visibilityState: documentNode ? documentNode.visibilityState : undefined
    };
  }

  function ensureLifecycleSubscription() {
    if (state.stopLifecycle) return;
    var platform = resolvePlatform();
    if (platform && typeof platform.subscribeLifecycle === 'function') {
      state.stopLifecycle = platform.subscribeLifecycle(function (payload) {
        if (!payload || payload.type === 'pageshow' || payload.type === 'visible' || payload.type === 'resume') {
          measure();
        }
        state.lastLifecycle = payload;
        emitLifecycle(payload);
      });
      return;
    }

    var cleanups = [];
    function handler(event) {
      var payload = lifecyclePayload(event);
      if (payload.type === 'pageshow' || payload.type === 'visible' || payload.type === 'resume') measure();
      state.lastLifecycle = payload;
      emitLifecycle(payload);
    }
    ['pageshow', 'pagehide', 'visibilitychange', 'freeze', 'resume'].forEach(function (type) {
      cleanups.push(on(type === 'visibilitychange' ? doc() : global, type, handler));
    });
    state.stopLifecycle = function () {
      cleanups.forEach(function (stop) { try { stop(); } catch (_error) { /* ignore */ } });
    };
  }

  function emitViewport(payload) {
    var listeners = state.viewportListeners.slice();
    listeners.forEach(function (listener) {
      try { listener(payload, state.viewport, state.insets); } catch (_error) { /* isolate subscribers */ }
    });
  }

  function emitLifecycle(payload) {
    var listeners = state.lifecycleListeners.slice();
    listeners.forEach(function (listener) {
      try { listener(payload); } catch (_error) { /* isolate subscribers */ }
    });
  }

  function init(options) {
    var settings = options && typeof options === 'object' ? options : {};
    if (!state.platform) state.platform = resolvePlatform(settings.platform);
    if (!state.root) {
      state.root = settings.root && settings.root.style ? settings.root : (doc() && doc().documentElement);
    }
    if (!state.initialized) {
      state.initialized = true;
      measure();
      ensureViewportSubscription();
      ensureLifecycleSubscription();
    } else {
      measure();
    }
    return api;
  }

  function getInsets() {
    var snapshotValue = measure();
    return {
      top: snapshotValue.insets.top,
      right: snapshotValue.insets.right,
      bottom: snapshotValue.insets.bottom,
      left: snapshotValue.insets.left
    };
  }

  function getViewport() {
    return measure();
  }

  function subscribeViewport(listener) {
    if (typeof listener !== 'function') return function () {};
    state.viewportListeners.push(listener);
    ensureViewportSubscription();
    var active = true;
    return function unsubscribe() {
      if (!active) return;
      active = false;
      var index = state.viewportListeners.indexOf(listener);
      if (index >= 0) state.viewportListeners.splice(index, 1);
    };
  }

  function subscribeLifecycle(listener) {
    if (typeof listener !== 'function') return function () {};
    state.lifecycleListeners.push(listener);
    ensureLifecycleSubscription();
    var active = true;
    return function unsubscribe() {
      if (!active) return;
      active = false;
      var index = state.lifecycleListeners.indexOf(listener);
      if (index >= 0) state.lifecycleListeners.splice(index, 1);
    };
  }

  function getCapabilities() {
    var platform = resolvePlatform();
    var capabilities = {};
    if (platform && typeof platform.getCapabilities === 'function') {
      try { capabilities = platform.getCapabilities() || {}; } catch (_error) { capabilities = {}; }
    }
    if (capabilities.standalone === undefined) {
      try {
        capabilities.standalone = !!(global.navigator && global.navigator.standalone === true) ||
          (typeof global.matchMedia === 'function' && global.matchMedia('(display-mode: standalone)').matches === true);
      } catch (_error) { capabilities.standalone = false; }
    }
    return {
      platform: capabilities.platform || 'web',
      standalone: !!capabilities.standalone,
      contractVersion: capabilities.contractVersion || VERSION,
      shellContractVersion: VERSION,
      initialized: state.initialized,
      visualViewport: capabilities.visualViewport !== undefined
        ? !!capabilities.visualViewport : !!global.visualViewport,
      safeAreaEnv: capabilities.safeAreaEnv !== false,
      keyboardMetrics: capabilities.keyboardMetrics !== undefined
        ? !!capabilities.keyboardMetrics : !!global.visualViewport,
      lifecycle: capabilities.lifecycle !== false,
      historyBack: !!capabilities.historyBack,
      nativeBack: !!capabilities.nativeBack
    };
  }

  function handleBack(event) {
    var manager = global.MaoLayerManager || global.MAOLayerManager || global.LayerManager;
    if (!manager || typeof manager.handleBack !== 'function') return false;
    return manager.handleBack(event) === true;
  }

  function destroy() {
    if (typeof state.stopViewport === 'function') state.stopViewport();
    if (typeof state.stopLifecycle === 'function') state.stopLifecycle();
    state.stopViewport = null;
    state.stopLifecycle = null;
    state.viewportListeners.length = 0;
    state.lifecycleListeners.length = 0;
    state.initialized = false;
    if (state.root && state.root.style && typeof state.root.style.removeProperty === 'function') {
      ['top', 'right', 'bottom', 'left'].forEach(function (key) {
        try { state.root.style.removeProperty('--mao-inset-' + key); } catch (_error) { /* ignore */ }
      });
      try { state.root.style.removeProperty('--mao-viewport-h'); } catch (_error) { /* ignore */ }
      try { state.root.style.removeProperty('--mao-kb-h'); } catch (_error) { /* ignore */ }
    }
    state.root = null;
    state.platform = null;
  }

  var api = Object.freeze({
    version: VERSION,
    contractVersion: VERSION,
    init: init,
    refresh: measure,
    measure: measure,
    getInsets: getInsets,
    readSafeAreaInsets: getInsets,
    getViewport: getViewport,
    subscribeViewport: subscribeViewport,
    subscribeLifecycle: subscribeLifecycle,
    getCapabilities: getCapabilities,
    handleBack: handleBack,
    destroy: destroy
  });

  global.MaoShell = api;
  global.MAOShell = api;
  global.MaoShellRuntime = api;
  if (typeof globalThis !== 'undefined' && globalThis !== global) {
    globalThis.MaoShell = api;
    globalThis.MAOShell = api;
    globalThis.MaoShellRuntime = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
