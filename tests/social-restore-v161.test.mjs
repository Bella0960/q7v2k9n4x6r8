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
 // Seed the original 0016 ledger; later append-only migrations must not shift this baseline.
 const previous=MIGRATIONS.slice(0,16);
 for(const migration of previous){for(const sql of splitSql(migration.sql))exec(sql);exec('INSERT INTO schema_migrations VALUES (?,?)',migration.version,1);}
 const before=exec('SELECT * FROM schema_migrations ORDER BY version');
 // Last nine migrations in order; 0018+0019 are an atomic social block.
 assert.deepEqual(applyMigrations(exec,2),[
   '0017_mao_email_verification',
   '0018_mao_social_encrypted',
   '0019_mao_social_push_consent',
   '0020_cloud_role_context', '0021_cloud_role_daily_policy', '0022_foreign_voice_license', '0023_creator_market','0024_creator_market_media', '0025_role_social', '0026_account_session_hardening', '0027_account_grant'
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

// Archived QA #120 migration SQL (exact published source e0b6291e6e802e7d4d45c770591cbdee512ee4ba).
const QA120_SOCIAL_MIGRATIONS = [
  // Original blob 84e8a689b7372a82a4d3f5680199a5ffc03de016
  {version: "0017_mao_social", sql: `
CREATE TABLE IF NOT EXISTS mao_social_codes (
  code_hash TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES mao_accounts(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  revoked_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mao_social_one_live_code
  ON mao_social_codes(owner_id) WHERE used_at IS NULL AND revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_mao_social_code_expiry ON mao_social_codes(expires_at);

CREATE TABLE IF NOT EXISTS mao_social_requests (
  id TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES mao_accounts(id),
  recipient_id TEXT NOT NULL REFERENCES mao_accounts(id),
  pair_low TEXT NOT NULL,
  pair_high TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN
    ('pending_peer','pending_admin','approved','declined','cancelled','rejected')),
  note TEXT NOT NULL DEFAULT '',
  submitted_code_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  responded_at INTEGER,
  reviewed_at INTEGER,
  reviewed_by TEXT REFERENCES mao_accounts(id),
  CHECK (requester_id <> recipient_id),
  CHECK (pair_low < pair_high)
);
CREATE INDEX IF NOT EXISTS idx_mao_social_request_inbox
  ON mao_social_requests(recipient_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mao_social_request_outbox
  ON mao_social_requests(requester_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mao_social_admin_queue
  ON mao_social_requests(status, responded_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mao_social_pending_pair
  ON mao_social_requests(pair_low, pair_high)
  WHERE status IN ('pending_peer','pending_admin');

CREATE TABLE IF NOT EXISTS mao_social_friends (
  pair_low TEXT NOT NULL REFERENCES mao_accounts(id),
  pair_high TEXT NOT NULL REFERENCES mao_accounts(id),
  source_request_id TEXT NOT NULL REFERENCES mao_social_requests(id),
  status TEXT NOT NULL CHECK (status IN ('accepted','removed')),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (pair_low, pair_high),
  CHECK (pair_low < pair_high)
);
CREATE TABLE IF NOT EXISTS mao_social_blocks (
  blocker_id TEXT NOT NULL REFERENCES mao_accounts(id),
  blocked_id TEXT NOT NULL REFERENCES mao_accounts(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE TABLE IF NOT EXISTS mao_social_messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  pair_low TEXT NOT NULL,
  pair_high TEXT NOT NULL,
  source_request_id TEXT NOT NULL REFERENCES mao_social_requests(id),
  sender_id TEXT NOT NULL REFERENCES mao_accounts(id),
  recipient_id TEXT NOT NULL REFERENCES mao_accounts(id),
  client_message_id TEXT NOT NULL,
  body TEXT NOT NULL CHECK (length(body) > 0 AND length(body) <= 2000),
  created_at INTEGER NOT NULL,
  UNIQUE (sender_id, client_message_id),
  CHECK (sender_id <> recipient_id)
);
CREATE INDEX IF NOT EXISTS idx_mao_social_messages_pair
  ON mao_social_messages(pair_low, pair_high, source_request_id, seq);
`},
  // Original blob e79697cdc55170f0b05aa5f186ce97548433e059
  {version: "0018_mao_social_e2ee", sql: `
CREATE TABLE IF NOT EXISTS mao_social_e2ee_keys (
  account_id TEXT PRIMARY KEY REFERENCES mao_accounts(id),
  public_key TEXT NOT NULL UNIQUE,
  key_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mao_social_e2ee_key_id
  ON mao_social_e2ee_keys(key_id);
`},
  // Original blob e2c3623765edbeddc32831c9b5d09ee4a982280e
  {version: "0019_mao_social_e2ee_media", sql: `
CREATE TABLE IF NOT EXISTS mao_social_e2ee_media (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL UNIQUE REFERENCES mao_social_messages(id),
  pair_low TEXT NOT NULL,
  pair_high TEXT NOT NULL,
  source_request_id TEXT NOT NULL REFERENCES mao_social_requests(id),
  sender_id TEXT NOT NULL REFERENCES mao_accounts(id),
  recipient_id TEXT NOT NULL REFERENCES mao_accounts(id),
  client_message_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('image','voice')),
  mime TEXT NOT NULL,
  iv TEXT NOT NULL,
  ciphertext TEXT NOT NULL CHECK(length(ciphertext) BETWEEN 22 AND 560000),
  sender_key_id TEXT NOT NULL,
  recipient_key_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  CHECK(sender_id <> recipient_id),
  CHECK(pair_low < pair_high),
  UNIQUE(sender_id,client_message_id)
);
CREATE INDEX IF NOT EXISTS idx_mao_social_e2ee_media_scope
ON mao_social_e2ee_media(pair_low,pair_high,source_request_id,created_at);
CREATE INDEX IF NOT EXISTS idx_mao_social_e2ee_media_rate
ON mao_social_e2ee_media(sender_id,created_at);
`}
];

test('upgrade the published QA120 social schema and preserve historical ledger and data', () => {
 const db=new DatabaseSync(':memory:');
 try {
  db.exec('PRAGMA foreign_keys=ON');
  const exec=(sql,...args)=>{const st=db.prepare(sql);if(/^\s*(SELECT|PRAGMA)\b/i.test(sql))return st.all(...args);st.run(...args);return [];};
  const baseline=MIGRATIONS.filter(m=>Number(m.version.slice(0,4))<=16).concat(QA120_SOCIAL_MIGRATIONS);
  applyMigrations(exec,1,null,baseline);
  const oldLedger=exec('SELECT * FROM schema_migrations ORDER BY version');
  const account='MAO-AAAAAAAAAAAA';
  exec("INSERT INTO mao_accounts (id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at) VALUES (?,?,?,?,?,'user','active',?,?)",
    account,'synthetic-old-social','synthetic-old-social','synthetic-fixture-salt','synthetic-fixture-hash',1,1);
  exec('INSERT INTO mao_social_e2ee_keys (account_id,public_key,key_id,created_at) VALUES (?,?,?,?)',
    account,'synthetic-public-key','synthetic-key-id',1);
  const tables=exec("SELECT name,sql FROM sqlite_master WHERE type='table' AND name LIKE 'mao_social_%' ORDER BY name");
  const before=exec('SELECT * FROM mao_social_e2ee_keys');
  assert.equal(tables.length,7);
  assert.deepEqual(applyMigrations(exec,2),[
   '0017_mao_email_verification','0018_mao_social_encrypted',
   '0019_mao_social_push_consent','0020_cloud_role_context', '0021_cloud_role_daily_policy', '0022_foreign_voice_license', '0023_creator_market','0024_creator_market_media', '0025_role_social', '0026_account_session_hardening', '0027_account_grant'
  ]);
  const afterLedger=exec('SELECT * FROM schema_migrations ORDER BY version');
  const oldVersions=new Set(oldLedger.map(row=>row.version));
  assert.deepEqual(afterLedger.filter(row=>oldVersions.has(row.version)),oldLedger);
  for(const table of tables) assert.deepEqual(exec("SELECT name,sql FROM sqlite_master WHERE type='table' AND name=?",table.name),[table]);
  assert.deepEqual(exec('SELECT * FROM mao_social_e2ee_keys'),before);
  assert.deepEqual(applyMigrations(exec,3),[]);
  assert.deepEqual(exec('SELECT * FROM schema_migrations ORDER BY version'),afterLedger);
  assert.equal(exec('PRAGMA integrity_check')[0].integrity_check,'ok');
  assert.deepEqual(exec('PRAGMA foreign_key_check'),[]);
 } finally { db.close(); }
});
