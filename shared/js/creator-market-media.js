/* Shared metadata-free, static PNG subset for opt-in QA creator resources.
 * No network, DOM, storage or account access; identical browser/Worker validator.
 * A valid image may still depict private data: explicit preview + author rights + moderation required.
 */
(function(g){'use strict';
if(g.MaoCreatorMarketMedia)return;
const MAX_IMAGE_BYTES=192*1024,MAX_TOTAL_BYTES=384*1024,MAX_IMAGES=8,MAX_PIXELS=1024*1024,MAX_PIXELS_TOTAL=3*1024*1024,MAX_INDEXED_PIXELS=512*512;
const MAX_PAYLOAD_BYTES=560*1024,MAX_DB_BYTES=8*1024*1024;
const AID=/^as_[A-Z2-7]{32}$/,HEX=/^[a-f0-9]{64}$/;
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),obj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const shape=(v,ks)=>obj(v)&&Object.keys(v).length===ks.length&&ks.every(k=>own(v,k));
const need=(ok,msg)=>{if(!ok)throw Error(msg);};
const err='仅支持无隐藏元数据的静态8位PNG图片，请重新导出PNG';
const u32=(b,i)=>b[i]*16777216+b[i+1]*65536+b[i+2]*256+b[i+3];
const pngSig=[137,80,78,71,13,10,26,10];
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function crc(b,start,end){let n=0xffffffff;for(let i=start;i<end;i++)n=(n>>>8)^crcTable[(n^b[i])&255];return (n^0xffffffff)>>>0;}
function encode(b){let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s);}
function decode(v,size){
 need(typeof v==='string'&&Number.isSafeInteger(size)&&size>0&&size<=MAX_IMAGE_BYTES&&v.length===4*Math.ceil(size/3)&&/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(v),'PNG 图片编码或大小无效');
 let s;try{s=atob(v);}catch{throw Error('图片编码无效');}need(s.length===size,'实际图片字节数不符');
 const b=Uint8Array.from(s,c=>c.charCodeAt(0));need(encode(b)===v,'图片编码不规范');return b;
}
function inspectPNG(b,maxSide=1024){
 need(b instanceof Uint8Array&&b.length<=MAX_IMAGE_BYTES&&b.length>=57&&pngSig.every((x,i)=>b[i]===x),err);
 let p=8,width,height,depth,color,bpp=0,phase=0,seen=new Set(),idat=[],size=0,palette=0;
 while(p+12<=b.length){
  const n=u32(b,p),t=String.fromCharCode(...b.subarray(p+4,p+8)),from=p+8,to=from+n;
  need(n<=MAX_IMAGE_BYTES&&to+4<=b.length&&crc(b,p+4,to)===u32(b,to),err);
  if(t==='IHDR'){
    need(p===8&&n===13&&phase===0,err);width=u32(b,from);height=u32(b,from+4);depth=b[from+8];color=b[from+9];
    bpp=({0:1,2:3,3:1,4:2,6:4})[color]||0;
    need(width>0&&height>0&&width<=maxSide&&height<=maxSide&&width*height<=MAX_PIXELS&&depth===8&&bpp&&(color!==3||width*height<=MAX_INDEXED_PIXELS)&&b[from+10]===0&&b[from+11]===0&&b[from+12]===0,err);phase=1;
  }else if(t==='PLTE'){
    need(phase===1&&!seen.has(t)&&[2,3,6].includes(color)&&n>=3&&n<=768&&n%3===0,err);palette=n/3;
  }else if(t==='tRNS'){
    need(phase===1&&!seen.has(t)&&((color===3&&palette&&n>=1&&n<=palette)||(color===0&&n===2&&b[from]===0)||(color===2&&n===6&&b[from]===0&&b[from+2]===0&&b[from+4]===0)),err);
  }else if(t==='sRGB'){
    need(phase===1&&!palette&&!seen.has(t)&&n===1&&b[from]<=3,err);
  }else if(t==='gAMA'){
    need(phase===1&&!palette&&!seen.has(t)&&n===4&&u32(b,from)===45455,err);
  }else if(t==='IDAT'){
    need((phase===1||phase===2)&&n>0&&(color!==3||palette),err);phase=2;size+=n;idat.push(b.subarray(from,to));need(idat.length<=128&&size<=MAX_IMAGE_BYTES,err);
  }else if(t==='IEND'){
    need(phase===2&&n===0&&to+4===b.length,err);phase=3;
  }else throw Error(err); // reject tEXt/zTXt/iTXt/eXIf/iCCP/pHYs, APNG, unknown chunks, nested formats
  seen.add(t);p=to+4;if(phase===3)break;
 }
 need(phase===3&&p===b.length,err);const compressed=new Uint8Array(size);let off=0;for(const c of idat){compressed.set(c,off);off+=c.length;}
 return {width,height,color,bpp,palette,compressed};
}
async function verifyInflate(image){
 need(typeof g.DecompressionStream==='function'&&typeof g.Blob==='function','当前环境不支持安全PNG校验');
 // Bound the decompressed pixel budget before consuming. Check every scanline/filter;
 // browsers perform a second real image decode before preview/import.
 const stride=image.width*image.bpp+1,expected=stride*image.height;
 const reader=new g.Blob([image.compressed]).stream().pipeThrough(new g.DecompressionStream('deflate')).getReader();
 let off=0,filter=0,previous=new Uint8Array(stride-1),row=new Uint8Array(stride-1);
 const paeth=(a,b,c)=>{const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;};
 try{for(;;){const {done,value}=await reader.read();if(done)break;need(off+value.length<=expected,err);
    if(image.color!==3){
      // RGB/gray/alpha samples need no reconstruction for structural validation;
      // scanline lengths are fixed, and checking the filter bytes is sufficient.
      // This avoids O(pixels*channels) JS on free-tier Worker CPU.
      for(let i=(stride-off%stride)%stride;i<value.length;i+=stride)need(value[i]<=4,err);
    }else for(let i=0;i<value.length;i++){
      const pos=(off+i)%stride,x=pos-1,v=value[i];if(pos===0){filter=v;need(filter<=4,err);continue;}
      const left=x>=image.bpp?row[x-image.bpp]:0,up=previous[x],ul=x>=image.bpp?previous[x-image.bpp]:0;
      row[x]=(v+(filter===1?left:filter===2?up:filter===3?Math.floor((left+up)/2):filter===4?paeth(left,up,ul):0))&255;
      if(image.color===3)need(row[x]<image.palette,err);
      if(pos===stride-1){const tmp=previous;previous=row;row=tmp;}
    }off+=value.length;
 }need(off===expected,err);}catch(e){try{await reader.cancel();}catch{}throw Error(err);}finally{reader.releaseLock();}
}
async function digest(bytes){
 need(g.crypto&&g.crypto.subtle,'图片完整性校验不可用');
 const d=new Uint8Array(await g.crypto.subtle.digest('SHA-256',bytes));let acc=0,bits=0,id='';
 for(let i=0;i<20;i++){acc=(acc<<8)|d[i];bits+=8;while(bits>=5){bits-=5;id+='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[(acc>>>bits)&31];}}
 return {id:'as_'+id,sha256:Array.from(d,x=>x.toString(16).padStart(2,'0')).join('')};
}
function fields(spec,v,refs,side){
 need(obj(spec)&&obj(v)&&Object.keys(v).length===Object.keys(spec).length&&Object.keys(spec).every(k=>own(v,k)),'样式参数不完整');
 for(const [k,f] of Object.entries(spec)){const x=v[k];
  if(f[0]==='color'&&typeof x==='string'&&/^#[0-9a-f]{6}$/i.test(x))continue;
  if(f[0]==='number'&&typeof x==='number'&&Number.isFinite(x)&&x>=f[2]&&x<=f[3])continue;
  if(f[0]==='choice'&&f[2].includes(x))continue;
  if(f[0]==='asset'&&typeof x==='string'&&(x===''||AID.test(x))){if(x)refs.set(x,Math.min(refs.get(x)||1024,side));continue;}
  throw Error('含不支持的样式字段或未声明素材');
 }
}
function parts(v,refs){
 const allowed=['list','detail','bubble','cards','wallpaper','icons'],out={};
 need(obj(v)&&Object.keys(v).length&&Object.keys(v).every(k=>allowed.includes(k)),'带图主题仅支持列表、详情、气泡、消息组件、壁纸与图标；字体、代码、个人组件文字及其他内容未开放');
 for(const k of Object.keys(v)){
   if(k==='list'||k==='detail'){
     const api=g.MAOMAOThemeStudio,spec=api?.SPECS[k];fields(spec,v[k],refs,1024);out[k]=api.clean(k,v[k]);
   }else if(k==='bubble'){
     const x=v[k],api=g.MaoBubbleStyle;need(shape(x,['values','extras'])&&obj(x.values)&&obj(x.extras)&&api,'气泡参数不完整');
     const val=api.normalize(x.values),ext=api.normalizeExtras(x.extras);
     need(val&&ext&&shape(x.values,Object.keys(val))&&shape(x.extras,Object.keys(ext)),'含未知气泡参数');out[k]={values:val,extras:ext};
   }else if(k==='cards'){
     const api=g.MaoMessageCardStyle;need(obj(v[k])&&Object.keys(v[k]).length>=1&&Object.keys(v[k]).length<=32&&api,'消息组件无效');out[k]={};
     for(const [kind,x] of Object.entries(v[k])){need(own(api.types,kind),'组件类型未开放');fields(api.types[kind].fields,x,refs,api.decoration(kind)?512:1024);const c=api.clean(kind,x);need(c,'组件数据无效');out[k][kind]=c;}
   }else{
     const api=g.MaoThemeDesktopAssets;need(api,'桌面素材验证器未就绪');const r=api.validateParts({[k]:v[k]});need(r.ok,'桌面素材格式无效');out[k]=r.value.parts[k];
     if(k==='wallpaper'){const x=out[k].image;if(x)refs.set(x,Math.min(refs.get(x)||1024,1024));}
     else for(const x of out[k].items)if(x.image)refs.set(x.image,Math.min(refs.get(x.image)||1024,256));
   }
 }
 return out;
}
function plan(category,v){
 const refs=new Map();let pack;
 if(category==='theme'){
   need(shape(v,['format','v','manifest','assets'])&&v.format==='mao-theme-package'&&v.v===2,'请使用带图主题原始导出文件');
   let m=v.manifest;need(shape(m,['id','name','createdAt','parts','assetIds'])&&typeof m.id==='string'&&/^tp_[a-f0-9]{32}$/.test(m.id)&&typeof m.name==='string'&&m.name.length<=60&&Number.isSafeInteger(m.createdAt)&&m.createdAt>0&&Array.isArray(m.assetIds),'作品索引不完整');
   // No original local ID/timestamp/name released: caller supplies approved title,
   // canonical ID generated from asset hashes after validation.
   const p=parts(m.parts,refs),expected=Array.from(refs.keys()).sort();
   need(expected.length>0&&expected.length===m.assetIds.length&&expected.every((id,i)=>m.assetIds[i]===id),'素材索引必须准确对应选中的分项');
   pack={format:v.format,v:2,manifest:{id:m.id,name:m.name,createdAt:m.createdAt,parts:p,assetIds:expected},assets:v.assets};
 }else if(category==='sticker'){
   need(shape(v,['format','v','assets'])&&v.format==='mao-sticker-pack'&&v.v===1&&Array.isArray(v.assets),'表情包格式无效');
   for(const a of v.assets){need(obj(a)&&AID.test(a.id),'表情素材索引错误');refs.set(a.id,512);}
   pack={format:v.format,v:1,assets:v.assets};
 }else throw Error('媒体类型未开放');
 need(Array.isArray(pack.assets)&&pack.assets.length>=1&&pack.assets.length<=MAX_IMAGES&&refs.size===pack.assets.length,'素材数量过多、重复或不完整');
 const seen=new Set(),images=[];let bytes=0,px=0,indexed=0;
 for(const a of pack.assets){
   need(shape(a,['id','mime','size','base64'])&&refs.has(a.id)&&!seen.has(a.id)&&a.mime==='image/png','仅接收无隐藏元数据静态PNG，拒绝链接/脚本/字体/未知字段');
   const b=decode(a.base64,a.size),p=inspectPNG(b,refs.get(a.id));seen.add(a.id);bytes+=b.length;px+=p.width*p.height;if(p.color===3)indexed+=p.width*p.height;
   need(bytes<=MAX_TOTAL_BYTES&&px<=MAX_PIXELS_TOTAL&&indexed<=MAX_INDEXED_PIXELS,'此套资源超过安全字节或像素额度');
   images.push({asset:{id:a.id,mime:a.mime,size:a.size,base64:a.base64},bytes:b,png:p});
 }
 return {pack,images,bytes};
}
async function validate(category,v,title){
 const x=plan(category,v);const full=[];
 for(const i of x.images){const hash=await digest(i.bytes);need(hash.id===i.asset.id&&HEX.test(hash.sha256),'PNG 图片编号与真实SHA256不符');await verifyInflate(i.png);full.push(hash.sha256);}
 const out=x.pack;out.assets=x.images.map(i=>i.asset);
 if(category==='theme'){
  // Remove local identifiers, creation dates and local title from the public file.
  // Recipient's real theme-package importer generates its own id on installation.
  need(typeof title==='string'&&title.length>=1&&title.length<=48,'公开主题名称无效');
  out.manifest.id='tp_'+full[0].slice(0,32);out.manifest.name=title;out.manifest.createdAt=1;
 }
 need(new TextEncoder().encode(JSON.stringify(out)).length<=MAX_PAYLOAD_BYTES,'媒体包超出服务器额度');
 return out;
}
async function makeStickerPack(files){
 need(Array.isArray(files)&&files.length>=1&&files.length<=MAX_IMAGES,'选择1至8个PNG文件');const assets=[];
 for(const file of files){need(file&&file.type==='image/png'&&file.size<=MAX_IMAGE_BYTES,'仅接收静态PNG');const b=new Uint8Array(await file.arrayBuffer());need(b.length===file.size,'PNG大小发生变化');const id=(await digest(b)).id;assets.push({id,mime:'image/png',size:b.length,base64:encode(b)});}
 return validate('sticker',{format:'mao-sticker-pack',v:1,assets});
}
g.MaoCreatorMarketMedia=Object.freeze({MAX_IMAGE_BYTES,MAX_TOTAL_BYTES,MAX_IMAGES,MAX_PAYLOAD_BYTES,MAX_DB_BYTES,inspectPNG,validate,makeStickerPack,digest});
})(typeof window==='undefined'?globalThis:window);
