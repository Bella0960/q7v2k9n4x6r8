import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyPresentationChanges as classify} from '../scripts/qa-release-plan.mjs';
const c=(before,after,path='chat/page.css')=>({status:'M',path,before,after});
const rows=[
['R20-13',c('.overlay{position:fixed;pointer-events:auto;width:0;height:100vh}', '.overlay{position:fixed;pointer-events:auto;width:100vw;height:100vh}')],
['R20-14',c('.overlay{position:fixed;pointer-events:auto;width:100vw;height:0}', '.overlay{position:fixed;pointer-events:auto;width:100vw;height:100vh}')],
['R20-15',c('.control{translate:0 0}', '.control{translate:100px 0}')],
['R20-16',c('.control{scale:1}', '.control{scale:0}')],
['R20-17',c('.control{rotate:0deg}', '.control{rotate:90deg}')],
['R20-18',c('.control{zoom:1}', '.control{zoom:0.5}')],
['R20-19',c('.panel{overflow-inline:visible}', '.panel{overflow-inline:hidden}')],
['R20-20',c('.panel{scroll-snap-stop:normal}', '.panel{scroll-snap-stop:always}')],
['R20-21',c('<style>.overlay{position:fixed;pointer-events:auto;width:0}</style><div>内容</div>','<style>.overlay{position:fixed;pointer-events:auto;width:100vw}</style><div>内容</div>','chat/page.html')],
['R20-26',c('<p>A</p>','<p>B</p>','constructor/page.html')],
['R20-27',c('<p>A</p>','<p>B</p>','__proto__/page.html')]
];
for(const [id,x] of rows) test(id,()=>assert.deepEqual(classify([x]),{mode:'standard',tests:[]}));
