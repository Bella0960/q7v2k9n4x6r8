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
  var SCOPE_KEY = 'maomao_color_scope_v1';
  var routeBase='/';
  try { if(global.document.currentScript?.src)routeBase=new URL('../../',global.document.currentScript.src).pathname; }catch(_){}
  var WATCHED = [
    'maomao_color_mode', SCOPE_KEY,
    'settings_dark_mode',
    'custom_font_family', 'custom_font_latin', 'custom_font_weight',
    'home_icon_density', 'home_desktop_opacity',
    'active_font_preset_id', 'custom_font_url'
  ];
  var LEGACY_DARK_KEY = 'settings_dark_mode';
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
  function pageScope() {
    var path=String(global.location?.pathname || '/');
    if(path.indexOf(routeBase)===0)path='/'+path.slice(routeBase.length);
    if (/^\/chat(?:\/|$)/.test(path))return 'chat';
    if (/^\/(?:index\.html)?$/.test(path)||/^\/desktop(?:\/|$)/.test(path))return 'desktop';
    return 'global';
  }
  function scopeEnabled() {
    try {
      var scope=JSON.parse(read(SCOPE_KEY)||'null');
      return !(scope&&typeof scope==='object'&&!Array.isArray(scope)&&scope[pageScope()]===false);
    }catch(_){return true;}
  }
  function resolveMode() {
    if(!scopeEnabled())return 'system';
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

  // 旧设置页体系（settings/css/settings.css、cloud-push、backup-center、admin/cloud）
  // 用 html.dark 类切换深色变量。这里把新颜色模式同步过去，两套体系不再各走各的。
  function systemPrefersDark() {
    try {
      return !!(global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches);
    } catch (e) { return false; }
  }
  function resolveDarkClass() {
    var mode = resolveMode();
    if (mode === 'dark') return true;
    if (mode === 'light') return false;
    // system：从未设置新键时兼容旧开关 settings_dark_mode=1，其余跟随系统
    if (scopeEnabled() && !read(MODE_KEY) && read(LEGACY_DARK_KEY) === '1') return true;
    return systemPrefersDark();
  }
  function applyLegacyDarkClass() {
    var el = root();
    if (resolveDarkClass()) el.classList.add('dark');
    else el.classList.remove('dark');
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
      applyLegacyDarkClass();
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

  // system 模式下跟随操作系统明暗切换（单一监听器，非轮询）
  try {
    var darkQuery = global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)');
    if (darkQuery && typeof darkQuery.addEventListener === 'function') {
      darkQuery.addEventListener('change', function () {
        if (resolveMode() === 'system') applyAll();
      });
    }
  } catch (e) {}

  var runtime = {
    version: 1,
    watched: WATCHED.slice(),
    apply: applyAll,
    colorMode: function () { return applyColorMode(); },
    refreshAppBackground: applyAppBackground
  };
  global.MAOMAOAppearanceRuntime = runtime;

  // 首屏防闪：head 内加载时立即同步打上颜色属性与 dark 类（此时 documentElement 已存在），
  // 字体/密度/底图等需要完整文档的部分留给 DOMContentLoaded。
  try { applyColorMode(); applyLegacyDarkClass(); } catch (e) {}

  if (doc().readyState === 'loading') {
    doc().addEventListener('DOMContentLoaded', applyAll, { once: true });
  } else {
    applyAll();
  }
})(typeof window !== 'undefined' ? window : globalThis);
