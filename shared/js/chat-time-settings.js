/* Shared role-scoped time setting. Keep old and R21 storage keys interoperable. */
(function (root) {
  'use strict';
  var labels = {off:'关闭',real:'真实时间',virtual:'虚拟时间'};
  function object(text) {
    try { var value=JSON.parse(text); return value && typeof value==='object' && !Array.isArray(value) ? value : {}; }
    catch (_) { return {}; }
  }
  function modeFor(label) {
    return Object.keys(labels).find(function (key) { return labels[key]===label; }) || '';
  }
  function read(roleId) {
    var id=String(roleId==null?'':roleId);
    var raw={}, legacy={};
    if (id) {
      try {
        raw=object(root.localStorage.getItem('v21_chat_settings_'+id));
        legacy=object(root.localStorage.getItem('chat_time_config_'+id));
      } catch (_) {}
    }
    var mode=modeFor(raw.timeAwareness) || (Object.prototype.hasOwnProperty.call(labels,legacy.mode)?legacy.mode:'real');
    var oldText=[raw.virtualDate,raw.virtualTime,raw.virtualScene].filter(function (part) { return typeof part==='string' && part.trim(); }).join(' ').trim();
    var text=typeof raw.virtualTimeText==='string' ? raw.virtualTimeText.trim() :
      (oldText || (typeof legacy.virtualTimeStr==='string'?legacy.virtualTimeStr.trim():''));
    return {mode:mode,label:labels[mode],virtualTimeStr:text};
  }
  function save(roleId,mode,text) {
    var id=String(roleId==null?'':roleId);
    var value=String(text==null?'':text).trim();
    if (!id || !Object.prototype.hasOwnProperty.call(labels,mode) || value.length>60 ||
        (mode==='virtual'&&!value)) return false;
    var keys=['v21_chat_settings_'+id,'chat_time_config_'+id], before=[], next=[];
    var storage=root.localStorage;
    try {
      before=keys.map(function (key) { return storage.getItem(key); });
      var raw=object(before[0]), legacy=object(before[1]);
      raw.timeAwareness=labels[mode]; raw.virtualTimeText=value;
      legacy.mode=mode; legacy.virtualTimeStr=value;
      next=[JSON.stringify(raw),JSON.stringify(legacy)];
      for(var i=0;i<keys.length;i++){
        if(storage.getItem(keys[i])!==before[i])throw Error('changed');
        storage.setItem(keys[i],next[i]);
        if(storage.getItem(keys[i])!==next[i])throw Error('not saved');
      }
      return true;
    } catch (_) {
      // Restore only the bytes from this failed edit, never another writer's state.
      for (var j=0;j<next.length;j++) {
        try {
          if(storage.getItem(keys[j])!==next[j])continue;
          if(before[j]===null)storage.removeItem(keys[j]);else storage.setItem(keys[j],before[j]);
        } catch (_) {}
      }
      return false;
    }
  }
  root.MaoChatTimeSettings=Object.freeze({read:read,save:save,modeFor:modeFor});
})(typeof window!=='undefined'?window:globalThis);
