(function(){'use strict';
 // The unqualified route is the approved editorial cover. The existing R7
 // workspace lives behind a chapter, or an explicit contextual editor return.
 var options=['overview','chat','desktop','assets','works'];
 var query=new URLSearchParams(location.search).get('area');
 var area=options.includes(query)?query:null;
 if(!area){try{
   var from=new URL(document.referrer);
   if(from.origin===location.origin){
     var path=from.pathname;
     if(/\/theme-studio\/(theme-studio|message-cards|widget-studio|works)\.html$|\/beauty\/beauty\.html$|\/settings\/(settings|appearance)\.html$/.test(path)){
       var last=sessionStorage.getItem('mao_workbench_editor_area_v2');
       if(options.includes(last))area=last;
     }
   }
 }catch(_){} }
 if(area) document.documentElement.dataset.workbenchDirectory='pending';
 document.addEventListener('DOMContentLoaded',function(){
   var cover=document.getElementById('workbenchCover');
   if(!area){
     cover.addEventListener('click',function(event){
       var summary=event.target.closest('summary[data-area]');
       if(!summary)return;
       event.preventDefault();
       location.href='workbench.html?area='+encodeURIComponent(summary.dataset.area);
     });
     return;
   }
   var directory=document.getElementById('workbenchDirectory');
   var coverStyle=document.getElementById('workbenchCoverStyle');
   var coverAtlas=document.getElementById('workbenchCoverAtlas');
   coverStyle.sheet.disabled=true;
   coverAtlas.media='not all';
   document.getElementById('workbenchDirectoryStyle').media='all';
   cover.replaceWith(directory.content.cloneNode(true));
   directory.remove();
   document.documentElement.dataset.workbenchDirectory='active';
   // Deferred editor runs before DOMContentLoaded, so initialize its unchanged
   // area selection after the directory has become the real document.
   window.MaoWorkbenchDirectory?.init(area);
 });
})();
