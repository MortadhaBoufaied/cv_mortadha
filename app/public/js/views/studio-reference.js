/* CVBuildr Studio reference-layout interactions: responsive inspector and keyboard-aware toolbars. */
(function () {
  'use strict';
  const body = document.body;
  const inspector = document.getElementById('studioInspector');
  const scrim = document.querySelector('.studio-inspector-scrim');
  let previousFocus = null;

  function openInspector() {
    if (!inspector) return;
    previousFocus = document.activeElement;
    body.classList.add('studio-inspector-open');
    if (scrim) { scrim.hidden = false; scrim.setAttribute('aria-hidden', 'false'); }
    const first = inspector.querySelector('button:not([disabled]), input:not([disabled]), select:not([disabled])');
    first?.focus({ preventScroll: true });
  }
  function closeInspector() {
    body.classList.remove('studio-inspector-open');
    if (scrim) { scrim.hidden = true; scrim.setAttribute('aria-hidden', 'true'); }
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  }

  // Let the editor close the responsive inspector when switching back to the canvas.
  window.cvbuildrCloseInspector = closeInspector;

  document.addEventListener('click', (event) => {
    if (event.target.closest('[data-inspector-open]')) {
      event.preventDefault();
      if (body.classList.contains('studio-inspector-open')) closeInspector();
      else openInspector();
      return;
    }
    if (event.target.closest('[data-inspector-close]')) { event.preventDefault(); closeInspector(); }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && body.classList.contains('studio-inspector-open')) closeInspector();
  });
  window.addEventListener('resize', () => {
    if (window.innerWidth > 1370) closeInspector();
  });

  function updateKeyboardOffset() {
    const viewport = window.visualViewport;
    if (!viewport || window.innerWidth > 860) return;
    const offset = Math.max(0, window.innerHeight - (viewport.height + viewport.offsetTop));
    body.style.setProperty('--cvbuildr-keyboard-offset', `${Math.round(offset)}px`);
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', updateKeyboardOffset, { passive: true });
    window.visualViewport.addEventListener('scroll', updateKeyboardOffset, { passive: true });
  }
  window.addEventListener('resize', updateKeyboardOffset, { passive: true });
  document.addEventListener('focusin', (event) => {
    if (event.target.matches('input, textarea, [contenteditable="true"]')) updateKeyboardOffset();
  });
  document.addEventListener('focusout', () => setTimeout(updateKeyboardOffset, 80));
})();
