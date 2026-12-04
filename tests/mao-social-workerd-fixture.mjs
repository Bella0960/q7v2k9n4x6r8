// Fixture only. Never use these synthetic account records in a deployed Worker.
import { createApp } from '../worker/lib/app.js';
import { sha256Hex } from '../worker/lib/crypto.js';
import { applyMigrations } from '../worker/lib/migrations.js';
import { createStore } from '../worker/lib/store.js';

export const accounts = [
  { id: 'MAO-AAAAAAAAAAAA', name: 'Alice', token: 'a'.repeat(48) },
  { id: 'MAO-BBBBBBBBBBBB', name: 'Bob', token: 'b'.repeat(48) },
  { id: 'MAO-CCCCCCCCCCCC', name: 'Founder', token: 'c'.repeat(48) }
];

export class SocialFixture {
  constructor(ctx, env) {
    const exec = (sql, ...args) => ctx.storage.sql.exec(sql, ...args).toArray();
    const transaction = fn => ctx.storage.transactionSync(fn);
    this.store = createStore(exec, transaction);
    this.app = createApp({ store: this.store, env });
    this.ready = ctx.blockConcurrencyWhile(async () => {
      applyMigrations(exec, Date.now(), transaction);
      for (const account of accounts) {
        const time = Date.now();
        exec(`INSERT OR IGNORE INTO mao_accounts
          (id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at,authorized_at)
          VALUES(?,?,?,?,?,?,'active',?,?,?)`,
        account.id, account.name, account.name.toLowerCase(), 'fixture', 'fixture',
        account.name === 'Founder' ? 'super_admin' : 'user', time, time, time);
        exec(`INSERT OR IGNORE INTO mao_account_sessions
          (id,account_id,token_hash,created_at,expires_at,last_used_at) VALUES(?,?,?,?,?,?)`,
        account.name, account.id, await sha256Hex(account.token), time, time + 3_600_000, time);
      }
    });
  }

  async fetch(request) {
    await this.ready;
    const { pathname } = new URL(request.url);
    if (pathname === '/__test/expire') {
      this.store.exec('UPDATE mao_account_sessions SET expires_at=0 WHERE id=?', 'Alice');
      return new Response(null, { status: 204 });
    }
    if (pathname === '/__test/disable') {
      this.store.exec("UPDATE mao_accounts SET status='disabled' WHERE id=?", accounts[1].id);
      return new Response(null, { status: 204 });
    }
    return this.app(request);
  }
}

export default {
  fetch(request, env) {
    if (new URL(request.url).pathname.startsWith('/api/') ||
        new URL(request.url).pathname.startsWith('/__test/')) {
      return env.SOCIAL.getByName('synthetic').fetch(request);
    }
    return env.ASSETS.fetch(request);
  }
};
