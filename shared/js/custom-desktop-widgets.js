/* Account-local desktop specimens. Layout placement is intentionally separate. */
(function(g){
'use strict';
if(g.MAOCustomWidgets)return;
var KEY='maomao_theme_widgets_v1',LAYOUT='ds_layout_v14',ID=/^cw_[a-f0-9]{24}$/,ASSET=/^as_[A-Z2-7]{32}$/,MAX=40;
var TEMPLATES=['text','photo','split','quote','memo','clock','date','calendar','photo-overlay'];
var doc=g.document,source=doc&&doc.currentScript&&doc.currentScript.src;var assetsPromise=null;
function account(){var s=g.__MAO_ACCOUNT_SCOPE__;return s&&s.ready===true&&typeof s.accountId==='string'&&s.accountId?s.accountId:null;}
function validId(id){return typeof id==='string'&&ID.test(id);}
function assetId(id){return typeof id==='string'&&(id===''||ASSET.test(id));}
function makeId(){if(!account()||!g.crypto||!g.crypto.getRandomValues)return '';var bytes=g.crypto.getRandomValues(new Uint8Array(12));return 'cw_'+Array.from(bytes,function(n){return n.toString(16).padStart(2,'0');}).join('');}
function defaults(id){return {id:id,name:'未命名组件',template:'split',cols:2,rows:2,title:'',caption:'',body:'',background:'#f7f7f7',backgroundOpacity:100,color:'#222222',line:'#c0c0c0',borderWidth:1,align:'left',textSize:13,radius:2,padding:8,image:'',imagePosition:50};}
// A single grid cell is intended for pictures and short, typography-led text.
// The original nine compositions remain valid at their original three sizes.
function validSize(template,cols,rows){return (cols===1&&rows===1&&['photo','text'].includes(template))||(cols===2&&rows===2)||(cols===4&&[2,4].includes(rows));}
function clean(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||!validId(value.id))return null;
 var v=defaults(value.id),keys=['name','title','caption','body'],limits=[30,40,60,160];
 for(var i=0;i<keys.length;i++){var k=keys[i];if(typeof value[k]!=='string'||value[k].length>limits[i])return null;v[k]=value[k];}
 if(!v.name.trim())return null;v.name=v.name.trim();
 if(!TEMPLATES.includes(value.template)||!validSize(value.template,value.cols,value.rows)||!['left','center','right'].includes(value.align))return null;
 v.template=value.template;v.cols=value.cols;v.rows=value.rows;v.align=value.align;
 for(var k of ['background','color','line']){if(typeof value[k]!=='string'||!/^#[0-9a-f]{6}$/i.test(value[k]))return null;v[k]=value[k].toLowerCase();}
 for(var f of [['textSize',10,18],['radius',0,40],['padding',4,16],['imagePosition',0,100]]){var n=value[f[0]];if(typeof n!=='number'||!Number.isFinite(n)||!Number.isInteger(n)||n<f[1]||n>f[2])return null;v[f[0]]=n;}
 // New appearance fields are optional for historical saved and packaged widgets.
 for(var f of [['backgroundOpacity',0,100],['borderWidth',0,4]]){if(!Object.prototype.hasOwnProperty.call(value,f[0]))continue;var n=value[f[0]];if(typeof n!=='number'||!Number.isInteger(n)||n<f[1]||n>f[2])return null;v[f[0]]=n;}
 if(!assetId(value.image))return null;v.image=value.image;
 return v;
}
function read(){if(!account())return null;try{var raw=g.localStorage.getItem(KEY);if(raw===null)return {v:1,widgets:[]};var o=JSON.parse(raw);if(!o||o.v!==1||!Array.isArray(o.widgets)||o.widgets.length>MAX)return null;var seen=new Set(),list=[];for(var row of o.widgets){var v=clean(row);if(!v||seen.has(v.id))return null;seen.add(v.id);list.push(v);}return {v:1,widgets:list};}catch(e){return null;}}
function get(id){var s=read();return s&&s.widgets.find(function(w){return w.id===id;})||null;}
function placementIds(layout){if(!layout||!Array.isArray(layout.pages)||!layout.pages.every(Array.isArray)||!Array.isArray(layout.dock))return [];return Array.from(new Set(layout.pages.flat().concat(layout.dock,Array.isArray(layout.removed)?layout.removed:[]).filter(validId)));}
function placed(id){try{var raw=g.localStorage.getItem(LAYOUT);if(raw===null)return false;var o=JSON.parse(raw);if(!o||!Array.isArray(o.pages)||!o.pages.every(Array.isArray)||!Array.isArray(o.dock))return null;return o.pages.some(function(p){return p.includes(id);})||o.dock.includes(id);}catch(e){return null;}}
function save(value){var v=clean(value),state=read(),a=account();if(!v||!state||!a)return false;var i=state.widgets.findIndex(function(w){return w.id===v.id;});if(i>=0&&(state.widgets[i].cols!==v.cols||state.widgets[i].rows!==v.rows)&&placed(v.id)!==false)return false;
 if(i<0){if(state.widgets.length>=MAX)return false;state.widgets.push(v);}else state.widgets[i]=v;
 try{var json=JSON.stringify(state);if(account()!==a)return false;g.localStorage.setItem(KEY,json);return g.localStorage.getItem(KEY)===json;}catch(e){return false;}}
// Package adapter only plans changes. Neither capture nor import touches storage, layout,
// media leases or legacy widget records. The package coordinator owns ref/transaction commit.
function packageFailure(text){return {ok:false,error:text};}
function strictPackageWidget(record){var v=clean(record),optional=['backgroundOpacity','borderWidth'];return v&&Object.keys(record).every(function(k){return Object.prototype.hasOwnProperty.call(v,k);})&&Object.keys(v).every(function(k){return optional.includes(k)||Object.prototype.hasOwnProperty.call(record,k);})?v:null;}
function redactWidget(value,includeText,includeImage){var v=Object.assign({},value);if(!includeText){v.name='自定义组件';v.title='';v.caption='';v.body='';}if(!includeImage)v.image='';return v;}
function packageAssetRefs(items){return items.filter(function(v){return !!v.image;}).map(function(v){return {id:v.image,slot:'widgets.'+v.id+'.image'};});}
function packageImages(items){return Array.from(new Set(items.map(function(v){return v.image;}).filter(Boolean))).sort();}
function selectionIds(value,allowEmpty){return Array.isArray(value)&&(allowEmpty||value.length>0)&&value.length<=MAX&&value.every(validId)&&new Set(value).size===value.length;}
function captureForPackage(ids,includeText,imageWidgetIds){
 var a=account();if(!a)return packageFailure('账号未就绪');
 if(includeText===undefined)includeText=false;if(imageWidgetIds===undefined)imageWidgetIds=[];
 if(typeof includeText!=='boolean'||!selectionIds(ids,false)||!selectionIds(imageWidgetIds,true)||imageWidgetIds.some(function(id){return !ids.includes(id);}))return packageFailure('请选择有效且互不重复的自定义作品及图片');
 var state=read();if(!state)return packageFailure('已保存组件数据异常，未读取作品');
 var byId=new Map(state.widgets.map(function(w){return [w.id,w];})),items=[];
 for(var id of ids){var value=byId.get(id);if(!value)return packageFailure('选中的作品不存在：'+id);if(imageWidgetIds.includes(id)&&!value.image)return packageFailure('选中的作品没有已保存图片：'+id);var v=clean(redactWidget(value,includeText,imageWidgetIds.includes(id)));if(!v)return packageFailure('组件内容无效，未生成作品');items.push(v);}
 if(account()!==a)return packageFailure('账号已切换，未读取作品');
 return {ok:true,value:{items:items,imageIds:packageImages(items),assetRefs:packageAssetRefs(items)}};
}
function validatePackageItems(items,options){
 if(options===undefined)options={};if(!options||typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(function(k){return k!=='includeText';})||options.includeText!==undefined&&typeof options.includeText!=='boolean')return packageFailure('组件导入选项无效');
 var includeText=options.includeText===true;
 if(!Array.isArray(items)||!items.length||items.length>MAX)return packageFailure('无有效组件作品，未生成导入计划');
 var incoming=[],seen=new Set();for(var row of items){var valid=strictPackageWidget(row);if(!valid||seen.has(valid.id))return packageFailure('组件字段无效或编号重复，未生成导入计划');seen.add(valid.id);incoming.push(redactWidget(valid,includeText,true));}
 return {ok:true,value:{items:incoming,imageIds:packageImages(incoming)}};
}
function preparePackageImport(items,options){
 var a=account();if(!a)return packageFailure('账号未就绪');var validation=validatePackageItems(items,options);if(!validation.ok)return validation;
 var incoming=validation.value.items,seen=new Set(incoming.map(function(w){return w.id;}));
 try{
  var raw=g.localStorage.getItem(KEY),layoutRaw=g.localStorage.getItem(LAYOUT),state=raw===null?{v:1,widgets:[]}:JSON.parse(raw),layout=layoutRaw===null?null:JSON.parse(layoutRaw);
  if(!state||state.v!==1||!Array.isArray(state.widgets)||state.widgets.length>MAX)return packageFailure('现有组件数据异常，未覆盖原记录');
  if(layoutRaw!==null&&(!layout||!Array.isArray(layout.pages)||!layout.pages.every(Array.isArray)||!Array.isArray(layout.dock)||layout.removed!==undefined&&!Array.isArray(layout.removed)))return packageFailure('桌面布局需要先恢复，未生成导入计划');
  var existing=new Map();for(var old of state.widgets){var original=clean(old);if(!original||existing.has(original.id))return packageFailure('现有组件定义异常，未覆盖原记录');existing.set(original.id,original);}
  // Preserve all existing rows (including future fields) byte-for-byte in meaning. IDs in
  // desktop pages/dock/removed are reserved, including recoverable placeholder definitions.
  var placedSet=new Set(placementIds(layout)),reserved=new Set(Array.from(existing.keys()).concat(Array.from(placedSet),Array.from(seen))),added=[],actual=[],idMap={},reused=[];
  for(var item of incoming){var sourceId=item.id,old=existing.get(sourceId),matches=old&&JSON.stringify(old)===JSON.stringify(item),chosen=sourceId;
   if(matches){reused.push(sourceId);}else{
    if(old||placedSet.has(sourceId)){chosen='';for(var n=0;n<128;n++){var candidate=makeId();if(candidate&&!reserved.has(candidate)){chosen=candidate;break;}}if(!chosen)return packageFailure('无法生成新的组件编号');}
    reserved.add(chosen);item=Object.assign({},item,{id:chosen});added.push(item);
   }
   idMap[sourceId]=chosen;actual.push(item);
  }
  if(state.widgets.length+added.length>MAX)return packageFailure('自定义组件已满，不能导入这批作品');
  if(account()!==a||g.localStorage.getItem(KEY)!==raw||g.localStorage.getItem(LAYOUT)!==layoutRaw)return packageFailure('组件或桌面布局已更新，请重新核对');
  var next=added.length?JSON.stringify(Object.assign({},state,{widgets:state.widgets.concat(added)})):raw;
  return {ok:true,value:{key:KEY,raw:raw,next:next,layoutKey:LAYOUT,layoutRaw:layoutRaw,accountId:a,items:actual,added:added,reused:reused,idMap:idMap,imageIds:packageImages(actual),assetRefs:packageAssetRefs(actual)}};
 }catch(e){return packageFailure('读取组件或桌面布局失败，未生成导入计划');}
}
function loadScript(file){return new Promise(function(resolve,reject){if(!source||!doc){reject(Error('素材模块不可用'));return;}var url=new URL(file,source),old=new URL(source),rev=old.searchParams.get('mao_rev');if(rev)url.searchParams.set('mao_rev',rev);var el=doc.createElement('script');el.src=url.href;el.onload=resolve;el.onerror=function(){el.remove();reject(Error('素材模块不可用'));};doc.head.appendChild(el);});}
function ensureAssets(){if(g.MAOMAOThemeStudioAssets)return Promise.resolve(g.MAOMAOThemeStudioAssets);if(!assetsPromise){assetsPromise=(g.PhoneStorage?Promise.resolve():loadScript('phone/phone_storage.js')).then(function(){return g.PhoneStorage&&g.PhoneStorage.MediaRepository?null:loadScript('phone/storage/media-repository.js');}).then(function(){return g.MAOMAOThemeStudioAssets?null:loadScript('theme-studio-assets.js');}).then(function(){return g.MAOMAOThemeStudioAssets||null;}).catch(function(){assetsPromise=null;return null;});}return assetsPromise;}
// Exchange is strictly visual. The current widget ID, words, asset reference and
// placement are never serialized or replaced. All imports are in-memory plans.
var STYLE_KEYS=['template','cols','rows','background','backgroundOpacity','color','line','borderWidth','align','textSize','radius','padding','imagePosition'];
// Restore appearance only; the existing contents, photograph, size, placement and identity stay intact.
function resetStyle(value){var v=clean(value);if(!v)return null;var base=defaults(v.id);STYLE_KEYS.forEach(function(key){if(!['template','cols','rows'].includes(key))v[key]=base[key];});return clean(v);}
function exportStyle(value){var v=clean(value);if(!v)return null;var style={};STYLE_KEYS.forEach(function(k){style[k]=v[k];});return JSON.stringify({format:'mao-widget-style-v1',style:style},null,2);}
function importStyle(raw,current){
 if(typeof raw!=='string'||raw.length>8192)return packageFailure('样式代码过大（最多 8KB）');
 var v=clean(current);if(!v)return packageFailure('当前组件数据无效，未修改草稿');
 try{
  var x=JSON.parse(raw);if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==2||x.format!=='mao-widget-style-v1'||!x.style||typeof x.style!=='object'||Array.isArray(x.style))return packageFailure('请选择本工作台生成的 JSON 样式代码');
  var keys=Object.keys(x.style);if(!keys.length||keys.some(function(k){return !STYLE_KEYS.includes(k);}))return packageFailure('样式代码含未知或私密字段，未修改草稿');
  var next=clean(Object.assign({},v,x.style));if(!next)return packageFailure('样式数值或尺寸不在允许范围内，未修改草稿');
  if((next.cols!==v.cols||next.rows!==v.rows)&&placed(v.id)!==false)return packageFailure('已在桌面的组件请先移除后再修改尺寸');
  return {ok:true,value:next};
 }catch(e){return packageFailure('样式代码不是有效 JSON，未修改草稿');}
}
function isLive(template){return ['clock','date','calendar'].includes(template);}
function usesPhoto(value){return ['photo','split','photo-overlay'].includes(value.template)||(isLive(value.template)&&!!value.image);}
function dateParts(now){var y=now.getFullYear(),m=now.getMonth()+1,d=now.getDate(),week=['日','一','二','三','四','五','六'][now.getDay()];return {year:y,month:m,day:d,week:week,hm:String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0')};}
function liveDisplay(n,when){
 var tpl=n.dataset.cwLive,now=when||new Date(),p=dateParts(now),stamp=p.year+'-'+p.month+'-'+p.day+(tpl==='clock'?' '+p.hm:'');
 if(n.dataset.cwStamp===stamp)return;n.dataset.cwStamp=stamp;n.replaceChildren();
 if(tpl==='clock'||tpl==='date'){
  n.append(make('small','mao-cw-date-label',p.year+' / '+String(p.month).padStart(2,'0')+' / '+String(p.day).padStart(2,'0')),
   make('strong','mao-cw-time',tpl==='clock'?p.hm:String(p.day).padStart(2,'0')),
   make('small','mao-cw-week','星期'+p.week));return;
 }
 n.append(make('small','mao-cw-date-label',p.year+' · '+String(p.month).padStart(2,'0')));
 var grid=make('div','mao-cw-calendar-grid');['一','二','三','四','五','六','日'].forEach(function(s){grid.append(make('span','mao-cw-cal-week',s));});
 var start=(new Date(p.year,p.month-1,1).getDay()+6)%7,count=new Date(p.year,p.month,0).getDate();
 var small=n.closest('.mao-custom-specimen').dataset.cwWidth==='2',first=small?1-((now.getDay()+6)%7)+p.day-1:1-start,last=small?first+6:first+Math.ceil((start+count)/7)*7-1;
 for(var v=first;v<=last;v++){var cell=make('span','mao-cw-cal-day',v>=1&&v<=count?String(v):'');if(v===p.day){cell.classList.add('is-today');cell.setAttribute('aria-current','date');}grid.append(cell);}
 n.append(grid);
}
function make(tag,cls,value){var n=doc.createElement(tag);n.className=cls;if(value!==undefined)n.textContent=value;return n;}
function updateSpecimen(tile,value){var v=clean(value);if(!doc||!v||!tile)return null;tile.dataset.cwTemplate=v.template;tile.dataset.cwWidth=String(v.cols);tile.dataset.cwHeight=String(v.rows);var paper=v.backgroundOpacity===0?'transparent':v.backgroundOpacity===100?v.background:'rgba('+[1,3,5].map(function(i){return parseInt(v.background.slice(i,i+2),16);}).join(',')+','+(v.backgroundOpacity/100)+')';tile.style.setProperty('--cw-bg',paper);tile.style.setProperty('--cw-bg-solid',v.background);tile.style.setProperty('--cw-ink',v.color);tile.style.setProperty('--cw-line',v.line);tile.style.setProperty('--cw-border-width',v.borderWidth+'px');tile.style.setProperty('--cw-empty-photo',v.backgroundOpacity===0?'transparent':'color-mix(in srgb, var(--cw-bg) 88%, var(--cw-line))');tile.style.setProperty('--cw-align',v.align);tile.style.setProperty('--cw-size',v.textSize+'px');tile.style.setProperty('--cw-radius',v.radius+'px');tile.style.setProperty('--cw-padding',v.padding+'px');tile.style.setProperty('--cw-position',v.imagePosition+'%');
 var pic=tile.querySelector('.mao-cw-photo');if(usesPhoto(v)){if(!pic){pic=make('div','mao-cw-photo');pic.setAttribute('aria-label','组件图片');tile.prepend(pic);}pic.dataset.cwAsset=v.image;}else if(pic)pic.remove();
 var stack=tile.querySelector('.mao-cw-text');if(!isLive(v.template)&&v.template!=='photo'){if(!stack){stack=make('div','mao-cw-text');stack.append(make('small','mao-cw-index'),make('strong','mao-cw-title'),make('p','mao-cw-body'));tile.append(stack);}stack.querySelector('.mao-cw-index').textContent=v.caption;stack.querySelector('.mao-cw-title').textContent=v.title;stack.querySelector('.mao-cw-body').textContent=v.body;}else if(stack)stack.remove();
 var caption=tile.querySelector('.mao-cw-photo-caption');if(v.template==='photo'&&v.caption){if(!caption){caption=make('small','mao-cw-photo-caption');tile.append(caption);}caption.textContent=v.caption;}else if(caption)caption.remove();
 var live=tile.querySelector('[data-cw-live]');
 if(isLive(v.template)){if(!live){live=make('div','mao-cw-live');tile.append(live);}if(live.dataset.cwLive!==v.template||live.dataset.cwLiveWidth!==String(v.cols)){live.dataset.cwLive=v.template;live.dataset.cwLiveWidth=String(v.cols);delete live.dataset.cwStamp;}liveDisplay(live);var label=tile.querySelector('.mao-cw-live-caption');if(v.title||v.caption){if(!label){label=make('small','mao-cw-live-caption');tile.append(label);}label.textContent=[v.title,v.caption].filter(Boolean).join(' · ');}else if(label)label.remove();}else{if(live)live.remove();var label=tile.querySelector('.mao-cw-live-caption');if(label)label.remove();}
 return tile;
}
function specimen(value){if(!doc)return null;return updateSpecimen(make('div','mao-custom-specimen'),value);}
function desktopNode(value){var v=clean(value);if(!v)return null;var el=make('div','ds-widget mao-custom-widget'+(v.cols===1&&v.rows===1?' mao-compact-widget':''));el.dataset.drag=v.id;el.dataset.name=v.name;el.style.setProperty('--cw-cols',String(v.cols));el.style.setProperty('--cw-rows',String(v.rows));el.setAttribute('aria-label',v.name);el.append(specimen(v));var del=make('button','ds-del','×');del.type='button';del.setAttribute('aria-label','从桌面移除 '+v.name);el.append(del);return el;}
function placeholder(id){var v=defaults(id);v.name='组件待恢复';v.template='text';v.title='组件待恢复';v.body='可在美化工作台重新保存';return desktopNode(v);}
// One observer, one lease per actual visible picture. No polling, intervals, or offscreen requests.
function watch(root){
 var photos=new Map(),liveNodes=new Map(),away=false,closed=false;var observer=null,recoveryFrame=null,liveTimer=null;
 function clear(n){var item=photos.get(n);if(!item)return;item.token++;item.visible=false;if(item.lease){item.lease.revoke();item.lease=null;}n.style.removeProperty('background-image');n.removeAttribute('data-cw-image-loaded');}
 function available(n){return !closed&&!away&&doc&&!doc.hidden&&n.isConnected&&!n.closest('[hidden]')&&!!account();}
 // WebKit may not issue a fresh IO entry after unobserve/observe on focus return.
 // A single explicit geometry check on resume recovers only truly visible photographs.
 // Clip the target to the actual viewport and overflow/paint containment ancestors.
 function geometricallyVisible(n){if(!available(n)||typeof n.getBoundingClientRect!=='function'||typeof g.getComputedStyle!=='function')return false;
  var box=n.getBoundingClientRect(),vp=g.visualViewport,vl=vp?vp.offsetLeft:0,vt=vp?vp.offsetTop:0,vw=vp?vp.width:g.innerWidth,vh=vp?vp.height:g.innerHeight;
  var l=Math.max(box.left,vl),t=Math.max(box.top,vt),r=Math.min(box.right,vl+vw),b=Math.min(box.bottom,vt+vh);
  function area(){return Number.isFinite(l)&&Number.isFinite(t)&&Number.isFinite(r)&&Number.isFinite(b)&&r>l&&b>t;}
  function clip(el,x,y){var bcr=el.getBoundingClientRect(),sx=el.offsetWidth?bcr.width/el.offsetWidth:1,sy=el.offsetHeight?bcr.height/el.offsetHeight:1;
   var cl=bcr.left+(el.clientLeft||0)*sx,ct=bcr.top+(el.clientTop||0)*sy,cw=typeof el.clientWidth==='number'?el.clientWidth*sx:bcr.width,ch=typeof el.clientHeight==='number'?el.clientHeight*sy:bcr.height;
   if(x){l=Math.max(l,cl);r=Math.min(r,cl+cw);}if(y){t=Math.max(t,ct);b=Math.min(b,ct+ch);}}
  if(!area()||root&&(!root.contains(n)||root===n))return false;
  var el=n;while(el){var style=g.getComputedStyle(el);if(!style||style.display==='none'||style.visibility==='hidden'||style.visibility==='collapse'||style.contentVisibility==='hidden'||style.opacity==='0')return false;
   if(el!==n){var paint=/(?:^|\s)(?:paint|strict|content)(?:\s|$)/.test(style.contain||''),cx=paint||el===root||/^(hidden|scroll|auto|clip|overlay)$/.test(style.overflowX||style.overflow),cy=paint||el===root||/^(hidden|scroll|auto|clip|overlay)$/.test(style.overflowY||style.overflow);if(cx||cy){clip(el,cx,cy);if(!area())return false;}}
   el=el.parentElement;}
  return area();
 }
 function setVisibility(n,item,on){if(!on){clear(n);item.pending=false;return;}item.visible=true;load(n,item);}
 function stopLive(){if(liveTimer!==null){g.clearTimeout(liveTimer);liveTimer=null;}}
 function scheduleLive(){stopLive();if(closed||away||doc.hidden||!liveNodes.size)return;var visible=false;liveNodes.forEach(function(on,n){if(on&&geometricallyVisible(n)){liveDisplay(n);visible=true;}});if(visible)liveTimer=g.setTimeout(function(){liveTimer=null;scheduleLive();},60000-Date.now()%60000+30);}
 function recover(){recoveryFrame=null;if(closed||away||doc.hidden||!observer)return;photos.forEach(function(item,n){setVisibility(n,item,geometricallyVisible(n));});liveNodes.forEach(function(on,n){liveNodes.set(n,geometricallyVisible(n));});scheduleLive();}
 function cancelRecovery(){if(recoveryFrame!==null){g.cancelAnimationFrame(recoveryFrame);recoveryFrame=null;}}

 function load(n,item){if(!item.visible||!geometricallyVisible(n)||item.lease||item.pending)return;var token=item.token,a=account(),id=item.id;item.pending=true;
  ensureAssets().then(function(api){return api&&photos.get(n)===item&&token===item.token&&item.visible&&geometricallyVisible(n)&&account()===a?api.resolve(id):null;}).then(function(lease){if(photos.get(n)===item&&token===item.token)item.pending=false;if(!lease)return;
   if(photos.get(n)!==item||token!==item.token||!item.visible||!geometricallyVisible(n)||account()!==a){lease.revoke();return;}item.lease=lease;n.style.backgroundImage='url("'+lease.url.replace(/["\\]/g,'')+'")';n.setAttribute('data-cw-image-loaded','1');}).catch(function(){if(photos.get(n)===item&&token===item.token)item.pending=false;});}
 function handle(entries){var liveChanged=false;entries.forEach(function(e){if(liveNodes.has(e.target)){liveNodes.set(e.target,geometricallyVisible(e.target));liveChanged=true;return;}var item=photos.get(e.target);if(!item)return;var on=item.resumeCheck?geometricallyVisible(e.target):(e.isIntersecting&&e.intersectionRatio>0&&available(e.target));item.resumeCheck=false;setVisibility(e.target,item,on);});if(liveChanged)scheduleLive();}
 if(doc&&typeof g.IntersectionObserver==='function')observer=new g.IntersectionObserver(handle,{root:root||null,threshold:0.01});
 function add(container){if(!observer||!container)return;liveNodes.forEach(function(on,n){if(!n.isConnected){observer.unobserve(n);liveNodes.delete(n);}});container.querySelectorAll('[data-cw-live]').forEach(function(n){if(isLive(n.dataset.cwLive)&&!liveNodes.has(n)){liveNodes.set(n,false);observer.observe(n);}});if(liveNodes.size||liveTimer!==null)scheduleLive();container.querySelectorAll('[data-cw-asset]').forEach(function(n){var id=n.dataset.cwAsset;if(!id||!assetId(id)||photos.has(n))return;photos.set(n,{id:id,token:0,visible:false,pending:false,lease:null,resumeCheck:false});observer.observe(n);});}
 function remove(container){if(!container)return;liveNodes.forEach(function(on,n){if(container===n||container.contains(n)){observer.unobserve(n);liveNodes.delete(n);}});scheduleLive();photos.forEach(function(item,n){if(container===n||container.contains(n)){clear(n);observer.unobserve(n);photos.delete(n);}});}
 function pause(){cancelRecovery();stopLive();liveNodes.forEach(function(on,n){liveNodes.set(n,false);observer.unobserve(n);});photos.forEach(function(item,n){clear(n);item.pending=false;observer.unobserve(n);});if(shelfObserver)shelfObserver.disconnect();}
 function resume(){if(closed||away||doc.hidden||!observer)return;photos.forEach(function(item,n){item.resumeCheck=true;observer.observe(n);});liveNodes.forEach(function(on,n){observer.observe(n);});if(shelfObserver&&shelf)shelfObserver.observe(shelf,{childList:true,subtree:true});if(recoveryFrame===null&&(photos.size||liveNodes.size)){if(typeof g.requestAnimationFrame==='function')recoveryFrame=g.requestAnimationFrame(recover);else recover();}}
 function vis(){if(doc.hidden)pause();else resume();}
 function hide(){away=true;pause();}function show(){away=false;resume();}
 // The hidden desktop shelf may receive a picture during drag/remove, before IO's next frame.
 var shelf=null,shelfObserver=null;function attachShelf(el){if(!el||typeof g.MutationObserver!=='function'||!observer)return;shelf=el;shelfObserver=new g.MutationObserver(function(){photos.forEach(function(item,n){if(shelf.contains(n)){clear(n);item.pending=false;}});liveNodes.forEach(function(on,n){if(shelf.contains(n))liveNodes.set(n,false);});scheduleLive();});shelfObserver.observe(shelf,{childList:true,subtree:true});}
 if(observer){doc.addEventListener('visibilitychange',vis);g.addEventListener('pagehide',hide);g.addEventListener('pageshow',show);}
 function destroy(){closed=true;if(observer){pause();observer.disconnect();doc.removeEventListener('visibilitychange',vis);g.removeEventListener('pagehide',hide);g.removeEventListener('pageshow',show);}if(shelfObserver)shelfObserver.disconnect();photos.clear();liveNodes.clear();}
 return {add:add,remove:remove,attachShelf:attachShelf,destroy:destroy};
}
g.MAOCustomWidgets=Object.freeze({KEY:KEY,MAX:MAX,account:account,validId:validId,makeId:makeId,defaults:defaults,validSize:validSize,clean:clean,resetStyle:resetStyle,exportStyle:exportStyle,importStyle:importStyle,usesPhoto:usesPhoto,read:read,get:get,save:save,captureForPackage:captureForPackage,validatePackageItems:validatePackageItems,preparePackageImport:preparePackageImport,placed:placed,placementIds:placementIds,ensureAssets:ensureAssets,specimen:specimen,updateSpecimen:updateSpecimen,desktopNode:desktopNode,placeholder:placeholder,watch:watch});
})(window);
