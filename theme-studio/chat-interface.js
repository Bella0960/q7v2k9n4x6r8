(function(){'use strict';var api=window.MaoChatInterfaceSkin,$=id=>document.getElementById(id),draft=null,scope='global',account=null,uploadLease=null,fieldMap={},surfaceMap={},drafts=new Map(),code=null;
var activeArea=document.documentElement.dataset.edition||'list', owner='base', lastDetailScope='global', wholeScopes=new Set();
function ready(){return window.__MAO_ACCOUNT_SCOPE__?.ready===true&&window.__MAO_ACCOUNT_SCOPE__.accountId===account;}
function notice(v){$('skinState').textContent=v;}
function codeNotice(v){$('skinCodeState').textContent=v;}
function parseScope(){var i=scope.indexOf(':');return i<0?{type:'global',id:''}:{type:scope.slice(0,i),id:scope.slice(i+1)};}
function scopeKey(){return JSON.stringify(parseScope());}
function currentDraft(){var t=parseScope();var own=api.entry(t.type,t.id);return own?(own.enabled?own.values:api.defaults()):api.resolve(t.type,t.id)||api.defaults();}
function create(tag,cls,text){var el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;}
function addOptions(select,pairs){pairs.forEach(x=>select.add(new Option(x[1],x[0])));}
function label(container,id,text){var l=create('label','',text);l.htmlFor=id;container.append(l);return l;}
function input(container,id,type,value){var el=create('input');el.id=id;el.type=type;el.value=value;container.append(el);return el;}
function loadScopes(){for(var [key,type] of [['ai_custom_characters','role'],['phone_groups','group']]){try{var rows=JSON.parse(localStorage.getItem(key)||'[]');if(!Array.isArray(rows))continue;for(var r of rows){if(r&&r.id!=null&&String(r.id)&&String(r.id).length<=128)$('skinScope').add(new Option((type==='group'?'群聊 · ':'角色 · ')+String(r.name||r.groupName||r.nickname||r.id).slice(0,40),type+':'+r.id));}}catch(_){}}}
function validDraft(){return draft&&api.clean(draft);}
function paint(){if(!ready())return;var c=validDraft();if(!c){notice('请完成文字或上传图标，草稿尚未应用。');return;}api.paint($('skinPreview'),c);api.paintHomePreview($('mockList'),c);document.querySelectorAll('[data-preset]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.preset===draft.preset)));}
function changed(){owner='skin';presentPreview();paint();notice('草稿已更新，确认后应用。');}
function renderPresets(){for(let [id,p] of Object.entries(api.PRESETS)){var button=create('button','skin-preset');button.type='button';button.dataset.preset=id;var swatch=create('div','skin-swatch');swatch.style.backgroundColor=p.swatches[0];for(var c of p.swatches.slice(1)){var dot=create('b');dot.style.backgroundColor=c;swatch.append(dot);}button.append(swatch,create('strong','',p.name),create('small','',p.hint));button.addEventListener('click',()=>{if(!ready())return;draft.preset=id;changed();});$('skinPresets').append(button);}}
function makeSlot(slot,parent){
 var wrap=create('section','skin-control');wrap.id='skin-control-'+slot;wrap.append(create('h3','',api.labels[slot]));var fields=create('div','skin-control-fields');
 label(fields,'skin-mode-'+slot,'展示方式');var mode=create('select');mode.id='skin-mode-'+slot;addOptions(mode,[['preset','跟随皮肤'],['original','原版文字'],['text','自定义文字'],['icon','本地图片图标']]);fields.append(mode);
 var textLabel=label(fields,'skin-text-'+slot,'显示文字'),text=input(fields,'skin-text-'+slot,'text','');text.maxLength=16;text.placeholder='输入文字或符号';
 var assetLabel=create('span','','图标图片'),assets=create('div','skin-upload-actions'),upload=create('button','','上传图标'),remove=create('button','','清除');upload.type=remove.type='button';assets.append(upload,remove);fields.append(assetLabel,assets);
 var sizeLabel=label(fields,'skin-size-'+slot,'图标大小 px'),size=input(fields,'skin-size-'+slot,'number','20');size.min=12;size.max=32;size.step=1;size.inputMode='numeric';
 var tsLabel=label(fields,'skin-text-size-'+slot,'文字字号 px'),ts=input(fields,'skin-text-size-'+slot,'number','12');ts.min=10;ts.max=18;ts.step=1;ts.inputMode='numeric';
 var colorLabel=label(fields,'skin-color-'+slot,'文字颜色'),color=input(fields,'skin-color-'+slot,'color','#333333');var resetColor=create('button','','跟随皮肤色');resetColor.type='button';fields.append(create('span'),resetColor);
 wrap.append(fields);parent.append(wrap);fieldMap[slot]={mode,text,textLabel,assetLabel,assets,upload,remove,size,sizeLabel,ts,tsLabel,color,colorLabel,resetColor};
 mode.addEventListener('change',()=>{if(!ready())return;var c=draft.controls[slot],next=mode.value;if(next==='icon'&&!c.image){pick(slot);mode.value=c.mode;return;}if(next==='text'&&!c.text.trim())c.text=slot==='back'?'‹':slot==='plus'?'+':api.labels[slot];c.mode=next;syncSlot(slot);changed();});
 text.addEventListener('input',()=>{if(!ready())return;if(text.value.trim()){draft.controls[slot].text=text.value;changed();}else notice('文字不能为空，可切换为原版或上传图标。');});
 size.addEventListener('input',()=>{var n=Number(size.value);if(Number.isInteger(n)&&n>=12&&n<=32){draft.controls[slot].size=n;changed();}});
 ts.addEventListener('input',()=>{var n=Number(ts.value);if(Number.isInteger(n)&&n>=10&&n<=18){draft.controls[slot].textSize=n;changed();}});
 color.addEventListener('input',()=>{draft.controls[slot].color=color.value;changed();});
 resetColor.addEventListener('click',()=>{draft.controls[slot].color='';syncSlot(slot);changed();});
 upload.addEventListener('click',()=>pick(slot));remove.addEventListener('click',()=>{var c=draft.controls[slot];c.image='';if(c.mode==='icon')c.mode='preset';syncSlot(slot);changed();});
}
function syncSlot(k){var c=draft.controls[k],f=fieldMap[k];f.mode.value=c.mode;f.text.value=c.text;f.size.value=c.size;f.ts.value=c.textSize;f.color.value=c.color||'#333333';f.text.hidden=f.textLabel.hidden=c.mode!=='text';f.size.hidden=f.sizeLabel.hidden=c.mode!=='icon';f.ts.hidden=f.tsLabel.hidden=c.mode!=='text';f.color.hidden=f.colorLabel.hidden=f.resetColor.hidden=c.mode!=='text';f.upload.textContent=c.image?'更换图标':'上传图标';f.remove.disabled=!c.image;}
function setView(mode){if(mode==='list')mode='detail';$('skinPreview').dataset.previewMode=mode;document.querySelectorAll('[data-skin-view]').forEach(function(btn){btn.hidden=btn.dataset.skinView==='list'&&scope!=='global';btn.setAttribute('aria-pressed',String(btn.dataset.skinView===mode));});}
function initialSurface(f){return f[1]==='paint'?{color:f[3],opacity:f[4]}:f[3];}
function makeSurfaceFields(){var groups={list:$('skinSurfaceListFields'),chat:$('skinSurfaceChatFields'),meta:$('skinSurfaceMetaFields'),menu:$('skinSurfaceMenuFields')};
 Object.entries(api.fields).forEach(function(entry){var k=entry[0],f=entry[1],group=f[0],type=f[1],host=groups[group],row=create('div','skin-surface-row'),name=create('label','skin-surface-enable'),toggle=create('input'),values=create('div','skin-surface-values'),control,opacity=null;
  if(type==='asset'){row.append(create('span','skin-art-label',f[2]));var upload=create('button','','上传图片'),remove=create('button','','清除');upload.type=remove.type='button';upload.id='skin-art-upload-'+k;remove.id='skin-art-remove-'+k;values.classList.add('skin-upload-actions');values.append(upload,remove);row.append(values);host.append(row);surfaceMap[k]={art:true,upload,remove,spec:f};upload.addEventListener('click',()=>pick(k));remove.addEventListener('click',()=>{delete draft.surface[k];syncSurfaces();changed();});return;}
  toggle.type='checkbox';toggle.id='skin-surface-enable-'+k;name.htmlFor=toggle.id;name.append(toggle,create('span','',f[2]));row.append(name,values);host.append(row);
  if(type==='choice'){control=create('select');addOptions(control,f[4].map(function(v){return [v,{left:'靠左',right:'靠右','400':'常规','500':'中等','600':'半粗','700':'粗体',cover:'铺满',contain:'完整显示',stretch:'拉伸',repeat:'平铺'}[v]||v];}));}
  else if(type==='number'){control=create('input');control.type='number';control.min=f[4];control.max=f[5];control.step=1;control.inputMode='numeric';}
  else{control=create('input');control.type='color';}
  control.id='skin-surface-'+k;control.setAttribute('aria-label',f[2]);values.append(control);
  if(type==='paint'){var opacityBox=create('label','skin-opacity-field'),caption=create('span','','浓度 %');opacity=create('input');opacity.type='number';opacity.min=0;opacity.max=100;opacity.step=1;opacity.inputMode='numeric';opacity.id='skin-surface-opacity-'+k;opacity.setAttribute('aria-label',f[2]+'不透明度');opacityBox.append(caption,opacity);values.append(opacityBox);}
  surfaceMap[k]={toggle,values,control,opacity,spec:f};
  function update(){if(!ready()||!toggle.checked)return;var next=type==='paint'?{color:control.value,opacity:Number(opacity.value)}:type==='number'?Number(control.value):control.value;
   if(type==='number'&&control.value===''||type==='paint'&&opacity.value==='')return;
   var probe=JSON.parse(JSON.stringify(draft));probe.surface[k]=next;var c=api.clean(probe);if(!c)return;draft.surface[k]=c.surface[k];setView(group==='list'?'list':group==='menu'?'menu':'detail');changed();}
  toggle.addEventListener('change',function(){if(!ready())return;if(toggle.checked)draft.surface[k]=initialSurface(f);else delete draft.surface[k];syncSurfaces();setView(group==='list'?'list':group==='menu'?'menu':'detail');changed();});
  control.addEventListener('input',update);control.addEventListener('change',update);if(opacity){opacity.addEventListener('input',update);opacity.addEventListener('change',update);}
 });
}
function syncSurfaces(){Object.keys(surfaceMap).forEach(function(k){var field=surfaceMap[k],v=draft.surface[k];if(field.art){field.upload.textContent=v?'更换图片':'上传图片';field.remove.disabled=!v;return;}var on=Object.prototype.hasOwnProperty.call(draft.surface,k);field.toggle.checked=on;field.values.hidden=!on;v=on?v:initialSurface(field.spec);if(field.spec[1]==='paint')field.control.value=v.color;else field.control.value=v;if(field.opacity)field.opacity.value=v.opacity;
 const wrap=field.toggle.closest('.field');if(wrap)wrap.dataset.skinOwnsValue=String(on);});}
document.querySelectorAll('[data-skin-view]').forEach(function(btn){btn.addEventListener('click',()=>{owner='skin';setView(btn.dataset.skinView);presentPreview();});});
$('skinSections').addEventListener('focusin',function(){owner='skin';presentPreview();});
$('skinSections').addEventListener('toggle',function(e){if(e.target.tagName==='DETAILS'&&e.target.open){owner='skin';setView(e.target.dataset.surfacePreview==='menu'?'menu':'detail');presentPreview();}},true);
$('skinCodeSection').addEventListener('toggle',function(){if(this.open){owner='skin';presentPreview();}});
function sync(){syncSurfaces();for(var k of api.slots)syncSlot(k);$('skinPlaceholderMode').value=draft.placeholderMode;$('skinPlaceholder').value=draft.placeholder;$('skinPlaceholder').disabled=draft.placeholderMode!=='text';$('skinOrnaments').value=draft.ornaments;$('skinSeparator').value=draft.separator;$('skinSeparator').disabled=draft.ornaments!=='custom';$('skinInherit').hidden=scope==='global';var t=parseScope();$('skinReadSaved').hidden=!api.entry(t.type,t.id);paint();}
function load(){draft=drafts.get(scopeKey())||currentDraft();draft=api.clean(draft)||api.defaults();sync();code.show('',true);codeNotice('复制给 AI 或直接粘贴当前界面样式。');notice('当前为独立草稿，选择应用才生效。');}
function pick(slot){if(!ready())return;uploadLease={scope:scopeKey(),account:account,slot};$('skinImageFile').click();}
$('skinImageFile').addEventListener('change',async function(){var file=this.files&&this.files[0],lease=uploadLease;this.value='';uploadLease=null;if(!file||!lease||!ready())return;notice('正在本机适配图片…');try{var id=await api.upload(file,lease.slot);if(!ready()||lease.scope!==scopeKey()||lease.account!==account)return;if(api.fields[lease.slot]?.[1]==='asset'){draft.surface[lease.slot]=id;syncSurfaces();setView('detail');}else{var c=draft.controls[lease.slot];c.image=id;c.mode='icon';syncSlot(lease.slot);}changed();}catch(e){if(ready()&&lease.scope===scopeKey())notice(e.message||'图标上传失败，原草稿保留。');}});
$('skinScope').addEventListener('change',function(){if(!ready())return;if(!code.flush()){this.value=scope;return;}drafts.set(scopeKey(),draft);scope=this.value;if(activeArea==='detail')lastDetailScope=scope;load();owner='skin';context(activeArea);});
$('skinPalette').addEventListener('click',()=>{if(!ready())return;var c=api.palette(draft,parseScope().type);if(c){draft=c;wholeScopes.add(scopeKey());sync();owner='skin';setView('detail');presentPreview();notice('整体配色草稿已生成，可继续逐项修改，确认后应用。');}});
$('skinFollowPreset').addEventListener('click',()=>{if(!ready())return;api.slots.forEach(k=>{draft.controls[k].mode='preset';});draft.placeholderMode='preset';draft.ornaments='preset';sync();changed();});
$('skinPlaceholderMode').addEventListener('change',function(){draft.placeholderMode=this.value;$('skinPlaceholder').disabled=this.value!=='text';changed();});
$('skinPlaceholder').addEventListener('input',function(){draft.placeholder=this.value;changed();});
$('skinOrnaments').addEventListener('change',function(){draft.ornaments=this.value;$('skinSeparator').disabled=this.value!=='custom';changed();});
$('skinSeparator').addEventListener('input',function(){draft.separator=this.value;changed();});
$('skinPreview').addEventListener('click',function(e){var slot=e.target.closest('[data-preview-slot]')?.dataset.previewSlot;if(!slot)return;var section=slot==='placeholder'?$('skinInput'):['back','menu','status'].includes(slot)?$('skinTop'):$('skinBottom');section.open=true;(slot==='placeholder'?section:$('skin-control-'+slot)).scrollIntoView({block:'start'});});
function copyText(text){function fallback(){code.show(text,true);$('skinCode').focus();$('skinCode').select();try{if(document.execCommand('copy')){codeNotice('已复制给 AI。');return;}}catch(_){}codeNotice('代码已选中，长按复制即可。');}if(navigator.clipboard?.writeText)navigator.clipboard.writeText(text).then(()=>codeNotice('已复制给 AI。'),fallback);else fallback();}
function doImport(text){var isCSS=text.trim()[0]!=='{',c=isCSS?api.decodeCSS(text,draft,parseScope().type):api.decode(text,draft);if(!c){codeNotice('代码不匹配：请检查格式、范围、参数或本地图标；原草稿保留。');return false;}if(!api.allowedScope(c,parseScope().type)){codeNotice('首页分项仅支持全部对话，请切换应用范围；原草稿保留。');return false;}draft=c;wholeScopes.add(scopeKey());owner='skin';presentPreview();$('skinCodeFormat').value=isCSS?'css':'json';sync();codeNotice('预览已更新，确认后应用。');return true;}
code=window.MaoWorkbenchCodeInput.attach({field:$('skinCode'),paste:$('skinPaste'),ready:()=>ready()&&!!draft,lease:()=>scopeKey()+'|'+account,status:codeNotice,parse:doImport});
function currentCode(){return $('skinCodeFormat').value==='css'?api.portableCSS(draft,parseScope().type):api.portable(draft);}
$('skinCopy').addEventListener('click',()=>{var t=currentCode();if(t)copyText(t);});
$('skinRead').addEventListener('click',()=>{var t=currentCode();if(t){code.show(t,true);codeNotice('当前样式代码。');}});
$('skinImport').addEventListener('click',()=>{$('skinCodeFile').click();});
$('skinCodeFile').addEventListener('change',async function(){var f=this.files&&this.files[0],k=scopeKey();this.value='';if(!f||!ready())return;if(f.size>16384){codeNotice('文件需小于16 KiB。');return;}try{var text=await f.text();if(!ready()||k!==scopeKey())return;code.show(text,false);code.flush();}catch(_){codeNotice('文件无法读取。');}});
$('skinExport').addEventListener('click',()=>{var t=currentCode(),css=$('skinCodeFormat').value==='css';if(!t)return;var url=URL.createObjectURL(new Blob([t],{type:css?'text/css':'application/json'}));var a=create('a');a.href=url;a.download='mao-chat-interface.'+(css?'css':'json');document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1200);codeNotice('已导出样式文件。');});
// The shared footer commits only the current, explicitly edited section. Keep
// different persistence owners and scope leases intact instead of copying keys.
function sectionValues(base,from,area,all){
 if(all)return api.clean(from);
 var result=api.clean(area==='list'?base:from), source=area==='list'?from:base;
 for(const k of Object.keys(api.fields)){if(api.fields[k][0]!=='list')continue;
   if(Object.hasOwn(source.surface,k))result.surface[k]=JSON.parse(JSON.stringify(source.surface[k]));else delete result.surface[k];
 }return result;
}
function equal(a,b){
 const stable=v=>!v||typeof v!=='object'?v:Array.isArray(v)?v.map(stable):Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]));
 return JSON.stringify(stable(a))===JSON.stringify(stable(b));
}
function stage(area){
 if(area==='bubble'||!ready()||!draft)return null;
 if(!code.flush()||!validDraft())return {ok:false};
 var t=parseScope(),key=scopeKey(),base=currentDraft(),v=sectionValues(base,draft,area,wholeScopes.has(key)),pending=!equal(base,v);
 return {ok:api.allowedScope(v,t.type),pending:pending,local:t.type!=='global',skinOwner:owner==='skin',commit:function(){
   if(!ready()||scopeKey()!==key||!api.save(t.type,t.id,v))return false;
   wholeScopes.delete(key);drafts.set(key,draft);sync();notice('已应用当前范围。');return true;
 }};
}
function restoreArea(area){if(!ready()||!draft||area==='bubble')return;
 var saved=currentDraft();draft=sectionValues(draft,saved,area,false);wholeScopes.delete(scopeKey());drafts.set(scopeKey(),draft);sync();code.show('',true);notice('已恢复当前区域保存的草稿。');
}
function disableArea(area){if(!ready()||!draft||area==='bubble')return true;
 var t=parseScope(),saved=currentDraft(),own=api.entry(t.type,t.id),v=sectionValues(saved,api.defaults(),area,false);
 if(!own&&t.type==='global')return true;
 if(equal(v,api.defaults())){if(!api.disable(t.type,t.id,own?.values||saved))return false;}
 else if(!api.save(t.type,t.id,v))return false;
 drafts.set(scopeKey(),sectionValues(draft,v,area,false));wholeScopes.delete(scopeKey());load();return true;
}
$('skinDisable').addEventListener('click',()=>{if(!ready()||!confirm('只还原当前范围的整套控件皮肤，保留列表排版、气泡和已存方案？'))return;
 var t=parseScope(),own=api.entry(t.type,t.id);if(api.disable(t.type,t.id,own?.values||validDraft()||api.defaults())){drafts.delete(scopeKey());wholeScopes.delete(scopeKey());load();notice('整套控件皮肤已还原；其他排版与预设不变。');}
});
$('skinReadSaved').addEventListener('click',()=>{if(!ready())return;var t=parseScope(),own=api.entry(t.type,t.id);if(!own)return;draft=api.clean(own.values)||api.defaults();drafts.set(scopeKey(),draft);sync();notice('已读取上次样式草稿，确认应用才生效。');});
$('skinInherit').addEventListener('click',()=>{if(!ready())return;var t=parseScope();if(api.inherit(t.type,t.id)){drafts.delete(scopeKey());load();notice('已恢复跟随全局。');}});
var common={list:{listHeaderBg:'headerBg',listHeaderText:'headerText',listOuterBg:'stageBg',listCanvasBg:'listBg',listRowBg:'itemBg',listNameColor:'textColor',listPreviewColor:'previewColor',listTimeColor:'timeColor',listDividerColor:'itemBorderColor',listAvatarSide:'avatarSide'},detail:{headBg:'headerBg',streamBg:'chatBg',composerBg:'composerBg',inputBg:'inputBg',placeholderColor:'inputText',dateColor:'dateColor'}};
function unmountFields(){
 for(const f of Object.values(surfaceMap)){if(!f.toggle)continue;const row=f.toggle.closest('.skin-surface-row');if(!f.originalHost)f.originalHost=row.parentNode;
  if(row.closest('.field')){row.closest('.field').removeAttribute('data-skin-owns-value');f.originalHost.append(row);}
  f.toggle.nextElementSibling.textContent=f.spec[2];f.toggle.removeAttribute('aria-label');
 }
}
function mountFields(){
 unmountFields();if(activeArea==='bubble'||scope!=='global')return;
 for(const [name,k] of Object.entries(common[activeArea]||{})){
  const f=surfaceMap[name],field=$('edit-'+k)?.closest('.field');if(!f||!field||!f.toggle)continue;
  const row=f.toggle.closest('.skin-surface-row');f.toggle.nextElementSibling.textContent='使用皮肤分层';f.toggle.setAttribute('aria-label',f.spec[2]+'：使用皮肤分层');field.append(row);field.dataset.skinOwnsValue=String(f.toggle.checked);
 }
}
function presentPreview(){
 const area=document.documentElement.dataset.edition||activeArea,skinMode=ready()&&!!draft&&area==='detail'&&(scope!=='global'||owner==='skin');
 $('skinPreview').hidden=!skinMode;$('mockList').hidden=area!=='list';$('mockDetail').hidden=area==='list'||skinMode;
}
function context(next){
 if(!ready()||!draft)return;
 if(next!==activeArea){
   drafts.set(scopeKey(),draft);if(activeArea==='detail')lastDetailScope=scope;
   activeArea=next;var target=next==='detail'?lastDetailScope:'global';
   if(scope!==target){scope=target;$('skinScope').value=target;load();}
   owner='base';
 }
 const local=activeArea==='detail'&&scope!=='global';
 $('skinSections').hidden=activeArea==='bubble';$('skinScope').closest('.skin-scope').hidden=activeArea!=='detail';
 document.documentElement.toggleAttribute('data-editor-local-detail',local);
 $('applyButton').textContent=activeArea==='list'?'应用到聊天首页':activeArea==='bubble'?'应用气泡':local?(parseScope().type==='group'?'应用到当前群聊':'应用到当前角色'):'应用到聊天';
 for(const el of $('skinSections').querySelectorAll(':scope>details'))el.hidden=activeArea==='list'?el.id!=='skinSurfaceList':el.id==='skinSurfaceList';
 $('skinSections').querySelector('.skin-preview-tabs').hidden=activeArea!=='detail';$('skinCodeSection').hidden=activeArea==='bubble';

 $('skinInherit').hidden=!local;mountFields();syncSurfaces();presentPreview();
}
document.addEventListener('focusin',e=>{
 if(e.target.closest('#skinSections,#skinCodeSection,.skin-surface-row,.skin-scope')){owner='skin';presentPreview();}
 else if(e.target.closest('#editorFields,#imagePanel,#cssExchange')&&!e.target.closest('#skinCodeSection')){owner='base';presentPreview();}
});
window.MaoUnifiedSkin={stage:stage,disableArea:disableArea,restoreArea:restoreArea,unmountFields:unmountFields,context:context,preview:presentPreview,local:()=>scope!=='global',owner:()=>owner};
function init(){if(!window.__MAO_ACCOUNT_SCOPE__?.ready)return false;account=window.__MAO_ACCOUNT_SCOPE__.accountId;loadScopes();renderPresets();for(var k of api.slots)makeSlot(k,['back','menu','status'].includes(k)?$('skinTopFields'):$('skinBottomFields'));makeSurfaceFields();load();context(activeArea);
 var params=new URLSearchParams(location.search);if(['interface','menu'].includes(params.get('edit'))){owner='skin';setView(params.get('edit')==='menu'?'menu':'detail');presentPreview();if(params.get('edit')==='menu')$('skinSurfaceMenu').open=true;}
 return true;}
if(!init()){var count=0,timer=setInterval(()=>{if(init()||++count>=20){clearInterval(timer);if(!account)notice('账号未就绪，请重新进入工作台。');}},150);window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});}
document.addEventListener('visibilitychange',()=>{if(document.hidden)api.clear($('skinPreview'));else if(draft&&ready())paint();});window.addEventListener('pagehide',()=>api.clear($('skinPreview')));
})();
