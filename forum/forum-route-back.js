/* Match the app-level destination, not merely the number of history entries.
 * Keep the known previous document when it really is the requested parent. */
(function (window, document) {
  'use strict';
  function returnTo(relative, aliases, forceReplace) {
    var target = new URL(relative, window.location.href);
    if (!forceReplace && window.history.length > 1 && document.referrer) {
      try {
        var before = new URL(document.referrer);
        if (before.origin === target.origin &&
            (before.pathname === target.pathname || aliases.indexOf(before.pathname) !== -1)) {
          window.history.back();
          return;
        }
      } catch (_) { /* An unknown predecessor is not the requested parent. */ }
    }
    window.location.replace(target.href);
  }
  window.MaoForumRouteBack = Object.freeze({
    toDesktop: function () {
      returnTo('../index.html', [new URL('../', window.location.href).pathname], false);
    },
    toForum: function () { returnTo('forum.html', [], false); },
    // Settings has always saved or closed directly to the forum, not Profile.
    // Replace its leaf instead of adding another Settings -> Forum cycle.
    fromSettings: function () { returnTo('forum.html', [], true); }
  });
})(window, document);
