/* MAOMAOChatService v1 — chat-domain facade, step 1: pre-dispatch validation
 * + unified streaming transport invocation.
 *
 * 归属：聊天域服务门面（第一步，最小真实职责边界）。只负责两件事：
 *  1. 发送前置校验的统一调用——最终请求体预算/篡改检查（PhoneContext.
 *     checkFinalMessages）、隐私授权复核（页面传入的 privacyVerify）、历史撤回
 *     防护（页面传入的守卫闭包）；四关顺序与页面既有实现逐项一致。
 *  2. 流式聊天请求的统一调用入口——PhoneStream.chat 参数的规范映射
 *     （fallbackModels 默认规则、超时默认值）与意外抛错防护（返回失败结果
 *     对象而非 reject，保持 PhoneStream「永不 reject」的实际契约）。
 *
 * 不拥有：角色库、世界书、记忆、钱包、群治理、消息持久化、DOM 渲染。
 * 请求作用域的运行期复核仍由 PhoneStream.verifyDispatch（页面 privacy.verify）
 * 承担；本门面在分发前调用同一函数，二者共享一个校验来源。
 *
 * 兼容约定：chat-detail 的 sendMsg/sendMsgTurn 仍是页面兼容入口；本门面不
 * 搬迁消息渲染、历史读写与持久化。PhoneAPI.complete / completeJSON /
 * PhoneStream.chat 的对外语义不变——本门面只是它们的统一调用方。
 *
 * 返回：{ ok:true, streamResult }（streamResult 为 PhoneStream 结果对象），
 * 或 { ok:false, code }（页面据此走既有失败收尾；code 与页面原错误一一对应）。
 */
(function (global) {
  'use strict';

  var NS = global.MAOMAOChatService = { version: 1 };

  var DEFAULT_TIMEOUT_MS = 60000;

  /* 发送失败标记的持久化生命周期（增量 12 任务 01 切片）：
   * 定位 → 标记 → CAS 落库 → 落库失败回滚内存状态。定位与持久化由页面提供
   * （_locateUserMessageIndex / saveMessagesAtomically），本门面拥有失败状态
   * 的业务生命周期语义（先落库才生效；写失败必须回滚，不得吞掉原状态）。 */
  NS.markSendFailure = async function (opts) {
    opts = opts || {};
    var list = opts.list;
    if (!Array.isArray(list)) return false;
    var idx = typeof opts.locate === 'function' ? opts.locate(list) : -1;
    if (idx === -1 || idx < 0 || idx >= list.length) return false;
    var message = list[idx];
    if (!message || typeof message !== 'object') return false;
    var previousFailed = message.sendFailed;
    var previousReason = message.sendFailedReason;
    message.sendFailed = true;
    message.sendFailedReason = opts.reason || 'api-error';
    var saved = typeof opts.persist === 'function' ? await opts.persist(list) : false;
    if (!saved) {
      // 标记只在真正落库后才生效；写失败回滚内存状态，交由调用方继续既有错误提示。
      if (previousFailed) message.sendFailed = true;
      else delete message.sendFailed;
      if (previousReason != null) message.sendFailedReason = previousReason;
      else delete message.sendFailedReason;
      return false;
    }
    return true;
  };

  NS.sendTurnStream = async function (opts) {
    opts = opts || {};
    var phoneContext = global.PhoneContext;
    if (!phoneContext || typeof phoneContext.checkFinalMessages !== 'function') {
      return { ok: false, code: 'PAYLOAD_GATE_UNAVAILABLE' };
    }
    var messages = opts.apiMessages;
    if (!Array.isArray(messages)) return { ok: false, code: 'FINAL_PAYLOAD_BUDGET' };
    var requestFields = opts.requestFields;

    // ---- 前置校验四关（顺序与页面既有实现逐项一致）----
    try {
      if (!phoneContext.checkFinalMessages(messages, requestFields).ok) {
        return { ok: false, code: 'FINAL_PAYLOAD_BUDGET' };
      }
      var inspected = JSON.stringify(messages);
      if (typeof opts.beforeSend === 'function') await opts.beforeSend(messages);
      if (JSON.stringify(messages) !== inspected ||
          !phoneContext.checkFinalMessages(messages, requestFields).ok) {
        return { ok: false, code: 'PAYLOAD_CHANGED' };
      }
      if (typeof opts.privacyVerify === 'function') opts.privacyVerify();
      if (typeof opts.historyRecallGuard === 'function' && opts.historyRecallGuard()) {
        return { ok: false, code: 'HISTORY_RECALLED' };
      }
    } catch (error) {
      return { ok: false, code: 'PRE_DISPATCH_DENIED',
        detail: String(error && error.message || error) };
    }

    // ---- 流式传输统一入口（PhoneStream.chat 参数规范映射）----
    var stream = global.PhoneStream;
    if (!stream || typeof stream.chat !== 'function') {
      return { ok: false, code: 'STREAM_UNAVAILABLE' };
    }
    var config = opts.apiConfig || {};
    var fallback = Array.isArray(config.fallbackModels) && config.fallbackModels.length
      ? config.fallbackModels
      : (config.model === 'gemini-3-flash' ? ['gemini-2.5-flash'] : []);
    var connectMs = Number(opts.connectMs) > 0 ? Number(opts.connectMs) : DEFAULT_TIMEOUT_MS;
    try {
      var result = await stream.chat({
        baseUrl: config.baseUrl,
        apiKey: config.apiKey,
        model: config.model,
        messages: messages,
        fallbackModels: fallback,
        temperature: config.temperature != null ? config.temperature : 0.7,
        maxTokens: config.maxTokens,
        topP: config.topP,
        connectMs: connectMs,
        watchdogMs: Number(opts.watchdogMs) > 0 ? Number(opts.watchdogMs) : connectMs,
        verifyDispatch: typeof opts.privacyVerify === 'function' ? opts.privacyVerify : undefined,
        onCheckpoint: opts.onCheckpoint,
        onPaint: opts.onPaint
      });
      if (!result || typeof result !== 'object') {
        return { ok: false, code: 'STREAM_INVALID_RESULT' };
      }
      return { ok: true, streamResult: result };
    } catch (streamError) {
      // PhoneStream 的正常契约是返回结果对象；此处防护其意外抛错/拒绝，
      // 保持与页面既有防护相同的失败结果形状，交由页面统一错误收尾。
      return { ok: true, streamResult: {
        ok: false,
        fullText: typeof opts.lastPaintedStreamText === 'string' ? opts.lastPaintedStreamText : '',
        error: {
          kind: 'network',
          detail: String(streamError && streamError.message || streamError)
        }
      } };
    }
  };

  /* 非流式单轮发送（同一四关校验；供「流式输出=关闭」时使用）。
   * 返回形状与 sendTurnStream 完全一致，页面收尾逻辑无需分支感知。 */
  NS.sendTurn = async function (opts) {
    opts = opts || {};
    var phoneContext = global.PhoneContext;
    if (!phoneContext || typeof phoneContext.checkFinalMessages !== 'function') {
      return { ok: false, code: 'PAYLOAD_GATE_UNAVAILABLE' };
    }
    var messages = opts.apiMessages;
    if (!Array.isArray(messages)) return { ok: false, code: 'FINAL_PAYLOAD_BUDGET' };
    var requestFields = opts.requestFields;

    try {
      if (!phoneContext.checkFinalMessages(messages, requestFields).ok) {
        return { ok: false, code: 'FINAL_PAYLOAD_BUDGET' };
      }
      var inspected = JSON.stringify(messages);
      if (typeof opts.beforeSend === 'function') await opts.beforeSend(messages);
      if (JSON.stringify(messages) !== inspected ||
          !phoneContext.checkFinalMessages(messages, requestFields).ok) {
        return { ok: false, code: 'PAYLOAD_CHANGED' };
      }
      if (typeof opts.privacyVerify === 'function') opts.privacyVerify();
      if (typeof opts.historyRecallGuard === 'function' && opts.historyRecallGuard()) {
        return { ok: false, code: 'HISTORY_RECALLED' };
      }
    } catch (error) {
      return { ok: false, code: 'PRE_DISPATCH_DENIED',
        detail: String(error && error.message || error) };
    }

    var config = opts.apiConfig || {};
    var baseUrl = String(config.baseUrl || '');
    if (!baseUrl) return { ok: false, code: 'STREAM_UNAVAILABLE' };
    var url = /\/chat\/completions$/i.test(baseUrl) ? baseUrl : baseUrl + '/chat/completions';
    var body = {
      model: config.model,
      messages: messages,
      temperature: config.temperature != null ? config.temperature : 0.7,
      stream: false
    };
    if (Number(config.maxTokens) > 0) body.max_tokens = Math.floor(Number(config.maxTokens));
    if (Number(config.topP) > 0 && Number(config.topP) < 1) body.top_p = Number(config.topP);

    try {
      var response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + String(config.apiKey || '') },
        body: JSON.stringify(body),
        signal: typeof opts.signal === 'object' && opts.signal ? opts.signal : undefined
      });
      if (!response.ok) {
        var detail = '';
        try { detail = String(await response.text() || '').slice(0, 200); } catch (textError) {}
        return { ok: true, streamResult: { ok: false, fullText: '', error: { kind: 'http', status: response.status, detail: detail } } };
      }
      var data = await response.json();
      var choice = data && data.choices && data.choices[0];
      var content = choice && choice.message ? choice.message.content : '';
      var fullText = typeof content === 'string' ? content
        : (Array.isArray(content) ? content.map(function (part) {
            return typeof (part && part.text) === 'string' ? part.text : '';
          }).join('') : '');
      return { ok: true, streamResult: { ok: true, fullText: fullText, error: null } };
    } catch (error) {
      return { ok: true, streamResult: {
        ok: false,
        fullText: '',
        error: { kind: 'network', detail: String(error && error.message || error) }
      } };
    }
  };
})(window);
