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
function decode(kind,source,base){var fields=schema(kind),a=api();if(!fields||!record(base))return failure('组件类型或草稿无效。');
 // Only the generated code format is accepted. Plain CSS, arbitrary objects,
 // unknown fields, embedded media, selectors, IDs, and prototype keys are not.
 if(typeof source!=='string'||!source.trim()||source.length>LIMIT)return failure('请输入不超过 16 KiB 的有效样式代码。');
 if(typeof g.TextEncoder==='function'&&new g.TextEncoder().encode(source).length>LIMIT)return failure('样式代码超过 16 KiB，未导入。');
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
g.MaoMessageCardExchange=Object.freeze({FORMAT:FORMAT,VERSION:VERSION,LIMIT:LIMIT,encode:encode,decode:decode});
})(typeof window==='undefined'?globalThis:window);
