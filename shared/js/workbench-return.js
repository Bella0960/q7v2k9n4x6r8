/* Only a workbench-linked existing page changes its Back destination. */
(function(){'use strict';if(new URLSearchParams(location.search).get('workbench')!=='1')return;
var path=location.pathname,selector=path.endsWith('/settings/appearance.html')?'#appBack':path.endsWith('/settings/font-settings.html')?'a.back-btn':path.endsWith('/settings/icon-settings.html')?'button.back-btn':path.endsWith('/desktop/widgets.html')?'button.back-btn':null;
if(!selector)return;function init(){var back=document.querySelector(selector);if(!back)return;back.setAttribute('aria-label','返回美化工作台');if(back.tagName==='A')back.href='../theme-studio/workbench.html';else back.addEventListener('click',function(event){event.preventDefault();event.stopImmediatePropagation();location.href='../theme-studio/workbench.html';},true);}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();})();
