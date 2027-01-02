import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
const read = name => fs.readFileSync('dist/' + name,'utf8');

test('preload and classic script share an immutable release URL, no duplicate inline body',()=>{
  const release=JSON.parse(read('pwa-release.json')).release;
  for(const [page,name,marker] of [
    ['index.html','desktop-layout','var MAX_PAGES=4'],
    ['settings/settings.html','settings-deck','const iosDeck='],
    ['chat/v21/home.html','conversation-list','const state={page:"home"'],
    ['chat/v21/r21.html','conversation','function chatRowHTML('],
  ]){
    const html=read(page);
    const file='assets/mao-entry-'+name+'.js';
    const url='../'.repeat(page.split('/').length-1)+file+'?mao_rev='+release;
    assert.equal(html.split(url).length,3);
    assert.ok(html.includes('<link rel="preload" as="script" href="'+url+'">'));
    assert.ok(html.includes('<script src="'+url+'"></script>'));
    assert.equal(html.includes(marker),false);
    assert.ok(read(file).includes(marker));
    assert.doesNotThrow(()=>new Function(read(file)));
    if(page==='index.html')assert.ok(read('sw.js').includes('./'+url));
  }
});

// Perf-structural: large inline blocks leave the protected document so chat
// entry stops re-downloading/re-parsing them from HTML on every navigation.
// The shell must stay small, every extracted asset must share the stamped
// release URL between preload and use site, and chat entry assets must be
// in the SW core precache set.
test('chat shells stay small and extracted assets are release-stamped core assets',()=>{
  const release=JSON.parse(read('pwa-release.json')).release;
  const sw=read('sw.js');
  const core=sw.match(/const BUILD_CORE_ASSETS = (\[.*?\]);/)?.[1]||'';
  for(const [page,maxBytes] of [['chat/v21/r21.html',60000],['chat/v21/home.html',30000]]){
    const html=read(page);
    assert.ok(Buffer.byteLength(html)<maxBytes,page+' shell '+Buffer.byteLength(html));
    // No large inline script/style remains (prepaint guards are <2KB).
    for(const [,tag,attrs,code] of html.matchAll(/<!--[\s\S]*?-->|<(script|style)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi)){
      if(!tag||/\bsrc=/.test(attrs))continue;
      assert.ok(Buffer.byteLength(code)<4096,page+' inline '+tag+' '+Buffer.byteLength(code));
    }
    const refs=[...html.matchAll(/(?:src|href)="(\.\.\/\.\.\/assets\/mao-entry-[^"]+)"/g)].map(m=>m[1]);
    assert.ok(refs.length>=10,page+' extracted refs '+refs.length);
    for(const ref of refs){
      assert.ok(ref.endsWith('?mao_rev='+release),ref);
      // preload + use site share the exact URL (split length 3)
      assert.equal(html.split(ref).length,3,ref);
      assert.ok(core.includes('./'+ref.slice(6)),'core precache '+ref);
      assert.ok(fs.existsSync('dist/'+ref.slice(6).split('?')[0]),ref);
    }
  }
  // Extracted CSS relative url() must resolve from assets/, not the page.
  const css=fs.readdirSync('dist/assets').filter(f=>/^mao-entry-conversation-\d+\.css$/.test(f))
    .map(f=>read('assets/'+f)).join('\n');
  assert.doesNotMatch(css,/url\(['"]?\.\.\/\.\.\/assets\//);
});

// Review remediation locks (88/100 round): preload insertion must not push
// the charset declaration out of the first 1024 bytes, and sound-system
// must never defer — chat-v21-bridge checks window.SoundSystem at parse
// time and would inject a mao_retry duplicate (double evaluation, live
// AudioContext replaced) if the static tag had not executed yet.
test('charset stays within first 1024 bytes and sound-system never defers',()=>{
  for(const page of ['index.html','settings/settings.html','chat/v21/home.html','chat/v21/r21.html']){
    const html=read(page);
    const meta=html.match(/<meta\b[^>]*\bcharset\s*=[^>]*>/i);
    assert.ok(meta,page+' charset meta');
    const offset=Buffer.byteLength(html.slice(0,meta.index))+meta[0].toLowerCase().indexOf('charset');
    assert.ok(offset<1024,page+' charset offset '+offset);
  }
  const r21=read('chat/v21/r21.html');
  const tags=[...r21.matchAll(/<script\b([^>]*)>/gi)].map(m=>m[1]);
  const base=attrs=>attrs.match(/\bsrc="([^"?]+)/)?.[1].split('/').pop();
  const deferred=tags.filter(a=>/\bdefer\b/.test(a)).map(base);
  assert.ok(!deferred.includes('sound-system.js'),'sound-system must not defer');
  assert.ok(tags.some(a=>base(a)==='sound-system.js'),'sound-system static tag present');
  // The reviewed defer set is exact (no silent rollback, no unreviewed
  // additions). defer is injected at build time by
  // scripts/mobile-entry-assets.mjs; source r21.html carries none.
  // 34 build-injected (10 leaf features + 24 send-path policy/context
  // namespaces from the core-split audit) + 5 already deferred in source
  // r21.html (chat-ui-grayscale, chat-interface-skin,
  // theme-studio-runtime, theme-studio-live, phone_api_monitor)
  // + ios-input-size.js, vite-injected with defer by PR 765: it only
  // registers pointerdown/focusin listeners and raises an already-focused
  // field on run, so defer cannot miss a tap that matters.
  // Parse-time/first-frame scripts must stay synchronous: phone_storage
  // (top-level capture), role-avatar-library, mask,
  // archive-v19-text-snow, couple-ai-card, role_family_cards,
  // live-photo, takeout-request, chat-bubble-optin, chat-layout-details.
  assert.deepEqual([...deferred].sort(),['ai-response-parser.js',
    'builtin-role-speech.js','chat-context-policy.js',
    'chat-fanwai-r21.js','chat-fanwai.js','chat-group-notification-prefs.js',
    'chat-heart-policy.js','chat-history-atomic.js','chat-interface-skin.js',
    'chat-message-policy.js','chat-poke-r21.js','chat-role-avatar-request.js',
    'chat-role-context.js','chat-service.js','chat-time-settings.js',
    'chat-tts.js','chat-ui-grayscale.js','couple-ai-invitation.js',
    'group-chat-policy.js','group-governance.js','image-generation.js',
    'ios-input-size.js',
    'local-role-speech.js','media-repository.js','memory_recall.js',
    'moments-chat-action.js','phone_api.js','phone_api_monitor.js',
    'phone_context.js','phone_stream.js','r21-photo-turn.js',
    'role-life-sync.js','role-public-timeline.js','role-sticker-library.js',
    'role-worldbook-bindings.js','rp-default-protocol.js',
    'theme-studio-live.js','theme-studio-runtime.js','wallet-ledger.js',
    'worldbook-trigger-policy.js'].sort());
  for(const sync of ['phone_storage.js','role-avatar-library.js','mask.js',
    'archive-v19-text-snow.js','couple-ai-card.js','role_family_cards.js',
    'live-photo.js','takeout-request.js','chat-bubble-optin.js',
    'chat-layout-details.js','chat-v21-chat-runtime.js',
    'chat-v21-bridge.js','chat-v21-p0.js']){
    assert.ok(!deferred.includes(sync),sync+' must stay synchronous');
  }
});

// Core-split cache reuse: APP_SHELL precache entries must be exact URLs
// pages request (SW cache match is exact-URL), with no same-file
// duplicates under stale ?v= values; bridge dynamic clients (loaded
// from ?mao_rev-only URLs that never appear in HTML) are core assets.
test('APP_SHELL entries match page URLs without duplicates',()=>{
  const release=JSON.parse(read('pwa-release.json')).release;
  const sw=read('sw.js');
  const shell=sw.match(/const APP_SHELL = \[([\s\S]*?)\];/)?.[1]||'';
  const entries=[...shell.matchAll(/'([^']+)'/g)].map(m=>m[1]);
  assert.ok(entries.length>100,'APP_SHELL entries '+entries.length);
  assert.equal(new Set(entries).size,entries.length,'duplicate APP_SHELL entries');
  const byPath=new Map();
  for(const entry of entries){
    const path=entry.split('?')[0].replace(/^\.\//,'');
    if(/\.(?:js|css)$/.test(path)){
      assert.ok(entry.includes('mao_rev='+release),entry);
      byPath.set(path,(byPath.get(path)||0)+1);
    }
  }
  // The chat runtime is requested as ?v=life1218 by every page; the
  // precache entry must carry that exact query or it can never hit.
  assert.ok(entries.includes(
    './shared/js/chat-v21-chat-runtime.js?v=life1218&mao_rev='+release));
  for(const dup of ['shared/js/phone/phone_api.js','shared/js/chat-beauty.js',
    'shared/js/phone/chat-message-policy.js','shared/js/phone/phone_storage.js']){
    assert.ok((byPath.get(dup)||0)<=2,dup+' precached '+(byPath.get(dup)||0)+'x');
  }
  const core=sw.match(/const BUILD_CORE_ASSETS = (\[.*?\]);/)?.[1]||'';
  for(const client of ['wallpaper-store.js','chat-beauty.js','haptics.js',
    'beauty-css-live.js','chat-v21-beauty.js','font-loader.js']){
    assert.ok(core.includes('./shared/js/'+client+'?mao_rev='+release),
      'bridge client core asset '+client);
  }
  assert.ok(core.includes('./shared/css/color-mode.css?mao_rev='+release));
});

// WebKit navigation budget: desktop return re-executes every synchronous
// script before first frame. role-life-sync (background sync),
// chat-notifier (unread badges) and call-mini-bar (only with a live call
// session) must stay off that path: inert tags in dist, still release-
// stamped and SW-precached, loaded in order from idle by the loader.
test('desktop non-first-frame scripts idle-load, stamped and precached',()=>{
  const release=JSON.parse(read('pwa-release.json')).release;
  const html=read('index.html');
  const sw=read('sw.js');
  for(const [file,mode] of [['role-life-sync.js','life'],['chat-notifier.js','notifier'],['call-mini-bar.js','call']]){
    const tag=html.match(new RegExp('<script[^>]*'+file.replace('.','\\.')+'[^>]*>'))?.[0]||'';
    assert.ok(tag.includes('type="text/plain"'),file+' inert: '+tag);
    assert.ok(tag.includes('data-mao-idle="'+mode+'"'),file+' mode: '+tag);
    assert.ok(!/\basync\b/.test(tag),file+' no async: '+tag);
    assert.ok(tag.includes('mao_rev='+release),file+' stamped: '+tag);
    assert.ok(sw.includes(file),file+' precached');
  }
  assert.ok(html.includes('requestIdleCallback'),'idle loader present');
  assert.ok(html.includes('mao_call_session'),'live call loads immediately');
  assert.ok(html.includes('MaoRoleLife.resume'),'life resume after idle load');
  // Review remediation: parallel initiation (no onload chain), urgent call
  // first, per-load timeout + failure registry, bounded idle start.
  assert.ok(!html.includes('chain=chain.then'),'no serial onload chain');
  assert.ok(html.includes('s.async=true'),'parallel async initiation');
  assert.ok(html.includes('mode(t)==="call"'),'urgent call initiated first');
  assert.ok(html.includes('__maoIdleLoadFailed'),'load failures registered, not silent');
  assert.ok(html.includes('load(tag,attempt+1)'),'onerror retries once');
  assert.ok(html.includes('setTimeout(start,4000)'),'idle start capped if load is slow');
  // First-frame scripts must not be idle-loaded (visual/account semantics).
  for(const file of ['font-loader','appearance-runtime.js','wallpaper-store.js','native-feel.js','custom-desktop-widgets.js','liquid-glass-controls.js']){
    const tag=html.match(new RegExp('<script[^>]*'+file.replace('.','\\.')+'[^>]*>'))?.[0]||'';
    assert.ok(tag&&!tag.includes('data-mao-idle'),file+' stays on critical path: '+tag);
  }
});
