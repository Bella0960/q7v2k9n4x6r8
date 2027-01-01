/* MAOMAO 独立记忆空间 V5 — 真实业务接入层
 *
 * 视觉母版：mao-memory-original-plus-v5.html（SHA-256 4766f0d9…ecc1e9，D:\MAOMAO\handoff）
 * 视觉文件本身零改动；本文件只做数据源与业务接线。
 *
 * 数据与能力全部取自既有实现，不新造记忆引擎：
 *   PhoneStorage.getCharacters / getGroups           角色与群
 *   PhoneStorage.getMemories / saveMemories          记忆读写（chat_memories_<roleId>）
 *   PhoneStorage.getChatHistory                      聊天记录
 *   PhoneStorage.getMemoryArchiveEntries             归档视图（含隐藏条目过滤）
 *   PhoneStorage.beginMemorySummary                  整理原子提交（失败回滚 + 账号校验）
 *   PhoneStorage.getMemoryArchive / recoverMemorySummary
 *   MemoryRecall.cleanText / getMemoriesResult / upsertMemory / readSummaryMemories / mergeSummaryItems
 *   PhoneAPI.complete                                总结 / 合并的模型调用
 *
 * 账号隔离由 mao-account-scope 的 localStorage 作用域前缀负责；角色隔离由 roleId 键负责。
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var CAT_ZH = { key: '关键事件', plot: '剧情', detail: '生活细节', anniversary: '纪念日', preference: '互动偏好' };
  var CAT_FROM_LEGACY = { '剧情': 'plot', '关键事件': 'key', '生活细节': 'detail', '纪念日': 'anniversary', '互动偏好': 'preference', '偏好': 'preference', '背景': 'detail', '事件': 'key' };
  var CAT_ORDER = [['plot', '剧情'], ['key', '关键事件'], ['detail', '生活细节'], ['anniversary', '纪念日'], ['preference', '互动偏好']];
  var STATUS_EN = { fixed: 'FIXED', pending: 'PENDING', confirmed: 'CONFIRMED' };
  var STATUS_ZH = { fixed: '已固定', pending: '待确认', confirmed: '已确认' };
  var STATUS_ORDER = { fixed: 0, pending: 1, confirmed: 2 };

  var UI_KEY = 'mao_memory_space_ui_v1';
  var SUM_KEY = 'memory_summary_config';
  var SUM_DEFAULTS = { mode: 'separate', turns: 20, minChars: 100, maxOutput: 500, coreThreshold: 70, longThreshold: 50, coreMax: 200, longMax: 500 };

  var S = window.PhoneStorage || {};
  var R = window.MemoryRecall || {};

  /* ---------------- 基础工具 ---------------- */

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function attr(value) { return esc(value).replace(/'/g, '&#39;').replace(/`/g, '&#96;'); }
  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (raw == null) return fallback;
      var parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (e) { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function mmdd(ts) {
    var n = Number(ts);
    if (!n) return '—';
    var d = new Date(n);
    if (isNaN(d.getTime())) return '—';
    return pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
  }
  function stamp(ts) {
    var n = Number(ts);
    if (!n) return '无时间';
    var d = new Date(n);
    if (isNaN(d.getTime())) return '无时间';
    return pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  var statusTimer = null;
  function say(message) {
    var el = $('status');
    if (!el) return;
    el.textContent = message;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(function () { el.textContent = ''; }, 3500);
  }

  /* ---------------- 界面偏好（仅 UI 状态，非用户数据） ---------------- */

  var ui = readJSON(UI_KEY, null);
  if (!ui || typeof ui !== 'object' || Array.isArray(ui)) ui = {};
  if (typeof ui.active !== 'string') ui.active = '';
  if (!Array.isArray(ui.cats) || !ui.cats.length) ui.cats = CAT_ORDER.map(function (pair) { return pair[0]; });
  ui.cats = ui.cats.filter(function (key) { return !!CAT_ZH[key]; });
  if (!ui.cats.length) ui.cats = CAT_ORDER.map(function (pair) { return pair[0]; });
  if (!Number.isFinite(ui.recent) || ui.recent < 1) ui.recent = 30;
  if (ui.mood !== 'warm' && ui.mood !== 'quiet') ui.mood = '';
  function saveUI() { return writeJSON(UI_KEY, ui); }

  /* ---------------- 角色 ---------------- */

  function roles() {
    var list = typeof S.getCharacters === 'function' ? S.getCharacters() : [];
    var groupIds = new Set((typeof S.getGroups === 'function' ? S.getGroups() : []).map(function (g) { return String(g && g.id); }));
    return (Array.isArray(list) ? list : []).filter(function (role) {
      return role && role.id != null && role.type !== 'group' && role.isGroup !== true && !groupIds.has(String(role.id))&&
        [role.accountId,role.ownerAccountId].every(function(a){return a==null||String(a)===String(window.__MAO_ACCOUNT_SCOPE__?.accountId||'');})&&
        list.filter(function(r){return r&&String(r.id)===String(role.id);}).length===1;
    });
  }
  function activeRole() {
    var list = roles();
    if (!list.length) return null;
    var hit = null;
    for (var i = 0; i < list.length; i++) { if (String(list[i].id) === String(ui.active)) { hit = list[i]; break; } }
    if (!hit) { hit = list[0]; ui.active = String(hit.id); saveUI(); }
    return hit;
  }
  function currentRoleId() { var role = activeRole(); return role ? String(role.id) : ''; }

  var GRAY_AVATAR = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="#dedede"/></svg>');

  function isRetiredMemoryAvatar(src) {
    var value = String(src || '').trim();
    if (!value) return false;
    try { if (window.PhoneStorage && typeof PhoneStorage.isRetiredBuiltinAvatar === 'function' && PhoneStorage.isRetiredBuiltinAvatar(value)) return true; } catch (e) {}
    return /\/assets\/avatar-(?:bunny|cat|cat-dark)\.svg(?:[?#]|$)/i.test(value);
  }
  function avatarOf(role) {
    var avatar = role && role.avatar;
    return (typeof avatar === 'string' && avatar.trim() && !isRetiredMemoryAvatar(avatar)) ? avatar : GRAY_AVATAR;
  }
  function labelOf(role, index) {
    var name = String((role && role.name) || '未命名').trim().toUpperCase().slice(0, 10);
    return pad2(index + 1) + ' / ' + name;
  }

  /* ---------------- 记忆读写 ---------------- */

  function memories(roleId) {
    if (!roleId) return [];
    var list = typeof S.getMemories === 'function' ? S.getMemories(roleId) : [];
    return Array.isArray(list) ? list.filter(Boolean) : [];
  }
  function visibleMemories(roleId) {
    var account=window.__MAO_ACCOUNT_SCOPE__?.accountId;
    return memories(roleId).filter(function(m){return R.dailyScoped(m,roleId,account);});
  }
  var cardRows = Symbol("cardRows"), cardScope = Symbol("cardScope");
  function scopeOf(roleId) {
    var scope = window.__MAO_ACCOUNT_SCOPE__ || {};
    return JSON.stringify([roleId, scope.accountId, scope.maskId]);
  }
  function groupedMemories(roleId, list) {
    var days=new Map(),other=[];
    for(var m of list || memories(roleId)){
      if (!R.dailyScoped(m, roleId, window.__MAO_ACCOUNT_SCOPE__?.accountId)) continue;
      if(R.isDailyMemory(m)||R.isTurnEvidence(m)||['manual-summary','auto-summary'].includes(m.source)){
        if(m.dailyArchived)continue;
        var day=R.dailyKey(m.episodeDay||R.dailyDay(m.episodeAt??m.sourceMessageTime));
        if(!days.has(day))days.set(day,[]);
        days.get(day).push(m);
      }else other.push(m);
    }
    days.forEach(function(rows,day){
      var preferred=rows.find(function(m){return m.status==='pending';})||rows[0],facts=[],seen=new Set();
      for(var m of rows)for(var fact of R.isDailyMemory(m)?R.dailyFacts(m):[{content:m.content||m.text,importance:m.importance}]){
        var key=R.normalize(fact.content);if(key&&!seen.has(key)){seen.add(key);facts.push(fact);}
      }
      other.push(Object.assign({},preferred,{[cardRows]:rows,[cardScope]:scopeOf(roleId),episodeDay:day,__dailyText:R.dailyCompose(facts).content}));
    });
    return other;
  }
  function saveMemories(roleId, list) {
    if (!roleId || typeof S.saveMemories !== 'function') return false;
    return S.saveMemories(roleId, list) === true;
  }
  function chatHistory(roleId) {
    if (!roleId) return [];
    var list = typeof S.getChatHistory === 'function' ? S.getChatHistory(roleId) : [];
    return Array.isArray(list) ? list : [];
  }
  function catOf(memory) {
    var raw = memory && memory.category;
    if (CAT_ZH[raw]) return raw;
    if (CAT_FROM_LEGACY[raw]) return CAT_FROM_LEGACY[raw];
    return 'detail';
  }
  function keyOf(memory) {
    if (memory && memory.id) return 'id:' + String(memory.id);
    return 'c:' + String((memory && (memory.content || memory.text)) || '') + '@' + Number(memory && memory.createdAt || 0);
  }
  function sameMemory(a, b) {
    if (!a || !b) return false;
    if (a.id && b.id) return String(a.id) === String(b.id);
    return String(a.content || a.text || '') === String(b.content || b.text || '') &&
      Number(a.createdAt || 0) === Number(b.createdAt || 0);
  }
  function updateMemory(roleId, target, patch) {
    if (!roleId) return false;
    var list = memories(roleId).slice();
    var hit = null;
    for (var i = 0; i < list.length; i++) { if (sameMemory(list[i], target)) { hit = list[i]; break; } }
    if (!hit||!R.dailyScoped(hit,roleId,window.__MAO_ACCOUNT_SCOPE__?.accountId)) return false;
    var previousStatus=hit.status;
    Object.keys(patch).forEach(function (k) { hit[k] = patch[k]; });
    hit.updatedAt = Date.now();
    if(R.isDailyMemory(hit)){
      if(patch.content!=null)delete hit.dailyItems;
      if(previousStatus==='pending'&&['confirmed','fixed'].includes(patch.status))R.dailyApprove(hit);
      if(patch.status==='confirmed')R.dailyCollapseApproved(list,roleId,window.__MAO_ACCOUNT_SCOPE__?.accountId,hit.episodeDay);
    }
    return saveMemories(roleId, list);
  }
  // Resolve against one fresh read. Never write the card projection to storage.
  function commitCard(roleId, target, scope, values) {
    if (!roleId || currentRoleId() !== roleId || scopeOf(roleId) !== scope) return false;
    var list = memories(roleId);
    var rows;
    if (target[cardRows]) {
      var card = groupedMemories(roleId, list).find(function (item) {
        return item[cardRows] && item.episodeDay === target.episodeDay;
      });
      if (!card || JSON.stringify(card[cardRows]) !== JSON.stringify(target[cardRows])) return false;
      rows = card[cardRows];
    } else {
      rows = list.filter(function (item) {
        return R.dailyScoped(item, roleId, window.__MAO_ACCOUNT_SCOPE__?.accountId) &&
          sameMemory(item, target) && JSON.stringify(item) === JSON.stringify(target);
      });
      if (rows.length !== 1) return false;
    }
    var selected = new Map(rows.map(function (row, i) { return [row, i]; }));
    if (!values) return saveMemories(roleId, list.filter(function (row) { return !selected.has(row); }));
    return saveMemories(roleId, list.map(function (row) {
      if (!selected.has(row)) return row;
      var content = values[selected.get(row)];
      if (content === (row.content || row.text || '')) return row;
      var next = Object.assign({}, row, {content:content, updatedAt:Date.now()});
      if ('text' in next) next.text = content;
      delete next.dailyItems;
      return next;
    }));
  }

  /* ---------------- 情绪主题（母版语义：只换阅读主题，不改记忆数据） ----------------
   * 母版 `[ MOOD: WARM ]` / `[ MOOD: QUIET ]` 点击只切换 phone 主题类：
   * 默认（无类）为酒红高亮 #886060，warm 为 #D29999，quiet 为 #777 斜体。
   * 真实化只增加「刷新后恢复所选主题」，不写任何记忆字段、不改记忆状态。
   */

  function setTheme(kind) {
    var phone = $('phoneTheme');
    if (!phone) return;
    phone.classList.remove('theme-warm', 'theme-sad');
    if (kind === 'theme-warm' || kind === 'theme-sad') phone.classList.add(kind);
  }
  function themeClassOf(mood) {
    if (mood === 'quiet') return 'theme-sad';
    if (mood === 'warm') return 'theme-warm';
    return 'none';
  }
  function applyMoodTheme() {
    setTheme(themeClassOf(ui.mood));
  }
  function moodLabel(mood) {
    return mood === 'quiet' ? '[ MOOD: QUIET ]' : '[ MOOD: WARM ]';
  }

  /* 地点：母版为英文地名 ↔ 中文译名。真实记忆没有地点字段时如实显示未记录，不用分类冒充。 */
  function placeOf(memory) {
    return String((memory && (memory.place || memory.location)) || '').trim();
  }
  function placeLabel(memory) {
    return placeOf(memory) ? placeOf(memory).toUpperCase() : 'UNRECORDED';
  }
  function placeTranslated(memory) {
    return placeOf(memory) ? '[ ' + placeOf(memory) + ' ]' : '[ 未记录 ]';
  }

  /* ---------------- 记忆正文（固定记忆高亮首句，沿用母版 highlight 样式） ---------------- */

  function bodyHtml(memory) {
    var text = String(memory && (memory.__dailyText || memory.content || memory.text) || '').trim();
    if (!text) return '';
    if (memory.status === 'fixed') {
      var cut = text.search(/[。！？!?\n]/);
      var head = cut >= 0 ? text.slice(0, cut + 1) : text.slice(0, 24);
      if (head.length && head.length < text.length) {
        return '<span class="highlight">' + esc(head) + '</span>' + esc(text.slice(head.length));
      }
      return '<span class="highlight">' + esc(text) + '</span>';
    }
    return esc(text);
  }

  /* ---------------- 角色条 ---------------- */

  function renderStrip() {
    var strip = document.querySelector('.avatar-strip');
    if (!strip) return;
    var trigger = $('maoIndexTrigger');
    var list = roles(), role = activeRole();
    if (!list.length) {
      strip.innerHTML = '<div class="strip-name" style="color:#A0A0A0">尚未创建角色</div>';
    } else {
      strip.innerHTML = list.map(function (item, index) {
        var active = role && String(item.id) === String(role.id);
        return '<div class="strip-item' + (active ? ' active' : '') + '" onclick="switchPerson(\'' + attr(String(item.id)) + '\', this)">' +
          '<div class="strip-avatar" style="background-image:url(\'' + String(avatarOf(item)).replace(/'/g, '%27') + '\')"></div>' +
          '<span class="strip-name">' + esc(labelOf(item, index)) + '</span>' +
          '</div>';
      }).join('');
    }
    if (trigger && trigger.parentNode !== strip) strip.append(trigger);
  }

  /* ---------------- 记忆列表（主视图） ---------------- */

  var shown = [];

  function renderList() {
    var list = $('memList');
    if (!list) return;
    var roleId = currentRoleId();
    shown = [];
    if (!roleId) { list.innerHTML = '<div class="mao-empty">---- NO ARCHIVE ----</div>'; return; }
    var all = groupedMemories(roleId).slice().sort(function (a, b) {
      return String(b.episodeDay==='undated'?'':b.episodeDay||'').localeCompare(String(a.episodeDay==='undated'?'':a.episodeDay||''))||(Number(b && b.createdAt) || 0) - (Number(a && a.createdAt) || 0);
    });
    if (!all.length) { list.innerHTML = '<div class="mao-empty">---- NO ARCHIVE RECORD ----</div>'; return; }
    shown = all;
    list.innerHTML = all.map(function (memory, index) {
      var status = memory.status === 'fixed' ? 'fixed' : (memory.status === 'pending' ? 'pending' : 'confirmed');
      var body = status === 'pending'
        ? '<div class="encrypted-text" id="text_' + index + '">---- SECURE RECORD ----</div>'
        : '<div class="m-text" id="text_' + index + '">' + bodyHtml(memory) + '</div>';
      return '<div class="mem-block' + (index === 0 ? ' active' : '') + '" id="block_' + index + '">' +
        '<div class="m-head" onclick="toggleMemory(\'' + index + '\')">' +
          '<span class="m-date">' + esc(memory.episodeDay?(memory.episodeDay==='undated'?'—':memory.episodeDay.slice(5).replace('-','.')):mmdd(memory.createdAt)) + '</span>' +
          '<span class="m-loc" onclick="switchLoc(event, this, \'' + attr(placeLabel(memory)) + '\', \'' + attr(placeTranslated(memory)) + '\')">' + esc(placeLabel(memory)) + '</span>' +
        '</div>' +
        '<div class="m-content">' +
          '<div class="m-text-wrap">' + body + '</div>' +
          '<div class="m-controls"></div>' +
        '</div>' +
      '</div>';
    }).join('');
    attachRecordMenus();
    // 默认展开的首条若仍是待确认（加密态），按母版打字解密动效揭示正文。
    var first = $('text_0');
    if (first && first.classList.contains('encrypted-text')) setTimeout(function () { revealEncrypted(0); }, 120);
  }

  var typingTimers = {};

  function revealEncrypted(key) {
    var textEl = $('text_' + key);
    var memory = shown[Number(key)];
    if (!textEl || !memory || !textEl.classList.contains('encrypted-text')) return;
    var plain = String(memory.__dailyText || memory.content || memory.text || '');
    var html = bodyHtml(memory);
    textEl.className = 'm-text';
    textEl.innerHTML = '<span class="cursor"></span>';
    var cursor = 0;
    if (typingTimers[key]) clearInterval(typingTimers[key]);
    typingTimers[key] = setInterval(function () {
      if (cursor < plain.length) {
        textEl.innerHTML = esc(plain.slice(0, cursor + 1)) + '<span class="cursor"></span>';
        cursor += 2;
      } else {
        clearInterval(typingTimers[key]);
        delete typingTimers[key];
        textEl.innerHTML = html;
      }
    }, 10);
  }

  window.toggleMemory = function (key) {
    var block = $('block_' + key), textEl = $('text_' + key);
    if (!block || !textEl) return;
    if (block.classList.contains('active')) {
      block.classList.remove('active');
      if (typingTimers[key]) { clearInterval(typingTimers[key]); delete typingTimers[key]; }
      return;
    }
    block.classList.add('active');
    revealEncrypted(key);
  };

  window.switchPerson = function (roleId, el) {
    var items = document.querySelectorAll('.strip-item');
    Array.prototype.forEach.call(items, function (item) { item.classList.remove('active'); });
    if (el && el.classList) el.classList.add('active');
    ui.active = String(roleId);
    saveUI();
    Object.keys(typingTimers).forEach(function (key) { clearInterval(typingTimers[key]); delete typingTimers[key]; });
    closeRecordMenu();
    renderAll();
  };

  window.switchLoc = function (event, el, enText, zhText) {
    if (event && event.stopPropagation) event.stopPropagation();
    if (!el) return;
    if (el.innerText === enText) { el.innerText = zhText; el.style.color = '#886060'; }
    else { el.innerText = enText; el.style.color = '#888'; }
  };

  /* 母版行为：点击情绪按钮切换阅读主题（默认酒红 → warm → quiet → warm），带 LOADING 反馈。
   * 只持久化阅读主题，不改任何记忆字段与状态。 */
  window.changeMood = function (btnEl) {
    if (!btnEl) return;
    var next = ui.mood === 'warm' ? 'quiet' : 'warm';
    var label = moodLabel(next);
    btnEl.innerText = '[ LOADING ]';
    btnEl.style.color = '#111';
    ui.mood = next;
    var saved = saveUI();
    setTimeout(function () {
      btnEl.style.color = '#A0A0A0';
      Array.prototype.forEach.call(document.querySelectorAll('.m-mood'), function (node) {
        node.textContent = label;
      });
      applyMoodTheme();
      if (!saved) say('主题未能保存：浏览器未允许本地存储。');
    }, 800);
  };

  /* ---------------- 记录操作菜单 ---------------- */

  var menuTarget = null;

  function closeRecordMenu() {
    var menu = $('maoRecordMenu');
    menuTarget = null;
    if (menu && menu.open) menu.close();
  }

  function attachRecordMenus() {
    var menu = $('maoRecordMenu');
    Array.prototype.forEach.call(document.querySelectorAll('.mem-block'), function (block) {
      var key = Number(String(block.id).replace('block_', ''));
      var holder = block.querySelector('.m-controls');
      if (!holder || !menu) return;
      var btn = document.createElement('button');
      btn.className = 'mao-record-trigger';
      btn.type = 'button';
      btn.textContent = '记忆管理';
      btn.style.paddingRight = '0';
      btn.setAttribute('aria-label', '记忆管理');
      btn.onclick = function () { openRecordMenu(key); };
      holder.prepend(btn);
      function sync() {
        btn.tabIndex = block.classList.contains('active') ? 0 : -1;
        btn.disabled = !block.classList.contains('active');
      }
      sync();
      new MutationObserver(sync).observe(block, { attributes: true, attributeFilter: ['class'] });
    });
  }

  function openRecordMenu(key) {
    var menu = $('maoRecordMenu');
    var memory = shown[key];
    var role = activeRole();
    if (!menu || !memory || !role) return;
    menuTarget = memory;
    $('maoRecordRef').textContent = role.name + ' / ' + mmdd(memory.createdAt);
    var ops = $('maoRecordOps');
    ops.innerHTML = '';

    function add(label, en, fn, danger) {
      var btn = document.createElement('button');
      btn.type = 'button';
      if (danger) btn.className = 'danger';
      btn.innerHTML = '<span>' + esc(label) + '</span><small>[ ' + esc(en) + ' ]</small>';
      btn.onclick = fn;
      ops.append(btn);
    }

    if (memory.status === 'pending') {
      add('确认记忆', 'CONFIRM', function () {
        var ok = updateMemory(currentRoleId(), memory, { status: 'confirmed' });
        closeRecordMenu();
        if (!ok) { say('保存失败：浏览器未允许本地存储。'); return; }
        say('已确认为长期记忆。');
        renderAll();
      });
    }
    // 分类调整走母版既有的隐藏管理入口（[ ... ]），不占用主界面地点翻译位。
    add('分类 · ' + CAT_ZH[catOf(memory)], 'CATEGORY', function () {
      var order = ['plot', 'key', 'detail', 'anniversary', 'preference'];
      var index = order.indexOf(catOf(memory));
      var next = order[(index + 1) % order.length];
      var ok = updateMemory(currentRoleId(), memory, { category: next });
      closeRecordMenu();
      if (!ok) { say('保存失败：浏览器未允许本地存储。'); return; }
      say('分类已改为「' + CAT_ZH[next] + '」。');
      renderAll();
    });
    add(memory.status === 'fixed' ? '取消固定' : '固定记忆', memory.status === 'fixed' ? 'UNPIN' : 'PIN', function () {
      var next = memory.status === 'fixed' ? 'confirmed' : 'fixed';
      var ok = updateMemory(currentRoleId(), memory, { status: next });
      closeRecordMenu();
      if (!ok) { say('保存失败：浏览器未允许本地存储。'); return; }
      say(next === 'fixed' ? '已固定这条记忆。' : '已取消固定。');
      renderAll();
    });
    add('编辑内容', 'EDIT', function () { closeRecordMenu(); askEdit(memory); });
    add('删除记忆', 'DELETE', function () { closeRecordMenu(); askDelete(memory); }, true);

    menu.showModal();
  }

  /* ---------------- 确认对话框（沿用母版 dialog） ---------------- */

  var pendingAction = null;

  function askDialog(title, text, fn) {
    var modal = $('modal');
    if (!modal) return;
    $('modalTitle').textContent = title;
    $('modalText').textContent = text;
    var old = modal.querySelector('#maoEditInput');
    if (old) old.remove();
    pendingAction = fn;
    modal.showModal();
  }

  function askEdit(memory) {
    var roleId = currentRoleId(), scope = memory[cardScope] || scopeOf(roleId);
    var rows = memory[cardRows] || [memory];
    var inputs = [];
    askDialog('编辑记忆', '共 ' + rows.length + ' 条原文，分别修改。原始聊天记录保持不变。', function () {
      var values = inputs.map(function (input) {
        return input.value === input.defaultValue ? input.defaultValue : input.value.trim();
      });
      if (values.some(function (value) { return !value; })) { say('记忆内容不能为空。'); return false; }
      if (!commitCard(roleId, memory, scope, values)) {
        say('保存失败，请检查存储空间或确认记忆是否已变化。');
        return false;
      }
      say('记忆已更新。');
      renderAll();
    });
    var holder = document.createElement('div');
    holder.id = 'maoEditInput';
    holder.style.cssText = 'max-height:40dvh;overflow:auto';
    rows.forEach(function (row, index) {
      var input = document.createElement('textarea');
      input.className = 'full';
      input.defaultValue = String(row.content || row.text || '');
      input.maxLength = Math.max(1000, input.defaultValue.length);
      input.setAttribute('aria-label', '记忆内容 ' + (index + 1));
      holder.append(input);
      inputs.push(input);
    });
    $('modalText').insertAdjacentElement('afterend', holder);
    inputs[0].focus({preventScroll:true});
  }

  function askDelete(memory) {
    var roleId = currentRoleId(), scope = memory[cardScope] || scopeOf(roleId);
    var rows = memory[cardRows] || [memory];
    askDialog('删除这 ' + rows.length + ' 条记忆？', '原始聊天记录保持不变。' +
      rows.map(function (row) { return row.content || row.text; }).join(' / '), function () {
      var ok = commitCard(roleId, memory, scope);
      if (!ok) { say('删除失败，请检查存储空间或确认记忆是否已变化。'); return; }
      say('已删除所选记忆。');
      renderAll();
    });
  }

  /* ---------------- 索引面板：概览 / 检索 / 记忆库 ---------------- */

  var pageSize = 40;
  var matched = [];

  function cleanMessage(message) {
    return R.cleanText ? R.cleanText(message && (message.text || message.content || message.desc) || '') :
      String((message && (message.text || message.content || message.desc)) || '').trim();
  }
  function messageRole(message) {
    return ['sent', 'user'].indexOf(message && message.role) >= 0 ? '用户' : '角色';
  }
  function matchHistory(list, query) {
    var q = String(query || '').trim().toLowerCase();
    var out = [];
    list.forEach(function (message, index) {
      if (!message || message.isError || message.sendFailed || message.silent || message.role === 'system_error' || message.hidden||message.hiddenInV21||message.deleted||message.recalled||message.privateRoleId||
        ['private','role_only','hidden'].includes(message.visibility)||
        [message.accountId,message.ownerAccountId].some(a=>a!=null&&String(a)!==String(window.__MAO_ACCOUNT_SCOPE__?.accountId||''))||
        [message.sourceRoleId,message.characterId,message.roleId].some(r=>r!=null&&String(r)!==currentRoleId())) return;
      if (message.type === 'group_private' || message.type === 'group_game_private') return;
      if (['sent', 'user', 'received', 'assistant'].indexOf(message.role) < 0) return;
      var text = cleanMessage(message);
      if (!text) return;
      if (q && text.toLowerCase().indexOf(q) < 0) return;
      out.push({ index: index, message: message, text: text });
    });
    return out.reverse();
  }

  function renderIndex() {
    var roleId = currentRoleId();
    var mems = groupedMemories(roleId), history = chatHistory(roleId);
    var texts = history.filter(function (message) { return !!cleanMessage(message); });
    var stats = [
      [texts.length, '聊天记录'],
      [mems.length, '长期记忆'],
      [mems.filter(function (m) { return m.status === 'fixed'; }).length, '已固定'],
      [mems.filter(function (m) { return m.status === 'pending'; }).length, '待确认']
    ];
    $('stats').innerHTML = stats.map(function (pair) {
      return '<div><b>' + esc(pair[0]) + '</b><span>' + esc(pair[1]) + '</span></div>';
    }).join('');
    var latest = mems.slice().sort(function (a, b) { return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0); })[0];
    $('last').textContent = latest
      ? '最近记忆 · ' + stamp(latest.createdAt) + ' · ' + String(latest.content || '').slice(0, 40)
      : '这个角色还没有长期记忆。';
    renderHistory();
    renderLib();
  }

  function renderHistory() {
    var roleId = currentRoleId();
    var query = $('query') ? $('query').value : '';
    matched = matchHistory(chatHistory(roleId), query);
    var mems = visibleMemories(roleId);
    var box = $('history');
    if (!box) return;
    box.innerHTML = matched.slice(0, pageSize).map(function (entry, position) {
      var normalized = R.normalize ? R.normalize(entry.text) : entry.text;
      var saved = mems.some(function (m) {
        return (R.normalize ? R.normalize(m.content || m.text || '') : String(m.content || '')) === normalized;
      });
      return '<article class="record"><small>' + esc(stamp(entry.message.time || entry.message.timestamp)) + ' · ' + esc(messageRole(entry.message)) + '</small>' +
        '<p>' + esc(entry.text) + '</p>' +
        '<button class="op" data-pos="' + position + '"' + (saved ? ' disabled' : '') + '>' + (saved ? '[ SAVED ]' : '[ KEEP ]') + '</button></article>';
    }).join('') || '<p class="empty">暂无匹配记录。</p>';
    if ($('more')) $('more').hidden = matched.length <= pageSize;
  }

  function renderLib() {
    var roleId = currentRoleId();
    var arr = visibleMemories(roleId).filter(function(m){return !m.dailyArchived;}).slice().sort(function (a, b) {
      var left = STATUS_ORDER[a.status] == null ? 3 : STATUS_ORDER[a.status];
      var right = STATUS_ORDER[b.status] == null ? 3 : STATUS_ORDER[b.status];
      return left - right || (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
    });
    var box = $('library');
    if (!box) return;
    box.innerHTML = arr.map(function (memory) {
      var status = memory.status === 'fixed' ? 'fixed' : (memory.status === 'pending' ? 'pending' : 'confirmed');
      var key = attr(keyOf(memory));
      return '<article class="record"><small>' + esc((CAT_ZH[catOf(memory)] || '生活细节') + ' / ' + (Number(memory.importance) || 3) + '/5 / ' + STATUS_EN[status]) + '</small>' +
        '<p>' + esc(memory.content || memory.text || '') + '</p>' +
        '<div class="row">' +
          (status === 'pending' ? '<button class="op" data-act="confirm" data-key="' + key + '">[ CONFIRM ]</button>' : '') +
          '<button class="op" data-act="pin" data-key="' + key + '">[ ' + (status === 'fixed' ? 'UNPIN' : 'PIN') + ' ]</button>' +
          '<button class="op danger" data-act="delete" data-key="' + key + '">[ DELETE ]</button>' +
        '</div></article>';
    }).join('') || '<p class="empty">暂无长期记忆。</p>';
  }

  function findByKey(roleId, key) {
    var list = visibleMemories(roleId);
    for (var i = 0; i < list.length; i++) { if (keyOf(list[i]) === key) return list[i]; }
    return null;
  }

  /* ---------------- 整理（STUDIO）：总结 / 合并 / 参数 ---------------- */

  var sumConfig = (function () {
    var saved = readJSON(SUM_KEY, null);
    var config = {};
    Object.keys(SUM_DEFAULTS).forEach(function (k) { config[k] = SUM_DEFAULTS[k]; });
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      Object.keys(SUM_DEFAULTS).forEach(function (k) {
        if (saved[k] != null) config[k] = saved[k];
      });
    }
    return config;
  })();

  function saveSumConfig() { return writeJSON(SUM_KEY, sumConfig); }
  function autoOn(roleId) { try { return localStorage.getItem('chat_summary_auto_' + roleId) !== '0'; } catch (e) { return true; } }
  function intervalOf(roleId) {
    var n = 20;
    try { n = parseInt(localStorage.getItem('chat_summary_interval_' + roleId), 10); } catch (e) {}
    if (isNaN(n) || n < 1) n = 20;
    return Math.min(n, 200);
  }
  function processedOf(roleId) {
    var n = 0;
    try { n = parseInt(localStorage.getItem('chat_summary_processed_' + roleId), 10); } catch (e) {}
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  }
  function lastSummaryOf(roleId) {
    var n = 0;
    try { n = parseInt(localStorage.getItem('chat_last_summary_' + roleId), 10); } catch (e) {}
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
  }

  var RANGE_DEFS = [
    ['turns', '总结回合', 1, 100, ' 轮'],
    ['minChars', '最短输入', 20, 1000, ' 字'],
    ['maxOutput', '输出上限', 100, 1200, ' 字'],
    ['coreThreshold', '核心阈值', 10, 100, ''],
    ['longThreshold', '长时阈值', 10, 100, ''],
    ['coreMax', '核心上限', 50, 600, ' 字'],
    ['longMax', '长时上限', 50, 1000, ' 字']
  ];

  function renderRanges() {
    var box = $('ranges');
    if (!box) return;
    box.innerHTML = RANGE_DEFS.map(function (def) {
      var value = Number(sumConfig[def[0]]) || def[2];
      return '<div class="range-row"><div><label for="range_' + def[0] + '">' + esc(def[1]) + '</label>' +
        '<output id="out_' + def[0] + '">' + esc(value) + esc(def[4]) + '</output></div>' +
        '<input type="range" id="range_' + def[0] + '" min="' + def[2] + '" max="' + def[3] + '" value="' + value + '"></div>';
    }).join('');
    RANGE_DEFS.forEach(function (def) {
      var input = $('range_' + def[0]);
      if (!input) return;
      input.oninput = function () {
        var value = parseInt(input.value, 10);
        if (isNaN(value)) return;
        sumConfig[def[0]] = value;
        var out = $('out_' + def[0]);
        if (out) out.textContent = value + def[4];
      };
      input.onchange = function () {
        if (!saveSumConfig()) say('参数保存失败：浏览器未允许本地存储。');
      };
    });
  }

  function renderStudio() {
    var role = activeRole(), roleId = role ? String(role.id) : '';
    if ($('maoStudioRole')) $('maoStudioRole').textContent = 'CURRENT ARCHIVE / ' + (role ? role.name : '尚未选择档案');
    if ($('remind')) $('remind').textContent = autoOn(roleId) ? '[ ON ]' : '[ OFF ]';
    if ($('interval')) $('interval').value = intervalOf(roleId);
    if ($('recent')) $('recent').value = ui.recent;
    if ($('cats')) {
      $('cats').innerHTML = CAT_ORDER.map(function (pair) {
        var on = ui.cats.indexOf(pair[0]) >= 0;
        return '<button class="chip" data-cat="' + pair[0] + '" aria-pressed="' + on + '">' + esc(pair[1]) + '</button>';
      }).join('');
    }
    var pending = Math.max(0, chatHistory(roleId).length - processedOf(roleId));
    if ($('pending')) {
      $('pending').textContent = '当前有 ' + pending + ' 条历史消息尚未整理；最近一次整理 ' +
        (lastSummaryOf(roleId) ? stamp(lastSummaryOf(roleId)) : '—') + '。';
    }
    if ($('mode')) $('mode').textContent = sumConfig.mode === 'separate' ? '[ SEPARATE ]' : '[ MERGED ]';
    renderRanges();
  }

  function openStudio() {
    var studio = $('maoStudio');
    if (!studio) return;
    Array.prototype.forEach.call(studio.querySelectorAll('details'), function (node) { node.open = false; });
    var role = activeRole();
    if ($('maoStudioRole')) $('maoStudioRole').textContent = 'CURRENT ARCHIVE / ' + (role ? role.name : '尚未选择档案');
    studio.hidden = false;
    var container = document.querySelector('.memory-container');
    if (container) container.inert = true;
    var nav = document.querySelector('.top-nav');
    if (nav) nav.inert = true;
    var edit = document.querySelector('.top-nav .nav-text:last-child');
    if (edit) edit.setAttribute('aria-expanded', 'true');
    renderStudio();
    if ($('maoStudioBack')) $('maoStudioBack').focus({ preventScroll: true });
  }
  function closeStudio() {
    var studio = $('maoStudio');
    if (!studio) return;
    studio.hidden = true;
    var container = document.querySelector('.memory-container');
    if (container) container.inert = false;
    var nav = document.querySelector('.top-nav');
    if (nav) nav.inert = false;
    var edit = document.querySelector('.top-nav .nav-text:last-child');
    if (edit) { edit.setAttribute('aria-expanded', 'false'); edit.focus({ preventScroll: true }); }
  }

  async function recoverSummary() {
    var roleId = currentRoleId();
    if (!roleId || !S.rawGet) return true;
    var pending = S.rawGet('chat_summary_pending_v1_' + roleId, null);
    if (pending === null) return true;
    var ok = typeof S.recoverMemorySummary === 'function' ? await S.recoverMemorySummary(roleId) : true;
    if (!ok) say('记忆整理进度无法确认，请刷新核对后重试。');
    return ok;
  }

  function aiConfig() {
    var config = typeof S.getApiConfig==='function'?S.getApiConfig():{};
    return config && typeof config === 'object' && !Array.isArray(config) ? config : {};
  }

  function summaryRow(message,i){
    var at=message.time??message.timestamp??message.createdAt??null;
    var raw=String(message.text||message.content||message.desc||'').trim(),projection=R.dailyEvidenceProjection(raw);
    return {n:i+1,id:String(message.mid??message.id??message.messageId??('legacy:'+R.dailyFingerprint(raw,at))),
      day:R.dailyDay(at),date:R.dailyDay(at)?at:null,speaker:['sent','user'].includes(message.role)?'用户':'角色',
      raw:raw,text:projection.text,...(projection.partial?{partial:true}:{})};
  }
  function summaryPayload(row){return {n:row.n,speaker:row.speaker,day:row.day,date:row.date,text:row.text,...(row.partial?{partial:true}:{})};}
  async function runSummary(roleId, slice, endIndex, button) {
    var commit = typeof S.beginMemorySummary === 'function' ? S.beginMemorySummary(roleId) : null;
    if (!commit) { say('记忆存储不可用，整理进度未推进。'); return; }
    var revision = S.getMemoryArchive ? S.getMemoryArchive(roleId).revision : '';
    var config = aiConfig();
    if (!String(config.apiKey || '').trim()) { say('请先到设置页配置 API Key。'); return; }
    var cats = ui.cats.slice();
    if (!cats.length) { say('请至少选择一个分类后再整理。'); return; }
    var catNames = cats.map(function (key) { return CAT_ZH[key] || '生活细节'; }).join('、');
    var requestAccount = window.__MAO_ACCOUNT_SCOPE__ && window.__MAO_ACCOUNT_SCOPE__.accountId;
    var rows=slice.filter(function(message){
      return message && !message.hidden && !message.hiddenInV21 && !message.recalled &&
        !message.deleted && !message.privateRoleId && !message.isError && !message.error &&
        !['private','role_only','hidden'].includes(message.visibility) &&
        [message.accountId,message.ownerAccountId].every(function(a){return a==null||String(a)===String(requestAccount||'');}) &&
        [message.characterId,message.sourceRoleId,message.roleId].every(function(r){return r==null||String(r)===String(roleId);}) &&
        ['user','assistant','sent','received','ai','char','character'].includes(message.role);
    }).map(summaryRow).filter(function(row){return !!row.text;});
    rows.forEach(function(row,i){row.n=i+1;});
    if(!rows.length){say('没有可整理的文字消息。');return;}
    var outgoing=rows.map(summaryPayload);
    if(!R.dailyEvidenceBudget(outgoing)){say('本批资料超出安全输入上限，请缩短本批重试。');return;}
    var transcript=JSON.stringify(outgoing);

    var label = button ? button.textContent : '';
    if (button) { button.disabled = true; button.textContent = '正在整理...'; }
    try {
      var text = (await window.PhoneAPI.complete({
        usageContext:{feature:'memory',roleId:roleId,conversationId:roleId},
        apiConfig: config,
        temperature: 0.3,
        timeoutMs: 30000,
        onDiagnostic: function () {},
        maxTokens: Math.max(100, Math.min(1200, Number(sumConfig.maxOutput) || 500)),
        messages: [
          { role: 'system', content: '你是记忆整理助手。阅读聊天记录，只提取以下分类的记忆：' + catNames + '。把同一天有价值的事整理成自然叙述，不抄录逐条消息，区分计划和已发生。同一条记忆只包含同一个日期的证据；partial 表示超长原文仅取首尾，勿猜中间；无依据不写。每项额外给 evidence 数组 {n,quote}（编号及对应资料中的连续原文短句）。每条记忆输出一个 JSON 对象：{"content":"简短陈述","category":"' + cats.join('|') + '","importance":1到5的整数}。importance：关键事件5，重要4，一般3。只输出 JSON 数组，不要解释；没有值得记住的事就输出 []。' },
          { role: 'user', content: transcript }
        ]
      })).trim();
      if ((window.__MAO_ACCOUNT_SCOPE__ && window.__MAO_ACCOUNT_SCOPE__.accountId) !== requestAccount) return;
      if ((S.getMemoryArchive ? S.getMemoryArchive(roleId).revision : '') !== revision) return;
      var jsonMatch = text.match(/\[[\s\S]*\]/);
      if (!jsonMatch) throw new Error('memory-json-invalid');
      var items;
      try { items = JSON.parse(jsonMatch[0]); } catch (e) { throw new Error('memory-json-invalid'); }
      if (!Array.isArray(items)) throw new Error('memory-json-invalid');

      var read = typeof R.readSummaryMemories === 'function' ? R.readSummaryMemories(roleId) : null;
      if (!read || !read.ok || typeof R.dailyUpsert !== 'function') {
        say('记忆存储读取失败，未保存，整理进度未推进。');
        return;
      }
      if(items.length>30)throw Error('memory-json-invalid');
      var facts=items.map(function(item){
        if(!item||typeof item.content!=='string'||item.content.trim().length<12||!cats.includes(item.category)||
          !Array.isArray(item.evidence)||!item.evidence.length||item.evidence.length>30||
          rows.some(function(row){return R.normalize(row.text)===R.normalize(item.content);}))throw Error('memory-json-invalid');
        var refs=[],dates=new Set(),seen=new Set();
        for(var e of item.evidence){
          var row=Number.isInteger(e?.n)?rows[e.n-1]:null;
          if(!row||typeof e.quote!=='string'||!e.quote.trim()||!row.text.includes(e.quote)||!row.raw.includes(e.quote))throw Error('memory-json-invalid');
          dates.add(R.dailyKey(row.day));
          if(!seen.has(row.n))refs.push({id:row.id,date:row.date});
          seen.add(row.n);
        }
        if(dates.size!==1)throw Error('memory-json-invalid');
        return {content:item.content,category:item.category,importance:item.importance,episodeDay:[...dates][0],
          episodeAt:refs.map(e=>e.date).filter(Boolean).sort((a,b)=>new Date(a)-new Date(b))[0]||null,evidence:refs};
      });
      var merged=R.dailyUpsert(read.value,facts,{now:Date.now(),roleId:roleId,accountId:requestAccount});
      var saved = await commit(read.value, endIndex, Date.now());
      if (!saved) {
        say('记忆或进度保存失败，请刷新核对后重试。');
        renderAll();
        return;
      }
      var message = '已整理：' + merged.confirmed + ' 条新记忆';
      if (merged.pending > 0) message += '，' + merged.pending + ' 条待确认';
      if (merged.reinforced > 0) message += '，强化旧记忆 ' + merged.reinforced + ' 条';
      if(rows.some(x=>x.partial))message+='。超长原文仅取首尾，完整记录在检索。';
      say(message);
      document.dispatchEvent(new Event('memory-space-change'));
      renderAll();
    } catch (err) {
      say('整理失败：' + (err && err.name === 'AbortError' ? '请求超时' :
        (err && err.message === 'memory-json-invalid' ? '返回格式不正确，进度未推进，可以重试' : '网络错误')));
    } finally {
      if (button) { button.disabled = false; button.textContent = label; }
    }
  }

  function archiveMessages(roleId) {
    if (typeof S.getMemoryArchiveEntries === 'function') {
      return S.getMemoryArchiveEntries(roleId).map(function (entry) { return entry.message; });
    }
    return chatHistory(roleId);
  }

  async function summarizeRecent(button) {
    var roleId = currentRoleId();
    if (!roleId) { say('请先创建角色。'); return; }
    if (!await recoverSummary()) return;
    var count = Math.max(1, Math.min(200, Number(ui.recent) || 30));
    var sourceSnapshot=JSON.stringify(chatHistory(roleId));
    var slice = archiveMessages(roleId).slice(-Math.min(count,30));
    var last = slice.at(-1), day=R.dailyKey(R.dailyDay(last?.time??last?.timestamp??last?.createdAt));
    slice=slice.filter(m=>R.dailyKey(R.dailyDay(m.time??m.timestamp??m.createdAt))===day).reverse();
    var chosen=[],rows=[];
    for(var m of slice){
      var row=summaryPayload(summaryRow(m,rows.length));
      if(!R.dailyEvidenceBudget([...rows,row]))break;
      rows.push(row);chosen.push(m);
    }
    slice=chosen.reverse();
    if(!slice.length){say('没有可整理的消息。');return;}
    askDialog('确认总结？',slice.length+' 条同日对话。确认后调用配置的聊天 API。'+(slice.some(m=>R.dailyEvidenceProjection(m.text||m.content||m.desc).partial)?' 超长消息仅取首尾，原文保留。':''),()=>JSON.stringify(chatHistory(roleId))===sourceSnapshot?runSummary(roleId,slice,null,button):say('对话已变化，请重新整理。'));
  }

  async function summarizeBatch(button) {
    var roleId = currentRoleId();
    if (!roleId) { say('请先创建角色。'); return; }
    if (!await recoverSummary()) return;
    var history = chatHistory(roleId);
    var total = history.length;
    var start = processedOf(roleId);
    if (start > total) start = 0;
    var visible = new Set();
    if (typeof S.getMemoryArchiveEntries === 'function') {
      S.getMemoryArchiveEntries(roleId, history).forEach(function (entry) { visible.add(entry.index); });
    } else {
      for (var v = 0; v < total; v++) visible.add(v);
    }
    while (start < total && !visible.has(start)) start++;
    if (start >= total) { say('没有待整理的消息。'); return; }
    var end = start, chars = 0, slice = [], day=null,rows=[];
    var requestAccount=window.__MAO_ACCOUNT_SCOPE__?.accountId;
    while (end < total && slice.length<30) {
      if (visible.has(end)) {
        var message = history[end] || {};
        var eligible=!message.hidden&&!message.hiddenInV21&&!message.deleted&&!message.recalled&&!message.privateRoleId&&
          !['private','role_only','hidden'].includes(message.visibility)&&
          [message.accountId,message.ownerAccountId].every(a=>a==null||String(a)===String(requestAccount||''))&&
          [message.characterId,message.sourceRoleId,message.roleId].every(r=>r==null||String(r)===String(roleId));
        var content = (!eligible||message.isError || message.role === 'system_error') ? '' : String(message.text || message.content || message.desc || '').trim();
        if (content) {
          var messageDay=R.dailyKey(R.dailyDay(message.time??message.timestamp??message.createdAt));
          if(day!==null&&messageDay!==day)break;
          var row=summaryPayload(summaryRow(message,rows.length));
          if(!R.dailyEvidenceBudget([...rows,row]))break;
          rows.push(row);
          day=messageDay;
          slice.push(message);
          chars += content.length;
          if (chars >= 4000) { end++; break; }
        }
      }
      end++;
    }
    if (!slice.length) { say('这一批没有可整理的文字消息。'); return; }
    askDialog('确认总结？',slice.length+' 条同日对话。确认后调用配置的聊天 API。'+(slice.some(m=>R.dailyEvidenceProjection(m.text||m.content||m.desc).partial)?' 超长消息仅取首尾，原文保留。':''),()=>JSON.stringify(chatHistory(roleId))===JSON.stringify(history)?runSummary(roleId,slice,end,button):say('对话已变化，请重新整理。'));
  }

  function normalizeText(value) {
    return String(value || '').replace(/[，。！？、,.!?…\s：:；;"'“”]/g, '').toLowerCase();
  }
  function simScore(a, b) {
    var A = normalizeText(a), B = normalizeText(b);
    if (!A.length || !B.length) return 0;
    if (A === B) return 1;
    function grams(text) {
      var set = new Set();
      for (var i = 0; i < text.length - 1; i++) set.add(text.substr(i, 2));
      return set;
    }
    var setA = grams(A), setB = grams(B), inter = 0;
    setA.forEach(function (gram) { if (setB.has(gram)) inter++; });
    var union = setA.size + setB.size - inter;
    var shortLen = Math.min(setA.size, setB.size);
    var cover = shortLen ? inter / shortLen : 0;
    var jaccard = union ? inter / union : 0;
    return Math.max(jaccard, cover);
  }

  function findDuplicates(roleId) {
    var candidates = memories(roleId).map(function (memory, index) { return { memory: memory, index: index }; })
      .filter(function (entry) {
        return R.dailyScoped(entry.memory,roleId,window.__MAO_ACCOUNT_SCOPE__?.accountId)&&!entry.memory.dailyArchived&&!R.isDailyMemory(entry.memory)&&!R.isTurnEvidence(entry.memory)&&entry.memory.status !== 'fixed' && entry.memory.category !== 'key' && entry.memory.category !== 'anniversary';
      });
    var pairs = [], seen = new Set();
    for (var a = 0; a < candidates.length; a++) {
      for (var b = a + 1; b < candidates.length; b++) {
        var score = simScore(candidates[a].memory.content, candidates[b].memory.content);
        if (score >= 0.8 && !seen.has(candidates[b].index)) {
          seen.add(candidates[b].index);
          pairs.push({ keep: candidates[a], dupe: candidates[b], score: score });
        }
      }
    }
    return pairs;
  }

  function renderDedup() {
    var roleId = currentRoleId();
    var box = $('toolResult');
    if (!roleId || !box) return;
    var snapshot = JSON.stringify(memories(roleId));
    var pairs = findDuplicates(roleId);
    if (!pairs.length) {
      box.innerHTML = '<p class="hint">未发现高度相似的重复记忆。</p>';
      return;
    }
    box.innerHTML = pairs.map(function (pair, index) {
      return '<div class="record"><label><input type="checkbox" data-pair="' + index + '" checked> ' + esc(pair.dupe.memory.content) + '</label>' +
        '<p class="hint">与「' + esc(pair.keep.memory.content) + '」相似 ' + Math.round(pair.score * 100) + '%</p></div>';
    }).join('') + '<div class="row"><button class="op" id="dedupCancel">[ CANCEL ]</button>' +
      '<button class="op danger" id="dedupApply">[ DELETE SELECTED ]</button></div>';
    $('dedupCancel').onclick = function () { box.innerHTML = ''; };
    $('dedupApply').onclick = function () {
      var ids = [];
      Array.prototype.forEach.call(box.querySelectorAll('input:checked'), function (input) {
        var pair = pairs[Number(input.getAttribute('data-pair'))];
        if (pair) ids.push(keyOf(pair.dupe.memory));
      });
      if (!ids.length) { say('未选择条目。'); return; }
      if (JSON.stringify(memories(roleId)) !== snapshot) { say('记忆已更新，请重新检查重复记忆。'); box.innerHTML = ''; return; }
      askDialog('删除重复记忆？', '将删除选中的 ' + ids.length + ' 条重复记忆，原始聊天记录保持不变。', function () {
        var list = memories(roleId).filter(function (memory) { return ids.indexOf(keyOf(memory)) < 0; });
        if (!saveMemories(roleId, list)) { say('删除失败：浏览器未允许本地存储。'); return; }
        box.innerHTML = '';
        say('已删除 ' + ids.length + ' 条重复记忆。');
        renderAll();
      });
    };
  }

  function mergeEstimate(roleId) {
    var pools = { plot: 0, detail: 0, preference: 0 };
    visibleMemories(roleId).forEach(function (memory) {
      if (memory.status !== 'confirmed'||memory.dailyArchived||R.isDailyMemory(memory)||R.isTurnEvidence(memory)) return;
      var cat = catOf(memory);
      if (cat === 'key' || cat === 'anniversary') return;
      if (pools[cat] == null) return;
      pools[cat]++;
    });
    return Object.keys(pools).filter(function (cat) { return pools[cat] >= 3; }).map(function (cat) {
      return { cat: cat, from: pools[cat], to: Math.max(1, Math.round(pools[cat] / 2)) };
    });
  }

  function renderMerge() {
    var roleId = currentRoleId();
    var box = $('toolResult');
    if (!roleId || !box) return;
    var estimate = mergeEstimate(roleId);
    if (!estimate.length) {
      box.innerHTML = '<p class="hint">暂无可合并的记忆。同类已确认记忆至少需要 3 条，固定记忆、关键事件、纪念日不参与。</p>';
      return;
    }
    box.innerHTML = estimate.map(function (item) {
      return '<div class="line"><span>' + esc(CAT_ZH[item.cat]) + '</span><small>' + item.from + ' / ' + item.to + ' 条</small></div>';
    }).join('') + '<p class="hint">合并需要调用一次模型；合并后原已确认条目按分类替换为概括条目。</p>' +
      '<div class="row"><button class="op" id="mergeCancel">[ CANCEL ]</button><button class="op" id="mergeApply">[ CONFIRM ]</button></div>';
    $('mergeCancel').onclick = function () { box.innerHTML = ''; };
    $('mergeApply').onclick = function () { doMerge(roleId, estimate, $('mergeApply')); };
  }

  async function doMerge(roleId, estimate, button) {
    var config = aiConfig();
    if (!String(config.apiKey || '').trim()) { say('请先到设置页配置 API Key。'); return; }
    var label = button ? button.textContent : '';
    if (button) { button.disabled = true; button.textContent = '合并中...'; }
    var box = $('toolResult');
    try {
      for (var i = 0; i < estimate.length; i++) {
        var item = estimate[i];
        var list = memories(roleId);
        var pool = list.filter(function (memory) {
          return R.dailyScoped(memory,roleId,window.__MAO_ACCOUNT_SCOPE__?.accountId)&&!memory.dailyArchived&&!R.isDailyMemory(memory)&&!R.isTurnEvidence(memory)&&memory.status === 'confirmed' && catOf(memory) === item.cat;
        });
        if (pool.length < 3) continue;
        var requestAccount = window.__MAO_ACCOUNT_SCOPE__ && window.__MAO_ACCOUNT_SCOPE__.accountId;
        var snapshot = JSON.stringify(list);
        var text = (await window.PhoneAPI.complete({
          usageContext:{feature:'memory',roleId:roleId,conversationId:roleId},
          apiConfig: config,
          temperature: 0.3,
          timeoutMs: 30000,
          onDiagnostic: function () {},
          messages: [
            { role: 'system', content: '你是记忆压缩助手。把零散的记忆浓缩成精炼的概括，去掉重复信息。输出 JSON 数组，每条 {"content":"概括内容","importance":1到5}，数量不超过 ' + item.to + ' 条，importance 取其中最高。不要解释。' },
            { role: 'user', content: '分类：' + CAT_ZH[item.cat] + '\n记忆：\n' + pool.map(function (memory) { return memory.content; }).join('\n') }
          ]
        })).trim();
        if ((window.__MAO_ACCOUNT_SCOPE__ && window.__MAO_ACCOUNT_SCOPE__.accountId) !== requestAccount) return;
        if (JSON.stringify(memories(roleId)) !== snapshot) { say('记忆已更新，合并已停止。'); return; }
        var jsonMatch = text.match(/\[[\s\S]*\]/);
        var items = [];
        if (jsonMatch) { try { items = JSON.parse(jsonMatch[0]); } catch (e) {} }
        if (!Array.isArray(items) || !items.length) continue;
        var now = Date.now();
        var next = memories(roleId).filter(function (memory) {
          return !(memory.status === 'confirmed' && catOf(memory) === item.cat);
        });
        items.forEach(function (entry) {
          if (!entry || !entry.content) return;
          next.push({
            id: 'mem_' + now.toString(36) + '_' + next.length.toString(36),
            content: String(entry.content).slice(0, 160),
            category: item.cat,
            importance: Math.max(1, Math.min(5, parseInt(entry.importance, 10) || 3)),
            status: 'confirmed',
            createdAt: now,
            lastReinforcedAt: now,
            reinforcementCount: 1,
            source: 'manual-merge',
            sourceRoleId: String(roleId)
          });
        });
        if (!saveMemories(roleId, next)) { say('记忆保存失败，合并进度未继续。请检查存储空间后重试。'); return; }
      }
      if (box) box.innerHTML = '';
      say('合并完成。');
      renderAll();
    } catch (err) {
      say('合并失败：' + (err && err.name === 'AbortError' ? '请求超时' : '网络错误'));
    } finally {
      if (button) { button.disabled = false; button.textContent = label; }
    }
  }

  /* ---------------- 视图编排 ---------------- */

  function renderAll() {
    renderStrip();
    renderList();
    if ($('maoIndex') && !$('maoIndex').hidden) renderIndex();
    if ($('maoStudio') && !$('maoStudio').hidden) renderStudio();
    var scope = $('scope');
    if (scope) {
      var list = roles(), role = activeRole();
      scope.innerHTML = list.length
        ? list.map(function (item) { return '<option value="' + attr(String(item.id)) + '">' + esc(item.name || item.id) + '</option>'; }).join('')
        : '<option value="">尚未选择档案</option>';
      if (role) scope.value = String(role.id);
    }
  }

  /* ---------------- 绑定 ---------------- */

  function bindKey(el, fn) {
    if (!el) return;
    el.addEventListener('click', fn);
    el.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); fn(); }
    });
  }

  function bind() {
    var modal = $('modal');
    if (modal) {
      var cancel = $('cancel'), confirm = $('confirm');
      if (cancel) cancel.onclick = function () { pendingAction = null; modal.close(); };
      if (confirm) confirm.onclick = function () {
        var fn = pendingAction;
        if (fn && fn() === false) return;
        pendingAction = null;
        modal.close();
      };
      modal.addEventListener('close', function () {
        pendingAction = null;
        var input = modal.querySelector('#maoEditInput');
        if (input) input.remove();
      });
      modal.addEventListener('click', function (event) {
        if (event.target !== modal) return;
        var rect = modal.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) modal.close();
      });
    }

    var menu = $('maoRecordMenu');
    if (menu) {
      if ($('maoRecordClose')) $('maoRecordClose').onclick = function () { menu.close(); };
      menu.addEventListener('click', function (event) {
        if (event.target !== menu) return;
        var rect = menu.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) menu.close();
      });
    }

    if ($('query')) $('query').oninput = function () { pageSize = 40; renderHistory(); };
    if ($('more')) $('more').onclick = function () { pageSize += 40; renderHistory(); };
    if ($('history')) {
      $('history').onclick = function (event) {
        var button = event.target.closest('[data-pos]');
        if (!button || button.disabled) return;
        var entry = matched[Number(button.getAttribute('data-pos'))];
        var roleId = currentRoleId();
        if (!entry || !roleId) return;
        var result = typeof R.upsertMemory === 'function' ? R.upsertMemory(roleId, {
          content: entry.text,
          category: 'detail',
          importance: 3,
          source: 'manual',
          sourceMessageTime: Number(entry.message.time || entry.message.timestamp) || 0,
          sourceMessageIndex: entry.index
        }) : null;
        if (!result || !result.ok) {
          say(result && result.reason === 'save-failed' ? '保存失败：浏览器未允许本地存储。' : '未能加入长期记忆。');
          return;
        }
        say(result.duplicate ? '这条内容已在长期记忆中，已强化。' : '已加入长期记忆。');
        renderAll();
      };
    }
    if ($('library')) {
      $('library').onclick = function (event) {
        var button = event.target.closest('[data-act]');
        if (!button) return;
        var roleId = currentRoleId();
        var memory = findByKey(roleId, button.getAttribute('data-key'));
        if (!memory) { say('这条记忆已不存在，请刷新后重试。'); return; }
        var action = button.getAttribute('data-act');
        if (action === 'delete') { askDelete(memory); return; }
        var next = action === 'confirm' ? 'confirmed' : (memory.status === 'fixed' ? 'confirmed' : 'fixed');
        if (!updateMemory(roleId, memory, { status: next })) { say('保存失败：浏览器未允许本地存储。'); return; }
        say('记忆状态已更新为「' + STATUS_ZH[next] + '」。');
        renderAll();
      };
    }

    if ($('remind')) {
      $('remind').onclick = function () {
        var roleId = currentRoleId();
        if (!roleId) return;
        var next = !autoOn(roleId);
        try { localStorage.setItem('chat_summary_auto_' + roleId, next ? '1' : '0'); } catch (e) {
          say('保存失败：浏览器未允许本地存储。');
          return;
        }
        say(next ? '已开启整理提醒，聊天页会在达到阈值时提示。' : '已关闭整理提醒。');
        renderStudio();
      };
    }
    if ($('interval')) {
      $('interval').onchange = function () {
        var roleId = currentRoleId();
        if (!roleId) return;
        var value = parseInt($('interval').value, 10);
        if (isNaN(value)) value = 20;
        value = Math.max(1, Math.min(200, value));
        $('interval').value = value;
        try { localStorage.setItem('chat_summary_interval_' + roleId, String(value)); } catch (e) {
          say('保存失败：浏览器未允许本地存储。');
          return;
        }
        say('整理阈值已更新为 ' + value + ' 条。');
        renderStudio();
      };
    }
    if ($('cats')) {
      $('cats').onclick = function (event) {
        var chip = event.target.closest('[data-cat]');
        if (!chip) return;
        var key = chip.getAttribute('data-cat');
        var index = ui.cats.indexOf(key);
        if (index >= 0) ui.cats.splice(index, 1); else ui.cats.push(key);
        chip.setAttribute('aria-pressed', String(ui.cats.indexOf(key) >= 0));
        saveUI();
      };
    }
    if ($('recent')) {
      $('recent').onchange = function () {
        var value = parseInt($('recent').value, 10);
        if (isNaN(value)) value = 30;
        ui.recent = Math.max(1, Math.min(200, value));
        $('recent').value = ui.recent;
        saveUI();
        renderStudio();
      };
    }
    if ($('recentBtn')) $('recentBtn').onclick = function () { summarizeRecent($('recentBtn')); };
    if ($('batchBtn')) $('batchBtn').onclick = function () { summarizeBatch($('batchBtn')); };
    if ($('dedup')) $('dedup').onclick = renderDedup;
    if ($('merge')) $('merge').onclick = renderMerge;
    if ($('mode')) {
      $('mode').onclick = function () {
        sumConfig.mode = sumConfig.mode === 'separate' ? 'merged' : 'separate';
        $('mode').textContent = sumConfig.mode === 'separate' ? '[ SEPARATE ]' : '[ MERGED ]';
        if (!saveSumConfig()) say('参数保存失败：浏览器未允许本地存储。');
      };
    }
    if ($('saveConfig')) {
      $('saveConfig').onclick = function () {
        if (saveSumConfig()) say('整理参数已保存。');
        else say('参数保存失败：浏览器未允许本地存储。');
      };
    }

    bindKey($('maoStudioBack'), closeStudio);
    bindKey($('maoStudioDone'), closeStudio);
  }

  /* ---------------- 启动 ---------------- */

  /* 入口角色定位：桌面入口不带角色（沿用上次选择）；聊天设置入口属"当前角色"，
   * 若入口未显式带参则从 referrer 读取同一工作流的 roleId，避免跨角色串用。 */
  function queryParam(search, name) {
    var match = new RegExp('[?&]' + name + '=([^&#]*)').exec(String(search || ''));
    if (!match) return '';
    try { return decodeURIComponent(match[1]); } catch (e) { return match[1]; }
  }
  function entryRoleId() {
    var own = queryParam(window.location.search, 'roleId') || queryParam(window.location.search, 'id');
    if (own) return own;
    if (!document.referrer) return '';
    return queryParam(document.referrer, 'roleId') || queryParam(document.referrer, 'id');
  }
  function applyEntryRole() {
    var wanted = entryRoleId();
    if (!wanted) return;
    var list = roles();
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].id) === String(wanted)) {
        if (ui.active !== String(wanted)) { ui.active = String(wanted); saveUI(); }
        return;
      }
    }
  }

  function init() {
    var phone = $('phoneTheme');
    var container = phone && phone.querySelector('.memory-container');
    var indexPanel = $('maoIndex'), studio = $('maoStudio');
    if (!phone || !container || !indexPanel || !studio) return;

    applyEntryRole();

    phone.append(studio, $('status'), $('scope'));
    var divider = container.querySelector('.avatar-divider');
    if (divider) divider.after(indexPanel);

    var indexButton = document.createElement('button');
    indexButton.type = 'button';
    indexButton.id = 'maoIndexTrigger';
    indexButton.className = 'mao-index-trigger';
    indexButton.textContent = '[ INDEX + ]';
    indexButton.setAttribute('aria-expanded', 'false');
    indexButton.setAttribute('aria-controls', 'maoIndex');
    var strip = phone.querySelector('.avatar-strip');
    if (strip) strip.append(indexButton);
    indexButton.onclick = function () {
      indexPanel.hidden = !indexPanel.hidden;
      indexButton.setAttribute('aria-expanded', String(!indexPanel.hidden));
      indexButton.textContent = indexPanel.hidden ? '[ INDEX + ]' : '[ INDEX − ]';
      if (!indexPanel.hidden) renderIndex();
    };

    var edit = phone.querySelector('.top-nav .nav-text:last-child');
    if (edit) {
      edit.setAttribute('role', 'button');
      edit.tabIndex = 0;
      edit.setAttribute('aria-controls', 'maoStudio');
      edit.setAttribute('aria-expanded', 'false');
      bindKey(edit, openStudio);
    }

    var back = phone.querySelector('.top-nav .nav-text:first-child');
    if (back) {
      back.setAttribute('role', 'button');
      back.tabIndex = 0;
      bindKey(back, function () {
        if (!indexPanel.hidden) { indexButton.click(); return; }
        if (window.history.length > 1 && document.referrer) window.history.back();
        else window.location.href = '../../index.html';
      });
    }

    bind();
    renderAll();
    applyMoodTheme();
    recoverSummary().then(function () { renderAll(); });
  }

  window.MAOMemorySpace = {
    version: '20261214v5',
    roleId: function () { return currentRoleId(); },
    roles: function () { return roles().map(function (role) { return { id: String(role.id), name: role.name }; }); },
    memories: function () { return memories(currentRoleId()).length; },
    render: function () { renderAll(); return true; },
    state: function () { return { active: ui.active, cats: ui.cats.slice(), recent: ui.recent }; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
