import { LifeError, scheduleStatus } from '../life-contracts.js';
import { LifeAppService } from './life-app-service.js';

export const CALENDAR_CATEGORIES = Object.freeze(['work', 'personal', 'date', 'important', 'reminder', 'travel']);

export class CalendarService extends LifeAppService {
  constructor(options = {}) {
    super({ app: 'calendar', ...options });
    this.idPrefix = 'event';
  }

  validateCreate(input = {}) {
    const title = String(input.title || '').trim().slice(0, 160);
    if (!title) throw new LifeError('CALENDAR_TITLE_REQUIRED', '日程标题不能为空');

    const startsAt = Number(input.startsAt ?? input.scheduledAt ?? input.occurredAt);
    if (!Number.isFinite(startsAt) || startsAt < 0) {
      throw new LifeError('CALENDAR_TIME_REQUIRED', '日程开始时间无效');
    }

    let endsAt = input.endsAt == null || input.endsAt === '' ? null : Number(input.endsAt);
    if (endsAt != null && (!Number.isFinite(endsAt) || endsAt < startsAt)) {
      throw new LifeError('CALENDAR_END_BEFORE_START', '结束时间不能早于开始时间');
    }

    const category = CALENDAR_CATEGORIES.includes(input.category) ? input.category : 'personal';
    const status = ['scheduled', 'completed', 'cancelled'].includes(input.status)
      ? input.status
      : 'scheduled';

    return {
      title,
      description: String(input.description || '').slice(0, 8000),
      category,
      location: String(input.location || '').slice(0, 200),
      startsAt: Math.floor(startsAt),
      endsAt: endsAt == null ? null : Math.floor(endsAt),
      scheduledAt: Math.floor(startsAt),
      reminderMinutes: Number.isFinite(Number(input.reminderMinutes)) ? Number(input.reminderMinutes) : null,
      status,
      completedAt: status === 'completed' ? (Number(input.completedAt) || this.now()) : null,
      correlationId: input.correlationId || null,
      relatedEventIds: Array.isArray(input.relatedEventIds) ? input.relatedEventIds : []
    };
  }

  validateUpdate(patch = {}, current) {
    const merged = { ...current, ...patch };
    if (patch.status && !['scheduled', 'completed', 'cancelled'].includes(patch.status)) {
      throw new LifeError('INVALID_CALENDAR_STATUS', '日程状态不合法');
    }
    if (patch.status === 'completed' && !merged.completedAt) merged.completedAt = this.now();
    if (patch.status === 'scheduled') merged.completedAt = null;
    return this.validateCreate(merged);
  }

  filterItems(items, options = {}) {
    let result = items;
    if (options.category) result = result.filter(item => item.category === options.category);
    if (options.from != null) result = result.filter(item => (item.startsAt || 0) >= Number(options.from));
    if (options.to != null) {
      result = result.filter(item => (item.endsAt || item.startsAt || 0) <= Number(options.to));
    }
    if (options.status) {
      const at = options.at || this.now();
      result = result.filter(item => scheduleStatus(item, at) === options.status);
    }
    if (options.query) result = result.filter(item => this.matchesQuery(item, options.query));
    return result;
  }

  list(options = {}) {
    const items = super.list({ ...options, sortBy: options.sortBy || 'startsAt', order: options.order || 'asc' });
    const at = options.at || this.now();
    return items.map(item => ({ ...item, derivedStatus: scheduleStatus(item, at) }));
  }

  async complete(id, options = {}) {
    return this.update(id, { status: 'completed', completedAt: this.now() }, options);
  }

  async cancel(id, options = {}) {
    return this.update(id, { status: 'cancelled' }, options);
  }

  upcoming(options = {}) {
    const now = this.now();
    return this.list({ ...options, from: options.from ?? now, status: 'upcoming' });
  }
}
