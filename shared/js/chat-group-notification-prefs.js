/* Group notification settings: formal group preferences with legacy fallbacks. */
(function(root){
 'use strict';
 var sounds=['CHIME','跟随全局默认','静音'];
 function parse(text,fallback){try{var v=JSON.parse(text);return v==null?fallback:v;}catch(_){return fallback;}}
 function obj(v){return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}
 function snapshot(groupId){
  var id=String(groupId==null?'':groupId);
  if(!id)return null;
  try{
   var storage=root.localStorage,keys=['phone_groups','v21_group_settings_'+id,'chat_group_dnd_'+id];
   var before=keys.map(function(k){return storage.getItem(k);}),groups=parse(before[0],null);
   if(!Array.isArray(groups))return null;
   var group=groups.find(function(g){return g&&String(g.id)===id&&Array.isArray(g.members);});
   if(!group||root.GroupGovernance&&typeof root.GroupGovernance.userIsInGroup==='function'&&!root.GroupGovernance.userIsInGroup(group))return null;
   var prefs=obj(group.preferences),legacy=obj(parse(before[1],{}));
   var muted=typeof prefs.muted==='boolean'?prefs.muted:before[2]==='1'?true:before[2]==='0'?false:legacy.mute===true;
   var sound=sounds.indexOf(prefs.soundMode)>=0?prefs.soundMode:sounds.indexOf(legacy.sound)>=0?legacy.sound:'CHIME';
   return {keys:keys,before:before,groups:groups,group:group,prefs:prefs,legacy:legacy,muted:muted,sound:sound,storage:storage};
  }catch(_){return null;}
 }
 function read(id){var x=snapshot(id);return x?{muted:x.muted,sound:x.sound}:null;}
 function save(id,patch){
  var x=snapshot(id);if(!x||!patch||typeof patch!=='object')return false;
  var muted='muted'in patch?patch.muted:x.muted,sound='sound'in patch?patch.sound:x.sound;
  if(typeof muted!=='boolean'||sounds.indexOf(sound)<0)return false;
  x.group.preferences=Object.assign({},x.prefs,{muted:muted,soundMode:sound});
  x.group.revision=Number(x.group.revision||0)+1;x.group.updatedAt=Date.now();
  x.legacy.mute=muted;x.legacy.sound=sound;
  var next=[JSON.stringify(x.groups),JSON.stringify(x.legacy),muted?'1':'0'];
  try{
   for(var i=0;i<x.keys.length;i++){
    if(x.storage.getItem(x.keys[i])!==x.before[i])throw Error('changed');
    x.storage.setItem(x.keys[i],next[i]);
    if(x.storage.getItem(x.keys[i])!==next[i])throw Error('not saved');
   }
   return true;
  }catch(_){
   for(var j=0;j<x.keys.length;j++)try{
    if(x.storage.getItem(x.keys[j])!==next[j])continue;
    if(x.before[j]===null)x.storage.removeItem(x.keys[j]);else x.storage.setItem(x.keys[j],x.before[j]);
   }catch(_){}
   return false;
  }
 }
 root.MaoGroupNotificationPrefs=Object.freeze({read:read,save:save});
})(typeof window!=='undefined'?window:globalThis);
