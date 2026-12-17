import { LifeError } from '../life-contracts.js';
import { LifeAppService } from './life-app-service.js';

export const NOTE_CATEGORIES = Object.freeze(['note', 'todo', 'idea', 'journal']);

export class NotesService extends LifeAppService {
  constructor(options = {}) {
    super({ app: 'notes', ...options });
    this.idPrefix = 'note';
  }

  validateCreate(input = {}) {
    const title = String(input.title || '').trim().slice(0, 160);
    const content = String(input.content ?? input.text ?? '').trim().slice(0, 20000);
    if (!title && !content) throw new LifeError('NOTE_EMPTY', '备忘录标题和内容不能同时为空');

    const category = NOTE_CATEGORIES.includes(input.category) ? input.category : 'note';
    const tags = Array.isArray(input.tags)
      ? [...new Set(input.tags.map(tag => String(tag).trim().slice(0, 30)).filter(Boolean))].slice(0, 30)
      : [];

    return {
      title,
      content,
      category,
      tags,
      pinned: Boolean(input.pinned),
      completed: category === 'todo' ? Boolean(input.completed) : false,
      dueAt: input.dueAt == null || input.dueAt === '' ? null : Number(input.dueAt),
      correlationId: input.correlationId || null,
      relatedEventIds: Array.isArray(input.relatedEventIds) ? input.relatedEventIds : []
    };
  }

  validateUpdate(patch = {}, current) {
    const next = this.validateCreate({ ...current, ...patch });
    if (patch.completed !== undefined) next.completed = Boolean(patch.completed);
    if (patch.pinned !== undefined) next.pinned = Boolean(patch.pinned);
    return next;
  }

  filterItems(items, options = {}) {
    let result = items;
    if (options.category) result = result.filter(item => item.category === options.category);
    if (options.tag) result = result.filter(item => item.tags?.includes(options.tag));
    if (options.completed === true) result = result.filter(item => item.completed === true);
    if (options.completed === false) result = result.filter(item => item.completed !== true);
    if (options.query) result = result.filter(item => this.matchesQuery(item, options.query));
    if (options.dueBefore != null) result = result.filter(item => item.dueAt && item.dueAt <= Number(options.dueBefore));
    return result;
  }

  searchText(item) {
    return [item.title, item.content, ...(item.tags || [])].join(' ').toLowerCase();
  }

  async toggleCompleted(id, completed, options = {}) {
    return this.update(id, { completed: Boolean(completed) }, options);
  }
}
