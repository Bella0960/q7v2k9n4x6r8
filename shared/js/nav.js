/* 悬浮胶囊底部导航 - 自动注入 + 自动高亮 */
(function () {
    // 从当前脚本位置推导站点根目录，兼容 GitHub Pages 的 /MAOMAO/ 子路径。
    var navScript = document.currentScript;
    var appBase = navScript ? new URL('../../', navScript.src).pathname : '/';
    // 不注入导航的页面（手机桌面、聊天详情、设置页、编辑资料、记忆空间、角色管理）
    var SKIP_PAGES = ['index.html', 'chat-detail.html', 'settings.html', 'edit-profile.html', 'memory.html', 'characters.html', 'games/games.html', 'cafe/cafe.html', 'shake.html'];
    var path = location.pathname.toLowerCase();
    // 咖啡馆是独立经营界面：无论通过 cafe/cafe.html、目录路由或带部署前缀访问，
    // 都不应出现聊天模块的悬浮底部导航。
    var pathParts = path.split('/').filter(Boolean);
    var currentPage = pathParts.length ? pathParts[pathParts.length - 1] : '';
    var isCafePage = pathParts.indexOf('cafe') !== -1 || currentPage === 'cafe.html';
    if (isCafePage) {
        document.querySelectorAll('.floating-nav, .bottom-nav, .chat-bottom-bar').forEach(function (el) {
            el.remove();
        });
        return;
    }
    for (var i = 0; i < SKIP_PAGES.length; i++) {
        if (path.endsWith('/' + SKIP_PAGES[i])) return;
    }

    if (document.querySelector('.archive-v19-rootnav')) return;

    // Tab 配置（key 用于高亮匹配，href 为跳转目标）
    var TABS = [
        {
            key: 'chat',
            label: '聊天',
            href: appBase + 'chat/v21/home.html',
            svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>',
            badge: false
        },
        {
            key: 'contacts',
            label: '联系人',
            href: appBase + 'chat/v21/r21.html?page=contacts',
            svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
            badge: false
        },
        {
            key: 'moments',
            label: '空间',
            href: appBase + 'chat/v21/r21.html?page=moments',
            svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>',
            badge: false
        },
        {
            key: 'profile',
            label: '我的',
            href: appBase + 'chat/v21/r21.html?page=me',
            svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
            badge: false
        }
    ];

    // Archive V19 owner decision: the four chat roots never instantiate the old bottom dock.
    var archiveRoot = TABS.find(function(t){return path===t.href.toLowerCase();});
    if(archiveRoot) {
        document.querySelectorAll('.floating-nav,.bottom-nav,.chat-bottom-bar').forEach(function(el){el.remove();});
        var archiveShell=document.querySelector('.phone-mockup');
        if(!archiveShell)return;
        document.body.classList.add('archive-v19-root');
        var archiveStyle=document.createElement('style');
        archiveStyle.id='archive-v19-rootnav-style';
        archiveStyle.textContent=`
          body.archive-v19-root .phone-mockup>.status-bar{display:none!important}
          body.archive-v19-root .phone-mockup>.archive-v19-rootnav{position:relative;inset:auto;box-sizing:border-box;width:100%;padding:calc(9px + env(safe-area-inset-top,0px)) 25px 0;display:flex;align-items:center;justify-content:space-between;gap:9px;min-height:53px;flex-shrink:0;background:transparent;border:0;z-index:20}
          .archive-v19-rootnav .archive-tabs,.archive-v19-rootnav .archive-actions{display:flex;align-items:center;gap:12px;min-width:0}
          .archive-v19-rootnav .archive-tab,.archive-v19-rootnav .archive-action{font:9px 'Courier New',monospace;letter-spacing:1px;color:#999;position:relative;display:inline-flex;align-items:center;justify-content:center;min-height:44px;min-width:44px;box-sizing:border-box;white-space:nowrap;padding:0;border:0;border-radius:0;background:transparent;text-decoration:none}
          .archive-v19-rootnav .archive-tab[aria-current="page"]{color:#111;font-weight:bold}
          .archive-v19-rootnav .archive-tab[aria-current="page"]:after{content:'';position:absolute;bottom:1px;left:50%;transform:translateX(-50%);width:3px;height:3px;border-radius:50%;background:currentColor}
          .archive-v19-rootnav .archive-actions{gap:8px}
          .archive-v19-rootnav .archive-action{color:#333;text-decoration:underline;text-decoration-color:#ccc;text-underline-offset:4px}
          .archive-v19-rootnav .archive-tab:focus-visible,.archive-v19-rootnav .archive-action:focus-visible{outline:1px solid currentColor;outline-offset:2px}
          /* Keep the live navigation hit areas stable during native-feel transitions. */
          html.nf-hide:has(body.archive-v19-root){transform:none!important}
          @keyframes archiveV19RootFade{from{opacity:.94;transform:none}to{opacity:1;transform:none}}
          html.nf-enter:has(body.archive-v19-root){animation-name:archiveV19RootFade!important}
          .archive-v19-rootnav :is(.archive-tab,.archive-action):active{transform:none!important;opacity:.65}
          .archive-v19-search-overlay{position:absolute;inset:0;z-index:1000;background:rgba(247,247,247,.75);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);opacity:0;visibility:hidden;pointer-events:none;display:flex;justify-content:center;align-items:flex-start;padding:calc(105px + env(safe-area-inset-top,0px)) 0 24px;transition:opacity .35s cubic-bezier(.25,.8,.25,1),visibility .35s;overflow:auto;box-sizing:border-box}
          .archive-v19-search-overlay.active{opacity:1;visibility:visible;pointer-events:auto}
          .archive-v19-search-content{width:85%;max-width:350px;max-height:100%;overflow:auto;scrollbar-width:none;transform:translateY(-20px);transition:transform .4s cubic-bezier(.25,.8,.25,1);padding-bottom:25px;color:#444}
          .archive-v19-search-overlay.active .archive-v19-search-content{transform:none}
          .archive-v19-search-content .sysheader{display:flex;justify-content:space-between;font:8px 'Courier New',monospace;letter-spacing:1.6px;color:#888;border-bottom:1px dashed #d0d0d0;padding-bottom:10px;margin-bottom:20px}
          .archive-v19-search-content #overlaySearch{box-sizing:border-box;width:100%;min-height:44px;font:14px/1.8 'Songti SC','STSong','SimSun',serif;padding:10px 0;border:0;border-bottom:1px solid #aaa;border-radius:0;background:transparent;color:inherit;text-align:center;letter-spacing:1.5px;outline:none}
          .archive-v19-search-content #overlayResults{margin-top:20px}
          .archive-v19-search-content .search-result{width:100%;min-height:44px;display:flex;justify-content:space-between;gap:10px;align-items:baseline;padding:15px 0;border:0;border-bottom:1px dashed #eaeaea;border-radius:0;background:transparent;color:inherit;font:14px 'Songti SC','STSong','SimSun',serif;letter-spacing:1px;text-align:left}
          .archive-v19-search-content .search-result span:first-child{min-width:0;overflow-wrap:anywhere}
          .archive-v19-search-content .search-result span:last-child{font:8px 'Courier New',monospace;color:#999;white-space:nowrap}
          .archive-v19-search-content .list-empty{font:12px/1.8 'Songti SC','STSong','SimSun',serif;color:#777}
          .archive-v19-search-content .close{display:block;margin:32px auto 0;min-height:38px;background:transparent;border:0;color:#888;font:10px 'Courier New',monospace;letter-spacing:2px}
          .archive-v19-search-content :is(button,input):focus-visible{outline:1px solid currentColor;outline-offset:2px}
          @media(prefers-color-scheme:dark){.archive-v19-search-overlay{background:rgba(24,24,24,.75)}.archive-v19-search-content{color:#ddd}.archive-v19-search-content .sysheader,.archive-v19-search-content .close,.archive-v19-search-content .search-result span:last-child,.archive-v19-search-content .list-empty{color:#aaa}.archive-v19-search-content .search-result,.archive-v19-search-content .sysheader{border-bottom-color:#555}}
          @media(prefers-reduced-motion:reduce){.archive-v19-search-overlay,.archive-v19-search-content{transition:none}}
          .archive-v19-add{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;background:rgba(247,247,247,.48);backdrop-filter:blur(15px);-webkit-backdrop-filter:blur(15px)}
          .archive-v19-add-content{width:85%;max-width:350px;padding:0 0 25px;color:#444}
          .archive-v19-add-head{display:flex;justify-content:space-between;border-bottom:1px dashed #d0d0d0;padding-bottom:10px;margin-bottom:20px;font:8px 'Courier New',monospace;letter-spacing:1.6px;color:#888}
          .archive-v19-add-option{display:flex;align-items:center;gap:10px;width:100%;padding:15px 0;border:0;border-bottom:1px dashed #d0d0d0;background:transparent;color:inherit;text-align:left;font:13px 'Songti SC','STSong','SimSun',serif}
          .archive-v19-add-option small{margin-left:auto;font:9px 'Courier New',monospace;color:#999}.archive-v19-add-option b{font:8px 'Courier New',monospace;color:#aaa}
          .archive-v19-add-option:disabled{opacity:.4}.archive-v19-add-close{display:block;margin:32px auto 0;min-height:38px;background:transparent;border:0;color:#888;font:10px 'Courier New',monospace;letter-spacing:2px}
          @media(max-width:430px){body.archive-v19-root .phone-mockup>.archive-v19-rootnav{padding-inline:20px;gap:8px}.archive-v19-rootnav .archive-tabs{gap:clamp(6px,2vw,9px)}.archive-v19-rootnav .archive-actions{gap:8px}.archive-v19-rootnav .archive-tab,.archive-v19-rootnav .archive-action{letter-spacing:.25px}}
          @media(max-width:350px){body.archive-v19-root .phone-mockup>.archive-v19-rootnav{padding-inline:15px;gap:6px}.archive-v19-rootnav .archive-tabs,.archive-v19-rootnav .archive-actions{gap:5px}.archive-v19-rootnav .archive-tab,.archive-v19-rootnav .archive-action{font-size:8px;letter-spacing:0}}
          html.dark .archive-v19-rootnav .archive-tab[aria-current="page"],html.dark .archive-v19-rootnav .archive-action{color:#eee}
          @media(prefers-color-scheme:dark){.archive-v19-add{background:rgba(24,24,24,.7)}.archive-v19-add-content{color:#eee}}
        `;
        document.head.appendChild(archiveStyle);
        var nav=document.createElement('header');nav.className='archive-v19-rootnav';nav.setAttribute('aria-label','聊天档案导航');
        var tabs=document.createElement('nav');tabs.className='archive-tabs';
        var names={chat:'CHATS',contacts:'CONTACTS',moments:'MOMENTS',profile:'ME'};
        TABS.forEach(function(t){var a=document.createElement('a');a.className='archive-tab';a.href=t.href;a.dataset.archiveNavKey=t.key;a.textContent=names[t.key];a.setAttribute('aria-label',t.label);if(t===archiveRoot)a.setAttribute('aria-current','page');tabs.appendChild(a);});
        var actions=document.createElement('div');actions.className='archive-actions';
        function action(label,fn){var b=document.createElement('button');b.type='button';b.className='archive-action';b.textContent=label;b.addEventListener('click',fn);actions.appendChild(b);}
        function openGroup(){
            var button=document.getElementById('silverGroupEntryBtn');
            if(button){button.click();return;}
            location.href=TABS[0].href+'?archiveAction=new-group';
        }
        function openAdd(contactChoices){
            if(document.querySelector('.archive-v19-add'))return;
            var overlay=document.createElement('div');overlay.className='archive-v19-add';
            var content=document.createElement('section');content.className='archive-v19-add-content';content.setAttribute('role','dialog');content.setAttribute('aria-modal','true');content.setAttribute('aria-label','ACTION');
            var heading=document.createElement('div');heading.className='archive-v19-add-head';heading.innerHTML=contactChoices===true?'<span>NEW CONTACT</span><span>SELECT 01–02</span>':'<span>ACTION</span><span>SELECT 01–03</span>';content.appendChild(heading);
            function close(){overlay.remove();document.removeEventListener('keydown',escape);}
            function escape(e){if(e.key==='Escape')close();}
            function option(cn,en,num,fn,disabled){var b=document.createElement('button');b.type='button';b.className='archive-v19-add-option';var a=document.createElement('span');a.textContent=cn;var small=document.createElement('small');small.textContent=en;var idx=document.createElement('b');idx.textContent=num;b.append(a,small,idx);b.disabled=!!disabled;b.addEventListener('click',function(){close();fn();});content.appendChild(b);}
            function realOwner(){return window.MAOMAORealChatList&&typeof window.MAOMAORealChatList.owner==='function'&&window.MAOMAORealChatList.owner();}
            function openRoleManager(){var manage=document.getElementById('goManageRole');if(manage)manage.click();else location.href=appBase+'worldbook/characters/characters.html?from=contacts';}
            if(contactChoices===true){
                option('添加角色与人设','PERSONA','01',openRoleManager);
                option('添加真人好友','IDENTITY CHECK','02',function(){if(realOwner())location.href=appBase+'chat/contacts/real-friends.html';},!realOwner());
            }else{
                option('新建联系人','NEW CONTACT','01',function(){openAdd(true);});
                option('发起群聊','NEW GROUP','02',openGroup);
                option('扫一扫','SCAN QR','03',function(){if(realOwner())location.href=appBase+'chat/contacts/scan-friend.html';},!realOwner());
            }
            var done=document.createElement('button');done.className='archive-v19-add-close';done.type='button';done.textContent='[ CLOSE ]';done.addEventListener('click',close);content.appendChild(done);
            overlay.appendChild(content);overlay.addEventListener('click',function(e){if(e.target===overlay)close();});document.body.appendChild(overlay);document.addEventListener('keydown',escape);
        }
        // Use the same scoped storage and real destinations as the existing chat pages.
        // Never enumerate storage keys or search decrypted real-peer message content.
        function searchOverlay(trigger){
            if(archiveShell.querySelector('.archive-v19-search-overlay'))return;
            var overlay=document.createElement('div');overlay.className='archive-v19-search-overlay';
            var content=document.createElement('section');content.className='archive-v19-search-content';content.setAttribute('role','dialog');content.setAttribute('aria-modal','true');content.setAttribute('aria-label','SEARCH / ARCHIVE INDEX');
            content.innerHTML='<div class="sysheader"><span>SEARCH</span><span>ARCHIVE INDEX</span></div><input id="overlaySearch" class="quiet-search" type="search" aria-label="搜索档案" placeholder="输入搜索关键词…" autocomplete="off"><div id="overlayResults" aria-live="polite"></div><button type="button" class="close">[ CLOSE ]</button>';
            var input=content.querySelector('#overlaySearch'),results=content.querySelector('#overlayResults'),done=content.querySelector('.close');
            var focusTimer,closed=false,prior=[];
            function accountToken(){
                var scope=window.__MAO_ACCOUNT_SCOPE__,meta=document.querySelector('meta[name="mao-account-id"]');
                var account=meta?String(meta.content||''):'';
                if(scope&&(scope.ready!==true||!scope.accountId||(account&&scope.accountId!==account)))return null;
                if(account&&!scope)return null;
                return JSON.stringify([account,scope?scope.accountId:null]);
            }
            var openedToken=accountToken();
            function current(){return openedToken!==null&&accountToken()===openedToken}
            function array(key){try{var value=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(value)?value:[]}catch(e){return []}}
            function route(path,params){var u=new URL(appBase+path,location.origin);Object.keys(params||{}).forEach(function(k){u.searchParams.set(k,String(params[k]))});return u.href}
            function searchMatches(query){
                if(!current())return [];
                var q=query.trim().toLowerCase(),found=[],seen=new Set();
                function add(title,type,href,key){
                    if(typeof title!=='string'||!title.trim()||!title.toLowerCase().includes(q)||seen.has(key)||found.length>=100)return;
                    seen.add(key);found.push({title:title,type:type,href:href});
                }
                var hidden=new Set(array('hidden_chat_group_ids').map(String));
                var roles=array('ai_custom_characters').filter(function(r){return r&&r.id!=null&&String(r.id)&&typeof r.name==='string'});
                var groups=array('phone_groups').filter(function(g){return g&&g.id!=null&&String(g.id)&&!hidden.has(String(g.id))&&window.GroupGovernance&&window.GroupGovernance.userIsInGroup(g)});
                var ids=new Set();
                roles.forEach(function(r){var id=String(r.id);if(ids.has(id))return;ids.add(id);add(r.name,'CONTACT',route('chat/chat/chat-detail.html',{id:id}),'role:'+id)});
                groups.forEach(function(g){
                    var id=String(g.id);if(ids.has(id))return;ids.add(id);
                    add(String(g.name||'群聊'),'GROUP',route('chat/chat/chat-detail.html',{id:id}),'group:'+id);
                    try{var notice=localStorage.getItem('chat_group_notice_'+id);if(notice)add(notice,'NOTICE',route('chat/chat/group-play.html',{id:id,archiveNotice:'1'}),'notice:'+id)}catch(e){}
                });
                var real=window.MAOMAORealChatList;
                if(real&&typeof real.owner==='function'&&real.owner()&&typeof real.getRows==='function'){
                    var scope=window.__MAO_ACCOUNT_SCOPE__;
                    if(!scope||scope.accountId===real.owner())real.getRows().forEach(function(r){
                        if(r&&/^MAO-[A-Z0-9]{12,24}$/.test(r.id||''))add(r.displayName,'CONTACT',route('chat/contacts/real-chat.html',{peer:r.id}),'peer:'+r.id)
                    });
                }
                var policy=window.ChatMessagePolicy;
                if(policy&&typeof policy.isOnlineSearchIndexVisible==='function'&&typeof policy.isSearchableMessage==='function'){
                    ids.forEach(function(id){
                        var history=array('chat_history_'+id).filter(policy.isOnlineSearchIndexVisible);
                        for(var i=history.length-1;i>=0&&found.length<100;i--){
                            var m=history[i];
                            if(!policy.isSearchableMessage(m))continue;
                            if(m.type==='file'&&m.file&&typeof m.file.name==='string'){
                                add(m.file.name,'FILE',route('chat/chat/chat-detail.html',{id:id,hl:i}),'file:'+id+':'+i);
                            }else{
                                add(policy.getMessageText(m),'MESSAGE',route('chat/chat/chat-detail.html',{id:id,hl:i}),'msg:'+id+':'+i);
                            }
                        }
                    });
                }
                // Diary uses the same current-account storage guard as its own reader.
                if(window.__MAO_ACCOUNT_SCOPE__?.ready===true||/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)){
                    array('maomao_diary_entries_v1').forEach(function(e){if(e&&typeof e.id==='string'&&e.id&&e.date&&typeof e.title==='string')add(e.title,'DIARY',route('diary/diary-v19-hidden-functions-v4.html',{archiveEntry:e.id}),'diary:'+e.id)});
                }
                return current()?found:[];
            }
            function close(restoreFocus){
                if(closed)return;closed=true;clearTimeout(focusTimer);
                document.removeEventListener('keydown',keyboard,true);window.removeEventListener('storage',storage);window.removeEventListener('pagehide',pagehide);
                document.removeEventListener('visibilitychange',visibility);
                prior.forEach(function(p){p.el.inert=p.inert});overlay.remove();
                if(restoreFocus!==false&&trigger&&trigger.isConnected)trigger.focus({preventScroll:true});
            }
            function storage(){if(!current())close(false);else update()}
            function pagehide(){close(false)}
            function visibility(){if(document.visibilityState==='visible')storage()}
            function keyboard(e){
                if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();return}
                if(e.key==='Tab'){
                    var nodes=Array.from(content.querySelectorAll('input,button:not(:disabled)'));
                    var first=nodes[0],last=nodes[nodes.length-1];
                    if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
                    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
                }
            }
            function update(){
                results.replaceChildren();if(!input.value.trim())return;
                if(!current()){close(false);return}
                var matches=searchMatches(input.value);
                if(!matches.length){var empty=document.createElement('p');empty.className='list-empty';empty.textContent='没有匹配的档案。';results.appendChild(empty);return}
                matches.forEach(function(item){
                    var b=document.createElement('button');b.type='button';b.className='search-result';
                    var title=document.createElement('span'),type=document.createElement('span');title.textContent=item.title;type.textContent=item.type;b.append(title,type);
                    b.addEventListener('click',function(){if(!current()){close(false);return}close(false);location.href=item.href});results.appendChild(b);
                });
            }
            if(openedToken===null)return;
            Array.from(archiveShell.children).forEach(function(el){prior.push({el:el,inert:el.inert});el.inert=true});
            overlay.appendChild(content);archiveShell.appendChild(overlay);
            input.addEventListener('input',update);done.addEventListener('click',function(){close()});
            overlay.addEventListener('click',function(e){if(e.target===overlay)close()});
            document.addEventListener('keydown',keyboard,true);window.addEventListener('storage',storage);window.addEventListener('pagehide',pagehide);
            document.addEventListener('visibilitychange',visibility);
            requestAnimationFrame(function(){if(!closed)overlay.classList.add('active')});
            focusTimer=setTimeout(function(){if(!closed&&current())input.focus({preventScroll:true})},300);
        }
        if(archiveRoot.key==='chat'||archiveRoot.key==='contacts'){
            action('[ SEARCH ]',function(event){var input=document.getElementById('searchInput');if(archiveRoot.key==='contacts'&&input){input.focus();return;}searchOverlay(event.currentTarget);});
            action('[ ADD ]',openAdd);
        }else if(archiveRoot.key==='moments'){action('[ NEW ]',function(){var b=document.getElementById('menuPost');if(b)b.click();});}
        else if(archiveRoot.key==='profile'){action('[ SYSTEM ]',function(){location.href=appBase+'settings/settings.html';});}
        nav.append(tabs,actions);archiveShell.prepend(nav);
        if(archiveRoot.key==='chat'&&new URLSearchParams(location.search).get('archiveAction')==='new-group'){
            var launch=function(){var u=new URL(location.href);u.searchParams.delete('archiveAction');history.replaceState(null,'',u.href);openGroup();};
            if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',launch,{once:true});else launch();
        }
    } else {
    if (document.querySelector('.floating-nav')) return;
    // 内联样式（极简毛玻璃 Dock 栏 · 紧凑居中自适应）
    var css = [
        '.floating-nav {',
        '    position: absolute;',
        '    bottom: calc(20px + env(safe-area-inset-bottom, 0px));',
        '    left: 0 !important;',
        '    right: 0 !important;',
        '    width: fit-content !important;',
        '    max-width: calc(100% - 32px);',
        '    margin: 0 auto !important;',
        '    display: flex;',
        '    align-items: center;',
        '    justify-content: center;',
        '    padding: 10px 12px 6px 12px !important;',
        '    gap: 8px !important;',
        '    background: rgba(255, 255, 255, 0.75) !important;',
        '    backdrop-filter: blur(12px) !important;',
        '    -webkit-backdrop-filter: blur(12px) !important;',
        '    border: 1px solid rgba(0, 0, 0, 0.05) !important;',
        '    border-radius: 24px;',
        '    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.05);',
        '    z-index: 500;',
        '}',
        '.nav-tab {',
        '    flex: 0 0 auto !important;',
        '    min-width: 44px;',
        '    min-height: 44px;',
        '    display: flex;',
        '    flex-direction: column;',
        '    align-items: center;',
        '    justify-content: center;',
        '    gap: 2px !important;',
        '    padding: 4px 6px !important;',
        '    border-radius: 999px;',
        '    color: #777777;',
        '    text-decoration: none;',
        '    font-size: 10px !important;',
        '    font-weight: 500;',
        '    line-height: 1;',
        '    white-space: nowrap;',
        '    position: relative;',
        '    transition: color 0.2s ease;',
        '    /* 手机端触摸优化：去掉点按灰光斑、禁止长按选中/呼出菜单、消除双击缩放延迟 */',
        '    -webkit-tap-highlight-color: transparent;',
        '    -webkit-touch-callout: none;',
        '    -webkit-user-select: none;',
        '    user-select: none;',
        '    touch-action: manipulation;',
        '}',
        '/* 图标背后的小圆底（仅选中时显示极淡浅灰圆，不使用大黑块） */',
        '.nav-ico {',
        '    width: 22px;',
        '    height: 22px;',
        '    border-radius: 50%;',
        '    display: flex;',
        '    align-items: center;',
        '    justify-content: center;',
        '    transform-origin: center bottom;',
        '    /* 松开手指：420ms 带过冲的回弹曲线，Q弹感来源 */',
        '    transition: transform 420ms cubic-bezier(0.34, 1.56, 0.64, 1), background 0.2s ease;',
        '}',
        '.nav-ico svg { width: 14px !important; height: 14px !important; display: block; stroke-width: 1.5 !important; }',
        '/* 选中态：图标轻微浮起放大 + 文字加粗变黑 */',
        '.nav-tab.active { color: #111111; font-weight: 700; }',
        '.nav-tab.active .nav-ico { background: rgba(0, 0, 0, 0.06); transform: translateY(-1px) scale(1.06); }',
        '/* 点按态：必须写在 .active 之后（两者优先级相同，靠书写顺序覆盖）。按下快速响应、不带过冲 */',
        '.nav-tab:active .nav-ico,',
        '.nav-tab.is-pressing .nav-ico {',
        '    transform: translateY(-5px) scale(1.12);',
        '    transition: transform 110ms ease-out, background 0.2s ease;',
        '}',
        '.nav-badge {',
        '    position: absolute;',
        '    top: 2px;',
        '    right: calc(50% - 12px);',
        '    width: 6px;',
        '    height: 6px;',
        '    background: rgba(0, 0, 0, 0.35);',
        '    border-radius: 50%;',
        '}'
    ].join('\n');

    var style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);

    // 生成导航 HTML 并根据当前页面高亮
    var tabsHTML = TABS.map(function (t) {
        var isActive = path === t.href.toLowerCase();
        return '<a class="nav-tab' + (isActive ? ' active' : '') + '" href="' + t.href + '"' + (isActive ? ' aria-current="page"' : '') + '>' +
            '<span class="nav-ico">' + t.svg + '</span>' +
            '<span>' + t.label + '</span>' +
            (t.badge ? '<span class="nav-badge"></span>' : '') +
            '</a>';
    }).join('');
    var navHTML = '<nav class="floating-nav" aria-label="底部导航">' + tabsHTML + '</nav>';

    // 删除 chat.html 旧版底部导航
    var oldNav = document.querySelector('.bottom-nav');
    if (oldNav) oldNav.remove();

    // 注入到手机容器（优先 phone-mockup，保证 absolute 定位正确）
    var container = document.querySelector('.phone-mockup');
    if (container) {
        container.insertAdjacentHTML('beforeend', navHTML);
    } else {
        document.body.insertAdjacentHTML('beforeend', navHTML);
    }

    // 手机端触摸反馈：iOS 下 :active 可能延迟重绘，用类名保证按下立刻弹起
    var navEl = document.querySelector('.floating-nav');
    if (navEl) {
        var clearPress = function () {
            var pressed = navEl.querySelectorAll('.is-pressing');
            for (var i = 0; i < pressed.length; i++) pressed[i].classList.remove('is-pressing');
        };
        navEl.addEventListener('touchstart', function (e) {
            var tab = (e.target && e.target.closest) ? e.target.closest('.nav-tab') : null;
            if (!tab) return;
            clearPress(); // 防止多指同时按下时残留
            tab.classList.add('is-pressing');
        }, { passive: true });
        // 监听在 document 上：手指滑出 Dock 后松开也能复位
        document.addEventListener('touchend', clearPress, { passive: true });
        document.addEventListener('touchcancel', clearPress, { passive: true });
    }

    }

    // 注入跨页未读角标 + 顶部消息弹窗模块（它会自己判断是否需要轮询）
    var notifierScript = document.createElement('script');
    notifierScript.src = appBase + 'shared/js/chat-notifier.js?v=20261119scheduled1';
    document.head.appendChild(notifierScript);

    // NPC discovery is opt-in and runs only on foreground chat/Contacts pages.
    // Authenticated MAO pages receive the existing account-scoped storage bootstrap.
    if (currentPage === 'chat.html' || currentPage === 'contacts.html') {
        var npcSocialScript = document.createElement('script');
        npcSocialScript.src = appBase + 'shared/js/phone/npc-social.js?v=20261108i';
        document.head.appendChild(npcSocialScript);
    }
})();
