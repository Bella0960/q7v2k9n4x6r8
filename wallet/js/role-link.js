/*
 * 钱包模块内部角色链接保持。
 *
 * 只在当前 URL 已带明确角色时，给 wallet 目录内的页面跳转补回 id/roleId。
 * 回主桌面、账号页、商店管理后台等非角色业务页不自动追加，避免把管理入口误当成角色数据。
 */
(function (window) {
  'use strict';

  function currentRoleId() {
    try {
      var params = new URLSearchParams(window.location.search || '');
      var id = String(params.get('id') || params.get('roleId') || '').trim();
      if (!id || id === 'me' || id === 'default') return '';
      return id;
    } catch (_) {
      return '';
    }
  }

  var roleId = currentRoleId();

  function isWalletPage(url) {
    try {
      if (url.origin !== window.location.origin) return false;
      var path = url.pathname.replace(/\\/g, '/');
      return /(^|\/)wallet\/[^/]+\.html$/i.test(path);
    } catch (_) {
      return false;
    }
  }

  function withRole(input) {
    if (!roleId || input == null) return input;
    try {
      var url = new URL(String(input), window.location.href);
      if (!isWalletPage(url)) return input;
      if (url.searchParams.has('id') || url.searchParams.has('roleId')) return input;
      url.searchParams.set('id', roleId);
      return url.href;
    } catch (_) {
      return input;
    }
  }

  function go(input) {
    window.location.href = withRole(input);
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('click', function (event) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      var anchor = event.target && event.target.closest ? event.target.closest('a[href]') : null;
      if (!anchor) return;
      var rawHref = anchor.getAttribute('href');
      if (!rawHref || rawHref.charAt(0) === '#') return;
      var next = withRole(rawHref);
      if (next === rawHref) return;
      event.preventDefault();
      window.location.href = next;
    }, true);
  }

  window.MaoRoleLinks = Object.freeze({
    roleId: roleId,
    scoped: Boolean(roleId),
    withRole: withRole,
    go: go
  });
})(window);
