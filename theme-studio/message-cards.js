(function(){
'use strict';
var api=window.MaoMessageCardStyle,$=function(id){return document.getElementById(id);},kind='redpacket',scope='global',drafts=new Map(),previewKeys=[],imageTarget=null,previewAsset=null,previewImageIdentity='',previewImageEpoch=0,previewImageKind='';
var groups=[['头像框与动态气泡',['myAvatarFrame','partnerAvatarFrame','myBubbleMotion','partnerBubbleMotion']],['交易',['redpacket','transfer','gift','family']],['聊天',['voice','heart','image','sticker','narration']],['生活与群聊',['file','music','location','anniversary','card','todo','momentShare','gameResult','poll','chain']]];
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
if(decorationWorkspace){groups=groups.slice(0,1);document.documentElement.dataset.cardDecorationWorkspace='1';document.querySelector('.card-title h1').textContent='头像框与动态气泡';}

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
}

function target(){var i=scope.indexOf(':');return i<0?{type:'global',id:''}:{type:scope.slice(0,i),id:scope.slice(i+1)};}
function key(){return JSON.stringify([kind,scope]);}
function current(){if(!drafts.has(key())){var t=target(),own=api.entry(kind,t.type,t.id),effective=api.resolve(kind,t.type,t.id);drafts.set(key(),Object.assign({},own?own.values:effective||api.defaults(kind)));}return drafts.get(key());}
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
function portableDraft(){if(!exchangeReady()||!exchange)return {ok:false,error:'账号或样式工具未就绪，请重新进入编辑器。'};return exchange.encode(kind,current());}
function syncCode(){
 if(!exchangeReady()){codeInput.show('',true);codeStatus('账号未就绪或已切换，请重新进入编辑器。');return;}
 var entry=exchangeTexts.get(key());codeInput.show(entry?entry.text:'',!!(entry&&entry.valid));
 if(entry&&!entry.valid)codeInput.flush();else codeStatus(entry?'预览已更新，确认后应用。':'在此粘贴 AI 返回的代码，自动预览。');
}
function readCode(){var result=portableDraft();if(!result.ok){codeStatus(result.error);return;}exchangeTexts.set(key(),{text:result.source,valid:true});codeInput.show(result.source,true);codeStatus('当前样式代码，可直接复制或替换。');}
function loadCode(source,lease){
 if(!codeLeaseMatches(lease)){codeStatus('组件、范围或草稿已变更；未覆盖当前参数。');return false;}
 var checked=exchange.decode(kind,source,current());if(!checked.ok){exchangeTexts.set(key(),{text:$('cardCode').value,valid:false});codeStatus(checked.error+' 原草稿保留。');return false;}
 drafts.set(key(),checked.values);exchangeTexts.set(key(),{text:$('cardCode').value,valid:true});renderFields();renderStyle();renderState();status('草稿已更改，尚未应用。');codeStatus('已载入 '+checked.count+' 项 · 预览已更新，确认后应用。');return true;
}
var codeInput=window.MaoWorkbenchCodeInput.attach({field:$('cardCode'),paste:$('cardCodeLoad'),ready:exchangeReady,lease:function(){return exchangeAccount+'|'+key();},status:function(message){if(!$('cardCode').value.trim())exchangeTexts.delete(key());codeStatus(message);},parse:function(source){return loadCode(source,codeLease());}});
$('cardExchange').addEventListener('toggle',function(){if(this.open){document.documentElement.dataset.codeMode='1';syncCode();}else{delete document.documentElement.dataset.codeMode;codeInput.flush();}});
$('cardCodeRead').addEventListener('click',readCode);
$('cardCodeCopy').addEventListener('click',async function(){var lease=codeLease(),result=portableDraft();if(!lease||!result.ok){codeStatus(result.error||'账号未就绪。');return;}
 var copied=false;try{if(!navigator.clipboard||!navigator.clipboard.writeText)throw Error();await navigator.clipboard.writeText(result.source);copied=true;}catch(_){
  if(!codeLeaseMatches(lease))return;
  var input=document.createElement('textarea');input.value=result.source;input.readOnly=true;input.style.cssText='position:fixed;left:0;top:0;opacity:0;pointer-events:none';document.body.append(input);input.select();try{copied=document.execCommand('copy');}catch(e){}finally{input.remove();}
 }
 if(codeLeaseMatches(lease))codeStatus(copied?'已复制，可以发给 AI。':'浏览器不允许自动复制，可点「查看当前代码」后长按复制。');
});
$('cardCodeImport').addEventListener('click',function(){exchangeFileLease=codeLease();if(!exchangeFileLease){codeStatus('账号未就绪，未打开文件。');return;}$('cardCodeFile').click();});
$('cardCodeFile').addEventListener('change',async function(){var file=this.files&&this.files[0],lease=exchangeFileLease||codeLease();this.value='';exchangeFileLease=null;if(!file)return;
 if(!codeLeaseMatches(lease)){codeStatus('组件、范围或草稿已变更；未导入。');return;}
 if(!/\.(?:json|txt)$/i.test(file.name)||file.size>exchange.LIMIT){codeStatus('请选择 16 KiB 以内的 JSON 或 TXT 样式代码。');return;}
 try{var bytes=typeof file.arrayBuffer==='function'?await file.arrayBuffer():await new Promise(function(resolve,reject){var reader=new FileReader();reader.onload=function(){resolve(reader.result);};reader.onerror=reject;reader.readAsArrayBuffer(file);});
  var source=new TextDecoder('utf-8',{fatal:true}).decode(bytes);if(!codeLeaseMatches(lease))return;codeInput.show(source,false);codeInput.flush();
 }catch(_){if(codeLeaseMatches(lease))codeStatus('文件读取失败或不是有效 UTF-8；当前草稿保留。');}
});
function releaseCodeDownload(url){if(!exchangeDownloads.has(url))return;clearTimeout(exchangeDownloads.get(url));exchangeDownloads.delete(url);URL.revokeObjectURL(url);}
window.addEventListener('pagehide',function(){Array.from(exchangeDownloads.keys()).forEach(releaseCodeDownload);});
$('cardCodeExport').addEventListener('click',function(){var result=portableDraft();if(!result.ok){codeStatus(result.error);return;}
 var link=document.createElement('a');if(!('download' in link)||typeof URL.createObjectURL!=='function'){codeStatus('当前浏览器不支持下载，请复制当前代码。');return;}
 var url;try{url=URL.createObjectURL(new Blob([result.source],{type:'application/json;charset=utf-8'}));link.href=url;link.download=result.filename;link.hidden=true;document.body.append(link);link.click();link.remove();exchangeDownloads.set(url,setTimeout(function(){releaseCodeDownload(url);},1500));codeStatus('已导出当前预览参数；不包含本机图片。');}catch(_){link.remove();if(url)URL.revokeObjectURL(url);codeStatus('下载失败，可复制当前代码。');}
});
var simple=new Set(['background','color','opacity','fontSize','width','radius','imageOpacity','imageScale','frameColor','frameWidth']);
var labels={solid:'实线',dashed:'虚线',dotted:'点线',double:'双线'};
function renderFields(){var b=$('cardBasic'),a=$('cardAdvanced');b.querySelectorAll('input[type=range]').forEach(function(el){window.MaoWorkbenchSlider?.cancel(el);});a.querySelectorAll('input[type=range]').forEach(function(el){window.MaoWorkbenchSlider?.cancel(el);});b.replaceChildren();a.replaceChildren();
 var v=current(),fields=api.types[kind].fields;
 Object.keys(fields).forEach(function(k){var spec=fields[k],wrap=document.createElement('div'),label=document.createElement('label'),output=document.createElement('output'),input=document.createElement(spec[0]==='choice'?'select':'input');
  wrap.className='card-field';input.id='card-edit-'+k;label.htmlFor=input.id;label.textContent=spec[0]==='number'?spec[4]:spec[0]==='choice'?spec[3]:spec[2];
  if(spec[0]==='asset'){wrap.classList.add('card-asset-field');output.textContent=v[k]?'已选择':'未设置';label.appendChild(output);var actions=document.createElement('div');actions.className='card-asset-actions';var upload=node('button','',v[k]?'更换':'上传图片'),clear=node('button','','移除');upload.type=clear.type='button';clear.disabled=!v[k];upload.id='card-upload-image';clear.id='card-clear-image';label.htmlFor=upload.id;
   upload.addEventListener('click',function(){imageTarget={draftKey:key(),kind:kind,scope:scope,account:window.__MAO_ACCOUNT_SCOPE__?.accountId};$('cardImageFile').click();});clear.addEventListener('click',function(){var now=Object.assign({},current(),{image:''});drafts.set(key(),now);renderFields();renderStyle();status('已从草稿移除图片，尚未应用。');});actions.append(upload,clear);wrap.append(label,actions);(api.decoration(kind)?b:a).appendChild(wrap);return;}
  if(spec[0]==='choice')spec[2].forEach(function(x){var option=document.createElement('option');option.value=x;option.textContent=labels[x]||x;input.appendChild(option);});
  else if(spec[0]==='color')input.type='color';else{input.type='range';input.min=spec[2];input.max=spec[3];input.step=1;}
  input.value=String(v[k]);output.textContent=display(k,spec,v[k]);label.appendChild(output);wrap.append(label,input);(simple.has(k)?b:a).appendChild(wrap);
  input.addEventListener(spec[0]==='choice'?'change':'input',function(){var candidate=spec[0]==='number'?Number(input.value):input.value,updated=Object.assign({},current());updated[k]=candidate;var checked=api.clean(kind,updated);if(!checked)return;drafts.set(key(),checked);output.textContent=display(k,spec,checked[k]);renderStyle();status('草稿已更改，尚未应用。');});
  if(input.type==='range')window.MaoWorkbenchSlider?.install(input);
 });
}
function display(k,spec,v){return spec[0]==='choice'?(labels[v]||v):spec[0]==='number'?(['opacity','imageOpacity','imageScale','imageX','imageY'].includes(k)?v+'%':v+'px'):v;}
function node(tag,cls,text){var el=document.createElement(tag);el.className=cls||'';if(text!==undefined)el.textContent=text;return el;}
function renderSample(){var sample=$('cardSample');sample.replaceChildren();var el;
 if(api.decoration(kind)){var frame=kind.endsWith('Frame');el=node('div',frame?'chat-avatar-mini mao-decor-preview':'msg-body mao-decor-preview',frame?'':'听见了吗？今天的风很轻。');el.dataset.previewKind=kind;if(frame){var photo=node('span','photo');photo.style.cssText='display:block;width:100%;height:100%;background:#b5b5b5';el.append(photo);}}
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
function renderStyle(){var root=document.documentElement,vars=api.variables(kind,current());previewKeys.forEach(function(k){root.style.removeProperty(k)});Object.keys(vars).forEach(function(k){root.style.setProperty(k,vars[k]);});previewKeys=Object.keys(vars);root.setAttribute('data-mao-card-custom',kind);renderImagePreview();}
function releasePreviewImage(){if(!previewImageIdentity&&!previewAsset)return;previewImageEpoch++;if(previewAsset)previewAsset.revoke();previewAsset=null;previewImageIdentity='';var root=document.documentElement;var old=$('cardSample').querySelector('.mao-chat-decoration');if(old){old.removeAttribute('src');old.remove();}root.removeAttribute('data-mao-card-images');if(previewImageKind)root.style.removeProperty('--mao-card-'+previewImageKind+'-image-url');previewImageKind='';}
var previewVisible=true,previewIO=null;
function renderImagePreview(){var root=document.documentElement,id=current().image,account=window.__MAO_ACCOUNT_SCOPE__?.accountId;if(!id||!account||document.hidden||api.decoration(kind)&&(!previewVisible||current().imageOpacity===0)){releasePreviewImage();return;}var identity=[account,kind,id].join('|');if(identity===previewImageIdentity)return;releasePreviewImage();previewImageIdentity=identity;var epoch=previewImageEpoch,chosen=kind;previewImageKind=chosen;
 api.ensureAssets().then(async function(a){if(!a||epoch!==previewImageEpoch||document.hidden||api.decoration(chosen)&&!previewVisible)return null;if(!api.decoration(chosen))return a.resolve(id);var result=await a.decorativeBlob(id);if(!result||epoch!==previewImageEpoch||document.hidden||!previewVisible||result.info.animated&&matchMedia('(prefers-reduced-motion: reduce)').matches)return null;var url=URL.createObjectURL(result.blob);return {url:url,revoke:function(){URL.revokeObjectURL(url);},decorative:true};}).then(function(asset){if(!asset)return;if(epoch!==previewImageEpoch||document.hidden||api.decoration(chosen)&&!previewVisible||window.__MAO_ACCOUNT_SCOPE__?.accountId!==account){asset.revoke();return;}previewAsset=asset;if(asset.decorative){var el=$('cardSample').querySelector('.mao-decor-preview');if(!el){releasePreviewImage();return;}var img=node('img','mao-chat-decoration '+(chosen.endsWith('Frame')?'mao-avatar-frame':'mao-bubble-motion'));img.alt='';img.setAttribute('aria-hidden','true');img.draggable=false;el.append(img);img.onerror=function(){releasePreviewImage();status('装饰图无法预览');};img.src=asset.url;return;}root.style.setProperty('--mao-card-'+chosen+'-image-url','url("'+asset.url.replace(/["\\]/g,'')+'")');root.setAttribute('data-mao-card-images',chosen);}).catch(function(){});
}
$('cardImageFile').addEventListener('change',function(){var file=this.files&&this.files[0],t=imageTarget;this.value='';imageTarget=null;if(!file||!t||!t.account)return;status('正在读取图片…');api.ensureAssets().then(function(a){if(!a||window.__MAO_ACCOUNT_SCOPE__?.accountId!==t.account)throw new Error('账号或素材仓库不可用');return a.upload(file,'cards.'+t.kind+'Image');}).then(function(id){if(window.__MAO_ACCOUNT_SCOPE__?.accountId!==t.account)return;var v=Object.assign({},drafts.get(t.draftKey)||api.defaults(t.kind),{image:id});drafts.set(t.draftKey,v);if(t.draftKey===key()){renderFields();renderStyle();status('图片已进入草稿，点击应用后才生效。');}}).catch(function(e){status(e.message||'图片上传失败');});});
document.addEventListener('visibilitychange',function(){if(document.hidden)releasePreviewImage();else renderImagePreview();});window.addEventListener('pagehide',releasePreviewImage);window.addEventListener('pageshow',renderImagePreview);
function renderState(){var t=target(),own=api.entry(kind,t.type,t.id),effective=api.resolve(kind,t.type,t.id);$('cardState').textContent=own?(own.enabled?'当前范围 / 已应用':'当前范围 / 已停用'):effective?'跟随全局 / 已应用':'原稿 / 未应用';$('cardInherit').hidden=t.type==='global';$('cardLegacy').hidden=!api.hasSaved(kind,t.type,t.id);}
function draw(){ releasePreviewImage();$('cardImageFile').accept=api.decoration(kind)?'image/png,image/gif,image/webp':'image/png,image/jpeg,image/webp';$('cardDecorationHelp').hidden=!api.decoration(kind);$('cardBusinessHelp').hidden=api.decoration(kind);$('cardSpecimenName').textContent=api.types[kind].label;renderSample();renderFields();renderState();status('');syncCode();}
$('cardKind').addEventListener('change',function(){codeInput.flush();kind=this.value;if(decorationWorkspace)$('cardDecorationRail').querySelectorAll('button').forEach(function(btn){btn.setAttribute('aria-pressed',String(btn.dataset.decorationKind===kind));});draw();});$('cardScope').addEventListener('change',function(){if($('cardCode').value.trim()&&codeInput.dirty())exchangeTexts.set(key(),{text:$('cardCode').value,valid:false});codeInput.cancel();scope=this.value;draw();});
$('cardLegacy').addEventListener('click',function(){var t=target();drafts.set(key(),api.legacy(kind,t.type,t.id));draw();status('已读取保存的兼容样式，确认后应用，不会自动改动聊天。');});
$('cardApply').addEventListener('click',function(){if(!codeInput.flush()){status('请先修正样式代码，未应用。');return;}if($('cardScope').selectedOptions[0]?.disabled){status('请选择可用角色。');return;}var t=target();if(api.save(kind,t.type,t.id,current(),true)){renderState();status('已应用当前类型与范围的样式。');}else status('未能保存。请检查账号或本机存储。');});
$('cardStop').addEventListener('click',function(){if($('cardScope').selectedOptions[0]?.disabled){status('请选择可用角色。');return;}var t=target();if(api.save(kind,t.type,t.id,current(),false)){renderState();status('已停用当前类型与范围，聊天恢复原稿。');}else status('未能保存。请检查账号或本机存储。');});
$('cardInherit').addEventListener('click',function(){if($('cardScope').selectedOptions[0]?.disabled){status('请选择可用角色。');return;}var t=target();if(api.inherit(kind,t.type,t.id)){drafts.delete(key());draw();status('已移除独立样式，恢复跟随全局。');}else status('未能保存。请检查账号或本机存储。');});
draw();if(window.IntersectionObserver){previewIO=new IntersectionObserver(function(entries){previewVisible=entries[0]?.isIntersecting===true;if(api.decoration(kind)){if(previewVisible)renderImagePreview();else releasePreviewImage();}});previewIO.observe($('mao-card-preview'));}matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change',function(){releasePreviewImage();renderImagePreview();});window.MaoWorkbenchPreview?.install({preview:'#mao-card-preview',controls:'#cardPreviewControls'});
})();
