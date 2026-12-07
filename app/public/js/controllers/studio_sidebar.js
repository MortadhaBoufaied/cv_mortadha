/* Studio sidebar controller: collapse / expand, persistence, and accessibility. */
(function () {
  'use strict';

  const STORAGE_KEY = 'cvbuildr.studio.sidebar';
  const COLLAPSED_CLASS = 'studio-sidebar-collapsed';
  const root = document.documentElement;
  const shell = document.querySelector('.studio-shell');

  if (!shell) return;

  const rail = document.getElementById('studioRail');
  const panel = document.getElementById('studioPanel');
  const reopenButton = document.querySelector('.studio-sidebar-reopen');
  const topbar = document.querySelector('.studio-topbar');
  const mobileNavToggle = document.querySelector('.studio-mobile-nav-toggle');
  const mainNav = document.getElementById('studioMainNav');

  function setMobileNavOpen(open) {
    if (!topbar || !mobileNavToggle || !mainNav) return;
    topbar.classList.toggle('studio-nav-open', open);
    mobileNavToggle.setAttribute('aria-expanded', String(open));
    mobileNavToggle.setAttribute('aria-label', open ? 'Close site navigation' : 'Open site navigation');
    mobileNavToggle.setAttribute('title', open ? 'Close navigation' : 'Open navigation');
  }

  mobileNavToggle?.addEventListener('click', () => {
    setMobileNavOpen(mobileNavToggle.getAttribute('aria-expanded') !== 'true');
  });
  mainNav?.addEventListener('click', (event) => {
    if (event.target.closest('a')) setMobileNavOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && topbar?.classList.contains('studio-nav-open')) {
      setMobileNavOpen(false);
      mobileNavToggle?.focus();
    }
  });
  document.addEventListener('click', (event) => {
    if (topbar?.classList.contains('studio-nav-open') && !topbar.contains(event.target)) setMobileNavOpen(false);
  });

  function isCollapsed() {
    return root.classList.contains(COLLAPSED_CLASS);
  }

  function toggles() {
    return document.querySelectorAll('[data-action="toggle-studio-sidebar"]');
  }

  function sync(collapsed, { persist = false, moveFocus = false } = {}) {
    root.classList.toggle(COLLAPSED_CLASS, collapsed);
    document.body.classList.toggle(COLLAPSED_CLASS, collapsed);

    [rail, panel].forEach((element) => {
      if (!element) return;
      element.toggleAttribute('inert', collapsed);
      element.setAttribute('aria-hidden', String(collapsed));
    });

    toggles().forEach((button) => {
      const expanded = String(!collapsed);
      button.setAttribute('aria-expanded', expanded);
      button.setAttribute('aria-label', collapsed ? 'Open sidebar' : 'Collapse sidebar');
      button.setAttribute('title', collapsed ? 'Open sidebar' : 'Collapse sidebar');
    });

    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, collapsed ? 'collapsed' : 'open');
      } catch (error) {
        /* Storage can be unavailable in private browsing; the UI still works. */
      }
    }

    if (moveFocus) {
      if (collapsed) {
        reopenButton?.focus();
      } else {
        panel?.querySelector('[data-action="toggle-studio-sidebar"]')?.focus();
      }
    }

    window.dispatchEvent(new CustomEvent('cvbuildr:studio-sidebar-change', {
      detail: { collapsed }
    }));

    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }

  /* The inline head script applies the saved state before paint. Sync ARIA and inert here. */
  sync(isCollapsed());

  document.addEventListener('click', (event) => {
    const toggle = event.target.closest?.('[data-action="toggle-studio-sidebar"]');
    if (!toggle) return;
    event.preventDefault();
    event.stopPropagation();
    sync(!isCollapsed(), { persist: true, moveFocus: true });
  });

  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    sync(event.newValue === 'collapsed');
  });
})();
