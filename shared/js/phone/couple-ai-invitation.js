/* AI role invitation. Account-scoped local state; chat history is delivery evidence,
 * never an authority to create a relationship. All mutations use a per-role lock. */
(function(g){
'use strict';
const KEY='maoer_couple_ai_invites_v1_', LIFE=7*864e5;
const scope=()=>g.__MAO_ACCOUNT_SCOPE__;
const account=()=>{const s=scope();return s&&s.ready===true&&typeof s.accountId==='string'&&s.accountId?s.accountId:''};
const roleExists=id=>{try{return (g.PhoneStorage?.getCharacters()||[]).some(x=>x&&String(x.id)===id)}catch(_){return false}};
const key=id=>KEY+encodeURIComponent(id);
const fail=code=>{throw Error(code)};
const history=id=>{try{const v=JSON.parse(g.localStorage.getItem('chat_history_'+id)||'[]');return Array.isArray(v)?v:[]}catch(_){return []}};
const cardFor=r=>({mid:'couple_invite:'+r.id,role:'user',type:'couple_ai_invitation',invitationId:r.id,recipientRoleId:r.roleId,text:'[ 情侣空间邀请 ]',time:r.createdAt});
function cardExists(r,rows=history(r.roleId)){const m=cardFor(r);return rows.some(x=>x&&x.mid===m.mid&&x.role===m.role&&x.type===m.type&&x.invitationId===m.invitationId&&x.recipientRoleId===m.recipientRoleId&&x.time===m.time&&x.text===m.text)}
const effective=r=>r&&r.status==='pending'&&r.expiresAt<=Date.now()?{...r,status:'expired'}:r;
function read(id,owner=account()){
  if(!owner||owner!==account()||!id||!roleExists(id))return null;
  let raw;try{raw=g.localStorage.getItem(key(id))}catch(_){return null}
  if(raw==null)return {owner,roleId:id,currentId:'',records:[]};
  let v;try{v=JSON.parse(raw)}catch(_){return null}
  if(!v||v.owner!==owner||v.roleId!==id||!Array.isArray(v.records)||!v.records.every(r=>r&&r.owner===owner&&r.roleId===id&&typeof r.id==='string'&&/^[a-f0-9-]{36}$/.test(r.id)&&['draft','pending','accepted','declined','cancelled','expired','unbound'].includes(r.status)&&Number.isSafeInteger(r.createdAt)&&Number.isSafeInteger(r.expiresAt)&&r.expiresAt===r.createdAt+LIFE&&(!['accepted','declined','unbound'].includes(r.status)||(typeof r.decisionTurnId==='string'&&Number.isSafeInteger(r.decidedAt)&&r.decidedAt>=r.createdAt&&r.decidedAt<=r.expiresAt))))return null;
  if(new Set(v.records.map(r=>r.id)).size!==v.records.length||
      (v.records.length?!v.records.some(r=>r.id===v.currentId):v.currentId!=='')||
      v.records.some(r=>(r.status==='draft'||r.status==='pending'||r.status==='accepted')&&r.id!==v.currentId))return null;
  if(v.records.some(r=>r.decisionIntent&&(r.status!=='pending'||!['accept','decline'].includes(r.decisionIntent.decision)||typeof r.decisionIntent.turnId!=='string'||!Number.isSafeInteger(r.decisionIntent.createdAt)||!Array.isArray(r.decisionIntent.mids)||!r.decisionIntent.mids.length||!r.decisionIntent.mids.every(m=>typeof m==='string'&&m))))return null;
  return v;
}
function get(id,invitationId){const data=read(String(id));if(!data)return null;return effective(data.records.find(r=>r.id===(invitationId||data.currentId))||null)}
function persist(data,check){check();const name=key(data.roleId),json=JSON.stringify(data);g.localStorage.setItem(name,json);if(g.localStorage.getItem(name)!==json)fail('INVITE_WRITE_FAILED');check();return data}
async function lock(id,fn){
  id=String(id||'');const s=scope(),owner=account();
  if(!owner||!roleExists(id)||!g.navigator?.locks?.request)fail('INVITE_UNAVAILABLE');
  const check=()=>{if(scope()!==s||account()!==owner||!roleExists(id))fail('INVITE_OWNER_CHANGED')};
  return g.navigator.locks.request('mao:couple-ai:'+JSON.stringify([owner,id]),{mode:'exclusive'},async()=>{check();const data=read(id,owner);if(!data)fail('INVITE_DATA_INVALID');return fn(data,check)});
}
function current(data){return data.records.find(r=>r.id===data.currentId)||null}
function hasReceipt(r){
  const j=r.decisionIntent;if(!j||!j.mids?.length)return false;
  const rows=history(r.roleId);
  return cardExists(r,rows)&&j.mids.every(mid=>rows.some(x=>x&&String(x.mid)===mid&&String(x.turnId)===j.turnId&&['assistant','received','ai'].includes(x.role)&&(!x.type||x.type==='text')&&String(x.text||'').trim()));
}
function reconcileLocked(data,check){
  let r=current(data);if(!r)return null;
  if(r.status==='draft'&&cardExists(r)){r.status='pending';persist(data,check)}
  if(r.status==='pending'){
    const now=Date.now();
    if(r.expiresAt<=now){r.status='expired';delete r.decisionIntent;persist(data,check)}
    else if(!cardExists(r)){r.status='cancelled';r.endedAt=Date.now();r.reason='delivery_missing';delete r.decisionIntent;persist(data,check)}
    else if(r.decisionIntent&&hasReceipt(r)){r.status=r.decisionIntent.decision==='accept'?'accepted':'declined';r.decidedAt=now;r.decisionTurnId=r.decisionIntent.turnId;delete r.decisionIntent;persist(data,check)}
    else if(r.decisionIntent&&Date.now()-r.decisionIntent.createdAt>120000){delete r.decisionIntent;persist(data,check)}
  }
  return effective(r);
}
async function reconcile(id){return lock(id,(d,c)=>reconcileLocked(d,c))}
async function send(id){return lock(id,async(data,check)=>{
  let r=reconcileLocked(data,check);
  if(r&&['pending','accepted'].includes(r.status))return r;
  if(!r||r.status!=='draft'){
    const createdAt=Date.now();r={id:g.crypto.randomUUID(),owner:data.owner,roleId:data.roleId,status:'draft',createdAt,expiresAt:createdAt+LIFE};
    data.records.push(r);data.currentId=r.id;persist(data,check);
  }
  if(r.expiresAt<=Date.now()){r.status='expired';persist(data,check);fail('INVITE_EXPIRED')}
  if(!g.ChatHistoryAtomic?.appendManyIf)fail('INVITE_UNAVAILABLE');
  const out=await g.ChatHistoryAtomic.appendManyIf(r.roleId,[cardFor(r)],()=>{check();return true},[]);
  check();if(!out?.ok||!cardExists(r))fail('INVITE_DELIVERY_UNCONFIRMED');
  r.status='pending';persist(data,check);return r;
})}
async function change(id,invitationId,next){return lock(id,(d,c)=>{
  const r=reconcileLocked(d,c);
  if(!r||r.id!==invitationId||(next==='cancelled'?!['pending','draft'].includes(r.status):r.status!=='accepted'))fail('INVITE_STALE');
  r.status=next;r.endedAt=Date.now();delete r.decisionIntent;persist(d,c);return r;
})}
async function plan(id){const peek=get(id);if(!peek||!['draft','pending'].includes(peek.status))return null;const r=await reconcile(id);return r&&r.status==='pending'&&!r.decisionIntent&&cardExists(r)?{id:r.id,roleId:r.roleId,owner:r.owner,expiresAt:r.expiresAt}:null}
function prompt(plan){return '\n\n[当前角色真实情侣空间邀请]\n用户已向你本人发送邀请。根据你自己的角色人设、关系和当下语境，自由判断接受、拒绝或暂不答复。先按人设正常回复，若确实决定接受或拒绝，末尾单独一行附严格JSON '+JSON.stringify({type:'couple_decision',invitationId:plan.id,decision:'accept'})+'（拒绝用 decline）。不得重复、引用、嵌套、添加字段或其它动作。未决定时正常答复，不输出标记，不假称已经绑定。不要替用户另发邀请。';}
function strip(text){return String(text||'').split('\n').filter(l=>{const compact=l.trim().replace(/\s/g,'');return !/couple_decision/.test(l)&&!(compact.startsWith('{')&&'{"type":"couple_decision"'.startsWith(compact))}).join('\n')}
// Same top-level/quote boundary rule as the existing R21 bare poke wire.
// A syntactically valid last line inside an unfinished object is not a decision.
function topLevel(before){
  let fence=null;const quotes=[],containers=[],pairs={'“':'”','‘':'’','「':'」','『':'』'};
  for(const line of before){
    const delimiter=line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if(delimiter){if(!fence)fence=delimiter[1];else if(delimiter[1][0]===fence[0]&&delimiter[1].length>=fence.length&&!delimiter[2].trim())fence=null;continue}
    if(fence)continue;
    if(!quotes.length&&!containers.length&&/^\s*[\[{]/.test(line)){try{JSON.parse(line);continue}catch(_){}}
    for(let j=0;j<line.length;j++){
      const c=line[j];if(c==='\\'){j++;continue}
      if(quotes.length&&quotes[quotes.length-1]===c)quotes.pop();
      else if(pairs[c])quotes.push(pairs[c]);
      else if(c==='"')quotes.push(c);
      else if(c==="'"&&(j===0||/\s/.test(line[j-1]))&&(j===line.length-1||/\s/.test(line[j+1])))quotes.push(c);
      else if(!quotes.length){
        const closing=c==='{'?'}':c==='['?']':c==='('?')':'';
        if(closing){const rest=line.slice(j+1).trim(),structural=!rest||(c==='{'&&/^["}]/.test(rest))||(c==='['&&/^(?:["{\[\]\d-]|true\b|false\b|null\b)/.test(rest));if(containers.length||structural)containers.push(closing)}
        else if(containers.length&&containers[containers.length-1]===c)containers.pop();
      }
    }
  }
  return !fence&&!quotes.length&&!containers.length;
}
function parse(text,plan){
  const lines=String(text||'').trim().split('\n'),marked=lines.filter(l=>/couple_decision/.test(l)),last=lines[lines.length-1]||'';let value;
  try{value=JSON.parse(last)}catch(_){}
  const valid=!!(plan&&marked.length===1&&topLevel(lines.slice(0,-1))&&!/<\/?(?:think|analysis)\b/i.test(lines.slice(0,-1).join('\n'))&&!/(?:```|~~~)/.test(String(text))&&value&&Object.getPrototypeOf(value)===Object.prototype&&Object.keys(value).sort().join(',')==='decision,invitationId,type'&&value.type==='couple_decision'&&value.invitationId===plan.id&&['accept','decline'].includes(value.decision)&&/^\s*\{\s*"type"\s*:\s*"couple_decision"\s*,\s*"invitationId"\s*:\s*"[a-f0-9-]+"\s*,\s*"decision"\s*:\s*"(?:accept|decline)"\s*\}\s*$/.test(last)&&lines.slice(0,-1).join('\n').replace(/\[心声:[^\]]*\]/g,'').trim());
  let cleaned=strip(text);
  if(marked.length&&!valid){
    // Remove dangling JSON example wrappers around a rejected wire, but leave
    // ordinary dialogue (and balanced hidden heart markers) intact.
    cleaned=cleaned.split('\n').filter(l=>!/^\s*(?:[\[\]{}()]+|[“”‘’「」『』]|(?:`{3,}|~{3,}).*|\{\s*"[^"]+"\s*:)\s*$/.test(l.trim())).join('\n');
  }
  return {text:cleaned,decision:valid?value.decision:'none'};
}
async function prepare(plan,decision,replies){
  if(!plan||plan.owner!==account()||!['accept','decline'].includes(decision))return null;
  const messages=replies.filter(x=>x&&x.role==='assistant'&&(!x.type||x.type==='text')&&String(x.text||'').trim()&&x.mid&&x.turnId);
  if(!messages.length||messages.length!==replies.length||!messages.every(m=>m.turnId===messages[0].turnId))return null;
  return lock(plan.roleId,(d,c)=>{const r=reconcileLocked(d,c);if(!r||r.id!==plan.id||r.status!=='pending'||r.owner!==plan.owner||r.decisionIntent||!cardExists(r))return null;
    const j={decision,createdAt:Date.now(),turnId:String(messages[0].turnId),mids:messages.map(x=>String(x.mid))};r.decisionIntent=j;persist(d,c);return j;
  });
}
async function finish(plan,intent){if(!plan||!intent||plan.owner!==account())return null;return lock(plan.roleId,(d,c)=>{const r=reconcileLocked(d,c);if(!r||r.id!==plan.id)return null;return ['accepted','declined'].includes(r.status)&&r.decisionTurnId===intent.turnId?r:null})}
async function abort(plan,intent){if(!plan||!intent||plan.owner!==account())return;return lock(plan.roleId,(d,c)=>{const r=reconcileLocked(d,c);if(r&&r.id===plan.id&&r.status==='pending'&&r.decisionIntent?.turnId===intent.turnId&&!hasReceipt(r)){delete r.decisionIntent;persist(d,c)}})}
const labels={draft:'发送尚未确认',pending:'等待角色答复',accepted:'已接受',declined:'已拒绝',cancelled:'已撤回',expired:'已过期',unbound:'已解除'};
g.MaoCoupleAI=Object.freeze({get,send,reconcile,plan,prompt,parse,strip,prepare,finish,abort,cancel:(id,i)=>change(id,i,'cancelled'),unbind:(id,i)=>change(id,i,'unbound'),label:r=>labels[r?.status]||'未核实邀请',keyPrefix:KEY});
})(window);
