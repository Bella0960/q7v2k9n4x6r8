/* R21 message component styles. Presentation only; never edits messages or business state.
 * Read one account-scoped record, set one surface of CSS variables on explicit change.
 * No message scans, polling, network requests, or animation. */
(function(g){
'use strict';
if(g.MaoMessageCardStyle)return;
var KEY='maomao_theme_message_cards_v1',OWN=Object.prototype.hasOwnProperty;
var common={
 background:['color','#F7F7F7','背景颜色'], opacity:['number',100,10,100,'背景浓度'],
 color:['color','#333333','正文颜色'], fontSize:['number',13,9,24,'正文字号'],
 width:['number',176,100,300,'组件宽度'], radius:['number',0,0,36,'圆角'],
 borderColor:['color','#D0D0D0','边线颜色'], borderWidth:['number',1,0,5,'边线粗细'],
 padding:['number',9,2,22,'内边距'],
 borderStyle:['choice','solid',['solid','dashed','dotted','double'],'线条样式']
};
function specs(base,extra){var out={};Object.keys(common).forEach(function(k){out[k]=common[k].slice();if(OWN.call(base,k))out[k][1]=base[k];});return Object.assign(out,extra||{});}
var transaction={titleColor:['color','#886060','标题颜色'],amountColor:['color','#333333','金额颜色'],statusColor:['color','#666666','状态颜色'],amountSize:['number',20,12,32,'金额字号']};
var types={
 redpacket:{label:'红包',selector:'.packet:not(.transfer)',fields:specs({width:160,fontSize:11,padding:9},transaction)},
 transfer:{label:'转账',selector:'.packet.transfer',fields:specs({width:160,fontSize:11,padding:9},transaction)},
 gift:{label:'礼物',selector:'.ticket.gift-ticket',fields:specs({width:176}, {titleColor:['color','#777777','标题颜色'],statusColor:['color','#666666','状态颜色']})},
 family:{label:'亲属卡',selector:'.ticket.family',fields:specs({width:176},{titleColor:['color','#777777','标题颜色'],statusColor:['color','#666666','状态颜色']})},
 voice:{label:'语音',selector:'.voice-note',fields:specs({width:140,fontSize:10,padding:5}, {transcriptColor:['color','#555555','转写正文颜色'],transcriptSize:['number',12,9,24,'转写字号']})},
 heart:{label:'心声',selector:'.inner-voice',fields:specs({width:180,fontSize:13,padding:6}, {entryColor:['color','#777777','心声入口颜色'],entrySize:['number',10,8,24,'入口字号']})},
 image:{label:'图片',selector:'.paperpic',fields:{width:['number',180,80,280,'图片宽度'],radius:['number',0,0,36,'图片圆角'],opacity:['number',100,10,100,'图片浓度'],borderColor:['color','#D0D0D0','相纸边线'],borderWidth:['number',1,0,5,'边线粗细'],background:['color','#FFFFFF','相纸颜色'],padding:['number',4,0,16,'相纸留白']}},
 sticker:{label:'表情包',selector:'.sticker-image',fields:{width:['number',100,30,180,'表情宽度'],radius:['number',0,0,36,'圆角'],opacity:['number',100,10,100,'图片浓度']}},
 file:{label:'文件',selector:'.ticket.file-ticket',fields:specs({width:176}, {titleColor:['color','#777777','标题颜色'],statusColor:['color','#666666','状态颜色']})},
 music:{label:'音乐 / 一起听',selector:'.ticket.music-ticket',fields:specs({width:176}, {titleColor:['color','#777777','标题颜色'],statusColor:['color','#666666','状态颜色']})},
 location:{label:'位置',selector:'.location-slip',fields:specs({width:176})},
 anniversary:{label:'纪念日',selector:'.anniversary',fields:specs({width:176})},
 narration:{label:'旁白',selector:'.narration',fields:specs({width:240,background:'#F7F7F7',borderWidth:0,padding:5})},
 poll:{label:'群投票',selector:'.interaction-paper.mao-card-poll',fields:specs({width:240})},
 chain:{label:'群接龙',selector:'.interaction-paper.mao-card-chain',fields:specs({width:240})},
 card:{label:'联系人名片',selector:'.b2-slip.mao-card-card',fields:specs({width:210})},
 todo:{label:'待办事项',selector:'.b2-slip.mao-card-todo',fields:specs({width:210})},
 momentShare:{label:'朋友圈分享',selector:'.b2-slip.mao-card-momentShare',fields:specs({width:210})},
 gameResult:{label:'游戏记录',selector:'.b2-slip.mao-card-gameResult',fields:specs({width:210})}
};
Object.keys(types).forEach(function(k){if(k!=='image'&&k!=='sticker'){Object.assign(types[k].fields,{image:['asset','','背景图片'],imageOpacity:['number',80,10,100,'背景图浓度'],imageX:['number',50,0,100,'背景图横向位置'],imageY:['number',50,0,100,'背景图纵向位置']});}});
function validType(type){return typeof type==='string'&&OWN.call(types,type);}
function scope(type,id){if(type==='global')return {type:'global',id:''};if(!['role','group'].includes(type)||typeof id!=='string'||id!==id.trim()||!id||id.length>256||['__proto__','constructor','prototype','global'].includes(id))return null;return {type:type,id:id};}
function ready(){var s=g.__MAO_ACCOUNT_SCOPE__;return !!(s&&s.ready===true&&typeof s.accountId==='string'&&s.accountId);}
function defaults(kind){var out={};if(validType(kind))Object.keys(types[kind].fields).forEach(function(k){out[k]=types[kind].fields[k][1];});return out;}
function clean(kind,values){if(!validType(kind)||!values||typeof values!=='object'||Array.isArray(values))return null;var out=defaults(kind),schema=types[kind].fields;
 for(var k of Object.keys(values)){if(!OWN.call(schema,k))return null;var f=schema[k],v=values[k];
  if(f[0]==='color'){if(typeof v!=='string'||!/^#[0-9a-f]{6}$/i.test(v))return null;v=v.toUpperCase();}
  else if(f[0]==='number'){if(typeof v!=='number'||!Number.isFinite(v)||v<f[2]||v>f[3])return null;v=Math.round(v*100)/100;}
  else if(f[0]==='choice'){if(!f[2].includes(v))return null;}else if(f[0]==='asset'){if(typeof v!=='string'||(v!==''&&!/^as_[A-Z2-7]{32}$/.test(v)))return null;}else return null;
  out[k]=v;
 }return out;}
function read(){if(!ready())return null;try{var str=g.localStorage.getItem(KEY);if(str===null)return {v:1,entries:[]};var r=JSON.parse(str);if(!r||r.v!==1||!Array.isArray(r.entries)||r.entries.length>512)return null;var rows=[],seen=new Set();
 for(var x of r.entries){if(!x||!validType(x.kind)||typeof x.enabled!=='boolean')return null;var t=scope(x.type,x.id),v=clean(x.kind,x.values);if(!t||!v||t.id!==x.id)return null;var key=JSON.stringify([x.kind,t.type,t.id]);if(seen.has(key))return null;seen.add(key);rows.push({kind:x.kind,type:t.type,id:t.id,enabled:x.enabled,values:v});}return {v:1,entries:rows};}catch(_){return null;}}
function entry(kind,type,id){var t=scope(type,id),data=read();if(!t||!data||!validType(kind))return null;return data.entries.find(function(r){return r.kind===kind&&r.type===t.type&&r.id===t.id;})||null;}
function resolve(kind,type,id){var own=entry(kind,type,id);if(own)return own.enabled?own.values:null;var base=entry(kind,'global','');return base&&base.enabled?base.values:null;}
function save(kind,type,id,vals,enabled){var t=scope(type,id),v=clean(kind,vals),data=read();if(!t||!v||!data||typeof enabled!=='boolean')return false;
 var rows=data.entries.filter(function(r){return !(r.kind===kind&&r.type===t.type&&r.id===t.id);});if(rows.length>=512)return false;rows.push({kind:kind,type:t.type,id:t.id,enabled:enabled,values:v});return persist(rows);}
function inherit(kind,type,id){var t=scope(type,id),data=read();if(!t||!data||!validType(kind)||t.type==='global')return false;return persist(data.entries.filter(function(r){return !(r.kind===kind&&r.type===t.type&&r.id===t.id);}));}
function persist(rows){if(!ready())return false;try{var raw=JSON.stringify({v:1,entries:rows});g.localStorage.setItem(KEY,raw);if(g.localStorage.getItem(KEY)!==raw)return false;g.dispatchEvent(new CustomEvent('mao:message-card-style-change'));return true;}catch(_){return false;}}
function savedLegacy(kind,type,id){var v={};if(!ready()||!validType(kind)||!['redpacket','transfer','image'].includes(kind))return v;
 try{var common=JSON.parse(g.localStorage.getItem('beauty_chat_global_v1')||'null');if(common&&common.vars)Object.assign(v,common.vars);if(type==='role'){var local=JSON.parse(g.localStorage.getItem('beauty_chat_'+id)||'null');if(local&&local.vars)Object.assign(v,local.vars);}}catch(_){}return v;}
function hasSaved(kind,type,id){var v=savedLegacy(kind,type,id),prefix=kind==='redpacket'?'redPacket':kind==='transfer'?'transfer':kind==='image'?'imageBubble':'';return !!prefix&&Object.keys(v).some(function(k){return k.indexOf(prefix)===0&&v[k]!==null&&v[k]!=='';});}
function legacy(kind,type,id){if(!ready()||!validType(kind)||!['redpacket','transfer','image'].includes(kind))return defaults(kind);var out=defaults(kind),v=savedLegacy(kind,type,id);
 var mapping=kind==='redpacket'?{redPacketBg:'background',redPacketBgOpacity:'opacity',redPacketTextColor:'color',redPacketFontSize:'fontSize',redPacketBorderColor:'borderColor',redPacketBorderWidth:'borderWidth',redPacketRadius:'radius',redPacketTitleColor:'titleColor',redPacketAmountColor:'amountColor'}:kind==='transfer'?{transferBg:'background',transferBorderColor:'borderColor',transferBorderWidth:'borderWidth',transferTextColor:'color'}:{imageBubbleOpacity:'opacity',imageBubbleRadius:'radius'};
 Object.keys(mapping).forEach(function(k){if(!OWN.call(v,k))return;var x={};x[mapping[k]]=v[k];var c=clean(kind,x);if(c)out[mapping[k]]=c[mapping[k]];});return out;}
var cssNames={background:'background',opacity:'opacity',color:'color',fontSize:'font-size',width:'width',radius:'radius',borderColor:'border-color',borderWidth:'border-width',padding:'padding',borderStyle:'border-style',titleColor:'title-color',amountColor:'amount-color',statusColor:'status-color',amountSize:'amount-size',transcriptColor:'transcript-color',transcriptSize:'transcript-size',entryColor:'entry-color',entrySize:'entry-size',imageOpacity:'image-opacity',imageX:'image-x',imageY:'image-y'};
function rgba(hex,opacity){return 'rgba('+[1,3,5].map(function(i){return parseInt(hex.slice(i,i+2),16);}).join(', ')+', '+opacity/100+')';}
function criticalColor(hex,bg,alpha){function rgb(h){return [1,3,5].map(function(i){return parseInt(h.slice(i,i+2),16)/255;});}function lum(a){return a.reduce(function(sum,v,i){return sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4));},0);}var b=lum(rgb(bg).map(function(v){return v*alpha+(1-alpha)*.97;})),c=lum(rgb(hex));function ratio(a,z){return (Math.max(a,z)+.05)/(Math.min(a,z)+.05);}return ratio(b,c)>=4.5?hex:ratio(b,0)>ratio(b,1)?'#111111':'#FFFFFF';}
function variables(kind,values){var cleanValues=clean(kind,values);if(!cleanValues)return {};var out={};['statusColor','amountColor'].forEach(function(k){if(cleanValues[k]&&cleanValues.background)cleanValues[k]=criticalColor(cleanValues[k],cleanValues.background,cleanValues.image?1:(cleanValues.opacity||100)/100);});Object.keys(cleanValues).forEach(function(k){var f=types[kind].fields[k],v=cleanValues[k];if(f[0]==='asset')return;if(k==='background')v=rgba(v,cleanValues.opacity||100);else if(k==='opacity'||k==='imageOpacity')v=String(v/100);else if(k==='imageX'||k==='imageY')v=v+'%';else if(f[0]==='number')v=v+'px';out['--mao-card-'+kind+'-'+cssNames[k]]=String(v);});if(cleanValues.background){out['--mao-card-'+kind+'-solid-background']=cleanValues.background;if(cleanValues.imageOpacity!=null)out['--mao-card-'+kind+'-image-veil']=rgba(cleanValues.background,100-cleanValues.imageOpacity);}return out;}
// Only look at the actual visible portion of the loaded stream when an opted-in
// user has chosen a card image. No full-message scans or permanent polling.
var doc=g.document,scriptUrl=doc&&doc.currentScript&&doc.currentScript.src?new URL(doc.currentScript.src,g.location.href):null,assetLoader=null;
function lazyScript(name){return new Promise(function(ok,fail){if(!scriptUrl){fail(new Error('Asset script unavailable'));return;}var e=doc.createElement('script'),u=new URL(name,scriptUrl);var rev=scriptUrl.searchParams.get('mao_rev');if(rev)u.searchParams.set('mao_rev',rev);e.src=u.href;e.onload=ok;e.onerror=function(){e.remove();fail(new Error('Asset load failed'));};doc.head.append(e);});}
function ensureAssets(){if(g.MAOMAOThemeStudioAssets)return Promise.resolve(g.MAOMAOThemeStudioAssets);
 if(!assetLoader)assetLoader=(g.PhoneStorage?Promise.resolve():lazyScript('phone/phone_storage.js')).then(function(){return g.PhoneStorage&&g.PhoneStorage.MediaRepository?null:lazyScript('phone/storage/media-repository.js');}).then(function(){return g.MAOMAOThemeStudioAssets?null:lazyScript('theme-studio-assets.js');}).then(function(){return g.MAOMAOThemeStudioAssets||null;}).catch(function(){assetLoader=null;return null;});return assetLoader;}
var imageRoot=null,imageInputs={},imageLeases=new Map(),assetRAF=0,routeNode=null,streamNode=null,routeObserver=null,streamObserver=null,overlayObserver=null,away=false,imageListeners=false,imageSignature='';
function imageAttr(){if(!imageRoot)return;var kinds=[];imageLeases.forEach(function(v,k){if(v.asset)kinds.push(k);});if(kinds.length)imageRoot.setAttribute('data-mao-card-images',kinds.join(' '));else imageRoot.removeAttribute('data-mao-card-images');}
function releaseImage(kind){var item=imageLeases.get(kind);if(item&&item.asset)item.asset.revoke();imageLeases.delete(kind);if(imageRoot)imageRoot.style.removeProperty('--mao-card-'+kind+'-image-url');}
function clearImages(){if(assetRAF){g.cancelAnimationFrame(assetRAF);assetRAF=0;}Array.from(imageLeases.keys()).forEach(releaseImage);imageAttr();}
function detachStream(){if(streamObserver)streamObserver.disconnect();streamObserver=null;if(streamNode)streamNode.removeEventListener('scroll',queueImages);streamNode=null;}
function detachRoutes(){detachStream();if(routeObserver)routeObserver.disconnect();if(overlayObserver)overlayObserver.disconnect();overlayObserver=null;routeObserver=null;routeNode=null;}
function visibleRoute(){return !!(imageRoot&&doc&&!doc.hidden&&!away&&ready()&&routeNode&&routeNode.classList.contains('active')&&routeNode.getAttribute('aria-hidden')!=='true');}
function queueImages(){if(!visibleRoute()||assetRAF)return;assetRAF=g.requestAnimationFrame(function(){assetRAF=0;syncVisibleImages();});}
function syncRoute(){if(!Object.keys(imageInputs).length||!doc||!ready()||away||doc.hidden){detachRoutes();clearImages();return;}
 var node=doc.getElementById('p-chat');if(routeNode!==node){detachRoutes();routeNode=node;if(node&&typeof g.MutationObserver==='function'){routeObserver=new g.MutationObserver(syncRoute);routeObserver.observe(node,{attributes:true,attributeFilter:['class','aria-hidden']});}}
 if(!visibleRoute()){detachStream();if(overlayObserver)overlayObserver.disconnect();overlayObserver=null;clearImages();return;}
 if(imageInputs.heart&&!overlayObserver&&typeof g.MutationObserver==='function'){var overlay=doc.getElementById('overlay'),content=doc.getElementById('overlayContent');if(overlay&&content){overlayObserver=new g.MutationObserver(queueImages);overlayObserver.observe(overlay,{attributes:true,attributeFilter:['class','aria-hidden']});overlayObserver.observe(content,{childList:true});}}
 var stream=doc.getElementById('chatStream');if(streamNode!==stream){detachStream();streamNode=stream;if(stream){stream.addEventListener('scroll',queueImages,{passive:true});if(typeof g.MutationObserver==='function'){streamObserver=new g.MutationObserver(queueImages);streamObserver.observe(stream,{childList:true});}}}
 queueImages();}
function attachImages(){if(imageListeners||!doc)return;imageListeners=true;doc.addEventListener('visibilitychange',function(){if(doc.hidden){detachRoutes();clearImages();}else syncRoute();});g.addEventListener('pagehide',function(){away=true;detachRoutes();clearImages();});g.addEventListener('pageshow',function(){away=false;syncRoute();});g.addEventListener('resize',queueImages,{passive:true});}
function syncVisibleImages(){if(!visibleRoute()||!streamNode){clearImages();return;}var rect=streamNode.getBoundingClientRect(),rows=streamNode.children,kinds=Object.keys(imageInputs),seen=new Set();if(rect.height>0&&rect.width>0&&kinds.length){
 // Binary search the ordered chat rows, then inspect only rows intersecting the viewport.
 var lo=0,hi=rows.length;while(lo<hi){var mid=(lo+hi)>>1;if(rows[mid].getBoundingClientRect().bottom<=rect.top)lo=mid+1;else hi=mid;}
 for(var i=lo;i<rows.length;i++){var row=rows[i],box=row.getBoundingClientRect();if(box.top>=rect.bottom)break;if(box.height<=0)continue;kinds.forEach(function(k){if(seen.has(k))return;var el=row.querySelector(types[k].selector);if(el){var e=el.getBoundingClientRect();if(e.bottom>rect.top&&e.top<rect.bottom)seen.add(k);}});}
 }
 if(imageInputs.heart&&doc.querySelector('#overlay.active #specialVoice'))seen.add('heart');
 Array.from(imageLeases.keys()).forEach(function(k){if(!seen.has(k))releaseImage(k);});
 seen.forEach(function(k){var id=imageInputs[k];if(imageLeases.has(k))return;var account=g.__MAO_ACCOUNT_SCOPE__.accountId,item={id:id,asset:null};imageLeases.set(k,item);
  ensureAssets().then(function(a){return a&&imageLeases.get(k)===item?a.resolve(id):null;}).then(function(asset){if(!asset)return;if(imageLeases.get(k)!==item||!visibleRoute()||g.__MAO_ACCOUNT_SCOPE__.accountId!==account){asset.revoke();return;}item.asset=asset;imageRoot.style.setProperty('--mao-card-'+k+'-image-url','url("'+asset.url.replace(/["\\]/g,'')+'")');imageAttr();}).catch(function(){});
 });imageAttr();}
function setImageInputs(root,next,t){var sig=JSON.stringify([ready()&&g.__MAO_ACCOUNT_SCOPE__.accountId,t,next]);if(imageRoot===root&&sig===imageSignature)return;imageSignature=sig;imageRoot=root;imageInputs=next;detachRoutes();clearImages();if(Object.keys(next).length){attachImages();syncRoute();}else detachRoutes();}
var lastKeys=[],last='';
function paint(root,active){if(!root||!root.style)return;var data=read(),t=active&&scope(active.type,String(active.id)),sig=JSON.stringify([ready()&&g.__MAO_ACCOUNT_SCOPE__.accountId,t,data]);if(sig===last)return;last=sig;
 var vars={},enabled=[],nextImages={};
 if(t&&data){var globalRows={},ownRows={};data.entries.forEach(function(r){if(r.type==='global')globalRows[r.kind]=r;else if(r.type===t.type&&r.id===t.id)ownRows[r.kind]=r;});Object.keys(types).forEach(function(kind){var r=ownRows[kind]||globalRows[kind];if(r&&r.enabled){enabled.push(kind);Object.assign(vars,variables(kind,r.values));if(r.values.image)nextImages[kind]=r.values.image;}});}
 lastKeys.forEach(function(k){if(!OWN.call(vars,k))root.style.removeProperty(k);});Object.keys(vars).forEach(function(k){root.style.setProperty(k,vars[k]);});lastKeys=Object.keys(vars);
 if(enabled.length)root.setAttribute('data-mao-card-custom',enabled.join(' '));else root.removeAttribute('data-mao-card-custom');setImageInputs(root,nextImages,t);}
g.MaoMessageCardStyle=Object.freeze({KEY:KEY,types:types,defaults:defaults,clean:clean,entry:entry,resolve:resolve,save:save,inherit:inherit,legacy:legacy,hasSaved:hasSaved,variables:variables,paint:paint,ensureAssets:ensureAssets});
})(window);
