(function(){
'use strict';
var api=window.MaoMessageCardStyle,$=function(id){return document.getElementById(id);},kind='redpacket',scope='global',drafts=new Map(),previewKeys=[],imageTarget=null,previewAsset=null,previewImageIdentity='',previewImageEpoch=0,previewImageKind='',frameNotes=new Map(),imageUploads=new Map();
var groups=[['头像框与动态气泡',['myAvatarFrame','partnerAvatarFrame','myBubbleMotion','partnerBubbleMotion']],['文字 · 独立贴纸与边框',api.layerSlots.filter(k=>k.indexOf('Bubble')>=0)],['语音 · 独立贴纸与边框',api.layerSlots.filter(k=>k.indexOf('Voice')>=0)],['交易',['redpacket','transfer','gift','family']],['聊天',['voice','heart','image','sticker','narration']],['生活与群聊',['file','music','location','anniversary','card','todo','momentShare','gameResult','poll','chain']]];
var params=new URLSearchParams(location.search),requestedKind=params.get('kind');
// Workbench only: start folded, and let a painted specimen open its associated
// parameter group by touch or keyboard. The standalone editor and real chat
// hit targets are unchanged. No forced always-open panel or recurring work.
if(params.get('workbench')==='1'){
 var stage=$('mao-card-preview');stage.tabIndex=0;stage.setAttribute('role','button');stage.setAttribute('aria-label','组件实时样式预览；点按打开对应样式参数');$('cardPreviewHint').textContent='点预览编辑 · 样式示例';
 function selectPreview(event){
   var detailed=event.target&&event.target.closest&&event.target.closest('.ptop,.amount,.pfoot,.ticket-title,.ticket-foot,.r11-voice-transcript,.chat-heart-entry');
   var section=$(detailed?'cardAdvancedSection':'cardBasicSection');section.open=true;
   section.querySelector('summary').scrollIntoView({block:'start',behavior:'auto'});
 }
 stage.addEventListener('click',selectPreview);
 stage.addEventListener('keydown',function(event){if(event.key==='Enter'||event.key===' '){event.preventDefault();selectPreview(event);}});
}
var decorationWorkspace=params.get('workbench')==='1'&&!!requestedKind&&Object.hasOwn(api.types,requestedKind)&&api.decoration(requestedKind);
if(decorationWorkspace){groups=groups.slice(0,3);document.documentElement.dataset.cardDecorationWorkspace='1';document.querySelector('.card-title h1').textContent='头像框与动态气泡';}

groups.forEach(function(group){var o=document.createElement('optgroup');o.label=group[0];group[1].forEach(function(k){var option=document.createElement('option');option.value=k;option.textContent=api.types[k].label;o.appendChild(option);});$('cardKind').appendChild(o);});
function loadScopes(key,type){try{var rows=JSON.parse(localStorage.getItem(key)||'[]');if(!Array.isArray(rows))return;rows.forEach(function(row){if(!row||row.id==null)return;var id=String(row.id),name=row.groupName||row.name||row.title;if(!name)return;var opt=document.createElement('option');opt.value=type+':'+id;opt.textContent=(type==='group'?'群聊 · ':'')+String(name);$('cardScope').appendChild(opt);});}catch(_){}}
if(requestedKind&&Object.hasOwn(api.types,requestedKind))kind=requestedKind;
$('cardKind').value=kind;loadScopes('ai_custom_characters','role');loadScopes('phone_groups','group');
// Advanced text editor passes only an existing role's identity; never silently
// switch a requested scoped edit to global when the role is not available.
var requestedRole=params.get('roleId');
if(params.get('from')==='advanced'&&requestedRole){var option=Array.from($('cardScope').options).find(function(o){return o.value==='role:'+requestedRole;});if(option){scope=option.value;$('cardScope').value=scope;}else {scope='role:'+requestedRole;var unavailable=document.createElement('option');unavailable.value=scope;unavailable.textContent='角色不可用 · 请重新选择';unavailable.disabled=true;$('cardScope').appendChild(unavailable);$('cardScope').value=scope;}}
if(decorationWorkspace){
 var rail=$('cardDecorationRail');rail.hidden=false;
 $('cardKindRow').hidden=true;
 groups[0][1].forEach(function(k){var button=document.createElement('button');button.type='button';button.dataset.decorationKind=k;button.textContent=api.types[k].label;button.setAttribute('aria-pressed',String(k===kind));button.addEventListener('click',function(){$('cardKind').value=k;$('cardKind').dispatchEvent(new Event('change',{bubbles:true}));});rail.append(button);});
 var layerPanel=node('details','card-layer-choice'),legend=node('summary','','独立贴纸 / 九宫格边框'),select=node('select');select.id='cardLayerKind';select.setAttribute('aria-label','选择独立装饰图层');var blank=node('option','','请选择装饰图层');blank.value='';blank.disabled=true;select.append(blank);
 groups.slice(1).forEach(function(group){var list=document.createElement('optgroup');list.label=group[0];group[1].forEach(function(k){var option=node('option','',api.types[k].label);option.value=k;list.append(option);});select.append(list);});
 layerPanel.append(legend,select,node('p','card-note','同一方向可叠加两张贴纸与一张边框。逐层应用；预览同时显示当前草稿和已应用的同侧图层。'));rail.after(layerPanel);layerPanel.open=api.isLayer(kind);select.value=api.isLayer(kind)?kind:'';
 select.addEventListener('change',function(){$('cardKind').value=select.value;$('cardKind').dispatchEvent(new Event('change',{bubbles:true}));});
}

function target(){var i=scope.indexOf(':');return i<0?{type:'global',id:''}:{type:scope.slice(0,i),id:scope.slice(i+1)};}
function key(){return JSON.stringify([kind,scope]);}
function current(){if(!drafts.has(key())){var t=target(),own=api.entry(kind,t.type,t.id),effective=api.resolve(kind,t.type,t.id);drafts.set(key(),Object.assign({},own?(own.enabled?own.values:api.defaults(kind)):effective||api.defaults(kind)));}return drafts.get(key());}
function status(msg){$('cardStatus').textContent=msg;}
// Code exchange is scoped to the current in-memory component draft. It is
// intentionally separate from api.save()/inherit() and the image upload path.
var exchange=window.MaoMessageCardExchange,exchangeTexts=new Map(),exchangeAccount=null,exchangeFileLease=null,exchangeDownloads=new Map();
function codeStatus(msg){$('cardCodeStatus').textContent=msg;}
function exchangeReady(){var a=window.__MAO_ACCOUNT_SCOPE__;
 var option=$('cardScope').selectedOptions[0];
 if(!a||a.ready!==true||typeof a.accountId!=='string'||!a.accountId||!option||option.disabled||option.value!==scope)return false;
 if(exchangeAccount===null)exchangeAccount=a.accountId;
 return exchangeAccount===a.accountId;
}
function codeLease(){return exchangeReady()?{account:exchangeAccount,key:key(),kind:kind,draft:current()}:null;}
function codeLeaseMatches(lease){return !!(lease&&exchangeReady()&&lease.account===exchangeAccount&&lease.key===key()&&lease.kind===kind&&lease.draft===current());}
function supportsComponentCSS(kind){return typeof exchange?.supportsCSS==='function'?exchange.supportsCSS(kind):api.isLayer(kind);}
function portableDraft(css){if(!exchangeReady()||!exchange)return {ok:false,error:'账号或样式工具未就绪，请重新进入编辑器。'};return css?exchange.encodeCSS(kind,current()):exchange.encode(kind,current());}
function syncCode(){
 if(!exchangeReady()){codeInput.show('',true);codeStatus('账号未就绪或已切换，请重新进入编辑器。');return;}
 var entry=exchangeTexts.get(key());codeInput.show(entry?entry.text:'',!!(entry&&entry.valid));
 if(entry&&!entry.valid)codeInput.flush();else codeStatus(entry?'预览已更新，确认后应用。':'在此粘贴 AI 返回的代码，自动预览。');
}
function readCode(css){var result=portableDraft(css===true);if(!result.ok){codeStatus(result.error);return;}exchangeTexts.set(key(),{text:result.source,valid:true});codeInput.show(result.source,true);codeStatus('当前样式代码，可直接复制或替换。');}
function loadCode(source,lease){
 if(!codeLeaseMatches(lease)){codeStatus('组件、范围或草稿已变更；未覆盖当前参数。');return false;}
 var checked=exchange.decode(kind,source,current());if(!checked.ok){exchangeTexts.set(key(),{text:$('cardCode').value,valid:false});codeStatus(checked.error+' 原草稿保留。');return false;}
 drafts.set(key(),checked.values);exchangeTexts.set(key(),{text:$('cardCode').value,valid:true});renderFields();renderStyle();renderState();status('草稿已更改，尚未应用。');codeStatus('已载入 '+checked.count+' 项 · 预览已更新，确认后应用。');return true;
}
var codeInput=window.MaoWorkbenchCodeInput.attach({field:$('cardCode'),paste:$('cardCodeLoad'),ready:exchangeReady,lease:function(){return exchangeAccount+'|'+key();},status:function(message){if(!$('cardCode').value.trim())exchangeTexts.delete(key());codeStatus(message);},parse:function(source){return loadCode(source,codeLease());}});
$('cardExchange').addEventListener('toggle',function(){if(this.open){document.documentElement.dataset.codeMode='1';syncCode();}else{delete document.documentElement.dataset.codeMode;codeInput.flush();}});
$('cardCodeRead').addEventListener('click',function(){readCode(false);});$('cardCodeReadCSS').addEventListener('click',function(){readCode(true);});
async function copyCode(css){var lease=codeLease(),result=portableDraft(css);if(!lease||!result.ok){codeStatus(result.error||'账号未就绪。');return;}
 var copied=false;try{if(!navigator.clipboard||!navigator.clipboard.writeText)throw Error();await navigator.clipboard.writeText(result.source);copied=true;}catch(_){
  if(!codeLeaseMatches(lease))return;
  var input=document.createElement('textarea');input.value=result.source;input.readOnly=true;input.style.cssText='position:fixed;left:0;top:0;opacity:0;pointer-events:none';document.body.append(input);input.select();try{copied=document.execCommand('copy');}catch(e){}finally{input.remove();}
 }
 if(codeLeaseMatches(lease))codeStatus(copied?'已复制，可以发给 AI。':'浏览器不允许自动复制，可点「查看当前代码」后长按复制。');
}
$('cardCodeCopy').addEventListener('click',function(){copyCode(false);});$('cardCodeCopyCSS').addEventListener('click',function(){copyCode(true);});
$('cardCodeImport').addEventListener('click',function(){exchangeFileLease=codeLease();if(!exchangeFileLease){codeStatus('账号未就绪，未打开文件。');return;}$('cardCodeFile').click();});
$('cardCodeFile').addEventListener('change',async function(){var file=this.files&&this.files[0],lease=exchangeFileLease||codeLease();this.value='';exchangeFileLease=null;if(!file)return;
 if(!codeLeaseMatches(lease)){codeStatus('组件、范围或草稿已变更；未导入。');return;}
 if(!(supportsComponentCSS(kind)?/\.(?:json|txt|css)$/i:/\.(?:json|txt)$/i).test(file.name)||file.size>exchange.LIMIT){codeStatus('请选择 16 KiB 以内的 JSON、TXT 或适用的组件 CSS 样式代码。');return;}
 try{var bytes=typeof file.arrayBuffer==='function'?await file.arrayBuffer():await new Promise(function(resolve,reject){var reader=new FileReader();reader.onload=function(){resolve(reader.result);};reader.onerror=reject;reader.readAsArrayBuffer(file);});
  var source=new TextDecoder('utf-8',{fatal:true}).decode(bytes);if(!codeLeaseMatches(lease))return;codeInput.show(source,false);codeInput.flush();
 }catch(_){if(codeLeaseMatches(lease))codeStatus('文件读取失败或不是有效 UTF-8；当前草稿保留。');}
});
function releaseCodeDownload(url){if(!exchangeDownloads.has(url))return;clearTimeout(exchangeDownloads.get(url));exchangeDownloads.delete(url);URL.revokeObjectURL(url);}
window.addEventListener('pagehide',function(){Array.from(exchangeDownloads.keys()).forEach(releaseCodeDownload);});
function downloadCode(css){var result=portableDraft(css);if(!result.ok){codeStatus(result.error);return;}
 var link=document.createElement('a');if(!('download' in link)||typeof URL.createObjectURL!=='function'){codeStatus('当前浏览器不支持下载，请复制当前代码。');return;}
 var url;try{url=URL.createObjectURL(new Blob([result.source],{type:css?'text/css;charset=utf-8':'application/json;charset=utf-8'}));link.href=url;link.download=result.filename;link.hidden=true;document.body.append(link);link.click();link.remove();exchangeDownloads.set(url,setTimeout(function(){releaseCodeDownload(url);},1500));codeStatus('已导出当前预览参数；不包含本机图片。');}catch(_){link.remove();if(url)URL.revokeObjectURL(url);codeStatus('下载失败，可复制当前代码。');}
}
$('cardCodeExport').addEventListener('click',function(){downloadCode(false);});$('cardCodeExportCSS').addEventListener('click',function(){downloadCode(true);});
var simple=new Set(['background','color','opacity','fontSize','width','radius','imageOpacity','imageScale','frameColor','frameWidth','avatarShape','avatarScale','holeMode','holeSize','anchor','sizePx','slicePct','edgePx','fillMode','baseMode','baseColor','baseOpacity','baseRadius']);
var labels={solid:'实线',dashed:'虚线',dotted:'点线',double:'双线',original:'原样',circle:'圆形',square:'正方形',rounded:'圆角方形',none:'关闭 / 原图','top-left':'左上','top-right':'右上','bottom-left':'左下','bottom-right':'右下','top-center':'上方居中','bottom-center':'下方居中',outline:'只显示边框',fill:'保留中心图案',fitted:'完整填满边框'};
function isFrame(){return kind.endsWith('AvatarFrame');}
var frameHelp='框图保留原比例和边缘；头像本体与框图分别缩放。透明中心仅改变预览与聊天显示，不改原图。';
function frameNotice(message){frameNotes.set(key(),message);var e=$('cardFrameNotice');if(e)e.textContent=message;}
// A ready-made frame creates only a scoped, local draft. A late image result
// cannot apply to another account, scope, or replaced draft.
function drawFrameGallery(){
 var gallery=$('framePresetGallery');gallery.replaceChildren();gallery.hidden=params.get('workbench')!=='1'||!isFrame()||!window.MaoFramePresets;if(gallery.hidden)return;
 gallery.append(node('p','frame-gallery-title','直接选一个头像框'));
 var row=node('div','frame-gallery-row');window.MaoFramePresets.items.forEach(function(p){
  var btn=node('button','frame-gallery-option');btn.type='button';btn.dataset.frameArt=p.id;var art=node('span','frame-gallery-thumb'),body=node('span','frame-gallery-avatar'),img=node('img');img.alt='';img.src=MaoFramePresets.uri(p);art.append(body,img);btn.append(art,node('span','',p.name));
  btn.addEventListener('click',function(){if(!exchangeReady()){status('请先选择有效的账号与范围。');return;}var t={draftKey:key(),kind:kind,account:window.__MAO_ACCOUNT_SCOPE__.accountId};var token={};imageUploads.set(t.draftKey,token);status('正在本机准备头像框…');
   MaoFramePresets.file(p).then(function(f){return api.ensureAssets().then(function(a){if(!a||window.__MAO_ACCOUNT_SCOPE__?.accountId!==t.account||imageUploads.get(t.draftKey)!==token)throw new Error('当前草稿已更改');return a.uploadDecorationDetails(f,'cards.'+t.kind+'Image');});}).then(function(r){if(window.__MAO_ACCOUNT_SCOPE__?.accountId!==t.account||imageUploads.get(t.draftKey)!==token)return;var currentDraft=drafts.get(t.draftKey)||api.defaults(t.kind);var updated=api.clean(t.kind,Object.assign({},currentDraft,{image:r.assetId,avatarShape:'circle',avatarScale:100,imageScale:138,imageOpacity:100,imageX:0,imageY:0,holeMode:'none',frameWidth:0}));if(!updated)throw new Error('头像框参数无效');drafts.set(t.draftKey,updated);frameNotes.set(t.draftKey,'原创透明框，已适配头像轮廓，可在基础样式继续调整。');if(t.draftKey===key()){renderFields();renderStyle();status('已预览「'+p.name+'」，点击应用到聊天才保存。');}}).catch(function(e){if(t.draftKey===key()&&imageUploads.get(t.draftKey)===token)status(e.message||'头像框准备失败');}).finally(function(){if(imageUploads.get(t.draftKey)===token)imageUploads.delete(t.draftKey);});
  });row.append(btn);
 });gallery.append(row,node('p','card-note','选择即预览，也可以在基础样式上传自己的透明框图。'));
}
function framePreset(b){
 var wrap=node('div','card-frame-presets'),label=node('span','card-frame-label','快速搭配'),hint=node('p','card-note','智能适配原比例；选择外观或手动细调。圆孔 / 方孔为主动开孔，可关闭恢复原图。'),actions=node('div','card-frame-preset-grid');
 var presets=[
  ['smart','智能适配',{avatarScale:100,imageScale:120,imageX:0,imageY:0}],
  ['original','原样',{avatarShape:'original',avatarScale:100,imageScale:100,holeMode:'none'}],
  ['circle','圆形头像',{avatarShape:'circle',avatarScale:100}],
  ['square','正方形头像',{avatarShape:'square',avatarScale:100}],
  ['rounded','圆角头像',{avatarShape:'rounded',avatarScale:100}],
  ['circle-hole','圆孔框',{holeMode:'circle',holeSize:78,avatarShape:'circle',imageScale:120,imageX:0,imageY:0,imageOpacity:100}],
  ['square-hole','方孔框',{holeMode:'square',holeSize:78,avatarShape:'square',imageScale:120,imageX:0,imageY:0,imageOpacity:100}],
  ['restore-hole','关闭透明孔',{holeMode:'none'}]
 ];
 presets.forEach(function(p){var button=node('button','',p[1]);button.type='button';button.dataset.framePreset=p[0];button.addEventListener('click',function(){var v=api.clean(kind,Object.assign({},current(),p[2]));if(!v)return;drafts.set(key(),v);renderFields();renderStyle();status(p[0].includes('hole')?(p[0]==='restore-hole'?'已关闭透明中心，原图完整保留。':'已在草稿打开透明中心，原图完整保留，确认后应用。'):'已调整头像框草稿，确认后应用。');});actions.appendChild(button);});
 wrap.append(label,actions,hint);b.appendChild(wrap);
}
function renderFields(){var b=$('cardBasic'),a=$('cardAdvanced');b.querySelectorAll('input[type=range]').forEach(function(el){window.MaoWorkbenchSlider?.cancel(el);});a.querySelectorAll('input[type=range]').forEach(function(el){window.MaoWorkbenchSlider?.cancel(el);});b.replaceChildren();a.replaceChildren();
 var v=current(),fields=api.types[kind].fields;
 var order=isFrame()?['image','avatarShape','avatarScale','imageScale','imageOpacity','holeMode','holeSize','frameColor','frameWidth','imageX','imageY']:Object.keys(fields);
 order.forEach(function(k){var spec=fields[k],wrap=document.createElement('div'),label=document.createElement('label'),output=document.createElement('output'),input=document.createElement(spec[0]==='choice'?'select':'input');
  wrap.className='card-field';if(['baseColor','baseOpacity','baseRadius'].includes(k)&&v.baseMode!=='fitted')wrap.hidden=true;input.id='card-edit-'+k;label.htmlFor=input.id;label.textContent=spec[0]==='number'?spec[4]:spec[0]==='choice'?spec[3]:spec[2];if(isFrame()&&k==='imageScale')label.textContent='框图缩放';
  if(spec[0]==='asset'){wrap.classList.add('card-asset-field');output.textContent=v[k]?'已选择':'未设置';label.appendChild(output);var actions=document.createElement('div');actions.className='card-asset-actions';var upload=node('button','',v[k]?'更换':'上传图片'),clear=node('button','','移除');upload.type=clear.type='button';clear.disabled=!v[k];upload.id='card-upload-image';clear.id='card-clear-image';label.htmlFor=upload.id;
   upload.addEventListener('click',function(){imageTarget={draftKey:key(),kind:kind,scope:scope,account:window.__MAO_ACCOUNT_SCOPE__?.accountId};$('cardImageFile').click();});clear.addEventListener('click',function(){var now=Object.assign({},current(),{image:''});drafts.set(key(),now);imageUploads.delete(key());frameNotes.delete(key());renderFields();renderStyle();status('已从草稿移除图片，尚未应用。');});actions.append(upload,clear);wrap.append(label,actions);if(isFrame()){var note=node('p','card-note card-frame-note',frameNotes.get(key())||'PNG / JPG / WebP 静态图自动适配至512px。没有透明像素的图会遮挡头像，可选择透明中心或调整浓度。');note.id='cardFrameNotice';note.setAttribute('aria-live','polite');wrap.appendChild(note);}(api.decoration(kind)?b:a).appendChild(wrap);if(isFrame())framePreset(b);return;}
  if(spec[0]==='choice')spec[2].forEach(function(x){var option=document.createElement('option');option.value=x;option.textContent=k==='holeMode'?({none:'关闭 / 原图',circle:'圆形透明孔',square:'方形透明孔'}[x]||x):k==='baseMode'?({original:'保留原气泡底色',fitted:'完整填满边框'}[x]||x):(labels[x]||x);input.appendChild(option);});
  else if(spec[0]==='color')input.type='color';else{input.type='range';input.min=spec[2];input.max=spec[3];input.step=1;}
  input.value=String(v[k]);output.textContent=display(k,spec,v[k]);label.appendChild(output);wrap.append(label,input);(simple.has(k)?b:a).appendChild(wrap);
  input.addEventListener(spec[0]==='choice'?'change':'input',function(){var candidate=spec[0]==='number'?Number(input.value):input.value,updated=Object.assign({},current());updated[k]=candidate;var checked=api.clean(kind,updated);if(!checked)return;drafts.set(key(),checked);output.textContent=display(k,spec,checked[k]);if(k==='baseMode')renderFields();renderStyle();status('草稿已更改，尚未应用。');});
  if(input.type==='range')window.MaoWorkbenchSlider?.install(input);
 });
}
function display(k,spec,v){return spec[0]==='choice'?(labels[v]||v):spec[0]==='number'?(['opacity','imageOpacity','imageScale','imageX','imageY','avatarScale','holeSize','slicePct','baseOpacity'].includes(k)?v+'%':v+'px'):v;}
function node(tag,cls,text){var el=document.createElement(tag);el.className=cls||'';if(text!==undefined)el.textContent=text;return el;}
function renderSample(){var sample=$('cardSample');sample.replaceChildren();var el;
 if(api.isLayer(kind)){
  el=node('div','mao-layer-samples '+(kind.startsWith('my')?'mine':'other'));
  var voice=kind.indexOf('Voice')>=0;
  ['来啦！','再试一条比较长的消息，贴纸大小和四角边框依旧保持原样。'].forEach(function(text,i){
    var bubble=node('div','mao-layer-preview '+(voice?'voice-note':'msg-body')+(i?' long':' short'),voice?(i?'▌ ▌ ▌ ▌ ▌　 32″':'▌ ▌ ▌　 8″'):text);el.append(bubble);
  });
 }
 else if(api.decoration(kind)){var frame=kind.endsWith('Frame');el=node('div',frame?'chat-avatar-mini mao-decor-preview':'msg-body mao-decor-preview',frame?'':'听见了吗？今天的风很轻。');el.dataset.previewKind=kind;if(frame){var photo=node('span','photo');photo.style.cssText='display:block;width:100%;height:100%;background:#dedede';el.append(photo);}}
 else if(kind==='redpacket'||kind==='transfer'){el=node('div','packet'+(kind==='transfer'?' transfer':''));el.append(node('div','ptop',kind==='transfer'?'TRANSFER / 转账':'RED PACKET / 红包'),node('span','amount','¥ 52.00'));if(kind==='redpacket')el.appendChild(node('span','tear'));var foot=node('div','pfoot');foot.append(node('span','','FROM: 示例'),node('span','','[ 未领取 ]'));el.appendChild(foot);}
 else if(['gift','family','file','music'].includes(kind)){var classes={gift:'gift-ticket',family:'family',file:'file-ticket',music:'music-ticket'};el=node('div','ticket '+classes[kind]);el.append(node('span','ticket-title',api.types[kind].label.toUpperCase()),node('span','ticket-main',{gift:'「一束花」',family:'亲属卡额度 ¥ 100',file:'文档.pdf',music:'《夜曲》'}[kind]));var foot=node('div','ticket-foot');foot.append(node('span','','示例'),node('span','','[ '+(kind==='gift'?'已发送':kind==='family'?'去激活':kind==='file'?'查看':'一起听')+' ]'));el.appendChild(foot);}
 else if(kind==='voice'){el=node('div','specimen-voice');var voice=node('div','voice-note');voice.append(node('span','r13-voice-marks','| | | | |'),node('span','','8"'));el.append(voice,node('div','r11-voice-transcript','[ TRANSCRIPT ] 语音转写示例'));}
 else if(kind==='heart'){el=node('div','specimen-voice');el.append(node('span','chat-heart-entry','查看心声'),node('span','inner-voice','******'));}
 else if(kind==='image'){el=node('div','paperpic');el.appendChild(node('div','photo'));}
 else if(kind==='sticker'){el=node('div','sticker-image','✳');}
 else if(kind==='location'){el=node('div','location-slip');el.append(node('span','loc-title','图书馆'),node('span','loc-coord','位置示例'));}
 else if(kind==='anniversary'){el=node('div','anniversary');el.append(node('span','anni-date','12.23'),node('span','anni-label','[ 纪念日 ]'));}
 else if(kind==='narration'){el=node('div','narration','窗外的光慢慢落下来。');}
 else if(['card','todo','momentShare','gameResult'].includes(kind)){el=node('div','b2-slip mao-card-'+kind);el.append(node('span','b2-kicker',api.types[kind].label),node('span','b2-main','示例记录'),node('span','b2-foot','[ VIEW ]'));}
 else{el=node('div','interaction-paper mao-card-'+kind);el.append(node('span','mono',kind==='poll'?'POLL / 群投票':'CHAIN / 群接龙'),node('p','','周末计划'),node('div','sub','[ 进行中 ]'));}
 sample.appendChild(el);renderStyle();}
function renderStyle(){var root=document.documentElement,vars=api.variables(kind,current());previewKeys.forEach(function(k){root.style.removeProperty(k)});Object.keys(vars).forEach(function(k){root.style.setProperty(k,vars[k]);});previewKeys=Object.keys(vars);root.setAttribute('data-mao-card-custom',kind);api.avatarShapes(root,{[kind]:current()});if(api.isLayer(kind)){paintLayerBase();renderLayerPreview();}else renderImagePreview();}
var previewLayers=new Map(),layerPreviewEpoch=0;
function syncPreviewFill(){ $('cardSample').querySelectorAll('.mao-layer-preview').forEach(function(el){if(el.querySelector('.mao-slice-frame[data-slice-base="fitted"]'))el.setAttribute('data-mao-fitted-fill','1');else el.removeAttribute('data-mao-fitted-fill');});}
function releaseLayerPreview(){layerPreviewEpoch++;previewLayers.forEach(function(r){if(r.url)URL.revokeObjectURL(r.url);r.nodes?.forEach(function(n){if(n.tagName==='IMG')n.removeAttribute('src');n.remove();});});previewLayers.clear();syncPreviewFill();}
function paintLayerBase(){var t=target(),voice=kind.indexOf('Voice')>=0,base=voice?api.resolve('voice',t.type,t.id):window.MaoBubbleStyle?.resolve(t.type,t.id),prefix=kind.startsWith('my')?'myBubble':'partnerBubble';
 $('cardSample').querySelectorAll('.mao-layer-preview').forEach(function(el){
  if(!base)return;var color=voice?base.background:base[prefix+'Bg'],opacity=voice?base.opacity:base[prefix+'Opacity'],text=voice?base.color:base[prefix+'Color'];
  if(/^#[0-9A-F]{6}$/i.test(color)&&Number.isFinite(opacity))el.style.backgroundColor='rgba('+[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)).join(',')+','+opacity/100+')';
  if(/^#[0-9A-F]{6}$/i.test(text))el.style.color=text;
  if(voice){el.style.borderRadius=base.radius+'px';el.style.border=base.borderWidth+'px '+base.borderStyle+' '+base.borderColor;}
  else el.style.borderRadius=['TL','TR','BR','BL'].map(c=>base[prefix+'Radius'+c]+'px').join(' ');
 });
}
function updateLayerNodes(k,r,v){
 if(!r.url)return;
 var hosts=Array.from($('cardSample').querySelectorAll('.mao-layer-preview'));
 if(api.isSlice(k)||r.nodes?.length!==hosts.length||r.nodes.some(function(n,i){return !hosts[i].contains(n);})){r.nodes?.forEach(n=>{if(n.tagName==='IMG')n.removeAttribute('src');n.remove();});r.nodes=[];hosts.forEach(function(host){var n=api.createLayer(k,v,r.url);if(!n)return;host.append(n);if(n.tagName==='IMG')n.src=r.url;r.nodes.push(n);});syncPreviewFill();return;}
 r.nodes.forEach(function(n){var spec=api.createLayer(k,v,r.url);if(!spec)return;n.style.cssText=spec.style.cssText;if(spec.dataset.anchor)n.dataset.anchor=spec.dataset.anchor;if(spec.dataset.sliceFill)n.dataset.sliceFill=spec.dataset.sliceFill;});
}
function renderLayerPreview(){if(!api.isLayer(kind)||!previewVisible||document.hidden||!window.__MAO_ACCOUNT_SCOPE__?.ready){releaseLayerPreview();return;}
 var account=window.__MAO_ACCOUNT_SCOPE__.accountId,epoch=layerPreviewEpoch,t=target(),layers=new Map();
 api.relatedLayers(kind).forEach(function(k){var id=JSON.stringify([k,scope]),v=k===kind?current():(drafts.get(id)||api.resolve(k,t.type,t.id));if(v?.image&&(v.imageOpacity>0||api.isSlice(k)&&v.baseMode==='fitted'&&v.baseOpacity>0))layers.set(k,v);});
 Array.from(previewLayers.entries()).forEach(function(pair){var k=pair[0],r=pair[1];if(layers.get(k)?.image!==r.id){if(r.url)URL.revokeObjectURL(r.url);r.nodes?.forEach(n=>{if(n.tagName==='IMG')n.removeAttribute('src');n.remove();});previewLayers.delete(k);}});syncPreviewFill();
 layers.forEach(function(v,k){var r=previewLayers.get(k);if(r){r.values=v;updateLayerNodes(k,r,v);return;}r={id:v.image,values:v,nodes:[],url:null};previewLayers.set(k,r);
  api.ensureAssets().then(a=>a?.decorativeBlob(v.image)).then(function(asset){
   if(!asset||epoch!==layerPreviewEpoch||previewLayers.get(k)!==r||document.hidden||!previewVisible||window.__MAO_ACCOUNT_SCOPE__?.accountId!==account||(api.isSlice(k)&&(asset.info.animated||!['image/png','image/webp'].includes(asset.blob.type))||asset.info.animated&&matchMedia('(prefers-reduced-motion: reduce)').matches))return;
   r.url=URL.createObjectURL(asset.blob);updateLayerNodes(k,r,r.values);
  }).catch(function(){});
 });
}
function releasePreviewImage(){releaseLayerPreview();if(!previewImageIdentity&&!previewAsset)return;previewImageEpoch++;if(previewAsset)previewAsset.revoke();previewAsset=null;previewImageIdentity='';var root=document.documentElement;var old=$('cardSample').querySelector('.mao-chat-decoration');if(old){old.removeAttribute('src');old.remove();}root.removeAttribute('data-mao-card-images');if(previewImageKind)root.style.removeProperty('--mao-card-'+previewImageKind+'-image-url');previewImageKind='';}
var previewVisible=true,previewIO=null;
function renderImagePreview(){if(api.isLayer(kind)){renderLayerPreview();return;}var root=document.documentElement,id=current().image,account=window.__MAO_ACCOUNT_SCOPE__?.accountId;if(!id||!account||document.hidden||api.decoration(kind)&&(!previewVisible||current().imageOpacity===0)){releasePreviewImage();return;}var identity=[account,kind,id].join('|');if(identity===previewImageIdentity)return;releasePreviewImage();previewImageIdentity=identity;var epoch=previewImageEpoch,chosen=kind;previewImageKind=chosen;
 api.ensureAssets().then(async function(a){if(!a||epoch!==previewImageEpoch||document.hidden||api.decoration(chosen)&&!previewVisible)return null;if(!api.decoration(chosen))return a.resolve(id);var result=await a.decorativeBlob(id);if(!result||epoch!==previewImageEpoch||document.hidden||!previewVisible||result.info.animated&&matchMedia('(prefers-reduced-motion: reduce)').matches)return null;var url=URL.createObjectURL(result.blob);return {url:url,revoke:function(){URL.revokeObjectURL(url);},decorative:true,info:result.info};}).then(function(asset){if(!asset)return;if(epoch!==previewImageEpoch||document.hidden||api.decoration(chosen)&&!previewVisible||window.__MAO_ACCOUNT_SCOPE__?.accountId!==account){asset.revoke();return;}previewAsset=asset;if(asset.decorative){var el=$('cardSample').querySelector('.mao-decor-preview');if(!el){releasePreviewImage();return;}var img=node('img','mao-chat-decoration '+(chosen.endsWith('Frame')?'mao-avatar-frame':'mao-bubble-motion'));img.alt='';img.setAttribute('aria-hidden','true');img.draggable=false;el.append(img);img.onerror=function(){releasePreviewImage();status('装饰图无法预览');};if(chosen.endsWith('AvatarFrame')&&!asset.info.animated){img.onload=function(){
   if(epoch!==previewImageEpoch||chosen!==kind)return;
   try{var c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;var ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);var data=ctx.getImageData(0,0,c.width,c.height).data,opaque=true;
   for(var i=3;i<data.length;i+=4){if(data[i]<255){opaque=false;break;}}c.width=c.height=1;
   if(opaque)frameNotice('此图没有透明像素，原背景完整保留。可调低框图浓度，或主动选择透明中心。');
   else frameNotice('此图包含透明区域，透明像素与原比例均已保留。');
   }catch(_){}
 };}img.src=asset.url;return;}root.style.setProperty('--mao-card-'+chosen+'-image-url','url("'+asset.url.replace(/["\\]/g,'')+'")');root.setAttribute('data-mao-card-images',chosen);}).catch(function(){});
}
$('cardImageFile').addEventListener('change',function(){
 var file=this.files&&this.files[0],t=imageTarget;this.value='';imageTarget=null;if(!file||!t||!t.account)return;
 var token={};imageUploads.set(t.draftKey,token);status('正在读取图片…');
 if(t.draftKey===key()&&isFrame())frameNotice('正在本机检查图片、识别透明区域…');
 api.ensureAssets().then(function(a){
   if(!a||window.__MAO_ACCOUNT_SCOPE__?.accountId!==t.account)throw new Error('账号或素材仓库不可用');
   var slot='cards.'+t.kind+'Image';
   return t.kind.endsWith('AvatarFrame')?a.uploadDecorationDetails(file,slot):a.upload(file,slot).then(function(id){return {assetId:id};});
 }).then(function(result){
   if(window.__MAO_ACCOUNT_SCOPE__?.accountId!==t.account||imageUploads.get(t.draftKey)!==token)return;
   var v=Object.assign({},drafts.get(t.draftKey)||api.defaults(t.kind),{image:result.assetId});
   if(result.opaque){
     // This is only a display choice, not a destructive background operation.
     // Keep the avatar visible by default and tell the owner where to adjust.
     v.imageOpacity=Math.min(v.imageOpacity,45);
     frameNotes.set(t.draftKey,'此图没有透明像素，原背景完整保留；浓度已适配至不超过45%，可手动调节或打开透明中心。');
   }else if(t.kind.endsWith('AvatarFrame'))frameNotes.set(t.draftKey,result.resized?'已安全缩小图片并保留透明像素，未改变原比例。':'图片已适配，未修改原图。');
   drafts.set(t.draftKey,v);
   if(t.draftKey===key()){renderFields();renderStyle();status('图片已进入草稿'+(result.resized?' · 已自动缩小至'+result.width+'×'+result.height:'')+(result.opaque?' · 原图无透明像素，已降低框图浓度':'')+'，点击应用后才生效。');}
 }).catch(function(e){if(t.draftKey===key()&&imageUploads.get(t.draftKey)===token){status(e.message||'图片上传失败');if(isFrame())frameNotice(e.message||'图片上传失败');}}).finally(function(){if(imageUploads.get(t.draftKey)===token)imageUploads.delete(t.draftKey);});
});
document.addEventListener('visibilitychange',function(){if(document.hidden)releasePreviewImage();else renderImagePreview();});window.addEventListener('pagehide',releasePreviewImage);window.addEventListener('pageshow',renderImagePreview);
function renderState(){var t=target(),own=api.entry(kind,t.type,t.id),effective=api.resolve(kind,t.type,t.id);$('cardState').textContent=own?(own.enabled?'当前范围 / 已应用':'当前范围 / 已停用'):effective?'跟随全局 / 已应用':'原稿 / 未应用';$('cardInherit').hidden=t.type==='global';$('cardLegacy').hidden=!api.hasSaved(kind,t.type,t.id)&&!own;}
function draw(){ releasePreviewImage();var cssAvailable=supportsComponentCSS(kind);['cardCodeReadCSS','cardCodeCopyCSS','cardCodeExportCSS'].forEach(id=>$(id).hidden=!cssAvailable);$('cardCodeReadCSS').textContent=isFrame()?'查看头像框 CSS':'查看图层 CSS';$('cardCodeFile').accept=cssAvailable?'.json,.txt,.css,application/json,text/plain,text/css':'.json,.txt,application/json,text/plain';if(api.isLayer(kind))document.documentElement.dataset.cardLayer='1';else delete document.documentElement.dataset.cardLayer;if($('cardLayerKind')){$('cardLayerKind').value=api.isLayer(kind)?kind:'';if(api.isLayer(kind))$('cardLayerKind').closest('details').open=true;}if(isFrame())document.documentElement.setAttribute('data-card-avatar-frame','1');else document.documentElement.removeAttribute('data-card-avatar-frame');$('cardImageFile').accept=isFrame()?'image/png,image/jpeg,image/gif,image/webp':api.isSlice(kind)?'image/png,image/webp':api.decoration(kind)?'image/png,image/gif,image/webp':'image/png,image/jpeg,image/webp';$('cardDecorationHelp').textContent=isFrame()?'PNG / JPG / WebP 静态图最多 8 MiB / 4096px，本机自动缩小至512px；GIF / 动画 WebP 仍为 2 MiB、512px、60帧及总帧像素限制。'+frameHelp+'头像框显示需先开启对应聊天头像。':api.isSlice(kind)?'静态 PNG / WebP · 2 MiB，最长边 512px。四边切片与固定边角宽度独立；中心图案可选保留。若底色漏空，选完整填满边框，调整底色与圆角。仅改变图层，不更改消息文字。':api.isLayer(kind)?'PNG / GIF / WebP · 2 MiB，最长边 512px。固定像素与锚点，短长消息不拉伸，可调边框外位移。动画最多60帧，仅屏幕可见时播放。':'PNG / GIF / WebP · 2 MiB，最长边 512px；动画最多60帧。动态气泡不改变正文排版。仅屏幕可见时播放，系统减少动态效果时保留原样式。';$('cardDecorationHelp').hidden=!api.decoration(kind);$('cardBusinessHelp').hidden=api.decoration(kind);$('cardSpecimenName').textContent=api.types[kind].label;renderSample();renderFields();drawFrameGallery();renderState();status('');syncCode();}
$('cardKind').addEventListener('change',function(){codeInput.flush();kind=this.value;if(decorationWorkspace)$('cardDecorationRail').querySelectorAll('button').forEach(function(btn){btn.setAttribute('aria-pressed',String(btn.dataset.decorationKind===kind));});draw();});$('cardScope').addEventListener('change',function(){if($('cardCode').value.trim()&&codeInput.dirty())exchangeTexts.set(key(),{text:$('cardCode').value,valid:false});codeInput.cancel();scope=this.value;draw();});
$('cardLegacy').addEventListener('click',function(){var t=target();var own=api.entry(kind,t.type,t.id);drafts.set(key(),own?.values||api.legacy(kind,t.type,t.id));draw();status('已读取保存的兼容样式，确认后应用，不会自动改动聊天。');});
$('cardApply').addEventListener('click',function(){if(imageUploads.has(key())){status('图片正在准备，请稍候再应用。');return;}if(!codeInput.flush()){status('请先修正样式代码，未应用。');return;}if($('cardScope').selectedOptions[0]?.disabled){status('请选择可用角色。');return;}var t=target();if(api.save(kind,t.type,t.id,current(),true)){renderState();status('已应用当前类型与范围的样式。');}else status('未能保存。请检查账号或本机存储。');});
$('cardStop').addEventListener('click',function(){if($('cardScope').selectedOptions[0]?.disabled){status('请选择可用角色。');return;}var t=target();var saved=api.entry(kind,t.type,t.id);if(api.save(kind,t.type,t.id,saved?.values||current(),false)){imageUploads.delete(key());frameNotes.delete(key());drafts.set(key(),api.defaults(kind));exchangeTexts.delete(key());draw();status('已恢复当前组件初始样式；上次配置与素材保留。');}else status('未能保存。请检查账号或本机存储。');});
$('cardInherit').addEventListener('click',function(){if($('cardScope').selectedOptions[0]?.disabled){status('请选择可用角色。');return;}var t=target();if(api.inherit(kind,t.type,t.id)){drafts.delete(key());draw();status('已移除独立样式，恢复跟随全局。');}else status('未能保存。请检查账号或本机存储。');});
draw();if(window.IntersectionObserver){previewIO=new IntersectionObserver(function(entries){previewVisible=entries[0]?.isIntersecting===true;if(api.decoration(kind)){if(previewVisible)renderImagePreview();else releasePreviewImage();}});previewIO.observe($('mao-card-preview'));}matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change',function(){releasePreviewImage();renderImagePreview();});window.MaoWorkbenchPreview?.install({preview:'#mao-card-preview',controls:'#cardPreviewControls'});
})();
