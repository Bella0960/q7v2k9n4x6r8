/* MAOMAO 聊天语音合成（MiniMax TTS）
 *
 * 真实调用链：配置（minimax_tts_config: apiKey / groupId / model / version）
 *   → POST {host}/v1/t2a_v2 (带旧账号的可选 GroupId)
 *   → 响应 data.audio（hex 编码的 mp3）→ Blob URL → 音频播放
 * 角色独立音色：chat_voice_id_<roleId> 优先，其次 minimax_tts_config.voiceId。
 * 失败一律抛出可读错误，由调用方提示；绝不伪造成功或静默播放静音。
 */
(function (global) {
  'use strict';

  if (global.MaomaoTTS) return;

  var HOSTS = { cn: 'https://api.minimax.cn', cnLegacy: 'https://api.minimaxi.com', global: 'https://api.minimax.io' };
  var DEFAULT_MODEL = 'speech-01-turbo';
  var REQUEST_TIMEOUT = 30000, PLAY_TIMEOUT = 12000;
  var cache = new Map();     // key: model|voice|text → objectURL
  var audio = null;
  var currentUrl = '';
  var currentCached = false;
  var currentAbort = null;
  var cancelPlayback = null;
  var lastError = '';
  var requestSeq = 0;

  function readConfig() {
    var raw = null;
    try { raw = global.localStorage.getItem('minimax_tts_config'); } catch (e) { return {}; }
    if (!raw) return {};
    try {
      var cfg = JSON.parse(raw);
      return cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? cfg : {};
    } catch (e) { return {}; }
  }
  function roleVoice(roleId) {
    var id = String(roleId == null ? '' : roleId).trim();
    if (!id) return '';
    try { return String(global.localStorage.getItem('chat_voice_id_' + id) || '').trim(); } catch (e) { return ''; }
  }
  function normalizeModel(value) {
    var model = String(value || '').trim();
    if (!model || model === 'speech-01') return DEFAULT_MODEL;
    if (model === 'speech-02') return 'speech-02-turbo';
    return model;
  }
  function configFor(roleId) {
    var cfg = readConfig();
    return {
      enabled: cfg.enabled === true,
      apiKey: String(cfg.apiKey || '').trim(),
      groupId: String(cfg.groupId || '').trim(),
      model: normalizeModel(cfg.model),
      version: cfg.version === 'global' ? 'global' : 'cn',
      voiceId: roleVoice(roleId) || String(cfg.voiceId || '').trim()
    };
  }
  function accountTag(cfg) {
    // Cache must never outlive the account that produced it. Hash the credential
    // and group id instead of keeping either in the cache key.
    var text = String(cfg.version || '') + '\u0000' + String(cfg.groupId || '') + '\u0000' + String(cfg.apiKey || '');
    var hash = 2166136261;
    for (var i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return (hash >>> 0).toString(36);
  }
  function isConfigured(roleId) {
    var cfg = configFor(roleId);
    return Boolean(cfg.enabled && cfg.apiKey);
  }
  function hexToBytes(hex) {
    var text = String(hex || '').trim();
    if (!text || text.length % 2 !== 0 || /[^0-9a-f]/i.test(text)) return null;
    var bytes = new Uint8Array(text.length / 2);
    for (var i = 0; i < bytes.length; i++) bytes[i] = parseInt(text.substr(i * 2, 2), 16);
    return bytes;
  }
  function releaseMedia() {
    if (cancelPlayback) { var cancel = cancelPlayback; cancelPlayback = null; cancel(); }
    if (audio) {
      audio.onplaying = null;
      audio.onended = null;
      audio.onerror = null;
      try { audio.pause(); } catch (e) {}
      try { audio.removeAttribute('src'); if (audio.load) audio.load(); } catch (e) {}
      audio = null;
    }
    // Cached object URLs are still owned by `cache`; revoking one here used to
    // poison the cache so the next play of the same line failed silently.
    if (currentUrl && !currentCached) {
      try { URL.revokeObjectURL(currentUrl); } catch (e) {}
    }
    currentUrl = '';
    currentCached = false;
  }
  function stop() {
    requestSeq++;
    if (currentAbort) { try { currentAbort.abort(); } catch (e) {} currentAbort = null; }
    releaseMedia();
  }
  function failure(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }
  function providerFailure(http, code) {
    code = Number(code);
    if ([1008, 2053, 2067].indexOf(code) >= 0 || http === 402)
      return failure('QUOTA', 'MiniMax 余额或语音额度不足');
    if ([1002, 1039, 1045, 2045, 2046, 2056, 2062].indexOf(code) >= 0)
      return failure('RATE_LIMIT', 'MiniMax 请求过多或达到使用上限，请稍后重试');
    if ([1004, 2049, 2057].indexOf(code) >= 0 || http === 401)
      return failure('CREDENTIALS', 'MiniMax 鉴权失败，请核对 API Key、服务地区及已填写的 Group ID');
    if ([20132, 2042, 2043, 2054].indexOf(code) >= 0)
      return failure('VOICE', '该 Voice ID 不可用、无权限或不支持当前模型，请检查角色音色');
    if ([2022, 2061, 2068, 2069].indexOf(code) >= 0 || http === 403 || http === 404)
      return failure('MODEL', 'MiniMax 模型不可用或无调用权限，请检查模型与账号权限');
    if (code === 1001 || code === 2066 || http === 408)
      return failure('TIMEOUT', 'MiniMax 响应超时，请稍后重试');
    if ([1026, 1027, 1042, 2013, 2014].indexOf(code) >= 0 || http === 400)
      return failure('INPUT', 'MiniMax 未接受这段文本或参数，请换一小段常规文字再试');
    if (http === 429)
      return failure('HTTP_429', 'MiniMax 暂时拒绝请求（429），未说明具体原因。请稍后重试或查看账号用量');
    return failure('PROVIDER', 'MiniMax 暂未返回有效语音，请稍后重试');
  }
  function requestAudio(text, cfg, signal, roleId) {
    var body = {
      model: cfg.model,
      text: String(text),
      stream: false,
      output_format: 'hex',
      voice_setting: { voice_id: cfg.voiceId || 'male-qn-qingse', speed: 1, vol: 1, pitch: 0 },
      audio_setting: { sample_rate: 32000, bitrate: 128000, format: 'mp3', channel: 1 }
    };
    // Modern CN credentials use the current endpoint. Keep the established
    // legacy CN host for explicit Group IDs; never retry on another host.
    var host = cfg.version === 'cn' && cfg.groupId ? HOSTS.cnLegacy : HOSTS[cfg.version];
    var url = host + '/v1/t2a_v2' + (cfg.groupId ? '?GroupId=' + encodeURIComponent(cfg.groupId) : '');
    // Only count a real cold synthesis request, never cached playback or text.
    if (signal && signal.aborted) return Promise.reject(failure('ABORTED', '朗读已取消'));
    var usageToken, usageStatus, rawUsage;
    try { var rid=global.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2); usageToken=global.PhoneUsageLedger?.begin({requestId:rid,attemptId:rid+':1',feature:'tts',kind:'tts',model:cfg.model,roleId:roleId}); } catch (_) {}
    function record(state) { try { global.PhoneUsageLedger?.finish(usageToken,{state:state,status:usageStatus,usage:rawUsage}); } catch (_) {} }
    var pending;
    try { pending=fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + cfg.apiKey
      },
      signal: signal,
      body: JSON.stringify(body)
    }); } catch (e) { record(signal&&signal.aborted?'cancelled':'error'); return Promise.reject(e); }
    return pending.then(function (response) {
      usageStatus=response.status;
      return response.text().then(function (raw) {
        var payload = null;
        try { payload = JSON.parse(raw); } catch (e) { payload = null; }
        rawUsage=payload && payload.usage; // no conversion from provider character counts to tokens
        var code = payload && payload.base_resp && payload.base_resp.status_code;
        if (!response.ok || (code != null && Number(code) !== 0)) throw providerFailure(response.status, code);
        if (!payload) throw failure('PROVIDER', 'MiniMax 返回了无法识别的结果');
        var hex = payload.data && payload.data.audio;
        var bytes = hexToBytes(hex);
        if (!bytes) throw failure('AUDIO_FORMAT', 'MiniMax 未返回可读取的音频数据');
        return new Blob([bytes], { type: 'audio/mpeg' });
      });
    }).then(function(blob){record('success');return blob;},function(err){record(signal&&signal.aborted?'cancelled':'error');throw err;});
  }

  /**
   * 朗读一段文本。返回 { played, cached, voiceId } 或抛出可读错误。
   * onState('loading'|'playing'|'ended'|'error', detail)
   */
  function speak(text, options) {
    options = options || {};
    var content = String(text == null ? '' : text).trim();
    if (!content) return Promise.reject(new Error('没有可朗读的文本'));
    var cfg = configFor(options.roleId);
    if (!cfg.apiKey) return Promise.reject(failure('CREDENTIALS', '未配置 MiniMax 语音 API Key'));
    if (!cfg.enabled) return Promise.reject(new Error('语音朗读已在设置中关闭'));
    var key = cfg.model + '|' + cfg.voiceId + '|' + accountTag(cfg) + '|' + content;
    function onState(state, detail) {
      if (typeof options.onState === 'function') { try { options.onState(state, detail); } catch (_) {} }
    }

    stop();
    lastError = '';
    var mySeq = requestSeq;
    var timedOut = false;
    function remember(blobUrl) {
      cache.set(key, blobUrl);
      currentCached = true;
      if (cache.size > 8) {
        var oldest = cache.keys().next().value;
        if (oldest !== key) { try { URL.revokeObjectURL(cache.get(oldest)); } catch (e) {} cache.delete(oldest); }
      }
    }
    function play(blobUrl, cached) {
      currentUrl = blobUrl;
      currentCached = Boolean(cached);
      var element;
      try { element = audio = new Audio(blobUrl); }
      catch (_) { return Promise.reject(failure('AUDIO_DECODE', '浏览器无法创建音频播放器')); }
      return new Promise(function (resolve, reject) {
        var settled = false, began = false;
        var timer = setTimeout(function () { fail(failure('PLAY_TIMEOUT', '音频加载超时，请重试')); }, PLAY_TIMEOUT);
        function owns() { return mySeq === requestSeq && audio === element; }
        function settle() {
          settled = true;
          clearTimeout(timer);
          if (cancelPlayback === cancel) cancelPlayback = null;
        }
        function cancel() {
          if (settled) return;
          settle();
          reject(failure('ABORTED', '朗读已取消'));
        }
        function fail(error) {
          if (!owns()) return;
          if (error.code === 'AUDIO_DECODE' && cache.get(key) === blobUrl) {
            cache.delete(key);
            currentCached = false;
          }
          if (!settled) { settle(); reject(error); }
          else if (began) {
            began = false;
            lastError = error.message;
            releaseMedia();
            onState('error', { code: error.code, message: lastError });
          }
        }
        function started() {
          if (settled || !owns()) return;
          settle();
          began = true;
          if (!cached) remember(blobUrl);
          onState('playing', { cached: cached, voiceId: cfg.voiceId });
          resolve({ played: true, cached: cached, voiceId: cfg.voiceId });
        }
        function mediaFailure(error) {
          if (error && error.name === 'NotAllowedError') {
            // A second tap can reuse a verified ready clip without buying a second synthesis.
            if (!cached && owns() && element.readyState >= 2) remember(blobUrl);
            fail(failure('PLAY_BLOCKED', '浏览器阻止了播放，请重试并检查页面的声音权限'));
          } else fail(failure('AUDIO_DECODE', '收到的音频无法解码或播放，请换一段文字重试'));
        }
        cancelPlayback = cancel;
        element.onended = function () { if (owns() && began) onState('ended'); };
        element.onerror = function () { mediaFailure(element.error); };
        try {
          var playing = element.play();
          if (playing && typeof playing.then === 'function') playing.then(started, mediaFailure);
          else element.onplaying = started;
        } catch (err) { mediaFailure(err); }
      });
    }

    var cachedUrl = cache.get(key);
    onState('loading');
    if (mySeq !== requestSeq) return Promise.resolve({ played: false, cached: false, aborted: true, voiceId: cfg.voiceId });
    var work, controller, requestTimer;
    if (cachedUrl) {
      work = play(cachedUrl, true);
    } else {
      controller = typeof AbortController === 'function' ? new AbortController() : null;
      currentAbort = controller;
      if (controller) requestTimer = setTimeout(function () { timedOut = true; controller.abort(); }, REQUEST_TIMEOUT);
      work = Promise.resolve().then(function () {
        if (mySeq !== requestSeq) throw failure('ABORTED', '朗读已取消');
        return requestAudio(content, cfg, controller ? controller.signal : undefined, options.roleId);
      }).then(function (blob) {
        if (requestTimer) clearTimeout(requestTimer);
        if (currentAbort === controller) currentAbort = null;
        if (mySeq !== requestSeq) throw failure('ABORTED', '朗读已取消');
        return play(URL.createObjectURL(blob), false);
      });
    }
    return work.catch(function (error) {
      if (mySeq !== requestSeq || (error && error.code === 'ABORTED')) {
        return { played: false, cached: false, aborted: true, voiceId: cfg.voiceId };
      }
      releaseMedia();
      if (timedOut) error = failure('TIMEOUT', 'MiniMax 响应超时，请稍后重试');
      else if (!error || !error.code) error = failure('NETWORK', '未能连接 MiniMax，请检查网络和服务地区');
      lastError = error.message;
      onState('error', { code: error.code, message: lastError });
      throw error;
    }).then(function (value) {
      if (requestTimer) clearTimeout(requestTimer);
      if (currentAbort === controller) currentAbort = null;
      return value;
    }, function (error) {
      if (requestTimer) clearTimeout(requestTimer);
      if (currentAbort === controller) currentAbort = null;
      throw error;
    });
  }

  global.MaomaoTTS = {
    version: 1,
    isConfigured: isConfigured,
    configFor: configFor,
    normalizeModel: normalizeModel,
    speak: speak,
    stop: stop,
    lastError: function () { return lastError; },
    clearCache: function () {
      stop();
      cache.forEach(function (url) { try { URL.revokeObjectURL(url); } catch (e) {} });
      cache.clear();
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
