import { ApiError, fail, ok, readJsonBody } from './http.js';
import { randomToken, sha256Hex } from './crypto.js';

const TOPICS = new Set(['日常','讨论','资源','求助','作品']);
const ID = /^[A-Za-z0-9_-]{16,64}$/;

export function createCommunity({store,accountAuth,now=()=>Date.now()}) {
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
   const invite=sql("SELECT id FROM community_invites WHERE token_hash=? AND revoked_at IS NULL AND expires_at>? AND used_count<max_uses",hash,timestamp)[0];
   if(!invite)return false;
   const updated=sql("UPDATE community_invites SET used_count=used_count+1 WHERE id=? AND revoked_at IS NULL AND expires_at>? AND used_count<max_uses RETURNING id",invite.id,timestamp)[0];
   if(!updated)return false;
   sql("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?) ON CONFLICT(account_id) DO UPDATE SET status='active'",account.account_id,timestamp);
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
 async function handle(request,path,method) {
  try {
   if(path==='/api/community/invites/redeem'&&method==='POST')return await redeem(request);
   if(path==='/api/community/me'&&method==='GET'){
    const account=await signedIn(request), row=sql('SELECT status,joined_at FROM community_members WHERE account_id=?',account.account_id)[0]||null;
    return ok({member:row?{status:row.status,joinedAt:Number(row.joined_at)}:null});
   }
   if(path==='/api/admin/community/invites'&&method==='POST')return await createInvite(request);
   if(path==='/api/community/posts'&&method==='GET'){
    const viewer=await joined(request),url=new URL(request.url),limit=Math.min(50,Math.max(1,Number(url.searchParams.get('limit')||20))),topic=String(url.searchParams.get('topic')||'');
    if(topic&&!TOPICS.has(topic))throw new ApiError(400,'INVALID_TOPIC','分类无效');
    const rows=sql("SELECT p.id,p.title,p.body,p.topic,p.pinned,p.featured,p.created_at,a.username AS author,(SELECT COUNT(*) FROM community_post_likes l WHERE l.post_id=p.id) AS like_count,(SELECT COUNT(*) FROM community_comments c WHERE c.post_id=p.id AND c.status='published') AS comment_count,EXISTS(SELECT 1 FROM community_post_likes l WHERE l.post_id=p.id AND l.account_id=?) AS liked,EXISTS(SELECT 1 FROM community_bookmarks b WHERE b.post_id=p.id AND b.account_id=?) AS bookmarked FROM community_posts p JOIN mao_accounts a ON a.id=p.author_account_id WHERE p.status='published' AND (?='' OR p.topic=?) AND NOT EXISTS(SELECT 1 FROM community_blocks b WHERE (b.blocker_account_id=? AND b.blocked_account_id=p.author_account_id) OR (b.blocker_account_id=p.author_account_id AND b.blocked_account_id=?)) ORDER BY p.pinned DESC,p.created_at DESC,p.id DESC LIMIT ?",viewer.account_id,viewer.account_id,topic,topic,viewer.account_id,viewer.account_id,limit);
    return ok({posts:rows.map(p=>({...p,pinned:Boolean(p.pinned),featured:Boolean(p.featured),liked:Boolean(p.liked),bookmarked:Boolean(p.bookmarked),likeCount:Number(p.like_count),commentCount:Number(p.comment_count),createdAt:Number(p.created_at)}))});
   }
   if(path==='/api/community/posts'&&method==='POST'){
    const actor=await joined(request),body=await readJsonBody(request,12000),title=String(body.title||'').trim(),content=String(body.body||'').trim(),topic=String(body.topic||'日常');
    if(title.length>120||!content||content.length>5000||!TOPICS.has(topic))throw new ApiError(400,'INVALID_POST','帖子标题、正文或分类无效');
    const postId=id(),timestamp=now();sql('INSERT INTO community_posts(id,author_account_id,title,body,topic,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',postId,actor.account_id,title,content,topic,timestamp,timestamp);
    return ok({post:{id:postId,title,body:content,topic,createdAt:timestamp}});
   }
   const match=/^\/api\/community\/posts\/([A-Za-z0-9_-]{16,64})\/comments$/.exec(path);
   if(match&&['GET','POST'].includes(method)){
    const actor=await joined(request),post=sql("SELECT id FROM community_posts WHERE id=? AND status='published'",match[1])[0];
    if(!post)throw new ApiError(404,'POST_NOT_FOUND','帖子不存在或不可见');
    if(method==='GET'){const rows=sql("SELECT c.id,c.body,c.created_at,a.username AS author FROM community_comments c JOIN mao_accounts a ON a.id=c.author_account_id WHERE c.post_id=? AND c.status='published' ORDER BY c.created_at,c.id LIMIT 100",match[1]);return ok({comments:rows.map(c=>({...c,createdAt:Number(c.created_at)}))});}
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