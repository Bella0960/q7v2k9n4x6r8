/* R21 adapter: mount the existing 番外剧场 module into the formal "更多功能" matrix.
 * The retired plus panel is never recreated. The module keeps its own account
 * guard, storage isolation and loader; this file only adds one matrix button
 * and forwards the real click to the module's controller.
 */
(function (global) {
  'use strict';
  if (global.__MAOMAO_FANWAI_R21_ADAPTER__) return;
  global.__MAOMAO_FANWAI_R21_ADAPTER__ = true;
  var FANWAI_INDEX = 18;
  // Keep R21's own translation table in sync for the appended extra item.
  try {
    if (typeof extraItems !== 'undefined' && Array.isArray(extraItems) && !extraItems[FANWAI_INDEX]) {
      extraItems.push(['FANWAI', '番外']);
    }
  } catch (_) {}
  function hostReady() {
    return !!(global.__MAOMAO_FANWAI_R21__ && typeof global.__MAOMAO_FANWAI_R21__.open === 'function');
  }
  function patchRender() {
    if (typeof global.renderMatrixExtra !== 'function') return false;
    if (global.renderMatrixExtra.__fanwaiWrapped) return true;
    var previous = global.renderMatrixExtra;
    var wrapped = function () {
      var result = previous.apply(this, arguments);
      try {
        if (!hostReady()) return result;
        var extra = document.getElementById('matrixExtra');
        if (!extra) return result;
        var folders = extra.querySelectorAll('.folder');
        var more = null;
        for (var i = 0; i < folders.length; i++) {
          var head = folders[i].querySelector('.folder-head');
          if (head && /MORE|更多功能/.test(head.textContent)) { more = folders[i]; break; }
        }
        var grid = more && more.querySelector('.matrix-grid');
        if (!grid || grid.querySelector('[data-feat="fanwai"]')) return result;
        var button = document.createElement('button');
        button.type = 'button';
        button.dataset.extra = String(FANWAI_INDEX);
        button.dataset.feat = 'fanwai';
        button.dataset.archiveAction = 'fanwai';
        button.setAttribute('onclick', 'extraMatrixAction(' + FANWAI_INDEX + ')');
        var idx = document.createElement('span');
        idx.className = 'idx';
        idx.textContent = String(10 + FANWAI_INDEX + 1);
        var label = document.createElement('span');
        label.textContent = 'FANWAI';
        button.appendChild(idx);
        button.appendChild(label);
        grid.appendChild(button);
      } catch (_) {}
      return result;
    };
    wrapped.__fanwaiWrapped = true;
    global.renderMatrixExtra = wrapped;
    return true;
  }
  function patchAction() {
    if (typeof global.extraMatrixAction !== 'function') return false;
    if (global.extraMatrixAction.__fanwaiWrapped) return true;
    var previous = global.extraMatrixAction;
    var wrapped = function (index) {
      if (Number(index) === FANWAI_INDEX) {
        if (typeof global.closeMatrix === 'function') global.closeMatrix();
        if (!hostReady()) return;
        return global.__MAOMAO_FANWAI_R21__.open();
      }
      return previous.apply(this, arguments);
    };
    wrapped.__fanwaiWrapped = true;
    global.extraMatrixAction = wrapped;
    return true;
  }
  function setup() {
    patchRender();
    patchAction();
    var matrix = global.document && document.getElementById('matrix');
    if (hostReady() && matrix && matrix.classList.contains('active') &&
        !matrix.querySelector('[data-feat="fanwai"]') &&
        typeof global.renderMatrix === 'function') {
      try { global.renderMatrix(); } catch (_) {}
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup, { once: true });
  else setup();
  document.addEventListener('maomao:fanwai-ready', setup);
  // Click capture runs before the plus button's own handler and before any
  // late wrapper installed on DOMContentLoaded can replace ours.
  document.addEventListener('click', function (event) {
    if (event.target && event.target.closest && event.target.closest('#plusBtn')) setup();
  }, true);
  var retries = 0;
  var timer = setInterval(function () {
    setup();
    if (++retries >= 60) clearInterval(timer);
  }, 50);
})(window);