// Navigation active state management
(function() {
  'use strict';

  // Get current page filename
  const currentPage = window.location.pathname.split('/').pop() || 'index.html';
  
  // Remove query parameters for comparison
  const pageName = currentPage.split('?')[0];

  // Add active class to current page's nav link
  function setActiveNav() {
    const navLinks = document.querySelectorAll('nav a');
    navLinks.forEach(link => {
      const href = link.getAttribute('href');
      if (href === pageName || (pageName === '' && href === 'index.html')) {
        link.classList.add('active');
      } else {
        link.classList.remove('active');
      }
    });
  }

  // Run on page load
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setActiveNav);
  } else {
    setActiveNav();
  }

  // Handle browser back/forward navigation
  window.addEventListener('popstate', setActiveNav);

  // Expose function for dynamic page changes
  window.updateActiveNav = setActiveNav;
})();

// Site navbar: mobile menu button (Studio has its own document toolbar).
(function () {
  'use strict';
  function initSiteMenu() {
    const topbar = document.querySelector('.topbar:not(.studio-topbar)');
    const nav = topbar && topbar.querySelector('nav');
    if (!topbar || !nav || topbar.querySelector('.site-nav-toggle')) return;
    if (!nav.id) nav.id = 'siteMainNav';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'site-nav-toggle';
    toggle.setAttribute('aria-controls', nav.id);
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Open menu');
    toggle.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
    topbar.insertBefore(toggle, nav);
    const setOpen = (open) => {
      topbar.classList.toggle('site-nav-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    };
    toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
    nav.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
    document.addEventListener('click', (e) => { if (!topbar.contains(e.target)) setOpen(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && topbar.classList.contains('site-nav-open')) { setOpen(false); toggle.focus(); } });
    nav.querySelectorAll('a.active').forEach((a) => a.setAttribute('aria-current', 'page'));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initSiteMenu);
  else initSiteMenu();
})();

// CV thumbnails are pictures: links/buttons inside them must not be focusable or announced.
(function () {
  'use strict';
  const SELECTOR = '.design-mini-preview, .design-picker-thumb, .gallery-compare-item-preview, .design-rec-preview, .item-picker-thumb';
  function neutralize(root) {
    if (!root || root.nodeType !== 1) return;
    const nodes = root.matches?.(SELECTOR) ? [root] : [];
    root.querySelectorAll?.(SELECTOR).forEach((n) => nodes.push(n));
    nodes.forEach((node) => {
      if (node.hasAttribute('data-thumb-ready')) return;
      node.setAttribute('data-thumb-ready', '');
      node.setAttribute('aria-hidden', 'true');
      node.inert = true;
      node.querySelectorAll('a[href], button, input, select, textarea, [tabindex], [contenteditable]').forEach((el) => {
        el.setAttribute('tabindex', '-1');
        el.removeAttribute('contenteditable');
      });
    });
  }
  function start() {
    neutralize(document.body);
    new MutationObserver((records) => records.forEach((r) => r.addedNodes.forEach(neutralize)))
      .observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

// Shared site footer (not shown in the full-screen Studio).
(function () {
  'use strict';
  function addFooter() {
    if (document.body.classList.contains('studio-body') || document.querySelector('.site-footer')) return;
    if (!document.querySelector('.topbar')) return;
    const year = new Date().getFullYear();
    const footer = document.createElement('footer');
    footer.className = 'site-footer';
    footer.innerHTML = `
      <div class="site-footer-inner">
        <div class="site-footer-brand">
          <a class="brand" href="index.html"><span class="logo">CV</span><b>CVBuildr</b></a>
          <p>Write, design and export a professional CV in one place.</p>
        </div>
        <nav class="site-footer-links" aria-label="Footer">
          <a href="editor.html">Studio</a>
          <a href="design-gallery.html">Designs</a>
          <a href="review.html">Review</a>
          <a href="account.html">Account</a>
        </nav>
        <p class="site-footer-meta">© ${year} CVBuildr · Press <kbd>Ctrl</kbd> <kbd>K</kbd> for quick navigation</p>
      </div>`;
    document.body.appendChild(footer);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addFooter);
  else addFooter();
})();

// In-app dialogs replacing the browser's blocking confirm()/alert().
(function () {
  'use strict';
  function ensureDialog() {
    let dialog = document.getElementById('uiDialog');
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'uiDialog';
    dialog.className = 'ui-dialog';
    dialog.setAttribute('aria-labelledby', 'uiDialogTitle');
    dialog.setAttribute('aria-describedby', 'uiDialogText');
    dialog.innerHTML = `
      <form method="dialog" class="ui-dialog-card">
        <span class="ui-dialog-icon" aria-hidden="true"></span>
        <h2 id="uiDialogTitle"></h2>
        <p id="uiDialogText"></p>
        <div class="ui-dialog-actions">
          <button type="submit" value="cancel" class="btn" data-ui-cancel>Cancel</button>
          <button type="submit" value="ok" class="btn primary" data-ui-ok>OK</button>
        </div>
      </form>`;
    document.body.appendChild(dialog);
    return dialog;
  }
  function open({ title, message, okLabel = 'OK', cancelLabel = 'Cancel', danger = false, alertOnly = false }) {
    const dialog = ensureDialog();
    if (typeof dialog.showModal !== 'function') {
      // Very old browsers: fall back to the native dialogs.
      return Promise.resolve(alertOnly ? (window.alert(message), true) : window.confirm(message));
    }
    dialog.querySelector('#uiDialogTitle').textContent = title;
    dialog.querySelector('#uiDialogText').textContent = message;
    const ok = dialog.querySelector('[data-ui-ok]');
    const cancel = dialog.querySelector('[data-ui-cancel]');
    ok.textContent = okLabel;
    ok.classList.toggle('danger-fill', danger);
    cancel.textContent = cancelLabel;
    cancel.hidden = alertOnly;
    dialog.dataset.tone = danger ? 'danger' : (alertOnly ? 'info' : 'default');
    const previous = document.activeElement;
    return new Promise((resolve) => {
      dialog.addEventListener('close', function onClose() {
        dialog.removeEventListener('close', onClose);
        previous?.focus?.({ preventScroll: true });
        resolve(dialog.returnValue === 'ok');
      });
      dialog.returnValue = '';
      dialog.showModal();
      (danger ? cancel : ok).focus();
    });
  }
  window.uiConfirm = (message, options = {}) => open({
    title: options.title || 'Are you sure?', message, okLabel: options.okLabel || 'Confirm', danger: options.danger !== false, ...options
  });
  window.uiAlert = (message, options = {}) => open({ title: options.title || 'Something went wrong', message, okLabel: 'OK', alertOnly: true, danger: false });
})();

// Repeated card buttons ("Preview", "Compare", "Use example"…) get the card's title in their
// accessible name so screen-reader users know which design or example each one acts on.
(function () {
  'use strict';
  const GENERIC = /^(preview|compare|use example|use design|use this example|open|delete|remove)$/i;
  function label(root) {
    (root.querySelectorAll ? root : document).querySelectorAll('article button, article a.btn').forEach((btn) => {
      if (btn.hasAttribute('aria-label')) return;
      const text = btn.textContent.trim();
      if (!GENERIC.test(text)) return;
      const card = btn.closest('article');
      const title = card?.querySelector('h3, h2, strong')?.textContent.trim();
      if (title) btn.setAttribute('aria-label', `${text}: ${title}`);
    });
  }
  function start() {
    label(document);
    new MutationObserver((records) => { if (records.some((r) => r.addedNodes.length)) label(document); })
      .observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

// Show/hide toggle for every password field.
(function () {
  'use strict';
  const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.9 4.2A10 10 0 0 1 12 4c6.4 0 10 8 10 8a17 17 0 0 1-2.2 3.2M6.6 6.6A17 17 0 0 0 2 12s3.6 8 10 8a9.7 9.7 0 0 0 5.4-1.6"/><path d="m2 2 20 20"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  function enhance() {
    document.querySelectorAll('input[type="password"]:not([data-pw-ready])').forEach((input) => {
      input.dataset.pwReady = '';
      const wrap = document.createElement('span');
      wrap.className = 'password-field';
      input.parentNode.insertBefore(wrap, input);
      wrap.appendChild(input);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'password-toggle';
      btn.setAttribute('aria-label', 'Show password');
      btn.innerHTML = EYE;
      btn.addEventListener('click', () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        btn.innerHTML = show ? EYE_OFF : EYE;
        input.focus();
      });
      wrap.appendChild(btn);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', enhance);
  else enhance();
})();
