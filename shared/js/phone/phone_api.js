/* Local API-usage observation; never sends a network request or stores prompts.
 * The ledger is an estimate-free browser record, not a provider invoice. */
(function (global) {
    'use strict';
    if (global.PhoneUsageLedger) return;
    var DB = 'maomao-api-usage-v1', STORE = 'attempts', INDEX = 'scopeTime';
    var RETAIN_MS = 35 * 86400000, MAX_ROWS = 10000, MAX_PAGE = 200;
    var features = new Set(['chat','group-chat','date','memory','moments','forum','voice','video','image','translation','rewrite','notification','npc-social','worldbook','music','live','settings','tts','unknown']);
    var opened;
    var pendingWrites=new Set();
    function tracked(p){pendingWrites.add(p);p.then(function(){pendingWrites.delete(p);},function(){pendingWrites.delete(p);});return p;}
    function safeId(value) {
        if (typeof value !== 'string' && typeof value !== 'number') return null;
        var s = String(value);
        return /^[A-Za-z0-9._:@/\-]{1,128}$/.test(s) && !/^(?:sk-|bearer|api[_-]?key)/i.test(s) && !s.includes('://') ? s : null;
    }
    function accountScope() {
        var doc = global.document;
        var meta = doc && doc.querySelector && doc.querySelector('meta[name="mao-account-id"]');
        var declared = meta && String(meta.getAttribute('content') || '').trim();
        var o = global.__MAO_ACCOUNT_SCOPE__;
        if (meta || o) {
            var id = o && String(o.accountId || '').trim();
            if (!id || !o || o.ready !== true || (meta && declared !== id)) return null;
            return { key:'account:' + id, object:o, id:id };
        }
        return { key:'local:', object:undefined, id:null };
    }
    function still(scope) {
        var now = accountScope();
        return !!(scope && now && scope.key === now.key && scope.object === now.object && scope.id === now.id);
    }
    function int(value) { return Number.isSafeInteger(value) && value >= 0 ? value : null; }
    // A row's usage can be summed exactly even at the full retention cap.
    function tokenCount(value){return int(value)!==null && value<=Math.floor(Number.MAX_SAFE_INTEGER/MAX_ROWS)?value:null;}
    function usageValues(raw) {
        raw = raw && typeof raw === 'object' ? raw : {};
        var input = tokenCount(raw.prompt_tokens); if (input === null) input = tokenCount(raw.input_tokens);
        var output = tokenCount(raw.completion_tokens); if (output === null) output = tokenCount(raw.output_tokens);
        var total = tokenCount(raw.total_tokens);
        if (total === null && input !== null && output !== null) total = tokenCount(input + output);
        var cache = tokenCount(raw.prompt_tokens_details && raw.prompt_tokens_details.cached_tokens);
        if (cache === null) cache = tokenCount(raw.input_tokens_details && raw.input_tokens_details.cached_tokens);
        return {inputTokens:input, outputTokens:output, totalTokens:total, cachedInputTokens:cache};
    }
    function openDb() {
        if (opened) return opened;
        var promise = new Promise(function(resolve,reject) {
            if (!global.indexedDB) { reject(new Error('USAGE_STORAGE_UNAVAILABLE')); return; }
            var req = global.indexedDB.open(DB, 1);
            req.onupgradeneeded = function(){
                var store = req.result.createObjectStore(STORE,{keyPath:['scope','attemptId']});
                store.createIndex(INDEX,['scope','time'],{unique:false});
            };
            req.onerror = function(){ reject(req.error); };
            req.onblocked = function(){ reject(new Error('USAGE_STORAGE_BLOCKED')); };
            req.onsuccess = function(){
                var db=req.result;
                db.onversionchange=function(){db.close(); opened=undefined;};
                resolve(db);
            };
        });
        opened = promise;
        promise.catch(function(){ if(opened===promise) opened=undefined; });
        return promise;
    }
    function range(scope, from, to) {
        return global.IDBKeyRange.bound([scope,from],[scope,to]);
    }
    function transact(scope, mode, work) {
        return openDb().then(function(db){
            if (!still(scope)) return {ok:false};
            return new Promise(function(resolve){
                var tx, answer = false;
                try {
                    tx = db.transaction(STORE,mode);
                    tx.oncomplete=function(){ resolve(still(scope)?{ok:true,value:answer}:{ok:false}); };
                    tx.onerror=tx.onabort=function(){resolve({ok:false});};
                    work(tx.objectStore(STORE),function(value){answer=value;},tx);
                } catch (_) {
                    if (tx) try {tx.abort();} catch (_) {}
                    resolve({ok:false});
                }
            });
        }).catch(function(){return {ok:false};});
    }
    function prune(store, scope, now) {
        var index=store.index(INDEX);
        var older=index.openCursor(range(scope.key,0,Math.max(0,now-RETAIN_MS)));
        older.onsuccess=function(){
            var c=older.result;
            if(c){c.delete(); c.continue(); return;}
            var r=range(scope.key,0,Number.MAX_SAFE_INTEGER), count=index.count(r);
            count.onsuccess=function(){
                var left=count.result-MAX_ROWS;
                if(left<=0)return;
                var cursor=index.openCursor(r);
                cursor.onsuccess=function(){
                    var entry=cursor.result;
                    if(entry && left>0){entry.delete(); left--; if(left>0)entry.continue();}
                };
            };
        };
    }
    function begin(meta) {
        var scope=accountScope();
        meta=meta||{};
        var attempt=safeId(meta.attemptId), request=safeId(meta.requestId);
        if(!scope || !attempt || !request) return null;
        var row={scope:scope.key, attemptId:attempt, requestId:request, time:Date.now(),
            feature:features.has(meta.feature)?meta.feature:'unknown',
            kind:['image','chat','tts'].includes(meta.kind)?meta.kind:'unknown',
            model:safeId(meta.model), profileId:safeId(meta.profileId), roleId:safeId(meta.roleId),
            conversationId:safeId(meta.conversationId), state:'pending',
            inputTokens:null, outputTokens:null, totalTokens:null, cachedInputTokens:null};
        var token={scope:scope,attemptId:attempt,requestId:request};
        token.ready=tracked(transact(scope,'readwrite',function(store,set,tx){
            var get=store.get([scope.key, attempt]);
            get.onsuccess=function(){
                if(!still(scope)){tx.abort();return;}
                if(get.result){set(false);return;} // duplicates never restart another attempt
                store.add(row); set(true); prune(store,scope,row.time);
            };
        }).then(function(r){return !!(r.ok && r.value);}));
        return token;
    }
    function finish(token, result) {
        if(!token || !still(token.scope)) return Promise.resolve(false);
        result=result || {};
        var values=usageValues(result.usage);
        var state=['success','error','cancelled'].includes(result.state)?result.state:'error';
        var status=int(result.status);
        if(status===null || status<100 || status>599)status=null;
        return tracked(token.ready.then(function(created){
            if(!created || !still(token.scope))return false;
            return transact(token.scope,'readwrite',function(store,set,tx){
                var get=store.get([token.scope.key,token.attemptId]);
                get.onsuccess=function(){
                    if(!still(token.scope)){tx.abort();return;}
                    var row=get.result;
                    if(!row || row.requestId!==token.requestId || row.state!=='pending'){set(false);return;}
                    Object.assign(row,values,{state:state,status:status});
                    store.put(row);set(true);
                };
            }).then(function(r){return !!(r.ok && r.value);});
        }));
    }
    function newTotals(){
        return {attempts:0,success:0,error:0,cancelled:0,pending:0,
            inputTokens:0,outputTokens:0,totalTokens:0,cachedInputTokens:0,
            inputKnown:0,outputKnown:0,totalKnown:0,cachedInputKnown:0,totalUnknown:0};
    }
    function add(t,row){
        t.attempts++; if(['success','error','cancelled','pending'].includes(row.state))t[row.state]++;
        ['input','output','total','cachedInput'].forEach(function(k){
            var val=tokenCount(row[k+'Tokens']);
            if(val!==null){t[k+'Known']++; t[k+'Tokens']+=val;}
        });
        if(row.state!=='pending' && row.totalTokens===null)t.totalUnknown++;
    }
    var groupKeys=['feature','model','profileId','roleId','conversationId','kind','day'];
    function publicRow(row){
        var copy={...row}; delete copy.scope; return copy;
    }
    function query(params){
        var owner=accountScope();
        return Promise.allSettled(Array.from(pendingWrites)).then(function(){return still(owner)?queryNow(params):{available:false,reason:'ACCOUNT_SCOPE_UNAVAILABLE'};});
    }
    function queryNow(params){
        params=params||{};var scope=accountScope();
        if(!scope)return Promise.resolve({available:false,reason:'ACCOUNT_SCOPE_UNAVAILABLE'});
        if(params.visibleOnly===true&&global.document?.hidden)return Promise.resolve({available:false,reason:'PAGE_HIDDEN'});
        var now=Date.now(), floor=now-RETAIN_MS;
        var from=Math.max(floor, int(params.from)===null?floor:params.from);
        var to=Math.min(now,int(params.to)===null?now:params.to);
        var limit=Math.max(1,Math.min(MAX_PAGE,int(params.limit)||50));
        var offset=Math.min(MAX_ROWS,int(params.offset)||0), group=groupKeys.includes(params.groupBy)?params.groupBy:'feature';
        var totals=newTotals(), groups=new Map(), rows=[], count=0;
        var retainedCount=0, earliestTime=null;
        function coverage(){return {retentionDays:35,retentionLimit:MAX_ROWS,retainedCount:retainedCount,earliestTime:earliestTime,capacityReached:retainedCount>=MAX_ROWS,possiblyTruncated:retainedCount>=MAX_ROWS&&(earliestTime===null||from<earliestTime)};}
        var filters=groupKeys.filter(function(k){return k!=='day'&&params[k]!==undefined;});
        if(from>to)return Promise.resolve({available:true,from:from,to:to,totals:totals,groups:[],rows:[],count:0,hasMore:false});
        return transact(scope,'readonly',function(store,set,tx){
            var index=store.index(INDEX), fullRange=range(scope.key,0,Number.MAX_SAFE_INTEGER);
            var countAll=index.count(fullRange); countAll.onsuccess=function(){retainedCount=countAll.result;};
            var oldest=index.openCursor(fullRange,'next'); oldest.onsuccess=function(){if(oldest.result)earliestTime=oldest.result.value.time;};
            var cur=index.openCursor(range(scope.key,from,to),'prev');
            cur.onsuccess=function(){
                if(!still(scope)||(params.visibleOnly===true&&global.document?.hidden)){tx.abort();return;}
                var cursor=cur.result;if(!cursor){set(true);return;}
                var row=cursor.value;
                if(filters.every(function(k){return params[k]==='unknown'?(row[k]===null||row[k]===undefined||row[k]==='unknown'):row[k]===params[k];})){
                    var day=new Date(row.time), g=group==='day'?[day.getFullYear(),String(day.getMonth()+1).padStart(2,'0'),String(day.getDate()).padStart(2,'0')].join('-'):row[group]||'unknown';
                    if(!groups.has(g))groups.set(g,newTotals());
                    add(groups.get(g),row); add(totals,row);
                    if(count>=offset && rows.length<limit)rows.push(publicRow(row));
                    count++;
                }
                cursor.continue();
            };
        }).then(function(r){
            if(!r.ok)return {available:false,reason:'USAGE_STORAGE_UNAVAILABLE'};
            return {available:true,from:from,to:to,totals:totals,groups:Array.from(groups,function(kv){return {key:kv[0],...kv[1]};})
                .sort(function(a,b){return b.totalTokens-a.totalTokens||b.attempts-a.attempts||String(a.key).localeCompare(String(b.key));}),
                rows:rows,count:count,hasMore:offset+rows.length<count,coverage:coverage()};
        });
    }
    // Explicit per-use classification wins. Only map unambiguous dedicated routes.
    function routeFeature(){
        var path=String(global.location && global.location.pathname || '');
        if(/\/chat\/date\/(date|journey)\.html$/.test(path))return 'date';
        if(/\/(?:memory-space(?:\/[^/]+)?|worldbook\/memory\/[^/]+)\.html$/.test(path))return 'memory';
        if(/\/forum\/(forum|forum-detail|post-create)\.html$/.test(path))return 'forum';
        if(/\/chat\/moments\/moments\.html$/.test(path))return 'moments';
        if(/\/companion\/live\.html$/.test(path))return 'live';
        if(/\/settings\/(settings|image-generation)\.html$/.test(path))return 'settings';
        return 'unknown';
    }
    function activeProfile(config, model) {
        try {
            var store=global.PhoneStorage, id=store?.getActiveProfileId?.(), list=store?.getApiProfiles?.();
            var profile=Array.isArray(list)&&list.find(function(p){return p&&String(p.id)===String(id);});
            // Use only when this exact credentials/model config came from the active profile.
            if(profile && config && profile.apiKey===config.apiKey && String(profile.baseUrl||'').replace(/\/+$/,'')===String(config.baseUrl||'').replace(/\/+$/,'') &&
                (profile.model===model || profile.imageModel===model || Array.isArray(profile.fallbackModels)&&profile.fallbackModels.includes(model))) return safeId(id);
        }catch(_){}
        return null;
    }
    function start(opts, config, model, kind, requestId, attemptId){
        opts=opts||{};
        var context=opts.usageContext && typeof opts.usageContext==='object'?opts.usageContext:{};
        var feature=features.has(context.feature)?context.feature:(kind==='image'?'image':routeFeature());
        return begin({kind:kind,requestId:requestId,attemptId:attemptId,feature:feature,model:model,
            profileId:safeId(context.profileId)||activeProfile(config,model),
            roleId:safeId(context.roleId),conversationId:safeId(context.conversationId)});
    }
    global.PhoneUsageLedger=Object.freeze({begin:begin,finish:finish,query:query,start:start});
})(typeof window==='undefined'?globalThis:window);

/* ============================================================
 * phone_api.js  —  公共 AI 请求层
 *
 * 职责：
 *   1. 统一 fetch /chat/completions
 *   2. JSON 清洗（去 markdown 代码块、去解释前言、只留纯 JSON）
 *   3. 错误处理（HTTP 错误 / 超时 / 解析失败）
 *   4. logApiCall 记录（存入 api_call_logs）
 *
 * 依赖 phone_storage.js 的 getApiConfig / pushApiLog。
 * 被 phone_context / phone_engine / 各 App 调用。
 * ============================================================ */

(function (global) {
    'use strict';

    var Storage = global.PhoneStorage;
    if (!Storage) {
        console.warn('[PhoneAPI] PhoneStorage 未加载');
    }

    var NS = global.PhoneAPI = {};
    // Match the diagnostics endpoint rules without rewriting saved profiles.
    // Only remove known OpenAI-compatible suffixes; keep custom reverse proxy paths.
    NS.normalizeChatBaseUrl = function (value) {
        var original = String(value || '').trim();
        if (original.length>2048 || !/^https?:\/\/[^/\s?#]+(?:[/?#]|$)/i.test(original) || /^https?:\/\/[^/\s?#]*@/i.test(original) || /[?#]/.test(original)) return original;
        var normalized = original.replace(/\/+$/, '').replace(/\/(?:chat\/completions|images\/generations|models)\/?$/i, '');
        if (/^https:\/\/api\.openai\.com$/i.test(normalized)) normalized += '/v1';
        return normalized;
    };

    function byteLength(value) {
        var bytes = 0;
        for (var character of value) {
            var code = character.codePointAt(0);
            bytes += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
        }
        return bytes;
    }

    function validateMessages(messages, requestFields) {
        var text = 0;
        var imageBytes = 0;
        function count(value) {
            if (typeof value !== 'string') return false;
            text += Array.from(value).length;
            return true;
        }
        if (!Array.isArray(messages) || !messages.length) return {ok:false,code:'INVALID_MESSAGES'};
        for (var message of messages) {
            if (!message || !count(message.role)) return {ok:false,code:'INVALID_MESSAGES'};
            if (count(message.content)) continue;
            if (!Array.isArray(message.content)) return {ok:false,code:'INVALID_MESSAGES'};
            for (var part of message.content) {
                if (part?.type === 'text' && count(part.text)) continue;
                var url = part?.image_url?.url;
                if (part?.type !== 'image_url' || typeof url !== 'string') return {ok:false,code:'INVALID_MESSAGES'};
                if (url.startsWith('data:')) imageBytes += byteLength(url);
                else count(url);
            }
        }
        var bytes = byteLength(JSON.stringify(requestFields ? {...requestFields, messages:messages} : messages));
        return {ok:text <= 24000 && imageBytes <= 4 * 1024 * 1024 && bytes <= 5 * 1024 * 1024,
            code:'FINAL_PAYLOAD_BUDGET', text:text, imageBytes:imageBytes, bytes:bytes};
    }

    NS.validateMessages = validateMessages;

    // Central dispatch guard shared by every model outlet (PhoneAPI + PhoneStream).
    // Pages protected by the Worker carry a `mao-account-id` meta plus the account
    // scope script. If the page declares an account but the scope failed to load
    // (or points at a different account), refuse to spend a model request: the
    // prompt was assembled for an identity the page can no longer prove.
    // Unprotected local/offline pages have neither marker and stay unchanged.
    NS.assertDispatchAllowed = function () {
        var doc = global.document;
        var meta = doc && typeof doc.querySelector === 'function'
            ? doc.querySelector('meta[name="mao-account-id"]') : null;
        var pageAccount = meta && typeof meta.getAttribute === 'function'
            ? String(meta.getAttribute('content') || '').trim() : '';
        if (!pageAccount) return;
        var scope = global.__MAO_ACCOUNT_SCOPE__;
        var error = new Error('ACCOUNT_SCOPE_UNAVAILABLE');
        error.code = 'ACCOUNT_SCOPE_UNAVAILABLE';
        if (!scope || scope.ready !== true) throw error;
        if (String(scope.accountId || '').trim() !== pageAccount) {
            var mismatch = new Error('ACCOUNT_SCOPE_MISMATCH');
            mismatch.code = 'ACCOUNT_SCOPE_MISMATCH';
            throw mismatch;
        }
    };
    // Bind all attempts and callbacks to the original document session, even
    // when a later session has the same account ID.
    NS.captureRequestScope = function () {
        var scope = global.__MAO_ACCOUNT_SCOPE__;
        var id = scope && scope.accountId;
        return function () {
            if (global.__MAO_ACCOUNT_SCOPE__ !== scope ||
                (scope && (!scope.ready || scope.accountId !== id))) {
                var error = new Error('CONTEXT_ACCOUNT_CHANGED');
                error.code = 'ACCOUNT_SCOPE_CHANGED';
                throw error;
            }
            NS.assertDispatchAllowed();
        };
    };
    NS.serializeChatRequest = function (body) {
        if (!body || typeof body.model !== 'string' || !body.model.trim() ||
            typeof body.stream !== 'boolean' || !Number.isFinite(body.temperature) ||
            (body.top_p != null && (!Number.isFinite(body.top_p) || body.top_p <= 0 || body.top_p > 1)) ||
            (body.max_tokens != null && (!Number.isSafeInteger(body.max_tokens) || body.max_tokens < 1))) {
            throw new Error('INVALID_REQUEST_BODY');
        }
        var serialized = JSON.stringify(body);
        var snapshot = JSON.parse(serialized);
        var result = validateMessages(snapshot.messages, snapshot);
        if (!result.ok) throw new Error(result.code);
        return serialized;
    };

    // The existing complete()/completeJSON() path forwards opts.signal to fetch
    // and aborts on pagehide. Advertise that verified contract to NPC discovery.
    NS.supportsAbortSignal = true;

    var DEFAULT_TIMEOUT = 15000;

    function observeRequest(url, messages) {
        try {
            var monitor = global.PhoneApiMonitor;
            var request = monitor?.begin(url);
            if (!request) return;
            return function (text, error, usage) {
                try { monitor.complete(request, messages, text, error, usage); }
                catch { /* Diagnostics cannot change the request outcome. */ }
            };
        } catch { /* Storage and diagnostics are optional. */ }
    }

    // Same structured-code policy as PhoneStream. A bare 429 is ambiguous;
    // never infer the cause from arbitrary provider text or retain that text.
    function classifyProviderLimit(status, body) {
        if (![402, 403, 429].includes(status)) return '';
        try {
            var error = JSON.parse(body)?.error;
            if (!error || typeof error !== 'object') return '';
            var codes = [error.code, error.type].filter(function (v) { return typeof v === 'string'; })
                .map(function (v) { return v.trim().toLowerCase(); });
            if (codes.some(function (v) {
                return ['insufficient_quota', 'quota_exceeded', 'quota_exhausted', 'billing_hard_limit_reached',
                    'insufficient_balance', 'credit_balance_too_low'].includes(v);
            })) return 'quota';
            if (status === 429 && codes.some(function (v) {
                return ['rate_limit_exceeded', 'rate_limited', 'rate_limit_error', 'too_many_requests'].includes(v);
            })) return 'rate_limit';
        } catch (_) {}
        return '';
    }

    /* ========== 单次 completion ========== */

    NS.complete = function (opts) {
        return completeRequest(opts, false);
    };

    // 设置页「测试生成」诊断出口：用 max_tokens=1 的最小请求验证模型与生成权限。
    // 刻意复用 completeRequest（同一鉴权头、超时、账号分发闸门、监控与日志），
    // 不另建第二套聊天补全传输；成功返回正文文本，失败按原异常（含 status）抛出。
    NS.probeGeneration = function (opts) {
        opts = opts || {};
        return completeRequest({
            apiConfig: opts.apiConfig,
            messages: [{ role: 'user', content: opts.prompt || 'ping' }],
            maxTokens: 1,
            temperature: 0,
            timeoutMs: opts.timeoutMs || 20000,
            usageContext:{feature:'settings'}
        }, false);
    };

    // One business terminal per request, including structured-output validation (#533).
    async function completeRequest(opts, structured) {
        opts = opts || {};
        // opts: { system, user, messages, temperature, model, timeoutMs, signal? }
        var config = opts.apiConfig || (Storage ? Storage.getApiConfig() : {});
        var apiKey = (config.apiKey || '').trim();
        var requestId = global.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
        var attemptId;
        function reportTerminal(kind, status) {
            reportDiagnostic(opts, { stage: 'request-terminal', requestId: requestId,
                attemptId: attemptId, kind: kind, status: status });
        }
        if (!apiKey) {
            reportTerminal('config');
            var err = new Error(config.configurationError==='API_PROFILE_SELECTION_REQUIRED'?'API 预设待确认，请在设置中重新选择':'未配置 API Key');
            log('error', opts.model || config.model, 0, err.message, requestId);
            return Promise.reject(err);
        }

        var baseUrl = NS.normalizeChatBaseUrl(config.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
        var model = (opts.model || config.model || 'gpt-3.5-turbo').trim();
        var temperature = opts.temperature != null ? opts.temperature : (config.temperature != null ? config.temperature : 0.8);
        var timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT;

        var messages = opts.messages || [
            { role: 'system', content: opts.system || '' },
            { role: 'user',   content: opts.user   || '' }
        ];

        var body = {
            model: model,
            messages: messages,
            temperature: temperature,
            stream: false
        };
        // 高级参数（API 设置多方案升级）：仅在明确设置时发送，留空 = 用服务商默认值
        var maxTokens = Number(opts.maxTokens ?? config.maxTokens);
        if (maxTokens > 0) body.max_tokens = Math.floor(maxTokens);
        var topP = Number(config.topP);
        if (topP > 0 && topP < 1) body.top_p = topP;

        var serialized;
        try { serialized = NS.serializeChatRequest(body); }
        catch (error) { reportTerminal('config'); throw error; }

        var start = Date.now();
        var controller = new AbortController();
        var externalSignal = opts.signal;
        var cancelledByCaller = false;
        var timedOut = false;
        var terminal = false;
        var timer;
        var httpStatus;
        var observe;
        var usageAttempt, usageStatus;
        var responseText = '';
        var usage;
        var rejectAbort;
        var abortPromise = new Promise(function (_, reject) { rejectAbort = reject; });
        // A pre-aborted request may not enter a race at all.
        abortPromise.catch(function () {});
        function abortError() {
            var error = new Error(cancelledByCaller ? '请求已取消' : '请求超时（' + timeoutMs + 'ms）');
            if (cancelledByCaller) error.name = 'AbortError';
            return error;
        }
        function abortRequest(caller) {
            if (terminal || controller.signal.aborted) return;
            cancelledByCaller = caller;
            timedOut = !caller;
            rejectAbort(abortError());
            controller.abort();
        }
        function onCallerAbort() { abortRequest(true); }
        var verifyScope = NS.captureRequestScope();
        function ensureActive() { verifyScope(); if (controller.signal.aborted) throw abortError(); }
        function bounded(promise) { return Promise.race([promise, abortPromise]); }
        function httpError(detail) {
            var error = new Error('HTTP ' + httpStatus + (opts.onDiagnostic || !detail ? '' : ' ' + String(detail).slice(0, 200)));
            error.status = httpStatus;
            var category = classifyProviderLimit(httpStatus, detail);
            if (category) error.category = category;
            return error;
        }
        var canListen = externalSignal && typeof externalSignal.addEventListener === 'function';
        var canListenPage = typeof global.addEventListener === 'function' && typeof global.removeEventListener === 'function';
        var requestUrl = /\/chat\/completions$/i.test(baseUrl) ? baseUrl : baseUrl + '/chat/completions';
        try {
            if (externalSignal && externalSignal.aborted) onCallerAbort();
            ensureActive(); // Do not start or record a network request after cancellation.
            if (canListen) externalSignal.addEventListener('abort', onCallerAbort, { once: true });
            if (canListenPage) global.addEventListener('pagehide', onCallerAbort, { once: true });
            timer = setTimeout(function () { abortRequest(false); }, timeoutMs);
            try { opts.verifyDispatch?.(); } catch (_) {
                var denied = new Error('请求授权已变化');
                denied.code = 'DISPATCH_DENIED';
                throw denied;
            }
            // Shared identity guard: every caller inherits it, including pages
            // that never pass verifyDispatch.
            try { NS.assertDispatchAllowed(); } catch (guardError) {
                var guardDenied = new Error('页面身份已失效');
                guardDenied.code = guardError.code || 'ACCOUNT_SCOPE_UNAVAILABLE';
                throw guardDenied;
            }
            observe = observeRequest(requestUrl, body.messages);
            ensureActive();
            attemptId = requestId + ':1';
            try { usageAttempt=global.PhoneUsageLedger?.start(opts,config,model,'chat',requestId,attemptId); } catch (_) {}
            var fetchPromise = Promise.resolve(fetch(requestUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + apiKey
                },
                signal: controller.signal,
                body: serialized
            }));
            // A non-cooperating fetch adapter can resolve after our terminal.
            fetchPromise.then(function (late) {
                if (controller.signal.aborted && late?.body && typeof late.body.cancel === 'function') {
                    try { Promise.resolve(late.body.cancel()).catch(function () {}); } catch (_) {}
                }
            }, function () {});
            var response = await bounded(fetchPromise);
            ensureActive();
            usageStatus=response.status;
            if (!response.ok) {
                httpStatus = response.status;
                var detail = '';
                try { detail = await bounded(response.text()); try { usage=JSON.parse(detail)?.usage; } catch (_) {} }
                catch (error) { if (cancelledByCaller || (timedOut && httpStatus >= 500)) throw abortError(); }
                if (cancelledByCaller) throw abortError();
                throw httpError(detail);
            }
            var data = await bounded(response.json());
            ensureActive();
            var choice = data?.choices?.[0];
            var content = choice?.message?.content;
            var text = typeof content === 'string' ? content : Array.isArray(content)
                ? content.map(function (part) { return typeof part?.text === 'string' ? part.text : ''; }).join('')
                : '';
            responseText = text;
            usage = data?.usage;
            reportDiagnostic(opts, {
                stage: 'response', characters: text.length, fenced: /\x60\x60\x60/.test(text),
                finish: choice?.finish_reason === 'length' ? 'length' : choice?.finish_reason === 'stop' ? 'stop' : 'other',
                reasoningOnly: !text && Boolean(choice?.message?.reasoning_content || choice?.message?.reasoning)
            });
            ensureActive();
            if (structured) {
                var parsed = cleanJSON(text);
                reportDiagnostic(opts, { stage: 'parse', ok: parsed.ok });
                ensureActive();
                terminal = true;
                observe?.(text, parsed.ok ? null : { kind: 'stream' }, usage);
                try { global.PhoneUsageLedger?.finish(usageAttempt,{state:parsed.ok?'success':'error',status:usageStatus,usage:usage}); } catch (_) {}
                reportTerminal(parsed.ok ? 'success' : 'stream');
                log(parsed.ok ? 'success' : 'error', model, start, parsed.ok ? '' : '模型返回的 JSON 格式无效', requestId, attemptId);
                return parsed;
            }
            if (!text.trim()) throw new Error('API 已连接，但没有返回可用的聊天正文');
            terminal = true;
            observe?.(text, null, usage);
            try { global.PhoneUsageLedger?.finish(usageAttempt,{state:'success',status:usageStatus,usage:usage}); } catch (_) {}
            reportTerminal('success');
            log('success', model, start, '', requestId, attemptId);
            return text;
        } catch (err) {
            terminal = true;
            verifyScope(); // Never report old response data into the next session.
            if (cancelledByCaller) err = abortError();
            else if (timedOut && (!httpStatus || httpStatus >= 500)) {
                err = abortError();
                httpStatus = null;
            } else if (httpStatus && err?.status !== httpStatus) err = httpError('');
            else if (err && err.name === 'AbortError') err = new Error('请求已中断');
            var outcome = cancelledByCaller ? { kind: 'cancelled' }
                : httpStatus ? { kind: 'http', status: httpStatus }
                : timedOut ? { kind: 'abort', reason: 'connect' }
                : { kind: err?.code === 'DISPATCH_DENIED' ? 'config' : 'network' };
            observe?.(responseText, outcome, usage);
            try { global.PhoneUsageLedger?.finish(usageAttempt,{state:cancelledByCaller?'cancelled':'error',status:usageStatus,usage:usage}); } catch (_) {}
            reportTerminal(outcome.kind, outcome.status);
            reportDiagnostic(opts, { stage: 'request-error', status: httpStatus || 0, timedOut: timedOut });
            // Keep raw provider errors out of persistent diagnostic logs.
            log('error', model, start, cancelledByCaller ? '请求已取消'
                : httpStatus ? 'HTTP ' + httpStatus
                : timedOut ? '请求超时（' + timeoutMs + 'ms）' : 'API 请求或响应解析失败', requestId, attemptId);
            throw err;
        } finally {
            clearTimeout(timer);
            if (canListen && typeof externalSignal.removeEventListener === 'function') {
                externalSignal.removeEventListener('abort', onCallerAbort);
            }
            if (canListenPage) global.removeEventListener('pagehide', onCallerAbort);
        }
    }


    /* ========== 图片生成（OpenAI-compatible Images API） ========== */
    var IMAGE_ERRORS = {
        IMAGE_INVALID_DATA: '图片服务返回的图片损坏或无法打开，未保存',
        IMAGE_DECODE_UNAVAILABLE: '当前浏览器无法校验图片，未保存',
        IMAGE_PROVIDER_QUOTA_EXHAUSTED: '生图服务额度不足，请检查服务商余额或切换预设',
        IMAGE_PROVIDER_RATE_LIMITED: '生图请求太频繁，请稍后再试',
        IMAGE_PROVIDER_LIMIT_UNKNOWN: '生图服务返回 429，未说明是限流还是额度不足，请先查看服务商用量',
        IMAGE_DOWNLOAD_FAILED: '图片已生成，但浏览器无法下载结果；请检查图片服务的跨域设置，或改用 Base64 响应'
    };
    function imageError(code, status, category) {
        var error = new Error(IMAGE_ERRORS[code] || '图片生成接口 HTTP ' + status);
        error.code = code;
        if (status) error.status = status;
        if (category) error.category = category;
        return error;
    }
    function imageHttpError(status, detail) {
        var category = classifyProviderLimit(status, detail);
        var code = category === 'quota' || status === 402 ? 'IMAGE_PROVIDER_QUOTA_EXHAUSTED'
            : category === 'rate_limit' ? 'IMAGE_PROVIDER_RATE_LIMITED'
            : status === 429 ? 'IMAGE_PROVIDER_LIMIT_UNKNOWN' : 'IMAGE_PROVIDER_HTTP_ERROR';
        return imageError(code, status, category);
    }
    // A declared MIME and valid Base64 are not evidence of a displayable
    // image. Wait for the browser decoder before returning bytes to any
    // caller, and release the temporary URL on success, failure, or abort.
    function verifyGeneratedImage(blob, signal) {
        if (!blob || !blob.size || !/^image\//i.test(blob.type || '')) {
            return Promise.reject(imageError('IMAGE_INVALID_DATA'));
        }
        if (typeof global.Image !== 'function' || typeof global.URL?.createObjectURL !== 'function' ||
            typeof global.URL?.revokeObjectURL !== 'function') {
            return Promise.reject(imageError('IMAGE_DECODE_UNAVAILABLE'));
        }
        return new Promise(function (resolve, reject) {
            var image = new global.Image();
            var url = '';
            var done = false;
            function finish(error) {
                if (done) return;
                done = true;
                image.onload = image.onerror = null;
                signal.removeEventListener('abort', abort);
                if (url) global.URL.revokeObjectURL(url);
                if (error) reject(error);
                else resolve(blob);
            }
            function abort() {
                var error = new Error('已中断图片校验');
                error.name = 'AbortError';
                finish(error);
                image.removeAttribute('src');
            }
            function invalid() { finish(imageError('IMAGE_INVALID_DATA')); }
            function decoded() {
                if (image.naturalWidth > 0 && image.naturalHeight > 0) finish();
                else invalid();
            }
            try {
                if (signal.aborted) { abort(); return; }
                url = global.URL.createObjectURL(blob);
                signal.addEventListener('abort', abort, { once: true });
                image.onerror = invalid;
                if (typeof image.decode !== 'function') image.onload = decoded;
                image.src = url;
                if (!done && typeof image.decode === 'function') image.decode().then(decoded, invalid);
            } catch (_) { invalid(); }
        });
    }

    // 图片模型单独配置；未配置时拒绝请求，避免聊天模型误触发计费。
    NS.generateImage = function (opts) {
        opts = opts || {};
        var config = Storage ? Storage.getApiConfig() : {};
        var apiKey = String(config.apiKey || '').trim();
        var model = String(opts.model || config.imageModel || '').trim();
        var prompt = String(opts.prompt || '').trim();
        var start = Date.now();
        if (!apiKey) {
            var keyError = new Error(config.configurationError==='API_PROFILE_SELECTION_REQUIRED'?'API 预设待确认，请在设置中重新选择':'未配置 API Key');
            log('error', model || config.model, 0, keyError.message);
            return Promise.reject(keyError);
        }
        if (!model) {
            var modelError = new Error('请先在设置中配置图片生成模型');
            log('error', 'image-generation', 0, modelError.message);
            return Promise.reject(modelError);
        }
        if (!prompt) {
            var promptError = new Error('图片描述不能为空');
            log('error', model, 0, promptError.message);
            return Promise.reject(promptError);
        }

        var baseUrl = String(config.baseUrl || 'https://api.openai.com/v1').trim();
        while (baseUrl.endsWith('/')) baseUrl = baseUrl.slice(0, -1);
        var endpoint = String(opts.endpoint || config.imageEndpoint || (baseUrl + '/images/generations')).trim();
        var endpointUrl;
        try {
            endpointUrl = new URL(endpoint);
            if (endpointUrl.protocol !== 'https:' && endpointUrl.protocol !== 'http:') {
                throw new Error('图片生成接口必须使用 HTTP 或 HTTPS');
            }
        } catch (urlError) {
            var endpointError = new Error('图片生成接口地址无效，请填写完整的 HTTP(S) URL');
            log('error', model, start, endpointError.message);
            return Promise.reject(endpointError);
        }

        var timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 90000;
        var controller = new AbortController();
        var timer = setTimeout(function () { controller.abort(); }, timeoutMs);
        var body = {
            model: model,
            prompt: prompt,
            n: 1,
            size: String(opts.size || config.imageSize || '1024x1024')
        };
        if (opts.quality) body.quality = String(opts.quality);

        var serialized = JSON.stringify(body);
        if (Array.from(prompt).length > 24000 || byteLength(serialized) > 128 * 1024) {
            clearTimeout(timer);
            return Promise.reject(new Error('IMAGE_REQUEST_BUDGET'));
        }

        function decodeBase64Image(encoded, mimeType) {
            var binary;
            var cleanEncoded = '';
            var encodedText = String(encoded);
            for (var j = 0; j < encodedText.length; j++) {
                if (encodedText.charCodeAt(j) > 32) cleanEncoded += encodedText.charAt(j);
            }
            try { binary = global.atob(cleanEncoded); }
            catch (error) { throw imageError('IMAGE_INVALID_DATA'); }
            var bytes = new Uint8Array(binary.length);
            for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            return new Blob([bytes], { type: mimeType || 'image/png' });
        }

        var verifyScope = NS.captureRequestScope();
        try { verifyScope(); } catch (error) { clearTimeout(timer); return Promise.reject(error); }
        var observe = observeRequest(endpointUrl.href, [{ content: body.prompt }]);
        var httpStatus, usageStatus;
        var usage, usageAttempt;
        var requestId=global.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
        try { usageAttempt=global.PhoneUsageLedger?.start(opts,config,model,'image',requestId,requestId+':1'); } catch (_) {}
        var requestPromise;
        try { requestPromise=fetch(endpointUrl.href, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + apiKey
            },
            signal: controller.signal,
            body: serialized
        }); } catch (error) { requestPromise=Promise.reject(error); }
        return Promise.resolve(requestPromise).then(function (response) {
            usageStatus=response.status;
            if (!response.ok) {
                httpStatus = response.status;
                return response.text().catch(function (error) {
                    if (error?.name === 'AbortError') throw error;
                    return '';
                }).then(function (txt) { try {usage=JSON.parse(txt)?.usage;} catch (_) {} throw imageHttpError(response.status, txt); });
            }
            return response.json();
        }).then(function (payload) {
            verifyScope();
            usage = payload?.usage;
            var item = payload && Array.isArray(payload.data) ? payload.data[0] : null;
            if (!item) throw new Error('图片生成服务没有返回图片');
            if (item.b64_json) {
                return decodeBase64Image(item.b64_json, item.mime_type || 'image/png');
            }
            if (item.url) {
                // 图片 URL 通常为临时地址。立即下载为 Blob，随后交给 MediaRepository 持久化。
                return fetch(String(item.url), { method: 'GET', signal: controller.signal }).then(function (imageResponse) {
                    if (!imageResponse.ok) {
                        httpStatus = imageResponse.status;
                        throw new Error('生成图片下载失败（HTTP ' + imageResponse.status + '）');
                    }
                    return imageResponse.blob();
                }).then(function (blob) {
                    var type = blob && blob.type ? blob.type.toLowerCase() : '';
                    if (type && type !== 'application/octet-stream' && type.indexOf('image/') !== 0) {
                        throw imageError('IMAGE_INVALID_DATA');
                    }
                    if (!blob || !blob.size) throw imageError('IMAGE_INVALID_DATA');
                    if (!type || type === 'application/octet-stream') blob = new Blob([blob], { type: item.mime_type || 'image/png' });
                    return blob;
                }).catch(function (downloadError) {
                    if (downloadError?.name === 'AbortError' || downloadError?.code === 'IMAGE_INVALID_DATA') throw downloadError;
                    throw imageError('IMAGE_DOWNLOAD_FAILED', httpStatus);
                });
            }
            throw new Error('图片生成服务返回格式不受支持（需要 data[0].b64_json 或 data[0].url）');
        }).then(function (blob) {
            verifyScope();
            return verifyGeneratedImage(blob, controller.signal);
        }).then(function (blob) {
            verifyScope();
            clearTimeout(timer);
            log('success', model, start);
            observe?.('', null, usage);
            try {global.PhoneUsageLedger?.finish(usageAttempt,{state:'success',status:usageStatus,usage:usage});} catch (_) {}
            return { blob: blob, mimeType: blob.type, model: model };
        }).catch(function (error) {
            clearTimeout(timer);
            verifyScope();
            observe?.('', httpStatus ? { kind: 'http', status: httpStatus }
                : { kind: error?.name === 'AbortError' ? 'abort' : 'network' });
            try {global.PhoneUsageLedger?.finish(usageAttempt,{state:'error',status:usageStatus,usage:usage});} catch (_) {}
            if (error && error.name === 'AbortError') error = new Error('图片生成请求超时（' + timeoutMs + 'ms）');
            log('error', model, start, error && error.message ? error.message : String(error));
            throw error;
        });
    };

    /* ========== JSON 输出请求 ========== */
    // 约定：prompt 里已经告诉 AI 只返回 JSON。
    // 这里负责清洗 + 解析 + 失败兜底。

    function reportDiagnostic(opts, details) {
        if (typeof opts.onDiagnostic !== 'function') return;
        try { opts.onDiagnostic(details); } catch (_) {}
    }

    NS.completeJSON = function (opts) {
        return completeRequest(opts, true);
    };

    /* ========== JSON 清洗 ========== */

    function cleanJSON(raw) {
        // Shared balanced JSON extractor, when loaded by the host app.
        // Invalid business data stays invalid; never turn prose into fake records.
        if (global.AIResponseParser && typeof global.AIResponseParser.parseJSON === 'function') {
            return global.AIResponseParser.parseJSON(raw);
        }
        var text = String(raw || '').trim();

        // 1. 去掉 markdown ```json ... ``` 包裹
        text = text.replace(/^```(?:json|JSON)?\s*/i, '').replace(/```\s*$/i, '');

        // 2. 找到第一个 { 或 [，最后一个 } 或 ]，截取中间
        var startObj = text.indexOf('{');
        var startArr = text.indexOf('[');
        var start = -1;
        if (startObj >= 0 && startArr >= 0) start = Math.min(startObj, startArr);
        else start = Math.max(startObj, startArr);

        var endObj = text.lastIndexOf('}');
        var endArr = text.lastIndexOf(']');
        var end = Math.max(endObj, endArr);

        if (start >= 0 && end > start) {
            text = text.slice(start, end + 1);
        }

        // 3. 尝试解析
        try {
            return { ok: true, data: JSON.parse(text), raw: text };
        } catch (parseErr) {
            return { ok: false, data: null, raw: text, error: parseErr.message };
        }
    }

    /* ========== 批量调用（整机刷新用） ========== */
    // 一次 system + 一次 user，要求 AI 返回多个 App 数据合并 JSON
    // 只发一次请求，内部 JSON 拆给各 App。

    NS.completeBundle = function (opts) {
        return NS.completeJSON(opts);
    };

    /* ========== 日志 ========== */

    function log(status, model, startMs, errorMsg, requestId, attemptId) {
        if (!Storage) return;
        try {
            Storage.pushApiLog({
                id: Date.now().toString(36) + Math.floor(Math.random() * 1000),
                ...(requestId ? { requestId: requestId, attemptId: attemptId } : {}),
                time: Date.now(),
                model: model || 'unknown',
                status: status,
                duration: startMs > 0 ? Math.max(0, Date.now() - startMs) : 0,
                errorMsg: (status === 'error' && errorMsg) ? String(errorMsg).slice(0, 200) : ''
            });
        } catch (e) {}
    }

    /* Active transport identity is shared by chat and other PhoneStorage
     * consumers. The standalone fallback uses the same fail-closed decision. */
    NS.resolveChatConfig = function (storage) {
        var store=storage||global.localStorage,config;
        if(global.PhoneStorage&&typeof global.PhoneStorage.resolveActiveApiConfig==='function') {
            config=global.PhoneStorage.resolveActiveApiConfig(store);
        } else {
            try {
                var raw=store&&store.getItem('api_profiles_v1'),mirrorRaw=store&&store.getItem('api_settings');
                var mirror=mirrorRaw==null?{}:JSON.parse(mirrorRaw);
                var obj=function(v){return v&&typeof v==='object'&&!Array.isArray(v);};
                if(raw==null)config=obj(mirror)?mirror:{configurationError:'API_PROFILE_SELECTION_REQUIRED'};
                else {
                    var rows=JSON.parse(raw),id=String(store.getItem('api_active_profile')||'');
                    if(!Array.isArray(rows)||!rows.length||!id||!rows.every(function(r){return obj(r)&&r.id!=null&&String(r.id).trim();})||new Set(rows.map(function(r){return String(r.id);})).size!==rows.length)throw Error('profile');
                    var active=rows.find(function(r){return String(r.id)===id;});
                    if(!active)throw Error('selection');
                    if(typeof active.apiKey!=='string'||typeof active.baseUrl!=='string'||typeof active.model!=='string'||(active.apiKey.trim()&&(!/^https?:\/\//i.test(active.baseUrl.trim())||!active.model.trim())))throw Error('invalid profile');
                    var norm=function(v){return String(v==null?'':v).trim();};
                    var same=obj(mirror)&&(String(mirror.id)===id||((mirror.id==null||mirror.id==='')&&rows.length===1))&&['apiKey','baseUrl','model'].every(function(k){return norm(mirror[k])===norm(active[k]);});
                    config=Object.assign({},same?mirror:{},active,{apiKey:norm(active.apiKey),baseUrl:norm(active.baseUrl),model:norm(active.model)});
                }
            }catch(_){config={apiKey:'',configurationError:'API_PROFILE_SELECTION_REQUIRED'};}
        }
        return {
            ...(config.configurationError?{configurationError:config.configurationError}:{}),
            memoryCount: config.memoryCount,
            apiKey: String(config.apiKey || '').trim(),
            baseUrl: String(config.baseUrl || 'https://api.openai.com/v1').trim(),
            model: String(config.model || 'gpt-4o-mini').trim(),
            temperature: config.temperature != null ? config.temperature : 0.7,
            maxTokens: config.maxTokens,
            topP: config.topP,
            replyBubbleMode: config.replyBubbleMode || config.bubbleMode || 'auto',
            fallbackModels: Array.isArray(config.fallbackModels) ? config.fallbackModels : []
        };
    };

})(typeof window !== 'undefined' ? window : globalThis);
