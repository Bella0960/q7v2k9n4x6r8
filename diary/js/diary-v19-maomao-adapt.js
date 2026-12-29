/* Diary v19 宿主适配：仅处理返回桌面、软键盘可视区、输入框滚动与首页大日期。
   不读取或迁移日记数据，不改变原稿业务函数和视觉配置。 */
(function () {
  'use strict';

  var HOME_URL = new URL('../index.html', location.href).href;

  function canUseBrowserBack() {
    try {
      return history.length > 1 &&
        document.referrer &&
        new URL(document.referrer).origin === location.origin;
    } catch (_) {
      return false;
    }
  }

  function goHome() {
    if (canUseBrowserBack()) {
      history.back();
    } else {
      location.href = HOME_URL;
    }
  }

  function bindHome() {
    var homeButton = document.querySelector('#p-diary .nav button:first-child');
    if (homeButton) {
      // 原稿在初始化时写入 onclick；适配脚本最后加载，这里只替换桌面返回行为。
      homeButton.onclick = function (event) {
        event.preventDefault();
        goHome();
      };
    }
  }

  // 首页大日期是设备本地的今天，不是原稿静态的 24.10，也不是最新一篇日记的日期；
  // 只原地改日/月文本节点，保留 110px 原稿版式与点击打开日历的绑定，
  // 历史日记的原日期（片段/阅读页/存储）不受影响。
  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  var homeDateKey = '';

  function refreshHomeDate() {
    var el = document.querySelector('#p-diary .bigdate');
    if (!el) return;
    var now = new Date();
    var key = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
    if (key === homeDateKey) return;
    var span = el.querySelector('span');
    if (!el.firstChild || el.firstChild.nodeType !== 3 || !span) return;
    el.firstChild.nodeValue = pad2(now.getDate());
    span.textContent = '.' + pad2(now.getMonth() + 1);
    homeDateKey = key;
  }

  // 页面开着跨日/月/年：定时到本地次日零点后刷新并重新排程；
  // 另加 30s 兜底 tick，覆盖系统时钟被手动调整、定时器被后台节流等情况。
  var homeDateTimer = null;

  function scheduleHomeDateRefresh() {
    if (homeDateTimer !== null) window.clearTimeout(homeDateTimer);
    var now = new Date();
    var nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
    homeDateTimer = window.setTimeout(function () {
      refreshHomeDate();
      scheduleHomeDateRefresh();
    }, Math.max(1000, nextMidnight.getTime() - now.getTime()));
  }

  function nearestScrollContainer(element) {
    var node = element.parentElement;
    while (node && node !== document.body) {
      var overflowY = getComputedStyle(node).overflowY;
      if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 1) {
        return node;
      }
      node = node.parentElement;
    }
    return null;
  }

  function ensureFocusedFieldVisible() {
    var field = document.activeElement;
    if (!field || !/^(INPUT|TEXTAREA|SELECT)$/.test(field.tagName)) return;
    if (field.type === 'file' || field.type === 'checkbox' || field.type === 'radio') return;

    window.setTimeout(function () {
      if (document.activeElement !== field) return;
      var container = nearestScrollContainer(field);
      if (container) {
        var rect = field.getBoundingClientRect();
        var containerRect = container.getBoundingClientRect();
        var margin = 24;
        if (rect.top < containerRect.top + margin || rect.bottom > containerRect.bottom - margin) {
          field.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
        }
      } else {
        field.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
      }
    }, 120);
  }

  function isTextInput(target) {
    return target && /^(INPUT|TEXTAREA)$/.test(target.tagName) &&
      !['file', 'checkbox', 'radio', 'button', 'submit'].includes(target.type);
  }

  document.addEventListener('focusin', function (event) {
    if (!isTextInput(event.target)) return;
    document.documentElement.classList.add('mao-keyboard-open');
    ensureFocusedFieldVisible();
  });

  document.addEventListener('focusout', function () {
    window.setTimeout(function () {
      if (!isTextInput(document.activeElement)) {
        document.documentElement.classList.remove('mao-keyboard-open');
      }
    }, 80);
  });

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', function () {
      if (isTextInput(document.activeElement)) {
        document.documentElement.classList.add('mao-keyboard-open');
        ensureFocusedFieldVisible();
      }
    });
  }

  // 回前台 / bfcache 重新进入 / 窗口重新聚焦时立即校准到当天。
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) refreshHomeDate();
  });
  window.addEventListener('pageshow', refreshHomeDate);
  window.addEventListener('focus', refreshHomeDate);
  window.setInterval(refreshHomeDate, 30000);

  window.addEventListener('mao:diary-app-started', function () {
    bindHome();
    refreshHomeDate();
  });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      bindHome();
      refreshHomeDate();
    });
  } else {
    bindHome();
    refreshHomeDate();
  }
  scheduleHomeDateRefresh();
})();
