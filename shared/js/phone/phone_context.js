/* ============================================================
 * phone_context.js  —  统一角色上下文构建
 *
 * 职责：
 *   buildPhoneRoleContext(contactId, currentAppId)
 *   拼成一段标准 prompt 输入：
 *     【角色人设】
 *     【世界书】
 *     【长期记忆】
 *     【近期聊天】
 *     【当前设备时间】
 *
 * 依赖 phone_storage.js。被 phone_engine / 各 App 调用。
 * ============================================================ */

(function (global) {
    'use strict';

    var Storage = global.PhoneStorage;
    var NS = global.PhoneContext = {};

    var PROMPT_LIMIT = 24000;

    // Required sections are never truncated. Optional context gets the remaining
    // space after the task, schema, and identity have been accounted for.
    NS.budgetPrompt = function (required, optional) {
        var fixed = Array.from(required);
        if (fixed.length > PROMPT_LIMIT) {
            return {ok: false, code: 'REQUIRED_PROMPT_TOO_LONG'};
        }
        var available = PROMPT_LIMIT - fixed.length;
        var parts = Array.from(optional || '');
        var kept = Math.min(parts.length, available);
        return {ok: true, text: parts.slice(0, kept).join('') + required,
            budget: {limit: PROMPT_LIMIT, required: fixed.length, optional: kept,
                truncated: parts.length - kept}};
    };

    function currentAccount() {
        var identity = global.document?.querySelector?.('meta[name="mao-account-id"]')?.content;
        var scope = global.__MAO_ACCOUNT_SCOPE__;
        return identity && scope?.ready === true && scope.accountId === identity
            ? identity : null;
    }

    function walletKey(accountId, roleId) {
        return 'phone_wallet_context:' + JSON.stringify([accountId, roleId]);
    }

    NS.setWalletContextPermission = function (roleId, enabled) {
        var account = currentAccount();
        if (!account || typeof roleId !== 'string' || typeof enabled !== 'boolean' ||
            !findCharacter(roleId)) return false;
        try {
            var key = walletKey(account, roleId);
            var value = JSON.stringify({accountId: account, roleId: roleId, enabled: enabled});
            global.localStorage.setItem(key, value);
            return currentAccount() === account && global.localStorage.getItem(key) === value;
        } catch (_) { return false; }
    };

    NS.getWalletContextPermission = function (roleId) {
        var account = currentAccount();
        try {
            if (!account || !findCharacter(roleId)) return null;
            var raw = global.localStorage.getItem(walletKey(account, roleId));
            if (raw === null) return false;
            var grant = JSON.parse(raw);
            return grant?.accountId === account && grant.roleId === roleId &&
                typeof grant.enabled === 'boolean' ? grant.enabled : null;
        } catch (_) { return null; }
    };

    NS.checkFinalMessages = function (messages, requestFields) {
        var text = 0;
        var imageBytes = 0;
        function count(value) {
            if (typeof value !== 'string') return false;
            text += Array.from(value).length;
            return true;
        }
        if (!Array.isArray(messages) || !messages.length) return {ok:false,code:'INVALID_MESSAGES'};
        for (var message of messages) {
            if (!message || !count(message.role)) return {ok:false,code:'INVALID_MESSAGES'};
            if (count(message.content)) continue;
            if (!Array.isArray(message.content)) return {ok:false,code:'INVALID_MESSAGES'};
            for (var part of message.content) {
                if (part?.type === 'text' && count(part.text)) continue;
                var url = part?.image_url?.url;
                if (part?.type !== 'image_url' || typeof url !== 'string') return {ok:false,code:'INVALID_MESSAGES'};
                if (url.startsWith('data:')) imageBytes += new TextEncoder().encode(url).length;
                else count(url);
            }
        }
        var bytes = new TextEncoder().encode(JSON.stringify(requestFields ? {...requestFields, messages:messages} : messages)).length;
        return {ok:text <= PROMPT_LIMIT && imageBytes <= 4 * 1024 * 1024 && bytes <= 5 * 1024 * 1024,
            code:'FINAL_PAYLOAD_BUDGET', text:text, imageBytes:imageBytes, bytes:bytes};
    };

    NS.fitChatMessages = function (messages, requestFields) {
        var result = NS.checkFinalMessages(messages, requestFields);
        if (result.ok || result.code !== 'FINAL_PAYLOAD_BUDGET') return result;
        // Keep the system contract and entire most recent turn. Only discard
        // prefixes ending immediately before the next complete user turn.
        var latest = messages.findLastIndex(function (message) { return message.role === 'user'; });
        for (var index = 2; index <= latest; index++) {
            if (messages[index - 1].role === 'system') break;
            if (messages[index].role !== 'user') continue;
            var candidate = [messages[0]].concat(messages.slice(index));
            result = NS.checkFinalMessages(candidate, requestFields);
            if (result.ok) {
                messages.splice(1, index - 1);
                return result;
            }
        }
        return result;
    };

    NS.prepareChatPrivacy = function (roleId, readGroup, timelineReaders) {
        var account = currentAccount();
        if (!findCharacter(roleId) || (!account && global.document?.querySelector?.('meta[name="mao-account-id"]'))) {
            throw new Error('CHAT_SCOPE_UNVERIFIED');
        }
        function snapshot() {
            if (currentAccount() !== account || !findCharacter(roleId)) throw new Error('CHAT_SCOPE_CHANGED');
            var group = readGroup ? readGroup() : null;
            if (readGroup && (!group || !Array.isArray(group.members) ||
                !group.members.some(function (member) { return String(member?.id) === roleId; }))) {
                throw new Error('GROUP_SPEAKER_UNVERIFIED');
            }
            var permission = account ? NS.getWalletContextPermission(roleId) : false;
            if (permission === null) throw new Error('WALLET_PERMISSION_INVALID');
            var wallet = permission && !group ? walletContext(roleId) : [];
            var moments = global.RolePublicTimeline && Storage.result?.getMoments?.();
            if (moments && !moments.ok && moments.error?.code !== 'NOT_FOUND') throw new Error('MOMENT_STORAGE_UNAVAILABLE');
            var timeline = global.RolePublicTimeline;
            var posts = moments?.value || [];
            if (!moments && timelineReaders) posts = timelineReaders.read();
            var rolePrompt = timelineReaders?.role || timeline?.buildRolePrompt;
            var groupPrompt = timelineReaders?.group || timeline?.buildGroupPrompt;
            var options = {accountId:account, viewerIds:[roleId], now:now};
            var text = timeline ? (group ? groupPrompt(group.members, posts, options)
                : rolePrompt(roleId, posts, options)) : '';
            return {permission:permission, members:group ? group.members.map(function (member) { return String(member.id); }) : [],
                text:text + (wallet.length ? section('经授权的钱包活动类型', wallet.join('、')) : '')};
        }
        var now = Date.now();
        var initial = snapshot();
        return {text:initial.text, verify:function () {
            if (JSON.stringify(snapshot()) !== JSON.stringify(initial)) throw new Error('CHAT_PERMISSION_CHANGED');
        }};
    };

    function walletContext(roleId) {
        var account = currentAccount();
        if (!account) throw new Error('WALLET_SCOPE_UNVERIFIED');
        var store = global.localStorage;
        var key = walletKey(account, roleId);
        var raw = store.getItem(key);
        var grant;
        try { grant = JSON.parse(raw); } catch (_) {}
        if (grant?.enabled !== true || grant.accountId !== account || grant.roleId !== roleId) {
            throw new Error('WALLET_PERMISSION_REQUIRED');
        }
        // Only records explicitly tagged for this account and role qualify.
        var wallet = JSON.parse(store.getItem('workData'));
        // The ordinary-account runtime installs an own accessor after scoping the store.
        // Explicit source ownership remains acceptable in synthetic/non-proxy adapters.
        var scopedStore = global.__MAO_ACCOUNT_SCOPE__.role === 'super_admin' ||
            typeof Object.getOwnPropertyDescriptor(global, 'localStorage')?.get === 'function';
        if (!wallet || (wallet.accountId == null ? !scopedStore : wallet.accountId !== account) || !Array.isArray(wallet.history)) {
            throw new Error('WALLET_SCOPE_UNVERIFIED');
        }
        var activity = wallet.history.filter(function (row) {
            return row && row.roleId === roleId;
        }).slice(0, 5).map(function (row) {
            return row.type === 'income' ? '收入' : row.type === 'expense' ? '支出' : null;
        }).filter(Boolean);
        if (currentAccount() !== account || store.getItem(key) !== raw) {
            throw new Error('WALLET_PERMISSION_CHANGED');
        }
        return activity;
    }

    function momentContext(roleId, options) {
        var account = currentAccount();
        var timeline = global.RolePublicTimeline;
        if (!account || !timeline) throw new Error('MOMENT_SCOPE_UNVERIFIED');
        var result = Storage.result?.getMoments?.();
        if (!result?.ok || !Array.isArray(result.value)) throw new Error('MOMENT_STORAGE_UNAVAILABLE');
        var audience = {accountId: account, viewerIds: [roleId], isFriend: options.isFriend};
        var group = options.group;
        if (group) {
            if (!group.id || !Array.isArray(group.members) ||
                !group.members.some(function (member) { return member?.id === roleId; })) {
                throw new Error('GROUP_SPEAKER_UNVERIFIED');
            }
            return timeline.buildGroupPrompt(group.members, result.value, audience);
        }
        return timeline.buildRolePrompt(roleId, result.value, audience);
    }

    NS.prepareAppPrompt = function (roleId, appId, required, options) {
        options = options || {};
        roleId = String(roleId);
        var roleContext = NS.buildPhoneRoleContext(roleId, appId, true);
        var account = currentAccount();
        var wallet = options.includeWallet === true ? walletContext(roleId) : [];
        var moments = options.includeMoments === true ? momentContext(roleId, options) : '';
        var prompt = NS.budgetPrompt(roleContext.identity + required,
            (wallet.length ? section('经授权的钱包活动类型', wallet.join('、')) : '') +
            (moments ? moments + '\n\n' : '') + roleContext.optional);
        if (prompt.ok) prompt.verify = function () {
            if (currentAccount() !== account) throw new Error('CONTEXT_ACCOUNT_CHANGED');
            if (options.includeWallet === true &&
                JSON.stringify(walletContext(roleId)) !== JSON.stringify(wallet)) {
                throw new Error('WALLET_PERMISSION_CHANGED');
            }
            if (options.includeMoments === true && momentContext(roleId, options) !== moments) {
                throw new Error('MOMENT_AUDIENCE_CHANGED');
            }
        };
        return prompt;
    };

    /* ========== 角色定位 ========== */

    function findCharacter(contactId) {
        if (!Storage) return null;
        var chars = Storage.getCharacters();
        for (var i = 0; i < chars.length; i++) {
            if (String(chars[i].id) === String(contactId)) return chars[i];
        }
        return null;
    }

    /* ========== 时间格式化 ========== */

    function nowLabel() {
        var d = new Date();
        var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
            + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ' 星期' + '日一二三四五六'[d.getDay()];
    }

    function agoLabel(ts) {
        if (!ts) return '';
        var m = Math.floor((Date.now() - ts) / 60000);
        if (m < 1) return '刚刚';
        if (m < 60) return m + ' 分钟前';
        var h = Math.floor(m / 60);
        if (h < 24) return h + ' 小时前';
        return Math.floor(h / 24) + ' 天前';
    }

    /* ========== 段落拼接器 ========== */

    function section(title, body) {
        if (!body) return '';
        return '【' + title + '】\n' + body + '\n\n';
    }

    /* ========== 活人感世界书召回：共享给咖啡馆、信件等 PhoneContext 应用 ========== */

    function buildWorldbookInjectionText(worldbooks, options) {
        options = options || {};
        var books = Array.isArray(worldbooks) ? worldbooks : [];
        var recent = Array.isArray(options.recentMessages) ? options.recentMessages : [];
        var searchable = [String(options.currentText || '')].concat(recent.slice(-8).map(function (message) {
            return message && String(message.text != null ? message.text : (message.content || ''));
        })).join('\n').toLocaleLowerCase();
        var maxEntries = Math.max(1, parseInt(options.maxEntries, 10) || 32);
        var maxChars = Math.max(1, parseInt(options.maxChars, 10) || 8000);
        var selected = [];
        var seen = Object.create(null);

        books.forEach(function (book, bookIndex) {
            if (!book || typeof book !== 'object' || book.enabled === false) return;
            var title = String(book.title || book.name || '未命名世界书').trim();
            var entries = Array.isArray(book.entries) && book.entries.length
                ? book.entries
                : (String(book.content || book.text || '').trim()
                    ? [{ name: '正文', content: book.content || book.text, injectMode: 'always' }]
                    : []);

            entries.forEach(function (entry, entryIndex) {
                if (!entry || typeof entry !== 'object' || entry.enabled === false) return;
                var body = String(entry.content != null ? entry.content : (entry.text || '')).trim();
                if (!body) return;
                var mode = entry.injectMode === 'keyword' || entry.injectMode === 'probability'
                    ? entry.injectMode : 'always';
                var keywords = Array.isArray(entry.keywords)
                    ? entry.keywords.map(function (word) { return String(word || '').trim().toLocaleLowerCase(); }).filter(Boolean)
                    : [];
                if (!keywords.length && Array.isArray(book.keywords)) {
                    keywords = book.keywords.map(function (word) { return String(word || '').trim().toLocaleLowerCase(); }).filter(Boolean);
                }
                if (mode === 'keyword' && !keywords.some(function (word) { return word && searchable.indexOf(word) !== -1; })) return;
                if (mode === 'probability') {
                    var probability = Number(entry.probability);
                    if (!isFinite(probability)) probability = 50;
                    probability = Math.max(0, Math.min(100, probability));
                    if (probability <= 0 || Math.random() * 100 >= probability) return;
                }
                var position = entry.position === 'front' ? 0 : (entry.position === 'back' ? 2 : 1);
                var name = String(entry.name || entry.title || ('条目 ' + (entryIndex + 1))).trim();
                var text = '【' + title + ' · ' + name + '】\n' + body;
                var key = '::' + text;
                if (seen[key]) return;
                seen[key] = true;
                selected.push({ position: position, bookIndex: bookIndex, entryIndex: entryIndex, text: text });
            });
        });

        selected.sort(function (a, b) {
            return a.position - b.position || a.bookIndex - b.bookIndex || a.entryIndex - b.entryIndex;
        });
        var output = [];
        var used = 0;
        selected.slice(0, maxEntries).forEach(function (item) {
            if (used >= maxChars) return;
            var prefix = output.length ? '\n\n' : '';
            var remaining = maxChars - used - prefix.length;
            if (remaining <= 0) return;
            var value = item.text;
            if (value.length > remaining) value = value.slice(0, Math.max(0, remaining - 1)).replace(/\s+$/, '') + '…';
            if (!value) return;
            output.push(value);
            used += prefix.length + value.length;
        });
        return output.join('\n\n');
    }

    NS.buildWorldbookInjectionText = buildWorldbookInjectionText;


    /* ========== 主角色社会关系与生活线 ========== */

    function buildRelationshipNetworkText(role) {
        var npcs = Array.isArray(role.npcCharacters) ? role.npcCharacters : [];
        if (!npcs.length) return '';

        var awarenessLabels = {
            known: '用户已认识此人',
            heard: '用户听说过此人，但不代表熟悉或见过',
            unknown: '用户尚未认识此人'
        };
        var categoryLabels = {
            family: '家人',
            friend: '朋友',
            work: '工作 / 学习',
            other: '其他关系'
        };

        var lines = [];
        npcs.slice(0, 35).forEach(function (npc) {
            if (!npc || !String(npc.name || '').trim()) return;
            var category = categoryLabels[npc.category] || '其他关系';
            var awareness = awarenessLabels[npc.awareness] || awarenessLabels.known;
            var relation = String(npc.relation || category).trim();
            lines.push('人物：' + String(npc.name).trim() + '；主角色与其关系：' + relation + '；分类：' + category + '；' + awareness + '。');

            [
                ['身份 / 职业', npc.profession],
                ['性格', npc.personality],
                ['背景', npc.background],
                ['与主角色的相处方式', npc.relationNotes],
                ['与其他人物的关系', npc.connections],
                ['说话习惯', npc.speechStyle],
                ['个人生活与近况', npc.currentStatus]
            ].forEach(function (field) {
                var value = String(field[1] || '').trim();
                if (value) lines.push(field[0] + '：' + value);
            });
        });

        lines.push('使用原则：这些人物都是主角色生活中的独立个体，有自己的生活和关系。只依据档案中明确的信息，不要擅自编造已经发生的共同经历、关系或事实。用户已认识的人可以在合适语境中自然提起；用户只听说过的人不能默认熟悉；用户尚未认识的人若要进入对话，应先自然介绍，不可假设用户知道其身份。不要每轮强行提起人物，也不要把关系档案逐条复述。');
        return lines.join('\n').slice(0, 5600);
    }

    function buildCharacterLifeText(role) {
        var lines = [];
        var lifeLine = String(role.lifeLine || '').trim();
        if (lifeLine) lines.push('生活状态与长期安排：\n' + lifeLine);

        var events = Array.isArray(role.lifeEvents) ? role.lifeEvents.slice() : [];
        var statusLabels = { planned: '计划中', ongoing: '进行中', done: '已发生' };
        events.sort(function (a, b) {
            return String(b.date || '').localeCompare(String(a.date || ''))
                || Number(b.createdAt || 0) - Number(a.createdAt || 0);
        });
        events.slice(0, 16).forEach(function (event) {
            if (!event || !String(event.title || '').trim()) return;
            var parts = [
                String(event.date || '').trim(),
                statusLabels[event.status] || ''
            ].filter(Boolean);
            lines.push('事件：' + String(event.title).trim()
                + (parts.length ? '（' + parts.join(' · ') + '）' : ''));
            if (event.people) lines.push('涉及人物：' + String(event.people).trim());
            if (event.detail) lines.push('事件细节：' + String(event.detail).trim());
        });
        if (!lines.length) return '';
        lines.push('生活线使用原则：把这些内容当作角色持续生活的一部分。计划中的事情不能说成已经完成，已经发生的事情不能随意改写。只在话题相关、角色确实会想到或适合分享时自然提及，不要把生活线变成每轮固定播报。');
        return lines.join('\n\n').slice(0, 3800);
    }

    /* ========== 主函数 ========== */

    function isPrivateGroupRecord(record) {
        return record && (record.privateFromGroup === true ||
            record.type === 'group_private' || record.type === 'group_game_private');
    }

    function readRoleMemories(contactId) {
        var result = Storage.result?.rawGet?.('chat_memories_' + contactId, 'array');
        if (!result || result.error?.code === 'NOT_FOUND') {
            result = Storage.result?.getMemories?.(contactId);
        }
        if (result && !result.ok && result.error?.code !== 'NOT_FOUND') {
            throw new Error('角色记忆无法读取');
        }
        var memories = result ? result.value : Storage.getMemories(contactId);
        var roleScoped = result?.ok && (result.meta?.source === 'chat_memories_' + contactId ||
            result.meta?.source === 'phone_data_v2');
        return (Array.isArray(memories) ? memories : []).filter(function (memory) {
            if (!memory || isPrivateGroupRecord(memory)) return false;
            var owner = memory.sourceRoleId;
            return owner != null ? String(owner) === String(contactId) : roleScoped;
        });
    }

    NS.buildPhoneRoleContext = function (contactId, currentAppId, splitForBudget) {
        if (!Storage) throw new Error('角色上下文存储不可用');
        var identity = global.document?.querySelector?.('meta[name="mao-account-id"]')?.content;
        if (identity && (global.__MAO_ACCOUNT_SCOPE__?.ready !== true ||
            global.__MAO_ACCOUNT_SCOPE__.accountId !== identity)) throw new Error('账号作用域未就绪');

        var parts = [];
        var role = findCharacter(contactId);
        if (!role) {
            throw new Error('未找到角色，无法构建上下文');
        }

        // 1. 角色人设
        var persona = [];
        persona.push('姓名：' + (role.name || ''));
        if (role.age)   persona.push('年龄：' + role.age);
        if (role.gender) persona.push('性别：' + role.gender);
        if (role.persona) persona.push('人设：' + role.persona);
        if (role.prompt)  persona.push('系统提示：' + role.prompt);
        if (role.tone)    persona.push('语气风格：' + role.tone);
        var identitySection = section('角色人设', persona.join('\n'));
        var roleSpeechStyle = String(role.tone || role.speechStyle || role.speech || '').trim();
        if (roleSpeechStyle) parts.push(section('说话与表达习惯', roleSpeechStyle));

        // 2. 每个主角色独立的人物关系网络与个人生活线
        var relationshipText = buildRelationshipNetworkText(role);
        if (relationshipText) parts.push(section('人物关系网络', relationshipText));
        var lifeText = buildCharacterLifeText(role);
        if (lifeText) parts.push(section('个人生活线', lifeText));


        var historyRead = Storage.result?.getChatHistory?.(contactId);
        if (historyRead && !historyRead.ok && historyRead.error?.code !== 'NOT_FOUND') {
            throw new Error('角色聊天记录无法读取');
        }
        var history = (historyRead ? historyRead.value : Storage.getChatHistory(contactId)) || [];
        history = history.filter(function (message) { return message && !isPrivateGroupRecord(message); });

        // 世界书和聊天使用同一份经过隐私过滤的会话快照。
        {
            var booksRead = Storage.result?.getWorldbooks?.();
            if (booksRead && !booksRead.ok && booksRead.error?.code !== 'NOT_FOUND') {
                throw new Error('世界书无法读取');
            }
            var wbs = booksRead ? (booksRead.value || []) : Storage.getWorldbooks();
            if (!Array.isArray(wbs)) throw new Error('世界书格式损坏');
            var selection = global.RoleWorldbookBindings &&
                global.RoleWorldbookBindings.filterBooks(contactId, wbs, role);
            // PhoneContext may also be used by non-chat pages that have not loaded
            // the optional bridge; in that case use the role's explicit ID list.
            if (selection) {
                if (!selection.ok) throw new Error('世界书挂载读取失败');
                wbs = selection.books;
            } else {
                var boundIds = Array.isArray(role.worldBookIds) ? role.worldBookIds.map(String) : [];
                // Older PhoneContext callers do not necessarily load the shared bridge.
                // Preserve chat-settings-only legacy bindings in those callers too.
                try {
                    var legacyRaw = localStorage.getItem('chat_worldbooks_' + contactId);
                    if (legacyRaw != null) {
                        var legacy = JSON.parse(legacyRaw);
                        var legacyIds = Array.isArray(legacy) ? legacy :
                            (legacy && Array.isArray(legacy.worldbookIds) ?
                                (legacy.enabled === false ? [] : legacy.worldbookIds) : null);
                        if (!legacyIds) throw new Error('Corrupt legacy worldbook binding');
                        boundIds = (legacy && legacy.enabled === false) || legacyIds.length === 0 ? [] :
                            boundIds.concat(legacyIds.map(String));
                    }
                } catch (legacyError) {
                    throw new Error('世界书挂载读取失败');
                }
                wbs = (Array.isArray(wbs) ? wbs : []).filter(function (book) {
                    return book && boundIds.indexOf(String(book.id)) !== -1;
                });
            }

            var wbText = NS.buildWorldbookInjectionText(wbs, {
                recentMessages: history.slice(-8),
                maxEntries: 32,
                maxChars: 8000
            });
            if (wbText) {
                parts.push(section('世界书 · 生活背景', wbText));
                parts.push(section('世界书的自然使用原则',
                    '把设定当作角色真实生活的一部分，不要逐条背诵。只使用当前已触发、与角色有关且角色有理由知道的信息。日常习惯和偏好应自然体现在选择与细节里，不必每轮主动提起。未知、隐瞒或未发生的事情不可当成事实；关系与状态的变化必须有真实缘由。'));
            }
        }

        var memories = readRoleMemories(contactId);
        if (memories.length) {
            var memText = memories.slice(0, 15).map(function (memory) {
                if (typeof memory === 'string') return memory;
                var time = memory.time ? '(' + agoLabel(memory.time) + ') ' : '';
                return time + (memory.content || memory.text || '');
            }).join('\n');
            parts.push(section('长期记忆', memText));
        }
        if (history.length) {
            var recent = history.slice(-30).map(function (message) {
                var who = message.role === 'assistant' ? (role.name || 'TA') : '我';
                return who + '：' + (message.content || message.text || '');
            }).join('\n');
            parts.push(section('近期聊天', recent));
        }

        // Wallet and Moments require a verified, app-specific permission contract.
        // The generic context builder must not read their stores by default.
        parts.push(section('当前设备时间', nowLabel()));
        if (splitForBudget === true) return {identity: identitySection, optional: parts.join('')};
        return Array.from(identitySection + parts.join('')).slice(0, 16000).join('');
    };

})(window);
