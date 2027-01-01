/* Retired duplicate runtime. The production Worker serves the canonical
 * shared/js/mao-account-scope.js response at this historical URL. For old
 * parser-blocking static documents only, load that single checked runtime. */
(function(global){
  'use strict';
  if(global[Symbol.for('mao.account.scope.runtime.v1')])return;
  global.__MAO_STORAGE_GENERATION_COMPAT_V1__='dual-v1';
  if(typeof document.write==='function' && document.readyState==='loading'){
    document.write('<script src="/shared/js/mao-account-scope.js?v=5" data-mao-account-scope><\/script>');
    return;
  }
  // VM fixtures intentionally load the canonical source immediately after this
  // marker. A real late-loaded script must not leave an unguarded app running.
  if(document.readyState){
    try{global.stop();document.documentElement.textContent='账号隔离尚未就绪，请重新打开页面。';}catch(_){}
  }
})(window);
