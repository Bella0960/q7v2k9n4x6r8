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

  function apiSelectionState() {
    var raw = getItem('api_profiles_v1'), rawMirror = getItem('api_settings');
    var rows = getJSON('api_profiles_v1', null), mirror = getJSON('api_settings', null);
    var activeId = getItem('api_active_profile') || '';
    var object = function (x) { return !!x && typeof x === 'object' && !Array.isArray(x); };
    var validRows = Array.isArray(rows) && rows.length > 0 && rows.every(function (row) {
      return object(row) && (typeof row.id === 'string' || typeof row.id === 'number') && String(row.id).trim();
    }) && new Set(rows.map(function (r) { return String(r.id); })).size === rows.length;
    var active = validRows ? rows.find(function (r) { return String(r.id) === activeId; }) : null;
    // Compare runtime-relevant data rather than object insertion order or timestamps.
    var keys = ['id','name','provider','baseUrl','apiKey','model','temperature','maxTokens','topP','memoryCount','prompt','replyBubbleMode','bubbleMode','fallbackModels'];
    var consistent = !!active && object(mirror) && keys.every(function (key) {
      return JSON.stringify(active[key]) === JSON.stringify(mirror[key]);
    });
    return { rows: validRows ? rows : [], activeId: activeId, active: active || null,
      mirror: object(mirror) ? mirror : {}, raw: raw, rawMirror: rawMirror,
      validRows: validRows, mirrorValid: rawMirror === null || object(mirror),
      blocked: !consistent, corrupt: raw !== null && !validRows };
  }
  function currentApiMirror() {
    var state = apiSelectionState();
    return Object.assign({}, state.active || state.mirror);
  }

  // Bind the displayed form to all three store values. Explicit switching is
  // allowed in an inconsistent but structurally valid list. Other writes and
  // paid probes require a coherent selection.
  var displayedProfiles = new WeakMap();
  function profileIdentity() {
    return JSON.stringify([getItem('api_profiles_v1'),getItem('api_active_profile'),getItem('api_settings')]);
  }
  function profileStillCurrent(root, allowSelection) {
    if (displayedProfiles.get(root) !== profileIdentity()) {
      toast(root, '方案已变化，请重新打开 AI 与连接'); return false;
    }
    var state = apiSelectionState();
    if (!state.blocked || (allowSelection && state.validRows)) return true;
    toast(root, state.corrupt ? '预设数据异常，原数据已保留，请先恢复有效备份' : '当前预设待确认，请先选择正确的预设');
    return false;
  }

  // Persist a complete selection, or restore every value already attempted.
  function writeSelection(entries) {
    var before = [], store = storage();
    try {
      for (var pair of entries) {
        before.push([pair[0],store.getItem(pair[0])]);
        if (pair[1] === null) store.removeItem(pair[0]);
        else store.setItem(pair[0],pair[1]);
        if (store.getItem(pair[0]) !== pair[1]) throw Error('WRITE_FAILED');
      }
      return true;
    } catch (_) {
      before.reverse().forEach(function (pair) {
        try {
          if (store.getItem(pair[0]) === pair[1]) return;
          if (pair[1] === null) store.removeItem(pair[0]);
          else store.setItem(pair[0],pair[1]);
        } catch (_) {}
      });
      return false;
    }
  }

  var profileSamples = new WeakMap();
  function bindProfiles(root, controls) {
    var list = root.querySelector('.holo-list'), sample = profileSamples.get(root) || list.querySelector('.holo-option');
    if (sample) profileSamples.set(root,sample.cloneNode(true));
    var snapshot = getItem('api_profiles_v1');
    var state = apiSelectionState(), rows = state.rows;
    list.replaceChildren();
    var numberLabel = root.getElementById('profileNumber');
    if (numberLabel) numberLabel.textContent = '';
    if (!sample || !rows.length) return;
    rows.forEach(function (row,index) {
      if (!row || row.id == null) return;
      var button = sample.cloneNode(true);
      var number = String(index + 1).padStart(2,'0');
      button.dataset.provider = String(row.id);
      button.querySelector('strong').textContent = row.name || row.provider || 'PROFILE ' + number;
      button.querySelector('small').textContent = 'PROFILE ' + number + ' / ' + (row.model || '—');
      button.classList.toggle('active',!state.blocked && String(row.id) === state.activeId);
      if (button.classList.contains('active')) root.getElementById('profileNumber').textContent = '/ ' + number;
      button.addEventListener('click',function () {
        if (!profileStillCurrent(root,true) || snapshot !== getItem('api_profiles_v1')) {
          toast(root,'方案已更改，请刷新后重试'); return;
        }
        if (!writeSelection([['api_settings',JSON.stringify(row)],['api_active_profile',String(row.id)]])) {
          toast(root,'切换失败，请检查存储'); return;
        }
        controls.closeHolo();
        hydrate02(root,controls);
        root.getElementById('pingStatus').textContent = 'AWAITING TEST';
        root.getElementById('pingStatus').className = 'ping-status';
      });
      list.appendChild(button);
    });
  }

  // First-run / legacy mirror without api_profiles_v1: materialize exactly one
  // real profile so profile switching, isolation and runtime reads share the
  // same store. Never seeds a demo key or model.
  function ensureProfiles02() {
    var state = apiSelectionState();
    // Only an absent list is a legacy installation. An existing malformed or
    // empty list is evidence to preserve, not an invitation to overwrite it.
    if (state.raw !== null || !state.mirrorValid) return state;
    var seed = state.mirror;
    var id = seed.id != null && String(seed.id) ? String(seed.id) : 'p-' + Date.now().toString(36);
    var row = Object.assign({
      name: '我的方案',
      provider: 'custom',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: '',
      temperature: 0.7,
      maxTokens: 4096
    }, seed, { id: id });
    var list = [row];
    var raw = JSON.stringify(list);
    writeSelection([['api_profiles_v1',raw],['api_settings',JSON.stringify(row)],['api_active_profile',id]]);
    return apiSelectionState();
  }

  // 第五轮 P0-11/12/13：API 预设长按重命名（复用 PAGES 01 原稿 .glass 居中半透明组件）与浮层状态机稳定化。
  var R3_GLASS_CSS = `
.glass{--accent:#886060}
.glass{
  position:fixed;inset:0;z-index:30;
  display:flex;align-items:center;justify-content:center;
  padding:26px;
  background:rgba(255,255,255,.12);
  -webkit-backdrop-filter:blur(14px);
  backdrop-filter:blur(14px);
  opacity:0;visibility:hidden;pointer-events:none;
  transition:opacity .28s ease,visibility .28s ease;
}
.glass.open{opacity:1;visibility:visible;pointer-events:auto}
.glass-backdrop{position:absolute;inset:0;width:100%;height:100%;cursor:default}
.glass-panel{
  position:relative;width:min(100%,330px);
  transform:translateY(10px);transition:transform .4s var(--ease);
}
.glass.open .glass-panel{transform:translateY(0)}
/* The original dialog/backdrop stays fixed. Only its content alignment follows
   the visible viewport when a mobile keyboard overlays the layout viewport. */
#profileRenameGlass.open{
  padding-top:calc(26px + var(--profile-rename-vv-top,0px));
  padding-bottom:calc(26px + var(--profile-rename-vv-bottom,0px));
}
#profileRenameGlass.open .glass-panel{
  max-height:calc(100vh - 52px);
  max-height:calc(var(--profile-rename-vv-height,100vh) - 52px);
  overflow:auto;overscroll-behavior:contain;
}
.glass-head{
  display:flex;justify-content:space-between;align-items:baseline;gap:12px;
  padding:0 0 11px;border-bottom:1px dashed rgba(150,150,150,.45);
  font:8px var(--mono);letter-spacing:1.5px;color:var(--muted);
}
.glass-head button{min-height:28px;font:8px var(--mono);letter-spacing:1px;color:var(--body)}
.glass-title{margin:20px 0 19px;font:normal 20px/1.2 var(--serif);letter-spacing:1.4px;color:var(--ink)}
.form{display:flex;flex-direction:column;gap:10px}
.form[hidden]{display:none!important}
.form label{font:11px var(--serif);color:var(--muted)}
.field{
  display:block;width:100%;min-height:39px;padding:8px 0;
  border:0;border-bottom:1px solid #BDBDBD;
  background:transparent;color:var(--ink);
  font:14px var(--serif);letter-spacing:.7px;
  outline:none!important;box-shadow:none!important;
}
.field:focus,.field:focus-visible{border-bottom-color:var(--accent);outline:none!important;box-shadow:none!important}
.field::placeholder{color:#B0B0B0}
.form-error{min-height:0;font:10px/1.6 var(--serif);color:var(--accent)}
.form-error:empty{display:none}
.form-actions{display:flex;justify-content:flex-end;align-items:baseline;gap:25px;padding:12px 0 0}
.form-actions button{min-height:34px;font:9px var(--mono);letter-spacing:1px;color:var(--body)}
.form-actions button:last-child{color:var(--accent)}
`;
  var R3_HOLO_STABLE_CSS = `
.holo{transform:translate3d(0,100%,0);backface-visibility:hidden;-webkit-backface-visibility:hidden;will-change:transform,opacity}
.holo.open{transform:translate3d(0,0,0)}
.holo-list{transform:translate3d(0,24px,0);will-change:transform}
.holo.open .holo-list{transform:translate3d(0,0,0)}
.holo[inert]{pointer-events:none!important}
.holo-rename{display:none;position:absolute;bottom:calc(94px + env(safe-area-inset-bottom));color:var(--wine);font:8px var(--mono);letter-spacing:2px;min-height:34px;padding:8px 15px}
.holo.rename-armed .holo-rename{display:block}
.holo .holo-list{max-height:min(56dvh,520px);overflow:auto}
.profile-add-action{position:absolute;top:calc(56px + env(safe-area-inset-top));color:var(--wine);font:10px var(--mono);letter-spacing:1px;min-height:38px;padding:8px 15px}
#profileDraftRow[hidden]{display:none!important}
#profileDraftRow .row-head{justify-content:space-between}
#profileDraftCancel{background:none;border:0;color:var(--wine);font:inherit;min-height:36px;cursor:pointer}


`;
  function rewriteProfileName(root, targetId, nextName) {
    if (!profileStillCurrent(root)) return {ok:false,code:'STALE_PROFILE'};
    var rows = getJSON('api_profiles_v1', null);
    if (!Array.isArray(rows) || !rows.length) return { ok: false, code: 'NO_PROFILES' };
    var target = null;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i] && String(rows[i].id) === String(targetId)) { target = rows[i]; break; }
    }
    if (!target) return { ok: false, code: 'NOT_FOUND' };
    var beforeProfiles = getItem('api_profiles_v1');
    var beforeSettings = getItem('api_settings');
    var list = rows.map(function (row) {
      if (!row || String(row.id) !== String(targetId)) return row;
      return Object.assign({}, row, { name: nextName });
    });
    var activeId = getItem('api_active_profile') || '';
    var nextSettings = null;
    try {
      var mirror = getJSON('api_settings', null);
      if (mirror && typeof mirror === 'object' && !Array.isArray(mirror)) {
        if (String(mirror.id) === String(targetId) || String(targetId) === String(activeId)) {
          nextSettings = JSON.stringify(Object.assign({}, mirror, { name: nextName }));
        }
      }
    } catch (_) {}
    if (!setJSON('api_profiles_v1', list)) return { ok: false, code: 'WRITE_FAILED' };
    if (nextSettings !== null && !setItem('api_settings', nextSettings)) {
      if (beforeProfiles != null) setItem('api_profiles_v1', beforeProfiles);
      if (beforeSettings != null) setItem('api_settings', beforeSettings);
      return { ok: false, code: 'WRITE_FAILED' };
    }
    // 即时同步右上角名称与已打开的预设列表，不改 active、API 地址、密钥、模型及其他字段。
    if (String(targetId) === String(activeId)) {
      var nameEl = root.getElementById('providerName');
      if (nameEl) nameEl.textContent = String(nextName).toUpperCase();
    }
    var options = root.querySelectorAll('.holo-option');
    for (var k = 0; k < options.length; k++) {
      if (String(options[k].dataset.provider) === String(targetId)) {
        var strong = options[k].querySelector('strong');
        if (strong) strong.textContent = nextName;
        break;
      }
    }
    try { displayedProfiles.set(root, profileIdentity()); } catch (_) {}
    return { ok: true, activeId: activeId };
  }

  function installProfileControls(root, controls) {
    var profileHost = root && (root.host || root);
    if (!profileHost || !profileHost.dataset || profileHost.dataset.maoProfileControls === '1') return;
    profileHost.dataset.maoProfileControls = '1';
    var holo = root.getElementById('holo');
    var trigger = root.getElementById('providerTrigger');
    var closeBtn = root.getElementById('holoClose');
    if (!holo || !trigger) return;
    var style = document.createElement('style');
    style.setAttribute('data-mao-r3-profile', '1');
    style.textContent = R3_GLASS_CSS + R3_HOLO_STABLE_CSS;
    root.append(style);
    var renameAction = document.createElement('button');
    renameAction.type = 'button';
    renameAction.className = 'holo-rename';
    renameAction.id = 'profileRenameAction';
    renameAction.textContent = '[ RENAME ]';
    if (closeBtn && closeBtn.parentNode) closeBtn.parentNode.insertBefore(renameAction, closeBtn);
    else holo.append(renameAction);

    var glass = document.createElement('div');
    glass.className = 'glass';
    glass.id = 'profileRenameGlass';
    glass.setAttribute('role', 'dialog');
    glass.setAttribute('aria-modal', 'true');
    glass.setAttribute('aria-hidden', 'true');
    glass.innerHTML = '<button class="glass-backdrop" id="profileRenameBackdrop" type="button" aria-label="关闭编辑"></button>' +
      '<div class="glass-panel">' +
      '<div class="glass-head"><span>API / PROFILE NAME</span><button id="profileRenameClose" type="button">[ CLOSE ]</button></div>' +
      '<h2 class="glass-title">方案名称</h2>' +
      '<form class="form" id="profileRenameForm" novalidate>' +
      '<label for="profileRenameInput">方案名称</label>' +
      '<input class="field" id="profileRenameInput" maxlength="40" autocomplete="off" required>' +
      '<p class="form-error" role="alert"></p>' +
      '<div class="form-actions"><button type="button" data-cancel>[ CANCEL ]</button><button type="submit">[ SAVE ]</button></div>' +
      '</form></div></div>';
    root.append(glass);
    var addAction = document.createElement('button');
    addAction.type = 'button';
    addAction.id = 'profileAddAction';
    addAction.className = 'profile-add-action';
    addAction.textContent = '[ ＋ 新增预设 ]';
    holo.insertBefore(addAction, closeBtn || null);
    var removeAction = addAction.cloneNode(false);
    removeAction.id = 'profileRemoveAction';
    addAction.style.right = '50%';
    removeAction.style.left = '50%';
    removeAction.style.whiteSpace = 'nowrap';
    var pendingRemoval = null;
    function resetRemoval() {
      pendingRemoval = null;
      removeAction.textContent = '[ 删除当前预设 ]';
    }
    resetRemoval();
    addAction.after(removeAction);
    removeAction.addEventListener('click', function () {
      if (!profileStillCurrent(root)) return resetRemoval();
      var state = apiSelectionState();
      if (pendingRemoval !== state.raw) {
        pendingRemoval = state.raw;
        removeAction.textContent = '[ 再点确认删除 ]';
        return;
      }
      resetRemoval();
      var rows = state.rows.filter(function (row) { return String(row.id) !== state.activeId; });
      var next = rows[0];
      if (!writeSelection([['api_profiles_v1',next ? JSON.stringify(rows) : null],
          ['api_settings',next ? JSON.stringify(next) : null],
          ['api_active_profile',next ? String(next.id) : null]])) {
        return toast(root,'删除失败，请检查存储');
      }
      stableClose();
      hydrate02(root,controls);
      root.getElementById('pingStatus').textContent = 'AWAITING TEST';
      root.getElementById('pingStatus').className = 'ping-status';
      toast(root,next ? '已删除，已切换至 ' + next.name : '已删除，已恢复空白方案');
    });
    var draftRow = document.createElement('div');
    draftRow.className = 'row';
    draftRow.id = 'profileDraftRow';
    draftRow.hidden = true;
    draftRow.innerHTML = '<div class="row-head"><label class="row-name" for="profileDraftName">预设名称</label>' +
      '<button type="button" class="row-meta" id="profileDraftCancel">取消新增</button></div>' +
      '<input class="field" id="profileDraftName" maxlength="40" autocomplete="off" placeholder="输入预设名称">';
    root.getElementById('baseUrl').closest('.row').before(draftRow);
    draftRow.querySelector('#profileDraftCancel').addEventListener('click', function () {
      hydrate02(root, controls);
      try { trigger.focus({ preventScroll: true }); } catch (_) {}
    });
    function openAdd() {
      stableClose(false);
      beginProfileDraft(root);
    }
    var input = glass.querySelector('#profileRenameInput');
    var error = glass.querySelector('.form-error');
    var form = glass.querySelector('#profileRenameForm');

    var isOpen = false;
    var renameTargetId = '';
    var lastFocus = null;
    var pressTimer = 0;
    var longPressFired = false;
    var suppressClick = false;
    var hostScroll = { top: 0, left: 0 };
    function stabilizeScroll() {
      // 仅在浮层打开期间锁定滚动位置；关闭后必须允许页面正常滚动（否则会打断保存按钮等普通点击的滚动定位）。
      var locked = isOpen || glass.classList.contains('open');
      if (!locked) return;
      try {
        var phone = profileHost.closest ? profileHost.closest('.phone') : null;
        if (phone) {
          if (phone.scrollTop) phone.scrollTop = 0;
          if (phone.scrollLeft) phone.scrollLeft = 0;
        }
      } catch (_) {}
      try {
        if (profileHost.scrollTop !== hostScroll.top) profileHost.scrollTop = hostScroll.top;
        if (profileHost.scrollLeft !== hostScroll.left) profileHost.scrollLeft = hostScroll.left;
      } catch (_) {}
    }
    function rememberPageScroll() {
      try { hostScroll.top = profileHost.scrollTop || 0; hostScroll.left = profileHost.scrollLeft || 0; } catch (_) {}
    }

    function activeProfileId() {
      var rows = getJSON('api_profiles_v1', []);
      var active = getItem('api_active_profile') || '';
      if (Array.isArray(rows) && rows.length) {
        var hit = rows.find(function (r) { return r && String(r.id) === String(active); });
        if (hit) return String(hit.id);
        return '';
      }
      return active;
    }
    function profileNameById(id) {
      var rows = getJSON('api_profiles_v1', []);
      var hit = Array.isArray(rows) ? rows.find(function (r) { return r && String(r.id) === String(id); }) : null;
      return hit ? String(hit.name || hit.provider || '') : '';
    }
    function resetScroll() {
      try { holo.scrollTop = 0; var list = holo.querySelector('.holo-list'); if (list) list.scrollTop = 0; } catch (_) {}
    }
    function stableOpen(options) {
      options = options || {};
      if (options.rename) {
        renameTargetId = String(options.targetId || activeProfileId());
        holo.classList.add('rename-armed');
      } else if (options.keepRename !== true) {
        holo.classList.remove('rename-armed');
      }
      if (isOpen) {
        if (options.rename) {
          root.querySelectorAll('.holo-option').forEach(function (b) {
            b.classList.toggle('active', !apiSelectionState().blocked && String(b.dataset.provider) === String(activeProfileId()));
          });
        }
        stabilizeScroll();
        return;
      }
      isOpen = true;
      suppressClick = false;
      rememberPageScroll();
      lastFocus = root.activeElement || document.activeElement;
      resetScroll();
      holo.inert = false;
      holo.setAttribute('aria-hidden', 'false');
      holo.classList.add('open');
      trigger.setAttribute('aria-expanded', 'true');
      // 立即同步控件状态；不使用重复计时器或叠加 transform。
      root.querySelectorAll('.holo-option').forEach(function (b) {
        b.classList.toggle('active', !apiSelectionState().blocked && String(b.dataset.provider) === String(activeProfileId()));
      });
      if (options.focus !== false) {
        try { (renameAction.offsetParent ? renameAction : holo.querySelector('.holo-option.active') || holo).focus({ preventScroll: true }); } catch (_) {}
      }
      stabilizeScroll();
    }
    function stableClose(restoreFocus) {
      resetRemoval();
      clearTimeout(pressTimer);
      pressTimer = 0;
      if (!isOpen) {
        holo.classList.remove('open', 'rename-armed');
        holo.setAttribute('aria-hidden', 'true');
        holo.inert = true;
        trigger.setAttribute('aria-expanded', 'false');
        return;
      }
      isOpen = false;
      longPressFired = false;
      holo.classList.remove('open');
      holo.setAttribute('aria-hidden', 'true');
      holo.inert = true;
      holo.classList.remove('rename-armed');
      trigger.setAttribute('aria-expanded', 'false');
      resetScroll();
      if (restoreFocus !== false) {
        try { trigger.focus({ preventScroll: true }); } catch (_) {}
      }
      stabilizeScroll();
    }
    var renameViewportListening = false;
    var renameViewport = global.visualViewport;
    // Chromium can scroll both shell ancestors when revealing a focused or tapped
    // control in this fixed shadow dialog. That is not a swipe to the next page.
    // Only pin those two ancestors while renaming; never pin the dialog's own
    // scroll area, alter the keyboard viewport, or leave the ordinary deck locked.
    var releaseRenameShell = null;
    function lockRenameShell() {
      if (releaseRenameShell || global.__MAO_APPLE_VIEWPORT__) return;
      var deck = profileHost.closest && profileHost.closest('#deck');
      var phone = deck && deck.closest('#phone');
      if (!phone || !deck.clientWidth) return;
      var column = deck.scrollLeft / deck.clientWidth, x = phone.scrollLeft, y = phone.scrollTop;
      function restore(event) {
        if ((event.target !== deck && event.target !== phone) || deck.inert || !glass.classList.contains('open')) return;
        var left = Math.round(column * deck.clientWidth);
        if (Math.abs(deck.scrollLeft - left) > 1) deck.scrollLeft = left;
        if (phone.scrollLeft !== x) phone.scrollLeft = x;
        if (phone.scrollTop !== y) phone.scrollTop = y;
      }
      phone.addEventListener('scroll', restore, {capture:true, passive:true});
      releaseRenameShell = function () { phone.removeEventListener('scroll', restore, true); };
    }
    function syncRenameViewport() {
      if (!glass.classList.contains('open') || document.hidden || !renameViewport) return;
      if (renameViewport.scale && Math.abs(renameViewport.scale - 1) > .02) return;
      var box = glass.getBoundingClientRect();
      var top = Math.max(box.top, renameViewport.offsetTop || 0);
      var bottom = Math.min(box.bottom, (renameViewport.offsetTop || 0) + renameViewport.height);
      if (!(bottom > top)) return;
      [['--profile-rename-vv-top', Math.max(0, top - box.top)],
       ['--profile-rename-vv-bottom', Math.max(0, box.bottom - bottom)],
       ['--profile-rename-vv-height', bottom - top]].forEach(function (entry) {
        var next = Math.round(entry[1]) + 'px';
        if (glass.style.getPropertyValue(entry[0]) !== next) glass.style.setProperty(entry[0], next);
      });
    }
    function stopRenameViewport() {
      if (releaseRenameShell) { releaseRenameShell(); releaseRenameShell = null; }
      if (renameViewportListening) {
        renameViewportListening = false;
        renameViewport.removeEventListener('resize', syncRenameViewport);
        renameViewport.removeEventListener('scroll', syncRenameViewport);
        global.removeEventListener('resize', syncRenameViewport);
        global.removeEventListener('pagehide', closeGlass);
        document.removeEventListener('visibilitychange', syncRenameVisibility);
      }
      ['--profile-rename-vv-top','--profile-rename-vv-bottom','--profile-rename-vv-height'].forEach(function (key) { glass.style.removeProperty(key); });
    }
    function syncRenameVisibility() { if (!document.hidden) syncRenameViewport(); }
    function startRenameViewport() {
      if (!renameViewport || renameViewportListening) return;
      renameViewportListening = true;
      renameViewport.addEventListener('resize', syncRenameViewport, {passive:true});
      renameViewport.addEventListener('scroll', syncRenameViewport, {passive:true});
      global.addEventListener('resize', syncRenameViewport, {passive:true});
      global.addEventListener('pagehide', closeGlass);
      document.addEventListener('visibilitychange', syncRenameVisibility);
      syncRenameViewport();
    }
    function openGlass(targetId) {
      renameTargetId = String(targetId || activeProfileId());
      var name = profileNameById(renameTargetId);
      input.value = name;
      error.textContent = '';
      glass.classList.add('open');
      glass.setAttribute('aria-hidden', 'false');
      lockRenameShell();
      startRenameViewport();
      try { input.focus({ preventScroll: true }); input.select(); } catch (_) {}
      stabilizeScroll();
    }
    function closeGlass() {
      if (!glass.classList.contains('open')) return;
      glass.classList.remove('open');
      stopRenameViewport();
      glass.setAttribute('aria-hidden', 'true');
      error.textContent = '';
      try { if (trigger) trigger.focus({ preventScroll: true }); } catch (_) {}
      stabilizeScroll();
    }
    function clearLongPress() {
      clearTimeout(pressTimer);
      pressTimer = 0;
    }
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-controls', 'holo');
    trigger.setAttribute('aria-expanded', String(isOpen));

    // 捕获阶段接管原稿的打开/关闭入口，保证状态机唯一、动画可逆且不累积。
    root.addEventListener('click', function (event) {
      var target = event.target;
      if (!target || !target.closest) return;
      if (target.closest('#profileAddAction')) {
        event.preventDefault(); event.stopImmediatePropagation();
        if (isOpen) openAdd();
        return;
      }
      if (target.closest('#profileRenameAction')) {
        event.preventDefault(); event.stopImmediatePropagation();
        if (!isOpen) return;
        var targetId = renameTargetId || activeProfileId();
        holo.classList.remove('rename-armed');
        openGlass(targetId);
        return;
      }
      if (target.closest('#providerTrigger')) {
        event.preventDefault(); event.stopImmediatePropagation();
        if (suppressClick) { suppressClick = false; return; }
        if (isOpen) { stableClose(); return; }
        stableOpen({});
        return;
      }
      if (target.closest('#holoClose') || target === holo) {
        event.preventDefault(); event.stopImmediatePropagation();
        stableClose();
        return;
      }
      var option = target.closest('.holo-option');
      if (option && suppressClick) {
        event.preventDefault(); event.stopImmediatePropagation();
        suppressClick = false;
        return;
      }
      if (target.closest('#profileRenameBackdrop') || target.closest('#profileRenameClose') || target.closest('#profileRenameForm [data-cancel]')) {
        event.preventDefault(); event.stopImmediatePropagation();
        closeGlass();
        return;
      }
    }, true);

    root.addEventListener('submit', function (event) {
      if (!event.target || event.target.id !== 'profileRenameForm') return;
      event.preventDefault(); event.stopImmediatePropagation();
      var name = String(input.value || '').trim();
      if (!name) { error.textContent = '请输入方案名称'; input.focus(); return; }
      if (name === profileNameById(renameTargetId)) { closeGlass(); stableClose(); return; }
      var result = rewriteProfileName(root, renameTargetId, name);
      if (!result.ok) {
        error.textContent = result.code === 'WRITE_FAILED' ? '保存失败，请检查存储' : '方案不存在或已变化';
        return;
      }
      closeGlass();
      stableClose();
      bindProfiles(root, controls);
      toast(root, 'PROFILE RENAMED');
    }, true);

    // 长按名称显示隐藏的重命名操作；单击仍保持原有展开交互。
    function beginPress(event, targetId, isOption) {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      clearLongPress();
      longPressFired = false;
      suppressClick = false;
      var startX = event.clientX, startY = event.clientY;
      pressTimer = setTimeout(function () {
        pressTimer = 0;
        longPressFired = true;
        suppressClick = true;
        if (isOption) {
          stableOpen({ rename: true, targetId: targetId, keepRename: true, focus: false });
        } else {
          stableOpen({ rename: true, targetId: activeProfileId(), focus: false });
        }
        if (renameAction) { try { renameAction.focus({ preventScroll: true }); } catch (_) {} }
      }, 520);
      function cancelIfMoved(e) {
        if (Math.abs((e.clientX || startX) - startX) > 8 || Math.abs((e.clientY || startY) - startY) > 8) clearLongPress();
      }
      root.addEventListener('pointermove', cancelIfMoved, { once: true, capture: true });
    }
    root.addEventListener('pointerdown', function (event) {
      var target = event.target;
      if (!target || !target.closest) return;
      if (target.closest('#providerTrigger')) beginPress(event, '', false);
      else {
        var option = target.closest('.holo-option');
        if (option) beginPress(event, String(option.dataset.provider || ''), true);
      }
    }, true);
    root.addEventListener('pointerup', function () { clearLongPress(); }, true);
    root.addEventListener('pointercancel', function () { clearLongPress(); }, true);
    root.addEventListener('pointerleave', function () { clearLongPress(); }, true);
    trigger.addEventListener('contextmenu', function (event) { event.preventDefault(); });

    root.addEventListener('keydown', function (event) {
      var target = event.target;
      if (event.key === 'Escape') {
        if (glass.classList.contains('open')) { event.preventDefault(); event.stopImmediatePropagation(); closeGlass(); return; }
        if (isOpen) { event.preventDefault(); event.stopImmediatePropagation(); stableClose(); return; }
        if (profileDrafts.has(root)) { event.preventDefault(); event.stopImmediatePropagation(); hydrate02(root, controls); }
      }
      if (target === trigger && event.shiftKey && event.key === 'Enter') {
        event.preventDefault(); event.stopImmediatePropagation();
        stableOpen({ rename: true, targetId: activeProfileId() });
      }
      if (input.value && error.textContent && event.key !== 'Escape') error.textContent = '';
    }, true);
    input.addEventListener('input', function () { if (error.textContent) error.textContent = ''; });

    // 页面切换后清理状态、焦点、滚动与长按计时器，避免残留。
    var screen = root.host && root.host.closest ? root.host.closest('[data-integrated-page]') : null;
    if (screen) {
      var obs = new MutationObserver(function () {
        if (screen.inert) { clearLongPress(); closeGlass(); stableClose(false); if (profileDrafts.has(root)) hydrate02(root, controls); }
      });
      obs.observe(screen, { attributes: true, attributeFilter: ['inert'] });
      var deck = screen.closest('#deck');
      if (deck) {
        var deckObserver = new MutationObserver(function () {
          if (deck.inert && profileDrafts.has(root)) hydrate02(root, controls);
        });
        deckObserver.observe(deck, { attributes: true, attributeFilter: ['inert'] });
      }
      global.addEventListener('pagehide', function () {
        if (profileDrafts.has(root)) hydrate02(root, controls);
      });
    }
    controls.closeHolo = stableClose;
    controls.openHolo = stableOpen;
    holo.inert = true;
    holo.setAttribute('aria-hidden', 'true');
  }

  var endpointControls = new WeakMap();
  var profileDrafts = new WeakMap();
  var requests02 = new WeakMap();
  function requestTicket02(root, lane, cfg) {
    var requests = requests02.get(root);
    if (!requests) { requests = {}; requests02.set(root, requests); }
    var ticket = {};
    requests[lane] = ticket;
    return function () {
      var current = apiConfig02(root);
      return requests02.get(root) === requests && requests[lane] === ticket &&
        displayedProfiles.get(root) === profileIdentity() &&
        cfg.baseUrl === current.baseUrl && cfg.apiKey === current.apiKey && cfg.model === current.model;
    };
  }
  function resetProbe02(root) {
    requests02.delete(root);
    setPingState(root, 'AWAITING TEST', '');
  }
  function setMasked02(root) {
    var key = root.getElementById('apiSecret');
    var toggle = root.getElementById('secureToggle');
    if (toggle) { toggle.textContent = '[ SECURED ]'; toggle.classList.remove('exposed'); }
    if (key) key.type = 'password';
  }
  function beginProfileDraft(root) {
    if (profileDrafts.has(root)) { root.getElementById('profileDraftName').focus(); return; }
    if (!profileStillCurrent(root)) return;
    profileDrafts.set(root, [getItem('api_profiles_v1'), getItem('api_active_profile')]);
    var controls = endpointControls.get(root);
    root.getElementById('baseUrl').value = '';
    root.getElementById('apiSecret').value = '';
    root.getElementById('modelName').value = '';
    setMasked02(root);
    controls.setTokens(4096);
    root.getElementById('tokenValue').textContent = '4096 TOKENS';
    controls.setTemperature(0.7);
    root.getElementById('providerName').textContent = '新增预设';
    root.getElementById('profileNumber').textContent = '';
    root.getElementById('profileDraftRow').hidden = false;
    root.getElementById('profileDraftName').value = '';
    resetModelFold(root);
    resetProbe02(root);
    (root.host || root).scrollTop = 0;
  }

  function hydrate02(root, controls) {
    endpointControls.set(root,controls);
    profileDrafts.delete(root);
    var draftRow = root.getElementById('profileDraftRow');
    if (draftRow) { draftRow.hidden = true; root.getElementById('profileDraftName').value = ''; }
    var profileState = ensureProfiles02();
    bindProfiles(root,controls);
    displayedProfiles.set(root, profileIdentity());
    var mirror = currentApiMirror();
    setInput(root, 'baseUrl', mirror.baseUrl || '');
    // The full key is one independent editable field; always reflect stored
    // bytes, including empty, and reset masking when switching profiles.
    var keyInput = root.getElementById('apiSecret');
    if (keyInput) keyInput.value = mirror.apiKey || '';
    var modelInput = root.getElementById('modelName');
    if (modelInput) modelInput.value = mirror.model || '';
    setMasked02(root);
    enhance02(root);
    // 进入页面或切换 API 方案时，模型折叠保持收起并清掉上一方案的临时搜索/列表。
    resetModelFold(root);
    resetProbe02(root);
    if (controls) {
      controls.setTokens(Number(mirror.maxTokens) || 4096);
      controls.setTemperature(num(mirror.temperature,0.7));
      root.getElementById('tokenValue').textContent = (Number(mirror.maxTokens) || 4096) + ' TOKENS';
      if (mirror.id != null) {
        root.getElementById('baseUrl').value = mirror.baseUrl || '';
        root.getElementById('modelName').value = mirror.model || '';
        root.getElementById('providerName').textContent = mirror.name || mirror.provider || 'PROFILE';
      }
    }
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
    if (profileState.blocked) {
      root.getElementById('providerName').textContent = '预设待确认';
      setPingState(root,profileState.corrupt || !profileState.mirrorValid ? '预设数据异常 · 原数据保留' : '请选择预设 · 当前配置未改动','caution');
    }

  }

  function save02(root) {
    if (!profileStillCurrent(root)) return;
    var baseUrl = inputValue(root, 'baseUrl').trim();
    var apiKey = inputValue(root, 'apiSecret').trim();
    var model = inputValue(root, 'modelName').trim();
    if (!baseUrl || !model) { toast(root, '请填写服务地址并选择或填写模型'); return false; }
    var temperature = num(root.getElementById('temperatureTrack') && root.getElementById('temperatureTrack').getAttribute('aria-valuenow'), 0.7);
    var tokens = parseInt(String(text(root, 'tokenValue')).replace(/[^\d]/g, ''), 10) || 4096;

    var draft = profileDrafts.get(root);
    if (draft) {
      var name = inputValue(root, 'profileDraftName').trim();
      var destination = null;
      try { destination = new URL(baseUrl); } catch (_) {}
      if (!name || !apiKey || !destination || !['https:', 'http:'].includes(destination.protocol) ||
          destination.username || destination.password) {
        toast(root, '请填写预设名称、有效的 API 地址、API Key 和模型');
        return false;
      }
      var rows = getJSON('api_profiles_v1', null);
      if (!Array.isArray(rows) || getItem('api_profiles_v1') !== draft[0] ||
          getItem('api_active_profile') !== draft[1]) {
        toast(root, '预设列表已变化，请取消新增后重试');
        return false;
      }
      var id = 'p-' + (global.crypto && typeof global.crypto.randomUUID === 'function'
        ? global.crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
      var added = { id: id, name: name, provider: 'custom', baseUrl: baseUrl, apiKey: apiKey,
        model: model, temperature: temperature, maxTokens: tokens, updatedAt: new Date().toISOString() };
      if (!writeSelection([['api_profiles_v1', JSON.stringify(rows.concat(added))],
        ['api_settings', JSON.stringify(added)], ['api_active_profile', id]])) {
        toast(root, '新增失败，原有预设未修改。请检查本机存储。');
        return false;
      }
      hydrate02(root, endpointControls.get(root));
      toast(root, '已新增并启用预设，原预设已保留');
      return true;
    }
    var state = apiSelectionState();
    if (state.blocked) return false;
    var copy = Object.assign({}, state.active, {
      baseUrl: baseUrl, apiKey: apiKey, model: model,
      temperature: temperature, maxTokens: tokens, updatedAt: new Date().toISOString()
    });
    var list = state.rows.map(function (row) { return String(row.id) === state.activeId ? copy : row; });
    if (!writeSelection([['api_profiles_v1', JSON.stringify(list)],['api_settings',JSON.stringify(copy)],['api_active_profile',state.activeId]])) {
      toast(root, '保存失败，未确认新配置；请检查本机存储');
      return false;
    }
    displayedProfiles.set(root,profileIdentity());
    bindProfiles(root,endpointControls.get(root));
    toast(root, '配置已保存 · CONFIG SAVED');
    return true;
  }

  function apiConfig02(root) {
    return {
      baseUrl: inputValue(root, 'baseUrl').trim(),
      apiKey: inputValue(root, 'apiSecret').trim(),
      model: inputValue(root, 'modelName').trim()
    };
  }

  function setPingState(root, message, state) {
    var status = root.getElementById('pingStatus');
    var button = root.getElementById('pingButton');
    if (status) {
      status.textContent = message;
      // state: 'connected' | 'failed' | 'caution' | 'routing'
      status.className = 'ping-status' + (state ? ' ' + state : '');
    }
    if (button) { button.textContent = '[ 测试连接 ]'; button.disabled = false; }
    var gen = root.getElementById('genTestButton');
    if (gen) { gen.textContent = '[ 测试生成 ]'; gen.disabled = false; }
  }

  function errorLabel(error) {
    if (!error) return 'FAILED';
    var map = {
      AUTH_FAILED: 'AUTH FAILED',
      QUOTA_EXHAUSTED: 'QUOTA EXHAUSTED',
      RATE_LIMITED: 'RATE LIMITED',
      MODELS_API_UNSUPPORTED: 'MODELS API UNSUPPORTED',
      MODEL_NOT_FOUND: 'MODEL NOT FOUND',
      MODEL_OR_ENDPOINT_NOT_FOUND: 'MODEL / ENDPOINT 404',
      TIMEOUT: 'TIMEOUT',
      NETWORK_UNREACHABLE: 'NETWORK ERROR',
      INVALID_ENDPOINT: 'INVALID ENDPOINT',
      MISSING_KEY: 'SET API KEY FIRST',
      MISSING_MODEL: 'SELECT MODEL FIRST',
      SERVER_ERROR: 'SERVER ERROR',
      PROVIDER_SERVER_ERROR: 'SERVER ERROR',
      REQUEST_REJECTED: 'REQUEST REJECTED',
      EMPTY_MODEL_LIST: 'EMPTY MODEL LIST',
      BAD_RESPONSE: 'BAD RESPONSE',
      EMPTY_CHOICES: 'NO GENERATION RESULT'
    };
    return map[error.code] || ('FAILED' + (error.httpStatus ? ' / ' + error.httpStatus : ''));
  }

  // PING verifies reachability + authentication + model-list availability.
  // It deliberately does NOT claim generation works; use the separate
  // [ TEST GENERATION ] probe for an actual chat completion.
  async function ping02(root) {
    if (!profileStillCurrent(root)) return;
    var Api = global.MaomaoApiConnection;
    var cfg = apiConfig02(root);
    if (!Api) { setPingState(root, 'TEST UNAVAILABLE', 'failed'); return; }
    if (!Api.validEndpoint(cfg.baseUrl)) {
      setPingState(root, 'INVALID ENDPOINT', 'failed');
      toast(root, '请先填写有效的服务地址（http/https）');
      return;
    }
    if (!cfg.apiKey) {
      setPingState(root, 'SET API KEY FIRST', 'failed');
      toast(root, '请先填写完整 API 密钥');
      return;
    }
    var button = root.getElementById('pingButton');
    var isCurrent = requestTicket02(root, 'probe', cfg);
    setPingState(root, 'CHECKING /MODELS…', 'routing');
    if (button) { button.disabled = true; button.textContent = '[ 测试中 ]'; }
    var gen = root.getElementById('genTestButton');
    if (gen) gen.disabled = true;
    var result = await Api.fetchModelIds(cfg);
    if (!isCurrent()) return;
    if (!result.ok) {
      var error = result.error || {};
      setPingState(root, errorLabel(error), error.stage === 'endpoint' ? 'caution' : 'failed');
      toast(root, error.zh || '连接测试失败');
      return;
    }
    if (!cfg.model) {
      setPingState(root, 'AUTH OK · ' + result.ids.length + ' MODELS · SELECT', 'connected');
      return;
    }
    if (result.ids.indexOf(cfg.model) >= 0) {
      setPingState(root, 'AUTH + MODEL AVAILABLE', 'connected');
    } else {
      // Some compatible providers hide deployed/custom ids from /models;
      // report as caution rather than a hard failure, generation probe decides.
      setPingState(root, 'AUTH OK · MODEL NOT LISTED', 'caution');
    }
  }

  // Real minimal generation request (max_tokens=1) through the shared
  // PhoneAPI transport (same auth/timeout/dispatch gate as chat). This is the
  // only check that proves model invocation + generation permission work;
  // PING /models alone cannot prove generation.
  async function generation02(root) {
    if (!profileStillCurrent(root)) return;
    var Api = global.MaomaoApiConnection;
    var cfg = apiConfig02(root);
    var genButton = root.getElementById('genTestButton');
    if (!global.PhoneAPI || typeof global.PhoneAPI.probeGeneration !== 'function') {
      setPingState(root, 'GENERATION TEST UNAVAILABLE', 'failed');
      toast(root, '生成探测模块未加载');
      return;
    }
    var isCurrent = requestTicket02(root, 'probe', cfg);
    if (Api) cfg = Object.assign({}, cfg, { baseUrl: Api.normalizeBaseUrl(cfg.baseUrl) });
    if (!cfg.baseUrl || !/^https?:\/\//i.test(cfg.baseUrl)) {
      setPingState(root, 'INVALID ENDPOINT', 'failed');
      toast(root, '请先填写有效的服务地址');
      return;
    }
    if (!cfg.apiKey) {
      setPingState(root, 'SET API KEY FIRST', 'failed');
      toast(root, '请先填写完整 API 密钥');
      return;
    }
    if (!cfg.model) {
      setPingState(root, 'SELECT MODEL FIRST', 'failed');
      toast(root, '请先选择或手动填写模型');
      return;
    }
    setPingState(root, 'REQUESTING GENERATION…', 'routing');
    if (genButton) { genButton.disabled = true; genButton.textContent = '[ 测试中… ]'; }
    var pingButton = root.getElementById('pingButton');
    if (pingButton) pingButton.disabled = true;

    var classified = null;
    try {
      var reply = await global.PhoneAPI.probeGeneration({
        apiConfig: { baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, model: cfg.model },
        timeoutMs: 20000
      });
      if (!isCurrent()) return;
      if (typeof reply === 'string' && reply.trim()) {
        setPingState(root, 'GENERATION OK · REAL REPLY RECEIVED', 'connected');
        var saved = currentApiMirror();
        var normalizedSaved = Api ? Api.normalizeBaseUrl(saved.baseUrl) : String(saved.baseUrl || '').trim();
        var matchesSaved = !profileDrafts.has(root) && normalizedSaved === cfg.baseUrl && String(saved.apiKey || '').trim() === cfg.apiKey && String(saved.model || '').trim() === cfg.model;
        // The diagnostic tests the fields on-screen, not an unsaved draft's actual chat route.
        toast(root, matchesSaved ? '鉴权、模型与生成均可用' : '当前输入测试通过；请先保存配置，聊天才会使用这套设置。');
      } else {
        classified = { code: 'EMPTY_CHOICES', zh: '服务已响应，但未返回生成结果，不能认定生成可用' };
      }
    } catch (err) {
      var message = (err && err.message) || '';
      if (err && err.status && Api) {
        classified = Api.classifyHttp(err.status, message, 'generation');
      } else if (Api) {
        var timedOut = /超时|timeout|aborted/i.test(message) || (err && err.name === 'AbortError');
        classified = Api.classifyNetworkError(err || new Error(message), timedOut);
        if (/没有返回可用|正文|choices/i.test(message)) {
          classified = { code: 'EMPTY_CHOICES', zh: '服务已响应，但未返回有效生成内容' };
        }
      } else {
        classified = { code: 'GENERATION_FAILED', zh: message || '生成测试失败' };
      }
    } finally {
      if (genButton && isCurrent()) { genButton.disabled = false; genButton.textContent = '[ 测试生成 ]'; }
    }
    if (classified && isCurrent()) {
      setPingState(root, errorLabel(classified), 'failed');
      toast(root, classified.zh || '生成测试失败');
    }
  }

  /* ---------- Model picker: centered translucent overlay + manual ID ---------- */

  var enhanced02 = new WeakSet();
  // 最近一次成功拉取的模型 ID，供展开区内搜索框即时过滤；不写入存储。
  var modelIds02 = new WeakMap();

  // 默认模型「原地折叠」展开区。结构挂在 R3 原稿模型 .row 内部、model-line 之后，
  // 不使用遮罩、浮层、卡片或抽屉；背景、基线、细线全部继承 02 原稿。
  function modelFoldMarkup() {
    return '' +
      '<div class="mao-model-fold" id="maoModelFold">' +
        '<div class="mao-model-fold-in">' +
          '<div class="mao-model-body">' +
            '<div class="mao-model-tools">' +
              '<input id="maoModelSearch" class="mao-model-search" type="text" spellcheck="false" autocomplete="off" placeholder="筛选 MODEL ID" aria-label="筛选模型 ID">' +
              '<button type="button" id="maoModelRetry" class="mao-model-retry">[ RETRY ]</button>' +
            '</div>' +
            '<p class="mao-model-status" id="maoModelStatus" aria-live="polite"></p>' +
            '<div class="mao-model-list" id="maoModelList"></div>' +
            '<div class="mao-model-manual">' +
              '<input id="maoModelManual" class="mao-model-manual-input" type="text" spellcheck="false" autocomplete="off" placeholder="或手动填写完整 Model ID" aria-label="手动模型 ID">' +
              '<button type="button" id="maoModelUse" class="mao-model-use">[ USE ]</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function injectEnhanceStyle(root) {
    if (root.querySelector('style[data-mao-api-enhance]')) return;
    var style = document.createElement('style');
    style.setAttribute('data-mao-api-enhance', '1');
    style.textContent = '' +
      '.ping-status.failed{color:var(--body,#333)}' +
      '.ping-status.caution{color:var(--muted,#888)}' +
      '.mao-gen-row{display:flex;align-items:center;gap:14px;padding:0 0 13px}' +
      '.mao-gen-btn{font:7px var(--mono,"Courier New",monospace);letter-spacing:1px;color:var(--muted,#999);background:none;border:0;padding:4px 0;min-height:24px;cursor:pointer}' +
      '.mao-gen-btn:active{color:var(--wine,#886060)}' +
      // 收起态：整行可点，但不新增图标/箭头/按钮，右侧恢复原稿 DEFAULT MODEL 装饰。
      '.mao-model-head{cursor:pointer;-webkit-tap-highlight-color:transparent}' +
      '#modelName{cursor:pointer;-webkit-tap-highlight-color:transparent}' +
      // 展开态：复用 R3 rule-detail 的 grid 0fr/1fr 折叠语言与同类缓动，文档流自然推开后续参数区。
      '.mao-model-fold{display:grid;grid-template-rows:0fr;transition:grid-template-rows .32s cubic-bezier(.22,.72,.2,1)}' +
      '.mao-model-fold.open{grid-template-rows:1fr}' +
      '.mao-model-fold-in{overflow:hidden;min-height:0}' +
      '.mao-model-body{padding:2px 0 2px}' +
      '.mao-model-tools{display:flex;align-items:center;gap:14px;padding:4px 0 9px;border-bottom:1px dashed rgba(150,150,150,.30)}' +
      '.mao-model-search{flex:1;min-width:0;width:100%;border:0;border-bottom:1px solid #d2d2d2;background:transparent;outline:none;padding:7px 0;font:11px/1.5 var(--mono,"Courier New",monospace);letter-spacing:.2px;color:var(--ink,#222);-webkit-appearance:none;appearance:none}' +
      '.mao-model-search::placeholder{font:11px/1.5 var(--serif,"Songti SC","STSong","Noto Serif CJK SC",SimSun,serif);letter-spacing:.8px;color:var(--muted,#999)}' +
      '.mao-model-search:focus{border-bottom-color:var(--wine,#886060)}' +
      '.mao-model-retry{flex:0 0 auto;font:8px/1.5 var(--mono,"Courier New",monospace);letter-spacing:.5px;color:var(--muted,#888);background:none;border:0;padding:4px 0;min-height:24px;cursor:pointer}' +
      '.mao-model-retry:active{color:var(--wine,#886060)}' +
      '.mao-model-status{margin:0;padding:9px 0;font:11px/1.8 var(--serif,"Songti SC","STSong","Noto Serif CJK SC",SimSun,serif);letter-spacing:.5px;color:var(--muted,#888);word-break:break-word}' +
      '.mao-model-status .count{color:var(--wine,#886060)}' +
      '.mao-model-status.retrying{animation:maoModelFoldPulse 1s cubic-bezier(.22,.72,.2,1) infinite}' +
      '@keyframes maoModelFoldPulse{50%{opacity:.4}}' +
      '.mao-model-list{max-height:224px;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}' +
      '.mao-model-option{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:11px 0;min-height:44px;border:0;border-bottom:1px dashed rgba(150,150,150,.26);background:none;text-align:left;cursor:pointer}' +
      '.mao-model-option:last-child{border-bottom:0}' +
      '.mao-model-id{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:11.5px/1.5 var(--mono,"Courier New",monospace);letter-spacing:.2px;color:var(--body,#333)}' +
      '.mao-model-pick{flex:0 0 auto;white-space:nowrap;font-style:normal;font:8px/1.5 var(--mono,"Courier New",monospace);letter-spacing:.6px;color:var(--muted,#999)}' +
      // 选中态按最新指令：仅暗酒红文字与 [ SELECTED ]，不加底色块、左竖线或卡片。
      '.mao-model-option.selected .mao-model-id,.mao-model-option.selected .mao-model-pick{color:var(--wine,#886060)}' +
      '.mao-model-empty{padding:11px 0;font:11px/1.8 var(--serif,"Songti SC","STSong","Noto Serif CJK SC",SimSun,serif);letter-spacing:.5px;color:var(--muted,#888);border-bottom:1px dashed rgba(150,150,150,.26)}' +
      '.mao-model-manual{display:flex;align-items:center;gap:12px;margin-top:9px}' +
      '.mao-model-manual-input{flex:1;min-width:0;width:100%;border:0;border-bottom:1px solid #d2d2d2;background:transparent;outline:none;padding:7px 0;font:11px/1.5 var(--mono,"Courier New",monospace);letter-spacing:.2px;color:var(--ink,#222);-webkit-appearance:none;appearance:none}' +
      '.mao-model-manual-input::placeholder{font:11px/1.5 var(--serif,"Songti SC","STSong","Noto Serif CJK SC",SimSun,serif);letter-spacing:.8px;color:var(--muted,#999)}' +
      '.mao-model-manual-input:focus{border-bottom-color:var(--wine,#886060)}' +
      '.mao-model-use{flex:0 0 auto;white-space:nowrap;font:8px/1.5 var(--mono,"Courier New",monospace);letter-spacing:.6px;color:var(--muted,#999);background:none;border:0;padding:6px 0;min-height:28px;cursor:pointer}' +
      '.mao-model-use.ready{color:var(--ink,#222)}' +
      '.mao-model-use:active,.mao-model-use.ready:active{color:var(--wine,#886060)}' +
      '@media(max-width:360px){.mao-model-id{font-size:11px}.mao-model-list{max-height:208px}}' +
      '@media(prefers-reduced-motion:reduce){.mao-model-fold,.mao-model-status.retrying{transition:none!important;animation:none!important}}';
    root.appendChild(style);
  }

  function applyModelChoice(root, id) {
    var modelInput = root.getElementById('modelName');
    if (!modelInput) return;
    modelInput.value = id;
    try { modelInput.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
    try { modelInput.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
    closeModelPicker(root);
    if (!profileDrafts.has(root)) save02(root);
  }

  function renderModelList(root, ids) {
    var list = root.getElementById('maoModelList');
    if (!list) return;
    modelIds02.set(root, ids);
    var search = root.getElementById('maoModelSearch');
    var query = search ? search.value.trim().toLowerCase() : '';
    var visible = query
      ? ids.filter(function (id) { return String(id).toLowerCase().indexOf(query) !== -1; })
      : ids;
    list.replaceChildren();
    var modelInput = root.getElementById('modelName');
    var currentId = modelInput ? modelInput.value.trim() : '';
    if (!visible.length) {
      var empty = document.createElement('div');
      empty.className = 'mao-model-empty';
      empty.textContent = query ? '没有匹配的模型，可在下方手动填写完整 ID。' : '暂未获取到模型，可在下方手动填写完整 ID。';
      list.appendChild(empty);
      return;
    }
    visible.forEach(function (id) {
      var selected = id === currentId;
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'mao-model-option' + (selected ? ' selected' : '');
      var name = document.createElement('span');
      name.className = 'mao-model-id model-id';
      name.textContent = id;
      var pick = document.createElement('em');
      pick.className = 'mao-model-pick model-pick';
      pick.textContent = selected ? '[ SELECTED ]' : '[ SELECT ]';
      button.appendChild(name);
      button.appendChild(pick);
      button.addEventListener('click', function () { applyModelChoice(root, id); });
      list.appendChild(button);
    });
  }

  async function loadModels(root) {
    if (!profileStillCurrent(root)) return;
    var Api = global.MaomaoApiConnection;
    var status = root.getElementById('maoModelStatus');
    var list = root.getElementById('maoModelList');
    var cfg = apiConfig02(root);
    if (list) list.replaceChildren();
    if (status) status.classList.remove('retrying');
    if (!Api) { if (status) status.textContent = '连接模块未加载，可直接手动填写 Model ID。'; return; }
    if (!Api.validEndpoint(cfg.baseUrl) || !cfg.apiKey) {
      if (status) status.textContent = '填写服务地址与完整密钥后可拉取列表；也可以直接在下方手动填写 Model ID。';
      return;
    }
    if (status) {
      status.classList.add('retrying');
      status.textContent = '正在拉取模型列表…';
    }
    var isCurrent = requestTicket02(root, 'models', cfg);
    var result = await Api.fetchModelIds(cfg);
    var fold = root.getElementById('maoModelFold');
    if (!isCurrent() || !fold || !fold.classList.contains('open')) return;
    if (status) status.classList.remove('retrying');
    if (!result.ok) {
      var error = result.error || {};
      if (status) status.textContent = (error.zh || '拉取失败') + ' 可点击 RETRY 重试，或在下方手动填写。';
      return;
    }
    if (status) {
      status.innerHTML = '已获取 <span class="count">' + result.ids.length +
        '</span> 个模型，点击选择；也可手动填写。';
    }
    renderModelList(root, result.ids);
  }

  function syncManualUse(root) {
    var input = root.getElementById('maoModelManual');
    var useButton = root.getElementById('maoModelUse');
    if (!input || !useButton) return;
    useButton.classList.toggle('ready', Boolean(input.value.trim()));
  }

  function setModelFold(root, open) {
    var fold = root.getElementById('maoModelFold');
    if (!fold) return;
    fold.classList.toggle('open', Boolean(open));
    var trigger = root.getElementById('modelFetchTrigger');
    if (trigger) trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    var modelInput = root.getElementById('modelName');
    if (modelInput) modelInput.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      var manual = root.getElementById('maoModelManual');
      if (manual && !manual.value) manual.value = inputValue(root, 'modelName');
      var search = root.getElementById('maoModelSearch');
      if (search && search.value) {
        var cached = modelIds02.get(root);
        if (cached) renderModelList(root, cached);
      }
      syncManualUse(root);
      loadModels(root);
    }
  }

  function openModelPicker(root) { setModelFold(root, true); }
  function closeModelPicker(root) { setModelFold(root, false); }
  function toggleModelPicker(root) {
    var fold = root.getElementById('maoModelFold');
    setModelFold(root, !(fold && fold.classList.contains('open')));
  }

  // 切换 API 方案 / 重新水合时收起折叠并清空上一方案的搜索与列表，避免串方案展示。
  function resetModelFold(root) {
    closeModelPicker(root);
    var search = root.getElementById('maoModelSearch');
    if (search) search.value = '';
    var manual = root.getElementById('maoModelManual');
    if (manual) { manual.value = ''; syncManualUse(root); }
    var list = root.getElementById('maoModelList');
    if (list) list.replaceChildren();
    var status = root.getElementById('maoModelStatus');
    if (status) { status.textContent = ''; status.classList.remove('retrying'); }
    modelIds02.delete(root);
  }

  function enhance02(root) {
    if (!root || enhanced02.has(root)) return;
    var pingRow = root.querySelector('.ping-row');
    if (!pingRow) return; // Signed 02 structure not mounted yet; retry on next hydrate.
    var modelInput = root.getElementById('modelName');
    var modelRow = modelInput ? modelInput.closest('.row') : null;
    if (!modelRow) return;
    enhanced02.add(root);
    injectEnhanceStyle(root);
    var connectionNotice = root.querySelector('.save-line > span');
    if (connectionNotice) connectionNotice.textContent = '连接测试 / 实际 API 请求';
    var diagnosisStyle = document.createElement('style');
    diagnosisStyle.textContent = '#pingButton,#genTestButton,.save-line>span{font-family:var(--serif,serif)!important}';
    root.appendChild(diagnosisStyle);
    ['baseUrl', 'apiSecret'].forEach(function (id) {
      root.getElementById(id).addEventListener('input', function () {
        resetProbe02(root);
        resetModelFold(root);
      });
    });
    modelInput.addEventListener('input', function () { resetProbe02(root); });
    // The signed slider handles its keys locally; Shadow DOM retargeting
    // would otherwise also send Left/Right to the outer settings deck.
    root.getElementById('temperatureTrack').addEventListener('keydown', function (event) {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) event.stopPropagation();
    });

    var genRow = document.createElement('div');
    genRow.className = 'mao-gen-row';
    var genButton = document.createElement('button');
    genButton.type = 'button';
    genButton.className = 'mao-gen-btn';
    genButton.id = 'genTestButton';
    genButton.textContent = '[ 测试生成 ]';
    genButton.addEventListener('click', function () { generation02(root); });
    genRow.appendChild(genButton);
    pingRow.insertAdjacentElement('afterend', genRow);

    // 折叠区作为模型 .row 的最后一个子节点进入正常文档流，后续参数区自然下移。
    var foldWrap = document.createElement('div');
    foldWrap.innerHTML = modelFoldMarkup();
    var fold = foldWrap.firstElementChild;
    modelRow.appendChild(fold);

    // 原稿右侧是装饰性 DEFAULT MODEL；codemod 期临时换成的 FETCH 按钮在此恢复为
    // 无按钮外观的同名装饰，并保留 #modelFetchTrigger 作为整行展开钩子与测试锚点。
    var oldTrigger = root.getElementById('modelFetchTrigger');
    var trigger = oldTrigger;
    if (oldTrigger && oldTrigger.tagName !== 'SPAN') {
      var restored = document.createElement('span');
      restored.className = 'row-meta';
      restored.id = 'modelFetchTrigger';
      restored.textContent = 'DEFAULT MODEL';
      oldTrigger.replaceWith(restored);
      trigger = restored;
    } else if (trigger) {
      trigger.textContent = 'DEFAULT MODEL';
    }
    if (trigger) {
      trigger.setAttribute('role', 'button');
      trigger.setAttribute('tabindex', '0');
      trigger.setAttribute('aria-expanded', 'false');
    }

    var head = modelRow.querySelector('.row-head');
    if (head) {
      head.classList.add('mao-model-head');
      head.addEventListener('click', function (event) {
        event.preventDefault();
        toggleModelPicker(root);
      });
      head.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          toggleModelPicker(root);
        }
      });
    }
    if (modelInput) {
      // 收起态主输入仅作当前 ID 展示与展开入口；手动填写统一收进展开区，避免双输入源。
      modelInput.readOnly = true;
      modelInput.setAttribute('aria-expanded', 'false');
      modelInput.addEventListener('click', function () {
        if (!fold.classList.contains('open')) openModelPicker(root);
      });
    }

    root.getElementById('maoModelRetry').addEventListener('click', function (event) {
      event.stopPropagation();
      loadModels(root);
    });
    var searchInput = root.getElementById('maoModelSearch');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        var cached = modelIds02.get(root);
        if (cached) renderModelList(root, cached);
      });
      searchInput.addEventListener('click', function (event) { event.stopPropagation(); });
    }
    var useManual = function () {
      var input = root.getElementById('maoModelManual');
      var id = input && input.value.trim();
      if (!id) {
        var status = root.getElementById('maoModelStatus');
        if (status) status.textContent = '请填写完整 Model ID，或从列表选择。';
        return;
      }
      applyModelChoice(root, id);
    };
    root.getElementById('maoModelUse').addEventListener('click', function (event) {
      event.stopPropagation();
      useManual();
    });
    root.getElementById('maoModelManual').addEventListener('keydown', function (event) {
      if (event.key === 'Enter') { event.preventDefault(); useManual(); }
    });
    root.getElementById('maoModelManual').addEventListener('input', function () {
      syncManualUse(root);
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && fold.classList.contains('open')) closeModelPicker(root);
    });
  }

  /* ---------------- 01 账户安全（真实资料：头像 / 名称） ---------------- */

  function readProfile() {
    var profile = getJSON('myProfile', null);
    return profile && typeof profile === 'object' && !Array.isArray(profile) ? profile : {};
  }
  function editableProfile() {
    try {
      var raw = global.localStorage.getItem('myProfile');
      if (raw === null) return {};
      var profile = JSON.parse(raw);
      if (profile && typeof profile === 'object' && !Array.isArray(profile)) return profile;
    } catch (_) {}
    return null;
  }
  function hydrate01(root) {
    var profile = readProfile();
    root.getElementById('nameTrigger').textContent = profile.name || profile.nickname || '—';
    root.querySelectorAll('.form-note').forEach(function (note) {
      if (note.textContent.includes('真实账户绑定')) note.textContent = '暂不支持修改绑定邮箱，不会发送验证码。';
      if (note.textContent.includes('真实账户密码')) note.textContent = '确认后将提交密码修改请求。';
    });
    // No account security score is supplied by the service.
    root.querySelector('.score-number').textContent = '—';
    root.querySelector('.score-label').textContent = '[ — ]';
    root.querySelector('.score').setAttribute('aria-label', '暂无安全评分');
    var identity = root.querySelector('.identity-id');
    identity.setAttribute('role', 'button');
    identity.tabIndex = 0;
    identity.setAttribute('aria-label', '复制 MAO ID');
    async function copyId() {
      var id = ACCOUNT.me && ACCOUNT.me.id;
      if (!id) { toast(root, '暂无可复制的 MAO ID'); return; }
      try {
        await global.navigator.clipboard.writeText(String(id));
        toast(root, 'MAO ID 已复制');
      } catch (_) { toast(root, '未能复制，请检查剪贴板权限'); }
    }
    identity.addEventListener('click', copyId);
    identity.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); copyId(); }
    });
    renderAccount(root);
    if (typeof profile.avatar === 'string' && profile.avatar) {
      var avatar = root.getElementById('avatarButton');
      var avatarSrc = profile.avatar;
      try {
        if (window.PhoneStorage && typeof PhoneStorage.isRetiredBuiltinAvatar === 'function' && PhoneStorage.isRetiredBuiltinAvatar(avatarSrc)) avatarSrc = '';
      } catch (e) { avatarSrc = ''; }
      if (avatar) {
        if (avatarSrc && /^(?:data:image\/|https?:\/\/|blob:|\/|\.\.?\/)/i.test(avatarSrc)) {
          avatar.style.backgroundImage = 'url("' + avatarSrc.replace(/"/g, '%22') + '")';
        } else {
          avatar.style.backgroundImage = '';
        }
      }
    }
  }
  function saveName01(root) {
    var input = root.getElementById('nameInput');
    var value = input ? String(input.value || '').trim() : '';
    if (value.length < 2 || value.length > 24) return;
    var profile = editableProfile();
    if (!profile || !setJSON('myProfile', Object.assign(profile, { name: value }))) {
      root.querySelector('#nameForm .form-error').textContent = '名称未保存，请检查存储后重试。';
      return;
    }
    root.getElementById('nameTrigger').textContent = value;
    root.getElementById('glassClose').click();
    toast(root, '名称已保存到本机');
  }
  function saveAvatar01(root, file) {
    if (!file || !/^image\//.test(file.type || '')) return;
    if (file.size > 1024 * 1024) { toast(root, 'AVATAR TOO LARGE · MAX 1 MB'); return; }
    var objectUrl = '';
    try { objectUrl = global.URL.createObjectURL(file); } catch (e) {}
    if (!objectUrl) { toast(root, 'AVATAR NOT READABLE'); return; }
    var image = new global.Image();
    var finish = function () { try { global.URL.revokeObjectURL(objectUrl); } catch (e) {} };
    image.onload = function () {
      try {
        var max = 256;
        var width = image.naturalWidth || image.width || max;
        var height = image.naturalHeight || image.height || max;
        var scale = Math.min(1, max / Math.max(width, height));
        var canvas = global.document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        var ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('canvas unavailable');
        // LocalStorage is shared with every other setting. A 1 MB base64 avatar
        // could exhaust the origin quota and break unrelated saves, so re-encode
        // to a bounded 256 px JPEG before persisting.
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        var dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        if (!dataUrl || dataUrl.length > 700000) throw new Error('avatar too large after compression');
        var profile = editableProfile();
        if (!profile || !setJSON('myProfile', Object.assign(profile, { avatar: dataUrl }))) {
          toast(root, '头像未保存，请检查存储后重试。');
          return;
        }
        var button = root.getElementById('avatarButton');
        if (button) button.style.backgroundImage = 'url("' + dataUrl.replace(/"/g, '%22') + '")';
      } catch (e) {
        toast(root, 'AVATAR NOT SAVED · IMAGE UNSUPPORTED');
      } finally {
        finish();
      }
    };
    image.onerror = function () { finish(); toast(root, 'AVATAR NOT READABLE'); };
    image.src = objectUrl;
  }

  /* ---------------- 03 语音合成（minimax_tts_config） ---------------- */

  function ttsConfig() {
    var cfg = getJSON('minimax_tts_config', null);
    return cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? cfg : {};
  }
  function ttsModelName(model) {
    return global.MaomaoTTS && typeof global.MaomaoTTS.normalizeModel === 'function'
      ? global.MaomaoTTS.normalizeModel(model) : String(model || 'speech-01');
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
    var model = ttsModelName(cfg.model);
    var picks = root.querySelectorAll('.model-pick');
    var modelStatus = root.getElementById('modelStatus');
    for (var j = 0; j < picks.length; j++) {
      var modelLabel = picks[j].querySelector('strong');
      if (modelLabel) modelLabel.textContent = ttsModelName(picks[j].dataset.model);
      picks[j].classList.toggle('selected', ttsModelName(picks[j].dataset.model) === model);
    }
    if (modelStatus) modelStatus.textContent = model.toUpperCase();
    var groupLabel = root.querySelector('label[for="groupId"]');
    if (groupLabel) groupLabel.textContent = 'Group ID（旧账号可选）';
    var groupField = root.getElementById('groupId');
    if (groupField) groupField.placeholder = '仅在你的账户需要 Group ID 时填写';
    var serviceAction = root.getElementById('serviceActionText');
    if (serviceAction) serviceAction.textContent = cfg.apiKey ? '管理 API Key 与服务地区' : '先填写 API Key';
    if (cfg.apiKey) setInput(root, 'apiKey', cfg.apiKey);
    if (cfg.groupId) setInput(root, 'groupId', cfg.groupId);
    if (cfg.apiKey) {
      var serviceStatus = root.getElementById('serviceStatus');
      if (serviceStatus) { serviceStatus.textContent = 'CONFIGURED'; serviceStatus.classList.add('ready'); }
      var engineState = root.getElementById('engineState');
      if (engineState) engineState.innerHTML = '<b>●</b> ' + (cfg.enabled ? 'ENGINE READY' : 'CREDENTIALS READY');
    }
  }
  function bindLocalRoleSpeech03(root) {
    var service=global.MaoRoleSpeech, details=root.getElementById('localRoleSpeech03');
    if(!service||!details)return;
    var field=function(name){return details.querySelector('[data-field="'+name+'"]');};
    var role=field('role'), mode=field('mode'), voice=field('voice'), status=details.querySelector('[data-state]');
    var preview=details.querySelector('[data-action="preview"]'), anchor=details;
    var panel=root.host.closest('.screen'), unsubscribe=null, list=[], storedVoice=null, previousMode='off';
    var tuningKeys=['pitch','rate','volume','pause','brightness'],advanced=details.querySelector('[data-speech-advanced]'),summary=details.querySelector('[data-advanced-label]');
    function values(){
      tuningKeys.forEach(k=>{details.querySelector('[data-number="'+k+'"]').textContent=Number(field(k).value).toFixed(2);});
      var chosen=Object.keys(global.MaoBuiltinSpeech?.presets||{}).find(id=>tuningKeys.every(k=>Math.abs(Number(field(k).value)-global.MaoBuiltinSpeech.presets[id][k])<.001));
      details.querySelectorAll('[data-voice-preset]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.voicePreset===chosen)));
      if(mode.value==='builtin')details.querySelector('[data-preset-note]').textContent=chosen?'已选推荐参数，试听后保存。':'当前为自定义参数，保存后应用。';
    }
    function applyPreset(id){
      var preset=global.MaoBuiltinSpeech?.presets?.[id];if(!preset)return;
      tuningKeys.forEach(k=>field(k).value=String(preset[k]));values();
    }
    function syncTuning(){
      var built=mode.value==='builtin';details.querySelectorAll('[data-builtin-tuning]').forEach(el=>el.hidden=!built);
      summary.hidden=!built;advanced.open=!built;
      ['pitch','rate','volume'].forEach(k=>field(k).step=built?'0.01':'0.05');
      field('pitch').min=built?'0.5':'0';
      field('pitch').closest('.voice-tuning').querySelector('.voice-tuning-head span').textContent=built?'0.5 — 2':'0 — 2';
      summary.textContent=advanced.open?'高级细调 · 收起':'高级细调 · 展开';
      if(typeof refreshPack==='function')refreshPack();
    }
    advanced.addEventListener('toggle',()=>{summary.textContent=advanced.open?'高级细调 · 收起':'高级细调 · 展开';});
    details.querySelectorAll('[data-voice-preset]').forEach(b=>b.addEventListener('click',()=>{if(service.isActive(anchor))service.stop();applyPreset(b.dataset.voicePreset);status.textContent='推荐参数已应用到草稿，试听后保存。';}));
    // Keep native range semantics and keyboard/AT operation. Handle the
    // touchscreen via a direction lock so vertical scrolling never changes it.
    tuningKeys.forEach(function(key){
      var input=field(key),hit=input.parentElement,drag=null;
      input.addEventListener('keydown',function(event){if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(event.key))event.stopPropagation();});
      function setAt(x){var rect=hit.getBoundingClientRect(),lo=Number(input.min),hi=Number(input.max),step=Number(input.step);if(!rect.width)return;
        var ratio=Math.max(0,Math.min(1,(x-rect.left-5)/Math.max(1,rect.width-10)));
        var next=Math.max(lo,Math.min(hi,Math.round((ratio*(hi-lo))/step)*step+lo));next=Math.round(next*100)/100;
        if(Number(input.value)!==next){input.value=String(next);input.dispatchEvent(new Event('input',{bubbles:true}));}
      }
      hit.addEventListener('pointerdown',function(e){if(!e.isPrimary||e.button!==0)return;drag={id:e.pointerId,x:e.clientX,y:e.clientY,axis:''};if(e.pointerType==='mouse')try{hit.setPointerCapture(e.pointerId);}catch(_){};});
      hit.addEventListener('pointermove',function(e){if(!drag||drag.id!==e.pointerId)return;var dx=Math.abs(e.clientX-drag.x),dy=Math.abs(e.clientY-drag.y);
        if(!drag.axis){if(dy>=8&&dy>=dx*.85)drag.axis='vertical';else if(dx>=8&&dx>dy*1.2){drag.axis='horizontal';try{hit.setPointerCapture(e.pointerId);}catch(_){};}}
        if(drag.axis==='horizontal'){if(e.cancelable)e.preventDefault();setAt(e.clientX);}
      });
      hit.addEventListener('pointerup',function(e){if(!drag||drag.id!==e.pointerId)return;var d=drag;drag=null;var dx=Math.abs(e.clientX-d.x),dy=Math.abs(e.clientY-d.y);
        if(d.axis==='horizontal'||(!d.axis&&dx<8&&dy<8)){setAt(e.clientX);input.focus({preventScroll:true});input.dispatchEvent(new Event('change',{bubbles:true}));}
      });
      hit.addEventListener('pointercancel',function(e){if(drag&&drag.id===e.pointerId)drag=null;});
      hit.addEventListener('lostpointercapture',function(e){if(drag&&drag.id===e.pointerId)drag=null;});
      hit.addEventListener('click',function(e){e.preventDefault();});
    });
    function refreshVoices(force){
      if(document.hidden||panel?.inert||(!force&&!details.classList.contains('active')))return;
      var previous=list[Number(voice.value)-1];
      var identity=previous?service.identity(previous):storedVoice;
      var sourceMode=mode.value==='builtin'?'builtin':'local';
      list=service.voices(sourceMode);
      voice.replaceChildren(new Option(list.length?(sourceMode==='builtin'?'请选择内置声线':'请选择本机声线'):'没有可用的本机声线','0'));
      var groups=new Map(), languageNames;
      try {languageNames=new Intl.DisplayNames(['zh-CN'],{type:'language'});} catch (_) {}
      list.forEach((v,i)=>{
        var language=String(v.lang||'').split(/[-_]/)[0].toLowerCase()||'und';
        var group=groups.get(language);
        if(!group){
          group=document.createElement('optgroup');
          try {group.label=language==='und'?'未标记语言':(languageNames?.of(language)||language);} catch (_) {group.label=language;}
          groups.set(language,group);voice.append(group);
        }
        group.append(new Option(v.name+' · '+v.lang+(v.recommended?' · 推荐':''),String(i+1)));
      });
      var ix=list.findIndex(v=>service.matches(v,identity));
      voice.value=String(ix+1);if(mode.value==='builtin'&&list[ix]&&packRows?.length)choosePack(pack.packFor(list[ix].voiceURI));
    }
    function refreshRoles(){
      var previous=role.value;
      role.replaceChildren();
      var records=rolesOf();records.forEach(r=>role.add(new Option(r.name||r.nickname||String(r.id),String(r.id))));
      if(records.some(r=>String(r.id)===previous))role.value=previous;
      else if(records.length)role.value=activeRoleId();
    }
    function setBackground(on){
      field('background').setAttribute('aria-pressed',String(on));
      field('background').classList.toggle('on',on);
    }
    field('background').addEventListener('click',()=>setBackground(field('background').getAttribute('aria-pressed')!=='true'));
    function readRole(){
      var cfg=service.read(role.value);
      mode.value=cfg.mode;previousMode=cfg.mode;storedVoice=cfg.voice;voice.value='0';list=[];syncTuning();
      tuningKeys.forEach(k=>{field(k).value=cfg[k];});
      setBackground(cfg.background);
      values();refreshVoices();
    }
    var catalog=root.getElementById('speechCatalog'), query=root.getElementById('speechSearch'), group=root.getElementById('speechGroup');
    var catalogList=root.getElementById('speechCatalogList'), catalogNotice=root.getElementById('speechCatalogNotice');
    var pack=global.MaoBuiltinSpeech, packRows=[],licenseRows=[],selectedPack='chinese',downloadPack=null,packStates={chinese:{state:'unknown',message:'先下载语音包，下载完成再试听。',percent:0},foreign:{state:'unknown',message:'外语模型需要先确认使用许可。',percent:0}}, checking=new Set();
    function builtinPackFor(container){return container===catalog?mode.value!=='local':mode.value==='builtin';}
    function packVisible(){return !document.hidden&&!panel?.inert&&((details.classList.contains('active')&&builtinPackFor(details))||(catalog?.classList.contains('active')&&builtinPackFor(catalog)));}
    function showPack(state,message,percent,which){which=which||selectedPack;var x=packStates[which];x.state=state;x.message=message;if(Number.isFinite(percent))x.percent=percent;drawPackRows();}
    function drawPackRows(){var x=packStates[selectedPack];packRows.forEach(r=>{r.row.hidden=!builtinPackFor(r.container);r.select.value=selectedPack;r.hint.textContent=selectedPack==='foreign'?'约138 MiB · 需同意许可':'约130 MiB · Wi-Fi 建议';r.text.textContent=x.message;r.progress.hidden=x.state!=='pending';r.progress.value=x.percent;r.button.textContent=x.state==='pending'?'暂停下载':x.state==='installed'?'检查已下载语音包':selectedPack==='foreign'&&!pack?.licenseAccepted()?'查看并同意许可':'下载语音包';r.button.disabled=x.state==='unsupported';});licenseRows.forEach(r=>{r.row.hidden=!builtinPackFor(r.container)||selectedPack!=='foreign';r.state.textContent=pack?.licenseAccepted()?'已确认 · 查看':'待确认 · 查看';r.button.hidden=!!pack?.licenseAccepted();r.button.disabled=!!pack?.licenseAccepted();if(r.row.hidden)r.row.open=false;});}
    // The catalog overlays an active details page. Resolve consent in the initiating page only.
    function revealLicense(container){
      var footer=licenseRows.find(r=>r.container===container)?.row;
      if(!footer||footer.hidden||!container.classList.contains('active')||container.getAttribute('aria-hidden')==='true')return;
      footer.open=true;
      footer.scrollIntoView({block:'start'});
    }
    function choosePack(which){if(!packRows?.length)return;which=which==='foreign'?'foreign':'chinese';if(selectedPack!==which){if(pack?.isPreparing())pack.stop();selectedPack=which;drawPackRows();}refreshPack();}
    function packEvent(which,state,msg,info){
      if(state==='pending')showPack('pending',msg,info?.percent,which);
      else if(state==='installed'){downloadPack=null;showPack('installed',msg,100,which);}
      else if(state==='cancelled'){downloadPack=null;showPack('cancelled',msg,packStates[which].percent,which);}
      else if(state==='error'){downloadPack=null;showPack('error',msg,packStates[which].percent,which);}
    }
    function packClick(event,container){
      if(!event.isTrusted||!pack||!packVisible())return;
      var which=selectedPack;
      if(which==='foreign'&&!pack.licenseAccepted()){revealLicense(container);showPack('partial','请先阅读并同意页面底部的外语模型许可。',0,which);return;}
      if(pack.isPreparing()){pack.stop();return;}
      if(packStates[which].state==='pending'&&(service.isActive(anchor)||service.isActive(catalog))){service.stop();showPack('cancelled','下载已暂停，下次可继续。',packStates[which].percent,which);return;}
      service.stop();downloadPack=which;showPack('pending','正在检查和下载语音包…',0,which);
      pack.prepare({pack:which,onState:(s,m,i)=>packEvent(which,s,m,i),isCurrent:()=>packVisible()&&selectedPack===which});
    }
    function addPackRow(container){
      if(!container||!pack)return;
      var row=document.createElement('section');row.className='bind-item voice-pack-download';row.hidden=true;
      var head=document.createElement('div');head.className='bind-item-head';var title=document.createElement('strong'),hint=document.createElement('span');title.textContent='内置免费语音包';head.append(title,hint);
      var select=document.createElement('select');select.setAttribute('aria-label','语音包');select.setAttribute('data-pack-select','');select.add(new Option('普通话 · 12 款声线','chinese'));select.add(new Option('日语 / 韩语 / 英语 · 10 种声线','foreign'));select.addEventListener('change',()=>choosePack(select.value));
      var progress=document.createElement('progress');progress.max=100;progress.value=0;progress.hidden=true;progress.setAttribute('aria-label','语音包下载进度');progress.style.cssText='width:100%;height:8px;accent-color:#747474;margin:8px 0;';
      var text=document.createElement('p');text.className='subnote';text.setAttribute('role','status');text.setAttribute('aria-live','polite');text.style.cssText='padding:8px 0 3px;line-height:1.5;';
      var actions=document.createElement('div');actions.className='bind-actions';var button=document.createElement('button');button.type='button';button.setAttribute('data-pack-download','');button.style.cssText='min-height:44px;min-width:120px;background:#333;color:#fff;border-radius:8px;padding:8px 12px;';button.addEventListener('click',event=>packClick(event,container));actions.append(button);
      row.append(head,select,progress,text,actions);container.querySelector('.subnote')?.after(row);packRows.push({row,text,progress,button,select,hint,container});
      var footer=document.createElement('details');footer.className='bind-item';footer.setAttribute('data-foreign-license','');footer.hidden=true;footer.style.cssText='padding-top:12px;padding-bottom:12px;';var summary=document.createElement('summary');summary.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:38px;cursor:pointer;list-style:none;font:13px var(--serif);color:var(--muted);';var heading=document.createElement('span');heading.textContent='模型来源与许可';var licenseState=document.createElement('span');licenseState.style.cssText='font:10px var(--mono);color:var(--muted);white-space:nowrap;';licenseState.setAttribute('data-foreign-license-state','');summary.append(heading,licenseState);var intro=document.createElement('p');intro.className='subnote';intro.textContent='Supertone / Supertonic 3（OpenRAIL-M）。免费本机 AI 合成，非真人录音，不使用克隆或付费接口。模型与衍生内容仅限合法用途。根据许可，禁止伤害或利用未成年人、故意传播有害虚假信息、侵害个人信息、诽谤骚扰、未经同意冒充真人、歧视及利用脆弱性造成伤害、影响法律权利的自动化决策、医疗建议或结果解读、为司法管理、执法、移民或庇护程序生成或传播信息；必须明确标注 AI 生成内容，并遵守完整许可中的全部条款。';
      var link=document.createElement('a');link.href='/shared/foreign-voice-pack/LICENSE-MODEL.txt';link.target='_blank';link.rel='noopener';link.textContent='查看完整模型许可（OpenRAIL-M）';link.style.cssText='display:block;padding:9px 0;font:12px var(--serif);color:var(--accent);text-decoration:underline;';
      var source=document.createElement('a');source.href='https://huggingface.co/Supertone/supertonic-3';source.target='_blank';source.rel='noopener';source.textContent='官方模型来源';source.style.cssText='display:block;padding:8px 0;font:12px var(--serif);color:var(--accent);text-decoration:underline;';
      var consent=document.createElement('button');consent.type='button';consent.setAttribute('data-foreign-accept','');consent.textContent='[ 阅读并确认许可 ]';consent.style.cssText='min-height:44px;background:transparent;border:0;padding:8px 0;color:var(--accent);font:13px var(--serif);';
      consent.addEventListener('click',async e=>{if(!e.isTrusted||!pack)return;consent.disabled=true;consent.textContent='正在保存许可确认…';var ok=await pack.acceptLicense();consent.disabled=false;if(ok){licenseRows.forEach(r=>r.row.open=false);showPack('unknown','已同意许可，请选择下载外语语音包。',0,'foreign');drawPackRows();refreshPack();}else{consent.textContent='保存失败，点击重试';}});
      footer.append(summary,intro,link,source,consent);container.append(footer);licenseRows.push({row:footer,button:consent,state:licenseState,container});
    }
    addPackRow(details);addPackRow(catalog);drawPackRows();
    // One unsaved text draft shared by both audition screens. The user can
    // hear exactly what they type; it is never sent away or persisted.
    var auditionText='', auditionFields=[];
    function addAuditionText(container,placement){
      if(!container)return;var row=document.createElement('div');row.className='credential voice-audition-text';row.style.cssText='margin:10px 0 6px;';
      var title=document.createElement('label');title.textContent='试听文字';var input=document.createElement('textarea');input.rows=2;input.maxLength=120;input.spellcheck=false;input.setAttribute('aria-label','试听文字');input.setAttribute('data-audition-text','');input.placeholder='输入要朗读的文字，例如：你好';input.style.cssText='width:100%;min-height:66px;box-sizing:border-box;padding:8px 4px;border:0;border-bottom:1px solid #d6dddd;background:transparent;resize:vertical;color:var(--ink);font:14px/1.5 var(--serif);';
      input.addEventListener('input',()=>{auditionText=input.value;auditionFields.forEach(el=>{if(el!==input)el.value=auditionText;});});row.append(title,input);auditionFields.push(input);
      placement?.before(row);
    }
    addAuditionText(details,details.querySelector('.voice-feature .bind-actions'));
    addAuditionText(catalog,catalog?.querySelector('#speechCatalogList'));

    function refreshPack(){
      if(!packRows?.length)return;drawPackRows();if(!packVisible()){if(pack?.isPreparing())pack.stop();return;}
      var which=selectedPack,x=packStates[which];if(checking.has(which)||x.state==='pending'||x.state==='installed'||x.state==='partial'||x.state==='error'||x.state==='cancelled'||x.state==='unsupported')return;
      checking.add(which);showPack('checking','正在检查本机语音包…',0,which);
      (async()=>{try{
        if(which==='foreign'&&!(await pack.licenseStatus())){showPack('partial','请先同意页面底部的外语模型许可。',0,which);return;}
        pack.checkPack(which,v=>{checking.delete(which);if(packStates[which].state!=='checking')return;if(v.installed)showPack('installed',which==='foreign'?'外语资源已缓存 · 首次播放仍需校验并初始化本机引擎。':'12 款普通话资源已缓存 · 首次播放仍需校验并初始化本机引擎。',100,which);else if(v.unsupported)showPack('unsupported','此设备暂不支持内置语音。',0,which);else showPack('partial',v.chunks?'已缓存 '+v.chunks+' 个模型分块，点下载继续。':'先点下载语音包，下载完成再试听。',0,which);});
      }finally{if(packStates[which].state!=='checking')checking.delete(which);}})();
    }
    function mirrorPack(state,message,which){
      which=which||selectedPack;var current=packStates[which],m=String(message||'').match(/正在(?:检查与下载语音包|检查语音包|读取校验本机语音资源|下载缺失的语音资源) (\d+)%/);
      if(m&&current.state!=='installed')showPack('pending',message,Number(m[1]),which);
      else if(state==='playing'&&current.state==='installed')showPack('installed','资源已下载，当前声线已播放。',100,which);
      else if(state==='playing'&&current.state==='pending')showPack(which==='foreign'?'installed':'partial',which==='foreign'?'外语资源已下载，当前声线已播放。':'当前声线已播放；可点下载校验完整 12 款声线。',100,which);
      else if(state==='error'&&(current.state==='pending'||(current.state==='installed'&&/校验失败|下载失败/.test(message||''))))showPack('error',message||'下载或播放失败，请重试。',current.percent,which);
      else if(state==='idle'&&current.state==='pending'&&!pack?.isPreparing())showPack('partial','试听已停止，已校验的分块会保留。',current.percent,which);
    }
    var favoritesKey='mao_local_role_speech_favorites_v1', recentKey='mao_local_role_speech_recent_v1';
    function savedVoices(key){var v=getJSON(key,[]);return Array.isArray(v)?v:[];}
    function rememberVoice(key,v){return setItem(key,JSON.stringify([service.identity(v)].concat(savedVoices(key).filter(x=>!service.matches(v,x))).slice(0,40)));}
    function languageLabel(lang){
      try {return new Intl.DisplayNames(['zh-CN'],{type:'language'}).of(lang)||lang;} catch (_) {return lang||'未标记语言';}
    }
    function catalogButton(label,action){
      var b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',action);return b;
    }
    function showCatalog(){
      if(!catalog.classList.contains('active'))return;
      var sourceMode=mode.value==='local'?'local':'builtin';
      var available=service.voices(sourceMode), selected=group.value, tags=[...new Set(available.map(v=>v.lang).filter(Boolean))];
      Array.from(group.options).filter(o=>o.value.startsWith('lang:')).forEach(o=>o.remove());
      tags.sort().forEach(lang=>group.add(new Option(languageLabel(lang),'lang:'+lang)));
      group.value=[...group.options].some(o=>o.value===selected)?selected:'';
      var term=query.value.trim().toLocaleLowerCase(), pinned=savedVoices(favoritesKey), recent=savedVoices(recentKey);
      var selectedVoice=list[Number(voice.value)-1];
      var identity=selectedVoice?service.identity(selectedVoice):service.read(role.value).voice;
      var visible=available.filter(v=>{
        var matches=(!term||[v.name,v.lang,languageLabel(v.lang)].join(' ').toLocaleLowerCase().includes(term));
        if(!matches)return false;
        if(group.value==='favorites')return pinned.some(x=>service.matches(v,x));
        if(group.value==='recent')return recent.some(x=>service.matches(v,x));
        if(group.value==='bound')return service.matches(v,identity);
        return !group.value||group.value==='lang:'+v.lang;
      });
      if(group.value==='recent')visible.sort((a,b)=>recent.findIndex(x=>service.matches(a,x))-recent.findIndex(x=>service.matches(b,x)));
      catalogList.replaceChildren();
      visible.forEach(v=>{
        var row=document.createElement('div'),head=document.createElement('div'),name=document.createElement('strong'),lang=document.createElement('span'),actions=document.createElement('div');
        row.className='bind-item';head.className='bind-item-head';actions.className='bind-actions';
        name.textContent=v.name+(v.recommended?' · 推荐':'');lang.textContent=v.lang+' / '+languageLabel(v.lang);head.append(name,lang);
        var marked=pinned.some(x=>service.matches(v,x));
        var favorite=catalogButton(marked?'[ 已收藏 ]':'[ 收藏 ]',()=>{
          var now=savedVoices(favoritesKey);
          var ok=marked?setItem(favoritesKey,JSON.stringify(now.filter(x=>!service.matches(v,x)))):rememberVoice(favoritesKey,v);
          if(ok)showCatalog();else catalogNotice.textContent='暂未保存收藏。';
        });
        favorite.setAttribute('aria-pressed',String(marked));
        var audition=catalogButton('[ 试听 ]',e=>{
          if(!e.isTrusted)return;
          if(pack?.isPreparing()){catalogNotice.textContent='语音包正在下载，完成后再试听。';return;}var voicePack=pack.packFor(v.voiceURI);if(sourceMode==='builtin'){choosePack(voicePack);if(voicePack==='foreign'&&!pack.licenseAccepted()){revealLicense(catalog);catalogNotice.textContent='请先确认外语模型许可。';return;}}
          if(service.isActive(catalog)&&audition.getAttribute('aria-pressed')==='true'){service.stop();return;}
          var cfg={mode:sourceMode,voice:service.identity(v),pitch:field('pitch').value,rate:field('rate').value,volume:field('volume').value,pause:field('pause').value,brightness:field('brightness').value};
          var base=String(v.lang||'').toLowerCase().split('-')[0], samples={zh:sourceMode==='builtin'?'今天辛苦了，早点休息吧。':'你好，这是一条声线试听。',yue:'你好，呢個係聲線試聽。',en:'Hello. This is a voice preview.',ja:'こんにちは。音声サンプルです。',ko:'안녕하세요. 음성 미리 듣기입니다。',fr:'Bonjour. Voici un aperçu de cette voix.',de:'Hallo. So klingt diese Stimme.',es:'Hola. Esta es una muestra de voz.'};
          var reported=false;
          if(!service.speak(role.value,auditionText.trim()||samples[base]||v.name,{anchor:catalog,localPreview:cfg,isCurrent:()=>catalog.classList.contains('active')&&!panel?.inert,onState:(state,message)=>{
            reported=true;var active=state==='playing'||state==='pending';audition.setAttribute('aria-pressed',String(active));audition.textContent=active?'[ 停止 ]':'[ 试听 ]';
            catalogNotice.textContent=message||(active?'正在试听 '+v.name:'');mirrorPack(state,message,voicePack);
            if(state==='playing')rememberVoice(recentKey,v);
          }})&&!reported)catalogNotice.textContent='暂时无法试听，请先选择角色。';
        });
        actions.append(favorite,audition,catalogButton(service.matches(v,identity)?'[ 已选中 ]':'[ 选用 ]',()=>{
          var from=mode.value;mode.value=sourceMode;previousMode=sourceMode;syncTuning();if(sourceMode==='builtin'&&from==='off'&&Number(field('rate').value)===1)applyPreset('natural');list=[];voice.value='0';refreshVoices(true);values();
          var i=list.findIndex(x=>service.matches(x,service.identity(v)));
          if(i<0){catalogNotice.textContent='此声线已不可用。';return;}
          voice.value=String(i+1);if(sourceMode==='builtin')choosePack(pack.packFor(v.voiceURI));catalog.querySelector('[data-back]').click();
          status.textContent='已选用，保存后绑定当前角色。';
        }));
        row.append(head,actions);catalogList.append(row);
      });
      catalogNotice.textContent=visible.length?visible.length+(sourceMode==='builtin'?' 个内置免费声线，按语言选择，首次请点上方下载相应语音包。':' 个本机声线'):(available.length?'没有匹配的声线。':'这台设备未提供本机声线。');
    }
    if(catalog){
      query.addEventListener('input',showCatalog);group.addEventListener('change',()=>{showCatalog();if(group.value.startsWith('lang:'))choosePack(group.value==='lang:zh-CN'?'chinese':'foreign');});
      new MutationObserver(()=>{
        if(catalog.classList.contains('active')){if(service.isActive(anchor))service.stop();catalog.scrollTop=0;showCatalog();refreshPack();}
        else if(service.isActive(catalog))service.stop();refreshPack();
      }).observe(catalog,{attributes:true,attributeFilter:['class']});
    }
    details.querySelector('[data-action="reset"]').addEventListener('click',()=>{
      if(mode.value==='builtin')applyPreset('natural');else{['pitch','rate','volume'].forEach(k=>{field(k).value='1';});values();}status.textContent='已还原参数，保存后生效。';
    });
    function statusUpdate(state,message){
      preview.textContent=state==='pending'||state==='playing'?'[ 停止 ]':'[ 试听 ]';
      status.textContent=message||(state==='pending'?'等待设备开始…':state==='playing'?'正在播放':'');mirrorPack(state,message);
    }
    function syncLifecycle(){
      refreshPack();
      if(document.hidden||panel?.inert||!details.classList.contains('active')){
        if(unsubscribe){unsubscribe();unsubscribe=null;}
        if(!document.hidden){if(panel?.inert)service.stop(true);else if(service.isActive(anchor)||service.isActive(catalog))service.stop();}
        return;
      }
      if(!unsubscribe){refreshRoles();readRole();unsubscribe=service.listen(()=>{refreshVoices();if(catalog)showCatalog();});}
    }
    function disconnect(){if(unsubscribe){unsubscribe();unsubscribe=null;}}
    new MutationObserver(syncLifecycle).observe(details,{attributes:true,attributeFilter:['class']});
    document.addEventListener('visibilitychange',syncLifecycle);
    global.addEventListener('pagehide',disconnect);
    global.addEventListener('pageshow',syncLifecycle);
    if(panel)new MutationObserver(syncLifecycle).observe(panel,{attributes:true,attributeFilter:['inert']});
    voice.addEventListener('change',()=>{var v=list[Number(voice.value)-1];if(v&&mode.value==='builtin')choosePack(pack.packFor(v.voiceURI));});
    role.addEventListener('change',()=>{if(service.isActive(anchor))service.stop();readRole();status.textContent='';});
    mode.addEventListener('change',()=>{
      if(mode.value!=='builtin')service.stop(true);else if(service.isActive(anchor))service.stop();var from=previousMode;previousMode=mode.value;syncTuning();
      if(mode.value==='builtin'&&from==='off'&&Number(field('rate').value)===1)applyPreset('natural');
      list=[];voice.value='0';storedVoice=null;refreshVoices();
      if(mode.value==='builtin'){var recommended=list.findIndex(v=>v.recommended);if(recommended>=0){voice.value=String(recommended+1);choosePack('chinese');}}
      values();status.textContent=mode.value==='builtin'?'先点上方下载语音包，试听后保存声线。':'';
    });
    tuningKeys.forEach(k=>field(k).addEventListener('input',values));
    details.querySelector('[data-action="save"]').addEventListener('click',()=>{
      if(!role.value){status.textContent='尚无可设置的角色。';return;}
      var selected=list[Number(voice.value)-1];
      if((mode.value==='local'||mode.value==='builtin')&&!selected){status.textContent='请先选择声线。';return;}
      if(mode.value==='builtin'&&pack.packFor(selected.voiceURI)==='foreign'&&!pack.licenseAccepted()){revealLicense(details);status.textContent='请先确认外语模型许可。';return;}
      var saved=service.save(role.value,{mode:mode.value,voice:selected?service.identity(selected):storedVoice,
        pitch:field('pitch').value,rate:field('rate').value,volume:field('volume').value,pause:field('pause').value,brightness:field('brightness').value,background:field('background').getAttribute('aria-pressed')==='true'});
      status.textContent=saved?'已保存':'未能保存，请稍后重试。';
    });
    preview.addEventListener('click',event=>{
      if(!event.isTrusted)return;
      if(pack?.isPreparing()){status.textContent='语音包正在下载，完成后再试听。';return;}
      if(service.isActive(anchor)){service.stop();return;}
      var selected=list[Number(voice.value)-1];
      var previewOptions={anchor,onState:statusUpdate,isCurrent:()=>details.classList.contains('active')&&!panel?.inert};
      if(mode.value==='builtin'){if(!selected){status.textContent='请先选择内置声线。';return;}choosePack(pack.packFor(selected.voiceURI));if(selectedPack==='foreign'&&!pack.licenseAccepted()){revealLicense(details);status.textContent='请先确认外语模型许可。';return;}}
      var draft={mode:mode.value,voice:selected?service.identity(selected):null,pitch:field('pitch').value,rate:field('rate').value,volume:field('volume').value,pause:field('pause').value,brightness:field('brightness').value,background:field('background').getAttribute('aria-pressed')==='true'};
      if(!service.audition(role.value,auditionText.trim()||(mode.value==='builtin'?({'ja-JP':'こんにちは。','ko-KR':'안녕하세요.','en-US':'Hello there.'}[selected?.lang]||'今天辛苦了，早点休息吧。'):'这是一条角色声音试听。'),draft,previewOptions)&&!status.textContent)
        status.textContent='暂时无法播放。';
    });
  }
  function bindVoice(root, controls) {
    var cfg = ttsConfig(), state = controls.state;
    state.credentialsSaved = !!cfg.apiKey;
    state.enabled = cfg.enabled === true;
    state.model = cfg.model || state.model;
    state.region = cfg.version || state.region;
    root.querySelectorAll('.model-pick').forEach(function (pick) {
      pick.addEventListener('click', function () {
        var status = root.getElementById('modelStatus');
        if (status) status.textContent = ttsModelName(pick.dataset.model).toUpperCase();
      });
    });
    root.getElementById('powerToggle').setAttribute('aria-pressed',String(state.enabled));
    root.getElementById('soundMark').classList.toggle('active',state.enabled);
    var list = root.getElementById('bindingsList'), template = list.querySelector('.bind-item');
    var roles = rolesOf(), selected = activeRoleId();
    var inputs = new Map();
    function add(role) {
      var id = String(role.id), item = template.cloneNode(true);
      item.querySelector('strong').textContent = role.name || role.nickname || id;
      item.querySelector('span').textContent = id === selected ? 'VOICE ID / CURRENT' : 'VOICE ID';
      var field = item.querySelector('input');
      field.dataset.role = id;
      field.value = getItem('chat_voice_id_' + id) || '';
      field.addEventListener('focus',function () { selected = id; });
      inputs.set(id,field);
      list.appendChild(item);
    }
    list.replaceChildren();
    roles.filter(function (r) { return String(r.id) === selected || getItem('chat_voice_id_' + r.id); }).forEach(add);
    function summary() {
      var count = Array.from(inputs.values()).filter(function (el) { return el.value.trim(); }).length;
      root.getElementById('bindingSummary').textContent = count ? '已绑定 ' + count + ' 个角色' : '尚未绑定角色音色';
      root.getElementById('bindingStatus').textContent = count ? 'BOUND' : 'OPTIONAL';
    }
    summary();
    root.addEventListener('click',function (event) {
      var btn = event.target.closest('button');
      if (!btn || !['addCharacter','saveBindings','saveService','saveAll','previewButton'].includes(btn.id)) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      if (btn.id === 'addCharacter') {
        var remaining = roles.filter(function (r) { return !inputs.has(String(r.id)); });
        if (!remaining.length) return toast(root,roles.length ? '已列出全部角色' : '暂无可绑定角色');
        remaining.forEach(add);
        return;
      }
      if (btn.id === 'saveBindings') {
        var ids = rolesOf().map(function (r) { return String(r.id); });
        var entries = Array.from(inputs,function (pair) { return ['chat_voice_id_' + pair[0],pair[1].value.trim() || null]; });
        if (!entries.length || Array.from(inputs.keys()).some(function (id) { return !ids.includes(id); }) || !writeSelection(entries)) return toast(root,'角色绑定未保存');
        summary(); controls.closePage('bindingsPage'); toast(root,'角色音色已保存'); return;
      }
      if (btn.id === 'previewButton') {
        var text = inputValue(root,'previewText').trim();
        if (!text || !global.MaomaoTTS) return toast(root,text ? '语音服务不可用' : '请输入试听文字');
        if (!global.MaomaoTTS.isConfigured(selected)) return toast(root,'请先保存 MiniMax API Key 并开启语音合成');
        global.MaoRoleSpeech?.stop(true);
        btn.disabled = true;
        var shown = false;
        function previewFailed(error) {
          if (shown || error?.code==='ABORTED' || error?.name==='AbortError') return;
          shown = true;
          toast(root,'试听失败：' + (error && error.message || '请检查服务配置与网络'));
        }
        global.MaomaoTTS.speak(text, { roleId: selected, onState: function (status, detail) {
          if (status === 'error') previewFailed(detail);
          else if (status === 'playing') toast(root,'正在播放试听');
        }}).catch(previewFailed).finally(function () { btn.disabled = false; });
        return;
      }
      if (btn.id === 'saveService' && !inputValue(root,'apiKey').trim()) return toast(root,'请填写 API Key');
      if (!sync03(root)) return;
      state.credentialsSaved = !!ttsConfig().apiKey;
      if (btn.id === 'saveService') {
        controls.closePage('servicePage');
        root.getElementById('serviceStatus').textContent = 'CONFIGURED';
        root.getElementById('serviceStatus').classList.add('ready');
        var action = root.getElementById('serviceActionText');
        if (action) action.textContent = '管理 API Key 与服务地区';
      }
      toast(root,'语音设置已保存');
    },true);
    root.getElementById('powerToggle').addEventListener('click',function () {
      if (!state.credentialsSaved) return;
      var saved = ttsConfig();
      if (!setJSON('minimax_tts_config',Object.assign({},saved,{enabled:state.enabled}))) {
        state.enabled = saved.enabled === true;
        this.classList.toggle('on',state.enabled);
        this.setAttribute('aria-pressed',String(state.enabled));
        root.getElementById('powerText').textContent = state.enabled ? 'ENABLED' : 'DISABLED';
        root.getElementById('soundMark').classList.toggle('active',state.enabled);
        root.getElementById('engineState').textContent = 'SAVE FAILED';
        toast(root,'语音开关未保存');
      }
    });
  }
  function sync03(root) {
    var region = 'cn';
    var active = root.querySelector('.region.active');
    if (active && active.dataset.region) region = active.dataset.region;
    var previous = ttsConfig();
    var model = previous.model || 'speech-01';
    var pick = root.querySelector('.model-pick.selected');
    if (pick && pick.dataset.model && ttsModelName(pick.dataset.model) !== ttsModelName(model)) model = pick.dataset.model;
    var power = root.getElementById('powerToggle');
    var enabled = !!(power && (power.classList.contains('on') || power.getAttribute('aria-pressed') === 'true'));
    var apiKey = inputValue(root, 'apiKey').trim();
    var groupId = inputValue(root, 'groupId').trim();
    var next = Object.assign({}, previous, {
      enabled: enabled, version: region, model: model, groupId: groupId
    });
    if (apiKey) next.apiKey = apiKey;
    var saved = setJSON('minimax_tts_config',next);
    if (!saved) toast(root,'TTS SETTINGS NOT SAVED · STORAGE UNAVAILABLE');
    return saved;
  }

  /* ---------------- 09 对话体验（语言 / 音效 / 记忆条数 / 振动 / 语音总开关） ---------------- */

  var EXP_KEY = 'chat_experience_settings';
  // active API profile is the canonical place for the global memory count;
  // api_settings is only the chat-side mirror and can be overwritten by 02.
  var experienceVersionTokens = new WeakMap();
  function captureExperienceVersion() { var token = {}; experienceVersionTokens.set(token,profileIdentity());return token; }
  function readExperience09() {
    var own = getJSON(EXP_KEY, null);
    if (!own || typeof own !== 'object' || Array.isArray(own)) own = {};
    var language = getItem('chat_reply_language');
    if (language) own.language = language;
    var sounds = getJSON('sound_settings', null);
    if (sounds && typeof sounds === 'object') own.sounds = Object.assign({}, own.sounds || {}, sounds);
    var api = currentApiMirror();
    // Memory length belongs to the selected profile. A profile without an
    // override uses the default, not the previous profile's cached setting.
    if (api && api.memoryCount != null) own.memory = num(api.memoryCount,20);
    else if (getItem('api_profiles_v1') !== null) own.memory = 20;
    var haptics = getItem('maomao_haptics_enabled_v1');
    if (haptics === '0' || haptics === '1') own.haptics = haptics === '1';
    var tts = ttsConfig();
    if (typeof tts.enabled === 'boolean') own.tts = tts.enabled;
    var longPress = getItem('chat_longpress_mode');
    if (longPress) own.longPress = longPress;
    var stream = getItem('chat_stream_enabled');
    if (stream === '0' || stream === '1') own.stream = stream === '1';
    return own;
  }
  function commitExperience09(before, draft, profileVersion) {
    var latest = readExperience09(), pairs = [];
    var original = getJSON(EXP_KEY,null);
    if (getItem(EXP_KEY) !== null && (!original || typeof original !== 'object' || Array.isArray(original))) return '偏好数据异常，已保留原记录';
    var changed = function (key) { return JSON.stringify(before[key]) !== JSON.stringify(draft[key]); };
    var fields = ['language','stream','memory','tts','haptics','hapticStrength','hapticTriggers','longPress','longActions','sounds'];
    fields.forEach(function (key) {
      if (!changed(key)) return;
      if (['sounds','hapticTriggers','longActions'].includes(key)) {
        var dest = Object.assign({},latest[key] || {});
        Object.keys(draft[key] || {}).forEach(function (k) {
          if (JSON.stringify((before[key] || {})[k]) !== JSON.stringify(draft[key][k])) dest[k] = draft[key][k];
        });
        latest[key] = dest;
      } else latest[key] = draft[key];
    });
    if (!fields.some(changed)) return '';
    if (changed('memory')) {
      if (experienceVersionTokens.get(profileVersion) !== profileIdentity()) return 'API 预设已变化，请重新调整记忆条数';
      var state = apiSelectionState(), memory = Number(draft.memory);
      if (!Number.isInteger(memory) || memory < 5 || memory > 80) return '记忆条数超出范围';
      if (state.raw !== null && state.blocked || !state.mirrorValid) return 'API 预设待确认，请先选择正确预设';
      if (state.active) {
        var active = Object.assign({},state.active,{memoryCount:memory});
        var rows = state.rows.map(function(r){return String(r.id)===state.activeId?active:r;});
        pairs.push(['api_profiles_v1',JSON.stringify(rows)],['api_settings',JSON.stringify(active)]);
      } else {
        pairs.push(['api_settings',JSON.stringify(Object.assign({},state.mirror,{memoryCount:memory}))]);
      }
    }
    if (changed('language')) pairs.push(['chat_reply_language',String(latest.language)]);
    if (changed('sounds')) pairs.push(['sound_settings',JSON.stringify(latest.sounds)]);
    if (changed('haptics')) pairs.push(['maomao_haptics_enabled_v1',latest.haptics?'1':'0']);
    if (changed('tts')) pairs.push(['minimax_tts_config',JSON.stringify(Object.assign({},ttsConfig(),{enabled:latest.tts}))]);
    if (changed('longPress') && /^(menu|translate|copy|quote)$/.test(latest.longPress)) pairs.push(['chat_longpress_mode',latest.longPress]);
    if (changed('stream')) pairs.push(['chat_stream_enabled',latest.stream?'1':'0']);
    pairs.push([EXP_KEY,JSON.stringify(latest)]);
    return writeSelection(pairs)?'':'设置未保存，请检查本机存储';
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

  /* ---------------- 01 账户安全（真实账号服务：资料 / 设备 / 会话 / 密码 / 退出） ---------------- */

  var ACCOUNT = { me: null, security: null, error: '', loaded: false, deviceIds: {}, sessionIds: {} };

  function apiRequest(path, method, body) {
    var init = {
      method: method || 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { accept: 'application/json' }
    };
    if (body) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    var controller = typeof global.AbortController === 'function' ? new global.AbortController() : null;
    var timer = null;
    if (controller) {
      init.signal = controller.signal;
      timer = global.setTimeout(function () { try { controller.abort(); } catch (e) {} }, 15000);
    }
    return global.fetch(path, init).catch(function (error) {
      if (error && (error.name === 'AbortError' || error.code === 20)) {
        var timeout = new Error('请求超时，请检查网络后重试');
        timeout.code = 'REQUEST_TIMEOUT';
        timeout.status = 0;
        throw timeout;
      }
      if (error && !error.status) {
        error.code = error.code || 'NETWORK_ERROR';
        error.message = '网络连接异常，请稍后重试';
      }
      throw error;
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (payload) {
        var okFlag = payload && payload.ok !== false;
        if (!response.ok || !okFlag) {
          var error = new Error((payload && payload.error && payload.error.message) || '请求失败，请稍后再试');
          error.code = (payload && payload.error && payload.error.code) || 'REQUEST_FAILED';
          error.status = response.status;
          throw error;
        }
        return payload;
      });
    }).finally(function () {
      if (timer) global.clearTimeout(timer);
    });
  }
  function formatStamp(value) {
    var stamp = Number(value);
    if (!Number.isFinite(stamp) || stamp <= 0) return '时间未知';
    try {
      return new Intl.DateTimeFormat('zh-CN', {
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
      }).format(new Date(stamp));
    } catch (e) {
      return new Date(stamp).toLocaleString();
    }
  }
  function maskEmail(value) {
    var text = String(value || '');
    if (!text) return '';
    return text.replace(/^(.{1,2}).*(@.*)$/, '$1***$2');
  }
  // Retain the three signed R3 rows before replacing preview values.
  var rowTemplates = new WeakMap();
  function renderAccountDevices(root) {
    var list = root.getElementById('deviceList');
    if (!list) return;
    if (!rowTemplates.has(list)) rowTemplates.set(list, Array.from(list.children));
    var templates = rowTemplates.get(list);
    var security = ACCOUNT.security || {};
    ACCOUNT.deviceIds = Object.create(null);
    ACCOUNT.sessionIds = Object.create(null);
    list.replaceChildren();
    function append(kind, title, detail, id, state) {
      var row = templates[kind === 'device' ? 1 : kind === 'session' ? 2 : 0].cloneNode(true);
      if (row.id && list.querySelector('#otherSession')) row.removeAttribute('id');
      row.querySelector('.device-name').textContent = title;
      row.querySelector('.device-meta').textContent = detail;
      if (state) {
        row.classList.remove('current');
        row.querySelector('.device-state').textContent = state;
      } else if (kind !== 'current') {
        var button = row.querySelector('.revoke');
        button.dataset.kind = kind;
        button.dataset.accountId = id;
        (kind === 'device' ? ACCOUNT.deviceIds : ACCOUNT.sessionIds)[id] = id;
      }
      list.appendChild(row);
    }
    if (!ACCOUNT.loaded || ACCOUNT.error) {
      var signedOut = ACCOUNT.error === 'SIGNED_OUT';
      append('', '设备与会话', signedOut ? 'NO ACCOUNT SESSION' : 'DEVICE DATA UNAVAILABLE', '',
        !ACCOUNT.loaded ? '[ LOADING ]' : signedOut ? '[ SIGNED OUT ]' : '[ NOT LOADED ]');
      return;
    }
    var sessions = (Array.isArray(security.sessions) ? security.sessions : []).filter(function (item) {
      return item && item.id && !item.revokedAt && !item.expired;
    });
    var current = sessions.find(function (item) {
      return security.currentSessionId ? String(item.id) === String(security.currentSessionId) : item.current === true;
    });
    // The account API identifies this browser session, not a registered device ID.
    if (current) append('current', '当前设备', 'THIS DEVICE · SESSION / LAST ACTIVE ' + formatStamp(current.lastUsedAt || current.createdAt));
    (Array.isArray(security.devices) ? security.devices : []).forEach(function (item) {
      if (!item || !item.id || item.revokedAt) return;
      append('device', item.label || item.platform || '已授权设备',
        String(item.platform || 'DEVICE').toUpperCase() + ' · LAST ACTIVE ' + formatStamp(item.lastSeenAt), String(item.id));
    });
    sessions.forEach(function (item) {
      if (item === current || item.current) return;
      append('session', '其他登录会话', 'SESSION · LAST ACTIVE ' + formatStamp(item.lastUsedAt || item.createdAt), String(item.id));
    });
    if (!list.children.length) append('', '设备与会话', 'NO ACTIVE SESSION', '', '[ NONE ]');
  }
  function renderAccount(root) {
    var me = ACCOUNT.me;
    var identity = root.querySelector('.identity-id');
    if (me) {
      var trigger = root.getElementById('nameTrigger');
      if (trigger) trigger.textContent = String(readProfile().name || me.username || readProfile().nickname || '—');
      if (identity) identity.textContent = 'MAO ID: ' + String(me.id || '—');
      var email = root.getElementById('emailValue');
      if (email) {
        email.textContent = me.qqEmail
          ? maskEmail(me.qqEmail)
          : '未绑定';
      }
      if (email) email.title = me.qqEmailVerified ? '已验证' : '未验证';
      var state = root.querySelector('.profile-state');
      if (state) state.textContent = me.qqEmailVerified ? '[ VERIFIED ]' : '[ SIGNED IN ]';
    } else {
      if (identity) identity.textContent = 'MAO ID: —';
      var signedOutEmail = root.getElementById('emailValue');
      if (signedOutEmail) signedOutEmail.removeAttribute('title');
      if (signedOutEmail) signedOutEmail.textContent = ACCOUNT.error === 'SIGNED_OUT' ? '未登录' : '暂不可用';
      var signedOutState = root.querySelector('.profile-state');
      if (signedOutState) signedOutState.textContent = ACCOUNT.error === 'SIGNED_OUT' ? '[ SIGNED OUT ]' : '[ UNAVAILABLE ]';
    }
    renderAccountDevices(root);
  }
  function hydrate01Account(root) {
    return Promise.allSettled([
      apiRequest('/api/accounts/me'),
      apiRequest('/api/accounts/security')
    ]).then(function (results) {
      var me = results[0], security = results[1];
      ACCOUNT.me = me.value && me.value.account || null;
      ACCOUNT.security = ACCOUNT.me && security.value || null;
      ACCOUNT.loaded = true;
      ACCOUNT.error = me.reason && me.reason.status === 401 ? 'SIGNED_OUT' :
        (!ACCOUNT.security ? 'UNAVAILABLE' : '');
      renderAccount(root);
    });
  }
  function submitPassword(root, form) {
    if (form.dataset.maoBusy === '1') return;
    var oldInput = root.getElementById('oldPassword');
    var newInput = root.getElementById('newPassword');
    var confirmInput = root.getElementById('confirmPassword');
    var errorBox = form.querySelector('.form-error');
    var values = {
      currentPassword: oldInput ? String(oldInput.value || '') : '',
      newPassword: newInput ? String(newInput.value || '') : '',
      confirmPassword: confirmInput ? String(confirmInput.value || '') : ''
    };
    function fail(message) { if (errorBox) errorBox.textContent = message; }
    if (!values.currentPassword) { fail('请输入当前密码。'); return; }
    if (values.newPassword.length < 10 || values.newPassword.length > 128) { fail('新密码长度需要为 10–128 位。'); return; }
    if (values.newPassword !== values.confirmPassword) { fail('两次输入的新密码不一致。'); return; }
    if (errorBox) errorBox.textContent = '';
    form.dataset.maoBusy = '1';
    var submitButton = form.querySelector('button[type="submit"], button:not([type])');
    if (submitButton) submitButton.disabled = true;
    apiRequest('/api/accounts/password/change', 'POST', values).then(function (result) {
      if (!result || !result.changed) { fail('密码未修改。'); return; }
      if (oldInput) oldInput.value = '';
      if (newInput) newInput.value = '';
      if (confirmInput) confirmInput.value = '';
      if (!form.hidden) root.getElementById('glassClose').click();
      toast(root, '密码已更新 · 其他会话已退出');
      return apiRequest('/api/accounts/security').then(function (security) {
        ACCOUNT.security = security || null;
        renderAccountDevices(root);
      });
    }).catch(function (error) {
      fail(error && error.code === 'CURRENT_PASSWORD_INVALID' ? '当前密码不正确。' : error && error.status === 401 ? '当前未登录，无法修改密码。' : String((error && error.message) || '密码修改失败。'));
    }).finally(function () {
      delete form.dataset.maoBusy;
      if (submitButton) submitButton.disabled = false;
    });
  }
  function revokeAccountEntry(root, button) {
    if (button.dataset.maoBusy === '1') return;
    var id = String(button.dataset.accountId || '');
    var kind = button.dataset.kind === 'session' ? 'session' : 'device';
    if (!id) { toast(root, 'NO TARGET SELECTED'); return; }
    var path = kind === 'session'
      ? '/api/accounts/sessions/' + encodeURIComponent(id) + '/revoke'
      : '/api/accounts/devices/' + encodeURIComponent(id) + '/revoke';
    button.dataset.maoBusy = '1';
    button.disabled = true;
    apiRequest(path, 'POST', {}).then(function () {
      toast(root, kind === 'session' ? '会话已撤销' : '设备已撤销');
      return apiRequest('/api/accounts/security').then(function (security) {
        ACCOUNT.security = security || null;
        renderAccountDevices(root);
      });
    }).catch(function (error) {
      toast(root, '撤销失败 · ' + String((error && error.code) || 'REQUEST_FAILED'));
    }).finally(function () {
      delete button.dataset.maoBusy;
      if (button.isConnected) button.disabled = false;
    });
  }
  function logoutAccount(root) {
    var button = root.getElementById('logoutButton');
    if (button && button.dataset.maoBusy === '1') return;
    if (button) { button.dataset.maoBusy = '1'; button.disabled = true; }
    apiRequest('/api/accounts/logout', 'POST', {}).then(function () {
      try { const channel = new BroadcastChannel('mao-session-transition-v1'); channel.postMessage('session-changed'); channel.close(); } catch (_) {}
      toast(root, '已退出登录');
      global.setTimeout(function () { global.location.replace('/account/index.html'); }, 600);
    }).catch(function (error) {
      toast(root, error && error.status === 401 ? '当前未登录' : '退出失败 · ' + String((error && error.code) || 'REQUEST_FAILED'));
      if (button) { delete button.dataset.maoBusy; button.disabled = false; }
    });
  }

  /* ---------------- 04 云端真实链路（MaomaoCloud：推送 / 全局自治 / 配对 / 诊断） ---------------- */

  var CLOUD = { status: null, autonomy: null, ready: false };

  function cloudClient() { return global.MaomaoCloud || null; }
  var cloudControls = new WeakMap();
  function applyPushVisual(root, on) {
    var controls = cloudControls.get(root);
    if (controls && controls.push) return controls.push.set(!!on);
    var push = root.getElementById('pushSwitch');
    if (push) {
      push.classList.toggle('on', !!on);
      push.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var label = root.getElementById('pushState');
    if (label) label.textContent = on ? 'ON' : 'OFF';
  }
  function applyContactVisual(root, on) {
    var controls = cloudControls.get(root);
    if (controls && controls.contact) return controls.contact.set(!!on);
    var contact = root.getElementById('contactSwitch');
    if (!contact) return;
    contact.classList.toggle('on', !!on);
    contact.setAttribute('aria-pressed', on ? 'true' : 'false');
    var label = root.getElementById('contactState');
    if (label) label.textContent = on ? 'ON' : 'OFF';
  }
  // A real account device archive is read only on open/refresh, never polled.
  var cloudDeviceReads = new WeakMap();
  function refreshCloudDevices(root) {
    var page = root.getElementById('devicesPage'), button = root.getElementById('refreshDevices');
    var list = page && page.querySelector('.permission-list');
    if (!list || !button) return;
    var previous = cloudDeviceReads.get(root);
    if (previous && previous.pending) return;
    var template = previous && previous.template || list.firstElementChild.cloneNode(true);
    var request = {pending:true,template:template,owner:autonomyOwner()};
    cloudDeviceReads.set(root,request);
    function visible() {
      var screen = root.host && root.host.closest('.screen');
      return page.classList.contains('active') && !(screen && screen.inert) &&
        cloudDeviceReads.get(root)===request && autonomyStill(request.owner);
    }
    function row(title,detail,status) {
      var item=template.cloneNode(true);
      item.querySelector('strong').textContent=title;
      item.querySelector('small').textContent=detail;
      item.querySelector('.device-status').textContent=status;
      list.appendChild(item);
    }
    list.replaceChildren();
    if(!request.owner){request.pending=false;row('账号状态暂不可用','ACCOUNT / SECURITY','[ RETRY ]');return;}
    row('正在读取','ACCOUNT / SECURITY','[ LOADING ]');
    button.disabled=true;
    apiRequest('/api/accounts/security').then(function (data) {
      if (!visible()) return;
      if(!data||data.ok!==true||!Array.isArray(data.sessions)||!Array.isArray(data.devices))throw Error('DEVICE DATA UNAVAILABLE');
      list.replaceChildren();
      var sessions = data.sessions;
      var current = sessions.find(function (r) {return r && !r.revokedAt && !r.expired &&
        (data.currentSessionId ? String(r.id)===String(data.currentSessionId) : r.current===true);});
      if (current) row('当前浏览器','LAST ACTIVE / '+formatStamp(current.lastUsedAt || current.createdAt),'[ CURRENT ]');
      var devices=Array.isArray(data.devices)?data.devices.filter(function(r){return r&&r.id&&!r.revokedAt;}):[];
      devices.forEach(function(r){row(r.label||r.platform||'已授权设备',String(r.platform||'DEVICE').toUpperCase()+' / '+formatStamp(r.lastSeenAt),'[ AUTHORIZED ]');});
      if (!current && !devices.length) row('暂无已授权设备','ACCOUNT / DEVICE ARCHIVE','[ EMPTY ]');
    }).catch(function(error){
      if(!visible())return;
      list.replaceChildren();row(error.status===401?'请先登录':'设备列表暂不可用','ACCOUNT / SECURITY','[ RETRY ]');
    }).finally(function(){
      request.pending=false;if(cloudDeviceReads.get(root)===request)button.disabled=false;
    });
  }
  function explainLocalAutomationScope(root) {
    var note=root.getElementById('permissionsPage')?.querySelector('.subnote');
    var footer=root.getElementById('permissionsPage')?.querySelector('.sub-save span');
    if(note)note.textContent='仅限制本机自动联系与追问的生成内容。人设或当前会话关闭时暂停自动生成；其他角色的私有档案始终隔离。普通手动聊天不受影响。';
    if(footer)footer.textContent='LOCAL AUTOMATION / ACCESS';
    var cross=root.querySelectorAll('#permissionsPage .permission-item')[4];
    if(cross)cross.querySelector('small').textContent='PRIVATE ARCHIVES / ALWAYS ISOLATED';
    var start=root.getElementById('activeStart'),end=root.getElementById('activeEnd');
    if(start&&end){
      start.title=end.title='仅限本机自动联系和追问；与原静默时段共同生效，跨午夜支持。起止相同不允许。';
      var group=start.closest('.time-grid');var section=group&&group.closest('.row');
      if(section){var label=section.querySelector('.row-name');if(label)label.textContent='本机可联系时段';}
      var hint=section&&section.querySelector('.row-note');
      if(!hint&&group){hint=document.createElement('span');hint.className='row-note';group.after(hint);}
      if(hint)hint.textContent='仅缩小原时段：主动联系09–22时、追问09–23时。手动聊天不变。';
    }
  }

  function bindCloudDeviceArchive(root) {
    var page=root.getElementById('devicesPage'), open=root.getElementById('openDevices'), refresh=root.getElementById('refreshDevices');
    if(!page||!open||!refresh)return;
    var note=page.querySelector('.subnote'), foot=page.querySelector('.sub-save span');
    if(note)note.textContent='这里显示账号真实授权设备与当前浏览器会话。撤销设备请使用 01 账户安全。';
    if(foot)foot.textContent='DEVICE ARCHIVE / ACCOUNT';
    open.addEventListener('click',function(){refreshCloudDevices(root);});
    refresh.addEventListener('click',function(event){event.preventDefault();event.stopImmediatePropagation();refreshCloudDevices(root);},true);
    page.querySelector('[data-close-sub]')?.addEventListener('click',function(){
      var pending=cloudDeviceReads.get(root);
      if(pending) {pending.pending=false;cloudDeviceReads.set(root,{template:pending.template});refresh.disabled=false;}
      // No stale account names stay painted in a subsequently reopened page.
      var list=page.querySelector('.permission-list');if(list)list.replaceChildren();
    });
  }

  var previewEpoch04=new WeakMap(),previewPending04=new WeakSet();
  function bindCloudPreview04(root) {
    var push=root.getElementById('pushSwitch'),row=push?.closest('.row');
    if(!row||root.getElementById('rolePreviewSwitch04'))return;
    row.insertAdjacentHTML('afterend','<div class="row"><div class="row-head"><span class="row-name">云端角色消息预览</span><div class="switch-wrap"><span class="switch-state" id="rolePreviewState04">OFF</span><button class="switch" id="rolePreviewSwitch04" type="button" aria-label="云端角色消息预览" aria-pressed="false" disabled></button></div></div><span class="row-note">开启后锁屏可显示角色名及正文（不附网址）；名称仅保存在本机。</span></div>');
    var button=root.getElementById('rolePreviewSwitch04');
    button.addEventListener('click',async function(){
      var client=cloudClient();if(!client?.setRolePreview)return;
      if(previewPending04.has(root))return;
      previewPending04.add(root);previewEpoch04.set(root,(previewEpoch04.get(root)||0)+1);
      var desired=button.getAttribute('aria-pressed')!=='true';button.disabled=true;
      try{await client.setRolePreview(desired);toast(root,desired?'云端角色消息预览已开启':'云端角色消息预览已关闭');}
      catch(error){toast(root,'预览设置未保存 · '+String(error?.message||'请重试'));}
      previewPending04.delete(root);refreshCloudPreview04(root);
    });
    if(!cloudClient()?.getRolePreview)global.addEventListener('mao:cloud-client-ready',function(){refreshCloudPreview04(root);},{once:true});
    refreshCloudPreview04(root);
  }
  async function refreshCloudPreview04(root) {
    var button=root.getElementById('rolePreviewSwitch04'),label=root.getElementById('rolePreviewState04'),client=cloudClient();
    if(!button||!label||!client?.getRolePreview||previewPending04.has(root))return;
    var epoch=(previewEpoch04.get(root)||0)+1;previewEpoch04.set(root,epoch);
    var state=await client.getRolePreview();if(previewEpoch04.get(root)!==epoch||previewPending04.has(root))return;button.disabled=!state.available;
    button.classList.toggle('on',!!state.enabled);button.setAttribute('aria-pressed',String(!!state.enabled));
    label.textContent=state.enabled?'ON':state.available?'OFF':'—';
  }
  // Existing signed R3 04 page: add a folded per-role consent/status row,
  // not another settings screen. GETs are status-only; opening the fold does
  // not enable a role, subscribe, upload a profile or schedule a model call.
  function installCloudRolePanel04(root) {
    if(!root||root.getElementById('r3CloudRolePanel'))return;
    var contact=root.getElementById('contactSwitch'),anchor=contact&&contact.closest('.row');if(!anchor)return;
    function node(tag,cls,txt){var e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;}
    var panel=node('details','row');panel.id='r3CloudRolePanel';var heading=node('summary','row-head'),title=node('span','row-name','角色云端消息'),mark=node('span','row-action','[ MANAGE ]');heading.style.cssText='list-style:none;cursor:pointer';heading.append(title,mark);panel.append(heading);
    var body=node('div');body.style.cssText='display:grid;gap:10px;padding:10px 0 4px';var role=node('select');role.id='r3CloudRoleSelect';role.setAttribute('aria-label','选择角色');role.style.cssText='width:100%;min-height:40px;background:transparent;border:1px solid #DDD;color:inherit;font:inherit;padding:6px 8px';var actions=node('div');actions.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:8px';var grant=node('button','row-action','[ 开启此角色 ]'),revoke=node('button','row-action','[ 关闭此角色 ]'),open=node('button','row-action','[ 管理简介与问候 ]'),check=node('button','row-action','[ 刷新真实状态 ]'),state=node('p','row-note','展开后读取所选角色的实际云端状态。');grant.id='r3CloudRoleGrant';revoke.id='r3CloudRoleRevoke';open.id='r3CloudRoleInbox';check.id='r3CloudRoleRefresh';state.id='r3CloudRoleState';state.setAttribute('role','status');state.style.cssText='white-space:normal;overflow-wrap:anywhere;line-height:1.7;min-height:2em';[grant,revoke,open,check].forEach(b=>{b.type='button';b.style.minHeight='44px';actions.append(b);});grant.disabled=revoke.disabled=open.disabled=true;var hint=node('span','row-note','真实 AI 问候需单独授权。安卓安装 MAO 应用（非快捷方式），苹果作为主屏幕 Web App 打开。系统来源由浏览器管理，实际显示以真机为准。');hint.style.whiteSpace='normal';body.append(role,actions,state,hint);panel.append(body);anchor.after(panel);
    var seq=0,saving=false;
    function fill(){var prev=role.value;role.replaceChildren();role.append(new Option('请选择角色',''));rolesOf().forEach(function(x){role.append(new Option(roleLabel(x)||String(x.id),String(x.id)));});if(Array.from(role.options).some(o=>o.value===prev))role.value=prev;open.disabled=!role.value;}
    function current(id,lease,epoch){return panel.open&&panel.isConnected&&!document.hidden&&role.value===id&&seq===epoch&&autonomyStill(lease);}
    async function refresh(){var id=role.value,lease=autonomyOwner(),epoch=++seq,client=cloudClient();grant.disabled=revoke.disabled=true;open.disabled=!id;if(!id){state.textContent='请选择要授权的角色。';return;}if(!lease||!client||typeof client.getCloudRoleStatus!=='function'){state.textContent='请先完成云端设备登录连接。';return;}state.textContent='正在检查实际云端状态…';try{var results=await Promise.all([client.getStatus(),client.getAutonomyReadiness(),client.getCharacterAutonomy(id),client.getCloudRoleStatus(id)]);if(!current(id,lease,epoch))return;var [device,ready,auth,consent]=results;grant.disabled=revoke.disabled=!device?.deviceRegistered||saving;var text=(auth?.enabled?'此角色已授权主动联系。':'此角色未授权。')+(ready.globalAutonomyEnabled?' 全局授权已开启。':' 全局授权尚未开启，请开启上方开关并保存。');if(consent.pendingCloudContact)text+=' 真实问候已排队。';else if(ready.qaPilotUsed)text+=' 单次真实试验已使用，常规自主联系尚未开放。';else if(ready.cloudRoleGenerationConfigured)text+=' 云端模型可测试。';else text+=' 云端生成未启用。';var rows=getJSON('chat_history_'+id,[]),latest=Array.isArray(rows)?rows.slice().reverse().find(x=>x?.source==='cloud_autonomous'&&typeof x.serverMessageId==='string'):null;if(latest){text+=' 本机已有云端消息。';try{var life=await client.getCharacterOutboundLifecycle(id,latest.serverMessageId);if(!current(id,lease,epoch))return;if(life?.localSavedAt)text+=' 服务端已确认入库。';else if(life?.deviceReceivedAt)text+=' 服务端已确认设备接收，入库待核实。';}catch(_){if(!current(id,lease,epoch))return;}}state.textContent=text;}catch(_){if(current(id,lease,epoch))state.textContent='暂未读取云端授权；请确认设备推送连接后刷新。';}}
    async function change(enabled){if(saving)return;var id=role.value,lease=autonomyOwner(),client=cloudClient();if(!id||!lease||!client)return;saving=true;var epoch=++seq;grant.disabled=revoke.disabled=role.disabled=true;state.textContent='正在保存此角色云端授权…';try{var r=await client.setCharacterAutonomy(id,enabled);if(!current(id,lease,epoch))return;if(r?.enabled!==enabled)throw Error('未确认');state.textContent=enabled?'此角色云端授权已确认。':'此角色云端授权已关闭。';}catch(_){if(current(id,lease,epoch))state.textContent='云端未确认保存，原授权以服务端状态为准。';}finally{saving=false;role.disabled=false;if(panel.open&&panel.isConnected)refresh();}}
    fill();role.addEventListener('change',refresh);check.addEventListener('click',refresh);grant.addEventListener('click',()=>change(true));revoke.addEventListener('click',()=>change(false));open.addEventListener('click',()=>{if(role.value&&rolesOf().some(x=>String(x.id)===role.value))global.location.href='../chat/chat/cloud-inbox.html?id='+encodeURIComponent(role.value)+'&from=settings04';});panel.addEventListener('toggle',()=>{mark.textContent=panel.open?'[ CLOSE ]':'[ MANAGE ]';if(panel.open){fill();refresh();}else seq++;});
  }
  function hydrate04Cloud(root) {
    installCloudRolePanel04(root);
    refreshCloudPreview04(root);
    var client = cloudClient();
    if (!client || typeof client.getStatus !== 'function') return;
    client.getStatus().then(function (status) {
      CLOUD.status = status || null;
      CLOUD.ready = true;
      var on = status && status.permission === 'granted' && status.currentBrowserMatched === true;
      applyPushVisual(root, on);
      var route = root.getElementById('routeState');
      if (route) {
        route.textContent = !status || !status.serverReachable
          ? 'CLOUD UNREACHABLE'
          : (on ? 'CLOUD LINKED' : 'CLOUD READY / NOT SUBSCRIBED');
      }
      var hint = root.getElementById('notifyHint');
      if (hint && status) {
        hint.textContent = status.serverReachable
          ? ('SERVER OK · SUBSCRIPTIONS ' + Number(status.subscriptionCount || 0) + (status.vapidConfigured ? ' · VAPID READY' : ' · VAPID MISSING'))
          : 'CLOUD API NOT REACHABLE FROM THIS ORIGIN';
      }
    }).catch(function () {});
    if (typeof client.getGlobalAutonomy === 'function') {
      var readOwner=autonomyOwner(), visualAtStart=autonomyVisualSeq, writeAtStart=autonomySyncSeq;
      client.getGlobalAutonomy().then(function (payload) {
        if(!autonomyStill(readOwner)||visualAtStart!==autonomyVisualSeq||writeAtStart!==autonomySyncSeq)return;
        var enabled = Boolean(payload && payload.enabled === true);
        CLOUD.autonomy = enabled;
        // Explicit local choice wins; only seed the key when this install has
        // never chosen. The old code overwrote a fresh "off" with a stale cloud
        // value on every settings open.
        var own = getJSON('cloud_devices', null);
        var hasLocal = own && typeof own === 'object' && typeof own.contact === 'boolean';
        if (hasLocal) {
          applyContactVisual(root, own.contact !== false);
          return;
        }
        applyContactVisual(root, enabled);
        var next = own && typeof own === 'object'
          ? Object.assign({}, own, { contact: enabled, autonomous: enabled })
          : { contact: enabled, autonomous: enabled };
        setJSON('cloud_devices', next);
      }).catch(function () {
        if(!autonomyStill(readOwner)||visualAtStart!==autonomyVisualSeq||writeAtStart!==autonomySyncSeq)return;
        // Cloud unavailable: keep the documented legacy default (master open).
        // Only fill a missing key; never overwrite a local explicit choice.
        var own = getJSON('cloud_devices', null);
        if (own && typeof own === 'object' && typeof own.contact === 'boolean') return;
        var next = own && typeof own === 'object'
          ? Object.assign({}, own, { contact: true, autonomous: true })
          : { contact: true, autonomous: true };
        setJSON('cloud_devices', next);
        applyContactVisual(root, true);
      });
    }
  }
  function toggleCloudPush(root) {
    var client = cloudClient();
    if (!client || typeof client.enablePush !== 'function') {
      toast(root, 'CLOUD CLIENT UNAVAILABLE');
      return;
    }
    var currentlyOn = CLOUD.status && CLOUD.status.permission === 'granted' && CLOUD.status.currentBrowserMatched === true;
    var action = currentlyOn && typeof client.disablePush === 'function'
      ? client.disablePush()
      : client.enablePush();
    Promise.resolve(action).then(function () {
      return client.getStatus().then(function (status) {
        CLOUD.status = status || null;
        var on = status && status.permission === 'granted' && status.currentBrowserMatched === true;
        applyPushVisual(root, on);
        toast(root, on ? '云端推送已接通' : '云端推送已关闭');
      });
    }).catch(function (error) {
      applyPushVisual(root, currentlyOn);
      toast(root, '推送未接通 · ' + String((error && (error.message || error.code)) || 'PERMISSION_OR_NETWORK'));
    });
  }
  function runCloudDiagnostics(root) {
    var client = cloudClient();
    var lines = root.querySelectorAll('#diagLines .diag-line span:last-child');
    var state = root.getElementById('diagState');
    if (!client || typeof client.getStatus !== 'function') {
      if (state) state.textContent = 'NO CLIENT';
      return;
    }
    if (state) state.textContent = 'CHECKING';
    client.getStatus().then(function (status) {
      CLOUD.status = status || null;
      var sessionText = status && status.serverReachable ? 'SERVER REACHABLE' : 'SERVER UNREACHABLE';
      var deviceText = status && status.deviceRegistered ? 'DEVICE REGISTERED' : 'NO DEVICE CREDENTIAL';
      var pushText = status && status.currentBrowserMatched === true
        ? 'SUBSCRIBED · ' + Number(status.subscriptionCount || 0)
        : (status && status.permission === 'granted' ? 'PERMISSION ONLY / NOT MATCHED' : 'NOT SUBSCRIBED');
      var taskText = 'AUTONOMY ' + (CLOUD.autonomy ? 'ON' : 'OFF');
      if (lines.length >= 4) {
        lines[0].textContent = sessionText;
        lines[1].textContent = deviceText;
        lines[2].textContent = pushText;
        lines[3].textContent = taskText;
      }
      if (state) state.textContent = status && status.serverReachable ? 'CHECKED' : 'UNREACHABLE';
      if (typeof client.getAutonomyReadiness === 'function' && status && status.deviceRegistered) {
        client.getAutonomyReadiness().then(function (payload) {
          var blockers = payload && Array.isArray(payload.autonomyExecutionBlockers) ? payload.autonomyExecutionBlockers : [];
          if (lines.length >= 4 && blockers.length) lines[3].textContent = 'AUTONOMY ' + (CLOUD.autonomy ? 'ON' : 'OFF') + ' · ' + blockers.length + ' BLOCKER(S)';
        }).catch(function () {});
      }
    }).catch(function () {
      if (state) state.textContent = 'FAILED';
    });
  }
  var pairingRequest = null;
  function requestPairingCode(root) {
    var client = cloudClient(), owner = global.__MAO_ACCOUNT_SCOPE__;
    if (!client || typeof client.createDevicePairingToken !== 'function') {
      toast(root, '配对服务暂不可用');
      return;
    }
    var mask = owner && owner.maskId;
    if (owner && owner.ready === false) { toast(root, '请等待账号验证完成'); return; }
    if (pairingRequest && pairingRequest.owner === owner && pairingRequest.root === root &&
        pairingRequest.mask === mask) {
      toast(root, pairingRequest.issued ? '请使用当前显示的配对码' : '正在生成配对码');
      return;
    }
    if (pairingRequest) pairingRequest.clear();
    var entry = pairingRequest = {owner:owner, root:root, mask:mask, clear:function () { display('', ''); }};
    function current() {
      return pairingRequest === entry && owner === global.__MAO_ACCOUNT_SCOPE__ &&
        (!owner || (owner.ready !== false && owner.maskId === mask));
    }
    function display(code, time) {
      ['', 'Sub'].forEach(function (suffix) {
        var box = root.getElementById('pairBox' + suffix);
        var text = root.getElementById('pairCode' + suffix);
        var clock = root.getElementById('pairTime' + suffix);
        if (box) box.classList.toggle('show', Boolean(time));
        if (text) {
          text.textContent = code;
          text.style.overflowWrap = 'anywhere';
          text.style.minWidth = '0';
          text.style.userSelect = 'all';
        }
        if (clock) clock.textContent = time;
      });
    }
    display('', '');
    return Promise.resolve().then(function () {
      if (current()) return client.createDevicePairingToken();
    }).then(function (payload) {
      if (!current()) return;
      var code = payload && (payload.pairingToken || payload.code || payload.pairingCode || payload.token);
      var expiry = Number(payload && payload.expiresAt);
      if (!expiry && payload) expiry = Date.now() + Number(payload.ttlMs || payload.expiresIn * 1000);
      if (typeof code !== 'string' || !code.trim() || !Number.isFinite(expiry) || expiry <= Date.now()) {
        throw new Error('配对码或有效期无效');
      }
      entry.issued = true;
      function tick() {
        var left = Math.ceil((expiry - Date.now()) / 1000);
        if (!current() || left <= 0) {
          if (pairingRequest === entry) { display('', ''); pairingRequest = null; }
          return;
        }
        display(code, '[ ' + String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0') + ' ]');
        setTimeout(tick, 1000);
      }
      tick();
      toast(root, '配对码已生成，请在倒计时结束前使用');
    }).catch(function (error) {
      if (!current()) return;
      pairingRequest = null;
      toast(root, '配对码未生成 · ' + String((error && error.code) || '请检查设备连接'));
    });
  }
  function disconnectCloud(root) {
    var client = cloudClient();
    if (!client || typeof client.disconnect !== 'function') {
      toast(root, 'CLOUD CLIENT UNAVAILABLE');
      return;
    }
    client.disconnect().then(function () {
      CLOUD.status = null;
      CLOUD.autonomy = null;
      applyPushVisual(root, false);
      var route = root.getElementById('routeState');
      if (route) route.textContent = 'DISCONNECTED';
      toast(root, '云端连接已断开');
    }).catch(function () {
      toast(root, '断开失败 · REQUEST FAILED');
    });
  }
  async function runLocalNotificationTest(root) {
    var client = cloudClient();
    var hint = root.getElementById('notifyHint');
    var button = root.getElementById('testNotify');
    if (!button || button._maoLocalNotifyBusy) return;
    if (!client || typeof client.showLocalTestNotification !== 'function') {
      if (hint) hint.textContent = 'LOCAL CHECK UNAVAILABLE';
      toast(root, '本机通知自检不可用 · 未发送');
      return;
    }
    button._maoLocalNotifyBusy = true;
    button.setAttribute('aria-busy', 'true');
    if (hint) hint.textContent = 'LOCAL CHECK · CHECK DEVICE';
    try {
      var result = await client.showLocalTestNotification();
      if (hint) hint.textContent = result.registered ? 'LOCAL REGISTERED · CHECK DEVICE' : 'LOCAL REQUESTED · CHECK DEVICE';
      toast(root, result.message);
    } catch (error) {
      if (hint) hint.textContent = 'LOCAL CHECK FAILED';
      toast(root, '本机通知自检失败 · ' + String((error && (error.code || error.message)) || 'REQUEST_FAILED'));
    } finally {
      button._maoLocalNotifyBusy = false;
      button.removeAttribute('aria-busy');
    }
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
    // A denied system permission is authoritative, but an explicit user "off"
    // must survive reopening settings. Only seed an unset key.
    if (typeof next.push !== 'boolean') next.push = notificationGranted();
    // Global contact is a master switch, not a mirror of whichever role is
    // active. Defer the legacy default until the cloud read fails, otherwise a
    // freshly seeded `true` would look like an explicit local choice.
    var client = cloudClient();
    if (typeof next.contact !== 'boolean' &&
        (!client || typeof client.getGlobalAutonomy !== 'function')) next.contact = true;
    setJSON('cloud_devices', next);
  }
  function sync04(root) {
    var own = getJSON('cloud_devices', null);
    if (!own || typeof own !== 'object') return;
    // The global switch is a runtime master gate (chat-notifier reads it on
    // every attempt). Never materialise per-role keys here: doing so turned a
    // temporary global pause into a permanent per-role opt-out and made
    // "restore each role's original preference" impossible.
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
  }
  // Serialize explicit saves and coordinate same-account Settings tabs. A
  // response confirms what the server accepted; it never restores stale local intent.
  var autonomySyncSeq = 0, autonomyVisualSeq = 0, autonomyRetryOwner = null;
  var autonomySyncTail = Promise.resolve();
  function autonomyOwner() {
    var scope = global.__MAO_ACCOUNT_SCOPE__;
    var meta = global.document && global.document.querySelector && global.document.querySelector('meta[name="mao-account-id"]');
    var id = scope && String(scope.accountId || '');
    if ((scope || meta) && (!scope || scope.ready !== true || !id || (meta && meta.getAttribute('content') !== id))) return null;
    return {scope:scope, id:id || 'local', device:getItem('cloud_device_v1')};
  }
  function autonomyStill(owner) {
    var now = autonomyOwner();
    return !!(owner && now && now.scope === owner.scope && now.id === owner.id && now.device === owner.device);
  }
  function syncGlobalAutonomy(root) {
    var own = getJSON('cloud_devices', null), owner = autonomyOwner(), client = cloudClient();
    if (!owner || !own || typeof own.contact !== 'boolean' || !client || typeof client.setGlobalAutonomy !== 'function' || typeof client.getStatus !== 'function') return Promise.resolve(false);
    var seq = ++autonomySyncSeq;
    function current(){return seq === autonomySyncSeq && autonomyStill(owner);}
    async function reconcile() {
      if (!current()) return false;
      var status = await client.getStatus();
      if (!current()) return false;
      if (!status || !status.deviceRegistered) throw new Error('DEVICE UNAVAILABLE');
      // Read under the account lock, after the awaited status. Another tab
      // may have written the later explicit choice while this tab was waiting.
      var latest = getJSON('cloud_devices', null);
      if (!latest || typeof latest.contact !== 'boolean') throw new Error('LOCAL CHOICE UNAVAILABLE');
      var desired = latest.contact;
      if (desired && !(global.navigator && global.navigator.locks && typeof global.navigator.locks.request === 'function')) throw new Error('SAFE BROWSER LOCK REQUIRED');
      // Do not skip an OFF because CLOUD.autonomy is a cache: an earlier ON
      // might have committed while its response was still in flight.
      var payload = await client.setGlobalAutonomy(desired);
      if (!autonomyStill(owner)) return false;
      if (!payload || typeof payload.enabled !== 'boolean' || payload.enabled !== desired) throw new Error('SERVER DID NOT CONFIRM');
      CLOUD.autonomy = payload.enabled;
      var currentChoice = getJSON('cloud_devices', null);
      if (current() && currentChoice && currentChoice.contact === desired) {
        autonomyRetryOwner = null;
        // Do not overwrite a later unsaved interaction or rewrite cloud_devices.
        toast(root, desired ? 'GLOBAL AUTONOMY ON' : 'GLOBAL AUTONOMY OFF');
      }
      return true;
    }
    function run() {
      if (!current()) return false;
      var locks = global.navigator && global.navigator.locks;
      if (locks && typeof locks.request === 'function') return locks.request('maomao:global-autonomy-v1:' + owner.id, {mode:'exclusive'}, reconcile);
      // Without a cross-tab lock, disabling is safe; never grant new cloud
      // autonomy from an environment that cannot serialize competing writes.
      return reconcile();
    }
    var task = autonomySyncTail.then(run).catch(function () {
      if (current()) { autonomyRetryOwner = owner; toast(root, 'GLOBAL AUTONOMY NOT UPDATED · RETRY'); }
      return false;
    });
    autonomySyncTail = task;
    return task;
  }
  function bind04(root) {
    var contact = root.getElementById('contactSwitch');
    var dirty = false, choice = null;
    if (contact) contact.addEventListener('click', function(){
      autonomyVisualSeq++;
      dirty = true;
      choice = contact.getAttribute('aria-pressed') === 'true';
    }, false);
    ['saveSettings'].forEach(function (id) {
      var button = root.getElementById(id);
      if (!button || button.dataset.maoAutonomyBound === '1') return;
      button.dataset.maoAutonomyBound = '1';
      button.addEventListener('click', function () {
        var prior = getJSON('cloud_devices', null), changed = dirty, submitted = choice, owner=autonomyOwner(), visual=autonomyVisualSeq;
        setTimeout(function () {
          if(!autonomyStill(owner)||button.dataset.maoSaved!=='1')return;
          if(visual===autonomyVisualSeq){dirty=false;choice=null;}
          var next = getJSON('cloud_devices', null);
          if(!next || typeof next !== 'object')return;
          if (changed && typeof submitted === 'boolean') {
            // Signed save already wrote the user's page state. Verify only the
            // contact fields; never re-save other preferences from an old snapshot.
            if (next.contact !== submitted) { toast(root,'GLOBAL AUTONOMY NOT SAVED'); return; }
            next.autonomous=submitted;
            if (!setJSON('cloud_devices',next)) { toast(root,'GLOBAL AUTONOMY NOT SAVED'); return; }
            syncGlobalAutonomy(root);
          } else {
            // An unrelated save must not resurrect another tab's contact choice.
            if (prior && typeof prior.contact === 'boolean' && next.contact !== prior.contact) {
              next.contact=prior.contact;next.autonomous=prior.contact;
              if (!setJSON('cloud_devices',next)) { toast(root,'GLOBAL AUTONOMY NOT SAVED'); return; }
            }
            if (autonomyStill(autonomyRetryOwner)) syncGlobalAutonomy(root);
          }
        },0);
      }, true);
    });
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
    if (!value || value.length > 2048 || !global.MaoMcpClient || typeof global.MaoMcpClient.validateEndpoint !== 'function') return '';
    try { var result=global.MaoMcpClient.validateEndpoint(value); return typeof result==='string'?result:''; }
    catch (_) { return ''; }
  }
  function mcpRealRows() {
    var bytes=getItem('maomao_mcp_connections_v1');
    if(bytes===null)return {present:false,invalid:false,rows:[]};
    var raw;try{raw=JSON.parse(bytes);}catch(_){return {present:true,invalid:true,rows:[]};}
    if(!Array.isArray(raw)||raw.some(function(row){return !row||typeof row.url!=='string'||!row.url||typeof row.id!=='string'||!/^mcp_[a-z0-9_-]{1,80}$/i.test(row.id);}))return {present:true,invalid:true,rows:[]};
    return {present:true,invalid:false,rows:raw};
  }
  function hydrate08() {
    if(!global.MaoMcpClient||typeof global.MaoMcpClient.validateEndpoint!=='function')return false;
    var store = mcpRealRows();
    if (store.invalid || store.rows.some(function(row){return !validMcpUrl(row.url);})) return false;
    var own = getJSON('external_tools_services', null);
    var list = Array.isArray(own) ? own.slice() : [];
    var ownBytes=getItem('external_tools_services');
    if(ownBytes!==null&&(!Array.isArray(own)||list.some(function(item){return !item||!validMcpUrl(item.url);})))return false;
    if (store.present) {
      var byUrl = {};
      store.rows.forEach(function (row) { byUrl[String(row.url)] = row; });
      // Drop rows that were previously mirrored from the real store but have
      // since been deleted there. Keep only unsynced rows explicitly pending.
      list = list.filter(function (item) {
        return item && item.url && (byUrl[String(item.url)] || item.pending === true);
      });
      store.rows.forEach(function (row) {
        var existing = null;
        for (var i = 0; i < list.length; i++) {
          if (String(list[i].url) === String(row.url)) { existing = list[i]; break; }
        }
        if (existing) {
          existing.id = row.id;
          existing.name = String(row.name || existing.name || 'MCP SERVICE');
          existing.updatedAt = row.updatedAt;
          existing.pending = false;
          return;
        }
        list.push({
          id: row.id,
          name: String(row.name || 'MCP SERVICE'),
          url: row.url,
          auth: 'none',
          authLabel: '由 MCP 服务端校验',
          updatedAt: row.updatedAt,
          pending: false
        });
      });
    }
    return setJSON('external_tools_services', list);
  }
  function sync08(root) {
    if(!global.MaoMcpClient||typeof global.MaoMcpClient.validateEndpoint!=='function')return;
    var store = mcpRealRows();
    if (store.invalid) {
      toast(root, 'MCP SERVICES NOT SAVED · EXISTING STORE UNREADABLE');
      return;
    }
    var own = getJSON('external_tools_services', null);
    if (!Array.isArray(own)) return;
    var existingByUrl = {};
    store.rows.forEach(function (row) { existingByUrl[String(row.url)] = row; });
    var next = [], seen = {}, rejected = 0;
    own.forEach(function (item) {
      if (!item || typeof item.url !== 'string') return;
      var url = validMcpUrl(item.url);
      if (!url) { rejected += 1; return; }
      if (seen[url]) return;
      seen[url] = true;
      var previous = existingByUrl[url];
      var name = String(item.name || 'MCP SERVICE').slice(0, 60) || 'MCP SERVICE';
      next.push({
        id: previous ? previous.id : mcpId(url),
        name: name,
        url: url,
        // Keep the original timestamp when the row is unchanged; otherwise
        // every click on the page would rewrite the whole connection store.
        updatedAt: previous && previous.name === name ? previous.updatedAt : Date.now()
      });
    });
    if(rejected){toast(root,'服务地址含不安全参数或旧配置异常 · 已保留原连接，请修复后再保存');return;}
    if(JSON.stringify(next)===JSON.stringify(store.rows))return;
    if (!setJSON('maomao_mcp_connections_v1', next)) {
      toast(root, 'MCP SERVICES NOT SAVED · STORAGE UNAVAILABLE');
      return;
    }

  }
  var mcpClientPromise = null;
  function ensureMcpClient() {
    if (global.MaoMcpClient) return Promise.resolve(global.MaoMcpClient);
    if (mcpClientPromise) return mcpClientPromise;
    mcpClientPromise = new Promise(function (resolve, reject) {
      try {
        var script = document.createElement('script');
        script.src = new URL('../shared/js/phone/mcp-client.js', document.baseURI).href;
        script.onload = function () {
          if (global.MaoMcpClient) resolve(global.MaoMcpClient);
          else reject(new Error('MCP client unavailable'));
        };
        script.onerror = function () { reject(new Error('MCP client unavailable')); };
        document.head.appendChild(script);
      } catch (e) { reject(e); }
    });
    mcpClientPromise.catch(function(){mcpClientPromise=null;});
    return mcpClientPromise;
  }
  function probe08(rowEl, url) {
    var status = rowEl.querySelector('.row-status');
    if (!status) return;
    // Expanding a row probes immediately; repeated taps used to start parallel
    // initialize/listTools sessions against the same endpoint. Keep only the
    // newest probe allowed to paint UI and disconnect every client in finally.
    var seq = String((Number(rowEl.dataset.probeSeq) || 0) + 1);
    rowEl.dataset.probeSeq = seq;
    function current() { return rowEl.dataset.probeSeq === seq; }
    status.textContent = '连接中…';
    status.setAttribute('data-state', 'checking');
    status.removeAttribute('title');
    ensureMcpClient().then(function (Client) {
      if (!current()) return;
      var client = Client.createClient({ url: url });
      return client.initialize().then(function () {
        return client.listTools();
      }).then(function (tools) {
        if (!current()) return;
        status.textContent = '已连接 · ' + tools.length + ' 工具';
        status.setAttribute('data-state', 'ok');
      }).catch(function (error) {
        if (!current()) return;
        status.textContent = '连接失败';
        status.setAttribute('data-state', 'error');
        status.title = String(error && error.message || '').slice(0, 160);
      }).finally(function () {
        try { client.disconnect(); } catch (e) {}
      });
    }).catch(function () {
      if (!current()) return;
      status.textContent = '客户端不可用';
      status.setAttribute('data-state', 'error');
    });
  }
  function bind08(root) {
    var list = root.getElementById('serviceList');
    if (!list) return;
    list.addEventListener('click', function (event) {
      var target = event.target;
      if (!target || !target.closest) return;
      var head = target.closest('.service-main');
      if (!head) return;
      var row = head.closest('.service-row');
      if (!row || !row.classList.contains('open')) return;
      var id = String(row.getAttribute('data-id') || '');
      var own = getJSON('external_tools_services', null);
      if (!Array.isArray(own)) return;
      var item = null;
      for (var i = 0; i < own.length; i++) {
        if (String(own[i] && own[i].id) === id) { item = own[i]; break; }
      }
      if (!item || !item.url) return;
      var status = row.querySelector('.row-status');
      if (!validMcpUrl(item.url)) { if(status)status.textContent='地址未验证或含敏感参数，未连接'; return; }
      if (item.auth && item.auth !== 'none') {
        if (status) status.textContent = '需在连接管理页授权';
        return;
      }
      probe08(row, String(item.url));
    }, false);
  }

  /* ---------------- 05 外观与显示（字体 / 壁纸 / 桌面图标：接既有真实键） ---------------- */

  var FONT_PRESET_DB = 'maomao-font-presets';
  var ICON_IMAGE_PREFIX = 'home_icon_img_';
  var ICON_PRESET_ACTIVE_KEY = 'home_icon_active_preset_v1';
  // 签收页 12 行只映射桌面真实存在的 app_* 入口；通讯录 / 动态 / 桌面 / 我的 属底部导航，无桌面图标键。
  var ICON_ROW_MAP = {
    '聊天': 'app_chat', '日记': 'app_diary', '资料库': 'app_library', '游戏': 'app_games',
    '音乐': 'app_music', '钱包': 'app_wallet', '世界书': 'app_worldbook', '设置': 'app_settings'
  };
  var WALL_SLOTS = { desktop: 'home_custom_wallpaper', chat: 'beauty_chat_bg_global', app: 'app_page_wallpaper' };
  var WALL_LABELS = { desktop: '桌面壁纸', chat: '聊天背景', app: 'APP 页面底图' };
  // 聊天背景真实契约（chat-beauty.js）：beauty_chat_global_v1.vars.chatBg = 'idb-image:<key>'，
  // 图片本体存 IndexedDB 的 <key>，禁止把 base64 塞进 localStorage。
  var CHAT_BEAUTY_GLOBAL_KEY = 'beauty_chat_global_v1';

  function setGlobalChatBackground(token) {
    var cfg = getJSON(CHAT_BEAUTY_GLOBAL_KEY, null);
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) cfg = { v: 1, updatedAt: 0, vars: {} };
    if (!cfg.vars || typeof cfg.vars !== 'object' || Array.isArray(cfg.vars)) cfg.vars = {};
    if (token) cfg.vars.chatBg = token;
    else delete cfg.vars.chatBg;
    cfg.v = 1;
    cfg.updatedAt = Date.now();
    return setJSON(CHAT_BEAUTY_GLOBAL_KEY, cfg);
  }

  function mediaStore() {
    var store = global.MAOMAOWallpaperStore;
    return store && typeof store.saveByKey === 'function' && typeof store.getByKey === 'function' ? store : null;
  }
  function compressImage(file, maxSide, quality, iconShape) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || '') || iconShape&&(file.size>12*1024*1024||!/^image\/(?:png|webp|jpeg)$/.test(file.type))) { reject(new Error('NOT_IMAGE')); return; }
      var url;
      try { url = URL.createObjectURL(file); } catch (e) { reject(new Error('READ_FAILED')); return; }
      var image = new Image();
      image.onload = function () {
        try { URL.revokeObjectURL(url); } catch (e) {}
        try {
          var width = image.naturalWidth || image.width;
          var height = image.naturalHeight || image.height;
          if (!width || !height || iconShape&&(width>8192||height>8192||width*height>24000000)) throw new Error('INVALID_SIZE');
          // Cover crops use the shorter edge. Downscaling a panorama by its
          // longest edge first can leave only a few dozen pixels for the tile.
          var crop = iconShape && iconShape !== 'original';
          var side = Math.min(width, height);
          var scale = Math.min(1, maxSide / (crop ? side : Math.max(width, height)));
          var canvas = global.document.createElement('canvas');
          canvas.width = Math.max(1, Math.round((crop ? side : width) * scale));
          canvas.height = Math.max(1, Math.round((crop ? side : height) * scale));
          var context = canvas.getContext('2d');
          if (!context) throw new Error('CANVAS_UNAVAILABLE');
          // Only opt-in icons keep alpha; wallpaper and legacy icon modes are untouched.
          if(!iconShape){context.fillStyle='#FFFFFF';context.fillRect(0,0,canvas.width,canvas.height);}
          if (iconShape) context.imageSmoothingQuality = 'high';
          if (crop) {
            context.drawImage(image, (width-side)/2, (height-side)/2, side, side, 0, 0, canvas.width, canvas.height);
          } else context.drawImage(image, 0, 0, canvas.width, canvas.height);
          var mime=iconShape?'image/png':'image/jpeg';
          var dataUrl = canvas.toDataURL(mime, quality);
          if (String(dataUrl).indexOf('data:'+mime+';base64,') !== 0) throw new Error('ENCODE_FAILED');
          resolve(dataUrl);
        } catch (error) { reject(error); }
      };
      image.onerror = function () { try { URL.revokeObjectURL(url); } catch (e) {} reject(new Error('DECODE_FAILED')); };
      image.src = url;
    });
  }
  function fontDbOpen() {
    return new Promise(function (resolve, reject) {
      var request;
      try { request = global.indexedDB.open(FONT_PRESET_DB, 1); } catch (e) { reject(e); return; }
      request.onupgradeneeded = function () {
        var db = request.result;
        if (!db.objectStoreNames.contains('presets')) db.createObjectStore('presets', { keyPath: 'id' });
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error || new Error('IDB_OPEN_FAILED')); };
    });
  }
  function fontDbPut(record) {
    return fontDbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        try {
          var tx = db.transaction('presets', 'readwrite'), store = tx.objectStore('presets');
          store.put(record);
          var verify = store.get(record.id);
          verify.onsuccess = function () {
            var saved = verify.result, valid = saved && saved.id === record.id && saved.binaryStorage === 'bytes-v1' &&
              saved.mimeType === record.mimeType && saved.format === record.format && saved.byteLength === record.byteLength &&
              saved.bytes instanceof ArrayBuffer && saved.bytes.byteLength === record.byteLength;
            if (valid) {
              var before = new Uint8Array(record.bytes), after = new Uint8Array(saved.bytes);
              for (var i = 0; i < before.length; i++) { if (before[i] !== after[i]) { valid = false; break; } }
            }
            if (!valid) try { tx.abort(); } catch (ignore) {}
          };
          tx.oncomplete = function () { try { db.close(); } catch (e) {} resolve(true); };
          tx.onerror = function () { try { db.close(); } catch (e) {} reject(tx.error || new Error('IDB_WRITE_FAILED')); };
          tx.onabort = function () { try { db.close(); } catch (e) {} reject(tx.error || new Error('IDB_WRITE_ABORTED')); };
        } catch (error) { try { db.close(); } catch (e) {} reject(error); }
      });
    });
  }
  // The upload row is rendered again on entry and never retains the native
  // file input across refreshes. Restore its label from the durable account preset.
  function paintSavedFont(root, record) {
    var row = root.getElementById('fontFileName');
    if (row) row.textContent = record ? String(record.fileName || record.name || '已上传') : '尚未上传';
    if (!record) return;
    ['fontPreviewCn', 'fontPreviewEn', 'specimenGlyph'].forEach(function (id) {
      var sample = root.getElementById(id);
      if (sample) sample.style.fontFamily = '"MAOMAOUserFont", serif';
    });
  }
  // Only suspend the five overrides controlled by the font picker. Stored
  // font files, account data, global text size/color and theme presets stay put.
  function bindFontRestore(root) {
    var panel=root.getElementById('fontsPage'), upload=root.getElementById('fontFile');
    if(!panel||!upload||root.getElementById('fontRestoreActive'))return;
    var keys=['active_font_preset_id','custom_font_url','custom_font_family','custom_font_latin','custom_font_weight'];
    var previous='mao_font_last_selection_v1', savedKey=function(){return getItem(previous);};
    var read=function(){return keys.map(getItem);};
    function active(values){return values.some(function(v){return v!==null&&v!=='';});}
    function previousSelection(){
      try{
        var a=JSON.parse(savedKey());
        if(!Array.isArray(a)||a.length!==keys.length||!active(a)||a.some(function(v){return v!==null&&typeof v!=='string';}))return null;
        if(a[0]&&!/^[\w.:-]{1,200}$/.test(a[0]))return null;
        if(a[1]){var u=new URL(a[1],document.baseURI);if(!/^https?:$/.test(u.protocol)||u.username||u.password)return null;}
        if(a[2]&&CN_FONTS.indexOf(a[2])<0||a[3]&&LATIN_FONTS.indexOf(a[3])<0||a[4]&&!/^(300|400|500|600)$/.test(a[4]))return null;
        return a;
      }catch(_){return null;}
    }
    var row=document.createElement('div');row.className='icon-actions';
    var reset=document.createElement('button');reset.type='button';reset.id='fontRestoreActive';reset.textContent='恢复初始字体';
    var resume=document.createElement('button');resume.type='button';resume.id='fontResumePrevious';resume.textContent='用回上次字体';
    row.append(reset,resume);upload.parentNode.insertBefore(row,upload.nextSibling);
    function buttons(){resume.hidden=!previousSelection()||active(read());}
    function refresh(){
      var fr=global.MAOMAOFontRuntime;
      if(fr&&typeof fr.refresh==='function')fr.refresh();
      if(global.MAOMAOAppearanceRuntime)global.MAOMAOAppearanceRuntime.apply();
      ['fontPreviewCn','fontPreviewEn','specimenGlyph'].forEach(function(id){var el=root.getElementById(id);if(el)el.style.removeProperty('font-family');});
      var cn=root.getElementById('fontPreviewCn');if(cn)cn.style.removeProperty('font-weight');
      var weight=root.getElementById('fontWeight');if(weight){weight.value=weight.defaultValue;weight.dispatchEvent(new Event('input',{bubbles:true}));if(cn&&!getItem('custom_font_weight'))cn.style.removeProperty('font-weight');}
      paintSavedFont(root,null);paintFontChoices(root);paintFontWeight(root);hydrateSavedFont(root);buttons();fontLists.get(root)?.();
    }
    function applySelection(values,extras){
      var entries=keys.map(function(k,i){return [k,values[i]];});
      return writeSelection((extras||[]).concat(entries));
    }
    reset.addEventListener('click',function(){
      if(upload.disabled){toast(root,'字体正在保存，请稍候再恢复。');return;}
      var was=read(),empty=keys.map(function(){return null;});
      if(!applySelection(empty,active(was)?[[previous,JSON.stringify(was)]]:[])){toast(root,'未能恢复，原字体设置已保留。');return;}
      refresh();toast(root,'已恢复初始字体，已存字体文件、字号和颜色不变。');
    });
    resume.addEventListener('click',function(){
      var a=previousSelection(),lease=savedKey(),owner=global.__MAO_ACCOUNT_SCOPE__;
      if(upload.disabled||!a||active(read())){buttons();return;}
      function activate(found){
        if(!resume.isConnected||owner!==global.__MAO_ACCOUNT_SCOPE__||savedKey()!==lease||active(read())||upload.disabled)return;
        if(!found){toast(root,'上次字体文件已不可用，当前字体未改动。');return;}
        if(!applySelection(a,[[previous,null]])){toast(root,'未能启用，当前字体未改动。');return;}
        refresh();toast(root,'已重新启用上次字体。');
      }
      if(!a[0]){activate(true);return;}
      // A key-only lookup avoids copying large fonts and does not recreate
      // a preset that the user explicitly deleted in another view.
      fontDbOpen().then(function(db){
        try{var tx=db.transaction('presets','readonly'),request=tx.objectStore('presets').getKey(a[0]);request.onsuccess=function(){activate(request.result===a[0]);};tx.oncomplete=tx.onabort=tx.onerror=function(){db.close();};}
        catch(_){db.close();activate(false);}
      }).catch(function(){activate(false);});
    });
    installFontList(root,panel,upload,row,refresh,keys,previous);
    panel.addEventListener('click',function(e){if(e.target.closest('[data-save-close]'))buttons();});
    buttons();
  }

  // The existing account-scoped preset database is the source of truth. List
  // keys first: after a legacy file's first visit, listing it needs no bytes.
  // Labels are a rebuildable cache only; no font binary enters localStorage.
  var fontLists = new WeakMap(), fontLabelPrefix = 'mao_font_list_label_v1_';
  function presetRequest(method, id) {
    return fontDbOpen().then(function(db) {
      return new Promise(function(resolve,reject) {
        var tx,req,result;
        try {
          tx=db.transaction('presets','readonly');
          var store=tx.objectStore('presets');
          req=id===undefined ? store[method]() : store[method](id);
          req.onsuccess=function(){result=req.result;};
          tx.oncomplete=function(){db.close();resolve(result);};
          tx.onerror=tx.onabort=function(){db.close();reject(new Error('FONT_READ_FAILED'));};
        } catch(e){db.close();reject(e);}
      });
    });
  }
  function installFontList(root,panel,upload,resetRow,refresh,selectionKeys,previous) {
    var list=document.createElement('div'),owner=global.__MAO_ACCOUNT_SCOPE__,epoch=0,busy=false;
    list.id='uploadedFontLibrary';list.setAttribute('aria-label','已上传的字体');
    var summary=root.getElementById('fontFileName'),add=root.getElementById('fontUploadButton');
    if(summary)summary.style.cssText+=';min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    if(add)add.style.flexShrink='0';
    resetRow.parentNode.insertBefore(list,resetRow);
    function current(){return owner===global.__MAO_ACCOUNT_SCOPE__&&owner?.ready!==false&&list.isConnected;}
    function visible(){return current()&&panel.classList.contains('active');}
    function redraw(){
      var ticket=++epoch;
      if(!visible())return;
      list.dataset.state='loading';list.setAttribute('aria-busy','true');
      presetRequest('getAllKeys').then(async function(ids){
        var rows=[];
        for(var id of ids){
          if(ticket!==epoch||!visible())return;
          if(typeof id!=='string'||!id)continue;
          var info=getJSON(fontLabelPrefix+id,null);
          if(!info||typeof info.name!=='string'||!Number.isFinite(info.created)){
            var rec=await presetRequest('get',id);
            if(ticket!==epoch||!visible())return;
            if(!rec||rec.type!=='file')continue;
            info={name:String(rec.fileName||rec.name||'上传字体'),created:Number(rec.createdAt)||0};
            setJSON(fontLabelPrefix+id,info);
          }
          rows.push({id:id,name:info.name,created:info.created});
        }
        if(ticket!==epoch||!visible())return;
        rows.sort(function(a,b){return b.created-a.created||a.name.localeCompare(b.name);});
        var fragment=document.createDocumentFragment(),selected=getItem('active_font_preset_id');
        rows.forEach(function(item){
          var row=document.createElement('div'),pick=document.createElement('button'),close=document.createElement('button');
          row.className='icon-actions';row.dataset.uploadedFont=item.id;
          row.style.padding='0';
          pick.type=close.type='button';pick.dataset.fontSelect=item.id;
          var name=document.createElement('span');name.textContent=item.name;name.style.cssText='min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';pick.appendChild(name);
          pick.setAttribute('aria-pressed',String(item.id===selected));pick.title=item.name;
          pick.style.cssText='display:flex;align-items:center;gap:.5em;flex:1;min-width:0;min-height:44px;text-align:left;font-family:inherit;font-size:calc(12px * var(--mao-ui-text-scale,1));letter-spacing:inherit;color:'+(item.id===selected?'var(--wine)':'var(--ink)');
          if(item.id===selected){var mark=document.createElement('small');mark.textContent='使用中';mark.style.cssText='flex:none;white-space:nowrap;font-size:.8em';pick.appendChild(mark);}
          close.dataset.fontDelete=item.id;close.textContent='×';close.setAttribute('aria-label','删除字体：'+item.name);
          close.style.cssText='flex:none;min-width:44px;min-height:44px;text-align:center;font-size:16px;color:var(--muted)';
          row.append(pick,close);fragment.appendChild(row);
        });
        if(summary&&!selected)summary.textContent=rows.length?'已存 '+rows.length+' 个字体':'尚未上传';
        list.replaceChildren(fragment);list.dataset.state='ready';list.setAttribute('aria-busy','false');
      }).catch(function(){if(ticket===epoch&&visible()){list.dataset.state='error';list.setAttribute('aria-busy','false');toast(root,'字体列表暂时无法读取，已存字体未改动');}});
    }
    function removeFile(id){
      var rt=global.MAOMAOFontRuntime,pending='mao_font_remove_pending_v1';
      return fontDbOpen().then(function(db){return new Promise(function(resolve,reject){
        var tx,record,ownsIntent=false;
        function stop(){db.close();reject(new Error('FONT_DELETE_FAILED'));}
        try{
          tx=db.transaction('presets','readwrite');var store=tx.objectStore('presets'), found=store.get(id);
          found.onsuccess=function(){
            record=found.result;
            if(!current()||!record||record.type!=='file'||!rt?.completeRemoval||getItem(pending)||!setItem(pending,id)){tx.abort();return;}
            ownsIntent=true;try{store.delete(id);}catch(_){tx.abort();}
          };
          tx.onabort=function(){
            if(ownsIntent&&current()&&getItem(pending)===id)removeItem(pending);
            stop(); // Active ID, fallback and last selection have not been touched.
          };
          tx.onerror=function(){/* onabort handles failure */};
          tx.oncomplete=function(){
            // If the original document/account has gone away, its intent lives
            // ONLY in its scoped storage. Its next document checks IDB first;
            // never clear another account's selection from a late callback.
            if(!current()){db.close();resolve();return;}
            if(rt.completeRemoval(id)){
              db.close();removeItem(fontLabelPrefix+id);rt.removeCached(id);refresh();resolve();return;
            }
            // IDB committed but selection storage failed: put the original
            // intact record back on this same scoped DB, without overwriting.
            try{
              var restore=db.transaction('presets','readwrite');restore.objectStore('presets').add(record);
              restore.oncomplete=function(){if(current()&&getItem(pending)===id)removeItem(pending);stop();};
              restore.onabort=stop;restore.onerror=function(){};
            }catch(_){stop();}
          };
        }catch(e){db.close();reject(e);}
      });});
    }
    list.addEventListener('click',function(e){
      var button=e.target.closest('button');if(!button||!current()||busy||upload.disabled)return;
      var del=button.dataset.fontDelete,id=del||button.dataset.fontSelect;if(!id)return;
      busy=true;upload.disabled=true;
      var action=del?removeFile(id):presetRequest('get',id).then(function(rec){
        if(!current()||!rec||rec.type!=='file'||!global.MAOMAOFontRuntime?.recordBlob(rec))throw new Error('FONT_READ_FAILED');
        if(!writeSelection([['active_font_preset_id',id],['custom_font_url',null]]))throw new Error('WRITE_FAILED');
        refresh();
      });
      action.then(function(){if(current())toast(root,del?'已删除这个字体':'已切换字体');},
        function(){if(current())toast(root,'操作未完成，原字体设置已保留');})
        .finally(function(){busy=false;upload.disabled=false;});
    });
    function changed(){if(visible())redraw();}
    new MutationObserver(changed).observe(panel,{attributes:true,attributeFilter:['class']});
    global.addEventListener('focus',changed);
    global.addEventListener('storage',function(e){if(!e.key||/active_font_preset_id|mao_font_list_label_v1_/.test(e.key))changed();});
    fontLists.set(root,redraw);redraw();
  }

  function hydrateSavedFont(root) {
    var id = getItem('active_font_preset_id');
    if (!id || !root.getElementById('fontFileName')) return;
    fontDbOpen().then(function (db) {
      var tx;
      try {
        tx = db.transaction('presets', 'readonly');
        var request = tx.objectStore('presets').get(id);
        request.onsuccess = function () {
          if (getItem('active_font_preset_id') === id) paintSavedFont(root, request.result);
        };
        tx.oncomplete = tx.onabort = tx.onerror = function () { try { db.close(); } catch (e) {} };
      } catch (e) { try { db.close(); } catch (ignore) {} }
    }).catch(function () {});
  }

  var wallPreviewControllers=new WeakMap();
  function wallPanelOpen(root){
    var panel=root.getElementById('wallpaperPage'),host=root.host,screen=host&&host.closest('.screen'),deck=screen&&screen.closest('#deck');
    return !!panel&&panel.classList.contains('active')&&!global.document.hidden&&(!screen||!screen.inert)&&(!deck||deck.classList.contains('active'));
  }
  function wallSlotVisible(root,el){
    if(!wallPanelOpen(root)||!el||!el.isConnected)return false;
    var panel=root.getElementById('wallpaperPage'),a=panel.getBoundingClientRect(),b=el.getBoundingClientRect();
    return b.width>0&&b.height>0&&b.bottom>Math.max(0,a.top)&&b.top<Math.min(global.innerHeight,a.bottom)&&b.right>Math.max(0,a.left)&&b.left<Math.min(global.innerWidth,a.right);
  }
  function bindWallSlotPreviews(root){
    if(wallPreviewControllers.has(root))return;
    var panel=root.getElementById('wallpaperPage'),host=root.host,screen=host&&host.closest('.screen'),deck=screen&&screen.closest('#deck');
    if(!panel||!host||typeof global.MutationObserver!=='function')return;
    var items=new Map(),io=null,frame=0,away=false,running=false;
    var slots=Array.from(panel.querySelectorAll('[data-slot]')).filter(function(el){return !!WALL_SLOTS[el.dataset.slot];});
    function release(el){items.delete(el);var thumb=el.querySelector('.wall-thumb');if(thumb)thumb.removeAttribute('src');}
    function load(el){
      if(!running||!wallSlotVisible(root,el)){release(el);return;}
      if(items.has(el))return;
      var slot=el.dataset.slot,store=mediaStore(),token={};if(!store)return;items.set(el,token);
      store.getByKey(WALL_SLOTS[slot]).then(function(dataUrl){
        if(items.get(el)!==token||!running||!wallSlotVisible(root,el))return;
        if(slot==='chat'){var cfg=getJSON(CHAT_BEAUTY_GLOBAL_KEY,null);if(!cfg||cfg.vars?.chatBg!=='idb-image:'+WALL_SLOTS.chat)dataUrl='';}
        paintWallSlot(root,slot,dataUrl||'','已保存');
      }).catch(function(){});
    }
    function scan(){frame=0;if(running)slots.forEach(load);}
    function queue(){if(running&&!frame)frame=global.requestAnimationFrame(scan);}
    function stop(){running=false;if(io)io.disconnect();io=null;if(frame)global.cancelAnimationFrame(frame);frame=0;
      panel.removeEventListener('scroll',queue);global.removeEventListener('resize',queue);slots.forEach(release);}
    function sync(){
      if(away||!wallPanelOpen(root)){stop();return;}
      if(running)return;running=true;
      if(typeof global.IntersectionObserver==='function'){io=new global.IntersectionObserver(function(entries){entries.forEach(function(e){if(!e.isIntersecting)release(e.target);else load(e.target);});},{root:panel,threshold:0});slots.forEach(function(el){io.observe(el);});}
      else panel.addEventListener('scroll',queue,{passive:true});
      global.addEventListener('resize',queue,{passive:true});queue();
    }
    var routes=new global.MutationObserver(sync);
    routes.observe(panel,{attributes:true,attributeFilter:['class','aria-hidden']});
    if(screen)routes.observe(screen,{attributes:true,attributeFilter:['inert']});
    if(deck)routes.observe(deck,{attributes:true,attributeFilter:['class','inert']});
    global.document.addEventListener('visibilitychange',sync);
    global.addEventListener('pagehide',function(){away=true;stop();routes.disconnect();});
    global.addEventListener('pageshow',function(){away=false;routes.observe(panel,{attributes:true,attributeFilter:['class','aria-hidden']});if(screen)routes.observe(screen,{attributes:true,attributeFilter:['inert']});if(deck)routes.observe(deck,{attributes:true,attributeFilter:['class','inert']});sync();});
    wallPreviewControllers.set(root,{sync:sync,invalidate:function(slot){var el=slots.find(function(el){return el.dataset.slot===slot;});if(el)items.set(el,{});}});sync();
  }
  function paintWallSlot(root, slot, dataUrl, savedLabel) {
    var el = root.querySelector('[data-slot="' + slot + '"]');
    if (!el) return;
    var thumb = el.querySelector('.wall-thumb');
    var name = el.querySelector('.wall-name');
    var clearBtn = el.querySelector('[data-reset-wall]');
    if (dataUrl) {
      if (thumb) { if(!root.host||wallSlotVisible(root,el))thumb.src=dataUrl;else thumb.removeAttribute('src');thumb.hidden=false; }
      if (name) name.textContent = savedLabel || '已保存';
      if (clearBtn) clearBtn.hidden = false;
    } else {
      if (thumb) { thumb.removeAttribute('src'); thumb.hidden = true; }
      if (name) name.textContent = '尚未上传';
      if (clearBtn) clearBtn.hidden = true;
    }
  }
  function paintIconRow(root, label, custom) {
    var row = root.querySelector('[data-icon-item="' + label + '"]');
    if (!row) return;
    var state = row.querySelector('small');
    if (state) state.textContent = custom ? '已自定义' : '当前图标';
  }
  var COLOR_MODES = ['light', 'dark', 'system'];
  var CN_FONTS = ['songti', 'heiti', 'system'];
  var LATIN_FONTS = ['mono', 'serif', 'sans'];
  function paintFontChoices(root) {
    var family = getItem('custom_font_family');
    var latin = getItem('custom_font_latin');
    if (!getItem('active_font_preset_id') && !getItem('custom_font_url')) {
      var cn = root.getElementById('fontPreviewCn'), en = root.getElementById('fontPreviewEn');
      var cnStack = {songti:'"Songti SC",SimSun,serif', heiti:'Arial,sans-serif', system:'system-ui,sans-serif'};
      var latinStack = {mono:'"Courier New",monospace', serif:'Georgia,serif', sans:'Arial,sans-serif'};
      if (cn && CN_FONTS.includes(family)) cn.style.fontFamily = cnStack[family];
      if (en && LATIN_FONTS.includes(latin)) en.style.fontFamily = latinStack[latin];
    }
    var choices = root.querySelectorAll('[data-font]');
    for (var i = 0; i < choices.length; i++) {
      var value = String(choices[i].dataset.font || '');
      var isTarget = (CN_FONTS.indexOf(value) >= 0 && value === family) ||
                     (LATIN_FONTS.indexOf(value) >= 0 && value === latin);
      choices[i].classList.toggle('selected', isTarget);
      var state = choices[i].querySelector('span');
      if (state) state.textContent = isTarget ? 'SELECTED' : 'SELECT';
    }
  }
  function paintFontWeight(root) {
    var weight = getItem('custom_font_weight');
    if (!weight || !/^(300|400|500|600)$/.test(weight)) return;
    var range = root.getElementById('fontWeight');
    if (range) range.value = weight;
    var label = root.getElementById('fontWeightLabel');
    if (label) label.textContent = weight;
    var value = root.getElementById('fontWeightValue');
    if (value) value.textContent = weight === '300' ? 'LIGHT' : weight === '400' ? 'REGULAR' : 'MEDIUM';
    var preview = root.getElementById('fontPreviewCn');
    if (preview) preview.style.fontWeight = weight;
  }
  function paintDesktop(root) {
    var opacity = getItem('home_desktop_opacity');
    if (opacity && /^\d+$/.test(opacity)) {
      var range = root.getElementById('opacityRange');
      if (range) range.value = String(opacity);
      var label = root.getElementById('opacityValue');
      if (label) label.textContent = opacity + '%';
    }
    var density = getItem('home_icon_density');
    if (density === 'compact' || density === 'balanced' || density === 'spacious') {
      var buttons = root.querySelectorAll('[data-density]');
      for (var i = 0; i < buttons.length; i++) {
        buttons[i].classList.toggle('selected', buttons[i].dataset.density === density);
      }
      var value = root.getElementById('densityValue');
      if (value) value.textContent = density === 'compact' ? '紧凑' : density === 'spacious' ? '宽松' : '标准';
    }
  }
  function bindAppearanceScope05(root) {
    var scopePage=root.getElementById('scopePage'),statusPage=root.getElementById('statusPage');
    if(scopePage){
      var scopeKeys=['global','chat','desktop'],key='maomao_color_scope_v1',switches=Array.from(scopePage.querySelectorAll('.scope-switch'));
      var note=scopePage.querySelector('.subnote'),foot=scopePage.querySelector('.subsave span');
      if(note)note.textContent='控制已接入全局配色的页面是否跟随全局颜色模式。关闭该范围则跟随系统配色，保留原有独立主题、字体、壁纸和自定义样式。';
      if(foot)foot.textContent='COLOR SCOPE / GLOBAL';
      var original,dirty=new Set();
      function paint(button,on){
        button.classList.toggle('on',on);button.setAttribute('aria-pressed',String(on));
        button.parentElement.querySelector('.switch-state').textContent=on?'ON':'OFF';
      }
      function readScope(){var raw=getItem(key),v=getJSON(key,null);if(raw!==null&&(!v||typeof v!=='object'||Array.isArray(v)||scopeKeys.some(function(k){return typeof v[k]!=='boolean';})))return null;return v||{global:true,chat:true,desktop:true};}
      function refresh(){
        original=readScope();dirty.clear();
        switches.forEach(function(b,i){b.disabled=!original;paint(b,original?original[scopeKeys[i]]:false);});
        if(!original)toast(root,'配色范围数据异常，原记录保留');
      }
      root.querySelector('[data-open="scopePage"]')?.addEventListener('click',refresh);
      switches.forEach(function(btn,i){btn.addEventListener('click',function(e){e.preventDefault();e.stopImmediatePropagation();if(!original)return;paint(btn,btn.getAttribute('aria-pressed')!=='true');dirty.add(scopeKeys[i]);},true);});
      var save=scopePage.querySelector('[data-save-close]');
      if(save)save.addEventListener('click',function(event){
        var latest=readScope();
        if(!latest){event.preventDefault();event.stopImmediatePropagation();toast(root,'配色范围数据异常，未保存');return;}
        if(dirty.size){
          var next=Object.assign({},latest);
          switches.forEach(function(b,i){if(dirty.has(scopeKeys[i]))next[scopeKeys[i]]=b.getAttribute('aria-pressed')==='true';});
          if(!setJSON(key,next)){event.preventDefault();event.stopImmediatePropagation();toast(root,'配色范围未保存，请重试');return;}
        }
        refresh();
      },true);
      if(save)save.addEventListener('click',function(){toast(root,'配色范围已保存 · 换页生效');});
      var preview=root.getElementById('previewPreset');
      if(preview)preview.addEventListener('click',function(event){
        event.preventDefault();event.stopImmediatePropagation();
        global.location.href=new URL('../theme-studio/workbench.html',global.location.href).href;
      },true);
      refresh();
    }
    // Browser safety insets are a platform layout guarantee, not something
    // a decorative switch can disable. Keep the signed row and acknowledge.
    if(statusPage){
      var toggle=statusPage.querySelector('.switch'),foot=statusPage.querySelector('.subsave span'),note=statusPage.querySelector('.subnote'),done=statusPage.querySelector('[data-save-close]');
      if(toggle){toggle.disabled=true;toggle.setAttribute('aria-pressed','true');toggle.classList.add('on');toggle.parentElement.querySelector('.switch-state').textContent='AUTO';}
      if(note)note.textContent='自动跟随真实设备安全区，始终启用，避免内容或按钮被系统状态栏遮挡；不模拟系统状态栏。';
      if(foot)foot.textContent='STATUS BAR / AUTO';
      if(done){done.textContent='[ DONE ]';done.addEventListener('click',function(){toast(root,'安全区已自动适配');});}
    }
  }
  function readBaseSize05() {
    var mirror = getJSON('appearance_settings', null);
    var values = [getItem('font_size_global'), getItem('font_size'), mirror && mirror.fontSize];
    for (var value of values) {
      var n = Number(value);
      if (Number.isInteger(n) && n >= 12 && n <= 24) return String(n);
    }
    return '14';
  }
  function hydrate05(root) {
    // 颜色模式真实键回填：restoreSaved 依据 appearance_settings 点亮主题选项
    // 真实键优先回填到页面自身状态（restoreSaved 依据它点亮控件）
    var mode = getItem('maomao_color_mode');
    var size = getItem('font_size_global');
    if (COLOR_MODES.indexOf(mode) >= 0 || size) {
      var stored = getJSON('appearance_settings', null);
      if (stored && typeof stored === 'object') {
        var dirty = false;
        if (COLOR_MODES.indexOf(mode) >= 0 && stored.theme !== mode) { stored.theme = mode; dirty = true; }
        if (size && stored.fontSize !== String(size)) { stored.fontSize = String(size); dirty = true; }
        if (dirty) setJSON('appearance_settings', stored);
      }
    }
    var range = root.getElementById('fontSize');
    if (range) {
      var cn = root.getElementById('fontPreviewCn'), en = root.getElementById('fontPreviewEn');
      var label = root.getElementById('fontSizeValue');
      function paintSize() {
        var n = Number(range.value);
        if (!Number.isInteger(n) || n < 12 || n > 24) return;
        if (cn) cn.style.fontSize = n + 'px';
        if (en) en.style.fontSize = n + 'px';
        if (label) label.textContent = String(n) + ' PX';
      }
      if (!range.dataset.maoSizePreviewBound) {
        range.dataset.maoSizePreviewBound = '1';
        range.addEventListener('input', paintSize);
      }
      range.value = readBaseSize05();
      paintSize();
    }
    paintFontChoices(root);
    hydrateSavedFont(root);
    paintFontWeight(root);
    paintDesktop(root);
    var store = mediaStore();
    if (!store) return;
    bindWallSlotPreviews(root);
    // The separate icon archive initializes and checks its metadata only
    // when that signed subpage opens. The appearance overview needs neither.
  }
  function saveWallSlot(root, slot, file) {
    var store = mediaStore();
    if (!store) { toast(root, 'WALLPAPER NOT SAVED · MEDIA STORE UNAVAILABLE'); return; }
    var key = WALL_SLOTS[slot];
    if (!key) { toast(root, 'APP 页面底图暂无既有消费方 · 未保存'); return; }
    compressImage(file, 1800, 0.84).then(function (dataUrl) {
      return store.saveByKey(key, dataUrl).then(function () {
        return store.getByKey(key).then(function (check) {
          if (!check) throw new Error('VERIFY_FAILED');
          if (slot === 'chat' && !setGlobalChatBackground('idb-image:' + key)) {
            throw new Error('CONFIG_WRITE_FAILED');
          }
          wallPreviewControllers.get(root)?.invalidate(slot);
          paintWallSlot(root, slot, dataUrl, '已保存');
          toast(root, WALL_LABELS[slot] + '已保存');
        });
      });
    }).catch(function (error) {
      toast(root, '壁纸保存失败 · ' + String((error && error.message) || 'UNKNOWN'));
    });
  }
  function clearWallSlot(root, slot) {
    var store = mediaStore();
    var key = WALL_SLOTS[slot];
    if (!store || !key) { toast(root, 'APP 页面底图暂无既有消费方'); return; }
    store.removeByKey(key).then(function () {
      return store.getByKey(key);
    }).then(function (check) {
      if (check) { toast(root, '壁纸清除失败'); return; }
      if (slot === 'chat') setGlobalChatBackground('');
      wallPreviewControllers.get(root)?.invalidate(slot);
      paintWallSlot(root, slot, '', '');
      toast(root, WALL_LABELS[slot] + '已清除');
    }).catch(function () { toast(root, '壁纸清除失败 · MEDIA STORE ERROR'); });
  }
  var iconArchiveEditors=new WeakMap();
  function saveIconFile(root, label, file, shape) {
    var appId = ICON_ROW_MAP[label];
    var store = mediaStore();
    if(!appId)return Promise.reject(Error('UNAVAILABLE_ICON'));
    if(!store)return Promise.reject(Error('MEDIA_STORE_UNAVAILABLE'));
    return compressImage(file, 256, 0.82, shape).then(function (dataUrl) {
      return (shape?store.saveDesktopIconBatch([{key:ICON_IMAGE_PREFIX+appId,dataUrl:dataUrl,shape:shape}]):store.saveByKey(ICON_IMAGE_PREFIX + appId, dataUrl)).then(function () {
        removeItem(ICON_PRESET_ACTIVE_KEY);
        paintIconRow(root, label, true);
        toast(root, '「' + label + '」桌面图标已替换');
      });
    }).catch(function (error) {
      toast(root, '图标保存失败 · ' + String((error && error.message) || 'UNKNOWN'));
      throw error;
    });
  }
  function installDesktopIconArchiveOnOpen(root) {
    var panel = root.getElementById('iconsPage');
    if (!panel || panel.hasAttribute('data-mao-icon-open-watched')) return;
    panel.setAttribute('data-mao-icon-open-watched', '');
    var activeSeen = false, onOpen = null;
    function activate() {
      var active = panel.classList.contains('active') && panel.getAttribute('aria-hidden') !== 'true';
      if (!active) { activeSeen = false; return; }
      if (activeSeen) return;
      activeSeen = true;
      if (!onOpen) onOpen = bindDesktopIconArchive(root);
      if (onOpen) onOpen();
    }
    // The signed button opens its own panel first. Also observe the state
    // because workbench/deep-link navigation may open it programmatically.
    var open = root.querySelector('[data-open="iconsPage"]');
    if (open) open.addEventListener('click', activate);
    panel.addEventListener('click', activate);
    if (typeof MutationObserver === 'function') new MutationObserver(activate).observe(panel,{attributes:true,attributeFilter:['class','aria-hidden']});
    activate();
  }
  function bindDesktopIconArchive(root) {
    var panel = root.getElementById('iconsPage');
    var list = root.getElementById('desktopIconList');
    if (!panel || !list || panel.hasAttribute('data-desktop-icon-bound')) return;
    panel.setAttribute('data-desktop-icon-bound', '');

    // Keep the signed list rows and their existing single-image picker.
    var doc = global.document;
    var apps = Object.keys(ICON_ROW_MAP).map(function (name) {
      return { id: ICON_ROW_MAP[name], name: name };
    });
    var controls = Object.create(null);
    // Old signed archive lists a few internal destinations that are not launcher
    // icons (e.g. contacts/moments). Keep their source and storage, but never
    // present an upload affordance for a non-existent desktop icon.
    Array.from(list.querySelectorAll('[data-icon-item]')).forEach(function(row){
      if (!Object.prototype.hasOwnProperty.call(ICON_ROW_MAP,row.dataset.iconItem)) {
        row.hidden=true;row.inert=true;row.setAttribute('aria-hidden','true');
      }
    });
    function numberRealIconRows() {
      var n=0;
      Array.from(list.querySelectorAll('[data-icon-item]')).forEach(function(row){
        if(row.hidden||!Object.prototype.hasOwnProperty.call(ICON_ROW_MAP,row.dataset.iconItem))return;
        var index=row.querySelector('.icon-index');if(index)index.textContent=String(++n).padStart(2,'0');
      });
    }
    var revision = 0;
    var loading = null;
    var loaded = false;
    var busy = false;
    var pending = [];
    var previewUrls = [];
    // Catalog I/O can finish after a repick or cancel. Only the latest picker
    // generation may populate a preview or report its failure.
    var selectionGeneration = 0;
    var style = doc.createElement('style');
    style.textContent = '#iconsPage [hidden]{display:none!important}' +
      '#iconsPage .mao-icon-tools{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 0 2px;flex-shrink:0}' +
      '#iconsPage .mao-icon-action{min-height:44px;color:var(--wine);font:11px var(--sans);white-space:nowrap;text-align:center;padding:0 5px}' +
      '#iconsPage .mao-icon-action:disabled{opacity:.5}' +
      '#iconsPage .mao-icon-line{display:flex;align-items:center;gap:4px;min-width:0;border-bottom:1px dashed rgba(17,17,17,.1)}' +
      '#iconsPage .mao-icon-line>.icon-row{flex:1;min-width:0;border-bottom:0}' +
      ':host(.theme-dark) #iconsPage .mao-icon-line{border-color:rgba(225,233,235,.14)}' +
      '#iconsPage .mao-icon-line>.mao-icon-action{flex:none;min-width:44px;font-size:9px}' +
      '#iconsPage .mao-icon-feedback{min-height:1em;overflow-wrap:anywhere;margin:2px 0 8px;flex-shrink:0}' +
      '#iconsPage .mao-icon-review{flex-shrink:0;margin:4px 0 14px}' +
      '#iconsPage .mao-icon-review-row{display:grid;grid-template-columns:30px minmax(0,1fr) minmax(84px,32%);gap:9px;align-items:center;min-height:44px;border-bottom:1px dashed var(--pale)}' +
      '#iconsPage .mao-icon-review-row img{width:30px;height:30px;object-fit:contain}' +
      '#iconsPage .mao-icon-review-row span{font:11px var(--sans);color:var(--body);overflow-wrap:anywhere}' +
      '#iconsPage .mao-icon-review-row select{min-width:0;width:100%;min-height:42px;color:var(--ink);background:transparent;border:0;font:11px var(--sans)}';
    var scopedGlassCSS=R3_GLASS_CSS.replace(/^([^{}\n]+)\{/gm,function(all,selectors){
      return selectors.split(',').map(function(s){s=s.trim();return /^\.glass(?:[.\s]|$)/.test(s)?'#desktopIconGlass'+s:'#desktopIconGlass '+s;}).join(',')+'{';
    });
    style.textContent+=scopedGlassCSS+
      '#desktopIconGlass .icon-glass-work{max-height:calc(100dvh - 56px);overflow:auto}'+
      '#desktopIconGlass .icon-glass-specimen{display:block;width:64px;height:64px;object-fit:contain;margin:1px auto 11px}'+
      '#desktopIconGlass .icon-glass-choices{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin-top:3px}'+
      '#desktopIconGlass .icon-glass-choices button{min-height:44px;font:12px var(--serif);color:var(--body);white-space:nowrap}'+
      '#desktopIconGlass .icon-glass-choices button[aria-pressed="true"]{color:var(--ink);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:5px}'+
      '#desktopIconGlass button:focus-visible{outline:1px dotted var(--muted);outline-offset:2px}'+
      ':is(#desktopIconGlass,#iconsPage .mao-icon-review-row) img:is([data-shape="square"],[data-shape="circle"],[data-shape="heart"]){object-fit:cover}'+
      ':is(#desktopIconGlass,#iconsPage .mao-icon-review-row) img[data-shape="circle"]{border-radius:50%}'+
      ':is(#desktopIconGlass,#iconsPage .mao-icon-review-row) img[data-shape="heart"]{clip-path:polygon(50% 95%,16% 63%,6% 48%,3% 35%,6% 21%,15% 11%,28% 7%,39% 10%,50% 22%,61% 10%,72% 7%,85% 11%,94% 21%,97% 35%,94% 48%,84% 63%)}'+
      '@media(prefers-reduced-motion:reduce){#desktopIconGlass,#desktopIconGlass .glass-panel{transition:none}}';
    root.appendChild(style);

    function node(tag, classes, textValue) {
      var el = doc.createElement(tag);
      if (classes) el.className = classes;
      if (textValue) el.textContent = textValue;
      return el;
    }
    function action(textValue) {
      var el = node('button', 'mao-icon-action', textValue);
      el.type = 'button';
      return el;
    }
    var toolbar = node('div', 'mao-icon-tools');
    var help = node('span', 'row-note', '按应用名匹配，确认后才替换。');
    var choose = action('批量上传');
    choose.setAttribute('data-mao-icon-choose', '');
    toolbar.append(help, choose);
    var fileInput = node('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.multiple = true;
    fileInput.hidden = true;
    fileInput.setAttribute('data-mao-icon-files', '');
    var feedback = node('p', 'row-note mao-icon-feedback');
    feedback.setAttribute('role', 'status');
    feedback.setAttribute('aria-live', 'polite');
    feedback.dataset.maoIconFeedback = '';
    var review = node('section', 'mao-icon-review');
    review.hidden = true;
    var reviewHead = node('div', 'subsection-head');
    reviewHead.append(node('span', '', '批量预览'), node('span', '', '选择要替换的入口'));
    var staged = node('div');
    var reviewActions = node('div', 'mao-icon-tools');
    var dismiss = action('取消');
    var apply = action('应用图标');
    apply.setAttribute('data-mao-icon-apply', '');
    reviewActions.append(dismiss, apply);
    review.append(reviewHead, staged, reviewActions);
    // Same centered glass, header and actions as the signed Settings rename editor.
    // No silhouette control exists in the archive until a real photo is staged.
    var glass=node('div','glass');glass.id='desktopIconGlass';glass.inert=true;
    glass.setAttribute('role','dialog');glass.setAttribute('aria-modal','true');glass.setAttribute('aria-hidden','true');glass.setAttribute('aria-labelledby','desktopIconGlassTitle');
    glass.innerHTML='<button type="button" class="glass-backdrop" data-icon-glass-close tabindex="-1" aria-label="关闭图标编辑"></button>'+
      '<div class="glass-panel icon-glass-work"><div class="glass-head"><span>ICON / REPLACE</span><button type="button" data-icon-glass-close>[ CLOSE ]</button></div>'+
      '<h2 class="glass-title" id="desktopIconGlassTitle"></h2><img class="icon-glass-specimen" alt="">'+
      '<div class="icon-glass-choices" role="group" aria-label="图标形状"></div><p class="form-error" role="alert"></p>'+
      '<div class="form-actions"><button type="button" data-icon-glass-close>[ CANCEL ]</button><button type="button" data-icon-glass-save>[ SAVE ]</button></div></div>';
    root.appendChild(glass);
    var specimen=glass.querySelector('img'),glassTitle=glass.querySelector('h2'), shapeChoices=glass.querySelector('.icon-glass-choices'),glassSave=glass.querySelector('[data-icon-glass-save]');
    var shapeError=glass.querySelector('.form-error'),shapeEpoch=0,editTarget=null,editBusy=false,shapeOpener=null,batchShape='',panelWasInert=false;
    [['original','原图'],['square','方形'],['circle','圆形'],['heart','爱心']].forEach(function(pair){
      var item=node('button','',pair[1]);item.type='button';item.dataset.shapeOption=pair[0];item.setAttribute('aria-pressed','false');shapeChoices.append(item);
      item.addEventListener('click',function(){paintShape(editTarget.shape===pair[0]?'':pair[0]);});
    });
    function paintShape(shape){
      editTarget.shape=shape;specimen.dataset.shape=shape;
      shapeChoices.querySelectorAll('button').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.shapeOption===shape));});
    }
    function closeEdit(refocus){
      if(editBusy&&refocus)return;
      shapeEpoch++;glass.classList.remove('open');glass.inert=true;glass.setAttribute('aria-hidden','true');
      if(editTarget&&panel.getAttribute('aria-hidden')!=='true')panel.inert=panelWasInert;
      if(editTarget&&editTarget.blobUrl)URL.revokeObjectURL(editTarget.blobUrl);
      editTarget=null;specimen.removeAttribute('src');
      if(refocus&&shapeOpener&&shapeOpener.isConnected)shapeOpener.focus({preventScroll:true});
      shapeOpener=null;
    }
    function openEdit(target){
      if(busy||editBusy)return;
      closeEdit(false);editTarget=target;shapeOpener=target.opener||root.activeElement;
      glassTitle.textContent=target.label;shapeError.textContent='';specimen.src=target.image;
      paintShape(target.shape||'');panelWasInert=panel.inert;panel.inert=true;glass.inert=false;glass.setAttribute('aria-hidden','false');glass.classList.add('open');
      glass.querySelector('.glass-head button').focus({preventScroll:true});
    }
    glass.querySelectorAll('[data-icon-glass-close]').forEach(function(b){b.addEventListener('click',function(){closeEdit(true);});});
    glass.addEventListener('keydown',function(e){
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeEdit(true);}
      if(e.key==='Tab'){var buttons=Array.from(glass.querySelectorAll('button:not([tabindex="-1"]):not(:disabled)')),i=buttons.indexOf(root.activeElement);if(!buttons.length)return;
        if(e.shiftKey&&i<=0||!e.shiftKey&&i===buttons.length-1){e.preventDefault();buttons[e.shiftKey?buttons.length-1:0].focus({preventScroll:true});}}
    });
    glassSave.addEventListener('click',function(){
      if(!editTarget||editBusy)return;
      var target=editTarget,stamp=shapeEpoch;
      if(target.mode==='batch'){batchShape=target.shape;pending.forEach(function(e){e.image.dataset.shape=batchShape;});closeEdit(true);return;}
      editBusy=true;glassSave.disabled=true;shapeError.textContent='';
      var task=target.file?saveIconFile(root,target.label,target.file,target.shape):
        mediaStore().saveDesktopIconBatch([{key:target.key,dataUrl:target.record.dataUrl,shape:target.shape,expected:target.record}]);
      Promise.resolve(task).then(function(){
        if(stamp!==shapeEpoch)return;syncPreset();editBusy=false;closeEdit(true);
        if(!target.file)say('「'+target.label+'」轮廓已保存，原图未重传。');
      }).catch(function(){if(stamp===shapeEpoch)shapeError.textContent='没有保存，原图保留。请重试。';}).then(function(){editBusy=false;glassSave.disabled=false;});
    });
    function openExisting(app,row){
      var store=mediaStore();if(!store||!store.getDesktopIcon||busy||editBusy)return;
      discard();closeEdit(false);var stamp=++shapeEpoch,key=ICON_IMAGE_PREFIX+app.id;
      store.getDesktopIcon(key).then(function(record){
        if(stamp!==shapeEpoch||!record.dataUrl)return;
        openEdit({key:key,record:record,label:app.name,image:record.dataUrl,shape:record.shape,opener:row});
      }).catch(function(){if(stamp===shapeEpoch)say('无法读取已保存图标。');});
    }
    var iconEditFromFile=function(label,file){
      if(busy||editBusy)return;
      if(!file||!/^image\//.test(file.type)||file.size>12*1024*1024){toast(root,'图片不可用，原图保留。');return;}
      discard();var u=URL.createObjectURL(file),row=Array.from(list.querySelectorAll('[data-icon-item]')).find(function(e){return e.dataset.iconItem===label;});
      openEdit({file:file,label:label,image:u,blobUrl:u,opener:row});
    };
    iconArchiveEditors.set(root,iconEditFromFile);
    var batchShapeAction=action('[ 轮廓 ]');batchShapeAction.setAttribute('aria-label','调整本批图标轮廓');reviewActions.prepend(batchShapeAction);
    batchShapeAction.addEventListener('click',function(){
      var entry=pending.find(function(e){return e.select.value;})||pending[0];
      if(entry)openEdit({mode:'batch',label:'批量图标',image:entry.image.src,shape:batchShape,opener:batchShapeAction});
    });
    list.before(toolbar,fileInput,feedback,review);
    global.addEventListener('pagehide',function(){closeEdit(false);discard();});
    new MutationObserver(function(){
      if(panel.getAttribute('aria-hidden')==='true'&&editTarget)closeEdit(false);
    }).observe(panel,{attributes:true,attributeFilter:['aria-hidden']});

    function say(message) { feedback.textContent = message; }
    function syncPreset() {
      if (!getItem(ICON_PRESET_ACTIVE_KEY)) return true;
      removeItem(ICON_PRESET_ACTIVE_KEY);
      return !getItem(ICON_PRESET_ACTIVE_KEY);
    }
    function updateEntry(app, custom) {
      paintIconRow(root, app.name, custom);
      var control = controls[app.id];
      if(control){control.hidden=!custom;var row=control.parentElement.querySelector('.icon-row');if(row){if(custom)row.setAttribute('aria-keyshortcuts','Shift+Enter');else row.removeAttribute('aria-keyshortcuts');}}
    }
    function refreshEntries() {
      var store = mediaStore();
      if (!store) return Promise.resolve();
      var now = ++revision;
      if (typeof store.getExistingKeys === 'function') return store.getExistingKeys(apps.map(function(app){return ICON_IMAGE_PREFIX+app.id;})).then(function(keys){
        if(now===revision)apps.forEach(function(app){updateEntry(app,keys.indexOf(ICON_IMAGE_PREFIX+app.id)>=0);});
      }).catch(function(){});
      return Promise.resolve();
    }
    function restore(app, control) {
      var store = mediaStore(), key = ICON_IMAGE_PREFIX + app.id;
      if (!store || busy || control.disabled) return;
      control.disabled = true;
      ++revision;
      store.removeByKey(key).then(function () {
        return store.getByKey(key);
      }).then(function (image) {
        if (image) throw new Error('ICON_STILL_PRESENT');
        var presetOk = syncPreset();
        updateEntry(app, false);
        say(presetOk ? '「' + app.name + '」已恢复默认图标。' : '图标已恢复，套装状态未能更新。');
        toast(root, feedback.textContent);
      }).catch(function () {
        say('恢复没有完成，请稍后重试。');
        toast(root, feedback.textContent);
      }).then(function () { control.disabled = false; });
    }
    function attachRestore(app) {
      var row = Array.from(list.querySelectorAll('[data-icon-item]')).find(function (item) {
        return item.dataset.iconItem === app.name;
      });
      if (!row || controls[app.id]) return;
      var line = node('div', 'mao-icon-line');
      row.before(line);
      line.appendChild(row);
      var control = action('恢复默认');
      control.hidden = true;
      control.setAttribute('aria-label', '恢复' + app.name + '默认图标');
      control.addEventListener('click', function () { restore(app, control); });
      // The original label supplies existing-edit access without a second visible row/control.
      // REPLACE still starts the original file chooser. Shift+Enter is the keyboard equivalent of the status.
      row.addEventListener('click',function(event){
        if(control.hidden||!event.target.closest('small')&&!(event.shiftKey&&!event.detail))return;
        event.preventDefault();event.stopImmediatePropagation();openExisting(app,row);
      },true);
      row.addEventListener('keydown',function(event){if(!control.hidden&&event.key==='Enter'&&event.shiftKey){event.preventDefault();openExisting(app,row);}});
      line.appendChild(control);
      controls[app.id] = control;
    }
    function fillCatalog() {
      if (loading || loaded) return loading || Promise.resolve();
      var desktop = new URL('../index.html', global.location.href);
      loading = global.fetch(desktop.href, { credentials: 'same-origin', cache: 'no-store' }).then(function (res) {
        if (!res.ok) throw new Error('DESKTOP_CATALOG_UNAVAILABLE');
        return res.text();
      }).then(function (html) {
        var parsed = new DOMParser().parseFromString(html, 'text/html');
        var seen = Object.create(null);
        var owner = doc.querySelector('meta[name="mao-account-role"][content="super_admin"]');
        var items = Array.from(parsed.querySelectorAll('.app-tile[data-drag^="app_"]')).filter(function (tile) {
          var id = tile.dataset.drag;
          if (!/^app_[a-z0-9_-]+$/.test(id) || seen[id] || id === 'app_beauty' || (id === 'app_admin_center' && !owner)) return false;
          if (!tile.querySelector('.app-icon svg')) return false;
          seen[id] = true;
          return true;
        });
        if (!items.length) throw new Error('EMPTY_DESKTOP_CATALOG');
        items.forEach(function (tile) {
          var id = tile.dataset.drag;
          var label = tile.querySelector('.app-name');
          var name = (label && label.textContent.trim()) || tile.dataset.name;
          if (!name) return;
          var existing = apps.find(function (app) { return app.id === id; });
          if (existing) { existing.desktopName = name; return; }
          if (Object.prototype.hasOwnProperty.call(ICON_ROW_MAP, name)) return;
          ICON_ROW_MAP[name] = id;
          var app = { id: id, name: name };
          apps.push(app);
          var row = node('button', 'icon-row');
          row.type = 'button';
          row.dataset.iconItem = name;
          row.append(node('span', 'icon-index', String(list.querySelectorAll('[data-icon-item]').length + 1)),
            node('strong', '', name), node('small', '', '当前图标'), node('em', '', '[ REPLACE ]'));
          row.addEventListener('click', function () {
            var picker = root.getElementById('iconItemFile');
            if (picker) picker.click();
          });
          list.appendChild(row);
          attachRestore(app);
        });
        numberRealIconRows();
        var count = panel.querySelector('.icon-inventory-head strong');
        if (count) count.textContent = String(apps.length);
        var inventoryLabel = panel.querySelector('.icon-inventory-head span');
        if (inventoryLabel) inventoryLabel.textContent = '可更换图标';
        var note = list.nextElementSibling;
        if (note) note.textContent = '列表只允许更换真实桌面图标，不会改变页面内部图标。';
        loaded = true;
        return refreshEntries();
      }).catch(function () {
        if (!feedback.textContent && panel.classList.contains('active')) {
          say('暂未读到完整桌面清单，可先管理当前可用的入口。');
        }
        // A failed catalog request must still restore existing signed rows.
        return refreshEntries();
      }).then(function () { loading = null; });
      return loading;
    }
    function normalized(value) {
      return String(value || '').trim().toLowerCase().normalize('NFKC').replace(/[\s_-]+/g, '');
    }
    function match(file) {
      var name = normalized(file.name.replace(/\.[^.]+$/, ''));
      var found = apps.filter(function (app) {
        return [app.id, app.id.slice(4), app.name, app.desktopName].some(function (value) {
          return value && normalized(value) === name;
        });
      });
      return found.length === 1 ? found[0].id : '';
    }
    function discard(keepPicker) {
      ++selectionGeneration;
      previewUrls.forEach(function (url) { URL.revokeObjectURL(url); });
      previewUrls = [];
      pending = [];batchShape='';
      staged.textContent = '';
      review.hidden = true;
      // WebKit picker files can lose their backing data when the input is reset.
      if (!keepPicker) fileInput.value = '';
    }
    function refreshReview() {
      var count = Object.create(null);
      var chosen = 0;
      pending.forEach(function (entry) {
        if (entry.select.value) {
          chosen++;
          count[entry.select.value] = (count[entry.select.value] || 0) + 1;
        }
      });
      var duplicate = Object.keys(count).some(function (id) { return count[id] > 1; });
      apply.disabled = busy || !chosen || duplicate;
      apply.textContent = chosen ? '应用 ' + chosen + ' 项' : '应用图标';
      say(duplicate ? '有图片选中了同一入口，请将它们分别指派。' :
        '已选 ' + chosen + ' 项' + (pending.length > chosen ? '；其余 ' + (pending.length - chosen) + ' 张不会替换。' : '。'));
    }
    apps.forEach(attachRestore);
    numberRealIconRows();
    // No initial metadata request: fillCatalog/refreshEntries is called
    // once per visible archive opening (and after a real icon change).
    // Even an existing single-file change must refresh the restore affordance.
    var singlePicker = root.getElementById('iconItemFile');
    if (singlePicker) {
      var observeRows = new MutationObserver(function () {
        apps.forEach(function (app) {
          var control = controls[app.id];
          var row = control && control.parentElement.querySelector('small');
          if(row){
            control.hidden=row.textContent!=='已自定义';
            var button=row.closest('.icon-row');if(control.hidden)button.removeAttribute('aria-keyshortcuts');else button.setAttribute('aria-keyshortcuts','Shift+Enter');
          }
        });
      });
      observeRows.observe(list, { childList: true, subtree: true, characterData: true });
    }
    function pickBatch() {
      if (!busy) {
        discard();closeEdit(false);
        say('');
        fillCatalog();
        fileInput.click();
      }
    }
    choose.addEventListener('click', pickBatch);
    function cancelIconSelection() {
      if (!busy) { discard(); say('批量预览已取消，图标未改动。'); }
    }
    dismiss.addEventListener('click', cancelIconSelection);
    fileInput.addEventListener('cancel', cancelIconSelection);
    var back = panel.querySelector('[data-close]');
    if(back)back.addEventListener('click',function(){if(!busy)discard();if(!editBusy)closeEdit(false);});
    fileInput.addEventListener('change', function () {
      var picked = Array.from(fileInput.files || []);
      if (busy||editBusy) return;
      closeEdit(false);
      if (!picked.length) { cancelIconSelection(); return; }
      discard(true);
      var generation = selectionGeneration;
      if (picked.length > 80) { say('每批最多 80 张，请重新选取。'); return; }
      (loading || fillCatalog()).then(function () {
        if (generation !== selectionGeneration) return;
        var imageFiles = picked.filter(function (file) { return /^image\//.test(file.type); });
        if (!imageFiles.length) { say('没有可预览的图片。'); return; }
        var proposed = imageFiles.map(match);
        imageFiles.forEach(function (file, i) {
          var line = node('div', 'mao-icon-review-row');
          var image = node('img');
          image.alt = '';
          var url = URL.createObjectURL(file);
          previewUrls.push(url);
          image.src = url;
          var name = node('span', '', file.name);
          var select = node('select');
          select.setAttribute('aria-label', file.name + ' 对应的应用');
          select.add(new Option('不替换', ''));
          apps.forEach(function (app) {
            select.add(new Option(app.desktopName || app.name, app.id));
          });
          // Multiple images with the same match remain unassigned to avoid guessing.
          if (proposed[i] && proposed.indexOf(proposed[i]) === proposed.lastIndexOf(proposed[i])) select.value = proposed[i];
          select.addEventListener('change', refreshReview);
          line.append(image, name, select);
          staged.appendChild(line);
          image.dataset.shape=batchShape;
          pending.push({ file: file, select: select, image:image });
        });
        review.hidden = false;
        refreshReview();
      }).catch(function () {
        if (generation === selectionGeneration) say('图片预览未完成，请重新选取。');
      });
    });
    apply.addEventListener('click', function () {
      var store = mediaStore();
      if (busy || apply.disabled) return;
      if (!store || typeof store.saveDesktopIconBatch !== 'function') { say('图标存储暂不可用。'); return; }
      var selected = pending.filter(function (entry) { return entry.select.value; }).map(function (entry) {
        return { key: ICON_IMAGE_PREFIX + entry.select.value, file: entry.file, shape:batchShape };
      });
      busy = true;
      batchShapeAction.disabled=choose.disabled = dismiss.disabled = apply.disabled = true;
      pending.forEach(function (entry) { entry.select.disabled = true; });
      say('正在保存 ' + selected.length + ' 项…');
      // Sequential decoding avoids allocating dozens of full-resolution images.
      var entries = [];
      selected.reduce(function (last, entry) {
        return last.then(function () {
          return compressImage(entry.file, 256, 0.82, entry.shape).then(function (dataUrl) {
            entries.push({ key: entry.key, dataUrl: dataUrl, shape:entry.shape });
          });
        });
      }, Promise.resolve()).then(function () {
        return store.saveDesktopIconBatch(entries);
      }).then(function () {
        var presetOk = syncPreset();
        discard();
        return refreshEntries().then(function () {
          say(presetOk ? '已应用 ' + entries.length + ' 项。未选中的图标没有改动。' :
            '图标已保存，但套装状态未能更新。');
        });
      }).catch(function (error) {
        var invalid = /^(?:NOT_IMAGE|READ_FAILED|INVALID_SIZE|CANVAS_UNAVAILABLE|ENCODE_FAILED|DECODE_FAILED)$/.test(String(error && error.message || ''));
        say(invalid ? '有图片无法读取，原有图标未替换。请换一张再试。' :
          '批量保存未完成，原有图标未替换。请检查本机存储空间。');
      }).then(function () {
        busy = false;
        batchShapeAction.disabled=choose.disabled = dismiss.disabled = false;
        pending.forEach(function (entry) { entry.select.disabled = false; });
        apply.disabled = false;
      });
    });
    return function() { return loaded ? refreshEntries() : fillCatalog(); };
  }

  function saveCustomFont(root, file) {
    if (!file) return;
    var name = String(file.name || '');
    if (!/\.(ttf|otf|woff2?)$/i.test(name)) { toast(root, 'UNSUPPORTED FONT · TTF / OTF / WOFF ONLY'); return; }
    if (file.size > 30 * 1024 * 1024) { toast(root, 'FONT TOO LARGE · MAX 30 MB'); return; }
    var format = /\.ttf$/i.test(name) ? 'truetype' : /\.otf$/i.test(name) ? 'opentype' : (/\.woff2$/i.test(name) ? 'woff2' : 'woff');
    var uploadOwner=global.__MAO_ACCOUNT_SCOPE__;
    var id = 'font_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    var record = {
      id: id, name: name.replace(/\.[^.]+$/, ''), type: 'file',
      format: format, createdAt: Date.now(), fileName: name
    };
    var validation = new Promise(function (resolve, reject) {
      if (typeof global.FontFace !== 'function' || !global.document) {
        reject(new Error('FONT_VALIDATION_UNAVAILABLE'));
        return;
      }
      var url = '';
      try { url = global.URL.createObjectURL(file); } catch (e) {
        reject(new Error('FONT_READ_FAILED'));
        return;
      }
      var face;
      try {
        face = new global.FontFace('__MAOMAOFontValidation__',
          'url("' + String(url).replace(/["'\\\r\n]/g, '') + '") format("' + format + '")');
      } catch (e) {
        try { global.URL.revokeObjectURL(url); } catch (ignore) {}
        reject(new Error('FONT_FORMAT_INVALID'));
        return;
      }
      face.load().then(function (loaded) {
        if (!loaded || loaded.status !== 'loaded') throw new Error('FONT_DECODE_FAILED');
        resolve(true);
      }).catch(function () {
        reject(new Error('FONT_DECODE_FAILED'));
      }).then(function () {
        try { global.URL.revokeObjectURL(url); } catch (ignore) {}
      });
    });
    var fontInput = root.getElementById('fontFile');
    if (fontInput) fontInput.disabled = true;
    toast(root, '正在检查字体文件 · 未通过前不会覆盖当前字体');
    // Persist owned ArrayBuffer bytes, not Blob/File handles: WebKit can decode
    // the font successfully yet abort the Blob transaction. Rebuild the Blob
    // only for the active font runtime after the record is durable.
    validation.then(function () {
      return new Promise(function (resolve, reject) {
        try {
          var reader = new FileReader();
          reader.onerror = reader.onabort = function () { reject(new Error('FONT_READ_FAILED')); };
          reader.onload = function () { resolve(reader.result); };
          reader.readAsArrayBuffer(file);
        } catch (e) { reject(new Error('FONT_READ_FAILED')); }
      });
    }).then(function (buffer) {
      if (!(buffer instanceof ArrayBuffer) || buffer.byteLength !== file.size) throw new Error('FONT_READ_FAILED');
      record.binaryStorage = 'bytes-v1'; record.bytes = buffer; record.byteLength = buffer.byteLength;
      record.mimeType = {truetype:'font/ttf',opentype:'font/otf',woff:'font/woff',woff2:'font/woff2'}[format];
    }).then(function () {
      if(uploadOwner!==global.__MAO_ACCOUNT_SCOPE__)throw new Error('FONT_OWNER_CHANGED');
      return fontDbPut(record);
    }).then(function () {
      if(uploadOwner!==global.__MAO_ACCOUNT_SCOPE__)throw new Error('FONT_OWNER_CHANGED');
      setJSON(fontLabelPrefix+id,{name:name,created:record.createdAt});
      fontLists.get(root)?.();
      if (!writeSelection([['active_font_preset_id',id],['custom_font_url',null]])) {
        toast(root, 'FONT NOT APPLIED · STORAGE UNAVAILABLE');
        return;
      }
      // Storage events notify other tabs, not the settings document that saved it.
      var runtime = global.MAOMAOFontRuntime;
      var installed = false;
      try {
        if (runtime) {
          var activeBlob = runtime.recordBlob ? runtime.recordBlob(record) : new Blob([record.bytes], {type:record.mimeType});
          if (activeBlob) Promise.resolve(runtime.applyBlob(activeBlob, record.format)).catch(function () {});
          installed = !!global.document.getElementById('maomao-global-custom-font-style');
        }
        paintSavedFont(root, record);
      } catch (ignore) {}
      if (!installed) {
        toast(root, '字体已保存 · 本页暂未应用，重新进入即可重试');
        return;
      }
      toast(root, '自定义字体已启用 · ' + record.name);
    }).catch(function (error) {
      paintSavedFont(root, null);
      hydrateSavedFont(root);
      var code = error && error.message ? String(error.message) : '';
      toast(root, code === 'FONT_VALIDATION_UNAVAILABLE'
        ? 'FONT NOT SAVED · 当前浏览器无法验证字体'
        : /^FONT_(?:READ_FAILED|FORMAT_INVALID|DECODE_FAILED)$/.test(code)
          ? 'FONT NOT SAVED · 字体文件无法解析'
          : 'FONT SAVE FAILED · INDEXEDDB UNAVAILABLE');
    }).then(function () {
      if (fontInput) {fontInput.disabled = false;fontInput.value='';}
      fontLists.get(root)?.();
    });
  }

  /* ---------------- 09 角色独立偏好（真实角色列表 + 角色键回填/保存） ---------------- */

  function documentOf() { return global.document; }
  function isSwitchOn(el) {
    if (!el) return false;
    return el.getAttribute('aria-pressed') === 'true' || el.classList.contains('on');
  }
  function setSwitchState(el, on) {
    if (!el) return;
    if (el.classList.contains('state-control')) {
      el.textContent = on ? '[ ON ]' : '[ OFF ]';
    } else {
      el.classList.toggle('on', !!on);
      var wrap = el.parentElement;
      var label = wrap ? wrap.querySelector('.switch-state') : null;
      if (label) label.textContent = on ? 'ON' : 'OFF';
    }
    el.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  function roleLabel(role) {
    return String(role && (role.name || role.nickname || role.title) || role && role.id || '').trim();
  }
  function fillRoleSelect(root) {
    var select = root.getElementById('roleSelect');
    if (!select) return [];
    var roles = rolesOf();
    var previous = String(select.value || '');
    while (select.firstChild) select.removeChild(select.firstChild);
    roles.forEach(function (role) {
      var option = documentOf().createElement('option');
      option.value = String(role.id);
      option.textContent = roleLabel(role) || String(role.id);
      select.appendChild(option);
    });
    if (!roles.length) {
      var empty = documentOf().createElement('option');
      empty.value = '';
      empty.textContent = '暂无角色';
      empty.disabled = true;
      select.appendChild(empty);
      select.value = '';
      return [];
    }
    var keep = '';
    for (var i = 0; i < roles.length; i++) {
      if (String(roles[i].id) === previous) { keep = previous; break; }
    }
    if (!keep) keep = activeRoleId();
    var exists = false;
    for (var j = 0; j < roles.length; j++) { if (String(roles[j].id) === keep) { exists = true; break; } }
    select.value = exists ? keep : String(roles[0].id);
    return roles;
  }
  function setSegmented(group, value) {
    if (!group) return;
    var buttons = group.querySelectorAll('button[data-value]');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].classList.toggle('active', !!value && buttons[i].dataset.value === value);
    }
  }
  function activeSegment(root, name) {
    var group = root.querySelector('[data-role-segment="' + name + '"]');
    if (!group) return '';
    var active = group.querySelector('button.active[data-value]');
    return active ? String(active.dataset.value) : '';
  }
  function pickOption(select, value) {
    if (!select || !value) return false;
    for (var i = 0; i < select.options.length; i++) {
      if (select.options[i].value === value) { select.value = value; return true; }
    }
    return false;
  }
  function hydrateRolePanel(root) {
    var select = root.getElementById('roleSelect');
    if (!select) return;
    var roleId = String(select.value || '');
    if (!roleId) return;

    setSwitchState(root.querySelector('[data-role-own="contact"]'), getItem('chat_proactive_contact_' + roleId) === 'true');

    var soundKey = getItem('sound_char_' + roleId);
    var hasSound = soundKey != null && soundKey !== 'default';
    setSwitchState(root.querySelector('[data-role-inherit="sound"]'), !hasSound);
    var soundBox = root.getElementById('roleSoundOverride');
    if (soundBox) soundBox.hidden = !hasSound;
    if (hasSound) pickOption(root.getElementById('roleReceiveSound'), soundKey);

    // 语言：chat_reply_language_<id>（zh 也是显式覆盖，不等于继承）
    var language = getItem('chat_reply_language_' + roleId);
    var hasLanguage = language != null && /^(zh|en|ja|ko)$/.test(language);
    setSwitchState(root.querySelector('[data-role-inherit="language"]'), !hasLanguage);
    var languageBox = root.getElementById('roleLanguageOverride');
    if (languageBox) languageBox.hidden = !hasLanguage;
    setSegmented(root.querySelector('[data-role-segment="language"]'), hasLanguage ? language : '');

    // 震动：chat_haptics_<id>
    var haptics = getItem('chat_haptics_' + roleId);
    var hasHaptics = haptics === '0' || haptics === '1';
    setSwitchState(root.querySelector('[data-role-inherit="haptics"]'), !hasHaptics);
    var hapticsBox = root.getElementById('roleHapticsOverride');
    if (hapticsBox) hapticsBox.hidden = !hasHaptics;
    setSwitchState(root.querySelector('[data-role-own="haptics"]'), hasHaptics ? haptics === '1' : true);

    // 长按：chat_longpress_<id>
    var longpress = getItem('chat_longpress_' + roleId);
    var hasLongpress = longpress != null && /^(menu|translate|copy|quote)$/.test(longpress);
    setSwitchState(root.querySelector('[data-role-inherit="longpress"]'), !hasLongpress);
    var longpressBox = root.getElementById('roleLongpressOverride');
    if (longpressBox) longpressBox.hidden = !hasLongpress;
    setSegmented(root.querySelector('[data-role-segment="longpress"]'), hasLongpress ? longpress : '');

    // 语音：chat_tts_<id> 显式值优先，未设置时展示全局 TTS 真实状态（继承语义）
    var roleTts = getItem('chat_tts_' + roleId);
    var ttsOn = roleTts === '0' || roleTts === '1' ? roleTts === '1' : ttsConfig().enabled === true;
    var ttsSwitch = root.querySelector('[data-role-own="tts"]');
    setSwitchState(ttsSwitch, ttsOn);
    // Saving an unrelated preference must not freeze TTS inheritance. Remember
    // the hydrated effective value and whether an explicit per-role key exists;
    // only a real user toggle writes a new role override.
    if (ttsSwitch) {
      ttsSwitch.dataset.maoInitialTts = ttsOn ? '1' : '0';
      ttsSwitch.dataset.maoRoleTts = roleTts === '0' || roleTts === '1' ? roleTts : '';
    }
    var voiceId = root.getElementById('roleVoiceId');
    if (voiceId) voiceId.value = getItem('chat_voice_id_' + roleId) || '';
  }
  function saveRolePanel(root) {
    var select = root.getElementById('roleSelect');
    var roleId = select ? String(select.value || '') : '';
    if (!roleId) { toast(root, 'NO CHARACTER SELECTED'); return; }
    var failed = [];

    if (!setItem('chat_proactive_contact_' + roleId, isSwitchOn(root.querySelector('[data-role-own="contact"]')) ? 'true' : 'false')) {
      failed.push('contact');
    }

    if (isSwitchOn(root.querySelector('[data-role-inherit="sound"]'))) {
      removeItem('sound_char_' + roleId);
    } else {
      var receive = root.getElementById('roleReceiveSound');
      var sound = receive ? String(receive.value || '') : '';
      if (!/^(none|ding|dong|bubble|pop|whoosh|ring|tri)$/.test(sound)) sound = 'bubble';
      if (!setItem('sound_char_' + roleId, sound)) failed.push('sound');
    }

    var language = activeSegment(root, 'language');
    if (isSwitchOn(root.querySelector('[data-role-inherit="language"]')) || !language) {
      removeItem('chat_reply_language_' + roleId);
    } else if (!setItem('chat_reply_language_' + roleId, language)) failed.push('language');

    if (isSwitchOn(root.querySelector('[data-role-inherit="haptics"]'))) {
      removeItem('chat_haptics_' + roleId);
    } else {
      var hapticsOn = isSwitchOn(root.querySelector('[data-role-own="haptics"]'));
      if (!setItem('chat_haptics_' + roleId, hapticsOn ? '1' : '0')) failed.push('haptics');
    }

    var longpress = activeSegment(root, 'longpress');
    if (isSwitchOn(root.querySelector('[data-role-inherit="longpress"]')) || !longpress) {
      removeItem('chat_longpress_' + roleId);
    } else if (!setItem('chat_longpress_' + roleId, longpress)) failed.push('longpress');

    var ttsSwitch = root.querySelector('[data-role-own="tts"]');
    var ttsOn = isSwitchOn(ttsSwitch);
    var ttsInitial = ttsSwitch ? String(ttsSwitch.dataset.maoInitialTts || '') : '';
    var ttsPrevious = ttsSwitch ? String(ttsSwitch.dataset.maoRoleTts || '') : '';
    if (ttsInitial && ttsInitial === (ttsOn ? '1' : '0')) {
      // Untouched control: keep an existing explicit override, otherwise leave
      // the role inheriting the global TTS switch.
      if (ttsPrevious) {
        if (!setItem('chat_tts_' + roleId, ttsPrevious)) failed.push('tts');
      } else {
        removeItem('chat_tts_' + roleId);
      }
    } else if (!setItem('chat_tts_' + roleId, ttsOn ? '1' : '0')) {
      failed.push('tts');
    }
    var voiceInput = root.getElementById('roleVoiceId');
    var voiceId = voiceInput ? String(voiceInput.value || '').trim() : '';
    if (voiceId) {
      if (!setItem('chat_voice_id_' + roleId, voiceId)) failed.push('voice');
    } else {
      removeItem('chat_voice_id_' + roleId);
    }

    if (failed.length) { toast(root, '角色偏好未完全保存 · STORAGE UNAVAILABLE'); return; }
    toast(root, '角色偏好已保存 · ' + String(((select.options[select.selectedIndex] || {}).textContent) || roleId));

    var client = cloudClient();
    if (client && typeof client.setCharacterAutonomy === 'function' && typeof client.getStatus === 'function') {
      try {
        var contactOn = isSwitchOn(root.querySelector('[data-role-own="contact"]'));
        client.getStatus().then(function (status) {
          if (!status || !status.deviceRegistered) return;
          return client.setCharacterAutonomy(roleId, contactOn);
        }).catch(function () {});
      } catch (e) {}
    }
  }

  /* ---------------- 09 角色聊天偏好子页（document 层三个签收开关） ----------------
   * 签收样机里的「继承全局聊天语言 / 继承全局音效 / 允许角色主动联系」
   * 原先没有任何事件与真实键。这里补齐角色选择、回填、保存；
   * 语义与 ChatPrefs 一致：角色键缺失 = 继承全局，显式值不被全局覆盖。
   */
  var ROLE_CHAT_SUB = 'sub-role-chat-preferences';
  var SOUND_KEYS = /^(none|ding|dong|bubble|pop|whoosh|ring|tri)$/;
  function roleChatSub() {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
    return document.getElementById(ROLE_CHAT_SUB);
  }
  function roleChatSelect() {
    var sub = roleChatSub();
    return sub ? sub.querySelector('select.sub-select') : null;
  }
  function roleChatPills() {
    var sub = roleChatSub();
    if (!sub) return [];
    return Array.prototype.slice.call(sub.querySelectorAll('.sub-toggle .toggle-pill'));
  }
  function setPillState(button, on) {
    if (!button) return;
    button.classList.toggle('on', !!on);
    button.setAttribute('aria-pressed', String(!!on));
  }
  function fillRoleChatSelect() {
    var select = roleChatSelect();
    if (!select) return [];
    var roles = rolesOf();
    var signature = roles.map(function (role) { return String(role.id); }).join('|');
    if (select.dataset.maoRoles !== signature) {
      while (select.firstChild) select.removeChild(select.firstChild);
      if (!roles.length) {
        var empty = document.createElement('option');
        empty.value = '';
        empty.textContent = '暂无可选角色';
        select.appendChild(empty);
      } else {
        roles.forEach(function (role) {
          var option = document.createElement('option');
          option.value = String(role.id);
          option.textContent = roleLabel(role) || String(role.id);
          select.appendChild(option);
        });
      }
      select.dataset.maoRoles = signature;
    }
    if (!select.value && roles.length) select.value = String(roles[0].id);
    return roles;
  }
  function hydrateRoleChatPrefs() {
    var select = roleChatSelect();
    var pills = roleChatPills();
    if (!select || pills.length < 3) return;
    var roleId = String(select.value || '');
    if (!roleId) return;
    var language = getItem('chat_reply_language_' + roleId);
    var sound = getItem('sound_char_' + roleId);
    var contact = getItem('chat_proactive_contact_' + roleId);
    setPillState(pills[0], !(language && /^(zh|en|ja|ko)$/.test(language)));
    setPillState(pills[1], !(sound != null && sound !== 'default' && SOUND_KEYS.test(sound)));
    setPillState(pills[2], contact === 'true');
  }
  function roleChatToast(message) {
    try {
      if (typeof global.toast === 'function') { global.toast(message); return; }
    } catch (e) {}
    if (typeof toast === 'function' && rootForToast) toast(rootForToast, message);
  }
  var rootForToast = null;
  function saveRoleChatPrefs() {
    var select = roleChatSelect();
    var pills = roleChatPills();
    if (!select || pills.length < 3) return;
    var roleId = String(select.value || '');
    if (!roleId) { roleChatToast('请选择角色'); return; }
    var failed = [];

    if (pills[0].classList.contains('on')) {
      removeItem('chat_reply_language_' + roleId);
    } else {
      var language = getItem('chat_reply_language');
      if (!/^(zh|en|ja|ko)$/.test(language || '')) language = 'zh';
      if (!setItem('chat_reply_language_' + roleId, language)) failed.push('language');
    }

    if (pills[1].classList.contains('on')) {
      removeItem('sound_char_' + roleId);
    } else {
      var sounds = getJSON('sound_settings', null);
      var receive = sounds && SOUND_KEYS.test(String(sounds.receive || '')) ? sounds.receive : 'bubble';
      if (!setItem('sound_char_' + roleId, receive)) failed.push('sound');
    }

    var contactOn = pills[2].classList.contains('on');
    if (!setItem('chat_proactive_contact_' + roleId, contactOn ? 'true' : 'false')) failed.push('contact');

    if (failed.length) { roleChatToast('角色聊天偏好未完全保存'); return; }
    roleChatToast('角色聊天偏好已保存');

    var client = cloudClient();
    if (contactOn && client && typeof client.setCharacterAutonomy === 'function' && typeof client.getStatus === 'function') {
      try {
        client.getStatus().then(function (status) {
          if (!status || !status.deviceRegistered) return;
          return client.setCharacterAutonomy(roleId, true);
        }).catch(function () {});
      } catch (e) {}
    }
  }
  function ensureRoleChatPrefs(root) {
    rootForToast = root || rootForToast;
    var sub = roleChatSub();
    if (!sub) return;
    fillRoleChatSelect();
    var pills = roleChatPills();
    pills.forEach(function (button, index) {
      if (!button.dataset.maoPill) button.dataset.maoPill = String(index);
    });
    if (sub.dataset.maoRoleChatBound !== '1') {
      sub.dataset.maoRoleChatBound = '1';
      var select = roleChatSelect();
      if (select) select.addEventListener('change', hydrateRoleChatPrefs, false);
      pills.forEach(function (button) {
        button.addEventListener('click', function (event) {
          event.preventDefault();
          button.classList.toggle('on');
          button.setAttribute('aria-pressed', String(button.classList.contains('on')));
        }, false);
      });
      // Capture the signed save button before its own preview toast handler.
      sub.addEventListener('click', function (event) {
        var target = event.target;
        if (!target || !target.closest || !target.closest('#roleChatSave')) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        saveRoleChatPrefs();
      }, true);
      try {
        var observer = new MutationObserver(function () {
          if (sub.classList.contains('active')) hydrateRoleChatPrefs();
        });
        observer.observe(sub, { attributes: true, attributeFilter: ['class'] });
      } catch (e) {}
    }
    if (sub.classList.contains('active')) hydrateRoleChatPrefs();
  }

  /* The signed 09 role subpage keeps a second, preview-only draft
   * (`chat_experience_settings:role`). Its click handler calls renderRolePage()
   * and resets every other control to that draft, which overwrites the real
   * keys hydrated by the bridge. Capture the controls before the signed
   * handler, toggle only the target, and re-hydrate real values whenever the
   * subpage opens. */
  function guardRolePanel(root) {
    var page = root.getElementById('rolePage');
    if (!page || page.dataset.maoRoleGuard === '1') return;
    page.dataset.maoRoleGuard = '1';
    page.addEventListener('click', function (event) {
      var target = event.target;
      if (!target || !target.closest) return;
      var inherit = target.closest('[data-role-inherit]');
      if (inherit) {
        event.preventDefault();
        event.stopPropagation();
        var key = String(inherit.getAttribute('data-role-inherit') || '');
        var on = !isSwitchOn(inherit);
        setSwitchState(inherit, on);
        var box = root.getElementById('role' + key.charAt(0).toUpperCase() + key.slice(1) + 'Override');
        if (box) box.hidden = on;
        return;
      }
      var own = target.closest('[data-role-own]');
      if (own) {
        event.preventDefault();
        event.stopPropagation();
        setSwitchState(own, !isSwitchOn(own));
        return;
      }
      var segment = target.closest('[data-role-segment] button');
      if (segment) {
        event.preventDefault();
        event.stopPropagation();
        var group = segment.parentElement;
        if (group) group.querySelectorAll('button').forEach(function (button) {
          button.classList.toggle('active', button === segment);
        });
      }
    }, true);
    page.addEventListener('change', function (event) {
      var target = event.target;
      if (target && target.closest && target.closest('#roleReceiveSound, #roleSendSound')) {
        event.stopPropagation();
      }
    }, true);
    function rehydrate() {
      setTimeout(function () { try { hydrateRolePanel(root); } catch (e) {} }, 0);
    }
    try {
      var observer = new MutationObserver(function () {
        if (page.classList.contains('active')) rehydrate();
      });
      observer.observe(page, { attributes: true, attributeFilter: ['class', 'inert'] });
    } catch (e) {}
    if (page.classList.contains('active')) rehydrate();
  }
  var RS_UI = 'roleScheduleBlock';
  var RS_STYLE_ID = 'roleScheduleStyle';
  function rsTime(value) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || '').trim());
  }
  function rsSetState(root, text) {
    var el = document.getElementById('rsState');
    if (el) el.textContent = String(text || '');
  }
  function rsFillRoleSelect(root) {
    var sel = document.getElementById('rsRole');
    if (!sel) return;
    var list = rolesOf();
    var keep = sel.value || activeRoleId();
    sel.textContent = '';
    list.forEach(function (role) {
      var opt = document.createElement('option');
      opt.value = String(role.id);
      opt.textContent = String(role.name || role.id);
      sel.appendChild(opt);
    });
    if (keep && list.some(function (role) { return String(role.id) === String(keep); })) sel.value = keep;
  }
  function rsReadWindow(root, a, b) {
    var start = String((document.getElementById(a) || {}).value || '').trim();
    var end = String((document.getElementById(b) || {}).value || '').trim();
    if (!start && !end) return [];
    if (!rsTime(start) || (!rsTime(end) && end !== '24:00')) throw new Error('时间必须为 HH:MM');
    return [{ start: start, end: end }];
  }
  var scheduleRead = null;
  function rsCurrent(ticket) {
    return ticket && ticket === scheduleRead && ticket.select === document.getElementById('rsRole') &&
      ticket.select.value === ticket.id && ticket.owner === global.__MAO_ACCOUNT_SCOPE__ &&
      (!ticket.owner || (ticket.owner.ready !== false && ticket.owner.maskId === ticket.mask));
  }
  function rsClock(windowValue, side) {
    if (!windowValue) return '';
    var minute = windowValue[side + 'Minute'];
    if (minute == null) {
      var text = windowValue[side];
      if (rsTime(text) || (side === 'end' && text === '24:00')) return text;
    } else if (Number.isInteger(minute) && minute >= 0 && minute <= (side === 'end' ? 1440 : 1439)) {
      return String(Math.floor(minute / 60)).padStart(2,'0') + ':' + String(minute % 60).padStart(2,'0');
    }
    throw new Error('已保存的作息格式异常');
  }
  function rsLoad(root) {
    var client = cloudClient();
    var sel = document.getElementById('rsRole');
    var roleId = sel ? String(sel.value || '') : '';
    var owner = global.__MAO_ACCOUNT_SCOPE__;
    var ticket = scheduleRead = {select:sel, id:roleId, owner:owner, mask:owner && owner.maskId};
    var controls = ['rsTimeZone','rsActiveStart','rsActiveEnd','rsBusyStart','rsBusyEnd',
      'rsAsleepStart','rsAsleepEnd','rsAway','rsSave'].map(function (id) { return document.getElementById(id); });
    controls.forEach(function (el) {
      if (!el) return;
      el.disabled = true;
      if (el.id === 'rsAway') el.checked = false;
      else if (el.id !== 'rsSave') el.value = '';
    });
    if (!client || typeof client.getCharacterSchedule !== 'function') { rsSetState(root, '云端客户端不可用'); return; }
    if (!roleId) { rsSetState(root, '没有可用的角色'); return; }
    rsSetState(root, '读取中…');
    return Promise.resolve().then(function () {
      if (rsCurrent(ticket)) return client.getCharacterSchedule(roleId);
    }).then(function (data) {
      if (!rsCurrent(ticket)) return;
      if (!data || typeof data.configured !== 'boolean' || (data.configured && (!data.schedule || !data.timeZone))) {
        throw new Error('未能确认作息数据');
      }
      var schedule = data.schedule || {};
      var values = [data.timeZone || 'Asia/Shanghai'];
      ['active','busy','asleep'].forEach(function (name) {
        var rows = schedule[name] == null ? [] : schedule[name];
        if (!Array.isArray(rows) || rows.some(function (row) { return !row; })) throw new Error('作息数据异常');
        values.push(rsClock(rows[0],'start'),rsClock(rows[0],'end'));
      });
      values.forEach(function (value,i) { controls[i].value = value; });
      controls[7].checked = schedule.away === true;
      ticket.schedule = schedule;
      controls.forEach(function (el) { el.disabled = false; });
      rsSetState(root, data.configured ? '已保存的作息' : '尚未保存 · 该角色不会进入云端调度');
    }).catch(function (e) {
      if (rsCurrent(ticket)) rsSetState(root, '读取失败：' + String((e && e.message) || '未知错误'));
    });
  }
  function rsSave(root) {
    var client = cloudClient();
    var sel = document.getElementById('rsRole');
    var roleId = sel ? String(sel.value || '') : '';
    if (!client || typeof client.setCharacterSchedule !== 'function') { rsSetState(root, '云端客户端不可用'); return; }
    if (!roleId) { rsSetState(root, '请选择角色'); return; }
    var ticket = scheduleRead;
    if (!rsCurrent(ticket) || !ticket.schedule || ticket.saving) return;
    var tz = String((document.getElementById('rsTimeZone') || {}).value || '').trim();
    if (!tz) { rsSetState(root, '请填写 IANA 时区'); return; }
    var schedule;
    try {
      schedule = {
        active: rsReadWindow(root, 'rsActiveStart', 'rsActiveEnd'),
        busy: rsReadWindow(root, 'rsBusyStart', 'rsBusyEnd'),
        asleep: rsReadWindow(root, 'rsAsleepStart', 'rsAsleepEnd'),
        away: !!(document.getElementById('rsAway') || {}).checked
      };
      if (!schedule.active.length) throw new Error('允许开始/结束为必填');
      ['active','busy','asleep'].forEach(function (name) {
        schedule[name] = schedule[name].concat((ticket.schedule[name] || []).slice(1));
      });
      if (Array.isArray(ticket.schedule.away) && !schedule.away) schedule.away = ticket.schedule.away;
    } catch (e) { rsSetState(root, String(e.message || e)); return; }
    var btn = document.getElementById('rsSave');
    if (btn) btn.disabled = true;
    rsSetState(root, '保存中…');
    ticket.saving = true;
    return Promise.resolve().then(function () {
      if (rsCurrent(ticket)) return client.setCharacterSchedule(roleId, tz, schedule);
    }).then(function (saved) {
      if (!rsCurrent(ticket)) return;
      if (!saved || saved.configured !== true) throw new Error('云端未确认保存');
      ticket.schedule = saved.schedule || schedule;
      rsSetState(root, '已保存到云端 · 需同时开启该角色的主动联系授权');
      toast(root, '可联系时段已保存');
    }).catch(function (e) {
      if (rsCurrent(ticket)) rsSetState(root, '保存失败：' + String((e && e.message) || e || '未知错误'));
    }).then(function () { ticket.saving = false; if (btn && rsCurrent(ticket)) btn.disabled = false; });
  }
  function rsBuild(root, sub) {
    if (!document.getElementById(RS_STYLE_ID)) {
      var style = document.createElement('style');
      style.id = RS_STYLE_ID;
      style.textContent =
        '#roleScheduleBlock{margin-top:20px;border-top:1px solid var(--line,rgba(0,0,0,.12));padding-top:14px}' +
        '#roleScheduleBlock>summary{list-style:none;cursor:pointer;font:10px var(--mono,"Courier New",monospace);letter-spacing:1.4px;color:var(--muted,#888);padding:4px 0}' +
        '#roleScheduleBlock>summary::-webkit-details-marker{display:none}' +
        '#roleScheduleBlock .rs-note{font:11px var(--serif,serif);line-height:1.7;color:var(--muted,#888);margin:10px 0 0}' +
        '#roleScheduleBlock .rs-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px 12px;margin-top:12px}' +
        '#roleScheduleBlock label{display:flex;flex-direction:column;gap:5px;min-width:0}' +
        '#roleScheduleBlock label>span{font:9px var(--mono,"Courier New",monospace);letter-spacing:1px;color:var(--muted,#888)}' +
        '#roleScheduleBlock input[type=text],#roleScheduleBlock select{width:100%;min-height:34px;border:1px solid var(--line,rgba(0,0,0,.14));background:transparent;border-radius:8px;padding:0 10px;font:13px var(--serif,serif);color:var(--ink,#111)}' +
        '#roleScheduleBlock .rs-check{flex-direction:row;align-items:center;gap:8px;margin-top:12px}' +
        '#roleScheduleBlock .rs-check input{width:14px;height:14px}' +
        '#roleScheduleBlock .rs-actions{display:flex;align-items:center;gap:12px;margin-top:14px;flex-wrap:wrap}' +
        '#roleScheduleBlock .rs-save{font:10px var(--mono,"Courier New",monospace);letter-spacing:1.2px;color:var(--ink,#111);min-height:32px}' +
        '#roleScheduleBlock .rs-state{font:9px var(--mono,"Courier New",monospace);letter-spacing:.5px;color:var(--muted,#888);line-height:1.5}';
      sub.appendChild(style);
    }
    var wrap = document.createElement('details');
    wrap.id = RS_UI;
    wrap.innerHTML =
      '<summary>可联系时段 · CONTACT WINDOW</summary>' +
      '<div class="rs-grid">' +
      '<label><span>角色</span><select id="rsRole"></select></label>' +
      '<label><span>时区（IANA）</span><input id="rsTimeZone" type="text" placeholder="Asia/Shanghai" autocomplete="off" spellcheck="false"></label>' +
      '<label><span>允许开始</span><input id="rsActiveStart" type="text" inputmode="numeric" placeholder="08:00" autocomplete="off"></label>' +
      '<label><span>允许结束</span><input id="rsActiveEnd" type="text" inputmode="numeric" placeholder="23:00" autocomplete="off"></label>' +
      '<label><span>忙碌开始（可选）</span><input id="rsBusyStart" type="text" inputmode="numeric" placeholder="HH:MM" autocomplete="off"></label>' +
      '<label><span>忙碌结束（可选）</span><input id="rsBusyEnd" type="text" inputmode="numeric" placeholder="HH:MM" autocomplete="off"></label>' +
      '<label><span>休息开始（可选）</span><input id="rsAsleepStart" type="text" inputmode="numeric" placeholder="HH:MM" autocomplete="off"></label>' +
      '<label><span>休息结束（可选）</span><input id="rsAsleepEnd" type="text" inputmode="numeric" placeholder="HH:MM" autocomplete="off"></label>' +
      '</div>' +
      '<label class="rs-check"><input id="rsAway" type="checkbox"><span>当前设为外出</span></label>' +
      '<div class="rs-actions"><button id="rsSave" class="rs-save" type="button">保存到云端</button><span id="rsState" class="rs-state"></span></div>' +
      '<p class="rs-note">允许时段为必填；忙碌与休息可留空。跨午夜可写 22:00 → 06:00。未保存有效作息的角色不会进入云端调度。</p>';
    var body = sub.querySelector('.subpage-body') || sub;
    body.appendChild(wrap);
  }
  function ensureRoleSchedule(root) {
    if (!root || typeof document.getElementById !== 'function') return;
    var sub = document.getElementById('sub-role-chat-preferences');
    if (!sub) return;
    if (!sub.querySelector('#' + RS_UI)) rsBuild(root, sub);
    rsFillRoleSelect(root);
    if (sub.dataset.maoRsBound === '1') return;
    sub.dataset.maoRsBound = '1';
    if (sub.classList.contains('active')) rsLoad(root);
    var sel = document.getElementById('rsRole');
    if (sel) sel.addEventListener('change', function () { rsLoad(root); }, false);
    var btn = document.getElementById('rsSave');
    if (btn) btn.addEventListener('click', function (event) { event.preventDefault(); rsSave(root); }, false);
    try {
      var obs = new MutationObserver(function () {
        if (sub.classList.contains('active')) rsLoad(root);
      });
      obs.observe(sub, { attributes: true, attributeFilter: ['class'] });
    } catch (e) {}
  }

  var SYNC = {
    // Voice credentials are committed only by the dedicated save actions.
    '04': sync04,
    '08': sync08,
    '10': sync10
  };

  function prepare(key, root) {
    // 脚本执行前：把真实键并入签收页自身键，让签收页自己的 readState 读到真实值。
    try {
      if (key === '04') hydrate04();
      else if (key === '08') hydrate08();
      else if (key === '10') hydrate10();
    } catch (e) {}
  }
  // Only the loopback design review can run the archived, in-memory script alone.
  var labelStyle = 'position:fixed;top:env(safe-area-inset-top,0px);left:50%;transform:translateX(-50%);font:12px/20px monospace;color:#fff;background:#333;padding:0 6px;text-decoration:none;z-index:9999';
  function accountPreview(key) {
    if (key !== '01' || global.location.hostname !== '127.0.0.1') return false;
    var mode = new URLSearchParams(global.location.search).get('r3');
    // 4410 is the dedicated offline design review server. Never fall back on API errors.
    return mode === 'fixture' || (mode === null && global.location.port === '4410');
  }
  function after(key, root, switches) {
    if (accountPreview(key)) {
      var label = document.createElement('a');
      label.textContent = '测试模式 · 原稿演示';
      label.href = '?r3=live';
      label.title = '返回正常入口';
      label.style.cssText = labelStyle;
      root.appendChild(label);
      return;
    }
    // 脚本执行后：直接回填控件（03/01/02 的签收页不读自身键）。
    try {
      if (key === '01') {
        hydrate01(root);
        hydrate01Account(root);
        if (global.location.origin === 'http://127.0.0.1:4410') {
          var demo = document.createElement('a');
          demo.href = '?r3=fixture';
          demo.textContent = '查看原稿测试模式';
          demo.style.cssText = labelStyle;
          root.appendChild(demo);
        }
      }
      else if (key === '02') { hydrate02(root,switches); installProfileControls(root, switches); }
      else if (key === '08') { ensureMcpClient().then(function(){if(!hydrate08()) {toast(root,'现有服务地址可能含敏感参数或数据异常，保留原配置；请在连接管理页检查。');return;} if(switches&&typeof switches.refreshServices==='function')switches.refreshServices();}).catch(function(){toast(root,'MCP 组件未就绪，暂不保存服务地址。');}); }
      else if (key === '03') { hydrate03(root); bindVoice(root,switches); bindLocalRoleSpeech03(root); }
      else if (key === '05') hydrate05(root);
      else if (key === '09') { fillRoleSelect(root); hydrateRolePanel(root); }
      else if (key === '04') {
        if (switches) cloudControls.set(root, switches);
        hydrate04Cloud(root);
      }
    } catch (e) {}
  }
  function ensureShellHeaderClearance(key, root) {
    if (!root || root.querySelector('style[data-mao-shell-clearance]')) return;
    var css = ':host{overflow-y:auto!important;overflow-x:hidden!important;-webkit-overflow-scrolling:touch}';
    if (key === '01') {
      // Match R3's full-size integration frame and its navigation clearance.
      css += ':host{position:absolute!important;inset:0!important;transform:none!important}' +
        "\n      :host{width:100%;min-width:0;}\n      :host{overflow-x:hidden!important;}\n      ::-webkit-scrollbar{display:none!important}*{scrollbar-width:none!important}\n      .page,.shell{max-width:100%!important;}\n    .page,.shell{padding-top:calc(84px + env(safe-area-inset-top))!important;} .subpage{padding-top:calc(84px + env(safe-area-inset-top))!important;}" +
        ':host{overflow:hidden!important}.page{height:100dvh;overflow-y:auto}#avatarButton{background-color:#dedede}' +
        '.identity-id,.device-copy,.row-value{overflow-wrap:anywhere;min-width:0}' +
        '.identity-id{cursor:pointer}.glass-panel{max-height:100%;overflow-y:auto}';
    }
    if (key >= '02' && key <= '09') {
      // Only the top-level document is under INDEX. Full-screen child panels
      // hide INDEX and already own their original 20/22px + safe-area header.
      css += '.page,.shell{padding-top:calc(84px + env(safe-area-inset-top))!important}';
      // A standalone workbench destination is not beneath the settings INDEX header.
      // Preserve the signed inner design; only restore its own safe-area padding.
      if (key === '05') {
        var workbenchQuery = new URLSearchParams(global.location.search);
        var standaloneSub = workbenchQuery.get('sub');
        var workbenchEditors = {'icon-manager':'#iconsPage','font-manager':'#fontsPage','theme-manager':'#scopePage','desktop-display':'#desktopPage'};
        if (workbenchQuery.get('workbench') === '1' && Object.prototype.hasOwnProperty.call(workbenchEditors,standaloneSub)) {
          var editorId = workbenchEditors[standaloneSub];
          css += editorId+'{padding-top:calc(20px + env(safe-area-inset-top,0px))!important;padding-bottom:calc(26px + env(safe-area-inset-bottom,0px))!important;scroll-padding-bottom:calc(26px + env(safe-area-inset-bottom,0px));}';
        }
      }
      if (key === '02') css += '.holo-list{max-height:65dvh;overflow:auto}.holo-option{max-width:100%;overflow-wrap:anywhere}.provider-trigger{min-width:0;overflow-wrap:anywhere}';
    }
    if (key >= '10' && key <= '13') css += '.topbar{margin-top:58px!important}';
    if (key === '10' || key === '12' || key === '13') {
      css += '#backBtn[data-mao-real-back="1"]{visibility:hidden!important;pointer-events:none!important}';
    }
    if (!css) return;
    var st = document.createElement('style');
    st.setAttribute('data-mao-shell-clearance', '1');
    st.textContent = css;
    root.appendChild(st);
  }
  function bindScopedUploadedFont(root) {
    var host = root && root.host;
    if (!host || root.querySelector('style[data-mao-uploaded-font-style]')) return;
    var style = document.createElement('style');
    style.setAttribute('data-mao-uploaded-font-style', '1');
    var textSelectors = ['h1', 'h2', 'h3', 'p', 'button', 'a', 'label', 'summary', 'li',
      'strong', 'span', 'small', 'em', 'td', 'th', 'input[type="text"]', 'textarea', 'select',
      '.row-label', '.scr-title', '.nav-title', '.section-title', '.field-label'];
    style.textContent = textSelectors.map(function (selector) {
      return ':host([data-mao-uploaded-font]) ' + selector +
        ':not([class*="icon"]):not([class*="Icon"]):not([aria-hidden="true"])';
    }).join(',') + '{font-family:"MAOMAOUserFont",var(--serif,serif)!important}';
    style.textContent += ':host([data-mao-uploaded-font]) #fontPreviewCn,:host([data-mao-uploaded-font]) #fontPreviewEn{font-family:"MAOMAOUserFont",var(--serif,serif)!important}';
    root.appendChild(style);
    function syncScopedFont() {
      if (document.documentElement.hasAttribute('data-mao-uploaded-font')) {
        host.setAttribute('data-mao-uploaded-font', '1');
      } else {
        host.removeAttribute('data-mao-uploaded-font');
      }
    }
    global.addEventListener('mao:uploaded-font', syncScopedFont);
    syncScopedFont();
  }
  function bind(key, root) {
    ensureShellHeaderClearance(key, root);
    if (accountPreview(key)) return;
    bindScopedUploadedFont(root);
    if (key === '08') {
      bind08(root);
    }
    if (key === '02') {
      var translations = {
        'SYSTEM TERMINAL':'系统终端','AI ENDPOINT':'AI 接口','SWITCH':'切换预设',
        'ACTIVE PROFILE':'当前预设','MULTI PROVIDER':'多服务商','CONNECTION':'连接',
        'ENDPOINT CONFIG':'接口配置','BASE URL':'服务地址','SECURED':'密钥已隐藏',
        'DEFAULT MODEL':'默认模型','PARAMETERS':'参数','GENERATION CONTROL':'生成控制',
        'TEMPERATURE':'采样温度，越高回复越随机','RANDOMNESS':'随机程度',
        'MAX TOKENS':'最大输出长度','TOKENS':'词元','DIAGNOSTICS':'诊断',
        'TEST GENERATION':'测试生成','NETWORK TEST':'网络测试','PING':'测试连接','AWAITING TEST':'等待测试',
        'PING / LIVE API REQUEST':'测试将发送真实接口请求','SAVE CONFIG':'保存配置',
        'KEYS STAY ON THIS DEVICE · CONNECTION TESTS SEND REAL REQUESTS':'密钥保存在本机，连接测试会发送真实请求',
        'SELECT PROVIDER / API PROFILE':'选择服务商或预设','CLOSE':'关闭'
      };
      root.addEventListener('click', function (event) {
        var label = event.target.closest('span,button,small,p,div');
        if (!label || label.children.length || label.closest('.holo-option,.provider-name,#toast')) return;
        var key = label.textContent.toUpperCase().replace(/[\[\]]/g,'').trim().replace(/^\d+\s*\/\s*/, '');
        if (Object.hasOwn(translations,key)) toast(root,translations[key]);
      },true);
      // 捕获阶段接管：签收页的 PING 是本地假计时器，保存只弹预览提示；改为真实接口。
      root.addEventListener('click', function (event) {
        var target = event.target;
        if (!target || !target.closest) return;
        if (target.closest('#pingButton')) {
          event.stopImmediatePropagation();
          event.preventDefault();
          if (!target.closest('#pingButton').disabled) ping02(root);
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
      if (nameForm) nameForm.addEventListener('submit', function (event) {
        var value = inputValue(root, 'nameInput').trim();
        if (value.length < 2 || value.length > 24) return; // Signed form owns validation.
        event.preventDefault();
        event.stopImmediatePropagation();
        saveName01(root);
      }, true);
      var emailForm = root.getElementById('emailForm');
      emailForm.addEventListener('submit', function (event) {
        event.preventDefault();
        event.stopImmediatePropagation();
        emailForm.querySelector('.form-error').textContent = '当前服务不支持绑定或修改邮箱，未保存。';
      }, true);
      var avatarInput = root.getElementById('avatarInput');
      if (avatarInput) {
        // Capture phase is required: the signed page clears input.value at the
        // end of its own bubble listener, so a bubble listener here would see an
        // empty FileList and silently never persist the avatar.
        avatarInput.addEventListener('change', function (event) {
          var file = event.target && event.target.files && event.target.files[0];
          event.stopImmediatePropagation();
          event.target.value = '';
          saveAvatar01(root, file);
        }, true);
      }
      // 真实密码修改：接管签收页的预览分支。
      root.addEventListener('submit', function (event) {
        var form = event.target;
        if (!form || form.id !== 'passwordForm') return;
        event.preventDefault();
        event.stopImmediatePropagation();
        submitPassword(root, form);
      }, true);
      // 退出登录：签收页第二次点击才进入真实退出。
      root.addEventListener('click', function (event) {
        var target = event.target;
        if (!target || !target.closest) return;
        var logout = target.closest('#logoutButton');
        if (!logout) return;
        var main = logout.querySelector('.logout-main');
        if (!main || main.textContent.trim() !== 'CONFIRM LOG OUT') return;
        event.stopImmediatePropagation();
        event.preventDefault();
        logoutAccount(root);
      }, true);
      // 设备 / 会话撤销：真实接口。列表由真实数据重建，按钮不再依赖签收页的预览处理器，
      // 因此确认态（二次点击）也由桥统一接管，避免「新按钮点了没反应」。
      root.addEventListener('click', function (event) {
        var target = event.target;
        if (!target || !target.closest) return;
        var button = target.closest('#deviceList .revoke');
        if (!button) return;
        event.stopImmediatePropagation();
        event.preventDefault();
        if (button.dataset.confirm !== 'yes') {
          button.dataset.confirm = 'yes';
          button.textContent = '[ CONFIRM ]';
          clearTimeout(button._v9ConfirmTimer);
          button._v9ConfirmTimer = setTimeout(function () {
            button.dataset.confirm = '';
            button.textContent = '[ REVOKE ]';
          }, 3000);
          return;
        }
        button.dataset.confirm = '';
        revokeAccountEntry(root, button);
      }, true);
      return;
    }
    if (key === '04') {
      // 通知权限必须在用户手势内请求（异步 setTimeout 会失去手势上下文）。
      root.addEventListener('click', function (event) { requestNotifyOnClick(root, event); }, false);
      // 云端真实链路：捕获阶段接管，先挡掉签收页的本地假计时器/假配对码/假诊断，
      // 再走 MaomaoCloud 真实接口；只有真实结果才允许落屏。
      root.addEventListener('click', function (event) {
        var target = event.target;
        if (!target || !target.closest) return;
        var action = null;
        if (target.closest('#pushSwitch')) action = 'push';
        else if (target.closest('#testNotify')) action = 'test';
        else if (target.closest('#generateCode') || target.closest('#generateCodeSub')) action = 'pair';
        else if (target.closest('#runDiagnostics')) action = 'diag';
        if (!action) return;
        event.stopImmediatePropagation();
        event.preventDefault();
        if (action === 'push') toggleCloudPush(root);
        else if (action === 'test') runLocalNotificationTest(root);
        else if (action === 'pair') requestPairingCode(root);
        else runCloudDiagnostics(root);
      }, true);
      // 断开确认：签收页负责关闭确认层，桥在冒泡后执行真实断开。
      root.addEventListener('click', function (event) {
        var target = event.target;
        if (!target || !target.closest) return;
        if (target.closest('#confirmNext')) disconnectCloud(root);
      }, false);
      bind04(root);
      bindCloudDeviceArchive(root);
      bindCloudPreview04(root);
      explainLocalAutomationScope(root);
    }
    if (key === '05') {
      var avatarRuntime = window.MaoAvatarAppearance;
      var motionRow = root.getElementById('motionSwitch')?.closest('.row');
      if (avatarRuntime && motionRow && !root.getElementById('ownAvatarGraySwitch')) {
        motionRow.insertAdjacentHTML('afterend',
          '<div class="row"><div class="row-head"><span class="row-name">聊天外的本人头像灰滤镜</span>' +
          '<div class="switch-wrap"><span class="switch-state" id="ownAvatarGrayState" aria-hidden="true"></span>' +
          '<button class="switch" id="ownAvatarGraySwitch" type="button" role="switch" aria-label="聊天外的本人头像灰滤镜" aria-describedby="ownAvatarGrayHint"></button>' +
          '</div></div><span class="row-note" id="ownAvatarGrayHint">只影响聊天外的本人及面具头像。聊天头像统一跟随个人功能里的 02 灰度滤镜；不改头像文件。</span></div>');
        var avatarToggle = root.getElementById('ownAvatarGraySwitch');
        var avatarState = root.getElementById('ownAvatarGrayState');
        var paintAvatarSwitch = function () {
          var enabled = avatarRuntime.isEnabled();
          avatarToggle.classList.toggle('on', enabled);
          avatarToggle.setAttribute('aria-checked', String(enabled));
          avatarState.textContent = enabled ? 'ON' : 'OFF';
        };
        avatarToggle.addEventListener('click', function () {
          if (!avatarRuntime.setEnabled(!avatarRuntime.isEnabled())) {
            toast(root, '头像滤镜未保存，请重试');
          }
          paintAvatarSwitch();
        });
        window.addEventListener('mao:avatar-appearance', paintAvatarSwitch);
        window.addEventListener('pageshow', paintAvatarSwitch);
        paintAvatarSwitch();
      }
      // Signed archive's old preview-only wording predates real persistence.
      // Keep the original layout and labels' type styles; reflect the actual contract.
      var fontIntro = root.querySelector('#fontsPage .subnote');
      if (fontIntro) fontIntro.textContent = '上传有效字体文件后自动保存并应用，刷新仍保留。中文、英文字体、字号与字重可在此预览，点击保存后全局生效。';
      var fontFooter = root.querySelector('#fontsPage .subsave span');
      if (fontFooter) fontFooter.textContent = 'TYPE SETTINGS / GLOBAL';
      // 字体预设保存：中文家族 + 英文数字家族 + 字重 → 全局运行时消费
      bindFontRestore(root);
      var sizeRange = root.getElementById('fontSize');
      var fontOwner = global.__MAO_ACCOUNT_SCOPE__?.accountId || '';
      var openedSize = readBaseSize05();
      function resetSizeDraft() {
        fontOwner = global.__MAO_ACCOUNT_SCOPE__?.accountId || '';
        if (!sizeRange) return;
        openedSize = readBaseSize05();
        sizeRange.value = openedSize;
        sizeRange.dispatchEvent(new Event('input', {bubbles:true}));
      }
      root.querySelector('[data-open="fontsPage"]')?.addEventListener('click', resetSizeDraft);
      sizeRange?.addEventListener('keydown',function(event){
        if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) event.stopPropagation();
      });
      // A vertical native pan can begin on the slider. Revert any tentative
      // thumb movement once scrolling wins; horizontal drags stay native.
      var touchSize = null;
      sizeRange?.addEventListener('touchstart',function(e){
        var t=e.touches[0];touchSize=t?{x:t.clientX,y:t.clientY,value:sizeRange.value,vertical:false}:null;
      },{passive:true});
      sizeRange?.addEventListener('touchmove',function(e){
        var t=e.touches[0];if(!t||!touchSize)return;
        var dy=Math.abs(t.clientY-touchSize.y),dx=Math.abs(t.clientX-touchSize.x);
        if(dy>8 && dy>dx*1.25)touchSize.vertical=true;
      },{passive:true});
      function finishSizeTouch(cancel){
        if(touchSize && (cancel || touchSize.vertical)){
          sizeRange.value=touchSize.value;sizeRange.dispatchEvent(new Event('input',{bubbles:true}));
        }
        touchSize=null;
      }
      sizeRange?.addEventListener('touchend',function(){finishSizeTouch(false);},{passive:true});
      sizeRange?.addEventListener('touchcancel',function(){finishSizeTouch(true);},{passive:true});
      var fontsSave = root.querySelector('#fontsPage [data-save-close]');
      if (fontsSave) fontsSave.textContent = '[ SAVE ]';
      if (fontsSave) fontsSave.addEventListener('click', function (event) {
        var selected = root.querySelectorAll('#fontsPage [data-font].selected');
        var cn = '', latin = '';
        for (var i = 0; i < selected.length; i++) {
          var value = String(selected[i].dataset.font || '');
          if (CN_FONTS.indexOf(value) >= 0) cn = value;
          else if (LATIN_FONTS.indexOf(value) >= 0) latin = value;
        }
        var weight = root.getElementById('fontWeight');
        var w = weight && /^(300|400|500|600)$/.test(String(weight.value)) ? String(weight.value) : null;
        if (!cn && !latin && w === '300' && !getItem('custom_font_weight')) w = null;
        var n=Number(sizeRange?.value), entries=[['custom_font_family',cn||null],['custom_font_latin',latin||null],['custom_font_weight',w]];
        var scope=global.__MAO_ACCOUNT_SCOPE__, mirror=getJSON('appearance_settings',null);
        if (!Number.isInteger(n) || n<12 || n>24 || (scope?.accountId||'')!==fontOwner ||
            (getItem('appearance_settings')!==null && (!mirror || typeof mirror!=='object' || Array.isArray(mirror)))) {
          event.preventDefault();event.stopImmediatePropagation();toast(root,'字号未保存，请重新打开字体管理');return;
        }
        if (openedSize !== readBaseSize05()) {
          event.preventDefault();
          event.stopImmediatePropagation();
          toast(root,'字号已在其他页面更改，本次未保存。请返回并重新打开字体管理。');
          return;
        }
        entries.push(['font_size_global',String(n)]);
        entries.push(['appearance_settings',JSON.stringify(Object.assign({},mirror||{},{fontSize:String(n)}))]);
        if (!writeSelection(entries)) {
          event.preventDefault();event.stopImmediatePropagation();toast(root,'字体预设未保存，请检查本机存储');
        }
      },true);
      if (fontsSave) fontsSave.addEventListener('click',function(){
        global.MAOMAOFontRuntime?.refreshSize?.();
        toast(root,'字体设置已保存 · 换页后全局生效');
      });
      var desktopSave = root.querySelector('#desktopPage [data-save-close]');
      if (desktopSave) desktopSave.addEventListener('click',function (event) {
        var opacity = root.getElementById('opacityRange');
        var density = root.querySelector('#desktopPage [data-density].selected');
        var o = opacity && /^\d+$/.test(String(opacity.value)) ? String(opacity.value) : null;
        var d = density && density.dataset.density ? String(density.dataset.density) : null;
        if (!writeSelection([['home_desktop_opacity',o],['home_icon_density',d]])) {
          event.preventDefault();event.stopImmediatePropagation();toast(root,'桌面布局未保存，请检查本机存储');
        }
      },true);
      if (desktopSave) desktopSave.addEventListener('click',function(){toast(root,'桌面布局已保存 · 返回桌面即可生效');});
      bindAppearanceScope05(root);
      installDesktopIconArchiveOnOpen(root);
      var selectedIcon = '';
      root.addEventListener('click', function (event) {
        var target = event.target;
        if (!target || !target.closest) return;
        // The existing + has always been a preview-only material picker.
        // Keep its listener and picker untouched, but do not carry a previous
        // row's real-write target into this unrelated action.
        if (target.closest('#iconImportButton')) { selectedIcon = ''; return; }
        var iconRow = target.closest('[data-icon-item]');
        if (iconRow) { selectedIcon = String(iconRow.dataset.iconItem || ''); return; }
        var clearWall = target.closest('[data-reset-wall]');
        if (clearWall) { clearWallSlot(root, String(clearWall.dataset.resetWall || '')); }
      }, true);
      var iconInput = root.getElementById('iconItemFile');
      if (iconInput) {
        iconInput.addEventListener('change', function (event) {
          var file = event.target && event.target.files && event.target.files[0];
          if (iconInput) iconInput.value = '';
          if (!file || !selectedIcon) return;
          var editor=iconArchiveEditors.get(root);if(editor)editor(selectedIcon,file);else saveIconFile(root,selectedIcon,file,'').catch(function(){});
        }, false);
      }
      var fontInput = root.getElementById('fontFile');
      if (fontInput) {
        // The signed page also has a preview-only change listener. Reject
        // impossible files in capture phase so its async FontFace failure
        // cannot overwrite the actionable size/type message below.
        fontInput.addEventListener('change', function (event) {
          var file = event.target && event.target.files && event.target.files[0];
          if (!file) return;
          var name = String(file.name || '');
          if (/\.(ttf|otf|woff2?)$/i.test(name) && file.size <= 30 * 1024 * 1024) return;
          event.stopImmediatePropagation();
          fontInput.value = '';
          toast(root, /\.(ttf|otf|woff2?)$/i.test(name)
            ? 'FONT TOO LARGE · MAX 30 MB'
            : 'UNSUPPORTED FONT · TTF / OTF / WOFF ONLY');
        }, true);
        fontInput.addEventListener('change', function (event) {
          var file = event.target && event.target.files && event.target.files[0];
          if (!file) return;
          saveCustomFont(root, file);
        }, false);
      }
      root.querySelectorAll('.wall-slot input[type=file]').forEach(function (input) {
        input.addEventListener('change', function (event) {
          var file = event.target && event.target.files && event.target.files[0];
          var slot = input.closest('.wall-slot');
          if (!file || !slot) return;
          saveWallSlot(root, String(slot.dataset.slot || ''), file);
        }, false);
      });
      return;
    }
    if (key === '09') {
      var roleSelect = root.getElementById('roleSelect');
      if (roleSelect) roleSelect.addEventListener('change', function () { hydrateRolePanel(root); }, false);
      var saveRole = root.querySelector('[data-save="role"]');
      if (saveRole) saveRole.addEventListener('click', function () { saveRolePanel(root); }, false);
    }
    // Stage 11: signed subpages 10/12/13 were standalone previews. Their
    // header BACK buttons either called history.back() (leaving Settings
    // entirely) or only showed a toast, so they never returned to the
    // launchpad. Route them to the real System Terminal index action.
    if (key === '10' || key === '12' || key === '13') {
      var pageBack = root.getElementById('backBtn');
      if (pageBack && pageBack.dataset.maoRealBack !== '1') {
        pageBack.dataset.maoRealBack = '1';
        pageBack.addEventListener('click', function (event) {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (typeof global.backToIndex === 'function') {
            global.backToIndex();
          } else if (global.history && typeof global.history.back === 'function') {
            global.history.back();
          }
        }, true);
      }
    }
    if (key === '13') {
      // Signed page only showed a toast telling the user the path exists.
      // Open the actual API log viewer that is already shipped in tools/.
      var logInfo = root.getElementById('apiLogsInfo');
      if (logInfo && logInfo.dataset.maoRealLogs !== '1') {
        logInfo.dataset.maoRealLogs = '1';
        logInfo.addEventListener('click', function (event) {
          event.preventDefault();
          event.stopImmediatePropagation();
          global.location.href = new URL('../tools/api-logs.html', global.location.href).href;
        }, true);
      }
    }
    // 角色可联系时段：签收子页缺控件，桥在子页内注入并接真实 GET/PUT。幂等，13 屏都尝试。
    ensureRoleSchedule(root);
    ensureRoleChatPrefs(root);
    guardRolePanel(root);
    var handler = SYNC[key];
    if (!handler) return;
    // 签收页自身已写自身键；冒泡后同步到应用真实键（幂等，仅在页面状态变化时触发）。
    function flush() { setTimeout(function () { try { handler(root); } catch (e) {} }, 0); }
    root.addEventListener('click', flush, false);
    root.addEventListener('change', flush, false);
    root.addEventListener('submit', flush, false);
  }

  function inspectSafeConfig(value) {
    if (!value || typeof value !== 'object') return value;
    var copy = Object.assign({}, value);
    // Debug snapshots may be inspected or copied by diagnostics; never expose
    // the raw API key. Keep only whether one exists.
    if (Object.prototype.hasOwnProperty.call(copy, 'apiKey')) {
      copy.apiKey = copy.apiKey ? '[REDACTED]' : '';
    }
    return copy;
  }
  global.MAOMAO_V9_BRIDGE = {
    ensureShellHeaderClearance: ensureShellHeaderClearance,
    saveAppearance05: function (data) {
      if (!data || COLOR_MODES.indexOf(data.theme)<0 || !/^\d+$/.test(String(data.fontSize))) return false;
      // The parent Save owns appearance, not the font editor's unsaved draft.
      var saved = writeSelection([['appearance_settings',JSON.stringify(Object.assign({},data,{fontSize:readBaseSize05()}))],['maomao_color_mode',data.theme]]);
      if (saved) global.MAOMAOFontRuntime?.refreshSize?.();
      return saved;
    },
    experience09: readExperience09,
    commitExperience09: commitExperience09,
    experienceProfileVersion: captureExperienceVersion,
    refreshProfile02: function(root) { if (root && endpointControls.has(root) && displayedProfiles.get(root)!==profileIdentity()) hydrate02(root,endpointControls.get(root)); },
    prepare: prepare,
    after: after,
    bind: bind,
    // 供核验脚本只读探测
    inspect: function () {
      return {
        api: inspectSafeConfig(currentApiMirror()),
        tts: inspectSafeConfig(ttsConfig()),
        experience: getJSON(EXP_KEY, null),
        call: getJSON('call_settings', null),
        profile: readProfile(),
        account: { loaded: ACCOUNT.loaded, error: ACCOUNT.error, username: ACCOUNT.me ? ACCOUNT.me.username : '', devices: ACCOUNT.deviceIds, sessions: ACCOUNT.sessionIds },
        cloud: { ready: CLOUD.ready, autonomy: CLOUD.autonomy, status: CLOUD.status }
      };
    }
  };
})(window);
