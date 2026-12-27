/* native-feel.js —— 全局"原生手感"增强
   3. 点击震动反馈（安卓生效，iOS 自动跳过）
   引入方式：每个页面 <head> 中、font-loader.js 之后同步引入 */
(function () {
'use strict';

    /* Global first-paint statusbar setting: native-feel is loaded synchronously
       in <head> on app pages. Apply the existing preference before any mock
       statusbar is painted, even where statusbar-control.js loads at </body>.
       This does not create a statusbar or change the Home Indicator. */
    (function prepaintStatusbarVisibility() {
        var attr = 'data-maomao-statusbar-hidden';
        try {
            if (window.localStorage.getItem('settings_statusbar') === '0') {
                document.documentElement.setAttribute(attr, '');
            } else {
                document.documentElement.removeAttribute(attr);
            }
        } catch (_) { /* Same safe fallback as statusbar-control.js. */ }
        if (document.getElementById('maomao-statusbar-prepaint')) return;
        var rule = document.createElement('style');
        rule.id = 'maomao-statusbar-prepaint';
        rule.textContent = 'html[' + attr + '] .status-bar,' +
            'html[' + attr + '] [data-maomao-system-statusbar]{display:none!important}';
        (document.head || document.documentElement).appendChild(rule);
    })();

    /* ---------- Theme layer: default stays Classic; glass is strictly opt-in ---------- */
    var MAOMAO_THEME_KEY = 'maomao_theme';
    var maomaoThemeRoot = document.documentElement;
    var maomaoThemeLink = null;
    var desktopThemeWaiters = [];
    var desktopThemeTimer = null;
    var desktopThemeNoticeTimer = null;
    var nativeFeelScript = document.currentScript;
    var isThemeDesktop = false;
    try {
        var appBase = new URL('../../', nativeFeelScript.src).pathname;
        isThemeDesktop = location.pathname === appBase || location.pathname === appBase + 'index.html';
    } catch (_) {}
    // These archived Classic screens have no glass/customization UI. Their
    // opt-in Liquid Glass path still installs the full stylesheet immediately.
    var classicWithoutGlassControls = /\/(?:forum\/forum|profile\/profile)\.html$/.test(location.pathname);
    function normalizeMaoMaoTheme(value) {
        return value === 'liquid-glass' ? 'liquid-glass' : 'classic';
    }
    function readMaoMaoTheme() {
        try { return normalizeMaoMaoTheme(window.localStorage.getItem(MAOMAO_THEME_KEY)); }
        catch (err) { return 'classic'; }
    }
    function ensureMaoMaoThemeStylesheet(loadOffCriticalPath) {
        maomaoThemeLink = document.getElementById('maomao-liquid-glass-theme');
        if (!maomaoThemeLink) {
            var current = document.currentScript ||
                document.querySelector('script[src*="shared/js/native-feel.js"]');
            if (!current || !current.src) return null;
            try {
                maomaoThemeLink = document.createElement('link');
                maomaoThemeLink.id = 'maomao-liquid-glass-theme';
                maomaoThemeLink.rel = 'stylesheet';
                var themeCssUrl = new URL('../css/liquid-glass-theme.css', current.src);
                themeCssUrl.searchParams.set('v', '20261024v1');
                var themeRelease = new URL(current.src).searchParams.get('mao_rev');
                if (/^[a-f0-9]{24}$/.test(themeRelease || '')) themeCssUrl.searchParams.set('mao_rev', themeRelease);
                maomaoThemeLink.href = themeCssUrl.href;
                var link = maomaoThemeLink;
                link.media = loadOffCriticalPath ? 'not all' : 'all';
                if (loadOffCriticalPath) {
                    link.setAttribute('data-mao-theme-loading', '');
                    link.addEventListener('load', function () { settleDesktopTheme(link, true); }, { once: true });
                    link.addEventListener('error', function () { settleDesktopTheme(link, false); }, { once: true });
                }
            } catch (err) {
                maomaoThemeLink = null;
                return null;
            }
        }

        /* Keep the theme layer after all page CSS so its higher-specificity glass rules win. */
        if (document.head && maomaoThemeLink.parentNode !== document.head) {
            document.head.appendChild(maomaoThemeLink);
        } else if (document.head && document.readyState !== 'loading' &&
                   document.head.lastElementChild !== maomaoThemeLink) {
            document.head.appendChild(maomaoThemeLink);
        }
        return maomaoThemeLink;
    }
    var themeLoadingMessage = '正在加载自定义样式…';
    function desktopThemeNotice(message, duration) {
        var toast = document.getElementById('toast');
        if (!toast || document.hidden) return;
        if (desktopThemeNoticeTimer !== null) window.clearTimeout(desktopThemeNoticeTimer);
        desktopThemeNoticeTimer = null;
        toast.textContent = message;
        toast.classList.add('show');
        if (duration) desktopThemeNoticeTimer = window.setTimeout(function () {
            if (toast.textContent === message) toast.classList.remove('show');
            desktopThemeNoticeTimer = null;
        }, duration);
    }
    function settleDesktopTheme(link, loaded) {
        if (link !== maomaoThemeLink || !link.hasAttribute('data-mao-theme-loading')) return;
        if (desktopThemeTimer !== null) window.clearTimeout(desktopThemeTimer);
        desktopThemeTimer = null;
        var waiters = desktopThemeWaiters.splice(0);
        link.removeAttribute('data-mao-theme-loading');
        var toast = document.getElementById('toast');
        if (toast && toast.textContent === themeLoadingMessage) toast.classList.remove('show');
        if (loaded) {
            link.media = 'all';
            if (!document.hidden) waiters.forEach(function (open) { open(); });
            return;
        }
        // Do not show the controls with missing styles. A later request can
        // retry the same versioned asset; normal navigation is never gated.
        link.remove();
        maomaoThemeLink = null;
        if (waiters.length) desktopThemeNotice('自定义样式暂未加载，请再试一次', 2200);
    }
    var initialTheme = readMaoMaoTheme();
    maomaoThemeRoot.setAttribute('data-theme', initialTheme);
    if (initialTheme === 'liquid-glass' || !classicWithoutGlassControls) {
        ensureMaoMaoThemeStylesheet(initialTheme === 'classic' && isThemeDesktop);
    }
    /* The parser adds page styles after this early script; move glass CSS to the end once parsing is done. */
    document.addEventListener('DOMContentLoaded', function () {
        if (readMaoMaoTheme() === 'liquid-glass') ensureMaoMaoThemeStylesheet();
    }, { once: true });
    window.MAOMAOTheme = {
        key: MAOMAO_THEME_KEY,
        get: readMaoMaoTheme,
        deferDesktopControls: function (open) {
            if (!isThemeDesktop) return false;
            var link = maomaoThemeLink || ensureMaoMaoThemeStylesheet(true);
            if (!link || !link.hasAttribute('data-mao-theme-loading')) return false;
            desktopThemeWaiters.push(open);
            if (desktopThemeTimer === null) {
                desktopThemeNotice(themeLoadingMessage);
                desktopThemeTimer = window.setTimeout(function () { settleDesktopTheme(link, false); }, 2500);
            }
            return true;
        },
        set: function (value) {
            var theme = normalizeMaoMaoTheme(value);
            try { window.localStorage.setItem(MAOMAO_THEME_KEY, theme); } catch (err) {}
            maomaoThemeRoot.setAttribute('data-theme', theme);
            if (theme === 'liquid-glass' || !classicWithoutGlassControls) {
                var link = ensureMaoMaoThemeStylesheet();
                if (link && theme === 'liquid-glass') link.media = 'all';
            }
            try {
                window.dispatchEvent(new CustomEvent('maomao:themechange', { detail: { theme: theme } }));
            } catch (err) {}
            return theme;
        }
    };


    /* ---------- 一、全局原生 CSS（脚本在 head 同步执行，先于首屏绘制注入） ---------- */
    var css = [
        'html {',
        '    -webkit-user-select: none;',
        '    user-select: none;',
        '    -webkit-touch-callout: none;',            /* 长按不弹出系统复制菜单 */
        '    -webkit-tap-highlight-color: transparent;',
        '    overscroll-behavior-y: none;',            /* 防止页面橡皮筋回弹/下拉刷新 */
        '    -webkit-overflow-scrolling: touch;',      /* 继承属性，所有滚动容器获得 iOS 惯性滚动 */
        '    opacity: 1;',
        '}',
        '* { -webkit-tap-highlight-color: transparent; }',
        /* 不强制覆盖各页面状态栏的背景，由页面自己的顶层排版决定是否透明。 */
        'html, body { overscroll-behavior-y: none; }',
        /* 内层滚动容器：阻止滚动到底后把回弹传给页面 */
        '[class*="scroll"], .chat-stage { overscroll-behavior-y: none; }',
        /* 输入类元素恢复可选中，否则无法打字/选字/粘贴 */
        'input, textarea, select, [contenteditable="true"] {',
        '    -webkit-user-select: text;',
        '    user-select: text;',
        '    -webkit-touch-callout: default;',
        '}',
        /* 消除双击缩放延迟 */
        'a, button, [role="button"] { touch-action: manipulation; }',
    ].join('\n');
    var style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);

    // Direct navigation. The lock has no visual effect and expires if navigation fails.
    var hideTimer = null;
    var navigating = false;
    function showPage() {
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = null;
        navigating = false;
        document.documentElement.classList.remove('nf-boot', 'nf-hide');
        try { sessionStorage.removeItem('nf_dir'); } catch (_) {}
    }
    showPage();
    window.addEventListener('pageshow', showPage);
    function lockNavigation() {
        navigating = true;
        document.documentElement.classList.add('nf-hide');
        hideTimer = setTimeout(showPage, 500);
    }

    function isPlainHref(href) {
        return !href || href.charAt(0) === '#' ||
            /^(javascript|mailto|tel):/i.test(href);
    }

    document.addEventListener('click', function (e) {
        /* 跳转已在进行中：吞掉所有后续点击，防双击竞态 */
        if (navigating) { e.preventDefault(); return; }
        if (e.defaultPrevented || e.button !== 0 ||
            e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

        var link = e.target.closest && e.target.closest('a[href]');
        if (link && !isPlainHref(link.getAttribute('href')) &&
            link.target !== '_blank' && !link.hasAttribute('download') &&
            link.href !== location.href) {
            lockNavigation();
            return; // Let the browser follow the link immediately.
        }
        var btn = e.target.closest && e.target.closest('[onclick]');
        if (btn && /location\s*\.\s*(href\s*=|replace\s*\(|assign\s*\()/i.test(btn.getAttribute('onclick'))) {
            lockNavigation();
        }
    }, false);

    /* SW 更新不再中途强制重载受保护页面
       新 SW 激活时会淘汰旧缓存；下一次正常页面跳转自然读取新版。
       在已有登录态的页面自动 reload 会引发第二次身份守卫校验，
       网络短时波动时造成看起来被踢回登录页的现象。 */
    if ('serviceWorker' in navigator) {
        var swHadController = !!navigator.serviceWorker.controller;
        navigator.serviceWorker.addEventListener('controllerchange', function () {
            if (!swHadController) { swHadController = true; return; }
            document.documentElement.setAttribute('data-maomao-sw-updated', '1');
        });
    }

    /* ---------- 六、全站底部 Home Indicator：应用内点击返回桌面 ---------- */
    (function loadMaoMaoHomeIndicator() {
        if (document.querySelector('script[data-maomao-home-indicator-loader]')) return;
        var nativeScript = document.currentScript || document.querySelector('script[src*="native-feel.js"]');
        if (!nativeScript || !nativeScript.src) return;
        var helper = document.createElement('script');
        helper.src = new URL('home-indicator.js?v=20261023v1', nativeScript.src).href;
        var helperRelease = new URL(nativeScript.src).searchParams.get('mao_rev');
        if (/^[a-f0-9]{24}$/.test(helperRelease || '')) {
            var helperUrl = new URL(helper.src);
            helperUrl.searchParams.set('mao_rev', helperRelease);
            helper.src = helperUrl.href;
        }
        helper.async = false;
        helper.setAttribute('data-maomao-home-indicator-loader', '1');
        (document.head || document.documentElement).appendChild(helper);
    })();


    /* ---------- MAOMAO PWA：令 Android 系统状态栏跟随当前应用顶部底色 ---------- */
    (function MAOMAOSystemBarColor() {
        function colorChannels(value) {
            var m = String(value || '').match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
            if (!m) return null;
            return {
                r: Math.max(0, Math.min(255, Number(m[1]))),
                g: Math.max(0, Math.min(255, Number(m[2]))),
                b: Math.max(0, Math.min(255, Number(m[3]))),
                a: m[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(m[4])))
            };
        }

        function compositeColor(element) {
            var chain = [];
            var node = element;
            var depth = 0;
            while (node && node.nodeType === 1 && depth < 18) {
                chain.push(node);
                node = node.parentElement;
                depth++;
            }
            var color = { r: 255, g: 255, b: 255, a: 1 };
            for (var i = chain.length - 1; i >= 0; i--) {
                var parsed = colorChannels(window.getComputedStyle(chain[i]).backgroundColor);
                if (!parsed || parsed.a <= 0) continue;
                var a = parsed.a;
                color = {
                    r: parsed.r * a + color.r * (1 - a),
                    g: parsed.g * a + color.g * (1 - a),
                    b: parsed.b * a + color.b * (1 - a),
                    a: 1
                };
            }
            function hex(v) { return Math.round(v).toString(16).padStart(2, '0'); }
            return '#' + hex(color.r) + hex(color.g) + hex(color.b);
        }

        function colorAtTop(x, y, statusBar) {
            var stack = [];
            try {
                stack = document.elementsFromPoint ? document.elementsFromPoint(x, y) : [document.elementFromPoint(x, y)];
            } catch (err) {}
            for (var i = 0; i < stack.length; i++) {
                var el = stack[i];
                if (!el || el === statusBar || (statusBar && statusBar.contains(el))) continue;
                if (el === document.documentElement) continue;
                return compositeColor(el);
            }
            return null;
        }

        function update() {
            if (!document.body || document.body.classList.contains('maomao-home')) return;

            var meta = document.querySelector('meta[name="theme-color"]');
            if (!meta) {
                meta = document.createElement('meta');
                meta.name = 'theme-color';
                meta.content = '#FFFFFF';
                document.head.appendChild(meta);
            }

            var statusBar = document.querySelector('.status-bar');
            var rect = statusBar && statusBar.getBoundingClientRect();
            /* 采样状态栏实际覆盖的屏幕最上方，而不是用整页 body 或手机壳颜色代替。 */
            var y = rect
                ? (window.getComputedStyle(statusBar).position === 'absolute' || window.getComputedStyle(statusBar).position === 'fixed'
                    ? rect.top + Math.min(6, Math.max(1, rect.height / 4))
                    : Math.max(1, rect.bottom + 1))
                : 1;
            y = Math.max(1, Math.min(Math.max(1, window.innerHeight - 1), y));
            var w = Math.max(1, window.innerWidth);
            var points = [Math.max(1, Math.round(w * 0.12)), Math.round(w * 0.5), Math.min(w - 1, Math.round(w * 0.88))];
            var samples = [];
            for (var i = 0; i < points.length; i++) {
                var c = colorAtTop(points[i], y, statusBar);
                if (c) samples.push(c);
            }

            var chosen = null;
            var counts = {};
            var best = 0;
            samples.forEach(function (c) {
                counts[c] = (counts[c] || 0) + 1;
                if (counts[c] > best) {
                    chosen = c;
                    best = counts[c];
                }
            });

            /* 屏幕采样被浏览器遮挡时退回到实际应用容器，而非任意写死颜色。 */
            if (!chosen) {
                var shell = (statusBar && statusBar.closest('.phone-screen, .phone-mockup, .app-frame, .phone')) ||
                    document.querySelector('.phone-screen, .phone-mockup, .app-frame, .phone') ||
                    document.body;
                chosen = compositeColor(shell);
            }
            if (meta.getAttribute('content').toLowerCase() !== chosen.toLowerCase()) {
                meta.setAttribute('content', chosen);
            }
        }

        var queued = false;
        function schedule() {
            if (queued) return;
            queued = true;
            window.requestAnimationFrame(function () {
                queued = false;
                update();
            });
        }

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', schedule, { once: true });
        } else {
            schedule();
        }
        window.addEventListener('pageshow', schedule);
        window.addEventListener('load', schedule);
        window.addEventListener('resize', schedule);
        window.addEventListener('orientationchange', schedule);
        window.addEventListener('maomao:themechange', schedule);
        if (window.MutationObserver) {
            var observer = new MutationObserver(schedule);
            observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-wallpaper-tone', 'data-maomao-statusbar-hidden'] });
            /* Most pages load native-feel.js in <head>; the body does not exist yet.
             * Attach the existing observer once it is available so theme/status
             * color sampling can react to later body/layout style changes. */
            function observeBody() {
                if (document.body) {
                    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
                }
            }
            if (document.body) observeBody();
            else document.addEventListener('DOMContentLoaded', observeBody, { once: true });
        }
    })();

})();
