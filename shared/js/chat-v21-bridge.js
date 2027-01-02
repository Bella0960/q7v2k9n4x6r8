/*
 * R21/R34 原件直接移植桥接层。
 * 只负责：真实只读数据装配、路由、会话状态持久化、桌面返回和视口适配。
 * 不复制/重写原件 CSS 与页面结构；尚未接通的写操作明确提示接口缺口。
 */
(function () {
  'use strict';

  // Pure template/factory definitions are available to either authorized root
  // shell; their definition performs no storage reads, network or DOM mounting.
  function contactRootTemplate(folder, row, members, pic) {
    return `<div class="scroll pad contacts"><div class="contact-directory">${folder('00','通讯录档案','CONTACT INDEX',row('01','添加角色与人设','[ NEW ]',"openPersona(-1)")+row('02','好友申请','[ 02 NEW ]',"go('contactRequests')")+row('03','分组管理','[ GROUPS ]',"go('contactGroups')"))}</div>${['A','R','U'].map(letter=>`<div class="letter">${letter}</div>${members.filter(m=>m[0][0]===letter).map((m,i)=>`<div class="contact"><button class="contact-head" onclick="toggleContact(this)"><span style="position:relative"><span class="index">0${i+1}</span>${pic(m[3],'photo sheet-photo')}</span><span class="info"><span class="name" style="display:block">${m[0]}</span><span class="mono muted">${m[1]} · <span class="role-label">${m[2]==='YOU'?'YOU':'FRIEND'}</span></span></span><span class="mono muted fold-glyph">+</span></button><div class="drawer"><div><div class="contact-actions"><button onclick="openChat('${m[0]}')">[ 发送消息 ]</button><button onclick="viewProfile('${m[0]}')">[ 查看名片 ]</button><button onclick="openPersona(${members.indexOf(m)})">[ 设定人设 ]</button></div></div></div></div>`).join('')}`).join('')}</div>`;
  }
  // Root contacts controller: reuse the signed row template and formal directory
  // projection. No mounting or data reads happen until the caller invokes render.
  function createContactDirectoryRenderer(runtime, escapeHtml, safeImage) {
    // P0-11：通讯录按拼音/英文字母首字母分类；只显示实际存在的分区，
    // 无法识别首字母的名称才归入 #。禁止写死具体联系人姓名。
    var CONTACT_PINYIN_LETTERS = 'ABCDEFGHJKLMNOPQRSTWXYZ';
    var CONTACT_PINYIN_BOUNDARIES = ['阿', '八', '嚓', '哒', '妸', '发', '旮', '哈', '丌', '咔', '垃', '妈', '拿', '噢', '趴', '七', '然', '撒', '他', '挖', '夕', '丫', '匝'];
    var contactPinyinCollator = null;
    try {
      contactPinyinCollator = new Intl.Collator('zh-Hans-CN-u-co-pinyin');
    } catch (_) {
      try { contactPinyinCollator = new Intl.Collator('zh-Hans-CN'); } catch (__) {}
    }
    function initialLetter(name) {
      var raw = String(name == null ? '' : name).trim();
      if (raw && typeof raw.normalize === 'function') raw = raw.normalize('NFKC').trim();
      if (!raw) return '#';
      var first = raw.charAt(0).toUpperCase();
      if (/^[A-Z]$/.test(first)) return first;
      if (contactPinyinCollator && /[\u3400-\u9fff\uf900-\ufaff]/.test(first)) {
        for (var i = 0; i < CONTACT_PINYIN_BOUNDARIES.length; i += 1) {
          if (contactPinyinCollator.compare(first, CONTACT_PINYIN_BOUNDARIES[i]) < 0) {
            return i === 0 ? '#' : CONTACT_PINYIN_LETTERS.charAt(i - 1);
          }
        }
        return 'Z';
      }
      return '#';
    }

    function avatarMarkup(person, extraClass) {
      var image = safeImage(person.avatar);
      return '<div class="photo sheet-photo photo-gray ' + (extraClass || '') + '" data-v21-avatar="' +
        escapeHtml(image) + '" data-v21-fallback="" aria-hidden="true"></div>';
    }

    function contactRow(person, index) {
      var typeLabel = person.type === 'group' ? 'GROUP' : 'FRIEND';
      var handle = person.handle ? escapeHtml(person.handle) + ' · ' : '';
      return '<div class="contact" data-v21-contact="' + escapeHtml(person.id) + '" data-v21-type="' +
        escapeHtml(person.type) + '" data-v21-name="' + escapeHtml(person.name) + '">' +
        '<button class="contact-head" type="button" onclick="toggleContact(this)">' +
        '<span style="position:relative"><span class="index">' + String(index + 1).padStart(2, '0') + '</span>' +
        avatarMarkup(person) + '</span>' +
        '<span class="info"><span class="name" style="display:block">' + escapeHtml(person.name) + '</span>' +
        '<span class="mono muted">' + handle + '<span class="role-label">' + typeLabel + '</span></span></span>' +
        '<span class="mono muted fold-glyph">+</span></button>' +
        '<div class="drawer"><div><div class="contact-actions">' +
        '<button type="button" data-v21-action="chat">[ 发送消息 ]</button>' +
        '<button type="button" data-v21-action="profile">[ 查看资料 ]</button>' +
        '</div></div></div></div>';
    }

    function renderContacts() {
      var root = document.querySelector('#p-contacts .contacts');
      if (!root) return;
      var data = runtime.listContacts();
      var directory = root.querySelector('.contact-directory');
      root.querySelectorAll(':scope > .letter,:scope > .contact,:scope > .list-empty').forEach(function (node) { node.remove(); });

      var people = data.roles.concat(data.groups);
      if (!people.length) {
        root.insertAdjacentHTML('beforeend', '<p class="list-empty">暂无角色或群聊。可先在角色档案中创建。</p>');
        return;
      }

      var groups = new Map();
      people.forEach(function (person) {
        var letter = initialLetter(person.name);
        if (!groups.has(letter)) groups.set(letter, []);
        groups.get(letter).push(person);
      });

      var html = '';
      Array.from(groups.keys()).sort(function (a, b) {
        if (a === '#') return 1;
        if (b === '#') return -1;
        return a < b ? -1 : 1;
      }).forEach(function (letter) {
        html += '<div class="letter">' + escapeHtml(letter) + '</div>';
        groups.get(letter).forEach(function (person, index) {
          html += contactRow(person, index);
        });
      });
      root.insertAdjacentHTML('beforeend', html);

      root.querySelectorAll('[data-v21-avatar]').forEach(function (node) {
        var image = node.getAttribute('data-v21-avatar');
        if (image) node.style.backgroundImage = 'url("' + image.replace(/"/g, '\\"') + '")';
      });
      if (typeof window.syncDrawer === 'function') {
        root.querySelectorAll('.contact').forEach(function (node) { window.syncDrawer(node); });
      }
      try {
        if (typeof window.enableLabelTranslations === 'function') window.enableLabelTranslations(root);
      } catch (_) {}
    }

    return renderContacts;
  }
  function toggleContactRoot(b, queryAll, syncDrawer) {let p=b.parentElement,was=p.classList.contains('open');queryAll('.contact.open').forEach(x=>{x.classList.remove('open');syncDrawer(x)});if(!was)p.classList.add('open');syncDrawer(p)}
  function bindContactRootActions(runtime, showProfile, activeRoot) {
    document.addEventListener('click', function (event) {
      var actionButton = event.target.closest && event.target.closest('[data-v21-action]');
      if (!actionButton) return;
      var row = actionButton.closest('[data-v21-contact]');
      if (!row || (activeRoot && !activeRoot(row))) return;
      var person = {
        id: row.dataset.v21Contact,
        type: row.dataset.v21Type,
        name: row.dataset.v21Name
      };
      var data = runtime.listContacts();
      var full = data.roles.concat(data.groups).find(function (item) { return String(item.id) === String(person.id) && (!activeRoot || item.type === person.type); });
      if (activeRoot && !full) return;
      full = full || person;
      if (actionButton.dataset.v21Action === 'chat') {
        window.v21OpenConversation(full.id, full.type, full.name);
      } else if (actionButton.dataset.v21Action === 'profile') {
        showProfile(full);
      }
    });
  }

  function showContactRootProfile(person, escapeHtml, safeImage) {
    if (!person) return;
    var signature = person.signature || '暂无签名或角色说明。';
    if (typeof window.showOverlay !== 'function') return;
    window.showOverlay(
      '<div class="sysheader"><span>PROFILE</span><span>' + (person.type === 'group' ? 'GROUP' : 'ROLE') + '</span></div>' +
      '<div class="profile-sheet"><span class="photo sheet-photo" data-v21-overlay-avatar></span>' +
      '<div><div class="serif" style="font-size:24px;letter-spacing:2px;margin-bottom:8px">' + escapeHtml(person.name) + '</div>' +
      '<span class="mono muted">' + escapeHtml(person.handle || '') + '</span></div></div>' +
      '<p class="quote" style="font-size:13px;line-height:1.9;border-color:#d0d0d0;margin-bottom:25px">' +
      escapeHtml(signature) + '</p>' +
      '<div class="actions"><button onclick="closeOverlay()">[ CLOSE ]</button>' +
      '<button class="primary" data-v21-profile-chat>[ SEND ]</button></div>'
    );
    var avatarNode = document.querySelector('#overlay [data-v21-overlay-avatar]');
    var image = safeImage(person.avatar);
    if (avatarNode && image) avatarNode.style.backgroundImage = 'url("' + image.replace(/"/g, '\\"') + '")';
    var send = document.querySelector('#overlay [data-v21-profile-chat]');
    if (send) {
      send.addEventListener('click', function () {
        if (typeof window.closeOverlay === 'function') window.closeOverlay();
        window.v21OpenConversation(person.id, person.type, person.name);
      });
    }
  }

  window.MaoRootContacts = Object.freeze({
    template: contactRootTemplate,
    createRenderer: createContactDirectoryRenderer,
    toggle: toggleContactRoot,
    bindActions: bindContactRootActions
  });


  // The owner-approved R21 personal root and formal projection are shared by
  // both authorized shells. Definition alone neither mounts nor reads data.
  function meRootTemplate(label,link,folder,row,pic) { return `<div class="scroll pad"><div class="me-hero"><div class="topline mono muted"><span>ARCHIVE / 01</span><span>EST. 2026</span></div><div class="me-portrait"><button onclick="imageOverlay('una')" style="position:relative;flex-shrink:0"><span class="index">ID:004</span>${pic('una','photo sheet-photo')}<div class="portrait-line"></div></button><div><div class="name">Una.</div><span class="mono muted">@una_04</span><p class="bio">Collecting memories, not things.<span class="sub">静かに、雪のように降り積もる。</span></p></div></div></div><div class="stats me-stats"><div class="stat"><strong>04</strong><small>FRIENDS</small></div><div class="stat"><strong>02</strong><small>MOMENTS</small></div><div class="stat"><strong>03</strong><small>ARCHIVES</small></div></div>${label('SYSTEM ARCHIVE')}<div class="timeline">${link('01','我的收藏','FAVORITES','favorites')}${link('02','黑名单','BLOCKED','blocked')}${link('03','隐私与权限','PRIVACY','privacy')}${link('06','资料库','LIBRARY','library')}${folder('07','个人功能','PERSONAL',row('01','我的主页','[ VIEW ]',"viewProfile('Una')")+row('03','摇一摇','[ VIEW ]',"previewSetting('摇一摇','SHAKE')")+row('04','拍一拍 / 戳一戳','[ EDIT ]',"window.MaoChatPoke.openSettings()"),false,false)}</div><button class="danger" onclick="go('settings')">SYSTEM & SETTINGS</button></div>`; }
  function renderRootMe(runtime,safeImage) {
    var directory = runtime.listContacts();
    var profile = directory.profile;
    var page = document.getElementById('p-me');
    if (!page) return;
    var name = page.querySelector('.me-portrait .name');
    var handle = page.querySelector('.me-portrait .mono');
    var bio = page.querySelector('.me-portrait .bio');
    var avatar = page.querySelector('.me-portrait .sheet-photo');
    if (name) name.textContent = profile.name || '我';
    if (handle) handle.textContent = profile.raw.wechatId || profile.raw.account || profile.raw.wechat_id || '@MAO';
    if (bio) {
      var signature = profile.raw.sign || profile.raw.signature || profile.raw.signatureText || '';
      bio.textContent = signature || '尚未设置个性签名。';
    }
    if (avatar) {
      var image = safeImage(profile.raw.avatar || profile.raw.avatarUrl || profile.raw.portrait);
      if (image) avatar.style.backgroundImage = 'url("' + image.replace(/"/g, '\\"') + '")';
    }
    var stats = page.querySelectorAll('.me-stats .stat strong');
    if (stats[0]) stats[0].textContent = String(directory.roles.length).padStart(2, '0');
    if (stats[1]) stats[1].textContent = String(runtime.listMoments().length).padStart(2, '0');
  }
  function syncRootMeHeader(p,profileNameValue,safeAvatar,profileReader) {
  var me = document.querySelector('#p-me .me-hero .name'); if (me) me.textContent = profileNameValue;
  var mh2 = document.querySelector('#p-me .me-hero .mono.muted'); if (mh2 && p.wechatId) mh2.textContent = p.wechatId;
  var ownPhoto = document.querySelector('#p-me .me-portrait .sheet-photo');
  if (ownPhoto) {
    var ownSource = safeAvatar(p.avatar || p.avatarUrl || p.portrait);
    ownPhoto.style.backgroundImage = ownSource ? 'url(' + JSON.stringify(ownSource) + ')' : 'none';
    var ownPhotoOpening = ownPhoto.closest('button');
    if (ownPhotoOpening && !ownPhotoOpening.hasAttribute('data-mao-own-photo-opening')) {
      ownPhotoOpening.setAttribute('data-mao-own-photo-opening', '');
      ownPhotoOpening.addEventListener('click', function (event) {
        var current = profileReader();
        var src = safeAvatar(current.avatar || current.avatarUrl || current.portrait);
        if (!src || typeof window.imageOverlay !== 'function') return;
        event.stopImmediatePropagation();
        window.imageOverlay('una');
        var photoPreview = document.querySelector('#overlayContent .fullphoto');
        if (!photoPreview) return;
        photoPreview.style.backgroundImage = 'url(' + JSON.stringify(src) + ')';
        photoPreview.setAttribute('data-mao-own-avatar', '');
      }, true);
    }
  }
  }
  function safeRootMeAvatar(value) {
    var src = String(value || '').trim();
    if (!src) return '';
    if (/\/assets\/avatar-(?:bunny|cat|cat-dark)\.svg/i.test(src)) return '';
    try {
      if (window.PhoneStorage && typeof window.PhoneStorage.isRetiredBuiltinAvatar === 'function' &&
          window.PhoneStorage.isRetiredBuiltinAvatar(src)) return '';
    } catch (_) {}
    return /^(data:image\/|https?:\/\/|blob:|\/|\.\.?\/)/i.test(src) ? src : '';
  }
  function showRootMeSelfProfile(p,name,escapeHtml,safeAvatar) {
    window.showOverlay('<div class="sysheader"><span>PROFILE</span><span>LOCAL ACCOUNT</span></div>' +
          '<div class="profile-sheet"><span class="photo small-avatar photo-gray"></span>' +
          '<div><div class="serif" style="font-size:22px;letter-spacing:2px;margin-bottom:6px">' + escapeHtml(name) + '</div>' +
          '<span class="mono muted">' + escapeHtml(p.wechatId || p.account || '本地账号') + '</span></div></div>' +
          '<p class="quote" style="font-size:13px;line-height:1.9;border-color:#d0d0d0">' + escapeHtml(p.sign || p.signature || p.signatureText || '尚未设置个性签名。') + '</p>' +
          '<div class="actions"><button onclick="closeOverlay()">[ CLOSE ]</button></div>');
        var ownSheet = document.querySelector('#overlayContent .profile-sheet');
        var picture=ownSheet&&ownSheet.querySelector('.photo');var src=safeAvatar(p.avatarAvatar||p.avatar||p.avatarUrl);if(picture&&src)picture.style.backgroundImage='url('+JSON.stringify(src)+')';
        if (ownSheet) ownSheet.setAttribute('data-identity', 'self');
  }
  window.MaoRootMe=Object.freeze({template:meRootTemplate,render:renderRootMe,syncHeader:syncRootMeHeader,showSelfProfile:showRootMeSelfProfile,safeAvatar:safeRootMeAvatar});

  // The exact R21 timeline root, formal projection, and visible-only media
  // controller. No private reads or DOM work occur until an owner mounts it.
  function momentRootTemplate(){return `<div class="scroll"><div class="moment-cover"><div class="photo snow"></div><span class="coverstamp">ARCHIVE / 2026</span></div><div class="profile-head"><div class="left"><div style="position:relative"><div class="photo sheet-photo photo-gray"></div></div><div><div class="name">我</div><span class="mono muted" data-moment-handle hidden></span></div></div><div class="stats"><div class="stat"><strong id="postCount">00</strong><small>POSTS</small></div><div class="stat"><strong data-moment-friends>00</strong><small>FRIENDS</small></div></div></div><div class="pad" style="padding-top:0"><div class="mono muted" style="margin-bottom:25px">TIMELINE / NOV 2026</div><div class="timeline" id="postList"></div></div></div>`;}
  function createMomentProjection(runtime,getState,safeImage,getAvatars) {
    function momentDate(value) {
      var date = new Date(Number(value) || Date.now());
      var month = String(date.getMonth() + 1).padStart(2, '0');
      var day = String(date.getDate()).padStart(2, '0');
      return month + '.' + day;
    }

    function momentComments(post) {
      var source = Array.isArray(post.commentList) ? post.commentList :
        (Array.isArray(post.comments) ? post.comments : []);
      return source.map(function (comment, index) {
        if (typeof comment === 'string') {
          var split = comment.indexOf(':');
          return split > 0 ? { id: '', legacyIndex: index, name: comment.slice(0, split), text: comment.slice(split + 1).trim(), own: false } :
            { id: '', legacyIndex: index, name: '', text: comment, own: false };
        }
        return {
          id: comment.id ? String(comment.id) : '',
          legacyIndex: index,
          authorId: comment.authorId || '',
          name: comment.authorName || comment.name || '',
          text: comment.content || comment.text || '',
          image: comment.image || '',
          own: comment.authorId === 'me' || comment.own === true,
          replyToId: comment.replyToId ? String(comment.replyToId) : '',
          replyToName: comment.replyToName || ''
        };
      }).filter(function (comment) { return comment.text || comment.image; });
    }

    function momentLegacyImages(post) {
      // Preserve each original slot/order, including a missing historical blob.
      // The formal timeline renders missing bytes explicitly, never a fake sample.
      var raw = Array.isArray(post.images) && post.images.length ? post.images :
        (post.image || post.imageData ? [post.image || post.imageData] : []);
      return raw.map(function (image) { return typeof image === 'string' && !/^blob:/.test(image) ? image : ''; });
    }

    function mapMoment(post, roleById) {
      var role = roleById.get(String(post.authorId));
      var name = post.author || post.authorName || (role && role.name) || '动态';
      var avatar = safeImage(post.avatar || (role && role.avatar) || '');
      var avatarKey = avatar ? 'v21-avatar:' + String(post.authorId || '') : name;
      var assetIds = Array.isArray(post.imageAssetIds) ? post.imageAssetIds.slice() : [];
      var images = assetIds.length ? [] : momentLegacyImages(post);
      return {
        formalId: String(post.id || ''),
        name: name,
        pic: avatarKey,
        avatar: avatar,
        date: post.date || momentDate(post.time || post.createdAt),
        text: post.content || post.text || '',
        sub: post.sub || post.subtitle || '',
        images: images,
        imageAssetIds: assetIds,
        mediaItemsV1: Array.isArray(post.mediaItemsV1)?post.mediaItemsV1.slice():undefined,
        location: post.location || '',
        visibility: post.visibility || null,
        syncArchive: post.syncArchive,
        authorRole: post.authorRole,
        comments: momentComments(post),
        liked: post.liked === true,
        likeCount: Number(post.likes != null ? post.likes : post.likeCount || 0),
        own: post.authorId === 'me' || post.mine === true || post.own === true || post.byAI === false,
        open: false
      };
    }

    function syncMoments() {
      var state = getState();
      if (!state || !Array.isArray(state.posts)) return;
      var previous = new Map(state.posts.filter(function (p) { return p && p.formalId; }).map(function (p) { return [p.formalId,p]; }));
      var rows = runtime.listMoments().filter(function (post) { return post && post.deletedInV21 !== true; });
      // Take one fresh account-scoped contact snapshot per route render.
      // Each post previously reparsed the full role/group/profile stores.
      // Keep the first matching ID (the previous Array.find semantics).
      var roleById = new Map();
      if (rows.length) runtime.listContacts().roles.forEach(function (role) {
        var id = String(role.id);
        if (!roleById.has(id)) roleById.set(id, role);
      });
      var posts = rows.map(function (post) { return mapMoment(post, roleById); });
      state.posts.splice(0, state.posts.length);
      posts.forEach(function (post) {
        var old = previous.get(post.formalId);
        if (old) ['open','commentText','commentImage','replyTo','replyToId','replyToName'].forEach(function (key) {
          if (old[key] !== undefined) post[key] = old[key];
        });
        state.posts.push(post);
      });
      // Rendering binds the viewport observer; no all-feed photo reads here.
    }

    function paintMomentAvatars() {
      var state = getState();
      if (!state) return;
      document.querySelectorAll('#postList .timeline-item').forEach(function (node, index) {
        var post = state.posts[index];
        var avatar = post && safeImage(post.avatar);
        var avatarNode = node.querySelector('.author .photo');
        if (avatar && avatarNode) {
          avatarNode.style.backgroundImage = 'url("' + avatar.replace(/"/g, '\\"') + '")';
        } else if (avatarNode) {
          var key = getAvatars() && getAvatars().get(String(post && post.pic || ''));
          if (key) avatarNode.style.backgroundImage = 'url("' + String(key).replace(/"/g, '\\"') + '")';
        }
        // Post media are exclusively owned by the timeline viewport observer.
        // Painting avatars must never materialize offscreen legacy photo URLs.
      });
    }
    return Object.freeze({syncMoments:syncMoments,paintMomentAvatars:paintMomentAvatars,date:momentDate});
  }
  function createRootMomentMedia(options){
    var state=options.state,$=options.$,$$=options.$$,photoCss=options.photoCss,showOverlay=options.showOverlay,closeOverlay=options.closeOverlay,closeBtn=options.closeBtn;
    var momentPreviewUrl='',momentVideoUrl='',momentLiveSelection=null,momentPreviewSeq=0;function releaseMomentPreview(){momentPreviewSeq++;momentLiveSelection=null;const v=$('#momentLiveVideo');if(v){v.pause();v.removeAttribute('src');v.load()}if(momentVideoUrl){URL.revokeObjectURL(momentVideoUrl);momentVideoUrl=''}if(momentPreviewUrl){URL.revokeObjectURL(momentPreviewUrl);momentPreviewUrl=''}}
    var momentThumbObserver=null,momentThumbs=new Map(),momentThumbQueue=[],momentThumbRunning=0;
function resetMomentThumbnails(){if(momentThumbObserver){momentThumbObserver.disconnect();momentThumbObserver=null}momentThumbQueue=[];for(const [node,entry] of momentThumbs){entry.visible=false;if(entry.url)URL.revokeObjectURL(entry.url);node.style.backgroundImage='none'}momentThumbs.clear()}
function momentSources(post){if(Array.isArray(post.imageAssetIds)&&post.imageAssetIds.length)return post.imageAssetIds.map((id,i)=>{const item=post.mediaItemsV1?.[i];return {id:String(id||''),live:item?.kind==='livePhoto'&&item.photoAssetId===id&&window.MaoLivePhoto?.descriptor(item.livePhoto)?item.livePhoto:null}});const images=Array.isArray(post.images)&&post.images.length?post.images:(post.image||post.imageData?[post.image||post.imageData]:[]);return images.map(src=>({src:typeof src==='string'&&!/^blob:/.test(src)?src:''}))}
function momentPhotoMarkup(post,index){const items=momentSources(post);if(!items.length)return '';const single=items.length===1;const markup=items.map((v,j)=>`<button class="paperpic moment-photo-slot" data-moment-post="${index}" data-moment-slot="${j}" style="${single?'margin-bottom:12px':''}" aria-label="${v.live?'查看动态照片':'查看图片'} ${j+1}" onclick="openMomentPhoto(${index},${j})"><div class="photo"></div>${v.live?'<span class="live-photo-mark">[ LIVE ]</span>':''}</button>`).join('');return single?markup:`<div class="moment-photo-grid ${items.length===2||items.length===4?'two-cols':''}">${markup}</div>`}
function markMomentMissing(picture){const button=picture.parentElement;button.dataset.missing='true';picture.textContent='图片不可用';picture.style.backgroundImage='none'}
function setMomentPhoto(picture,src){if(!src){markMomentMissing(picture);return}const css=photoCss(src);if(css==='none'){markMomentMissing(picture);return}picture.parentElement.removeAttribute('data-missing');picture.textContent='';picture.style.backgroundImage=css}
function runMomentThumbQueue(){while(momentThumbRunning<2&&momentThumbQueue.length){const entry=momentThumbQueue.shift();if(!entry.visible||entry.busy||entry.url||!momentThumbs.has(entry.node))continue;entry.busy=true;momentThumbRunning++;Promise.resolve(window.MaoV21Chat?.momentImageBlob(entry.id)).then(blob=>{if(!entry.visible||!momentThumbs.has(entry.node)||momentThumbs.get(entry.node)!==entry||state.page!=='moments'||document.hidden||!scopeReady())return;if(!blob){markMomentMissing(entry.node);return}entry.url=URL.createObjectURL(blob);setMomentPhoto(entry.node,entry.url)}).catch(()=>{if(entry.visible&&momentThumbs.get(entry.node)===entry)markMomentMissing(entry.node)}).finally(()=>{entry.busy=false;momentThumbRunning--;runMomentThumbQueue()})}}
function bindMomentPhotos(){if(state.page!=='moments'||document.hidden||!scopeReady())return;resetMomentThumbnails();const scroll=$('#p-moments .scroll');if(!scroll)return;momentThumbObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(changes=>{for(const change of changes){const node=change.target.querySelector('.photo'),entry=momentThumbs.get(node);if(!entry)continue;entry.visible=change.isIntersecting;if(!entry.visible){if(entry.url){URL.revokeObjectURL(entry.url);entry.url=''}node.style.backgroundImage='none';if(!entry.id&&entry.src)node.parentElement.removeAttribute('data-missing');continue}if(entry.id){if(!entry.url&&!entry.busy)momentThumbQueue.push(entry)}else setMomentPhoto(node,entry.src)}runMomentThumbQueue()},{root:scroll,threshold:0.01}):null;for(const button of $$('#postList .moment-photo-slot')){const picture=button.querySelector('.photo'),post=state.posts[Number(button.dataset.momentPost)],source=post&&momentSources(post)[Number(button.dataset.momentSlot)];if(!source)continue;const entry={...source,node:picture,visible:false,busy:false,url:''};momentThumbs.set(picture,entry);if(momentThumbObserver)momentThumbObserver.observe(button);else if(button.getBoundingClientRect().bottom>scroll.getBoundingClientRect().top&&button.getBoundingClientRect().top<scroll.getBoundingClientRect().bottom){entry.visible=true;if(entry.id)momentThumbQueue.push(entry);else setMomentPhoto(picture,entry.src)}}runMomentThumbQueue()}
async function openMomentPhoto(index,slot){if(state.page!=='moments'||!scopeReady())return;const post=state.posts[index],source=post&&momentSources(post)[slot];if(!source)return;showOverlay(`<div class="fullphoto moment-full-photo" style="width:100%;aspect-ratio:3/4" id="momentFullPhoto"></div><span class="mono muted" id="momentFullStatus">${slot+1} / ${momentSources(post).length}</span>${source.live?'<button class="mono muted" id="momentLivePlay" onclick="playMomentLive()">[ PLAY LIVE ]</button><video id="momentLiveVideo" class="live-photo-player" controls playsinline preload="none" hidden></video>':''}${closeBtn}`);const seq=momentPreviewSeq;if(source.live&&post.formalId)momentLiveSelection={postId:post.formalId,slot,live:source.live,seq};let src=source.src||'';if(source.id){const blob=await window.MaoV21Chat?.momentImageBlob(source.id);if(seq!==momentPreviewSeq||state.page!=='moments'||document.hidden||!scopeReady()||!$('#momentFullPhoto')||!$('#overlay').classList.contains('active'))return;if(blob){momentPreviewUrl=URL.createObjectURL(blob);src=momentPreviewUrl}}if(seq!==momentPreviewSeq||!scopeReady()||!$('#momentFullPhoto'))return;$('#momentFullPhoto').style.backgroundImage=photoCss(src);if(!src||photoCss(src)==='none')$('#momentFullStatus').textContent='图片不可用'}
async function playMomentLive(){
  const selection=momentLiveSelection,v=$('#momentLiveVideo'),b=$('#momentLivePlay'),seq=momentPreviewSeq;
  if(!v||!b||b.disabled||!selection||selection.seq!==seq||!scopeReady())return;
  b.disabled=true;
  try{
    const blob=await window.MaoV21Chat?.momentLivePhotoBlob(selection.postId,selection.slot,selection.live.videoAssetId);
    if(seq!==momentPreviewSeq||document.hidden||state.page!=='moments'||!scopeReady()||!v.isConnected)return;
    if(!blob){$('#momentFullStatus').textContent='动态视频不可用，原图仍保留';b.disabled=false;return;}
    momentVideoUrl=URL.createObjectURL(blob);v.src=momentVideoUrl;v.hidden=false;$('#momentFullPhoto').hidden=true;b.hidden=true;
    $('#momentFullStatus').textContent='点击播放 · '+(selection.live.durationMs/1000)+'秒';
  }catch(e){if(seq===momentPreviewSeq&&b.isConnected){b.disabled=false;$('#momentFullStatus').textContent='动态视频无法读取';}}
}
document.addEventListener('visibilitychange',()=>{if(document.hidden){resetMomentThumbnails();releaseMomentPreview();if($('#momentFullPhoto'))closeOverlay()}else if(state.page==='moments')bindMomentPhotos()});window.addEventListener('pagehide',()=>{resetMomentThumbnails();releaseMomentPreview()});
    function scopeReady(){return !options.scopeReady||options.scopeReady();}
    window.addEventListener('mao:account-scope-paused',()=>{resetMomentThumbnails();releaseMomentPreview();if($('#momentFullPhoto'))closeOverlay()});
    return Object.freeze({resetMomentThumbnails,releaseMomentPreview,momentSources,momentPhotoMarkup,bindMomentPhotos,openMomentPhoto,playMomentLive});
  }
  function prepareCommentPhoto(state,post,file,owner,markup,pending){
    if(!file||!state.posts.includes(post)||window.__MAO_ACCOUNT_SCOPE__!==owner||(owner&&!owner.ready))return;
    if(!/^image\/(png|jpeg|webp|gif|avif|heic|heif)$/i.test(file.type)||file.size>16*1024*1024)
      return window.toast('请选择不超过16MB的照片');
    var url=URL.createObjectURL(file),image=new Image();
    if(pending)pending.add(url);
    post.commentImage=url;
    function finish(data){
      if(!pending||pending.delete(url))URL.revokeObjectURL(url);
      if(window.__MAO_ACCOUNT_SCOPE__!==owner||(owner&&!owner.ready))return;
      // A feed refresh can replace the post object while decoding.
      var live=state.posts.find(function(row){return row.commentImage===url;});
      if(!live)return;
      if(data)live.commentImage=data;
      else {delete live.commentImage;window.toast('图片处理失败，请重新选择');}
      var draft=document.getElementById('commentDraft'+state.posts.indexOf(live));
      if(draft)draft.innerHTML=markup(live);
    }
    image.onerror=function(){finish('');};
    image.onload=function(){
      var data='';
      try {
        var canvas=document.createElement('canvas');
        for(var side of [800,560,384]){
          var scale=Math.min(1,side/Math.max(image.naturalWidth,image.naturalHeight));
          canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
          canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
          var ctx=canvas.getContext('2d');
          ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
          ctx.drawImage(image,0,0,canvas.width,canvas.height);
          var jpeg=canvas.toDataURL('image/jpeg',0.78);
          if(jpeg.startsWith('data:image/jpeg;base64,')&&jpeg.length<=160000){data=jpeg;break;}
        }
      } catch (_) { data=''; }
      finish(data);
    };
    image.src=url;
  }
  function installRootMomentInteractions(runtime,getState,paintMomentAvatars,isActive){
    var active=typeof isActive==='function'?isActive:function(){return true;};
    function liveMomentCommentBlock(state, index) {
      var post = state && state.posts && state.posts[index];
      var list = document.getElementById('postList');
      var item = list && list.children[index];
      var block = post && post.formalId && item && item.querySelector('.comments');
      var draft = block && block.querySelector('.comment-draft');
      var editor = block && block.querySelector('form.comment-form input');
      return draft && editor ? { post: post, item: item, block: block, draft: draft, editor: editor } : null;
    }
    function clearMomentReplyChip(block) {
      var chip = block.querySelector('.b3-reply-draft');
      if (chip) chip.remove();
    }
    function paintMomentOwnComment(state, index) {
      var live = liveMomentCommentBlock(state, index);
      if (!live || typeof window.commentHTML !== 'function') return false;
      var i = live.post.comments.length - 1;
      if (i < 0) return false;
      var hint = live.block.querySelector('.b2-hint');
      if (hint) hint.remove();
      live.draft.insertAdjacentHTML('beforebegin', window.commentHTML(live.post.comments[i], i));
      live.draft.replaceChildren();
      live.editor.value = '';
      clearMomentReplyChip(live.block);
      return true;
    }
    if (typeof window.b3Reply === 'function' && typeof window.b3CancelReply === 'function') {
      var originalMomentReply = window.b3Reply, originalMomentCancelReply = window.b3CancelReply;
      window.b3Reply = function (index, commentIndex) {
        if(!active())return;
        var live = liveMomentCommentBlock(getState(), index);
        var comment = live && live.post.comments && live.post.comments[commentIndex];
        if (!comment) return originalMomentReply.apply(this, arguments);
        var post = live.post;
        var name = typeof comment === 'string' ? comment.split(':')[0] : comment.name;
        post.replyTo = post.replyToName = name || '评论';
        post.replyToId = typeof comment === 'object' && comment.id ? String(comment.id) : '';
        post.open = true;
        live.item.classList.add('open');
        if (typeof window.syncDrawer === 'function') window.syncDrawer(live.item);
        clearMomentReplyChip(live.block);
        var chip = document.createElement('div'), text = document.createElement('span'), button = document.createElement('button');
        chip.className = 'b3-reply-draft';
        text.textContent = '回复 ' + post.replyToName;
        button.type = 'button';
        button.className = 'mono';
        button.textContent = '[ CANCEL ]';
        button.addEventListener('click', function () { window.b3CancelReply(index); });
        chip.append(text, button);
        live.draft.before(chip);
        live.editor.focus({ preventScroll: true });
      };
      window.b3CancelReply = function (index) {
        if(!active())return;
        var live = liveMomentCommentBlock(getState(), index);
        if (!live) return originalMomentCancelReply.apply(this, arguments);
        delete live.post.replyTo;
        delete live.post.replyToId;
        delete live.post.replyToName;
        clearMomentReplyChip(live.block);
      };
    }

    document.addEventListener('click', function (event) {
      if(!active())return;
      var button = event.target.closest && event.target.closest('#postList .momentbar button');
      if (!button || !/赞|LIKE/i.test(button.textContent || '')) return;
      var stateAtClick = getState();
      var itemAtClick = button.closest('.timeline-item');
      var listAtClick = document.querySelector('#postList');
      var indexAtClick = stateAtClick && itemAtClick && listAtClick ?
        Array.from(listAtClick.children).indexOf(itemAtClick) : -1;
      var postAtClick = indexAtClick >= 0 ? stateAtClick.posts[indexAtClick] : null;
      if (!postAtClick || !postAtClick.formalId) return;
      var momentId = postAtClick.formalId;
      var nextLiked = postAtClick.liked !== true;
      try {
        var saved = runtime.setMomentLike(momentId, nextLiked);
        if (!saved.ok) throw new Error('LIKE_FAILED');
        postAtClick.likeCount = saved.post.likes;
        // This is the formal button: prevent the prototype handler from rebuilding every card.
        event.preventDefault();
        event.stopImmediatePropagation();
        postAtClick.liked = nextLiked;
        button.classList.toggle('liked', nextLiked);
        button.setAttribute('aria-pressed', String(nextLiked));
        button.textContent = '[ ' + (nextLiked ? '已赞' : '赞') + ' ]';
        if (button.isConnected) return;
        // 样机点赞按钮会在捕获后同步重绘列表；下一拍只恢复正式头像引用，不重建动态数据。
        setTimeout(function () {
          if (document.querySelector('#p-moments.active')) {
            try { paintMomentAvatars(); } catch (_) {}
          }
        }, 0);
      } catch (_) {
        event.preventDefault();
        event.stopImmediatePropagation();
        window.toast('点赞状态未保存，请重试。');
      }
    }, true);

    var pendingMomentDeleteId = '';
    if (typeof window.deletePost === 'function') {
      var originalDeletePost = window.deletePost;
      window.deletePost = function (index) {
        if(!active())return;
        var state = getState();
        var post = state && state.posts ? state.posts[index] : null;
        pendingMomentDeleteId = post && post.formalId ? String(post.formalId) : '';
        return originalDeletePost.apply(this, arguments);
      };
    }

    if (typeof window.confirmAction === 'function') {
      var originalMomentConfirm = window.confirmAction;
      window.confirmAction = function (title, description, action) {
        if (pendingMomentDeleteId && /删除这条动态/.test(String(title || ''))) {
          var momentId = pendingMomentDeleteId;
          pendingMomentDeleteId = '';
          var wrappedAction = function () {
            if(!active())return window.toast('动态未移除，请重试。');
            try {
              if (!runtime.hideMoment(momentId).ok) throw new Error('HIDE_FAILED');
            } catch (_) {
              return window.toast('动态未移除，请重试。');
            }
            if (typeof action === 'function') return action.apply(this, arguments);
          };
          return originalMomentConfirm.call(this, title, description, wrappedAction);
        }
        pendingMomentDeleteId = '';
        return originalMomentConfirm.apply(this, arguments);
      };
    }

    window.__MAO_V21_DELETE_COMMENT__ = function (postId, comment) {
      if (!active()||!postId || !comment) return { ok: false, code: 'COMMENT_NOT_FOUND' };
      try {
        return runtime.deleteMomentComment(postId, comment.id);
      } catch (_) { return { ok: false, code: 'COMMENT_DELETE_FAILED' }; }
    };

    if (typeof window.addComment === 'function') {
      var originalAddComment = window.addComment;
      window.addComment = function (event, index) {
        if(!active()){event.preventDefault();return;}
        var state = getState();
        var post = state && state.posts ? state.posts[index] : null;
        if (!post) return originalAddComment.apply(this, arguments);
        if (post.formalId) {
          event.preventDefault();
          var text = event.target.querySelector('input').value.trim();
          if (!text && !post.commentImage) return;
          if (post.commentImage && !post.commentImage.startsWith('data:image/jpeg;base64,'))
            return window.toast('图片处理中，请稍后发送。');
          var payload = { text: text, image: post.commentImage };
          if (post.replyToId) payload.replyToId = post.replyToId;
          var saved;
          try {
            saved = runtime.addMomentComment(post.formalId, payload);
            if (!saved || !saved.ok) throw new Error((saved && saved.code) || 'COMMENT_FAILED');
          } catch (error) {
            if (error && error.message === 'REPLY_TARGET_NOT_FOUND') return window.toast('回复的评论已不存在，请重新选择。');
            return window.toast('评论未保存，请重试。');
          }
          var record = saved.comment || {};
          post.comments = Array.isArray(post.comments) ? post.comments : [];
          post.comments.push({
            id: record.id ? String(record.id) : '',
            authorId: record.authorId || 'me',
            name: record.authorName || '',
            text: record.content || '',
            image: record.image || '',
            own: true,
            replyToId: record.replyToId || '',
            replyToName: record.replyToName || ''
          });
          delete post.commentImage;
          delete post.commentText;
          delete post.replyTo;
          delete post.replyToId;
          delete post.replyToName;
          if (!paintMomentOwnComment(state, index))
          if (typeof window.renderPosts === 'function') window.renderPosts();
          var formalId = post.formalId;
          var commentAccount = (window.__MAO_ACCOUNT_SCOPE__ || {}).accountId;
          if (record.id && typeof runtime.replyToMomentComment === 'function') {
            Promise.resolve(runtime.replyToMomentComment(formalId, record.id)).then(function (reply) {
              if (!active() || (window.__MAO_ACCOUNT_SCOPE__ || {}).accountId !== commentAccount || state.page !== 'moments') return;
              var live = state.posts.find(function (item) { return item.formalId === formalId; });
              if (!live) return;
              if (reply && reply.comment) {
                var added = reply.comment;
                if (!live.comments.some(function (item) { return item.id === String(added.id); })) {
                  live.comments.push({ id: String(added.id), authorId: added.authorId, name: added.authorName,
                    text: added.content, own: false, replyToId: added.replyToId, replyToName: added.replyToName });
                }
                // Insert one comment in place; never replace a live comment editor or steal its focus.
                var item = document.getElementById('postList')?.children[state.posts.indexOf(live)];
                var commentBlock = item && item.querySelector('.comments');
                var marker = commentBlock && commentBlock.querySelector('.comment-draft');
                var index = live.comments.findIndex(function (entry) { return entry.id === String(added.id); });
                if (marker && index >= 0 && typeof window.commentHTML === 'function' &&
                    !commentBlock.querySelector('[data-comment-index="' + index + '"]')) {
                  commentBlock.querySelector('.b2-hint')?.remove();
                  marker.insertAdjacentHTML('beforebegin', window.commentHTML(live.comments[index], index));
                }
              } else if (reply && reply.ok === false) window.toast(
                reply.code === 'PROVIDER_QUOTA_EXHAUSTED' ? '评论已保存；模型额度用完，角色未回复。' :
                reply.code === 'MISSING_API_KEY' ? '评论已保存；未配置模型，角色未回复。' :
                '评论已保存，角色暂时没能回复。');
            }).catch(function () {
              if (active() && (window.__MAO_ACCOUNT_SCOPE__ || {}).accountId === commentAccount && state.page === 'moments')
                window.toast('评论已保存，角色暂时没能回复。');
            });
          }
          return;
        }
        return originalAddComment.apply(this, arguments);
      };
    }


  }

  function renderRootMomentPosts(state,$,pic,esc,media,commentHTML,commentDraftHTML){media.resetMomentThumbnails();$('#postCount').textContent=String(state.posts.length).padStart(2,'0');$('#postList').innerHTML=state.posts.map((p,i)=>`<article class="timeline-item ${p.open?'open':''}"><div class="momenthead"><span class="author">${pic(p.pic)}${esc(p.name)}</span><button class="mono muted" onclick="flip(this,'${esc(p.date)}','${p.date.replace('.','月')}日')">${esc(p.date)}</button></div><div class="momenttext">${esc(p.text)}${p.sub?`<span class="sub">${esc(p.sub)}</span>`:''}</div>${media.momentPhotoMarkup(p,i)}<div class="momentbar"><span style="display:flex;gap:20px"><button class="${p.liked?'liked':''}" onclick="state.posts[${i}].liked=!state.posts[${i}].liked;renderPosts()">[ ${p.liked?'已赞':'赞'} ]</button><button data-fold onclick="togglePostDrawer(${i},this)">[ 评论 ]</button></span>${p.own?`<button class="delete" onclick="deletePost(${i},this)">DELETE</button>`:''}</div><div class="drawer"><div><div class="comments">${p.comments.map((c,j)=>commentHTML(c,j)).join('')}<div class="comment-draft" id="commentDraft${i}">${commentDraftHTML(p)}</div><form class="comment-form" onsubmit="addComment(event,${i})"><input placeholder="写下评论…" aria-label="评论" value="${esc(p.commentText||'')}" oninput="state.posts[${i}].commentText=this.value"><button type="button" class="comment-add mono" onclick="pickCommentImage(${i})" aria-label="添加评论图片">[ + ]</button><button class="text-action">[ SEND ]</button></form></div></div></div></article>`).join('')||'<p class="list-empty">暂无动态。</p>';media.bindMomentPhotos()}
  function decorateMomentComments(state,$,$$,esc,syncDrawer,oldPosts){const scroll=$('#p-moments .scroll'),y=scroll?.scrollTop||0;oldPosts();$$('#postList .timeline-item').forEach((el,i)=>{const p=state.posts[i];syncDrawer(el);const comments=el.querySelector('.comments');if(!comments)return;const draft=el.querySelector('.comment-draft');if(!p.comments.length)comments.insertBefore(Object.assign(document.createElement('p'),{className:'b2-hint',textContent:'暂无评论。'}),draft);[...comments.children].filter(x=>x!==draft&&!x.matches('form,.b2-hint')).forEach((x,j)=>{if(p.comments[j]!==undefined)x.classList.add('b3-comment')});if(p.replyTo){const d=document.createElement('div');d.className='b3-reply-draft';d.innerHTML=`<span>回复 ${esc(p.replyToName||p.replyTo)}</span><button class="mono" onclick="b3CancelReply(${i})">[ CANCEL ]</button>`;draft.before(d)}});if(scroll)scroll.scrollTop=y}
  function decorateMomentVisibility(state,$$,oldPosts){oldPosts();$$('#postList .timeline-item').forEach((el,i)=>{const p=state.posts[i];if(!p.visibility)return;const meta=document.createElement('div');meta.className='b4-meta';const v=['PUBLIC','PRIVATE','PARTIAL','EXCLUDE'][p.visibility.mode];for(const t of [v,p.location,p.syncArchive===false?'SYNC / OFF':null].filter(Boolean)){const s=document.createElement('span');s.textContent=t;meta.append(s)}el.querySelector('.momenttext').after(meta)})}
  function bindRootMomentCommentActions(state,$,$$,isActive){var active=typeof isActive==='function'?isActive:function(){return true;};const list=$('#postList');if(!list||list.dataset.r6CommentBound)return;list.dataset.r6CommentBound='1';let pressTimer=0,pressStart=null,pressComment=null,suppressUntil=0;function commentTarget(e){if(!active())return null;const item=e.target.closest('.timeline-item');const node=e.target.closest('[data-comment-index]');if(!item||!node)return null;const postIndex=Array.from($$('#postList .timeline-item')).indexOf(item);const j=+node.dataset.commentIndex;const p=state.posts[postIndex];const c=p?.comments?.[j];if(c===undefined)return null;return{item,node,postIndex,j,p,c}}function clearPress(){if(pressTimer){clearTimeout(pressTimer);pressTimer=0}pressStart=null;pressComment=null}list.addEventListener('pointerdown',e=>{if(e.target.closest('button,a,input,textarea'))return;const t=commentTarget(e);if(!t)return;clearPress();pressComment=t;pressStart={x:e.clientX,y:e.clientY};pressTimer=setTimeout(()=>{if(!pressComment||!active()){clearPress();return;}const cur=pressComment;pressTimer=0;suppressUntil=Date.now()+800;if(window.b3CommentOwned(cur.c)){if(typeof window.closeMatrix==='function')window.closeMatrix();window.b3DeleteComment(cur.postIndex,cur.j)}},550)});list.addEventListener('pointermove',e=>{if(!pressStart)return;if(Math.abs(e.clientX-pressStart.x)>10||Math.abs(e.clientY-pressStart.y)>10)clearPress()});list.addEventListener('pointerup',clearPress);list.addEventListener('pointercancel',clearPress);list.addEventListener('pointerleave',clearPress);list.addEventListener('click',e=>{if(e.target.closest('button,a,input,textarea,form'))return;const t=commentTarget(e);if(!t)return;if(Date.now()<suppressUntil){e.preventDefault();e.stopPropagation();return}e.preventDefault();e.stopPropagation();window.b3Reply(t.postIndex,t.j)},true);list.addEventListener('contextmenu',e=>{if(commentTarget(e))e.preventDefault()});return function(){clearPress();suppressUntil=0}}
  function syncRootMomentsHeader(p,profileNameValue,safeAvatar,roleCount){
  var moment = document.querySelector('#p-moments .profile-head');
  if (moment) {
    var mn = moment.querySelector('.name'); if (mn) mn.textContent = profileNameValue;
    var mh = moment.querySelector('[data-moment-handle]');
    var handle = String(p.wechatId || p.wechat_id || '').trim().replace(/^@+/, '');
    if (mh) { mh.textContent = handle ? '@' + handle : ''; mh.hidden = !handle; }
    var ma = moment.querySelector('.sheet-photo');
    if (ma) {
      var src = safeAvatar(p.avatar || p.avatarUrl || p.portrait);
      ma.style.backgroundImage = src ? 'url(' + JSON.stringify(src) + ')' : '';
    }
    var friends = moment.querySelector('[data-moment-friends]');
    if (friends) friends.textContent = String(roleCount).padStart(2, '0');
  }
  }
  window.MaoRootMoments=Object.freeze({prepareCommentPhoto:prepareCommentPhoto,template:momentRootTemplate,syncHeader:syncRootMomentsHeader,createProjection:createMomentProjection,createMediaController:createRootMomentMedia,installInteractions:installRootMomentInteractions,renderBaseFeed:renderRootMomentPosts,decorateComments:decorateMomentComments,decorateVisibility:decorateMomentVisibility,bindCommentActions:bindRootMomentCommentActions});

  var meChildPages=['favorites','blocked','privacy','library','settings','editRecord'];
  var params = new URLSearchParams(location.search);
  var isR21 = /\/chat\/v21\/r21\.html(?:[?#]|$)/.test(location.pathname + location.search);
  var isR34 = /\/chat\/v21\/home\.html(?:[?#]|$)/.test(location.pathname + location.search);
  var notificationAccount=params.get('account');
  if(isR21&&notificationAccount&&(!window.__MAO_ACCOUNT_SCOPE__?.ready||window.__MAO_ACCOUNT_SCOPE__.accountId!==notificationAccount)){location.replace('home.html');return;}
  var notificationMask=params.get('maskRoute');
  if(isR21&&notificationMask&&(!window.__MAO_ACCOUNT_SCOPE__?.ready||
     (window.__MAO_ACCOUNT_SCOPE__.maskId||'unpartitioned-v1')!==notificationMask||
     !window.__MAO_ACCOUNT_SCOPE__.isCurrentMask?.())){location.replace('home.html');return;}
  if(isR34&&params.has('cloudWire')){
    // A notification contains only an internal wire ID. Resolve it against
    // the current authenticated mask's own role list, never another account
    // or a raw role ID that happens to be equal across two masks.
    void (async function(){
      var scope=window.__MAO_ACCOUNT_SCOPE__,wire=params.get('cloudWire'),mask=scope?.maskId;
      function clean(){if(window.__MAO_ACCOUNT_SCOPE__===scope&&scope?.ready)history.replaceState(null,'','home.html');}
      if(!scope?.ready||scope.accountId!==notificationAccount||!mask||mask===scope.legacyMaskId||!/^mp1:[a-f0-9]{32}:[a-f0-9]{48}$/.test(wire||'')){clean();return;}
      try{
        async function digest(parts){var bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(parts))));return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}
        var tag=(await digest(['mao-mask-tag-v1',mask])).slice(0,32);
        if(!wire.startsWith('mp1:'+tag+':')){clean();return;}
        var roles=JSON.parse(localStorage.getItem('ai_custom_characters')||'[]');
        if(!Array.isArray(roles))throw Error('invalid role list');
        for(var m of roles){
          if(!scope.isCurrentMask?.())return;
          var id=String(m?.id||'');
          if(!/^[A-Za-z0-9_.:-]{1,96}$/.test(id))continue;
          if('mp1:'+tag+':'+(await digest(['mao-mask-role-v1',mask,id])).slice(0,48)===wire&&scope.isCurrentMask?.()){
            location.replace('r21.html?'+new URLSearchParams({chat:id,type:'role',account:scope.accountId,maskRoute:mask}).toString());return;
          }
        }
      }catch(_){}
      clean();
    })();
  }


  // Keep the signed document untouched. Load the existing clients alongside this bridge.
  if ((isR21 || isR34) && document.currentScript) {
    var base = document.currentScript.src;
    var clients = isR21 ? ['wallpaper-store','phone/chat-regex-policy','chat-prefs','haptics','sound-system','chat-beauty','message-card-style','beauty-css-live','chat-v21-beauty'] :
      ['wallpaper-store','appearance-runtime','beauty-css-live'];
    if (isR34) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = new URL('../css/color-mode.css' + new URL(base).search,base).href;
      document.head.appendChild(link);
      // Keep the archive layout. Opt in to the existing display preferences only on the list.
      var appearance = document.createElement('style');
      appearance.textContent = [
        ':root.dark[data-mao-color-mode] {--paper:#181818;--ink:#eceeef;--body:#d3d9da;--muted:#a0a6a8;--line:#383838;--rule:#555}',
        ':root.dark[data-mao-color-mode] .phone {color:var(--ink)}',
        ':root.dark[data-mao-color-mode] .conversation .preview {color:var(--muted)}',
        ':root.dark[data-mao-color-mode] .tabs button.active {color:var(--ink)}',
        ':root.dark[data-mao-color-mode] .tabs button.active:after {background:var(--ink)}',
        ':root.dark[data-mao-color-mode] .tabs button, :root.dark[data-mao-color-mode] .rootactions button {color:var(--muted)}',
        ':root #p-home .conversation .name {font-size:calc(15px * var(--global-font-scale,1))}',
        ':root #p-home .conversation .preview {font-size:calc(12px * var(--global-font-scale,1))}'
      ].join('\n');
      document.head.appendChild(appearance);
    }
    clients.forEach(function (name) {
      var script = document.createElement('script');
      script.src = new URL(name + '.js' + new URL(base).search,base).href;
      // A successful exact static copy already exists on R21. Re-evaluating it
      // replaces SoundSystem (and its live AudioContext); retain the retry
      // when the static copy was missing, from another version, or failed.
      if (isR21 && name === 'sound-system' &&
          Array.prototype.some.call(document.scripts,function(el){return el.src===script.src;})) {
        if (window.SoundSystem && typeof window.SoundSystem.play === 'function' &&
            typeof window.SoundSystem.getCtx === 'function') return;
        // WebKit can retain the failed classic-script entry for this document.
        // Try once using a distinct request key with the SAME pinned release.
        var retry = new URL(script.src);
        retry.searchParams.set('mao_retry','1');
        script.src = retry.href;
      }
      script.async = false;
      if (isR21 && name === 'wallpaper-store') {
        window.__maoWallpaperReady = new Promise(function (resolve) {
          script.onload = script.onerror = function () { resolve(); };
        });
      }
      if (name === 'haptics') script.setAttribute('data-maomao-haptics','');
      document.head.appendChild(script);
    });
  }
  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (raw == null || raw === '') return fallback;
      var value = JSON.parse(raw);
      return value == null ? fallback : value;
    } catch (error) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      return false;
    }
  }

  function isRetiredAvatar(value) {
    var src = String(value || '').trim();
    if (!src) return false;
    try {
      if (window.PhoneStorage && typeof PhoneStorage.isRetiredBuiltinAvatar === 'function' &&
          PhoneStorage.isRetiredBuiltinAvatar(src)) return true;
    } catch (error) {}
    if (/\/assets\/avatar-(?:bunny|cat|cat-dark)\.svg(?:[?#]|$)/i.test(src)) return true;
    if (/^data:image\/svg\+xml/i.test(src)) {
      var decoded = src;
      try { decoded = decodeURIComponent(src); } catch (error) {}
      if (/<ellipse\b[^>]*\bcx=["']?68\.75/i.test(decoded)) return true;
      if (/M44 68 L32 20 L76 44 Z/i.test(decoded) || /M156 68 L168 20 L124 44 Z/i.test(decoded)) return true;
      if (/viewBox=["']0 0 200 200["']/i.test(decoded) &&
          /<circle\b[^>]*\bcx=["']100["'][^>]*\bcy=["']100["']/i.test(decoded) &&
          /fill=["']#(?:f5f5f6|e8e8ea)["']/i.test(decoded)) return true;
    }
    return false;
  }

  function parseArrayTail(raw, maxItems) {
    if (typeof raw !== 'string' || maxItems <= 0) return null;
    var i = raw.length - 1;
    while (i >= 0 && (raw[i] === ' ' || raw[i] === '\n' || raw[i] === '\r' || raw[i] === '\t')) i -= 1;
    if (i < 1 || raw[i] !== ']') return null;
    var end = i;
    i -= 1;
    var depth = 0;
    var inString = false;
    var elements = 0;
    var start = -1;
    var complete = false;
    function isEscaped(pos) {
      var bs = 0;
      for (var j = pos - 1; j >= 0 && raw[j] === '\\'; j -= 1) bs += 1;
      return bs % 2 === 1;
    }
    for (; i >= 0; i -= 1) {
      var c = raw[i];
      if (inString) {
        if (c === '"' && !isEscaped(i)) {
          inString = false;
          if (depth === 0) {
            elements += 1;
            if (elements >= maxItems) { start = i; break; }
          }
        }
        continue;
      }
      if (c === '"') { inString = true; continue; }
      if (c === '}' || c === ']') { depth += 1; continue; }
      if (c === '{' || c === '[') {
        if (depth === 0) {
          if (c === '[') { start = i + 1; complete = true; break; }
          return null;
        }
        depth -= 1;
        if (depth === 0) {
          elements += 1;
          if (elements >= maxItems) { start = i; break; }
        }
        continue;
      }
      if (depth === 0 && c !== ',' && c !== ' ' && c !== '\n' && c !== '\r' && c !== '\t') {
        var k = i;
        while (k >= 0 && ',[]{} \n\r\t'.indexOf(raw[k]) < 0) k -= 1;
        elements += 1;
        if (elements >= maxItems) { start = k + 1; break; }
        i = k + 1;
      }
    }
    if (start < 0) return null;
    // Reject truncated/corrupt storage that merely ends at a nested close:
    // the value must start with '[', and an incomplete tail must begin right
    // after a top-level comma (or be the first element, i.e. actually
    // complete). E.g. '[[1,2]' (missing outer ']') must fall back, not
    // return the pseudo-tail [1,2].
    var first = 0;
    while (first < raw.length && (raw[first] === ' ' || raw[first] === '\n' || raw[first] === '\r' || raw[first] === '\t')) first += 1;
    if (raw[first] !== '[') return null;
    if (!complete) {
      var prev = start - 1;
      while (prev >= 0 && (raw[prev] === ' ' || raw[prev] === '\n' || raw[prev] === '\r' || raw[prev] === '\t')) prev -= 1;
      if (prev === first) complete = true;
      else if (raw[prev] !== ',') return null;
    } else if (start - 1 !== first) {
      // Scan stopped at a '[' that is not the array opener (corrupt prefix).
      return null;
    }
    var slice = raw.slice(start, end).trim();
    if (!slice) return { items: [], complete: true };
    try {
      var items = JSON.parse('[' + slice + ']');
      if (!Array.isArray(items) || items.length > maxItems) return null;
      if (!complete && items.length < maxItems) return null;
      return { items: items, complete: complete };
    } catch (error) {
      return null;
    }
  }

  // Last maxItems entries of a stored JSON array, or null when the stored
  // value is not a parseable array tail (caller decides the fallback).
  function readArrayTail(key, maxItems) {
    try {
      var raw = localStorage.getItem(key);
      if (raw == null || raw === '') return { items: [], complete: true };
      return parseArrayTail(raw, maxItems);
    } catch (error) {
      return null;
    }
  }

  function text(value) {
    if (value == null) return '';
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) {
      return value.map(function (part) {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        if (part && typeof part.content === 'string') return part.content;
        return '';
      }).filter(Boolean).join('');
    }
    if (typeof value === 'object') {
      if (typeof value.text === 'string') return value.text;
      if (typeof value.content === 'string') return value.content;
      if (value.content != null) return text(value.content);
    }
    return '';
  }

  function avatarOf(item) {
    if (!item || typeof item !== 'object') return '';
    var fields = ['avatar', 'avatarUrl', 'avatar_url', 'portrait', 'cover', 'photo'];
    for (var i = 0; i < fields.length; i += 1) {
      var value = item[fields[i]];
      if (typeof value === 'string' && !isRetiredAvatar(value) && /^(?:data:image\/|https?:\/\/|\/|\.\/|\.\.\/)/i.test(value)) {
        return value;
      }
    }
    return '';
  }

  function timeOf(value) {
    if (!value) return '';
    var date;
    if (typeof value === 'number') {
      date = new Date(value < 1e12 ? value * 1000 : value);
    } else {
      date = new Date(value);
    }
    if (Number.isNaN(date.getTime())) return '';
    var now = new Date();
    var sameDay = date.toDateString() === now.toDateString();
    var pad = function (n) { return String(n).padStart(2, '0'); };
    if (sameDay) return pad(date.getHours()) + ':' + pad(date.getMinutes());
    return (date.getMonth() + 1) + '.' + date.getDate();
  }

  function lastHistoryMessage(id) {
    if (!id) return null;
    // Preview only needs the newest displayable message; parse the tail and
    // fall back to the full history only when the tail has none.
    var tail = readArrayTail('chat_history_' + id, 20);
    var list = tail ? tail.items : readJSON('chat_history_' + id, []);
    if (!Array.isArray(list)) return null;
    var found = scanLastMessage(list);
    if (found) return found;
    if (tail && !tail.complete) {
      // Tail held only system/date/empty rows; the preview may be older.
      var full = readJSON('chat_history_' + id, []);
      if (Array.isArray(full)) return scanLastMessage(full);
    }
    return null;
  }

  function scanLastMessage(list) {
    for (var i = list.length - 1; i >= 0; i -= 1) {
      var message = list[i];
      if (!message || message.type === 'date' || message.type === 'system' || message.mode === 'date') continue;
      var content = message.type === 'call' && message.call
        ? (message.call.type === 'video' ? '[视频通话]' : '[语音通话]')
        : text(message.content || message.text || message.message);
      if (content) {
        return {
          text: content.replace(/\s+/g, ' ').trim(),
          time: timeOf(message.timestamp || message.time || message.createdAt || message.date),
          role: message.role || '',
          rawTime: Number(message.timestamp || message.time || message.createdAt || message.date) || 0
        };
      }
    }
    return null;
  }

  function historyForR21(id, name, type) {
    var runtime = window.MaoV21Chat;
    var preview = runtime && typeof runtime.prepareR21HistoryBootstrap === 'function' ?
      runtime.prepareR21HistoryBootstrap(id, name, type) : null;
    // The runtime already owns a validated snapshot. Only the fallback
    // path needs to parse storage, and only for the current 28-row window.
    var tail = Array.isArray(preview) ? null : readArrayTail('chat_history_' + id, 28);
    var list = Array.isArray(preview) ? preview : tail ? tail.items : readJSON('chat_history_' + id, []);
    if (!Array.isArray(list)) return [];
    return list.slice(-28).map(function (message) {
      if (!message || typeof message !== 'object' || message.mode === 'date') return null;
      if (message.type === 'date') {
        return { type: 'date', text: text(message.text || message.content) };
      }
      if (message.type === 'system' || message.role === 'system') {
        return { type: 'sys', text: text(message.text || message.content) };
      }
      var role = String(message.role || message.sender || message.from || '').toLowerCase();
      var fromMe = message.from === 'me' || role === 'user' || role === 'me' || message.isSelf === true;
      var result = {
        from: fromMe ? 'me' : 'them',
        text: text(message.content || message.text || message.message)
      };
      if (!result.text) result.text = '[ 非文本消息 ]';
      var time = timeOf(message.timestamp || message.time || message.createdAt || message.date);
      if (time) result.meta = time;
      return result;
    }).filter(Boolean);
  }

  function hiddenIds(key) {
    var list = readJSON(key, []);
    return new Set(Array.isArray(list) ? list.map(String) : []);
  }

  // A minimized simulated group call is a tab-local resume marker, never a media session.
  var groupResumeKey='mao_group_call_resume_v1';
  window.MaoGroupCallResume={
    read:function(){try{var scope=window.__MAO_ACCOUNT_SCOPE__,r=JSON.parse(sessionStorage.getItem(groupResumeKey)||'null');
      return scope?.ready&&r?.account===scope.accountId&&typeof r.cid==='string'&&/^group_call_[a-z0-9_]+$/.test(r.mid)&&['voice','video'].includes(r.mode)&&Number.isFinite(r.connectedAt)&&r.connectedAt<=Date.now()&&r.expiresAt>Date.now()&&r.expiresAt<=Date.now()+1800000&&typeof r.anchor==='string'?r:null;}catch(_){return null;}},
    write:function(r){try{var scope=window.__MAO_ACCOUNT_SCOPE__;if(scope?.ready&&scope.accountId===r.account)sessionStorage.setItem(groupResumeKey,JSON.stringify(Object.assign({},r,{expiresAt:Date.now()+1800000})));}catch(_){}},
    clear:function(mid){try{if(this.read()?.mid===mid)sessionStorage.removeItem(groupResumeKey);}catch(_){}}
  };

  function buildConversations() {
    var characters = readJSON('ai_custom_characters', []);
    var groups = readJSON('phone_groups', []);
    var hiddenRoles = hiddenIds('hidden_chat_dialog_ids');
    var hiddenGroups = hiddenIds('hidden_chat_group_ids');
    var rows = [];
    var flags = {};
    var meta = {};
    var activeGroupCall=window.MaoGroupCallResume.read();
    var avatars = new Map();

    function add(item, type) {
      if (!item || item.id == null) return;
      var name = type === 'group' ? item.groupName || item.name || item.title : item.name;
      if (!name) return;
      var id = String(item.id);
      var hidden = type === 'group' ? hiddenGroups.has(id) : hiddenRoles.has(id);
      if (hidden) return;

      var history = lastHistoryMessage(id);
      var pinValue = localStorage.getItem('chat_pin_' + id);
      var pinned = pinValue === 'true';
      if (pinValue === null && type === 'group') {
        var legacyGroupPin = readJSON('v21_group_settings_' + id, {});
        pinned = !!(legacyGroupPin && legacyGroupPin.pinned === true);
      }
      var explicitUnread = localStorage.getItem('r91_unread_' + id);
      // 未读语义：手动标记，或最后一条对方消息晚于已读指针（canonical
      // chat_lastread_，群聊兼容旧 chat_group_read_；无指针=从未读过）。
      // 免打扰（chat_mute_ / 群 preferences.muted）抑制未读指示。
      var muted = localStorage.getItem('chat_mute_' + id) === 'true' ||
        (type === 'group' && item.preferences && item.preferences.muted === true);
      var readPointerRaw = localStorage.getItem('chat_lastread_' + id);
      if (readPointerRaw == null && type === 'group') {
        readPointerRaw = localStorage.getItem('chat_group_read_' + id);
      }
      var readPointer = Number(readPointerRaw) || 0;
      var incomingUnread = !!(history && history.rawTime > readPointer &&
        history.role !== 'user' && history.role !== 'sent');
      var unread = !muted && (explicitUnread === '1' || incomingUnread);
      var avatar = avatarOf(item);
      var avatarKey = avatar ? 'v21-avatar:' + id : '';
      if (avatar) avatars.set(avatarKey, avatar);

      flags[id] = { pinned: pinned, unread: unread, deleted: false };
      var ongoing=type==='group'&&activeGroupCall?.cid===id;
      meta[id] = { type: type, name: String(name), avatar: avatar, ongoingGroupCall:ongoing };
      rows.push([
        String(name),
        (history && history.time) || '',
        ongoing?'通话中 · 点开返回':(history && history.text) || '暂无消息',
        avatarKey,
        unread,
        id,
        type
      ]);
    }

    (Array.isArray(characters) ? characters : []).forEach(function (item) { add(item, 'role'); });
    (Array.isArray(groups) ? groups : []).forEach(function (item) { add(item, 'group'); });

    rows.sort(function (a, b) {
      return Number(!!meta[b[5]].ongoingGroupCall)-Number(!!meta[a[5]].ongoingGroupCall)||Number(!!flags[b[5]].pinned) - Number(!!flags[a[5]].pinned);
    });

    return { rows: rows, flags: flags, meta: meta, avatars: avatars };
  }

  var conversationData = isR34 ? buildConversations() : { rows: [], flags: {}, meta: {}, avatars: new Map() };
  window.__MAO_V21_CONVERSATIONS__ = conversationData.rows;
  window.__MAO_V21_FLAGS__ = conversationData.flags;
  window.__MAO_V21_META__ = conversationData.meta;
  window.__MAO_V21_AVATARS__ = conversationData.avatars;

  if (isR21) {
    var chatId = params.get('chat') || params.get('id') || '';
    var chatName = params.get('name') || '';
    var chatType = params.get('type') || '';
    if (chatId && (!chatName || !chatType)) {
      var roleList = readJSON('ai_custom_characters', []);
      var matchedRole = Array.isArray(roleList) ? roleList.find(function (item) {
        return item && String(item.id) === String(chatId);
      }) : null;
      if (matchedRole && chatType !== 'group') {
        chatName = chatName || String(matchedRole.name || matchedRole.nickname || matchedRole.title || chatId);
        chatType = 'role';
      } else {
        var groupList = readJSON('phone_groups', []);
        var matchedGroup = Array.isArray(groupList) ? groupList.find(function (item) {
          return item && String(item.id) === String(chatId);
        }) : null;
        if (matchedGroup && chatType !== 'role') {
          chatName = chatName || String(matchedGroup.groupName || matchedGroup.name || matchedGroup.title || chatId);
          chatType = 'group';
        }
      }
    }
    window.__MAO_V21_CHAT_ID__ = chatId;
    window.__MAO_V21_CHAT_NAME__ = chatName;
    window.__MAO_V21_CHAT_TYPE__ = chatType || 'role';
    window.__MAO_V21_INITIAL_MESSAGES__ = chatId ? historyForR21(chatId, chatName, chatType || 'role') : [];
    if (!chatId && !params.get('page') && !params.get('action')) {
      location.replace('home.html');
    }
  }

  function myProfile() {
    var profile = readJSON('myProfile', {});
    return profile && typeof profile === 'object' ? profile : {};
  }

  function installKeyboardAdapter() {
    var viewport = window.visualViewport;
    var phone = document.getElementById('phone');
    if (!phone) return;

    var meta = document.querySelector('meta[name="viewport"]');
    if (meta && !/interactive-widget=/.test(meta.content)) {
      meta.setAttribute('content', meta.content + ',interactive-widget=resizes-content');
    }

    var style = document.createElement('style');
    style.textContent = [
      '.phone[data-v21-keyboard="open"]:not([data-v21-chat-ime]){',
      'position:fixed!important;left:50%!important;top:var(--v21-vv-offset,0px)!important;',
      'transform:translateX(-50%)!important;width:100%!important;max-width:430px!important;',
      'height:var(--v21-vh,100dvh)!important;max-height:none!important;}',
      '.phone[data-v21-keyboard="open"]:not([data-v21-chat-ime]) .scroll,.phone[data-v21-keyboard="open"]:not([data-v21-chat-ime]) .stream{padding-bottom:12px!important;}',
      // Keep the approved chat canvas/wallpaper full size. Only its inner flex
      // layout follows the actual visible bounds, even if the browser pans.
      '.phone[data-v21-chat-ime]{position:fixed!important;top:0!important;left:0!important;right:0!important;margin-inline:auto!important;height:var(--v21-chat-shell-height)!important;}',
      '.phone[data-v21-chat-ime] #p-chat.active{padding-top:var(--v21-chat-inset-top,0px);padding-bottom:var(--v21-chat-inset-bottom,0px);}',
      '.phone[data-v21-chat-ime] #p-chat.active .composer{padding-bottom:4px;}'
    ].join('');
    document.head.appendChild(style);

    var lastWidth = window.innerWidth, shellHeight = phone.getBoundingClientRect().height || window.innerHeight;
    var followTail = false, pinnedOnFocus = false;
    function atTail(stream) { return stream && stream.scrollHeight - stream.scrollTop - stream.clientHeight < 64; }
    function metric(key, px) {
      var value = Math.round(px) + 'px';
      if (phone.style.getPropertyValue(key) !== value) phone.style.setProperty(key, value);
    }
    function clearChatIme() {
      if (!phone.hasAttribute('data-v21-chat-ime')) return;
      phone.removeAttribute('data-v21-chat-ime');
      ['--v21-chat-shell-height','--v21-chat-inset-top','--v21-chat-inset-bottom'].forEach(function(key){phone.style.removeProperty(key);});
      phone.removeAttribute('data-v21-keyboard');
      phone.style.removeProperty('--v21-vv-offset');
      phone.style.removeProperty('--v21-vh');
    }
    phone.addEventListener('focusin', function(e) {
      if (e.target.id === 'messageInput') {
        followTail = atTail(document.getElementById('chatStream')); pinnedOnFocus = true;
      }
    });
    function browsingStream(e) {
      if (e.target.closest && e.target.closest('#chatStream')) followTail = false;
    }
    phone.addEventListener('touchstart',browsingStream,{passive:true});
    phone.addEventListener('wheel',browsingStream,{passive:true});
    var restoreTimer = 0;
    var revealTimer = 0;
    var pending = false;
    // resize and scroll often arrive together during an IME transition.
    // Cancel stale callbacks now, then measure the latest viewport once.
    function scheduleKeyboardSync() {
      if (!viewport || pending) return;
      pending = true;
      window.clearTimeout(revealTimer);
      window.clearTimeout(restoreTimer);
      if (window.requestAnimationFrame) window.requestAnimationFrame(sync);
      else window.setTimeout(sync, 16);
    }
    function sync() {
      pending = false;
      if (!viewport) return;
      var keyboardHeight = window.innerHeight - viewport.height;
      var open = keyboardHeight > 80 && (!viewport.scale || viewport.scale === 1);
      var chat = document.getElementById('p-chat'), input = document.getElementById('messageInput');
      var wasChat = phone.hasAttribute('data-v21-chat-ime'), active = document.activeElement;
      var widthChanged = Math.abs(window.innerWidth - lastWidth) > 2;
      lastWidth = window.innerWidth;
      if (widthChanged) shellHeight = window.innerHeight;
      var chatActive = chat && chat.classList.contains('active') && !document.querySelector('#overlay.active');
      var composerFocused = input && active === input;
      var reduced = shellHeight - viewport.height > 80;
      if (chatActive && (!viewport.scale || Math.abs(viewport.scale-1)<0.02) &&
          (open || (reduced && (composerFocused || wasChat)))) {
        var stream = document.getElementById('chatStream');
        if (!wasChat && !pinnedOnFocus) followTail = atTail(stream);
        if (!wasChat) phone.setAttribute('data-v21-chat-ime','');
        metric('--v21-chat-shell-height',shellHeight);
        if (phone.getAttribute('data-v21-keyboard') !== 'open') phone.setAttribute('data-v21-keyboard','open');
        metric('--v21-vv-offset',viewport.offsetTop || 0);
        var frame = phone.getBoundingClientRect(), top = (viewport.offsetTop || 0) - frame.top;
        metric('--v21-chat-inset-top',Math.max(0,top));
        metric('--v21-chat-inset-bottom',Math.max(0,frame.height - top - viewport.height));
        if (followTail && stream) stream.scrollTop = stream.scrollHeight;
        return;
      }
      if (wasChat) {
        clearChatIme();
        if (chatActive && followTail) { var oldStream=document.getElementById('chatStream'); if(oldStream)oldStream.scrollTop=oldStream.scrollHeight; }
        pinnedOnFocus = false;
      }
      if (!open && (!reduced || !composerFocused && !wasChat) && (!viewport.scale || Math.abs(viewport.scale-1)<0.02)) shellHeight=phone.getBoundingClientRect().height || window.innerHeight;
      if (open) {
        if (phone.getAttribute('data-v21-keyboard') !== 'open') phone.setAttribute('data-v21-keyboard', 'open');
        phone.style.setProperty('--v21-vh', viewport.height + 'px');
        phone.style.setProperty('--v21-vv-offset', viewport.offsetTop + 'px');
        var active = document.activeElement;
        if (active && /^(INPUT|TEXTAREA)$/.test(active.tagName)) {
          revealTimer = window.setTimeout(function () {
            if (document.activeElement !== active) return;
            var rect = active.getBoundingClientRect();
            if (rect.top >= viewport.offsetTop && rect.bottom <= viewport.offsetTop + viewport.height) return;
            try { active.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (error) {}
          }, 80);
        }
      } else if (phone.hasAttribute('data-v21-keyboard')) {
        restoreTimer = window.setTimeout(function () {
          phone.removeAttribute('data-v21-keyboard');
          phone.style.removeProperty('--v21-vh');
          phone.style.removeProperty('--v21-vv-offset');
        }, 120);
      }
    }

    if (viewport) {
      viewport.addEventListener('resize', scheduleKeyboardSync);
      viewport.addEventListener('scroll', scheduleKeyboardSync);
    }
    window.addEventListener('resize', scheduleKeyboardSync);
    window.addEventListener('scroll',function(){if(phone.hasAttribute('data-v21-chat-ime'))scheduleKeyboardSync();},{passive:true});
    window.addEventListener('mao:conversation-open',scheduleKeyboardSync);
    var chatPage = document.getElementById('p-chat');
    if (chatPage && window.MutationObserver) new MutationObserver(scheduleKeyboardSync).observe(chatPage,{attributes:true,attributeFilter:['class']});
    document.addEventListener('focusin', function () { window.setTimeout(scheduleKeyboardSync, 60); });
    document.addEventListener('focusout', function (event) { if(event.target.id==='messageInput' && imeGuard)imeGuard.blur(); window.setTimeout(scheduleKeyboardSync, 160); });

    if (!isR21) {
      document.addEventListener('keydown',function(event){
        if(event.isComposing || event.keyCode === 229) event.stopPropagation();
      },true);
      return;
    }
    var imeGuard = createImeGuard();
    window.__MAO_V21_IME_GUARD__ = imeGuard;
    document.addEventListener('compositionstart', function (event) {
      if (event.target.id !== 'messageInput') return;
      imeGuard.compositionStart();
    }, true);
    document.addEventListener('compositionend', function (event) {
      if (event.target.id !== 'messageInput') return;
      imeGuard.compositionEnd();
    }, true);

    document.addEventListener('keydown', function (event) {
      if (event.target.closest?.('#p-chat .send-pair .send') && (event.key === 'Enter' || event.key === ' ')) explicitSubmitAt = Date.now();
      if (event.target.id !== 'messageInput') return;
      explicitSubmitAt = -Infinity;
      if (event.key === 'Enter' && !event.shiftKey && imeGuard.justEnded()) {
        // compositionend already fired; swallow this Enter so it cannot
        // implicitly submit the composer form.
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (imeGuard.suppressEnter(event)) {
        // While composition is active the Enter belongs to candidate
        // confirmation: never preventDefault here.
        event.stopPropagation();
      }
    }, true);
    // Explicit-activation tracking: Chrome sets SubmitEvent.submitter to
    // the default button even for implicit (Enter) submission, so the
    // legacy `!event.submitter` test cannot tell a composing Enter from
    // a tap on SEND here. A real tap/keyboard activation of the button
    // is preceded by pointerdown (or Enter/Space keydown on the button
    // itself); implicit submission is not.
    var explicitSubmitAt = -Infinity;
    document.addEventListener('pointerdown', function (event) {
      if (event.target && event.target.closest &&
          event.target.closest('#p-chat .send-pair .send')) {
        explicitSubmitAt = Date.now();
      }
    }, true);
    document.addEventListener('submit', function (event) {
      // Implicit submit (soft-keyboard / composing Enter) confirms a
      // candidate; an explicit tap on the send button still sends.
      if (!event.target.matches('#p-chat .composer-row')) return;
      var explicit = Date.now() - explicitSubmitAt < 1000;
      explicitSubmitAt = -Infinity;
      if (imeGuard.suppressSubmit(event, explicit)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }, true);

    // Stop control: while generating, the existing SEND button becomes
    // STOP (same shape/styles, legacy send-pair parity). Driven by the
    // runtime's generation events so GEN-triggered replies count too.
    window.addEventListener('mao:v21-generation', function () {
      syncStopControl();
    });
    window.addEventListener('mao:conversation-open', syncStopControl);
    document.getElementById('messageInput')?.addEventListener('input',function(){
      if(window.MaoV21Chat?.isGenerating?.())syncStopControl();
    });
    syncStopControl();
  }

  function createImeGuard(now) {
    var composing = false;
    var endedAt = -Infinity;
    var clock = typeof now === 'function' ? now : function () { return Date.now(); };
    function justEnded() { return !composing && clock() - endedAt < 50; }
    return {
      compositionStart: function () { composing = true; },
      compositionEnd: function () { composing = false; endedAt = clock(); },
      // A compositionstart without compositionend (programmatic blur)
      // must not wedge Enter/implicit submit forever.
      blur: function () { composing = false; endedAt = -Infinity; },
      justEnded: justEnded,
      confirming: function () { return composing || justEnded(); },
      suppressEnter: function (e) {
        return !!(e && (e.isComposing || e.keyCode === 229)) || composing || justEnded();
      },
      // `explicit` = the submit came from a real tap/activation of the
      // submit button (tracked by the caller; see above). Without it,
      // fall back to the legacy submitter test.
      suppressSubmit: function (e, explicit) {
        var implicit = explicit != null ? !explicit : !(e && e.submitter);
        return implicit && (composing || justEnded());
      }
    };
  }

  function syncStopControl() {
    var runtime = window.MaoV21Chat;
    var generating = !!(runtime && typeof runtime.isGenerating === 'function' &&
      runtime.isGenerating());
    var btn = document.querySelector('#p-chat .send-pair .send');
    if (!btn) return generating;
    var draft=document.getElementById('messageInput')?.value.trim();
    if(generating && draft && runtime.canQueueRoleText?.(runtime.current?.()?.id,draft))generating=false;
    if (generating) {
      btn.textContent = 'STOP';
      btn.setAttribute('aria-label', '停止生成');
      btn.title = '停止生成';
    } else {
      btn.textContent = 'SEND';
      btn.setAttribute('aria-label', '发送文字');
      btn.title = '';
    }
    return generating;
  }

  /* 游戏/厨房“跟TA聊聊”带入本局话题：消费 pending 草稿填入输入框，
     不覆盖用户未发送草稿（已有内容时把话题接在后面），消费后清除。 */
  function installGameTopicDraft() {
    if (!isR21) return;
    var roleId = params.get('id');
    var gameParam = params.get('game');
    var cookingParam = params.get('cooking') === '1';
    if (!roleId || (!gameParam && !cookingParam)) return;
    var done = false;
    function pendingTopic() {
      // 返回 {text, kind} 或 {invalid:true, kind}（可清理的过期草稿）或 null（不属于本次进入，保留）
      try {
        if (gameParam) {
          var game = JSON.parse(localStorage.getItem('maomao_game_pending_' + roleId) || 'null');
          if (!game || typeof game.draft !== 'string' || !game.draft.trim()) return null;
          if (game.roleId && String(game.roleId) !== String(roleId)) return null;
          var scope = window.__MAO_ACCOUNT_SCOPE__;
          if (game.accountId !== undefined && String(game.accountId || '') !== String(scope && scope.ready ? scope.accountId || '' : '')) return null;
          if (game.gameType && String(game.gameType) !== String(gameParam)) return null;
          var nonce = params.get('gameNonce');
          if (game.nonce && String(game.nonce) !== String(nonce || '')) return null;
          if (!game.nonce && nonce) return null;
          var expires = Date.parse(game.expiresAt || '');
          if (!isFinite(expires)) {
            var created = Date.parse(game.createdAt || '');
            expires = isFinite(created) ? created + 30 * 60000 : 0;
          }
          if (!expires || expires < Date.now()) return { invalid: true, kind: 'game' };
          return { text: game.draft.trim(), kind: 'game' };
        }
        if (cookingParam) {
          var dish = JSON.parse(localStorage.getItem('maomao_cooking_pending_' + roleId) || 'null');
          if (dish && dish.dishName) {
            return { text: '刚刚那道「' + dish.dishName + '」' +
              (dish.flavor ? '是' + dish.flavor + '的，' : '') + '我们聊聊味道吧。', kind: 'cooking' };
          }
        }
      } catch (error) {}
      return null;
    }
    function consume() {
      if (done) return true;
      var input = document.getElementById('messageInput');
      if (!input) return false;
      var current = window.MaoV21Chat && window.MaoV21Chat.current &&
        window.MaoV21Chat.current();
      // 当前会话未确认是草稿主人前绝不填入：输入框与未发送草稿都属于当前会话。
      if (!current || String(current.id) !== String(roleId)) return false;
      var topic = pendingTopic();
      done = true;
      var url = new URL(location.href);
      if (topic && topic.kind === 'game') {
        try { localStorage.removeItem('maomao_game_pending_' + roleId); } catch (error) {}
        url.searchParams.delete('game');
        url.searchParams.delete('gameNonce');
      } else if (topic && topic.kind === 'cooking') {
        try { localStorage.removeItem('maomao_cooking_pending_' + roleId); } catch (error) {}
        url.searchParams.delete('cooking');
      }
      if (topic) history.replaceState(history.state, '', url.href);
      if (!topic || topic.invalid || !topic.text) return true;
      if (!input.value.trim()) input.value = topic.text;
      else if (input.value.indexOf(topic.text) < 0) input.value = input.value.replace(/\s+$/, '') + ' ' + topic.text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    window.addEventListener('mao:conversation-open', consume);
    var tries = 0;
    var timer = setInterval(function () {
      if (consume() || ++tries > 40) clearInterval(timer);
    }, 250);
  }
  installGameTopicDraft();

  function installDesktopReturn() {
    window.addEventListener('mao:return-to-desktop', function (event) {
      event.preventDefault();
      // Arrived from a desktop tile: history.back() revives the desktop
      // from BFCache (its pageshow handlers refresh page/icons/snow)
      // instead of reparsing the whole desktop document. Any other
      // arrival (deep link, push, in-app route) keeps the direct URL.
      var fromDesktop = false;
      try {
        fromDesktop = sessionStorage.getItem('mao:from-desktop') === location.pathname &&
          /\/index\.html$/.test(new URL(document.referrer).pathname);
        sessionStorage.removeItem('mao:from-desktop');
      } catch (error) {}
      if (fromDesktop && history.length > 1) history.back();
      else location.href = '../../index.html';
    });
  }

  // The list's return button can already be painted while deferred modules
  // still hold DOMContentLoaded. This navigation needs no mounted controls.
  if(isR34)installDesktopReturn();

  function gapOverlay(title, message, actionsHTML) {
    if (typeof window.showOverlay !== 'function') {
      window.alert(title + '\n' + message);
      return;
    }
    var actions = actionsHTML ||
      '<button class="primary" onclick="closeOverlay()">[ 知道了 ]</button>';
    window.showOverlay(
      '<div class="sysheader"><span>' + title + '</span><span>PENDING API</span></div>' +
      '<p class="serif" style="font-size:14px;line-height:1.9">' + message + '</p>' +
      '<p class="sub">新版视觉已保留；当前没有用样机数据冒充正式写入。</p>' +
      '<div class="actions">' + actions + '</div>'
    );
  }

  var r34AvatarReady = false;
  // Called once just before the signed home draws its rows. The regular
  // installer retries if an independently loaded copy didn't call the hook.
  if (isR34) window.__MAO_V21_INSTALL_R34_AVATARS__ = function () {
    if (!r34AvatarReady) r34AvatarReady = installAvatarBridge();
    return r34AvatarReady;
  };

  function installAvatarBridge() {
    var originalPic = window.pic;
    if (typeof originalPic !== 'function') return false;
    window.pic = function (name, className) {
      var url = window.__MAO_V21_AVATARS__ && window.__MAO_V21_AVATARS__.get(String(name));
      if (url) {
        return '<div class="' + (className || 'photo') + '" style="background-image:url(&quot;' +
          String(url).replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '&quot;)"></div>';
      }
      return originalPic.apply(this, arguments);
    };
    return true;
  }

  var R34_DIARY_KEY = 'maomao_diary_entries_v1';
  var R34_MEMO_KEY = 'v19.r31.memo';
  var R34_MEMO_MIGRATION_KEY = 'v19.r31.memo.diaryMigrated';

  function readDiaryEntriesSafe() {
    try {
      var raw = localStorage.getItem(R34_DIARY_KEY);
      if (raw == null || raw === '') return { ok: true, list: [] };
      var parsed = JSON.parse(raw);
      return { ok: Array.isArray(parsed), list: Array.isArray(parsed) ? parsed : [] };
    } catch (error) {
      return { ok: false, list: [] };
    }
  }

  function writeDiaryEntries(list) {
    localStorage.setItem(R34_DIARY_KEY, JSON.stringify(list));
    try {
      window.dispatchEvent(new StorageEvent('storage', { key: R34_DIARY_KEY }));
    } catch (_) {}
  }

  function isDiaryMemo(entry) {
    if (!entry || typeof entry !== 'object') return false;
    var meta = entry.meta && typeof entry.meta === 'object' ? entry.meta : {};
    if (meta.chatDrawerDeleted === true) return false;
    return entry.noteType === '备忘' || meta.noteType === '备忘' || entry.type === '备忘';
  }

  function diaryMemoToView(entry) {
    var meta = entry.meta && typeof entry.meta === 'object' ? entry.meta : {};
    return {
      id: String(entry.id),
      text: String(entry.title || entry.body || '未命名备忘'),
      done: meta.chatDrawerDone === true || entry.chatDrawerDone === true
    };
  }

  function r34DateString(date) {
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function createDiaryMemo(text, done) {
    var now = new Date();
    var iso = now.toISOString();
    return {
      id: 'memo_' + now.getTime() + '_' + Math.random().toString(36).slice(2, 8),
      date: r34DateString(now),
      title: String(text).slice(0, 80),
      body: '',
      noteType: '备忘',
      type: '备忘',
      chatDrawerDone: !!done,
      meta: { noteType: '备忘', chatDrawerDone: !!done },
      createdAt: iso,
      updatedAt: iso
    };
  }

  function seedR34MemoStorage() {
    if (!isR34) return;
    var diaryState = readDiaryEntriesSafe();
    var migrated = localStorage.getItem(R34_MEMO_MIGRATION_KEY) === '1';
    var entries = diaryState.list;

    if (!migrated) {
      var legacy = readJSON(R34_MEMO_KEY, null);
      if (Array.isArray(legacy)) {
        if (!diaryState.ok) return; // 日记数据无法解析时不覆盖原存储，也不迁移。
        legacy.forEach(function (item) {
          if (!item || typeof item.text !== 'string') return;
          entries.push(createDiaryMemo(item.text, item.done === true));
        });
        try {
          writeDiaryEntries(entries);
        } catch (_) {
          return;
        }
      }
      try { localStorage.setItem(R34_MEMO_MIGRATION_KEY, '1'); } catch (_) {}
    }

    if (!diaryState.ok) return;
    var memos = entries.filter(isDiaryMemo).sort(function (a, b) {
      return String(b.updatedAt || b.date || '').localeCompare(String(a.updatedAt || a.date || ''));
    }).slice(0, 30).map(diaryMemoToView);
    writeJSON(R34_MEMO_KEY, memos);
  }

  function sendR34MusicCommand(action) {
    var command = { action: action, at: Date.now(), nonce: Math.random().toString(36).slice(2) };
    try {
      localStorage.setItem('music_remote_command_v1', JSON.stringify(command));
      window.dispatchEvent(new CustomEvent('maomao:music-command', { detail: command }));
    } catch (_) {}
    try {
      if ('BroadcastChannel' in window) {
        new BroadcastChannel('maomao-music-control').postMessage(command);
      }
    } catch (_) {}
  }

  function installR34MusicCommands() {
    [
      ['toggleMusic', 'toggle'],
      ['nextTrack', 'next'],
      ['prevTrack', 'prev']
    ].forEach(function (pair) {
      var name = pair[0];
      var action = pair[1];
      var original = window[name];
      if (typeof original !== 'function') return;
      window[name] = function () {
        var result = original.apply(this, arguments);
        sendR34MusicCommand(action);
        return result;
      };
    });
  }

  function installR34CoverSync() {
    var savedCover = '';
    try { savedCover = localStorage.getItem('chat_list_cover_v1') || ''; } catch (_) {}

    // 聊天封面：未自定义时不用演示图，只留 .photo/.dw-photo 的 CSS 灰 #dedede；
    // 已保存的用户照片、http 封面或已有预设（snow/forest/ridge）原样保留。
    // 横幅 #homeCover 与抽屉墙纸 #drawerWallPhoto 必须同步（原稿 applyHomeCover 语义）。
    function coverCssValue(cover) {
      if (/^(snow|forest|ridge)$/.test(cover)) return 'var(--' + cover + ')';
      if (/^(data:image\/|https?:\/\/|blob:)/i.test(cover)) {
        return 'url("' + cover.replace(/"/g, '\\"') + '")';
      }
      return 'none';
    }
    function isValidCover(cover) {
      return typeof cover === 'string' && coverCssValue(cover) !== 'none';
    }
    function applyHomeCover() {
      var state = window.__MAO_V21_STATE__;
      var cover = state && typeof state.cover === 'string' ? state.cover : '';
      var value = coverCssValue(cover);
      var el = document.getElementById('homeCover');
      if (el) {
        el.classList.remove('snow', 'forest', 'ridge');
        el.style.backgroundImage = value;
      }
      var drawer = document.getElementById('drawerWallPhoto');
      if (drawer) drawer.style.backgroundImage = value;
    }
    window.applyHomeCover = applyHomeCover;

    var initialState = window.__MAO_V21_STATE__;
    if (initialState) {
      if (isValidCover(savedCover)) {
        initialState.cover = savedCover;
      } else if (/^(snow|forest|ridge)$/.test(initialState.cover || '')) {
        // 无保存记录时的预设名只是原稿演示默认，不是用户选择。
        initialState.cover = '';
      } else if (!isValidCover(initialState.cover || '')) {
        initialState.cover = '';
      }
      // 其余情况（资料里的用户照片/http 封面）原样保留。
    }
    applyHomeCover();

    function persistCover(cover) {
      if (typeof cover !== 'string' || !cover) return false;
      if (!isValidCover(cover) || /^blob:/i.test(cover)) return false;
      try {
        localStorage.setItem('chat_list_cover_v1', cover);
        localStorage.setItem('chat_list_cover_migrated_v1', '1');
        window.dispatchEvent(new StorageEvent('storage', { key: 'chat_list_cover_v1' }));
        return true;
      } catch (_) { return false; }
    }

    function readCoverFile(file, cb) {
      var reader = new FileReader();
      reader.onload = function (ev) {
        var img = new Image();
        img.onload = function () {
          try {
            var scale = Math.min(1, 1080 / img.width, 1080 / img.height);
            var canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
            var data = canvas.toDataURL('image/jpeg', 0.88);
            // 空导出不覆盖原封面（与收藏/黑名单封面同一保护）。
            cb(/^data:image\/jpeg;base64,.+/.test(data) ? data : '');
          } catch (_) { cb(''); }
        };
        img.onerror = function () { cb(''); };
        img.src = ev.target.result;
      };
      reader.onerror = function () { cb(''); };
      reader.readAsDataURL(file);
    }

    var originalSetCover = window.setCover;
    if (typeof originalSetCover === 'function') {
      window.setCover = function (cover) {
        var result = originalSetCover.apply(this, arguments);
        persistCover(cover);
        return result;
      };
    }

    // 横幅与抽屉墙纸的 onclick 都是 openCoverPicker()：改道直达系统选图，
    // 不再弹预设网格；取消/无文件不修改状态、DOM 与存储。
    function pickHomeCover() {
      var prior = document.getElementById('v21HomeCoverInput');
      if (prior) prior.remove();
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.id = 'v21HomeCoverInput';
      input.hidden = true;
      document.body.appendChild(input);
      input.addEventListener('cancel', function () { input.remove(); }, { once: true });
      input.onchange = function () {
        var file = input.files && input.files[0];
        input.remove();
        if (!file) return;
        readCoverFile(file, function (data) {
          if (!data) {
            if (typeof window.toast === 'function') window.toast('封面处理失败，已保留原图');
            return;
          }
          var current = window.__MAO_V21_STATE__;
          var previous = current ? current.cover : '';
          if (current) current.cover = data;
          if (!persistCover(data)) {
            if (current) current.cover = previous;
            applyHomeCover();
            if (typeof window.toast === 'function') window.toast('封面保存失败，已保留原图');
            return;
          }
          applyHomeCover();
        });
      };
      input.click();
    }
    window.openCoverPicker = pickHomeCover;
    window.changeHomeCover = pickHomeCover;

    // 兼容第四轮曾保存到 MAOMAOWallpaperStore 的首页封面：仅迁移一次到正式 chat_list_cover_v1。
    if (!savedCover && window.MAOMAOWallpaperStore && typeof window.MAOMAOWallpaperStore.getByKey === 'function') {
      Promise.resolve().then(function () {
        return window.MAOMAOWallpaperStore.getByKey('home_cover_bg');
      }).then(function (legacy) {
        if (!legacy || !/^data:image\//i.test(String(legacy))) return;
        var existing = '';
        try { existing = localStorage.getItem('chat_list_cover_v1') || ''; } catch (_) {}
        if (existing) return;
        var cur = window.__MAO_V21_STATE__;
        if (cur && isValidCover(cur.cover || '')) return; // 已有用户照片/http 封面不被旧迁移覆盖
        try {
          localStorage.setItem('chat_list_cover_v1', String(legacy));
          localStorage.setItem('chat_list_cover_migrated_v1', '1');
        } catch (_) { return; }
        var current = window.__MAO_V21_STATE__;
        if (current) current.cover = String(legacy);
        if (typeof window.applyHomeCover === 'function') window.applyHomeCover();
      }).catch(function () {});
    }
  }

  function installR34MemoSync() {
    var items = window.__MAO_V21_MEMO_ITEMS__;
    if (!Array.isArray(items) || typeof window.saveMemo !== 'function') return;

    var knownIds = new Set(items.map(function (item) { return item && item.id; }).filter(Boolean));
    var originalSaveMemo = window.saveMemo;

    window.saveMemo = function () {
      var result = originalSaveMemo.apply(this, arguments);
      var current = window.__MAO_V21_MEMO_ITEMS__;
      var diaryState = readDiaryEntriesSafe();
      if (!Array.isArray(current) || !diaryState.ok) return result;

      var entries = diaryState.list;
      var changed = false;
      var nowIso = new Date().toISOString();

      current.forEach(function (item) {
        if (!item || typeof item.text !== 'string') return;
        if (!item.id) {
          var created = createDiaryMemo(item.text, item.done === true);
          item.id = created.id;
          entries.unshift(created);
          changed = true;
          return;
        }

        var target = entries.find(function (entry) { return entry && String(entry.id) === String(item.id); });
        if (!target) {
          var restored = createDiaryMemo(item.text, item.done === true);
          restored.id = String(item.id);
          entries.unshift(restored);
          changed = true;
          return;
        }

        var meta = target.meta && typeof target.meta === 'object' ? target.meta : (target.meta = {});
        var nextText = String(item.text).slice(0, 80);
        var itemChanged = false;
        if (target.title !== nextText) {
          if (!target.body || target.body === target.title) target.body = nextText;
          target.title = nextText;
          itemChanged = true;
        }
        if (meta.chatDrawerDone !== (item.done === true)) {
          meta.chatDrawerDone = item.done === true;
          target.chatDrawerDone = item.done === true;
          itemChanged = true;
        }
        if (itemChanged) {
          target.updatedAt = nowIso;
          changed = true;
        }
      });

      knownIds.forEach(function (id) {
        if (current.some(function (item) { return item && String(item.id) === String(id); })) return;
        var target = entries.find(function (entry) { return entry && String(entry.id) === String(id); });
        if (!target) return;
        if (!target.meta || typeof target.meta !== 'object') target.meta = {};
        target.meta.chatDrawerDeleted = true;
        target.meta.chatDrawerDeletedAt = nowIso;
        target.updatedAt = nowIso;
        changed = true;
      });

      if (changed) {
        try { writeDiaryEntries(entries); } catch (_) {}
      }
      writeJSON(R34_MEMO_KEY, current);
      knownIds = new Set(current.map(function (item) { return item && item.id; }).filter(Boolean));
      return result;
    };
  }

  seedR34MemoStorage();

  function installR34MomentSync() {
    var MOMENTS_KEY = 'moments';
    function imageValue(value) {
      var raw = typeof value === 'string' ? value.trim() : '';
      if (!raw) return '';
      if (/^(data:image\/|blob:|https?:\/\/|\.\.?\/|\/)/i.test(raw)) return raw;
      return '';
    }
    function authorName(item) {
      if (item.authorName || item.userName || item.name) return item.authorName || item.userName || item.name;
      if (item.isMe || item.authorId === 'me') return myProfile().nickname || '我';
      var roles = readJSON('ai_custom_characters', []);
      var id = String(item.authorId || item.roleId || item.characterId || '');
      var role = Array.isArray(roles) && roles.find(function (item) { return item && String(item.id) === id; });
      return role ? (role.name || role.nickname || '朋友圈') : '朋友圈';
    }
    function renderMomentCard() {
      var box = document.querySelector('.drawer-moments');
      if (!box) return;
      var list = [];
      if (window.PhoneStorage && typeof window.PhoneStorage.getMoments === 'function') {
        var stored = window.PhoneStorage.getMoments();
        list = Array.isArray(stored) ? stored : (stored && Array.isArray(stored.data) ? stored.data : []);
      } else {
        list = readJSON(MOMENTS_KEY, []);
      }
      list = (Array.isArray(list) ? list : []).filter(function (item) {
        return item && item.deletedInV21 !== true && item.visibility !== 'private' && (item.content || item.imageData || item.image || (Array.isArray(item.images) && item.images.length));
      });
      var count = box.querySelector('.dm-head span:last-child');
      if (count) count.textContent = String(Math.min(list.length, 99)).padStart(2, '0');
      box.querySelectorAll('.moment-card,.list-empty').forEach(function (node) { node.remove(); });
      if (!list.length) {
        var empty = document.createElement('button');
        empty.type = 'button';
        empty.className = 'list-empty';
        empty.style.width = '100%';
        empty.style.textAlign = 'left';
        empty.textContent = '暂无朋友圈，点击进入朋友圈。';
        empty.addEventListener('click', function () { if(typeof window.go==='function')window.go('moments',true);else location.href='r21.html?page=moments'; });
        box.appendChild(empty);
        return;
      }
      var item = list[0];
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'moment-card';
      var image = imageValue(item.imageData || item.image || (Array.isArray(item.images) ? item.images[0] : ''));
      card.innerHTML = '<span class="m-head"><span class="m-av"></span><span class="m-meta"><span class="serif"></span>' +
        '<span class="mono">LATEST MOMENT</span></span></span><span class="m-text"></span>' +
        (image ? '<span class="m-photo"><span class="r34-photo-date">MOMENT</span></span>' : '');
      card.querySelector('.serif').textContent = authorName(item);
      card.querySelector('.m-text').textContent = String(item.content || '');
      var rawAvatar = item.avatar || item.authorAvatar || '';
      var avatar = isRetiredAvatar(rawAvatar) ? '' : imageValue(rawAvatar);
      if (avatar) card.querySelector('.m-av').style.backgroundImage = 'url("' + avatar.replace(/"/g, '\\"') + '")';
      if (image) card.querySelector('.m-photo').style.backgroundImage = 'url("' + image.replace(/"/g, '\\"') + '")';
      card.addEventListener('click', function () { if(typeof window.go==='function')window.go('moments',true);else location.href='r21.html?page=moments'; });
      box.appendChild(card);
    }
    renderMomentCard();
    window.addEventListener('storage', function (event) {
      // The event key is a wake-up signal only: re-read the active account's
      // moment repository. Ordinary accounts may still have multiple own
      // prefixes; never accept another account's key or scoped bare keys.
      var policy = window.ChatMessagePolicy;
      var key = policy && typeof policy.decodeScopedStorageKey === 'function'
        ? policy.decodeScopedStorageKey(event && event.key)
        : (function (raw) {
            if (typeof raw !== 'string') return '';
            var scope = window.__MAO_ACCOUNT_SCOPE__;
            if (scope && !scope.ready) return '';
            if(scope && typeof scope.decodeStorageEventKey==='function')return scope.decodeStorageEventKey(raw);
            var namespace = '__mao_account_v1__';
            if (scope && scope.role !== 'super_admin') {
              var prefix = namespace + encodeURIComponent(scope.accountId) + '__';
              if (!raw.startsWith(prefix)) return '';
              while (raw.startsWith(prefix)) raw = raw.slice(prefix.length);
            }
            return raw.startsWith(namespace) ? '' : raw;
          })(event && event.key);
      if (key === MOMENTS_KEY) renderMomentCard();
    });
  }


  // Reuse the authorized directory and existing signed R34 list. Do not cache
  // protected HTML or bypass the Worker account probe previously made by reloads.
  function installR34RootContacts() {
    var initialScope = window.__MAO_ACCOUNT_SCOPE__;
    if (!initialScope || !initialScope.ready || typeof initialScope.retry !== 'function') return;
    var owner=initialScope.accountId, epoch=0, renderContacts=null, bound=false, pokeLoader=null, avatarLoader=null, momentsLoader=null, momentLocal=null;
    var originalGo=window.go;
    function ready() {
      var scope=window.__MAO_ACCOUNT_SCOPE__;
      return scope===initialScope && scope.ready && scope.accountId===owner && navigator.onLine!==false;
    }
    function esc(value){return String(value==null?'':value).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
    function safeImage(value){value=String(value||'');return !isRetiredAvatar(value)&&/^(https?:\/\/|data:image\/|blob:)/i.test(value)?value:'';}
    function refreshList() {
      var next=buildConversations(), flags=window.__MAO_V21_FLAGS__;
      Object.keys(flags).forEach(function(id){delete flags[id];});
      Object.assign(flags,next.flags);
      window.__MAO_V21_CONVERSATIONS__=next.rows;
      window.__MAO_V21_META__=next.meta;
      window.__MAO_V21_AVATARS__=next.avatars;
      window.renderHome();
    }
    function refreshContacts() {
      var runtime=window.MaoV21Chat;
      if(!runtime || typeof runtime.listContacts!=='function' || !ready()) return false;
      var root=window.v21R34CreateContactRoot();
      if(!renderContacts)renderContacts=window.MaoRootContacts.createRenderer(runtime,esc,safeImage);
      renderContacts(); root.querySelectorAll('.folder,.contact').forEach(window.syncDrawer);
      // Same visible labels and bracketed Chinese reading as the signed R21
      // contact page; limit binding to this newly mounted root, not CHATS.
      bindContactLabels(root);
      if(!bound){
        window.MaoRootContacts.bindActions(runtime,function(person){
          if(ready()) {showContactRootProfile(person,esc,safeImage);bindContactLabels(document.getElementById('overlay'));}
        },function(row){return ready() && !!row.closest('#p-contacts.active');});
        bound=true;
      }
      return true;
    }
    function bindContactLabels(root) {
      var labels={'FRIEND':'好友','GROUP':'群资料','CONTACT INDEX':'通讯录档案','PROFILE':'个人资料','ROLE':'角色'};
      root.querySelectorAll('.role-label,.folder-title small,.sysheader>span').forEach(function(el){
        var en=el.textContent.trim(),zh=labels[en];if(!zh||el.dataset.translateReady)return;
        el.dataset.translateReady='1';el.classList.add('translate-label');
        if(!el.closest('button')){el.setAttribute('role','button');el.tabIndex=0;}
        function flip(e){e.stopPropagation();var toZh=el.textContent.trim()===en;el.textContent=toZh?'[ '+zh+' ]':en;el.classList.toggle('translated',toZh);
          el.style.fontFamily=toZh?'var(--serif)':'';el.style.letterSpacing=toZh?'1.5px':'';}
        el.addEventListener('click',flip);
        if(!el.closest('button'))el.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();flip(e);}});
      });
    }

    function safeProfileName(profile){return String(profile.nickname||profile.name||profile.wechatId||'我').trim()||'我';}
    function waitMeRuntime(){
      if(typeof window.MaoV21Chat?.listContacts==='function')return Promise.resolve(true);
      var script=document.getElementById('r34-search-runtime');if(!script||script.dataset.state==='failed')return Promise.resolve(false);
      return new Promise(function(resolve){var finished=false,timer=setTimeout(done,1500);function done(){if(finished)return;finished=true;clearTimeout(timer);script.removeEventListener('load',done);script.removeEventListener('error',done);resolve(typeof window.MaoV21Chat?.listContacts==='function');}script.addEventListener('load',done);script.addEventListener('error',done);if(typeof window.MaoV21Chat?.listContacts==='function')done();});
    }
    function loadMePokeSettings(){
      if(window.MaoChatPoke&&typeof window.MaoChatPoke.openSettings==='function')return Promise.resolve(true);
      if(pokeLoader)return pokeLoader;
      pokeLoader=new Promise(function(resolve){
        var script=document.createElement('script');
        script.src=base?new URL('chat-poke-r21.js'+new URL(base).search,base).href:new URL('../../shared/js/chat-poke-r21.js',location.href).href;
        script.async=true;
        var finished=false,timer=setTimeout(function(){finish(false);},1500);
        function finish(ok){if(finished)return;finished=true;clearTimeout(timer);if(!ok)pokeLoader=null;resolve(ok);}
        script.onload=function(){finish(!!window.MaoChatPoke?.openSettings);};
        script.onerror=function(){finish(false);};
        document.head.appendChild(script);
      });
      return pokeLoader;
    }
    function loadMeAvatarAppearance(){
      if(window.MaoAvatarAppearance?.isEnabled)return Promise.resolve(true);
      if(avatarLoader)return avatarLoader;
      avatarLoader=new Promise(function(resolve){var script=document.createElement('script'),finished=false;
        script.src=base?new URL('avatar-appearance.js'+new URL(base).search,base).href:new URL('../../shared/js/avatar-appearance.js',location.href).href;
        var timer=setTimeout(function(){finish(false);},1500);
        function finish(ok){if(finished)return;finished=true;clearTimeout(timer);if(!ok)avatarLoader=null;resolve(ok);}
        script.onload=function(){finish(!!window.MaoAvatarAppearance?.isEnabled);};script.onerror=function(){finish(false);};document.head.appendChild(script);
      });return avatarLoader;
    }

    function loadMomentDependencies(){
      if(window.PhoneStorage?.MediaRepository&&window.MaoLivePhoto?.descriptor)return Promise.resolve(true);
      if(momentsLoader)return momentsLoader;
      function load(name,present){if(present())return Promise.resolve(true);return new Promise(function(resolve){var script=document.createElement('script'),finished=false;
        script.src=base?new URL(name+'.js'+new URL(base).search,base).href:new URL('../../shared/js/'+name+'.js',location.href).href;
        var timer=setTimeout(function(){finish(false);},1800);function finish(ok){if(finished)return;finished=true;clearTimeout(timer);resolve(ok);}
        script.onload=function(){finish(present());};script.onerror=function(){finish(false);};document.head.appendChild(script);
      });}
      momentsLoader=Promise.all([load('phone/storage/media-repository',function(){return typeof window.PhoneStorage?.MediaRepository==='function';}),load('phone/live-photo',function(){return typeof window.MaoLivePhoto?.descriptor==='function';})]).then(function(results){if(!results.every(Boolean))momentsLoader=null;return results.every(Boolean);});
      return momentsLoader;
    }
    function bindMomentLabels(root){
      // Only the existing visible timeline labels; do not translate user text.
      var labels={'POSTS':'动态','FRIENDS':'好友','ARCHIVE / 2026':'档案 / 2026','TIMELINE / NOV 2026':'时间轴 / 11月 2026','COMMENT':'评论','ACTION':'操作','CONFIRM':'确认'};
      root.querySelectorAll('.stat small,.coverstamp,.mono.muted,.b4-meta>span,.sysheader>span').forEach(function(el){
        if(el.children.length||el.matches('button,input,textarea,select,option,[onclick]')||el.dataset.translateReady)return;
        var en=el.textContent.trim(),zh=labels[en]||meLabelChinese(en);if(!zh)return;
        el.dataset.translateReady='1';el.classList.add('translate-label');if(!el.closest('button')){el.setAttribute('role','button');el.tabIndex=0;}
        function turn(e){e.stopPropagation();window.flip(el,en,'[ '+zh+' ]');}
        el.addEventListener('click',turn);if(!el.closest('button'))el.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();turn(e);}});
      });
    }
    function installLocalMoments(){
      if(momentLocal)return momentLocal;
      var runtime=window.MaoV21Chat,d=window.v21R34MomentDependencies(),state=d.state;
      if(!Array.isArray(state.posts))state.posts=[];
      var rootMedia=window.MaoRootMoments.createMediaController(Object.assign({},d,{scopeReady:ready}));
      var projection=window.MaoRootMoments.createProjection(runtime,function(){return state;},safeImage,function(){return window.__MAO_V21_AVATARS__;});
      var temporaryCommentUrls=new Set(),labelStyles=new WeakMap(),cancelCommentPress=null;
      function active(){return ready()&&state.page==='moments'&&!!document.querySelector('#p-moments.active');}
      var priorShow=window.showOverlay,priorClose=window.closeOverlay;
      window.showOverlay=function(){rootMedia.releaseMomentPreview();return priorShow.apply(this,arguments);};
      window.closeOverlay=function(){rootMedia.releaseMomentPreview();return priorClose.apply(this,arguments);};
      window.flip=function(el,en,zh){
        if(!labelStyles.has(el))labelStyles.set(el,{font:el.style.fontFamily,spacing:el.style.letterSpacing});
        var original=labelStyles.get(el),toZh=el.textContent.trim()===en;el.style.transition='all .3s var(--route-ease)';el.textContent=toZh?zh:en;el.classList.toggle('translated',toZh);el.style.fontFamily=toZh?'var(--serif)':original.font;el.style.letterSpacing=toZh?'1.5px':original.spacing;
        if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&el.animate){el.getAnimations().filter(function(a){return a.id==='archive-label';}).forEach(function(a){a.cancel();});var a=el.animate([{opacity:.25},{opacity:1}],{duration:300,easing:'cubic-bezier(.25,.8,.25,1)'});a.id='archive-label';}
      };
      function commentPic(src,remove){
        src=safeImage(src);if(!src)return '';
        var style='background-image:url('+JSON.stringify(src)+')';
        return '<button class="paperpic comment-paper" aria-label="'+(remove?'移除待发送图片':'查看评论图片')+'" data-comment-image="'+esc(src)+'" onclick="'+(remove?'removeCommentImage(this)':'imageOverlay(this.dataset.commentImage)')+'"><div class="photo" style="'+esc(style)+'"></div></button>';
      }
      window.commentHTML=function(c,j){
        if(typeof c==='string')return '<p class="b3-comment" data-comment-index="'+j+'">'+esc(c)+'</p>';
        return '<div class="image-comment b3-comment" data-comment-index="'+j+'"><span>'+esc(c.name||'')+(c.replyToName?' 回复 '+esc(c.replyToName):'')+': '+esc(c.text)+'</span>'+commentPic(c.image,false)+'</div>';
      };
      function commentDraftHTML(post){return post.commentImage?commentPic(post.commentImage,true)+'<span class="mono muted">[ REMOVE ]</span>':'';}
      function releaseCommentUrl(url){if(temporaryCommentUrls.delete(url))URL.revokeObjectURL(url);}
      window.pickCommentImage=function(i){
        var post=state.posts[i],owner=window.__MAO_ACCOUNT_SCOPE__;if(!post||!active())return;
        var input=document.createElement('input');input.type='file';input.accept='image/*';input.hidden=true;document.body.appendChild(input);
        input.addEventListener('cancel',function(){input.remove();},{once:true});
        input.onchange=function(){var file=input.files&&input.files[0];input.remove();if(!file||!active()||window.__MAO_ACCOUNT_SCOPE__!==owner||!state.posts.includes(post))return;
          prepareCommentPhoto(state,post,file,owner,commentDraftHTML,temporaryCommentUrls);
        };input.click();
      };
      window.removeCommentImage=function(button){if(!active())return;var draft=button.closest('.comment-draft'),post=state.posts[Number(draft.id.replace('commentDraft',''))];if(!post)return;releaseCommentUrl(post.commentImage);delete post.commentImage;draft.innerHTML='';};
      window.togglePostDrawer=function(i,button){if(!active()||!state.posts[i])return;var post=state.posts[i];post.open=!post.open;var item=button.closest('.timeline-item');item.classList.toggle('open',post.open);window.syncDrawer(item);if(post.open)item.querySelector('input')?.focus({preventScroll:true});};
      window.renderPosts=function(){if(!active())return;
        window.MaoRootMoments.decorateComments(state,d.$,d.$$,esc,window.syncDrawer,function(){window.MaoRootMoments.renderBaseFeed(state,d.$,d.pic,esc,rootMedia,window.commentHTML,commentDraftHTML);});
        window.MaoRootMoments.decorateVisibility(state,d.$$,function(){});projection.paintMomentAvatars();bindMomentLabels(document.getElementById('p-moments'));
      };
      window.openMomentPhoto=rootMedia.openMomentPhoto;window.playMomentLive=rootMedia.playMomentLive;
      window.b3CommentOwned=function(c){return typeof c==='object'&&c!==null&&(c.own===true||c.authorId==='me');};
      window.b3Reply=function(){window.toast('评论已变化，请重新选择。');};window.b3CancelReply=function(){};
      window.b3DeleteComment=function(i,j){if(!active())return;var post=state.posts[i],c=post?.comments?.[j];if(!c)return;if(!window.b3CommentOwned(c))return window.toast('只能删除自己的评论');
        window.showOverlay('<div class="sysheader b2-head"><span>COMMENT</span><span>ACTION</span></div><button class="setting-row" data-i="01" onclick="b3ConfirmDeleteComment('+i+','+j+')"><span>删除这条评论</span><span class="value">[ DELETE ]</span></button>'+d.closeBtn);
        bindMomentLabels(document.getElementById('overlayContent'));
      };
      window.b3ConfirmDeleteComment=function(i,j){if(!active())return;var post=state.posts[i],c=post?.comments?.[j];if(!c||!window.b3CommentOwned(c))return window.toast('只能删除自己的评论');window.closeOverlay();var res=window.__MAO_V21_DELETE_COMMENT__(post.formalId,c);if(!res?.ok)return window.toast(res?.code==='FORBIDDEN'?'只能删除自己的评论':'评论未删除，请重试。');post.comments.splice(j,1);window.renderPosts();};
      window.deletePost=function(i){if(!active())return;var post=state.posts[i];if(!post?.own)return;window.confirmAction('删除这条动态？','仅删除当前样机的动态及其评论。',function(){var at=state.posts.indexOf(post);if(at>=0){releaseCommentUrl(post.commentImage);state.posts.splice(at,1);window.renderPosts();}});};
      window.addComment=function(event){event.preventDefault();window.toast('评论未保存，请重试。');};
      window.MaoRootMoments.installInteractions(runtime,function(){return state;},projection.paintMomentAvatars,active);
      momentLocal={
        mount:function(){var root=window.v21R34CreateMomentsRoot();cancelCommentPress=window.MaoRootMoments.bindCommentActions(state,d.$,d.$$,active)||cancelCommentPress;return root;},
        refresh:function(){if(!active())return;var profile=myProfile(),people=null;try{if(window.PhoneStorage?.getCharacters)people=window.PhoneStorage.getCharacters();}catch(_){}if(!Array.isArray(people))people=readJSON('ai_custom_characters',[]);var count=(Array.isArray(people)?people:[]).filter(function(item){return item&&item.id!=null&&String(item.id).charAt(0)!=='g';}).length;
          window.MaoRootMoments.syncHeader(profile,safeProfileName(profile),window.MaoRootMe.safeAvatar,count);projection.syncMoments();window.renderPosts();window.v21LoadMomentsCover?.();
        },
        prepareCompose:function(){if(!active())return false;
          // Historical image-comment previews cannot be sent by the current
          // formal comment API. Never silently discard one when handing off
          // to a different document; keep it here until explicitly removed.
          if(state.posts.some(function(post){return !!post.commentImage;})){window.toast('请先处理待发送的图片评论草稿，避免切换后丢失。');return false;}
          var rows=state.posts.filter(function(post){return post.formalId&&(post.open||post.commentText||post.replyToId||post.replyTo);}).map(function(post){return {formalId:post.formalId,open:post.open,commentText:post.commentText,replyTo:post.replyTo,replyToId:post.replyToId,replyToName:post.replyToName};});
          try{if(rows.length)sessionStorage.setItem('mao_local_moment_drafts',JSON.stringify({owner:initialScope.accountId,rows:rows}));else sessionStorage.removeItem('mao_local_moment_drafts');return true;}catch(_){window.toast('评论草稿暂无法保留，请重试。');return false;}
        },
        leave:function(){cancelCommentPress?.();rootMedia.resetMomentThumbnails();rootMedia.releaseMomentPreview();},
        clear:function(){cancelCommentPress?.();cancelCommentPress=null;rootMedia.resetMomentThumbnails();rootMedia.releaseMomentPreview();temporaryCommentUrls.forEach(function(url){URL.revokeObjectURL(url);});temporaryCommentUrls.clear();state.posts.splice(0);document.getElementById('p-moments')?.remove();}
      };
      window.addEventListener('mao:role-moments-saved',function(){if(active()&&!document.activeElement?.matches('textarea,input,[contenteditable]'))momentLocal.refresh();});
      window.addEventListener('pagehide',function(){momentLocal.clear();});
      return momentLocal;
    }

    function meLabelChinese(en){
      var labels={'FRIENDS':'好友','MOMENTS':'动态','ARCHIVES':'档案','SYSTEM ARCHIVE':'系统档案','PERSONAL':'个人功能','FAVORITES':'收藏','BLOCKED':'黑名单','PRIVACY':'隐私','LIBRARY':'资料库','SHAKE':'摇一摇','PREVIEW':'预览','PORTRAIT':'肖像'};
      if(labels[en])return labels[en];var m;
      if((m=en.match(/^(UID|ID|G)\s*:\s*(\d+)$/i)))return ({UID:'用户编号',ID:'编号',G:'群编号'})[m[1].toUpperCase()]+' '+m[2];
      if((m=en.match(/^@([\w.]+)(?:\s*·\s*UID:(\d+))?$/i)))return '账号 @'+m[1]+(m[2]?' · 用户编号 '+m[2]:'');
      if((m=en.match(/^(GROUP|PAIRED|RECORD|PORTRAIT|FILE|IMAGE|ARCHIVE|INDEX)\s*\/\s*(\d+)$/i)))return ({GROUP:'分组',PAIRED:'配对',RECORD:'记录',PORTRAIT:'肖像',FILE:'文件',IMAGE:'影像',ARCHIVE:'档案',INDEX:'索引'})[m[1].toUpperCase()]+' / '+m[2];
      if((m=en.match(/^(EST\.)\s*(.+)$/i)))return '始于 '+m[2];
      return '';
    }
    function bindMeLabels(root){
      root.querySelectorAll('.section-label>span,.sysheader>span,.stat small,.folder-title small,.archive-link .mono,.me-hero .topline>span,.index,.mono.muted').forEach(function(el){
        if(el.children.length||el.matches('button,input,textarea,select,option,[onclick]')||el.closest('[data-en]')||el.dataset.translateReady)return;
        var en=el.textContent.trim(),zh=meLabelChinese(en);if(!zh)return;
        var original={font:el.style.fontFamily,spacing:el.style.letterSpacing};
        el.dataset.translateReady='1';el.classList.add('translate-label');
        if(!el.closest('button')){el.setAttribute('role','button');el.tabIndex=0;}
        function flip(e){e.stopPropagation();var toZh=el.textContent.trim()===en;el.style.transition='all .3s var(--route-ease)';el.textContent=toZh?'[ '+zh+' ]':en;el.classList.toggle('translated',toZh);el.style.fontFamily=toZh?'var(--serif)':original.font;el.style.letterSpacing=toZh?'1.5px':original.spacing;
          if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&el.animate){el.getAnimations().filter(function(a){return a.id==='archive-label';}).forEach(function(a){a.cancel();});var animation=el.animate([{opacity:.25},{opacity:1}],{duration:300,easing:'cubic-bezier(.25,.8,.25,1)'});animation.id='archive-label';}
        }
        el.addEventListener('click',flip);
        if(!el.closest('button'))el.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();flip(e);}});
      });
    }
    function refreshMe(){
      var runtime=window.MaoV21Chat;
      if(!ready()||typeof runtime?.listContacts!=='function'||typeof runtime?.listMoments!=='function'||!window.MaoChatPoke?.openSettings||!window.MaoAvatarAppearance?.isEnabled||!window.MaoChatGrayscale?.refreshPersonalRoot)return false;
      var root=window.v21R34CreateMeRoot(),profile=myProfile();
      window.MaoRootMe.syncHeader(profile,safeProfileName(profile),window.MaoRootMe.safeAvatar,myProfile);
      window.MaoRootMe.render(runtime,safeImage);
      window.MaoChatGrayscale.refreshPersonalRoot();root.querySelectorAll('.folder').forEach(window.syncDrawer);bindMeLabels(root);
      return true;
    }
    window.viewProfile=function(){
      if(!ready()||window.__MAO_V21_STATE__?.page!=='me')return;
      var profile=myProfile();window.MaoRootMe.showSelfProfile(profile,safeProfileName(profile),esc,window.MaoRootMe.safeAvatar);
      bindMeLabels(document.getElementById('overlayContent'));
    };
    window.editProfile=function(){if(ready()&&window.__MAO_V21_STATE__?.page==='me')window.go('editRecord');};

    window.v21OpenConversation=function(id,type,name,mid){
      if(!ready()||!id||!name)return;
      var query=new URLSearchParams({chat:String(id),name:String(name),type:type==='group'?'group':'role'});
      if(mid)query.set('mid',String(mid));
      location.href='r21.html?'+query.toString();
    };
    async function route(page, historyMode) {
      var turn=++epoch, requestedAt=Date.now(),pokeReady=page==='me'?Promise.all([waitMeRuntime(),loadMePokeSettings(),loadMeAvatarAppearance()]):page==='moments'?Promise.all([waitMeRuntime(),loadMomentDependencies(),loadMeAvatarAppearance()]):null;
      await initialScope.retry();
      if(pokeReady)await pokeReady;
      if(turn!==epoch || !ready() || initialScope.lastVerifiedAt<requestedAt) return;
      // A failed optional runtime load retains the existing formal contact route.
      if(page==='contacts'&&!refreshContacts()){
        location.href='r21.html?page=contacts';return;
      }
      if(page==='me'&&!refreshMe()){location.href='r21.html?page=me';return;}
      if(page==='moments'){if(typeof window.MaoV21Chat?.listMoments!=='function'||!window.PhoneStorage?.MediaRepository||!window.MaoLivePhoto?.descriptor){location.href='r21.html?page=moments';return;}installLocalMoments().mount();}
      if(page==='home')refreshList();
      if(turn!==epoch||!ready())return;
      if(page!=='moments')momentLocal?.leave();
      window.v21R34ShowRoot(page);
      if(page==='moments')momentLocal.refresh();
      if(historyMode!=='pop'){
        var url=new URL(location.href);
        if(page==='contacts'||page==='me'||page==='moments')url.searchParams.set('page',page);else url.searchParams.delete('page');
        if(url.href!==location.href)history[historyMode==='replace'?'replaceState':'pushState'](history.state,'',url.href);
      }
    }
    window.go=function(page){
      var active=window.__MAO_V21_STATE__?.page;
      if(page==='contacts'||page==='addContact'){
        // No request when simply closing an existing open overlay.
        if(active==='contacts'&&ready()){window.closeOverlay();return;}
        return route('contacts');
      }
      if(page==='me'){if(active==='me'&&ready()){window.closeOverlay();return;}return route('me');}
      if(page==='moments')return route('moments');
      if(page==='home'&&['contacts','me','moments'].includes(active))return route('home');
      if(active==='moments'&&page==='composeMoment'){if(!momentLocal?.prepareCompose())return;++epoch;momentLocal.leave();window.closeOverlay();location.href='r21.html?page=composeMoment&fromRoot=moments';return;}
      if(active==='me'&&meChildPages.includes(page)){++epoch;window.closeOverlay();location.href='r21.html?'+new URLSearchParams({page:page,fromRoot:'me'}).toString();return;}
      ++epoch;return originalGo.apply(this,arguments);
    };
    window.addFriend=function(){window.closeDrawer();window.closeOverlay();window.go('contacts');};
    window.addEventListener('popstate',function(){var page=new URL(location.href).searchParams.get('page');route(['contacts','me','moments'].includes(page)?page:'home','pop');});
    window.addEventListener('pageshow',function(event){if(event.persisted&&window.__MAO_V21_STATE__?.page==='moments'&&!document.getElementById('p-moments'))route('moments','pop');});
    window.addEventListener('mao:account-scope-paused',function(){++epoch;var root=document.getElementById('p-contacts');if(root)root.querySelectorAll('.contact,.letter,.list-empty').forEach(function(el){el.remove();});var me=document.getElementById('p-me');if(me)me.remove();momentLocal?.clear();window.closeOverlay();if(['contacts','me','moments'].includes(window.__MAO_V21_STATE__?.page)){var content=document.getElementById('overlayContent');if(content)content.replaceChildren();}});
    window.addEventListener('mao:account-scope-ready',function(){if(ready()){if(window.__MAO_V21_STATE__?.page==='contacts')refreshContacts();else if(window.__MAO_V21_STATE__?.page==='me'){if(refreshMe())window.v21R34ShowRoot('me');}else if(window.__MAO_V21_STATE__?.page==='moments'&&momentLocal){momentLocal.mount();window.v21R34ShowRoot('moments');momentLocal.refresh();}else refreshList();}});
    if(['contacts','me','moments'].includes(params.get('page')))route(params.get('page'),'replace');
  }

  function installR34() {
    if (!r34AvatarReady && window.__MAO_V21_INSTALL_R34_AVATARS__() && typeof window.renderHome === 'function') window.renderHome();
    installR34MomentSync();
    installR34MemoSync();
    installR34MusicCommands();
    // Apply the explicit list cover after the profile fallback.

    var profile = myProfile();
    var state = window.__MAO_V21_STATE__;
    if (state) {
      if (profile.nickname || profile.name) state.name = profile.nickname || profile.name;
      if (profile.wechatId || profile.account) {
        state.handle = '@' + String(profile.wechatId || profile.account).replace(/^@/, '');
      }
      if (profile.avatar || profile.avatarUrl || profile.portrait) {
        state.avatar = profile.avatar || profile.avatarUrl || profile.portrait;
      }
      if (profile.cover && !/^(snow|forest|ridge)$/.test(profile.cover)) state.cover = profile.cover;
      if (typeof window.renderDrawer === 'function') window.renderDrawer();
      if (typeof window.applyHomeCover === 'function') window.applyHomeCover();
    }

    installR34CoverSync();
    var initialSignature = profile.sign || profile.signature || profile.signatureText || '';
    if (initialSignature) {
      localStorage.setItem('v19.r31.signature', String(initialSignature).slice(0, 8));
      if (typeof window.drawSignature === 'function') window.drawSignature();
    }
    var originalSaveSignature = window.saveSignature;
    if (typeof originalSaveSignature === 'function') {
      window.saveSignature = function () {
        var result = originalSaveSignature.apply(this, arguments);
        try {
          var next = localStorage.getItem('v19.r31.signature') || '';
          var current = readJSON('myProfile', {});
          current.sign = next;
          current.signature = next;
          current.signatureText = next;
          writeJSON('myProfile', current);
          if (window.MaskSystem && typeof window.MaskSystem.syncActiveFromProfile === 'function') {
            window.MaskSystem.syncActiveFromProfile(current);
          }
        } catch (_) {}
        return result;
      };
    }

    var originalGo = window.go;
    window.go = function (page) {
      if (page === 'addContact') {
        location.href = 'r21.html?page=contacts';
        return;
      }
      if (page && page !== 'home') {
        location.href = 'r21.html?page=' + encodeURIComponent(page);
        return;
      }
      return originalGo.apply(this, arguments);
    };

    window.addFriend = function () {
      closeOverlay();
      location.href = 'r21.html?page=contacts';
    };
    window.newGroup = function () {
      closeOverlay();
      if (typeof window.toast === 'function') window.toast('群聊创建待接入正式群管理。');
    };

    window.openChat = function (id, mid) {
      var meta = (window.__MAO_V21_META__ || {})[id] || {};
      var query = new URLSearchParams({
        chat: id,
        name: meta.name || id,
        type: meta.type || 'role'
      });
      if (mid != null && mid !== '') query.set('mid',String(mid));
      location.href = 'r21.html?' + query.toString();
    };

    window.swipeAction = function (button, actionIndex) {
      var row = button.closest('.archive-swipe');
      if (!row) return;
      var id = row.dataset.conversation;
      var meta = (window.__MAO_V21_META__ || {})[id] || { type: 'role' };
      var flags = window.__MAO_V21_FLAGS__ || {};
      var current = flags[id] || (flags[id] = { pinned: false, unread: false, deleted: false });

      if (actionIndex === 3) {
        if (typeof window.confirmAction !== 'function') return;
        window.confirmAction(
          '删除该会话入口？',
          '只会从当前列表隐藏，不会删除聊天记录、角色资料或群数据。',
          function () {
            var key = meta.type === 'group' ? 'hidden_chat_group_ids' : 'hidden_chat_dialog_ids';
            var hidden = readJSON(key, []);
            if (!Array.isArray(hidden)) hidden = [];
            if (hidden.map(String).indexOf(String(id)) === -1) hidden.push(String(id));
            writeJSON(key, hidden);
            current.deleted = true;
            if (typeof window.renderHome === 'function') window.renderHome();
          }
        );
        return;
      }

      if (actionIndex === 0) {
        current.pinned = !current.pinned;
        localStorage.setItem('chat_pin_' + id, current.pinned ? 'true' : 'false');
      } else if (actionIndex === 2) {
        var unread = !(current.unread === true);
        current.unread = unread;
        var now = String(Date.now());
        localStorage.setItem('r91_unread_' + id, unread ? '1' : '0');
        localStorage.setItem('chat_lastread_' + id, unread ? '0' : now);
        if (meta.type === 'group') localStorage.setItem('chat_group_read_' + id, unread ? '0' : now);
      }
      if (typeof window.renderHome === 'function') window.renderHome();
    };

    function r34Escape(value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
      });
    }

    window.updateOverlaySearch = function (query) {
      var box = document.getElementById('overlayResults');
      if (!box) return;
      var q = String(query || '').trim();
      if (!q) { box.removeAttribute('aria-busy'); box.innerHTML = ''; return; }
      var runtime = window.MaoV21Chat;
      if (!runtime || typeof runtime.search !== 'function') {
        var loadState = document.getElementById('r34-search-runtime')?.dataset.state;
        box.setAttribute('aria-busy', String(!loadState));
        box.innerHTML = loadState ? '<p class="list-empty">搜索服务暂不可用，请重新打开聊天首页。</p>' :
          '<p class="list-empty">正在加载档案搜索…</p>';
        return;
      }
      box.removeAttribute('aria-busy');
      var result;
      try { result = runtime.search(q); } catch (_) { result = { contacts: [], messages: [] }; }
      var html = '';
      (result.contacts || []).forEach(function (person) {
        var kind = person.type === 'group' ? 'GROUP' : 'CONTACT';
        html += '<button class="search-result" type="button" data-v21-r34-search-id="' + r34Escape(person.id) +
          '" data-v21-r34-search-name="' + r34Escape(person.name) + '" data-v21-r34-search-type="' + r34Escape(person.type) + '">' +
          '<span>' + r34Escape(person.name) + '</span><span>' + kind + '</span></button>';
      });
      (result.messages || []).forEach(function (message) {
        html += '<button class="search-result" type="button" data-v21-r34-search-id="' + r34Escape(message.id) +
          '" data-v21-r34-search-name="' + r34Escape(message.conversationName) + '" data-v21-r34-search-type="' + r34Escape(message.conversationType) +
          '" data-v21-r34-search-mid="' + r34Escape(message.mid) + '">' +
          '<span>[MESSAGE] ' + r34Escape(message.conversationName) + ' · ' + r34Escape(message.text) +
          '</span><span>[ CHAT ]</span></button>';
      });
      if (!html) html = '<p class="list-empty">没有匹配的角色、群聊或聊天记录。</p>';
      box.innerHTML = html;
    };

    var overlayNode = document.getElementById('overlay');
    if (overlayNode) {
      overlayNode.addEventListener('click', function (event) {
        var button = event.target.closest && event.target.closest('[data-v21-r34-search-id]');
        if (!button) return;
        if (typeof window.closeOverlay === 'function') window.closeOverlay();
        window.openChat(button.dataset.v21R34SearchId,button.dataset.v21R34SearchMid);
      });
    }

    var originalSaveProfile = window.saveProfile;
    if (typeof originalSaveProfile === 'function') {
      window.saveProfile = function () {
        var state = window.__MAO_V21_STATE__;
        var input = document.getElementById('epName');
        var nextName = input ? String(input.value || '').trim().slice(0, 16) : '';
        var result = originalSaveProfile.apply(this, arguments);
        try {
          var current = readJSON('myProfile', {});
          if (!current || typeof current !== 'object') current = {};
          if (nextName) {
            current.nickname = nextName;
            current.name = nextName;
          }
          if (state && state.avatar && !isRetiredAvatar(state.avatar) && /^(data:image\/|https?:\/\/|blob:)/i.test(String(state.avatar))) {
            current.avatar = state.avatar;
          }
          writeJSON('myProfile', current);
          if (window.MaskSystem && typeof window.MaskSystem.syncActiveFromProfile === 'function') {
            window.MaskSystem.syncActiveFromProfile(current);
          }
          if (state && current.avatar && !/^(data:image\/|https?:\/\/|blob:)/i.test(String(state.avatar || ''))) {
            state.avatar = current.avatar;
            if (typeof window.renderDrawer === 'function') window.renderDrawer();
          }
        } catch (_) {}
        return result;
      };
    }
  }

  function installR21() {
    installAvatarBridge();
    // Restore only the personal wallpaper in the existing Moments cover slot.
    var personalCover = document.querySelector('#p-moments .moment-cover>.photo');
    if (personalCover) {
      try {
        var ownCover = localStorage.getItem('my_home_cover_v1');
        if (/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(ownCover || ''))
          personalCover.style.backgroundImage = 'url("'+ownCover+'")';
      } catch (_) { /* Retain the signed fallback. */ }
    }

    var chatId = window.__MAO_V21_CHAT_ID__;
    var chatName = window.__MAO_V21_CHAT_NAME__;
    var chatType = window.__MAO_V21_CHAT_TYPE__;
    var runtime = window.MaoV21Chat;

    // A long press opens the sheet under the finger. Suppress the synthetic
    // tap on its backdrop only for the touch that began on the message.
    var stream = document.getElementById('chatStream');
    if (stream) stream.addEventListener('touchend', function (event) {
      if (event.cancelable && event.target.closest('[data-archive-message]') &&
          document.querySelector('#overlay.active #r12Menu')) {
        event.preventDefault();
      }
    }, { passive: false });

    var backgroundRead = 0, backgroundOwner, backgroundAccount;
    async function applySettingsBackground() {
      var account = window.__MAO_ACCOUNT_SCOPE__?.accountId;
      var page = document.getElementById('p-chat');
      var active = runtime && runtime.current();
      var revision = ++backgroundRead;
      if (!page || !active) return;
      if (backgroundOwner != null && (backgroundOwner !== active.id || backgroundAccount !== account)) {
        page.style.backgroundImage = '';
        page.classList.remove('r3-wallpaper-active');
        delete page.dataset.r4ChatBgApplied;
      }
      backgroundOwner = active.id;
      backgroundAccount = account;
      if (page.style.backgroundImage) return;
      try {
        var own = readJSON('beauty_chat_' + active.id, null);
        var common = readJSON('beauty_chat_global_v1', null);
        var legacy = localStorage.getItem('chat_bg_' + active.id);
        var beauty = own?.vars?.chatBg ? own.vars : !legacy && common?.vars?.chatBg ? common.vars : null;
        var image = beauty ? beauty.chatBg : legacy;
        if (image === 'idb-image:beauty_chat_bg_global' || image === 'idb-image:beauty_chat_bg_' + active.id || image === 'idb-image:beauty_chat_bg_role_' + active.id) {
          await window.__maoWallpaperReady;
          if (account !== window.__MAO_ACCOUNT_SCOPE__?.accountId || revision !== backgroundRead) return;
          image = await window.MAOMAOWallpaperStore.getByKey(image.slice(10));
        }
        if (account !== window.__MAO_ACCOUNT_SCOPE__?.accountId || revision !== backgroundRead || runtime.current() !== active || page.style.backgroundImage) return;
        if (!/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(image)) return;
        page.classList.add('r3-wallpaper-active');
        var dim = beauty ? Math.max(0, Math.min(.85, Number(beauty.chatBgDim) || 0)) : 0;
        var overlay = beauty ? (dim ? 'linear-gradient(rgba(0,0,0,'+dim+'),rgba(0,0,0,'+dim+')),' : '') :
          'linear-gradient(rgba(247,247,247,var(--mao-chat-wallpaper-wash,.24)),rgba(247,247,247,var(--mao-chat-wallpaper-wash,.24))),';
        page.style.backgroundImage = overlay + 'url("'+image+'")';
      } catch (_) { /* Unavailable media leaves the signed default intact. */ }
    }
    window.__maoV21ApplySettingsBg = applySettingsBackground;
    function applySettingsClients() {
      if (window.MAOMAOHaptics && runtime) window.MAOMAOHaptics.setScopeResolver(function () {
        return runtime.preferences()?.haptics;
      });
      if (window.MAOMAOV21Beauty && runtime) {
        window.MAOMAOV21Beauty.install(runtime);
        window.MAOMAOV21Beauty.apply(runtime);
      }
      if(window.MaoBeautyCSS&&runtime)window.MaoBeautyCSS.install(runtime);
      if(window.MaoChatInterfaceSkin&&runtime)window.MaoChatInterfaceSkin.install(runtime);
    }
    if (document.readyState === 'complete') applySettingsClients();
    else window.addEventListener('load',applySettingsClients,{once:true});
    var callClient;
    function loadCallClient() {
      if (!callClient) callClient = Promise.all(['css','js'].map(function (extension) {
        return new Promise(function (resolve,reject) {
          var src=new URL('../call/call-overlay.'+extension+new URL(base).search,location.href).href;
          var node=document.createElement(extension==='css'?'link':'script');
          node.onload=resolve;
          node.onerror=function () { node.remove(); reject(Error('CALL_CLIENT_UNAVAILABLE')); };
          if (extension==='css') {node.rel='stylesheet';node.href=src;} else node.src=src;
          document.head.appendChild(node);
        });
      })).catch(function (error) { callClient=null;throw error; });
      return callClient;
    }
    var invitePending = false;
    runtime.inviteCall = async function (conversation, requested, owns, decline, options) {
      if (invitePending) return;
      invitePending = true;
      var explicit = !!(options && options.explicit === true);
      function stillOwns() {
        return runtime.current() === conversation && conversation.type === 'role' && owns();
      }
      function allowed() {
        return stillOwns() &&
          (explicit || (localStorage.call_ai_initiate === 'true' && runtime.chatSettings(conversation.id).autoCall === true)) &&
          localStorage.call_dnd !== 'true';
      }
      // The stored invitation must remain a visible unanswered record if the
      // user disables automatic ringing during the delay. Never write for a
      // conversation/account that no longer owns the delayed action.
      function preserveSuppressed(kind) {
        if (!explicit && stillOwns()) return Promise.resolve(decline(kind || 'voice', true));
        return Promise.resolve();
      }
      try {
        if (requested && window.v21StartCall) {
          await new Promise(function (resolve) { setTimeout(resolve, 2400); });
          if (allowed() && !localStorage.getItem('mao_call_session')) window.v21StartCall(requested, { incoming: true });
          else await preserveSuppressed(requested);
          return;
        }
        await Promise.all([loadCallClient(), new Promise(function (resolve) { setTimeout(resolve, 2400); })]);
        if (!allowed()) { await preserveSuppressed(requested); return; }
        window.MAOMAOCallExperience.invite(conversation.entity, function (kind) {
          if (allowed()) window.v21StartCall(kind, { accepted: true });
        }, function (kind) {
          if (allowed()) decline(kind).catch(function () { window.toast('通话记录保存失败'); });
          else preserveSuppressed(kind).catch(function () { window.toast('通话记录保存失败'); });
        });
      } catch (_) { if (window.toast) window.toast('来电服务暂不可用'); }
      finally { invitePending = false; }
    };
    var originalStartCall = window.startCall;
    window.startCall = function (kind) {
      var active = runtime && runtime.current();
      if (!active || active.type !== 'role' || !active.entity ||
          (kind !== 'voice' && kind !== 'video')) {
        return originalStartCall.apply(this, arguments);
      }
      var path = kind === 'video' ? 'call.html' : 'call-ui.html';
      var query = new URLSearchParams({ id: active.id, source: 'v19', type: kind, callId: 'call_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8) });
      location.replace('../call/' + path + '?' + query.toString());
    };

    // Cloud reception stays lazy and belongs to the one currently visible
    // paired private conversation. Unpaired chats do not load either client.
    var cloudReceiver=null,cloudPresence=null,cloudOwner=null,cloudLoad=null,cloudEpoch=0,cloudStartTimer=0;
    function stopCloudReceiver(){
      cloudEpoch++;if(cloudStartTimer){clearTimeout(cloudStartTimer);cloudStartTimer=0;}
      if(cloudReceiver){cloudReceiver.stop();cloudReceiver=null;}if(cloudPresence){cloudPresence.stop();cloudPresence=null;}cloudOwner=null;
    }
    function pairedCloudDevice(){
      return readJSON('cloud_device_v1',null)||readJSON('mao.cloud.device',null);
    }
    function cloudTarget(){
      var account=window.__MAO_ACCOUNT_SCOPE__,owner=runtime?.current?.(),view=window.__MAO_V21_R21_STATE__;
      if(!account?.ready||!owner||owner.type!=='role'||!owner.entity||view?.page!=='chat'||document.hidden||navigator.onLine===false||!pairedCloudDevice())return null;
      return {accountId:account.accountId,owner};
    }
    function loadCloudReception(){
      if(window.MaomaoCloud&&window.MaomaoCloudAtomicInbox)return Promise.resolve();
      if(cloudLoad)return cloudLoad;
      if(!base)return Promise.reject(new Error('cloud assets unavailable'));
      var load=name=>new Promise((resolve,reject)=>{var script=document.createElement('script');script.src=new URL(name+'.js'+new URL(base).search,base).href;script.onload=resolve;script.onerror=reject;document.head.appendChild(script);});
      cloudLoad=Promise.all([window.MaomaoCloud||load('cloud-push-client'),window.MaomaoCloudAtomicInbox||load('cloud-push-atomic-inbox')]).catch(error=>{cloudLoad=null;throw error;});
      return cloudLoad;
    }
    function reconcileCloudReceiver(){
      var target=cloudTarget();
      if(cloudReceiver&&target&&cloudOwner===target.owner)return;
      stopCloudReceiver();if(!target)return;var epoch=cloudEpoch;
      // Let the existing first-paint/chat history pipeline complete first.
      cloudStartTimer=setTimeout(async()=>{
        cloudStartTimer=0;
        try{
          await loadCloudReception();
          var liveTarget=()=>{var current=cloudTarget();return cloudEpoch===epoch&&current?.owner===target.owner&&current?.accountId===target.accountId;};
          if(!liveTarget())return;
          var cloud=window.MaomaoCloud;
          if(!cloud._internal.readDevice())cloud._internal.ensureDevice();
          if(!liveTarget())return;
          var candidate=window.MaomaoCloudAtomicInbox.create({roleId:target.owner.id,accountId:target.accountId,cloud,allowInitialize:true,isActive:liveTarget,
            verifySession:async expected=>{try{var r=await fetch('/api/accounts/me',{credentials:'same-origin',cache:'no-store',headers:{'x-mao-account-context':expected}});var b=await r.json();return r.ok&&b.account?.id===expected&&b.account.status==='active'&&liveTarget();}catch(_){return false;}},
            onSaved:()=>{if(liveTarget()&&!runtime.isBusy(target.owner.id))runtime.refresh({append:true,preserveScroll:true});}});
          if(candidate&&liveTarget()){
            cloudReceiver=candidate;cloudOwner=target.owner;candidate.start();
            // Only a role with independently configured, explicit cloud
            // consent needs foreground lease traffic. No idle/background timer.
            var roleStatus=await cloud.getCloudRoleStatus(target.owner.id);
            if(roleStatus.enabled&&roleStatus.generationConfigured&&(roleStatus.pendingCloudContact||roleStatus.autoDaily)&&liveTarget()){
              var presence=await cloud.startCharacterPresence(target.owner.id,liveTarget);
              if(liveTarget())cloudPresence=presence;else presence.stop();
            }
          }
        }catch(_){}
      },200);
    }
    window.addEventListener('mao:conversation-open',reconcileCloudReceiver);
    window.addEventListener('pagehide',stopCloudReceiver);
    window.addEventListener('pageshow',reconcileCloudReceiver);
    window.addEventListener('online',reconcileCloudReceiver);
    window.addEventListener('offline',reconcileCloudReceiver);
    document.addEventListener('visibilitychange',reconcileCloudReceiver);

    // R21 backPage resolves overlays and nested pages before choosing its root.
    // The live conversation list belongs to R34, not the embedded preview.
    var originalChangeRoute = window.changeRoute;
    window.changeRoute = function (page, backward) {
      if (backward && page==='me' && params.get('fromRoot')==='me' && meChildPages.includes(params.get('page'))) {location.replace('home.html?page=me');return;}
      if (backward && page === 'home') {
        location.replace('home.html');
        return;
      }
      var result=originalChangeRoute.apply(this, arguments);
      reconcileCloudReceiver();
      return result;
    };

    var originalGo = window.go;
    window.go = function (page, root) {
      if(page==='me'&&params.get('fromRoot')==='me'&&meChildPages.includes(params.get('page'))){location.replace('home.html?page=me');return;}
      if (page === 'home') {
        location.href = 'home.html';
        return;
      }
      if (page === 'chatSettings' && chatType === 'group') page = 'groupSettings';
      return originalGo.call(this, page, root);
    };

    function quoteSnapshot() {
      try {
        var draft = document.getElementById('quoteDraft');
        if (!draft || draft.hidden) return null;
        var clone = draft.cloneNode(true);
        clone.querySelectorAll('button').forEach(function (button) { button.remove(); });
        var textNode = clone.querySelector('[data-quote-mid]');
        var text = clone.textContent.replace(/\s+/g, ' ').trim();
        if (!text) return null;
        return {
          mid: textNode ? textNode.getAttribute('data-quote-mid') || null : null,
          bubbleId: textNode ? textNode.getAttribute('data-quote-bubble-id') || null : null,
          authorName: textNode ? textNode.getAttribute('data-quote-author') || '' : '',
          fromRole: textNode ? textNode.getAttribute('data-quote-role') || '' : '',
          text: text
        };
      } catch (_) { return null; }
    }

    // 最近一次可重试的失败用户消息 mid，供错误浮层 RETRY 使用。
    var pendingRetryMid = null;
    function reportChatError(code, retryMid) {
      var messages = {
        ROLE_CONTEXT_UNAVAILABLE: '上下文协调模块不可用，请刷新后重试。',
        'protocol': '当前角色协议没有完整读取，请重新进入对话后重试。',
        'worldbook-policy': '世界书策略尚未加载，请刷新后重试。',
        'worldbook-binding-policy': '角色世界书绑定尚未加载，请刷新后重试。',
        'worldbook-too-long': '当前角色挂载的世界书内容过长，请缩减挂载内容后重试。',
        'speaker-name': '角色名称尚未完整读取，请核对角色档案。',
        'group-speaker': '当前群成员资料已变化，请重新进入群聊。',
        'account-scope': '当前账号授权已变化，请重新打开聊天。',
        'storage': '本机角色资料读取失败，请重新进入对话。',
        PAYLOAD_GATE_UNAVAILABLE: '聊天请求校验模块未加载，请刷新后重试。',
        PAYLOAD_CHANGED: '请求校验发现内容变化，未发送给模型，请重新进入对话。',
        STREAM_UNAVAILABLE: '聊天接口传输模块未加载，请刷新后重试。',
        STREAM_INVALID_RESULT: '聊天接口返回异常，请稍后重试。',
        HTTP_401: '服务商未通过身份验证（401）。请在「AI 与连接」核对当前预设的 API Key。',
        HTTP_403: '服务商拒绝访问（403）。请检查当前预设的账号或模型权限。',
        HTTP_402: '服务商返回付款或额度错误（402）。请检查该服务商账户的余额或额度。',
        HTTP_404: '找不到服务地址或模型（404）。请核对当前预设的 API 地址和模型。',
        PROVIDER_QUOTA_EXHAUSTED: '当前模型服务的额度已用完。你的消息已保存；补充额度或换到有额度的预设后，再重试这条。',
        PROVIDER_RATE_LIMITED: '模型服务请求太频繁（429）。你的消息已保存，等一会儿再重试这条。',
        HTTP_429: '模型服务返回 429，但没说明是频率限制还是额度不足。请先查看服务商用量，不用反复重试。',
        CHAT_STICKER_UNAVAILABLE:'这一轮只有不可用的表情，没有发送图片。可以继续聊天或检查该角色的表情库。',
        CHAT_PHOTO_REJECTED:'当前模型没有接受这次看图请求。请检查所选模型是否支持图片；没有切换到其他模型。',
        CHAT_STICKER_REJECTED:'当前模型没有接受这次表情图片请求。请检查所选模型是否支持图片；没有切换到其他模型。',
        CHAT_STICKER_CHANGED:'表情发送期间账号或角色已切换，本轮已停止，没有把表情发给模型。',
        CHAT_PHOTO_CHANGED:'会话或图片已变化，本次看图已取消。',
        CHAT_PHOTO_UNAVAILABLE:'这张照片未能从当前聊天读出，没有发给模型。请重新发送图片。',
        CHAT_PHOTO_TOO_LARGE:'本次图片超过请求上限。请减少张数或压缩后重试。',
        HTTP_400: '服务商拒绝了请求（400）。请用「测试生成」检查当前预设是否兼容。',
        network: '手机没连上模型服务。请先用当前预设的「测试生成」确认连接。',
        abort: '生成请求中断或超时。你的消息没有重复发送，可以稍后重试。',
        stream: '模型的流式回复未能读取。可以先在当前预设试一次「测试生成」。',
        config: '本次生成未通过配置或页面授权检查。请重新打开聊天页后检查当前预设。',
        capacity: '模型暂时无法接收请求。请等一会儿再试。',
        FINAL_PAYLOAD_BUDGET: '聊天内容超过模型请求上限。请减少挂载的内容后重试。',
        PRE_DISPATCH_DENIED: '发送前校验未通过，本次没有把聊天请求发给模型。',
        empty: '模型没有返回有效文本，本轮回复未写入。',
        MISSING_API_KEY: '还没有配置可用的 API Key。你的消息已经保存，配置后可继续生成回复。',
        CHARACTER_NOT_FOUND: '没有找到当前角色档案，已停止生成；消息保存未受影响。',
        GROUP_NOT_FOUND: '没有找到当前群资料，已停止生成；消息保存未受影响。',
        GROUP_MENTION_LIMIT: '一次最多点名 3 人，请分开发送。',
        GROUP_MENTION_AMBIGUOUS: '请重新输入 @，从成员列表选择要点名的人。',
        REPLAY_TARGET_CHANGED: '聊天记录已变化，原回复已保留，请重新选择。',
        INVALID_REPLAY_TARGET: '这条消息不能安全重玩，原内容已保留。',
        RETRY_IN_PROGRESS: '另一页面正在重试这条消息，请稍等。',
        RETRY_ALREADY_HANDLED: '这条消息已处理，不能重复重试。',
        RETRY_TARGET_CHANGED: '消息已经变化，请重新查看会话。',
        NO_AVAILABLE_GROUP_SPEAKER: '当前点名的角色或群内成员不可发言，请检查角色是否存在、黑名单和禁言设置。',
        GROUP_SPEAKER_UNAVAILABLE: '本轮发言角色已不在群内、被删除或无法发言，回复已停止，没有保存迟到内容。',
        MISSING_ROLE_CONTEXT: '角色人设、世界书或全局协议未完整读取，已停止本轮请求。',
        WORLD_BOOK_POLICY: '世界书读取策略未就绪，已停止本轮请求。',
        CONTEXT_BUDGET: '上下文超过当前模型预算，请减少挂载内容或历史条数后重试。',
        EMPTY_REPLY: '模型没有返回有效文本，本轮回复未写入。',
        IDENTITY_DRIFT: '角色回复偏离人设，已拦截且未保存。可以重试这条。',
        TRANSLATION_SAVE_FAILED: '译文未能保存，请重试。',
        HISTORY_WRITE_FAILED: '聊天记录没有通过安全写入校验，输入内容已保留。'
      };
      var text = Object.prototype.hasOwnProperty.call(messages, code) ? messages[code] :
        /^HTTP_5\d\d$/.test(String(code)) ? '模型服务商暂时异常（' + String(code).slice(5) + '），请稍后再试。' :
        '聊天服务暂时不可用，请稍后再试。';

      var canRetry = retryMid && runtime && typeof runtime.retryMessage === 'function' &&
        code !== 'HISTORY_WRITE_FAILED' && code !== 'CHARACTER_NOT_FOUND' &&
        code !== 'GROUP_NOT_FOUND' && code !== 'NO_AVAILABLE_GROUP_SPEAKER' && code !== 'GROUP_SPEAKER_UNAVAILABLE';
      pendingRetryMid = canRetry ? String(retryMid) : null;
      var actionsHTML;
      if (canRetry) {
        actionsHTML =
          '<button class="primary" type="button" onclick="window.__maoRetryFromOverlay && window.__maoRetryFromOverlay()">' +
          '[ RETRY ]</button>' +
          '<button type="button" onclick="closeOverlay()">[ 稍后 ]</button>';
      }
      gapOverlay('CHAT SERVICE', text, actionsHTML);
    }

    // 失败重试：错误浮层 RETRY 与旧版行内重试入口 window.retryFailedMessage 共用。
    // 发送锁按会话隔离：A 会话在途时，用户切到 B 仍可正常发送，旧请求不锁新会话。
    var sendingByConversation = Object.create(null);
    var draftInCommit = Object.create(null);
    var retryInFlight = false;
    function activeConversationId() {
      try {
        var current = runtime && typeof runtime.current === 'function' ? runtime.current() : null;
        return current && current.id != null ? String(current.id) : '';
      } catch (_) { return ''; }
    }
    async function performRetry(mid) {
      var targetMid = mid != null ? String(mid) : pendingRetryMid;
      if (!targetMid || !runtime || typeof runtime.retryMessage !== 'function') return;
      var convId = activeConversationId();
      if (sendingByConversation[convId] || retryInFlight ||
          (runtime.isBusy && runtime.isBusy(convId || undefined))) {
        if (typeof window.toast === 'function') window.toast('TA 正在回复中，稍等一下');
        return;
      }
      if (typeof window.closeOverlay === 'function') window.closeOverlay();
      retryInFlight = true;
      if (convId) sendingByConversation[convId] = true;
      try {
        var result = await runtime.retryMessage(targetMid);
        var stillOnSame = activeConversationId() === convId;
        if (!result || result.ok === false) {
          // 用户已切走：失败标记保留在原会话，不在当前会话弹错误浮层/RETRY。
          if (stillOnSame && !(result && result.silent)) {
            reportChatError(result && result.code || 'SEND_FAILED', targetMid);
          }
        } else if (!result.backgrounded) {
          pendingRetryMid = null;
        }
      } catch (_) {
        if (activeConversationId() === convId) reportChatError('SEND_FAILED', targetMid);
      } finally {
        retryInFlight = false;
        if (convId) delete sendingByConversation[convId];
      }
    }
    window.retryFailedMessage = function (mid) { return performRetry(mid); };
    window.__maoRetryFromOverlay = function () { return performRetry(); };

    // 重玩：调用运行时重新生成上一条 AI 回复；成功后才由运行时替换旧回复。
    window.__maoReplayLast = async function (mid) {
      if (!runtime || typeof runtime.regenerateReply !== 'function') {
        reportChatError('RUNTIME_UNAVAILABLE');
        return { ok: false, code: 'RUNTIME_UNAVAILABLE' };
      }
      var convId = activeConversationId();
      if (sendingByConversation[convId] || retryInFlight ||
          (runtime.isBusy && runtime.isBusy(convId || undefined))) {
        if (typeof window.toast === 'function') window.toast('TA 正在回复中，稍等一下');
        return { ok: false, code: 'BUSY' };
      }
      if (convId) sendingByConversation[convId] = true;
      try {
        var result = await runtime.regenerateReply(mid);
        var stillOnSame = activeConversationId() === convId;
        if (stillOnSame && (!result || result.ok === false) && !(result && result.silent)) {
          reportChatError(result && result.code || 'REPLAY_FAILED');
        } else if (stillOnSame && result && result.ok === true && typeof window.toast === 'function') {
          window.toast('已重玩本轮回复');
        }
        return result;
      } catch (_) {
        if (activeConversationId() === convId) reportChatError('REPLAY_FAILED');
        return { ok: false, code: 'REPLAY_FAILED' };
      } finally {
        if (convId) delete sendingByConversation[convId];
      }
    };

    window.manualGroupContinue = function () {
      if (!runtime || typeof runtime.continueGroup !== 'function') {
        reportChatError('RUNTIME_UNAVAILABLE');
        return Promise.resolve({ ok: false, code: 'RUNTIME_UNAVAILABLE' });
      }
      var convId = activeConversationId();
      if (sendingByConversation[convId] || (runtime.isBusy && runtime.isBusy(convId || undefined))) {
        return Promise.resolve({ ok: false, code: 'BUSY' });
      }
      if (convId) sendingByConversation[convId] = true;
      return runtime.continueGroup().then(function (result) {
        var stillOnSame = activeConversationId() === convId;
        if ((!result || result.ok === false) && stillOnSame && !(result && result.silent)) {
          reportChatError(result && result.code || 'GROUP_CONTINUE_FAILED');
        }
        return result;
      }).finally(function () { if (convId) delete sendingByConversation[convId]; });
    };

    window.sendMsg = async function (event) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      // 兼容旧版编程式调用：群聊“手动继续”只触发一次角色接话，不读取输入框。
      if (event && typeof event === 'object' && typeof event.preventDefault !== 'function') {
        if (event.manualContinue) return window.manualGroupContinue();
        return { ok: false, code: 'UNSUPPORTED_PROGRAMMATIC_SEND' };
      }
      var input = document.getElementById('messageInput');
      var text = input ? input.value.trim() : '';
      if (runtime && runtime.isBusy?.() && runtime.stopGeneration &&
          !runtime.canQueueRoleText?.(activeConversationId(),text) && runtime.stopGeneration()) return;
      if (!text) return;
      if (!runtime || typeof runtime.sendText !== 'function') {
        reportChatError('RUNTIME_UNAVAILABLE');
        return;
      }
      var convId = activeConversationId();
      var alreadySending=sendingByConversation[convId] || (runtime.isBusy && runtime.isBusy(convId || undefined));
      var queueable=alreadySending && runtime.canQueueRoleText && runtime.canQueueRoleText(convId,text);
      if (alreadySending &&
          (!queueable || draftInCommit[convId]===input.value)) {
        if (typeof window.toast === 'function') window.toast('TA 正在回复中，稍等一下');
        return;
      }

      var quote = quoteSnapshot();
      var draft = input.value;
      var changed = false;
      var clearedAfterPersist = false;
      function markChanged() { changed = true; }
      function clearDraftAfterPersist() {
        if (clearedAfterPersist) return;
        if (activeConversationId() !== convId) return;
        if (changed || input.value !== draft) return;
        clearedAfterPersist = true;
        if(draftInCommit[convId]===draft)delete draftInCommit[convId];
        input.value = '';
        input.__maoMentions?.();
        input.style.height = 'auto';
        try {
          var saved = JSON.parse(sessionStorage.getItem('v21_chat_return_state') || 'null');
          if (saved && String(saved.id) === String(convId)) {
            saved.draft = '';
            sessionStorage.setItem('v21_chat_return_state', JSON.stringify(saved));
          }
        } catch (_) {}
      }
      if (convId) {sendingByConversation[convId]=(Number(sendingByConversation[convId])||0)+1;draftInCommit[convId]=draft;}
      input.addEventListener('input', markChanged);
      try {
        var result = await runtime.sendText(text, { quote: quote, mentionSelections: input.__maoMentions?.(), onUserPersisted: clearDraftAfterPersist });
        var stillOnSame = activeConversationId() === convId;
        // 兼容未调用 onUserPersisted 的旧运行时：成功落库后仍清空已发送草稿。
        if (stillOnSame && result && result.persisted && !result.backgrounded) clearDraftAfterPersist();
        // 后台完成（用户已切走）时不清空当前输入、不清当前引用、不弹当前会话浮层。
        if (stillOnSame && result && result.persisted && !result.backgrounded) {
          var activeQuote = quoteSnapshot();
          if (quote && activeQuote && quote.mid === activeQuote.mid &&
              quote.text === activeQuote.text && typeof window.clearChatQuote === 'function') {
            window.clearChatQuote();
          }
        }
        if (stillOnSame && !(result && result.backgrounded) &&
            (!result || !result.ok || result.code === 'MISSING_API_KEY') &&
            !(result && result.silent)) {
          reportChatError(
            result && result.code || 'SEND_FAILED',
            result && result.retryMid
          );
        }
      } catch (_) {
        if (activeConversationId() === convId) reportChatError('SEND_FAILED');
      } finally {
        input.removeEventListener('input', markChanged);
        if (convId) {if(draftInCommit[convId]===draft)delete draftInCommit[convId];
          if(Number(sendingByConversation[convId])>1)sendingByConversation[convId]--;else delete sendingByConversation[convId];}
      }
    };

    window.v19GenerateReply = async function () {
      if (!runtime || typeof runtime.generate !== 'function') {
        reportChatError('RUNTIME_UNAVAILABLE');
        return;
      }
      var convId = activeConversationId();
      if (sendingByConversation[convId] || (runtime.isBusy && runtime.isBusy(convId || undefined))) return;
      if (convId) sendingByConversation[convId] = true;
      try {
        var result = await runtime.generate();
        if (activeConversationId() === convId && !(result && result.silent) &&
            (!result || result.ok === false)) {
          reportChatError(result && result.code || 'GENERATION_FAILED', result && result.retryMid);
        }
      } finally {
        if (convId) delete sendingByConversation[convId];
      }
    };

    window.sendMoney = function () {
      gapOverlay('PAYMENT BRIDGE PENDING', '红包 / 转账视觉组件已保留，当前不写入任何交易或消息数据。');
    };

    function activeViewMessage(index) {
      var state = window.__MAO_V21_R21_STATE__;
      var list = state && state.messages && state.messages[state.contact];
      return Array.isArray(list) ? list[index] : null;
    }

    var originalSaveMessage = window.saveMessage;
    window.saveMessage = async function (index) {
      var message = activeViewMessage(index);
      var input = document.getElementById('editMessage');
      var value = input ? input.value : '';
      if (!message || !message.mid || !runtime) {
        if (typeof originalSaveMessage === 'function') return originalSaveMessage(index);
        return;
      }
      var result = await runtime.editMessage(message.mid, value);
      if (!result || result.ok === false) {
        reportChatError(result && result.code || 'MESSAGE_EDIT_FAILED');
        return;
      }
      if (typeof window.closeOverlay === 'function') window.closeOverlay();
      // editMessage commits and refreshes the authoritative view itself.
    };

    var originalAllowed = window.r12Allowed;
    if (typeof originalAllowed === 'function') {
      var longActionKeys = {0: 'copy', 1: 'quote', 3: 'delete', 4: 'forward', 5: 'rewrite', 10: 'translate'};
      window.r12Allowed = function (message, action) {
        if (!originalAllowed.apply(this, arguments)) return false;
        var prefs = runtime && runtime.preferences();
        var limits = prefs && prefs.longActions;
        var key = longActionKeys[action];
        return !key || !limits || limits[key] !== false;
      };
    }

    var originalMenu = window.messageMenu;
    window.messageMenu = function (index) {
      var prefs = runtime && runtime.preferences();
      var action = ({copy:0,quote:1,translate:10})[prefs && prefs.longpress];
      var msg = activeViewMessage(index);
      if (msg && msg.text && Number.isInteger(action) && typeof window.r12Allowed === 'function' && window.r12Allowed(msg,action)) {
        return window.messageAction(index,action);
      }
      return originalMenu.apply(this,arguments);
    };
    // The formal recall action must be reached from both menu entry paths.
    // The older in-page messageAction can otherwise replace only its sample
    // view with a system row without persisting the recall to canonical history.
    function recallFormalViewMessage(message) {
      if (typeof window.closeOverlay === 'function') window.closeOverlay();
      if (typeof window.confirmAction !== 'function') return;
      window.confirmAction('撤回这条消息？', '撤回状态会写入正式聊天记录。', async function () {
        var result = await runtime.recallMessage(message.mid);
        if (!result || result.ok === false) {
          reportChatError(result && result.code || 'MESSAGE_RECALL_FAILED');
          return;
        }
        // recallMessage already refreshed the committed history.
      });
    }
    var originalMessageAction = window.messageAction;
    window.messageAction = function (index, action) {
      var message = activeViewMessage(index);
      if (Number(action) === 6 && message && message.mid && runtime) {
        return recallFormalViewMessage(message);
      }
      if (action === 11 && message && message.mid && runtime) {
        if (typeof window.confirmAction !== 'function') return;
        window.confirmAction('重玩这条回复？', '将基于当前上下文重新生成，新回复成功后才替换旧回复。', function () {
          if (window.__maoReplayLast) window.__maoReplayLast(message.mid);
        });
        return;
      }
      if (action === 3 && message && message.mid && runtime) {
        if (typeof window.confirmAction !== 'function') return;
        var legacySegment = Number(message.legacyBubbleCount) > 1;
        window.confirmAction(legacySegment ? '从当前列表隐藏这个气泡？' : '从当前列表隐藏这条消息？',
          legacySegment ? '只隐藏所选气泡，原始聊天记录仍会保留，不会物理删除。' : '原始聊天记录仍会保留，不会物理删除。', async function () {
          var result = legacySegment && typeof runtime.hideBubble === 'function'
            ? await runtime.hideBubble(message.mid, message.bubbleIndex, message.legacyBubbleCount, message.text)
            : await runtime.hideMessage(message.mid);
          if (!result || result.ok === false) {
            reportChatError(result && result.code || 'MESSAGE_HIDE_FAILED');
            return;
          }
          if (typeof window.closeOverlay === 'function') window.closeOverlay();
          // hideMessage already refreshed the committed history.
        });
        return;
      }
      // Ordinary chat already has the authoritative favorite bit on the rendered
      // formal message. A long press must not deserialize every other conversation
      // or use an unrelated conversation's same mid to infer its status.
      if (action === 8 && message && message.mid != null && typeof message.favorite === 'boolean' && runtime) {
        if (typeof window.r12Allowed === 'function' && !window.r12Allowed(message, action)) return;
        var nextFavorite = !message.favorite;
        var favoriteOwner = runtime.current();
        return Promise.resolve(runtime.setFavorite(message.mid, nextFavorite)).then(function (result) {
          if (runtime.current() !== favoriteOwner) return;
          if (!result || result.ok === false) {
            reportChatError(result && result.code || 'FAVORITE_UPDATE_FAILED');
            return;
          }
          if (typeof window.closeOverlay === 'function') window.closeOverlay();
          if (typeof window.toast === 'function') window.toast(nextFavorite ? '已存入收藏档案' : '已取消收藏');
          var state = window.__MAO_V21_R21_STATE__;
          if (state && state.page === 'favorites') return syncFavorites();
        }).catch(function () { if (runtime.current() === favoriteOwner) reportChatError('FAVORITE_UPDATE_FAILED'); });
      }
      var returned = originalMessageAction.apply(this, arguments);
      if (action === 8 && message && message.mid && runtime) {
        var favored = false;
        try {
          favored = typeof window.r12FavoriteIndex === 'function' && window.r12FavoriteIndex(message) >= 0;
        } catch (_) {}
        Promise.resolve(runtime.setFavorite(message.mid, favored)).then(function () {
          var state = window.__MAO_V21_R21_STATE__;
          if (state && state.page === 'favorites') return syncFavorites();
        }).catch(function () {});
      }
      return returned;
    };

    var originalExtraMessageAction = window.extraMessageAction;
    window.extraMessageAction = function (index, action) {
      var message = activeViewMessage(index);
      if (Number(action) === 6 && message && message.mid && runtime) {
        return recallFormalViewMessage(message);
      }
      return originalExtraMessageAction.apply(this, arguments);
    };

    var originalDeleteSelected = window.deleteSelected;
    window.deleteSelected = function () {
      if (!runtime) {
        return originalDeleteSelected && originalDeleteSelected.apply(this, arguments);
      }
      var indices = Array.prototype.slice.call(
        document.querySelectorAll('#chatStream [data-archive-message][data-selected="true"]')
      ).map(function (node) { return Number(node.dataset.archiveMessage); });
      var selected = indices.map(activeViewMessage).filter(function (m) { return m && m.mid; })
        .map(function (m) { return { mid: m.mid, bubbleIndex: m.bubbleIndex,
          legacyBubbleCount: m.legacyBubbleCount || 1, text: m.text }; });
      if (!selected.length) return;
      if (typeof window.confirmAction !== 'function') return;
      window.confirmAction('隐藏所选消息？', '原始聊天记录仍会保留，不会批量物理删除。', async function () {
        var groups = Object.create(null);
        selected.forEach(function (item) {
          var key = String(item.mid);
          if (!groups[key]) groups[key] = [];
          groups[key].push(item);
        });
        var operations = [];
        Object.keys(groups).forEach(function (key) {
          var items = groups[key];
          var count = Number(items[0].legacyBubbleCount) || 1;
          if (count > 1 && items.length < count && typeof runtime.hideBubble === 'function') {
            items.sort(function (a, b) { return b.bubbleIndex - a.bubbleIndex; })
              .forEach(function (item) { operations.push(item); });
          } else operations.push({ mid: items[0].mid, whole: true });
        });
        for (var i = 0; i < operations.length; i += 1) {
          var operation = operations[i];
          var result = operation.whole
            ? await runtime.hideMessage(operation.mid)
            : await runtime.hideBubble(operation.mid, operation.bubbleIndex,
                operation.legacyBubbleCount, operation.text);
          if (!result || result.ok === false) {
            reportChatError(result && result.code || 'MESSAGE_HIDE_FAILED');
            break;
          }
        }
        if (typeof window.clearSelection === 'function') window.clearSelection(false);
        runtime.refresh();
      });
    };

    var favoriteRecords = window.__MAO_V21_FAVORITE_RECORDS__;

    async function syncFavorites() {
      if (!runtime || typeof runtime.listFavorites !== 'function' || !Array.isArray(favoriteRecords)) return;
      try {
        var records = await runtime.listFavorites();
        favoriteRecords.splice(0, favoriteRecords.length);
        records.forEach(function (record) {
          favoriteRecords.push({
            contactId: record.contactId,
            contact: record.contactName,
            conversationType: record.conversationType,
            message: record.message,
            original: record.message
          });
        });
        var state = window.__MAO_V21_R21_STATE__;
        var drawFavorites = window.__MAO_V21_DRAW_FAVORITES__ || window.drawFavorites;
        if (state && state.page === 'favorites' && typeof drawFavorites === 'function') {
          drawFavorites();
        }
      } catch (_) {}
    }

    if (typeof window.renderRoute === 'function') {
      var originalRenderRoute = window.renderRoute;
      window.renderRoute = function (page) {
        if (page !== 'chat' && runtime && typeof runtime.cancelPendingAutoChat === 'function') runtime.cancelPendingAutoChat();
        var result = originalRenderRoute.apply(this, arguments);
        if (page === 'chat') {
          applySettingsBackground();
          if (window.MAOMAOV21Beauty) window.MAOMAOV21Beauty.apply(runtime);
        }
        if (page === 'favorites') syncFavorites();
        return result;
      };
    }

    if (typeof window.b1RemoveFavorite === 'function') {
      window.b1RemoveFavorite = function (index) {
        var record = favoriteRecords && favoriteRecords[index];
        if (!record || !record.message || !record.message.mid || !runtime) return;
        if (typeof window.confirmAction !== 'function') return;
        window.confirmAction('移出这条收藏？', '原消息仍会保留。', async function () {
          var result = await runtime.setFavorite(record.message.mid, false);
          if (!result || result.ok === false) {
            reportChatError(result && result.code || 'FAVORITE_UPDATE_FAILED');
            return;
          }
          await syncFavorites();
        });
      };
    }

    if (typeof window.r12FavoriteIndex === 'function') {
      var originalFavoriteIndex = window.r12FavoriteIndex;
      window.__MAO_V21_IS_FAVORITE__ = function (message) {
        if (message && message.mid != null && typeof message.favorite === 'boolean') return message.favorite;
        return window.r12FavoriteIndex(message) >= 0;
      };
      window.r12FavoriteIndex = function (message) {
        if (message && message.mid != null && Array.isArray(favoriteRecords)) {
          var byMid = favoriteRecords.findIndex(function (record) {
            var stored = record.message || record.original;
            var active = runtime && runtime.current();
            return stored && active && String(record.contactId) === String(active.id) &&
              (!record.conversationType || record.conversationType === active.type) && String(stored.mid) === String(message.mid);
          });
          if (byMid >= 0) return byMid;
        }
        return originalFavoriteIndex.apply(this, arguments);
      };
    }

    if (window.V19TranslationBridge && typeof runtime.translateText === 'function') {
      window.V19TranslationBridge.setAdapter(async function (request) {
        var result = await runtime.translateText(request.text, request.targetLanguage);
        if (!result || result.ok === false) {
          throw new Error(result && result.code || 'TRANSLATION_FAILED');
        }
        return result.text;
      });
    }

    if (typeof window.b1Translate === 'function') {
      var originalTranslate = window.b1Translate;
      window.b1Translate = async function (index) {
        var message = activeViewMessage(index);
        var previous = message && message.translation;
        var language = message && message.translationLanguage;
        var hidden = message && message.translationHidden;
        var result = await originalTranslate.apply(this, arguments);
        if (message && message === activeViewMessage(index) && message.mid && message.translation &&
            (message.translation !== previous || message.translationLanguage !== language || (hidden && !message.translationHidden)) &&
            runtime && runtime.saveTranslation) {
          try {
            var saved = Number(message.legacyBubbleCount) > 1 && typeof runtime.saveBubbleTranslation === 'function'
              ? await runtime.saveBubbleTranslation(message.mid, message.bubbleIndex,
                  message.legacyBubbleCount, message.translation, message.translationLanguage, message.text)
              : await runtime.saveTranslation(message.mid, message.translation, message.translationLanguage);
            if (!saved || !saved.ok) throw new Error('TRANSLATION_SAVE_FAILED');
          } catch (_) {
            runtime.refresh();
            reportChatError('TRANSLATION_SAVE_FAILED');
          }
        }
        return result;
      };
    }

    // Use the signed sticker grid. Formal library stickers resolve through
    // sticker_libraries + IndexedDB (MAOMAOWallpaperStore) and respect role favorites.
    function stickerRoleId() {
      var active = runtime && typeof runtime.current === 'function' ? runtime.current() : null;
      return active && active.type === 'role' ? String(active.id) : '';
    }
    function formalStickerKey(libraryId, stickerId) {
      var api = window.RoleStickerLibrary;
      return api && typeof api.stickerKey === 'function' ? api.stickerKey(libraryId, stickerId) : '';
    }
    window.v21FormalStickerFavorite = function (libraryId, stickerId, buttonEl) {
      var roleId = stickerRoleId();
      var api = window.RoleStickerLibrary;
      if (!roleId || !api || typeof api.toggle !== 'function') {
        window.toast('仅单聊角色支持专属收藏');
        return;
      }
      var key = formalStickerKey(libraryId, stickerId);
      if (!key) return;
      var res = api.toggle(roleId, key);
      if (!res || res.ok === false) { window.toast('收藏未保存'); return; }
      if (buttonEl) buttonEl.textContent = res.selected ? '[ 已收藏 ]' : '[ 收藏 ]';
      var detailValue = document.getElementById('v21FormalFavValue');
      if (detailValue) detailValue.textContent = res.selected ? '[ ON ]' : '[ OFF ]';
    };
    window.v21FormalStickerDetail = function (libraryId, stickerId) {
      var libraries = readJSON('sticker_libraries', []);
      if (!Array.isArray(libraries)) libraries = [];
      var library = libraries.find(function (item) { return item && String(item.id) === String(libraryId); });
      var sticker = library && Array.isArray(library.stickers)
        ? library.stickers.find(function (item) { return item && String(item.id) === String(stickerId); }) : null;
      if (!library || !sticker) { window.toast('表情已不在档案中'); return; }
      var roleId = stickerRoleId();
      var api = window.RoleStickerLibrary;
      var key = formalStickerKey(library.id, sticker.id);
      var selected = !!(roleId && api && key && api.has(roleId, key));
      window.showOverlay(
        '<div class="sysheader"><span>STICKER</span><span>ARCHIVE</span></div>' +
        '<img class="b1-sticker-preview" id="v21FormalStickerPreview" alt="表情预览">' +
        '<button class="setting-row" data-i="01" id="v21FormalFavRow"><span>角色专属收藏</span><span class="value" id="v21FormalFavValue">' +
        (selected ? '[ ON ]' : '[ OFF ]') + '</span></button>' +
        '<button class="close" id="v21FormalStickerBack">[ BACK ]</button>'
      );
      var preview = document.getElementById('v21FormalStickerPreview');
      var favRow = document.getElementById('v21FormalFavRow');
      var back = document.getElementById('v21FormalStickerBack');
      if (favRow) {
        favRow.onclick = function () {
          window.v21FormalStickerFavorite(library.id, sticker.id, document.getElementById('v21FormalFavValue'));
        };
      }
      if (back) back.onclick = function () { window.chatStickerMenu('manage'); };
      if (preview && runtime && typeof runtime.stickerImage === 'function') {
        runtime.stickerImage(sticker).then(function (src) {
          if (!src || !preview.isConnected) { if (preview && preview.isConnected) preview.alt = '图片不可用'; return; }
          preview.referrerPolicy = 'no-referrer';
          preview.src = src;
        }).catch(function () { if (preview && preview.isConnected) preview.alt = '图片不可用'; });
      }
    };
    var stickerMenu = window.chatStickerMenu;
    if (typeof stickerMenu === 'function') window.chatStickerMenu = function (requestedMode) {
      var mode = requestedMode || 'all';
      window.__maoStickerMode = mode;
      stickerMenu.apply(this, arguments);
      var grid = document.querySelector('#overlay .chat-sticker-grid');
      var libraries = readJSON('sticker_libraries', []);
      if (!grid || !Array.isArray(libraries)) return;
      var upload = grid.lastElementChild;
      var roleId = stickerRoleId();
      var roleApi = window.RoleStickerLibrary;
      var viewer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          viewer.unobserve(entry.target);
          entry.target.loadSticker();
        });
      });
      var disposed = new MutationObserver(function () {
        if (grid.isConnected) return;
        viewer.disconnect();
        disposed.disconnect();
      });
      disposed.observe(document.getElementById('overlay'), { childList: true, subtree: true });
      libraries.forEach(function (library) {
        if (!library || !Array.isArray(library.stickers)) return;
        library.stickers.forEach(function (st) {
          if (!st || !st.id) return;
          var key = formalStickerKey(library.id, st.id);
          if (mode === 'role') {
            if (!roleId || !roleApi || !key || !roleApi.roleHasSticker(roleId, library.id, key)) return;
          }
          var btn = document.createElement('button'), img = document.createElement('img');
          btn.type = 'button';
          btn.setAttribute('aria-label', (mode === 'manage' ? '查看' : '发送') + '表情 ' + String(st.desc || st.id));
          img.alt = String(st.desc || '贴纸');
          img.referrerPolicy = 'no-referrer';
          btn.appendChild(img);
          btn.loadSticker = async function () {
            try {
              var src = await runtime.stickerImage(st);
              if (!src) throw Error();
              img.src = src;
            } catch (_) { btn.disabled = true; img.alt = '图片不可用'; }
          };
          btn.onclick = async function () {
            if (mode === 'manage') {
              window.v21FormalStickerDetail(library.id, st.id);
              return;
            }
            if (!img.naturalWidth) return window.toast('图片尚未加载');
            btn.disabled = true;
            try {
              var saved = await runtime.appendOutgoing({ type: 'sticker', stickerId: String(st.id), stickerLibraryId: String(library.id), desc: String(st.desc || '').slice(0, 72), text: '[表情]', quote: quoteSnapshot() });
              if (!saved || saved.ok === false) throw Error();
              if (grid.isConnected) window.closeOverlay();
            } catch (_) { btn.disabled = false; window.toast('表情未保存'); }
          };
          if (mode === 'manage') {
            var cell = document.createElement('div');
            cell.className = 'b1-sticker';
            cell.appendChild(btn);
            var fav = document.createElement('button');
            fav.type = 'button';
            fav.className = 'b1-sticker-action';
            fav.textContent = (roleId && roleApi && key && roleApi.has(roleId, key)) ? '[ 已收藏 ]' : '[ 收藏 ]';
            fav.onclick = function () {
              window.v21FormalStickerFavorite(library.id, st.id, fav);
            };
            cell.appendChild(fav);
            grid.insertBefore(cell, upload);
            viewer.observe(btn);
          } else {
            grid.insertBefore(btn, upload);
            viewer.observe(btn);
          }
        });
      });
    };

    // 聊天内导入贴纸：不再写入刷新即失的内存 blob 列表，直接进入正式 sticker_libraries 与 IndexedDB。
    function waitForWallpaperStore() {
      return new Promise(function (resolve) {
        var tries = 0;
        (function check() {
          if (window.MAOMAOWallpaperStore) { resolve(window.MAOMAOWallpaperStore); return; }
          tries += 1;
          if (tries >= 60) { resolve(null); return; }
          setTimeout(check, 50);
        })();
      });
    }
    function readStickerFile(file) {
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function () { resolve(String(reader.result || '')); };
        reader.onerror = function () { reject(new Error('READ_FAILED')); };
        reader.readAsDataURL(file);
      });
    }
    function normalizeStickerDataUrl(file) {
      return readStickerFile(file).then(function (dataUrl) {
        var type = String(file.type || '').toLowerCase();
        if (!/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(dataUrl)) {
          throw new Error('UNSUPPORTED_IMAGE');
        }
        if (type === 'image/gif' && file.size <= 600 * 1024) return dataUrl;
        if (file.size <= 300 * 1024) return dataUrl;
        return new Promise(function (resolve) {
          var img = new Image();
          img.onload = function () {
            try {
              var maxSide = 512;
              var scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
              var canvas = document.createElement('canvas');
              canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
              canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
              canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
              resolve(canvas.toDataURL('image/png'));
            } catch (_) { resolve(dataUrl); }
          };
          img.onerror = function () { resolve(''); };
          img.src = dataUrl;
        });
      });
    }
    window.importChatSticker = function () {
      var picker = document.getElementById('filePicker');
      if (!picker) { window.toast('无法打开图片选择器'); return; }
      picker.value = '';
      picker.onchange = function () {
        var file = picker.files && picker.files[0];
        picker.value = '';
        picker.onchange = null;
        if (!file) return;
        if (!/^image\//i.test(String(file.type || ''))) { window.toast('请选择图片文件'); return; }
        if (file.size > 8 * 1024 * 1024) { window.toast('图片超过 8MB，未导入'); return; }
        Promise.all([waitForWallpaperStore(), normalizeStickerDataUrl(file)]).then(async function (values) {
          var store = values[0], dataUrl = values[1];
          if (!store || typeof store.saveStickerImage !== 'function') throw new Error('STORE_UNAVAILABLE');
          if (!dataUrl) throw new Error('EMPTY_IMAGE');
          var stickerId = 'sticker_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
          var mediaKey = 'sticker_media_' + stickerId;
          var rawLibraries = window.localStorage.getItem('sticker_libraries');
          var libraries = [];
          if (rawLibraries != null && rawLibraries !== '') {
            try { libraries = JSON.parse(rawLibraries); } catch (_) { throw new Error('BAD_LIBRARY_DATA'); }
            if (!Array.isArray(libraries)) throw new Error('BAD_LIBRARY_DATA');
          }
          var saved = await store.saveStickerImage(mediaKey, dataUrl);
          if (!saved) throw new Error('MEDIA_SAVE_FAILED');
          var library = libraries.find(function (item) { return item && item.id === 'lib_chat_imported'; });
          if (!library) {
            library = { id: 'lib_chat_imported', name: '聊天导入', stickers: [] };
            libraries.push(library);
          }
          if (!Array.isArray(library.stickers)) library.stickers = [];
          var desc = String(file.name || '导入表情').replace(/\.[^.]+$/, '').slice(0, 24) || '导入表情';
          library.stickers.push({ id: stickerId, mediaKey: mediaKey, img: '', desc: desc });
          try {
            window.localStorage.setItem('sticker_libraries', JSON.stringify(libraries));
          } catch (_) {
            try { if (typeof store.removeByKey === 'function') await store.removeByKey(mediaKey); } catch (_) {}
            throw new Error('LIBRARY_WRITE_FAILED');
          }
          window.toast('表情已保存到贴纸档案');
          if (typeof window.chatStickerMenu === 'function') {
            window.chatStickerMenu(window.__maoStickerMode || 'all');
          }
        }).catch(function (err) {
          var code = err && err.message;
          if (code === 'BAD_LIBRARY_DATA') window.toast('贴纸档案数据异常，未覆盖原数据');
          else if (code === 'STORE_UNAVAILABLE') window.toast('贴纸图片存储尚未就绪，请稍后重试');
          else if (code === 'UNSUPPORTED_IMAGE' || code === 'EMPTY_IMAGE') window.toast('请选择 PNG / JPG / WebP / GIF 图片');
          else window.toast('表情保存失败，请重试');
        });
      };
      picker.click();
    };

    var persistableOutgoingTypes = new Set([
      'voice', 'location', 'card', 'sticker', 'todo', 'momentShare', 'gameResult',
      'anniversary', 'gift', 'narration', 'music', 'musicShare', 'music_invite', 'poll', 'chain', 'family'
    ]);
    if (typeof window.appendChatMessage === 'function') {
      var originalAppendChatMessage = window.appendChatMessage;
      window.appendChatMessage = function (message, contact) {
        var quote = quoteSnapshot();
        var result = originalAppendChatMessage.apply(this, arguments);
        try {
          var state = window.__MAO_V21_R21_STATE__;
          var sameConversation = !contact || !state || contact === state.contact;
          if (!runtime || !message || !sameConversation || !persistableOutgoingTypes.has(message.type)) {
            return result;
          }
          // 本地 blob 表情/文件尚未接入持久媒体库，不能写成刷新后失效的正式消息。
          if (message.type === 'sticker' && /^blob:/i.test(String(message.photo || ''))) return result;
          var payload = Object.assign({}, message);
          if (!payload.quote && quote) payload.quote = quote;
          runtime.appendOutgoing(payload).then(function (saved) {
            if (!saved || saved.ok === false) reportChatError(saved && saved.code || 'MESSAGE_SAVE_FAILED');
          });
        } catch (_) {}
        return result;
      };
    }

    function installDirectoryBridges() {
      if (!runtime || typeof runtime.listContacts !== 'function') return;

      function escapeHtml(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
          return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
        });
      }

      function safeImage(value) {
        value = String(value || '');
        if (isRetiredAvatar(value)) return '';
        return /^(https?:\/\/|data:image\/|blob:)/i.test(value) ? value : '';
      }

      var renderContacts = window.MaoRootContacts.createRenderer(runtime, escapeHtml, safeImage);

      // 第五轮 P0-07：分组管理原稿结构（r21 contactGroups）接入正式联系人数据。
      function contactGroupFolderMarkup(group, index, contactMap) {
        var members = group.memberIds.map(function (id) { return contactMap[id]; }).filter(Boolean);
        var rows = members.map(function (person, k) {
          return '<button class="setting-row" type="button" data-i="' + String(k + 1).padStart(2, '0') + '" onclick="v21ViewContactProfile(\'' +
            escapeHtml(person.id).replace(/'/g, "\\'") + '\')"><span>' + escapeHtml(person.name) + '</span><span class="value">[ VIEW ]</span></button>';
        }).join('');
        rows += '<button class="setting-row" type="button" data-i="—" data-v21-edit-group="' + escapeHtml(group.id) +
          '"><span>编辑分组</span><span class="value">[ EDIT ]</span></button>';
        return '<div class="folder" data-v21-contact-group="' + escapeHtml(group.id) + '" data-v21-group-name="' + escapeHtml(group.name) + '">' +
          '<button class="folder-head" type="button" onclick="toggleOpen(this.parentElement)"><span class="folder-title"><small>' +
          String(index + 1).padStart(2, '0') + '</small>' + escapeHtml(group.name) + '<small>GROUP / ' + String(members.length).padStart(2, '0') +
          '</small></span><span class="folder-sign">+</span></button><div class="drawer"><div>' + rows + '</div></div></div>';
      }

      function renderContactGroups() {
        var holder = document.getElementById('contactGroupList');
        if (!holder) return;
        var data = runtime.listContacts();
        var contacts = data.roles.concat(data.groups);
        var contactMap = Object.create(null);
        contacts.forEach(function (person) { contactMap[String(person.id)] = person; });
        var list = runtime.listContactGroups();
        var html = '<div class="section-label"><span>GROUP INDEX</span></div>';
        if (!list.length) html += '<p class="list-empty">暂无分组。点击右上角 [ + ] 新建分组。</p>';
        list.forEach(function (group, index) { html += contactGroupFolderMarkup(group, index, contactMap); });
        holder.innerHTML = html;
        holder.querySelectorAll('.folder').forEach(function (node) { if (typeof window.syncDrawer === 'function') window.syncDrawer(node); });
        try { if (typeof window.enableLabelTranslations === 'function') window.enableLabelTranslations(holder); } catch (_) {}
        syncArchiveGroups(list, null, null, null);
      }

      function syncArchiveGroups(groups, oldName, newName, removedName) {
        try {
          if (typeof window.__r5SyncContactGroups === 'function') {
            window.__r5SyncContactGroups(groups, oldName || '', newName || '', removedName || '');
          }
        } catch (_) {}
      }

      var editingContactGroupId = '';
      function findContactGroup(key) {
        var list = runtime.listContactGroups();
        if (key === -1 || key === '-1' || key === null || key === undefined || key === '') return null;
        var byId = list.find(function (item) { return item.id === String(key); });
        if (byId) return byId;
        var index = Number(key);
        return Number.isInteger(index) && index >= 0 && index < list.length ? list[index] : null;
      }

      window.editContactGroup = function (key) {
        if (typeof window.showOverlay !== 'function') return;
        var group = findContactGroup(key);
        editingContactGroupId = group ? group.id : '';
        var data = runtime.listContacts();
        var contacts = data.roles.concat(data.groups);
        var selected = Object.create(null);
        (group ? group.memberIds : []).forEach(function (id) { selected[String(id)] = true; });
        var choices = contacts.map(function (person, j) {
          var yes = !!selected[String(person.id)];
          return '<button class="setting-row" type="button" data-i="' + String(j + 1).padStart(2, '0') + '" data-group-person="' +
            escapeHtml(person.id) + '" aria-pressed="' + String(yes) + '" onclick="toggleArchiveChoice(this)"><span>' +
            escapeHtml(person.name) + '</span><span class="value">' + (yes ? '[ ✓ ]' : '[ ]') + '</span></button>';
        }).join('');
        var html = '<div class="sysheader"><span>GROUPS</span><span>EDIT</span></div>' +
          '<input id="groupNameEdit" placeholder="分组名称" aria-label="分组名称" maxlength="40" value="' + escapeHtml(group ? group.name : '') + '">' +
          '<div class="archive-choice-list">' + (choices || '<p class="list-empty">暂无可分组的联系人。</p>') + '</div>' +
          '<div class="actions"><button type="button" onclick="closeOverlay()">[ CANCEL ]</button>' +
          '<button type="button" id="groupSaveBtn" onclick="saveContactGroup()">[ SAVE ]</button></div>' +
          (group ? '<button class="danger" type="button" id="groupDeleteBtn" onclick="removeContactGroup()">DELETE GROUP</button>' : '');
        window.showOverlay(html, true);
        var input = document.getElementById('groupNameEdit');
        if (input) input.addEventListener('keydown', function (event) {
          if (event.key === 'Enter') { event.preventDefault(); window.saveContactGroup(); }
        });
      };

      window.saveContactGroup = function () {
        var input = document.getElementById('groupNameEdit');
        var name = input ? String(input.value || '').trim() : '';
        if (!name) { if (typeof window.toast === 'function') window.toast('请输入分组名称'); return; }
        var oldGroup = editingContactGroupId ? runtime.listContactGroups().find(function (item) { return item.id === editingContactGroupId; }) : null;
        var memberIds = Array.from(document.querySelectorAll('#overlay [data-group-person][aria-pressed="true"]')).map(function (node) {
          return node.getAttribute('data-group-person');
        });
        var result = runtime.saveContactGroup({ id: editingContactGroupId, name: name, memberIds: memberIds });
        if (!result || result.ok === false) {
          if (typeof window.toast === 'function') window.toast(result && result.code === 'DUPLICATE_NAME' ? '分组名称已存在' : '请输入分组名称');
          return;
        }
        if (typeof window.closeOverlay === 'function') window.closeOverlay();
        renderContactGroups();
        syncArchiveGroups(result.groups, oldGroup ? oldGroup.name : null, name, null);
      };

      window.removeContactGroup = function () {
        var id = editingContactGroupId;
        var group = id ? runtime.listContactGroups().find(function (item) { return item.id === id; }) : null;
        if (!group) return;
        var remove = function () {
          var result = runtime.deleteContactGroup(group.id);
          if (result && result.ok) {
            renderContactGroups();
            syncArchiveGroups(result.groups, null, null, group.name);
            if (typeof window.enableLabelTranslations === 'function') {
              try { window.enableLabelTranslations(document.getElementById('p-contactGroups') || document); } catch (_) {}
            }
          }
        };
        if (typeof window.confirmAction === 'function') window.confirmAction('删除该分组？', '只删除分组，不删除联系人。', remove);
        else remove();
      };

      window.v21ViewContactProfile = function (id) {
        var data = runtime.listContacts();
        var person = data.roles.concat(data.groups).find(function (item) { return String(item.id) === String(id); });
        if (!person) return;
        if (typeof window.viewProfile === 'function') window.viewProfile(person.name);
      };

      document.addEventListener('click', function (event) {
        var editButton = event.target.closest && event.target.closest('[data-v21-edit-group]');
        if (editButton) {
          event.preventDefault();
          window.editContactGroup(editButton.getAttribute('data-v21-edit-group'));
        }
      });

      function syncMe() { return renderRootMe(runtime,safeImage); }

      var editingSelfProfile = false;
      if (typeof window.viewProfile === 'function') {
        var originalViewProfile = window.viewProfile;
        window.viewProfile = function (name) {
          editingSelfProfile = String(name || '') === 'Una';
          return originalViewProfile.apply(this, arguments);
        };
      }

      if (typeof window.saveEditRecord === 'function') {
        var originalSaveEditRecord = window.saveEditRecord;
        window.saveEditRecord = function () {
          var nameInput = document.getElementById('record-name');
          var bioInput = document.getElementById('record-bio');
          var nextName = nameInput ? nameInput.value.trim() : '';
          var nextBio = bioInput ? bioInput.value.trim() : '';
          if (editingSelfProfile && nextName) {
            runtime.updateMyProfile({
              nickname: nextName,
              name: nextName,
              sign: nextBio,
              signature: nextBio,
              signatureText: nextBio
            });
          }
          return originalSaveEditRecord.apply(this, arguments);
        };
      }

      function searchTypeLabel(type) {
        return type === 'group' ? 'GROUP' : (type === 'message' ? 'MESSAGE' : 'FRIEND');
      }

      function renderFormalSearch() {
        var input = document.getElementById('searchInput');
        var list = document.getElementById('searchList');
        if (!input || !list) return false;
        var query = input.value.trim();
        var heading = typeof window.label === 'function' ? window.label('SEARCH RESULTS') :
          '<div class="section-label"><span>SEARCH RESULTS</span></div>';
        if (!query) {
          list.innerHTML = heading + '<p class="list-empty">输入角色、群聊或消息关键词。</p>';
          return true;
        }
        var result = runtime.search(query);
        var html = heading;
        result.contacts.forEach(function (person) {
          html += '<button class="search-result" data-v21-search-chat="1" data-id="' + escapeHtml(person.id) +
            '" data-type="' + escapeHtml(person.type) + '" data-name="' + escapeHtml(person.name) + '">' +
            '<span><span class="mono muted">' + searchTypeLabel(person.type) + '</span>　' +
            escapeHtml(person.name) + (person.detail ? '<span class="sub">' + escapeHtml(person.detail) + '</span>' : '') +
            '</span><span>[ OPEN ]</span></button>';
        });
        result.messages.forEach(function (message) {
          html += '<button class="search-result" data-v21-search-chat="1" data-id="' + escapeHtml(message.id) +
            '" data-type="' + escapeHtml(message.conversationType) + '" data-name="' + escapeHtml(message.conversationName) +
            '" data-mid="' + escapeHtml(message.mid) + '">' +
            '<span><span class="mono muted">MESSAGE</span>　' + escapeHtml(message.conversationName) +
            '<span class="sub">' + escapeHtml(message.from + '：' + message.text) + '</span></span><span>[ CHAT ]</span></button>';
        });
        if (!result.contacts.length && !result.messages.length) {
          html += '<p class="list-empty">没有匹配的角色、群聊或消息。</p>';
        }
        list.innerHTML = html;
        return true;
      }

      if (typeof window.renderSearch === 'function') {
        var originalRenderSearch = window.renderSearch;
        window.renderSearch = function () {
          try {
            if (renderFormalSearch()) return;
          } catch (_) {}
          return originalRenderSearch.apply(this, arguments);
        };
      }

      document.addEventListener('click', function (event) {
        var row = event.target.closest && event.target.closest('[data-v21-search-chat]');
        if (!row || !document.getElementById('searchList') || !document.getElementById('searchList').contains(row)) return;
        if (typeof window.v21OpenConversation === 'function') {
          window.v21OpenConversation(row.dataset.id, row.dataset.type, row.dataset.name, row.dataset.mid);
        }
      });

      var rootMomentProjection=window.MaoRootMoments.createProjection(runtime,function(){return window.__MAO_V21_R21_STATE__;},safeImage,function(){return window.__MAO_V21_AVATARS__;});
      var paintMomentAvatars=rootMomentProjection.paintMomentAvatars,momentDate=rootMomentProjection.date;
      function syncMoments(){
        rootMomentProjection.syncMoments();
        var scope=window.__MAO_ACCOUNT_SCOPE__,state=window.__MAO_V21_R21_STATE__;
        if(params.get('page')!=='composeMoment'||params.get('fromRoot')!=='moments'||!scope?.ready||!scope.accountId||!Array.isArray(state?.posts))return;
        try{
          var stored=sessionStorage.getItem('mao_local_moment_drafts');
          if(!stored)return;
          sessionStorage.removeItem('mao_local_moment_drafts');
          var handoff=JSON.parse(stored);
          if(handoff?.owner!==scope.accountId||!Array.isArray(handoff.rows))return;
          var byId=new Map(handoff.rows.filter(function(row){return row&&typeof row.formalId==='string';}).map(function(row){return[row.formalId,row];}));
          state.posts.forEach(function(post){var draft=byId.get(post.formalId);if(!draft)return;
            post.open=draft.open===true;post.commentText=typeof draft.commentText==='string'?draft.commentText:'';
            if(typeof draft.replyToId==='string'&&post.comments.some(function(comment){return comment&&comment.id===draft.replyToId;})){post.replyToId=draft.replyToId;post.replyToName=typeof draft.replyToName==='string'?draft.replyToName:'';post.replyTo=typeof draft.replyTo==='string'?draft.replyTo:post.replyToName;}
          });
        }catch(_){}
      }

      window.MaoRootMoments.installInteractions(runtime,function(){return window.__MAO_V21_R21_STATE__;},paintMomentAvatars);

      // R21 inserts a preview before calling the persistence hook. Abort before
      // clearMoment() on failure so the composer keeps the draft.
      var publishFailure = {};
      var publish = window.publishMoment;
      window.publishMoment = function () {
        try {
          var outcome = publish.apply(this, arguments);
          if (outcome && typeof outcome.then === 'function') {
            return outcome.catch(function (error) {
              if (error === publishFailure) return false;
              throw error;
            });
          }
          return outcome;
        } catch (error) { if (error !== publishFailure) throw error; }
      };
      function requestOwnerMomentReplies(postId) {
        var action = window.MomentsChatAction;
        if (!action || !action.replyToOwnerPublication) return;
        var account = window.__MAO_ACCOUNT_SCOPE__;
        function hasCurrentFeed() {
          return window.__MAO_ACCOUNT_SCOPE__ === account && account?.ready === true &&
            document.querySelector('#p-moments.active');
        }
        Promise.resolve(action.replyToOwnerPublication(postId)).then(function (result) {
          if (!hasCurrentFeed()) return;
          var state = window.__MAO_V21_R21_STATE__;
          var live = state && state.posts.find(function (item) { return item.formalId === postId; });
          if (live && result.comments.length) {
            if (!Array.isArray(live.comments)) live.comments = [];
            var item = document.getElementById('postList')?.children[state.posts.indexOf(live)];
            var block = item && item.querySelector('.comments');
            var marker = block && block.querySelector('.comment-draft');
            result.comments.forEach(function (comment) {
              if (live.comments.some(function (entry) { return entry.id === comment.id; })) return;
              var index = live.comments.length;
              live.comments.push({ id: comment.id, authorId: comment.authorId, name: comment.authorName,
                text: comment.content, own: false, replyToName: comment.replyToName });
              if (marker && typeof window.commentHTML === 'function') {
                block.querySelector('.b2-hint')?.remove();
                marker.insertAdjacentHTML('beforebegin', window.commentHTML(live.comments[index], index));
              }
            });
            if (!marker && typeof window.renderPosts === 'function') window.renderPosts();
          }
          var notice = action.ownerReplyFailureText(result);
          if (notice) window.toast(notice);
        }).catch(function () {
          if (hasCurrentFeed()) window.toast('动态已发布；角色暂未回评。');
        });
      }
      window.__MAO_V21_PERSIST_MOMENT__ = function (post) {
        if (!post) return;
        if (post.formalId) return post.formalId;
        var mode = post.visibility && post.visibility.mode;
        var supported = mode === 0 || mode === 1;
        var state = window.__MAO_V21_R21_STATE__;
        function removePreview() {
          if (state) { var at = state.posts.indexOf(post); if (at >= 0) state.posts.splice(at, 1); }
        }
        if (!supported) {
          removePreview();
          window.toast('暂不能核对可见名单，未发布，草稿已保留。');
          throw publishFailure;
        }
        var meta = window.__MAO_R6_MOMENT_META__ || {};
        var pub = window.__R4_MOMENT_PUBLISHER__ || { id: 'me' };
        var authorId = pub && pub.id ? String(pub.id) : 'me';
        var payload = {
          text: post.text, sub: post.sub,
          images: Array.isArray(post.mediaSources) ? post.mediaSources : (post.images || []),
          authorId: authorId,
          author: pub && pub.name || '',
          avatar: pub && pub.avatar || '',
          visibility: mode === 1 ? 'private' : 'public',
          location: meta.location || '',
          syncArchive: meta.syncArchive,
          audience: meta.audience || [],
          authorRole: meta.authorRole,
          canCommit: typeof post.canCommit === 'function' ? post.canCommit : undefined
        };
        if (payload.images.length && typeof runtime.createMomentWithMedia === 'function') {
          return runtime.createMomentWithMedia(payload).then(function (saved) {
            if (!saved || !saved.ok) {
              removePreview();
              window.toast(saved && saved.code === 'MOMENT_INVALID_LIVE_PHOTO' ? '有动态照片配对或视频不可读取，未发布，草稿已保留。' : saved && saved.code === 'MOMENT_INVALID_IMAGE' ? '有图片无法读取或过大，未发布，草稿已保留。' : saved && saved.code === 'MOMENT_BUSY' ? '备份或媒体操作正在进行，未发布，草稿已保留。' : saved && saved.code === 'MOMENT_MEDIA_SAVE_FAILED' ? '图片保存失败，动态未发布，草稿已保留。' : '动态未保存，草稿已保留。');
              throw publishFailure;
            }
            post.formalId = saved.post.id;
            post.date = momentDate(saved.post.time);
            post.imageAssetIds = saved.imageAssetIds || [];
            post.mediaItemsV1 = saved.post.mediaItemsV1;
            post.images = []; delete post.mediaSources; delete post.canCommit;
            if (authorId === 'me') { try { requestOwnerMomentReplies(saved.post.id); } catch (_) {} }
            return saved.post.id;
          }, function () {
            removePreview();
            window.toast('动态未保存，草稿已保留。');
            throw publishFailure;
          });
        }
        try {
          var savedSync = runtime.createMoment(payload);
          if (savedSync && savedSync.ok) {
            post.formalId = savedSync.post.id;
            post.date = momentDate(savedSync.post.time);
            if (authorId === 'me') { try { requestOwnerMomentReplies(savedSync.post.id); } catch (_) {} }
            return savedSync.post.id;
          }
        } catch (_) {}
        removePreview();
        window.toast('动态未保存，草稿已保留。');
        throw publishFailure;
      };

      window.__MAO_V21_SYNC_MOMENTS__ = syncMoments;
      window.addEventListener('mao:role-moments-saved',function(){
        if(document.querySelector('#p-moments.active')&&!document.activeElement?.matches('textarea,input,[contenteditable]')){
          syncMoments();
          window.renderPosts?.();
        }
      });

      // Legacy composer returns via the original Moments alias, which now
      // forwards just its publication ID into this formal timeline.
      var momentReturn = new URL(window.location.href);
      var publishedPostId = momentReturn.searchParams.get('publishedPostId');
      if (momentReturn.searchParams.get('page') === 'moments' && publishedPostId) {
        momentReturn.searchParams.delete('publishedPostId');
        try { window.history.replaceState(window.history.state, '', momentReturn.href); } catch (_) {}
        requestOwnerMomentReplies(publishedPostId);
      }

      window.v21OpenConversation = function (id, type, name, mid) {
        if (!id || !name) return;
        runtime.open({ id: String(id), name: String(name), type: type === 'group' ? 'group' : 'role' });
        if (typeof window.openChat === 'function') window.openChat(String(name));
        runtime.refresh();
        if (mid) window.scrollToHistoryMid?.(String(mid));
        try {
          var query = new URLSearchParams({ chat: String(id), name: String(name), type: type === 'group' ? 'group' : 'role' });
          window.history.replaceState(null, '', 'r21.html?' + query.toString());
        } catch (_) {}
      };

      function showProfile(person) { return showContactRootProfile(person, escapeHtml, safeImage); }

      window.MaoRootContacts.bindActions(runtime, showProfile);

      var originalRouteForDirectory = window.renderRoute;
      if (typeof originalRouteForDirectory === 'function') {
        window.renderRoute = function (page) {
          if (page === 'moments') syncMoments();
          if (page === 'search') {
            var searchInput = document.getElementById('searchInput');
            if (searchInput && searchInput.value === '静寂') searchInput.value = '';
          }
          var result = originalRouteForDirectory.apply(this, arguments);
          if (page === 'contacts') window.setTimeout(renderContacts, 0);
          if (page === 'contactGroups') window.setTimeout(renderContactGroups, 0);
          if (page === 'me') window.setTimeout(syncMe, 0);
          if (page === 'moments') window.setTimeout(paintMomentAvatars, 0);
          if (page === 'search') window.setTimeout(function () {
            if (typeof window.renderSearch === 'function') window.renderSearch();
          }, 0);
          return result;
        };
      }
      window.__MAO_V21_SYNC_DIRECTORY__ = renderContacts;
      window.__MAO_V21_SYNC_ME__ = syncMe;
      try { syncArchiveGroups(runtime.listContactGroups(), null, null, null); } catch (_) {}
    }

    installDirectoryBridges();

    function decorateGroupSenders(from) {
      if (!runtime || !runtime.current || runtime.current()?.type !== 'group') return;
      var viewState = window.__MAO_V21_R21_STATE__;
      var list = viewState && viewState.messages ? viewState.messages[viewState.contact] : null;
      if (!Array.isArray(list)) return;
      document.querySelectorAll('#chatStream .msg.them[data-archive-message]').forEach(function (node) {
        var index = Number(node.dataset.archiveMessage);
        if (Number.isInteger(from) && index < from) return;
        var message = list[index];
        if (!message || !message.senderName || node.querySelector('.r8-sender')) return;
        var label = document.createElement('span');
        label.className = 'r8-sender';
        label.textContent = message.senderName;
        node.insertBefore(label, node.firstChild);
      });
    }
    var originalRenderChat = window.renderChat;
    if (typeof originalRenderChat === 'function') {
      window.renderChat = function () {
        var result = originalRenderChat.apply(this, arguments);
        decorateGroupSenders(arguments[0] && arguments[0].from);
        return result;
      };
    }

    if (chatId && chatName) {
      window.setTimeout(function () {
        if (runtime) runtime.open({ id: chatId, name: chatName, type: chatType });
        // Direct entry already painted this exact conversation in R21's
        // DOMContentLoaded handler. The formal refresh below still paints
        // the full history; don't repaint the bootstrap rows in between.
        var entry = window.__MAO_V21_R21_STATE__;
        var painted = entry && entry.bootstrappedConversation;
        var bootstrapped = runtime && painted && painted.id === String(chatId) &&
          painted.name === chatName && painted.type === chatType && entry.page === 'chat' &&
          entry.contact === chatName && String(entry.contactId) === String(chatId) &&
          entry.contactType === chatType && !runtime.chatSettings(chatId).blocked;
        if (!bootstrapped && typeof window.openChat === 'function') window.openChat(chatName);
        if (params.get('page') === 'chatSettings') window.go('chatSettings');
        if (runtime) {
          runtime.refresh();
          var requestedMid=params.get('mid');
          if(requestedMid&&window.scrollToHistoryMid?.(requestedMid)){
            params.delete('mid');
            try { window.history.replaceState(null,'','r21.html?'+params.toString()); } catch (_) {}
          }
          applySettingsBackground();
          reconcileCloudReceiver();
          // The collection is populated on the explicit favorites route, not
          // every ordinary conversation entry (which already carries its own bits).
        }
      }, 0);
    } else {
      var page = params.get('page');
      if (page) {
        window.setTimeout(function () {
          var meBack=params.get('fromRoot')==='me'&&meChildPages.includes(page);
          if(meBack&&page==='editRecord'&&typeof window.openPersonalRecord==='function'){window.openPersonalRecord();if(params.get('manage')==='mask'&&document.querySelector('#p-editRecord.active'))window.chooseRecordMask?.();}
          else if (typeof window.go === 'function') window.go(page, true);
          if(meBack&&window.__MAO_V21_R21_STATE__)window.__MAO_V21_R21_STATE__.stack=['me'];
          // Compose remains in its original R21 document. A retained draft
          // returns to that timeline without discarding in-memory media.
          if(page==='composeMoment'&&params.get('fromRoot')==='moments'&&window.__MAO_V21_R21_STATE__)window.__MAO_V21_R21_STATE__.stack=['moments'];
          if(page==='contacts'&&params.get('add')==='1'&&typeof window.openPersona==='function'){
            window.openPersona(-1);
            params.delete('add');try{history.replaceState(history.state,'','r21.html?'+params.toString());}catch(_){}
          }
        }, 0);
      }
    }
  }

  // Both existing scan controls must share the real account-only route.
  // The signed destination still performs its normal Worker authorization.
  function installFriendScanEntry() {
    var inFlight = false;
    window.scanQR = async function () {
      if (inFlight) return;
      var scope = window.__MAO_ACCOUNT_SCOPE__, from = location.href;
      var mask = scope?.maskId;
      var wantedAt = Date.now();
      window.closeOverlay?.();
      window.closeDrawer?.();
      function current() {
        return scope?.ready && window.__MAO_ACCOUNT_SCOPE__ === scope &&
          typeof scope.retry === 'function' && scope.maskId === mask &&
          scope.isCurrentMask?.() && navigator.onLine !== false && location.href === from;
      }
      if (!current()) { window.toast?.('请先确认当前账号登录状态。'); return; }
      inFlight = true;
      try {
        await scope.retry();
        if (!current() || !(scope.lastVerifiedAt >= wantedAt)) return;
        location.assign('../contacts/scan-friend.html');
      } catch (_) {
        if (current()) window.toast?.('暂时无法确认账号，请重试。');
      } finally {
        inFlight = false;
      }
    };
  }

  function install() {
    installKeyboardAdapter();
    if(!isR34)installDesktopReturn();
    if (isR34) { installR34(); installR34RootContacts(); }
    if (isR21) installR21();
    if (isR21 || isR34) installFriendScanEntry();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', install);
  } else {
    install();
  }
})();
