import '../../shared/js/chat-bubble-optin.js';
import '../../shared/js/theme-studio-runtime.js';
import '../../shared/js/message-card-style.js';
import '../../shared/js/theme-package-desktop-assets.js';
import '../../shared/js/creator-market-media.js';
import '../../shared/js/creator-market-schema.js';
import { ApiError, ok } from './http.js';
import { randomToken } from './crypto.js';

const PREFIX='/api/creator-market';
const ID=/^[A-Za-z0-9_-]{16,64}$/;
const ACC=/^MAO-[A-Z0-9]{12,24}$/;
const SCHEMA=globalThis.MaoCreatorMarketSchema, MEDIA=globalThis.MaoCreatorMarketMedia;
const MAX_MEMBERS=10, MAX_ITEMS=80, MAX_PER_AUTHOR=8, MAX_REQUEST=96*1024;
const deny=(status,code,msg)=>{ throw new ApiError(status,code,msg); };
export function creatorMarketEnabled(env={}) {
 return env.MAO_IDENTITY_MODE==='delegated_preview' && env.MAO_QA_CREATOR_MARKET_ENABLED==='true' &&
   env.MAO_IDENTITY_AUTHORITY_MODE==='existing_worker' && env.MAO_QA_AUTHORITY_WORKER==='maomao-identity-core' && ACC.test(String(env.MAO_EXPECTED_FOUNDER_ID||''));
}
async function readBody(request,limit=MAX_REQUEST) {
 const declared=request.headers.get('content-length');
 if(declared!==null && (!/^\d+$/.test(declared)||Number(declared)>limit))deny(413,'MARKET_TOO_LARGE','资源文件过大');
 if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))deny(415,'MARKET_JSON_ONLY','仅接收结构化 JSON');
 const reader=request.body?.getReader(); if(!reader)deny(400,'MARKET_INVALID','缺少资源内容');
 const chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();deny(413,'MARKET_TOO_LARGE','资源文件过大');}chunks.push(value);}}
 finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength;}
 try{const v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!v||typeof v!=='object'||Array.isArray(v))throw Error();return v;}
 catch{deny(400,'MARKET_INVALID','资源 JSON 格式无效');}
}
function ensureFields(body,fields) {if(Object.keys(body).length!==fields.length||Object.keys(body).some(k=>!fields.includes(k)))deny(400,'MARKET_INVALID','包含不支持的字段');}
function text(v,max){try{return SCHEMA.text(v,max);}catch(e){deny(400,'MARKET_INVALID',e.message);}}
export function createCreatorMarket({store,accountAuth,env,now=()=>Date.now()}) {
 const mediaEnabled=creatorMarketEnabled(env)&&env.MAO_QA_CREATOR_MEDIA_ENABLED==='true';
 const categories=mediaEnabled?SCHEMA.types:SCHEMA.types.filter(x=>x!=='sticker');
 const mediaAccess=item=>!!item&&(mediaEnabled||!Number(item.media_bytes||0));
 const row=(id)=>store.exec('SELECT * FROM creator_market_items WHERE id=?',id)[0]||null;
 const member=id=>Boolean(store.exec('SELECT account_id FROM creator_market_members WHERE account_id=?',id)[0]);
 const founder=s=>s.role==='super_admin' && s.account_id===String(env.MAO_EXPECTED_FOUNDER_ID);
 const isMember=s=>founder(s)||member(s.account_id);
 const authorAllowed=id=>Boolean(store.getMaoAccountById(id)?.status==='active'&&(id===env.MAO_EXPECTED_FOUNDER_ID||member(id)));
 const requireMember=s=>{if(!isMember(s))deny(403,'MARKET_MEMBERS_ONLY','创作者资源库仅向已获授权的内测成员开放');};
 const requireFounder=s=>{if(!founder(s))deny(403,'MARKET_ADMIN_ONLY','仅创始人可管理名单、审核与举报');};
 const adminView=(s,item)=>founder(s)||item.author_id===s.account_id;
 function metadata(s,item){
  // No account IDs, login names, private drafts, moderation fields or body in peer catalog responses.
  const v={id:item.id,category:item.category,title:item.title,description:item.description,
    authorLabel:item.author_label,status:item.status,createdAt:item.created_at,updatedAt:item.updated_at,
    owned:item.author_id===s.account_id,favorite:Boolean(store.exec('SELECT 1 FROM creator_market_favorites WHERE account_id=? AND item_id=?',s.account_id,item.id)[0]),licenseVersion:item.license_version};
  if(mediaEnabled&&Number(item.media_bytes||0)>0){v.preview={media:true,bytes:Number(item.media_bytes),type:item.category};
    // All media accepted by this version are reviewed PNGs; list never reads media bytes.
    if(item.status==='published'&&authorAllowed(item.author_id))v.preview.coverUrl=PREFIX+'/items/'+item.id+'/cover';
  }
  else if(item.payload&&['theme','bubble'].includes(item.category)){
    try{const data=SCHEMA.validatePayload(item.category,JSON.parse(item.payload)), b=item.category==='bubble'?data:data.bubble;
     if(b)v.preview={myBg:b.values.myBubbleBg,otherBg:b.values.partnerBubbleBg,myOpacity:b.values.myBubbleOpacity,otherOpacity:b.values.partnerBubbleOpacity,
       myColor:b.values.myBubbleColor,otherColor:b.values.partnerBubbleColor,myRadius:['TL','TR','BR','BL'].map(c=>b.values['myBubbleRadius'+c]),otherRadius:['TL','TR','BR','BL'].map(c=>b.values['partnerBubbleRadius'+c])};
     else if(data.list||data.detail){const t=data.list||data.detail;v.preview={myBg:t.itemBg||t.inputBg||'#F5F5F5',otherBg:t.listBg||t.chatBg||'#FFFFFF',myOpacity:100,otherOpacity:100};}
     if(item.category==='theme'&&v.preview){const t=data.list||data.detail;
      v.preview.headerBg=t.headerBg;v.preview.canvasBg=data.list?.listBg||data.detail?.chatBg||'#F5F6F6';
      v.preview.itemBg=data.list?.itemBg||data.detail?.inputBg||'#FFFFFF';v.preview.textColor=t.textColor||t.headerText||'#222222';}

    }catch{}
  }
  if(item.payload&&['persona','worldbook'].includes(item.category)){
    try{const data=SCHEMA.validatePayload(item.category,JSON.parse(item.payload));
      v.preview=item.category==='persona'?{excerpt:data.persona.slice(0,70)}:{excerpt:data.entries[0].content.slice(0,70),entryName:data.entries[0].name.slice(0,24),entryCount:data.entries.length};
    }catch{}
  }
  if(adminView(s,item)){v.reviewReason=item.review_reason||'';v.reportCount=Number(store.exec('SELECT COUNT(*) n FROM creator_market_reports WHERE item_id=? AND resolved_at IS NULL',item.id)[0].n);if(founder(s))v.reportReasons=store.exec('SELECT reason,COUNT(*) n FROM creator_market_reports WHERE item_id=? AND resolved_at IS NULL GROUP BY reason',item.id).map(x=>({reason:x.reason,count:Number(x.n)}));}
  return v;
 }
 function readable(s,item){return mediaAccess(item)&&(adminView(s,item)||(item.status==='published'&&authorAllowed(item.author_id)));}
 function published(s,item){if(!mediaAccess(item)||item.status!=='published'||!authorAllowed(item.author_id))deny(404,'MARKET_NOT_FOUND','资源不可见或已撤下');}
 function list(s,url,view) {
  const category=url.searchParams.get('category')||'all';
  if(category!=='all'&&!categories.includes(category))deny(400,'MARKET_INVALID','资源分类无效');
  const pageRaw=url.searchParams.get('page')||'1',page=Number(pageRaw);
  if(!/^\d{1,2}$/.test(pageRaw)||page<1||page>20)deny(400,'MARKET_INVALID','页码无效');
  const filters=[], args=[]; if(!mediaEnabled)filters.push('media_bytes=0');
  if(view==='mine'){filters.push('author_id=?');args.push(s.account_id);}
  else if(view==='review'){requireFounder(s);filters.push("(status='pending' OR (status='published' AND EXISTS(SELECT 1 FROM creator_market_reports r WHERE r.item_id=creator_market_items.id AND r.resolved_at IS NULL)))");}
  else{
   filters.push("status='published' AND EXISTS(SELECT 1 FROM mao_accounts a WHERE a.id=creator_market_items.author_id AND a.status='active') AND (author_id=? OR EXISTS(SELECT 1 FROM creator_market_members m WHERE m.account_id=creator_market_items.author_id))");args.push(env.MAO_EXPECTED_FOUNDER_ID);
   if(view==='favorites'){filters.push('EXISTS(SELECT 1 FROM creator_market_favorites f WHERE f.item_id=creator_market_items.id AND f.account_id=?)');args.push(s.account_id);}
  }
  if(category!=='all'){filters.push('category=?');args.push(category);}
  const q=(url.searchParams.get('q')||'').trim();
  if(q.length>64)deny(400,'MARKET_INVALID','搜索词过长');
  if(view==='items'&&q){filters.push('(instr(lower(title),lower(?))>0 OR instr(lower(author_label),lower(?))>0)');args.push(q,q);}
  const where=' WHERE '+filters.join(' AND '), order=' ORDER BY updated_at DESC,id DESC';
  const records=store.exec("SELECT id,author_id,author_label,category,title,description,status,created_at,updated_at,review_reason,license_version,media_bytes,CASE WHEN media_bytes=0 THEN payload ELSE NULL END AS payload FROM creator_market_items"+where+order+' LIMIT 21 OFFSET ?',...args,(page-1)*20);
  return ok({items:records.slice(0,20).map(item=>metadata(s,item)),hasMore:records.length>20,page});
 }
 return {
 async handle(request,path,method){
  if(path!==PREFIX && !path.startsWith(PREFIX+'/'))return null;
  if(!creatorMarketEnabled(env))deny(404,'MARKET_NOT_ENABLED','资源库暂未开放');
  const s=await accountAuth.getAuthenticatedAccount(request);
  if(!s||s.status!=='active'||!ACC.test(s.account_id||''))deny(401,'LOGIN_REQUIRED','请先登录 MAO 账号');
  // Mutations await input; the transaction below rechecks local session/membership after awaiting.
  const url=new URL(request.url),route=path.slice(PREFIX.length)||'/';
  async function recheck(){const current=await accountAuth.getAuthenticatedAccount(request);if(!current||current.status!=='active'||current.account_id!==s.account_id||current.session_id!==s.session_id||current.role!==s.role)deny(403,'MARKET_ACCOUNT_CHANGED','账号状态已变化，请重新登录');}
  const active=()=>{const a=store.getMaoAccountById(s.account_id);if(!a||a.status!=='active'||a.role!==s.role)deny(403,'MARKET_ACCOUNT_CHANGED','账号状态已变化，请重新登录');};
  if(route==='/status'&&method==='GET')return ok({available:isMember(s),founder:founder(s),categories,mediaEnabled,rightsVersion:SCHEMA.RIGHTS,maxMembers:MAX_MEMBERS});
  requireMember(s);
  if(route==='/members'&&method==='GET'){
   requireFounder(s);return ok({members:store.exec('SELECT account_id,granted_at FROM creator_market_members ORDER BY granted_at DESC').map(x=>({accountId:x.account_id,grantedAt:x.granted_at})),maxMembers:MAX_MEMBERS});
  }
  if(route==='/members'&&method==='POST'){
   requireFounder(s);const body=await readBody(request,2048);ensureFields(body,['accountId','approved']);
   if(!ACC.test(body.accountId||'')||body.accountId===s.account_id||typeof body.approved!=='boolean')deny(400,'MARKET_INVALID','请输入另一位现有内测账号编号');
   await recheck();
   return store.transaction(()=>{active();requireFounder(s);
    if(body.approved){
     const a=store.getMaoAccountById(body.accountId);
     if(!a||a.status!=='active'||a.role!=='user')deny(404,'MARKET_MEMBER_NOT_FOUND','该账号未在当前内测站登录并获得使用授权');
     if(!member(body.accountId)&&Number(store.exec('SELECT COUNT(*) n FROM creator_market_members')[0].n)>=MAX_MEMBERS-1)deny(409,'MARKET_MEMBER_LIMIT','现有内测最多10位（含创始人）');
     store.exec('INSERT OR IGNORE INTO creator_market_members(account_id,granted_by,granted_at) VALUES(?,?,?)',body.accountId,s.account_id,now());
    }else{
     store.exec('DELETE FROM creator_market_members WHERE account_id=?',body.accountId);
     // Member removal immediately hides their content. Regrant never republishes it.
     store.exec("UPDATE creator_market_items SET status='removed',review_reason='共享权限已撤回',reviewed_by=?,reviewed_at=?,updated_at=? WHERE author_id=? AND status IN ('published','pending')",s.account_id,now(),now(),body.accountId);
     store.exec('DELETE FROM creator_market_favorites WHERE account_id=?',body.accountId);
    }
    return ok({approved:body.approved});
   });
  }
  if(method==='GET'&&['/items','/mine','/favorites','/review'].includes(route))return list(s,url,route.slice(1));
  if(route==='/items'&&method==='POST'){
   const body=await readBody(request,mediaEnabled?MEDIA.MAX_PAYLOAD_BYTES+8192:MAX_REQUEST);
   if(!SCHEMA.isMedia(body.category,body.payload)&&body.payload!==undefined&&new TextEncoder().encode(JSON.stringify(body.payload)).length>64*1024)deny(413,'MARKET_TOO_LARGE','纯文本或纯样式资源超过64KiB额度');
   let v;try{v=await SCHEMA.validateSubmissionAsync(body,mediaEnabled);}catch(e){deny(400,'MARKET_INVALID',e.message);}
   const payload=JSON.stringify(v.payload),size=new TextEncoder().encode(payload).length,mediaBytes=SCHEMA.isMedia(v.category,v.payload)?size:0;if(size>(mediaBytes?MEDIA.MAX_PAYLOAD_BYTES:64*1024))deny(413,'MARKET_TOO_LARGE','资源过大');
   await recheck();
   return store.transaction(()=>{active();requireMember(s);
    // Hard and lifetime-bounded caps: withdrawn/rejected rows are retained for accountability, not a bypass.
    if(Number(store.exec('SELECT COUNT(*) n FROM creator_market_items')[0].n)>=MAX_ITEMS||Number(store.exec('SELECT COUNT(*) n FROM creator_market_items WHERE author_id=?',s.account_id)[0].n)>=MAX_PER_AUTHOR)deny(409,'MARKET_CAPACITY','内测资源额度已满，请联系创始人');
    if(mediaBytes&&Number(store.exec('SELECT COALESCE(SUM(media_bytes),0) n FROM creator_market_items')[0].n)+mediaBytes>MEDIA.MAX_DB_BYTES)deny(409,'MARKET_MEDIA_CAPACITY','内测共享图像总额度已满');
    const id=randomToken(18);const date=now();
    store.exec("INSERT INTO creator_market_items(id,author_id,author_label,category,title,description,payload,status,created_at,updated_at,license_version,media_bytes) VALUES(?,?,?,?,?,?,?,'pending',?,?,?,?)",id,s.account_id,v.authorLabel,v.category,v.title,v.description,payload,date,date,v.rightsVersion,mediaBytes);
    return ok({item:metadata(s,row(id))});
   });
  }
  const match=/^\/items\/([A-Za-z0-9_-]{16,64})(?:\/(favorite|report|review|withdraw|install|cover))?$/.exec(route);
  if(!match||!ID.test(match[1]))deny(404,'MARKET_NOT_FOUND','资源不存在');
  const id=match[1],action=match[2]||'';
  if(action==='cover'&&method==='GET'){
   const item=store.exec('SELECT id,author_id,status,media_bytes FROM creator_market_items WHERE id=?',id)[0];published(s,item);
   if(!mediaEnabled||!Number(item.media_bytes))deny(404,'MARKET_NOT_FOUND','没有公开的PNG封面');
   const a=store.exec("SELECT json_extract(value,'$.base64') AS encoded,json_extract(value,'$.size') AS size FROM creator_market_items,json_each(payload,'$.assets') WHERE creator_market_items.id=? AND json_extract(value,'$.mime')='image/png' LIMIT 1",id)[0];
   if(!a||a.size<=0||a.size>MEDIA.MAX_IMAGE_BYTES||typeof a.encoded!=='string'||a.encoded.length!==4*Math.ceil(a.size/3))deny(404,'MARKET_NOT_FOUND','封面不存在');
   return new Response(Uint8Array.from(atob(a.encoded),c=>c.charCodeAt(0)),{headers:{'content-type':'image/png','cache-control':'no-store','x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin'}});
  }
  if(!action&&method==='GET'){
   const item=row(id);if(!readable(s,item))deny(404,'MARKET_NOT_FOUND','资源不存在或尚未公开');
   return ok({item:metadata(s,item),payload:JSON.parse(item.payload),canInstall:item.status==='published'&&authorAllowed(item.author_id)});
  }
  if(action==='install'&&method==='GET'){
   const item=row(id);published(s,item);return ok({item:metadata(s,item),payload:JSON.parse(item.payload)});
  }
  if(method!=='POST')deny(405,'MARKET_METHOD','资源操作方式无效');
  const b=await readBody(request,4096);
  await recheck();
  return store.transaction(()=>{
   active();requireMember(s);const item=row(id);if(!mediaAccess(item))deny(404,'MARKET_NOT_FOUND','资源不存在');
   if(action==='favorite'){
    ensureFields(b,['saved']);if(typeof b.saved!=='boolean')deny(400,'MARKET_INVALID','收藏参数无效');published(s,item);
    if(b.saved)store.exec('INSERT OR IGNORE INTO creator_market_favorites(account_id,item_id,created_at) VALUES(?,?,?)',s.account_id,id,now());
    else store.exec('DELETE FROM creator_market_favorites WHERE account_id=? AND item_id=?',s.account_id,id);
    return ok({saved:b.saved});
   }
   if(action==='report'){
    ensureFields(b,['reason']);if(!['rights','privacy','unsafe','misleading'].includes(b.reason))deny(400,'MARKET_INVALID','举报类型无效');published(s,item);
    if(item.author_id===s.account_id)deny(400,'MARKET_INVALID','作者可直接撤回自己的资源');
    store.exec('INSERT INTO creator_market_reports(account_id,item_id,reason,created_at) VALUES(?,?,?,?) ON CONFLICT(account_id,item_id) DO NOTHING',s.account_id,id,b.reason,now());
    return ok({reported:true});
   }
   if(action==='withdraw'){
    ensureFields(b,[]);if(item.author_id!==s.account_id)deny(403,'MARKET_OWNER_ONLY','只有作者可以撤回作品');
    if(!['pending','published'].includes(item.status))deny(409,'MARKET_STATE_CHANGED','资源已处理');
    store.exec("UPDATE creator_market_items SET status='withdrawn',updated_at=? WHERE id=?",now(),id);return ok({status:'withdrawn'});
   }
   if(action==='review'){
    requireFounder(s);ensureFields(b,['decision','reason']);
    const decision=b.decision, reason=text(b.reason,180);
    if(decision==='approve'&&item.status==='pending'&&(member(item.author_id)||item.author_id===s.account_id)){store.exec("UPDATE creator_market_items SET status='published',reviewed_by=?,review_reason=?,reviewed_at=?,updated_at=? WHERE id=?",s.account_id,reason,now(),now(),id);return ok({status:'published'});}
    if(decision==='reject'&&item.status==='pending'){store.exec("UPDATE creator_market_items SET status='rejected',reviewed_by=?,review_reason=?,reviewed_at=?,updated_at=? WHERE id=?",s.account_id,reason,now(),now(),id);return ok({status:'rejected'});}
    if(decision==='remove'&&item.status==='published'){store.exec("UPDATE creator_market_items SET status='removed',reviewed_by=?,review_reason=?,reviewed_at=?,updated_at=? WHERE id=?",s.account_id,reason,now(),now(),id);store.exec('UPDATE creator_market_reports SET resolved_at=? WHERE item_id=? AND resolved_at IS NULL',now(),id);return ok({status:'removed'});}
    if(decision==='dismiss'&&item.status==='published'){store.exec('UPDATE creator_market_reports SET resolved_at=? WHERE item_id=? AND resolved_at IS NULL',now(),id);return ok({status:'published'});}
    deny(409,'MARKET_STATE_CHANGED','当前状态不允许此审核操作');
   }
   deny(404,'MARKET_NOT_FOUND','资源操作不存在');
  });
 }
 };
}
