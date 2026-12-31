import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness, HOUR, SENTINELS } from './fixtures/admin-cloud-harness.mjs';

async function setup(t) {
  const h = createHarness();
  t.after(() => h.db.close());
  const admin = await h.bootstrapAdmin();
  const user = await h.createActiveUser('review_user');
  const url = '/api/admin/accounts/' + user.accountId;
  const detail = () => h.admin(url + '/detail', admin);
  async function login(ip, password = SENTINELS.password) {
    h.clock.t += 100;
    return h.call('/api/accounts/login', {method:'POST',headers:{'cf-connecting-ip':ip},
      body:{identifier:'review_user', password}});
  }
  return {h, admin, user, url, detail, login};
}

test('network change is informational, account-local and private', async t => {
  const {h, admin, user, url, detail, login} = await setup(t);
  for (const ip of ['192.0.2.1','192.0.2.1','2001:db8::9','198.51.100.2']) {
    assert.equal((await login(ip)).status, 200);
    const result = await detail();
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.equal(result.json.securityReview.networkChanged, ip !== '192.0.2.1');
    assert.equal(result.json.securityReview.lastLoginAt, h.clock.t);
    assert.equal(result.json.account.status, 'active');
    assert.ok(!result.text.includes(ip));
    assert.doesNotMatch(result.text, /networkTag|token_hash|password_hash/);
  }
  assert.equal((await h.admin(url+'/detail',user)).status,403);
  assert.equal((await h.call(url+'/detail')).status,401);
  assert.equal((await h.admin('/api/accounts/me',user)).status,200);
  const audit = await h.admin(url+'/audit',admin);
  assert.doesNotMatch(audit.text,/networkTag|192\.0\.2\.1|2001:db8/);
  assert.ok(!JSON.stringify(h.exec('SELECT detail_json FROM mao_account_audit')).includes('192.0.2.1'));
  h.clock.t += 24*HOUR;
  assert.equal((await detail()).json.securityReview.networkChanged,false);
});

test('registered devices and failed logins are isolated, time bounded and do not ban', async t => {
  const {h, user, admin, detail, login} = await setup(t);
  for (let i=0;i<3;i++) {
    const r = await h.admin('/api/devices/register',user,{method:'POST',
      body:{deviceId:'device_test_abcdef'+i,secret:'s'.repeat(40)}});
    assert.ok([200,201].includes(r.status), r.status);
  }
  h.seedDevice('other_device_abcdef',admin.accountId);
  for (let i=0;i<5;i++) assert.equal((await login('192.0.2.11','not-the-real-password')).status,401);
  const snap = (await detail()).json.securityReview;
  assert.equal(snap.newDevices,3);
  assert.equal(snap.activeDevices,3);
  assert.equal(snap.failedLogins,5);
  assert.equal((await login('192.0.2.11')).status,200);
  h.clock.t += HOUR;
  const later = (await detail()).json.securityReview;
  assert.equal(later.newDevices,0);
  assert.equal(later.failedLogins,0);
  assert.equal(later.activeDevices,3);
});

test('admin revokes one session, other session stays live, revocation audited', async t => {
  const {h,admin,user,url,detail,login} = await setup(t);
  const second = await login('192.0.2.14');
  const cookie = h.cookieFrom(second);
  const sessions = (await detail()).json.securityReview.sessions;
  assert.equal(sessions.length,2);
  const id = sessions.find(s=>s.createdAt===h.clock.t).id;
  const target = url+'/sessions/'+id+'/revoke';
  assert.equal((await h.admin(target,user,{method:'POST',body:{}})).status,403);
  assert.equal((await h.admin(target,admin,{method:'POST',body:{}})).status,200);
  assert.equal((await h.call('/api/accounts/me',{cookie,accountId:user.accountId})).status,401);
  assert.equal((await h.admin('/api/accounts/me',user)).status,200);
  assert.equal((await detail()).json.securityReview.sessions.length,1);
  assert.ok((await h.admin(url+'/audit',admin)).text.includes('admin_session_revoke'));
});

test('burst signals require manual review and never block successful login', async t => {
  const {h, detail, login} = await setup(t);
  for (let i=0;i<9;i++) assert.equal((await login('192.0.2.21')).status,200);
  const snapshot = (await detail()).json;
  assert.deepEqual(snapshot.securityReview.warnings,['concurrent-sessions','access-volume']);
  assert.equal(snapshot.account.status,'active');
  h.clock.t += HOUR;
  assert.deepEqual((await detail()).json.securityReview.warnings,['concurrent-sessions']);
});
