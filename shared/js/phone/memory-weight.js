/* MAOMAO Memory Weight — 聊天长期记忆权重与淘汰（域模块，纯函数无 IO）。
 * 从 chat-detail 页面内联迁出（2026-12-12 架构整改 ARCH-DOMAIN-BOUNDARIES-20261212）。
 * 算法保持逐字段一致：半衰期按 category，重要性 1–5 归一到 0.2–1，
 * 强化次数最多 +45%，按日指数衰减；淘汰时 fixed（钉住）永不剔除。
 * 记忆的读取、保存、恢复仍归 MemoryRecall / PhoneStorage（见 memory_recall.js）。
 */
(function (global) {
  'use strict';

  var HALF_LIFE = { key: 365, anniversary: 365, plot: 21, detail: 60, preference: 60 };
  var CATEGORY_BASE = { key: 1.0, anniversary: 1.0, plot: 0.45, detail: 0.7, preference: 0.7 };

  function memoryWeight(m) {
    var anchor = m.lastReinforcedAt || m.createdAt || Date.now();
    var days = Math.max(0, (Date.now() - anchor) / 86400000);
    var half = HALF_LIFE[m.category] || 60;
    var base = CATEGORY_BASE[m.category] || 0.6;
    var imp = Number(m.importance);
    if (isNaN(imp)) imp = 3;
    imp = Math.max(1, Math.min(5, imp)) / 5;
    var repeats = Math.max(1, Number(m.reinforcementCount) || 1);
    var reinforcementBoost = Math.min(1.45, 1 + (repeats - 1) * 0.08);
    return imp * base * Math.pow(2, -days / half) * reinforcementBoost;
  }

  // M1：记忆存储上限 —— 超过 max 条时按权重淘汰最不重要的；fixed（钉住）永不淘汰
  function trimMemoriesByWeight(arr, max) {
    arr = (Array.isArray(arr) ? arr : []).filter(Boolean);
    if (arr.length <= max) return arr;
    var pinned = arr.filter(function (m) { return m.status === 'fixed'; });
    var rest = arr.filter(function (m) { return m.status !== 'fixed'; });
    var budget = Math.max(0, max - pinned.length);
    rest = rest.map(function (m) { return { m: m, w: memoryWeight(m) }; })
      .sort(function (a, b) { return b.w - a.w; })
      .slice(0, budget)
      .map(function (x) { return x.m; });
    return pinned.concat(rest);
  }

  global.MemoryWeight = {
    memoryWeight: memoryWeight,
    trimMemoriesByWeight: trimMemoriesByWeight,
    HALF_LIFE: HALF_LIFE,
    CATEGORY_BASE: CATEGORY_BASE
  };
})(typeof window !== 'undefined' ? window : this);
