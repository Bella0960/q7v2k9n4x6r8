/* Optional message layout choices. Never mutate message history or the signed
 * original layout. Actual and preview consume the same choice vocabulary. */
(function(g){'use strict';
var sizes=(values,unit)=>Object.assign({original:'原样'},Object.fromEntries(values.map(n=>[String(n),String(n)+unit])));
var spec=Object.freeze({
 TextWeight:{label:'文字字重',choices:{original:'原样','300':'细','400':'常规','500':'中等','600':'半粗','700':'粗'}},
 TextTracking:{label:'文字字距',choices:sizes([-1,-0.5,0,0.5,1,1.5,2,3],'px')},
 PadHorizontal:{label:'气泡左右内边距',choices:sizes([0,2,4,6,8,10,12,14,16,18,20,24,28],'px')},
 PadVertical:{label:'气泡上下内边距',choices:sizes([0,2,4,6,8,10,12,14,16,18,20,24],'px')},
 PortraitSize:{label:'单侧头像大小',choices:sizes([20,24,28,32,36,40,44,48,56,64],'px')},
 NameAlign:{label:'昵称对齐',choices:{original:'原样',left:'靠左',center:'居中',right:'靠右'}},
 TimeAlign:{label:'时间对齐',choices:{original:'原样',left:'靠左',center:'居中',right:'靠右'}},
 GroupMode:{label:'连续消息',choices:{original:'原样',group:'同一人连续合组'}},
 AvatarDisplay:{label:'头像出现频率',choices:{original:'原样',each:'每条',first:'每组首条',last:'每组末条',hide:'不显示'}},
 AvatarShape:{label:'头像外形',choices:{original:'原样',circle:'圆形',square:'正方形',rounded:'圆角方形'}},
 EdgeMode:{label:'边框绘制',choices:{original:'完整边框',bottom:'仅下边线',top:'仅上边线',left:'仅左边线',right:'仅右边线',none:'不显示边框'}},
 Material:{label:'气泡材质',choices:{original:'原样',outline:'透明线框',glass:'轻玻璃高光'}},
 ContourMode:{label:'一体式描边',choices:{original:'原样',single:'连体单线',double:'连体双线'}},
 ContourOuterColor:{label:'外描边颜色',color:true,fallback:'#FFFFFF'},
 ContourInnerColor:{label:'内描边颜色',color:true,fallback:'#D6E4EA'},
 ContourOuterWidth:{label:'外描边粗细 (px)',range:[1,4],fallback:1},
 ContourInnerWidth:{label:'内描边粗细 (px)',range:[1,4],fallback:1},
 ContourGap:{label:'内外线间隙 (px)',range:[0,5],fallback:2},
 ContourSheen:{label:'清玻璃高光 (%)',range:[0,100],fallback:0},
 TailDisplay:{label:'尾巴出现频率',choices:{original:'原样',each:'每条',first:'每组首条',last:'每组末条',hide:'无尾巴'}},
 NameFrequency:{label:'昵称显示频率',choices:{original:'原样',each:'每条',first:'每组首条',last:'每组末条'}},
 NamePlacement:{label:'昵称位置',choices:{original:'原样',above:'气泡上方',inside:'气泡内部',avatar:'头像旁',below:'气泡下方',hide:'不显示（单聊）'}},
 TimePlacement:{label:'时间位置',choices:{original:'原样',above:'气泡上方',below:'气泡下方',inner:'气泡内侧旁',avatar:'头像下方',hide:'不显示'}},
 TimeFrequency:{label:'时间显示频率',choices:{original:'原样',each:'每条',first:'每组首条',last:'每组末条'}},
 TimeFormat:{label:'时间格式',choices:{original:'原样',minutes:'14:32',seconds:'14:32:08',date:'10/24 14:32',local12:'下午 2:32'}},
 GroupGap:{label:'组内间距',range:[0,18],fallback:4},
 NameSize:{label:'昵称字号',range:[8,18],fallback:11},
 NameColor:{label:'昵称颜色',color:true,fallback:'#777777'},
 TimeFontSize:{label:'时间字号',range:[8,16],fallback:9},
 TimeFontColor:{label:'时间颜色',color:true,fallback:'#999999'}
});
var setting=null,ownerKey=null;
function parseTime(m){if(!m?.beautyTimestamp)return null;var t=new Date(m.beautyTimestamp);return Number.isFinite(t.getTime())?t:null;}
function plain(m){return m&&(!m.type||m.type==='text')&&!m._streaming&&m.from&&typeof m.text==='string';}
function speaker(m,group){if(m.from==='me')return 'me';if(!group)return 'them';return m.speakerId?'them:'+m.speakerId:null;}
function adjacent(a,b,group){if(!plain(a)||!plain(b)||a.quote||b.quote||a.translation||b.translation)return false;var s=speaker(a,group),t=speaker(b,group),d=parseTime(a),e=parseTime(b);return !!s&&s===t&&!!d&&!!e&&e-d>=0&&e-d<=300000;}
function active(v,p){return (typeof v[p+'Badge']==='string'&&!!v[p+'Badge'].trim())||Object.keys(spec).some(k=>spec[k].choices&&v[p+k]&&v[p+k]!=='original');}
function read(v,p,k){return v[p+k]??(spec[k].choices?'original':spec[k].fallback);}
function matches(freq,first,last){return freq==='hide'?false:freq==='first'?first:freq==='last'?last:true;}
function format(t,mode){var h=t.getHours(),min=String(t.getMinutes()).padStart(2,'0'),hour=String(h).padStart(2,'0');if(mode==='local12')return (h>=12?'下午 ':'上午 ')+(h%12||12)+':'+min;if(mode==='date')return (t.getMonth()+1)+'/'+t.getDate()+' '+hour+':'+min;return hour+':'+min+(mode==='seconds'||mode==='original'?':'+String(t.getSeconds()).padStart(2,'0'):'');}

/* Draw the body and attached tail as one closed path. The fill is painted
   once, so translucent edges do not stack at the join. Both strokes are
   independent inset paths. Geometry is bounded to the mounted bubble. */
var contourMap=new Map(),contourObserver=null,contourSerial=0,SVG='http://www.w3.org/2000/svg';
function bounded(n,min,max,fallback){n=Number(n);return Number.isFinite(n)?Math.max(min,Math.min(max,n)):fallback;}
// Lightweight transparent reflection; no backdrop filter, no external SVG or
// actual device refraction. The center has less pigment than the upper rim.
function contourGlassStops(bg,opacity,strength){
 var a=bounded(opacity,0,1,0),s=bounded(strength,0,100,0)/100;
 return [{at:0,color:'#FFFFFF',opacity:Math.min(.8,a*(.85+s*.75))},
  {at:.13,color:'#FFFFFF',opacity:a*(.5+s*.3)},
  {at:.30,color:bg,opacity:a*(.75-s*.18)},
  {at:.62,color:bg,opacity:a*(.58-s*.28)},
  {at:.86,color:bg,opacity:a*(.7-s*.15)},
  {at:1,color:'#FFFFFF',opacity:a*(.65+s*.3)}];
}
function contourPath(w,h,rad,tail,mine,inset){
 var x=inset,y=inset,r=w-inset,b=h-inset,ww=r-x,hh=b-y;if(ww<=2||hh<=2)return '';
 var max=Math.min(ww,hh)/2,rs=rad.map(a=>bounded(Number(a)-inset,0,max,0));
 var tl=rs[0],tr=rs[1],br=rs[2],bl=rs[3],size=bounded(tail.size,0,20,0),level=bounded(tail.y,0,64,12),shape=tail.shape;
 // Reserve room for a chosen integral tail on short, tightly rounded bubbles.
 // Tail-off and ordinary roomy paths are unchanged; only the tail-side corner
 // radii are reduced when they would otherwise consume its entire edge.
 if(size>=3&&hh>=7){
   var reserve=Math.min(size,hh-4)+2,budget=Math.max(0,hh-reserve);
   if(mine&&tr+br>budget){var scale=budget/(tr+br);tr*=scale;br*=scale;}
   if(!mine&&tl+bl>budget){var scale2=budget/(tl+bl);tl*=scale2;bl*=scale2;}
 }
 function tailEdge(top,bottom,edge,right,descending){
   var length=Math.min(size,Math.max(0,bottom-top-2));if(length<3)return '';
   var sy=bounded(level,top+1,bottom-length-1,top+1),ey=sy+length,dir=right?1:-1,tip=edge+dir*bounded(size-tail.offset*.5,2,24,size);
   var center=shape==='round'?(sy+ey)/2:sy+length*.18;
   if(descending){
     if(shape==='triangle')return ' L '+edge+' '+sy+' L '+tip+' '+center+' L '+edge+' '+ey;
     return ' L '+edge+' '+sy+' C '+(edge+dir*length*.42)+' '+sy+' '+(edge+dir*length*.7)+' '+(center+length*.12)+' '+tip+' '+center+' C '+(tip-dir*length*.12)+' '+(center+length*.65)+' '+(edge+dir*length*.36)+' '+(ey-length*.1)+' '+edge+' '+ey;
   }
   if(shape==='triangle')return ' L '+edge+' '+ey+' L '+tip+' '+center+' L '+edge+' '+sy;
   return ' L '+edge+' '+ey+' C '+(edge+dir*length*.36)+' '+(ey-length*.1)+' '+(tip-dir*length*.12)+' '+(center+length*.65)+' '+tip+' '+center+' C '+(edge+dir*length*.7)+' '+(center+length*.12)+' '+(edge+dir*length*.42)+' '+sy+' '+edge+' '+sy;
 }
 return 'M '+(x+tl)+' '+y+' H '+(r-tr)+' Q '+r+' '+y+' '+r+' '+(y+tr)+(mine?tailEdge(y+tr,b-br,r,true,true):'')+' V '+(b-br)+' Q '+r+' '+b+' '+(r-br)+' '+b+' H '+(x+bl)+' Q '+x+' '+b+' '+x+' '+(b-bl)+(!mine?tailEdge(y+tl,b-bl,x,false,false):'')+' V '+(y+tl)+' Q '+x+' '+y+' '+(x+tl)+' '+y+' Z';
}
function dropContour(bubble){if(!bubble)return;var c=contourMap.get(bubble);if(c){if(contourObserver)contourObserver.unobserve(bubble);contourMap.delete(bubble);c.svg.remove();}bubble.removeAttribute('data-ml-contour');bubble.removeAttribute('data-ml-glass');}
function pruneContours(){for(const [b,c] of contourMap)if(!b.isConnected||!c.svg.isConnected)dropContour(b);}
function drawContour(b,c){
 if(!b.isConnected||!c.svg.isConnected)return;var w=b.offsetWidth,h=b.offsetHeight;if(w<8||h<8){b.removeAttribute('data-ml-contour');return;}
 var v=c.values,p=c.side,mode=read(v,p,'ContourMode'),outer=read(v,p,'ContourOuterWidth'),inner=read(v,p,'ContourInnerWidth'),gap=read(v,p,'ContourGap');
 var radius=['TL','TR','BR','BL'].map(k=>bounded(v[p+'Radius'+k],0,36,12));
 var tail={size:c.tail?bounded(v[p+'TailSize'],0,20,0):0,y:bounded(v[p+'TailY'],0,64,12),shape:v[p+'TailShape']||'curve',offset:bounded(v[p+'TailX'],-16,16,0)};
 var outerD=contourPath(w,h,radius,tail,p==='myBubble',outer/2),innerD=contourPath(w,h,radius,tail,p==='myBubble',outer+gap+inner/2);
 if(!outerD){b.removeAttribute('data-ml-contour');return;}
 var pad=26,view=[-pad,-pad,w+pad*2,h+pad*2].join(' ');
 c.svg.setAttribute('viewBox',view);c.svg.style.width=w+pad*2+'px';c.svg.style.height=h+pad*2+'px';
 c.svg.style.left=-pad+'px';c.svg.style.top=-pad+'px';
 c.outer.setAttribute('d',outerD);
 var bg=String(v[p+'Bg']||'#FFFFFF'),alpha=read(v,p,'Material')==='outline'||b.hasAttribute('data-mao-layer-active')?0:bounded(v[p+'Opacity'],0,100,100)/100;
 bg=/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(bg)?bg:'#FFFFFF';
 var sheen=read(v,p,'ContourSheen'),glass=read(v,p,'Material')==='glass'&&sheen>0&&alpha>0;
 if(glass){var stops=contourGlassStops(bg,alpha,sheen);stops.forEach((stop,i)=>{var el=c.gradient.children[i];el.setAttribute('offset',String(stop.at));el.setAttribute('stop-color',stop.color);el.setAttribute('stop-opacity',String(stop.opacity));});c.outer.setAttribute('fill','url(#'+c.gradient.id+')');c.outer.setAttribute('fill-opacity','1');b.setAttribute('data-ml-glass','1');}
 else{c.outer.setAttribute('fill',bg);c.outer.setAttribute('fill-opacity',String(alpha));b.removeAttribute('data-ml-glass');}
 c.outer.setAttribute('stroke',read(v,p,'ContourOuterColor'));c.outer.setAttribute('stroke-width',String(outer));
 c.inner.setAttribute('d',mode==='double'?innerD:'');c.inner.setAttribute('stroke',read(v,p,'ContourInnerColor'));c.inner.setAttribute('stroke-width',String(inner));c.inner.style.display=mode==='double'&&innerD?'':'none';
 b.setAttribute('data-ml-contour','1');
}
function mountContour(b,v,p,tail){
 dropContour(b);var mode=read(v,p,'ContourMode');if(mode==='original')return;
 var svg=document.createElementNS(SVG,'svg'),outer=document.createElementNS(SVG,'path'),inner=document.createElementNS(SVG,'path'),defs=document.createElementNS(SVG,'defs'),gradient=document.createElementNS(SVG,'linearGradient');
 gradient.id='mao-contour-glass-'+(++contourSerial);gradient.setAttribute('x1','0');gradient.setAttribute('y1','0');gradient.setAttribute('x2','0.18');gradient.setAttribute('y2','1');for(var i=0;i<6;i++)gradient.append(document.createElementNS(SVG,'stop'));defs.append(gradient);outer.setAttribute('data-ml-contour-fill','');
 svg.classList.add('ml-contour-svg');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');svg.setAttribute('data-ml-created','');svg.append(defs,outer,inner);
 for(const path of [outer,inner]){path.setAttribute('stroke-linejoin','round');path.setAttribute('stroke-linecap','round');}inner.setAttribute('fill','none');
 b.prepend(svg);var c={svg,outer,inner,gradient,values:v,side:p,tail};contourMap.set(b,c);drawContour(b,c);
 if(typeof ResizeObserver==='function'){if(!contourObserver)contourObserver=new ResizeObserver(entries=>{pruneContours();for(const e of entries){var c=contourMap.get(e.target);if(c)drawContour(e.target,c);}});contourObserver.observe(b);}
}
g.addEventListener?.('pagehide',()=>{if(contourObserver)contourObserver.disconnect();contourObserver=null;for(const b of Array.from(contourMap.keys()))dropContour(b);});
function reset(row){if(!row)return;var existing=row.querySelector('[data-ml-contour]');if(existing)dropContour(existing);row.querySelectorAll('[data-ml-created]').forEach(n=>n.remove());Array.from(row.attributes).forEach(a=>{if(a.name.startsWith('data-ml-'))row.removeAttribute(a.name)});for(const prop of ['--ml-gap','--ml-name-size','--ml-name-color','--ml-time-size','--ml-time-color','--ml-badge-x','--ml-badge-y','--ml-badge-size','--ml-badge-color','--ml-font-weight','--ml-letter-spacing','--ml-pad-x','--ml-pad-y','--ml-avatar-size'])row.style.removeProperty(prop);}
function makeLabel(text,cls){var el=document.createElement('span');el.className=cls;el.setAttribute('data-ml-created','');el.textContent=text;return el;}
function paint(row,m,v,p,{first=true,last=true,group=false,preview=false}={}){
 reset(row);if(!plain(m)||!active(v,p))return;var bubble=row.querySelector(preview?'.vbp-bubble':':scope > [data-mao-text-bubble]');if(!bubble)return;
 row.dataset.ml='1';var vars={TextWeight:['--ml-font-weight',''],TextTracking:['--ml-letter-spacing','px'],PadHorizontal:['--ml-pad-x','px'],PadVertical:['--ml-pad-y','px'],PortraitSize:['--ml-avatar-size','px']};for(const k of Object.keys(vars)){var v0=read(v,p,k);if(v0!=='original')row.style.setProperty(vars[k][0],v0+vars[k][1]);}if(!first)row.dataset.mlJoined='1';if(!last)row.dataset.mlContinues='1';
 if(read(v,p,'GroupMode')==='group'&&!first)row.dataset.mlCompact='1';row.style.setProperty('--ml-gap',read(v,p,'GroupGap')+'px');
 var shape=read(v,p,'AvatarShape'),edge=read(v,p,'EdgeMode'),material=read(v,p,'Material');if(shape!=='original')row.dataset.mlShape=shape;if(edge!=='original')row.dataset.mlEdge=edge;if(material!=='original')row.dataset.mlMaterial=material;
 var avatar=read(v,p,'AvatarDisplay');if(!matches(avatar,first,last))row.dataset.mlAvatarHidden='1';if(avatar==='hide')row.dataset.mlAvatarNone='1';
 if(!matches(read(v,p,'TailDisplay'),first,last))row.dataset.mlTailHidden='1';
 var nameMode=read(v,p,'NamePlacement'),name=m.senderName||m.name;
 // A group speaker's real identity remains visible even when no portrait or
 // custom name is requested. Never use invented metadata.
 if(group&&nameMode==='hide')nameMode='above';
 if(nameMode!=='original'&&nameMode!=='hide'&&name&&matches(read(v,p,'NameFrequency'),first,last)){var label=makeLabel(name,'ml-name');var align=read(v,p,'NameAlign');if(align!=='original'){label.style.textAlign=align;label.style.alignSelf=align==='left'?'flex-start':align==='right'?'flex-end':'center';}row.dataset.mlName=nameMode;row.style.setProperty('--ml-name-size',read(v,p,'NameSize')+'px');row.style.setProperty('--ml-name-color',read(v,p,'NameColor'));if(nameMode==='inside'){label.setAttribute('aria-hidden','true');bubble.prepend(label);}else if(preview)bubble.parentNode.insertBefore(label,nameMode==='below'?bubble.nextSibling:bubble);else row.insertBefore(label,nameMode==='below'?bubble.nextSibling:bubble);}
 else if(nameMode!=='original'&&name)row.dataset.mlName='hide';
 var badge=v[p+'Badge'];if(!preview&&typeof badge==='string'&&badge.trim()){var a=v[p+'BadgeAnchor']||'avatar',el=makeLabel(badge,'ml-badge');el.setAttribute('aria-label','自定义装饰文字：'+badge);el.dataset.mlBadgeAnchor=a;row.style.setProperty('--ml-badge-x',(v[p+'BadgeX']??6)+'px');row.style.setProperty('--ml-badge-y',(v[p+'BadgeY']??-2)+'px');row.style.setProperty('--ml-badge-size',(v[p+'BadgeSize']??7)+'px');row.style.setProperty('--ml-badge-color',v[p+'BadgeColor']||'#999999');if(a==='avatar'){var av=row.querySelector('.chat-avatar-mini');if(av&&!row.dataset.mlAvatarHidden)av.append(el);else row.insertBefore(el,bubble);}else bubble.append(el);}
 var timeMode=read(v,p,'TimePlacement'),frequency=read(v,p,'TimeFrequency'),fmt=read(v,p,'TimeFormat');
 if(timeMode!=='original'||frequency!=='original'||fmt!=='original'){
  // Keep actual status/failure markers untouched. Only replace the cosmetic
  // recorded clock, never a transaction or a fabricated read receipt.
  row.dataset.mlOwnTime='1';var recorded=parseTime(m);if(recorded&&timeMode!=='hide'&&matches(frequency,first,last)){
   var el=document.createElement('time');el.className='ml-time';el.setAttribute('data-ml-created','');el.dateTime=recorded.toISOString();el.textContent=format(recorded,fmt);var align=read(v,p,'TimeAlign');if(align!=='original'){el.style.textAlign=align;el.style.alignSelf=align==='left'?'flex-start':align==='right'?'flex-end':'center';}row.dataset.mlTime=timeMode==='original'?'below':timeMode;row.style.setProperty('--ml-time-size',read(v,p,'TimeFontSize')+'px');row.style.setProperty('--ml-time-color',read(v,p,'TimeFontColor'));if(preview&&timeMode==='avatar'&&!row.dataset.mlAvatarHidden)row.append(el);else if(preview)bubble.parentNode.insertBefore(el,timeMode==='above'?bubble:bubble.nextSibling);else row.insertBefore(el,timeMode==='above'?bubble:bubble.nextSibling);
  }
  if(!preview&&m.meta&&/^\s*(?:\d{1,2}:\d{2}(?::\d{2})?|\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2})\s*$/.test(m.meta))row.dataset.mlMetaClock='1';
 }
 if(read(v,p,'ContourMode')!=='original')mountContour(bubble,v,p,!row.dataset.mlTailHidden);
}
function updateRows(rows,list,group){pruneContours();if(!setting)return;var c=g.MaoV21Chat?.current?.();if(c&&ownerKey!==JSON.stringify([c.type,c.id]))return;var selected=new Set();for(const row of rows||[]){if(!row?.matches?.('.msg[data-archive-message]'))continue;selected.add(row);if(row.previousElementSibling?.matches('.msg[data-archive-message]'))selected.add(row.previousElementSibling);if(row.nextElementSibling?.matches('.msg[data-archive-message]'))selected.add(row.nextElementSibling);}
 for(const row of selected){var i=Number(row.dataset.archiveMessage),m=list[i];if(!m)continue;var p=m.from==='me'?'myBubble':'partnerBubble',enabled=active(setting,p);if(!enabled){if(row.dataset.ml)reset(row);continue;}var prior=row.previousElementSibling,after=row.nextElementSibling,first=!(Number(prior?.dataset.archiveMessage)===i-1&&adjacent(list[i-1],m,group)),last=!(Number(after?.dataset.archiveMessage)===i+1&&adjacent(m,list[i+1],group));paint(row,m,setting,p,{first,last,group});}
}
function apply(v,identity){var panel=document.getElementById('p-chat'),stream=document.getElementById('chatStream');if(!panel||!stream)return;var state=g.__MAO_V21_R21_STATE__,list=state?.messages?.[state.contact]||[],group=identity?.type==='group',next=v&&(active(v,'myBubble')||active(v,'partnerBubble'))?v:null;setting=next;ownerKey=identity?JSON.stringify([identity.type,identity.id]):null;if(!next){if(panel.hasAttribute('data-ml-enabled')){stream.querySelectorAll('[data-ml]').forEach(reset);panel.removeAttribute('data-ml-enabled');}return;}panel.dataset.mlEnabled='1';updateRows(stream.children,list,group);}
function preview(root,v){pruneContours();var rows=Array.from(root.querySelectorAll('.vbp-row'));rows.forEach((row,i)=>{var mine=row.classList.contains('me'),p=mine?'myBubble':'partnerBubble';var before=rows[i-1],after=rows[i+1];var same=x=>x&&x.classList.contains('me')===mine;paint(row,{from:mine?'me':'them',type:'text',name:mine?'我的昵称':'角色昵称',text:row.querySelector('.vbp-bubble').textContent,beautyTimestamp:'2026-10-24T14:32:08'},v,p,{first:!same(before),last:!same(after),preview:true});});}
function codeName(side,key){return '--mao-layout-'+(side==='myBubble'?'my':'partner')+'-'+key.replace(/[A-Z]/g,(c,i)=>(i?'-':'')+c.toLowerCase());}
function exportCode(v){var rows=[];for(const side of ['myBubble','partnerBubble'])for(const key of Object.keys(spec))rows.push(codeName(side,key)+': '+read(v,side,key)+';');return ':root {\n  '+rows.join('\n  ')+'\n}';}
function importCode(source){if(typeof source!=='string'||source.length>8192)return null;var t=source.trim(),outer=/^:root\s*\{([\s\S]*)\}$/.exec(t);if(outer)t=outer[1];if(/[{}]/.test(t))return null;var out={},names={};for(const side of ['myBubble','partnerBubble'])for(const key of Object.keys(spec))names[codeName(side,key)]={side,key};for(const line of t.split(';')){if(!line.trim())continue;var decl=/^\s*(--mao-layout-[a-z-]+)\s*:\s*([^;]+?)\s*$/.exec(line);if(!decl||!names[decl[1]])return null;var {side,key}=names[decl[1]],field=side+key,s=spec[key],v=decl[2];if(Object.hasOwn(out,field))return null;if(s.choices){if(!Object.hasOwn(s.choices,v))return null;}else if(s.range){if(!/^\d{1,3}(?:px)?$/.test(v))return null;v=parseInt(v,10);if(v<s.range[0]||v>s.range[1])return null;}else if(!/^#[0-9a-f]{6}$/i.test(v))return null;out[field]=v;}return Object.keys(out).length?out:null;}
g.MaoChatLayoutDetails=Object.freeze({spec,adjacent,format,active,apply,updateRows,preview,exportCode,importCode,contourPath,contourGlassStops,paintContourSample:function(b,v,p){pruneContours();if(b&&v&&(p==='myBubble'||p==='partnerBubble'))mountContour(b,v,p,true);}});
})(typeof window==='undefined'?globalThis:window);
