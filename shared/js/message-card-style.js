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
// These four independently scoped decorations use the same typed, portable
// message-component record. They do not modify an avatar or a message.
var decorations={myAvatarFrame:'我的头像框',partnerAvatarFrame:'对方头像框',myBubbleMotion:'我的动态气泡',partnerBubbleMotion:'对方动态气泡'};
function decoration(kind){return OWN.call(decorations,kind);}
Object.keys(decorations).forEach(function(k){
 var frame=k.endsWith('Frame'),mine=k.startsWith('my');
 types[k]={label:decorations[k],selector:'.msg.'+(mine?'me':'them')+' > '+(frame?'.chat-avatar-mini':'.msg-body[data-mao-text-bubble]'),fields:{
  image:['asset','','装饰图片'],imageOpacity:['number',frame?100:30,0,100,'装饰浓度'],imageScale:['number',100,60,frame?180:125,'缩放比例'],
  imageX:['number',0,-25,25,'横向偏移'],imageY:['number',0,-25,25,'纵向偏移']
 }};
 if(frame)Object.assign(types[k].fields,{avatarShape:['choice','original',['original','circle','square','rounded'],'头像形状'],avatarScale:['number',100,60,150,'头像本体缩放'],holeMode:['choice','none',['none','circle','square'],'透明中心'],holeSize:['number',72,20,90,'透明孔大小'],frameColor:['color','#FFFFFF','描边颜色'],frameWidth:['number',0,0,5,'描边粗细']});
});
// Independent local-asset layers. Each slot is a normal scoped typed component,
// so old records remain valid and package/backup paths preserve exact binaries.
var layerSlots=[];
['my','partner'].forEach(function(side){
 ['Bubble','Voice'].forEach(function(surface){
  var label=(side==='my'?'我的':'对方')+(surface==='Voice'?'语音':'文字气泡');
  var selector='.msg.'+(side==='my'?'me':'them')+' > '+(surface==='Voice'?'.voice-note':'.msg-body[data-mao-text-bubble]');
  for(var i=1;i<=2;i++){
   var k=side+surface+'Sticker'+i;decorations[k]=label+'贴纸 '+i;layerSlots.push(k);
   types[k]={label:decorations[k],selector:selector,fields:{
    image:['asset','','本地贴纸'],imageOpacity:['number',100,0,100,'贴纸浓度'],
    anchor:['choice',side==='my'?'top-left':'bottom-right',['top-left','top-right','bottom-left','bottom-right','top-center','bottom-center'],'固定锚点'],
    sizePx:['number',28,8,72,'固定大小'],offsetX:['number',0,-28,28,'水平偏移'],offsetY:['number',0,-28,28,'垂直偏移']
   }};
  }
  var edge=side+surface+'Slice';decorations[edge]=label+'九宫格边框';layerSlots.push(edge);
  types[edge]={label:decorations[edge],selector:selector,fields:{
   image:['asset','','九宫格原图'],imageOpacity:['number',100,0,100,'边框浓度'],
   slicePct:['number',25,10,45,'原图四边切片 %'],edgePx:['number',14,4,32,'固定边角宽度'],outsidePx:['number',0,0,16,'边框向外延伸'],
   fillMode:['choice','outline',['outline','fill'],'中心图案'],
   baseMode:['choice','original',['original','fitted'],'气泡底色填充方式'],
   baseColor:['color','#F7F7F7','完整填底颜色'],baseOpacity:['number',100,0,100,'完整填底浓度'],
   baseRadius:['number',12,0,36,'完整填底圆角']
  }};
 });
});
function isLayer(kind){return layerSlots.includes(kind);}
function isSlice(kind){return isLayer(kind)&&kind.endsWith('Slice');}
function visibleDecoration(kind,v){return !!(v?.image&&(v.imageOpacity>0||isSlice(kind)&&v.baseMode==='fitted'&&v.baseOpacity>0));}
function relatedLayers(kind){if(!isLayer(kind))return [];var base=kind.replace(/(?:Sticker[12]|Slice)$/,'');return layerSlots.filter(function(k){return k.startsWith(base);});}
// Only trusted numeric/enum fields become CSS. The caller creates a blob URL
// from the validated account-owned asset, never an author-supplied URL.
function createLayer(kind,values,url){var v=clean(kind,values);if(!v||!isLayer(kind)||typeof url!=='string'||!/^blob:[^"'\\<>\s]+$/.test(url)||!doc)return null;
 var slice=isSlice(kind),node=doc.createElement(slice?'span':'img');node.className='mao-chat-decoration '+(slice?'mao-slice-frame':'mao-bubble-sticker');node.dataset.maoLayerKind=kind;node.setAttribute('aria-hidden','true');node.style.opacity=String(v.imageOpacity/100);
 if(slice){node.style.setProperty('--mao-layer-edge',v.edgePx+'px');node.style.setProperty('--mao-layer-outside',v.outsidePx+'px');node.style.setProperty('--mao-layer-slice',v.slicePct+'%'+(v.fillMode==='fill'?' fill':''));node.style.borderImageSource='url("'+url+'")';node.dataset.sliceFill=v.fillMode;
  // Fill the backing on the same geometric span as border-image, rather than
  // duplicating a semi-transparent color over the mismatched host. The image
  // center option stays independent (transparent pixels are never invented).
  node.dataset.sliceBase=v.baseMode;if(v.baseMode==='fitted'){
   node.style.opacity='1';node.style.borderImageSource='none';
   node.style.setProperty('--mao-layer-base',rgba(v.baseColor,v.baseOpacity));node.style.setProperty('--mao-layer-base-radius',v.baseRadius+'px');
   var art=doc.createElement('span');art.className='mao-slice-art';art.setAttribute('aria-hidden','true');art.style.opacity=String(v.imageOpacity/100);art.style.borderImageSource='url("'+url+'")';node.append(art);
  }
 }
 else{node.alt='';node.draggable=false;node.dataset.anchor=v.anchor;node.style.setProperty('--mao-layer-size',v.sizePx+'px');node.style.setProperty('--mao-layer-x',v.offsetX+'px');node.style.setProperty('--mao-layer-y',v.offsetY+'px');}
 return node;
}
// Strict bounded image container validation; no metadata URLs or arbitrary SVG.
// The decoder is separately checked at import/upload. APNG is intentionally unsupported.
function decorationInfo(b,mime,options){
 var staticSource=options&&options.staticSource===true&&['image/png','image/webp','image/jpeg'].includes(mime);
 if(!b||!Number.isSafeInteger(b.length)||b.length<20||b.length>(staticSource?8:2)*1024*1024)return null;
 var n=b.length,i=0,w=0,h=0,count=0,anim=false,alpha=false,pixels=0,delay=0,ended=false,fast=false;
 function ascii(o,l){return Array.from(b.subarray(o,o+l),function(x){return String.fromCharCode(x);}).join('');}
 function u16(o){return b[o]+b[o+1]*256;}
 function u24(o){return u16(o)+b[o+2]*65536;}
 function u32(o){return (u24(o)+b[o+3]*16777216)>>>0;}
 function be(o){return (b[o]*16777216+b[o+1]*65536+b[o+2]*256+b[o+3])>>>0;}
 function size(x,y){return x>0&&y>0&&x<=512&&y<=512;}
 function stillSize(x,y){return size(x,y)||staticSource&&x>0&&y>0&&x<=4096&&y<=4096&&x*y<=16000000;}
 function frame(x,y,ms){if(!size(x,y)||++count>60)return false;pixels+=x*y;if(pixels>4000000)return false;return ms>=40;}
 function blocks(){while(i<n){var len=b[i++];if(!len)return true;if(i+len>n)return false;i+=len;}return false;}
 if(mime==='image/gif'){
  if(!['GIF87a','GIF89a'].includes(ascii(0,6)))return null;
  w=u16(6);h=u16(8);if(!size(w,h))return null;
  i=13+((b[10]&128)?3*(1<<((b[10]&7)+1)):0);
  while(i<n){var code=b[i++];if(code===0x3b){ended=i===n;break;}
   if(code===0x21){if(i>=n)return null;var ext=b[i++];if(ext===0xf9){if(i+6>n||b[i]!==4||b[i+5]!==0)return null;alpha=alpha||!!(b[i+1]&1);delay=u16(i+2)*10;i+=6;}else if(!blocks())return null;continue;}
   if(code!==0x2c||i+9>n)return null;
   var x=u16(i),y=u16(i+2),fw=u16(i+4),fh=u16(i+6),flags=b[i+8];i+=9;
   if(delay<40)fast=true;if(x+fw>w||y+fh>h||!frame(fw,fh,Math.max(40,delay)))return null;
   if(flags&128)i+=3*(1<<((flags&7)+1));if(i>=n||b[i]<2||b[i]>8)return null;i++;if(!blocks())return null;delay=0;
  }
  anim=count>1;if(!ended||!count||anim&&fast)return null;
 }else if(mime==='image/png'){
  if(b[0]!==137||ascii(1,3)!=='PNG'||b[4]!==13||b[5]!==10||b[6]!==26||b[7]!==10||ascii(12,4)!=='IHDR'||be(8)!==13)return null;
  w=be(16);h=be(20);if(!stillSize(w,h))return null;alpha=b[25]===4||b[25]===6;i=8;
  var payload=false;
  while(i+12<=n){var len=be(i),k=ascii(i+4,4),o=i+8;if(len>n-o-4)return null;
   var crc=0xffffffff;for(var j=i+4;j<o+len;j++){crc^=b[j];for(var z=0;z<8;z++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}if(((crc^0xffffffff)>>>0)!==be(o+len))return null;
   if(['acTL','fcTL','fdAT'].includes(k))return null;if(k==='tRNS')alpha=true;if(k==='IDAT'&&len)payload=true;
   i=o+len+4;if(k==='IEND'){ended=len===0&&i===n;break;}
  }if(!ended||!payload)return null;
 }else if(mime==='image/webp'){
  if(ascii(0,4)!=='RIFF'||ascii(8,4)!=='WEBP'||u32(4)+8!==n)return null;i=12;var payload=false,animHeader=false;
  function pixel(o,len,k){if(k==='VP8 '){return len>=10&&b[o+3]===157&&b[o+4]===1&&b[o+5]===42?[u16(o+6)&16383,u16(o+8)&16383]:null;}if(k==='VP8L'){if(len<5||b[o]!==47)return null;return [1+b[o+1]+((b[o+2]&63)<<8),1+(b[o+2]>>6)+(b[o+3]<<2)+((b[o+4]&15)<<10)];}return null;}
  while(i+8<=n){var k=ascii(i,4),len=u32(i+4),o=i+8;if(len>n-o)return null;
   if(k==='VP8X'){if(len!==10)return null;anim=!!(b[o]&2);alpha=!!(b[o]&16);w=u24(o+4)+1;h=u24(o+7)+1;if(!(anim?size(w,h):stillSize(w,h)))return null;}
   else if(k==='ANIM'){if(!anim||len!==6||animHeader)return null;animHeader=true;}
   else if(k==='ANMF'){
    if(!anim||!animHeader||len<24)return null;var x=u24(o)*2,y=u24(o+3)*2,fw=u24(o+6)+1,fh=u24(o+9)+1;if(x+fw>w||y+fh>h||!frame(fw,fh,u24(o+12)))return null;
    var j=o+16,found=false;while(j+8<=o+len){var sub=ascii(j,4),sl=u32(j+4),v=j+8;if(sl>o+len-v)return null;var dim=pixel(v,sl,sub);if(dim){if(found||dim[0]!==fw||dim[1]!==fh)return null;found=true;}else if(sub!=='ALPH')return null;j=v+sl+(sl%2);}if(!found||j!==o+len)return null;
   } else {var d=pixel(o,len,k);if(d){if(anim||payload||(w&&w!==d[0])||(h&&h!==d[1]))return null;w=d[0];h=d[1];if(k==='VP8L'&&(b[o+4]&16))alpha=true;payload=true;}}
   i=o+len+(len%2);if(i>n)return null;
  }if(i!==n||!(anim?size(w,h):stillSize(w,h))||(anim?!(animHeader&&count):!payload))return null;
 }else if(mime==='image/jpeg'){
  // Walk bounded marker segments, including entropy-coded scans. This is a
  // pre-decode guard: malformed, multi-frame or oversized JPEGs never reach
  // a browser decoder. The browser still verifies actual decoded dimensions.
  if(b[0]!==0xff||b[1]!==0xd8)return null;
  i=2;var sawScan=false;
  function be16(o){return b[o]*256+b[o+1];}
  while(i<n){
   if(b[i++]!==0xff)return null;while(i<n&&b[i]===0xff)i++;if(i>=n)return null;var mark=b[i++];
   if(mark===0xd9){ended=i===n;break;}
   if(mark===0x00||mark===0xd8||mark===0x01||mark>=0xd0&&mark<=0xd7||i+2>n)return null;
   var len=be16(i);if(len<2||i+len>n)return null;
   if([0xc0,0xc1,0xc2].includes(mark)){
    if(w||len<11)return null;h=be16(i+3);w=be16(i+5);
    if(b[i+2]!==8||!stillSize(w,h)||b[i+7]<1||b[i+7]>4||len!==8+3*b[i+7])return null;
   }else if(mark>=0xc0&&mark<=0xcf&&![0xc4,0xc8,0xcc].includes(mark))return null;
   i+=len;
   if(mark===0xda){
    if(!w||len<6)return null;sawScan=true;
    while(i<n){
     if(b[i]!==0xff){i++;continue;}
     var markerAt=i;while(i<n&&b[i]===0xff)i++;if(i>=n)return null;
     if(b[i]===0||b[i]>=0xd0&&b[i]<=0xd7){i++;continue;}
     i=markerAt;break;
    }
   }
  }
  if(!ended||!sawScan||!w||!h)return null;alpha=false;
 }else return null;
 if(anim&&(n>2*1024*1024||w*h*count>4000000||!size(w,h)))return null;return {width:w,height:h,animated:anim,alpha:alpha};
}
Object.keys(types).forEach(function(k){if(k!=='image'&&k!=='sticker'&&!decoration(k)){Object.assign(types[k].fields,{image:['asset','','背景图片'],imageOpacity:['number',80,10,100,'背景图浓度'],imageX:['number',50,0,100,'背景图横向位置'],imageY:['number',50,0,100,'背景图纵向位置']});}});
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
var cssNames={avatarShape:'avatar-shape',avatarScale:'avatar-scale',holeMode:'hole-mode',holeSize:'hole-size',frameColor:'frame-color',frameWidth:'frame-width',imageScale:'image-scale',background:'background',opacity:'opacity',color:'color',fontSize:'font-size',width:'width',radius:'radius',borderColor:'border-color',borderWidth:'border-width',padding:'padding',borderStyle:'border-style',titleColor:'title-color',amountColor:'amount-color',statusColor:'status-color',amountSize:'amount-size',transcriptColor:'transcript-color',transcriptSize:'transcript-size',entryColor:'entry-color',entrySize:'entry-size',imageOpacity:'image-opacity',imageX:'image-x',imageY:'image-y'};
function rgba(hex,opacity){return 'rgba('+[1,3,5].map(function(i){return parseInt(hex.slice(i,i+2),16);}).join(', ')+', '+opacity/100+')';}
function criticalColor(hex,bg,alpha){function rgb(h){return [1,3,5].map(function(i){return parseInt(h.slice(i,i+2),16)/255;});}function lum(a){return a.reduce(function(sum,v,i){return sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4));},0);}var b=lum(rgb(bg).map(function(v){return v*alpha+(1-alpha)*.97;})),c=lum(rgb(hex));function ratio(a,z){return (Math.max(a,z)+.05)/(Math.min(a,z)+.05);}return ratio(b,c)>=4.5?hex:ratio(b,0)>ratio(b,1)?'#111111':'#FFFFFF';}
function variables(kind,values){if(isLayer(kind))return {};var cleanValues=clean(kind,values);if(!cleanValues)return {};var out={};['statusColor','amountColor'].forEach(function(k){if(cleanValues[k]&&cleanValues.background)cleanValues[k]=criticalColor(cleanValues[k],cleanValues.background,cleanValues.image?1:(cleanValues.opacity||100)/100);});Object.keys(cleanValues).forEach(function(k){var f=types[kind].fields[k],v=cleanValues[k];if(f[0]==='asset')return;if(decoration(kind)){if(k==='imageOpacity'||k==='avatarScale')v=String(v/100);else if(k==='holeSize'){out['--mao-card-'+kind+'-hole-half']=(v/2)+'%';out['--mao-card-'+kind+'-hole-edge']=((100-v)/2)+'%';v=v+'%';}else if(k==='imageScale'||k==='imageX'||k==='imageY')v=v+'%';else if(f[0]==='number')v=v+'px';}else if(k==='background')v=rgba(v,cleanValues.opacity||100);else if(k==='opacity'||k==='imageOpacity')v=String(v/100);else if(k==='imageX'||k==='imageY')v=v+'%';else if(f[0]==='number')v=v+'px';out['--mao-card-'+kind+'-'+cssNames[k]]=String(v);});if(cleanValues.background){out['--mao-card-'+kind+'-solid-background']=cleanValues.background;if(cleanValues.imageOpacity!=null)out['--mao-card-'+kind+'-image-veil']=rgba(cleanValues.background,100-cleanValues.imageOpacity);}return out;}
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
function avatarShapes(root,configs){
 ['myAvatarFrame','partnerAvatarFrame'].forEach(function(k){
  var prefix='data-mao-'+(k==='myAvatarFrame'?'my':'partner')+'-avatar-',attr=prefix+'shape',v=configs[k]?.avatarShape;
  if(v&&v!=='original')root.setAttribute(attr,v);else root.removeAttribute(attr);
  var hole=configs[k]?.holeMode;if(hole&&hole!=='none')root.setAttribute(prefix+'hole',hole);else root.removeAttribute(prefix+'hole');
 });
}
function paint(root,active){if(!root||!root.style)return;var data=read(),t=active&&scope(active.type,String(active.id)),sig=JSON.stringify([ready()&&g.__MAO_ACCOUNT_SCOPE__.accountId,t,data]);if(sig===last)return;last=sig;
 var vars={},enabled=[],nextImages={},nextDecor={};
 if(t&&data){var globalRows={},ownRows={};data.entries.forEach(function(r){if(r.type==='global')globalRows[r.kind]=r;else if(r.type===t.type&&r.id===t.id)ownRows[r.kind]=r;});Object.keys(types).forEach(function(kind){var r=ownRows[kind]||globalRows[kind];if(r&&r.enabled){enabled.push(kind);Object.assign(vars,variables(kind,r.values));if(decoration(kind)){nextDecor[kind]=r.values;}else if(r.values.image)nextImages[kind]=r.values.image;}});}
 lastKeys.forEach(function(k){if(!OWN.call(vars,k))root.style.removeProperty(k);});Object.keys(vars).forEach(function(k){root.style.setProperty(k,vars[k]);});lastKeys=Object.keys(vars);
 if(enabled.length)root.setAttribute('data-mao-card-custom',enabled.join(' '));else root.removeAttribute('data-mao-card-custom');avatarShapes(root,nextDecor);setImageInputs(root,nextImages,t);setDecorations(nextDecor,t);}
// Animated decoders are tied to a visible target. Maximum two image reads /
// decodes at once and 24 attached visible layers with shared URLs, independent of history length.
var decorConfig={},decorSig='',decorEpoch=0,decorStream=null,decorRoute=null,decorObserver=null,decorChanges=null,decorRouteObserver=null,decorRAF=0,decorAway=false,decorListening=false,decorJobs=0,decorTargets=new Map(),decorResources=new Map(),decorFailed=new Set(),motion=doc&&g.matchMedia?g.matchMedia('(prefers-reduced-motion: reduce)'):null;
var maxDecor=24;
function decorVisible(){return !!(doc&&!doc.hidden&&!decorAway&&ready()&&decorRoute&&decorRoute.classList.contains('active')&&decorRoute.getAttribute('aria-hidden')!=='true'&&!doc.querySelector('#overlay.active,#matrix.active,.maomao-call-layer:not([hidden])'));}
function activeKinds(el){var jobs=decorTargets.get(el);if(!jobs||!jobs.size)return [];return Array.from(jobs.values()).filter(function(j){return j.node&&el.contains(j.node);}).map(function(j){return j.kind;}).sort();}
function refreshActive(el){var kinds=activeKinds(el);if(kinds.length)el.setAttribute('data-mao-decoration-active',kinds.join(' '));else el.removeAttribute('data-mao-decoration-active');if(kinds.some(isLayer))el.setAttribute('data-mao-layer-active','1');else el.removeAttribute('data-mao-layer-active');if(Array.from(decorTargets.get(el)?.values()||[]).some(j=>isSlice(j.kind)&&j.node&&el.contains(j.node)&&j.node.dataset.sliceBase==='fitted'))el.setAttribute('data-mao-fitted-fill','1');else el.removeAttribute('data-mao-fitted-fill');}
function decorRelease(el,kind){var jobs=decorTargets.get(el);if(!jobs)return;if(kind===undefined){Array.from(jobs.keys()).forEach(function(k){decorRelease(el,k);});return;}
 var job=jobs.get(kind);if(!job)return;jobs.delete(kind);if(!jobs.size){decorTargets.delete(el);decorObserver?.unobserve(el);}
 if(job.cancel)job.cancel();if(job.decoder){job.decoder.removeAttribute('src');job.decoder=null;}if(job.node){if(job.node.tagName==='IMG')job.node.removeAttribute('src');job.node.remove();}if(job.asset)job.asset.revoke();refreshActive(el);
}
function decorJob(el,kind){return decorTargets.get(el)?.get(kind);}
function decorResourceDispose(id,r){if(r.url){g.URL.revokeObjectURL(r.url);r.url=null;}r.blob=null;if(decorResources.get(id)===r)decorResources.delete(id);}
function decorResourceCheck(id,r){if(!r.refs&&!r.waiters)decorResourceDispose(id,r);}
function decorClear(){decorEpoch++;if(decorRAF){g.cancelAnimationFrame(decorRAF);decorRAF=0;}if(decorObserver)decorObserver.disconnect();decorObserver=null;Array.from(decorTargets.keys()).forEach(function(el){decorRelease(el);});decorResources.forEach(function(r,id){decorResourceDispose(id,r);});decorFailed.clear();}
function decorDetach(){decorClear();if(decorChanges)decorChanges.disconnect();decorChanges=null;if(decorRouteObserver)decorRouteObserver.disconnect();decorRouteObserver=null;if(decorStream)decorStream.removeEventListener('scroll',decorQueue);decorStream=decorRoute=null;}
function decorQueue(){if(decorVisible()&&!decorRAF)decorRAF=g.requestAnimationFrame(function(){decorRAF=0;decorWindow();});}
function decorSync(){if(!doc||doc.hidden||decorAway||!ready()||!Object.keys(decorConfig).length){decorDetach();return;}
 var route=doc.getElementById('p-chat'),stream=doc.getElementById('chatStream');if(!route||!stream)return;
 if(decorRoute!==route||decorStream!==stream){decorDetach();decorRoute=route;decorStream=stream;if(g.MutationObserver){decorRouteObserver=new g.MutationObserver(decorSync);decorRouteObserver.observe(route,{attributes:true,attributeFilter:['class','aria-hidden']});['overlay','matrix'].forEach(function(id){var node=doc.getElementById(id);if(node)decorRouteObserver.observe(node,{attributes:true,attributeFilter:['class','aria-hidden']});});var host=doc.querySelector('.phone');if(host)decorRouteObserver.observe(host,{childList:true});if(doc.body&&host!==doc.body)decorRouteObserver.observe(doc.body,{childList:true});}}
 if(decorRouteObserver){var call=doc.querySelector('.maomao-call-layer');if(call)decorRouteObserver.observe(call,{attributes:true,attributeFilter:['hidden','class']});}
 if(!decorVisible()){decorClear();if(decorChanges)decorChanges.disconnect();decorChanges=null;stream.removeEventListener('scroll',decorQueue);return;}
 stream.addEventListener('scroll',decorQueue,{passive:true});if(!decorChanges&&g.MutationObserver){decorChanges=new g.MutationObserver(function(records){if(records.some(function(r){return r.target===stream||r.target.nodeType===1&&r.target.matches('.msg-body[data-mao-text-bubble],.voice-note')&&Array.from(r.removedNodes).some(function(n){return n.nodeType!==1||!n.classList.contains('mao-chat-decoration');});}))decorQueue();});decorChanges.observe(stream,{childList:true,subtree:true});}decorQueue();
}
function decorWindow(){if(!decorVisible()||!decorStream){decorClear();return;}
 var box=decorStream.getBoundingClientRect(),rows=decorStream.children,lo=0,hi=rows.length,visible=new Map(),count=0;
 // Old-only layouts retain the exact 24-image bound. Layered layouts share
 // a bounded 48-instance pool (and the same two concurrent decoders).
 var limit=Object.keys(decorConfig).some(isLayer)?48:maxDecor;
 while(lo<hi){var mid=(lo+hi)>>1;if(rows[mid].getBoundingClientRect().bottom<=box.top)lo=mid+1;else hi=mid;}
 for(var i=lo;i<rows.length&&count<limit;i++){
  var r=rows[i],rect=r.getBoundingClientRect();if(rect.top>=box.bottom)break;if(rect.height<=0)continue;
  Object.keys(decorConfig).forEach(function(k){if(count>=limit||!visibleDecoration(k,decorConfig[k])||!r.matches(k.startsWith('my')?'.msg.me':'.msg.them'))return;
   var el=r.querySelector(k.endsWith('AvatarFrame')?':scope > .chat-avatar-mini':isLayer(k)&&k.indexOf('Voice')>=0?':scope > .voice-note':':scope > .msg-body[data-mao-text-bubble]');if(!el)return;
   var b=el.getBoundingClientRect();if(b.width>0&&b.height>0&&b.top<box.bottom&&b.bottom>box.top){if(!visible.has(el))visible.set(el,new Set());visible.get(el).add(k);count++;}
  });
 }
 Array.from(decorTargets.entries()).forEach(function(pair){var el=pair[0],jobs=pair[1];Array.from(jobs.entries()).forEach(function(entry){var k=entry[0],job=entry[1];if(!visible.get(el)?.has(k)||!el.isConnected||job.node&&!el.contains(job.node))decorRelease(el,k);});});
 if(!decorObserver&&g.IntersectionObserver)decorObserver=new g.IntersectionObserver(function(entries){entries.forEach(function(e){if(!e.isIntersecting){decorObserver?.unobserve(e.target);decorRelease(e.target);}});decorQueue();},{root:decorStream});
 visible.forEach(function(kinds,el){if(!decorTargets.has(el)){decorTargets.set(el,new Map());decorObserver?.observe(el);}var jobs=decorTargets.get(el);kinds.forEach(function(k){if(!jobs.has(k))jobs.set(k,{kind:k,id:decorConfig[k].image,started:false,asset:null,node:null,decoder:null});});});decorPump();
}
function decorPump(){if(!decorVisible())return;
 for(var pair of decorTargets){if(decorJobs>=2)break;var el=pair[0];for(var job of pair[1].values()){if(decorJobs>=2)break;if(job.started||decorFailed.has(job.id))continue;job.started=true;decorJobs++;decorLoad(el,job,decorEpoch);}}
}
async function decorLoad(el,job,epoch){var account=g.__MAO_ACCOUNT_SCOPE__,res=null;
 function live(){return epoch===decorEpoch&&decorVisible()&&g.__MAO_ACCOUNT_SCOPE__===account&&decorJob(el,job.kind)===job&&el.isConnected&&function(){var a=el.getBoundingClientRect(),b=decorStream.getBoundingClientRect();return a.top<b.bottom&&a.bottom>b.top&&a.width>0&&a.height>0;}();}
 try{if(!live())return;var api=await ensureAssets();if(!api||!live())return;
  res=decorResources.get(job.id);if(!res){res={promise:api.decorativeBlob(job.id),refs:0,waiters:0,url:null,blob:null};decorResources.set(job.id,res);}res.waiters++;
  var candidate=await res.promise;if(!candidate||!live()||decorResources.get(job.id)!==res){if(!candidate&&live())decorFailed.add(job.id);return;}
  if(candidate.info.animated&&motion&&motion.matches)return;
  // Nine-slice is static only: animated frames must use the independent stickers.
  if(isSlice(job.kind)&&(candidate.info.animated||!['image/png','image/webp'].includes(candidate.blob.type)))return;
  if(!res.url)res.url=g.URL.createObjectURL(candidate.blob);
  var url=res.url,img=isLayer(job.kind)&&!isSlice(job.kind)?createLayer(job.kind,decorConfig[job.kind],url):doc.createElement('img');if(!img)return;
  res.refs++;job.asset={revoke:function(){res.refs--;decorResourceCheck(job.id,res);}};job.decoder=img;
  if(!isLayer(job.kind)){img.className='mao-chat-decoration '+(job.kind.endsWith('Frame')?'mao-avatar-frame':'mao-bubble-motion');img.alt='';img.setAttribute('aria-hidden','true');img.draggable=false;}
  if(!live())return;
  if(!isSlice(job.kind)){job.node=img;el.appendChild(img);refreshActive(el);}
  await new Promise(function(resolve){var timer,done=false;function finish(ok){if(done)return;done=true;g.clearTimeout(timer);img.onload=img.onerror=null;job.cancel=null;
   if(ok&&isSlice(job.kind)&&live()){var node=createLayer(job.kind,decorConfig[job.kind],url);if(node){job.node=node;el.appendChild(node);refreshActive(el);}img.removeAttribute('src');job.decoder=null;}resolve();}
   job.cancel=function(){finish(false);};img.onload=function(){finish(true);};img.onerror=function(){if(live())decorFailed.add(job.id);decorRelease(el,job.kind);finish(false);};timer=g.setTimeout(function(){if(live())decorFailed.add(job.id);decorRelease(el,job.kind);finish(false);},6000);img.src=url;
  });
 }catch(_){if(live()){decorFailed.add(job.id);decorRelease(el,job.kind);}}
 finally{if(res){res.waiters--;decorResourceCheck(job.id,res);}if(!live()&&decorJob(el,job.kind)===job)decorRelease(el,job.kind);decorJobs--;decorPump();}
}
function setDecorations(next,t){if(!doc)return;var sig=JSON.stringify([ready()&&g.__MAO_ACCOUNT_SCOPE__.accountId,t,next]);if(sig===decorSig)return;decorSig=sig;decorConfig=next;decorDetach();
 if(Object.keys(next).some(function(k){return visibleDecoration(k,next[k]);})){
 if(!decorListening){decorListening=true;doc.addEventListener('visibilitychange',decorSync);g.addEventListener('pagehide',function(){decorAway=true;decorDetach();});g.addEventListener('pageshow',function(){decorAway=false;decorSync();});g.addEventListener('resize',decorQueue,{passive:true});if(motion)motion.addEventListener?.('change',function(){decorDetach();decorSync();});}
 decorSync();}
}
g.MaoMessageCardStyle=Object.freeze({KEY:KEY,types:types,defaults:defaults,clean:clean,entry:entry,resolve:resolve,save:save,inherit:inherit,legacy:legacy,hasSaved:hasSaved,variables:variables,avatarShapes:avatarShapes,paint:paint,ensureAssets:ensureAssets,decoration:decoration,decorationInfo:decorationInfo,isLayer:isLayer,isSlice:isSlice,layerSlots:Object.freeze(layerSlots.slice()),relatedLayers:relatedLayers,createLayer:createLayer});
})(typeof window==='undefined'?globalThis:window);
