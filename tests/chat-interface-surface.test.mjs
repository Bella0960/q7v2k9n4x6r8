import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../shared/js/chat-interface-skin.js',import.meta.url),'utf8');
function fixture(){let account='MAO-FOUNDER000001';const memory=new Map(),events=[];
 const g={__MAO_ACCOUNT_SCOPE__:{ready:true,accountId:account},localStorage:{getItem(k){return memory.get(account+'|'+k)??null;},setItem(k,v){memory.set(account+'|'+k,String(v));}},CustomEvent:class{constructor(type){this.type=type;}},dispatchEvent(e){events.push(e.type);}};
 g.window=g;vm.runInNewContext(source,g);
 return {g,api:g.MaoChatInterfaceSkin,memory,events,swap(id){account=id;g.__MAO_ACCOUNT_SCOPE__.accountId=id;}};
}
const plain=v=>JSON.parse(JSON.stringify(v));
test('older v1 configuration load is additive and no surface override is activated by default',()=>{
 const {g,api}=fixture();const legacy=api.defaults();delete legacy.surface;g.localStorage.setItem(api.KEY,JSON.stringify({v:1,entries:[{type:'global',id:'',enabled:true,values:legacy}]}));
 assert.deepEqual(plain(api.resolve('global','').surface),{});assert.deepEqual(plain(api.defaults().surface),{});assert.equal(api.read().entries[0].values.surface,undefined);
});
test('all surface slots use bounded exact values; arbitrary CSS, labels, url, script and prototype names rejected',()=>{
 const {api}=fixture();let c=api.defaults();c.surface={headBg:{color:'#aabbcc',opacity:48},statusSize:11,menuText:'#556677',listAvatarSide:'left',listNameWeight:'600'};
 assert.deepEqual(plain(api.clean(c).surface),{headBg:{color:'#AABBCC',opacity:48},statusSize:11,menuText:'#556677',listAvatarSide:'left',listNameWeight:'600'});
 const invalid=[{headBg:{color:'url(https://example.invalid)',opacity:100}},{headBg:{color:'#aabbcc',opacity:101}},{headBg:{color:'#aabbcc',opacity:-1}},{headBg:{color:'#aabbcc',opacity:25,extra:'x'}},{statusSize:0},{statusSize:'12'},{listAvatarSide:'hide'},{menuText:'transparent'},{menuText:'#000000;display:none'},{listNameWeight:'900'},{unknown:'1'},{constructor:'bad'},JSON.parse('{"__proto__":{"headBg":"bad"}}'),[]];
 for(const v of invalid){c.surface=v;assert.equal(api.clean(c),null,JSON.stringify(v));}
});
test('role and group inherit global detail only; explicit overrides stay isolated; disabled does not inherit',()=>{
 const {api,swap,g}=fixture();let c=api.defaults();c.surface={listAvatarSide:'left',inputSize:18,headBg:{color:'#ADBCCC',opacity:50}};
 assert.equal(api.save('global','',c),true);assert.equal(api.resolve('role','a').surface.listAvatarSide,undefined);assert.equal(api.resolve('role','a').surface.inputSize,18);assert.equal(api.resolve('group','g').surface.inputSize,18);assert.equal(api.save('role','a',c),false);
 let a=api.resolve('role','a');a.surface.inputSize=20;assert.equal(api.save('role','a',a),true);assert.equal(api.resolve('role','b').surface.inputSize,18);assert.equal(api.resolve('role','a').surface.inputSize,20);
 assert.equal(api.disable('role','a',a),true);assert.equal(api.resolve('role','a'),null);assert.equal(api.inherit('role','a'),true);assert.equal(api.resolve('role','a').surface.inputSize,18);
 swap('MAO-SECOND000001');assert.equal(api.resolve('global',''),null);g.__MAO_ACCOUNT_SCOPE__.ready=false;assert.equal(api.save('global','',c),false);
 swap('MAO-FOUNDER000001');g.__MAO_ACCOUNT_SCOPE__.ready=true;assert.equal(api.resolve('global','').surface.listAvatarSide,'left');
});
test('portable content excludes local image IDs and supports explicit null reset, legacy v1 partial import, strict validation and no writes',()=>{
 const {api,g}=fixture();const a=api.defaults(),b=api.defaults();a.surface={headBg:{color:'#123456',opacity:66},menuDivider:'#998877'};b.surface={inputSize:21};a.controls.back.image='as_'+'A'.repeat(32);
 const json=api.portable(a);assert.doesNotMatch(json,/as_[A-Z2-7]{32}|https?:|data:|MAO-/);assert.equal(JSON.parse(json).values.surface.inputSize,null);
 const next=api.decode(json,b);assert.deepEqual(plain(next.surface),plain(a.surface));assert.equal(g.localStorage.getItem(api.KEY),null);
 const partial=api.decode(JSON.stringify({format:'mao-chat-interface-v1',values:{surface:{headBg:null,dateSize:13},controls:{menu:{mode:'text',text:'更多'}}}}),next);
 assert.equal(partial.surface.headBg,undefined);assert.equal(partial.surface.menuDivider,'#998877');assert.equal(partial.controls.menu.text,'更多');assert.equal(partial.surface.dateSize,13);
 assert.equal(api.decode(JSON.stringify({format:'mao-chat-interface-v1',values:{surface:{inputColor:'red'}}}),a),null);assert.equal(api.decode(JSON.stringify({format:'mao-chat-interface-v1',values:{surface:{bad:null}}}),a),null);
});
test('theme package preflight exposes pure compare-and-swap plan, references and valid scope',()=>{
 const {api,g}=fixture();const c=api.defaults();c.surface={dateSize:12};c.controls.send.image='as_'+'B'.repeat(32);c.controls.send.mode='icon';
 const p=api.preparePackageRow('role','a',c);assert.equal(p.ok,true);assert.equal(p.value.key,api.KEY);assert.equal(p.value.raw,null);assert.equal(JSON.parse(p.value.next).entries[0].values.surface.dateSize,12);assert.equal(g.localStorage.getItem(api.KEY),null);
 assert.deepEqual(plain(api.packageAssets(c)),[{slot:'chat-interface.send',id:'as_'+'B'.repeat(32)}]);
 c.surface.listAvatarSide='left';assert.equal(api.preparePackageRow('role','a',c).ok,false);
});
test('one explicit palette action coordinates global surfaces without altering controls, dimensions or original defaults',()=>{
 const {api}=fixture();const c=api.defaults();c.preset='night';c.controls.back.text='A';c.surface.listAvatarSide='left';const p=api.palette(c,'global');
 assert.equal(p.surface.listRowBg.color,'#263748');assert.equal(p.surface.listNameColor,'#F2F4F6');assert.equal(p.surface.listAvatarSide,'left');assert.equal(p.surface.streamBg.opacity,30);assert.equal(p.controls.back.text,'A');assert.equal(c.surface.listRowBg,undefined);
 c.surface={inputSize:18};const role=api.palette(c,'role');assert.equal(role.surface.listRowBg,undefined);assert.equal(role.surface.menuText,'#F2F4F6');assert.equal(role.surface.inputSize,18);assert.equal(api.allowedScope(role,'role'),true);
 const original=api.defaults();original.surface={dateSize:10,headBg:{color:'#AABBCC',opacity:25}};const restore=api.palette(original,'global');assert.deepEqual(plain(restore.surface),{dateSize:10});
});
test('typed CSS covers all 42 non-asset surface fields and round trips independently of local icons',()=>{
 const {api,g}=fixture();let c=api.defaults();for(const [k,f] of Object.entries(api.fields))if(f[1]!=='asset')c.surface[k]=f[1]==='paint'?{color:'#A1B2C3',opacity:37}:f[1]==='choice'?f[4][0]:f[3];
 assert.equal(Object.keys(c.surface).length,42);const base=api.defaults();base.controls.send.image='as_'+'B'.repeat(32);base.controls.send.mode='icon';const css=api.portableCSS(c,'global'),r=api.decodeCSS(css,base,'global');
 assert.deepEqual(plain(r.surface),plain(c.surface));assert.equal(r.controls.send.image,base.controls.send.image);assert.equal(g.localStorage.getItem(api.KEY),null);
 const partial=api.decodeCSS('.mao-chat-interface { --mao-ui-surface-head-bg: initial; --mao-ui-surface-date-size: 13px; }',r,'global');assert.equal(partial.surface.headBg,undefined);assert.equal(partial.surface.dateSize,13);assert.equal(partial.surface.listAvatarSide,r.surface.listAvatarSide);
});
test('CSS rejects unknown selectors, executable declarations, duplicates, unsafe values and list fields in role scopes atomically',()=>{
 const {api}=fixture(),c=api.defaults();
 for(const css of ['@import "x"; .mao-chat-interface {}','.mao-chat-interface { color:red; }','.mao-chat-interface { --mao-ui-surface-head-bg: url(x); }','.mao-chat-interface { --mao-ui-surface-date-size: 99px; }','.mao-chat-interface { --mao-ui-surface-date-size: 10px; --mao-ui-surface-date-size: 11px; }','.mao-chat-interface { --mao-ui-surface-head-bg: rgba(999,0,0,1); }','.mao-chat-interface { --mao-ui-surface-head-bg: rgba(1,2,3,0.333); }','.mao-chat-interface { --mao-ui-surface-head-bg: #FF0000!important; }','.mao-chat-interface { --mao-ui-surface-list-avatar-side: unreasonable; }','.mao-chat-interface { --mao-ui-surface-head-bg: #FFFFFF; } body {display:none;}'])assert.equal(api.decodeCSS(css,c,'global'),null,css);
 assert.equal(api.decodeCSS('.mao-chat-interface { --mao-ui-surface-list-avatar-side: left; }',c,'role'),null);
 const roleCSS=api.portableCSS(c,'role');assert.doesNotMatch(roleCSS,/--mao-ui-surface-list-/);assert.ok(api.decodeCSS(roleCSS,c,'role'));assert.deepEqual(plain(c.surface),{});
});

test('local artwork slots are typed, independently portable through packages and excluded from text code',()=>{const {api}=fixture(),c=api.defaults(),id='as_'+'B'.repeat(32);c.surface={headArt:id,composerArt:id,inputArt:id,headArtFit:'contain',composerArtOpacity:70};assert.ok(api.clean(c));assert.deepEqual(plain(api.packageAssets(c)).map(x=>x.slot),['chat-interface.headArt','chat-interface.composerArt','chat-interface.inputArt']);assert.doesNotMatch(api.portable(c),new RegExp(id));assert.doesNotMatch(api.portableCSS(c,'global'),/--mao-ui-surface-head-art:/);assert.equal(api.decodeCSS('.mao-chat-interface { --mao-ui-surface-head-art: url(x); }',c,'global'),null);assert.equal(api.decodeCSS('.mao-chat-interface { --mao-ui-surface-composer-art-opacity: 101%; }',c,'global'),null);assert.equal(api.decodeCSS(api.portableCSS(c,'global'),c,'global').surface.composerArtOpacity,70);assert.equal(api.clean({...c,surface:{headArt:'https://x.invalid'}}),null);});
