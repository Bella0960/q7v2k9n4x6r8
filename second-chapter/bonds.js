// Authored ties are scoped to one casting. Never infer them from a matching name.
const initial={support:2,neutral:0,hostile:-2};
function line(value,max){
  if(value==null)return '';
  if(typeof value!=='string'||value.length>max)throw Error('人物关系资料格式或长度有误');
  return value.trim();
}
export function bondFields(b){
  if(b===undefined)return {};
  if(!b||typeof b!=='object'||Array.isArray(b))throw Error('人物关系无效');
  const relation=line(b.relation,100),stance=line(b.stance,20)||'neutral';
  const motive=line(b.motive,500),secret=line(b.secret,1000),sponsor=line(b.sponsor,100);
  if(!Object.hasOwn(initial,stance))throw Error('人物立场无效');
  if(!relation&&!motive&&!secret&&!sponsor&&stance==='neutral')return {};
  return {bond:{relation,stance,motive,secret,sponsor}};
}
export function trustFor(role,state){
  const change=state.relationships.find(x=>x.actor===role.casting.id)?.value??0;
  return Math.min(100,Math.max(-100,change+(initial[role.bond?.stance]??0)));
}
export function validateSponsors(world){
  const sponsors=world.roles.filter(r=>r.bond?.sponsor);
  if(sponsors.length>1)throw Error('同一条引荐途径只能指定一位引荐人');
  if(sponsors.length&&sponsors[0].bond.sponsor!==world.opportunity?.family)throw Error('引荐关系须与本世界“请亲友引荐”中的名称一致');
}
export function sponsorStatus(world,state,decision){
  const role=world.roles.find(r=>r.bond?.sponsor);
  if(!role)return null;
  const actor=state.roles.find(r=>r.id===role.casting.id);
  if(actor.location!==state.location)return '引荐人不在场';
  const answer=decision(actor.id);
  if(answer==='decline')return actor.name+'拒绝了引荐';
  if(answer!=='accept')return '先向'+actor.name+'请求引荐';
  if(trustFor(role,state)<1)return actor.name+'尚未信任你';
  return '';
}
