(function(){'use strict';
  var options=['overview','chat','desktop','assets','works'];
  var initialized=false;
  function init(initialArea){
  if(initialized)return;
  var buttons=Array.from(document.querySelectorAll('.area-rail [data-area]'));
  var panels=Array.from(document.querySelectorAll('[data-area-panel]'));
  if(!buttons.length)return;
  initialized=true;
  var key='mao_workbench_editor_area_v2';
  function select(area,remember){
    if(!options.includes(area))area='overview';
    buttons.forEach(function(btn){btn.setAttribute('aria-pressed',String(btn.dataset.area===area));});
    panels.forEach(function(panel){panel.hidden=panel.dataset.areaPanel!==area;});
    if(remember)try{sessionStorage.setItem(key,area);}catch(_){}
  }
  document.addEventListener('click',function(event){
    var button=event.target.closest('[data-area], [data-select-area]');
    if(!button)return;
    select(button.dataset.area||button.dataset.selectArea,true);
  });
  var current='overview';
  try{current=sessionStorage.getItem(key)||current;}catch(_){}
  var requested=new URLSearchParams(location.search).get('area');
  select(options.includes(initialArea)?initialArea:options.includes(requested)?requested:current,options.includes(initialArea)||options.includes(requested));
  function visibility(){document.documentElement.classList.toggle('motion-hidden',document.hidden);}
  document.addEventListener('visibilitychange',visibility);
  window.addEventListener('pagehide',function(){document.documentElement.classList.add('motion-hidden');});
  window.addEventListener('pageshow',visibility);
  visibility();
  }
  window.MaoWorkbenchDirectory={init:init};
  init();
})();
