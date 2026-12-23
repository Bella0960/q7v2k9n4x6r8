/* Chat regex policy: shared by the editor preview and AI reply cleanup.
 * The saved regex_rules array is authoritative. Never migrate/write on read.
 * No saved array means no active rules, even if the editor shows presets.
 */
(function (global) {
    'use strict';
    var API = {};
    function repairKnownBuiltin(rule) {
        if (!rule || typeof rule !== 'object') return rule;
        var copy = Object.assign({}, rule);
        if (copy.builtin !== true) return copy;
        if (copy.id === 'r_builtin_id' && copy.pattern === '^\\d{4}$' &&
            copy.replacement === '$1') copy.pattern = '^(\\d{4})$';
        if (copy.id === 'r_builtin_xml' && copy.pattern === '<output>(.*?)</output>' &&
            copy.replacement === '$1') copy.pattern = '<output>([\\s\\S]*?)</output>';
        return copy;
    }
    function readSavedRules(storage) {
        try {
            var raw = storage.getItem('regex_rules');
            if (raw == null) return [];
            var parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            return parsed.map(repairKnownBuiltin);
        } catch (error) { return []; }
    }
    function structuredResponse(text) {
        var trimmed = String(text || '').trim();
        return (trimmed[0] === '{' && trimmed.slice(-1) === '}') ||
            (trimmed[0] === '[' && trimmed.slice(-1) === ']');
    }
    // Synchronous chat rendering cannot interrupt JavaScript regex backtracking.
    // Permit a deliberately bounded safe subset for user rules. Unsupported rules
    // are retained verbatim; they never transform/truncate the user's original text.
    var BUILTIN = {
        r_builtin_codeblock: ['^```(?:json)?\\s*([\\s\\S]*?)\\s*```$', '$1'],
        r_builtin_jsonwrap: ['^(\\{[\\s\\S]*\\})$', '$1'],
        r_builtin_missingcomma: ['\\}\\s*\\{', '},{'],
        r_builtin_trailingcomma: [',\\s*([\\]\\}])', '$1'],
        r_builtin_xml: ['<output>([\\s\\S]*?)</output>', '$1'],
        r_builtin_id: ['^(\\d{4})$', '$1'],
        r_builtin_space: ['\\s+', '']
    };
    function trustedBuiltin(rule) {
        var pair = rule && rule.builtin===true && BUILTIN[rule.id];
        return pair && rule.pattern===pair[0] && rule.replacement===pair[1] ? rule.id : null;
    }
    function validateRule(raw) {
        var rule=repairKnownBuiltin(raw), pattern=rule && rule.pattern, replacement=rule && rule.replacement;
        if (typeof pattern!=='string'||!pattern||pattern.length>512) return {ok:false,reason:'表达式为空或超过512字符'};
        if (typeof replacement!=='string') replacement='';
        if (replacement.length>2000) return {ok:false,reason:'替换文本超过2000字符'};
        var builtin=trustedBuiltin(rule);
        if(builtin)return {ok:true,builtin:builtin};
        if (/\$[`']/.test(replacement)) return {ok:false,reason:'为防止文本指数膨胀，不支持整段前缀或后缀替换'};
        var atom=false, groups=0, groupTotal=0, alternatives=0, variable=0, work=0, lazyAllowed=false;
        // At most one unbounded/variable atom; no repeats of groups, lookaround,
        // backreferences or nested quantifiers. Fixed repeats are small and bounded.
        for(var i=0;i<pattern.length;i++){
            var ch=pattern[i];
            if(ch==='\\'){
                var next=pattern[++i];
                if(!next||/[1-9kpPuxc]/.test(next))return {ok:false,reason:'不支持反向引用、属性或复杂转义'};
                atom=next!=='b'&&next!=='B';work++;lazyAllowed=false;continue;
            }
            if(ch==='['){
                var closed=false;
                for(i++;i<pattern.length;i++){
                    if(pattern[i]==='\\'){if(!pattern[++i]||/[1-9kpPuxc]/.test(pattern[i]))return {ok:false,reason:'字符集含不支持的转义'};continue;}
                    if(pattern[i]===']'){closed=true;break;}
                }
                if(!closed)return {ok:false,reason:'字符集没有闭合'};
                atom=true;work++;lazyAllowed=false;continue;
            }
            if(ch==='('){
                if(pattern[i+1]==='?'){if(pattern.slice(i,i+3)!=='(?:')return {ok:false,reason:'不支持前瞻、后顾或命名捕获'};i+=2;}
                if(++groupTotal>16)return {ok:false,reason:'捕获组过多'};
                groups++;atom=false;lazyAllowed=false;continue;
            }
            if(ch===')'){if(--groups<0)return {ok:false,reason:'捕获组没有闭合'};atom=false;lazyAllowed=false;continue;}
            if(ch==='|'){if(++alternatives>4)return {ok:false,reason:'分支过多，可能阻塞聊天'};atom=false;lazyAllowed=false;continue;}
            if(ch==='^'||ch==='$'){atom=false;lazyAllowed=false;continue;}
            if(ch==='?'&&lazyAllowed){lazyAllowed=false;continue;}
            if(ch==='*'||ch==='+'||ch==='?'||ch==='{'){
                if(!atom)return {ok:false,reason:'不支持重复捕获组、嵌套或连续量词'};
                var repeat=true;
                if(ch==='{'){
                    var m=/^\{(\d{1,2})(?:,(\d{0,2}))?\}/.exec(pattern.slice(i));
                    if(!m)return {ok:false,reason:'重复次数超出安全范围'};
                    var lo=Number(m[1]),hi=m[2]===undefined?lo:(m[2]===''?Infinity:Number(m[2]));
                    if(lo>32||hi<lo||hi>32)return {ok:false,reason:'固定或范围重复最多32次'};
                    repeat=lo!==hi;work+=Math.max(0,hi-1);i+=m[0].length-1;
                }
                if(repeat&&++variable>1)return {ok:false,reason:'多个可变长度量词可能阻塞聊天'};
                atom=false;lazyAllowed=true;continue;
            }
            if(ch==='}'||ch===']')return {ok:false,reason:'表达式括号不匹配'};
            atom=true;work++;lazyAllowed=false;
        }
        if(groups!==0||work>256)return {ok:false,reason:'表达式过于复杂或括号未闭合'};
        try{return {ok:true,regex:new RegExp(pattern,'g'),variable:variable,work:Math.max(1,work),replacement:replacement};}
        catch(_){return {ok:false,reason:'表达式格式不正确'};}
    }
    function builtinResult(input,id) {
        var count=0,text=input;
        if(id==='r_builtin_codeblock'){
            if(input.length>=6&&input.startsWith('```')&&input.endsWith('```')){var start=input.startsWith('```json')&&input.length>=10?7:3;text=input.slice(start,-3).trim();count=1;}
        }else if(id==='r_builtin_jsonwrap'){
            if(input.startsWith('{')&&input.endsWith('}'))count=1;
        }else if(id==='r_builtin_id'){
            if(/^\d{4}$/.test(input))count=1;
        }else if(id==='r_builtin_xml'){
            var parts=[],start=0,open,close;
            while((open=input.indexOf('<output>',start))!==-1){close=input.indexOf('</output>',open+8);if(close===-1)break;parts.push(input.slice(start,open),input.slice(open+8,close));start=close+9;count++;}
            if(count){parts.push(input.slice(start));text=parts.join('');}
        }else if(id==='r_builtin_space'){
            text=input.replace(/\s+/g,function(){count++;return '';});
        }else if(structuredResponse(input)){
            if(id==='r_builtin_missingcomma')text=input.replace(/\}\s*\{/g,function(){count++;return '},{';});
            else if(id==='r_builtin_trailingcomma')text=input.replace(/,\s*([\]\}])/g,function(_,closing){count++;return closing;});
        }
        return {text:text,count:count};
    }
    function applyTextDetailed(input,rules) {
        var out=String(input==null?'':input), hits=[],skipped=[],budget=0,active=0;
        if(!Array.isArray(rules))return {text:out,hits:hits,skipped:skipped};
        for(var i=0;i<rules.length;i++){
            var item=repairKnownBuiltin(rules[i]);if(!item||item.enabled!==true)continue;
            var name=String(item.name||item.id||'规则 '+(i+1));
            var result=validateRule(item);
            if(!result.ok){skipped.push({name:name,reason:result.reason});continue;}
            if(++active>128){skipped.push({name:name,reason:'本轮启用规则数量超过安全预算'});continue;}
            if(result.builtin){var transformed=builtinResult(out,result.builtin);out=transformed.text;if(transformed.count)hits.push({name:name,count:transformed.count});continue;}
            // No partial replacements: oversized or expensive input keeps its
            // complete original string. Long literals remain supported.
            var estimatedWork=out.length*result.work*(result.variable?Math.max(1,out.length):1);
            if(out.length>200000||(result.variable&&out.length>4096)||!Number.isSafeInteger(estimatedWork)||budget+estimatedWork>24000000){skipped.push({name:name,reason:'本次文本超出安全执行预算，已保留原文'});continue;}
            budget+=estimatedWork;
            try{
                var matches=0,m;
                while((m=result.regex.exec(out))!==null){matches++;if(m[0]==='')result.regex.lastIndex++;if(matches>200000)break;}
                if(!matches)continue;
                // Raw replacement may contain capture references, but one
                // input span cannot be copied unboundedly across matches.
                var captures=(result.replacement.match(/\$(?:&|\d{1,2})/g)||[]).length;
                var upper=out.length*(1+captures)+(result.replacement.length*matches);
                if(matches>200000||upper>1000000){skipped.push({name:name,reason:'替换结果可能过大，已保留原文'});continue;}
                result.regex.lastIndex=0;var replaced=out.replace(result.regex,result.replacement);
                if(replaced.length>1000000){skipped.push({name:name,reason:'替换结果过大，已保留原文'});continue;}
                out=replaced;hits.push({name:name,count:matches});
            }catch(_){skipped.push({name:name,reason:'执行失败，已保留原文'});}
        }
        return {text:out,hits:hits,skipped:skipped};
    }
    function applyText(input,rules){return applyTextDetailed(input,rules).text;}
    API.repairKnownBuiltin = repairKnownBuiltin;
    API.readSavedRules = readSavedRules;
    API.applyText = applyText;
    API.applyTextDetailed = applyTextDetailed;
    API.validateRule = validateRule;
    API.applySaved = function (input, storage) {
        return applyText(input, readSavedRules(storage));
    };
    // A faithful description of active text-output substitutions for the model.
    // Deterministic applySaved() is still the authority: a language model cannot
    // be relied upon to execute arbitrary regular expressions exactly.
    API.buildSystemRules = function (storage) {
        var saved = readSavedRules(storage);
        var lines = [];
        for (var i = 0; i < saved.length; i++) {
            var rule = repairKnownBuiltin(saved[i]);
            if (!rule || rule.enabled !== true || typeof rule.pattern !== 'string' ||
                !rule.pattern || rule.pattern.length > 512) continue;
            // JSON-only repair presets do not govern natural chat responses.
            if (rule.builtin === true &&
                (rule.id === 'r_builtin_missingcomma' ||
                 rule.id === 'r_builtin_trailingcomma')) continue;
            if (!validateRule(rule).ok) continue;
            var replacement = typeof rule.replacement === 'string' ? rule.replacement : '';
            var name = String(rule.name || ('规则 ' + (i + 1))).trim();
            lines.push((lines.length + 1) + '. ' + JSON.stringify(name) +
                '：匹配 ' + JSON.stringify(rule.pattern) +
                '，替换为 ' + JSON.stringify(replacement));
        }
        if (!lines.length) return '';
        return '【启用的全局正则 · 文本输出格式】\n' +
            '以下是用户保存的输出替换规则。回复应尽量符合其结果，不要复述规则本身；' +
            '这些规则只约束输出文字，不改变角色身份、全局协议或世界书事实。' +
            '最终精确替换仍由客户端在收到回复后执行。\n' + lines.join('\n');
    };
    global.ChatRegexPolicy = API;
})(window);
