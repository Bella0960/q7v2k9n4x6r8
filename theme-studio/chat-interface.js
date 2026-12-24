(function(){'use strict';var api=window.MaoChatInterfaceSkin,$=id=>document.getElementById(id),draft=null,scope='global',account=null,uploadLease=null,fieldMap={},drafts=new Map(),code=null;
function ready(){return window.__MAO_ACCOUNT_SCOPE__?.ready===true&&window.__MAO_ACCOUNT_SCOPE__.accountId===account;}
function notice(v){$('skinState').textContent=v;}
function codeNotice(v){$('skinCodeState').textContent=v;}
function parseScope(){var i=scope.indexOf(':');return i<0?{type:'global',id:''}:{type:scope.slice(0,i),id:scope.slice(i+1)};}
function scopeKey(){return JSON.stringify(parseScope());}
function currentDraft(){var t=parseScope();return api.entry(t.type,t.id)?.values||api.resolve(t.type,t.id)||api.defaults();}
function create(tag,cls,text){var el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;}
function addOptions(select,pairs){pairs.forEach(x=>select.add(new Option(x[1],x[0])));}
function label(container,id,text){var l=create('label','',text);l.htmlFor=id;container.append(l);return l;}
function input(container,id,type,value){var el=create('input');el.id=id;el.type=type;el.value=value;container.append(el);return el;}
function loadScopes(){for(var [key,type] of [['ai_custom_characters','role'],['phone_groups','group']]){try{var rows=JSON.parse(localStorage.getItem(key)||'[]');if(!Array.isArray(rows))continue;for(var r of rows){if(r&&r.id!=null&&String(r.id)&&String(r.id).length<=128)$('skinScope').add(new Option((type==='group'?'群聊 · ':'角色 · ')+String(r.name||r.groupName||r.nickname||r.id).slice(0,40),type+':'+r.id));}}catch(_){}}}
function validDraft(){return draft&&api.clean(draft);}
function paint(){if(!ready())return;var c=validDraft();if(!c){notice('请完成文字或上传图标，草稿尚未应用。');return;}api.paint($('skinPreview'),c);document.querySelectorAll('[data-preset]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.preset===draft.preset)));}
function changed(){paint();notice('草稿已更新，确认后应用。');}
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
function sync(){for(var k of api.slots)syncSlot(k);$('skinPlaceholderMode').value=draft.placeholderMode;$('skinPlaceholder').value=draft.placeholder;$('skinPlaceholder').disabled=draft.placeholderMode!=='text';$('skinOrnaments').value=draft.ornaments;$('skinSeparator').value=draft.separator;$('skinSeparator').disabled=draft.ornaments!=='custom';$('skinInherit').hidden=scope==='global';paint();}
function load(){draft=drafts.get(scopeKey())||currentDraft();draft=JSON.parse(JSON.stringify(draft));sync();code.show('',true);codeNotice('复制给 AI 或直接粘贴当前界面样式。');notice('当前为独立草稿，选择应用才生效。');}
function pick(slot){if(!ready())return;uploadLease={scope:scopeKey(),account:account,slot};$('skinImageFile').click();}
$('skinImageFile').addEventListener('change',async function(){var file=this.files&&this.files[0],lease=uploadLease;this.value='';uploadLease=null;if(!file||!lease||!ready())return;notice('正在本机缩放图标…');try{var id=await api.upload(file,lease.slot);if(!ready()||lease.scope!==scopeKey()||lease.account!==account)return;var c=draft.controls[lease.slot];c.image=id;c.mode='icon';syncSlot(lease.slot);changed();}catch(e){if(ready()&&lease.scope===scopeKey())notice(e.message||'图标上传失败，原草稿保留。');}});
$('skinScope').addEventListener('change',function(){if(!ready())return;code.flush();drafts.set(scopeKey(),draft);scope=this.value;load();});
$('skinFollowPreset').addEventListener('click',()=>{if(!ready())return;api.slots.forEach(k=>{draft.controls[k].mode='preset';});draft.placeholderMode='preset';draft.ornaments='preset';sync();changed();});
$('skinPlaceholderMode').addEventListener('change',function(){draft.placeholderMode=this.value;$('skinPlaceholder').disabled=this.value!=='text';changed();});
$('skinPlaceholder').addEventListener('input',function(){draft.placeholder=this.value;changed();});
$('skinOrnaments').addEventListener('change',function(){draft.ornaments=this.value;$('skinSeparator').disabled=this.value!=='custom';changed();});
$('skinSeparator').addEventListener('input',function(){draft.separator=this.value;changed();});
$('skinPreview').addEventListener('click',function(e){var slot=e.target.closest('[data-preview-slot]')?.dataset.previewSlot;if(!slot)return;var section=slot==='placeholder'?$('skinInput'):['back','menu','status'].includes(slot)?$('skinTop'):$('skinBottom');section.open=true;(slot==='placeholder'?section:$('skin-control-'+slot)).scrollIntoView({block:'start'});});
function copyText(text){function fallback(){code.show(text,true);$('skinCode').focus();$('skinCode').select();try{if(document.execCommand('copy')){codeNotice('已复制给 AI。');return;}}catch(_){}codeNotice('代码已选中，长按复制即可。');}if(navigator.clipboard?.writeText)navigator.clipboard.writeText(text).then(()=>codeNotice('已复制给 AI。'),fallback);else fallback();}
function doImport(text){var c=api.decode(text,draft);if(!c){codeNotice('代码不匹配或本地图标缺失；原草稿保留。');return false;}draft=c;sync();codeNotice('预览已更新，确认后应用。');return true;}
code=window.MaoWorkbenchCodeInput.attach({field:$('skinCode'),paste:$('skinPaste'),ready:()=>ready()&&!!draft,lease:()=>scopeKey()+'|'+account,status:codeNotice,parse:doImport});
$('skinCopy').addEventListener('click',()=>{var t=api.portable(draft);if(t)copyText(t);});
$('skinRead').addEventListener('click',()=>{var t=api.portable(draft);if(t){code.show(t,true);codeNotice('当前样式代码。');}});
$('skinImport').addEventListener('click',()=>{$('skinCodeFile').click();});
$('skinCodeFile').addEventListener('change',async function(){var f=this.files&&this.files[0],k=scopeKey();this.value='';if(!f||!ready())return;if(f.size>16384){codeNotice('文件需小于16 KiB。');return;}try{var text=await f.text();if(!ready()||k!==scopeKey())return;code.show(text,false);code.flush();}catch(_){codeNotice('文件无法读取。');}});
$('skinExport').addEventListener('click',()=>{var t=api.portable(draft);if(!t)return;var url=URL.createObjectURL(new Blob([t],{type:'application/json'}));var a=create('a');a.href=url;a.download='mao-chat-interface.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1200);codeNotice('已导出样式文件。');});
$('skinRestore').addEventListener('click',()=>{if(!ready())return;drafts.delete(scopeKey());load();notice('已恢复保存的草稿。');});
$('skinApply').addEventListener('click',()=>{if(!ready()||!code.flush())return;var t=parseScope(),c=validDraft();if(c&&api.save(t.type,t.id,c))notice('已应用到选定的聊天范围。');else notice('无法保存，请检查参数和本机存储。');});
$('skinDisable').addEventListener('click',()=>{if(!ready())return;var t=parseScope();if(api.disable(t.type,t.id,validDraft()||api.defaults())){api.clear($('skinPreview'));notice('已停用，聊天恢复原配置。');}else notice('无法停用。');});
$('skinInherit').addEventListener('click',()=>{if(!ready())return;var t=parseScope();if(api.inherit(t.type,t.id)){drafts.delete(scopeKey());load();notice('已恢复跟随全局。');}});
function init(){if(!window.__MAO_ACCOUNT_SCOPE__?.ready)return false;account=window.__MAO_ACCOUNT_SCOPE__.accountId;loadScopes();renderPresets();for(var k of api.slots)makeSlot(k,['back','menu','status'].includes(k)?$('skinTopFields'):$('skinBottomFields'));load();window.MaoWorkbenchPreview?.install({preview:'#skinPreview',controls:'#skinPreviewControls'});return true;}
if(!init()){var count=0,timer=setInterval(()=>{if(init()||++count>=20){clearInterval(timer);if(!account)notice('账号未就绪，请重新进入工作台。');}},150);window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});}
document.addEventListener('visibilitychange',()=>{if(document.hidden)api.clear($('skinPreview'));else if(draft&&ready())paint();});window.addEventListener('pagehide',()=>api.clear($('skinPreview')));
})();
