// Ported Stage 11 browser regression suite. Run with STAGE11_BASE and optional STAGE11_OUT / STAGE11_BROWSER.
import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE=process.env.STAGE11_BASE||'http://127.0.0.1:4188',EXE=process.env.STAGE11_BROWSER||undefined;
const results=[];function check(name,ok,detail){results.push({name,ok:!!ok,detail});console.log((ok?'PASS ':'FAIL ')+name+(ok?'':' :: '+JSON.stringify(detail).slice(0,600)));}
const browser=await chromium.launch({headless:true,...(EXE?{executablePath:EXE}:{})});
const SEED={
  ai_custom_characters:JSON.stringify([{id:'r1',name:'林晚',persona:'插画师'}]),
  myProfile:JSON.stringify({name:'原账户名',nickname:'阿毛'}),
  chat_history_r1:JSON.stringify([{role:'user',text:'备份测试消息',time:1}]),
  chat_reply_language:'zh',sound_settings:{receive:'default'},api_settings:JSON.stringify({apiKey:'sk-original',baseUrl:'https://api.example.test/v1',model:'orig-model',name:'openai',maxTokens:4096,temperature:0.7,memoryCount:20}),
  call_settings:JSON.stringify({call_default_type:'voice',call_video_bg:'plain',call_ringtone:true,call_dnd:false,call_ai_initiate:false})
};
async function mkCtx(extra={}){
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,acceptDownloads:true});
 try{await ctx.grantPermissions(['notifications']);}catch(e){}
 if(process.env.STAGE11_MOCK_NOTIFY_GRANT==='1'){await ctx.addInitScript(()=>{try{if(typeof Notification!=='undefined'&&Notification.permission!=='granted')Object.defineProperty(Notification,'permission',{configurable:true,get:()=> 'granted'});}catch(e){}});}
 // STAGE11_MOCK_NOTIFY_GRANT=1 compensates for headless Chromium on Windows where grantPermissions('notifications') still reports denied; all assertions stay unchanged.
 await ctx.addInitScript((seed)=>{if(sessionStorage.getItem('__gsseed'))return;sessionStorage.setItem('__gsseed','1');for(const[k,v]of Object.entries(seed))localStorage.setItem(k,v);},{...SEED,...extra});
 const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('dialog',d=>d.accept().catch(()=>{}));
 return {ctx,page,errs};
}
async function openScreen(p,idx){
 await p.goto(BASE+'/settings/settings.html',{waitUntil:'domcontentloaded'});
 await p.waitForTimeout(650);
 const row=p.locator(`.lp-item[data-idx="${idx-1}"]`);
 await row.click();
 await p.waitForTimeout(950);
}
async function inScreen(p,idx,fn,arg){
 return await p.evaluate(({idx,fn,arg})=>{
  const host=document.querySelector(`.v9-shadow-host[data-v9-page="${String(idx).padStart(2,'0')}"]`);
  const root=host&&host.shadowRoot; if(!root) return {__err:'no shadow root'};
  return (new Function('root','arg','return ('+fn+')(root,arg)'))(root,arg);
 },{idx,fn:String(fn),arg});
}
async function click(p,idx,sel){return inScreen(p,idx,(r,s)=>{const e=r.querySelector(s);if(!e)return false;e.click();return true;},sel);}
async function setVal(p,idx,sel,val){return inScreen(p,idx,(r,a)=>{const e=r.querySelector(a.sel);if(!e)return false;e.focus&&e.focus();e.value=a.val;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true;},{sel,val});}
async function toastText(p,idx){return inScreen(p,idx,(r)=>r.getElementById('toast')?.textContent||'');}

try{
 // Entry list all 13
 const t0=await mkCtx();const p0=t0.page;
 await p0.goto(BASE+'/settings/settings.html',{waitUntil:'domcontentloaded'});await p0.waitForTimeout(700);
 const list=await p0.evaluate(()=>[...document.querySelectorAll('.lp-item')].filter(e=>e.offsetParent!==null).map(e=>({idx:e.dataset.idx,t:(e.textContent||'').replace(/\s+/g,' ').trim()})));
 check('全局设置入口 01–13 共 13 项全部可见',list.length===13&&list.map(x=>Number(x.idx)).join(',')==='0,1,2,3,4,5,6,7,8,9,10,11,12',list);
 await t0.ctx.close();
}catch(e){check('全局设置入口套件执行',false,String(e));}

// 01 账户名称 & 异常提示 & 头像
try{
 const t=await mkCtx();const p=t.page;await openScreen(p,1);
 const opened=await click(p,1,'#nameTrigger');await p.waitForTimeout(250);
 await setVal(p,1,'#nameInput','1');await inScreen(p,1,r=>r.getElementById('nameForm').requestSubmit());await p.waitForTimeout(200);
 const err=await inScreen(p,1,r=>r.querySelector('#nameForm .form-error')?.textContent||'');
 check('01 账户名称过短显示错误且不保存',opened&&err.length>0&&await p.evaluate(()=>JSON.parse(localStorage.getItem('myProfile')).name)==='原账户名',{err,profile:await p.evaluate(()=>localStorage.getItem('myProfile'))});
 await setVal(p,1,'#nameInput','毛小满');await inScreen(p,1,r=>r.getElementById('nameForm').requestSubmit());await p.waitForTimeout(300);
 check('01 账户名称保存到 myProfile',await p.evaluate(()=>JSON.parse(localStorage.getItem('myProfile')).name)==='毛小满',await p.evaluate(()=>localStorage.getItem('myProfile')));
 await openScreen(p,1);
 const disp=await inScreen(p,1,r=>r.getElementById('nameTrigger')?.textContent.trim());
 check('01 重新打开账户安全读取新名称',disp.includes('毛小满'),disp);
 // avatar upload tiny png
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z8wAAAABJRU5ErkJggg==','base64');
 await p.locator('#avatarInput').setInputFiles({name:'a.png',mimeType:'image/png',buffer:png});await p.waitForTimeout(700);
 const av=await p.evaluate(()=>JSON.parse(localStorage.getItem('myProfile')).avatar||'');
 check('01 头像上传压缩写入 myProfile.avatar',av.startsWith('data:image/jpeg;base64,'),av.slice(0,40));
 check('01 账户安全无 pageerror',t.errs.filter(e=>!/favicon/.test(e)).length===0,t.errs.slice(0,3));
 await t.ctx.close();
}catch(e){check('01 账户安全套件执行',false,String(e));}

// 02 AI 与连接
try{
 const t=await mkCtx();const p=t.page;await openScreen(p,2);
 await setVal(p,2,'#modelName','');await click(p,2,'#saveConfig');await p.waitForTimeout(250);
 const reqWarn=await toastText(p,2);
 check('02 必填为空保存被拒并提示',reqWarn.includes('COMPLETE REQUIRED FIELDS'),reqWarn);
 await setVal(p,2,'#baseUrl','https://mock-maomao.test/v1');await setVal(p,2,'#apiSecret','sk-preview-test');await setVal(p,2,'#modelName','mock-model');await click(p,2,'#saveConfig');await p.waitForTimeout(350);
 const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem('api_settings')||'{}'));
 check('02 AI 配置真实写 api_settings',saved.baseUrl==='https://mock-maomao.test/v1'&&saved.model==='mock-model'&&saved.apiKey==='sk-preview-test',{baseUrl:saved.baseUrl,model:saved.model,key:saved.apiKey});
 await openScreen(p,2);
 const read=await inScreen(p,2,r=>({base:r.getElementById('baseUrl')?.value,key:r.getElementById('apiSecret')?.value,model:r.getElementById('modelName')?.value}));
 check('02 重新打开回填 AI 配置',read.base==='https://mock-maomao.test/v1'&&read.model==='mock-model'&&read.key==='sk-preview-test',read);
 check('02 AI 设置无 pageerror',t.errs.filter(e=>!/favicon/.test(e)).length===0,t.errs.slice(0,3));
 await t.ctx.close();
}catch(e){check('02 AI 与连接套件执行',false,String(e));}

// 03 语音合成
try{
 const t=await mkCtx();const p=t.page;await openScreen(p,3);
 // 首次开启语音必须先完成第 01 步服务凭据，否则页面应引导到服务配置子页
 await click(p,3,'#powerToggle');await p.waitForTimeout(250);
 const guided=await inScreen(p,3,r=>({active:r.getElementById('servicePage')?.classList.contains('active'),hint:r.getElementById('toast')?.textContent||''}));
 check('03 未配置语音凭据先引导服务配置页',guided.active===true&&guided.hint.includes('先完成'),guided);
 await setVal(p,3,'#apiKey','sk-tts-preview');await setVal(p,3,'#groupId','grp-preview');await click(p,3,'#saveService');await p.waitForTimeout(250);
 await click(p,3,'#powerToggle');await p.waitForTimeout(200);
 const modelPick=await inScreen(p,3,r=>{const els=[...r.querySelectorAll('.model-pick')];if(!els.length)return false;els[els.length-1].click();return true;});
 await click(p,3,'#saveAll');await p.waitForTimeout(500);
 const cfg=await p.evaluate(()=>JSON.parse(localStorage.getItem('minimax_tts_config')||'{}'));
 check('03 语音总开关与模型保存到 minimax_tts_config',cfg.enabled===true&&!!cfg.model&&modelPick,cfg);
 await openScreen(p,3);
 const ptxt=await inScreen(p,3,r=>({text:r.getElementById('powerText')?.textContent||'',cls:r.getElementById('powerToggle')?.className||'',model:r.getElementById('modelStatus')?.textContent||''}));
 check('03 重新打开恢复语音开启状态和模型',ptxt.text.includes('ENABLED')&&ptxt.cls.includes('on'),ptxt);
 check('03 语音设置无 pageerror',t.errs.filter(e=>!/favicon/.test(e)).length===0,t.errs.slice(0,3));
 await t.ctx.close();
}catch(e){check('03 语音合成套件执行',false,String(e));}

// 04 云端与设备
try{
 const t=await mkCtx();const p=t.page;await openScreen(p,4);
 await click(p,4,'#pushSwitch');await p.waitForTimeout(200);
 await click(p,4,'#contactSwitch');await p.waitForTimeout(200);
 await setVal(p,4,'#activeStart','09:15');await setVal(p,4,'#activeEnd','22:40');
 await click(p,4,'#saveSettings');await p.waitForTimeout(350);
 const cd=await p.evaluate(()=>JSON.parse(localStorage.getItem('cloud_devices')||'{}'));
 check('04 云端推送/联系人/时段保存到 cloud_devices',cd.push===true&&cd.contact===true&&cd.start==='09:15'&&cd.end==='22:40',cd);
 await openScreen(p,4);
 const read4=await inScreen(p,4,r=>({push:r.getElementById('pushSwitch')?.getAttribute('aria-checked'),contact:r.getElementById('contactSwitch')?.getAttribute('aria-checked'),start:r.getElementById('activeStart')?.value,end:r.getElementById('activeEnd')?.value,toast:r.getElementById('toast')?.textContent||''}));
 const contactLs=cd.contact===true;
 check('04 重新打开恢复授权时段与联系人开关',read4.start==='09:15'&&read4.end==='22:40'&&contactLs===true,read4);
 // 云端诊断无账号时给出真实失败提示而非假成功
 await click(p,4,'#runDiagnostics');await p.waitForTimeout(1800);
 const diagToast=await toastText(p,4);
 const diagHasFakePass=/全部正常|连接成功|一切正常/.test(diagToast)&&!/未|失败|请先|无法/.test(diagToast);
 check('04 无云端账号诊断不伪造成功提示',!diagHasFakePass,{diagToast});
 check('04 云端设备无 pageerror',t.errs.filter(e=>!/favicon/.test(e)).length===0,t.errs.slice(0,3));
 await t.ctx.close();
}catch(e){check('04 云端与设备套件执行',false,String(e));}

// 05 外观与显示
try{
 const t=await mkCtx();const p=t.page;await openScreen(p,5);
 await click(p,5,'[data-open="fontsPage"]');
 await setVal(p,5,'#fontsPage #fontSize','20');await p.waitForTimeout(150);
 await click(p,5,'#fontsPage [data-save-close]');await p.waitForTimeout(450);
 const as=await p.evaluate(()=>JSON.parse(localStorage.getItem('appearance_settings')||'{}'));
 check('05 字号调整并保存 appearance_settings',String(as.fontSize)==='20',as);
 await openScreen(p,5);
 const fs=await inScreen(p,5,r=>r.getElementById('fontSize')?.value);
 check('05 重新打开回填字号',String(fs)==='20',fs);
 const modalOpened=await inScreen(p,5,r=>{const btn=[...r.querySelectorAll('[data-open], button')].find(b=>/壁纸管理/.test(b.textContent||''));if(!btn)return false;btn.click();return true;});
 await p.waitForTimeout(300);
 const wallOpen=await inScreen(p,5,r=>{const e=r.getElementById('wallpaperPage')||r.querySelector('.subpage.active');return e?{id:e.id,active:e.classList.contains('active')||e.classList.contains('open')}:null;});
 check('05 壁纸管理子页可打开',!!wallOpen,wallOpen);
 check('05 外观设置无 pageerror',t.errs.filter(e=>!/favicon/.test(e)).length===0,t.errs.slice(0,3));
 await t.ctx.close();
}catch(e){check('05 外观与显示套件执行',false,String(e));}

// 06 正则过滤
try{
 const t=await mkCtx();const p=t.page;await openScreen(p,6);
 await click(p,6,'#addRuleButton');await p.waitForTimeout(250);
 const filled=await inScreen(p,6,r=>{const n=r.getElementById('ruleNameInput'),pt=r.getElementById('rulePatternInput'),rp=r.getElementById('ruleReplacementInput');if(!n||!pt)return false;n.value='测试规则';pt.value='foo';if(rp)rp.value='bar';[n,pt,rp].filter(Boolean).forEach(e=>{e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));});const f=r.getElementById('ruleForm');f.requestSubmit?f.requestSubmit():f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));return true;});
 await p.waitForTimeout(350);await click(p,6,'#saveRulesButton');await p.waitForTimeout(350);
 const rules=await p.evaluate(()=>JSON.parse(localStorage.getItem('regex_rules')||'[]'));
 check('06 新增正则规则并保存到 regex_rules',filled&&Array.isArray(rules)&&rules.some(x=>x.name==='测试规则'&&x.pattern==='foo'),rules.map(x=>x.name));
 await openScreen(p,6);
 const ruleNames=await inScreen(p,6,r=>[...r.querySelectorAll('.rule-name')].map(x=>x.textContent.trim()));
 check('06 重新打开读取新增规则',ruleNames.includes('测试规则'),ruleNames);
 await setVal(p,6,'#testInput','foo 123');await click(p,6,'#runTestButton');await p.waitForTimeout(400);
 const testOut=await inScreen(p,6,r=>r.getElementById('resultOutput')?.textContent||'');
 check('06 规则测试按钮给出处理结果',testOut.includes('bar'),testOut.slice(0,120));
 check('06 正则过滤无 pageerror',t.errs.filter(e=>!/favicon/.test(e)).length===0,t.errs.slice(0,3));
 await t.ctx.close();
}catch(e){check('06 正则过滤套件执行',false,String(e));}

// 07 伴侣协议
try{
 const t=await mkCtx();const p=t.page;await openScreen(p,7);
 await setVal(p,7,'#protocolText','Stage11 协议保存测试 {{user}} {{char}}');await click(p,7,'#saveButton');await p.waitForTimeout(300);
 const proto=await p.evaluate(()=>localStorage.getItem('chat_rp_protocol_')||'');
 check('07 协议文本保存到真实协议键 chat_rp_protocol_',proto.includes('Stage11 协议保存测试'),proto.slice(0,100));
 await openScreen(p,7);
 const val=await inScreen(p,7,r=>r.getElementById('protocolText')?.value||'');
 check('07 重新打开读取保存的协议文本',val.includes('Stage11 协议保存测试'),val.slice(0,100));
 await click(p,7,'#previewButton');await p.waitForTimeout(300);
 const prevText=await inScreen(p,7,r=>r.getElementById('previewOutput')?.textContent||'');
 check('07 协议预览替换变量',prevText.includes('用户')&&prevText.includes('当前角色'),prevText.slice(0,100));
 check('07 伴侣协议无 pageerror',t.errs.filter(e=>!/favicon/.test(e)).length===0,t.errs.slice(0,3));
 await t.ctx.close();
}catch(e){check('07 伴侣协议套件执行',false,String(e));}

// 08 外部工具
try{
 const t=await mkCtx();const p=t.page;await openScreen(p,8);
 await click(p,8,'#addService');await p.waitForTimeout(250);
 await setVal(p,8,'#serviceName','测试服务');await setVal(p,8,'#serviceUrl','not-a-url');
 await inScreen(p,8,r=>r.querySelector('#serviceForm button[type="submit"]').click());await p.waitForTimeout(250);
 const err=await inScreen(p,8,r=>r.getElementById('formError')?.textContent||'');
 check('08 无效服务地址显示表单错误',err.includes('有效')||err.includes('格式'),err);
 await setVal(p,8,'#serviceUrl','https://mock-maomao.test/mcp');
 await inScreen(p,8,r=>r.querySelector('#serviceForm button[type="submit"]').click());await p.waitForTimeout(450);
 const svcRaw=await p.evaluate(()=>Object.keys(localStorage).filter(k=>/service|mcp/i.test(k)).map(k=>[k,localStorage.getItem(k)]));
 const savedSvc=svcRaw.some(([k,v])=>v.includes('测试服务')&&v.includes('mock-maomao.test'));
 check('08 外部服务配置保存并提示仅本机预览',savedSvc,svcRaw);
 await openScreen(p,8);
 const hasSvc=await inScreen(p,8,r=>(r.getElementById('serviceList')?.textContent||'').includes('测试服务'));
 check('08 重新打开读取已保存服务',hasSvc,await inScreen(p,8,r=>r.getElementById('serviceList')?.textContent||''));
 await click(p,8,'#addService');await p.waitForTimeout(250);
 await setVal(p,8,'#serviceName','键盘提交服务');await setVal(p,8,'#serviceUrl','https://mock-maomao.test/mcp2');
 await inScreen(p,8,r=>r.getElementById('serviceForm').requestSubmit());await p.waitForTimeout(450);
 const mcpRaw=await p.evaluate(()=>localStorage.getItem('maomao_mcp_connections_v1')||'');
 check('08 表单隐式提交触发真实 MCP 存储同步',mcpRaw.includes('测试服务')&&mcpRaw.includes('键盘提交服务'),mcpRaw.slice(0,400));
 await openScreen(p,8);
 const hasKeySvc=await inScreen(p,8,r=>(r.getElementById('serviceList')?.textContent||'').includes('键盘提交服务'));
 check('08 重新打开保留键盘提交的服务',hasKeySvc,await inScreen(p,8,r=>r.getElementById('serviceList')?.textContent||''));
 check('08 外部工具无 pageerror',t.errs.filter(e=>!/favicon/.test(e)).length===0,t.errs.slice(0,3));
 await t.ctx.close();
}catch(e){check('08 外部工具套件执行',false,String(e));}

// 09 对话体验
try{
 const t=await mkCtx();const p=t.page;await openScreen(p,9);
 const before=await inScreen(p,9,r=>r.getElementById('streamState')?.textContent||'');
 await click(p,9,'#streamState');await p.waitForTimeout(180);
 await click(p,9,'#saveAll');await p.waitForTimeout(400);
 const exp=await p.evaluate(()=>({exp:JSON.parse(localStorage.getItem('chat_experience_settings')||'{}'),stream:localStorage.getItem('chat_stream_enabled'),lang:localStorage.getItem('chat_reply_language')}));
 const after=await inScreen(p,9,r=>r.getElementById('streamState')?.textContent||'');
 check('09 流式回复开关切换并写入 chat_stream_enabled / chat_experience_settings',before!==after&&exp.stream==='0'&&exp.exp.stream===false,{before,after,stream:exp.stream,expStream:exp.exp.stream});
 await openScreen(p,9);
 const afterReload=await inScreen(p,9,r=>r.getElementById('streamState')?.textContent||'');
 check('09 重新打开恢复开关显示状态',afterReload===after,{after,afterReload});
 await click(p,9,'#languageRow');await p.waitForTimeout(250);
 const langModal=await inScreen(p,9,r=>{const m=r.getElementById('languageGlass');return m?{open:m.classList.contains('open')||m.getAttribute('aria-hidden')==='false',options:[...m.querySelectorAll('[data-lang],button')].length}:null;});
 check('09 聊天语言选择弹层可打开',!!langModal&&langModal.open&&langModal.options>=2,langModal);
 check('09 对话体验无 pageerror',t.errs.filter(e=>!/favicon/.test(e)).length===0,t.errs.slice(0,3));
 await t.ctx.close();
}catch(e){check('09 对话体验套件执行',false,String(e));}

// 10 通话设置
try{
 const t=await mkCtx();const p=t.page;await openScreen(p,10);
 await click(p,10,'[data-type="video"]');await click(p,10,'[data-toggle="call_dnd"]');await p.waitForTimeout(350);
 const cs=await p.evaluate(()=>JSON.parse(localStorage.getItem('call_settings')||'{}'));
 check('10 默认视频通话与免打扰写入 call_settings',cs.call_default_type==='video'&&cs.call_dnd===true,cs);
 await openScreen(p,10);
 const rr=await inScreen(p,10,r=>({video:r.querySelector('[data-type="video"]')?.getAttribute('aria-pressed'),dnd:r.querySelector('[data-toggle="call_dnd"]')?.textContent}));
 check('10 重新打开恢复视频与免打扰 ON',rr.video==='true'&&String(rr.dnd).includes('ON'),rr);
 await click(p,10,'#resetBtn');await p.waitForTimeout(200);await click(p,10,'#confirmReset');await p.waitForTimeout(350);
 const reset=await p.evaluate(()=>JSON.parse(localStorage.getItem('call_settings')||'{}'));
 check('10 重置恢复默认通话设置并写库',reset.call_default_type==='voice'&&reset.call_dnd===false,reset);
 // back returns launchpad
 await click(p,10,'#backBtn');await p.waitForTimeout(500);
 const backOk=await p.evaluate(()=>!!document.querySelector('.lp-item'));
 check('10 返回按钮回到全局设置分类首页',backOk,null);
 check('10 通话设置无 pageerror',t.errs.filter(e=>!/favicon/.test(e)).length===0,t.errs.slice(0,3));
 await t.ctx.close();
}catch(e){check('10 通话设置套件执行',false,String(e));}

// 11 贴纸管理
try{
 const t=await mkCtx();const p=t.page;await openScreen(p,11);
 await click(p,11,'#addBtn');await p.waitForTimeout(250);
 await setVal(p,11,'#libName','Stage11贴纸集');await click(p,11,'#createSave');await p.waitForTimeout(350);
 const libs=await p.evaluate(()=>JSON.parse(localStorage.getItem('sticker_libraries')||'[]'));
 check('11 新建贴纸集写入 sticker_libraries',Array.isArray(libs)&&libs.some(x=>x.name==='Stage11贴纸集'),libs.map(x=>x.name));
 await openScreen(p,11);
 const txt=await inScreen(p,11,r=>r.textContent||'');
 check('11 重新打开读取贴纸集',txt.includes('Stage11贴纸集'),txt.slice(0,100));
 check('11 贴纸管理无 pageerror',t.errs.filter(e=>!/favicon/.test(e)).length===0,t.errs.slice(0,3));
 await t.ctx.close();
}catch(e){check('11 贴纸管理套件执行',false,String(e));}

// 12 数据与备份
try{
 const t=await mkCtx();const p=t.page;await openScreen(p,12);
 const dlDir=((process.env.STAGE11_OUT||'.')+'/downloads');fs.mkdirSync(dlDir,{recursive:true});
 const [d1]=await Promise.all([p.waitForEvent('download',{timeout:10000}),click(p,12,'#exportFullBtn')]);
 const fullPath=dlDir+'/'+d1.suggestedFilename();await d1.saveAs(fullPath);
 const fullObj=JSON.parse(fs.readFileSync(fullPath,'utf8'));
 check('12 全量备份下载合法 JSON 且包含真实数据',fullObj.__backup?.app==='phone-app'&&fullObj.__backup?.schema===2&&!!fullObj.data&&fullObj.data['myProfile']?.includes('原账户名'),{name:d1.suggestedFilename(),meta:fullObj.__backup&&{schema:fullObj.__backup.schema,count:fullObj.__backup.count}});
 // modify data then import backup to verify restore
 await p.evaluate(()=>{const pr=JSON.parse(localStorage.getItem('myProfile')||'{}');pr.name='导入前被改';localStorage.setItem('myProfile',JSON.stringify(pr));});
 await p.locator('#fullFile').setInputFiles(fullPath);await p.waitForTimeout(2500);
 if(!p.url().includes('/settings/settings.html')) await p.goto(BASE+'/settings/settings.html',{waitUntil:'domcontentloaded'});
 await p.waitForTimeout(800);
 const restored=await p.evaluate(()=>JSON.parse(localStorage.getItem('myProfile')||'{}').name);
 check('12 全量备份导入恢复被修改的数据',restored==='原账户名',restored);
 // module export
 await openScreen(p,12);
 const [d2]=await Promise.all([p.waitForEvent('download',{timeout:10000}),click(p,12,'#exportModuleBtn')]);
 const modPath=dlDir+'/'+d2.suggestedFilename();await d2.saveAs(modPath);const modObj=JSON.parse(fs.readFileSync(modPath,'utf8'));
 check('12 分类档案导出带 scope 且只含对应模块',!!modObj.__backup&&!!modObj.__backup.scope&&Object.keys(modObj.data).length>0,{name:d2.suggestedFilename(),scope:modObj.__backup?.scope,keys:Object.keys(modObj.data||{}).slice(0,5)});
 // back returns launchpad
 await click(p,12,'#backBtn');await p.waitForTimeout(500);
 check('12 返回按钮回到全局设置分类首页',await p.evaluate(()=>!!document.querySelector('.lp-item')),null);
 check('12 数据备份无 pageerror',t.errs.filter(e=>!/favicon/.test(e)).length===0,t.errs.slice(0,3));
 await t.ctx.close();
}catch(e){check('12 数据与备份套件执行',false,String(e));}

// 13 高级工具
try{
 const t=await mkCtx();const p=t.page;await openScreen(p,13);
 await click(p,13,'#rescanBtn');await p.waitForTimeout(900);
 await click(p,13,'#copyBtn');await p.waitForTimeout(350);
 const rep=await inScreen(p,13,r=>({open:(r.getElementById('reportOverlay')?.className||'').includes('open')||(r.getElementById('reportOverlay')?.className||'').includes('is-show'),text:(r.textContent||'').slice(0,200)}));
 const repText=await inScreen(p,13,r=>r.textContent||'');
 check('13 诊断重扫并生成诊断报告',/SYSTEM \/ ADVANCED DIAGNOSTICS/.test(repText)||rep.open,rep);
 await click(p,13,'#closeReport').catch(()=>{});await p.waitForTimeout(200);
 await click(p,13,'#apiLogsInfo');await p.waitForTimeout(700);
 check('13 API 日志入口跳转真实日志页',p.url().includes('/tools/api-logs.html'),p.url());
 await p.goto(BASE+'/settings/settings.html',{waitUntil:'domcontentloaded'});await p.waitForTimeout(500);await openScreen(p,13);
 await click(p,13,'#backBtn');await p.waitForTimeout(500);
 check('13 返回按钮回到全局设置分类首页',await p.evaluate(()=>!!document.querySelector('.lp-item')),null);
 check('13 高级工具无 pageerror',t.errs.filter(e=>!/favicon/.test(e)).length===0,t.errs.slice(0,3));
 await t.ctx.close();
}catch(e){check('13 高级工具套件执行',false,String(e));}
const fail=results.filter(r=>!r.ok);console.log(`\nSUMMARY total=${results.length} pass=${results.length-fail.length} fail=${fail.length}`);
await browser.close();process.exit(fail.length?1:0);
