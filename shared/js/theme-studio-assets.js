/* THEME-STUDIO-002: image library adapter. Blobs live only in backed-up maomao-assets IDB.
   Values persisted in theme-studio v1 are validated assetIds (never base64/data URLs).
   Stable API: upload(file,slot), resolve(id), apply(shell,group,config); no cross-app effects. */
(function(global) {
  'use strict';
  if(global.MAOMAOThemeStudioAssets)return;
  var cardSlots=new Set(['redpacket','transfer','gift','family','voice','heart','file','music','location','anniversary','narration','poll','chain','card','todo','momentShare','gameResult'].map(function(k){return 'cards.'+k+'Image';}));
  var slots={
    'list.coverImage':{flag:'data-ts-list-cover',css:'--ts-list-cover-image'},
    'list.listImage':{flag:'data-ts-list-paper',css:'--ts-list-paper-image'},
    'detail.chatImage':{flag:'data-ts-detail-image',css:'--ts-detail-image'}
  };
  var leases=new WeakMap();
  var repo=null;
  function media(){
    if(!global.PhoneStorage || !global.PhoneStorage.MediaRepository) throw new Error('图片仓库未就绪');
    return repo || (repo=new global.PhoneStorage.MediaRepository());
  }
  function valid(id){return typeof id==='string'&&/^as_[A-Z2-7]{32}$/.test(id);}
  function decodeAndResize(file){
    return new Promise(function(resolve,reject){
      var src=URL.createObjectURL(file),img=new Image(),done=false;
      function close(){URL.revokeObjectURL(src);}
      img.onerror=function(){if(done)return;done=true;close();reject(new Error('图片无法读取，请换一张'));};
      img.onload=function(){
        if(done)return;done=true;close();
        try{
          var w=img.naturalWidth,h=img.naturalHeight;
          if(!w||!h||w*h>40000000)throw new Error('图片尺寸过大，请先缩小');
          var scale=Math.min(1,1600/Math.max(w,h));
          var canvas=document.createElement('canvas');
          canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
          var ctx=canvas.getContext('2d');
          if(!ctx)throw new Error('此浏览器暂不支持图片处理');
          ctx.drawImage(img,0,0,canvas.width,canvas.height);
          canvas.toBlob(function(blob){
            if(!blob||!blob.size||blob.size>3500000)reject(new Error('压缩图片失败或文件仍过大'));
            else resolve(blob);
          },'image/webp',.84);
        }catch(e){reject(e);}
      };
      img.src=src;
    });
  }
  function decorativeSlot(slot){return /^cards\.(myAvatarFrame|partnerAvatarFrame|myBubbleMotion|partnerBubbleMotion|(?:my|partner)(?:Bubble|Voice)(?:Sticker[12]|Slice))Image$/.test(slot);}
  async function decorationBytes(blob){if(typeof blob.arrayBuffer==='function')return new Uint8Array(await blob.arrayBuffer());return await new Promise(function(ok,no){var r=new FileReader();r.onload=function(){ok(new Uint8Array(r.result));};r.onerror=no;r.readAsArrayBuffer(blob);});}
  async function decorativeBlob(id){
    if(!valid(id))return null;var account=global.__MAO_ACCOUNT_SCOPE__,r=await media().getAsset(id),b=r?.value?.blob,a=r?.value?.asset;
    if(!r?.ok||!b||!a||a.mimeType!==b.type||a.size!==b.size||b.size>2*1024*1024||account!==global.__MAO_ACCOUNT_SCOPE__||account?.ready!==true)return null;
    var info=global.MaoMessageCardStyle?.decorationInfo(await decorationBytes(b),b.type);
    return info&&account===global.__MAO_ACCOUNT_SCOPE__?{blob:b,info:info}:null;
  }
  function avatarSlot(slot){return /^cards\.(myAvatarFrame|partnerAvatarFrame)Image$/.test(slot);}
  async function uploadDecorationDetails(file,slot){
    var account=global.__MAO_ACCOUNT_SCOPE__,frame=avatarSlot(slot);
    if(!decorativeSlot(slot)||!account?.ready||!file||!(frame?/^image\/(png|webp|gif|jpeg)$/:/^image\/(png|webp|gif)$/).test(file.type)||file.size>(frame&&file.type!=='image/gif'?8:2)*1024*1024)
      throw Error(frame?'请选择 8 MiB 以内的 PNG、JPG、WebP，或 2 MiB 以内的 GIF':'请选择 2 MiB 以内的 PNG、GIF 或 WebP 装饰图');
    var info=global.MaoMessageCardStyle?.decorationInfo(await decorationBytes(file),file.type,{staticSource:frame});
    if(!info||account!==global.__MAO_ACCOUNT_SCOPE__)throw Error('图片尺寸、动画或文件结构不受支持（静态最大4096像素，动画512像素、60帧及总帧像素限制）');
    if(/SliceImage$/.test(slot)&&(info.animated||!['image/png','image/webp'].includes(file.type)))throw Error('九宫格需要静态 PNG 或 WebP。动画请使用贴纸图层。');
    if(document.hidden)throw Error('请回到编辑页再上传');
    var prepared=await new Promise(function(ok,no){var url=URL.createObjectURL(file),img=new Image(),done=false,timer,canvas=null;
      function end(error,value){if(done)return;done=true;clearTimeout(timer);document.removeEventListener('visibilitychange',hidden);img.onload=img.onerror=null;img.removeAttribute('src');URL.revokeObjectURL(url);if(canvas){canvas.width=canvas.height=1;}error?no(error):ok(value);}
      function hidden(){if(document.hidden)end(Error('页面已隐藏，请重新选择图片'));}
      function normalize(){
        if(done)return;try{
          var w=img.naturalWidth,h=img.naturalHeight,rotated=file.type==='image/jpeg'&&w===info.height&&h===info.width;
          if(!(w===info.width&&h===info.height)&&!rotated)return end(Error('图片实际尺寸不符'));
          // Animated bytes retain their exact frame sequence and prior bounds.
          if(info.animated||!frame)return end(null,{blob:file,opaque:false,resized:false,width:w,height:h});
          var scale=Math.min(1,512/Math.max(w,h)),ow=Math.max(1,Math.round(w*scale)),oh=Math.max(1,Math.round(h*scale));
          canvas=document.createElement('canvas');canvas.width=ow;canvas.height=oh;
          var ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return end(Error('此浏览器暂不支持图片处理'));
          ctx.clearRect(0,0,ow,oh);ctx.drawImage(img,0,0,ow,oh);
          // Actual pixel alpha, not just the container flag. An opaque RGBA PNG
          // is still opaque. Never infer transparency from black/white color.
          var rgba=ctx.getImageData(0,0,ow,oh).data,opaque=true;
          for(var i=3;i<rgba.length;i+=4){if(rgba[i]<255){opaque=false;break;}}
          // Small PNG/GIF/WebP can remain bit-for-bit original.
          if(scale===1&&file.size<=2*1024*1024&&file.type!=='image/jpeg')return end(null,{blob:file,opaque:opaque,resized:false,width:ow,height:oh});
          // Opaque JPEG stays JPEG, with orientation baked in. All other
          // resized static images use PNG so the full alpha plane is retained.
          var type=file.type==='image/jpeg'?'image/jpeg':'image/png';
          canvas.toBlob(function(blob){if(done)return;if(!blob||!blob.size||blob.type!==type||blob.size>2*1024*1024)return end(Error('图片缩小后仍超出装饰图限制'));
            end(null,{blob:blob,opaque:opaque,resized:scale<1,width:ow,height:oh});
          },type,.94);
        }catch(e){end(e);}
      }
      document.addEventListener('visibilitychange',hidden);
      img.onload=function(){Promise.resolve(img.decode?img.decode():null).then(normalize,function(){end(Error('图片无法真实解码'));});};
      img.onerror=function(){end(Error('图片无法读取'));};timer=setTimeout(function(){end(Error('图片读取超时'));},8000);img.src=url;
    });
    if(account!==global.__MAO_ACCOUNT_SCOPE__||account.ready!==true)throw Error('账号已切换');
    // Re-validate normalized bytes against the strict runtime limit. A static
    // source exception is never applied to stored/animated decoration assets.
    var normalized=global.MaoMessageCardStyle?.decorationInfo(await decorationBytes(prepared.blob),prepared.blob.type);
    if(!normalized||normalized.width!==prepared.width||normalized.height!==prepared.height||normalized.animated!==info.animated||account!==global.__MAO_ACCOUNT_SCOPE__)throw Error('图片处理校验失败，请重新选择图片');
    var result=await media().putBlob(prepared.blob,{type:'image',mimeType:prepared.blob.type,ownerType:'theme-studio',ownerId:slot,binaryStorage:'bytes-v1'});
    if(!result?.ok||!valid(result.value?.assetId)||account!==global.__MAO_ACCOUNT_SCOPE__)throw Error('装饰图片保存失败');
    return {assetId:result.value.assetId,opaque:prepared.opaque,resized:prepared.resized,width:prepared.width,height:prepared.height};
  }
  function uploadDecoration(file,slot){return uploadDecorationDetails(file,slot).then(function(result){return result.assetId;});}
  function upload(file,slot){
    if(decorativeSlot(slot))return uploadDecoration(file,slot);
    if(!Object.prototype.hasOwnProperty.call(slots,slot)&&!cardSlots.has(slot)&&!(typeof slot==='string'&&/^widgets\.cw_[a-f0-9]{24}\.image$/.test(slot)))return Promise.reject(new Error('未知的图片位置'));
    if(!file||!/^image\/(?:png|jpeg|webp)$/.test(file.type||''))return Promise.reject(new Error('请导入 PNG、JPG 或 WebP 图片'));
    if(file.size>8*1024*1024)return Promise.reject(new Error('原图片最多 8MB'));
    return decodeAndResize(file).then(function(blob){
      return media().putBlob(blob,{type:'image',mimeType:blob.type,
        ownerType:'theme-studio',ownerId:slot,binaryStorage:'bytes-v1'});
    }).then(function(result){
      if(!result || !result.ok || !valid(result.value && result.value.assetId))
        throw new Error('图片写入失败，请检查手机存储空间');
      return result.value.assetId;
    });
  }
  function resolve(id){
    if(!valid(id))return Promise.resolve(null);
    try{return media().toObjectUrl(id).then(function(result){
      return result && result.ok ? result.value : null;
    }).catch(function(){return null;});}
    catch(e){return Promise.resolve(null);}
  }
  function apply(shell,group,values,onMissing){
    if(!shell||!shell.style)return;
    var map=leases.get(shell);
    if(!map){map={};leases.set(shell,map);}
    Object.keys(slots).forEach(function(slot){
      if(slot.indexOf(group+'.')!==0)return;
      var config=slots[slot],key=slot.split('.')[1],id=values&&values[key];
      var previous=map[slot];
      if(previous&&previous.id===id)return;
      if(previous&&previous.revoke)previous.revoke();
      var entry={id:id||'',generation:(previous?.generation||0)+1};
      map[slot]=entry;
      shell.removeAttribute(config.flag);
      shell.style.removeProperty(config.css);
      if(!valid(id))return;
      resolve(id).then(function(asset){
        if(map[slot]!==entry){if(asset)asset.revoke();return;}
        if(!asset){
          // A transient read failure must not mark this slot as loaded.
          delete map[slot];
          if(typeof onMissing==='function')onMissing();
          return;
        }
        entry.revoke=asset.revoke;
        var safe=asset.url.replace(/["\\]/g,'');
        shell.style.setProperty(config.css,'url("'+safe+'")');
        shell.setAttribute(config.flag,'1');
      });
    });
  }
  global.MAOMAOThemeStudioAssets={SLOTS:slots,upload:upload,uploadDecorationDetails:uploadDecorationDetails,resolve:resolve,decorativeBlob:decorativeBlob,apply:apply,valid:valid};
})(window);
