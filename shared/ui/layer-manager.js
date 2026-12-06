/* ARCH-003 V2.0 — explicit modal layer stack (classic script, no dependencies).
 *
 * This module is dormant until open() is called. It never scans existing pages,
 * moves layers, pushes history entries, or intercepts native <dialog> cancel.
 * Existing markup keeps its own visuals and ownership; the manager only adds
 * interaction state, inert background handling, scroll lock and focus restore.
 */
(function (global) {
  'use strict';

  var VERSION = '1.0.0';
  var stack = [];
  var sequence = 0;
  var globalListenersInstalled = false;
  var keyHandler = null;
  var tabHandler = null;
  var seenEscapeEvents = typeof WeakSet === 'function' ? new WeakSet() : null;
  var seenTabEvents = typeof WeakSet === 'function' ? new WeakSet() : null;
  var scrollLock = null;
  var managedInert = [];
  var scrollPosition = null;

  function documentNode() {
    return global.document || null;
  }

  function nodeType(node) {
    return node && typeof node === 'object' ? node.nodeType : undefined;
  }

  function isElement(node) {
    return !!node && nodeType(node) === 1;
  }

  function supportsContains(node, possibleChild) {
    if (!node || !possibleChild) return false;
    if (node === possibleChild) return true;
    if (typeof node.contains === 'function') {
      try { return node.contains(possibleChild); } catch (_error) { return false; }
    }
    var parent = possibleChild.parentNode;
    while (parent) {
      if (parent === node) return true;
      parent = parent.parentNode;
    }
    return false;
  }

  function closestNativeDialog(node) {
    var current = node;
    while (current && isElement(current)) {
      if (current.tagName === 'DIALOG' || current.getAttribute?.('data-mao-native-dialog') === 'true') return current;
      current = current.parentNode;
    }
    return null;
  }

  function isNativeDialogElement(element) {
    return isElement(element) && (
      String(element.tagName || '').toUpperCase() === 'DIALOG' ||
      element.getAttribute('data-mao-native-dialog') === 'true'
    );
  }

  function openNativeDialogs() {
    var doc = documentNode();
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];
    try {
      return Array.prototype.slice.call(doc.querySelectorAll('dialog[open], [data-mao-native-dialog][open]'));
    } catch (_error) {
      return [];
    }
  }

  function nativeDialogHasPriority(event) {
    var target = event && event.target;
    if (target && closestNativeDialog(target)) return true;
    // A native modal dialog may own the keydown/cancel path even when the event
    // target is document/body in a non-standard test harness.
    return openNativeDialogs().length > 0;
  }

  function resolveElement(target) {
    if (isElement(target)) return target;
    var doc = documentNode();
    if (typeof target === 'string' && doc && typeof doc.getElementById === 'function') {
      var byId = doc.getElementById(target);
      if (byId) return byId;
    }
    if (target && isElement(target.element)) return target.element;
    if (target && isElement(target.node)) return target.node;
    if (target && isElement(target.layer)) return target.layer;
    return null;
  }

  function recordFor(target) {
    if (!target) return null;
    if (target.__maoLayerRecord && stack.indexOf(target.__maoLayerRecord) >= 0) {
      return target.__maoLayerRecord;
    }
    if (typeof target === 'object' && target.id !== undefined) {
      for (var k = stack.length - 1; k >= 0; k--) {
        if (stack[k].id === target.id || stack[k].layerId === target.id) return stack[k];
      }
    }
    for (var i = stack.length - 1; i >= 0; i--) {
      var record = stack[i];
      if (record === target || record.element === target || record.id === target ||
          record.layerId === target || record === target.record) return record;
    }
    var element = resolveElement(target);
    if (element) {
      for (var j = stack.length - 1; j >= 0; j--) {
        if (stack[j].element === element) return stack[j];
      }
    }
    return null;
  }

  function isOpen(target) {
    return !!recordFor(target);
  }

  function focusableElements(root) {
    if (!isElement(root) || typeof root.querySelectorAll !== 'function') return [];
    var selector = [
      'a[href]', 'button:not([disabled])', 'input:not([disabled])',
      'textarea:not([disabled])', 'select:not([disabled])',
      '[tabindex]:not([tabindex="-1"])', '[contenteditable="true"]'
    ].join(',');
    var nodes;
    try { nodes = root.querySelectorAll(selector); } catch (_error) { return []; }
    return Array.prototype.filter.call(nodes, function (element) {
      if (!isElement(element) || element === root) return false;
      if (element.disabled === true) return false;
      if (element.hidden === true || element.getAttribute('aria-hidden') === 'true') return false;
      if (element.getAttribute('inert') !== null || element.inert === true) return false;
      return typeof element.focus === 'function';
    });
  }

  function isFocusUsable(element) {
    if (!isElement(element) || typeof element.focus !== 'function') return false;
    if (element.disabled === true || element.hidden === true) return false;
    if (!element.parentNode) return false;
    if (element.getAttribute('inert') !== null || element.inert === true) return false;
    var doc = documentNode();
    if (doc && doc.documentElement && !supportsContains(doc.documentElement, element)) return false;
    return true;
  }

  function focusElement(element) {
    if (!element || typeof element.focus !== 'function') return false;
    try {
      element.focus({ preventScroll: true });
      return true;
    } catch (_error) {
      try { element.focus(); return true; } catch (_ignored) { return false; }
    }
  }

  function focusInitial(record) {
    var option = record.options.initialFocus || record.options.focus;
    var target = null;
    if (option) {
      target = option;
      if (typeof option === 'string') {
        target = record.element.querySelector ? record.element.querySelector(option) : null;
        if (!target && documentNode() && typeof documentNode().getElementById === 'function') {
          target = documentNode().getElementById(option.charAt(0) === '#' ? option.slice(1) : option);
        }
      }
    }
    if (!target) {
      var candidates = focusableElements(record.element);
      target = candidates[0] || record.element;
    }
    if (target && typeof target.focus === 'function') focusElement(target);
  }

  function saveAttribute(element, name) {
    var had = element.hasAttribute ? element.hasAttribute(name) : element.getAttribute(name) !== null;
    return {
      had: had,
      value: had ? element.getAttribute(name) : null
    };
  }

  function restoreAttribute(element, name, state) {
    if (!element) return;
    if (state.had) {
      if (typeof element.setAttribute === 'function') element.setAttribute(name, state.value || '');
    } else if (typeof element.removeAttribute === 'function') {
      element.removeAttribute(name);
    }
  }

  function prepareLayer(record) {
    var element = record.element;
    record.saved = {
      hidden: saveAttribute(element, 'hidden'),
      ariaHidden: saveAttribute(element, 'aria-hidden'),
      ariaModal: saveAttribute(element, 'aria-modal'),
      tabindex: saveAttribute(element, 'tabindex'),
      state: saveAttribute(element, 'data-mao-layer-state')
    };
    if (typeof element.removeAttribute === 'function') {
      element.removeAttribute('hidden');
      element.removeAttribute('aria-hidden');
    }
    if ('hidden' in element) element.hidden = false;
    if (record.options.modal !== false && typeof element.setAttribute === 'function') {
      element.setAttribute('aria-modal', 'true');
    }
    if (!element.hasAttribute || !element.hasAttribute('tabindex')) {
      if (typeof element.setAttribute === 'function') element.setAttribute('tabindex', '-1');
    }
    if (typeof element.setAttribute === 'function') {
      element.setAttribute('data-mao-layer-state', 'open');
    }
    element.__maoLayerRecord = record;
  }

  function restoreLayerAttributes(record) {
    var element = record.element;
    var saved = record.saved;
    if (!saved) return;
    restoreAttribute(element, 'hidden', saved.hidden);
    restoreAttribute(element, 'aria-hidden', saved.ariaHidden);
    restoreAttribute(element, 'aria-modal', saved.ariaModal);
    restoreAttribute(element, 'tabindex', saved.tabindex);
    restoreAttribute(element, 'data-mao-layer-state', saved.state);
    if (saved.hidden.had && 'hidden' in element) element.hidden = true;
    else if (!saved.hidden.had && 'hidden' in element) element.hidden = false;
    try { delete element.__maoLayerRecord; } catch (_error) { element.__maoLayerRecord = null; }
  }

  function markInert(element) {
    if (!isElement(element)) return;
    // Reconciliation can revisit a lower layer on every stack change. Its
    // original accessibility state must remain the pre-manager state.
    if (element.__maoInertState) return;
    var previousInert = element.inert === true;
    var inertAttr = saveAttribute(element, 'inert');
    var layerRecord = element.__maoLayerRecord;
    var ariaHidden = layerRecord && layerRecord.saved && layerRecord.saved.ariaHidden
      ? layerRecord.saved.ariaHidden : saveAttribute(element, 'aria-hidden');
    element.__maoInertState = { inert: previousInert, inertAttr: inertAttr, ariaHidden: ariaHidden };
    managedInert.push({
      element: element,
      inert: previousInert,
      inertAttr: inertAttr,
      ariaHidden: ariaHidden
    });
    // If this same element was restored by an earlier reconciliation and its
    // aria-hidden was manager-added, saved state is the original value.
    element.inert = true;
    if (typeof element.setAttribute === 'function') {
      element.setAttribute('inert', '');
      element.setAttribute('aria-hidden', 'true');
    }
  }

  function restoreInert() {
    var entries = managedInert.slice();
    managedInert.length = 0;
    entries.forEach(function (entry) {
      var element = entry.element;
      if (!element) return;
      restoreAttribute(element, 'inert', entry.inertAttr);
      if ('inert' in element) element.inert = entry.inertAttr.had ? true : entry.inert;
      restoreAttribute(element, 'aria-hidden', entry.ariaHidden);
      element.__maoInertState = null;
    });
  }

  function hasActiveRoot(candidate, activeRoots) {
    for (var i = 0; i < activeRoots.length; i++) {
      if (supportsContains(candidate, activeRoots[i])) return true;
    }
    return false;
  }

  function containsActiveRoot(candidate, activeRoots) {
    for (var i = 0; i < activeRoots.length; i++) {
      if (candidate === activeRoots[i] || supportsContains(candidate, activeRoots[i])) return true;
    }
    return false;
  }

  function inertOutside(parent, activeRoots) {
    if (!parent) return;
    var children = parent.children;
    if (!children) {
      // Very small DOM mocks may expose childNodes only.
      children = parent.childNodes;
    }
    if (!children || typeof children.length !== 'number') return;
    Array.prototype.forEach.call(children, function (child) {
      if (!isElement(child)) return;
      var isActive = activeRoots.some(function (root) { return root === child; });
      if (isActive) return;
      if (isNativeDialogElement(child)) return;
      if (hasActiveRoot(child, activeRoots)) {
        // Do not inert an ancestor of an active layer; recurse and mark only
        // sibling subtrees. This also supports layers rendered inside #app.
        inertOutside(child, activeRoots);
      } else {
        markInert(child);
      }
    });
  }

  function reconcileInert() {
    restoreInert();
    var hasModal = stack.some(function (record) {
      return record.managed && record.options.modal !== false;
    });
    if (!hasModal) return;
    // Only the current top layer remains interactive. Lower layers and page
    // siblings are background, even when several layers share the same parent.
    var top = null;
    for (var i = stack.length - 1; i >= 0; i--) {
      if (stack[i].managed) { top = stack[i]; break; }
    }
    if (!top) return;
    var activeRoots = [top.element];
    var doc = documentNode();
    var body = doc && doc.body;
    var root = doc && doc.documentElement;
    if (body) inertOutside(body, activeRoots);
    else if (root) inertOutside(root, activeRoots);
    // If layers are direct children of <html> and body exists, body traversal
    // cannot see them. Mark non-layer root children separately when needed.
    if (root && body && root.children) {
      Array.prototype.forEach.call(root.children, function (child) {
        if (child === body || !isElement(child) || isNativeDialogElement(child)) return;
        if (!containsActiveRoot(child, activeRoots)) markInert(child);
      });
    }
  }

  function setOverflow(element, locked) {
    if (!element || !element.style) return null;
    var style = element.style;
    if (locked) {
      var oldValue = style.overflow || '';
      var oldPriority = '';
      if (typeof style.getPropertyPriority === 'function') {
        try { oldPriority = style.getPropertyPriority('overflow'); } catch (_error) { oldPriority = ''; }
      }
      if (typeof style.setProperty === 'function') {
        style.setProperty('overflow', 'hidden', 'important');
      } else {
        style.overflow = 'hidden';
      }
      return { value: oldValue, priority: oldPriority };
    }
    var saved = element.__maoLayerOverflow;
    if (!saved) return null;
    if (typeof style.setProperty === 'function') {
      style.setProperty('overflow', saved.value, saved.priority || '');
    } else {
      style.overflow = saved.value;
    }
    if (!saved.value && typeof style.removeProperty === 'function') {
      try { style.removeProperty('overflow'); } catch (_error) { /* ignore */ }
    }
    element.__maoLayerOverflow = null;
    return null;
  }

  function reconcileScrollLock() {
    var shouldLock = stack.some(function (record) {
      return record.managed && record.options.modal !== false && record.options.lockScroll !== false;
    });
    var doc = documentNode();
    if (shouldLock && !scrollLock) {
      var locks = [];
      var targets = [];
      if (global.scrollY !== undefined || global.pageYOffset !== undefined) {
        scrollPosition = {
          x: Number(global.scrollX !== undefined ? global.scrollX : global.pageXOffset) || 0,
          y: Number(global.scrollY !== undefined ? global.scrollY : global.pageYOffset) || 0
        };
      }
      if (doc && doc.documentElement && doc.documentElement.style) targets.push(doc.documentElement);
      if (doc && doc.body && doc.body !== doc.documentElement && doc.body.style) targets.push(doc.body);
      targets.forEach(function (target) {
        if (target.__maoLayerOverflow) return;
        var saved = setOverflow(target, true);
        target.__maoLayerOverflow = saved;
        locks.push(target);
      });
      scrollLock = { targets: locks };
    } else if (!shouldLock && scrollLock) {
      scrollLock.targets.forEach(function (target) { setOverflow(target, false); });
      scrollLock = null;
      if (scrollPosition && typeof global.scrollTo === 'function') {
        try { global.scrollTo(scrollPosition.x, scrollPosition.y); } catch (_error) { /* ignore */ }
      }
      scrollPosition = null;
    }
  }

  function notify(type, record) {
    var doc = documentNode();
    var event;
    try {
      if (typeof global.CustomEvent === 'function') {
        event = new global.CustomEvent(type, {
          bubbles: true,
          detail: { id: record.id, layerId: record.layerId, element: record.element }
        });
      } else if (doc && typeof doc.createEvent === 'function') {
        event = doc.createEvent('CustomEvent');
        event.initCustomEvent(type, true, false, { id: record.id, element: record.element });
      }
      if (event && typeof record.element.dispatchEvent === 'function') record.element.dispatchEvent(event);
      if (event && doc && typeof doc.dispatchEvent === 'function') doc.dispatchEvent(event);
    } catch (_error) {
      // Notifications must never break open/close state transitions.
    }
  }

  function installGlobalHandlers() {
    if (globalListenersInstalled) return;
    var doc = documentNode();
    if ((!doc || typeof doc.addEventListener !== 'function') &&
        (!global || typeof global.addEventListener !== 'function')) return;
    keyHandler = function (event) {
      if (!event || event.defaultPrevented === true) return;
      if (seenEscapeEvents) {
        if (seenEscapeEvents.has(event)) return;
        seenEscapeEvents.add(event);
      }
      var key = event.key;
      if (key !== 'Escape' && key !== 'Esc' && event.keyCode !== 27) return;
      if (nativeDialogHasPriority(event)) return;
      var record = topRecord();
      if (!record || !record.managed || record.options.closeOnEsc === false) return;
      if (record.options.modal === false && record.options.closeOnEsc !== true) return;
      if (typeof event.preventDefault === 'function') event.preventDefault();
      if (typeof event.stopPropagation === 'function') event.stopPropagation();
      closeRecord(record, 'escape');
    };
    tabHandler = function (event) {
      if (!event || event.key !== 'Tab' || event.defaultPrevented === true || nativeDialogHasPriority(event)) return;
      if (seenTabEvents) {
        if (seenTabEvents.has(event)) return;
        seenTabEvents.add(event);
      }
      var record = topRecord();
      if (!record || !record.managed || record.options.modal === false) return;
      var focusable = focusableElements(record.element);
      if (!focusable.length) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        focusElement(record.element);
        return;
      }
      var active = doc.activeElement;
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      var inside = supportsContains(record.element, active);
      if (event.shiftKey === true) {
        if (!inside || active === first) {
          if (typeof event.preventDefault === 'function') event.preventDefault();
          focusElement(last);
        }
      } else if (!inside || active === last) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        focusElement(first);
      }
    };
    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('keydown', keyHandler, true);
      doc.addEventListener('keydown', tabHandler, true);
    }
    // Some applications stop propagation at document; the window capture phase
    // is a separate listener, but event identity prevents double handling.
    if (global.addEventListener) {
      global.addEventListener('keydown', keyHandler, true);
      global.addEventListener('keydown', tabHandler, true);
    }
    globalListenersInstalled = true;
  }

  function uninstallGlobalHandlers() {
    if (!globalListenersInstalled) return;
    var doc = documentNode();
    if (doc && typeof doc.removeEventListener === 'function' && keyHandler) {
      doc.removeEventListener('keydown', keyHandler, true);
      doc.removeEventListener('keydown', tabHandler, true);
    }
    if (global.removeEventListener) {
      global.removeEventListener('keydown', keyHandler, true);
      global.removeEventListener('keydown', tabHandler, true);
    }
    globalListenersInstalled = false;
    keyHandler = null;
    tabHandler = null;
  }

  function onBackdropClick(event) {
    var record = this && this.__maoLayerRecord;
    if (!record || stack.indexOf(record) < 0) return;
    if (record.options.closeOnBackdrop === false) return;
    var backdrop = record.options.backdrop && resolveElement(record.options.backdrop);
    var shouldClose = backdrop ? event.target === backdrop :
      event.target === record.element ||
      !!(event.target && event.target.getAttribute &&
        event.target.getAttribute('data-mao-backdrop') !== null);
    if (!shouldClose) return;
    if (event.defaultPrevented === true) return;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    closeRecord(record, 'backdrop');
  }

  function topRecord() {
    while (stack.length) {
      var record = stack[stack.length - 1];
      if (record.native && record.element && record.element.open === false &&
          typeof record.element.close === 'function') {
        stack.pop();
        continue;
      }
      return record;
    }
    return null;
  }

  function open(target, options) {
    var existingById = recordFor(target);
    if (existingById) return existingById.element;
    var element = resolveElement(target);
    if (!element) return null;
    var existing = recordFor(element) || (target && target.id ? recordFor(target.id) : null);
    if (existing) return existing.element;

    var settings = options && typeof options === 'object' ? options : {};
    if (target && typeof target === 'object' && !isElement(target)) {
      settings = {};
      Object.keys(target).forEach(function (key) { settings[key] = target[key]; });
      if (options) Object.keys(options).forEach(function (key) { settings[key] = options[key]; });
      element = resolveElement(target.element || target.node || target.layer);
      if (!element) return null;
    }

    var native = isNativeDialogElement(element);
    var suppliedId = settings.id || (target && !isElement(target) && target.id);
    var layerId = String(suppliedId || element.id || ('mao-layer-' + (++sequence)));
    var duplicate = stack.some(function (record) { return record.layerId === layerId; });
    if (duplicate) return null;

    var record = {
      id: layerId,
      layerId: layerId,
      element: element,
      options: settings,
      native: native,
      managed: !native,
      previousFocus: settings.returnFocus || (global.document && global.document.activeElement) || null,
      saved: null
    };

    if (native) {
      // Native modal dialogs own focus, Escape/cancel, top-layer rendering and
      // accessibility. Track them only for ordering; never set inert/lock or
      // install a cancel/keydown veto on their behalf.
      if (!element.open) {
        if (typeof element.showModal === 'function') {
          try { element.showModal(); } catch (_error) { return null; }
        } else if (typeof element.setAttribute === 'function') {
          element.setAttribute('open', '');
        }
      }
      stack.push(record);
      if (typeof element.addEventListener === 'function') {
        record.onNativeClose = function () { removeRecord(record, false); };
        element.addEventListener('close', record.onNativeClose, { once: true });
      }
      notify('mao:layer-open', record);
      return element;
    }

    prepareLayer(record);
    stack.push(record);
    if (typeof element.addEventListener === 'function') {
      element.addEventListener('click', onBackdropClick);
    }
    installGlobalHandlers();
    reconcileInert();
    reconcileScrollLock();
    focusInitial(record);
    notify('mao:layer-open', record);
    return element;
  }

  function removeRecord(record, restoreFocus) {
    var index = stack.indexOf(record);
    if (index < 0) return false;
    var wasTop = index === stack.length - 1;
    stack.splice(index, 1);

    if (record.native) {
      if (record.onNativeClose && typeof record.element.removeEventListener === 'function') {
        record.element.removeEventListener('close', record.onNativeClose);
      }
      record.onNativeClose = null;
    } else {
      if (typeof record.element.removeEventListener === 'function') {
        record.element.removeEventListener('click', onBackdropClick);
      }
      restoreLayerAttributes(record);
      reconcileInert();
      reconcileScrollLock();
    }

    if (restoreFocus !== false && !record.native && wasTop) {
      var nextTop = topRecord();
      var focusTarget = record.previousFocus;
      if (nextTop && nextTop.managed) {
        if (!isFocusUsable(focusTarget) || !supportsContains(nextTop.element, focusTarget)) {
          var candidates = focusableElements(nextTop.element);
          focusTarget = candidates[0] || nextTop.element;
        }
      } else if (!isFocusUsable(focusTarget)) {
        focusTarget = null;
        for (var i = stack.length - 1; i >= 0; i--) {
          if (stack[i].previousFocus && isFocusUsable(stack[i].previousFocus)) {
            focusTarget = stack[i].previousFocus;
            break;
          }
        }
      }
      if (focusTarget) focusElement(focusTarget);
    }

    if (!stack.length) uninstallGlobalHandlers();
    notify('mao:layer-close', record);
    if (typeof record.options.onClose === 'function') {
      try { record.options.onClose({ id: record.id, element: record.element, reason: 'close' }); }
      catch (_error) { /* callback isolation */ }
    }
    return true;
  }

  function close(target, options) {
    if (target === undefined || target === null) {
      var top = topRecord();
      if (!top) return false;
      target = top;
    }
    var record = recordFor(target);
    if (!record) return false;
    var settings = options && typeof options === 'object' ? options : {};
    if (record.managed && settings.force !== true && typeof record.options.beforeClose === 'function') {
      var decision;
      try {
        decision = record.options.beforeClose({
          id: record.id, element: record.element, reason: settings.reason || 'api'
        });
      } catch (_error) {
        decision = false;
      }
      if (decision === false) return false;
    }
    if (record.native && settings.closeNative !== false && record.element.open &&
        typeof record.element.close === 'function') {
      try { record.element.close(); } catch (_error) { /* close event may follow */ }
    }
    // A native close event may synchronously remove the record. The requested
    // close still succeeded even if that event listener won the removal race.
    removeRecord(record, settings.restoreFocus !== false);
    return true;
  }

  function closeRecord(record, reason) {
    if (!record) return false;
    if (record.managed && typeof record.options.onBack === 'function' && reason !== 'api') {
      var handled;
      try {
        handled = record.options.onBack({ id: record.id, element: record.element, reason: reason });
      } catch (_error) {
        handled = false;
      }
      if (handled === true) return true;
    }
    return close(record, { reason: reason });
  }

  function top() {
    var record = topRecord();
    return record ? record.element : null;
  }

  function topId() {
    var record = topRecord();
    return record ? record.id : null;
  }

  function list() {
    return stack.slice();
  }

  function handleBack(event) {
    if (event && event.defaultPrevented === true) return false;
    if (nativeDialogHasPriority(event)) return false;
    var record = topRecord();
    if (!record) return false;
    if (record.native) return false;
    if (record.options.closeOnBack === false && typeof record.options.onBack !== 'function') {
      return false;
    }
    for (var i = 0; i < api.backGuards.length; i++) {
      var guarded;
      try { guarded = api.backGuards[i](record, event); }
      catch (_error) { guarded = false; }
      if (guarded === true) return true;
    }
    if (record.options.closeOnBack === false) {
      if (typeof record.options.onBack === 'function') {
        try { return record.options.onBack({ id: record.id, element: record.element, reason: 'back' }) === true; }
        catch (_error) { return false; }
      }
      return false;
    }
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    return closeRecord(record, 'back');
  }

  function closeAll(options) {
    var copied = stack.slice().reverse();
    var allClosed = true;
    copied.forEach(function (record) {
      if (!close(record, options)) allClosed = false;
    });
    return allClosed;
  }

  function destroy() {
    closeAll({ force: true, restoreFocus: false, closeNative: false });
    restoreInert();
    if (scrollLock) {
      scrollLock.targets.forEach(function (target) { setOverflow(target, false); });
      scrollLock = null;
    }
    uninstallGlobalHandlers();
    stack.length = 0;
  }

  function init() {
    // Explicit initialization is optional. It installs only the passive global
    // key listener; no DOM is scanned and no existing layer is adopted.
    if (stack.some(function (record) { return record.managed; })) installGlobalHandlers();
    return api;
  }

  var api = Object.freeze({
    version: VERSION,
    init: init,
    open: open,
    close: close,
    top: top,
    topRecord: topRecord,
    topId: topId,
    handleBack: handleBack,
    back: handleBack,
    isOpen: isOpen,
    list: list,
    stack: list,
    closeAll: closeAll,
    destroy: destroy,
    // Explicit extension seam for application-specific gesture/back adapters.
    // The predicate is consulted before a layer is closed by handleBack().
    registerBackGuard: function (predicate) {
      if (typeof predicate !== 'function') return false;
      api.backGuards.push(predicate);
      return true;
    },
    backGuards: []
  });

  global.MaoLayerManager = api;
  global.MAOLayerManager = api;
  global.LayerManager = api;
  if (typeof globalThis !== 'undefined' && globalThis !== global) {
    globalThis.MaoLayerManager = api;
    globalThis.MAOLayerManager = api;
    globalThis.LayerManager = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
