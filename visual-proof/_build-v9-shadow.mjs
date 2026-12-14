// V9 R3 原生单 DOM 挂载（Shadow DOM 隔离，无 iframe）
// 每屏 = 一个 shadow host；签收页 CSS/body/script 注入 shadow root；
// script 包 (function(document){...})(shadowProxy) 实现作用域隔离。
import { readFileSync, writeFileSync } from 'node:fs';

const SHELL = 'visual-proof/v9-shell.html';
const PAGES = 'D:/MAOMAO/handoff/settings-r3-incoming/extracted/pages';
const manifest = JSON.parse(readFileSync(PAGES + '/manifest.json', 'utf8'));
let shell = readFileSync(SHELL, 'utf8');

// 主脚本 null 安全网：所有 $('id').addEventListener → 安全包装（旧母屏 DOM 已被替换）
const scriptStart = shell.indexOf('<script>');
const mainStart = shell.indexOf("const $=", scriptStart);
const mainEnd = shell.indexOf('</script>', mainStart);
let main = shell.slice(mainStart, mainEnd);
main = main.replace(/\$\('([^']+)'\)\.addEventListener/g, "($('$1')||{addEventListener(){}}).addEventListener");
// 常见直接赋值： $('id').type= / .textContent= / .checked= → 加可选链保护
main = main.replace(/\$\('([^']+)'\)\.style\./g, "($('$1')||{style:{}}).style.");
main = main.replace(/\$\('([^']+)'\)\.(type|textContent|value|checked|classList|dataset)=/g, "($('$1')||{}).$2=");
// 收集旧业务函数名，稍后在主脚本末尾追加 no-op 声明（函数提升覆盖）
const fnNames = [...new Set([...main.matchAll(/function ([a-zA-Z][a-zA-Z0-9_]*)\s*\(/g)].map(m => m[1]))];
const keepFns = new Set(['warp','setActive','enterPage','backToIndex','resetLiquid','liquidMaxSize','itemPosition']);
const noopNames = fnNames.filter(n => !keepFns.has(n));
const noopDecls = '\n/* V9: 原生挂载接管旧母屏业务，以下置空避免 null DOM 抛错 */\n' +
  noopNames.map(n => 'function ' + n + '(){return undefined;}').join('\n') + '\n';
shell = shell.slice(0, mainStart) + main + noopDecls + shell.slice(mainEnd);

// 清空 13 屏 screen-inner 为 shadow host
for (const meta of manifest) {
  const re = new RegExp('(<section[^>]*data-integrated-page="' + meta.key + '"[^>]*>)([\\s\\S]*?)(</section>)');
  const rep = '$1<div class="screen-inner v9-shadow-host" data-v9-page="' + meta.key + '"></div>$3';
  shell = shell.replace(re, rep);
}

// 读取 13 页数据（CSS 原样，body 原样，script 原样；真实键替换）
const pages = manifest.map(meta => {
  let html = readFileSync(PAGES + '/' + meta.key + '-' + meta.filename, 'utf8');
  // 样机 _v19_*_preview 键 → 正式契约键（保持每页数据语义，不使用预览键）
  const keyMap = {
    'sticker_libraries_v19_preview': 'sticker_libraries',
    'call_settings_v19_preview': 'call_settings',
    'regex-filter-v19-preview': 'regex_rules',
    'companion-protocol-v19-local-preview': 'chat_rp_protocol_',
    'external-tools-v19-v2-preview-services': 'external_tools_services',
    'chat-experience-v19-v2-preview': 'chat_experience_settings',
    'v19-voice-page-preview': 'voice_settings',
    'v19-cloud-device-preview': 'cloud_devices',
    'v19-appearance-preview': 'appearance_settings'
  };
  for (const [from,to] of Object.entries(keyMap)) html = html.replace(new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'g'), to);
  html = html.replace(/system-terminal-[a-z0-9-]*-preview/g, m => m.replace('-preview',''));
  const styleM = html.match(/<style[^>]*>([\s\S]*?)<\/style>/i);
  let css = styleM ? styleM[1] : '';
  // body 全局规则映射到 :host；:root 映射到 :host
  css = css.replace(/(^|\})\s*:root\s*\{/g, '$1 :host {').replace(/(^|\})\s*body\s*\{/g, '$1 :host {');
  css = css.replace(/\bbody\.(theme-[a-z]+)/g, '$1').replace(/\bbody\s+([.#\[])/g, '$1');
  const bodyM = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  let body = bodyM ? bodyM[1] : '';
  let scripts = [...body.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(x => x[1]);
  // R3 继承：配置刷新恢复。签收页样机只写不读，这里在 IIFE 内注入读取真实键的恢复钩子（不改视觉 DOM）。
  if (meta.key === '05') {    scripts = scripts.map(code => {
      const restoreHook = `
  /* V9 真实业务：刷新后从 appearance_settings 恢复 */
  try { const saved=JSON.parse(localStorage.getItem('appearance_settings')||'null');
    if (saved && typeof saved==='object') {
      if (saved.theme && typeof applyThemePreview==='function') applyThemePreview(saved.theme);
      if (saved.fontSize && $('fontSize')) { $('fontSize').value=saved.fontSize; $('fontSize').dispatchEvent(new Event('input')); }
      if (typeof saved.systemTheme==='boolean' && systemTheme && systemTheme.set) systemTheme.set(saved.systemTheme);
      if (typeof saved.motion==='boolean' && motion && motion.set) motion.set(saved.motion);
    }
  } catch(e) {}
`;
      return code.replace(/\}\)\(\);\s*$/, restoreHook + '\n})();');
    });
  }
  // 11 贴纸管理：大图走现有媒体存储（MAOMAOWallpaperStore → IndexedDB），localStorage 仅存引用，
  // 解决大图片撑爆 localStorage 配额的风险；视觉与交互不变。
  if (meta.key === '11') {
    scripts = scripts.map(code => {
      let c = code;
      // 1) 保存时剥离大 dataUrl 到 IndexedDB
      c = c.replace(
        "  const saveLibraries = (items) => {\n    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); return true; }\n    catch (_) { toast('预览存储空间不足'); return false; }\n  };",
        `  const saveLibraries = (items) => {
    try {
      var _store = window.MAOMAOWallpaperStore;
      if (_store && typeof _store.saveByKey === 'function') {
        (items || []).forEach(function (lib) {
          if (!lib || !Array.isArray(lib.stickers)) return;
          lib.stickers.forEach(function (st) {
            if (st && typeof st.img === 'string' && st.img.indexOf('data:image/') === 0 && st.img.length > 60000) {
              var mediaKey = 'sticker_media_' + st.id;
              try { _store.saveByKey(mediaKey, st.img).catch(function () {}); st.mediaKey = mediaKey; st.img = ''; } catch (e) {}
            }
          });
        });
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); return true;
    }
    catch (_) { toast('预览存储空间不足'); return false; }
  };
  // 媒体存储回读：把 IndexedDB 中的大图补回 img 元素（不改变布局）
  const hydrateMedia = (imgEl, sticker) => {
    if (!imgEl || !sticker) return;
    var _store = window.MAOMAOWallpaperStore;
    if (sticker.mediaKey && _store && typeof _store.getByKey === 'function') {
      _store.getByKey(sticker.mediaKey).then(function (url) { if (url) imgEl.src = url; }).catch(function () {});
    }
  };`
      );
      // 2) 渲染处补图（封面 + 列表缩略图）
      // makeCover 原条件只认 sticker.img；媒体化后 img 已剥离到 IndexedDB，需同时认 mediaKey
      c = c.replace(
        "if (sticker && sticker.img) {",
        "if (sticker && (sticker.img || sticker.mediaKey)) {"
      );
      c = c.replace(
        "const img = document.createElement('img'); img.src = sticker.img; img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';",
        "const img = document.createElement('img'); if (sticker.img) img.src = sticker.img; img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer'; hydrateMedia(img, sticker);"
      );
      c = c.replace(
        "const img = document.createElement('img'); img.src = sticker.img; img.alt = sticker.desc || '贴纸'; img.loading='lazy'; img.referrerPolicy='no-referrer';",
        "const img = document.createElement('img'); if (sticker.img) img.src = sticker.img; img.alt = sticker.desc || '贴纸'; img.loading='lazy'; img.referrerPolicy='no-referrer'; hydrateMedia(img, sticker);"
      );
      return c;
    });
  }
  // 12 数据与备份：新版已有控件（EXPORT / SELECT FILE / EXPORT-SELECTED / RESTORE-SELECTED）
  // 直接接正式备份恢复引擎 window.MAOMAOBackupEngine（backup.js schema2），不回退旧版设置界面。
  if (meta.key === '12') {
    scripts = scripts.map(code => {
      const wire = `
  /* V9 真实业务：接正式备份/恢复引擎（复用 settings/js/backup.js，不显示旧版界面） */
  try {
    const eng = window.MAOMAOBackupEngine;
    if (eng && typeof eng.exportAll === 'function') {
      const stop = (handler) => (e) => { e.stopImmediatePropagation(); e.preventDefault(); handler(e); };
      const ex = document.getElementById('exportFullBtn');
      if (ex) ex.addEventListener('click', stop(() => { eng.exportAll(); }), true);
      const exm = document.getElementById('exportModuleBtn');
      if (exm) exm.addEventListener('click', stop(() => { eng.exportScope(typeof selected!=='undefined' ? selected : ''); }), true);
      const ff = document.getElementById('fullFile');
      if (ff) ff.addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value=''; if (f) eng.importFile(f); }, true);
      const mf = document.getElementById('moduleFile');
      if (mf) mf.addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value=''; if (f) eng.importFile(f, typeof selected!=='undefined' ? selected : ''); }, true);
    }
  } catch(e) {}
`;
      return code.replace(/\}\)\(\);\s*$/, wire + '\n})();');
    });
  }
  body = body.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '').trim();
  return { key: meta.key, title: meta.title, css, body, scripts };
});

// 旧业务函数已在主脚本末尾 no-op（见上方），保留纯导航函数。

const dataJson = JSON.stringify(pages).replace(/</g, '\\u003c');
const mounter = `
<script>
/* V9 R3 原生单 DOM 挂载器（Shadow DOM 隔离 / 无 iframe / 按需挂载） */
(() => {
  'use strict';
  const PAGES = ${dataJson};
  const byKey = {}; PAGES.forEach(p => byKey[p.key] = p);
  const mounted = new Map();

  function makeProxy(root, bodyEl) {
    // 查询类转发到 shadow root；构造/全局类转发到 document
    // 缺失元素返回全能哑对象（Proxy）：任意属性/方法调用都安全返回，避免签收页边界元素不存在时抛错。
    const noopFn = () => {};
    const stubBase = { style:{}, classList:{ add:noopFn, remove:noopFn, toggle:noopFn, contains:()=>false }, dataset:{}, textContent:'', value:'', hidden:false, checked:false, disabled:false,
      setAttribute:noopFn, getAttribute:()=>null, addEventListener:noopFn, removeEventListener:noopFn, appendChild:noopFn, append:noopFn, remove:noopFn,
      replaceChildren:noopFn, insertAdjacentHTML:noopFn, querySelector:()=>null, querySelectorAll:()=>[], focus:noopFn, click:noopFn, closest:()=>null,
      getBoundingClientRect:()=>({top:0,left:0,width:0,height:0,bottom:0,right:0}), scrollIntoView:noopFn, select:noopFn, reset:noopFn, submit:noopFn };
    const stub = () => new Proxy(stubBase, { get(t,p){ if (p in t) return t[p]; return noopFn; }, set(t,p,v){ t[p]=v; return true; } });
    return {
      getElementById: id => root.getElementById(id) || stub(),
      querySelector: s => root.querySelector(s) || stub(),
      querySelectorAll: s => root.querySelectorAll(s),
      createElement: t => document.createElement(t),
      createTextNode: t => document.createTextNode(t),
      createDocumentFragment: () => document.createDocumentFragment(),
      addEventListener: (t, fn, o) => document.addEventListener(t, fn, o),
      removeEventListener: (t, fn, o) => document.removeEventListener(t, fn, o),
      body: bodyEl || root,
      documentElement: bodyEl || root,
      fonts: document.fonts,
      hidden: false,
      activeElement: document.activeElement
    };
  }
  const RESTORE_MAP = {
    '05': 'appearance_settings',
    '06': 'regex_rules',
    '07': 'companion_protocol',
    '08': 'external_tools_services',
    '09': 'chat_experience_settings',
    '10': 'call_settings',
    '11': 'sticker_libraries',
    '03': 'voice_settings',
    '04': 'cloud_devices'
  };
  function restoreSaved(root, key) {    const storeKey = RESTORE_MAP[key]; if (!storeKey) return;
    const raw = localStorage.getItem(storeKey); if (!raw) return;
    const data = JSON.parse(raw); if (!data || typeof data !== 'object' && !Array.isArray(data)) return;
    // 外观：主题/字号/开关——点击签收页自身控件触发其内部 apply 逻辑
    if (key === '05') {
      if (data.theme) { const t = root.querySelector('[data-theme="' + data.theme + '"]'); if (t) t.click(); }
      if (data.fontSize && root.getElementById('fontSize')) { const f=root.getElementById('fontSize'); f.value=data.fontSize; f.dispatchEvent(new Event('input',{bubbles:true})); }
      if (typeof data.systemTheme === 'boolean' && root.getElementById('systemThemeSwitch')) {
        const sw=root.getElementById('systemThemeSwitch'); if (data.systemTheme !== (sw.getAttribute('aria-pressed')==='true')) sw.click();
      }
      if (typeof data.motion === 'boolean' && root.getElementById('motionSwitch')) {
        const sw=root.getElementById('motionSwitch'); if (data.motion !== (sw.getAttribute('aria-pressed')==='true')) sw.click();
      }
    }
  }
  function mountPage(key) {
    if (mounted.has(key)) return;
    const p = byKey[key]; if (!p) return;
    const host = document.querySelector('.v9-shadow-host[data-v9-page="' + key + '"]');
    if (!host || host.shadowRoot) return;
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = ':host{display:block;position:absolute;inset:0;overflow:hidden} :host(.hide){display:none}' + p.css;
    root.append(style);
    const wrap = document.createElement('div');
    wrap.innerHTML = p.body;
    root.append(wrap);
    // 让签收页代码里的 document.body 指向 shadow 内的真实容器（有 classList/style），
    // 修复 applyThemePreview 等 document.body.classList.toggle 在 shadow root 上抛错。
    const bodyEl = wrap.firstElementChild || wrap;
    const proxy = makeProxy(root, bodyEl);
    // 真实业务桥（脚本前）：把应用真实键并入签收页自身键，供其 readState 读取。
    try { window.MAOMAO_V9_BRIDGE && window.MAOMAO_V9_BRIDGE.prepare(key, root); } catch (e) {}
    (p.scripts || []).forEach(code => {
      try { new Function('document', 'window', code)(proxy, window); } catch (e) { console.error('V9 page ' + key + ' script error:', e); }
    });
    // 真实业务桥（脚本后）：回填控件；随后绑定保存监听。
    try { window.MAOMAO_V9_BRIDGE && window.MAOMAO_V9_BRIDGE.after(key, root); } catch (e) {}
    // R3 继承：配置刷新恢复——通过触发签收页自身控件，复用其内部逻辑（不改视觉 DOM）。
    try { restoreSaved(root, key); } catch (e) {}
    try { window.MAOMAO_V9_BRIDGE && window.MAOMAO_V9_BRIDGE.bind(key, root); } catch (e) {}
    // 外观页：保存时把签收页设置同步到项目真实业务键（maomao_theme / font_size_global），
    // 让聊天等应用真正消费到；签收页自身对象键保留作变更记录。
    if (key === '05') {
      try {
        const saveBtn = root.getElementById('saveSettings');
        if (saveBtn) saveBtn.addEventListener('click', () => {
          try {
            const st = JSON.parse(localStorage.getItem('appearance_settings') || 'null');
            if (!st) return;
            if (st.theme) {
              const dark = st.theme === 'dark' || (st.theme === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
              localStorage.setItem('maomao_theme', dark ? 'dark' : 'light');
            }
            if (st.fontSize) localStorage.setItem('font_size_global', String(st.fontSize));
          } catch (e) {}
        });
      } catch (e) {}
    }
    mounted.set(key, root);
  }
  const orig = window.setActive;
  if (typeof setActive === 'function') {
    window.setActive = function(idx, animate) { orig(idx, animate); if (Number.isInteger(idx) && idx >= 0 && idx < 13) mountPage(String(idx+1).padStart(2,'0')); };
  }
  const meta = document.querySelector('meta[name="mao-account-id"]');
  window.__V9_ACCOUNT__ = { accountId: (meta && meta.content) || (window.__MAO_ACCOUNT_SCOPE__ && window.__MAO_ACCOUNT_SCOPE__.accountId) || '' };
  window.__V9_MOUNT__ = { mountPage, get mounted() { return Array.from(mounted.keys()); }, pages: PAGES.map(p => p.key) };
})();
</script>
`;
const bodyEnd = shell.lastIndexOf('</body>');
// 正式备份/恢复引擎：backup-modules.js 必须先于 backup.js（项目契约）
const engineScripts = '<script src="../shared/js/wallpaper-store.js"><\/script>\n<script src="../shared/js/phone/mcp-client.js?v=20261124restore1"><\/script>\n<script src="js/backup-modules.js"><\/script>\n<script src="js/backup.js"><\/script>\n<script src="js/v9-real-bridge.js"><\/script>\n';
shell = shell.slice(0, bodyEnd) + engineScripts + mounter + shell.slice(bodyEnd);
writeFileSync('settings/settings.html', shell);
console.log('built shadow version bytes=' + shell.length);
