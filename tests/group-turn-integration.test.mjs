import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (filename) => fs.readFileSync(path.join(root, filename), 'utf8');
const html = read('chat/chat/chat-detail.html');
const markerStart = html.indexOf('        function processGroupInteractionMarkers(');
const markerEnd = html.indexOf('        function showGroupPrivatePopup(', markerStart);
assert.ok(markerStart > 0 && markerEnd > markerStart);
const markerSource = html.slice(markerStart, markerEnd);
const gameSource = read('shared/js/phone/group-turn-effects.js');

function harness(options = {}) {
  const events = [], groupWrites = [], data = new Map();
  let privatePopupCount = 0;
  const group = {
    id:'g1', ownerId:'__user', userMembership:'joined',
    members:[{id:'r1', name:'角色一'}, {id:'r2', name:'角色二'}, {id:'r3', name:'角色三'}],
    relationships:{}, settings:{allowPrivateMessages:true, relationshipDynamicsEnabled:true}
  };
  const history = [
    {role:'user',type:'group_poll',mid:'p1',poll:{question:'选项',closed:false,options:['甲','乙'],votes:{}}},
    {role:'user',type:'group_chain',mid:'c1',chain:{title:'故事接龙',closed:false,entries:[{memberId:'r2',text:'开头'}]}},
    {role:'user',mid:'u1',text:'请管理员禁言角色三',time:Date.now()}
  ];
  const governance = {
    naturalModeration(text) {
      return String(text || '').includes('禁言')
        ? {actorId:'r1',target:'r3',action:'mute'} : null;
    },
    userIsInGroup(){return true;}, isMuted(){return false;},
    apply(req) {
      events.push('admin:'+req.action);
      return {ok:req.save()===true};
    }
  };
  const storage = {
    getItem(key){return data.has(key)?data.get(key):null},
    setItem(key,value){
      if (options.failPrivateWrite && key === 'chat_history_r1') throw Error('QuotaExceededError');
      if (!(options.fakeResultSuccess && key === 'chat_history_r1')) data.set(key,String(value));
    }
  };
  if (Object.prototype.hasOwnProperty.call(options, 'initialPrivateRaw'))
    data.set('chat_history_r1', options.initialPrivateRaw);
  const window = {GroupGovernance:governance, GroupGameSessions:null, localStorage: storage,
    navigator: { locks: { request(name, options, run) { return Promise.resolve().then(run); } } }
  };
  vm.runInNewContext(read('shared/js/phone/chat-history-atomic.js'), {window, setTimeout});
  new Function('window',gameSource)(window);
  const environment = {
    window, currentGroup:group, currentRoleId:'g1', isGroupChat:true,
    contextOnly:false, localStorage:storage,
    getGroupSettings(){return group.settings;},
    ensureMid(message) {
      if (options.failChain && message.mid === 'c1') throw Error('Injected parser failure');
      if (!message.mid) message.mid='id'+Date.now();
      return message.mid;
    },
    findGroupSpeakerInHistory(){return group.members[1];},
    groupMemberDisplayName(member){return member.name || member.id;},
    loadGroupById(){return group;},
    saveCurrentGroupObject(){groupWrites.push('group');return true;},
    commitDeferredGroupRelationship(fromId,targetId) {
      events.push('relation:'+fromId+':'+targetId);
      return {ok:true};
    },
    async appendChatSafely(){groupWrites.push('history');return options.failGroupCardWrite !== true;},
    showToast(){},
    showGroupPrivatePopup(){privatePopupCount++;},
    console
  };
  const parse = new Function(...Object.keys(environment),
    markerSource+'\nreturn processGroupInteractionMarkers;')(...Object.values(environment));
  return {parse, group, history, events, groupWrites, data, window,
    createTurn:window.GroupTurnEffects.create, get privatePopupCount(){return privatePopupCount;}};
}

const actions = '正常回复 [群投票:p1:2] [群接龙:c1:续写] [群关系互动:r2:讨论了话题] [群动作:禁言:r3]';
test('no governance, relationships or private messaging execute during marker parsing', async () => {
  const h = harness(), tx = h.createTurn();
  const visible = h.parse(actions, h.group.members[0], h.history,
    false, false, true, '', async () => {}, tx);
  assert.match(visible, /正常回复/);
  assert.doesNotMatch(visible, /群投票|群接龙|群动作|群关系互动/);
  assert.equal(h.history[0].poll.votes.r1, 1);
  assert.equal(h.history[1].chain.entries.length, 2);
  assert.equal(h.events.length, 0);
  assert.equal(h.groupWrites.length, 0);
});

test('failed AI reply returns exact vote/chain state and performs no group actions', async () => {
  const h = harness(), tx = h.createTurn();
  const before = JSON.stringify(h.history);
  h.parse(actions, h.group.members[0], h.history, false, false, true, '', async () => {}, tx);
  const result = (await tx.finalize(false));
  assert.equal(result.saved, false);
  assert.equal(JSON.stringify(h.history), before);
  assert.deepEqual(h.events, []);
  assert.deepEqual(h.groupWrites, []);
});

test('verified AI reply commits moderation and relationships once; vote/chain retained', async () => {
  const h = harness(), tx = h.createTurn();
  h.parse(actions, h.group.members[0], h.history, false, false, true, '', async () => {}, tx);
  // The real caller first saves the modified reply+poll+chain history in one write.
  h.groupWrites.push('verified-reply');
  const result = (await tx.finalize(true));
  assert.equal(result.ok, true);
  assert.equal(h.history[0].poll.votes.r1, 1);
  assert.equal(h.history[1].chain.entries.length, 2);
  assert.ok(h.events.some((event) => event.startsWith('admin:')));
  assert.equal(h.events.filter((event) => event.startsWith('admin:')).length, 1,
    'direct admin instruction and equivalent AI marker must not apply twice');
  assert.ok(h.events.some((event) => event.startsWith('relation:')));
  assert.ok(h.groupWrites.indexOf('verified-reply') < h.groupWrites.indexOf('group'));
  assert.equal((await tx.finalize(true)).code, 'ALREADY_FINALIZED');
});

test('ordinary private group DM cannot write to role chat until reply is saved', async () => {
  const h = harness(), tx = h.createTurn();
  const visible = h.parse('说点悄悄话 [群私聊:r1:只有角色单聊能看到]',
    h.group.members[0], h.history, false, false, true, '', async () => {}, tx);
  assert.doesNotMatch(visible, /只有角色单聊能看到/);
  assert.equal(h.data.has('chat_history_r1'), false);
  assert.equal(h.privatePopupCount, 0);
  (await tx.finalize(false));
  assert.equal(h.data.has('chat_history_r1'), false);
  const h2 = harness(), tx2 = h2.createTurn();
  h2.parse('正常文字 [群私聊:r1:角色限定私聊]', h2.group.members[0],
    h2.history, false, false, true, '', async () => {}, tx2);
  assert.equal(h2.data.has('chat_history_r1'), false);
  assert.equal((await tx2.finalize(true)).ok, true);
  assert.match(h2.data.get('chat_history_r1'), /角色限定私聊/);
  const publicCard = h2.history.find((item) => item && item.type === 'group_private');
  assert.ok(publicCard, 'group entry remains usable after private delivery');
  assert.equal(publicCard.text, '', 'public group history must not duplicate private text');
  assert.ok(publicCard.privateMessageId, 'group card has metadata-only private receipt');
  assert.doesNotMatch(JSON.stringify(publicCard), /角色限定私聊/);
  const savedPrivate = JSON.parse(h2.data.get('chat_history_r1'));
  assert.equal(publicCard.privateMessageId, savedPrivate[0].mid);
  assert.equal(h2.privatePopupCount, 1);
});

test('multiple private markers can only deliver the first one per saved turn', async () => {
  const h = harness(), tx = h.createTurn();
  const text = '回复 [群私聊:r1:第一条] [群私聊:r1:第二条]';
  const visible = h.parse(text, h.group.members[0], h.history,
    false, false, true, '', async () => {}, tx);
  assert.doesNotMatch(visible, /第一条|第二条|群私聊/);
  assert.equal(h.data.has('chat_history_r1'), false);
  const settled = (await tx.finalize(true));
  assert.equal(settled.ok, true);
  assert.equal(h.events.filter((event) => event.startsWith('admin:')).length, 1,
    'the fixture also contains one independent admin instruction');
  assert.equal(h.privatePopupCount, 1, 'no duplicate private delivery');
  const saved = JSON.parse(h.data.get('chat_history_r1'));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].text, '第一条');
  assert.equal(h.privatePopupCount, 1);
});

test('recipient history write failure never creates a public private card', async () => {
  const h = harness({failPrivateWrite:true}), tx = h.createTurn();
  h.parse('公开回复 [群私聊:r1:不要进入群记录的内容]', h.group.members[0],
    h.history, false, false, true, '', async () => {}, tx);
  const result = (await tx.finalize(true));
  assert.equal(result.ok, false, 'post-save failure must be reported');
  assert.equal(result.postCommitFailures, 1);
  assert.equal(h.data.has('chat_history_r1'), false);
  assert.equal(h.history.filter((m) => m.type === 'group_private').length, 0);
  assert.equal(h.privatePopupCount, 0);
});

test('failed group-card write reports partial delivery and keeps private text outside public history', async () => {
  const h = harness({failGroupCardWrite:true}), tx = h.createTurn();
  h.parse('公开回复 [群私聊:r1:只给角色的文本]', h.group.members[0],
    h.history, false, false, true, '', async () => {}, tx);
  const result = (await tx.finalize(true));
  assert.equal(result.saved, true, 'the public AI reply was already saved');
  assert.equal(result.ok, false, 'private event as a whole was only partly written');
  assert.equal(result.postCommitFailures, 1);
  assert.match(h.data.get('chat_history_r1'), /只给角色的文本/);
  assert.equal(h.history.filter((m) => m.type === 'group_private').length, 0);
  assert.equal(h.privatePopupCount, 0);
});

test('incomplete AI response does not even stage vote/chain or governance', async () => {
  const h = harness(), tx = h.createTurn(), before = JSON.stringify(h.history);
  const stripped = h.parse(actions, h.group.members[0], h.history,
    false, false, false, '', async () => {}, tx);
  assert.doesNotMatch(stripped, /群投票|群动作/);
  assert.equal(JSON.stringify(h.history), before);
  assert.equal((await tx.finalize(false)).saved, false);
  assert.deepEqual(h.events, []);
});

test('exception halfway through marker parsing rolls back an earlier staged vote', async () => {
  const h = harness({failChain:true}), tx = h.createTurn();
  const before = JSON.stringify(h.history);
  assert.throws(() => h.parse(actions, h.group.members[0], h.history,
    false, false, true, '', async () => {}, tx), /Injected parser failure/);
  assert.equal(h.history[0].poll.votes.r1, 1, 'vote was staged before the exception');
  const result = (await tx.finalize(false));
  assert.equal(result.saved, false);
  assert.equal(JSON.stringify(h.history), before);
  assert.equal(h.events.length, 0);
  assert.equal(h.groupWrites.length, 0);
});

test('malformed nested private directives cannot escape into saved group replies', async () => {
  const h = harness(), tx = h.createTurn();
  const speaker = h.group.members[0];
  let queued = 0;
  const examples = [
    '公开回复 [游戏私聊:r2:秘密[嵌套]剩余秘密]',
    '公开回复 [群私聊:r1:私下内容[一部分]末尾机密]',
    '公开回复 [游戏猜测:r2]这段不是安全的公开话语',
    '公开回复 [群私聊:r1:前半段]\\n私聊后续不应公开'
  ];
  examples.forEach((source) => {
    const visible = h.parse(source, speaker, h.history,
      false, false, true, 's1', async () => { queued++; }, tx);
    assert.equal(visible, '公开回复', 'entire ambiguous suffix is hidden');
  });
  assert.equal(queued, 0, 'malformed game private actions cannot be scheduled');
  assert.equal(h.data.has('chat_history_r1'), false);
  assert.equal(h.history.some(m => m.type === 'group_private'), false);
  const saved = (await tx.finalize(true));
  assert.equal(saved.ok, true, 'independent valid post-save effects are unaffected');
  assert.equal(h.data.has('chat_history_r1'), false,
    'malformed ordinary DMs must not reach the character private history');
  assert.equal(h.history.some(m => m.type === 'group_private'), false);
});

test('corrupt private primary is never overwritten using a stale legacy history', async () => {
  for (const value of ['{corrupted-primary', '{"history":[{"text":"original"}]}']) {
    const h = harness({initialPrivateRaw:value,storageMode:'legacy'});
    const tx = h.createTurn();
    h.parse('回复 [群私聊:r1:秘密]', h.group.members[0],
      h.history, false, false, true, '', async () => {}, tx);
    const result = (await tx.finalize(true));
    assert.equal(result.ok,false);
    assert.equal(h.data.get('chat_history_r1'),value);
    assert.equal(h.history.filter(m=>m.type==='group_private').length,0);
    assert.equal(h.privatePopupCount,0);
  }
});

test('verified adapter appends to current primary without resurrecting stale v2 duplicate', async () => {
  const prior = {mid:'legacy-preserved',type:'image',assetId:'keep-media',
    quote:{mid:'q1'},text:'原始记录'};
  const h = harness({initialPrivateRaw:JSON.stringify([prior]),storageMode:'result'});
  const tx=h.createTurn();
  h.parse('回复 [群私聊:r1:新私聊]',h.group.members[0],
    h.history,false,false,true,'',()=>{},tx);
  assert.equal((await tx.finalize(true)).ok,true);
  const saved=JSON.parse(h.data.get('chat_history_r1'));
  assert.deepEqual(saved[0],prior);
  assert.equal(saved[1].text,'新私聊');
  assert.equal(saved.length,2);
  assert.equal(h.privatePopupCount,1);
  assert.equal(h.history.filter(m=>m.type==='group_private').length,1);
});

test('result adapter rejects non-array or damaged primary without fake sent status', async () => {
  for (const value of ['{damaged','{"history":[]}']) {
    const h=harness({initialPrivateRaw:value,storageMode:'result'});
    const tx=h.createTurn();
    h.parse('回复 [群私聊:r1:不要覆盖原记录]',h.group.members[0],
      h.history,false,false,true,'',()=>{},tx);
    assert.equal((await tx.finalize(true)).ok,false);
    assert.equal(h.data.get('chat_history_r1'),value);
    assert.equal(h.privatePopupCount,0);
  }
});

test('an adapter reporting success without primary readback cannot generate a private receipt', async () => {
  const raw='[]';
  const h=harness({initialPrivateRaw:raw,storageMode:'result',fakeResultSuccess:true});
  const tx=h.createTurn();
  h.parse('回复 [群私聊:r1:没有真正保存]',h.group.members[0],
    h.history,false,false,true,'',()=>{},tx);
  assert.equal((await tx.finalize(true)).ok,false);
  assert.equal(h.data.get('chat_history_r1'),raw);
  assert.equal(h.history.filter(m=>m.type==='group_private').length,0);
  assert.equal(h.privatePopupCount,0);
});

test('existing valid empty primary stays authoritative without importing old duplicate', async () => {
  const h=harness({initialPrivateRaw:'[]',storageMode:'result'});
  const tx=h.createTurn();
  h.parse('回复 [群私聊:r1:只追加这一条]',h.group.members[0],
    h.history,false,false,true,'',()=>{},tx);
  assert.equal((await tx.finalize(true)).ok,true);
  const saved=JSON.parse(h.data.get('chat_history_r1'));
  assert.equal(saved.length,1);
  assert.equal(saved[0].text,'只追加这一条');
  assert.equal(h.privatePopupCount,1);
});

test('explicit group mentions bypass hours while keeping mute and live persona checks', async () => {
  const start = html.indexOf('        function getAvailableGroupMembers(');
  const end = html.indexOf('        function saveCurrentGroupObject(', start);
  const members = [{id:'awake'}, {id:'sleep'}, {id:'muted', muted:true}, {id:'deleted'}];
  const create = new Function('currentGroup','window','isGroupMemberInActiveHours','getRoleById',
    html.slice(start,end) + '\nreturn {getAvailableGroupMembers,getGroupWakeMentionIds};');
  const gate = create({members}, {GroupChatPolicy:{
    extractMentionedMemberIds: () => ['sleep','muted','deleted'],
    getPendingMentionIds: () => ['sleep']
  }}, member => member.id === 'awake', id => id !== 'deleted' && {persona:'saved'});
  assert.deepEqual(gate.getAvailableGroupMembers().map(m => m.id), ['awake']);
  assert.deepEqual(gate.getAvailableGroupMembers(gate.getGroupWakeMentionIds('@sleep')).map(m => m.id), ['awake','sleep']);
  assert.deepEqual(gate.getGroupWakeMentionIds('', []), ['sleep']);
  assert.match(html, /getAvailableGroupMembers: function \(\) \{ return getAvailableGroupMembers\(wakeMentionIds\); \}/);
});

test('selected mentions keep identity across duplicate names, renames, edits and followups', () => {
  const sandbox = {};
  vm.runInNewContext(read('shared/js/phone/group-chat-policy.js'), sandbox);
  const policy = sandbox.GroupChatPolicy;
  const members = [{id:'A',name:'同 名[甲]'}, {id:'B',name:'同 名[甲]'}, {id:'C',name:'林 @.+ 雨'}];
  assert.equal(policy.resolveMentionIds('@同 名[甲] 你好',members),null);
  const selection = [{start:0,token:'@同 名[甲]',id:'B'}];
  const text = '@同 名[甲] @林 @.+ 雨 @B';
  const ids = policy.resolveMentionIds(text,members,selection);
  assert.deepEqual([...ids],['B','C']);
  assert.equal(policy.resolveMentionIds('改'+text,members,selection),null);
  members[1].name = '已改名';
  const history = [{role:'user',text,mentionIds:ids},{role:'assistant',memberId:'B'}];
  assert.deepEqual([...policy.getPendingMentionIds(history,members,members)],['C']);
  assert.deepEqual([...policy.getPendingMentionIds(history,members,[members[0]])],[]);
});
