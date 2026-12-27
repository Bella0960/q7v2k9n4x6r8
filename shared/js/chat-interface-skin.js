/* Account-scoped, opt-in visual skins for the existing R21 controls.
 * Never replaces the button nodes, listeners, form, message data or original
 * theme records. Local icon blobs are stored in the backed-up theme asset DB.
 */
(function(g){'use strict';if(g.MaoChatInterfaceSkin)return;
var KEY='maomao_theme_chat_interface_v1',OWN=Object.prototype.hasOwnProperty,slots=['back','menu','status','plus','gen','send'],LABEL={back:'返回',menu:'对话菜单',status:'对话档案',plus:'更多聊天功能',gen:'生成回复',send:'发送文字'},DEFAULT_LABEL={back:'[ BACK ]',menu:'[ MENU ]',status:'ARCHIVE / CHAT',plus:'[ + ]',gen:'GEN',send:'SEND'};
var artSlots=['headArt','composerArt','inputArt'];
var PRESETS={
 original:{name:'Mao. 原版',hint:'保持已确认的聊天原稿',swatches:['#f7f7f7','#ffffff','#666666']},
 green:{name:'清绿对话',hint:'微信式绿色对话灵感',swatches:['#ededed','#ffffff','#96e66f'],labels:{back:'‹',menu:'···',plus:'+',gen:'续写',send:'发送'},placeholder:'输入消息'},
 sky:{name:'晴蓝对话',hint:'QQ式蓝色对话灵感',swatches:['#eef5fb','#ffffff','#459bed'],labels:{back:'‹',menu:'···',plus:'+',gen:'生成',send:'发送'},placeholder:'说点什么…'},
 sms:{name:'短信圆泡',hint:'iOS短信式简洁圆泡',swatches:['#ffffff','#e9e9eb','#087cf0'],labels:{back:'‹',menu:'···',plus:'+',gen:'续写',send:'↑'},placeholder:'信息'},
 paper:{name:'冷白纸面',hint:'清透中性色与细边角',swatches:['#f8f8f8','#ffffff','#e7e6e4'],labels:{back:'‹',menu:'···',plus:'+',gen:'继续',send:'发送'},placeholder:'写下一句话…'},
 rose:{name:'柔粉日记',hint:'浅粉与奶白色对话',swatches:['#fff8f9','#ffffff','#f1d6e1'],labels:{back:'‹',menu:'···',plus:'+',gen:'续写',send:'发送'},placeholder:'写点什么…'},
 night:{name:'夜间对话',hint:'深色纸面与低饱和蓝',swatches:['#15202e','#293545','#476581'],labels:{back:'‹',menu:'···',plus:'+',gen:'续写',send:'发送'},placeholder:'输入消息'}
};
/* Sparse, typed overrides: absent fields never change the approved default.
 * Colors are literals only; opacity modifies the paint layer, not its children.
 * New names form the stable, portable editor/runtime contract. */
var FIELDS=Object.freeze({
 listHeaderBg:['list','paint','顶部背景','#FFFFFF',100],
 listHeaderText:['list','color','导航文字','#333333'],
 listOuterBg:['list','paint','首页底色','#F7F7F7',100],
 listCanvasBg:['list','paint','列表底纸','#FFFFFF',100],
 listRowBg:['list','paint','会话卡片背景','#F5F5F5',100],
 listNameColor:['list','color','联系人名称','#333333'],
 listPreviewColor:['list','color','消息摘要','#777777'],
 listTimeColor:['list','color','首页时间','#888888'],
 listFooterBg:['list','paint','音乐栏底纸','#FFFFFF',0],
 listFooterText:['list','color','音乐与歌词文字','#777777'],
 listDividerColor:['list','color','首页分隔细线','#DDDDDD'],
 listAvatarSide:['list','choice','头像位置','right',['left','right']],
 listNameWeight:['list','choice','姓名字重','400',['400','500','600','700']],
 listTimeSize:['list','number','时间字号',10,8,16],
 headBg:['chat','paint','顶部背景','#FFFFFF',100],
 headArt:['chat','asset','顶部整块图片',''],
 headArtFit:['chat','choice','顶部图片铺放','cover',['cover','contain','stretch','repeat']],
 headArtOpacity:['chat','number','顶部图片浓度 %',100,0,100],
 composerArt:['chat','asset','底部整块图片',''],
 composerArtFit:['chat','choice','底部图片铺放','cover',['cover','contain','stretch','repeat']],
 composerArtOpacity:['chat','number','底部图片浓度 %',100,0,100],
 inputArt:['chat','asset','输入框图片',''],
 inputArtFit:['chat','choice','输入框图片铺放','cover',['cover','contain','stretch','repeat']],
 streamBg:['chat','paint','消息底纸','#F7F7F7',0],
 composerBg:['chat','paint','底部背景','#FFFFFF',100],
 inputBg:['chat','paint','输入框底色','#FFFFFF',100],
 inputColor:['chat','color','输入文字','#333333'],
 placeholderColor:['chat','color','输入提示','#777777'],
 inputSize:['chat','number','输入字号',14,12,22],
 statusColor:['meta','color','档案状态颜色','#777777'],
 statusSize:['meta','number','档案状态字号',10,8,18],
 dateColor:['meta','color','日期颜色','#888888'],
 dateSize:['meta','number','日期字号',11,9,18],
 metaColor:['meta','color','时间/状态颜色','#888888'],
 metaSize:['meta','number','时间/状态字号',10,8,18],
 systemColor:['meta','color','系统消息颜色','#888888'],
 systemBg:['meta','paint','系统消息背景','#FFFFFF',0],
 systemSize:['meta','number','系统消息字号',11,9,18],
 quoteColor:['meta','color','引用文字颜色','#777777'],
 quoteBg:['meta','paint','引用背景','#FFFFFF',0],
 quoteBorder:['meta','color','引用边线颜色','#D0D0D0'],
 quoteSize:['meta','number','引用字号',12,10,18],
 menuBg:['menu','paint','功能菜单底纸','#FFFFFF',95],
 menuText:['menu','color','功能菜单文字','#333333'],
 menuDivider:['menu','color','功能菜单细线','#D0D0D0']
});
function color(v){return typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)?v.toUpperCase():null;}
function surface(value){if(!object(value))return null;var out={};
 for(var k of Object.keys(value)){if(!OWN.call(FIELDS,k))return null;var f=FIELDS[k],v=value[k],kind=f[1];
  if(kind==='paint'){if(!object(v)||Object.keys(v).length!==2||!OWN.call(v,'color')||!OWN.call(v,'opacity')||!color(v.color)||!Number.isInteger(v.opacity)||v.opacity<0||v.opacity>100)return null;out[k]={color:color(v.color),opacity:v.opacity};}
  else if(kind==='asset'){if(!validId(v))return null;out[k]=v;}
  else if(kind==='color'){if(!color(v))return null;out[k]=color(v);}
  else if(kind==='number'){if(!Number.isInteger(v)||v<f[4]||v>f[5])return null;out[k]=v;}
  else if(kind==='choice'){if(!f[4].includes(v))return null;out[k]=v;}
 }return out;}
function forScope(c,type){if(!c)return null;if(type!=='global')for(var k of Object.keys(c.surface))if(FIELDS[k][0]==='list')delete c.surface[k];return c;}
function allowedScope(c,type){return !!c&&(type==='global'||!Object.keys(c.surface).some(function(k){return FIELDS[k][0]==='list';}));}
/* One explicit palette action generates a coordinated (still editable)
 * draft; the earlier preset click continues to affect the conversation only. */
var PALETTES={
 green:['#EDEDED','#F6F6F6','#202020','#727272','#FFFFFF','#19974C','#D1D1D1'],
 sky:['#EEF5FB','#F8FBFF','#25354A','#57708A','#FFFFFF','#287BD0','#C9DAEB'],
 sms:['#FFFFFF','#FFFFFF','#141414','#75757A','#F2F2F5','#0074DF','#D1D1D5'],
 paper:['#F8F8F8','#FFFFFF','#222222','#777777','#EFEFEF','#444444','#D9D9D9'],
 rose:['#FFF8F9','#FFFFFF','#56404B','#8B6676','#FFFFFF','#9F4C71','#E7D9DE'],
 night:['#15202E','#1B2939','#F2F4F6','#C3CBD4','#263748','#D4E8FD','#54677D']
};
function palette(config,type){var c=clean(config);if(!allowedScope(c,type))return null;var a=PALETTES[c.preset],map={};
 if(a){function p(color,opacity){return {color:color,opacity:opacity};}
  Object.assign(map,{listHeaderBg:p(a[1],96),listHeaderText:a[5],listOuterBg:p(a[0],100),listCanvasBg:p(a[0],85),listRowBg:p(a[4],85),listNameColor:a[2],listPreviewColor:a[3],listTimeColor:a[3],listFooterBg:p(a[1],90),listFooterText:a[3],listDividerColor:a[6],headBg:p(a[1],92),streamBg:p(a[0],30),composerBg:p(a[1],92),inputBg:p(a[4],100),inputColor:a[2],placeholderColor:a[3],statusColor:a[3],dateColor:a[3],metaColor:a[3],systemColor:a[3],systemBg:p(a[1],45),quoteColor:a[3],quoteBg:p(a[1],40),quoteBorder:a[6],menuBg:p(a[1],94),menuText:a[2],menuDivider:a[6]});}
 for(var k of Object.keys(FIELDS)){if(type!=='global'&&FIELDS[k][0]==='list')continue;if(!['paint','color'].includes(FIELDS[k][1]))continue;if(OWN.call(map,k))c.surface[k]=map[k];else if(!a)delete c.surface[k];}return clean(c);}
function object(v){return v&&typeof v==='object'&&!Array.isArray(v);}
function ready(){return g.__MAO_ACCOUNT_SCOPE__?.ready===true&&typeof g.__MAO_ACCOUNT_SCOPE__.accountId==='string'&&!!g.__MAO_ACCOUNT_SCOPE__.accountId;}
function validId(v){return typeof v==='string'&&/^as_[A-Z2-7]{32}$/.test(v);}
function text(v,max){return typeof v==='string'&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v)?v:null;}
function defaults(){var out={preset:'original',controls:{},placeholderMode:'preset',placeholder:'',ornaments:'preset',separator:'|',surface:{}};
 slots.forEach(function(k){out.controls[k]={mode:'preset',text:'',image:'',size:20,textSize:12,color:''};});return out;}
function clean(raw){if(!object(raw)||!OWN.call(PRESETS,raw.preset)||!object(raw.controls))return null;var out=defaults();out.preset=raw.preset;
 if(!['preset','original','text'].includes(raw.placeholderMode)||text(raw.placeholder,80)===null||!['preset','original','none','custom'].includes(raw.ornaments)||text(raw.separator,4)===null)return null;
 var appearance=surface(OWN.call(raw,'surface')?raw.surface:{});if(appearance===null)return null;out.surface=appearance;
 out.placeholderMode=raw.placeholderMode;out.placeholder=raw.placeholder;out.ornaments=raw.ornaments;out.separator=raw.separator;
 for(var k of slots){var c=raw.controls[k];if(!object(c)||!['preset','original','text','icon'].includes(c.mode)||text(c.text,16)===null||(!validId(c.image)&&c.image!=='')||!Number.isInteger(c.size)||c.size<12||c.size>32||!Number.isInteger(c.textSize)||c.textSize<10||c.textSize>18||!(c.color===''||/^#[0-9a-f]{6}$/i.test(c.color)))return null;
 if(c.mode==='text'&&!c.text.trim())return null;if(c.mode==='icon'&&!validId(c.image))return null;
 out.controls[k]={mode:c.mode,text:c.text,image:c.image,size:c.size,textSize:c.textSize,color:c.color};}return out;}
function target(type,id){type=String(type||'global');id=type==='global'?'':String(id||'');return ['global','role','group'].includes(type)&&id.length<=128&&(type==='global'||id)?{type:type,id:id}:null;}
function read(){if(!ready())return null;try{var raw=localStorage.getItem(KEY);if(!raw)return {v:1,entries:[]};var v=JSON.parse(raw),seen=new Set();if(!object(v)||v.v!==1||!Array.isArray(v.entries)||v.entries.length>160)return null;for(var e of v.entries){var t=target(e.type,e.id),k=t&&JSON.stringify(t);if(!t||seen.has(k)||typeof e.enabled!=='boolean'||!clean(e.values))return null;seen.add(k);}return v;}catch(_){return null;}}
function own(type,id){var t=target(type,id),v=read();return t&&v?v.entries.find(function(e){return e.type===t.type&&e.id===t.id;})||null:null;}
function resolve(type,id){var t=target(type,id);if(!t)return null;var e=own(t.type,t.id);if(!e&&t.type!=='global')e=own('global','');return e&&e.enabled?forScope(clean(e.values),t.type):null;}
function write(type,id,values,enabled,remove){var t=target(type,id),v=read(),c=remove?null:clean(values);if(!t||!v||!remove&&!allowedScope(c,t.type))return false;v.entries=v.entries.filter(function(e){return e.type!==t.type||e.id!==t.id;});if(!remove)v.entries.push({type:t.type,id:t.id,enabled:enabled===true,values:c});if(v.entries.length>160)return false;try{var raw=JSON.stringify(v);localStorage.setItem(KEY,raw);if(localStorage.getItem(KEY)!==raw)return false;g.dispatchEvent(new CustomEvent('mao:chat-interface-skin-change'));return true;}catch(_){return false;}}
function portable(config){var c=clean(config);if(!c)return null;slots.forEach(function(k){delete c.controls[k].image;});Object.keys(FIELDS).forEach(function(k){if(FIELDS[k][1]==='asset'){delete c.surface[k];return;}if(!OWN.call(c.surface,k))c.surface[k]=null;});return JSON.stringify({format:'mao-chat-interface-v1',values:c},null,2)+'\n';}
function decode(source,base){if(typeof source!=='string'||source.length>16384)return null;try{var p=JSON.parse(source),b=clean(base);if(!object(p)||Object.keys(p).length!==2||p.format!=='mao-chat-interface-v1'||!object(p.values)||!b)return null;var incoming=p.values,keys=['preset','controls','placeholderMode','placeholder','ornaments','separator','surface'];if(Object.keys(incoming).some(k=>!keys.includes(k)))return null;for(var k of keys){if(k!=='controls'&&k!=='surface'&&OWN.call(incoming,k))b[k]=incoming[k];}if(OWN.call(incoming,'surface')){if(!object(incoming.surface))return null;for(var k of Object.keys(incoming.surface)){if(!OWN.call(FIELDS,k)||FIELDS[k][1]==='asset')return null;if(incoming.surface[k]===null)delete b.surface[k];else b.surface[k]=incoming.surface[k];}}if(OWN.call(incoming,'controls')){if(!object(incoming.controls))return null;for(var slot of Object.keys(incoming.controls)){var x=incoming.controls[slot];if(!slots.includes(slot)||!object(x)||Object.keys(x).some(v=>!['mode','text','size','textSize','color'].includes(v)))return null;Object.assign(b.controls[slot],x);}}return clean(b);}catch(_){return null;}}
/* Portable strictly typed CSS variables; never inserted as a stylesheet.
 * JSON remains the full interface exchange format, CSS edits surfaces only. */
function portableCSS(config,type){var c=clean(config);if(!allowedScope(c,type))return null;return '.mao-chat-interface {\n'+Object.keys(FIELDS).filter(k=>FIELDS[k][1]!=='asset'&&(type==='global'||FIELDS[k][0]!=='list')).map(function(k){var v=c.surface[k],f=FIELDS[k];var literal=v===undefined?'initial':f[1]==='choice'?v:k.endsWith('ArtOpacity')?v+'%':surfaceValue(k,v);return '  /* '+f[2]+' */\n  '+cssKey(k)+': '+literal+';';}).join('\n')+'\n}\n';}
function decodeCSS(source,base,type){if(typeof source!=='string'||source.length>16384)return null;var b=clean(base);if(!allowedScope(b,type))return null;var m=source.replace(/\/\*[\s\S]*?\*\//g,'').trim().match(/^\.mao-chat-interface\s*\{([^{}]*)\}$/);if(!m)return null;
 var parts=m[1].split(';'),seen=new Set(),names=Object.fromEntries(Object.keys(FIELDS).filter(k=>FIELDS[k][1]!=='asset').map(k=>[cssKey(k),k]));if(parts.pop().trim())return null;
 for(var part of parts){var d=part.trim().match(/^(--mao-ui-surface-[a-z-]+)\s*:\s*(.+)$/);if(!d||!OWN.call(names,d[1])||seen.has(d[1]))return null;seen.add(d[1]);var k=names[d[1]],f=FIELDS[k],v=d[2].trim();if(type!=='global'&&f[0]==='list')return null;
  if(v==='initial'){delete b.surface[k];continue;}
  if(f[1]==='paint'){var q=v.match(/^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(0(?:\.\d{1,2})?|1(?:\.0{1,2})?)\s*\)$/);if(q){var rgb=q.slice(1,4).map(Number);if(rgb.some(n=>n>255))return null;b.surface[k]={color:'#'+rgb.map(n=>n.toString(16).padStart(2,'0')).join(''),opacity:Math.round(Number(q[4])*100)};}else if(color(v)){b.surface[k]={color:v,opacity:100};}else return null;}
  else if(f[1]==='number'){if(k.endsWith('ArtOpacity')?!/^\d{1,3}%$/.test(v):!/^\d{1,2}px$/.test(v))return null;b.surface[k]=parseInt(v,10);}
  else b.surface[k]=v;
 }return seen.size?clean(b):null;}
/* Theme-package integration uses this read-only transactional plan, so it can
 * retain/revalidate all image references and commit alongside other parts. */
function preparePackageRow(type,id,config){var t=target(type,id),c=clean(config);if(!t||!allowedScope(c,t.type))return {ok:false,error:'界面皮肤范围或参数无效'};try{var raw=localStorage.getItem(KEY),v=read();if(!v||localStorage.getItem(KEY)!==raw)return {ok:false,error:'界面皮肤存储已变化'};v.entries=v.entries.filter(function(e){return e.type!==t.type||e.id!==t.id;});v.entries.push({type:t.type,id:t.id,enabled:true,values:c});if(v.entries.length>160)return {ok:false,error:'界面皮肤配置已满'};return {ok:true,value:{key:KEY,raw:raw,next:JSON.stringify(v)}};}catch(_){return {ok:false,error:'界面皮肤存储不可用'};}}
function packageAssets(config){var c=clean(config);if(!c)return null;return slots.filter(function(k){return validId(c.controls[k].image);}).map(function(k){return {slot:'chat-interface.'+k,id:c.controls[k].image};}).concat(artSlots.filter(k=>validId(c.surface[k])).map(k=>({slot:'chat-interface.'+k,id:c.surface[k]})));}
function repo(){if(!ready()||!g.PhoneStorage?.MediaRepository)return null;return new g.PhoneStorage.MediaRepository();}
async function upload(file,slot){var a=g.__MAO_ACCOUNT_SCOPE__,store=repo();if(!store||!(slots.includes(slot)||artSlots.includes(slot))||!file||!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>8*1024*1024)throw Error('请选择 8 MiB 以内 PNG、JPG 或 WebP 静态图标');
 var bytes=new Uint8Array(await file.slice(0,16).arrayBuffer()),mime=file.type;
 if(mime==='image/png'&&!(bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71)||mime==='image/jpeg'&&!(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)||mime==='image/webp'&&!(String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP'))throw Error('文件格式无效');
 var blob=await new Promise(function(ok,no){var url=URL.createObjectURL(file),img=new Image(),timer,done=false;function end(err,v){if(done)return;done=true;clearTimeout(timer);img.onload=img.onerror=null;URL.revokeObjectURL(url);err?no(err):ok(v);}img.onload=function(){try{var w=img.naturalWidth,h=img.naturalHeight;if(!w||!h||w>4096||h>4096||w*h>16000000)throw Error('图片尺寸过大');var scale=Math.min(1,(artSlots.includes(slot)?1024:128)/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));c.getContext('2d').drawImage(img,0,0,c.width,c.height);c.toBlob(function(b){end(b?null:Error('图标缩放失败'),b);},'image/png');}catch(e){end(e);}};img.onerror=function(){end(Error('图片无法读取'));};timer=setTimeout(function(){end(Error('图片读取超时'));},8000);img.src=url;});
 if(a!==g.__MAO_ACCOUNT_SCOPE__||!ready())throw Error('账号已切换');if(blob.size>3500000)throw Error('素材过大，请压缩后重试');var result=await store.putBlob(blob,{type:'image',mimeType:blob.type,ownerType:'theme-studio',ownerId:'chat-interface.'+slot,binaryStorage:'bytes-v1'});if(!result?.ok||!validId(result.value?.assetId)||a!==g.__MAO_ACCOUNT_SCOPE__)throw Error('图标保存失败');return result.value.assetId;}
async function asset(id){if(!validId(id))return null;var a=g.__MAO_ACCOUNT_SCOPE__,s=repo();if(!s)return null;try{var v=await s.toObjectUrl(id);if(!v?.ok||!v.value)return null;if(a!==g.__MAO_ACCOUNT_SCOPE__||!ready()){v.value.revoke();return null;}return v.value;}catch(_){return null;}}
var map={back:'.chat-head > button:first-child',menu:'.chat-head > button:last-child',status:'.chat-head .status',plus:'.composer-row .plus',gen:'.composer-row .gen',send:'.composer-row .send'},states=new WeakMap();
function cssKey(k){return '--mao-ui-surface-'+k.replace(/[A-Z]/g,function(x){return '-'+x.toLowerCase();});}
function surfaceValue(k,v){if(k.endsWith('ArtFit'))return v==='stretch'?'100% 100%':v==='repeat'?'auto':v;if(k.endsWith('ArtOpacity'))return String(v/100);if(k==='listAvatarSide')return v==='left'?'-1':'0';var type=FIELDS[k][1];if(type==='paint')return 'rgba('+parseInt(v.color.slice(1,3),16)+','+parseInt(v.color.slice(3,5),16)+','+parseInt(v.color.slice(5,7),16)+','+(v.opacity/100)+')';return type==='number'?v+'px':v;}
function paintSurface(root,config,groups){if(!root)return;var before=(root.getAttribute('data-mao-ui-surface')||'').split(' ').filter(Boolean),next=[];
 if(config&&config.surface)for(var k of Object.keys(config.surface)){if(!groups.includes(FIELDS[k][0])||FIELDS[k][1]==='asset')continue;root.style.setProperty(cssKey(k),surfaceValue(k,config.surface[k]));next.push(k);}
 before.forEach(function(k){if(OWN.call(FIELDS,k)&&!next.includes(k))root.style.removeProperty(cssKey(k));});
 if(next.length)root.setAttribute('data-mao-ui-surface',next.join(' '));else root.removeAttribute('data-mao-ui-surface');
}
function paintMenus(root,c){if(root.id!=='p-chat')return;['matrix','overlay'].forEach(function(id){paintSurface(document.getElementById(id),c,['menu']);});}
function paintHome(root,c){paintSurface(root,c&&clean(c),['list']);}
function controller(root){var state=states.get(root);if(!state){state={epoch:0,leases:new Map(),originalPlaceholder:null,signature:null};states.set(root,state);}return state;}
function resetVisual(root,s){artSlots.forEach(k=>{root.removeAttribute('data-mao-ui-art-'+k.toLowerCase());root.style.removeProperty('--mao-ui-art-'+k.toLowerCase());});paintSurface(root,null,[]);paintMenus(root,null);root.removeAttribute('data-mao-ui-skin');root.removeAttribute('data-mao-ui-ornaments');root.removeAttribute('data-mao-ui-separator');slots.forEach(function(k){var el=root.querySelector(map[k]);if(!el)return;el.removeAttribute('data-mao-ui-label');el.removeAttribute('data-mao-ui-icon');el.removeAttribute('data-mao-ui-sep');el.style.removeProperty('--mao-ui-icon');el.style.removeProperty('--mao-ui-size');el.style.removeProperty('--mao-ui-text-size');el.style.removeProperty('--mao-ui-color');if(el.hasAttribute('data-mao-ui-added-aria')){el.removeAttribute('aria-label');el.removeAttribute('data-mao-ui-added-aria');}});var input=root.querySelector('input[data-mao-ui-input],#messageInput');if(input&&s.originalPlaceholder!==null)input.setAttribute('placeholder',s.originalPlaceholder);}
function clear(root){var s=controller(root);s.signature=null;s.account=null;s.leases.forEach(function(entry){if(entry.asset)entry.asset.revoke();});s.leases.clear();resetVisual(root,s);}
function paint(root,config){if(!root)return;var c=config&&clean(config),s=controller(root),signature=JSON.stringify([g.__MAO_ACCOUNT_SCOPE__?.accountId,c]);if(s.signature===signature)return;var account=g.__MAO_ACCOUNT_SCOPE__?.accountId;s.leases.forEach(function(entry,k){if(s.account!==account||!c||(artSlots.includes(k)?c.surface[k]!==entry.id:c.controls[k].mode!=='icon'||c.controls[k].image!==entry.id)){s.leases.delete(k);if(entry.asset)entry.asset.revoke();}});s.account=account;resetVisual(root,s);s.signature=signature;if(!c)return;
 paintSurface(root,c,root.id==='p-chat'?['chat','meta']:['list','chat','meta','menu']);paintMenus(root,c);
 artSlots.forEach(function(k){var id=c.surface[k];if(!id)return;function attach(a){root.style.setProperty('--mao-ui-art-'+k.toLowerCase(),'url("'+a.url.replace(/["\\]/g,'')+'")');root.setAttribute('data-mao-ui-art-'+k.toLowerCase(),c.surface[k+'Fit']==='repeat'?'repeat':'once');}var entry=s.leases.get(k);if(entry){if(entry.asset)attach(entry.asset);}else{entry={id,asset:null};s.leases.set(k,entry);asset(id).then(function(a){if(!a){if(s.leases.get(k)===entry)s.leases.delete(k);return;}if(s.leases.get(k)!==entry){a.revoke();return;}entry.asset=a;attach(a);});}});
 var p=PRESETS[c.preset];if(c.preset!=='original')root.setAttribute('data-mao-ui-skin',c.preset);
 var input=root.querySelector('input[data-mao-ui-input],#messageInput');if(input){if(s.originalPlaceholder===null)s.originalPlaceholder=input.getAttribute('placeholder')||'';input.setAttribute('placeholder',c.placeholderMode==='text'?c.placeholder:c.placeholderMode==='original'?s.originalPlaceholder:p.placeholder||s.originalPlaceholder);}
 if(c.ornaments==='none'||c.ornaments==='preset'&&c.preset!=='original')root.setAttribute('data-mao-ui-ornaments','none');else if(c.ornaments==='custom'){root.setAttribute('data-mao-ui-ornaments','custom');root.setAttribute('data-mao-ui-separator',c.separator);root.querySelector(map.gen)?.setAttribute('data-mao-ui-sep',c.separator);}

 slots.forEach(function(k){var el=root.querySelector(map[k]),v=c.controls[k];if(!el)return;var label=v.mode==='text'?v.text:v.mode==='preset'?p.labels?.[k]:v.mode==='icon'?(v.text||DEFAULT_LABEL[k]):null;if(!label&&v.mode!=='icon')return;
 if(!el.hasAttribute('aria-label')){el.setAttribute('aria-label',LABEL[k]);el.setAttribute('data-mao-ui-added-aria','1');}el.setAttribute('data-mao-ui-label',label||DEFAULT_LABEL[k]);el.style.setProperty('--mao-ui-size',v.size+'px');el.style.setProperty('--mao-ui-text-size',v.textSize+'px');if(v.color)el.style.setProperty('--mao-ui-color',v.color);
 if(v.mode==='icon'){
  function attach(a){el.style.setProperty('--mao-ui-icon','url("'+a.url.replace(/["\\]/g,'')+'")');el.setAttribute('data-mao-ui-icon','1');}
  var entry=s.leases.get(k);
  if(entry){if(entry.asset)attach(entry.asset);}
  else{entry={id:v.image,asset:null};s.leases.set(k,entry);asset(v.image).then(function(a){if(!a){if(s.leases.get(k)===entry)s.leases.delete(k);return;}if(s.leases.get(k)!==entry){a.revoke();return;}entry.asset=a;attach(a);});}
 }
 });}
var installed=false;function install(runtime){if(installed)return;var root=document.getElementById('p-chat'),home=document.getElementById('p-home');if(!root&&!home)return;installed=true;
 function active(panel){return panel&&panel.classList.contains('active')&&panel.getAttribute('aria-hidden')!=='true';}
 function refresh(){var on=ready()&&!document.hidden;if(home)paintHome(home,on&&active(home)?resolve('global',''):null);if(!root)return;
  var current=runtime?.current?.();if(!on||!current||!active(root)){clear(root);return;}paint(root,resolve(current.type,current.id));}
 g.addEventListener('load',refresh,{once:true});g.addEventListener('mao:conversation-open',refresh);g.addEventListener('mao:chat-interface-skin-change',refresh);g.addEventListener('pageshow',refresh);g.addEventListener('pagehide',function(){if(root)clear(root);if(home)paintHome(home,null);});g.addEventListener('storage',refresh);document.addEventListener('visibilitychange',refresh);
 if(g.MutationObserver)[root,home].filter(Boolean).forEach(function(p){new MutationObserver(refresh).observe(p,{attributes:true,attributeFilter:['aria-hidden','class']});});refresh();}
 /* The split home shell loads the chat search runtime asynchronously, so its
  * opt-in appearance must not depend on the runtime being ready. */
 if(g.document&&/\/chat\/v21\/home\.html$/.test(g.location?.pathname||'')){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){install(g.MaoV21Chat);},{once:true});else install(g.MaoV21Chat);}
g.MaoChatInterfaceSkin=Object.freeze({KEY:KEY,PRESETS:PRESETS,slots:slots,labels:LABEL,fields:FIELDS,palette:palette,allowedScope:allowedScope,preparePackageRow:preparePackageRow,packageAssets:packageAssets,defaults:defaults,clean:clean,read:read,entry:own,resolve:resolve,save:(t,id,v)=>write(t,id,v,true,false),disable:(t,id,v)=>write(t,id,v,false,false),inherit:(t,id)=>write(t,id,null,false,true),portable:portable,decode:decode,portableCSS:portableCSS,decodeCSS:decodeCSS,upload:upload,paint:paint,paintHomePreview:paintHome,clear:clear,install:install});
})(window);
