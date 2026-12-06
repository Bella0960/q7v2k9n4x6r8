/* ARCH-003 V2.0 / UI-012 — application design version registry.
 *
 * Guarantees:
 * - at most one active design version per appId;
 * - manifest + shell/theme dependency validation before resource activation;
 * - failed switches retain/restore the previous active or explicitly known-good version;
 * - theme output is an exact allowlist and can never override shell insets;
 * - no localStorage, IndexedDB, network or automatic DOM/style access.
 *
 * This is a registry, not a CSS loader. Supply options.load/loadResources to
 * validate or load a complete resource set before the active pointer commits.
 */
(function (global) {
  'use strict';

  var VERSION = '1.0.0';
  var SHELL_CONTRACT = '1.0.0';
  var THEME_SCHEMA = 1;
  var MAX_MANIFEST_DEPTH = 12;

  var BASE_THEME_VARIABLES = Object.freeze([
    '--mao-color-bg',
    '--mao-color-surface',
    '--mao-color-text',
    '--mao-color-text-muted',
    '--mao-color-line',
    '--mao-color-accent',
    '--mao-font-family',
    '--mao-font-size-base',
    '--mao-control-height',
    '--mao-radius-card',
    '--mao-radius-control'
  ]);

  var SYSTEM_VARIABLE_PREFIXES = [
    '--mao-inset-',
    '--mao-viewport-',
    '--mao-kb-',
    '--mao-auth-',
    '--mao-account-',
    '--mao-permission-',
    '--mao-role-',
    '--mao-storage-'
  ];
  var SYSTEM_VARIABLES = Object.freeze([
    '--mao-viewport-h', '--mao-kb-h', '--mao-shell-scale', '--mao-zoom',
    '--mao-user-id', '--mao-account-id', '--mao-role-id', '--mao-token',
    '--mao-permissions', '--mao-storage-namespace'
  ]);

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function validId(value) {
    return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/.test(value);
  }

  function validVersion(value) {
    return typeof value === 'string' &&
      /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z.-]+)?$/.test(value);
  }

  function parseVersion(value) {
    if (typeof value !== 'string') return null;
    var match = value.trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
    if (!match) return null;
    return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
  }

  function compareVersions(a, b) {
    var left = parseVersion(a);
    var right = parseVersion(b);
    if (!left || !right) return NaN;
    if (left.major !== right.major) return left.major - right.major;
    if (left.minor !== right.minor) return left.minor - right.minor;
    return left.patch - right.patch;
  }

  function satisfiesContract(required, actual) {
    if (typeof required === 'number') required = String(required);
    if (typeof required !== 'string' || !required.trim()) return false;
    var range = required.trim();
    var current = parseVersion(actual);
    if (!current) return false;

    if (range === '*' || /^x(?:\.x(?:\.x)?)?$/i.test(range)) return true;
    var exactVersion = parseVersion(range.replace(/^=\s*/, ''));
    if (exactVersion && /^=?\s*v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(range)) {
      return compareVersions(actual, range.replace(/^=\s*/, '')) === 0;
    }
    var caret = range.match(/^\^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/);
    if (caret) {
      var caretBase = caret[1] + '.' + (caret[2] || '0') + '.' + (caret[3] || '0');
      var caretVersion = parseVersion(caretBase);
      if (!caretVersion || current.major !== caretVersion.major) return false;
      return compareVersions(actual, caretBase) >= 0;
    }
    var tilde = range.match(/^~(\d+)\.(\d+)(?:\.(\d+))?$/);
    if (tilde) {
      var tildeBase = tilde[1] + '.' + tilde[2] + '.' + (tilde[3] || '0');
      var tildeVersion = parseVersion(tildeBase);
      if (!tildeVersion || current.major !== tildeVersion.major || current.minor !== tildeVersion.minor) return false;
      return compareVersions(actual, tildeBase) >= 0;
    }
    var majorX = range.match(/^v?(\d+)(?:\.(?:x|\*))?(?:\.(?:x|\*))?$/i);
    if (majorX) return current.major === Number(majorX[1]);
    var minorX = range.match(/^v?(\d+)\.(\d+)(?:\.(?:x|\*))?$/i);
    if (minorX) return current.major === Number(minorX[1]) && current.minor === Number(minorX[2]);

    var comparators = range.match(/(>=|<=|>|<|=)?\s*v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/g);
    if (!comparators || !comparators.length) {
      // A bare exact version is treated as a minimum within the same major.
      var exact = parseVersion(range);
      return !!exact && current.major === exact.major && compareVersions(actual, range) >= 0;
    }
    var compact = range.replace(/\s+/g, ' ').trim();
    var consumed = comparators.join(' ').replace(/\s+/g, ' ').trim();
    if (compact !== consumed && !/^[0-9A-Za-z.+\-^~<>= ]+$/.test(compact)) return false;
    return comparators.every(function (part) {
      var match = part.trim().match(/^(>=|<=|>|<|=)?\s*v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/);
      if (!match) return false;
      var operator = match[1] || '=';
      var comparison = compareVersions(actual, match[2]);
      if (!Number.isFinite(comparison)) return false;
      if (operator === '>=') return comparison >= 0;
      if (operator === '<=') return comparison <= 0;
      if (operator === '>') return comparison > 0;
      if (operator === '<') return comparison < 0;
      return comparison === 0;
    });
  }

  function compatibleThemeSchema(required) {
    var value = required;
    if (typeof value === 'string' && /^\d+$/.test(value.trim())) value = Number(value);
    if (typeof value === 'number') return Number.isInteger(value) && value > 0 && value <= THEME_SCHEMA;
    if (typeof value === 'string') {
      if (/^\^?1(?:\.0(?:\.0)?)?$/.test(value.trim())) return true;
      return satisfiesContract(value, THEME_SCHEMA + '.0.0');
    }
    return false;
  }

  function validResourcePath(path) {
    if (typeof path !== 'string' || !path.trim() || path.length > 500) return false;
    var value = path.trim();
    if (/[\u0000-\u001f\u007f\\]/.test(value)) return false;
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value)) return false;
    if (/(?:^|\/)\.\.(?:\/|$)/.test(value)) return false;
    try { decodeURIComponent(value); } catch (_error) { return false; }
    return true;
  }

  function resourcePath(resource) {
    if (typeof resource === 'string') return resource;
    if (isPlainObject(resource)) return resource.src || resource.url || resource.href || resource.path;
    return null;
  }

  function validateResourceList(value, field, errors, required) {
    if (value === undefined && !required) return;
    if (value === null) {
      errors.push({ field: field, code: 'INVALID_RESOURCE_LIST', message: field + ' must be an array or object' });
      return;
    }
    if (!Array.isArray(value) && !isPlainObject(value)) {
      errors.push({ field: field, code: 'INVALID_RESOURCE_LIST', message: field + ' must be an array or object' });
      return;
    }
    var resources = Array.isArray(value) ? value : Object.keys(value).map(function (name) {
      var resource = value[name];
      if (typeof resource === 'string') return { id: name, src: resource };
      return resource;
    });
    resources.forEach(function (resource, index) {
      var path = resourcePath(resource);
      if (!validResourcePath(path)) {
        errors.push({ field: field + '[' + index + ']', code: 'INVALID_RESOURCE_PATH', message: 'Invalid or unsafe resource path' });
      }
      if (isPlainObject(resource) && resource.type !== undefined &&
          !['script', 'style', 'component', 'json'].includes(String(resource.type))) {
        errors.push({ field: field + '[' + index + '].type', code: 'INVALID_RESOURCE_TYPE', message: 'Unknown resource type' });
      }
    });
  }

  function cloneData(value, path, errors, depth, seen) {
    if (value === null || value === undefined) return value;
    var type = typeof value;
    if (type === 'string' || type === 'boolean') return value;
    if (type === 'number') {
      if (!Number.isFinite(value)) {
        errors.push({ field: path, code: 'INVALID_NUMBER', message: 'Only finite numbers are allowed' });
        return undefined;
      }
      return value;
    }
    if (type === 'function' || type === 'symbol' || type === 'bigint') {
      errors.push({ field: path, code: 'INVALID_MANIFEST_VALUE', message: 'Manifest must be serializable data' });
      return undefined;
    }
    if (depth > MAX_MANIFEST_DEPTH) {
      errors.push({ field: path, code: 'MANIFEST_TOO_DEEP', message: 'Manifest nesting is too deep' });
      return undefined;
    }
    if (seen.indexOf(value) >= 0) {
      errors.push({ field: path, code: 'CYCLIC_MANIFEST', message: 'Manifest cannot contain cycles' });
      return undefined;
    }
    if (Array.isArray(value)) {
      seen.push(value);
      var array = value.map(function (item, index) {
        return cloneData(item, path + '[' + index + ']', errors, depth + 1, seen);
      });
      seen.pop();
      return array;
    }
    if (isPlainObject(value)) {
      seen.push(value);
      var object = {};
      Object.keys(value).forEach(function (key) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
          errors.push({ field: path + '.' + key, code: 'UNSAFE_KEY', message: 'Unsafe object key' });
          return;
        }
        object[key] = cloneData(value[key], path + '.' + key, errors, depth + 1, seen);
      });
      seen.pop();
      return object;
    }
    errors.push({ field: path, code: 'INVALID_MANIFEST_VALUE', message: 'Unsupported manifest value' });
    return undefined;
  }

  function deepFreeze(value, seen) {
    if (!value || typeof value !== 'object') return value;
    seen = seen || [];
    if (seen.indexOf(value) >= 0) return value;
    seen.push(value);
    Object.getOwnPropertyNames(value).forEach(function (key) {
      deepFreeze(value[key], seen);
    });
    return Object.freeze(value);
  }

  function normalizeManifest(input, options) {
    var errors = [];
    if (isPlainObject(input) && input.appId === undefined && input.id !== undefined) {
      input = Object.assign({}, input, { appId: input.id });
    }
    if (!isPlainObject(input)) {
      return { ok: false, code: 'INVALID_MANIFEST', errors: [{ field: 'manifest', code: 'INVALID_MANIFEST', message: 'Manifest must be an object' }] };
    }
    var data = cloneData(input, 'manifest', errors, 0, []);
    if (errors.length) return { ok: false, code: errors[0].code, errors: errors };
    options = options || {};

    if (!validId(data.appId)) {
      if (!data.appId && validId(options.appId)) data.appId = options.appId;
      else errors.push({ field: 'appId', code: 'INVALID_APP_ID', message: 'appId is required and must be a stable safe identifier' });
    } else if (options.appId && data.appId !== options.appId) {
      errors.push({ field: 'appId', code: 'APP_ID_MISMATCH', message: 'Manifest appId does not match registration appId' });
    }
    if (data.designVersion === undefined && data.version !== undefined) data.designVersion = data.version;
    if (!validVersion(data.designVersion)) {
      errors.push({ field: 'designVersion', code: 'INVALID_DESIGN_VERSION', message: 'designVersion must be semantic x.y.z' });
    }
    if (data.schemaVersion !== undefined && data.schemaVersion !== 1) {
      errors.push({ field: 'schemaVersion', code: 'UNSUPPORTED_MANIFEST_SCHEMA', message: 'Only manifest schemaVersion 1 is supported' });
    }

    var shellRequirement = data.shellContractVersion !== undefined ? data.shellContractVersion :
      data.shellContract !== undefined ? data.shellContract :
      isPlainObject(data.shell) ? (data.shell.contractVersion || data.shell.version) : data.shell;
    var themeRequirement = data.themeSchemaVersion !== undefined ? data.themeSchemaVersion :
      data.themeSchema !== undefined ? (isPlainObject(data.themeSchema) ? data.themeSchema.version : data.themeSchema) :
      isPlainObject(data.theme) ? (data.theme.schemaVersion || data.theme.version) : undefined;
    if (typeof shellRequirement === 'number' && Number.isInteger(shellRequirement)) {
      shellRequirement = '^' + shellRequirement + '.0.0';
    }
    if (!satisfiesContract(shellRequirement, SHELL_CONTRACT)) {
      errors.push({ field: 'shellContractVersion', code: 'SHELL_DEPENDENCY_UNSUPPORTED', message: 'Shell contract is missing or incompatible with ' + SHELL_CONTRACT });
    }
    if (!compatibleThemeSchema(themeRequirement)) {
      errors.push({ field: 'themeSchemaVersion', code: 'THEME_DEPENDENCY_UNSUPPORTED', message: 'Theme schema is missing or incompatible with ' + THEME_SCHEMA });
    }

    var dependencies = data.dependencies || {};
    if (dependencies.shell !== undefined && !satisfiesContract(dependencies.shell, SHELL_CONTRACT)) {
      errors.push({ field: 'dependencies.shell', code: 'SHELL_DEPENDENCY_UNSUPPORTED', message: 'dependencies.shell is incompatible' });
    }
    if (dependencies.theme !== undefined && !compatibleThemeSchema(dependencies.theme)) {
      errors.push({ field: 'dependencies.theme', code: 'THEME_DEPENDENCY_UNSUPPORTED', message: 'dependencies.theme is incompatible' });
    }
    if (dependencies.themeSchema !== undefined && !compatibleThemeSchema(dependencies.themeSchema)) {
      errors.push({ field: 'dependencies.themeSchema', code: 'THEME_DEPENDENCY_UNSUPPORTED', message: 'dependencies.themeSchema is incompatible' });
    }

    var entry = data.entry !== undefined ? data.entry : data.entries;
    var entryPaths = [];
    if (typeof entry === 'string') entryPaths.push(entry);
    else if (isPlainObject(entry)) {
      ['js', 'css', 'html', 'index'].forEach(function (key) {
        if (entry[key] !== undefined) entryPaths.push(entry[key]);
      });
      if (!entryPaths.length) {
        errors.push({ field: 'entry', code: 'INVALID_ENTRY', message: 'Entry object must declare js, css, html or index' });
      }
    } else if (Array.isArray(entry)) entryPaths = entry;
    else errors.push({ field: 'entry', code: 'INVALID_ENTRY', message: 'entry is required' });
    entryPaths.forEach(function (path, index) {
      if (!validResourcePath(resourcePath(path))) {
        errors.push({ field: 'entry[' + index + ']', code: 'INVALID_ENTRY', message: 'Invalid or unsafe entry resource' });
      }
    });
    data.entry = entry;

    var components = data.components !== undefined ? data.components :
      data.componentResources !== undefined ? data.componentResources :
      data.resources && data.resources.components;
    validateResourceList(components, 'components', errors, false);
    if (components !== undefined) data.components = components;

    var assets = data.assets;
    if (assets !== undefined) {
      if (!isPlainObject(assets)) {
        errors.push({ field: 'assets', code: 'INVALID_ASSETS', message: 'assets must be an object' });
      } else {
        validateResourceList(assets.scripts, 'assets.scripts', errors, false);
        validateResourceList(assets.styles, 'assets.styles', errors, false);
        validateResourceList(assets.components, 'assets.components', errors, false);
      }
    }
    if (data.styles !== undefined) validateResourceList(data.styles, 'styles', errors, false);
    if (data.scripts !== undefined) validateResourceList(data.scripts, 'scripts', errors, false);

    var themes = data.supportedThemes !== undefined ? data.supportedThemes : data.themes;
    if (themes === undefined) {
      errors.push({ field: 'supportedThemes', code: 'MISSING_THEMES', message: 'supportedThemes is required' });
    } else if (Array.isArray(themes)) {
      themes.forEach(function (theme, index) {
        if (typeof theme !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(theme)) {
          errors.push({ field: 'supportedThemes[' + index + ']', code: 'INVALID_THEME_ID', message: 'Invalid theme identifier' });
        }
      });
      if (new Set(themes).size !== themes.length) {
        errors.push({ field: 'supportedThemes', code: 'DUPLICATE_THEME', message: 'Themes must be unique' });
      }
    } else if (isPlainObject(themes)) {
      Object.keys(themes).forEach(function (theme) {
        if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(theme)) {
          errors.push({ field: 'supportedThemes.' + theme, code: 'INVALID_THEME_ID', message: 'Invalid theme identifier' });
        }
      });
    } else {
      errors.push({ field: 'supportedThemes', code: 'INVALID_THEMES', message: 'supportedThemes must be an array or object' });
    }
    data.supportedThemes = themes;

    var contracts = data.businessContracts !== undefined ? data.businessContracts : data.contracts;
    if (contracts === undefined && isPlainObject(data.business)) {
      contracts = data.business.contracts || data.business.requiredContracts;
    }
    if (contracts === undefined) {
      errors.push({ field: 'businessContracts', code: 'MISSING_BUSINESS_CONTRACTS', message: 'businessContracts is required' });
    } else if (!Array.isArray(contracts) && !isPlainObject(contracts)) {
      errors.push({ field: 'businessContracts', code: 'INVALID_BUSINESS_CONTRACTS', message: 'businessContracts must be an array or object' });
    }
    data.businessContracts = contracts;

    var variables = data.themeVariables !== undefined ? data.themeVariables :
      data.allowedThemeVariables !== undefined ? data.allowedThemeVariables :
      data.themeTokens !== undefined ? data.themeTokens :
      data.theme && (data.theme.variables || data.theme.allowedVariables || data.theme.tokens);
    if (variables !== undefined) {
      if (!Array.isArray(variables)) {
        errors.push({ field: 'themeVariables', code: 'INVALID_THEME_VARIABLES', message: 'themeVariables must be an array' });
      } else {
        variables.forEach(function (name, index) {
          if (typeof name !== 'string' || !/^--[a-zA-Z0-9-]{1,120}$/.test(name) || isSystemVariable(name)) {
            errors.push({ field: 'themeVariables[' + index + ']', code: 'FORBIDDEN_THEME_VARIABLE', message: 'Theme variables must be explicit custom properties and cannot own shell metrics' });
          }
        });
      }
    }

    if (data.fallback !== undefined && data.fallback !== null && typeof data.fallback !== 'string') {
      errors.push({ field: 'fallback', code: 'INVALID_FALLBACK', message: 'fallback must be a version string' });
    }

    var customValidators = options.validators || [];
    for (var i = 0; i < customValidators.length; i++) {
      var result;
      try { result = customValidators[i](deepFreeze(cloneData(data, 'manifest', [], 0, [])), { appId: data.appId }); }
      catch (error) { result = { ok: false, code: 'EXTENSION_VALIDATOR_ERROR', message: String(error && error.message || error) }; }
      if (result === false || (result && result.ok === false)) {
        errors.push({
          field: result.field || 'manifest',
          code: result.code || 'EXTENSION_VALIDATION_FAILED',
          message: result.message || 'Extension validator rejected manifest'
        });
      } else if (typeof result === 'string' && result) {
        errors.push({ field: 'manifest', code: 'EXTENSION_VALIDATION_FAILED', message: result });
      }
    }

    if (errors.length) {
      return { ok: false, code: errors[0].code || 'INVALID_MANIFEST', errors: errors };
    }
    return { ok: true, value: deepFreeze(data), errors: [] };
  }

  function isSystemVariable(name) {
    return SYSTEM_VARIABLES.indexOf(name) >= 0 || SYSTEM_VARIABLE_PREFIXES.some(function (prefix) {
      return name.indexOf(prefix) === 0;
    });
  }

  function safeThemeValue(name, value) {
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    if (typeof value !== 'string') return null;
    var text = value.trim();
    if (!text || text.length > 500) return null;
    if (/[\u0000-\u001f\u007f;{}<>]/.test(text)) return null;
    if (/url\s*\(|expression\s*\(|javascript\s*:|@import|behavior\s*:|-moz-binding/i.test(text)) return null;
    if (isSystemVariable(name)) return null;
    return text;
  }

  function createRegistry(options) {
    options = options && typeof options === 'object' ? options : {};
    var apps = Object.create(null);
    var active = Object.create(null);
    var knownGood = Object.create(null);
    var pinnedGood = Object.create(null);
    var failures = Object.create(null);
    var activationSeq = Object.create(null);
    var appExtensions = Object.create(null);
    var globalExtensions = Object.create(null);
    var appValidators = Object.create(null);
    var extraVariables = Object.create(null);
    var validators = (options.validators || []).slice();
    var defaultVariables = BASE_THEME_VARIABLES.slice();
    if (Array.isArray(options.themeVariables)) {
      options.themeVariables.forEach(function (name) {
        if (typeof name === 'string' && /^--[a-zA-Z0-9-]{1,120}$/.test(name) &&
            !isSystemVariable(name) && defaultVariables.indexOf(name) < 0) defaultVariables.push(name);
      });
    }

    function appBucket(appId) {
      if (!validId(appId)) return null;
      if (!apps[appId]) {
        apps[appId] = Object.create(null);
        appExtensions[appId] = Object.create(null);
        extraVariables[appId] = [];
      }
      return apps[appId];
    }

    function allowedVariables(appId, manifest) {
      var allowed = defaultVariables.slice();
      (extraVariables[appId] || []).forEach(function (name) {
        if (allowed.indexOf(name) < 0) allowed.push(name);
      });
      var declared = manifest && manifest.themeVariables;
      if (!declared && manifest && manifest.theme && Array.isArray(manifest.theme.variables)) declared = manifest.theme.variables;
      if (Array.isArray(declared)) {
        declared.forEach(function (name) {
          if (!isSystemVariable(name) && allowed.indexOf(name) < 0) allowed.push(name);
        });
      }
      var themes = manifest && manifest.supportedThemes;
      if (themes && !Array.isArray(themes) && isPlainObject(themes)) {
        Object.keys(themes).forEach(function (themeName) {
          var definition = themes[themeName];
          var vars = definition && (definition.variables || definition.themeVariables);
          if (Array.isArray(vars)) {
            vars.forEach(function (name) {
              if (typeof name === 'string' && !isSystemVariable(name) && allowed.indexOf(name) < 0) allowed.push(name);
            });
          } else if (isPlainObject(vars)) {
            Object.keys(vars).forEach(function (name) {
              if (!isSystemVariable(name) && allowed.indexOf(name) < 0) allowed.push(name);
            });
          }
        });
      }
      return allowed;
    }

    function rememberFailure(appId, detail) {
      if (!failures[appId]) failures[appId] = [];
      failures[appId].push(Object.freeze({
        at: Date.now(),
        code: detail.code || 'ACTIVATION_FAILED',
        message: detail.message || '',
        version: detail.version || null,
        errors: detail.errors || []
      }));
      if (failures[appId].length > 20) failures[appId].shift();
    }

    function parseRegistrationArgs(first, second, third) {
      var appId = null;
      var manifest = null;
      var registerOptions = {};
      if (typeof first === 'string' && isPlainObject(second)) {
        appId = first;
        manifest = second;
        registerOptions = isPlainObject(third) ? third : {};
      } else if (isPlainObject(first)) {
        manifest = first;
        if (isPlainObject(second)) registerOptions = second;
        else if (typeof second === 'string') {
          registerOptions = isPlainObject(third) ? third :
            third === true ? { knownGood: true } : {};
          manifest = Object.assign({}, first, { designVersion: second });
        }
      } else if (typeof first === 'string' && typeof second === 'string') {
        appId = first;
        manifest = isPlainObject(third)
          ? Object.assign({}, third, { designVersion: third.designVersion || second })
          : null;
        if (!isPlainObject(third) && third && typeof third === 'object' && third.manifest) {
          manifest = Object.assign({}, third.manifest, { designVersion: second });
          registerOptions = third.options || {};
        }
      }
      return { appId: appId, manifest: manifest, options: registerOptions };
    }

    function registerVersion(first, second, third) {
      var args = parseRegistrationArgs(first, second, third);
      var manifestApp = args.appId || (isPlainObject(args.manifest) ?
        (args.manifest.appId || args.manifest.id) : null);
      if (!args.appId && isPlainObject(args.manifest) && !args.manifest.appId && args.manifest.id) {
        args.manifest = Object.assign({}, args.manifest, { appId: args.manifest.id });
      }
      var scopedValidators = validators.concat(appValidators[manifestApp] || []);
      var validated = normalizeManifest(args.manifest, {
        appId: args.appId,
        validators: scopedValidators
      });
      if (!validated.ok) {
        if (args.appId) rememberFailure(args.appId, validated);
        return validated;
      }
      var manifest = validated.value;
      var bucket = appBucket(manifest.appId);
      if (!bucket) {
        return { ok: false, code: 'INVALID_APP_ID', errors: [{ field: 'appId', message: 'Invalid appId' }] };
      }
      var version = manifest.designVersion;
      if (bucket[version] && JSON.stringify(bucket[version]) !== JSON.stringify(manifest)) {
        return {
          ok: false,
          code: 'VERSION_IMMUTABLE',
          errors: [{ field: 'designVersion', message: 'A registered version cannot be replaced' }]
        };
      }
      var wasRegistered = !!bucket[version];
      if (!wasRegistered) bucket[version] = manifest;

      if (args.options.activate === true || args.options.load || args.options.loadResources) {
        var activation = activate(manifest.appId, version, args.options);
        if (!wasRegistered) {
          function discardIfUnavailable(result) {
            if (result && result.ok === false && !active[manifest.appId] &&
                knownGood[manifest.appId] !== version) {
              delete bucket[version];
            }
            return result;
          }
          if (activation && typeof activation.then === 'function') return activation.then(discardIfUnavailable);
          return discardIfUnavailable(activation);
        }
        return activation;
      }

      if (args.options.knownGood === true) {
        knownGood[manifest.appId] = version;
        pinnedGood[manifest.appId] = true;
      }
      if (!active[manifest.appId] && args.options.activate !== false) {
        active[manifest.appId] = version;
        if (!knownGood[manifest.appId] || args.options.knownGood === true) {
          knownGood[manifest.appId] = version;
          if (args.options.knownGood === true) pinnedGood[manifest.appId] = true;
        }
      }
      return {
        ok: true,
        value: manifest,
        manifest: manifest,
        appId: manifest.appId,
        version: version,
        activeVersion: active[manifest.appId] || null,
        knownGoodVersion: knownGood[manifest.appId] || null,
        errors: []
      };
    }

    function getVersion(appId, version) {
      var bucket = apps[appId];
      return bucket && Object.prototype.hasOwnProperty.call(bucket, version) ? bucket[version] : null;
    }

    function getActive(appId) {
      var version = active[appId];
      return version ? getVersion(appId, version) : null;
    }

    function getActiveVersion(appId) {
      return active[appId] || null;
    }

    function getKnownGood(appId) {
      var version = knownGood[appId];
      return version ? getVersion(appId, version) : null;
    }

    function getKnownGoodVersion(appId) {
      return knownGood[appId] || null;
    }

    function listVersions(appId) {
      var bucket = apps[appId];
      if (!bucket) return [];
      return Object.keys(bucket).map(function (version) { return bucket[version]; });
    }

    function resourceList(value) {
      if (!value) return [];
      if (Array.isArray(value)) return value.slice();
      if (isPlainObject(value)) {
        return Object.keys(value).map(function (name) {
          var resource = value[name];
          return typeof resource === 'string' ? { id: name, src: resource } : resource;
        });
      }
      return [];
    }

    function getResources(appId, version) {
      var manifest = version ? getVersion(appId, version) : getActive(appId);
      if (!manifest) return null;
      var resources = {
        entry: manifest.entry,
        components: resourceList(manifest.components),
        styles: resourceList(manifest.styles),
        scripts: resourceList(manifest.scripts)
      };
      if (manifest.assets) {
        resources.assets = {};
        ['scripts', 'styles', 'components'].forEach(function (key) {
          if (manifest.assets[key] !== undefined) resources.assets[key] = resourceList(manifest.assets[key]);
        });
      }
      return Object.freeze(resources);
    }

    function commitFallback(appId, preferredVersion, failedVersion) {
      var candidates = [preferredVersion, active[appId], knownGood[appId]];
      for (var i = 0; i < candidates.length; i++) {
        var candidate = candidates[i];
        if (candidate && candidate !== failedVersion && getVersion(appId, candidate) &&
            !(retired[appId] && retired[appId][candidate])) {
          active[appId] = candidate;
          return candidate;
        }
      }
      delete active[appId];
      return null;
    }

    function activationFailure(appId, version, code, message, errors, previousActive) {
      rememberFailure(appId, { version: version, code: code, message: message, errors: errors });
      var fallbackVersion = commitFallback(appId, previousActive || knownGood[appId], version);
      var fallback = fallbackVersion ? getVersion(appId, fallbackVersion) : null;
      return {
        ok: false,
        code: code,
        message: message,
        errors: errors || [],
        appId: appId,
        version: version,
        activeVersion: active[appId] || null,
        fallbackVersion: fallbackVersion,
        fallback: fallback,
        value: fallback
      };
    }

    function activate(first, second, third) {
      var appId;
      var version;
      var activationOptions = {};
      if (isPlainObject(first)) {
        var args = parseRegistrationArgs(first, second, third);
        if (!args.manifest) {
          return { ok: false, code: 'INVALID_MANIFEST', errors: [] };
        }
        var registered = registerVersion(args.manifest, { activate: false });
        if (!registered.ok) return registered;
        appId = registered.appId;
        version = registered.version;
        activationOptions = args.options;
      } else {
        appId = first;
        if (typeof second === 'string') {
          version = second;
          activationOptions = isPlainObject(third) ? third : {};
        } else if (isPlainObject(second) && second.designVersion) {
          var registeredManifest = registerVersion(appId, second, { activate: false });
          if (!registeredManifest.ok) return registeredManifest;
          version = registeredManifest.version;
          activationOptions = isPlainObject(third) ? third : {};
        } else {
          var activeManifest = getActive(appId);
          version = activeManifest ? activeManifest.designVersion : null;
          activationOptions = isPlainObject(second) ? second : {};
        }
      }

      var previousActive = active[appId] || null;
      var requestId = (activationSeq[appId] || 0) + 1;
      activationSeq[appId] = requestId;
      var manifest = getVersion(appId, version);
      if (!manifest) {
        return activationFailure(appId, version, 'UNKNOWN_DESIGN_VERSION', 'Design version is not registered', [], previousActive);
      }
      if ((retired[appId] && retired[appId][version]) || manifest.retired === true) {
        return activationFailure(appId, version, 'DESIGN_VERSION_RETIRED', 'Retired versions are read-only previews and cannot be activated', [], previousActive);
      }
      var revalidated = normalizeManifest(manifest, {
        appId: appId,
        validators: validators.concat(appValidators[appId] || [])
      });
      if (!revalidated.ok) {
        return activationFailure(appId, version, revalidated.code, 'Manifest validation failed', revalidated.errors, previousActive);
      }
      if (manifest.fallback && !getVersion(appId, manifest.fallback) && manifest.fallback !== version) {
        // A declared fallback is advisory until registered; an actual activation
        // failure below still uses previousActive/knownGood. Do not reject an
        // otherwise valid version solely because its fallback loads later.
      }

      var loader = activationOptions.load || activationOptions.loadResources || options.loadResources;
      if (typeof loader === 'function') {
        var loaded;
        try {
          loaded = loader(manifest, {
            appId: appId,
            version: version,
            resources: getResources(appId, version),
            previousVersion: previousActive
          });
        } catch (error) {
          return activationFailure(appId, version, 'RESOURCE_LOAD_FAILED', String(error && error.message || error), [], previousActive);
        }
        if (loaded && typeof loaded.then === 'function') {
          return loaded.then(function (result) {
            if (activationSeq[appId] !== requestId) {
              return { ok: false, code: 'STALE_ACTIVATION', appId: appId, version: version, activeVersion: active[appId], errors: [] };
            }
            if (result === false || (result && result.ok === false)) {
              return activationFailure(appId, version, result.code || 'RESOURCE_LOAD_FAILED', result.message || 'Resource activation failed', result.errors, previousActive);
            }
            return commitActivation(appId, version, manifest, previousActive, activationOptions);
          }, function (error) {
            if (activationSeq[appId] !== requestId) {
              return { ok: false, code: 'STALE_ACTIVATION', appId: appId, version: version, activeVersion: active[appId], errors: [] };
            }
            return activationFailure(appId, version, 'RESOURCE_LOAD_FAILED', String(error && error.message || error), [], previousActive);
          });
        }
        if (loaded === false || (loaded && loaded.ok === false)) {
          return activationFailure(appId, version, loaded.code || 'RESOURCE_LOAD_FAILED', loaded.message || 'Resource activation failed', loaded.errors, previousActive);
        }
      }
      return commitActivation(appId, version, manifest, previousActive, activationOptions);
    }

    function commitActivation(appId, version, manifest, previousActive, activationOptions) {
      var beforeHooks = (globalExtensions.beforeActivate || []).concat(
        appExtensions[appId] && appExtensions[appId].beforeActivate || []
      );
      for (var i = 0; i < beforeHooks.length; i++) {
        var decision;
        try { decision = beforeHooks[i](manifest, { previousVersion: previousActive }); }
        catch (error) {
          return activationFailure(appId, version, 'ACTIVATION_EXTENSION_FAILED', String(error && error.message || error), [], previousActive);
        }
        if (decision === false || (decision && decision.ok === false)) {
          return activationFailure(appId, version, decision.code || 'ACTIVATION_REJECTED', decision.message || 'Activation rejected', [], previousActive);
        }
      }

      // Single commit point: no second active pointer or parallel resource set.
      active[appId] = version;
      if (activationOptions.knownGood === true) {
        knownGood[appId] = version;
        pinnedGood[appId] = true;
      } else if (!pinnedGood[appId] || !knownGood[appId]) {
        // The most recent successfully loaded version is the automatic
        // rollback candidate; an explicitly pinned version stays fixed.
        knownGood[appId] = version;
      }

      var afterHooks = (globalExtensions.afterActivate || []).concat(
        appExtensions[appId] && appExtensions[appId].afterActivate || []
      );
      afterHooks.forEach(function (hook) {
        try { hook(manifest, { previousVersion: previousActive, activeVersion: version }); }
        catch (_error) { /* notification hooks cannot roll back a committed pointer */ }
      });
      return {
        ok: true,
        value: manifest,
        manifest: manifest,
        appId: appId,
        version: version,
        activeVersion: version,
        previousVersion: previousActive,
        fallbackVersion: null,
        errors: []
      };
    }

    function markKnownGood(appId, version) {
      var manifest = getVersion(appId, version);
      if (!manifest || (retired[appId] && retired[appId][version])) return false;
      knownGood[appId] = version;
      pinnedGood[appId] = true;
      return true;
    }

    function preview(appId, version) {
      var manifest = getVersion(appId, version);
      if (!manifest || active[appId] === version || manifest.retired === true ||
          (retired[appId] && retired[appId][version])) return null;
      return deepFreeze(manifest);
    }

    function retire(appId, version) {
      var manifest = getVersion(appId, version);
      if (!manifest || active[appId] === version) return false;
      // A retired version must not remain the automatic fallback. The current
      // active version is the newest known-good candidate at this point.
      if (knownGood[appId] === version) {
        knownGood[appId] = active[appId] || null;
        pinnedGood[appId] = false;
      }
      // Registered data is frozen; retirement is tracked separately so the
      // original manifest remains auditable, but it cannot be reactivated.
      if (!retired[appId]) retired[appId] = Object.create(null);
      retired[appId][version] = true;
      return true;
    }
    var retired = Object.create(null);

    function resolveTheme(appId, themeName, values) {
      var manifest = getActive(appId);
      if (!manifest) return Object.freeze({});
      var requestedValues = values;
      var requestedTheme = themeName;
      if (requestedTheme && typeof requestedTheme === 'object' && !Array.isArray(requestedTheme)) {
        requestedValues = requestedTheme;
        requestedTheme = requestedValues.theme || requestedValues.themeName || null;
      }
      var themes = manifest.supportedThemes;
      var fallbackTheme = Array.isArray(themes) ? themes[0] :
        isPlainObject(themes) ? Object.keys(themes)[0] : null;
      if (requestedTheme) {
        var knownTheme = Array.isArray(themes) ? themes.indexOf(requestedTheme) >= 0 :
          isPlainObject(themes) && Object.prototype.hasOwnProperty.call(themes, requestedTheme);
        if (!knownTheme) requestedTheme = fallbackTheme;
      } else {
        requestedTheme = fallbackTheme;
      }
      var allowed = allowedVariables(appId, manifest);
      var allowedSet = Object.create(null);
      allowed.forEach(function (name) { allowedSet[name] = true; });
      var output = {};

      var themeDefinition = null;
      if (requestedTheme && isPlainObject(manifest.supportedThemes) && manifest.supportedThemes[requestedTheme]) {
        themeDefinition = manifest.supportedThemes[requestedTheme];
      }
      var sources = [];
      if (themeDefinition) {
        if (isPlainObject(themeDefinition.variables)) sources.push(themeDefinition.variables);
        else if (isPlainObject(themeDefinition.themeVariables)) sources.push(themeDefinition.themeVariables);
      }
      if (isPlainObject(requestedValues)) sources.push(requestedValues);

      sources.forEach(function (source) {
        Object.keys(source).forEach(function (name) {
          if (!allowedSet[name] || isSystemVariable(name)) return;
          var value = safeThemeValue(name, source[name]);
          if (value !== null) output[name] = value;
        });
      });
      return Object.freeze(output);
    }

    function resolveThemeResult(appId, themeName, values) {
      var requestedTheme = typeof themeName === 'string' ? themeName : null;
      var variables = resolveTheme(appId, themeName, values);
      var manifest = getActive(appId);
      var themes = manifest ? manifest.supportedThemes : null;
      var theme = requestedTheme;
      if (!manifest) theme = null;
      else if (Array.isArray(themes) && themes.indexOf(theme) < 0) theme = themes[0] || null;
      else if (isPlainObject(themes) && !Object.prototype.hasOwnProperty.call(themes, theme)) {
        theme = Object.keys(themes)[0] || null;
      }
      return {
        ok: !!manifest,
        appId: appId,
        theme: theme,
        themeId: theme,
        activeVersion: getActiveVersion(appId),
        variables: variables,
        tokens: variables,
        value: variables
      };
    }

    function filterThemeVariables(appId, values) {
      return resolveTheme(appId, null, values);
    }

    var appliedThemeProperties = Object.create(null);

    function applyTheme(appId, themeName, values, root) {
      var variables = resolveTheme(appId, themeName, values);
      var target = root || (global.document && global.document.documentElement);
      if (!target || !target.style) return variables;
      var targetKey = target;
      if (!appliedThemeProperties[appId]) appliedThemeProperties[appId] = [];
      var allTargets = appliedThemeProperties[appId];
      var previousEntry = null;
      for (var t = 0; t < allTargets.length; t++) {
        if (allTargets[t].target === targetKey) { previousEntry = allTargets[t]; break; }
      }
      var previous = previousEntry ? previousEntry.names : [];
      var nextNames = Object.keys(variables);
      previous.forEach(function (name) {
        if (nextNames.indexOf(name) >= 0) return;
        try {
          if (typeof target.style.removeProperty === 'function') target.style.removeProperty(name);
          else target.style.setProperty(name, '');
        } catch (_error) { /* ignore invalid target */ }
      });
      if (typeof target.style.setProperty === 'function') {
        nextNames.forEach(function (name) {
          try { target.style.setProperty(name, variables[name]); } catch (_error) { /* ignore invalid target */ }
        });
      }
      if (previousEntry) previousEntry.names = nextNames;
      else allTargets.push({ target: targetKey, names: nextNames });
      return variables;
    }

    function registerValidator(validator) {
      if (typeof validator !== 'function') return false;
      validators.push(validator);
      return true;
    }

    function registerThemeVariables(appId, names) {
      if (appId === null || appId === undefined) {
        if (!Array.isArray(names)) return false;
        var globalValid = names.every(function (name) {
          return typeof name === 'string' && /^--[a-zA-Z0-9-]{1,120}$/.test(name) && !isSystemVariable(name);
        });
        if (!globalValid) return false;
        names.forEach(function (name) {
          if (defaultVariables.indexOf(name) < 0) defaultVariables.push(name);
        });
        return true;
      }
      if (typeof appId !== 'string') return false;
      if (!Array.isArray(names)) return false;
      var bucket = appBucket(appId);
      if (!bucket) return false;
      var valid = names.every(function (name) {
        return typeof name === 'string' && /^--[a-zA-Z0-9-]{1,120}$/.test(name) && !isSystemVariable(name);
      });
      if (!valid) return false;
      names.forEach(function (name) {
        if (extraVariables[appId].indexOf(name) < 0) extraVariables[appId].push(name);
      });
      return true;
    }

    function registerExtension(first, second, third) {
      var appId = null;
      var name;
      var handler;
      if (arguments.length >= 3) {
        appId = first;
        name = second;
        handler = third;
      } else {
        name = first;
        handler = second;
      }
      if (typeof name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9._:-]{1,79}$/.test(name)) return false;
      if (name === 'themeVariables' && Array.isArray(handler) && !appId) {
        return registerThemeVariables(null, handler);
      }
      if (typeof handler !== 'function' && !(name === 'themeVariables' && Array.isArray(handler))) return false;
      var map;
      if (appId) {
        if (!validId(appId)) return false;
        appBucket(appId);
        map = appExtensions[appId];
      } else {
        map = globalExtensions;
      }
      if (!map[name]) map[name] = [];
      if (map[name].indexOf(handler) >= 0) return false;
      map[name].push(handler);

      if (name === 'manifestValidator' || name === 'validator') {
        if (appId) {
          if (!appValidators[appId]) appValidators[appId] = [];
          if (appValidators[appId].indexOf(handler) >= 0) return false;
          appValidators[appId].push(handler);
        } else {
          validators.push(handler);
        }
      }
      if (name === 'themeVariables' && appId) {
        return registerThemeVariables(appId, handler);
      }
      return true;
    }

    function getExtensions(appId, name) {
      var map = appId && appExtensions[appId] || globalExtensions;
      var list = map && map[name];
      return list ? list.slice() : [];
    }

    function getFailures(appId) {
      return (failures[appId] || []).slice();
    }

    function snapshot() {
      var result = {};
      Object.keys(apps).forEach(function (appId) {
        result[appId] = {
          activeVersion: active[appId] || null,
          knownGoodVersion: knownGood[appId] || null,
          versions: Object.keys(apps[appId]),
          retired: retired[appId] ? Object.keys(retired[appId]) : []
        };
      });
      return result;
    }

    var api = {
      version: VERSION,
      shellContractVersion: SHELL_CONTRACT,
      themeSchemaVersion: THEME_SCHEMA,
      register: registerVersion,
      registerVersion: registerVersion,
      registerDesign: registerVersion,
      registerManifest: registerVersion,
      registerKnownGood: function (first, second) {
        if (isPlainObject(first)) {
          var result = registerVersion(first, { knownGood: true, activate: true });
          if (!result.ok) return result;
          return activate(result.appId, result.version, { knownGood: true });
        }
        return activate(first, second, { knownGood: true });
      },
      validateManifest: function (manifest, appId) {
        var id = typeof appId === 'string' ? appId : manifest && manifest.appId;
        return normalizeManifest(manifest, {
          appId: appId,
          validators: validators.concat(appValidators[id] || [])
        });
      },
      activate: activate,
      activateVersion: activate,
      setActive: activate,
      switchVersion: activate,
      rollback: function (appId) {
        var target = knownGood[appId] || active[appId];
        if (!target) return { ok: false, code: 'NO_KNOWN_GOOD_VERSION', errors: [] };
        return activate(appId, target, {});
      },
      markKnownGood: markKnownGood,
      getActive: getActive,
      getActiveVersion: getActiveVersion,
      getKnownGood: getKnownGood,
      getKnownGoodVersion: getKnownGoodVersion,
      get: getVersion,
      getVersion: getVersion,
      listVersions: listVersions,
      getResources: getResources,
      preview: preview,
      retire: retire,
      resolveTheme: resolveTheme,
      resolveThemeVariables: resolveTheme,
      resolveThemeResult: resolveThemeResult,
      filterThemeVariables: filterThemeVariables,
      applyTheme: applyTheme,
      registerExtension: registerExtension,
      registerValidator: registerValidator,
      registerThemeVariables: registerThemeVariables,
      getExtensions: getExtensions,
      getFailures: getFailures,
      snapshot: snapshot,
      getState: snapshot,
      create: createRegistry,
      // Pure helpers exposed for independent extension/tooling checks.
      satisfiesContract: satisfiesContract,
      isSystemVariable: isSystemVariable,
      baseThemeVariables: BASE_THEME_VARIABLES.slice()
    };
    return Object.freeze(api);
  }

  var singleton = createRegistry();
  global.MaoDesignRegistry = singleton;
  global.MAODesignRegistry = singleton;
  global.DesignRegistry = singleton;
  global.createMaoDesignRegistry = createRegistry;
  global.createDesignRegistry = createRegistry;
  if (typeof globalThis !== 'undefined' && globalThis !== global) {
    globalThis.MaoDesignRegistry = singleton;
    globalThis.MAODesignRegistry = singleton;
    globalThis.DesignRegistry = singleton;
    globalThis.createMaoDesignRegistry = createRegistry;
    globalThis.createDesignRegistry = createRegistry;
  }
})(typeof window !== 'undefined' ? window : globalThis);
