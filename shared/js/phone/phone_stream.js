/* ============================================================
 * phone_stream.js — 流式对话公共引擎
 *
 * 供 chat-detail.html（线上聊天）与 chat/date/date.html（赴约·线下剧情）
 * 等页面共用。把原本内联在 chat-detail sendMsg 里的流式核心
 * （三段式超时 / SSE 半包解析 / 残留收尾 / rAF 渲染节流 / 中断保文）
 * 抽离为无 UI 依赖的公共模块：调用方只提供「请求参数 + 渲染回调」。
 * ============================================================ */

(function (global) {
    'use strict';

    var NS = global.PhoneStream = {};

    /**
     * PhoneStream.chat(opts) → Promise<result>
     *
     * 发起一次 OpenAI 兼容的流式补全请求（POST <baseUrl>/chat/completions）。
     * 【永不 reject】所有失败（HTTP / 超时 / 网络 / 流内错误）都以
     * result.error 返回，且 result.fullText 保留中断前已收到的部分内容
     * （保命语义，调用方自行决定如何呈现）。
     *
     * @param {Object}  opts
     *   baseUrl     {String}          API 根地址（不以 / 结尾，如 https://api.openai.com/v1）
     *   apiKey      {String}          Bearer 凭证
     *   model       {String}          模型 ID
     *   messages    {Array}           OpenAI 格式消息 [{role, content}]
     *   fallbackModels {String[]?}    同一 API 上的备用模型（最多两个）
     *   temperature {Number?=0.7}     温度（总是发送）
     *   maxTokens   {*=undefined}     仅当 Number > 0 时发送 max_tokens（floor 取整）
     *   topP        {*=undefined}     仅当 0 < topP < 1 时发送 top_p；=1 或未设置不发送
     *   connectMs   {Number?=15000}   连接超时：等待响应头的最长时间
     *   watchdogMs  {Number?=30000}   流式无数据看门狗：每收到一个 chunk 重置
     *   totalMs     {Number?=120000}  流式硬性总上限（防无限流挂死页面）
     *   onPaint     {Function?}       渲染回调 onPaint(fullText)：
     *                                 requestAnimationFrame 节流（每帧最多一次），
     *                                 流结束时同步补调一次，保证最后一段增量上屏
     *
     * @returns {Promise<{ok:Boolean, fullText:String, error:Object|null}>}
     *   ok       Boolean      是否完整成功
     *   fullText String       累计正文（失败时 = 中断前已收到的部分）
     *   error    Object|null  { kind:'http'|'abort'|'network'|'stream'|'config',
     *                           status?, detail?, reason? }
     *   abort.reason ∈ 'connect'(连接超时) | 'watchdog'(无数据) | 'total'(总上限) | 'caller'(取消)
     *   opts.signal 可选 AbortSignal；pagehide 同样终止请求。
     */
    NS.chat = async function (opts) {
        opts = opts || {};
        var requestId = global.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
        var attempts = 0;
        var verifyScope = global.PhoneAPI?.captureRequestScope?.();
        function active() {
            try { verifyScope?.(); return true; } catch (_) { return false; }
        }
        var denied = { kind: 'config', detail: '页面身份已失效' };
        function report(stage, error, attemptId) {
            try {
                opts.onDiagnostic?.({
                    stage: stage, requestId: requestId, attemptId: attemptId,
                    kind: error?.kind || 'success', status: error?.status, reason: error?.reason
                });
            } catch { /* Diagnostics cannot change the request outcome. */ }
        }
        var result = await runChat(opts, function (options) {
            if (!active()) return { ok: false, fullText: '', error: denied };
            return chatOnce(options, active, function () {
                var attemptId = requestId + ':' + (++attempts);
                var usageAttempt;
                try { usageAttempt=global.PhoneUsageLedger?.start(options,opts,String(options.model||'gpt-3.5-turbo'),'chat',requestId,attemptId); } catch (_) {}
                return function (error,usage,status) {
                    report('attempt-terminal', error, attemptId);
                    try {global.PhoneUsageLedger?.finish(usageAttempt,{state:!error?'success':error.kind==='abort'&&error.reason==='caller'?'cancelled':'error',usage:usage,status:status});} catch (_) {}
                };
            });
        });
        if (!active()) return { ok: false, fullText: '', error: denied };
        report('request-terminal', result.error);
        return result;
    };

    async function runChat(opts, attempt) {
        var fallbackModels = Array.isArray(opts.fallbackModels) ? opts.fallbackModels : [];
        var primary = String(opts.model || 'gpt-3.5-turbo');
        var models = [primary];
        for (var candidate of fallbackModels) {
            if (models.length === 3) break;
            if (typeof candidate !== 'string') continue;
            candidate = candidate.trim();
            if (candidate && !models.includes(candidate)) models.push(candidate);
        }

        try {
            var messages = Array.isArray(opts.messages) ? opts.messages : [];
            // Capture the complete validated payload before the first network await.
            if (models.length > 1) messages = JSON.parse(JSON.stringify(messages));
            // One hard deadline for the whole configured fallback sequence, including connection.
            var deadline = Date.now() + (opts.totalMs ?? 120000);
            var result = await attempt({ ...opts, messages: messages,
                totalMs: Math.max(0, deadline - Date.now()) });
            if (!isCapacityError(result)) return result;
            if (opts.reportPrimaryCapacityError === true && models.length === 1) return result;

            // Once a response has started, never splice a different model into it.
            if (result.fullText) return result;

            if (!messages.some(function (message) {
                return message && message.role === 'system' &&
                    typeof message.content === 'string' && message.content.trim();
            })) {
                return { ok: false, fullText: '', error: { kind: 'capacity' } };
            }
            for (var model of models.slice(1)) {
                if (opts.signal?.aborted) return { ok: false, fullText: '', error: { kind: 'abort', reason: 'caller' } };
                var remaining = deadline - Date.now();
                if (remaining <= 0) return { ok: false, fullText: '', error: { kind: 'abort', reason: 'total' } };
                // Buffer a backup response until it is complete so a failed backup
                // cannot leave a provisional character bubble in the conversation.
                result = await attempt({
                    ...opts, messages: messages, model: model, onPaint: undefined, onCheckpoint: undefined,
                    connectMs: Math.min(opts.connectMs ?? 15000, remaining),
                    totalMs: remaining
                });
                if (result.ok || result.error?.kind === 'config') return result;
                if (result.error?.kind === 'abort' || result.error?.kind === 'network' || isAccessError(result.error)) {
                    // A failed backup was deliberately never painted/checkpointed.
                    return { ok: false, fullText: '', error: result.error };
                }
            }
            return { ok: false, fullText: '', error: { kind: 'capacity' } };
        } catch (error) {
            return { ok: false, fullText: '', error: { kind: 'network', detail: error && error.message } };
        }
    }

    // Translate recognized provider codes to fixed local categories only.
    // Never surface provider text, keys, prompts, account identifiers, or raw response bodies.
    function classifyProviderLimit(status, body) {
        if (![402, 403, 429].includes(status)) return '';
        try {
            var data = JSON.parse(body);
            var err = data && data.error;
            if (!err || typeof err !== 'object') return '';
            var codes = [err.code, err.type].filter(function (v) { return typeof v === 'string'; })
                .map(function (v) { return v.trim().toLowerCase(); });
            if (codes.some(function (v) {
                return ['insufficient_quota', 'quota_exceeded', 'quota_exhausted',
                    'billing_hard_limit_reached', 'insufficient_balance', 'credit_balance_too_low'].includes(v);
            })) return 'quota';
            if (status === 429 && codes.some(function (v) {
                return ['rate_limit_exceeded', 'rate_limited', 'rate_limit_error', 'too_many_requests'].includes(v);
            })) return 'rate_limit';
        } catch (_) {}
        return '';
    }

    function isAccessError(error) {
        return error?.category === 'quota' || error?.category === 'rate_limit' ||
            (error?.kind === 'http' && [401, 403, 429].includes(error.status));
    }

    function isCapacityError(result) {
        var error = result.error;
        return !result.ok && error && !isAccessError(error) &&
            ((error.kind === 'http' && error.status === 503) ||
             ((error.kind === 'http' || error.kind === 'stream') &&
              /\b(?:no capacity available|model (?:is )?overloaded|resource_exhausted.*capacity)\b/i.test(error.detail)));
    }

    function chatOnce(opts, active, beginAttempt) {
        return new Promise(function (resolve) {

            /* ---------- 出参组装 ---------- */
            var fullText = '';
            var result = { ok: false, fullText: '', error: null };
            // settled 幂等锁：finish 只允许生效一次。
            // 原因：HTTP 错误分支会先 finish(httpErr)，而链尾 `.then(function(){ finish(null) })`
            // 无条件再跑一次。result 是闭包里的同一个对象，resolve 之后仍会被改写，
            // 导致 ok 被改回 true、error 被清空 —— 401/429 在调用方表现为"成功但无内容"。
            var settled = false;
            var monitor;
            var request;
            var reportAttempt;
            var usage, usageStatus;
            var reader;
            var httpStatus;
            var externalSignal = opts.signal;
            var canListen = externalSignal && typeof externalSignal.addEventListener === 'function';
            var canListenPage = typeof global.addEventListener === 'function' && typeof global.removeEventListener === 'function';
            function finish(err) {
                if (settled) return;
                settled = true;
                streamDone = true;
                clearAllTimers();
                if (canListen && typeof externalSignal.removeEventListener === 'function') externalSignal.removeEventListener('abort', onCallerAbort);
                if (canListenPage) global.removeEventListener('pagehide', onCallerAbort);
                // Do not await a non-cooperating reader's cancel; release the lock when possible.
                if (reader) {
                    try { Promise.resolve(reader.cancel()).catch(function () {}); } catch (_) {}
                    try { reader.releaseLock(); } catch (_) {}
                }
                if (!active()) {
                    resolve({ ok: false, fullText: '', error: { kind: 'config', detail: '页面身份已失效' } });
                    return;
                }
                result.ok = !err;
                result.fullText = fullText;
                result.error = err || null;
                resolve(result);
                reportAttempt?.(err,usage,usageStatus);
                try {
                    if (request) monitor.complete(request, body.messages, fullText,
                        err?.kind === 'abort' && err.reason === 'caller' ? { kind: 'cancelled' }
                            : err && { kind: err.kind, status: err.status, reason: err.reason }, usage);
                } catch { /* Diagnostics must never affect the chat result. */ }
            }

            /* ---------- 入参防御 ---------- */
            var baseUrl = String(global.PhoneAPI?.normalizeChatBaseUrl?.(opts.baseUrl) ?? opts.baseUrl ?? '').trim().replace(/\/+$/, '');
            var apiKey = String(opts.apiKey || '').trim();
            if (!apiKey || !baseUrl) {
                finish({ kind: 'config', detail: !apiKey ? '未配置 API Key' : '未配置 Base URL' });
                return;
            }

            /* ---------- 请求体（高级参数条件发送，留空 = 服务商默认） ---------- */
            var body = {
                model: String(opts.model || 'gpt-3.5-turbo'),
                messages: Array.isArray(opts.messages) ? opts.messages : [],
                temperature: opts.temperature != null ? opts.temperature : 0.7,
                stream: true
            };
            // Exact official Chat Completions endpoint supports a final usage chunk.
            // Do not send this field to compatible proxies: support is not assumed.
            if (/^https:\/\/api\.openai\.com\/v1(?:\/chat\/completions)?$/i.test(baseUrl)) body.stream_options = { include_usage: true };
            var maxTokens = Number(opts.maxTokens);
            if (maxTokens > 0) body.max_tokens = Math.floor(maxTokens);
            var topP = Number(opts.topP);
            if (topP > 0 && topP < 1) body.top_p = topP;

            /* ---------- 三段式超时（R1） ----------
             *   连接阶段：connectMs 内未收到响应头 → abort（reason='connect'）
             *   流式阶段：响应头到达后解除连接超时；每收到一个 chunk 重置
             *             watchdogMs 看门狗；另设 totalMs 硬性总上限 */
            var CONNECT_MS = opts.connectMs != null ? opts.connectMs : 15000;
            var WATCHDOG_MS = opts.watchdogMs != null ? opts.watchdogMs : 30000;
            var TOTAL_MS = opts.totalMs != null ? opts.totalMs : 120000;
            var abortReason = 'connect';
            var watchdogId = null;
            var totalTimerId = null;
            var controller = new AbortController();
            var connectTimer;
            function stop(reason) {
                if (settled) return;
                abortReason = reason;
                // Status is already authoritative even if its error body never finishes.
                finish(reason !== 'caller' && httpStatus
                    ? { kind: 'http', status: httpStatus }
                    : { kind: 'abort', reason: reason });
                controller.abort();
            }
            function onCallerAbort() { stop('caller'); }
            if (externalSignal?.aborted) { onCallerAbort(); return; }
            if (TOTAL_MS <= 0) { stop('total'); return; }
            if (canListen) externalSignal.addEventListener('abort', onCallerAbort, { once: true });
            if (canListenPage) global.addEventListener('pagehide', onCallerAbort, { once: true });
            totalTimerId = setTimeout(function () { stop('total'); }, TOTAL_MS);
            connectTimer = setTimeout(function () { stop('connect'); }, CONNECT_MS);
            function armWatchdog() {
                if (settled) return;
                if (watchdogId) clearTimeout(watchdogId);
                watchdogId = setTimeout(function () { stop('watchdog'); }, WATCHDOG_MS);
            }
            function enterStreamMode() {
                clearTimeout(connectTimer);
                armWatchdog();

            }
            function clearAllTimers() {
                clearTimeout(connectTimer);
                if (watchdogId) clearTimeout(watchdogId);
                if (totalTimerId) clearTimeout(totalTimerId);
            }

            /* ---------- 渲染节流（R4）：onPaint 每帧最多一次 ----------
             * 调用方在 onPaint 里做正则清洗 / DOM 写入 / 滚动；
             * 高频 delta 在此被合并，长回复不再逐帧打满 CPU。 */
            var paintScheduled = false;
            var streamDone = false;
            var doneMarkerSeen = false;
            var finishReason = '';
            function schedulePaint() {
                if (settled || paintScheduled || streamDone) return;
                paintScheduled = true;
                requestAnimationFrame(function () {
                    paintScheduled = false;
                    if (active() && !settled && !streamDone && fullText && typeof opts.onPaint === 'function') {
                        opts.onPaint(fullText);
                    }
                });
            }

            /* ---------- 主流程 ---------- */
            var serialized;
            try {
                if (global.PhoneAPI?.serializeChatRequest) {
                    serialized = global.PhoneAPI.serializeChatRequest(body);
                } else {
                    serialized = JSON.stringify(body);
                }
            } catch (_) {
                clearAllTimers();
                finish({kind:'config', detail:'请求格式无效或超过容量限制'});
                return;
            }
            try {
                opts.verifyDispatch?.();
            } catch (_) {
                clearAllTimers();
                finish({kind:'config', detail:'请求授权已变化'});
                return;
            }
            // Same shared identity guard as PhoneAPI.complete: streaming callers
            // cannot spend a request when the page account lost its scope.
            try {
                if (!active()) throw new Error('ACCOUNT_SCOPE_CHANGED');
                global.PhoneAPI?.assertDispatchAllowed?.();
            } catch (_) {
                clearAllTimers();
                finish({kind:'config', detail:'页面身份已失效'});
                return;
            }
            var requestUrl = /\/chat\/completions$/i.test(baseUrl) ? baseUrl : baseUrl + '/chat/completions';
            try {
                monitor = global.PhoneApiMonitor;
                request = monitor?.begin(requestUrl);
            } catch { /* Monitoring is optional. */ }
            if (settled) return;
            var pendingFetch;
            reportAttempt = beginAttempt();
            try {
                pendingFetch = fetch(requestUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + apiKey
                },
                signal: controller.signal,
                body: serialized
                });
            } catch (error) {
                finish({ kind: 'network', detail: error && error.message || '' });
                return;
            }
            Promise.resolve(pendingFetch).then(function (response) {
                if (!active()) stop('caller');
                if (settled) {
                    if (response?.body && typeof response.body.cancel === 'function') {
                        try { Promise.resolve(response.body.cancel()).catch(function () {}); } catch (_) {}
                    }
                    return;
                }

                usageStatus=response.status;
                /* -- HTTP 层错误（401/404/429/5xx 等）：读 body 提取详情，不进入流解析 -- */
                if (!response.ok) {
                    httpStatus = response.status;
                    enterStreamMode();
                    return response.text().catch(function (err) {
                        if (controller.signal.aborted) throw err;
                        return '';
                    }).then(function (bodyText) {
                        if (settled) return;
                        var detail = '';
                        try {
                            var parsed = JSON.parse(bodyText);
                            usage=parsed?.usage;
                            detail = (parsed.error && parsed.error.message) || bodyText;
                        } catch (e) { detail = bodyText; }
                        clearAllTimers();
                        finish({ kind: 'http', status: response.status, category: classifyProviderLimit(response.status, bodyText), detail: detail || response.statusText });
                    });
                }

                /* -- SSE 流式读取 -- */
                if (!response.body) { finish({ kind: 'stream', detail: 'API 没有返回流式正文' }); return; }
                reader = response.body.getReader();
                var decoder = new TextDecoder('utf-8');
                var buffer = '';
                var bodyMode = ''; // sniff once; compatible providers can mislabel MIME

                // 响应头已到达：解除连接超时，切换为「无数据看门狗 + 总上限」
                enterStreamMode();

                // 处理一行 SSE 数据（主循环与收尾残留共用）：
                //   过滤空行与 `:` 心跳 → 提取 data: 载荷 → [DONE] 置结束标记 →
                //   完整 data 行的 JSON 损坏则失败（半包由 buffer 保留） →
                //   流内 error 对象抛给统一 catch → delta 累计 + 节流渲染
                var processSseLine = function (rawLine) {
                    if (settled || streamDone) return;
                    var line = rawLine.trim();
                    if (!line || line.charAt(0) === ':') return;
                    if (line.indexOf('data:') !== 0) return;

                    var payload = line.slice(5).trim();
                    if (payload === '[DONE]') { doneMarkerSeen = true; streamDone = true; return; }

                    var json;
                    try { json = JSON.parse(payload); }
                    catch (e) {
                        // Older compatible providers send plain-text keepalives in data lines.
                        // A broken JSON object or array can instead be a truncated reply.
                        if (payload[0] !== '{' && payload[0] !== '[') return;
                        var invalid = new Error('API 返回无效的流式数据');
                        invalid.__streamError = true;
                        throw invalid;
                    }

                    if (!json || typeof json !== 'object' || Array.isArray(json)) return;
                    if (json.usage && typeof json.usage === 'object') usage = json.usage;

                    if (json.error) {
                        var se = new Error((json.error && json.error.message) || JSON.stringify(json.error));
                        se.__streamError = true;   // 标记为流内错误，供 catch 分类
                        se.__providerCategory = classifyProviderLimit(429, payload);
                        throw se;
                    }

                    var choice = json.choices && json.choices[0];
                    if (choice && choice.finish_reason != null) finishReason = String(choice.finish_reason);
                    var delta = choice && choice.delta && choice.delta.content;
                    if (typeof delta === 'string' && delta) {
                        fullText += delta;
                        if (active() && typeof opts.onCheckpoint === 'function') opts.onCheckpoint(fullText);
                        schedulePaint();
                    }
                };

                // 递归读取循环：每个 chunk 先重置看门狗，再解码 → 按 \n 切行 →
                // 尾段（可能不完整）留在 buffer，等下一个 chunk 拼接
                function pump() {
                    if (settled || streamDone) return Promise.resolve();
                    return reader.read().then(function (chunk) {
                        if (!active()) return stop('caller');
                        if (settled || chunk.done) return;
                        armWatchdog();   // 收到新数据：重置 30s 无数据看门狗
                        buffer += decoder.decode(chunk.value, { stream: true });
                        // Some compatible providers ignore stream:true and return one JSON
                        // completion. Preserve mislabeled SSE and never reissue a billable request.
                        if (!bodyMode) {
                            var first = buffer.trimStart()[0];
                            if (first) bodyMode = first === '{' || first === '[' ? 'json' : 'sse';
                            else if (buffer.length < 8192) return pump();
                            else bodyMode = 'sse';
                        }
                        if (bodyMode === 'json') {
                            if (buffer.length > 8 * 1024 * 1024) {
                                var oversized = new Error('服务商返回的聊天正文过大');
                                oversized.__streamError = true;
                                throw oversized;
                            }
                            return pump();
                        }
                        var lines = buffer.split('\n');
                        buffer = lines.pop() || '';
                        for (var i = 0; i < lines.length; i++) {
                            processSseLine(lines[i]);
                            if (settled || streamDone) break;
                        }
                        if (settled || streamDone) return;
                        return pump();
                    });
                }

                return pump().then(function () {
                    if (!active()) return stop('caller');
                    if (settled) return;
                    clearAllTimers();
                    if (bodyMode === 'json') {
                        // Full JSON must parse to a completed message. Reject provider
                        // error/reasoning-only/tool-call/partial text, never paint raw data.
                        var json;
                        try { json = JSON.parse(buffer + decoder.decode()); }
                        catch (_) { json = null; }
                        if (json?.usage && typeof json.usage === 'object') usage = json.usage;
                        var choice = json?.choices?.[0];
                        var content = choice?.message?.content;
                        var reason = choice?.finish_reason;
                        if (!json || json.error || (reason != null && reason !== 'stop') || typeof content !== 'string' || !content.trim()) {
                            var invalid = new Error('服务商没有返回完整的聊天正文');
                            invalid.__streamError = true;
                            throw invalid;
                        }
                        fullText = content;
                        if (typeof opts.onCheckpoint === 'function') opts.onCheckpoint(fullText);
                        if (typeof opts.onPaint === 'function') opts.onPaint(fullText);
                        return;
                    }
                    // R5：残留 buffer 收尾——服务器最后一条 data 行可能不带换行，
                    // 不补处理会静默丢字
                    if (!streamDone) {
                        buffer += decoder.decode();
                        if (buffer) buffer.split('\n').forEach(processSseLine);
                    }
                    buffer = '';
                    if (settled) return;
                    streamDone = true;
                    // A socket can close gracefully after sending part of an answer.
                    // HTTP 200 + a few SSE deltas is not proof of completion.
                    // Respect either OpenAI [DONE] or an explicit stop finish_reason.
                    // A length/content_filter finish reason is not a complete reply.
                    if (finishReason === 'length' || finishReason === 'content_filter') {
                        var incompleteReason = new Error(finishReason === 'length'
                            ? '回复超过 API 生成上限，未完整返回'
                            : '回复被服务商过滤，未完整返回');
                        incompleteReason.__streamError = true;
                        throw incompleteReason;
                    }
                    // Some OpenAI-compatible endpoints return HTTP 200 with an empty
                    // SSE body or only heartbeats. Treat that as failure, not a
                    // successful empty character reply. Never erase partial text.
                    if (!fullText.trim()) {
                        var emptyStreamError = new Error('API 已连接，但没有返回可用的聊天正文');
                        emptyStreamError.__emptyReply = true;
                        throw emptyStreamError;
                    }
                    if (!doneMarkerSeen && finishReason !== 'stop') {
                        var prematureEnd = new Error('API 流式响应提前中断，未收到完成标记');
                        prematureEnd.__streamError = true;
                        throw prematureEnd;
                    }
                    // 兜底：同步补一次渲染，保证最后一段增量上屏
                    if (active() && fullText && typeof opts.onPaint === 'function') opts.onPaint(fullText);
                });

            }).then(function () {
                finish(null);
            }).catch(function (err) {
                if (settled) return;
                clearAllTimers();
                streamDone = true;
                var e;
                if (httpStatus) {
                    e = { kind: 'http', status: httpStatus };
                } else if (err && err.name === 'AbortError') {
                    e = { kind: 'abort', reason: abortReason };
                } else if (err && err.__emptyReply) {
                    e = { kind: 'empty', detail: err.message };
                } else if (err && err.__streamError) {
                    e = { kind: 'stream', category: err.__providerCategory, detail: err.message || '流式响应异常' };
                } else {
                    e = { kind: 'network', detail: (err && err.message) || '' };
                }
                finish(e);
            });
        });
    }
    /**
     * PhoneStream.complete(opts) → Promise<result>
     *
     * 非流式单轮补全（OpenAI 兼容 POST /chat/completions，stream:false）。
     * 与 NS.chat 使用同一套配置字段；永不 reject，失败以 result.error 返回。
     */
    NS.complete = async function (opts) {
        opts = opts || {};
        var config = opts.apiConfig || opts;
        var baseUrl = String(global.PhoneAPI?.normalizeChatBaseUrl?.(config.baseUrl) ?? config.baseUrl ?? '').trim().replace(/\/+$/, '');
        if (!baseUrl) return { ok: false, fullText: '', error: { kind: 'config', detail: '缺少 API 地址' } };
        var url = /\/chat\/completions$/i.test(baseUrl) ? baseUrl : baseUrl + '/chat/completions';
        var messages = Array.isArray(opts.messages) ? opts.messages : [];
        var body = {
            model: config.model,
            messages: messages,
            temperature: config.temperature != null ? config.temperature : 0.7,
            stream: false
        };
        if (Number(config.maxTokens) > 0) body.max_tokens = Math.floor(Number(config.maxTokens));
        if (Number(config.topP) > 0 && Number(config.topP) < 1) body.top_p = Number(config.topP);
        var requestId=global.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
        var usageAttempt,usage,usageStatus;
        var verifyScope=global.PhoneAPI?.captureRequestScope?.();
        function end(result) {
            try {global.PhoneUsageLedger?.finish(usageAttempt,{state:result.ok?'success':result.error?.kind==='abort'?'cancelled':'error',usage:usage,status:usageStatus});} catch (_) {}
            return result;
        }
        try {
            if(opts.signal?.aborted) return {ok:false,fullText:'',error:{kind:'abort',reason:'caller'}};
            try {verifyScope?.();global.PhoneAPI?.assertDispatchAllowed?.();} catch (_) {
                return {ok:false,fullText:'',error:{kind:'config',detail:'页面身份已失效'}};
            }
            var serialized=JSON.stringify(body);
            try {usageAttempt=global.PhoneUsageLedger?.start(opts,config,body.model,'chat',requestId,requestId+':1');} catch (_) {}
            var response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + String(config.apiKey || '') },
                body: serialized,
                signal: opts.signal
            });
            usageStatus=response.status;
            if (!response.ok) {
                var bodyText = '';
                try { bodyText = String(await response.text() || ''); try {usage=JSON.parse(bodyText)?.usage;} catch (_) {} } catch (textError) {}
                return end({ ok: false, fullText: '', error: { kind: 'http', status: response.status,
                    category: classifyProviderLimit(response.status, bodyText), detail: bodyText.slice(0, 200) } });
            }
            var data = await response.json();
            usage=data?.usage;
            var choice = data && data.choices && data.choices[0];
            var content = choice && choice.message ? choice.message.content : '';
            var fullText = typeof content === 'string' ? content
                : (Array.isArray(content) ? content.map(function (part) {
                    return typeof (part && part.text) === 'string' ? part.text : '';
                }).join('') : '');
            return end({ ok: true, fullText: fullText, error: null });
        } catch (error) {
            return end({ ok: false, fullText: '', error: {
                kind: error && error.name === 'AbortError' ? 'abort' : 'network',
                detail: String(error && error.message || error)
            } });
        }
    };

})(window);
