// 用户身份面具（切换设定）：不同设定是不同的人，头像/昵称/人设/资料相互隔离
var MaskSystem = {
    MASKS_KEY: 'user_masks',
    ACTIVE_KEY: 'active_mask_id',

    getMasks: function () {
        try {
            var raw = localStorage.getItem(this.MASKS_KEY);
            if (raw) {
                var arr = JSON.parse(raw);
                if (Array.isArray(arr) && arr.length) return arr;
            }
        } catch (e) {}
        return [];
    },

    saveMasks: function (arr) {
        try { localStorage.setItem(this.MASKS_KEY, JSON.stringify(arr)); } catch (e) {}
    },

    getActiveId: function () {
        try { return localStorage.getItem(this.ACTIVE_KEY) || ''; } catch (e) { return ''; }
    },

    getActiveMask: function () {
        var id = this.getActiveId();
        var masks = this.getMasks();
        for (var i = 0; i < masks.length; i++) {
            if (String(masks[i].id) === String(id)) return masks[i];
        }
        return masks[0] || null;
    },

    _readProfile: function () {
        try {
            var profile = JSON.parse(localStorage.getItem('myProfile') || '{}');
            return profile && typeof profile === 'object' && !Array.isArray(profile) ? profile : {};
        } catch (e) { return {}; }
    },

    _str: function (value) {
        return String(value == null ? '' : value).trim();
    },

    _first: function (obj, keys) {
        if (!obj) return '';
        for (var i = 0; i < keys.length; i++) {
            var value = this._str(obj[keys[i]]);
            if (value) return value;
        }
        return '';
    },

    _hasAny: function (obj, keys) {
        if (!obj) return false;
        for (var i = 0; i < keys.length; i++) {
            if (Object.prototype.hasOwnProperty.call(obj, keys[i])) return true;
        }
        return false;
    },

    // 可以清空的身份字段：只要更靠前的规范字段显式存在（即使为空串）就以它为准，
    // 不再回退到旧别名，否则用户清空“本人设定/签名”后会被旧 persona/signature 复活。
    _ownedFirst: function (obj, keys) {
        if (!obj) return '';
        for (var i = 0; i < keys.length; i++) {
            if (Object.prototype.hasOwnProperty.call(obj, keys[i])) return this._str(obj[keys[i]]);
        }
        return '';
    },

    _maskIdentity: function (m) {
        m = m || {};
        var persona = this._ownedFirst(m, ['persona', 'about']);
        return {
            nickname: this._first(m, ['nickname', 'name']),
            avatar: this._str(m.avatar),
            about: persona,
            persona: persona,
            sign: this._ownedFirst(m, ['sign', 'signature', 'signatureText', 'bio']),
            gender: this._ownedFirst(m, ['gender', 'sex']),
            birthday: this._ownedFirst(m, ['birthday', 'dob']),
            region: this._ownedFirst(m, ['region']),
            cover: this._str(m.cover),
            age: this._str(m.age),
            hobbies: this._str(m.hobbies),
            likes: this._str(m.likes),
            dislikes: this._str(m.dislikes),
            wechatId: this._ownedFirst(m, ['wechatId', 'wechat_id'])
        };
    },

    _profileIdentity: function (p) {
        p = p || {};
        return {
            nickname: this._first(p, ['nickname', 'name']),
            avatar: this._first(p, ['avatar', 'avatarUrl', 'portrait']),
            about: this._ownedFirst(p, ['about', 'persona']),
            persona: this._ownedFirst(p, ['about', 'persona']),
            sign: this._ownedFirst(p, ['sign', 'signature', 'signatureText', 'bio']),
            gender: this._ownedFirst(p, ['gender', 'sex']),
            birthday: this._ownedFirst(p, ['birthday', 'dob']),
            region: this._ownedFirst(p, ['region']),
            cover: this._str(p.cover),
            age: this._str(p.age),
            hobbies: this._str(p.hobbies),
            likes: this._str(p.likes),
            dislikes: this._str(p.dislikes),
            wechatId: this._ownedFirst(p, ['wechatId', 'wechat_id'])
        };
    },

    _writeIdentityToMask: function (mask, identity) {
        if (!mask || !identity) return;
        mask.nickname = identity.nickname;
        mask.avatar = identity.avatar;
        mask.persona = identity.persona;
        mask.about = identity.persona;
        mask.sign = identity.sign;
        mask.bio = identity.sign;
        mask.signature = identity.sign;
        mask.signatureText = identity.sign;
        mask.gender = identity.gender;
        mask.sex = identity.gender;
        mask.birthday = identity.birthday;
        mask.dob = identity.birthday;
        mask.region = identity.region || '';
        mask.cover = identity.cover;
        mask.age = identity.age;
        mask.hobbies = identity.hobbies;
        mask.likes = identity.likes;
        mask.dislikes = identity.dislikes;
        mask.wechatId = identity.wechatId;
        mask.wechat_id = identity.wechatId;
    },

    _writeIdentityToProfile: function (profile, identity) {
        if (!profile || !identity) return profile;
        profile.nickname = identity.nickname;
        profile.name = identity.nickname;
        profile.avatar = identity.avatar;
        if (identity.avatar) {
            profile.avatarUrl = identity.avatar;
            profile.portrait = identity.avatar;
        } else {
            delete profile.avatarUrl;
            delete profile.portrait;
        }
        profile.about = identity.persona;
        profile.persona = identity.persona;
        profile.sign = identity.sign;
        profile.signature = identity.sign;
        profile.signatureText = identity.sign;
        profile.bio = identity.sign;
        profile.gender = identity.gender;
        profile.sex = identity.gender;
        profile.birthday = identity.birthday;
        profile.dob = identity.birthday;
        profile.region = identity.region || '';
        profile.cover = identity.cover;
        profile.age = identity.age;
        profile.hobbies = identity.hobbies;
        profile.likes = identity.likes;
        profile.dislikes = identity.dislikes;
        profile.wechatId = identity.wechatId;
        profile.wechat_id = identity.wechatId;
        return profile;
    },

    // 首次使用：从现有 myProfile 生成默认面具（名称不写死，用昵称），并迁移旧资料字段
    ensureDefault: function () {
        var masks = this.getMasks();
        var profile = this._readProfile();
        if (masks.length) {
            var changed = false;
            if (masks.length === 1 && masks[0].name === '日常小桃') {
                var migratedName = this._first(profile, ['nickname', 'name', 'wechatId']) || '我的设定';
                masks[0].name = migratedName;
                changed = true;
            }
            // 旧版默认面具只保存了头像/昵称/人设；补齐已有资料，不覆盖面具里已有的明确值。
            if (masks.length === 1) {
                var m = masks[0];
                var identity = this._maskIdentity(m);
                var profileIdentity = this._profileIdentity(profile);
                if (!identity.nickname && profileIdentity.nickname) { m.nickname = profileIdentity.nickname; changed = true; }
                if (!identity.avatar && profileIdentity.avatar) { m.avatar = profileIdentity.avatar; changed = true; }
                if (!identity.persona && !Object.prototype.hasOwnProperty.call(m, 'persona') && profileIdentity.persona) {
                    m.persona = profileIdentity.persona; changed = true;
                }
                if (!this._hasAny(m, ['sign', 'signature', 'signatureText', 'bio']) && profileIdentity.sign) {
                    m.sign = profileIdentity.sign; changed = true;
                }
                if (!this._hasAny(m, ['gender', 'sex']) && profileIdentity.gender) { m.gender = profileIdentity.gender; changed = true; }
                if (!this._hasAny(m, ['birthday', 'dob']) && profileIdentity.birthday) { m.birthday = profileIdentity.birthday; changed = true; }
                if (!this._hasAny(m, ['region']) && profileIdentity.region) { m.region = profileIdentity.region; changed = true; }
                if (!this._str(m.cover) && profileIdentity.cover) { m.cover = profileIdentity.cover; changed = true; }
                if (!this._str(m.age) && profileIdentity.age) { m.age = profileIdentity.age; changed = true; }
                if (!this._str(m.hobbies) && profileIdentity.hobbies) { m.hobbies = profileIdentity.hobbies; changed = true; }
                if (!this._str(m.likes) && profileIdentity.likes) { m.likes = profileIdentity.likes; changed = true; }
                if (!this._str(m.dislikes) && profileIdentity.dislikes) { m.dislikes = profileIdentity.dislikes; changed = true; }
                if (!this._first(m, ['wechatId', 'wechat_id']) && profileIdentity.wechatId) { m.wechatId = profileIdentity.wechatId; changed = true; }
            }
            if (changed) this.saveMasks(masks);
            var activeId = this.getActiveId();
            var hasActive = false;
            for (var k = 0; k < masks.length; k++) if (String(masks[k].id) === String(activeId)) { hasActive = true; break; }
            if (!hasActive) { try { localStorage.setItem(this.ACTIVE_KEY, masks[0].id); } catch (e) {} }
            return masks;
        }
        var nick = this._first(profile, ['nickname', 'name']) || '未命名';
        var m = {
            id: 'mask_default_' + Date.now(),
            name: this._first(profile, ['nickname', 'name']) || '我的设定'
        };
        this._writeIdentityToMask(m, this._profileIdentity(profile));
        if (!m.nickname) m.nickname = nick;
        this.saveMasks([m]);
        try { localStorage.setItem(this.ACTIVE_KEY, m.id); } catch (e) {}
        return [m];
    },

    // 有效身份：多面具时以当前激活面具为准；单面具时以 myProfile 为准并回退到面具。
    // 不写存储，供运行时、渲染与生成请求读取同一份当前身份。
    getActiveIdentity: function (baseProfile) {
        var profile = baseProfile && typeof baseProfile === 'object' ? baseProfile : this._readProfile();
        var masks = this.getMasks();
        var active = null;
        if (masks.length) {
            var activeId = this.getActiveId();
            for (var i = 0; i < masks.length; i++) {
                if (String(masks[i].id) === String(activeId)) { active = masks[i]; break; }
            }
            if (!active) active = masks[0];
        }
        if (!active) return { profile: profile, maskId: '', maskName: '', masked: false };
        var maskId = this._str(active.id), maskName = this._str(active.name);
        if (masks.length > 1) {
            var identity = this._maskIdentity(active);
            var mergedMulti = Object.assign({}, profile);
            this._writeIdentityToProfile(mergedMulti, identity);
            return { profile: mergedMulti, maskId: maskId, maskName: maskName, masked: true };
        }
        var merged = Object.assign({}, profile);
        var mi = this._maskIdentity(active);
        var pi = this._profileIdentity(profile);
        var choose = function (hasProfile, profileValue, maskValue) {
            return hasProfile ? profileValue : maskValue;
        };
        var resolved = {
            nickname: choose(this._hasAny(profile, ['nickname', 'name']), pi.nickname, mi.nickname),
            avatar: choose(this._hasAny(profile, ['avatar', 'avatarUrl', 'portrait']), pi.avatar, mi.avatar),
            persona: choose(this._hasAny(profile, ['about', 'persona']), pi.persona, mi.persona),
            about: choose(this._hasAny(profile, ['about', 'persona']), pi.persona, mi.persona),
            sign: choose(this._hasAny(profile, ['sign', 'signature', 'signatureText', 'bio']), pi.sign, mi.sign),
            gender: choose(this._hasAny(profile, ['gender', 'sex']), pi.gender, mi.gender),
            birthday: choose(this._hasAny(profile, ['birthday', 'dob']), pi.birthday, mi.birthday),
            region: choose(this._hasAny(profile, ['region']), pi.region, mi.region),
            cover: choose(Object.prototype.hasOwnProperty.call(profile, 'cover'), pi.cover, mi.cover),
            age: choose(Object.prototype.hasOwnProperty.call(profile, 'age'), pi.age, mi.age),
            hobbies: choose(Object.prototype.hasOwnProperty.call(profile, 'hobbies'), pi.hobbies, mi.hobbies),
            likes: choose(Object.prototype.hasOwnProperty.call(profile, 'likes'), pi.likes, mi.likes),
            dislikes: choose(Object.prototype.hasOwnProperty.call(profile, 'dislikes'), pi.dislikes, mi.dislikes),
            wechatId: choose(this._hasAny(profile, ['wechatId', 'wechat_id']), pi.wechatId, mi.wechatId)
        };
        this._writeIdentityToProfile(merged, resolved);
        return { profile: merged, maskId: maskId, maskName: maskName, masked: true };
    },

    getEffectiveProfile: function (baseProfile) {
        return this.getActiveIdentity(baseProfile).profile;
    },

    _writeCheckedIdentity: function (entries) {
        var previous = [];
        try {
            for (var i = 0; i < entries.length; i++) {
                var entry = entries[i];
                previous.push([entry[0], localStorage.getItem(entry[0])]);
                localStorage.setItem(entry[0], entry[1]);
                if (localStorage.getItem(entry[0]) !== entry[1]) throw new Error('identity write failed');
            }
            return true;
        } catch (_) {
            previous.reverse().forEach(function (entry) {
                try {
                    if (localStorage.getItem(entry[0]) === entry[1]) return;
                    if (entry[1] === null) localStorage.removeItem(entry[0]);
                    else localStorage.setItem(entry[0], entry[1]);
                } catch (_) {}
            });
            return false;
        }
    },

    // Add an independent identity without switching the active mask. Preserve
    // the visible single-mask profile before multi-mask precedence takes effect.
    addMask: function (label) {
        var name = this._str(label);
        if (!name || name.length > 20) return null;
        this.ensureDefault();
        var masks = this.getMasks();
        if (!masks.length) return null;
        if (masks.length === 1) {
            var effective = this.getActiveIdentity().profile;
            this._writeIdentityToMask(masks[0], this._profileIdentity(effective));
        }
        var now = Date.now();
        var id = 'mask_' + now, suffix = 0;
        while (masks.some(function (m) { return String(m.id) === id; })) id = 'mask_' + now + '_' + (++suffix);
        masks.push({id: id, name: name, nickname: name, persona: '', about: '', avatar: '', cover: '', updatedAt: now});
        return this._writeCheckedIdentity([[this.MASKS_KEY, JSON.stringify(masks)]]) ? id : null;
    },

    // The consolidated editor commits all profile aliases and the selected
    // definition with one checked transaction. Never silently fall back to a
    // different mask or reuse a stale draft after another tab changes identity.
    savePersonalRecord: function (patch, targetId, expectedActive, expectedProfile, expectedTargetUpdatedAt) {
        if(String(this.getActiveId())!==String(expectedActive)||String(targetId)!==String(expectedActive)||localStorage.getItem('myProfile')!==expectedProfile)return false;
        var masks=this.getMasks(),index=masks.findIndex(function(m){return String(m.id)===String(targetId);});
        if(index<0||String(masks[index].updatedAt||'')!==String(expectedTargetUpdatedAt||''))return false;
        var next=Object.assign({},this._readProfile(),patch),target=Object.assign({},masks[index]);
        var identity=this._profileIdentity(next);
        if(!identity.nickname||identity.nickname.length>30||identity.persona.length>3000||identity.wechatId.length>30)return false;
        this._writeIdentityToMask(target,identity);this._writeIdentityToProfile(next,identity);
        if(!target.name||target.name==='我的设定'||target.name==='未命名')target.name=identity.nickname;
        target.updatedAt=Date.now();next.updatedAt=new Date().toISOString();masks[index]=target;
        return this._writeCheckedIdentity([[this.MASKS_KEY,JSON.stringify(masks)],['myProfile',JSON.stringify(next)],[this.ACTIVE_KEY,String(target.id)]]);
    },

    addMaskDefinition: function (patch) {
        var name=this._str(patch.name),nickname=this._str(patch.nickname),persona=this._str(patch.persona);
        if(!name||name.length>20||!nickname||nickname.length>30||persona.length>3000)return null;
        this.ensureDefault();var masks=this.getMasks();if(!masks.length)return null;
        if(masks.length===1)this._writeIdentityToMask(masks[0],this._profileIdentity(this.getActiveIdentity().profile));
        var now=Date.now(),id='mask_'+now,suffix=0;
        while(masks.some(function(m){return String(m.id)===id;}))id='mask_'+now+'_'+(++suffix);
        masks.push({id:id,name:name,nickname:nickname,persona:persona,about:persona,avatar:String(patch.avatar||''),cover:'',updatedAt:now});
        return this._writeCheckedIdentity([[this.MASKS_KEY,JSON.stringify(masks)]])?id:null;
    },

    // Manage definitions without touching unrelated identities or histories.
    // The default identity and the currently active identity cannot be deleted here.
    updateMaskDefinition: function (id, patch, expectedUpdatedAt) {
        var masks=this.getMasks(), index=masks.findIndex(function(m){return String(m.id)===String(id);});
        if(index<0||String(masks[index].updatedAt||'')!==String(expectedUpdatedAt||''))return false;
        var m=masks[index], name=this._str(patch.name), nickname=this._str(patch.nickname), persona=this._str(patch.persona);
        if(!name||name.length>20||!nickname||nickname.length>30||persona.length>3000)return false;
        var next=Object.assign({},m,{name:name,nickname:nickname,persona:persona,about:persona,avatar:String(patch.avatar||''),updatedAt:Date.now()});
        masks[index]=next;
        var entries=[[this.MASKS_KEY,JSON.stringify(masks)]];
        if(String(this.getActiveId())===String(id)){
            var profile=this._readProfile();Object.assign(profile,{nickname:nickname,name:nickname,about:persona,persona:persona,avatar:next.avatar,avatarUrl:next.avatar,portrait:next.avatar,updatedAt:new Date().toISOString()});
            entries.push(['myProfile',JSON.stringify(profile)]);
        }
        return this._writeCheckedIdentity(entries);
    },
    removeInactiveMaskDefinition: function(id, expectedUpdatedAt) {
        var masks=this.getMasks(), index=masks.findIndex(function(m){return String(m.id)===String(id);});
        if(index<=0||masks.length<=1||String((typeof window!=='undefined'&&window.__MAO_ACCOUNT_SCOPE__?.legacyMaskId)||'')===String(id)||String(this.getActiveId())===String(id)||String(masks[index].updatedAt||'')!==String(expectedUpdatedAt||''))return false;
        var next=masks.filter(function(m){return String(m.id)!==String(id);});
        return this._writeCheckedIdentity([[this.MASKS_KEY,JSON.stringify(next)]]);
    },

    // Capture the owner before the file reader starts. Never replay a late
    // result against a different profile, mask partition or changed library.
    captureMediaOwner: function () {
        try {
            var scope = window.__MAO_ACCOUNT_SCOPE__;
            if (scope && (!scope.ready || !scope.isCurrentMask?.())) return null;
            return {scope:scope, id:localStorage.getItem(this.ACTIVE_KEY),
                masks:localStorage.getItem(this.MASKS_KEY), profile:localStorage.getItem('myProfile')};
        } catch (_) { return null; }
    },

    saveActiveMedia: function (owner, field, value) {
        if (!owner || !['avatar','cover'].includes(field) || !/^data:image\/jpeg;base64,/.test(value)) return false;
        try {
            var current = this.captureMediaOwner();
            if (!current || current.scope !== owner.scope || current.id !== owner.id ||
                current.masks !== owner.masks || current.profile !== owner.profile) return false;
            var masks = owner.masks === null ? [] : JSON.parse(owner.masks);
            var profile = owner.profile === null ? {} : JSON.parse(owner.profile);
            if (!Array.isArray(masks) || !profile || typeof profile !== 'object' || Array.isArray(profile)) return false;
            var entries = [];
            if (masks.length || owner.id || owner.scope?.maskId) {
                var id = owner.id || (masks.length === 1 && masks[0]?.id);
                if (!id || (owner.scope?.maskId && String(id) !== String(owner.scope.maskId))) return false;
                var matches = masks.filter(m=>m && String(m.id)===String(id));
                if (matches.length !== 1) return false;
                matches[0][field] = value;
                matches[0].updatedAt = Date.now();
                entries.push([this.MASKS_KEY, JSON.stringify(masks)]);
            }
            profile[field] = value;
            if (field === 'avatar') profile.avatarUrl = profile.portrait = value;
            profile.updatedAt = new Date().toISOString();
            entries.push(['myProfile',JSON.stringify(profile)]);
            return this._writeCheckedIdentity(entries);
        } catch (_) { return false; }
    },

    // Edit only persona aliases for the identity that opened the editor.
    // This keeps other masks, photos and profile fields intact, including empty persona.
    saveActivePersona: function (text, expectedId, expectedPersona) {
        var next = typeof text === 'string' ? text.trim() : '';
        if (typeof text !== 'string' || next.length > 3000) return false;
        var profile = this._readProfile();
        var identity = this.getActiveIdentity(profile);
        if (String(expectedId || '') !== identity.maskId ||
            String(expectedPersona || '') !== this._profileIdentity(identity.profile).persona) return false;
        var masks = this.getMasks();
        var changes = [];
        if (identity.maskId) {
            var index = masks.findIndex(function (m) { return m && String(m.id) === identity.maskId; });
            if (index < 0) return false;
            masks[index] = Object.assign({}, masks[index], { persona: next, about: next, updatedAt: Date.now() });
            changes.push([this.MASKS_KEY, JSON.stringify(masks)]);
        }
        profile = Object.assign({}, profile, { about: next, persona: next, updatedAt: new Date().toISOString() });
        changes.push(['myProfile', JSON.stringify(profile)]);
        return this._writeCheckedIdentity(changes);
    },

    // 切换：把目标面具的完整身份资料写入 myProfile，并清理上一面具遗留字段
    applyMask: function (id, confirmedLegacyOwnerId) {
        var scope = typeof window !== 'undefined' && window.__MAO_ACCOUNT_SCOPE__;
        if (scope?.ready && String(this.getActiveId()) !== String(id)) {
            return typeof scope.switchMaskPartition === 'function' &&
                scope.switchMaskPartition(String(id), String(this.getActiveId()), confirmedLegacyOwnerId);
        }
        var masks = this.getMasks();
        var target = null;
        for (var i = 0; i < masks.length; i++) {
            if (String(masks[i].id) === String(id)) { target = masks[i]; break; }
        }
        if (!target) return false;
        var profile = this._readProfile();
        this._writeIdentityToProfile(profile, this._maskIdentity(target));
        profile.updatedAt = new Date().toISOString();
        return this._writeCheckedIdentity([['myProfile', JSON.stringify(profile)], [this.ACTIVE_KEY, String(target.id)]]);
    },

    // 现有编辑入口保存 myProfile 后，同步到当前激活面具，避免旧面具人设覆盖新设定。
    syncActiveFromProfile: function (profile) {
        var masks = this.getMasks();
        if (!masks.length) return false;
        var activeId = this.getActiveId();
        var target = null;
        for (var i = 0; i < masks.length; i++) {
            if (String(masks[i].id) === String(activeId)) { target = masks[i]; break; }
        }
        if (!target) target = masks[0];
        if (!target) return false;
        var source = profile && typeof profile === 'object' ? profile : this._readProfile();
        this._writeIdentityToMask(target, this._profileIdentity(source));
        target.updatedAt = Date.now();
        this.saveMasks(masks);
        try { localStorage.setItem(this.ACTIVE_KEY, target.id); } catch (e) {}
        return true;
    },

    syncActiveFromMask: function () {
        var active = this.getActiveMask();
        if (!active) return false;
        return this.applyMask(active.id);
    },

    removeMask: function (id) {
        var scope = typeof window !== 'undefined' && window.__MAO_ACCOUNT_SCOPE__;
        if (scope?.ready) {
            var candidate=this.getMasks().find(function(m){return String(m.id)===String(id);});
            return !!candidate && this.removeInactiveMaskDefinition(id,candidate.updatedAt||'');
        }
        var masks = this.getMasks();
        if (masks.length <= 1) return false; // 至少保留 1 个
        var next = [];
        for (var i = 0; i < masks.length; i++) {
            if (String(masks[i].id) !== String(id)) next.push(masks[i]);
        }
        this.saveMasks(next);
        // 删的是当前在用的，切到第一个
        if (String(this.getActiveId()) === String(id) && next.length) {
            this.applyMask(next[0].id);
        }
        return true;
    }
};