(function(){
'use strict';
var api=window.MaoMessageCardStyle,$=function(id){return document.getElementById(id);},kind='redpacket',scope='global',drafts=new Map(),previewKeys=[],imageTarget=null,previewAsset=null,previewImageIdentity='',previewImageEpoch=0,previewImageKind='';
var groups=[['交易',['redpacket','transfer','gift','family']],['聊天',['voice','heart','image','sticker','narration']],['生活与群聊',['file','music','location','anniversary','card','todo','momentShare','gameResult','poll','chain']]];
groups.forEach(function(group){var o=document.createElement('optgroup');o.label=group[0];group[1].forEach(function(k){var option=document.createElement('option');option.value=k;option.textContent=api.types[k].label;o.appendChild(option);});$('cardKind').appendChild(o);});
function loadScopes(key,type){try{var rows=JSON.parse(localStorage.getItem(key)||'[]');if(!Array.isArray(rows))return;rows.forEach(function(row){if(!row||row.id==null)return;var id=String(row.id),name=row.groupName||row.name||row.title;if(!name)return;var opt=document.createElement('option');opt.value=type+':'+id;opt.textContent=(type==='group'?'群聊 · ':'')+String(name);$('cardScope').appendChild(opt);});}catch(_){}}
loadScopes('ai_custom_characters','role');loadScopes('phone_groups','group');
function target(){var i=scope.indexOf(':');return i<0?{type:'global',id:''}:{type:scope.slice(0,i),id:scope.slice(i+1)};}
function key(){return JSON.stringify([kind,scope]);}
function current(){if(!drafts.has(key())){var t=target(),own=api.entry(kind,t.type,t.id),effective=api.resolve(kind,t.type,t.id);drafts.set(key(),Object.assign({},own?own.values:effective||api.defaults(kind)));}return drafts.get(key());}
function status(msg){$('cardStatus').textContent=msg;}
var simple=new Set(['background','color','opacity','fontSize','width','radius']);
var labels={solid:'实线',dashed:'虚线',dotted:'点线',double:'双线'};
function renderFields(){var b=$('cardBasic'),a=$('cardAdvanced');b.querySelectorAll('input[type=range]').forEach(function(el){window.MaoWorkbenchSlider?.cancel(el);});a.querySelectorAll('input[type=range]').forEach(function(el){window.MaoWorkbenchSlider?.cancel(el);});b.replaceChildren();a.replaceChildren();
 var v=current(),fields=api.types[kind].fields;
 Object.keys(fields).forEach(function(k){var spec=fields[k],wrap=document.createElement('div'),label=document.createElement('label'),output=document.createElement('output'),input=document.createElement(spec[0]==='choice'?'select':'input');
  wrap.className='card-field';input.id='card-edit-'+k;label.htmlFor=input.id;label.textContent=spec[0]==='number'?spec[4]:spec[0]==='choice'?spec[3]:spec[2];
  if(spec[0]==='asset'){wrap.classList.add('card-asset-field');output.textContent=v[k]?'已选择':'未设置';label.appendChild(output);var actions=document.createElement('div');actions.className='card-asset-actions';var upload=node('button','',v[k]?'更换':'上传图片'),clear=node('button','','移除');upload.type=clear.type='button';clear.disabled=!v[k];upload.id='card-upload-image';clear.id='card-clear-image';label.htmlFor=upload.id;
   upload.addEventListener('click',function(){imageTarget={draftKey:key(),kind:kind,scope:scope,account:window.__MAO_ACCOUNT_SCOPE__?.accountId};$('cardImageFile').click();});clear.addEventListener('click',function(){var now=Object.assign({},current(),{image:''});drafts.set(key(),now);renderFields();renderStyle();status('已从草稿移除图片，尚未应用。');});actions.append(upload,clear);wrap.append(label,actions);a.appendChild(wrap);return;}
  if(spec[0]==='choice')spec[2].forEach(function(x){var option=document.createElement('option');option.value=x;option.textContent=labels[x]||x;input.appendChild(option);});
  else if(spec[0]==='color')input.type='color';else{input.type='range';input.min=spec[2];input.max=spec[3];input.step=1;}
  input.value=String(v[k]);output.textContent=display(k,spec,v[k]);label.appendChild(output);wrap.append(label,input);(simple.has(k)?b:a).appendChild(wrap);
  input.addEventListener(spec[0]==='choice'?'change':'input',function(){var candidate=spec[0]==='number'?Number(input.value):input.value,updated=Object.assign({},current());updated[k]=candidate;var checked=api.clean(kind,updated);if(!checked)return;drafts.set(key(),checked);output.textContent=display(k,spec,checked[k]);renderStyle();status('草稿已更改，尚未应用。');});
  if(input.type==='range')window.MaoWorkbenchSlider?.install(input);
 });
}
function display(k,spec,v){return spec[0]==='choice'?(labels[v]||v):spec[0]==='number'?(k==='opacity'?v+'%':v+'px'):v;}
function node(tag,cls,text){var el=document.createElement(tag);el.className=cls||'';if(text!==undefined)el.textContent=text;return el;}
function renderSample(){var sample=$('cardSample');sample.replaceChildren();var el;
 if(kind==='redpacket'||kind==='transfer'){el=node('div','packet'+(kind==='transfer'?' transfer':''));el.append(node('div','ptop',kind==='transfer'?'TRANSFER / 转账':'RED PACKET / 红包'),node('span','amount','¥ 52.00'));if(kind==='redpacket')el.appendChild(node('span','tear'));var foot=node('div','pfoot');foot.append(node('span','','FROM: 示例'),node('span','','[ 未领取 ]'));el.appendChild(foot);}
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
function releasePreviewImage(){if(!previewImageIdentity&&!previewAsset)return;previewImageEpoch++;if(previewAsset)previewAsset.revoke();previewAsset=null;previewImageIdentity='';var root=document.documentElement;root.removeAttribute('data-mao-card-images');if(previewImageKind)root.style.removeProperty('--mao-card-'+previewImageKind+'-image-url');previewImageKind='';}
function renderImagePreview(){var root=document.documentElement,id=current().image,account=window.__MAO_ACCOUNT_SCOPE__?.accountId;if(!id||!account||document.hidden){releasePreviewImage();return;}var identity=[account,kind,id].join('|');if(identity===previewImageIdentity)return;releasePreviewImage();previewImageIdentity=identity;var epoch=previewImageEpoch,chosen=kind;previewImageKind=chosen;
 api.ensureAssets().then(function(a){return a&&epoch===previewImageEpoch&&!document.hidden?a.resolve(id):null;}).then(function(asset){if(!asset)return;if(epoch!==previewImageEpoch||document.hidden||window.__MAO_ACCOUNT_SCOPE__?.accountId!==account){asset.revoke();return;}previewAsset=asset;root.style.setProperty('--mao-card-'+chosen+'-image-url','url("'+asset.url.replace(/["\\]/g,'')+'")');root.setAttribute('data-mao-card-images',chosen);}).catch(function(){});
}
$('cardImageFile').addEventListener('change',function(){var file=this.files&&this.files[0],t=imageTarget;this.value='';imageTarget=null;if(!file||!t||!t.account)return;status('正在读取图片…');api.ensureAssets().then(function(a){if(!a||window.__MAO_ACCOUNT_SCOPE__?.accountId!==t.account)throw new Error('账号或素材仓库不可用');return a.upload(file,'cards.'+t.kind+'Image');}).then(function(id){if(window.__MAO_ACCOUNT_SCOPE__?.accountId!==t.account)return;var v=Object.assign({},drafts.get(t.draftKey)||api.defaults(t.kind),{image:id});drafts.set(t.draftKey,v);if(t.draftKey===key()){renderFields();renderStyle();status('图片已进入草稿，点击应用后才生效。');}}).catch(function(e){status(e.message||'图片上传失败');});});
document.addEventListener('visibilitychange',function(){if(document.hidden)releasePreviewImage();else renderImagePreview();});window.addEventListener('pagehide',releasePreviewImage);window.addEventListener('pageshow',renderImagePreview);
function renderState(){var t=target(),own=api.entry(kind,t.type,t.id),effective=api.resolve(kind,t.type,t.id);$('cardState').textContent=own?(own.enabled?'当前范围 / 已应用':'当前范围 / 已停用'):effective?'跟随全局 / 已应用':'原稿 / 未应用';$('cardInherit').hidden=t.type==='global';$('cardLegacy').hidden=!api.hasSaved(kind,t.type,t.id);}
function draw(){ $('cardSpecimenName').textContent=api.types[kind].label;renderSample();renderFields();renderState();status('');}
$('cardKind').addEventListener('change',function(){kind=this.value;draw();});$('cardScope').addEventListener('change',function(){scope=this.value;draw();});
$('cardLegacy').addEventListener('click',function(){var t=target();drafts.set(key(),api.legacy(kind,t.type,t.id));draw();status('已读取保存的兼容样式，确认后应用，不会自动改动聊天。');});
$('cardApply').addEventListener('click',function(){var t=target();if(api.save(kind,t.type,t.id,current(),true)){renderState();status('已应用当前类型与范围的样式。');}else status('未能保存。请检查账号或本机存储。');});
$('cardStop').addEventListener('click',function(){var t=target();if(api.save(kind,t.type,t.id,current(),false)){renderState();status('已停用当前类型与范围，聊天恢复原稿。');}else status('未能保存。请检查账号或本机存储。');});
$('cardInherit').addEventListener('click',function(){var t=target();if(api.inherit(kind,t.type,t.id)){drafts.delete(key());draw();status('已移除独立样式，恢复跟随全局。');}else status('未能保存。请检查账号或本机存储。');});
draw();window.MaoWorkbenchPreview?.install({preview:'#mao-card-preview',controls:'#cardPreviewControls'});
})();
