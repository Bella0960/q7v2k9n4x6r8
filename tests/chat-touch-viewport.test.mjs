import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../chat/chat/chat-detail.html',import.meta.url),'utf8');
test('chat retains desktop phone frame and applies the existing mobile shell to primary touch devices',()=>{
 assert.match(html,/width:\s*min\(390px, calc\(100vw - 24px\)\)/);
 const start=html.indexOf('@media (max-width: 600px), (hover: none) and (pointer: coarse)');
 assert.ok(start>=0);
 const block=html.slice(start,html.indexOf('/* ===== iOS-inspired',start));
 assert.match(block,/height:\s*100vh;\s*height:\s*100dvh;/);
 assert.match(block,/width:\s*100vw;/);
 assert.match(block,/border-radius:\s*0;/);
 assert.match(block,/box-shadow:\s*none;/);
 assert.match(block,/\.phone-mockup > \.status-bar \{ display: none !important; \}/);
 assert.match(block,/env\(safe-area-inset-top, 0px\)/);
});