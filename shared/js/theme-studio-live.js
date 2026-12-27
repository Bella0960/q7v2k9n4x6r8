/* Explicit, account-scoped opt-in for the current R34 list and R21 conversation.
   Only CSS variables owned by this adapter; legacy signed appearance is unchanged by default. */
(function(global){'use strict';
 var api=global.MAOMAOThemeStudio,doc=global.document,root=doc&&doc.documentElement;
 if(!api||!root)return;
 var path=String(global.location.pathname||'').toLowerCase(),group=path.endsWith('/chat/v21/home.html')?'list':path.endsWith('/chat/v21/r21.html')?'detail':null;
 if(!group)return;
 var flag='data-mao-live-studio-'+group;
 var scriptUrl=new URL(doc.currentScript.src,global.location.href),revision=scriptUrl.searchParams.get('mao_rev');
 var imageKeys=Object.keys(api.SPECS[group]).filter(function(k){return api.SPECS[group][k][0]==='asset';});
 var assetLoader=null,routeObserver=null,routeNode=null,assetEpoch=0,assetFingerprint='',pageAway=false;
 var retired=new Set(['headerSubText','headerTitleSize','musicBg','musicText']);
 var keys=Object.keys(api.SPECS[group]).filter(function(key){return !['asset','label'].includes(api.SPECS[group][key][0])&&!retired.has(key);});
 function authenticated(){
  var meta=doc.querySelector('meta[name="mao-account-id"]'),scope=global.__MAO_ACCOUNT_SCOPE__;
  return !!(meta&&scope&&scope.ready===true&&scope.accountId===String(meta.content||'').trim()&&/^MAO-[A-Z0-9]{12,24}$/.test(scope.accountId));
 }
 function clearAssets(){
  assetEpoch++;assetFingerprint='';
  if(global.MAOMAOThemeStudioAssets)global.MAOMAOThemeStudioAssets.apply(root,group,{});
 }
 function observeRoute(node){
  if(routeNode===node)return;
  if(routeObserver)routeObserver.disconnect();
  routeNode=node;routeObserver=null;
  if(node&&typeof global.MutationObserver==='function'){
   routeObserver=new global.MutationObserver(function(){syncAssets();});
   routeObserver.observe(node,{attributes:true,attributeFilter:['class','aria-hidden']});
  }
 }
 function loadScript(path){
  return new Promise(function(resolve,reject){
   var url=new URL(path,scriptUrl);
   if(revision)url.searchParams.set('mao_rev',revision);
   var el=doc.createElement('script');el.src=url.href;el.onload=resolve;
   el.onerror=function(){el.remove();reject(new Error('Theme asset dependency unavailable'));};doc.head.append(el);
  });
 }
 function ensureAssets(){
  if(global.MAOMAOThemeStudioAssets)return Promise.resolve(global.MAOMAOThemeStudioAssets);
  if(!assetLoader){
   assetLoader=(global.PhoneStorage&&global.PhoneStorage.MediaRepository?Promise.resolve():loadScript('phone/storage/media-repository.js'))
    .then(function(){return global.MAOMAOThemeStudioAssets?null:loadScript('theme-studio-assets.js');})
    .then(function(){return global.MAOMAOThemeStudioAssets||null;}).catch(function(){assetLoader=null;return null;});
  }
  return assetLoader;
 }
 function syncAssets(snapshot){
  if(!authenticated()||pageAway||doc.hidden||!root.hasAttribute(flag)){observeRoute(null);clearAssets();return;}
  var state=snapshot||api.read(),values=state[group]||{};
  if(!state.liveEnabled||state.liveEnabled[group]!==true||!imageKeys.some(function(k){return /^as_[A-Z2-7]{32}$/.test(values[k]||'');})){observeRoute(null);clearAssets();return;}
  var node=doc.getElementById(group==='list'?'p-home':'p-chat');
  observeRoute(node);
  if(!node||!node.classList.contains('active')||node.getAttribute('aria-hidden')==='true'){clearAssets();return;}
  // Role-specific wallpaper takes precedence over global surface image.
  if(group==='detail'&&node.classList.contains('r3-wallpaper-active')){clearAssets();return;}
  var account=global.__MAO_ACCOUNT_SCOPE__.accountId;
  var fingerprint=account+'|'+imageKeys.map(function(k){return values[k]||'';}).join('|');
  if(fingerprint===assetFingerprint)return;
  clearAssets();assetFingerprint=fingerprint;var mine=assetEpoch;
  ensureAssets().then(function(loader){
   if(!loader||mine!==assetEpoch||!authenticated()||global.__MAO_ACCOUNT_SCOPE__.accountId!==account||pageAway||doc.hidden){if(mine===assetEpoch)assetFingerprint='';return;}
   var current=doc.getElementById(group==='list'?'p-home':'p-chat');
   if(!current||!current.classList.contains('active')||current.getAttribute('aria-hidden')==='true'||(group==='detail'&&current.classList.contains('r3-wallpaper-active'))){clearAssets();return;}
   loader.apply(root,group,values,function(){
    if(mine===assetEpoch)assetFingerprint='';
   });
  });
 }
 function clear(){if(group==='list')api.homePresentation(doc.getElementById('p-home'),null,false);observeRoute(null);clearAssets();root.style.removeProperty('--mao-studio-list-name-justify');root.removeAttribute(flag);keys.forEach(function(k){root.style.removeProperty('--mao-studio-'+group+'-'+api.cssKey(k));});}
 function apply(){
  if(!authenticated()){clear();return;}
  var state=api.read();
  if(!state.liveEnabled||state.liveEnabled[group]!==true){clear();return;}
  keys.forEach(function(key){var value=state[group][key],type=api.SPECS[group][key][0],unit=type==='number'?'px':'';
   if(['avatarRadius','coverOpacity','coverPosition','chatImagePosition'].includes(key))unit='%';
   root.style.setProperty('--mao-studio-'+group+'-'+api.cssKey(key),value+unit);
  });
  if(group==='list')api.homePresentation(doc.getElementById('p-home'),state.list,false);
  if(group==='list')root.style.setProperty('--mao-studio-list-name-justify',{left:'flex-start',center:'center',right:'flex-end'}[state.list.nameAlign]||'flex-start');
  root.setAttribute(flag,'1');syncAssets(state);
 }
 apply();global.addEventListener('pageshow',function(){pageAway=false;apply();});
 global.addEventListener('pagehide',function(){pageAway=true;observeRoute(null);clearAssets();});
 doc.addEventListener('visibilitychange',function(){if(doc.hidden){observeRoute(null);clearAssets();}else apply();});
 if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',apply,{once:true});
 global.addEventListener('storage',function(e){var scope=global.__MAO_ACCOUNT_SCOPE__;if(e.key===null||e.key===api.KEY||scope&&e.key==='__mao_account_v1__'+encodeURIComponent(scope.accountId)+'__'+api.KEY)apply();});
 global.addEventListener('maomao:chat-theme-change',apply);
})(window);
