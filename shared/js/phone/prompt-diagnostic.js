/* QA-only, local opt-in inspection of the EXACT outbound chat messages.
 * Five taps on the chat title toggle this session-only diagnostic.
 * The private payload is never sent to telemetry, localStorage or a public CI log.
 */
(function (global) {
    'use strict';
    var KEY = 'maomao_qa_prompt_diagnostic';
    function qaOnly() {
        try { return global.location && global.location.hostname === 'preview.mao520.com'; }
        catch (e) { return false; }
    }
    function isEnabled() {
        try { return !!(qaOnly() && global.sessionStorage.getItem(KEY) === '1'); }
        catch (e) { return false; }
    }
    // Bounded in-memory metadata. The identity object is a session token,
    // not a saved account identifier. Old in-flight requests cannot repopulate it.
    var recent = [], traceScope, traceAccountId, traceEpoch = 0;
    function clearTrace() { recent = []; traceEpoch++; traceScope = global.__MAO_ACCOUNT_SCOPE__; traceAccountId = traceScope?.accountId; }
    function syncTrace() {
        var scope = global.__MAO_ACCOUNT_SCOPE__;
        if (scope !== traceScope || scope?.accountId !== traceAccountId) clearTrace();
        if (!isEnabled() || (scope && scope.ready !== true)) { clearTrace(); return false; }
        return true;
    }
    function safeNumber(value) {
        return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
    }
    function safeUsage(value) {
        if (!value || typeof value !== 'object') return null;
        var result = {};
        for (var key of ['prompt_tokens','completion_tokens','total_tokens']) {
            var n = safeNumber(value[key]);
            if (n !== null) result[key] = n;
        }
        return Object.keys(result).length ? result : null;
    }
    function beginTrace(kind) {
        if (!syncTrace()) return null;
        var epoch = traceEpoch, scope = traceScope, accountId = scope?.accountId;
        var events = 0;
        return function (event) {
            if (!syncTrace() || epoch !== traceEpoch || scope !== traceScope ||
                scope?.accountId !== accountId || !event || events >= 8) return;
            if (!['attempt-terminal','request-terminal'].includes(event.stage)) return;
            events++;
            var status = safeNumber(event.status);
            var elapsed = typeof event.elapsedMs === 'number' && Number.isFinite(event.elapsedMs)
                ? Math.max(0, Math.round(event.elapsedMs)) : null;
            var model = typeof event.model === 'string' && /^[A-Za-z0-9_.:/-]{1,128}$/.test(event.model) &&
                !/https?:|sk-/i.test(event.model) ? event.model : null;
            recent.push({
                transport:kind === 'stream' ? 'stream' : 'completion', stage:event.stage,
                model:model, elapsedMs:elapsed, status:status,
                outcome:['success','http','network','abort','cancelled','config','stream','capacity'].includes(event.kind) ? event.kind : 'unknown',
                usage:safeUsage(event.usage),
                attempt:safeNumber(event.attempt)
            });
            if (recent.length > 12) recent.shift();
        };
    }
    function readTrace() {
        if (!syncTrace()) return [];
        return recent.map(function (row) { return {...row,usage:row.usage ? {...row.usage} : null}; });
    }
    if (typeof global.addEventListener === 'function') global.addEventListener('pagehide', clearTrace);
    function bindTitle(title, notify) {
        if (!qaOnly() || !title || typeof title.addEventListener !== 'function') return;
        var clicks = [];
        title.addEventListener('click', function () {
            var now = Date.now();
            clicks.push(now);
            clicks = clicks.filter(function (timestamp) { return now - timestamp < 2800; });
            if (clicks.length < 5) return;
            clicks = [];
            var next = !isEnabled();
            try { global.sessionStorage.setItem(KEY, next ? '1' : '0'); }
            catch (e) { if (typeof notify === 'function') notify('诊断开关不可用'); return; }
            if (!next) clearTrace();
            if (typeof notify === 'function')
                notify(next ? 'Prompt 诊断已开启：下一次发送前显示请求统计' :
                    'Prompt 诊断已关闭');
        });
    }
    function makeButton(doc, label, click) {
        var button = doc.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.style.cssText = 'appearance:none;border:1px solid #D0D0D5;border-radius:8px;padding:11px 14px;background:#fff;color:#111;font-size:13px;cursor:pointer;';
        button.addEventListener('click', click);
        return button;
    }
    // Metadata only. Do not stringify, duplicate or log private text.
    function summarize(messages) {
        var stats = { messages: 0, systemChars: 0, userChars: 0, assistantChars: 0,
            otherChars: 0, images: 0 };
        function count(text) {
            var n = 0;
            if (typeof text === 'string') for (var ch of text) n++;
            return n;
        }
        (Array.isArray(messages) ? messages : []).forEach(function (message) {
            if (!message || typeof message !== 'object') return;
            stats.messages++;
            var key = message.role === 'system' ? 'systemChars' :
                message.role === 'user' ? 'userChars' :
                message.role === 'assistant' ? 'assistantChars' : 'otherChars';
            if (typeof message.content === 'string') stats[key] += count(message.content);
            else if (Array.isArray(message.content)) message.content.forEach(function (part) {
                if (part?.type === 'text') stats[key] += count(part.text);
                else if (part?.type === 'image_url') stats.images++;
            });
        });
        return stats;
    }
    // Preview the validated payload before fetch. Viewing the private contents
    // requires a separate explicit action. Cancel/pagehide rejects the existing
    // beforeSend gate, so a closed diagnostic cannot accidentally send.
    function beforeSend(messages) {
        if (!isEnabled()) return Promise.resolve();
        var original = Array.isArray(messages) ? messages : [];
        var scope = global.__MAO_ACCOUNT_SCOPE__, accountId = scope?.accountId;
        function validScope() {
            return isEnabled() && global.__MAO_ACCOUNT_SCOPE__ === scope &&
                (!scope || (scope.ready === true && scope.accountId === accountId));
        }
        return new Promise(function (resolve, reject) {
            var overlay, card, areas = [], settled = false, viewButton;
            function settle(send) {
                if (settled) return;
                settled = true;
                if (typeof global.removeEventListener === 'function')
                    global.removeEventListener('pagehide', cancel);
                areas.forEach(function (area) { area.value = ''; });
                areas = [];
                original = null;
                if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
                overlay = card = null;
                if (send) resolve();
                else reject(new Error('用户取消发送前诊断'));
            }
            function cancel() { settle(false); }
            try {
                var doc = global.document;
                overlay = doc.createElement('div');
                overlay.setAttribute('data-maomao-qa-prompt-preview', '1');
                overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483600;background:rgba(0,0,0,.60);padding:12px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;';
                card = doc.createElement('section');
                card.setAttribute('role', 'dialog');
                card.setAttribute('aria-modal', 'true');
                card.setAttribute('aria-label', '发送前 Prompt 诊断');
                card.style.cssText = 'background:#fff;color:#111;border-radius:16px;padding:16px;box-sizing:border-box;width:100%;max-width:680px;max-height:95vh;overflow:auto;display:flex;flex-direction:column;gap:10px;font:13px/1.5 sans-serif;';
                var heading = doc.createElement('strong');
                heading.textContent = '本机发送前诊断';
                card.appendChild(heading);
                var stats = summarize(original);
                var notice = doc.createElement('p');
                notice.textContent = '消息 ' + stats.messages + ' 条；系统 ' + stats.systemChars +
                    ' 字符；用户 ' + stats.userChars + ' 字符；角色 ' + stats.assistantChars +
                    ' 字符；其他 ' + stats.otherChars + ' 字符；图片 ' + stats.images +
                    ' 张。字符统计不是 Token 用量。原文仅在明确查看时生成，不写日志。';
                notice.style.cssText = 'margin:0;color:#777;font-size:12px;';
                card.appendChild(notice);
                var previous = readTrace().filter(function (row) { return row.stage === 'attempt-terminal' || row.transport === 'completion'; }).slice(-3);
                if (previous.length) {
                    var metrics = doc.createElement('p');
                    metrics.style.cssText = 'margin:0;color:#777;font-size:12px;white-space:pre-line;';
                    metrics.textContent = '近期请求（实际返回用量）\n' + previous.map(function (row) {
                        return (row.model || '模型未记录') + ' · ' + (row.elapsedMs === null ? '耗时未知' : row.elapsedMs + 'ms') +
                            ' · ' + row.outcome + ' · ' + (row.usage ?
                                '输入 ' + (row.usage.prompt_tokens ?? '未知') + ' / 输出 ' + (row.usage.completion_tokens ?? '未知') + ' Token' :
                                '服务商未返回 Token 用量');
                    }).join('\n');
                    card.appendChild(metrics);
                }
                var privateSection = doc.createElement('div');
                card.appendChild(privateSection);
                function addText(label, value, height) {
                    var title = doc.createElement('strong');
                    title.textContent = label;
                    title.style.cssText = 'font-size:12px;color:#555;';
                    var box = doc.createElement('textarea');
                    box.readOnly = true;
                    box.value = value;
                    box.style.cssText = 'box-sizing:border-box;width:100%;height:' + height +
                        ';min-height:110px;resize:vertical;border:1px solid #E4E4E7;border-radius:8px;background:#F7F7F9;padding:10px;font:11px/1.5 monospace;color:#111;white-space:pre;overflow:auto;';
                    privateSection.appendChild(title);
                    privateSection.appendChild(box);
                    areas.push(box);
                }
                var footer = doc.createElement('div');
                footer.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;';
                viewButton = makeButton(doc, '查看完整原文', function () {
                    if (!validScope()) { cancel(); return; }
                    if (settled || areas.length || !original) return;
                    // The explicitly requested exact messages array, never headers or credentials.
                    try {
                        var sys = original[0] && original[0].role === 'system'
                            ? String(original[0].content || '') : '';
                        addText('systemPrompt（完整）', sys, '22vh');
                        addText('apiMessages（最终请求全文）', JSON.stringify(original, null, 2), '36vh');
                        viewButton.disabled = true;
                    } catch (_) {
                        areas.forEach(function (area) { area.value = ''; });
                        viewButton.textContent = '原文查看失败';
                    }
                });
                var stop = makeButton(doc, '取消发送', cancel);
                var finish = makeButton(doc, '关闭并继续发送', function () { settle(validScope()); });
                finish.style.background = '#111';
                finish.style.color = '#fff';
                footer.appendChild(viewButton);
                footer.appendChild(stop);
                footer.appendChild(finish);
                card.appendChild(footer);
                overlay.appendChild(card);
                doc.body.appendChild(overlay);
                if (typeof global.addEventListener === 'function')
                    global.addEventListener('pagehide', cancel);
                finish.focus();
            } catch (e) {
                // Never permit a failed diagnostic to leave a pending or unintended request.
                cancel();
            }
        });
    }
    global.MAOMAOPromptDiagnostic = Object.freeze({
        isEnabled: isEnabled, bindTitle: bindTitle, beforeSend: beforeSend, summarize: summarize, beginTrace:beginTrace, readTrace:readTrace
    });
})(window);
