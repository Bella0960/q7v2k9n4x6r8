/* MAO storage namespace diagnostic — READ ONLY.
 *
 * Purpose: detect the double account-scope wrapping blind spot. The Worker
 * injects account/account-scope.js and shared/js/mao-account-scope.js into the
 * same page; the first does not set the runtime marker the second checks, so a
 * normal account's physical keys carry the account prefix TWICE. Data written
 * before the double injection (single prefix) is invisible to both enumeration
 * and point reads through the scoped Proxy — backup export and any migration
 * inventory silently miss it.
 *
 * This module only classifies a physical-namespace snapshot and builds a
 * report containing this account's key names, counts and byte sizes. It
 * never writes, deletes or "repairs" anything, and the report never
 * contains values. Other accounts' keys are counted only — including in a
 * super_admin scan, where every prefixed key belongs to someone else — so
 * neither their physical nor logical names are reported.
 *
 * Collecting the snapshot must bypass the scoped Proxy, otherwise the scan
 * measures the blind spot itself. collectPhysicalSnapshot() uses a same-origin
 * about:blank iframe, whose localStorage/indexedDB are the native objects
 * (the Worker only injects scope scripts into served HTML documents).
 */
(function (global) {
    'use strict';

    var PREFIX_RE = /^__mao_account_v1__([^_][^]*?)__/;

    function prefixFor(accountId) {
        return '__mao_account_v1__' + encodeURIComponent(accountId) + '__';
    }

    // Peel prefix layers: { layers: [accountId...], logical }
    function peel(physical) {
        var layers = [];
        var rest = String(physical);
        for (;;) {
            var m = PREFIX_RE.exec(rest);
            if (!m) break;
            var id;
            try { id = decodeURIComponent(m[1]); } catch (e) { break; }
            layers.push(id);
            rest = rest.slice(m[0].length);
            if (layers.length > 4) break; // abnormal nesting is reported, not chased
        }
        return { layers: layers, logical: rest };
    }

    function classify(physical, accountId, role) {
        var p = peel(physical);
        var mixed = p.layers.some(function (id) { return id !== p.layers[0]; });
        if (role === 'super_admin') {
            // Every prefixed key belongs to another account from this seat:
            // never expose its logical name (same redaction as other-account).
            return p.layers.length === 0
                ? { kind: 'unscoped', logical: p.logical, layers: 0, mixed: false }
                : { kind: 'foreign-prefixed', logical: null, layers: p.layers.length, mixed: mixed };
        }
        if (p.layers.length === 0) return { kind: 'unscoped', logical: p.logical, layers: 0, mixed: false };
        var own = p.layers.every(function (id) { return id === accountId; });
        if (!own) return { kind: 'other-account', logical: null, layers: p.layers.length, mixed: mixed };
        if (p.layers.length === 1) return { kind: 'single', logical: p.logical, layers: 1, mixed: false };
        if (p.layers.length === 2) return { kind: 'double', logical: p.logical, layers: 2, mixed: false };
        return { kind: 'over-nested', logical: p.logical, layers: p.layers.length, mixed: false };
    }

    // Redacted buckets: count + bytes only, no physical/logical names.
    function isRedacted(kind) {
        return kind === 'other-account' || kind === 'foreign-prefixed';
    }

    function utf8Bytes(str) {
        // Byte estimate without allocating an encoded copy of huge values.
        var bytes = 0;
        for (var i = 0; i < str.length; i++) {
            var c = str.charCodeAt(i);
            if (c < 0x80) bytes += 1;
            else if (c < 0x800) bytes += 2;
            else if (c >= 0xd800 && c <= 0xdbff) { bytes += 4; i++; }
            else bytes += 3;
        }
        return bytes;
    }

    function emptyBuckets() {
        return { unscoped: [], single: [], double: [], 'over-nested': [], 'other-account': [], 'foreign-prefixed': [] };
    }
    function countsOf(buckets) {
        var out = {};
        Object.keys(buckets).forEach(function (k) { out[k] = buckets[k].length; });
        return out;
    }

    /* snapshot: { localStorage: {physicalKey: stringValue},
     *             indexedDB: [physicalName] | null, indexedDBUnknown?: bool }
     * indexedDB null / indexedDBUnknown means enumeration failed or is
     * unsupported: blindIndexedDB is then null (unknown), never 0.
     * Pure function: does not mutate the snapshot.
     * options.includeBlindValues: also return the single-generation values of
     * THIS account (for backup coverage capture). Never includes other
     * accounts' or unscoped values. Off by default so reports stay value-free.
     */
    function scanNamespace(snapshot, options) {
        options = options || {};
        var accountId = options.accountId || '';
        var role = options.role || 'user';
        var ls = (snapshot && snapshot.localStorage) || {};
        var idbUnknown = !snapshot || snapshot.indexedDBUnknown === true
            || snapshot.indexedDB === null || !Array.isArray(snapshot.indexedDB);
        var idb = idbUnknown ? [] : snapshot.indexedDB;
        var buckets = emptyBuckets();
        var byLogical = Object.create(null);
        var totalBytes = 0;
        // Null-prototype: a logical key literally named "__proto__" must be
        // stored as data, not swallowed by the prototype setter.
        var blindValues = options.includeBlindValues ? Object.create(null) : null;
        var anomaly = false;
        var otherCoexistence = false;
        function noteShape(c) {
            // Over-nesting or prefixes from two different accounts stacked on
            // one key indicate an isolation accident. Another account's own
            // single/double keys merely coexisting on a shared device do not.
            if (c.layers > 2 || c.mixed) anomaly = true;
            else if (isRedacted(c.kind)) otherCoexistence = true;
        }

        Object.keys(ls).forEach(function (physical) {
            var value = ls[physical];
            var c = classify(physical, accountId, role);
            noteShape(c);
            var bytes = typeof value === 'string' ? utf8Bytes(value) : 0;
            totalBytes += bytes;
            // Other accounts: count + bytes only, no names leave this function.
            var entry = isRedacted(c.kind)
                ? { bytes: bytes }
                : { physical: physical, logical: c.logical, bytes: bytes };
            buckets[c.kind].push(entry);
            if (c.kind === 'single' || c.kind === 'double') {
                var slot = byLogical[c.logical] || (byLogical[c.logical] = {});
                slot[c.kind] = { bytes: bytes, value: typeof value === 'string' ? value : null };
                if (blindValues && c.kind === 'single') blindValues[c.logical] = value;
            }
        });

        var idbBuckets = emptyBuckets();
        idb.forEach(function (name) {
            var c = classify(name, accountId, role);
            noteShape(c);
            idbBuckets[c.kind].push(isRedacted(c.kind)
                ? {}
                : { physical: String(name), logical: c.logical });
        });

        // Same logical key in both generations. identical = safe to merge;
        // diverged = needs the approved merge rule (never auto-resolved here).
        var conflicts = [];
        Object.keys(byLogical).forEach(function (logical) {
            var slot = byLogical[logical];
            if (slot.single && slot.double) {
                conflicts.push({
                    logical: logical,
                    identical: slot.single.value !== null && slot.single.value === slot.double.value,
                    singleBytes: slot.single.bytes,
                    doubleBytes: slot.double.bytes
                });
            }
        });

        var visibleViaProxy = role === 'super_admin' ? buckets.unscoped.length : buckets.double.length;
        var blindSingle = role === 'super_admin' ? 0 : buckets.single.length;
        var blindIdb = idbUnknown ? null
            : role === 'super_admin' ? 0 : idbBuckets.single.length;
        // The blind spot spans localStorage AND IndexedDB: a single-prefix
        // database is just as invisible as a single-prefix key, so verdicts
        // must look at both. DOUBLE_ONLY / UNSCOPED_ONLY claim "self-
        // consistent", which an unenumerated IndexedDB cannot support.
        var blindTotal = blindSingle + (blindIdb || 0);
        var hasDouble = buckets.double.length + idbBuckets.double.length > 0;
        var foreignTotal = buckets['foreign-prefixed'].length
            + idbBuckets['foreign-prefixed'].length;
        var verdict;
        if (anomaly) verdict = 'ANOMALY';
        else if (role === 'super_admin') {
            verdict = foreignTotal > 0 ? 'FOREIGN_PRESENT' : 'UNSCOPED_ONLY';
        }
        else if (blindTotal > 0 && hasDouble) verdict = 'DUAL_GENERATION';
        else if (blindTotal > 0) verdict = 'SINGLE_BLIND'; // all legacy data invisible: looks like an empty account
        else if (hasDouble) verdict = 'DOUBLE_ONLY';
        else verdict = 'UNSCOPED_ONLY';
        if (idbUnknown && (verdict === 'DOUBLE_ONLY' || verdict === 'UNSCOPED_ONLY')) {
            verdict = 'IDB_UNKNOWN';
        }

        var report = {
            tool: 'mao-storage-diagnostic',
            version: 1,
            generatedAt: new Date().toISOString(),
            accountId: role === 'super_admin' ? '(super_admin)' : accountId,
            role: role,
            verdict: verdict,
            counts: countsOf(buckets),
            idbCounts: countsOf(idbBuckets),
            totalPhysicalKeys: Object.keys(ls).length,
            totalBytes: totalBytes,
            visibleViaProxy: visibleViaProxy,
            blindSingle: blindSingle,
            blindIndexedDB: blindIdb,
            idbEnumeration: idbUnknown ? 'unknown' : 'scanned',
            // Normal shared-device coexistence (not an anomaly, does not mask
            // the own-account verdict) and unprefixed legacy keys, which the
            // scoped proxy also cannot see and backup does not collect.
            otherAccountCoexistence: otherCoexistence,
            hasUnscopedLegacy: buckets.unscoped.length + idbBuckets.unscoped.length > 0,
            blindChatHistories: buckets.single.filter(function (e) {
                return e.logical && e.logical.indexOf('chat_history_') === 0;
            }).length,
            conflicts: conflicts,
            buckets: buckets,
            idbBuckets: idbBuckets
        };
        if (blindValues) report.blindValues = blindValues;
        return report;
    }

    /* Browser-side collection. Resolves a physical snapshot, or rejects if
     * native storage cannot be reached (caller must then report coverage as
     * UNKNOWN, never as "no blind spot"). If IndexedDB enumeration itself
     * fails or is unsupported, the snapshot resolves with indexedDB: null
     * and indexedDBUnknown: true — an empty list would falsely claim "no
     * single-generation databases". A timeout bounds the whole collection
     * so a frame that never loads cannot hang backup export. */
    function collectPhysicalSnapshot(options) {
        options = options || {};
        var timeoutMs = typeof options.timeoutMs === 'number' && options.timeoutMs > 0
            ? options.timeoutMs : 8000;
        return new Promise(function (resolve, reject) {
            var doc = global.document;
            if (!doc || !doc.body) { reject(new Error('no document')); return; }
            var frame = doc.createElement('iframe');
            frame.setAttribute('aria-hidden', 'true');
            frame.style.display = 'none';
            var settled = false;
            var timer = null;
            function cleanup() { try { frame.remove(); } catch (e) {} }
            function settle(fn, value) {
                if (settled) return;
                settled = true;
                if (timer !== null && typeof clearTimeout === 'function') clearTimeout(timer);
                cleanup();
                fn(value);
            }
            if (typeof setTimeout === 'function') {
                timer = setTimeout(function () {
                    settle(reject, new Error('storage diagnostic timed out'));
                }, timeoutMs);
            }
            frame.onload = function () {
                if (settled) return;
                try {
                    var win = frame.contentWindow;
                    var native = win.localStorage;
                    var owner = currentIdentity();
                    var ls = Object.create(null);
                    for (var i = 0; i < native.length; i++) {
                        var k = native.key(i);
                        if (k != null) {
                            ls[k] = owner.accountId && isRedacted(classify(k, owner.accountId, owner.role).kind) ? null : native.getItem(k);
                        }
                    }
                    var finish = function (names, unknown) {
                        settle(resolve, {
                            localStorage: ls,
                            indexedDB: unknown ? null : names,
                            indexedDBUnknown: unknown === true
                        });
                    };
                    var databases = null;
                    try {
                        if (win.indexedDB && typeof win.indexedDB.databases === 'function') {
                            databases = win.indexedDB.databases();
                        }
                    } catch (e) { databases = null; }
                    if (databases && typeof databases.then === 'function') {
                        databases.then(function (items) {
                            finish((items || []).map(function (d) {
                                return String((d && d.name) || '');
                            }), false);
                        }, function () { finish(null, true); });
                    } else {
                        finish(null, true);
                    }
                } catch (e) {
                    settle(reject, e);
                }
            };
            frame.onerror = function () {
                settle(reject, new Error('diagnostic frame failed to load'));
            };
            frame.src = 'about:blank';
            doc.body.appendChild(frame);
        });
    }

    function currentIdentity() {
        var scope = global.__MAO_ACCOUNT_SCOPE__;
        if (scope && scope.accountId) {
            return { accountId: scope.accountId, role: scope.role || 'user' };
        }
        var doc = global.document;
        var idMeta = doc && doc.querySelector && doc.querySelector('meta[name="mao-account-id"]');
        var roleMeta = doc && doc.querySelector && doc.querySelector('meta[name="mao-account-role"]');
        return {
            accountId: idMeta ? String(idMeta.content || '').trim() : '',
            role: roleMeta ? String(roleMeta.content || '').trim() : 'user'
        };
    }

    function scanCurrentPage(options) {
        options = options || {};
        var identity = currentIdentity();
        var scope = global.__MAO_ACCOUNT_SCOPE__;
        if (!identity.accountId || !scope || scope.ready !== true)
            return Promise.reject(new Error('Account unavailable'));
        // Mask-aware pages must never create the raw same-origin frame:
        // an account-level physical scan would expose other identities.
        if (scope.maskId) {
            var maskId=scope.maskId, names=[], size=0;
            for(var i=0;i<global.localStorage.length;i++){
                var key=global.localStorage.key(i); if(key===null)continue;
                var value=global.localStorage.getItem(key);
                names.push({logical:key,bytes:typeof value==='string'?utf8Bytes(value):0});
                size+=names[names.length-1].bytes;
            }
            var databases=global.indexedDB&&typeof global.indexedDB.databases==='function'
                ? global.indexedDB.databases().catch(function(){return null;}) : Promise.resolve(null);
            return databases.then(function(rows){
                if(scope!==global.__MAO_ACCOUNT_SCOPE__||!scope.ready||scope.maskId!==maskId)throw new Error('Mask changed');
                var buckets=emptyBuckets(),idbBuckets=emptyBuckets(),legacy=scope.legacyMaskId===maskId;
                var kind=identity.role==='super_admin'?'unscoped':'double';
                buckets[kind]=names;
                if(Array.isArray(rows))idbBuckets[kind]=rows.map(function(row){return {logical:row.name};});
                return {tool:'mao-storage-diagnostic',version:1,generatedAt:new Date().toISOString(),
                    accountId:identity.role==='super_admin'?'(super_admin)':identity.accountId,role:identity.role,
                    maskScope:true,legacyBlindExcluded:legacy,verdict:'MASK_SCOPE',counts:countsOf(buckets),
                    idbCounts:countsOf(idbBuckets),totalPhysicalKeys:names.length,totalBytes:size,visibleViaProxy:names.length,
                    blindSingle:legacy?null:0,blindIndexedDB:legacy||!Array.isArray(rows)?null:0,
                    idbEnumeration:legacy||!Array.isArray(rows)?'unknown':'scanned',
                    otherAccountCoexistence:false,hasUnscopedLegacy:false,blindChatHistories:legacy?null:0,
                    conflicts:[],buckets:buckets,idbBuckets:idbBuckets};
            });
        }
        return collectPhysicalSnapshot({ timeoutMs: options.timeoutMs }).then(function (snapshot) {
            if (scope !== global.__MAO_ACCOUNT_SCOPE__ || !scope.ready ||
                currentIdentity().accountId !== identity.accountId) throw new Error('Account changed');
            return scanNamespace(snapshot, {
                accountId: identity.accountId,
                role: identity.role,
                includeBlindValues: options.includeBlindValues === true
            });
        });
    }

    var api = {
        prefixFor: prefixFor,
        peel: peel,
        classify: classify,
        scanNamespace: scanNamespace,

        scanCurrentPage: scanCurrentPage,
        currentIdentity: currentIdentity
    };
    // The raw cross-namespace snapshot is a test helper only.
    if (typeof window === 'undefined') api.collectPhysicalSnapshot = collectPhysicalSnapshot;
    global.MAOMAOStorageDiagnostic = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
