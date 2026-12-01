/* 全局字体加载器：所有页面在 <head> 中最先引入本文件。
 * 1. 字号与颜色沿用全站 CSS 变量。
 * 2. 自定义字体优先走 Service Worker + Cache Storage 的同源字体地址：
 *    导入后只预热一次，应用页面不再逐页从 IndexedDB 取出完整 Blob。
 * 3. 首次迁移/缓存不可用时仍回退到 IndexedDB + Blob URL，不丢失旧字体方案。
 */
(function () {
    'use strict';

    var DEFAULT_COLOR = '#111111';
    var FONT_CACHE_NAME = 'maomao-font-assets-v1';
    var FONT_CACHE_FORMAT_PREFIX = 'maomao_font_cache_format_';
    var loaderScript = document.currentScript;
    var fontAssetBaseUrl = '';
    var maoScope = window.__MAO_ACCOUNT_SCOPE__ || null;
    var fontAssetPath = '../../__maomao_fonts/';
    if (maoScope && maoScope.ready && maoScope.role !== 'super_admin' &&
        /^MAO-[A-Z0-9]{12,24}$/.test(String(maoScope.accountId || ''))) {
        // Ordinary accounts use a permanent-ID qualified font URL so a stale
        // tab cannot read the other account's cached private font assets.
        fontAssetPath += encodeURIComponent(maoScope.accountId) + '/';
    }
    try {
        fontAssetBaseUrl = new URL(fontAssetPath, loaderScript && loaderScript.src ? loaderScript.src : document.baseURI).href;
    } catch (e) {}

    /* 1. 注入根变量默认值与根字号公式：14px 基准时 1rem = 16px */
    var rootStyle = document.createElement('style');
    rootStyle.textContent = ':root { --base-font-size: 14px; --global-font-scale: 1; --global-font-color: ' + DEFAULT_COLOR + '; }'
        + 'html { font-size: calc(var(--base-font-size, 14px) / 14 * 16); }';
    document.head.appendChild(rootStyle);

    /* 2. 字号：读取 + 迁移 + 应用 */
    function clamp(n) { return Math.min(20, Math.max(12, n)); }
    function validColor(c) { return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c); }
    var size = null;
    var color = '';
    try {
        var raw = localStorage.getItem('font_size_global');
        if (raw === null) {
            var old = parseInt(localStorage.getItem('font_size'), 10);
            if (!isNaN(old)) {
                size = clamp(old);
                try { localStorage.setItem('font_size_global', String(size)); } catch (e) {}
            }
        } else {
            var n = parseInt(raw, 10);
            if (!isNaN(n)) size = clamp(n);
        }
        var c = (localStorage.getItem('custom_font_color') || '').trim();
        if (validColor(c)) color = c;
    } catch (e) {}

    var root = document.documentElement;
    if (size !== null) {
        root.style.setProperty('--base-font-size', size + 'px');
        root.style.setProperty('--global-font-scale', String(Math.round(size / 14 * 1000) / 1000));
    }
    if (color) {
        root.style.setProperty('--global-font-color', color);
        var applyBodyColor = function () {
            try {
                if (!root.classList.contains('dark') && document.body) document.body.style.color = color;
            } catch (e) {}
        };
        if (document.body) applyBodyColor();
        else document.addEventListener('DOMContentLoaded', applyBodyColor, { once: true });
    }

    /* 3. 自定义字体运行时 */
    var fontObjectUrl = '';
    var fontPreloadId = 'maomao-global-custom-font-preload';
    var fontStyleId = 'maomao-global-custom-font-style';
    var globalFontStack = '"MAOMAOUserFont", -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "PingFang SC", sans-serif';
    var lastLoadedFontKey = null;
    var fontLoadGeneration = 0;
    var fontLoadScheduled = false;
    var pendingPresetLoads = new Map();
    var fontPageHidden = false;
    var activeFontSource = '';
    var activeFontFormat = '';
    var activeFontBlob = null;
    var activeFontCachePromise = null;
    var fontRenderGeneration = 0;
    function scopeSignature() {
        var scope = window.__MAO_ACCOUNT_SCOPE__;
        return scope ? JSON.stringify([!!scope.ready, scope.role || '', scope.accountId || '']) : '';
    }
    var initialFontScope = scopeSignature();
    function canUseFontScope() {
        return !fontPageHidden && initialFontScope === scopeSignature() &&
            (!maoScope || !!maoScope.ready);
    }
    function invalidateFontLoads() {
        fontLoadGeneration++;
        pendingPresetLoads.clear();
    }

    function getFontStyle() {
        var tag = document.getElementById(fontStyleId);
        if (!tag) {
            tag = document.createElement('style');
            tag.id = fontStyleId;
            document.head.appendChild(tag);
        }
        return tag;
    }

    function safeFontUrl(url) {
        return String(url || '').replace(/["'\\\r\n]/g, '');
    }

    function fontExtension(format) {
        return format === 'woff2' ? 'woff2' : (format === 'woff' ? 'woff' : 'ttf');
    }

    function fontMime(format) {
        return format === 'woff2' ? 'font/woff2' : (format === 'woff' ? 'font/woff' : 'font/ttf');
    }

    function getFontCacheUrl(id, format) {
        if (!fontAssetBaseUrl || !id) return '';
        try {
            return new URL(encodeURIComponent(String(id)) + '.' + fontExtension(format), fontAssetBaseUrl).href;
        } catch (e) {
            return '';
        }
    }

    function getCachedFontFormat(id) {
        try {
            var value = localStorage.getItem(FONT_CACHE_FORMAT_PREFIX + id) || '';
            return value === 'woff' || value === 'woff2' || value === 'truetype' ? value : '';
        } catch (e) {
            return '';
        }
    }

    function cacheFontBlob(id, blob, format) {
        if (!canUseFontScope() || !id || !blob || !window.caches || typeof window.Response !== 'function') return Promise.resolve('');
        var generation = fontLoadGeneration;
        var url = getFontCacheUrl(id, format);
        if (!url) return Promise.resolve('');
        var response;
        try {
            response = new Response(blob, {
                headers: {
                    'Content-Type': fontMime(format),
                    'Cache-Control': 'public, max-age=31536000, immutable'
                }
            });
        } catch (e) {
            return Promise.resolve('');
        }
        return caches.open(FONT_CACHE_NAME).then(function (cache) {
            if (!canUseFontScope() || generation !== fontLoadGeneration) return false;
            return cache.put(url, response).then(function () { return true; });
        }).then(function (stored) {
            if (!stored || !canUseFontScope() || generation !== fontLoadGeneration) return '';
            try { localStorage.setItem(FONT_CACHE_FORMAT_PREFIX + id, format || 'truetype'); } catch (e) {}
            return url;
        }).catch(function () {
            return '';
        });
    }

    function hasFontServiceWorker() {
        return !!(navigator.serviceWorker && navigator.serviceWorker.controller);
    }

    function releaseObjectUrlLater(url) {
        if (!url || !window.URL || !URL.revokeObjectURL) return;
        var released = false;
        function release() {
            if (released) return;
            released = true;
            try { URL.revokeObjectURL(url); } catch (e) {}
        }
        if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
            document.fonts.ready.then(release, release);
            window.setTimeout(release, 12000);
        } else {
            window.setTimeout(release, 1200);
        }
    }

    function preloadFont(url, format) {
        var previous = document.getElementById(fontPreloadId);
        if (previous) previous.remove();
        if (!url) return;
        var link = document.createElement('link');
        link.id = fontPreloadId;
        link.rel = 'preload';
        link.as = 'font';
        link.type = fontMime(format);
        link.crossOrigin = 'anonymous';
        link.href = url;
        document.head.appendChild(link);
    }

    function applyFontSource(url, format, onFailure) {
        if (!canUseFontScope() || !url) return false;
        var safeUrl = safeFontUrl(url);
        var fontFormat = format === 'woff2' || format === 'truetype' ? format : 'woff';
        if (!safeUrl) return false;
        if (activeFontSource === safeUrl && activeFontFormat === fontFormat && document.getElementById(fontStyleId)) return true;
        var tag = getFontStyle();
        activeFontSource = safeUrl;
        activeFontFormat = fontFormat;
        var renderGeneration = ++fontRenderGeneration;
        function failed() {
            if (renderGeneration !== fontRenderGeneration) return;
            clearFontDisplay();
            lastLoadedFontKey = null;
            if (canUseFontScope() && onFailure) onFailure();
        }
        preloadFont(safeUrl, fontFormat);
        tag.textContent = '@font-face{font-family:"MAOMAOUserFont";src:url("' + safeUrl + '") format("' + fontFormat + '");font-style:normal;font-display:swap;}'
            + 'body,body h1,body h2,body h3,body h4,body h5,body h6,body p,body span:not([class*="icon"]):not([class*="Icon"]),body a,body button,body input,body textarea,body select,body label,body small,body strong,body b,body em,body li,body td,body th'
            + '{font-family:' + globalFontStack + ' !important;}';
        /* Start fetching and decoding while the page is still parsing, not after the user taps an app. */
        try {
            if (document.fonts && typeof document.fonts.load === 'function') {
                var warmPromise = document.fonts.load('14px "MAOMAOUserFont"', '小手机 MAOMAO Aa 0123456789');
                if (warmPromise && typeof warmPromise.catch === 'function') warmPromise.catch(failed);
            }
        } catch (e) { failed(); return false; }
        return true;
    }

    function readActiveFontSource() {
        var activeId = '';
        var legacyUrl = '';
        try {
            activeId = localStorage.getItem('active_font_preset_id') || '';
            legacyUrl = localStorage.getItem('custom_font_url') || '';
        } catch (e) {}
        return {
            activeId: activeId,
            legacyUrl: legacyUrl,
            key: activeId ? 'preset:' + activeId : (legacyUrl ? 'url:' + legacyUrl : 'none')
        };
    }

    function replaceObjectUrl(nextUrl) {
        var previous = fontObjectUrl;
        fontObjectUrl = nextUrl || '';
        if (previous && previous !== nextUrl) releaseObjectUrlLater(previous);
    }

    function clearFontDisplay() {
        fontRenderGeneration++;
        activeFontSource = '';
        activeFontFormat = '';
        activeFontBlob = null;
        activeFontCachePromise = null;
        var tag = document.getElementById(fontStyleId);
        if (tag) tag.remove();
        var preload = document.getElementById(fontPreloadId);
        if (preload) preload.remove();
        replaceObjectUrl('');
    }

    function applyUrlForSource(url, format, onFailure) {
        if (!applyFontSource(url, format, onFailure)) return false;
        activeFontBlob = null;
        activeFontCachePromise = null;
        replaceObjectUrl('');
        lastLoadedFontKey = readActiveFontSource().key;
        return true;
    }

    function applyBlobForSource(blob, format) {
        if (!canUseFontScope() || !blob || !window.URL || !URL.createObjectURL) return Promise.resolve(false);
        format = format || 'truetype';
        var source = readActiveFontSource();
        if (activeFontBlob === blob && activeFontFormat === format && lastLoadedFontKey === source.key && document.getElementById(fontStyleId)) return activeFontCachePromise || Promise.resolve(false);
        var objectUrl = '';
        try { objectUrl = URL.createObjectURL(blob); } catch (e) {}
        if (!objectUrl) return Promise.resolve(false);
        if (!applyFontSource(objectUrl, format)) {
            releaseObjectUrlLater(objectUrl);
            return Promise.resolve(false);
        }
        replaceObjectUrl(objectUrl);
        activeFontBlob = blob;
        lastLoadedFontKey = source.key;
        activeFontCachePromise = source.activeId ? cacheFontBlob(source.activeId, blob, format).then(function (url) {
            return !!url;
        }) : Promise.resolve(false);
        return activeFontCachePromise;
    }

    window.MAOMAOFontRuntime = {
        applyUrl: function (url, format) {
            invalidateFontLoads();
            if (!canUseFontScope() || !applyUrlForSource(url, format)) { clearFontDisplay(); lastLoadedFontKey = null; }
        },
        applyBlob: function (blob, format) {
            if (!canUseFontScope()) { invalidateFontLoads(); clearFontDisplay(); return Promise.resolve(false); }
            if (activeFontBlob !== blob || activeFontFormat !== (format || 'truetype') || lastLoadedFontKey !== readActiveFontSource().key) invalidateFontLoads();
            return applyBlobForSource(blob, format);
        },
        removeCached: function (id) {
            var format = getCachedFontFormat(id);
            var url = format ? getFontCacheUrl(id, format) : '';
            if (!canUseFontScope()) return Promise.resolve(false);
            var removeMeta = function () {
                if (!canUseFontScope()) return;
                try { localStorage.removeItem(FONT_CACHE_FORMAT_PREFIX + id); } catch (e) {}
            };
            if (!url || !window.caches) {
                removeMeta();
                return Promise.resolve(false);
            }
            return caches.open(FONT_CACHE_NAME).then(function (cache) {
                if (!canUseFontScope()) return false;
                return cache.delete(url);
            }).then(function (removed) {
                removeMeta();
                return removed;
            }).catch(function () {
                removeMeta();
                return false;
            });
        },
        clear: function () {
            invalidateFontLoads();
            clearFontDisplay();
            lastLoadedFontKey = 'none';
        }
    };

    function loadActiveFontPreset(skipCached) {
        if (!canUseFontScope()) {
            invalidateFontLoads();
            clearFontDisplay();
            lastLoadedFontKey = null;
            return;
        }
        var source = readActiveFontSource();
        var sourceKey = source.key;
        if (sourceKey === lastLoadedFontKey) return;
        var generation = fontLoadGeneration;
        function isStillCurrent() {
            return canUseFontScope() && generation === fontLoadGeneration && readActiveFontSource().key === sourceKey;
        }
        function fallback() {
            if (!isStillCurrent()) return;
            clearFontDisplay();
            lastLoadedFontKey = null;
        }
        if (!source.activeId) {
            if (source.legacyUrl) {
                var match = source.legacyUrl.toLowerCase().match(/\.(ttf|woff2?)(?:[?#]|$)/);
                var format = match && match[1] === 'ttf' ? 'truetype' : (match && match[1] === 'woff2' ? 'woff2' : 'woff');
                if (isStillCurrent()) applyUrlForSource(source.legacyUrl, format);
            } else if (isStillCurrent()) {
                clearFontDisplay();
                lastLoadedFontKey = sourceKey;
            }
            return;
        }

        /* Reuse the same in-flight preset; different presets cannot overwrite its token. */
        if (pendingPresetLoads.has(sourceKey)) return;
        var cachedFormat = !skipCached && getCachedFontFormat(source.activeId);
        if (cachedFormat && hasFontServiceWorker()) {
            var cachedUrl = getFontCacheUrl(source.activeId, cachedFormat);
            if (cachedUrl && isStillCurrent()) {
                if (applyUrlForSource(cachedUrl, cachedFormat, function () {
                    if (isStillCurrent()) loadActiveFontPreset(true);
                })) return;
            }
        }
        if (!window.indexedDB) { fallback(); return; }
        var request;
        try { request = indexedDB.open('maomao-font-presets', 1); }
        catch (e) { fallback(); return; }
        var token = {};
        pendingPresetLoads.set(sourceKey, token);
        function finish() {
            if (pendingPresetLoads.get(sourceKey) === token) pendingPresetLoads.delete(sourceKey);
        }
        request.onsuccess = function () {
            var db = request.result;
            if (!isStillCurrent()) { finish(); try { db.close(); } catch (e) {} return; }
            try {
                var tx = db.transaction('presets', 'readonly');
                var get = tx.objectStore('presets').get(source.activeId);
                get.onsuccess = function () {
                    finish();
                    if (!isStillCurrent()) return;
                    var record = get.result;
                    if (!record) { fallback(); return; }
                    if (record.type === 'file' && record.blob) {
                        applyBlobForSource(record.blob, record.format || 'truetype');
                    } else if (record.type === 'url' && record.url) {
                        applyUrlForSource(record.url, record.format || 'woff');
                    } else {
                        fallback();
                    }
                };
                get.onerror = function () { finish(); fallback(); };
                tx.oncomplete = function () { finish(); db.close(); };
                tx.onerror = tx.onabort = function () { finish(); fallback(); db.close(); };
            } catch (e) {
                finish(); fallback();
                try { db.close(); } catch (err) {}
            }
        };
        request.onerror = function () { finish(); fallback(); };
    }

    function scheduleFontLoad() {
        if (fontLoadScheduled) return;
        fontLoadScheduled = true;
        var run = function () {
            fontLoadScheduled = false;
            loadActiveFontPreset();
        };
        function afterParse() {
            if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(run);
            else window.setTimeout(run, 0);
        }
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', afterParse, { once: true });
        else afterParse();
    }

    scheduleFontLoad();
    window.addEventListener('pagehide', function () {
        fontPageHidden = true;
        invalidateFontLoads();
        clearFontDisplay();
        lastLoadedFontKey = null;
    });
    window.addEventListener('pageshow', function (event) {
        if (event && event.persisted) {
            fontPageHidden = false;
            scheduleFontLoad();
        }
    });
    window.addEventListener('storage', function (event) {
        if (!event.key || event.key === 'active_font_preset_id' || event.key === 'custom_font_url') {
            scheduleFontLoad();
        }
    });
})();
