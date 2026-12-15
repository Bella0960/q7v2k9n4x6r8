import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../shared/css/mobile-fit.css',import.meta.url),'utf8');
test('existing mobile shell and desktop track guards also apply to primary touch tablets',()=>{
 assert.match(css,/@media \(max-width: 480px\), \(hover: none\) and \(pointer: coarse\)\s*\{/);
 assert.match(css,/@media \(max-width: 768px\), \(hover: none\) and \(pointer: coarse\)\s*\{/);
 assert.match(css,/\.phone-mockup,\s*\.phone,\s*\.app-frame\s*\{[\s\S]*?width:\s*100vw\s*!important;[\s\S]*?height:\s*100vh\s*!important;\s*height:\s*100dvh\s*!important;/);
 assert.match(css,/\.maomao-home \.home-page\s*\{[^}]*overflow-y:\s*auto\s*!important/);
 assert.match(css,/body\.maomao-home \.desktop-grid\s*\{[^}]*grid-auto-rows:\s*var\(--desktop-track-row/);
});
test('natural scrolling contract and narrow selector for add bar are retained',()=>{
 const root=css.match(/  body \{([^}]+)\}/)[1];
 assert.doesNotMatch(root,/overflow(?:-y)?:\s*hidden|(?:^|\n)\s*height:/);
 assert.match(css,/body > \.add-btn,/);
});
