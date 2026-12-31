/* 信封定版阅读层（正式入口接线）
 * 流程：信封 → 打开 → 抽出信纸 → 三折展开 → 看信；长信一叠逐张翻，短信一页。
 * 边界：不读/不写存储，不碰账号隔离；只呈现 envelope.html 原逻辑已打开的那封信，
 *       写信、回信、请 TA 回信、编辑、删除、返回全部保留原有入口。
 * 防裁切：测量宽度=纸面真实内宽，纸高随手机高度走，正文底边距纸边至少 40px，
 *         字体迟到/旋转/尺寸变化后重新分页；落款只在最后一张完整出现。 */
(function () {
  'use strict';
  var detailView = document.getElementById('detailView');
  var detailMain = document.getElementById('detailMain');
  if (!detailView || !detailMain) return;
  detailView.classList.add('env-final');

  function $(id) { return document.getElementById(id); }
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  /* ---------- 舞台 DOM（与定版预览同构） ---------- */
  var stage = document.createElement('div');
  stage.className = 'env-final-stage';
  stage.id = 'envFinalStage';
  stage.innerHTML =
    '<div class="env-final-shadow" id="envFinalShadow"></div>' +
    '<div class="env-final-envelope" id="envFinalEnvelope" role="button" tabindex="0" aria-label="打开这封信">' +
      '<div class="env-final-env-back"></div>' +
      '<div class="env-final-env-front">' +
        '<div class="env-final-fold-l"></div><div class="env-final-fold-r"></div>' +
        '<div class="env-final-stamp">POST<br>· 26 ·</div>' +
        '<div class="env-final-recipient"><small>TO / 收件人</small><strong id="envFinalRecipient">—</strong></div>' +
        '<div class="env-final-sender" id="envFinalSender">From —</div>' +
      '</div>' +
      '<div class="env-final-mouth"></div><div class="env-final-flap" id="envFinalFlap"></div>' +
    '</div>' +
    '<div class="env-final-stack" id="envFinalStack2"></div>' +
    '<div class="env-final-stack" id="envFinalStack1"></div>' +
    '<div class="env-final-letter" id="envFinalLetter" aria-label="三折信纸">' +
      '<section class="env-final-panel env-panel-top" id="envPanelTop">' +
        '<div class="env-face env-front"><div class="env-final-page" data-env-page></div><div class="env-final-shade" id="envShadeTop"></div></div>' +
        '<div class="env-face env-back"><small>PRIVATE LETTER · SEALED</small><strong id="envBackRecipient">—</strong><small id="envBackNumber">No. 001</small></div>' +
      '</section>' +
      '<section class="env-final-panel env-panel-mid" id="envPanelMid">' +
        '<div class="env-face env-front"><div class="env-final-page" data-env-page></div></div>' +
        '<div class="env-face env-back"><small>—</small></div>' +
      '</section>' +
      '<section class="env-final-panel env-panel-bottom" id="envPanelBottom">' +
        '<div class="env-face env-front"><div class="env-final-page" data-env-page></div><div class="env-final-shade" id="envShadeBottom"></div></div>' +
        '<div class="env-face env-back"><small>FROM</small><strong style="font-size:20px" id="envBackSender">—</strong></div>' +
      '</section>' +
    '</div>' +
    '<div class="env-final-pager" id="envFinalPager" aria-live="polite"></div>';
  detailMain.appendChild(stage);

  var envelopeEl = $('envFinalEnvelope'), letterEl = $('envFinalLetter'), flapEl = $('envFinalFlap');
  var data = null, pages = [[]], pageIdx = 0;
  var opened = false, busy = false, token = 0, setupKey = null;
  var finalTransform = 'translate(-50%,-50%) rotate(.6deg) scale(1)';

  /* ---------- 读取原逻辑已打开的信（不另读存储，账号隔离不变） ---------- */
  function extractData() {
    /* 优先原文：旧三折面板在段内句末切分，拼面板会把一段假拆成两段；
       原文由原逻辑打开信件时写入 detailView.dataset，账号隔离不变。 */
    var original = ('letterContent' in detailView.dataset)
      ? detailView.dataset.letterContent : null;
    var parts = ['paperTopText', 'paperMidText', 'paperBottomText']
      .map(function (id) { var el = $(id); return el ? el.textContent : ''; })
      .filter(function (t) { return t && t.trim(); });
    var images = [];
    var imgBox = $('paperImages');
    if (imgBox) imgBox.querySelectorAll('img').forEach(function (img) { if (img.getAttribute('src')) images.push(img.getAttribute('src')); });
    var env = $('detailEnvelope');
    return {
      title: ($('paperTitle') || {}).textContent || '',
      sender: ($('paperSender') || {}).textContent || '未署名',
      recipient: ($('detailRecipient') || {}).textContent || '—',
      number: ($('paperNumber') || {}).textContent || 'No. 001',
      date: ($('paperDate') || {}).textContent || '',
      content: original !== null ? original : parts.join('\n\n'),
      images: images,
      color: env ? (env.style.getPropertyValue('--env') || '#F0EADF') : '#F0EADF'
    };
  }
  function isDarkColor(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return false;
    var n = parseInt(m[1], 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.35;
  }

  /* ---------- 分页：写满但不斩字，底部留白完整 ---------- */
  var BOTTOM_RESERVE = 40;
  function pageHTML(units, idx, withSignoff) {
    var h = '<div class="env-meta"><span>' + escapeHtml(data.number) + '</span><span>' + escapeHtml(data.date) + '</span></div>';
    if (idx === 0 && data.title) h += '<h2>' + escapeHtml(data.title) + '</h2>';
    var openP = false;
    units.forEach(function (u) {
      if (u.type === 'img') {
        if (openP) { h += '</p>'; openP = false; }
        h += '<div class="env-img"><img src="' + escapeHtml(u.src) + '" alt="信件附图"></div>';
      } else if (u.cont && openP) {
        h += escapeHtml(u.text);
      } else {
        if (openP) h += '</p>';
        h += '<p>' + escapeHtml(u.text); openP = true;
      }
    });
    if (openP) h += '</p>';
    if (withSignoff) {
      h += '<div class="env-signoff"><div><div class="env-warmly">Warmly,</div>' +
        '<div class="env-sig">' + escapeHtml(data.sender) + '</div></div>' +
        '<div class="env-place">' + escapeHtml(data.recipient) + '</div></div>';
    }
    return h;
  }
  function buildUnits() {
    var units = [];
    String(data.content || '').split(/\n\s*\n/).forEach(function (para) {
      var t = para.trim();
      if (t) units.push({ type: 'p', text: t });
    });
    data.images.forEach(function (src) { units.push({ type: 'img', src: src }); });
    return units;
  }
  function paginate() {
    var units = buildUnits();
    if (!units.length) return [[]];
    var probe = document.createElement('div');
    probe.className = 'env-final-page';
    /* 测量宽度=纸面真实内宽（信纸宽-左右边框），旧测量偏宽是底部横斩的根源 */
    var paperW = Math.max(200, (letterEl.offsetWidth || Math.min(innerWidth * 0.88, 430)) - 2);
    probe.style.cssText = 'position:absolute;visibility:hidden;left:-9999px;top:0;height:auto;width:' + paperW + 'px';
    stage.appendChild(probe);
    var pageH = ($('envPanelTop').offsetHeight || 136) * 3;
    function fits(list, idx, withSignoff) {
      probe.innerHTML = pageHTML(list, idx, withSignoff);
      var last = probe.lastElementChild;
      if (!last) return true;
      var bottom = last.getBoundingClientRect().bottom - probe.getBoundingClientRect().top;
      return bottom + BOTTOM_RESERVE <= pageH;
    }
    var result = [[]];
    function cur() { return result[result.length - 1]; }
    function addUnit(unit, isFinal) {
      if (fits(cur().concat([unit]), result.length - 1, isFinal)) { cur().push(unit); return; }
      if (unit.type === 'img') {
        if (cur().length) result.push([]);
        cur().push(unit);
        if (!isFinal) result.push([]); /* 附图独占一页，加载后撑高也不会挤掉正文 */
        return;
      }
      var sentences = unit.text.match(/[^。！？…]+[。！？…]+[”’」』）)]?|[^。！？…]+$/g) || [unit.text];
      if (sentences.length > 1) {
        sentences.forEach(function (s, i) {
          addUnit({ type: 'p', text: s, cont: i > 0 || unit.cont }, isFinal && i === sentences.length - 1);
        });
        return;
      }
      var clauses = unit.text.match(/[^，、；：,;:]+[，、；：,;:]+|[^，、；：,;:]+$/g) || [unit.text];
      if (clauses.length > 1) {
        clauses.forEach(function (s, i) {
          addUnit({ type: 'p', text: s, cont: i > 0 || unit.cont }, isFinal && i === clauses.length - 1);
        });
        return;
      }
      /* 无标点超长段：按字二分填满，完整呈现优先，绝不溢出纸边 */
      if (cur().length) result.push([]);
      var chars = Array.from(unit.text), lo = 1, hi = chars.length, best = 1;
      while (lo <= hi) {
        var mid = (lo + hi) >> 1;
        var trial = { type: 'p', text: chars.slice(0, mid).join(''), cont: unit.cont };
        if (fits([trial], result.length - 1, isFinal && mid === chars.length)) { best = mid; lo = mid + 1; }
        else hi = mid - 1;
      }
      cur().push({ type: 'p', text: chars.slice(0, best).join(''), cont: unit.cont });
      if (best < chars.length) {
        result.push([]);
        addUnit({ type: 'p', text: chars.slice(best).join(''), cont: true }, isFinal);
      }
    }
    units.forEach(function (u, i) { addUnit(u, i === units.length - 1); });
    stage.removeChild(probe);
    return result.filter(function (p) { return p.length; });
  }

  function renderPage() {
    var html = pageHTML(pages[pageIdx] || [], pageIdx, pageIdx === pages.length - 1);
    stage.querySelectorAll('[data-env-page]').forEach(function (el) { el.innerHTML = html; });
    var pager = $('envFinalPager');
    pager.textContent = pages.length > 1 ? (pageIdx + 1) + ' / ' + pages.length : '';
    pager.classList.toggle('show', pages.length > 1);
    var remain = pages.length - 1 - pageIdx;
    $('envFinalStack1').style.opacity = remain >= 1 && opened ? '1' : '0';
    $('envFinalStack2').style.opacity = remain >= 2 && opened ? '1' : '0';
    $('envFinalStack1').style.transform = 'translate(-49.3%,-49.5%) rotate(1.6deg)';
    $('envFinalStack2').style.transform = 'translate(-50.7%,-49.7%) rotate(-2.1deg)';
    detailView.classList.toggle('env-last-page', opened && pageIdx === pages.length - 1);
  }

  /* ---------- 三折与打开流程（定版预览时间线） ---------- */
  function setPanel(el, deg, shadeEl) {
    el.style.transform = 'rotateX(' + deg + 'deg)';
    var showBack = Math.cos(deg * Math.PI / 180) < 0;
    var front = el.querySelector('.env-front'), back = el.querySelector('.env-back');
    if (front) front.style.visibility = showBack ? 'hidden' : 'visible';
    if (back) back.style.visibility = showBack ? 'visible' : 'hidden';
    if (shadeEl) shadeEl.style.opacity = String(Math.sin(Math.abs(deg) * Math.PI / 180) * 0.9);
  }
  function resetStage() {
    token++; busy = false; opened = false; pageIdx = 0;
    flapEl.style.transform = 'none'; flapEl.style.opacity = '1';
    envelopeEl.style.transform = 'translate(-50%,-50%) rotate(-1.6deg)';
    envelopeEl.style.opacity = '1'; envelopeEl.style.pointerEvents = '';
    letterEl.classList.remove('extract', 'flip');
    letterEl.style.transform = 'translate(-50%,-50%) rotate(-1.6deg) scale(.94)';
    letterEl.style.filter = '';
    setPanel($('envPanelTop'), 180, $('envShadeTop'));
    setPanel($('envPanelBottom'), -180, $('envShadeBottom'));
    $('envFinalShadow').style.transform = 'none';
    $('envFinalShadow').style.opacity = '1';
    detailView.classList.remove('env-final-opened', 'env-last-page');
    renderPage();
  }
  function easeInOut(p) { return p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; }
  function easeOut(p) { return 1 - Math.pow(1 - p, 3); }
  function seg(t, start, dur) { return Math.min(1, Math.max(0, (t - start) / dur)); }
  function lerp(a, b, p) { return a + (b - a) * p; }

  function openFlow() {
    if (busy || opened || !data) return;
    busy = true; opened = true;
    var my = token;
    envelopeEl.style.pointerEvents = 'none';
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) {
      flapEl.style.transform = 'rotateX(178deg)'; flapEl.style.opacity = '.55';
      letterEl.classList.add('extract');
      envelopeEl.style.transform = 'translate(-60%,-30%) rotate(-7deg) scale(.97)';
      envelopeEl.style.opacity = '.92';
      letterEl.style.transform = finalTransform;
      setPanel($('envPanelTop'), 0, $('envShadeTop'));
      setPanel($('envPanelBottom'), 0, $('envShadeBottom'));
      busy = false;
      detailView.classList.add('env-final-opened');
      renderPage();
      return;
    }
    var t0 = performance.now();
    function frame(now) {
      if (my !== token) return;
      var t = now - t0;
      var pFlap = easeInOut(seg(t, 0, 760));
      flapEl.style.transform = 'rotateX(' + (lerp(0, 178, pFlap) + Math.sin(pFlap * Math.PI) * 4 * (1 - pFlap)) + 'deg)';
      flapEl.style.opacity = String(lerp(1, .55, pFlap));
      var pStraight = easeOut(seg(t, 0, 600));
      var pRetreat = easeInOut(seg(t, 1350, 700));
      envelopeEl.style.transform = 'translate(' + lerp(-50, -60, pRetreat) + '%,' +
        (lerp(-50, -30, pRetreat) + Math.sin(seg(t, 520, 1180) * Math.PI) * 0.8) + '%) rotate(' +
        lerp(lerp(-1.6, 0, pStraight), -7, pRetreat) + 'deg) scale(' + lerp(1, .97, pRetreat) + ')';
      envelopeEl.style.opacity = String(lerp(1, .92, pRetreat));
      var rawExtract = seg(t, 520, 1180);
      var pExtract = 1 - Math.pow(1 - rawExtract, 3);
      pExtract = pExtract * (0.92 + 0.08 * easeInOut(rawExtract));
      if (t >= 1750) letterEl.classList.add('extract');
      var pFall = easeOut(seg(t, 1600, 650));
      var letterY = lerp(lerp(-50, -98, pExtract), -50, pFall) + Math.sin(pExtract * Math.PI) * -0.6;
      var letterX = -50 + Math.sin(pExtract * Math.PI * 1.3) * 0.7 * (1 - pFall);
      var letterScale = lerp(lerp(.94, .975, pExtract), 1, pFall); /* 落定不放大，纸底完整露出 */
      var letterRot = lerp(lerp(-1.6, 0.4, pExtract), .6, seg(t, 3150, 300)) + Math.sin(pExtract * Math.PI) * -0.8 * (1 - pFall);
      var bend = Math.sin(pExtract * Math.PI) * -7 * (1 - pFall);
      letterEl.style.transform = 'translate(' + letterX + '%,' + letterY + '%) rotate(' + letterRot + 'deg) rotateX(' + bend + 'deg) scale(' + letterScale + ')';
      letterEl.style.filter = 'drop-shadow(0 ' + lerp(2, 18, pFall) + 'px ' + lerp(4, 22, pFall) + 'px rgba(45,39,28,' + lerp(.08, .18, pFall) + '))';
      $('envFinalShadow').style.transform = 'scale(' + lerp(.92, 1.08, pFall) + ')';
      $('envFinalShadow').style.opacity = String(lerp(.55, 1, pFall));
      setPanel($('envPanelTop'), lerp(180, 0, easeInOut(seg(t, 1900, 800))), $('envShadeTop'));
      setPanel($('envPanelBottom'), lerp(-180, 0, easeInOut(seg(t, 2450, 800))), $('envShadeBottom'));
      if (t < 3450) { requestAnimationFrame(frame); return; }
      letterEl.style.transform = finalTransform;
      busy = false;
      detailView.classList.add('env-final-opened');
      renderPage();
    }
    requestAnimationFrame(frame);
  }

  function flipTo(next) {
    if (!opened || busy || next < 0 || next >= pages.length) return;
    busy = true;
    letterEl.classList.add('flip');
    letterEl.style.transform = finalTransform + ' rotateY(' + (next > pageIdx ? -14 : 14) + 'deg)';
    setTimeout(function () { pageIdx = next; renderPage(); letterEl.style.transform = finalTransform; }, 230);
    setTimeout(function () { letterEl.classList.remove('flip'); busy = false; }, 480);
  }

  /* ---------- 接线：原逻辑打开信件后同步定版舞台 ---------- */
  function setup() {
    if (!detailView.classList.contains('active')) { setupKey = null; return; }
    var next = extractData();
    var key = [next.number, next.title, next.sender, next.recipient, next.content.length,
      next.content.slice(0, 24), next.content.slice(-24), next.images.length, next.color].join('|');
    if (key === setupKey) return;
    setupKey = key;
    data = next;
    envelopeEl.style.setProperty('--env', data.color);
    envelopeEl.classList.toggle('env-dark', isDarkColor(data.color));
    $('envFinalRecipient').textContent = data.recipient;
    $('envFinalSender').textContent = 'From ' + data.sender;
    $('envBackRecipient').textContent = data.recipient;
    $('envBackSender').textContent = data.sender;
    $('envBackNumber').textContent = data.number;
    pages = paginate();
    resetStage();
  }
  var setupTimer = null;
  function scheduleSetup() {
    clearTimeout(setupTimer);
    setupTimer = setTimeout(setup, 0);
  }
  new MutationObserver(scheduleSetup).observe(detailView, { attributes: true, attributeFilter: ['class'] });
  ['paperNumber', 'paperTitle', 'paperTopText', 'detailRecipient'].forEach(function (id) {
    var el = $(id);
    if (el) new MutationObserver(scheduleSetup).observe(el, { childList: true, characterData: true, subtree: true });
  });

  envelopeEl.addEventListener('click', function (e) { e.stopPropagation(); openFlow(); });
  envelopeEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openFlow(); }
  });
  var touchX = null;
  letterEl.addEventListener('pointerdown', function (e) { touchX = e.clientX; });
  letterEl.addEventListener('pointerup', function (e) {
    if (!opened || busy || pages.length < 2) return;
    var dx = touchX === null ? 0 : e.clientX - touchX;
    touchX = null;
    if (Math.abs(dx) > 42) { flipTo(pageIdx + (dx < 0 ? 1 : -1)); return; }
    var r = letterEl.getBoundingClientRect();
    flipTo(pageIdx + (e.clientX > r.left + r.width / 2 ? 1 : -1));
  });
  /* 返回/编辑走原逻辑；这里只停掉定版动画，下次打开重新密封（回看原文） */
  ['detailBack', 'detailEdit'].forEach(function (id) {
    var el = $(id);
    if (el) el.addEventListener('click', function () { token++; busy = false; setupKey = null; }, true);
  });

  /* 字体迟到/旋转/尺寸变化：重新分页，逐张仍不裁切 */
  var repaginateTimer = null;
  function repaginate() {
    if (!data || busy || !detailView.classList.contains('active')) return;
    pages = paginate();
    if (pageIdx >= pages.length) pageIdx = pages.length - 1;
    renderPage();
  }
  window.addEventListener('resize', function () {
    clearTimeout(repaginateTimer);
    repaginateTimer = setTimeout(repaginate, 160);
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(repaginate);

  /* 逐张自检：底部留白、纸底是否完整露出、页码，供双内核截图逐张验 */
  function audit() {
    var keep = pageIdx, out = [];
    var pageEl = stage.querySelector('.env-panel-bottom [data-env-page]');
    var scale = letterEl.getBoundingClientRect().width / (letterEl.offsetWidth || 1) || 1;
    for (var i = 0; i < pages.length; i++) {
      pageIdx = i; renderPage();
      var last = pageEl.lastElementChild;
      var reserve = (pageEl.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom) / scale;
      var paper = letterEl.getBoundingClientRect();
      out.push({
        page: i + 1,
        bottomReservePx: Math.round(reserve * 10) / 10,
        paperTop: Math.round(paper.top), paperBottom: Math.round(paper.bottom),
        viewportH: innerHeight,
        paperFullyVisible: paper.top >= 0 && paper.bottom <= innerHeight,
        chars: (pages[i] || []).reduce(function (n, u) { return n + (u.text ? u.text.length : 0); }, 0)
      });
    }
    pageIdx = keep; renderPage();
    return out;
  }
  window.__envelopeFinal = {
    get opened() { return opened; },
    get busy() { return busy; },
    get pages() { return pages.length; },
    get pageIdx() { return pageIdx; },
    open: openFlow, flipTo: flipTo, audit: audit
  };
  scheduleSetup();
})();
