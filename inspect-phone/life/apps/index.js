import { LifeError, createId } from '../life-contracts.js';
import { LifeAppRepository } from './life-app-repository.js';
import { NotesService } from './notes-service.js';
import { CalendarService } from './calendar-service.js';
import { AlbumService } from './album-service.js';

export { LifeAppRepository, LIFE_APP_PREFIX } from './life-app-repository.js';
export { LifeAppService } from './life-app-service.js';
export { NotesService, NOTE_CATEGORIES } from './notes-service.js';
export { CalendarService, CALENDAR_CATEGORIES } from './calendar-service.js';
export { AlbumService, ALBUM_CATEGORIES } from './album-service.js';

/**
 * 一次角色活动可同时落到多个应用。
 *
 * 各应用仍写自己的业务表；本服务只负责生成同一个 correlationId、
 * 父级活动事件和关联 ID，不把日历/备忘录/相册合并成一张表。
 */
export class LifeActivityService {
  constructor(options = {}) {
    this.events = options.events || null;
    this.calendar = options.calendar || null;
    this.notes = options.notes || null;
    this.album = options.album || null;
    this.clock = options.clock || Date.now;
  }

  async recordActivity(input = {}) {
    if (!this.calendar || !this.notes || !this.album) {
      throw new LifeError('ACTIVITY_APPS_REQUIRED', '活动联动需要日历、备忘录和相册服务');
    }

    const correlationId = input.correlationId || createId('cor', this.clock);
    const occurredAt = input.occurredAt || this.clock();
    const title = String(input.title || '角色活动').slice(0, 160);

    // 先做纯字段校验，避免明显非法输入产生前半段写入。
    if (input.calendar) this.calendar.validateCreate({ ...input.calendar, startsAt: input.calendar.startsAt ?? occurredAt });
    if (input.note) this.notes.validateCreate(input.note);
    if (input.album) this.album.validateCreate({ ...input.album, takenAt: input.album.takenAt ?? occurredAt });

    let parentEvent = null;
    if (this.events) {
      parentEvent = await this.events.record({
        type: 'activity.occurred',
        sourceApp: 'life-activity',
        origin: input.origin || 'role_action',
        occurredAt,
        correlationId,
        idempotencyKey: input.idempotencyKey || `activity:${correlationId}`,
        title,
        description: input.description || '',
        data: {
          hasCalendar: Boolean(input.calendar),
          hasNote: Boolean(input.note),
          hasAlbum: Boolean(input.album)
        }
      });
    }
    const relatedEventIds = parentEvent?.id ? [parentEvent.id] : [];
    const result = { correlationId, parentEvent, calendar: null, note: null, album: null, errors: [] };

    if (input.calendar) {
      try {
        result.calendar = await this.calendar.create(
          { ...input.calendar, startsAt: input.calendar.startsAt ?? occurredAt, correlationId, relatedEventIds },
          { correlationId, relatedEventIds }
        );
      } catch (error) {
        result.errors.push({ app: 'calendar', code: error.code, message: error.message });
      }
    }

    if (input.note) {
      try {
        result.note = await this.notes.create(
          { ...input.note, correlationId, relatedEventIds },
          { correlationId, relatedEventIds, occurredAt }
        );
      } catch (error) {
        result.errors.push({ app: 'notes', code: error.code, message: error.message });
      }
    }

    if (input.album) {
      try {
        result.album = await this.album.create(
          { ...input.album, takenAt: input.album.takenAt ?? occurredAt, correlationId, relatedEventIds },
          { correlationId, relatedEventIds, occurredAt }
        );
      } catch (error) {
        result.errors.push({ app: 'album', code: error.code, message: error.message });
      }
    }

    result.ok = result.errors.length === 0;
    return result;
  }
}

export function createLifeApps(core, options = {}) {
  const shared = {
    roleId: core.roleId,
    accountId: core.accountId,
    storage: options.storage,
    clock: core.clock || Date.now,
    events: core.events
  };

  const calendarRepository = new LifeAppRepository({ ...shared, app: 'calendar' });
  const notesRepository = new LifeAppRepository({ ...shared, app: 'notes' });
  const albumRepository = new LifeAppRepository({ ...shared, app: 'album' });

  const calendar = new CalendarService({ repository: calendarRepository, events: core.events, clock: shared.clock });
  const notes = new NotesService({ repository: notesRepository, events: core.events, clock: shared.clock });
  const album = new AlbumService({ repository: albumRepository, events: core.events, clock: shared.clock });
  const activity = new LifeActivityService({ calendar, notes, album, events: core.events, clock: shared.clock });

  return {
    calendar,
    notes,
    album,
    activity,
    repositories: { calendar: calendarRepository, notes: notesRepository, album: albumRepository }
  };
}
