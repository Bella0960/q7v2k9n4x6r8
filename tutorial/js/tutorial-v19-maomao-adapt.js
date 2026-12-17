/* MAOMAO 宿主适配：仅补充返回桌面的隐藏入口与宿主生命周期处理，不改变 V4 教程内容和交互。 */
(function () {
  'use strict';

  var headerTag = document.getElementById('headerTag');
  var backBtn = document.getElementById('backBtn');
  if (!headerTag || !backBtn) return;

  var desktopUrl = new URL('../index.html', window.location.href);

  function isAtRoot() {
    return backBtn.hidden;
  }

  function syncHomeAction() {
    var atRoot = isAtRoot();
    headerTag.dataset.homeAction = atRoot ? 'true' : 'false';
    if (atRoot) {
      headerTag.setAttribute('role', 'button');
      headerTag.setAttribute('tabindex', '0');
      headerTag.setAttribute('aria-label', '返回 MAOMAO 桌面');
      headerTag.title = '返回桌面';
    } else {
      headerTag.removeAttribute('role');
      headerTag.removeAttribute('tabindex');
      headerTag.removeAttribute('aria-label');
      headerTag.removeAttribute('title');
    }
  }

  function goHome(event) {
    if (!isAtRoot()) return;
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    window.location.href = desktopUrl.href;
  }

  headerTag.addEventListener('click', goHome);
  headerTag.addEventListener('keydown', function (event) {
    if (!isAtRoot()) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      goHome();
    }
  });

  if ('MutationObserver' in window) {
    var observer = new MutationObserver(syncHomeAction);
    observer.observe(backBtn, { attributes: true, attributeFilter: ['hidden'] });
  }

  window.addEventListener('pageshow', function (event) {
    if (event.persisted) syncHomeAction();
  });

  syncHomeAction();
})();
