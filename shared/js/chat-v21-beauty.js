/* V21 聊天气泡消费现有 ChatBeauty 配置。
 * 只渲染用户显式保存的字段；未配置时不写入样式，保持 V19/V21 定稿视觉。
 */
(function (global) {
  'use strict';
  if (global.MAOMAOV21Beauty) return;

  var GLOBAL_KEY = 'beauty_chat_global_v1';
  var ROLE_PREFIX = 'beauty_chat_';
  var APPLIED = 'data-r3-beauty-props';

  function readVars(key) {
    try {
      var cfg = JSON.parse(localStorage.getItem(key) || 'null');
      return cfg && cfg.vars && typeof cfg.vars === 'object' && !Array.isArray(cfg.vars) ? cfg.vars : {};
    } catch (_) { return {}; }
  }
  function own(vars, key) {
    return Object.prototype.hasOwnProperty.call(vars, key) && vars[key] !== null && vars[key] !== '';
  }
  function any(vars, keys) {
    return keys.some(function (key) { return own(vars, key); });
  }
  function number(value, fallback) {
    var n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }
  function color(value) {
    var text = String(value || '').trim();
    return global.CSS && CSS.supports && CSS.supports('color', text) ? text : '';
  }
  function background(bg, opacity) {
    var value = color(bg);
    if (!value) return '';
    var alpha = Math.max(0, Math.min(100, number(opacity, 100))) / 100;
    var hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
    if (hex) {
      var full = hex[1].length === 3 ? hex[1].split('').map(function (part) { return part + part; }).join('') : hex[1];
      return 'rgba(' + parseInt(full.slice(0, 2), 16) + ',' + parseInt(full.slice(2, 4), 16) + ',' +
        parseInt(full.slice(4, 6), 16) + ',' + alpha + ')';
    }
    var mixed = 'color-mix(in srgb, ' + value + ' ' + (alpha * 100) + '%, transparent)';
    return global.CSS && CSS.supports && CSS.supports('color', mixed) ? mixed : value;
  }
  function radius(values, prefix) {
    var corners = ['TL', 'TR', 'BR', 'BL'];
    if (corners.some(function (corner) { return own(values, prefix + 'Radius' + corner); })) {
      return corners.map(function (corner) {
        return number(values[prefix + 'Radius' + corner], 0) + 'px';
      }).join(' ');
    }
    return String(values[prefix + 'Radius'] || '');
  }
  function padding(values, prefix) {
    var pad = Math.max(2, Math.min(28, number(values[prefix + 'Padding'], number(values.bubblePadding, 10))));
    return (pad - 0.5) + 'px ' + (pad + 3) + 'px';
  }
  function fontFamily(value) {
    if (value === 'serif') return 'Georgia, "Songti SC", serif';
    if (value === 'mono') return '"SF Mono", Menlo, monospace';
    return '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  }
  function shadow(values, prefix) {
    if (values[prefix + 'ShadowVisible'] === false) return 'none';
    return number(values[prefix + 'ShadowX'], 0) + 'px ' + number(values[prefix + 'ShadowY'], 2) + 'px ' +
      number(values[prefix + 'ShadowBlur'], 6) + 'px ' + number(values[prefix + 'ShadowSpread'], 0) + 'px ' +
      (color(values[prefix + 'ShadowColor']) || '#000000');
  }
  function set(node, property, value, applied) {
    if (!value || !global.CSS || !CSS.supports || CSS.supports(property, value)) {
      if (!value) return;
      node.style.setProperty(property, value);
      applied.push(property);
    }
  }
  function clear(node) {
    var previous = (node.getAttribute(APPLIED) || '').split(',').filter(Boolean);
    previous.forEach(function (property) { node.style.removeProperty(property); });
    node.removeAttribute(APPLIED);
  }
  function paintBubble(node, mine, explicit, resolved) {
    var prefix = mine ? 'myBubble' : 'partnerBubble';
    var applied = [];
    if (any(explicit, [prefix + 'Bg', prefix + 'Opacity'])) {
      set(node, 'background-color', background(resolved[prefix + 'Bg'], resolved[prefix + 'Opacity']), applied);
    }
    if (own(explicit, prefix + 'Color')) set(node, 'color', color(resolved[prefix + 'Color']), applied);
    if (any(explicit, [prefix + 'Radius', prefix + 'RadiusTL', prefix + 'RadiusTR', prefix + 'RadiusBR', prefix + 'RadiusBL'])) {
      set(node, 'border-radius', radius(resolved, prefix), applied);
    }
    if (any(explicit, [prefix + 'Padding', 'bubblePadding'])) set(node, 'padding', padding(resolved, prefix), applied);
    if (own(explicit, prefix + 'FontSize')) set(node, 'font-size', number(resolved[prefix + 'FontSize'], 12) + 'px', applied);
    if (own(explicit, prefix + 'FontFamily')) set(node, 'font-family', fontFamily(resolved[prefix + 'FontFamily']), applied);
    if (own(explicit, prefix + 'LineHeight')) set(node, 'line-height', String(number(resolved[prefix + 'LineHeight'], 1.4)), applied);
    if (any(explicit, [prefix + 'BorderWidth', prefix + 'BorderColor', prefix + 'BorderStyle'])) {
      set(node, 'border', number(resolved[prefix + 'BorderWidth'], 0) + 'px ' +
        (resolved[prefix + 'BorderStyle'] || 'solid') + ' ' + (color(resolved[prefix + 'BorderColor']) || 'transparent'), applied);
    }
    if (any(explicit, [prefix + 'ShadowVisible', prefix + 'ShadowColor', prefix + 'ShadowX', prefix + 'ShadowY',
      prefix + 'ShadowBlur', prefix + 'ShadowSpread'])) {
      set(node, 'box-shadow', shadow(resolved, prefix), applied);
    }
    if (applied.length) node.setAttribute(APPLIED, applied.join(','));
  }

  function apply(runtime) {
    var stream = document.getElementById('chatStream');
    if (!stream) return false;
    // Only nodes marked by set() can have inline properties to remove.
    stream.querySelectorAll('[' + APPLIED + ']').forEach(clear);
    stream.style.removeProperty('gap');
    if (!global.ChatBeauty || typeof global.ChatBeauty.resolve !== 'function') return false;
    var active = runtime && typeof runtime.current === 'function' ? runtime.current() : null;
    var roleId = active && active.type === 'role' ? String(active.id) : '';
    var explicit = Object.assign({}, readVars(GLOBAL_KEY));
    if (roleId) {
      var ownVars = readVars(ROLE_PREFIX + roleId);
      Object.keys(ownVars).forEach(function (key) {
        if (ownVars[key] !== null && ownVars[key] !== '') explicit[key] = ownVars[key];
      });
    }
    // No saved field means the signed stylesheet already owns every row.
    // The cleanup above still handles a user reverting to the original style.
    if (!Object.keys(explicit).some(function (key) { return own(explicit, key); })) return true;
    var resolved = global.ChatBeauty.resolve(roleId);
    stream.querySelectorAll('.msg-body').forEach(function (node) {
      var row = node.closest('.msg');
      if (row) paintBubble(node, row.classList.contains('me'), explicit, resolved);
    });
    if (own(explicit, 'bubbleGap')) stream.style.setProperty('gap', number(resolved.bubbleGap, 30) + 'px');
    stream.querySelectorAll('.msg').forEach(function (row) {
      var applied = [];
      if (own(explicit, 'bubbleMaxWidth')) set(row, 'max-width', number(resolved.bubbleMaxWidth, 85) + '%', applied);
      if (own(explicit, 'bubbleGapX')) {
        set(row, 'margin-left', number(resolved.bubbleGapX, 0) + 'px', applied);
        set(row, 'margin-right', number(resolved.bubbleGapX, 0) + 'px', applied);
      }
      if (applied.length) row.setAttribute(APPLIED, applied.join(','));
    });
    stream.querySelectorAll('.chat-avatar-mini').forEach(function (avatar) {
      var applied = [];
      if (own(explicit, 'avatarSize')) {
        set(avatar, 'width', number(resolved.avatarSize, 30) + 'px', applied);
        set(avatar, 'height', number(resolved.avatarSize, 30) + 'px', applied);
      }
      if (own(explicit, 'avatarRadius')) set(avatar, 'border-radius', number(resolved.avatarRadius, 50) + '%', applied);
      if (applied.length) avatar.setAttribute(APPLIED, applied.join(','));
    });
    return true;
  }

  function install(runtime) {
    var stream = document.getElementById('chatStream');
    if (!stream || stream.getAttribute('data-r3-beauty-observed') === '1') return;
    stream.setAttribute('data-r3-beauty-observed', '1');
    var scheduled = 0;
    function schedule() {
      if (scheduled) return;
      scheduled = requestAnimationFrame(function () { scheduled = 0; apply(runtime); });
    }
    new MutationObserver(schedule).observe(stream, { childList: true, subtree: true });
    global.addEventListener('storage', function (event) {
      var active = runtime && typeof runtime.current === 'function' ? runtime.current() : null;
      var roleKey = active && active.type === 'role' ? ROLE_PREFIX + active.id : '';
      if (event.key === GLOBAL_KEY || event.key === roleKey) schedule();
    });
    apply(runtime);
  }

  global.MAOMAOV21Beauty = Object.freeze({ apply: apply, install: install });
})(window);
