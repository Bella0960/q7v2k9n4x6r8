import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LifeRepository,
  LifeStateService,
  LifeEventService,
  LifeContextBuilder,
  LifeGenerationService,
  createLifeCore,
  lifeStorageKey,
  scheduleStatus,
  dayKey
} from '../inspect-phone/life/index.js';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); }
  };
}

function clock(start = Date.parse('2026-12-18T12:00:00+08:00')) {
  let t = start;
  return { now: () => t, advance(ms) { t += ms; return t; }, set(value) { t = value; } };
}

function services({ roleId = 'role-a', accountId = 'MAO-TEST0000000001', storage, time } = {}) {
  const store = storage || memoryStorage();
  const timeSource = time || clock();
  const repository = new LifeRepository({
    roleId,
    accountId,
    storage: store,
    clock: timeSource.now
  });
  const state = new LifeStateService({ repository, clock: timeSource.now });
  const events = new LifeEventService({ repository, stateService: state, clock: timeSource.now });
  repository.initialize({ role: { id: roleId, name: '小林', description: '安静的大学生' } });
  return { store, time: timeSource, repository, state, events };
}

function validPlan(overrides = {}) {
  return {
    summary: '下午去书店买书，然后在咖啡馆坐了一会儿。',
    correlationKey: 'bookstore-20261218',
    statePatch: {
      current: { activity: '在书店翻书', mood: '平静' },
      finance: { summary: { monthExpense: -68 } }
    },
    events: [
      {
        type: 'calendar.activity',
        sourceApp: 'calendar',
        title: '去书店',
        description: '下午前往常去的书店。',
        scheduledAt: Date.parse('2026-12-18T14:00:00+08:00')
      },
      {
        type: 'finance.expense',
        sourceApp: 'finance',
        title: '书店买书',
        description: '买了一本短篇集。',
        data: { amount: -68, currency: 'CNY', merchant: '街角书店' }
      },
      {
        type: 'album.photo',
        sourceApp: 'album',
        title: '书店书架',
        description: '拍下喜欢的书架。'
      }
    ],
    ...overrides
  };
}

test('Life Root 按账号和角色隔离，key 不共用', () => {
  const keyA = lifeStorageKey({ accountId: 'MAO-A', roleId: 'r1' });
  const keyB = lifeStorageKey({ accountId: 'MAO-B', roleId: 'r1' });
  assert.throws(()=>lifeStorageKey({accountId:null,roleId:'r1'}),{code:'ACCOUNT_REQUIRED'});
  assert.notEqual(keyA, keyB);
  assert.match(keyA, /ma\.MAO-A/);
  assert.notEqual(lifeStorageKey({accountId:'甲',roleId:'r1'}),lifeStorageKey({accountId:'乙',roleId:'r1'}));

  const store = memoryStorage();
  const a = services({ roleId: 'r1', accountId: 'MAO-A', storage: store });
  const b = services({ roleId: 'r2', accountId: 'MAO-A', storage: store });
  assert.notEqual(a.repository.key, b.repository.key);
  assert.equal(a.repository.read().roleId, 'r1');
  assert.equal(b.repository.read().roleId, 'r2');
});

test('状态只接受领域增量，修订版本和历史可追踪', async () => {
  const { state } = services();
  const first = await state.patch({
    domain: 'current',
    changes: { mood: '平静', location: '学校附近' },
    reason: 'manual.test'
  });
  assert.equal(first.state.revision, 1);
  assert.equal(first.state.current.mood, '平静');

  const second = await state.patch({
    domain: 'finance',
    changes: { summary: { monthExpense: -68 } },
    reason: 'finance.expense.recorded',
    sourceEventId: 'evt_test'
  });
  assert.equal(second.state.revision, 2);
  assert.equal(second.state.current.location, '学校附近');
  assert.equal(second.state.finance.summary.monthExpense, -68);

  const revisions = state.listRevisions();
  assert.equal(revisions.length, 2);
  assert.equal(revisions[1].sourceEventId, 'evt_test');

  await assert.rejects(() => state.patch({
    domain: 'identity',
    changes: { roleId: 'hacked' },
    reason: 'bad'
  }), /EMPTY_STATE_PATCH|没有允许更新的领域/);
  assert.equal(state.get().roleId, 'role-a');

  await assert.rejects(() => state.patch({
    domain: 'current',
    changes: { mood: '冲突' },
    expectedRevision: 1,
    reason: 'conflict'
  }), /STATE_REVISION_CONFLICT|版本冲突|已被其他操作更新/);
});

test('统一事件支持关联、幂等、来源去重和时间状态', async () => {
  const { events, time } = services();
  const scheduled = await events.record({
    type: 'calendar.activity',
    sourceApp: 'calendar',
    title: '明天看展',
    scheduledAt: time.now() + 86400000
  });
  assert.equal(scheduled.lifecycleStatus, 'upcoming');
  assert.equal(scheduleStatus({ scheduledAt: time.now() - 3600000 }, time.now()), 'due');
  assert.equal(scheduleStatus({
    scheduledAt: time.now() - 3600000,
    lifecycleStatus: 'completed'
  }, time.now()), 'completed');

  const batch = await events.recordMany([
    {
      type: 'shopping.order',
      sourceApp: 'shopping',
      sourceEventId: 'order-1',
      title: '下单书本',
      data: { amount: -68 }
    },
    {
      type: 'finance.expense',
      sourceApp: 'finance',
      sourceEventId: 'tx-1',
      title: '购书支出',
      data: { amount: -68 }
    }
  ], { correlationKey: 'order-1-correlation' });

  assert.equal(batch.events.length, 2);
  assert.equal(batch.correlationId, batch.events[0].correlationId);
  assert.equal(events.correlation(batch.correlationId).length, 2);

  const duplicateSource = await events.record({
    type: 'shopping.order',
    sourceApp: 'shopping',
    sourceEventId: 'order-1',
    title: '重复订单'
  });
  assert.equal(duplicateSource.id, batch.events[0].id);

  const duplicateKey = await events.record({
    idempotencyKey: 'idem-1',
    type: 'note.created',
    sourceApp: 'notes',
    title: '第一条'
  });
  const repeatedKey = await events.record({
    idempotencyKey: 'idem-1',
    type: 'note.created',
    sourceApp: 'notes',
    title: '重复提交'
  });
  assert.equal(repeatedKey.id, duplicateKey.id);
});

test('写入后重新创建 Repository 可恢复，刷新不重新生成', async () => {
  const store = memoryStorage();
  const first = services({ storage: store });
  await first.events.record({
    type: 'note.created',
    sourceApp: 'notes',
    title: '刷新前的笔记',
    data: { content: '明天记得还书。' }
  });

  const reopened = new LifeRepository({
    roleId: 'role-a',
    accountId: 'MAO-TEST0000000001',
    storage: store
  });
  const root = reopened.read();
  assert.equal(root.events.length, 1);
  assert.equal(root.events[0].data.content, '明天记得还书。');
  assert.equal(root.state.revision, 0);
});

test('AI 失败、空响应或非法方案不会覆盖旧数据', async () => {
  const { repository, events, state, time } = services();
  await events.record({ type: 'note.created', sourceApp: 'notes', title: '旧事件' });
  const before = repository.exportRaw();

  const contextBuilder = new LifeContextBuilder({
    roleId: 'role-a',
    accountId: 'MAO-TEST0000000001',
    role: { id: 'role-a', name: '小林' },
    repository
  });

  for (const requester of [
    async () => { throw new Error('timeout'); },
    async () => null,
    async () => ({ summary: '', events: [] }),
    async () => ({ summary: '坏数据', events: [{ sourceApp: 'finance' }] })
  ]) {
    const generation = new LifeGenerationService({
      repository,
      eventService: events,
      stateService: state,
      contextBuilder,
      requester,
      clock: time.now
    });
    await assert.rejects(() => generation.generateAndCommit({ trigger: 'test' }));
    assert.equal(repository.exportRaw(), before);
  }
});

test('合法 AI 方案在同一事务提交事件、状态、关联和每日幂等键', async () => {
  const { repository, events, state, time } = services();
  const contextBuilder = new LifeContextBuilder({
    roleId: 'role-a',
    accountId: 'MAO-TEST0000000001',
    role: { id: 'role-a', name: '小林' },
    repository
  });
  let requests = 0;
  const generation = new LifeGenerationService({
    repository,
    eventService: events,
    stateService: state,
    contextBuilder,
    requester: async () => {
      requests += 1;
      return validPlan();
    },
    clock: time.now
  });

  const result = await generation.generateDailyIfDue();
  assert.equal(result.skipped, false);
  assert.equal(result.events.length, 3);
  assert.ok(result.correlationId);
  assert.equal(state.get().current.activity, '在书店翻书');
  assert.equal(state.get().cursor.lastGeneratedDay, dayKey(time.now()));
  assert.equal(events.correlation(result.correlationId).length, 3);
  assert.equal(repository.read().generationKeys[result.idempotencyKey].eventIds.length, 3);

  const again = await generation.generateDailyIfDue();
  assert.equal(again.skipped, true);
  assert.equal(requests, 1);
  assert.equal(repository.read().events.length, 3);
});

test('上下文只读取当前角色，并暴露世界书/记忆/聊天来源警告', async () => {
  const store = memoryStorage();
  const storage = {
    ...store,
    getCharacters: () => [
      { id: 'role-a', name: '小林', description: '喜欢书店' },
      { id: 'role-b', name: '另一个角色', description: '不应出现' }
    ],
    getWorldbooks: () => [{ id: 'wb-1', name: '书店世界', content: '常去街角书店。', roleIds: ['role-a'] }],
    result: {
      getMemories: () => ({ ok: true, value: [{ content: '买过短篇集' }] }),
      getChatHistory: () => ({ ok: true, value: [{ role: 'user', text: '今天去书店吗' }] })
    }
  };
  const { repository } = services({ storage });
  const builder = new LifeContextBuilder({
    roleId: 'role-a',
    accountId: 'MAO-TEST0000000001',
    storage,
    repository,
    worldbookFilter: (_id, books) => books
  });

  const context = await builder.build();
  assert.equal(context.data.role.name, '小林');
  assert.equal(context.data.worldbooks[0].name, '书店世界');
  assert.match(context.data.longTermMemories[0], /短篇集/);
  assert.match(context.data.recentChat[0].text, /书店/);
  assert.deepEqual(context.data.coreMemories, []);
  assert.ok(!context.warnings.some(w => w.source === 'coreMemory'));
  assert.doesNotMatch(context.userPrompt, /另一个角色/);
});

test('查手机只传当前角色可见的双向聊天；拒绝无归属旧记录、群聊私有回执及跨范围消息', async () => {
  const now = Date.parse('2026-12-18T12:00:00+08:00');
  const role = { id: 'role-a', name: '小林' };
  const history = [
    { role: 'user', text: '有效用户对话', time: now - 5000 },
    { role: 'assistant', text: '有效角色答复', time: now - 4000 },
    { side: 'me', text: '可读的合法旧侧别字段' },
    { from: 'me', content: '可读的 R21 旧用户', timestamp: (now - 3000)/1000 },
    { from: 'them', sender: '小林', message: '可读的 R21 旧角色', createdAt: new Date(now - 2000).toISOString() },
    { sender: 'them', text: '可读的 R21 旧发送者', date: new Date(now - 1000).toISOString() },
    { isSelf: true, text: '可读的 R21 旧自身标志', time: now },
    { text: '禁止发送的旧历史' },
    { name: '未知发言人', text: '无明确归属的文本' },
    { role: 'assistant', type: 'group_private', text: '私有群聊回执' },
    { from: 'them', type: 'group_game_private', text: '私有群游戏回执' },
    { from: 'them', type: 'system', text: '系统展示内容' },
    { from: 'them', mode: 'date', text: '线下非聊天记录' },
    { sender: 'them', text: '旧格式跨角色消息', roleId: 'role-b' },
    { from: 'me', text: '旧格式跨账号消息', accountId: 'other-account' },
    { role: 'assistant', text: '隐藏内容', hiddenInV21: true },
    { role: 'assistant', text: '跨角色内容', roleId: 'role-b' },
    { role: 'user', text: '跨账号内容', ownerAccountId: 'other-account' },
    { role: 'user', text: '失败消息', sendFailed: true },
    { role: 'assistant', text: '撤回消息', recalled: true },
    { role: 'system_error', text: '系统错误消息' }
  ];
  const before = JSON.stringify(history);
  const builder = new LifeContextBuilder({
    roleId: role.id, accountId: 'MAO-TEST0000000001', role,
    storage: { result: { getChatHistory: () => ({ ok: true, value: history }) } }
  });
  const recent = builder.readChat();
  assert.equal(recent.warning, null);
  assert.deepEqual(recent.items.map(({ role, text }) => ({ role, text })), [
    { role: '用户', text: '有效用户对话' },
    { role: '角色', text: '有效角色答复' },
    { role: '用户', text: '可读的合法旧侧别字段' },
    { role: '用户', text: '可读的 R21 旧用户' },
    { role: '角色', text: '可读的 R21 旧角色' },
    { role: '角色', text: '可读的 R21 旧发送者' },
    { role: '用户', text: '可读的 R21 旧自身标志' }
  ]);
  assert.deepEqual(recent.items.map(item=>item.time),[now-5000,now-4000,null,now-3000,now-2000,now-1000,now],
    'R21 recognized legacy time/ISO fields are normalized, missing times are not invented');
  const result = await builder.build({now});
  assert.match(result.userPrompt, /有效用户对话/);
  assert.match(result.userPrompt, /有效角色答复/);
  assert.match(result.userPrompt, /可读的 R21 旧用户/);
  assert.match(result.userPrompt, /可读的 R21 旧角色/);
  assert.doesNotMatch(result.userPrompt, /禁止发送的旧历史|无明确归属的文本|私有群聊回执|私有群游戏回执|系统展示内容|线下非聊天记录|旧格式跨角色消息|旧格式跨账号消息|隐藏内容|跨角色内容|跨账号内容|失败消息|撤回消息|系统错误消息/);
  assert.equal(JSON.stringify(history), before, 'context read never edits historic storage');
});

test('createLifeCore 可直接注入浏览器风格 localStorage 和 PhoneStorage', () => {
  const store = memoryStorage();
  const PhoneStorage = {
    getCharacters: () => [{ id: 'r1', name: '小林' }],
    getWorldbooks: () => []
  };
  const core = createLifeCore({
    roleId: 'r1',
    accountId: 'MAO-A',
    storage: store,
    contextStorage: PhoneStorage
  });
  const state = core.initialize();
  assert.equal(state.identity.displayName, '小林');
  assert.match(core.storageKey, /ma\.MAO-A/);
});

test('commerce transitions update state once and fixed memory follows the role', async()=>{
  const {repository,events}=services();
  repository.initialize();
  for(const status of ['order_paid','preparing','delivering','delivered','refunded']){
    const input={sourceApp:'takeout',type:'takeout.'+status,title:status,data:{orderId:'one'}};
    await events.record({...input,sourceEventId:status+'1'});
    await events.record({...input,sourceEventId:status+'2'});
    assert.equal(repository.read().state.finance.lastOrderTransition.status,status.replace('order_',''));
  }
  assert.equal(repository.read().events.length,5);
  const builder=new LifeContextBuilder({roleId:'role-a',accountId:'a',storage:{getMemories:()=>[
    {status:'fixed',content:'keep',ownerAccountId:'a'},{status:'fixed',ownerAccountId:'b'},
    {status:'confirmed'},{status:'fixed',roleId:'other'}]}});
  assert.deepEqual(builder.readMemories('core').items.map(m=>m.content),['keep']);
});

test('increment batches survive reload, isolate roles and preserve financial state',async()=>{
  const {repository,events,time}=services();
  let calls=0;
  const create=()=>new LifeGenerationService({repository,eventService:events,clock:time.now,
    contextBuilder:new LifeContextBuilder({roleId:'role-a',role:{id:'role-a',name:'林'},repository}),
    requester:async({user})=>{
      calls++; assert.match(user,/林/); assert.match(user,/takeout/);
      return {summary:'晚餐',events:[{type:'life.activity',title:'饭后散步'}],
        statePatch:{current:{activity:'散步'},finance:{balance:999}}};
    }});
  const service=create();
  assert.equal((await service.generateIncrementIfDue()).reason,'no-new-events');
  const add=status=>events.record({type:'takeout.'+status,sourceApp:'takeout',data:{orderId:'o'},title:status});
  await Promise.all([add('order_paid'),add('delivered')]);
  await Promise.all([service.generateIncrementIfDue(),service.generateIncrementIfDue()]);
  assert.equal(calls,1);
  assert.equal(repository.read().events.find(e=>e.origin==='ai_generated').relatedEventIds.length,2);
  assert.equal(repository.read().state.current.activity,'散步');
  assert.notEqual(repository.read().state.finance.balance,999);
  await add('refunded');
  assert.equal((await create().generateIncrementIfDue()).reason,'cooldown');
  time.advance(1800001);
  await create().generateIncrementIfDue();
  time.advance(1800001);
  assert.equal((await create().generateIncrementIfDue()).reason,'no-new-events');
  assert.equal(calls,2);
  assert.equal(repository.read().events.filter(e=>e.origin==='ai_generated').length,2);
  assert.equal(repository.read().state.finance.lastOrderTransition.status,'refunded');
});

test('longer life history and dialogue stay in the addressed account and role',async()=>{
  const {dialogueBackground}=await import('../inspect-phone/life/life-memory.js');
  const storage=memoryStorage();
  const {repository,events,time}=services({storage});
  const contextBuilder=new LifeContextBuilder({roleId:'role-a',role:{id:'role-a',name:'林'},repository});
  const generation=new LifeGenerationService({repository,eventService:events,contextBuilder,clock:time.now});
  await generation.commitPlan({summary:'常去的书店',events:[{title:'散步'}]});
  assert.match((await contextBuilder.build()).userPrompt,/常去的书店/);
  const runtime={localStorage:storage,InspectPhoneAccountGuard:{state:()=>({mode:'authenticated',accountId:repository.accountId})}};
  assert.match(dialogueBackground('role-a',runtime),/常去的书店/);
  assert.equal(dialogueBackground('role-b',runtime),'');
  runtime.InspectPhoneAccountGuard.state=()=>({mode:'authenticated',accountId:'MAO-AAAAAAAAAAAA'});
  assert.equal(dialogueBackground('role-a',runtime),'');
});
test('increment refuses a changed session and retries the unconsumed source',async()=>{
  const {repository,events,time}=services();
  await events.record({type:'shopping.order_paid',sourceApp:'shopping',title:'paid',data:{orderId:'x'}});
  const before=repository.exportRaw();
  let active=true;
  const gen=new LifeGenerationService({repository,eventService:events,clock:time.now,
    contextBuilder:new LifeContextBuilder({roleId:'role-a',role:{id:'role-a'},repository}),
    assertScope:()=>{if(!active)throw new Error('revoked')},
    requester:async()=>{active=false;return {summary:'test',events:[{title:'reading'}]}}});
  await assert.rejects(gen.generateIncrementIfDue(),/revoked/);
  assert.equal(repository.exportRaw(),before);
  active=true;
  gen.requester=async()=>({summary:'test',events:[{title:'reading'}]});
  assert.equal((await gen.generateIncrementIfDue()).skipped,false);
});
test('reject mixed roots and stale concurrent mutations without overwriting newer data',async()=>{
  const {repository,events}=services();
  await events.record({type:'life.event',title:'first'});
  const stale=repository.read();
  await events.record({type:'life.event',title:'newer'});
  assert.throws(()=>repository.write(stale,stale),{code:'LIFE_WRITE_CONFLICT'});
  assert.equal(repository.read().events.length,2);
  stale.events[0].ownerAccountId='other';
  const raw=JSON.stringify(stale);
  repository.storage.setItem(repository.key,raw);
  assert.throws(()=>repository.read(),{code:'EVENT_SCOPE_MISMATCH'});
  assert.equal(repository.exportRaw(),raw);
});

test('显式今日生活生成并发只调用一次；许可撤销在提交前保留旧历史', async()=>{
  const {repository,events,state,time}=services();
  const contextBuilder=new LifeContextBuilder({roleId:'role-a',accountId:'MAO-TEST0000000001',role:{id:'role-a',name:'小林'},repository});
  let requests=0,active=true,release,started;
  const began=new Promise(r=>started=r);
  const pending=new Promise(r=>release=r);
  const generation=new LifeGenerationService({repository,eventService:events,stateService:state,contextBuilder,clock:time.now,requester:async()=>{requests++;started();await pending;return validPlan();}});
  const before=repository.exportRaw();
  const a=generation.generateDailyIfDue({isActive:()=>active}),b=generation.generateDailyIfDue({isActive:()=>active});
  await began;active=false;release();
  const results=await Promise.allSettled([a,b]);
  assert.equal(requests,1);assert.equal(results[0].status,'rejected');
  assert.ok(results[1].status==='rejected'||results[1].value?.skipped===true&&results[1].value?.reason==='inactive');
  assert.equal(repository.exportRaw(),before);
});

test('查手机旧投影只能保留仍在本人正式历史的内容；模型请求不扩展最近窗口',()=>{
  const base=Date.now()-10000, account='account-a',rid='role-a';
  const history=[
    {role:'assistant',text:'保留的旧句',time:base,roleId:rid,ownerAccountId:account},
    {role:'user',text:'另一个账号',time:base+1,ownerAccountId:'account-b'},
    {role:'user',text:'不同角色',time:base+2,roleId:'role-b'},
    {role:'user',text:'已经隐藏',time:base+3,hiddenInV21:true},
    {role:'user',text:'撤回原句',time:base+4,type:'recalled'},
    {role:'user',text:'最近一',time:base+5},{role:'assistant',text:'最近二',time:base+6}
  ];
  const builder=new LifeContextBuilder({roleId:rid,accountId:account,role:{id:rid},limits:{chatMessages:2},storage:{getChatHistory:()=>history}});
  const prior=history.slice(0,5).map(h=>({side:h.role==='assistant'?'me':'ai',text:h.text,time:h.time,origin:'real_chat_projection'}));
  prior.push({side:'me',text:'正式记录已删除',time:base-1,origin:'real_chat_projection'});
  assert.deepEqual(builder.readChat(prior).items.map(m=>m.text),['保留的旧句','最近一','最近二']);
  assert.deepEqual(builder.readChat().items.map(m=>m.text),['最近一','最近二']);
});
