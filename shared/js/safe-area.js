/* MAOMAO 真机安全区兜底
 * Android Chrome / 安卓 PWA 里 env(safe-area-inset-*) 常年返回 0，手势条仍会压住
 * 页面底部内容（Dock、发送行、挂断按钮）。这里探测一次真实 env 值，再把结果写进
 * CSS 变量 --mao-safe-bottom / --mao-safe-top，页面统一 max(设计值, 变量) 取较大值。
 * 注意：只在触摸设备上兜底，桌面预览不受影响；用户可读、可覆盖，不锁定任何业务逻辑。
 */
(function () {
  'use strict';
  if (window.__maoSafeAreaReady) return;
  window.__maoSafeAreaReady = true;

  var root = document.documentElement;
  // 安卓手势条约 24dp；取 26px 覆盖绝大多数手势导航机型。
  var ANDROID_FLOOR = 26;

  function readInset(side) {
    var probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
      'position:fixed;left:-9999px;top:-9999px;width:0;height:0;visibility:hidden;' +
      'pointer-events:none;padding-' + side + ':env(safe-area-inset-' + side + ',0px)';
    root.appendChild(probe);
    var value = parseFloat(window.getComputedStyle(probe).getPropertyValue('padding-' + side)) || 0;
    if (probe.parentNode) probe.parentNode.removeChild(probe);
    return value;
  }

  function isTouch() {
    try {
      if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return true;
    } catch (_) {}
    return ('ontouchstart' in window) && navigator.maxTouchPoints > 0;
  }

  function apply() {
    var bottom = readInset('bottom');
    var top = readInset('top');
    if (isTouch() && bottom <= 0) bottom = ANDROID_FLOOR;
    root.style.setProperty('--mao-safe-bottom', bottom + 'px');
    root.style.setProperty('--mao-safe-top', top + 'px');
  }

  var appliedHeight = 0;
  // visualViewport 才是「真正看得见的区域」。安卓地址栏、应用内浏览器工具栏都不进
  // layout viewport，100dvh 会把底部内容顶到屏幕外；这里把实测高度写成变量供壳层使用。
  function syncViewportHeight() {
    var vv = window.visualViewport;
    if (!vv) return;
    var visible = Math.round(vv.height);
    var inner = Math.round(window.innerHeight);
    // 键盘弹起时高度会骤降，此时不许压扁外壳（通话页/输入页各自处理键盘）。
    if (inner > 0 && visible < inner * 0.74) return;
    if (Math.abs(visible - appliedHeight) < 2) return;
    appliedHeight = visible;
    root.style.setProperty('--mao-viewport-height', visible + 'px');
  }

  apply();
  syncViewportHeight();
  window.addEventListener('resize', syncViewportHeight);
  window.addEventListener('orientationchange', function () { setTimeout(apply, 240); setTimeout(syncViewportHeight, 260); });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', function () { apply(); syncViewportHeight(); });
  }
})();