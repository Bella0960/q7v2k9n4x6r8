/* MAOMAO role heart policy
 * Pure marker parsing and role-scoped heart history. No DOM, network, or schema migration.
 */
(function (global) {
  'use strict';

  var PREFIX = 'chat_heart_history_v2_';
  var LEGACY_PREFIX = 'chat_heart_history_v1_';
  var MAX_HISTORY = 24;
  var MAX_TEXT = 200;

  function text(value) {
    return String(value == null ? '' : value).trim();
  }

  function fail(code) {
    return { ok: false, code: code, records: [] };
  }

  function resolveScope(options) {
    options = options || {};
    var conversationId = text(options.conversationId);
    var speakerId = text(options.speakerId);
    var isGroupChat = options.isGroupChat === true;
    if (!conversationId || !speakerId) return null;
    // A group conversation ID is never a valid substitute for a member ID.
    if (isGroupChat && speakerId === conversationId) return null;
    return {
      conversationId: conversationId,
      speakerId: speakerId,
      isGroupChat: isGroupChat,
      legacyRoleId: !isGroupChat ? text(options.legacyRoleId || conversationId) : ''
    };
  }

  function storageKey(options) {
    var scope = resolveScope(options);
    if (!scope) return '';
    // Encode the pair as one JSON tuple. A separator between two independently
    // encoded IDs is ambiguous because encodeURIComponent leaves "_" unchanged.
    return PREFIX + encodeURIComponent(JSON.stringify([
      scope.conversationId, scope.speakerId
    ]));
  }

  function legacyStorageKey(scope) {
    return LEGACY_PREFIX + encodeURIComponent(scope.conversationId) + '_' +
      encodeURIComponent(scope.speakerId);
  }

  var HEART_KEYS = {
    innervoice: true,
    innerthought: true,
    innerthoughts: true,
    innermonologue: true,
    heart: true,
    heartvoice: true,
    heartthought: true,
    voiceover: true,
    '心': true,
    '心声': true,
    '心聲': true,
    '内心独白': true,
    '內心獨白': true,
    '内心': true,
    '內心': true
  };

  function normalizedHeartKey(key) {
    return String(key == null ? '' : key).replace(/[\s_-]+/g, '').toLowerCase();
  }

  function isHeartKey(key) {
    var rawKey = text(key);
    if (HEART_KEYS[rawKey]) return true;
    var normalized = normalizedHeartKey(rawKey);
    return !!normalized && normalized !== '心声' && !!HEART_KEYS[normalized];
  }

  function collectHeartValue(value, out, depth) {
    if (depth > 4 || out.length >= 6) return;
    if (typeof value === 'string') {
      var item = text(value);
      if (item) pushHeart(out, item);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(function (entry) {
        if (out.length < 6) collectHeartValue(entry, out, depth + 1);
      });
      return;
    }
    if (!value || typeof value !== 'object') return;
    ['text', 'content', 'voice', 'innerVoice', 'inner_voice', 'thought'].forEach(function (key) {
      if (out.length >= 6) return;
      if (Object.prototype.hasOwnProperty.call(value, key)) collectHeartValue(value[key], out, depth + 1);
    });
  }

  function pushHeart(list, value) {
    var item = text(value).slice(0, MAX_TEXT);
    if (item && list.indexOf(item) < 0) list.push(item);
  }

  function collectJsonHearts(value, out, depth, inheritedHeart) {
    if (depth > 4 || out.length >= 6) return;
    if (typeof value === 'string') {
      if (inheritedHeart) pushHeart(out, value);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(function (entry) {
        collectJsonHearts(entry, out, depth + 1, inheritedHeart);
      });
      return;
    }
    if (!value || typeof value !== 'object') return;
    Object.keys(value).forEach(function (key) {
      if (out.length >= 6) return;
      var entry = value[key];
      if (isHeartKey(key)) {
        collectHeartValue(entry, out, depth + 1);
        return;
      }
      // Some compatible gateways wrap the model JSON in data/result/response/reply.
      if (/^(?:data|result|response|reply|messages|replies)$/i.test(key)) collectJsonHearts(entry, out, depth + 1, inheritedHeart);
    });
  }

  function parseJsonHeartFields(source) {
    var trimmed = text(source);
    if (!trimmed) return [];
    var fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
    if (fenceMatch) trimmed = trimText(fenceMatch[1]);
    if (!trimmed || (trimmed.charAt(0) !== '{' && trimmed.charAt(0) !== '[')) return [];
    var parsed;
    try { parsed = JSON.parse(trimmed); } catch (_) { return []; }
    var hearts = [];
    collectJsonHearts(parsed, hearts, 0, false);
    return hearts;
  }

  function trimText(value) {
    return String(value == null ? '' : value).trim();
  }

  // Explicit role-authored fiction and private avatar notes use different fields.
  // Provider analysis is never a source for either channel.
  var heartLabels=['角色心声','角色心聲','心','心声','心聲','内心','內心','inner_voice','heart'];
  var asideLabels=['角色思考','角色想法','角色独白','角色獨白','角色内心独白','角色內心獨白','role_thought','character_thought','role_aside'];
  var labels='角色心声|角色心聲|心声|心聲|内心|內心|心|inner[_ -]?voice|heart|角色思考|角色想法|角色独白|角色獨白|角色内心独白|角色內心獨白|role[_ -]?thought|character[_ -]?thought|role[_ -]?aside';
  var bracketStart=new RegExp('([\\[【［(（])\\s*('+labels+')\\s*[:：]\\s*','gi');
  var xmlField=new RegExp('<('+labels+')\\s*>([\\s\\S]*?)(<\\/\\1\\s*>|$)','gi');
  function isAside(k){return asideLabels.some(function(a){return normalizedHeartKey(a)===normalizedHeartKey(k);});}
  function removeReasoning(raw){
    return String(raw==null?'':raw).replace(/<(think|thinking|analysis|reasoning)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,'')
      .replace(/<\/?(?:think|thinking|analysis|reasoning)\b[^>]*(?:>|$)/gi,'');
  }
  function jsonAsides(obj, list, depth) {
    if(!obj || typeof obj!=='object' || depth>4 || list.length>=6)return;
    if(Array.isArray(obj)){obj.forEach(function(x){jsonAsides(x,list,depth+1);});return;}
    Object.keys(obj).forEach(function(k){
      if(isAside(k)||k==='roleThoughtText'){if(typeof obj[k]==='string')pushHeart(list,removeReasoning(obj[k]));}
      else if(/^(?:data|result|reply|response|messages|replies)$/i.test(k))jsonAsides(obj[k],list,depth+1);
    });
  }
  // Quote offsets in JSON containers are opaque to the preliminary action scan.
  // Avoid rescanning the entire prefix once per note in a long response.
  function protectedJsonStrings(s){
    if(!s.includes('"')||(!s.includes('{')&&!s.includes('[')))return function(){return false;};
    var ranges=[],depth=0,start=-1,escaped=false;
    for(var i=0;i<s.length;i++){var c=s[i];
      if(start>=0){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"'){ranges.push([start,i]);start=-1;}continue;}
      if(c==='{')depth++;else if(c==='['&&/^\s*["{[]/.test(s.slice(i+1,i+12)))depth++;
      else if((c==='}'||c===']')&&depth)depth--;else if(c==='"'&&depth)start=i;
    }
    if(start>=0)ranges.push([start,s.length]);
    return function(pos){var lo=0,hi=ranges.length-1;while(lo<=hi){var mid=(lo+hi)>>1,r=ranges[mid];if(pos<r[0])hi=mid-1;else if(pos>r[1])lo=mid+1;else return true;}return false;};
  }
  function privateEnvelope(s){
    s=String(s||'').trim().replace(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i,'$1');
    if(!/^[{\[]/.test(s)||!/"(?:reasoning(?:_content)?|analysis|thinking|role[_ -]?thought(?:text)?|character[_ -]?thought|inner[_ -]?voice|heart|心声|角色思考)"\s*:/i.test(s))return false;
    try{var v=JSON.parse(s);return !!v&&typeof v==='object';}catch(_){return false;}
  }
  function extractMarkers(raw, outerOnly) {
    var source=removeReasoning(raw), hearts=[], thoughts=[];
    if(!/[\[【［(（<{\x60]/.test(source))return {text:source,hearts:hearts,thoughts:thoughts};
    var json=source.trim().replace(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i,'$1');
    if(!outerOnly && /^[{\[]/.test(json)){
      hearts=parseJsonHeartFields(source);
      try{jsonAsides(JSON.parse(json),thoughts,0);}catch(_){}
    }
    var ignore=outerOnly?protectedJsonStrings(source):function(){return false;};
    var beforeXml=source;source=source.replace(xmlField,function(all,k,v,closed,offset){if(ignore(offset))return all;if(closed)pushHeart(isAside(k)?thoughts:hearts,v);return '';});
    if(outerOnly&&source!==beforeXml)ignore=protectedJsonStrings(source);
    var kept='',last=0,m; bracketStart.lastIndex=0;
    while((m=bracketStart.exec(source))){
      if(ignore(m.index))continue;
      var start=bracketStart.lastIndex,round=/[(（]/.test(m[1]),n=1,i=start;
      for(;i<source.length;i++){
        var ch=source.charAt(i);
        if((round?'(（':'[【［').includes(ch))n++;
        else if((round?')）':']】］').includes(ch)&&!--n)break;
      }
      kept+=source.slice(last,m.index);
      if(n===0)pushHeart(isAside(m[2])?thoughts:hearts,source.slice(start,i));
      last=n===0?i+1:source.length; bracketStart.lastIndex=last;
      if(last===source.length)break;
    }
    return {text:(kept+source.slice(last)).replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trimEnd(),hearts:hearts,thoughts:thoughts};
  }
  function stripMarkers(raw) {
    var s=extractMarkers(raw).text;
    // Withhold incomplete metadata prefixes while chunks arrive, never render provider JSON metadata.
    if(/^\s*(?:\{|\[\s*["{\[]|\x60\x60\x60json\b)/i.test(s))return '';
    var start=s.match(/[\[【［(（<]\s*([\w\u3400-\u9fff _-]*)$/u);
    if(start){var stem=normalizedHeartKey(start[1]);if(heartLabels.concat(asideLabels,['think','thinking','analysis','reasoning']).some(function(k){return normalizedHeartKey(k).indexOf(stem)===0;}))s=s.slice(0,start.index);}
    return s;
  }

  function findByTurn(storage, options, turnId) {
    var wanted = text(turnId);
    if (!wanted) return { ok: false, code: 'turn', records: [], record: null, text: '' };
    var history = readHistory(storage, options);
    if (!history.ok) return { ok: false, code: history.code, records: [], record: null, text: '' };
    var matched = history.records.filter(function (record) {
      return text(record.turnId) === wanted;
    });
    var joined = matched.map(function (record) { return text(record.text); })
      .filter(Boolean).join('\n').slice(0, MAX_TEXT);
    return {
      ok: true,
      code: 'ok',
      records: matched,
      record: matched.length ? matched[matched.length - 1] : null,
      text: joined
    };
  }

  function normalizeRecord(item, scope, requireIdentity) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    if (requireIdentity && (item.conversationId == null || item.speakerId == null)) return null;
    var value = text(item.text);
    var createdAt = Number(item.createdAt);
    if (!value || !isFinite(createdAt) || createdAt < 0) return null;
    if (item.conversationId != null && String(item.conversationId) !== scope.conversationId) return null;
    if (item.speakerId != null && String(item.speakerId) !== scope.speakerId) return null;
    return Object.assign({}, item, {
      id: text(item.id) || ('heart-' + createdAt),
      text: value.slice(0, MAX_TEXT),
      createdAt: createdAt,
      conversationId: scope.conversationId,
      speakerId: scope.speakerId
    });
  }

  function readHistory(storage, options) {
    var scope = resolveScope(options);
    if (!scope) return fail('scope');
    if (!storage || typeof storage.getItem !== 'function') return fail('storage');

    var raw;
    try {
      raw = storage.getItem(storageKey(options));
    } catch (_) {
      return fail('read');
    }

    if (raw != null) {
      var parsed;
      try { parsed = JSON.parse(raw); } catch (_) { return fail('corrupt'); }
      if (!Array.isArray(parsed)) return fail('corrupt');
      var records = [];
      for (var i = 0; i < parsed.length; i++) {
        // V2 records must carry their own identity; the key is not sufficient
        // evidence of ownership.
        var record = normalizeRecord(parsed[i], scope, true);
        if (!record) return fail('corrupt');
        records.push(record);
      }
      return { ok: true, code: 'ok', records: records.slice(-MAX_HISTORY), legacy: false };
    }

    // V1 used "<encoded conversation>_<encoded speaker>". Since "_" is not
    // escaped by encodeURIComponent, distinct ID pairs could share one key.
    // Read a V1 history only when every record proves the exact pair. Never
    // infer ownership from the key or rewrite/delete an ambiguous legacy value.
    var ambiguousLegacy = false;
    var legacyRaw;
    try {
      legacyRaw = storage.getItem(legacyStorageKey(scope));
    } catch (_) {
      return fail('read');
    }
    if (legacyRaw != null) {
      var legacyParsed;
      try { legacyParsed = JSON.parse(legacyRaw); } catch (_) { return fail('corrupt'); }
      if (!Array.isArray(legacyParsed)) return fail('corrupt');
      var legacyRecords = [];
      for (var j = 0; j < legacyParsed.length; j++) {
        var item = legacyParsed[j];
        if (!item || typeof item !== 'object' || Array.isArray(item)) return fail('corrupt');
        if (item.conversationId == null || item.speakerId == null ||
            String(item.conversationId) !== scope.conversationId ||
            String(item.speakerId) !== scope.speakerId) {
          ambiguousLegacy = true;
          break;
        }
        var legacyRecord = normalizeRecord(item, scope, true);
        if (!legacyRecord) return fail('corrupt');
        legacyRecords.push(legacyRecord);
      }
      if (!ambiguousLegacy && legacyRecords.length) {
        return { ok: true, code: 'legacy_v1', records: legacyRecords.slice(-MAX_HISTORY), legacy: true };
      }
    }

    // Only direct chats may read the older single-role latest-value key.
    if (!scope.isGroupChat && scope.legacyRoleId) {
      var legacy;
      try { legacy = storage.getItem('latest_heart_' + scope.legacyRoleId); }
      catch (_) { return fail('read'); }
      var legacyText = text(legacy);
      if (legacyText) {
        return {
          ok: true,
          code: 'legacy',
          legacy: true,
          records: [{
            id: 'legacy-' + scope.conversationId,
            text: legacyText.slice(0, MAX_TEXT),
            createdAt: 0,
            conversationId: scope.conversationId,
            speakerId: scope.speakerId
          }]
        };
      }
    }

    if (ambiguousLegacy) {
      return { ok: true, code: 'legacy_ambiguous', records: [], legacy: false };
    }
    return { ok: true, code: 'ok', records: [], legacy: false };
  }

  function appendHearts(storage, options, values, now) {
    var scope = resolveScope(options);
    if (!scope) return fail('scope');
    if (!storage || typeof storage.getItem !== 'function' ||
        typeof storage.setItem !== 'function') return fail('storage');

    var hearts = (Array.isArray(values) ? values : []).map(function (value) {
      return text(value).slice(0, MAX_TEXT);
    }).filter(Boolean);
    if (!hearts.length) return readHistory(storage, options);

    var previous = readHistory(storage, options);
    if (!previous.ok) return previous;

    var timestamp = Number(now);
    if (!isFinite(timestamp) || timestamp < 0) timestamp = Date.now();
    var next = previous.records.slice();
    hearts.forEach(function (value, index) {
      next.push({
        id: 'heart-' + timestamp + '-' + (next.length + index + 1),
        text: value,
        createdAt: timestamp,
        turnId: text(options.turnId),
        conversationId: scope.conversationId,
        speakerId: scope.speakerId
      });
    });
    next = next.slice(-MAX_HISTORY);

    var key = storageKey(options);
    try {
      storage.setItem(key, JSON.stringify(next));
    } catch (_) {
      return fail('write');
    }

    // A successful write is not reported until the primary record can be read back.
    var verified = readHistory(storage, options);
    if (!verified.ok || !verified.records.length ||
        verified.records[verified.records.length - 1].text !== hearts[hearts.length - 1]) {
      return fail('verify');
    }

    // Keep the old direct-chat latest value for older page builds. Never write
    // a shared group key, because that would reintroduce cross-member leakage.
    if (!scope.isGroupChat && scope.legacyRoleId) {
      try { storage.setItem('latest_heart_' + scope.legacyRoleId, hearts[hearts.length - 1]); }
      catch (_) { /* The versioned history is authoritative. */ }
    }
    return { ok: true, code: 'ok', records: verified.records };
  }

  function getLatest(storage, options) {
    var result = readHistory(storage, options);
    if (!result.ok) return result;
    return {
      ok: true,
      code: result.code,
      records: result.records,
      record: result.records.length ? result.records[result.records.length - 1] : null
    };
  }

  function buildPrompt(options) {
    options = options || {};
    var lines = [
      '【角色心声与人格一致性】',
      '心声是本轮发言者自己没有说出口的短暂念头，不是第二段对话，也不是旁白。',
      '严格遵循本轮已经加载的角色人设、世界书、记忆、关系和说话习惯，不为生成心声改变角色身份、价值观或表达方式。',
      '每一轮角色回复都必须生成一条隐藏心声，无论界面是否显示心声，都不得省略或停止生成。',
      '在整条回复最后另起一行输出且只输出一次：[心声:简短的内心念头]。心声必须单独放在该标记中，不混入可见回复正文或译文，不重复正文，也不代替正常回复。',
      '只表达角色自身可以合理知道的感受和判断；不替用户或其他成员猜心，不把猜测写成事实，不虚构已经发生的经历或已执行的现实动作。',
      '心声不得变成对用户的要求、压力或情绪操控；不要解释隐藏标记。'
    ];
    if (options.isGroupChat === true) {
      lines.push('群聊中只记录本轮明确发言者自己的心声，不替其他成员生成或引用其私人想法；每位成员的心声必须彼此隔离。');
    }
    return lines.join('\n');
  }

  global.ChatHeartPolicy = Object.freeze({
    extractMarkers: extractMarkers,
    stripMarkers: stripMarkers,
    removeReasoning: removeReasoning,
    privateEnvelope: privateEnvelope,
    findByTurn: findByTurn,
    storageKey: storageKey,
    readHistory: readHistory,
    appendHearts: appendHearts,
    getLatest: getLatest,
    buildPrompt: buildPrompt,
    maxHistory: MAX_HISTORY,
    maxText: MAX_TEXT
  });
})(window);
