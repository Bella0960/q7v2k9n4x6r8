/* Local-only synthetic fixture. Production Worker never imports this file. */
import worker,{CloudDatabase} from '../worker.js';
import { sha256Hex } from '../worker/lib/crypto.js';
const actors=['MAO-FFFFFFFFFFFF','MAO-AAAAAAAAAAAA','MAO-BBBBBBBBBBBB','MAO-CCCCCCCCCCCC'];
const token=id=>('fixture-creator-market-'+id).padEnd(48,'x');
export class MarketCloud extends CloudDatabase{
 async fetch(req){
  const path=new URL(req.url).pathname;
  if(path==='/fixture-seed'){
   const stamp=Date.now();
   for(const id of actors){
    const username='synthetic_'+id.slice(4).toLowerCase();
    this.exec('INSERT INTO mao_accounts(id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at,authorized_at) VALUES(?,?,?,?,?,?,?,?,?,?)',id,username,username,'fixture','fixture',id===actors[0]?'super_admin':'user','active',stamp,stamp,stamp);
    this.exec('INSERT INTO mao_account_sessions(id,account_id,token_hash,created_at,expires_at,last_used_at) VALUES(?,?,?,?,?,?)','fixture-'+id,id,await sha256Hex(token(id)),stamp,stamp+3600000,stamp);
   }
   return new Response(null,{status:204});
  }
  if(path==='/fixture-revoke'){
   this.exec("UPDATE mao_account_sessions SET revoked_at=? WHERE account_id=?",Date.now(),actors[2]);return new Response(null,{status:204});
  }
  if(path==='/fixture-schema'){
   return Response.json({market:this.exec("SELECT name FROM sqlite_master WHERE name='creator_market_items'").length===1});
  }
  return super.fetch(req);
 }
}
export default {async fetch(req,env,ctx){
 const path=new URL(req.url).pathname;
 if(path==='/fixture-seed'&&env.MAO_IDENTITY_AUTHORITY){const result=await env.MAO_IDENTITY_AUTHORITY.fetch(new Request('https://mao520.com/fixture-seed'));if(!result.ok)return result;}
 if(path==='/fixture-revoke'&&env.MAO_IDENTITY_AUTHORITY)return env.MAO_IDENTITY_AUTHORITY.fetch(new Request('https://mao520.com/fixture-revoke'));
 if(path==='/fixture-authority-schema'&&env.MAO_IDENTITY_AUTHORITY)return env.MAO_IDENTITY_AUTHORITY.fetch(new Request('https://mao520.com/fixture-schema'));
 if(path==='/fixture-authority-health'&&env.MAO_IDENTITY_AUTHORITY)return env.MAO_IDENTITY_AUTHORITY.fetch(new Request('https://mao520.com/api/admin/cloud/health',{headers:req.headers}));
 if(path.startsWith('/fixture-'))return env.CLOUD_DB.getByName('maomao-global').fetch(req);
 return worker.fetch(req,env,ctx);
}};
