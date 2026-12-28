/* Chat page theme bridge.
 * Archive V19 ('default') is the confirmed default. A theme the user explicitly
 * applied in the theme store is reflected via data-chat-theme-preset; unknown
 * values fall back to 'default' without erasing the saved preference.
 */
(function (global) {
  'use strict';
  var PRESETS = ['default', 'wechat', 'imessage', 'qq', 'silver-butterfly', 'atmosphere'];

  function currentTheme() {
    try {
      var saved = global.ChatBeauty && global.ChatBeauty.getThemePreset
        ? global.ChatBeauty.getThemePreset()
        : global.localStorage.getItem('maomao_chat_theme_preset');
      return PRESETS.indexOf(saved) >= 0 ? saved : 'default';
    } catch (e) { return 'default'; }
  }

  function applyTheme() {
    var theme = currentTheme();
    var listTheme = '';
    try {
      listTheme = global.localStorage.getItem('maomao_chat_list_theme_preset_v1') === 'editorial'
        ? 'editorial' : '';
    } catch (e) { listTheme = ''; }
    var shells = document.querySelectorAll('.phone-mockup, #phone');
    for (var i = 0; i < shells.length; i++) {
      shells[i].setAttribute('data-chat-theme-preset', theme);
      if (listTheme) shells[i].setAttribute('data-chat-list-theme', listTheme);
      else shells[i].removeAttribute('data-chat-list-theme');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyTheme, { once: true });
  } else {
    applyTheme();
  }

  global.addEventListener('pageshow', applyTheme);
  global.addEventListener('maomao:chat-theme-change', applyTheme);
  global.addEventListener('maomao:chat-list-theme-change', applyTheme);
  global.addEventListener('storage', function (event) {
    if (!event || event.key === 'maomao_chat_theme_preset' ||
        event.key === 'maomao_chat_list_theme_preset_v1') applyTheme();
  });
  global.MAOMAOChatPageTheme = { refresh: applyTheme, current: currentTheme };
})(window);
