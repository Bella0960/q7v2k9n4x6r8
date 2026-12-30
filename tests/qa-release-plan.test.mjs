import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyPresentationChanges as classify, MODULE_TESTS } from '../scripts/qa-release-plan.mjs';
import { readdirSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const change = (before, after, path='library/library.html', status='M') => ({before,after,path,status});
test('local visible copy and layout-only stylesheet use the same scoped plan', () => {
  assert.equal(classify([change('<p>旧文案</p>','<p>新文案</p>')]).mode,'presentation');
  assert.equal(classify([change('<style>.a{margin:1px}</style><p>旧</p>','<style>.a{margin:2px}</style><p>新</p>')]).mode,'presentation');
  assert.equal(classify([change('.a{margin:1px}','.a{margin:2px}','music/player.css')]).mode,'presentation');
});
test('script, event, markup, sensitive module, resource and cross-module changes retain standard tests', () => {
  for (const c of [
    change('<script>const x="<p>A</p>"</script>','<script>const x="<p>B</p>"</script>'),
    change('<button onclick="save()">A</button>','<button onclick="erase()">B</button>'),
    change('<p>A</p>','<a>A</a>'),
    change('<p>A</p>','<p>B</p>','account/index.html'),
    change('a{}','a{background:url(https://example.org/a)}','library/a.css'),
    change('a{}','a{}','library/a.css','A'),
    change('a{}','b{}','shared/a.css'),
    change('x','y','library/a.js'),
    change('<script><p>A</p>','<script><p>B</p>')
  ]) assert.equal(classify([c]).mode,'standard');
  assert.equal(classify([change('a{}','b{}','library/a.css'),change('a{}','b{}','shared/a.css')]).mode,'standard');
  assert.equal(classify([change('a{}','b{}','account/index.css'),change('a{}','b{}','chat/chat/chat.css')]).mode,'standard');
});


test('mapped browser tests exist in the candidate test directory', () => {
  const available = new Set(readdirSync(new URL('../tests/', import.meta.url)));
  for (const [module, files] of Object.entries(MODULE_TESTS)) {
    assert.ok(files.length > 0, module + ' must have at least one focused browser test');
    for (const file of files) {
      assert.ok(available.has(file), module + ' references missing test ' + file);
    }
  }
});

test('independent mapped modules share one bounded presentation plan', () => {
  const plan = classify([
    change('<p>旧图书</p>', '<p>新图书</p>', 'library/library.html'),
    change('.chat{gap:4px}', '.chat{gap:6px}', 'chat/chat.css'),
    change('<h1>旧桌面</h1>', '<h1>新桌面</h1>', 'desktop/widgets.html')
  ]);
  assert.equal(plan.mode, 'presentation');
  const expected = [...new Set([
    ...MODULE_TESTS.library,
    ...MODULE_TESTS.chat,
    ...MODULE_TESTS.desktop
  ])].sort();
  assert.deepEqual([...plan.tests].sort(), expected);
});

test('unmapped sensitive modules remain on the standard release plan', () => {
  for (const path of [
    'account/index.html',
    'admin/admin-center.html',
    'wallet/wallet.html',
    'worldbook/characters/characters.html',
    'forum/forum.html',
    'settings/settings.html',
    'worker/index.html',
    'shared/css/mobile-fit.css'
  ]) {
    assert.equal(classify([change('<p>旧文案</p>', '<p>新文案</p>', path)]).mode, 'standard', path);
  }
});

test('oversized presentation batches fall back to standard checks', () => {
  const changes = Array.from({length: 13}, (_, i) =>
    change('a{}', 'b{}', 'chat/part-' + i + '.css')
  );
  assert.equal(classify(changes).mode, 'standard');
});


test('all 13 mapped module roots select their own complete focused browser suites', () => {
  assert.equal(Object.keys(MODULE_TESTS).length, 13);
  for (const [module, files] of Object.entries(MODULE_TESTS)) {
    const plan = classify([change('<p>旧文案</p>', '<p>新文案</p>', module + '/page.html')]);
    assert.equal(plan.mode, 'presentation', module);
    assert.deepEqual([...plan.tests].sort(), [...files].sort(), module);
  }
});

test('five independent modules exceed the bounded fast lane and use standard checks', () => {
  const plan = classify([
    change('<p>A</p>', '<p>B</p>', 'library/page.html'),
    change('<p>A</p>', '<p>B</p>', 'diary/page.html'),
    change('<p>A</p>', '<p>B</p>', 'music/page.html'),
    change('<p>A</p>', '<p>B</p>', 'travel/page.html'),
    change('<p>A</p>', '<p>B</p>', 'cafe/page.html')
  ]);
  assert.deepEqual(plan, { mode: 'standard', tests: [] });
});

test('CSS changes that can alter hit testing, visibility, stacking or motion use standard checks', () => {
  const properties = [
    ['all', 'unset', 'initial'],
    ['pointer-events', 'auto', 'none'],
    ['touch-action', 'pan-y', 'none'],
    ['user-select', 'text', 'none'],
    ['display', 'block', 'none'],
    ['visibility', 'visible', 'hidden'],
    ['position', 'static', 'fixed'],
    ['z-index', '1', '9999'],
    ['overflow', 'visible', 'hidden'],
    ['scrollbar-width', 'auto', 'none'],
    ['transform', 'none', 'translateX(40px)'],
    ['content', 'none', '"隐藏按钮"'],
    ['opacity', '1', '0'],
    ['animation', 'none', 'fade 1s'],
    ['transition', 'none', 'all .2s']
  ];
  for (const [property, before, after] of properties) {
    const plan = classify([change(
      '.control{' + property + ':' + before + '}',
      '.control{' + property + ':' + after + '}',
      'library/page.css'
    )]);
    assert.equal(plan.mode, 'standard', property);
  }
  const inline = classify([change(
    '<style>.control{pointer-events:auto}</style><p>A</p>',
    '<style>.control{pointer-events:none}</style><p>B</p>',
    'library/page.html'
  )]);
  assert.equal(inline.mode, 'standard', 'inline CSS must use the same safety rule');
});

test('unchanged interaction declarations do not block unrelated color-only styling', () => {
  const plan = classify([change(
    '.control{pointer-events:auto;color:#111}',
    '.control{pointer-events:auto;color:#555}',
    'library/page.css'
  )]);
  assert.equal(plan.mode, 'presentation');
});

test('behavior CSS custom properties and responsive conditions cannot change in the fast lane', () => {
  const variableChange = classify([change(
    ':root{--control-hit:none}.control{pointer-events:var(--control-hit)}',
    ':root{--control-hit:auto}.control{pointer-events:var(--control-hit)}',
    'library/page.css'
  )]);
  assert.equal(variableChange.mode, 'standard');
  const mediaChange = classify([change(
    '@media (max-width:600px){.control{pointer-events:auto}}',
    '@media (max-width:430px){.control{pointer-events:auto}}',
    'library/page.css'
  )]);
  assert.equal(mediaChange.mode, 'standard');
});

test('release plan reads the real Git diff and requires the deployed baseline ancestor', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'maomao-adaptive-plan-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  const write = (path, content) => {
    const target = join(cwd, path);
    mkdirSync(join(target, '..'), { recursive: true });
    writeFileSync(target, content);
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'QA Scope Test');
  git('config', 'user.email', 'qa-scope@example.invalid');
  write('library/page.html', '<p>旧文案</p>');
  write('library/page.css', '.control{pointer-events:auto;color:#111}');
  git('add', '.');
  git('commit', '-qm', 'deployed QA baseline');
  const baseline = git('rev-parse', 'HEAD');

  write('library/page.html', '<p>新文案</p>');
  git('add', '.');
  git('commit', '-qm', 'presentation copy update');
  const presentationHead = git('rev-parse', 'HEAD');
  const moduleUrl = new URL('../scripts/qa-release-plan.mjs', import.meta.url).href;
  const invoke = (head, base = baseline) => spawnSync(process.execPath, [
    '--input-type=module', '-e',
    'import {getReleasePlan} from ' + JSON.stringify(moduleUrl) +
      '; console.log(JSON.stringify(getReleasePlan(' + JSON.stringify(base) + ',' + JSON.stringify(head) + ')))'
  ], { cwd, encoding: 'utf8' });

  const presentation = invoke(presentationHead);
  assert.equal(presentation.status, 0, presentation.stderr);
  assert.equal(JSON.parse(presentation.stdout).mode, 'presentation');

  write('library/page.css', '.control{pointer-events:none;color:#111}');
  git('add', '.');
  git('commit', '-qm', 'interaction change');
  const interactionHead = git('rev-parse', 'HEAD');
  const interaction = invoke(interactionHead);
  assert.equal(interaction.status, 0, interaction.stderr);
  assert.equal(JSON.parse(interaction.stdout).mode, 'standard');

  git('switch', '--orphan', 'unrelated');
  write('library/page.html', '<p>无关分支</p>');
  git('add', '-A');
  git('commit', '-qm', 'unrelated root');
  const unrelatedHead = git('rev-parse', 'HEAD');
  const rejected = invoke(unrelatedHead);
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /Candidate must include the currently deployed QA source/);
});

test('only reviewed music arithmetic gets module scope and every other edit escalates', async () => {
  const {classifyImpact} = await import('../scripts/qa-release-plan.mjs');
  const {readFileSync} = await import('node:fs');
  const html = readFileSync(new URL('../music/music.html',import.meta.url),'utf8');
  const edit = change(html,html.replace(/sec = Math\.(floor|round|ceil)\(sec\);/,
    (_,method) => 'sec = Math.'+(method === 'round' ? 'floor' : 'round')+'(sec);'),'music/music.html');
  const result = classifyImpact([edit]);
  assert.equal(result.mode,'module');
  assert.ok(result.tests.includes('music-duration-lifecycle.browser.mjs'));
  assert.equal(classifyImpact([{...edit,after:edit.after+'<script>localStorage.clear()</script>'}]).mode,'standard');
  for (const path of ['music/shared.css','chat/global.css','music/fonts.css','music/auth.html',
    'music/storage.html','scripts/qa-release-plan.mjs','unknown/x.html','package-lock.json','sw.js']) {
    const risk = change('<p>A</p>','<p>B</p>',path);
    assert.equal(classifyImpact([risk]).mode,'standard',path);
    assert.equal(classifyImpact([edit,risk]).mode,'standard',path);
  }
});

test('risk lanes: button position only is express, never core, with hit test', async () => {
  const {classifyRiskChanges:risk, COMMON_MODULES} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  const p=risk([c('desktop/widgets-workbench.css','.dock{bottom:12px;left:8px}','.dock{bottom:20px;left:8px}')]);
  assert.equal(p.lane,'express'); assert.deepEqual(p.budgetMin,[1,3]);
  assert.ok(p.tests.includes('desktop-icon-geometry.browser.mjs'));
  const q=risk([c('chat/v21/r21.html','<style>.send{transform:translateY(0)}</style><p>A</p>','<style>.send{transform:translateY(-6px)}</style><p>A</p>')]);
  assert.equal(q.lane,'express');
  assert.ok(q.tests.includes('chat-composer-button-boundary.browser.mjs'));
  // Position plus an interaction-killing change is no longer express.
  assert.equal(risk([c('desktop/widgets-workbench.css','.dock{bottom:12px;pointer-events:auto}','.dock{bottom:20px;pointer-events:none}')]).lane,'normal');
  const available=new Set(readdirSync(new URL('../tests/',import.meta.url)));
  for(const m of COMMON_MODULES) for(const f of [...m.tests,m.hitTest])
    assert.ok(available.has(f),m.id+' missing '+f);
});

test('risk lanes: copy selects own module tests; logic is normal with dependency smoke', async () => {
  const {classifyRiskChanges:risk} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  const p=risk([c('chat/contacts/contacts.html','<p>通讯录</p>','<p>联系人</p>')]);
  assert.equal(p.lane,'express'); assert.deepEqual(p.tests,['r6-contacts-pinyin.browser.test.mjs']);
  assert.equal(risk([c('settings/appearance.html','<p>外观</p>','<p>主题</p>')]).lane,'express');
  const g=risk([c('chat/chat/group-play.html','<script>function send(){render()}</script>','<script>function send(){render();scroll()}</script>')]);
  assert.equal(g.lane,'normal'); assert.deepEqual(g.budgetMin,[3,5]);
  assert.ok(g.tests.includes('chat-group-generation.browser.mjs'));
  assert.ok(g.tests.includes('chat-light-surfaces-browser.mjs'));
  // Markup structure and interaction CSS are normal, never express.
  assert.equal(risk([c('chat/moments/moments.html','<p>A</p>','<a>A</a>')]).lane,'normal');
  assert.equal(risk([c('desktop/widgets-workbench.css','.dock{pointer-events:auto}','.dock{pointer-events:none}')]).lane,'normal');
});

test('risk lanes: storage/identity/shared/release/test changes fail closed to core', async () => {
  const {classifyRiskChanges:risk} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  for(const ch of [
    c('chat/v21/r21.html',"<script>localStorage.setItem('a',x)</script>","<script>localStorage.setItem('b',x)</script>"),
    c('chat/v21/r21.html','<p>A</p>','<p>A</p><script>localStorage.clear()</script>'),
    c('chat/chat/group-play.html','<script>render()</script>','<script>fetch(url)</script>'),
    c('shared/css/mobile-fit.css','a{margin:1px}','a{margin:2px}'),
    c('settings/backup-center.html','<p>备份</p>','<p>云备份</p>'),
    c('chat/contacts/real-chat.html','<p>A</p>','<p>B</p>'),
    c('desktop/js/script.js','render()','render();scroll()'),
    c('scripts/qa-release-plan.mjs','a','b'),
    c('scripts/qa-direct-release.mjs','a','b'),
    c('tests/qa-release-plan.test.mjs','a','b'),
    c('sw.js','const V=1','const V=2'),
    c('unknown/page.html','<p>A</p>','<p>B</p>'),
    c('chat/moments/moments.html','','<p>new</p>','A'),
    c('chat/moments/moments.html','<p>A</p>','<p>B</p>','D'),
  ]){ const p=risk([ch]); assert.equal(p.lane,'core',ch.path);
       assert.deepEqual(p.budgetMin,[8,15]); assert.deepEqual(p.tests,[]); }
  assert.equal(risk([]).lane,'core');
  assert.equal(risk(null).lane,'core');
  assert.equal(risk([{path:'chat/moments/moments.html',status:'M'}]).lane,'core');
  const three=risk([
    c('chat/contacts/contacts.html','<p>A</p>','<p>B</p>'),
    c('chat/moments/moments.html','<p>A</p>','<p>B</p>'),
    c('desktop/widgets.html','<p>A</p>','<p>B</p>')]);
  assert.equal(three.lane,'core');
});

test('risk lanes: duplicate lines and pure/mixed reorder fail closed to core', async () => {
  const {classifyRiskChanges:risk, riskVetoReason} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  const page='chat/v21/r21.html';
  // Multiset diff: a second copy of an existing signal line is a change.
  assert.equal(risk([c(page,"<script>\nlocalStorage.clear()\nrender()\n</script>",
    "<script>\nlocalStorage.clear()\nrender()\nlocalStorage.clear()\n</script>")]).lane,'core');
  assert.equal(risk([c(page,"<script>\nlocalStorage.clear()\nlocalStorage.clear()\n</script>",
    "<script>\nlocalStorage.clear()\n</script>")]).lane,'core');
  // Pure reorder: script execution order and CSS cascade order both matter.
  assert.equal(risk([c(page,"<script>\ninit()\nrender()\n</script>",
    "<script>\nrender()\ninit()\n</script>")]).lane,'core');
  assert.equal(risk([c('desktop/widgets-workbench.css','.a{color:#111}\n.a{color:#222}',
    '.a{color:#222}\n.a{color:#111}')]).lane,'core');
  assert.equal(risk([c('chat/contacts/contacts.html','<p>A</p>\n<p>B</p>',
    '<p>B</p>\n<p>A</p>')]).lane,'core');
  // Reorder mixed with an edit is still core; a plain edit is not.
  assert.equal(risk([c(page,"<script>\ninit()\nrender()\n</script>",
    "<script>\nrender()\ninit()\nscroll()\n</script>")]).lane,'core');
  assert.equal(risk([c(page,"<script>\ninit()\nrender()\n</script>",
    "<script>\ninit()\nrender()\nscroll()\n</script>")]).lane,'normal');
  assert.match(riskVetoReason([c(page,'a\nb','b\na')]),/reorder/);
  assert.equal(riskVetoReason([c(page,'<p>A</p>','<p>B</p>')]),null);
});

test('risk lanes: CSS referenced by core pages is vetoed to core', async () => {
  const {classifyRiskChanges:risk, riskVetoReason} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  // desktop/css/styles.css is loaded by the index.html shell;
  // settings/css/* by the backup/cloud-push core pages.
  for(const path of ['desktop/css/styles.css','settings/css/settings.css',
      'settings/css/api-editorial.css']){
    const p=risk([c(path,'.dock{bottom:12px}','.dock{bottom:20px}')]);
    assert.equal(p.lane,'core',path); assert.deepEqual(p.tests,[]);
    assert.match(riskVetoReason([c(path,'.a{color:#111}','.a{color:#222}')]),
      /core pages/,path);
  }
  // The module-local stylesheet stays express-eligible with its hit test.
  const ok=risk([c('desktop/widgets-workbench.css','.dock{bottom:12px}','.dock{bottom:20px}')]);
  assert.equal(ok.lane,'express');
  assert.ok(ok.tests.includes('desktop-icon-geometry.browser.mjs'));
});

test('risk lanes: every geometry property and geometry CSS variable runs the hit test', async () => {
  const {classifyRiskChanges:risk} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  const hit='desktop-icon-geometry.browser.mjs';
  const props=['position:static','inset:0','inset-block:0','inset-inline:0',
    'inset-block-start:0','inset-inline-end:0','top:0','right:0','bottom:0',
    'left:0','transform:none','translate:0','rotate:0deg','scale:1',
    'transform-origin:center','margin:0','margin-top:0','margin-inline-start:0',
    'padding:0','padding-bottom:0','padding-block-end:0','width:10px',
    'height:10px','min-width:10px','max-height:10px','inline-size:10px',
    'aspect-ratio:1','flex-basis:10px','order:0','align-self:auto',
    'justify-self:auto','gap:0','row-gap:0','column-gap:0','grid-column:1',
    'grid-row-start:1','float:none','vertical-align:baseline'];
  for(const decl of props){
    const [name]=decl.split(':');
    const changed=decl.replace(/:.*/,':'+(name==='position'?'relative':
      name==='transform'?'translateX(4px)':name==='float'?'left':
      name==='align-self'||name==='justify-self'?'center':
      name==='vertical-align'?'top':name==='transform-origin'?'left top':'9px'));
    const p=risk([c('desktop/widgets-workbench.css','.dock{'+decl+'}','.dock{'+changed+'}')]);
    assert.equal(p.lane,'express',decl);
    assert.ok(p.tests.includes(hit),decl+' must run hit test');
  }
  // Variables feeding geometry (directly, transitively, via shorthand or
  // inline style) trigger the hit test; a color-only variable does not.
  for(const [before,after] of [
    [':root{--y:10px}.dock{top:var(--y)}',':root{--y:20px}.dock{top:var(--y)}'],
    [':root{--a:var(--b);--b:10px}.dock{margin:var(--a)}',
     ':root{--a:var(--b);--b:20px}.dock{margin:var(--a)}'],
    [':root{--w:40px}.dock{width:var(--w)}',':root{--w:48px}.dock{width:var(--w)}'],
  ]){
    const p=risk([c('desktop/widgets-workbench.css',before,after)]);
    assert.equal(p.lane,'express',before);
    assert.ok(p.tests.includes(hit),before);
  }
  const inline=risk([c('desktop/widgets.html',
    '<style>:root{--y:10px}.dock{top:var(--y)}</style><p>A</p>',
    '<style>:root{--y:20px}.dock{top:var(--y)}</style><p>A</p>')]);
  assert.equal(inline.lane,'express');
  assert.ok(inline.tests.includes(hit));
  const color=risk([c('desktop/widgets-workbench.css',
    ':root{--c:#111}.dock{color:var(--c)}',':root{--c:#222}.dock{color:var(--c)}')]);
  assert.equal(color.lane,'express');
  // A variable feeding interaction CSS is normal, never express.
  assert.equal(risk([c('desktop/widgets-workbench.css',
    ':root{--hit:auto}.dock{pointer-events:var(--hit)}',
    ':root{--hit:none}.dock{pointer-events:var(--hit)}')]).lane,'normal');
});

test('risk lanes: relative script, onclick, location.assign and concatenated storage are core', async () => {
  const {classifyRiskChanges:risk} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  const page='chat/moments/moments.html';
  for(const after of [
    '<p>A</p><script src="evil.js"></script>',
    '<p>A</p><script src="../shared/js/x.js"></script>',
    '<p>A</p><link rel="stylesheet" href="evil.css">',
    '<button onclick="save()">A</button>',
    '<button onmouseover="save()">A</button>',
    "<script>el.onclick=save</script>",
    "<script>location.assign('/wallet/wallet.html')</script>",
    "<script>location.replace('/x')</script>",
    "<script>history.pushState({},'','/x')</script>",
    "<script>window['local'+'Storage'].clear()</script>",
    "<script>const s='local'+'Storage';window[s].clear()</script>",
    "<script>const s=['local','Storage'].join('');window[s].clear()</script>",
    '<script>const s=`local${\'Storage\'}`;window[s].clear()</script>',
    "<script>store.setItem('k',v)</script>",
    "<script>const s=String.fromCharCode(108,111,99,97,108)</script>",
    "<script>const s='\\x6cocalStorage'</script>",
  ]){
    const before=after.startsWith('<button')?'<button>A</button>':'<p>A</p>';
    assert.equal(risk([c(page,before,after)]).lane,'core',after);
  }
});

test('scoped plans passing the core veto are normal, never express; vetoed scoped is core', async () => {
  const {getReleasePlan} = await import('../scripts/qa-release-plan.mjs');
  const cwd = mkdtempSync(join(tmpdir(), 'maomao-scoped-lane-'));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  const write = (path, content) => {
    const target = join(cwd, path);
    mkdirSync(join(target, '..'), { recursive: true });
    writeFileSync(target, content);
  };
  const prevCwd = process.cwd(), prevScope = process.env.QA_TRUSTED_SCOPE;
  try {
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'QA Scope Test');
    git('config', 'user.email', 'qa-scope@example.invalid');
    write('desktop/css/styles.css', '.dock{gap:2px}');
    write('desktop/widgets.html', '<style>.dock{margin:2px}</style><p>A</p>');
    git('add', '.'); git('commit', '-qm', 'baseline');
    const baseline = git('rev-parse', 'HEAD');
    process.chdir(cwd);
    process.env.QA_TRUSTED_SCOPE = '1';
    // Scoped presentation (margin) passes the veto: normal lane, hit test in.
    write('desktop/widgets.html', '<style>.dock{margin:6px}</style><p>A</p>');
    git('add', '.'); git('commit', '-qm', 'scoped margin');
    const scoped = getReleasePlan(baseline, git('rev-parse', 'HEAD'));
    assert.equal(scoped.mode, 'presentation');
    assert.equal(scoped.lane, 'normal');
    assert.deepEqual(scoped.budgetMin, [3, 5]);
    assert.ok(scoped.tests.includes('desktop-icon-geometry.browser.mjs'));
    // Core-referenced CSS through the scoped surface: vetoed to core.
    write('desktop/css/styles.css', '.dock{gap:4px}');
    git('add', '.'); git('commit', '-qm', 'core css');
    const vetoed = getReleasePlan(baseline, git('rev-parse', 'HEAD'));
    assert.equal(vetoed.mode, 'standard');
    assert.equal(vetoed.lane, 'core');
    assert.deepEqual(vetoed.tests, []);
  } finally {
    process.chdir(prevCwd);
    if (prevScope === undefined) delete process.env.QA_TRUSTED_SCOPE;
    else process.env.QA_TRUSTED_SCOPE = prevScope;
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('risk lanes: single-chat container layout moves hit targets and runs hit test', async () => {
  const {classifyRiskChanges:risk} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  const hit='chat-composer-button-boundary.browser.mjs';
  for(const decl of ['justify-content:flex-start','align-items:stretch',
      'align-content:start','justify-items:stretch','place-items:start',
      'place-content:start','flex-direction:row','flex-wrap:nowrap',
      'flex-flow:row nowrap','grid-template-columns:1fr',
      'grid-template-rows:auto','grid-template-areas:"a"',
      'grid-auto-flow:row','grid-auto-columns:auto','grid-auto-rows:auto',
      'direction:ltr','writing-mode:horizontal-tb','text-align:left']){
    const [name]=decl.split(':');
    const changed=name+':'+({ 'justify-content':'flex-end','align-items':'center',
      'align-content':'end','justify-items':'center','place-items':'center',
      'place-content':'end','flex-direction':'column','flex-wrap':'wrap',
      'flex-flow':'column wrap','grid-template-columns':'1fr 1fr',
      'grid-template-rows':'1fr','grid-template-areas':'"b"',
      'grid-auto-flow':'column','grid-auto-columns':'1fr','grid-auto-rows':'1fr',
      direction:'rtl','writing-mode':'vertical-rl','text-align':'right' }[name]);
    const p=risk([c('chat/v21/r21.html',
      '<style>.bar{'+decl+'}</style><p>A</p>',
      '<style>.bar{'+changed+'}</style><p>A</p>')]);
    assert.equal(p.lane,'express',decl);
    assert.ok(p.tests.includes(hit),decl+' must run hit test');
  }
  // Container layout via a feeding variable also runs the hit test.
  const v=risk([c('chat/v21/r21.html',
    '<style>:root{--j:flex-start}.bar{justify-content:var(--j)}</style><p>A</p>',
    '<style>:root{--j:flex-end}.bar{justify-content:var(--j)}</style><p>A</p>')]);
  assert.equal(v.lane,'express');
  assert.ok(v.tests.includes(hit));
});

test('scoped core paths veto to core; scoped games geometry adds geometry test', async () => {
  const {scopedEntries, riskVetoReason} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  // Wallet is a core path: geometry-only scoped edit is vetoed, not normal.
  for(const path of ['wallet/wallet.html','wallet/takeout.html']){
    assert.deepEqual(scopedEntries([c(path,
      '<style>.a{margin:2px}</style><p>A</p>',
      '<style>.a{margin:6px}</style><p>A</p>')]),
      {mode:'standard',tests:[]},path);
    assert.match(riskVetoReason([c(path,'<p>A</p>','<p>B</p>')]),/core path/,path);
  }
  // Games scoped geometry keeps scoped tests and adds the geometry test.
  const g=scopedEntries([c('games/games.html',
    '<style>.a{margin:2px}</style><p>A</p>',
    '<style>.a{margin:6px}</style><p>A</p>')]);
  assert.equal(g.mode,'presentation');
  assert.ok(g.tests.includes('games-storage.browser.mjs'));
  assert.ok(g.tests.includes('games-remediation.browser.mjs'));
  const cook=scopedEntries([c('games/css/cooking.css','.a{gap:2px}','.a{gap:6px}')]);
  assert.equal(cook.mode,'presentation');
  assert.ok(cook.tests.includes('cooking-interaction.browser.mjs'));
});

test('risk lanes: text metrics, interaction killers and media breakpoints run hit test', async () => {
  const {classifyRiskChanges:risk, scopedEntries} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  const hit='chat-composer-button-boundary.browser.mjs';
  for(const [a,b] of [['font-size:14px','font-size:28px'],['line-height:1.2','line-height:2'],
      ['letter-spacing:0','letter-spacing:4px'],['border:1px solid #000','border:20px solid #000'],
      ['border-width:1px','border-width:9px'],['font:14px sans-serif','font:28px sans-serif'],
      ['grid:1fr/1fr','grid:2fr/1fr'],['-webkit-transform:none','-webkit-transform:translateY(-80px)'],
      ['white-space:normal','white-space:nowrap'],['text-indent:0','text-indent:40px'],
      ['content-visibility:visible','content-visibility:hidden']]){
    const p=risk([c('chat/chat/chat-detail.html',
      '<style>.a{'+a+'}</style><p>A</p>','<style>.a{'+b+'}</style><p>A</p>')]);
    assert.ok(p.tests.includes(hit),a);
  }
  for(const [a,b] of [['display:block','display:none'],['visibility:visible','visibility:hidden'],
      ['pointer-events:auto','pointer-events:none'],['opacity:1','opacity:0'],
      ['z-index:1','z-index:-1'],['clip-path:none','clip-path:inset(50%)'],
      ['all:initial','all:unset']]){
    const p=risk([c('chat/v21/r21.html',
      '<style>.a{'+a+'}</style><p>A</p>','<style>.a{'+b+'}</style><p>A</p>')]);
    assert.equal(p.lane,'normal',a);
    assert.ok(p.tests.includes(hit),a+' must run hit test in normal');
  }
  const media=risk([c('chat/v21/r21.html',
    '<style>@media (max-width:400px){.a{color:#111}}</style><p>A</p>',
    '<style>@media (max-width:900px){.a{color:#111}}</style><p>A</p>')]);
  assert.ok(media.tests.includes(hit),'media breakpoint');
  const js=risk([c('chat/v21/r21.html','<script>el.style.top="0px"</script>',
    '<script>el.style.top="80px"</script>')]);
  assert.equal(js.lane,'normal'); assert.ok(js.tests.includes(hit),'JS geometry');
  // Fragmented storage-name construction is core.
  for(const after of ["<script>const s=['loc','al','Stor','age'].join('');Reflect.get(globalThis,s).clear()</script>",
      "<script>const s=`loc${'alStorage'}`;window[s].clear()</script>"])
    assert.equal(risk([c('chat/moments/moments.html','<p>A</p>',after)]).lane,'core',after);
  // Scoped diary geometry carries its mapped geometry test.
  const d=scopedEntries([c('diary/diary.html',
    '<style>.a{margin:2px}</style><p>A</p>','<style>.a{margin:6px}</style><p>A</p>')]);
  assert.equal(d.mode,'presentation');
  assert.ok(d.tests.includes('diary-actions.browser.mjs'));
});

test('risk lanes: unknown CSS property runs hit test, paint-only does not', async () => {
  const {classifyRiskChanges:risk} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  const hit='chat-composer-button-boundary.browser.mjs';
  for(const [a,b] of [['scroll-margin-top:0','scroll-margin-top:80px'],
      ['font-weight:400','font-weight:900'],['font-family:serif','font-family:monospace'],
      ['background-position:0 0','background-position:40px 0'],
      ['unknown-future-prop:1','unknown-future-prop:2']]){
    const p=risk([c('chat/v21/r21.html','<style>.a{'+a+'}</style><p>A</p>',
      '<style>.a{'+b+'}</style><p>A</p>')]);
    assert.ok(p.tests.includes(hit),a);
  }
  const paint=risk([c('chat/v21/r21.html','<style>.a{color:#111}</style><p>A</p>',
    '<style>.a{color:#222}</style><p>A</p>')]);
  assert.equal(paint.lane,'express');
  assert.ok(paint.tests.includes(hit),'hit test always runs in fast lanes');
  const js=risk([c('chat/v21/r21.html',"<script>el.className='a'</script>",
    "<script>el.className='b shifted'</script>")]);
  assert.ok(js.tests.includes(hit),'className geometry');
});

test('risk lanes: compound storage helper names fail closed to core', async () => {
  const {classifyRiskChanges:risk} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  for(const fn of ['saveChat','loadHistory','persistDraft','syncNow','apiRequest',
      'fetchMessages','deleteMessage','clearCache','writeStore','readDb'])
    assert.equal(risk([c('chat/v21/r21.html','<script>'+fn+'(a)</script>',
      '<script>'+fn+'(b)</script>')]).lane,'core',fn);
});

test('risk lanes: noun-compound storage helpers and optional chains are core', async () => {
  const {classifyRiskChanges:risk, riskVetoReason} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  const page='chat/v21/r21.html';
  const s=x=>'<script>'+x+'</script>';
  // Noun compounds carry no storage verb: camel, snake, lowercase, acronym.
  for(const fn of ['draftStorage','chatHistory','messageArchive','draftRepository',
      'kvDatabase','storageHelper','historyManager','dataVault','chat_history',
      'draft_storage','draftstorage','chathistory','localDb','msgDB','dataManager',
      'draftBox','sessionCache','backupManager','offlineQueue','userPrefs'])
    assert.equal(risk([c(page,s(fn+'(a)'),s(fn+'(b)'))]).lane,'core',fn);
  // Member use, callback reference and definition body are core too.
  for(const [before,after] of [
    [s('draftStorage.current=a'),s('draftStorage.current=b')],
    [s("el.addEventListener('click',draftStorage)"),
     s("el.addEventListener('touchend',draftStorage)")],
    [s('function draftStorage(){\n title=a\n}'),
     s('function draftStorage(){\n title=b\n}')],
    [s('const store={put(){\n title=a\n}}'),
     s('const store={put(){\n title=b\n}}')],
  ]) assert.equal(risk([c(page,before,after)]).lane,'core',before);
  // Optional-chain calls of verb/noun helpers and storage objects.
  for(const expr of ['saveDraft?.(a)','draftStorage?.(a)','store?.put(a)',
      'db?.transaction(a)','helper?.saveDraft?.(a)','vault?.write(a)',
      'helper?.draftStorage(a)','this.storage?.put(a)','api?.persistDraft?.(a)'])
    assert.equal(risk([c(page,s(expr),s(expr.replace('(a)','(b)')))]).lane,
      'core',expr);
  assert.match(riskVetoReason([c(page,s('draftStorage(a)'),s('draftStorage(b)'))]),
    /signal/);
});

test('risk lanes: multi-line call arguments inherit the callee signal', async () => {
  const {classifyRiskChanges:risk, riskVetoReason} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  const page='chat/v21/r21.html';
  const s=x=>'<script>'+x+'</script>';
  // Only the argument line changes; the callee line is unchanged context.
  for(const [before,after] of [
    [s('saveDraft(\n draftId,\n a)'),s('saveDraft(\n draftId,\n b)')],
    [s('draftStorage(\n a)'),s('draftStorage(\n b)')],
    [s('storage(\n a)'),s('storage(\n b)')],
    [s("localStorage.setItem(\n k,\n a)"),s("localStorage.setItem(\n k,\n b)")],
    [s('fetch(\n a)'),s('fetch(\n b)')],
    [s('render(saveDraft(\n a))'),s('render(saveDraft(\n b))')],
    [s('saveDraft({\n title:a\n})'),s('saveDraft({\n title:b\n})')],
    [s('const x=draftStorage\n .put(\n a)'),s('const x=draftStorage\n .put(\n b)')],
    [s('draftStorage\n .put(a)'),s('draftStorage\n .put(b)')],
    [s('helper\n ?.saveDraft(a)'),s('helper\n ?.saveDraft(b)')],
    [s('saveDraft\n (a)'),s('saveDraft\n (b)')],
    [s('el.innerHTML =\n a'),s('el.innerHTML =\n b')],
    [s('function saveDraft(){\n title=a\n}'),s('function saveDraft(){\n title=b\n}')],
    // Inserted / deleted / closing-line argument changes.
    [s('saveDraft(\n a)'),s('saveDraft(\n a,\n b)')],
    [s('saveDraft(\n a,\n b)'),s('saveDraft(\n a)')],
    [s('saveDraft(\n a)'),s('saveDraft(\n a,opts)')],
  ]) assert.equal(risk([c(page,before,after)]).lane,'core',before);
  assert.match(riskVetoReason([c(page,s('saveDraft(\n a)'),s('saveDraft(\n b)'))]),
    /signal/);
  // Ordinary multi-line logic stays normal; CSS selectors and copy that
  // merely mention history/storage stay express with the hit test.
  for(const [before,after] of [
    [s('render(\n a)'),s('render(\n b)')],
    [s('render(\n chatHistory,\n a)'),s('render(\n chatHistory,\n b)')],
    [s('render({\n history:a\n})'),s('render({\n history:b\n})')],
    [s("el.classList.add('x')"),s("el.classList.add('y')")],
    [s('map.get(a)'),s('map.get(b)')],
    [s("let draft='a'"),s("let draft='b'")],
    [s('for(const m of messages){\n render(m)\n}'),
     s('for(const m of messages){\n render(n)\n}')],
  ]) assert.equal(risk([c(page,before,after)]).lane,'normal',before);
  for(const [path,before,after] of [
    ['desktop/widgets-workbench.css','.chat-history{margin:2px}','.chat-history{margin:6px}'],
    ['desktop/widgets-workbench.css','.draftStorage{margin:2px}','.draftStorage{margin:6px}'],
    ['chat/contacts/contacts.html','<p>history</p>','<p>archive</p>'],
  ]) assert.equal(risk([c(path,before,after)]).lane,'express',path);
});

test('risk lanes: split function blocks and parameter lists inherit storage', async () => {
  const {classifyRiskChanges:risk} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  const page='chat/v21/r21.html';
  const s=x=>'<script>'+x+'</script>';
  for(const [before,after] of [
    // Destructuring / default-object parameters must not wipe the header.
    [s('function saveDraft({id}){\n title=a\n}'),
     s('function saveDraft({id}){\n title=b\n}')],
    [s('function saveDraft(\n {id}\n){\n title=a\n}'),
     s('function saveDraft(\n {id}\n){\n title=b\n}')],
    [s('function saveDraft(opts={}){\n title=a\n}'),
     s('function saveDraft(opts={}){\n title=b\n}')],
    [s('const saveDraft=({id})=>{\n title=a\n}'),
     s('const saveDraft=({id})=>{\n title=b\n}')],
    [s('const o={saveDraft({id}){\n title=a\n}}'),
     s('const o={saveDraft({id}){\n title=b\n}}')],
    [s('class X{saveDraft({id}){\n title=a\n}}'),
     s('class X{saveDraft({id}){\n title=b\n}}')],
    // A storage parameter taints the body and sibling parameters.
    [s('function render({draftStorage}){\n title=a\n}'),
     s('function render({draftStorage}){\n title=b\n}')],
    [s('function render(\n draftStorage,\n a){\n title=1\n}'),
     s('function render(\n draftStorage,\n b){\n title=1\n}')],
    [s('const o={render(\n draftStorage,\n a){\n title=1\n}}'),
     s('const o={render(\n draftStorage,\n b){\n title=1\n}}')],
    [s('const render=(\n draftStorage,\n a)=>{\n title=1\n}'),
     s('const render=(\n draftStorage,\n b)=>{\n title=1\n}')],
    [s('if(\n draftStorage &&\n a){\n title=1\n}'),
     s('if(\n draftStorage &&\n b){\n title=1\n}')],
    [s('for(let i=0;draftStorage;i++){\n title=a\n}'),
     s('for(let i=0;draftStorage;i++){\n title=b\n}')],
    [s('if(draftStorage){\n render()\n}else{\n title=a\n}'),
     s('if(draftStorage){\n render()\n}else{\n title=b\n}')],
    [s('do{\n title=a\n}while(draftStorage)'),
     s('do{\n title=b\n}while(draftStorage)')],
  ]) assert.equal(risk([c(page,before,after)]).lane,'core',before);
  // A plain call's sibling argument and ASI-separated benign code stay normal.
  for(const [before,after] of [
    [s('render(\n draftStorage,\n a)'),s('render(\n draftStorage,\n b)')],
    [s('saveDraft(x)\nrender(\n a)'),s('saveDraft(x)\nrender(\n b)')],
    [s('function render(\n a){\n title=a\n}'),
     s('function render(\n a){\n title=b\n}')],
  ]) assert.equal(risk([c(page,before,after)]).lane,'normal',before);
});

test('risk lanes: hunks are scanned separately, not as one span', async () => {
  const {classifyRiskChanges:risk} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  const page='chat/v21/r21.html';
  const s=x=>'<script>'+x+'</script>';
  // Two benign hunks with an unchanged storage definition between them.
  assert.equal(risk([c(page,
    s('render(\n a)\nfunction saveDraft(){}\nrender(\n a)'),
    s('render(\n b)\nfunction saveDraft(){}\nrender(\n b)'))]).lane,'normal');
  assert.equal(risk([c(page,
    '<p>A</p>\n'+s('function saveDraft(){}')+'\n'+s('render(\n a)'),
    '<p>B</p>\n'+s('function saveDraft(){}')+'\n'+s('render(\n b)'))]).lane,
    'normal');
  // A later hunk inside a storage call is still core.
  assert.equal(risk([c(page,
    s('render(\n a)\nconst x=1\nsaveDraft(\n a)'),
    s('render(\n b)\nconst x=1\nsaveDraft(\n b)'))]).lane,'core');
  assert.equal(risk([c(page,
    '<p>A</p>\n<button onclick="saveDraft(\n a)">x</button>',
    '<p>B</p>\n<button onclick="saveDraft(\n b)">x</button>')]).lane,'core');
});

test('risk lanes: storage calls in copy and CSS are not code context', async () => {
  const {classifyRiskChanges:risk, riskVetoReason} =
    await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  const page='chat/contacts/contacts.html';
  assert.equal(risk([c(page,'<p>draftStorage(a)</p>',
    '<p>draftStorage(b)</p>')]).lane,'express');
  assert.equal(risk([c(page,'<p>saveDraft(a)</p>',
    '<p>saveDraft(b)</p>')]).lane,'express');
  assert.equal(riskVetoReason([c(page,'<!-- saveDraft(a) --><p>A</p>',
    '<!-- saveDraft(b) --><p>A</p>')]),null);
  assert.equal(risk([c('desktop/widgets-workbench.css',
    '.a{content:"saveDraft(a)"}','.a{content:"saveDraft(b)"}')]).lane,
    'normal');
  // The same names inside a script or handler remain core.
  assert.equal(risk([c('chat/v21/r21.html','<script>draftStorage(a)</script>',
    '<script>draftStorage(b)</script>')]).lane,'core');
  assert.equal(risk([c('chat/v21/r21.html',
    '<button onclick="draftStorage(a)">A</button>',
    '<button onclick="draftStorage(b)">A</button>')]).lane,'core');
});

test('risk lanes: plural and data/state compound helpers are core', async () => {
  const {classifyRiskChanges:risk} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  const page='chat/v21/r21.html';
  const s=x=>'<script>'+x+'</script>';
  for(const fn of ['chatHistories','messageArchives','draftStorages',
      'userSessions','chat_histories','histories','archives','repositories',
      'databases','caches','cookies','chatData','appState','stateManager',
      'dataEngine','stateEngine','dataBox','stateBox','dataClient',
      'chatRecords','messageLog','dataRepo','localData','userData',
      'chat_data','app_state','state_manager','chatdata','appstate',
      'datamanager','mediaLibrary','fileManager','userProfile'])
    assert.equal(risk([c(page,s(fn+'(a)'),s(fn+'(b)'))]).lane,'core',fn);
  // Weak roots on ordinary nouns and lone weak roots stay normal.
  for(const fn of ['logLevel','recordCount','fileName','boxShadow','catalog',
      'candidate','state','data','engine'])
    assert.equal(risk([c(page,s(fn+'(a)'),s(fn+'(b)'))]).lane,'normal',fn);
});

test('risk lanes: multi-line handlers and unclosed scripts fail closed', async () => {
  const {classifyRiskChanges:risk, riskVetoReason} =
    await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  const page='chat/v21/r21.html';
  for(const [before,after] of [
    ['<button onclick="saveDraft(\n a)">A</button>',
     '<button onclick="saveDraft(\n b)">A</button>'],
    ["<button onclick='saveDraft(\n a)'>A</button>",
     "<button onclick='saveDraft(\n b)'>A</button>"],
    ['<button ONCLICK = "draftStorage\n .put(a)">A</button>',
     '<button ONCLICK = "draftStorage\n .put(b)">A</button>'],
    ['<svg><animate onbegin="saveDraft(\n a)"></animate></svg>',
     '<svg><animate onbegin="saveDraft(\n b)"></animate></svg>'],
    ['<a href="\njavascript:saveDraft(a)">A</a>',
     '<a href="\njavascript:saveDraft(b)">A</a>'],
    // Unclosed script: argument, benign call and trailing copy all core.
    ['<script>saveDraft(\n a)','<script>saveDraft(\n b)'],
    ['<script>render(\n a)','<script>render(\n b)'],
    ['<script>render()\n<p>A</p>','<script>render()\n<p>B</p>'],
    // Script tag activation / split-line src with unchanged contents.
    ['<script type="text/plain">localStorage.clear()</script><p>A</p>',
     '<script type="module">localStorage.clear()</script><p>A</p>'],
    ['<script\n src="a.js"></script><p>A</p>',
     '<script\n src="b.js"></script><p>A</p>'],
  ]) assert.equal(risk([c(page,before,after)]).lane,'core',before);
  assert.match(riskVetoReason([c(page,'<script>render(a)',
    '<script>render(b)')]),/signal/);
  // Benign multi-line handler and benign added script stay normal.
  assert.equal(risk([c(page,'<button onclick="render(\n a)">A</button>',
    '<button onclick="render(\n b)">A</button>')]).lane,'normal');
  assert.equal(risk([c(page,'<p>A</p>',
    '<p>A</p><script>render()</script>')]).lane,'normal');
});

test('risk lanes: regex literals after throw and instanceof keep scope', async () => {
  const {classifyRiskChanges:risk} = await import('../scripts/qa-release-plan.mjs');
  const c=(path,before,after,status='M')=>({path,before,after,status});
  const page='chat/v21/r21.html';
  const s=x=>'<script>'+x+'</script>';
  for(const [before,after] of [
    [s('function saveDraft(){\n throw /}/;\n title=a\n}'),
     s('function saveDraft(){\n throw /}/;\n title=b\n}')],
    [s('function saveDraft(){\n throw /[}]/;\n title=a\n}'),
     s('function saveDraft(){\n throw /[}]/;\n title=b\n}')],
    [s('function saveDraft(){\n if (x instanceof /}/) {}\n title=a\n}'),
     s('function saveDraft(){\n if (x instanceof /}/) {}\n title=b\n}')],
    [s('function saveDraft(){\n const x=/}/;\n title=a\n}'),
     s('function saveDraft(){\n const x=/}/;\n title=b\n}')],
  ]) assert.equal(risk([c(page,before,after)]).lane,'core',before);
  // Division after an identifier is not a regex and stays normal.
  assert.equal(risk([c(page,s('const y=a/b\nrender(\n a)'),
    s('const y=a/b\nrender(\n b)'))]).lane,'normal');
});
