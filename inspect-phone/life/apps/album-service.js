import { LifeError } from '../life-contracts.js';
import { LifeAppService } from './life-app-service.js';

export const ALBUM_CATEGORIES = Object.freeze(['selfie', 'daily', 'travel', 'event', 'people', 'food', 'other']);

export class AlbumService extends LifeAppService {
  constructor(options = {}) {
    super({ app: 'album', ...options });
    this.idPrefix = 'photo';
  }

  validateCreate(input = {}) {
    const description = String(input.description || input.caption || '').trim().slice(0, 4000);
    const imageRef = String(input.imageRef || input.src || '').trim().slice(0, 2_000_000);
    if (!description && !imageRef) {
      throw new LifeError('PHOTO_EMPTY', '照片描述和图片引用至少需要一项');
    }

    const takenAt = Number(input.takenAt ?? input.occurredAt ?? this.now());
    if (!Number.isFinite(takenAt) || takenAt < 0) {
      throw new LifeError('PHOTO_TIME_INVALID', '拍摄时间无效');
    }
    if (takenAt > this.now() + 60_000) {
      throw new LifeError('PHOTO_TIME_IN_FUTURE', '拍摄时间不能位于未来');
    }

    const category = ALBUM_CATEGORIES.includes(input.category) ? input.category : 'daily';
    const albums = Array.isArray(input.albums)
      ? [...new Set(input.albums.map(name => String(name).trim().slice(0, 60)).filter(Boolean))].slice(0, 20)
      : [];

    return {
      description,
      imageRef: imageRef || null,
      category,
      albums,
      location: String(input.location || '').slice(0, 200),
      takenAt: Math.floor(takenAt),
      correlationId: input.correlationId || null,
      relatedEventIds: Array.isArray(input.relatedEventIds) ? input.relatedEventIds : []
    };
  }

  validateUpdate(patch = {}, current) {
    return this.validateCreate({ ...current, ...patch });
  }

  filterItems(items, options = {}) {
    let result = items;
    if (options.category) result = result.filter(item => item.category === options.category);
    if (options.album) result = result.filter(item => item.albums?.includes(options.album));
    if (options.from != null) result = result.filter(item => item.takenAt >= Number(options.from));
    if (options.to != null) result = result.filter(item => item.takenAt <= Number(options.to));
    if (options.query) result = result.filter(item => this.matchesQuery(item, options.query));
    return result;
  }

  searchText(item) {
    return [item.description, item.location, item.category, ...(item.albums || [])]
      .join(' ')
      .toLowerCase();
  }

  albums() {
    const root = this.repository.read();
    const names = new Set();
    root?.items.forEach(item => (item.albums || []).forEach(name => names.add(name)));
    return [...names].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }
}
