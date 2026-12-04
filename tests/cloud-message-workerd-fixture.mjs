import worker, { CloudDatabase } from '../worker.js';
import { sha256Hex } from '../worker/lib/crypto.js';

export class TestCloud extends CloudDatabase {
  constructor(ctx, env) {
    super(ctx, { ...env, AI: { run: async () => ({ response: 'Synthetic cloud greeting' }) } });
  }

  async fetch(request) {
    if (new URL(request.url).pathname !== '/fixture') return super.fetch(request);
    const now = Date.now();
    const id = 'MAO-CLOUDROLE0001';
    this.exec(`INSERT INTO mao_accounts
      (id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at,authorized_at)
      VALUES(?,'cloud-test','cloud-test','salt','hash','user','active',?,?,?)`, id, now, now, now);
    this.exec(`INSERT INTO mao_account_sessions (id,account_id,token_hash,created_at,expires_at,last_used_at)
      VALUES('session',?,?,?,?,?)`, id, await sha256Hex('x'.repeat(48)), now, now+300000, now);
    return new Response(null, { status: 204 });
  }
}

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (path === '/fixture') return env.CLOUD_DB.getByName('maomao-global').fetch(request);
    if (path === '/fixture-tick') {
      let completed;
      await worker.scheduled({}, env, { waitUntil(promise) { completed = promise; } });
      await completed;
      return new Response(null, { status: 204 });
    }
    return worker.fetch(request, env, ctx);
  }
};
