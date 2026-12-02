/* MAOMAO group governance extension point.
 * Existing phone_groups remains the source of truth. No parallel chat engine.
 * Extension API: GroupGovernance.on(event, callback) / registerAction(name, policy).
 */
(function (root) {
  'use strict';
  if (root.GroupGovernance) return;
  var INVITATIONS = 'phone_group_invitations';
  var callbacks = Object.create(null), actions = Object.create(null);
  function id(v) { return String(v == null ? '' : v).trim(); }
  function members(g) { return g && Array.isArray(g.members) ? g.members.filter(Boolean) : []; }
  // Governance identity is the member id only. A display name is never an
  // identity: two members may share a name, and a removed member's id must not
  // silently resolve to whoever happens to carry that text as a nickname.
  function exact(g, v) {
    var target = id(v);
    if (!target) return [];
    return members(g).filter(function (m) { return id(m.id) === target; });
  }
  function find(g, v) {
    var matches = exact(g, v);
    return matches.length === 1 ? matches[0] : null;
  }
  function rank(g, who) {
    who = id(who);
    if (!g || !who) return 0;
    // A departed user must not retain owner powers over their old group.
    // Role-owned groups may continue their own role actions independently.
    if (who === '__user')
      return joined(g) && id(g.ownerId || '__user') === '__user' ? 3 : 0;
    var matches = exact(g, who);
    if (matches.length !== 1) return 0;
    var m = matches[0];
    return id(g.ownerId || '__user') === who ? 3 : isAdmin(m) ? 2 : 1;
  }
  function isAdmin(m) {
    return m && (typeof m.isAdmin === 'boolean' ? m.isAdmin : m.memberRole === 'admin');
  }
  function muteFlag(m) {
    return !!(m && (typeof m.muted === 'boolean' ? m.muted : m.isMuted === true));
  }
  function muteDeadline(m) {
    var until = Number(m && m.mutedUntil);
    return Number.isFinite(until) && until > 0 ? until : 0;
  }
  // Expired mutes are cleared on read so a finished mute never stays visible as
  // "禁言中" in the group panel while the member can already speak again.
  function expireMute(m, now) {
    if (!muteFlag(m)) return false;
    var deadline = muteDeadline(m);
    if (!deadline || deadline > (now || Date.now())) return false;
    m.muted = false; m.isMuted = false; m.mutedUntil = 0;
    return true;
  }
  function muted(m, now) {
    expireMute(m, now);
    return muteFlag(m);
  }
  function joined(g) { return !!g && g.userMembership !== 'left' && g.userMembership !== 'declined'; }
  function fail(code, message) { return { ok: false, code: code, message: message }; }
  function on(event, fn) {
    if (typeof fn !== 'function') return function () {};
    (callbacks[event] || (callbacks[event] = [])).push(fn);
    return function () { callbacks[event] = (callbacks[event] || []).filter(function (x) { return x !== fn; }); };
  }
  function emit(event, detail) {
    (callbacks[event] || []).concat(callbacks['*'] || []).forEach(function (fn) {
      try { fn(detail); } catch (e) { console.error('[GroupGovernance] callback', e); }
    });
  }
  function registerAction(name, spec) {
    if (!/^[a-z][a-z0-9_-]{1,39}$/.test(name) || actions[name] ||
        !spec || !['admin', 'owner'].includes(spec.scope) || typeof spec.run !== 'function') return false;
    actions[name] = spec;
    return true;
  }
  // Restore a rejected write in place. Replacing the whole object graph would
  // leave every previously rendered member card holding the failed values, so
  // member objects are matched back by id and reused.
  function restoreInPlace(target, source, originals) {
    Object.keys(target).forEach(function (k) { if (!(k in source)) delete target[k]; });
    Object.keys(source).forEach(function (k) {
      var next = source[k], current = target[k];
      if (Array.isArray(next)) {
        if (!Array.isArray(current)) current = target[k] = [];
        var reusable = Object.create(null);
        if (originals) Object.keys(originals).forEach(function (key) { reusable[key] = originals[key]; });
        current.forEach(function (item) {
          if (item && typeof item === 'object' && id(item.id) && !reusable[id(item.id)]) reusable[id(item.id)] = item;
        });
        current.length = next.length;
        next.forEach(function (item, index) {
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            var slot = current[index];
            var reuse = (id(item.id) && reusable[id(item.id)]) ||
              (slot && typeof slot === 'object' && !Array.isArray(slot) ? slot : null) || {};
            restoreInPlace(reuse, item);
            current[index] = reuse;
          } else current[index] = item;
        });
      } else if (next && typeof next === 'object') {
        if (!current || typeof current !== 'object' || Array.isArray(current)) current = target[k] = {};
        restoreInPlace(current, next);
      } else target[k] = next;
    });
  }
  function apply(request) {
    request = request || {};
    var g = request.group, actor = id(request.actorId), name = id(request.action), spec = actions[name];
    if (!g || !g.id || !Array.isArray(g.members)) return fail('INVALID_GROUP', '群聊数据无效');
    if (!spec) return fail('UNKNOWN_ACTION', '没有这个群管理动作');
    // Duplicate member ids make every authority lookup ambiguous; fail closed
    // instead of letting one of the copies act for the other.
    if (actor !== '__user' && exact(g, actor).length > 1)
      return fail('DUPLICATE_MEMBER', '群成员身份重复，无法确认操作者');
    var actorRank = rank(g, actor);
    if (actorRank < (spec.scope === 'owner' ? 3 : 2)) return fail('NO_PERMISSION', '没有群管理权限');
    if (actor !== '__user' && (!g.settings || g.settings.allowRoleActions !== true))
      return fail('DISABLED', '尚未开启角色自主群管理');
    var before;
    try { before = JSON.stringify(g); } catch (e) { return fail('INVALID_GROUP', '群聊数据无效'); }
    var originals = Object.create(null);
    members(g).forEach(function (m) {
      var key = id(m && m.id);
      if (key && !originals[key]) originals[key] = m;
    });
    function restore() { restoreInPlace(g, JSON.parse(before), originals); }
    var target = id(request.target), result;
    var targetMatches = target ? exact(g, target) : [];
    if (targetMatches.length > 1) return fail('DUPLICATE_MEMBER', '群成员身份重复，无法确定唯一目标');
    var targetMember = targetMatches[0] || null;
    try {
      result = spec.run({ group: g, actor: actor, actorRank: actorRank, target: target,
        member: targetMember, options: request.options || {}, members: members(g) });
    } catch (e) { restore(); return fail('ACTION_FAILED', '群管理操作失败'); }
    if (!result || !result.ok) { restore(); return result || fail('ACTION_FAILED', '群管理操作失败'); }
    // Re-check the authority after the action body ran. A registered action
    // must not be able to hand out powers it did not have when it started.
    if (rank(g, actor) < (spec.scope === 'owner' ? 3 : 2)) {
      restore(); return fail('PERMISSION_CHANGED', '权限已变化，操作未生效');
    }
    if (targetMember && spec.removesTarget !== true && exact(g, target).length !== 1) {
      restore(); return fail('TARGET_CHANGED', '目标成员已变化，操作未生效');
    }
    var actionSaved = false;
    try { actionSaved = typeof request.save === 'function' && request.save() === true; }
    catch (e) { actionSaved = false; }
    if (!actionSaved) {
      restore(); return fail('SAVE_FAILED', '保存失败，操作未生效');
    }
    emit('group:changed', { groupId: id(g.id), actorId: actor, action: name, targetId: target });
    emit('action:' + name, { groupId: id(g.id), actorId: actor, targetId: target });
    return result;
  }
  function editable(ctx) {
    var m = ctx.member;
    if (!m) return fail('TARGET_NOT_FOUND', '没有找到唯一的目标成员');
    if (id(m.id) === ctx.actor) return fail('SELF_ACTION', '不能管理自己');
    if (id(ctx.group.ownerId || '__user') === id(m.id)) return fail('OWNER_PROTECTED', '不能对群主操作');
    if (ctx.actorRank < 3 && isAdmin(m)) return fail('ADMIN_PROTECTED', '管理员不能操作其他管理员');
    return { ok: true };
  }
  // A group title is decoration, never authority. Reserved governance words are
  // rejected so a title cannot be used to impersonate the owner or an admin.
  var RESERVED_TITLES = ['群主', '群管理员', '管理员', '副群主', '群管', 'admin', 'administrator', 'owner'];
  function titleKey(v) {
    return id(v).toLowerCase().replace(/[\s\u200b-\u200d\ufeff]+/g, '').replace(/[·・._-]+/g, '');
  }
  registerAction('mute', { scope: 'admin', run: function (c) {
    var check = editable(c); if (!check.ok) return check;
    var raw = c.options.minutes;
    var permanent = raw === undefined || raw === null || raw === '';
    var minutes = permanent ? 0 : Number(raw);
    if (!permanent && (!Number.isFinite(minutes) || minutes < 0))
      return fail('INVALID_DURATION', '禁言时长无效');
    c.member.muted = true; c.member.isMuted = true;
    c.member.mutedUntil = minutes > 0
      ? Date.now() + Math.min(43200, Math.floor(minutes)) * 60000 : 0;
    return { ok: true, message: '已禁言「' + (c.member.nickname || c.member.name || '成员') + '」' };
  }});
  registerAction('unmute', { scope: 'admin', run: function (c) {
    var check = editable(c); if (!check.ok) return check;
    c.member.muted = false; c.member.isMuted = false; c.member.mutedUntil = 0;
    return { ok: true, message: '已解除禁言' };
  }});
  // Custom group title is group-local. Never edit the character's original profile.
  registerAction('set-title', { scope: 'admin', run: function (c) {
    var check = editable(c); if (!check.ok) return check;
    var title = id(c.options.title);
    if (title.length > 20 || /[\r\n]/.test(title)) return fail('INVALID_TITLE', '群头衔最多20个字');
    if (title && RESERVED_TITLES.indexOf(titleKey(title)) >= 0)
      return fail('RESERVED_TITLE', '群头衔不能冒用群主或管理员身份');
    c.member.title = title;
    return { ok: true, message: title
      ? '已为「' + (c.member.nickname || c.member.name || '成员') + '」设置专属头衔'
      : '已清除该成员的专属头衔' };
  }});
  registerAction('promote', { scope: 'owner', run: function (c) {
    if (!c.member || id(c.member.id) === id(c.group.ownerId)) return fail('INVALID_TARGET', '不能修改群主身份');
    c.member.isAdmin = true; c.member.memberRole = 'admin';
    if (!c.group.settings || typeof c.group.settings !== 'object') c.group.settings = {};
    // Appointing a role is an explicit owner authorization for its ordinary group actions.
    c.group.settings.allowRoleActions = true;
    return { ok: true, message: '已任命群管理员，可在群里接收管理指令' };
  }});
  registerAction('demote', { scope: 'owner', run: function (c) {
    if (!c.member || id(c.member.id) === id(c.group.ownerId)) return fail('INVALID_TARGET', '不能修改群主身份');
    c.member.isAdmin = false; c.member.memberRole = 'member'; return { ok: true, message: '已取消群管理员' };
  }});
  registerAction('rename', { scope: 'admin', run: function (c) {
    if (!c.target) return fail('INVALID_NAME', '群名不能为空');
    c.group.name = c.target.slice(0, 20); return { ok: true, message: '群名已修改' };
  }});
  registerAction('remove', { scope: 'admin', removesTarget: true, run: function (c) {
    var check = editable(c); if (!check.ok) return check;
    if (c.members.length <= 1) return fail('LAST_MEMBER', '不能移除最后一名群成员');
    c.group.members = c.members.filter(function (m) { return id(m.id) !== id(c.member.id); });
    return { ok: true, message: '已移出群成员' };
  }});
  registerAction('invite', { scope: 'admin', run: function (c) {
    var pool = Array.isArray(c.options.roles) ? c.options.roles : [];
    var matches = pool.filter(function (r) { return r && r.id != null && (id(r.id) === c.target || id(r.name) === c.target); });
    if (matches.length !== 1) return fail('ROLE_NOT_FOUND', '没有找到唯一角色');
    var role = matches[0];
    if (!id(role.id) || id(role.id) === '__user') return fail('INVALID_ROLE', '这个身份不能加入群聊');
    if (c.members.some(function (m) { return id(m.id) === id(role.id); })) return fail('ALREADY_MEMBER', '角色已在群里');
    c.group.members.push({ id: id(role.id), name: role.name || '角色', avatar: role.avatar || '',
      nickname: '', title: '', isAdmin: false, memberRole: 'member', muted: false, isMuted: false,
      activeFrom: '08:00', activeTo: '23:00', talkativeness: 0.5, replyThreshold: 55,
      interests: [], interestTags: [], expertiseTags: [], backgroundTags: [] });
    return { ok: true, message: '已邀请角色入群' };
  }});
  function read(storage, key) {
    try {
      var raw = storage.getItem(key);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch (e) { return null; }
  }
  function write(storage, key, value) {
    // Some storage adapters silently drop writes without throwing. Never report
    // an invitation or accepted group as saved until the same key reads back.
    try {
      var serialized = JSON.stringify(value);
      storage.setItem(key, serialized);
      return storage.getItem(key) === serialized;
    } catch (e) { return false; }
  }
  function eligible(group, roleId) {
    var m = find(group, roleId);
    return !!(group && m && id(m.id) === id(roleId) &&
      !joined(group) && (!group.settings || group.settings.allowRoleInvitations !== false));
  }
  function offerInvitation(req) {
    req = req || {};
    var storage = req.storage || root.localStorage, all = read(storage, 'phone_groups'), inbox = read(storage, INVITATIONS);
    if (!all || !inbox) return fail('INVALID_STORAGE', '群邀请存储不可用');
    var g = all.find(function (x) { return x && id(x.id) === id(req.groupId); });
    if (!eligible(g, req.inviterId)) return fail('INELIGIBLE', '当前不能发起这条群邀请');
    if (inbox.some(function (x) { return x && x.status === 'pending' && id(x.groupId) === id(g.id); }))
      return fail('DUPLICATE', '已有待处理的群邀请');
    var invitation = { id: 'gi_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10),
      groupId: id(g.id), inviterId: id(req.inviterId), status: 'pending', createdAt: Date.now() };
    inbox.push(invitation);
    if (!write(storage, INVITATIONS, inbox.slice(-100))) return fail('SAVE_FAILED', '邀请保存失败');
    emit('invitation:offered', invitation);
    return { ok: true, invitation: invitation };
  }
  // AI can propose a new role-owned group without creating one before the user accepts.
  function offerNewGroupInvitation(req) {
    req = req || {};
    var storage = req.storage || root.localStorage, all = read(storage, 'phone_groups'),
      inbox = read(storage, INVITATIONS), roles = read(storage, 'ai_custom_characters');
    if (!all || !inbox || !roles) return fail('INVALID_STORAGE', '群邀请所需数据无法读取');
    var inviter = roles.find(function (r) { return r && id(r.id) === id(req.inviterId); });
    var title = id(req.groupName).replace(/[\r\n<>]/g, '').slice(0, 20);
    if (!inviter || !title) return fail('INVALID_PROPOSAL', '群邀请信息无效');
    var requested = Array.isArray(req.memberIds) ? req.memberIds.map(id).filter(Boolean).slice(0, 5) : [];
    var selected = roles.filter(function (r) {
      return r && r.id != null && (id(r.id) === id(inviter.id) || requested.indexOf(id(r.id)) >= 0);
    });
    if (!selected.some(function (r) { return id(r.id) !== id(inviter.id); }))
      return fail('NEED_MEMBERS', '新群至少还需要一位已创建的角色');
    // Whitespace or duplicated role records can normalize to the same member id.
    // Reject the proposal now instead of saving an invite that can never be
    // accepted and blocks the inviter behind the pending/cooldown rules.
    var seen = Object.create(null), broken = false;
    selected.forEach(function (r) {
      var key = id(r.id);
      if (!key || key === '__user' || seen[key]) broken = true;
      seen[key] = true;
    });
    if (broken) return fail('DUPLICATE_MEMBER', '候选成员身份重复，无法创建群聊');
    if (inbox.some(function (x) { return x && x.status === 'pending' && id(x.inviterId) === id(inviter.id); }))
      return fail('ALREADY_PENDING', '这位角色已有待处理邀请');
    if (inbox.some(function (x) {
      return x && x.draftGroup && id(x.inviterId) === id(inviter.id) &&
        Date.now() - Number(x.createdAt || 0) < 24 * 60 * 60 * 1000;
    })) return fail('COOLDOWN', '请稍后再发新的群邀请');
    var gid = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    if (all.some(function (g) { return g && id(g.id) === gid; })) return fail('DUPLICATE_GROUP', '群编号冲突');
    var draft = {
      id: gid, name: title, avatar: '', ownerId: id(inviter.id), userMembership: 'left',
      members: selected.map(function (role) {
        return { id: id(role.id), name: role.name || '角色', avatar: role.avatar || '', nickname: '',
          title: '', isAdmin: false, memberRole: 'member', muted: false, isMuted: false, activeFrom: '08:00', activeTo: '23:00' };
      }), relationships: {}, settings: { allowRoleActions: true, allowRoleInvitations: true }
    };
    var invitation = { id: 'gi_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9),
      groupId: gid, inviterId: id(inviter.id), status: 'pending', createdAt: Date.now(), draftGroup: draft };
    inbox.push(invitation);
    if (!write(storage, INVITATIONS, inbox.slice(-100))) return fail('SAVE_FAILED', '入群邀请未保存');
    emit('invitation:offered', { id: invitation.id, groupId: gid, inviterId: id(inviter.id), draft: true });
    return { ok: true, invitation: invitation };
  }
  function pendingInvitations(storage) {
    storage = storage || root.localStorage;
    var all = read(storage, 'phone_groups'), inbox = read(storage, INVITATIONS);
    if (!all || !inbox) return [];
    return inbox.filter(function (x) {
      if (!x || x.status !== 'pending') return false;
      if (x.draftGroup) return x.draftGroup.ownerId === x.inviterId &&
        Array.isArray(x.draftGroup.members) && x.draftGroup.members.length >= 2;
      var g = all.find(function (v) { return v && id(v.id) === id(x.groupId); });
      return eligible(g, x.inviterId);
    }).map(function (x) {
      if (x.draftGroup) {
        var draftMember = find(x.draftGroup, x.inviterId);
        return { id: x.id, groupId: x.groupId, groupName: x.draftGroup.name || '新群聊',
          inviterId: x.inviterId, inviterName: draftMember && draftMember.name || '群成员', draft: true };
      }
      var g = all.find(function (v) { return v && id(v.id) === id(x.groupId); });
      var inviter = find(g, x.inviterId);
      return { id: x.id, groupId: x.groupId, groupName: g.name || '群聊',
        inviterId: x.inviterId, inviterName: inviter.nickname || inviter.name || '群成员' };
    });
  }
  function resolveInvitation(req) {
    req = req || {};
    var storage = req.storage || root.localStorage, all = read(storage, 'phone_groups'), inbox = read(storage, INVITATIONS);
    // Declining uses only the invitation inbox. A damaged group index must
    // not prevent safely dismissing an invitation or overwrite group data.
    if (!inbox) return fail('INVALID_STORAGE', '群邀请存储不可用');
    var inv = inbox.find(function (x) { return x && x.status === 'pending' && id(x.id) === id(req.id); });
    if (!inv) return fail('NOT_FOUND', '邀请已处理或不存在');
    var accepted = req.accept === true;
    // Refusing an invitation must never depend on stale/deleted role profiles
    // or group eligibility. It only closes this pending record and must not
    // create or modify any group or role.
    if (!accepted) {
      inv.status = 'declined'; inv.resolvedAt = Date.now();
      if (!write(storage, INVITATIONS, inbox))
        return fail('SAVE_FAILED', '拒绝邀请的状态未保存');
      emit('invitation:resolved', { groupId:id(inv.groupId), accepted:false,
        inviterId:id(inv.inviterId) });
      return { ok:true, accepted:false, groupId:id(inv.groupId) };
    }
    if (!all) return fail('INVALID_STORAGE', '群资料存储不可用，不能接受邀请');
    var g = inv.draftGroup || all.find(function (x) { return x && id(x.id) === id(inv.groupId); });
    if (inv.draftGroup) {
      if (!g || id(g.ownerId) !== id(inv.inviterId) || !find(g, inv.inviterId) ||
          all.some(function (existing) { return existing && id(existing.id) === id(g.id); }))
        return fail('INELIGIBLE', '新群邀请已经失效');
      var roles = read(storage, 'ai_custom_characters');
      if (!roles || g.members.some(function (m) { return !roles.some(function (r) { return r && id(r.id) === id(m.id); }); }))
        return fail('MISSING_ROLE', '群成员已变化，无法创建');
      // Old draft invites may already contain duplicated or reserved identities.
      // Refuse to materialize such a group; the invite stays declinable.
      var seenIds = Object.create(null), broken = false;
      g.members.forEach(function (m) {
        var key = id(m && m.id);
        if (!key || key === '__user' || seenIds[key]) broken = true;
        seenIds[key] = true;
      });
      if (broken) return fail('DUPLICATE_MEMBER', '群成员身份重复，无法创建');
    } else if (!eligible(g, inv.inviterId)) return fail('INELIGIBLE', '邀请已失效');
    var original = JSON.stringify(all);
    if (accepted) {
      g.userMembership = 'joined'; g.lastUserJoinedAt = Date.now();
      if (inv.draftGroup) all.push(g);
      if (!write(storage, 'phone_groups', all)) return fail('SAVE_FAILED', '入群保存失败');
    }
    inv.status = accepted ? 'accepted' : 'declined'; inv.resolvedAt = Date.now();
    if (!write(storage, INVITATIONS, inbox)) {
      if (accepted) try { storage.setItem('phone_groups', original); } catch (e) {}
      return fail('SAVE_FAILED', '邀请状态保存失败');
    }
    emit('invitation:resolved', { groupId: id(g.id), accepted: accepted, inviterId: id(inv.inviterId) });
    return { ok: true, accepted: accepted, groupId: id(g.id) };
  }
  // Accepting an invitation changes both the invitation inbox and phone_groups.
  // Run it inside the account+group cross-tab lock so a late accept cannot
  // revive a declined/expired invitation or duplicate an already created group.
  function resolveInvitationLocked(req) {
    req = req || {};
    var guard = root.MAOGroupWriteGuard;
    if (!guard || typeof guard.run !== 'function')
      return Promise.resolve(fail('LOCK_UNAVAILABLE', '当前页面无法安全处理群邀请；请更新浏览器后重试'));
    var storage = req.storage || root.localStorage;
    var preview = read(storage, INVITATIONS);
    if (!preview) return Promise.resolve(fail('INVALID_STORAGE', '群邀请存储不可用'));
    var pending = preview.find(function (x) { return x && x.status === 'pending' && id(x.id) === id(req.id); });
    if (!pending) return Promise.resolve(fail('NOT_FOUND', '邀请已处理或不存在'));
    var gid = id(pending.groupId);
    if (!gid) return Promise.resolve(fail('INVALID_GROUP', '邀请缺少群编号'));
    return guard.run({
      groupId: gid,
      allowMissing: !!pending.draftGroup,
      task: function (latestGroup, commit, context) {
        var inbox = read(storage, INVITATIONS), all = read(storage, 'phone_groups');
        if (!inbox) return fail('INVALID_STORAGE', '群邀请存储不可用');
        var inv = inbox.find(function (x) { return x && x.status === 'pending' && id(x.id) === id(req.id); });
        if (!inv) return fail('NOT_FOUND', '邀请已处理或不存在');
        var beforeInbox;
        try { beforeInbox = JSON.stringify(inbox); } catch (e) { return fail('INVALID_STORAGE', '群邀请存储不可用'); }
        if (req.accept !== true) {
          inv.status = 'declined'; inv.resolvedAt = Date.now();
          if (!write(storage, INVITATIONS, inbox)) return fail('SAVE_FAILED', '拒绝邀请的状态未保存');
          emit('invitation:resolved', { groupId: id(inv.groupId), accepted: false, inviterId: id(inv.inviterId) });
          return { ok: true, accepted: false, groupId: id(inv.groupId), code: 'DECLINED' };
        }
        if (!all) return fail('INVALID_STORAGE', '群资料存储不可用，不能接受邀请');
        var created = inv.draftGroup;
        if (created) {
          if (latestGroup) return fail('INELIGIBLE', '新群邀请已经失效');
          if (!created || id(created.ownerId) !== id(inv.inviterId) || !find(created, inv.inviterId) ||
              all.some(function (existing) { return existing && id(existing.id) === id(created.id); }))
            return fail('INELIGIBLE', '新群邀请已经失效');
          var roles = read(storage, 'ai_custom_characters');
          if (!roles || created.members.some(function (m) {
            return !roles.some(function (r) { return r && id(r.id) === id(m.id); });
          })) return fail('MISSING_ROLE', '群成员已变化，无法创建');
          var seenIds = Object.create(null), broken = false;
          created.members.forEach(function (m) {
            var key = id(m && m.id);
            if (!key || key === '__user' || seenIds[key]) broken = true;
            seenIds[key] = true;
          });
          if (broken) return fail('DUPLICATE_MEMBER', '群成员身份重复，无法创建');
        } else {
          if (!latestGroup) return fail('GROUP_MISSING', '群聊已不存在，邀请已失效');
          if (!eligible(latestGroup, inv.inviterId)) return fail('INELIGIBLE', '邀请已失效');
        }
        // Persist the receipt first; the group only materializes when the
        // receipt was written and read back, otherwise it is rolled back.
        inv.status = 'accepted'; inv.resolvedAt = Date.now();
        if (!write(storage, INVITATIONS, inbox)) return fail('SAVE_FAILED', '邀请状态保存失败');
        function undoReceipt() {
          try { storage.setItem(INVITATIONS, beforeInbox); } catch (e) {}
        }
        if (created) {
          created.userMembership = 'joined'; created.lastUserJoinedAt = Date.now();
          if (!context.create(created)) { undoReceipt(); return fail('SAVE_FAILED', '入群保存失败'); }
        } else {
          latestGroup.userMembership = 'joined'; latestGroup.lastUserJoinedAt = Date.now();
          if (!commit(latestGroup)) { undoReceipt(); return fail('SAVE_FAILED', '入群保存失败'); }
        }
        emit('invitation:resolved', { groupId: gid, accepted: true, inviterId: id(inv.inviterId) });
        return { ok: true, accepted: true, groupId: gid, code: 'ACCEPTED' };
      }
    }).then(function (result) {
      if (!result || !result.ok) return result || fail('TASK_FAILED', '邀请处理失败');
      return { ok: true, accepted: result.accepted === true, groupId: id(result.groupId) };
    });
  }
  function leave(req) {
    req = req || {};
    var g = req.group;
    if (!joined(g)) return fail('NOT_JOINED', '你当前不在群里');
    var before;
    try { before = JSON.stringify(g); }
    catch (e) { return fail('INVALID_GROUP', '群聊数据无效'); }
    g.userMembership = 'left';
    g.lastUserExit = { at: Date.now(), reason: 'user_left', groupName: id(g.name).slice(0, 30) };
    var leaveSaved = false;
    try { leaveSaved = typeof req.save === 'function' && req.save() === true; }
    catch (e) { leaveSaved = false; }
    if (!leaveSaved) {
      restoreInPlace(g, JSON.parse(before));
      return fail('SAVE_FAILED', '退群保存失败');
    }
    emit('group:user-left', { groupId: id(g.id), members: members(g).map(function (m) { return id(m.id); }), event: g.lastUserExit });
    return { ok: true };
  }
  function unjoinedGroupsForRole(roleId, storage) {
    var all = read(storage || root.localStorage, 'phone_groups');
    if (!all) return [];
    return all.filter(function (g) {
      return g && !joined(g) && members(g).some(function (m) { return id(m.id) === id(roleId); });
    }).slice(0, 6).map(function (g) {
      return { id: id(g.id), name: id(g.name), lastUserExit: g.lastUserExit || null };
    });
  }
  // The addressed member must be the longest name at the start of the message:
  // "林澈，…" may never be executed by a different admin called "林".
  function addressedActor(group, msg) {
    var best = null, tie = false;
    members(group).forEach(function (m) {
      [m.nickname, m.name].forEach(function (raw) {
        var name = id(raw);
        if (!name) return;
        var start = msg.indexOf('@' + name) === 0 ? 1 : (msg.indexOf(name) === 0 ? 0 : -1);
        if (start < 0) return;
        if (!best || name.length > best.name.length) {
          best = { id: id(m.id), name: name, start: start }; tie = false;
        } else if (name.length === best.name.length && id(m.id) !== best.id) tie = true;
      });
    });
    return best && !tie ? best : null;
  }
  // Longest match wins inside the mute clause, and a matched name must end at a
  // boundary. "把李四禁言" therefore cannot mute a member whose name is "李".
  function clauseTargets(group, span, actorId) {
    var names = [];
    members(group).forEach(function (m) {
      if (id(m.id) === actorId) return;
      [m.nickname, m.name].forEach(function (raw) {
        var name = id(raw);
        if (name) names.push({ id: id(m.id), name: name });
      });
    });
    var hits = [], index = 0;
    while (index < span.length) {
      var best = null;
      names.forEach(function (entry) {
        if (span.indexOf(entry.name, index) !== index) return;
        if (!best || entry.name.length > best.name.length) best = entry;
      });
      if (!best) { index++; continue; }
      var next = span.charAt(index + best.name.length);
      if (next && /[\u3400-\u9fff\uf900-\ufaffA-Za-z0-9]/.test(next)) return [];
      if (hits.indexOf(best.id) < 0) hits.push(best.id);
      index += best.name.length;
    }
    return hits;
  }
  function naturalModeration(text, group) {
    var msg = id(text);
    if (!msg || msg.length > 160 || /假如|如果|举例|比如|能不能|可不可以|是否/.test(msg)) return null;
    var actor = addressedActor(group, msg);
    if (!actor || rank(group, actor.id) < 2) return null;
    var after = msg.slice(actor.start + actor.name.length).replace(/^[，,：:\s]*/, '');
    var clause = after.match(/(?:把|将|给)([\s\S]{0,40}?)(解除禁言|取消禁言|解禁|禁言)/);
    if (!clause) return null;
    var targets = clauseTargets(group, clause[1], actor.id);
    if (targets.length !== 1) return null;
    return { actorId: actor.id, target: targets[0],
      action: /解除禁言|取消禁言|解禁/.test(clause[2]) ? 'unmute' : 'mute' };
  }
  root.GroupGovernance = Object.freeze({
    on: on, registerAction: registerAction, apply: apply, rank: rank, findMember: find,
    isMuted: muted, isAdmin: isAdmin, userIsInGroup: joined, naturalModeration: naturalModeration,
    offerInvitation: offerInvitation, offerNewGroupInvitation: offerNewGroupInvitation,
    pendingInvitations: pendingInvitations,
    resolveInvitation: resolveInvitation, resolveInvitationLocked: resolveInvitationLocked,
    leave: leave, unjoinedGroupsForRole: unjoinedGroupsForRole
  });
})(typeof window !== 'undefined' ? window : globalThis);
