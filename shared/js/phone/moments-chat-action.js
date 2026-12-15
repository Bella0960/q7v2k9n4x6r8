/* Explicit single-chat Moments action; no extra model request. */
(function (root) {
    'use strict';
    // Conservative gate for the latest user message; the model decides the meaning
    // of less rigid requests. Old chat history alone never authorizes a post.
    function requestsPost(value) {
        var text = String(value || '').trim();
        if (!text || text.length > 240 ||
            /不要|别发|不许|不用|不能发|不想|怎么|如何|为什么|有没有|能不能不|取消|教程|什么是|如果|假如|是否发过|发过|发了吗|了吗|了没|没有发|发不发|不发|别再|他说|她说|引用|转述|翻译/.test(text)) return false;
        if (/^[「『“"'《]/.test(text)) return false;
        // The owner uses this short imperative to request a Moments post.
        // Explicit forum requests remain a different domain.
        if (!/论坛|社区|贴吧|替我|帮我|我(?:想|要|准备|打算|刚|已经)发/.test(text) &&
            /^(?:请(?:你)?|麻烦你|你)(?:现在|先|再|赶紧|去|自己)*发(?:个|一条|一篇|一个)帖子(?:吧|好吗|可以吗|给我看看)?[。！!？?]?$/.test(text)) return true;
        return /(?:发|发表|发布|更新|晒|分享|写).{0,35}(?:朋友圈|动态)|(?:朋友圈|动态).{0,35}(?:发|发表|发布|更新|晒|分享|写)/.test(text) &&
            /^(?:你|请|麻烦|帮|可以|能不能|能|现在|今天|那|要不|快|给|再|就|也|先|主动|自动|去|自己|赶紧|想|让|发|更新|晒|分享|写|朋友圈|动态|把)/.test(text) &&
            !/发朋友圈不太好|我(?:想|要|准备|打算|刚|已经)发|替我发|帮我发我自己的|别人的朋友圈/.test(text);
    }
    function resolveRole(roles, id) {
        if (id == null || String(id) === '') return null;
        return Array.isArray(roles) && roles.find(function (item) {
            return item && item.id != null && String(item.id) === String(id);
        }) || null;
    }
    // Interim fail-closed gate for comment generation. Old custom visibility
    // was populated from @mentions; that is NOT reliable audience authorization.
    // Do not rewrite saved posts or infer access from names or mention IDs.
    // Publication-time snapshot: new contacts do not gain old restricted posts.
    function buildAudience(mode, selectedIds, roles) {
        var ids = Array.isArray(roles) ? roles.filter(function (r) {
            return r && r.id != null && String(r.id).trim();
        }).map(function (r) { return String(r.id); }) : [];
        var counts = new Map();
        ids.forEach(function (id) { counts.set(id, (counts.get(id) || 0) + 1); });
        ids = ids.filter(function (id) { return counts.get(id) === 1; });
        var selected = Array.isArray(selectedIds) ? new Set(selectedIds.map(String)) : new Set();
        if (mode === 'public' || mode === 'private') return { visibility:mode, visibleTo:[], audienceVersion:1, audienceMode:mode };
        if (mode === 'friends') return { visibility:'friends', visibleTo:ids, audienceVersion:1, audienceMode:mode };
        if (mode === 'custom' || mode === 'except') return {
            visibility:'custom', visibleTo:ids.filter(function (id) {
                return mode === 'custom' ? selected.has(id) : !selected.has(id);
            }), audienceVersion:1, audienceMode:mode
        };
        return null;
    }
    function canRoleComment(post, roleId, options) {
        options = options || {};
        if (!post || typeof post !== 'object' || roleId == null || !String(roleId)) return false;
        var id = String(roleId);
        if (!Array.isArray(options.roles) || options.roles.filter(function (r) {
            return r && r.id != null && String(r.id) === id;
        }).length !== 1) return false;
        if (post.deleted || post.deletedAt || post.revoked || post.revokedAt ||
            post.retracted || post.retractedAt || post.active === false ||
            (post.accountId != null && post.accountId !== options.accountId)) return false;
        if (post.revokedIds != null && (!Array.isArray(post.revokedIds) || post.revokedIds.map(String).includes(id))) return false;
        if (post.visibility === 'public') return true;
        if (post.visibility === 'private') return false;
        if (post.audienceVersion != null) {
            if (post.audienceVersion !== 1 || !['custom','friends'].includes(post.visibility) ||
                !Array.isArray(post.visibleTo) || !post.visibleTo.every(function (v) { return typeof v === 'string' && v.length > 0; })) return false;
            return post.visibleTo.includes(id);
        }
        if (post.visibility !== 'friends') return false;
        var author = String(post.authorId == null ? '' : post.authorId);
        // The current user's saved contacts can see the user's friends-only post.
        // For role-authored friends-only posts no role-to-role friendship is inferred.
        return !!author && (author === 'me' || author === String(options.ownerId || 'me') || author === id);
    }
    // Use canonical saved role fields; never substitute another role's dossier.
    function getRoleProfile(roles, roleId) {
        var id = roleId == null ? '' : String(roleId);
        if (!id || !Array.isArray(roles)) return null;
        var matches = roles.filter(function (role) { return role && role.id != null && String(role.id) === id; });
        if (matches.length !== 1) return null;
        var role = matches[0];
        var first = function (values) {
            var value = values.find(function (v) { return typeof v === 'string' && v.trim(); });
            return value ? value.trim() : '';
        };
        return { id:id, name:String(role.name || '角色'), persona:first([role.persona, role.prompt, role.description]),
            tone:first([role.tone, role.speechStyle, role.speech]) };
    }
    function postPrompt() {
        return '【朋友圈发布动作】只判断本轮最新用户消息。只有用户确实要求当前虚构角色以自己的身份现在发朋友圈时，输出且只输出一条 [朋友圈动态:动态正文]。可以按用户明确提出的主题结合角色生活设定写自然正文，最多120字。不能发布用户本人或其他角色的内容，不要复制私聊原文、现实个人信息、地址、联系方式、密钥或其他动作标记。如果用户是在询问、讨论、转述、否定发布或并未明确授权当前角色发帖，输出且只输出 [不发布朋友圈:自然聊天回复]。绝不要在真正写入之前声称发布成功。';
    }
    function parseNoPost(value) {
        var match = String(value || '').trim().match(/^\[不发布朋友圈[:：]\s*([^\[\]\r\n]{1,200})\s*\]$/);
        return match ? match[1].trim() : '';
    }
    function parsePost(value) {
        var text = String(value || '').trim();
        var match = text.match(/^\[朋友圈动态[:：]\s*([^\[\]\r\n]{1,200})\s*\]$/);
        return match ? match[1].trim() : '';
    }
    function publish(opts) {
        if (!opts || !opts.roleId || !opts.requestId || typeof opts.content !== 'string' ||
            !opts.content.trim() || opts.content.length > 200) throw new Error('缺少或非法发布信息');
        var roleId = String(opts.roleId);
        var storage = opts.storage;
        if (typeof opts.canPublish === 'function' && !opts.canPublish()) throw new Error('发布上下文已变化');
        var role = resolveRole(opts.getCharacters(), roleId);
        if (!role) throw new Error('角色已不存在');
        var source = opts.source === 'menu' ? 'menu' : (opts.source === 'auto' ? 'auto' : 'chat');
        var id = 'm_' + source + '_' + encodeURIComponent(roleId) + '_' + encodeURIComponent(String(opts.requestId));
        var list = JSON.parse(storage.getItem('moments') || '[]');
        if (!Array.isArray(list)) throw new Error('动态数据格式异常');
        var existing = list.find(function (post) { return post && post.id === id; });
        if (existing) {
            if (String(existing.authorId) !== roleId) throw new Error('发布者校验失败');
            return existing;
        }
        if (source === 'auto' && !autoEligible(storage, roleId, Date.now())) throw new Error('自动发动态已关闭或仍在冷却中');
        var post = {
            id: id, authorId: roleId, author: role.name || '角色', avatar: role.avatar || '',
            content: opts.content, image: '', time: Date.now(), likes: 0, liked: false,
            comments: 0, commentList: [], byAI: true, visibility: 'public'
        };
        storage.setItem('moments', JSON.stringify([post].concat(list)));
        var saved = JSON.parse(storage.getItem('moments') || '[]');
        if (!Array.isArray(saved) || !saved.some(function (item) {
            return item && item.id === id && String(item.authorId) === roleId && item.content === post.content;
        })) throw new Error('动态保存校验失败');
        return post;
    }
    function publishLocked(opts) {
        var locks = root.navigator && root.navigator.locks;
        if (locks && typeof locks.request === 'function') {
            return locks.request('maomao-moments-ai-publish-v1', function () { return publish(opts); });
        }
        // Automatic writes must not race across tabs on older browsers.
        if (opts && opts.source === 'auto') return Promise.reject(new Error('当前浏览器不支持安全的自动发布'));
        return Promise.resolve().then(function () { return publish(opts); });
    }
    // The opt-in can be revoked while the model is generating. Never pay
    // for a separate automatic post, and limit it to one per rolling 24 hours.
    function autoEligible(storage, roleId, now) {
        try {
            if (!roleId || JSON.parse(storage.getItem('chat_auto_moment_' + roleId) || 'false') !== true) return false;
            var raw = storage.getItem('moments');
            var list = JSON.parse(raw || '[]');
            if (!Array.isArray(list)) return false;
            var cutoff = now - 24 * 60 * 60 * 1000;
            return !list.some(function (post) {
                return post && String(post.authorId) === String(roleId) && post.byAI === true &&
                    Number(post.time) >= cutoff;
            });
        } catch (error) { return false; }
    }
    function autoPrompt() {
        return '【可选朋友圈自主发布】当前虚构角色已开启自动发动态。如果本轮有自然的、适合分享的角色日常，保持正常聊天回复，并在最后另起一行添加 [自主朋友圈:独立动态正文]，最多120字。没有合适内容就正常聊天，不添加标记。不得发布用户或其他角色的私聊、现实资料、地址、联系方式、密钥，不得声称已经发出。不要把聊天中的私人内容改写为公开动态，不要强行编造事件。';
    }
    function extractAuto(value) {
        var text = String(value || '');
        var pattern = /\[自主朋友圈[:：]\s*([^\[\]\r\n]{1,200})\s*\]/g;
        var matches = Array.from(text.matchAll(pattern));
        var content = matches.length === 1 && !text.slice(matches[0].index + matches[0][0].length).trim()
            ? matches[0][1].trim() : '';
        return { text: stripAuto(text).trim(), content: content };
    }
    function stripAuto(value) {
        var text = String(value || '').replace(/\[(?:自主朋友圈|朋友圈动态|不发布朋友圈)[:：][^\]]*(?:\]|$)/g, '');
        var tail = text.lastIndexOf('[');
        if (tail >= 0) {
            var prefix = text.slice(tail + 1);
            if (['自主朋友圈','朋友圈动态','不发布朋友圈'].some(function (marker) {
                return marker.indexOf(prefix) === 0;
            })) text = text.slice(0, tail);
        }
        return text;
    }
    root.MomentsChatAction = { requestsPost: requestsPost, resolveRole: resolveRole, canRoleComment: canRoleComment, buildAudience: buildAudience, getRoleProfile: getRoleProfile, postPrompt: postPrompt, parsePost: parsePost, parseNoPost: parseNoPost, autoEligible: autoEligible, autoPrompt: autoPrompt, extractAuto: extractAuto, stripAuto: stripAuto, publish: publish, publishLocked: publishLocked };
})(typeof window !== 'undefined' ? window : globalThis);
