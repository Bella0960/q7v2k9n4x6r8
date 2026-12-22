/* ARCH-003 Global App Shell — runtime.
 *
 * Opt-in: does nothing at all unless <html data-shell="1">.
 * Responsibilities (and nothing else):
 *   1. Keep --sys-shell-vh / --sys-keyboard-inset in sync with visualViewport so
 *      the composer stays above the keyboard and the shell never grows past the
 *      visible area.
 *   2. Enforce a single scroll owner inside the shell and report violations.
 *   3. Own the overlay stack (Escape / back button closes the top layer only).
 *   4. Broadcast page lifecycle so pages can stop timers, RAF and snowfall when
 *      hidden instead of each feature inventing its own listener.
 *
 * No framework, no build step, no DOM restyling beyond the classes listed above.
 */
(function (root) {
  'use strict';
  var doc = root.document;
  var html = doc && doc.documentElement;
  if (!html || html.getAttribute('data-shell') !== '1') return;
  if (root.MAOAppShell) return;

  var api = {
    version: 'arch-003.1',
    ready: false,
    layers: [],
    scrollOwners: 0,
    conflicts: []
  };

  /* ---------- 1. viewport metrics ---------- */
  var vv = root.visualViewport;
  var rafPending = false, normalHeight = 0, normalWidth = 0, keyboardOpen = false;

  function editingFocus() {
    var el = doc.activeElement;
    return !!(el && !el.disabled && !el.readOnly && el.getAttribute('inputmode') !== 'none' &&
      (el.isContentEditable || el.tagName === 'TEXTAREA' ||
        (el.tagName === 'INPUT' && /^(text|search|email|url|tel|password|number)$/i.test(el.type || 'text'))));
  }

  function syncMetrics() {
    rafPending = false;
    var height = (vv && vv.height) || root.innerHeight || 0;
    var width = (vv && vv.width) || root.innerWidth || 0;
    var offsetTop = (vv && vv.offsetTop) || 0;
    var edit = editingFocus(), scale = (vv && vv.scale) || 1;
    // The visual viewport can also shrink from browser chrome or pinch zoom.
    // Keep a non-keyboard height per orientation, including resize-content engines.
    if (Math.abs(scale - 1) < .01) {
      if (!normalHeight || Math.abs(width - normalWidth) > 8) {
        normalWidth = width;
        normalHeight = edit ? Math.max(height, root.innerHeight || height) : height;
        keyboardOpen = false;
      }
      var delta = Math.max(0, normalHeight - height);
      keyboardOpen = (edit || keyboardOpen) && delta >= (keyboardOpen ? 80 : 120);
      if (!keyboardOpen) normalHeight = height;
    }
    if (height > 0) html.style.setProperty('--sys-shell-vh', Math.round(height) + 'px');
    html.style.setProperty('--sys-shell-normal-vh', Math.round(normalHeight || height) + 'px');
    html.style.setProperty('--sys-keyboard-inset', Math.round(keyboardOpen ? Math.max(0, normalHeight - height - offsetTop) : 0) + 'px');
    html.setAttribute('data-shell-keyboard', keyboardOpen ? 'open' : 'closed');
  }

  function scheduleMetrics() {
    if (rafPending) return;
    rafPending = true;
    (root.requestAnimationFrame || function (fn) { setTimeout(fn, 16); })(syncMetrics);
  }

  if (vv) {
    vv.addEventListener('resize', scheduleMetrics, { passive: true });
    vv.addEventListener('scroll', scheduleMetrics, { passive: true });
  }
  root.addEventListener('resize', scheduleMetrics, { passive: true });
  root.addEventListener('orientationchange', scheduleMetrics, { passive: true });
  doc.addEventListener('focusin', scheduleMetrics);
  doc.addEventListener('focusout', scheduleMetrics);

  /* ---------- 2. single scroll owner ---------- */
  function auditScrollOwners() {
    var candidates = [].slice.call(doc.querySelectorAll('.sys-scroll'));
    var owners = candidates.filter(function (el) {
      var style = root.getComputedStyle(el);
      var scrollable = /(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1;
      return scrollable;
    });
    api.scrollOwners = owners.length;
    api.conflicts = owners.slice(1).map(function (el) {
      return el.id || el.className;
    });
    candidates.forEach(function (el) {
      if (owners.length > 1 && owners[0] !== el && owners.indexOf(el) !== -1) {
        el.setAttribute('data-sys-scroll-conflict', '1');
      } else {
        el.removeAttribute('data-sys-scroll-conflict');
      }
      el.toggleAttribute('data-sys-scroll-primary', el === owners[0]);
    });
    if (owners.length > 1 && root.console && root.console.warn) {
      root.console.warn('[shell] more than one scrolling container:', api.conflicts.join(', '));
    }
    return api.scrollOwners;
  }

  /* ---------- 3. overlay stack ---------- */
  var scrims = new WeakMap();
  var pendingBack = false;
  var forward = [];
  var serial = 0;
  var session = Date.now() + '-';

  function ownsEntry(record) {
    return record && record.id && history.state && history.state.maoShell === record.id;
  }

  root.addEventListener('popstate', function () {
    if (pendingBack) {
      pendingBack = false;
      return;
    }
    // Replay only entries owned by this document. A new push discards
    // the browser's forward branch and its corresponding callbacks.
    var next = forward[forward.length - 1];
    if (ownsEntry(next)) {
      forward.pop();
      present(next.el, next);
      return;
    }
    var layer = topLayer();
    if (layer && !ownsEntry(scrims.get(layer))) dismiss(layer);
  });

  function topLayer() { return api.layers[api.layers.length - 1] || null; }

  function onKeydown(event) {
    if (event.key !== 'Escape' || event.repeat || !topLayer()) return;
    event.preventDefault();
    api.closeLayer();
  }

  api.openLayer = function (el, options) {
    if (pendingBack || !el || api.layers.indexOf(el) !== -1) return false;
    options = options || {};
    var record = {
      el: el, id: session + (++serial), options: options,
      previous: options.trigger || doc.activeElement
    };
    history.pushState(Object.assign({}, history.state, { maoShell: record.id }), '');
    forward.length = 0;
    return present(el, record);
  };

  // Opt in only on pages with a single known root dialog. Reload loses
  // the in-memory callbacks, but the browser still owns the history entry.
  api.restoreRootLayer = function (el, options) {
    var id = history.state && history.state.maoShell;
    if (!el || pendingBack || topLayer() || typeof id !== 'string' ||
        !/^\d+-\d+$/.test(id)) return false;
    options = options || {};
    return present(el, {
      el: el, id: id, options: options,
      previous: options.trigger || doc.activeElement
    });
  };

  function present(el, record) {
    var options = record.options;
    if (options.onOpen) options.onOpen();
    el.setAttribute('data-sys-layer', 'open');
    el.setAttribute('role', el.getAttribute('role') || 'dialog');
    el.setAttribute('aria-modal', 'true');
    api.layers.push(el);
    scrims.set(el, record);
    var scroller = el.hasAttribute('data-sys-sheet-scroll')
      ? el
      : el.querySelector('[data-sys-sheet-scroll]');
    if (scroller) scroller.scrollTop = 0;
    if (options.focus !== false) {
      var target = el.querySelector('[autofocus], button, input, textarea, [tabindex]:not([tabindex="-1"])');
      if (target && target.focus) target.focus({ preventScroll: true });
    }
    html.setAttribute('data-shell-layer', 'open');
    return true;
  };

  api.closeLayer = function (el) {
    var layer = el || topLayer();
    if (!layer) return false;
    var index = api.layers.indexOf(layer);
    if (index !== api.layers.length - 1 || pendingBack) return false;
    if (ownsEntry(scrims.get(layer))) {
      pendingBack = true;
      history.back();
    }
    return dismiss(layer);
  };

  function dismiss(layer) {
    var index = api.layers.length - 1;
    api.layers.splice(index, 1);
    layer.removeAttribute('data-sys-layer');
    if (!api.layers.length) html.removeAttribute('data-shell-layer');
    var record = scrims.get(layer);
    if (record) {
      forward.push(record);
      if (record.options.onClose) record.options.onClose();
      if (record.previous && record.previous.focus) record.previous.focus({ preventScroll: true });
    }
    return true;
  };

  api.closeAllLayers = function () {
    var depth = api.layers.length;
    if (pendingBack || !depth) return;
    if (ownsEntry(scrims.get(topLayer()))) {
      pendingBack = true;
      history.go(-depth);
    }
    while (api.layers.length) dismiss(topLayer());
  };

  /* ---------- 4. lifecycle ---------- */
  function pause(reason) {
    html.setAttribute('data-sys-paused', '1');
    doc.dispatchEvent(new CustomEvent('maoshell:pause', { detail: { reason: reason } }));
  }

  function resume(reason) {
    html.removeAttribute('data-sys-paused');
    syncMetrics();
    doc.dispatchEvent(new CustomEvent('maoshell:resume', { detail: { reason: reason } }));
  }

  doc.addEventListener('visibilitychange', function () {
    if (doc.visibilityState === 'hidden') pause('hidden');
    else resume('visible');
  });
  root.addEventListener('pagehide', function () { pause('pagehide'); });
  root.addEventListener('pageshow', function (event) {
    resume(event.persisted ? 'bfcache' : 'pageshow');
  });

  /* ---------- boot ---------- */
  var auditQueued = false;
  function scheduleAudit() {
    if (auditQueued) return;
    auditQueued = true;
    (root.requestAnimationFrame || function (fn) { setTimeout(fn, 16); })(function () {
      auditQueued = false;
      auditScrollOwners();
    });
  }

  function boot() {
    syncMetrics();
    auditScrollOwners();
    doc.addEventListener('keydown', onKeydown);

    // Content arrives after boot (history render, streaming, windowing), so the
    // scroll-owner audit has to re-run on real content changes, not once at DOM ready.
    if (root.MutationObserver) {
      var observer = new MutationObserver(scheduleAudit);
      observer.observe(doc.body, {
        subtree: true, childList: true, characterData: true,
        attributes: true, attributeFilter: ['class', 'style', 'hidden']
      });
    }
    root.addEventListener('resize', scheduleAudit);
    doc.addEventListener('load', scheduleAudit, true);
    doc.addEventListener('maoshell:layersettled', scheduleAudit);
    html.setAttribute('data-shell-ready', '1');
    api.ready = true;
    doc.dispatchEvent(new CustomEvent('maoshell:ready', { detail: { version: api.version } }));
  }

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  api.syncMetrics = syncMetrics;
  api.auditScrollOwners = auditScrollOwners;
  api.pause = pause;
  api.resume = resume;
  root.MAOAppShell = api;
})(window);
