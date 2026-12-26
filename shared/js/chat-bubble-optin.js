/* Explicit, account-scoped text-bubble overrides for Archive V19. */
(function (global) {
  'use strict';
  var KEY = 'beauty_v21_bubble_optin_v1';
  var SIDES = ['myBubble', 'partnerBubble'];
  var FIELDS = ['Bg', 'Color', 'Opacity', 'RadiusTL', 'RadiusTR', 'RadiusBR', 'RadiusBL'];
  var own = Object.prototype.hasOwnProperty;
  function object(value) { return value && typeof value === 'object' && !Array.isArray(value); }
  function scope(type, id) {
    if (type === 'global') return {type:'global', id:''};
    if (type !== 'role' && type !== 'group') return null;
    if (typeof id !== 'string' && typeof id !== 'number') return null;
    id = String(id);
    if (!id || id !== id.trim() || id.length > 256 || ['global','all','__proto__','constructor','prototype'].indexOf(id) >= 0) return null;
    return {type:type,id:id};
  }
  function normalize(data) {
    if (!object(data)) return null;
    var result = {};
    for (var prefix of SIDES) for (var field of FIELDS) {
      var key = prefix + field;
      if (!own.call(data,key)) return null;
      var value = data[key];
      if (field === 'Bg' || field === 'Color') {
        if (typeof value !== 'string' || !/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value)) return null;
        value = value.length === 4 ? '#' + value.slice(1).split('').map(function(c){return c+c;}).join('') : value;
        result[key] = value.toUpperCase();
      } else {
        // Existing visual controls allow 0–36px. The legacy thin-line preset uses 0% opacity.
        if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > (field === 'Opacity' ? 100 : 36)) return null;
        result[key] = value;
      }
    }
    return result;
  }
  var extraRange={avatarSize:[20,64],avatarRadius:[0,50],bubbleGap:[0,40],bubbleGapX:[0,30],bubbleMaxWidth:[40,95],bubblePadding:[2,28]};
  var sideRanges={Padding:[2,28],FontSize:[8,28],TailSize:[0,20],TailX:[-16,16],TailY:[0,64],LineHeight:[1,2.4],BorderWidth:[0,6],ShadowX:[-20,20],ShadowY:[-20,20],ShadowBlur:[0,40],ShadowSpread:[-10,20]};
  function normalizeExtras(data){
    if(data===undefined||data===null)return {};
    if(!object(data))return null;var out={};
    var ranges=Object.assign({},extraRange);
    SIDES.forEach(function(side){Object.keys(sideRanges).forEach(function(key){ranges[side+key]=sideRanges[key];});});
    for(var key of Object.keys(ranges))if(own.call(data,key)){
      var n=data[key],r=ranges[key];if(typeof n!=='number'||!Number.isFinite(n)||n<r[0]||n>r[1])return null;out[key]=n;
    }
    for(var side of SIDES){
      for(var field of ['BorderColor','ShadowColor','TailColor']){var k=side+field;if(!own.call(data,k))continue;var v=data[k];if(field==='TailColor'&&v===''){out[k]=v;continue;}if(typeof v!=='string'||!/^#(?:[\da-fA-F]{3}|[\da-fA-F]{6})$/.test(v))return null;out[k]=v;}
      for(var field of ['FontFamily','BorderStyle','TextAlign','TailShape','AvatarPosition']){var k=side+field;if(!own.call(data,k))continue;var v=data[k];var choices=field==='FontFamily'?['system','serif','mono']:field==='AvatarPosition'?['side','top','bottom']:field==='TailShape'?['triangle','round','curve']:field==='TextAlign'?['original','left','center','right']:['solid','dashed','dotted','double','none'];if(!choices.includes(v))return null;out[k]=v;}
      var k=side+'ShadowVisible';if(own.call(data,k)){if(typeof data[k]!=='boolean')return null;out[k]=data[k];}
    }
    var layoutChoices={ContourMode:['original','single','double'],TextWeight:['original','300','400','500','600','700'],TextTracking:['original','-1','-0.5','0','0.5','1','1.5','2','3'],PadHorizontal:['original','0','2','4','6','8','10','12','14','16','18','20','24','28'],PadVertical:['original','0','2','4','6','8','10','12','14','16','18','20','24'],PortraitSize:['original','20','24','28','32','36','40','44','48','56','64'],NameAlign:['original','left','center','right'],TimeAlign:['original','left','center','right'],AvatarShape:['original','circle','square','rounded'],EdgeMode:['original','bottom','top','left','right','none'],Material:['original','outline','glass'],GroupMode:['original','group'],AvatarDisplay:['original','each','first','last','hide'],TailDisplay:['original','each','first','last','hide'],NameFrequency:['original','each','first','last'],NamePlacement:['original','above','inside','avatar','below','hide'],TimePlacement:['original','above','below','inner','avatar','hide'],TimeFrequency:['original','each','first','last'],TimeFormat:['original','minutes','seconds','date','local12']},layoutRanges={ContourOuterWidth:[1,4],ContourInnerWidth:[1,4],ContourGap:[0,5],ContourSheen:[0,100],GroupGap:[0,18],NameSize:[8,18],TimeFontSize:[8,16]};
    for(var side of SIDES){for(var field of Object.keys(layoutChoices)){var k=side+field;if(own.call(data,k)){if(!layoutChoices[field].includes(data[k]))return null;out[k]=data[k];}}for(var field of Object.keys(layoutRanges)){var k=side+field,r=layoutRanges[field],v=data[k];if(own.call(data,k)){if(!Number.isInteger(v)||v<r[0]||v>r[1])return null;out[k]=v;}}for(var field of ['NameColor','TimeFontColor','ContourOuterColor','ContourInnerColor']){var k=side+field;if(own.call(data,k)){if(typeof data[k]!=='string'||!/^#[0-9a-f]{6}$/i.test(data[k]))return null;out[k]=data[k];}}}
    for(var side of SIDES){var k=side+'Badge';if(own.call(data,k)){if(typeof data[k]!=='string'||data[k].length>80||/[\u0000-\u001f\u007f]/.test(data[k]))return null;out[k]=data[k];}var key=side+'BadgeAnchor';if(own.call(data,key)){if(!['avatar','bubble-tl','bubble-tr','bubble-bl','bubble-br'].includes(data[key]))return null;out[key]=data[key];}for(var [suffix,min,max] of [['BadgeX',-30,60],['BadgeY',-40,40],['BadgeSize',6,16]]){var key=side+suffix;if(own.call(data,key)){if(!Number.isInteger(data[key])||data[key]<min||data[key]>max)return null;out[key]=data[key];}}var key=side+'BadgeColor';if(own.call(data,key)){if(typeof data[key]!=='string'||!/^#[0-9a-f]{6}$/i.test(data[key]))return null;out[key]=data[key];}}
    if(own.call(data,'messageTimeVisible')){if(typeof data.messageTimeVisible!=='boolean')return null;out.messageTimeVisible=data.messageTimeVisible;}
    if(own.call(data,'messageTimePosition')){if(!['above','below','side'].includes(data.messageTimePosition))return null;out.messageTimePosition=data.messageTimePosition;}
    return out;
  }
  function ready() { var a = global.__MAO_ACCOUNT_SCOPE__; return !a || a.ready === true; }
  function load() {
    if (!ready()) return null;
    try {
      var raw = global.localStorage.getItem(KEY);
      if (raw === null) return {raw:null,list:[]};
      var record = JSON.parse(raw);
      if (!object(record) || record.v !== 1 || !Array.isArray(record.entries)) return null;
      var seen = new Set(), list = [];
      for (var row of record.entries) {
        if (!object(row)) return null;
        var target = scope(row.type,row.id), values = row.values===null?null:normalize(row.values),extras=normalizeExtras(row.extras);
        if (!target || target.id !== row.id || (row.values!==null&&!values)||!extras) return null;
        var identity=JSON.stringify([target.type,target.id]);
        if (seen.has(identity)) return null;
        seen.add(identity);list.push({type:target.type,id:target.id,values:values,extras:extras});
      }
      return {raw:raw,list:list};
    } catch (_) { return null; }
  }
  function find(list,target) { return list.find(function(row){return row.type===target.type&&row.id===target.id;}); }
  function entry(type,id) { var target=scope(type,id), state=load(); return target&&state ? find(state.list,target)||null : null; }
  function selected(type,id) { var row=entry(type,id);return row?row.values:null; }
  function canRestore(type,id) {
    var target=scope(type,id),state=load();if(!target||!state)return false;var row=find(state.list,target);if(row)return !!row.values;
    if(target.type==='group')return false;
    try{var cfg=JSON.parse(global.localStorage.getItem(target.type==='global'?'beauty_chat_global_v1':'beauty_chat_'+target.id)||'null');var v=cfg&&cfg.vars;if(!object(v))return false;return SIDES.some(function(side){return FIELDS.concat(['Radius']).some(function(f){return own.call(v,side+f)&&v[side+f]!==null&&v[side+f]!=='';});});}catch(_){return false;}
  }
  function resolve(type,id) {
    var target=scope(type,id), state=load();if(!target||!state)return null;
    var row=find(state.list,target);if(row&&row.values)return row.values;row=find(state.list,{type:'global',id:''});return row?row.values:null;
  }
  function draft(type,id){
    var target=scope(type,id), state=load();if(!target||!state||!global.ChatBeauty||!global.ChatBeauty.getDefaults)return null;
    var defaults=global.ChatBeauty.getDefaults(),out=Object.assign({},defaults);
    function add(t){
      var row=find(state.list,t),raw=null;
      if(t.type!=='group')try{var cfg=JSON.parse(global.localStorage.getItem(t.type==='global'?'beauty_chat_global_v1':'beauty_chat_'+t.id)||'null');raw=cfg&&cfg.vars;}catch(_){}
      if(object(raw))Object.keys(raw).forEach(function(k){
        if(!own.call(defaults,k)||raw[k]===null||raw[k]===''||row&&row.values===null&&SIDES.some(function(side){return FIELDS.concat(['Radius','RadiusSize']).some(function(f){return k===side+f;});}))return;
        out[k]=raw[k];
      });
      if(row&&row.values)Object.assign(out,row.values,row.extras||{});
    }
    add({type:'global',id:''});if(target.type!=='global')add(target);
    SIDES.forEach(function(side){out[side+'RadiusSize']=out[side+'RadiusTL'];out[side+'Radius']=['RadiusTL','RadiusTR','RadiusBR','RadiusBL'].map(function(f){return out[side+f]+'px';}).join(' ');});return out;
  }
  function prepareDraft(type,id,partial){
    if(!object(partial))return null;var base=draft(type,id);if(!base)return null;
    var merged=Object.assign({},base,partial);
    SIDES.forEach(function(side){
      if(own.call(partial,side+'RadiusSize')&&!['TL','TR','BR','BL'].some(function(c){return own.call(partial,side+'Radius'+c);})){
        ['TL','TR','BR','BL'].forEach(function(c){merged[side+'Radius'+c]=Number(partial[side+'RadiusSize']);});
      }
      ['Bg','Color'].forEach(function(k){var key=side+k;if(merged[key]==='var(--at-ink, #202020)')merged[key]='#202020';});
    });
    var values=normalize(merged),extras=normalizeExtras(partial);return values&&extras?{values:values,extras:extras}:null;
  }
  function applyDraft(type,id,partial,retainLegacy){
    var prepared=prepareDraft(type,id,partial), target=scope(type,id);if(!prepared||!target)return false;
    // Keep fields that are not yet formal rendering parameters editable on their original key.
    // The shared typed record remains the only owner of newly applied formal values.
    if(!retainLegacy||target.type==='group'||!global.ChatBeauty)return apply(type,id,prepared.values,prepared.extras);
    var oldKey=target.type==='global'?'beauty_chat_global_v1':'beauty_chat_'+target.id;
    var oldRaw,newRaw,legacy={},legacyDraft=object(retainLegacy)?retainLegacy:partial;
    try {oldRaw=global.localStorage.getItem(oldKey);newRaw=global.localStorage.getItem(KEY);}catch(_){return false;}
    try{
      var cfg=oldRaw===null?{v:1,vars:{}}:JSON.parse(oldRaw);if(!object(cfg)||cfg.v!==1||!object(cfg.vars))return false;
      var defaults=global.ChatBeauty.getDefaults();
      Object.keys(legacyDraft).forEach(function(k){if(own.call(defaults,k)&&!own.call(prepared.values,k)&&!own.call(prepared.extras,k)&&!SIDES.some(function(s){return k===s+'Radius'||k===s+'RadiusSize';})&&k!=='themePreset')legacy[k]=legacyDraft[k];});
      if(Object.keys(legacy).length&&!global.ChatBeauty.save(target.type==='global'?'global':target.id,legacy))throw new Error('draft storage');
      if(!apply(type,id,prepared.values,prepared.extras))throw new Error('opt-in storage');
      return true;
    }catch(_){try{restore(oldKey,oldRaw);}catch(e){}try{restore(KEY,newRaw);}catch(e){}return false;}
  }
  function restore(key,raw) { if(raw===null)global.localStorage.removeItem(key);else global.localStorage.setItem(key,raw);return global.localStorage.getItem(key)===raw; }
  function update(type,id,data,extraPayload) {
    var target=scope(type,id), value=data===null?null:normalize(data), state=load(),extras=normalizeExtras(extraPayload);
    if(!target||!state||!extras||(data!==null&&!value))return false;
    var next=state.list.filter(function(row){return row.type!==target.type||row.id!==target.id;});
    // An explicit stop marker suppresses only the old scoped text colors/radius, preserving legacy data.
    // Extended properties of a newly applied preset live in this record and therefore stop together.
    next.push({type:target.type,id:target.id,values:value,extras:value?extras:{}});
    var serialized=JSON.stringify({v:1,entries:next});
    try {
      global.localStorage.setItem(KEY,serialized);
      if(global.localStorage.getItem(KEY)!==serialized)throw new Error('opt-in readback');
    }catch(_){try{restore(KEY,state.raw);}catch(e){}return false;}
    try{global.dispatchEvent(new global.CustomEvent('mao:bubble-optin-change'));}catch(_){}
    return true;
  }
  function apply(type,id,data,extraPayload){return update(type,id,data,object(extraPayload)?extraPayload:undefined);}
  function clear(type,id){return update(type,id,null);}
  // Restore only active bubble appearance, preserving saved works, wallpaper
  // assets, card styles, fonts and unrelated configuration bytes.
  function bubbleField(k){
    return SIDES.some(function(side){return k.startsWith(side);})||/^(?:avatar(?:Size|Radius|BorderColor|BorderWidth)|bubble(?:Gap|GapX|MaxWidth|Padding)|messageTime\w*|messageReadPosition|messageShowDate)$/.test(k);
  }
  // Build from this account's logical key namespace, not just the active role list.
  // Keep every non-bubble field (including wallpaper and special-card styles).
  function planAllInitial(){
    var state=load(),st=global.localStorage,records={},changes=[];
    if(!state)throw Error('当前气泡配置无法读取，未恢复');
    function plan(key,raw,next){
      records[key]={raw:raw};
      if(raw!==next)changes.push({key:key,next:next});
    }
    plan(KEY,state.raw,state.raw===null?null:JSON.stringify({v:1,entries:[]}));
    var names=typeof st[Symbol.iterator]==='function'?Array.from(st):Array.from({length:st.length},function(_,i){return st.key(i);});
    names.forEach(function(key){
      if(typeof key!=='string'||!key.startsWith('beauty_chat_')||key==='beauty_chat_migrated_v1')return;
      var raw=st.getItem(key);if(!raw||raw[0]!=='{')return; // Never parse image data or storage markers.
      var cfg=JSON.parse(raw);if(!object(cfg)||cfg.v!==1||!object(cfg.vars))return;
      var fields=Object.keys(cfg.vars).filter(bubbleField);if(!fields.length)return;
      fields.forEach(function(k){delete cfg.vars[k];});plan(key,raw,JSON.stringify(cfg));
    });
    return {records:records,changes:changes};
  }
  var scriptBase=global.document&&global.document.currentScript&&global.document.currentScript.src;
  async function resetDependencies(){
    // Only old package layers need the package broker; normal resets load nothing.
    for(var pair of [['MaoMessageCardStyle','message-card-style.js'],['PhoneStorage','phone/phone_storage.js'],['media','phone/storage/media-repository.js'],['MaoThemePackage','theme-package.js']]){
      if(pair[0]==='media'?global.PhoneStorage?.MediaRepository:global[pair[0]])continue;
      var url=new URL(pair[1],scriptBase);url.search=new URL(scriptBase).search;
      await new Promise(function(ok,no){var el=document.createElement('script');el.src=url.href;el.onload=ok;el.onerror=function(){el.remove();no(Error('美化组件加载失败'));};document.head.appendChild(el);});
    }
    return global.MaoThemePackage;
  }
  async function restoreAllInitial(loader,valid){
    var a=global.__MAO_ACCOUNT_SCOPE__,st=global.localStorage,written=[],plan;
    function current(){return global.__MAO_ACCOUNT_SCOPE__===a&&ready()&&(!valid||valid());}
    try{
      if(!current())throw Error('账号或应用范围已变化');
      var marker=JSON.parse(st.getItem('maomao_theme_market_builtin_v1')||'{"v":1,"entries":[]}'),cards=JSON.parse(st.getItem('maomao_theme_message_cards_v1')||'{"v":1,"entries":[]}');
      if(marker.v!==1||cards.v!==1||!Array.isArray(marker.entries)||!Array.isArray(cards.entries))throw Error('已有美化配置异常，未修改');
      if(marker.entries.length||cards.entries.some(function(row){return /^(my|partner)Bubble(Sticker[12]|Slice)$/.test(row.kind);})){
        if(!a?.ready)throw Error('请在当前账号就绪后恢复');
        var pkg=await (loader||resetDependencies)();if(!current())throw Error('账号或应用范围已变化');
        return await pkg.restoreAllBubbles(current);
      }
      plan=planAllInitial();
      for(var row of plan.changes){
        if(!current()||st.getItem(row.key)!==plan.records[row.key].raw)throw Error('作用域已变化，未完成恢复');
        written.push(row);if(!restore(row.key,row.next))throw Error('保存失败');
      }
      try{global.dispatchEvent(new global.CustomEvent('mao:bubble-optin-change'));global.dispatchEvent(new global.CustomEvent('maomao:chat-theme-change'));}catch(_){}
      return {ok:true};
    }catch(e){
      for(var row of written.reverse()){try{if(current()&&st.getItem(row.key)===row.next)restore(row.key,plan.records[row.key].raw);}catch(_){}}
      return {ok:false,error:e.message||'恢复失败'};
    }
  }
  function restoreInitial(type,id){
    var t=scope(type,id);if(!t||!ready())return false;
    if(t.type==='group')return clear(type,id);
    var legacyKey=t.type==='global'?'beauty_chat_global_v1':'beauty_chat_'+t.id;
    var oldLegacy,oldTyped;
    try{
      oldLegacy=global.localStorage.getItem(legacyKey);oldTyped=global.localStorage.getItem(KEY);
      if(oldLegacy!==null){
        var cfg=JSON.parse(oldLegacy);if(!object(cfg)||cfg.v!==1||!object(cfg.vars))return false;
        var next=Object.assign({},cfg,{vars:Object.assign({},cfg.vars)});
        for(var k of Object.keys(next.vars))if(bubbleField(k))delete next.vars[k];
        var serialized=JSON.stringify(next);
        if(!restore(legacyKey,serialized))throw Error('legacy readback');
      }
      if(!clear(t.type,t.id))throw Error('formal restore');
      try{global.dispatchEvent(new global.CustomEvent('maomao:chat-theme-change',{detail:{scope:t.type==='global'?'global':t.id}}));}catch(_){}
      return true;
    }catch(_){try{if(oldLegacy!==undefined)restore(legacyKey,oldLegacy);}catch(e){}try{if(oldTyped!==undefined)restore(KEY,oldTyped);}catch(e){}return false;}
  }
  global.MaoBubbleStyle=Object.freeze({KEY:KEY,normalize:normalize,normalizeExtras:normalizeExtras,entry:entry,selected:selected,canRestore:canRestore,resolve:resolve,draft:draft,prepareDraft:prepareDraft,applyDraft:applyDraft,apply:apply,clear:clear,restoreInitial:restoreInitial,restoreAllInitial:restoreAllInitial,planAllInitial:planAllInitial,ready:ready});
})(typeof window==='undefined'?globalThis:window);
