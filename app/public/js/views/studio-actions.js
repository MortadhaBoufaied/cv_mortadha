(function () {
  'use strict';
  function setMobileView(view) {
    const preview = view === 'preview';
    document.body.classList.toggle('studio-mobile-preview-mode', preview);
    document.body.classList.toggle('studio-mobile-edit-mode', !preview);
    document.querySelectorAll('[data-mobile-view]').forEach((button) => {
      const selected = button.dataset.mobileView === (preview ? 'preview' : 'edit');
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    document.body.classList.remove('studio-mobile-layers-open');
    const layersScrim = document.querySelector('.studio-layers-scrim');
    if (layersScrim) layersScrim.hidden = true;
    if (preview) document.querySelector('.canvas-stage')?.focus({ preventScroll: true });
  }
  document.addEventListener('click', (event) => {
    if (event.target.closest('[data-layers-close]')) {
      event.preventDefault();
      document.body.classList.remove('studio-mobile-layers-open');
      const scrim = document.querySelector('.studio-layers-scrim');
      if (scrim) scrim.hidden = true;
      document.querySelector('[data-action="show-pages-panel"]')?.focus({ preventScroll: true });
      return;
    }
    if (event.target.closest('[data-action="show-pages-panel"]') && window.matchMedia('(max-width: 860px)').matches) {
      document.body.classList.add('studio-mobile-layers-open');
      const scrim = document.querySelector('.studio-layers-scrim');
      if (scrim) scrim.hidden = false;
      document.querySelector('.studio-mobile-panel-close')?.focus({ preventScroll: true });
      return;
    }
    const viewButton = event.target.closest('[data-mobile-view]');
    if (viewButton) {
      event.preventDefault();
      setMobileView(viewButton.dataset.mobileView);
      return;
    }
    const layoutModeButton = event.target.closest('[data-layout-mode]');
    if (layoutModeButton?.dataset.layoutMode === 'freeform') {
      window.cvbuildrCloseInspector?.();
      if (window.matchMedia('(max-width: 860px)').matches) setMobileView('preview');
      return;
    }
    if (event.target.closest('[data-studio-tab]')) setMobileView('edit');
  });
  const actions = {
    'new-cv': 'newCVRecord',
    'duplicate-cv': 'duplicateCVRecord',
    'delete-cv': 'deleteCVRecord',
    save: 'saveFromEditor',
    'export-current-json': 'exportCurrentJSON',
    'export-all-json': 'exportAllJSON',
    'download-backup': 'downloadAllJSON',
    'import-backup': 'importJSON',
    'restore-examples': 'reloadLibraryFile'
  };
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-studio-action]');
    if (!button) return;
    const method = actions[button.dataset.studioAction];
    if (!method || typeof window[method] !== 'function') return;
    event.preventDefault();
    window[method]();
  });
})();
