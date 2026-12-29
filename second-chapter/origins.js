// Public standing and kinship are separate from private possessions.
function label(value,max=100){
  if(value==null)return '';
  if(typeof value!=='string'||value.length>max)throw Error('身份或资源名称过长');
  return value.trim();
}
function count(value){
  if(typeof value==='string'&&/^\d{1,9}$/.test(value.trim()))value=Number(value);
  if(!Number.isSafeInteger(value)||value<0||value>999999999)throw Error('钱款须为零到九位数的非负整数');
  return value;
}
function names(values){
  if(!Array.isArray(values)||values.length>30)throw Error('关系或物品最多填写 30 行');
  return values.map(x=>{const name=label(x);if(!name)throw Error('请填写完整名称');return name});
}
export function origins(data){
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('身世资料无效');
  return {standing:label(data.standing),family:[...new Set(names(data.family??[]))],
    unit:label(data.unit,16)||'钱',funds:count(data.funds??0),items:names(data.items??[])};
}
const rows=value=>(value??'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
export function readOrigins(d){
  if(![d.standing,d.family,d.unit,d.funds,d.items].some(x=>x!=null&&String(x).trim()))return undefined;
  return origins({standing:d.standing,family:rows(d.family),unit:d.unit,funds:d.funds||0,items:rows(d.items)});
}
export function opportunity(d){
  if(!d||typeof d!=='object'||Array.isArray(d))throw Error('剧情条件无效');
  const result=label(d.result,500),standing=label(d.standing),family=label(d.family),item=label(d.item),price=count(d.price??0);
  if(!result||!(standing||family||item||price))throw Error('请填写公开结果和至少一种达成条件');
  return {result,standing,family,item,price};
}
export function readOpportunity(d){
  if(![d.outcome,d.needStanding,d.needFamily,d.needItem,d.price].some(x=>x!=null&&String(x).trim()))return undefined;
  return opportunity({result:d.outcome,standing:d.needStanding,family:d.needFamily,item:d.needItem,price:d.price||0});
}
export function routes(gate,sheet){
  const o=origins(sheet??{}),list=[];
  if(gate.standing)list.push({id:'standing',label:'凭身份 · '+gate.standing,available:o.standing===gate.standing});
  if(gate.family)list.push({id:'family',label:'请人引荐 · '+gate.family,available:o.family.includes(gate.family)});
  if(gate.item)list.push({id:'item',label:'交出一件 · '+gate.item,available:o.items.includes(gate.item)});
  if(gate.price)list.push({id:'price',label:'支付 '+gate.price+' '+o.unit,available:o.funds>=gate.price});
  return list;
}
export function spend(gate,sheet,id){
  const o=origins(sheet??{});
  if(!routes(gate,o).some(r=>r.id===id&&r.available))throw Error('当前身份、关系或资源不满足条件');
  if(id==='price')o.funds-=gate.price;
  if(id==='item')o.items.splice(o.items.indexOf(gate.item),1);
  return o;
}
