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
    const size = parseFloat(getComputedStyle(field).fontSize);
    if (size > 0 && size < 16) field.style.setProperty('font-size', '16px', 'important');
  }
  function onTarget(event) {
    const target = event.target.closest && event.target.closest(fields + ',label');
    prepare(target && target.tagName === 'LABEL' ? target.control : target);
  }
  document.addEventListener('pointerdown', onTarget, {capture:true, passive:true});
  document.addEventListener('focusin', onTarget, true);
  document.querySelectorAll(fields).forEach(prepare);
})();
