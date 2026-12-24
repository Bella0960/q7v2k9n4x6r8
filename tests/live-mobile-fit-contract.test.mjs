import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const live=readFileSync(new URL('../companion/live.html',import.meta.url),'utf8');
const helper=readFileSync(new URL('../shared/js/home-indicator.js',import.meta.url),'utf8');
const child=readFileSync(new URL('./live-core-mobile-fit.browser.mjs',import.meta.url),'utf8');
const wrapper=readFileSync(new URL('./live-core-dual-engine.browser.test.mjs',import.meta.url),'utf8');
test('live shell caps height at both dynamic and measured viewports; fixed host and composer preserve intrinsic hit areas',()=>{
 assert.match(live,/height:min\(100dvh,var\(--mao-viewport-height,100dvh\)\)/);
 assert.match(live,/\.host-chip\{flex:1 1 0;min-width:0\}/);
 assert.match(live,/\.live-controls\{\s*flex:none;/);
});
test('optional global indicator clearance uses its actual 24px + safe inset contract only when enabled',()=>{
 assert.match(helper,/visible \? 'calc\(24px \+ env\(safe-area-inset-bottom,0px\)\)' : '0px'/);
 assert.match(live,/padding-bottom:max\(calc\(10px \+ env\(safe-area-inset-bottom,0px\)\),var\(--maomao-home-indicator-comment-bottom,0px\)\)/);
 assert.match(live,/padding-bottom:max\(calc\(18px \+ env\(safe-area-inset-bottom,0px\)\),var\(--maomao-home-indicator-comment-bottom,0px\)\)/);
});
test('all eight browser widths have distinct sanitized source line for each real check and original gift/background taps',()=>{
 const widths=[360,375,390,393,412,430,600,768],cats=['setup','measure','viewport','avatar','color','control','indicator','scroll','gift-trigger','gift-open','gift-send','gift-close','bg-hit','bg-trigger','bg-open','bg-select','bg-close','bg-save'];
 assert.ok(child.includes('for(const width of ['+widths.join(',')+'])'));
 for(const cat of cats){assert.ok(child.includes("mark('"+cat+"')"));for(const width of widths) assert.equal(wrapper.split("\n").filter(line=>line.includes("if(key==='"+width+":"+cat+"')assert.fail(fail())")).length,1);}
 assert.ok(child.includes("trustedTap(p,'#giftBtn')"));
 assert.ok(child.includes("trustedTap(p,'#bgBtn')"));
 assert.ok(child.includes("if(!apple)return page.locator(selector).tap()"));
 assert.ok(child.includes("e.contains(hit)") && child.includes("elementFromPoint(x,y)"));
 assert.ok(child.includes("page.touchscreen.tap(x,y)") && child.includes("e.isTrusted"));
 assert.ok(child.includes("Math.abs(a.x-b.x)<.5") && child.includes("one real trusted touch on"));
 assert.doesNotMatch(child,/force:\s*true/);
});

test('modal state excludes closed sheet hits, decorative animation stays below controls and native tap remains intact',()=>{
 assert.match(live,/\.heart-layer\{[^}]*z-index:15/);
 assert.match(live,/\.gift-layer\{[^}]*z-index:16/);
 assert.match(live,/\.heart-layer \*, \.gift-layer \*\{pointer-events:none!important;\}/);
 assert.match(live,/function setLiveSheet\(name,open\)\{const sheet=\$\(name\);sheet.inert=!open;sheet.classList.toggle\('open',open\);\}/);
 assert.match(live,/function openGiftSheet\(\)\{[^}]*closeBgSheet\(\);[^}]*setLiveSheet\('giftSheet',true\)/);
 assert.match(live,/function openBgSheet\(\)\{[^}]*closeGiftSheet\(\);[^}]*renderBgGrid\(\);setLiveSheet\('bgSheet',true\)/);
 assert.ok(child.includes("mark('bg-hit')"));
 assert.ok(child.includes("mark('bg-save')"));
});
