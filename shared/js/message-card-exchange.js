/* Portable, versioned style code for one real component. The same typed
 * validator used by the chat runtime validates both directions. Asset IDs,
 * account/role/group IDs, message bodies and transaction metadata never cross
 * this boundary. No storage, network, or application side effects here. */
(function(g){'use strict';
if(g.MaoMessageCardExchange)return;
var FORMAT='mao-message-card-style',VERSION=1,LIMIT=16384,OWN=Object.prototype.hasOwnProperty;
function record(x){return x!==null&&typeof x==='object'&&!Array.isArray(x);}
function api(){return g.MaoMessageCardStyle;}
function schema(kind){var a=api();return a&&typeof kind==='string'&&OWN.call(a.types,kind)?a.types[kind].fields:null;}
function portableKeys(fields){return Object.keys(fields).filter(function(k){return fields[k][0]!=='asset';});}
function failure(message){return {ok:false,error:message};}
function encode(kind,draft){var fields=schema(kind),a=api();if(!fields||!record(draft))return failure('组件类型或草稿无效。');
 var full=a.clean(kind,draft);if(!full)return failure('当前参数不符合组件范围，未导出。');
 var values={};portableKeys(fields).forEach(function(k){values[k]=full[k];});
 var source=JSON.stringify({format:FORMAT,version:VERSION,kind:kind,values:values},null,2)+'\n';
 return {ok:true,source:source,kind:kind,filename:'mao-message-'+kind+'.json'};
}
// A single fixed CSS-like rule is an authorable alias for the exact typed
// local layer. It never gets inserted into a stylesheet. Images remain
// independently bound by the owner through the verified local picker.
function isFrameKind(kind){return kind==='myAvatarFrame'||kind==='partnerAvatarFrame';}
function cssProps(kind){var a=api();if(!a)return null;
 if(isFrameKind(kind))return {
  '--mao-frame-opacity':['imageOpacity','%'],'--mao-frame-scale':['imageScale','%'],
  '--mao-frame-x':['imageX','%'],'--mao-frame-y':['imageY','%'],
  '--mao-avatar-shape':['avatarShape','enum'],'--mao-avatar-scale':['avatarScale','%'],
  '--mao-frame-hole':['holeMode','enum'],'--mao-frame-hole-size':['holeSize','%'],
  '--mao-frame-color':['frameColor','enum'],'--mao-frame-width':['frameWidth','px']
 };
 if(!a.isLayer?.(kind))return null;
 return a.isSlice(kind)?{
  '--mao-slice-opacity':['imageOpacity','%'],'--mao-slice-cut':['slicePct','%'],
  '--mao-slice-edge':['edgePx','px'],'--mao-slice-outside':['outsidePx','px'],'--mao-slice-fill':['fillMode','enum'],
  '--mao-slice-base':['baseMode','enum'],'--mao-slice-base-color':['baseColor','enum'],'--mao-slice-base-opacity':['baseOpacity','%'],'--mao-slice-base-radius':['baseRadius','px']
 }:{'--mao-sticker-opacity':['imageOpacity','%'],'--mao-sticker-anchor':['anchor','enum'],
 '--mao-sticker-size':['sizePx','px'],'--mao-sticker-x':['offsetX','px'],'--mao-sticker-y':['offsetY','px']};
}
function cssSelector(kind){return '[data-mao-'+(isFrameKind(kind)?'frame':'layer')+'-kind="'+kind+'"]';}
function encodeCSS(kind,draft){var props=cssProps(kind),a=api(),v=a?.clean(kind,draft);if(!props||!v)return failure('该组件没有独立图层 CSS。');
 return {ok:true,kind:kind,filename:'mao-'+(isFrameKind(kind)?'frame':'layer')+'-'+kind+'.css',source:'/* 仅当前本地组件：图片通过上传按钮绑定。 */\n'+cssSelector(kind)+' {\n'+Object.keys(props).map(function(k){var spec=props[k];return '  '+k+': '+v[spec[0]]+(spec[1]==='enum'?'':spec[1])+';';}).join('\n')+'\n}\n'};
}
function decodeCSS(kind,source,base){var props=cssProps(kind),a=api();if(!props)return failure('仅头像框、独立贴纸及九宫格图层支持此 CSS 格式。');
 var plain=source.replace(/\/\*[\s\S]*?\*\//g,'').trim(),i=plain.indexOf('{'),end=plain.lastIndexOf('}');
 if(i<0||end!==plain.length-1||plain.slice(0,i).trim()!==cssSelector(kind)||/[{}@<>\\]/.test(plain.slice(i+1,end)))return failure('只接受当前图层的固定选择器和参数；不支持任意规则、链接或脚本。');
 var values={},seen=new Set();
 for(var line of plain.slice(i+1,end).split(';')){line=line.trim();if(!line)continue;var m=/^(--[a-z-]+)\s*:\s*(\S+)$/.exec(line);if(!m||!OWN.call(props,m[1])||seen.has(m[1]))return failure('含不支持或重复的 CSS 图层参数。');seen.add(m[1]);
  var spec=props[m[1]],v=m[2];if(spec[1]!=='enum'){if(!v.endsWith(spec[1]))return failure('CSS 数值单位不正确。');var number=v.slice(0,-spec[1].length);if(!/^-?\d+(?:\.\d{1,2})?$/.test(number))return failure('CSS 数值格式错误。');v=Number(number);}values[spec[0]]=v;
 }
 if(!seen.size)return failure('代码中没有可导入的图层参数。');
 var cleanBase=a.clean(kind,base),next=cleanBase&&a.clean(kind,Object.assign({},cleanBase,values));return next?{ok:true,values:next,count:seen.size}:failure('图层参数格式错误或超出允许范围，未覆盖草稿。');
}
function decode(kind,source,base){var fields=schema(kind),a=api();if(!fields||!record(base))return failure('组件类型或草稿无效。');
 // Only the generated code format is accepted. Plain CSS, arbitrary objects,
 // unknown fields, embedded media, selectors, IDs, and prototype keys are not.
 if(typeof source!=='string'||!source.trim()||source.length>LIMIT)return failure('请输入不超过 16 KiB 的有效样式代码。');
 if(typeof g.TextEncoder==='function'&&new g.TextEncoder().encode(source).length>LIMIT)return failure('样式代码超过 16 KiB，未导入。');
 if(cssProps(kind)&&!source.trim().startsWith('{'))return decodeCSS(kind,source,base);
 var parsed;try{parsed=JSON.parse(source);}catch(_){return failure('样式代码不是有效 JSON，请检查括号和引号。');}
 if(!record(parsed)||Object.keys(parsed).length!==4||!['format','version','kind','values'].every(function(k){return OWN.call(parsed,k);})||parsed.format!==FORMAT||parsed.version!==VERSION||!record(parsed.values))return failure('不是此工作台支持的样式代码格式。');
 if(parsed.kind!==kind)return failure('组件类型不匹配，请先选择对应组件。');
 var incoming=Object.keys(parsed.values),allowed=portableKeys(fields);if(!incoming.length)return failure('代码中没有可导入的样式参数。');
 if(incoming.some(function(k){return !allowed.includes(k);}))return failure('含不支持的字段；图片、素材引用和个人资料不能导入。');
 // Import edits only the fields named in the source; all omitted fields and
 // local-only image references are retained exactly in this selected draft.
 var cleanBase=a.clean(kind,base);if(!cleanBase)return failure('当前草稿无效，未覆盖参数。');
 var next=Object.assign({},cleanBase);incoming.forEach(function(k){next[k]=parsed.values[k];});
 var values=a.clean(kind,next);if(!values)return failure('参数格式错误或超出允许范围，未覆盖草稿。');
 return {ok:true,values:values,count:incoming.length};
}
g.MaoMessageCardExchange=Object.freeze({FORMAT:FORMAT,VERSION:VERSION,LIMIT:LIMIT,encode:encode,encodeCSS:encodeCSS,supportsCSS:function(kind){return !!cssProps(kind);},decode:decode});
})(typeof window==='undefined'?globalThis:window);
