import {shelfLabel} from './shelf.js';
// Candidate v1 IndexedDB storage. Do not activate in production until MAO backup/restore registration
// and authenticated page routing are coordinated. All writes use a single-transaction CAS.
import { QuickTravel } from './quick-travel.js';
const copy=x=>JSON.parse(JSON.stringify(x));
const fail=m=>{throw Error(m)};
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(x)&&!['constructor','prototype','__proto__'].includes(x)?x:fail('invalid id');
const safe=x=>Number.isSafeInteger(x)&&x>=0;
const DB_NAME='mao-second-chapter-v1',TABLE='campaigns';
const key=(a,c)=>[id(a),id(c)];
function validateRow(row,a,c){
  if(!row||row.accountId!==a||row.campaignId!==c||!safe(row.revision)||row.revision<1||!row.checkpoint||
      row.checkpoint.accountId!==a||row.checkpoint.campaignId!==c||row.checkpoint.version!==1||
      !row.checkpoint.budget||!Array.isArray(row.checkpoint.budget.pending))fail('invalid saved record');
  if(row.pending!==null&&(!row.pending||typeof row.pending.requestId!=='string'||!safe(row.pending.until)
      ||row.checkpoint.budget.pending.length!==1||row.checkpoint.budget.pending[0]?.[0]!==row.pending.requestId))fail('invalid pending record');
  if(row.pending===null&&row.checkpoint.budget.pending.length)fail('unmarked pending request');
  return row;
}

export class IndexedCampaignStore {
  #db; #owns;
  constructor(db,isCurrentAccount){this.#db=db;this.#owns=isCurrentAccount}
  static async open({indexedDB,isCurrentAccount,accountId,name=DB_NAME}){
    id(accountId);
    if(typeof isCurrentAccount!=='function'||isCurrentAccount(accountId)!==true||!indexedDB)fail('account scope unavailable');
    const db=await new Promise((resolve,reject)=>{
      let req;try{req=indexedDB.open(name,1)}catch{reject(Error('save database unavailable'));return}
      let rejected=false;
      req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(TABLE))req.result.createObjectStore(TABLE,{keyPath:['accountId','campaignId']})};
      req.onerror=()=>reject(Error('save database unavailable'));
      req.onblocked=()=>{rejected=true;reject(Error('save database blocked'))};
      req.onsuccess=()=>{if(rejected){req.result.close();return}resolve(req.result)};
    });
    if(isCurrentAccount(accountId)!==true){db.close();fail('account changed')}
    db.onversionchange=()=>db.close();
    // A handle opened in one account cannot be repurposed in another, even for admin physical DB.
    return new IndexedCampaignStore(db,a=>a===accountId&&isCurrentAccount(accountId)===true);
  }
  close(){this.#db.close()}
  #assert(a){if(this.#owns(a)!==true)fail('account changed')}
  #transaction(a,c,mode,operation){
    this.#assert(a);const k=key(a,c);
    return new Promise((resolve,reject)=>{
      let tx,why='save transaction failed',result;
      try{tx=this.#db.transaction(TABLE,mode)}catch{reject(Error(why));return}
      const stop=message=>{why=message;try{tx.abort()}catch{reject(Error(why))}};
      tx.oncomplete=()=>{try{this.#assert(a);resolve(copy(result))}catch(e){reject(e)}};
      tx.onabort=()=>reject(Error(why));
      tx.onerror=()=>{why='save transaction failed'};
      const store=tx.objectStore(TABLE),req=store.get(k);
      req.onsuccess=()=>{
        try{this.#assert(a);const row=req.result??null;if(row)validateRow(row,a,c);
          result=operation(row,store);
        }catch(e){stop(e.message)}
      };
    });
  }
  read(a,c){return this.#transaction(a,c,'readonly',row=>row)}
  list(a){
    this.#assert(a);
    return new Promise((resolve,reject)=>{
      let tx,rows=[],why='save list failed';
      try{tx=this.#db.transaction(TABLE,'readonly')}catch{reject(Error(why));return}
      tx.oncomplete=()=>{try{this.#assert(a);resolve(copy(rows))}catch(e){reject(e)}};
      tx.onabort=()=>reject(Error(why));tx.onerror=()=>{why='save list failed'};
      // Restrict cursor to this account at the database level; no getAll of other accounts.
      const req=tx.objectStore(TABLE).openCursor(IDBKeyRange.bound([a,''],[a,'\uffff']));
      req.onsuccess=()=>{
        try{
          this.#assert(a);const cursor=req.result;if(!cursor)return;
          const row=validateRow(cursor.value,a,cursor.value.campaignId);
          let label={};
          try{label=shelfLabel(row.checkpoint)}catch{/* Legacy or damaged entry: defer validation to open. */}
          rows.push({...label,updated:safe(row.updated)?row.updated:0,campaignId:row.campaignId,title:row.checkpoint.spec.title,profileRef:row.checkpoint.profile.profileRef,
            pending:row.pending!==null,revision:row.revision});
          cursor.continue();
        }catch(e){why=e.message;tx.abort()}
      };
    });
  }
  write(a,c,expected,checkpoint,pending=null){
    if(expected!==null&&!safe(expected))fail('invalid expected revision');
    return this.#transaction(a,c,'readwrite',(row,store)=>{
      if((row?.revision??null)!==expected)fail('save conflict; reopen campaign');
      const next=validateRow({updated:Date.now(),accountId:a,campaignId:c,revision:(expected??0)+1,checkpoint:copy(checkpoint),pending:copy(pending)},a,c);
      store.put(next);return next;
    });
  }
}

export class DurableQuickTravel {
  #store; #account; #campaign; #transport; #owns; #clock; #runtime; #revision; #busy=false; #invalid=false;
  constructor({store,accountId,campaignId,transport,isCurrentAccount,clock=Date.now}){
    if(!store||typeof transport!=='function'||typeof isCurrentAccount!=='function'||typeof clock!=='function')fail('missing runtime adapter');
    this.#store=store;this.#account=id(accountId);this.#campaign=id(campaignId);this.#transport=transport;this.#owns=isCurrentAccount;this.#clock=clock;this.#check();
  }
  #check(){if(this.#invalid)fail('save state uncertain; reopen campaign');if(this.#owns(this.#account)!==true)fail('account changed')}
  #idle(){this.#check();if(this.#busy)fail('request in progress')}
  #params(){return {accountId:this.#account,campaignId:this.#campaign,isCurrentAccount:this.#owns,transport:args=>this.#dispatch(args)}}
  static async create(options){
    const d=new DurableQuickTravel(options);d.#runtime=new QuickTravel({...d.#params(),spec:options.spec,profile:options.profile,budgetCheckpoint:options.budgetCheckpoint});
    const row=await d.#store.write(d.#account,d.#campaign,null,d.#runtime.checkpoint());d.#revision=row.revision;d.#check();return d;
  }
  static async open(options){
    const d=new DurableQuickTravel(options),row=await d.#store.read(d.#account,d.#campaign);d.#check();
    if(!row)fail('campaign not found');validateRow(row,d.#account,d.#campaign);
    if(options.profile&&(options.profile.profileRef!==row.checkpoint.profile.profileRef||(options.profile.mode??'independent')!==row.checkpoint.profile.mode))fail('saved API profile mismatch');
    if(row.pending&&row.pending.until>d.#clock())fail('previous request pending; reopen after recovery window');
    d.#runtime=QuickTravel.restore({...d.#params(),checkpoint:row.checkpoint,recoverPending:!!row.pending});d.#revision=row.revision;
    // A crashed dispatch is billed conservatively, never replayed or assigned to another account.
    if(row.pending)await d.#save(null);
    return d;
  }
  view(){this.#check();return this.#runtime.view()}
  history(options){this.#check();return this.#runtime.history(options)}
  memories(options){this.#check();return this.#runtime.memories(options)}
  async #save(pending){
    try{this.#check();const row=await this.#store.write(this.#account,this.#campaign,this.#revision,this.#runtime.checkpoint(),pending);
      this.#check();this.#revision=row.revision}
    catch(error){this.#invalid=true;throw error}
  }
  async #dispatch(args){
    // Persist the reservation before touching the paid service; expiry exceeds adapter's max timeout.
    await this.#save({requestId:args.requestId,until:this.#clock()+300000});
    this.#check();
    return this.#transport(args);
  }
  async #operation(fn){
    this.#idle();this.#busy=true;
    try{
      let result,error;try{result=await fn()}catch(e){error=e}
      if(!this.#invalid)await this.#save(null);
      if(error)throw error;
      return result;
    }finally{this.#busy=false}
  }
  keepsakes(args){this.#check();return this.#runtime.keepsakes(args)}
  passages(args){this.#check();return this.#runtime.passages(args)}
  collect(args){return this.#operation(()=>this.#runtime.collect(args))}
  closeThread(args){return this.#operation(()=>this.#runtime.closeThread(args))}
  perspective(args){this.#check();return this.#runtime.perspective(args)}
  decide(args){return this.#operation(()=>this.#runtime.decide(args))}
  aside(args){return this.#operation(()=>this.#runtime.aside(args))}
  narrate(args){return this.#operation(()=>this.#runtime.narrate(args))}
  relay(args){return this.#operation(()=>this.#runtime.relay(args))}
  chat(args){return this.#operation(()=>this.#runtime.chat(args))}
  autonomous(args){return this.#operation(()=>this.#runtime.autonomous(args))}
  chooseRoute(route){return this.#operation(()=>this.#runtime.chooseRoute(route))}
  branch(){return this.#operation(()=>this.#runtime.branch())}
  selectTimeline(timeline){return this.#operation(()=>this.#runtime.selectTimeline(timeline))}
  setMode(mode){return this.#operation(()=>this.#runtime.setMode(mode))}
  direct(args){return this.#operation(()=>this.#runtime.direct(args))}
  remember(args){return this.#operation(()=>this.#runtime.remember(args))}
  preventEvent(id,evidence){return this.#operation(()=>this.#runtime.preventEvent(id,evidence))}
  move(location){return this.#operation(()=>this.#runtime.move(location))}
  confirmObjective(objectiveId,options){return this.#operation(()=>this.#runtime.confirmObjective(objectiveId,options))}
  travel(){return this.#operation(()=>this.#runtime.travel())}
}
