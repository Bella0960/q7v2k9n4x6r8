import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const source = load('shared/js/group-governance.js');
const roles = [
  { id: 'c1', name: '林澈', persona: '冷静谨慎' },
  { id: 'c2', name: '江念', persona: '活泼健谈' },
  { id: 'c3', name: '李四', persona: '安静' }
];

function harness(groups = [], roleList = roles) {
  const values = new Map([
    ['phone_groups', JSON.stringify(groups)],
    ['ai_custom_characters', JSON.stringify(roleList)]
  ]);
  const storage = {
    blocked: false,
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) {
      if (this.blocked) throw new Error('QuotaExceededError');
      values.set(key, String(value));
    }
  };
  const window = { localStorage: storage };
  vm.runInNewContext(source, { window, console }, { filename: 'group-governance.js' });
  return { api: window.GroupGovernance, storage, values };
}
function group(settings = { allowRoleActions: true }) {
  return { id: 'g1', name: '测试群', ownerId: '__user',
    settings, members: roles.map((role) => ({
      id: role.id, name: role.name, avatar: '', isAdmin: false, muted: false
    })), relationships: {} };
}
function save(storage, g) {
  return () => {
    storage.setItem('phone_groups', JSON.stringify([g]));
    return true;
  };
}

test('legacy membership and owner-granted role moderation enforce role boundaries', () => {
  const g = group({ allowRoleActions: false });
  const { api, storage } = harness([g]);
  const commit = save(storage, g);
  assert.equal(api.userIsInGroup(g), true, 'legacy groups are joined');
  assert.equal(api.rank(g, '__user'), 3);
  assert.equal(api.apply({ group: g, actorId: 'c1', action: 'mute', target: 'c3', save: commit }).ok, false);
  assert.equal(api.apply({ group: g, actorId: '__user', action: 'promote', target: 'c1', save: commit }).ok, true);
  assert.equal(g.settings.allowRoleActions, true, 'appointing a group admin enables the agreed role actions');
  assert.equal(api.rank(g, 'c1'), 2);
  assert.equal(api.apply({ group: g, actorId: 'c1', action: 'mute', target: 'c3', save: commit }).ok, true);
  assert.equal(api.isMuted(g.members[2]), true);
  assert.equal(api.apply({ group: g, actorId: 'c1', action: 'mute', target: 'c1', save: commit }).ok, false);
  assert.equal(api.apply({ group: g, actorId: 'c2', action: 'unmute', target: 'c3', save: commit }).ok, false);
  assert.equal(api.apply({ group: g, actorId: 'c1', action: 'mute', target: '__user', save: commit }).ok, false);
  assert.equal(api.apply({ group: g, actorId: '__user', action: 'promote', target: 'c2', save: commit }).ok, true);
  assert.equal(api.apply({ group: g, actorId: 'c1', action: 'mute', target: 'c2', save: commit }).ok, false);
  assert.equal(api.apply({ group: g, actorId: 'c1', action: 'promote', target: 'c3', save: commit }).ok, false);
  assert.equal(api.apply({ group: g, actorId: '__user', action: 'demote', target: 'c1', save: commit }).ok, true);
  assert.equal(api.apply({ group: g, actorId: 'c1', action: 'unmute', target: 'c3', save: commit }).ok, false);
  assert.equal(api.apply({ group: g, actorId: '__user', action: 'unmute', target: 'c3', save: commit }).ok, true);
  assert.equal(api.isMuted(g.members[2]), false);
});

test('explicit addressed natural moderation is idempotence-friendly and rejects hypotheticals', () => {
  const g = group();
  g.members[0].isAdmin = true;
  const { api } = harness([g]);
  assert.equal(JSON.stringify(api.naturalModeration('林澈，你把李四禁言了', g)),
    JSON.stringify({ actorId: 'c1', target: 'c3', action: 'mute' }));
  assert.equal(JSON.stringify(api.naturalModeration('@林澈 把李四解除禁言', g)),
    JSON.stringify({ actorId: 'c1', target: 'c3', action: 'unmute' }));
  assert.equal(api.naturalModeration('如果林澈把李四禁言了会怎样', g), null);
  assert.equal(api.naturalModeration('江念把李四禁言了', g), null, 'non-admins cannot be directed to mute');
  assert.equal(api.naturalModeration('林澈你今天心情怎么样', g), null);
});

test('failed persistence rolls back changes and events only fire after success', () => {
  const g = group();
  const { api, storage } = harness([g]);
  let changes = 0;
  const unsubscribe = api.on('action:promote', () => { changes++; });
  const bad = api.apply({ group: g, actorId: '__user', action: 'promote',
    target: 'c1', save: () => false });
  assert.equal(bad.ok, false);
  assert.equal(g.members[0].isAdmin, false);
  assert.equal(changes, 0);
  const good = api.apply({ group: g, actorId: '__user', action: 'promote',
    target: 'c1', save: save(storage, g) });
  assert.equal(good.ok, true);
  assert.equal(changes, 1);
  unsubscribe();
  storage.blocked = true;
  assert.equal(api.leave({ group: g, save: () => {
    try { storage.setItem('phone_groups', JSON.stringify([g])); return true; }
    catch { return false; }
  }}).ok, false);
  assert.equal(api.userIsInGroup(g), true);
});

test('leave and rejoin require consent; decline never rejoins or modifies role library', () => {
  const g = group();
  const { api, storage } = harness([g]);
  const beforeRoles = storage.getItem('ai_custom_characters');
  assert.equal(api.leave({ group: g, save: save(storage, g) }).ok, true);
  assert.equal(api.userIsInGroup(g), false);
  const offered = api.offerInvitation({ groupId: 'g1', inviterId: 'c1' });
  assert.equal(offered.ok, true);
  assert.equal(api.offerInvitation({ groupId: 'g1', inviterId: 'c1' }).ok, false);
  assert.equal(api.pendingInvitations().length, 1);
  assert.equal(api.resolveInvitation({ id: offered.invitation.id, accept: false }).ok, true);
  assert.equal(JSON.parse(storage.getItem('phone_groups'))[0].userMembership, 'left');
  const offeredAgain = api.offerInvitation({ groupId: 'g1', inviterId: 'c1' });
  assert.equal(offeredAgain.ok, true);
  assert.equal(api.resolveInvitation({ id: offeredAgain.invitation.id, accept: true }).ok, true);
  assert.equal(JSON.parse(storage.getItem('phone_groups'))[0].userMembership, 'joined');
  assert.equal(storage.getItem('ai_custom_characters'), beforeRoles);
});

test('new role-owned group stays a draft until accepted and keeps existing roles untouched', () => {
  const { api, storage } = harness([]);
  const beforeRoles = storage.getItem('ai_custom_characters');
  const proposed = api.offerNewGroupInvitation({ inviterId: 'c1',
    groupName: '周末小聚', memberIds: ['c2', 'invalid'] });
  assert.equal(proposed.ok, true);
  assert.equal(JSON.parse(storage.getItem('phone_groups')).length, 0);
  assert.equal(api.pendingInvitations()[0].draft, true);
  assert.equal(api.offerNewGroupInvitation({ inviterId: 'c1',
    groupName: '第二个群', memberIds: ['c3'] }).ok, false, 'daily cooldown and one pending invite');
  assert.equal(api.resolveInvitation({ id: proposed.invitation.id, accept: true }).ok, true);
  const groups = JSON.parse(storage.getItem('phone_groups'));
  assert.equal(groups.length, 1);
  assert.equal(groups[0].name, '周末小聚');
  assert.equal(groups[0].ownerId, 'c1');
  assert.equal(groups[0].members.length, 2);
  assert.equal(groups[0].userMembership, 'joined');
  assert.equal(storage.getItem('ai_custom_characters'), beforeRoles);
});

test('all touched pages compile and refer to the shared bridge; backup and PWA include it', () => {
  for (const filename of ['chat/chat/chat.html', 'chat/chat/chat-detail.html', 'chat/chat/group-play.html', 'chat/chat/chat-settings.html']) {
    const html = load(filename);
    assert.match(html, /group-governance\.js\?v=20261202guard1/, filename);
    const inline = [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)];
    for (const [index, match] of inline.entries()) {
      assert.doesNotThrow(() => new vm.Script(match[1], { filename: filename + ':inline' + index }));
    }
  }
  const detail = load('chat/chat/chat-detail.html');
  assert.match(detail, /GroupGovernance\.isMuted/);
  assert.match(detail, /GroupGovernance\.naturalModeration/);
  assert.match(detail, /offerNewGroupInvitation/);
  assert.match(detail, /群动作:禁言:/);
  assert.match(load('chat/chat/chat.html'), /pendingInvitations/);
  assert.match(load('chat/chat/group-play.html'), /GroupGovernance\.leave/);
  assert.match(load('sw.js'), /group-governance\.js\?v=20261202guard1/);
  // PWA 预缓存必须与页面引用完全一致，并包含群写入守卫本身。
  const sw = load('sw.js');
  assert.match(sw, /phone-app-pwa-v312/);
  assert.match(sw, /group-write-guard\.js\?v=20261202guard1/);
  assert.match(sw, /group-settings-home\.js\?v=20261202guard1/);
  assert.match(sw, /group-settings-home\.css\?v=20261202guard1/);
  assert.match(load('chat/chat/group-play.html'), /group-settings-home\.js\?v=20261202guard1/);
  assert.match(load('settings/js/backup-modules.js'), /phone_group_invitations/);
});


test('QQ-style custom titles are group-local; admins cannot override peers or owner', () => {
  const g = group({ allowRoleActions: true });
  const { api, storage } = harness([g]);
  const commit = save(storage, g);
  assert.equal(api.apply({ group: g, actorId: '__user', action: 'promote', target: 'c1', save: commit }).ok, true);
  assert.equal(api.apply({ group: g, actorId: 'c1', action: 'set-title', target: 'c2',
    options: { title: '首席摸鱼官' }, save: commit }).ok, true);
  assert.equal(g.members[1].title, '首席摸鱼官');
  assert.equal(api.apply({ group: g, actorId: 'c1', action: 'set-title', target: 'c1',
    options: { title: '群主' }, save: commit }).ok, false, 'cannot title self');
  assert.equal(api.apply({ group: g, actorId: '__user', action: 'promote', target: 'c3', save: commit }).ok, true);
  assert.equal(api.apply({ group: g, actorId: 'c1', action: 'set-title', target: 'c3',
    options: { title: '越权头衔' }, save: commit }).ok, false, 'cannot title peer admin');
  assert.equal(api.apply({ group: g, actorId: '__user', action: 'set-title', target: 'c3',
    options: { title: '活动主持' }, save: commit }).ok, true);
  assert.equal(g.members[2].title, '活动主持');
  assert.equal(api.apply({ group: g, actorId: 'c2', action: 'set-title', target: 'c1',
    options: { title: '普通成员不能改' }, save: commit }).ok, false);

  const before = JSON.stringify(g);
  const failed = api.apply({ group: g, actorId: '__user', action: 'set-title', target: 'c2',
    options: { title: '未保存' }, save: () => false });
  assert.equal(failed.ok, false);
  assert.equal(JSON.stringify(g), before, 'failure must restore previous title and group data');
  assert.equal(api.apply({ group: g, actorId: '__user', action: 'set-title', target: 'c2',
    options: { title: '' }, save: commit }).ok, true, 'owner may clear a custom title');
  assert.equal(g.members[1].title, '');
  const rolePool = JSON.parse(storage.getItem('ai_custom_characters'));
  assert.equal(rolePool[1].name, '江念', 'no mutation to original character profile');
});


test('silent storage writes cannot create phantom old/new group invitations or joins', () => {
  const g = group();
  g.userMembership = 'left';
  const h = harness([g]);
  const originalSet = h.storage.setItem.bind(h.storage);
  h.storage.setItem = (key, value) => {
    if (key === 'phone_group_invitations') return; // silently dropped
    originalSet(key, value);
  };
  const failed = h.api.offerInvitation({ groupId: 'g1', inviterId: 'c1' });
  assert.equal(failed.ok, false);
  assert.equal(failed.code, 'SAVE_FAILED');
  assert.equal(h.api.pendingInvitations().length, 0);
  h.storage.setItem = originalSet;
  const invited = h.api.offerInvitation({ groupId: 'g1', inviterId: 'c1' });
  assert.equal(invited.ok, true);
  // An adapter may silently drop membership updates too. Never claim joined.
  h.storage.setItem = (key, value) => {
    if (key === 'phone_groups') return;
    originalSet(key, value);
  };
  assert.equal(h.api.resolveInvitation({ id: invited.invitation.id, accept:true }).code, 'SAVE_FAILED');
  assert.equal(JSON.parse(h.storage.getItem('phone_groups'))[0].userMembership, 'left');

  const n = harness([]);
  const setNew = n.storage.setItem.bind(n.storage);
  n.storage.setItem = (key, value) => {
    if (key === 'phone_group_invitations') return;
    setNew(key, value);
  };
  const proposed = n.api.offerNewGroupInvitation({
    inviterId:'c1', groupName:'周末小聚', memberIds:['c2']
  });
  assert.equal(proposed.ok, false);
  assert.equal(proposed.code, 'SAVE_FAILED');
  assert.equal(n.api.pendingInvitations().length, 0);
  assert.equal(JSON.parse(n.storage.getItem('phone_groups')).length, 0);
});

test('thrown persistence errors restore in-memory admin changes and group membership', () => {
  const g = group();
  const h = harness([g]);
  const before = JSON.stringify(g);
  let events = 0;
  h.api.on('group:changed', () => { events++; });
  h.api.on('group:user-left', () => { events++; });
  const explodingSave = () => { throw Error('QuotaExceededError'); };

  const appointed = h.api.apply({
    group: g, actorId: '__user', action: 'promote',
    target: 'c1', save: explodingSave
  });
  assert.equal(appointed.code, 'SAVE_FAILED',
    'quota failures must be reported instead of throwing into the UI');
  assert.equal(JSON.stringify(g), before,
    'failed admin appointment cannot remain visible in memory');
  assert.equal(events, 0, 'unsaved admin actions emit no events');

  const left = h.api.leave({ group: g, save: explodingSave });
  assert.equal(left.code, 'SAVE_FAILED',
    'quota failure on leave must return a recoverable result');
  assert.equal(JSON.stringify(g), before,
    'unsaved leave must not hide the group or create fake exit metadata');
  assert.equal(events, 0, 'unsaved departures emit no events');

  assert.equal(h.api.apply({
    group: g, actorId: '__user', action: 'promote',
    target: 'c1', save: save(h.storage, g)
  }).ok, true, 'normal persisted admin actions still work');
  assert.equal(h.api.leave({ group:g, save: save(h.storage, g) }).ok,
    true, 'normal saved leave still works');
  assert.equal(g.userMembership, 'left');
});

test('declining stale invitations never depends on deleted roles or groups', () => {
  const h = harness();
  const offer = h.api.offerNewGroupInvitation({
    storage: h.storage, inviterId: 'c1', groupName: '临时组',
    memberIds: ['c2']
  });
  assert.equal(offer.ok, true);
  const originalGroups = h.values.get('phone_groups');
  h.values.set('ai_custom_characters', JSON.stringify([roles[0]]));
  const survivingRoles = h.values.get('ai_custom_characters');
  const declined = h.api.resolveInvitation({
    storage:h.storage, id:offer.invitation.id, accept:false
  });
  assert.equal(declined.ok, true, 'deleting a candidate role cannot trap an invite');
  assert.equal(declined.accepted, false);
  assert.equal(h.values.get('phone_groups'), originalGroups,
    'declining cannot silently create or join a group');
  assert.equal(h.values.get('ai_custom_characters'), survivingRoles,
    'declining must never rewrite character profiles');
  const entry = JSON.parse(h.values.get('phone_group_invitations'))[0];
  assert.equal(entry.status, 'declined');
  assert.equal(h.api.resolveInvitation({
    storage:h.storage, id:offer.invitation.id, accept:false
  }).code, 'NOT_FOUND', 'a dismissed invitation cannot be declined twice');

  const g = group(); g.userMembership = 'left';
  const h2 = harness([g]);
  const old = h2.api.offerInvitation({
    storage:h2.storage, groupId:g.id, inviterId:'c1'
  });
  assert.equal(old.ok, true);
  h2.values.set('phone_groups', '[]');
  assert.equal(h2.api.resolveInvitation({
    storage:h2.storage, id:old.invitation.id, accept:false
  }).ok, true, 'removed original groups cannot trap old invite receipts');
  assert.deepEqual(JSON.parse(h2.values.get('phone_groups')), []);
});

test('declining a pending invite works despite a corrupted group index', () => {
  const h = harness();
  const offer = h.api.offerNewGroupInvitation({
    storage:h.storage, inviterId:'c1', groupName:'校验中',
    memberIds:['c2']
  });
  assert.equal(offer.ok, true);
  const corruptBytes = '{"groups":"unreadable"';
  h.values.set('phone_groups', corruptBytes);
  const declined = h.api.resolveInvitation({
    storage:h.storage, id:offer.invitation.id, accept:false
  });
  assert.equal(declined.ok, true,
    'decline must not depend on parsing unrelated group data');
  assert.equal(declined.accepted, false);
  assert.equal(h.values.get('phone_groups'), corruptBytes,
    'corrupt group data must remain unchanged');
  assert.equal(JSON.parse(h.values.get('phone_group_invitations'))[0].status,
    'declined');

  const h2 = harness();
  const pending = h2.api.offerNewGroupInvitation({
    storage:h2.storage, inviterId:'c1', groupName:'候选群',
    memberIds:['c2']
  });
  assert.equal(pending.ok, true);
  h2.values.set('phone_groups', corruptBytes);
  assert.equal(h2.api.resolveInvitation({
    storage:h2.storage, id:pending.invitation.id, accept:true
  }).code, 'INVALID_STORAGE',
  'accept must still fail closed if the group index cannot be read');
  assert.equal(h2.values.get('phone_groups'), corruptBytes);
  assert.equal(JSON.parse(h2.values.get('phone_group_invitations'))[0].status,
    'pending');
});


test('departed owner cannot continue to administer the old group', () => {
  for (const status of ['left', 'declined']) {
    const g = group();
    g.userMembership = status;
    const h = harness([g]);
    const before = JSON.stringify(g);
    let saved = 0;
    const result = h.api.apply({
      group: g, actorId: '__user', action: 'promote',
      target: 'c1', save() { saved++; return true; }
    });
    assert.equal(h.api.rank(g, '__user'), 0, 'former owner has no active rights');
    assert.equal(result.code, 'NO_PERMISSION');
    assert.equal(saved, 0, 'no storage write after permission denial');
    assert.equal(JSON.stringify(g), before, 'no group mutation');
  }

  const g = group();
  const h = harness([g]);
  assert.equal(h.api.rank(g, '__user'), 3, 'legacy joined group retains owner powers');
  assert.equal(h.api.apply({
    group: g, actorId: '__user', action: 'promote',
    target: 'c1', save: save(h.storage, g)
  }).ok, true, 'joined owner remains authorized');
});

test('member permission fields remain compatible and changes are scoped to the active group', () => {
  const first = group();
  const second = {...group(), id:'g2'};
  const {api, storage} = harness([first, second]);
  const commit = () => { storage.setItem('phone_groups', JSON.stringify([first, second])); return true; };
  const apply = (action, target) => api.apply({group:first, actorId:'__user', action, target, save:commit});
  assert.equal(apply('promote', 'c1').ok, true);
  assert.equal(first.members[0].memberRole, 'admin');
  assert.equal(api.rank(first, 'c1'), 2);
  assert.equal(api.rank(second, 'c1'), 1);
  assert.equal(apply('mute', 'c1').ok, true);
  assert.equal(first.members[0].isMuted, true);
  assert.equal(api.isMuted(first.members[0]), true);
  assert.equal(api.isMuted(second.members[0]), false);
  assert.equal(apply('unmute', 'c1').ok, true);
  assert.equal(first.members[0].isMuted, false);
  assert.equal(apply('demote', 'c1').ok, true);
  assert.equal(first.members[0].memberRole, 'member');
  first.ownerId = 'c2';
  assert.equal(apply('promote', 'c1').code, 'NO_PERMISSION');
  assert.equal(apply('mute', 'c1').code, 'NO_PERMISSION');
});

test('timed mute expires on read and clears the stored flag; permanent mute stays', () => {
  const g = group();
  const {api, storage} = harness([g]);
  const commit = save(storage, g);
  assert.equal(api.apply({group:g, actorId:'__user', action:'mute', target:'c3',
    options:{minutes:1}, save:commit}).ok, true);
  const muted = g.members[2];
  assert.equal(api.isMuted(muted), true);
  assert.equal(api.isMuted(muted, Date.now() + 120000), false,
    'a finished mute must not keep the member muted');
  assert.equal(muted.muted, false, 'expired mute is cleared instead of staying visible');
  assert.equal(muted.isMuted, false);
  assert.equal(muted.mutedUntil, 0);

  assert.equal(api.apply({group:g, actorId:'__user', action:'mute', target:'c3', save:commit}).ok, true);
  assert.equal(g.members[2].mutedUntil, 0, 'mute without minutes is permanent');
  assert.equal(api.isMuted(g.members[2], Date.now() + 365 * 24 * 3600 * 1000), true);

  const before = JSON.stringify(g);
  for (const minutes of [-1, 'abc']) {
    const bad = api.apply({group:g, actorId:'__user', action:'mute', target:'c2',
      options:{minutes}, save:commit});
    assert.equal(bad.code, 'INVALID_DURATION', 'invalid durations are rejected, not made permanent');
    assert.equal(JSON.stringify(g), before, 'rejected durations cannot mutate the group');
  }
});

test('rejected writes restore member objects in place so live references stay truthful', () => {
  const g = group();
  const {api, storage} = harness([g]);
  const held = g.members[2];
  const removed = api.apply({group:g, actorId:'__user', action:'remove', target:'c3', save:() => false});
  assert.equal(removed.code, 'SAVE_FAILED');
  assert.equal(g.members.length, 3, 'failed removal cannot drop the member');
  assert.equal(g.members[2], held, 'the same member object is reused after rollback');
  const muted = api.apply({group:g, actorId:'__user', action:'mute', target:'c3', save:() => false});
  assert.equal(muted.code, 'SAVE_FAILED');
  assert.equal(held.muted, false, 'a failed mute cannot stay visible through a held reference');
  assert.equal(held === g.members[2], true);
  assert.equal(api.apply({group:g, actorId:'__user', action:'mute', target:'c3',
    save: save(storage, g)}).ok, true);
  assert.equal(held.muted, true, 'a saved mute is visible on the live object');
});

test('stale member ids never resolve to a different member by nickname or name', () => {
  const g = group();
  g.members = [
    {id:'c1', name:'林澈', nickname:'', isAdmin:true, memberRole:'admin'},
    {id:'c7', name:'江念', nickname:'c3'}
  ];
  const {api, storage} = harness([g]);
  const result = api.apply({group:g, actorId:'__user', action:'mute', target:'c3',
    save: save(storage, g)});
  assert.equal(result.code, 'TARGET_NOT_FOUND', 'a removed member id is not a nickname lookup');
  assert.equal(g.members.every((m) => m.muted !== true), true, 'nobody else was muted');
  assert.equal(api.findMember(g, 'c3'), null);
  assert.equal(api.findMember(g, 'c7').id, 'c7', 'the read-only lookup still resolves ids');
});

test('natural language moderation names the addressed admin and clause target exactly', () => {
  const g = group();
  g.members[0].isAdmin = true;
  g.members[0].memberRole = 'admin';
  g.members.push({id:'c4', name:'林', isAdmin:true, memberRole:'admin'});
  const {api} = harness([g]);
  assert.equal(api.naturalModeration('林澈把李四禁言了', g).actorId, 'c1',
    'the longest addressed name wins over the shorter admin name');
  assert.equal(JSON.stringify(api.naturalModeration('林把李四禁言了', g)),
    JSON.stringify({actorId:'c4', target:'c3', action:'mute'}));
  assert.equal(api.naturalModeration('@林澈 把李四解除禁言', g).action, 'unmute');

  const substring = group();
  substring.members = [
    {id:'c1', name:'林澈', isAdmin:true, memberRole:'admin'},
    {id:'c9', name:'李'}
  ];
  const h = harness([substring]);
  assert.equal(h.api.naturalModeration('林澈把李四禁言了', substring), null,
    'a name inside a longer unknown name is not a target');

  const ambiguous = group();
  ambiguous.members[0].isAdmin = true;
  ambiguous.members.push({id:'c9', name:'李'});
  const h2 = harness([ambiguous]);
  assert.equal(h2.api.naturalModeration('林澈把李四禁言了', ambiguous).target, 'c3',
    'longest target match wins when 李 and 李四 both exist');
  assert.equal(h2.api.naturalModeration('林澈把李四江念都禁言', ambiguous), null,
    'two targets in one clause fail closed');
});

test('reserved group titles cannot impersonate owner or admin and never grant rank', () => {
  const g = group();
  const {api, storage} = harness([g]);
  const commit = save(storage, g);
  g.members.push({id:'c5', name:'管理员', isAdmin:false, memberRole:'member'});
  assert.equal(api.rank(g, 'c5'), 1, 'a member named 管理员 is still an ordinary member');
  assert.equal(api.apply({group:g, actorId:'__user', action:'promote', target:'c1', save:commit}).ok, true);
  for (const title of ['管理员', '群主', ' Admin ', '副群主']) {
    const rejected = api.apply({group:g, actorId:'c1', action:'set-title', target:'c2',
      options:{title}, save:commit});
    assert.equal(rejected.code, 'RESERVED_TITLE', title + ' must not be used as a title');
    assert.equal(g.members[1].title || '', '');
  }
  assert.equal(api.apply({group:g, actorId:'c1', action:'set-title', target:'c2',
    options:{title:'管理员助理'}, save:commit}).ok, true);
  assert.equal(g.members[1].title, '管理员助理');
  assert.equal(api.rank(g, 'c2'), 1, 'a title never changes permissions');
  assert.equal(api.apply({group:g, actorId:'c2', action:'mute', target:'c3', save:commit}).code,
    'NO_PERMISSION', 'a titled member cannot moderate');
});

test('duplicate member identities fail closed instead of acting for each other', () => {
  const g = group();
  g.members.push({id:'c1', name:'冒名林澈', isAdmin:true, memberRole:'admin'});
  const {api, storage} = harness([g]);
  let saved = 0;
  const commit = () => { saved++; storage.setItem('phone_groups', JSON.stringify([g])); return true; };
  assert.equal(api.rank(g, 'c1'), 0, 'a duplicated id has no authority');
  assert.equal(api.apply({group:g, actorId:'c1', action:'mute', target:'c3', save:commit}).code,
    'DUPLICATE_MEMBER');
  assert.equal(api.apply({group:g, actorId:'__user', action:'promote', target:'c1', save:commit}).code,
    'DUPLICATE_MEMBER');
  assert.equal(saved, 0, 'ambiguous identities never reach storage');
});

test('a registered action cannot keep powers it revoked during its own run', () => {
  const g = group();
  const {api, storage} = harness([g]);
  assert.equal(api.registerAction('handover-test', {scope:'owner', run(c) {
    c.group.ownerId = 'c2';
    return {ok:true, message:'转让完成'};
  }}), true);
  let saved = 0;
  const result = api.apply({group:g, actorId:'__user', action:'handover-test',
    save(){ saved++; return true; }});
  assert.equal(result.code, 'PERMISSION_CHANGED');
  assert.equal(saved, 0, 'a self-revoking action is not persisted');
  assert.equal(g.ownerId, '__user', 'the rejected mutation is rolled back');
  assert.equal(g.members[1].isAdmin, false);
});

test('duplicate role records cannot create an unusable new-group invite', () => {
  const duplicated = [
    {id:'c1', name:'林澈'},
    {id:' c1 ', name:'冒名林澈'},
    {id:'c2', name:'江念'}
  ];
  const h = harness([], duplicated);
  const offered = h.api.offerNewGroupInvitation({inviterId:'c1', groupName:'重复群', memberIds:['c2']});
  assert.equal(offered.code, 'DUPLICATE_MEMBER');
  assert.equal(h.api.pendingInvitations().length, 0, 'no broken invite is left pending');
  assert.deepEqual(JSON.parse(h.values.get('phone_groups')), []);
});

test('a legacy draft invite with duplicate members is refused but can still be declined', () => {
  const h = harness();
  const draftGroup = {
    id:'g9', name:'历史草稿', avatar:'', ownerId:'c1', userMembership:'left',
    members:[
      {id:'c1', name:'林澈'}, {id:'c2', name:'江念'}, {id:' c2 ', name:'冒名江念'}
    ], relationships:{}, settings:{allowRoleActions:true, allowRoleInvitations:true}
  };
  h.values.set('phone_group_invitations', JSON.stringify([{
    id:'gi_legacy', groupId:'g9', inviterId:'c1', status:'pending', createdAt:Date.now(), draftGroup
  }]));
  const accepted = h.api.resolveInvitation({id:'gi_legacy', accept:true});
  assert.equal(accepted.code, 'DUPLICATE_MEMBER');
  assert.deepEqual(JSON.parse(h.values.get('phone_groups')), [], 'no corrupted group is created');
  assert.equal(JSON.parse(h.values.get('phone_group_invitations'))[0].status, 'pending');
  assert.equal(h.api.resolveInvitation({id:'gi_legacy', accept:false}).ok, true,
    'the user can still dismiss the broken invite');
  assert.equal(JSON.parse(h.values.get('phone_group_invitations'))[0].status, 'declined');
});

// ---------------------------------------------------------------------------
// Group write guard: account+group scoped cross-tab critical section.
// ---------------------------------------------------------------------------
const guardSource = load('shared/js/phone/group-write-guard.js');

function guardGroup(overrides = {}) {
  return {
    id: 'g1', name: '并发测试群', ownerId: '__user', userMembership: 'joined',
    settings: { allowRoleActions: true },
    relationships: {},
    members: [
      { id: 'c1', name: '林澈', nickname: '', isAdmin: false, muted: false },
      { id: 'c2', name: '江念', nickname: '', isAdmin: false, muted: false }
    ],
    ...overrides
  };
}
function guardHarness(options = {}) {
  const groups = options.groups ? options.groups.map((g) => JSON.parse(JSON.stringify(g))) : [guardGroup()];
  const values = new Map([['phone_groups', JSON.stringify(groups)]]);
  const state = { requests: [], hold: null, dropWrites: !!options.dropWrites, failWrites: !!options.failWrites,
    meta: options.account ? { id: options.account, role: 'user' } : null };
  const storage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) {
      if (state.failWrites) throw new Error('QuotaExceededError');
      if (!state.dropWrites) values.set(key, String(value));
    },
    removeItem(key) { values.delete(key); }
  };
  const navigator = options.noLocks ? {} : {
    locks: {
      request(name, opts, callback) {
        state.requests.push({ name, opts });
        if (options.hold) {
          return new Promise((resolve, reject) => {
            const signal = opts && opts.signal;
            if (signal) signal.addEventListener('abort', () => {
              const error = new Error('aborted');
              error.name = 'AbortError';
              reject(error);
            });
            state.hold = () => { try { resolve(callback()); } catch (e) { reject(e); } };
          });
        }
        return Promise.resolve().then(() => callback());
      }
    }
  };
  const meta = options.account ? { id: options.account, role: 'user' } : null;
  const document = {
    querySelector(selector) {
      if (!state.meta) return null;
      if (selector.includes('mao-account-id')) return { content: state.meta.id };
      if (selector.includes('mao-account-role')) return { content: state.meta.role };
      return null;
    }
  };
  const window = {
    localStorage: storage,
    navigator,
    document,
    location: { hostname: options.host || '127.0.0.1' },
    setTimeout, clearTimeout, AbortController
  };
  if (state.meta) window.__MAO_ACCOUNT_SCOPE__ = {
    accountId: state.meta.id, role: state.meta.role, ready: options.scopeReady !== false
  };
  vm.runInNewContext(guardSource, { window, console, setTimeout, clearTimeout, AbortController });
  return { api: window.MAOGroupWriteGuard, storage, values, state, window };
}

test('without a native cross-tab lock every group write is refused', async () => {
  const h = guardHarness({ noLocks: true });
  const before = h.values.get('phone_groups');
  const result = await h.api.run({ groupId: 'g1', task(group) { group.name = '改掉'; return { ok: true }; } });
  assert.equal(result.code, 'LOCK_UNAVAILABLE');
  assert.equal(h.values.get('phone_groups'), before, 'no lock means no write');
  assert.equal(h.api.supported(), false);
});

test('a stale snapshot is rejected and the caller receives the fresh group', async () => {
  const h = guardHarness();
  const stale = h.api.read('g1').serialized;
  await h.api.run({ groupId: 'g1', task(group, commit) {
    group.name = '另一页面已改';
    return commit(group) ? { ok: true } : { ok: false, code: 'SAVE_FAILED' };
  }});
  const before = h.values.get('phone_groups');
  let ran = false;
  const result = await h.api.run({ groupId: 'g1', expect: stale,
    task(group) { ran = true; group.name = '覆盖'; return { ok: true }; } });
  assert.equal(result.code, 'STALE_GROUP');
  assert.equal(ran, false, 'a stale page must not run its mutation');
  assert.equal(h.values.get('phone_groups'), before, 'the newer write is preserved');
  assert.equal(JSON.parse(result.serialized).name, '另一页面已改');
});

test('the critical section re-reads the latest group and commits only with read-back', async () => {
  const h = guardHarness();
  const result = await h.api.run({ groupId: 'g1', task(group, commit) {
    group.members[1].muted = true;
    return commit(group) ? { ok: true, message: '已禁言' } : { ok: false, code: 'SAVE_FAILED' };
  }});
  assert.equal(result.ok, true);
  assert.equal(result.committed, true);
  const stored = JSON.parse(h.values.get('phone_groups'))[0];
  assert.equal(stored.members[1].muted, true);
  assert.equal(h.state.requests[0].name, 'maomao:group-write:v1::g1', 'lock is account+group scoped');
});

test('silent or failing storage never reports a saved group', async () => {
  for (const fault of [{ dropWrites: true }, { failWrites: true }]) {
    const h = guardHarness(fault);
    const before = h.values.get('phone_groups');
    const result = await h.api.run({ groupId: 'g1', task(group, commit) {
      group.members[0].muted = true;
      return commit(group) ? { ok: true } : { ok: false, code: 'SAVE_FAILED' };
    }});
    assert.equal(result.code, 'SAVE_FAILED');
    assert.equal(h.values.get('phone_groups'), before, 'original bytes are preserved');
  }
});

test('corrupted or duplicate group data refuses the write', async () => {
  const corrupted = guardHarness();
  corrupted.values.set('phone_groups', '{"groups":');
  assert.equal((await corrupted.api.run({ groupId: 'g1', task(){ return { ok: true }; } })).code, 'CORRUPTED');
  assert.equal(corrupted.values.get('phone_groups'), '{"groups":');

  const duplicated = guardHarness({ groups: [guardGroup({
    members: [
      { id: 'c1', name: '林澈' }, { id: ' c1 ', name: '冒名' }
    ]
  })] });
  const before = duplicated.values.get('phone_groups');
  assert.equal((await duplicated.api.run({ groupId: 'g1', task(){ return { ok: true }; } })).code,
    'DUPLICATE_MEMBER');
  assert.equal(duplicated.values.get('phone_groups'), before);
});

test('account switches are refused before and during the critical section', async () => {
  const account = 'MAO-ABCDEFGH1234';
  const notReady = guardHarness({ account, host: 'mao520.com', scopeReady: false });
  assert.equal((await notReady.api.run({ groupId: 'g1', task(){ return { ok: true }; } })).code,
    'ACCOUNT_NOT_READY');

  const h = guardHarness({ account, host: 'mao520.com' });
  const pending = h.api.run({ groupId: 'g1', task(group) { group.name = '换号写入'; return { ok: true }; } });
  h.state.meta.id = 'MAO-OTHERACCOUNT99';
  h.window.__MAO_ACCOUNT_SCOPE__ = { accountId: 'MAO-OTHERACCOUNT99', role: 'user', ready: true };
  h.state.hold && h.state.hold();
  const result = await pending;
  assert.equal(result.code, 'ACCOUNT_CHANGED');
  assert.notEqual(JSON.parse(h.values.get('phone_groups'))[0].name, '换号写入');
});

test('a lock that cannot be acquired in time is reported, not bypassed', async () => {
  const h = guardHarness({ hold: true });
  const before = h.values.get('phone_groups');
  const result = await h.api.run({ groupId: 'g1', timeout: 30, task(){ return { ok: true }; } });
  assert.equal(result.code, 'LOCK_TIMEOUT');
  assert.equal(h.values.get('phone_groups'), before);
});

test('an owned group can be dismissed through the guarded remove path', async () => {
  const h = guardHarness();
  const result = await h.api.run({ groupId: 'g1', task(group, commit, context) {
    if (group.ownerId !== '__user') return { ok: false, code: 'NO_PERMISSION' };
    return context.remove() ? { ok: true } : { ok: false, code: 'SAVE_FAILED' };
  }});
  assert.equal(result.ok, true);
  assert.equal(result.deleted, true);
  assert.deepEqual(JSON.parse(h.values.get('phone_groups')), []);
});

test('a missing group can only be created once inside the guarded section', async () => {
  const h = guardHarness({ groups: [] });
  const draft = guardGroup({ id: 'g9' });
  const first = await h.api.run({ groupId: 'g9', allowMissing: true, task(group, commit, context) {
    assert.equal(group, null);
    return context.create(draft) ? { ok: true } : { ok: false, code: 'SAVE_FAILED' };
  }});
  assert.equal(first.ok, true);
  assert.equal(first.created, true);
  const second = await h.api.run({ groupId: 'g9', allowMissing: true, task(group, commit, context) {
    return context.create(draft) ? { ok: true } : { ok: false, code: 'DUPLICATE_GROUP' };
  }});
  assert.equal(second.code, 'DUPLICATE_GROUP');
  assert.equal(JSON.parse(h.values.get('phone_groups')).length, 1);
});

// ---------------------------------------------------------------------------
// Invitation acceptance inside the same account+group lock.
// ---------------------------------------------------------------------------
function inviteGroup(overrides = {}) {
  return {
    id: 'g1', name: '邀请测试群', ownerId: 'c1', userMembership: 'left',
    settings: { allowRoleInvitations: true }, relationships: {},
    members: [{ id: 'c1', name: '林澈' }],
    ...overrides
  };
}
function inviteRecord(overrides = {}) {
  return { id: 'gi1', groupId: 'g1', inviterId: 'c1', status: 'pending', createdAt: Date.now(), ...overrides };
}
function lockedHarness(options = {}) {
  const groups = options.groups || [inviteGroup()];
  const inbox = options.inbox || [inviteRecord()];
  const roles = options.roles || [{ id: 'c1', name: '林澈' }, { id: 'c2', name: '江念' }];
  const values = new Map([
    ['phone_groups', JSON.stringify(groups)],
    ['phone_group_invitations', JSON.stringify(inbox)],
    ['ai_custom_characters', JSON.stringify(roles)]
  ]);
  const state = { meta: null, hold: null };
  const storage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) {
      if (options.failGroupWrites && key === 'phone_groups') throw new Error('QuotaExceededError');
      values.set(key, String(value));
    },
    removeItem(key) { values.delete(key); }
  };
  const navigator = options.noLocks ? {} : {
    locks: {
      request(name, opts, callback) {
        if (!options.hold) return Promise.resolve().then(() => callback());
        return new Promise((resolve, reject) => {
          state.hold = () => { try { resolve(callback()); } catch (e) { reject(e); } };
        });
      }
    }
  };
  const window = {
    localStorage: storage, navigator,
    document: { querySelector() { return null; } },
    location: { hostname: '127.0.0.1' },
    setTimeout, clearTimeout, AbortController
  };
  vm.runInNewContext(guardSource, { window, console, setTimeout, clearTimeout, AbortController });
  vm.runInNewContext(source, { window, console });
  return { api: window.GroupGovernance, guard: window.MAOGroupWriteGuard, values, state };
}

test('accepting an invitation joins the stored group and marks the receipt once', async () => {
  const h = lockedHarness();
  const result = await h.api.resolveInvitationLocked({ id: 'gi1', accept: true });
  assert.equal(result.ok, true);
  assert.equal(result.accepted, true);
  const stored = JSON.parse(h.values.get('phone_groups'));
  assert.equal(stored.length, 1);
  assert.equal(stored[0].userMembership, 'joined');
  assert.equal(JSON.parse(h.values.get('phone_group_invitations'))[0].status, 'accepted');
});

test('declining an invitation never joins the group', async () => {
  const h = lockedHarness();
  const result = await h.api.resolveInvitationLocked({ id: 'gi1', accept: false });
  assert.equal(result.ok, true);
  assert.equal(result.accepted, false);
  assert.equal(JSON.parse(h.values.get('phone_groups'))[0].userMembership, 'left');
  assert.equal(JSON.parse(h.values.get('phone_group_invitations'))[0].status, 'declined');
});

test('a late accept cannot revive an invitation another tab already declined', async () => {
  const h = lockedHarness({ hold: true });
  const pending = h.api.resolveInvitationLocked({ id: 'gi1', accept: true });
  const declined = inviteRecord({ status: 'declined', resolvedAt: Date.now() });
  h.values.set('phone_group_invitations', JSON.stringify([declined]));
  h.state.hold();
  const result = await pending;
  assert.equal(result.code, 'NOT_FOUND');
  assert.equal(JSON.parse(h.values.get('phone_groups'))[0].userMembership, 'left',
    'a declined invitation must not join the group');
});

test('two tabs accepting the same draft invitation create the group exactly once', async () => {
  const draft = {
    id: 'g9', name: '新群', avatar: '', ownerId: 'c1', userMembership: 'left',
    members: [{ id: 'c1', name: '林澈' }, { id: 'c2', name: '江念' }],
    relationships: {}, settings: { allowRoleActions: true, allowRoleInvitations: true }
  };
  const h = lockedHarness({
    groups: [],
    inbox: [{ id: 'gi9', groupId: 'g9', inviterId: 'c1', status: 'pending', createdAt: Date.now(), draftGroup: draft }]
  });
  const results = await Promise.all([
    h.api.resolveInvitationLocked({ id: 'gi9', accept: true }),
    h.api.resolveInvitationLocked({ id: 'gi9', accept: true })
  ]);
  assert.equal(results.filter((item) => item.ok).length, 1, 'only one tab may create the group');
  const stored = JSON.parse(h.values.get('phone_groups'));
  assert.equal(stored.length, 1);
  assert.equal(stored[0].id, 'g9');
  assert.equal(stored[0].userMembership, 'joined');
});

test('a draft invitation with duplicate member ids is refused and stays pending', async () => {
  const draft = {
    id: 'g9', name: '坏群', avatar: '', ownerId: 'c1', userMembership: 'left',
    members: [{ id: 'c1' }, { id: 'c2' }, { id: ' c2 ' }],
    relationships: {}, settings: { allowRoleActions: true }
  };
  const h = lockedHarness({
    groups: [],
    inbox: [{ id: 'gi9', groupId: 'g9', inviterId: 'c1', status: 'pending', createdAt: Date.now(), draftGroup: draft }]
  });
  const result = await h.api.resolveInvitationLocked({ id: 'gi9', accept: true });
  assert.equal(result.code, 'DUPLICATE_MEMBER');
  assert.deepEqual(JSON.parse(h.values.get('phone_groups')), []);
  assert.equal(JSON.parse(h.values.get('phone_group_invitations'))[0].status, 'pending');
});

test('a failed group write rolls the invitation receipt back to pending', async () => {
  const draft = {
    id: 'g9', name: '新群', avatar: '', ownerId: 'c1', userMembership: 'left',
    members: [{ id: 'c1' }, { id: 'c2' }],
    relationships: {}, settings: { allowRoleActions: true }
  };
  const h = lockedHarness({
    groups: [],
    failGroupWrites: true,
    inbox: [{ id: 'gi9', groupId: 'g9', inviterId: 'c1', status: 'pending', createdAt: Date.now(), draftGroup: draft }]
  });
  const result = await h.api.resolveInvitationLocked({ id: 'gi9', accept: true });
  assert.equal(result.code, 'SAVE_FAILED');
  assert.equal(JSON.parse(h.values.get('phone_group_invitations'))[0].status, 'pending');
});

test('invitation acceptance is refused without the shared lock', async () => {
  const h = lockedHarness({ noLocks: true });
  const result = await h.api.resolveInvitationLocked({ id: 'gi1', accept: true });
  assert.equal(result.code, 'LOCK_UNAVAILABLE');
  assert.equal(JSON.parse(h.values.get('phone_groups'))[0].userMembership, 'left');
});
test('two tabs accepting the same group invite create exactly one group (real browser)', async (t) => {
  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch (e) { t.skip('playwright is not installed in this environment'); return; }
  const server = await startStaticServer(root);
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const draftGroup = {
      id: 'g9', name: '双标签新群', avatar: '', ownerId: 'c1', userMembership: 'left',
      members: [{ id: 'c1', name: '角色一' }, { id: 'c2', name: '角色二' }],
      relationships: {}, settings: { allowRoleActions: true, allowRoleInvitations: true }
    };
    const seedPage = await context.newPage();
    await seedPage.goto(baseUrl + '/__seed__', { waitUntil: 'load' });
    await seedPage.evaluate((payload) => {
      localStorage.setItem('phone_groups', JSON.stringify([]));
      localStorage.setItem('ai_custom_characters', JSON.stringify(payload.roles));
      localStorage.setItem('phone_group_invitations', JSON.stringify([payload.invite]));
    }, {
      roles: [{ id: 'c1', name: '角色一' }, { id: 'c2', name: '角色二' }],
      invite: {
        id: 'gi9', groupId: 'g9', inviterId: 'c1', status: 'pending',
        createdAt: Date.now(), draftGroup
      }
    });
    await seedPage.close();

    const tabA = await context.newPage();
    const tabB = await context.newPage();
    for (const page of [tabA, tabB]) {
      page.setDefaultTimeout(15000);
      await page.goto(baseUrl + '/chat/chat/chat.html', { waitUntil: 'load' });
      await page.locator('.group-invite-accept').first().waitFor({ state: 'visible' });
    }
    await Promise.all([
      tabA.locator('.group-invite-accept').first().click(),
      tabB.locator('.group-invite-accept').first().click()
    ]);
    await tabA.waitForTimeout(1500);

    const check = await tabA.evaluate(() => ({
      groups: JSON.parse(localStorage.getItem('phone_groups') || '[]'),
      invitations: JSON.parse(localStorage.getItem('phone_group_invitations') || '[]')
    }));
    assert.equal(check.groups.length, 1, 'a draft invite must create exactly one group');
    assert.equal(check.groups[0].id, 'g9');
    assert.equal(check.groups[0].userMembership, 'joined');
    assert.equal(check.invitations[0].status, 'accepted');
  } finally {
    await context.close();
    await browser.close();
    server.close();
  }
});

test('two home drawers inviting different roles keep both members (real browser)', async (t) => {
  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch (e) { t.skip('playwright is not installed in this environment'); return; }
  const server = await startStaticServer(root);
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const seedPage = await context.newPage();
    await seedPage.goto(baseUrl + '/__seed__', { waitUntil: 'load' });
    await seedPage.evaluate((payload) => {
      localStorage.setItem('phone_groups', JSON.stringify([{
        id: 'g1', name: '抽屉测试群', avatar: '', ownerId: '__user', userMembership: 'joined',
        settings: { allowRoleActions: true, allowRoleInvitations: true }, relationships: {},
        members: [
          { id: 'c1', name: '角色一', nickname: '', isAdmin: false, muted: false },
          { id: 'c2', name: '角色二', nickname: '', isAdmin: false, muted: false }
        ]
      }]));
      localStorage.setItem('ai_custom_characters', JSON.stringify(payload.roles));
    }, {
      roles: [
        { id: 'c1', name: '角色一' }, { id: 'c2', name: '角色二' },
        { id: 'c3', name: '角色三' }, { id: 'c4', name: '角色四' }
      ]
    });
    await seedPage.close();

    const openDrawerInvite = async (page) => {
      page.setDefaultTimeout(15000);
      await page.goto(baseUrl + '/chat/chat/group-play.html?id=g1', { waitUntil: 'load' });
      const toggle = page.locator('[data-group-action="expand"]');
      await toggle.waitFor({ state: 'visible' });
      if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
      await page.locator('.group-home-members [data-group-action="invite"]').click();
      await page.locator('dialog [data-group-action="invite-confirm"]').first().waitFor({ state: 'visible' });
      return page;
    };
    const tabA = await openDrawerInvite(await context.newPage());
    const tabB = await openDrawerInvite(await context.newPage());
    const confirm = async (page, id) => {
      await page.locator('dialog [data-group-action="invite-confirm"][data-target="' + id + '"]').click();
      await page.waitForTimeout(600);
    };
    await Promise.all([confirm(tabA, 'c3'), confirm(tabB, 'c4')]);

    const hasBoth = (group) => group.members.some((m) => m.id === 'c3') &&
      group.members.some((m) => m.id === 'c4');
    let stored = await storedGroup(tabA);
    if (!stored.members.some((m) => m.id === 'c3')) {
      await openDrawerInvite(tabA);
      await confirm(tabA, 'c3');
    }
    if (!stored.members.some((m) => m.id === 'c4')) {
      await openDrawerInvite(tabB);
      await confirm(tabB, 'c4');
    }
    stored = await waitStored(tabA, hasBoth, 'drawer invites');
    assert.equal(stored.members.filter((m) => m.id === 'c3').length, 1);
    assert.equal(stored.members.filter((m) => m.id === 'c4').length, 1);
  } finally {
    await context.close();
    await browser.close();
    server.close();
  }
});

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp3': 'audio/mpeg'
};
function startStaticServer(rootDir) {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(String(req.url || '/').split('?')[0]);
    if (urlPath === '/__seed__') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end('<!doctype html><meta charset="utf-8"><title>seed</title>');
      return;
    }
    const file = path.join(rootDir, urlPath);
    if (!file.startsWith(rootDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.statusCode = 404; res.end('not found'); return;
    }
    res.setHeader('content-type', MIME[path.extname(file)] || 'application/octet-stream');
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}
function tabSeed() {
  return {
    phone_groups: [{
      id: 'g1', name: '双标签测试群', ownerId: '__user', userMembership: 'joined',
      settings: { allowRoleActions: true, allowRoleInvitations: true }, relationships: {},
      members: [
        { id: 'c1', name: '角色一', nickname: '', title: '', isAdmin: false, muted: false, talkativeness: 0.5, replyThreshold: 55 },
        { id: 'c2', name: '角色二', nickname: '', title: '', isAdmin: false, muted: false, talkativeness: 0.5, replyThreshold: 55 }
      ]
    }],
    ai_custom_characters: [
      { id: 'c1', name: '角色一' }, { id: 'c2', name: '角色二' }
    ]
  };
}
async function openGroupTab(context, baseUrl, role) {
  const page = await openGroupTabRaw(context, baseUrl);
  await page.locator('[data-open-category="members"]').click();
  await page.locator('[data-group-category="members"]').waitFor({ state: 'visible' });
  return page;
}
async function openGroupTabRaw(context, baseUrl) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(baseUrl + '/chat/chat/group-play.html?id=g1&panel=advanced', { waitUntil: 'load' });
  await page.waitForFunction(() => document.querySelectorAll('#membersList .member').length === 2);
  return page;
}
async function openMemberCard(page, memberId) {
  const card = page.locator('.member[data-member-id="' + memberId + '"]');
  if (await card.evaluate((el) => !el.classList.contains('is-open'))) {
    await card.locator('.member-toggle').click();
  }
  return card;
}
async function storedGroup(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('phone_groups'))[0]);
}
async function waitStored(page, source, label) {
  await page.waitForFunction((fn) => {
    try { return new Function('group', 'return (' + fn + ')(group);')(JSON.parse(localStorage.getItem('phone_groups'))[0]) === true; }
    catch (e) { return false; }
  }, source.toString(), { timeout: 15000 }).catch((error) => {
    throw new Error((label || 'group write') + ' was not persisted: ' + error.message);
  });
  return storedGroup(page);
}

test('two real tabs cannot overwrite each other and a rejected tab can retry', async (t) => {
  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch (e) { t.skip('playwright is not installed in this environment'); return; }
  const server = await startStaticServer(root);
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const seedPage = await context.newPage();
    await seedPage.goto(baseUrl + '/__seed__', { waitUntil: 'load' });
    await seedPage.evaluate((seed) => {
      localStorage.setItem('phone_groups', JSON.stringify(seed.phone_groups));
      localStorage.setItem('ai_custom_characters', JSON.stringify(seed.ai_custom_characters));
    }, tabSeed());
    await seedPage.close();

    const tabA = await openGroupTab(context, baseUrl, 'A');
    const tabB = await openGroupTab(context, baseUrl, 'B');
    const cardA = await openMemberCard(tabA, 'c1');
    const cardB = await openMemberCard(tabB, 'c2');

    // Both tabs act on the same snapshot at the same moment.
    await Promise.all([
      cardA.locator('[data-member-field="muted"]').check({ force: true }),
      cardB.locator('[data-member-field="isAdmin"]').check({ force: true })
    ]);
    await tabA.waitForTimeout(1200);

    let stored = await storedGroup(tabA);
    // Neither write may be lost: a stale tab either rejects (and is retried
    // here) or re-applies its change on the freshly stored group.
    if (stored.members.find((m) => m.id === 'c1').muted !== true) {
      await (await openMemberCard(tabA, 'c1')).locator('[data-member-field="muted"]').check({ force: true });
    }
    if (stored.members.find((m) => m.id === 'c2').isAdmin !== true) {
      await (await openMemberCard(tabB, 'c2')).locator('[data-member-field="isAdmin"]').check({ force: true });
    }
    stored = await waitStored(tabA,
      (group) => group.members.find((m) => m.id === 'c1').muted === true &&
        group.members.find((m) => m.id === 'c2').isAdmin === true,
      'both concurrent changes');

    // A genuinely stale snapshot is refused in the real browser too.
    const stale = await tabA.evaluate(async () => {
      const result = await window.MAOGroupWriteGuard.run({
        groupId: 'g1',
        expect: '{"id":"g1","name":"旧快照"}',
        task(group, commit) { group.name = 'stale-write'; return commit(group) ? { ok: true } : { ok: false }; }
      });
      return { code: result.code, name: JSON.parse(localStorage.getItem('phone_groups'))[0].name };
    });
    assert.equal(stale.code, 'STALE_GROUP');
    assert.notEqual(stale.name, 'stale-write', 'a stale snapshot must never overwrite the stored group');

    // A reload proves both changes were really persisted, not just rendered.
    await tabA.reload({ waitUntil: 'load' });
    await tabA.waitForFunction(() => document.querySelectorAll('#membersList .member').length === 2);
    await tabA.locator('[data-open-category="members"]').click();
    await tabA.locator('[data-group-category="members"]').waitFor({ state: 'visible' });
    const c1Card = await openMemberCard(tabA, 'c1');
    const c2Card = await openMemberCard(tabA, 'c2');
    assert.equal(await c1Card.locator('[data-member-field="muted"]').isChecked(), true);
    assert.equal(await c2Card.locator('[data-member-field="isAdmin"]').isChecked(), true);
  } finally {
    await context.close();
    await browser.close();
    server.close();
  }
});

test('a tab that left the group cannot commit a late moderation from another tab', async (t) => {
  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch (e) { t.skip('playwright is not installed in this environment'); return; }
  const server = await startStaticServer(root);
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const seedPage = await context.newPage();
    await seedPage.goto(baseUrl + '/__seed__', { waitUntil: 'load' });
    await seedPage.evaluate((seed) => {
      localStorage.setItem('phone_groups', JSON.stringify(seed.phone_groups));
      localStorage.setItem('ai_custom_characters', JSON.stringify(seed.ai_custom_characters));
    }, tabSeed());
    await seedPage.close();

    const tabA = await openGroupTab(context, baseUrl, 'A');
    const tabB = await openGroupTab(context, baseUrl, 'B');
    const cardB = await openMemberCard(tabB, 'c2');

    // Tab A leaves first; tab B still holds the previous snapshot.
    tabA.once('dialog', (dialog) => dialog.accept());
    await tabA.evaluate(() => document.getElementById('leaveGroupBtn').click());
    await tabA.waitForURL(/chat\.html/, { timeout: 15000 });
    await waitStored(tabB, (group) => group.userMembership === 'left', 'leave');

    await cardB.locator('[data-member-field="muted"]').check();
    await tabB.waitForTimeout(1200);
    const stored = await storedGroup(tabB);
    assert.equal(stored.members.find((m) => m.id === 'c2').muted, false,
      'a late mute must not commit after the user left the group');
    assert.match(String(await tabB.locator('#toast').textContent()), /权限|更新|不存在|未保存|失败/);
  } finally {
    await context.close();
    await browser.close();
    server.close();
  }
});

test('expired mute stays inactive in the UI and preference writes do not clobber', async (t) => {
  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch (e) { t.skip('playwright is not installed in this environment'); return; }
  const server = await startStaticServer(root);
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const seed = tabSeed();
    seed.phone_groups[0].members[0].muted = true;
    seed.phone_groups[0].members[0].isMuted = true;
    seed.phone_groups[0].members[0].mutedUntil = Date.now() - 60000;
    const seedPage = await context.newPage();
    await seedPage.goto(baseUrl + '/__seed__', { waitUntil: 'load' });
    await seedPage.evaluate((payload) => {
      localStorage.setItem('phone_groups', JSON.stringify(payload.phone_groups));
      localStorage.setItem('ai_custom_characters', JSON.stringify(payload.ai_custom_characters));
    }, seed);
    await seedPage.close();

    const tabA = await openGroupTabRaw(context, baseUrl);
    const tabB = await openGroupTabRaw(context, baseUrl);
    // Preferences are bound to their inputs even while the group settings
    // drawer is collapsed, so dispatching change exercises the real handler.
    const flip = (page, key) => page.locator('input[data-setting="' + key + '"]').evaluate((node) => {
      node.checked = true;
      node.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await Promise.all([flip(tabA, 'scheduleEnabled'), flip(tabB, 'memorySharing')]);
    await tabA.waitForTimeout(1200);

    let stored = await storedGroup(tabA);
    // No preference may be lost to the other tab's write.
    if (stored.settings.scheduleEnabled !== true) await flip(tabA, 'scheduleEnabled');
    if (stored.settings.memorySharing !== true) await flip(tabB, 'memorySharing');
    stored = await waitStored(tabA,
      (group) => group.settings.scheduleEnabled === true && group.settings.memorySharing === true,
      'preference retry');
    assert.equal(stored.settings.scheduleEnabled, true);
    assert.equal(stored.settings.memorySharing, true);

    // A finished mute must never look active in the member panel.
    const tabC = await openGroupTab(context, baseUrl, 'C');
    const expiredCard = await openMemberCard(tabC, 'c1');
    assert.equal(await expiredCard.locator('[data-member-field="muted"]').isChecked(), false,
      'a finished mute must not stay checked in the group panel');
    assert.ok(!(await expiredCard.textContent()).includes('禁言中'));
  } finally {
    await context.close();
    await browser.close();
    server.close();
  }
});

test('an insecure browser without Web Locks refuses the group write', async (t) => {
  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch (e) { t.skip('playwright is not installed in this environment'); return; }
  const server = await startStaticServer(root);
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const seedPage = await context.newPage();
    await seedPage.goto(baseUrl + '/__seed__', { waitUntil: 'load' });
    await seedPage.evaluate((seed) => {
      localStorage.setItem('phone_groups', JSON.stringify(seed.phone_groups));
      localStorage.setItem('ai_custom_characters', JSON.stringify(seed.ai_custom_characters));
    }, tabSeed());
    await seedPage.close();

    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.addInitScript(() => {
      try { Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true }); }
      catch (e) {}
    });
    await page.goto(baseUrl + '/chat/chat/group-play.html?id=g1&panel=advanced', { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelectorAll('#membersList .member').length === 2);
    await page.locator('[data-open-category="members"]').click();
    await page.locator('[data-group-category="members"]').waitFor({ state: 'visible' });
    const card = await openMemberCard(page, 'c1');
    // click(), not check(): a refused write intentionally snaps the box back.
    await card.locator('[data-member-field="muted"]').click({ force: true });
    await page.waitForTimeout(800);
    const stored = await storedGroup(page);
    assert.equal(stored.members.find((m) => m.id === 'c1').muted, false,
      'without a real cross-tab lock the write must be refused, never downgraded');
    assert.match(String(await page.locator('#toast').textContent()), /无法安全|不支持|已拒绝|重新打开/);
  } finally {
    await context.close();
    await browser.close();
    server.close();
  }
});
