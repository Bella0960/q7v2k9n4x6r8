import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../../worker/lib/app.js';
import { createStore } from '../../worker/lib/store.js';
import { applyMigrations, runtimeMigrations } from '../../worker/lib/migrations.js';
import { sha256Hex } from '../../worker/lib/crypto.js';

export const ACTORS={F:'MAO-FFFFFFFFFFFF',A:'MAO-AAAAAAAAAAAA',B:'MAO-BBBBBBBBBBBB',C:'MAO-CCCCCCCCCCCC'};
export const ROOT='/api/creator-market';
export const RIGHTS='creator-market-qa-v1';
export const submission=(category,payload,name='测试作品')=>({category,title:name,description:'原创内测样式',authorLabel:'原创作者',payload,agreement:true,rightsVersion:RIGHTS});
export const persona=()=>({name:'新角色',persona:'原创故事设定',tone:'温和',appearanceDescription:'',styleKeywords:''});
export const worldbook=()=>({title:'奇幻图书馆',entries:[{name:'第一章',content:'安静的夜晚',keywords:['图书馆']}]});
export const bubble=()=>({values:Object.fromEntries(['myBubble','partnerBubble'].flatMap((p,i)=>[['Bg',i?'#FFF7F7':'#E7EFE9'],['Color','#222222'],['Opacity',88],['RadiusTL',16],['RadiusTR',16],['RadiusBR',16],['RadiusBL',16]].map(([k,v])=>[p+k,v]))),extras:{myBubbleTextAlign:'left',partnerBubbleTextAlign:'left'}});
export async function fixture({enabled=true,media=false,origin='https://preview.example.test'}={}){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');const exec=(sql,...args)=>{const st=db.prepare(sql);return /^\s*(SELECT|PRAGMA)\b/i.test(sql)||/\bRETURNING\b/i.test(sql)?st.all(...args): (st.run(...args),[]);};
 const accounts=new Map(), tokens=new Map(), authorityEnabled=new Map();
 const env={MAO_IDENTITY_MODE:'delegated_preview',MAO_IDENTITY_AUTHORITY_MODE:'existing_worker',MAO_QA_AUTHORITY_WORKER:'maomao-identity-core',MAO_EXPECTED_FOUNDER_ID:ACTORS.F,MAO_QA_CREATOR_MARKET_ENABLED:enabled?'true':'false',MAO_QA_CREATOR_MEDIA_ENABLED:media?'true':'false',MAO_IDENTITY_AUTHORITY:{async fetch(req){
   const token=req.headers.get('authorization')?.replace(/^Bearer /,'')||'',a=accounts.get(token);
   if(!a||authorityEnabled.get(a.id)===false)return Response.json({ok:false,error:{code:'LOGIN_REQUIRED'}},{status:401});
   return Response.json({ok:true,account:a});
 }}};
 const store=createStore(exec);applyMigrations(exec,Date.now(),null,runtimeMigrations(env));
 let clock=Date.now();
 async function addAccount(id,role='user'){
  const username='synthetic_'+id.slice(4).toLowerCase();
  const token=('synthetic_'+id.slice(4)+'_').padEnd(48,'x');
  exec('INSERT INTO mao_accounts(id,username,username_key,password_salt,password_hash,role,status,authorized_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?, ?,?,?)',id,username,username,'salt','hash',role,'active',clock,clock,clock);
  const a={id,username,role,status:'active'};if(role==='super_admin')a.founderNumber='001';accounts.set(token,a);tokens.set(id,token);
  assertSession(await store.createMaoAccountSession({id:'session_'+id,accountId:id,tokenHash:await sha256Hex(token),now:clock,expiresAt:clock+3600000}));
  return token;
 }
 function assertSession(v){if(!v)throw Error('synthetic fixture could not create session');}
 for(const [key,id] of Object.entries(ACTORS))await addAccount(id,key==='F'?'super_admin':'user');
 const app=createApp({store,env,now:()=>++clock});
 async function call(id,path,method='GET',body,headers={}){
  const req=new Request(origin+ROOT+path,{method,headers:{...(id?{cookie:'MAO_SESSION='+tokens.get(id),'x-mao-account-context':id}:{}),...(method==='GET'?{}:{origin,'content-type':'application/json'}),...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const res=await app(req);return {status:res.status,data:await res.json(),headers:res.headers};
 }
 return {db,exec,store,app,call,tokens,authorityEnabled,addAccount,env};
}
