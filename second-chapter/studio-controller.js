// UI-facing application controller; account, storage and fetch are injected. No global secrets.
import { Budget, apiProfile } from './engine.js';
import { suggestCasting, approveCasting } from './quick-travel.js';
import { createModelTransport } from './model-transport.js';
import { DurableQuickTravel } from './persistence.js';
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
  const digest=await cryptoImpl.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([u.href,model])));
  const ref='sc-'+[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
  return {profile:apiProfile({mode:'independent',profileRef:ref,contextChars:Number(config.contextChars),maxOutputTokens:Number(config.maxOutputTokens),tokenLimit:Number(config.tokenLimit)}),
    credential:{mode:'independent',profileRef:ref,endpoint:u.href,model,apiKey:key}};
}
export function draftWorld(data,index){
  const title=text(data.title,100),genre=text(data.genre,100),scene=text(data.scene,100);
  const opening=text(data.opening,1000),rules=parseLines(data.rules,47);
  const quest=optional(data.quest,1000),hint=optional(data.hint,1000);
  return {id:'world-'+index,title,genre,modes:['quick-travel'],locations:['scene'],entryLocation:'scene',
    rules:[...new Set(['初始场景：'+scene,'开篇：'+opening,...rules])],originalEnding:optional(data.originalEnding,2000),scheduled:[],
    objectives:quest?[{id:'mission',text:quest,publicHint:hint}]:[],player:{name:text(data.playerName,100),cover:text(data.cover,1000),privateKnowledge:optional(data.privateKnowledge,4000)}};
}
export function castProposal(data){
  return {name:text(data.name,100),identity:text(data.identity),personality:parseLines(data.personality,39),
    speech:text(data.speech,900),values:parseLines(data.values),nativeHistory:parseLines(data.nativeHistory,50),
    goals:parseLines(data.goals),location:'scene'};
}
export class StudioController{
  #roles;#store;#config;#budget;#transport;#runtime;#seq=0;#busy=false;#fetch;
  constructor({roles,store,fetchImpl}){this.#roles=roles;this.#store=store;this.#fetch=fetchImpl;this.#check()}
  #check(){if(this.#roles.isCurrentAccount(this.#roles.accountId)!==true)fail('账号已切换，请重新进入')}
  async #op(fn){this.#check();if(this.#busy)fail('正在处理，请稍候');this.#busy=true;try{return await fn()}finally{this.#busy=false}}
  #connected(){this.#check();if(!this.#config)fail('请先配置独立 API');return this.#config.profile}
  async connect(config){return this.#op(async()=>{
    if(this.#runtime)fail('请先退出当前剧本');
    if(this.#budget?.used>0)fail('当前选角已有费用，请先创建剧本或明确结束草稿');
    const result=await independentProfile(config);this.#check();this.#config=result;this.#budget=new Budget(result.profile.tokenLimit);
    const accountId=this.#roles.accountId;
    this.#transport=createModelTransport({isCurrentAccount:this.#roles.isCurrentAccount,fetchImpl:this.#fetch,
      resolveProfile:async args=>{
        this.#check();if(args.accountId!==accountId||args.mode!=='independent'||args.profileRef!==this.#config?.profile.profileRef)fail('API 方案不匹配');
        return {...this.#config.credential,accountId};
      }});
    return this.connection();
  })}
  connection(){this.#check();return this.#config?{model:this.#config.credential.model,profileRef:this.#config.profile.profileRef,used:this.#budget.used,remaining:this.#budget.remaining}:null}
  listRoles(){this.#check();return this.#roles.list()}
  async listCampaigns(){this.#check();return this.#store.list(this.#roles.accountId)}
  async suggest({world,roleId,policy,desiredIdentity,signal}){return this.#op(async()=>{
    const profile=this.#connected(),role=this.#roles.get(roleId);
    return suggestCasting({accountId:this.#roles.accountId,role,world,actorId:'actor',policy,desiredIdentity,profile,budget:this.#budget,
      transport:this.#transport,isCurrentAccount:this.#roles.isCurrentAccount,requestId:'cast-'+(++this.#seq),signal});
  })}
  approve({world,roleId,policy,proposal,memories=''}){this.#check();if(this.#busy)fail('正在处理');
    return approveCasting(this.#roles.get(roleId),world,{actorId:'actor',policy,proposal,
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
  async open(campaignId){return this.#op(async()=>{
    const profile=this.#connected();if(this.#runtime||this.#budget.used)fail('请先退出剧本或完成当前选角草稿');
    this.#runtime=await DurableQuickTravel.open({store:this.#store,accountId:this.#roles.accountId,campaignId,profile,transport:this.#transport,isCurrentAccount:this.#roles.isCurrentAccount});
    return this.#runtime.view();
  })}
  #playing(){this.#check();return this.#runtime??fail('未打开剧本')}
  view(){return this.#playing().view()}
  history(opts){return this.#playing().history(opts)}
  chat(args){return this.#op(()=>this.#playing().chat(args))}
  confirm(objectiveId,evidence){return this.#op(()=>this.#playing().confirmObjective(objectiveId,{evidence:evidence?.trim()||undefined}))}
  travel(){return this.#op(()=>this.#playing().travel())}
  leave(){this.#check();if(this.#busy)fail('正在处理');this.#runtime=null}
  discardDraft(){this.#check();if(this.#busy||this.#runtime)fail('不能结束当前草稿');this.#budget=this.#config?new Budget(this.#config.profile.tokenLimit):null;this.#seq=0}
}
