
(function () {
  'use strict';
  var shell = document.querySelector('.terminal-shell');
  if (!shell) return;
  var home = document.getElementById('terminalHome');
  var experience = document.getElementById('terminalExperience');
  var rail = document.getElementById('terminalPages');
  var mask = document.getElementById('terminalTransition');
  var pageNumber = document.getElementById('terminalPageNumber');
  var pages = Array.prototype.slice.call(rail ? rail.querySelectorAll('.terminal-page') : []);
  var activeIndex = 0;
  var lastOrigin = { x: 50, y: 50 };
  var scrollTimer = 0;
  var transitionTimer = 0;

  function setOrigin(x, y) {
    var rect = shell.getBoundingClientRect();
    lastOrigin = {
      x: Math.max(0, Math.min(rect.width, Number(x) - rect.left)),
      y: Math.max(0, Math.min(rect.height, Number(y) - rect.top))
    };
    mask.style.setProperty('--terminal-origin-x', lastOrigin.x + 'px');
    mask.style.setProperty('--terminal-origin-y', lastOrigin.y + 'px');
  }

  function animateNumber(index) {
    if (!pageNumber) return;
    var next = String(index + 1).padStart(2, '0');
    if (pageNumber.textContent === next) return;
    pageNumber.classList.remove('is-liquid');
    pageNumber.textContent = next;
    void pageNumber.offsetWidth;
    pageNumber.classList.add('is-liquid');
    window.setTimeout(function () { pageNumber.classList.remove('is-liquid'); }, 520);
  }

  function updatePage(index) {
    index = Math.max(0, Math.min(pages.length - 1, index));
    if (index === activeIndex && pageNumber) {
      pages.forEach(function (page, pageIndex) { page.classList.toggle('is-current', pageIndex === index); });
      return;
    }
    activeIndex = index;
    animateNumber(index);
    pages.forEach(function (page, pageIndex) { page.classList.toggle('is-current', pageIndex === index); });
  }

  function openPage(index, origin) {
    if (!rail || !pages[index]) return;
    window.clearTimeout(transitionTimer);
    if (origin) setOrigin(origin.x, origin.y);
    else setOrigin(window.innerWidth / 2, window.innerHeight / 2);
    experience.classList.remove('is-closing');
    experience.classList.add('is-active');
    experience.setAttribute('aria-hidden', 'false');
    home.classList.add('is-covered');
    rail.scrollLeft = index * rail.clientWidth;
    updatePage(index);
    mask.classList.remove('is-closing', 'is-opening');
    void mask.offsetWidth;
    mask.classList.add('is-opening');
    transitionTimer = window.setTimeout(function () {
      mask.classList.remove('is-opening');
      mask.style.clipPath = 'none';
    }, 460);
  }

  function closePages() {
    if (!experience.classList.contains('is-active')) return;
    window.clearTimeout(transitionTimer);
    mask.classList.remove('is-opening', 'is-closing');
    mask.style.clipPath = 'circle(150vmax at ' + lastOrigin.x + 'px ' + lastOrigin.y + 'px)';
    void mask.offsetWidth;
    mask.classList.add('is-closing');
    home.classList.remove('is-covered');
    experience.classList.add('is-closing');
    experience.setAttribute('aria-hidden', 'true');
    transitionTimer = window.setTimeout(function () {
      experience.classList.remove('is-active', 'is-closing');
      mask.classList.remove('is-closing');
      mask.style.clipPath = '';
    }, 380);
  }

  function navigate(route) {
    if (!route) return;
    window.location.href = route;
  }

  document.querySelectorAll('[data-open-index]').forEach(function (button) {
    button.addEventListener('click', function () {
      var rect = button.getBoundingClientRect();
      openPage(Number(button.getAttribute('data-open-index')), {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2
      });
    });
  });

  shell.addEventListener('click', function (event) {
    var route = event.target.closest('[data-route]');
    if (route) {
      event.preventDefault();
      navigate(route.getAttribute('data-route'));
      return;
    }
    var action = event.target.closest('[data-action]');
    if (!action) return;
    var name = action.getAttribute('data-action');
    if (name === 'back' || name === 'home') {
      closePages();
    } else if (name === 'api') {
      var panel = document.getElementById('api-panel');
      if (panel) panel.style.display = 'flex';
    } else if (name === 'language' && typeof window.openChatLangSheet === 'function') {
      window.openChatLangSheet();
    }
  });

  if (rail) {
    rail.addEventListener('scroll', function () {
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(function () {
        var width = rail.clientWidth || 1;
        updatePage(Math.round(rail.scrollLeft / width));
      }, 90);
    }, { passive: true });
    rail.addEventListener('scrollend', function () {
      var width = rail.clientWidth || 1;
      updatePage(Math.round(rail.scrollLeft / width));
    });
  }

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    var apiPanel = document.getElementById('api-panel');
    if (apiPanel && apiPanel.style.display !== 'none') {
      apiPanel.style.display = 'none';
      return;
    }
    if (experience.classList.contains('is-active')) closePages();
  });

  function persistBoolean(key, input, eventName) {
    if (!input) return;
    function read() {
      try { return window.localStorage.getItem(key) !== '0'; }
      catch (error) { return true; }
    }
    var confirmed = read();
    input.checked = confirmed;
    input.addEventListener('change', function () {
      var value = input.checked ? '1' : '0';
      try {
        window.localStorage.setItem(key, value);
        if (window.localStorage.getItem(key) !== value) throw new Error('保存未确认');
      } catch (error) {
        input.checked = confirmed;
        window.alert('设置未能保存，请检查浏览器存储空间后重试。');
        return;
      }
      confirmed = value === '1';
      if (eventName) {
        try { window.dispatchEvent(new Event(eventName)); } catch (error) {}
      }
      if (key === 'settings_home_indicator_visible' && typeof window.__statusbarControlApply === 'function') {
        window.__statusbarControlApply();
      }
      if (key === 'settings_dock_nav_visible' && typeof window.MAOMAOApplyDockVisibility === 'function') {
        window.MAOMAOApplyDockVisibility();
      }
    });
    window.addEventListener('storage', function (event) {
      if (!event.key || event.key === key) {
        confirmed = read();
        input.checked = confirmed;
      }
    });
    window.addEventListener('pageshow', function () {
      confirmed = read();
      input.checked = confirmed;
    });
  }

  persistBoolean('settings_home_indicator_visible', document.getElementById('homeIndicatorToggle'), 'maomao:home-indicator-change');
  persistBoolean('settings_dock_nav_visible', document.getElementById('dockNavigationToggle'), 'maomao:dock-visibility-change');

  function syncApiProvider() {
    var label = document.getElementById('terminalApiProvider');
    if (!label) return;
    try {
      var profile = JSON.parse(localStorage.getItem('api_settings') || '{}');
      var names = { openai:'OPENAI', deepseek:'DEEPSEEK', gemini:'GEMINI', moonshot:'MOONSHOT', zhipu:'ZHIPU', siliconflow:'SILICONFLOW', custom:'CUSTOM' };
      label.textContent = names[String(profile.provider || 'openai').toLowerCase()] || 'CUSTOM';
    } catch (error) { label.textContent = 'OPENAI'; }
  }
  syncApiProvider();
  window.addEventListener('storage', function (event) {
    if (!event.key || event.key === 'api_settings' || event.key === 'api_active_profile') syncApiProvider();
  });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) syncApiProvider();
  });

  updatePage(0);
})();
