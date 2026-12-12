/* Archive V19: historical custom CSS is retained in user storage, not injected into live chat. */
(function () {
  'use strict';
  function retirePresetStyles() {
    var style = document.getElementById('custom-beauty-css');
    if (style) style.remove();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', retirePresetStyles, { once: true });
  } else {
    retirePresetStyles();
  }
  window.addEventListener('pageshow', retirePresetStyles);
})();
