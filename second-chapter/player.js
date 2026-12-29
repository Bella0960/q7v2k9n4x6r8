import {origins,readOrigins} from './origins.js';
// World-local player sheet. Explicit projection keeps author notes out of model requests.
function field(value,label,max,required=false){
  if(value==null)value='';
  if(typeof value!=='string'||value.length>max)throw Error(label+'格式或长度不符合要求');
  if(required&&!value.trim())throw Error('请填写'+label);
  return value.trim();
}
export function playerSheet(data){
  return {
    ...(data?.origins===undefined?{}:{origins:origins(data.origins)}),
    name:field(data?.name,'本世界姓名',100,true),
    cover:field(data?.cover,'公开身份',1000,true),
    address:field(data?.address,'称呼',100),
    background:field(data?.background,'公开身世',1000),
    skills:field(data?.skills,'公开能力',500),
    trueIdentity:field(data?.trueIdentity,'隐藏身份',1000),
    intention:field(data?.intention,'私人目标',1000),
    privateKnowledge:field(data?.privateKnowledge,'私人情报',4000)
  };
}
export function publicPlayer({name,cover,address,background,skills,origins:o},location){
  return {name,cover,address,background,skills,location,...(o?.standing?{standing:o.standing}:{}),...(o?.family.length?{family:o.family}:{} )};
}
export function playerFromFields(data){
  return playerSheet({...data,name:data.playerName,origins:readOrigins(data)});
}
