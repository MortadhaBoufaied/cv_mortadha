(async function redirectPreviewToStudio() {
  'use strict';
  const params = new URLSearchParams(window.location.search);
  const cvId = params.get('cv');
  const project = params.get('project');
  const template = params.get('design') || params.get('template');
  const generated = params.get('generated');
  try {
    if (typeof initializeAuth === 'function') await initializeAuth();
    const storage = typeof workStorage === 'function' ? workStorage() : window.sessionStorage;
    if (cvId) await selectCV(cvId);
    if (template && template !== 'generated') {
      const cv = typeof getCV === 'function' ? getCV() : await getCurrentCV();
      cv.template = template;
      await saveCurrentCV(cv);
      storage.removeItem('cv_generated_design');
    }
    if (generated) storage.setItem('cv_generated_design', generated);
  } catch (error) {
    console.warn('Opening Studio with the available resume state:', error);
  }
  const target = new URLSearchParams();
  if (project) target.set('project', project);
  if (cvId) target.set('cv', cvId);
  if (generated) {
    target.set('design', 'generated');
    target.set('generated', generated);
  } else if (template) target.set('design', template);
  window.location.replace(`editor.html${target.toString() ? `?${target}` : ''}`);
})();
