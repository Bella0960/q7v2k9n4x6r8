/* V21 聊天气泡消费现有 ChatBeauty 配置。
 * 只渲染用户显式保存的字段；未配置时不写入样式，保持 V19/V21 定稿视觉。
 */
(function (global) {
  'use strict';
  if (global.MAOMAOV21Beauty) return;

  var GLOBAL_KEY = 'beauty_chat_global_v1';
  var ROLE_PREFIX = 'beauty_chat_';
  var APPLIED = 'data-r3-beauty-props';
  var TEXT_FIELDS = new Set(['myBubble','partnerBubble'].flatMap(function(side){return ['Bg','Color','Opacity','Radius','RadiusTL','RadiusTR','RadiusBR','RadiusBL','TextAlign','TailSize','TailX','TailY','TailShape','TailColor','AvatarPosition'].map(function(key){return side+key;});}));

  function readVars(key) {
    try {
      var cfg = JSON.parse(localStorage.getItem(key) || 'null');
      return cfg && cfg.vars && typeof cfg.vars === 'object' && !Array.isArray(cfg.vars) ? cfg.vars : {};
    } catch (_) { return {}; }
  }
  function own(vars, key) {
    return Object.prototype.hasOwnProperty.call(vars, key) && vars[key] !== null && vars[key] !== '';
  }
  function any(vars, keys) {
    return keys.some(function (key) { return own(vars, key); });
  }
  function number(value, fallback) {
    var n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }
  function color(value) {
    var text = String(value || '').trim();
    if (/url\s*\(|attr\s*\(|[;{}]/i.test(text)) return '';
    return global.CSS && CSS.supports && CSS.supports('color', text) ? text : '';
  }
  function background(bg, opacity) {
    var value = color(bg);
    if (!value) return '';
    var alpha = Math.max(0, Math.min(100, number(opacity, 100))) / 100;
    var hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
    if (hex) {
      var full = hex[1].length === 3 ? hex[1].split('').map(function (part) { return part + part; }).join('') : hex[1];
      return 'rgba(' + parseInt(full.slice(0, 2), 16) + ',' + parseInt(full.slice(2, 4), 16) + ',' +
        parseInt(full.slice(4, 6), 16) + ',' + alpha + ')';
    }
    var mixed = 'color-mix(in srgb, ' + value + ' ' + (alpha * 100) + '%, transparent)';
    return global.CSS && CSS.supports && CSS.supports('color', mixed) ? mixed : value;
  }
  function radius(values, prefix) {
    var corners = ['TL', 'TR', 'BR', 'BL'];
    if (corners.some(function (corner) { return own(values, prefix + 'Radius' + corner); })) {
      return corners.map(function (corner) {
        return number(values[prefix + 'Radius' + corner], 0) + 'px';
      }).join(' ');
    }
    return String(values[prefix + 'Radius'] || '');
  }
  function padding(values, prefix) {
    var pad = Math.max(2, Math.min(28, number(values[prefix + 'Padding'], number(values.bubblePadding, 10))));
    return (pad - 0.5) + 'px ' + (pad + 3) + 'px';
  }
  function fontFamily(value) {
    if (value === 'serif') return 'Georgia, "Songti SC", serif';
    if (value === 'mono') return '"SF Mono", Menlo, monospace';
    return '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  }
  function shadow(values, prefix) {
    if (values[prefix + 'ShadowVisible'] === false) return 'none';
    return number(values[prefix + 'ShadowX'], 0) + 'px ' + number(values[prefix + 'ShadowY'], 2) + 'px ' +
      number(values[prefix + 'ShadowBlur'], 6) + 'px ' + number(values[prefix + 'ShadowSpread'], 0) + 'px ' +
      (color(values[prefix + 'ShadowColor']) || '#000000');
  }
  function set(node, property, value, applied) {
    if (!value || !global.CSS || !CSS.supports || CSS.supports(property, value)) {
      if (!value) return;
      node.style.setProperty(property, value);
      applied.push(property);
    }
  }
  function clear(node) {
    var previous = (node.getAttribute(APPLIED) || '').split(',').filter(Boolean);
    previous.forEach(function (property) { node.style.removeProperty(property); });
    node.removeAttribute(APPLIED);
  }
  function paintBubble(node, mine, explicit, resolved) {
    var prefix = mine ? 'myBubble' : 'partnerBubble';
    var applied = [];
    if (any(explicit, [prefix + 'Bg', prefix + 'Opacity'])) {
      set(node, 'background-color', background(resolved[prefix + 'Bg'], resolved[prefix + 'Opacity']), applied);
    }
    if (own(explicit, prefix + 'Color')) set(node, 'color', color(resolved[prefix + 'Color']), applied);
    if (any(explicit, [prefix + 'Radius', prefix + 'RadiusTL', prefix + 'RadiusTR', prefix + 'RadiusBR', prefix + 'RadiusBL'])) {
      set(node, 'border-radius', radius(resolved, prefix), applied);
    }
    if (any(explicit, [prefix + 'Padding', 'bubblePadding'])) set(node, 'padding', padding(resolved, prefix), applied);
    if (own(explicit, prefix + 'FontSize')) set(node, 'font-size', number(resolved[prefix + 'FontSize'], 12) + 'px', applied);
    if (own(explicit, prefix + 'FontFamily')) set(node, 'font-family', fontFamily(resolved[prefix + 'FontFamily']), applied);
    if (own(explicit, prefix + 'LineHeight')) set(node, 'line-height', String(number(resolved[prefix + 'LineHeight'], 1.4)), applied);
    if (own(explicit, prefix + 'TextAlign') && ['left','center','right'].includes(resolved[prefix + 'TextAlign'])) set(node, 'text-align', resolved[prefix + 'TextAlign'], applied);
    if (any(explicit, [prefix + 'BorderWidth', prefix + 'BorderColor', prefix + 'BorderStyle'])) {
      set(node, 'border', number(resolved[prefix + 'BorderWidth'], 0) + 'px ' +
        (resolved[prefix + 'BorderStyle'] || 'solid') + ' ' + (color(resolved[prefix + 'BorderColor']) || 'transparent'), applied);
    }
    if (any(explicit, [prefix + 'ShadowVisible', prefix + 'ShadowColor', prefix + 'ShadowX', prefix + 'ShadowY',
      prefix + 'ShadowBlur', prefix + 'ShadowSpread'])) {
      set(node, 'box-shadow', shadow(resolved, prefix), applied);
    }
    if (applied.length) node.setAttribute(APPLIED, applied.join(','));
  }

  // Preserve the actual legacy fields, but evaluate them once per conversation or settings change.
  // No selector walks of message rows: CSS handles future streaming, append, and history prepend.
  var panelVars = [], lastSignature = null, installed = false, styleReady = false;
  var defsBySelector = [
    {name:'my',selector:'.msg.me .msg-body'}, {name:'other',selector:'.msg.them .msg-body'},
    {name:'row',selector:'.msg'}, {name:'avatar',selector:'.chat-avatar-mini'}, {name:'stream',selector:'.stream'},
    {name:'normal-my',selector:'.msg.me > .msg-body[data-mao-text-bubble]'},
    {name:'normal-other',selector:'.msg.them > .msg-body[data-mao-text-bubble]'}
  ];
  var propertyMap = {
    my:['background-color','color','border-radius','padding','font-size','font-family','line-height','border','box-shadow','text-align'],
    other:['background-color','color','border-radius','padding','font-size','font-family','line-height','border','box-shadow','text-align'],
    row:['max-width','margin-left','margin-right'], avatar:['width','height','border-radius'], stream:['gap'],
    'normal-my':['background-color','color','border-radius','padding','font-size','font-family','line-height','border','box-shadow','text-align'],'normal-other':['background-color','color','border-radius','padding','font-size','font-family','line-height','border','box-shadow','text-align']
  };
  function ensureStyles() {
    if (styleReady) return;
    var style=document.createElement('style');style.id='mao-v21-beauty-scoped-style';
    style.textContent=defsBySelector.flatMap(function(def){return propertyMap[def.name].map(function(property){
      var token=def.name+'-'+property;
      // The additional token selector makes explicit user values win over the signed defaults only while enabled.
      return '#p-chat[data-mao-beauty-props][data-mao-beauty-props~="'+token+'"] '+def.selector+'{'+property+':var(--mao-v21-'+token+')}';
    });}).join('\n');
    document.head.appendChild(style);styleReady=true;
  }
  function readRaw(key) { try { return global.localStorage.getItem(key); } catch (_) { return null; } }
  function layer(raw, record, defaults) {
    var parsed=null;try{var cfg=JSON.parse(raw||'null');parsed=cfg&&cfg.vars;}catch(_){}
    var result={};
    if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))Object.keys(parsed).forEach(function(k){
      if(Object.prototype.hasOwnProperty.call(defaults,k)&&own(parsed,k)&&!(record&&record.values===null&&TEXT_FIELDS.has(k)))result[k]=parsed[k];
    });
    return result;
  }
  function collector(name,output,onlyText) {
    return {style:{setProperty:function(property,value){
      if(!propertyMap[name].includes(property)||onlyText&&!['background-color','color','border-radius'].includes(property))return;
      output[name+'-'+property]=value;
    }},setAttribute:function(){}};
  }
  function setPanel(panel,values,typed) {
    var next=Object.keys(values);
    panelVars.forEach(function(k){if(!Object.prototype.hasOwnProperty.call(values,k))panel.style.removeProperty('--mao-v21-'+k);});
    next.forEach(function(k){if(panel.style.getPropertyValue('--mao-v21-'+k)!==values[k])panel.style.setProperty('--mao-v21-'+k,values[k]);});
    panelVars=next;
    if(next.length){ensureStyles();panel.setAttribute('data-mao-beauty-props',next.join(' '));}else panel.removeAttribute('data-mao-beauty-props');
    if(typed)panel.setAttribute('data-mao-bubble-custom','1');else panel.removeAttribute('data-mao-bubble-custom');
  }
  function apply(runtime) {
    var panel=document.getElementById('p-chat');if(!panel)return false;
    var scope=global.__MAO_ACCOUNT_SCOPE__,active=runtime&&typeof runtime.current==='function'?runtime.current():null;
    if(!active||scope&&scope.ready!==true||!global.ChatBeauty||!global.ChatBeauty.getDefaults){lastSignature=null;setPanel(panel,{},false);global.MaoChatLayoutDetails?.apply(null,null);global.MaoMessageCardStyle?.paint(document.documentElement,null);return false;}
    var roleId=active.type==='role'?String(active.id):'';
    var typed=global.MaoBubbleStyle, globalRaw=readRaw(GLOBAL_KEY), roleRaw=roleId?readRaw(ROLE_PREFIX+roleId):null, typedRaw=typed?readRaw(typed.KEY):null;
    var signature=JSON.stringify([scope&&scope.accountId,active.type,active.id,globalRaw,roleRaw,typedRaw,global.MaoMessageCardStyle?readRaw(global.MaoMessageCardStyle.KEY):null]);
    if(signature===lastSignature)return true;
    lastSignature=signature;
    var defaults=global.ChatBeauty.getDefaults();
    var globalRecord=typed&&typed.entry('global'), ownRecord=typed&&typed.entry(active.type,active.id);
    var common=layer(globalRaw,globalRecord,defaults), role=layer(roleRaw,ownRecord,defaults);
    var explicit=Object.assign({},common,role), resolved=Object.assign({},defaults,explicit), values={};
    paintBubble(collector('my',values),true,explicit,resolved);paintBubble(collector('other',values),false,explicit,resolved);
    var hasTyped=!!(globalRecord&&globalRecord.values||ownRecord&&ownRecord.values);
    var normalExplicit=Object.assign({},common,globalRecord&&globalRecord.values||{},globalRecord&&globalRecord.values&&globalRecord.extras||{},role,ownRecord&&ownRecord.values||{},ownRecord&&ownRecord.values&&ownRecord.extras||{});
    var normal=Object.assign({},defaults,normalExplicit);
    if(own(normalExplicit,'bubbleGap'))set(collector('stream',values),'gap',number(normal.bubbleGap,30)+'px',[]);
    var row=collector('row',values),avatar=collector('avatar',values);
    if(own(normalExplicit,'bubbleMaxWidth'))set(row,'max-width',number(normal.bubbleMaxWidth,85)+'%',[]);
    if(own(normalExplicit,'bubbleGapX')){set(row,'margin-left',number(normal.bubbleGapX,0)+'px',[]);set(row,'margin-right',number(normal.bubbleGapX,0)+'px',[]);}
    if(own(normalExplicit,'avatarSize')){set(avatar,'width',number(normal.avatarSize,30)+'px',[]);set(avatar,'height',number(normal.avatarSize,30)+'px',[]);}
    if(own(normalExplicit,'avatarRadius'))set(avatar,'border-radius',number(normal.avatarRadius,50)+'%',[]);
    // For normal text, keep the hierarchy global legacy -> global typed -> role legacy -> role/group typed.
    // Tombstones removed only the relevant scoped legacy text properties above, not old unrelated fields.
    if(hasTyped){
      paintBubble(collector('normal-my',values),true,normalExplicit,normal);
      paintBubble(collector('normal-other',values),false,normalExplicit,normal);
    }
    if(hasTyped) ['myBubble','partnerBubble'].forEach(function(side){
      if(!own(normalExplicit,side+'TailSize')||Number(normal[side+'TailSize'])<=0)return;
      var spec=global.ChatBeauty.tailSpec(normal,side),prefix=side==='myBubble'?'my-tail-':'other-tail-';
      Object.keys(spec).forEach(function(k){values[prefix+k]=spec[k];});
    });
    if(hasTyped){
      ['myBubble','partnerBubble'].forEach(function(side){var position=normal[side+'AvatarPosition'];if(own(normalExplicit,side+'AvatarPosition')&&['top','bottom'].includes(position))values[(side==='myBubble'?'my':'other')+'-avatar-'+position]='1';});
      if(own(normalExplicit,'messageTimePosition')&&normal.messageTimePosition==='above'&&normal.messageTimeVisible!==false)values['time-above']='1';
    }
    setPanel(panel,values,hasTyped);global.MaoChatLayoutDetails?.apply(hasTyped?normal:null,active);global.MaoMessageCardStyle?.paint(document.documentElement,active);return true;
  }
  function install(runtime) {
    if(installed)return;installed=true;
    function refresh(){if(!document.hidden)apply(runtime);}
    global.addEventListener('mao:conversation-open',refresh);
    global.addEventListener('mao:bubble-optin-change',refresh);
    global.addEventListener('mao:message-card-style-change',refresh);
    global.addEventListener('maomao:chat-theme-change',refresh);
    global.addEventListener('pageshow',refresh);
    document.addEventListener('visibilitychange',refresh);
    global.addEventListener('storage',function(event){
      var active=runtime&&runtime.current&&runtime.current(),a=global.__MAO_ACCOUNT_SCOPE__;
      var keys=[GLOBAL_KEY,global.MaoBubbleStyle&&global.MaoBubbleStyle.KEY,global.MaoMessageCardStyle&&global.MaoMessageCardStyle.KEY];
      if(active&&active.type==='role')keys.push(ROLE_PREFIX+active.id);
      if(a&&a.ready&&a.accountId){var prefix='__mao_account_v1__'+encodeURIComponent(a.accountId)+'__';keys=keys.concat(keys.filter(Boolean).map(function(k){return prefix+k;}));}
      if(event.key===null||keys.indexOf(event.key)>=0)refresh();
    });
    apply(runtime);
  }

  global.MAOMAOV21Beauty = Object.freeze({ apply: apply, install: install });
})(window);
