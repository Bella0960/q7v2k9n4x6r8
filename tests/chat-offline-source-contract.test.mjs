import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const src = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const policyWindow = {};
const contextWindow = {};
runInNewContext(src('shared/js/phone/chat-role-context.js'), {window:policyWindow});
runInNewContext(src('shared/js/phone/chat-context-policy.js'), {window:contextWindow});
const policy=policyWindow.MAOMAOChatRoleContext;
const context=contextWindow.ChatContextPolicy;
const long=src('chat/date/date.html');
const short=src('chat/date/journey.html');

function envelope(currentText, overrides={}) {
  const role={id:'r1',name:'人物一',persona:'住在深圳，职业是摄影师。',
    tone:'短句，少用感叹号。',worldBookIds:['r1-local'],memory:'记得上次去的巷子。'};
  const records={
    chat_rp_protocol_:'用户保存的协议：{{char}}，{{persona}}，{{memory}}，{{worldbook}}',
    phone_worldbooks:JSON.stringify([
      {id:'global',scope:'global',title:'城市',entries:[{name:'背景',injectMode:'always',content:'住在南方'}]},
      {id:'r1-local',scope:'local',title:'个人',entries:[{name:'巷子',injectMode:'keyword',keywords:['巷子'],content:'转角是书店'}]},
      {id:'r2-private',scope:'local',title:'其他人',content:'不能泄露'}
    ]),
    // An explicitly checked mount is authoritative; [] would mean the user unmounted every book.
    chat_worldbooks_r1:JSON.stringify(['global','r1-local'])
  };
  Object.assign(records, overrides);
  const storage = {getItem:key=>records[key]??null};
  // The real offline routes load the same binding bridge as the role editor
  // and online chat; do not pretend the old unbound selection is still valid.
  const bindingWindow = {};
  runInNewContext(src('shared/js/phone/role-worldbook-bindings.js'),
    {window:bindingWindow,localStorage:storage});
  return policy.buildSavedSourceEnvelope({
    role,storage,contextPolicy:context,bindingBridge:bindingWindow.RoleWorldbookBindings,
    conversationId:'r1',currentText,recentMessages:[],userName:'玩家',
    defaultProtocol:'默认协议备用'
  });
}

test('offline/short routes load the same fresh source scripts, without fallback generic character persona', () => {
  // 增量 10：date 的 envelope 调用经 ContextAssembler 协调（buildSavedSourceEnvelope
  // 直通为 sourceEnvelope 段）；short 路由保持直调。两路由的来源脚本契约不变。
  for(const page of [long,short]){
    assert.match(page,/rp-default-protocol\.js/);
    assert.match(page,/chat-context-policy\.js/);
    assert.match(page,/chat-role-context\.js/);
    assert.match(page,/role-worldbook-bindings\.js/);
    assert.ok(page.indexOf('role-worldbook-bindings.js') < page.indexOf('chat-role-context.js'));
    assert.match(page,/validateFinalApiMessages\(/);
  }
  assert.match(long,/MAOMAOContextAssembler/);
  assert.match(long,/context-assembler\.js/);
  assert.match(long,/scene: 'offline-writing'/);
  assert.match(short,/buildSavedSourceEnvelope\(/);
  assert.doesNotMatch(long, /persona = capText\(\(character\.persona/);
  assert.doesNotMatch(short, /String\(character\.persona\|\|character\.prompt\|\|character\.description/);
  assert.doesNotMatch(short,/messages:fallbackMessages\.slice\(\)/);
});

test("role's saved protocol, persona, tone and trigger-specific worldbooks pass outbound audit together", () => {
  const a=envelope('巷子怎么走');
  assert.equal(a.ok,true);
  assert.match(a.expandedProtocol,/住在深圳，职业是摄影师/);
  assert.match(a.expandedProtocol,/记得上次去的巷子/);
  assert.match(a.worldbook,/住在南方/);
  assert.match(a.worldbook,/转角是书店/);
  assert.doesNotMatch(a.worldbook,/不能泄露/);
  const request={...a,speakerId:a.role.id,
    messages:[{role:'system',content:a.expandedProtocol+'\n'+a.persona+'\n'+a.tone+'\n'+a.worldbook}]};
  assert.equal(policy.validateFinalApiMessages(request).ok,true);
  assert.equal(policy.validateFinalApiMessages({...request,messages:[{role:'system',content:a.persona}]}).ok,false);
});

test('keyword worldbooks obey activation rules while global always-on entries still load', () => {
  const a=envelope('其他话题');
  assert.equal(a.ok,true);
  assert.match(a.worldbook,/住在南方/);
  assert.doesNotMatch(a.worldbook,/转角是书店/);
});

test('corrupt saved worldbook or missing persona fails closed rather than generating generic messages', () => {
  assert.deepEqual(envelope('巷子', {phone_worldbooks:'not JSON'}).ok,false);
  assert.equal(policy.buildSavedSourceEnvelope({
    role:{id:'r1',persona:''},storage:{getItem:()=>null},
    contextPolicy:context,defaultProtocol:'默认协议'
  }).ok,false);
  assert.match(long,/角色档案、伴侣协议或世界书未完整加载/);
  assert.match(short,/角色资料未加载/);
  // The real journey route now saves through an atomic append, not the old fallback template.
  assert.match(short,/if\(!roleAudit\.ok\)\{/);
  assert.match(short,/var messageList=Array\.isArray\(state\.messages\)\?state\.messages:\[\]/);
  assert.match(short,/if\(!text\) return false;/);
  assert.match(long,/source\.expandedProtocol \+ '\\n\\n' \+ parts\.join/);
});

test('legacy object worldbook mounts remain readable and never turn into empty bindings', () => {
  const oldShape = JSON.stringify({ worldbookIds: ['r1-local'], enabled: true });
  assert.deepEqual(Array.from(policy.parseWorldbookMountIds(oldShape)), ['r1-local']);
  assert.deepEqual(Array.from(policy.parseWorldbookMountIds('["r1-local"]')), ['r1-local']);
  assert.deepEqual(Array.from(policy.parseWorldbookMountIds(null)), []);
  assert.equal(envelope('巷子', { chat_worldbooks_r1: oldShape }).ok, true);
  assert.equal(envelope('巷子', { chat_worldbooks_r1: '{"unexpected":42}' }).ok, false);
  assert.equal(envelope('巷子', { chat_worldbooks_r1: 'bad json' }).ok, false);
});


test('offline saved explicit unmount and disabled legacy binding never resurrect old role or global lore', () => {
  for (const legacy of ['[]', JSON.stringify({enabled:false,worldbookIds:['r1-local']})]) {
    const result=envelope('巷子怎么走',{chat_worldbooks_r1:legacy});
    assert.equal(result.ok,true);
    assert.equal(result.worldbook,'');
    assert.equal(result.activeBookCount,0);
    assert.doesNotMatch(result.expandedProtocol,/转角是书店|住在南方/);
  }
});
