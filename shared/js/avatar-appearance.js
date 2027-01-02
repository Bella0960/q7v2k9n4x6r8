/* Account-scoped presentation only: never read, convert or replace an image. */
(function (global) {
  'use strict';
  var key = 'mao_own_avatar_grayscale';
  var root = document.documentElement;
  function isEnabled() {
    try { return global.localStorage.getItem(key) !== '0'; } catch (_) { return true; }
  }
  function sync() {
    var enabled = isEnabled();
    if (enabled) root.removeAttribute('data-mao-own-avatar-color');
    else root.setAttribute('data-mao-own-avatar-color', '');
    return enabled;
  }
  var style = document.createElement('style');
  style.textContent =
    'html[data-mao-own-avatar-color] #profileAvatar.archive-me-photo,' +
    'html[data-mao-own-avatar-color] #p-chat .msg.me .chat-avatar-mini .photo,' +
    'html[data-mao-own-avatar-color] #p-chatSettings .profile-sheet[data-identity="self"] .photo,' +
    'html[data-mao-own-avatar-color] #p-me .me-portrait .photo,' +
    'html[data-mao-own-avatar-color] #p-moments .profile-head .sheet-photo{filter:none}';
  // The mask editor and archive are separate R21 surfaces with their own
  // grayscale rules. Remove the presentation effect only from the self side.
  style.textContent +=
    'html[data-mao-own-avatar-color] #p-editRecord #recordPortrait[data-mao-own-avatar],' +
    'html[data-mao-own-avatar-color] #p-avatarArchive #imgRight,' +
    'html[data-mao-own-avatar-color] #overlayContent .profile-sheet[data-identity="self"] .photo,' +
    'html[data-mao-own-avatar-color] #overlayContent .fullphoto[data-mao-own-avatar],' +
    'html[data-mao-own-avatar-color] #p-settings .profile-sheet .photo{filter:none}';
  // The dedicated self-avatar setting is independent of the general chat
  // media filter. Its explicit on/off must win only on self archive surfaces,
  // including the newly unified profile editor, not recolor other roles.
  var outsideSelf = [
    '#profileAvatar.archive-me-photo',
    '#p-me .me-portrait .photo',
    '#p-moments .profile-head .sheet-photo',
    '#p-editRecord #recordPortrait[data-mao-own-avatar]',
    '#p-avatarArchive #imgRight',
    '#p-chatSettings .profile-sheet[data-identity="self"] .photo',
    '#overlayContent .profile-sheet[data-identity="self"] .photo',
    '#overlayContent .fullphoto[data-mao-own-avatar]',
    '#p-settings .profile-sheet .photo'
  ];
  style.textContent += outsideSelf.map(function(s){return 'html:not([data-mao-own-avatar-color]) '+s;}).join(',')+'{filter:grayscale(1)!important}';
  style.textContent += outsideSelf.map(function(s){return 'html[data-mao-own-avatar-color] '+s;}).join(',')+'{filter:none!important}';
  document.head.appendChild(style);
  global.MaoAvatarAppearance = {
    isEnabled: isEnabled,
    setEnabled: function (enabled) {
      try {
        var value = enabled ? '1' : '0';
        global.localStorage.setItem(key, value);
        if (global.localStorage.getItem(key) !== value) return false;
        sync();
        global.dispatchEvent(new Event('mao:avatar-appearance'));
        return true;
      } catch (_) { return false; }
    }
  };
  sync();
  global.addEventListener('pageshow', sync);
  global.addEventListener('focus', sync);
  // The runtime reads the current account namespace, never event.newValue
  // from a different profile or account.
  global.addEventListener('storage', function () {
    sync();
    global.dispatchEvent(new Event('mao:avatar-appearance'));
  });
})(window);
