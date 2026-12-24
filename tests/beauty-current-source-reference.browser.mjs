// Real desktop and deep CSS UI, no remote provider/asset requests.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit';
const server=await startPwaBuiltServer({root:'dist'});
const browser=await (apple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
 let refs=0,oldRefs=0;
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:'MAO-TESTTESTTEST0001',role:'user',status:'active'}}});if(u.pathname.endsWith('chat-source-reference.txt'))refs++;if(/\/chat\/chat\/chat(?:-detail)?\.html$/.test(u.pathname))oldRefs++;if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});return r.continue();});
 await ctx.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__copiedStyleReference=text;}}});
  if(localStorage.getItem('__beauty_reference_seed'))return;localStorage.setItem('__beauty_reference_seed','1');
  localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'A',name:'同名角色'},{id:'B',name:'同名角色'},{id:'A',name:'重复ID'},{id:'X',name:'<img src=x onerror=alert(1)>'},{id:'all',name:'保留字不可冒充'},{id:'constructor',name:'保留字'},{name:'无ID'},{id:'',name:'空ID'}]));
  localStorage.setItem('beauty_presets',JSON.stringify([{target:'all',name:'微信清爽版',css:'.keep{color:gray}'},{target:'X',name:'原有',css:'.x{}'},{target:'old_role',name:'旧角色历史',css:'.old{}'}]));localStorage.setItem('beauty_active',JSON.stringify({all:'微信清爽版'}));
 });
 const p=await ctx.newPage();p.setDefaultTimeout(25000);
 await p.goto(server.origin+'/index.html');const tile=p.locator('[data-href="theme-studio/workbench.html"]');await tile.waitFor();await tile.tap();await p.waitForURL('**/theme-studio/workbench.html');await p.locator('[data-area="chat"]').tap();await p.locator('[data-workbench-panel="bubble"]').tap();await p.waitForURL('**/theme-studio/theme-studio.html?**');await p.getByText('高级气泡参数',{exact:true}).tap();await p.waitForURL('**/beauty/beauty.html?**');
 assert.equal(await p.locator('#btnLeft').isVisible(),false,'visual tab original layout remains');
 await p.locator('.btab[data-tab="css"]').tap();await p.locator('#tabCss:not(.hide)').waitFor();
 assert.equal(await p.locator('#btnLeft').isVisible(),true);assert.equal(await p.locator('#btnLeft').textContent(),'新建');
 await p.locator('#btnPreset').tap();await p.locator('#vbPresetOverlay.show').waitFor();
 await p.locator('#vbPresetOverlay').tap({position:{x:3,y:3}});await p.locator('#vbPresetOverlay:not(.show)').waitFor({state:'attached'});
 await p.locator('.btab[data-tab="visual"]').tap();assert.equal(await p.locator('#btnLeft').isVisible(),false);
 assert.equal(await p.locator('.btab[data-tab="theme"]').isVisible(),false,'retired theme view is not in the modern workbench');
 await p.goto(server.origin+'/beauty/beauty.html');await p.locator('.btab[data-tab="theme"]').tap();assert.equal(await p.locator('.header-actions').isVisible(),false,'explicit compatibility entry still exposes the frozen legacy archive');
 await p.goto(server.origin+'/beauty/beauty.html?workbench=1&panel=css');await p.locator('#tabCss:not(.hide)').waitFor();assert.equal(await p.locator('#btnLeft').isVisible(),true);
 await p.locator('#btnLeft').tap();assert.equal(await p.locator('#btnLeft').textContent(),'取消');
 await p.locator('#presetName').fill('未保存');await p.locator('#presetCss').fill('.msg-body{color:#222}');await p.locator('#btnLeft').tap();
 await p.locator('#btnRight').tap();assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('beauty_presets')).length),3,'cancel and list save never persist a hidden draft');
 assert.equal(refs,0,'no reference preload');assert.equal(await p.getByText('微信清爽版',{exact:true}).count(),1);assert.equal(await p.locator('#presetList img').count(),0);
 assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('beauty_active'))),{all:'微信清爽版'});
 await p.getByRole('button',{name:'复制原代码 CSS'}).tap();await p.waitForFunction(()=>window.__copiedStyleReference?.length>1000);
 const content=await p.evaluate(()=>window.__copiedStyleReference);assert.match(content,/chat\/v21\/home\.html/);assert.match(content,/chat\/v21\/r21\.html/);assert.match(content,/\.conversation/);assert.match(content,/#p-chat \.msg-body/);assert.match(content,/shared\/css\/chat-ui-grayscale\.css/);assert.doesNotMatch(content,/<meta[^>]+mao-account|<script\b|chat\/chat\/chat-detail\.html/);assert.equal(refs,1);assert.equal(oldRefs,0);
 await p.locator('#importFile').setInputFiles({name:'合成试验.css',mimeType:'text/css',buffer:Buffer.from('.msg-body { color:#333; }')});await p.locator('#editView.show').waitFor();
 const ids=await p.locator('#targetPills .pill').evaluateAll(es=>es.map(e=>e.dataset.target));assert.deepEqual(ids,['all','A','B','X']);assert.equal(await p.locator('#targetPills .pill').filter({hasText:'同名角色'}).count(),2);assert.equal(await p.locator('#targetPills img').count(),0);
 await p.locator('#targetPills [data-target="A"]').tap();await p.locator('#presetName').fill('A独立');await p.locator('#btnRight').tap();await p.waitForFunction(()=>JSON.parse(localStorage.getItem('beauty_presets')).some(z=>z.name==='A独立'&&z.target==='A'));
 await p.locator('#listView:not(.hide)').waitFor();await p.locator('#btnLeft').tap();await p.locator('#presetName').fill('B独立');await p.locator('#presetCss').fill('.msg-body{color:#555}');await p.locator('#targetPills [data-target="B"]').tap();await p.locator('#btnRight').tap();await p.waitForFunction(()=>JSON.parse(localStorage.getItem('beauty_presets')).some(z=>z.name==='B独立'&&z.target==='B'));
 await p.locator('#listView:not(.hide)').waitFor();await p.locator('#btnLeft').tap();await p.locator('#presetName').fill('失效角色');await p.locator('#presetCss').fill('.msg-body{}');await p.locator('#targetPills [data-target="X"]').tap();await p.evaluate(()=>{const roles=JSON.parse(localStorage.getItem('ai_custom_characters'));localStorage.setItem('ai_custom_characters',JSON.stringify(roles.filter(r=>r.id!=='X')));});await p.locator('#btnRight').tap();assert.equal(await p.locator('#editView.show').count(),1);assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('beauty_presets')).some(z=>z.name==='失效角色')),false);await p.locator('#btnLeft').tap();
 const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem('beauty_presets')));assert.equal(saved.length,5);assert.equal(saved.find(z=>z.name==='微信清爽版').css,'.keep{color:gray}');assert.ok(saved.some(z=>z.target==='old_role'));assert.equal(saved.find(z=>z.name==='A独立').target,'A');assert.equal(saved.find(z=>z.name==='B独立').target,'B');
 await p.reload();await p.locator('.btab[data-tab="css"]').tap();assert.equal(await p.getByText('A独立',{exact:true}).count(),1);assert.equal(await p.getByText('B独立',{exact:true}).count(),1);assert.equal(await p.getByText('微信清爽版',{exact:true}).count(),1);assert.equal(await p.locator('#presetList img').count(),0);assert.equal(refs,1);assert.equal(oldRefs,0);
 console.log('PASS desktop → deep CSS, static current reference only on click, same-name IDs isolated, old presets retained, stale target refused, reload persists',apple?'WebKit':'Chromium');await ctx.close();
}finally{await browser.close();await server.close();}
