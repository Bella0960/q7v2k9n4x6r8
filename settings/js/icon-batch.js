// Desktop batch icon preparation. No storage writes are performed here.
(function (root) {
  'use strict';
  var limits = Object.freeze({files:64, fileBytes:8*1024*1024, totalBytes:64*1024*1024, pixels:40000000, edge:8192, outputBytes:12*1024*1024});
  var supported = /\.(png|jpe?g|webp)$/i;
  function inferTarget(filename, apps) {
    if (!supported.test(filename)) return '';
    var stem = filename.replace(supported,'').normalize('NFC').trim();
    var ids = apps.filter(function(a){return a.id === stem.toLowerCase();});
    if (ids.length === 1) return ids[0].id;
    var names = apps.filter(function(a){return a.name.normalize('NFC').trim() === stem;});
    return names.length === 1 ? names[0].id : '';
  }
  function validateFiles(files) {
    if (!files.length || files.length > limits.files) throw new Error('请选择 1–64 张图标图片');
    var total = 0;
    files.forEach(function(f){
      if (!supported.test(f.name) || (f.type && !/^image\/(png|jpeg|webp)$/.test(f.type))) throw new Error(f.name+'：仅支持 PNG、JPEG、WebP');
      if (!f.size || f.size > limits.fileBytes) throw new Error(f.name+'：单张图片不得超过 8 MB');
      total += f.size;
    });
    if (total > limits.totalBytes) throw new Error('一次上传不得超过 64 MB');
  }
  function validateTargets(rows, apps) {
    var allowed = new Set(apps.map(function(a){return a.id;})), seen = new Set();
    if (!rows.length) return '请先选择图片';
    for (var row of rows) {
      if (!allowed.has(row.target)) return '请为每张图片选择对应应用';
      if (seen.has(row.target)) return '同一个应用不能重复选择';
      seen.add(row.target);
    }
    return '';
  }
  function validSignature(bytes, name) {
    var type = name.toLowerCase().match(supported);
    if (!type || bytes.length < 12) return false;
    if (type[1] === 'png') return [137,80,78,71,13,10,26,10].every(function(b,i){return bytes[i]===b;});
    if (type[1] === 'jpg' || type[1] === 'jpeg') return bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
    return [82,73,70,70].every(function(b,i){return bytes[i]===b;}) && [87,69,66,80].every(function(b,i){return bytes[8+i]===b;});
  }
  function compress(file, isCurrent, signal) {
    return file.slice(0,12).arrayBuffer().then(function(data){
      if (!isCurrent()) throw new Error('已取消');
      if (!validSignature(new Uint8Array(data),file.name)) throw new Error(file.name+'：图片格式无效');
      return new Promise(function(resolve,reject){
        var url = URL.createObjectURL(file), img = new Image(), done=false;
        function finish(err,result) {
          if (done) return; done=true;
          clearTimeout(timer); if(signal)signal.removeEventListener('abort',abort); img.onload=img.onerror=null; img.src=''; URL.revokeObjectURL(url);
          if (err) reject(err); else resolve(result);
        }
        function abort(){finish(new Error('已取消'));}
        var timer=setTimeout(function(){finish(new Error(file.name+'：读取超时'));},15000);
        img.onerror=function(){finish(new Error(file.name+'：无法读取图片'));};
        img.onload=function(){
          var canvas;
          try {
            if (!isCurrent()) throw new Error('已取消');
            var w=img.naturalWidth,h=img.naturalHeight;
            if (!w || !h || w>limits.edge || h>limits.edge || w*h>limits.pixels) throw new Error(file.name+'：图片尺寸过大或无效');
            var scale=Math.min(1,256/Math.max(w,h));
            canvas=document.createElement('canvas');
            canvas.width=Math.max(1,Math.round(w*scale)); canvas.height=Math.max(1,Math.round(h*scale));
            var ctx=canvas.getContext('2d');
            if (!ctx) throw new Error('当前浏览器无法处理图片');
            ctx.fillStyle='#fff'; ctx.fillRect(0,0,canvas.width,canvas.height);
            ctx.drawImage(img,0,0,canvas.width,canvas.height);
            var result=canvas.toDataURL('image/jpeg',0.82);
            if (result.indexOf('data:image/jpeg;base64,')!==0) throw new Error(file.name+'：图片转换失败');
            finish(null,result);
          } catch(error){finish(error);}
          finally { if(canvas){canvas.width=0;canvas.height=0;} }
        };
        if(signal){if(signal.aborted){abort();return;}signal.addEventListener('abort',abort,{once:true});}
        img.src=url;
      });
    });
  }
  async function prepare(rows, apps, isCurrent, progress, compressor, signal) {
    validateFiles(rows.map(function(r){return r.file;}));
    var error=validateTargets(rows,apps);
    if(error) throw new Error(error);
    compressor=compressor||compress;
    var entries=[], bytes=0;
    for(var i=0;i<rows.length;i++){
      if(!isCurrent())throw new Error('已取消');
      if(progress)progress(i,rows.length);
      var result=await compressor(rows[i].file,isCurrent,signal);
      if(!isCurrent())throw new Error('已取消');
      if(!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(result))throw new Error('图片转换失败');
      bytes+=result.length;
      if(bytes>limits.outputBytes)throw new Error('转换后的图标总量超过限制，请减少本批图片');
      entries.push({key:'home_icon_img_'+rows[i].target,dataUrl:result});
    }
    return entries;
  }
  root.MaoIconBatch={limits:limits,inferTarget:inferTarget,validateFiles:validateFiles,validateTargets:validateTargets,validSignature:validSignature,prepare:prepare};
})(typeof window!=='undefined'?window:globalThis);
