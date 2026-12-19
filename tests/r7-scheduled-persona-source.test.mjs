import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(resolve(root, path), 'utf8');
const notifier = read('shared/js/chat-notifier.js');
const roles = [{id:'a',name:'许川',persona:'深圳一家修书铺的主人。',tone:'惜字如金',worldBookIds:['a-local']}];
const books = [{id:'a-local',scope:'local',title:'许川私人背景',content:'私人收藏室在二楼'}];

function harness(values={}) {
  const map = new Map(Object.entries({
    ai_custom_characters:JSON.stringify(roles),
    phone_worldbooks:JSON.stringify(books),
    chat_rp_protocol_:'按人物原有的语气表达。\\n{{char}}\\n{{persona}}\\n{{worldbook}}\\n{{memory}}',
    chat_worldbooks_a:JSON.stringify(['a-local']),
    ...values
  }));
  const store = {
    getItem:key => map.has(key) ? map.get(key) : null,
    setItem:(key,val)=>map.set(key,String(val)),
    removeItem:key=>map.delete(key)
  };
  const win={localStorage:store};
  const sandbox={window:win,localStorage:store};
  for (const name of [
    'shared/js/phone/rp-default-protocol.js',
    'shared/js/phone/chat-context-policy.js',
    'shared/js/phone/role-worldbook-bindings.js',
    'shared/js/phone/chat-role-context.js',
    'shared/js/phone/chat-scheduled-role-context.js'
  ]) runInNewContext(read(name),sandbox,{filename:name});
  return {window:win,store,snapshot:()=>JSON.stringify([...map.entries()])};
}

test('scheduled proactive message injects active masked persona only when non-empty and never writes storage',()=>{
  const h=harness();
  const before=h.snapshot();
  const withPersona=h.window.ChatScheduledRoleContext.build({
    role:roles[0],storage:h.store,currentText:'今天忙吗？',userName:'用户甲',
    userPersona:'USER_PERSONA_SCHEDULED_ALPHA'
  });
  assert.equal(withPersona.ok,true,withPersona.code);
  assert.ok(withPersona.system.includes('USER_PERSONA_SCHEDULED_ALPHA'));
  assert.match(withPersona.system,/\[当前用户身份 \/ 本人设定\]/);
  assert.match(withPersona.system,/不是你的角色人设/);
  assert.ok(withPersona.system.indexOf('【本轮发言者的完整角色档案】') < withPersona.system.indexOf('[当前用户身份 / 本人设定]'));
  assert.equal(h.snapshot(),before,'scheduled source build is read-only');

  const withoutPersona=h.window.ChatScheduledRoleContext.build({
    role:roles[0],storage:h.store,currentText:'今天忙吗？',userName:'用户甲',userPersona:'   '
  });
  assert.equal(withoutPersona.ok,true,withoutPersona.code);
  assert.doesNotMatch(withoutPersona.system,/\[当前用户身份 \/ 本人设定\]/);
  assert.equal(h.snapshot(),before);
});

test('scheduled persona reads active mask identity without mutating stored masks or profile',()=>{
  const profile={nickname:'基础名',about:'旧基础设定'};
  const masks=[
    {id:'mask_a',name:'甲',nickname:'甲名',persona:'USER_PERSONA_ALPHA'},
    {id:'mask_b',name:'乙',nickname:'乙名',persona:'USER_PERSONA_BETA'}
  ];
  const map=new Map([
    ['myProfile',JSON.stringify(profile)],
    ['user_masks',JSON.stringify(masks)],
    ['active_mask_id','mask_a']
  ]);
  const store={
    getItem:key=>map.has(key)?map.get(key):null,
    setItem:(key,val)=>map.set(key,String(val)),
    removeItem:key=>map.delete(key)
  };
  const sandbox={localStorage:store,window:{localStorage:store}};
  runInNewContext(read('shared/js/mask.js'),sandbox,{filename:'shared/js/mask.js'});
  const before=JSON.stringify([...map.entries()]);
  const effective=sandbox.localStorage ? sandbox.MaskSystem.getActiveIdentity(JSON.parse(store.getItem('myProfile'))) : null;
  assert.equal(effective.maskId,'mask_a');
  assert.equal(effective.profile.nickname,'甲名');
  assert.equal(effective.profile.about,'USER_PERSONA_ALPHA');
  assert.equal(effective.profile.persona,'USER_PERSONA_ALPHA');
  assert.equal(JSON.stringify([...map.entries()]),before,'active identity read must not rewrite storage');
  assert.equal(JSON.parse(store.getItem('myProfile')).nickname,'基础名','base profile remains unchanged');
});

test('notifier builds scheduled source from effective mask identity and passes persona only to scheduled context',()=>{
  const start=notifier.indexOf('function buildScheduledSource(');
  const end=notifier.indexOf('\n    function ',start+10);
  const block=notifier.slice(start,end>start?end:start+3000);
  assert.match(notifier,/\['shared\/js\/mask\.js', maskReady\]/);
  assert.match(block,/MaskSystem\.getActiveIdentity\(profile\)/);
  assert.match(block,/effective\.profile/);
  assert.match(block,/var userPersona = String\(profile\.about \|\| profile\.persona \|\| ''\)\.trim\(\)/);
  assert.match(block,/userPersona: userPersona/);
  assert.match(block,/userName: String\(profile\.nickname \|\| ''\)/);
  assert.doesNotMatch(block,/localStorage\.setItem\(|safeSet\(/);
});
