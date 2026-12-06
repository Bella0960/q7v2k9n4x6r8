/*
 * Opt-in guarded history mutations for cooperating tabs.
 * Keep the existing chat_history_<id> key and every message field unchanged.
 * Legacy synchronous writers are not covered; never claim global atomicity.
 */
(function (global) {
    'use strict';

    function fail(code, meta) {
        var result = { ok: false, error: { code: code } };
        if (meta) result.meta = meta;
        return result;
    }

    function validMessage(message) {
        return !!message && typeof message === 'object' && !Array.isArray(message);
    }

    function validHistory(list) {
        return Array.isArray(list) && list.every(validMessage);
    }

    // Read and validate only the requested contact's legacy chat bucket.
    // Missing bucket/history is distinct from a present-but-invalid value.
    function inspectLegacyChat(contactId) {
        var raw;
        try { raw = global.localStorage.getItem('phone_data_v2'); }
        catch (error) { return { state: 'unavailable' }; }
        if (raw === null) return { state: 'missing', raw: null };
        var root;
        try { root = JSON.parse(raw); }
        catch (error) { return { state: 'corrupt', raw: raw }; }
        if (!root || typeof root !== 'object' || Array.isArray(root)) {
            return { state: 'corrupt', raw: raw };
        }
        if (!Object.prototype.hasOwnProperty.call(root, contactId)) {
            return { state: 'missing', raw: raw };
        }
        var bucket = root[contactId];
        if (bucket == null || typeof bucket !== 'object' || Array.isArray(bucket)) {
            return { state: 'corrupt', raw: raw };
        }
        if (!Object.prototype.hasOwnProperty.call(bucket, 'chat')) {
            return { state: 'missing', raw: raw };
        }
        var chat = bucket.chat;
        if (chat == null || typeof chat !== 'object' || Array.isArray(chat)) {
            return { state: 'corrupt', raw: raw };
        }
        if (!Object.prototype.hasOwnProperty.call(chat, 'history')) {
            return { state: 'missing', raw: raw };
        }
        if (!validHistory(chat.history)) return { state: 'corrupt', raw: raw };
        return { state: 'history', value: chat.history, raw: raw };
    }

    // Web Locks serialize writers. Chromium can deliver localStorage updates to
    // another renderer after the lock handoff, so acknowledge that visibility
    // before reporting a commit. No alternate history store is introduced.
    var writerId = Date.now().toString(36) + Math.random().toString(36).slice(2);
    var coordinatorPromise = null;
    var coordinatorScope = null;
    async function historyCoordinator(manager, scope) {
        if (typeof global.addEventListener !== 'function') return null; // injected storage adapters
        if (!global.BroadcastChannel || !manager.query) throw new Error('coordination unavailable');
        if (coordinatorPromise && coordinatorScope === scope) return coordinatorPromise;
        if (coordinatorPromise) (await coordinatorPromise).close();
        coordinatorScope = scope;
        coordinatorPromise = new Promise(function (resolve, reject) {
            var id = writerId;
            var prefix = 'maomao:chat-history-peer:' + scope + ':';
            var channel = new global.BroadcastChannel(prefix);
            var waits = new Map();
            var observations = new Map();
            var committed = new Map();
            var release;
            var closed = false;
            var dirty = false;
            function send(message) {
                if (!closed) channel.postMessage(Object.assign({ sender: id }, message));
            }
            function acknowledge(token, phase, target, key) { send({ token: token, phase: phase, target: target, dirty: dirty, known: committed.has(key), value: committed.get(key) }); }
            function onStorage(event) {
                if (event && event.key === null) committed.clear();
                else if (event && committed.has(event.key)) committed.set(event.key, event.newValue);
                observations.forEach(function (item, token) {
                    try {
                        if (global.localStorage.getItem(item.key) === item.value) {
                            committed.set(item.key, item.value);
                            acknowledge(token, 'visible', item.sender, item.key);
                            observations.delete(token);
                        }
                    } catch (error) {}
                });
            }
            channel.onmessage = function (event) {
                var message = event.data;
                if (!message || (message.target && message.target !== id)) return;
                if (message.phase === 'probe') acknowledge(message.token, 'ready', message.sender, message.key);
                if (message.phase === 'prepare') {
                    observations.set(message.token, message);
                    acknowledge(message.token, 'prepared', message.sender);
                    onStorage();
                }
                if (message.phase === 'cancel') observations.delete(message.token);
                var wait = waits.get(message.token + ':' + message.phase);
                if (wait && wait.peers.has(message.sender)) {
                    if (message.dirty) {
                        wait.reject(new Error('previous write unverified'));
                        return;
                    }
                    wait.values.push(message);
                    wait.peers.delete(message.sender);
                    if (!wait.peers.size) wait.resolve();
                }
            };
            function waitFor(token, phase, peers) {
                if (!peers.length) return Promise.resolve([]);
                return new Promise(function (resolveWait, rejectWait) {
                    var key = token + ':' + phase;
                    var timer = global.setTimeout(function () { waits.delete(key); send({ token: token, phase: 'cancel' }); rejectWait(new Error('storage visibility timeout')); }, 3000);
                    waits.set(key, {
                        peers: new Set(peers), values: [],
                        resolve: function () { global.clearTimeout(timer); var values = waits.get(key).values; waits.delete(key); resolveWait(values); },
                        reject: function (error) { global.clearTimeout(timer); waits.delete(key); rejectWait(error); }
                    });
                });
            }
            function close() {
                if (closed) return;
                closed = true;
                waits.forEach(function (wait) { wait.reject(new Error('page closed')); });
                channel.close();
                global.removeEventListener('storage', onStorage);
                global.removeEventListener('pagehide', close);
                if (release) release();
                coordinatorPromise = null;
            }
            var coordinator = {
                close: close,
                block: function () { dirty = true; },
                observe: function (key, value) { committed.set(key, value); },
                probe: async function (key) {
                    if (closed || dirty) throw new Error('storage coordinator unavailable');
                    var state = await manager.query();
                    var peers = state.held.filter(function (lock) {
                        return lock.name.startsWith(prefix) && lock.name !== prefix + id;
                    }).map(function (lock) { return lock.name.slice(prefix.length); });
                    var token = id + ':' + Math.random().toString(36).slice(2);
                    var ready = waitFor(token, 'ready', peers);
                    peers.forEach(function (peer) { send({ target: peer, token: token, phase: 'probe', key: key }); });
                    var replies = await ready;
                    var known = replies.filter(function (reply) { return reply.known; });
                    if (known.length) {
                        var expected = known[0].value;
                        if (known.some(function (reply) { return reply.value !== expected; })) throw new Error('storage peer mismatch');
                        var until = Date.now() + 3000;
                        while (global.localStorage.getItem(key) !== expected) {
                            if (Date.now() >= until) throw new Error('storage view did not synchronize');
                            await new Promise(function (resolveTask) { global.setTimeout(resolveTask, 0); });
                        }
                    }
                    return peers;
                },
                prepare: async function (key, value, peers) {
                    var token = id + ':' + Math.random().toString(36).slice(2);
                    var prepared = waitFor(token, 'prepared', peers);
                    // Install the observer wait before any peer can acknowledge it.
                    var visible = waitFor(token, 'visible', peers);
                    visible.catch(function () {}); // awaited after the primary write
                    peers.forEach(function (peer) {
                        send({ target: peer, token: token, phase: 'prepare', key: key, value: value });
                    });
                    await prepared;
                    return {
                        abort: function () {
                            var wait = waits.get(token + ':visible');
                            if (wait) wait.reject(new Error('storage write cancelled'));
                            send({ token: token, phase: 'cancel' });
                        },
                        verified: async function () {
                            try { await visible; committed.set(key, value); }
                            catch (error) { dirty = true; throw error; }
                            finally { send({ token: token, phase: 'cancel' }); }
                        }
                    };
                }
            };
            global.addEventListener('storage', onStorage);
            global.addEventListener('pagehide', close);
            manager.request(prefix + id, { mode: 'exclusive' }, function () {
                if (closed) { reject(new Error('page closed')); return; }
                resolve(coordinator);
                return new Promise(function (resolveRelease) { release = resolveRelease; });
            }).catch(reject);
        });
        return coordinatorPromise;
    }

    // All operations use the same per-conversation lock. The entire
    // read/check/write/readback sequence runs inside the lock callback.
    async function withLatest(contactId, operation, initial, options) {
        var id = String(contactId == null ? '' : contactId);
        if (!id) return fail('VALIDATION_FAILED');
        var lockManager = global.navigator && global.navigator.locks;
        if (!lockManager || typeof lockManager.request !== 'function') return fail('LOCK_UNAVAILABLE');

        // Authenticated MAO pages expose a scoped Storage proxy. Match its
        // account identity in the lock name so two users with the same role
        // ID cannot block each other's browser tabs. Legacy pages keep the
        // original lock name for backward compatibility.
        var identityMeta = global.document && typeof global.document.querySelector === 'function'
            ? global.document.querySelector('meta[name="mao-account-id"]') : null;
        var declaredAccount = identityMeta && String(identityMeta.content || '').trim();
        function activeLockScope() {
            var scope = global.__MAO_ACCOUNT_SCOPE__;
            if (declaredAccount && (!scope || scope.ready !== true ||
                scope.accountId !== declaredAccount)) return null;
            return scope && scope.ready === true && scope.accountId
                ? encodeURIComponent(String(scope.accountId)) + ':' : '';
        }
        var lockScope = activeLockScope();
        if (lockScope === null) return fail('ACCOUNT_SCOPE_UNAVAILABLE');
        var key = 'chat_history_' + id;

        // This pre-lock value is only a change marker, never the transaction
        // snapshot. If the old root changes while waiting for the lock, the
        // operation reports CONFLICT instead of treating new legacy bytes as
        // previously reviewed backup data. A corrupt primary is not probed.
        var legacyBeforeLock;
        if (initial !== undefined) {
            try {
                if (global.localStorage.getItem(key) === null) {
                    legacyBeforeLock = global.localStorage.getItem('phone_data_v2');
                }
            } catch (error) { return fail('DB_UNAVAILABLE'); }
        }
        try {
            var coordinator = await historyCoordinator(lockManager, lockScope);
            return await lockManager.request('maomao:chat-history:' + lockScope + id, { mode: 'exclusive' }, async function () {
                if (activeLockScope() !== lockScope) return fail('ACCOUNT_SCOPE_UNAVAILABLE');
                var peers = coordinator ? await coordinator.probe(key) : [];
                if (activeLockScope() !== lockScope) return fail('ACCOUNT_SCOPE_UNAVAILABLE');
                var raw;
                try { raw = global.localStorage.getItem(key); }
                catch (e) { return fail('DB_UNAVAILABLE'); }
                var latest;
                var legacyRaw;
                var initializing = raw === null && initial !== undefined;
                if (initializing) {
                    // Read and validate the legacy root inside the same
                    // account/conversation lock. Its exact bytes are checked
                    // again immediately before any primary initialization.
                    var legacy = inspectLegacyChat(id);
                    if (legacy.state === 'unavailable') return fail('DB_UNAVAILABLE');
                    if (legacy.state === 'corrupt') return fail('CORRUPT_DATA');
                    legacyRaw = legacy.raw;
                    if (legacyBeforeLock !== undefined && legacyRaw !== legacyBeforeLock) {
                        return fail('CONFLICT');
                    }
                    if (legacy.state === 'history') {
                        // backupVerified is an explicit migration admission,
                        // not permission to overwrite an unreviewed old root.
                        if (!options || options.backupVerified !== true) {
                            return fail('BACKUP_VERIFICATION_REQUIRED');
                        }
                        latest = JSON.parse(JSON.stringify(legacy.value));
                    } else {
                        latest = JSON.parse(JSON.stringify(initial));
                    }
                } else {
                    if (raw === null) return fail('NOT_FOUND');
                    try { latest = JSON.parse(raw); }
                    catch (error) { return fail('CORRUPT_DATA'); }
                }
                if (!validHistory(latest)) return fail('CORRUPT_DATA');

                var decision;
                try { decision = operation(latest); }
                catch (e) { return fail('VALIDATION_FAILED'); }
                if (!decision || decision.ok !== true) return decision || fail('VALIDATION_FAILED');

                if (!Array.isArray(decision.value)) return fail('VALIDATION_FAILED');
                function snapshotChanged() {
                    try {
                        return global.localStorage.getItem(key) !== raw ||
                            (initializing && global.localStorage.getItem('phone_data_v2') !== legacyRaw);
                    } catch (error) {
                        return 'unavailable';
                    }
                }
                var snapshot = snapshotChanged();
                if (snapshot === 'unavailable') return fail('DB_UNAVAILABLE');
                if (snapshot) return fail('CONFLICT');
                if (activeLockScope() !== lockScope) return fail('ACCOUNT_SCOPE_UNAVAILABLE');
                var meta = { contactId: id, total: decision.value.length };
                if (decision.alreadyPersisted) meta.alreadyPersisted = true;
                // Replays with an already-persisted mid must not rewrite the
                // entire history, which would also risk clobbering metadata.
                if (raw !== null && decision.alreadyPersisted && decision.value === latest) {
                    return { ok: true, value: decision.output, meta: meta };
                }
                var updated;
                try { updated = JSON.stringify(decision.value); }
                catch (e) { return fail('VALIDATION_FAILED'); }
                if (typeof updated !== 'string') return fail('VALIDATION_FAILED');

                // A browser adapter can commit setItem then throw, or reject a
                // post-write read. Never tell a caller to roll back media refs
                // unless we know the write did not persist.
                var writeAttempted = false;
                var barrier = null;
                try {
                    barrier = coordinator ? await coordinator.prepare(key, updated, peers) : null;
                    if (activeLockScope() !== lockScope) {
                        if (barrier) barrier.abort();
                        return fail('ACCOUNT_SCOPE_UNAVAILABLE');
                    }
                    snapshot = snapshotChanged();
                    if (snapshot) {
                        if (barrier) barrier.abort();
                        return fail(snapshot === 'unavailable' ? 'DB_UNAVAILABLE' : 'CONFLICT');
                    }
                    writeAttempted = true;
                    global.localStorage.setItem(key, updated);
                    var observed = global.localStorage.getItem(key);
                    if (observed !== updated) {
                        if (barrier) barrier.abort();
                        if (observed === raw) return fail('VERIFY_FAILED');
                        if (coordinator) coordinator.block();
                        return fail('VERIFY_FAILED', { writeMayHavePersisted: true });
                    }
                } catch (e) {
                    var failure = e && (e.name === 'QuotaExceededError' ||
                        e.name === 'NS_ERROR_DOM_QUOTA_REACHED') ? 'QUOTA_EXCEEDED' : 'DB_UNAVAILABLE';
                    if (!writeAttempted) return fail(failure);
                    try {
                        var found = global.localStorage.getItem(key);
                        if (found === updated) {
                            if (barrier) {
                                try { await barrier.verified(); }
                                catch (visibilityError) { return fail('VERIFY_FAILED', { writeMayHavePersisted: true }); }
                            }
                            meta.verifiedAfterWriteError = true;
                            return { ok: true, value: decision.output, meta: meta };
                        }
                        if (found === raw) {
                            if (barrier) barrier.abort();
                            return fail(failure);
                        }
                    } catch (probeError) {}
                    if (barrier) barrier.abort();
                    if (coordinator && writeAttempted) coordinator.block();
                    return fail(failure, writeAttempted ? { writeMayHavePersisted: true } : null);
                }
                if (barrier) {
                    try { await barrier.verified(); }
                    catch (error) { return fail('VERIFY_FAILED', { writeMayHavePersisted: true }); }
                }
                return { ok: true, value: decision.output, meta: meta };
            });
        } catch (e) {
            return fail('LOCK_FAILED');
        }
    }

    // One-key memory archive transaction, using the existing cross-tab
    // visibility coordinator and an account/role-specific exclusive lock.
    // Only callers using this entry point cooperate; synchronous compatibility
    // writers and multi-key clears are not covered by this transaction.
    async function mutateMemoryKey(contactId, prefix, guard, planner) {
        var id = String(contactId == null ? '' : contactId);
        if (!id || id !== id.trim() || ['__proto__','prototype','constructor'].includes(id) ||
            (guard != null && typeof guard !== 'function')) return fail('VALIDATION_FAILED');
        var manager = global.navigator && global.navigator.locks;
        if (!manager || typeof manager.request !== 'function') return fail('LOCK_UNAVAILABLE');
        var identityMeta = global.document && typeof global.document.querySelector === 'function'
            ? global.document.querySelector('meta[name="mao-account-id"]') : null;
        var declared = identityMeta && String(identityMeta.content || '').trim();
        var account = global.__MAO_ACCOUNT_SCOPE__, accountId = account && account.accountId;
        function authorized() {
            if (account) {
                if (global.__MAO_ACCOUNT_SCOPE__ !== account || account.ready !== true ||
                    !accountId || account.accountId !== accountId || (declared && declared !== accountId)) return false;
            } else if (declared || global.__MAO_ACCOUNT_SCOPE__) return false;
            try { return !guard || guard() === true; } catch (_) { return false; }
        }
        if (!authorized()) return fail('STALE_CONTEXT');
        var scope = accountId ? encodeURIComponent(String(accountId)) + ':' : '';
        var key = prefix + id;
        // Initialize this renderer's Storage subscription before announcing
        // membership. A cold renderer otherwise may miss the first storage
        // event during peer registration. This read is NOT the transaction
        // snapshot: the authoritative read still happens after the lock.
        try { global.localStorage.getItem(key); }
        catch (_) { return fail('DB_UNAVAILABLE'); }
        var phase = 'register';
        try {
            var coordinator = await historyCoordinator(manager,scope);
            phase = 'lock';
            return await manager.request('maomao:memory-archive:' + scope + id,{mode:'exclusive'},async function() {
                if (!authorized()) return fail('STALE_CONTEXT');
                phase = 'peer-probe';
                var peers = coordinator ? await coordinator.probe(key) : [];
                phase = 'plan';
                if (!authorized()) return fail('STALE_CONTEXT');
                var raw;
                try { raw = global.localStorage.getItem(key); }
                catch (_) { return fail('DB_UNAVAILABLE'); }
                var plan = planner(raw,id);
                if (!plan.ok) return plan;
                function unchanged() {
                    return authorized() && global.localStorage.getItem(key) === raw &&
                        (!plan.verifySource || plan.verifySource());
                }
                if (!plan.changed) {
                    if (!unchanged()) return fail('CONFLICT');
                    return {ok:true,value:plan.output,meta:{alreadyPersisted:true}};
                }
                var barrier = null, attempted = false;
                try {
                    barrier = coordinator ? await coordinator.prepare(key,plan.bytes,peers) : null;
                    if (!unchanged()) {
                        if (barrier) barrier.abort();
                        return fail('CONFLICT');
                    }
                    attempted = true;
                    global.localStorage.setItem(key,plan.bytes);
                    var observed = global.localStorage.getItem(key);
                    if (observed !== plan.bytes) {
                        if (barrier) barrier.abort();
                        if (observed === raw) return fail('VERIFY_FAILED');
                        if (coordinator) coordinator.block();
                        return fail('VERIFY_FAILED',{writeMayHavePersisted:true});
                    }
                    if (barrier) await barrier.verified();
                    if (!authorized()) return fail('STALE_CONTEXT',{writeMayHavePersisted:true});
                    return {ok:true,value:plan.output,meta:{written:key}};
                } catch (error) {
                    if (barrier) barrier.abort();
                    if (attempted && coordinator) coordinator.block();
                    var code = error && error.name === 'QuotaExceededError' ? 'QUOTA_EXCEEDED' : 'DB_UNAVAILABLE';
                    return fail(code,attempted ? {writeMayHavePersisted:true} : null);
                }
            });
        } catch (_) { return fail('LOCK_FAILED',{phase:phase}); }
    }

    function hideMemoryArchiveEntry(contactId,entryKey,guard) {
        var storage = global.PhoneStorage;
        if (!storage || typeof storage.planMemoryArchiveHide !== 'function' ||
            typeof entryKey !== 'string' || !entryKey) return Promise.resolve(fail('VALIDATION_FAILED'));
        return mutateMemoryKey(contactId,'chat_memory_archive_v1_',guard,function(raw) {
            return storage.planMemoryArchiveHide(raw,entryKey);
        });
    }
    function upsertMemory(contactId,input,guard) {
        var storage = global.PhoneStorage, recall = global.MemoryRecall;
        if (!storage || typeof storage.planMemoryPrimaryMutation !== 'function' ||
            !recall || typeof recall.planMemoryUpsert !== 'function' || !input || typeof input !== 'object')
            return Promise.resolve(fail('VALIDATION_FAILED'));
        var captured;
        try { captured=JSON.parse(JSON.stringify(input)); } catch (_) { return Promise.resolve(fail('VALIDATION_FAILED')); }
        return mutateMemoryKey(contactId,'chat_memories_',guard,function(raw,id) {
            return storage.planMemoryPrimaryMutation(id,raw,function(list) {
                return recall.planMemoryUpsert(id,captured,list);
            });
        });
    }
    function replaceMemories(contactId,replacement,expectedSnapshot,guard) {
        var storage=global.PhoneStorage;
        if (!storage || typeof storage.planMemoryPrimaryMutation !== 'function' ||
            !Array.isArray(replacement) || typeof expectedSnapshot !== 'string')
            return Promise.resolve(fail('VALIDATION_FAILED'));
        var captured;
        try { captured=JSON.parse(JSON.stringify(replacement)); } catch (_) { return Promise.resolve(fail('VALIDATION_FAILED')); }
        return mutateMemoryKey(contactId,'chat_memories_',guard,function(raw,id) {
            return storage.planMemoryPrimaryMutation(id,raw,function(list,oldList) {
                if (oldList !== expectedSnapshot) return fail('CONFLICT');
                return {ok:true,list:captured,output:true};
            });
        });
    }

    function reviewMemoryRevision(contactId,operation,expected,replacement,options) {
        var storage=global.PhoneStorage;
        if (!storage || typeof storage.planMemoryRevision!=='function' || typeof storage.memoryRevisionGuard!=='function' ||
            typeof contactId!=='string' || !expected || !options || !['revise','undo'].includes(operation))
            return Promise.resolve(fail('VALIDATION_FAILED'));
        var captured;
        try { captured=JSON.parse(JSON.stringify(expected)); } catch (_) { return Promise.resolve(fail('VALIDATION_FAILED')); }
        var opts={confirmed:options.confirmed,accountId:options.accountId,getCurrentRoleId:options.getCurrentRoleId};
        var guard=storage.memoryRevisionGuard(contactId,opts);
        if (!guard()) return Promise.resolve({ok:false,reason:'invalid-scope'});
        return mutateMemoryKey(contactId,'chat_memories_',guard,function(raw,id) {
            return storage.planMemoryRevision(id,operation,captured,replacement,raw,guard);
        });
    }

    function appendPendingSummary(contactId,items,range,guard) {
        var storage=global.PhoneStorage,recall=global.MemoryRecall;
        if (!storage || typeof storage.planMemoryPrimaryMutation!=='function' || !recall ||
            typeof recall.planPendingSummary!=='function' || !Array.isArray(items) || !range ||
            typeof guard!=='function') return Promise.resolve(fail('VALIDATION_FAILED'));
        var captured,span;
        try { captured=JSON.parse(JSON.stringify(items)); span=JSON.parse(JSON.stringify(range)); }
        catch (_) { return Promise.resolve(fail('VALIDATION_FAILED')); }
        return mutateMemoryKey(contactId,'chat_memories_',guard,function(raw,id) {
            return storage.planMemoryPrimaryMutation(id,raw,function(list) {
                return recall.planPendingSummary(id,captured,span,list);
            });
        });
    }
    function appendReviewCandidates(contactId,items,options,guard) {
        var storage=global.PhoneStorage,recall=global.MemoryRecall;
        if (!storage || typeof storage.planMemoryPrimaryMutation!=='function' || !recall ||
            typeof recall.planReviewCandidates!=='function' || !Array.isArray(items) ||
            !options || typeof options.isCurrent!=='function' || typeof guard!=='function')
            return Promise.resolve(fail('VALIDATION_FAILED'));
        var captured,opts;
        try {
            captured=JSON.parse(JSON.stringify(items));
            opts=JSON.parse(JSON.stringify({source:options.source,sourceMemoryIds:options.sourceMemoryIds,sourceMessageCount:options.sourceMessageCount}));
            opts.isCurrent=options.isCurrent;
        } catch (_) { return Promise.resolve(fail('VALIDATION_FAILED')); }
        return mutateMemoryKey(contactId,'chat_memories_',guard,function(raw,id) {
            var plan=storage.planMemoryPrimaryMutation(id,raw,function(list) {
                return recall.planReviewCandidates(id,captured,opts,list);
            });
            if (!plan.ok) return plan;
            var verifySource=plan.verifySource;
            plan.verifySource=function() { return opts.isCurrent()===true && (!verifySource || verifySource()); };
            return plan;
        });
    }

    function guardAllows(guard, latest) {
        if (!guard) return true;
        try {
            // Guards are observers, never storage mutators. Give callbacks a
            // separate snapshot so a badly behaved guard cannot alter data.
            return guard(JSON.parse(JSON.stringify(latest))) === true;
        } catch (e) { return null; }
    }

    var ChatHistoryAtomic = {
        writerId: writerId,
        hideMemoryArchiveEntry: hideMemoryArchiveEntry,
        upsertMemory: upsertMemory,
        replaceMemories: replaceMemories,
        reviewMemoryRevision: reviewMemoryRevision,
        appendPendingSummary: appendPendingSummary,
        appendReviewCandidates: appendReviewCandidates,
        observeLegacyWrite: function (key, value) {
            if (coordinatorPromise) coordinatorPromise.then(function (coordinator) {
                coordinator.observe(key, value);
            }).catch(function () {});
        },
        initializeIfAbsent: async function (contactId, initial, options) {
            if (!Array.isArray(initial) ||
                (options != null && (typeof options !== 'object' || Array.isArray(options)))) {
                return fail('VALIDATION_FAILED');
            }
            return withLatest(contactId, function (latest) {
                return { ok: true, value: latest, output: latest, alreadyPersisted: true };
            }, initial, options);
        },

        // One or more ordinary/AI/group message bubbles are appended together.
        // The caller may check the latest state under the lock via guard.
        appendManyIf: async function (contactId, messages, guard, initial, options) {
            if (!Array.isArray(messages) || !messages.length ||
                !messages.every(validMessage) ||
                (guard != null && typeof guard !== 'function') ||
                (initial !== undefined && !Array.isArray(initial)) ||
                (options != null && (typeof options !== 'object' || Array.isArray(options)))) {
                return fail('VALIDATION_FAILED');
            }

            return withLatest(contactId, function (latest) {
                var allowed = guardAllows(guard, latest);
                if (allowed === null) return fail('GUARD_FAILED');
                if (!allowed) return fail('STALE_CONTEXT');

                var pending = [];
                var seen = Object.create(null);
                for (var i = 0; i < messages.length; i++) {
                    var item = messages[i];
                    if (item.mid == null || String(item.mid) === '') {
                        pending.push(item);
                        continue;
                    }
                    var mid = String(item.mid);
                    if (Object.prototype.hasOwnProperty.call(seen, mid)) {
                        if (seen[mid] !== JSON.stringify(item)) return fail('CONFLICT');
                        continue;
                    }
                    seen[mid] = JSON.stringify(item);
                    var existing = null;
                    for (var j = 0; j < latest.length; j++) {
                        if (latest[j] && latest[j].mid != null && String(latest[j].mid) === mid) {
                            existing = latest[j];
                            break;
                        }
                    }
                    if (existing) {
                        if (JSON.stringify(existing) !== JSON.stringify(item)) return fail('CONFLICT');
                    } else {
                        pending.push(item);
                    }
                }
                var skipped = messages.length - pending.length;
                return {
                    ok: true, value: pending.length ? latest.concat(pending) : latest,
                    alreadyPersisted: pending.length === 0,
                    output: { appended: pending.length, skipped: skipped }
                };
            }, initial, options);
        },

        // Backward compatible response shape for the existing notifier.
        appendIf: async function (contactId, message, guard, initial, options) {
            if (!validMessage(message)) return fail('VALIDATION_FAILED');
            var outcome = await ChatHistoryAtomic.appendManyIf(contactId, [message], guard, initial, options);
            if (!outcome.ok) return outcome;
            return { ok: true, value: message, meta: outcome.meta };
        },

        // For edits, removals or regenerated replies: reject changes when
        // any other tab has modified this conversation since it was read.
        // Do not silently merge destructive operations with newer messages.
        replaceIfUnchanged: async function (contactId, expected, replacement, initial, options) {
            if (!Array.isArray(expected) || !Array.isArray(replacement) ||
                (initial !== undefined && !Array.isArray(initial)) ||
                (options != null && (typeof options !== 'object' || Array.isArray(options)))) {
                return fail('VALIDATION_FAILED');
            }
            return withLatest(contactId, function (latest) {
                if (JSON.stringify(latest) !== JSON.stringify(expected)) {
                    return fail('CONFLICT');
                }
                return { ok: true, value: replacement, output: {
                    replaced: true
                } };
            }, initial, options);
        }
    };

    global.ChatHistoryAtomic = ChatHistoryAtomic;
})(window);
