import {lifeSummaries} from './life-memory.js';
/**
 * 角色生活生成上下文组装器。
 *
 * 只读当前角色和当前账号的数据：角色卡、显式绑定世界书、记忆、近期聊天、
 * LifeState 与统一事件。任何可选数据源失败都记录 warning，不允许串角色。
 *
 * 这里不调用模型、不写数据；生成服务拿到 build() 结果后再决定是否请求和提交。
 */

import { LifeError, assertRoleId, dayKey } from './life-contracts.js';

const DEFAULT_LIMITS = Object.freeze({
  worldbooks: 6,
  worldbookChars: 12000,
  memories: 40,
  memoryChars: 6000,
  chatMessages: 30,
  chatChars: 8000,
  events: 40,
  eventChars: 6000
});

function clip(value, max) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max) + '…' : text;
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value.items)) return value.items;
  if (value && Array.isArray(value.list)) return value.list;
  return [];
}

function callReader(storage, name, args = []) {
  if (!storage) return { ok: false, found: false, value: null, error: { code: 'STORAGE_UNAVAILABLE' } };
  const resultApi = storage.result;
  const fn = (resultApi && typeof resultApi[name] === 'function')
    ? resultApi[name].bind(resultApi)
    : (typeof storage[name] === 'function' ? storage[name].bind(storage) : null);

  if (!fn) {
    return { ok: false, found: false, value: null, error: { code: 'READER_UNAVAILABLE' } };
  }

  try {
    const raw = fn(...args);
    if (raw && typeof raw.then === 'function') {
      throw new LifeError('ASYNC_READER_UNSUPPORTED', '当前上下文读取器应为同步接口');
    }
    if (raw && typeof raw === 'object' && 'ok' in raw) {
      if (raw.ok) {
        return { ok: true, found: raw.meta?.found !== false, value: raw.value, meta: raw.meta || {} };
      }
      return { ok: false, found: false, value: null, error: raw.error || { code: 'READ_FAILED' } };
    }
    return { ok: true, found: raw != null, value: raw, meta: { source: 'legacy' } };
  } catch (error) {
    return {
      ok: false,
      found: false,
      value: null,
      error: { code: error?.code || 'READ_EXCEPTION', message: error?.message || String(error) }
    };
  }
}

function scopeVisible(item, roleId, accountId) {
  return !!item && !item.hidden && !item.hiddenInV21 && !item.deleted && !item.recalled &&
    !item.privateRoleId && !['private','role_only','hidden'].includes(item.visibility) &&
    [item.accountId,item.ownerAccountId].every(v=>v==null||String(v)===String(accountId)) &&
    [item.roleId,item.characterId,item.sourceRoleId].every(v=>v==null||String(v)===String(roleId));
}
function visibleRawText(message, raw) {
  const segMark = message && message.hiddenSegments;
  if (segMark == null || segMark === false || segMark === 0 || segMark === '' ||
      (Array.isArray(segMark) && !segMark.length)) return raw;
  const policy = globalThis.ChatMessagePolicy;
  if (!policy || typeof policy.visibleSegmentText !== 'function') return '';
  const visible = policy.visibleSegmentText(message);
  return visible === null ? '' : visible;
}
function messageText(message) {
  if (!message || typeof message !== 'object') return '';
  if (['recalled','group_private','group_game_private','system','sys','date'].includes(message.type) || message.mode === 'date' || message.isError || message.sendFailed || message.error || message.synthetic || message.status==='failed') return '';
  return clip(visibleRawText(message, message.text || message.content || message.message || message.desc || ''), 500);
}

function roleLabel(message) {
  function known(value) {
    const role = String(value || '').trim().toLowerCase();
    if (['user', 'sent', 'me', 'player'].includes(role)) return '用户';
    if (['assistant', 'ai', 'role', 'received', 'them'].includes(role)) return '角色';
    return null;
  }
  // The R21 history bootstrap explicitly supports role, sender, from, and
  // isSelf (chat-v21-bridge.js). Preserve recognizable old formats without
  // its display-only fallback that paints every unknown speaker as "them".
  // Canonical role/side wins; an explicit system/group label is never guessed.
  if (message.role || message.side) return known(message.role || message.side);
  return known(message.from) || known(message.sender) || (message.isSelf === true ? '用户' : null);
}

function messageTime(message) {
  // The R21 renderer accepts time/timestamp/createdAt/date, including seconds
  // and ISO timestamps. Never invent a timestamp for undated legacy messages.
  const raw = message.time || message.timestamp || message.createdAt || message.date;
  let value = typeof raw === 'number' ? raw
    : typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw)
    : typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw.trim()) ? Date.parse(raw) : NaN;
  if (value >= 1e9 && value < 1e12) value *= 1000;
  return Number.isFinite(value) && value > 0 && value <= 8640000000000000 ? value : null;
}

export class LifeContextBuilder {
  constructor(options = {}) {
    this.roleId = assertRoleId(options.roleId);
    this.accountId = options.accountId ?? null;
    this.role = options.role || null;
    this.storage = options.storage || null;
    this.repository = options.repository || null;
    this.worldbookFilter = options.worldbookFilter ||
      (typeof globalThis !== 'undefined' &&
       globalThis.RoleWorldbookBindings &&
       globalThis.RoleWorldbookBindings.filterBooks) ||
      null;
    this.memoryReaders = options.memoryReaders || {};
    this.clock = options.clock || Date.now;
    this.limits = { ...DEFAULT_LIMITS, ...(options.limits || {}) };
  }

  resolveRole() {
    if (this.role && String(this.role.id ?? this.role.roleId) === this.roleId) return this.role;
    const result = callReader(this.storage, 'getCharacters');
    if (result.ok) {
      const list = asArray(result.value);
      const found = list.find(item => String(item.id ?? item.roleId) === this.roleId);
      if (found) {
        this.role = found;
        return found;
      }
    }
    throw new LifeError('ROLE_NOT_FOUND', '找不到当前角色卡，已停止生活生成');
  }

  readWorldbooks(role) {
    const result = callReader(this.storage, 'getWorldbooks');
    if (!result.ok) {
      return { items: [], warning: { source: 'worldbook', code: result.error?.code || 'READ_FAILED' } };
    }
    const all = asArray(result.value);
    if (typeof this.worldbookFilter !== 'function') {
      // 不能在没有生产绑定选择器时把全部世界书塞给角色，避免串书/串角色。
      return { items: [], warning: { source: 'worldbook', code: 'BINDING_FILTER_UNAVAILABLE' } };
    }
    try {
      const filtered = this.worldbookFilter(this.roleId, all, role);
      if (filtered?.ok === false) return {items:[],warning:{source:'worldbook',code:filtered.error || 'FILTER_FAILED'}};
      const selected = filtered?.ok === true ? filtered.books : filtered;
      return { items: asArray(selected).slice(0, this.limits.worldbooks), warning: null };
    } catch (error) {
      return { items: [], warning: { source: 'worldbook', code: error?.code || 'FILTER_FAILED' } };
    }
  }

  readMemories(kind) {
    const custom = this.memoryReaders[kind];
    if (typeof custom === 'function') {
      try {
        const value = custom(this.roleId);
        return { items: asArray(value).filter(item=>typeof item==='string'||scopeVisible(item,this.roleId,this.accountId)&&!['pending','rejected'].includes(item.status)), warning: null };
      } catch (error) {
        return { items: [], warning: { source: kind, code: error?.code || 'READ_FAILED' } };
      }
    }
    if (kind === 'longTerm') {
      const result = callReader(this.storage, 'getMemories', [this.roleId]);
      if (result.ok) return { items: asArray(result.value).filter(item =>
        scopeVisible(item,this.roleId,this.accountId)&&!['pending','rejected'].includes(item.status)), warning: null };
      if (result.error?.code === 'NOT_FOUND') return { items: [], warning: null };
      return { items: [], warning: { source: 'longTermMemory', code: result.error?.code || 'READ_FAILED' } };
    }
    // MemoryRecall uses fixed for explicitly pinned memories.
    const source = this.readMemories('longTerm');
    return { items: source.items.filter(item => item?.status === 'fixed' &&
      (!item.roleId || String(item.roleId) === this.roleId) &&
      (!item.ownerAccountId || item.ownerAccountId === this.accountId)), warning: source.warning };
  }

  readChat(previousProjection = []) {
    // Only the visible phone can request previously displayed rows. The model
    // still receives the ordinary recent limit and never gets the longer mirror.
    const known = new Set(asArray(previousProjection).filter(m=>m?.origin==='real_chat_projection').map(m=>JSON.stringify([m.side,m.text,m.time])));
    const result = callReader(this.storage,'getChatHistory',known.size?[this.roleId]:[this.roleId,this.limits.chatMessages]);
    if (!result.ok) {
      if (result.error?.code === 'NOT_FOUND') return {items:[],warning:null};
      return {items:[],warning:{source:'recentChat',code:result.error?.code||'READ_FAILED'}};
    }
    const eligible=asArray(result.value).filter(m=>scopeVisible(m,this.roleId,this.accountId));
    const start=Math.max(0,eligible.length-this.limits.chatMessages);
    const messages=[];
    for(let i=known.size?0:start;i<eligible.length;i++){
      const m=eligible[i],role=roleLabel(m),text=messageText(m),time=messageTime(m);
      if(!role||!text)continue;
      if(i>=start||known.has(JSON.stringify([role==='用户'?'ai':'me',text,time])))messages.push({role,text,time});
    }
    return {items:messages,warning:null};
  }

  readLife() {
    if (!this.repository) return { state: null, events: [], warning: { source: 'lifeCore', code: 'REPOSITORY_UNAVAILABLE' } };
    try {
      const root = this.repository.read();
      if (!root) return { state: null, events: [], warning: null };
      return {
        state: root.state,
        summaries: lifeSummaries(root),
        events: root.events.slice(-this.limits.events),
        warning: null
      };
    } catch (error) {
      return { state: null, events: [], warning: { source: 'lifeCore', code: error?.code || 'READ_FAILED' } };
    }
  }

  async build(options = {}) {
    const now = Number(options.now) || this.clock();
    const role = this.resolveRole();
    const warnings = [];

    const worldbooks = this.readWorldbooks(role);
    if (worldbooks.warning) warnings.push(worldbooks.warning);

    const coreMemories = this.readMemories('core');
    if (coreMemories.warning) warnings.push(coreMemories.warning);

    const longTermMemories = this.readMemories('longTerm');
    if (longTermMemories.warning) warnings.push(longTermMemories.warning);

    const chat = this.readChat();
    if (chat.warning) warnings.push(chat.warning);

    const life = this.readLife();
    if (life.warning) warnings.push(life.warning);

    const recentUserText = clip(options.recentText || '', 1000);
    const data = {
      generatedAt: now,
      day: dayKey(now),
      role: {
        id: this.roleId,
        name: clip(role.name || role.displayName, 80),
        description: clip(role.description || role.persona || role.bio, 4000),
        occupation: clip(role.occupation || role.job, 120)
      },
      worldbooks: worldbooks.items.map(book => ({
        id: book.id,
        name: clip(book.name || book.title, 120),
        content: clip(book.content || book.text || book.description, Math.floor(this.limits.worldbookChars / Math.max(1,worldbooks.items.length)))
      })),
      coreMemories: coreMemories.items.map(item => clip(item.content || item.text || item, 500)),
      longTermMemories: longTermMemories.items.map(item => clip(item.content || item.text || item, 500)),
      recentChat: chat.items,
      recentUserText,
      lifeMemories: life.summaries || [],
      lifeState: life.state,
      recentEvents: life.events.map(event => ({
        id: event.id,
        type: event.type,
        sourceApp: event.sourceApp,
        occurredAt: event.occurredAt,
        scheduledAt: event.scheduledAt,
        title: event.data?.title || '',
        description: event.data?.description || '',
        correlationId: event.correlationId
      }))
    };

    // Use only facts with an explicit source and the correct semantics. A
    // generic title, purchase price or planned meeting is not a merchant,
    // an expense, or a completed visit. Do not send the raw event payload.
    if (options.inspectSection==='wallet'||options.inspectSection==='map') {
      data.inspectSectionFacts=[];
      for(const e of life.events){
        const d=e?.data,t=e?.occurredAt;
        if(!d||e.roleId!==this.roleId||e.ownerAccountId!==this.accountId||
           d.roleId!=null&&String(d.roleId)!==this.roleId||d.ownerAccountId!=null&&d.ownerAccountId!==this.accountId||
           !Number.isSafeInteger(t)||t>now||t<now-35*86400000||d.hidden||d.locked||d.deleted||d.privateRoleId||
           ['private','hidden','role_only'].includes(d.visibility)||['cancelled','canceled','failed','deleted','pending','planned','upcoming','rejected'].includes(e.lifecycleStatus))continue;
        let place=null,amount;
        if(options.inspectSection==='wallet'&&['finance','wallet'].includes(e.sourceApp)&&/transaction_created|expense|payment/.test(e.type)){
          if(typeof d.merchant!=='string'||typeof d.amount!=='number'||!Number.isFinite(d.amount)||
             !(d.amount<0||d.type==='expense'&&d.amount>0)||Math.abs(d.amount)>=10000000)continue;
          place=clip(d.merchant,120);amount=-Math.abs(d.amount);
        }else if(options.inspectSection==='map'&&e.sourceApp==='map'&&/^map[.](?:visit|visited|arrived|stop)$/.test(e.type)){
          const location=d.place||d.location;if(typeof location!=='string')continue;place=clip(location,120);
        }
        if(place)data.inspectSectionFacts.push({id:e.id,time:t,place,...(amount==null?{}:{amount})});
      }
      data.inspectSectionFacts=data.inspectSectionFacts.sort((a,b)=>a.time-b.time).slice(-4);
    }

    return {
      ok: true,
      roleId: this.roleId,
      accountId: this.accountId,
      generatedAt: now,
      warnings,
      data,
      systemPrompt: this.systemPrompt(),
      userPrompt: this.renderPrompt(data)
    };
  }

  systemPrompt() {
    return [
      '你是 MAOMAO 查手机的角色生活模拟引擎。',
      '你只能依据给定角色卡、绑定世界书、记忆、近期聊天、当前状态和已有事件生成连续生活。',
      '不同角色必须有不同作息、关系、消费和兴趣，禁止套用统一模板。',
      '新事件必须与已有时间线一致，不能让已完成日程倒退，不能让同一笔消费重复发生。',
      '只输出严格 JSON，不输出解释、Markdown 或代码块。',
      'JSON 结构：{"summary":"今天这段生活的简短概述","correlationKey":"同一批事件关联键","statePatch":{...},"events":[...]}。',
      'events 每项包含 type、sourceApp、title、description、occurredAt、可选 scheduledAt、可选 data。',
      'statePatch 只能包含 current、habits、schedule、relationships、finance、interests、social、cursor 领域。'
    ].join('\n');
  }

  renderPrompt(data) {
    const lines = [];
    lines.push(`当前时间：${new Date(data.generatedAt).toISOString()}（本地日期 ${data.day}）`);
    lines.push(`角色：${data.role.name || this.roleId}`);
    if (data.role.occupation) lines.push(`职业/身份：${data.role.occupation}`);
    if (data.role.description) lines.push(`角色设定：${data.role.description}`);
    if (data.recentUserText) lines.push(`用户刚刚关注：${data.recentUserText}`);

    lines.push('长期生活记录', ...data.lifeMemories);
    lines.push('最近活动与社交状态', JSON.stringify([data.lifeState?.current,data.lifeState?.social]).slice(0,800));
    lines.push('近期生活事实', ...data.recentEvents.slice(-6).map(e=>[e.type,e.title,e.description].join(' ').slice(0,160)));
    lines.push('\n【显式绑定世界书】');
    if (!data.worldbooks.length) lines.push('（无可用绑定或绑定读取器未配置；不要自行补造世界书）');
    data.worldbooks.forEach((book, i) => lines.push(`${i + 1}. ${book.name}\n${book.content}`));

    lines.push('\n【核心记忆】');
    lines.push(data.coreMemories.length ? data.coreMemories.slice(-4).map(x => `- ${x}`).join('\n') : '（暂无独立核心记忆读取结果）');

    lines.push('\n【长期记忆】');
    lines.push(data.longTermMemories.length ? data.longTermMemories.slice(-4).map(x => `- ${x}`).join('\n') : '（暂无）');

    lines.push('\n【近期聊天】');
    lines.push(data.recentChat.length
      ? data.recentChat.map(m => `${m.role}：${m.text}`).join('\n')
      : '（暂无近期聊天）');

    lines.push('\n【当前生活状态】');
    lines.push(data.lifeState ? JSON.stringify({
      current: data.lifeState.current,
      habits: data.lifeState.habits,
      schedule: data.lifeState.schedule,
      relationships: data.lifeState.relationships,
      finance: data.lifeState.finance,
      interests: data.lifeState.interests,
      social: data.lifeState.social,
      cursor: data.lifeState.cursor
    }) : '（尚未初始化）');

    lines.push('\n【近期生活事件】');
    lines.push(data.recentEvents.length
      ? data.recentEvents.map(e => `- ${new Date(e.occurredAt).toISOString()} [${e.sourceApp}/${e.type}] ${e.title} ${e.description}`).join('\n')
      : '（暂无）');

    return clip(lines.join('\n'), 24000);
  }
}
