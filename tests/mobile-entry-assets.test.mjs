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
  // The reviewed leaf-script defer set is exact (no silent rollback, no
  // unreviewed additions). defer is injected at build time by
  // scripts/mobile-entry-assets.mjs; source r21.html carries none.
  // 10 build-injected above + 5 already deferred in source r21.html
  // (chat-ui-grayscale, chat-interface-skin, theme-studio-runtime,
  // theme-studio-live, phone_api_monitor).
  assert.deepEqual([...deferred].sort(),['builtin-role-speech.js','chat-fanwai-r21.js',
    'chat-fanwai.js','chat-interface-skin.js','chat-poke-r21.js','chat-tts.js',
    'chat-ui-grayscale.js','image-generation.js','local-role-speech.js',
    'moments-chat-action.js','phone_api_monitor.js','role-life-sync.js',
    'theme-studio-live.js','theme-studio-runtime.js','wallet-ledger.js'].sort());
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
