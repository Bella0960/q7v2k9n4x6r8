/* Live Photo local pair. No video is fetched or uploaded by this module. */
(function(g){
  'use strict';
  const MAX=12*1024*1024, IMAGE_MAX=8*1024*1024;
  const VIDEO=/^video\/(mp4|quicktime)$/, IMAGE=/^image\/(jpeg|png|webp)$/;
  function container(bytes){
    if(!(bytes instanceof Uint8Array)||bytes.length<32||bytes.length>MAX)return false;
    const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    let p=0,ftyp=false,moov=false,mdat=false,boxes=0;
    while(p<bytes.length&&++boxes<=4096){
      if(bytes.length-p<8)return false;
      let n=d.getUint32(p),head=8;
      const t=String.fromCharCode(...bytes.subarray(p+4,p+8));
      if(n===1){if(bytes.length-p<16||d.getUint32(p+8)!==0)return false;n=d.getUint32(p+12);head=16;}
      if(n===0){if(t!=='mdat')return false;n=bytes.length-p;}
      if(n<head||n>bytes.length-p)return false;
      if(t==='ftyp'){if(p!==0||n<head+8||(n-head)%4!==0)return false;ftyp=true;}
      if(t==='moov')moov=n>head;
      if(t==='mdat')mdat=n>head;
      p+=n;
    }
    return p===bytes.length&&ftyp&&moov&&mdat;
  }
  // Android Motion Photo 1.0, restricted to the standard two-resource JPEG
  // container (no legacy MicroVideoOffset, extended XMP, gainmap or HEIF).
  // https://developer.android.com/media/platform/motion-photo-format
  const XMP_HEADER='http://ns.adobe.com/xap/1.0/\0', XMP_EXTENSION='http://ns.adobe.com/xmp/extension/\0';
  const RDF='http://www.w3.org/1999/02/22-rdf-syntax-ns#';
  const CAMERA='http://ns.google.com/photos/1.0/camera/';
  const DIRECTORY='http://ns.google.com/photos/1.0/container/';
  const ITEM='http://ns.google.com/photos/1.0/container/item/';
  const parsedPairs=new WeakMap();
  const MAX_PADDING=65535;
  function starts(bytes,start,end,ascii){
    if(end-start<ascii.length)return false;
    for(let i=0;i<ascii.length;i++)if(bytes[start+i]!==ascii.charCodeAt(i))return false;
    return true;
  }
  // JPEG segments are length delimited. Once in entropy-coded data, skip
  // FF00 stuffed bytes and RST0-7; handle additional scans/segments normally.
  // Do not search raw bytes for FFD9 (APP1/EXIF can contain that sequence).
  function jpegBoundary(bytes){
    if(bytes.length<4||bytes[0]!==255||bytes[1]!==216)throw Error('MOTION_JPEG_REQUIRED');
    let p=2,entropy=false,sawScan=false,packet=null,segments=0;
    while(p<bytes.length&&p<=IMAGE_MAX&&++segments<=65536){
      if(entropy){
        while(p<bytes.length&&p<=IMAGE_MAX&&bytes[p]!==255)p++;
        if(p>=bytes.length||p>IMAGE_MAX)break;
      }else if(bytes[p]!==255)throw Error('MOTION_JPEG_MARKER');
      while(p<bytes.length&&bytes[p]===255)p++;
      if(p>=bytes.length||p>IMAGE_MAX)break;
      const marker=bytes[p++];
      if(entropy&&(marker===0||(marker>=208&&marker<=215)))continue;
      entropy=false;
      if(marker===217){if(!sawScan||!packet)throw Error('MOTION_XMP_REQUIRED');return {end:p,packet};}
      // SOI, stuffed zero, standalone restart/interrupt markers are not
      // ordinary length-bearing segments outside an entropy scan.
      if(marker===216||marker===0||marker===1||(marker>=208&&marker<=215)||p+2>bytes.length)throw Error('MOTION_JPEG_MARKER');
      const len=(bytes[p]<<8)|bytes[p+1],start=p+2,end=p+len;
      if(len<2||end>bytes.length||end>IMAGE_MAX)throw Error('MOTION_JPEG_LENGTH');
      if(marker===225){
        if(starts(bytes,start,end,XMP_EXTENSION))throw Error('MOTION_EXTENDED_XMP_UNSUPPORTED');
        if(starts(bytes,start,end,XMP_HEADER)){
          if(packet)throw Error('MOTION_DUPLICATE_XMP');
          packet=bytes.subarray(start+XMP_HEADER.length,end);
          if(!packet.length)throw Error('MOTION_XMP_REQUIRED');
        }
      }
      p=end;
      if(marker===218){sawScan=true;entropy=true;}
    }
    throw Error('MOTION_EOI_REQUIRED');
  }
  function oneChild(parent,ns,name){
    const list=Array.from(parent.children);
    if(list.length!==1||list[0].namespaceURI!==ns||list[0].localName!==name)throw Error('MOTION_DIRECTORY');
    return list[0];
  }
  function intAttr(value,max,optional=false){
    if(value===null&&optional)return 0;
    if(value===null||!/^\d{1,9}$/.test(value))throw Error('MOTION_ITEM_LENGTH');
    const n=Number(value);if(!Number.isSafeInteger(n)||n>max)throw Error('MOTION_ITEM_LENGTH');return n;
  }
  function xmpDirectory(packet){
    const xml=new TextDecoder('utf-8',{fatal:true}).decode(packet);
    if(/<!\s*(?:DOCTYPE|ENTITY)/i.test(xml))throw Error('MOTION_XML_UNSAFE');
    const doc=new DOMParser().parseFromString(xml,'application/xml');
    if(doc.getElementsByTagNameNS('*','parsererror').length||doc.doctype)throw Error('MOTION_XML_INVALID');
    const rdfRoots=Array.from(doc.getElementsByTagNameNS(RDF,'RDF'));if(rdfRoots.length!==1)throw Error('MOTION_DIRECTORY');
    const rdf=rdfRoots[0],descriptions=Array.from(rdf.children).filter(x=>x.namespaceURI===RDF&&x.localName==='Description');
    const flags=descriptions.filter(x=>x.hasAttributeNS(CAMERA,'MotionPhoto'));
    const versions=descriptions.filter(x=>x.hasAttributeNS(CAMERA,'MotionPhotoVersion'));
    if(flags.length!==1||versions.length!==1||flags[0].getAttributeNS(CAMERA,'MotionPhoto')!=='1'||versions[0].getAttributeNS(CAMERA,'MotionPhotoVersion')!=='1')throw Error('MOTION_CAMERA_FLAG');
    const directories=Array.from(doc.getElementsByTagNameNS(DIRECTORY,'Directory'));
    if(directories.length!==1||!descriptions.includes(directories[0].parentElement))throw Error('MOTION_DIRECTORY');
    const seq=oneChild(directories[0],RDF,'Seq'),rows=Array.from(seq.children);
    if(rows.length!==2||rows.some(row=>row.namespaceURI!==RDF||row.localName!=='li'))throw Error('MOTION_UNSUPPORTED_ITEMS');
    const primary=oneChild(rows[0],DIRECTORY,'Item'),motion=oneChild(rows[1],DIRECTORY,'Item');
    if(primary.getAttributeNS(ITEM,'Semantic')!=='Primary'||primary.getAttributeNS(ITEM,'Mime')!=='image/jpeg'||
       motion.getAttributeNS(ITEM,'Semantic')!=='MotionPhoto'||motion.getAttributeNS(ITEM,'Mime')!=='video/mp4'||
       motion.hasAttributeNS(ITEM,'Padding')||intAttr(primary.getAttributeNS(ITEM,'Length'),IMAGE_MAX,true)!==0)throw Error('MOTION_UNSUPPORTED_ITEMS');
    const padding=intAttr(primary.getAttributeNS(ITEM,'Padding'),MAX_PADDING,true),size=intAttr(motion.getAttributeNS(ITEM,'Length'),MAX);
    if(size<32)throw Error('MOTION_EMPTY_VIDEO');return {padding,size};
  }
  // Verify the motion resource actually contains a video track, not just
  // an audio MP4, a plausible ftyp suffix, or arbitrary moov and mdat names.
  function hasVideoTrack(bytes){
    if(!container(bytes))return false;
    const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    function boxes(start,end,top=false){
      let p=start,items=[];
      while(p<end){
        if(items.length>=4096||end-p<8)return null;
        let n=d.getUint32(p),head=8;
        const type=String.fromCharCode(...bytes.subarray(p+4,p+8));
        if(n===1){if(end-p<16||d.getUint32(p+8)!==0)return null;n=d.getUint32(p+12);head=16;}
        if(n===0){if(!top||type!=='mdat')return null;n=end-p;}
        if(n<head||n>end-p)return null;
        items.push({type,start:p+head,end:p+n});p+=n;
      }
      return p===end?items:null;
    }
    const top=boxes(0,bytes.length,true),movies=top?.filter(b=>b.type==='moov');
    if(!movies||movies.length!==1||top.filter(b=>b.type==='ftyp').length!==1)return false;
    const movie=boxes(movies[0].start,movies[0].end);if(!movie)return false;
    let found=false;
    for(const trak of movie.filter(b=>b.type==='trak')){
      const children=boxes(trak.start,trak.end);if(!children)return false;
      for(const mdia of children.filter(b=>b.type==='mdia')){
        const media=boxes(mdia.start,mdia.end);if(!media)return false;
        for(const handler of media.filter(b=>b.type==='hdlr')){
          if(handler.end-handler.start>=12&&String.fromCharCode(...bytes.subarray(handler.start+8,handler.start+12))==='vide')found=true;
        }
      }
    }
    return found;
  }
  async function splitMotion(file,guard){
    guard=typeof guard==='function'?guard:()=>true;
    if(!(file instanceof Blob)||(file.type&&file.type!=='image/jpeg')||file.size<32||file.size>IMAGE_MAX+MAX+MAX_PADDING||!guard())throw Error('MOTION_JPEG_REQUIRED');
    const bytes=new Uint8Array(await file.arrayBuffer());if(!guard())throw Error('LIVE_DECODE_OR_STALE');
    const jpeg=jpegBoundary(bytes),xmp=xmpDirectory(jpeg.packet);
    const start=file.size-xmp.size;
    if(jpeg.end>IMAGE_MAX||start!==jpeg.end+xmp.padding||start<jpeg.end||!hasVideoTrack(bytes.subarray(start)))throw Error('MOTION_CONTAINER_MISMATCH');
    // This strict two-resource reader does not accept opaque extra media as
    // padding. Zero padding is supported; unusual vendor data uses the manual pair.
    for(let i=jpeg.end;i<start;i++)if(bytes[i]!==0)throw Error('MOTION_PADDING_UNSUPPORTED');
    if(!guard())throw Error('LIVE_DECODE_OR_STALE');
    const photo=file.slice(0,jpeg.end,'image/jpeg'),clip=file.slice(start,file.size,'video/mp4');
    parsedPairs.set(photo,clip);
    return {photo,clip};
  }
  async function prepareMotion(file,guard){
    const pair=await splitMotion(file,guard);
    return prepare(pair.photo,pair.clip,guard);
  }
  function decode(blob,video,guard){
    return new Promise((resolve,reject)=>{
      const el=video?document.createElement('video'):new Image(),u=URL.createObjectURL(blob);
      let done=false;
      const finish=(ok,data)=>{if(done)return;done=true;clearTimeout(timer);document.removeEventListener("visibilitychange",hidden);window.removeEventListener("pagehide",cancel);el.onload=el.onloadeddata=el.onerror=null;
        if(video){el.pause();el.removeAttribute('src');el.load()}else el.removeAttribute('src');
        URL.revokeObjectURL(u);if(ok&&guard())resolve(data);else reject(Error('LIVE_DECODE_OR_STALE'));};
      const cancel=()=>finish(false),hidden=()=>{if(document.hidden)cancel()};
      const timer=setTimeout(cancel,8000);document.addEventListener("visibilitychange",hidden);window.addEventListener("pagehide",cancel);
      el.onerror=()=>finish(false);
      if(video){el.preload='auto';el.muted=true;el.playsInline=true;el.onloadeddata=()=>{
        const ms=Math.round(el.duration*1000);finish(Number.isFinite(ms)&&ms>=500&&ms<=6000&&el.videoWidth>0&&el.videoHeight>0&&el.videoWidth*el.videoHeight<=12000000,ms);
      };}else el.onload=()=>finish(el.naturalWidth>0&&el.naturalHeight>0&&el.naturalWidth*el.naturalHeight<=32000000,true);
      el.src=u;
    });
  }
  async function prepare(photo,clip,guard){
    guard=typeof guard==='function'?guard:()=>true;
    if(!(photo instanceof Blob)||!IMAGE.test(photo.type)||photo.size<1||photo.size>IMAGE_MAX||
       !(clip instanceof Blob)||!VIDEO.test(clip.type)||clip.size<1||clip.size>MAX||!guard())throw Error('LIVE_INVALID_PAIR');
    if(!container(new Uint8Array(await clip.arrayBuffer()))||!guard())throw Error('LIVE_INVALID_CONTAINER');
    await decode(photo,false,guard);
    const durationMs=await decode(clip,true,guard);
    return {photo,clip,durationMs,mime:clip.type,source:parsedPairs.get(photo)===clip?'android-motion-jpeg-v1':'paired-files'};
  }
  function descriptor(x){
    return !!x&&x.version===1&&/^as_[A-Z2-7]{32}$/.test(x.videoAssetId||'')&&
      Number.isInteger(x.durationMs)&&x.durationMs>=500&&x.durationMs<=6000&&VIDEO.test(x.mime||'')&&(x.source==='paired-files'||(x.source==='android-motion-jpeg-v1'&&x.mime==='video/mp4'));
  }
  g.MaoLivePhoto=Object.freeze({prepare,prepareMotion,splitMotion,descriptor,container});
})(window);
