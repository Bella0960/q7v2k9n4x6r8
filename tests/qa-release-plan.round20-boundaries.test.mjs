import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyPresentationChanges as classify, MODULE_TESTS } from '../scripts/qa-release-plan.mjs';

const change = (before, after, path = 'chat/page.html', status = 'M') => ({ status, path, before, after });
const css = (before, after, path = 'chat/page.css') => change(before, after, path);
const standard = { mode: 'standard', tests: [] };
const scoped = (...modules) => ({ mode: 'presentation', tests: [...new Set(modules.flatMap(m => MODULE_TESTS[m]))] });
const cases = [
  // Structure, attributes and event semantics. Plain copy is the positive control.
  ['R20-01', 'unchanged data attributes and event handler with visible label edit', [change('<button data-action="save" onclick="save()">保存</button>', '<button data-action="save" onclick="save()">确认保存</button>')], scoped('chat')],
  ['R20-02', 'button type changes submit behavior', [change('<button type="button">确认</button>', '<button type="submit">确认</button>')], standard],
  ['R20-03', 'data action changes delegated event target', [change('<button data-action="save">确认</button>', '<button data-action="discard">确认</button>')], standard],
  ['R20-04', 'disabled attribute removes interaction', [change('<button>确认</button>', '<button disabled>确认</button>')], standard],
  ['R20-05', 'label target changes form association', [change('<label for="a">选项</label>', '<label for="b">选项</label>')], standard],
  ['R20-06', 'tabindex changes keyboard focus order', [change('<button tabindex="0">确认</button>', '<button tabindex="-1">确认</button>')], standard],
  ['R20-07', 'inert ancestor disables descendant controls', [change('<div><button>确认</button></div>', '<div inert><button>确认</button></div>')], standard],
  ['R20-08', 'template content changes structure', [change('<template><button>A</button></template>', '<template><button>B</button></template>')], standard],
  ['R20-09', 'textarea text changes form default value', [change('<textarea>A</textarea>', '<textarea>B</textarea>')], standard],
  ['R20-10', 'select option value changes submitted data', [change('<select><option value="a">选项</option></select>', '<select><option value="b">选项</option></select>')], standard],
  ['R20-11', 'scriptless inline event attribute addition', [change('<button>确认</button>', '<button onpointerdown="select()">确认</button>')], standard],
  ['R20-12', 'unchanged nested structure with plain inner text edit', [change('<div><strong>旧</strong></div>', '<div><strong>新</strong></div>')], scoped('chat')],
  // Hit testing: concrete interaction surfaces rather than arbitrary visual size edits.
  ['R20-13', 'fixed overlay width changes interception area', [css('.overlay{position:fixed;pointer-events:auto;width:0;height:100vh}', '.overlay{position:fixed;pointer-events:auto;width:100vw;height:100vh}')], standard],
  ['R20-14', 'fixed overlay height changes interception area', [css('.overlay{position:fixed;pointer-events:auto;width:100vw;height:0}', '.overlay{position:fixed;pointer-events:auto;width:100vw;height:100vh}')], standard],
  ['R20-15', 'individual translate property moves hit target', [css('.control{translate:0 0}', '.control{translate:100px 0}')], standard],
  ['R20-16', 'individual scale property collapses hit target', [css('.control{scale:1}', '.control{scale:0}')], standard],
  ['R20-17', 'individual rotate property changes hit region', [css('.control{rotate:0deg}', '.control{rotate:90deg}')], standard],
  ['R20-18', 'CSS zoom changes interaction geometry', [css('.control{zoom:1}', '.control{zoom:0.5}')], standard],
  ['R20-19', 'logical overflow changes clipping and scroll interaction', [css('.panel{overflow-inline:visible}', '.panel{overflow-inline:hidden}')], standard],
  ['R20-20', 'scroll snap stop changes gesture behavior', [css('.panel{scroll-snap-stop:normal}', '.panel{scroll-snap-stop:always}')], standard],
  ['R20-21', 'inline style overlay expands hit area', [change('<style>.overlay{position:fixed;pointer-events:auto;width:0}</style><div>内容</div>', '<style>.overlay{position:fixed;pointer-events:auto;width:100vw}</style><div>内容</div>')], standard],
  ['R20-22', 'fixed overlay changes color only', [css('.overlay{position:fixed;pointer-events:auto;width:100vw;background:#fff}', '.overlay{position:fixed;pointer-events:auto;width:100vw;background:#eee}')], scoped('chat')],
  // Paths and batch composition.
  ['R20-23', 'two changed files of one module contribute each test once', [change('<p>A</p>', '<p>B</p>', 'chat/a.html'), css('.a{color:#111}', '.a{color:#555}', 'chat/b.css')], scoped('chat')],
  ['R20-24', 'interleaved modules produce stable deduplicated union', [change('<p>A</p>', '<p>B</p>', 'library/a.html'), change('<p>A</p>', '<p>B</p>', 'chat/a.html'), css('.a{color:#111}', '.a{color:#555}', 'library/b.css'), change('<p>A</p>', '<p>B</p>', 'diary/a.html'), css('.a{color:#111}', '.a{color:#555}', 'chat/b.css')], scoped('library', 'chat', 'diary')],
  ['R20-25', 'unknown module in otherwise safe multi-module batch forces standard', [change('<p>A</p>', '<p>B</p>', 'chat/a.html'), change('<p>A</p>', '<p>B</p>', 'new-module/page.html'), change('<p>A</p>', '<p>B</p>', 'library/a.html')], standard],
  ['R20-26', 'unknown root matching Object prototype is still unmapped', [change('<p>A</p>', '<p>B</p>', 'constructor/page.html')], standard],
  ['R20-27', 'unknown root named __proto__ is still unmapped', [change('<p>A</p>', '<p>B</p>', '__proto__/page.html')], standard],
  ['R20-28', 'shared stylesheet after multiple safe module changes forces standard', [change('<p>A</p>', '<p>B</p>', 'chat/a.html'), change('<p>A</p>', '<p>B</p>', 'library/a.html'), css('.a{color:#111}', '.a{color:#555}', 'shared/css/common.css')], standard],
  ['R20-29', 'four mapped modules remain within bounded union', [change('<p>A</p>', '<p>B</p>', 'library/a.html'), change('<p>A</p>', '<p>B</p>', 'chat/a.html'), change('<p>A</p>', '<p>B</p>', 'desktop/a.html'), change('<p>A</p>', '<p>B</p>', 'games/a.html')], scoped('library', 'chat', 'desktop', 'games')],
  ['R20-30', 'safe 12-file boundary keeps deduplicated module tests', Array.from({ length: 12 }, (_, i) => css('.a{color:#111}', '.a{color:#555}', `chat/part-${i}.css`)), scoped('chat')],
  ['R20-31', 'unsafe event attribute in a mapped multi-module batch forces standard', [change('<p>A</p>', '<p>B</p>', 'library/a.html'), change('<button data-action="save">确认</button>', '<button data-action="discard">确认</button>', 'chat/a.html')], standard]
];

for (const [id, description, changes, expected] of cases) {
  test(`${id} ${description}`, () => assert.deepEqual(classify(changes), expected));
}
