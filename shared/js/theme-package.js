/* Unified same-account workbench collection: typed, explicitly enabled styles only.
 * This is deliberately a local collection, not a portable theme file or a market publish API.
 * No timers, DOM scanning, arbitrary CSS, chat records or background writes. */
(function (g) {
  'use strict';
  if(g.MaoThemePackage)return;
  var KEY='maomao_theme_packages_v2', STUDIO='maomao_theme_studio_v1', BUBBLE='beauty_v21_bubble_optin_v1', CARD='maomao_theme_message_cards_v1', CSS='beauty_css_live_v1', INTERFACE='maomao_theme_chat_interface_v1', WIDGET='maomao_theme_widgets_v1', LAYOUT='ds_layout_v14';
  var PARTS=['list','detail','interface','bubble','cards','safeCSS','widgets','wallpaper','icons','font'], EXPLICIT=['widgets','wallpaper','icons','font'], DESKTOP=['wallpaper','icons'], FONT_FIELDS=['size','color','file'], LABEL={list:'聊天列表',detail:'聊天详情',interface:'全局聊天界面',bubble:'气泡',cards:'消息卡片',safeCSS:'深度 CSS',widgets:'桌面组件',wallpaper:'桌面壁纸',icons:'应用图标',font:'字体'}, GLOBAL=['global'], ALL=['global','role','group'];
  var MARKET='maomao_theme_market_builtin_v1', OWNER='theme-package', LIVE='theme-package-live', MAX=50, OWN=Object.prototype.hasOwnProperty, brokerBusy=false;
  var FORMAT='mao-theme-package', MAX_IMAGES=96, MAX_NON_ICON_IMAGES=20, MAX_ICONS=64, MAX_IMAGE_BYTES=3500000, MAX_TOTAL_BYTES=12*1024*1024, MAX_FILE_BYTES=18*1024*1024;
  function fail(message){throw new Error(message);}
  function result(e){return {ok:false,error:e&&e.message||'方案操作失败'};}
  function obj(x){return x!==null&&typeof x==='object'&&!Array.isArray(x);}
  function copy(x){return JSON.parse(JSON.stringify(x));}
  function keys(x,allowed){return obj(x)&&Object.keys(x).every(function(k){return allowed.includes(k);});}
  function account(){var a=g.__MAO_ACCOUNT_SCOPE__;if(!a||a.ready!==true||typeof a.accountId!=='string'||!/^MAO-[A-Z0-9]{12,24}$/.test(a.accountId))fail('账号尚未就绪，不能读取或保存作品');return {scope:a,id:a.accountId};}
  function assertAccount(a){var n=g.__MAO_ACCOUNT_SCOPE__;if(!a||n!==a.scope||n.ready!==true||n.accountId!==a.id)fail('账号已切换，本次操作取消');}
  function validId(id){return typeof id==='string'&&id!==''&&id===id.trim()&&id.length<=256&&!['__proto__','constructor','prototype','all','global'].includes(id);}
  function target(type,id){if(type==='global'){if(id!==''&&id!==undefined&&id!==null)fail('全局不包含角色编号');return {type:type,id:''};}
    if(!['role','group'].includes(type)||!validId(id))fail('请选择真实角色或群聊');
    var record=parse(type==='role'?'ai_custom_characters':'phone_groups',[]).data;
    if(!Array.isArray(record)||!record.some(function(row){return obj(row)&&(typeof row.id==='string'||typeof row.id==='number')&&String(row.id)===id;}))fail('所选角色或群聊不存在');return {type:type,id:id};}
  function parse(key,fallback){var raw=g.localStorage.getItem(key);if(raw===null)return {raw:null,data:fallback};try{return {raw:raw,data:JSON.parse(raw)};}catch(_){fail('已有配置格式异常，未覆盖原记录：'+key);}}
  function requireApi(name,key){var api=g[name];if(!api||api.KEY!==key)fail('美化模块尚未准备好：'+name);return api;}
  function studioValues(part,data,complete){var api=requireApi('MAOMAOThemeStudio',STUDIO),spec=api.SPECS[part];
    if(!obj(data)||!spec)fail('列表或详情字段无效');
    Object.keys(data).forEach(function(k){if(!OWN.call(spec,k))fail('存在未支持的美化字段：'+k);var f=spec[k],v=data[k];
      if(f[0]==='color'&&typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v))return;
      if(f[0]==='number'&&typeof v==='number'&&Number.isFinite(v)&&v>=f[2]&&v<=f[3])return;
      if(f[0]==='choice'&&f[2].includes(v))return;
      if(f[0]==='label'&&api.labelValue(k,v)!==null)return;
      if(f[0]==='asset'&&typeof v==='string'&&(v===''||validAsset(v)))return;
      fail('美化字段无效：'+k);
    });if(complete&&Object.keys(spec).some(function(k){return !OWN.call(data,k)&&!(part==='list'&&api.homeOptional&&api.homeOptional.includes(k));}))fail('列表或详情样式不完整');return api.clean(part,data);}
  function studio(){var api=requireApi('MAOMAOThemeStudio',STUDIO),rec=parse(STUDIO,null);if(rec.raw===null){rec.data=api.normalize(null);return rec;}
    var v=rec.data;if(!obj(v)||v.v!==1||!obj(v.list)||!obj(v.detail)||!obj(v.enabled)||(v.liveEnabled!==undefined&&!obj(v.liveEnabled))||!Array.isArray(v.presets))fail('现有工作台配置异常，未覆盖原稿');
    ['list','detail'].forEach(function(k){studioValues(k,v[k],false);if(v.enabled[k]!==undefined&&typeof v.enabled[k]!=='boolean'||v.liveEnabled&&v.liveEnabled[k]!==undefined&&typeof v.liveEnabled[k]!=='boolean')fail('现有工作台状态无效');});return rec;}
  function scopeRow(row){return obj(row)&&((row.type==='global'&&row.id==='')||(['role','group'].includes(row.type)&&validId(row.id)));}
  function bubbleValues(values,extras){var api=requireApi('MaoBubbleStyle',BUBBLE),v=api.normalize(values),x=api.normalizeExtras(extras);
    if(!v||!x||!keys(values,Object.keys(v))||extras!==undefined&&(!keys(extras,Object.keys(x))))fail('气泡参数不完整或无效');return {values:v,extras:x};}
  function bubbleStore(){requireApi('MaoBubbleStyle',BUBBLE);var rec=parse(BUBBLE,{v:1,entries:[]}),v=rec.data,seen=new Set();if(!obj(v)||v.v!==1||!Array.isArray(v.entries)||v.entries.length>512)fail('现有气泡配置异常');
    v.entries.forEach(function(row){if(!scopeRow(row)||!OWN.call(row,'values'))fail('现有气泡作用域无效');var identity=JSON.stringify([row.type,row.id]);if(seen.has(identity))fail('现有气泡配置包含重复记录');seen.add(identity);
      if(row.values!==null)bubbleValues(row.values,row.extras);else if(row.extras!==undefined&&(!obj(row.extras)||Object.keys(row.extras).length))fail('已停用气泡参数无效');});return rec;}
  function cardValues(kind,value){var api=requireApi('MaoMessageCardStyle',CARD);if(!OWN.call(api.types,kind))fail('消息类别未支持：'+kind);var v=api.clean(kind,value);if(!v)fail('消息卡片参数无效：'+kind);return v;}
  function cardStore(){requireApi('MaoMessageCardStyle',CARD);var rec=parse(CARD,{v:1,entries:[]}),v=rec.data,seen=new Set();if(!obj(v)||v.v!==1||!Array.isArray(v.entries)||v.entries.length>512)fail('现有消息卡片配置异常');v.entries.forEach(function(row){if(!scopeRow(row)||typeof row.enabled!=='boolean')fail('消息卡片作用域无效');cardValues(row.kind,row.values);var identity=JSON.stringify([row.kind,row.type,row.id]);if(seen.has(identity))fail('现有消息卡片配置包含重复记录');seen.add(identity);});return rec;}
  function find(rows,t,kind){return rows.find(function(row){return row.type===t.type&&row.id===t.id&&(kind===undefined||row.kind===kind);})||null;}
  function effectiveBubble(rec,t){var common=find(rec.data.entries,{type:'global',id:''}),own=t.type==='global'?null:find(rec.data.entries,t);var a=common&&common.values?bubbleValues(common.values,common.extras):null,b=own&&own.values?bubbleValues(own.values,own.extras):null;
    if(!a&&!b)return null;return {values:Object.assign({},a&&a.values,b&&b.values),extras:Object.assign({},a&&a.extras,b&&b.extras)};}
  function effectiveCards(rec,t){var api=requireApi('MaoMessageCardStyle',CARD),out={};Object.keys(api.types).forEach(function(kind){var own=find(rec.data.entries,t,kind),base=t.type==='global'?null:find(rec.data.entries,{type:'global',id:''},kind),row=own||base;if(row&&row.enabled)out[kind]=cardValues(kind,row.values);});return Object.keys(out).length?out:null;}
  function scopesFor(part,value){return part==='list'||part==='detail'||EXPLICIT.includes(part)||part==='safeCSS'&&value&&value.globalOnly||part==='interface'&&value&&obj(value.surface)&&Object.keys(value.surface).some(function(k){return k.startsWith('list');})?GLOBAL:ALL;}
  function allowed(part,type,value){return scopesFor(part,value).includes(type);}
  function chosen(parts,available,t,explicit,values){if(parts===undefined){var a=available.filter(function(k){return !EXPLICIT.includes(k);});if(!a.length)fail('没有已应用的可保存样式，请明确选择需要的分项');parts=a;}else if(!Array.isArray(parts)||!parts.length||parts.some(function(k,i){return !PARTS.includes(k)||parts.indexOf(k)!==i;}))fail('请选择有效的不重复分项');
    parts.forEach(function(k){if(!allowed(k,t.type,values&&values[k]))fail(LABEL[k]+'目前只支持全局；请明确选择适用于本作用域的分项');if(!available.includes(k))fail(LABEL[k]+(explicit?'不在该作品中':'尚未明确应用或没有选中组件，不能保存为作品'));});return parts.slice();}
  function adapterValue(r,fallback){if(!r||!r.ok||!obj(r.value))fail(r&&r.error||fallback);return r.value;}
  function cssValue(value){if(!keys(value,['source','globalOnly'])||typeof value.source!=='string'||typeof value.globalOnly!=='boolean')fail('深度 CSS 分项无效');var api=requireApi('MaoBeautyCSS',CSS),r=api.canonical(value.source);if(!r||!r.ok||r.source!==value.source||r.globalOnly!==value.globalOnly)fail(r&&r.error||'深度 CSS 必须为规范化安全样式');return {source:r.source,globalOnly:r.globalOnly};}
  function interfaceShape(value){var top=['preset','controls','placeholderMode','placeholder','ornaments','separator','surface'],control=['mode','text','image','size','textSize','color'],slots=['back','menu','status','plus','gen','send'];return keys(value,top)&&Object.keys(value).length===top.length&&keys(value.controls,slots)&&Object.keys(value.controls).length===slots.length&&slots.every(function(k){return keys(value.controls[k],control)&&Object.keys(value.controls[k]).length===control.length;})&&obj(value.surface)&&Object.keys(value.surface).length<=64&&JSON.stringify(value).length<=16384;}
  function interfaceValue(value){var api=requireApi('MaoChatInterfaceSkin',INTERFACE);if(!interfaceShape(value))fail('聊天界面分项字段不完整或未支持');var c=api.clean(value);if(!c||!interfaceShape(c))fail('聊天界面分项参数无效');return c;}
  function widgetValue(value){if(!keys(value,['items','includeText'])||typeof value.includeText!=='boolean'||!Array.isArray(value.items))fail('桌面组件分项无效');var api=requireApi('MAOCustomWidgets',WIDGET),r=adapterValue(api.validatePackageItems(value.items,{includeText:value.includeText}),'桌面组件字段无效');
    if(!value.includeText&&value.items.some(function(w){return w.name!=='自定义组件'||w.title!==''||w.caption!==''||w.body!=='';}))fail('未选择文字的组件不能包含原始文字');return {items:r.items,includeText:value.includeText};}
  function widgetOptions(options,mode){var fields=mode==='save'?['widgetIds','includeWidgetText','imageWidgetIds']:['widgetIndexes','includeWidgetText','imageWidgetIndexes'];if(options===undefined)options={};if(!keys(options,fields)||options.includeWidgetText!==undefined&&typeof options.includeWidgetText!=='boolean')fail('组件选择选项无效');
    var selected=options[fields[0]]===undefined?[]:options[fields[0]],images=options[fields[2]]===undefined?[]:options[fields[2]];function valid(list){return Array.isArray(list)&&list.length<=40&&new Set(list).size===list.length&&list.every(function(v){return mode==='save'?typeof v==='string'&&/^cw_[a-f0-9]{24}$/.test(v):Number.isInteger(v)&&v>=0&&v<40;});}
    if(!valid(selected)||!valid(images)||images.some(function(v){return !selected.includes(v);}))fail('图片选择必须属于不重复的已选组件');return {selected:selected,images:images,includeText:options.includeWidgetText===true};}
  function desktopApi(){var a=g.MaoThemeDesktopAssets;if(!a||typeof a.validateParts!=='function'||typeof a.capture!=='function'||typeof a.prepareApply!=='function')fail('桌面素材模块尚未准备好');return a;}
  function fontApi(){var a=g.MaoThemePackageFont;if(!a||typeof a.validate!=='function'||typeof a.capture!=='function'||typeof a.prepare!=='function')fail('字体作品模块尚未准备好');return a;}
  function desktopValue(v){return adapterValue(desktopApi().validateParts(v),'桌面素材分项无效').parts;}
  function fontValue(v){return adapterValue(fontApi().validate(v),'字体分项无效');}
  function iconId(v){return typeof v==='string'&&/^app_[a-z0-9_-]{1,64}$/.test(v)&&!['app_admin_center','app_beauty'].includes(v);}
  function selectionOptions(options,mode){if(options===undefined)options={};var wk=mode==='save'?['widgetIds','includeWidgetText','imageWidgetIds']:['widgetIndexes','includeWidgetText','imageWidgetIndexes'];if(!keys(options,wk.concat(['iconIds','fontFields'])))fail('作品选择选项无效');var o={};wk.forEach(function(k){if(OWN.call(options,k))o[k]=options[k];});var w=widgetOptions(o,mode),icons=options.iconIds===undefined?[]:options.iconIds,fields=options.fontFields===undefined?[]:options.fontFields;
    if(!Array.isArray(icons)||icons.length>MAX_ICONS||new Set(icons).size!==icons.length||!icons.every(iconId)||!Array.isArray(fields)||new Set(fields).size!==fields.length||!fields.every(function(k){return FONT_FIELDS.includes(k);}))fail('图标或字体选择无效');w.iconIds=icons.slice();w.fontFields=fields.slice();return w;}
  function explicitChoices(parts,opts){var has=function(k){return parts.includes(k);};if(has('icons')!==!!opts.iconIds.length)fail(has('icons')?'请明确选择图标':'未选择图标分项');if(has('font')!==!!opts.fontFields.length)fail(has('font')?'请明确选择字体项目':'未选择字体分项');requireSelection(opts,has('widgets'));}
  async function iconCandidates(){try{var a=account(),r=await desktopApi().listApps();assertAccount(a);if(!r||!r.ok||!Array.isArray(r.value)||r.value.length>256||new Set(r.value.map(function(row){return row&&row.id;})).size!==r.value.length||r.value.some(function(row){return !row||!iconId(row.id)||typeof row.name!=='string'||row.name.length>80;}))fail(r&&r.error||'桌面应用目录无效');return {ok:true,value:r.value.map(function(x){return {id:x.id,name:x.name};})};}catch(e){return result(e);}}
  function requireSelection(options,hasWidgets){if(!hasWidgets&&(options.selected.length||options.images.length||options.includeText))fail('请选择桌面组件分项后再指定内容');if(hasWidgets&&!options.selected.length)fail('请明确选择需要的桌面组件');}
  function packageWidgetId(){if(!g.crypto||typeof g.crypto.getRandomValues!=='function')fail('安全编号生成不可用');var a=new Uint8Array(12);g.crypto.getRandomValues(a);return 'cw_'+Array.from(a,function(n){return n.toString(16).padStart(2,'0');}).join('');}
  function widgetCandidates(){try{var a=account(),api=requireApi('MAOCustomWidgets',WIDGET),s=api.read();if(!s||!Array.isArray(s.widgets))fail('已保存组件定义异常');var v=s.widgets.map(function(w){return {id:w.id,name:w.name,image:!!w.image};});assertAccount(a);return {ok:true,value:v};}catch(e){return result(e);}}
  function captured(t,wanted,options){var out={},records={},sourceRefs=[];
    function get(key,read){return records[key]||(records[key]=read());}
    var candidates=wanted===undefined?PARTS.filter(function(p){return !EXPLICIT.includes(p)&&allowed(p,t.type)&&(p!=='safeCSS'||g.MaoBeautyCSS)&&(p!=='interface'||g.MaoChatInterfaceSkin);}):wanted;
    if(!Array.isArray(candidates)||candidates.some(function(p,i){return !PARTS.includes(p)||candidates.indexOf(p)!==i||!allowed(p,t.type);}))fail('当前作用域不支持所选分项');
    options=options||{selected:[],images:[],includeText:false};requireSelection(options,candidates.includes('widgets'));
    candidates.forEach(function(part){if(part==='list'||part==='detail'){var s=get(STUDIO,studio).data;if(s.liveEnabled&&s.liveEnabled[part]===true)out[part]=studioValues(part,s[part],false);}
      else if(part==='bubble'){var b=effectiveBubble(get(BUBBLE,bubbleStore),t);if(b)out.bubble=b;}
      else if(part==='cards'){var c=effectiveCards(get(CARD,cardStore),t);if(c)out.cards=c;}
      else if(part==='interface'){var skin=requireApi('MaoChatInterfaceSkin',INTERFACE),recordI=get(INTERFACE,function(){return parse(INTERFACE,null);});if(recordI.raw!==null&&!skin.read())fail('已有聊天界面配置异常，未覆盖');var effective=skin.resolve(t.type,t.id);if(effective){var c=interfaceValue(effective);if(!skin.allowedScope(c,t.type))fail('聊天首页分项仅支持全局');out.interface=c;}if(g.localStorage.getItem(INTERFACE)!==recordI.raw)fail('聊天界面已更新，请重新选择');}
      else if(part==='safeCSS'){var api=requireApi('MaoBeautyCSS',CSS),record=get(CSS,function(){return parse(CSS,null);}),entry=api.entry(t.type,t.id);if(entry&&entry.enabled){var canonical=api.canonical(entry.source);if(!canonical||!canonical.ok)fail(canonical&&canonical.error||'已启用深度 CSS 无法读取');if(!allowed(part,t.type,canonical))fail('含聊天首页规则的深度 CSS 只支持全局');out.safeCSS={source:canonical.source,globalOnly:canonical.globalOnly};}if(g.localStorage.getItem(CSS)!==record.raw)fail('深度 CSS 已更新，请重新选择');}
      else {var widgets=requireApi('MAOCustomWidgets',WIDGET),wr=get(WIDGET,function(){return parse(WIDGET,null);}),r=adapterValue(widgets.captureForPackage(options.selected,options.includeText,options.images),'读取组件失败');if(g.localStorage.getItem(WIDGET)!==wr.raw)fail('组件已更新，请重新选择');var used=new Set(options.selected);var items=r.items.map(function(row){var id='';for(var i=0;i<128;i++){var candidate=packageWidgetId();if(!used.has(candidate)){id=candidate;break;}}if(!id)fail('无法生成作品组件编号');used.add(id);return Object.assign({},row,{id:id});});out.widgets=widgetValue({items:items,includeText:options.includeText});sourceRefs=r.assetRefs.map(function(ref){return {id:ref.id,slot:ref.slot,part:'widgets'};});}});return {parts:out,records:records,sourceRefs:sourceRefs};}
  async function captureAll(t,wanted,opts,a){var selection=wanted===undefined?null:wanted;if(selection!==null&&(!Array.isArray(selection)||!selection.length||new Set(selection).size!==selection.length||selection.some(function(k){return !PARTS.includes(k)||!allowed(k,t.type); })))fail('当前作用域不支持所选分项');explicitChoices(selection||[],opts);
    var standard=selection===null?undefined:selection.filter(function(k){return !DESKTOP.includes(k)&&k!=='font';}),base=captured(t,standard,opts),out=base.parts,desktop=null,font=null;
    if(selection&&selection.some(function(k){return DESKTOP.includes(k);})){var d=await desktopApi().capture({wallpaper:selection.includes('wallpaper'),icons:opts.iconIds});assertAccount(a);desktop=adapterValue(d,'桌面素材采集失败');if(!Array.isArray(desktop.assets)||!desktop.snapshot)fail('桌面素材采集计划无效');var dp=desktopValue(desktop.parts);if(Object.keys(dp).some(function(k){return !selection.includes(k);})||selection.filter(function(k){return DESKTOP.includes(k);}).some(function(k){return !OWN.call(dp,k);}))fail('桌面素材分项与选择不一致');Object.assign(out,dp);}
    if(selection&&selection.includes('font')){var r=await fontApi().capture({size:opts.fontFields.includes('size'),color:opts.fontFields.includes('color'),file:opts.fontFields.includes('file')});assertAccount(a);font=adapterValue(r,'字体采集失败');if(!font.snapshot)fail('字体采集计划无效');var fp=fontValue(font.part);if(FONT_FIELDS.some(function(k){return OWN.call(fp,k)!==opts.fontFields.includes(k);}))fail('字体分项与选择不一致');out.font=fp;}
    return {parts:out,records:base.records,sourceRefs:base.sourceRefs,desktop:desktop,font:font};}
  async function verifyCapture(c,a){assertRaw(c.records,a);if(c.desktop){var d=await desktopApi().verifyCapture(c.desktop.snapshot);assertAccount(a);if(!d||!d.ok)fail(d&&d.error||'桌面采集快照已变化');}if(c.font){var f=await fontApi().verifyCapture(c.font.snapshot);assertAccount(a);if(!f||!f.ok)fail(f&&f.error||'字体采集快照已变化');}assertRaw(c.records,a);}
  function validAsset(id){return typeof id==='string'&&/^as_[A-Z2-7]{32}$/.test(id);}
  function slots(parts){var out=[];function add(part,key,id,ownerSlot){if(id){if(!validAsset(id))fail('图片编号无效');out.push({id:id,part:part,slot:ownerSlot||part+'.'+key});}}
    if(parts.list){add('list','coverImage',parts.list.coverImage);add('list','listImage',parts.list.listImage);}if(parts.detail)add('detail','chatImage',parts.detail.chatImage);if(parts.interface){var skin=requireApi('MaoChatInterfaceSkin',INTERFACE),assets=skin.packageAssets(parts.interface);if(!Array.isArray(assets))fail('聊天界面素材位置无效');assets.forEach(function(r){if(!r||!/^chat-interface\.(back|menu|status|plus|gen|send|headArt|composerArt|inputArt)$/.test(r.slot))fail('聊天界面素材位置无效');add('interface','image',r.id,r.slot);});}
    if(parts.cards)Object.keys(parts.cards).forEach(function(k){add('cards','image',parts.cards[k].image,'cards.'+k+'Image');});if(parts.widgets)parts.widgets.items.forEach(function(w){add('widgets','image',w.image,'widgets.'+w.id+'.image');});if(parts.wallpaper)add('wallpaper','image',parts.wallpaper.image,'desktop.wallpaper');if(parts.icons)parts.icons.items.forEach(function(r){add('icons','image',r.image,'desktop.icons.'+r.appId);});return out;}
  function assetIds(parts){return Array.from(new Set(slots(parts).map(function(x){return x.id;}))).sort();}
  function cleanParts(p){var out={};if(!keys(p,PARTS)||!Object.keys(p).length)fail('作品没有有效分项');
    Object.keys(p).forEach(function(k){if(k==='list'||k==='detail')out[k]=studioValues(k,p[k],true);else if(k==='bubble'){if(!keys(p[k],['values','extras'])||!obj(p[k].extras))fail('气泡分项无效');out.bubble=bubbleValues(p[k].values,p[k].extras);}
      else if(k==='cards'){if(!obj(p.cards)||!Object.keys(p.cards).length)fail('无有效消息卡片');out.cards={};Object.keys(p.cards).forEach(function(kind){out.cards[kind]=cardValues(kind,p.cards[kind]);});}else if(k==='safeCSS')out.safeCSS=cssValue(p.safeCSS);else if(k==='interface')out.interface=interfaceValue(p.interface);else if(k==='widgets')out.widgets=widgetValue(p.widgets);else if(k==='font')out.font=fontValue(p.font);else out[k]=desktopValue({[k]:p[k]})[k];});return out;}
  function title(name){if(typeof name!=='string'||!name.trim()||name.trim().length>60||/[\u0000-\u001F\u007F]/.test(name))fail('作品名称需为 1–60 字');return name.trim();}
  function packageId(id){return typeof id==='string'&&/^tp_[0-9a-f]{32}$/.test(id);}
  function manifest(x){if(!keys(x,['id','name','createdAt','parts','assetIds'])||!packageId(x.id)||title(x.name)!==x.name||!Number.isSafeInteger(x.createdAt)||x.createdAt<=0||!Array.isArray(x.assetIds))fail('已有作品信息异常');
    var parts=cleanParts(x.parts),ids=assetIds(parts),regular=new Set(slots(parts).filter(function(r){return r.part!=='icons';}).map(function(r){return r.id;}));if(ids.length>MAX_IMAGES||regular.size>MAX_NON_ICON_IMAGES||parts.icons&&parts.icons.items.length>MAX_ICONS)fail('作品图片超过容量限制：图标最多64项，其他图片20张');if(x.assetIds.length!==ids.length||ids.some(function(id,i){return x.assetIds[i]!==id;}))fail('已有作品图片索引异常');return {id:x.id,name:x.name,createdAt:x.createdAt,parts:parts,assetIds:ids};}
  function catalog(){var raw=g.localStorage.getItem(KEY);if(raw!==null&&raw.length>1500000)fail('作品库过大，未覆盖原作品');var rec=parse(KEY,{v:2,packages:[]}),v=rec.data,seen=new Set();if(!keys(v,['v','packages'])||v.v!==2||!Array.isArray(v.packages)||v.packages.length>MAX)fail('作品库格式异常，未覆盖原作品');
    rec.packages=v.packages.map(function(p){var x=manifest(p);if(seen.has(x.id))fail('作品编号重复，未覆盖原作品');seen.add(x.id);return x;});return rec;}
  function genId(){if(!g.crypto||typeof g.crypto.getRandomValues!=='function')fail('安全编号生成不可用');var a=new Uint8Array(16);g.crypto.getRandomValues(a);return 'tp_'+Array.from(a,function(n){return n.toString(16).padStart(2,'0');}).join('');}
  function capabilities(p,metadataOnly){return Object.keys(p.parts||{}).filter(function(k){return PARTS.includes(k);}).map(function(k){var value=p.parts[k],row={part:k,label:LABEL[k],scopes:scopesFor(k,value).slice()};if(k==='widgets'&&value&&Array.isArray(value.items)){row.count=value.items.length;row.includeText=value.includeText===true;row.imageCount=value.items.filter(function(w){return w&&!!w.image;}).length;if(!metadataOnly)row.widgets=value.items.map(function(w,i){return {index:i,name:w.name,hasImage:!!w.image,hasText:row.includeText};});}if(k==='wallpaper')row.hasImage=!!value.image;if(k==='icons'&&value&&Array.isArray(value.items)){row.count=value.items.length;row.imageCount=value.items.filter(function(i){return i&&!!i.image;}).length;if(!metadataOnly)row.icons=value.items.map(function(i){return {id:i.appId,hasImage:!!i.image};});}if(k==='font'&&value){row.fields=FONT_FIELDS.filter(function(f){return OWN.call(value,f);});if(value.file){row.hasFile=true;if(!metadataOnly)row.file={format:value.file.format,byteLength:value.file.byteLength};}}return row;});}
  function media(){if(!g.PhoneStorage||!g.PhoneStorage.MediaRepository)fail('私有图片仓未就绪');return new g.PhoneStorage.MediaRepository();}
  function liveOwner(t,slot){return JSON.stringify([t.type,t.id,slot]);}
  async function checkOwned(repo,ownerType,ownerId,ids,a){assertAccount(a);var r=await repo.listByOwner(ownerType,ownerId);assertAccount(a);if(!r||!r.ok||!Array.isArray(r.value))fail('私有图片引用无法验证');var found=new Set(r.value.map(function(x){return x&&x.assetId;}));return ids.every(function(id){return found.has(id);});}
  async function blobBytes(blob){if(blob&&typeof blob.arrayBuffer==='function')return new Uint8Array(await blob.arrayBuffer());if(!g.FileReader)fail('文件读取不可用');return new Promise(function(resolve,reject){var r=new g.FileReader();r.onload=function(){resolve(new Uint8Array(r.result));};r.onerror=function(){reject(new Error('文件读取失败'));};r.readAsArrayBuffer(blob);});}
  async function hashBytes(bytes,a){if(!g.crypto||!g.crypto.subtle)fail('图片完整性验证不可用');var digest=new Uint8Array(await g.crypto.subtle.digest('SHA-256',bytes));assertAccount(a);var symbols='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',encoded='',n=0,bits=0;for(var i=0;i<20;i++){n=(n<<8)|digest[i];bits+=8;while(bits>=5){bits-=5;encoded+=symbols[(n>>>bits)&31];}}return 'as_'+encoded;}
  async function checkImage(repo,id,a){assertAccount(a);var r=await repo.getAsset(id);assertAccount(a);var asset=r&&r.value&&r.value.asset,blob=r&&r.value&&r.value.blob;
    if(!r||!r.ok||!asset||asset.assetId!==id||!blob||!/^image\/(?:png|jpeg|webp|gif)$/.test(blob.type)||blob.type!==asset.mimeType||blob.size!==asset.size||!Number.isSafeInteger(blob.size)||blob.size<=0||blob.size>MAX_IMAGE_BYTES)fail('图片不可读取或不符合主题素材格式');
    var bytes=await blobBytes(blob);assertAccount(a);if(bytes.length!==blob.size||await hashBytes(bytes,a)!==id)fail('图片内容校验失败，未更改作品');return {blob:blob,bytes:bytes,mime:blob.type};}
  function decorationOnly(parts,id){var refs=slots(parts).filter(function(s){return s.id===id;});return refs.length>0&&refs.every(function(s){return /^cards\.(myAvatarFrame|partnerAvatarFrame|myBubbleMotion|partnerBubbleMotion|(?:my|partner)(?:Bubble|Voice)(?:Sticker[12]|Slice))Image$/.test(s.slot);});}
  function staticSlice(parts,id){return slots(parts).some(function(s){return s.id===id&&/^cards\.(?:my|partner)(?:Bubble|Voice)SliceImage$/.test(s.slot);});}
  function maxSide(parts,id){if(decorationOnly(parts,id))return 512;return slots(parts).filter(function(s){return s.id===id;}).reduce(function(max,s){return Math.min(max,s.part==='wallpaper'?1800:s.part==='icons'?256:s.part==='interface'?(/Art$/.test(s.slot)?1024:128):1600);},1800);}
  function desktopSlots(p){return slots(p).filter(function(s){return DESKTOP.includes(s.part);});}
  // Validate actual browser pixels, not only a self-declared header/hash.
  // One temporary local URL/decoder at a time; no DOM insertion or external IO.
  // The static format and per-slot dimensions are checked BEFORE decoding.
  async function verifyDecodedImage(bytes,mime,max,a,blob,decor,slice){
    assertAccount(a);var expected=decor?g.MaoMessageCardStyle?.decorationInfo(bytes,mime):validMagic(bytes,mime,max);
    if(!expected||slice&&(expected.animated||!['image/png','image/webp'].includes(mime)))fail('图片格式、动画或尺寸不符合便携作品限制');
    // Some engines conceal a corrupt PNG as transparent pixels. Validate each
    // bounded chunk CRC as well as requiring the actual image decode below.
    if(mime==='image/png'&&!pngChunkChecksums(bytes))fail('图片真实解码前校验失败：PNG 数据已损坏');
    if(mime==='image/jpeg'&&!jpegScanHeader(bytes))fail('图片真实解码前校验失败：JPEG 缺少独立解码表或图像数据');
    if(mime==='image/webp'&&!decor&&!webpPixelPayload(bytes))fail('图片真实解码前校验失败：WebP 缺少图像数据');
    if(typeof g.Image!=='function'||!g.URL||typeof g.URL.createObjectURL!=='function'||typeof g.URL.revokeObjectURL!=='function'||typeof g.setTimeout!=='function'||typeof g.clearTimeout!=='function')fail('当前浏览器不能验证图片实际内容');
    blob=blob||new g.Blob([bytes],{type:mime});
    await new Promise(function(resolve,reject){
      var img=null,url=null,timer=null,done=false;
      function finish(error){
        if(done)return;done=true;if(timer!==null)g.clearTimeout(timer);
        if(img){img.onload=img.onerror=null;try{if(typeof img.removeAttribute==='function')img.removeAttribute('src');else img.src='';}catch(_){}}
        if(url!==null){try{g.URL.revokeObjectURL(url);}catch(_){}}
        if(error)reject(error);else resolve();
      }
      function dimensions(){
        var w=img.naturalWidth,h=img.naturalHeight;
        // Browser decoders apply EXIF orientation to JPEGs; a swapped pair
        // is equivalent, but all other header/actual dimension mismatches fail.
        return portableSize(w,h,max)&&((w===expected.width&&h===expected.height)||(mime==='image/jpeg'&&w===expected.height&&h===expected.width));
      }
      try{
        url=g.URL.createObjectURL(blob);img=new g.Image();
        img.onerror=function(){finish(Error('图片无法真实解码'));};
        img.onload=function(){
          try{
            assertAccount(a);if(!dimensions())return finish(Error('图片真实解码尺寸不符'));
            if(typeof img.decode==='function'){
              Promise.resolve(img.decode()).then(function(){
                if(done)return;try{assertAccount(a);if(!dimensions())fail('图片真实解码尺寸不符');finish();}catch(e){finish(e);}
              },function(){finish(Error('图片无法真实解码'));});
            }else{
              // Old engines without HTMLImageElement.decode: force the
              // already-loaded local frame through a bounded canvas readback.
              if(!g.document||typeof g.document.createElement!=='function')return finish(Error('当前浏览器不能验证图片实际像素'));
              var canvas=g.document.createElement('canvas');canvas.width=canvas.height=1;
              try{var ctx=canvas.getContext('2d');if(!ctx)fail('图片解码画布不可用');ctx.drawImage(img,0,0,1,1);ctx.getImageData(0,0,1,1);}finally{canvas.width=canvas.height=0;}
              finish();
            }
          }catch(error){finish(error);}
        };
        timer=g.setTimeout(function(){finish(Error('图片实际解码超时，未更改作品'));},8000);
        img.src=url;
      }catch(error){finish(error);}
    });
    assertAccount(a);
  }
  async function captureAssets(p,t,a,sourceRefs,supplied){var packageSlots=slots(p),widgetSlots=packageSlots.filter(function(s){return s.part==='widgets';}),refs=packageSlots.filter(function(s){return s.part!=='widgets'&&!DESKTOP.includes(s.part);}).concat(sourceRefs||[]),ids=assetIds(p),desktopIds=Array.from(new Set(desktopSlots(p).map(function(s){return s.id;}))).sort();
    if(widgetSlots.map(function(x){return x.id;}).sort().join('|')!==(sourceRefs||[]).map(function(x){return x.id;}).sort().join('|')||(sourceRefs||[]).some(function(x){return !/^widgets\.cw_[a-f0-9]{24}\.image$/.test(x.slot);}))fail('组件素材来源验证失败');
    supplied=supplied||[];if(!Array.isArray(supplied)||supplied.some(function(x){return !x||!validAsset(x.id)||!x.blob||x.mime!==x.blob.type||x.size!==x.blob.size||!Number.isSafeInteger(x.size)||x.size<=0||x.size>MAX_IMAGE_BYTES;})||supplied.map(function(x){return x.id;}).sort().join('|')!==desktopIds.join('|'))fail('桌面来源图片清单不完整');
    if(!ids.length)return {repo:null,newImages:[],total:0};var repo=media(),total=0,typedIds=new Set(refs.map(function(s){return s.id;})),byId=new Map(),newImages=[];
    for(var source of supplied){var bytes=await blobBytes(source.blob);assertAccount(a);if(bytes.length!==source.size||!validMagic(bytes,source.mime,maxSide(p,source.id))||await hashBytes(bytes,a)!==source.id)fail('桌面素材字节、尺寸或摘要不符');var prepared={id:source.id,mime:source.mime,bytes:bytes};byId.set(source.id,prepared);newImages.push(prepared);}
    for(var id of ids){if(typedIds.has(id)){var actual=await checkImage(repo,id,a),prior=byId.get(id);if(prior&&(prior.mime!==actual.mime||prior.bytes.length!==actual.bytes.length||prior.bytes.some(function(n,i){return n!==actual.bytes[i];})))fail('同编号素材内容不一致');if(!prior)byId.set(id,{id:id,mime:actual.mime,bytes:actual.bytes});}var item=byId.get(id);if(!item)fail('作品缺少实际图片字节');total+=item.bytes.length;if(total>MAX_TOTAL_BYTES)fail('作品图片总量超过 12 MiB');}
    for(var s of refs){var typed=await checkOwned(repo,'theme-studio',s.slot,[s.id],a);if(!typed){var owner=await checkOwned(repo,LIVE,liveOwner(t,s.slot),[s.id],a);if(!owner&&['cards','interface'].includes(s.part)&&t.type!=='global')owner=await checkOwned(repo,LIVE,liveOwner({type:'global',id:''},s.slot),[s.id],a);if(!owner)fail('图片不属于该账户的主题素材位置，请重新选择主题图片');}}
    for(var id of ids){var item=byId.get(id);await verifyDecodedImage(item.bytes,item.mime,maxSide(p,id),a,undefined,decorationOnly(p,id),staticSlice(p,id));}
    await precheckImport(repo,newImages,a);return {repo:repo,newImages:newImages,total:total};}
  async function validateAssets(p,parts,a){var ids=assetIds(parts);if(!ids.length)return {repo:null,assets:[],total:0};var repo=media(),assets=[],total=0;if(!await checkOwned(repo,OWNER,p.id,ids,a))fail('作品图片引用不存在或不属于当前账户');for(var id of ids){var r=await checkImage(repo,id,a);total+=r.bytes.length;if(total>MAX_TOTAL_BYTES)fail('作品图片总量超过12 MiB');await verifyDecodedImage(r.bytes,r.mime,maxSide(parts,id),a,r.blob,decorationOnly(parts,id),staticSlice(parts,id));assets.push({id:id,mime:r.mime,size:r.bytes.length,blob:r.blob});}return {repo:repo,assets:assets,total:total};}
  function totalLimit(total,part){if(total+(part&&part.file?part.file.byteLength:0)>MAX_TOTAL_BYTES)fail('作品图片和字体原始字节总量超过12 MiB');}
  function assertRaw(rec,a){assertAccount(a);Object.keys(rec).forEach(function(key){if(g.localStorage.getItem(key)!==rec[key].raw)fail('其他窗口已更改配置，请重新打开作品后再试');});}
  // Synchronous write/readback after all asynchronous validation. Roll back only
  // our own exact writes; never overwrite a different concurrent change.
  function transaction(a,changes,records,journal){assertRaw(records,a);var written=journal||[];try{changes.forEach(function(row){assertAccount(a);if(g.localStorage.getItem(row.key)!==records[row.key].raw)fail('其他窗口已更新配置');written.push(row);g.localStorage.setItem(row.key,row.next);if(g.localStorage.getItem(row.key)!==row.next)fail('配置读回失败');});var after=Object.assign({},records,Object.fromEntries(changes.map(function(row){return [row.key,{raw:row.next}];})));assertRaw(after,a);
    }catch(e){var rollbackError=false;for(var i=written.length-1;i>=0;i--){var row=written[i],before=records[row.key].raw;try{assertAccount(a);var now=g.localStorage.getItem(row.key);if(now===row.next){if(before===null)g.localStorage.removeItem(row.key);else g.localStorage.setItem(row.key,before);if(g.localStorage.getItem(row.key)!==before)rollbackError=true;}else if(now!==before)rollbackError=true;}catch(_){rollbackError=true;}}
      if(rollbackError)fail('操作未完成且部分记录无法安全回滚，请重新加载账户检查配置');throw e;}}
  async function addRef(repo,id,type,owner,a,added){assertAccount(a);var r=await repo.addRef(id,type,owner);if(r&&r.ok&&r.value&&r.value.added)added.push({id:id,type:type,owner:owner});assertAccount(a);if(!r||!r.ok)fail('图片引用保存失败');}
  async function undoRefs(repo,added,a){var ok=true;for(var x of added.reverse()){try{assertAccount(a);var r=await repo.removeRef(x.id,x.type,x.owner);assertAccount(a);if(!r||!r.ok)ok=false;}catch(_){ok=false;}}return ok;}
  async function removeRefs(repo,refs,a){var removed=[];try{for(var x of refs){assertAccount(a);var r=await repo.removeRef(x.id,x.type,x.owner);if(r&&r.ok&&r.value&&r.value.removed)removed.push(x);assertAccount(a);if(!r||!r.ok)fail('图片引用移除失败');}return removed;}catch(e){if(!await restoreRefs(repo,removed,a))fail('引用清理未完成，未删除作品；请重新加载账户');throw e;}}
  async function restoreRefs(repo,refs,a){var ok=true;for(var x of refs){try{assertAccount(a);var r=await repo.addRef(x.id,x.type,x.owner);assertAccount(a);if(!r||!r.ok)ok=false;}catch(_){ok=false;}}return ok;}
  function events(selected){try{if(selected.includes('list')||selected.includes('detail'))g.dispatchEvent(new g.CustomEvent('maomao:chat-theme-change'));if(selected.includes('bubble'))g.dispatchEvent(new g.CustomEvent('mao:bubble-optin-change'));if(selected.includes('cards'))g.dispatchEvent(new g.CustomEvent('mao:message-card-style-change'));if(selected.includes('safeCSS'))g.dispatchEvent(new g.CustomEvent('mao:custom-css-change'));if(selected.includes('interface'))g.dispatchEvent(new g.CustomEvent('mao:chat-interface-skin-change'));g.dispatchEvent(new g.CustomEvent('mao:theme-package-change'));}catch(_){}}
  // Marketplace directory: explicitly metadata-only. No typed runtime or media dependency;
  // opens the same package on the workbench for full validation and application.
  function summary(){try{var a=account(),raw=g.localStorage.getItem(KEY);if(raw===null)return {ok:true,value:[]};if(raw.length>1500000)fail('作品目录过大，未读取');var v=JSON.parse(raw),seen=new Set();if(!keys(v,['v','packages'])||v.v!==2||!Array.isArray(v.packages)||v.packages.length>MAX)fail('作品目录格式异常');
    var rows=v.packages.map(function(x){if(!keys(x,['id','name','createdAt','parts','assetIds'])||!packageId(x.id)||title(x.name)!==x.name||!Number.isSafeInteger(x.createdAt)||x.createdAt<=0||!keys(x.parts,PARTS)||!Object.keys(x.parts).length||!Array.isArray(x.assetIds)||x.assetIds.length>MAX_IMAGES||x.assetIds.some(function(id,i){return !validAsset(id)||(i>0&&x.assetIds[i-1]>=id);})||seen.has(x.id))fail('作品目录条目异常');
      if(Object.keys(x.parts).some(function(k){return !obj(x.parts[k])||!Object.keys(x.parts[k]).length;}))fail('作品目录分项异常');if(x.parts.interface&&!interfaceShape(x.parts.interface))fail('作品目录聊天界面分项异常');if(x.parts.safeCSS&&(!keys(x.parts.safeCSS,['source','globalOnly'])||typeof x.parts.safeCSS.source!=='string'||x.parts.safeCSS.source.length>32768||typeof x.parts.safeCSS.globalOnly!=='boolean'))fail('作品目录 CSS 分项异常');if(x.parts.widgets&&(!keys(x.parts.widgets,['items','includeText'])||typeof x.parts.widgets.includeText!=='boolean'||!Array.isArray(x.parts.widgets.items)||!x.parts.widgets.items.length||x.parts.widgets.items.length>40))fail('作品目录组件分项异常');if(x.parts.wallpaper&&(!keys(x.parts.wallpaper,['image'])||!OWN.call(x.parts.wallpaper,'image')||x.parts.wallpaper.image!==null&&!validAsset(x.parts.wallpaper.image)))fail('作品目录壁纸分项异常');if(x.parts.icons&&(!keys(x.parts.icons,['items'])||!Array.isArray(x.parts.icons.items)||!x.parts.icons.items.length||x.parts.icons.items.length>MAX_ICONS||new Set(x.parts.icons.items.map(function(r){return r&&r.appId;})).size!==x.parts.icons.items.length||x.parts.icons.items.some(function(r){return !keys(r,['appId','image','shape'])||OWN.call(r,'shape')&&(!r.image||!['original','square','circle','heart'].includes(r.shape))||!iconId(r.appId)||!OWN.call(r,'image')||r.image!==null&&!validAsset(r.image);})))fail('作品目录图标分项异常');if(x.parts.font&&(!keys(x.parts.font,['v','size','color','file'])||x.parts.font.v!==1||Object.keys(x.parts.font).length<2))fail('作品目录字体分项异常');seen.add(x.id);return {id:x.id,name:x.name,createdAt:x.createdAt,capabilities:capabilities(x,true),assetCount:x.assetIds.length,verified:false};});assertAccount(a);return {ok:true,value:rows};}catch(e){return result(e);}}
  function list(){try{var a=account(),p=catalog().packages;assertAccount(a);return {ok:true,value:copy(p)};}catch(e){return result(e);}}
  function available(type,id){try{var a=account(),t=target(type,id),p=captured(t).parts,rows=capabilities({parts:p});if(t.type==='global'&&g.MAOCustomWidgets){var w=widgetCandidates();if(!w.ok)fail(w.error);if(w.value.length)rows.push({part:'widgets',label:LABEL.widgets,scopes:GLOBAL.slice(),count:w.value.length});}if(t.type==='global'){if(g.MaoThemeDesktopAssets)DESKTOP.forEach(function(k){rows.push({part:k,label:LABEL[k],scopes:GLOBAL.slice()});});if(g.MaoThemePackageFont)rows.push({part:'font',label:LABEL.font,scopes:GLOBAL.slice()});}assertAccount(a);return {ok:true,value:rows};}catch(e){return result(e);}}
  // Marketplace entry points keep the selected built-in's rollback snapshot per
  // account/scope. Only the exact rows installed by that built-in are reversible:
  // a user's later edits, every other card kind, and other scopes remain untouched.
  function same(a,b){function canonical(v){if(Array.isArray(v))return v.map(canonical);if(obj(v))return Object.fromEntries(Object.keys(v).sort().map(function(k){return [k,canonical(v[k])];}));return v;}return JSON.stringify(canonical(a))===JSON.stringify(canonical(b));}
  function marketStore(){
    var rec=parse(MARKET,{v:1,entries:[]}),data=rec.data,seen=new Set();
    if(!keys(data,['v','entries'])||data.v!==1||!Array.isArray(data.entries)||data.entries.length>512)fail('商城原样恢复记录异常，未修改原样式');
    data.entries.forEach(function(m){
      if(!keys(m,['type','id','mode','beforeBubble','appliedBubble','cards'])||!scopeRow(m)||!['pink','mask'].includes(m.mode)||!Array.isArray(m.cards)||m.cards.length>16)fail('商城原样恢复作用域无效');
      var sig=JSON.stringify([m.type,m.id]);if(seen.has(sig))fail('商城原样恢复记录重复');seen.add(sig);
      [m.beforeBubble,m.appliedBubble].forEach(function(r){if(r===null)return;if(!scopeRow(r)||r.type!==m.type||r.id!==m.id||!OWN.call(r,'values'))fail('原气泡快照无效');if(r.values!==null)bubbleValues(r.values,r.extras);});
      var kinds=new Set();m.cards.forEach(function(c){if(!keys(c,['kind','before','applied'])||typeof c.kind!=='string'||kinds.has(c.kind)||!c.applied)fail('原装饰快照无效');kinds.add(c.kind);
        [c.before,c.applied].forEach(function(r){if(r===null)return;if(!scopeRow(r)||r.type!==m.type||r.id!==m.id||r.kind!==c.kind||typeof r.enabled!=='boolean')fail('原装饰快照作用域无效');cardValues(c.kind,r.values);});});
    });return rec;
  }
  function canonicalBubble(row){if(!row)return null;return {type:row.type,id:row.id,values:row.values===null?null:bubbleValues(row.values,row.extras).values,extras:row.values===null?{}:bubbleValues(row.values,row.extras).extras};}
  function canonicalCard(row){if(!row)return null;return {type:row.type,id:row.id,kind:row.kind,enabled:row.enabled,values:cardValues(row.kind,row.values)};}
  function putRow(rows,t,row,kind){var next=rows.filter(function(r){return !(r.type===t.type&&r.id===t.id&&(kind===undefined||r.kind===kind));});if(row)next.push(row);if(next.length>512)fail('样式记录容量已满');return next;}
  function marketRow(rows,t,m){return putRow(rows,t,m);}
  function beforeSlots(m){return m?m.cards.flatMap(function(c){return c.before?slots({cards:{[c.kind]:c.before.values}}):[];}):[];}
  function marketPlan(pl,t){
    if(!pl.parts.bubble||!pl.parts.cards||!Object.keys(pl.parts.cards).length||Object.keys(pl.parts.cards).some(function(k){return k!=='voice'&&!/^(my|partner)(Bubble|Voice)(Sticker[12]|Slice)$/.test(k);}))fail('商城气泡作品分项无效');
    var mr=marketStore(),prev=find(mr.data.entries,t),b=canonicalBubble(find(pl.records[BUBBLE].data.entries,t));
    var appliedB=canonicalBubble({type:t.type,id:t.id,values:pl.parts.bubble.values,extras:pl.parts.bubble.extras});
    var m={type:t.type,id:t.id,mode:'pink',beforeBubble:prev&&prev.mode==='pink'&&same(b,prev.appliedBubble)?prev.beforeBubble:b,appliedBubble:appliedB,cards:[]};
    Object.keys(pl.parts.cards).forEach(function(k){
      var old=canonicalCard(find(pl.records[CARD].data.entries,t,k)),oldSnap=prev&&prev.cards.find(function(c){return c.kind===k;});
      m.cards.push({kind:k,before:oldSnap&&same(old,oldSnap.applied)?oldSnap.before:old,applied:canonicalCard({type:t.type,id:t.id,kind:k,enabled:true,values:pl.parts.cards[k]})});
    });
    // Prior live references remain available for exact restoration. Retire only
    // superseded prior snapshots, never an asset retained in the new snapshot.
    var keep=beforeSlots(m);pl.oldSlots=pl.oldSlots.concat(beforeSlots(prev)).filter(function(o){return !keep.some(function(k){return k.slot===o.slot&&k.id===o.id;});});
    pl.records[MARKET]=mr;pl.changes.push({key:MARKET,next:JSON.stringify({v:1,entries:marketRow(mr.data.entries,t,m)})});
  }
  // A legacy ordinary card still uses the original editor's sparse fields.
  // Build its old-key write into the same CAS transaction only during a market transition.
  function marketLegacyPlan(t,partial,prepared,records,changes){
    if(t.type==='group'||!g.ChatBeauty)return;
    var oldKey=t.type==='global'?'beauty_chat_global_v1':'beauty_chat_'+t.id,rec=parse(oldKey,{v:1,vars:{}}),cfg=copy(rec.data),defs=g.ChatBeauty.getDefaults(),changed=false;
    if(!obj(cfg)||cfg.v!==1||!obj(cfg.vars))fail('旧气泡配置异常，未修改');
    Object.keys(partial).forEach(function(k){if(OWN.call(defs,k)&&!OWN.call(prepared.values,k)&&!OWN.call(prepared.extras,k)&&!['myBubbleRadius','myBubbleRadiusSize','partnerBubbleRadius','partnerBubbleRadiusSize','themePreset'].includes(k)){if(partial[k]===null)delete cfg.vars[k];else cfg.vars[k]=partial[k];changed=true;}});
    if(changed){cfg.updatedAt=Date.now();records[oldKey]=rec;changes.push({key:oldKey,next:JSON.stringify(cfg)});}
  }
  function transitionMarket(type,id,mode,partial){return exclusive(async function(a){
    var t=target(type,id),mr=marketStore(),local=find(mr.data.entries,t),ancestor=t.type==='global'?null:find(mr.data.entries,{type:'global',id:''});
    if(mode==='stop'&&(!local||local.mode!=='pink'))fail('当前作用域没有换上此商城气泡');
    if(mode==='ordinary'&&!local&&!(partial&&ancestor&&ancestor.mode==='pink'))return {ok:true,value:{handled:false}};
    var br=bubbleStore(),cr=cardStore(),records={[BUBBLE]:br,[CARD]:cr,[MARKET]:mr},changes=[],nextB=copy(br.data),nextC=copy(cr.data),oldSlots=[],restoring=[],retained=0;
    var currentB=canonicalBubble(find(br.data.entries,t)),newB=currentB;
    if(mode==='stop'){
      if(same(currentB,local.appliedBubble))newB=local.beforeBubble;else retained++;
    }else if(partial===null)newB={type:t.type,id:t.id,values:null,extras:{}};
    else {
      var prepared=requireApi('MaoBubbleStyle',BUBBLE).prepareDraft(t.type,t.id,partial);if(!prepared)fail('普通气泡预设参数无效，原样式未修改');
      newB=canonicalBubble({type:t.type,id:t.id,values:prepared.values,extras:prepared.extras});
      marketLegacyPlan(t,partial,prepared,records,changes);
    }
    if(local)local.cards.forEach(function(c){var row=canonicalCard(find(nextC.entries,t,c.kind));if(!same(row,c.applied)){retained++;if(c.before&&c.before.values.image)oldSlots.push.apply(oldSlots,slots({cards:{[c.kind]:c.before.values}}));return;}
      if(row&&row.values.image)oldSlots.push.apply(oldSlots,slots({cards:{[c.kind]:row.values}}));
      if(c.before&&c.before.values.image)restoring.push.apply(restoring,slots({cards:{[c.kind]:c.before.values}}));
      nextC.entries=putRow(nextC.entries,t,c.before,c.kind);
    });
    // Explicitly switching a role to a plain preset must not inherit the
    // still-active global pink layer. Record only exact inherited layers as
    // temporary disabled slots; plain stop removes these masks.
    var mask=null;if(mode==='ordinary'&&partial!==null&&ancestor&&ancestor.mode==='pink'){
      mask={type:t.type,id:t.id,mode:'mask',beforeBubble:null,appliedBubble:newB,cards:[]};
      ancestor.cards.forEach(function(c){var row=find(nextC.entries,t,c.kind);if(row)return;
        var globalRow=canonicalCard(find(nextC.entries,{type:'global',id:''},c.kind));
        if(!same(globalRow,c.applied))return;
        var disabled=canonicalCard({type:t.type,id:t.id,kind:c.kind,enabled:false,values:g.MaoMessageCardStyle.defaults(c.kind)});
        mask.cards.push({kind:c.kind,before:null,applied:disabled});nextC.entries=putRow(nextC.entries,t,disabled,c.kind);
      });if(!mask.cards.length)mask=null;
    }
    nextB.entries=putRow(nextB.entries,t,newB);changes.push({key:BUBBLE,next:JSON.stringify(nextB)},{key:CARD,next:JSON.stringify(nextC)},{key:MARKET,next:JSON.stringify({v:1,entries:marketRow(mr.data.entries,t,mask)})});
    var repo=null,added=[];
    try{
      if(restoring.length){repo=media();for(var o of restoring){await checkImage(repo,o.id,a);await addRef(repo,o.id,LIVE,liveOwner(t,o.slot),a,added);}}
      assertRaw(records,a);target(type,id);transaction(a,changes,records);
    }catch(e){if(repo&&added.length&&!await undoRefs(repo,added,a))fail('恢复未完成，部分图片引用待检查');throw e;}
    // A later manually-edited row keeps its own references; release only the
    // precise retired image-slot pair that no longer exists in this scope.
    var warning='';try{
      if(oldSlots.length){repo=repo||media();for(var o of oldSlots){if(restoring.some(function(r){return r.id===o.id&&r.slot===o.slot;})||nextC.entries.some(function(row){return row.type===t.type&&row.id===t.id&&slots({cards:{[row.kind]:row.values}}).some(function(r){return r.id===o.id&&r.slot===o.slot;});}))continue;
        assertRaw(expectedRecords(records,changes),a);var resultRef=await repo.removeRef(o.id,LIVE,liveOwner(t,o.slot));assertAccount(a);if(!resultRef||!resultRef.ok)warning='原样式已恢复，旧素材引用待清理';}}
    }catch(_){warning='原样式已恢复，旧素材引用待清理';}
    assertAccount(a);events(['bubble','cards']);return {ok:true,value:{handled:true,retained:retained,scope:t},warning:warning||undefined};
  });}
  // Restore all applied text bubbles, not all user-created assets. Unwind only
  // unchanged package-owned *other* layers; independent card edits survive.
  function restoreAllBubbles(valid){return exclusive(async function(a){
    function check(){assertAccount(a);if(valid&&!valid())fail('应用范围已切换，请重新操作');}
    check();var plan=requireApi('MaoBubbleStyle',BUBBLE).planAllInitial(),mr=marketStore(),cr=cardStore(),rows=copy(cr.data.entries);
    var records=Object.assign(plan.records,{[MARKET]:mr,[CARD]:cr}),changes=plan.changes,dropped=[],restoring=[];
    function slotRefs(row){return row?slots({cards:{[row.kind]:row.values}}).map(function(s){return {id:s.id,owner:liveOwner(row,s.slot)};}):[];}
    function textKind(k){return /^(my|partner)Bubble(Sticker[12]|Slice)$/.test(k);}
    for(var m of mr.data.entries)for(var c of m.cards){
      if(!textKind(c.kind)&&c.kind!=='voice'&&!/^(my|partner)Voice(Sticker[12]|Slice)$/.test(c.kind))fail('商城气泡回退记录含不匹配的类别');
      var cur=find(rows,m,c.kind);
      dropped.push(...slotRefs(c.before),...slotRefs(c.applied));
      if(!textKind(c.kind)&&same(canonicalCard(cur),c.applied)){
        rows=putRow(rows,m,c.before,c.kind);restoring.push(...slotRefs(c.before));
      }
    }
    rows=rows.filter(function(row){if(!textKind(row.kind))return true;dropped.push(...slotRefs(row));return false;});
    if(mr.data.entries.length)changes.push({key:MARKET,next:JSON.stringify({v:1,entries:[]})});
    if(!same(cr.data.entries,rows))changes.push({key:CARD,next:JSON.stringify({v:1,entries:rows})});
    var repo=null,added=[];try{
      if(restoring.length){repo=media();for(var rf of restoring){check();await checkImage(repo,rf.id,a);await addRef(repo,rf.id,LIVE,rf.owner,a,added);}}
      check();transaction(a,changes,records);
    }catch(e){if(added.length&&!await undoRefs(repo,added,a))fail('配置未更改，请核查素材引用');throw e;}
    // Keep files, package refs, and all active slots. Only detach obsolete live slot refs.
    var keep=new Set(rows.flatMap(slotRefs).map(x=>JSON.stringify([x.id,x.owner]))),warning='';
    try{for(var rf of dropped){var key=JSON.stringify([rf.id,rf.owner]);if(keep.has(key))continue;keep.add(key);
      assertRaw(expectedRecords(records,changes),a);repo=repo||media();var removed=await repo.removeRef(rf.id,LIVE,rf.owner);
      if(!removed?.ok)warning='气泡已恢复；部分旧显示引用待清理';
    }}catch(_){warning='气泡已恢复；部分旧显示引用待清理';}
    assertAccount(a);events(['bubble','cards','detail']);return {ok:true,warning:warning};
  });}
  function applyMarketBuiltin(id,type,scopeId){return apply(id,type,scopeId,['bubble','cards'],undefined,true);}
  function stopMarketBuiltin(type,id){return transitionMarket(type,id,'stop',null);}
  function switchMarketBubble(type,id,partial){return transitionMarket(type,id,'ordinary',partial);}
  function lookup(rec,id){if(!packageId(id))fail('作品编号无效');var p=rec.packages.find(function(x){return x.id===id;});if(!p)fail('作品不存在或不属于当前账户');return p;}
  function selectParts(parts,selection){var out={};selection.forEach(function(k){out[k]=parts[k];});return out;}
  function plan(p,t,selection,options){var records={},changes=[],oldSlots=[],widgetPlan=null;function get(key,read){return records[key]||(records[key]=read());}
    var parts=selectParts(p.parts,selection);explicitChoices(selection,options);if(parts.icons){var items=options.iconIds.map(function(id){var row=parts.icons.items.find(function(r){return r.appId===id;});if(!row)fail('所选图标不在作品中');return row;});parts.icons=desktopValue({icons:{items:items}}).icons;}if(parts.font){var source=parts.font,fp={v:1};options.fontFields.forEach(function(k){if(!OWN.call(source,k))fail('所选字体项目不在作品中');fp[k]=source[k];});parts.font=fontValue(fp);}if(parts.widgets){var original=parts.widgets;if(options.includeText&&!original.includeText)fail('该作品未携带组件文字');var items=options.selected.map(function(i){if(!original.items[i])fail('所选组件不存在');var w=Object.assign({},original.items[i]);if(options.images.includes(i)&&!w.image)fail('所选组件没有图片');if(!options.images.includes(i))w.image='';return w;});var include=options.includeText&&original.includeText;var api=requireApi('MAOCustomWidgets',WIDGET),r=adapterValue(api.validatePackageItems(items,{includeText:include}),'组件分项选择无效');parts.widgets=widgetValue({items:r.items,includeText:include});}
    if(parts.list||parts.detail){var rec=get(STUDIO,studio),next=copy(rec.data);if(!next.liveEnabled)next.liveEnabled={list:false,detail:false};['list','detail'].forEach(function(k){if(parts[k]){oldSlots.push.apply(oldSlots,slots({[k]:next[k]}));next[k]=Object.assign({},next[k],parts[k]);next.enabled[k]=true;next.liveEnabled[k]=true;}});next.updatedAt=Date.now();changes.push({key:STUDIO,next:JSON.stringify(next)});}
    if(parts.bubble){var recB=get(BUBBLE,bubbleStore),nextB=copy(recB.data);nextB.entries=nextB.entries.filter(function(r){return !(r.type===t.type&&r.id===t.id);});if(nextB.entries.length>=512)fail('气泡配置容量已满');nextB.entries.push({type:t.type,id:t.id,values:parts.bubble.values,extras:parts.bubble.extras});changes.push({key:BUBBLE,next:JSON.stringify(nextB)});}
    if(parts.cards){var recC=get(CARD,cardStore),nextC=copy(recC.data),kinds=Object.keys(parts.cards);nextC.entries.forEach(function(r){if(r.type===t.type&&r.id===t.id&&kinds.includes(r.kind))oldSlots.push.apply(oldSlots,slots({cards:{[r.kind]:r.values}}));});nextC.entries=nextC.entries.filter(function(r){return !(r.type===t.type&&r.id===t.id&&kinds.includes(r.kind));});if(nextC.entries.length+kinds.length>512)fail('消息卡片配置容量已满');kinds.forEach(function(k){nextC.entries.push({type:t.type,id:t.id,kind:k,enabled:true,values:parts.cards[k]});});changes.push({key:CARD,next:JSON.stringify(nextC)});}
    if(parts.interface){var skin=requireApi('MaoChatInterfaceSkin',INTERFACE),old=skin.entry(t.type,t.id);if(old){var previous=skin.clean(old.values);if(!previous)fail('已有聊天界面配置异常');oldSlots.push.apply(oldSlots,slots({interface:previous}));}var ip=adapterValue(skin.preparePackageRow(t.type,t.id,parts.interface),'聊天界面预检失败');if(ip.key!==INTERFACE||typeof ip.next!=='string'||ip.raw!==null&&typeof ip.raw!=='string')fail('聊天界面事务计划无效');records[INTERFACE]={raw:ip.raw};changes.push({key:INTERFACE,next:ip.next});}
    if(parts.safeCSS){var css=requireApi('MaoBeautyCSS',CSS),cp=adapterValue(css.preparePackageRow(t.type,t.id,p.name,parts.safeCSS.source),'深度 CSS 预检失败');if(cp.key!==CSS||typeof cp.next!=='string'||cp.raw!==null&&typeof cp.raw!=='string')fail('深度 CSS 计划无效');records[CSS]={raw:cp.raw};changes.push({key:CSS,next:cp.next});}
    if(parts.widgets){var widgets=requireApi('MAOCustomWidgets',WIDGET);widgetPlan=adapterValue(widgets.preparePackageImport(parts.widgets.items,{includeText:parts.widgets.includeText}),'组件导入预检失败');if(widgetPlan.key!==WIDGET||widgetPlan.layoutKey!==LAYOUT||widgetPlan.accountId!==g.__MAO_ACCOUNT_SCOPE__.accountId||!Array.isArray(widgetPlan.assetRefs)||!Array.isArray(widgetPlan.added)||!Array.isArray(widgetPlan.reused)||widgetPlan.raw!==null&&typeof widgetPlan.raw!=='string'||widgetPlan.layoutRaw!==null&&typeof widgetPlan.layoutRaw!=='string')fail('组件事务计划无效');var expected=slots({widgets:parts.widgets}).map(function(x){return x.id;}).sort().join('|'),actual=widgetPlan.assetRefs.map(function(x){if(!x||!validAsset(x.id)||!/^widgets\.cw_[a-f0-9]{24}\.image$/.test(x.slot))fail('组件图片引用计划无效');return x.id;}).sort().join('|');if(expected!==actual)fail('组件图片引用计划不完整');records[WIDGET]={raw:widgetPlan.raw};records[LAYOUT]={raw:widgetPlan.layoutRaw};if(widgetPlan.next!==widgetPlan.raw){if(typeof widgetPlan.next!=='string')fail('组件事务计划无效');changes.push({key:WIDGET,next:widgetPlan.next});}}
    var actualSlots=slots(parts).filter(function(v){return v.part!=='widgets'&&!DESKTOP.includes(v.part);});if(widgetPlan)actualSlots.push.apply(actualSlots,widgetPlan.assetRefs.map(function(v){return {id:v.id,slot:v.slot,part:'widgets'};}));return {records:records,changes:changes,parts:parts,oldSlots:oldSlots,newSlots:actualSlots,widgets:widgetPlan?{added:widgetPlan.added.length,reused:widgetPlan.reused.length,placed:false}:null};}
  function expectedRecords(records,changes){return Object.assign({},records,Object.fromEntries(changes.map(function(row){return [row.key,{raw:row.next}];})));}
  // Successful synchronous writes can be compensated if a later asynchronous
  // readback detects a conflict; restore only exact values written by this operation.
  function rollbackLocal(a,changes,records){var ok=true;for(var row of changes.slice().reverse()){try{assertAccount(a);var now=g.localStorage.getItem(row.key),before=records[row.key].raw;if(now===before)continue;if(now!==row.next){ok=false;continue;}if(before===null)g.localStorage.removeItem(row.key);else g.localStorage.setItem(row.key,before);if(g.localStorage.getItem(row.key)!==before)ok=false;}catch(_){ok=false;}}return ok;}
  async function verifyStep(step,phase,a){assertAccount(a);var r=step.kind==='desktop'?await step.api.verifyApply(step.token,phase):await step.api.verify(step.token,phase);assertAccount(a);if(!r||!r.ok)fail(r&&r.error||'异步配置校验失败');}
  async function verifySteps(steps,phase,a){for(var step of steps)await verifyStep(step,phase,a);}
  async function writeStep(step,a){assertAccount(a);var r=step.kind==='desktop'?await step.api.commitApply(step.token):await step.api.apply(step.token);assertAccount(a);if(!r||!r.ok)fail(r&&r.error||'异步配置保存失败');}
  async function rollbackSteps(steps,a){var ok=true;for(var step of steps.slice().reverse()){try{assertAccount(a);var r=step.kind==='desktop'?await step.api.rollbackApply(step.token):await step.api.rollback(step.token);assertAccount(a);if(!r||!r.ok)ok=false;}catch(_){ok=false;}}return ok;}
  function releaseSteps(steps){steps.forEach(function(s){if(s.kind==='font'&&typeof s.api.commit==='function')try{s.api.commit(s.token);}catch(_){}});}
  async function notifySteps(steps,a){var ok=true;for(var s of steps){try{await verifyStep(s,'after',a);var r=s.kind==='desktop'?await s.api.notifyApply(s.token):await s.api.notify(s.token);if(!r||!r.ok)ok=false;}catch(_){ok=false;}}return ok;}
  async function preflight(id,type,scopeId,parts,a,options){var t=target(type,scopeId),cat=catalog(),p=lookup(cat,id),selected=chosen(parts,Object.keys(p.parts),t,true,p.parts),pl=plan(p,t,selected,selectionOptions(options,'apply'));pl.records[KEY]=cat;var loaded=await validateAssets(p,pl.parts,a),steps=[];totalLimit(loaded.total,pl.parts.font);
    try{if(pl.parts.wallpaper||pl.parts.icons){var d=desktopApi(),selectedDesktop={};DESKTOP.forEach(function(k){if(pl.parts[k])selectedDesktop[k]=pl.parts[k];});var needed=new Set(assetIds(selectedDesktop)),r=await d.prepareApply(selectedDesktop,loaded.assets.filter(function(v){return needed.has(v.id);}));assertAccount(a);var dp=adapterValue(r,'桌面素材应用预检失败');steps.push({kind:'desktop',api:d,token:dp});}
      if(pl.parts.font){var f=fontApi(),fb=null;if(pl.parts.font.file){var b=await f.readBinary(p.id,pl.parts.font);assertAccount(a);fb=adapterValue(b,'作品字体附件无法读取');}var fp=await f.prepare(pl.parts.font,fb,p.name);assertAccount(a);steps.push({kind:'font',api:f,token:adapterValue(fp,'字体应用预检失败')});}
      await verifySteps(steps,'before',a);assertRaw(pl.records,a);target(type,scopeId);return {target:t,package:p,selected:selected,plan:pl,repo:loaded.repo,steps:steps};
    }catch(e){releaseSteps(steps);throw e;}}
  async function validate(id,type,scopeId,parts,options){try{var a=account(),p=await preflight(id,type,scopeId,parts,a,options);try{return {ok:true,value:{id:p.package.id,selected:p.selected.slice(),assetIds:assetIds(p.plan.parts),scope:p.target,capabilities:capabilities(p.package),widgets:p.plan.widgets}};}finally{releaseSteps(p.steps);}}catch(e){return result(e);}}
  async function exclusive(fn){if(brokerBusy)return {ok:false,error:'正在处理另一作品，请稍候'};brokerBusy=true;try{var a=account();if(g.navigator&&g.navigator.locks&&typeof g.navigator.locks.request==='function'){return await g.navigator.locks.request('mao-theme-package:'+a.id,{mode:'exclusive',ifAvailable:true},async function(lock){if(!lock)fail('其他窗口正在处理作品');assertAccount(a);return await fn(a);});}return await fn(a);}catch(e){return result(e);}finally{brokerBusy=false;}}
  async function stageImages(repo,images,staging,a,refs,created){for(var image of images){assertAccount(a);var blob=new g.Blob([image.bytes],{type:image.mime}),r=await repo.putBlob(blob,{type:'image',mimeType:image.mime,ownerType:'theme-studio',ownerId:staging,binaryStorage:'bytes-v1'});
    if(r&&r.ok&&r.value&&validAsset(r.value.assetId)){if(r.meta&&r.meta.refAdded===true)refs.push({id:r.value.assetId,type:'theme-studio',owner:staging});if(r.value.reused===false)created.push(r.value.assetId);}assertAccount(a);
    if(!r||!r.ok||!r.value||r.value.assetId!==image.id||typeof r.value.reused!=='boolean'||!r.meta||r.meta.refAdded!==true)fail('图片写入或编号映射不匹配');var persisted=await checkImage(repo,image.id,a);if(persisted.mime!==image.mime||persisted.bytes.length!==image.bytes.length||persisted.bytes.some(function(n,i){return n!==image.bytes[i];}))fail('图片写入读回内容不符');}}
  async function releaseStaging(repo,refs,a){for(var staged of refs.filter(function(x){return x.type==='theme-studio';})){assertAccount(a);var r=await repo.removeRef(staged.id,staged.type,staged.owner);assertAccount(a);if(!r||!r.ok)fail('临时图片引用未清理');}}
  async function retainFont(id,part,binary,a,tracker){if(!part||!part.file)return false;var r=await fontApi().retain(id,part,binary);if(tracker&&r&&r.ok&&r.value&&r.value.added===true)tracker.added=true;assertAccount(a);var v=adapterValue(r,'字体作品附件未保存');if(v.added!==true)fail('作品字体引用已存在或写入异常');return true;}
  async function releaseFont(id,part,a){try{assertAccount(a);var r=await fontApi().release(id,part);assertAccount(a);return !!(r&&r.ok);}catch(_){return false;}}
  function save(name,type,scopeId,parts,options){return exclusive(async function(a){name=title(name);var t=target(type,scopeId),cat=catalog();if(cat.packages.length>=MAX)fail('作品库最多保存 '+MAX+' 份作品');var c=await captureAll(t,parts,selectionOptions(options,'save'),a),selected=chosen(parts,Object.keys(c.parts),t,false,c.parts),selectedParts=selectParts(c.parts,selected),id=genId();if(cat.packages.some(function(p){return p.id===id;}))fail('作品编号冲突，请重试');var p=manifest({id:id,name:name,createdAt:Date.now(),parts:selectedParts,assetIds:assetIds(selectedParts)}),images=await captureAssets(p.parts,t,a,c.sourceRefs,c.desktop&&c.desktop.assets),repo=images.repo,refs=[],created=[],fontTracker={added:false};totalLimit(images.total,p.parts.font);c.records[KEY]=cat;await verifyCapture(c,a);target(type,scopeId);
    try{if(repo){await stageImages(repo,images.newImages,'theme-package-capture:'+p.id,a,refs,created);for(var aid of p.assetIds)await addRef(repo,aid,OWNER,p.id,a,refs);await releaseStaging(repo,refs,a);}if(p.parts.font&&p.parts.font.file)await retainFont(p.id,p.parts.font,c.font&&c.font.fontBinary,a,fontTracker);
      await verifyCapture(c,a);target(type,scopeId);transaction(a,[{key:KEY,next:JSON.stringify({v:2,packages:cat.data.packages.concat([p])})}],c.records);
    }catch(e){var fontOk=!fontTracker.added||await releaseFont(p.id,p.parts.font,a),imageOk=!repo||await rollbackImport(repo,refs,created,a);if(!fontOk||!imageOk)fail('作品保存未完成，部分临时素材引用未能安全清理');throw e;}
    events([]);return {ok:true,value:copy(p)};});}
  function apply(id,type,scopeId,parts,options,marketBuiltin){return exclusive(async function(a){var x=await preflight(id,type,scopeId,parts,a,options),pl=x.plan,t=x.target,newSlots=pl.newSlots,repo=x.repo,added=[],attempted=[],localJournal=[];if(marketBuiltin===true)marketPlan(pl,t);
    try{if(repo)for(var s of newSlots)await addRef(repo,s.id,LIVE,liveOwner(t,s.slot),a,added);assertRaw(pl.records,a);target(type,scopeId);await verifySteps(x.steps,'before',a);assertRaw(pl.records,a);
      // Independent real stores cannot share a single transaction. Each adapter
      // does its exact CAS in its own store; compensate successful steps in reverse.
      for(var step of x.steps){assertRaw(pl.records,a);attempted.push(step);await writeStep(step,a);}
      assertRaw(pl.records,a);target(type,scopeId);transaction(a,pl.changes,pl.records,localJournal);await verifySteps(x.steps,'after',a);assertRaw(expectedRecords(pl.records,pl.changes),a);
    }catch(e){var localOK=!localJournal.length||rollbackLocal(a,localJournal,pl.records),asyncOK=await rollbackSteps(attempted,a),refOK=true;if(repo&&added.length&&localOK)refOK=await undoRefs(repo,added,a);else if(added.length&&!localOK)refOK=false;releaseSteps(x.steps);if(!localOK||!asyncOK||!refOK)fail('应用未完成；部分配置被并发更改或无法安全恢复，保留外部新值与必要素材引用，请重新加载核对。'+(e&&e.message||''));throw e;}
    var notified=await notifySteps(x.steps,a);try{await verifySteps(x.steps,'after',a);assertRaw(expectedRecords(pl.records,pl.changes),a);}catch(e){releaseSteps(x.steps);fail('本次设置已提交，但随后检测到其他窗口更新；未强制覆盖外部新值，请重新加载核对。'+(e&&e.message||''));}releaseSteps(x.steps);var cleanup=notified?'':'已保存，部分页面需重新进入刷新';
    // Never remove asset bytes here; an unrelated active scope may use the same ID.
    var remove=pl.oldSlots.filter(function(o){return !newSlots.some(function(n){return n.slot===o.slot&&n.id===o.id;});});if(remove.length){try{repo=repo||media();for(var o of remove){assertAccount(a);if(pl.changes.some(function(row){return g.localStorage.getItem(row.key)!==row.next;}))fail('应用后其他窗口已更新样式');var r=await repo.removeRef(o.id,LIVE,liveOwner(t,o.slot));assertAccount(a);if(!r||!r.ok)cleanup='已应用，旧图片引用待清理';}}catch(_){cleanup='已应用，旧图片引用待清理';}}
    assertAccount(a);events(x.selected);return {ok:true,value:{id:x.package.id,selected:x.selected.slice(),scope:t,widgets:pl.widgets},warning:cleanup||undefined};});}
  function remove(id){return exclusive(async function(a){var cat=catalog(),p=lookup(cat,id),repo=p.assetIds.length?media():null,removed=[],fontRemoved=false,fontBinary=null;if(p.parts.font&&p.parts.font.file){fontBinary=adapterValue(await fontApi().readBinary(p.id,p.parts.font),'作品字体附件无法读取');assertAccount(a);}try{if(repo)removed=await removeRefs(repo,p.assetIds.map(function(aid){return {id:aid,type:OWNER,owner:p.id};}),a);if(fontBinary){var f=adapterValue(await fontApi().release(p.id,p.parts.font),'字体附件删除失败');assertAccount(a);if(!f.removed)fail('字体附件引用已变化，未删除作品');fontRemoved=true;}transaction(a,[{key:KEY,next:JSON.stringify({v:2,packages:cat.data.packages.filter(function(x){return x.id!==p.id;})})}],{[KEY]:cat});}
    catch(e){var imageOk=!repo||await restoreRefs(repo,removed,a),fontOk=true;if(fontRemoved){try{await retainFont(p.id,p.parts.font,fontBinary,a);}catch(_){fontOk=false;}}if(!imageOk||!fontOk)fail('作品未删除，但部分素材引用无法恢复，请重新加载账户');throw e;}
    events([]);return {ok:true,value:{id:p.id}};});}
  // Portable v2: only known typed package fields and bounded, self-contained image bytes.
  // File import is a deliberate new local draft, never a style application or remote fetch.
  function matchBytes(bytes,start,values){return values.every(function(n,i){return bytes[start+i]===n;});}
  function le32(b,i){return b[i]+b[i+1]*256+b[i+2]*65536+b[i+3]*16777216;}
  function be32(b,i){return b[i]*16777216+b[i+1]*65536+b[i+2]*256+b[i+3];}
  function ascii(b,i,n){return String.fromCharCode.apply(null,b.subarray(i,i+n));}
  function portableSize(w,h,max){max=max||1600;return Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=max&&h<=max;}
  var pngCrcTable;
  function pngChunkChecksums(bytes){
    if(!pngCrcTable){pngCrcTable=new Uint32Array(256);for(var k=0;k<256;k++){var c=k;for(var j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);pngCrcTable[k]=c;}}
    var i=8,n=bytes.length;while(i+12<=n){var len=be32(bytes,i),end=i+8+len;if(end>n-4)return false;var crc=0xffffffff;for(var pos=i+4;pos<end;pos++)crc=(crc>>>8)^pngCrcTable[(crc^bytes[pos])&255];if(((crc^0xffffffff)>>>0)!==be32(bytes,end))return false;i=end+4;}return i===n;
  }
  function jpegScanHeader(bytes){
    var i=2,n=bytes.length,quant=false,entropy=false;
    // Self-contained still JPEGs need their own quantization and entropy
    // tables. The browser may otherwise recover a bogus blank image.
    while(i+4<=n){if(bytes[i++]!==255)return false;while(i<n&&bytes[i]===255)i++;if(i>=n)return false;var m=bytes[i++];if(i+2>n)return false;var len=bytes[i]*256+bytes[i+1];if(len<2||len>n-i)return false;
      if(m===0xdb&&len>=67)quant=true;
      if((m===0xc4&&len>=20)||(m===0xcc&&len>=4))entropy=true;
      if(m===0xda)return quant&&entropy&&i+len<n-2&&(bytes[i+len]!==255||bytes[i+len+1]===0);
      i+=len;
    }return false;
  }
  function webpPixelPayload(bytes){
    for(var i=12;i+8<=bytes.length;){var len=le32(bytes,i+4),kind=ascii(bytes,i,4),o=i+8;if(len>bytes.length-o)return false;if(kind==='VP8L'||kind==='VP8 ')return len>(kind==='VP8L'?5:10);i=o+len+(len%2);}return false;
  }
  function validMagic(bytes,mime,max){var n=bytes.length,w=0,h=0,i,len,kind,saw=false;
    // The workbench uploads a resized static image. Portable files must not add
    // decompression bombs or animated background images that bypass that bound.
    if(mime==='image/png'){
      if(n<45||!matchBytes(bytes,0,[137,80,78,71,13,10,26,10])||be32(bytes,8)!==13||ascii(bytes,12,4)!=='IHDR')return false;
      w=be32(bytes,16);h=be32(bytes,20);if(!portableSize(w,h,max))return false;i=8;
      while(i+12<=n){len=be32(bytes,i);kind=ascii(bytes,i+4,4);if(len>n-i-12||['acTL','fcTL','fdAT'].includes(kind))return false;if(kind==='IDAT'&&len>0)saw=true;if(kind==='IEND')return len===0&&saw&&i+12===n?{width:w,height:h}:false;i+=len+12;}return false;
    }
    if(mime==='image/jpeg'){
      if(n<12||!matchBytes(bytes,0,[255,216,255])||!matchBytes(bytes,n-2,[255,217]))return false;i=2;
      while(i+4<=n){if(bytes[i++]!==255)return false;while(i<n&&bytes[i]===255)i++;if(i>=n)return false;var marker=bytes[i++];if(marker===0xda)return portableSize(w,h,max)?{width:w,height:h}:false;if(marker===0xd9||marker===0x00||i+2>n)return false;len=bytes[i]*256+bytes[i+1];if(len<2||len>n-i)return false;
        if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)){if(len<8)return false;h=bytes[i+3]*256+bytes[i+4];w=bytes[i+5]*256+bytes[i+6];if(!portableSize(w,h,max))return false;}i+=len;}return false;
    }
    if(mime==='image/webp'){
      if(n<20||ascii(bytes,0,4)!=='RIFF'||ascii(bytes,8,4)!=='WEBP'||le32(bytes,4)+8!==n)return false;i=12;
      while(i+8<=n){kind=ascii(bytes,i,4);len=le32(bytes,i+4);var o=i+8;if(len>n-o||['ANIM','ANMF'].includes(kind))return false;
        if(kind==='VP8X'){if(len!==10||bytes[o]&2)return false;w=1+bytes[o+4]+bytes[o+5]*256+bytes[o+6]*65536;h=1+bytes[o+7]+bytes[o+8]*256+bytes[o+9]*65536;if(!portableSize(w,h,max))return false;}
        else if(kind==='VP8 '){if(len<10||!matchBytes(bytes,o+3,[0x9d,0x01,0x2a]))return false;var vw=(bytes[o+6]+bytes[o+7]*256)&16383,vh=(bytes[o+8]+bytes[o+9]*256)&16383;if(!portableSize(vw,vh,max)||(w&&w!==vw)||(h&&h!==vh))return false;w=vw;h=vh;saw=true;}
        else if(kind==='VP8L'){if(len<5||bytes[o]!==0x2f)return false;var lw=1+bytes[o+1]+((bytes[o+2]&63)<<8),lh=1+(bytes[o+2]>>6)+(bytes[o+3]<<2)+((bytes[o+4]&15)<<10);if(!portableSize(lw,lh,max)||(w&&w!==lw)||(h&&h!==lh))return false;w=lw;h=lh;saw=true;}
        i=o+len+(len%2);if(i>n)return false;}return i===n&&saw&&portableSize(w,h,max)?{width:w,height:h}:false;
    }return false;}
  function toBase64(bytes){if(typeof g.btoa!=='function')fail('文件编码不可用');var parts=[];for(var i=0;i<bytes.length;i+=16384)parts.push(String.fromCharCode.apply(null,bytes.subarray(i,i+16384)));return g.btoa(parts.join(''));}
  function fromBase64(str,size){if(typeof str!=='string'||str.length!==4*Math.ceil(size/3)||!/^[A-Za-z0-9+/]+={0,2}$/.test(str)||typeof g.atob!=='function')fail('图片编码格式无效');var decoded=g.atob(str);if(decoded.length!==size)fail('图片字节长度不符');var bin=new Uint8Array(size);for(var i=0;i<size;i++)bin[i]=decoded.charCodeAt(i);if(toBase64(bin)!==str)fail('图片编码不是规范 Base64');return bin;}
  // Strict portable shape: dictionaries cannot carry hidden metadata or omitted card fields.
  function portableManifest(v){var p=manifest(v);if(v.parts.cards){var api=requireApi('MaoMessageCardStyle',CARD);Object.keys(v.parts.cards).forEach(function(k){if(!keys(v.parts.cards[k],Object.keys(api.types[k].fields))||Object.keys(v.parts.cards[k]).length!==Object.keys(api.types[k].fields).length)fail('消息卡片文件字段不完整');});}return p;}
  function exportFile(id){return exclusive(async function(a){var cat=catalog(),p=portableManifest(lookup(cat,id)),assets=[],total=0,fontBinary=null;if(p.assetIds.length>MAX_IMAGES)fail('作品最多携带 '+MAX_IMAGES+' 张图片');
    if(p.assetIds.length){var repo=media();if(!await checkOwned(repo,OWNER,p.id,p.assetIds,a))fail('作品图片引用不存在');for(var aid of p.assetIds){var image=await checkImage(repo,aid,a);total+=image.bytes.length;totalLimit(total,p.parts.font);await verifyDecodedImage(image.bytes,image.mime,maxSide(p.parts,aid),a,image.blob,decorationOnly(p.parts,aid),staticSlice(p.parts,aid));assets.push({id:aid,mime:image.mime,size:image.bytes.length,base64:toBase64(image.bytes)});}}
    totalLimit(total,p.parts.font);if(p.parts.font&&p.parts.font.file){fontBinary=adapterValue(await fontApi().readBinary(p.id,p.parts.font),'作品字体附件无法读取');assertAccount(a);}
    assertRaw({[KEY]:cat},a);var payload={format:FORMAT,v:2,manifest:p,assets:assets};if(fontBinary)payload.fontBinary=fontBinary;var json=JSON.stringify(payload),blob=new g.Blob([json],{type:'application/json'});if(blob.size>MAX_FILE_BYTES)fail('作品文件超过 18 MiB');return {ok:true,value:{blob:blob,filename:'mao-theme-'+p.id+'.json',size:blob.size,assetCount:assets.length,hasFontFile:!!fontBinary}};});}
  function fileObject(file){if(!file||typeof file.size!=='number'||!Number.isSafeInteger(file.size)||file.size<=0||file.size>MAX_FILE_BYTES||typeof file.arrayBuffer!=='function'&&typeof g.FileReader!=='function')fail('请选择 18 MiB 以内的主题 JSON 文件');if(file.name&&!/\.json$/i.test(file.name))fail('主题文件必须为 JSON 格式');if(file.type&&!['application/json','text/json','text/plain','application/octet-stream'].includes(file.type))fail('主题文件类型无效');}
  async function parseFile(file,a){fileObject(file);var bytes=await blobBytes(file);assertAccount(a);if(bytes.length!==file.size||bytes.length>MAX_FILE_BYTES)fail('主题文件长度不符');if(!g.TextDecoder)fail('文件文本解码不可用');var v;try{v=JSON.parse(new g.TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch(_){fail('主题文件不是有效的 UTF-8 JSON');}
    if(!keys(v,['format','v','manifest','assets','fontBinary'])||v.format!==FORMAT||v.v!==2||!Array.isArray(v.assets)||v.assets.length>MAX_IMAGES)fail('不支持的主题文件格式');var p=portableManifest(v.manifest);if(v.assets.length!==p.assetIds.length)fail('主题文件素材数量不符');var seen=new Set(),total=0,images=[];
    // All input bytes, sizes, hashes and exact declared IDs are validated BEFORE any write.
    for(var asset of v.assets){if(!keys(asset,['id','mime','size','base64'])||!validAsset(asset.id)||!p.assetIds.includes(asset.id)||seen.has(asset.id)||!/^image\/(png|jpeg|webp|gif)$/.test(asset.mime)||!Number.isSafeInteger(asset.size)||asset.size<=0||asset.size>MAX_IMAGE_BYTES)fail('主题素材声明无效');total+=asset.size;totalLimit(total,p.parts.font);var b=fromBase64(asset.base64,asset.size);if(!(decorationOnly(p.parts,asset.id)?g.MaoMessageCardStyle?.decorationInfo(b,asset.mime):validMagic(b,asset.mime,maxSide(p.parts,asset.id)))||await hashBytes(b,a)!==asset.id)fail('主题素材内容、MIME 或图片编号不符');await verifyDecodedImage(b,asset.mime,maxSide(p.parts,asset.id),a,undefined,decorationOnly(p.parts,asset.id),staticSlice(p.parts,asset.id));seen.add(asset.id);images.push({id:asset.id,mime:asset.mime,bytes:b});}
    if(p.assetIds.some(function(id){return !seen.has(id);}))fail('主题文件缺少必要图片');totalLimit(total,p.parts.font);var fontBinary=null;if(p.parts.font&&p.parts.font.file){if(!OWN.call(v,'fontBinary'))fail('主题文件缺少字体附件');var fb=adapterValue(await fontApi().validateBinary(p.parts.font,v.fontBinary),'字体附件校验失败');assertAccount(a);if(!fb.fontBinary)fail('主题文件缺少字体附件');fontBinary=fb.fontBinary;}else if(OWN.call(v,'fontBinary'))fail('主题文件不应携带未选字体附件');return {package:p,images:images,fontBinary:fontBinary};}
  async function precheckImport(repo,images,a){for(var img of images){assertAccount(a);var r=await repo.getAsset(img.id);assertAccount(a);if(r&&r.ok){var old=await checkImage(repo,img.id,a);if(old.mime!==img.mime||old.bytes.length!==img.bytes.length||old.bytes.some(function(n,i){return n!==img.bytes[i];}))fail('本账户已有同编号但内容不同的图片，未覆盖');}
      else if(!r||!r.error||r.error.code!=='NOT_FOUND')fail('无法确认当前账户图片仓的已有内容，未导入');}}
  async function rollbackImport(repo,refs,created,a){var ok=await undoRefs(repo,refs,a);for(var id of created){try{assertAccount(a);var r=await repo.removeAsset(id);assertAccount(a);if(!r||!r.ok){if(!(r&&r.meta&&r.meta.refCount>0))ok=false;}}catch(_){ok=false;}}return ok;}
  function importFile(file){return exclusive(async function(a){var cat=catalog();if(cat.packages.length>=MAX)fail('作品库最多保存 '+MAX+' 份作品');var data=await parseFile(file,a);assertRaw({[KEY]:cat},a);var id=genId();if(cat.packages.some(function(p){return p.id===id;}))fail('作品编号冲突，请重试');
    var p=portableManifest({id:id,name:data.package.name,createdAt:Date.now(),parts:data.package.parts,assetIds:data.package.assetIds}),repo=data.images.length?media():null,refs=[],created=[],fontTracker={added:false};if(repo)await precheckImport(repo,data.images,a);assertRaw({[KEY]:cat},a);
    try{if(repo){await stageImages(repo,data.images,'theme-package-import:'+id,a,refs,created);for(var aid of p.assetIds)await addRef(repo,aid,OWNER,p.id,a,refs);await releaseStaging(repo,refs,a);}if(p.parts.font&&p.parts.font.file)await retainFont(p.id,p.parts.font,data.fontBinary,a,fontTracker);
      transaction(a,[{key:KEY,next:JSON.stringify({v:2,packages:cat.data.packages.concat([p])})}],{[KEY]:cat});}
    catch(e){var fontOk=!fontTracker.added||await releaseFont(p.id,p.parts.font,a),imageOk=!repo||await rollbackImport(repo,refs,created,a);if(!fontOk||!imageOk)fail('文件未导入，但部分临时素材引用未能安全清理，请重新加载账户');throw e;}
    events([]);return {ok:true,value:copy(p)};});}
  g.MaoThemePackage=Object.freeze({KEY:KEY,PARTS:Object.freeze(PARTS.slice()),capabilities:capabilities,summary:summary,list:list,available:available,widgetCandidates:widgetCandidates,iconCandidates:iconCandidates,save:save,validate:validate,apply:apply,remove:remove,exportFile:exportFile,importFile:importFile,applyMarketBuiltin:applyMarketBuiltin,stopMarketBuiltin:stopMarketBuiltin,restoreAllBubbles:restoreAllBubbles,switchMarketBubble:switchMarketBubble});
})(typeof window==='undefined'?globalThis:window);
