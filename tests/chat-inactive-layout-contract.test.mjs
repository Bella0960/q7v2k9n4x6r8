import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

// Keep the inactive layout optimization narrowly scoped. Browser interaction
// coverage is in r21-inactive-layout.browser.mjs and settings-inert-layout.browser.mjs.
const read = path => readFileSync(new URL('../'+path, import.meta.url), 'utf8');
function hiddenSelectors(source) {
  return [...source.matchAll(/^([^\r\n{}]+)\{[^{}\r\n]*\bcontent-visibility\s*:\s*hidden\s*;?[^{}\r\n]*\}/gm)].map(match => match[1].trim());
}

test('R21 layout optimization never hides active, transitioning or chat pages', () => {
  assert.deepEqual(hiddenSelectors(read('chat/v21/r21.html')), ["html:not([data-mao-stock-ready]) #pages > .page[inert][aria-hidden=\"true\"]:not(#p-chat):not(.active):not(.route-enter):not(.route-exit)"]);
});

test('Settings layout optimization only hides inert inactive subpages', () => {
  assert.deepEqual(hiddenSelectors(read('settings/settings.html')), [".subpage[id^=\"sub-\"][inert]:not(.active)"]);
});
