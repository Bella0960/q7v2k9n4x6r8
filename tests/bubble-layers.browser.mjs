import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
const apple=process.env.ENGINE==='webkit',source=process.env.BUBBLE_SOURCE_ROOT;
const server=await startPwaBuiltServer(source?{root:source}:undefined);
const browser=await (apple?webkit.launch({executablePath:process.env.WEBKIT_PATH}):chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
const samples=JSON.parse(readFileSync(new URL('./fixtures/bubble-layer-fixtures.json',import.meta.url),'utf8'));
const A='MAO-AAAAAAAAAAAA',B='MAO-BBBBBBBBBBBB',id='layer-role',other='other-role';
const seed={ai_custom_characters:JSON.stringify([{id,name:'装饰测试',persona:'测试'},{id:other,name:'另一角色',persona:'测试'}])};
const hist=Array.from({length:800},(_,i)=>{const mine=i%2===0,voice=i%8===4||i%8===5;
 return {mid:'layer'+i,role:mine?'user':'assistant',senderId:mine?'me':id,type:voice?'voice':'text',text:voice?'4':i%4<2?'来啦！':'再试一条长句，观察贴纸和边框是否保持固定的尺寸。',duration:4,transcript:voice?'语音示例记录':'',time:1700000000000+i};});
seed['chat_history_'+id]=JSON.stringify(hist);seed['chat_history_'+other]=JSON.stringify(hist.slice(-8));seed['v21_chat_settings_'+id]=JSON.stringify({chatAvatar:false,textSnow:false});
const values={};for(const side of ['myBubble','partnerBubble'])Object.assign(values,{[side+'Bg']:side==='myBubble'?'#F3D8E4':'#FAE8EF',[side+'Color']:'#5C4D56',[side+'Opacity']:80,[side+'RadiusTL']:22,[side+'RadiusTR']:22,[side+'RadiusBR']:22,[side+'RadiusBL']:22});
seed.beauty_v21_bubble_optin_v1=JSON.stringify({v:1,entries:[{type:'role',id,values,extras:{myBubblePadding:10,partnerBubblePadding:10,myBubbleBorderColor:'#FFFFFF',partnerBubbleBorderColor:'#FFFFFF',myBubbleBorderWidth:1,partnerBubbleBorderWidth:1,myBubbleFontSize:14,partnerBubbleFontSize:14}}]});
seed.maomao_theme_message_cards_v1=JSON.stringify({v:1,entries:[{kind:'voice',type:'role',id,enabled:true,values:{background:'#F3D8E4',opacity:80,color:'#5C4D56',radius:22,borderColor:'#FFFFFF',borderWidth:1,padding:10,fontSize:12}}]});

try{
 const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'no-preference'});
 await ctx.addInitScript(()=>{const create=URL.createObjectURL,release=URL.revokeObjectURL;window.__layerURLs=new Set();URL.createObjectURL=function(b){const u=create.call(URL,b);if(/^image\//.test(b.type))window.__layerURLs.add(u);return u;};URL.revokeObjectURL=function(u){window.__layerURLs.delete(u);return release.call(URL,u);};});
 async function acct(account){const p=await ctx.newPage();p.setDefaultTimeout(25000);await p.route('**/*',async r=>{const u=new URL(r.request().url());if(['blob:','data:'].includes(u.protocol))return r.continue();if(u.origin!==server.origin)return r.abort();if(u.pathname==='/api/accounts/me')return r.fulfill({json:{ok:true,account:{id:account,role:'user',status:'active'}}});if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:false}});if(!u.pathname.endsWith('.html'))return r.continue();const res=await r.fetch({maxRetries:2}),h=await res.text(),tags='<meta name="mao-account-id" content="'+account+'"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script><script>(function(){var seed='+JSON.stringify(seed)+';for(var k in seed)if(localStorage.getItem(k)===null)localStorage.setItem(k,seed[k]);})();</script>';return r.fulfill({response:res,body:h.replace(/<head\b[^>]*>/i,x=>x+tags)});});return p;}
 const p=await acct(A),q=await acct(B);await p.bringToFront();
 p.on('pageerror',e=>console.error('local-pageerror',e.message));
 const editor=server.origin+'/theme-studio/message-cards.html?workbench=1&from=workspace&kind=myAvatarFrame';
 await p.goto(editor);await p.waitForFunction(()=>window.MaoMessageCardStyle?.layerSlots?.length===12&&window.__MAO_ACCOUNT_SCOPE__?.ready);
 await p.locator('.card-layer-choice summary').tap();await p.locator('#cardScope').selectOption('role:'+id);
 await p.locator('#cardBasicSection summary').tap();
 async function set(kind,format,values){
  await p.locator('#cardLayerKind').selectOption(kind);await p.evaluate(()=>{document.getElementById('cardStatus').textContent='';document.getElementById('cardCodeStatus').textContent='';});
  const picker=p.waitForEvent('filechooser');await p.locator('#card-upload-image').tap();
  await(await picker).setFiles({name:'local.'+format,mimeType:'image/'+format,buffer:Buffer.from(samples[kind.endsWith('Slice')?'slicePng':'sticker'+format[0].toUpperCase()+format.slice(1)],'base64')});
  await p.waitForFunction(()=>document.getElementById('cardStatus').textContent.includes('图片已进入草稿'));
  if(!await p.locator('#cardExchange').evaluate(e=>e.open))await p.locator('#cardExchange summary').tap();
  await p.locator('#cardCodeRead').tap();await p.waitForFunction(()=>{try{return !!JSON.parse(document.getElementById('cardCode').value).values;}catch{return false;}});const code=JSON.parse(await p.locator('#cardCode').inputValue());assert.ok(!code.values.image);Object.assign(code.values,values);
  if(kind==='myBubbleSticker1'){await p.locator('#cardCodeReadCSS').tap();const css='[data-mao-layer-kind="myBubbleSticker1"] { --mao-sticker-size:30px; --mao-sticker-anchor:top-left; --mao-sticker-x:-4px; --mao-sticker-y:2px; }';await p.locator('#cardCode').fill(css);}else await p.locator('#cardCode').fill(JSON.stringify(code));await p.waitForFunction(()=>document.getElementById('cardCodeStatus').textContent.includes('已载入'));
  await p.locator('#mao-card-preview').scrollIntoViewIfNeeded();
  await p.waitForFunction(k=>document.querySelectorAll('#cardSample [data-mao-layer-kind="'+k+'"]').length===2,kind);
  const dims=await p.locator('#cardSample [data-mao-layer-kind="'+kind+'"]').evaluateAll(es=>es.map(e=>({w:e.getBoundingClientRect().width,pe:getComputedStyle(e).pointerEvents,edge:getComputedStyle(e).borderImageWidth})));
  assert.ok(dims.every(x=>x.pe==='none'));
  if(values.sizePx)assert.ok(dims.every(x=>Math.abs(x.w-values.sizePx)<1));
  if(values.baseMode==='fitted'){assert.equal(await p.locator('#cardSample [data-mao-fitted-fill]').count(),2);assert.ok(await p.locator('#cardSample .mao-slice-frame').evaluateAll(es=>es.every(e=>getComputedStyle(e).backgroundColor!=='rgba(0, 0, 0, 0)'&&!!e.querySelector('.mao-slice-art'))));}
  assert.equal(await p.evaluate(k=>MaoMessageCardStyle.entry(k,'role','layer-role'),kind),null);
  await p.locator('#cardApply').tap();await p.waitForFunction(k=>!!MaoMessageCardStyle.entry(k,'role','layer-role')?.enabled,kind);
  if(await p.locator('#cardExchange').evaluate(e=>e.open))await p.locator('#cardExchange summary').tap();
  console.log('saved through editor',kind,format);
  return await p.evaluate(k=>MaoMessageCardStyle.entry(k,'role','layer-role').values.image,kind);
 }
 const ids=[];
 ids.push(await set('myBubbleSticker1','png',{sizePx:30,anchor:'top-left',offsetX:-4,offsetY:2}));
 await p.locator('#cardExchange summary').tap();const dl=p.waitForEvent('download');await p.locator('#cardCodeExportCSS').tap();const downloaded=await dl;assert.match(downloaded.suggestedFilename(),/\.css$/);const css=readFileSync(await downloaded.path(),'utf8');assert.match(css,/--mao-sticker-size: 30px/);
 const importer=p.waitForEvent('filechooser');await p.locator('#cardCodeImport').tap();await(await importer).setFiles({name:'layout.css',mimeType:'text/css',buffer:Buffer.from(css)});await p.waitForFunction(()=>document.getElementById('cardCodeStatus').textContent.includes('已载入'));await p.locator('#cardExchange summary').tap();

 ids.push(await set('myBubbleSticker2','gif',{sizePx:26,anchor:'bottom-right'}));
 const fitted={edgePx:12,slicePct:25,outsidePx:3,baseMode:'fitted',baseColor:'#F3D8E4',baseOpacity:80,baseRadius:12,fillMode:'outline'};
 ids.push(await set('myBubbleSlice','png',fitted));
 ids.push(await set('partnerBubbleSticker1','webp',{sizePx:32,anchor:'bottom-right'}));
 ids.push(await set('partnerBubbleSlice','png',{...fitted,baseColor:'#FAE8EF'}));
 ids.push(await set('partnerVoiceSticker1','png',{sizePx:24,anchor:'top-right'}));
 ids.push(await set('myVoiceSlice','png',{...fitted,outsidePx:2,imageOpacity:35}));
 ids.push(await set('partnerVoiceSlice','png',{...fitted,outsidePx:2,baseColor:'#FAE8EF'}));
 // Verify animated image is not accepted as a nine-slice.
 const prior=await p.evaluate(()=>MaoMessageCardStyle.entry('partnerVoiceSlice','role','layer-role').values.image);let pick=p.waitForEvent('filechooser');await p.locator('#card-upload-image').tap();await(await pick).setFiles({name:'animated.gif',mimeType:'image/gif',buffer:Buffer.from(samples.stickerGif,'base64')});await p.waitForFunction(()=>document.getElementById('cardStatus').textContent.includes('九宫格需要静态'));
 assert.equal(await p.evaluate(()=>MaoMessageCardStyle.entry('partnerVoiceSlice','role','layer-role').values.image),prior);
 await p.locator('#cardLayerKind').selectOption('myBubbleSticker2');await p.locator('#mao-card-preview').scrollIntoViewIfNeeded();
 await p.waitForFunction(()=>document.querySelectorAll('#cardSample [data-mao-layer-kind]').length===6);
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'-editor.png'});
 for(const w of [360,375,390,393,412,430,600,768]){await p.setViewportSize({width:w,height:844});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
 await p.setViewportSize({width:390,height:844});
 async function enter(page,role=id){await page.goto(server.origin+'/chat/v21/r21.html?chat='+role+'&type=role&name='+encodeURIComponent(role));await page.waitForFunction(role=>window.MaoV21Chat?.current()?.id===role&&document.querySelector('#chatStream .msg-body[data-mao-text-bubble]'),role);}
 await enter(p);
 await p.waitForFunction(()=>{const groups=[...document.querySelectorAll('#chatStream .msg.me>.msg-body[data-mao-text-bubble]')];return groups.filter(e=>e.querySelectorAll('[data-mao-layer-kind]').length===3).length>=2&&document.querySelector('#chatStream [data-mao-layer-kind="partnerVoiceSticker1"]');});
 await p.waitForFunction(()=>['myBubbleSlice','partnerBubbleSlice','myVoiceSlice','partnerVoiceSlice'].every(k=>document.querySelector('#chatStream [data-mao-layer-kind="'+k+'"]')));
 const fittedRows=await p.evaluate(()=>[...document.querySelectorAll('#chatStream .mao-slice-frame[data-slice-base="fitted"]')].map(n=>{const host=n.parentElement,art=n.querySelector('.mao-slice-art'),s=getComputedStyle(n),h=getComputedStyle(host),a=getComputedStyle(art);return{kind:n.dataset.maoLayerKind,textAlign:h.textAlign,hostColor:h.backgroundColor,hostBorder:h.borderTopColor,mode:host.dataset.maoFittedFill,base:s.backgroundColor,radius:s.borderRadius,baseAlpha:s.opacity,artAlpha:a.opacity,baseWidth:n.getBoundingClientRect().width,hostWidth:host.getBoundingClientRect().width,artWidth:art.getBoundingClientRect().width};}));
 console.log('actual fitted backing geometry',JSON.stringify(fittedRows));
 assert.ok(fittedRows.length>=4&&fittedRows.every(x=>x.mode==='1'&&x.hostColor==='rgba(0, 0, 0, 0)'&&x.hostBorder==='rgba(0, 0, 0, 0)'&&x.baseAlpha==='1'&&x.radius==='12px'&&Math.abs(x.baseWidth-x.artWidth)<1&&x.baseWidth>=x.hostWidth));
 assert.ok(fittedRows.filter(x=>x.kind.startsWith('my')).every(x=>x.base==='rgba(243, 216, 228, 0.8)'));
 assert.ok(fittedRows.filter(x=>x.kind.startsWith('partner')).every(x=>x.base==='rgba(250, 232, 239, 0.8)'));
 assert.ok(fittedRows.some(x=>x.kind==='myVoiceSlice'&&x.artAlpha==='0.35'));
 assert.ok(fittedRows.filter(x=>x.kind.endsWith('BubbleSlice')).every(x=>x.textAlign==='left'));
 const before=await p.evaluate(()=>localStorage.getItem('chat_history_layer-role'));
 const rendered=await p.evaluate(()=>[...document.querySelectorAll('#chatStream .msg.me>.msg-body[data-mao-text-bubble]')].filter(e=>e.querySelectorAll('[data-mao-layer-kind]').length===3).map(e=>({w:e.getBoundingClientRect().width,layers:[...e.querySelectorAll('[data-mao-layer-kind]')].map(n=>({kind:n.dataset.maoLayerKind,w:n.getBoundingClientRect().width,pe:getComputedStyle(n).pointerEvents,border:getComputedStyle(n.querySelector('.mao-slice-art')||n).borderImageWidth,source:n.tagName==='IMG'?n.src:getComputedStyle(n.querySelector('.mao-slice-art')||n).borderImageSource}))})));
 console.log('actual rendered geometry',JSON.stringify(rendered));assert.ok(new Set(rendered.map(x=>Math.round(x.w))).size>1,'short and long bubble widths differ');
 assert.ok(rendered.flatMap(x=>x.layers).every(x=>x.pe==='none'&&x.source.includes('blob:')));
 for(const x of rendered.flatMap(x=>x.layers)){if(x.kind==='myBubbleSticker1')assert.ok(Math.abs(x.w-30)<1);if(x.kind==='myBubbleSticker2')assert.ok(Math.abs(x.w-26)<1);if(x.kind==='myBubbleSlice')assert.equal(x.border,'12px');}
 const voice=p.locator('#chatStream [data-mao-layer-kind="partnerVoiceSticker1"]').first().locator('xpath=..');
 const was=await voice.getAttribute('aria-expanded');await voice.tap();assert.notEqual(await voice.getAttribute('aria-expanded'),was);
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'-chat.png'});
 const bound=()=>p.locator('#chatStream .mao-chat-decoration').count();
 assert.ok(await bound()<=48);
 for(let i=0;i<12;i++){await p.evaluate(i=>{const s=document.getElementById('chatStream');s.scrollTop=i%2?0:s.scrollHeight;},i);await p.waitForFunction(()=>document.querySelectorAll('#chatStream .mao-chat-decoration').length<=48);}
 await p.evaluate(()=>{const s=document.getElementById('chatStream');s.scrollTop=s.scrollHeight;});
 await p.waitForFunction(()=>document.querySelector('#chatStream [data-mao-layer-kind]'));
 await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});
 await p.waitForFunction(()=>!document.querySelector('#chatStream [data-mao-layer-kind]')&&window.__layerURLs.size===0);
 await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
 await p.waitForFunction(()=>document.querySelector('#chatStream [data-mao-layer-kind]'));
 await p.emulateMedia({reducedMotion:'reduce'});await p.waitForFunction(()=>!document.querySelector('#chatStream [data-mao-layer-kind="myBubbleSticker2"],#chatStream [data-mao-layer-kind="partnerBubbleSticker1"]')&&document.querySelector('#chatStream [data-mao-layer-kind="myBubbleSticker1"]'));
 const after=await p.evaluate(()=>localStorage.getItem('chat_history_layer-role'));
 assert.deepEqual(JSON.parse(after).map(x=>[x.mid,x.text,x.type]),JSON.parse(before).map(x=>[x.mid,x.text,x.type]),'no altered message bodies');
 await enter(p,other);assert.equal(await bound(),0);await enter(q);assert.equal(await q.locator('#chatStream .mao-chat-decoration').count(),0);
 // Existing real work packaging preserves the exact asset bytes under a new account.
 async function works(page){await page.goto(server.origin+'/theme-studio/works.html');await page.waitForFunction(()=>window.MaoThemePackage&&window.PhoneStorage?.MediaRepository);}
 await p.bringToFront();await works(p);const encoded=await p.evaluate(async()=>{const r=await MaoThemePackage.save('装饰图层','role','layer-role',['cards']);if(!r.ok)throw Error(r.error);const f=await MaoThemePackage.exportFile(r.value.id);if(!f.ok)throw Error(f.error);return f.value.blob.text();});
 const pack=JSON.parse(encoded);assert.equal(Object.keys(pack.manifest.parts.cards).length,9);assert.equal(new Set(ids).size,pack.assets.length);
 p.on('dialog',d=>d.accept());await p.addScriptTag({url:server.origin+'/settings/js/backup-modules.js'});await p.addScriptTag({url:server.origin+'/settings/js/backup.js'});
 await p.evaluate(()=>{const toast=document.createElement('div');toast.id='toastBox';document.body.append(toast);const create=URL.createObjectURL;URL.createObjectURL=function(blob){if(blob.type==='application/json')window.__exportBackup=blob.text();return create.call(URL,blob);};const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download)return;return click.call(this);};});
 await p.evaluate(()=>MAOMAOBackupEngine.exportScope('themes'));const backup=await p.evaluate(async()=>JSON.parse(await window.__exportBackup));assert.equal(backup.__backup.complete,true);
 for(const image of pack.assets){const saved=backup.indexedDB['maomao-assets'].blobs.find(x=>x.assetId===image.id);assert.equal(saved.blobStorage,'bytes-v1');assert.equal(saved.blob,image.base64);}
 await p.evaluate(obj=>MAOMAOBackupEngine.importFile(new File([JSON.stringify(obj)],'layers-backup.json',{type:'application/json'}),'themes'),backup);
 await p.waitForFunction(()=>document.getElementById('toastBox')?.textContent.includes('导入成功'),null,{timeout:45000});
 const restored=await p.evaluate(async ids=>{const repo=new PhoneStorage.MediaRepository(),out={};for(const id of ids){const r=await repo.getAsset(id);out[id]=Array.from(new Uint8Array(await r.value.blob.arrayBuffer()));}return out;},pack.assets.map(x=>x.id));
 for(const image of pack.assets)assert.deepEqual(restored[image.id],Array.from(Buffer.from(image.base64,'base64')));
 console.log('backup preserves exact local PNG/GIF/WebP bytes for layers');

 await q.bringToFront();await works(q);const imported=await q.evaluate(async s=>{const r=await MaoThemePackage.importFile(new File([s],'layers.json',{type:'application/json'}));if(!r.ok)throw Error(r.error);if(MaoMessageCardStyle.entry('myBubbleSticker1','role','layer-role'))throw Error('auto-applied');return MaoThemePackage.apply(r.value.id,'role','layer-role',['cards']);},encoded);assert.equal(imported.ok,true,imported.error);
 await q.emulateMedia({reducedMotion:'no-preference'});await enter(q);await q.waitForFunction(()=>document.querySelector('#chatStream [data-mao-layer-kind="myBubbleSticker1"]'));
 console.log('PASS local layer editor, real V21 geometry, voice click, visibility, 800-message bound, reduced motion, account isolation and portable assets',apple?'WebKit':'Chromium',source?'source preview':'built origin');
 await ctx.close();
}finally{await browser.close();await server.close();}
