import test from 'node:test';
import assert from 'node:assert/strict';
import {createHarness} from './fixtures/admin-cloud-harness.mjs';
import {maskRoleWireId,maskWireTag,partitionRolePath,requireActivityMask} from '../worker/lib/mask-role-partition.js';
const req=mask=>new Request('https://mao.test/',{headers:mask===null?{}:{'x-mao-mask-context':mask}});
test('wire role IDs are deterministic, bounded, independent across masks, including 96-char role ID',async()=>{
 const id='r'.repeat(96),a=await maskRoleWireId('mask_a',id),b=await maskRoleWireId('mask_b',id);
 assert.equal(a,await maskRoleWireId('mask_a',id));assert.notEqual(a,b);assert.ok(a.length<=96);
 assert.notEqual(maskWireTag(a),maskWireTag(b));
 const legacy=await partitionRolePath('/api/characters/'+id+'/outbound',req(null));assert.equal(legacy.path,'/api/characters/'+id+'/outbound');
 const mapped=await partitionRolePath('/api/characters/'+id+'/outbound',req('mask_a'));assert.equal(mapped.localId,id);assert.equal(mapped.wire,a);
 await assert.rejects(partitionRolePath('/api/characters/'+encodeURIComponent(a)+'/outbound',req(null)),/命名空间/);
 await assert.rejects(requireActivityMask(req('mask_b'),{character_id:a}),/其他面具/);
 await assert.rejects(requireActivityMask(req(null),{character_id:a}),/其他面具/);
 await requireActivityMask(req('mask_a'),{character_id:a});
});
test('real authenticated API and SQL isolate role consent, versions, schedules and inbox by mask',async t=>{
 const h=createHarness();t.after(()=>h.db.close());const user=await h.createActiveUser('mask_fixture_user');
 const deviceId='mask_fixture_device01',secret='s'.repeat(40),role='same_role';
 const call=(mask,path,method='GET',body)=>h.call(path,{method,body,cookie:user.cookie,accountId:user.accountId,headers:{'x-device-auth':deviceId+'.'+secret,...(mask?{'x-mao-mask-context':mask}:{})}});
 const reg=await call(null,'/api/devices/register','POST',{deviceId,secret});assert.ok([200,201].includes(reg.status),reg.text);
 assert.equal((await call(null,'/api/autonomy/global','PUT',{enabled:true})).status,200);
 const auto='/api/autonomy/characters/'+role,ctx='/api/characters/'+role+'/context-version',schedule='/api/characters/'+role+'/schedule';
 assert.equal((await call('mask_a',auto,'PUT',{enabled:true})).status,200);
 assert.equal((await call('mask_b',auto)).json.enabled,false);
 assert.equal((await call(null,auto)).json.enabled,null);
 const va=await call('mask_a',ctx,'POST',{eventId:'fixture_event_aaaaaaaa'});assert.equal(va.status,200,va.text);
 const vb=await call('mask_b',ctx);assert.equal(vb.status,200,vb.text);assert.equal(vb.json.version,0);
 assert.equal((await call('mask_b',ctx,'POST',{eventId:'fixture_event_aaaaaaaa'})).status,200);
 assert.equal((await call('mask_a',schedule,'PUT',{timeZone:'UTC',schedule:{active:[{start:'00:00',end:'24:00'}]}})).status,200);
 assert.equal((await call('mask_b',schedule)).json.configured,false);
 const a=await maskRoleWireId('mask_a',role),b=await maskRoleWireId('mask_b',role);
 assert.equal(h.exec('SELECT count(*) n FROM character_context_versions WHERE user_id=? AND character_id IN (?,?)',user.accountId,a,b)[0].n,2);
 for(const [id,wire] of [['fixture_message_a',a],['fixture_message_b',b],['fixture_legacy_msg',role]]){
  h.exec('INSERT INTO outbound_messages(id,device_id,character_id,payload_json,server_message_id,created_at,delivery_status) VALUES(?,?,?,?,?,?,?)',id,deviceId,wire,JSON.stringify({type:'text',text:id}),id,h.clock.t,'pending');
 }
 const inbox='/api/characters/'+role+'/outbound';
 const aa=await call('mask_a',inbox);assert.equal(aa.status,200,aa.text);assert.deepEqual(aa.json.messages.map(m=>[m.characterId,m.payload.text]),[[role,'fixture_message_a']]);
 const bb=await call('mask_b',inbox);assert.equal(bb.status,200,bb.text);assert.deepEqual(bb.json.messages.map(m=>m.payload.text),['fixture_message_b']);
 const legacy=await call(null,inbox);assert.equal(legacy.status,200,legacy.text);assert.deepEqual(legacy.json.messages.map(m=>m.payload.text),['fixture_legacy_msg']);
 assert.equal((await call('mask_b',inbox+'/fixture_message_a/ack','POST',{})).status,404);
 assert.equal((await call(null,'/api/characters/'+encodeURIComponent(a)+'/outbound')).status,400);
 const activity='fixture_mask_activity1';
 h.exec("INSERT INTO activity_queue(id,device_id,character_id,kind,status,scheduled_at,locked_until,locked_by,attempt_count,payload_json,created_at,updated_at) VALUES(?,?,?,'contact','running',?,?,?,?,?,?,?)",activity,deviceId,a,h.clock.t,h.clock.t+60000,deviceId,1,JSON.stringify({contextVersion:1}),h.clock.t,h.clock.t);
 for(const [action,body] of [['complete',{attemptCount:1,text:'synthetic contact'}],['skip',{attemptCount:1,reasonCode:'no_worthy_message'}],['fail',{attemptCount:1,reasonCode:'generation_failed'}]]){
  const rejected=await call('mask_b','/api/autonomy/activities/'+activity+'/'+action,'POST',body);
  assert.equal(rejected.status,409,rejected.text);assert.equal(rejected.json.error.code,'MASK_CONTEXT_CHANGED');
 }
 assert.equal(h.exec('SELECT status FROM activity_queue WHERE id=?',activity)[0].status,'running');

});
