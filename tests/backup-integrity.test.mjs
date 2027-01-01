/**
 * tests/backup-integrity.test.mjs —— B04-05 / B04-06 备份恢复完整性专项
 *
 * 覆盖：
 *   1. 导出写入完整性清单（localStorage 键、库版本、store 记录数、账号归属）
 *   2. 音频 / 图片 / 字体字节与引用成对导出，round-trip 后字节一致
 *   3. 图片二进制缺失 → 整库排除、complete=false、清单列出原因
 *   4. 导入前校验：损坏 base64、重复主键、缺主键、缺二进制、数量不符、版本过新
 *   5. 账号归属不一致可识别
 *   6. 旧备份无清单时按内容校验并给出警告
 *   7. 严格恢复：坏记录 abort 整个 store，目标库不被清空
 *   8. 部分失败：已恢复的库按恢复点回滚；重复恢复幂等
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { webcrypto, createHash } from 'node:crypto';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const backupSrc = readFileSync(resolve(root, 'settings/js/backup.js'), 'utf8');

/* ── 从源码提取函数/变量 ── */

function extractFunction(src, name) {
    const re = new RegExp('(async\\s+)?function\\s+' + name.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&') + '\\s*\\(');
    const m = re.exec(src);
    if (!m) throw new Error(`未找到函数：${name}`);
    const start = m.index;
    const braceStart = src.indexOf('{', start);
    let depth = 0;
    let inStr = null, escape = false, inLineComment = false, inBlockComment = false;
    for (let i = braceStart; i < src.length; i++) {
        const c = src[i];
        const next = src[i + 1];
        if (inLineComment) { if (c === '\n') inLineComment = false; continue; }
        if (inBlockComment) { if (c === '*' && next === '/') { inBlockComment = false; i++; } continue; }
        if (escape) { escape = false; continue; }
        if (c === '\\') { escape = true; continue; }
        if (inStr) { if (c === inStr) inStr = null; continue; }
        if (c === '/' && next === '/') { inLineComment = true; i++; continue; }
        if (c === '/' && next === '*') { inBlockComment = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
    }
    throw new Error(`函数 ${name} 括号未闭合`);
}

function extractVar(src, name) {
    const start = src.indexOf('var ' + name + ' =');
    assert.notEqual(start, -1, `未找到变量：${name}`);
    let i = start + ('var ' + name + ' =').length;
    while (i < src.length && /\s/.test(src[i])) i++;
    const first = src[i];
    if (first === '[' || first === '{') {
        const open = first, close = first === '[' ? ']' : '}';
        let depth = 0, inStr = null, escape = false;
        for (; i < src.length; i++) {
            const c = src[i];
            if (escape) { escape = false; continue; }
            if (c === '\\') { escape = true; continue; }
            if (inStr) { if (c === inStr) inStr = null; continue; }
            if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
            if (c === open) depth++;
            else if (c === close) { depth--; if (depth === 0) return src.slice(start, i + 1); }
        }
        throw new Error(`变量 ${name} 括号未闭合`);
    }
    const end = src.indexOf(';', i);
    return src.slice(start, end + 1);
}

/* ── Blob / FileReader / atob ── */

function SandboxBlob(parts, opts) {
    if (!(this instanceof SandboxBlob)) return new SandboxBlob(parts, opts);
    if (!Array.isArray(parts)) parts = [parts];
    const bufs = parts.map(p => {
        if (p instanceof Uint8Array || Buffer.isBuffer(p)) return Buffer.from(p);
        return Buffer.from(String(p), 'utf8');
    });
    const data = Buffer.concat(bufs);
    this.type = (opts && opts.type) || '';
    this.size = data.length;
    this._data = data;
}
SandboxBlob.prototype.slice = function () {
    return new SandboxBlob([this._data], { type: this.type });
};
function makeBlob(parts, opts) {
    return new SandboxBlob(parts, opts);
}

function makeFileReader(onTextComplete) {
    return {
        result: null, error: null, onload: null, onerror: null,
        readAsText(file) {
            // The real handler may await WebCrypto. Wait for its returned promise,
            // not an arbitrary wall-clock delay (concurrent gate runs can be slower).
            const done = Promise.resolve().then(() => {
                this.result = String(file && file._text != null ? file._text : '');
                if (this.onload) return this.onload({ target: { result: this.result } });
            });
            if (onTextComplete) onTextComplete(done);
        },
        readAsDataURL(blob) {
            Promise.resolve().then(() => {
                if (!blob || !blob._data) {
                    this.error = new Error('blob read failed');
                    if (this.onerror) this.onerror();
                    return;
                }
                this.result = 'data:' + (blob.type || 'application/octet-stream')
                    + ';base64,' + Buffer.from(blob._data).toString('base64');
                if (this.onload) this.onload();
            });
        }
    };
}

/* ── 事务型 IndexedDB mock：支持 clear/put 暂存、commit、abort ── */

function createIDBEnvironment() {
    const dbs = new Map();
    const failPut = { store: '' };

    function cloneValue(value) {
        if (value instanceof ArrayBuffer) return value.slice(0);
        if (value instanceof SandboxBlob) {
            return new SandboxBlob([value._data], { type: value.type });
        }
        if (Array.isArray(value)) return value.map(cloneValue);
        if (value && typeof value === 'object') {
            const copy = {};
            Object.keys(value).forEach(k => { copy[k] = cloneValue(value[k]); });
            return copy;
        }
        return value;
    }

    function makeDB(name, version) {
        const stores = new Map();
        function ensureStore(storeName, keyPath) {
            if (!stores.has(storeName)) {
                stores.set(storeName, { keyPath: keyPath === undefined ? undefined : keyPath, rows: [] });
            }
            return stores.get(storeName);
        }
        function rowKey(def, value, explicitKey) {
            if (def.keyPath) return value[def.keyPath];
            return explicitKey;
        }
        function transaction(name) {
            const def = ensureStore(name);
            const ops = [];
            let aborted = false;
            let completeCb = null, abortCb = null, errorCb = null;
            const api = {
                clear() { ops.push({ op: 'clear' }); return {}; },
                put(value, key) {
                    if (failPut.store === name) throw new Error('injected write failure');
                    ops.push({ op: 'put', value, key });
                    return {};
                },
                delete(key) { ops.push({ op: 'delete', key }); return {}; },
                get(key) {
                    const found = def.rows.find(r => rowKey(def, r, r.__mockKey) === key);
                    // 真实 IndexedDB 返回结构化克隆；不复制会让导出逻辑原地改写库内数据。
                    const req = { result: found === undefined ? undefined : cloneValue(found), onsuccess: null, onerror: null };
                    Promise.resolve().then(() => { if (req.onsuccess) req.onsuccess(); });
                    return req;
                },
                getAll() {
                    const req = { result: def.rows.map(cloneValue), onsuccess: null };
                    Promise.resolve().then(() => { if (req.onsuccess) req.onsuccess(); });
                    return req;
                },
                getAllKeys() {
                    const req = {
                        result: def.rows.map(r => def.keyPath ? r[def.keyPath] : r.__mockKey),
                        onsuccess: null
                    };
                    Promise.resolve().then(() => { if (req.onsuccess) req.onsuccess(); });
                    return req;
                },
                count() {
                    const req = { result: def.rows.length, onsuccess: null };
                    Promise.resolve().then(() => { if (req.onsuccess) req.onsuccess(); });
                    return req;
                }
            };
            function applyOps() {
                ops.forEach(item => {
                    if (item.op === 'clear') { def.rows = []; return; }
                    if (item.op === 'delete') {
                        def.rows = def.rows.filter(r => rowKey(def, r, r.__mockKey) !== item.key);
                        return;
                    }
                    const stored = cloneValue(item.value);
                    const key = rowKey(def, stored, item.key);
                    if (!def.keyPath) stored.__mockKey = key;
                    const idx = def.rows.findIndex(r => rowKey(def, r, r.__mockKey) === key);
                    if (idx >= 0) def.rows[idx] = stored;
                    else def.rows.push(stored);
                });
            }
            const tx = {
                objectStore() { return api; },
                error: new Error('mock transaction error'),
                abort() {
                    if (aborted) return;
                    aborted = true;
                    Promise.resolve().then(() => { if (abortCb) abortCb(); });
                },
                set oncomplete(fn) {
                    completeCb = fn;
                    Promise.resolve().then(() => {
                        if (aborted) return;
                        applyOps();
                        if (completeCb) completeCb();
                    });
                },
                get oncomplete() { return completeCb; },
                set onerror(fn) { errorCb = fn; },
                get onerror() { return errorCb; },
                set onabort(fn) { abortCb = fn; },
                get onabort() { return abortCb; }
            };
            return tx;
        }
        return {
            _name: name, _version: version, _stores: stores,
            objectStoreNames: { contains: n => stores.has(n) },
            createObjectStore(n, opts) {
                ensureStore(n, opts && opts.keyPath);
                return apiPlaceholder();
            },
            transaction,
            close() {}
        };
        function apiPlaceholder() {
            return { createIndex() {}, index() {}, put() {}, get() {}, getAll() {}, getAllKeys() {}, clear() {}, delete() {} };
        }
    }

    const env = {
        dbs, failPut,
        indexedDB: {
            open(name, version) {
                const req = { result: null, onsuccess: null, onupgradeneeded: null, onerror: null, onblocked: null };
                Promise.resolve().then(() => {
                    let db = dbs.get(name);
                    if (!db) {
                        db = makeDB(name, version);
                        dbs.set(name, db);
                        req.result = db;
                        if (req.onupgradeneeded) req.onupgradeneeded();
                    } else {
                        req.result = db;
                    }
                    if (req.onsuccess) req.onsuccess();
                });
                return req;
            }
        },
        seed(name, version, defs) {
            const db = makeDB(name, version);
            defs.forEach(d => db.createObjectStore(d.store, { keyPath: d.keyPath || undefined }));
            dbs.set(name, db);
            return db;
        },
        async put(db, storeName, value, key) {
            const tx = db.transaction(storeName);
            tx.objectStore().put(value, key);
            await new Promise((res, rej) => {
                tx.oncomplete = res;
                tx.onerror = rej;
                tx.onabort = rej;
            });
        },
        rows(name, storeName) {
            const db = dbs.get(name);
            if (!db || !db._stores.has(storeName)) return [];
            return db._stores.get(storeName).rows;
        }
    };
    return env;
}

/* ── localStorage mock ── */

function createLocalStorage(initial) {
    const store = Object.assign({}, initial || {});
    Object.defineProperty(store, 'getItem', {
        value(k) { return Object.prototype.hasOwnProperty.call(this, k) ? String(this[k]) : null; },
        enumerable: false
    });
    Object.defineProperty(store, 'setItem', {
        value(k, v) { this[k] = String(v); }, enumerable: false
    });
    Object.defineProperty(store, 'removeItem', {
        value(k) { delete this[k]; }, enumerable: false
    });
    Object.defineProperty(store, 'clear', {
        value() { Object.keys(this).forEach(k => delete this[k]); }, enumerable: false
    });
    Object.defineProperty(store, 'length', {
        get() { return Object.keys(this).length; }, enumerable: false
    });
    return store;
}

/* ── 沙箱 ── */

const EXTRACT_VARS = [
    'BACKUP_APP', 'BACKUP_SCHEMA', 'FONT_BLOB_MAX_BYTES', 'FONT_STORE_MAX_BYTES',
    'EXPORT_WARN_CHARS', 'EXCLUDE_KEYS', 'SECRET_KEYS', 'PRESERVE_ON_MISSING_KEYS',
    'CORE_HINTS', 'IDB_TARGETS', 'NOT_BACKED_UP_DBS', 'RP_DB_NAME', 'RP_DB_VERSION', 'RP_STORE_NAME', 'RP_ROLE_PRE'
];

const EXTRACT_FUNCTIONS = [
    '$', 'backupRegistry', 'backupTargets', 'currentAccountId', 'snapshot',
    'neverBackupKey', 'activeBackupMaskId', 'maskControlKey', 'backupMaskMismatch', 'includeSecretsEnabled', 'stringifyIndexedDB',
    'base64PayloadValid', 'base64DecodedLength', 'uniqueStrings',
    'analyzeAssetIntegrity', 'localUrlFontPreset', 'packageFontMime', 'packageFontMetaValid',
        'packageFontRecordKeys', 'packageFontHeaderValid', 'packageFontRefsValid', 'packageFontSha', 'activeFontMime', 'activeByteFontMeta', 'activeByteFontEncoded', 'packageFontReferences', 'analyzePackageFontIntegrity',
        'verifyPackageFontHashes', 'analyzeFontIntegrity', 'liveBackgroundAssetRefs', 'liveBackgroundAssetsComplete', 'liveImageHeaderValid', 'verifyLiveBackgroundContent', 'momentAssetRefs', 'momentAssetsComplete', 'momentImageHeaderValid', 'verifyMomentImages', 'chatLiveVideoHeader', 'verifyChatLivePhotos', 'readingTokenOwner', 'readingBackupKeyOwner', 'readReadingLedger', 'readReadingConsent', 'verifyReaderBackupOwnership', 'mergeReaderRestoreSafety', 'readerBackupExclusive', 'analyzeBackupMedia',
    'validateBackupPayload', 'backupValidationMessage',
    'base64ToBytes', 'base64ToBlob', 'blobToBase64', 'idbOpen',
    'dumpStore', 'dumpDatabase', 'restoreStore', 'restoreDatabase',
    'rpOpen', 'rpWriteSnapshot', 'rpReadSnapshot', 'rpDeleteRole',
    'prepareIndexedDBRestorePoint', 'restoreIndexedDBWithRollback',
    'isRescueOnlyBackup', 'coverageFromScan', 'unknownCoverage', 'finalBackupComplete', 'hasExportableContent',
    'validateBackup', 'toast', 'musicBackupPendingClear','musicBackupBlockedMessage','musicBackupContainsInternal','musicBackupExclusive','doExport','doExportLocked',
    'musicBackupBlobEncoded', 'backupMissingMusicImages', 'backupMissingMusicBytes',
    'canonicalJson', 'sha256Hex', 'manifestChecksumCore', 'checksumSections',
    'buildChecksums', 'checksumsWellFormed', 'verifyBackupChecksums',
    'handleImportFile'
];

function buildSandbox(opts) {
    opts = opts || {};
    const env = createIDBEnvironment();
    const localStorage = createLocalStorage(opts.localStorage);
    const downloads = [];
    const toasts = [];
    const meta = { confirmCalls: 0 };

    const doc = {
        getElementById() { return null; },
        createElement() {
            return { href: '', download: '', click() {}, remove() {}, style: {} };
        },
        body: { appendChild() {} }
    };

    const ctx = {
        Blob: SandboxBlob,
        FileReader: function () { return makeFileReader(done => { meta.importDone = done; }); },
        // Real export schedules object-URL revocation after download. Browser VM needs
        // a timer implementation or doExport catches a false failure after creating it.
        setTimeout(fn, delay, ...args) { const timer = setTimeout(fn, delay, ...args); timer.unref(); return timer; },
        clearTimeout,
        Uint8Array: globalThis.Uint8Array,
        ArrayBuffer: globalThis.ArrayBuffer, crypto: webcrypto, TextEncoder,
        atob: s => Buffer.from(s, 'base64').toString('binary'),
        indexedDB: env.indexedDB,
        localStorage,
        document: doc,
        window: {
            indexedDB: env.indexedDB,
            MAOMAOStorageDiagnostic: { scanCurrentPage: async () => ({
                blindSingle: 0, blindIndexedDB: 0, idbEnumeration: 'scanned', conflicts: []
            }) },
            __MAO_ACCOUNT_SCOPE__: opts.accountId
                ? { accountId: opts.accountId, ready: true }
                : undefined
        },
        URL: {
            createObjectURL(blob) { downloads.push(blob); return 'blob:mock/' + Math.random(); },
            revokeObjectURL() {}
        },
        confirm() { meta.confirmCalls++; return true; },
        alert(msg) { toasts.push(String(msg)); },
        console
    };

    const src = EXTRACT_VARS.map(n => extractVar(backupSrc, n))
        .concat(EXTRACT_FUNCTIONS.map(n => extractFunction(backupSrc, n)))
        .join('\n');
    if (opts.registry) runInNewContext(readFileSync(resolve(root,'settings/js/backup-modules.js'),'utf8'),ctx);
    runInNewContext(src, ctx, { filename: 'backup.js (integrity sandbox)' });

    ctx.__env = env;
    ctx.__downloads = downloads;
    ctx.__toasts = toasts;
    ctx.__meta = meta;
    ctx.toast = msg => { toasts.push(String(msg)); };
    return ctx;
}

/* ── 固定测试数据 ── */

const ACCOUNT_ID = 'MAO-ABCDEFGHIJKL';
const ASSET_ID = 'as_ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PNG_BYTES = Buffer.from('PNG_BYTES_0123456789');
const AUDIO_BYTES = Buffer.from('AUDIO_BYTES_0123456789');
const FONT_BYTES = Buffer.from('FONT_BYTES_0123456789');

function seedValidData(ctx) {
    const env = ctx.__env;
    const mediaDef = ctx.IDB_TARGETS.find(t => t.db === 'maomao-media-store');
    const mediaDb = env.seed('maomao-media-store', mediaDef.version, mediaDef.stores);
    return (async () => {
        await env.put(mediaDb, 'audio', {
            id: 'song1', title: 'Song', blob: makeBlob([AUDIO_BYTES], { type: 'audio/mpeg' })
        });
        await env.put(mediaDb, 'wallpapers', { dataUrl: 'data:image/png;base64,AAAA', updatedAt: 1 }, 'wp1');

        const assetDef = ctx.IDB_TARGETS.find(t => t.db === 'maomao-assets');
        const assetDb = env.seed('maomao-assets', assetDef.version, assetDef.stores);
        await env.put(assetDb, 'assets', {
            assetId: ASSET_ID, type: 'image', mimeType: 'image/png',
            size: PNG_BYTES.length, ownerType: 'chat', ownerId: 'm1',
            createdAt: 1, hash: 'hash1'
        });
        await env.put(assetDb, 'blobs', {
            assetId: ASSET_ID, blob: makeBlob([PNG_BYTES], { type: 'image/png' })
        });
        await env.put(assetDb, 'refs', {
            assetId: ASSET_ID, refs: [{ ownerType: 'chat', ownerId: 'm1' }],
            ownerType: 'chat', ownerId: 'm1'
        });
        await env.put(assetDb, 'image_records', {
            id: 'img1', characterId: 'c1', assetId: ASSET_ID, createdAt: 1, isPrivate: false
        });

        const fontDef = ctx.IDB_TARGETS.find(t => t.db === 'maomao-font-presets');
        const fontDb = env.seed('maomao-font-presets', fontDef.version, fontDef.stores);
        await env.put(fontDb, 'presets', {
            id: 'f1', label: 'Editorial', format: 'truetype',
            blob: makeBlob([FONT_BYTES], { type: 'font/ttf' })
        });
    })();
}

function seedLocalStorage() {
    return {
        ai_custom_characters: JSON.stringify([{ id: 'c1', name: 'Lin' }]),
        music_local_tracks: JSON.stringify([{ id: 'song1', source: 'local', title: 'Song' }]),
        active_font_preset_id: 'f1',
        messages_v1: JSON.stringify([{ id: 'm1', text: 'hi' }])
    };
}

async function exportOnce(ctx, scope) {
    ctx.__downloads.length = 0;
    ctx.__toasts.length = 0;
    await ctx.doExport(scope);
    assert.ok(ctx.__downloads.length >= 1,
        'doExport 应生成下载内容；toasts=' + ctx.__toasts.join(' | '));
    assert.match(ctx.__toasts.join(' | '), /已导出(?:完整|部分)备份/,
        '下载已生成但正式导出流程也必须完成');
    assert.doesNotMatch(ctx.__toasts.join(' | '), /导出失败/);
    const body = ctx.__downloads[ctx.__downloads.length - 1]._data.toString('utf8');
    return JSON.parse(body);
}

function deepClone(value) {
    return JSON.parse(JSON.stringify(value));
}

/* ═══════════════════════════════════════════════
   1. 导出完整性清单 + 媒体字节成对
   ═══════════════════════════════════════════════ */
test('01 导出写入完整清单，音频/图片/字体字节与引用成对', async () => {
    const ctx = buildSandbox({ localStorage: seedLocalStorage(), accountId: ACCOUNT_ID });
    await seedValidData(ctx);
    const backup = await exportOnce(ctx);

    assert.equal(backup.__backup.complete, true);
    assert.ok(backup.__backup.manifest, '必须写 manifest');
    assert.equal(backup.__backup.manifest.account.id, ACCOUNT_ID);
    assert.equal(backup.__backup.manifest.complete, true);
    assert.deepEqual(
        backup.__backup.manifest.localStorage.keys.slice().sort(),
        Object.keys(backup.data).sort()
    );
    assert.equal(backup.__backup.manifest.localStorage.count, Object.keys(backup.data).length);

    const mediaManifest = backup.__backup.manifest.databases['maomao-media-store'];
    assert.equal(mediaManifest.included, true);
    assert.equal(mediaManifest.version, 2);
    assert.equal(mediaManifest.stores.audio, 1);
    assert.equal(mediaManifest.stores.wallpapers, 1);

    const assetManifest = backup.__backup.manifest.databases['maomao-assets'];
    assert.equal(assetManifest.included, true);
    assert.equal(assetManifest.stores.assets, 1);
    assert.equal(assetManifest.stores.blobs, 1);
    assert.equal(assetManifest.stores.refs, 1);
    assert.equal(assetManifest.stores.image_records, 1);

    const audio = backup.indexedDB['maomao-media-store'].audio[0];
    assert.equal(Buffer.from(audio.blob, 'base64').toString(), AUDIO_BYTES.toString());
    assert.equal(audio.__blobMime_blob, 'audio/mpeg');
    const assetBlob = backup.indexedDB['maomao-assets'].blobs[0];
    assert.equal(Buffer.from(assetBlob.blob, 'base64').toString(), PNG_BYTES.toString());
    assert.equal(assetBlob.__blobMime_blob, 'image/png');
    const fontBlob = backup.indexedDB['maomao-font-presets'].presets[0];
    assert.equal(Buffer.from(fontBlob.blob, 'base64').toString(), FONT_BYTES.toString());
    assert.equal(fontBlob.__blobMime_blob, 'font/ttf');

    assert.deepEqual(backup.__backup.manifest.media.errors, []);
    assert.deepEqual(backup.__backup.manifest.media.missingAudio, []);
    assert.deepEqual(backup.__backup.manifest.media.missingImages, []);
    assert.deepEqual(backup.__backup.manifest.media.missingFonts, []);

    // 真实导出的文件必须能通过导入前校验
    const report = ctx.validateBackupPayload(backup, '');
    assert.equal(report.ok, true, report.errors.join('；'));
    assert.equal(report.account.mismatch, false);
    assert.ok(report.stats.blobs >= 3);
});

/* ═══════════════════════════════════════════════
   2. 图片二进制缺失 → 整库排除 + complete=false
   ═══════════════════════════════════════════════ */
test('02 图片二进制缺失时整库排除并标记不完整', async () => {
    const ctx = buildSandbox({ localStorage: seedLocalStorage(), accountId: ACCOUNT_ID });
    const env = ctx.__env;
    const assetDef = ctx.IDB_TARGETS.find(t => t.db === 'maomao-assets');
    const assetDb = env.seed('maomao-assets', assetDef.version, assetDef.stores);
    await env.put(assetDb, 'assets', {
        assetId: ASSET_ID, mimeType: 'image/png', size: PNG_BYTES.length, hash: 'h1'
    });
    await env.put(assetDb, 'refs', {
        assetId: ASSET_ID, refs: [{ ownerType: 'chat', ownerId: 'm1' }]
    });
    // 故意不写 blobs

    const backup = await exportOnce(ctx);
    assert.equal(backup.__backup.complete, false);
    assert.ok(!backup.indexedDB['maomao-assets'], '不完整的图片库不应写进备份');
    const manifest = backup.__backup.manifest.databases['maomao-assets'];
    assert.equal(manifest.included, false);
    assert.equal(manifest.reason, 'media-incomplete');
    assert.ok(backup.__backup.manifest.media.errors.some(msg => /缺少二进制/.test(msg)),
        '清单必须明确列出缺少二进制');
});

/* ═══════════════════════════════════════════════
   3. 导入前校验：损坏 base64 / 重复主键 / 缺主键 / 数量不符
   ═══════════════════════════════════════════════ */
test('03 导入校验拒绝损坏 base64、重复主键与清单数量不符', async () => {
    const ctx = buildSandbox({ localStorage: seedLocalStorage(), accountId: ACCOUNT_ID });
    await seedValidData(ctx);
    const valid = await exportOnce(ctx);
    assert.equal(ctx.validateBackupPayload(valid, '').ok, true);

    const badBase64 = deepClone(valid);
    badBase64.indexedDB['maomao-media-store'].audio[0].blob = '!!!INVALID!!!';
    let report = ctx.validateBackupPayload(badBase64, '');
    assert.equal(report.ok, false);
    assert.ok(report.errors.some(msg => /base64/.test(msg)), report.errors.join('；'));

    const duplicate = deepClone(valid);
    duplicate.indexedDB['maomao-media-store'].audio.push(deepClone(duplicate.indexedDB['maomao-media-store'].audio[0]));
    report = ctx.validateBackupPayload(duplicate, '');
    assert.equal(report.ok, false);
    assert.ok(report.errors.some(msg => /主键重复/.test(msg)), report.errors.join('；'));
    assert.ok(report.errors.some(msg => /记录数不一致/.test(msg)), report.errors.join('；'));

    const missingKey = deepClone(valid);
    delete missingKey.indexedDB['maomao-font-presets'].presets[0].id;
    report = ctx.validateBackupPayload(missingKey, '');
    assert.equal(report.ok, false);
    assert.ok(report.errors.some(msg => /主键/.test(msg)), report.errors.join('；'));

    const missingBlobField = deepClone(valid);
    delete missingBlobField.indexedDB['maomao-font-presets'].presets[0].blob;
    report = ctx.validateBackupPayload(missingBlobField, '');
    assert.equal(report.ok, false);
    assert.ok(report.errors.some(msg => /缺少二进制字段/.test(msg)), report.errors.join('；'));

    const countMismatch = deepClone(valid);
    countMismatch.__backup.count += 1;
    report = ctx.validateBackupPayload(countMismatch, '');
    assert.equal(report.ok, false);
    assert.ok(report.errors.some(msg => /count=/.test(msg)), report.errors.join('；'));

    const keyMismatch = deepClone(valid);
    keyMismatch.data.extra_key = 'x';
    report = ctx.validateBackupPayload(keyMismatch, '');
    assert.equal(report.ok, false);
    assert.ok(report.errors.some(msg => /localStorage 不一致/.test(msg)), report.errors.join('；'));

    const nonString = deepClone(valid);
    nonString.data.messages_v1 = { nested: true };
    report = ctx.validateBackupPayload(nonString, '');
    assert.equal(report.ok, false);
    assert.ok(report.errors.some(msg => /不是字符串/.test(msg)), report.errors.join('；'));

    const newerVersion = deepClone(valid);
    newerVersion.__backup.manifest.databases['maomao-assets'].version = 99;
    report = ctx.validateBackupPayload(newerVersion, '');
    assert.equal(report.ok, false);
    assert.ok(report.errors.some(msg => /比当前应用/.test(msg)), report.errors.join('；'));

    // 校验必须是只读的
    assert.equal(ctx.validateBackupPayload(valid, '').ok, true);
});

/* ═══════════════════════════════════════════════
   4. 图片引用断裂与跨库媒体缺失
   ═══════════════════════════════════════════════ */
test('04 引用断裂、音频目录缺字节、字体缺字节都被列出', async () => {
    const ctx = buildSandbox({ localStorage: seedLocalStorage(), accountId: ACCOUNT_ID });
    await seedValidData(ctx);
    const valid = await exportOnce(ctx);

    const brokenRef = deepClone(valid);
    brokenRef.indexedDB['maomao-assets'].refs.push({
        assetId: 'as_ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ',
        refs: [{ ownerType: 'chat', ownerId: 'm9' }]
    });
    // 同步更新清单，确保只触发引用检查而不是数量检查
    brokenRef.__backup.manifest.databases['maomao-assets'].stores.refs += 1;
    let report = ctx.validateBackupPayload(brokenRef, '');
    assert.equal(report.ok, false);
    assert.ok(report.errors.some(msg => /图片引用指向缺失资源/.test(msg)), report.errors.join('；'));

    const missingAudio = deepClone(valid);
    missingAudio.data.music_local_tracks = JSON.stringify([
        { id: 'song1', source: 'local' },
        { id: 'song2', source: 'local' }
    ]);
    missingAudio.__backup.manifest.localStorage.keys = Object.keys(missingAudio.data).sort();
    report = ctx.validateBackupPayload(missingAudio, '');
    assert.equal(report.ok, false);
    assert.ok(report.errors.some(msg => /本地音频缺少/.test(msg)), report.errors.join('；'));
    assert.ok(report.errors.some(msg => /song2/.test(msg)), report.errors.join('；'));

    const missingFontBlob = deepClone(valid);
    missingFontBlob.indexedDB['maomao-font-presets'].presets[0].blob = 'AAAA';
    // AAAA 本身是合法 base64，但字节数与原始字体不同；这里直接删除字段更明确
    delete missingFontBlob.indexedDB['maomao-font-presets'].presets[0].blob;
    report = ctx.validateBackupPayload(missingFontBlob, '');
    assert.equal(report.ok, false);
    assert.ok(report.errors.some(msg => /字体/.test(msg)), report.errors.join('；'));

    const danglingFont = deepClone(valid);
    danglingFont.data.active_font_preset_id = 'f_not_in_backup';
    danglingFont.__backup.manifest.localStorage.keys = Object.keys(danglingFont.data).sort();
    report = ctx.validateBackupPayload(danglingFont, '');
    assert.equal(report.ok, true, report.errors.join('；'));
    assert.ok(report.warnings.some(msg => /active_font_preset_id/.test(msg)), report.warnings.join('；'));
});

/* ═══════════════════════════════════════════════
   5. 账号归属
   ═══════════════════════════════════════════════ */
test('05 账号归属不一致会被识别，一致时通过', async () => {
    const ctx = buildSandbox({ localStorage: seedLocalStorage(), accountId: ACCOUNT_ID });
    await seedValidData(ctx);
    const backup = await exportOnce(ctx);
    assert.equal(ctx.validateBackupPayload(backup, '').account.mismatch, false);

    ctx.window.__MAO_ACCOUNT_SCOPE__ = { accountId: 'MAO-ZZZZZZZZZZZZ', ready: true };
    const report = ctx.validateBackupPayload(backup, '');
    assert.equal(report.ok, true);
    assert.equal(report.account.mismatch, true);
    assert.equal(report.account.backupId, ACCOUNT_ID);
    assert.equal(report.account.currentId, 'MAO-ZZZZZZZZZZZZ');
});

/* ═══════════════════════════════════════════════
   6. 旧备份无清单
   ═══════════════════════════════════════════════ */
test('06 旧备份没有清单时按内容校验并给出警告', async () => {
    const ctx = buildSandbox({ localStorage: seedLocalStorage(), accountId: ACCOUNT_ID });
    await seedValidData(ctx);
    const backup = await exportOnce(ctx);
    delete backup.__backup.manifest;

    const report = ctx.validateBackupPayload(backup, '');
    assert.equal(report.ok, true, report.errors.join('；'));
    assert.ok(report.warnings.some(msg => /缺少完整性清单/.test(msg)));

    backup.__backup.indexedDB['maomao-media-store'] = 99;
    const bad = ctx.validateBackupPayload(backup, '');
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.some(msg => /记录数/.test(msg)), bad.errors.join('；'));
});

/* ═══════════════════════════════════════════════
   7. 严格恢复：坏记录 abort，目标库不被清空
   ═══════════════════════════════════════════════ */
test('07 严格恢复遇到坏记录会整体回滚该 store', async () => {
    const ctx = buildSandbox({});
    const env = ctx.__env;
    const def = ctx.IDB_TARGETS.find(t => t.db === 'maomao-font-presets');
    const db = env.seed('maomao-font-presets', def.version, def.stores);
    await env.put(db, 'presets', { id: 'old', label: 'Old', blob: makeBlob([Buffer.from('OLD')], { type: 'font/ttf' }) });

    const storeDef = def.stores[0];
    const incoming = [
        { id: 'new1', blob: Buffer.from('NEW1').toString('base64'), __blobMime_blob: 'font/ttf' },
        { id: 'bad', blob: '!!!', __blobMime_blob: 'font/ttf' }
    ];

    await assert.rejects(
        () => ctx.restoreStore(db, storeDef, incoming, true, false, true),
        /回滚整个 store/
    );
    const rows = env.rows('maomao-font-presets', 'presets');
    assert.equal(rows.length, 1, '旧记录必须保留');
    assert.equal(rows[0].id, 'old');
});

/* ═══════════════════════════════════════════════
   8. 部分失败回滚 + 重复恢复幂等
   ═══════════════════════════════════════════════ */
test('08 部分失败时已恢复的库按恢复点回滚，重复恢复幂等', async () => {
    const ctx = buildSandbox({ localStorage: seedLocalStorage(), accountId: ACCOUNT_ID });
    const env = ctx.__env;
    await seedValidData(ctx);
    // 先导出有效备份（song1 / f1 / 图片），再把目标库替换成"旧"数据
    const backup = await exportOnce(ctx);

    const mediaDef = ctx.IDB_TARGETS.find(t => t.db === 'maomao-media-store');
    const fontDef = ctx.IDB_TARGETS.find(t => t.db === 'maomao-font-presets');
    env.seed('maomao-media-store', mediaDef.version, mediaDef.stores);
    env.seed('maomao-font-presets', fontDef.version, fontDef.stores);
    const mediaDb = env.dbs.get('maomao-media-store');
    const fontDb = env.dbs.get('maomao-font-presets');
    await env.put(mediaDb, 'audio', { id: 'old_song', title: 'Old', blob: makeBlob([Buffer.from('OLD_AUDIO')], { type: 'audio/mpeg' }) });
    await env.put(mediaDb, 'wallpapers', { dataUrl: 'data:image/png;base64,OLD' }, 'old_wp');
    await env.put(fontDb, 'presets', { id: 'old_font', blob: makeBlob([Buffer.from('OLD_FONT')], { type: 'font/ttf' }) });
    const targets = [mediaDef, fontDef];
    const incoming = {
        'maomao-media-store': backup.indexedDB['maomao-media-store'],
        'maomao-font-presets': backup.indexedDB['maomao-font-presets']
    };

    // 注入字体库写入失败 → 媒体库已恢复后应被回滚
    env.failPut.store = 'presets';
    let result = await ctx.restoreIndexedDBWithRollback(targets, incoming, false);
    assert.equal(result.ok, false);
    assert.ok(result.failed.some(msg => /maomao-font-presets/.test(msg)), result.failed.join('；'));
    assert.equal(result.rollbackErrors.length, 0);

    let mediaRows = env.rows('maomao-media-store', 'audio');
    assert.equal(mediaRows.length, 1);
    assert.equal(mediaRows[0].id, 'old_song', '媒体库必须回滚到导入前');
    assert.deepEqual(env.rows('maomao-media-store', 'wallpapers').map(r => r.__mockKey), ['old_wp']);
    assert.equal(env.rows('maomao-font-presets', 'presets')[0].id, 'old_font');

    // 解除故障后重新恢复 → 成功
    env.failPut.store = '';
    result = await ctx.restoreIndexedDBWithRollback(targets, incoming, false);
    assert.equal(result.ok, true, result.failed.concat(result.rollbackErrors).join('；'));
    mediaRows = env.rows('maomao-media-store', 'audio');
    assert.equal(mediaRows.length, 1);
    assert.equal(mediaRows[0].id, 'song1');
    assert.equal(mediaRows[0].blob._data.toString(), AUDIO_BYTES.toString());
    assert.equal(env.rows('maomao-font-presets', 'presets')[0].id, 'f1');

    // 再恢复一次：不应出现重复记录，内容保持一致
    result = await ctx.restoreIndexedDBWithRollback(targets, incoming, false);
    assert.equal(result.ok, true);
    assert.equal(env.rows('maomao-media-store', 'audio').length, 1);
    assert.equal(env.rows('maomao-font-presets', 'presets').length, 1);
    assert.equal(env.rows('maomao-media-store', 'audio')[0].id, 'song1');
    assert.equal(env.rows('maomao-font-presets', 'presets')[0].id, 'f1');
});

/* ═══════════════════════════════════════════════
   9. 音频元数据缺失 → atomicExport 排除并列出
   ═══════════════════════════════════════════════ */
test('09 音频缺少原始字节时整库排除并在清单中列出', async () => {
    const ctx = buildSandbox({ localStorage: seedLocalStorage(), accountId: ACCOUNT_ID });
    const env = ctx.__env;
    const mediaDef = ctx.IDB_TARGETS.find(t => t.db === 'maomao-media-store');
    const mediaDb = env.seed('maomao-media-store', mediaDef.version, mediaDef.stores);
    // 只有元数据、没有 Blob
    await env.put(mediaDb, 'audio', { id: 'song1', title: 'Song' });

    const backup = await exportOnce(ctx);
    assert.equal(backup.__backup.complete, false);
    assert.ok(!backup.indexedDB['maomao-media-store'], '不完整音频库不应写进备份');
    assert.equal(backup.__backup.manifest.databases['maomao-media-store'].included, false);
    assert.ok(backup.__backup.manifest.media.missingAudio.includes('song1'),
        '清单必须列出缺少字节的歌曲 ID');
    assert.ok(backup.__backup.manifest.media.errors.some(msg => /本地音频缺少/.test(msg)));
});

/* ═══════════════════════════════════════════════
   10. 完整备份 round-trip：字节一致
   ═══════════════════════════════════════════════ */
test('10 导出→恢复→再导出，音频/图片/字体字节保持一致', async () => {
    const ctx = buildSandbox({ localStorage: seedLocalStorage(), accountId: ACCOUNT_ID });
    const env = ctx.__env;
    await seedValidData(ctx);
    const first = await exportOnce(ctx);

    const targets = [
        ctx.IDB_TARGETS.find(t => t.db === 'maomao-media-store'),
        ctx.IDB_TARGETS.find(t => t.db === 'maomao-assets'),
        ctx.IDB_TARGETS.find(t => t.db === 'maomao-font-presets')
    ].filter(Boolean);
    const result = await ctx.restoreIndexedDBWithRollback(targets, first.indexedDB, false);
    assert.equal(result.ok, true, result.failed.join('；'));

    const second = await exportOnce(ctx);
    assert.equal(second.__backup.complete, true);
    assert.equal(second.indexedDB['maomao-media-store'].audio[0].blob,
        first.indexedDB['maomao-media-store'].audio[0].blob);
    assert.equal(second.indexedDB['maomao-assets'].blobs[0].blob,
        first.indexedDB['maomao-assets'].blobs[0].blob);
    assert.equal(second.indexedDB['maomao-assets'].blobs[0].assetId, ASSET_ID);
    assert.equal(second.indexedDB['maomao-font-presets'].presets[0].blob,
        first.indexedDB['maomao-font-presets'].presets[0].blob);
    assert.equal(second.indexedDB['maomao-assets'].refs[0].refs[0].ownerId, 'm1');
});

/* ═══════════════════════════════════════════════
   11. 导入入口：校验失败时 confirm 都不弹，数据零改动
   ═══════════════════════════════════════════════ */
test('11 导入校验失败不会触碰 localStorage、IndexedDB 或恢复点', async () => {
    const ctx = buildSandbox({ localStorage: seedLocalStorage(), accountId: ACCOUNT_ID });
    const env = ctx.__env;
    await seedValidData(ctx);
    const backup = await exportOnce(ctx);

    const tampered = deepClone(backup);
    tampered.indexedDB['maomao-assets'].blobs[0].blob = '!!!BROKEN!!!';

    const beforeLocal = JSON.stringify(ctx.localStorage);
    const beforeAudio = JSON.stringify(env.rows('maomao-media-store', 'audio').map(r => r.id));
    const beforeAssets = JSON.stringify(env.rows('maomao-assets', 'assets').map(r => r.assetId));

    ctx.__toasts.length = 0;
    ctx.__meta.confirmCalls = 0;
    ctx.handleImportFile({ _text: JSON.stringify(tampered) });
    assert.ok(ctx.__meta.importDone);
    await ctx.__meta.importDone;

    assert.equal(ctx.__meta.confirmCalls, 0, '校验失败时不应弹出覆盖确认');
    assert.ok(/备份校验失败/.test(ctx.__toasts.join('|')), ctx.__toasts.join('|'));
    assert.equal(JSON.stringify(ctx.localStorage), beforeLocal, 'localStorage 必须保持原样');
    assert.equal(JSON.stringify(env.rows('maomao-media-store', 'audio').map(r => r.id)),
        beforeAudio, 'IndexedDB 音频记录必须保持原样');
    assert.equal(JSON.stringify(env.rows('maomao-assets', 'assets').map(r => r.assetId)),
        beforeAssets, 'IndexedDB 图片记录必须保持原样');
    assert.equal(env.dbs.has('maomao-restore-point'), false, '校验失败时不应建立恢复点');
});

const PACKAGE_FONT_DB = 'maomao-theme-package-fonts';
const PACKAGE_DIR = 'maomao_theme_packages_v2';
const pId = 'tp_' + 'a'.repeat(32);
const pId2 = 'tp_' + 'b'.repeat(32);
function packageFixture() {
    // Structurally-valid small synthetic sfnt, no real fonts/private content needed.
    const b = Buffer.alloc(32);
    b.writeUInt32BE(0x00010000, 0);
    b.writeUInt16BE(1, 4);
    b.write('test', 12);
    b.writeUInt32BE(28, 20);
    b.writeUInt32BE(4, 24);
    b.writeUInt32BE(0x12345678, 28);
    const meta = {format:'truetype', sha256:createHash('sha256').update(b).digest('hex'), byteLength:b.length};
    const packages = [pId, pId2].map(id => ({id,name:'Test',createdAt:1,parts:{font:{v:1,file:meta}},assetIds:[]}));
    return {b,meta,catalog:JSON.stringify({v:2,packages}),
        row:{...meta,binaryStorage:'bytes-v1',bytes:new Uint8Array(b).buffer,refs:[pId,pId2]}};
}
async function seedPackage(ctx, row) {
    const def = ctx.IDB_TARGETS.find(t => t.db === PACKAGE_FONT_DB);
    const db = ctx.__env.dbs.get(PACKAGE_FONT_DB) || ctx.__env.seed(PACKAGE_FONT_DB, def.version, def.stores);
    await ctx.__env.put(db, 'fonts', row);
    return def;
}
test('12 作品字体独立附件按真实目录导出；base64 恢复为 ArrayBuffer 并保留共享引用', async () => {
    const f = packageFixture();
    const ctx = buildSandbox({localStorage:{...seedLocalStorage(),[PACKAGE_DIR]:f.catalog},accountId:ACCOUNT_ID});
    await seedValidData(ctx);
    const def = await seedPackage(ctx, f.row);
    // URL-only legacy entry must not imply a missing file.
    const font = ctx.IDB_TARGETS.find(t=>t.db==='maomao-font-presets');
    const db = ctx.__env.dbs.get(font.db);
    await ctx.__env.put(db,'presets',{id:'url1',type:'url',url:'https://example.invalid/font.woff2'});
    const backup = await exportOnce(ctx);
    assert.equal(backup.__backup.complete,true,ctx.__toasts.join('|'));
    const row = backup.indexedDB[PACKAGE_FONT_DB].fonts[0];
    assert.equal(row.bytes,f.b.toString('base64'));
    assert.equal(row.__blobMime_bytes,'font/ttf');
    assert.deepEqual(row.refs,[pId,pId2]);
    assert.equal(ctx.validateBackupPayload(backup,'').ok,true);
    assert.deepEqual(Array.from(await ctx.verifyPackageFontHashes(backup.indexedDB)),[]);
    assert.equal(backup.indexedDB['maomao-font-presets'].presets.find(r=>r.id==='url1').blob,undefined);
    // Scoped directory restore replaces this dedicated attachment store (other DBs unchanged).
    const target = buildSandbox({});
    await seedPackage(target,{...f.row,sha256:'1'.repeat(64)});
    await target.restoreDatabase(def.db,def.version,def.stores,backup.indexedDB[PACKAGE_FONT_DB],true,true);
    const rows = target.__env.rows(PACKAGE_FONT_DB,'fonts');
    assert.equal(rows.length,1);
    assert.ok(rows[0].bytes instanceof ArrayBuffer);
    assert.deepEqual(Buffer.from(rows[0].bytes),f.b);
    assert.deepEqual(Array.from(rows[0].refs),[pId,pId2]);
    assert.equal(rows[0].__blobMime_bytes,undefined);
});
test('13 作品字体 SHA、长度、引用、缺记录均须 fail closed；旧包无附件兼容', async () => {
    const f=packageFixture();
    const ctx=buildSandbox({localStorage:{...seedLocalStorage(),[PACKAGE_DIR]:f.catalog},accountId:ACCOUNT_ID});
    await seedValidData(ctx);await seedPackage(ctx,f.row);
    const backup=await exportOnce(ctx);
    for(const mutate of [
        row=>{row.byteLength++;}, row=>{row.refs=[pId];},
        row=>{row.refs.push(pId);}, row=>{row.binaryStorage='blob';},
        row=>{row.extra='bad';}, row=>{row.bytes={};}
    ]){
        const bad=deepClone(backup); mutate(bad.indexedDB[PACKAGE_FONT_DB].fonts[0]);
        assert.equal(ctx.validateBackupPayload(bad,'').ok,false);
    }
    const missing=deepClone(backup); missing.indexedDB[PACKAGE_FONT_DB].fonts=[];
    assert.equal(ctx.validateBackupPayload(missing,'').ok,false);
    const wrong=deepClone(backup), changed=Buffer.from(f.b);changed[31]^=1;
    wrong.indexedDB[PACKAGE_FONT_DB].fonts[0].bytes=changed.toString('base64');
    assert.equal(ctx.validateBackupPayload(wrong,'').ok,true,'same-length tamper passes only structural phase');
    assert.equal((await ctx.verifyPackageFontHashes(wrong.indexedDB)).length,1);
    const before=JSON.stringify(ctx.localStorage);
    ctx.__toasts.length=0;
    ctx.handleImportFile({_text:JSON.stringify(wrong)});
    assert.ok(ctx.__meta.importDone);
    await ctx.__meta.importDone;
    assert.equal(ctx.__meta.confirmCalls,0);
    assert.match(ctx.__toasts.join('|'),/SHA-256/);
    assert.equal(JSON.stringify(ctx.localStorage),before);
    assert.equal(ctx.__env.dbs.has('maomao-restore-point'),false);
    const legacy=buildSandbox({localStorage:seedLocalStorage(),accountId:ACCOUNT_ID});
    await seedValidData(legacy);
    const old=await exportOnce(legacy);
    assert.equal(old.indexedDB[PACKAGE_FONT_DB],undefined);
    assert.equal(legacy.validateBackupPayload(old,'').ok,true);
});
test('14 缺少或损坏的作品附件不能导出为完整备份；未选附件不会被读取', async ()=>{
    const f=packageFixture();
    for (const row of [null,{...f.row,bytes:new Uint8Array(32).buffer},{...f.row,refs:[pId]}]){
        const ctx=buildSandbox({localStorage:{...seedLocalStorage(),[PACKAGE_DIR]:f.catalog},accountId:ACCOUNT_ID});
        await seedValidData(ctx);
        if(row) await seedPackage(ctx,row);
        const backup=await exportOnce(ctx);
        assert.equal(backup.__backup.complete,false);
    }
    const ctx=buildSandbox({localStorage:{...seedLocalStorage(),[PACKAGE_DIR]:f.catalog},accountId:ACCOUNT_ID});
    await seedValidData(ctx);await seedPackage(ctx,f.row);
    await seedPackage(ctx,{...f.row,sha256:'1'.repeat(64),bytes:{}});
    const backup=await exportOnce(ctx);
    assert.equal(backup.__backup.complete,true);
    assert.equal(backup.indexedDB[PACKAGE_FONT_DB].fonts.length,1);
});

test('15 themes 真实分类不读或恢复音频；旧空音频占位可恢复；本机同长度受损字体可修复',async()=>{
    const f=packageFixture(),opts={registry:true,localStorage:{...seedLocalStorage(),[PACKAGE_DIR]:f.catalog},accountId:ACCOUNT_ID};
    const ctx=buildSandbox(opts);
    await seedValidData(ctx);await seedPackage(ctx,f.row);
    const backup=await exportOnce(ctx,'themes');
    assert.equal(backup.__backup.complete,true,ctx.__toasts.join('|'));
    assert.equal(backup.indexedDB['maomao-media-store'].audio,undefined);
    assert.equal(backup.data.music_local_tracks,undefined);
    assert.equal(ctx.validateBackupPayload(backup,'themes').ok,true);
    const legacy=deepClone(backup);
    legacy.indexedDB['maomao-media-store'].audio=[];
    legacy.__backup.manifest.databases['maomao-media-store'].stores.audio=0;
    assert.equal(ctx.validateBackupPayload(legacy,'themes').ok,true);
    legacy.indexedDB['maomao-media-store'].audio=[{id:'fake'}];
    assert.equal(ctx.validateBackupPayload(legacy,'themes').ok,false);
    const bad=Buffer.from(f.b);bad[31]^=1;
    await seedPackage(ctx,{...f.row,bytes:new Uint8Array(bad).buffer});
    const incomplete=await exportOnce(ctx,'themes');assert.equal(incomplete.__backup.complete,false);
    const targets=ctx.backupTargets('themes');
    const prepared=await ctx.prepareIndexedDBRestorePoint(targets,backup.indexedDB);
    assert.equal(prepared.ok,true,prepared.restorePointFailed);
    const restored=await ctx.restoreIndexedDBWithRollback(targets,backup.indexedDB,true,prepared);
    assert.equal(restored.ok,true,restored.failed.join('|'));
    assert.deepEqual(Buffer.from(ctx.__env.rows(PACKAGE_FONT_DB,'fonts')[0].bytes),f.b);
    assert.deepEqual(ctx.__env.rows('maomao-media-store','audio')[0].blob._data,AUDIO_BYTES);
});

test('16 WPE 字节字体预设与旧 Blob/URL 混合往返，不把 ArrayBuffer 导出成{}',async()=>{
    const f=packageFixture(),ctx=buildSandbox({localStorage:{...seedLocalStorage(),active_font_preset_id:'byte-font'},accountId:ACCOUNT_ID});
    await seedValidData(ctx);
    const db=ctx.__env.dbs.get('maomao-font-presets');
    const row={id:'byte-font',name:'Bytes',type:'file',format:f.meta.format,
        createdAt:1,fileName:'fixture.ttf',binaryStorage:'bytes-v1',bytes:new Uint8Array(f.b).buffer,
        byteLength:f.b.length,mimeType:'font/ttf',themePackageSha:f.meta.sha256,themePackageNonce:'c'.repeat(32)};
    await ctx.__env.put(db,'presets',row);
    await ctx.__env.put(db,'presets',{id:'url1',type:'url',url:'https://example.invalid/font.woff2'});
    const backup=await exportOnce(ctx);
    assert.equal(backup.__backup.complete,true);
    const record=backup.indexedDB['maomao-font-presets'].presets.find(r=>r.id==='byte-font');
    assert.equal(record.bytes,f.b.toString('base64'));assert.equal(record.blob,undefined);
    assert.equal(record.__blobSha_bytes,f.meta.sha256);assert.equal(record.__blobMime_bytes,'font/ttf');
    assert.equal(ctx.validateBackupPayload(backup,'').ok,true);
    assert.deepEqual(Array.from(await ctx.verifyPackageFontHashes(backup.indexedDB)),[]);
    const bad=deepClone(backup),tampered=Buffer.from(f.b);tampered[tampered.length-1]^=1;
    bad.indexedDB['maomao-font-presets'].presets.find(r=>r.id==='byte-font').bytes=tampered.toString('base64');
    assert.equal((await ctx.verifyPackageFontHashes(bad.indexedDB)).length,1);
    const dest=buildSandbox({}),def=dest.IDB_TARGETS.find(t=>t.db==='maomao-font-presets');
    await dest.restoreDatabase(def.db,def.version,def.stores,backup.indexedDB[def.db],false,true);
    const saved=dest.__env.rows(def.db,'presets');
    assert.equal(saved.length,3);assert.equal(saved.find(r=>r.id==='url1').blob,undefined);
    assert.deepEqual(saved.find(r=>r.id==='f1').blob._data,FONT_BYTES);
    const restored=saved.find(r=>r.id==='byte-font');assert.ok(restored.bytes instanceof ArrayBuffer);
    assert.deepEqual(Buffer.from(restored.bytes),f.b);assert.equal(restored.__blobSha_bytes,undefined);
    assert.equal(restored.__blobMime_bytes,undefined);assert.equal(restored.mimeType,'font/ttf');
    assert.equal(restored.themePackageSha,f.meta.sha256);
});

test('17 themes 在空库首次导出后保持完整物理媒体 schema，音乐仍能写入',async()=>{
    const ctx=buildSandbox({registry:true,localStorage:{beauty_presets:'[]'},accountId:ACCOUNT_ID});
    const archive=await exportOnce(ctx,'themes');assert.equal(archive.__backup.complete,true);
    const db=ctx.__env.dbs.get('maomao-media-store');
    assert.ok(db._stores.has('wallpapers'));assert.ok(db._stores.has('audio'));
});

test('18 原生 byte-backed 字体预设保留旧 30MiB 和 OTF 范围，作品附件仍严格 12MiB/三格式',async()=>{
    const ctx=buildSandbox({}),f=packageFixture(),otf=Buffer.from(f.b);
    otf.write('OTTO',0);
    const generic={type:'file',binaryStorage:'bytes-v1',format:'opentype',mimeType:'font/otf',
      byteLength:otf.length,bytes:new Uint8Array(otf).buffer};
    assert.equal(ctx.activeByteFontMeta(generic),true);
    assert.equal(ctx.packageFontHeaderValid(new Uint8Array(otf),'opentype',true),true);
    assert.equal(ctx.packageFontHeaderValid(new Uint8Array(otf),'opentype'),false);
    assert.equal(ctx.activeByteFontMeta({...generic,byteLength:30*1024*1024}),true);
    assert.equal(ctx.activeByteFontMeta({...generic,byteLength:30*1024*1024+1}),false);
    assert.equal(ctx.activeByteFontMeta({...generic,themePackageSha:f.meta.sha256}),false);
    assert.equal(ctx.activeByteFontMeta({...generic,format:'truetype',mimeType:'font/ttf',byteLength:13*1024*1024,themePackageSha:f.meta.sha256}),false);
    const def=ctx.IDB_TARGETS.find(t=>t.db==='maomao-font-presets');
    const db=ctx.__env.seed(def.db,def.version,def.stores);
    await ctx.__env.put(db,'presets',{...generic,id:'otf'});
    const dump=await ctx.dumpDatabase(def.db,def.version,def.stores);
    const record=dump.data.presets[0];
    assert.equal(record.bytes,otf.toString('base64'));
    assert.equal(record.__blobMime_bytes,'font/otf');
    assert.equal((await ctx.verifyPackageFontHashes({[def.db]:dump.data})).length,0);
});


test('20 Moments image backups keep ordered nine asset slots and reject missing ownership and altered bytes',async()=>{
    const ctx=buildSandbox({});
    const original=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jARsAAAAASUVORK5CYII=','base64');
    const digest=createHash('sha256').update(original).digest();
    const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let hash='',acc=0,bits=0;
    for(const byte of digest.subarray(0,20)){acc=(acc<<8)|byte;bits+=8;while(bits>=5){bits-=5;hash+=alphabet[(acc>>>bits)&31]}}
    const id='as_'+hash,owner='moment_me_fixture';
    // A shared chat asset can also carry a legitimate moment-image reference.
    const data={moments:JSON.stringify([{id:owner,imageAssetIds:Array(9).fill(id)}])};
    const stores={assets:[{assetId:id,hash,type:'chat-media',mimeType:'image/png',size:original.length}],
        blobs:[{assetId:id,blob:original.toString('base64'),mimeType:'image/png',blobStorage:'bytes-v1'}],
        refs:[{assetId:id,refs:[{ownerType:'chat-message',ownerId:'chat-owner'},{ownerType:'moment-image',ownerId:owner}]}]};
    assert.equal(ctx.momentAssetRefs(data.moments).length,9);
    assert.equal(ctx.momentAssetsComplete(data.moments,stores),true);
    assert.deepEqual(Array.from(await ctx.verifyMomentImages(data,{'maomao-assets':stores})),[]);
    const bad=deepClone(stores);bad.refs[0].refs.pop();
    assert.equal(ctx.momentAssetsComplete(data.moments,bad),false);
    assert.match((await ctx.verifyMomentImages(data,{'maomao-assets':bad}))[0],/引用不完整/);
    const damaged=deepClone(stores),changed=Buffer.from(original);changed[changed.length-1]^=1;damaged.blobs[0].blob=changed.toString('base64');
    assert.match((await ctx.verifyMomentImages(data,{'maomao-assets':damaged}))[0],/SHA-256/);
    // Old posts containing only inline pictures are still a valid backup.
    assert.deepEqual(Array.from(await ctx.verifyMomentImages({moments:JSON.stringify([{id:'old',image:'data:image/png;base64,'+original.toString('base64')}])},{})),[]);
});

test('21 Live Photo backup verifies ordered message pair, bytes and account, older histories unaffected',async()=>{
    const ctx=buildSandbox({});
    const still=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jARsAAAAASUVORK5CYII=','base64');
    // Structural ISO BMFF fixture. Actual decoded playback is separately tested in Chromium/WebKit.
    const box=(type,payload)=>{const head=Buffer.alloc(8);head.writeUInt32BE(payload.length+8);head.write(type,4);return Buffer.concat([head,payload])};
    const video=Buffer.concat([box('ftyp',Buffer.from('isom0000')),box('moov',Buffer.from('moov-fixture')),box('mdat',Buffer.from('video-fixture'))]);
    function hash(bytes){const d=createHash('sha256').update(bytes).digest(),alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let out='',acc=0,bits=0;for(const b of d.subarray(0,20)){acc=(acc<<8)|b;bits+=8;while(bits>=5){bits-=5;out+=alphabet[(acc>>>bits)&31]}}return out;}
    const a='as_'+hash(still),b='as_'+hash(video),owner=ACCOUNT_ID+':role:a:mid_fixture';
    const data={chat_history_a:JSON.stringify([{mid:'mid_fixture',type:'image',photoAssetId:a,livePhoto:{version:1,videoAssetId:b,durationMs:2000,mime:'video/mp4',source:'paired-files'}}])};
    const stores={'maomao-assets':{assets:[{assetId:a,hash:hash(still),mimeType:'image/png',size:still.length},{assetId:b,hash:hash(video),mimeType:'video/mp4',size:video.length}],
      blobs:[{assetId:a,blob:still.toString('base64'),mimeType:'image/png',blobStorage:'bytes-v1'},{assetId:b,blob:video.toString('base64'),mimeType:'video/mp4',blobStorage:'live-video-bytes-v1'}],refs:[a,b].map(id=>({assetId:id,refs:[{ownerType:'chat-message',ownerId:owner}]}))}};
    assert.deepEqual(Array.from(await ctx.verifyChatLivePhotos(data,stores,ACCOUNT_ID)),[]);
    const fakeAndroid=deepClone(data),fakeRow=JSON.parse(fakeAndroid.chat_history_a);fakeRow[0].livePhoto.source='android-motion-jpeg-v1';fakeAndroid.chat_history_a=JSON.stringify(fakeRow);
    assert.equal((await ctx.verifyChatLivePhotos(fakeAndroid,stores,ACCOUNT_ID)).length,1,'Android origin cannot claim PNG as a JPEG');

    assert.equal((await ctx.verifyChatLivePhotos(data,stores,'MAO-BBBBBBBBBBBB')).length,1);
    var missing=deepClone(stores);missing['maomao-assets'].blobs.pop();
    assert.equal((await ctx.verifyChatLivePhotos(data,missing,ACCOUNT_ID)).length,1);
    var damaged=deepClone(stores),modified=Buffer.from(video);modified[modified.length-1]^=1;
    damaged['maomao-assets'].blobs[1].blob=modified.toString('base64');
    assert.match((await ctx.verifyChatLivePhotos(data,damaged,ACCOUNT_ID))[0],/SHA-256/);
    assert.deepEqual(Array.from(await ctx.verifyChatLivePhotos({chat_history_a:JSON.stringify([{type:'image',photo:'data:image/png;base64,'+still.toString('base64')}])},{},ACCOUNT_ID)),[]);
    const dest=buildSandbox({}),def=dest.IDB_TARGETS.find(t=>t.db==='maomao-assets');
    const encoded=deepClone(stores['maomao-assets']);
    encoded.blobs[0].__blobMime_blob='image/png';encoded.blobs[1].__blobMime_blob='video/mp4';encoded.image_records=[];
    await dest.restoreDatabase(def.db,def.version,def.stores,encoded,false,true);
    const restored=dest.__env.rows(def.db,'blobs').find(x=>x.assetId===b);
    assert.ok(restored.blob instanceof ArrayBuffer);
    assert.deepEqual(Buffer.from(restored.blob),video);

});

test('22 Moments mixed static/live ordered slots keep both source bytes and exact post owner',async()=>{
    const ctx=buildSandbox({});
    const still=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jARsAAAAASUVORK5CYII=','base64');
    const box=(type,payload)=>{const h=Buffer.alloc(8);h.writeUInt32BE(payload.length+8);h.write(type,4);return Buffer.concat([h,payload])};
    const clip=Buffer.concat([box('ftyp',Buffer.from('isom0000')),box('moov',Buffer.from('moov-fixture')),box('mdat',Buffer.from('video-fixture'))]);
    function hash(bytes){const d=createHash('sha256').update(bytes).digest(),alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let out='',acc=0,bits=0;for(const b of d.subarray(0,20)){acc=(acc<<8)|b;bits+=8;while(bits>=5){bits-=5;out+=alphabet[(acc>>>bits)&31]}}return out;}
    const a='as_'+hash(still),b='as_'+hash(clip),owner='moment-live-fixture';
    const post={id:owner,imageAssetIds:[a,a,a],mediaItemsV1:[{kind:'image',photoAssetId:a},{kind:'livePhoto',photoAssetId:a,livePhoto:{version:1,videoAssetId:b,durationMs:2000,mime:'video/mp4',source:'paired-files'}},{kind:'image',photoAssetId:a}]};
    const data={moments:JSON.stringify([post])};
    const db={assets:[{assetId:a,hash:hash(still),mimeType:'image/png',size:still.length},{assetId:b,hash:hash(clip),mimeType:'video/mp4',size:clip.length}],
      blobs:[{assetId:a,blob:still.toString('base64'),mimeType:'image/png',blobStorage:'bytes-v1'},{assetId:b,blob:clip.toString('base64'),mimeType:'video/mp4',blobStorage:'live-video-bytes-v1'}],
      refs:[a,b].map(id=>({assetId:id,refs:[{ownerType:'moment-image',ownerId:owner}]}))};
    assert.equal(ctx.momentAssetsComplete(data.moments,db),true);assert.equal(ctx.momentAssetRefs(data.moments).length,4);
    assert.deepEqual(Array.from(await ctx.verifyMomentImages(data,{'maomao-assets':db})),[]);
    const fakeAndroid=deepClone(post);fakeAndroid.mediaItemsV1[1].livePhoto.source='android-motion-jpeg-v1';
    assert.equal(ctx.momentAssetsComplete(JSON.stringify([fakeAndroid]),db),false,'Android source cannot claim PNG as a JPEG');

    var missing=deepClone(db);missing.blobs.pop();assert.equal(ctx.momentAssetsComplete(data.moments,missing),false);
    var foreign=deepClone(db);foreign.refs[1].refs[0].ownerId='another-post';assert.equal(ctx.momentAssetsComplete(data.moments,foreign),false);
    var wrong=deepClone(post);wrong.mediaItemsV1[0].photoAssetId=b;assert.equal(ctx.momentAssetsComplete(JSON.stringify([wrong]),db),false);
    var damaged=deepClone(db),modified=Buffer.from(clip);modified[modified.length-1]^=1;damaged.blobs[1].blob=modified.toString('base64');
    assert.match((await ctx.verifyMomentImages(data,{'maomao-assets':damaged}))[0],/SHA-256/);
});
