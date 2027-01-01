import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('R91 runtime parses and loads through the existing chat beauty layer', () => {
  const runtime = read('shared/js/r91-chat-ui.js');
  assert.doesNotThrow(() => new Function(runtime));
  const loader = read('shared/js/chat-beauty.js');
  assert.match(loader, /r91-chat-ui\.js\?v=20261206delivery037b/);
  assert.match(runtime, /r91-chat-ui\.css\?v=20261206delivery037/);
  assert.doesNotMatch(runtime, /initHomeFeatureSlots|initContactGroups|r91-photo-shortcut/);
  assert.doesNotMatch(runtime, /videoButton\.remove\(\)/);
});

test('chat camera actions stay functional and use the approved Mao Soft icons', () => {
  const runtime = read('shared/js/r91-chat-ui.js');
  const detail = read('chat/chat/chat-detail.html');
  const css = read('shared/css/r91-chat-ui.css');
  assert.match(detail, /id="btn-header-video"/);
  assert.match(detail, /data-feat="img"/);
  assert.match(runtime, /star-white\.svg/);
  assert.match(runtime, /flower-white\.svg/);
  assert.match(runtime, /videoButton\.replaceChildren\(videoIcon\)/);
  assert.match(runtime, /imageAction\.replaceChildren\(photoIcon\)/);
  assert.match(css, /\.nav-circle-btn \.r91-header-icon/);
  assert.match(css, /\.r91-photo-icon/);
});

test('empty covers are clear grey upload targets and uploaded photos are never blurred', () => {
  const runtime = read('shared/js/r91-chat-ui.js');
  const css = read('shared/css/r91-chat-ui.css');
  const chatHome = read('chat/chat/chat.html');
  const profile = read('profile/profile.html');
  const moments = read('shared/js/chat-v21-p0.js');
  const myMoments = read('chat/moments/my-moments.html');
  assert.match(runtime, /r91-empty-cover/);
  assert.match(css, /\.main-stage\.r91-empty-cover/);
  assert.match(css, /\.cover-gradient-banner:after\{display:none!important\}/);
  assert.match(css, /filter:none!important/);
  assert.doesNotMatch(css, /blur\(/i);
  assert.match(chatHome, /getElementById\('coverClickArea'\)\.addEventListener\('click'/);
  assert.match(profile, /getElementById\('profileCover'\)\.addEventListener\('click'/);
  assert.match(moments, /\['#p-moments \.moment-cover', 'moments', '朋友圈封面'\]/);
  assert.match(moments, /chooseCover\(currentKeyFor\(SURFACES\[i\]\[1\]\)\)/);
  assert.match(moments, /document\.addEventListener\('click', onCaptureClick, true\)/);
  assert.match(myMoments,/location\.replace\('\.\.\/v21\/r21\.html\?/);
  assert.doesNotMatch(myMoments,/<script[^>]*src=|cover-upload-label/);
  assert.match(moments,/function chooseCover\(key\)/);
});

test('chat-list swipe actions use pale red for delete and never delete chat history', () => {
  const runtime = read('shared/js/r91-chat-ui.js');
  const css = read('shared/css/r91-chat-ui.css');
  const chatHome = read('chat/chat/chat.html');
  assert.match(runtime, /class="r91-delete-action"/);
  assert.match(runtime, /仅从聊天列表移除？聊天记录和原始数据会保留/);
  assert.match(runtime, /hidden_chat_dialog_ids/);
  assert.match(runtime, /hidden_chat_group_ids/);
  assert.match(chatHome, /hidden_chat_group_ids/);
  assert.match(css, /--chat-danger-soft/);
  assert.match(css, /\.r91-delete-action/);
  assert.doesNotMatch(runtime, /removeItem\(['"]chat_history_/);
});

test('unread and mute actions use existing read pointers and suppress muted popups', () => {
  const runtime = read('shared/js/r91-chat-ui.js');
  const notifier = read('shared/js/chat-notifier.js');
  assert.match(runtime, /chat_lastread_['"]? \+ id/);
  assert.match(runtime, /chat_group_read_['"]? \+ id/);
  assert.match(runtime, /chat_mute_['"]? \+ id/);
  assert.match(runtime, /targetGroup\.preferences\.muted = muted/);
  assert.match(notifier, /function isMuted\(contact\)/);
  assert.match(notifier, /muted:u\.count > 0 && isMuted\(contact\)/);
  assert.match(notifier, /!u\.muted && id !== detailId && u\.newest/);
});

test('contacts removes the redundant tagline without adding a second group system', () => {
  const runtime = read('shared/js/r91-chat-ui.js');
  assert.match(runtime, /把重要的人放进自己的分组/);
  assert.match(runtime, /removeRedundantContactCopy\(node\)/);
  assert.doesNotMatch(runtime, /initContactGroups|contact_groups_v1/);
});

test('Moments strips only preview/test seed records and preserves real posts', () => {
  const moments = read('chat/moments/moments.html');
  const r21 = read('chat/v21/r21.html');
  const bridge = read('shared/js/chat-v21-bridge.js');
  // The obsolete page never ran its destructive seed migration after redirect.
  // The actual feed starts empty and only renders formal persisted non-deleted posts.
  assert.doesNotMatch(moments, /localStorage|saveMoments|m_seed_|m_test_/);
  assert.match(r21, /posts:\[\]/);
  assert.match(bridge, /runtime\.listMoments\(\)\s*\.filter\(function \(post\) \{ return post && post\.deletedInV21 !== true; \}\)/);
  assert.match(bridge, /state\.posts\.splice\(0, state\.posts\.length\)/);
  assert.match(bridge, /state\.posts\.push\(post\)/);
});

test('V19 defaults are solid gray and preserve actual avatar images', () => {
  const runtime=read('shared/js/r91-chat-ui.js');
  const css=read('shared/css/r91-chat-ui.css');
  for(const asset of ['avatar-bunny.svg','avatar-cat.svg','avatar-cat-dark.svg','mao-bunny-192.png','mao-bunny-512.png']){
    assert.equal(fs.existsSync(path.join(root,'assets',asset)),false,'retired animal avatar asset must be removed: '+asset);
  }
  assert.doesNotMatch(runtime,/var bunnyUrl|img\.src = bunnyUrl|applyBunnyAvatars/);
  assert.match(css,/background:#dedede!important;background-image:none!important;color:transparent!important/);
  assert.match(runtime,/images\.filter\(isRetiredRabbit\)/);
  assert.match(runtime,/delete element\.dataset\.r91Bunny/);
  assert.match(runtime,/element\.classList\.remove\('archive-gray-avatar'\)/);
  assert.match(runtime,/archive-gray-group-tile/);
  const start=runtime.indexOf('  function isRetiredBuiltinAvatar');
  const end=runtime.indexOf('  function applyGrayAvatars',start);
  assert.ok(start>=0&&end>start);
  const document={baseURI:'https://example.test/',createElement:()=>({className:'',setAttribute(){}})};
  const normalize=new Function('document','URL',runtime.slice(start,end)+';return replaceDefaultAvatar;')(document,URL);
  function node(kind,src){
    const n={kind,src,host:null,getAttribute:k=>k==='src'?src:null};
    n.remove=()=>{n.host.children=n.host.children.filter(x=>x!==n);};
    n.replaceWith=v=>{v.kind='span';v.host=n.host;n.host.children=n.host.children.map(x=>x===n?v:x);};
    return n;
  }
  function host(children=[],classes=[],background='',label=''){
    const set=new Set(classes);
    const h={children,textContent:label,dataset:{r91Bunny:'1'},style:{backgroundImage:background},
      classList:{contains:k=>set.has(k),add:k=>set.add(k),remove:k=>set.delete(k)},
      querySelectorAll(k){return this.children.filter(n=>n.kind===k);},
      querySelector(k){return this.querySelectorAll(k)[0]||null;},
      replaceChildren(){this.children=[];this.textContent='';}};
    children.forEach(n=>n.host=h);return h;
  }
  const empty=host();normalize(empty);assert.ok(empty.classList.contains('archive-gray-avatar'));
  const letter=host([],[],'','A');normalize(letter);assert.equal(letter.textContent,'');
  const icon=host([node('svg')]);normalize(icon);assert.equal(icon.children.length,0);
  const retired=host([node('img','/assets/avatar-bunny.svg?v=1')],['r91-bunny-avatar']);normalize(retired);assert.equal(retired.children.length,0);assert.ok(retired.classList.contains('archive-gray-avatar'));
  const real=node('img','data:image/png;base64,AAAA'), photo=host([real],['archive-gray-avatar']);normalize(photo);assert.equal(photo.children[0],real);assert.equal(photo.classList.contains('archive-gray-avatar'),false);
  const background=host([],['archive-gray-avatar'],'url("/uploads/avatar.jpg")');normalize(background);assert.equal(background.classList.contains('archive-gray-avatar'),false);
  const groupReal=node('img','/uploads/real.png');
  const group=host([groupReal,node('svg'),node('img','/assets/avatar-bunny.svg')],['group-avatar']);normalize(group);assert.equal(group.children[0],groupReal);assert.equal(group.children.filter(x=>x.className==='archive-gray-group-tile').length,2);
});

test('desktop postcard and polaroid keep existing photos, default grey only when empty, and remain user-uploadable', () => {
  const index = read('index.html');
  const css = read('desktop/css/styles.css');
  const tutorial = read('tutorial/tutorial.js');
  assert.doesNotMatch(index, /ds_r91_home_photo_reset_v1|postcardReset|polaroidReset/, 'never erase stored photos based on a first-run marker');
  assert.match(index, /load\(POSTCARD_KEY\)\s*\|\|\s*\{\s*bgTop: ''/);
  assert.match(index, /load\(POLAROID_KEY\)\s*\|\|\s*\{\s*img: ''/);
  assert.match(index, /if \(bgEl && data\.bgTop\)/);
  assert.match(index, /if \(imgEl && data\.img\)/);
  assert.match(index, /data\.bgTop = r\.result; save\(POSTCARD_KEY, data\)/);
  assert.match(index, /data\.img = r\.result; save\(POLAROID_KEY, data\)/);
  assert.match(index, /postcardEl\.addEventListener\('click'/);
  assert.match(index, /imgEl\.addEventListener\('click'/);
  assert.match(index, /点击添加背景/);
  assert.match(index, /点击添加照片/);
  assert.match(index, /分享时刻/);
  assert.match(css, /\.pc-bg-top \.r91-home-photo-placeholder/);
  assert.match(css, /\.po-img \.r91-home-photo-placeholder/);
  assert.match(css, /filter: none !important/);
  assert.match(tutorial, /id: 'home-photo-widgets'/);
  assert.match(tutorial, /pr: 621/);
});

test('slow tab navigation never hides the whole document', () => {
  const nativeFeel = read('shared/js/native-feel.js');
  const moments = read('chat/moments/moments.html');
  assert.doesNotMatch(nativeFeel, /html\.nf-hide\s*\{/);
  assert.doesNotMatch(moments, /html\.nf-boot,\s*html\.nf-hide\s*\{\s*opacity:\s*0\s*!important/);
});

test('PWA cache generation advances for the new chat UI assets', () => {
  const serviceWorker = read('sw.js');
  // R91 entered the app-shell cache at generation 322. Later releases must
  // advance (never roll back) that generation while retaining both assets.
  const declared = serviceWorker.match(/^const CACHE_NAME = 'phone-app-pwa-v(\d+)';$/m);
  assert.ok(declared, 'source declares an explicit app-shell cache generation');
  assert.ok(Number(declared[1]) >= 322, 'R91 cache generation never rolls back below 322');
  assert.match(serviceWorker, /r91-chat-ui\.js\?v=20261206delivery037b/);
  assert.match(serviceWorker, /r91-chat-ui\.css\?v=20261206delivery037/);
});

test('R91 enhancement is explicitly limited to existing product routes, not theme editors', () => {
  const runtime=read('shared/js/r91-chat-ui.js');
  const loader=read('shared/js/chat-beauty.js');
  const extract = source => JSON.parse(source.match(/var r91Routes = (\[[^\]]+\])/)[1].replaceAll("'", '"'));
  const expected=["/chat/chat/chat.html","/chat/chat/chat-detail.html","/chat/contacts/contacts.html","/chat/moments/moments.html","/chat/moments/my-moments.html","/profile/profile.html"];
  assert.deepEqual(extract(loader),expected);
  assert.deepEqual(extract(runtime),expected);
  for (const route of expected) assert.ok(fs.existsSync(path.join(root,route.slice(1))));
  assert.match(loader,/r91Routes\.indexOf\(window\.location\.pathname\) === -1\) return/);
  assert.match(runtime,/r91Routes\.indexOf\(route\) === -1\) return/);
  assert.match(runtime,/if \(route === '\/chat\/chat\/chat.html'\) initChatListSwipe/);
  assert.match(runtime,/if \(route === '\/chat\/contacts\/contacts.html'\) removeRedundantContactCopy/);
});

test('Archive V19 private header is scoped and reuses the real chat mode and diagnostic paths', () => {
  const detail = read('chat/chat/chat-detail.html');
  const css = detail.match(/<style id="archive-v19-private-header">([\s\S]*?)<\/style>/)?.[1];
  assert.ok(css);
  assert.match(css, /archive-v19-private/);
  assert.match(css, /data-chat-theme-preset="default"/);
  assert.match(css, /content:"\[ BACK \]"/);
  assert.match(css, /content:"\[ MENU \]"/);
  assert.match(css, /backdrop-filter:blur\(15px\)/);
  assert.match(detail, /classList\.toggle\('archive-v19-private', !isGroupChat\)/);
  assert.match(detail, /return !isGroupChat && !!shell && \(!preset \|\| preset === 'default'\)/);
  assert.match(detail, /chatModeTrigger\.addEventListener\('click', function \(\) \{[\s\S]*?else openChatModeSheet\(\);/);
  assert.match(detail, /event\.stopImmediatePropagation\(\);\s*openChatModeSheet\(\);\s*\}, true\)/);
  assert.match(detail, /isArchiveV19PrivateHeader\(\) && \(event\.key === 'Enter' \|\| event\.key === ' '\)/);
  assert.match(detail, /attributeFilter:\['data-chat-theme-preset'\]/);
  assert.match(detail, /if \(isGroupChat \|\| !currentCharacter \|\| !currentCharacter\.id\) return/);
  assert.match(detail, /const modeKey = 'chat_mode_' \+ currentCharacter\.id/);
  assert.match(detail, /\.\.\/date\/journey\.html/);
  assert.match(detail, /\.\.\/date\/date\.html/);
  assert.match(detail, /MAOMAOPromptDiagnostic\.bindTitle\(chatTitle,/);
  assert.match(detail, /MAOMAOPromptDiagnostic\.bindTitle\(overlay\.querySelector\('#chatModeHeading'\),/);
  assert.match(detail, /id="btn-header-video"/);
  assert.match(detail, /id="cloudRoleInbox"/);
  assert.match(detail, /id="btn-more-menu"/);
});

test('Archive V19 stream and composer preserve the real message and action controls', () => {
  const detail = read('chat/chat/chat-detail.html');
  const css = detail.match(/<style id="archive-v19-private-stream-composer">([\s\S]*?)<\/style>/)?.[1];
  assert.ok(css);
  assert.match(css, /body:is\(\.archive-v19-private,\.archive-v19-group\)\.chat-light-detail/);
  assert.match(css, /data-chat-theme-preset="default"/);
  assert.match(css, /\.msg-bubble\.r91-text-bubble:not\(\.bubble-pay\):not\(\.bubble-media\)/);
  assert.match(css, /background:transparent!important;background-image:none!important;border:0!important/);
  assert.match(css, /font:14px\/1\.9 var\(--archive-serif\)/);
  assert.match(css, /\.msg-row\.sent .*text-align:right/);
  assert.match(css, /\.msg-row\.received .*text-align:left/);
  assert.match(css, /padding:15px 25px 30px!important;gap:30px!important/);
  // 窗口化重构后行容器是 .vl-window（chat-detail.html 的 vl-lane/vl-window/vl-item/vl-tail），
  // 旧断言里的 .vl-win 已不存在；气泡 30px 间距仍由 .chat-stage{gap:30px} 提供（上一条断言）。
  assert.match(detail, /\.vl-lane, \.vl-window, \.vl-item, \.vl-tail/);
  assert.match(css, /\.msg-translation\{/);
  assert.match(css, /\.bubble-media:has\(\.msg-media-img\)/);
  assert.match(css, /\.bubble-voice\{/);
  assert.match(css, /content:"\[ \+ \]"/);
  assert.match(detail, /class="send-pair" role="group" aria-label="生成与发送"/);
  assert.match(detail, /class="send-pair-gen" id="chat-gen-btn" type="button" aria-label="生成回复">GEN<\/button>/);
  assert.match(detail, /class="send-pair-sep" aria-hidden="true">\|<\/span>/);
  assert.match(detail, /class="send-pair-send" type="submit" aria-label="发送文字" disabled>SEND<\/button>/);
  assert.match(css, /content:"ACTION MATRIX"/);
  assert.match(css, /backdrop-filter:blur\(15px\)/);
  assert.match(css, /\.plus-item\[hidden\].*\.plus-action-list\[hidden\]\{display:none!important/);
  assert.match(css, /prefers-color-scheme:dark/);
  assert.match(detail, /function appendMessageToDOM\(msg, idx, container\)/);
  assert.match(detail, /function sendMsg/);
  assert.match(detail, /id="chat-input"/);
  assert.match(detail, /id="voice-input-btn"/);
  assert.match(detail, /id="selectBar"/);
  assert.match(detail, /id="plusPanelSheet"/);
  for (const action of ['img','location','voice-msg','video','redpacket','transfer','gift','favorites','sticker']) {
    assert.ok(detail.includes('data-feat="' + action + '"'));
  }
});

test('Archive V19 retains exact header and mode vocabulary and real state', () => {
  const detail=read('chat/chat/chat-detail.html');
  assert.match(detail,/archiveStatusTranslated \? '\[ 对话档案 \]' : 'ARCHIVE \/ CHAT'/);
  assert.match(detail,/state === 'typing' \? '正在输入：'/);
  assert.match(detail,/state === 'narration' \? '旁白'/);
  assert.match(detail,/headingLeft\.textContent = 'CHAT MODE'/);
  assert.match(detail,/headingRight\.textContent = 'SELECT'/);
  assert.match(detail,/caption\.textContent = chatTitle \? chatTitle\.textContent : ''/);
  assert.match(detail,/archiveValue\.textContent = active \? '\[ ON \]' : '\[ SELECT \]'/);
  assert.match(detail,/querySelector\('\.chat-mode-close'\)\.textContent = '\[ CLOSE \]'/);
  assert.match(detail,/chatInput\.placeholder = isArchiveV19PrivateHeader\(\) \? 'Write something…' : '发送消息…'/);
  assert.match(detail,/archive-v19-fidelity-labels/);
});
test('Archive V19 matrix preserves original ordered English labels, translation and live action delegation', () => {
  const detail=read('chat/chat/chat-detail.html');
  const adapter=detail.match(/<script id="archive-v19-matrix-adapter">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(adapter);
  assert.match(detail,/id="plus-action-btn" aria-label="MORE"/);
  const moreGate=detail.match(/<button class="plus-item" type="button" data-plus-section="more"[\s\S]*?<\/button>/)?.[0]||"";
  assert.match(moreGate,/<span class="plus-label">MORE<\/span>/);
  assert.match(detail,/id="plusMoreActions" role="group" aria-label="MORE"/);
  assert.match(adapter,/moreSpacer\.setAttribute\('aria-hidden','true'\)/);
  assert.match(adapter,/elem\('span','','MORE'\)/);
  assert.doesNotMatch(adapter,/更多功能/);
  assert.doesNotThrow(()=>new Function(adapter));
  const expected=['PHOTO','CAMERA','FILE','MUSIC','FAVORITE','VOICE','VIDEO','LOCATION','CARD','RED PACKET','TRANSFER','GIFT','STICKERS','VOICE INPUT','MEET','REPLAY','ANNIVERSARY','NARRATION','LIVE ROOM','CHAT MODE','CONTINUE'];
  const labels=Array.from(adapter.matchAll(/\['([A-Z &]+)','[^']+','[^']+'\]/g),m=>m[1]);
  assert.deepEqual(labels,expected);
  assert.match(adapter,/'\[ MEDIA ARCHIVE \]'/);
  assert.match(adapter,/'\[ COMM & TOOLS \]'/);
  assert.match(adapter,/'\[ TRANSLATE \]'/);
  assert.match(adapter,/'\[ 原 文 \]'/);
  assert.match(adapter,/String\(index\)\.padStart\(2,'0'\)/);
  assert.match(adapter,/if\(!real\|\|real\.disabled\|\|real\.hidden\)\{b\.disabled=true/);
  assert.match(adapter,/if\(!action\|\|action\.disabled\|\|action\.hidden\|\|!enabled\(\)\)return/);
  assert.match(adapter,/action\.click\(\)/);
  assert.match(adapter,/sheet\.querySelectorAll\('\.plus-item\[data-feat\]'\)/);
  assert.match(adapter,/root\.hidden=true/);
  assert.match(adapter,/window\.closePlusPanel/);
});

test('Archive V19 portraits preserve independent account and conversation preferences', () => {
  const detail=read('chat/chat/chat-detail.html');
  assert.match(detail,/let archivePortraitSession = \{role:false,self:false\}/);
  assert.match(detail,/window\.__MAO_ACCOUNT_SCOPE__\?\.accountId/);
  assert.match(detail,/const role = String\(aliasRoleId \|\| ''\)/);
  assert.match(detail,/account && role && !isGroupChat \? 'archive_v19_portraits:'/);
  assert.match(detail,/encodeURIComponent\(String\(account\)\) \+ ':' \+ encodeURIComponent\(role\)/);
  assert.match(detail,/return \{role:data\?\.role === true,self:data\?\.self === true\}/);
  assert.match(detail,/next\[side\] = !next\[side\]/);
  assert.match(detail,/actual\.role !== next\.role \|\| actual\.self !== next\.self/);
  assert.match(detail,/p\.role && p\.self \? '\[ ON \]' : p\.role \|\| p\.self \? '\[ 01 \/ 02 \]' : '\[ OFF \]'/);
  assert.match(detail,/CHAT PORTRAITS<\/span><span>DISPLAY/);
  assert.match(detail,/data-i="01" data-archive-portrait="role"/);
  assert.match(detail,/data-i="02" data-archive-portrait="self"/);
  assert.match(detail,/data-i="03" data-archive-avatar-manager/);
  assert.match(detail,/portrait\.dataset\.i = '06'/);
  assert.match(detail,/avatar-manager\.html\?roleId=' \+ encodeURIComponent\(aliasRoleId\)/);
  assert.match(detail,/classList\.toggle\('archive-v19-portraits-active', enabled\)/);
  assert.match(detail,/body\.archive-v19-portraits-active\[data-archive-role-portrait="true"\] \.msg-row\.received/);
  assert.match(detail,/body\.archive-v19-portraits-active\[data-archive-self-portrait="true"\] \.msg-row\.sent/);
  assert.match(detail,/width:26px!important;height:26px!important/);
  assert.match(detail,/filter:grayscale\(100%\)/);
  assert.match(detail,/fillAvatar\(avatar, getMyAvatar\(\), USER_SVG\)/);
  assert.match(detail,/fillAvatar\(avatar, groupSpeakerAvatarForMessage\(msg, groupSender\), USER_SVG\)/);
});

test('Archive V19 snow preference uses one scoped switch across online and offline pages', () => {
  const js=read('shared/js/archive-v19-text-snow.js');
  const root={};
  new Function('window',js)(root);
  const api=root.ArchiveV19Snow;
  const map=new Map();
  const store={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
  const a=api.key('role-a','account-a'), b=api.key('role-b','account-a'), c=api.key('role-a','account-b');
  assert.notEqual(a,b);
  assert.notEqual(a,c);
  assert.equal(api.key('role-a',''),'');
  assert.equal(api.read(store,a),true);
  assert.equal(api.write(store,a,false),true);
  assert.equal(api.read(store,a),false);
  assert.equal(api.read(store,b),true);
  assert.equal(api.read(store,c),true);
  assert.equal(api.write(store,a,true),true);
  assert.equal(api.read(store,a),true);
  assert.equal(api.write(store,'',false),false);
  assert.equal(api.write({setItem(){throw new Error('failed');}},a,false),false);
  assert.match(js,/flakes\.length<120/);
  assert.match(js,/piles\.length>600/);
  assert.match(js,/layer<4/);
  assert.match(js,/pointer-events:none/);
  assert.match(js,/prefers-reduced-motion: reduce/);
  assert.match(js,/cancelAnimationFrame\(frame\)/);
  assert.match(js,/visibilitychange/);
  assert.match(js,/pointerdown','pointermove/);
  assert.match(read('chat/chat/chat-settings.html'),/id="archiveSnowToggle"[\s\S]*?文字积雪/);
  assert.match(read('chat/chat/chat-settings.html'),/ArchiveV19Snow\.bindToggle/);
  assert.match(read('chat/chat/chat-detail.html'),/ArchiveV19Snow\.mount\(\{area:'#chat-messages'/);
  // Formal V10 Offline uses its signed single canvas, not the duplicate archive painter.
  const date = read('chat/date/date.html');
  assert.equal((date.match(/<canvas\b[^>]*id="snowCanvas"/g) || []).length, 1);
  assert.doesNotMatch(date, /ArchiveV19Snow\.mount\(\{area:'#story'/);
  assert.match(date, /MAX_FLAKES=120, MAX_PILES=450, MAX_RECTS=48, PILE_HOLD=2000, PILE_FADE=5000, PILE_LIFE=PILE_HOLD\+PILE_FADE/);
  assert.match(date, /window\.__dateRoleSnow\.set\(on\)/);
  assert.match(date, /!document\.hidden&&!suspended&&!motion\.matches&&!opened\(\)/);
  assert.match(date, /if\(raf\)cancelAnimationFrame\(raf\)/);
  assert.match(read('chat/date/journey.html'),/watch:'#travelView',active:function/);
});
test('Archive V19 chat roots use only the top text navigation and preserve live routes and notifier', () => {
  const nav=read('shared/js/nav.js');
  assert.doesNotThrow(()=>new Function(nav));
  assert.match(nav,/var archiveRoot = TABS\.find/);
  assert.match(nav,/querySelectorAll\('\.floating-nav,\.bottom-nav,\.chat-bottom-bar'\)\.forEach/);
  assert.match(nav,/chat:'CHATS',contacts:'CONTACTS',moments:'MOMENTS',profile:'ME'/);
  assert.match(nav,/archiveShell\.prepend\(nav\)/);
  assert.match(nav,/action\('\[ SEARCH \]'/);
  assert.match(nav,/action\('\[ ADD \]'/);
  assert.match(nav,/action\('\[ NEW \]'/);
  assert.match(nav,/action\('\[ 个人资料 \]'/);
  assert.match(nav,/option\('新建联系人','NEW CONTACT','01'/);
  assert.match(nav,/option\('发起群聊','NEW GROUP','02'/);
  assert.match(nav,/option\('扫一扫','SCAN QR','03'/);
  assert.match(nav,/window\.MAOMAORealChatList\.owner\(\)/);
  assert.match(nav,/chat-notifier\.js/);
  assert.match(nav,/phone\/npc-social\.js/);
  assert.match(read('shared/js/chat-notifier.js'),/\.archive-v19-rootnav \[data-archive-nav-key="chat"\]/);
});

test('Archive V19 root bodies replace the old cards rather than adding a second home layout', () => {
  const home=read('chat/chat/chat.html');
  const contacts=read('chat/v21/r21.html');
  const moments=contacts;
  const directory=read('shared/js/chat-v21-bridge.js');
  const profile=read('profile/profile.html');
  assert.match(home,/class="archive-homebanner" id="coverClickArea"/);
  assert.match(home,/id="chatListContainer" class="archive-conversation-list"/);
  assert.doesNotMatch(home,/class="archive-home-index"/);
  assert.match(home,/TOKYO \/ 35\.68°N/);
  assert.match(home,/降り積もる、静寂/);
  assert.match(home,/class="r21-desktop-return" aria-label="返回桌面">\[ RETURN TO DESKTOP \]/);
  assert.match(home,/mao:return-to-desktop/);
  assert.doesNotMatch(home,/diary\/diary\.html/);
  assert.match(home,/var active = false; \/\/ V19 only/);
  assert.doesNotMatch(home,/<div class="r91-home-features">/);
  assert.doesNotMatch(home,/<div class="white-profile-stage">/);
  assert.match(home,/container\.innerHTML = inviteHTML \+ realHTML \+ groupsHTML \+ rolesHTML/);
  assert.match(home,/portrait\.append\(label,avatar,line\)/);
  assert.match(home,/group-invite-accept/);
  assert.match(home,/safeImgSrc/);
  // Root contacts template moved without changing R21 route ownership.
  // Verify the real delegated source and its call site, not a dead HTML copy.
  assert.match(contacts,/create\('contacts',rootnav\('contacts'\)\+window\.MaoRootContacts\.template\(folder,row,members,pic\)\)/);
  assert.match(directory,/class="contact-directory"/);
  assert.match(directory,/CONTACT INDEX/);
  assert.match(contacts,/function toggleContact\(b\)\{window\.MaoRootContacts\.toggle\(b,\$\$,syncDrawer\)\}/);
  assert.match(directory,/function toggleContactRoot\(b, queryAll, syncDrawer\)/);
  assert.match(directory,/syncDrawer\(p\)/);
  assert.match(directory,/window\.v21OpenConversation\(full\.id, full\.type, full\.name\)/);
  assert.match(directory,/runtime\.listContactGroups\(\)/);
  assert.match(directory,/initialLetter\(person\.name\)/);
  assert.match(moments,/create\('moments',rootnav\('moments',[\s\S]*?window\.MaoRootMoments\.template\(\)/);
  assert.match(directory,/class="moment-cover"/);
  assert.match(directory,/id="postList"/);
  assert.match(moments,/MaoRootMoments\.createMediaController\(/);
  assert.match(directory,/function createRootMomentMedia\(/);
  assert.match(moments,/function renderPosts\(/);
  assert.match(directory,/runtime\.addMomentComment\(post\.formalId, payload\)/);
  assert.match(directory,/runtime\.listMoments\(\)/);
  assert.match(directory,/function paintMomentAvatars\(/);
  assert.match(profile,/class="archive-me-hero"/);
  assert.match(profile,/PORTRAIT \/ 01/);
  assert.match(profile,/SYSTEM ARCHIVE/);
  assert.match(profile,/SYSTEM &amp; SETTINGS/);
  assert.match(profile,/class="archive-me-personal"/);
  assert.doesNotMatch(profile,/<section class="menu-card">/);
  assert.doesNotMatch(profile,/<section class="profile-hero">/);
  assert.match(profile,/getMyProfile/);
  assert.match(profile,/saveMyProfile\(profile\)/);
  assert.match(profile,/id="menuWallet"/);
});
test('Archive V19 home swipe uses the R34 three-action order and existing storage actions', () => {
  const js=read('shared/js/r91-chat-ui.js');
  const css=read('shared/css/r91-chat-ui.css');
  assert.match(js,/var ordered=\['pin','unread','delete'\]/);
  assert.match(js,/archiveSwipe \? '' : actionButton\('mute'/);
  assert.match(js,/pin:label==='取消置顶'\?'UNPIN':'PIN'/);
  assert.match(js,/mute:label==='取消免打扰'\?'UNMUTE':'MUTE'/);
  assert.match(js,/unread:label==='取消未读'\?'READ':'UNREAD'/);
  assert.match(js,/delete:'DELETE'/);
  assert.match(js,/\[ PINNED \]/);
  assert.match(js,/function applyGrayAvatars\(root\)/);
  assert.match(js,/addHiddenRoleId\(id\)/);
  assert.match(js,/聊天记录和原始数据会保留/);
  assert.match(css,/archive-v19-swipe\{--r91-actions-width:178px/);
  assert.match(css,/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css,/translateX\(-178px\)/);
});

test('edit profile exposes one plain gray preset and preserves upload flow',()=>{
  const page=read('chat/v21/r21.html');
  assert.equal((page.match(/data-avatar-src="gray"/g)||[]).length,1);
  assert.match(page,/data-avatar-src="gray" aria-label="纯灰色默认头像"/);
  assert.doesNotMatch(page,/data-avatar-src="\.\.\/assets\/avatar-(?:bunny|cat|cat-dark)\.svg"/);
  assert.doesNotMatch(page,/aria-label="(?:兔子|猫咪|深色猫咪)头像"/);
  assert.match(page,/PhoneStorage\?\.isRetiredBuiltinAvatar\?\.\(avatarRaw\)\)avatarRaw=''/);
  assert.match(page,/\.record-portrait[^{}]*\{[^}]*#dedede/);
  assert.match(page,/pickRecordImage\('portrait'\)/);
  assert.match(page,/function resetRecordAvatar\(\)[^\n]*editDraft\.portraitRaw='';editDraft\.portrait='none'/);
});

test('Archive V19 settings use numbered original directory and real controls, not replacement business logic',()=>{
  const s=read('chat/chat/chat-settings.html');
  const adapter=s.match(/<script id="archive-v19-settings-adapter">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(adapter);
  assert.doesNotThrow(()=>new Function(adapter));
  assert.match(s,/id="archive-v19-settings-layout"/);
  assert.match(s,/PERSONAL ARCHIVE/);
  assert.match(s,/IDENTITY \/ PROFILE/);
  assert.match(adapter,/folder\('00','设置目录','SETTINGS INDEX',false\)/);
  for(const item of [['01','角色与记忆','MEMORY'],['02','消息偏好','NOTIFY'],['03','归档','ARCHIVE'],['04','通话','CALL'],['05','基本设置','BASIC'],['06','动态与主动互动','SOCIAL'],['07','聊天工具','TOOLS']]){
    assert.ok(adapter.includes("['"+item.join("','")+"']"));
  }
  assert.match(adapter,/folders\[index\]\.body\.appendChild\(card\)/);
  assert.match(adapter,/card\.style\.display==='none'\|\|card\.parentElement\.style\.display==='none'/);
  assert.match(adapter,/group&&n\.parentElement\.id==='groupInfoSection'&&n\.parentElement\.style\.display!=='none'/);
  assert.match(adapter,/if\(!group\)n\.hidden=true/);
  assert.match(adapter,/if\(manage\.body\.children\.length\)root\.body\.appendChild\(manage\.d\)/);
  assert.match(adapter,/if\(!k\)return \{role:false,self:false\}/);
  assert.match(adapter,/archive_v19_portraits:/);
  assert.match(adapter,/new MutationObserver\(syncValues\)/);
  assert.match(s,/window\.ArchiveV19Snow\.bindToggle/);
  for(const id of ['actionAlias','actionAvatarManage','actionBackground','pinToggle','walletContextPermission','actionMemoryLimit','actionSearchHistory','actionTimeAware','actionSticker','actionCallSettings','autoCallToggle','bubbleModeOptions','soundOptionList','autoMomentToggle','proactiveContactToggle','followUpToggle','autoCommentToggle','autoInteractToggle','actionSmGen','actionMount','wbSaveBtn','actionMemory','actionClear','actionBlock','actionDeleteChatForever','actionGpClearRecord','actionGpDismiss']){
    assert.ok(s.includes('id="'+id+'"'));
  }
  assert.match(s,/window\.GroupGovernance\?\.userIsInGroup\(selectedGroup\)/);
  assert.match(s,/if \(!confirm\('确定要清空与/);
  assert.match(read('chat/chat/chat-detail.html'),/window\.addEventListener\('pageshow', syncArchivePortraits\)/);
});
test('Archive V19 group settings keep actual group governance and replace old visible settings structure',()=>{
  const group=read('shared/js/group-settings-home.js');
  const layout=read('shared/js/group-settings-layout.js');
  const page=read('chat/chat/group-play.html');
  assert.doesNotThrow(()=>new Function(group));
  assert.doesNotThrow(()=>new Function(layout));
  assert.match(page,/id="archive-v19-group-settings"/);
  assert.match(page,/content:'\[ BACK \]'/);
  assert.match(group,/group\.members\.length\+1\)\+' MEMBERS'/);
  assert.match(group,/node\('small',String\(index\+1\)\.padStart\(2,'0'\),'archive-member-number'\)/);
  assert.match(group,/\['invite','\[ \+ INVITE \]','邀请'\]/);
  assert.match(group,/\['remove','\[ − REMOVE \]','移除'\]/);
  for(const item of [['01','群资料','GROUP'],['02','通知','NOTIFY'],['03','归档','ARCHIVE'],['04','群聊玩法','GROUP PLAY']]){
    assert.ok(group.includes("folder('"+item.join("','")+"'"));
  }
  assert.match(group,/home\.replaceChildren\(cover, identity, expand, drawer, folderRoot, live\)/);
  assert.match(group,/folderState\.has\(d\.dataset\.archiveFolder\)/);
  assert.match(group,/governance\.userIsInGroup\(group\)/);
  assert.match(group,/governance\.apply\(\{group: current\.group/);
  assert.match(group,/governance\.rank\(current\.group, '__user'\) < 2/);
  assert.match(group,/if\(key==='owner'&&String\(group\.ownerId\|\|'__user'\)!=='__user'\)return/);
  assert.match(group,/item\.disabled=!canManage/);
  assert.match(group,/group\.preferences = Object\.assign/);
  assert.match(group,/wallpaper\.saveByKey\(bgKey, data\)/);
  assert.match(layout,/headTitle\.textContent = 'Group Settings'/);
  assert.match(layout,/atmosphere:'MECHANISM'/);
  assert.match(layout,/takeSetting\('memorySharing', memoryPane\)/);
  assert.match(layout,/if \(isOwner\)/);
});


test('Archive V19 group stream shares original private styling without enabling private modes or bypassing group tools',()=>{
  const detail=read('chat/chat/chat-detail.html');
  const css=detail.match(/<style id="archive-v19-private-stream-composer">([\s\S]*?)<\/style>/)?.[1];
  const groupCss=detail.match(/<style id="archive-v19-group-fidelity">([\s\S]*?)<\/style>/)?.[1];
  const adapter=detail.match(/<script id="archive-v19-matrix-adapter">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(css&&groupCss&&adapter);
  assert.match(css,/body:is\(\.archive-v19-private,\.archive-v19-group\)\.chat-light-detail/);
  assert.match(groupCss,/grid-template-columns:26px minmax\(0,1fr\)/);
  assert.match(groupCss,/\.msg-sender\{font:9px\/1\.5 var\(--archive-mono\)/);
  assert.match(detail,/classList\.toggle\('archive-v19-group', isGroupChat\)/);
  assert.match(detail,/nameTag\.textContent = groupSender \? groupMemberDisplayName\(groupSender\) : msg\.name/);
  assert.match(detail,/if \(isGroupChat && chatStatusSub\) \{[\s\S]*?chatStatusSub\.hidden = true/);
  assert.match(adapter,/groupLabels=\{'group-poll':'POLL','group-chain':'CHAIN','group-call':'GROUP CALL'\}/);
  assert.match(adapter,/if\(input\)input\.placeholder=enabled\(\)\?'Write something…':'发送消息…'/);
  const groupFn=adapter.slice(adapter.indexOf('function groupChat()'),adapter.indexOf('function elem('));
  const controlFn=adapter.slice(adapter.indexOf('function realControl('),adapter.indexOf('function displayLanguage('));
  const createResolver=new Function('document','sheet','root','shell',groupFn+controlFn+';return {realControl,enabled};');
  let group=true,privateChat=false,disabled=false,gateHidden=false;
  const title={},voice={},photo={dataset:{feat:'img'}},poll={dataset:{feat:'group-poll'}},chain={dataset:{feat:'group-chain'}},call={dataset:{feat:'group-call'}};
  const document={body:{classList:{contains:k=>k==='archive-v19-group'?group:k==='archive-v19-private'?privateChat:false}},getElementById:k=>k==='chat-title'?title:k==='voice-input-btn'?voice:null};
  const sheet={querySelector:()=>({disabled,hidden:gateHidden}),querySelectorAll:()=>[photo,poll,chain,call]};
  const root={contains:()=>false},shell={dataset:{chatThemePreset:'default'}};
  const {realControl,enabled}=createResolver(document,sheet,root,shell);
  assert.equal(enabled(),true);
  assert.equal(realControl('group-poll'),poll);
  assert.equal(realControl('group-chain'),chain);
  assert.equal(realControl('group-call'),call);
  assert.equal(realControl('@mode'),null);
  assert.equal(realControl('img'),photo);
  disabled=true;
  assert.equal(realControl('group-poll'),null);
  disabled=false;gateHidden=true;
  assert.equal(realControl('group-call'),null);
  gateHidden=false;group=false;privateChat=true;
  assert.equal(realControl('group-chain'),null);
  assert.equal(realControl('@mode'),title);
  assert.equal(realControl('@continue'),voice);
  shell.dataset.chatThemePreset='wechat';
  assert.equal(enabled(),false);
});


test('Archive V19 main chat surfaces no longer load retired visual controllers',()=>{
  for(const file of ['chat/chat/chat.html','chat/chat/chat-detail.html','chat/contacts/contacts.html','chat/moments/moments.html','profile/profile.html']){
    const html=read(file);
    assert.doesNotMatch(html,/<(?:script|link)\b[^>]*(?:atmosphere-(?:theme|pages|icons|composer)|silver-butterfly-theme|wechat-theme-refinements|profile-chat-themes)\.(?:js|css)/);
  }
});
test('Archive V19 favorites retains real app destinations and has a plain gray portrait fallback',()=>{
  const html=read('profile/profile.html');
  assert.match(html,/<dialog id="archiveFavorites" aria-labelledby="archiveFavoritesTitle">/);
  assert.match(html,/id="menuFavorites" aria-haspopup="dialog"/);
  for(const href of ['../diary/diary-v19-hidden-functions-v4.html#favorites','../music/music.html#favorites','../poster/poster.html'])assert.ok(html.includes('href="'+href+'"'));
  assert.match(html,/favorites\.showModal\(\)/);
  assert.match(html,/favorites\.close\(\)/);
  assert.match(html,/favoritesEntry\.focus\(\)/);
  assert.doesNotMatch(html,/showToast\('功能开发中'\)/);
  assert.match(html,/function showDefaultAvatar\(\) \{\s*avatarBox\.replaceChildren\(\);\s*avatarBox\.classList\.add\('archive-gray-avatar'\)/);
  assert.match(html,/#profileAvatar\.archive-gray-avatar\{background:#dedede!important;mask-image:none/);
  assert.match(html,/avatarBox\.classList\.remove\('archive-gray-avatar'\);\s*avatarBox\.replaceChildren\(avatarImg\)/);
});


test('Archive V19 CAMERA uses the existing privacy-gated image picker and does not alter PHOTO',()=>{
  const detail=read('chat/chat/chat-detail.html');
  const extras=read('chat/chat/js/chat-extras.js');
  const sw=read('sw.js');
  assert.match(detail,/data-feat="camera"/);
  assert.match(detail,/\['CAMERA','拍摄','camera'\]/);
  assert.match(extras,/case 'camera': featCamera\(\); break;/);
  assert.ok(detail.includes('js/chat-extras.js?t=20261213archivefile2'));
  assert.ok(sw.includes('./chat/chat/js/chat-extras.js?t=20261213archivefile2'));
  const start=extras.indexOf('function openChatImagePicker(');
  const end=extras.indexOf('// ============================================================',start);
  assert.ok(start>=0 && end>start);
  let input;
  const pending=[],saved=[],clicks=[];
  const document={createElement:()=>{
    const attrs={};
    input={style:{},files:[],value:'',setAttribute:(key,value)=>attrs[key]=value,removeAttribute:key=>delete attrs[key],
      addEventListener:(name,fn)=>input[name]=fn,click:()=>clicks.push({multiple:input.multiple,capture:attrs.capture})};
    return input;
  },body:{appendChild:()=>{}}};
  const api=new Function('document','confirmChatImagePrivacy','saveChatImageBatch','var chatImgInput=null;'+extras.slice(start,end)+';return {featImage,featCamera};')(document,fn=>pending.push(fn),files=>saved.push(files));
  api.featCamera();
  assert.equal(clicks.length,0,'camera must wait for consent');
  pending.shift()();
  assert.deepEqual(clicks[0],{multiple:false,capture:'environment'});
  api.featImage();
  assert.equal(clicks.length,1);
  pending.shift()();
  assert.deepEqual(clicks[1],{multiple:true,capture:undefined});
  input.files=[{name:'test.jpg'}];input.change();
  assert.equal(saved[0][0].name,'test.jpg');
  input.files=[];input.change();
  assert.equal(saved.length,1,'cancelling does not create a message');
});


test('Archive V19 FILE stores real local documents and protects history and media references',async()=>{
  const detail=read('chat/chat/chat-detail.html'),extras=read('chat/chat/js/chat-extras.js');
  assert.match(detail,/data-feat="file"/);
  assert.match(detail,/\['FILE','文件','file'\]/);
  assert.match(detail,/fileTitle\.textContent='FILE ARCHIVE'/);
  assert.match(detail,/window\.openArchiveChatFile\(msgMid\)/);
  assert.match(detail,/msg\.file && typeof msg\.file === 'object' \? JSON\.stringify\(msg\.file\)/);
  assert.match(detail,/\['image','file'\]\.includes\(message\.type\)/);
  assert.match(detail,/if \(msg\.type === 'file'\) fwd\.file = Object\.assign/);
  assert.match(extras,/await repo\.getBlob\(assetId\)/);
  assert.match(extras,/link\.download=name/);
  assert.match(extras,/URL\.revokeObjectURL\(revokeUrl\)/);
  const start=extras.indexOf('var CHAT_FILE_LIMIT'),end=extras.indexOf('function featFile()',start);
  assert.ok(start>=0 && end>start);
  const block=extras.slice(start,end);
  assert.doesNotMatch(block,/sendSilentInstruction|sendMsg\(|fetch\(/);
  const events=[],messages=[],toasts=[];
  let mode='success',seq=0,rendered=0;
  const role={id:'role-a'};
  const win={__MAO_ACCOUNT_SCOPE__:{accountId:'account-a'}};
  const repo={putBlob:async(file,opts)=>{events.push(['put',file,opts]);if(mode==='switch')win.__MAO_ACCOUNT_SCOPE__.accountId='account-b';return {ok:true,value:{assetId:'asset-real'}};},
    removeRef:async(...args)=>{events.push(['release',...args]);return {ok:true,value:{removed:true}};},
    removeAsset:async(...args)=>{events.push(['delete',...args]);return {ok:true};}};
  win.PhoneStorage={MediaRepository:function(){return repo;}};
  const save=async(list,guard,receipt)=>{messages.push(list[0]);if(mode==='ambiguous')receipt.writeMayHavePersisted=true;return mode==='success';};
  const api=new Function('window','currentCharacter','uid','appendChatSafely','showToast','renderAllMessages','console',block+';return {saveChatFile,fileScope,archiveFileInfo};')(win,role,()=>String(++seq),save,t=>toasts.push(t),()=>rendered++,{warn(){}});
  const file={name:'notes.pdf',size:1200};
  assert.equal(await api.saveChatFile({name:'unsafe.html',size:10},api.fileScope()),false);
  assert.equal(await api.saveChatFile({name:'large.pdf',size:10485761},api.fileScope()),false);
  assert.equal(events.length,0);
  assert.equal(await api.saveChatFile(file,api.fileScope()),true);
  assert.equal(events[0][1],file,'original file bytes go to MediaRepository');
  assert.equal(events[0][2].ownerType,'chat-message');
  assert.equal(messages[0].type,'file');
  assert.equal(messages[0].assetId,'asset-real');
  assert.deepEqual(messages[0].file,{name:'notes.pdf',size:1200,kind:'PDF'});
  assert.equal(messages[0].mid,events[0][2].ownerId);
  assert.equal(rendered,1);
  mode='failure';events.length=0;
  assert.equal(await api.saveChatFile(file,api.fileScope()),false);
  assert.deepEqual(events.map(x=>x[0]),['put','release','delete']);
  assert.equal(events[1][3],messages[1].mid);
  assert.equal(rendered,1);
  mode='ambiguous';events.length=0;
  assert.equal(await api.saveChatFile(file,api.fileScope()),false);
  assert.deepEqual(events.map(x=>x[0]),['put'],'ambiguous write must retain attachment');
  mode='switch';events.length=0;
  assert.equal(await api.saveChatFile(file,api.fileScope()),false);
  assert.deepEqual(events.map(x=>x[0]),['put','release','delete']);
  assert.equal(messages.length,3,'account change prevents stale write');
  assert.equal(rendered,1);
});


test('Archive V19 independent search scripts parse and highlight literal text safely',()=>{
  const html=read('chat/chat/chat-search.html');
  for(const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)){
    if(match[1].trim())assert.doesNotThrow(()=>new Function(match[1]));
  }
  const helpers=html.slice(html.indexOf('  function escapeHtml('),html.indexOf('  // 历史记录：'));
  const highlighter=html.slice(html.indexOf('  function highlight('),html.indexOf('  var searchInput'));
  const highlight=new Function(helpers+highlighter+';return highlight')();
  for(const [value,key,expected] of [["今天过得怎么样？","今天过得怎么样","<mark>今天过得怎么样</mark>？"],["<script>","<script>","<mark>&lt;script&gt;</mark>"],["A&B a&b","a&b","<mark>A&amp;B</mark> <mark>a&amp;b</mark>"],["$& [x]","$&","<mark>$&amp;</mark> [x]"]])assert.equal(highlight(value,key),expected);
});
