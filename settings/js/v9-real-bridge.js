/* MAOMAO 设置 V9 R3 真实业务桥
 *
 * 只做数据接线：把签收页控件接到项目既有存储键与接口；不改签收页 DOM、CSS、视觉与文案结构。
 * 复用契约：
 *   02 AI 与连接   api_settings / api_profiles_v1 / api_active_profile（api-config-tools.js 同一组键）
 *   01 账户安全    myProfile（头像、名称，既有资料契约）
 *   03 语音合成    minimax_tts_config（settings/minimax-tts.html 同一 schema）
 *   09 对话体验    chat_reply_language / sound_settings / api_settings.memoryCount /
 *                  maomao_haptics_enabled_v1 / minimax_tts_config.enabled
 *   10 通话设置    call_default_type / call_video_bg / call_ringtone / call_dnd / call_ai_initiate
 * 未提供真实服务或消费方的项（云端设备、外部工具、账户安全中的邮箱/密码/会话）保持原预览行为并登记。
 */
(function (global) {
  'use strict';

  var LS = null;
  function storage() {
    if (LS) return LS;
    try { LS = global.localStorage; } catch (e) { LS = null; }
    return LS;
  }
  function getItem(key) {
    try { var s = storage(); return s ? s.getItem(key) : null; } catch (e) { return null; }
  }
  function setItem(key, value) {
    try { var s = storage(); if (!s) return false; s.setItem(key, value); return s.getItem(key) === value; } catch (e) { return false; }
  }
  function removeItem(key) {
    try { var s = storage(); if (s) s.removeItem(key); return true; } catch (e) { return false; }
  }
  function getJSON(key, fallback) {
    var raw = getItem(key);
    if (raw == null) return fallback;
    try { var value = JSON.parse(raw); return value == null ? fallback : value; } catch (e) { return fallback; }
  }
  function setJSON(key, value) {
    try { return setItem(key, JSON.stringify(value)); } catch (e) { return false; }
  }
  function text(root, id) {
    var el = root.getElementById(id);
    return el ? String(el.textContent || '') : '';
  }
  function inputValue(root, id) {
    var el = root.getElementById(id);
    return el && typeof el.value === 'string' ? el.value : '';
  }
  function setInput(root, id, value) {
    var el = root.getElementById(id);
    if (!el || value == null || value === '') return false;
    if (String(el.value) === String(value)) return true;
    el.value = String(value);
    try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
    try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
    return true;
  }
  function toast(root, message) {
    var el = root.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { el.classList.remove('show'); }, 1900);
  }
  function num(value, fallback) {
    var n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  /* ---------------- 02 AI 与连接 ---------------- */

  function currentApiMirror() {
    var mirror = getJSON('api_settings', null);
    if (!mirror || typeof mirror !== 'object' || Array.isArray(mirror)) mirror = {};
    var profiles = getJSON('api_profiles_v1', null);
    if (Array.isArray(profiles) && profiles.length) {
      var activeId = getItem('api_active_profile') || '';
      var hit = null;
      for (var i = 0; i < profiles.length; i++) {
        if (String(profiles[i] && profiles[i].id) === String(activeId)) { hit = profiles[i]; break; }
      }
      if (!hit) hit = profiles[0];
      if (hit && typeof hit === 'object') mirror = Object.assign({}, mirror, hit);
    }
    return mirror;
  }

  function hydrate02(root) {
    var mirror = currentApiMirror();
    if (mirror.baseUrl) setInput(root, 'baseUrl', mirror.baseUrl);
    if (mirror.apiKey) setInput(root, 'apiSecret', mirror.apiKey);
    if (mirror.model) setInput(root, 'modelName', mirror.model);
    if (mirror.maxTokens) {
      var tokenEl = root.getElementById('tokenValue');
      if (tokenEl) tokenEl.textContent = Math.round(num(mirror.maxTokens, 4096)) + ' TOKENS';
    }
    if (mirror.name) {
      var nameEl = root.getElementById('providerName');
      if (nameEl) nameEl.textContent = String(mirror.name).toUpperCase();
    }
    var pct = Math.max(0, Math.min(1, num(mirror.temperature, 0.7))) * 100;
    var fill = root.getElementById('temperatureFill');
    var thumb = root.getElementById('temperatureThumb');
    var label = root.getElementById('temperatureValue');
    var track = root.getElementById('temperatureTrack');
    if (fill) fill.style.width = pct + '%';
    if (thumb) thumb.style.left = pct + '%';
    if (label) label.textContent = (num(mirror.temperature, 0.7)).toFixed(1);
    if (track) track.setAttribute('aria-valuenow', (num(mirror.temperature, 0.7)).toFixed(1));
  }

  function save02(root) {
    var baseUrl = inputValue(root, 'baseUrl').trim();
    var apiKey = inputValue(root, 'apiSecret').trim();
    var model = inputValue(root, 'modelName').trim();
    if (!baseUrl || !model) { toast(root, 'COMPLETE REQUIRED FIELDS'); return; }
    var temperature = num(root.getElementById('temperatureTrack') && root.getElementById('temperatureTrack').getAttribute('aria-valuenow'), 0.7);
    var tokens = parseInt(String(text(root, 'tokenValue')).replace(/[^\d]/g, ''), 10) || 4096;

    var beforeSettings = getItem('api_settings');
    var beforeProfiles = getItem('api_profiles_v1');
    var mirror = currentApiMirror();
    var next = Object.assign({}, mirror, {
      baseUrl: baseUrl, apiKey: apiKey, model: model,
      temperature: temperature, maxTokens: tokens
    });
    if (!setJSON('api_settings', next)) {
      toast(root, 'SAVE FAILED · STORAGE UNAVAILABLE');
      return;
    }
    var profiles = getJSON('api_profiles_v1', null);
    if (Array.isArray(profiles) && profiles.length) {
      var activeId = getItem('api_active_profile') || '';
      var index = -1;
      for (var i = 0; i < profiles.length; i++) {
        if (String(profiles[i] && profiles[i].id) === String(activeId)) { index = i; break; }
      }
      if (index < 0) index = 0;
      var copy = Object.assign({}, profiles[index], {
        baseUrl: baseUrl, apiKey: apiKey, model: model,
        temperature: temperature, maxTokens: tokens
      });
      var list = profiles.slice();
      list[index] = copy;
      if (!setJSON('api_profiles_v1', list)) {
        try {
          if (beforeSettings == null) removeItem('api_settings'); else setItem('api_settings', beforeSettings);
          if (beforeProfiles != null) setItem('api_profiles_v1', beforeProfiles);
        } catch (e) {}
        toast(root, 'SAVE FAILED · CONFIG REVERTED');
        return;
      }
    }
    toast(root, 'CONFIG SAVED');
  }

  function ping02(root) {
    var status = root.getElementById('pingStatus');
    var button = root.getElementById('pingButton');
    var baseUrl = inputValue(root, 'baseUrl').trim();
    var apiKey = inputValue(root, 'apiSecret').trim();
    function settle(message, ok) {
      if (status) {
        status.textContent = message;
        status.className = 'ping-status ' + (ok ? 'connected' : 'routing');
      }
      if (button) { button.textContent = '[ PING ]'; button.disabled = false; }
    }
    if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) { settle('INVALID ENDPOINT', false); return; }
    if (!apiKey) { settle('SET API KEY FIRST', false); return; }
    if (button) { button.disabled = true; button.textContent = '[ TESTING ]'; }
    if (status) { status.className = 'ping-status routing'; status.textContent = 'ROUTING...'; }
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 12000);
    var label = baseUrl.replace(/\/+$/, '') + '/models';
    fetch(label, {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + apiKey },
      signal: controller.signal
    }).then(function (response) {
      clearTimeout(timer);
      if (response.ok) settle('CONNECTED / HTTP ' + response.status, true);
      else settle('FAILED / HTTP ' + response.status, false);
    }).catch(function (error) {
      clearTimeout(timer);
      settle(error && error.name === 'AbortError' ? 'FAILED / TIMEOUT' : 'FAILED / NETWORK', false);
    });
  }

  /* ---------------- 01 账户安全（真实资料：头像 / 名称） ---------------- */

  function readProfile() {
    var profile = getJSON('myProfile', null);
    return profile && typeof profile === 'object' && !Array.isArray(profile) ? profile : {};
  }
  function hydrate01(root) {
    var profile = readProfile();
    if (profile.name) {
      var trigger = root.getElementById('nameTrigger');
      if (trigger) {
        for (var i = 0; i < trigger.childNodes.length; i++) {
          var node = trigger.childNodes[i];
          if (node.nodeType === 3 && String(node.nodeValue || '').trim()) { node.nodeValue = ' ' + profile.name + ' '; break; }
        }
      }
    }
    if (typeof profile.avatar === 'string' && profile.avatar) {
      var avatar = root.getElementById('avatarButton');
      if (avatar) avatar.style.backgroundImage = 'url("' + profile.avatar.replace(/"/g, '%22') + '")';
    }
  }
  function saveName01(root) {
    var input = root.getElementById('nameInput');
    var value = input ? String(input.value || '').trim() : '';
    if (value.length < 2 || value.length > 24) return;
    var profile = Object.assign(readProfile(), { name: value });
    if (!setJSON('myProfile', profile)) toast(root, 'NAME NOT SAVED · STORAGE UNAVAILABLE');
  }
  function saveAvatar01(root, file) {
    if (!file || !/^image\//.test(file.type || '')) return;
    if (file.size > 1024 * 1024) { toast(root, 'AVATAR TOO LARGE · MAX 1 MB'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var dataUrl = String(reader.result || '');
      if (!dataUrl) return;
      var profile = Object.assign(readProfile(), { avatar: dataUrl });
      if (!setJSON('myProfile', profile)) toast(root, 'AVATAR SAVED LOCALLY ONLY · STORAGE UNAVAILABLE');
    };
    try { reader.readAsDataURL(file); } catch (e) {}
  }

  /* ---------------- 03 语音合成（minimax_tts_config） ---------------- */

  function ttsConfig() {
    var cfg = getJSON('minimax_tts_config', null);
    return cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? cfg : {};
  }
  function hydrate03(root) {
    var cfg = ttsConfig();
    if (cfg.enabled) {
      var power = root.getElementById('powerToggle');
      if (power) power.classList.add('on');
      var powerText = root.getElementById('powerText');
      if (powerText) powerText.textContent = 'ENABLED';
    }
    if (cfg.version === 'global') {
      var regions = root.querySelectorAll('.region');
      for (var i = 0; i < regions.length; i++) {
        regions[i].classList.toggle('active', regions[i].dataset.region === 'global');
      }
    }
    if (cfg.model) {
      var picks = root.querySelectorAll('.model-pick');
      for (var j = 0; j < picks.length; j++) {
        picks[j].classList.toggle('selected', picks[j].dataset.model === cfg.model);
      }
      var modelStatus = root.getElementById('modelStatus');
      if (modelStatus) modelStatus.textContent = String(cfg.model).toUpperCase();
    }
    if (cfg.apiKey) setInput(root, 'apiKey', cfg.apiKey);
    if (cfg.groupId) setInput(root, 'groupId', cfg.groupId);
    if (cfg.apiKey && cfg.groupId) {
      var serviceStatus = root.getElementById('serviceStatus');
      if (serviceStatus) { serviceStatus.textContent = 'CONFIGURED'; serviceStatus.classList.add('ready'); }
      var engineState = root.getElementById('engineState');
      if (engineState) engineState.innerHTML = '<b>●</b> ' + (cfg.enabled ? 'ENGINE READY' : 'CREDENTIALS READY');
    }
  }
  function sync03(root) {
    var region = 'cn';
    var active = root.querySelector('.region.active');
    if (active && active.dataset.region) region = active.dataset.region;
    var model = 'speech-01';
    var pick = root.querySelector('.model-pick.selected');
    if (pick && pick.dataset.model) model = pick.dataset.model;
    var power = root.getElementById('powerToggle');
    var enabled = !!(power && (power.classList.contains('on') || power.getAttribute('aria-pressed') === 'true'));
    var apiKey = inputValue(root, 'apiKey').trim();
    var groupId = inputValue(root, 'groupId').trim();
    var next = Object.assign({}, ttsConfig(), {
      enabled: enabled, version: region, model: model
    });
    if (apiKey) next.apiKey = apiKey;
    if (groupId) next.groupId = groupId;
    if (!setJSON('minimax_tts_config', next)) toast(root, 'TTS SETTINGS NOT SAVED · STORAGE UNAVAILABLE');
  }

  /* ---------------- 09 对话体验（语言 / 音效 / 记忆条数 / 振动 / 语音总开关） ---------------- */

  var EXP_KEY = 'chat_experience_settings';
  function hydrate09() {
    var own = getJSON(EXP_KEY, null);
    if (!own || typeof own !== 'object' || Array.isArray(own)) own = {};
    var language = getItem('chat_reply_language');
    if (language) own.language = language;
    var sounds = getJSON('sound_settings', null);
    if (sounds && typeof sounds === 'object') own.sounds = Object.assign({}, own.sounds || {}, sounds);
    var api = getJSON('api_settings', null);
    if (api && api.memoryCount != null) own.memory = num(api.memoryCount, own.memory);
    var haptics = getItem('maomao_haptics_enabled_v1');
    if (haptics === '0' || haptics === '1') own.haptics = haptics === '1';
    var tts = ttsConfig();
    if (typeof tts.enabled === 'boolean') own.tts = tts.enabled;
    setJSON(EXP_KEY, own);
  }
  function sync09(root) {
    var state = getJSON(EXP_KEY, null);
    if (!state || typeof state !== 'object') return;
    var failures = [];
    if (typeof state.language === 'string' && !setItem('chat_reply_language', state.language)) failures.push('language');
    if (state.sounds && typeof state.sounds === 'object' && !setJSON('sound_settings', state.sounds)) failures.push('sounds');
    if (state.memory != null) {
      var api = getJSON('api_settings', null);
      if (api && typeof api === 'object') {
        if (!setJSON('api_settings', Object.assign({}, api, { memoryCount: num(state.memory, 20) }))) failures.push('memory');
      }
    }
    if (typeof state.haptics === 'boolean' && !setItem('maomao_haptics_enabled_v1', state.haptics ? '1' : '0')) failures.push('haptics');
    if (typeof state.tts === 'boolean') {
      var cfg = Object.assign({}, ttsConfig(), { enabled: state.tts });
      if (!setJSON('minimax_tts_config', cfg)) failures.push('tts');
    }
    if (failures.length) toast(root, 'SETTINGS NOT APPLIED · STORAGE UNAVAILABLE');
  }

  /* ---------------- 10 通话设置（call_* 顶层键，call-settings.html 同一契约） ---------------- */

  var CALL_KEYS = ['call_default_type', 'call_video_bg', 'call_ringtone', 'call_dnd', 'call_ai_initiate'];
  var CALL_DEFAULTS = { call_default_type: 'voice', call_video_bg: 'plain', call_ringtone: true, call_dnd: false, call_ai_initiate: false };
  function hydrate10() {
    var own = getJSON('call_settings', null);
    var next = Object.assign({}, CALL_DEFAULTS, own && typeof own === 'object' ? own : {});
    var seen = false;
    CALL_KEYS.forEach(function (key) {
      var raw = getItem(key);
      if (raw == null) return;
      if (key === 'call_ringtone' || key === 'call_dnd' || key === 'call_ai_initiate') {
        next[key] = raw === 'true' || raw === '1';
      } else {
        next[key] = raw;
      }
      seen = true;
    });
    if (seen) setJSON('call_settings', next);
  }
  function sync10(root) {
    var own = getJSON('call_settings', null);
    if (!own || typeof own !== 'object') return;
    var failed = false;
    CALL_KEYS.forEach(function (key) {
      if (!Object.prototype.hasOwnProperty.call(own, key)) return;
      var value = own[key];
      var raw = typeof value === 'boolean' ? String(value) : String(value);
      if (!setItem(key, raw)) failed = true;
    });
    if (failed) toast(root, 'CALL SETTINGS NOT APPLIED · STORAGE UNAVAILABLE');
  }

  /* ---------------- 桥接口 ---------------- */


  /* ---------------- 04 云端与设备（真实能力：主动联系角色开关 + 浏览器通知权限） ---------------- */

  function rolesOf() {
    var list = getJSON('ai_custom_characters', null);
    if (!Array.isArray(list)) return [];
    return list.filter(function (role) {
      return role && role.id != null && String(role.id).trim() && role.type !== 'group' && role.isGroup !== true;
    });
  }
  function activeRoleId() {
    var list = rolesOf();
    if (!list.length) return '';
    var wanted = '';
    try { wanted = getJSON('mao_memory_space_ui_v1', null) && getJSON('mao_memory_space_ui_v1', null).active || ''; } catch (e) {}
    for (var i = 0; i < list.length; i++) { if (String(list[i].id) === String(wanted)) return String(list[i].id); }
    return String(list[0].id);
  }
  function notificationGranted() {
    try { return !!(global.Notification && global.Notification.permission === 'granted'); } catch (e) { return false; }
  }
  function hydrate04() {
    var own = getJSON('cloud_devices', null);
    var next = own && typeof own === 'object' ? Object.assign({}, own) : {};
    next.push = notificationGranted();
    var roleId = activeRoleId();
    if (roleId) next.contact = getItem('chat_proactive_contact_' + roleId) === 'true';
    setJSON('cloud_devices', next);
  }
  function sync04(root) {
    var own = getJSON('cloud_devices', null);
    if (!own || typeof own !== 'object') return;
    var failed = false;
    if (typeof own.contact === 'boolean') {
      // 全局开关只作为「未单独设置角色」的默认值：已有独立偏好的角色绝不被覆盖。
      rolesOf().forEach(function (role) {
        var key = 'chat_proactive_contact_' + String(role.id);
        if (getItem(key) != null) return;
        if (!setItem(key, own.contact ? 'true' : 'false')) failed = true;
      });
    }
    // 推送状态以浏览器通知权限为准：未授予时不得显示为已开启。
    if (own.push === true && !notificationGranted()) {
      own.push = false;
      setJSON('cloud_devices', own);
      var push = root.getElementById('pushSwitch');
      if (push) {
        push.classList.remove('on');
        push.setAttribute('aria-pressed', 'false');
      }
      var pushState = root.getElementById('pushState');
      if (pushState) pushState.textContent = 'OFF';
      toast(root, 'SYSTEM NOTIFICATION PERMISSION REQUIRED');
    }
    if (failed) toast(root, 'CONTACT SETTINGS NOT APPLIED · STORAGE UNAVAILABLE');
  }
  function requestNotifyOnClick(root, event) {
    var target = event.target;
    if (!target || !target.closest || !target.closest('#pushSwitch')) return;
    var own = getJSON('cloud_devices', null);
    var turningOn = !(own && own.push === true);
    if (!turningOn) return;
    try {
      if (global.Notification && global.Notification.permission === 'default' && global.Notification.requestPermission) {
        global.Notification.requestPermission().then(function (state) {
          if (state !== 'granted') toast(root, 'SYSTEM NOTIFICATION PERMISSION DENIED');
        }).catch(function () {});
      } else if (!notificationGranted()) {
        toast(root, 'SYSTEM NOTIFICATION PERMISSION REQUIRED');
      }
    } catch (e) {}
  }

  /* ---------------- 08 外部工具与插件（真实 MCP 连接配置：maomao_mcp_connections_v1） ---------------- */

  function mcpId(url) {
    var hash = 2166136261;
    var text = String(url || '');
    for (var i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return 'mcp_' + (hash >>> 0).toString(36);
  }
  function validMcpUrl(url) {
    var value = String(url || '').trim();
    if (!value || value.length > 2048) return '';
    try {
      if (global.MaoMcpClient && typeof global.MaoMcpClient.validateEndpoint === 'function') {
        var result = global.MaoMcpClient.validateEndpoint(value);
        return typeof result === 'string' ? result : '';
      }
    } catch (e) { return ''; }
    if (value.slice(0, 8).toLowerCase() !== 'https://') return '';
    return /\s/.test(value) ? '' : value;
  }
  function mcpRows() {
    var rows = getJSON('maomao_mcp_connections_v1', null);
    if (!Array.isArray(rows)) return [];
    return rows.filter(function (row) { return row && typeof row.url === 'string'; });
  }
  function hydrate08() {
    var rows = mcpRows();
    if (!rows.length) return;
    var own = getJSON('external_tools_services', null);
    var list = Array.isArray(own) ? own.slice() : [];
    var byUrl = {};
    list.forEach(function (item) { if (item && item.url) byUrl[String(item.url)] = item; });
    rows.forEach(function (row) {
      if (byUrl[row.url]) return;
      list.push({
        id: 'svc_' + String(row.id || mcpId(row.url)).replace(/^mcp_/, ''),
        name: String(row.name || 'MCP SERVICE'),
        url: row.url,
        auth: 'none',
        authLabel: '由 MCP 服务端校验'
      });
    });
    setJSON('external_tools_services', list);
  }
  function sync08(root) {
    var own = getJSON('external_tools_services', null);
    if (!Array.isArray(own)) return;
    var next = [], rejected = 0;
    own.forEach(function (item) {
      if (!item || typeof item.url !== 'string') return;
      var url = validMcpUrl(item.url);
      if (!url) { rejected += 1; return; }
      next.push({
        id: mcpId(url),
        name: String(item.name || 'MCP SERVICE').slice(0, 60) || 'MCP SERVICE',
        url: url,
        updatedAt: Date.now()
      });
    });
    if (!setJSON('maomao_mcp_connections_v1', next)) {
      toast(root, 'MCP SERVICES NOT SAVED · STORAGE UNAVAILABLE');
      return;
    }
    if (rejected) toast(root, rejected + ' SERVICE(S) REJECTED · HTTPS ENDPOINT REQUIRED');
  }

  /* ---------------- 09 角色独立偏好（角色音效 → sound_char_<roleId>） ---------------- */

  function selectedRoleId(root) {
    var select = root.getElementById('roleSelect');
    if (select && select.value) return String(select.value);
    return activeRoleId();
  }
  function sync09Role(root) {
    var roleId = selectedRoleId(root);
    if (!roleId) return;
    var pick = root.getElementById('roleSound');
    var value = pick ? String(pick.value || pick.textContent || '').trim() : '';
    if (!value) return;
    var key = /^(default|none|ding|dong|bubble|pop|whoosh|ring|tri)$/.test(value) ? value : '';
    if (!key) return;
    if (!setItem('sound_char_' + roleId, key)) toast(root, 'ROLE SOUND NOT APPLIED · STORAGE UNAVAILABLE');
  }

  var SYNC = {
    '03': sync03,
    '04': sync04,
    '08': sync08,
    '09': sync09,
    '10': sync10
  };

  function prepare(key, root) {
    // 脚本执行前：把真实键并入签收页自身键，让签收页自己的 readState 读到真实值。
    try {
      if (key === '04') hydrate04();
      else if (key === '08') hydrate08();
      else if (key === '09') hydrate09();
      else if (key === '10') hydrate10();
    } catch (e) {}
  }
  function after(key, root) {
    // 脚本执行后：直接回填控件（03/01/02 的签收页不读自身键）。
    try {
      if (key === '01') hydrate01(root);
      else if (key === '02') hydrate02(root);
      else if (key === '03') hydrate03(root);
    } catch (e) {}
  }
  function bind(key, root) {
    if (key === '02') {
      // 捕获阶段接管：签收页的 PING 是本地假计时器，保存只弹预览提示；改为真实接口。
      root.addEventListener('click', function (event) {
        var target = event.target;
        if (!target || !target.closest) return;
        if (target.closest('#pingButton')) {
          event.stopImmediatePropagation();
          event.preventDefault();
          ping02(root);
          return;
        }
        if (target.closest('#saveConfig')) {
          event.stopImmediatePropagation();
          event.preventDefault();
          save02(root);
        }
      }, true);
      return;
    }
    if (key === '01') {
      var nameForm = root.getElementById('nameForm');
      if (nameForm) nameForm.addEventListener('submit', function () { saveName01(root); }, true);
      var avatarInput = root.getElementById('avatarInput');
      if (avatarInput) {
        avatarInput.addEventListener('change', function (event) {
          var file = event.target && event.target.files && event.target.files[0];
          saveAvatar01(root, file);
        }, false);
      }
      return;
    }
    if (key === '04') {
      // 通知权限必须在用户手势内请求（异步 setTimeout 会失去手势上下文）。
      root.addEventListener('click', function (event) { requestNotifyOnClick(root, event); }, false);
    }
    var handler = SYNC[key];
    if (!handler) return;
    // 签收页自身已写自身键；冒泡后同步到应用真实键（幂等，仅在页面状态变化时触发）。
    function flush() { setTimeout(function () { try { handler(root); if (key === '09') sync09Role(root); } catch (e) {} }, 0); }
    root.addEventListener('click', flush, false);
    root.addEventListener('change', flush, false);
  }

  global.MAOMAO_V9_BRIDGE = {
    prepare: prepare,
    after: after,
    bind: bind,
    // 供核验脚本只读探测
    inspect: function () {
      return {
        api: currentApiMirror(),
        tts: ttsConfig(),
        experience: getJSON(EXP_KEY, null),
        call: getJSON('call_settings', null),
        profile: readProfile()
      };
    }
  };
})(window);
