/* Explicit desktop wallpaper/icon artwork for theme packages. No background work, no full desktop export.
 * Capture is read-only and returns actual validated Blob bytes; the package coordinator pins them.
 * Application snapshots selected keys only and uses one IndexedDB compare-and-set transaction.
 * LocalStorage and IDB are separate stores, so inverse CAS recovery is explicit, not claimed atomic. */
(function(g){'use strict';
if(g.MaoThemeDesktopAssets)return;
var DB='maomao-media-store',VERSION=2,STORE='wallpapers',WALL='home_custom_wallpaper',ICON='home_icon_img_',TOMB='maomao_wallpaper_deleted_v1',ACTIVE='home_icon_active_preset_v1';
var MAX_ITEMS=64,MAX_BYTES=3500000,MAX_TOTAL=12*1024*1024,MAX_IMAGES=65,ASSET=/^as_[A-Z2-7]{32}$/,APP=/^app_[a-z0-9_-]{1,64}$/,MIME=/^image\/(png|jpeg|webp)$/;
var source=g.document&&g.document.currentScript&&g.document.currentScript.src,plans=new WeakMap(),captures=new WeakMap(),own=Object.prototype.hasOwnProperty;
function fail(s){throw Error(s);}function error(e,extra){return Object.assign({ok:false,error:e&&e.message||'桌面素材操作失败'},extra||{});}function ok(value){return {ok:true,value:value};}
function obj(x){return x!==null&&typeof x==='object'&&!Array.isArray(x);}function shape(o,ks){return obj(o)&&Object.keys(o).length===ks.length&&Object.keys(o).every(function(k){return ks.includes(k);});}
function account(){var s=g.__MAO_ACCOUNT_SCOPE__;if(!s||s.ready!==true||typeof s.accountId!=='string'||!/^MAO-[A-Z0-9]{12,24}$/.test(s.accountId))fail('账号尚未就绪');return {scope:s,id:s.accountId};}
function guard(a){var s=g.__MAO_ACCOUNT_SCOPE__;if(!a||s!==a.scope||!s.ready||s.accountId!==a.id)fail('账号已切换，未继续桌面素材操作');}
function app(id){return typeof id==='string'&&APP.test(id)&&id!=='app_beauty'&&id!=='app_admin_center';}
function iconShape(value){return ['original','square','circle','heart'].includes(value);}
function shapeOf(row){return row&&row.kind==='record'&&iconShape(row.value.iconShape)?row.value.iconShape:'';}
function aid(id){return id===null||typeof id==='string'&&ASSET.test(id);}
function imageIds(parts){var ids=[];if(parts.wallpaper&&parts.wallpaper.image)ids.push(parts.wallpaper.image);if(parts.icons)parts.icons.items.forEach(function(r){if(r.image)ids.push(r.image);});return Array.from(new Set(ids)).sort();}
function validateParts(parts){try{if(!obj(parts)||!Object.keys(parts).length||Object.keys(parts).some(function(k){return !['wallpaper','icons'].includes(k);}))fail('桌面素材分项无效');var out={};if(own.call(parts,'wallpaper')){if(!shape(parts.wallpaper,['image'])||!aid(parts.wallpaper.image))fail('壁纸素材编号无效');out.wallpaper={image:parts.wallpaper.image};}
 if(own.call(parts,'icons')){var p=parts.icons;if(!shape(p,['items'])||!Array.isArray(p.items)||!p.items.length||p.items.length>MAX_ITEMS)fail('桌面图标分项无效');var seen=new Set(),rows=[];p.items.forEach(function(r){if(!(shape(r,['appId','image'])||shape(r,['appId','image','shape'])&&r.image&&iconShape(r.shape))||!app(r.appId)||!aid(r.image)||seen.has(r.appId))fail('图标编号无效、受限制或重复');seen.add(r.appId);rows.push(Object.assign({appId:r.appId,image:r.image},r.shape?{shape:r.shape}:{}));});out.icons={items:rows};}
 var ids=imageIds(out);if(ids.length>MAX_IMAGES)fail('作品桌面素材图片数量超过65张');return ok({parts:out,imageIds:ids});}catch(e){return error(e);}}
async function directory(a){guard(a);var u=source?new URL('../../index.html',source):new URL('/index.html',g.location.href);if(u.origin!==g.location.origin)fail('桌面入口来源无效');if(typeof g.fetch!=='function'||typeof g.DOMParser!=='function')fail('桌面应用清单无法读取');
 var response=await g.fetch(u.href,{cache:'no-store',credentials:'same-origin',redirect:'error'});guard(a);if(!response.ok)fail('桌面应用清单读取失败');var html=await response.text();guard(a);if(html.length>1500000)fail('桌面应用清单异常');var parsed=new g.DOMParser().parseFromString(html,'text/html'),seen=new Set(),apps=[];
 parsed.querySelectorAll('button[data-drag^="app_"]').forEach(function(el){var id=el.getAttribute('data-drag');if(!app(id)||seen.has(id))return;var name=(el.querySelector('.app-name')?.textContent||el.getAttribute('data-name')||'').trim();if(!name||name.length>80)fail('桌面应用名称异常');seen.add(id);apps.push({id:id,name:name});});
 // Restricted admin artwork is intentionally nonportable, even for the owner; its
 // existing separate icon setting remains untouched. Removed app_beauty never reappears.
 if(!apps.length||apps.length>256)fail('未获取有效桌面应用清单');return apps;
}
async function listApps(){try{return ok(await directory(account()));}catch(e){return error(e);}}
function authorize(ids,rows){var set=new Set(rows.map(function(r){return r.id;}));if(ids.some(function(id){return !set.has(id);}))fail('部分图标不存在或不是当前账号可用的桌面入口');}
function u32(b,i,le){return le?(b[i]+b[i+1]*256+b[i+2]*65536+b[i+3]*16777216):(b[i]*16777216+b[i+1]*65536+b[i+2]*256+b[i+3]);}
function asc(b,i,n){return String.fromCharCode.apply(null,b.subarray(i,i+n));}function eq(b,i,l){return l.every(function(x,j){return b[i+j]===x;});}function dim(w,h,max){return Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=max&&h<=max;}
function dimensions(b,mime,max){var n=b.length,w=0,h=0,i,len,k,saw=false;if(n>MAX_BYTES||!MIME.test(mime))return null;
 if(mime==='image/png'){if(n<45||!eq(b,0,[137,80,78,71,13,10,26,10])||u32(b,8,false)!==13||asc(b,12,4)!=='IHDR')return null;w=u32(b,16,false);h=u32(b,20,false);if(!dim(w,h,max))return null;i=8;while(i+12<=n){len=u32(b,i,false);k=asc(b,i+4,4);if(len>n-i-12||['acTL','fcTL','fdAT'].includes(k))return null;if(k==='IDAT'&&len>0)saw=true;if(k==='IEND')return len===0&&saw&&i+12===n?{width:w,height:h}:null;i+=len+12;}return null;}
 if(mime==='image/jpeg'){if(n<12||!eq(b,0,[255,216,255])||!eq(b,n-2,[255,217]))return null;i=2;while(i+4<=n){if(b[i++]!==255)return null;while(i<n&&b[i]===255)i++;if(i>=n)return null;var m=b[i++];if(m===0xda)return dim(w,h,max)?{width:w,height:h}:null;if(m===0xd9||m===0||i+2>n)return null;len=b[i]*256+b[i+1];if(len<2||len>n-i)return null;if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(m)){if(len<8)return null;h=b[i+3]*256+b[i+4];w=b[i+5]*256+b[i+6];if(!dim(w,h,max))return null;}i+=len;}return null;}
 if(mime==='image/webp'){if(n<20||asc(b,0,4)!=='RIFF'||asc(b,8,4)!=='WEBP'||u32(b,4,true)+8!==n)return null;i=12;while(i+8<=n){k=asc(b,i,4);len=u32(b,i+4,true);var o=i+8;if(len>n-o||['ANIM','ANMF'].includes(k))return null;if(k==='VP8X'){if(len!==10||b[o]&2)return null;w=1+b[o+4]+b[o+5]*256+b[o+6]*65536;h=1+b[o+7]+b[o+8]*256+b[o+9]*65536;if(!dim(w,h,max))return null;}else if(k==='VP8 '){if(len<10||!eq(b,o+3,[0x9d,0x01,0x2a]))return null;var vw=(b[o+6]+b[o+7]*256)&16383,vh=(b[o+8]+b[o+9]*256)&16383;if(!dim(vw,vh,max)||(w&&w!==vw)||(h&&h!==vh))return null;w=vw;h=vh;saw=true;}else if(k==='VP8L'){if(len<5||b[o]!==0x2f)return null;var lw=1+b[o+1]+((b[o+2]&63)<<8),lh=1+(b[o+2]>>6)+(b[o+3]<<2)+((b[o+4]&15)<<10);if(!dim(lw,lh,max)||(w&&w!==lw)||(h&&h!==lh))return null;w=lw;h=lh;saw=true;}i=o+len+(len%2);if(i>n)return null;}return i===n&&saw&&dim(w,h,max)?{width:w,height:h}:null;}
 return null;}
function b64(bytes){var parts=[];for(var i=0;i<bytes.length;i+=16384)parts.push(String.fromCharCode.apply(null,bytes.subarray(i,i+16384)));return g.btoa(parts.join(''));}
function decodeDataURL(raw,max){if(typeof raw!=='string'||raw.length>4*Math.ceil(MAX_BYTES/3)+32)fail('图片超过3.5MB或不是受支持的本地素材');var m=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(raw);if(!m||m[2].length%4)fail('仅支持本地PNG/JPEG/WebP图片，禁止外链');var s=g.atob(m[2]);if(!s.length||s.length>MAX_BYTES)fail('图片字节数无效');var bytes=new Uint8Array(s.length);for(var i=0;i<s.length;i++)bytes[i]=s.charCodeAt(i);if(b64(bytes)!==m[2])fail('图片编码不规范');var dims=dimensions(bytes,m[1],max);if(!dims)fail('图片格式、动画或尺寸不符合便携作品限制（静态，最长边'+max+'px）');return {bytes:bytes,mime:m[1],dims:dims};}
async function hash(bytes,a){if(!g.crypto||!g.crypto.subtle)fail('素材摘要无法验证');var d=new Uint8Array(await g.crypto.subtle.digest('SHA-256',bytes));guard(a);var alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',result='',v=0,bits=0;for(var i=0;i<20;i++){v=(v<<8)|d[i];bits+=8;while(bits>=5){bits-=5;result+=alphabet[(v>>>bits)&31];}}return 'as_'+result;}
async function readBytes(blob,a){if(!blob||!Number.isSafeInteger(blob.size)||blob.size<=0||blob.size>MAX_BYTES||!MIME.test(blob.type))fail('图片字节或格式无效');var b;if(typeof blob.arrayBuffer==='function')b=new Uint8Array(await blob.arrayBuffer());else if(typeof g.FileReader==='function')b=await new Promise(function(resolve,reject){var reader=new g.FileReader();reader.onerror=()=>reject(Error('图片读取失败'));reader.onload=()=>resolve(new Uint8Array(reader.result));reader.readAsArrayBuffer(blob);});else fail('当前浏览器不能读取图片');guard(a);if(b.length!==blob.size)fail('图片字节长度不符');return b;}
async function confirmDecode(blob,dims,a){guard(a);if(typeof g.Image!=='function'||!g.URL||typeof g.URL.createObjectURL!=='function')fail('当前浏览器不能验证图片');await new Promise(function(resolve,reject){var u=g.URL.createObjectURL(blob),im=new g.Image(),done=false,timer=null;function finish(err){if(done)return;done=true;if(timer!==null)g.clearTimeout(timer);im.onload=im.onerror=null;if(typeof im.removeAttribute==='function')im.removeAttribute('src');g.URL.revokeObjectURL(u);if(err)reject(err);else resolve();}
  im.onload=function(){var w=im.naturalWidth,h=im.naturalHeight;if(w!==dims.width||h!==dims.height)finish(Error('图片解码尺寸不符'));else finish();};im.onerror=function(){finish(Error('图片无法真实解码'));};if(typeof g.setTimeout==='function')timer=g.setTimeout(function(){finish(Error('图片解码超时'));},10000);im.src=u;});guard(a);}
async function checkedBlob(blob,a,expected,max){var bytes=await readBytes(blob,a),dims=dimensions(bytes,blob.type,max);if(!dims)fail('图片格式、动画或尺寸不符合便携作品限制（静态，最长边'+max+'px）');var id=await hash(bytes,a);if(expected&&expected!==id)fail('图片编号与真实内容不一致');await confirmDecode(blob,dims,a);return {id:id,mime:blob.type,size:bytes.length,blob:blob,dataUrl:'data:'+blob.type+';base64,'+b64(bytes)};}
function dbOpen(a){guard(a);if(!g.indexedDB)fail('IndexedDB 未就绪，未更改桌面素材');return new Promise(function(resolve,reject){var req,failed=false;function nope(e){if(failed)return;failed=true;reject(e||Error('素材数据库打开失败'));}try{req=g.indexedDB.open(DB,VERSION);}catch(e){nope(e);return;}req.onupgradeneeded=function(){try{guard(a);var db=req.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE);if(!db.objectStoreNames.contains('audio'))db.createObjectStore('audio',{keyPath:'id'});}catch(e){try{req.transaction.abort();}catch(_){}nope(e);}};req.onblocked=function(){nope(Error('素材数据库正在升级'));};req.onerror=function(){nope(req.error);};req.onsuccess=function(){var db=req.result;if(failed){db.close();return;}try{guard(a);if(!db.objectStoreNames.contains(STORE))fail('素材库不完整');resolve(db);}catch(e){db.close();nope(e);}};});}
function rawRecord(value){if(value===undefined)return null;if(typeof value==='string')return {kind:'string',value:value};if(!obj(value)||typeof value.dataUrl!=='string'||Object.keys(value).some(function(k){return !['dataUrl','updatedAt','migrationToken','iconShape'].includes(k);})||value.iconShape!==undefined&&!iconShape(value.iconShape)||value.updatedAt!==undefined&&(!Number.isFinite(value.updatedAt)||value.updatedAt<0)||value.migrationToken!==undefined&&(typeof value.migrationToken!=='string'||!/^m_[a-z0-9_]{1,80}$/.test(value.migrationToken)))fail('现有桌面图片记录格式异常，未覆盖原记录');return {kind:'record',value:Object.assign({},value)};}
function same(a,b){return JSON.stringify(a)===JSON.stringify(b);}function nativeValue(s){return s&&s.value;}
function dbAction(a,keys,expected,target,inverse){return dbOpen(a).then(function(db){return new Promise(function(resolve,reject){var tx,store,done=false,values=new Map(),remaining=keys.length,conflicts=[];function bad(e){if(done)return;done=true;try{tx&&tx.abort();}catch(_){}db.close();reject(e||Error('桌面图片事务失败'));}
 try{guard(a);tx=db.transaction(STORE,target?'readwrite':'readonly');store=tx.objectStore(STORE);tx.onabort=tx.onerror=function(){bad(tx.error);};tx.oncomplete=function(){if(done)return;done=true;db.close();resolve({values:values,conflicts:conflicts});};
 function read(k,cb){var req=store.get(k);req.onerror=function(){bad(req.error);};req.onsuccess=function(){if(done)return;try{guard(a);cb(rawRecord(req.result));}catch(e){bad(e);}};}
 function work(){if(!target)return;var apply=[];for(var k of keys){var current=values.get(k);if(!same(current,expected.get(k))){if(!inverse)fail('桌面图片已被其他窗口修改');if(!same(current,target.get(k)))conflicts.push(k);continue;}if(!same(current,target.get(k)))apply.push(k);}
  apply.forEach(function(k){var wanted=target.get(k),req=wanted===null?store.delete(k):store.put(nativeValue(wanted),k);req.onerror=function(){bad(req.error);};});apply.forEach(function(k){read(k,function(value){if(!same(value,target.get(k)))bad(Error('桌面图片写入读回不一致'));});});}
 if(!keys.length)fail('无桌面图片事务');keys.forEach(function(k){read(k,function(v){values.set(k,v);if(!--remaining)work();});});}catch(e){bad(e);}});});}
function lsRead(keys,a){guard(a);var raw=new Map(keys.map(function(k){return [k,g.localStorage.getItem(k)];}));guard(a);return raw;}
function tombstone(raw){if(raw===null)return {};var x=JSON.parse(raw);if(!obj(x)||Object.keys(x).some(function(k){return ['__proto__','prototype','constructor'].includes(k)||!Number.isFinite(x[k]);}))fail('图片删除记录异常，未更改原记录');return x;}
function lsKeys(keys){return keys.concat([TOMB]).concat(keys.some(function(k){return k.startsWith(ICON);})?[ACTIVE]:[]);}
function dataOf(row,legacy,tomb,k){var data=row?(row.kind==='record'?row.value.dataUrl:row.value):'';if(data)return data;if(own.call(tomb,k))return '';return legacy||'';}
async function snapshot(keys,a){guard(a);var localKeys=lsKeys(keys),local=lsRead(localKeys,a),values=(await dbAction(a,keys)).values;guard(a);if(!mapEq(local,lsRead(localKeys,a)))fail('本机图片设置已被其他窗口修改');var t=tombstone(local.get(TOMB));return {a:a,keys:keys,local:local,idb:values,tomb:t};}
function mapEq(first,second){return first.size===second.size&&Array.from(first.keys()).every(function(k){return same(first.get(k),second.get(k));});}
async function compareSnapshot(s,idb,local){guard(s.a);if(!mapEq(local,lsRead(Array.from(local.keys()),s.a)))return false;var now=(await dbAction(s.a,s.keys)).values;guard(s.a);return mapEq(idb,now)&&mapEq(local,lsRead(Array.from(local.keys()),s.a));}
function token(map,value){var h=Object.freeze({});map.set(h,value);return h;}
async function capture(selection){try{var a=account();if(!shape(selection,['wallpaper','icons'])||typeof selection.wallpaper!=='boolean'||!Array.isArray(selection.icons)||selection.icons.length>MAX_ITEMS||selection.icons.some(function(id){return !app(id);})||new Set(selection.icons).size!==selection.icons.length||!selection.wallpaper&&!selection.icons.length)fail('请选择壁纸或明确的图标项');
 if(selection.icons.length)authorize(selection.icons,await directory(a));var keys=(selection.wallpaper?[WALL]:[]).concat(selection.icons.map(function(id){return ICON+id;})),s=await snapshot(keys,a),parts={},assets=[],byId=new Map(),total=0;
 for(var k of keys){var data=dataOf(s.idb.get(k),s.local.get(k),s.tomb,k),id=null;if(data){var p=decodeDataURL(data,k===WALL?1800:256),blob=new g.Blob([p.bytes],{type:p.mime}),h=await hash(p.bytes,a);if(!byId.has(h)){await confirmDecode(blob,p.dims,a);total+=p.bytes.length;if(total>MAX_TOTAL||byId.size>=MAX_IMAGES)fail('作品图片总量超过12MiB/65张');byId.set(h,true);assets.push({id:h,mime:p.mime,size:p.bytes.length,blob:blob});}id=h;}
  if(k===WALL)parts.wallpaper={image:id};else{if(!parts.icons)parts.icons={items:[]};var f=id&&shapeOf(s.idb.get(k));parts.icons.items.push(Object.assign({appId:k.slice(ICON.length),image:id},f?{shape:f}:{}));}}
 if(!await compareSnapshot(s,s.idb,s.local))fail('采集期间桌面图片已更新，请重新选择');return ok({parts:parts,assets:assets,snapshot:token(captures,s)});
 }catch(e){return error(e);}}
async function verifyCapture(h){try{var s=captures.get(h);if(!s)fail('图片采集计划失效');if(!await compareSnapshot(s,s.idb,s.local))fail('采集后的桌面图片已被更改');return ok(true);}catch(e){return error(e);}}
async function prepareApply(parts,assets){try{var a=account(),v=validateParts(parts);if(!v.ok)fail(v.error);parts=v.value.parts;if(parts.icons)authorize(parts.icons.items.map(function(r){return r.appId;}),await directory(a));if(!Array.isArray(assets))fail('作品图片清单无效');var byId=new Map(),data=new Map(),limits=new Map(),total=0;if(parts.wallpaper&&parts.wallpaper.image)limits.set(parts.wallpaper.image,1800);if(parts.icons)parts.icons.items.forEach(function(r){if(r.image)limits.set(r.image,256);});
 for(var image of assets){if(!image||typeof image.id!=='string'||byId.has(image.id))fail('作品图片清单重复或无效');byId.set(image.id,image);}
 for(var id of v.value.imageIds){var image=byId.get(id);if(!image||!image.blob||image.mime!==image.blob.type||image.size!==image.blob.size)fail('作品缺少真实图片字节');var validated=await checkedBlob(image.blob,a,id,limits.get(id));total+=validated.size;if(total>MAX_TOTAL)fail('作品图片总量超过12MiB');data.set(id,validated.dataUrl);}
 var desired=new Map(),shapes=new Map();if(parts.wallpaper)desired.set(WALL,parts.wallpaper.image?data.get(parts.wallpaper.image):null);if(parts.icons)parts.icons.items.forEach(function(r){var key=ICON+r.appId;desired.set(key,r.image?data.get(r.image):null);if(r.shape)shapes.set(key,r.shape);});var keys=Array.from(desired.keys()),s=await snapshot(keys,a),nextIdb=new Map(),nextLocal=new Map(s.local),t=Object.assign({},s.tomb),iconChanged=false,now=Date.now();
 for(var k of keys){var url=desired.get(k),original=dataOf(s.idb.get(k),s.local.get(k),s.tomb,k);if(k.startsWith(ICON)&&(original!==(url||'')||shapeOf(s.idb.get(k))!==(shapes.get(k)||'')))iconChanged=true;nextIdb.set(k,url?{kind:'record',value:Object.assign({dataUrl:url,updatedAt:now},shapes.has(k)?{iconShape:shapes.get(k)}:{})}:null);nextLocal.set(k,null);if(url)delete t[k];else t[k]=now;}
 if(!same(t,s.tomb))nextLocal.set(TOMB,JSON.stringify(t));if(iconChanged)nextLocal.set(ACTIVE,null);s.nextIdb=nextIdb;s.nextLocal=nextLocal;s.written=false;s.lsWritten=new Set();s.committed=false;s.busy=false;s.parts=parts;
 return ok(token(plans,s));}catch(e){return error(e);}}
// Legacy marketplace outfits keep the original local URLs and saved preset IDs.
// They use the same account-scoped native CAS as portable works, without imposing
// the newer portable image format/size restrictions on pre-existing local images.
async function prepareLegacyApply(spec){try{
 var a=account(),desired=new Map(),sources=new Map(),hasWall=own.call(spec,'wallpaper'),hasIcons=own.call(spec,'icons');
 if(!obj(spec)||(!hasWall&&!hasIcons))fail('未选择桌面搭配');
 function add(k,value,kind){
  if(value&&typeof value==='object'&&typeof value.key==='string'&&value.key){
   if(kind==='wall'&&!/^market_outfit_wallpaper_[a-zA-Z0-9_-]+$/.test(value.key))fail('搭配壁纸已缺失或编号无效');
   if(kind==='icon'&&!value.key.startsWith('home_icon_preset_img_v1_'))fail('图标套装图片不完整');
   sources.set(k,value.key);desired.set(k,null);return;
  }
  if(value!=null&&value!==''&&(typeof value!=='string'||!/^data:image\//i.test(value)))fail('搭配图片格式无效');
  desired.set(k,value||null);
 }
 if(hasWall)add(WALL,spec.wallpaper,'wall');
 if(hasIcons){var icons=spec.icons;if(!obj(icons)||typeof icons.presetId!=='string'||!Array.isArray(icons.appIds)||icons.appIds.length>MAX_ITEMS||icons.appIds.some(function(id){return typeof id!=='string'||!APP.test(id);})||(!icons.presetId&&icons.appIds.length))fail('图标搭配数据不完整');
  var apps=await directory(a);guard(a);if(apps.length>MAX_ITEMS)fail('桌面图标数量超出安全应用范围');
  var live=new Set(apps.map(function(row){return row.id;})),retired=new Set(['app_beauty','app_admin_center','app_shopadmin']);
  // Legacy metadata stays intact; retired/private entrances are neither recreated
  // nor cleared. Unknown nonhistorical IDs fail instead of quietly losing images.
  if(icons.appIds.some(function(id){return !live.has(id)&&!retired.has(id);}))fail('图标套装包含已不存在的入口，请到桌面图标确认');
  var selected=new Set(icons.appIds);
  for(var row of apps){if(retired.has(row.id))continue;add(ICON+row.id,selected.has(row.id)?{key:'home_icon_preset_img_v1_'+icons.presetId+'_'+row.id}:null,'icon');}
 }
 var keys=Array.from(desired.keys()),allKeys=Array.from(new Set(keys.concat(Array.from(sources.values()))));
 var combined=await snapshot(allKeys,a);guard(a);
 for(var [target,sourceKey] of sources){var url=dataOf(combined.idb.get(sourceKey),combined.local.get(sourceKey),combined.tomb,sourceKey);if(!url||!/^data:image\//i.test(url))fail(target===WALL?'搭配壁纸已缺失':'图标套装图片不完整');desired.set(target,url);}
 var nextIdb=new Map(),nextLocal=new Map(combined.local),t=Object.assign({},combined.tomb),now=Date.now();
 for(var [k,url] of desired){var f=k.startsWith(ICON)&&shapeOf(combined.idb.get(sources.get(k)));nextIdb.set(k,url?{kind:'record',value:Object.assign({dataUrl:url,updatedAt:now},f?{iconShape:f}:{})}:null);nextLocal.set(k,null);if(url)delete t[k];else t[k]=now;}
 if(!same(t,combined.tomb))nextLocal.set(TOMB,JSON.stringify(t));
 if(hasIcons)nextLocal.set(ACTIVE,spec.icons.presetId||null);
 var s={a:a,keys:keys,local:combined.local,idb:new Map(keys.map(function(k){return [k,combined.idb.get(k)];})),tomb:combined.tomb,
 nextIdb:nextIdb,nextLocal:nextLocal,written:false,lsWritten:new Set(),committed:false,busy:false,parts:{wallpaper:hasWall,icons:hasIcons},
 checkKeys:allKeys,checkIdb:combined.idb,checkNextIdb:new Map(combined.idb)};
 for(var [k,v] of nextIdb)s.checkNextIdb.set(k,v);
 return ok(token(plans,s));
 }catch(e){return error(e);}}
async function verifyApply(h,phase){try{var s=plans.get(h);if(!s||!['before','after'].includes(phase||'before'))fail('桌面应用计划无效');var after=phase==='after';if(!await compareSnapshot(s,after?s.nextIdb:s.idb,after?s.nextLocal:s.local))fail('桌面素材或关联设置已被更改');return ok(true);}catch(e){return error(e);}}
function localWrite(k,value){if(value===null)g.localStorage.removeItem(k);else g.localStorage.setItem(k,value);if(g.localStorage.getItem(k)!==value)fail('本机设置写入后无法读回');}
async function rollbackInternal(s){var conflicts=[];try{guard(s.a);if(s.written){var r=await dbAction(s.a,s.keys,s.nextIdb,s.idb,true);conflicts.push.apply(conflicts,r.conflicts);s.written=r.conflicts.length>0;}guard(s.a);
 for(var k of Array.from(s.lsWritten).reverse()){try{var curr=g.localStorage.getItem(k);if(curr===s.local.get(k)){s.lsWritten.delete(k);continue;}if(curr!==s.nextLocal.get(k)){
    if(k!==TOMB){conflicts.push(k);continue;}
    // The tombstone map is shared by unrelated app assets. Restore only entries
    // that still equal this plan's values and never erase concurrent other keys.
    var currentT=tombstone(curr),beforeT=s.tomb,afterT=tombstone(s.nextLocal.get(TOMB)),badKeys=false,changed=false;
    for(var selected of s.keys){var curV=own.call(currentT,selected)?currentT[selected]:null,befV=own.call(beforeT,selected)?beforeT[selected]:null,aftV=own.call(afterT,selected)?afterT[selected]:null;if(curV===befV)continue;if(curV!==aftV){badKeys=true;continue;}if(befV===null)delete currentT[selected];else currentT[selected]=befV;changed=true;}
    if(changed){if(g.localStorage.getItem(k)!==curr){conflicts.push(k);continue;}localWrite(k,JSON.stringify(currentT));}if(badKeys){conflicts.push(k);continue;}s.lsWritten.delete(k);continue;
   }localWrite(k,s.local.get(k));s.lsWritten.delete(k);}catch(e){conflicts.push(k);}}s.committed=false;}catch(e){conflicts.push('account-or-db');}if(conflicts.length)return {ok:false,error:'部分桌面素材已被其他窗口修改或无法安全恢复，请检查当前外观',written:true};return ok(true);}
async function commitApply(h){var s=plans.get(h);if(!s||s.busy||s.committed||s.written||s.lsWritten.size)return error(Error('桌面应用计划不能重复提交'));s.busy=true;try{guard(s.a);if(!mapEq(s.local,lsRead(Array.from(s.local.keys()),s.a)))fail('桌面设置已被其他窗口更改');await dbAction(s.a,s.checkKeys||s.keys,s.checkIdb||s.idb,s.checkNextIdb||s.nextIdb,false);s.written=true;guard(s.a);if(!mapEq(s.local,lsRead(Array.from(s.local.keys()),s.a)))fail('桌面设置在保存期间已被更改');for(var k of s.local.keys()){var before=s.local.get(k),next=s.nextLocal.get(k);if(before===next)continue;guard(s.a);if(g.localStorage.getItem(k)!==before)fail('本机设置已被其他窗口更改');s.lsWritten.add(k);localWrite(k,next);}if(!await compareSnapshot(s,s.nextIdb,s.nextLocal))fail('桌面素材保存后读回不一致');s.committed=true;return ok(true);}catch(e){var touched=s.written||s.lsWritten.size>0,recovery=touched?await rollbackInternal(s):ok(true);return error(e,{written:touched&&!recovery.ok,recovered:recovery.ok});}finally{s.busy=false;}}
async function rollbackApply(h){var s=plans.get(h);if(!s||s.busy)return error(Error('桌面应用计划失效或正在保存'));s.busy=true;try{return await rollbackInternal(s);}finally{s.busy=false;}}
function notifyApply(h){try{var s=plans.get(h);if(!s)fail('桌面应用计划失效');guard(s.a);g.dispatchEvent(new g.CustomEvent('mao:desktop-theme-change',{detail:{wallpaper:!!s.parts.wallpaper,icons:!!s.parts.icons}}));return ok(true);}catch(e){return error(e);}}
g.MaoThemeDesktopAssets=Object.freeze({listApps:listApps,validateParts:validateParts,capture:capture,verifyCapture:verifyCapture,prepareApply:prepareApply,prepareLegacyApply:prepareLegacyApply,verifyApply:verifyApply,commitApply:commitApply,rollbackApply:rollbackApply,notifyApply:notifyApply});
})(typeof window==='undefined'?globalThis:window);
