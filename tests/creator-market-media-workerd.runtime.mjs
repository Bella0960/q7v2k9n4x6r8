import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {createHash,randomBytes} from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';
const root=fileURLToPath(new URL('..',import.meta.url));
const F='MAO-FFFFFFFFFFFF',A='MAO-AAAAAAAAAAAA',B='MAO-BBBBBBBBBBBB',C='MAO-CCCCCCCCCCCC';
const token=id=>('fixture-creator-market-'+id).padEnd(48,'x');
const common={modules:true,modulesRoot:root,modulesRules:[{type:'ESModule',include:['**/*.js','**/*.mjs']}],scriptPath:fileURLToPath(new URL('creator-market-workerd.fixture.mjs',import.meta.url)),compatibilityDate:'2026-01-01',compatibilityFlags:['nodejs_compat'],durableObjects:{CLOUD_DB:{className:'MarketCloud',useSQLite:true}}};
const mf=new Miniflare({workers:[
 {...common,name:'market-app',bindings:{MAO_IDENTITY_MODE:'delegated_preview',MAO_IDENTITY_AUTHORITY_MODE:'existing_worker',MAO_QA_AUTHORITY_WORKER:'maomao-identity-core',MAO_EXPECTED_FOUNDER_ID:F,MAO_QA_CREATOR_MARKET_ENABLED:'true',MAO_QA_CREATOR_MEDIA_ENABLED:'true'},serviceBindings:{MAO_IDENTITY_AUTHORITY:'market-identity'}},
 {...common,name:'market-identity',bindings:{MAO_IDENTITY_MODE:'local',MAO_QA_ISOLATED_IDENTITY_CORE:'true',MAO_QA_FOUNDER_ID:F}}
]});
try{
 const base=await mf.ready;
 assert.equal((await fetch(new URL('/fixture-seed',base))).status,204);
 assert.equal((await (await fetch(new URL('/fixture-schema',base))).json()).market,true);
 assert.equal((await (await fetch(new URL('/fixture-authority-schema',base))).json()).market,false,'identity core is not migrated for catalog');
 async function call(actor,path,method='GET',body){
  const r=await fetch(new URL('/api/creator-market'+path,base),{method,headers:{...(actor?{cookie:'MAO_SESSION='+token(actor),'x-mao-account-context':actor}:{}),...(method==='POST'?{origin:base.origin,'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  return {status:r.status,data:await r.json()};
 }
 assert.equal((await call(null,'/status')).status,401);
 assert.equal((await call(C,'/items')).status,403);
 for(const accountId of [A,B]){const r=await call(F,'/members','POST',{accountId,approved:true});assert.equal(r.status,200,JSON.stringify(r.data));}
 const width=200,height=100,raw=Buffer.alloc((width*4+1)*height);
 for(let y=0;y<height;y++)randomBytes(width*4).copy(raw,y*(width*4+1)+1);
 const crc=b=>{let n=0xffffffff;for(const v of b){n^=v;for(let k=0;k<8;k++)n=n&1?(n>>>1)^0xedb88320:n>>>1;}return(n^0xffffffff)>>>0;};
 function chunk(t,d){const h=Buffer.alloc(8),tail=Buffer.alloc(4);h.writeUInt32BE(d.length);h.write(t,4);tail.writeUInt32BE(crc(Buffer.concat([h.subarray(4),d])));return Buffer.concat([h,d,tail]);}
 const h=Buffer.alloc(13);h.writeUInt32BE(width);h.writeUInt32BE(height,4);h[8]=8;h[9]=6;
 const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
 const d=createHash('sha256').update(png).digest();let acc=0,bits=0,idHash='';for(let i=0;i<20;i++){acc=(acc<<8)|d[i];bits+=8;while(bits>=5){bits-=5;idHash+='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[(acc>>>bits)&31];}}
 const asset={id:'as_'+idHash,mime:'image/png',size:png.length,base64:png.toString('base64')};
 const body={category:'sticker',title:'原创表情',description:'原创素材',authorLabel:'作者',rightsVersion:'creator-market-qa-v1',agreement:true,payload:{format:'mao-sticker-pack',v:1,assets:[asset]}};
 assert.ok(Buffer.byteLength(JSON.stringify(body))>64*1024,'real payload crosses first-phase text limit');
 assert.equal((await call(A,'/status')).data.mediaEnabled,true);
 const bad=structuredClone(body);bad.payload.assets[0].id='as_'+'A'.repeat(32);assert.equal((await call(A,'/items','POST',bad)).status,400);
 const submitted=await call(A,'/items','POST',body);assert.equal(submitted.status,200,JSON.stringify(submitted.data));const id=submitted.data.item.id;
 assert.equal((await call(B,'/items/'+id)).status,404);
 assert.equal((await call(F,'/items/'+id+'/review','POST',{decision:'approve',reason:'原创确认'})).status,200);
 assert.deepEqual((await call(B,'/items/'+id+'/install')).data.payload,body.payload);
 assert.equal((await call(B,'/items/'+id+'/favorite','POST',{saved:true})).status,200);
 assert.equal((await (await fetch(new URL('/fixture-revoke',base))).status),204);
 assert.equal((await call(B,'/items/'+id+'/install')).status,401);
 assert.equal((await call(A,'/items/'+id+'/withdraw','POST',{})).status,200);
 console.log('PASS real Workerd PNG crypto.subtle, DecompressionStream, 64KiB+ media submit/approve/install, central revocation and withdrawal');
}finally{await mf.dispose();}
