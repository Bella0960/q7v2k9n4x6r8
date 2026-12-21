// Isolated synthetic service adapter; authentication, evidence and transaction storage are injected trusted dependencies.
// memoryStore and selfTest are test fixtures only; no production credentials or persistent service.
export function createService({store,authenticate,verifyEvidence}){
 const denied=(status,reason)=>({status,reason});
 const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,80}$/.test(x);
 const sha=x=>typeof x==="string"&&/^[0-9a-f]{40}$/.test(x);
 const validPath=p=>typeof p==="string"&&p.length>0&&p===p.trim()&&!/[\u0000-\u001f\\:*?]/.test(p)&&!p.split("/").some(s=>!s||s==="."||s==="..");
 const norm=x=>x.toLowerCase();
 const validPaths=x=>Array.isArray(x)&&x.length>0&&x.every(validPath)&&new Set(x.map(norm)).size===x.length;
 const clone=x=>JSON.parse(JSON.stringify(x));
 const active=t=>!["unclaimed","done"].includes(t.status);
 const conflict=(r,t,paths)=>r.tasks.some(x=>x.id!==t.id&&active(x)&&x.paths.some(p=>paths.map(norm).includes(norm(p))));
 const validate=r=>{
  if(r?.mode!=="synthetic-service-v1"||!Number.isSafeInteger(r.revision)||r.revision<0||!Array.isArray(r.tasks)||!Array.isArray(r.events))return false;
  const ids=new Set(r.tasks.map(t=>t?.id));if(ids.size!==r.tasks.length)return false;
  const states=["unclaimed","claimed","in_progress","blocked","handoff_pending","review","done"];
  if(r.tasks.some(t=>!t||!id(t.id)||!states.includes(t.status)||!validPaths(t.paths)||!Array.isArray(t.depends_on)||t.depends_on.some(x=>x===t.id||!ids.has(x))||!Number.isSafeInteger(t.generation)||t.generation<0||(t.status==="unclaimed"?t.owner!==null:!id(t.owner))||(active(t)&&(t.generation<1||!id(t.claim_id)||typeof t.branch!=="string"||!t.branch.startsWith("gov-007/pilot-work/")))||(t.status==="handoff_pending"&&!id(t.handoff_to))||(["review","done"].includes(t.status)&&!sha(t.head))))return false;
  const visiting=new Set(),visited=new Set();
  function visit(t){if(visiting.has(t.id))return false;if(visited.has(t.id))return true;visiting.add(t.id);for(const d of t.depends_on)if(!visit(r.tasks.find(x=>x.id===d)))return false;visiting.delete(t.id);visited.add(t.id);return true}
  if(!r.tasks.every(visit))return false;
  const live=r.tasks.filter(active);if(new Set(live.map(t=>t.claim_id)).size!==live.length||new Set(live.map(t=>t.branch)).size!==live.length||live.some(t=>conflict(r,t,t.paths)))return false;
  return true;
 };
 return async function dispatch({authorization,body}={}){
  let actor;
  try{if(typeof authorization!=="string"||!authorization.startsWith("Bearer ")||authorization.length<=7)return denied(401,"AUTH_REQUIRED");actor=await authenticate(authorization.slice(7))}catch{return denied(503,"AUTH_UNAVAILABLE")}
  if(!actor||!id(actor.id)||!["window","coordinator"].includes(actor.role))return denied(401,"AUTH_INVALID");
  if(body?.action==="read"){
   try{const r=await store.read();if(!validate(r))return denied(503,"REGISTRY_INVALID");return {status:200,registry:clone(r)}}catch{return denied(503,"STORAGE_UNAVAILABLE")}
  }
  if(!body||!id(body.task_id)||!id(body.request_id)||!Number.isSafeInteger(body.revision)||!["claim","start","block","resume","offer","accept","expand","submit","finish"].includes(body.action))return denied(400,"REQUEST_INVALID");
  if(Object.hasOwn(body,"owner")||Object.hasOwn(body,"role")||Object.hasOwn(body,"verified"))return denied(400,"IDENTITY_OVERRIDE");
  if(body.action==="finish"&&actor.role!=="coordinator")return denied(403,"COORDINATOR_REQUIRED");
  if(body.action!=="finish"&&body.action!=="expand"&&actor.role!=="window")return denied(403,"WINDOW_REQUIRED");
  let evidence=null;
  if(["submit","finish"].includes(body.action)){
   if(!sha(body.head))return denied(400,"HEAD_REQUIRED");
   try{evidence=await verifyEvidence({action:body.action,task_id:body.task_id,head:body.head,actor:actor.id})}catch{return denied(503,"EVIDENCE_UNAVAILABLE")}
   if(evidence?.verified!==true||evidence.task_id!==body.task_id||evidence.head!==body.head||evidence.action!==body.action||!id(evidence.receipt_id))return denied(403,"EVIDENCE_INVALID");
  }
  try{
   return await store.transact(current=>{
    if(!validate(current))return {response:denied(503,"REGISTRY_INVALID")};
    if(current.events.some(e=>e.actor===actor.id&&e.request_id===body.request_id))return {response:denied(409,"REPLAY")};
    if(body.revision!==current.revision)return {response:denied(409,"STALE_REVISION")};
    const r=clone(current),t=r.tasks.find(x=>x.id===body.task_id),bad=(s,c)=>({response:denied(s,c)});
    if(!t)return bad(404,"TASK_UNKNOWN");
    const action=body.action;
    if(action==="claim"){
     if(t.status!=="unclaimed")return bad(409,"TASK_OCCUPIED");
     if(t.depends_on.some(d=>r.tasks.find(x=>x.id===d).status!=="done"))return bad(409,"DEPENDENCY_INCOMPLETE");
     if(conflict(r,t,t.paths))return bad(409,"PATH_OCCUPIED");
     t.owner=actor.id;t.status="claimed";t.generation++;t.claim_id=t.id+"-g"+t.generation;t.branch="gov-007/pilot-work/"+t.id.toLowerCase();
    }else if(action==="accept"){
     if(t.status!=="handoff_pending"||t.handoff_to!==actor.id)return bad(403,"HANDOFF_NOT_AUTHORIZED");
     if(body.generation!==t.generation)return bad(409,"STALE_GENERATION");
     t.owner=actor.id;t.status="claimed";t.generation++;t.claim_id=t.id+"-g"+t.generation;delete t.handoff_to;
    }else{
     if(body.generation!==t.generation)return bad(409,"STALE_GENERATION");
     if(action==="finish"){
      if(t.status!=="review"||t.head!==body.head)return bad(409,"REVIEW_HEAD_MISMATCH");
      t.status="done";t.acceptance_receipt=evidence.receipt_id;
     }else if(action==="expand"){
      if(actor.role!=="coordinator")return bad(403,"COORDINATOR_REQUIRED");
      if(!["claimed","in_progress","blocked"].includes(t.status)||!validPaths(body.paths)||t.paths.some(p=>!body.paths.map(norm).includes(norm(p))))return bad(400,"SCOPE_INVALID");
      if(conflict(r,t,body.paths))return bad(409,"PATH_OCCUPIED");
      t.paths=clone(body.paths);t.generation++;t.claim_id=t.id+"-g"+t.generation;
     }else{
      if(t.owner!==actor.id)return bad(403,"NOT_OWNER");
      if(action==="start"&&t.status==="claimed")t.status="in_progress";
      else if(action==="block"&&["claimed","in_progress"].includes(t.status))t.status="blocked";
      else if(action==="resume"&&t.status==="blocked")t.status="in_progress";
      else if(action==="offer"&&["claimed","in_progress","blocked"].includes(t.status)&&id(body.to)&&body.to!==actor.id){t.status="handoff_pending";t.handoff_to=body.to}
      else if(action==="submit"&&t.status==="in_progress"){t.status="review";t.head=body.head;t.submission_receipt=evidence.receipt_id}
      else return bad(409,"TRANSITION_DENIED");
     }
    }
    r.revision++;
    r.events.push({revision:r.revision,actor:actor.id,action,task_id:t.id,request_id:body.request_id,generation:t.generation});
    if(!validate(r))return bad(503,"RESULT_INVALID");
    return {next:r,response:{status:200,revision:r.revision,task:clone(t)}};
   })
  }catch{return denied(503,"STORAGE_UNAVAILABLE")}
 }
}
export function memoryStore(seed){
 let data=JSON.parse(JSON.stringify(seed)),tail=Promise.resolve(),fail=false;
 return {read:async()=>JSON.parse(JSON.stringify(data)),failNext:()=>{fail=true},transact(fn){const op=tail.then(()=>{const result=fn(JSON.parse(JSON.stringify(data)));if(result.next){if(fail){fail=false;throw Error("synthetic failure")}data=JSON.parse(JSON.stringify(result.next))}return result.response});tail=op.catch(()=>{});return op}}
}
export async function selfTest(){
 const seed={mode:"synthetic-service-v1",revision:0,events:[],tasks:[["A","src/a.js",[]],["B","SRC/A.js",[]],["C","src/c.js",["A"]],["D","src/d.js",[]]].map(([id,p,depends_on])=>({id,paths:[p],depends_on,status:"unclaimed",owner:null,generation:0}))};
 const store=memoryStore(seed),head="a".repeat(40);
 const service=createService({store,authenticate:async t=>({A:{id:"w1",role:"window"},B:{id:"w2",role:"window"},O:{id:"owner",role:"coordinator"}}[t]),verifyEvidence:async q=>({...q,verified:q.head===head,receipt_id:"fixture-"+q.action})});
 const passed=[];let n=0;
 const call=(token,body)=>service({authorization:token?"Bearer "+token:undefined,body});
 const req=(action,task_id,revision,generation,extra={})=>({action,task_id,revision,generation,request_id:"r"+(++n),...extra});
 function check(name,r,status,reason){if(r.status!==status||(reason&&r.reason!==reason))throw Error(name+" "+JSON.stringify(r));passed.push(name)}
 check("missing credential",await call(null,{action:"read"}),401);
 check("invalid credential",await call("invalid",{action:"read"}),401);
 check("authenticated read",await call("A",{action:"read"}),200);
 check("spoof owner",await call("A",req("claim","A",0,0,{owner:"w2"})),400,"IDENTITY_OVERRIDE");
 const both=await Promise.all([call("A",req("claim","A",0,0)),call("B",req("claim","B",0,0))]);
 check("concurrent winner",both[0],200);check("concurrent stale loser",both[1],409,"STALE_REVISION");
 check("retry overlapping file",await call("B",req("claim","B",1,0)),409,"PATH_OCCUPIED");
 check("dependency pending",await call("B",req("claim","C",1,0)),409,"DEPENDENCY_INCOMPLETE");
 const d=req("claim","D",1,0);
 check("disjoint parallel task",await call("B",d),200);
 check("replayed request",await call("B",d),409,"REPLAY");
 check("wrong owner",await call("B",req("start","A",2,1)),403,"NOT_OWNER");
 check("start",await call("A",req("start","A",2,1)),200);
 store.failNext();check("transaction failure",await call("A",req("block","A",3,1)),503);
 if((await store.read()).revision!==3)throw Error("failed transaction changed state");passed.push("atomic rollback");
 check("block",await call("A",req("block","A",3,1)),200);
 check("blocked lock",await call("B",req("claim","B",4,0)),409,"PATH_OCCUPIED");
 check("window cannot expand",await call("A",req("expand","A",4,1,{paths:["src/a.js","src/e.js"]})),403,"COORDINATOR_REQUIRED");
 check("coordinator conflicting expand",await call("O",req("expand","A",4,1,{paths:["src/a.js","src/d.js"]})),409,"PATH_OCCUPIED");
 check("coordinator safe expand",await call("O",req("expand","A",4,1,{paths:["src/a.js","src/e.js"]})),200);
 check("stale generation after expansion",await call("A",req("resume","A",5,1)),409,"STALE_GENERATION");
 check("resume",await call("A",req("resume","A",5,2)),200);
 check("offer handoff",await call("A",req("offer","A",6,2,{to:"w2"})),200);
 check("wrong recipient",await call("A",req("accept","A",7,2)),403,"HANDOFF_NOT_AUTHORIZED");
 check("accept handoff",await call("B",req("accept","A",7,2)),200);
 check("old grant",await call("A",req("start","A",8,2)),409,"STALE_GENERATION");
 check("former owner current generation",await call("A",req("start","A",8,3)),403,"NOT_OWNER");
 check("new owner start",await call("B",req("start","A",8,3)),200);
 check("invalid evidence",await call("B",req("submit","A",9,3,{head:"b".repeat(40)})),403,"EVIDENCE_INVALID");
 check("verified submit",await call("B",req("submit","A",9,3,{head})),200);
 check("worker cannot self approve",await call("B",req("finish","A",10,3,{head})),403,"COORDINATOR_REQUIRED");
 check("review retains lock",await call("B",req("claim","B",10,0)),409,"PATH_OCCUPIED");
 check("owner finish",await call("O",req("finish","A",10,3,{head})),200);
 check("dependency released",await call("B",req("claim","C",11,0)),200);
 check("file released",await call("B",req("claim","B",12,0)),200);
 if((await store.read()).events.length!==13)throw Error("event log mismatch");passed.push("atomic event log");
 return passed;
}
console.log(JSON.stringify({passed:await selfTest()},null,2));
