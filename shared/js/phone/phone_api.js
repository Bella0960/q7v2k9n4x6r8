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

    function byteLength(value) {
        var bytes = 0;
        for (var character of value) {
            var code = character.codePointAt(0);
            bytes += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
        }
        return bytes;
    }

    function validateMessageSnapshot(messages, requestFields, serializedSnapshot) {
        var text = 0;
        var imageBytes = 0;
        function count(value) {
            if (typeof value !== 'string') return false;
            // Count Unicode code points without allocating a character array.
            for (var ch of value) text++;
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
        // Reuse the exact outbound JSON, including any image data.
        var bytes = byteLength(serializedSnapshot === undefined
            ? JSON.stringify(requestFields ? {...requestFields, messages:messages} : messages)
            : serializedSnapshot);
        return {ok:text <= 24000 && imageBytes <= 4 * 1024 * 1024 && bytes <= 5 * 1024 * 1024,
            code:'FINAL_PAYLOAD_BUDGET', text:text, imageBytes:imageBytes, bytes:bytes};
    }

    // Public callers cannot supply a precomputed string to bypass the byte gate.
    function validateMessages(messages, requestFields) { return validateMessageSnapshot(messages, requestFields); }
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
        var result = validateMessageSnapshot(snapshot.messages, snapshot, serialized);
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

    /* ========== 单次 completion ========== */

    NS.complete = function (opts) {
        return completeRequest(opts, false);
    };

    // One business terminal per request, including structured-output validation (#533).
    async function completeRequest(opts, structured) {
        opts = opts || {};
        // opts: { system, user, messages, temperature, model, timeoutMs, signal? }
        var config = opts.apiConfig || (Storage ? Storage.getApiConfig() : {});
        var apiKey = (config.apiKey || '').trim();
        var requestId = global.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
        var attemptId;
        var trace = null;
        try { trace = global.MAOMAOPromptDiagnostic?.beginTrace?.('completion'); } catch (_) {}
        var clock = function () { return global.performance?.now?.() ?? Date.now(); };
        var traceStart = trace ? clock() : 0;
        function reportTerminal(kind, status) {
            reportDiagnostic(opts, { stage: 'request-terminal', requestId: requestId,
                attemptId: attemptId, kind: kind, status: status });
            try { trace?.({stage:'request-terminal',kind:kind,status:status,model:model,elapsedMs:clock()-traceStart,usage:usage,attempt:attemptId ? 1 : 0}); } catch (_) {}
        }
        if (!apiKey) {
            reportTerminal('config');
            var err = new Error('未配置 API Key');
            log('error', opts.model || config.model, 0, err.message, requestId);
            return Promise.reject(err);
        }

        var baseUrl = (config.baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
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
            if (!response.ok) {
                httpStatus = response.status;
                var detail = '';
                try { detail = await bounded(response.text()); }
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
                reportTerminal(parsed.ok ? 'success' : 'stream');
                log(parsed.ok ? 'success' : 'error', model, start, parsed.ok ? '' : '模型返回的 JSON 格式无效', requestId, attemptId);
                return parsed;
            }
            if (!text.trim()) throw new Error('API 已连接，但没有返回可用的聊天正文');
            terminal = true;
            observe?.(text, null, usage);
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
    // 图片模型单独配置；未配置时拒绝请求，避免聊天模型误触发计费。
    NS.generateImage = function (opts) {
        opts = opts || {};
        var config = Storage ? Storage.getApiConfig() : {};
        var apiKey = String(config.apiKey || '').trim();
        var model = String(opts.model || config.imageModel || '').trim();
        var prompt = String(opts.prompt || '').trim();
        var start = Date.now();
        if (!apiKey) {
            var keyError = new Error('未配置 API Key');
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
        var body = {
            model: model,
            prompt: prompt,
            n: 1,
            size: String(opts.size || config.imageSize || '1024x1024')
        };
        if (opts.quality) body.quality = String(opts.quality);

        var serialized = JSON.stringify(body);
        if (Array.from(prompt).length > 24000 || byteLength(serialized) > 128 * 1024) {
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
            catch (error) { throw new Error('图片生成服务返回了无效的 Base64 图片数据'); }
            var bytes = new Uint8Array(binary.length);
            for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            return new Blob([bytes], { type: mimeType || 'image/png' });
        }

        var verifyScope = NS.captureRequestScope();
        try { verifyScope(); } catch (error) { return Promise.reject(error); }
        var observe = observeRequest(endpointUrl.href, [{ content: body.prompt }]);
        var httpStatus;
        var usage;
        var cancelledByPage = false;
        var rejectAbort;
        var abortPromise = new Promise(function (_, reject) { rejectAbort = reject; });
        abortPromise.catch(function () {});
        function cancellationError() {
            var error = new Error(cancelledByPage ? '图片生成请求已取消' : '图片生成请求超时（' + timeoutMs + 'ms）');
            error.name = 'AbortError';
            return error;
        }
        function abortRequest(fromPage) {
            if (controller.signal.aborted) return;
            cancelledByPage = fromPage;
            rejectAbort(cancellationError());
            controller.abort();
        }
        function onPageHide() { abortRequest(true); }
        function ensureActive() {
            verifyScope();
            if (controller.signal.aborted) throw cancellationError();
        }
        function bounded(promise) { return Promise.race([promise, abortPromise]); }
        function fetchBounded(url, options) {
            var pending = Promise.resolve().then(function () {
                ensureActive();
                return fetch(url, options);
            });
            pending.then(function (late) {
                if (controller.signal.aborted && late?.body && typeof late.body.cancel === 'function') {
                    try { Promise.resolve(late.body.cancel()).catch(function () {}); } catch (_) {}
                }
            }, function () {});
            return bounded(pending);
        }
        var canListenPage = typeof global.addEventListener === 'function' && typeof global.removeEventListener === 'function';
        if (canListenPage) global.addEventListener('pagehide', onPageHide, { once: true });
        var timer = setTimeout(function () { abortRequest(false); }, timeoutMs);
        return fetchBounded(endpointUrl.href, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + apiKey
            },
            signal: controller.signal,
            body: serialized
        }).then(function (response) {
            ensureActive();
            if (!response.ok) {
                httpStatus = response.status;
                return bounded(response.text()).then(function (txt) {
                    throw new Error('图片生成接口 HTTP ' + response.status + ' ' + txt.slice(0, 220));
                });
            }
            return bounded(response.json());
        }).then(function (payload) {
            ensureActive();
            usage = payload?.usage;
            var item = payload && Array.isArray(payload.data) ? payload.data[0] : null;
            if (!item) throw new Error('图片生成服务没有返回图片');
            if (item.b64_json) {
                return decodeBase64Image(item.b64_json, item.mime_type || 'image/png');
            }
            if (item.url) {
                // 图片 URL 通常为临时地址。立即下载为 Blob，随后交给 MediaRepository 持久化。
                return fetchBounded(String(item.url), { method: 'GET', signal: controller.signal }).then(function (imageResponse) {
                    ensureActive();
                    if (!imageResponse.ok) {
                        httpStatus = imageResponse.status;
                        throw new Error('生成图片下载失败（HTTP ' + imageResponse.status + '）');
                    }
                    return bounded(imageResponse.blob());
                }).then(function (blob) {
                    ensureActive();
                    var type = blob && blob.type ? blob.type.toLowerCase() : '';
                    if (type && type.indexOf('image/') !== 0) {
                        throw new Error('图片生成服务返回的链接不是图片文件');
                    }
                    if (!blob || !blob.size) throw new Error('生成图片为空');
                    if (!type) blob = new Blob([blob], { type: item.mime_type || 'image/png' });
                    return blob;
                }).catch(function (downloadError) {
                    if (downloadError && downloadError.name === 'AbortError') throw downloadError;
                    throw new Error('图片已生成，但浏览器无法下载结果；请检查图片服务的跨域设置，或改用 Base64 响应：' +
                        String(downloadError && downloadError.message || downloadError).slice(0, 120));
                });
            }
            throw new Error('图片生成服务返回格式不受支持（需要 data[0].b64_json 或 data[0].url）');
        }).then(function (blob) {
            ensureActive();
            if (!blob || !blob.size || String(blob.type || '').toLowerCase().indexOf('image/') !== 0) {
                throw new Error('图片生成服务返回了无效图片文件');
            }
            log('success', model, start);
            observe?.('', null, usage);
            return { blob: blob, mimeType: blob.type, model: model };
        }).catch(function (error) {
            verifyScope();
            if (controller.signal.aborted) error = cancellationError();
            observe?.('', cancelledByPage ? { kind: 'cancelled' } : controller.signal.aborted ? { kind: 'abort' } : httpStatus ? { kind: 'http', status: httpStatus }
                : { kind: error?.name === 'AbortError' ? 'abort' : 'network' });
            log('error', model, start, error && error.message ? error.message : String(error));
            throw error;
        }).finally(function () {
            clearTimeout(timer);
            if (canListenPage) global.removeEventListener('pagehide', onPageHide);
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

})(window);
