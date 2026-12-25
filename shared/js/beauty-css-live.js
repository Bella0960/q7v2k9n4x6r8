/* Deep CSS safe subset: only known appearance targets, no arbitrary authored CSS
 * is ever inserted into a stylesheet. Explicit account-scoped opt-in, one small
 * variable layer over immutable R34/R21 components; no message scans or timers. */
(function(g){'use strict';
if(g.MaoBeautyCSS)return;
var KEY='beauty_css_live_v1',MAX_SOURCE=32768,MAX_ROWS=32,MAX_TOTAL=262144,MAX_RULES=96,MAX_DECLS=24;
var own=Object.prototype.hasOwnProperty,doc=g.document;
var colors={black:'#000000',white:'#FFFFFF',gray:'#808080',grey:'#808080',silver:'#C0C0C0',red:'#FF0000',navy:'#000080',blue:'#0000FF',green:'#008000',olive:'#808000',teal:'#008080',maroon:'#800000',purple:'#800080'};
/* Alpha is allowed only on decorative surfaces, never foreground/payment ink.
 * Re-encode all accepted colors to hex; the runtime cannot carry user CSS syntax. */
function color(v,alpha){
 v=String(v).trim();var m=/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(v),h;
 if(m){h=m[1].length<=4?m[1].replace(/./g,function(c){return c+c;}):m[1];h=h.toUpperCase();if(h.length===8){if(h.slice(6)==='FF')h=h.slice(0,6);else if(!alpha)return null;}return '#'+h;}
 if(own.call(colors,v.toLowerCase()))return colors[v.toLowerCase()];
 if(alpha&&v.toLowerCase()==='transparent')return '#00000000';
 m=/^rgb(\s*)\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(v);
 if(!m)m=/^rgba(\s*)\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(0(?:\.\d{1,3})?|1(?:\.0{1,3})?|\.\d{1,3})\s*\)$/i.exec(v);
 if(!m||!m.slice(2,5).every(function(x){return +x<=255;}))return null;
 function hex(n){return ('0'+Math.round(n).toString(16)).slice(-2).toUpperCase();}
 var a=m[5]===undefined?255:Math.round(+m[5]*255);if(a!==255&&!alpha)return null;
 return '#'+m.slice(2,5).map(function(x){return hex(+x);}).join('')+(a===255?'':hex(a));
}
/* Split a strictly bounded list at top-level commas only. Parenthesis depth
 * permits rgb()/rgba() but not nested functions; every atom is re-parsed below. */
function commaList(v,cap){var out=[],start=0,depth=0;for(var i=0;i<v.length;i++){var c=v.charAt(i);if(c==='('){if(++depth>1)return null;}else if(c===')'){if(--depth<0)return null;}else if(c===','&&depth===0){out.push(v.slice(start,i).trim());start=i+1;if(out.length>=cap)return null;}}if(depth!==0)return null;out.push(v.slice(start).trim());return out.every(Boolean)?out:null;}
function gradient(v){
 if(v==='none')return 'none';
 var m=/^linear-gradient\(([\s\S]*)\)$/i.exec(v);if(!m)return null;
 var parts=commaList(m[1],5);if(!parts)return null;
 var angle='180deg',dir={'to top':'0deg','to top right':'45deg','to right top':'45deg','to right':'90deg','to bottom right':'135deg','to right bottom':'135deg','to bottom':'180deg','to bottom left':'225deg','to left bottom':'225deg','to left':'270deg','to top left':'315deg','to left top':'315deg'};
 var first=parts[0].toLowerCase().replace(/\s+/g,' '),deg=/^(-?\d{1,3}(?:\.\d{1,2})?)deg$/.exec(first);
 if(own.call(dir,first)){angle=first.replace(/^to (right|left) (top|bottom)$/,'to $2 $1');parts.shift();}else if(deg){if(+deg[1]<-360||+deg[1]>360)return null;angle=String((360+(+deg[1]%360))%360)+'deg';parts.shift();}
 if(parts.length<2||parts.length>4)return null;var stops=[],prev=-1;
 for(var i=0;i<parts.length;i++){var stop=/^(.+?)(?:\s+(\d{1,3}(?:\.\d{1,2})?)%)?$/.exec(parts[i]);if(!stop)return null;var ink=color(stop[1],true);if(!ink)return null;var percent=stop[2];if(percent!==undefined){percent=+percent;if(percent>100||percent<prev)return null;prev=percent;}stops.push(ink+(percent===undefined?'':' '+percent+'%'));}
 return 'linear-gradient('+angle+', '+stops.join(', ')+')';
}
function shadow(v){
 if(v==='none')return 'none';
 var list=commaList(v,2);if(!list)return null;
 var out=[];for(var i=0;i<list.length;i++){
  /* No inset: an opaque inset shadow can cover the message. Explicit
   * colors, limited offsets/blur/spread and at most two shadows. */
  var m=/^(-?(?:\d{1,2}(?:\.\d{1,2})?)(?:px)?)\s+(-?(?:\d{1,2}(?:\.\d{1,2})?)(?:px)?)(?:\s+(\d{1,2}(?:\.\d{1,2})?(?:px)?))?(?:\s+(-?\d{1,2}(?:\.\d{1,2})?(?:px)?))?\s+(.+)$/.exec(list[i]);if(!m)return null;
  var ink=color(m[5],true);if(!ink)return null;var nums=[];
  for(var j=1;j<=4;j++){var raw=m[j]||'0',n=parseFloat(raw),limits=[[-16,16],[-16,16],[0,24],[-4,6]][j-1];if((n!==0&&!raw.endsWith('px'))||n<limits[0]||n>limits[1])return null;nums.push(String(n)+'px');}
  out.push(nums.join(' ')+' '+ink);
 }return out.join(', ');
}
function number(v,lo,hi,unit){var m=/^(\d+(?:\.\d{1,2})?)(px)?$/.exec(v);if(!m||(!m[2]&&unit==='px'&&+m[1]!==0)||(m[2]&&unit!== 'px'))return null;var n=+m[1];return n>=lo&&n<=hi?String(n)+(unit||''):null;}
function pxList(v,lo,hi){var parts=v.split(/\s+/);if(parts.length<1||parts.length>4)return null;var out=parts.map(function(p){return number(p,lo,hi,'px');});return out.every(function(x){return x!==null;})?out.join(' '):null;}
var cornerProps=['border-top-left-radius','border-top-right-radius','border-bottom-right-radius','border-bottom-left-radius'];
var surfaceProps=['background-image','box-shadow','font-weight'].concat(cornerProps);
var baseProps=['color','background-color','border-color','border-width','border-style','border-radius','padding','font-size','font-family','line-height','text-align'].concat(surfaceProps);
var edgeProps=['border-color','border-width','border-style','border-radius'];
var cards={redpacket:'.packet:not(.transfer)',transfer:'.packet.transfer',gift:'.ticket.gift-ticket',family:'.ticket.family',voice:'.voice-note',heart:'.inner-voice',image:'.paperpic',sticker:'.sticker-image',file:'.ticket.file-ticket',music:'.ticket.music-ticket',location:'.location-slip',anniversary:'.anniversary',narration:'.narration',poll:'.interaction-paper.mao-card-poll',chain:'.interaction-paper.mao-card-chain',card:'.b2-slip.mao-card-card',todo:'.b2-slip.mao-card-todo',momentShare:'.b2-slip.mao-card-momentShare',gameResult:'.b2-slip.mao-card-gameResult'};
var targets={my:{group:'detail',selector:'.msg.me > .msg-body[data-mao-text-bubble]',props:baseProps},them:{group:'detail',selector:'.msg.them > .msg-body[data-mao-text-bubble]',props:baseProps},'detail-name':{group:'detail',selector:'.chat-head .name',props:['color','font-size','font-family','text-align','font-weight']},'list-name':{group:'list',selector:'.conversation .name',props:['color','font-size','font-family','text-align','font-weight']},'list-item':{group:'list',selector:'.archive-swipe .conversation',props:edgeProps.concat(['background-color','padding'])},'list-preview':{group:'list',selector:'.conversation .preview',props:['color','font-size','font-family','font-weight']}};
Object.keys(cards).forEach(function(k){targets['card-'+k]={group:'detail',selector:cards[k],kind:k,props:k==='sticker'?['border-radius']:k==='image'?['background-color','border-color','border-width','border-radius','padding']:edgeProps.concat(['background-color','color','padding','font-size']).concat(k==='voice'?surfaceProps:[])};});
var aliases=Object.create(null);
function alias(names,ids){names.forEach(function(n){aliases[n]=ids;});}
alias(['.msg-body','#p-chat .msg-body'],['my','them']);
alias(['.msg.me .msg-body','.msg.me > .msg-body','.msg.me > .msg-body[data-mao-text-bubble]','#p-chat .msg.me .msg-body','#p-chat .msg.me > .msg-body','#p-chat .msg.me > .msg-body[data-mao-text-bubble]'],['my']);
alias(['.msg.them .msg-body','.msg.them > .msg-body','.msg.them > .msg-body[data-mao-text-bubble]','#p-chat .msg.them .msg-body','#p-chat .msg.them > .msg-body','#p-chat .msg.them > .msg-body[data-mao-text-bubble]'],['them']);
alias(['.chat-identity','.chat-head .name','.chat-identity .name','#chatName','#p-chat .chat-head .name','#p-chat .chat-identity'],['detail-name']);
alias(['.conversation .name','#p-home .conversation .name'],['list-name']);
alias(['.conversation','.archive-swipe .conversation','#p-home .conversation'],['list-item']);
alias(['.conversation .preview','#p-home .conversation .preview'],['list-preview']);
Object.keys(cards).forEach(function(k){alias([cards[k],'#p-chat '+cards[k]],['card-'+k]);});
alias(['.packet'],['card-redpacket','card-transfer']);
function property(v,p,t){var decorative=t===targets.my||t===targets.them||t.kind==='voice';if(p==='color'||p==='background-color'||p==='border-color')return color(v,decorative&&p!=='color');
 if(p==='background-image')return decorative?gradient(v):null;if(p==='box-shadow')return decorative?shadow(v):null;
 if(p==='font-weight'){var w={normal:'400',bold:'700'};return own.call(w,v)?w[v]:/^[4-7]00$/.test(v)?v:null;}
 if(cornerProps.indexOf(p)>=0)return number(v,0,36,'px');
 if(p==='border-width')return number(v,0,t.kind?5:4,'px');if(p==='border-style')return ['solid','dashed','dotted','double'].indexOf(v)>=0?v:null;
 if(p==='border-radius')return t.kind&&t.kind!=='voice'?number(v,0,36,'px'):pxList(v,0,36);if(p==='padding')return t.kind?number(v,t.kind==='image'?0:2,t.kind==='image'?16:22,'px'):pxList(v,2,28);
 if(p==='font-size')return number(v,9,24,'px');if(p==='line-height')return number(v,1.2,2.5,'');if(p==='text-align')return ['left','center','right'].indexOf(v)>=0?v:null;
 if(p==='font-family'){var f={'serif':'serif','sans-serif':'sans-serif','monospace':'monospace','songti sc':'"Songti SC",serif','simSun':'"SimSun",serif','courier new':'"Courier New",monospace','宋体':'"Songti SC","SimSun",serif'};if(Object.keys(f).some(function(k){return f[k]===v;}))return v;var x=v.replace(/^(['"])([^'"]+)\1$/,'$2').toLowerCase();if(x==='simsun')return '"SimSun",serif';return own.call(f,x)?f[x]:null;}return null;}
function error(source,at,msg){return {ok:false,error:'第 '+(source.slice(0,Math.max(0,at)).split('\n').length)+' 行：'+msg};}
function compile(source){if(typeof source!=='string'||!source.trim())return {ok:false,error:'CSS 内容为空'};if(source.length>MAX_SOURCE)return {ok:false,error:'CSS 超过 32K 字符限制'};
 var original=source,commentError=false;source=source.replace(/\/\*[\s\S]*?\*\//g,function(s){return s.replace(/[^\r\n]/g,' ');});
 if(source.indexOf('/*')>=0||source.indexOf('*/')>=0)commentError=true;
 if(commentError)return error(original,Math.max(source.indexOf('/*'),source.indexOf('*/')),'注释未闭合');
 var forbidden=/[\\@<\u0000-\u0008\u000B\u000C\u000E-\u001F]/.exec(source);if(forbidden)return error(original,forbidden.index,'不允许转义、HTML、@规则或控制字符');
 var end=source.length,pos=0,rules=Object.create(null),count=0,ruleCount=0;
 while(pos<end){while(/\s/.test(source.charAt(pos))&&pos<end)pos++;if(pos>=end)break;
  if(++ruleCount>MAX_RULES)return error(original,pos,'规则数量超过限制');
  var start=pos,open=source.indexOf('{',pos),close=open<0?-1:source.indexOf('}',open+1);if(open<0||close<0)return error(original,pos,'缺少规则花括号');
  var selector=source.slice(pos,open).trim(),body=source.slice(open+1,close);if(/[{}]/.test(selector+body))return error(original,pos,'不允许嵌套规则');
  var ids=[];var selectors=selector.split(',');for(var i=0;i<selectors.length;i++){var s=selectors[i].trim().replace(/\s+/g,' ').replace(/\s*>\s*/g,' > ');if(!own.call(aliases,s))return error(original,start,'不支持的选择器 '+s.slice(0,80));aliases[s].forEach(function(id){if(ids.indexOf(id)<0)ids.push(id);});}
  var ds=body.split(';'),n=0;for(var j=0;j<ds.length;j++){var d=ds[j].trim();if(!d)continue;if(++n>MAX_DECLS)return error(original,open+1,'声明数量超过限制');var p=d.indexOf(':');if(p<1)return error(original,open+1,'声明缺少冒号');var prop=d.slice(0,p).trim().toLowerCase(),value=d.slice(p+1).trim();
   if(!value||value.length>(['background','background-image','box-shadow'].indexOf(prop)>=0?280:100)||/[!{}]/.test(value))return error(original,open+1,'不允许空值、!important 或复杂声明');
   var pieces={};if(prop==='background')pieces[/^linear-gradient\(/i.test(value)?'background-image':'background-color']=value;else if(prop==='border'){var tokens=/^(\S+)\s+(\S+)\s+(.+)$/.exec(value);if(!tokens)return error(original,open+1,'边框请使用 1px solid #AABBCC 或独立属性');pieces['border-width']=tokens[1];pieces['border-style']=tokens[2];pieces['border-color']=tokens[3];}else pieces[prop]=value;
   var ps=Object.keys(pieces);for(var k=0;k<ids.length;k++){var id=ids[k],t=targets[id];if(!rules[id])rules[id]=Object.create(null);for(var z=0;z<ps.length;z++){var key=ps[z];if(t.props.indexOf(key)<0)return error(original,open+1,'该组件不支持属性 '+key);var safe=property(pieces[key],key,t);if(safe===null)return error(original,open+1,'不支持的 '+key+' 值或超出范围');
    /* CSS shorthand radius resets earlier per-corner values. Preserve
     * effective map even when canonical output is ordered alphabetically. */
    if(key==='border-radius')cornerProps.forEach(function(c){delete rules[id][c];});
    if(prop==='background'&&t.props.indexOf('background-image')>=0){if(key==='background-color')rules[id]['background-image']='none';else rules[id]['background-color']='#00000000';count++;}
    rules[id][key]=safe;count++;}}
  }if(!n)return error(original,open+1,'规则没有有效声明');pos=close+1;
 }
 return count?{ok:true,count:count,rules:JSON.parse(JSON.stringify(rules))}:{ok:false,error:'没有可应用的 CSS 声明'};
}
/* Work packages never carry original CSS, comments, arbitrary names embedded
 * in a selector/value, or repeated declarations. Serialize only the compiler's
 * normalized output through the fixed target table, then independently reparse.
 * Using explicit per-target selectors preserves the effective declaration map. */
function canonical(source){var result=compile(source);if(!result.ok)return result;
 var rows=[];Object.keys(result.rules).sort().forEach(function(id){var target=targets[id],rules=result.rules[id];if(!target)return;rows.push(target.selector+' {\n'+Object.keys(rules).sort(function(a,b){if(a==='border-radius'&&cornerProps.indexOf(b)>=0)return -1;if(b==='border-radius'&&cornerProps.indexOf(a)>=0)return 1;return a<b?-1:a>b?1:0;}).map(function(p){return '  '+p+': '+rules[p]+';';}).join('\n')+'\n}');});
 var text=rows.join('\n'),checked=compile(text);if(!checked.ok)return {ok:false,error:'安全样式规范化失败：'+checked.error};
 function signature(r){return JSON.stringify(Object.keys(r).sort().map(function(id){return [id,Object.keys(r[id]).sort().map(function(p){return [p,r[id][p]];})];}));}
 if(signature(result.rules)!==signature(checked.rules))return {ok:false,error:'安全样式规范化后规则不一致'};
 var globalOnly=Object.keys(checked.rules).some(function(id){return targets[id].group==='list';});return {ok:true,source:text,rules:checked.rules,count:checked.count,globalOnly:globalOnly,scopeTypes:globalOnly?['global']:['global','role','group']};
}
var TEMPLATE='/* 深度 CSS：保存后明确应用，不影响交易和消息内容。\n普通文字及语音气泡可选：background: linear-gradient(135deg, #F7F7F788, rgba(233,233,233,.65));\nbox-shadow: 0 2px 8px #00000020; font-weight: 600; border-bottom-right-radius: 4px;\n图片、角标及头像框在工作台独立素材区域设置。 */\n.msg.me .msg-body { background-color: #E9E9E9; color: #222222; border: 1px solid #B0B0B0; border-radius: 10px; }\n.msg.them .msg-body { background-color: #F7F7F7; color: #333333; border-radius: 4px; }\n.chat-identity { text-align: center; }\n.conversation .name { text-align: left; }\n.packet:not(.transfer) { border-color: #886060; border-width: 1px; border-style: solid; background-color: #F7F7F7; }';
function ready(){var a=g.__MAO_ACCOUNT_SCOPE__;if(!a||a.ready!==true||typeof a.accountId!=='string'||!a.accountId)return false;var m=doc&&doc.querySelector&&doc.querySelector('meta[name="mao-account-id"]');return !m||String(m.content||'').trim()===a.accountId;}
function scope(type,id){if(type==='global')return {type:'global',id:''};if(['role','group'].indexOf(type)<0||typeof id!=='string'||!id||id!==id.trim()||id.length>256||['__proto__','constructor','prototype','global','all'].indexOf(id)>=0)return null;return {type:type,id:id};}
function validTarget(t){if(!t)return false;if(t.type==='global')return true;try{var entries=JSON.parse(g.localStorage.getItem(t.type==='role'?'ai_custom_characters':'phone_groups')||'[]');return Array.isArray(entries)&&entries.some(function(e){return e&&String(e.id)===t.id;});}catch(_){return false;}}
var cachedRaw,cachedAccount,cachedData;
function read(){if(!ready())return null;try{var raw=g.localStorage.getItem(KEY),a=g.__MAO_ACCOUNT_SCOPE__.accountId;if(raw===cachedRaw&&a===cachedAccount)return cachedData;var data=raw===null?{v:1,rows:[]}:JSON.parse(raw),seen=new Set();if(raw&&raw.length>MAX_TOTAL||!data||data.v!==1||!Array.isArray(data.rows)||data.rows.length>MAX_ROWS)throw Error('bad state');
  data.rows.forEach(function(r){var t=r&&scope(r.type,r.id),sig=t&&t.type+'\u0000'+t.id;if(!t||r.id!==t.id||seen.has(sig)||typeof r.enabled!=='boolean'||typeof r.name!=='string'||r.name.length>80||typeof r.source!=='string'||r.source.length>MAX_SOURCE||(r.enabled&&(!r.name||!r.source)))throw Error('bad row');seen.add(sig);});
  cachedAccount=a;cachedRaw=raw;cachedData=data;return data;
 }catch(_){cachedRaw=undefined;cachedData=null;return null;}}
function entry(type,id){var t=scope(type,id),data=read();if(!t||!data)return null;var r=data.rows.find(function(x){return x.type===t.type&&x.id===t.id;});return r?Object.assign({},r,{css:r.source}):null;}
function persist(rows){if(!ready())return {ok:false,error:'当前账号未就绪'};try{var raw=JSON.stringify({v:1,rows:rows});if(raw.length>MAX_TOTAL||rows.length>MAX_ROWS)return {ok:false,error:'启用配置数量或容量超过限制'};g.localStorage.setItem(KEY,raw);if(g.localStorage.getItem(KEY)!==raw)return {ok:false,error:'配置保存未完成'};cachedRaw=undefined;g.dispatchEvent(new g.CustomEvent('mao:custom-css-change'));return {ok:true};}catch(_){return {ok:false,error:'配置保存失败，请检查存储空间'};}}
function activate(type,id,name,source){var t=scope(type,id),data=read(),label=String(name||'').trim(),result=compile(source);if(!result.ok)return result;if(t&&t.type!=='global'&&Object.keys(result.rules).some(function(k){return targets[k].group==='list';}))return {ok:false,error:'聊天首页样式请在聊天全局范围应用'};if(!data||!validTarget(t)||!label||label.length>80)return {ok:false,error:'账号、目标或预设名称无效'};
 var rows=data.rows.filter(function(r){return r.type!==t.type||r.id!==t.id;});rows.push({type:t.type,id:t.id,enabled:true,name:label,source:source});return persist(rows);}
/* Read-only package preflight: the source is canonicalized again even for
 * imported packages. Caller owns any larger transactional write/rollback. */
function preparePackageRow(type,id,name,source){var t=scope(type,id),data=read(),label=typeof name==='string'?name.trim():'',result=canonical(source);
 if(!result.ok)return result;if(type==='global'&&id!==''&&id!==undefined&&id!==null)return {ok:false,error:'全局作用范围不包含角色编号'};
 if(!data||!validTarget(t)||!label||label.length>80)return {ok:false,error:'账号、目标或预设名称无效'};
 if(t.type!=='global'&&Object.keys(result.rules).some(function(k){return targets[k].group==='list';}))return {ok:false,error:'聊天首页样式请在聊天全局范围应用'};
 var row={type:t.type,id:t.id,enabled:true,name:label,source:result.source};
 var rows=data.rows.filter(function(r){return r.type!==t.type||r.id!==t.id;});rows.push(row);
 var next=JSON.stringify({v:1,rows:rows});if(rows.length>MAX_ROWS||next.length>MAX_TOTAL)return {ok:false,error:'启用配置数量或容量超过限制'};
 // Only for a same-account atomic transaction; raw/next are never portable package fields.
 return {ok:true,row:row,rules:result.rules,count:result.count,globalOnly:result.globalOnly,scopeTypes:result.scopeTypes,value:{key:KEY,raw:cachedRaw,next:next}};
}
function stop(type,id){var t=scope(type,id),data=read();if(!t||!data)return {ok:false,error:'作用范围不可用'};var rows=data.rows.filter(function(r){return r.type!==t.type||r.id!==t.id;});if(t.type!=='global'){var r=entry(type,id);rows.push({type:t.type,id:t.id,enabled:false,name:r?r.name:'',source:r?r.source:''});}return persist(rows);}
function inherit(type,id){var t=scope(type,id),data=read();if(!t||!data||t.type==='global')return {ok:false,error:'该范围无法跟随全局'};return persist(data.rows.filter(function(r){return r.type!==t.type||r.id!==t.id;}));}
function resolve(type,id){var global=entry('global',''),r=type==='global'?global:entry(type,id);var out={};if(r&&!r.enabled)return {ok:true,count:0,rules:{}};var layers=type==='global'?[global]:[global,r];for(var i=0;i<layers.length;i++){var item=layers[i];if(!item||!item.enabled)continue;var result=compile(item.source);if(!result.ok)return result;Object.keys(result.rules).forEach(function(k){var layer=result.rules[k],prior=Object.assign({},out[k]||{});if(own.call(layer,'border-radius'))cornerProps.forEach(function(c){delete prior[c];});out[k]=Object.assign(prior,layer);});}return {ok:true,count:Object.keys(out).length,rules:out};}
function applyPreset(p,t,id){if(!p||typeof p!=='object')return {ok:false,error:'预设无效'};return activate(t,id,p.name,p.css);}
/* Runtime uses trusted rules generated from the constant target/field maps only. */
var propsMap={'background-color':'background','color':'color','border-color':'borderColor','border-width':'borderWidth','border-style':'borderStyle','border-radius':'radius','padding':'padding','font-size':'fontSize'};
function token(id,p){return id+'-'+p;}
function trustedRule(panel,id,p,sel,value){var tag=token(id,p);return '#'+panel+'.active[data-mao-css-live][data-mao-css-live][data-mao-css-live~="'+tag+'"] '+sel+'{'+(value||p+':var(--mao-deep-'+tag+')')+'}';}
var styleReady=false;function ensureStyles(){if(styleReady||!doc)return;var s=doc.createElement('style'),lines=[];s.id='mao-deep-css-scoped';Object.keys(targets).forEach(function(id){var t=targets[id],panel=t.group==='list'?'p-home':'p-chat';t.props.forEach(function(p){lines.push(trustedRule(panel,id,p,t.selector));if(t.kind==='heart'){var tag=token(id,p);lines.push('html[data-mao-css-live-heart][data-mao-css-live-heart~="'+tag+'"] #overlay.active #specialVoice{'+p+':var(--mao-deep-'+tag+')}');}if(p==='text-align'&&id==='detail-name'){lines.push(trustedRule(panel,id,p,'.chat-identity','justify-self:var(--mao-deep-'+token(id,p)+');text-align:var(--mao-deep-'+token(id,p)+')'));lines.push(trustedRule(panel,id,p,'.chat-identity .status'));}if(p==='text-align'&&id==='list-name')lines.push(trustedRule(panel,id,p,'.conversation .data>span:first-child','justify-content:var(--mao-deep-list-name-justify)'));});
 if(t.kind==='redpacket'||t.kind==='transfer'){['amount','status'].forEach(function(k){var sels=k==='amount'?[t.selector+' .amount']:[t.selector+' .pfoot',t.selector+' .pfoot>span'];sels.forEach(function(sel){lines.push(trustedRule(panel,id,k+'-guard',sel,'color:var(--mao-deep-'+token(id,k+'-guard')+');background-color:var(--mao-deep-'+token(id,'payment-paper')+')'));lines.push('#phone[data-mao-chat-gray-active="1"] '+trustedRule(panel,id,k+'-guard',sel,'color:var(--mao-deep-'+token(id,k+'-gray-guard')+')'));});});}
 });s.textContent=lines.join('\n');doc.head.appendChild(s);styleReady=true;}
var panel=null,routeObserver=null,last='',keys=[],runtime=null,installed=false,away=false;
function clear(){if(panel){keys.forEach(function(k){panel.style.removeProperty('--mao-deep-'+k);if(k.indexOf('card-heart-')===0)doc.documentElement.style.removeProperty('--mao-deep-'+k);});panel.removeAttribute('data-mao-css-live');}if(doc)doc.documentElement.removeAttribute('data-mao-css-live-heart');keys=[];last='';}
function setPanel(next){if(panel===next)return;clear();if(routeObserver)routeObserver.disconnect();routeObserver=null;panel=next;}
function activeRoute(){return !!(panel&&panel.classList.contains('active')&&panel.getAttribute('aria-hidden')!=='true'&&!doc.hidden&&!away&&ready());}
function guardColor(v,bg,gray){function luminance(h){h=color(h)||'#000000';var rgb=[1,3,5].map(function(i){return parseInt(h.slice(i,i+2),16)/255;});if(gray){var mono=rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;rgb=[mono,mono,mono];}return rgb.reduce(function(sum,x,j){return sum+[.2126,.7152,.0722][j]*(x<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4));},0);}var b=luminance(bg),c=luminance(v),ratio=(Math.max(b,c)+.05)/(Math.min(b,c)+.05);return ratio>=4.5?color(v):((b+.05)/.05>=1.05/(b+.05)?'#000000':'#FFFFFF');}
function computed(result,active,group){var values={};Object.keys(result.rules).forEach(function(id){var t=targets[id],r=result.rules[id];if(!t||t.group!==group)return;
 if(t.kind){var api=g.MaoMessageCardStyle;if(!api)return;var old=api.resolve(t.kind,active.type,active.id)||api.defaults(t.kind),merged=Object.assign({},old);Object.keys(r).forEach(function(p){var field=propsMap[p],value=r[p];if(t.kind==='voice'&&surfaceProps.indexOf(p)>=0){values[token(id,p)]=value;return;}if(!field||!api.types[t.kind].fields[field])return;merged[field]=/^(?:border-width|border-radius|padding|font-size)$/.test(p)?parseFloat(value):value;if(p==='background-color')merged.opacity=100;values[token(id,p)]=value;});
  if((t.kind==='redpacket'||t.kind==='transfer')&&(own.call(r,'background-color')||own.call(r,'color'))){var safe=api.variables(t.kind,Object.assign({},merged,{opacity:100}));values[token(id,'amount-guard')]=guardColor(safe['--mao-card-'+t.kind+'-amount-color'],merged.background);values[token(id,'status-guard')]=guardColor(safe['--mao-card-'+t.kind+'-status-color'],merged.background);values[token(id,'amount-gray-guard')]=guardColor(values[token(id,'amount-guard')],merged.background,true);values[token(id,'status-gray-guard')]=guardColor(values[token(id,'status-guard')],merged.background,true);values[token(id,'payment-paper')]=merged.background;}
 }else{Object.keys(r).forEach(function(p){values[token(id,p)]=r[p];});if(id==='list-name'&&r['text-align'])values['list-name-justify']={left:'flex-start',center:'center',right:'flex-end'}[r['text-align']];}
 });return values;}
function refresh(){if(!doc)return;var path=String(g.location.pathname||''),group=/\/chat\/v21\/home\.html$/.test(path)?'list':/\/chat\/v21\/r21\.html$/.test(path)?'detail':null;if(!group)return;
 var active=group==='list'?{type:'global',id:''}:runtime&&runtime.current&&runtime.current();var next=doc.getElementById(group==='list'?'p-home':'p-chat');setPanel(next);
 if(!ready()||!active||!panel||doc.hidden||away){clear();if(routeObserver)routeObserver.disconnect();routeObserver=null;return;}
 var t=scope(active.type,String(active.id||''));if(!t){clear();if(routeObserver)routeObserver.disconnect();routeObserver=null;return;}
 var data=read(),raw=cachedRaw||'',cardRaw=null;try{if(group==='detail'&&g.MaoMessageCardStyle)cardRaw=g.localStorage.getItem(g.MaoMessageCardStyle.KEY);}catch(_){}var sig=JSON.stringify([g.__MAO_ACCOUNT_SCOPE__.accountId,group,t,raw,cardRaw]);
 if(!data||!data.rows.some(function(r){return r.enabled&&(r.type==='global'||r.type===t.type&&r.id===t.id); })){clear();if(routeObserver)routeObserver.disconnect();routeObserver=null;return;}
 if(!routeObserver&&g.MutationObserver){routeObserver=new g.MutationObserver(refresh);routeObserver.observe(panel,{attributes:true,attributeFilter:['class','aria-hidden']});}
 if(!activeRoute()){clear();return;}if(last===sig)return;var result=resolve(t.type,t.id);if(!result.ok){clear();return;}var values=computed(result,t,group);keys.forEach(function(k){if(!own.call(values,k)){panel.style.removeProperty('--mao-deep-'+k);if(k.indexOf('card-heart-')===0)doc.documentElement.style.removeProperty('--mao-deep-'+k);}});keys=Object.keys(values);if(keys.length){ensureStyles();keys.forEach(function(k){panel.style.setProperty('--mao-deep-'+k,values[k]);if(k.indexOf('card-heart-')===0)doc.documentElement.style.setProperty('--mao-deep-'+k,values[k]);});panel.setAttribute('data-mao-css-live',keys.join(' '));}else panel.removeAttribute('data-mao-css-live');var heart=keys.filter(function(k){return k.indexOf('card-heart-')===0;});if(heart.length)doc.documentElement.setAttribute('data-mao-css-live-heart',heart.join(' '));else doc.documentElement.removeAttribute('data-mao-css-live-heart');last=sig;
}
function install(rt){if(rt)runtime=rt;if(installed){refresh();return;}if(!doc)return;installed=true;g.addEventListener('mao:conversation-open',refresh);g.addEventListener('mao:custom-css-change',refresh);g.addEventListener('mao:message-card-style-change',refresh);g.addEventListener('pageshow',function(){away=false;refresh();});g.addEventListener('pagehide',function(){away=true;clear();if(routeObserver)routeObserver.disconnect();routeObserver=null;});doc.addEventListener('visibilitychange',refresh);g.addEventListener('storage',function(e){var s=g.__MAO_ACCOUNT_SCOPE__,k=e.key,p=s&&s.accountId?'__mao_account_v1__'+encodeURIComponent(s.accountId)+'__':'';var card=g.MaoMessageCardStyle&&g.MaoMessageCardStyle.KEY;if(k===null||k===KEY||k===p+KEY||card&&(k===card||k===p+card))refresh();});refresh();}
var api=Object.freeze({KEY:KEY,TEMPLATE:TEMPLATE,compile:compile,canonical:canonical,preparePackageRow:preparePackageRow,activate:activate,applyPreset:applyPreset,stop:stop,inherit:inherit,entry:entry,resolve:resolve,install:install,refresh:refresh});g.MaoBeautyCSS=api;g.MaoBeautyCssLive=api;
if(doc&&g.location&&/\/chat\/v21\/home\.html$/.test(g.location.pathname)){if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',function(){install();},{once:true});else install();g.addEventListener('load',refresh,{once:true});}
})(typeof window!=='undefined'?window:globalThis);
