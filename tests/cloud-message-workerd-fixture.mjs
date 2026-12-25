import worker, { CloudDatabase } from '../worker.js';
import { sha256Hex } from '../worker/lib/crypto.js';

export class TestCloud extends CloudDatabase {
  constructor(ctx, env) {
    super(ctx, { ...env, AI: { run: async () => {
      ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS fixture_model_calls (id INTEGER PRIMARY KEY)');
      ctx.storage.sql.exec('INSERT INTO fixture_model_calls DEFAULT VALUES');
      return env.FIXTURE_PILOT==='true'?{object:'chat.completion',choices:[{index:0,message:{role:'assistant',content:'Synthetic cloud greeting',refusal:null},finish_reason:'stop'}]}:{ response: 'Synthetic cloud greeting' };
    } } });
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/fixture-revoke-local') {
      this.exec("UPDATE mao_account_sessions SET revoked_at=? WHERE id='session'", Date.now());
      return new Response(null, { status: 204 });
    }
    if(path==='/fixture-daily-due'){this.exec("UPDATE cloud_role_daily_policy SET next_due_at=? WHERE character_id='test-role-daily'",Date.now());return new Response(null,{status:204});}
    if (path === '/fixture-age') {
      this.exec("UPDATE activity_queue SET updated_at=? WHERE result_server_message_id IS NOT NULL", Date.now()-16*60_000);
      return new Response(null, { status: 204 });
    }
    if (path === '/fixture-state') {
      this.exec('CREATE TABLE IF NOT EXISTS fixture_model_calls (id INTEGER PRIMARY KEY)');
      return Response.json({
        socialTables: this.exec("SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE 'mao_social_%'").map(row => row.name),
        modelCalls:this.exec('SELECT count(*) AS n FROM fixture_model_calls')[0].n,
        tasks:this.exec('SELECT character_id,status FROM activity_queue ORDER BY character_id')
      });
    }
    if (path !== '/fixture') return super.fetch(request);
    const now = Date.now();
    const id = 'MAO-CLOUDROLE0001';
    this.exec(`INSERT INTO mao_accounts
      (id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at,authorized_at)
      VALUES(?,'cloud-test','cloud-test','salt','hash',?,'active',?,?,?)`, id, this.env.FIXTURE_PILOT==='true'?'super_admin':'user', now, now, now);
    this.exec(`INSERT INTO mao_account_sessions (id,account_id,token_hash,created_at,expires_at,last_used_at)
      VALUES('session',?,?,?,?,?)`, id, await sha256Hex('x'.repeat(48)), now, now+300000, now);
    const peer = 'MAO-CLOUDROLE0002';
    this.exec(`INSERT INTO mao_accounts
      (id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at,authorized_at)
      VALUES(?,'cloud-peer','cloud-peer','salt','hash','user','active',?,?,?)`, peer, now, now, now);
    this.exec(`INSERT INTO mao_account_sessions (id,account_id,token_hash,created_at,expires_at,last_used_at)
      VALUES('peer-session',?,?,?,?,?)`, peer, await sha256Hex('y'.repeat(48)), now, now+300000, now);
    return new Response(null, { status: 204 });
  }
}

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (path === '/fixture-revoke' && env.MAO_IDENTITY_AUTHORITY) {
      return env.MAO_IDENTITY_AUTHORITY.fetch(new Request('https://mao520.com/fixture-revoke-local'));
    }
    if (path === '/fixture' && env.MAO_IDENTITY_AUTHORITY) {
      const seeded=await env.MAO_IDENTITY_AUTHORITY.fetch(new Request('https://mao520.com/fixture'));
      if (!seeded.ok) return seeded;
    }
    if (['/fixture','/fixture-revoke-local','/fixture-age','/fixture-daily-due','/fixture-state'].includes(path)) {
      return env.CLOUD_DB.getByName('maomao-global').fetch(request);
    }
    if (path === '/fixture-tick') {
      let completed;
      await worker.scheduled({}, env, { waitUntil(promise) { completed = promise; } });
      await completed;
      return new Response(null, { status: 204 });
    }
    return worker.fetch(request, env, ctx);
  }
};
