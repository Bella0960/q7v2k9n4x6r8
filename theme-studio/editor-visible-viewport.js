/* Scoped mobile editor shell: reuse the verified marketplace viewport approach. */
(function(){
  'use strict';
  var root=document.documentElement,viewport=window.visualViewport;
  // Only the two workbench editors opt in. Standalone pages are untouched.
  if(new URLSearchParams(location.search).get('workbench')!=='1')return;
  var mobile=window.matchMedia('(max-width:768px),(pointer:coarse)');
  var normalHeight=0,normalWidth=0,frame=0,fallback=0,observer=null,active=true;
  if(!viewport)root.setAttribute('data-wb-no-visual-viewport','');
  function setValue(key,value){value=Math.floor(value)+'px';if(root.style.getPropertyValue(key)!==value)root.style.setProperty(key,value);}
  function sync(){
    if(!active||document.hidden)return;
    if(!mobile.matches){normalHeight=normalWidth=0;root.removeAttribute('data-wb-ime');root.style.removeProperty('--wb-visible-height');root.style.removeProperty('--wb-visible-gap');return;}
    if(viewport&&viewport.scale&&Math.abs(viewport.scale-1)>.02)return;
    var layout=window.innerHeight||root.clientHeight;
    if(!viewport&&root.clientHeight>0)layout=Math.min(layout||root.clientHeight,root.clientHeight);
    var height=viewport?Math.min(viewport.height,layout||viewport.height):layout;
    if(!(height>0))return;
    var width=root.clientWidth||window.innerWidth;
    if(Math.abs(width-normalWidth)>12){normalWidth=width;normalHeight=0;}
    var input=document.activeElement;
    var editing=input&&(input.isContentEditable||/^(TEXTAREA|INPUT)$/.test(input.tagName)&&!/^(button|checkbox|color|file|hidden|radio|range|reset|submit)$/i.test(input.type));
    if(editing&&normalHeight-height>=120){root.setAttribute('data-wb-ime','');return;}
    root.removeAttribute('data-wb-ime');normalHeight=height;
    setValue('--wb-visible-height',height);
    setValue('--wb-visible-gap',Math.max(0,(root.clientHeight||layout||height)-height));
  }
  function clearPending(){if(frame)cancelAnimationFrame(frame);if(fallback)clearTimeout(fallback);frame=fallback=0;}
  function flush(){clearPending();sync();}
  function schedule(){if(!active||document.hidden||frame||fallback)return;frame=requestAnimationFrame(flush);
    // WebKit can stop delivering a visible viewport resize frame during
    // transitions. One bounded fallback, never ongoing resize polling.
    fallback=setTimeout(flush,120);}
  function suspend(){if(observer)observer.disconnect();clearPending();}
  function resume(){if(!active||document.hidden)return;if(observer)observer.observe(root);schedule();}
  sync();
  if(typeof ResizeObserver==='function'){observer=new ResizeObserver(schedule);if(!document.hidden)observer.observe(root);}
  window.addEventListener('resize',schedule);
  if(viewport)viewport.addEventListener('resize',schedule);
  document.addEventListener('DOMContentLoaded',schedule);
  document.addEventListener('focusout',schedule);
  window.addEventListener('pagehide',function(){active=false;suspend();});
  window.addEventListener('pageshow',function(){active=true;resume();});
  document.addEventListener('visibilitychange',function(){if(document.hidden)suspend();else resume();});
})();
