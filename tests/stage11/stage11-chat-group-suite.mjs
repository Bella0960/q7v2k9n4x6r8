// Ported Stage 11 browser regression suite. Run with STAGE11_BASE and optional STAGE11_OUT / STAGE11_BROWSER.
import { chromium } from 'playwright';
const BASE=process.env.STAGE11_BASE||'http://127.0.0.1:4188';
const EXE=process.env.STAGE11_BROWSER||undefined;
const ROLES=[
 {id:'r1',name:'林晚',persona:'自由插画师，温柔但嘴硬，养了一只白猫叫团子。',tone:'自然简短',replyBubbleMode:'single',createdAt:1},
 {id:'r2',name:'陈屿',persona:'船舶维修师，说话直接，一年回来两次。',tone:'直爽',replyBubbleMode:'single',createdAt:2}
];
const BOOKS=[
 {id:'gbook',title:'群共享',content:'群里每周三聚餐。'},
 {id:'wb1',title:'白猫',content:'林晚养了一只白猫叫团子。'},
 {id:'wb2',title:'船坞',content:'陈屿只在船坞工作。'}
];
const results=[];
function check(name,ok,detail){results.push({name,ok:!!ok,detail});console.log((ok?'PASS ':'FAIL ')+name+(ok?'':' :: '+JSON.stringify(detail).slice(0,500)));}
const sseFor=t=>(String(t).match(/[\s\S]{1,4}/g)||['']).map(x=>'data: '+JSON.stringify({choices:[{delta:{content:x}}]})+'\n\n').join('')+'data: [DONE]\n\n';
async function openGroup(browser,{id='g1',settings={autoTalkEnabled:false},history=[],extraSeed={}}={}){
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const group={id:'g1',name:'测试群',ownerId:'__user',members:[{id:'r1',name:'林晚'},{id:'r2',name:'陈屿'}],settings};
 const SEED={
  ai_custom_characters:JSON.stringify(ROLES), myProfile:JSON.stringify({nickname:'阿毛'}),
  phone_worldbooks:JSON.stringify(BOOKS), chat_worldbooks_g1:JSON.stringify(['gbook']), chat_worldbooks_r1:JSON.stringify(['wb1']), chat_worldbooks_r2:JSON.stringify(['wb2']),
  api_settings:JSON.stringify({apiKey:'sk-test-key',baseUrl:'https://mock-maomao.test/v1',model:'mock-model'}),
  phone_groups:JSON.stringify([group]), chat_history_g1:JSON.stringify(history), chat_history_r1:'[]', chat_history_r2:'[]',
  chat_memories_g1:JSON.stringify([{source:'group_manual',status:'confirmed',content:'群聊上周三一起聚餐了',createdAt:1}]),
  ...extraSeed
 };
 await ctx.addInitScript((seed)=>{if(localStorage.getItem('__stage11_group_'+location.pathname)==='1')return;localStorage.setItem('__stage11_group_'+location.pathname,'1');for(const [k,v] of Object.entries(seed))localStorage.setItem(k,v);},SEED);
 const page=await ctx.newPage(); const errors=[];
 page.on('pageerror',e=>errors.push(e.message)); page.on('console',m=>{if(m.type()==='error')errors.push('console:'+m.text().slice(0,120));}); page.on('dialog',d=>d.accept().catch(()=>{}));
 const ctl={reply:'群里好热闹。',requests:[]};
 await page.route('https://mock-maomao.test/**',async route=>{
  const req=route.request(); if(req.method()==='OPTIONS') return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST, OPTIONS'}});
  let payload={};try{payload=req.postDataJSON()||{};}catch(e){}
  ctl.requests.push(payload);
  if(payload.stream===false) return route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'application/json'},body:JSON.stringify({choices:[{message:{content:'译文'}}]})});
  return route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'text/event-stream'},body:sseFor(ctl.reply)});
 });
 await page.goto(BASE+'/chat/chat/chat-detail.html?id='+id,{waitUntil:'domcontentloaded'}); await page.waitForSelector('#chat-input',{timeout:20000}); await page.waitForTimeout(1500);
 const hist=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)||'[]'),'chat_history_'+id);
 return {ctx,page,ctl,errors,hist,group};
}
async function waitFor(fn,timeout=9000){const end=Date.now()+timeout;while(Date.now()<end){const v=await fn();if(v)return v;await new Promise(r=>setTimeout(r,150));}return null;}
async function clickMatrix(p,key){await p.locator('#plus-action-btn').click();await p.waitForTimeout(400);const det=p.locator('#archiveV19Matrix details');if(await det.count()){await det.evaluate(d=>{d.open=true;});await p.waitForTimeout(150);}const btn=p.locator(`#archiveV19Matrix [data-archive-action="${key}"]`);if(await btn.count()){await btn.scrollIntoViewIfNeeded();await btn.click();await p.waitForTimeout(300);}else{await p.locator(`[data-feat="${key}"]`).click();await p.waitForTimeout(250);}}
const browser=await chromium.launch({headless:true,...(EXE?{executablePath:EXE}:{})});

// ---------- 1. @提及 + 群上下文隔离 ----------
try{
 const t=await openGroup(browser,{history:[]});
 await t.page.fill('#chat-input','@林晚 今晚画什么？'); await t.page.locator('.send-pair-send').click();
 const replied=await waitFor(async()=> (await t.hist()).some(m=>m.role==='assistant'||m.role==='received'),8000);
 const h=await t.hist();
 const req=JSON.stringify(t.ctl.requests[0]||{});
 check('群聊 @提及 真实发送并收到成员回复',!!replied && h.some(m=>m.role==='user'&&m.text.includes('@林晚')) && h.some(m=>m.role==='assistant'||m.role==='received'),h);
 check('@林晚 请求包含林晚人设和其私设世界书',req.includes('自由插画师') && req.includes('白猫叫团子'),req.slice(0,300));
 check('@林晚 请求不串入陈屿私设',!req.includes('只在船坞工作'),null);
 check('群共享世界书进入群聊请求',req.includes('每周三聚餐'),null);
 check('群聊基础发送无 pageerror',t.errors.filter(e=>!/favicon/.test(e)).length===0,t.errors.slice(0,3));
 await t.ctx.close();
}catch(e){check('群聊 @提及套件执行',false,String(e));}

// ---------- 2. 自动聊天（群自主接话） ----------
try{
 const t=await openGroup(browser,{settings:{autoTalkEnabled:true,autoTalkRounds:1},history:[]});
 await t.page.fill('#chat-input','大家晚上好'); await t.page.locator('.send-pair-send').click();
 const got=await waitFor(()=>t.ctl.requests.length>=2,14000);
 await waitFor(async()=>{const hh=await t.hist();return hh.filter(m=>m.role==='assistant'||m.role==='received').length>=2;},8000);
 const h=await t.hist();
 check('开启群自主接话后首轮触发自动聊天追加请求',!!got && t.ctl.requests.length>=2,{count:t.ctl.requests.length});
 check('自动接话请求带自主接话回合标记',JSON.stringify(t.ctl.requests[1]||{}).includes('自主接话回合'),JSON.stringify(t.ctl.requests[1]||{}).slice(-300));
 check('自动聊天回复落库且不重复用户消息',h.filter(m=>m.role==='user').length===1 && h.filter(m=>m.role==='assistant'||m.role==='received').length>=2,h.map(m=>m.role+':'+(m.text||'').slice(0,12)));
 await t.ctx.close();
}catch(e){check('自动聊天套件执行',false,String(e));}

// ---------- 3. 群投票 / 接龙 ----------
try{
 const t=await openGroup(browser,{history:[]});
 const p=t.page;
 await p.locator('#plus-action-btn').click(); await p.waitForTimeout(400);
 const det=p.locator('#archiveV19Matrix details'); await det.evaluate(d=>{d.open=true;}); await p.waitForTimeout(150);
 const matrixPoll=p.locator('#archiveV19Matrix [data-archive-action="group-poll"]');
 check('V19 群组工具入口在 MORE 矩阵可用',await matrixPoll.isVisible() && !(await matrixPoll.isDisabled()),await matrixPoll.evaluate(e=>({v:!!e.offsetParent,d:e.disabled})));
 await matrixPoll.scrollIntoViewIfNeeded(); await matrixPoll.click(); await p.waitForTimeout(350);
 check('群投票弹窗打开',await p.locator('#groupComposerOverlay.active').count()>0);
 await p.fill('#groupComposerQuestion','周末去哪儿'); await p.fill('#groupComposerOptions','公园\n书店\n咖啡馆'); await p.locator('#groupComposerSubmit').click(); await p.waitForTimeout(700);
 let h=await t.hist(); let poll=h.find(m=>m.type==='group_poll');
 check('群投票写入历史记录',!!poll && poll.poll.question==='周末去哪儿' && poll.poll.options.length===3,poll);
 const voteBtn=p.locator('[data-poll-mid][data-poll-option="1"]').first();
 await voteBtn.scrollIntoViewIfNeeded(); await voteBtn.click(); await p.waitForTimeout(500);
 h=await t.hist(); poll=h.find(m=>m.type==='group_poll');
 check('群投票选择后写回 votes',poll && poll.poll.votes && poll.poll.votes.__user===1,poll&&poll.poll.votes);
 const closePoll=p.locator('[data-poll-close]').first(); await closePoll.scrollIntoViewIfNeeded(); await closePoll.click(); await p.waitForTimeout(500);
 h=await t.hist(); poll=h.find(m=>m.type==='group_poll');
 check('结束投票保存 closed 状态',!!(poll&&poll.poll.closed),poll&&poll.poll.closed);
 // chain
 await clickMatrix(p,'group-chain'); await p.waitForTimeout(250);
 await p.fill('#groupComposerQuestion','今天最想做的事'); await p.fill('#groupComposerEntry','去公园散步'); await p.locator('#groupComposerSubmit').click(); await p.waitForTimeout(700);
 h=await t.hist(); let chain=h.find(m=>m.type==='group_chain');
 check('群接龙发起并保存首条内容',!!chain && chain.chain.title==='今天最想做的事' && chain.chain.entries.length===1,chain);
 const join=p.locator('[data-chain-join]').first(); await join.scrollIntoViewIfNeeded(); await join.click(); await p.waitForTimeout(250);
 await p.fill('#groupComposerEntry','听一场雨'); await p.locator('#groupComposerSubmit').click(); await p.waitForTimeout(400);
 // user already joined with first entry -> should show already participated (fresh initiator counts as __user)
 await p.locator('#groupComposerCancel').click(); await p.waitForTimeout(200);
 h=await t.hist(); chain=h.find(m=>m.type==='group_chain');
 check('发起人已参与时再次参与被拒绝',chain && chain.chain.entries.length===1,chain&&chain.chain.entries);
 // create another chain with empty first entry so joining adds one
 await clickMatrix(p,'group-chain'); await p.waitForTimeout(250);
 await p.fill('#groupComposerQuestion','周末歌单'); await p.fill('#groupComposerEntry',''); await p.locator('#groupComposerSubmit').click(); await p.waitForTimeout(700);
 h=await t.hist(); chain=h.filter(m=>m.type==='group_chain').slice(-1)[0];
 check('空首条发起接龙成功',!!chain && chain.chain.entries.length===0,chain);
 const join2=p.locator(`[data-chain-join="${chain.mid}"]`).first(); await join2.scrollIntoViewIfNeeded(); await join2.click(); await p.waitForTimeout(250);
 await p.fill('#groupComposerEntry','一首慢歌'); await p.locator('#groupComposerSubmit').click(); await p.waitForTimeout(500);
 h=await t.hist(); chain=h.filter(m=>m.type==='group_chain').slice(-1)[0];
 check('参与接龙追加用户条目并落库',chain && chain.chain.entries.length===1 && chain.chain.entries[0].text==='一首慢歌',chain&&chain.chain.entries);
 const closeChain=p.locator(`[data-chain-close="${chain.mid}"]`).first(); await closeChain.scrollIntoViewIfNeeded(); await closeChain.click(); await p.waitForTimeout(500);
 h=await t.hist(); chain=h.filter(m=>m.type==='group_chain').slice(-1)[0];
 check('结束接龙保存 closed 状态',!!(chain&&chain.chain.closed),chain&&chain.chain.closed);
 check('群投票/接龙无 pageerror',t.errors.filter(e=>!/favicon/.test(e)).length===0,t.errors.slice(0,3));
 await t.ctx.close();
}catch(e){check('群投票/接龙套件执行',false,String(e));}

// ---------- 4. 群通话 ----------
try{
 const t=await openGroup(browser,{history:[]});
 const p=t.page;
 await clickMatrix(p,'group-call'); await p.waitForTimeout(400);
 const layer=p.locator('.maomao-call-layer');
 check('群通话浮层启动并列出成员',await layer.count()>0 && (await p.locator('[data-group-count]').textContent().catch(()=>'' )).includes('2'),await p.locator('[data-group-count]').textContent().catch(()=>''));
 await p.waitForTimeout(1700);
 const state=await p.locator('[data-call-state]').textContent().catch(()=>'');
 const layerText=await layer.innerText().catch(()=>'');
 check('群通话接通并显示群成员视图',/已连接|通话中|connected/i.test(layerText) || /已连接/.test(state),{state,layerText:layerText.slice(0,120)});
 await p.locator('.maomao-call-layer [data-call-action="end"]').click();
 await p.waitForTimeout(1800);
 const h=await p.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_g1')||'[]'));
 const call=h.find(m=>m.type==='call');
 check('结束群通话写入通话记录并返回聊天',!!call && call.call && call.call.participants && call.call.participants.length===2,call);
 await t.ctx.close();
}catch(e){check('群通话套件执行',false,String(e));}

// ---------- 5. 群成员管理（group-play） ----------
try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const group={id:'g1',name:'测试群',ownerId:'__user',members:[{id:'r1',name:'林晚',nickname:'',muted:false,isAdmin:false},{id:'r2',name:'陈屿',nickname:'',muted:false,isAdmin:false}],settings:{}};
 const SEED={ai_custom_characters:JSON.stringify(ROLES),myProfile:JSON.stringify({nickname:'阿毛'}),phone_worldbooks:JSON.stringify(BOOKS),phone_groups:JSON.stringify([group]),chat_history_g1:'[]'};
 await ctx.addInitScript((seed)=>{if(localStorage.getItem('__stage11_gp')==='1')return;localStorage.setItem('__stage11_gp','1');for(const [k,v] of Object.entries(seed))localStorage.setItem(k,v);},SEED);
 const page=await ctx.newPage(); page.on('dialog',d=>d.accept().catch(()=>{})); const errs=[];page.on('pageerror',e=>errs.push(e.message));
 await page.goto(BASE+'/chat/chat/group-play.html?id=g1&category=members',{waitUntil:'domcontentloaded'}); await page.waitForTimeout(1500);
 check('成员资料分类直达后列出成员',await page.locator('#membersList .member').count()===2 && (await page.locator('#memberCount').textContent()).includes('2'),await page.locator('#memberCount').textContent());
 await page.locator('[data-toggle-member="r1"]').click(); await page.waitForTimeout(200);
 const nick=page.locator('#membersList [data-member-id="r1"] [data-member-field="nickname"]');
 await nick.fill('晚晚'); await nick.dispatchEvent('change'); await page.waitForTimeout(400);
 let stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('phone_groups'))[0]);
 check('修改群昵称保存到 phone_groups',stored.members.find(m=>m.id==='r1').nickname==='晚晚',stored.members);
 await page.reload({waitUntil:'domcontentloaded'}); await page.waitForTimeout(1100);
 check('刷新后群昵称仍恢复',await page.evaluate(()=>JSON.parse(localStorage.getItem('phone_groups'))[0].members.find(m=>m.id==='r1').nickname)==='晚晚',null);
 // 管理弹层：禁言、管理员
 await page.goto(BASE+'/chat/chat/group-play.html?id=g1',{waitUntil:'domcontentloaded'}); await page.waitForTimeout(1400);
 await page.locator('#groupCategoryHome [data-group-action="manage"]').first().click(); await page.waitForTimeout(350);
 check('群成员管理视图打开并列出成员',await page.locator('#groupCategoryHome .group-dialog-members [data-group-action="mute"]').count()>=1,await page.locator('#groupCategoryHome').innerText());
 const muteBtn=page.locator('#groupCategoryHome [data-group-action="mute"][data-target="r2"]');
 await muteBtn.click(); await page.waitForTimeout(500);
 stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('phone_groups'))[0]);
 check('管理视图禁言成员保存到 phone_groups',stored.members.find(m=>m.id==='r2').muted===true,stored.members);
 const unmuteBtn=page.locator('#groupCategoryHome [data-group-action="unmute"][data-target="r2"]');
 check('禁言后管理视图刷新为解除禁言状态',await unmuteBtn.count()>0);
 await unmuteBtn.click(); await page.waitForTimeout(400);
 stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('phone_groups'))[0]);
 check('解除禁言保存到 phone_groups',stored.members.find(m=>m.id==='r2').muted===false,stored.members);
 const promoteBtn=page.locator('#groupCategoryHome [data-group-action="promote"][data-target="r1"]');
 if(await promoteBtn.count()){await promoteBtn.click();await page.waitForTimeout(350);stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('phone_groups'))[0]);check('设为管理员保存到 phone_groups',stored.members.find(m=>m.id==='r1').isAdmin===true,stored.members);}
 // 移除成员（返回成员资料分类移除）
 await page.goto(BASE+'/chat/chat/group-play.html?id=g1&category=members',{waitUntil:'domcontentloaded'}); await page.waitForTimeout(1400);
 const remove=page.locator('#membersList [data-member-id="r2"] [data-remove-member="r2"]');
 await remove.scrollIntoViewIfNeeded(); await remove.click(); await page.waitForTimeout(500);
 stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('phone_groups'))[0]);
 check('移出群成员后成员列表更新且聊天记录保留',stored.members.length===1 && stored.members[0].id==='r1' && await page.evaluate(()=>localStorage.getItem('chat_history_g1'))==='[]',stored.members);
 check('群成员管理无 pageerror',errs.length===0,errs.slice(0,3));
 await ctx.close();
}catch(e){check('群成员管理套件执行',false,String(e));}

const fail=results.filter(r=>!r.ok);
console.log(`\nSUMMARY total=${results.length} pass=${results.length-fail.length} fail=${fail.length}`);
await browser.close();
process.exit(fail.length?1:0);
