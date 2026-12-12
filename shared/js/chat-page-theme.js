/* Archive V19 page theme bridge.
 * V19 owns the live page layout and clears stale attributes from retired list-theme adapters.
 */
(function (global) {
  'use strict';

  function applyTheme() {
    // V19 is the only live layout, including pages where ChatBeauty is absent.
    var theme = 'default';
    var shells = document.querySelectorAll('.phone-mockup');
    for (var i = 0; i < shells.length; i++) {
      shells[i].setAttribute('data-chat-theme-preset', theme);
      shells[i].removeAttribute('data-chat-list-theme');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyTheme, { once: true });
  } else {
    applyTheme();
  }

  global.addEventListener('pageshow', applyTheme);
  global.addEventListener('maomao:chat-theme-change', applyTheme);
  global.addEventListener('storage', function (event) {
    if (!event || event.key === 'maomao_chat_theme_preset') applyTheme();
  });
})(window);
