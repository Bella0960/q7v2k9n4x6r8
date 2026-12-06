/* ARCH-003 V2.0 — Web platform adapter (classic script, no dependencies).
 *
 * Coordinate system:
 * - inset-* are physical safe-area insets only. They never include the keyboard.
 * - viewport width/height come from visualViewport in CSS pixels when available.
 * - kbH is the occluded layout-viewport height, not a safe-area inset.
 * - offsetTop/offsetLeft are panning offsets and must not be written as insets.
 *
 * This module measures on demand. It does not create a status bar, scale the
 * page, navigate, or install history/back handlers.
 */
(function (global) {
  'use strict';

  var CONTRACT_VERSION = '1.0.0';
  var listenerSeq = 0;

  function rootDocument() {
    return global.document || null;
  }

  function finiteNonNegative(value, fallback) {
    var number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : fallback;
  }

  function visualViewport() {
    var vv = global.visualViewport;
    return vv && typeof vv === 'object' ? vv : null;
  }

  function readViewport() {
    var vv = visualViewport();
    var doc = rootDocument();
    var root = doc && doc.documentElement;
    var hasLayoutHeight = Number.isFinite(Number(global.innerHeight)) || !!(root && root.clientHeight);
    var layoutHeight = finiteNonNegative(
      global.innerHeight,
      root && root.clientHeight ? root.clientHeight : 0
    );
    var layoutWidth = finiteNonNegative(
      global.innerWidth,
      root && root.clientWidth ? root.clientWidth : 0
    );
    var width = vv ? finiteNonNegative(vv.width, layoutWidth) : layoutWidth;
    var height = vv ? finiteNonNegative(vv.height, layoutHeight) : layoutHeight;
    var offsetTop = vv ? finiteNonNegative(vv.offsetTop, 0) : 0;
    var offsetLeft = vv ? finiteNonNegative(vv.offsetLeft, 0) : 0;
    var keyboardHeight = vv
      ? Math.max(0, layoutHeight - height - offsetTop)
      : 0;

    // Never infer a keyboard when both layout metrics are unavailable.
    if (!hasLayoutHeight) keyboardHeight = 0;

    return {
      width: width,
      height: height,
      viewportH: height,
      layoutWidth: layoutWidth,
      layoutHeight: layoutHeight,
      offsetTop: offsetTop,
      offsetLeft: offsetLeft,
      scale: vv && Number.isFinite(Number(vv.scale)) ? Number(vv.scale) : 1,
      kbH: keyboardHeight
    };
  }

  function readSafeAreaInsets() {
    var empty = { top: 0, right: 0, bottom: 0, left: 0 };
    var doc = rootDocument();
    if (!doc || typeof doc.createElement !== 'function') return empty;

    var probe = doc.createElement('div');
    if (!probe || !probe.style) return empty;
    probe.setAttribute('data-mao-safe-area-probe', '');
    probe.style.position = 'fixed';
    probe.style.left = '0';
    probe.style.top = '0';
    probe.style.width = '0';
    probe.style.height = '0';
    probe.style.margin = '0';
    probe.style.padding = '0';
    probe.style.border = '0';
    probe.style.visibility = 'hidden';
    probe.style.pointerEvents = 'none';
    probe.style.zIndex = '-1';
    probe.style.overflow = 'hidden';
    probe.style.paddingTop = 'env(safe-area-inset-top, 0px)';
    probe.style.paddingRight = 'env(safe-area-inset-right, 0px)';
    probe.style.paddingBottom = 'env(safe-area-inset-bottom, 0px)';
    probe.style.paddingLeft = 'env(safe-area-inset-left, 0px)';

    var parent = doc.body || doc.documentElement;
    if (!parent || typeof parent.appendChild !== 'function') return empty;
    var attached = false;
    var computed = null;
    try {
      parent.appendChild(probe);
      attached = true;
      if (typeof global.getComputedStyle === 'function') {
        computed = global.getComputedStyle(probe);
      } else if (typeof doc.defaultView?.getComputedStyle === 'function') {
        computed = doc.defaultView.getComputedStyle(probe);
      }
      if (!computed) return empty;
      return {
        top: finiteNonNegative(parseFloat(computed.paddingTop || computed.getPropertyValue?.('padding-top')), 0),
        right: finiteNonNegative(parseFloat(computed.paddingRight || computed.getPropertyValue?.('padding-right')), 0),
        bottom: finiteNonNegative(parseFloat(computed.paddingBottom || computed.getPropertyValue?.('padding-bottom')), 0),
        left: finiteNonNegative(parseFloat(computed.paddingLeft || computed.getPropertyValue?.('padding-left')), 0)
      };
    } catch (_error) {
      return empty;
    } finally {
      if (attached && probe.parentNode === parent && typeof parent.removeChild === 'function') {
        try { parent.removeChild(probe); } catch (_error) { /* best effort only */ }
      }
    }
  }

  function getInsets() {
    return readSafeAreaInsets();
  }

  function on(target, type, handler, options) {
    if (!target || typeof target.addEventListener !== 'function') return function () {};
    target.addEventListener(type, handler, options);
    return function () {
      if (typeof target.removeEventListener === 'function') {
        target.removeEventListener(type, handler, options);
      }
    };
  }

  function subscribeViewport(listener) {
    if (typeof listener !== 'function') return function () {};
    var cleanups = [];
    var scheduled = false;
    function emit() {
      scheduled = false;
      try { listener(readViewport(), getInsets()); } catch (_error) { /* subscriber isolation */ }
    }
    function schedule() {
      if (scheduled) return;
      scheduled = true;
      if (typeof global.requestAnimationFrame === 'function') {
        global.requestAnimationFrame(emit);
      } else {
        emit();
      }
    }
    var vv = visualViewport();
    cleanups.push(on(global, 'resize', schedule));
    cleanups.push(on(global, 'orientationchange', schedule));
    if (vv) {
      cleanups.push(on(vv, 'resize', schedule));
      cleanups.push(on(vv, 'scroll', schedule));
    }
    return function unsubscribe() {
      while (cleanups.length) {
        try { cleanups.pop()(); } catch (_error) { /* ignore */ }
      }
    };
  }

  function lifecycleEventName(event) {
    if (event && event.type === 'visibilitychange') {
      var doc = rootDocument();
      return doc && doc.visibilityState === 'hidden' ? 'hidden' : 'visible';
    }
    return event && event.type ? event.type : 'change';
  }

  function subscribeLifecycle(listener) {
    if (typeof listener !== 'function') return function () {};
    var cleanups = [];
    function handler(event) {
      try {
        listener({
          type: lifecycleEventName(event),
          persisted: !!(event && event.persisted),
          visibilityState: rootDocument() ? rootDocument().visibilityState : undefined
        });
      } catch (_error) { /* subscriber isolation */ }
    }
    ['pageshow', 'pagehide', 'visibilitychange', 'freeze', 'resume'].forEach(function (type) {
      cleanups.push(on(type === 'visibilitychange' ? rootDocument() : global, type, handler));
    });
    return function unsubscribe() {
      while (cleanups.length) {
        try { cleanups.pop()(); } catch (_error) { /* ignore */ }
      }
    };
  }

  function isStandalone() {
    try {
      if (global.navigator && global.navigator.standalone === true) return true;
      if (typeof global.matchMedia === 'function') {
        return global.matchMedia('(display-mode: standalone)').matches === true;
      }
    } catch (_error) { /* unsupported media query */ }
    return false;
  }

  function getCapabilities() {
    var vv = visualViewport();
    return {
      platform: 'web',
      contractVersion: CONTRACT_VERSION,
      standalone: isStandalone(),
      visualViewport: !!vv,
      safeAreaEnv: true,
      keyboardMetrics: !!vv,
      lifecycle: true,
      historyBack: false,
      nativeBack: false
    };
  }

  function handleBack() {
    var manager = global.MaoLayerManager || global.LayerManager;
    if (manager && typeof manager.handleBack === 'function') {
      return manager.handleBack() === true;
    }
    return false;
  }

  var api = Object.freeze({
    name: 'web',
    contractVersion: CONTRACT_VERSION,
    readViewport: readViewport,
    getViewport: readViewport,
    readSafeAreaInsets: readSafeAreaInsets,
    getInsets: getInsets,
    subscribeViewport: subscribeViewport,
    subscribeLifecycle: subscribeLifecycle,
    getCapabilities: getCapabilities,
    handleBack: handleBack
  });

  global.MaoPlatformWeb = api;
  global.MAOPlatformWeb = api;
  if (typeof globalThis !== 'undefined' && globalThis !== global) {
    globalThis.MaoPlatformWeb = api;
    globalThis.MAOPlatformWeb = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
