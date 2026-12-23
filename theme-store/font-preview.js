/* The active app font is managed by MAOMAOFontRuntime, never by this preview.
   Only an actually visible specimen owns its temporary face/source. */
(function(g,d){
'use strict';
function create(root,readRecord,allowed){
 var items=new Map(),observer=null,frame=0,stopped=false,serial=0;
 function visible(el){if(stopped||d.hidden||!allowed()||!el.isConnected)return false;
  var a=root.getBoundingClientRect(),b=el.getBoundingClientRect();
  return b.width>0&&b.height>0&&b.bottom>Math.max(0,a.top)&&b.top<Math.min(g.innerHeight,a.bottom)&&b.right>Math.max(0,a.left)&&b.left<Math.min(g.innerWidth,a.right);}
 function release(el){var item=items.get(el);if(!item)return;items.delete(el);
  item.abort.abort();if(item.face)try{d.fonts.delete(item.face);}catch(_){}
  if(item.url)try{g.URL.revokeObjectURL(item.url);}catch(_){}
  el.style.removeProperty('font-family');}
 async function load(el){
  if(items.has(el)||!visible(el)||!g.FontFace||!g.URL||!d.fonts)return;
  var item={abort:new AbortController(),face:null,url:null};items.set(el,item);
  function alive(){return items.get(el)===item&&!item.abort.signal.aborted&&visible(el);}
  try{
   var record=await readRecord(el.dataset.fontSpecimen);
   if(!alive()||!record)return;
   var blob=record.type==='file'?(g.MAOMAOFontRuntime?.recordBlob?g.MAOMAOFontRuntime.recordBlob(record):record.blob):null;
   if(!blob&&record.url){
    var response=await g.fetch(record.url,{signal:item.abort.signal,mode:'cors',credentials:'same-origin'});
    if(!response.ok)throw Error('Font preview unavailable');blob=await response.blob();
   }
   if(!alive()||!blob)return;
   item.url=g.URL.createObjectURL(blob);
   var family='StorePreview_'+(++serial);
   item.face=new g.FontFace(family,'url("'+item.url+'")');
   var loaded=await item.face.load();
   if(!alive())return;
   d.fonts.add(loaded);el.style.fontFamily='"'+family+'",sans-serif';
  }catch(_){if(items.get(el)===item)release(el);}
  finally{
   if(items.get(el)===item&&item.url){g.URL.revokeObjectURL(item.url);item.url=null;}
   if(items.get(el)===item&&!alive())release(el);
  }
 }
 function update(el){if(visible(el))load(el);else release(el);}
 function scan(){frame=0;if(stopped||d.hidden||!allowed())return;root.querySelectorAll('[data-font-specimen]').forEach(update);}
 function queue(){if(!frame&&!stopped&&!d.hidden&&allowed())frame=g.requestAnimationFrame(scan);}
 function stop(){stopped=true;if(frame)g.cancelAnimationFrame(frame);frame=0;
  if(observer){observer.disconnect();observer=null;}
  root.removeEventListener('scroll',queue);g.removeEventListener('resize',queue);
  Array.from(items.keys()).forEach(release);}
 function bind(){stop();if(d.hidden||!allowed())return;stopped=false;
  if(typeof g.IntersectionObserver==='function'){observer=new g.IntersectionObserver(function(entries){entries.forEach(function(entry){update(entry.target);});},{root:root,threshold:0});
   root.querySelectorAll('[data-font-specimen]').forEach(function(el){observer.observe(el);});}
  else root.addEventListener('scroll',queue,{passive:true});
  g.addEventListener('resize',queue,{passive:true});queue();}
 return {bind:bind,stop:stop};
}
g.MaoStoreFontPreview={create:create};
})(window,document);
