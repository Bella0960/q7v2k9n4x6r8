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
    var ordinaryAccountStoragePrefix = '';
    if (maoScope && maoScope.ready && maoScope.role !== 'super_admin' &&
        /^MAO-[A-Z0-9]{12,24}$/.test(String(maoScope.accountId || ''))) {
        // Ordinary accounts use a permanent-ID qualified font URL so a stale
        // tab cannot read the other account's cached private font assets.
        fontAssetPath += encodeURIComponent(maoScope.accountId) + '/';
        ordinaryAccountStoragePrefix = '__mao_account_v1__' + encodeURIComponent(maoScope.accountId) + '__';
    }
    try {
        fontAssetBaseUrl = new URL(fontAssetPath, loaderScript && loaderScript.src ? loaderScript.src : document.baseURI).href;
    } catch (e) {}

    /* 1. 注入根变量默认值与根字号公式：14px 基准时 1rem = 16px */
    var rootStyle = document.createElement('style');
    rootStyle.textContent = ':root { --base-font-size: 14px; --global-font-scale: 1; --global-font-color: ' + DEFAULT_COLOR + '; }'
        + 'html { font-size: calc(var(--base-font-size, 14px) / 14 * 16); }';
    var fontOnly = !!(loaderScript && loaderScript.hasAttribute('data-mao-font-only'));
    if (!fontOnly) {
        document.head.appendChild(rootStyle);
    }

    /* 2. 字号：读取 + 迁移 + 应用 */
    function clamp(n) { return Math.min(24, Math.max(12, n)); }
    function validColor(c) { return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c); }
    var size = null;
    var color = '';
    // All app pages consume the same saved size variable. Font-only pages
    // preserve their existing root geometry and custom color behavior.
    function readSize() {
        size = null;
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
            if (!fontOnly) {
                var c = (localStorage.getItem('custom_font_color') || '').trim();
                if (validColor(c)) color = c;
            }
        } catch (e) {}
    }
    var root = document.documentElement;
    // Scope scaling to text, not the phone shell/controls. Keep role-specific
    // bubble CSS (custom important rules) authoritative over this default size.
    var sizeStyle = document.createElement('style');
    sizeStyle.id = 'mao-global-content-size';
    sizeStyle.textContent = 'html[data-mao-font-size] #p-chat .stream .msg-body{font-size:calc(14px * var(--global-font-scale,1));}'
        + 'html[data-mao-font-size][data-inspect-look] .native-surface .nv-note-copy strong,html[data-mao-font-size][data-inspect-look] .native-surface .nv-paper-body{font-size:calc(15px * var(--global-font-scale,1));}'
        + 'html[data-mao-font-size][data-inspect-look] .native-surface .nv-bubble{font-size:calc(13.5px * var(--global-font-scale,1));}'
        + 'html[data-mao-font-size][data-inspect-look] .native-surface .nv-line-copy strong{font-size:calc(14px * var(--global-font-scale,1));}';
    document.head.appendChild(sizeStyle);
    function applySavedSize() {
        readSize();
        if (size !== null) {
            root.style.setProperty('--base-font-size', size + 'px');
            root.style.setProperty('--global-font-scale', String(Math.round(size / 14 * 1000) / 1000));
            root.style.setProperty('--mao-ui-text-scale', String(size / 14));
            if(fontOnly)root.style.setProperty('--mao-rem-text-scale', String(size / 14));
            root.setAttribute('data-mao-font-size', String(size));
        } else {
            root.style.removeProperty('--base-font-size');
            root.style.removeProperty('--global-font-scale');
            root.style.removeProperty('--mao-ui-text-scale');
            root.style.removeProperty('--mao-rem-text-scale');
            root.removeAttribute('data-mao-font-size');
        }
    }
    applySavedSize();
    if (!fontOnly) {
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

    }

    /* 3. 自定义字体运行时 */
    var fontObjectUrl = '';
    var fontPreloadId = 'maomao-global-custom-font-preload';
    var fontStyleId = 'maomao-global-custom-font-style';
    var globalFontStack = '"MAOMAOUserFont", -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "PingFang SC", sans-serif';
    var lastLoadedFontKey = null;
    var fontLoadGeneration = 0;
    var fontLoadScheduled = false;
    var prepaintTimer = null;
    var prepaintSourceKey = null;
    var INITIAL_FONT_DEADLINE = 1500;

    // Only suppress glyph paint while the explicitly selected local font is
    // restored and decoded. Do not hide the body, icons, layout, or interactive
    // controls: text-fill-color leaves currentColor SVG strokes/backgrounds
    // intact and preserves normal pointer/accessibility behavior. The desktop
    // icon's separate non-interactive label can also remain hidden in place.
    function holdInitialFontPaint() {
        var source = readActiveFontSource();
        if (document.readyState !== 'loading' || !source.activeId) return;
        var hold = document.createElement('style');
        hold.id = 'maomao-font-initial-paint';
        hold.textContent = 'html[data-mao-font-pending] body,html[data-mao-font-pending] body *'
            + '{-webkit-text-fill-color:transparent!important;-webkit-text-stroke-color:transparent!important;text-shadow:none!important;}'
            + 'html[data-mao-font-pending] .app-tile .app-name{visibility:hidden!important}';
        document.head.appendChild(hold);
        root.setAttribute('data-mao-font-pending', '');
        prepaintSourceKey = source.key;
        prepaintTimer = window.setTimeout(abandonInitialFontPaint, INITIAL_FONT_DEADLINE);
    }
    function releaseInitialFontPaint() {
        if (prepaintTimer !== null) window.clearTimeout(prepaintTimer);
        prepaintTimer = null;
        prepaintSourceKey = null;
        root.removeAttribute('data-mao-font-pending');
        var hold = document.getElementById('maomao-font-initial-paint');
        if (hold) hold.remove();
    }
    function abandonInitialFontPaint() {
        if (prepaintTimer === null) return;
        var sourceKey = prepaintSourceKey;
        if (readActiveFontSource().key !== sourceKey) {
            releaseInitialFontPaint();
            return;
        }
        // A stalled/corrupt storage/cache/font cannot blank text indefinitely.
        // Freeze only this document's automatic restoration after the finite
        // deadline, so a late IDB/FontFace callback cannot flash default ->
        // custom. The selected ID is unchanged; a new navigation or explicit
        // font application can load it normally.
        ++fontLoadGeneration;
        window.MAOMAOFontRuntime.clear();
        lastLoadedFontKey = sourceKey;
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
        if (!id || !blob || !window.caches || typeof window.Response !== 'function') return Promise.resolve('');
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
            return cache.put(url, response);
        }).then(function () {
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

    function notifyScopedFont(active) {
        if (active) root.setAttribute('data-mao-uploaded-font', '1');
        else root.removeAttribute('data-mao-uploaded-font');
        try { window.dispatchEvent(new Event('mao:uploaded-font')); } catch (e) {}
    }

    function applyFontSource(url, format) {
        if (!url) return;
        var tag = getFontStyle();
        var safeUrl = safeFontUrl(url);
        var fontFormat = format || 'woff';
        preloadFont(safeUrl, fontFormat);
        tag.textContent = '@font-face{font-family:"MAOMAOUserFont";src:url("' + safeUrl + '") format("' + fontFormat + '");font-style:normal;font-display:block;}'
            + 'body,body h1,body h2,body h3,body h4,body h5,body h6,body p,body span:not([class*="icon"]):not([class*="Icon"]),body a,body button,body input,body textarea,body select,body label,body small,body strong,body b,body em,body li,body td,body th'
            + '{font-family:' + globalFontStack + ' !important;}';
        tag.textContent += '#p-chat .stream .msg-body,#p-chat .stream .translated,#p-chat .stream .r13-voice-transcript,#p-chat .stream .quoted-message{font-family:' + globalFontStack + ' !important;}';
        // Inspect-phone surfaces intentionally set their own native font family.
        // On explicit uploaded-font use, inherit the chosen typeface in nested
        // app roots too. Keep icon symbols and original default styling intact.
        tag.textContent += 'html[data-mao-uploaded-font]{--nativefont:' + globalFontStack + ' !important;}'
            + 'html[data-mao-uploaded-font] .app-layer,html[data-mao-uploaded-font] .app-body,html[data-mao-uploaded-font] .native-surface .nv-app,html[data-mao-uploaded-font] .native-surface .nv-app div:not([class*=\"icon\"]):not([class*=\"Icon\"]):not([class*=\"symbol\"])'
            + '{font-family:' + globalFontStack + ' !important;}';
        notifyScopedFont(true);
        /* Start fetching and decoding while the page is still parsing, not after the user taps an app. */
        var generation = fontLoadGeneration, sourceKey = readActiveFontSource().key;
        try {
            if (document.fonts && typeof document.fonts.load === 'function') {
                var warmPromise = document.fonts.load('14px "MAOMAOUserFont"', '小手机 MAOMAO Aa 0123456789');
                if (warmPromise && typeof warmPromise.then === 'function') {
                    warmPromise.then(function (faces) {
                        // The source CSS itself is not proof of decoded glyphs.
                        // Wait for the matching actual loaded face, not a timer.
                        if (generation === fontLoadGeneration && sourceKey === readActiveFontSource().key &&
                            faces && Array.prototype.some.call(faces, function (face) { return face.status === 'loaded'; })) {
                            releaseInitialFontPaint();
                        }
                    }, function () {});
                    return;
                }
            }
        } catch (e) {}
        // Old engines without FontFaceSet.load still use font-display:block;
        // no promise is available to observe the face decoding.
        releaseInitialFontPaint();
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

    // Existing browsers can decode a local Blob yet WebKit may abort an IDB
    // transaction while preparing Blob/File data. New records store owned
    // ArrayBuffer bytes; old Blob-based presets still load without migration.
    var FONT_FILE_LIMIT = 30 * 1024 * 1024;
    var FONT_MIME = {truetype:'font/ttf',opentype:'font/otf',woff:'font/woff',woff2:'font/woff2'};
    function recordBlob(record) {
        if (!record || record.type !== 'file') return null;
        if (record.binaryStorage === 'bytes-v1') {
            var format = record.format;
            if (!Object.prototype.hasOwnProperty.call(FONT_MIME, format) || record.mimeType !== FONT_MIME[format] ||
                !(record.bytes instanceof ArrayBuffer) || record.bytes.byteLength !== record.byteLength ||
                record.byteLength <= 0 || record.byteLength > FONT_FILE_LIMIT) return null;
            try { return new Blob([record.bytes], {type:record.mimeType}); } catch (e) { return null; }
        }
        return record.blob && record.blob instanceof Blob && record.blob.size > 0 && record.blob.size <= FONT_FILE_LIMIT ? record.blob : null;
    }
    function recordBytes(blob, format) {
        if (!blob || !blob.size || blob.size > FONT_FILE_LIMIT || !Object.prototype.hasOwnProperty.call(FONT_MIME, format)) return Promise.reject(new Error('FONT_FILE_INVALID'));
        var read = typeof blob.arrayBuffer === 'function' ? blob.arrayBuffer() : new Promise(function (resolve, reject) {
            var reader = new FileReader();
            reader.onload = function () { resolve(reader.result); };
            reader.onerror = reader.onabort = function () { reject(new Error('FONT_READ_FAILED')); };
            reader.readAsArrayBuffer(blob);
        });
        return read.then(function (buffer) {
            if (!(buffer instanceof ArrayBuffer) || buffer.byteLength !== blob.size) throw new Error('FONT_READ_FAILED');
            return {binaryStorage:'bytes-v1',bytes:buffer,byteLength:buffer.byteLength,mimeType:FONT_MIME[format]};
        });
    }

    // Delete is durable before detaching a selected face. A navigation or
    // account change between those two stores leaves a scoped, short-lived
    // ID only. Reconcile on the next document BEFORE loading a cached face.
    var removalKey='mao_font_remove_pending_v1';
    function completeRemoval(id){
        var s=window.localStorage,keys=[],before=[];
        try{
            if(s.getItem(removalKey)!==id)return true;
            if(s.getItem('active_font_preset_id')===id)keys=['active_font_preset_id','custom_font_url','custom_font_family','custom_font_latin','custom_font_weight'];
            var previous;try{previous=JSON.parse(s.getItem('mao_font_last_selection_v1'));}catch(_){}
            if(Array.isArray(previous)&&previous[0]===id)keys.push('mao_font_last_selection_v1');
            keys.push(removalKey);
            keys.forEach(function(k){
                before.push([k,s.getItem(k)]);s.removeItem(k);if(s.getItem(k)!==null)throw Error('WRITE_FAILED');
            });return true;
        }catch(_){
            before.reverse().forEach(function(pair){try{if(s.getItem(pair[0])===null&&pair[1]!==null)s.setItem(pair[0],pair[1]);}catch(ignore){}});
            return false;
        }
    }
    function recoverRemoval(next){
        var id;try{id=localStorage.getItem(removalKey);}catch(_){}
        if(!id){next();return;}
        var scope=window.__MAO_ACCOUNT_SCOPE__,req;
        try{req=indexedDB.open('maomao-font-presets',1);}catch(_){next();return;}
        req.onupgradeneeded=function(){if(!req.result.objectStoreNames.contains('presets'))req.result.createObjectStore('presets',{keyPath:'id'});};
        req.onerror=next;
        req.onsuccess=function(){
            var db=req.result,tx;
            try{
                tx=db.transaction('presets','readonly');var found=tx.objectStore('presets').getKey(id);
                tx.oncomplete=function(){
                    db.close();
                    if(scope!==window.__MAO_ACCOUNT_SCOPE__||scope?.ready===false)return;
                    try{
                        if(localStorage.getItem(removalKey)===id){
                            if(found.result===id)localStorage.removeItem(removalKey); // deletion aborted
                            else if(completeRemoval(id))window.MAOMAOFontRuntime.removeCached(id);
                        }
                    }catch(_){}
                    next();
                };
                tx.onabort=function(){db.close();next();};tx.onerror=function(){};
            }catch(_){db.close();next();}
        };
    }

    window.MAOMAOFontRuntime = {
        completeRemoval: completeRemoval,
        recordBlob: recordBlob,
        recordBytes: recordBytes,
        refreshSize: applySavedSize,
        refresh: function () { applySavedSize(); loadActiveFontPreset(); },
        applyUrl: function (url, format) {
            applyFontSource(url, format);
            replaceObjectUrl('');
            lastLoadedFontKey = readActiveFontSource().key;
        },
        applyBlob: function (blob, format, skipWarmWrite) {
            if (!blob || !window.URL || !URL.createObjectURL) return Promise.resolve(false);
            var objectUrl = '';
            try { objectUrl = URL.createObjectURL(blob); } catch (e) {}
            if (!objectUrl) return Promise.resolve(false);
            applyFontSource(objectUrl, format || 'truetype');
            replaceObjectUrl(objectUrl);
            var source = readActiveFontSource();
            lastLoadedFontKey = source.key;
            if (!source.activeId || skipWarmWrite) return Promise.resolve(false);
            return cacheFontBlob(source.activeId, blob, format || 'truetype').then(function (url) {
                return !!url;
            });
        },
        removeCached: function (id) {
            var format = getCachedFontFormat(id);
            var url = format ? getFontCacheUrl(id, format) : '';
            var removeMeta = function () {
                try { localStorage.removeItem(FONT_CACHE_FORMAT_PREFIX + id); } catch (e) {}
            };
            if (!url || !window.caches) {
                removeMeta();
                return Promise.resolve(false);
            }
            return caches.open(FONT_CACHE_NAME).then(function (cache) {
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
            var tag = document.getElementById(fontStyleId);
            if (tag) tag.remove();
            var preload = document.getElementById(fontPreloadId);
            if (preload) preload.remove();
            replaceObjectUrl('');
            lastLoadedFontKey = 'none';
            notifyScopedFont(false);
            releaseInitialFontPaint();
        }
    };

    function loadActiveFontPreset() {
        // Cache Storage is only a fast path; local imported files live in IndexedDB.
        var skipCached = arguments[0] === true;
        var source = readActiveFontSource();
        var sourceKey = source.key;
        if (sourceKey === lastLoadedFontKey) return;
        var generation = ++fontLoadGeneration;

        function isStillCurrent() {
            return generation === fontLoadGeneration && readActiveFontSource().key === sourceKey;
        }

        if (!source.activeId) {
            if (source.legacyUrl) {
                var match = source.legacyUrl.toLowerCase().match(/\.(ttf|woff2?)(?:[?#]|$)/);
                var format = match && match[1] === 'ttf' ? 'truetype' : (match && match[1] === 'woff2' ? 'woff2' : 'woff');
                if (!isStillCurrent()) return;
                window.MAOMAOFontRuntime.applyUrl(source.legacyUrl, format);
            } else {
                if (!isStillCurrent()) return;
                window.MAOMAOFontRuntime.clear();
            }
            lastLoadedFontKey = sourceKey;
            return;
        }

        /* 预热过的文件直接通过同源字体地址读取；无需每个页面重新打开 IndexedDB、复制大 Blob。 */
        var cachedFormat = getCachedFontFormat(source.activeId);
        if (skipCached) cachedFormat = '';
        if (cachedFormat && hasFontServiceWorker()) {
            var cachedUrl = getFontCacheUrl(source.activeId, cachedFormat);
            if (cachedUrl && isStillCurrent()) {
                window.MAOMAOFontRuntime.applyUrl(cachedUrl, cachedFormat);
                lastLoadedFontKey = sourceKey;
                var cacheLoadDeadline;
                var loadFromDisk = function () {
                    window.clearTimeout(cacheLoadDeadline);
                    if (!isStillCurrent()) return;
                    lastLoadedFontKey = null;
                    loadActiveFontPreset(true);
                };
                try {
                    if (document.fonts && typeof document.fonts.load === 'function') {
                        cacheLoadDeadline = window.setTimeout(loadFromDisk, prepaintTimer !== null ? 650 : 2200);
                        document.fonts.load('14px "MAOMAOUserFont"', 'A').then(function (faces) {
                            window.clearTimeout(cacheLoadDeadline);
                            if (!faces || !faces.length) loadFromDisk();
                        }, loadFromDisk);
                    }
                } catch (e) { loadFromDisk(); }
                return;
            }
        }

        if (!window.indexedDB) return;
        var request;
        try { request = indexedDB.open('maomao-font-presets', 1); }
        catch (e) { return; }

        request.onupgradeneeded = function () {
            var db = request.result;
            if (!db.objectStoreNames.contains('presets')) db.createObjectStore('presets', { keyPath: 'id' });
        };
        request.onsuccess = function () {
            var db = request.result;
            if (!isStillCurrent()) { try { db.close(); } catch (e) {} return; }
            try {
                var tx = db.transaction('presets', 'readonly');
                var get = tx.objectStore('presets').get(source.activeId);
                get.onsuccess = function () {
                    if (!isStillCurrent()) return;
                    var record = get.result;
                    if (!record) {
                        window.MAOMAOFontRuntime.clear();
                        lastLoadedFontKey = sourceKey;
                        return;
                    }
                    var localBlob = recordBlob(record);
                    if (localBlob) {
                        /* 文件字节仅在恢复活动字体时重建 Blob，兼容已有旧 Blob 预设。 */
                        // Without a controlling SW, an already warmed preset still
                        // needs a local Blob URL. Do not rewrite its large cache entry
                        // on every document; a later SW cache miss will repair it.
                        var skipWarmWrite = !hasFontServiceWorker() &&
                            cachedFormat && cachedFormat === (record.format || 'truetype');
                        window.MAOMAOFontRuntime.applyBlob(localBlob, record.format || 'truetype', skipWarmWrite);
                    } else if (record.type === 'url' && record.url) {
                        window.MAOMAOFontRuntime.applyUrl(record.url, record.format || 'woff');
                    } else {
                        window.MAOMAOFontRuntime.clear();
                    }
                    lastLoadedFontKey = sourceKey;
                };
                tx.oncomplete = function () { db.close(); };
                tx.onerror = function () { db.close(); };
                tx.onabort = function () { db.close(); };
            } catch (e) {
                try { db.close(); } catch (err) {}
            }
        };
        request.onerror = function () {};
    }

    function scheduleFontLoad() {
        if (fontLoadScheduled) return;
        fontLoadScheduled = true;
        var run = function () {
            fontLoadScheduled = false;
            loadActiveFontPreset();
        };
        /* 在 head 阶段尽早启动字体请求，避免固定等到首屏 1.8 秒后才换字体。 */
        if (document.readyState === 'loading') run();
        else if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(run);
        else window.setTimeout(run, 0);
    }

    holdInitialFontPaint();
    recoverRemoval(scheduleFontLoad);
    window.addEventListener('pageshow', function (event) {
        if (event && event.persisted) { applySavedSize(); scheduleFontLoad(); }
    });
    window.addEventListener('storage', function (event) {
        // Account scope guards events but leaves the native key prefixed.
        // Use it only as an invalidation signal, not as a source of font data.
        if (ordinaryAccountStoragePrefix &&
            (event.key === ordinaryAccountStoragePrefix + 'active_font_preset_id' ||
             event.key === ordinaryAccountStoragePrefix + 'custom_font_url')) {
            scheduleFontLoad();
        }
        var logicalKey = ordinaryAccountStoragePrefix && event.key && event.key.indexOf(ordinaryAccountStoragePrefix) === 0 ? event.key.slice(ordinaryAccountStoragePrefix.length) : event.key;
        if (!logicalKey || logicalKey === 'font_size_global' || logicalKey === 'font_size') applySavedSize();
        if (!event.key || event.key === 'active_font_preset_id' || event.key === 'custom_font_url') {
            scheduleFontLoad();
        }
    });
})();
