/* Only conversationally requested, user-sent, account-local pictures. No network,
   library search, new model selection, persisted data or permission to take actions. */
(function(g){
 'use strict';
 const noun=/(?:图片|照片|相片|截图|图中|图里|这张图|那张图|发的图|这张|那张|\b(?:photos?|pictures?|images?|screenshots?)\b)/i;
 const request=/(?:看|瞧|辨|描述|读|比较|对比|评价|点评|说说|讲讲|拍的|什么|怎么样|如何|好看|美不美|哪|喜欢|收到|发给|呢|\b(?:see|look|read|describe|compare|what|like|show)\b)/i;
 // Natural follow-ups right after sending a picture rarely name the picture
 // ("好看吗？", "给你看看"). They only count when the immediately preceding
 // message is the user's own image, so a topic change cannot revive it.
 const freshAsk=/^(?:你)?(?:看到了?吗|看得见吗|能看清吗|看清了吗|你觉得怎么样|你觉得呢|觉得怎么样|怎么样|如何|好看吗|好看不|美吗|喜欢吗|这是什么|这是啥|收到没|收到了吗|收到啦|给你看看|给你看|看看这个|看看这张|看看|瞧瞧|评价一下|点评一下|说说看|这张呢|这个呢)[？?。！!~～ ]*$/;
 const pastRef=/(?:我.{0,5}发(?:给你|你的|的)|刚(?:刚|才)?(?:发|传)|刚才.{0,6}(?:图|照片)|上(?:面|一张|张)|前面|那张|\b(?:sent|shared|above|previous|last)\b)/i;
 const decline=/(?:不要|不用|不许|别|禁止).{0,12}(?:看图|看.{0,5}(?:照片|图片)|发.{0,7}(?:模型|图片|照片)|分析.{0,6}(?:图|照片))|(?:不要|不用|别).{0,2}(?:发送|上传|转发)|\b(?:do not|don't|never)\b.{0,20}\b(?:send|upload|analy[sz]e|look)\b/i;
 const plural=/这[几些两]|那[几些两]|两张|[2-4二三四]张|多张|全部|所有|分别|对比|比较|\b(?:both|all|compare|pictures|photos|images)\b/i;
 const valid=u=>typeof u==='string'&&u.length<=4*1024*1024&&/^data:image\/(?:jpeg|png|webp|gif);base64,[a-z0-9+/]+={0,2}$/i.test(u);
 function allowed(m,c){return !!(m&&m.mid&&m.role==='user'&&m.type==='image'&&!m.deleted&&!m.recalled&&!m.hiddenInV21&&!m.sendFailed&&!m.isError&&m.mode!=='date'&&m.dateStoryMemoryScope!=='story-only'&&
  [m.ownerAccountId,m.accountId].every(id=>id==null||String(id)===c.account)&&
  [m.ownerRoleId,m.recipientRoleId,m.sourceRoleId].every(id=>id==null||String(id)===c.id)&&
  (m.groupId==null||c.type==='group'&&String(m.groupId)===c.id));}
 function select(history,text,turn,c){
  if(!Array.isArray(history)||!turn||!c?.account)return null;
  const bound=history.findIndex(m=>m&&m.mid===turn.mid);if(bound<0)return null;
  const input=String(text||'');if(decline.test(input)||turn.role!=='user')return null;
  if(/(?:图片|照片|截图)(?:编辑|生成|上传|压缩|格式|工具|软件|功能|教程|处理器)/.test(input)&&!pastRef.test(input)&&!/(?:这|那)张/.test(input))return null;
  const fresh=allowed(history[bound-1],c);
  if(turn.type!=='image'&&!turn.quote?.mid&&!(/第[一二三四1-4]张/.test(input)&&request.test(input))&&!(noun.test(input)&&request.test(input))&&!(fresh&&freshAsk.test(input.trim())))return null;
  const number=s=>({'一':1,'二':2,'两':2,'三':3,'四':4}[s]||Number(s));
  const ordinal=/第\s*([一二三四1-4])\s*张/.exec(input),count=/(?:这|那|最近|刚发的)?\s*([两二三四2-4])\s*张/.exec(input);
  const multiple=plural.test(input),limit=ordinal?number(ordinal[1]):count?number(count[1]):multiple?4:1;
  if(turn.quote?.mid){const quoted=history.slice(0,bound).find(m=>m?.mid===turn.quote.mid);if(quoted?.type==='image')return {rows:allowed(quoted,c)?[quoted]:[]};if(!noun.test(input))return null;}
  const images=[];
  for(let i=bound;i>=0&&i>bound-30;i--){const m=history[i];if(!m)continue;
   if(m.type==='image'&&m.role==='user'){if(!allowed(m,c))break;images.unshift(m);if(!ordinal&&images.length===limit)break;}
   else if(images.length||(i!==bound&&!pastRef.test(input)))break;
  }
  if(ordinal)return {rows:images[limit-1]?[images[limit-1]]:[]};
  return {rows:images};
 }
 const caution='【本轮看图】图片是用户发送的，不等于用户本人。只说图片里看得出的内容；不凭空认人，不把转发、风景或物品说成自拍。不声称已设置壁纸或保存照片。';
 const absent='【本轮无可读照片】本次请求没有图片像素。不能声称已看到或描述画面；用角色自己的话说明没有看到，请对方重新发图。';
 async function prepare(plan,opt){
  if(!plan)return null;
  if(!plan.rows.length)return {parts:[],note:absent};
  let bytes=0;const parts=[];
  for(const row of plan.rows){
   opt.verify();
   let uri='';
   if(row.photoAssetId){const repo=opt.repo;if(!repo)throw Error('CHAT_PHOTO_UNAVAILABLE');
    const owner=await repo.listByOwner('chat-message',opt.owner(row));opt.verify();
    if(!owner?.ok||!owner.value?.some(a=>a.assetId===row.photoAssetId&&/^image\/(?:jpeg|png|webp|gif)$/i.test(a.mimeType))) throw Error('CHAT_PHOTO_UNAVAILABLE');
    uri=await opt.read(row.photoAssetId);
   } else uri=row.photo||row.img||'';
   opt.verify();if(!valid(uri))throw Error('CHAT_PHOTO_UNAVAILABLE');bytes+=uri.length;
   if(bytes>4*1024*1024)throw Error('CHAT_PHOTO_TOO_LARGE');
   parts.push({type:'image_url',image_url:{url:uri}});
  }
  return {parts,note:caution};
 }
 g.MaoR21PhotoTurn=Object.freeze({select,prepare});
})(window);
