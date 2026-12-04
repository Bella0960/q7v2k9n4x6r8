import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync,backup} from 'node:sqlite';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createMaoSocial} from '../worker/lib/mao-social.js';
import {MIGRATIONS,applyMigrations,splitSql} from '../worker/lib/migrations.js';

test('delegated identity rejects every social route before accessing local peer records',async()=>{
 const never=()=>{throw Error('unexpected data access')};
 const service=createMaoSocial({store:{exec:never,transaction:never},accountAuth:{getAuthenticatedAccount:never},env:{MAO_IDENTITY_MODE:'delegated_preview',MAO_SOCIAL_ENABLED:'true',MAO_SOCIAL_E2EE_ENABLED:'true'}});
 for(const path of ['/api/social/friends','/api/social/e2ee/conversations','/api/admin/social/friend-approvals']) {
   await assert.rejects(service.handle(new Request('https://example.test'+path),path,'GET'), e=>e.status===503&&e.code==='SOCIAL_AUTHORITY_NOT_READY');
 }
});

test('0017 email-verification + 0018/0019 social block + 0020 role-context append to history and are idempotent',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 const exec=(sql,...args)=>{const st=db.prepare(sql);if(/^\s*SELECT/i.test(sql))return st.all(...args);st.run(...args);return [];};
 exec('CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
 // Seed with every migration *except* the last four: 0017 (email), 0018/0019 (social block), 0020 (role-context).
 const previous=MIGRATIONS.slice(0,-4);
 for(const migration of previous){for(const sql of splitSql(migration.sql))exec(sql);exec('INSERT INTO schema_migrations VALUES (?,?)',migration.version,1);}
 const before=exec('SELECT * FROM schema_migrations ORDER BY version');
 // Last four migrations in order; 0018+0019 are an atomic social block.
 assert.deepEqual(applyMigrations(exec,2),[
   '0017_mao_email_verification',
   '0018_mao_social_encrypted',
   '0019_mao_social_push_consent',
   '0020_cloud_role_context'
 ]);
 assert.deepEqual(exec('SELECT * FROM schema_migrations ORDER BY version').slice(0,before.length),before);
 assert.deepEqual(applyMigrations(exec,3),[]);
 // The social messages table lives inside 0018_mao_social_encrypted.
 assert.equal(exec("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='mao_social_messages'")[0].n,1);
 }finally{db.close()}
});


test('isolated core upgrade preserves preexisting accounts, sessions, invites and audit rows; old non-social migration mode remains compatible',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'mao-core-recovery-'));
 const snapshotPath=join(directory,'core-before-social.sqlite');
 const db=new DatabaseSync(':memory:');
 try{
  db.exec('PRAGMA foreign_keys=ON');
  const exec=(sql,...args)=>{const st=db.prepare(sql);if(/^\s*(SELECT|PRAGMA)\b/i.test(sql))return st.all(...args);st.run(...args);return [];};
  // "old mode" = every migration except the 0018/0019 social block;
  // 0017 (email) and 0020 (role-context) stay because they are not social.
  const old=MIGRATIONS.filter(m=>!/^(0018_mao_social|0019_mao_social_push_consent)/.test(m.version));
  const founder='MAO-FFFFFFFFFFFF',pending='MAO-PPPPPPPPPPPP',active='MAO-AAAAAAAAAAAA';
  applyMigrations(exec,1,null,old);
  for(const [id,username,role,status] of [[founder,'synthetic-founder','super_admin','active'],[pending,'synthetic-pending','user','pending_invite'],[active,'synthetic-active','user','active']]){
   exec('INSERT INTO mao_accounts (id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at,authorized_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      id,username,username,'synthetic-salt-'+username,'synthetic-hash-'+username,role,status,1,1,status==='active'?1:null);
  }
  exec('INSERT INTO mao_account_sessions (id,account_id,token_hash,created_at,expires_at,last_used_at) VALUES (?,?,?,?,?,?)','synthetic-session',active,'synthetic-token-hash',1,999999,2);
  exec('INSERT INTO mao_invite_codes (id,token_hash,target_account_id,created_by_account_id,created_at,expires_at) VALUES (?,?,?,?,?,?)','synthetic-invite','synthetic-invite-hash',pending,founder,1,999999);
  exec('INSERT INTO mao_account_audit (id,actor_account_id,target_account_id,action,created_at) VALUES (?,?,?,?,?)','synthetic-audit',founder,pending,'synthetic-only',1);
  const tables=['mao_accounts','mao_account_sessions','mao_invite_codes','mao_account_audit'];
  const snapshot=(read=exec)=>tables.map(table=>read('SELECT * FROM '+table+' ORDER BY id'));
  const before=snapshot(),versions=exec('SELECT * FROM schema_migrations ORDER BY version').map(r=>r.version);
  await backup(db,snapshotPath);
  // After the "old mode" seeding, only the 0018/0019 social block remains pending.
  assert.deepEqual(applyMigrations(exec,10),['0018_mao_social_encrypted','0019_mao_social_push_consent']);
  assert.deepEqual(snapshot(),before);
  // After adding the social block, every known version must still be present.
  // SQLite TEXT ORDER BY puts '0018'/'0019' before '0020' (numeric lexicographic),
  // so we compare membership rather than positional slice.
  const afterAll=exec('SELECT version FROM schema_migrations ORDER BY version').map(r=>r.version);
  const expectedAll=MIGRATIONS.map(m=>m.version);
  assert.deepEqual(new Set(afterAll), new Set(expectedAll),
    'every migration version must land in schema_migrations');
  assert.ok(afterAll.includes('0020_cloud_role_context'));
  assert.ok(afterAll.includes('0018_mao_social_encrypted'));
  assert.ok(afterAll.includes('0019_mao_social_push_consent'));
  // The pre-non-social set must remain unchanged.
  const nonSocialBefore = new Set(versions);
  const nonSocialAfter  = new Set(afterAll.filter(v => !/^(0018_mao_social|0019_mao_social_push_consent)/.test(v)));
  assert.deepEqual(nonSocialAfter, nonSocialBefore);
  assert.equal(exec('PRAGMA integrity_check')[0].integrity_check,'ok');
  assert.deepEqual(exec('PRAGMA foreign_key_check'),[]);
  // Simulate restoring the old code's non-social migration list without dropping new data.
  assert.deepEqual(applyMigrations(exec,11,null,old),[]);
  assert.deepEqual(snapshot(),before);
  assert.deepEqual(applyMigrations(exec,12),[]);
  assert.deepEqual(snapshot(),before);
  assert.throws(()=>exec('INSERT INTO mao_accounts (id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)','MAO-XXXXXXXXXXXX','bad-admin','bad-admin','synthetic','synthetic','super_admin','active',1,1),/UNIQUE|constraint/i);
  assert.equal(exec("SELECT COUNT(*) AS n FROM mao_accounts WHERE role='super_admin'")[0].n,1);

  const restored=new DatabaseSync(snapshotPath,{readOnly:true});
  try {
   const read=sql=>restored.prepare(sql).all();
   assert.deepEqual(snapshot(read),before);
   assert.deepEqual(read('SELECT * FROM schema_migrations ORDER BY version').map(r=>r.version),versions);
   assert.equal(read('PRAGMA integrity_check')[0].integrity_check,'ok');
   assert.deepEqual(read('PRAGMA foreign_key_check'),[]);
  } finally {
   restored.close();
  }
 }finally{
  db.close();
  await rm(directory,{recursive:true,force:true});
 }
});


test('social block (0018+0019) rolls back together on late failure and retries cleanly',()=>{
 for(const nativeTransaction of [false,true]){
  const db=new DatabaseSync(':memory:');
  try{
   db.exec('PRAGMA foreign_keys=ON');
   const exec=(sql,...args)=>{const st=db.prepare(sql);if(/^\s*(SELECT|PRAGMA)\b/i.test(sql))return st.all(...args);st.run(...args);return [];};
   let txCount=0;
   const tx=nativeTransaction?fn=>{txCount++;db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}:null;
   const old=MIGRATIONS.filter(m=>!/^(0018_mao_social|0019_mao_social_push_consent)/.test(m.version));
   // Seed every non-social migration so only the social block is pending.
   applyMigrations(exec,1,tx,old);
   exec("INSERT INTO mao_accounts (id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at,authorized_at) VALUES (?,?,?,?,?,'super_admin','active',?,?,?)",
     'MAO-FFFFFFFFFFFF','synthetic-founder','synthetic-founder','synthetic-salt','synthetic-hash',1,1,1);
   const snap=()=>({schema:exec("SELECT type,name,sql FROM sqlite_master ORDER BY type,name"),accounts:exec("SELECT * FROM mao_accounts"),versions:exec("SELECT * FROM schema_migrations ORDER BY version")});
   const before=snap();
   // Injected versions cover every version *inside* the social atomic block;
   // they share one transaction so either both commit or neither does.
   for(const failureVersion of ['0018_mao_social_encrypted','0019_mao_social_push_consent']){
    let injected=0;
    const failing=(sql,...args)=>{
     if(sql.startsWith('INSERT INTO schema_migrations')&&args[0]===failureVersion){injected++;throw Error('synthetic migration interruption');}
     return exec(sql,...args);
    };
    const txBefore=txCount;
    assert.throws(()=>applyMigrations(failing,2,tx),/synthetic migration interruption/);
    assert.equal(injected,1);
    if(nativeTransaction)assert.equal(txCount-txBefore,1);
    // One rollback must leave zero social tables or rows.
    assert.deepEqual(snap(),before);
    assert.equal(exec("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'mao_social_%'")[0].n,0);
    assert.equal(exec("PRAGMA integrity_check")[0].integrity_check,'ok');
   }
   // Retry succeeds and both social migrations land atomically.
   assert.deepEqual(applyMigrations(exec,3,tx),['0018_mao_social_encrypted','0019_mao_social_push_consent']);
   assert.deepEqual(exec("SELECT * FROM mao_accounts"),before.accounts);
   assert.deepEqual(exec("PRAGMA foreign_key_check"),[]);
   assert.deepEqual(applyMigrations(exec,4,tx),[]);
   assert.deepEqual(applyMigrations(exec,5,tx,old),[]);
   assert.deepEqual(exec("SELECT * FROM mao_accounts"),before.accounts);
  }finally{db.close()}
 }
});
