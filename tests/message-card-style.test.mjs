import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../shared/js/message-card-style.js',import.meta.url),'utf8');
function boot(){const byAccount=new Map();let account='MAO-A';const g={__MAO_ACCOUNT_SCOPE__:{ready:true,accountId:account},localStorage:{getItem(k){return byAccount.get(account+'|'+k)??null},setItem(k,v){byAccount.set(account+'|'+k,String(v))}},dispatchEvent(){},CustomEvent:class{},window:null};g.window=g;vm.runInNewContext(code,g);return{api:g.MaoMessageCardStyle,g,change(a){account=a;g.__MAO_ACCOUNT_SCOPE__.accountId=a;}};}
test('typed components only accept bounded safe CSS values; legacy draft stays inactive',()=>{let{api,g}=boot();assert.equal(Object.keys(api.types).length,35);assert.equal(api.clean('redpacket',{background:'url(example)'}),null);assert.equal(api.clean('redpacket',{image:'https://example.invalid/file'}),null);assert.equal(api.clean('redpacket',{image:'as_'+'A'.repeat(32)}).image,'as_'+'A'.repeat(32));assert.equal(api.clean('voice',{width:10000}),null);assert.equal(api.clean('voice',{fontSize:'20'}),null);assert.equal(api.clean('voice',{bogus:'#fff'}),null);g.localStorage.setItem('beauty_chat_global_v1',JSON.stringify({vars:{redPacketBg:'#123456',redPacketShowStatus:false,redPacketAmountTemplate:'wrong'}}));const d=api.legacy('redpacket','global','');assert.equal(d.background,'#123456');assert.equal(api.resolve('redpacket','global',''),null);assert.equal(d.redPacketShowStatus,undefined);});
test('explicit enable, disable and inheritance remain per kind, scope, and account',()=>{let{api,change,g}=boot();assert.equal(api.save('redpacket','global','',{background:'#123456'},true),true);assert.equal(api.save('voice','role','r',{width:130},true),true);assert.equal(api.resolve('redpacket','role','r').background,'#123456');assert.equal(api.resolve('voice','group','r'),null);assert.equal(api.save('redpacket','role','r',{background:'#FFFFFF'},false),true);assert.equal(api.resolve('redpacket','role','r'),null);assert.equal(api.resolve('redpacket','group','r').background,'#123456');assert.equal(api.inherit('redpacket','role','r'),true);assert.equal(api.resolve('redpacket','role','r').background,'#123456');change('MAO-B');assert.equal(api.resolve('redpacket','role','r'),null);g.__MAO_ACCOUNT_SCOPE__.ready=false;assert.equal(api.save('redpacket','global','',{},true),false);});
test('render writes only owned static vars and clears all on stop, status colors retain contrast',()=>{let{api}=boot();let vars=new Map(),attrs=new Map(),root={style:{setProperty(k,v){vars.set(k,v)},removeProperty(k){vars.delete(k)}},setAttribute(k,v){attrs.set(k,v)},removeAttribute(k){attrs.delete(k)}};assert.equal(api.save('redpacket','global','',{background:'#FFFFFF',statusColor:'#FFFFFF',amountColor:'#FFFFFF'},true),true);api.paint(root,{type:'role',id:'r'});assert.equal(attrs.get('data-mao-card-custom'),'redpacket');assert.equal(vars.get('--mao-card-redpacket-status-color'),'#111111');assert.equal(vars.get('--mao-card-redpacket-amount-color'),'#111111');assert.equal(api.save('redpacket','global','',{},false),true);api.paint(root,{type:'role',id:'r'});assert.equal(vars.size,0);assert.equal(attrs.size,0);});

test('decoration assets are bounded, preserve format and are opt-in per side/scope',()=>{
 const {api}=boot(),samples=JSON.parse(readFileSync(new URL('./fixtures/animated-beauty-fixtures.json',import.meta.url),'utf8'));
 for(const kind of ['png','gif','webp']){
   const b=Buffer.from(samples[kind],'base64'),info=api.decorationInfo(b,'image/'+kind);
   assert.ok(info,kind);assert.equal(info.width,144);assert.equal(info.height,144);assert.equal(info.animated,kind!=='png');assert.equal(info.alpha,true);
   assert.equal(api.decorationInfo(b.subarray(0,b.length-2),'image/'+kind),null);
   assert.equal(api.decorationInfo(b,'image/jpeg'),null);
 }
 const id='as_'+'A'.repeat(32);assert.equal(api.resolve('myAvatarFrame','role','r'),null);
 assert.equal(api.save('myAvatarFrame','global','',{image:id,imageScale:140,frameWidth:2},true),true);
 assert.equal(api.resolve('myAvatarFrame','role','r').image,id);
 assert.equal(api.resolve('partnerAvatarFrame','role','r'),null);
 assert.equal(api.save('myAvatarFrame','role','r',{image:id},false),true);assert.equal(api.resolve('myAvatarFrame','role','r'),null);
 assert.equal(api.resolve('myAvatarFrame','role','s').image,id);
 assert.equal(api.clean('myBubbleMotion',{imageScale:200}),null);assert.equal(api.clean('myAvatarFrame',{image:'https://example.invalid/a.gif'}),null);
});

// The larger static input exception must never weaken animation guards.
test('avatar static source exception keeps animated frame dimensions and byte limits strict',()=>{
 const {api}=boot(),samples=JSON.parse(readFileSync(new URL('./fixtures/animated-beauty-fixtures.json',import.meta.url),'utf8'));
 const webp=Buffer.from(samples.webp,'base64'),h=webp.indexOf('VP8X');assert.ok(h>=12);assert.ok(api.decorationInfo(webp,'image/webp',{staticSource:true}));const wide=Buffer.from(webp);wide[h+12]=255;wide[h+13]=3;wide[h+14]=0;assert.equal(api.decorationInfo(wide,'image/webp',{staticSource:true}),null);
 const gif=Buffer.from(samples.gif,'base64');const wideGif=Buffer.from(gif);wideGif[6]=0;wideGif[7]=4;assert.equal(api.decorationInfo(wideGif,'image/gif',{staticSource:true}),null);
 const clean=api.clean('myAvatarFrame',{imageScale:120,avatarScale:132,avatarShape:'circle',holeMode:'square',holeSize:75});assert.equal(clean.avatarScale,132);assert.equal(api.clean('myAvatarFrame',{holeMode:'url(evil)'}),null);assert.equal(api.clean('myAvatarFrame',{avatarScale:300}),null);const vars=api.variables('myAvatarFrame',clean);assert.equal(vars['--mao-card-myAvatarFrame-avatar-scale'],'1.32');assert.equal(vars['--mao-card-myAvatarFrame-hole-edge'],'12.5%');assert.equal(vars['--mao-card-myAvatarFrame-hole-half'],'37.5%');
});

test('independent text/voice layers are validated, scope isolated, portable, and preserve previous records',()=>{
 const{api,change}=boot(),id='as_'+'A'.repeat(32);
 assert.equal(api.layerSlots.length,12);
 assert.deepEqual(Array.from(api.relatedLayers('myBubbleSticker1')),['myBubbleSticker1','myBubbleSticker2','myBubbleSlice']);
 assert.equal(api.types.myVoiceSticker1.selector,'.msg.me > .voice-note');
 assert.equal(api.types.partnerBubbleSticker1.selector,'.msg.them > .msg-body[data-mao-text-bubble]');
 assert.equal(api.clean('myBubbleSticker1',{image:'https://x.invalid/asset'}),null);
 for(const bad of [{sizePx:1000},{offsetX:-29},{anchor:'url(x)'},{sizePx:'36'},{imageOpacity:-1},{imageScale:100}])
  assert.equal(api.clean('myBubbleSticker1',bad),null);
 for(const bad of [{edgePx:0},{slicePct:100},{outsidePx:17},{fillMode:'javascript:x'}])
  assert.equal(api.clean('myBubbleSlice',bad),null);
 assert.equal(api.save('myBubbleMotion','global','',{image:id,imageOpacity:25},true),true);
 assert.equal(api.save('myBubbleSticker1','global','',{image:id,sizePx:28,anchor:'bottom-left',offsetX:-4},true),true);
 assert.equal(api.save('myBubbleSticker2','role','r',{image:id,sizePx:36,anchor:'top-center'},true),true);
 assert.equal(api.save('myVoiceSticker1','group','r',{image:id,offsetY:12},true),true);
 assert.equal(api.save('myBubbleSlice','role','r',{image:id,edgePx:16,fillMode:'outline'},true),true);
 assert.equal(api.resolve('myBubbleMotion','role','r').imageOpacity,25);
 assert.equal(api.resolve('myBubbleSticker1','role','r').sizePx,28);
 assert.equal(api.resolve('myBubbleSticker2','role','r').sizePx,36);
 assert.equal(api.resolve('myBubbleSticker2','group','r'),null);
 assert.equal(api.resolve('myVoiceSticker1','role','r'),null);
 assert.equal(api.resolve('myVoiceSticker1','group','r').offsetY,12);
 assert.equal(api.save('myBubbleSticker1','role','r',{},false),true);
 assert.equal(api.resolve('myBubbleSticker1','role','r'),null);
 assert.equal(api.resolve('myBubbleSticker1','role','s').anchor,'bottom-left');
 assert.equal(api.resolve('myBubbleSlice','role','r').edgePx,16);
 assert.equal(api.inherit('myBubbleSticker1','role','r'),true);
 assert.equal(api.resolve('myBubbleSticker1','role','r').sizePx,28);
 change('MAO-B');assert.equal(api.resolve('myBubbleSticker1','role','r'),null);
});

test('complete fitted backing is opt-in and strictly bounded independently of image fill and opacity',()=>{
 const{api}=boot();const old=api.clean('myBubbleSlice',{edgePx:12,fillMode:'fill'});assert.equal(old.baseMode,'original');assert.equal(old.fillMode,'fill');
 const v=api.clean('myVoiceSlice',{baseMode:'fitted',baseColor:'#f3d8e4',baseOpacity:80,baseRadius:12,imageOpacity:35,fillMode:'outline'});
 assert.equal(v.baseColor,'#F3D8E4');assert.equal(v.baseOpacity,80);assert.equal(v.imageOpacity,35);assert.equal(v.fillMode,'outline');
 for(const bad of [{baseMode:'url(evil)'},{baseColor:'transparent'},{baseColor:'#ffffff00'},{baseOpacity:110},{baseRadius:37},{baseRadius:'14'}])assert.equal(api.clean('myBubbleSlice',bad),null);
 assert.equal(api.clean('myBubbleSticker1',{baseMode:'fitted'}),null);
});
