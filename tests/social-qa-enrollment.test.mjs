import test from 'node:test';
import assert from 'node:assert/strict';
import {createHarness,fullEnv,SENTINELS} from './fixtures/admin-cloud-harness.mjs';

const F='MAO-SYNTHFOUNDER001';
const paths={register:'/api/accounts/enrollment/register',activate:'/api/accounts/enrollment/activate'};
const post=(body,extra={})=>({method:'POST',body,...extra});
const registerBody=username=>({username,password:SENTINELS.password,confirmPassword:SENTINELS.password});
async function verifiedRegistration(core, gateway, username) {
  const qqEmail = username + '@qq.com';
  const sent = await gateway.call('/api/accounts/enrollment/email-verification/send',post({qqEmail}));
  assert.equal(sent.status,200);
  const message = core.sentEmails.at(-1);
  assert.equal(message.to,qqEmail);
  const emailCode = message.text.match(/你的邮箱验证码是：(\d{6})/)?.[1];
  assert.match(emailCode || '',/^\d{6}$/);
  assert.ok(!sent.text.includes(emailCode));
  return {...registerBody(username),qqEmail,emailCode};
}
const activation=(identifier,inviteCode,password=SENTINELS.password)=>({identifier,password,inviteCode});
const count=(h,table)=>h.exec('SELECT COUNT(*) AS n FROM '+table)[0].n;
async function setup() {
  const core=createHarness({env:fullEnv({
    MAO_IDENTITY_MODE:'local',MAO_QA_ISOLATED_IDENTITY_CORE:'true',MAO_QA_FOUNDER_ID:F,
    MAO_QA_ENROLLMENT_ENABLED:'true',MAO_SOCIAL_ENABLED:'true',
    MAO_SOCIAL_E2EE_ENABLED:'true',MAO_SOCIAL_CHAT_ENABLED:'false'
  })});
  const founder=await core.bootstrapAdmin();
  assert.equal(founder.accountId,F);
  const login=await core.call('/api/accounts/login',post({identifier:'founder_admin',password:SENTINELS.password}));
  assert.equal(login.status,200);
  const session={accountId:F,cookie:core.cookieFrom(login)};
  const calls=[];
  const env=fullEnv({
    MAO_IDENTITY_MODE:'delegated_preview',MAO_IDENTITY_AUTHORITY_MODE:'existing_worker',
    MAO_QA_AUTHORITY_WORKER:'maomao-identity-core',MAO_EXPECTED_FOUNDER_ID:F,
    MAO_QA_ENROLLMENT_ENABLED:'true',MAO_DELEGATED_SOCIAL_ENABLED:'true',
    MAO_SOCIAL_ENABLED:'true',MAO_SOCIAL_E2EE_ENABLED:'true',MAO_SOCIAL_CHAT_ENABLED:'false',
    MAO_DELEGATED_ADMIN_MANAGEMENT_ENABLED:'true',MAO_QA_IDENTITY_SETUP:'disabled',
    MAO_IDENTITY_AUTHORITY:{fetch(request){
      const path=new URL(request.url).pathname;
      calls.push({path,hasCookie:request.headers.has('cookie')});
      if (path.startsWith('/api/accounts/enrollment/')) assert.equal(request.redirect,'manual',
        'Workers must accept the Request and never follow an enrollment redirect');
      return core.handleApi(request);
    }}
  });
  const gateway=createHarness({env});
  return {core,gateway,session,calls};
}
test('actual core and delegated app: pending registration, target-bound one-use activation, then active login',async()=>{
  const {core,gateway,session,calls}=await setup();
  try {
    const ready=await gateway.call('/api/admin/bootstrap/status');
    assert.equal(ready.json.qaEnrollmentReady,true);
    assert.equal((await gateway.call('/api/accounts/register',post(registerBody('blocked_legacy')))).status,403);
    const before=count(core,'mao_account_sessions');
    const alice=await verifiedRegistration(core,gateway,'synthetic_alice');
    const bob=await verifiedRegistration(core,gateway,'synthetic_bob');
    const incorrect = await gateway.call(paths.register,post({...alice,emailCode:alice.emailCode === '000000' ? '000001' : '000000'}));
    assert.equal(incorrect.status,400);
    assert.equal(incorrect.json.error.code,'EMAIL_CODE_INVALID');
    const a=await gateway.call(paths.register,post(alice));
    assert.equal(count(core,'mao_accounts'),2);
    const b=await gateway.call(paths.register,post({...bob,username:alice.username}));
    assert.equal(a.status,201);assert.equal(b.status,201);
    const persisted = core.store.getMaoAccountById(a.json.account.id);
    assert.equal(persisted.qq_email, alice.qqEmail);
    assert.ok(persisted.qq_email_verified_at);
    const replay = await gateway.call(paths.register,post({...alice, username:'replayed_challenge'}));
    assert.equal(replay.json.error.code,'EMAIL_VERIFICATION_EXPIRED');
    assert.equal(a.json.account.status,'pending_invite');
    assert.equal(a.json.account.role,'user');
    assert.equal(a.headers.get('set-cookie'),null);
    assert.equal(count(gateway,'mao_accounts'),0);
    assert.equal(count(core,'mao_account_sessions'),before);
    assert.equal((await gateway.call('/api/accounts/me')).status,401);
    const issued=await core.admin('/api/admin/invites',session,post({targetAccountId:a.json.account.id}));
    assert.equal(issued.status,201);
    const code=issued.json.invite.code;
    assert.match(code,/^[A-Za-z0-9_-]{32,128}$/);
    assert.equal((await gateway.call(paths.activate,post(activation(b.json.account.id,code)))).status,403);
    assert.equal((await gateway.call(paths.activate,post(activation(a.json.account.id,code,'wrong-password')))).status,401);
    assert.equal(core.store.getMaoAccountById(a.json.account.id).status,'pending_invite');
    assert.equal(core.exec('SELECT used_count FROM mao_invite_codes')[0].used_count,0);
    const activated=await gateway.call(paths.activate,post(activation(a.json.account.id,code)));
    assert.equal(activated.status,200);
    assert.equal(activated.json.account.status,'active');
    assert.equal(activated.json.loginRequired,true);
    assert.equal(activated.headers.get('set-cookie'),null);
    assert.equal(count(gateway,'mao_accounts'),0);
    assert.equal(core.exec('SELECT used_count FROM mao_invite_codes')[0].used_count,1);
    assert.equal(core.exec('SELECT COUNT(*) AS n FROM mao_account_sessions WHERE account_id=? AND revoked_at IS NULL',a.json.account.id)[0].n,0);
    assert.equal((await gateway.call(paths.activate,post(activation(a.json.account.id,code)))).status,409);
    const logged=await gateway.call('/api/accounts/login',post({identifier:a.json.account.id,password:SENTINELS.password}));
    assert.equal(logged.status,200);
    assert.equal(logged.json.account.id,a.json.account.id);
    const cookie=gateway.cookieFrom(logged);
    assert.ok(cookie);
    const account=await gateway.call('/api/accounts/me',{cookie,accountId:a.json.account.id});
    assert.equal(account.status,200);
    assert.equal(account.json.account.id,a.json.account.id);
    const context={cookie,accountId:a.json.account.id};
    const inbox=await gateway.call('/api/social/e2ee/conversations',context);
    assert.equal(inbox.status,200);
    assert.deepEqual(inbox.json.conversations,[]);
    const friends=await gateway.call('/api/social/friends',context);
    assert.equal(friends.status,200,JSON.stringify(friends.json));
    assert.ok(calls.some(x=>x.path==='/api/social/friends'&&!x.hasCookie));
    assert.equal((await gateway.call('/api/social/friend-codes',post({},context))).status,200);
    assert.equal((await gateway.call('/api/social/friends',{cookie,accountId:b.json.account.id})).status,409);
    assert.equal((await gateway.call('/api/admin/social/friend-approvals',context)).status,403);
    assert.equal((await gateway.call('/api/social/friends?untrusted=1',context)).status,400);
    const peer=b.json.account.id;
    for (const [route,options] of [
      ['/api/social/e2ee/notifications/msg_0123456789abcdef',context],
      ['/api/social/e2ee/chats/'+peer+'/messages?after=0&generation=synthetic',context],
      ['/api/social/e2ee/chats/'+peer+'/receipts',post({},context)],
      ['/api/social/friends/'+peer+'/report',post({},context)]
    ]) {
      const start=calls.length;
      const result=await gateway.call(route,options);
      assert.ok(calls.slice(start).some(x=>x.path===route.split('?')[0]&&!x.hasCookie),route);
      assert.ok([400,403,404,409].includes(result.status),route+' '+result.status);
    }
    gateway.env.MAO_DELEGATED_SOCIAL_ENABLED='false';
    assert.equal((await gateway.call('/api/social/friends',context)).status,503);
    gateway.env.MAO_DELEGATED_SOCIAL_ENABLED='true';
    assert.equal((await gateway.call('/api/accounts/me',{cookie,accountId:b.json.account.id})).status,409);
    assert.equal((await gateway.call(paths.register,post(registerBody('must_not_create'),{cookie}))).status,409);
    assert.ok(calls.every(x=>!x.hasCookie));
  }finally{core.db.close();gateway.db.close();}
});
test('opt-in, exact isolated founder proof and credential boundaries fail closed',async()=>{
  const {core,gateway}=await setup();
  try {
    const n=count(core,'mao_accounts');
    assert.equal((await gateway.call(paths.register,post({...registerBody('bad_role'),role:'super_admin'}))).status,400);
    assert.equal((await gateway.call(paths.register,post(registerBody('bad_context'),{accountId:F}))).status,401);
    const original=gateway.env.MAO_EXPECTED_FOUNDER_ID;
    gateway.env.MAO_EXPECTED_FOUNDER_ID='MAO-XXXXXXXXXXXX';
    assert.equal((await gateway.call(paths.register,post(registerBody('wrong_founder')))).status,503);
    gateway.env.MAO_EXPECTED_FOUNDER_ID=original;
    core.env.MAO_QA_ENROLLMENT_ENABLED='false';
    assert.equal((await gateway.call(paths.register,post(registerBody('not_opted_in')))).status,503);
    core.env.MAO_QA_ENROLLMENT_ENABLED='true';
    gateway.env.MAO_QA_ENROLLMENT_ENABLED='false';
    assert.equal((await gateway.call(paths.register,post(registerBody('gateway_disabled')))).status,404);
    assert.equal(count(core,'mao_accounts'),n);
  }finally{core.db.close();gateway.db.close();}
});

test('QA no-email signup supports duplicate one-character nicknames and target-bound invite; legacy login survives', async () => {
  const {core,gateway,session,calls}=await setup();
  try {
    const password = SENTINELS.password;
    const register = body => gateway.call(paths.register,post(body));
    const create = () => register(registerBody('猫'));
    const before=count(core,'mao_account_sessions');
    assert.equal((await register({...registerBody('猫'),confirmPassword:'not-the-password'})).json.error.code,'PASSWORD_MISMATCH');
    const emailProvider=core.env.EMAIL;
    delete core.env.EMAIL;
    assert.equal((await gateway.call('/api/admin/bootstrap/status')).json.qaEnrollmentReady,true);
    const a=await create(), b=await create();
    const unavailable=await gateway.call('/api/accounts/enrollment/email-verification/send',post({qqEmail:'typed@qq.com'}));
    assert.equal(unavailable.json.error.code,'EMAIL_DELIVERY_NOT_CONFIGURED');
    core.env.EMAIL=emailProvider;
    assert.equal(a.status,201); assert.equal(b.status,201);
    const A=a.json.account.id, B=b.json.account.id;
    assert.notEqual(A,B);
    assert.equal(a.json.account.username,'猫');
    assert.equal(b.json.account.username,'猫');
    assert.equal(a.json.account.status,'pending_invite');
    assert.equal(a.headers.get('set-cookie'),null);
    assert.equal(core.store.getMaoAccountById(A).qq_email,null);
    assert.equal(core.store.getMaoAccountById(A).qq_email_verified_at,null);
    assert.equal(core.sentEmails.length,0);
    const noCode=await register({...registerBody('猫'),qqEmail:'typed@qq.com'});
    assert.equal(noCode.json.error.code,'EMAIL_VERIFICATION_REQUIRED');
    assert.equal(core.store.findVerifiedMaoEmail('typed@qq.com'),null);
    assert.equal(count(core,'mao_accounts'),3);
    const verified=await verifiedRegistration(core,gateway,'typed');
    const emailSignup=await register({...verified,username:'猫'});
    assert.equal(emailSignup.status,201);
    assert.equal(emailSignup.json.account.username,'猫');
    const emailRow=core.store.getMaoAccountById(emailSignup.json.account.id);
    assert.equal(emailRow.qq_email,'typed@qq.com');
    assert.ok(emailRow.qq_email_verified_at);

    assert.equal(count(core,'mao_account_sessions'),before);
    assert.equal((await gateway.call('/api/accounts/me')).status,401);
    assert.equal((await core.call('/api/admin/invites',post({targetAccountId:A}))).status,401);
    assert.equal((await core.admin('/api/admin/invites',session,post({targetAccountId:A,maxUses:2}))).status,400);
    const issued=await core.admin('/api/admin/invites',session,post({targetAccountId:A}));
    assert.equal(issued.status,201);
    const code=issued.json.invite.code;
    assert.equal((await gateway.call(paths.activate,post(activation(B,code)))).status,403);
    assert.equal((await gateway.call(paths.activate,post(activation(A,code)))).status,200);
    assert.equal((await gateway.call(paths.activate,post(activation(A,code)))).status,409);
    assert.equal(core.store.getMaoAccountById(B).status,'pending_invite');
    const logged=await gateway.call('/api/accounts/login',post({identifier:A,password}));
    assert.equal(logged.status,200);
    assert.equal(logged.json.account.id,A);
    const inviteB=await core.admin('/api/admin/invites',session,post({targetAccountId:B}));
    assert.equal(inviteB.status,201);
    assert.equal((await gateway.call(paths.activate,post(activation(B,inviteB.json.invite.code)))).status,200);
    gateway.env.MAO_QA_ENROLLMENT_ENABLED='false';
    const loggedB=await gateway.call('/api/accounts/login',post({identifier:B,password}));
    assert.equal(loggedB.status,200);
    assert.equal(loggedB.json.account.id,B);
    assert.equal((await gateway.call('/api/accounts/me',{cookie:gateway.cookieFrom(loggedB),accountId:A})).status,409);
    const legacy=await gateway.call('/api/accounts/login',post({identifier:'founder_admin',password}));
    assert.equal(legacy.status,200);
    assert.equal(legacy.json.account.id,F);
    assert.ok(calls.every(x=>!x.hasCookie));
  }finally{core.db.close();gateway.db.close();}
});

test('a redirected QA enrollment remains unconfirmed and is not replayed', async () => {
  const {core,gateway}=await setup();
  try {
    const authority=gateway.env.MAO_IDENTITY_AUTHORITY;
    let writes=0;
    gateway.env.MAO_IDENTITY_AUTHORITY={fetch(request){
      if (new URL(request.url).pathname !== paths.register) return authority.fetch(request);
      assert.equal(request.redirect,'manual');
      writes++;
      return new Response(null,{status:307,headers:{location:'https://unexpected.example/'}});
    }};
    const n=count(core,'mao_accounts');
    const response=await gateway.call(paths.register,post(registerBody('猫')));
    assert.equal(response.status,503);
    assert.equal(response.json.error.code,'QA_ENROLLMENT_UNCONFIRMED');
    assert.equal(writes,1);
    assert.equal(count(core,'mao_accounts'),n);
  } finally { core.db.close(); gateway.db.close(); }
});
