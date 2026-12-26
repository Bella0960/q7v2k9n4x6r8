/* Explicit image preview and real existing sticker-library import, scoped to current account. */
(function(g){'use strict';
const MEDIA=g.MaoCreatorMarketMedia;
const need=(ok,msg)=>{if(!ok)throw Error(msg);};
const data=a=>'data:image/png;base64,'+a.base64;
function session(){const s=g.__MAO_ACCOUNT_SCOPE__,m=g.document.querySelector('meta[name="mao-account-id"]');need(s?.ready===true&&m?.content===s.accountId,'账号未就绪');return {s,id:s.accountId};}
function guard(a){const n=session();need(a.s===n.s&&a.id===n.id,'账号已切换，操作取消');}
async function decodeAll(pack,a){
 for(const x of pack.assets){const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('浏览器不能解码此PNG'));img.src=data(x);});guard(a);
  need(img.naturalWidth>0&&img.naturalHeight>0&&img.naturalWidth<=1024&&img.naturalHeight<=1024,'PNG 像素尺寸错误');}
 return pack;
}
async function preview(category,pack,title,root){
 const a=session(),v=await MEDIA.validate(category,pack,title);await decodeAll(v,a);guard(a);
 const gallery=document.createElement('div');gallery.className='market-media-gallery';
 // Object-free static data URL; only bytes already validated. No arbitrary remote URLs.
 for(const x of v.assets){const img=document.createElement('img');img.alt='已校验PNG素材';img.src=data(x);img.style.cssText='width:100%;height:76px;object-fit:contain;border-radius:8px;background:#f5f5f5';gallery.append(img);}
 gallery.style.cssText='display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px';
 const desc=document.createElement('p');desc.textContent=(category==='theme'?'主题所选样式与PNG素材：':'表情包：')+v.assets.length+' 张。请检查所有图片不含私密信息。';
 root.replaceChildren(desc,gallery);if(category==='theme'){const details=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');summary.textContent='查看将公开的样式参数';pre.textContent=JSON.stringify(v.manifest.parts,null,2);pre.className='plain-preview';details.append(summary,pre);root.append(details);}
 return v;
}
function uuid(){return Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');}
function db(a){guard(a);return new Promise((resolve,reject)=>{
 const r=g.indexedDB.open('maomao-media-store',2);
 r.onupgradeneeded=()=>{try{guard(a);const d=r.result;if(!d.objectStoreNames.contains('wallpapers'))d.createObjectStore('wallpapers');if(!d.objectStoreNames.contains('audio'))d.createObjectStore('audio',{keyPath:'id'});}catch(e){r.transaction.abort();reject(e);}};
 r.onsuccess=()=>{try{guard(a);resolve(r.result);}catch(e){r.result.close();reject(e);}};
 r.onerror=()=>reject(Error('贴纸图片仓不可用'));r.onblocked=()=>reject(Error('图片仓升级被阻塞，请关闭其他窗口'));
 });}
function transaction(d,rows,remove=false){return new Promise((resolve,reject)=>{const tx=d.transaction('wallpapers','readwrite'),s=tx.objectStore('wallpapers');
 // add(), not put() ensures collisions never overwrite an existing private image.
 for(const r of rows)if(remove)s.delete(r.key);else s.add({dataUrl:r.dataUrl,updatedAt:Date.now()},r.key);
 tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error||Error('贴纸保存失败'));tx.onabort=()=>reject(tx.error||Error('贴纸保存失败'));
 });}
async function importSticker(item,payload){
 const a=session(),v=await MEDIA.validate('sticker',payload);await decodeAll(v,a);guard(a);
 const raw=localStorage.getItem('sticker_libraries'),libs=raw===null?[]:JSON.parse(raw);need(Array.isArray(libs),'原有贴纸库格式异常，未覆盖');
 if(libs.some(x=>x?.creatorMarketSource?.id===item.id))return '本机已收录此表情包，未重复创建。';
 const rows=v.assets.map((x,i)=>{const id='sticker_'+uuid();return {id,key:'sticker_media_'+id,dataUrl:data(x),desc:'共享表情 '+(i+1)};});
 const record={id:'lib_market_'+uuid(),name:String(item.title).slice(0,48),creatorMarketSource:{id:item.id,author:item.authorLabel,licenseVersion:item.licenseVersion},stickers:rows.map(r=>({id:r.id,mediaKey:r.key,img:'',desc:r.desc}))};
 const d=await db(a);let committed=false,metadata=false;try{guard(a);await transaction(d,rows);committed=true;guard(a);
  need(localStorage.getItem('sticker_libraries')===raw,'其他窗口修改了贴纸库，请重新导入');
  const encoded=JSON.stringify([...libs,record]);localStorage.setItem('sticker_libraries',encoded);metadata=localStorage.getItem('sticker_libraries')===encoded;need(metadata,'贴纸档案保存校验失败');guard(a);
  return '已收录到真实贴纸档案，可在聊天表情库中使用。';
 }catch(e){if(committed&&!metadata)try{await transaction(d,rows,true);}catch{throw Error('表情库写入未完成；暂存图片清理失败，原有贴纸记录未覆盖');}throw e;}finally{d.close();}
}
async function importTheme(item,payload){const a=session(),v=await MEDIA.validate('theme',payload,item.title);await decodeAll(v,a);guard(a);const r=await g.MaoThemePackage.importFile(new Blob([JSON.stringify(v)],{type:'application/json'}));guard(a);need(r.ok,r.error||'主题导入失败');return '已收录到本机作品档案，不会自动替换当前聊天。';}
g.MaoCreatorMarketMediaClient=Object.freeze({preview,importSticker,importTheme,decodeAll});
})(window);
