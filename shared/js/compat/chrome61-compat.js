/*
 * MAOMAO Chrome 61 compatibility layer.
 * Loaded before every app script on classic HTML pages. Keep this file ES5:
 * it must parse on Android 8.1 / MIUI Browser 10.4.8 (Chrome 61 core).
 */
(function (root) {
  'use strict';

  root.__MAO_BOOT_ERRORS__ = [];
  root.addEventListener('error', function (event) {
    try {
      root.__MAO_BOOT_ERRORS__.push({
        type: 'error',
        message: event.message || String(event.error || ''),
        source: event.filename || '',
        line: event.lineno || 0,
        column: event.colno || 0,
        stack: event.error && event.error.stack ? String(event.error.stack) : ''
      });
    } catch (_) {}
  });
  root.addEventListener('unhandledrejection', function (event) {
    try {
      var reason = event.reason;
      root.__MAO_BOOT_ERRORS__.push({
        type: 'rejection',
        message: reason && reason.message ? reason.message : String(reason || ''),
        stack: reason && reason.stack ? String(reason.stack) : ''
      });
    } catch (_) {}
  });

  if (!root.globalThis) root.globalThis = root;


  /*
   * Android 8.1 / MIUI Browser 10.4.8 reports a Chrome 61 core where Web Locks
   * (Chrome 69+) does not exist. Chat history, wallet and scheduled jobs fail
   * closed without navigator.locks, so old Chromium needs a compatible lock
   * manager instead of silently dropping those features. Only install it on
   * Chromium 61-68 so modern browsers keep their native, stricter locking.
   */
  if (!root.navigator.locks && /Chrome\/(6[1-8])\b/.test(root.navigator.userAgent || '')) {
    (function (navigatorObject) {
      var PREFIX = '__mao_legacy_weblock__:';
      var clientId = 'legacy-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
      var chains = {};
      var localHeld = {};
      var TTL = 20000;
      function clock() { return Date.now(); }
      function lockKey(name) { return PREFIX + String(name); }
      function removeStored(name, token) {
        try {
          var raw = root.localStorage.getItem(lockKey(name));
          if (!raw) return;
          var record = JSON.parse(raw);
          if (!record || String(record.token) !== String(token)) return;
          root.localStorage.removeItem(lockKey(name));
        } catch (e) {}
      }
      function readStored(name) {
        try {
          var raw = root.localStorage.getItem(lockKey(name));
          if (!raw) return null;
          var record = JSON.parse(raw);
          if (!record || !record.name || !record.token) return null;
          if (Number(record.expiresAt) > 0 && Number(record.expiresAt) <= clock()) {
            removeStored(name, record.token);
            return null;
          }
          return record;
        } catch (e) { return null; }
      }
      function busyByOther(name) {
        if (localHeld[name]) return true;
        var record = readStored(name);
        return !!(record && record.clientId !== clientId);
      }
      function acquire(name, mode) {
        if (localHeld[name] || readStored(name)) return null;
        var token = clientId + '-' + Math.random().toString(36).slice(2);
        var expiresAt = clock() + TTL;
        var record = { name: String(name), mode: String(mode || 'exclusive'), token: token, clientId: clientId, expiresAt: expiresAt };
        try { root.localStorage.setItem(lockKey(name), JSON.stringify(record)); }
        catch (e) { return null; }
        var confirmed = readStored(name);
        if (!confirmed || confirmed.token !== token) return null;
        localHeld[name] = token;
        var heartbeat = root.setInterval(function () {
          if (localHeld[name] !== token) return;
          var current = readStored(name);
          if (current && current.token === token) {
            current.expiresAt = clock() + TTL;
            try { root.localStorage.setItem(lockKey(name), JSON.stringify(current)); } catch (e) {}
          }
        }, 5000);
        return {
          lock: { name: String(name), mode: String(mode || 'exclusive'), clientId: clientId },
          release: function () {
            if (localHeld[name] !== token) return;
            root.clearInterval(heartbeat);
            delete localHeld[name];
            removeStored(name, token);
          }
        };
      }
      function runWithLock(name, mode, options, callback) {
        if (options && options.ifAvailable) {
          if (busyByOther(name)) return Promise.resolve().then(function () { return callback(null); });
          var immediate = acquire(name, mode);
          if (!immediate) return Promise.resolve().then(function () { return callback(null); });
          var returned;
          try { returned = callback(immediate.lock); }
          catch (error) { immediate.release(); return Promise.reject(error); }
          return Promise.resolve(returned).then(function (value) {
            immediate.release(); return value;
          }, function (error) {
            immediate.release(); throw error;
          });
        }
        var previous = chains[name] || Promise.resolve();
        var run = previous.catch(function () {}).then(function () {
          return new Promise(function (resolve, reject) {
            function attempt() {
              var entry = acquire(name, mode);
              if (!entry) { root.setTimeout(attempt, 20); return; }
              var returned;
              try { returned = callback(entry.lock); }
              catch (error) { entry.release(); reject(error); return; }
              Promise.resolve(returned).then(function (value) {
                entry.release(); resolve(value);
              }, function (error) {
                entry.release(); reject(error);
              });
            }
            attempt();
          });
        });
        var settled = run.then(function () {}, function () {});
        chains[name] = settled;
        settled.then(function () { if (chains[name] === settled) delete chains[name]; });
        return run;
      }
      var lockManager = {
        request: function (name, optionsOrCallback, maybeCallback) {
          var options = typeof optionsOrCallback === 'function' ? {} : (optionsOrCallback || {});
          var callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback;
          if (typeof callback !== 'function') return Promise.reject(new TypeError('A lock callback is required'));
          return runWithLock(String(name), options.mode || 'exclusive', options, callback);
        },
        query: function () {
          var held = [];
          try {
            for (var i = 0; i < root.localStorage.length; i += 1) {
              var key = root.localStorage.key(i);
              if (!key || key.indexOf(PREFIX) !== 0) continue;
              var name = key.slice(PREFIX.length);
              var record = readStored(name);
              if (record) held.push({ name: record.name, mode: record.mode || 'exclusive', clientId: record.clientId || '' });
            }
          } catch (e) {}
          return Promise.resolve({ held: held, pending: [] });
        }
      };
      try {
        Object.defineProperty(navigatorObject, 'locks', { configurable: true, enumerable: true, value: lockManager });
      } catch (e) {
        try { navigatorObject.locks = lockManager; } catch (error) {}
      }
    })(root.navigator);
  }

  if (!root.queueMicrotask) {
    root.queueMicrotask = function (fn) {
      Promise.resolve().then(fn).catch(function (error) {
        setTimeout(function () { throw error; }, 0);
      });
    };
  }

  if (!root.Promise.allSettled) {
    root.Promise.allSettled = function (list) {
      return Promise.all((list || []).map(function (item) {
        return Promise.resolve(item).then(function (value) {
          return { status: 'fulfilled', value: value };
        }, function (reason) {
          return { status: 'rejected', reason: reason };
        });
      }));
    };
  }

  if (!root.Promise.prototype.finally) {
    root.Promise.prototype.finally = function (onSettled) {
      var proto = Object.getPrototypeOf(this).constructor || root.Promise;
      var callback = typeof onSettled === 'function' ? onSettled : function () {};
      return this.then(function (value) {
        return proto.resolve(callback()).then(function () { return value; });
      }, function (reason) {
        return proto.resolve(callback()).then(function () { throw reason; });
      });
    };
  }

  if (!Array.prototype.at) {
    Object.defineProperty(Array.prototype, 'at', {
      configurable: true, writable: true,
      value: function (index) {
        var i = Number(index) || 0;
        if (i < 0) i = this.length + i;
        return i >= 0 && i < this.length ? this[i] : undefined;
      }
    });
  }
  if (!String.prototype.at) {
    Object.defineProperty(String.prototype, 'at', {
      configurable: true, writable: true,
      value: function (index) {
        var i = Number(index) || 0;
        if (i < 0) i = this.length + i;
        return i >= 0 && i < this.length ? this.charAt(i) : undefined;
      }
    });
  }

  if (!String.prototype.trimStart) {
    String.prototype.trimStart = function () { return this.replace(/^\s+/, ''); };
  }
  if (!String.prototype.trimEnd) {
    String.prototype.trimEnd = function () { return this.replace(/\s+$/, ''); };
  }

  if (!String.prototype.matchAll) {
    String.prototype.matchAll = function (regexp) {
      var flags = regexp && regexp.flags ? regexp.flags : '';
      if (flags.indexOf('g') < 0) flags += 'g';
      var re = regexp instanceof RegExp ? new RegExp(regexp.source, flags) : new RegExp(String(regexp), flags);
      var out = [];
      var match = re.exec(this);
      while (match) {
        match.index = match.index;
        match.input = String(this);
        out.push(match);
        if (match[0] === '') re.lastIndex += 1;
        match = re.exec(this);
      }
      return out;
    };
  }

  if (!Array.prototype.flat) {
    Array.prototype.flat = function (depth) {
      var level = depth === undefined ? 1 : Number(depth);
      var out = [];
      (function flatten(list, current) {
        for (var i = 0; i < list.length; i += 1) {
          var item = list[i];
          if (Array.isArray(item) && current > 0) flatten(item, current - 1);
          else out.push(item);
        }
      })(this, level);
      return out;
    };
  }
  if (!Array.prototype.flatMap) {
    Array.prototype.flatMap = function (fn, thisArg) {
      return this.map(fn, thisArg).flat(1);
    };
  }

  if (!Object.fromEntries) {
    Object.fromEntries = function (entries) {
      var out = {};
      var list = entries && typeof entries[Symbol.iterator] === 'function' ? entries : [];
      var iterator = list[Symbol.iterator]();
      var step = iterator.next();
      while (!step.done) {
        var pair = step.value || [];
        out[pair[0]] = pair[1];
        step = iterator.next();
      }
      return out;
    };
  }
  if (!Object.hasOwn) {
    Object.hasOwn = function (target, key) {
      return Object.prototype.hasOwnProperty.call(target, key);
    };
  }

  if (!root.structuredClone) {
    root.structuredClone = function (value) {
      if (value === undefined || value === null) return value;
      return JSON.parse(JSON.stringify(value));
    };
  }

  if (!root.ResizeObserver) {
    root.ResizeObserver = function (callback) {
      this._callback = typeof callback === 'function' ? callback : function () {};
      this._targets = [];
      this._bound = false;
    };
    root.ResizeObserver.prototype.observe = function (target) {
      if (!target || this._targets.indexOf(target) >= 0) return;
      this._targets.push(target);
      if (!this._bound) {
        this._bound = true;
        var self = this;
        root.addEventListener('resize', function () {
          var entries = self._targets.map(function (el) {
            var rect = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 0, height: 0 };
            return { target: el, contentRect: rect };
          });
          self._callback(entries, self);
        });
      }
    };
    root.ResizeObserver.prototype.unobserve = function (target) {
      var index = this._targets.indexOf(target);
      if (index >= 0) this._targets.splice(index, 1);
    };
    root.ResizeObserver.prototype.disconnect = function () {
      this._targets = [];
    };
  }

  function replaceChildren() {
    while (this.firstChild) this.removeChild(this.firstChild);
    for (var i = 0; i < arguments.length; i += 1) {
      var child = arguments[i];
      this.appendChild(child && child.nodeType ? child : document.createTextNode(String(child)));
    }
  }
  var replaceTargets = [root.Element, root.Document, root.DocumentFragment];
  for (var r = 0; r < replaceTargets.length; r += 1) {
    if (replaceTargets[r] && replaceTargets[r].prototype && !replaceTargets[r].prototype.replaceChildren) {
      replaceTargets[r].prototype.replaceChildren = replaceChildren;
    }
  }

  if (typeof root.Intl === 'undefined') root.Intl = {};
  if (!root.Intl.DateTimeFormat) {
    root.Intl.DateTimeFormat = function (locale, options) {
      if (!(this instanceof root.Intl.DateTimeFormat)) return new root.Intl.DateTimeFormat(locale, options);
      this._options = options || {};
    };
    root.Intl.DateTimeFormat.prototype.format = function (value) {
      var date = value instanceof Date ? value : new Date(value === undefined ? Date.now() : value);
      var pad = function (n) { return (n < 10 ? '0' : '') + n; };
      var month = pad(date.getMonth() + 1);
      var day = pad(date.getDate());
      var hour = pad(date.getHours());
      var minute = pad(date.getMinutes());
      var second = pad(date.getSeconds());
      if (this._options && (this._options.hour || this._options.minute || this._options.second)) {
        return month + '/' + day + ' ' + hour + ':' + minute + ':' + second;
      }
      return month + '/' + day + '/' + date.getFullYear();
    };
    root.Intl.DateTimeFormat.prototype.formatToParts = function (value) {
      var text = this.format(value);
      return [{ type: 'literal', value: text }];
    };
    root.Intl.DateTimeFormat.prototype.resolvedOptions = function () {
      return { locale: 'zh-CN', timeZone: 'Asia/Shanghai', hour12: false };
    };
  }
  if (!root.Intl.Collator) {
    root.Intl.Collator = function () {
      if (!(this instanceof root.Intl.Collator)) return new root.Intl.Collator();
    };
    root.Intl.Collator.prototype.compare = function (a, b) {
      var left = String(a == null ? '' : a);
      var right = String(b == null ? '' : b);
      if (left === right) return 0;
      return left < right ? -1 : 1;
    };
  }

  /*
   * Legacy CSS compatibility for JavaScript-injected style tags.
   * Chrome 61 / MIUI Browser 10.4.8 lacks inset, flex gap and env().
   * Build-time transpile covers static CSS; this covers runtime <style> nodes.
   */
  (function (doc) {
    if (!doc || !doc.documentElement) return;
    try {
      var hasBackdrop = !!(root.CSS && root.CSS.supports && (
        root.CSS.supports('backdrop-filter', 'blur(1px)') ||
        root.CSS.supports('-webkit-backdrop-filter', 'blur(1px)')
      ));
      if (!hasBackdrop) doc.documentElement.classList.add('mao-no-backdrop');
    } catch (_) {}
    var supportsInset = !!(root.CSS && root.CSS.supports && root.CSS.supports('inset', '0'));
    var supportsGap = !!(root.CSS && root.CSS.supports && root.CSS.supports('gap', '1px'));
    if (supportsInset && supportsGap) return;

    function splitTop(value, separator) {
      var parts = [], cur = '', depth = 0, quote = '';
      for (var i = 0; i < value.length; i += 1) {
        var ch = value.charAt(i);
        if (quote) {
          cur += ch;
          if (ch === quote && value.charAt(i - 1) !== '\\') quote = '';
          continue;
        }
        if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
        if (ch === '(' || ch === '[') depth += 1;
        if (ch === ')' || ch === ']') depth -= 1;
        if (depth === 0 && (separator === ' ' ? /\s/.test(ch) : ch === separator)) {
          if (separator === ' ') { if (cur) { parts.push(cur); cur = ''; } }
          else { parts.push(cur); cur = ''; }
          continue;
        }
        cur += ch;
      }
      if (separator === ' ') { if (cur) parts.push(cur); }
      else if (cur.trim() || parts.length) parts.push(cur);
      return parts;
    }
    function splitDecls(body) {
      var out = [], cur = '', depth = 0, quote = '';
      for (var i = 0; i < body.length; i += 1) {
        var ch = body.charAt(i);
        if (quote) {
          cur += ch;
          if (ch === quote && body.charAt(i - 1) !== '\\') quote = '';
          continue;
        }
        if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
        if (ch === '(') depth += 1;
        if (ch === ')') depth -= 1;
        if (ch === ';' && depth === 0) { out.push(cur); cur = ''; continue; }
        cur += ch;
      }
      if (cur.trim()) out.push(cur);
      return out;
    }
    function envFallbackValue(value) {
      return value.replace(/\benv\s*\(([^()]*)\)/gi, function (whole, inner) {
        var comma = inner.indexOf(',');
        var fallback = comma >= 0 ? inner.slice(comma + 1).trim() : '';
        return fallback || '0px';
      });
    }
    function transformBody(body) {
      var decls = splitDecls(body);
      var out = [];
      var info = { display: '', direction: '', rowGap: '', columnGap: '' };
      for (var i = 0; i < decls.length; i += 1) {
        var raw = decls[i];
        var colon = raw.indexOf(':');
        if (colon < 0) { out.push(raw); continue; }
        var prop = raw.slice(0, colon).trim();
        var propLower = prop.toLowerCase();
        var value = raw.slice(colon + 1).trim();
        var important = '';
        var bang = value.match(/\s*!important\s*$/i);
        if (bang) { important = bang[0]; value = value.slice(0, value.length - bang[0].length).trim(); }
        var before = [];
        var envFallback = /\benv\s*\(/i.test(value) ? envFallbackValue(value) : '';
        if (envFallback && envFallback !== value) before.push(prop + ':' + envFallback + important);
        if (propLower === 'inset') {
          var sides = splitTop(value, ' ');
          if (sides.length >= 1 && sides.length <= 4) {
            var top = sides[0];
            var right = sides.length === 1 ? sides[0] : sides[1];
            var bottom = sides.length <= 2 ? sides[0] : sides[2];
            var left = sides.length === 1 ? sides[0] : (sides.length === 2 ? sides[1] : (sides.length === 3 ? sides[1] : sides[3]));
            before.push('top:' + top + important, 'right:' + right + important, 'bottom:' + bottom + important, 'left:' + left + important);
          }
        }
        if (propLower === 'gap') {
          before.push('grid-gap:' + value + important);
          var pair = splitTop(value, ' ');
          if (pair.length === 1) { info.rowGap = pair[0]; info.columnGap = pair[0]; }
          else if (pair.length >= 2) { info.rowGap = pair[0]; info.columnGap = pair[1]; }
        } else if (propLower === 'row-gap') {
          before.push('grid-row-gap:' + value + important);
          info.rowGap = value;
        } else if (propLower === 'column-gap') {
          before.push('grid-column-gap:' + value + important);
          info.columnGap = value;
        } else if (propLower === 'display') {
          info.display = value;
        } else if (propLower === 'flex-direction') {
          info.direction = value;
        }
        for (var b = 0; b < before.length; b += 1) out.push(before[b]);
        out.push(raw);
      }
      return { css: out.join(';'), info: info };
    }
    function flexGapFallback(selector, info) {
      if (!/^(inline-)?flex$/i.test(info.display)) return '';
      var vertical = /^column/i.test(info.direction);
      var margin = vertical ? (info.rowGap || info.columnGap) : (info.columnGap || info.rowGap);
      if (!margin || /^(0|0px|normal)$/i.test(margin)) return '';
      if (/::|^\s*@/.test(selector)) return '';
      var selectors = splitTop(selector, ',');
      var rules = [];
      for (var i = 0; i < selectors.length; i += 1) {
        var sel = selectors[i].trim();
        if (!sel) continue;
        rules.push(sel + ' > * + *{margin-' + (vertical ? 'top' : 'left') + ':' + margin + '}');
      }
      if (!rules.length) return '';
      return '\n@supports not (gap: 1px){' + rules.join('') + '}';
    }
    function compatCss(text) {
      if (!text || !/\b(?:gap|inset)\s*:|\benv\s*\(/i.test(text)) return text;
      return text.replace(/([^{}]+)\{([^{}]*)\}/g, function (whole, selector, body) {
        var trimmed = selector.trim();
        if (!trimmed) return whole;
        var result = transformBody(body);
        var extra = '';
        if (/^(inline-)?flex$/i.test(result.info.display) && !/^\s*@/.test(trimmed)) {
          extra = flexGapFallback(trimmed, result.info);
        }
        return selector + '{' + result.css + '}' + extra;
      });
    }
    function patchStyle(style) {
      try {
        if (!style || style.tagName !== 'STYLE' || style.__maoCompatDone) return;
        if (style.getAttribute && style.getAttribute('data-mao-css-compat') === '1') {
          style.__maoCompatDone = true;
          return;
        }
        var text = style.textContent || '';
        if (!text.trim()) return;
        style.__maoCompatDone = true;
        var next = compatCss(text);
        if (next && next !== text) style.textContent = next;
      } catch (_) {}
    }
    function patchTree(node) {
      if (!node || node.nodeType !== 1) return;
      if (node.tagName === 'STYLE') patchStyle(node);
      else if (node.querySelectorAll) {
        var list = node.querySelectorAll('style');
        for (var i = 0; i < list.length; i += 1) patchStyle(list[i]);
      }
    }
    if (root.MutationObserver && doc.documentElement) {
      var observer = new root.MutationObserver(function (mutations) {
        for (var m = 0; m < mutations.length; m += 1) {
          var target = mutations[m].target;
          if (target && target.nodeType === 1 && target.tagName === 'STYLE') patchStyle(target);
          else if (target && target.parentNode && target.parentNode.tagName === 'STYLE') patchStyle(target.parentNode);
          var added = mutations[m].addedNodes || [];
          for (var a = 0; a < added.length; a += 1) patchTree(added[a]);
        }
      });
      observer.observe(doc.documentElement, { childList: true, subtree: true });
    }
    root.__maoCompatCss = compatCss;
  })(root.document);

  // On touch Apple devices prevent a tiny editor font at the moment of
  // interaction. Never change body typography, a larger font, or pinch zoom.
  (function installAppleEditorFloor() {
    var nav = root.navigator || {};
    if (typeof WeakMap !== 'function' || !(/iPhone|iPad|iPod/.test(nav.userAgent || '') ||
        (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1))) return;
    var editorStyles = new WeakMap(), editorTap = null;
    function editorOf(event) {
      var f=event.composedPath ? event.composedPath()[0] : event.target;
      if (!f || !f.matches || f.readOnly || f.disabled || f.getAttribute('inputmode')==='none') return null;
      if (f.isContentEditable) f=f.closest('[contenteditable]:not([contenteditable="false"])')||f;
      else if (f.tagName!=='TEXTAREA' && !(f.tagName==='INPUT' && /^(text|number|email|password|search|tel|url)$/.test(f.type))) return null;
      return f;
    }
    function releaseEditor(f,record) {
      if (editorStyles.get(f)!==record) return;
      editorStyles.delete(f);
      f.removeEventListener('blur',record.blur);
      if(record.timer)root.clearTimeout(record.timer);
      if(f.style.getPropertyValue('font-size')==='16px' && f.style.getPropertyPriority('font-size')==='important') {
        if(record.value)f.style.setProperty('font-size',record.value,record.priority);
        else f.style.removeProperty('font-size');
      }
    }
    function prepareEditor(f,fromTap) {
      if(!f || editorStyles.has(f) || !(parseFloat(root.getComputedStyle(f).fontSize)<16)) return;
      var rec={value:f.style.getPropertyValue('font-size'),priority:f.style.getPropertyPriority('font-size'),timer:0};
      rec.blur=function(){releaseEditor(f,rec)};
      editorStyles.set(f,rec);f.addEventListener('blur',rec.blur);
      f.style.setProperty('font-size','16px','important');
      // A canceled native focus (e.g. a menu consumed this tap) must not
      // leave a style override. Shadow DOM has its own activeElement.
      if(fromTap)rec.timer=root.setTimeout(function(){
        var scope=f.getRootNode ? f.getRootNode() : root.document,active=scope.activeElement;
        if(active!==f && !(active && f.contains(active)))releaseEditor(f,rec);
      },450);
    }
    root.addEventListener('pointerdown',function(e){
      var f=e.isPrimary!==false&&e.pointerType==='touch'&&editorOf(e);
      editorTap=f?{f:f,id:e.pointerId,x:e.clientX,y:e.clientY}:null;
    },true);
    root.addEventListener('pointercancel',function(){editorTap=null;},true);
    root.addEventListener('pointerup',function(e){
      var tap=editorTap;editorTap=null;
      if(tap&&tap.id===e.pointerId&&tap.f===editorOf(e)&&Math.abs(e.clientX-tap.x)<=7&&Math.abs(e.clientY-tap.y)<=7)prepareEditor(tap.f,true);
    },true);
    root.addEventListener('focus',function(e){prepareEditor(editorOf(e),false);},true);
  })();

  var scheduled = false;
  var raf = root.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
  function updateViewport() {
    scheduled = false;
    var doc = root.document;
    if (!doc || !doc.documentElement) return;
    // The desktop owns its fixed viewport through safe-area.js; no desktop
    // consumer uses this older chat keyboard event or its two CSS variables.
    // Reading visualViewport and writing those properties during desktop
    // DOMContentLoaded otherwise forces a second full-document layout.
    if (doc.documentElement.hasAttribute('data-mao-desktop-home')) return;
    var innerHeight = root.innerHeight || doc.documentElement.clientHeight || 0;
    var visual = root.visualViewport;
    var visualHeight = visual && typeof visual.height === 'number' && visual.height > 0
      ? visual.height : innerHeight;
    var inset = Math.max(0, Math.round(innerHeight - visualHeight));
    doc.documentElement.style.setProperty('--mao-kb-inset', inset + 'px');
    doc.documentElement.style.setProperty('--mao-vv-height', Math.round(visualHeight) + 'px');
    var event;
    try {
      event = new CustomEvent('mao:viewportchange', {
        detail: { innerHeight: innerHeight, visualHeight: visualHeight, keyboardInset: inset }
      });
    } catch (_) {
      event = doc.createEvent('CustomEvent');
      event.initCustomEvent('mao:viewportchange', false, false, {
        innerHeight: innerHeight, visualHeight: visualHeight, keyboardInset: inset
      });
    }
    root.dispatchEvent(event);
  }
  function scheduleViewport() {
    if (root.document && root.document.documentElement &&
        root.document.documentElement.hasAttribute('data-mao-desktop-home')) return;
    if (scheduled) return;
    scheduled = true;
    raf(updateViewport);
  }
  root.addEventListener('resize', scheduleViewport, false);
  root.addEventListener('orientationchange', scheduleViewport, false);
  if (root.visualViewport) {
    root.visualViewport.addEventListener('resize', scheduleViewport, false);
    root.visualViewport.addEventListener('scroll', scheduleViewport, false);
  }
  if (root.document) {
    if (root.document.readyState === 'loading') {
      root.document.addEventListener('DOMContentLoaded', updateViewport, false);
    } else {
      updateViewport();
    }
  }
})(window);