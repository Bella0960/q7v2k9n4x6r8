/* Memory Space 键盘可见性适配：不参与记忆数据、角色切换或 Studio 业务。 */
(function () {
  'use strict';

  function isEditable(target) {
    return target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) &&
      !['checkbox', 'radio', 'range', 'button', 'submit'].includes(target.type);
  }

  function scrollIntoView(field) {
    window.setTimeout(function () {
      if (document.activeElement !== field) return;
      field.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
    }, 120);
  }

  document.addEventListener('focusin', function (event) {
    if (!isEditable(event.target)) return;
    document.documentElement.classList.add('mao-memory-keyboard-open');
    scrollIntoView(event.target);
  });

  document.addEventListener('focusout', function () {
    window.setTimeout(function () {
      if (!isEditable(document.activeElement)) {
        document.documentElement.classList.remove('mao-memory-keyboard-open');
      }
    }, 80);
  });

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', function () {
      if (isEditable(document.activeElement)) scrollIntoView(document.activeElement);
    });
  }
})();
