/* couple-adapter.js — 正式业务适配层（不修改最终原稿 DOM/CSS/JS）
 *
 * 真原稿：our-space-enhanced-preview-v2.html（2026-12-18 最终增强原稿）
 * 本文件只做三件事：
 *   1. 把原稿展示接到正式角色 / 正式存储键（沿用上一版情侣空间的角色隔离键，不覆盖历史档案）
 *   2. 把原稿的编辑资料、共同心愿、双人同频邀请接到正式业务与聊天历史原子写入
 *   3. 补齐返回真实桌面、写失败提示与旧内置头像过滤
 *
 * 正式存储键（与旧版保持完全一致）：
 *   maoer_couple_profile_<roleId> / _bucket_ / _moments_ / _msgs_ / _checkin_ / _mood_
 * 原稿自带的预览键 maoer_our_space_profile_v1 / _wishes_v1 / _invite_v1 仅由原稿代码触碰，
 * 本适配层不把正式资料写入全局预览键，避免不同角色串档。
 */
(function () {
  'use strict';

  var urlParams = new URLSearchParams(window.location.search);
  var $ = function (id) { return document.getElementById(id); };

  function sharedRoles() {
    try {
      var ps = window.PhoneStorage;
      if (ps && typeof ps.getCharacters === 'function') {
        var list = ps.getCharacters() || [];
        if (Array.isArray(list)) {
          return list.filter(function (r) { return r && r.id != null && String(r.id).trim(); });
        }
      }
    } catch (e) {}
    try {
      var legacy = JSON.parse(localStorage.getItem('ai_custom_characters') || '[]');
      if (Array.isArray(legacy)) {
        return legacy.filter(function (r) { return r && r.id != null && String(r.id).trim(); });
      }
    } catch (e) {}
    return [];
  }

  function sharedCurrentRoleId() {
    try {
      var ps = window.PhoneStorage;
      if (ps && typeof ps.getCurrentContactId === 'function') return String(ps.getCurrentContactId() || '');
    } catch (e) {}
    return '';
  }

  function validatedRoleId(id) {
    if (id == null || !String(id).trim()) return '';
    var hit = sharedRoles().filter(function (r) { return String(r.id) === String(id); })[0];
    return hit ? String(hit.id) : '';
  }

  // URL 指定 → 共享当前角色；参数冲突或角色不存在时禁止落库。
  var requested = urlParams.getAll('id').concat(urlParams.getAll('roleId'));
  var explicitRole = requested.length
    ? (requested.every(function (id) { return id === requested[0]; }) ? requested[0] : '')
    : null;
  var roleId = explicitRole !== null ? validatedRoleId(explicitRole) : validatedRoleId(sharedCurrentRoleId());
  var canStore = !!roleId;

  var K = {
    profile: roleId ? 'maoer_couple_profile_' + roleId : '',
    bucket: roleId ? 'maoer_couple_bucket_' + roleId : '',
    moments: roleId ? 'maoer_couple_moments_' + roleId : '',
    msgs: roleId ? 'maoer_couple_msgs_' + roleId : '',
    checkin: roleId ? 'maoer_couple_checkin_' + roleId : '',
    mood: roleId ? 'maoer_couple_mood_' + roleId : ''
  };

  /* ---------------- 存储保护：与旧版同一套规则 ---------------- */
  var originalRaw = Object.create(null);
  var invalidStoredKeys = Object.create(null);

  function read(k, d) {
    if (!canStore || !k) return d;
    try {
      var raw = localStorage.getItem(k);
      originalRaw[k] = raw;
      if (raw === null) return d;
      var parsed = JSON.parse(raw);
      var typeOk = parsed !== null && (Array.isArray(d)
        ? Array.isArray(parsed)
        : (typeof d === 'object' ? typeof parsed === 'object' && !Array.isArray(parsed) : typeof parsed === typeof d));
      if (!typeOk) { invalidStoredKeys[k] = true; return d; }
      return parsed;
    } catch (e) {
      invalidStoredKeys[k] = true;
      return d;
    }
  }

  var storeWarned = false;
  function write(k, v) {
    if (!canStore || !k) { toast('未绑定有效角色，只能查看不能保存'); return false; }
    if (invalidStoredKeys[k]) { toast('原有存档无法读取，为保护数据已禁止覆盖'); return false; }
    try {
      var current = localStorage.getItem(k);
      if (Object.prototype.hasOwnProperty.call(originalRaw, k) && current !== originalRaw[k]) {
        toast('资料已在其他标签页更新，请刷新后重试');
        return false;
      }
      var payload = JSON.stringify(v);
      localStorage.setItem(k, payload);
      if (localStorage.getItem(k) !== payload) throw new Error('Couple storage readback mismatch');
      originalRaw[k] = payload;
      return true;
    } catch (e) {
      if (!storeWarned) { storeWarned = true; toast('本机存储空间不足，这次修改没能保存'); }
      return false;
    }
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $('coupleToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'coupleToast';
      el.setAttribute('role', 'status');
      el.style.cssText = 'position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:500;max-width:78%;padding:10px 14px;background:rgba(255,255,255,.96);border:1px solid var(--line);color:var(--ink);font:10px/1.6 var(--mono);letter-spacing:1px;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.08);opacity:0;pointer-events:none;transition:opacity .25s ease;';
      document.body.appendChild(el);
    }
    el.textContent = String(msg || '');
    el.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.style.opacity = '0'; }, 2200);
  }

  /* ---------------- 正式数据读取（保留旧字段，不覆盖历史档案） ---------------- */
  var profileDefaults = {
    nameA: '', nickA: '', bioA: '', nameB: '', nickB: '', bioB: '',
    startDate: '', anniversary: '', partnerId: '', myAvatar: '', taAvatar: ''
  };
  var storedProfile = read(K.profile, {});
  var profileRaw = Object.assign({}, profileDefaults, (storedProfile && typeof storedProfile === 'object' && !Array.isArray(storedProfile)) ? storedProfile : {});
  var bucket = read(K.bucket, []);
  var moments = read(K.moments, []);
  var msgs = read(K.msgs, []);
  var checkins = read(K.checkin, []);
  var mood = read(K.mood, {});
  if (!Array.isArray(bucket)) bucket = [];
  if (!Array.isArray(moments)) moments = [];
  if (!Array.isArray(msgs)) msgs = [];
  if (!Array.isArray(checkins)) checkins = [];
  if (!mood || typeof mood !== 'object' || Array.isArray(mood)) mood = {};

  function myProfile() {
    try {
      var ps = window.PhoneStorage;
      if (ps && typeof ps.getMyProfile === 'function') {
        var p = ps.getMyProfile();
        if (p && typeof p === 'object') return p;
      }
    } catch (e) {}
    try {
      var p2 = JSON.parse(localStorage.getItem('myProfile') || 'null');
      if (p2 && typeof p2 === 'object') return p2;
    } catch (e) {}
    return {};
  }

  function roleById(id) {
    if (!id) return null;
    return sharedRoles().filter(function (r) { return String(r.id) === String(id); })[0] || null;
  }

  var partnerId = validatedRoleId(profileRaw.partnerId) || roleId || '';
  var partnerRole = roleById(partnerId);

  /* ---------------- 头像：只认安全协议，剔除旧内置动物头像 ---------------- */
  function isRetiredBuiltinAvatar(src) {
    if (!src) return false;
    try {
      var ps = window.PhoneStorage;
      if (ps && typeof ps.isRetiredBuiltinAvatar === 'function' && ps.isRetiredBuiltinAvatar(src)) return true;
    } catch (e) {}
    var s = String(src).trim();
    if (/\/assets\/avatar-(?:bunny|cat|cat-dark)\.svg(?:[?#]|$)/i.test(s)) return true;
    if (/^data:image\/svg\+xml/i.test(s)) {
      var decoded = s;
      try { decoded = decodeURIComponent(s); } catch (e) {}
      if (/viewBox="0 0 200 200"/.test(decoded) &&
          /(?:<ellipse cx="68\.75"|<path d="M44 68 L32 20 L76 44 Z"|<circle cx="100" cy="100" r="100" fill="#(?:f5f5f6|e8e8ea)")/i.test(decoded)) {
        return true;
      }
    }
    return false;
  }

  function safeAvatar(src) {
    var v = String(src == null ? '' : src).trim();
    if (!v || isRetiredBuiltinAvatar(v)) return '';
    if (!/^(?:data:image\/(?:png|jpe?g|gif|webp|bmp|avif|svg\+xml);|https?:\/\/|blob:|\.{0,2}\/)/i.test(v)) return '';
    if (/[\u0000-\u001f"'\\]/.test(v)) return '';
    return v;
  }

  function avatarOf(which) {
    var me = myProfile();
    if (which === 'me') return safeAvatar(profileRaw.myAvatar || me.avatar || me.avatarUrl || me.photo || '');
    var roleAvatar = partnerRole ? (partnerRole.avatar || partnerRole.avatarUrl || partnerRole.photo || '') : '';
    return safeAvatar(profileRaw.taAvatar || roleAvatar);
  }

  function displayNames() {
    var me = myProfile();
    var myName = String(me.nickname || me.name || '我').trim() || '我';
    var roleName = partnerRole
      ? (String(partnerRole.nickname || partnerRole.name || partnerRole.displayName || 'TA').trim() || 'TA')
      : 'TA';
    return {
      meName: myName,
      roleName: roleName,
      a: String(profileRaw.nameA || '').trim() || myName,
      b: String(profileRaw.nameB || '').trim() || roleName
    };
  }

  /* ---------------- 日期（保持与原稿完全相同的计算与展示口径） ---------------- */
  function pad2(n) { return String(n).padStart(2, '0'); }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function parseISODate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return null;
    var d = new Date(s + 'T00:00:00');
    return isNaN(d.getTime()) ? null : d;
  }
  function daysBetween(start, end) {
    var a = parseISODate(start);
    var b = parseISODate(end);
    if (!a || !b) return NaN;
    return Math.floor((b - a) / 86400000);
  }
  function daysTogether() {
    if (!profileRaw.startDate) return 0;
    var diff = daysBetween(profileRaw.startDate, todayISO());
    return diff >= 0 ? diff + 1 : 0;
  }
  function daysToAnniversary() {
    if (!profileRaw.anniversary || !parseISODate(profileRaw.anniversary)) return null;
    var now = new Date(todayISO() + 'T00:00:00');
    var parts = profileRaw.anniversary.split('-').map(Number);
    var target = new Date(now.getFullYear(), parts[1] - 1, parts[2]);
    if (target < now) target = new Date(now.getFullYear() + 1, parts[1] - 1, parts[2]);
    return Math.ceil((target - now) / 86400000);
  }
  function formatDate(value) {
    var s = String(value || '');
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    return m ? m[1] + '.' + m[2] + '.' + m[3] : s;
  }
  function truncate(text, max) {
    var s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    return s.length > max ? s.slice(0, max) + '…' : s;
  }

  /* ---------------- 渲染到原稿 DOM（不改原稿结构/CSS） ---------------- */
  var nameAEl = document.querySelector('.name-aki');
  var nameBEl = document.querySelector('.name-una');
  var metaAEl = document.querySelector('.p-aki .card-meta');
  var metaBEl = document.querySelector('.p-una .card-meta');
  var portraitAEl = document.querySelector('.p-aki .portrait');
  var portraitBEl = document.querySelector('.p-una .portrait');
  var togetherStrong = document.querySelector('.days-left strong');
  var progressEl = document.querySelector('.progress-fill');
  var nextTargetEl = document.querySelector('.info-text > div:last-child');

  function renderPortraits() {
    [[portraitAEl, avatarOf('me')], [portraitBEl, avatarOf('partner')]].forEach(function (pair) {
      var el = pair[0];
      if (!el) return;
      if (pair[1]) {
        el.style.backgroundColor = '';
        el.style.backgroundImage = 'url("' + pair[1] + '")';
      } else {
        el.style.backgroundImage = 'none';
        el.style.backgroundColor = '#dedede';
      }
    });
  }

  function renderDisplay() {
    var names = displayNames();
    if (nameAEl) nameAEl.textContent = names.a;
    if (nameBEl) nameBEl.textContent = names.b;
    if (metaAEl) metaAEl.textContent = String(profileRaw.nickA || names.a).toUpperCase() + ' / ' + (profileRaw.startDate ? String(profileRaw.startDate).slice(0, 4) : 'OUR STORY');
    if (metaBEl) metaBEl.textContent = String(profileRaw.nickB || names.b).toUpperCase() + ' / ' + (profileRaw.startDate ? String(profileRaw.startDate).slice(0, 4) : 'OUR STORY');

    var days = daysTogether();
    if (togetherStrong) {
      togetherStrong.innerHTML = String(days) + ' <span style="font-size:10px;font-weight:400;color:var(--muted)">DAYS</span>';
    }
    if (progressEl) progressEl.style.width = Math.min(100, (days / 520) * 100) + '%';
    if (nextTargetEl) {
      var spans = nextTargetEl.querySelectorAll('span');
      if (spans.length > 1) {
        spans[0].textContent = 'NEXT TARGET';
        if (profileRaw.anniversary) {
          var n = daysToAnniversary();
          spans[1].textContent = n === 0 ? 'ANNIVERSARY TODAY' : (n == null ? '520 DAYS' : 'ANNIVERSARY · ' + n + ' DAYS');
        } else {
          spans[1].textContent = '520 DAYS';
        }
      }
    }
    var quote = $('typingQuote');
    if (quote) {
      if (profileRaw.nickA || profileRaw.nickB) quote.setAttribute('aria-label', [profileRaw.nickA, profileRaw.nickB].filter(Boolean).join(' × '));
      else quote.removeAttribute('aria-label');
    }
    renderPortraits();
  }

  /* ---------------- 返回真实桌面 ---------------- */
  var backButton = document.querySelector('.nav button:first-child');
  if (backButton) {
    backButton.addEventListener('click', function () { window.location.href = '../index.html'; });
  }

  /* ---------------- 双人资料编辑：接到角色隔离正式档 ---------------- */
  var editOverlay = $('editOverlay');

  function fillEditor() {
    var names = displayNames();
    if ($('profileNameA')) $('profileNameA').value = profileRaw.nameA || names.a || '';
    if ($('profileNickA')) $('profileNickA').value = profileRaw.nickA || '';
    if ($('profileBioA')) $('profileBioA').value = profileRaw.bioA || '';
    if ($('profileNameB')) $('profileNameB').value = profileRaw.nameB || names.b || '';
    if ($('profileNickB')) $('profileNickB').value = profileRaw.nickB || '';
    if ($('profileBioB')) $('profileBioB').value = profileRaw.bioB || '';
    if ($('profileStartDate')) $('profileStartDate').value = profileRaw.startDate || '';
    if ($('profileAnniversary')) $('profileAnniversary').value = profileRaw.anniversary || '';
  }

  var editButton = document.querySelector('.nav button:last-child');
  if (editButton) editButton.addEventListener('click', fillEditor);

  function closeEditor() {
    if (!editOverlay) return;
    editOverlay.classList.remove('active');
    editOverlay.setAttribute('aria-hidden', 'true');
  }

  var originalSaveButton = $('profileSave');
  if (originalSaveButton && originalSaveButton.parentNode) {
    // 原稿的保存监听写全局预览键；用同款按钮替换监听，正式资料只写入角色隔离键。
    var saveButton = originalSaveButton.cloneNode(true);
    originalSaveButton.parentNode.replaceChild(saveButton, originalSaveButton);
    saveButton.addEventListener('click', function () {
      if (!canStore) { toast('未绑定有效角色，只能查看不能保存'); return; }
      var names = displayNames();
      var next = Object.assign({}, profileRaw, {
        nameA: String($('profileNameA').value || '').trim() || names.a,
        nickA: String($('profileNickA').value || '').trim(),
        bioA: String($('profileBioA').value || '').trim(),
        nameB: String($('profileNameB').value || '').trim() || names.b,
        nickB: String($('profileNickB').value || '').trim(),
        bioB: String($('profileBioB').value || '').trim(),
        startDate: $('profileStartDate').value || '',
        anniversary: $('profileAnniversary').value || '',
        partnerId: validatedRoleId(profileRaw.partnerId) || roleId
      });
      if (isRetiredBuiltinAvatar(next.myAvatar)) next.myAvatar = '';
      if (isRetiredBuiltinAvatar(next.taAvatar)) next.taAvatar = '';
      if (next.startDate && next.startDate > todayISO()) {
        alert('在一起的日期不能晚于今天。');
        return;
      }
      if (!write(K.profile, next)) return;
      profileRaw = next;
      partnerId = validatedRoleId(profileRaw.partnerId) || roleId;
      partnerRole = roleById(partnerId);
      renderDisplay();
      renderArchive();
      renderInviteIdentity();
      fillEditor();
      closeEditor();
      toast('资料已保存');
    });
  }

  /* ---------------- 共同心愿：读取/写回旧版 maoer_couple_bucket_<roleId> ---------------- */
  var drawerContent = document.querySelector('.drawer-content');
  var wishAdd = document.querySelector('.add-todo');

  function wishTextOf(row) {
    var textEl = row.querySelector('.todo-text');
    if (!textEl) return '';
    var clone = textEl.cloneNode(true);
    var tags = clone.querySelectorAll('.todo-tag');
    Array.prototype.forEach.call(tags, function (t) { t.remove(); });
    return String(clone.textContent || '').trim();
  }

  function validWishes() {
    return bucket.filter(function (x) { return x && typeof x === 'object' && String(x.text || '').trim(); });
  }

  function renderWishes() {
    if (!drawerContent || !wishAdd) return;
    var oldRows = drawerContent.querySelectorAll('.todo-item');
    Array.prototype.forEach.call(oldRows, function (row) { row.remove(); });
    validWishes().forEach(function (item) {
      var row = document.createElement('div');
      row.className = 'todo-item' + (item.done ? ' done' : '');
      row.setAttribute('data-adapter-wish', '1');
      if (item.id != null) row.setAttribute('data-id', String(item.id));
      var box = document.createElement('span');
      box.className = 'todo-box';
      box.textContent = item.done ? '[ ✓ ]' : '[  ]';
      var text = document.createElement('span');
      text.className = 'todo-text';
      text.textContent = String(item.text);
      row.appendChild(box);
      row.appendChild(text);
      wishAdd.parentNode.insertBefore(row, wishAdd);
    });
  }

  function syncWishesFromDom() {
    if (!drawerContent) return;
    var rows = drawerContent.querySelectorAll('.todo-item');
    var existing = validWishes();
    var usedIdx = Object.create(null);
    var next = [];
    var assignments = [];

    Array.prototype.forEach.call(rows, function (row, index) {
      var text = wishTextOf(row);
      if (!text) return;
      var done = row.classList.contains('done');
      var id = row.getAttribute('data-id') || '';
      var match = null;
      if (id) {
        for (var i = 0; i < existing.length; i++) {
          if (!usedIdx[i] && String(existing[i].id) === id) { match = existing[i]; usedIdx[i] = true; break; }
        }
      }
      if (!match && !id) {
        for (var j = 0; j < existing.length; j++) {
          if (!usedIdx[j] && String(existing[j].text).trim() === text) { match = existing[j]; usedIdx[j] = true; break; }
        }
      }
      var item;
      if (match) {
        item = Object.assign({}, match, { text: text, done: done });
      } else {
        item = { id: 'w' + Date.now().toString(36) + index, text: text, done: done, created: todayISO() };
      }
      next.push(item);
      assignments.push([row, item]);
    });

    // 未渲染但磁盘里存在的条目原样保留，避免任何历史清单被误删。
    existing.forEach(function (item, i) { if (!usedIdx[i]) next.push(item); });

    if (!write(K.bucket, next)) {
      renderWishes();
      return;
    }
    bucket = next;
    assignments.forEach(function (pair) {
      if (pair[1] && pair[1].id != null) pair[0].setAttribute('data-id', String(pair[1].id));
    });
  }

  if (drawerContent) {
    // 原稿 + NEW WISH 的新增表单仍由原稿脚本开合；它插入的新 .todo-item 带有原稿自己的点击监听。
    drawerContent.addEventListener('click', function (e) {
      var row = e.target && e.target.closest ? e.target.closest('.todo-item') : null;
      if (!row || !drawerContent.contains(row)) return;
      if (row.getAttribute('data-native-wish') === '1') {
        // 原稿自己的监听已经切换了 done 与方框文案，这里只同步正式存储。
        setTimeout(syncWishesFromDom, 0);
        return;
      }
      row.classList.toggle('done');
      var box = row.querySelector('.todo-box');
      if (box) box.textContent = row.classList.contains('done') ? '[ ✓ ]' : '[  ]';
      syncWishesFromDom();
    });

    if (typeof MutationObserver === 'function') {
      var observer = new MutationObserver(function (records) {
        records.forEach(function (rec) {
          Array.prototype.forEach.call(rec.addedNodes || [], function (node) {
            if (node && node.nodeType === 1 && node.classList && node.classList.contains('todo-item') && node.getAttribute('data-adapter-wish') !== '1') {
              node.setAttribute('data-native-wish', '1');
              setTimeout(function () { if (node.isConnected) syncWishesFromDom(); }, 0);
            }
          });
        });
      });
      observer.observe(drawerContent, { childList: true });
    }
  }

  /* ---------------- 档案记录 / 双人同频状态：读取正式历史，不展示假样例 ---------------- */
  var archiveTitle = null;
  if (drawerContent) {
    var titles = drawerContent.querySelectorAll('.drawer-section-title');
    for (var ti = 0; ti < titles.length; ti++) {
      if (/ARCHIVE LOG/i.test(titles[ti].textContent || '')) { archiveTitle = titles[ti]; break; }
    }
  }

  function makeLogRow(name, value, withPulse) {
    var row = document.createElement('div');
    row.className = 'log-item';
    row.setAttribute('data-adapter-log', '1');
    row.style.cursor = 'default';
    var left = document.createElement('span');
    left.className = 'log-name';
    left.textContent = name;
    if (withPulse) {
      var dot = document.createElement('span');
      dot.className = 'pulse-dot';
      left.appendChild(document.createTextNode(' '));
      left.appendChild(dot);
    }
    var right = document.createElement('span');
    right.className = 'log-val';
    right.textContent = value;
    row.appendChild(left);
    row.appendChild(right);
    return row;
  }

  function renderArchive() {
    if (!drawerContent || !archiveTitle) return;
    // 清掉原稿里的样例档案，改为正式数据。
    // 注意只清 ARCHIVE LOG 标题之后的 .log-item，保留标题之前的「发送双人同频邀请」入口。
    var old = drawerContent.querySelectorAll('.log-item');
    Array.prototype.forEach.call(old, function (row) {
      if (row.getAttribute('data-adapter-log') === '1') { row.remove(); return; }
      if (archiveTitle && (archiveTitle.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING)) row.remove();
    });

    var rows = [];
    if (canStore && partnerRole) {
      var pname = profileRaw.nickB || partnerRole.nickname || partnerRole.name || 'TA';
      rows.push(makeLogRow('双人同频状态', '已绑定 · ' + pname, true));
    } else {
      rows.push(makeLogRow('双人同频状态', '未绑定', true));
    }

    var momentList = moments.filter(function (x) { return x && typeof x === 'object' && String(x.text || '').trim(); })
      .slice().sort(function (a, b) { return String(b.created || '').localeCompare(String(a.created || '')); });
    if (momentList.length) {
      rows.push(makeLogRow(truncate(momentList[0].text, 18), formatDate(momentList[0].created) || '—', false));
    }

    var msgList = msgs.filter(function (x) { return x && typeof x === 'object' && String(x.text || '').trim(); })
      .slice().sort(function (a, b) { return (Number(b.ts) || 0) - (Number(a.ts) || 0); });
    if (msgList.length) {
      rows.push(makeLogRow(truncate(msgList[0].text, 18), String(msgList[0].time || '—'), false));
    }

    if (checkins.length) {
      var lastDate = String(checkins[checkins.length - 1] || '');
      rows.push(makeLogRow('同频打卡 · 累计 ' + checkins.length + ' 次', formatDate(lastDate) || '—', false));
    }

    var todayMood = Array.isArray(mood[todayISO()]) ? mood[todayISO()] : null;
    if (todayMood) {
      var moodText = todayMood.filter(Boolean).map(String).join(' / ').trim();
      if (moodText) rows.push(makeLogRow(truncate(moodText, 18), '今日心情', false));
    }

    rows.forEach(function (row) { drawerContent.appendChild(row); });
  }

  /* ---------------- 双人同频邀请：留在原稿请柬里，发送走正式聊天原子写入 ---------------- */
  function paintInviteAvatar(el, name, avatar, fallback) {
    if (!el) return;
    el.textContent = '';
    el.style.backgroundColor = '#dedede';
    el.style.backgroundImage = '';
    var img = safeAvatar(avatar);
    if (img) {
      el.style.backgroundColor = '';
      el.style.backgroundImage = 'url("' + img + '")';
    }
  }

  function renderInviteIdentity() {
    var names = displayNames();
    var myName = String(profileRaw.nickA || names.a).trim() || '我';
    var partnerName = String(profileRaw.nickB || names.b).trim() || 'TA';
    var meAvatar = avatarOf('me');
    var partnerAvatar = avatarOf('partner');
    if ($('inviteNameMe')) $('inviteNameMe').textContent = myName.toUpperCase();
    if ($('inviteNamePartner')) $('inviteNamePartner').textContent = partnerName.toUpperCase();
    paintInviteAvatar($('inviteAvatarMe'), myName, meAvatar, '我');
    paintInviteAvatar($('inviteAvatarPartner'), partnerName, partnerAvatar, 'TA');
    return { me: { name: myName, avatar: meAvatar }, partner: { name: partnerName, avatar: partnerAvatar } };
  }

  function chatHistoryUnsafe(partner) {
    try {
      var direct = localStorage.getItem('chat_history_' + partner);
      if (direct != null) {
        var parsed = JSON.parse(direct);
        if (!Array.isArray(parsed)) return true;
      }
    } catch (e) { return true; }
    return false;
  }

  window.maomaoSendChatMessage = function () {
    return new Promise(function (resolve) {
      if (!canStore || !partnerId) { resolve(false); return; }
      var partner = partnerId;
      var atomic = window.ChatHistoryAtomic;
      var precheck;
      if (atomic && typeof atomic.chatHistorySafe === 'function') {
        try { precheck = Promise.resolve(atomic.chatHistorySafe(partner, null, [])); }
        catch (e) { precheck = Promise.resolve(false); }
      } else {
        precheck = Promise.resolve(true);
      }
      precheck.then(function (atomicSafe) {
        if (chatHistoryUnsafe(partner) || !atomicSafe) {
          console.warn('[Couple] partner chat history corrupted or unavailable; skipping invitation write');
          resolve(false);
          return;
        }
        if (!atomic || typeof atomic.appendIf !== 'function') { resolve(false); return; }
        var message = {
          role: 'user',
          text: '♡ 邀请你绑定我们的情侣空间，从此以后，我们的纪念日、回忆、心愿清单，都存在这里啦。',
          time: Date.now(),
          type: 'text'
        };
        atomic.appendIf(partner, message, null, []).then(function (saved) {
          resolve(!!(saved && saved.ok));
        }).catch(function (error) {
          console.error('[Couple] partner invitation history persistence failed:', error);
          resolve(false);
        });
      }).catch(function () { resolve(false); });
    });
  };

  var previousOpenInvite = window.openInvite;
  if (typeof previousOpenInvite === 'function') {
    window.openInvite = function () {
      var result = previousOpenInvite.apply(this, arguments);
      renderInviteIdentity();
      if ($('inviteStatus')) $('inviteStatus').textContent = 'INVITATION READY · WAITING TO SEND';
      var btn = $('transmitBtn');
      if (btn) {
        btn.textContent = '[ SEAL & SEND ]';
        btn.classList.remove('waiting');
        btn.style.color = '';
        btn.style.borderColor = '';
      }
      return result;
    };
  }

  var previousTransmitInvite = window.transmitInvite;
  if (typeof previousTransmitInvite === 'function') {
    window.transmitInvite = function () {
      var result = previousTransmitInvite.apply(this, arguments);
      renderInviteIdentity();
      return result;
    };
  }

  /* ---------------- 启动 ---------------- */
  renderDisplay();
  renderWishes();
  renderArchive();
  renderInviteIdentity();
  fillEditor();
})();

/* ------------------------------------------------------------------
 * 2026-12-18 真机全屏适配（适配层注入，原稿 couple.html 保持逐字不变）
 * 根因：原稿 .phone 限宽 400px，430px 机型左右各露 15px 页面底色；高度写死 100vh，
 * 地址栏/应用内浏览器工具栏可见时比可视区高，底部信息条被推下屏。
 * 只改壳层宽高与安全区，原稿配色、字体、组件尺寸一律不动。
 * ------------------------------------------------------------------ */
(function injectMobileFit() {
  try {
    if (document.getElementById('couple-mobile-fit')) return;
    var style = document.createElement('style');
    style.id = 'couple-mobile-fit';
    style.textContent = [
      '@media (max-width: 767px) {',
      '  html, body { background: #ffffff !important; }',
      '  body { display: flex !important; justify-content: center !important; align-items: stretch !important; overflow: hidden !important; }',
      '  .phone { width: 100% !important; max-width: none !important;',
      '    height: 100vh !important; height: 100dvh !important; height: var(--mao-viewport-height, 100dvh) !important;',
      '    max-height: none !important; border-radius: 0 !important; box-shadow: none !important; }',
      '  .info-bar { bottom: calc(30px + max(0px, var(--mao-safe-bottom, 0px))) !important; }',
      '}',
      '@media (min-width: 768px) and (max-width: 1100px) {',
      '  .phone { height: 100vh !important; height: 100dvh !important; height: var(--mao-viewport-height, 100dvh) !important;',
      '    max-height: none !important; }',
      '}'
    ].join('\n');
    document.head.appendChild(style);
    if (!window.__maoSafeAreaReady) {
      var script = document.createElement('script');
      script.src = '../shared/js/safe-area.js?v=20261218a';
      script.defer = true;
      document.head.appendChild(script);
    }
  } catch (error) {}
})();
