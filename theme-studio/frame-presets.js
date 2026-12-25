/* Original decorative art, rendered locally as transparent PNG only when chosen.
 * These are authored vector shapes, not external assets. No account writes here. */
(function(g){
'use strict';
var presets=[
 {id:'rose-ribbon',name:'雾粉缎带',art:'<circle cx="64" cy="64" r="46" fill="none" stroke="#fff" stroke-width="8"/><circle cx="64" cy="64" r="46" fill="none" stroke="#dba8b8" stroke-width="4"/><path d="M64 19C42 3 34 7 40 21C44 29 56 24 64 21C74 24 86 29 90 21C96 7 86 3 64 19Z" fill="#eed0d8" stroke="#bf8295" stroke-width="1.8" stroke-linejoin="round"/><path d="M59 26L51 36L62 32L65 23L72 36L78 31L69 23" fill="#e6b0c2" stroke="#bf8295" stroke-width="1.3"/><ellipse cx="65" cy="21" rx="5" ry="6" fill="#f7e6eb" stroke="#bf8295" stroke-width="1.4"/>'},
 {id:'pearl-circle',name:'珍珠白环',art:'<circle cx="64" cy="64" r="46" fill="none" stroke="#d9cacc" stroke-width="5"/><circle cx="64" cy="64" r="46" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-dasharray="1 9.3"/><path d="M29 93l-3 7-7 3 7 3 3 7 3-7 7-3-7-3Z" fill="#fff" stroke="#c7b4b8" stroke-width="1.4"/><circle cx="98" cy="29" r="5" fill="#fff" stroke="#c7b4b8" stroke-width="1.5"/>'},
 {id:'silver-star',name:'银灰星芒',art:'<circle cx="64" cy="64" r="46" fill="none" stroke="#f9f9f9" stroke-width="7"/><circle cx="64" cy="64" r="46" fill="none" stroke="#b1b4bb" stroke-width="3"/><path d="M99 9l4 12 12 4-12 4-4 12-4-12-12-4 12-4Z" fill="#f8f8fa" stroke="#9699a3" stroke-width="1.6" stroke-linejoin="round"/><path d="M25 91l3 7 7 3-7 3-3 7-3-7-7-3 7-3Z" fill="#fff" stroke="#9699a3" stroke-width="1.6"/><circle cx="110" cy="43" r="2.7" fill="#a0a2a9"/>'}
];
function uri(p){return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="384" height="384" viewBox="0 0 128 128">'+p.art+'</svg>');}
function file(p){return new Promise(function(resolve,reject){var img=new Image();img.onload=function(){try{var c=document.createElement('canvas');c.width=c.height=384;var ctx=c.getContext('2d');ctx.drawImage(img,0,0,384,384);c.toBlob(function(blob){if(!blob){reject(new Error('无法生成头像框'));return;}resolve(new File([blob],p.id+'.png',{type:'image/png'}));},'image/png');}catch(e){reject(e);}};img.onerror=function(){reject(new Error('头像框预览失败'));};img.src=uri(p);});}
g.MaoFramePresets={items:presets,uri:uri,file:file};
})(window);
