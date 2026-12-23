/* Intent-locked, accessible editor range controls. Draft updates only; no timers or storage. */
(function(global){'use strict';
var controllers=new WeakMap(),active=new Set(),styled=false;
function setup(){
 if(styled)return;styled=true;
 var style=document.createElement('style');style.textContent='.wb-safe-slider{display:grid;grid-template-columns:minmax(0,1fr) 48px;align-items:center;gap:10px;width:100%;min-width:0;box-sizing:border-box}.wb-safe-track{display:block;position:relative;min-width:0;height:38px;touch-action:pan-y;cursor:pointer;user-select:none;-webkit-user-select:none}.wb-safe-line,.wb-safe-fill{position:absolute;left:0;top:50%;height:1px;background:#c6c6c6;transform:translateY(-50%);pointer-events:none}.wb-safe-line{right:0}.wb-safe-fill{background:#888;width:0}.wb-safe-thumb{position:absolute;top:50%;left:0;width:9px;height:9px;background:#222;border-radius:50%;transform:translate(-50%,-50%);pointer-events:none}.wb-safe-track input[type=range]{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;opacity:0!important;pointer-events:none!important;margin:0!important;padding:0!important}.wb-safe-track:focus-within .wb-safe-thumb{outline:1px solid #777;outline-offset:3px}.wb-safe-slider .wb-safe-value{display:block;min-width:0;width:100%;box-sizing:border-box;border:0!important;border-bottom:1px solid #c6c6c6!important;border-radius:0!important;background:transparent!important;color:#333!important;text-align:right;font:12px/1.5 "Courier New",monospace!important;padding:7px 0!important;box-shadow:none!important;appearance:textfield;-moz-appearance:textfield}.wb-safe-value:focus{outline:none!important;border-bottom-color:#333!important;box-shadow:none!important}.wb-safe-value::-webkit-outer-spin-button,.wb-safe-value::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}';
 document.head.append(style);
 function cancelAll(){Array.from(active).forEach(function(fn){fn();});}
 global.addEventListener('pagehide',cancelAll);document.addEventListener('visibilitychange',function(){if(document.hidden)cancelAll();});
}
function install(input){
 if(!input||input.type!=='range')return null;if(controllers.has(input))return controllers.get(input);setup();
 var shell=document.createElement('span');shell.className='wb-safe-slider';var track=document.createElement('span');track.className='wb-safe-track';
 var line=document.createElement('span'),fill=document.createElement('span'),thumb=document.createElement('span');line.className='wb-safe-line';fill.className='wb-safe-fill';thumb.className='wb-safe-thumb';
 var numeric=document.createElement('input');numeric.type='number';numeric.className='wb-safe-value';numeric.inputMode='decimal';numeric.min=input.min||'0';numeric.max=input.max||'100';numeric.step=input.step||'1';numeric.setAttribute('aria-label',(input.getAttribute('aria-label')||input.labels&&input.labels[0]&&input.labels[0].textContent.trim()||'调节值')+' 精确输入');
 input.parentNode.insertBefore(shell,input);shell.append(track,numeric);track.append(input,line,fill,thumb);
 var gesture=null,min=Number(numeric.min),max=Number(numeric.max),rawStep=numeric.step,step=Number(rawStep)||1;
 function refresh(){var pct=max>min?100*(Number(input.value)-min)/(max-min):0;pct=Math.max(0,Math.min(100,pct));thumb.style.left=pct+'%';fill.style.width=pct+'%';if(document.activeElement!==numeric)numeric.value=input.value;numeric.disabled=input.disabled;}
 function update(n){if(!Number.isFinite(n))return;var before=input.value;input.value=String(Math.max(min,Math.min(max,n)));if(before!==input.value)input.dispatchEvent(new Event('input',{bubbles:true}));refresh();}
 function fromX(x){var r=track.getBoundingClientRect(),v=min+Math.max(0,Math.min(1,(x-r.left)/Math.max(r.width,1)))*(max-min);return rawStep==='any'?v:min+Math.round((v-min)/step)*step;}
 function cancel(){finish(null,true);}
 function finish(e,canceled){
  if(!gesture||e&&e.pointerId!==gesture.id)return;
  var g=gesture;gesture=null;active.delete(cancel);
  if(canceled){if(g.intent==='x')update(Number(g.original));}
  else if(g.intent==='x'||g.intent===null&&Math.hypot(e.clientX-g.x,e.clientY-g.y)<8){update(fromX(e.clientX));if(input.value!==g.original)input.dispatchEvent(new Event('change',{bubbles:true}));}
  try{if(track.hasPointerCapture(g.id))track.releasePointerCapture(g.id);}catch(_){}
 }
 track.addEventListener('pointerdown',function(e){if(gesture||input.disabled||!e.isPrimary||e.button!==0)return;gesture={id:e.pointerId,x:e.clientX,y:e.clientY,original:input.value,intent:null};active.add(cancel);if(e.pointerType==='mouse'){try{track.setPointerCapture(e.pointerId);}catch(_){};}});
 track.addEventListener('pointermove',function(e){var g=gesture;if(!g||g.id!==e.pointerId)return;var dx=Math.abs(e.clientX-g.x),dy=Math.abs(e.clientY-g.y);if(g.intent===null&&Math.max(dx,dy)>=8){g.intent=dx>dy*1.25?'x':'y';if(g.intent==='x')try{track.setPointerCapture(e.pointerId);}catch(_){};}if(g.intent==='x'){if(e.cancelable)e.preventDefault();update(fromX(e.clientX));}});
 track.addEventListener('pointerup',function(e){finish(e,false);});track.addEventListener('pointercancel',function(e){finish(e,true);});track.addEventListener('lostpointercapture',function(e){finish(e,true);});
 // A label may synthesize a range click after a tap; the original input remains keyboard-accessible.
 track.addEventListener('click',function(e){if(e.target!==input){e.preventDefault();}});
 numeric.addEventListener('change',function(){var n=numeric.valueAsNumber;if(!Number.isFinite(n)||n<min||n>max){numeric.value=input.value;return;}var before=input.value;update(n);numeric.value=input.value;if(before!==input.value)input.dispatchEvent(new Event('change',{bubbles:true}));});
 numeric.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();numeric.blur();}});
 input.addEventListener('input',refresh);input.addEventListener('change',refresh);refresh();
 var api={refresh:refresh,cancel:cancel};controllers.set(input,api);return api;
}
global.MaoWorkbenchSlider=Object.freeze({install:install,refresh:function(input){var c=controllers.get(input);if(c)c.refresh();},cancel:function(input){var c=controllers.get(input);if(c)c.cancel();}});
})(window);
