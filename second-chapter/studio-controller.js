import {QuickTravel} from './quick-travel.js';
import {readOpportunity} from './origins.js';
import {playerFromFields} from './player.js';
// UI-facing application controller; account, storage and fetch are injected. No global secrets.
import { Budget, apiProfile } from './engine.js';
import { suggestCasting, approveCasting } from './quick-travel.js';
import { createModelTransport } from './model-transport.js';
import { DurableQuickTravel } from './persistence.js';
import { exportCampaign, importCampaignCopy } from './backup.js';
const fail=m=>{throw Error(m)};
const text=(s,n=1000)=>typeof s==='string'&&s.trim()&&s.length<=n?s.trim():fail('请填写完整且符合长度限制的内容');
const optional=(s,n=1000)=>s==null||s.trim()===''?'':text(s,n);
const parseLines=(s,max=40)=>{const l=(s??'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);if(l.length>max)fail('内容条数过多');return [...new Set(l.map(x=>text(x,1000)))]};
const clone=x=>JSON.parse(JSON.stringify(x));
export async function independentProfile(config,cryptoImpl=globalThis.crypto){
  let u;try{u=new URL(config.endpoint)}catch{fail('请输入完整 HTTPS 接口地址')}
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!u.pathname.endsWith('/chat/completions'))fail('接口须为 HTTPS 完整 chat/completions 地址，不含参数');
  const model=text(config.model,200),key=text(config.key,4096);
  if(/[\r\n]/.test(key))fail('密钥格式不合法');
  const identity=config.savedIdentity?[u.href,model,config.savedIdentity]:[u.href,model];
  const digest=await cryptoImpl.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(identity)));
  const ref='sc-'+[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
  return {profile:apiProfile({mode:'independent',profileRef:ref,contextChars:Number(config.contextChars),maxOutputTokens:Number(config.maxOutputTokens),tokenLimit:Number(config.tokenLimit)}),
    credential:{mode:'independent',profileRef:ref,endpoint:u.href,model,apiKey:key}};
}
export function draftWorld(data,index){
  const title=text(data.title,100),genre=text(data.genre,100),scene=text(data.scene,100);
  const opening=text(data.opening,1000),rules=parseLines(data.rules,47);
  const quest=optional(data.quest,1000),hint=optional(data.hint,1000);
  const event=optional(data.plannedEvent,1000),eventTick=Number(data.eventTick);
  if(event&&(!Number.isSafeInteger(eventTick)||eventTick<1||eventTick>10000))fail('原定事件回合须为 1–10000');
  return {opportunity:readOpportunity(data),id:'world-'+index,title,genre,modes:['quick-travel'],locations:['scene'],entryLocation:'scene',
    rules:[...new Set(['初始场景：'+scene,'开篇：'+opening,...rules])],originalEnding:optional(data.originalEnding,2000),scheduled:event?[{id:'planned-event',at:eventTick,text:event,unlessFlag:'prevent-planned-event'}]:[],
    objectives:quest?[{id:'mission',text:quest,publicHint:hint}]:[],player:playerFromFields(data)};
}
export function castProposal(data){
  return {name:text(data.name,100),identity:text(data.identity),personality:parseLines(data.personality,39),
    speech:text(data.speech,900),values:parseLines(data.values),nativeHistory:parseLines(data.nativeHistory,50),
    goals:parseLines(data.goals),location:'scene'};
}
export class StudioController{
  #roles;#store;#config;#budget;#transport;#runtime;#seq=0;#busy=false;#fetch;#apiLibrary;
  constructor({roles,store,fetchImpl,apiLibrary}){this.#roles=roles;this.#store=store;this.#fetch=fetchImpl;this.#apiLibrary=apiLibrary;this.#check()}
  #check(){if(this.#roles.isCurrentAccount(this.#roles.accountId)!==true)fail('账号已切换，请重新进入')}
  async #op(fn){this.#check();if(this.#busy)fail('正在处理，请稍候');this.#busy=true;try{return await fn()}finally{this.#busy=false}}
  #connected(){this.#check();if(!this.#config)fail('请先配置独立 API');return this.#config.profile}
  #allowConnection(){
    if(this.#runtime)fail('请先退出当前剧本');
    if(this.#budget?.used>0)fail('当前选角已有费用，请先创建剧本或明确结束草稿');
  }
  #configure(result,resolver){
    this.#check();this.#config=result;this.#budget=new Budget(result.profile.tokenLimit);
    const accountId=this.#roles.accountId;
    this.#transport=createModelTransport({isCurrentAccount:this.#roles.isCurrentAccount,fetchImpl:this.#fetch,
      resolveProfile:async args=>{
        this.#check();if(args.accountId!==accountId||args.mode!=='independent'||args.profileRef!==this.#config?.profile.profileRef)fail('API 方案不匹配');
        const credential=await resolver();this.#check();
        return {...credential,accountId};
      }});
    return this.connection();
  }
  async connect(config){return this.#op(async()=>{
    this.#allowConnection();
    const result=await independentProfile(config);
    return this.#configure(result,async()=>result.credential);
  })}
  listSavedProfiles(){this.#check();if(!this.#apiLibrary)return [];if(this.#apiLibrary.accountId!==this.#roles.accountId)fail('API 方案账号不匹配');return this.#apiLibrary.list()}
  async connectSaved(profileId,limits){return this.#op(async()=>{
    this.#allowConnection();
    if(!this.#apiLibrary||this.#apiLibrary.accountId!==this.#roles.accountId)fail('API 方案仓库不可用');
    const accountId=this.#roles.accountId;let first=this.#apiLibrary.get(profileId);
    if(first.accountId!==accountId||first.profileId!==String(profileId))fail('API 方案账号或ID不匹配');
    const identity=[accountId,first.profileId];
    const result=await independentProfile({...limits,endpoint:first.endpoint,model:first.model,key:first.key,savedIdentity:identity});
    const pinned=result.profile.profileRef;
    // Selection only: keep no copied long-lived secret. Read the explicitly chosen ID again for each request,
    // require endpoint and model identity unchanged; changing global selection has no effect.
    const safeResult={profile:result.profile,credential:{model:result.credential.model,profileRef:pinned,mode:'independent',endpoint:result.credential.endpoint}};
    first=null;result.credential.apiKey='';
    return this.#configure(safeResult,async()=>{
      const fresh=this.#apiLibrary.get(profileId);
      if(fresh.accountId!==accountId||fresh.profileId!==String(profileId))fail('API 方案账号或ID不匹配');
      const checked=await independentProfile({...limits,endpoint:fresh.endpoint,model:fresh.model,key:fresh.key,savedIdentity:identity});
      if(checked.profile.profileRef!==pinned)fail('所选 API 方案的接口或模型已变化，请明确重新配置');
      return checked.credential;
    });
  })}
  connection(){this.#check();return this.#config?{model:this.#config.credential.model,profileRef:this.#config.profile.profileRef,used:this.#budget.used,remaining:this.#budget.remaining}:null}
  listRoles(){this.#check();return this.#roles.list()}
  async listCampaigns(){
    this.#check();const rows=await this.#store.list(this.#roles.accountId);this.#check();
    return rows.sort((a,b)=>(b.updated??0)-(a.updated??0));
  }
  browse(campaignId){return this.#op(async()=>{
    const accountId=this.#roles.accountId,row=await this.#store.read(accountId,campaignId);this.#check();
    if(!row||row.accountId!==accountId||row.campaignId!==campaignId)fail('找不到这本剧本');
    if(row.pending)fail('此剧本有未确认的生成记录，请从剧本档案继续阅读');
    return QuickTravel.restore({accountId,campaignId,checkpoint:row.checkpoint,isCurrentAccount:this.#roles.isCurrentAccount,
      transport:async()=>fail('只读浏览不能请求模型')}).atlas();
  })}
  exportBackup(campaignId){return this.#op(()=>exportCampaign({store:this.#store,accountId:this.#roles.accountId,campaignId,isCurrentAccount:this.#roles.isCurrentAccount}))}
  importBackup(raw,newCampaignId){return this.#op(()=>{
    if(this.#runtime)fail('请先退出当前剧本');
    return importCampaignCopy({store:this.#store,accountId:this.#roles.accountId,raw,newCampaignId,isCurrentAccount:this.#roles.isCurrentAccount});
  })}
  async suggest({world,roleId,policy,desiredIdentity,signal}){return this.#op(async()=>{
    const profile=this.#connected(),role=this.#roles.get(roleId);
    return suggestCasting({accountId:this.#roles.accountId,role,world,actorId:'actor',policy,desiredIdentity,profile,budget:this.#budget,
      transport:this.#transport,isCurrentAccount:this.#roles.isCurrentAccount,requestId:'cast-'+(++this.#seq),signal});
  })}
  approve({world,roleId,policy,proposal,actorId='actor',memories='',original=false,bond}){this.#check();if(this.#busy)fail('正在处理');
    const role=original?{id:'local-'+actorId,name:proposal.name}:this.#roles.get(roleId);
    return approveCasting(role,world,{actorId,policy,proposal,bond,
      approvedMemories:parseLines(memories,100).map(text=>({text,tags:[]}))});
  }
  async create({title,worlds,campaignId}){return this.#op(async()=>{
    const profile=this.#connected();if(this.#runtime)fail('请先退出当前剧本');
    if(!Array.isArray(worlds)||!worlds.length||worlds.some(w=>!w.roles?.length))fail('每个世界都需要确认选角');
    this.#runtime=await DurableQuickTravel.create({store:this.#store,accountId:this.#roles.accountId,campaignId,spec:{title:text(title,100),worlds:clone(worlds)},
      profile,budgetCheckpoint:this.#budget.checkpoint(),transport:this.#transport,isCurrentAccount:this.#roles.isCurrentAccount});
    // Casting spend is now in the campaign checkpoint. A new draft starts a new budget.
    this.#budget=new Budget(profile.tokenLimit);this.#seq=0;return this.#runtime.view();
  })}
  async open(campaignId,timeline){return this.#op(async()=>{
    const profile=this.#connected();if(this.#runtime||this.#budget.used)fail('请先退出剧本或完成当前选角草稿');
    const restored=await DurableQuickTravel.open({store:this.#store,accountId:this.#roles.accountId,campaignId,profile,transport:this.#transport,isCurrentAccount:this.#roles.isCurrentAccount});
    if(timeline!==undefined&&!restored.view().timelines.some(x=>x.active&&x.id===timeline))await restored.selectTimeline(timeline);
    this.#runtime=restored;
    return restored.view();
  })}
  #playing(){this.#check();return this.#runtime??fail('未打开剧本')}
  view(){return this.#playing().view()}
  history(opts){return this.#playing().history(opts)}
  memories(opts){return this.#playing().memories(opts)}
  keepsakes(args){return this.#playing().keepsakes(args)}
  passages(args){return this.#playing().passages(args)}
  collect(args){return this.#op(()=>this.#playing().collect(args))}
  closeThread(args){return this.#op(()=>this.#playing().closeThread(args))}
  perspective(args){return this.#playing().perspective(args)}
  decide(args){return this.#op(()=>this.#playing().decide(args))}
  aside(args){return this.#op(()=>this.#playing().aside(args))}
  narrate(args){return this.#op(()=>this.#playing().narrate(args))}
  relay(args){return this.#op(()=>this.#playing().relay(args))}
  chat(args){return this.#op(()=>this.#playing().chat(args))}
  autonomous(args){return this.#op(()=>this.#playing().autonomous(args))}
  chooseRoute(route){return this.#op(()=>this.#playing().chooseRoute(route))}
  branch(){return this.#op(()=>this.#playing().branch())}
  selectTimeline(timeline){return this.#op(()=>this.#playing().selectTimeline(timeline))}
  setMode(mode){return this.#op(()=>this.#playing().setMode(mode))}
  direct(args){return this.#op(()=>this.#playing().direct(args))}
  remember(args){return this.#op(()=>this.#playing().remember(args))}
  preventEvent(id,evidence){return this.#op(()=>this.#playing().preventEvent(id,evidence))}
  confirm(objectiveId,evidence){return this.#op(()=>this.#playing().confirmObjective(objectiveId,{evidence:evidence?.trim()||undefined}))}
  travel(){return this.#op(()=>this.#playing().travel())}
  leave(){this.#check();if(this.#busy)fail('正在处理');this.#runtime=null}
  discardDraft(){this.#check();if(this.#busy||this.#runtime)fail('不能结束当前草稿');this.#budget=this.#config?new Budget(this.#config.profile.tokenLimit):null;this.#seq=0}
}
