import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('role interaction uses actual public timeline audience, explicit opt in and exact account/role/target with no model request',async()=>{
 const now=Date.now(), roles=[{id:'a',name:'甲',persona:'克制'},{id:'b',name:'乙'},{id:'c',name:'丙'}];
 const scope={ready:true,accountId:'A'},map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v))};
 let owns=true,lease=true,modelCalls=0,friendVersion='1',friendGranted=false;
 const x={__MAO_ACCOUNT_SCOPE__:scope,document:{querySelector:()=>({content:'A'})},
 navigator:{locks:{request:async(name,opts,fn)=>{assert.equal(name,'maomao-moments-ai-publish-v1');return fn(lease?{}:null);}}},
 PhoneAPI:{complete:()=>{modelCalls++;throw Error('no new request');}},
 RoleFriendshipAuthority:{read:()=>friendGranted?{version:friendVersion}:null},
 PhoneContext:{prepareFriendAudience:()=>{let observed=null;return {isFriend:(author,viewer)=>{
  if(author!=='b'||viewer!=='a'||!friendGranted)return false;
  if(observed===null)observed=friendVersion;return observed===friendVersion;
 },verify:()=>{if(observed!==null&&(!friendGranted||observed!==friendVersion))throw Error('changed');}}}}
 };
 new Function('window',read('shared/js/phone/role-public-timeline.js'))(x);
 new Function('window',read('shared/js/phone/moments-chat-action.js'))(x);
 const api=x.MomentsChatAction,opts={scope,accountId:'A',roleId:'a',storage,getCharacters:()=>roles,owns:()=>owns};
 const post=(id,authorId,visibility,extra={})=>({id,authorId,visibility,content:'动态 '+id,time:now,comments:0,commentList:[],...extra});
 const originals=[post('pub','b','public'),post('custom','c','custom',{visibleTo:['a']}),post('private','b','private'),post('closed','b','custom',{visibleTo:['c']}),post('friend','b','friends'),post('self','a','public'),post('owner','me','public'),post('badaccount','b','public',{accountId:'B'}),post('deleted','b','public',{deletedInV21:true}),post('old','b','public',{time:now-8*86400000})];
 map.set('moments',JSON.stringify(originals));map.set('v21_chat_settings_a',JSON.stringify({roleAutoInteract:false}));
 map.set('chat_auto_interact_a','true');
 assert.deepEqual(api.roleInteractionCandidates(opts),[],'explicit false wins');
 map.set('v21_chat_settings_a',JSON.stringify({roleAutoInteract:true}));
 let candidates=api.roleInteractionCandidates(opts);assert.deepEqual(candidates.map(t=>t.postId),['pub','custom']);
 assert.doesNotMatch(api.roleInteractionPrompt(candidates),/动态 private|动态 friend|动态 badaccount|动态 owner/);
 assert.equal(api.validateRoleInteraction({type:'moment_interact',postId:'pub',text:'真漂亮',roleId:'c'}),null);
 const plan=api.validateRoleInteraction({type:'moment_interact',postId:'pub',text:'真漂亮'});
 const candidate=candidates[0];
 owns=false;assert.equal(await api.commitRoleInteraction(opts,candidate,plan),false);owns=true;
 lease=false;assert.equal(await api.commitRoleInteraction(opts,candidate,plan),false);lease=true;
 map.set('v21_chat_settings_a',JSON.stringify({roleAutoInteract:false}));assert.equal(await api.commitRoleInteraction(opts,candidate,plan),false);
 map.set('v21_chat_settings_a',JSON.stringify({roleAutoInteract:true}));
 assert.equal(await api.commitRoleInteraction(opts,candidate,plan),true);
 const saved=JSON.parse(map.get('moments'));assert.equal(saved[0].commentList[0].authorId,'a');assert.equal(saved[0].commentList[0].content,'真漂亮');
 assert.equal(saved[0].content,originals[0].content);assert.deepEqual(saved.slice(1),originals.slice(1));
 assert.equal(await api.commitRoleInteraction(opts,candidate,plan),false,'no repeat');
 const custom=api.roleInteractionCandidates(opts).find(t=>t.postId==='custom');
 const changed=JSON.parse(map.get('moments'));changed[1].visibleTo=['c'];map.set('moments',JSON.stringify(changed));
 assert.equal(await api.commitRoleInteraction(opts,custom,api.validateRoleInteraction({type:'moment_interact',postId:'custom',text:'好看'})),false,'audience revoked mid-turn');
 friendGranted=true;const friend=api.roleInteractionCandidates({...opts,friendAudience:null}).find(t=>t.postId==='friend');assert.ok(friend);
 const freshOpts={...opts,friendAudience:null};const friend2=api.roleInteractionCandidates(freshOpts).find(t=>t.postId==='friend');friendVersion='2';
 assert.equal(await api.commitRoleInteraction(freshOpts,friend2,api.validateRoleInteraction({type:'moment_interact',postId:'friend',text:'不错'})),false,'verified grant changed');
 x.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:'B'};assert.deepEqual(api.roleInteractionCandidates(opts),[]);
 assert.equal(modelCalls,0);
});

test('actual R21 interaction parser accepts only a bare strict action and never quoted/fenced/nested examples',()=>{
 const runtime=read('shared/js/chat-v21-chat-runtime.js'),typesStart=runtime.indexOf('  var ACTION_WIRE_TYPES =');
 const types=runtime.slice(typesStart,runtime.indexOf(';',typesStart)+1);
 const start=runtime.indexOf('  function looseActionFromBlock'),end=runtime.indexOf('  // Human details',start);
 assert.ok(typesStart>=0&&start>=0&&end>start);
 const extract=new Function(types+runtime.slice(start,end)+'\nreturn extractActionWires;')();
 const wire='{"type":"moment_interact","postId":"m","text":"不错"}';
 for(const [name,input,want] of [['bare','普通回复。\n'+wire,1],['quote','他说：\n“'+wire+'”',0],['fence','```json\n'+wire+'\n```',0],['loose','普通回复。\n{type:moment_interact,postId:m,text:不错}',0],['nested','[\n'+wire+'\n]',0],['preceding','普通回复。'+wire,0]]){
  const v=extract(input);assert.equal(v.actions.length,want,name);
 }
});