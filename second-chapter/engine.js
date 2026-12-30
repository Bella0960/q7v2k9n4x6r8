// Second Chapter v1: deliberately has no global storage, network, or phone runtime writes.
// All inputs are JSON-compatible, all public state reads are detached snapshots.
export const SCHEMA = 1;
export const PLAY_MODES = Object.freeze(['quick-travel','infinite','book-entry','rebirth','parallel','ensemble','free-life','loop','custom']);
export const MEMORY_MODES = Object.freeze(['isolated','inherit','relationship-reset','sealed','world-native']);
const copy = o => JSON.parse(JSON.stringify(o));
const fail = message => { throw new Error(message); };
const integer = (n, min=0, max=1000000000) => Number.isSafeInteger(n) && n>=min && n<=max;
const id = x => typeof x==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(x) && !['__proto__','constructor','prototype'].includes(x);
const requireId = x => id(x) ? x : fail('invalid id');
const str = (x,max=4000) => typeof x==='string' && x.trim() && x.length<=max ? x : fail('invalid text');
const list = (x,max=100) => Array.isArray(x)&&x.length<=max ? x : fail('invalid list');
const one = (xs,x) => xs.includes(x) ? x : fail('invalid option');
const record = (x) => x && typeof x==='object' && !Array.isArray(x) ? x : fail('invalid record');
const unique = xs => { if (new Set(xs).size!==xs.length) fail('duplicate id'); return xs; };
const cost = value => JSON.stringify(value).length; // UTF-16 character limit, not provider tokens.
const textList = (xs,max=100) => unique(list(xs,max).map(x=>str(x,1000)));
const boundedText = (x,max=4000) => x === undefined || x === '' ? '' : str(x,max);

export function translateRole(source, casting, policy='relationship-reset') {
  record(source); record(casting); one(MEMORY_MODES,policy);
  // No source spread: unknown fields, chat history, API secrets, avatar data never cross the boundary.
  const memories = policy==='inherit' || policy==='sealed' ?
    list(source.approvedMemories ?? [],100).map(m=>({text:str(m.text,1000), tags:textList(m.tags??[],20)})) : [];
  return {
    id:requireId(casting.id), sourceId:requireId(source.id),
    name:str(casting.name,100), personality:textList(source.personality??[],40),
    values:textList(source.values??[],40), identity:str(casting.identity,1000),
    nativeHistory:textList(casting.nativeHistory??[],50), goals:textList(casting.goals??[],30),
    policy, inherited:policy==='inherit'?memories:[], sealed:policy==='sealed'?memories:[],
    location:requireId(casting.location), status:'active'
  };
}

export function makeWorld(spec) {
  record(spec);
  const locations=unique(list(spec.locations,100).map(requireId));
  if(!locations.length) fail('world has no locations');
  const roles=list(spec.roles??[],50).map(r=>translateRole(r.source,r.casting,r.policy));
  unique(roles.map(r=>r.id));
  for(const role of roles) if(!locations.includes(role.location)) fail('unknown role location');
  const objectives=list(spec.objectives??[],100).map(o=>({id:requireId(o.id),text:str(o.text,1000),done:false}));
  unique(objectives.map(o=>o.id));
  const scheduled=list(spec.scheduled??[],100).map(e=>{
    if(!integer(e.at,1)) fail('invalid schedule');
    return {id:requireId(e.id),at:e.at,text:str(e.text,1000),unlessFlag:e.unlessFlag?requireId(e.unlessFlag):null};
  });
  unique(scheduled.map(e=>e.id));
  return {id:requireId(spec.id),title:str(spec.title,100),genre:str(spec.genre,100),
    modes:unique(list(spec.modes??['free-life'],9).map(x=>one(PLAY_MODES,x))),
    rules:textList(spec.rules??[],50), originalEnding:boundedText(spec.originalEnding,2000),
    locations, roles, objectives, scheduled, entryLocation:one(locations,spec.entryLocation)};
}

const initial = world => ({world:copy(world),tick:0,chapter:1,location:world.entryLocation,
  roles:copy(world.roles),objectives:copy(world.objectives),flags:[],relationships:[],
  unresolved:[],events:[],recent:[],archive:[],fired:[],ending:null,mode:'participant'});

function validateMemory(m,state,turnId) {
  const audience=unique(list(m.audience??[],51).map(requireId));
  for(const a of audience) if(a!=='player'&&!state.roles.some(r=>r.id===a)) fail('unknown audience');
  const kind=one(['fact','promise','relationship','clue','consequence'],m.kind);
  if(!integer(m.importance,1,5)) fail('invalid importance');
  return {id:requireId(m.id),kind,text:str(m.text,1000),tags:textList(m.tags??[],20),
    audience,importance:m.importance,turnId,at:state.tick};
}
// Match ordinary Chinese sentences without spaces as well as Latin words. Bigrams avoid
// single-character overlap; punctuation breaks spans. Normalize only for retrieval, not display.
function memoryTerms(value){
  const normalized=String(value).normalize('NFKC').toLowerCase();
  const words=normalized.match(/[\p{L}\p{N}]+/gu)??[];
  const terms=new Set();
  for(const word of words){
    const chunks=word.match(/\p{Script=Han}+|[^\p{Script=Han}]+/gu)??[];
    for(const chunk of chunks){
      if(/\p{Script=Han}/u.test(chunk)){
        const chars=[...chunk];
        for(let i=0;i+1<chars.length;i++)terms.add(chars[i]+chars[i+1]);
      }else if(chunk.length>1)terms.add(chunk);
    }
  }
  return terms;
}
const memoryKey=m=>m.kind+'|'+m.text.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
function actor(state,actorId) {
  return state.roles.find(r=>r.id===actorId)??fail('unknown actor');
}

export class StoryEngine {
  #data;
  constructor(accountId,campaignId, worlds) {
    requireId(accountId); requireId(campaignId);
    const definitions=list(worlds,50).map(makeWorld);
    unique(definitions.map(w=>w.id)); if(!definitions.length) fail('no worlds');
    this.#data={schema:SCHEMA,accountId,campaignId,revision:0,definitions,active:'root',
      timelines:[{id:'root',parent:null,fromRevision:null,worldId:definitions[0].id,state:initial(definitions[0]),checkpoints:[]}]};
  }
  snapshot(){return copy(this.#data)}
  get revision(){return this.#data.revision}
  get activeTimeline(){return this.#data.active}
  get worldId(){return this.#active().worldId}
  #active(data=this.#data){return data.timelines.find(t=>t.id===data.active)??fail('invalid timeline')}
  state(){return copy(this.#active().state)}
  #change(revision, fn){
    if(revision!==this.#data.revision) fail('stale revision');
    const next=copy(this.#data); fn(next,this.#active(next)); next.revision++;
    this.#data=next; return this.state();
  }
  // This is a trusted UI command, never accepted as an AI tool action.
  setMode(mode,revision){return this.#change(revision,(_,t)=>{t.state.mode=one(['participant','director'],mode)})}
  // Turn effects are proposals reviewed by the orchestration/UI layer before calling advance.
  advance(turn,revision) {
    record(turn); requireId(turn.id);
    const base=this.#active().state;
    if(base.archive.some(a=>a.id===turn.id)) fail('duplicate turn');
    if(base.ending!==null) fail('world ended');
    return this.#change(revision,(_,t)=>{
      const s=t.state; s.tick++;
      const narrative=str(turn.narrative,20000), input=str(turn.input,10000);
      const effects=list(turn.effects??[],50);
      // Generated proposals can change only explicitly allowed state, never scope, permissions, raw history or secrets.
      for(const e of effects){
        record(e);
        switch(e.type){
          case 'move': actor(s,e.actor).location=one(s.world.locations,e.location); break;
          case 'player-move': s.location=one(s.world.locations,e.location); break;
          case 'flag': {const f=requireId(e.id); if(!s.flags.includes(f)) s.flags.push(f); break;}
          case 'relationship': {
            const a=actor(s,e.actor).id;
            if(!integer(e.delta,-10,10)) fail('invalid relationship delta');
            let rel=s.relationships.find(r=>r.actor===a);
            if(!rel){rel={actor:a,value:0};s.relationships.push(rel)}
            rel.value=Math.max(-100,Math.min(100,rel.value+e.delta)); break;
          }
          case 'objective': {
            const o=s.objectives.find(o=>o.id===e.id)??fail('unknown objective'); o.done=true; break;
          }
          case 'resolve-clue': {
            const i=s.unresolved.indexOf(requireId(e.id)); if(i<0) fail('unknown clue');
            s.unresolved.splice(i,1);break;
          }
          case 'chapter': s.chapter++; break;
          case 'ending': s.ending=str(e.text,2000);break;
          default: fail('unknown effect');
        }
      }
      const memories=list(turn.memories??[],30).map(m=>validateMemory(m,s,turn.id));
      unique(memories.map(m=>m.id));
      for(const m of memories){
        if(s.events.some(event=>event.id===m.id)) fail('duplicate memory');
        // Low-value observations stay in the archive, unresolved clues are always indexed.
        if(m.importance>=3||m.kind==='clue'||m.kind==='promise'){
          s.events.push(m); if(m.kind==='clue') s.unresolved.push(m.id);
        }
      }
      for(const event of s.world.scheduled) if(event.at<=s.tick&&!s.fired.includes(event.id)){
        s.fired.push(event.id);
        if(!event.unlessFlag||!s.flags.includes(event.unlessFlag))
          s.events.push({id:'scheduled:'+event.id,kind:'consequence',text:event.text,tags:[],audience:[],importance:4,at:s.tick,turnId:turn.id});
      }
      s.archive.push({id:turn.id,input,narrative,effects:copy(effects),memories});
      s.recent.push({id:turn.id,input,narrative}); s.recent=s.recent.slice(-8);
    });
  }
  // Explicitly recorded player-approved knowledge; does not advance story time.
  pinMemory(memory,revision){
    return this.#change(revision,(_,t)=>{
      const s=t.state,m=validateMemory(memory,s,memory.id);
      if(s.events.some(x=>x.id===m.id))fail('duplicate memory');
      s.events.push(m);if(m.kind==='clue')s.unresolved.push(m.id);
    });
  }
  closeThread(id,answer,revision){
    return this.#change(revision,(_,t)=>{
      const s=t.state,index=s.unresolved.indexOf(requireId(id));
      if(index<0)fail('unknown clue');
      const m=validateMemory({...answer,kind:'consequence',audience:['player']},s,answer.id);
      if(s.events.some(x=>x.id===m.id))fail('duplicate memory');
      m.resolves=id;s.events.push(m);s.unresolved.splice(index,1);
    });
  }
  unseal(actorId,revision){
    return this.#change(revision,(_,t)=>{
      if(t.state.mode!=='director') fail('director permission required');
      const r=actor(t.state,actorId);r.inherited.push(...r.sealed);r.sealed=[];
    });
  }
  // A small deterministic scheduler supplies independent role goals to an orchestrator.
  // It does not make paid calls or claim to simulate complex motivations itself.
  autonomousCandidates(limit=3){
    if(!integer(limit,1,10))fail('invalid candidate limit');
    const s=this.#active().state;
    if(s.ending!==null)return [];
    const roles=s.roles.filter(r=>r.status==='active'&&r.goals.length);
    if(!roles.length)return [];
    const start=s.tick%roles.length;
    return copy([...roles.slice(start),...roles.slice(0,start)].slice(0,limit).map(r=>({actorId:r.id,location:r.location,goal:r.goals[s.tick%r.goals.length]})));
  }
  checkpoint(checkpointId,revision) {
    requireId(checkpointId);
    return this.#change(revision,(_,t)=>{
      if(t.checkpoints.some(c=>c.id===checkpointId)) fail('duplicate checkpoint');
      t.checkpoints.push({id:checkpointId,revision,state:copy(t.state)});
    });
  }
  fork(checkpointId,newId,revision) {
    requireId(newId);
    return this.#change(revision,(d,t)=>{
      if(d.timelines.some(x=>x.id===newId)) fail('duplicate timeline');
      const c=t.checkpoints.find(x=>x.id===checkpointId)??fail('missing checkpoint');
      d.timelines.push({id:newId,parent:t.id,fromRevision:c.revision,worldId:t.worldId,state:copy(c.state),checkpoints:[]});
      d.active=newId;
    });
  }
  enterWorld(worldId,newId,revision) {
    requireId(newId);
    return this.#change(revision,(d,t)=>{
      if(d.timelines.some(x=>x.id===newId)) fail('duplicate timeline');
      const w=d.definitions.find(w=>w.id===worldId)??fail('unknown world');
      d.timelines.push({id:newId,parent:t.id,fromRevision:revision,worldId,state:initial(w),checkpoints:[]});d.active=newId;
    });
  }
  timelineIndex(){
    return this.#data.timelines.map(t=>({id:t.id,parent:t.parent,title:t.state.world.title,tick:t.state.tick,active:t.id===this.#data.active}));
  }
  branchHere(newId,revision){
    requireId(newId);
    return this.#change(revision,(d,t)=>{
      if(d.timelines.some(x=>x.id===newId))fail('duplicate timeline');
      d.timelines.push({id:newId,parent:t.id,fromRevision:revision,worldId:t.worldId,state:copy(t.state),checkpoints:[]});
      d.active=newId;
    });
  }
  selectTimeline(timelineId,revision){
    return this.#change(revision,d=>{if(!d.timelines.some(t=>t.id===timelineId))fail('unknown timeline');d.active=timelineId});
  }
  // Actor-specific context: no archive, no sealed data, no other actor's private events,
  // no original ending. Public events have empty audience. Recent raw prose is narrator-only.
  context({actorId,query='',maxChars=12000}={}) {
    if(!integer(maxChars,100,100000)) fail('invalid context budget');
    const s=this.#active().state;
    const role=actorId?actor(s,actorId):null;
    const audience=role?.id??'player';
    const visible=m=>m.audience.length===0||m.audience.includes(audience);
    const tokens=memoryTerms(query),unresolved=new Set(s.unresolved);
    const score=m=>{const terms=memoryTerms(m.text+' '+m.tags.join(' '));let count=0;for(const term of tokens)if(terms.has(term))count++;return count};
    const ranked=s.events.filter(visible).map(event=>({event,score:score(event),clue:unresolved.has(event.id)}))
      .sort((a,b)=>Number(b.score>0)-Number(a.score>0)||Number(b.clue)-Number(a.clue)||b.score-a.score||b.event.importance-a.event.importance||b.event.at-a.event.at);
    // Keep one identical memory in context; the complete underlying ledger remains intact.
    const seen=new Set(),events=[];
    for(const {event} of ranked){const key=memoryKey(event);if(!seen.has(key)){seen.add(key);events.push(event)}}
    const core={worldId:s.world.id,title:s.world.title,genre:s.world.genre,rules:s.world.rules,
      tick:s.tick,chapter:s.chapter,location:role?.location??s.location,
      role:role?{id:role.id,name:role.name,identity:role.identity,personality:role.personality,values:role.values,
        goals:role.goals,nativeHistory:role.nativeHistory,inherited:role.inherited}:null};
    const result={core,events:[],recent:[],omitted:ranked.length-events.length};
    if(cost(result)>maxChars) fail('core exceeds budget');
    for(const event of events){
      result.events.push(event);if(cost(result)>maxChars-20){result.events.pop();result.omitted++}
    }
    if(!role) for(const recent of [...s.recent].reverse()){
      result.recent.unshift(recent);if(cost(result)>maxChars){result.recent.shift();break}
    }
    if(cost(result)>maxChars) fail('context exceeds budget');
    return copy(result);
  }
  archivePage({offset=0,limit=20}={}){
    if(!integer(offset)||!integer(limit,1,100)) fail('invalid page');
    return copy(this.#active().state.archive.slice(offset,offset+limit));
  }
}

// Independent API profile contains only a reference to a credential vault, never the key or endpoint.
// Adapter must resolve the profile within the same authenticated account and enforce endpoint policy.
export function apiProfile({mode='independent',profileRef,contextChars=12000,maxOutputTokens=1500,tokenLimit=100000}){
  one(['independent','global'],mode); requireId(profileRef);
  if(!integer(contextChars,100,100000)||!integer(maxOutputTokens,1,32000)||!integer(tokenLimit,1)) fail('invalid budget');
  return {mode,profileRef,contextChars,maxOutputTokens,tokenLimit};
}
export class Budget {
  #limit; #used=0; #pending=new Map(); #closed=new Set();
  constructor(limit){if(!integer(limit,1))fail('invalid budget');this.#limit=limit}
  reserve(requestId,ceiling){
    requireId(requestId);if(!integer(ceiling,1)||this.#pending.has(requestId)||this.#closed.has(requestId))fail('invalid reservation');
    if(ceiling>this.remaining)fail('budget exhausted');this.#pending.set(requestId,ceiling);
  }
  settle(requestId,actual){
    if(!this.#pending.has(requestId))fail('unknown reservation');
    if(actual!==null&&!integer(actual))fail('invalid usage');
    // Unknown billing after dispatch counts the whole reservation; actual overage is recorded, not hidden.
    this.#used+=actual===null?this.#pending.get(requestId):actual;
    this.#pending.delete(requestId);this.#closed.add(requestId);
  }
  checkpoint(){return {limit:this.#limit,used:this.#used,closed:[...this.#closed],pending:[...this.#pending]}}
  static restore(data,limit,{recoverPending=false}={}){
    record(data);if(data.limit!==limit||!integer(data.used,0,Number.MAX_SAFE_INTEGER))fail('invalid budget checkpoint');
    const b=new Budget(limit),closed=unique(list(data.closed,20000).map(requireId));
    const pending=list(data.pending,100).map(pair=>{
      if(!Array.isArray(pair)||pair.length!==2||!integer(pair[1],1,limit))fail('invalid reservation checkpoint');
      return [requireId(pair[0]),pair[1]];
    });
    unique([...closed,...pending.map(p=>p[0])]);
    if(pending.length&&!recoverPending)fail('pending request');
    b.#used=data.used+pending.reduce((n,p)=>n+p[1],0);
    if(!Number.isSafeInteger(b.#used))fail('invalid usage total');
    b.#closed=new Set([...closed,...pending.map(p=>p[0])]);return b;
  }
  get remaining(){return Math.max(0,this.#limit-this.#used-[...this.#pending.values()].reduce((a,b)=>a+b,0))}
  get used(){return this.#used}
}
// In-memory CAS fixture only: real authenticated durable adapter must implement this interface.
export class MemoryStore {
  #records=new Map();
  #key(account,campaign){return requireId(account)+':'+requireId(campaign)}
  read(account,campaign){const data=this.#records.get(this.#key(account,campaign));return data?copy(data):null}
  write(account,campaign,expected,value){
    const key=this.#key(account,campaign),old=this.#records.get(key);
    if(value.schema!==SCHEMA||value.accountId!==account||value.campaignId!==campaign||!integer(value.revision))fail('scope mismatch');
    if((old?.revision??null)!==expected|| (old&&value.revision<=old.revision))fail('storage conflict');
    this.#records.set(key,copy(value));return value.revision;
  }
}

// Network-agnostic generation coordinator: requires trusted caller and validated transport.
// The transport must return { turn, usage } and must never use a credential from story data.
// The caller must explicitly approve a proposed turn (e.g. policy validator or review UI).
export async function generateTurn({engine,budget,profile,requestId,ceiling,actorId,query,transport,approve,signal}){
  if(typeof transport!=='function'||typeof approve!=='function')fail('missing generation adapter');
  const checked=apiProfile(profile), revision=engine.snapshot().revision;
  const context=engine.context({actorId,query,maxChars:checked.contextChars});
  if(signal?.aborted)fail('cancelled');
  budget.reserve(requestId,ceiling); let billed=null;
  try{
    const reply=await transport({profile:checked,context,requestId,signal});
    if(integer(reply?.usage))billed=reply.usage;
    if(signal?.aborted)fail('cancelled');
    if(engine.snapshot().revision!==revision)fail('stale revision');
    if(!reply?.turn||!(await approve(copy(reply.turn),{revision,actorId})))fail('proposal rejected');
    if(signal?.aborted)fail('cancelled');
    return engine.advance(reply.turn,revision);
  }finally{
    budget.settle(requestId,billed);
  }
}
