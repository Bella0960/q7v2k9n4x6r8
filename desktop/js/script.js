// ===== Toast =====
var toastEl = document.querySelector('#toast');
var toastTimer = null;
function showToast(msg) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1800);
}

// App shortcut navigation is owned by the single capture-phase handler in index.html.

// ===== 桌面主题：应用外观页保存的壁纸与图标底色（写入方为 settings/appearance.html） =====
(function () {
  // Wallpaper is read once by the IndexedDB/legacy-compatible desktop loader in index.html.
  // 图标风格：毛玻璃(半透明底+背景模糊) / 纯净(实色底无模糊)。
  // 写入方为 appearance.html（home_icon_style / home_custom_icon_bg），消费方为 styles.css 的
  // .app-icon { background: var(--icon-bg); backdrop-filter: var(--icon-blur) }
  try {
    var root = document.documentElement;
    var customBg = localStorage.getItem('home_custom_icon_bg');
    var style = localStorage.getItem('home_icon_style');
    var isClean = style === 'clean';
    // 默认衬底沿用 Mao. Soft 素材的配色，已保存的外观选择优先。
    var iconBg = style ? (isClean ? '#F2F2F7' : 'rgba(255, 255, 255, 0.6)') : '#C9C9C9';
    // 桌面透明度（home_desktop_opacity 20-100）：作用于样式派生的图标底色 alpha；
    // 用户自定义底色（home_custom_icon_bg）为显式取值，不参与混合。
    var opacity = NaN;
    try {
      var opacityRaw = parseInt(localStorage.getItem('home_desktop_opacity'), 10);
      if (Number.isFinite(opacityRaw)) opacity = Math.min(100, Math.max(20, opacityRaw)) / 100;
    } catch (error) {}
    var resolvedBg = customBg || iconBg;
    if (!customBg && Number.isFinite(opacity)) {
      var match = /rgba?\((\s*\d+\s*),(\s*\d+\s*),(\s*\d+\s*)(?:\s*,\s*([\d.]+))?\)/.exec(iconBg) ||
                  /^#([0-9a-f]{6})$/i.exec(String(iconBg).trim());
      if (match && match[1] != null) {
        var r, g, b;
        if (match[4] != null) {
          r = parseInt(match[1], 10); g = parseInt(match[2], 10); b = parseInt(match[3], 10);
        } else {
          var hex = match[1];
          r = parseInt(hex.slice(0, 2), 16); g = parseInt(hex.slice(2, 4), 16); b = parseInt(hex.slice(4, 6), 16);
        }
        resolvedBg = 'rgba(' + r + ',' + g + ',' + b + ',' + opacity + ')';
      }
    }
    if (style || customBg || Number.isFinite(opacity)) root.setAttribute('data-mao-icon-finish', '');
    else root.removeAttribute('data-mao-icon-finish');
    root.style.setProperty('--icon-bg', resolvedBg);
    // 模糊：毛玻璃开 blur，纯净关掉（此前 CSS 写死 none，毛玻璃一直不生效）。
    // WebKit 导航预算：37 个图标的 backdrop blur 是返回桌面帧停滞的主因
    // （本地 WebKit 消融 raf2 700→230ms）。底色不透明时 blur 完全不可见，
    // 直接关掉零视觉变化；底色半透明时 blur 是玻璃效果本身，保留但推迟到
    // 首帧后空闲时触发（有界），桌面先可交互、玻璃随后落定。
    var alphaMatch = /rgba\([^)]*,\s*([\d.]+)\s*\)/.exec(String(resolvedBg));
    var translucent = alphaMatch ? parseFloat(alphaMatch[1]) < 1
      : !/^#[0-9a-f]{3,8}$/i.test(String(resolvedBg).trim()) &&
        !/^rgb\(/.test(String(resolvedBg).trim());
    if (isClean || !translucent) {
      root.style.setProperty('--icon-blur', 'none');
    } else {
      root.style.setProperty('--icon-blur', 'none');
      var applyBlur = function () { root.style.setProperty('--icon-blur', 'blur(14px)'); };
      if (window.requestIdleCallback) requestIdleCallback(applyBlur, { timeout: 1500 });
      else setTimeout(applyBlur, 400);
    }
  } catch (e) {}
})();
