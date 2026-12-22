/* Shared safe worldbook keyword expressions. Not an unrestricted JS regex runner. */
(function (global) {
  'use strict';
  function compile(raw) {
    var s = String(raw || '').trim(), atom = false, groups = 0, alternatives = 0, variable = 0;
    if (!s || s.length > 100 || /[\x00-\x1f\x7f]/.test(s)) return null;
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (c === '\\') {
        var next = s[++i];
        if (!next || /[1-9kpPuxc]/.test(next)) return null; // no backreferences, properties, ambiguous escapes
        atom = next !== 'b' && next !== 'B'; continue;
      }
      if (c === '[') {
        var closed = false;
        for (i++; i < s.length; i++) {
          if (s[i] === '\\') { if (!s[++i] || /[1-9kpPuxc]/.test(s[i])) return null; continue; }
          if (s[i] === ']') { closed = true; break; }
        }
        if (!closed) return null; atom = true; continue;
      }
      if (c === '(') {
        if (s[i+1] === '?') { if (s.slice(i,i+3) !== '(?:') return null; i += 2; }
        groups++; atom = false; continue;
      }
      if (c === ')') { if (--groups < 0) return null; atom = false; continue; }
      if (c === '|') { if (++alternatives > 4) return null; atom = false; continue; }
      if (c === '^' || c === '$') { atom = false; continue; }
      if (c === '*' || c === '+' || c === '?' || c === '{') {
        if (!atom) return null;
        var variableRepeat = true;
        if (c === '{') {
          var m = /^\{(\d{1,2})(?:,(\d{0,2}))?\}/.exec(s.slice(i));
          if (!m) return null;
          var lo = +m[1], hi = m[2] === undefined ? lo : (m[2] === '' ? Infinity : +m[2]);
          if (lo > 32 || hi > 32 || hi < lo) return null;
          variableRepeat = lo !== hi; i += m[0].length - 1;
        }
        if (variableRepeat && ++variable > 1) return null;
        atom = false; continue;
      }
      if (c === '}' || c === ']') return null;
      atom = true;
    }
    if (groups !== 0) return null;
    try { return new RegExp(s, 'iu'); } catch (_) { return null; }
  }
  // Keep current turn first; trim individual messages to bound regex cost.
  function matches(keyword, parts) {
    var re = compile(keyword);
    if (!re) return false;
    return parts.slice(0,9).some(function (part) {
      return re.test(String(part || '').slice(0,1024));
    });
  }
  global.WorldbookTriggerPolicy = {compile: compile, matches: matches};
})(typeof window !== 'undefined' ? window : globalThis);
