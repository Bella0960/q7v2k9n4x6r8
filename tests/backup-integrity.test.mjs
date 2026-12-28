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

function makeFileReader() {
    return {
        result: null, error: null, onload: null, onerror: null,
        readAsText(file) {
            Promise.resolve().then(() => {
                this.result = String(file && file._text != null ? file._text : '');
                if (this.onload) this.onload({ target: { result: this.result } });
            });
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
    'neverBackupKey', 'includeSecretsEnabled', 'stringifyIndexedDB',
    'base64PayloadValid', 'base64DecodedLength', 'uniqueStrings',
    'analyzeAssetIntegrity', 'analyzeFontIntegrity', 'analyzeBackupMedia',
    'validateBackupPayload', 'backupValidationMessage',
    'base64ToBlob', 'blobToBase64', 'idbOpen',
    'dumpStore', 'dumpDatabase', 'restoreStore', 'restoreDatabase',
    'rpOpen', 'rpWriteSnapshot', 'rpReadSnapshot', 'rpDeleteRole',
    'prepareIndexedDBRestorePoint', 'restoreIndexedDBWithRollback',
    'validateBackup', 'isRescueOnlyBackup', 'toast', 'doExport',
    'coverageFromScan', 'unknownCoverage', 'finalBackupComplete', 'hasExportableContent',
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
        FileReader: makeFileReader,
        Uint8Array: globalThis.Uint8Array,
        atob: s => Buffer.from(s, 'base64').toString('binary'),
        indexedDB: env.indexedDB,
        localStorage,
        document: doc,
        window: {
            indexedDB: env.indexedDB,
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

async function exportOnce(ctx) {
    ctx.__downloads.length = 0;
    await ctx.doExport();
    assert.ok(ctx.__downloads.length >= 1,
        'doExport 应生成下载内容；toasts=' + ctx.__toasts.join(' | '));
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
    await new Promise(r => setTimeout(r, 30));

    assert.equal(ctx.__meta.confirmCalls, 0, '校验失败时不应弹出覆盖确认');
    assert.ok(/备份校验失败/.test(ctx.__toasts.join('|')), ctx.__toasts.join('|'));
    assert.equal(JSON.stringify(ctx.localStorage), beforeLocal, 'localStorage 必须保持原样');
    assert.equal(JSON.stringify(env.rows('maomao-media-store', 'audio').map(r => r.id)),
        beforeAudio, 'IndexedDB 音频记录必须保持原样');
    assert.equal(JSON.stringify(env.rows('maomao-assets', 'assets').map(r => r.assetId)),
        beforeAssets, 'IndexedDB 图片记录必须保持原样');
    assert.equal(env.dbs.has('maomao-restore-point'), false, '校验失败时不应建立恢复点');
});
