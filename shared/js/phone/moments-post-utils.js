/* Moments post normalization shared by moments.html and my-moments.html.
 * Pure functions only: no storage writes, no DOM. Stored post format is
 * unchanged — publishers already save images[] (<=9 data URLs) plus the
 * legacy single `image`, and comments are dual-written to comments[]
 * (new) and commentList[] (legacy). Readers must merge both fields
 * instead of letting an empty array on one side shadow the other. */
(function (global) {
  'use strict';

  var SAFE_IMAGE = /^data:image\/(jpeg|png|webp|gif)[;,]/i;
  var MAX_IMAGES = 9;

  function safeImage(value) {
    return typeof value === 'string' && SAFE_IMAGE.test(value) ? value : '';
  }

  /* All renderable images of a post: images[] first (publisher order),
   * legacy image/imageData as fallback when the array is absent/empty.
   * De-duplicated, capped at the publisher's 9. */
  function postImages(post) {
    if (!post || typeof post !== 'object') return [];
    var out = [];
    var seen = Object.create(null);
    function push(value) {
      var src = safeImage(value);
      if (src && !seen[src] && out.length < MAX_IMAGES) {
        seen[src] = true;
        out.push(src);
      }
    }
    if (Array.isArray(post.images)) post.images.forEach(push);
    if (!out.length) {
      push(post.image);
      if (!out.length) push(post.imageData);
    }
    return out;
  }

  function normalizeComment(c) {
    if (!c || typeof c !== 'object') return null;
    var ts = Number(c.timestamp != null ? c.timestamp : c.time) || 0;
    return {
      author: c.author || c.name || '匿名用户',
      avatar: typeof c.avatar === 'string' ? c.avatar : '',
      text: typeof c.text === 'string' ? c.text : '',
      image: safeImage(c.image),
      replyToName: c.replyToName || '',
      timestamp: ts,
      time: ts
    };
  }

  /* Union of comments[] and commentList[]. The same comment dual-written
   * to both arrays (my-moments) collapses to one row; rows unique to
   * either side survive. Identity = author+text+image+timestamp, so two
   * genuinely identical comments at the same millisecond also collapse —
   * acceptable versus double-counting every dual-written comment. */
  function mergeComments(post) {
    if (!post || typeof post !== 'object') return [];
    var out = [];
    var seen = Object.create(null);
    [post.comments, post.commentList].forEach(function (list) {
      if (!Array.isArray(list)) return;
      list.forEach(function (raw) {
        var c = normalizeComment(raw);
        if (!c) return;
        var key = [c.author, c.text, c.image, c.timestamp].join('\u0000');
        if (seen[key]) return;
        seen[key] = true;
        out.push(c);
      });
    });
    out.sort(function (a, b) { return a.timestamp - b.timestamp; });
    return out;
  }

  global.MomentsPostUtils = Object.freeze({
    postImages: postImages,
    mergeComments: mergeComments,
    safeImage: safeImage
  });
})(typeof window !== 'undefined' ? window : globalThis);
