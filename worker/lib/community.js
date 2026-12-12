import { ApiError, fail, ok, readJsonBody } from './http.js';
import { randomToken, sha256Hex } from './crypto.js';

const TOPICS = new Set(['日常','讨论','资源','求助','作品']);
const ID = /^[A-Za-z0-9_-]{16,64}$/;

export function createCommunity({store,accountAuth,env={},now=()=>Date.now()}) {
 const sql=(query,...params)=>store.exec(query,...params);
 const transaction=fn=>store.transaction(fn);
 async function signedIn(request) {
  const account=await accountAuth.getAuthenticatedAccount(request);
  if(!account) throw new ApiError(401,'LOGIN_REQUIRED','请先登录 MAO 账号');
  if(account.status!=='active') throw new ApiError(403,'ACCOUNT_DISABLED','账号当前不可用');
  return account;
 }
 async function joined(request) {
  const account=await signedIn(request);
  const row=sql("SELECT status FROM community_members WHERE account_id=?",account.account_id)[0];
  if(!row||row.status!=='active') throw new ApiError(403,'COMMUNITY_INVITE_REQUIRED','请先使用真人社区邀请码加入');
  return account;
 }
 function id(){return 'cm_'+randomToken(12);}
 async function redeem(request) {
  const account=await signedIn(request), body=await readJsonBody(request,2048);
  const code=String(body.code||'').trim();
  if(!/^[A-Za-z0-9_-]{32,128}$/.test(code)) throw new ApiError(403,'COMMUNITY_INVITE_INVALID','邀请码无效或已失效');
  const timestamp=now(), attempt=sql('SELECT * FROM community_invite_attempts WHERE account_id=?',account.account_id)[0];
  if(attempt && timestamp-Number(attempt.window_started_at)<3600000 && Number(attempt.attempt_count)>=8)
   throw new ApiError(429,'COMMUNITY_INVITE_RATE_LIMITED','尝试次数过多，请稍后再试');
  sql("INSERT INTO community_invite_attempts(account_id,window_started_at,attempt_count) VALUES(?,?,1) ON CONFLICT(account_id) DO UPDATE SET window_started_at=CASE WHEN excluded.window_started_at-community_invite_attempts.window_started_at>=3600000 THEN excluded.window_started_at ELSE community_invite_attempts.window_started_at END,attempt_count=CASE WHEN excluded.window_started_at-community_invite_attempts.window_started_at>=3600000 THEN 1 ELSE community_invite_attempts.attempt_count+1 END",account.account_id,timestamp);
  const hash=await sha256Hex(code);
  const accepted=transaction(()=>{
   const existing=sql('SELECT status FROM community_members WHERE account_id=?',account.account_id)[0];
   if(existing){if(existing.status==='active')return true;throw new ApiError(403,'COMMUNITY_MEMBERSHIP_RESTRICTED','社区成员资格已受限，请联系管理员');}
   const invite=sql("SELECT id FROM community_invites WHERE token_hash=? AND revoked_at IS NULL AND expires_at>? AND used_count<max_uses",hash,timestamp)[0];
   if(!invite)return false;
   const updated=sql("UPDATE community_invites SET used_count=used_count+1 WHERE id=? AND revoked_at IS NULL AND expires_at>? AND used_count<max_uses RETURNING id",invite.id,timestamp)[0];
   if(!updated)return false;
   sql("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?) ON CONFLICT(account_id) DO NOTHING",account.account_id,timestamp);
   return true;
  });
  if(!accepted) throw new ApiError(403,'COMMUNITY_INVITE_INVALID','邀请码无效、已使用或已失效');
  return ok({joined:true});
 }
 async function createInvite(request) {
  const actor=await accountAuth.requireActiveAdmin(request), body=await readJsonBody(request,2048);
  const maxUses=Number(body.maxUses||1), expiresInDays=Number(body.expiresInDays||7);
  if(!Number.isInteger(maxUses)||maxUses<1||maxUses>20||!Number.isInteger(expiresInDays)||expiresInDays<1||expiresInDays>90)
   throw new ApiError(400,'INVALID_INVITE_OPTIONS','邀请码使用次数或有效期无效');
  const code=randomToken(32), hash=await sha256Hex(code), timestamp=now(), inviteId=id();
  sql('INSERT INTO community_invites(id,token_hash,created_by_account_id,max_uses,expires_at,created_at) VALUES(?,?,?,?,?,?)',inviteId,hash,actor.account_id,maxUses,timestamp+expiresInDays*86400000,timestamp);
  sql('INSERT INTO community_audit(id,actor_account_id,action,target_id,created_at) VALUES(?,?,?,?,?)',id(),actor.account_id,'invite_create',inviteId,timestamp);
  return ok({invite:{code,id:inviteId,maxUses,expiresAt:timestamp+expiresInDays*86400000}});
 }
 function audit(actor,action,targetId,timestamp){sql('INSERT INTO community_audit(id,actor_account_id,action,target_id,created_at) VALUES(?,?,?,?,?)',id(),actor.account_id,action,targetId,timestamp);}
 async function revokeRealtime(conversationId,accountId=''){
  const namespace=env.COMMUNITY_REALTIME;if(!namespace||typeof namespace.idFromName!=='function'||typeof namespace.get!=='function')return;
  try{const stub=namespace.get(namespace.idFromName(conversationId));await stub.fetch(new Request('https://community-realtime/revoke',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({accountId})}));}
  catch(error){console.warn('[community-realtime] revoke deferred',error?.message||String(error));}
 }

 function targetExists(type,targetId){
  if(type==='post')return Boolean(sql("SELECT id FROM community_posts WHERE id=? AND status<>'deleted'",targetId)[0]);
  if(type==='comment')return Boolean(sql("SELECT id FROM community_comments WHERE id=? AND status<>'deleted'",targetId)[0]);
  if(type==='member')return Boolean(sql("SELECT account_id FROM community_members WHERE account_id=?",targetId)[0]);
  if(type==='message')return Boolean(sql("SELECT id FROM community_messages WHERE id=? AND status='published'",targetId)[0]);
  return false;
 }
 async function relationship(request,match,method,kind){
  const actor=await joined(request),other=match[1];
  if(other===actor.account_id)throw new ApiError(400,'INVALID_RELATIONSHIP','不能对自己执行此操作');
  if(!sql("SELECT account_id FROM community_members WHERE account_id=? AND status='active'",other)[0])throw new ApiError(404,'MEMBER_NOT_FOUND','社区成员不存在');
  if(kind==='follow'&&method==='POST'&&sql('SELECT 1 FROM community_blocks WHERE (blocker_account_id=? AND blocked_account_id=?) OR (blocker_account_id=? AND blocked_account_id=?) LIMIT 1',actor.account_id,other,other,actor.account_id)[0])throw new ApiError(403,'RELATIONSHIP_BLOCKED','屏蔽关系下不能关注');
  const table=kind==='follow'?'community_follows':'community_blocks',left=kind==='follow'?'follower_account_id':'blocker_account_id',right=kind==='follow'?'followed_account_id':'blocked_account_id';
  if(method==='POST'){sql('INSERT OR IGNORE INTO '+table+'('+left+','+right+',created_at) VALUES(?,?,?)',actor.account_id,other,now());if(kind==='block'){sql('DELETE FROM community_follows WHERE (follower_account_id=? AND followed_account_id=?) OR (follower_account_id=? AND followed_account_id=?)',actor.account_id,other,other,actor.account_id);const conversation=sql('SELECT id FROM community_conversations WHERE pair_key=?',pairKey(actor.account_id,other))[0];if(conversation)await revokeRealtime(conversation.id);}}
  else sql('DELETE FROM '+table+' WHERE '+left+'=? AND '+right+'=?',actor.account_id,other);
  return ok({active:method==='POST'});
 }
 function visiblePost(postId,accountId){
  return sql("SELECT p.id FROM community_posts p WHERE p.id=? AND p.status='published' AND NOT EXISTS(SELECT 1 FROM community_blocks b WHERE (b.blocker_account_id=? AND b.blocked_account_id=p.author_account_id) OR (b.blocker_account_id=p.author_account_id AND b.blocked_account_id=?))",postId,accountId,accountId)[0];
 }
 async function react(request,match,method,kind){
  const actor=await joined(request),postId=match[1];
  if(!visiblePost(postId,actor.account_id))throw new ApiError(404,'POST_NOT_FOUND','帖子不存在或不可见');
  const table=kind==='like'?'community_post_likes':'community_bookmarks';
  if(method==='POST')sql('INSERT OR IGNORE INTO '+table+'(post_id,account_id,created_at) VALUES(?,?,?)',postId,actor.account_id,now());
  else sql('DELETE FROM '+table+' WHERE post_id=? AND account_id=?',postId,actor.account_id);
  return ok({active:method==='POST'});
 }
 async function report(request,match){
  const actor=await joined(request),body=await readJsonBody(request,4096),type=match[1],targetId=match[2],reason=String(body.reason||'').trim(),details=String(body.details||'').trim();
  if(!['spam','harassment','impersonation','unsafe','privacy','other'].includes(reason)||details.length>1000)throw new ApiError(400,'INVALID_REPORT','举报原因无效或补充说明过长');
  if(type==='message'&&!sql("SELECT m.id FROM community_messages m JOIN community_conversations c ON c.id=m.conversation_id WHERE m.id=? AND (c.participant_a=? OR c.participant_b=?)",targetId,actor.account_id,actor.account_id)[0])throw new ApiError(404,'REPORT_TARGET_NOT_FOUND','举报对象不存在');
  if(!targetExists(type,targetId))throw new ApiError(404,'REPORT_TARGET_NOT_FOUND','举报对象不存在');
  const reportId=id(),timestamp=now();
  try{sql('INSERT INTO community_reports(id,reporter_account_id,target_type,target_id,reason,details,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',reportId,actor.account_id,type,targetId,reason,details,timestamp,timestamp);}catch(error){if(String(error?.message||'').includes('UNIQUE'))throw new ApiError(409,'REPORT_ALREADY_EXISTS','你已举报过此内容');throw error;}
  return ok({report:{id:reportId,status:'open'}});
 }
 async function moderate(request,match){
  const actor=await accountAuth.requireActiveAdmin(request),body=await readJsonBody(request,4096),kind=match[1],targetId=match[2],timestamp=now();
  if(kind==='posts'){
   const status=body.status==null?null:String(body.status),pinned=body.pinned,featured=body.featured;
   if(status!==null&&!['published','hidden','deleted'].includes(status))throw new ApiError(400,'INVALID_MODERATION_STATUS','帖子状态无效');
   if((pinned!==undefined&&typeof pinned!=='boolean')||(featured!==undefined&&typeof featured!=='boolean'))throw new ApiError(400,'INVALID_MODERATION_FLAG','管理标记必须是布尔值');
   const post=sql('SELECT id FROM community_posts WHERE id=?',targetId)[0];if(!post)throw new ApiError(404,'POST_NOT_FOUND','帖子不存在');
   sql('UPDATE community_posts SET status=COALESCE(?,status),pinned=COALESCE(?,pinned),featured=COALESCE(?,featured),updated_at=? WHERE id=?',status,pinned===undefined?null:Number(pinned),featured===undefined?null:Number(featured),timestamp,targetId);
  }else if(kind==='members'){
   const status=String(body.status||'');if(!['active','suspended','removed'].includes(status))throw new ApiError(400,'INVALID_MEMBER_STATUS','成员状态无效');
   if(targetId===actor.account_id)throw new ApiError(400,'CANNOT_MODERATE_SELF','不能处置当前管理员账号');
   const member=sql('SELECT account_id FROM community_members WHERE account_id=?',targetId)[0];if(!member)throw new ApiError(404,'MEMBER_NOT_FOUND','社区成员不存在');
   sql('UPDATE community_members SET status=? WHERE account_id=?',status,targetId);if(status!=='active'){const conversations=sql('SELECT id FROM community_conversations WHERE participant_a=? OR participant_b=? LIMIT 100',targetId,targetId);for(const conversation of conversations)await revokeRealtime(conversation.id,targetId);}
  }else if(kind==='reports'){
   const status=String(body.status||''),resolution=String(body.resolution||'').trim();if(!['reviewing','resolved','rejected'].includes(status)||resolution.length>1000)throw new ApiError(400,'INVALID_REPORT_STATUS','举报处理状态或说明无效');
   const item=sql('SELECT id FROM community_reports WHERE id=?',targetId)[0];if(!item)throw new ApiError(404,'REPORT_NOT_FOUND','举报记录不存在');
   sql('UPDATE community_reports SET status=?,resolution=?,updated_at=? WHERE id=?',status,resolution,timestamp,targetId);
  }else return null;
  audit(actor,'moderate_'+kind,targetId,timestamp);return ok({updated:true});
 }
 async function listModerationPosts(request){
  await accountAuth.requireActiveAdmin(request);
  const url=new URL(request.url),status=String(url.searchParams.get('status')||'published');
  if(!['published','hidden','deleted','all'].includes(status))throw new ApiError(400,'INVALID_MODERATION_STATUS','帖子筛选状态无效');
  const rows=sql("SELECT p.id,p.title,p.body,p.topic,p.status,p.pinned,p.featured,p.created_at,a.username AS author,(SELECT COUNT(*) FROM community_comments c WHERE c.post_id=p.id AND c.status='published') AS comment_count FROM community_posts p JOIN mao_accounts a ON a.id=p.author_account_id WHERE (?='all' OR p.status=?) ORDER BY p.pinned DESC,p.featured DESC,p.created_at DESC LIMIT 100",status,status);
  return ok({posts:rows.map(row=>({...row,pinned:Boolean(row.pinned),featured:Boolean(row.featured),createdAt:Number(row.created_at),commentCount:Number(row.comment_count)}))});
 }
 async function listModerationMembers(request){
  await accountAuth.requireActiveAdmin(request);
  const url=new URL(request.url),status=String(url.searchParams.get('status')||'active');
  if(!['active','suspended','removed','all'].includes(status))throw new ApiError(400,'INVALID_MEMBER_STATUS','成员筛选状态无效');
  const rows=sql("SELECT m.account_id,a.username,m.status,m.joined_at,(SELECT COUNT(*) FROM community_posts p WHERE p.author_account_id=m.account_id) AS post_count FROM community_members m JOIN mao_accounts a ON a.id=m.account_id WHERE (?='all' OR m.status=?) ORDER BY m.joined_at DESC LIMIT 100",status,status);
  return ok({members:rows.map(row=>({...row,joinedAt:Number(row.joined_at),postCount:Number(row.post_count)}))});
 }
 async function listReports(request){
  await accountAuth.requireActiveAdmin(request);const url=new URL(request.url),status=String(url.searchParams.get('status')||'open');
  if(!['open','reviewing','resolved','rejected','all'].includes(status))throw new ApiError(400,'INVALID_REPORT_STATUS','举报筛选状态无效');
  const rows=sql("SELECT id,reporter_account_id,target_type,target_id,reason,details,status,resolution,created_at,updated_at FROM community_reports WHERE (?='all' OR status=?) ORDER BY created_at DESC LIMIT 100",status,status);
  return ok({reports:rows.map(row=>({...row,createdAt:Number(row.created_at),updatedAt:Number(row.updated_at)}))});
 }
 function pairKey(one,two){return [one,two].sort().join(':');}
 function conversationFor(accountId,conversationId){
  const row=sql('SELECT * FROM community_conversations WHERE id=? AND (participant_a=? OR participant_b=?)',conversationId,accountId,accountId)[0];
  if(!row)throw new ApiError(404,'CONVERSATION_NOT_FOUND','会话不存在');
  if(row.status!=='active')throw new ApiError(403,'CONVERSATION_UNAVAILABLE','会话当前不可用');
  const other=row.participant_a===accountId?row.participant_b:row.participant_a;
  const otherMember=sql("SELECT m.status,a.status AS account_status FROM community_members m JOIN mao_accounts a ON a.id=m.account_id WHERE m.account_id=?",other)[0];
  if(!otherMember||otherMember.status!=='active'||otherMember.account_status!=='active')throw new ApiError(403,'CONVERSATION_MEMBER_INACTIVE','对方社区成员身份当前不可用');
  if(sql('SELECT 1 FROM community_blocks WHERE (blocker_account_id=? AND blocked_account_id=?) OR (blocker_account_id=? AND blocked_account_id=?) LIMIT 1',accountId,other,other,accountId)[0])throw new ApiError(403,'CONVERSATION_BLOCKED','双方屏蔽关系使会话不可用');
  return {row,other};
 }
 async function openConversation(request){
  const actor=await joined(request),body=await readJsonBody(request,2048),other=String(body.accountId||'');
  if(!other||other===actor.account_id)throw new ApiError(400,'INVALID_CONVERSATION_MEMBER','会话成员无效');
  if(!sql("SELECT account_id FROM community_members WHERE account_id=? AND status='active'",other)[0])throw new ApiError(404,'MEMBER_NOT_FOUND','社区成员不存在');
  if(sql('SELECT 1 FROM community_blocks WHERE (blocker_account_id=? AND blocked_account_id=?) OR (blocker_account_id=? AND blocked_account_id=?) LIMIT 1',actor.account_id,other,other,actor.account_id)[0])throw new ApiError(403,'CONVERSATION_BLOCKED','双方屏蔽关系使会话不可用');
  const mutual=sql('SELECT 1 FROM community_follows WHERE follower_account_id=? AND followed_account_id=?',actor.account_id,other)[0]&&sql('SELECT 1 FROM community_follows WHERE follower_account_id=? AND followed_account_id=?',other,actor.account_id)[0];
  if(!mutual)throw new ApiError(403,'MUTUAL_FOLLOW_REQUIRED','双方互相关注后才能发起私信');
  const timestamp=now(),key=pairKey(actor.account_id,other);let conversation=sql('SELECT id FROM community_conversations WHERE pair_key=?',key)[0];
  if(!conversation){const conversationId=id();transaction(()=>{sql("INSERT OR IGNORE INTO community_conversations(id,pair_key,participant_a,participant_b,created_at,updated_at) VALUES(?,?,?,?,?,?)",conversationId,key,[actor.account_id,other].sort()[0],[actor.account_id,other].sort()[1],timestamp,timestamp);sql('INSERT OR IGNORE INTO community_conversation_reads(conversation_id,account_id,last_read_at) VALUES(?,?,0)',conversationId,actor.account_id);sql('INSERT OR IGNORE INTO community_conversation_reads(conversation_id,account_id,last_read_at) VALUES(?,?,0)',conversationId,other);});conversation=sql('SELECT id FROM community_conversations WHERE pair_key=?',key)[0];}
  return ok({conversation:{id:conversation.id,accountId:other}});
 }
 async function listConversations(request){
  const actor=await joined(request);
  const rows=sql("SELECT c.id,c.updated_at,c.last_message_at,CASE WHEN c.participant_a=? THEN c.participant_b ELSE c.participant_a END AS other_id,a.username AS other_username,(SELECT m.body FROM community_messages m WHERE m.conversation_id=c.id AND m.status='published' ORDER BY m.created_at DESC,m.id DESC LIMIT 1) AS last_message,(SELECT COUNT(*) FROM community_messages m WHERE m.conversation_id=c.id AND m.status='published' AND m.sender_account_id<>? AND m.created_at>COALESCE(r.last_read_at,0)) AS unread_count FROM community_conversations c JOIN mao_accounts a ON a.id=CASE WHEN c.participant_a=? THEN c.participant_b ELSE c.participant_a END LEFT JOIN community_conversation_reads r ON r.conversation_id=c.id AND r.account_id=? WHERE (c.participant_a=? OR c.participant_b=?) AND c.status='active' AND NOT EXISTS(SELECT 1 FROM community_blocks b WHERE (b.blocker_account_id=? AND b.blocked_account_id=CASE WHEN c.participant_a=? THEN c.participant_b ELSE c.participant_a END) OR (b.blocker_account_id=CASE WHEN c.participant_a=? THEN c.participant_b ELSE c.participant_a END AND b.blocked_account_id=?)) ORDER BY COALESCE(c.last_message_at,c.created_at) DESC LIMIT 100",actor.account_id,actor.account_id,actor.account_id,actor.account_id,actor.account_id,actor.account_id,actor.account_id,actor.account_id,actor.account_id,actor.account_id);
  return ok({conversations:rows.map(row=>({...row,updatedAt:Number(row.updated_at),lastMessageAt:row.last_message_at==null?null:Number(row.last_message_at),unreadCount:Number(row.unread_count)}))});
 }
 async function conversationMessages(request,match,method){
  const actor=await joined(request),conversationId=match[1],access=conversationFor(actor.account_id,conversationId);
  if(method==='GET'){const url=new URL(request.url),rawLimit=Number(url.searchParams.get('limit')||30),limit=Math.min(100,Math.max(1,rawLimit)),before=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER);if(!Number.isSafeInteger(before)||before<0)throw new ApiError(400,'INVALID_MESSAGE_CURSOR','消息游标无效');const rows=sql("SELECT id,sender_account_id,body,status,created_at FROM community_messages WHERE conversation_id=? AND status='published' AND created_at<? ORDER BY created_at DESC,id DESC LIMIT ?",conversationId,before,limit);return ok({messages:rows.reverse().map(row=>({...row,createdAt:Number(row.created_at),mine:row.sender_account_id===actor.account_id}))});}
  const body=await readJsonBody(request,8192),content=String(body.body||'').trim();if(!content||content.length>2000)throw new ApiError(400,'INVALID_MESSAGE','私信不能为空且不能超过 2000 字');
  const timestamp=now(),allowed=transaction(()=>{sql('INSERT INTO community_message_rate_limits(account_id,window_started_at,message_count) VALUES(?,?,1) ON CONFLICT(account_id) DO UPDATE SET window_started_at=CASE WHEN excluded.window_started_at-community_message_rate_limits.window_started_at>=60000 THEN excluded.window_started_at ELSE community_message_rate_limits.window_started_at END,message_count=CASE WHEN excluded.window_started_at-community_message_rate_limits.window_started_at>=60000 THEN 1 ELSE community_message_rate_limits.message_count+1 END',actor.account_id,timestamp);const count=sql('SELECT message_count FROM community_message_rate_limits WHERE account_id=?',actor.account_id)[0];return Number(count.message_count)<=30;});
  if(!allowed)throw new ApiError(429,'MESSAGE_RATE_LIMITED','发送过于频繁，请稍后再试');
  const messageId=id();sql("INSERT INTO community_messages(id,conversation_id,sender_account_id,body,created_at) VALUES(?,?,?,?,?)",messageId,conversationId,actor.account_id,content,timestamp);sql('UPDATE community_conversations SET updated_at=?,last_message_at=? WHERE id=?',timestamp,timestamp,conversationId);
  const message={id:messageId,body:content,createdAt:timestamp,senderAccountId:actor.account_id};
  try{const namespace=env.COMMUNITY_REALTIME;if(namespace){const stub=namespace.get(namespace.idFromName(conversationId));await stub.fetch(new Request('https://community-realtime/broadcast',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'message',conversationId,message})}));}}catch(error){console.warn('[community-realtime] broadcast deferred',error?.message||String(error));}
  return ok({message:{...message,mine:true}});
 }
 async function connectConversation(request,match){
  const actor=await joined(request),conversationId=match[1];
  conversationFor(actor.account_id,conversationId);
  const requestOrigin=request.headers.get('origin');
  if(!requestOrigin||requestOrigin!==new URL(request.url).origin)throw new ApiError(403,'WEBSOCKET_ORIGIN_DENIED','实时连接来源无效');
  if(request.headers.get('Upgrade')!=='websocket')throw new ApiError(426,'WEBSOCKET_REQUIRED','需要使用 WebSocket 建立实时连接');
  const namespace=env.COMMUNITY_REALTIME;
  if(!namespace||typeof namespace.idFromName!=='function'||typeof namespace.get!=='function')throw new ApiError(503,'COMMUNITY_REALTIME_NOT_CONFIGURED','社区实时消息服务尚未绑定');
  const stub=namespace.get(namespace.idFromName(conversationId));
  const target=new URL(request.url);target.pathname='/connect';target.search='';target.searchParams.set('accountId',actor.account_id);
  return stub.fetch(new Request(target.toString(),request));
 }
 async function markConversationRead(request,match){
  const actor=await joined(request),conversationId=match[1];conversationFor(actor.account_id,conversationId);const timestamp=now();sql('UPDATE community_conversation_reads SET last_read_at=? WHERE conversation_id=? AND account_id=?',timestamp,conversationId,actor.account_id);return ok({readAt:timestamp});
 }
 const MAX_MEDIA_BYTES=5*1024*1024;
 function imageType(bytes){
  if(bytes.length>=8&&bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10)return 'image/png';
  if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
  if(bytes.length>=6&&String.fromCharCode(...bytes.slice(0,6)).match(/^GIF8[79]a$/))return 'image/gif';
  if(bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'image/webp';
  return '';
 }
 async function uploadMedia(request){
  const actor=await joined(request),bucket=env.COMMUNITY_MEDIA;if(!bucket||typeof bucket.put!=='function')throw new ApiError(503,'COMMUNITY_MEDIA_NOT_CONFIGURED','社区图片存储尚未启用');
  let form;try{form=await request.formData();}catch{throw new ApiError(400,'INVALID_MEDIA_FORM','上传表单格式无效');}
  const file=form.get('file');if(!file||typeof file.arrayBuffer!=='function')throw new ApiError(400,'MEDIA_FILE_REQUIRED','请选择图片文件');
  if(file.size<1||file.size>MAX_MEDIA_BYTES)throw new ApiError(413,'MEDIA_SIZE_LIMIT','图片大小不能超过 5 MB');
  const bytes=new Uint8Array(await file.arrayBuffer()),detected=imageType(bytes);if(!detected||detected!==String(file.type||'').toLowerCase())throw new ApiError(415,'MEDIA_TYPE_INVALID','仅支持真实的 JPEG、PNG、GIF、WebP 图片');
  const mediaId=id(),objectKey='community/'+actor.account_id+'/'+mediaId,timestamp=now();
  await bucket.put(objectKey,bytes,{httpMetadata:{contentType:detected,cacheControl:'private, no-store'},customMetadata:{mediaId,ownerAccountId:actor.account_id}});
  try{sql('INSERT INTO community_media(id,owner_account_id,object_key,content_type,byte_size,created_at) VALUES(?,?,?,?,?,?)',mediaId,actor.account_id,objectKey,detected,bytes.length,timestamp);}catch(error){await bucket.delete(objectKey);throw error;}
  return ok({media:{id:mediaId,contentType:detected,byteSize:bytes.length}});
 }
 async function getMedia(request,match){
  const actor=await joined(request),mediaId=match[1],row=sql("SELECT * FROM community_media WHERE id=? AND status='active'",mediaId)[0];if(!row)throw new ApiError(404,'MEDIA_NOT_FOUND','图片不存在');
  const shared=sql("SELECT 1 FROM community_post_media pm JOIN community_posts p ON p.id=pm.post_id WHERE pm.media_id=? AND p.status='published' AND NOT EXISTS(SELECT 1 FROM community_blocks b WHERE (b.blocker_account_id=? AND b.blocked_account_id=p.author_account_id) OR (b.blocker_account_id=p.author_account_id AND b.blocked_account_id=?)) LIMIT 1",mediaId,actor.account_id,actor.account_id)[0];
  if(row.owner_account_id!==actor.account_id&&!shared)throw new ApiError(403,'MEDIA_ACCESS_DENIED','无权查看此图片');
  const bucket=env.COMMUNITY_MEDIA;if(!bucket||typeof bucket.get!=='function')throw new ApiError(503,'COMMUNITY_MEDIA_NOT_CONFIGURED','社区图片存储尚未启用');
  const object=await bucket.get(row.object_key);if(!object)throw new ApiError(404,'MEDIA_OBJECT_MISSING','图片文件不存在');
  return new Response(object.body,{status:200,headers:{'content-type':row.content_type,'content-length':String(row.byte_size),'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
 }
 async function deleteMedia(request,match){
  const actor=await joined(request),mediaId=match[1],row=sql("SELECT * FROM community_media WHERE id=? AND status='active'",mediaId)[0];if(!row)throw new ApiError(404,'MEDIA_NOT_FOUND','图片不存在');
  if(row.owner_account_id!==actor.account_id)throw new ApiError(403,'MEDIA_ACCESS_DENIED','只能删除自己上传的图片');
  if(sql('SELECT 1 FROM community_post_media WHERE media_id=? LIMIT 1',mediaId)[0])throw new ApiError(409,'MEDIA_IN_USE','图片已用于帖子，不能直接删除');
  const bucket=env.COMMUNITY_MEDIA;if(!bucket||typeof bucket.delete!=='function')throw new ApiError(503,'COMMUNITY_MEDIA_NOT_CONFIGURED','社区图片存储尚未启用');
  await bucket.delete(row.object_key);sql("UPDATE community_media SET status='deleted',deleted_at=? WHERE id=?",now(),mediaId);return ok({deleted:true});
 }
 const MAX_COMMUNITY_FILE_BYTES=10*1024*1024;
 const FILE_TYPES={
  '.pdf':{type:'application/pdf',magic:bytes=>bytes.length>=5&&String.fromCharCode(...bytes.slice(0,5))==='%PDF-'},
  '.txt':{type:'text/plain',text:true},
  '.md':{type:'text/markdown',text:true,declared:['text/markdown','text/plain']},
  '.csv':{type:'text/csv',text:true,declared:['text/csv','text/plain','application/vnd.ms-excel']},
  '.rtf':{type:'application/rtf',magic:bytes=>bytes.length>=5&&String.fromCharCode(...bytes.slice(0,5))==='{\\rtf'},
  '.docx':{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',zip:true},
  '.xlsx':{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',zip:true},
  '.pptx':{type:'application/vnd.openxmlformats-officedocument.presentationml.presentation',zip:true}
 };
 function fileDescriptor(file,bytes){
  const raw=String(file.name||'').replace(/\\/g,'/').split('/').pop().replace(/[\u0000-\u001f\u007f]/g,'').trim();
  if(!raw||raw.length>120)throw new ApiError(400,'INVALID_FILE_NAME','文件名无效或过长');
  const dot=raw.lastIndexOf('.'),ext=dot>=0?raw.slice(dot).toLowerCase():'',spec=FILE_TYPES[ext];
  if(!spec)throw new ApiError(415,'FILE_TYPE_NOT_ALLOWED','仅支持 PDF、TXT、MD、CSV、RTF、DOCX、XLSX、PPTX 文件');
  const declared=String(file.type||'').toLowerCase();
  if(declared&&declared!=='application/octet-stream'&&declared!==spec.type&&!(spec.declared||[]).includes(declared))
   throw new ApiError(415,'FILE_TYPE_MISMATCH','文件扩展名与文件类型不匹配');
  if(spec.magic&&!spec.magic(bytes))throw new ApiError(415,'FILE_SIGNATURE_INVALID','文件内容校验未通过');
  if(spec.zip&&!(bytes.length>=4&&bytes[0]===0x50&&bytes[1]===0x4b&&bytes[2]===0x03&&bytes[3]===0x04))
   throw new ApiError(415,'FILE_SIGNATURE_INVALID','Office 文件内容校验未通过');
  if(spec.text){try{const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);if(text.includes('\u0000'))throw new Error('binary');}catch{throw new ApiError(415,'FILE_TEXT_INVALID','文本文件必须是有效的 UTF-8 文本');}}
  return {name:raw,type:spec.type};
 }
 async function uploadCommunityFile(request){
  const actor=await joined(request),bucket=env.COMMUNITY_MEDIA;
  if(!bucket||typeof bucket.put!=='function')throw new ApiError(503,'COMMUNITY_FILE_STORAGE_NOT_CONFIGURED','社区文件存储尚未启用');
  let form;try{form=await request.formData();}catch{throw new ApiError(400,'INVALID_FILE_FORM','上传表单格式无效');}
  const file=form.get('file');if(!file||typeof file.arrayBuffer!=='function')throw new ApiError(400,'COMMUNITY_FILE_REQUIRED','请选择文件');
  if(file.size<1||file.size>MAX_COMMUNITY_FILE_BYTES)throw new ApiError(413,'COMMUNITY_FILE_SIZE_LIMIT','单个文件不能超过 10 MB');
  const bytes=new Uint8Array(await file.arrayBuffer()),descriptor=fileDescriptor(file,bytes);
  const usage=sql("SELECT COUNT(*) AS file_count,COALESCE(SUM(byte_size),0) AS total_bytes FROM community_files WHERE owner_account_id=? AND status='active'",actor.account_id)[0];
  if(Number(usage.file_count)>=100)throw new ApiError(429,'COMMUNITY_FILE_COUNT_LIMIT','个人资源库最多保存 100 个文件');
  if(Number(usage.total_bytes)+bytes.length>100*1024*1024)throw new ApiError(413,'COMMUNITY_FILE_QUOTA_EXCEEDED','个人资源库总容量不能超过 100 MB');
  const fileId=id(),objectKey='community-files/'+actor.account_id+'/'+fileId,timestamp=now();
  await bucket.put(objectKey,bytes,{httpMetadata:{contentType:'application/octet-stream',cacheControl:'private, no-store'},customMetadata:{fileId,ownerAccountId:actor.account_id,fileName:descriptor.name}});
  try{sql('INSERT INTO community_files(id,owner_account_id,object_key,file_name,content_type,byte_size,created_at) VALUES(?,?,?,?,?,?,?)',fileId,actor.account_id,objectKey,descriptor.name,descriptor.type,bytes.length,timestamp);}
  catch(error){await bucket.delete(objectKey);throw error;}
  return ok({file:{id:fileId,name:descriptor.name,contentType:descriptor.type,byteSize:bytes.length,createdAt:timestamp}});
 }
 async function listCommunityFiles(request){
  const actor=await joined(request);
  const rows=sql("SELECT f.id,f.file_name,f.content_type,f.byte_size,f.created_at,(SELECT COUNT(*) FROM community_post_files pf WHERE pf.file_id=f.id) AS use_count FROM community_files f WHERE f.owner_account_id=? AND f.status='active' ORDER BY f.created_at DESC LIMIT 100",actor.account_id);
  return ok({files:rows.map(row=>({id:row.id,name:row.file_name,contentType:row.content_type,byteSize:Number(row.byte_size),createdAt:Number(row.created_at),useCount:Number(row.use_count)}))});
 }
 async function downloadCommunityFile(request,match){
  const actor=await joined(request),fileId=match[1],row=sql("SELECT * FROM community_files WHERE id=? AND status='active'",fileId)[0];
  if(!row)throw new ApiError(404,'COMMUNITY_FILE_NOT_FOUND','文件不存在');
  const shared=sql("SELECT 1 FROM community_post_files pf JOIN community_posts p ON p.id=pf.post_id WHERE pf.file_id=? AND p.status='published' AND NOT EXISTS(SELECT 1 FROM community_blocks b WHERE (b.blocker_account_id=? AND b.blocked_account_id=p.author_account_id) OR (b.blocker_account_id=p.author_account_id AND b.blocked_account_id=?)) LIMIT 1",fileId,actor.account_id,actor.account_id)[0];
  if(row.owner_account_id!==actor.account_id&&!shared)throw new ApiError(403,'COMMUNITY_FILE_ACCESS_DENIED','无权下载此文件');
  const bucket=env.COMMUNITY_MEDIA;if(!bucket||typeof bucket.get!=='function')throw new ApiError(503,'COMMUNITY_FILE_STORAGE_NOT_CONFIGURED','社区文件存储尚未启用');
  const object=await bucket.get(row.object_key);if(!object)throw new ApiError(404,'COMMUNITY_FILE_OBJECT_MISSING','文件对象不存在');
  const encoded=encodeURIComponent(row.file_name).replace(/['()*]/g,char=>'%'+char.charCodeAt(0).toString(16).toUpperCase());
  return new Response(object.body,{status:200,headers:{'content-type':'application/octet-stream','content-length':String(row.byte_size),'content-disposition':"attachment; filename=\"download\"; filename*=UTF-8''"+encoded,'cache-control':'private, no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; sandbox"}});
 }
 async function deleteCommunityFile(request,match){
  const actor=await joined(request),fileId=match[1],row=sql("SELECT * FROM community_files WHERE id=? AND status='active'",fileId)[0];
  if(!row)throw new ApiError(404,'COMMUNITY_FILE_NOT_FOUND','文件不存在');
  if(row.owner_account_id!==actor.account_id)throw new ApiError(403,'COMMUNITY_FILE_ACCESS_DENIED','只能删除自己上传的文件');
  if(sql('SELECT 1 FROM community_post_files WHERE file_id=? LIMIT 1',fileId)[0])throw new ApiError(409,'COMMUNITY_FILE_IN_USE','文件已关联帖子，不能直接删除');
  const bucket=env.COMMUNITY_MEDIA;if(!bucket||typeof bucket.delete!=='function')throw new ApiError(503,'COMMUNITY_FILE_STORAGE_NOT_CONFIGURED','社区文件存储尚未启用');
  await bucket.delete(row.object_key);sql("UPDATE community_files SET status='deleted',deleted_at=? WHERE id=?",now(),fileId);
  return ok({deleted:true});
 }
 async function handle(request,path,method) {
  try {
   if(path==='/api/admin/community/posts'&&method==='GET')return await listModerationPosts(request);
  if(path==='/api/admin/community/members'&&method==='GET')return await listModerationMembers(request);
  if(path==='/api/admin/community/reports'&&method==='GET')return await listReports(request);
   const moderation=/^\/api\/admin\/community\/(posts|members|reports)\/([A-Za-z0-9_-]{8,80})$/.exec(path);
   if(moderation&&method==='PATCH')return await moderate(request,moderation);
   const relation=/^\/api\/community\/members\/([A-Za-z0-9_-]{8,80})\/(follow|block)$/.exec(path);
   if(relation&&['POST','DELETE'].includes(method))return await relationship(request,relation,method,relation[2]);
   const reaction=/^\/api\/community\/posts\/([A-Za-z0-9_-]{8,80})\/(like|bookmark)$/.exec(path);
   if(reaction&&['POST','DELETE'].includes(method))return await react(request,reaction,method,reaction[2]);
   const reportMatch=/^\/api\/community\/reports\/(post|comment|member|message)\/([A-Za-z0-9_-]{8,80})$/.exec(path);
   if(reportMatch&&method==='POST')return await report(request,reportMatch);
   if(path==='/api/community/files'&&method==='POST')return await uploadCommunityFile(request);
   if(path==='/api/community/files'&&method==='GET')return await listCommunityFiles(request);
   const communityFileMatch=/^\/api\/community\/files\/([A-Za-z0-9_-]{8,80})$/.exec(path);
   if(communityFileMatch&&method==='GET')return await downloadCommunityFile(request,communityFileMatch);
   if(communityFileMatch&&method==='DELETE')return await deleteCommunityFile(request,communityFileMatch);
   if(path==='/api/community/media'&&method==='POST')return await uploadMedia(request);
   const mediaMatch=/^\/api\/community\/media\/([A-Za-z0-9_-]{8,80})$/.exec(path);
   if(mediaMatch&&method==='GET')return await getMedia(request,mediaMatch);
   if(mediaMatch&&method==='DELETE')return await deleteMedia(request,mediaMatch);
   if(path==='/api/community/conversations'&&method==='GET')return await listConversations(request);
   if(path==='/api/community/conversations'&&method==='POST')return await openConversation(request);
   const liveMatch=/^\/api\/community\/conversations\/([A-Za-z0-9_-]{8,80})\/live$/.exec(path);
   if(liveMatch&&method==='GET')return await connectConversation(request,liveMatch);
   const conversationMatch=/^\/api\/community\/conversations\/([A-Za-z0-9_-]{8,80})\/messages$/.exec(path);
   if(conversationMatch&&['GET','POST'].includes(method))return await conversationMessages(request,conversationMatch,method);
   const readMatch=/^\/api\/community\/conversations\/([A-Za-z0-9_-]{8,80})\/read$/.exec(path);
   if(readMatch&&method==='POST')return await markConversationRead(request,readMatch);
   if(path==='/api/community/invites/redeem'&&method==='POST')return await redeem(request);
   if(path==='/api/community/members'&&method==='GET'){
    const viewer=await joined(request),url=new URL(request.url),q=String(url.searchParams.get('q')||'').trim().slice(0,40);
    const rows=sql("SELECT a.id AS account_id,a.username FROM community_members m JOIN mao_accounts a ON a.id=m.account_id WHERE m.status='active' AND a.id<>? AND (?='' OR instr(lower(a.username),lower(?))>0) AND NOT EXISTS(SELECT 1 FROM community_blocks b WHERE (b.blocker_account_id=? AND b.blocked_account_id=a.id) OR (b.blocker_account_id=a.id AND b.blocked_account_id=?)) ORDER BY a.username COLLATE NOCASE LIMIT 50",viewer.account_id,q,q,viewer.account_id,viewer.account_id);
    return ok({members:rows});
   }
   if(path==='/api/community/me'&&method==='GET'){
    const account=await signedIn(request), row=sql('SELECT status,joined_at FROM community_members WHERE account_id=?',account.account_id)[0]||null;
    return ok({member:row?{status:row.status,joinedAt:Number(row.joined_at)}:null});
   }
   if(path==='/api/admin/community/invites'&&method==='POST')return await createInvite(request);
   if(path==='/api/community/posts'&&method==='GET'){
    const viewer=await joined(request),url=new URL(request.url),limit=Math.min(50,Math.max(1,Number(url.searchParams.get('limit')||20))),topic=String(url.searchParams.get('topic')||'');
    if(topic&&!TOPICS.has(topic))throw new ApiError(400,'INVALID_TOPIC','分类无效');
    const rows=sql("SELECT p.id,p.title,p.body,p.topic,p.pinned,p.featured,p.created_at,a.username AS author,(SELECT COUNT(*) FROM community_post_likes l WHERE l.post_id=p.id) AS like_count,(SELECT COUNT(*) FROM community_comments c WHERE c.post_id=p.id AND c.status='published') AS comment_count,EXISTS(SELECT 1 FROM community_post_likes l WHERE l.post_id=p.id AND l.account_id=?) AS liked,EXISTS(SELECT 1 FROM community_bookmarks b WHERE b.post_id=p.id AND b.account_id=?) AS bookmarked FROM community_posts p JOIN mao_accounts a ON a.id=p.author_account_id WHERE p.status='published' AND (?='' OR p.topic=?) AND NOT EXISTS(SELECT 1 FROM community_blocks b WHERE (b.blocker_account_id=? AND b.blocked_account_id=p.author_account_id) OR (b.blocker_account_id=p.author_account_id AND b.blocked_account_id=?)) ORDER BY p.pinned DESC,p.created_at DESC,p.id DESC LIMIT ?",viewer.account_id,viewer.account_id,topic,topic,viewer.account_id,viewer.account_id,limit);
    return ok({posts:rows.map(p=>({...p,pinned:Boolean(p.pinned),featured:Boolean(p.featured),liked:Boolean(p.liked),bookmarked:Boolean(p.bookmarked),likeCount:Number(p.like_count),commentCount:Number(p.comment_count),createdAt:Number(p.created_at),mediaIds:sql('SELECT media_id FROM community_post_media WHERE post_id=? ORDER BY position',p.id).map(item=>item.media_id),files:sql("SELECT f.id,f.file_name,f.byte_size FROM community_post_files pf JOIN community_files f ON f.id=pf.file_id WHERE pf.post_id=? AND f.status='active' ORDER BY pf.position",p.id).map(item=>({id:item.id,name:item.file_name,byteSize:Number(item.byte_size)}))}))});
   }
   if(path==='/api/community/posts'&&method==='POST'){
    const actor=await joined(request),body=await readJsonBody(request,12000),title=String(body.title||'').trim(),content=String(body.body||'').trim(),topic=String(body.topic||'日常'),mediaIds=Array.isArray(body.mediaIds)?body.mediaIds:[],fileIds=Array.isArray(body.fileIds)?body.fileIds:[];
    if(title.length>120||!content||content.length>5000||!TOPICS.has(topic)||mediaIds.length>6||new Set(mediaIds).size!==mediaIds.length||fileIds.length>4||new Set(fileIds).size!==fileIds.length)throw new ApiError(400,'INVALID_POST','帖子标题、正文、分类或图片数量无效');
    for(const mediaId of mediaIds){const media=sql("SELECT id FROM community_media WHERE id=? AND owner_account_id=? AND status='active'",mediaId,actor.account_id)[0];if(!media)throw new ApiError(400,'INVALID_POST_MEDIA','帖子只能使用自己上传且有效的图片');}
    for(const fileId of fileIds){const file=sql("SELECT id FROM community_files WHERE id=? AND owner_account_id=? AND status='active'",fileId,actor.account_id)[0];if(!file)throw new ApiError(400,'INVALID_POST_FILE','帖子只能关联自己上传且有效的文件');}
    const postId=id(),timestamp=now();transaction(()=>{sql('INSERT INTO community_posts(id,author_account_id,title,body,topic,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',postId,actor.account_id,title,content,topic,timestamp,timestamp);mediaIds.forEach((mediaId,index)=>sql('INSERT INTO community_post_media(post_id,media_id,position) VALUES(?,?,?)',postId,mediaId,index));fileIds.forEach((fileId,index)=>sql('INSERT INTO community_post_files(post_id,file_id,position) VALUES(?,?,?)',postId,fileId,index));});
    return ok({post:{id:postId,title,body:content,topic,createdAt:timestamp}});
   }
   const match=/^\/api\/community\/posts\/([A-Za-z0-9_-]{16,64})\/comments$/.exec(path);
   if(match&&['GET','POST'].includes(method)){
    const actor=await joined(request),post=visiblePost(match[1],actor.account_id);
    if(!post)throw new ApiError(404,'POST_NOT_FOUND','帖子不存在或不可见');
    if(method==='GET'){const rows=sql("SELECT c.id,c.body,c.created_at,a.username AS author FROM community_comments c JOIN mao_accounts a ON a.id=c.author_account_id WHERE c.post_id=? AND c.status='published' AND NOT EXISTS(SELECT 1 FROM community_blocks b WHERE (b.blocker_account_id=? AND b.blocked_account_id=c.author_account_id) OR (b.blocker_account_id=c.author_account_id AND b.blocked_account_id=?)) ORDER BY c.created_at,c.id LIMIT 100",match[1],actor.account_id,actor.account_id);return ok({comments:rows.map(c=>({...c,createdAt:Number(c.created_at)}))});}
    const body=await readJsonBody(request,4096),content=String(body.body||'').trim();if(!content||content.length>1000)throw new ApiError(400,'INVALID_COMMENT','回复不能为空且不能超过 1000 字');
    const commentId=id(),timestamp=now();sql("INSERT INTO community_comments(id,post_id,author_account_id,body,created_at) VALUES(?,?,?,?,?)",commentId,match[1],actor.account_id,content,timestamp);return ok({comment:{id:commentId,body:content,createdAt:timestamp}});
   }
   if(path.startsWith('/api/community/'))throw new ApiError(404,'COMMUNITY_NOT_FOUND','真人社区接口不存在');
   return null;
  } catch(error) {
   if(error instanceof ApiError)return fail(error.status,error.code,error.message);
   console.error('[community-api]',error?.code||'INTERNAL',error?.message||String(error));
   return fail(500,'COMMUNITY_INTERNAL_ERROR','真人社区暂时无法处理请求');
  }
 }
 return {handle};
}