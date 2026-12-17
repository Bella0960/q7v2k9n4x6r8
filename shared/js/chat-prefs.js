/* MAOMAO 对话偏好解析（全局默认 + 角色独立覆盖）
 *
 * 唯一职责：把「全局默认」与「角色独立配置」按明确优先级解析成一个可消费的 profile。
 * 优先级：角色显式值 > 全局值 > 内置默认。角色键缺失 = 继承全局（绝不复制全局值，避免后续改全局失效）。
 *
 * 全局键
 *   chat_reply_language         zh | en | ja | ko
 *   maomao_haptics_enabled_v1   '1' | '0'
 *   chat_longpress_mode         menu | translate | copy | quote
 *   chat_stream_enabled         '1' | '0'
 *   minimax_tts_config          { enabled, apiKey, groupId, model, ... }
 *
 * 角色键（<id> = 角色 ID，群聊使用群 ID）
 *   chat_reply_language_<id> / chat_haptics_<id> / chat_longpress_<id> / chat_stream_<id>
 *   chat_tts_<id> / chat_voice_id_<id>
 */
(function (global) {
  'use strict';

  if (global.ChatPrefs) return;

  // 内置默认与已签收界面一致：流式输出默认开启（09 页初始态为 ON）。
  var DEFAULTS = {
    language: 'zh',
    haptics: true,
    longpress: 'menu',
    stream: true,
    tts: false,
    voiceId: ''
  };
  var LANGUAGES = ['zh', 'en', 'ja', 'ko'];
  var LONGPRESS = ['menu', 'translate', 'copy', 'quote'];
  var LONG_ACTIONS = ['copy', 'quote', 'delete', 'forward', 'rewrite', 'translate'];

  function storage() {
    try { return global.localStorage; } catch (e) { return null; }
  }
  function get(key) {
    var store = storage();
    if (!store) return null;
    try { return store.getItem(key); } catch (e) { return null; }
  }
  function getJSON(key) {
    var raw = get(key);
    if (raw == null) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  function roleKey(base, roleId) {
    var id = String(roleId == null ? '' : roleId).trim();
    return id ? base + '_' + id : '';
  }
  function bool(raw) {
    if (raw === '1' || raw === 'true') return true;
    if (raw === '0' || raw === 'false') return false;
    return null;
  }

  function ttsConfig() {
    var cfg = getJSON('minimax_tts_config');
    return cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? cfg : {};
  }

  function profile(roleId) {
    var id = String(roleId == null ? '' : roleId).trim();
    var sources = {};
    var cfg = ttsConfig();

    var roleLang = id ? get('chat_reply_language_' + id) : null;
    var globalLang = get('chat_reply_language');
    var language = DEFAULTS.language;
    if (LANGUAGES.indexOf(roleLang) >= 0) { language = roleLang; sources.language = 'role'; }
    else if (LANGUAGES.indexOf(globalLang) >= 0) { language = globalLang; sources.language = 'global'; }
    else sources.language = 'default';

    var roleHaptics = id ? bool(get('chat_haptics_' + id)) : null;
    var globalHaptics = bool(get('maomao_haptics_enabled_v1'));
    var haptics = DEFAULTS.haptics;
    if (roleHaptics !== null) { haptics = roleHaptics; sources.haptics = 'role'; }
    else if (globalHaptics !== null) { haptics = globalHaptics; sources.haptics = 'global'; }
    else sources.haptics = 'default';

    var roleLong = id ? get('chat_longpress_' + id) : null;
    var globalLong = get('chat_longpress_mode');
    var longpress = DEFAULTS.longpress;
    if (LONGPRESS.indexOf(roleLong) >= 0) { longpress = roleLong; sources.longpress = 'role'; }
    else if (LONGPRESS.indexOf(globalLong) >= 0) { longpress = globalLong; sources.longpress = 'global'; }
    else sources.longpress = 'default';

    var roleStream = id ? bool(get('chat_stream_' + id)) : null;
    var globalStream = bool(get('chat_stream_enabled'));
    var stream = DEFAULTS.stream;
    if (roleStream !== null) { stream = roleStream; sources.stream = 'role'; }
    else if (globalStream !== null) { stream = globalStream; sources.stream = 'global'; }
    else sources.stream = 'default';

    var roleTts = id ? bool(get('chat_tts_' + id)) : null;
    var globalTts = typeof cfg.enabled === 'boolean' ? cfg.enabled : null;
    var tts = DEFAULTS.tts;
    if (roleTts !== null) { tts = roleTts; sources.tts = 'role'; }
    else if (globalTts !== null) { tts = globalTts; sources.tts = 'global'; }
    else sources.tts = 'default';

    var voiceId = id ? String(get('chat_voice_id_' + id) || '').trim() : '';
    sources.voiceId = voiceId ? 'role' : 'default';

    var exp = getJSON('chat_experience_settings');
    var expActions = exp && exp.longActions && typeof exp.longActions === 'object' && !Array.isArray(exp.longActions) ? exp.longActions : {};
    var longActions = {};
    LONG_ACTIONS.forEach(function (key) { longActions[key] = expActions[key] !== false; });

    return {
      roleId: id,
      language: language,
      haptics: haptics,
      longpress: longpress,
      stream: stream,
      tts: tts,
      voiceId: voiceId,
      ttsConfig: cfg,
      longActions: longActions,
      sources: sources
    };
  }

  global.ChatPrefs = {
    version: 1,
    defaults: DEFAULTS,
    languages: LANGUAGES.slice(),
    longpressModes: LONGPRESS.slice(),
    profile: profile,
    language: function (roleId) { return profile(roleId).language; },
    haptics: function (roleId) { return profile(roleId).haptics; },
    longpress: function (roleId) { return profile(roleId).longpress; },
    stream: function (roleId) { return profile(roleId).stream; },
    tts: function (roleId) { return profile(roleId).tts; },
    voiceId: function (roleId) { return profile(roleId).voiceId; },
    keys: {
      global: ['chat_reply_language', 'maomao_haptics_enabled_v1', 'chat_longpress_mode', 'chat_stream_enabled', 'minimax_tts_config'],
      role: ['chat_reply_language_<id>', 'chat_haptics_<id>', 'chat_longpress_<id>', 'chat_stream_<id>', 'chat_tts_<id>', 'chat_voice_id_<id>']
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
