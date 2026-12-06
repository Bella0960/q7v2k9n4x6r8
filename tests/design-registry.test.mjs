import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../shared/design-runtime/registry.js', import.meta.url), 'utf8');

function boot(options = {}) {
  const storageCalls = [];
  const context = {
    console,
    Date,
    Promise,
    localStorage: {
      getItem() { storageCalls.push('get'); throw new Error('registry must not read storage'); },
      setItem() { storageCalls.push('set'); throw new Error('registry must not write storage'); },
      removeItem() { storageCalls.push('remove'); throw new Error('registry must not remove storage'); }
    }
  };
  context.window = context;
  context.globalThis = context;
  runInNewContext(source, context, { filename: 'registry.js' });
  const registry = options.shared ? context.MaoDesignRegistry : context.createMaoDesignRegistry(options);
  return { context, registry, storageCalls };
}

function manifest(overrides = {}) {
  return {
    appId: 'settings',
    designVersion: '1.0.0',
    shellContractVersion: '^1.0.0',
    themeSchemaVersion: 1,
    entry: { css: 'design/versions/1.0.0/tokens.css', js: 'design/versions/1.0.0/components.js' },
    components: ['design/versions/1.0.0/components.css'],
    supportedThemes: ['light', 'dark'],
    businessContracts: ['settings-profile-v1'],
    ...overrides
  };
}

test('valid manifest registers exactly one active version per app and isolates apps', () => {
  const { registry } = boot();
  const result = registry.register(manifest());
  assert.equal(result.ok, true);
  assert.equal(result.activeVersion, '1.0.0');
  assert.equal(registry.getActiveVersion('settings'), '1.0.0');
  assert.equal(registry.getActive('settings').appId, 'settings');
  assert.equal(registry.getActive('forum'), null);

  const forum = registry.register(manifest({ appId: 'forum', designVersion: '4.2.0', businessContracts: ['forum-v1'] }));
  assert.equal(forum.ok, true);
  assert.equal(registry.getActiveVersion('settings'), '1.0.0');
  assert.equal(registry.getActiveVersion('forum'), '4.2.0');
  assert.deepEqual([...registry.listVersions('settings').map((item) => item.designVersion)], ['1.0.0']);

  const second = registry.register(manifest({ designVersion: '1.1.0' }), { activate: true });
  assert.equal(second.ok, true);
  assert.equal(registry.getActiveVersion('settings'), '1.1.0');
  assert.equal(registry.getActiveVersion('forum'), '4.2.0');
  assert.deepEqual([...registry.listVersions('settings').map((item) => item.designVersion)], ['1.0.0', '1.1.0']);
});

test('invalid ids, versions, resources, themes and business contracts are rejected before activation', () => {
  const { registry } = boot();
  const badCases = [
    [manifest({ appId: '../escape' }), 'INVALID_APP_ID'],
    [manifest({ designVersion: 'latest' }), 'INVALID_DESIGN_VERSION'],
    [manifest({ shellContractVersion: '^2.0.0' }), 'SHELL_DEPENDENCY_UNSUPPORTED'],
    [manifest({ themeSchemaVersion: 99 }), 'THEME_DEPENDENCY_UNSUPPORTED'],
    [manifest({ entry: '../tokens.css' }), 'INVALID_ENTRY'],
    [manifest({ components: ['javascript:alert(1)'] }), 'INVALID_RESOURCE_PATH'],
    [manifest({ supportedThemes: [] , businessContracts: undefined }), 'MISSING_BUSINESS_CONTRACTS'],
    [manifest({ supportedThemes: ['light', 'light'] }), 'DUPLICATE_THEME'],
    [manifest({ themeVariables: ['--mao-inset-top', '--allowed'] }), 'FORBIDDEN_THEME_VARIABLE']
  ];
  const unsafeManifest = manifest();
  Object.defineProperty(unsafeManifest, '__proto__', { value: { polluted: true }, enumerable: true });
  badCases.push([unsafeManifest, 'UNSAFE_KEY']);
  for (const [input, code] of badCases) {
    const result = registry.register(input);
    assert.equal(result.ok, false, `expected rejection for ${code || 'unsafe key'}`);
    if (code) assert.equal(result.code, code);
  }
  assert.equal({}.polluted, undefined);
  assert.equal(registry.getActive('settings'), null);
  assert.deepEqual([...registry.listVersions('settings')], []);
});

test('registration appId cannot be overridden by manifest and frozen versions cannot be replaced', () => {
  const { registry } = boot();
  assert.equal(registry.register('settings', manifest({ appId: 'forum' })).code, 'APP_ID_MISMATCH');
  assert.equal(registry.getActive('settings'), null);
  assert.equal(registry.register(manifest()).ok, true);
  const replacement = manifest({ entry: 'design/versions/1.0.0/other.css' });
  const changed = registry.register(replacement);
  assert.equal(changed.ok, false);
  assert.equal(changed.code, 'VERSION_IMMUTABLE');
  assert.equal(registry.getActive('settings').entry.css, 'design/versions/1.0.0/tokens.css');
  assert.equal(Object.isFrozen(registry.getActive('settings')), true);
});

test('failed resource activation keeps known-good version and never commits the failed manifest', async () => {
  const { registry } = boot();
  assert.equal(registry.register(manifest()).ok, true);
  registry.markKnownGood('settings', '1.0.0');
  assert.equal(registry.register(manifest({ designVersion: '2.0.0' })).ok, true);

  const rejected = registry.activate('settings', '2.0.0', {
    load() { return { ok: false, code: 'CSS_LOAD_FAILED', errors: [{ field: 'entry' }] }; }
  });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, 'CSS_LOAD_FAILED');
  assert.equal(rejected.activeVersion, '1.0.0');
  assert.equal(rejected.fallbackVersion, '1.0.0');
  assert.equal(registry.getActiveVersion('settings'), '1.0.0');
  assert.equal(registry.getKnownGoodVersion('settings'), '1.0.0');
  assert.equal(registry.getFailures('settings').at(-1).version, '2.0.0');

  const thrown = registry.activate('settings', '2.0.0', { load() { throw new Error('network'); } });
  assert.equal(thrown.ok, false);
  assert.equal(thrown.code, 'RESOURCE_LOAD_FAILED');
  assert.equal(registry.getActiveVersion('settings'), '1.0.0');

  const asyncFailure = await registry.activate('settings', '2.0.0', {
    load: async () => { throw new Error('offline'); }
  });
  assert.equal(asyncFailure.ok, false);
  assert.equal(asyncFailure.activeVersion, '1.0.0');
  assert.equal(registry.getActiveVersion('settings'), '1.0.0');
});

test('successful activation loads complete resources before one atomic active-pointer switch', async () => {
  const { registry } = boot();
  registry.register(manifest());
  registry.register(manifest({ designVersion: '1.1.0', entry: 'v110.css' }));
  const loads = [];
  const result = await registry.activate('settings', '1.1.0', {
    async load(candidate, context) {
      loads.push({ version: candidate.designVersion, before: registry.getActiveVersion(context.appId) });
      return { ok: true };
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.activeVersion, '1.1.0');
  assert.deepEqual(loads, [{ version: '1.1.0', before: '1.0.0' }]);
  assert.deepEqual(registry.getResources('settings', '1.1.0').entry, 'v110.css');
});

test('first registration with a failing loader does not leave a half-active design', async () => {
  const { registry } = boot();
  const result = await registry.register(manifest({ designVersion: '1.0.0' }), {
    activate: true,
    async load() { return { ok: false, message: 'missing css' }; }
  });
  assert.equal(result.ok, false);
  assert.equal(registry.getActive('settings'), null);
  assert.equal(registry.getVersion('settings', '1.0.0'), null);
});

test('unknown version and rollback without known-good fail closed', () => {
  const { registry } = boot();
  const missing = registry.activate('settings', '9.9.9');
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'UNKNOWN_DESIGN_VERSION');
  assert.equal(registry.rollback('settings').ok, false);
  registry.register(manifest());
  registry.register(manifest({ designVersion: '1.2.0' }), { activate: true });
  registry.markKnownGood('settings', '1.0.0');
  const rollback = registry.rollback('settings');
  assert.equal(rollback.ok, true);
  assert.equal(rollback.activeVersion, '1.0.0');
});

test('theme output is exact allowlist; unknown variables and all shell/system overrides are isolated', () => {
  const { registry } = boot();
  registry.register(manifest({
    themeVariables: ['--settings-accent', '--settings-radius'],
    supportedThemes: {
      light: { variables: { '--settings-accent': '#111111', '--settings-radius': '12px' } },
      dark: { variables: { '--settings-accent': '#eeeeee' } }
    }
  }));
  const values = {
    '--mao-color-bg': '#ffffff',
    '--settings-accent': '#222222',
    '--settings-radius': '10px',
    '--unknown-app-secret': 'red',
    '--mao-inset-top': '999px',
    '--mao-viewport-h': '10px',
    '--mao-kb-h': '500px',
    '--mao-shell-scale': '0.5',
    '--settings-evil': 'url(javascript:alert(1))'
  };
  const theme = registry.resolveTheme('settings', 'light', values);
  assert.deepEqual({ ...theme }, {
    '--mao-color-bg': '#ffffff',
    '--settings-accent': '#222222',
    '--settings-radius': '10px'
  });
  assert.equal(theme['--unknown-app-secret'], undefined);
  assert.equal(theme['--mao-inset-top'], undefined);
  assert.equal(theme['--mao-kb-h'], undefined);
  assert.equal(registry.resolveTheme('other-app', 'light', values) && Object.keys(registry.resolveTheme('other-app', 'light', values)).length, 0);

  const result = registry.resolveThemeResult('settings', 'not-registered', values);
  assert.equal(result.ok, true);
  assert.equal(result.theme, 'light');
  assert.equal(result.variables['--mao-inset-bottom'], undefined);
});

test('app extension validators and theme variables are scoped; global extension registration works', () => {
  const { registry } = boot();
  assert.equal(registry.registerExtension('bad name', () => true), false);
  assert.equal(registry.registerExtension('settings', 'manifestValidator', (candidate) => {
    return candidate.designVersion === '3.0.0' ? { ok: false, code: 'APP_RULE_REJECTED' } : true;
  }), true);
  assert.equal(registry.registerExtension('forum', 'manifestValidator', () => false), true);
  assert.equal(registry.registerExtension('settings', 'themeVariables', ['--settings-extra']), true);
  assert.equal(registry.registerExtension('globalHook', () => {}), true);

  const rejected = registry.register(manifest({ designVersion: '3.0.0' }));
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, 'APP_RULE_REJECTED');
  assert.equal(registry.register(manifest({ designVersion: '1.0.0' })).ok, true);
  const forum = registry.register(manifest({ appId: 'forum', businessContracts: ['forum-v1'] }));
  assert.equal(forum.ok, false);
  assert.equal(forum.code, 'EXTENSION_VALIDATION_FAILED');

  const theme = registry.resolveTheme('settings', 'light', { '--settings-extra': '4px' });
  assert.equal(theme['--settings-extra'], '4px');
  assert.equal(registry.resolveTheme('forum', 'light', { '--settings-extra': '4px' })['--settings-extra'], undefined);
  assert.equal(registry.getExtensions('settings', 'globalHook').length, 0);
});

test('preview is read-only and retired/active versions cannot be removed or concurrently active', () => {
  const { registry } = boot();
  registry.register(manifest());
  registry.register(manifest({ designVersion: '1.1.0' }), { activate: true });
  const preview = registry.preview('settings', '1.0.0');
  assert.equal(preview.designVersion, '1.0.0');
  assert.equal(Object.isFrozen(preview), true);
  assert.equal(registry.getActiveVersion('settings'), '1.1.0');
  assert.equal(registry.retire('settings', '1.1.0'), false);
  assert.equal(registry.retire('settings', '1.0.0'), true);
  assert.equal(registry.preview('settings', '1.0.0'), null);
  assert.equal(registry.getVersion('settings', '1.0.0').designVersion, '1.0.0');
  assert.equal(registry.snapshot().settings.activeVersion, '1.1.0');
});

test('exact shell dependency, legacy schema aliases and failed switch keep current active version', () => {
  const { registry } = boot();
  assert.equal(registry.register(manifest({ shellContractVersion: '1.0.0' })).ok, true);
  assert.equal(registry.register(manifest({
    designVersion: '1.1.0',
    shell: { contractVersion: '^1.0.0' },
    theme: { schemaVersion: '^1.0.0' }
  }), { activate: true }).ok, true);
  const failed = registry.activate('settings', '9.9.9');
  assert.equal(failed.activeVersion, '1.1.0');
  assert.equal(registry.getActiveVersion('settings'), '1.1.0');
  assert.equal(registry.satisfiesContract('1.0.0', '1.0.0'), true);
  assert.equal(registry.satisfiesContract('1.0.1', '1.0.0'), false);
});

test('registry never touches localStorage even when supplied an unusable storage global', () => {
  const { registry, storageCalls } = boot();
  registry.register(manifest());
  registry.resolveTheme('settings', 'light', { '--mao-color-bg': '#fff' });
  registry.activate('settings', '1.0.0');
  assert.deepEqual(storageCalls, []);
  assert.equal(registry.getFailures('settings').length, 0);
});
