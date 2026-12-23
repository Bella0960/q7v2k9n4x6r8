/* Explicit R21 single-chat avatar adoption. One existing chat reply may decide,
 * but only the locally bound user-owned image can be selected. No API calls,
 * arbitrary URLs, autonomous changes, group or paired-avatar side effects. */
(function(g){'use strict';if(g.MaoChatRoleAvatarRequest)return;
var ASSET=/^as_[A-Z2-7]{32}$/,MARK='[[MAOMAO_AVATAR_ADOPT:',ACCEPT=MARK+'ACCEPT]]',DECLINE=MARK+'DECLINE]]',MAX_BYTES=3*1024*1024,MAX_DATA=1500000,MAX_GAP=10*60*1000;
function intent(text){text=String(text||'').trim();if(!text||text.length>120||/(?:不要|别|不用|不必|不想|不需要|不换|不改|不设|禁止|拒绝|我的头像|帮我|给我|情头|配对|收藏|保存|适合|好看|怎么样|如何|怎么|之前|以后|如果|假如|例如|比如|[？?])/.test(text))return false;
 text=text.replace(/[。！!，,\s]+$/g,'');
 return /^(?:请(?:你)?|你)?(?:把|将)?(?:用|拿|选)?(?:这个|这张(?:图(?:片)?|照片|头像)?|这一张|它)(?:来|给你自己)?(?:当(?:作)?|作为|用作|做(?:成)?|设为|设置为|设成|换成|换做|改成)(?:你(?:自己)?的|你自己|自己的|你的)?头像(?:吧|呗|呀|啊|哦|了|好不好)?$/.test(text)||/^(?:请(?:你)?|你)?(?:把|将)?(?:你自己(?:的)?|你的|自己的)?头像(?:换成|改成|设成|设置成)(?:这个|这张(?:图(?:片)?|照片|头像)?|这一张|它)(?:吧|呗|呀|啊|哦)?$/.test(text);}
function real(m){return m&&typeof m==='object'&&!m.hiddenInV21&&m.type!=='recalled'&&!m.recalledAt&&m.type!=='group_private'&&m.type!=='date'&&m.type!=='system';}
function image(m){return real(m)&&m.role==='user'&&m.type==='image'&&typeof m.mid==='string'&&m.mid.length>0&&m.mid.length<=180;}
function mimeMagic(b,mime){return mime==='image/jpeg'?b[0]===255&&b[1]===216&&b[2]===255:mime==='image/png'?b.length>=8&&[137,80,78,71,13,10,26,10].every(function(x,i){return b[i]===x;}):mime==='image/webp'?b.length>=12&&[82,73,70,70].every(function(x,i){return b[i]===x;})&&[87,69,66,80].every(function(x,i){return b[i+8]===x;}):false;}
function localPhoto(v){if(typeof v!=='string'||v.length>MAX_DATA)return null;var m=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(v);if(!m||m[2].length%4)return null;try{var first=g.atob(m[2].slice(0,Math.min(20,m[2].length))),b=Array.from(first,function(c){return c.charCodeAt(0);});return mimeMagic(b,m[1])?{dataUrl:v,mimeType:m[1]}:null;}catch(_){return null;}}
function imageSource(m){if(!image(m))return null;if(m.photoAssetId)return ASSET.test(String(m.photoAssetId))?{assetId:String(m.photoAssetId)}:null;return localPhoto(m.photo);}
function plan(history,requestMid){if(!Array.isArray(history)||typeof requestMid!=='string'||!requestMid)return null;var i=history.findIndex(function(m){return m&&String(m.mid||'')===requestMid;});if(i<0||history.filter(function(m){return m&&m.mid===requestMid;}).length!==1)return null;var r=history[i];if(!real(r)||r.role!=='user'||r.type!=='text'||!intent(r.text))return null;if(history.slice(i+1).some(real))return null;
 var target=null,quoted=r.quote&&r.quote.mid;if(quoted){target=history.slice(0,i).find(function(m){return image(m)&&String(m.mid)===String(quoted);});if(!target)return null;}
 else{var index=-1;for(var j=i-1;j>=0;j--){var m=history[j];if(!real(m))continue;if(m.role==='user'){index=j;target=m;break;}if(m.role!=='assistant'||m.type!=='text')return null;}
  if(!image(target)||!Number.isFinite(Number(r.time))||!Number.isFinite(Number(target.time))||Number(target.time)<=0||Number(r.time)<Number(target.time)||Number(r.time)-Number(target.time)>MAX_GAP)return null;
  // Several adjacent images are an ambiguous selection: require a quote.
  for(var k=index-1;k>=0;k--){var prior=history[k];if(!real(prior))continue;if(image(prior)&&Number(target.time)-Number(prior.time)>=0&&Number(target.time)-Number(prior.time)<=MAX_GAP)return null;break;}
 }
 if(!target||history.filter(function(m){return m&&m.mid===target.mid;}).length!==1)return null;var src=imageSource(target);return src?Object.freeze(Object.assign({requestMid:requestMid,imageMid:String(target.mid),requestText:String(r.text),quoted:!!quoted,sourceTime:Number(target.time)||0},src)):null;}
function same(planValue,history){if(!planValue||!Array.isArray(history))return false;var rs=history.filter(function(x){return x&&x.mid===planValue.requestMid;}),ms=history.filter(function(x){return x&&x.mid===planValue.imageMid;});if(rs.length!==1||ms.length!==1)return false;var r=rs[0],m=ms[0];if(history.slice(history.indexOf(r)+1).some(function(x){return real(x)&&x.role==='user';}))return false;var src=imageSource(m);return !!(r&&real(r)&&r.role==='user'&&r.type==='text'&&r.text===planValue.requestText&&String(r.quote&&r.quote.mid||'')===(planValue.quoted?planValue.imageMid:'')&&src&&String(src.assetId||'')===String(planValue.assetId||'')&&String(src.dataUrl||'')===String(planValue.dataUrl||'')&&(Number(m.time)||0)===planValue.sourceTime);}
function strip(text){text=String(text||'');var stem='[[MAOMAO_AVATAR_ADOPT:',upper=text.toUpperCase(),changed=upper.indexOf(stem)>=0;if(changed)text=text.replace(/\[\[MAOMAO_AVATAR_ADOPT:[^\r\n]*(?:\r?\n|$)/gi,function(m){return /\n$/.test(m)?'\n':'';});upper=text.toUpperCase();for(var i=Math.min(stem.length-1,text.length);i>=2;i--){if(upper.slice(-i)===stem.slice(0,i)){text=text.slice(0,-i);changed=true;break;}}return changed?text.trimEnd():text;}
function parse(raw,planned){var text=String(raw||''),hits=text.match(/\[\[MAOMAO_AVATAR_ADOPT:/gi)||[],lines=text.trimEnd().split(/\r?\n/),last=lines.pop().trim(),clean=strip(text).trim(),decision='none';
 // A single well-formed standalone heart line is the only permitted suffix.
 // Preserve it for the normal heart extractor; never treat arbitrary tail prose
 // or a multi-line marker as an avatar decision.
 if(/^\[心声[:：][^\[\]\r\n]{1,200}\]$/.test(last)&&lines.length)last=lines.pop().trim();if(planned&&hits.length===1&&(last===ACCEPT||last===DECLINE)&&clean.replace(/^\s*\[心声[:：][^\[\]\r\n]{1,200}\]\s*$/gm,'').trim()&&!/```|机器标记|示例标记|例如|举例|格式|系统指令|接口协议/.test(clean)){var refusal=/(?:不想|不愿|不打算|不准备|拒绝|不换|不改|不设|不用|不要|不能|不可以|无法|没必要)[^。！？!?；;\n]{0,12}(?:换|用|头像|这张|这个)|(?:头像|这张|这个)[^。！？!?；;\n]{0,10}(?:不换|不想用|不愿用|不适合)/.test(clean);decision=last===ACCEPT&&!refusal?'accept':'decline';}return {text:hits.length?clean:strip(text),decision:decision};}
function prompt(){return '\n\n[本轮明确的角色头像请求]\n用户已在当前单聊明确指定一张自己发送的本机图片，希望你把它用作你本人的角色头像。根据你的人设、关系和这轮对话决定是否愿意；不必迎合。图片内容未在本次文本协议提供，不要编造看到了什么。先用自然角色口吻回复，只表达愿意或不愿意，不要声称头像已经更换。先按正常聊天协议在独立一行写心声，再在整条回复最末行单独写头像决定。愿意时写 '+ACCEPT+'；拒绝时可正常说话或在最后独立写 '+DECLINE+'。不要输出 URL、其他头像编号、付费操作或任何其他动作。只有系统校验并保存成功后才会更新真实头像。';}
function err(code){return {ok:false,code:code};}
async function decodeLocalImage(source){
 if(typeof g.Image!=='function')return false;
 var url='',img,created=false,timer;
 try{
  if(typeof source==='string')url=source;else{if(!g.URL||typeof g.URL.createObjectURL!=='function')return false;url=g.URL.createObjectURL(source);created=true;}
  img=new g.Image();
  var loaded=new Promise(function(resolve){img.onload=function(){resolve(true);};img.onerror=function(){resolve(false);};});
  img.src=url;
  var decoded=typeof img.decode==='function'?Promise.resolve().then(function(){return img.decode();}).then(function(){return true;},function(){return false;}):loaded;
  var timeout=new Promise(function(resolve){timer=g.setTimeout(function(){resolve(false);},8000);});
  return !!(await Promise.race([decoded,timeout]))&&Number(img.naturalWidth)>0&&Number(img.naturalHeight)>0;
 }catch(_){return false;}finally{if(timer)g.clearTimeout(timer);if(img){img.onload=null;img.onerror=null;try{img.removeAttribute('src');}catch(_){}}if(created)try{g.URL.revokeObjectURL(url);}catch(_){}}
}
async function verifyAsset(planValue,repo,ownerId){if(!repo||typeof repo.listByOwner!=='function'||typeof repo.getAsset!=='function')return false;var owned=await repo.listByOwner('chat-message',ownerId);if(!owned||!owned.ok||!Array.isArray(owned.value)||!owned.value.some(function(x){return x&&x.assetId===planValue.assetId;}))return false;var found=await repo.getAsset(planValue.assetId),v=found&&found.ok&&found.value,asset=v&&v.asset,blob=v&&v.blob;if(!asset||!blob||asset.assetId!==planValue.assetId||typeof blob.size!=='number'||blob.size<=0||blob.size>MAX_BYTES||Number(asset.size)!==blob.size)return false;var mime=String(asset.mimeType||'').toLowerCase();if(['image/jpeg','image/png','image/webp'].indexOf(mime)<0||blob.type&&blob.type!==mime)return false;var head=blob.slice(0,16),buffer;if(typeof head.arrayBuffer==='function')buffer=await head.arrayBuffer();else buffer=await new Promise(function(resolve,reject){var r=new g.FileReader();r.onload=function(){resolve(r.result);};r.onerror=r.onabort=reject;r.readAsArrayBuffer(head);});return mimeMagic(new Uint8Array(buffer),mime)&&await decodeLocalImage(blob);}
async function commit(p,dependency){if(!p||!dependency||typeof dependency.isCurrent!=='function'||dependency.isCurrent()!==true)return err('AVATAR_OWNER_CHANGED');var lib=dependency.library,roleId=dependency.roleId;var candidate=null,created=false;
 async function cleanup(){if(!created||!candidate||!dependency.sameAccount||!dependency.sameAccount())return;try{if(lib.remove&&lib.find){var item=lib.find(roleId,candidate.id);if(item&&item.assetId===candidate.assetId)await lib.remove(roleId,candidate.id);}}catch(_){} }
 try{if(!lib||typeof lib.applyToCharacter!=='function')return err('AVATAR_LIBRARY_UNAVAILABLE');var saved;if(p.assetId){if(!await verifyAsset(p,dependency.media,dependency.ownerId)||!dependency.isCurrent())return err('AVATAR_IMAGE_UNAVAILABLE');saved=await lib.addAsset(roleId,p.assetId,{source:'chat',label:'聊天候选头像'});}else{if(!localPhoto(p.dataUrl)||!await decodeLocalImage(p.dataUrl)||!dependency.isCurrent())return err('AVATAR_IMAGE_UNAVAILABLE');saved=await lib.add(roleId,p.dataUrl,{source:'chat',label:'聊天候选头像',mimeType:p.mimeType,binaryStorage:'bytes-v1'});}
  if(!saved||!saved.ok||!saved.value||!ASSET.test(String(saved.value.assetId||''))||p.assetId&&p.assetId!==saved.value.assetId)return err('AVATAR_IMAGE_SAVE_FAILED');candidate=saved.value;created=!(saved.meta&&saved.meta.reused===true);
  if(!dependency.isCurrent()){await cleanup();return err('AVATAR_OWNER_CHANGED');}var applied=await lib.applyToCharacter(roleId,candidate.id,{isCurrent:dependency.isCurrent});if(!applied||!applied.ok){await cleanup();return err(applied&&applied.error&&applied.error.code==='PARTIAL_ROLLBACK'?'AVATAR_ROLLBACK_INCOMPLETE':'AVATAR_APPLY_FAILED');}
  return applied.value&&String(applied.value.id)===String(roleId)&&applied.value.avatarAssetId===candidate.assetId?{ok:true,value:applied.value}:err('AVATAR_READBACK_FAILED');
 }catch(_){await cleanup();return err('AVATAR_APPLY_FAILED');}}
g.MaoChatRoleAvatarRequest=Object.freeze({intent:intent,plan:plan,stillMatches:same,prompt:prompt,parse:parse,strip:strip,commit:commit});
})(window);
