const PROJECTS_SESSION_KEY = 'cvbuildr_session_projects';
const PROJECTS_SERVER_CACHE_KEY = 'cvbuildr_server_projects';
const CURRENT_PROJECT_ID_KEY = 'cvbuildr_current_project_id';

function projectStorage() {
  // Project lists/cache are tab-scoped; account-owned project records live on the server.
  return typeof getSafeSessionStorage === 'function' ? getSafeSessionStorage() : window.sessionStorage;
}

function isAdminProjectMode() {
  return typeof isAdmin === 'function' && isAdmin() && !(typeof isSessionDraftMode === 'function' && isSessionDraftMode());
}

function projectsKey() {
  return isAuthenticated() && !(typeof isSessionDraftMode === 'function' && isSessionDraftMode()) ? PROJECTS_SERVER_CACHE_KEY : PROJECTS_SESSION_KEY;
}

function designById(id) {
  return (window.GENERATED_DESIGNS || []).find((design) => design.id === id) || null;
}

function designLabel(template = 'aurora', generatedId = '') {
  const generated = designById(generatedId);
  return generated?.name || tname(template || 'aurora');
}

function normalizeProjectDesignColors(colors = {}) {
  if (!colors || typeof colors !== 'object' || Array.isArray(colors)) return {};
  const normalize = (value) => typeof sanitizeCvColor === 'function'
    ? sanitizeCvColor(value)
    : (/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(String(value || '').trim()) ? String(value).trim().toLowerCase() : '');
  return Object.fromEntries(['primary', 'secondary', 'dark'].map((key) => [key, normalize(colors[key])]).filter(([, value]) => Boolean(value)));
}

function normalizeProjectStyleSettings(settings = {}) {
  const variant = settings.variant === 'colored' || settings.variant === 'simple' ? 'colored' : 'default';
  const font = ['inter', 'segoe', 'arial', 'georgia'].includes(settings.font) ? settings.font : 'inter';
  return { variant, font };
}

function projectFontStack(font = 'inter') {
  return {
    inter: 'Inter, "Segoe UI", Arial, sans-serif',
    segoe: '"Segoe UI", Arial, sans-serif',
    arial: 'Arial, "Helvetica Neue", sans-serif',
    georgia: 'Georgia, "Times New Roman", serif'
  }[font] || 'Inter, "Segoe UI", Arial, sans-serif';
}

function projectCvStyleClass(project = {}) {
  const settings = normalizeProjectStyleSettings(project.styleSettings || {});
  return settings.variant === 'colored' ? `cv-style-colored cv-font-${settings.font}` : 'cv-style-default';
}

function projectCvStyleAttribute(project = {}, baseColors = {}) {
  const settings = normalizeProjectStyleSettings(project.styleSettings || {});
  const hasColors = Boolean(project.designColors?.primary || project.designColors?.secondary || project.designColors?.dark || baseColors.primary || baseColors.secondary || baseColors.dark);
  const vars = [];
  if (hasColors) {
    const colors = {
      primary: settings.variant === 'colored' ? (normalizeProjectDesignColors(project.designColors).primary || sanitizeCvColor(baseColors.primary, '#2563eb')) : sanitizeCvColor(baseColors.primary, '#2563eb'),
      secondary: settings.variant === 'colored' ? (normalizeProjectDesignColors(project.designColors).secondary || sanitizeCvColor(baseColors.secondary, '#dbeafe')) : sanitizeCvColor(baseColors.secondary, '#dbeafe'),
      dark: settings.variant === 'colored' ? (normalizeProjectDesignColors(project.designColors).dark || sanitizeCvColor(baseColors.dark, '#111827')) : sanitizeCvColor(baseColors.dark, '#111827')
    };
    vars.push(
      `--gd-primary:${escapeHtml(colors.primary)}`,
      `--gd-secondary:${escapeHtml(colors.secondary)}`,
      `--gd-dark:${escapeHtml(colors.dark)}`
    );
    if (settings.variant === 'colored') {
      vars.push(
      `--cv-primary:${escapeHtml(colors.primary)}`,
      `--cv-secondary:${escapeHtml(colors.secondary)}`,
        `--cv-dark:${escapeHtml(colors.dark)}`
      );
    }
  }
  if (settings.variant === 'colored') vars.push(`--cv-font-family:${escapeHtml(projectFontStack(settings.font))}`);
  return vars.length ? ` style="${vars.join(';')}"` : '';
}

function projectIdFromName(name = 'project') {
  const random = Math.random().toString(36).slice(2, 8);
  return `${slugify(name || 'project') || 'project'}-${Date.now().toString(36)}-${random}`;
}

function projectHref(project) {
  const params = new URLSearchParams();
  if (project?.id) params.set('project', project.id);
  if (project?.cvId) params.set('cv', project.cvId);
  if (project?.generatedId) {
    params.set('design', 'generated');
    params.set('generated', project.generatedId);
  } else if (project?.template) {
    params.set('design', project.template);
  }
  return `editor.html${params.toString() ? `?${params}` : ''}`;
}

function normalizeProject(item, index = 0) {
  if (!item?.cvId) return null;
  const template = item.template || 'aurora';
  const generatedId = item.generatedId || '';
  const repaired = typeof repairTextTree === 'function' ? repairTextTree({ ...item }) : item;
  const normalizedCvData = repaired.cvData && typeof normalizeCV === 'function' ? normalizeCV(repaired.cvData) : (repaired.cvData || null);
  const name = repaired.projectName || repaired.title || repaired.cvTitle || normalizedCvData?.title || 'Untitled CV project';
  const id = item.id || item.projectId || projectIdFromName(`${name}-${index}`);
  const design = repaired.design || designLabel(template, generatedId);
  const project = {
    ...repaired,
    id,
    key: id,
    cvId: repaired.cvId,
    cvData: normalizedCvData,
    cvTitle: repaired.cvTitle || normalizedCvData?.title || name,
    projectName: name,
    title: name,
    design,
    designColors: normalizeProjectDesignColors(item.designColors),
    styleSettings: normalizeProjectStyleSettings(item.styleSettings || {}),
    savedDesignId: String(item.savedDesignId || ''),
    savedDesignName: String(item.savedDesignName || ''),
    savedDesignOwnerRole: String(item.savedDesignOwnerRole || ''),
    designBaseline: String(item.designBaseline || '').slice(0, 5000),
    createdFromScratch: Boolean(item.createdFromScratch),
    template,
    generatedId,
    designHistory: Array.isArray(item.designHistory) ? item.designHistory.slice(0, 8) : [],
    createdAt: item.createdAt || item.updatedAt || new Date().toISOString(),
    updatedAt: item.updatedAt || new Date().toISOString()
  };
  project.href = projectHref(project);
  return project;
}

function sortProjects(projects) {
  return projects.slice().sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
}

function loadProjects() {
  if (isAdminProjectMode()) return [];
  try {
    const stored = JSON.parse(projectStorage().getItem(projectsKey()) || '[]');
    return Array.isArray(stored) ? sortProjects(stored.map(normalizeProject).filter(Boolean)) : [];
  } catch (error) {
    console.warn('Ignoring invalid project data', error);
    return [];
  }
}

function saveProjects(projects) {
  if (isAdminProjectMode()) {
    projectStorage().removeItem(PROJECTS_SERVER_CACHE_KEY);
    projectStorage().removeItem(PROJECTS_SESSION_KEY);
    return [];
  }
  const normalized = sortProjects(projects.map(normalizeProject).filter(Boolean));
  projectStorage().setItem(projectsKey(), JSON.stringify(normalized));
  return normalized;
}

function notifyProjectSaveState(state, message, project = null) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new CustomEvent('cvbuildr:project-save', {
    detail: { state, message, projectId: project?.id || '' }
  }));
}

async function hydrateProjectsFromServer() {
  if (!isAuthenticated() || isAdminProjectMode()) return [];
  if (typeof isSessionDraftMode === 'function' && isSessionDraftMode()) return loadProjects();
  const data = await apiJson('/api/projects');
  const projects = saveProjects(data.projects || []);
  return projects;
}

async function saveProjectToServer(project) {
  if (!project) return project;
  if (typeof isSessionDraftMode === 'function' && isSessionDraftMode()) {
    notifyProjectSaveState('session', 'Saved in this browser session', project);
    return project;
  }
  if (isAdminProjectMode()) {
    notifyProjectSaveState('saved', 'Published as a public example', project);
    return project;
  }
  if (!isAuthenticated()) {
    notifyProjectSaveState('session', 'Saved in this browser session', project);
    return project;
  }
  notifyProjectSaveState('saving', 'Saving to account...', project);
  try {
    const data = await apiJson('/api/projects', {
      method: 'POST',
      body: { project }
    });
    const saved = normalizeProject(data.project || project);
    const projects = loadProjects().filter((item) => item.id !== saved.id);
    saveProjects([saved, ...projects]);
    notifyProjectSaveState('saved', 'Saved to account', saved);
    return saved;
  } catch (error) {
    console.warn('Project server save failed', error);
    notifyProjectSaveState('failed', 'Account save failed', project);
    return null;
  }
}

async function saveProjectBeforeNavigation(project) {
  if (!project) {
    (window.uiAlert || window.alert)('The draft could not be prepared. Please try again.');
    return false;
  }
  try {
    const saved = await saveProjectToServer(project);
    if (isAuthenticated() && !saved) {
      (window.uiAlert || window.alert)('This draft could not be saved to your account. Check your connection and try again.');
      return false;
    }
    return true;
  } catch (error) {
    console.error('Unable to save the draft before navigation', error);
    (window.uiAlert || window.alert)('This draft could not be saved. Check your connection and try again.');
    return false;
  }
}

async function deleteProjectFromServer(id) {
  if (!isAuthenticated() || (typeof isSessionDraftMode === 'function' && isSessionDraftMode())) return;
  await apiJson(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

function getCurrentProjectId() {
  if (isAdminProjectMode()) return '';
  return projectStorage().getItem(CURRENT_PROJECT_ID_KEY) || '';
}

function setCurrentProjectId(id) {
  if (isAdminProjectMode()) {
    projectStorage().removeItem(CURRENT_PROJECT_ID_KEY);
    return;
  }
  if (id) projectStorage().setItem(CURRENT_PROJECT_ID_KEY, id);
  else projectStorage().removeItem(CURRENT_PROJECT_ID_KEY);
}

function getProjectById(id) {
  return loadProjects().find((project) => project.id === id) || null;
}

function getCurrentProject() {
  return getProjectById(getCurrentProjectId());
}

function getLastProject() {
  return loadProjects()[0] || null;
}

function findProjectForCV(cvId) {
  return loadProjects().find((project) => project.cvId === cvId) || null;
}

function defaultProjectName(cv) {
  return cv?.title || cv?.basics?.name || 'Untitled CV project';
}

function rememberDesign(project, designName, template, generatedId) {
  const entry = {
    design: designName,
    template: template || 'aurora',
    generatedId: generatedId || '',
    at: new Date().toISOString()
  };
  const old = Array.isArray(project.designHistory) ? project.designHistory : [];
  const filtered = old.filter((item) => item.design !== entry.design || item.generatedId !== entry.generatedId || item.template !== entry.template);
  return [entry, ...filtered].slice(0, 8);
}

function shouldShowSessionDraftNotice(project, currentDesignFingerprint = '') {
  if (!project) return false;
  if (project.createdFromScratch) return true;
  if (project.designBaseline) return project.designBaseline !== currentDesignFingerprint;
  return (project.designHistory || []).length > 1;
}

function upsertWorkingProject(cv, details = {}) {
  if (!cv?.id) return null;
  if (isAdminProjectMode()) return null;
  const generatedId = details.generatedId || '';
  const template = details.template || cv.template || 'aurora';
  const designName = details.designName || designLabel(template, generatedId);
  let current = getCurrentProject();
  if (details.forceNew) current = null;
  else if (!current || current.cvId !== cv.id) current = findProjectForCV(cv.id);
  const projectName = String(details.projectName || current?.projectName || defaultProjectName(cv)).trim();
  const base = current || {
    id: projectIdFromName(projectName),
    createdAt: new Date().toISOString(),
    designHistory: []
  };
  const project = normalizeProject({
    ...base,
    cvId: cv.id,
    cvData: typeof clone === 'function' ? clone(cv) : JSON.parse(JSON.stringify(cv)),
    cvTitle: cv.title || cv.basics?.name || 'Untitled CV',
    projectName,
    title: projectName,
    design: designName,
    designColors: normalizeProjectDesignColors(details.designColors || base.designColors || {}),
    styleSettings: normalizeProjectStyleSettings(details.styleSettings || base.styleSettings || {}),
    savedDesignId: Object.prototype.hasOwnProperty.call(details, 'savedDesignId') ? String(details.savedDesignId || '') : String(base.savedDesignId || ''),
    savedDesignName: Object.prototype.hasOwnProperty.call(details, 'savedDesignName') ? String(details.savedDesignName || '') : String(base.savedDesignName || ''),
    savedDesignOwnerRole: Object.prototype.hasOwnProperty.call(details, 'savedDesignOwnerRole') ? String(details.savedDesignOwnerRole || '') : String(base.savedDesignOwnerRole || ''),
    designBaseline: Object.prototype.hasOwnProperty.call(details, 'designBaseline') ? String(details.designBaseline || '') : String(base.designBaseline || ''),
    createdFromScratch: Object.prototype.hasOwnProperty.call(details, 'createdFromScratch') ? Boolean(details.createdFromScratch) : Boolean(base.createdFromScratch),
    template,
    generatedId,
    updatedAt: new Date().toISOString()
  });
  project.designHistory = rememberDesign(project, designName, template, generatedId);
  const projects = loadProjects().filter((item) => item.id !== project.id);
  const projectLimit = isAuthenticated() ? 100 : 40;
  saveProjects([project, ...projects].slice(0, projectLimit));
  setCurrentProjectId(project.id);
  if (details.persistServer !== false) saveProjectToServer(project);
  return project;
}

async function deleteProject(id) {
  if (isAdminProjectMode()) return [];
  const previous = loadProjects();
  const target = previous.find((project) => project.id === id);
  if (!target) return previous;
  // Delete from the server first; keep the local card visible if the request fails.
  await deleteProjectFromServer(id);
  const projects = previous.filter((project) => project.id !== id);
  saveProjects(projects);
  if (getCurrentProjectId() === id) setCurrentProjectId(projects[0]?.id || '');
  return projects;
}

function activateProject(project) {
  if (isAdminProjectMode()) return;
  if (!project) return;
  setCurrentProjectId(project.id);
  if (project.savedDesignId) {
    workStorage().setItem('cv_saved_design', project.savedDesignId);
    workStorage().setItem('cv_saved_design_meta', JSON.stringify({
      id: project.savedDesignId,
      name: project.savedDesignName || '',
      ownerRole: project.savedDesignOwnerRole || ''
    }));
  } else {
    workStorage().removeItem('cv_saved_design');
    workStorage().removeItem('cv_saved_design_meta');
  }
  if (project.generatedId) workStorage().setItem('cv_generated_design', project.generatedId);
  else workStorage().removeItem('cv_generated_design');
  workStorage().setItem('cv_template', project.template || 'aurora');
  if (project.designColors && project.generatedId) {
    workStorage().setItem('cv_generated_design_colors', JSON.stringify({
      id: project.generatedId,
      ...project.designColors
    }));
  }
  if (project.designColors) {
    workStorage().setItem('cvbuildr_design_colors', JSON.stringify({
      id: project.generatedId || `template:${project.template || 'aurora'}`,
      cvId: project.cvId || '',
      ...project.designColors
    }));
  }
  workStorage().setItem('cvbuildr_style_settings', JSON.stringify(normalizeProjectStyleSettings(project.styleSettings || {})));
}

async function migrateSessionProjectsToAccount() {
  // Guest drafts are imported one at a time after the user explicitly confirms.
  // Keep this legacy helper inert so no caller can silently migrate a session.
  return [];
}

function getSessionProjectById(id = '') {
  try {
    const projects = JSON.parse(projectStorage().getItem(PROJECTS_SESSION_KEY) || '[]');
    if (!Array.isArray(projects)) return null;
    if (id) return normalizeProject(projects.find((project) => project.id === id));
    return normalizeProject(projects.find((project) => project.id === projectStorage().getItem(CURRENT_PROJECT_ID_KEY)) || projects[0]);
  } catch (error) {
    console.warn('Ignoring invalid session draft data', error);
    return null;
  }
}

async function importSessionProjectToAccount(sessionProject) {
  if (!isAuthenticated() || isAdminProjectMode() || !sessionProject?.cvId || !sessionProject?.cvData) return null;
  const source = normalizeProject(sessionProject);
  if (!source) return null;
  const project = normalizeProject({
    ...source,
    id: projectIdFromName(`${source.projectName || source.cvTitle || 'cv'}-import`),
    cvData: typeof clone === 'function' ? clone(source.cvData) : JSON.parse(JSON.stringify(source.cvData)),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });
  if (!project) return null;
  const data = await apiJson('/api/projects', { method: 'POST', body: { project } });
  const saved = normalizeProject(data.project || project);
  const sessionProjects = (() => {
    try {
      const stored = JSON.parse(projectStorage().getItem(PROJECTS_SESSION_KEY) || '[]');
      return Array.isArray(stored) ? stored : [];
    } catch (error) {
      return [];
    }
  })();
  projectStorage().setItem(PROJECTS_SESSION_KEY, JSON.stringify(sessionProjects.filter((item) => item.id !== source.id)));
  projectStorage().setItem(CURRENT_PROJECT_ID_KEY, saved.id);
  return saved;
}

// "edited 5 minutes ago" style labels for draft cards.
function formatEditedAgo(value) {
  const time = value ? new Date(value).getTime() : NaN;
  if (!Number.isFinite(time)) return 'not saved yet';
  const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
  if (seconds < 60) return 'edited just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `edited ${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `edited ${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return days === 1 ? 'edited yesterday' : `edited ${days} days ago`;
  return `edited ${new Date(time).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

function draftCardActions(project, href) {
  const name = project.projectName || project.title || 'Untitled draft';
  return `
        <div class="project-card-actions">
          <a class="btn small primary project-card-open" href="${escapeHtml(href)}" data-open-project="${escapeHtml(project.id || '')}" aria-label="Open draft ${escapeHtml(name)}">Open</a>
          <button class="project-card-delete" type="button" data-delete-project="${escapeHtml(project.id || '')}" title="Delete draft" aria-label="Delete draft ${escapeHtml(name)}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/></svg></button>
        </div>`;
}
