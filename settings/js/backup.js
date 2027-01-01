/* ============================================================
 * backup.js — 全量数据备份与恢复（设置页 DATA 分组）
 *
 * 导出：localStorage 全部键 + 所有 IndexedDB object store 记录打包为 JSON 下载，
 *       并写入 __backup.manifest 完整性清单（键、库版本、store 记录数、账号归属、
 *       音频/图片/字体字节与引用配对结果）。
 * 导入：schema 校验 → 完整性校验 → 自动下载安全备份 →
 *       为 localStorage 和将被覆盖的 IndexedDB 建立本机恢复点 →
 *       localStorage 清空写入 → 逐 DB 严格恢复 IndexedDB → 刷新；
 *       任一步失败都会回滚 localStorage 和已提交的 IndexedDB 库。
 *
 * 文件格式（schema 2）：
 * {
 *   __backup: { app: 'phone-app', schema: 2, exportedAt, count, indexedDB: { <db>: <total> },
 *               complete, manifest: { localStorage, databases, media, account } },
 *   data:      { key: 原始字符串值 }               // 与 localStorage 原样一致，零序列化损耗
 *   indexedDB: { <dbName>: { <storeName>: [records...] } }
 *              // keyPath 存在的 store：records 就是原始 value（主键字段内嵌）
 *              // keyPath 不存在的 store：records 是 { __key: <out-of-line key>, __value: <原始 value> }
 * }
 * schema 1 兼容：导入 schema 1 备份时跳过 indexedDB 部分并 toast 提示。
 * ============================================================ */
(function () {
    'use strict';

    var BACKUP_APP = 'phone-app';
    var BACKUP_SCHEMA = 2;  // schema 2 起纳入 IndexedDB

    // 字体 Blob 备份体积上限（以 base64 目标值换算回 Blob 原始字节）。
    // base64 比原始二进制膨胀 ~33%（4 字符 = 3 字节），所以：
    //   单条 base64 ≤ 40MB  → Blob 原始 ≤ 30MB
    //   store 总 base64 ≤ 120MB → Blob 原始 ≤ 90MB
    // 依据：备份是下载成文件的，不占 localStorage 配额；这里的上限只用于防止
    // 导出时内存峰值（JSON.stringify 大对象 + Blob 构造 + 下载）把浏览器尤其
    // 手机端搞崩。超限的字体整条跳过导出，在结果里明确提示。
    var FONT_BLOB_MAX_BYTES = 30 * 1024 * 1024;   // 单条 Blob 原始字节上限
    var FONT_STORE_MAX_BYTES = 90 * 1024 * 1024;  // store 总 Blob 原始字节上限

    // 导出前估算备份 JSON 总量超过此阈值时，提前告知用户等待。
    var EXPORT_WARN_CHARS = 30 * 1024 * 1024;  // 约 30MB

    // 要纳入整机备份的 IndexedDB 数据库清单。
    // db / version / store / keyPath 全部来自各业务模块源码，硬编码以保持跨模块一致。
    // keyPath 决定游标遍历时的记录打包方式：inline key 直接 push(inner)，
    // out-of-line key 用 cursor.key 作为 __key、cursor.value 作为 __value 包装推送。
    // excludeFields：某些字段（如 Blob）不可 JSON 序列化且体积巨大，导出时剔除。
    // blobFields：某些字段里有 Blob 实例（如字体文件），导出时转 base64 字符串写回同字段；
    //   恢复时再解码回 Blob。与 excludeFields 互斥，同一字段不能同时出现在两个列表。
    // blobMaxBytes：单条记录里 blobFields 字段的 Blob 体积上限（仅带 blobFields 的 store 生效）。
    // blobStoreMaxBytes：整个 store 的 blobFields 字段总 Blob 体积上限。
    var IDB_TARGETS = [
        {
            db: 'maomao-moments-cover', version: 1,
            // 全量恢复必须与备份状态一致：备份里该库为空时也要清掉旧封面。
            // 分类恢复走 mergeOnly，不会触发 clear。
            clearOnRestore: true,
            stores: [{ store: 'covers', keyPath: null }]
        },
        {
            db: 'maomao-media-store',
            version: 2,   // 保留原本的音频 ID 与存储结构
            // DATA-003: 任一音频 Blob 超限或损坏时，整库排除并把备份标为不完整；
            // 禁止只导出曲目 ID / 元数据，却误称音频已经可恢复。
            atomicExport: true,
            clearOnRestore: true,
            stores: [
                { store: 'wallpapers', keyPath: null },
                { store: 'audio', keyPath: 'id', blobFields: ['blob'],
                  blobMaxBytes: FONT_BLOB_MAX_BYTES, blobStoreMaxBytes: FONT_STORE_MAX_BYTES }
            ]
        },
        {
            db: 'maomao_diary_photo_store_v1',
            version: 1,
            clearOnRestore: true,
            stores: [
                { store: 'photos', keyPath: 'key' }
            ]
        },
        {
            db: 'maomao-reading-library',
            version: 2,
            clearOnRestore: true,
            stores: [
                { store: 'books',    keyPath: 'id' },
                { store: 'comments', keyPath: 'id' },
                { store: 'reader_fonts', keyPath: 'id', blobFields: ['bytes'], blobMaxBytes: 16 * 1024 * 1024, blobStoreMaxBytes: 64 * 1024 * 1024 }
            ]
        },
        {
            db: 'maomao-font-presets',
            version: 1,
            clearOnRestore: true,
            stores: [
                { store: 'presets', keyPath: 'id', blobFields: ['blob', 'bytes'],
                  blobMaxBytes: FONT_BLOB_MAX_BYTES, blobStoreMaxBytes: FONT_STORE_MAX_BYTES }
            ]
        },
        // 独立作品附件库与作品目录同属 themes；恢复为原生 ArrayBuffer。
        {
            db: 'maomao-theme-package-fonts', version: 1,
            atomicExport: true, clearOnRestore: true, replaceOnScopedRestore: true,
            stores: [{ store: 'fonts', keyPath: 'sha256', blobFields: ['bytes'],
                blobMaxBytes: 12 * 1024 * 1024, blobStoreMaxBytes: FONT_STORE_MAX_BYTES }]
        },
        // DATA-002: maomao-assets (MediaRepository)
        // assets / refs: 纯 JSON，无 Blob 字段，直接序列化。
        // blobs: keyPath assetId，每条 { assetId, blob } 中 blob 字段是 Blob 实例；
        //   用 blobFields 机制转 base64 导出、还原时逆转回 Blob。
        //   体积上限参考字体预设档次（单条 30 MB / 整库 90 MB）——
        //   图片通常远小于字体文件，此上限已足够宽松；
        //   超限的条目会出现在 skipped 报告中，不静默丢弃。
        //
        // atomicExport: true —— blobs 有任何条目被跳过时，整个库不纳入备份包。
        //   原因：assets 和 refs 描述的是媒体元数据和引用关系，blobs 是对应的二进制内容。
        //   若 blobs 缺失而 assets/refs 存在，恢复后会出现「有元数据但无实际图片」的
        //   不一致状态。宁可整库排除并明确报告，也不制造残缺备份。
        //
        // clearOnRestore: true —— 即使备份中某 store 为空数组，恢复时也要执行 clear()，
        //   确保恢复后的数据库状态与备份时完全一致，不残留原有数据。
        {
            db: 'maomao-assets',
            version: 3,
            atomicExport: true,
            clearOnRestore: true,
            stores: [
                { store: 'assets', keyPath: 'assetId', indexes: [['hash','hash']] },
                { store: 'blobs',  keyPath: 'assetId', blobFields: ['blob'],
                  blobMaxBytes: FONT_BLOB_MAX_BYTES, blobStoreMaxBytes: FONT_STORE_MAX_BYTES },
                { store: 'refs',   keyPath: 'assetId', indexes: [['owner',['ownerType','ownerId']]] },
                { store: 'image_records', keyPath: 'id', indexes: [['characterId','characterId'], ['characterCreatedAt',['characterId','createdAt']], ['createdAt','createdAt']] }
            ]
        },
        // 番外故事存档与偏好（chat/chat/js/chat-fanwai.js）。此前未登记，
        // 整机备份静默漏掉番外数据；记录为纯 JSON（keyPath id）。
        {
            db: 'mao-couple-personal-portrait', version: 1,
            atomicExport: true, clearOnRestore: true,
            stores: [{store:'personal',keyPath:null,couplePortrait:true}]
        },
        {
            db: 'maomao-fanwai-v1',
            version: 1,
            clearOnRestore: true,
            stores: [{ store: 'episodes', keyPath: 'id' }]
        }
    ];

    // 明确不进备份的库：必须在 manifest 里可见，禁止静默遗漏。
    var NOT_BACKED_UP_DBS = [
        { db: 'maomao-restore-point', reason: '本机导入恢复点（内部安全网，非用户内容）' },
        { db: 'maomao-summary-guard-v1', reason: '记忆摘要跨标签互斥守卫（无用户数据）' }
    ];

    // 临时缓存排除表：不进备份（导入时它们也会被清掉，由系统自动重建）
    var EXCLUDE_KEYS = ['api_call_logs'];

    // 敏感凭据排除表：这些 key 内含明文 API Key / Secret。
    // 默认**永不导出**——备份文件常被用户分享给他人（"帮我看看我的角色设定"），
    // 一旦打包进去就等于把密钥交出去。需要整机迁移时，由用户在 DATA 分组
    // 显式勾选「导出时包含 API 密钥」，走 confirm 二次确认后才打包。
    var SECRET_KEYS = ['api_settings', 'api_profiles_v1', 'minimax_tts_config', 'maomao_mcp_connections_v1', 'external_tools_services'];
    // 后续版本新增的可选偏好键：旧版备份文件里通常不带这些字段。
    // 恢复时若备份未携带、而本机当前已有值，保留本机值，不随旧备份被擦除。
    // 只登记明确的新增可选偏好，不扩大为整模块前缀。
    var PRESERVE_ON_MISSING_KEYS = ['maomao_atmosphere_tone_v1'];
    // 核心键抽样前缀：快速判断"这像不像本应用的备份"
    var CORE_HINTS = ['ai_custom_characters', 'phone_data_v2', 'myProfile', 'chat_history_', 'maomao_theme_packages_v2'];

    function $(id) { return document.getElementById(id); }

    function toast(msg) {
        var t = $('toastMsg') || $('toastBox');
        if (!t) { alert(msg); return; }
        t.textContent = msg;
        t.classList.add('show');
        clearTimeout(toast.timer);
        toast.timer = setTimeout(function () { t.classList.remove('show'); }, 2200);
    }

    // 快照：{ key: 原始字符串值 }
    // @param {Boolean} dropCaches   为 true 时跳过临时缓存（EXCLUDE_KEYS）
    // @param {Boolean} dropSecrets  为 true 时跳过敏感凭据（SECRET_KEYS）
    // Never export login sessions, account passwords or identity tokens,
    // even if the optional API-key export checkbox is enabled.
    function neverBackupKey(key) {
        // Active hidden-identity games are ephemeral: never put role cards or
        // an incomplete public session in ordinary unencrypted backups.
        if (/^phone_group_game_(?:private_)?v1_/.test(String(key || ''))) return true;
        return /^(access_token|refresh_token|session_token|auth_token|password|api_key|private_key)$/i.test(key) ||
            /(?:^|[_-])(?:session|auth|access|refresh)[_-]?token(?:$|[_-])/i.test(key) ||
            /(?:^|[_-])(?:password|private[_-]?key|secret)(?:$|[_-])/i.test(key) ||
            /^(mao|maomao)[_-].*(?:auth[_-]?token|session[_-]?token|refresh[_-]?token|password|secret|private[_-]?key)$/i.test(key);
    }
    function activeBackupMaskId() {
        var runtime=typeof window!=='undefined'&&window.__MAO_ACCOUNT_SCOPE__;
        return runtime&&runtime.ready===true&&typeof runtime.maskId==='string'?runtime.maskId:'';
    }
    function maskControlKey(key) {
        key=String(key||'');
        return /^__mao_(?:account|mask)_/.test(key) ||
            (activeBackupMaskId() && ['user_masks','active_mask_id','mao.cloud.device','cloud_device_v1'].indexOf(key)>=0);
    }
    function backupMaskMismatch(account) {
        var current=activeBackupMaskId(), backup=account&&typeof account==='object'&&account.maskId;
        if(backup!==undefined&&backup!==false&&backup!==null&&backup!=='') {
            if(typeof backup!=='string'||!/^[-_A-Za-z0-9]{1,120}$/.test(backup))return true;
            return !current||backup!==current||account.id!==currentAccountId();
        }
        if(!current)return false;
        var runtime=window.__MAO_ACCOUNT_SCOPE__;
        // Old unlabelled files can only be restored to the expressly selected
        // original-history owner; never silently feed them into a new identity.
        return current!==runtime.legacyMaskId || !!(account && typeof account==='object' && account.id && account.id!==currentAccountId());
    }
    function backupRegistry() {
        return (typeof window !== 'undefined' && window.MAOMAOBackupRegistry) || null;
    }
    function backupTargets(scope) {
        var registry = backupRegistry();
        if (!registry) return scope ? [] : IDB_TARGETS.slice();
        var targets = scope ? registry.databasesFor(scope, IDB_TARGETS)
            : registry.allDatabases(IDB_TARGETS);
        // 全量备份与音乐分类备份均使用 Blob + 大小限制，保证相同恢复语义。
        // 普通模块备份不打包本地音乐音频文件（保留元数据；恢复前仍按完整性校验拦截）。
        if (scope === 'music' || scope === 'media') {
            targets = targets.map(function(target) {
                if (target.db !== 'maomao-media-store') return target;
                return Object.assign({}, target, {
                    stores: target.stores.map(function(store) {
                        if (store.store !== 'audio') return store;
                        return {
                            store: 'audio', keyPath: 'id', blobFields: ['blob'],
                            blobMaxBytes: FONT_BLOB_MAX_BYTES,
                            blobStoreMaxBytes: FONT_STORE_MAX_BYTES
                        };
                    })
                });
            });
        } else if (scope === 'themes') {
            // 主题需要 wallpapers，不涉及歌曲。避免导出无字节的音乐元数据，
            // 也避免分类恢复触碰用户当前音频库。
            targets = targets.map(function (target) {
                if (target.db !== 'maomao-media-store') return target;
                return Object.assign({}, target, {
                    stores: target.stores.filter(function (store) { return store.store === 'wallpapers'; })
                });
            });
        } else if (scope) {
            targets = targets.map(function(target) {
                if (target.db !== 'maomao-media-store') return target;
                return Object.assign({}, target, {
                    stores: target.stores.map(function(store) {
                        if (store.store !== 'audio') return store;
                        return { store: 'audio', keyPath: 'id', excludeFields: ['blob'] };
                    })
                });
            });
        }
        return targets;
    }

    function snapshot(dropCaches, dropSecrets) {
        var includePrivateLocalKeys = arguments[2] === true;
        // Null-prototype so a key literally named "__proto__" is kept as
        // data instead of being swallowed by the prototype setter.
        var out = Object.create(null);
        var keys = [];
        try { keys = Object.keys(localStorage); } catch (e) {}
        keys.forEach(function (k) {
            if (dropCaches && EXCLUDE_KEYS.indexOf(k) !== -1) return;
            if (!includePrivateLocalKeys && ((typeof neverBackupKey === 'function' && neverBackupKey(k)) || maskControlKey(k))) return;
            if (dropSecrets && SECRET_KEYS.indexOf(k) !== -1) return;
            try { out[k] = localStorage.getItem(k); } catch (e) {}
        });
        return out;
    }

    // 当前是否允许把明文密钥打进备份。开关缺失时一律按「不含密钥」处理（安全默认）。
    function includeSecretsEnabled() {
        var box = $('chkExportSecrets');
        return !!(box && box.checked);
    }

    function fmtSize(chars) {
        if (chars < 1024) return chars + ' B';
        if (chars < 1024 * 1024) return (chars / 1024).toFixed(1) + ' KB';
        return (chars / 1024 / 1024).toFixed(2) + ' MB';
    }

    // Blob → base64（不含 data: 前缀，直接裸 base64 字符串写进 JSON）
    function blobToBase64(blob) {
        return new Promise(function (resolve, reject) {
            var fr = new FileReader();
            fr.onload = function () {
                var dataUrl = fr.result;
                var comma = dataUrl.indexOf(',');
                resolve(comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl);
            };
            fr.onerror = function () { reject(fr.error || new Error('Blob read failed')); };
            fr.readAsDataURL(blob);
        });
    }

    // base64 → Blob。传入裸 base64 字符串 + MIME，返回 Blob 实例。
    // 无法解码（非法字符 / 长度不合法）时 throw 让调用方决定怎么处理。
    function base64ToBytes(b64) {
        // 非法字符拦截：base64 字母数字 + + / =，其他一律视为损坏
        if (!/^[A-Za-z0-9+/=]+$/.test(b64)) throw new Error('base64 invalid characters');
        var binStr;
        try { binStr = atob(b64); } catch (e) { throw new Error('base64 decode error'); }
        var len = binStr.length;
        var bytes = new Uint8Array(len);
        for (var i = 0; i < len; i++) bytes[i] = binStr.charCodeAt(i);
        return bytes;
    }
    function base64ToBlob(b64, mime) {
        if (!/^[A-Za-z0-9+/=]+$/.test(b64)) throw new Error('base64 invalid characters');
        var binStr;
        try { binStr = atob(b64); } catch (e) { throw new Error('base64 decode error'); }
        var len = binStr.length;
        var bytes = new Uint8Array(len);
        for (var i = 0; i < len; i++) bytes[i] = binStr.charCodeAt(i);
        return new Blob([bytes], { type: mime || 'application/octet-stream' });
    }

    function downloadSnapshot(snap, tag) {
        var keys = Object.keys(snap);
        var text = JSON.stringify({
            __backup: {
                app: BACKUP_APP,
                schema: BACKUP_SCHEMA,
                exportedAt: new Date().toISOString(),
                count: keys.length
            },
            data: snap
        });
        var d = new Date();
        function p2(n) { return n < 10 ? '0' + n : '' + n; }
        var name = 'phone-app-backup-' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate())
            + '-' + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds())
            + (tag ? '-' + tag : '') + '.json';
        var blob = new Blob([text], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
        return { name: name, chars: text.length, count: keys.length };
    }

    // 流式拼接 indexedDB 段：不一次性 JSON.stringify 整个含几十 MB base64 的对象。
    // 每个 db / store / record 分别转字符串再拼，峰值内存是"当前最大单条 + 已拼好的部分"。
    // 输入：{ <dbName>: { <storeName>: [records...] } }
    // 输出：合法 JSON 字符串（不带外层大括号）
    function stringifyIndexedDB(dbData) {
        var dbNames = Object.keys(dbData);
        var dbParts = [];
        dbNames.forEach(function (dbName) {
            var storeMap = dbData[dbName] || {};
            var storeNames = Object.keys(storeMap);
            var storeParts = [];
            storeNames.forEach(function (sn) {
                var records = storeMap[sn] || [];
                var recStrings = [];
                for (var r = 0; r < records.length; r++) {
                    try { recStrings.push(JSON.stringify(records[r])); }
                    catch (e) { /* 单条 stringify 失败跳过，不炸整条导出 */ }
                }
                storeParts.push('"' + sn + '":[' + recStrings.join(',') + ']');
            });
            dbParts.push('"' + dbName + '":{' + storeParts.join(',') + '}');
        });
        return '{' + dbParts.join(',') + '}';
    }

    // The music reset and the formal backup engine share one account-scoped
    // Web Lock. Do not snapshot/restore a cross-storage transaction mid-flight.
    function musicBackupPendingClear() {
        try { return localStorage.getItem('music_clear_journal_v1') != null; }
        catch (e) { return true; }
    }
    function musicBackupBlockedMessage() {
        toast('音乐清理尚未完成或另一个备份正在进行，请先返回音乐恢复后再试');
    }
    function musicBackupContainsInternal(obj) {
        if (obj && obj.data && Object.prototype.hasOwnProperty.call(obj.data, 'music_clear_journal_v1')) return true;
        var audio = obj && obj.indexedDB && obj.indexedDB['maomao-media-store'] && obj.indexedDB['maomao-media-store'].audio;
        return Array.isArray(audio) && audio.some(function(record) { return record && (record.id === '__mao_music_clear_receipt_v1__' || record.__key === '__mao_music_clear_receipt_v1__' || record.__value && record.__value.id === '__mao_music_clear_receipt_v1__'); });
    }
    async function musicBackupExclusive(task) {
        if (musicBackupPendingClear()) { musicBackupBlockedMessage(); return; }
        var owner = typeof window !== 'undefined' && window.__MAO_ACCOUNT_SCOPE__;
        var account = owner && String(owner.accountId || '') || 'unscoped';
        // A browser without Web Locks cannot start a music clear either. Keep
        // its normal backups available, but reject any already pending journal.
        if (typeof navigator === 'undefined' || !navigator.locks || typeof navigator.locks.request !== 'function')
            return task();
        try {
            return await navigator.locks.request('maomao:music-clear-v1:' + account, {mode:'exclusive', ifAvailable:true}, function(lock) {
                if (!lock || musicBackupPendingClear() || (typeof window !== 'undefined' && window.__MAO_ACCOUNT_SCOPE__) !== owner) { musicBackupBlockedMessage(); return; }
                return task();
            });
        } catch (err) { toast('备份操作未完成：' + (err && err.message || '无法获取安全操作权限')); }
    }
    function readerBackupExclusive(task){
        if(typeof navigator==='undefined'||!navigator.locks||!navigator.locks.request)return task();
        var scope=typeof window!=='undefined'&&window.__MAO_ACCOUNT_SCOPE__||null;
        var token=encodeURIComponent(JSON.stringify([currentAccountId()||'local-development',scope]));
        return navigator.locks.request('maomao_reader_request_v1:'+token,{mode:'exclusive',ifAvailable:true},function(lock){
            if(!lock){toast('阅读正在保存或共读，请结束本次操作后再备份');return;}
            if((typeof window!=='undefined'&&window.__MAO_ACCOUNT_SCOPE__||null)!==scope){toast('账号已变化，已取消备份');return;}
            return task();
        });
    }
    /* 覆盖盘点结果 → manifest.coverage。status: scanned（LS+IDB 都枚举到）/
     * partial（LS 枚举到、IDB 枚举失败或不支持，blindIndexedDB=null）/
     * unknown（整个扫描不可用）。测不到绝不写成「没有盲区」。 */
    function coverageFromScan(scan) {
        var idbUnknown = !scan || scan.idbEnumeration === 'unknown'
            || scan.blindIndexedDB === null || scan.blindIndexedDB === undefined;
        var counts = (scan && scan.counts) || {};
        var idbCounts = (scan && scan.idbCounts) || {};
        return {
            status: idbUnknown ? 'partial' : 'scanned',
            ...(scan && scan.maskScope ? {maskScoped:true,legacyBlindExcluded:!!scan.legacyBlindExcluded} : {}),
            verdict: scan ? scan.verdict : null,
            role: scan && scan.role ? scan.role : null,
            blindSingle: scan ? scan.blindSingle : null,
            blindIndexedDB: idbUnknown ? null : scan.blindIndexedDB,
            blindChatHistories: scan ? scan.blindChatHistories : null,
            conflicts: scan && scan.conflicts ? scan.conflicts.length : null,
            unscoped: (counts.unscoped || 0) + (idbCounts.unscoped || 0),
            otherAccount: (counts['other-account'] || 0) + (idbCounts['other-account'] || 0),
            foreignPrefixed: (counts['foreign-prefixed'] || 0)
                + (idbCounts['foreign-prefixed'] || 0)
        };
    }
    function unknownCoverage() {
        return { status: 'unknown', verdict: null, role: null, blindSingle: null,
            blindIndexedDB: null, blindChatHistories: null, conflicts: null,
            unscoped: null, otherAccount: null, foreignPrefixed: null };
    }
    /* complete 的口径：已收载荷完整，且没有「已知未收存」的单代 IndexedDB。
     * 单代 LS 已收进 blindSpot 不影响 complete（否则含盲区的备份永远无法
     * 自动恢复可见数据）；覆盖 unknown/partial 时 complete 只代表已收载荷，
     * 是否存在盲区未确认，靠 coverage + toast 明示，不冒充已确认完整。
     * 分类备份的 complete 只对该模块口径，盲区不收存靠 toast 明示。 */
    function finalBackupComplete(payloadComplete, coverage, scope) {
        if (!payloadComplete) return false;
        if (!scope && coverage && typeof coverage.blindIndexedDB === 'number'
                && coverage.blindIndexedDB > 0) return false;
        return true;
    }
    /* 可见数据为空时是否仍有可导出的救援内容：全量导出下 blindSpot 已收存，
     * 或检测到未收存的单代 IndexedDB（文件至少留存盘点证据）。分类导出不
     * 收盲区，可见为空即无可导出。 */
    function hasExportableContent(snapCount, dbTotal, blindSpot, coverage, scope) {
        if (snapCount > 0 || dbTotal > 0) return true;
        if (scope) return false;
        if (blindSpot && Object.keys(blindSpot).length > 0) return true;
        return !!(coverage && typeof coverage.blindIndexedDB === 'number'
            && coverage.blindIndexedDB > 0);
    }

    async function doExport() {
        var sectionId = arguments[0];
        var task=function(){return musicBackupExclusive(function(){ return doExportLocked(sectionId); });};
        return !sectionId||sectionId==='reading'?readerBackupExclusive(task):task();
    }
    async function doExportLocked(sectionId) {
        try {
            var registry = typeof backupRegistry === 'function' ? backupRegistry() : null;
            var scope = typeof sectionId === 'string' && registry && registry.get(sectionId) ? sectionId : '';
            if (typeof sectionId === 'string' && sectionId && !scope) {
                toast('该备份模块尚未注册，请更新应用'); return;
            }
            // 默认剥掉密钥；只有用户显式勾选 + confirm 二次确认才打包
            var withSecrets = !scope && includeSecretsEnabled();
            if (withSecrets) {
                var goOn = confirm('本次导出将包含明文 API Key。\n\n' +
                    '任何拿到这个文件的人都能直接使用你的 API 额度。\n' +
                    '仅在你要把这份备份导入到自己另一台设备时才勾选。\n\n确定继续？');
                if (!goOn) return;
            }
            var exportAccountId = currentAccountId();
            var snap = snapshot(true, !withSecrets);
            if (scope) snap = registry.selectSnapshot(scope, snap);

            // 顺序 dump 所有 IndexedDB；每个库失败都 catch 成 null，不阻断整体导出
            var dbData = {};     // <dbName>: { data: { store: records[] }, skipped: [...] }
            var dbWarnings = []; // 整个库读不到的（null）
            var allSkipped = []; // 体积超限 / 转换失败的细粒度跳过
            var dbOverview = {}; // 给 __backup.indexedDB 概览用
            var manifestDatabases = {}; // 给 __backup.manifest 完整性清单用
            var mediaDbErrors = []; // 整库被排除的媒体原因，也要写进清单
            var dbTotal = 0;
            var hasAudioMeta = false;

            var exportTargets = typeof backupTargets === 'function' ? backupTargets(scope) : IDB_TARGETS;
            for (var i = 0; i < exportTargets.length; i++) {
                var tgt = exportTargets[i];
                // 旧备份/未创建过作品的账号不应打包没有目录的独立附件。
                if (tgt.db === 'maomao-theme-package-fonts' &&
                    !Object.prototype.hasOwnProperty.call(snap, 'maomao_theme_packages_v2')) continue;
                var packageSelection = tgt.db === 'maomao-theme-package-fonts' ? packageFontReferences(snap) : null;
                var part = await dumpDatabase(tgt.db, tgt.version, tgt.stores, packageSelection
                    ? { packageFontHashes: packageSelection.byHash } : undefined);
                if (part === null) {
                    dbWarnings.push(tgt.db + '（读取失败）');
                    manifestDatabases[tgt.db] = { version: tgt.version, included: false, reason: 'read-failed' };
                    continue;
                }
                // atomicExport 失败：blobs 有条目超限，整库排除以保持媒体数据一致性
                if (part.atomicExportFailed) {
                    var skipCount = part.skipped ? part.skipped.length : 0;
                    dbWarnings.push(tgt.db + '（媒体 Blob ' + skipCount + ' 条超限，整库未纳入备份以防止残缺恢复）');
                    (part.skipped || []).forEach(function (s) {
                        allSkipped.push({ db: tgt.db, store: s.store, id: s.id, reason: s.reason, bytes: s.bytes });
                    });
                    manifestDatabases[tgt.db] = { version: tgt.version, included: false, reason: 'blob-limit' };
                    continue;
                }
                var stores = part.data;
                if (!stores || !Object.keys(stores).length) {
                    manifestDatabases[tgt.db] = { version: tgt.version, included: false, reason: 'empty' };
                    continue;
                }

                // 图片/字体库在写进备份前先做引用配对检查。
                // 只要有一项字节缺失或引用对不上，就整库排除并明确列出，
                // 不允许生成"有元数据、无实际文件"的残缺备份。
                if (tgt.db === 'maomao-assets') {
                    var assetCheck = analyzeAssetIntegrity(stores);
                    if (assetCheck.errors.length) {
                        dbWarnings.push('maomao-assets（媒体引用或二进制不完整：'
                            + assetCheck.errors.length + ' 项，整库未纳入备份）');
                        assetCheck.errors.forEach(function (msg) {
                            mediaDbErrors.push(msg);
                            allSkipped.push({ db: tgt.db, store: '*', id: '', reason: msg, bytes: 0 });
                        });
                        manifestDatabases[tgt.db] = { version: tgt.version, included: false, reason: 'media-incomplete' };
                        continue;
                    }
                }
                if (tgt.db === 'maomao-font-presets') {
                    var fontCheck = analyzeFontIntegrity(stores);
                    if (fontCheck.errors.length) {
                        dbWarnings.push('maomao-font-presets（字体二进制不完整：'
                            + fontCheck.errors.length + ' 项，整库未纳入备份）');
                        fontCheck.errors.forEach(function (msg) {
                            mediaDbErrors.push(msg);
                            allSkipped.push({ db: tgt.db, store: '*', id: '', reason: msg, bytes: 0 });
                        });
                        manifestDatabases[tgt.db] = { version: tgt.version, included: false, reason: 'font-incomplete' };
                        continue;
                    }
                }

                if (tgt.db === 'maomao-theme-package-fonts') {
                    // 作品目录完整覆盖；只导出当前目录引用的附件。废弃旧作品的附件不进入备份。
                    var catalogCheck = packageFontReferences(snap);
                    if (!catalogCheck.errors.length) {
                        stores.fonts = (stores.fonts || []).filter(function (rec) {
                            return !!catalogCheck.byHash[rec.sha256];
                        }).map(function (rec) {
                            var refs = rec.refs.filter(function (id) {
                                return !!catalogCheck.byId[id];
                            });
                            return Object.assign({}, rec, { refs: refs });
                        });
                    }
                }
                dbData[tgt.db] = stores;
                var n = 0;
                var storeCounts = {};
                Object.keys(stores).forEach(function (sn) {
                    var cnt = stores[sn].length;
                    storeCounts[sn] = cnt;
                    n += cnt;
                    if (tgt.db === 'maomao-media-store' && sn === 'audio' && cnt) {
                        var audioDef = tgt.stores.filter(function(def) { return def.store === 'audio'; })[0];
                        if (audioDef && (audioDef.excludeFields || []).indexOf('blob') >= 0)
                            hasAudioMeta = true;
                    }
                });
                manifestDatabases[tgt.db] = { version: tgt.version, included: true, stores: storeCounts };
                dbOverview[tgt.db] = n;
                dbTotal += n;
                (part.skipped || []).forEach(function (s) {
                    allSkipped.push({ db: tgt.db, store: s.store, id: s.id, reason: s.reason, bytes: s.bytes });
                });
            }

            // DATA-003: 即使音频 DB 整体为空/读取失败，也不能把本地曲目目录误称为完整备份。
            // 校验的是「每条 local 曲目 ID 有可恢复的 base64 音频」，不靠数量相等猜测。
            var missingAudioIds = [];
            if (snap.music_local_tracks) {
                try {
                    var catalog = JSON.parse(snap.music_local_tracks);
                    if (!Array.isArray(catalog)) throw new Error('invalid music catalog');
                    var exportedAudio = ((dbData['maomao-media-store'] || {}).audio || []);
                    var audioIds = new Set(exportedAudio.filter(function(record) {
                        return record && typeof record.blob === 'string' && record.blob.length > 0;
                    }).map(function(record) { return String(record.id); }));
                    catalog.forEach(function(track) {
                        if (track && track.id && track.source === 'local' && !audioIds.has(String(track.id)))
                            missingAudioIds.push(String(track.id));
                    });
                } catch (e) { missingAudioIds.push('目录无法解析'); }
            }
            // 音乐封面与自定义背景保存在 maomao-assets；分类备份未包含该库时
            // 不得声称这些资源已经完整打包，更不能让用户盲目恢复。
            var missingMusicMedia = [];
            var musicAssets = ((dbData['maomao-assets'] || {}).blobs || []);
            var exportedMusicAssets = new Set(musicAssets.filter(function(rec) {
                return rec && rec.assetId && typeof rec.blob === 'string' && rec.blob.length > 0;
            }).map(function(rec) { return String(rec.assetId); }));
            var musicCoverRefs = [];
            if (snap.music_cover_assets_v1) {
                try {
                    var covers = JSON.parse(snap.music_cover_assets_v1);
                    if (!covers || typeof covers !== 'object' || Array.isArray(covers)) throw new Error('bad covers');
                    Object.keys(covers).forEach(function(id) {
                        if (covers[id]) musicCoverRefs.push(String(covers[id]));
                    });
                } catch (e) { missingMusicMedia.push('封面配置损坏'); }
            }
            if (snap.music_background_asset_v1)
                musicCoverRefs.push(snap.music_background_asset_v1);
            musicCoverRefs.forEach(function(assetId) {
                if (!exportedMusicAssets.has(assetId)) missingMusicMedia.push(assetId);
            });
            // 对最终写入备份的数据再做一次跨库媒体配对检查
            //（音频目录、封面引用、图片 assets/refs/blobs、字体预设）。
            var mediaReport = analyzeBackupMedia(snap, dbData);
            var liveHashErrors = await verifyLiveBackgroundContent(snap, dbData, exportAccountId);
            var readerErrors=verifyReaderBackupOwnership(snap,dbData,exportAccountId);
            var allMediaErrors = uniqueStrings(mediaDbErrors.concat(mediaReport.errors, readerErrors, liveHashErrors,await verifyMomentImages(snap,dbData),await verifyChatLivePhotos(snap,dbData,exportAccountId)));
            var payloadComplete = dbWarnings.length === 0 && allSkipped.length === 0
                && !hasAudioMeta && missingAudioIds.length === 0 && missingMusicMedia.length === 0
                && allMediaErrors.length === 0;
            // 注意：可见数据为空不能在这里中止。纯 SINGLE_BLIND 时账号看起
            // 来是空的，但单代存量恰恰最需要一份救援备份；空判定必须等覆盖
            // 扫描之后（hasExportableContent）。

            // 估算最终 JSON 总量 → 超过阈值提前告知用户等待
            var estimated = JSON.stringify({
                __backup: { app: BACKUP_APP, schema: BACKUP_SCHEMA, exportedAt: new Date().toISOString(),
                            count: Object.keys(snap).length, indexedDB: dbOverview },
                data: snap
            }).length;
            // indexedDB 部分的估算：粗略按每条记录 100 字符（非 blob 字段）+ blob store 每条 blobBase64 长度
            Object.keys(dbData).forEach(function (dbName) {
                Object.keys(dbData[dbName]).forEach(function (sn) {
                    var records = dbData[dbName][sn] || [];
                    records.forEach(function (rec) {
                        var inner = (rec && rec.__key !== undefined) ? rec.__value : rec;
                        if (inner && typeof inner === 'object' && typeof inner.blob === 'string') {
                            estimated += inner.blob.length;
                        } else if ((dbName === 'maomao-theme-package-fonts' || dbName === 'maomao-font-presets') && inner && typeof inner.bytes === 'string') {
                            estimated += inner.bytes.length + 100;
                        } else {
                            estimated += 100;
                        }
                    });
                });
            });
            if (estimated > EXPORT_WARN_CHARS) {
                var estMB = (estimated / 1024 / 1024).toFixed(1);
                toast('备份文件较大（约 ' + estMB + ' MB），生成需要一点时间，请勿关闭页面');
            }

            // IndexedDB is read asynchronously, so the account or the selected
            // localStorage data can change after the first snapshot.
            if (musicBackupPendingClear()) { musicBackupBlockedMessage(); return; }
            var latest = snapshot(true, !withSecrets);
            if (scope) latest = registry.selectSnapshot(scope, latest);
            var snapshotKeys = Object.keys(snap);
            if (currentAccountId() !== exportAccountId
                    || Object.keys(latest).length !== snapshotKeys.length
                    || snapshotKeys.some(function (key) { return latest[key] !== snap[key]; })) {
                toast('导出期间账号或本机数据发生变化，请重新导出');
                return;
            }

            /* 覆盖盘点：双 account-scope 双重包裹下，单前缀存量对枚举与点读
             * 双盲，普通导出会静默漏掉。导出前只读扫描物理命名空间；本账号
             * 单代数据原样收进 blindSpot 段（恢复时不自动应用，见导入提示），
             * 密钥类键过滤后只计数。扫描不可用时 coverage=unknown 并明示，
             * 绝不把「测不到」说成「没有盲区」。 */
            var coverage = unknownCoverage();
            var blindSpot = null;
            var blindFilteredSecrets = 0;
            var diagnostic = (typeof window !== 'undefined' && window.MAOMAOStorageDiagnostic) || null;
            if (diagnostic && typeof diagnostic.scanCurrentPage === 'function') {
                try {
                    var scan = await diagnostic.scanCurrentPage({ includeBlindValues: !scope });
                    coverage = coverageFromScan(scan);
                    if (!scope && scan.blindValues && Object.keys(scan.blindValues).length) {
                        blindSpot = Object.create(null);
                        Object.keys(scan.blindValues).forEach(function (k) {
                            if (neverBackupKey(k) || maskControlKey(k) || SECRET_KEYS.indexOf(k) >= 0) {
                                blindFilteredSecrets++;
                                return;
                            }
                            blindSpot[k] = scan.blindValues[k];
                        });
                        if (!Object.keys(blindSpot).length) blindSpot = null;
                    }
                } catch (e) {
                    coverage = unknownCoverage();
                }
            }
            var backupComplete = finalBackupComplete(payloadComplete, coverage, scope);
            // 空判定在扫描之后：纯盲区（可见为空、单代存量已收进 blindSpot
            // 或检测到单代 IndexedDB）允许导出救援备份；分类导出不收盲区，
            // 可见为空时明示盲区存在并指引全量导出，而不是假装账号是空的。
            if (!hasExportableContent(Object.keys(snap).length, dbTotal,
                    blindSpot, coverage, scope)) {
                if (scope && ((coverage.blindSingle || 0) > 0
                        || (coverage.blindIndexedDB || 0) > 0)) {
                    toast('该分类下没有可见数据，但检测到不可见的旧存量（单代 '
                        + (coverage.blindSingle || 0) + ' 项、单代 IndexedDB '
                        + (coverage.blindIndexedDB || 0)
                        + ' 个），分类备份不收存盲区，请改用全量导出');
                } else if (coverage.status !== 'scanned') {
                    toast('没有可导出的可见数据，且未能完整扫描存储命名空间，'
                        + '无法确认是否存在不可见的旧存量');
                } else {
                    toast('没有可导出的数据');
                }
                return;
            }

            var exportedAt = new Date().toISOString();
            var manifest = {
                schema: BACKUP_SCHEMA,
                exportedAt: exportedAt,
                scope: scope || null,
                account: { id: exportAccountId || null, ...(activeBackupMaskId()?{maskId:activeBackupMaskId()}:{}) },
                localStorage: {
                    count: Object.keys(snap).length,
                    keys: Object.keys(snap).sort()
                },
                databases: manifestDatabases,
                media: {
                    errors: allMediaErrors,
                    warnings: mediaReport.warnings,
                    missingAudio: mediaReport.missingAudio,
                    missingImages: mediaReport.missingImages,
                    missingFonts: mediaReport.missingFonts
                },
                complete: backupComplete,
                checksums: null, // 下方算完后回填；manifest 关键字段本身入哈希
                coverage: coverage,
                excluded: allSkipped.map(function (s) {
                    return { db: s.db, store: s.store, id: String(s.id), reason: s.reason, bytes: s.bytes || 0 };
                }),
                notBackedUp: NOT_BACKED_UP_DBS,
                blindSpot: blindSpot ? {
                    count: Object.keys(blindSpot).length,
                    keys: Object.keys(blindSpot).sort(),
                    filteredSecretKeys: blindFilteredSecrets,
                    note: '双重账号隔离下不可见的单代存量原样收存；恢复不会自动应用，需命名空间收敛后处理'
                } : null
            };
            // manifest 关键字段（账号/complete/scope/coverage/blindSpot 清单
            // 及 __backup 顶层副本）作为 manifest 段一并入哈希，改任一处都会
            // 在导入校验时判 corrupt。密钥类键仍不入哈希（防猜测 oracle）。
            var backupWarnings = {
                databasesSkipped: dbWarnings.length,
                recordsSkipped: allSkipped.length,
                audioMetadataOnly: hasAudioMeta,
                missingMusicAudio: missingAudioIds.length,
                missingMusicMedia: missingMusicMedia.length,
                mediaPairingErrors: allMediaErrors.length,
                coverageUnknown: coverage.status !== 'scanned',
                blindSpotKeys: blindSpot ? Object.keys(blindSpot).length : 0,
                blindIndexedDB: coverage.blindIndexedDB,
                unscopedKeys: coverage.unscoped,
                checksumsUnavailable: false
            };
            var checksums = await buildChecksums(snap, dbData, blindSpot,
                manifestChecksumCore({
                    app: BACKUP_APP, schema: BACKUP_SCHEMA,
                    count: Object.keys(snap).length,
                    indexedDB: dbOverview, complete: backupComplete,
                    scope: scope || null,
                    moduleLabel: scope ? registry.get(scope).label : null,
                    sharedMedia: scope ? exportTargets.some(function(t) {
                        return t.db === 'maomao-assets' || t.db === 'maomao-media-store';
                    }) : null,
                    warnings: backupWarnings, manifest: manifest
                }));
            if (currentAccountId() !== exportAccountId) { toast('校验期间账号已切换，已取消导出'); return; }
            manifest.checksums = checksums;
            backupWarnings.checksumsUnavailable = !checksums;
            // 流式拼接 JSON —— 不一次性 JSON.stringify 整个大对象，避免峰值内存翻倍
            var headerObj = {
                __backup: {
                    app: BACKUP_APP,
                    schema: BACKUP_SCHEMA,
                    exportedAt: exportedAt,
                    count: Object.keys(snap).length,
                    indexedDB: dbOverview,
                    complete: backupComplete,
                    manifest: manifest,
                    warnings: backupWarnings,
                    ...(scope ? { scope: scope, moduleLabel: registry.get(scope).label,
                        sharedMedia: exportTargets.some(function(t) {
                            return t.db === 'maomao-assets' || t.db === 'maomao-media-store';
                        }) } : {})
                },
                data: snap
            };
            var headerStr = JSON.stringify(headerObj);   // 小对象，无大 Blob 字段
            // 把 header 结尾的 '}' 换成 ',\n"indexedDB":' ，拼上 indexedDB 段
            var bodyStr = headerStr.slice(0, -1) + ',"indexedDB":'
                + stringifyIndexedDB(dbData)
                + (blindSpot ? ',"blindSpot":' + JSON.stringify(blindSpot) : '')
                + '}';

            // 下载
            var d = new Date();
            function p2(n) { return n < 10 ? '0' + n : '' + n; }
            var name = 'phone-app-backup-' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate())
                + '-' + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds())
                + (scope ? '-' + scope : '')
                + (withSecrets ? '-with-secrets' : '') + '.json';
            var blob = new Blob([bodyStr], { type: 'application/json' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url;
            a.download = name;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(function () { URL.revokeObjectURL(url); }, 1500);

            // 组装 toast。覆盖未确认时不称「完整」；纯盲区救援导出单独明示。
            var rescueOnly = !Object.keys(snap).length && !dbTotal;
            var parts = [rescueOnly ? '已导出救援备份（无可见数据）'
                : !backupComplete ? '已导出部分备份（不完整）'
                : coverage.status !== 'scanned' ? '已导出备份（覆盖未确认）'
                : '已导出完整备份'];
            if (Object.keys(snap).length) parts.push('localStorage ' + Object.keys(snap).length + ' 项');
            if (dbTotal) parts.push('IndexedDB ' + dbTotal + ' 项');
            var msg = parts.join('、');
            if (scope) msg += '（' + registry.get(scope).label + '分类备份）';
            if (withSecrets) msg += '，含 API 密钥';
            if (dbWarnings.length) msg += '（' + dbWarnings.length + ' 个 IndexedDB 库未完整纳入备份）';
            if (allMediaErrors.length) msg += '（媒体完整性校验发现 '
                + allMediaErrors.length + ' 项问题，备份不完整）';
            if (hasAudioMeta) msg += '（本地音频元数据已包含，音频文件本身未打包）';
            if (missingAudioIds.length) msg += '（' + missingAudioIds.length
                + ' 首本地歌曲缺少可恢复音频，备份不完整且已禁止自动恢复）';
            if (missingMusicMedia.length) msg += '（' + missingMusicMedia.length
                + ' 项音乐封面/背景未包含原始图片，此备份不可自动恢复）';
            if (allSkipped.length) {
                msg += '（' + allSkipped.length + ' 项因体积超限或读取失败未包含'
                    + '：' + allSkipped.slice(0, 5).map(function (s) { return s.db + '.' + s.store + '::' + s.id; }).join('、')
                    + (allSkipped.length > 5 ? ' 等' : '') + '）';
            }
            if (blindSpot) {
                msg += '（检测到 ' + Object.keys(blindSpot).length
                    + ' 项当前账号下不可见的旧存量，已原样收进备份文件的 blindSpot 段，恢复时不会自动应用）';
            }
            if (scope && ((coverage.blindSingle || 0) > 0
                    || (coverage.blindIndexedDB || 0) > 0)) {
                msg += '（另检测到不可见旧存量：单代 ' + (coverage.blindSingle || 0)
                    + ' 项、单代 IndexedDB ' + (coverage.blindIndexedDB || 0)
                    + ' 个，分类备份不收存盲区，请另做全量备份）';
            }
            if (!scope && typeof coverage.blindIndexedDB === 'number'
                    && coverage.blindIndexedDB > 0) {
                msg += '（检测到 ' + coverage.blindIndexedDB
                    + ' 个当前账号下不可见的单代 IndexedDB 库，其内容未收进备份，'
                    + '此备份不完整，请保留本机数据勿清理）';
            }
            if(coverage.legacyBlindExcluded){
                msg += '（本次仅收存当前面具可见数据，旧单代存量未扫描且原样保留）';
            } else if (coverage.status === 'partial') {
                msg += '（IndexedDB 枚举失败，无法确认是否存在不可见的单代数据库）';
            } else if (coverage.status !== 'scanned') {
                msg += '（未能扫描存储命名空间，无法确认是否存在不可见的旧存量）';
            }
            // super_admin 的可见域就是无前缀键，已正常收进 snap，不在此提示。
            if (!scope && coverage.role !== 'super_admin'
                    && typeof coverage.unscoped === 'number' && coverage.unscoped > 0) {
                msg += '（另有 ' + coverage.unscoped
                    + ' 项无账号前缀的键/库未收进备份，可能是旧版遗留或系统键）';
            }
            if (!checksums) msg += '（当前环境无法生成校验和，导入时将无法验证文件完整性）';
            toast(msg);
        } catch (e) {
            toast('导出失败：' + ((e && e.message) || '未知错误'));
        }
    }

    /* 纯盲区救援备份：可见 data/IndexedDB 为空，内容只在 blindSpot 段，
     * 或仅记录了未收存的单代 IndexedDB 盘点。文件本身合法，但导入绝不能
     * 按普通恢复执行（空 data 会清空本机）；handleImportFile 识别后只
     * 明示保留文件，不触碰本机数据。 */
    function isRescueOnlyBackup(obj) {
        if (!obj || typeof obj !== 'object') return false;
        var meta = obj.__backup || {};
        if (meta.scope) return false;
        if (!obj.data || typeof obj.data !== 'object' || Object.keys(obj.data).length) return false;
        var idb = obj.indexedDB && typeof obj.indexedDB === 'object' ? obj.indexedDB : {};
        var hasRecords = Object.keys(idb).some(function (dbName) {
            var stores = idb[dbName] || {};
            return Object.keys(stores).some(function (sn) {
                return Array.isArray(stores[sn]) && stores[sn].length > 0;
            });
        });
        if (hasRecords) return false;
        var blindKeys = obj.blindSpot && typeof obj.blindSpot === 'object'
            ? Object.keys(obj.blindSpot).length : 0;
        var coverage = meta.manifest && meta.manifest.coverage;
        return blindKeys > 0 || !!(coverage
            && ((coverage.blindIndexedDB || 0) > 0 || (coverage.blindSingle || 0) > 0));
    }

    // 严格校验：结构 → 应用标识 → schema 版本 → data 段 → 核心键抽样
    function validateBackup(obj) {
        if (!obj || typeof obj !== 'object') return '文件不是有效的 JSON 对象';
        var meta = obj.__backup;
        if (!meta || typeof meta !== 'object') return '缺少 __backup 元信息，不是本应用的备份文件';
        if (meta.app !== BACKUP_APP) return '应用标识不符（' + meta.app + '），拒绝导入';
        if (typeof meta.schema !== 'number') return '备份缺少 schema 版本号，拒绝导入';
        if (meta.schema > BACKUP_SCHEMA) return '备份版本（schema ' + meta.schema + '）比当前应用更新，请先升级应用再导入';
        if (meta.schema < 1) return 'schema 版本号异常，拒绝导入';
        if (!obj.data || typeof obj.data !== 'object' || Array.isArray(obj.data)) return 'data 段缺失或格式错误';
        // Legacy archives may have stored credentials inside MCP URLs. Refuse
        // these whole imports before writes; existing device records stay intact.
        var mcpKeys=['maomao_mcp_connections_v1','external_tools_services'];
        for(var mi=0;mi<mcpKeys.length;mi++){
            if(!Object.prototype.hasOwnProperty.call(obj.data,mcpKeys[mi]))continue;
            try{
                var mr=typeof obj.data[mcpKeys[mi]]==='string'?JSON.parse(obj.data[mcpKeys[mi]]):obj.data[mcpKeys[mi]];
                if(!Array.isArray(mr))return '外部工具配置无法安全读取，拒绝导入';
                if(mr.some(function(row){if(!row||typeof row.url!=='string')return true;var url=new URL(row.url);return !!(url.username||url.password||url.hash||Array.from(url.searchParams.keys()).some(function(k){var n=String(k).replace(/[^a-z0-9]/gi,'').toLowerCase();return ['token','secret','password','credential','authorization','apikey','signature'].some(function(m){return n.indexOf(m)!==-1;})||['auth','authentication','authkey','clientkey'].indexOf(n)!==-1;}));}))return '外部工具地址含敏感参数，请先修复来源备份再导入';
            }catch(_){return '外部工具配置无法安全读取，拒绝导入';}
        }
        var scope = meta.scope || '';
        var registry = typeof backupRegistry === 'function' ? backupRegistry() : null;
        if (scope && (!registry || !registry.get(scope)))
            return '备份模块无法识别，请更新应用';
        if (scope && Object.keys(obj.data).some(function(k) {
            return !registry.belongsTo(scope,k) || neverBackupKey(k) ||
                SECRET_KEYS.indexOf(k) >= 0;
        })) return '分类备份含不属于该模块的键或敏感凭据，拒绝导入';
        var hasIdb = obj.indexedDB && typeof obj.indexedDB === 'object' &&
            Object.keys(obj.indexedDB).length > 0;
        if (!Object.keys(obj.data).length && !(scope && hasIdb)
                && !isRescueOnlyBackup(obj))
            return '备份内容为空';
        var looksLikeOurs = Object.keys(obj.data).some(function (k) {
            return CORE_HINTS.some(function (h) { return k.indexOf(h) === 0; });
        });
        if (!scope && !looksLikeOurs && !isRescueOnlyBackup(obj))
            return '文件中找不到任何本应用核心数据，疑似选错了文件';
        if (scope && hasIdb) {
            var allowed = backupTargets(scope).map(function(t) { return t.db; });
            if (Object.keys(obj.indexedDB).some(function(name) { return allowed.indexOf(name) < 0; }))
                return '分类备份含不属于该模块的媒体库，拒绝导入';
        }
        return '';
    }

    // 清空后整份写入；逐键 try/catch，任一键失败即视为整体失败
    function restore(snap) {
        if(Object.keys(snap).some(maskControlKey))return false;
        // A guarded or quota-affected storage implementation can fail to
        // clear without throwing. Do not write a replacement over that state.
        try {
            localStorage.clear();
            if (Object.keys(localStorage).some(function(k) { return !Object.prototype.hasOwnProperty.call(snap,k); })) return false;
        } catch (e) { return false; }
        var failed = false;
        Object.keys(snap).forEach(function (k) {
            try { localStorage.setItem(k, String(snap[k])); if (localStorage.getItem(k) !== String(snap[k])) failed = true; }
            catch (e) { failed = true; }
        });
        return !failed;
    }

    // Scoped restore changes ONLY the chosen module's keys, not every app key.
    // IDB references are restored in non-destructive merge mode separately.
    function restoreScoped(snap, scope) {
        var registry = backupRegistry();
        if (!registry || !registry.get(scope) || Object.keys(snap).some(maskControlKey)) return false;
        var failed = false;
        Object.keys(localStorage).forEach(function(k) {
            if (!registry.belongsTo(scope,k) || neverBackupKey(k) ||
                SECRET_KEYS.indexOf(k) >= 0) return;
            if (PRESERVE_ON_MISSING_KEYS.indexOf(k) >= 0 || /^maomao_reader_/.test(k)) return;
            if (Object.prototype.hasOwnProperty.call(snap,k)) return;
            try { localStorage.removeItem(k); if (localStorage.getItem(k) !== null) failed = true; } catch(e) { failed = true; }
        });
        Object.keys(snap).forEach(function(k) {
            if (!registry.belongsTo(scope,k) || neverBackupKey(k) ||
                SECRET_KEYS.indexOf(k) >= 0) { failed = true; return; }
            try {
                localStorage.setItem(k,String(snap[k]));
                if (localStorage.getItem(k) !== String(snap[k])) failed = true;
            } catch(e) { failed = true; }
        });
        return !failed;
    }

    // 校验当前 localStorage 与快照是否一致。返回结构化结果，不要只给 boolean。
    // 用法：rollback = restore(snapshot) 之后调用 verifyRestore(snapshot)
    // 判定依据：snapshot 的每个 key 都存在，且值严格相等。
    function verifyRestore(snap) {
        var snapKeys = Object.keys(snap);
        var curKeys = [], readFailed = false;
        try { curKeys = Object.keys(localStorage); } catch (e) { readFailed = true; }
        var missingKeys = [];   // 快照里有但实际没有的
        var mismatchedKeys = []; // 快照里有、实际也有、但值不等的
        snapKeys.forEach(function (k) {
            if (curKeys.indexOf(k) === -1) { missingKeys.push(k); return; }
            try {
                var curVal = localStorage.getItem(k);
                if (curVal !== snap[k]) mismatchedKeys.push(k);
            } catch (e) { mismatchedKeys.push(k); }
        });
        var extraKeys = curKeys.filter(function(k){return !Object.prototype.hasOwnProperty.call(snap,k);});
        return {
            ok: !readFailed && missingKeys.length === 0 && mismatchedKeys.length === 0 && extraKeys.length === 0,
            unexpected: extraKeys,
            total: snapKeys.length,
            matched: snapKeys.length - missingKeys.length - mismatchedKeys.length,
            missing: missingKeys,
            mismatched: mismatchedKeys
        };
    }

    /* ===== 恢复点 IndexedDB（本机临时安全网） =====
     * 导入前把 localStorage 快照写入这个独立 DB，写完立即读回并校验。
     * - DB 名：maomao-restore-point（全新 DB，不碰三个已有库的 version，
     *   也不进 IDB_TARGETS，不会被整机备份导出）
     * - 单 store restores，keyPath 'role'；每次写 pre-import 都会覆盖上一份，
     *   天然只留最近一份
     * - localStorage.clear() 炸不到它（跨 Storage API）
     */
    var RP_DB_NAME = 'maomao-restore-point';
    var RP_DB_VERSION = 1;
    var RP_STORE_NAME = 'restores';
    var RP_ROLE_PRE = 'pre-import';

    function rpOpen() {
        return new Promise(function (resolve, reject) {
            if (!('indexedDB' in window)) { reject(new Error('IndexedDB unavailable')); return; }
            var req;
            try { req = indexedDB.open(RP_DB_NAME, RP_DB_VERSION); } catch (e) { reject(e); return; }
            req.onupgradeneeded = function () {
                var db = req.result;
                if (!db.objectStoreNames.contains(RP_STORE_NAME)) {
                    db.createObjectStore(RP_STORE_NAME, { keyPath: 'role' });
                }
            };
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { reject(req.error || new Error('Cannot open restore-point DB')); };
            req.onblocked = function () { reject(new Error('Restore-point DB blocked')); };
        });
    }
    function rpWriteSnapshot(snap, role) {
        return rpOpen().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(RP_STORE_NAME, 'readwrite');
                tx.objectStore(RP_STORE_NAME).put({ role: role, snap: snap, createdAt: Date.now() });
                tx.oncomplete = function () { resolve(); };
                tx.onerror = function () { reject(tx.error || new Error('Restore-point write failed')); };
                tx.onabort = function () { reject(tx.error || new Error('Restore-point write aborted')); };
            });
        });
    }
    function rpReadSnapshot(role) {
        return rpOpen().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(RP_STORE_NAME, 'readonly');
                var req = tx.objectStore(RP_STORE_NAME).get(role);
                req.onsuccess = function () { resolve(req.result || null); };
                req.onerror = function () { reject(req.error); };
            });
        });
    }
    function rpDeleteRole(role) {
        return rpOpen().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(RP_STORE_NAME, 'readwrite');
                tx.objectStore(RP_STORE_NAME).delete(role);
                tx.oncomplete = function () { resolve(); };
                tx.onerror = function () { reject(tx.error); };
            });
        }).catch(function () {});  // 恢复点删不掉不应该阻断主流程
    }

    /* ===== IndexedDB 工具函数 =====
     * 全部独立于各业务模块，直接用原生 indexedDB API。
     * DB 不存在 → 静默返回空 / 跳过，不 throw。
     * DB 存在但目标 store 不存在 → 静默返回空数组，不 throw。
     */

    // 打开指定 IndexedDB。version 低于现有版本也能正常打开（upgrade 不会触发）。
    // 若 DB 不存在，onupgradeneeded 里按 storeDefs 创建 store（含 keyPath）。
    function idbOpen(dbName, version, storeDefs) {
        return new Promise(function (resolve, reject) {
            if (!('indexedDB' in window)) { reject(new Error('IndexedDB unavailable')); return; }
            var req;
            try { req = indexedDB.open(dbName, version); } catch (e) { reject(e); return; }
            req.onupgradeneeded = function () {
                var db = req.result;
                storeDefs.forEach(function (def) {
                    var existing=db.objectStoreNames.contains(def.store), store;
                    if (!existing) {
                        var opts = def.keyPath ? { keyPath: def.keyPath } : undefined;
                        store=db.createObjectStore(def.store, opts);
                    } else if (def.indexes && def.indexes.length) {
                        store=req.transaction.objectStore(def.store);
                    }
                    // Export/restore can be the first creator of a mask's
                    // media database; use the same schema as MediaRepository.
                    (def.indexes || []).forEach(function(index) {
                        if(!existing || !store.indexNames.contains(index[0]))
                            store.createIndex(index[0],index[1],{unique:false});
                    });
                });
            };
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { reject(req.error || new Error('Cannot open ' + dbName)); };
            req.onblocked = function () { reject(new Error(dbName + ' is blocked')); };
        });
    }

    // 从单个 object store 逐条读取 + 独立事务，按需处理 excludeFields（剔除）或
    // blobFields（Blob → base64 字符串写回同字段）。
    // 返回 Promise<{ records: Array, skipped: Array<{ id, reason, bytes }> }>
    //
    // 为什么先 getAllKeys 再逐条 get？为什么每条一个独立事务？
    // IndexedDB 只读事务在没有新请求排队时会自动 commit；一旦 commit，游标即失效。
    // 之前在 cursor.onsuccess 里 await blobToBase64（FileReader 异步，不占 IDB 事务），
    // await 期间事务没有新请求 → 自动 commit → cursor.continue() 要么抛 TransactionInactiveError，
    // 要么静默不再产生 onsuccess。后果是第一条处理完遍历就断，store 里其余记录**静默丢失**。
    // 修复方案：两阶段——
    //   阶段 A：一个短事务 getAllKeys（只拿主键，几乎不占内存），随即 commit。
    //   阶段 B：逐条循环，每条开**新的短事务** get(key)；拿到 value 后事务随即结束；
    //           在事务外做体积检查 → await blobToBase64 → 推入 records。
    // 这样不存在"await 期间事务失效"的问题，因为 await 开始时事务就已经结束了。
    // 任意时刻内存里只有 1 条 Blob + 它的 base64 字符串 + 已暂存元数据。
    //
    // 体积控制（阶段 B 逐条实时累计，总量触顶后后续记录直接跳过）：
    //   1. 单条 blob 字段 > blobMaxBytes → 整条跳过，不做 blobToBase64
    //   2. store 已接受总量 + 这条 > blobStoreMaxBytes → 整条跳过
    //   3. Blob 转 base64 失败 → 整条跳过
    //
    // out-of-line key（keyPath=null）：推入 records 保持 { __key: rawKey, __value: inner }。
    // inline key：cursor.value 自带主键字段，直接推入 inner。
    function validCouplePortrait(record,owner) {
        if (!owner || !record || typeof record.__value !== 'string' ||
            record.__value.length > 546160 || !/^data:image\/jpeg;base64,[a-z0-9+/=]+$/i.test(record.__value)) return false;
        if (record.__key === owner) return true;
        try {
            var key=JSON.parse(record.__key);
            return Array.isArray(key) && key.length===3 && key[0]===owner && key[1]==='partner' &&
                typeof key[2]==='string' && !!key[2] && JSON.stringify(key)===record.__key;
        } catch (_) { return false; }
    }
    function dumpStore(db, storeDef) {
        var packageFontHashes = arguments[2] && arguments[2].packageFontHashes;
        var internalRestorePoint = arguments[2] && arguments[2].includeEmptyStores === true;
        var blobFields = storeDef.blobFields || [];
        var excludeFields = storeDef.excludeFields || [];
        var blobMax = storeDef.blobMaxBytes || Infinity;
        var blobStoreMax = storeDef.blobStoreMaxBytes || Infinity;

        if (!db.objectStoreNames.contains(storeDef.store)) {
            return Promise.resolve({ records: [], skipped: [] });
        }

        // ---- 阶段 A：拿主键列表 ----
        function getAllKeys() {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(storeDef.store, 'readonly');
                var store = tx.objectStore(storeDef.store);
                var req = store.getAllKeys();
                req.onerror = function () { reject(req.error || new Error('getAllKeys failed')); };
                req.onsuccess = function () { resolve(req.result || []); };
            });
        }

        // 阶段 B：单条 get（独立事务）
        function getOne(key) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(storeDef.store, 'readonly');
                var store = tx.objectStore(storeDef.store);
                var req = store.get(key);
                req.onerror = function () { reject(req.error || new Error('get(' + key + ') failed')); };
                req.onsuccess = function () { resolve(req.result); };
            });
        }

        return getAllKeys().then(async function (keys) {
            var records = [];
            var skipped = [];
            var totalBlob = 0;  // 已接受的 Blob 总量
            var idx = 0;

            for (var i = 0; i < keys.length; i++) {
                var rawKey = keys[i];
                if (packageFontHashes && storeDef.store === 'fonts' &&
                    !Object.prototype.hasOwnProperty.call(packageFontHashes, rawKey)) continue;
                var rawValue = null;
                try {
                    rawValue = await getOne(rawKey);
                } catch (e) {
                    skipped.push({
                        id: String(rawKey),
                        reason: '读取失败: ' + e.message,
                        bytes: 0
                    });
                    idx++;
                    continue;
                }
                if (rawValue === undefined) {
                    skipped.push({ id: String(rawKey), reason: '记录在读取期间消失或无法序列化', bytes: 0 });
                    idx++;
                    continue;
                }

                if(storeDef.couplePortrait && !validCouplePortrait({__key:rawKey,__value:rawValue},currentAccountId())){
                    throw Error('情侣照片内容或账号归属异常，未导出');
                }
                // id 标识（用于 skipped 报告）
                var idForReport;
                if (rawValue != null && rawValue.id != null) idForReport = rawValue.id;       // inline keyPath 的 id 字段
                else idForReport = rawKey != null ? String(rawKey) : '#' + idx;

                // DATA-003：禁止将缺少音频二进制的记录当成可恢复歌曲。
                if (storeDef.store === 'audio' && blobFields.indexOf('blob') !== -1
                        && !(rawValue && rawValue.blob instanceof Blob)) {
                    skipped.push({ id: idForReport, reason: '音频原文件不存在', bytes: 0 });
                    idx++;
                    continue;
                }

                // A narrow compatible Theme Studio image record uses real binary bytes if native
                // WebKit Blob preparation fails. Export through the existing Blob caps and format.
                if (storeDef.store === 'blobs' && rawValue && (rawValue.blobStorage === 'bytes-v1'||rawValue.blobStorage==='live-video-bytes-v1')) {
                    if (!(rawValue.blob instanceof ArrayBuffer) || !rawValue.blob.byteLength ||
                        !(rawValue.blobStorage==='live-video-bytes-v1'?(/^video\/(mp4|quicktime)$/.test(rawValue.mimeType||'')&&chatLiveVideoHeader(new Uint8Array(rawValue.blob))):/^image\/(png|jpeg|webp|gif)$/.test(rawValue.mimeType || ''))) {
                        skipped.push({id:idForReport,reason:'兼容图片二进制损坏',bytes:0});idx++;continue;
                    }
                    rawValue=Object.assign({},rawValue,{blob:new Blob([rawValue.blob],{type:rawValue.mimeType})});
                }

                if (storeDef.store === 'fonts' && blobFields.indexOf('bytes') !== -1) {
                    try {
                        if (!rawValue || rawValue.binaryStorage !== 'bytes-v1' ||
                            !(rawValue.bytes instanceof ArrayBuffer) ||
                            !packageFontMetaValid(rawValue) || !packageFontRefsValid(rawValue.refs) ||
                            !packageFontRecordKeys(rawValue, false) ||
                            rawValue.bytes.byteLength !== rawValue.byteLength ||
                            (!internalRestorePoint && (
                                !packageFontHeaderValid(new Uint8Array(rawValue.bytes), rawValue.format) ||
                                await packageFontSha(new Uint8Array(rawValue.bytes)) !== rawValue.sha256))) {
                            throw new Error('作品字体字节、长度、SHA 或引用无效');
                        }
                        rawValue = Object.assign({}, rawValue, {
                            bytes: new Blob([new Uint8Array(rawValue.bytes)], { type: packageFontMime(rawValue.format) })
                        });
                    } catch (e) {
                        skipped.push({ id: idForReport, reason: '作品字体附件损坏：' + e.message, bytes: 0 });
                        idx++; continue;
                    }
                }

                if (storeDef.store === 'reader_fonts' && blobFields.indexOf('bytes') !== -1) {
                    try {
                        if (!readerFontRowValid(rawValue) || !(rawValue.bytes instanceof ArrayBuffer) ||
                            rawValue.bytes.byteLength!==rawValue.byteLength ||
                            !packageFontHeaderValid(new Uint8Array(rawValue.bytes),rawValue.format,true)) throw Error('阅读字体字节无效');
                        rawValue=Object.assign({},rawValue,{bytes:new Blob([rawValue.bytes],{type:activeFontMime(rawValue.format)})});
                    } catch(e) {
                        skipped.push({id:idForReport,reason:'阅读字体无效：'+e.message,bytes:0});idx++;continue;
                    }
                }
                // WPE 下新字体预设使用字节存储，旧 Blob/URL 预设维持原有格式。
                if (storeDef.store === 'presets' && rawValue && rawValue.binaryStorage === 'bytes-v1' &&
                    blobFields.indexOf('bytes') !== -1) {
                    try {
                        if (!activeByteFontMeta(rawValue) || !(rawValue.bytes instanceof ArrayBuffer) ||
                            rawValue.bytes.byteLength !== rawValue.byteLength)
                            throw new Error('字体预设二进制结构无效');
                        var fontBytes = new Uint8Array(rawValue.bytes);
                        var fontSha = await packageFontSha(fontBytes);
                        if (!internalRestorePoint && (!packageFontHeaderValid(fontBytes, rawValue.format, !rawValue.themePackageSha) ||
                            (rawValue.themePackageSha && rawValue.themePackageSha !== fontSha)))
                            throw new Error('字体预设文件格式或 SHA 无效');
                        rawValue = Object.assign({}, rawValue, {
                            __blobSha_bytes: fontSha, bytes: new Blob([fontBytes], { type: rawValue.mimeType })
                        });
                    } catch (e) {
                        skipped.push({ id:idForReport, reason:'字体预设附件损坏：' + e.message, bytes:0 });
                        idx++; continue;
                    }
                }
                // ---- 体积检查（拿到 value 后立即判断；blob 还没做转换） ----
                var skipThis = false;
                var skipReason = '';
                var skipBytes = 0;

                if (blobFields.length) {
                    // 单条上限
                    for (var f = 0; f < blobFields.length; f++) {
                        var v = rawValue && rawValue[blobFields[f]];
                        if (!(v instanceof Blob)) continue;
                        var bytes = v.size || 0;
                        if (bytes > blobMax) {
                            skipThis = true;
                            skipReason = '单条 ' + blobFields[f] + ' 超过 ' + blobMax + ' 字节上限';
                            skipBytes = bytes;
                            break;
                        }
                    }
                    // store 总量
                    if (!skipThis) {
                        var thisBlobTotal = 0;
                        for (var f2 = 0; f2 < blobFields.length; f2++) {
                            var v2 = rawValue && rawValue[blobFields[f2]];
                            if (v2 instanceof Blob) thisBlobTotal += (v2.size || 0);
                        }
                        if (totalBlob + thisBlobTotal > blobStoreMax) {
                            skipThis = true;
                            skipReason = 'store 总 Blob 体积超过 ' + blobStoreMax + ' 字节上限';
                            skipBytes = thisBlobTotal;
                        } else {
                            totalBlob += thisBlobTotal;
                        }
                    }
                }

                if (skipThis) {
                    skipped.push({ id: idForReport, reason: skipReason, bytes: skipBytes });
                    idx++;
                    continue;  // 不做 blobToBase64，省时间也省内存
                }

                // ---- 处理这条记录（此时 getOne 事务早已 commit，Blob 持有在 JS 变量里安全） ----
                try {
                    var inner = rawValue;

                    // excludeFields
                    if (excludeFields.length && inner) {
                        var copy = {};
                        Object.keys(inner).forEach(function (k2) {
                            if (excludeFields.indexOf(k2) === -1) copy[k2] = inner[k2];
                        });
                        inner = copy;
                    }

                    // blobFields：Blob → base64（在事务外做，彻底没有事务失效风险）
                    // 同时把 Blob 的 MIME 类型写入伴生字段 __blobMime_<fieldName>，
                    // 恢复时凭此重建正确 MIME；若记录已有同名伴生字段则不覆盖（向前兼容）。
                    if (blobFields.length && inner) {
                        for (var j = 0; j < blobFields.length; j++) {
                            var bv = inner[blobFields[j]];
                            if (bv instanceof Blob) {
                                var mimeKey = '__blobMime_' + blobFields[j];
                                if (!inner[mimeKey]) inner[mimeKey] = bv.type || 'application/octet-stream';
                                inner[blobFields[j]] = await blobToBase64(bv);
                            }
                        }
                    }

                    // 推入结果数组：keyPath 决定 __key 包装
                    if (storeDef.keyPath) {
                        records.push(inner);
                    } else {
                        records.push({ __key: rawKey, __value: inner });
                    }
                } catch (e) {
                    skipped.push({ id: idForReport, reason: '处理失败: ' + e.message, bytes: 0 });
                }

                idx++;
            }

            return { records: records, skipped: skipped };
        });
    }

    // dump 一个 DB：打开 → 逐 store dump → 关闭。
    // 任一环节失败都 catch，返回 null 表示"整个 DB 跳过"，由上层决定是否提示。
    // 成功返回 { data: { <storeName>: [records...] }, skipped: [ { store, id, reason, bytes } ] }
    //
    // atomicExport 选项（仅对 maomao-assets 启用）：
    //   若该库的任何 store 有条目被跳过（如 Blob 超限），整个库从备份包中排除，
    //   返回 { data: null, skipped: [...], atomicExportFailed: true }。
    //   原因：媒体 assets/refs 依赖 blobs 的实际内容，部分缺失会导致恢复后不一致。
    //
    // clearOnRestore 选项：空 store 仍写入 out[store] = []，
    //   使恢复时能执行 clear() 清空目标 store，而非因空数组被跳过。
    function dumpDatabase(dbName, version, storeDefs) {
        var options = arguments[3] || {};
        var includeEmptyStores = options.includeEmptyStores === true;
        var db = null;
        var targetDef = null;
        // 已登记的扩展数据库和内置数据库使用同样的导出语义。
        var allTargets = typeof backupTargets === 'function' ? backupTargets() : IDB_TARGETS;
        for (var t = 0; t < allTargets.length; t++) {
            if (allTargets[t].db === dbName) { targetDef = allTargets[t]; break; }
        }
        var atomicExport = targetDef && targetDef.atomicExport;
        var clearOnRestore = targetDef && targetDef.clearOnRestore;

        // 用完整物理库定义初始化空库；分类只限制下方实际读写的 store。
        return idbOpen(dbName, version, targetDef ? targetDef.stores : storeDefs).then(function (_db) {
            db = _db;
            var defs = storeDefs.slice();
            var out = {};
            var skippedAll = [];
            var i = 0;
            function next() {
                if (i >= defs.length) { db.close(); return { data: out, skipped: skippedAll }; }
                var def = defs[i++];
                return dumpStore(db, def, options).then(function (res) {
                    // clearOnRestore: 空 store 也写入 []，使恢复时能执行 clear()
                    if (res.records.length || clearOnRestore || includeEmptyStores)
                        out[def.store] = res.records;
                    res.skipped.forEach(function (s) {
                        skippedAll.push({ store: def.store, id: s.id, reason: s.reason, bytes: s.bytes });
                    });
                    return next();
                });
            }
            return next();
        }).then(function (result) {
            if (!result) return null; // catch 分支已处理
            // atomicExport: 任何 store 有跳过 → 整库排除
            if (atomicExport && result.skipped && result.skipped.length) {
                if (db) { try { db.close(); } catch (e) {} }
                return { data: null, skipped: result.skipped, atomicExportFailed: true };
            }
            return result;
        }).catch(function () {
            if (db) { try { db.close(); } catch (e) {} }
            return null;
        });
    }

    // 恢复单个 store：独立事务，先 clear 再批量 put。
    // 兼容两种记录形态：
    //   { __key, __value } → out-of-line key（put 时显式传第二参）
    //   其他 → inline key，主键字段在 value 内，直接 put(record)
    // blobFields：备份里 blob 字段被存成了 base64 字符串 → 恢复时解码回 Blob 实例；
    //   base64 非法导致解码失败 → 整条跳过，不计入成功数。
    // 记录损坏（缺少必要字段）时静默跳过，不 throw。
    // 返回 Promise<{ written: number, skipped: number }>：实际写进 DB 的条数 / 跳过的条数。
    // clearOnRestore: 空数组时也执行 clear()，确保恢复后 store 与备份状态完全一致。
    function restoreStore(db, storeDef, records, clearOnRestore) {
        var mergeOnly = arguments[4] === true;
        // strict：导入正式数据时使用。任一条记录无效就 abort 整个事务，
        // 让 clear() 和已排队的 put() 一起回滚，绝不留下"清空后只写了一半"的库。
        var strict = arguments[5] === true;
        var blobFields = storeDef.blobFields || [];
        return new Promise(function (resolve, reject) {
            // 无 clearOnRestore 且记录为空 → 跳过（原有行为，不影响非媒体库）
            if (!Array.isArray(records) || (!records.length && (!clearOnRestore || mergeOnly))) {
                resolve({ written: 0, skipped: 0 });
                return;
            }
            if(storeDef.couplePortrait && !records.every(function(row){return validCouplePortrait(row,currentAccountId());})){
                reject(Error('情侣照片内容或账号归属异常，未恢复'));return;
            }
            var storeName = storeDef.store;
            var tx = db.transaction(storeName, 'readwrite');
            var store = tx.objectStore(storeName);
            if (!mergeOnly) store.clear();
            // 空数组 + clearOnRestore：只执行 clear()，不 put 任何记录
            if (!records.length) {
                tx.oncomplete = function () { resolve({ written: 0, skipped: 0 }); };
                tx.onerror = function () { reject(tx.error || new Error('Store clear failed')); };
                tx.onabort = function () { reject(tx.error || new Error('Store clear aborted')); };
                return;
            }
            var written = 0;
            var skipped = 0;
            var invalidRecord = '';
            for (var i = 0; i < records.length; i++) {
                var rec = records[i];
                try {
                    var value, key;
                    if (rec && Object.prototype.hasOwnProperty.call(rec, '__key')
                            && Object.prototype.hasOwnProperty.call(rec, '__value')) {
                        value = rec.__value;
                        key = rec.__key;
                    } else if (rec && typeof rec === 'object') {
                        value = rec;
                        key = undefined;
                    } else {
                        if (strict) { invalidRecord = '第 ' + i + ' 条不是有效记录'; break; }
                        skipped++;
                        continue;
                    }
                    // blobFields 反向解码：base64 字符串 → Blob 实例；解码失败整条跳过。
                    // MIME 优先读伴生字段 __blobMime_<fieldName>（导出时写入），
                    // 无伴生字段时 fallback 到 value.format（字体预设兼容），
                    // 两者都没有才用 application/octet-stream。
                    // 只有需要解码时才浅拷贝，避免把调用方传入的备份记录原地改写成 Blob。
                    var skipRecord = false;
                    var needsCopy = false;
                    if (value && typeof value === 'object' && blobFields.length) {
                        for (var c = 0; c < blobFields.length; c++) {
                            if (typeof value[blobFields[c]] === 'string') { needsCopy = true; break; }
                        }
                        if (needsCopy) value = Object.assign({}, value);
                    }
                    if (value && typeof value === 'object' && blobFields.length) {
                        for (var j = 0; j < blobFields.length; j++) {
                            var f = blobFields[j];
                            var v = value[f];
                            if (v && typeof v === 'string') {
                                try {
                                    var mimeKey = '__blobMime_' + f;
                                    var mime = value[mimeKey] || value.format || 'application/octet-stream';
                                    if (storeName === 'blobs' && f === 'blob' && value.blobStorage === 'bytes-v1') {
                                        if (!/^image\/(png|jpeg|webp|gif)$/.test(mime) || (value.mimeType && value.mimeType!==mime)) throw new Error('invalid compatible image MIME');
                                        value.mimeType=mime;value[f]=base64ToBytes(v).buffer;
                                    } else if(storeName==='blobs'&&f==='blob'&&value.blobStorage==='live-video-bytes-v1'){
                                        if(!/^video\/(mp4|quicktime)$/.test(mime)||value.mimeType!==mime||!chatLiveVideoHeader(base64ToBytes(v)))throw Error('invalid live photo video');
                                        value[f]=base64ToBytes(v).buffer;
                                    } else if (storeName === 'fonts' && f === 'bytes') {
                                        if (value.binaryStorage !== 'bytes-v1' || !packageFontMetaValid(value) ||
                                            mime !== packageFontMime(value.format) ||
                                            !packageFontRefsValid(value.refs) ||
                                            base64DecodedLength(v) !== value.byteLength)
                                            throw new Error('invalid theme package font');
                                        value[f] = base64ToBytes(v).buffer;
                                    } else if (storeName === 'reader_fonts' && f === 'bytes') {
                                        if(!readerFontRowValid(value)||mime!==activeFontMime(value.format)||base64DecodedLength(v)!==value.byteLength)throw Error('invalid reader font');
                                        var readerBytes=base64ToBytes(v);
                                        if(!packageFontHeaderValid(readerBytes,value.format,true))throw Error('invalid reader font signature');
                                        value[f]=readerBytes.buffer;
                                    } else if (storeName === 'presets' && f === 'bytes') {
                                        if (!activeByteFontEncoded(value) || mime !== value.mimeType)
                                            throw new Error('invalid byte-backed active font');
                                        value[f] = base64ToBytes(v).buffer;
                                        delete value.__blobSha_bytes;
                                    } else value[f] = base64ToBlob(v, mime);
                                    // 清理伴生字段，不写进 IndexedDB
                                    delete value[mimeKey];
                                } catch (e) {
                                    if (strict) { invalidRecord = '第 ' + i + ' 条记录 ' + f + ' 解码失败'; break; }
                                    skipRecord = true;
                                    break;
                                }
                            }
                            // 已经是 Blob 实例或 null/undefined → 不动
                        }
                        if (invalidRecord) break;
                        if (skipRecord) { skipped++; continue; }
                    }
                    if (key !== undefined) store.put(value, key);
                    else store.put(value);
                    written++;
                } catch (e) {
                    if (strict) { invalidRecord = '第 ' + i + ' 条写入失败：' + ((e && e.message) || '未知错误'); break; }
                    skipped++;
                }
            }
            if (invalidRecord) {
                try { tx.abort(); } catch (e) {}
                reject(new Error('记录无效，已回滚整个 store：' + invalidRecord));
                return;
            }
            tx.oncomplete = function () { resolve({ written: written, skipped: skipped }); };
            tx.onerror = function () { reject(tx.error || new Error('Store write failed')); };
            tx.onabort = function () { reject(tx.error || new Error('Store write aborted')); };
        });
    }

    // 恢复一个 DB：顺序处理备份里有的 store，一个 store 一个事务。
    // 备份里有我们没登记的 store（兼容性/未来字段）→ 静默跳过。
    // 返回 Promise<{ written: number, skipped: number, dbRestored: boolean }>
    function restoreDatabase(dbName, version, storeDefs, incomingDb) {
        var mergeOnly = arguments[4] === true;
        var strict = arguments[5] === true;
        if (!incomingDb || typeof incomingDb !== 'object') return Promise.resolve({ written: 0, skipped: 0, dbRestored: true });
        var db = null;
        // committedStores：本库内已经成功提交事务的 store 列表。
        // 单库失败时，只有这些 store 的数据被备份覆盖，需要按恢复点回滚；
        // 失败的 store 自身事务已 abort、数据不变，无需回滚。
        var committedStores = [];
        // 已登记的扩展数据库和内置数据库使用同样的恢复语义。
        var targetDef = null;
        var allTargets = typeof backupTargets === 'function' ? backupTargets() : IDB_TARGETS;
        for (var t = 0; t < allTargets.length; t++) {
            if (allTargets[t].db === dbName) { targetDef = allTargets[t]; break; }
        }
        var clearOnRestore = targetDef && targetDef.clearOnRestore;
        // 作品目录是单一键，分类恢复也替换整份目录；附件 refs 必须同步替换。
        if (targetDef && targetDef.replaceOnScopedRestore) mergeOnly = false;
        // 用完整物理库定义初始化空库；分类只限制下方实际读写的 store。
        return idbOpen(dbName, version, targetDef ? targetDef.stores : storeDefs).then(function (_db) {
            db = _db;
            var storeMap = {};
            storeDefs.forEach(function (d) { storeMap[d.store] = d; });
            var storeNames = Object.keys(incomingDb);
            var i = 0, totalWritten = 0, totalSkipped = 0;
            function next() {
                if (i >= storeNames.length) { db.close(); return { written: totalWritten, skipped: totalSkipped, dbRestored: true }; }
                var sn = storeNames[i++];
                var def = storeMap[sn];
                if (!def) return next();
                var records = incomingDb[sn];
                // clearOnRestore: 空数组也调用 restoreStore（会执行 clear()），确保恢复状态与备份一致
                if (!Array.isArray(records) ||
                    (!records.length && (!clearOnRestore || mergeOnly))) return next();
                return restoreStore(db, def, records, clearOnRestore, mergeOnly, strict).then(function (res) {
                    totalWritten += res.written;
                    totalSkipped += res.skipped;
                    committedStores.push(sn);
                    return next();
                });
            }
            return next();
        }).catch(function (e) {
            if (db) { try { db.close(); } catch (e2) {} }
            // 把已提交的 store 列表随错误上抛，供上层只回滚真正被覆盖的部分。
            if (e && typeof e === 'object') e.__committedStores = committedStores.slice();
            throw e;
        });
    }

    // 导入兜底：备份文件通常不含 API 密钥（见 SECRET_KEYS），而 restore() 会先 clear()。
    // 若不保留本机现有凭据，用户导入一份别人分享的备份就会静默丢掉自己的 API 配置。
    // 规则：备份里带了凭据 → 以备份为准；没带 → 保留本机现有值。
    //
    // 注意：旧实现依赖 restore() 之后再去 localStorage.getItem，但 restore() 先
    // localStorage.clear()，所以永远读不到旧值，保留分支事实上是死代码。
    // 修复：由调用方在 clear 之前把完整内存快照 beforeSnap 传进来，从快照里取。
    // 导入兜底：备份文件通常不含 API 密钥（见 SECRET_KEYS），而 restore() 会先 clear()。
    // 若不保留本机现有凭据，用户导入一份别人分享的备份就会静默丢掉自己的 API 配置。
    //
    // 三条规则（全部不计数为"失败"，只有 setItem 抛异常才算）：
    //   1. 备份里自带该键 → 跳过（备份值优先，不覆盖）
    //   2. 本机快照里没有该键 → 跳过（本来就没东西可保留）
    //   3. 快照里有 + 备份里没有 → 应保留；setItem 抛异常才算失败
    //
    // 返回结构化结果，让调用方区分"正常跳过"和"写回失败"：
    //   { shouldKeep: number, written: number, failed: number, failedKeys: [key...] }
    function carryOverSecrets(incoming, beforeSnap) {
        var result = { shouldKeep: 0, written: 0, failed: 0, failedKeys: [] };
        SECRET_KEYS.forEach(function (k) {
            if (Object.prototype.hasOwnProperty.call(incoming, k)) return;  // 规则 1：备份自带，跳过
            if (!beforeSnap || !Object.prototype.hasOwnProperty.call(beforeSnap, k)) return;  // 规则 2：快照没有，跳过
            var cur = beforeSnap[k];
            if (cur == null) return;  // 值本身就是 null/undefined，跳过，不算失败
            result.shouldKeep++;
            try {
                localStorage.setItem(k, cur);
                result.written++;
            } catch (e) {
                result.failed++;
                result.failedKeys.push(k);
            }
        });
        return result;
    }

    // 将旧版备份缺失的可选偏好并入同一次受恢复点保护的写入。
    // 不修改传入备份或恢复点；显式备份值优先，缺键才保留本机值。
    function readingTokenOwner(token){
        try{
            var parsed=JSON.parse(token);
            if(!Array.isArray(parsed)||typeof parsed[0]!=='string'||!parsed[0])return '';
            if(parsed[1]&&parsed[1].accountId&&parsed[1].accountId!==parsed[0])return '';
            return parsed[0];
        }catch(e){return '';}
    }
    function readingBackupKeyOwner(key){
        var m=String(key).match(/^maomao_reader_(?:budget|coread|progress)_v1:([^:]+)(?::.*)?$/);
        if(!m)return null;
        try{return readingTokenOwner(decodeURIComponent(m[1]));}catch(e){return '';}
    }
    function readReadingLedger(raw){
        var l=JSON.parse(raw);
        if(!l||typeof l.day!=='string'||!/^\d{4}-\d{1,2}-\d{1,2}$/.test(l.day)||!Number.isSafeInteger(l.count)||l.count<0||
           !Number.isFinite(l.lastAuto)||l.lastAuto<0||!Array.isArray(l.attempted)||l.attempted.length>5000||
           l.attempted.some(function(x){return typeof x!=='string'||x.length>3000;}))throw Error('共读额度记录损坏');
        return l;
    }
    function readReadingConsent(raw){
        var c=JSON.parse(raw);
        if(!c||typeof c.auto!=='boolean'||![60,180,300,600].includes(c.interval)||![5,10,20,30,50].includes(c.limit))throw Error('共读设置损坏');
        return c;
    }
    function verifyReaderBackupOwnership(data,idb,account){
        var owner=account||'local-development';
        try{
            Object.keys(data||{}).forEach(function(k){
                var keyOwner=readingBackupKeyOwner(k);
                if(/^maomao_reader_(?:budget|coread|progress)_v1:/.test(k)&&keyOwner!==owner)throw Error('阅读进度或共读授权属于其他账号或格式不完整，请切回原账号');
                if(/^maomao_reader_budget_v1:/.test(k))readReadingLedger(data[k]);
                if(/^maomao_reader_coread_v1:/.test(k))readReadingConsent(data[k]);
            });
            function checkRows(rows){
                if(!Array.isArray(rows))throw Error('阅读备份结构无效');
                rows.forEach(function(r){if(r&&r.accountToken&&readingTokenOwner(r.accountToken)!==owner)throw Error('阅读段评或书籍设置属于其他账号，请切回原账号');});
            }
            var db=idb&&idb['maomao-reading-library'];
            if(db){
                if(db.books!==undefined)checkRows(db.books);if(db.comments!==undefined)checkRows(db.comments);
                if(db.reader_fonts!==undefined){
                    if(!Array.isArray(db.reader_fonts)||db.reader_fonts.length>4)throw Error('阅读字体备份结构无效');
                    db.reader_fonts.forEach(function(row){
                        if(!readerFontRowValid(row)||typeof row.bytes!=='string'||base64DecodedLength(row.bytes)!==row.byteLength||
                            row.__blobMime_bytes!==activeFontMime(row.format)||!packageFontHeaderValid(base64ToBytes(row.bytes),row.format,true))
                            throw Error('阅读字体备份缺少有效字节');
                    });
                }
            }
            ['maomao_reader_local_books_v1','maomao_reader_comments_v1'].forEach(function(key){if(data&&data[key]!=null)checkRows(JSON.parse(data[key]));});
            return [];
        }catch(e){return ['阅读备份验证失败：'+e.message];}
    }
    // A restored archive is not fresh permission to start background calls.
    // Keep local explicit authorization, and never rewind today's budget.
    function mergeReaderRestoreSafety(incoming,beforeSnap,scope){
        var target=Object.assign(Object.create(null),incoming),before=beforeSnap||{};
        if(scope&&scope!=='reading')return target;
        var readerKeys=Object.keys(target).concat(Object.keys(before)).filter(function(k){return /^maomao_reader_/.test(k);});
        if(!readerKeys.length)return target;
        Object.keys(before).forEach(function(k){if(/^maomao_reader_/.test(k)&&!Object.prototype.hasOwnProperty.call(target,k))target[k]=before[k];});
        var owner=currentAccountId()||'local-development',scopeToken=typeof window!=='undefined'?window.__MAO_ACCOUNT_SCOPE__:null;
        var token=encodeURIComponent(JSON.stringify([owner,scopeToken||null]));
        var budgetKey='maomao_reader_budget_v1:'+token,consentKey='maomao_reader_coread_v1:'+token,budgetKeys=new Set(),consentKeys=new Set();
        var date=new Date(),today=date.getFullYear()+'-'+(date.getMonth()+1)+'-'+date.getDate(),ledgers=[],consents=[];
        function collect(source){
            Object.keys(source).forEach(function(k){
                if(readingBackupKeyOwner(k)!==owner)return;
                if(/^maomao_reader_budget_v1:/.test(k)){ledgers.push(source[k]);budgetKeys.add(k);}
                if(/^maomao_reader_coread_v1:/.test(k)){consents.push(source[k]);consentKeys.add(k);}
            });
        }
        collect(before);collect(incoming);
        // Do not transport foreign or obsolete active authorizations.
        Object.keys(target).forEach(function(k){
            if(/^maomao_reader_(?:budget|coread)_v1:/.test(k)){if(readingBackupKeyOwner(k)===owner||!Object.prototype.hasOwnProperty.call(before,k))delete target[k];else target[k]=before[k];}
        });
        if(ledgers.length){
            try{
                var merged={day:today,count:0,lastAuto:0,attempted:[]},set=new Set();
                ledgers.forEach(function(raw){var l=readReadingLedger(raw);merged.lastAuto=Math.max(merged.lastAuto,l.lastAuto);
                    if(l.day===today){merged.count=Math.max(merged.count,l.count);l.attempted.forEach(function(x){set.add(x);});}});
                merged.attempted=Array.from(set);if(merged.attempted.length>5000)throw Error('共读额度记录异常');
                budgetKeys.add(budgetKey);budgetKeys.forEach(function(k){target[k]=JSON.stringify(merged);});
            }catch(e){
                // A corrupt local ledger must remain fail-closed, not reset to zero.
                budgetKeys.add(budgetKey);budgetKeys.forEach(function(k){var existing=before[k];target[k]=existing!=null?existing:'{"invalid":true}';});
            }
        }
        consentKeys.forEach(function(k){if(k!==consentKey&&Object.prototype.hasOwnProperty.call(before,k)){try{var c=readReadingConsent(before[k]);target[k]=JSON.stringify({auto:false,interval:c.interval,limit:c.limit});}catch(e){target[k]=before[k];}}});
        if(Object.prototype.hasOwnProperty.call(before,consentKey))target[consentKey]=before[consentKey];
        else if(consents.length){try{var c=readReadingConsent(consents[0]);target[consentKey]=JSON.stringify({auto:false,interval:c.interval,limit:c.limit});}catch(e){target[consentKey]=JSON.stringify({auto:false,interval:180,limit:20});}}
        return target;
    }
    // A category or full restore must not make a shadowed legacy primary
    // readable again. Current primary records, even [] or damaged records,
    // are authoritative. Preserve both the user's current bytes and the
    // original backup when the intended restore would expose a stale copy.
    function restoreConflict(incoming, scope, before) {
        try {
            var keys = Object.keys(localStorage);
            if (keys.length !== Object.keys(before).length || keys.some(function(k) {
                return !Object.prototype.hasOwnProperty.call(before,k) ||
                    before[k] === null || localStorage.getItem(k) !== before[k];
            })) return '恢复期间本机数据有变化，请重新导入。';
            if (scope && scope !== 'chats' && scope !== 'characters') return '';

            var has = function(obj,k) { return Object.prototype.hasOwnProperty.call(obj,k); };
            function rootFrom(raw) {
                if (raw == null) return Object.create(null);
                var root = JSON.parse(raw);
                if (!root || typeof root !== 'object' || Array.isArray(root)) throw Error('invalid legacy root');
                return root;
            }
            function legacyRows(root,id,kind) {
                var bucket = has(root,id) ? root[id] : null;
                if (bucket == null) return null;
                if (typeof bucket !== 'object' || Array.isArray(bucket)) throw Error('invalid legacy role');
                var entry = kind === 'chat' ? bucket.chat : bucket.memories;
                if (entry == null) return null;
                if (typeof entry !== 'object' || Array.isArray(entry)) throw Error('invalid legacy entry');
                var rows = kind === 'chat' ? entry.history : entry.items;
                if (rows == null) return null;
                if (!Array.isArray(rows)) throw Error('invalid legacy rows');
                return rows;
            }
            var nextRootRaw = scope === 'chats' ? before.phone_data_v2 : incoming.phone_data_v2;
            var displaced = keys.map(function(k){
                if ((!scope || scope === 'chats') && k.indexOf('chat_history_') === 0 && !has(incoming,k))
                    return {id:k.slice('chat_history_'.length),kind:'chat'};
                if ((!scope || scope === 'characters') && k.indexOf('chat_memories_') === 0 && !has(incoming,k))
                    return {id:k.slice('chat_memories_'.length),kind:'memory'};
                return null;
            }).filter(Boolean);
            if (displaced.length && nextRootRaw != null) {
                var nextRoot = rootFrom(nextRootRaw);
                for (var entry of displaced) {
                    var rows = legacyRows(nextRoot,entry.id,entry.kind);
                    if (rows && rows.length) {
                        return entry.kind === 'chat'
                            ? '这份备份缺少部分会话主记录，继续恢复会让旧聊天重新出现。请核对备份文件。'
                            : '这份备份缺少部分记忆主记录，继续恢复会让旧记忆重新出现。请核对备份文件。';
                    }
                }
            }
            if (scope === 'characters' && before.phone_data_v2 !== nextRootRaw) {
                // The legacy root is registered under characters but also
                // holds chat histories. A character-only restore must not
                // change a chat which is using its legacy-only history.
                var oldRoot = rootFrom(before.phone_data_v2), targetRoot = rootFrom(nextRootRaw);
                var ids = new Set(Object.keys(oldRoot).concat(Object.keys(targetRoot)));
                for (var id of ids) {
                    if (has(before,'chat_history_'+id)) continue;
                    var oldRows = legacyRows(oldRoot,id,'chat') || [];
                    var newRows = legacyRows(targetRoot,id,'chat') || [];
                    if (JSON.stringify(oldRows) !== JSON.stringify(newRows))
                        return '角色分类备份会改动仍在使用的旧聊天，请改用完整备份并核对原记录。';
                }
            }
            return '';
        } catch (error) {
            return '无法核对本机记录，请先保留原数据。';
        }
    }

    function restoreIncoming(incoming, scope, beforeSnap) {
        try {
            var target=mergeReaderRestoreSafety(incoming,beforeSnap,scope);
            if (scope) return restoreScoped(target, scope);
            PRESERVE_ON_MISSING_KEYS.forEach(function(k) {
                if (!Object.prototype.hasOwnProperty.call(target,k) &&
                    beforeSnap && Object.prototype.hasOwnProperty.call(beforeSnap,k) &&
                    beforeSnap[k] != null) target[k] = beforeSnap[k];
            });
            if (!restore(target)) return false;
            // 兼容静默写入失败；让调用方走现有恢复点回滚，不能报告成功。
            return PRESERVE_ON_MISSING_KEYS.concat(Object.keys(target).filter(function(k){return /^maomao_reader_/.test(k);})).every(function(k) {
                return !Object.prototype.hasOwnProperty.call(target,k) ||
                    localStorage.getItem(k) === String(target[k]);
            });
        } catch(e) { return false; }
    }

    // 检查 localStorage 里的 active_font_preset_id 是否指向本机仍存在的预设。
    // 字体恢复时可能因体积超限 / blob 解码失败被跳过，或备份本来就不含字体库——
    // 这时保留悬空 id 会导致主题层读不到记录、用户字体静默回到系统默认却不知道为什么。
    // 策略：读不到 → 清掉 active_font_preset_id，返回 true 表示做了清理。
    async function checkFontPresetOrphan() {
        var activeId = '';
        try { activeId = localStorage.getItem('active_font_preset_id') || ''; } catch (e) { return false; }
        if (!activeId) return false;
        var db = null;
        try {
            db = await idbOpen('maomao-font-presets', 1, [{ store: 'presets', keyPath: 'id' }]);
            var exists = await new Promise(function (resolve, reject) {
                var tx = db.transaction('presets', 'readonly');
                var g = tx.objectStore('presets').get(activeId);
                g.onsuccess = function () { resolve(!!g.result); };
                g.onerror = function () { reject(g.error); };
            });
            if (!exists) { try { localStorage.removeItem('active_font_preset_id'); } catch (e) {} return true; }
            return false;
        } catch (e) {
            try { localStorage.removeItem('active_font_preset_id'); } catch (e) {}
            return true;
        } finally {
            if (db) { try { db.close(); } catch (e2) {} }
        }
    }

    // 引用原始媒体时在覆盖任何数据库前校验编码格式。避免带有损坏 Blob
    // 字符串的旧存档在 restoreStore.clear() 后跳过记录而丢失现有文件。
    function musicBackupBlobEncoded(value) {
        return typeof value === 'string' && value.length >= 4
            && value.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(value);
    }
    function liveBackgroundAssetRefs(raw) {
        if (!raw) return [];
        var map = JSON.parse(raw);
        if (!map || typeof map !== 'object' || Array.isArray(map)) throw new Error('invalid live background map');
        var refs = [];
        Object.keys(map).forEach(function(key) {
            var entry = map[key];
            if (!entry || typeof entry !== 'object') throw new Error('invalid live background entry');
            if (entry.type === 'asset') {
                if (typeof entry.assetId !== 'string' || !/^as_[A-Z2-7]{32}$/.test(entry.assetId))
                    throw new Error('invalid live background asset ID');
                refs.push({id:entry.assetId,ownerId:key});
            }
        });
        return refs;
    }
    function liveBackgroundAssetsComplete(raw, stores) {
        var refs;
        try { refs = liveBackgroundAssetRefs(raw); } catch(e) { return false; }
        if (!refs.length) return true;
        stores=stores||{};
        var assets=Array.isArray(stores.assets)?stores.assets:[],blobs=Array.isArray(stores.blobs)?stores.blobs:[],links=Array.isArray(stores.refs)?stores.refs:[];
        return refs.every(function(ref){
            var meta=assets.find(function(x){return x&&x.assetId===ref.id;});
            var blob=blobs.find(function(x){return x&&x.assetId===ref.id;});
            var row=links.find(function(x){return x&&x.assetId===ref.id;});
            if(!meta||meta.type!=='image'||!/^image\/(png|jpeg|webp|gif)$/.test(meta.mimeType||'')||!blob||!musicBackupBlobEncoded(blob.blob)||!row)return false;
            var bytes=blob.blob.length/4*3-(blob.blob.endsWith('==')?2:blob.blob.endsWith('=')?1:0);
            if(!Number.isSafeInteger(meta.size)||meta.size<=0||bytes!==meta.size)return false;
            if(blob.mimeType&&blob.mimeType!==meta.mimeType)return false;
            var entries=Array.isArray(row.refs)?row.refs:[row];
            return entries.some(function(x){return x&&x.ownerType==='live-background'&&x.ownerId===ref.ownerId;});
        });
    }
    // Asset IDs are SHA-256's first 20 bytes in the shared media repository.
    // Length and MIME alone cannot detect a same-length corrupt backup.
    function liveImageHeaderValid(bytes, mime) {
        if (!bytes || bytes.length < 4) return false;
        var ascii = function(start, count) { return String.fromCharCode.apply(null, Array.from(bytes.slice(start, start+count))); };
        if (mime === 'image/png') return bytes.length >= 24 && bytes[0] === 137 && ascii(1,3)==='PNG' && bytes[4]===13 && bytes[5]===10 && bytes[6]===26 && bytes[7]===10;
        if (mime === 'image/jpeg') return bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
        if (mime === 'image/gif') return bytes.length>=13 && /^(GIF87a|GIF89a)$/.test(ascii(0,6));
        if (mime === 'image/webp') return bytes.length>=12 && ascii(0,4)==='RIFF' && ascii(8,4)==='WEBP';
        return false;
    }
    function chatLiveVideoHeader(bytes){
        if(!(bytes instanceof Uint8Array)||bytes.length<32||bytes.length>12*1024*1024)return false;
        var d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),p=0,count=0,ftyp=false,moov=false,mdat=false;
        while(p<bytes.length&&++count<=4096){
            if(bytes.length-p<8)return false;
            var size=d.getUint32(p),head=8,t=String.fromCharCode.apply(null,bytes.subarray(p+4,p+8));
            if(size===1){if(bytes.length-p<16||d.getUint32(p+8)!==0)return false;size=d.getUint32(p+12);head=16;}
            if(size===0){if(t!=='mdat')return false;size=bytes.length-p;}
            if(size<head||size>bytes.length-p)return false;
            if(t==='ftyp'){if(p!==0||size<head+8||(size-head)%4!==0)return false;ftyp=true;}
            if(t==='moov')moov=size>head;
            if(t==='mdat')mdat=size>head;
            p+=size;
        }return p===bytes.length&&ftyp&&moov&&mdat;
    }
    async function verifyChatLivePhotos(snap,idb,account){
        try{
            var refs=[];
            Object.keys(snap||{}).filter(function(k){return k.indexOf('chat_history_')===0;}).forEach(function(k){
                var rows;try{rows=JSON.parse(snap[k]);}catch(e){if(String(snap[k]).includes('livePhoto'))throw e;return;}
                if(!Array.isArray(rows))return;
                rows.forEach(function(m){
                    if(!m||!m.livePhoto)return;
                    var x=m.livePhoto, cid=k.slice('chat_history_'.length);
                    if(m.type!=='image'||!m.mid||!cid||!account||x.version!==1||!(x.source==='paired-files'||(x.source==='android-motion-jpeg-v1'&&x.mime==='video/mp4'))||
                        !/^as_[A-Z2-7]{32}$/.test(m.photoAssetId||'')||!/^as_[A-Z2-7]{32}$/.test(x.videoAssetId||'')||
                        m.photoAssetId===x.videoAssetId||!Number.isInteger(x.durationMs)||x.durationMs<500||x.durationMs>6000||!/^video\/(mp4|quicktime)$/.test(x.mime||''))throw Error('动态照片消息引用无效');
                    var owners=['role','group'].map(function(type){return String(account)+':'+type+':'+cid+':'+m.mid;});
                    refs.push({id:m.photoAssetId,owners:owners,kind:'image',mime:x.source==='android-motion-jpeg-v1'?'image/jpeg':'image',limit:8*1024*1024},{id:x.videoAssetId,owners:owners,kind:'video',mime:x.mime,limit:12*1024*1024});
                });
            });
            if(!refs.length)return [];
            var stores=idb&&idb['maomao-assets'];if(!stores)throw Error('原图或动态视频存储缺失');
            var assets=new Map((stores.assets||[]).map(function(r){return [r.assetId,r];}));
            var blobs=new Map((stores.blobs||[]).map(function(r){return [r.assetId,r];}));
            var links=new Map((stores.refs||[]).map(function(r){return [r.assetId,r];}));
            var seen=new Set();
            for(var ref of refs){
                var meta=assets.get(ref.id),blob=blobs.get(ref.id),link=links.get(ref.id);
                if(!meta||!blob||!link||!(Array.isArray(link.refs)?link.refs:[link]).some(function(r){return r&&r.ownerType==='chat-message'&&ref.owners.includes(r.ownerId);})||
                    !base64PayloadValid(blob.blob)||!Number.isSafeInteger(meta.size)||meta.size<1||meta.size>ref.limit||base64DecodedLength(blob.blob)!==meta.size||
                    (blob.mimeType&&blob.mimeType!==meta.mimeType)||(blob.__blobMime_blob&&blob.__blobMime_blob!==meta.mimeType)||
                    !(ref.mime==='image'?/^image\/(jpeg|png|webp)$/.test(meta.mimeType):meta.mimeType===ref.mime))throw Error('动态照片原图、视频或消息归属不完整');
                if(seen.has(ref.id))continue;
                var bytes=base64ToBytes(blob.blob);
                if(!(ref.kind==='image'?liveImageHeaderValid(bytes,meta.mimeType):chatLiveVideoHeader(bytes)))throw Error('动态照片原始格式损坏');
                var hex=await packageFontSha(bytes),alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',id='as_',acc=0,bits=0;
                for(var i=0;i<40;i+=2){acc=(acc<<8)|parseInt(hex.slice(i,i+2),16);bits+=8;while(bits>=5){bits-=5;id+=alphabet[(acc>>>bits)&31];}}
                if(id!==ref.id||(meta.hash&&meta.hash!==id.slice(3)))throw Error('动态照片SHA-256不一致');
                seen.add(ref.id);
            }
            return [];
        }catch(e){return ['动态照片完整性验证失败：'+e.message];}
    }
    async function verifyLiveBackgroundContent(snap, idb, account) {
        var raw=snap&&snap.maomao_live_bg_v2;
        if(raw==null)return [];
        try {
            var refs=liveBackgroundAssetRefs(raw),map=JSON.parse(raw),stores=idb&&idb['maomao-assets'];
            var roomPrefix=(account||'local')+'::';
            if(Object.keys(map).some(function(k){return k.indexOf(roomPrefix)!==0||k.length<=roomPrefix.length;}))
                return ['直播背景属于其他账号，请切回原账号恢复；其他不含直播背景的分类可单独恢复'];
            if(!liveBackgroundAssetsComplete(raw,stores))return ['直播背景原图、元数据或对应房间引用不完整'];
            for(var key of Object.keys(map)){
                var entry=map[key];
                if(entry.type==='preset'){
                    if(!['neon','sunset','midnight','mint','rose'].includes(entry.key))throw Error('预设无效');
                    continue;
                }
                if(entry.type==='image'){
                    var m=typeof entry.data==='string'&&entry.data.match(/^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/]*={0,2})$/);
                    if(!m||!base64PayloadValid(m[2])||base64DecodedLength(m[2])>2*1024*1024||!liveImageHeaderValid(base64ToBytes(m[2]),m[1]))throw Error('本机背景图片无效');
                }else if(entry.type!=='asset')throw Error('背景类型无效');
            }
            var verified=new Set();
            for(var ref of refs){
                if(verified.has(ref.id))continue;
                var meta=stores.assets.find(function(a){return a.assetId===ref.id;}),blob=stores.blobs.find(function(a){return a.assetId===ref.id;});
                if(meta.size>8*1024*1024)throw Error('原图超过8MB');
                var bytes=base64ToBytes(blob.blob);
                if(!liveImageHeaderValid(bytes,meta.mimeType))throw Error('原图格式不一致');
                var hex=await packageFontSha(bytes),alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',id='as_',acc=0,bits=0;
                for(var i=0;i<40;i+=2){acc=(acc<<8)|parseInt(hex.slice(i,i+2),16);bits+=8;while(bits>=5){bits-=5;id+=alphabet[(acc>>>bits)&31];}}
                if(id!==ref.id|| (meta.hash&&meta.hash!==id.slice(3)))throw Error('原图SHA-256不一致');
                verified.add(ref.id);
            }
            return [];
        }catch(e){return ['直播背景验证失败：'+e.message];}
    }
    function backupMissingMusicImages(obj) {
        var data = obj && obj.data || {};
        var imageIds = [];
        if (data.music_cover_assets_v1) {
            var covers;
            try { covers = JSON.parse(data.music_cover_assets_v1); } catch (e) { return true; }
            if (!covers || typeof covers !== 'object' || Array.isArray(covers)) return true;
            Object.keys(covers).forEach(function(key) {
                if (covers[key]) imageIds.push(String(covers[key]));
            });
        }
        if (data.music_background_asset_v1) imageIds.push(String(data.music_background_asset_v1));
        if (!liveBackgroundAssetsComplete(data.maomao_live_bg_v2,obj.indexedDB&&obj.indexedDB['maomao-assets'])) return true;
        if (!imageIds.length) return false;
        var records = obj.indexedDB && obj.indexedDB['maomao-assets']
            && obj.indexedDB['maomao-assets'].blobs;
        var available = new Set((Array.isArray(records) ? records : []).filter(function(record) {
            return record && record.assetId && musicBackupBlobEncoded(record.blob);
        }).map(function(record) { return String(record.assetId); }));
        return imageIds.some(function(id) { return !available.has(id); });
    }
    function backupMissingMusicBytes(obj) {
        var audio = obj.indexedDB && obj.indexedDB['maomao-media-store']
            && obj.indexedDB['maomao-media-store'].audio;
        // 连 music_local_tracks 都缺失的老备份也可能含 metadata-only audio。
        // 不允许该数组触发恢复清库，却只写入不带 Blob 的空壳记录。
        if (audio !== undefined && !Array.isArray(audio)) return true;
        if (Array.isArray(audio) && audio.some(function(record) {
            return !record || record.id == null || !musicBackupBlobEncoded(record.blob);
        })) return true;
        var raw = obj && obj.data && obj.data.music_local_tracks;
        if (!raw) return false;
        var catalog;
        try { catalog = JSON.parse(raw); } catch (e) { return true; }
        if (!Array.isArray(catalog)) return true;
        var validIds = new Set((Array.isArray(audio) ? audio : [])
            .map(function(record) { return String(record.id); }));
        return catalog.some(function(track) {
            return track && track.id && track.source === 'local' && !validIds.has(String(track.id));
        });
    }
    /* ===== 备份完整性校验（B04-05 / B04-06） =====
     * 导出时把「清单」写进 __backup.manifest：localStorage 键、每个库/ store 的
     * 记录数、库版本、账号归属以及媒体引用配对结果。
     * 导入时在触碰任何本机数据之前，用清单 + 实际记录做一次完整校验：
     * 主键缺失/重复、Blob base64 损坏、图片/音频/字体字节与引用不成对、
     * 清单与数据数量不符、库版本比应用新，全部直接报错。
     */

    function currentAccountId() {
        try {
            var scope = typeof window !== 'undefined' && window.__MAO_ACCOUNT_SCOPE__;
            var id = scope && scope.ready !== false && scope.accountId;
            return typeof id === 'string' && /^MAO-[A-Z0-9]{12,24}$/.test(id) ? id : '';
        } catch (e) { return ''; }
    }

    // 裸 base64（不含 data: 前缀）合法性：字符集、长度、尾部 padding。
    // 不做 atob，避免校验大文件时产生一份额外二进制副本。
    function base64PayloadValid(value) {
        if (typeof value !== 'string' || value.length < 4 || value.length % 4 !== 0) return false;
        if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return false;
        var pad = value.slice(-2) === '==' ? 2 : (value.slice(-1) === '=' ? 1 : 0);
        return (value.length / 4) * 3 - pad > 0;
    }
    function base64DecodedLength(value) {
        if (typeof value !== 'string' || value.length % 4 !== 0) return -1;
        var pad = value.slice(-2) === '==' ? 2 : (value.slice(-1) === '=' ? 1 : 0);
        return (value.length / 4) * 3 - pad;
    }
    function uniqueStrings(list) {
        var seen = Object.create(null), out = [];
        (list || []).forEach(function (item) {
            var key = String(item);
            if (seen[key]) return;
            seen[key] = true;
            out.push(key);
        });
        return out;
    }

    /* ===== 备份校验和（manifest.checksums） =====
     * 逐节 SHA-256（规范化 JSON：键递归排序）+ 整包哈希。覆盖 data（非密钥
     * 键）、IndexedDB 各 store、blindSpot（非密钥键）与 manifest 关键字段
     * （账号/complete/scope/coverage/blindSpot 清单及 __backup 顶层副本，
     * 见 manifestChecksumCore）。导入时在触碰任何本机数据之前复算：不一致
     * = 文件损坏/被篡改，拒绝导入；无校验和的旧备份按 legacy 处理（可导入，
     * 但必须明示无法验证完整性）；checksums 存在但畸形按 corrupt 处理，
     * 不得降级成 legacy。密钥类键永不参与哈希——哈希会成为离线猜测的校验
     * oracle——因此密钥段本身不可验，导入文案必须明示。校验和是完整性
     * 证据而非签名：能重算 SHA-256 的人可以伪造整包，不防恶意重打包。
     */
    function canonicalJson(value) {
        if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
        if (value && typeof value === 'object') {
            return '{' + Object.keys(value).sort().map(function (k) {
                return JSON.stringify(k) + ':' + canonicalJson(value[k]);
            }).join(',') + '}';
        }
        var s = JSON.stringify(value);
        return s === undefined ? 'null' : s;
    }
    function sha256Hex(text) {
        var subtle = (typeof crypto !== 'undefined' && crypto && crypto.subtle) || null;
        if (!subtle || typeof TextEncoder === 'undefined') return Promise.resolve(null);
        return subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
            return Array.from(new Uint8Array(buf)).map(function (b) {
                return b.toString(16).padStart(2, '0');
            }).join('');
        }).catch(function () { return null; });
    }
    /* manifest 关键字段的规范提取：导出与导入复算共用同一函数，保证两边
     * 哈希的是同一形状。只取影响导入决策/完整性声明的字段；exportedAt 等
     * 纯展示字段不入哈希。checksums 本身当然不在内。 */
    function manifestChecksumCore(meta) {
        meta = meta && typeof meta === 'object' ? meta : {};
        var manifest = meta.manifest && typeof meta.manifest === 'object'
            ? meta.manifest : {};
        function pick(obj, key) {
            return obj[key] === undefined ? null : obj[key];
        }
        var warnings = null;
        if (meta.warnings && typeof meta.warnings === 'object') {
            warnings = Object.assign({}, meta.warnings);
            // 该字段在校验和算出后才知道真假，无法自引用入哈希；其信息
            // 已由 manifest.checksums 是否为 null 表达。
            delete warnings.checksumsUnavailable;
        }
        return {
            app: pick(meta, 'app'),
            schema: pick(meta, 'schema'),
            count: pick(meta, 'count'),
            complete: pick(meta, 'complete'),
            scope: meta.scope || null,
            moduleLabel: pick(meta, 'moduleLabel'),
            sharedMedia: pick(meta, 'sharedMedia'),
            indexedDB: pick(meta, 'indexedDB'),
            warnings: warnings,
            manifest: {
                schema: pick(manifest, 'schema'),
                scope: manifest.scope || null,
                account: pick(manifest, 'account'),
                localStorage: pick(manifest, 'localStorage'),
                databases: pick(manifest, 'databases'),
                media: pick(manifest, 'media'),
                complete: pick(manifest, 'complete'),
                coverage: pick(manifest, 'coverage'),
                excluded: pick(manifest, 'excluded'),
                notBackedUp: pick(manifest, 'notBackedUp'),
                blindSpot: pick(manifest, 'blindSpot')
            }
        };
    }
    function checksumSections(data, indexedDBData, blindSpot, manifestCore) {
        var sections = {};
        var ls = Object.create(null);
        var secretExcluded = 0;
        Object.keys(data || {}).forEach(function (k) {
            if (neverBackupKey(k) || SECRET_KEYS.indexOf(k) >= 0) { secretExcluded++; return; }
            ls[k] = data[k];
        });
        sections.localStorage = { count: Object.keys(ls).length, payload: ls };
        Object.keys(indexedDBData || {}).forEach(function (dbName) {
            var stores = indexedDBData[dbName] || {};
            Object.keys(stores).forEach(function (sn) {
                var records = Array.isArray(stores[sn]) ? stores[sn] : [];
                sections['idb:' + dbName + '.' + sn] = { count: records.length, payload: records };
            });
        });
        if (blindSpot && Object.keys(blindSpot).length) {
            // blindSpot 段同样过滤密钥类键：导出路径已先过滤，但函数级口径
            // 必须一致——密钥类键永不参与哈希，无例外。
            var blind = Object.create(null);
            Object.keys(blindSpot).forEach(function (k) {
                if (neverBackupKey(k) || SECRET_KEYS.indexOf(k) >= 0) {
                    secretExcluded++;
                    return;
                }
                blind[k] = blindSpot[k];
            });
            if (Object.keys(blind).length) {
                sections.blindSpot = { count: Object.keys(blind).length, payload: blind };
            }
        }
        if (manifestCore) {
            sections.manifest = { count: 1, payload: manifestCore };
        }
        return { sections: sections, secretKeysExcluded: secretExcluded };
    }
    async function buildChecksums(data, indexedDBData, blindSpot, manifestCore) {
        var built = checksumSections(data, indexedDBData, blindSpot, manifestCore);
        var entries = {};
        var names = Object.keys(built.sections).sort();
        for (var i = 0; i < names.length; i++) {
            var name = names[i];
            var hash = await sha256Hex(canonicalJson(built.sections[name].payload));
            if (!hash) return null; // SubtleCrypto 不可用：不伪造校验和
            entries[name] = { count: built.sections[name].count, sha256: hash };
        }
        var whole = await sha256Hex(names.map(function (n) {
            return n + ':' + entries[n].count + ':' + entries[n].sha256;
        }).join('\n'));
        if (!whole) return null;
        return {
            algorithm: 'sha256',
            sections: entries,
            wholeSha256: whole,
            secretKeysExcluded: built.secretKeysExcluded
        };
    }
    // checksums 存在时必须结构完整；畸形与缺失严格区分（畸形 = corrupt，
    // 不许降级成 legacy 绕过校验）。null/缺失是旧备份或导出环境无
    // SubtleCrypto 时的合法值，按 legacy 处理并明示无法验证。
    function checksumsWellFormed(recorded) {
        if (!recorded || typeof recorded !== 'object' || Array.isArray(recorded)) return false;
        if (recorded.algorithm !== 'sha256') return false;
        var sections = recorded.sections;
        if (!sections || typeof sections !== 'object' || Array.isArray(sections)) return false;
        if (!sections.localStorage) return false;
        var hex = /^[0-9a-f]{64}$/;
        if (typeof recorded.wholeSha256 !== 'string' || !hex.test(recorded.wholeSha256)) return false;
        if (recorded.secretKeysExcluded !== undefined
                && (!Number.isInteger(recorded.secretKeysExcluded)
                    || recorded.secretKeysExcluded < 0)) return false;
        return Object.keys(sections).every(function (name) {
            var entry = sections[name];
            return entry && typeof entry === 'object'
                && Number.isInteger(entry.count) && entry.count >= 0
                && typeof entry.sha256 === 'string' && hex.test(entry.sha256);
        });
    }
    // 三态：ok / legacy-no-checksums / corrupt（+unverifiable）。只读，
    // 不触碰本机数据。报告另含 manifestCovered（manifest 关键字段是否在
    // 哈希内；旧格式文件为 false）与 secretKeysPresent（文件含密钥类键、
    // 其值不在校验覆盖内），供导入文案明示。
    async function verifyBackupChecksums(obj) {
        var meta = obj && obj.__backup;
        var manifest = meta && meta.manifest;
        var recorded = manifest && manifest.checksums;
        var secretKeysPresent = 0;
        [obj && obj.data, obj && obj.blindSpot].forEach(function (section) {
            if (!section || typeof section !== 'object') return;
            Object.keys(section).forEach(function (k) {
                if (neverBackupKey(k) || SECRET_KEYS.indexOf(k) >= 0) secretKeysPresent++;
            });
        });
        if (recorded === undefined || recorded === null) {
            return { verdict: 'legacy-no-checksums', problems: [],
                manifestCovered: false, secretKeysPresent: secretKeysPresent };
        }
        if (!checksumsWellFormed(recorded)) {
            return { verdict: 'corrupt', problems: ['manifest.checksums 结构畸形'],
                manifestCovered: false, secretKeysPresent: secretKeysPresent };
        }
        var manifestCovered = !!recorded.sections.manifest;
        var rebuilt = await buildChecksums(obj.data || {}, obj.indexedDB || {},
            obj.blindSpot || null,
            manifestCovered ? manifestChecksumCore(meta) : null);
        if (!rebuilt) {
            return { verdict: 'unverifiable', problems: ['当前环境无法计算 SHA-256'],
                manifestCovered: manifestCovered, secretKeysPresent: secretKeysPresent };
        }
        var problems = [];
        Object.keys(obj).forEach(function (key) {
            if (['__backup', 'data', 'indexedDB', 'blindSpot'].indexOf(key) < 0) {
                problems.push('多出未登记顶层段：' + key);
            }
        });
        var names = uniqueStrings(Object.keys(recorded.sections).concat(Object.keys(rebuilt.sections)));
        names.forEach(function (name) {
            var m = recorded.sections[name];
            var r = rebuilt.sections[name];
            if (!m) { problems.push('多出未登记段：' + name); return; }
            if (!r) { problems.push('缺失段：' + name); return; }
            if (m.count !== r.count) problems.push(name + ' 条数不一致（清单 ' + m.count + '，实际 ' + r.count + '）');
            if (m.sha256 !== r.sha256) problems.push(name + ' 校验和不一致');
        });
        if (recorded.wholeSha256 !== rebuilt.wholeSha256) problems.push('整包校验和不一致');
        return { verdict: problems.length ? 'corrupt' : 'ok', problems: problems,
            manifestCovered: manifestCovered, secretKeysPresent: secretKeysPresent };
    }

    // maomao-assets 内部一致性：
    //   assets ↔ blobs 必须一一对应；refs / image_records 指向的 assetId
    //   必须同时有元数据和二进制；assets.size 与解码后的字节数必须一致。
    // Byte-backed GIF decoration backups use original binary bytes, not canvas.
    // Accept only the bounded GIF header/canvas here; the live decoder enforces
    // the complete frame and pixel contract again before rendering.
    function compatibleDecorGifBytes(raw) {
        if (!(raw instanceof ArrayBuffer) || raw.byteLength < 14 || raw.byteLength > 2*1024*1024) return false;
        var a=new Uint8Array(raw),w=a[6]+a[7]*256,h=a[8]+a[9]*256;
        return a[0]===71&&a[1]===73&&a[2]===70&&a[3]===56&&(a[4]===55||a[4]===57)&&a[5]===97&&w>0&&h>0&&w<=512&&h<=512;
    }
    function compatibleDecorGifEncoded(value) {
        if(typeof value!=='string'||value.length>Math.ceil(2*1024*1024/3)*4||!base64PayloadValid(value))return false;
        try{return compatibleDecorGifBytes(base64ToBytes(value).buffer);}catch(_){return false;}
    }
    function analyzeAssetIntegrity(stores) {
        var result = { errors: [], warnings: [],
            missingBlobs: [], missingAssets: [], brokenRefs: [], sizeMismatch: [] };
        stores = stores && typeof stores === 'object' ? stores : {};
        var assets = Array.isArray(stores.assets) ? stores.assets : [];
        var blobs = Array.isArray(stores.blobs) ? stores.blobs : [];
        var refs = Array.isArray(stores.refs) ? stores.refs : [];
        var images = Array.isArray(stores.image_records) ? stores.image_records : [];
        var assetMap = Object.create(null);
        var blobMap = Object.create(null);
        var decorRefs = new Set();
        function isDecorRef(item){
            return item && item.ownerType==='theme-studio' &&
                (/^cards\.(myAvatarFrame|partnerAvatarFrame|myBubbleMotion|partnerBubbleMotion)Image$/.test(item.ownerId)||/^theme-package-(?:capture|import):tp_[0-9a-f]{32}$/.test(item.ownerId));
        }
        refs.forEach(function(rec){
            if(rec && rec.assetId!=null && (isDecorRef(rec)||(Array.isArray(rec.refs)&&rec.refs.some(isDecorRef))))decorRefs.add(String(rec.assetId));
        });

        assets.forEach(function (rec) {
            if (rec && rec.assetId != null) assetMap[String(rec.assetId)] = rec;
        });
        blobs.forEach(function (rec) {
            if (!rec || rec.assetId == null) return;
            var id = String(rec.assetId);
            if (rec.blobStorage === 'bytes-v1') {
                var asset = assetMap[id];
                if (!asset || !/^image\/(png|jpeg|webp|gif)$/.test(rec.mimeType || '') ||
                    asset.mimeType !== rec.mimeType || (rec.__blobMime_blob && rec.__blobMime_blob !== rec.mimeType) || (rec.mimeType==='image/gif'&&(decorRefs.has(id)||isDecorRef(asset))&&!compatibleDecorGifEncoded(rec.blob))) {
                    result.errors.push('兼容图片类型不一致：'+id);return;
                }
            }
            if(rec.blobStorage==='live-video-bytes-v1'){
                var videoMeta=assetMap[id];
                if(!videoMeta||!/^video\/(mp4|quicktime)$/.test(rec.mimeType||'')||videoMeta.mimeType!==rec.mimeType||
                    (rec.__blobMime_blob&&rec.__blobMime_blob!==rec.mimeType)||videoMeta.size>12*1024*1024){result.errors.push('动态照片视频类型不一致：'+id);return;}
            }
            if (base64PayloadValid(rec.blob)) blobMap[id] = rec;
        });
        assets.forEach(function (rec) {
            if (!rec || rec.assetId == null) return;
            var id = String(rec.assetId);
            if (!blobMap[id]) { result.missingBlobs.push(id); return; }
            if (typeof rec.size === 'number' && rec.size >= 0 &&
                base64DecodedLength(blobMap[id].blob) !== rec.size) {
                result.sizeMismatch.push(id);
            }
        });
        blobs.forEach(function (rec) {
            if (rec && rec.assetId != null && !assetMap[String(rec.assetId)])
                result.missingAssets.push(String(rec.assetId));
        });
        refs.forEach(function (rec) {
            if (!rec || rec.assetId == null) return;
            var id = String(rec.assetId);
            if (!assetMap[id] || !blobMap[id]) result.brokenRefs.push(id);
        });
        images.forEach(function (rec) {
            if (!rec || rec.assetId == null) return;
            var id = String(rec.assetId);
            if (!assetMap[id] || !blobMap[id]) result.brokenRefs.push(id);
        });

        result.missingBlobs = uniqueStrings(result.missingBlobs);
        result.missingAssets = uniqueStrings(result.missingAssets);
        result.brokenRefs = uniqueStrings(result.brokenRefs);
        result.sizeMismatch = uniqueStrings(result.sizeMismatch);
        if (result.missingBlobs.length)
            result.errors.push('图片元数据缺少二进制：' + result.missingBlobs.length + ' 项（'
                + result.missingBlobs.slice(0, 5).join('、') + (result.missingBlobs.length > 5 ? ' 等' : '') + '）');
        if (result.missingAssets.length)
            result.errors.push('图片二进制缺少元数据：' + result.missingAssets.length + ' 项（'
                + result.missingAssets.slice(0, 5).join('、') + (result.missingAssets.length > 5 ? ' 等' : '') + '）');
        if (result.brokenRefs.length)
            result.errors.push('图片引用指向缺失资源：' + result.brokenRefs.length + ' 项（'
                + result.brokenRefs.slice(0, 5).join('、') + (result.brokenRefs.length > 5 ? ' 等' : '') + '）');
        if (result.sizeMismatch.length)
            result.errors.push('图片字节数与元数据不一致：' + result.sizeMismatch.length + ' 项（'
                + result.sizeMismatch.slice(0, 5).join('、') + (result.sizeMismatch.length > 5 ? ' 等' : '') + '）');
        return result;
    }

    // 旧 URL 预设仅记录原有地址；备份/恢复不主动请求外部字体。
    function localUrlFontPreset(rec) {
        return !!(rec && rec.type === 'url' && typeof rec.url === 'string' &&
            /^https?:\/\/[^\s<>]+$/i.test(rec.url) && rec.blob == null && rec.bytes == null && rec.binaryStorage == null);
    }

    function packageFontMime(format) {
        return format === 'truetype' ? 'font/ttf' : format === 'woff' ? 'font/woff' :
            format === 'woff2' ? 'font/woff2' : '';
    }
    function activeFontMime(format) {
        return format === 'opentype' ? 'font/otf' : packageFontMime(format);
    }
    function activeByteFontMeta(rec) {
        return !!(rec && rec.type === 'file' && rec.binaryStorage === 'bytes-v1' &&
            rec.blob == null && activeFontMime(rec.format) &&
            rec.mimeType === activeFontMime(rec.format) &&
            Number.isSafeInteger(rec.byteLength) && rec.byteLength >= 12 &&
            rec.byteLength <= FONT_BLOB_MAX_BYTES &&
            (!Object.prototype.hasOwnProperty.call(rec,'themePackageSha') ||
                (typeof rec.themePackageSha === 'string' && /^[a-f0-9]{64}$/.test(rec.themePackageSha) &&
                 !!packageFontMime(rec.format) && rec.byteLength <= 12 * 1024 * 1024)));
    }
    function activeByteFontEncoded(rec) {
        return activeByteFontMeta(rec) && rec.__blobMime_bytes === rec.mimeType &&
            typeof rec.__blobSha_bytes === 'string' && /^[a-f0-9]{64}$/.test(rec.__blobSha_bytes) &&
            base64PayloadValid(rec.bytes) && base64DecodedLength(rec.bytes) === rec.byteLength;
    }
    function packageFontMetaValid(rec) {
        return !!(rec && packageFontMime(rec.format) &&
            typeof rec.sha256 === 'string' && /^[a-f0-9]{64}$/.test(rec.sha256) &&
            Number.isSafeInteger(rec.byteLength) && rec.byteLength >= 12 &&
            rec.byteLength <= 12 * 1024 * 1024);
    }
    function packageFontRecordKeys(rec, encoded) {
        var keys = ['format','sha256','byteLength','binaryStorage','bytes','refs'];
        if (encoded) keys.push('__blobMime_bytes');
        return !!(rec && Object.keys(rec).length === keys.length && keys.every(function (key) {
            return Object.prototype.hasOwnProperty.call(rec, key);
        }));
    }
    // Bounds and format signature, matching the typed attachment contract.
    // A self-declared SHA of arbitrary non-font bytes is not a valid attachment.
    function readerFontRowValid(row){
        return !!(row&&/^rf_[a-z0-9_]{8,64}$/.test(row.id)&&['truetype','opentype','woff2'].indexOf(row.format)>=0&&
            Number.isInteger(row.byteLength)&&row.byteLength>=12&&row.byteLength<=16*1024*1024);
    }
    function packageFontHeaderValid(b, format) {
        var len = b.length, n, size, i, off, packed, original;
        var activePreset = arguments[2] === true;
        function u16(o) { return b[o] * 256 + b[o + 1]; }
        function u32(o) { return b[o] * 16777216 + b[o + 1] * 65536 + b[o + 2] * 256 + b[o + 3]; }
        function range(o, n, start) { return o >= start && n >= 0 && o <= len && n <= len - o; }
        if (len < 12 || len > (activePreset ? FONT_BLOB_MAX_BYTES : 12 * 1024 * 1024)) return false;
        if (format === 'truetype' || (activePreset && format === 'opentype')) {
            if (format === 'opentype' ? u32(0) !== 0x4f54544f :
                (u32(0) !== 65536 && u32(0) !== 0x74727565)) return false;
            n = u16(4); if (!n || (!activePreset && n > 256) || 12 + 16 * n > len) return false;
            for (i = 0; i < n; i++) if (!range(u32(20 + 16 * i), u32(24 + 16 * i), 12 + 16 * n)) return false;
            return true;
        }
        if (format === 'woff' || format === 'woff2') {
            if (len < (format === 'woff' ? 44 : 48) || u32(8) !== len ||
                u32(0) !== (format === 'woff' ? 0x774f4646 : 0x774f4632)) return false;
            n = u16(12); size = u32(16);
            if (!n || (!activePreset && n > 256) || size < 12 + 16 * n || (!activePreset && size > 32 * 1024 * 1024)) return false;
            if (format === 'woff2') return u32(20) > 0 && u32(20) <= len - 48;
            if (44 + 20 * n > len) return false;
            for (i = 0; i < n; i++) {
                off = u32(48 + 20 * i); packed = u32(52 + 20 * i); original = u32(56 + 20 * i);
                if (!packed || original < packed || original > size || !range(off, packed, 44 + 20 * n)) return false;
            }
            return true;
        }
        return false;
    }
    function packageFontRefsValid(refs) {
        return Array.isArray(refs) && refs.length > 0 &&
            refs.every(function (id) { return typeof id === 'string' && /^tp_[a-f0-9]{32}$/.test(id); }) &&
            new Set(refs).size === refs.length;
    }
    async function packageFontSha(bytes) {
        if (typeof crypto === 'undefined' || !crypto.subtle) throw new Error('浏览器无法验证 SHA-256');
        var digest = await crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(digest), function (v) { return ('0' + v.toString(16)).slice(-2); }).join('');
    }
    function packageFontReferences(snap) {
        var result = { byHash: Object.create(null), byId: Object.create(null), errors: [] };
        if (!snap || !Object.prototype.hasOwnProperty.call(snap, 'maomao_theme_packages_v2')) return result;
        try {
            var catalog = JSON.parse(snap.maomao_theme_packages_v2);
            if (!catalog || catalog.v !== 2 || !Array.isArray(catalog.packages) || Object.keys(catalog).length !== 2) throw new Error('版本/结构无效');
            catalog.packages.forEach(function (pkg) {
                if (!pkg || typeof pkg.id !== 'string' || !/^tp_[a-f0-9]{32}$/.test(pkg.id) ||
                    result.byId[pkg.id] || !pkg.parts || typeof pkg.parts !== 'object' || Array.isArray(pkg.parts))
                    throw new Error('作品编号/字段无效');
                result.byId[pkg.id] = true;
                if (!Object.prototype.hasOwnProperty.call(pkg.parts, 'font')) return;
                var part = pkg.parts.font;
                if (!part || typeof part !== 'object' || Array.isArray(part) || part.v !== 1 ||
                    Object.keys(part).length < 2 || Object.keys(part).some(function (key) {
                        return ['v','size','color','file'].indexOf(key) < 0;
                    }) || (Object.prototype.hasOwnProperty.call(part, 'size') &&
                        (!Number.isInteger(part.size) || part.size < 12 || part.size > 24)) ||
                    (Object.prototype.hasOwnProperty.call(part, 'color') &&
                        (typeof part.color !== 'string' || !/^#[a-f0-9]{6}$/i.test(part.color))))
                    throw new Error('作品字体设置无效');
                if (!Object.prototype.hasOwnProperty.call(part, 'file')) return;
                var file = part.file;
                if (!packageFontMetaValid(file) || Object.keys(file).length !== 3 ||
                    !Object.prototype.hasOwnProperty.call(file,'format') ||
                    !Object.prototype.hasOwnProperty.call(file,'sha256') ||
                    !Object.prototype.hasOwnProperty.call(file,'byteLength')) throw new Error('作品字体描述无效');
                var existing = result.byHash[file.sha256];
                if (existing && (existing.format !== file.format || existing.byteLength !== file.byteLength))
                    throw new Error('同一 SHA 的作品字体描述冲突');
                if (!existing) existing = result.byHash[file.sha256] = {
                    format: file.format, byteLength: file.byteLength, refs: []
                };
                existing.refs.push(pkg.id);
            });
        } catch (e) { result.errors.push('主题作品目录无法验证：' + e.message); }
        return result;
    }
    function analyzePackageFontIntegrity(snap, stores) {
        var refs = packageFontReferences(snap), errors = refs.errors.slice(), found = Object.create(null);
        if (stores && !Object.prototype.hasOwnProperty.call(snap || {}, 'maomao_theme_packages_v2'))
            errors.push('主题字体附件库缺少对应作品目录');
        if (stores && !Array.isArray(stores.fonts)) errors.push('主题字体附件库结构无效');
        var records = stores && Array.isArray(stores.fonts) ? stores.fonts : [];
        var total = 0;
        records.forEach(function (rec) {
            var expected = rec && refs.byHash[rec.sha256];
            if (!packageFontMetaValid(rec) || rec.binaryStorage !== 'bytes-v1' ||
                !packageFontRefsValid(rec.refs) || !packageFontRecordKeys(rec, true) || !expected || found[rec.sha256] ||
                rec.format !== expected.format || rec.byteLength !== expected.byteLength ||
                rec.refs.length !== expected.refs.length || expected.refs.some(function (id) { return rec.refs.indexOf(id) < 0; }) ||
                rec.__blobMime_bytes !== packageFontMime(rec.format) ||
                !base64PayloadValid(rec.bytes) || base64DecodedLength(rec.bytes) !== rec.byteLength) {
                errors.push('主题作品字体附件/引用无效：' + String(rec && rec.sha256 || '未知'));
                return;
            }
            total += rec.byteLength;
            found[rec.sha256] = true;
        });
        if (total > FONT_STORE_MAX_BYTES) errors.push('主题作品字体附件总量超过备份上限');
        Object.keys(refs.byHash).forEach(function (sha) {
            if (!found[sha]) errors.push('主题作品缺少字体原始附件：' + sha);
        });
        return errors;
    }
    // 在导入前真正验证内容 SHA；不能仅相信清单的字符串或长度。
    async function verifyPackageFontHashes(idb) {
        var stores = idb && idb['maomao-theme-package-fonts'];
        var errors = [];
        var attachments = stores && Array.isArray(stores.fonts) ? stores.fonts : [];
        for (var i = 0; i < attachments.length; i++) {
            var rec = attachments[i];
            try {
                if (!packageFontMetaValid(rec) || !base64PayloadValid(rec.bytes) ||
                    base64DecodedLength(rec.bytes) !== rec.byteLength ||
                    !packageFontRecordKeys(rec, true)) throw new Error('附件字段或字节长度不一致');
                var binary = base64ToBytes(rec.bytes);
                if (!packageFontHeaderValid(binary, rec.format) || await packageFontSha(binary) !== rec.sha256)
                    throw new Error('SHA-256 或字体文件格式不一致');
            } catch (e) { errors.push('主题作品字体附件验证失败：' + e.message); }
        }
        var presets = idb && idb['maomao-font-presets'];
        presets = presets && Array.isArray(presets.presets) ? presets.presets : [];
        for (var j = 0; j < presets.length; j++) {
            var font = presets[j];
            if (!font || font.binaryStorage !== 'bytes-v1') continue;
            try {
                if (!activeByteFontEncoded(font) ||
                    (font.themePackageSha && font.themePackageSha !== font.__blobSha_bytes))
                    throw new Error('字体预设字节或 SHA 描述无效');
                var fontBinary = base64ToBytes(font.bytes);
                if (!packageFontHeaderValid(fontBinary,font.format,!font.themePackageSha) ||
                    await packageFontSha(fontBinary) !== font.__blobSha_bytes)
                    throw new Error('字体预设 SHA-256 或文件格式不一致');
            } catch (e) { errors.push('活动字体预设附件验证失败：' + e.message); }
        }
        return errors;
    }

    function analyzeFontIntegrity(stores) {
        var result = { missingBlobs: [], errors: [] };
        stores = stores && typeof stores === 'object' ? stores : {};
        var presets = Array.isArray(stores.presets) ? stores.presets : [];
        presets.forEach(function (rec) {
            if (!rec || rec.id == null) return;
            if (localUrlFontPreset(rec)) return;
            if (rec.binaryStorage === 'bytes-v1' && activeByteFontEncoded(rec)) return;
            if (rec.binaryStorage != null || rec.bytes != null || !base64PayloadValid(rec.blob)) result.missingBlobs.push(String(rec.id));
        });
        result.missingBlobs = uniqueStrings(result.missingBlobs);
        if (result.missingBlobs.length)
            result.errors.push('字体预设缺少二进制：' + result.missingBlobs.length + ' 个（'
                + result.missingBlobs.slice(0, 5).join('、')
                + (result.missingBlobs.length > 5 ? ' 等' : '') + '）');
        return result;
    }

    // 同时服务于导出（检查即将写进备份的内容）和导入（检查备份文件）。
    function momentImageHeaderValid(bytes, mime) {
        if (!bytes || bytes.length < 4) return false;
        var ascii = function(start, count) { return String.fromCharCode.apply(null, Array.from(bytes.slice(start, start+count))); };
        if (mime === 'image/png') return bytes.length >= 24 && bytes[0] === 137 && ascii(1,3)==='PNG' && bytes[4]===13 && bytes[5]===10 && bytes[6]===26 && bytes[7]===10;
        if (mime === 'image/jpeg') return bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
        if (mime === 'image/gif') return bytes.length>=13 && /^(GIF87a|GIF89a)$/.test(ascii(0,6));
        if (mime === 'image/webp') return bytes.length>=12 && ascii(0,4)==='RIFF' && ascii(8,4)==='WEBP';
        return false;
    }
    function momentAssetRefs(raw) {
        if (raw == null || raw === '') return [];
        var posts=JSON.parse(raw),refs=[];
        if(!Array.isArray(posts))throw Error('朋友圈列表不可读');
        posts.forEach(function(post){
            if(!post)return;
            if(post.imageAssetIds==null){if(post.mediaItemsV1!=null)throw Error('动态照片缺少原图');return;}
            if(!Array.isArray(post.imageAssetIds))throw Error('朋友圈图片引用不可读');
            var items=post.mediaItemsV1;
            if(items!=null&&(!Array.isArray(items)||items.length!==post.imageAssetIds.length||items.length>9))throw Error('动态照片列表不完整');
            post.imageAssetIds.forEach(function(id,index){
                if(!post.id||typeof id!=='string'||!/^as_[A-Z2-7]{32}$/.test(id))throw Error('朋友圈图片引用无效');
                refs.push({id:id,ownerId:String(post.id),kind:'image'});
                if(items==null)return;
                var row=items[index];
                if(!row||row.photoAssetId!==id||!['image','livePhoto'].includes(row.kind))throw Error('动态照片槽位不一致');
                if(row.kind==='image'){if(row.livePhoto!=null)throw Error('普通图槽不应含动态视频');return;}
                var x=row.livePhoto;
                if(!x||x.version!==1||!(x.source==='paired-files'||(x.source==='android-motion-jpeg-v1'&&x.mime==='video/mp4'))||!/^as_[A-Z2-7]{32}$/.test(x.videoAssetId||'')||x.videoAssetId===id||
                    !Number.isInteger(x.durationMs)||x.durationMs<500||x.durationMs>6000||!/^video\/(mp4|quicktime)$/.test(x.mime||''))throw Error('动态照片视频引用无效');
                if(x.source==='android-motion-jpeg-v1')refs[refs.length-1].mime='image/jpeg';
                refs.push({id:x.videoAssetId,ownerId:String(post.id),kind:'video',mime:x.mime});
            });
        });
        return refs;
    }
    function momentAssetsComplete(raw,stores) {
        try {
            var refs=momentAssetRefs(raw);
            if(!refs.length)return true;
            stores=stores||{};
            var assets=new Map((stores.assets||[]).filter(Boolean).map(function(row){return [row.assetId,row];}));
            var blobs=new Map((stores.blobs||[]).filter(Boolean).map(function(row){return [row.assetId,row];}));
            var links=new Map((stores.refs||[]).filter(Boolean).map(function(row){return [row.assetId,row];}));
            return refs.every(function(ref){
                var meta=assets.get(ref.id),blob=blobs.get(ref.id),row=links.get(ref.id);
                if(!meta||!(ref.mime?meta.mimeType===ref.mime:/^image\/(png|jpeg|webp|gif)$/.test(meta.mimeType||''))||!blob||!musicBackupBlobEncoded(blob.blob)||!row)return false;
                var bytes=blob.blob.length/4*3-(blob.blob.endsWith('==')?2:blob.blob.endsWith('=')?1:0);
                if(!Number.isSafeInteger(meta.size)||meta.size<=0||meta.size!==bytes||meta.size>(ref.kind==='video'?12:8)*1024*1024)return false;
                if((blob.mimeType&&blob.mimeType!==meta.mimeType)||(blob.__blobMime_blob&&blob.__blobMime_blob!==meta.mimeType))return false;
                return (Array.isArray(row.refs)?row.refs:[row]).some(function(owner){return owner&&owner.ownerType==='moment-image'&&owner.ownerId===ref.ownerId;});
            });
        }catch(e){return false;}
    }
    async function verifyMomentImages(snap,idb) {
        if(!snap||snap.moments==null)return [];
        try{
            var refs=momentAssetRefs(snap.moments);
            if(!refs.length)return [];
            var stores=idb&&idb['maomao-assets'];
            if(!momentAssetsComplete(snap.moments,stores))return ['朋友圈原图、元数据或所属动态引用不完整'];
            var assets=new Map(stores.assets.map(function(row){return [row.assetId,row];}));
            var blobs=new Map(stores.blobs.map(function(row){return [row.assetId,row];}));
            var verified=new Set();
            for(var ref of refs){
                if(verified.has(ref.id))continue;
                var meta=assets.get(ref.id),blob=blobs.get(ref.id),bytes=base64ToBytes(blob.blob);
                if(!(ref.kind==='video'?chatLiveVideoHeader(bytes):momentImageHeaderValid(bytes,meta.mimeType)))throw Error('图片或动态视频格式不一致');
                var hex=await packageFontSha(bytes),alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',id='as_',acc=0,bits=0;
                for(var i=0;i<40;i+=2){acc=(acc<<8)|parseInt(hex.slice(i,i+2),16);bits+=8;while(bits>=5){bits-=5;id+=alphabet[(acc>>>bits)&31];}}
                if(id!==ref.id||(meta.hash&&meta.hash!==id.slice(3)))throw Error('原图SHA-256不一致');
                verified.add(ref.id);
            }
            return [];
        }catch(e){return ['朋友圈原图验证失败：'+e.message];}
    }
    function analyzeBackupMedia(snap, indexedDBData) {
        snap = snap && typeof snap === 'object' ? snap : {};
        var idb = indexedDBData && typeof indexedDBData === 'object' ? indexedDBData : {};
        var result = { errors: [], warnings: [],
            missingAudio: [], missingImages: [], missingFonts: [], missingStickers: [] };

        var mediaStores = idb['maomao-media-store'] || {};
        var audio = Array.isArray(mediaStores.audio) ? mediaStores.audio : [];
        var audioIds = Object.create(null);
        audio.forEach(function (rec) {
            if (!rec || rec.id == null) return;
            if (!base64PayloadValid(rec.blob)) {
                result.missingAudio.push(String(rec.id));
                return;
            }
            audioIds[String(rec.id)] = true;
        });
        if (snap.music_local_tracks) {
            try {
                var catalog = JSON.parse(snap.music_local_tracks);
                if (!Array.isArray(catalog)) throw new Error('invalid catalog');
                catalog.forEach(function (track) {
                    if (track && track.id && track.source === 'local' && !audioIds[String(track.id)])
                        result.missingAudio.push(String(track.id));
                });
            } catch (e) {
                result.errors.push('music_local_tracks 无法解析，无法确认本地歌曲是否可恢复');
            }
        }

        var assetStores = idb['maomao-assets'] || {};
        var assetBlobs = Array.isArray(assetStores.blobs) ? assetStores.blobs : [];
        var assetBlobIds = Object.create(null);
        assetBlobs.forEach(function (rec) {
            if (rec && rec.assetId != null && base64PayloadValid(rec.blob))
                assetBlobIds[String(rec.assetId)] = true;
        });
        var coverRefs = [];
        if (snap.music_cover_assets_v1) {
            try {
                var covers = JSON.parse(snap.music_cover_assets_v1);
                if (!covers || typeof covers !== 'object' || Array.isArray(covers))
                    throw new Error('invalid covers');
                Object.keys(covers).forEach(function (key) {
                    if (covers[key]) coverRefs.push(String(covers[key]));
                });
            } catch (e) {
                result.errors.push('music_cover_assets_v1 无法解析，音乐封面引用不可验证');
            }
        }
        if (snap.music_background_asset_v1) coverRefs.push(String(snap.music_background_asset_v1));
        if(!liveBackgroundAssetsComplete(snap.maomao_live_bg_v2,assetStores))result.errors.push('直播背景原图、元数据或对应房间引用不完整');
        if(!momentAssetsComplete(snap.moments,assetStores))result.errors.push('朋友圈原图、元数据或所属动态引用不完整');
        coverRefs.forEach(function (id) {
            if (!assetBlobIds[id]) result.missingImages.push(id);
        });

        var assetCheck = analyzeAssetIntegrity(assetStores);
        assetCheck.errors.forEach(function (msg) { result.errors.push(msg); });

        // 贴纸只保存 mediaKey，原始图片在 maomao-media-store/wallpapers。
        // 备份若缺少对应记录，恢复后贴纸会是空图，必须在写入前拦下。
        var wallpaperRows = Array.isArray(mediaStores.wallpapers) ? mediaStores.wallpapers : [];
        var wallpaperKeys = Object.create(null);
        wallpaperRows.forEach(function (rec) {
            if (!rec || rec.__key == null) return;
            var raw = rec.__value;
            var dataUrl = typeof raw === 'string' ? raw : (raw && typeof raw === 'object' ? raw.dataUrl : '');
            if (typeof dataUrl === 'string' && /^data:image\//i.test(dataUrl) && dataUrl.length > 64) {
                wallpaperKeys[String(rec.__key)] = true;
            }
        });
        if (snap.sticker_libraries) {
            try {
                var stickerLibraries = JSON.parse(snap.sticker_libraries);
                if (!Array.isArray(stickerLibraries)) throw new Error('invalid sticker libraries');
                stickerLibraries.forEach(function (library) {
                    if (!library || !Array.isArray(library.stickers)) return;
                    library.stickers.forEach(function (sticker) {
                        if (!sticker || !sticker.mediaKey) return;
                        var key = String(sticker.mediaKey);
                        // 旧版 saveByKey 失败时会退回 localStorage 同名键。
                        if (!wallpaperKeys[key] && typeof snap[key] !== 'string') result.missingStickers.push(key);
                    });
                });
            } catch (e) {
                result.errors.push('sticker_libraries 无法解析，贴纸媒体引用不可验证');
            }
        }

        analyzePackageFontIntegrity(snap, idb['maomao-theme-package-fonts']).forEach(function (msg) {
            result.errors.push(msg);
        });
        var fontCheck = analyzeFontIntegrity(idb['maomao-font-presets'] || {});
        fontCheck.missingBlobs.forEach(function (id) { result.missingFonts.push(id); });
        fontCheck.errors.forEach(function (msg) { result.errors.push(msg); });

        // 悬空的 active_font_preset_id 不阻断恢复（恢复后会清理），但必须列出来。
        var activeFont = snap.active_font_preset_id;
        if (activeFont) {
            var presets = ((idb['maomao-font-presets'] || {}).presets) || [];
            var presetIds = Object.create(null);
            (Array.isArray(presets) ? presets : []).forEach(function (rec) {
                if (rec && rec.id != null) presetIds[String(rec.id)] = true;
            });
            if (!presetIds[String(activeFont)]) {
                result.warnings.push('active_font_preset_id 指向的字体预设不在备份中：' + String(activeFont));
            }
        }

        result.missingAudio = uniqueStrings(result.missingAudio);
        result.missingImages = uniqueStrings(result.missingImages);
        result.missingFonts = uniqueStrings(result.missingFonts);
        result.missingStickers = uniqueStrings(result.missingStickers);
        if (result.missingAudio.length)
            result.errors.push('本地音频缺少可恢复的原始字节：' + result.missingAudio.length + ' 首（'
                + result.missingAudio.slice(0, 5).join('、')
                + (result.missingAudio.length > 5 ? ' 等' : '') + '）');
        if (result.missingImages.length)
            result.errors.push('音乐封面/背景缺少原始图片：' + result.missingImages.length + ' 项（'
                + result.missingImages.slice(0, 5).join('、')
                + (result.missingImages.length > 5 ? ' 等' : '') + '）');
        if (result.missingStickers.length)
            result.errors.push('贴纸缺少可恢复的原始图片：' + result.missingStickers.length + ' 项（'
                + result.missingStickers.slice(0, 5).join('、')
                + (result.missingStickers.length > 5 ? ' 等' : '') + '）');
        result.errors = uniqueStrings(result.errors);
        result.warnings = uniqueStrings(result.warnings);
        return result;
    }

    // 在恢复任何数据之前执行。返回结构化报告，调用方必须在写入前检查 ok。
    function validateBackupPayload(obj, scope) {
        var report = {
            ok: true, errors: [], warnings: [],
            account: { backupId: '', currentId: '', mismatch: false },
            stats: { localStorage: 0, databases: 0, records: 0, blobs: 0 }
        };
        function fail(msg) { report.errors.push(msg); }
        function warn(msg) { report.warnings.push(msg); }

        var meta = (obj && obj.__backup) || {};
        var manifest = meta.manifest && typeof meta.manifest === 'object' ? meta.manifest : null;
        if (!manifest) warn('备份缺少完整性清单，只能按文件内容校验');

        var data = (obj && obj.data && typeof obj.data === 'object') ? obj.data : {};
        var dataKeys = Object.keys(data);
        dataKeys.forEach(function (key) {
            if (typeof data[key] !== 'string') fail('localStorage 键 ' + key + ' 的值不是字符串');
        });
        report.stats.localStorage = dataKeys.length;
        if (typeof meta.count === 'number' && meta.count !== dataKeys.length)
            fail('备份元信息 count=' + meta.count + ' 与实际 ' + dataKeys.length + ' 项不一致');

        if (manifest) {
            if (manifest.localStorage && Array.isArray(manifest.localStorage.keys)) {
                var expectedKeys = manifest.localStorage.keys.slice().sort();
                var actualKeys = dataKeys.slice().sort();
                var missingKeys = expectedKeys.filter(function (key) { return actualKeys.indexOf(key) < 0; });
                var extraKeys = actualKeys.filter(function (key) { return expectedKeys.indexOf(key) < 0; });
                if (missingKeys.length || extraKeys.length) {
                    fail('备份清单与实际 localStorage 不一致（缺失 ' + missingKeys.length
                        + ' 项，多出 ' + extraKeys.length + ' 项）');
                }
            }
            var backupAccount = manifest.account;
            if (backupAccount && typeof backupAccount === 'object') backupAccount = backupAccount.id;
            report.account.backupId = typeof backupAccount === 'string' ? backupAccount : '';
        }
        report.account.currentId = currentAccountId();
        report.account.mismatch = !!(report.account.backupId && report.account.currentId &&
            report.account.backupId !== report.account.currentId);
        if (manifest && !report.account.backupId)
            warn('备份未记录账号归属，无法确认是否来自当前账号');

        if (backupMaskMismatch(manifest && manifest.account)) fail('备份属于其他面具或原历史归属未明确，请切回对应面具后再恢复');
        var idb = (obj && obj.indexedDB && typeof obj.indexedDB === 'object') ? obj.indexedDB : {};
        var targets = backupTargets(scope);
        var targetMap = Object.create(null);
        targets.forEach(function (target) { targetMap[target.db] = target; });
        var idbMeta = meta.indexedDB && typeof meta.indexedDB === 'object' ? meta.indexedDB : null;

        Object.keys(idb).forEach(function (dbName) {
            var target = targetMap[dbName];
            if (!target) { fail('备份含未登记的 IndexedDB 库：' + dbName); return; }
            var dbData = idb[dbName];
            if (!dbData || typeof dbData !== 'object' || Array.isArray(dbData)) {
                fail('IndexedDB 库 ' + dbName + ' 结构无效');
                return;
            }
            var defs = Object.create(null);
            target.stores.forEach(function (def) { defs[def.store] = def; });
            var storeNames = Object.keys(dbData);

            storeNames.forEach(function (storeName) {
                var def = defs[storeName];
                // 旧 themes 备份无本地歌曲时可能带 audio:[]；仅容许这个空占位，
                // 恢复目标已不包含 audio，因此绝不会清空/触碰现存歌曲。
                if (!def && scope === 'themes' && dbName === 'maomao-media-store' &&
                    storeName === 'audio' && Array.isArray(dbData[storeName]) && !dbData[storeName].length) return;
                if (!def) { fail('数据库 ' + dbName + ' 含未登记的 store：' + storeName); return; }
                var records = dbData[storeName];
                if (!Array.isArray(records)) {
                    fail(dbName + '.' + storeName + ' 不是记录数组');
                    return;
                }
                var seen = Object.create(null);
                records.forEach(function (rec, index) {
                    var where = dbName + '.' + storeName + '[' + index + ']';
                    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
                        fail(where + ' 不是有效记录');
                        return;
                    }
                    var value = rec;
                    var key;
                    if (def.keyPath) {
                        key = rec[def.keyPath];
                    } else {
                        if (!Object.prototype.hasOwnProperty.call(rec, '__key') ||
                            !Object.prototype.hasOwnProperty.call(rec, '__value')) {
                            fail(where + ' 缺少 __key/__value 包装');
                            return;
                        }
                        key = rec.__key;
                        value = rec.__value;
                        if (!value || typeof value !== 'object' || Array.isArray(value)) {
                            fail(where + ' 的 __value 不是有效对象');
                            return;
                        }
                    }
                    var keyValid = (typeof key === 'string' && key.length > 0) ||
                        (typeof key === 'number' && isFinite(key));
                    if (!keyValid) {
                        fail(where + ' 缺少有效主键 ' + (def.keyPath || '__key'));
                        return;
                    }
                    var keyId = typeof key + ':' + String(key);
                    if (seen[keyId]) {
                        fail(dbName + '.' + storeName + ' 主键重复：' + String(key));
                        return;
                    }
                    seen[keyId] = true;
                    (def.blobFields || []).forEach(function (field) {
                        if (dbName === 'maomao-font-presets' && storeName === 'presets') {
                            if (localUrlFontPreset(value)) return;
                            if (value.binaryStorage === 'bytes-v1') {
                                if (field === 'blob') return;
                                if (!activeByteFontEncoded(value)) { fail(where + ' 字节字体预设结构无效'); return; }
                            } else if (field === 'bytes') return; // old Blob preset
                        }
                        if (!Object.prototype.hasOwnProperty.call(value, field) || value[field] == null) {
                            fail(where + ' 缺少二进制字段 ' + field);
                            return;
                        }
                        if (!base64PayloadValid(value[field])) {
                            fail(where + ' 的 ' + field + ' 不是有效 base64');
                            return;
                        }
                        report.stats.blobs++;
                        var mimeKey = '__blobMime_' + field;
                        if (Object.prototype.hasOwnProperty.call(value, mimeKey) &&
                            (typeof value[mimeKey] !== 'string' || !value[mimeKey])) {
                            fail(where + ' 的 ' + mimeKey + ' 无效');
                        }
                    });
                });
                report.stats.records += records.length;
            });

            if (manifest && manifest.databases && manifest.databases[dbName]) {
                var dbManifest = manifest.databases[dbName];
                if (!dbManifest.included) fail('备份清单把 ' + dbName + ' 标记为未纳入，但文件中仍有该库');
                if (typeof dbManifest.version === 'number' && target.version) {
                    if (dbManifest.version > target.version) {
                        fail('备份中 ' + dbName + ' 的版本 ' + dbManifest.version
                            + ' 比当前应用（' + target.version + '）新，拒绝恢复');
                    } else if (dbManifest.version < target.version) {
                        warn('备份中 ' + dbName + ' 的版本 ' + dbManifest.version
                            + ' 较旧（当前 ' + target.version + '），将按兼容结构恢复');
                    }
                }
                if (dbManifest.stores && typeof dbManifest.stores === 'object') {
                    var expectedStores = Object.keys(dbManifest.stores);
                    var missingStores = expectedStores.filter(function (sn) { return storeNames.indexOf(sn) < 0; });
                    var extraStores = storeNames.filter(function (sn) { return expectedStores.indexOf(sn) < 0; });
                    if (missingStores.length || extraStores.length) {
                        fail('备份清单与 ' + dbName + ' 的 store 不一致（缺失 '
                            + (missingStores.join('、') || '无') + '；多出 '
                            + (extraStores.join('、') || '无') + '）');
                    } else {
                        expectedStores.forEach(function (sn) {
                            if (dbManifest.stores[sn] !== dbData[sn].length) {
                                fail('备份清单与 ' + dbName + '.' + sn + ' 的记录数不一致（清单 '
                                    + dbManifest.stores[sn] + '，实际 ' + dbData[sn].length + '）');
                            }
                        });
                    }
                }
            }
        });

        if (manifest && manifest.databases && typeof manifest.databases === 'object') {
            Object.keys(manifest.databases).forEach(function (dbName) {
                var dbManifest = manifest.databases[dbName] || {};
                if (!targetMap[dbName]) { fail('备份清单含未登记的数据库：' + dbName); return; }
                if (dbManifest.included && !idb[dbName])
                    fail('备份清单声明包含 ' + dbName + '，但文件中缺少该库');
                if (!dbManifest.included && idb[dbName])
                    fail('备份清单声明未包含 ' + dbName + '，但文件中存在该库');
            });
        }
        if (idbMeta) {
            Object.keys(idbMeta).forEach(function (dbName) {
                var actual = 0;
                if (idb[dbName]) Object.keys(idb[dbName]).forEach(function (sn) {
                    actual += Array.isArray(idb[dbName][sn]) ? idb[dbName][sn].length : 0;
                });
                if (idbMeta[dbName] !== actual) {
                    fail('备份元信息中 ' + dbName + ' 的记录数 ' + idbMeta[dbName]
                        + ' 与实际 ' + actual + ' 不一致');
                }
            });
        }

        var media = analyzeBackupMedia(data, idb);
        media.errors.forEach(fail);
        media.warnings.forEach(warn);

        report.stats.databases = Object.keys(idb).length;
        report.ok = report.errors.length === 0;
        return report;
    }

    function backupValidationMessage(report) {
        var errors = report && report.errors ? report.errors : [];
        if (!errors.length) return '';
        var shown = errors.slice(0, 3).join('；');
        return '备份校验失败（' + errors.length + ' 项）：' + shown
            + (errors.length > 3 ? ' 等' : '');
    }

    // 先为每个将被覆盖的库建立 IndexedDB 恢复点，再逐个恢复。
    // 任一库失败：已处理过的库全部按恢复点回滚，并保留恢复点供人工处理。
    // 全部成功：删除本次恢复点。
    async function prepareIndexedDBRestorePoint(targets, incomingIndexedDB) {
        var result = { ok: true, entries: [], restorePointFailed: '' };
        for (var i = 0; i < targets.length; i++) {
            var target = targets[i];
            if (!incomingIndexedDB || !incomingIndexedDB[target.db]) continue;
            var dump = await dumpDatabase(target.db, target.version, target.stores,
                { includeEmptyStores: true });
            if (!dump || dump.atomicExportFailed || dump.skipped.length) {
                result.ok = false;
                result.restorePointFailed = target.db + (dump && dump.skipped.length
                    ? '（当前记录未能完整读取：' + dump.skipped[0].reason + '）'
                    : '（当前数据读取失败）');
                break;
            }
            var role = 'pre-import-idb:' + target.db;
            try {
                await rpWriteSnapshot({ db: target.db, version: target.version, data: dump.data }, role);
                var readBack = await rpReadSnapshot(role);
                if (!readBack || !readBack.snap || !readBack.snap.data ||
                    typeof readBack.snap.data !== 'object') {
                    throw new Error('恢复点回读校验失败');
                }
                result.entries.push({ role: role, target: target, snap: readBack.snap });
            } catch (e) {
                result.ok = false;
                result.restorePointFailed = target.db + '（' + ((e && e.message) || '恢复点写入失败') + '）';
                break;
            }
        }
        if (!result.ok) {
            result.entries.forEach(function (entry) { rpDeleteRole(entry.role); });
            result.entries = [];
        }
        return result;
    }

    async function restoreIndexedDBWithRollback(targets, incomingIndexedDB, mergeOnly, prepared) {
        var result = {
            ok: true, written: 0, skipped: 0,
            failed: [], rollbackErrors: [], restorePointFailed: '', entries: []
        };
        var prep = prepared || await prepareIndexedDBRestorePoint(targets, incomingIndexedDB);
        if (!prep.ok) {
            result.ok = false;
            result.restorePointFailed = prep.restorePointFailed;
            return result;
        }
        var entries = prep.entries;

        var completed = [];
        for (var j = 0; j < entries.length; j++) {
            var entry = entries[j];
            try {
                var res = await restoreDatabase(entry.target.db, entry.target.version,
                    entry.target.stores, incomingIndexedDB[entry.target.db], mergeOnly, true);
                result.written += res.written;
                result.skipped += res.skipped;
                completed.push(entry);
            } catch (e) {
                result.ok = false;
                result.failed.push(entry.target.db + '（' + ((e && e.message) || '未知错误') + '）');
                // restoreDatabase 每个 store 一个独立事务。失败库只有在"已有前序 store 提交成功"
                // 时才需要回滚（否则事务 abort 后自身数据未变，回滚是多余且可能再次失败的）。
                // 只回滚确有 store 被覆盖的失败库，精确修复跨 store 数据不一致，同时避免无谓回滚。
                var committed = (e && e.__committedStores) || [];
                if (committed.length) completed.push(entry);
                break;
            }
        }

        if (!result.ok) {
            for (var r = completed.length - 1; r >= 0; r--) {
                var rollback = completed[r];
                try {
                    await restoreDatabase(rollback.target.db, rollback.snap.version,
                        rollback.target.stores, rollback.snap.data, false, true);
                } catch (e) {
                    result.rollbackErrors.push(rollback.target.db + '（'
                        + ((e && e.message) || '未知错误') + '）');
                }
            }
            // 保留恢复点：失败时用户仍可据此恢复或人工排查。
        } else {
            entries.forEach(function (item) { rpDeleteRole(item.role); });
        }
        result.entries = entries;
        return result;
    }

    function handleImportFile(file) {
        var requestedScope = arguments[1];
        var ownerAtSelection = currentAccountId(), maskAtSelection = activeBackupMaskId();
        function sameOwner() {
            return currentAccountId() === ownerAtSelection && activeBackupMaskId() === maskAtSelection;
        }
        if (!file) return;
        if (musicBackupPendingClear()) { musicBackupBlockedMessage(); return; }
        var reader = new FileReader();
        reader.onload = async function (ev) {
            var task=function(){return musicBackupExclusive(async function(){
            var obj;
            try { obj = JSON.parse(String(ev.target.result)); }
            catch (e) { toast('导入失败：文件不是合法 JSON'); return; }
            if (musicBackupContainsInternal(obj)) { toast('此备份包含未完成的音乐清理记录，已拒绝导入；请恢复原设备后重新导出'); return; }
            var err = validateBackup(obj);
            if (err) { toast('导入失败：' + err); return; }
            if (isRescueOnlyBackup(obj)) {
                // 纯盲区救援备份：先验完整性，再明示保留文件；绝不按普通
                // 恢复执行（空 data 会清空本机），本机数据不触碰。
                var rescueReport = await verifyBackupChecksums(obj);
                if (rescueReport.verdict === 'corrupt'
                        || rescueReport.verdict === 'unverifiable') {
                    toast('导入失败：救援备份完整性校验未通过（'
                        + rescueReport.problems.slice(0, 3).join('；')
                        + '），本机数据未改动');
                    return;
                }
                var rescueBlind = obj.blindSpot && typeof obj.blindSpot === 'object'
                    ? Object.keys(obj.blindSpot).length : 0;
                var rescueCoverage = obj.__backup.manifest
                    && obj.__backup.manifest.coverage;
                toast('这是仅含不可见旧存量的救援备份（blindSpot ' + rescueBlind
                    + ' 项'
                    + (rescueCoverage && rescueCoverage.blindIndexedDB > 0
                        ? '，另有 ' + rescueCoverage.blindIndexedDB
                            + ' 个单代 IndexedDB 库未收存内容' : '')
                    + '），不会自动恢复，也未改动本机数据。请保留此文件，'
                    + '待命名空间收敛后处理');
                return;
            }
            var scope = obj.__backup.scope || '';
            if (requestedScope && scope !== requestedScope) {
                toast('导入失败：文件分类与当前选择不一致'); return;
            }
            if (!requestedScope && scope) {
                toast('分类备份请使用「恢复所选模块」，避免误覆盖全量数据'); return;
            }
            if (obj.__backup.complete === false) {
                toast('这份备份不完整，已阻止自动恢复。请先保存完整备份，避免覆盖现有数据'); return;
            }
            if (backupMissingMusicBytes(obj)) {
                toast('旧备份没有本地歌曲原始音频，已禁止恢复，避免覆盖现有歌曲'); return;
            }
            if (backupMissingMusicImages(obj)) {
                toast('备份缺少音乐封面或自定义背景原图（音乐／直播），已阻止恢复以保护原素材'); return;
            }

            // B04-05：恢复前校验全部数据。此步骤在任何 confirm、恢复点写入
            // 或 localStorage / IndexedDB 修改之前完成；校验失败直接退出，
            // 目标库不会被清空或覆盖。
            var payloadReport = validateBackupPayload(obj, scope);
            if (!payloadReport.ok) {
                toast(backupValidationMessage(payloadReport)); return;
            }
            var hashAccountId = currentAccountId();
            var portraits=obj.indexedDB && obj.indexedDB['mao-couple-personal-portrait'];
            if(portraits && (!Array.isArray(portraits.personal) ||
                !portraits.personal.every(function(row){return validCouplePortrait(row,hashAccountId);}) ||
                new Set(portraits.personal.map(function(row){return row.__key;})).size!==portraits.personal.length)){
                toast('情侣照片内容或账号归属异常，已取消恢复');return;
            }
            var packageHashErrors = (await verifyPackageFontHashes(obj.indexedDB)).concat(await verifyLiveBackgroundContent(obj.data, obj.indexedDB, hashAccountId),await verifyMomentImages(obj.data,obj.indexedDB),await verifyChatLivePhotos(obj.data,obj.indexedDB,hashAccountId));
            packageHashErrors=packageHashErrors.concat(verifyReaderBackupOwnership(obj.data,obj.indexedDB,hashAccountId));
            if (currentAccountId() !== hashAccountId) {
                toast('校验期间账号已切换，已取消恢复'); return;
            }
            if (packageHashErrors.length) {
                payloadReport.errors.push.apply(payloadReport.errors, packageHashErrors);
                payloadReport.ok = false;
                toast(backupValidationMessage(payloadReport)); return;
            }
            // 校验和复算同样在触碰任何本机数据之前：不一致直接拒绝；
            // 旧备份无校验和则在确认文案里明示无法验证完整性。
            var checksumReport = await verifyBackupChecksums(obj);
            if (currentAccountId() !== hashAccountId) { toast('校验期间账号已切换，已取消恢复'); return; }
            if (checksumReport.verdict === 'corrupt' || checksumReport.verdict === 'unverifiable') {
                toast('导入失败：备份完整性校验未通过（'
                    + checksumReport.problems.slice(0, 3).join('；')
                    + '），本机数据未改动');
                return;
            }
            if (payloadReport.account.mismatch) {
                var crossAccountOk = confirm('这份备份属于账号 ' + payloadReport.account.backupId
                    + '，本机当前账号是 ' + payloadReport.account.currentId
                    + '。\n\n继续会把另一个账号的数据恢复到本机当前账号。确定继续？');
                if (!crossAccountOk) { toast('已取消导入，本机数据未改动'); return; }
            }

            // Never import auth/session secrets from an old or externally supplied archive.
            var incoming = Object.create(null);
            Object.keys(obj.data).forEach(function(k) {
                if (!neverBackupKey(k) && !maskControlKey(k)) incoming[k] = obj.data[k];
            });
            var count = Object.keys(incoming).length;
            var label = obj.__backup.exportedAt ? '（导出于 ' + String(obj.__backup.exportedAt).slice(0, 10) + '）' : '';
            // 显示 IndexedDB 概览（schema 2 备份）
            var idbMeta = obj.__backup.indexedDB;
            var idbTotal = 0;
            if (idbMeta && typeof idbMeta === 'object') {
                Object.keys(idbMeta).forEach(function (k) { idbTotal += (idbMeta[k] || 0); });
            }
            var promptText = scope
                ? '只恢复「' + backupRegistry().get(scope).label + '」模块（本机数据 ' + count + ' 项'
                  + (idbTotal ? '，共享媒体 ' + idbTotal + ' 项' : '') + '）' + label
                  + '。\\n\\n不会清空其他模块。共享图片和字体按记录合并，但同名记录可能更新。'
                  + '导入前会校验全部数据并为 localStorage 与将覆盖的 IndexedDB 建立本机恢复点。确定继续？'
                : '将用备份覆盖当前全部数据（localStorage ' + count + ' 项'
                  + (idbTotal ? '，IndexedDB ' + idbTotal + ' 项' : '') + '）' + label
                  + '。\\n\\n导入前会校验全部数据，并为 localStorage 与将覆盖的 IndexedDB 建立本机恢复点；'
                  + '任一步失败会自动回滚。确定继续？';
            if (checksumReport.verdict === 'legacy-no-checksums')
                promptText += '\\n\\n注意：这份备份没有校验和，无法验证文件是否损坏或被改动。';
            else if (!checksumReport.manifestCovered)
                promptText += '\\n\\n注意：这份备份的校验和不覆盖 manifest 清单字段，'
                    + '账号归属与完整性标记无法验证。';
            if (checksumReport.secretKeysPresent > 0)
                promptText += '\\n\\n注意：文件含 ' + checksumReport.secretKeysPresent
                    + ' 项密钥类键，其值不在校验和覆盖内（防离线猜测），无法验证是否被改动。';
            var blindCount = obj.blindSpot && typeof obj.blindSpot === 'object'
                ? Object.keys(obj.blindSpot).length : 0;
            if (blindCount)
                promptText += '\\n\\n文件另含 ' + blindCount
                    + ' 项不可见旧存量（blindSpot 段），本次恢复不会自动应用它们，请保留此文件。';
            var importCoverage = obj.__backup.manifest
                && obj.__backup.manifest.coverage;
            if (importCoverage && importCoverage.blindIndexedDB > 0)
                promptText += '\\n\\n注意：导出时检测到 ' + importCoverage.blindIndexedDB
                    + ' 个不可见的单代 IndexedDB 库，其内容未收进此文件。';
            // Bind the confirmation to the same local state; another tab
            // may commit while the dialog is open.
            if (!sameOwner()) { toast('账号或面具已变化，请重新选择备份。'); return; }
            var current = snapshot(false, false, true);
            if (!confirm(promptText)) return;

            // 1. 建立本机恢复点：把当前 localStorage 快照写入独立 IndexedDB，
            //    写完立即读回并用 verifyRestore 对 localStorage 实际内容做校验。
            //    恢复点 DB 独立于三个业务库的 version，localStorage.clear() 炸不到它。
            if (!sameOwner()) { toast('账号或面具已变化，请重新选择备份。'); return; }
            var initialConflict = restoreConflict(incoming, scope, current);
            if (initialConflict) { toast('已中止导入：' + initialConflict); return; }
            var rpSnap = null;       // 从恢复点读回的真正快照
            var rpReady = false;
            try {
                await rpWriteSnapshot(current, RP_ROLE_PRE);
                var rpRec = await rpReadSnapshot(RP_ROLE_PRE);
                if (rpRec && rpRec.snap && typeof rpRec.snap === 'object'
                        && Object.keys(rpRec.snap).length === Object.keys(current).length) {
                    rpSnap = rpRec.snap;
                    rpReady = true;
                }
            } catch (e) {
                rpReady = false;
            }
            if (!rpReady) {
                toast('已中止导入：无法建立可回滚的恢复点，请检查 IndexedDB 存储空间');
                return;
            }
            // 恢复点建立后，额外做一次 verifyRestore——用从 DB 读回的快照对当前 localStorage 做实际比对。
            // 理论上此时 localStorage 就是 current 本身，应该 ok；若不 ok 说明 DB 存坏了，不能继续。
            var rpVerify = verifyRestore(rpSnap);
            if (!rpVerify.ok) {
                toast('已中止导入：恢复点校验失败（' + rpVerify.matched + '/' + rpVerify.total
                    + ' 项匹配），导入后可能无法完整恢复');
                return;
            }

            // 1.5 为即将被覆盖的 IndexedDB 库建立恢复点。此步骤失败时
            //     localStorage 和 IndexedDB 都还没动，直接中止。
            var selectedTargets = backupTargets(scope);
            var hasIncomingIdb = obj.__backup.schema >= 2 &&
                obj.indexedDB && typeof obj.indexedDB === 'object';
            var idbPrep = { ok: true, entries: [], restorePointFailed: '' };
            if (hasIncomingIdb) {
                idbPrep = await prepareIndexedDBRestorePoint(selectedTargets, obj.indexedDB);
                if (!idbPrep.ok) {
                    toast('已中止导入：无法为 ' + idbPrep.restorePointFailed
                        + ' 建立 IndexedDB 恢复点，本机数据未改动');
                    return;
                }
            }

            // 额外便利：下载一份安全备份文件到本地。成功与否不再阻断流程——
            // 即使下载失败，恢复点 DB 已经能保障回滚能力。
            var backupFileWarn = '';
            try {
                // The downloadable safety copy is deliberately sanitized;
                // login tokens and API keys stay on this device.
                downloadSnapshot(snapshot(true, true), 'auto-before-restore');
            } catch (e) {
                backupFileWarn = '（未能提供额外的安全备份文件，但已建立可回滚的恢复点）';
            }

            // 2. localStorage 覆盖写入；失败则从恢复点回滚后结束（IndexedDB 还没动）
            if (musicBackupPendingClear()) { musicBackupBlockedMessage(); return; }
            if (!sameOwner()) { toast('账号或面具已变化，已停止恢复。'); return; }
            var conflict = restoreConflict(incoming, scope, rpSnap);
            if (conflict) { toast('已中止导入：' + conflict); return; }
            var ok = restoreIncoming(incoming, scope, rpSnap);
            if (!ok) {
                // 回滚：直接用恢复点里读回来的快照，而不是内存里的 current
                var rpRollback = rpSnap;
                if (!rpRollback) {
                    // 不应走到（rpReady 已经保证过），保险起见
                    try {
                        var r = await rpReadSnapshot(RP_ROLE_PRE);
                        if (r && r.snap) rpRollback = r.snap;
                    } catch (e) {}
                }
                var rollbackOk = false;
                var verify = null;
                if (rpRollback) {
                    rollbackOk = restore(rpRollback);
                    verify = verifyRestore(rpRollback);
                } else {
                    verify = { ok: false, matched: 0, total: Object.keys(current).length, missing: Object.keys(current), mismatched: [] };
                }
                if (rollbackOk && verify.ok) {
                    toast('导入失败，已从本机恢复点回滚到导入前状态');
                } else {
                    toast('导入失败，恢复未完成，且回滚未完全成功（'
                        + verify.matched + '/' + verify.total + ' 项匹配'
                        + (verify.missing && verify.missing.length ? '，缺失 ' + verify.missing.length + ' 项' : '')
                        + (verify.mismatched && verify.mismatched.length ? '，值不等 ' + verify.mismatched.length + ' 项' : '')
                        + (verify.unexpected && verify.unexpected.length ? '，残留 ' + verify.unexpected.length + ' 项' : '')
                        + '）。当前数据可能不完整');
                }
                return;  // 失败路径：不清理恢复点（让它留着便于排查或下次覆盖）
            }
            // 3. 保留本机 API 凭据（备份未携带时），避免导入他人备份后丢失配置
            var secretRes = scope ? { written: 0, failed: 0, failedKeys: [] } :
                carryOverSecrets(incoming, current);
            // Auth/session keys are not part of user backup files: retain the
            // current authenticated browser's keys instead of accepting old ones.
            if (!scope) Object.keys(current).forEach(function(k) {
                if (!neverBackupKey(k)) return;
                try {
                    localStorage.setItem(k, String(current[k]));
                    if (localStorage.getItem(k) !== String(current[k]))
                        secretRes.failed++;
                } catch (e) {
                    secretRes.failed++;
                    secretRes.failedKeys.push('本机登录状态');
                }
            });

            // 4. IndexedDB 恢复：schema < 2 的旧备份跳过并提示。
            //    严格模式 + 单库事务：任一记录无效会 abort 该库，并由恢复点回滚。
            var dbRestored = 0;
            var dbSkippedBlob = 0;  // blob 解码失败被跳过的记录数
            var dbFailed = [];
            var idbRollbackErrors = [];
            var dbSkippedOld = false;
            if (hasIncomingIdb) {
                var idbResult = await restoreIndexedDBWithRollback(
                    selectedTargets, obj.indexedDB, !!scope, idbPrep);
                dbRestored = idbResult.written;
                dbSkippedBlob = idbResult.skipped;
                dbFailed = idbResult.failed;
                idbRollbackErrors = idbResult.rollbackErrors;
                if (!idbResult.ok) {
                    // IndexedDB 已尝试按恢复点回滚；localStorage 也必须回到导入前。
                    var lsRollbackOk = restore(rpSnap);
                    var lsRollbackVerify = verifyRestore(rpSnap);
                    var failureMsg = '导入失败：'
                        + (idbResult.restorePointFailed || idbResult.failed.join('；') || 'IndexedDB 恢复未完成');
                    if (lsRollbackOk && lsRollbackVerify.ok) {
                        failureMsg += '；localStorage 与 IndexedDB 已回滚到导入前状态';
                    } else {
                        failureMsg += '；IndexedDB 已回滚，但 localStorage 回滚未完全成功（'
                            + lsRollbackVerify.matched + '/' + lsRollbackVerify.total + ' 项匹配）';
                    }
                    if (idbRollbackErrors.length)
                        failureMsg += '；IndexedDB 回滚异常：' + idbRollbackErrors.join('；');
                    toast(failureMsg);
                    return;
                }
            } else {
                dbSkippedOld = true;
            }

            // 4.5 字体兜底：active_font_preset_id 指向的预设可能因跳过 / 解码失败不存在了 → 清掉悬空 id
            var fontOrphanCleaned = (!scope || scope === 'themes') ? await checkFontPresetOrphan() : false;

            // 5. 成功路径：清掉本机恢复点（已无需保留）
            rpDeleteRole(RP_ROLE_PRE);

            // 6. 组装最终提示
            var parts = ['导入成功'];
            if (secretRes.written) parts.push('已保留本机 API 配置');
            if (secretRes.failed) {
                parts.push('有 ' + secretRes.failed + ' 项 API 配置未能写回（'
                    + secretRes.failedKeys.join('、') + '），请到设置页重新填写');
            }
            if (dbRestored) parts.push('已恢复 IndexedDB ' + dbRestored + ' 项');
            if (dbSkippedBlob) parts.push('有 ' + dbSkippedBlob + ' 项 IndexedDB 记录因内容损坏未恢复');
            if (dbFailed.length) parts.push('部分 IndexedDB 未恢复：' + dbFailed.join('；'));
            if (scope) parts.push('已单独恢复「' + backupRegistry().get(scope).label + '」');
            if (dbSkippedOld) parts.push('备份版本较旧，未包含媒体与书籍数据');
            if (payloadReport.account.backupId && !payloadReport.account.mismatch)
                parts.push('账号归属校验一致');
            if (!obj.__backup.manifest) parts.push('备份无完整性清单，已按内容校验通过');
            else if (payloadReport.warnings.length)
                parts.push('校验提示：' + payloadReport.warnings[0]);
            if (fontOrphanCleaned) parts.push('自定义字体未随备份恢复，请重新上传');
            var tail = backupFileWarn || '';
            toast(parts.join('，') + tail + '，正在刷新…');
            setTimeout(function () { location.reload(); }, 700);
            });};
            return !requestedScope||requestedScope==='reading'?readerBackupExclusive(task):task();
        };
        reader.onerror = function () { toast('导入失败：文件读取失败'); };
        reader.readAsText(file);
    }

    // 新功能使用 MAOMAOBackupRegistry.register() 自动接入，无需改设置页结构。
    var moduleSelect = $('backupModuleSelect');
    var moduleExport = $('rowExportModule');
    var moduleImport = $('rowImportModule');
    var moduleFile = $('importModuleFileInput');
    var moduleRegistry = backupRegistry();
    if (moduleSelect && moduleRegistry) {
        // The R3 directory can initialize this selector before the lazy
        // archive engine loads. Reconcile once instead of appending a second
        // copy of every module; retain the user's current selection.
        var chosenModule = moduleSelect.value;
        var options = moduleRegistry.list().map(function(item) {
            var option = document.createElement('option');
            option.value = item.id;
            option.textContent = item.label;
            return option;
        });
        moduleSelect.replaceChildren.apply(moduleSelect, options);
        if (options.some(function(option){ return option.value === chosenModule; })) moduleSelect.value = chosenModule;
    }
    if (moduleExport && moduleSelect) {
        moduleExport.addEventListener('click', function() {
            doExport(moduleSelect.value);
        });
    }
    if (moduleImport && moduleFile && moduleSelect) {
        moduleImport.addEventListener('click', function() { moduleFile.click(); });
        moduleFile.addEventListener('change', function() {
            var chosen = moduleSelect.value;
            var selected = moduleFile.files && moduleFile.files[0];
            moduleFile.value = '';
            handleImportFile(selected, chosen);
        });
    }

    // 绑定 DATA 分组入口
    var exp = $('rowExportData');
    var imp = $('rowImportData');
    var file = $('importFileInput');
    if (exp) exp.addEventListener('click', doExport);
    if (imp && file) {
        imp.addEventListener('click', function () { file.click(); });
        file.addEventListener('change', function () {
            var f = file.files && file.files[0];
            file.value = '';
            handleImportFile(f);
        });
    }

    // 「导出时包含 API 密钥」开关：整行可点；复选框自身的点击不再冒泡回整行，
    // 否则会触发一次行切换 + 一次原生切换，互相抵消。
    var secretRow = $('rowExportSecrets');
    var secretBox = $('chkExportSecrets');
    if (secretRow && secretBox) {
        secretRow.addEventListener('click', function () {
            secretBox.checked = !secretBox.checked;
        });
        secretBox.addEventListener('click', function (e) { e.stopPropagation(); });
    }

    // V9 独立设置页集成：暴露正式备份/恢复引擎供新版「数据与备份」控件直接复用。
    // 纯加法，不改变本页原有绑定与行为。
    window.MAOMAOBackupEngine = {
        exportAll: function () { return doExport(''); },
        exportScope: function (scope) { return doExport(scope); },
        importFile: function (file, scope) { return handleImportFile(file, scope); },
        validate: function (obj) { return validateBackup(obj); },
        verifyChecksums: function (obj) { return verifyBackupChecksums(obj); },
        snapshot: snapshot,
        restore: restore
    };
})();
