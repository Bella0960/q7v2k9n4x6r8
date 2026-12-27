/* ============================================================
 * api-connection.js — R3「AI 与连接」真实连接探测纯逻辑/请求层
 *
 * 只负责：
 *   - 服务地址规范化（不臆造服务商协议，仅去除已知后缀）
 *   - /models 模型列表拉取与错误分级
 *   - 把网络 / 鉴权 / 额度 / 模型 / 生成错误映射为稳定 code 与中文说明
 *
 * 注意：实际生成探测统一走 shared/js/phone/phone_api.js 的
 * PhoneAPI.complete，不在本文件实现第二套聊天补全传输（见模型调用方清单测试）。
 *
 * 安全：
 *   - API Key 只放进 Authorization 请求头，不写入错误信息、日志或返回值。
 *   - 不依赖任何演示数据；调用方负责传入当前表单/方案中的真实配置。
 *
 * 同时被浏览器（window.MaomaoApiConnection）与 Node 测试（module.exports）使用。
 * ============================================================ */
(function (global) {
  'use strict';

  var TIMEOUT_MODELS_MS = 12000;

  function trim(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  /**
   * 规范化 OpenAI 兼容 Base URL。
   * - 去掉末尾斜杠与误填的聊天补全、模型列表等接口后缀；
   * - 仅对裸 api.openai.com 补 /v1；未知反代路径原样保留；
   * - 不处理 query/hash 异常地址（交由 validEndpoint 判定）。
   */
  function normalizeBaseUrl(value) {
    if (typeof global.PhoneAPI?.normalizeChatBaseUrl === 'function') return global.PhoneAPI.normalizeChatBaseUrl(value);
    var original = trim(value);
    if (!original) return '';
    if (!validEndpoint(original) || /[?#]/.test(original)) return original;
    var normalized = original.replace(/\/+$/, '');
    normalized = normalized.replace(/\/(?:chat\/completions|images\/generations|models)\/?$/i, '');
    if (/^https:\/\/api\.openai\.com$/i.test(normalized)) normalized += '/v1';
    return normalized;
  }

  function validEndpoint(value) {
    if (typeof value !== 'string' || value.length > 2048) return false;
    if (!/^https?:\/\/[^/\s?#]+(?:[/?#]|$)/i.test(value)) return false;
    // 不允许把 user:pass@ 形式的凭据写进地址。
    if (/^https?:\/\/[^/\s?#]*@/i.test(value)) return false;
    return true;
  }

  function joinUrl(base, suffix) {
    return normalizeBaseUrl(base) + suffix;
  }

  /** 从服务商错误体中提取可展示信息；错误体可能是 {error:{message}} 或纯文本。 */
  function extractProviderMessage(bodyText) {
    if (!bodyText) return '';
    var text = String(bodyText);
    try {
      var parsed = JSON.parse(text);
      var msg = parsed && parsed.error && (parsed.error.message || parsed.error.code);
      if (msg) return String(msg);
      if (parsed && typeof parsed.message === 'string') return parsed.message;
    } catch (_) {
      // 非 JSON：截断纯文本，避免把超长 HTML 错误页塞进状态条。
    }
    return text.replace(/\s+/g, ' ').slice(0, 160);
  }

  function mentionsModelMissing(message, status) {
    if (status === 404) return true;
    return /model|deployment|模型|does not exist|not found|不存在|找不到|invalid[_ ]?model/i.test(message || '');
  }

  /**
   * 把 HTTP 状态码映射为分级结果。
   * stage: 'auth' | 'quota' | 'endpoint' | 'model' | 'server' | 'request' | 'http'
   */
  function classifyHttp(status, bodyText, context) {
    var providerMessage = extractProviderMessage(bodyText);
    var ctx = context || 'models'; // 'models' | 'generation'
    if (status === 401 || status === 403) {
      return {
        stage: 'auth',
        code: 'AUTH_FAILED',
        httpStatus: status,
        zh: status === 403 ? '密钥有效但没有该接口或模型的访问权限' : '密钥无效、过期或填写不完整',
        detail: providerMessage
      };
    }
    if (status === 402 || status === 429) {
      var quota = /insufficient[_ ]?quota|余额|额度|billing|exceeded your current quota/i.test(providerMessage);
      return {
        stage: 'quota',
        code: quota ? 'QUOTA_EXHAUSTED' : 'RATE_LIMITED',
        httpStatus: status,
        zh: quota ? '账户额度不足或账单受限' : '请求过于频繁或触发限流，请稍后再试',
        detail: providerMessage
      };
    }
    if (status === 404 || status === 405) {
      if (ctx === 'generation') {
        return {
          stage: 'model',
          code: 'MODEL_OR_ENDPOINT_NOT_FOUND',
          httpStatus: status,
          zh: '模型不存在、未开通，或服务地址不支持该生成接口',
          detail: providerMessage
        };
      }
      return {
        stage: 'endpoint',
        code: 'MODELS_API_UNSUPPORTED',
        httpStatus: status,
        zh: '该地址不支持模型列表接口，可直接手动填写完整 Model ID',
        detail: providerMessage
      };
    }
    if (status === 400 || status === 422) {
      if (ctx === 'generation' && mentionsModelMissing(providerMessage, status)) {
        return {
          stage: 'model',
          code: 'MODEL_NOT_FOUND',
          httpStatus: status,
          zh: '模型不存在、未开通或 Model ID 填写有误',
          detail: providerMessage
        };
      }
      return {
        stage: 'request',
        code: 'REQUEST_REJECTED',
        httpStatus: status,
        zh: '请求被服务商拒绝，请检查模型名与参数',
        detail: providerMessage
      };
    }
    if (status >= 500) {
      return {
        stage: 'server',
        code: 'PROVIDER_SERVER_ERROR',
        httpStatus: status,
        zh: '服务商暂时异常，请稍后重试',
        detail: providerMessage
      };
    }
    return {
      stage: 'http',
      code: 'HTTP_ERROR',
      httpStatus: status,
      zh: '请求未成功（HTTP ' + status + '）',
      detail: providerMessage
    };
  }

  /** 把 fetch 网络层异常映射为超时 / 网络（含 CORS、DNS、拒绝连接）。 */
  function classifyNetworkError(error, timedOut) {
    if (timedOut || (error && (error.name === 'AbortError' || error.name === 'TimeoutError'))) {
      return { stage: 'network', code: 'TIMEOUT', zh: '请求超时，请检查服务地址或网络后重试' };
    }
    return {
      stage: 'network',
      code: 'NETWORK_UNREACHABLE',
      zh: '无法连接服务地址，可能是网络、DNS、地址错误或浏览器跨域限制',
      detail: error && error.message ? String(error.message).slice(0, 120) : ''
    };
  }

  function abortableFetch(url, options, timeoutMs) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, timeoutMs);
    var timedOut = false;
    return fetch(url, Object.assign({}, options, { signal: controller.signal }))
      .then(function (response) {
        clearTimeout(timer);
        return response;
      })
      .catch(function (error) {
        clearTimeout(timer);
        if (controller.signal.aborted) timedOut = true;
        throw Object.assign(error || new Error('fetch failed'), { __timedOut: timedOut });
      });
  }

  function readErrorBody(response) {
    return response.text().catch(function () { return ''; });
  }

  /**
   * 拉取模型列表。
   * 成功：{ ok:true, ids:string[] }
   * 失败：{ ok:false, error:{stage,code,zh,detail?} }
   */
  async function fetchModelIds(options) {
    var baseUrl = normalizeBaseUrl(options && options.baseUrl);
    var apiKey = trim(options && options.apiKey);
    if (!validEndpoint(baseUrl)) {
      return { ok: false, error: { stage: 'config', code: 'INVALID_ENDPOINT', zh: '请先填写有效的服务地址（http/https）' } };
    }
    if (!apiKey) {
      return { ok: false, error: { stage: 'config', code: 'MISSING_KEY', zh: '请先填写完整 API 密钥' } };
    }
    var response;
    try {
      response = await abortableFetch(
        joinUrl(baseUrl, '/models'),
        { method: 'GET', headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json' } },
        TIMEOUT_MODELS_MS
      );
    } catch (error) {
      return { ok: false, error: classifyNetworkError(error, error && error.__timedOut) };
    }
    var body = await readErrorBody(response);
    if (!response.ok) {
      return { ok: false, error: classifyHttp(response.status, body, 'models') };
    }
    var data;
    try {
      data = JSON.parse(body);
    } catch (_) {
      return { ok: false, error: { stage: 'payload', code: 'BAD_RESPONSE', zh: '模型列表返回格式无法解析，可手动填写 Model ID' } };
    }
    var rows = data && Array.isArray(data.data) ? data.data : (Array.isArray(data.models) ? data.models : []);
    var ids = [];
    var seen = Object.create(null);
    rows.forEach(function (row) {
      var id = row && (typeof row === 'string' ? row : row.id);
      if (typeof id === 'string' && id.trim() && !seen[id]) {
        seen[id] = true;
        ids.push(id.trim());
      }
    });
    ids.sort();
    if (!ids.length) {
      return { ok: false, error: { stage: 'payload', code: 'EMPTY_MODEL_LIST', zh: '未返回可用模型，可手动填写完整 Model ID' } };
    }
    return { ok: true, ids: ids };
  }

  var api = {
    normalizeBaseUrl: normalizeBaseUrl,
    validEndpoint: validEndpoint,
    classifyHttp: classifyHttp,
    classifyNetworkError: classifyNetworkError,
    extractProviderMessage: extractProviderMessage,
    fetchModelIds: fetchModelIds
  };

  global.MaomaoApiConnection = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
