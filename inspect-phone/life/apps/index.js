import { LifeAppRepository } from './life-app-repository.js';
import { CalendarService } from './calendar-service.js';
import { NotesService } from './notes-service.js';
import { AlbumService } from './album-service.js';
import { FinanceService } from './finance-service.js';
import { ShoppingService } from './shopping-service.js';
import { TakeoutService } from './takeout-service.js';

/**
 * 一次跨应用生活活动的应用层协调器。
 * 它只负责用同一个 correlationId 串联各应用公开服务，不直接读写各应用 Repository。
 */
export class LifeActivityService {
  constructor({ events, calendar, notes, album, clock = null } = {}) {
    this.events = events;
    this.calendar = calendar;
    this.notes = notes;
    this.album = album;
    this.clock = clock;
  }

  /**
   * 记录一次已经发生的生活活动，并按需创建日程、笔记和照片。
   * input: { type,title,description,occurredAt,location,calendar,note,album,correlationId }
   */
  async recordActivity(input = {}) {
    if (!this.events) throw new Error('LifeActivityService 需要 LifeEventService');
    const occurredAt = Number(input.occurredAt) || this.clock?.() || Date.now();
    const correlationId = input.correlationId || `cor_${input.type || 'activity'}_${occurredAt}_${Math.random().toString(36).slice(2, 10)}`;
    const errors = [];

    const parent = await this.events.record({
      type: `activity.${input.type || 'occurred'}`,
      sourceApp: 'life-activity',
      origin: input.origin || 'role_action',
      occurredAt,
      correlationId,
      title: input.title || '生活活动',
      description: input.description || '',
      data: { ...(input.data || {}), location: input.location || null }
    });

    const result = {
      ok: true,
      correlationId,
      parentEventId: parent?.id || null,
      calendar: null,
      note: null,
      album: null,
      photos: [],
      errors
    };
    const relatedEventIds = parent?.id ? [parent.id] : [];

    if (input.calendar !== false && this.calendar) {
      try {
        const schedule = input.calendar || {};
        result.calendar = await this.calendar.create({
          title: schedule.title || input.title || '生活安排',
          description: schedule.description || input.description || '',
          category: schedule.category || 'activity',
          location: schedule.location || input.location || '',
          startsAt: schedule.startsAt || occurredAt,
          endsAt: schedule.endsAt || (occurredAt + 60 * 60 * 1000),
          allDay: Boolean(schedule.allDay),
          reminderMinutes: schedule.reminderMinutes ?? null,
          status: schedule.status || 'completed',
          correlationId,
          relatedEventIds
        });
        if (result.calendar.lifeEventId) relatedEventIds.push(result.calendar.lifeEventId);
      } catch (error) {
        errors.push({ app: 'calendar', code: error.code || 'ACTIVITY_CALENDAR_FAILED', message: error.message });
      }
    }

    if (input.note !== false && this.notes) {
      try {
        const note = input.note || {};
        result.note = await this.notes.create({
          title: note.title || input.title || '日常记录',
          content: note.content || input.description || '',
          category: note.category || 'daily',
          tags: note.tags || [],
          occurredAt: note.occurredAt || occurredAt,
          correlationId,
          relatedEventIds
        });
        if (result.note.lifeEventId) relatedEventIds.push(result.note.lifeEventId);
      } catch (error) {
        errors.push({ app: 'notes', code: error.code || 'ACTIVITY_NOTE_FAILED', message: error.message });
      }
    }

    const albumInput = input.album;
    const photoInputs = Array.isArray(input.photos)
      ? input.photos
      : (input.photo ? [input.photo] : (albumInput && albumInput !== false ? [albumInput] : []));

    if (photoInputs.length && this.album) {
      for (const photo of photoInputs) {
        try {
          const saved = await this.album.create({
            title: photo.title || input.title || '生活照片',
            description: photo.description || input.description || '',
            category: photo.category || 'life',
            albumId: photo.albumId || null,
            imageRef: photo.imageRef || null,
            location: photo.location || input.location || '',
            takenAt: photo.takenAt || occurredAt,
            correlationId,
            relatedEventIds
          });
          result.photos.push(saved);
          if (!result.album) result.album = saved;
          if (saved.lifeEventId) relatedEventIds.push(saved.lifeEventId);
        } catch (error) {
          errors.push({ app: 'album', code: error.code || 'ACTIVITY_ALBUM_FAILED', message: error.message });
        }
      }
    }

    result.ok = errors.length === 0;
    return result;
  }
}

export function createLifeApps(coreOrDeps, maybeOptions = {}) {
  const core = coreOrDeps?.repository ? coreOrDeps : null;
  const roleId = core?.repository.roleId || coreOrDeps?.roleId;
  const accountId = core?.repository.accountId ?? coreOrDeps?.accountId ?? null;
  const events = core?.events || coreOrDeps?.events;
  const clock = maybeOptions.clock || core?.clock || coreOrDeps?.clock || null;
  const storage = core?.repository.storage || maybeOptions.storage || globalThis.localStorage;

  if (!roleId || !events) {
    throw new Error('createLifeApps 需要 roleId 和 LifeEventService');
  }
  const makeRepository = app => new LifeAppRepository({
    app,
    accountId,
    roleId,
    storage,
    clock
  });
  const common = { events, clock };

  const calendar = new CalendarService({ repository: makeRepository('calendar'), ...common });
  const notes = new NotesService({ repository: makeRepository('notes'), ...common });
  const album = new AlbumService({ repository: makeRepository('album'), ...common });
  const finance = new FinanceService({ repository: makeRepository('finance'), ...common });
  const shopping = new ShoppingService({ repository: makeRepository('shopping'), ...common, finance });
  const takeout = new TakeoutService({ repository: makeRepository('takeout'), ...common, finance });
  const activity = new LifeActivityService({ events, calendar, notes, album, clock });

  return { calendar, notes, album, finance, shopping, takeout, activity };
}

export {
  CalendarService,
  NotesService,
  AlbumService,
  FinanceService,
  ShoppingService,
  TakeoutService
};
