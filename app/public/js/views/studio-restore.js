(function () {
  try {
    if (localStorage.getItem('cvbuildr.studio.sidebar') === 'collapsed') {
      document.documentElement.classList.add('studio-sidebar-collapsed');
    }
  } catch (_) { /* Storage may be unavailable in restricted browsing modes. */ }
})();
