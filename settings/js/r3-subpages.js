// R3 二级功能接线：角色生图与图库、聊天美化、通话声音。
// 只复用项目已有模块与存储契约；没有真实硬件/后端的部分明确标记为未接通。
(function () {
  'use strict';

  const byId = id => document.getElementById(id);
  const handlers = {};
  let host = null;
  const moduleLoads = new Map();
  const IMAGE_MODULES = [
    '../shared/js/phone/phone_storage.js',
    '../shared/js/phone/ai-response-parser.js?v=20261120parser1',
    '../shared/js/phone/phone_api.js',
    '../shared/js/phone/storage/repository.js',
    '../shared/js/phone/storage/media-repository.js?v=20261107v2',
    '../shared/js/phone/chat-message-policy.js',
    '../shared/js/phone/image-generation.js?v=20261106v1'
  ];
  const BEAUTY_MODULES = ['../shared/js/chat-beauty.js', '../shared/js/chat-bubble-optin.js'];

  function loadScriptOnce(relativePath) {
    const url = new URL(relativePath, location.href).href;
    if (moduleLoads.has(url)) return moduleLoads.get(url);
    const found = Array.from(document.scripts).find(script => script.src === url);
    if (found) {
      const done = Promise.resolve();
      moduleLoads.set(url, done);
      return done;
    }
    const promise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = url;
      script.async = false;
      script.dataset.r3Module = relativePath;
      script.onload = () => resolve();
      script.onerror = () => {
        script.remove();
        moduleLoads.delete(url);
        reject(new Error('MODULE_LOAD_FAILED'));
      };
      document.head.appendChild(script);
    });
    moduleLoads.set(url, promise);
    return promise;
  }

  async function loadModules(list) {
    for (const item of list) await loadScriptOnce(item);
  }

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw == null) return fallback;
      return JSON.parse(raw);
    } catch (error) {
      return fallback;
    }
  }

  function writeVerified(key, value) {
    try {
      const raw = JSON.stringify(value);
      localStorage.setItem(key, raw);
      return localStorage.getItem(key) === raw;
    } catch (error) {
      return false;
    }
  }

  function setText(node, text) {
    if (node) node.textContent = text;
  }

  /* ------------------------------------------------------------------ */
  /* 02 二级：角色生图与图库                                             */
  /* ------------------------------------------------------------------ */

  const roleState = {
    characters: [],
    selectedId: '',
    filter: 'all',
    gallery: [],
    previewIndex: 0,
    busy: false,
    previewSerial: 0
  };

  function roleImageElements() {
    const page = byId('sub-role-images');
    return {
      page,
      select: byId('imageRoleSelect'),
      appearance: byId('imageAppearance'),
      style: byId('imageStyle'),
      model: byId('imageModel'),
      endpoint: byId('imageEndpoint'),
      scene: byId('imageScene'),
      isPrivate: byId('imagePrivate'),
      generate: byId('roleImageGenerate'),
      status: byId('roleImageStatus'),
      filters: byId('imageGalleryFilters'),
      preview: page.querySelector('.preview-image'),
      filterButton: page.querySelectorAll('.sub-actions')[1]?.querySelectorAll('button')[0],
      exportButton: page.querySelectorAll('.sub-actions')[1]?.querySelectorAll('button')[1],
      save: byId('roleImageSave'),
      hint: page.querySelector('.sub-hint')
    };
  }

  function selectedRoleCharacter() {
    return roleState.characters.find(item => String(item.id) === String(roleState.selectedId)) || null;
  }

  // Withdrawn content must not enter the external scene-generation
  // prompt: whole-message hides are skipped and hiddenSegments are
  // projected through ChatMessagePolicy (loaded via IMAGE_MODULES).
  // Without the policy a marked message is withheld, never sent raw.
  function visibleContextText(message) {
    if (message.hiddenInV21 === true || message.hidden || message.deleted ||
        message.recalled || message.type === 'recalled') return '';
    const raw = String(message.text != null ? message.text : (message.content || ''));
    const mark = message.hiddenSegments;
    if (mark == null || mark === false || mark === 0 || mark === '' ||
        (Array.isArray(mark) && !mark.length)) return raw;
    const policy = window.ChatMessagePolicy;
    if (!policy || typeof policy.visibleSegmentText !== 'function') return '';
    const visible = policy.visibleSegmentText(message);
    return visible === null ? '' : visible;
  }

  function roleConversationContext(characterId) {
    let history = [];
    try {
      const storage = window.PhoneStorage;
      history = storage && typeof storage.getChatHistory === 'function'
        ? storage.getChatHistory(characterId) : [];
    } catch (error) {
      history = [];
    }
    if (!Array.isArray(history)) history = [];
    const lines = [];
    for (let i = history.length - 1; i >= 0 && lines.length < 14; i--) {
      const message = history[i];
      if (!message || typeof message !== 'object') continue;
      const type = String(message.type || '');
      if (['image', 'virtual-image', 'sticker', 'voice', 'call', 'transfer', 'redpacket'].includes(type)) continue;
      const text = visibleContextText(message).trim();
      if (!text) continue;
      const speaker = message.role === 'sent' || message.role === 'user' ? 'User' : (message.name || 'Character');
      lines.push(speaker + ': ' + text.slice(0, 900));
    }
    return lines.reverse().join('\n').slice(-6500);
  }

  function loadRoleCharacters() {
    const el = roleImageElements();
    const storage = window.PhoneStorage;
    let characters = storage && typeof storage.getCharacters === 'function'
      ? storage.getCharacters()
      : readJson('ai_custom_characters', []);
    if (!Array.isArray(characters)) characters = [];
    roleState.characters = characters;
    el.select.replaceChildren();
    if (!characters.length) {
      const option = new Option('暂无角色（请先创建角色）', '');
      option.disabled = true;
      option.selected = true;
      el.select.appendChild(option);
      el.select.disabled = true;
      el.generate.disabled = true;
      setText(el.status, 'NO ROLE · 请先创建角色');
      el.appearance.value = '';
      el.style.value = '';
      el.preview.classList.remove('has-image');
      el.preview.style.backgroundImage = '';
      el.preview.textContent = 'NO CHARACTER';
      return;
    }
    el.select.disabled = false;
    el.generate.disabled = roleState.busy;
    const previous = roleState.selectedId || readJson('system-terminal-role-image-selection', '');
    for (const character of characters) {
      const option = new Option(String(character.name || '未命名角色'), String(character.id));
      el.select.appendChild(option);
    }
    const hasPrevious = characters.some(item => String(item.id) === String(previous));
    roleState.selectedId = hasPrevious ? String(previous) : String(characters[0].id);
    el.select.value = roleState.selectedId;
    loadRoleFields();
  }

  function loadRoleFields() {
    const el = roleImageElements();
    const character = selectedRoleCharacter();
    const config = window.PhoneStorage && typeof window.PhoneStorage.getApiConfig === 'function'
      ? (window.PhoneStorage.getApiConfig() || {}) : (readJson('api_settings', {}) || {});
    el.appearance.value = character && character.appearanceDescription ? String(character.appearanceDescription) : '';
    if (character) {
      el.style.value = Array.isArray(character.styleKeywords)
        ? character.styleKeywords.join(', ')
        : String(character.styleKeywords || '');
    } else {
      el.style.value = '';
    }
    el.model.value = String(config.imageModel || '');
    el.endpoint.value = String(config.imageEndpoint || '');
    if (!roleState.busy) {
      setText(el.status, String(config.imageModel || '').trim() ? 'READY' : 'READY · 尚未配置图片模型');
    }
  }

  function saveRoleFields() {
    const el = roleImageElements();
    const character = selectedRoleCharacter();
    if (!character) return false;
    const storage = window.PhoneStorage;
    if (!storage) return false;
    const appearance = String(el.appearance.value || '').trim().slice(0, 1600);
    if (!appearance) {
      setText(el.status, '请填写固定外貌描述');
      return false;
    }
    const styles = String(el.style.value || '').split(/[,，、\n]/).map(item => item.trim()).filter(Boolean).slice(0, 20);
    const list = (typeof storage.getCharacters === 'function' ? storage.getCharacters() : readJson('ai_custom_characters', [])) || [];
    if (!Array.isArray(list)) return false;
    const index = list.findIndex(item => String(item && item.id) === String(character.id));
    if (index < 0) return false;
    const nextList = list.slice();
    nextList[index] = Object.assign({}, list[index], { appearanceDescription: appearance, styleKeywords: styles });
    if (typeof storage.saveCharacters === 'function') storage.saveCharacters(nextList);
    else {
      try { localStorage.setItem('ai_custom_characters', JSON.stringify(nextList)); } catch (error) { return false; }
    }
    const verifiedList = typeof storage.getCharacters === 'function' ? storage.getCharacters() : readJson('ai_custom_characters', []);
    const verifiedRole = Array.isArray(verifiedList)
      ? verifiedList.find(item => String(item && item.id) === String(character.id)) : null;
    if (!verifiedRole || String(verifiedRole.appearanceDescription || '') !== appearance) {
      setText(el.status, '角色外貌保存失败');
      return false;
    }
    roleState.characters = verifiedList;

    // 图片模型 / 接口与 02 方案共用同一份镜像与当前方案，保持 02 保存后不丢失。
    const imageModel = String(el.model.value || '').trim().slice(0, 120);
    const imageEndpoint = String(el.endpoint.value || '').trim().slice(0, 500);
    let beforeSettings = null;
    let beforeProfiles = null;
    try {
      beforeSettings = localStorage.getItem('api_settings');
      beforeProfiles = localStorage.getItem('api_profiles_v1');
    } catch (error) {
      setText(el.status, '无法读取本机存储');
      return false;
    }
    const mirror = readJson('api_settings', {}) || {};
    const nextMirror = Object.assign({}, mirror, { imageModel, imageEndpoint });
    const profiles = readJson('api_profiles_v1', null);
    if (beforeProfiles != null && !Array.isArray(profiles)) {
      setText(el.status, '方案数据异常，未保存');
      return false;
    }
    if (!writeVerified('api_settings', nextMirror)) {
      setText(el.status, '图片配置保存失败');
      return false;
    }
    if (Array.isArray(profiles) && profiles.length) {
      const activeId = (() => { try { return localStorage.getItem('api_active_profile') || ''; } catch (error) { return ''; } })();
      let activeIndex = profiles.findIndex(item => String(item && item.id) === String(activeId));
      if (activeIndex < 0) activeIndex = 0;
      const rows = profiles.slice();
      rows[activeIndex] = Object.assign({}, profiles[activeIndex], { imageModel, imageEndpoint });
      if (!writeVerified('api_profiles_v1', rows)) {
        try {
          if (beforeSettings == null) localStorage.removeItem('api_settings');
          else localStorage.setItem('api_settings', beforeSettings);
          if (beforeProfiles != null) localStorage.setItem('api_profiles_v1', beforeProfiles);
        } catch (error) {}
        setText(el.status, '方案保存失败，已回滚');
        return false;
      }
    }
    try { localStorage.setItem('system-terminal-role-image-selection', JSON.stringify(roleState.selectedId)); } catch (error) {}
    return true;
  }

  function renderGallery() {
    const el = roleImageElements();
    const serial = ++roleState.previewSerial;
    if (!roleState.gallery.length) {
      el.preview.classList.remove('has-image');
      el.preview.style.backgroundImage = '';
      el.preview.textContent = roleState.selectedId ? 'NO CHARACTER IMAGES' : 'NO CHARACTER';
      el.preview.removeAttribute('title');
      return;
    }
    if (roleState.previewIndex >= roleState.gallery.length) roleState.previewIndex = 0;
    const record = roleState.gallery[roleState.previewIndex];
    const media = new window.PhoneStorage.MediaRepository();
    el.preview.textContent = 'LOADING…';
    media.toDataUrl(record.assetId).then(result => {
      if (serial !== roleState.previewSerial) return;
      if (!result || result.ok !== true || !result.value) {
        el.preview.classList.remove('has-image');
        el.preview.style.backgroundImage = '';
        el.preview.textContent = 'IMAGE UNAVAILABLE';
        return;
      }
      el.preview.style.backgroundImage = 'url("' + String(result.value).replace(/"/g, '%22') + '")';
      el.preview.classList.add('has-image');
      el.preview.textContent = '';
      el.preview.title = '第 ' + (roleState.previewIndex + 1) + ' / ' + roleState.gallery.length + ' 张 · 点击切换下一张';
    }).catch(() => {
      if (serial !== roleState.previewSerial) return;
      el.preview.classList.remove('has-image');
      el.preview.style.backgroundImage = '';
      el.preview.textContent = 'IMAGE UNAVAILABLE';
    });
  }

  async function refreshGallery() {
    const el = roleImageElements();
    if (!window.PhoneStorage || !roleState.selectedId) {
      roleState.gallery = [];
      renderGallery();
      return;
    }
    try {
      const media = new window.PhoneStorage.MediaRepository();
      const images = new window.PhoneStorage.ImageRepository(media);
      const result = await images.listByCharacter(roleState.selectedId, roleState.filter);
      if (!result || result.ok !== true || !Array.isArray(result.value)) {
        roleState.gallery = [];
        renderGallery();
        return;
      }
      roleState.gallery = result.value;
      roleState.previewIndex = 0;
      renderGallery();
      if (!roleState.busy && roleState.gallery.length) {
        setText(el.status, roleState.gallery.length + ' IMAGES');
      }
    } catch (error) {
      roleState.gallery = [];
      renderGallery();
    }
  }

  function setGalleryFilter(filter) {
    roleState.filter = filter === 'private' || filter === 'public' ? filter : 'all';
    const el = roleImageElements();
    const labels = ['all', 'private', 'public'];
    el.filters.querySelectorAll('.sub-chip').forEach((chip, index) => {
      chip.classList.toggle('active', labels[index] === roleState.filter);
    });
    refreshGallery();
  }

  async function generateRoleImage() {
    const el = roleImageElements();
    if (roleState.busy) return;
    if (!window.PhoneImageGeneration || !selectedRoleCharacter()) {
      setText(el.status, '生图模块未就绪');
      return;
    }
    if (!saveRoleFields()) return;
    roleState.busy = true;
    el.generate.disabled = true;
    setText(el.status, 'GENERATING…');
    try {
      const result = await window.PhoneImageGeneration.generate({
        characterId: String(roleState.selectedId),
        conversationContext: roleConversationContext(roleState.selectedId),
        sceneHint: String(el.scene.value || '').trim(),
        isPrivate: el.isPrivate.checked !== false
      });
      roleState.busy = false;
      el.generate.disabled = false;
      setText(el.status, '已生成并保存 1 张');
      await refreshGallery();
      setText(el.status, '已生成并保存 1 张');
      if (result && result.record) roleState.previewIndex = 0;
      renderGallery();
    } catch (error) {
      roleState.busy = false;
      el.generate.disabled = false;
      const message = typeof window.PhoneImageGeneration.safeFailure === 'function'
        ? window.PhoneImageGeneration.safeFailure(error) : '图片生成失败';
      setText(el.status, message);
    }
  }

  function exportGallery() {
    const el = roleImageElements();
    const character = selectedRoleCharacter();
    if (!character) {
      setText(el.status, '请选择角色');
      return;
    }
    if (!roleState.gallery.length) {
      setText(el.status, '当前图库为空，无可导出记录');
      return;
    }
    const payload = {
      schema: 1,
      exportedAt: new Date().toISOString(),
      characterId: String(character.id),
      characterName: String(character.name || ''),
      filter: roleState.filter,
      images: roleState.gallery.map(record => ({
        id: record.id,
        assetId: record.assetId,
        prompt: record.prompt,
        sceneDescription: record.sceneDescription,
        isPrivate: record.isPrivate !== false,
        createdAt: record.createdAt
      }))
    };
    try {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'character-gallery-' + String(character.id).replace(/[^\w.-]/g, '_') + '.json';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      setText(el.status, '已导出 ' + payload.images.length + ' 条图库索引');
    } catch (error) {
      setText(el.status, '图库索引导出失败');
    }
  }

  async function mountRoleImages() {
    const el = roleImageElements();
    if (!el.page || el.page.dataset.r3Bound === '1') {
      if (el.page && el.page.dataset.r3Bound === '1') {
        loadRoleCharacters();
        refreshGallery();
      }
      return;
    }
    el.page.dataset.r3Bound = '1';
    el.generate.textContent = '[ GENERATE ]';
    if (el.hint) el.hint.textContent = '真实生成会调用当前方案的对话模型与图片模型，并写入本地角色图库；只保存外貌与画风不会发起请求。';
    // 原稿中由内联 onclick 触发的预览按钮改为真实入口。
    for (const button of el.page.querySelectorAll('.sub-actions button')) button.onclick = null;
    try {
      await loadModules(IMAGE_MODULES);
    } catch (error) {
      setText(el.status, '生图模块加载失败');
      el.generate.disabled = true;
      return;
    }
    el.select.addEventListener('change', () => {
      roleState.selectedId = el.select.value;
      try { localStorage.setItem('system-terminal-role-image-selection', JSON.stringify(roleState.selectedId)); } catch (error) {}
      loadRoleFields();
      refreshGallery();
    });
    el.generate.addEventListener('click', event => {
      event.preventDefault();
      generateRoleImage();
    });
    el.filters.addEventListener('click', event => {
      const chip = event.target.closest('.sub-chip');
      if (!chip) return;
      const index = Array.from(el.filters.querySelectorAll('.sub-chip')).indexOf(chip);
      setGalleryFilter(['all', 'private', 'public'][index] || 'all');
    });
    if (el.filterButton) el.filterButton.addEventListener('click', () => {
      const order = ['all', 'private', 'public'];
      setGalleryFilter(order[(order.indexOf(roleState.filter) + 1) % order.length]);
    });
    if (el.exportButton) el.exportButton.addEventListener('click', event => {
      event.preventDefault();
      exportGallery();
    });
    el.preview.addEventListener('click', () => {
      if (roleState.gallery.length > 1) {
        roleState.previewIndex = (roleState.previewIndex + 1) % roleState.gallery.length;
        renderGallery();
      }
    });
    el.save.addEventListener('click', event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (saveRoleFields()) {
        el.page.querySelector('.sub-intro')?.setAttribute('data-saved', '1');
        if (host && host.close) host.close();
      }
    }, true);
    loadRoleCharacters();
    refreshGallery();
  }

  /* ------------------------------------------------------------------ */
  /* 09 二级：聊天美化（写入既有 ChatBeauty 全局配置）                    */
  /* ------------------------------------------------------------------ */

  const BEAUTY_PRESETS = {
    '清冷白': { myBubbleBg: '#18181A', myBubbleColor: '#FFFFFF', partnerBubbleBg: '#E5E5EA', partnerBubbleColor: '#111111' },
    '浅灰': { myBubbleBg: '#3A3A3C', myBubbleColor: '#FFFFFF', partnerBubbleBg: '#F2F2F4', partnerBubbleColor: '#111111' },
    '纯黑': { myBubbleBg: '#000000', myBubbleColor: '#FFFFFF', partnerBubbleBg: '#1C1C1E', partnerBubbleColor: '#F5F5F7' }
  };
  const beautyState = {
    colors: Object.assign({}, BEAUTY_PRESETS['清冷白']),
    preset: '清冷白',
    ready: false
  };

  function beautyElements() {
    const page = byId('sub-chat-beauty');
    return {
      page,
      other: byId('beautyBubbleOther'),
      mine: byId('beautyBubbleMine'),
      radius: byId('beautyRadius'),
      radiusValue: byId('beautyRadiusValue'),
      opacity: byId('beautyOpacity'),
      opacityValue: byId('beautyOpacityValue'),
      presets: byId('beautyPreset'),
      save: page?.querySelector('.sub-save'),
      restore: byId('beautyRestoreOriginal'),
      hint: page?.querySelector('.sub-intro')
    };
  }

  function rgba(hex, opacityPercent) {
    const value = String(hex || '#000000').replace('#', '');
    const full = value.length === 3 ? value.split('').map(ch => ch + ch).join('') : value.padEnd(6, '0').slice(0, 6);
    const r = parseInt(full.slice(0, 2), 16) || 0;
    const g = parseInt(full.slice(2, 4), 16) || 0;
    const b = parseInt(full.slice(4, 6), 16) || 0;
    const alpha = Math.max(0, Math.min(100, Number(opacityPercent) || 0)) / 100;
    return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')';
  }

  function beautyRadiusValue(resolved) {
    const direct = Number(resolved && resolved.myBubbleRadiusTL);
    if (Number.isFinite(direct)) return Math.max(0, Math.min(28, Math.round(direct)));
    const match = /(\d+(?:\.\d+)?)px/.exec(String(resolved && resolved.myBubbleRadius || ''));
    return match ? Math.max(0, Math.min(28, Math.round(Number(match[1])))) : 14;
  }

  function paintBeautyPreview() {
    const el = beautyElements();
    if (!el.page) return;
    const radius = Math.max(0, Math.min(28, Number(el.radius.value) || 0));
    const opacity = Math.max(30, Math.min(100, Number(el.opacity.value) || 100));
    setText(el.radiusValue, radius + ' PX');
    setText(el.opacityValue, opacity + '%');
    el.mine.style.borderRadius = radius + 'px';
    el.mine.style.background = rgba(beautyState.colors.myBubbleBg, opacity);
    el.mine.style.color = beautyState.colors.myBubbleColor;
    el.other.style.borderRadius = radius + 'px';
    el.other.style.background = rgba(beautyState.colors.partnerBubbleBg, opacity);
    el.other.style.color = beautyState.colors.partnerBubbleColor;
  }

  function markBeautyPreset() {
    const el = beautyElements();
    if (!el.presets) return;
    el.presets.querySelectorAll('.sub-chip').forEach(chip => {
      chip.classList.toggle('active', chip.textContent.trim() === beautyState.preset);
    });
  }

  function findBeautyPreset(resolved) {
    for (const [name, colors] of Object.entries(BEAUTY_PRESETS)) {
      const sameMine = String(resolved.myBubbleBg || '').toLowerCase() === colors.myBubbleBg.toLowerCase();
      const sameOther = String(resolved.partnerBubbleBg || '').toLowerCase() === colors.partnerBubbleBg.toLowerCase();
      if (sameMine && sameOther) return name;
    }
    return '';
  }

  function readBeautyConfig() {
    const el = beautyElements();
    const beauty = window.ChatBeauty;
    if (!beauty) return false;
    const resolved = window.MaoBubbleStyle?.draft('global') || beauty.resolve();
    if (el.restore) el.restore.disabled = !window.MaoBubbleStyle?.canRestore('global');
    el.radius.value = String(beautyRadiusValue(resolved));
    el.opacity.value = String(Math.max(30, Math.min(100, Math.round(Number(resolved.myBubbleOpacity) || 100))));
    beautyState.preset = findBeautyPreset(resolved);
    beautyState.colors = {
      myBubbleBg: String(resolved.myBubbleBg || BEAUTY_PRESETS['清冷白'].myBubbleBg),
      myBubbleColor: String(resolved.myBubbleColor || '#FFFFFF'),
      partnerBubbleBg: String(resolved.partnerBubbleBg || BEAUTY_PRESETS['清冷白'].partnerBubbleBg),
      partnerBubbleColor: String(resolved.partnerBubbleColor || '#111111')
    };
    markBeautyPreset();
    paintBeautyPreview();
    return true;
  }

  function saveBeautyConfig() {
    const el = beautyElements();
    const beauty = window.ChatBeauty;
    if (!beauty) return false;
    const radius = Math.max(0, Math.min(28, Math.round(Number(el.radius.value) || 0)));
    const opacity = Math.max(30, Math.min(100, Math.round(Number(el.opacity.value) || 100)));
    const vars = {
      myBubbleRadius: radius + 'px', partnerBubbleRadius: radius + 'px',
      myBubbleRadiusTL: radius, myBubbleRadiusTR: radius, myBubbleRadiusBR: radius, myBubbleRadiusBL: radius,
      partnerBubbleRadiusTL: radius, partnerBubbleRadiusTR: radius, partnerBubbleRadiusBR: radius, partnerBubbleRadiusBL: radius,
      myBubbleOpacity: opacity, partnerBubbleOpacity: opacity,
      myBubbleBg: beautyState.colors.myBubbleBg, myBubbleColor: beautyState.colors.myBubbleColor,
      partnerBubbleBg: beautyState.colors.partnerBubbleBg, partnerBubbleColor: beautyState.colors.partnerBubbleColor
    };
    return !!window.MaoBubbleStyle?.apply('global','',vars,true);
  }

  async function mountChatBeauty() {
    const el = beautyElements();
    if (!el.page || el.page.dataset.r3Bound === '1') {
      if (el.page && el.page.dataset.r3Bound === '1') readBeautyConfig();
      return;
    }
    el.page.dataset.r3Bound = '1';
    el.save.onclick = null;
    setText(el.save, '[ SAVE ]');
    if (el.hint) el.hint.textContent = '保存后主动应用到聊天普通文字的颜色、透明度和圆角；原有全局配置（beauty_chat_global_v1）保留，恢复原稿不删除预设。';
    try {
      await loadModules(BEAUTY_MODULES);
    } catch (error) {
      setText(el.save, '[ LOAD ERROR ]');
      return;
    }
    if (!readBeautyConfig()) {
      setText(el.save, '[ LOAD ERROR ]');
      return;
    }
    el.radius.addEventListener('input', paintBeautyPreview);
    el.opacity.addEventListener('input', paintBeautyPreview);
    el.presets.addEventListener('click', event => {
      const chip = event.target.closest('.sub-chip');
      if (!chip) return;
      const name = chip.textContent.trim();
      if (!BEAUTY_PRESETS[name]) return;
      beautyState.preset = name;
      beautyState.colors = Object.assign({}, BEAUTY_PRESETS[name]);
      markBeautyPreset();
      paintBeautyPreview();
    });
    if (el.restore) el.restore.addEventListener('click', event => {
      event.preventDefault();
      if (window.MaoBubbleStyle?.clear('global')) { readBeautyConfig(); setText(el.save, '[ SAVE ]'); }
      else setText(el.save, '[ RETRY ]');
    });
    el.save.addEventListener('click', event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (saveBeautyConfig()) {
        if (el.restore) el.restore.disabled = false;
        setText(el.save, '[ SAVED ]');
        if (host && host.close) host.close();
      } else {
        setText(el.save, '[ RETRY ]');
      }
    }, true);
  }

  /* ------------------------------------------------------------------ */
  /* 10 二级：通话声音（音量接入 SoundSystem；硬件路由未接通）            */
  /* ------------------------------------------------------------------ */

  const CALL_AUDIO_INPUTS = [['default', '系统默认设备'], ['device-mic', '设备麦克风']];
  const CALL_AUDIO_OUTPUTS = [['default', '系统默认设备'], ['earpiece', '听筒'], ['speaker', '扬声器']];
  const callAudioState = { ready: false, bound: false, hostClose: null };

  function callAudioElements() {
    const page = byId('sub-call-audio');
    const selects = page ? page.querySelectorAll('.sub-row select') : [];
    return {
      page,
      input: selects[0] || null,
      output: selects[1] || null,
      volume: page ? page.querySelector('.sub-row input[type="range"]') : null,
      intro: page ? page.querySelector('.sub-intro') : null,
      save: byId('callAudioSave')
    };
  }

  function fillSelect(select, options, value) {
    if (!select) return;
    select.replaceChildren();
    options.forEach(([optionValue, label]) => select.appendChild(new Option(label, optionValue)));
    if (options.some(([optionValue]) => optionValue === value)) select.value = value;
  }

  function readCallAudio() {
    const el = callAudioElements();
    if (!el.page) return;
    let input = 'default';
    let output = 'default';
    let volume = 75;
    try {
      const savedInput = localStorage.getItem('call_audio_input');
      const savedOutput = localStorage.getItem('call_audio_output');
      const savedVolume = Number(localStorage.getItem('call_volume'));
      if (CALL_AUDIO_INPUTS.some(([value]) => value === savedInput)) input = savedInput;
      if (CALL_AUDIO_OUTPUTS.some(([value]) => value === savedOutput)) output = savedOutput;
      if (Number.isFinite(savedVolume) && localStorage.getItem('call_volume') != null) {
        volume = Math.max(0, Math.min(100, Math.round(savedVolume)));
      }
    } catch (error) {}
    fillSelect(el.input, CALL_AUDIO_INPUTS, input);
    fillSelect(el.output, CALL_AUDIO_OUTPUTS, output);
    if (el.volume) el.volume.value = String(volume);
    setText(el.intro, '通话输入、输出与音量偏好。当前网页通话为模拟通话，不采集麦克风/摄像头；设备输入/输出未接通系统硬件，仅保存偏好；通话音量已接入来电与提示音。');
  }

  function saveCallAudio() {
    const el = callAudioElements();
    if (!el.input || !el.output || !el.volume) return false;
    const volume = Math.max(0, Math.min(100, Math.round(Number(el.volume.value) || 0)));
    try {
      localStorage.setItem('call_audio_input', el.input.value);
      localStorage.setItem('call_audio_output', el.output.value);
      localStorage.setItem('call_volume', String(volume));
      return localStorage.getItem('call_audio_input') === el.input.value &&
        localStorage.getItem('call_audio_output') === el.output.value &&
        localStorage.getItem('call_volume') === String(volume);
    } catch (error) {
      return false;
    }
  }

  function mountCallAudio() {
    const el = callAudioElements();
    if (!el.page) return;
    if (!callAudioState.bound) {
      callAudioState.bound = true;
      el.save.onclick = null;
      el.save.addEventListener('click', event => {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (saveCallAudio()) {
          setText(el.save, '[ SAVED ]');
          if (callAudioState.hostClose) callAudioState.hostClose();
        } else {
          setText(el.save, '[ RETRY ]');
        }
      }, true);
    }
    setText(el.save, '[ SAVE ]');
    readCallAudio();
  }

  handlers['role-images'] = { open: mountRoleImages };
  handlers['chat-beauty'] = { open: mountChatBeauty };
  handlers['call-audio'] = { open: mountCallAudio, openContext: context => { callAudioState.hostClose = context && context.close; } };

  window.R3Subpages = {
    canHandle(id) { return Object.prototype.hasOwnProperty.call(handlers, id); },
    async open(id, context) {
      host = context || host;
      const handler = handlers[id];
      if (!handler) return false;
      if (handler.openContext) handler.openContext(context);
      if (id === 'call-audio') handler.open();
      else handler.open();
      return true;
    }
  };
})();