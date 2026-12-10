import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { applyMigrations } from '../worker/lib/migrations.js';
import { createStore } from '../worker/lib/store.js';
import { createAccountAuth } from '../worker/lib/account-auth.js';
import { ApiError } from '../worker/lib/http.js';
import { BACKGROUND_IDENTITY_PATH, BACKGROUND_IDENTITY_HEADER, verifyBackgroundAccountDeviceSession } from '../worker/lib/identity-bridge.js';

test('background proof requires the exact active central session, not the local mirror', async t => {
  const timestamp = Date.now();
  let time = timestamp;
  const now = () => time;
  const accountId = 'MAO-SYNTHACCOUNT001';
  const otherId = 'MAO-SYNTHACCOUNT002';
  const hash = 'a'.repeat(64);
  const secret = 'synthetic-background-identity-secret-123456';
  function makeStore(sessionId) {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    const exec = (sql, ...args) => db.prepare(sql).all(...args);
    applyMigrations(exec, timestamp);
    for (const [id, username] of [[accountId,'account-one'],[otherId,'account-two']]) {
      exec(`INSERT INTO mao_accounts
        (id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at,authorized_at)
        VALUES(?,?,?,'salt','hash','user','active',?,?,?)`, id, username, username, timestamp, timestamp, timestamp);
    }
    exec("INSERT INTO devices(id,secret_hash,user_id,created_at,last_seen_at) VALUES('device','hash',?,?,?)",
      accountId, timestamp, timestamp);
    exec(`INSERT INTO mao_account_sessions(id,account_id,token_hash,created_at,expires_at,last_used_at,device_id)
      VALUES(?,?,?,?,?,?,?)`, sessionId, accountId, hash, timestamp, timestamp+300000, timestamp, 'device');
    return createStore(exec);
  }
  const central = makeStore('central');
  const local = makeStore('local');
  const auth = createAccountAuth({store:central, now, env:{
    MAO_BACKGROUND_IDENTITY_ISSUER:'true', MAO_BACKGROUND_IDENTITY_SECRET:secret
  }});
  let offline = false;
  let requests = 0;
  const env = {
    MAO_IDENTITY_MODE:'delegated_preview', MAO_IDENTITY_AUTHORITY_MODE:'existing_worker',
    MAO_BACKGROUND_IDENTITY_SECRET:secret,
    MAO_IDENTITY_AUTHORITY:{async fetch(request) {
      requests++;
      if (offline) throw Error('synthetic offline');
      try { return await auth.handle(request, new URL(request.url).pathname, request.method); }
      catch (e) { assert.ok(e instanceof ApiError); return new Response('{}',{status:e.status}); }
    }}
  };
  const verify = (overrides={}) => verifyBackgroundAccountDeviceSession({
    store:local, env, accountId, deviceId:'device', sessionId:'local', now, ...overrides
  });
  assert.equal(await verify(), true);
  assert.equal(requests, 1);
  assert.equal(await verify({accountId:otherId}), false);
  assert.equal(await verify({sessionId:'central'}), false);
  assert.equal(await verify({env:{...env,MAO_BACKGROUND_IDENTITY_SECRET:''}}), false);
  const untrusted = new Request('https://mao520.com'+BACKGROUND_IDENTITY_PATH,{
    method:'POST',headers:{'content-type':'application/json',[BACKGROUND_IDENTITY_HEADER]:'wrong'},
    body:JSON.stringify({accountId,sessionHash:hash})
  });
  await assert.rejects(auth.handle(untrusted,BACKGROUND_IDENTITY_PATH,'POST'), e=>e.status===403);
  offline=true;
  await assert.rejects(verify(),e=>e.code==='BACKGROUND_IDENTITY_OFFLINE');
  offline=false;
  central.exec("UPDATE mao_account_sessions SET revoked_at=? WHERE id='central'",timestamp);
  assert.equal(await verify(),false);
  assert.equal(local.isActiveAccountDeviceSession(accountId,'device','local',now()),true);
  central.exec("UPDATE mao_account_sessions SET revoked_at=NULL,expires_at=? WHERE id='central'",timestamp);
  assert.equal(await verify(),false);
  central.exec("UPDATE mao_account_sessions SET expires_at=? WHERE id='central'",timestamp+300000);
  central.exec("UPDATE mao_accounts SET status='disabled' WHERE id=?",accountId);
  assert.equal(await verify(),false);
});
