(function(){'use strict';
const $=id=>document.getElementById(id), schema=window.MaoCreatorMarketSchema;
const types={theme:'主题包',bubble:'聊天气泡',worldbook:'世界书',persona:'人设',sticker:'表情包'};
const statuses={pending:'待审核',published:'已发布',rejected:'审核未通过',withdrawn:'已撤回',removed:'已撤下'};
const hints={
 theme:'从已保存的工作台作品选择，或选择完整导出的主题JSON。媒体开放时可发布符合额度的静态PNG；动画、GIF/WebP、字体、代码暂未开放。原作品不会变动。',
 sticker:'主动选择1至8张静态PNG，不自动读取任何本机表情。先核对每张图，再授权提交。',
 bubble:'选择已收录的气泡预设；仅颜色、圆角、间距、尾巴等安全参数。',
 worldbook:'选择本机世界书或粘贴 {"title":"标题","entries":[{"name":"条目名","content":"纯文本","keywords":["字面关键词"]}]}。不支持正则。导入后默认不启用。',
 persona:'选择本机角色或粘贴 {"name":"角色名","persona":"人设内容","tone":"","appearanceDescription":"","styleKeywords":""}。不会分享头像、聊天、绑定、记忆和真实联系人。'
};
let account=null, access=null, view='items', category='all', page=1, seq=0, detailSeq=0, draftSnapshot=null, localRows=[], busy=false, query='', nextCursor=null, loading=false, seen=new Set();
function el(tag,cls,value){const n=document.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=String(value);return n;}
function btn(label,fn,cls='outline'){const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b;}
function message(id,v){$(id).textContent=v||'';}
function current(){return window.__MAO_ACCOUNT_SCOPE__;}
function assertAccount(a=account){
 const s=current(), meta=document.querySelector('meta[name="mao-account-id"]');
 if(!a||!s||s!==a.scope||s.ready!==true||a.id!==s.accountId||!meta||meta.content!==a.id)throw Error('账号已切换或未获确认，请重新打开资源库');
}
async function api(path,body){
 const a=account;assertAccount(a);
 const options={method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',headers:{'x-mao-account-context':a.id}};
 if(body!==undefined){options.headers['Content-Type']='application/json';options.body=JSON.stringify(body);}
 const r=await fetch('/api/creator-market'+path,options);assertAccount(a);
 let data;try{data=await r.json();}catch{throw Error('资源库暂不可用，请重试');}
 assertAccount(a);
 if(!r.ok||!data.ok)throw Error(data.error&&data.error.message||'资源库暂不可用，请重试');
 return data;
}
function clear(node){node.replaceChildren();}
function color(v){return typeof v==='string'&&/^#[\da-f]{6}$/i.test(v)?v:'#F3F4F4';}
function rgba(c,opacity){const h=color(c).slice(1);return 'rgba('+[0,2,4].map(i=>parseInt(h.slice(i,i+2),16)).join(',')+','+(Number.isFinite(opacity)?Math.min(100,Math.max(0,opacity))/100:1)+')';}
function paintThumbBubble(n,pr,side,ratio=1){n.style.background=rgba(pr[side+'Bg'],pr[side+'Opacity']);n.style.color=color(pr[side+'Color']||'#444444');const r=pr[side+'Radius'];if(Array.isArray(r)&&r.length===4&&r.every(x=>Number.isInteger(x)&&x>=0&&x<=36))n.style.borderRadius=r.map(x=>x*ratio+'px').join(' ');}
function art(item,featured=false){
 const p=el('div','market-art');p.dataset.kind=item.category;
 const pr=item.preview;
 if(item.category==='theme'&&pr&&pr.canvasBg){
    const shell=el('div','theme-sample'), chat=el('div','theme-sample-chat');
    chat.style.backgroundColor=color(pr.canvasBg);
    const head=el('div','theme-sample-head','对话');head.style.backgroundColor=color(pr.headerBg);head.style.color=color(pr.textColor);chat.append(head);
    for(const [label,side] of [['今天过得怎么样？','other'],['很好呀。','my'],['晚上一起散步吧。','other'],['当然。','my']]){
      const n=el('span','theme-sample-bubble'+(side==='my'?' mine':''),label);paintThumbBubble(n,pr,side,.65);chat.append(n);
    }
    chat.append(el('div','theme-sample-input','输入消息'));shell.append(chat);p.append(shell);
 }else if(pr?.media){p.append(el('span','art-caption',types[item.category]),el('span','art-excerpt','打开查看原始图片'));
 }else if(item.category==='bubble'&&pr){
    const one=el('span','art-bubble','今天好呀。'),two=el('span','art-bubble mine','很高兴见到你。');
    paintThumbBubble(one,pr,'other',featured?.85:.65);paintThumbBubble(two,pr,'my',featured?.85:.65);
    p.append(one,two);
 }else if(item.category==='worldbook'||item.category==='persona'){
    const meta=item.category==='worldbook'&&pr?.entryCount?pr.entryCount+' 个条目':'角色设定';
    p.append(el('span','art-caption',meta));
    if(item.category==='worldbook'&&pr?.entryName){p.append(el('span','art-title',pr.entryName),el('span','art-excerpt',pr.excerpt||''));}
    else p.append(el('span','art-title art-persona-excerpt',pr?.excerpt||'打开查看完整公开内容'));
 }else p.append(el('span','art-placeholder',types[item.category]));
 return p;
}
function preview(category,payload){
 const v=schema.validatePayload(category,payload), root=el('div','detail-preview');
 if(category==='bubble'||category==='theme'){
  const b=category==='bubble'?v:v.bubble;
  if(category==='theme'){const sw=el('div','style-swatches');const t=v.list||v.detail;
   [t.headerBg,t.itemBg||t.chatBg,t.textColor||t.headerText,t.musicBg||t.inputBg].forEach(x=>{if(x){const span=el('span');span.style.backgroundColor=color(x);span.title=x;sw.append(span);}});root.append(sw);}
  if(b){const chat=el('div','chat-preview');for(const side of ['partner','my']){
    const vals=b.values,p=side==='my'?'myBubble':'partnerBubble',extras=b.extras;
    const bubble=el('span',side==='my'?'me':'them',side==='my'?'好的，今天就这样慢慢聊吧。':'一段简单的对话预览。');
    bubble.style.backgroundColor=rgba(vals[p+'Bg'],vals[p+'Opacity']);bubble.style.color=color(vals[p+'Color']);bubble.style.borderRadius=['TL','TR','BR','BL'].map(k=>vals[p+'Radius'+k]+'px').join(' ');bubble.style.padding=(extras[p+'Padding']||10)+'px';bubble.style.fontSize=(extras[p+'FontSize']||13)+'px';
    bubble.style.textAlign=['left','right','center'].includes(extras[p+'TextAlign'])?extras[p+'TextAlign']:'left';bubble.style.borderColor=color(extras[p+'BorderColor']||'#eaeaea');bubble.style.borderWidth=(extras[p+'BorderWidth']||0)+'px';bubble.style.borderStyle='solid';
    chat.append(bubble);
   }root.append(chat);}
  const fold=el('details','preview-params');fold.append(el('summary','','查看原始样式参数'),el('pre','plain-preview',JSON.stringify(v,null,2)));root.append(fold);
 }else if(category==='persona'){
  root.append(el('b','',v.name),el('pre','plain-preview',[v.persona,v.tone&&'语气：'+v.tone,v.appearanceDescription&&'外观：'+v.appearanceDescription,v.styleKeywords&&'关键词：'+v.styleKeywords].filter(Boolean).join('\n\n')));
 }else{
  root.append(el('b','',v.title),el('pre','plain-preview',v.entries.map(e=>e.name+'\n关键词：'+e.keywords.join('、')+'\n'+e.content).join('\n\n')));
 }
 return root;
}
// When this is the mall landing, an offline or non-member visitor still has the full local store.
const fromHome=new URLSearchParams(location.search).get('home')==='1';
let homePending=fromHome;
const localStore=()=>{if(!homePending)return;homePending=false;location.replace('theme-store.html?category=discover');};
if(fromHome){
 const back=document.querySelector('.market-top .back'),entry=new URLSearchParams(location.search).get('from');
 const routes=new Map([['workbench','../theme-studio/workbench.html'],['works','../theme-studio/works.html'],['studio','../theme-studio/theme-studio.html'],['beauty','../beauty/beauty.html']]);
 back.href=routes.get(entry)||'../index.html';back.setAttribute('aria-label',routes.has(entry)?'返回美化工作台':'返回桌面');
 setTimeout(localStore,10000);
}
function failGate(error){if(homePending){localStore();return;}$('marketContent').hidden=true;$('marketGate').hidden=false;message('marketGate',error.message);$('publishOpen').hidden=true;}
async function init(){
 try{
  const s=current();account={scope:s,id:s&&s.accountId};assertAccount();
  access=await api('/status');if(!access.available){failGate(Error('资源库目前仅向已获共享权限的现有内测成员开放。'));return;}
  homePending=false;$('marketGate').hidden=true;$('marketContent').hidden=false;$('publishOpen').hidden=false;
  $('categorySticker').disabled=!access.mediaEnabled;$('publishStickerOption').disabled=!access.mediaEnabled;$('stickerSoon').hidden=!!access.mediaEnabled;message('mediaRangeNote',access.mediaEnabled?'带图主题与表情包已开放静态PNG：最多8张、单张192KiB、总计384KiB。GIF/WebP、动画、字体、代码暂未开放。':'带图主题与表情包暂未开放。');
  $('reviewTab').hidden=!access.founder;$('memberManage').hidden=!access.founder;$('membership').hidden=!access.founder;
  await load();
 }catch(e){failGate(e);}
}
function markNav(){
 document.querySelectorAll('[data-view]').forEach(n=>n.setAttribute('aria-pressed',n.dataset.view===view?'true':'false'));
 document.querySelectorAll('[data-category]').forEach(n=>n.setAttribute('aria-pressed',n.dataset.category===category?'true':'false'));
 message('marketSectionTitle',({items:'最新分享',favorites:'我的收藏',mine:'发布记录',review:'待审核与举报'})[view]);
}
// Covers are private, authorized, lazy and memory-bounded. They never use an
// arbitrary or anonymous img URL. Keep the measured ratio when offscreen.
const coverEntries=new Map(), coverQueue=[];let activeCovers=0;
let columns=[];
function makeColumns(){columns=[el('div','market-column'),el('div','market-column')];$('marketList').append(...columns);}
function addTile(tile){if(!columns.length||!columns[0].isConnected)makeColumns();const target=columns[0].offsetHeight<=columns[1].offsetHeight?columns[0]:columns[1];target.append(tile);}
function releaseCover(entry){entry.visible=false;entry.controller?.abort();if(entry.url){URL.revokeObjectURL(entry.url);entry.url=null;}entry.node.querySelector('.cover-image')?.remove();}
function resetCovers(){coverObserver?.disconnect();for(const entry of coverEntries.values())releaseCover(entry);coverEntries.clear();coverQueue.length=0;}
function pumpCovers(){
 while(activeCovers<2&&coverQueue.length){const e=coverQueue.shift();if(!e.visible||!e.node.isConnected||e.controller||e.url)continue;
  const a=account,controller=new AbortController();e.controller=controller;activeCovers++;
  (async()=>{let url=null;try{
    assertAccount(a);const path='/api/creator-market/items/'+encodeURIComponent(e.id)+'/cover';
    const r=await fetch(path,{credentials:'same-origin',cache:'no-store',headers:{'x-mao-account-context':a.id},signal:controller.signal});assertAccount(a);
    if(!r.ok||r.headers.get('Content-Type')?.split(';')[0]!=='image/png')return;
    const blob=await r.blob();assertAccount(a);if(blob.size>192*1024||blob.size<1||!e.visible||!e.node.isConnected||controller.signal.aborted)return;
    url=URL.createObjectURL(blob);const img=el('img','cover-image');img.alt='';img.src=url;
    await img.decode();assertAccount(a);if(!e.visible||!e.node.isConnected||controller.signal.aborted)return;
    const w=img.naturalWidth,h=img.naturalHeight;if(!w||!h)return;
    e.node.style.aspectRatio=String(Math.max(.35,Math.min(2.5,w/h)));e.node.append(img);e.url=url;url=null;
  }catch{}finally{if(url)URL.revokeObjectURL(url);e.controller=null;activeCovers--;if(e.visible&&e.node.isConnected&&!e.url&&controller.signal.aborted)coverQueue.push(e);pumpCovers();}})();
 }
}
const coverObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(records=>{for(const x of records){const e=coverEntries.get(x.target);if(!e)continue;if(x.isIntersecting&&!document.hidden){e.visible=true;if(!e.url&&!e.controller)coverQueue.push(e);}else releaseCover(e);}pumpCovers();},{rootMargin:'90px'}):null;
function watchCover(node,item){if(!coverObserver||item.status!=='published'||item.preview?.coverUrl!=='/api/creator-market/items/'+encodeURIComponent(item.id)+'/cover')return;const e={node,id:item.id,visible:false,url:null,controller:null};coverEntries.set(node,e);coverObserver.observe(node);}
window.addEventListener('pagehide',resetCovers);
window.addEventListener('pageshow',e=>{if(e.persisted&&account){try{assertAccount();load();}catch(err){resetCovers();failGate(err);}}});
window.addEventListener('focus',()=>{if(account){try{assertAccount();}catch(err){resetCovers();clear($('marketList'));failGate(err);}}});
document.addEventListener('visibilitychange',()=>{if(document.hidden){for(const e of coverEntries.values())releaseCover(e);}else {if(!account)return;try{assertAccount();}catch(err){resetCovers();clear($('marketList'));failGate(err);return;}for(const e of coverEntries.values()){coverObserver?.unobserve(e.node);coverObserver?.observe(e.node);}}});
function favoriteIcon(){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS(svg.namespaceURI,'path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');path.setAttribute('d','M12 20.7 4.2 13A5.2 5.2 0 0 1 12 6.2 5.2 5.2 0 0 1 19.8 13Z');svg.append(path);return svg;}
function buildCard(item){
 const tile=el('article','market-tile'),card=el('button','market-card');card.type='button';card.dataset.itemId=item.id;card.dataset.kind=item.category;
 const cover=art(item);card.append(cover,el('strong','',item.title));
 const foot=el('div','card-foot');foot.append(el('small','',item.authorLabel+' · '+types[item.category]),el('span','status',view==='items'||view==='favorites'?'':(statuses[item.status]||'')));card.append(foot);
 tile.append(card);card.addEventListener('click',()=>openDetail(item.id));
 if(item.status==='published'&&['items','favorites'].includes(view)){
  const f=el('button','favorite-cover');f.type='button';f.append(favoriteIcon());const sync=()=>{f.setAttribute('aria-label',(item.favorite?'取消收藏':'收藏')+' '+item.title);f.setAttribute('aria-pressed',String(!!item.favorite));};sync();
  f.addEventListener('click',async e=>{e.stopPropagation();if(f.disabled)return;f.disabled=true;try{await api('/items/'+item.id+'/favorite',{saved:!item.favorite});item.favorite=!item.favorite;sync();if(view==='favorites'&&!item.favorite)await load();}catch(e){message('marketStatus',e.message);}finally{f.disabled=false;}});tile.append(f);
 }
 addTile(tile);watchCover(cover,item);
}
async function load(append=false){
 if(append&&loading)return;const token=++seq;loading=true;markNav();$('nextPage').hidden=true;message('marketStatus','正在读取资源…');
 if(!append){resetCovers();clear($('marketList'));columns=[];page=1;nextCursor=null;seen.clear();}
 try{
  const params=new URLSearchParams({category,page:String(append&&nextCursor?1:page)});if(view==='items'&&query)params.set('q',query);if(append&&nextCursor)params.set('cursor',nextCursor);
  const data=await api('/'+view+'?'+params);if(token!==seq)return;
  if(!data.items.length&&!append){const box=el('div','empty');box.append(el('b','',query&&view==='items'?'未找到匹配作品':view==='items'?'还没有已审核的共享作品':view==='review'?'目前没有待处理的资源':'这里还没有记录'),el('p','',view==='items'?'作品由作者主动提交，审核通过才会出现在这里。':'你的操作结果会保留在本栏目。'));$('marketList').append(box);}
  for(const item of data.items){if(!seen.has(item.id)){seen.add(item.id);buildCard(item);}}
  nextCursor=data.nextCursor||null;page++;$('nextPage').hidden=!data.hasMore;message('marketStatus','');
 }catch(e){if(token===seq){message('marketStatus',e.message);if(append)$('nextPage').hidden=false;}}
 finally{if(token===seq)loading=false;}
}
function freshId(prefix){const bytes=crypto.getRandomValues(new Uint8Array(16));return prefix+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}
function readLocal(key){
 const raw=localStorage.getItem(key);
 if(raw===null)return {raw,list:[]};
 const list=JSON.parse(raw);if(!Array.isArray(list))throw Error('本机原有资料格式异常，已停止读取和写入');
 return {raw,list};
}
async function importResource(item,payload){
 const a=account;assertAccount(a);
 if(schema.isMedia(item.category,payload)){if(!access.mediaEnabled)throw Error('媒体资源未开放');const api=window.MaoCreatorMarketMediaClient;
  return item.category==='sticker'?api.importSticker(item,payload):api.importTheme(item,payload);}
 const v=schema.validatePayload(item.category,payload);
 if(item.category==='theme'||item.category==='bubble'){
  const parts=item.category==='bubble'?{bubble:v}:v;
  const pack={format:'mao-theme-package',v:2,manifest:{id:freshId('tp_'),name:item.title,createdAt:Date.now(),parts,assetIds:[]},assets:[]};
  assertAccount(a);const result=await window.MaoThemePackage.importFile(new Blob([JSON.stringify(pack)],{type:'application/json'}));assertAccount(a);
  if(!result.ok)throw Error(result.error||'导入未完成');
  return '已收录到本机作品档案，不会自动替换聊天主题。';
 }
 const key=item.category==='persona'?'ai_custom_characters':'phone_worldbooks', snap=readLocal(key), src={id:item.id,author:item.authorLabel,licenseVersion:item.licenseVersion};
 if(snap.list.some(x=>x&&x.creatorMarketSource&&x.creatorMarketSource.id===item.id))return '本机已收录此资源，未重复创建。';
 let record;
 if(item.category==='persona'){
  record={id:freshId('role_'),name:v.name,avatar:'',avatarBg:'#dedede',persona:v.persona,tone:v.tone,appearanceDescription:v.appearanceDescription,styleKeywords:v.styleKeywords,worldBookIds:[],replyBubbleMode:'auto',creatorMarketSource:src};
 }else{
  record={id:freshId('wb_'),title:v.title,content:'',scope:'local',type:'worldbook',categoryId:'',keywords:[],createdAt:Date.now(),creatorMarketSource:src,entries:v.entries.map(e=>({id:freshId('e_'),name:e.name,type:'text',content:e.content,position:'middle',enabled:false,injectMode:'keyword',keywords:e.keywords.slice(),probability:50}))};
 }
 const serialized=JSON.stringify([record,...snap.list]);assertAccount(a);
 if(localStorage.getItem(key)!==snap.raw)throw Error('本机资料已在其他窗口修改，请重新导入。');
 localStorage.setItem(key,serialized);assertAccount(a);
 if(localStorage.getItem(key)!==serialized)throw Error('导入保存校验失败，未确认成功');
 return item.category==='persona'?'已新增一份独立人设，不创建聊天或绑定。':'已新增本地世界书；条目默认停用，需你主动启用并挂载。';
}
async function openDetail(id){
 const token=++detailSeq;clear($('detailBody'));message('detailTitle','资源详情');message('detailStatus','正在读取完整预览…');
 if(!$('marketDetail').open)$('marketDetail').showModal();
 try{
  const data=await api('/items/'+id);if(token!==detailSeq)return;
  const item=data.item,payload=await schema.validatePayloadAsync(item.category,data.payload,item.title),body=$('detailBody');if(token!==detailSeq)return;clear(body);
  message('detailTitle',item.title);message('detailStatus','');
  if(schema.isMedia(item.category,payload)){const target=el('div','detail-preview detail-media');target.dataset.kind=item.category;body.append(target);await window.MaoCreatorMarketMediaClient.preview(item.category,payload,item.title,target);if(token!==detailSeq)return;const caption=target.querySelector('p');if(caption){caption.textContent='作品素材 · '+payload.assets.length+' 张';target.append(caption);}const summary=target.querySelector('details summary');if(summary)summary.textContent='查看原始样式参数';}else body.append(preview(item.category,payload));
  body.append(el('p','detail-meta',item.authorLabel+' · '+types[item.category]+' · '+statuses[item.status]));
  if(item.description)body.append(el('p','detail-description',item.description));
  if(item.reviewReason)body.append(el('p','',item.reviewReason));
  const row=el('div','row-actions');let reportFold=null;
  let actionBusy=false;
  const act=async(fn)=>{if(actionBusy)return;actionBusy=true;message('detailStatus','正在处理…');try{await fn();}catch(e){if(token===detailSeq)message('detailStatus',e.message);}finally{actionBusy=false;}};
  if(data.canInstall){
   row.append(btn(item.favorite?'取消收藏':'收藏',()=>act(async()=>{await api('/items/'+id+'/favorite',{saved:!item.favorite});await load();await openDetail(id);}), 'outline'));
   row.append(btn('导入我的本机',()=>act(async()=>{
    // Fetch authorization/payload fresh; this is the explicit install action.
    const latest=await api('/items/'+id+'/install');
    if(JSON.stringify(latest.payload)!==JSON.stringify(data.payload))throw Error('作品已发生变化，请重新查看完整预览');
    const msg=await importResource(latest.item,latest.payload);if(token!==detailSeq)return;
    message('detailStatus',msg);
    const href=item.category==='theme'||item.category==='bubble'?'../theme-studio/works.html':item.category==='persona'?'../worldbook/characters/characters.html':item.category==='sticker'?'../chat/sticker/sticker-manager.html':'../worldbook/worldbook/worldbook.html';
    if(!body.querySelector('.destination')){const link=el('a','outline destination','查看已导入内容');link.href=href;body.append(link);}
   }), 'primary'));
   if(!item.owned){const report=el('select');report.setAttribute('aria-label','举报原因');
    [['rights','侵犯版权'],['privacy','涉及隐私'],['unsafe','不当内容'],['misleading','资源不符']].forEach(([v,l])=>{const o=el('option','',l);o.value=v;report.append(o);});
    reportFold=el('details','report-fold');reportFold.append(el('summary','','举报与权益'));const r=el('div','row-actions');r.append(report,btn('举报该资源',()=>act(async()=>{await api('/items/'+id+'/report',{reason:report.value});message('detailStatus','已提交举报，等待创始人处理。');}),'subtle'));reportFold.append(r);
   }
  }
  if(item.owned&&['pending','published'].includes(item.status))row.append(btn('撤回作品',()=>act(async()=>{
   if(!window.confirm('撤回后其他成员无法再获取此资源，已获得的本机副本不会被删除。确定撤回？'))return;
   await api('/items/'+id+'/withdraw',{});await load();await openDetail(id);
  }),'outline'));
  if(access.founder&&['pending','published'].includes(item.status)){
   if(item.reportCount)body.append(el('p','',String(item.reportCount)+' 位成员已举报。'+(item.reportReasons||[]).map(x=>({rights:'版权',privacy:'隐私',unsafe:'不当',misleading:'不符'})[x.reason]+' '+x.count+' 项').join('；')));
   const reason=el('textarea');reason.maxLength=180;reason.rows=2;reason.placeholder='输入审核意见（必填）';reason.setAttribute('aria-label','审核意见');body.append(reason);
   const choices=item.status==='pending'?[['approve','审核通过'],['reject','拒绝发布']]:[['remove','撤下资源'],...(item.reportCount?[['dismiss','处理举报并保留']]:[])];
   choices.forEach(([decision,label])=>row.append(btn(label,()=>act(async()=>{if(!reason.value.trim())throw Error('请填写审核意见');if(!window.confirm(label+'？'))return;await api('/items/'+id+'/review',{decision,reason:reason.value});await load();await openDetail(id);}), 'outline')));
  }
  body.append(row);const rights=el('details','report-fold');rights.append(el('summary','','作者授权与使用说明'),el('p','','作者自愿提交并声明具有分享权。仅现有内测成员可复制使用，不自动扩大第三方授权。来源署名：'+item.authorLabel+'。撤回后不再提供新下载。'));body.append(rights);if(reportFold)body.append(reportFold);
 }catch(e){if(token===detailSeq)message('detailStatus',e.message);}
}
function invalidate(){draftSnapshot=null;$('publishConsent').disabled=true;$('publishSubmit').disabled=true;$('publishPreview').hidden=true;$('publishConsent').checked=false;message('publishStatus','');}
function mediaTextarea(hidden){$('publishPayload').hidden=hidden;const label=document.querySelector('label[for=publishPayload]');if(label)label.hidden=hidden;}
function setCategory(){invalidate();const c=$('publishCategory').value;mediaTextarea(c==='sticker');$('publishFile').multiple=c==='sticker';$('publishFile').accept=c==='sticker'?'image/png,.png':'.json,application/json';const fileLabel=document.querySelector('label[for=publishFile]');if(fileLabel)fileLabel.textContent=c==='sticker'?'主动选择静态PNG（仅本机读取）':c==='theme'&&access?.mediaEnabled?'选择纯样式或带图主题JSON（仅本机读取）':'选择纯样式 / 文本 JSON（仅本机读取）';message('formatHint',hints[c]);$('publishPayload').value='';$('publishFile').value='';$('selectFold').hidden=c==='sticker';$('selectFold').open=true;$('payloadFold').querySelector('summary').textContent=c==='sticker'?'选择静态 PNG 文件':'手动编辑或读取 JSON 文件';$('payloadFold').open=c==='sticker';if(c==='sticker')$('selectFold').open=false;message('sourceSummary','从本机选择具体作品');message('selectionStatus','');localRows=[];clear($('localList'));$('localList').hidden=true;$('localUse').disabled=true;message('localStatus','');}
function snapshot(){return {category:$('publishCategory').value,title:$('publishName').value,authorLabel:$('publishAuthor').value,description:$('publishDesc').value,payload:JSON.parse($('publishPayload').value),rightsVersion:schema.RIGHTS,agreement:true};}
async function readPreview(){
 const a=account;try{assertAccount(a);const source=snapshot(),stored=JSON.stringify(source);invalidate();
  const cleaned=await schema.validateSubmissionAsync(source,!!access.mediaEnabled);assertAccount(a);if(JSON.stringify(snapshot())!==stored)throw Error('表单已变化，请重新预览');
  const root=$('publishPreview');clear(root);
  if(schema.isMedia(cleaned.category,cleaned.payload)){await window.MaoCreatorMarketMediaClient.preview(cleaned.category,cleaned.payload,cleaned.title,root);assertAccount(a);if(JSON.stringify(snapshot())!==stored)throw Error('表单已变化，请重新预览');}
  else root.append(preview(cleaned.category,cleaned.payload));root.hidden=false;
  draftSnapshot=JSON.stringify(cleaned);$('publishConsent').disabled=false;$('publishSubmit').disabled=!$('publishConsent').checked;message('publishStatus','校验通过。请逐项核对公开内容。');
 }catch(e){invalidate();message('publishStatus',e.message||'资源格式无效');}
}
function chooseLocal(){
 try{
  assertAccount();const c=$('publishCategory').value;
  if(c==='theme'||c==='bubble'){
   // summary() is metadata-only; never reads media bytes. Only eligible explicit choices are shown.
   const r=window.MaoThemePackage.summary();if(!r.ok)throw Error(r.error);
   localRows=r.value.filter(item=>c==='theme'&&access.mediaEnabled&&item.assetCount>0&&item.assetCount<=8&&item.capabilities.every(x=>['list','detail','bubble','cards','wallpaper','icons'].includes(x.part))||item.assetCount===0&&item.capabilities.every(x=>['list','detail','bubble'].includes(x.part))&&(c==='bubble'?item.capabilities.some(x=>x.part==='bubble'):item.capabilities.some(x=>x.part==='list'||x.part==='detail'))).map(x=>({id:x.id,label:x.name}));
  }else{
   if(c==='sticker')throw Error('请直接选择明确分享的PNG文件');
   const snap=readLocal(c==='persona'?'ai_custom_characters':'phone_worldbooks');
   localRows=snap.list.filter(x=>x&&x.id!=null&&typeof(c==='persona'?x.name:x.title)==='string').map(x=>({id:String(x.id),label:c==='persona'?x.name:x.title}));
  }
  const sel=$('localList');clear(sel);sel.append(el('option','','请选择具体作品'));sel.firstChild.value='';
  localRows.forEach((x,i)=>{const opt=el('option','',x.label);opt.value=String(i+1);sel.append(opt);});
  sel.hidden=false;$('localUse').disabled=true;message('localStatus',localRows.length?'已读取可选名称，未上传任何内容。':'暂无符合当前共享范围的作品。');
 }catch(e){message('localStatus',e.message);}
}
async function useLocal(){
 try{
  const a=account;assertAccount(a);const c=$('publishCategory').value, selected=localRows[Number($('localList').value)-1];if(!selected)throw Error('请选择具体作品');invalidate();$('publishPayload').value='';
  let raw;
  if(c==='bubble'||c==='theme'){
   const r=await window.MaoThemePackage.exportFile(selected.id);assertAccount(a);if(!r.ok)throw Error(r.error);
   const pack=JSON.parse(await r.value.blob.text());assertAccount(a);
   if(pack.assets.length){if(!access.mediaEnabled||c!=='theme')throw Error('含附件资源未开放；原作品保留');raw=pack;}else{if(pack.fontBinary)throw Error('字体文件未开放；原作品保留');raw=c==='theme'?pack.manifest.parts:pack.manifest.parts.bubble;}
  }else{
   if(c==='sticker')throw Error('请直接选择明确分享的PNG文件');
   const snap=readLocal(c==='persona'?'ai_custom_characters':'phone_worldbooks'), v=snap.list.find(x=>x&&String(x.id)===selected.id);
   if(!v)throw Error('作品已修改或删除，请重新选择');
   if(c==='persona')raw={name:String(v.name||''),persona:String(v.persona||''),tone:String(v.tone||''),appearanceDescription:String(v.appearanceDescription||''),styleKeywords:String(v.styleKeywords||'')};
   else{
    if(!Array.isArray(v.entries)||v.entries.some(e=>!e||e.type==='regex'||!Array.isArray(e.keywords)||!e.keywords.length))throw Error('此世界书含非关键词条目；请手动整理适合公开的纯文本内容');
    raw={title:String(v.title||''),entries:v.entries.map(e=>({name:String(e.name||''),content:String(e.content||''),keywords:e.keywords.slice()}))};
   }
  }
  if(c!==$('publishCategory').value||localRows[Number($('localList').value)-1]?.id!==selected.id)throw Error('选择已改变，请重新预览');
  if(!$('publishName').value)$('publishName').value=selected.label.slice(0,48);const valid=await schema.validatePayloadAsync(c,raw,$('publishName').value);assertAccount(a);if(c!==$('publishCategory').value||localRows[Number($('localList').value)-1]?.id!==selected.id)throw Error('选择已变化');$('publishPayload').value=JSON.stringify(valid,null,2);mediaTextarea(schema.isMedia(c,raw));
  invalidate();message('localStatus','');message('sourceSummary','已选作品：'+selected.label.slice(0,30));$('selectFold').open=false;message('selectionStatus','已放入本机预览。请填写署名，再校验公开内容。');
 }catch(e){message('localStatus',e.message);}
}
async function useFile(){
 const files=Array.from($('publishFile').files||[]);if(!files.length)return;invalidate();$('publishPayload').value='';
 try{
  const a=account,c=$('publishCategory').value;assertAccount(a);let raw;
  if(c==='sticker'){
   if(!access.mediaEnabled)throw Error('表情包尚未开放');
   raw=await window.MaoCreatorMarketMedia.makeStickerPack(files);
  }else{
   const file=files[0],max=c==='theme'&&access.mediaEnabled?window.MaoCreatorMarketMedia.MAX_PAYLOAD_BYTES:96*1024;
   if(files.length!==1||file.size<1||file.size>max||!/\.json$/i.test(file.name))throw Error('仅接收额度内的 JSON 文件');
   raw=JSON.parse(await file.text());assertAccount(a);
   if(raw&&raw.format==='mao-theme-package'){
    if(!['theme','bubble'].includes(c)||raw.v!==2||!raw.manifest||!raw.manifest.parts||!Array.isArray(raw.assets)||raw.fontBinary||!Array.isArray(raw.manifest.assetIds))throw Error('主题格式或附件未开放，原作品保留');
    if(raw.assets.length){if(c!=='theme'||!access.mediaEnabled)throw Error('带图主题尚未开放；原作品保留');}
    else{
     if(raw.manifest.assetIds.length||Object.keys(raw).some(k=>!['format','v','manifest','assets'].includes(k))||Object.keys(raw.manifest.parts).some(k=>!['list','detail','bubble'].includes(k)))throw Error('此作品含未开放组分');
     raw=c==='theme'?raw.manifest.parts:raw.manifest.parts.bubble;
    }
   }
  }
  assertAccount(a);if($('publishCategory').value!==c||files.some((f,i)=>$('publishFile').files?.[i]!==f))throw Error('选择已变化，请重新读取');
  // Actual theme-media validation runs at preview (public name required), then again at submission/server.
  // File selection alone never uploads/installs; unsupported image types fail on preview without altering originals.
  if(!schema.isMedia(c,raw))raw=schema.validatePayload(c,raw);
  $('publishPayload').value=JSON.stringify(raw,null,2);mediaTextarea(schema.isMedia(c,raw));invalidate();$('payloadFold').open=false;message('selectionStatus','文件仅在本机载入，未发送。请校验并核对公开预览。');
 }catch(e){invalidate();$('publishPayload').value='';message('publishStatus',e.message||'文件格式无效');}
}
async function loadMembers(){
 try{
  const data=await api('/members'), list=$('memberList');clear(list);
  for(const x of data.members){const li=el('li');li.append(el('span','',x.accountId),btn('移除',async()=>{if(!window.confirm('移除后立即收回该成员共享权限并撤下其公开内容。确定？'))return;
   try{await api('/members',{accountId:x.accountId,approved:false});await loadMembers();await load();}catch(e){message('marketStatus',e.message);}
  },'subtle'));list.append(li);}
  if(!data.members.length)list.append(el('li','','目前仅创始人有权限，尚未添加任何其他成员。'));
 }catch(e){message('marketStatus',e.message);}
}
document.querySelectorAll('[data-view]').forEach(n=>n.addEventListener('click',()=>{view=n.dataset.view;$('myMenu').open=false;load();}));
document.querySelectorAll('[data-category]').forEach(n=>n.addEventListener('click',()=>{category=n.dataset.category;load();}));
$('reload').addEventListener('click',()=>load());
$('nextPage').addEventListener('click',()=>load(true));
if(typeof IntersectionObserver==='function'){new IntersectionObserver(records=>{if(records.some(r=>r.isIntersecting)&&!$('nextPage').hidden&&!loading&&!document.hidden)load(true);},{rootMargin:'120px'}).observe($('nextPage'));}
let searchTimer; $('marketSearch').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{query=$('marketSearch').value.trim().slice(0,64);view='items';load();},280);});
$('detailClose').addEventListener('click',()=>{$('marketDetail').close();});
$('marketDetail').addEventListener('close',()=>{detailSeq++;clear($('detailBody'));});
$('publishOpen').addEventListener('click',()=>{if(!$('publishDialog').open){setCategory();$('publishDialog').showModal();}});
$('publishClose').addEventListener('click',()=>$('publishDialog').close());
$('publishCategory').addEventListener('change',setCategory);
['publishName','publishAuthor','publishDesc','publishPayload'].forEach(id=>$(id).addEventListener('input',invalidate));
$('selectLocal').addEventListener('click',chooseLocal);
$('localList').addEventListener('change',()=>{$('localUse').disabled=!$('localList').value;});
$('localUse').addEventListener('click',useLocal);
$('publishFile').addEventListener('change',useFile);
$('previewCheck').addEventListener('click',readPreview);
$('publishConsent').addEventListener('change',()=>{$('publishSubmit').disabled=!draftSnapshot||!$('publishConsent').checked;});
$('publishForm').addEventListener('submit',async e=>{
 e.preventDefault();if(busy)return;
 busy=true;$('publishSubmit').disabled=true;
 try{
  const captured=snapshot(),form=JSON.stringify(captured);const v=await schema.validateSubmissionAsync(captured,!!access.mediaEnabled);assertAccount();if(JSON.stringify(snapshot())!==form)throw Error('表单已改变，请重新预览');
  if(!draftSnapshot||JSON.stringify(v)!==draftSnapshot||!$('publishConsent').checked)throw Error('请重新确认完整预览及授权');
  const result=await api('/items',v);$('publishDialog').close();$('publishForm').reset();invalidate();view='mine';category='all';await load();message('marketStatus','已提交审核，审核通过前其他成员不可见。');
  return result;
 }catch(e){message('publishStatus',e.message);}
 finally{busy=false;$('publishSubmit').disabled=!draftSnapshot||!$('publishConsent').checked;}
});
function jumpFold(id){$('myMenu').open=false;const n=$(id);n.open=true;n.querySelector('summary')?.focus({preventScroll:true});n.scrollIntoView({block:'start'});}
$('memberManage').addEventListener('click',()=>jumpFold('membership'));
$('releaseManage').addEventListener('click',()=>jumpFold('releaseNote'));
$('memberRefresh').addEventListener('click',loadMembers);
$('membership').addEventListener('toggle',()=>{if($('membership').open)loadMembers();});
$('memberGrant').addEventListener('click',async()=>{
 const id=$('memberId').value.trim();if(!/^MAO-[A-Z0-9]{12,24}$/.test(id)){message('marketStatus','请输入有效的现有内测账号编号');return;}
 if(!window.confirm('请确认这是现有内测成员且已获你明确同意。授权该账号共享与使用资源？'))return;
 try{await api('/members',{accountId:id,approved:true});$('memberId').value='';await loadMembers();message('marketStatus','已授权该指定账号。');}catch(e){message('marketStatus',e.message);}
});
setCategory();init();
})();
