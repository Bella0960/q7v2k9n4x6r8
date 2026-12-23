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
    // Both signed composers call this only after the owner's post has been saved.
    // Older browsers must not spend a model request when the result cannot be safely recorded.
    async function replyToOwnerPublication(postId) {
        var scope = root.__MAO_ACCOUNT_SCOPE__;
        var storage = root.localStorage, phone = root.PhoneStorage, locks = root.navigator && root.navigator.locks;
        var empty = { comments: [], failures: [] };
        if (!postId || !scope || scope.ready !== true || !scope.accountId || !phone || !storage) return empty;
        postId = String(postId);
        var accountId = String(scope.accountId);
        function read() {
            var meta = root.document && root.document.querySelector('meta[name="mao-account-id"]');
            if (root.__MAO_ACCOUNT_SCOPE__ !== scope || scope.ready !== true ||
                String(scope.accountId) !== accountId || (meta && meta.content !== accountId)) return null;
            var list = JSON.parse(storage.getItem('moments') || '[]');
            if (!Array.isArray(list)) return null;
            var post = list.find(function (p) { return p && String(p.id) === postId; });
            var me = phone.getMyProfile() || {};
            if (!post || !post.authorId || !['me', String(me.id || 'me')].includes(String(post.authorId)) ||
                post.byAI === true || post.draft === true || post.isDraft === true || post.deletedInV21 ||
                ['draft', 'deleted', 'pending'].includes(post.status) ||
                !['public', 'friends', 'custom'].includes(post.visibility || 'public')) return null;
            var entries = Array.isArray(post.commentList) ? post.commentList :
                Array.isArray(post.comments) ? post.comments : [];
            return { list: list, post: post, comments: entries, name: me.nickname || '我' };
        }
        function allowed(state, id) {
            var post = state.post, v = post.visibility || 'public';
            // The existing composer treats local AI contacts as friends. A
            // custom audience is restricted to its stored formal role IDs.
            if (v === 'custom' && !(Array.isArray(post.visibleTo) && post.visibleTo.some(function (x) {
                return String(x) === id;
            }))) return false;
            var raw = JSON.parse(storage.getItem('v21_chat_settings_' + id) || '{}') || {};
            if (raw.blocked === true) return false;
            var mentioned = Array.isArray(post.mentions) && post.mentions.some(function (x) { return String(x) === id; });
            var setting = typeof raw.autoCommentMoments === 'boolean' ? raw.autoCommentMoments :
                storage.getItem('chat_auto_comment_' + id) === 'true';
            return mentioned || setting;
        }
        function already(state, id) {
            return state.comments.some(function (c) {
                return c && !c.replyToId && !c.replyToCommentId && String(c.roleId || c.authorId || '') === id;
            });
        }
        function body(state) {
            return String(state.post.content || state.post.text || '[图片动态]');
        }
        var initial = read();
        if (!initial) return empty;
        var ids = new Set();
        phone.getCharacters().forEach(function (role) {
            var id = String(role && role.id || '');
            if (id && allowed(initial, id) && !already(initial, id)) ids.add(id);
        });
        if (!ids.size) return empty;
        var config = phone.getApiConfig() || {};
        if (!String(config.apiKey || '').trim()) return { comments: [], failures: ['MISSING_API_KEY'] };
        if (!locks || typeof locks.request !== 'function' || !root.PhoneAPI) return { comments: [], failures: ['UNAVAILABLE'] };
        return locks.request('maomao:owner-moment-reply:' + JSON.stringify([accountId, postId]),
            { ifAvailable: true }, async function (lease) {
                if (!lease) return empty;
                for (var id of ids) {
                    var state = read();
                    if (!state || !allowed(state, id) || already(state, id)) continue;
                    var role = resolveRole(phone.getCharacters(), id);
                    if (!role) continue;
                    var content = body(state);
                    var persona = String(role.persona || role.prompt || role.description || '').trim().slice(0, 2500);
                    var tone = String(role.tone || '').trim().slice(0, 200);
                    try {
                        var reply = await root.PhoneAPI.complete({
                            apiConfig: config, timeoutMs: 15000,
                            usageContext:{feature:'moments',roleId:id},
                            system: '以角色「' + (role.name || '角色') + '」本人的身份，根据现有人设和原本说话方式评论这条动态。' +
                                (persona ? '\n角色人设：' + persona : '') + (tone ? '\n说话语气：' + tone : '') +
                                '\n只输出一条贴合动态的简短自然评论，不输出动作，不代替用户说话。',
                            user: '动态正文：' + content.slice(0, 800)
                        });
                        reply = String(reply || '').trim().replace(/^[“”"「」]+|[“”"「」]+$/g, '').slice(0, 160);
                        if (!reply) throw new Error('EMPTY_REPLY');
                        await locks.request('maomao-moments-ai-publish-v1', function () {
                            var latest = read(), currentRole = latest && resolveRole(phone.getCharacters(), id);
                            if (!latest || !currentRole || !allowed(latest, id) || already(latest, id) || body(latest) !== content) return;
                            var record = {
                                id: 'owner_moment_reply_' + encodeURIComponent(postId) + '_' + encodeURIComponent(id),
                                authorId: id, roleId: id,
                                authorName: currentRole.name || '角色', name: currentRole.name || '角色', author: currentRole.name || '角色',
                                avatar: currentRole.avatar || currentRole.avatarUrl || '', content: reply, text: reply,
                                time: Date.now(), byAI: true, replyToName: latest.name
                            };
                            latest.post.commentList = latest.comments.concat(record);
                            latest.post.comments = Array.isArray(latest.post.comments) ? latest.post.commentList.slice() : latest.post.commentList.length;
                            latest.post.commentsCount = latest.post.commentList.length;
                            storage.setItem('moments', JSON.stringify(latest.list));
                            var committed = read();
                            if (!committed || !committed.comments.some(function (c) { return c && c.id === record.id; })) throw new Error('SAVE_FAILED');
                            empty.comments.push(record);
                        });
                    } catch (error) {
                        if (read()) empty.failures.push(error && error.code === 'PROVIDER_QUOTA_EXHAUSTED' ?
                            'PROVIDER_QUOTA_EXHAUSTED' : 'ROLE_REPLY_FAILED');
                    }
                }
                return empty;
            });
    }
    function ownerReplyFailureText(result) {
        if (!result || !result.failures || !result.failures.length) return '';
        if (result.failures.includes('MISSING_API_KEY')) return '动态已发布；未配置聊天模型，角色暂未回评。';
        return result.comments.length ? '动态已发布；部分角色暂未回评。' : '动态已发布；角色暂未回评，请检查模型连接。';
    }
    root.MomentsChatAction = { requestsPost: requestsPost, resolveRole: resolveRole, postPrompt: postPrompt, parsePost: parsePost, parseNoPost: parseNoPost, autoEligible: autoEligible, autoPrompt: autoPrompt, extractAuto: extractAuto, stripAuto: stripAuto, publish: publish, publishLocked: publishLocked, replyToOwnerPublication: replyToOwnerPublication, ownerReplyFailureText: ownerReplyFailureText };
})(typeof window !== 'undefined' ? window : globalThis);
