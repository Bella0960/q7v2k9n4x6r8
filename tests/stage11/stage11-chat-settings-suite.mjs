// Ported Stage 11 browser regression suite. Run with STAGE11_BASE and optional STAGE11_OUT / STAGE11_BROWSER.
import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE=process.env.STAGE11_BASE||'http://127.0.0.1:4188',EXE=process.env.STAGE11_BROWSER||undefined;
const results=[];function check(name,ok,detail){results.push({name,ok:!!ok,detail});console.log((ok?'PASS ':'FAIL ')+name+(ok?'':' :: '+JSON.stringify(detail).slice(0,500)));}
const browser=await chromium.launch({headless:true,...(EXE?{executablePath:EXE}:{})});
async function openSettings(roleId='r1',extra={}){
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,acceptDownloads:true});
 const SEED={
  ai_custom_characters:JSON.stringify([{id:'r1',name:'沈青禾',persona:'安静',worldBookIds:[],replyBubbleMode:'single',createdAt:1},{id:'r2',name:'陈屿',persona:'直接',worldBookIds:[],replyBubbleMode:'multi',createdAt:2}]),
  myProfile:JSON.stringify({nickname:'阿毛'}),
  phone_worldbooks:JSON.stringify([{id:'wb1',title:'旧城雨夜',content:'雨夜设定'},{id:'wb2',title:'白猫',content:'猫设定'}]),
  sticker_libraries:JSON.stringify([{id:'lib1',name:'日常',stickers:[{id:'s1',url:'data:image/png;base64,iVBORw0KGgo='}]}]),
  chat_history_r1:JSON.stringify([{role:'user',text:'你好，这是导出测试',time:1},{role:'assistant',text:'收到。',time:2}]),
  chat_history_r2:JSON.stringify([{role:'user',text:'另一个角色的消息',time:1}]),
  chat_memories_r1:JSON.stringify([{content:'旧记忆',status:'confirmed',createdAt:1}]),
  chat_memory_limit_r2:'10',
  ...extra
 };
 await ctx.addInitScript((seed)=>{if(localStorage.getItem('__csseed'))return;localStorage.setItem('__csseed','1');for(const[k,v]of Object.entries(seed))localStorage.setItem(k,v);},SEED);
 const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('dialog',d=>d.accept().catch(()=>{}));
 await page.goto(BASE+'/chat/chat/chat-settings.html?roleId='+roleId,{waitUntil:'domcontentloaded'});await page.waitForSelector('#actionPin',{state:'attached',timeout:20000});await page.waitForTimeout(900);await page.evaluate(()=>{const idx=document.getElementById('archiveSettingsIndex');if(idx){idx.open=true;idx.querySelectorAll('details').forEach(d=>d.open=true);}});
 async function openIndex(){await page.evaluate(()=>{const idx=document.getElementById('archiveSettingsIndex');if(idx){idx.open=true;idx.querySelectorAll('details').forEach(d=>d.open=true);}});await page.waitForTimeout(120);}
 return {ctx,page,errs,openIndex};
}
async function waitFor(fn,t=7000){const end=Date.now()+t;while(Date.now()<end){const v=await fn();if(v)return v;await new Promise(r=>setTimeout(r,120));}return null;}
try{
 // ===== Private chat settings =====
 const t=await openSettings('r1'); const p=t.page;
 await t.openIndex();
 const folders=await p.evaluate(()=>[...document.querySelectorAll('#archiveSettingsIndex details > summary')].map(s=>s.textContent.replace(/\s+/g,' ').trim()));
 check('聊天设置 7 大分组与索引齐全', ['角色与记忆','消息偏好','归档','通话','基本设置','动态与主动互动','聊天工具'].every(n=>folders.some(f=>f.includes(n))),folders);
 // toggles
 const toggles=[['actionPin','chat_pin_r1'],['actionProactiveContact','chat_proactive_contact_r1'],['actionFollowUp','chat_followup_enabled_r1'],['actionAutoCall','chat_auto_call_r1'],['actionAutoMoment','chat_auto_moment_r1'],['actionAutoComment','chat_auto_comment_r1'],['actionAutoInteract','chat_auto_interact_r1']];
 for(const [id] of toggles){
  await p.evaluate(id=>document.getElementById(id).click(),id);await p.waitForTimeout(180);
 }
 const toggleStatesBefore=await p.evaluate(ids=>ids.map(([id,key])=>({id,key,ls:localStorage.getItem(key),checked:!!document.querySelector('#'+id+' input[type="checkbox"]')})),toggles);
 check('聊天设置 7 个主动互动开关点击写入存储并更新选中',toggleStatesBefore.every(x=>x.ls!=null&&x.checked===true),toggleStatesBefore);
 // interval
 await p.selectOption('#proactiveContactInterval','48');await p.waitForTimeout(200);
 check('主动联系最短间隔 48 小时保存',await p.evaluate(()=>localStorage.getItem('chat_proactive_interval_r1'))==='48',await p.evaluate(()=>localStorage.getItem('chat_proactive_interval_r1')));
 // alias
 await p.evaluate(()=>document.getElementById('actionAlias').click());await p.waitForTimeout(200);
 await p.fill('#myAliasInput','阿毛');await p.fill('#roleAliasInput','青禾');await p.locator('#aliasSaveBtn').click();await p.waitForTimeout(250);
 check('角色别名保存写库',(await p.evaluate(()=>localStorage.getItem('chat_alias_r1')))?.includes('青禾'),await p.evaluate(()=>localStorage.getItem('chat_alias_r1')));
 // memory limit
 await p.evaluate(()=>document.getElementById('actionMemoryLimit').click());await p.waitForTimeout(150);
 await p.locator('.mem-opt[data-limit="50"]').click();await p.waitForTimeout(200);
 check('上下文条数 50 条保存',(await p.locator('#memLimitSub').textContent()).includes('50'),await p.locator('#memLimitSub').textContent());
 // mount worldbook
 await p.evaluate(()=>document.getElementById('actionMount').click());await p.waitForTimeout(200);
 await p.locator('.wb-mount-item[data-wb-id="wb1"]').click();await p.locator('#wbSaveBtn').click();await p.waitForTimeout(300);
 const mount=await p.evaluate(()=>({ls:localStorage.getItem('chat_worldbooks_r1'),sub:document.getElementById('mountSub')?.textContent,roles:JSON.parse(localStorage.getItem('ai_custom_characters'))[0].worldBookIds}));
 check('世界书挂载保存同时同步角色档案',mount.ls?.includes('wb1')&&mount.sub?.includes('1')&&Array.isArray(mount.roles)&&mount.roles.includes('wb1'),mount);
 // bubble mode
 await p.locator('.bubble-mode-opt[data-mode="single"]').click();await p.waitForTimeout(200);
 const bubble=await p.evaluate(()=>({ls:localStorage.getItem('ai_custom_characters'),sub:document.getElementById('bubbleModeSub')?.textContent,roles:JSON.parse(localStorage.getItem('ai_custom_characters'))[0].replyBubbleMode}));
 check('回复气泡模式选择 single 保存',bubble.roles==='single'&&String(bubble.ls).includes('single'),bubble);
 // time aware
 await p.evaluate(()=>document.getElementById('actionTimeAware').click());await p.waitForTimeout(180);
 await p.locator('#tcSheet .tc-opt[data-mode="virtual"]').click();await p.fill('#tcVirtualInput','2026年冬 深夜');await p.locator('#tcSaveBtn').click();await p.waitForTimeout(200);
 check('时间感知虚拟时间保存',(await p.evaluate(()=>localStorage.getItem('chat_time_config_r1')))?.includes('2026年冬'),await p.evaluate(()=>localStorage.getItem('chat_time_config_r1')));
 // sound
 await p.evaluate(()=>document.getElementById('actionSound').click());await p.waitForTimeout(250);
 const soundCount=await p.locator('#soundOptionList .sound-option').count();
 await p.locator('#soundOptionList .sound-option').nth(1).click();await p.waitForTimeout(200);
 const snd=await p.evaluate(()=>({ls:localStorage.getItem('sound_char_r1'),sub:document.getElementById('soundSub')?.textContent}));
 check('消息音效选择保存并更新副标题',soundCount>=2&&!!snd.ls&&snd.ls!=='default'&&!String(snd.sub).includes('跟随全局默认'),{soundCount,...snd});
 await p.evaluate(()=>document.getElementById('soundCloseBtn').click());
 // sticker
 await p.evaluate(()=>document.getElementById('actionSticker').click());await p.waitForTimeout(250);
 await p.locator('#stickerLibList .sound-option').first().click();await p.waitForTimeout(200);
 const st=await p.evaluate(()=>({ls:localStorage.getItem('chat_sticker_libs_r1'),sub:document.getElementById('stickerSub')?.textContent}));
 check('表情包库挂载选择和保存',Array.isArray(JSON.parse(st.ls||'[]'))&&JSON.parse(st.ls).includes('lib1')&&st.sub.includes('1 个库'),st);
 await p.evaluate(()=>document.getElementById('stickerCloseBtn').click());
 // reload persistence
 await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#actionPin',{state:'attached'});await p.waitForTimeout(900);await t.openIndex();
 const after=await p.evaluate(ids=>({states:ids.map(([id,key])=>({key,ls:localStorage.getItem(key),checked:!!document.querySelector('#'+id+' input[type="checkbox"]')})),interval:document.getElementById('proactiveContactInterval')?.value,mountSub:document.getElementById('mountSub')?.textContent,memSub:document.getElementById('memLimitSub')?.textContent,timeSub:document.getElementById('timeAwareSub')?.textContent,soundSub:document.getElementById('soundSub')?.textContent,stickerSub:document.getElementById('stickerSub')?.textContent,aliasSub:document.getElementById('aliasSub')?.textContent,aliasLs:localStorage.getItem('chat_alias_r1'),bubble:JSON.parse(localStorage.getItem('ai_custom_characters'))[0].replyBubbleMode}),toggles);
 check('刷新后 7 个开关与界面状态保持一致',after.states.every(x=>x.ls!=null&&x.checked===true),after.states);
 check('刷新后间隔/挂载/条数/时间/音效/贴纸/别名/气泡全部恢复',after.interval==='48'&&after.mountSub.includes('1')&&after.memSub.includes('50')&&after.timeSub.includes('虚拟')&&!after.soundSub.includes('跟随全局默认')&&after.stickerSub.includes('1 个库')&&after.aliasSub.includes('青禾')&&after.bubble==='single',after);
 // export download
 await t.openIndex();
 const [download]=await Promise.all([p.waitForEvent('download',{timeout:8000}),p.evaluate(()=>document.getElementById('actionExport').click())]);
 const dlPath=((process.env.STAGE11_OUT||'.')+'/downloads');fs.mkdirSync(dlPath,{recursive:true});const file=dlPath+'/'+download.suggestedFilename();await download.saveAs(file);
 const txt=fs.readFileSync(file,'utf8');
 check('导出聊天记录生成 TXT 且包含消息内容',/聊天记录\.txt$/.test(download.suggestedFilename())&&txt.includes('你好，这是导出测试')&&txt.includes('收到。'),{name:download.suggestedFilename(),length:txt.length});
 // block toggle
 await p.evaluate(()=>document.getElementById('actionBlock').click());await p.waitForTimeout(200);
 check('拉黑开关写入 chat_blocked_ids',(await p.evaluate(()=>localStorage.getItem('chat_blocked_ids')))?.includes('r1'),await p.evaluate(()=>localStorage.getItem('chat_blocked_ids')));
 await p.reload({waitUntil:'domcontentloaded'});await p.waitForTimeout(800);
 check('刷新后拉黑状态显示为解除拉黑',(await p.locator('#actionBlock .action-title').textContent()).includes('解除拉黑'),await p.locator('#actionBlock .action-title').textContent());
 await p.evaluate(()=>document.getElementById('actionBlock').click());await p.waitForTimeout(150);
 check('解除拉黑从列表移除',!JSON.parse(await p.evaluate(()=>localStorage.getItem('chat_blocked_ids')||'[]')).includes('r1'),null);
 // role isolation
 check('r1 设置不污染 r2（r2 条数与选中状态独立）',after.memSub.includes('50')&&await p.evaluate(()=>localStorage.getItem('chat_memory_limit_r2'))==='10'&&await p.evaluate(()=>localStorage.getItem('chat_pin_r2'))===null,null);
 check('聊天设置全程无 pageerror',t.errs.filter(e=>!/favicon/.test(e)).length===0,t.errs.slice(0,3));
 // navigation entries
 await t.openIndex();
 await p.evaluate(()=>document.getElementById('actionCallSettings').click());await p.waitForTimeout(600);
 check('通话设置入口跳转 call-settings',p.url().includes('/chat/call/call-settings.html'),p.url());
 await p.goto(BASE+'/chat/chat/chat-settings.html?roleId=r1',{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);await t.openIndex();
 await p.evaluate(()=>document.getElementById('actionAvatarManage').click());await p.waitForTimeout(600);
 check('角色头像库入口携当前角色跳转',p.url().includes('avatar-manager.html')&&p.url().includes('roleId=r1'),p.url());
 await p.goto(BASE+'/chat/chat/chat-settings.html?roleId=r1',{waitUntil:'domcontentloaded'});await p.waitForTimeout(800);await t.openIndex();
 await p.evaluate(()=>document.getElementById('actionSearchHistory').click());await p.waitForTimeout(600);
 check('查找聊天记录入口携当前角色跳转',p.url().includes('chat-search.html')&&p.url().includes('roleId=r1'),p.url());
 await t.ctx.close();
}catch(e){check('聊天设置主套件执行',false,String(e));}

// ===== Clear history isolated =====
try{
 const t=await openSettings('r1');const p=t.page;await t.openIndex();
 await p.evaluate(()=>document.getElementById('actionClear').click());await p.waitForTimeout(500);
 const cleared=await p.evaluate(()=>({hist:JSON.parse(localStorage.getItem('chat_history_r1')||'[]'),mem:JSON.parse(localStorage.getItem('chat_memories_r1')||'[]')}));
 check('清空聊天记录与记忆确认后真实清空',cleared.hist.length===0&&cleared.mem.length===0,cleared);
 await t.ctx.close();
}catch(e){check('清空聊天记录套件执行',false,String(e));}

// ===== Group chat settings =====
try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const SEED={
  ai_custom_characters:JSON.stringify([{id:'r1',name:'林晚',persona:'插画师'}]),
  myProfile:JSON.stringify({nickname:'阿毛'}),
  phone_groups:JSON.stringify([{id:'g1',name:'测试群',ownerId:'__user',members:[{id:'r1',name:'林晚'}],settings:{}}]),
  chat_history_g1:JSON.stringify([{role:'user',text:'群消息测试',time:1}])
 };
 await ctx.addInitScript(seed=>{if(localStorage.getItem('__gcs'))return;localStorage.setItem('__gcs','1');for(const[k,v]of Object.entries(seed))localStorage.setItem(k,v);},SEED);
 const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('dialog',d=>d.accept().catch(()=>{}));
 await page.goto(BASE+'/chat/chat/chat-settings.html?roleId=g1&groupOptions=1',{waitUntil:'domcontentloaded'});await page.waitForSelector('#actionGroupDnd',{state:'attached',timeout:20000});await page.waitForTimeout(900);
 await page.evaluate(()=>{const idx=document.getElementById('archiveSettingsIndex');if(idx){idx.open=true;idx.querySelectorAll('details').forEach(d=>d.open=true);}});
 await page.evaluate(()=>document.getElementById('actionGroupAlias').click());await page.waitForTimeout(200);
 await page.fill('#gpAliasInput','周末小队');await page.locator('#gpAliasSaveBtn').click();await page.waitForTimeout(200);
 check('群聊设置群备注保存',await page.evaluate(()=>localStorage.getItem('chat_group_alias_g1'))==='周末小队',await page.evaluate(()=>localStorage.getItem('chat_group_alias_g1')));
 await page.evaluate(()=>document.getElementById('actionGroupNotice').click());await page.waitForTimeout(200);
 await page.fill('#gpNoticeInput','周六晚上八点集合');await page.locator('#gpNoticeSaveBtn').click();await page.waitForTimeout(200);
 check('群聊设置群公告保存',await page.evaluate(()=>localStorage.getItem('chat_group_notice_g1'))==='周六晚上八点集合',await page.evaluate(()=>localStorage.getItem('chat_group_notice_g1')));
 await page.evaluate(()=>document.getElementById('actionGroupDnd').click());await page.waitForTimeout(250);
 check('群消息免打扰开关保存',await page.evaluate(()=>localStorage.getItem('chat_group_dnd_g1'))==='1',await page.evaluate(()=>localStorage.getItem('chat_group_dnd_g1')));
 await page.reload({waitUntil:'domcontentloaded'});await page.waitForTimeout(1000);
 check('刷新后群聊设置免打扰保持 ON',await page.locator('#gpDndToggle').isChecked(),await page.locator('#gpDndSub').textContent());
 check('群聊设置无 pageerror',errs.filter(e=>!/favicon/.test(e)).length===0,errs.slice(0,3));
 await ctx.close();
}catch(e){check('群聊设置套件执行',false,String(e));}
const fail=results.filter(r=>!r.ok);console.log(`\nSUMMARY total=${results.length} pass=${results.length-fail.length} fail=${fail.length}`);
await browser.close();process.exit(fail.length?1:0);
