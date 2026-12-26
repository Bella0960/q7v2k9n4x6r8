import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';
const root=fileURLToPath(new URL('..',import.meta.url));
const F='MAO-FFFFFFFFFFFF',A='MAO-AAAAAAAAAAAA',B='MAO-BBBBBBBBBBBB',C='MAO-CCCCCCCCCCCC';
const token=id=>('fixture-creator-market-'+id).padEnd(48,'x');
const common={modules:true,modulesRoot:root,modulesRules:[{type:'ESModule',include:['**/*.js','**/*.mjs']}],scriptPath:fileURLToPath(new URL('creator-market-workerd.fixture.mjs',import.meta.url)),compatibilityDate:'2026-01-01',compatibilityFlags:['nodejs_compat'],durableObjects:{CLOUD_DB:{className:'MarketCloud',useSQLite:true}}};
const mf=new Miniflare({workers:[
 {...common,name:'market-app',bindings:{MAO_IDENTITY_MODE:'delegated_preview',MAO_IDENTITY_AUTHORITY_MODE:'existing_worker',MAO_QA_AUTHORITY_WORKER:'maomao-identity-core',MAO_EXPECTED_FOUNDER_ID:F,MAO_QA_CREATOR_MARKET_ENABLED:'true'},serviceBindings:{MAO_IDENTITY_AUTHORITY:'market-identity'}},
 {...common,name:'market-identity',bindings:{MAO_IDENTITY_MODE:'local',MAO_QA_ISOLATED_IDENTITY_CORE:'true',MAO_QA_FOUNDER_ID:F}}
]});
try{
 const base=await mf.ready;
 assert.equal((await fetch(new URL('/fixture-seed',base))).status,204);
 assert.equal((await (await fetch(new URL('/fixture-schema',base))).json()).market,true);
 assert.equal((await (await fetch(new URL('/fixture-authority-schema',base))).json()).market,false,'identity core is not migrated for catalog');
 for(const [path,expected] of [['/api/admin/cloud/health',22],['/fixture-authority-health',20]]){
  const response=await fetch(new URL(path,base),{headers:{cookie:'MAO_SESSION='+token(F),'x-mao-account-context':F}});
  assert.equal(response.status,200,path);
  const schema=(await response.json()).section.checks.find(check=>check.id==='schema_migrations');
  assert.equal(schema.state,'ok',path);
  assert.deepEqual(schema.facts,{applied:expected,expected,pending:[],unknownApplied:0},path);
 }
 console.log('PASS real Workerd health: gateway 22/22, isolated identity core 20/20');
 async function call(actor,path,method='GET',body){
  const r=await fetch(new URL('/api/creator-market'+path,base),{method,headers:{...(actor?{cookie:'MAO_SESSION='+token(actor),'x-mao-account-context':actor}:{}),...(method==='POST'?{origin:base.origin,'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  return {status:r.status,data:await r.json()};
 }
 assert.equal((await call(null,'/status')).status,401);
 assert.equal((await call(C,'/items')).status,403);
 for(const accountId of [A,B]){const r=await call(F,'/members','POST',{accountId,approved:true});assert.equal(r.status,200,JSON.stringify(r.data));}
 const body={category:'persona',title:'原创角色',description:'原创素材',authorLabel:'作者',rightsVersion:'creator-market-qa-v1',agreement:true,payload:{name:'虚构角色',persona:'真实内测中的虚构设定',tone:'',appearanceDescription:'',styleKeywords:''}};
 const submitted=await call(A,'/items','POST',body);assert.equal(submitted.status,200,JSON.stringify(submitted.data));const id=submitted.data.item.id;
 assert.equal((await call(B,'/items/'+id)).status,404);
 assert.equal((await call(F,'/items/'+id+'/review','POST',{decision:'approve',reason:'原创确认'})).status,200);
 assert.deepEqual((await call(B,'/items/'+id+'/install')).data.payload,body.payload);
 assert.equal((await call(B,'/items/'+id+'/favorite','POST',{saved:true})).status,200);
 assert.equal((await (await fetch(new URL('/fixture-revoke',base))).status),204);
 assert.equal((await call(B,'/items/'+id+'/install')).status,401);
 assert.equal((await call(A,'/items/'+id+'/withdraw','POST',{})).status,200);
 console.log('PASS real Workerd SQLite DO + actual separate identity Worker service binding: QA-only migration, founder cohort, pending review, cross-account use, central revocation and withdrawal');
}finally{await mf.dispose();}
