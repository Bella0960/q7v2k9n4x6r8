// WebKit may zoom the viewport before a small text field receives focus.
// Measure before the default tap action and cover programmatic focus too.
(function () {
  'use strict';
  if (!/iPhone|iPad|iPod/.test(navigator.userAgent) &&
      !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return;

  // Safari chooses touch-action at the first contact. A second finger
  // arriving mid-drag must not turn that operation into a viewport zoom.
  const home = document.querySelector('body.maomao-home #homeScreen');
  if (home) home.addEventListener('gesturestart', function (event) {
    if (event.cancelable && (home.hasAttribute('data-mao-launching') ||
        document.body.matches('.home-dragging, .home-paging'))) event.preventDefault();
  }, {passive:false});

  const fields = 'input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]';
  function prepare(field) {
    if (!field || !field.matches || !field.matches(fields) || field.disabled || field.readOnly) return;
    if (field.tagName === 'INPUT' && !/^(text|email|search|url|tel|password|number)$/.test(field.type)) return;
    // Undo our own earlier raise before measuring: a theme may have grown
    // the field past 16px since, and the inline value must not pin it down.
    if (field.dataset.maoIosInputSize) {
      field.style.removeProperty('font-size');
      delete field.dataset.maoIosInputSize;
    }
    const size = parseFloat(getComputedStyle(field).fontSize);
    if (size > 0 && size < 16) {
      field.style.setProperty('font-size', '16px', 'important');
      field.dataset.maoIosInputSize = '1';
    }
  }
  function onTarget(event) {
    const target = event.target.closest && event.target.closest(fields + ',label');
    prepare(target && target.tagName === 'LABEL' ? target.control : target);
  }
  document.addEventListener('pointerdown', onTarget, {capture:true, passive:true});
  document.addEventListener('focusin', onTarget, true);
  // No page-wide sweep: raising every small field at load would pin theme
  // sizes (e.g. a 17px chat input) to 16px before they ever apply. Only a
  // field already focused when this runs needs the raise now.
  if (document.activeElement) prepare(document.activeElement);
})();
