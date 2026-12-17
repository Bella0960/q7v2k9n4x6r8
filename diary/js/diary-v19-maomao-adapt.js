/* Diary v19 宿主适配：仅处理返回桌面、软键盘可视区与输入框滚动。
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

  window.addEventListener('mao:diary-app-started',bindHome);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindHome);
  } else {
    bindHome();
  }
})();
