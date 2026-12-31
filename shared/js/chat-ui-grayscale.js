/* Account-local presentation only. Media and themes are never rewritten. One account-scoped preference
   governs every chat-owned image; outside-chat avatar preferences are separate. */
(function (global) {
  'use strict';
  var key = 'mao_chat_ui_grayscale';
  var screen = document.currentScript && document.currentScript.getAttribute('data-mao-chat-surface');
  var phone = document.getElementById('phone');
  if (!phone || (screen !== 'r21' && screen !== 'home')) return;
  var button = null;
  phone.setAttribute('data-mao-chat-gray-surface', screen);

  function preference() {
    try {
      var value = global.localStorage.getItem(key);
      return value === '0' || value === '1' ? value : '';
    } catch (_) { return ''; }
  }
  function paint() {
    var value = preference();
    phone.setAttribute('data-mao-chat-gray-media', value || '0');
    var state = screen === 'home' ? global.__MAO_V21_STATE__ : global.__MAO_V21_R21_STATE__;
    var isChat = screen === 'home' ? !state || state.page === 'home' : !!state && (state.page === 'home' || state.page === 'chat');
    // The unchecked state applies to all chat content, even before the first toggle.
    if (isChat) phone.setAttribute('data-mao-chat-gray-active', value || '0');
    else phone.removeAttribute('data-mao-chat-gray-active');
    if (!button) return;
    button.setAttribute('aria-checked', value === '1' ? 'true' : 'false');
    button.querySelector('.value').textContent = value === '1' ? '[ ON ]' : '[ OFF ]';
  }
  function mountPersonalRow() {
    var next = phone.querySelector('#p-me .timeline .setting-row[data-i="03"]');
    if (!next) {button=null;return;}
    var nextLabel=next.querySelector('span:not(.mao-chat-gray-index):not(.value)');
    if (!nextLabel || nextLabel.textContent.trim() !== '摇一摇') return;
    var previous = next.previousElementSibling;
    if(previous&&previous.getAttribute('data-i')==='02'&&previous.getAttribute('role')==='switch'){button=previous;return;}
    if (!previous || previous.getAttribute('data-i') !== '01') return;
    button = next.cloneNode(true);
    button.removeAttribute('onclick');
    button.setAttribute('data-i', '02');
    button.setAttribute('role', 'switch');
    button.setAttribute('aria-label', '灰度滤镜');
    button.querySelector('span:not(.mao-chat-gray-index):not(.value)').textContent = '灰度滤镜';
    button.addEventListener('click', function () {
      var value = preference() === '1' ? '0' : '1';
      try {
        global.localStorage.setItem(key, value);
        if (preference() !== value) throw new Error('STORAGE_UNAVAILABLE');
        paint();
      } catch (_) {
        if (typeof global.toast === 'function') global.toast('灰度滤镜未能保存，请重试');
      }
    });
    next.parentNode.insertBefore(button, next);
    var drawerRows = next.parentNode;
    drawerRows.setAttribute('data-mao-chat-gray-personal', '');
    Array.from(drawerRows.children).filter(function (row) { return row.matches(".setting-row[data-i]"); }).forEach(function (row) {
      if (row.querySelector(".mao-chat-gray-index")) return;
      // Text, not an absolutely-positioned pseudo-element, so every label
      // and its index can participate in the same typographic baseline.
      var index = document.createElement('span');
      index.className = 'mao-chat-gray-index';
      index.setAttribute('aria-hidden', 'true');
      index.textContent = row.getAttribute('data-i');
      row.insertBefore(index, row.firstElementChild);
    });
  }
  mountPersonalRow();
  global.MaoChatGrayscale=Object.freeze({refreshPersonalRoot:function(){mountPersonalRow();paint();},syncRoute:paint});
  if (screen === 'r21') {
    // Same-document routes keep all view DOM mounted; watch only the real
    // Chat and Home visibility attributes, not message-list mutations.
    var observer = new MutationObserver(paint);
    ['p-chat', 'p-home'].forEach(function (id) {
      var page = document.getElementById(id);
      if (page) observer.observe(page, {attributes: true, attributeFilter: ['aria-hidden']});
    });
  }
  paint();
  global.addEventListener('pageshow', paint);
  global.addEventListener('focus', paint);
  global.addEventListener('storage', paint);
})(window);
