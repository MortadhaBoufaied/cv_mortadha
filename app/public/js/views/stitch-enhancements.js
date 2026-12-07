/* CVBuildr Pro - Stitch-inspired progressive UX layer */
(function () {
  'use strict';
  const pages = [
    { href: 'index.html', label: 'Home dashboard', hint: 'Start from examples and drafts' },
    { href: 'editor.html', label: 'Studio editor', hint: 'Edit, preview, and export your CV' },
    { href: 'design-gallery.html', label: 'Design gallery', hint: 'Browse ATS and visual templates' },
    { href: 'projects.html', label: 'Drafts', hint: 'Open saved projects' },
    { href: 'account.html', label: 'Account', hint: 'Login, create account, or reset password' }
  ];

  function qs(sel, root = document) { return root.querySelector(sel); }
  function qsa(sel, root = document) { return Array.from(root.querySelectorAll(sel)); }

  function addProgress() {
    if (qs('.stitch-progress')) return;
    const bar = document.createElement('div');
    bar.className = 'stitch-progress';
    document.body.appendChild(bar);
    const update = () => {
      const doc = document.documentElement;
      const max = Math.max(1, doc.scrollHeight - innerHeight);
      bar.style.transform = `scaleX(${Math.min(1, scrollY / max)})`;
    };
    addEventListener('scroll', update, { passive: true });
    addEventListener('resize', update, { passive: true });
    update();
  }

  function toast(message) {
    let node = qs('.stitch-toast');
    if (!node) {
      node = document.createElement('div');
      node.className = 'stitch-toast';
      node.setAttribute('role', 'status');
      node.setAttribute('aria-live', 'polite');
      document.body.appendChild(node);
    }
    node.textContent = message;
    node.classList.add('show');
    clearTimeout(node._timer);
    node._timer = setTimeout(() => node.classList.remove('show'), 2600);
  }

  function buildCommandPalette() {
    if (qs('.stitch-command-palette')) return;
    const path = location.pathname.split('/').pop() || 'index.html';
    const launcher = document.createElement('button');
    launcher.type = 'button';
    launcher.className = 'stitch-command-button';
    if (path === 'editor.html') {
      launcher.innerHTML = '<span>Export PDF</span>';
      launcher.setAttribute('aria-label', 'Export PDF');
      launcher.setAttribute('title', 'Export PDF');
      launcher.addEventListener('click', () => {
        const exportButton = qs('[data-action="export-pdf"]');
        if (exportButton) exportButton.click();
        else if (typeof window.exportPdfFromEditor === 'function') window.exportPdfFromEditor();
        else toast('Export PDF is available in Studio.');
      });
      document.body.appendChild(launcher);
      return;
    }
    launcher.innerHTML = '<span>&#8984;</span><span>Quick actions</span>';
    launcher.setAttribute('aria-haspopup', 'dialog');
    launcher.setAttribute('aria-controls', 'stitchCommandPalette');
    launcher.setAttribute('aria-expanded', 'false');

    const overlay = document.createElement('div');
    overlay.className = 'stitch-command-palette';
    overlay.id = 'stitchCommandPalette';
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="stitch-command-dialog" role="dialog" aria-modal="true" aria-label="Quick actions">
        <div class="stitch-command-head">
          <input type="search" placeholder="Search pages and actions..." aria-label="Search quick actions">
          <button type="button" class="btn" data-close-command>Close</button>
        </div>
        <ul class="stitch-command-list"></ul>
      </div>`;
    document.body.append(launcher, overlay);

    const input = qs('input', overlay);
    const list = qs('.stitch-command-list', overlay);
    const actions = pages.concat([
      { href: '#', label: 'Toggle compact mode', hint: 'Reduce card shadows and spacing', run: () => {
        document.body.classList.toggle('stitch-compact');
        localStorage.setItem('cvbuildr_compact_mode', document.body.classList.contains('stitch-compact') ? '1' : '0');
        toast(document.body.classList.contains('stitch-compact') ? 'Compact mode enabled' : 'Comfort mode enabled');
      }},
      { href: '#', label: 'Export backup JSON', hint: 'Use existing export controls when available', run: () => {
        const btn = qs('[data-export], #exportJson, #downloadBackup, [data-action="export"]');
        if (btn) btn.click(); else toast('Open Studio or Drafts to export your backup.');
      }}
    ]);

    function render(filter = '') {
      const term = filter.trim().toLowerCase();
      const filtered = actions.filter(a => !term || `${a.label} ${a.hint}`.toLowerCase().includes(term));
      list.innerHTML = filtered.map((a, i) => `<li><a href="${a.href}" data-action-index="${actions.indexOf(a)}"><span>${a.label}<br><small>${a.hint}</small></span><small>${i === 0 ? 'Enter' : ''}</small></a></li>`).join('') || '<li><small>No matching action</small></li>';
    }
    function openPalette() {
      overlay.hidden = false;
      launcher.setAttribute('aria-expanded', 'true');
      render(input.value);
      setTimeout(() => input.focus(), 0);
    }
    function closePalette() {
      overlay.hidden = true;
      launcher.setAttribute('aria-expanded', 'false');
      launcher.focus();
    }
    launcher.addEventListener('click', openPalette);
    overlay.addEventListener('click', e => { if (e.target === overlay || e.target.closest('[data-close-command]')) closePalette(); });
    input.addEventListener('input', () => render(input.value));
    overlay.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      const focusable = qsa('input, button, a[href]', overlay).filter((node) => !node.disabled && node.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    list.addEventListener('keydown', (event) => {
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      const links = qsa('a[data-action-index]', list);
      if (!links.length) return;
      event.preventDefault();
      const current = links.indexOf(document.activeElement);
      const next = event.key === 'ArrowDown' ? (current + 1) % links.length : (current <= 0 ? links.length - 1 : current - 1);
      links[next].focus();
    });
    list.addEventListener('click', e => {
      const link = e.target.closest('a[data-action-index]');
      if (!link) return;
      const action = actions[Number(link.dataset.actionIndex)];
      if (action && action.run) { e.preventDefault(); closePalette(); action.run(); }
    });
    document.addEventListener('keydown', e => {
      const macCombo = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k';
      if (macCombo) { e.preventDefault(); overlay.hidden ? openPalette() : closePalette(); }
      if (e.key === 'Escape' && !overlay.hidden) closePalette();
    });
    render();
  }

  function upgradeMicrocopy() {
    qsa('[title=""]').forEach(el => el.removeAttribute('title'));
    qsa('button, a').forEach(el => {
      if (!el.getAttribute('aria-label') && !el.textContent.trim()) el.setAttribute('aria-label', 'CVBuildr action');
    });
  }

  function rememberPreferences() {
    try {
      if (localStorage.getItem('cvbuildr_compact_mode') === '1') document.body.classList.add('stitch-compact');
    } catch (_) { /* preferences are optional when storage is unavailable */ }
  }

  document.addEventListener('DOMContentLoaded', () => {
    rememberPreferences();
    addProgress();
    buildCommandPalette();
    upgradeMicrocopy();

  });
})();
