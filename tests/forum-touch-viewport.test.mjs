import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../forum/forum.html',import.meta.url),'utf8');
test('forum keeps the existing mouse preview but removes the fixed width and height floor on touch devices',()=>{
 assert.match(html,/\.forum-app\{width:min\(100%,440px\);height:100dvh;min-height:620px/);
 assert.match(html,/@media \(max-width:480px\), \(hover:none\) and \(pointer:coarse\)\s*\{\s*\.forum-app\s*\{\s*width:100%; height:100vh; height:100dvh; min-height:0; box-shadow:none;\s*\}/);
 assert.match(html,/\.scroll-area\{flex:1;min-height:0;overflow:auto/);
});
