/* MAOMAO 外观运行时：界面配色的唯一消费入口（外观配置的全局统一消费）
 *
 * 职责：把外观配置解析成 documentElement 上的属性与 CSS 变量，让任意页面零改动生效。
 *   - 颜色模式 maomao_color_mode：light | dark | system（缺省 system，保持既有深色媒体查询行为）
 *   - 字体家族/字重：custom_font_family / custom_font_latin / custom_font_weight
 *     （已选自定义字体文件 active_font_preset_id 时，家族预设让位，避免覆盖用户字体方案）
 *   - APP 页面底图：app_page_wallpaper（IndexedDB，经 MAOMAOWallpaperStore 读取）
 *   - 桌面密度：home_icon_density（color-mode.css 消费）
 * 不写任何业务数据，不触碰 localStorage 配置本身；存储监听让多开页面实时跟随。
 */
(function (global) {
  'use strict';

  if (global.MAOMAOAppearanceRuntime) return;

  var MODE_KEY = 'maomao_color_mode';
  var WATCHED = [
    'maomao_color_mode',
    'custom_font_family', 'custom_font_latin', 'custom_font_weight',
    'home_icon_density', 'home_desktop_opacity',
    'active_font_preset_id', 'custom_font_url'
  ];
  var FONT_STACKS = {
    cjk: {
      songti: '"Songti SC","STSong","SimSun",serif',
      heiti: '"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif',
      system: 'system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif'
    },
    latin: {
      mono: '"Courier New","SF Mono",Consolas,monospace',
      serif: 'Georgia,"Times New Roman",serif',
      sans: 'Arial,"Helvetica Neue",sans-serif'
    }
  };

  function doc() { return global.document; }
  function root() { return doc().documentElement; }
  function read(key) {
    try { return global.localStorage.getItem(key); } catch (e) { return null; }
  }
  function hasCustomFontFile() {
    try {
      if (global.localStorage.getItem('active_font_preset_id')) return true;
      if (global.localStorage.getItem('custom_font_url')) return true;
    } catch (e) {}
    return false;
  }
  function resolveMode() {
    var value = read(MODE_KEY);
    return (value === 'light' || value === 'dark' || value === 'system') ? value : 'system';
  }

  function applyColorMode() {
    var mode = resolveMode();
    root().setAttribute('data-mao-color-mode', mode);
    return mode;
  }

  function applyFont() {
    var rootEl = root();
    if (hasCustomFontFile()) {
      // 用户已选自定义字体方案（font-loader.js 注入 @font-face）——家族预设让位。
      rootEl.removeAttribute('data-mao-font-family');
      rootEl.style.removeProperty('--mao-font-stack');
    } else {
      var cjk = FONT_STACKS.cjk[read('custom_font_family')] || '';
      var latin = FONT_STACKS.latin[read('custom_font_latin')] || '';
      if (cjk || latin) {
        var stack = [latin, cjk].filter(Boolean).join(',');
        rootEl.setAttribute('data-mao-font-family', 'preset');
        rootEl.style.setProperty('--mao-font-stack', stack);
      } else {
        rootEl.removeAttribute('data-mao-font-family');
        rootEl.style.removeProperty('--mao-font-stack');
      }
    }
    var weight = read('custom_font_weight');
    if (weight && /^(300|400|500|600)$/.test(weight)) {
      rootEl.setAttribute('data-mao-font-weight', weight);
    } else {
      rootEl.removeAttribute('data-mao-font-weight');
    }
  }

  function applyDensity() {
    var value = read('home_icon_density');
    if (value === 'compact' || value === 'balanced' || value === 'spacious') {
      root().setAttribute('data-mao-icon-density', value);
    } else {
      root().removeAttribute('data-mao-icon-density');
    }
  }

  function applyAppBackground() {
    var rootEl = root();
    var store = global.MAOMAOWallpaperStore;
    if (!store || typeof store.getByKey !== 'function') return Promise.resolve(false);
    return store.getByKey('app_page_wallpaper').then(function (dataUrl) {
      if (dataUrl) {
        rootEl.setAttribute('data-mao-app-bg', '1');
        rootEl.style.setProperty('--mao-app-bg-img', 'url("' + dataUrl + '")');
        return true;
      }
      rootEl.removeAttribute('data-mao-app-bg');
      rootEl.style.removeProperty('--mao-app-bg-img');
      return false;
    }).catch(function () {
      rootEl.removeAttribute('data-mao-app-bg');
      return false;
    });
  }

  var applying = false;
  function applyAll() {
    if (applying) return;
    applying = true;
    try {
      applyColorMode();
      applyFont();
      applyDensity();
    } finally { applying = false; }
    applyAppBackground();
  }

  // 配置写入方（设置页）与消费方（任意页面）跨页实时同步。
  global.addEventListener('storage', function (event) {
    if (!event || !event.key || WATCHED.indexOf(event.key) !== -1 ||
        event.key === 'app_page_wallpaper') applyAll();
  });

  var runtime = {
    version: 1,
    watched: WATCHED.slice(),
    apply: applyAll,
    colorMode: function () { return applyColorMode(); },
    refreshAppBackground: applyAppBackground
  };
  global.MAOMAOAppearanceRuntime = runtime;

  if (doc().readyState === 'loading') {
    doc().addEventListener('DOMContentLoaded', applyAll, { once: true });
  } else {
    applyAll();
  }
})(typeof window !== 'undefined' ? window : globalThis);
