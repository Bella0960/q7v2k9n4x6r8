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
    // Withdrawn segments (hiddenSegments) must never reach cross-app
    // context raw; project via ChatMessagePolicy, fail closed if absent.
    function visibleRawText(message, raw) {
        var segMark = message && message.hiddenSegments;
        if (segMark == null || segMark === false || segMark === 0 || segMark === '' ||
            (Array.isArray(segMark) && !segMark.length)) return raw;
        var policy = global.ChatMessagePolicy;
        if (!policy || typeof policy.visibleSegmentText !== 'function') return '';
        var visible = policy.visibleSegmentText(message);
        return visible === null ? '' : visible;
    }
    function projectVisible(message) {
        var policy = global.ChatMessagePolicy;
        if (policy && typeof policy.projectVisibleMessage === 'function') return policy.projectVisibleMessage(message);
        var mark = message && message.hiddenSegments;
        if (mark != null && mark !== false && mark !== 0 && mark !== '' &&
            !(Array.isArray(mark) && !mark.length)) {
            var clone = Object.assign({}, message, { text: '', content: '' });
            delete clone.hiddenSegments;
            delete clone.quote;
            delete clone.transcript;
            delete clone.card;
            delete clone.desc;
            delete clone.roleThoughtText;
            delete clone.innerVoice;
            delete clone.translation;
            if (typeof clone.message === 'string') delete clone.message;
            return clone;
        }
        return message;
    }
    var NS = global.PhoneContext = {};

    var PROMPT_LIMIT = 24000;

    // Required sections are never truncated. Optional context gets the remaining
    // space after the task, schema, and identity have been accounted for.
    NS.budgetPrompt = function (required, optional, reservedCharacters) {
        var fixed = Array.from(required);
        var limit = PROMPT_LIMIT - (reservedCharacters || 0);
        if (fixed.length > limit) {
            return {ok: false, code: 'REQUIRED_PROMPT_TOO_LONG'};
        }
        var available = limit - fixed.length;
        var parts = Array.isArray(optional) ? optional : Array.from(optional || '');
        var kept = 0;
        var skipped = 0;
        var output = [];
        for (var part of parts) {
            var cost = Array.from(part).length;
            if (kept + cost > available) {
                skipped += cost;
                continue;
            }
            output.push(part);
            kept += cost;
        }
        return {ok: true, text: output.join('') + required,
            budget: {limit: PROMPT_LIMIT, required: fixed.length, optional: kept, truncated: skipped}};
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
        return global.PhoneAPI?.validateMessages?.(messages, requestFields) ||
            {ok:false,code:'REQUEST_GATE_UNAVAILABLE'};
    };

    NS.fitChatMessages = function (messages, requestFields, optionalSections) {
        var result = NS.checkFinalMessages(messages, requestFields);
        if (result.ok || result.code !== 'FINAL_PAYLOAD_BUDGET') return result;
        // Drop only exact, uniquely identified optional sections. Never match
        // or rewrite text inside the user's protocol by approximation.
        var system = messages[0];
        if (system.role === 'system' && typeof system.content === 'string') {
            for (var sectionText of optionalSections || []) {
                if (!sectionText) continue;
                var offset = system.content.indexOf(sectionText);
                if (offset < 0 || offset !== system.content.lastIndexOf(sectionText)) continue;
                system = {...system, content:system.content.slice(0, offset) +
                    system.content.slice(offset + sectionText.length)};
                messages[0] = system;
                result = NS.checkFinalMessages(messages, requestFields);
                if (result.ok || result.code !== 'FINAL_PAYLOAD_BUDGET') return result;
            }
        }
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

    // A relationship provider must resolve ordered, stable role IDs for the
    // active account and attest an explicit grant at its current version.
    NS.prepareFriendAudience = function (readRelationship) {
        var account = currentAccount();
        var observed = new Map();
        function read(authorId, viewerId) {
            if (!account || currentAccount() !== account || typeof readRelationship !== 'function' ||
                typeof authorId !== 'string' || typeof viewerId !== 'string' ||
                !findCharacter(authorId) || !findCharacter(viewerId)) return null;
            try {
                var grant = readRelationship(account, authorId, viewerId);
                if (grant?.accountId === account && grant.authorRoleId === authorId &&
                    grant.viewerRoleId === viewerId && grant.status === 'accepted' &&
                    grant.userAuthorized === true && grant.revoked !== true &&
                    typeof grant.version === 'string' && grant.version.trim()) return grant.version;
            } catch (_) { /* Unavailable authority grants no access. */ }
            return null;
        }
        return {
            isFriend: function (authorId, viewerId) {
                var version = read(authorId, viewerId);
                if (version === null) return false;
                var key = JSON.stringify([authorId, viewerId]);
                if (observed.has(key)) return observed.get(key) === version;
                observed.set(key, version);
                return true;
            },
            verify: function () {
                for (var [key, version] of observed) {
                    if (read(...JSON.parse(key)) !== version) throw new Error('FRIEND_AUDIENCE_CHANGED');
                }
            }
        };
    };

    NS.prepareChatPrivacy = function (roleId, readGroup, timelineReaders) {
        var account = currentAccount();
        if (!findCharacter(roleId) || !account) {
            throw new Error('CHAT_SCOPE_UNVERIFIED');
        }
        var authority = global.RoleFriendshipAuthority;
        var friends = NS.prepareFriendAudience(authority?.read?.bind(authority));
        function sourceSnapshot(group) {
            var role = findCharacter(roleId);
            var books = Storage.getWorldbooks();
            var bridge = global.RoleWorldbookBindings;
            var speaker = bridge?.filterBooks(roleId, books, role);
            var conversation = group ? bridge?.filterBooks(String(group.id), books) : null;
            if (!speaker?.ok || (group && !conversation?.ok)) throw new Error('WORLD_BOOK_BINDINGS_UNAVAILABLE');
            return JSON.stringify([role, speaker.books, conversation?.books, group?.id,
                global.localStorage.getItem('chat_rp_protocol_')]);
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
            var options = {accountId:account, viewerIds:[roleId], now:now, isFriend:friends.isFriend};
            var text = timeline ? (group ? groupPrompt(group.members, posts, options)
                : rolePrompt(roleId, posts, options)) : '';
            return {source:sourceSnapshot(group), permission:permission, members:group ? group.members.map(function (member) { return String(member.id); }) : [],
                text:text + (wallet.length ? section('经授权的钱包活动类型', wallet.join('、')) : '')};
        }
        var now = Date.now();
        var initial = snapshot();
        return {text:initial.text, verify:function () {
            friends.verify();
            if (JSON.stringify(snapshot()) !== JSON.stringify(initial)) throw new Error('CHAT_PERMISSION_CHANGED');
        },
        // Cheap late-response guard: the account session and the speaking role must
        // still exist. Used while a stream is in flight and before committing a reply.
        stillAuthorized:function () {
            return currentAccount() === account && !!findCharacter(roleId);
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
        function readRoleContext(snapshotOnly) {
            return appId === 'letters' ? buildLetterRoleContext(roleId, options.currentText, snapshotOnly) :
                NS.buildPhoneRoleContext(roleId, appId, true);
        }
        var roleContext = readRoleContext();
        var originalSources = roleContext.source;
        var account = currentAccount();
        var wallet = options.includeWallet === true ? walletContext(roleId) : [];
        var moments = options.includeMoments === true ? momentContext(roleId, options) : '';
        var prompt = NS.budgetPrompt(roleContext.identity + required, [
            wallet.length ? section('经授权的钱包活动类型', wallet.join('、')) : '',
            moments ? moments + '\n\n' : '',
            ...roleContext.optional
        ], 'system'.length + 'user'.length +
            (appId === 'letters' ? Array.from(options.userText || '').length : 0));
        if (prompt.ok) prompt.verify = function () {
            if (currentAccount() !== account) throw new Error('CONTEXT_ACCOUNT_CHANGED');
            if (readRoleContext(true).source !== originalSources) {
                throw new Error('CONTEXT_SOURCES_CHANGED');
            }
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
        var contextParts = [String(options.currentText || '')].concat(recent.slice(-8).map(function (message) {
            return message && String(message.text != null ? message.text : (message.content || ''));
        }));
        var searchable = contextParts.join('\n').toLocaleLowerCase();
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
                    ? entry.keywords.map(function (word) { return String(word || '').trim(); }).filter(Boolean)
                    : [];
                if (!keywords.length && Array.isArray(book.keywords)) {
                    keywords = book.keywords.map(function (word) { return String(word || '').trim(); }).filter(Boolean);
                }
                if (mode === 'keyword' && !keywords.some(function (word) {
                    if (!word) return false;
                    if (entry.type === 'regex') return !!global.WorldbookTriggerPolicy &&
                        global.WorldbookTriggerPolicy.matches(word, contextParts);
                    return searchable.indexOf(word.toLocaleLowerCase()) !== -1;
                })) return;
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
        for (var item of selected) {
            if (output.length >= maxEntries) break;
            var cost = Array.from(item.text).length + (output.length ? 2 : 0);
            if (used + cost > maxChars) continue;
            output.push(item.text);
            used += cost;
        }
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

    // Letters use the saved role, explicit mounts and reviewed memory space.
    // They don't send chat archives or read pending context from other apps.
    function buildLetterRoleContext(roleId, letterTopic, snapshotOnly) {
        var account = currentAccount();
        if (!Storage || !account) throw new Error('LETTER_SCOPE_UNVERIFIED');
        function owned(record) {
            return [record.accountId, record.ownerAccountId].every(function (id) {
                return id == null || String(id) === account;
            });
        }
        function usable(record) {
            return record && typeof record === 'object' && owned(record) &&
                !isPrivateGroupRecord(record) && !record.deleted && !record.quarantined &&
                record.enabled !== false && record.revoked !== true &&
                !['private', 'role_only', 'hidden'].includes(record.visibility);
        }
        var matches = Storage.getCharacters().filter(function (role) {
            return role && String(role.id) === roleId;
        });
        if (matches.length !== 1 || !owned(matches[0])) throw new Error('LETTER_ROLE_UNAVAILABLE');
        var role = matches[0];
        var depth = JSON.parse(global.localStorage.getItem('system-terminal-role-depth-preview'));
        if (depth !== null && (!Array.isArray(depth.sources) || (depth.version != null && depth.version !== 1))) {
            throw new Error('LETTER_SOURCES_UNAVAILABLE');
        }
        function enabled(source) { return depth === null || depth.sources.includes(source); }
        var name = String(role.name || role.nickname || '').trim();
        if (!name) throw new Error('LETTER_ROLE_UNAVAILABLE');
        var persona = [['姓名', name]];
        if (enabled('persona')) persona.push(
            ['年龄', role.age], ['性别', role.gender], ['人设', role.persona],
            ['系统提示', role.prompt], ['语气风格', role.tone || role.speechStyle || role.speech]
        );
        var identity = section('角色人设', persona.filter(function (field) {
            return field[1] != null && String(field[1]).trim();
        }).map(function (field) { return field[0] + '：' + field[1]; }).join('\n'));

        var optional = [];
        var memories = enabled('memory') ? readRoleMemories(roleId).filter(function (memory) {
            return usable(memory) && [memory.sourceRoleId, memory.roleId, memory.characterId].every(function (id) {
                return id == null || String(id) === roleId;
            }) && (memory.status == null || memory.status === 'fixed' || memory.status === 'confirmed') &&
                typeof (memory.content ?? memory.text) === 'string' && (memory.content ?? memory.text).trim();
        }) : [];
        function memoryRank(memory) {
            return (memory.status === 'fixed' ? 20 : 0) +
                (['key', 'anniversary'].includes(memory.category) ? 10 : 0) +
                Math.max(0, Math.min(5, Number(memory.importance) || 0));
        }
        memories = memories.sort(function (a, b) { return memoryRank(b) - memoryRank(a); })
            .slice(0, 12).map(function (memory) {
                return Array.from((memory.content ?? memory.text).trim()).slice(0, 600).join('');
            });
        if (memories.length) optional.push(section('记忆空间 · 本角色已保存的记忆',
            memories.map(function (text) { return '· ' + text; }).join('\n') +
            '\n只作为已发生的背景参考，与你这封信相关时才自然提及。'));

        var books = [];
        if (enabled('worldbook')) {
            var read = Storage.result?.getWorldbooks?.();
            if (!read || (!read.ok && read.error?.code !== 'NOT_FOUND')) throw new Error('WORLD_BOOK_BINDINGS_UNAVAILABLE');
            var selection = global.RoleWorldbookBindings?.filterBooks(roleId, read.ok ? read.value : [], role);
            if (!selection?.ok) throw new Error('WORLD_BOOK_BINDINGS_UNAVAILABLE');
            books = selection.books.filter(usable).map(function (book) {
                // If an explicit list exists, filtered entries must not fall
                // back to the old whole-book body on the legacy rendering path.
                if (!Array.isArray(book.entries) || !book.entries.length) return book;
                return {...book, entries:book.entries.filter(usable), content:'', text:''};
            });
            var lore = !snapshotOnly && NS.buildWorldbookInjectionText(books, {currentText:letterTopic, maxEntries:32, maxChars:8000});
            if (lore) optional.push(section('世界书 · 当前已触发',
                lore + '\n只使用角色有理由知道的设定，不要逐条复述。'));
        }
        optional.push(section('当前设备时间', nowLabel()));
        // Compare the authorized sources, not the clock or probability rolls.
        return {identity:identity, optional:optional,
            source:JSON.stringify([identity, enabled('memory'), memories, enabled('worldbook'), books])};
    }

    // The simulated live room is an owner-only one-to-one interaction. Imported
    // duplicate IDs and explicitly foreign records are not valid identity evidence.
    function liveOwned(record, account) {
        return !!record && typeof record === 'object' && !Array.isArray(record) &&
            [record.accountId, record.ownerAccountId].every(function(id){return id == null || String(id) === String(account);});
    }
    NS.liveRoomRoleRows = function (rows, account) {
        if (!Array.isArray(rows)) return [];
        var counts=new Map();
        rows.forEach(function(role){if(role&&role.id!=null&&String(role.id))counts.set(String(role.id),(counts.get(String(role.id))||0)+1);});
        return rows.filter(function(role){
            return liveOwned(role,account)&&role.id!=null&&String(role.id)&&counts.get(String(role.id))===1&&
                role.type!=='group'&&role.isGroup!==true&&!role.deleted&&!role.hidden&&!role.quarantined&&role.enabled!==false;
        });
    };
    function liveSpeaker(record) {
        var declared=['user','sent'].includes(record.role)?'user':['assistant','received','char','character','ai'].includes(record.role)?'assistant':'';
        var hint=record.isMe===true||record.from==='me'?'user':record.from==='them'?'assistant':'';
        return declared&&hint&&declared!==hint?'':declared||hint;
    }
    function liveRecordVisible(record, account, roleId) {
        return liveOwned(record,account) &&
            [record.sourceRoleId, record.roleId, record.characterId].every(function(id){return id == null || String(id) === String(roleId);}) &&
            !record.deleted&&!record.hidden&&!record.hiddenInV21&&!record.recalled&&!record.sendFailed&&!record.error&&!record.isError&&
            !record.privateRoleId&&!record.roleTypingSlip&&!record.silent&&!record.quarantined&&record.enabled!==false&&
            !isPrivateGroupRecord(record)&&!['private','role_only','hidden'].includes(record.visibility)&&
            !['deleted','recalled'].includes(record.status)&&!['recalled','group_private','group_game_private'].includes(record.type);
    }

    NS.buildPhoneRoleContext = function (contactId, currentAppId, splitForBudget) {
        if (!Storage) throw new Error('角色上下文存储不可用');
        if (!currentAccount()) throw new Error('账号作用域未就绪');

        var parts = [];
        var liveOnly=currentAppId==='companion-live',account=currentAccount();
        var role=liveOnly?NS.liveRoomRoleRows(Storage.getCharacters(),account).find(function(item){return String(item.id)===String(contactId);}):findCharacter(contactId);
        if (!role) {
            throw new Error('未找到角色，无法构建上下文');
        }
        if(liveOnly)role=Object.assign({},role,{npcCharacters:(Array.isArray(role.npcCharacters)?role.npcCharacters:[]).filter(function(item){return liveRecordVisible(item,account,contactId);}),lifeEvents:(Array.isArray(role.lifeEvents)?role.lifeEvents:[]).filter(function(item){return liveRecordVisible(item,account,contactId);})});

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
        history = history.filter(function (message) { return message && !message.hidden && !message.hiddenInV21 && !message.deleted && !message.recalled && message.type !== 'recalled' && !(message.mode === 'date' && message.dateStoryMemoryScope === 'story-only') && !isPrivateGroupRecord(message) && (!liveOnly || (liveRecordVisible(message,account,contactId)&&liveSpeaker(message))); }).map(projectVisible);

        // 世界书和聊天使用同一份经过隐私过滤的会话快照。
        {
            var booksRead = Storage.result?.getWorldbooks?.();
            if (booksRead && !booksRead.ok && booksRead.error?.code !== 'NOT_FOUND') {
                throw new Error('世界书无法读取');
            }
            var wbs = booksRead ? (booksRead.value || []) : Storage.getWorldbooks();
            if (!Array.isArray(wbs)) throw new Error('世界书格式损坏');
            if (!global.RoleWorldbookBindings) throw new Error('WORLD_BOOK_BINDINGS_UNAVAILABLE');
            var selection = global.RoleWorldbookBindings.filterBooks(contactId, wbs, role);
            if (!selection?.ok) throw new Error('WORLD_BOOK_BINDINGS_UNAVAILABLE');
            wbs = liveOnly?selection.books.filter(function(book){return liveOwned(book,account)&&!book.hidden&&!book.deleted&&!book.quarantined;}).map(function(book){
                if(!Array.isArray(book.entries)||!book.entries.length)return book;
                var entries=book.entries.filter(function(entry){return liveOwned(entry,account)&&!entry.hidden&&!entry.deleted&&!entry.quarantined&&entry.enabled!==false;});
                return entries.length?Object.assign({},book,{entries:entries}):null;
            }).filter(Boolean):selection.books;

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
        if(liveOnly)memories=memories.filter(function(memory){return typeof memory==='string'?!!memory.trim():liveRecordVisible(memory,account,contactId)&&!memory.dailyArchived&&(memory.status==null||memory.status==='fixed'||memory.status==='confirmed');});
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
                var who = (liveOnly?liveSpeaker(message)==='assistant':message.role==='assistant') ? (role.name || 'TA') : '我';
                return who + '：' + (liveOnly&&message.type==='voice'&&message.transcript?message.transcript:(message.content || message.text || ''));
            }).join('\n');
            parts.push(section('近期聊天', recent));
        }

        // Wallet and Moments require a verified, app-specific permission contract.
        // The generic context builder must not read their stores by default.
        parts.push(section('当前设备时间', nowLabel()));
        if (splitForBudget === true) return {identity: identitySection, optional: parts, source: JSON.stringify([role, wbs, memories, history])};
        var identityCharacters = Array.from(identitySection);
        if (identityCharacters.length >= 16000) return identityCharacters.slice(0, 16000).join('');
        var remaining = 16000 - identityCharacters.length;
        return identitySection + parts.filter(function (part) {
            var cost = Array.from(part).length;
            if (cost > remaining) return false;
            remaining -= cost;
            return true;
        }).join('');
    };

})(window);
