// Isolated synthetic policy; not a production authorization boundary.
export function transition(reg,req){
 const deny=reason=>({ok:false,reason});
 const statuses=["unclaimed","claimed","in_progress","blocked","handoff_pending","review","done"];
 const validId=s=>typeof s==="string"&&/^[A-Za-z0-9_-]{1,80}$/.test(s);
 const validPath=p=>typeof p==="string"&&p.length>0&&p===p.trim()&&!p.startsWith("/")&&!p.includes("\\")&&!p.includes(":")&&!p.includes("*")&&!p.includes("?")&&!p.split("/").some(s=>!s||s==="."||s==="..");
 if(reg?.mode!=="synthetic-pilot"||!Number.isSafeInteger(reg.revision)||reg.revision<0||!Array.isArray(reg.tasks))return deny("INVALID_REGISTRY");
 const ids=new Set(reg.tasks.map(t=>t.id));
 if(ids.size!==reg.tasks.length||reg.tasks.some(t=>!validId(t.id)||!statuses.includes(t.status)||!Array.isArray(t.paths)||!t.paths.length||!t.paths.every(validPath)||!Array.isArray(t.depends_on)||t.depends_on.some(d=>!ids.has(d)||d===t.id)||(t.status==="unclaimed"?t.owner!==null:!validId(t.owner))))return deny("INVALID_TASK");
 if(req?.expectedRevision!==reg.revision)return deny("STALE_REVISION");
 if(!validId(req.owner))return deny("INVALID_OWNER");
 const next=JSON.parse(JSON.stringify(reg)),t=next.tasks.find(x=>x.id===req.id);
 if(!t)return deny("UNKNOWN_TASK");
 const action=req.action;
 if(action==="claim"){
  if(t.status!=="unclaimed")return deny("TASK_OCCUPIED");
  if(t.depends_on.some(d=>next.tasks.find(x=>x.id===d).status!=="done"))return deny("DEPENDENCY_INCOMPLETE");
  const paths=t.paths.map(p=>p.toLowerCase());
  if(next.tasks.some(a=>a.id!==t.id&&!["unclaimed","done"].includes(a.status)&&a.paths.some(p=>paths.includes(p.toLowerCase()))))return deny("PATH_OCCUPIED");
  t.status="claimed";t.owner=req.owner;
 }else if(action==="accept_handoff"){
  if(t.status!=="handoff_pending"||t.handoff_to!==req.owner)return deny("HANDOFF_NOT_AUTHORIZED");
  t.owner=req.owner;t.status="claimed";delete t.handoff_to;
 }else{
  if(t.owner!==req.owner)return deny("NOT_OWNER");
  if(action==="start"&&t.status==="claimed")t.status="in_progress";
  else if(action==="block"&&["claimed","in_progress"].includes(t.status)&&typeof req.note==="string"&&req.note.trim()){t.status="blocked";t.note=req.note;}
  else if(action==="resume"&&t.status==="blocked")t.status="in_progress";
  else if(action==="handoff"&&["claimed","in_progress","blocked"].includes(t.status)&&validId(req.to)&&req.to!==req.owner&&typeof req.note==="string"&&req.note.trim()){t.status="handoff_pending";t.handoff_to=req.to;t.note=req.note;}
  else if(action==="submit"&&t.status==="in_progress"&&typeof req.evidence==="string"&&req.evidence.trim()){t.status="review";t.evidence=req.evidence;}
  else if(action==="finish"&&t.status==="review"&&typeof req.acceptance==="string"&&req.acceptance.trim()){t.status="done";t.acceptance=req.acceptance;}
  else return deny("INVALID_TRANSITION");
 }
 next.revision++;return {ok:true,registry:next};
}
export function selfTest(){
 const seed={mode:"synthetic-pilot",revision:0,tasks:[{id:"A",owner:null,status:"unclaimed",paths:["x.js"],depends_on:[]},{id:"B",owner:null,status:"unclaimed",paths:["X.js"],depends_on:[]},{id:"C",owner:null,status:"unclaimed",paths:["y.js"],depends_on:["A"]},{id:"D",owner:null,status:"unclaimed",paths:["z.js"],depends_on:[]}]};
 let reg=seed;const results=[];
 function check(name,req,expected){const result=transition(reg,{expectedRevision:reg.revision,...req});const actual=result.ok?"OK":result.reason;if(actual!==expected)throw Error(name+" expected "+expected+" got "+actual);if(result.ok)reg=result.registry;results.push(name);}
 check("claim",{id:"A",owner:"w1",action:"claim"},"OK");
 check("duplicate",{id:"A",owner:"w2",action:"claim"},"TASK_OCCUPIED");
 check("case-insensitive file conflict",{id:"B",owner:"w2",action:"claim"},"PATH_OCCUPIED");
 check("dependency",{id:"C",owner:"w2",action:"claim"},"DEPENDENCY_INCOMPLETE");
 check("disjoint",{id:"D",owner:"w2",action:"claim"},"OK");
 check("stale",{id:"A",owner:"w1",action:"start",expectedRevision:0},"STALE_REVISION");
 check("wrong owner",{id:"A",owner:"w2",action:"start"},"NOT_OWNER");
 check("start",{id:"A",owner:"w1",action:"start"},"OK");
 check("block",{id:"A",owner:"w1",action:"block",note:"synthetic obstacle"},"OK");
 check("blocked lock",{id:"B",owner:"w2",action:"claim"},"PATH_OCCUPIED");
 check("resume",{id:"A",owner:"w1",action:"resume"},"OK");
 check("handoff",{id:"A",owner:"w1",action:"handoff",to:"w3",note:"synthetic checkpoint"},"OK");
 check("wrong recipient",{id:"A",owner:"w2",action:"accept_handoff"},"HANDOFF_NOT_AUTHORIZED");
 check("handoff lock",{id:"B",owner:"w2",action:"claim"},"PATH_OCCUPIED");
 check("accept",{id:"A",owner:"w3",action:"accept_handoff"},"OK");
 check("former owner",{id:"A",owner:"w1",action:"start"},"NOT_OWNER");
 check("new owner starts",{id:"A",owner:"w3",action:"start"},"OK");
 check("missing evidence",{id:"A",owner:"w3",action:"submit"},"INVALID_TRANSITION");
 check("submit",{id:"A",owner:"w3",action:"submit",evidence:"synthetic test"},"OK");
 check("review lock",{id:"B",owner:"w2",action:"claim"},"PATH_OCCUPIED");
 check("missing acceptance",{id:"A",owner:"w3",action:"finish"},"INVALID_TRANSITION");
 check("finish",{id:"A",owner:"w3",action:"finish",acceptance:"synthetic acceptance"},"OK");
 check("dependency released",{id:"C",owner:"w2",action:"claim"},"OK");
 check("path released",{id:"B",owner:"w2",action:"claim"},"OK");
 if(seed.revision!==0||seed.tasks[0].owner!==null)throw Error("mutated input");
 results.push("immutable input");
 return results;
}
console.log(JSON.stringify({passed:selfTest()},null,2));
