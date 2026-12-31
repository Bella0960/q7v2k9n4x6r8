import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../worker.js';
import { runCommercialCases } from '../tools/commercial-delivery/commercial-cases.mjs';
import { createHarness, HOUR, SENTINELS } from './fixtures/admin-cloud-harness.mjs';
import { verifyBackgroundAccountDeviceSession } from '../worker/lib/identity-bridge.js';

// Real local Worker fetch, account router, migrations and SQLite transactions.
// Only ASSETS, the OS user agents and external delivery are synthetic.
async function fixture() {
  const h = createHarness();
  const admin = await h.bootstrapAdmin();
  const user = await h.createActiveUser('fixture_user');
  const id = user.accountId;
  const base = '/api/admin/accounts/' + id;
  const post = (path,body,actor=admin) => h.admin(path,actor,{method:'POST',body});
  const sessionId = h.exec('SELECT id FROM mao_account_sessions WHERE account_id=?',id)[0].id;
  const deviceId = 'device_commercial001';
  const register = name => post('/api/devices/register',{deviceId:name,secret:'s'.repeat(40)},user);
  assert.ok([200,201].includes((await register(deviceId)).status));
  const login = ip => h.call('/api/accounts/login',{method:'POST',headers:{'cf-connecting-ip':ip},
    body:{identifier:'fixture_user',password:SENTINELS.password}});
  const detail = actor => h.admin(base+'/detail',actor);
  const env = {
    CLOUD_DB:{idFromName:x=>x,get:()=>({async fetch(req) {
      const r=await h.call(new URL(req.url).pathname,{cookie:req.headers.get('cookie')});
      return new Response(r.text,{status:r.status,headers:r.headers});
    }})},
    ASSETS:{async fetch(req) {
      if(new URL(req.url).pathname.endsWith('.json'))return Response.json({release:'a'.repeat(24)});
      return new Response('<html><head></head><body>fixture-private</body></html>',
        {headers:{'content-type':'text/html','cache-control':'public'}});
    }}
  };
  let mask = 'first';
  const page = kind => worker.fetch(new Request('https://qa.example.test'+
    (kind==='old-entry'?'/chat/contacts/contacts.html':'/index.html'),{headers:{
      cookie:user.cookie,'x-fixture-mask':mask,'if-none-match':'"legacy"',
      'user-agent':kind==='apk'?'Android WebView wv':kind==='pwa'?'Mobile Safari':'Browser'
    }}),env);
  let invitation;
  async function issue() {
    h.exec("UPDATE mao_accounts SET status='pending_invite',authorized_at=NULL WHERE id=?",id);
    const r=await post('/api/admin/invites',{targetAccountId:id,ttlHours:1});
    assert.equal(r.status,201);
    return r.json.invite.code;
  }
  return {
    close:()=>h.db.close(),
    async switchNetwork(name) {
      for(const ip of ['192.0.2.10',{wifi:'192.0.2.11',mobile:'2001:db8::2',vpn:'198.51.100.9'}[name]]) {
        assert.equal((await login(ip)).status,200);
      }
      assert.equal((await detail(admin)).json.securityReview.networkChanged,true);
    },
    active:async()=> (await h.admin('/api/accounts/me',user)).json.account.status==='active',
    blocked:async()=> (await detail(admin)).json.account.status!=='active',
    async simulate(reason) {
      if(reason==='new-device-burst') {
        for(let i=0;i<3;i++)assert.ok([200,201].includes((await register('device_extra_abcde'+i)).status));
      } else {
        for(let i=0;i<(reason==='concurrent-sessions'?4:9);i++)assert.equal((await login('192.0.2.1')).status,200);
      }
    },
    async warningVisible(role,reason) {
      const r=await detail(role==='admin'?admin:user);
      assert.equal(r.status,role==='admin'?200:403);
      return r.json.securityReview?.warnings.includes(reason) ?? false;
    },
    async auditContainsPrivateContent() {
      const r=await h.admin(base+'/audit',admin);
      assert.equal(r.status,200);
      return [user.cookie,SENTINELS.password,SENTINELS.chat,'192.0.2.1','networkTag'].some(x=>r.text.includes(x));
    },
    async redeem() {
      invitation ??= issue();
      const result=await post('/api/accounts/invites/redeem',{inviteCode:await invitation},user);
      return result.status===200 && result.json.authorized===true;
    },
    activeGrants:()=>h.exec("SELECT COUNT(*) n FROM mao_accounts WHERE id=? AND status='active' AND authorized_at IS NOT NULL",id)[0].n,
    grantAuditCount:()=>h.exec("SELECT COUNT(*) n FROM mao_account_audit WHERE target_account_id=? AND action='invite_redeem'",id)[0].n,
    async allowed(entry) {
      if(entry==='background')return verifyBackgroundAccountDeviceSession({store:h.store,accountId:id,sessionId,deviceId,now:()=>h.clock.t});
      const r=await page(entry);
      assert.match(r.headers.get('cache-control')||'',/no-store/);
      const body=await r.text();
      if(r.status===200) {
        assert.ok(body.includes(id)&&body.includes('fixture-private'));
        return true;
      }
      assert.ok([302,303,307].includes(r.status),'denied via verified login redirect, got '+r.status);
      assert.ok(!body.includes('fixture-private'));
      return false;
    },
    async invalidate(reason) {
      if(reason==='expired-grant') {
        assert.equal((await post(base+'/grant',{expiresAt:h.clock.t+HOUR})).status,200);
        h.clock.t+=HOUR;
        assert.equal((await login('192.0.2.1')).status,403);
      } else if(reason==='revoked-session') {
        assert.equal((await post(base+'/sessions/'+sessionId+'/revoke',{})).status,200);
      } else {
        assert.equal((await post(base+'/action',{action:reason==='banned'?'revoke':'disable'})).status,200);
      }
    },
    switchMask:()=>{mask='second';},
    async committedWritesAfterInvalidation() {
      const r=await register('device_after_unauth01');
      assert.ok([401,403].includes(r.status),'denied enrollment '+r.status);
      return h.exec("SELECT COUNT(*) n FROM devices WHERE id='device_after_unauth01'")[0].n;
    },
    async canEmbed(source) {
      const r=await page('web');
      assert.equal(r.status,200);
      assert.match(r.headers.get('content-security-policy')||'',/(?:^|[,;]\s*)frame-ancestors 'self'(?:;|$)/);
      assert.equal(r.headers.get('x-frame-options'),'SAMEORIGIN');
      return source==='approved-internal' && r.headers.get('x-frame-options')==='SAMEORIGIN';
    },
    topLevelWorks:async()=> (await page('web')).status===200
  };
}
test('commercial Worker contracts with local SQLite', async t => {
  const passed=await runCommercialCases(fixture);
  assert.equal(passed.length,12);
  t.diagnostic(passed.join(', '));
});

test('renewal never restores an expired session or changes another account', async t => {
  const h=createHarness();
  t.after(()=>h.db.close());
  const admin=await h.bootstrapAdmin();
  const user=await h.createActiveUser('renew_test');
  const base='/api/admin/accounts/'+user.accountId;
  const grant=(actor,expiresAt)=>h.admin(base+'/grant',actor,{method:'POST',body:{expiresAt}});
  const login=()=>h.call('/api/accounts/login',{method:'POST',body:{identifier:'renew_test',password:SENTINELS.password}});
  const end=h.clock.t+HOUR;
  assert.equal((await grant(user,end)).status,403);
  assert.equal((await grant(admin,null)).status,400);
  assert.equal((await grant(admin,h.clock.t)).status,400);
  assert.equal((await grant(admin,end)).status,200);
  assert.equal((await h.admin(base+'/detail',admin)).json.grantExpiresAt,end);
  const newer=await login();
  assert.equal(newer.status,200);
  h.clock.t=end;
  assert.equal((await login()).status,403);
  assert.equal((await grant(admin,end+HOUR)).status,200);
  for(const cookie of [user.cookie,h.cookieFrom(newer)]) {
    assert.equal((await h.call('/api/accounts/me',{cookie})).status,401);
  }
  assert.equal((await login()).status,200);
  assert.equal(h.exec("SELECT COUNT(*) n FROM mao_account_audit WHERE action='grant_deadline' AND target_account_id=?",user.accountId)[0].n,2);
});
