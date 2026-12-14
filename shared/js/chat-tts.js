/* MAOMAO 聊天语音合成（MiniMax TTS）
 *
 * 真实调用链：配置（minimax_tts_config: apiKey / groupId / model / version）
 *   → POST {host}/v1/t2a_v2?GroupId=...
 *   → 响应 data.audio（hex 编码的 mp3）→ Blob URL → 音频播放
 * 角色独立音色：chat_voice_id_<roleId> 优先，其次 minimax_tts_config.voiceId。
 * 失败一律抛出可读错误，由调用方提示；绝不伪造成功或静默播放静音。
 */
(function (global) {
  'use strict';

  if (global.MaomaoTTS) return;

  var HOSTS = { cn: 'https://api.minimaxi.com', global: 'https://api.minimax.io' };
  var cache = new Map();     // key: model|voice|text → objectURL
  var audio = null;
  var currentUrl = '';
  var currentCached = false;
  var currentAbort = null;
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
  function configFor(roleId) {
    var cfg = readConfig();
    return {
      enabled: cfg.enabled === true,
      apiKey: String(cfg.apiKey || '').trim(),
      groupId: String(cfg.groupId || '').trim(),
      model: String(cfg.model || 'speech-01').trim() || 'speech-01',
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
    return Boolean(cfg.enabled && cfg.apiKey && cfg.groupId);
  }
  function hexToBytes(hex) {
    var text = String(hex || '').trim();
    if (!text || text.length % 2 !== 0 || /[^0-9a-f]/i.test(text)) return null;
    var bytes = new Uint8Array(text.length / 2);
    for (var i = 0; i < bytes.length; i++) bytes[i] = parseInt(text.substr(i * 2, 2), 16);
    return bytes;
  }
  function stop() {
    requestSeq++;
    if (currentAbort) { try { currentAbort.abort(); } catch (e) {} currentAbort = null; }
    if (audio) {
      try { audio.pause(); } catch (e) {}
      audio.removeAttribute('src');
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
  function requestAudio(text, cfg, signal) {
    var body = {
      model: cfg.model,
      text: String(text),
      stream: false,
      voice_setting: { voice_id: cfg.voiceId || 'male-qn-qingse', speed: 1, vol: 1, pitch: 0 },
      audio_setting: { sample_rate: 32000, bitrate: 128000, format: 'mp3', channel: 1 }
    };
    var url = HOSTS[cfg.version] + '/v1/t2a_v2?GroupId=' + encodeURIComponent(cfg.groupId);
    return fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + cfg.apiKey
      },
      signal: signal,
      body: JSON.stringify(body)
    }).then(function (response) {
      return response.text().then(function (raw) {
        var payload = null;
        try { payload = JSON.parse(raw); } catch (e) { payload = null; }
        if (!response.ok) {
          var detail = payload && payload.base_resp && payload.base_resp.status_msg;
          throw new Error('TTS HTTP ' + response.status + (detail ? ' · ' + detail : ''));
        }
        if (!payload) throw new Error('TTS 返回的不是 JSON');
        var base = payload.base_resp || {};
        if (base.status_code && base.status_code !== 0) {
          throw new Error('TTS ' + base.status_code + (base.status_msg ? ' · ' + base.status_msg : ''));
        }
        var hex = payload.data && payload.data.audio;
        var bytes = hexToBytes(hex);
        if (!bytes) throw new Error('TTS 未返回音频数据');
        return new Blob([bytes], { type: 'audio/mpeg' });
      });
    });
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
    if (!cfg.apiKey || !cfg.groupId) return Promise.reject(new Error('未配置 MiniMax 语音（API Key / GroupId）'));
    if (!cfg.enabled) return Promise.reject(new Error('语音朗读已在设置中关闭'));
    var key = cfg.model + '|' + cfg.voiceId + '|' + accountTag(cfg) + '|' + content;
    var onState = typeof options.onState === 'function' ? options.onState : function () {};

    stop();
    var mySeq = ++requestSeq;
    function play(blobUrl, cached) {
      currentUrl = blobUrl;
      currentCached = Boolean(cached);
      audio = new Audio(blobUrl);
      onState('playing', { cached: cached, voiceId: cfg.voiceId });
      audio.onended = function () { onState('ended'); };
      audio.onerror = function () { onState('error', { message: '音频播放失败' }); };
      var playing = audio.play();
      if (playing && typeof playing.catch === 'function') {
        playing.catch(function (error) {
          lastError = (error && error.message) || '播放被浏览器阻止';
          onState('error', { message: lastError });
        });
      }
      return { played: true, cached: cached, voiceId: cfg.voiceId };
    }

    var cachedUrl = cache.get(key);
    if (cachedUrl) {
      try { return Promise.resolve(play(cachedUrl, true)); } catch (e) { /* 缓存失效则重新合成 */ }
    }

    onState('loading');
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    currentAbort = controller;
    return requestAudio(content, cfg, controller ? controller.signal : undefined).then(function (blob) {
      if (mySeq !== requestSeq) throw new Error('朗读已取消');
      var objectUrl = URL.createObjectURL(blob);
      cache.set(key, objectUrl);
      if (cache.size > 8) {
        var oldest = cache.keys().next().value;
        if (oldest && oldest !== key) { try { URL.revokeObjectURL(cache.get(oldest)); } catch (e) {} cache.delete(oldest); }
      }
      return play(objectUrl, false);
    }).catch(function (error) {
      if (mySeq !== requestSeq || (error && error.name === 'AbortError')) {
        return { played: false, cached: false, aborted: true, voiceId: cfg.voiceId };
      }
      lastError = (error && error.message) || '语音合成失败';
      onState('error', { message: lastError });
      throw error;
    });
  }

  global.MaomaoTTS = {
    version: 1,
    isConfigured: isConfigured,
    configFor: configFor,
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
