/* Group-only settings bound to the existing group, wallpaper and chat stores. */
(function (root) {
  'use strict';
  var hooks = new Map();
  var tiles = new Map();
  function registerTile(tile) {
    if (!tile || !tile.id || !tile.label || !tile.action || tiles.has(tile.id)) return false;
    tiles.set(tile.id, Object.assign({}, tile));
    root.dispatchEvent(new Event('group-settings:tiles'));
    return true;
  }
  [
    ['notice', '群公告', 'M4 5h16v11H9l-5 4z M8 9h8 M8 12h6'],
    ['search', '查找聊天记录', 'M10.5 3a7.5 7.5 0 1 0 0 15a7.5 7.5 0 0 0 0-15 M16 16l5 5'],
    ['background', '背景设置', 'M3 4h18v16H3z M3 17l5-5 4 4 4-5 5 5 M8 8h.01']
  ].forEach(function (entry) {
    registerTile({id: entry[0], action: entry[0], label: entry[1], icon: entry[2]});
  });
  function registerAction(name, onClick) {
    if (hooks.has(name) || typeof onClick !== 'function') return false;
    hooks.set(name, onClick);
    return true;
  }

  function mount(home, openCategory) {
    var gid = new URLSearchParams(location.search).get('id') ||
      new URLSearchParams(location.search).get('roleId');
    var governance = root.GroupGovernance;
    if (!gid || !governance) return;
    var headerBack = document.getElementById('backBtn');
    var dialog = document.createElement('dialog');
    dialog.className = 'group-settings-dialog';
    document.body.appendChild(dialog);
    var live = document.createElement('p');
    live.className = 'group-settings-status';
    live.setAttribute('role', 'status');
    var wallpaper = root.MAOMAOWallpaperStore;
    var bgKey = 'chat_bg_' + gid;
    var selectedAction;
    var activeView = 'home';
    var drawerExpanded = false;
    var displayName = function (member) { return member.nickname || member.name || '成员'; };
    var quick = [
      ['muted', '消息免打扰'], ['pinned', '置顶聊天'], ['savedToContacts', '保存到通讯录']
    ];


    function node(tag, name, className) {
      var el = document.createElement(tag);
      if (name) el.textContent = name;
      if (className) el.className = className;
      return el;
    }
    function button(label, action, target) {
      var el = node('button', label);
      el.type = 'button';
      el.dataset.groupAction = action;
      if (target != null) el.dataset.target = target;
      return el;
    }
    function read(key, fallback) {
      try { return localStorage.getItem(key) ?? fallback; } catch (e) { return fallback; }
    }
    function profile() {
      try { return JSON.parse(read('myProfile', '{}')) || {}; } catch (e) { return {}; }
    }
    function state() {
      var groups;
      try { groups = JSON.parse(read('phone_groups', '[]')); } catch (e) { return null; }
      if (!Array.isArray(groups)) return null;
      var group = groups.find(function (item) {
        return item && String(item.id) === gid && Array.isArray(item.members);
      });
      if (!governance.userIsInGroup(group)) return null;
      group.members = group.members.filter(Boolean);
      return {
        group: group,
        save: function () { return write('phone_groups', JSON.stringify(groups), true); }
      };
    }
    function write(key, value, quiet) {
      try {
        localStorage.setItem(key, value);
        if (localStorage.getItem(key) === value) return true;
      } catch (e) {}
      if (!quiet) report('保存失败，请检查本地存储空间。');
      return false;
    }
    function report(message) {
      live.textContent = message || '';
      var status = dialog.querySelector('[role="status"]');
      if (dialog.open && status) status.textContent = message;
    }
    function apply(action, target, options) {
      var current = state();
      if (!current) return report('群聊已不可用。');
      var result = governance.apply({group: current.group, actorId: '__user',
        action: action, target: target, options: options, save: current.save});
      if (result.ok) {
        dialog.close();
        render();
      }
      report(result.message);
    }
    function setPreference(key, value) {
      var current = state();
      if (!current) return report('群聊已不可用。');
      var group = current.group;
      if (key === 'pinned') {
        if (!write('chat_pin_' + gid, String(value))) { render(); return; }
      } else if(key==='muted') {
        if(!root.MaoGroupNotificationPrefs||!root.MaoGroupNotificationPrefs.save(gid,{muted:value})){render();report('保存失败，请检查本地存储空间。');return;}
      } else {
        group.preferences = Object.assign({}, group.preferences, {[key]: value});
        if (!current.save()) { render(); report('保存失败，请检查本地存储空间。'); return; }
      }
      dialog.close();
      render();
      report('设置已保存。');
    }
    function avatar(url, label) {
      var tile = node('span', '', 'group-home-avatar');
      if((window.PhoneStorage&&typeof PhoneStorage.isRetiredBuiltinAvatar==='function'&&PhoneStorage.isRetiredBuiltinAvatar(url))||/\/assets\/avatar-(?:bunny|cat|cat-dark)\.svg(?:[?#]|$)/i.test(url||''))url='';
      if (/^(?:data:image\/(?:jpeg|png|webp|gif);|https?:\/\/|blob:|\.\.?\/)/i.test(url || '')) {
        var image = node('img');
        image.src = url;
        image.alt = '';
        image.addEventListener('error',function(){image.remove();tile.classList.add('archive-gray-avatar');},{once:true});
        tile.append(image);
      } else tile.classList.add('archive-gray-avatar');
      return tile;
    }
    function row(label, action, value) {
      var item = button('', action);
      item.className = 'group-home-row';
      item.append(node('span', label), node('small', value || '[ VIEW ]'));
      return item;
    }
    function toggle(group, field, label) {
      var prefs = group.preferences || {};
      var pin = field === 'pinned' ? read('chat_pin_' + gid, null) : null;
      var oldPinned = false;
      if (field === 'pinned' && pin === null) {
        try { oldPinned = JSON.parse(read('v21_group_settings_' + gid, '{}'))?.pinned === true; } catch (_) {}
      }
      var notice=field==='muted'&&root.MaoGroupNotificationPrefs?root.MaoGroupNotificationPrefs.read(gid):null;
      var on = field === 'pinned' ? (pin === null ? oldPinned : pin === 'true') :
        field==='muted'&&notice ? notice.muted :
        field === 'showMemberNicknames' ? prefs[field] !== false : prefs[field] === true;
      var item = button('', 'preference', field);
      item.className = 'group-home-toggle' + (field === 'showMemberNicknames' ? ' group-home-row' : '');
      item.setAttribute('role', 'switch');
      item.setAttribute('aria-checked', String(on));
      item.setAttribute('aria-label', label);
      item.append(node('span', label), node('span', '', 'group-home-track'));
      return item;
    }
    // Group-only presentation: keep the data and permission handlers unchanged.
    function render() {
      var current = state();
      if (!current) return;
      if (activeView === 'manage') { selectMembers('manage'); return; }
      var folderState=new Map(Array.from(home.querySelectorAll('.archive-group-folder[data-archive-folder]'),function(d){return [d.dataset.archiveFolder,d.open];}));
      var group = current.group;
      var canManage = governance.rank(group, '__user') >= 2;
      var name = group.name || '未命名群聊';
      var me = profile();

      // R21 keeps the group portrait, shared cover and personal chat wallpaper distinct.
      var cover = button('', 'cover');
      cover.className = 'group-home-cover';
      cover.setAttribute('aria-label', '管理群图片');
      var photo = node('img', '', 'group-home-photo');
      photo.alt = '';
      photo.hidden = true;
      function usePhoto(url) {
        if (typeof url !== 'string' ||
          !/^(?:data:image\/(?:jpeg|jpg|png|webp|gif);|https?:\/\/|blob:|\.{1,2}\/)/i.test(url)) return;
        photo.src = url;
        photo.hidden = false;
        cover.classList.add('has-photo');
      }
      var covers = ['snow', 'forest', 'ridge'];
      var selectedCover = covers.includes(group.archiveCover);
      usePhoto('./assets/r21-' + (selectedCover ? group.archiveCover : 'snow') + '.jpg');
      photo.addEventListener('error',function(){photo.hidden=true;cover.classList.remove('has-photo');});
      cover.append(photo);
      if (!selectedCover && wallpaper && typeof wallpaper.getByKey === 'function') {
        Promise.resolve(wallpaper.getByKey(bgKey)).then(function (url) {
          if (typeof url === 'string' && /^data:image\//i.test(url)) usePhoto(url);
        }).catch(function () {});
      }

      var identity = button('', 'name');
      identity.className = 'group-home-identity';
      var groupPortrait=avatar(group.avatar, name);
      groupPortrait.classList.add('archive-group-portrait');
      var groupIdLabel=node('span','G:'+gid,'archive-group-id');
      var portraitFrame=node('span','','archive-group-portrait-frame');portraitFrame.append(groupIdLabel,groupPortrait);
      var identityText=node('span','','archive-group-identity-text');identityText.append(node('span',name,'group-home-name'),node('small',(group.members.length+1)+' MEMBERS','group-home-count'));
      identity.append(portraitFrame,identityText);

      var expand = button('', 'expand');
      expand.className = 'group-home-expand';
      expand.setAttribute('aria-controls', 'groupHomeDrawer');
      expand.setAttribute('aria-expanded', String(drawerExpanded));
      var chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      chevron.setAttribute('viewBox', '0 0 24 24');
      chevron.setAttribute('aria-hidden', 'true');
      var stroke = document.createElementNS(chevron.namespaceURI, 'path');
      stroke.setAttribute('d', 'm6 9 6 6 6-6');
      chevron.append(stroke);
      expand.append(node('span','MEMBERS','archive-group-members-label'),node('span',String(group.members.length+1).padStart(2,'0'),'group-home-expand-label'),node('span','+','archive-group-fold'));

      var drawer = node('div', '', 'group-home-drawer' + (drawerExpanded ? ' is-expanded' : ''));
      drawer.id = 'groupHomeDrawer';
      drawer.setAttribute('aria-hidden', 'false');
      var inside = node('div', '', 'group-home-drawer-inner');

      // One horizontal strip: member portraits followed immediately by dashed +/- tiles.
      var memberRow = node('div', '', 'group-home-members');
      memberRow.setAttribute('aria-label', '群成员');
      memberRow.tabIndex = 0;
      var members = [{name: (group.preferences || {}).myNickname || me.nickname || me.name || '我',
        avatar: me.avatar, id: '__user'}].concat(group.members);
      members.forEach(function (member,index) {
        var label = displayName(member);
        var item = button('', member.id === '__user' ? 'myNickname' : 'member', member.id);
        item.className = 'group-home-member';
        item.append(node('small',String(index+1).padStart(2,'0'),'archive-member-number'),avatar(member.avatar, label), node('span', label));
        memberRow.append(item);
      });
      var memberActions=node('div','','archive-group-member-actions');
      memberActions.inert=!drawerExpanded;
      memberActions.setAttribute('aria-hidden',String(!drawerExpanded));
      [['invite','[ + INVITE ]','邀请'],['remove','[ − REMOVE ]','移除']].forEach(function(entry){
        var item=button(entry[1],entry[0]);item.disabled=!canManage;item.setAttribute('aria-label',entry[2]+'成员');memberActions.appendChild(item);
      });
      inside.append(memberRow,memberActions);drawer.append(inside);
      function folder(i,cn,en,open){
        var d=node('details','','archive-group-folder');d.dataset.archiveFolder=i||'manage';d.open=folderState.has(d.dataset.archiveFolder)?folderState.get(d.dataset.archiveFolder):!!open;
        var summary=node('summary'),title=node('span','','archive-group-folder-title');
        title.append(node('small',i),node('span',cn),node('small',en));summary.append(title,node('span','+','archive-group-fold'));
        var body=node('div','','archive-group-folder-body');d.append(summary,body);return {d:d,body:body};
      }
      function numbered(parent,control,i){control.dataset.archiveIndex=String(i).padStart(2,'0');parent.appendChild(control);}
      var settingsLabel=node('div','','archive-group-section-label');settingsLabel.append(node('span','SETTINGS'));
      var system=button('SYSTEM','legacy');system.className='archive-group-system';settingsLabel.append(system);
      var groupFolder=folder('01','群资料','GROUP',true),notifyFolder=folder('02','通知','NOTIFY'),archiveFolder=folder('03','归档','ARCHIVE'),playFolder=folder('04','群聊玩法','GROUP PLAY');
      numbered(groupFolder.body,row('群聊名称','name',name),1);
      numbered(groupFolder.body,row('群公告','notice','[ VIEW ]'),2);
      numbered(groupFolder.body,row('我在本群的昵称','myNickname',(group.preferences||{}).myNickname||'未设置'),3);
      numbered(groupFolder.body,row('群成员管理','manage','[ VIEW ]'),5);
      numbered(groupFolder.body,row('群备注','alias',read('chat_group_alias_'+gid,'')||'未填写'),6);
      numbered(groupFolder.body,toggle(group,'showMemberNicknames','显示成员昵称'),7);
      numbered(groupFolder.body,toggle(group,'savedToContacts','保存到通讯录'),8);
      numbered(notifyFolder.body,toggle(group,'pinned','置顶聊天'),1);
      numbered(notifyFolder.body,toggle(group,'muted','消息免打扰'),2);
      numbered(archiveFolder.body,row('查找聊天记录','search','[ SEARCH ]'),1);
      numbered(archiveFolder.body,row('聊天背景','background','[ WALLPAPER ]'),3);
      var handled=new Set(['notice','search','background']);var next=7;
      tiles.forEach(function(tool){
        if(handled.has(tool.id)||(tool.visible&&!tool.visible(group)))return;
        var item=button('',tool.action,tool.id);item.className='group-home-row';
        item.append(node('span',tool.label),node('small','[ VIEW ]'));numbered(archiveFolder.body,item,next++);
      });
      numbered(archiveFolder.body,row('导出与清理聊天记录','legacy','[ VIEW ]'),9);
      numbered(playFolder.body,row('群聊机制','advanced','[ VIEW ]'),1);
      ['owner','members','memory','games'].forEach(function(key,i){
        if(key==='owner'&&String(group.ownerId||'__user')!=='__user')return;
        var labels={owner:'群主与权限',members:'成员资料与发言',memory:'群聊记忆',games:'游戏与活动'};
        var link=node('a','','group-home-row');link.href='group-play.html?id='+encodeURIComponent(gid)+'&category='+key;
        link.append(node('span',labels[key]),node('small','[ VIEW ]'));numbered(playFolder.body,link,i+2);
      });
      var folderRoot=node('div','','archive-group-settings');
      folderRoot.append(settingsLabel,groupFolder.d,notifyFolder.d,archiveFolder.d,playFolder.d);
      var manage=folder('','[ MANAGE ]','',false);numbered(manage.body,row('更多群管理','legacy','[ VIEW ]'),1);folderRoot.appendChild(manage.d);
      home.replaceChildren(cover, identity, expand, drawer, folderRoot, live);
    }
    function show(label, items) {
      var heading = node('h2', label);
      var status = node('p', '', 'group-settings-status');
      status.setAttribute('role', 'status');
      dialog.replaceChildren(heading, ...items, status, button('[ CLOSE ]', 'close'));
      if (!dialog.open) dialog.showModal();
    }
    function edit(label, value, limit, save, readonly) {
      var form = node('form');
      var input = node(label === '群公告' ? 'textarea' : 'input');
      input.setAttribute('aria-label', label);
      input.value = value || '';
      input.maxLength = limit;
      input.readOnly = !!readonly;
      form.append(input);
      if (!readonly) {
        var submit = node('button', '保存');
        submit.type = 'submit';
        form.append(submit);
        form.addEventListener('submit', function (event) { event.preventDefault(); save(input.value.trim()); });
      }
      show(label, [form]);
    }
    function selectMembers(mode, id) {
      var current = state();
      if (!current) return;
      var group = current.group;
      var canManage = governance.rank(group, '__user') >= 2;
      var all = group.members;
      if (mode === 'invite') {
        var pool;
        try { pool = JSON.parse(read('ai_custom_characters', '[]')); } catch (e) { pool = []; }
        all = (Array.isArray(pool) ? pool : []).filter(function (r) {
          return r && r.id != null && !group.members.some(function (m) { return String(m.id) === String(r.id); });
        });
        selectedAction = all;
      }
      if (id) all = all.filter(function (member) { return String(member.id) === id; });
      var list = node('div', '', 'group-dialog-members');
      all.forEach(function (member) {
        var item = node('section', '', 'group-dialog-member');
        var label = displayName(member);
        var isOwner = String(group.ownerId || '__user') === String(member.id);
        var muted = governance.isMuted(member);
        var admin = governance.isAdmin(member);
        var meta = isOwner ? '群主' : admin ? '管理员' : '成员';
        item.append(avatar(member.avatar, label), node('strong', label));
        if (mode !== 'invite') item.append(node('small', meta + (muted ? ' · 禁言中' : '')));
        if (canManage && !isOwner) {
          if (mode === 'invite') item.append(button('邀请', 'invite-confirm', member.id));
          else if (mode === 'remove') {
            var remove = button('移除', 'remove-review', member.id);
            remove.disabled = group.members.length <= 1;
            item.append(remove);
          } else {
            item.append(button(admin ? '取消管理员' : '设为管理员', admin ? 'demote' : 'promote', member.id),
              button(muted ? '解除禁言' : '禁言', muted ? 'unmute' : 'mute', member.id));
          }
        }
        list.append(item);
      });
      if (!list.children.length) list.append(node('p', mode === 'invite' ? '暂无可邀请的角色。' : '暂无成员。'));
      if (mode === 'manage') {
        activeView = 'manage';
        var back = button('返回群聊设置', 'home');
        back.className = 'group-home-row';
        home.replaceChildren(back, node('h2', '群组管理'), list, live);
      } else show({invite:'邀请成员',remove:'移除成员',member:'成员资料'}[mode], [list]);
    }
    async function chooseImage(kind) {
      var current = state();
      if (!current || kind === 'avatar' && governance.rank(current.group, '__user') < 2)
        return report('没有修改群头像的权限。');
      var file = node('input');
      file.type = 'file';
      file.accept = 'image/*';
      file.setAttribute('aria-label', '选择图片');
      file.addEventListener('change', async function () {
        if (!file.files[0]) return;
        file.disabled = true;
        var imageUrl;
        try {
          imageUrl = URL.createObjectURL(file.files[0]);
          var image = new Image();
          image.src = imageUrl;
          await image.decode();
          var scale = Math.min(1, (kind === 'avatar' ? 200 : 960) / Math.max(image.naturalWidth, image.naturalHeight));
          var canvas = node('canvas');
          canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
          canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
          var data = canvas.toDataURL('image/jpeg', .72);
          var latest = state();
          if (!latest) return report('群聊已不可用。');
          if (kind === 'avatar') {
            if (governance.rank(latest.group, '__user') < 2) return report('没有修改群头像的权限。');
            latest.group.avatar = data;
            if (!latest.save()) return report('群头像保存失败。');
          } else if (!wallpaper || !await wallpaper.saveByKey(bgKey, data)) {
            return report('群背景保存失败。');
          }
          dialog.close();
          render();
          report('图片已更新。');
        } catch (error) { report('图片处理失败，请换一张图片。'); }
        finally { if (imageUrl) URL.revokeObjectURL(imageUrl); file.disabled = false; }
      });
      show(kind === 'avatar' ? '群头像' : '群背景', [file].concat(kind === 'background' && wallpaper ? [button('恢复默认背景', 'reset-background')] : []));
    }
    var handlers = {
      close: function () { dialog.close(); },
      cover: function () {
        var current = state();
        if (!current) return;
        var changeAvatar = button('更换群头像', 'avatar');
        changeAvatar.disabled = governance.rank(current.group, '__user') < 2;
        var actions = [changeAvatar, button('更换群背景', 'background')];
        if (governance.rank(current.group, '__user') >= 3) actions.push(button('更换群封面', 'cycle-cover'));
        show('群图片', actions);
      },
      expand: function () {
        drawerExpanded = !drawerExpanded;
        var drawer = home.querySelector('#groupHomeDrawer');
        var trigger = home.querySelector('[data-group-action="expand"]');
        if (!drawer || !trigger) { render(); return; }
        drawer.classList.toggle('is-expanded', drawerExpanded);
        drawer.setAttribute('aria-hidden','false');
        drawer.removeAttribute('inert');
        var actions=drawer.querySelector('.archive-group-member-actions');
        if(actions){actions.inert=!drawerExpanded;actions.setAttribute('aria-hidden',String(!drawerExpanded));}
        trigger.setAttribute('aria-expanded', String(drawerExpanded));
        // The count remains the real member total; the + glyph rotates via aria-expanded.
        var strip = drawer.querySelector('.group-home-members');
        if (strip) strip.tabIndex = 0;
      },
      preference: function (id, target) { setPreference(id, target.getAttribute('aria-checked') !== 'true'); },
      name: function () {
        var current = state();
        if (current) edit('群组名称', current.group.name, 20, function (value) { apply('rename', value); },
          governance.rank(current.group, '__user') < 2);
      },
      alias: function () {
        var key = 'chat_group_alias_' + gid;
        edit('备注', read(key, ''), 40, function (value) {
          if (write(key, value)) { dialog.close(); render(); report('群备注已保存。'); }
        });
      },
      notice: function () {
        var current = state();
        if (!current) return;
        var key = 'chat_group_notice_' + gid;
        edit('群公告', read(key, ''), 500, function (value) {
          var latest = state();
          if (!latest || governance.rank(latest.group, '__user') < 2) return report('没有编辑群公告的权限。');
          if (write(key, value)) { dialog.close(); report('群公告已保存。'); }
        }, governance.rank(current.group, '__user') < 2);
      },
      myNickname: function () {
        var current = state();
        if (current) edit('我在群组的昵称', (current.group.preferences || {}).myNickname,
          20, function (value) { setPreference('myNickname', value); });
      },
      invite: function () { selectMembers('invite'); },
      remove: function () { selectMembers('remove'); },
      manage: function () { selectMembers('manage'); },
      home: function () { activeView = 'home'; render(); },
      member: function (id) { selectMembers('member', id); },
      'invite-confirm': function (id) { apply('invite', id, {roles: selectedAction}); },
      'remove-review': function (id) {
        var current = state();
        var member = current && governance.findMember(current.group, id);
        if (member) show('移除 ' + displayName(member) + '？', [node('p', '聊天记录会保留。'), button('确认移除', 'remove-confirm', id)]);
      },
      'remove-confirm': function (id) { apply('remove', id); },
      promote: function (id) { apply('promote', id); },
      demote: function (id) { apply('demote', id); },
      mute: function (id) { apply('mute', id); },
      unmute: function (id) { apply('unmute', id); },
      avatar: function () { chooseImage('avatar'); },
      'cycle-cover': function () {
        var current = state();
        if (!current || governance.rank(current.group, '__user') < 3) return;
        var covers = ['snow', 'forest', 'ridge'];
        current.group.archiveCover = covers[(Math.max(0, covers.indexOf(current.group.archiveCover)) + 1) % covers.length];
        if (!current.save()) return report('群封面未保存');
        dialog.close();
        render();
      },
      background: function () {
        if (!state()) return;
        if (dialog.open) return chooseImage('background');
        location.href = 'chat-settings.html?roleId=' + encodeURIComponent(gid) + '&groupOptions=1&wallpaper=1';
      },
      'reset-background': async function () {
        try {
          if (!state() || !await wallpaper.removeByKey(bgKey)) return report('背景恢复失败。');
          dialog.close(); render(); report('已恢复默认背景。');
        } catch (error) { report('背景恢复失败。'); }
      },
      search: function () { location.href = 'chat-search.html?roleId=' + encodeURIComponent(gid); },
      legacy: function () { location.href = 'chat-settings.html?roleId=' + encodeURIComponent(gid) + '&groupOptions=1'; },
      advanced: function () { openCategory(); }
    };
    function onClick(event) {
      var target = event.target.closest('[data-group-action]');
      if (!target || target.disabled) return;
      var action = target.dataset.groupAction;
      var handler = hooks.get(action) || handlers[action];
      if (typeof handler === 'function') handler(target.dataset.target, target, {groupId:gid, render:render, apply:apply});
    }
    if (headerBack) headerBack.addEventListener('click', function (event) {
      if (activeView !== 'manage') return;
      event.stopImmediatePropagation();
      activeView = 'home';
      render();
    }, true);
    home.addEventListener('click', onClick);
    dialog.addEventListener('click', onClick);
    root.addEventListener('group-settings:tiles', render);
    root.addEventListener('storage', function (event) {
      // Physical keys carry the account-scope prefix (twice for ordinary
      // accounts until the rescue migration lands); decode through the
      // shared policy helper so cross-tab group/pin changes refresh now
      // instead of waiting for pageshow. Fall back to the raw key only if
      // an older cached policy script has no decoder yet.
      var policy = root.ChatMessagePolicy;
      var key = policy && policy.decodeScopedStorageKey
        ? policy.decodeScopedStorageKey(event && event.key) : event && event.key;
      if (key === 'phone_groups' || key === 'chat_pin_' + gid) render();
    });
    render();
    // Open only the existing permission-checked notice viewer for a live member.
    if (new URLSearchParams(location.search).get('archiveNotice') === '1' && state()) {
      var url = new URL(location.href);url.searchParams.delete('archiveNotice');
      history.replaceState(history.state,'',url.href);
      handlers.notice();
    }
  }

  root.GroupSettingsHome = Object.freeze({mount:mount, registerAction:registerAction, registerTile:registerTile});
})(window);
