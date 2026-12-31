// Local-only real Workerd harness. No real provider call or real account.
import worker,{CloudDatabase} from '../worker.js';
import {createSchedulerGate} from '../worker/lib/scheduler-gate.js';
import {trialScope,trialAuthorizedLocally,trialAuthorized,TRIAL_PERSONA} from '../worker/lib/qa-ai-trial.js';
const account='MAO-QATRIAL000003',device='fixture_trial_device_003',role='fixture_trial_role_003',session='fixture_trial_session_003',name='mao_qa_trial_fixture';
export class TrialCloud extends CloudDatabase {
  constructor(ctx,env){
    super(ctx,{...env,AI:{async run(){
      ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS trial_fixture_calls(id INTEGER PRIMARY KEY)');
      ctx.storage.sql.exec('INSERT INTO trial_fixture_calls DEFAULT VALUES');
      if(env.TRIAL_FIXTURE_CASE==='lease')await new Promise(r=>setTimeout(r,450));
      if(env.TRIAL_FIXTURE_CASE==='revoked')ctx.storage.sql.exec('UPDATE mao_account_sessions SET revoked_at=? WHERE id=?',Date.now(),session);
      if(env.TRIAL_FIXTURE_CASE==='failure')throw Error('synthetic fixture failure');
      if(env.TRIAL_FIXTURE_CASE==='legacy')return {response:'Synthetic one-time greeting.'};
      if(env.TRIAL_FIXTURE_CASE==='refusal')return {choices:[{index:0,message:{role:'assistant',content:'Synthetic one-time greeting.',refusal:'refused'},finish_reason:'stop'}]};
      return {object:'chat.completion',choices:[{index:0,message:{role:'assistant',content:'Synthetic one-time greeting.',refusal:null,tool_calls:null},finish_reason:'stop'}]};
    }}});
  }
  async fetch(req){
    const path=new URL(req.url).pathname;
    if(path==='/fixture-seed'){
      const stamp=Number(this.env.TRIAL_FIXTURE_REVISION);
      this.exec("INSERT INTO mao_accounts(id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at,authorized_at) VALUES(?,?,?,?,?,?,'active',?,?,?)",account,name,name,'fixture','fixture',this.env.TRIAL_FIXTURE_CASE==='pilot'?'super_admin':'user',stamp,stamp,stamp);
      this.exec('INSERT INTO mao_account_sessions(id,account_id,token_hash,created_at,expires_at,last_used_at) VALUES(?,?,?,?,?,?)',session,account,'a'.repeat(64),stamp,stamp+300000,stamp);
      if(this.env.MAO_IDENTITY_MODE==='delegated_preview'){
        this.exec('INSERT INTO mao_account_sessions(id,account_id,token_hash,created_at,expires_at,last_used_at) VALUES(?,?,?,?,?,?)','other-fixture-session',account,'b'.repeat(64),stamp,stamp+300000,stamp);
        for(const [id,sid] of [[device,session],['other-fixture-device','other-fixture-session']]){
          this.exec('INSERT INTO devices(id,secret_hash,user_id,created_at,last_seen_at,session_id) VALUES(?,?,?,?,?,?)',id,'fixture',account,stamp,stamp,sid);
          this.exec('INSERT INTO push_subscriptions(id,device_id,endpoint,p256dh,auth_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',id,id,'https://push.example.com/'+id,this.env.TRIAL_FIXTURE_P256DH,this.env.TRIAL_FIXTURE_AUTH,stamp,stamp);
        }
        this.store.setUserAutonomy(account,true,stamp,device);
        this.store.setCharacterAutonomy(account,role,true,stamp,device);
        this.store.setCharacterSchedule(account,role,'UTC',{active:[{start:'00:00',end:'24:00'}]},stamp,device);
        this.exec('INSERT INTO character_context_versions(user_id,character_id,version,updated_at,updated_by_device_id) VALUES(?,?,?,?,?)',account,role,2,stamp,device);
        this.exec('INSERT INTO cloud_role_context VALUES(?,?,?,?,?,?,?)',account,role,1,2,device,session,TRIAL_PERSONA);
        if(this.env.TRIAL_FIXTURE_CASE==='pilot')this.store.enqueueActivity({id:'fixture-pilot-one',deviceId:device,userId:account,characterId:role,kind:'contact',scheduledAt:stamp,now:stamp,maxAttempts:1,payload:{contextVersion:2,sourceDeviceId:device,cloudContextRevision:1,qaPilot:true},dedupeKey:'fixture-pilot-one',requireActiveDevice:true});
      }
      return new Response(null,{status:204});
    }
    if(path==='/fixture-state'){
      this.exec('CREATE TABLE IF NOT EXISTS trial_fixture_calls(id INTEGER PRIMARY KEY)');
      const scope=trialScope(this.env,Date.now());
      const allowed=scope?trialAuthorizedLocally(this.store,this.env,scope,Date.now()):false;
      const auth=scope?await trialAuthorized(this.store,this.env,scope,Date.now).catch(e=>String(e)):false;
      const gate=createSchedulerGate({store:this.store,now:Date.now,config:{heartbeatTtlMs:60000,leaseDurationMs:120000,graceMs:0}})({kind:'contact',user_id:account,device_id:device,character_id:role,payload_json:JSON.stringify({contextVersion:2,sourceDeviceId:device})});
      return Response.json({scope:!!scope,allowed,auth,gate,calls:this.exec('SELECT count(*) n FROM trial_fixture_calls')[0].n,
        outbox:this.exec('SELECT server_message_id,push_accepted_at FROM outbound_messages'),
        deliver:this.exec('SELECT subscription_id,status FROM push_deliveries'),
        tasks:this.exec('SELECT kind,attempt_count,status FROM activity_queue'),
        slots:this.exec("SELECT count(*) n FROM execution_log WHERE id='qa-ai-trial-permanent-slot-v1'")[0].n});
    }
    return super.fetch(req);
  }
}
export default {
 async fetch(request,env,ctx){
   const path=new URL(request.url).pathname;
   if(path==='/fixture-seed'&&env.MAO_IDENTITY_AUTHORITY){
     const r=await env.MAO_IDENTITY_AUTHORITY.fetch(new Request('https://mao520.com/fixture-seed'));
     if(!r.ok)return r;
   }
   if(path==='/fixture-seed'||path==='/fixture-state')return env.CLOUD_DB.getByName('maomao-global').fetch(request);
   if(path==='/fixture-tick'){
     let completed;await worker.scheduled({},env,{waitUntil(promise){completed=promise;}});
     await completed;return new Response(null,{status:204});
   }
   return worker.fetch(request,env,ctx);
 }
};
