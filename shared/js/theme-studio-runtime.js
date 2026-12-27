/* THEME-STUDIO-001 — additive mobile theme workbench adapter.
 * Only applies to the chat list and chat detail. Does not edit ChatBeauty,
 * message schemas, API calls, role IDs, or built-in theme selections.
 */
(function (global) {
  'use strict';
  var KEY = 'maomao_theme_studio_v1';
  var SPECS = {
    list: {
      headerBg: ['color','#FFFFFF'], listBg: ['color','#FFFFFF'],
      itemBg: ['color','#F5F5F5'], textColor: ['color','#111111'], nameAlign:['choice','left',['left','center','right']],
      itemRadius: ['number',14,0,30], itemGap: ['number',8,0,26],
      avatarRadius: ['number',50,0,50], titleSize: ['number',12,10,20],
      headerText: ['color','#111111'], headerSubText: ['color','#777777'],
      headerTitleSize: ['number',23,15,32], navTextSize: ['number',10,8,14],
      coverOpacity: ['number',100,0,100], coverPosition: ['number',50,0,100],
      stageBg: ['color','#FFFFFF'],
      musicBg: ['color','#F5F5F5'], musicText: ['color','#111111'],
      previewColor: ['color','#666666'], previewSize: ['number',10,8,16],
      timeColor: ['color','#888888'], itemBorderColor: ['color','#E1E1E1'],
      itemBorderWidth: ['number',1,0,4], itemPadding: ['number',8,4,22],
      avatarSize: ['number',32,22,60],
      coverImage: ['asset',''], listImage: ['asset','']
    },
    detail: {
      headerBg: ['color','#FFFFFF'], headerText: ['color','#111111'],
      headerSize: ['number',14,11,22], nameAlign:['choice','left',['left','center','right']], chatBg: ['color','#F7F7F9'],
      composerBg: ['color','#F4F4F6'], inputBg: ['color','#FFFFFF'],
      inputRadius: ['number',18,0,32], sendBg: ['color','#111111'],
      dateColor: ['color','#999999'], inputText: ['color','#777777'],
      chatPadding: ['number',12,0,28], headerHeight: ['number',46,36,72],
      composerPadding: ['number',10,4,22], chatImagePosition: ['number',50,0,100],
      chatImage: ['asset','']
    }
  };
  // Optional, version-one extensions. An empty label means use the original
  // displayed text; old packages need not contain any of these fields.
  var HOME_LABELS = {
    navChats:['CHATS',24], navContacts:['CONTACTS',24], navMoments:['MOMENTS',24], navMe:['ME',24],
    actionSearch:['[ SEARCH ]',24], actionAdd:['[ ADD ]',24],
    coverPlace:['TOKYO',40], coverCoordinate:['35.68°N',40], coverDate:['2026.12',32],
    coverQuote:['“ 降り積もる、静寂 ”',96], desktopLabel:['[ RETURN TO DESKTOP ]',48]
  };
  var HOME_LAYOUT = {
    listStructure:['inherit','archive','flat','card'],
    indexRail:['show','hide'], portraitId:['show','hide'],
    avatarSide:['right','left'], textFlow:['nameFirst','summaryFirst','nameLeft','summaryLeft'],
    summaryAlign:['left','center','right'], timePosition:['inline','leading','trailing','below'],
    dividerStyle:['auto','none','solid','dashed','dotted']
  };
  var homeOptional = Object.keys(HOME_LABELS).concat(Object.keys(HOME_LAYOUT));
  Object.keys(HOME_LABELS).forEach(function(k){SPECS.list[k]=['label','',HOME_LABELS[k][1]];});
  Object.keys(HOME_LAYOUT).forEach(function(k){SPECS.list[k]=['choice',HOME_LAYOUT[k][0],HOME_LAYOUT[k]];});
  function labelValue(key,value){
    if (!Object.hasOwn(HOME_LABELS,key) || typeof value!=='string' || Array.from(value).length>HOME_LABELS[key][1] ||
        /[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(value) ||
        /(?:[a-z][a-z0-9+.-]*:\/\/|\/\/|\b(?:javascript|data|blob|file):|\bwww\.)/i.test(value))return null;
    return value.trim();
  }
  var originalText=new WeakMap(), originalsByNode=new WeakMap();
  function putText(el,text){
    if(!el)return;
    if(!text){
      if(!originalText.has(el))return;
      var orig=originalText.get(el);
      el.textContent=orig.text;
      if(orig.aria===null)el.removeAttribute('aria-label');else el.setAttribute('aria-label',orig.aria);
      if(orig.title===null)el.removeAttribute('title');else el.setAttribute('title',orig.title);
      originalText.delete(el);return;
    }
    if(!originalText.has(el))originalText.set(el,{text:el.textContent,aria:el.getAttribute('aria-label'),title:el.getAttribute('title')});
    if(el.textContent!==text)el.textContent=text;
    if(el.tagName==='BUTTON')el.setAttribute('aria-label',text);
    el.setAttribute('title',text);
  }
  function homePresentation(node,values,preview){
    if(!node)return;
    // Preserve listeners and routes. Only fixed, text-only nodes are edited;
    // no contact, message, timestamp, badge or private record is read/written.
    var vals=values||{},q=function(s){return node.querySelector(s);};
    var nav=node.querySelectorAll(preview?'.mock-archive-tabs>span':'.rootnav .tabs>button');
    var actions=node.querySelectorAll(preview?'.mock-archive-actions>span':'.rootnav .rootactions>button');
    var navKeys=['navChats','navContacts','navMoments','navMe','actionSearch','actionAdd'];
    navKeys.forEach(function(k,i){putText(i<4?nav[i]:actions[i-4],vals[k]||'');});
    var place=q(preview?'.mock-cover-place':'.homebanner .caption .mono>span:first-child');
    if(place && !originalsByNode.has(place)){
      originalsByNode.set(place,place.textContent.split(/\s+\/\s+/));
    }
    var orig=place && originalsByNode.get(place)||[];
    putText(place,vals.coverPlace||vals.coverCoordinate?
      (vals.coverPlace||orig[0]||HOME_LABELS.coverPlace[0])+' / '+(vals.coverCoordinate||orig[1]||HOME_LABELS.coverCoordinate[0]):'');
    putText(q(preview?'.mock-cover-date':'.homebanner .caption .mono>span:last-child'),vals.coverDate||'');
    putText(q(preview?'.mock-cover-quote':'.homebanner .caption .serif'),vals.coverQuote||'');
    putText(q(preview?'.mock-conversation-heading':'.r21-desktop-return'),vals.desktopLabel||'');
    var nodeFlags=Object.keys(HOME_LAYOUT);
    nodeFlags.forEach(function(k){
      var a='data-mao-home-'+cssKey(k),v=vals[k],def=HOME_LAYOUT[k][0];
      if(v&&v!==def&&HOME_LAYOUT[k].includes(v))node.setAttribute(a,v);else node.removeAttribute(a);
    });
    node.toggleAttribute('data-mao-home-nav-labels',navKeys.some(function(k){return !!vals[k];}));
    node.toggleAttribute('data-mao-home-cover-labels',['coverPlace','coverCoordinate','coverDate','coverQuote'].some(function(k){return !!vals[k];}));
    node.toggleAttribute('data-mao-home-return-label',!!vals.desktopLabel);
  }
  function defaults(group) {
    var out = {};
    Object.keys(SPECS[group] || {}).forEach(function (key) { out[key] = SPECS[group][key][1]; });
    return out;
  }
  function clean(group, input) {
    var out = defaults(group);
    var spec = SPECS[group] || {};
    if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
    Object.keys(spec).forEach(function (key) {
      var value = input[key], field = spec[key];
      if (field[0] === 'color') {
        if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)) out[key] = value;
      } else if (field[0] === 'label') {
        var label=labelValue(key,value);if(label!==null)out[key]=label;
      } else if (field[0] === 'choice') {
        if (typeof value==='string' && field[2].includes(value)) out[key]=value;
      } else if (field[0] === 'asset') {
        if (typeof value === 'string' && (/^as_[A-Z2-7]{32}$/.test(value) || value === '')) out[key] = value;
      } else if (value !== null && value !== '' && Number.isFinite(Number(value))) {
        out[key] = Math.max(field[2], Math.min(field[3], Number(value)));
      }
    });
    return out;
  }
  function empty() {
    return { v: 1, enabled: { list: false, detail: false }, liveEnabled: { list: false, detail: false }, list: defaults('list'),
      detail: defaults('detail'), presets: [], updatedAt: 0 };
  }
  function normalize(value) {
    var out = empty();
    if (!value || value.v !== 1 || typeof value !== 'object') return out;
    out.enabled.list = !!(value.enabled && value.enabled.list === true);
    out.enabled.detail = !!(value.enabled && value.enabled.detail === true);
    // Old archived enabled flags never silently alter the currently signed visual.
    out.liveEnabled.list = !!(value.liveEnabled && value.liveEnabled.list === true);
    out.liveEnabled.detail = !!(value.liveEnabled && value.liveEnabled.detail === true);
    out.list = clean('list', value.list);
    out.detail = clean('detail', value.detail);
    if (Array.isArray(value.presets)) {
      out.presets = value.presets.slice(0, 20).filter(function (p) {
        return p && typeof p.name === 'string' && p.name.length <= 32 &&
          ['list','detail','bubble'].indexOf(p.tab) >= 0 && p.values && typeof p.values === 'object';
      }).map(function (p) {
        return { id: String(p.id || '').slice(0, 72), name: p.name,
          tab: p.tab, values: p.tab === 'bubble' ? JSON.parse(JSON.stringify(p.values)) : clean(p.tab, p.values) };
      });
    }
    out.updatedAt = Number(value.updatedAt) || 0;
    return out;
  }
  function read() {
    try { return normalize(JSON.parse(global.localStorage.getItem(KEY) || 'null')); }
    catch (e) { return empty(); }
  }
  function save(state) {
    try {
      var value = JSON.stringify(normalize(state));
      global.localStorage.setItem(KEY, value);
      return global.localStorage.getItem(KEY) === value;
    } catch (e) { return false; }
  }
  function cssKey(key) { return key.replace(/[A-Z]/g, function (s) { return '-' + s.toLowerCase(); }); }
  // Stable extension point for future editor panels: register a safe typed field.
  // Extensions provide their own opt-in CSS selector for the generated --ts-* value.
  var EXTENSION_FIELDS = {list:[],detail:[]};
  function registerField(group, field) {
    if (!EXTENSION_FIELDS[group] || !field || typeof field !== 'object') return false;
    var key = field.key;
    if (typeof key !== 'string' || !/^[a-z][a-zA-Z0-9]{1,35}$/.test(key) ||
        Object.prototype.hasOwnProperty.call(SPECS[group],key)) return false;
    var type = field.type;
    if (type !== 'color' && type !== 'number') return false;
    var definition = type === 'color'
      ? ['color',field.default]
      : ['number',field.default,field.min,field.max];
    if (type === 'color' && !/^#[a-f0-9]{6}$/i.test(definition[1])) return false;
    if (type === 'number' && (!Number.isFinite(definition[1]) ||
        !Number.isFinite(definition[2]) || !Number.isFinite(definition[3]) ||
        definition[2] > definition[1] || definition[1] > definition[3])) return false;
    SPECS[group][key] = definition;
    EXTENSION_FIELDS[group].push([key,String(field.label||key).slice(0,40),
      String(field.section||'更多选项').slice(0,24),String(field.unit||'px').slice(0,4)]);
    return true;
  }

  function apply() {
    if (!global.document || !global.location) return;
    var pathname = (global.location.pathname || '').toLowerCase();
    var group = /\/chat-detail\.html$/.test(pathname) ? 'detail' :
      /\/chat\.html$/.test(pathname) ? 'list' : null;
    if (!group) return;
    var shell = global.document.querySelector('.phone-mockup');
    if (!shell) return;
    var state = read(), flag = 'data-ts-' + group;
    function clearGroupVars() {
      // Only this group's own scalar --ts-* variables are removed. The other
      // group's variables, per-role beauty variables and any plugin-owned
      // custom properties are outside this adapter's ownership and stay intact.
      Object.keys(SPECS[group]).forEach(function (key) {
        if (SPECS[group][key][0] === 'asset') return;
        shell.style.removeProperty('--ts-' + group + '-' + cssKey(key));
      });
    }
    // V19 live chat does not apply archived workbench overrides.
    if (group === 'list' || group === 'detail') {
      shell.removeAttribute(flag);
      clearGroupVars();
      if (global.MAOMAOThemeStudioAssets) global.MAOMAOThemeStudioAssets.apply(shell,group,{});
      return;
    }
    Object.keys(SPECS[group]).forEach(function (key) {
      var type=SPECS[group][key][0];
      if (type === 'asset') return;
      var unit=type === 'number' ? 'px' : '';
      if (key === 'avatarRadius' || key === 'coverPosition' ||
          key === 'chatImagePosition') unit='%';
      if (key === 'coverOpacity') unit='%';
      shell.style.setProperty('--ts-' + group + '-' + cssKey(key), state[group][key] + unit);
    });
    shell.setAttribute(flag, '1');
    if (global.MAOMAOThemeStudioAssets) global.MAOMAOThemeStudioAssets.apply(shell,group,state[group]);
  }
  global.MAOMAOThemeStudio = {
    KEY: KEY, SPECS: SPECS, defaults: defaults, clean: clean, normalize: normalize,
    read: read, save: save, cssKey: cssKey, apply: apply,
    EXTENSION_FIELDS: EXTENSION_FIELDS, registerField: registerField,
    HOME_LABELS: HOME_LABELS, homeOptional: homeOptional, labelValue: labelValue, homePresentation: homePresentation
  };
  if (global.document) {
    if (global.document.readyState === 'loading') {
      global.document.addEventListener('DOMContentLoaded', apply, { once: true });
    } else { apply(); }
    global.addEventListener('storage', function (event) { if (event.key === KEY) apply(); });
  }
})(typeof window !== 'undefined' ? window : globalThis);
