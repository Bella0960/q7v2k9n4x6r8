import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {createHash} from 'node:crypto';import {applyMigrations} from '../worker/lib/migrations.js';import {createApp} from '../worker/lib/app.js';import worker from '../worker.js';import {FOREIGN_VOICE_LICENSE_VERSION as version,isForeignVoiceModelPath} from '../worker/lib/foreign-voice-license.js';
test('foreign model consent is explicit, versioned and account-isolated; unauthorized pack bytes are never distributed',async()=>{
 const db=new DatabaseSync(':memory:');const now=Date.now();function exec(sql,...args){const st=db.prepare(sql);if(/^\s*(SELECT|PRAGMA)\b/i.test(sql))return st.all(...args);st.run(...args);return [];}applyMigrations(exec,now);
 const tokens=['a'.repeat(43),'b'.repeat(43)],ids=['MAO-AAAAAAAAAAAA','MAO-BBBBBBBBBBBB'];const sessions=tokens.map((t,i)=>({hash:createHash('sha256').update(t).digest('hex'),session_id:'s'+i,account_id:ids[i],status:'active',role:'user',username:'fixture'+i,expires_at:now+60000,session_revoked_at:null}));
 const store={exec,getMaoAccountSession:h=>sessions.find(s=>s.hash===h),touchMaoAccountSession:()=>true};const app=createApp({store,now:()=>now});const base='https://qa.example';const req=(path,i,method='GET',body)=>new Request(base+path,{method,headers:{...(i<0?{}:{cookie:'MAO_SESSION='+tokens[i],'x-mao-account-context':ids[i]}),...(method==='POST'?{origin:base,'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const status='/api/voice-license/status',accept='/api/voice-license/accept',asset='/shared/foreign-voice-pack/pack/voice.bin.0.bin';
 assert.equal((await app(req(status,0))).status,200);assert.equal((await(await app(req(status,0))).json()).accepted,false);
 assert.equal((await app(req(accept,0,'POST',{accepted:false,version}))).status,400);assert.equal((await app(req(accept,0,'POST',{accepted:true,version:'old'}))).status,400);
 const env={CLOUD_DB:{idFromName:()=>1,get:()=>({fetch:r=>app(r)})},ASSETS:{fetch:async()=>new Response('licensed-model')}};
 assert.equal((await worker.fetch(req(asset,-1),env)).status,403);assert.equal((await worker.fetch(req(asset,0),env)).status,403);
 assert.equal((await(await app(req(accept,0,'POST',{accepted:true,version}))).json()).accepted,true);
 const permitted=await worker.fetch(req(asset,0),env);assert.equal(permitted.status,200);assert.equal(await permitted.text(),'licensed-model');assert.match(permitted.headers.get('cache-control'),/private, no-store/);
 assert.equal((await worker.fetch(req(asset,1),env)).status,403);assert.equal((await(await app(req(status,1))).json()).accepted,false);
 assert.equal(exec('SELECT count(*) n FROM foreign_voice_license')[0].n,1);
 assert.ok(isForeignVoiceModelPath('/shared/foreign-voice-pack/pack/model-00.bin'));assert.ok(isForeignVoiceModelPath('/%73hared/foreign-voice-pack/pack/model-00.bin'));assert.equal(isForeignVoiceModelPath('/shared/foreign-voice-pack/LICENSE-MODEL.txt'),false);
 db.close();
});
