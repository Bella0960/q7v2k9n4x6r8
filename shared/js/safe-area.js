/* MAOMAO 真机安全区兜底
 * Android Chrome / 安卓 PWA 里 env(safe-area-inset-*) 常年返回 0，手势条仍会压住
 * 页面底部内容（Dock、发送行、挂断按钮）。实测值写进 --mao-safe-bottom / --mao-safe-top；
 * 仅触摸设备采用旧有底部保守兜底，不改变已签收的控件尺寸。
 */
(function () {
  'use strict';
  if (window.__maoSafeAreaReady) return;
  window.__maoSafeAreaReady = true;

  var root = document.documentElement;
  var ANDROID_FLOOR = 26;
  var lastBottom, lastTop;
  var appliedHeight = 0, appliedWidth = 0;
  var pending = false, orientationTimer = 0;
  var lastTextBlurAt = 0, blurTimers = [];
  var blurFrozenHeight = 0, blurGuardBlocked = false, blurScrollResetArmed = false;

  function isTouch() {
    try {
      if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return true;
    } catch (_) {}
    return ('ontouchstart' in window) && navigator.maxTouchPoints > 0;
  }

  function apply() {
    // One probe and one computed-style read for both insets. Never dirty the
    // root variables with identical values on every toolbar/keyboard event.
    var probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
      'position:fixed;left:-9999px;top:-9999px;width:0;height:0;visibility:hidden;' +
      'pointer-events:none;padding-top:env(safe-area-inset-top,0px);' +
      'padding-bottom:env(safe-area-inset-bottom,0px)';
    root.appendChild(probe);
    var style = window.getComputedStyle(probe);
    var bottom = parseFloat(style.getPropertyValue('padding-bottom')) || 0;
    var top = parseFloat(style.getPropertyValue('padding-top')) || 0;
    if (probe.parentNode) probe.parentNode.removeChild(probe);
    if (isTouch() && bottom <= 0) bottom = ANDROID_FLOOR;
    if (bottom !== lastBottom) {
      lastBottom = bottom;
      root.style.setProperty('--mao-safe-bottom', bottom + 'px');
    }
    if (top !== lastTop) {
      lastTop = top;
      root.style.setProperty('--mao-safe-top', top + 'px');
    }
  }

  function isTextInput(node) {
    while (node && node.shadowRoot && node.shadowRoot.activeElement) node = node.shadowRoot.activeElement;
    if (!node || node.disabled || node.readOnly) return false;
    if (node.isContentEditable || node.tagName === 'TEXTAREA') return true;
    return node.tagName === 'INPUT' && /^(?:text|search|url|tel|email|password|number)$/.test(node.type || 'text');
  }

  function textInputFocused() {
    // Settings renders its editable controls in open shadow hosts.
    return isTextInput(document.activeElement);
  }

  // Fixed background stays at its last unobstructed height while a soft
  // keyboard is open. The editing layer manages its own visualViewport.
  function syncViewportHeight() {
    var vv = window.visualViewport;
    if (vv && vv.scale > 1.02) return; // pinch zoom is not a toolbar resize
    var inner = Math.round(window.innerHeight);
    var visible = Math.round(vv ? vv.height : inner);
    var width = Math.round(window.innerWidth);
    if (!Number.isFinite(visible) || visible <= 0) return;
    var widthChanged = appliedWidth > 0 && Math.abs(width - appliedWidth) > 2;
    // Old Android engines may resize innerHeight itself during keyboard
    // opening; a proportional comparison alone misses that case.
    if (inner > 0 && visible < inner * 0.74) {
      if (!widthChanged) return;
      // Rotation under a keyboard must not preserve the old portrait height.
      visible = inner;
    }
    if (widthChanged && inner - visible > 72 && isTouch() && textInputFocused()) visible = inner;
    if (!widthChanged && appliedHeight > 0 && isTouch() && textInputFocused() &&
        visible < appliedHeight - 72) return;
    // Search Enter blurs first, then the keyboard animates away: during that
    // window the shrunk innerHeight is the keyboard, not the real viewport.
    // Writing it would lift the whole shell (music tab bar floated mid-page).
    // Compare against the height frozen at blur, not the moving applied one,
    // so a step-by-step animation cannot ratchet the shell shorter. The
    // guard ends once the height recovers, or after 1500ms for slow devices;
    // a genuine same-width resize is only delayed until then.
    if (!widthChanged && blurFrozenHeight > 0 && isTouch() &&
        Date.now() - lastTextBlurAt < 1500 && visible < blurFrozenHeight - 2) {
      blurGuardBlocked = true;
      return;
    }
    // Only a blocked shrink that has recovered ends the guard early; before
    // any shrink arrives the frozen height must stay armed for latecomers.
    if (blurFrozenHeight > 0 && blurGuardBlocked && visible >= blurFrozenHeight - 2) blurFrozenHeight = 0;
    appliedWidth = width;
    if (Math.abs(visible - appliedHeight) < 2) return;
    appliedHeight = visible;
    root.style.setProperty('--mao-viewport-height', visible + 'px');
  }

  function measure() {
    pending = false;
    apply();
    syncViewportHeight();
  }

  function schedule() {
    if (pending) return;
    pending = true;
    if (window.requestAnimationFrame) window.requestAnimationFrame(measure);
    else window.setTimeout(measure, 16);
  }

  function onTextBlur(event) {
    // focusout retargets shadow-DOM inputs to their host; composedPath keeps
    // the real target so settings' shadow inputs are recognised too.
    var target = event.target;
    if (event.composedPath) {
      var path = event.composedPath();
      if (path && path.length) target = path[0];
    }
    if (!isTextInput(target)) return;
    lastTextBlurAt = Date.now();
    blurFrozenHeight = appliedHeight;
    blurGuardBlocked = false;
    // Only a keyboard dismissal (no related target tapped) may reset scroll,
    // and only on touch devices; tapping a button below keeps its place.
    blurScrollResetArmed = isTouch() && !event.relatedTarget;
    blurTimers.forEach(function (timer) { window.clearTimeout(timer); });
    blurTimers = [150, 500, 900, 1600].map(function (delay) {
      return window.setTimeout(function () {
        schedule();
        // Keyboard dismissal can leave the shell scrolled up. Reset only
        // when the guard actually blocked a keyboard shrink, nothing is
        // focused now, and the user has not scrolled in the meantime.
        if ((delay === 500 || delay === 900) && blurScrollResetArmed && blurGuardBlocked &&
            !textInputFocused() && document.body &&
            document.body.classList && document.body.classList.contains('shell-page') &&
            window.scrollY > 0) window.scrollTo(0, 0);
      }, delay);
    });
  }

  function cancelScrollReset() { blurScrollResetArmed = false; }

  // Initial values are available synchronously before the first paint.
  measure();
  document.addEventListener('focusout', onTextBlur, true);
  window.addEventListener('touchstart', cancelScrollReset, { passive: true });
  window.addEventListener('wheel', cancelScrollReset, { passive: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', function () {
    window.clearTimeout(orientationTimer);
    orientationTimer = window.setTimeout(schedule, 240);
  });
  window.addEventListener('pageshow', schedule);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', schedule);
  }
})();
