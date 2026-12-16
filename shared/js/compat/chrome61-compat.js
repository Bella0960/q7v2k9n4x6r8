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

  var scheduled = false;
  var raf = root.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
  function updateViewport() {
    scheduled = false;
    var doc = root.document;
    if (!doc || !doc.documentElement) return;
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