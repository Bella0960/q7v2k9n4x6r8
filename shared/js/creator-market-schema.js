/* Shared strict data contract: not an upload of an account export or raw application state.
 * Never interprets markup, source code, CSS, HTML or regular expressions. */
(function(g){'use strict';
const types=['theme','bubble','worldbook','persona','sticker'];
const RIGHTS='creator-market-qa-v1', own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function keys(v,allowed,required=[]){return obj(v)&&Object.keys(v).every(k=>allowed.includes(k))&&required.every(k=>own(v,k));}
function text(v,max,required=true) {
  if(typeof v!=='string')throw Error('文本格式无效');
  const s=v.trim();
  if((required&&!s)||s.length>max||/[<>\u0000-\u0008\u000B-\u001F\u007F]/.test(s))throw Error('请填写长度有效的纯文本，不含标记或控制字符');
  // Conservative obvious-secret/link exclusion, not a promise of PII detection.
  if(/(?:https?:\/\/|www\.|data:|javascript:|file:|blob:|-----BEGIN |\b(?:sk|pk|api)[_-][a-z\d_-]{16,}|\b(?:api[_ -]?key|secret|token|authorization)\s*[:=]|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|\b1[3-9]\d{9}\b|MAO-[A-Z0-9]{12,24})/i.test(s))throw Error('发现外部链接、可能的凭据或个人联系信息，请删除后重新预览');
  return s;
}
function scalarStyle(part,v){
  const api=g.MAOMAOThemeStudio, spec=api&&api.SPECS[part];
  const fields=spec?Object.keys(spec):[], optional=part==='list'?api?.homeOptional||[]:[];
  if(!spec||!keys(v,fields,fields.filter(k=>!optional.includes(k))))throw Error('主题仅接收完整的已支持样式参数');
  for(const [k,x] of Object.entries(v)){
    const f=spec[k];
    if(f[0]==='color'&&typeof x==='string'&&/^#[\da-f]{6}$/i.test(x))continue;
    if(f[0]==='number'&&typeof x==='number'&&Number.isFinite(x)&&x>=f[2]&&x<=f[3])continue;
    if(f[0]==='choice'&&f[2].includes(x))continue;
    if(f[0]==='label'&&api.labelValue(k,x)!==null){text(x,2*f[2],false);continue;} // runtime limits Unicode code points; market also rejects identifying text
    if(f[0]==='asset'&&x==='')continue;
    throw Error('主题含无效字段或附件；此阶段仅接收纯样式');
  }
  return api.clean(part,v);
}
function bubble(v){
  const api=g.MaoBubbleStyle;
  if(!keys(v,['values','extras'],['values','extras'])||!obj(v.values)||!obj(v.extras)||!api)throw Error('气泡格式无效');
  const values=api.normalize(v.values),extras=api.normalizeExtras(v.extras);
  if(!values||!extras||!keys(v.values,Object.keys(values),Object.keys(values))||!keys(v.extras,Object.keys(extras),Object.keys(extras)))throw Error('气泡含未支持参数');
  return {values,extras};
}
function validatePayload(category,v){
  if(category==='bubble')return bubble(v);
  if(category==='theme'){
    if(!keys(v,['list','detail','bubble'])||!Object.keys(v).length||(!own(v,'list')&&!own(v,'detail')))throw Error('纯样式主题仅支持列表、详情和气泡');
    const out={};
    for(const k of Object.keys(v))out[k]=k==='bubble'?bubble(v[k]):scalarStyle(k,v[k]);
    return out;
  }
  if(category==='persona'){
    if(!keys(v,['name','persona','tone','appearanceDescription','styleKeywords'],['name','persona','tone','appearanceDescription','styleKeywords']))throw Error('人设只能分享所列纯文本字段');
    return {name:text(v.name,48),persona:text(v.persona,6000),tone:text(v.tone,500,false),appearanceDescription:text(v.appearanceDescription,1000,false),styleKeywords:text(v.styleKeywords,300,false)};
  }
  if(category==='worldbook'){
    if(!keys(v,['title','entries'],['title','entries'])||!Array.isArray(v.entries)||v.entries.length<1||v.entries.length>16)throw Error('世界书需含1至16个纯文本条目');
    const entries=v.entries.map(e=>{
      if(!keys(e,['name','content','keywords'],['name','content','keywords'])||!Array.isArray(e.keywords)||e.keywords.length<1||e.keywords.length>10)throw Error('每条世界书须有1至10个字面关键词');
      return {name:text(e.name,48),content:text(e.content,1200),keywords:e.keywords.map(k=>text(k,30))};
    });
    return {title:text(v.title,48),entries};
  }
  throw Error('资源类型尚未开放');
}
function validateSubmission(v){
  if(!keys(v,['category','title','description','authorLabel','payload','agreement','rightsVersion'],['category','title','description','authorLabel','payload','agreement','rightsVersion'])||!types.includes(v.category)||v.agreement!==true||v.rightsVersion!==RIGHTS)throw Error('请选择开放类型并明确确认当前分享授权');
  return {category:v.category,title:text(v.title,48),description:text(v.description,180,false),authorLabel:text(v.authorLabel,24),payload:validatePayload(v.category,v.payload),agreement:true,rightsVersion:RIGHTS};
}
function isMedia(category,payload){return category==='sticker'||category==='theme'&&obj(payload)&&payload.format==='mao-theme-package';}
async function validatePayloadAsync(category,payload,title){
 if(!isMedia(category,payload))return validatePayload(category,payload);
 if(!g.MaoCreatorMarketMedia)throw Error('媒体资源校验模块未就绪');
 return g.MaoCreatorMarketMedia.validate(category,payload,text(title,48));
}
async function validateSubmissionAsync(v,allowMedia){
 if(!keys(v,['category','title','description','authorLabel','payload','agreement','rightsVersion'],['category','title','description','authorLabel','payload','agreement','rightsVersion'])||!types.includes(v.category)||v.agreement!==true||v.rightsVersion!==RIGHTS)throw Error('请选择开放类型并明确确认当前分享授权');
 if(isMedia(v.category,v.payload)&&allowMedia!==true)throw Error('带图资源尚未开放');
 const title=text(v.title,48);
 return {category:v.category,title,description:text(v.description,180,false),authorLabel:text(v.authorLabel,24),payload:await validatePayloadAsync(v.category,v.payload,title),agreement:true,rightsVersion:RIGHTS};
}
g.MaoCreatorMarketSchema=Object.freeze({types:Object.freeze(types),RIGHTS,validatePayload,validateSubmission,validatePayloadAsync,validateSubmissionAsync,isMedia,text});
})(typeof window==='undefined'?globalThis:window);
