const BUILTIN_TEMPLATES = getTemplateCatalog();

let activeCV = null;
let activeContentSection = '';
let highlightTimer = null;
let dragState = null;
let pointerReorder = null;
let autosaveTimer = null;
let suppressNextClick = false;
let designInspectorFilter = 'best';
let activeFreeformItem = 'profile';
let activeFreeformPage = 1;
let freeformPointer = null;
let freeformMarquee = null;
let freeformClipboardItem = null;
let lastFreeformPastePoint = null;
let freeformSelectionVisible = false;
let selectedFreeformItems = [];
let suppressShiftSelectionClick = false;
let activeStructuredSizeRole = 'item';
let activeTypographySampleNode = null;
let activeEditUndoElement = null;
let studioZoomWasManuallySet = false;

const CV_DESIGN_COLORS_KEY = 'cvbuildr_design_colors';
const CV_STYLE_SETTINGS_KEY = 'cvbuildr_style_settings';
const ADMIN_PENDING_SAVE_KEY = 'cvbuildr_admin_pending_save';
const DEFAULT_STYLE_SETTINGS = { variant: 'default', font: 'inter' };
let adminEditGeneration = 0;

function markAdminEditPending(cv = activeCV) {
  adminEditGeneration += 1;
  if (!isAdminStudio() || !cv?.id) return adminEditGeneration;
  try {
    workStorage().setItem(ADMIN_PENDING_SAVE_KEY, JSON.stringify({
      id: cv.id,
      generation: adminEditGeneration,
      updatedAt: Date.now()
    }));
  } catch (_) { /* optional */ }
  return adminEditGeneration;
}

function clearAdminEditPending(cvId = '', expectedGeneration = null) {
  if (!isAdminStudio()) return;
  if (expectedGeneration !== null && expectedGeneration !== adminEditGeneration) return;
  try {
    const raw = workStorage().getItem(ADMIN_PENDING_SAVE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!cvId || parsed?.id === cvId) workStorage().removeItem(ADMIN_PENDING_SAVE_KEY);
  } catch (_) {
    try { workStorage().removeItem(ADMIN_PENDING_SAVE_KEY); } catch (_ignored) { /* optional */ }
  }
}

function readPendingAdminEditCv(expectedId = '') {
  if (!isAdminStudio()) return null;
  try {
    const pendingRaw = workStorage().getItem(ADMIN_PENDING_SAVE_KEY);
    if (!pendingRaw) return null;
    const pending = JSON.parse(pendingRaw);
    if (expectedId && pending?.id !== expectedId) return null;
    const cachedRaw = workStorage().getItem(STORAGE_KEY);
    if (!cachedRaw) return null;
    const cached = normalizeCV(JSON.parse(cachedRaw));
    if (!cached?.id || (expectedId && cached.id !== expectedId)) return null;
    return cached;
  } catch (_) {
    return null;
  }
}

async function persistAdminSave(cv, { throwOnError = false, gen = null } = {}) {
  const targetGen = gen === null ? markAdminEditPending(cv) : gen;
  const saved = await saveCurrentCV(cv, {
    throwOnError,
    preserveNewerStorage: isAdminStudio()
  });
  if (!isAdminStudio()) return saved;
  if (targetGen !== adminEditGeneration) return activeCV || saved;
  try { workStorage().setItem(STORAGE_KEY, JSON.stringify(saved)); } catch (_) { /* optional */ }
  clearAdminEditPending(saved?.id || cv?.id, targetGen);
  return saved;
}
const ITEM_DESIGN_GROUPS = [
  {
    id: 'contact', name: 'Contact', description: 'Name and ways to reach you.', designs: [
      { id: 'original', name: 'Original CV header', description: 'Keeps the contact details in the CV’s existing header layout.', width: 110, height: 28, fields: [{ subtitle: 'Email · phone · location', text: 'Add your contact details' }] },
      { id: 'compact', name: 'Compact contact card', description: 'Places contact details together in a compact panel.', width: 110, height: 34, fields: [{ subtitle: 'Contact details', text: 'Email · phone · location · links' }] }
    ]
  },
  {
    id: 'profile', name: 'Profile', description: 'A short professional summary or objective.', designs: [
      { id: 'original', name: 'Original CV style', description: 'Uses the profile section’s current typography and spacing.', width: 110, height: 30, fields: [{ subtitle: '', text: 'Write a concise professional summary.' }] },
      { id: 'highlight', name: 'Highlighted summary', description: 'Adds a soft background and inset spacing to make the summary stand out.', width: 110, height: 34, fields: [{ subtitle: '', text: 'Write a concise professional summary.' }] }
    ]
  },
  {
    id: 'experience', name: 'Experience', description: 'Roles, employers, dates, and achievements.', designs: [
      { id: 'original', name: 'Original CV style', description: 'Keeps the experience section in the CV’s existing style.', width: 110, height: 52, fields: [{ subtitle: 'Job title · company · dates', text: 'Add responsibilities and results.' }] },
      { id: 'timeline', name: 'Timeline', description: 'Connects roles with a clear vertical timeline.', width: 110, height: 52, fields: [{ subtitle: 'Job title · company · dates', text: 'Add responsibilities and results.' }] },
      { id: 'compact', name: 'Compact roles', description: 'Tightens the spacing for CVs with several roles.', width: 110, height: 48, fields: [{ subtitle: 'Job title · company · dates', text: 'Add concise responsibilities and results.' }] },
      { id: 'cards', name: 'Role cards', description: 'Separates each role into a lightly outlined card.', width: 110, height: 56, fields: [{ subtitle: 'Job title · company · dates', text: 'Add responsibilities and results.' }] }
    ]
  },
  {
    id: 'education', name: 'Education', description: 'Schools, qualifications, fields of study, and dates.', designs: [
      { id: 'original', name: 'Original CV style', description: 'Keeps education entries in the existing CV style.', width: 110, height: 42, fields: [{ subtitle: 'School · qualification · dates', text: 'Add field of study or a notable result.' }] },
      { id: 'timeline', name: 'Academic timeline', description: 'Shows study history in chronological order.', width: 110, height: 42, fields: [{ subtitle: 'School · qualification · dates', text: 'Add field of study or a notable result.' }] },
      { id: 'compact', name: 'Compact credentials', description: 'Uses less vertical space for multiple qualifications.', width: 110, height: 38, fields: [{ subtitle: 'School · qualification · dates', text: 'Add field of study or a notable result.' }] }
    ]
  },
  {
    id: 'projects', name: 'Projects', description: 'Selected projects, links, and outcomes.', designs: [
      { id: 'original', name: 'Original CV style', description: 'Keeps project entries in the current CV style.', width: 110, height: 44, fields: [{ subtitle: 'Project name · year', text: 'Describe the project and its result.' }] },
      { id: 'cards', name: 'Project cards', description: 'Gives each project a separate outlined card.', width: 110, height: 50, fields: [{ subtitle: 'Project name · year', text: 'Describe the project and its result.' }] },
      { id: 'compact', name: 'Compact portfolio', description: 'Keeps project names, links, and results in a tight list.', width: 110, height: 38, fields: [{ subtitle: 'Project name · year', text: 'Describe the project and its result.' }] }
    ]
  },
  {
    id: 'skills', name: 'Skills', description: 'Grouped technical, professional, or language skills.', designs: [
      { id: 'original', name: 'Original CV style', description: 'Preserves the skills section’s current appearance.', width: 90, height: 42, fields: [{ subtitle: 'Skill group', text: 'Skill 1, Skill 2, Skill 3' }] },
      { id: 'groups', name: 'Grouped list', description: 'Organizes skills under clear category headings.', width: 100, height: 42, fields: [{ subtitle: 'Skill group', text: 'Skill 1, Skill 2, Skill 3' }] },
      { id: 'chips', name: 'Skill chips', description: 'Displays short skills as compact visual tags.', width: 90, height: 34, fields: [{ subtitle: 'Skill group', text: 'Skill 1, Skill 2, Skill 3' }] }
    ]
  },
  {
    id: 'languages', name: 'Languages', description: 'Languages and proficiency levels.', designs: [
      { id: 'original', name: 'Original CV style', description: 'Keeps language entries in the current CV style.', width: 90, height: 32, fields: [{ subtitle: 'Language · level', text: 'Arabic · native\nFrench · fluent' }] },
      { id: 'compact', name: 'Compact list', description: 'Shows languages and levels on concise rows.', width: 90, height: 30, fields: [{ subtitle: 'Language · level', text: 'Arabic · native\nFrench · fluent' }] }
    ]
  },
  {
    id: 'certifications', name: 'Certifications', description: 'Certificates, issuing organizations, and dates.', designs: [
      { id: 'original', name: 'Original CV style', description: 'Keeps certifications in the current CV style.', width: 90, height: 32, fields: [{ subtitle: '', text: 'Certification · issuer · date' }] },
      { id: 'compact', name: 'Compact credentials', description: 'Fits certificate titles and issuers into a short list.', width: 90, height: 30, fields: [{ subtitle: '', text: 'Certification · issuer · date' }] }
    ]
  },
  {
    id: 'interests', name: 'Interests', description: 'Personal interests and activities relevant to your application.', designs: [
      { id: 'original', name: 'Original CV style', description: 'Keeps interests in the existing CV style.', width: 80, height: 30, fields: [{ subtitle: '', text: 'Interest 1 · Interest 2' }] },
      { id: 'compact', name: 'Compact list', description: 'Groups short interests into a small, readable block.', width: 80, height: 26, fields: [{ subtitle: '', text: 'Interest 1 · Interest 2' }] }
    ]
  },
  {
    id: 'volunteering', name: 'Volunteering', description: 'Community work, associations, and service.', designs: [
      { id: 'original', name: 'Original CV style', description: 'Keeps volunteer experience in the current CV style.', width: 100, height: 38, fields: [{ subtitle: 'Organization · dates', text: 'Describe your contribution.' }] },
      { id: 'compact', name: 'Compact entry', description: 'Emphasizes the organization and your contribution in fewer lines.', width: 100, height: 34, fields: [{ subtitle: 'Organization · dates', text: 'Describe your contribution.' }] }
    ]
  },
  {
    id: 'links', name: 'Links & portfolio', description: 'Websites, portfolios, profiles, and work samples.', designs: [
      { id: 'original', name: 'Original CV style', description: 'Keeps links in the current CV style.', width: 100, height: 34, fields: [{ subtitle: 'Portfolio · profile · work sample', text: 'Add a link and a short label.' }] },
      { id: 'compact', name: 'Compact link list', description: 'Keeps several links readable in a short list.', width: 100, height: 30, fields: [{ subtitle: 'Portfolio · profile · work sample', text: 'Add a link and a short label.' }] }
    ]
  },
  {
    id: 'text', name: 'Text and layout', description: 'Supporting headings, text, and spacing.', designs: [
      { id: 'paragraph', name: 'Text block', description: 'Adds an editable title and paragraph.', width: 78, height: 38, label: 'Text block', title: 'Text block', fields: [{ subtitle: 'Block title', text: 'Text' }] },
      { id: 'heading', name: 'Section heading', description: 'Adds a short heading that can label another section.', width: 86, height: 16, label: 'Heading', title: 'Section heading', fields: [] },
      { id: 'divider', name: 'Divider line', description: 'Adds a thin separator between content groups.', width: 96, height: 4, html: '<div class="layout-divider"></div>', label: 'Divider' },
      { id: 'spacer', name: 'Blank spacer', description: 'Adds adjustable space between CV sections.', width: 60, height: 14, html: '<div class="layout-spacer"></div>', label: 'Spacer' }
    ]
  }
];

const ITEM_CATALOG_TYPE_GROUPS = ITEM_DESIGN_GROUPS.map(({ id, name, description }) => ({ id, name, description }));
let cvbuildrCatalogTypeSelection = '';
const LAYOUT_ITEM_LIBRARY = ITEM_DESIGN_GROUPS.flatMap((group) => group.designs.map((design) => ({
  id: `${group.id}-${design.id}`,
  typeId: group.id,
  designId: design.id,
  typeName: group.name,
  name: design.name,
  description: group.description,
  designDescription: design.description,
  label: design.label || group.name,
  title: design.title || group.name,
  width: design.width || 90,
  height: design.height || 36,
  structured: design.structured !== false && !design.html,
  fields: design.fields || [],
  html: design.html || ''
})));
const TEMPLATE_COLOR_DEFAULTS = {
  aurora: { primary: '#111827', secondary: '#eef2ff', dark: '#111827' },
  minimal: { primary: '#111111', secondary: '#f4f4f5', dark: '#18181b' },
  sapphire: { primary: '#0f4c81', secondary: '#dbeafe', dark: '#0f172a' },
  emerald: { primary: '#087f5b', secondary: '#d1fae5', dark: '#064e3b' },
  noir: { primary: '#f7f7fb', secondary: '#272b35', dark: '#f7f7fb' },
  classic: { primary: '#111111', secondary: '#f5f5f4', dark: '#111111' },
  'legacy-sectionline': { primary: '#5f7280', secondary: '#f2f5f7', dark: '#151515' },
  manuscript: { primary: '#222222', secondary: '#eeeeee', dark: '#111111' },
  'legacy-sidebar': { primary: '#5f7280', secondary: '#f2f5f7', dark: '#151515' }
};

let adminSettings = { templateColors: {}, platform: {} };

function el(id) {
  return document.getElementById(id);
}

function getActiveGeneratedDesign() {
  const id = workStorage().getItem('cv_generated_design');
  const design = (window.GENERATED_DESIGNS || []).find((item) => item.id === id);
  if (!design) return null;
  return { ...design };
}

function templateKey(templateId = activeCV?.template || 'aurora') {
  return `template:${templateId || 'aurora'}`;
}

function currentDesignKey(cv = activeCV, generatedDesign = getActiveGeneratedDesign()) {
  return generatedDesign?.id || templateKey(cv?.template || 'aurora');
}

function normalizeEditorStyleSettings(settings = {}) {
  return normalizeProjectStyleSettings(settings || {});
}

function getCurrentStyleSettings() {
  try {
    const stored = JSON.parse(workStorage().getItem(CV_STYLE_SETTINGS_KEY) || '{}');
    if (stored && Object.keys(stored).length) return normalizeEditorStyleSettings(stored);
  } catch (error) {
    // Fall back to the project state below.
  }
  return normalizeEditorStyleSettings(getCurrentProject()?.styleSettings || DEFAULT_STYLE_SETTINGS);
}

function setCurrentStyleSettings(settings = {}) {
  const next = normalizeEditorStyleSettings({ ...getCurrentStyleSettings(), ...settings });
  workStorage().setItem(CV_STYLE_SETTINGS_KEY, JSON.stringify(next));
  return next;
}

function isColoredStyle() {
  return getCurrentStyleSettings().variant === 'colored';
}

function getStoredDesignColors(key) {
  try {
    const colors = JSON.parse(workStorage().getItem(CV_DESIGN_COLORS_KEY) || '{}');
    if (colors?.id === key || (colors?.cvId && colors.cvId === activeCV?.id)) return normalizeProjectDesignColors(colors);
  } catch (error) {
    // Fall through to legacy/project storage.
  }
  try {
    const legacy = JSON.parse(workStorage().getItem('cv_generated_design_colors') || '{}');
    if (legacy?.id === key) return normalizeProjectDesignColors(legacy);
  } catch (error) {
    // Fall through to project storage.
  }
  const project = getCurrentProject();
  if (!project?.designColors) return {};
  const projectKey = project.generatedId || templateKey(project.template || 'aurora');
  return (projectKey === key || project.cvId === activeCV?.id) ? normalizeProjectDesignColors(project.designColors) : {};
}

function getGeneratedDesignColors(id = workStorage().getItem('cv_generated_design') || '') {
  return getStoredDesignColors(id);
}

function setGeneratedDesignColors(id, colors = {}) {
  if (!id) return;
  workStorage().setItem('cv_generated_design_colors', JSON.stringify({
    id,
    primary: colors.primary,
    secondary: colors.secondary,
    dark: colors.dark
  }));
}

function defaultDesignColors(cv = activeCV, generatedDesign = getActiveGeneratedDesign()) {
  if (generatedDesign) {
    const base = (window.GENERATED_DESIGNS || []).find((item) => item.id === generatedDesign.id) || generatedDesign;
    return {
      primary: base.primary || '#2563eb',
      secondary: base.secondary || '#dbeafe',
      dark: base.dark || '#111827'
    };
  }
  return adminSettings.templateColors?.[cv?.template || 'aurora']
    || TEMPLATE_COLOR_DEFAULTS[cv?.template || 'aurora']
    || TEMPLATE_COLOR_DEFAULTS.aurora;
}

async function loadAdminSettings() {
  try {
    const baseUrl = getApiBaseUrl();
    const url = baseUrl ? `${baseUrl}/api/settings` : '/api/settings';
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) return adminSettings;
    const data = await response.json();
    adminSettings = data.settings || adminSettings;
  } catch (error) {
    // Static file usage keeps the built-in defaults.
  }
  return adminSettings;
}

function visibleGeneratedDesigns(includeCurrent = false) {
  const hidden = new Set(adminSettings.designs?.hiddenGeneratedDesignIds || []);
  const currentGenerated = workStorage().getItem('cv_generated_design') || '';
  const retired = window.RETIRED_DESIGN_IDS || new Set();
  return (window.GENERATED_DESIGNS || []).filter((design) => (
    (!hidden.has(design.id) && !retired.has(design.id)) || (includeCurrent && design.id === currentGenerated)
  ));
}

function getCurrentDesignColors(cv = activeCV, generatedDesign = getActiveGeneratedDesign()) {
  const base = defaultDesignColors(cv, generatedDesign);
  if (!isColoredStyle()) return base;
  return { ...base, ...getStoredDesignColors(currentDesignKey(cv, generatedDesign)) };
}

function setCurrentDesignColors(colors = {}, cv = activeCV, generatedDesign = getActiveGeneratedDesign()) {
  if (!isExactLockedDesign(cv, generatedDesign)) setCurrentStyleSettings({ variant: 'colored' });
  const key = currentDesignKey(cv, generatedDesign);
  const next = {
    ...defaultDesignColors(cv, generatedDesign),
    ...normalizeProjectDesignColors(colors)
  };
  workStorage().setItem(CV_DESIGN_COLORS_KEY, JSON.stringify({
    id: key,
    cvId: cv?.id || activeCV?.id || '',
    primary: next.primary,
    secondary: next.secondary,
    dark: next.dark
  }));
  if (generatedDesign) setGeneratedDesignColors(generatedDesign.id, next);
  return next;
}

function getPersonalDesignColors(cv = activeCV, generatedDesign = getActiveGeneratedDesign()) {
  return getStoredDesignColors(currentDesignKey(cv, generatedDesign));
}

function getCurrentTemplateId(cv = activeCV) {
  return cv?.template || workStorage().getItem(TEMPLATE_KEY) || 'aurora';
}

function routeState() {
  const params = new URLSearchParams(location.search);
  return {
    project: params.get('project') || '',
    cv: params.get('cv') || '',
    design: params.get('design') || params.get('template') || '',
    generated: params.get('generated') || '',
    sessionDraft: params.get('sessionDraft') === '1',
    isNew: params.get('new') === '1',
    adminDesign: params.get('adminDesign') || '',
    createDefaultDesign: params.get('createDefaultDesign') === '1'
  };
}

const editorStartupRoute = routeState();

function isAdminStudio() {
  return typeof isAdmin === 'function' && isAdmin() && !editorStartupRoute.sessionDraft;
}

function stampCvDesignMetadata(cv, generatedDesign = getActiveGeneratedDesign()) {
  if (!cv) return cv;
  const generatedId = generatedDesign?.id || workStorage().getItem('cv_generated_design') || '';
  cv.generatedDesignId = generatedId;
  const personalColors = getPersonalDesignColors(cv, generatedDesign);
  if (personalColors && Object.keys(personalColors).length) {
    cv.designColors = personalColors;
  } else if (!cv.designColors || !Object.keys(cv.designColors).length) {
    const current = getCurrentDesignColors(cv, generatedDesign);
    if (current && Object.keys(current).length) {
      cv.designColors = clone(current);
    }
  }
  cv.styleSettings = getCurrentStyleSettings();
  cv.exampleKind = isAdminStudio() ? 'admin-design-example' : (cv.exampleKind || '');
  return cv;
}

function contentFieldsFromCv(cv = {}) {
  return {
    basics: clone(cv.basics || {}),
    profile: cv.profile || '',
    skills: clone(cv.skills || []),
    experience: clone(cv.experience || []),
    projects: clone(cv.projects || []),
    education: clone(cv.education || []),
    certifications: clone(cv.certifications || []),
    languages: clone(cv.languages || []),
    interests: clone(cv.interests || []),
    volunteering: clone(cv.volunteering || []),
    links: clone(cv.links || [])
  };
}

function mergeContentIntoCurrentDesign(sourceCv = {}, designCv = activeCV || {}, options = {}) {
  const source = normalizeCV(sourceCv);
  const design = normalizeCV(designCv);
  const preserveIdentity = options.preserveIdentity !== false;
  const next = {
    ...design,
    ...contentFieldsFromCv(source),
    contentSourceId: source.id || '',
    contentSourceTitle: source.title || source.basics?.name || ''
  };
  if (!preserveIdentity) {
    next.id = source.id || design.id;
    next.title = source.title || source.basics?.name || design.title;
  }
  next.template = design.template || source.template || 'aurora';
  next.generatedDesignId = design.generatedDesignId || workStorage().getItem('cv_generated_design') || '';
  next.designColors = clone(design.designColors || {});
  next.styleSettings = clone(design.styleSettings || getCurrentStyleSettings());
  next.layoutMode = design.layoutMode === 'freeform' ? 'freeform' : 'template';
  next.layout = normalizeFreeformLayout(design.layout);
  next.freeformLayoutDirty = Boolean(design.freeformLayoutDirty);
  next.freeformLayoutInitializedFor = design.freeformLayoutInitializedFor || freeformDesignSignature(design);
  // Admin designs are source layouts. A guest edits a session copy and may add
  // content slots or move blocks without changing the published source.
  next.lockLayoutSlots = isAdminStudio();
  return stampCvDesignMetadata(next);
}

function editorHrefForCvDesign(cv, template = cv?.template || 'aurora', generatedId = cv?.generatedDesignId || '') {
  const params = new URLSearchParams();
  if (cv?.id) params.set('cv', cv.id);
  if (generatedId) {
    params.set('design', 'generated');
    params.set('generated', generatedId);
  } else if (template) {
    params.set('design', template);
  }
  return `editor.html${params.toString() ? `?${params}` : ''}`;
}

function syncRoute(cv = activeCV) {
  if (!cv) return;
  const params = new URLSearchParams();
  const project = getCurrentProject();
  if (!isAdminStudio() && project?.id) params.set('project', project.id);
  if (cv.id) params.set('cv', cv.id);
  const generatedId = workStorage().getItem('cv_generated_design');
  if (generatedId) {
    params.set('design', 'generated');
    params.set('generated', generatedId);
  } else if (cv.template) {
    params.set('design', cv.template);
  }
  if (editorStartupRoute.sessionDraft) params.set('sessionDraft', '1');
  const next = `${location.pathname}?${params.toString()}`;
  if (`${location.pathname}${location.search}` !== next) history.replaceState(null, '', next);
}

function activateCvSession(cv) {
  const normalized = normalizeCV(cv);
  workStorage().setItem(SELECTED_CV_KEY, normalized.id);
  workStorage().setItem(STORAGE_KEY, JSON.stringify(normalized));
  workStorage().setItem(TEMPLATE_KEY, normalized.template || 'aurora');
  return clone(normalized);
}

async function loadInitialCVFromRoute() {
  const state = editorStartupRoute;
  const availableCvs = await loadLibrary();
  const hasPrivateStarter = availableCvs.cvs.some((item) => item.id === 'mortadha-fullstack');
  if (hasPrivateStarter && state.cv === 'sample-fullstack') {
    // Older installations may reopen an old Riley sample URL. Migrate only
    // that default sample route; keep all other explicitly selected drafts.
    state.cv = 'mortadha-fullstack';
    const routeProject = state.project ? getProjectById(state.project) : null;
    if (routeProject && (routeProject.cvId === 'sample-fullstack' || routeProject.cvData?.id === 'sample-fullstack')) {
      state.project = '';
      setCurrentProjectId('');
    } else if (getCurrentProject()?.cvId === 'sample-fullstack' || getCurrentProject()?.cvData?.id === 'sample-fullstack') {
      setCurrentProjectId('');
    }
  }
  if (state.isNew) {
    setCurrentProjectId('');
    workStorage().removeItem('cv_generated_design');
    const cv = await createBlankCV();
    if (!isAdminStudio()) {
      upsertWorkingProject(cv, {
        projectName: defaultProjectName(cv),
        designName: tname(cv.template),
        template: cv.template,
        generatedId: '',
        createdFromScratch: true
      });
    } else {
      await persistAdminSave(stampCvDesignMetadata(cv)).catch(() => cv);
    }
    return cv;
  }

  let project = state.project ? getProjectById(state.project) : null;
  if (!isAdminStudio() && !project && !state.cv && !state.design && !state.generated) {
    const previousProject = getCurrentProject() || getLastProject();
    if (hasPrivateStarter && (previousProject?.cvId === 'sample-fullstack' || previousProject?.cvData?.id === 'sample-fullstack')) {
      setCurrentProjectId('');
      project = null;
    } else {
      project = previousProject;
    }
  }
  if (project) {
    activateProject(project);
    let cv = project.cvData ? activateCvSession(project.cvData) : await selectCV(project.cvId);
    cv.layout = normalizeFreeformLayout(cv.layout);
    cv.layoutMode = (cv.layoutMode === 'freeform' || cv.freeformLayoutDirty === true) ? 'freeform' : 'template';
    cv.lockLayoutSlots = isAdminStudio() && Boolean(cv.lockLayoutSlots);
    if (project.generatedId) workStorage().setItem('cv_generated_design', project.generatedId);
    else {
      workStorage().removeItem('cv_generated_design');
      cv.template = project.template || cv.template || 'aurora';
      workStorage().setItem(TEMPLATE_KEY, cv.template);
      workStorage().setItem(STORAGE_KEY, JSON.stringify(cv));
    }
    return cv;
  }

  if (state.generated) workStorage().setItem('cv_generated_design', state.generated);
  if (state.design && state.design !== 'generated') workStorage().removeItem('cv_generated_design');

  const targetCvId = state.cv || getSelectedCvId(availableCvs);
  const pendingAdminCv = readPendingAdminEditCv(targetCvId);
  const selectedCv = state.cv ? await selectCV(state.cv) : await getCurrentCV();
  const cv = pendingAdminCv || selectedCv;
  if (pendingAdminCv) {
    workStorage().setItem(SELECTED_CV_KEY, cv.id);
    workStorage().setItem(STORAGE_KEY, JSON.stringify(cv));
    workStorage().setItem(TEMPLATE_KEY, cv.template || 'aurora');
    if (cv.generatedDesignId) workStorage().setItem('cv_generated_design', cv.generatedDesignId);
    else workStorage().removeItem('cv_generated_design');
    if (cv.designColors && Object.keys(cv.designColors).length) {
      workStorage().setItem(CV_DESIGN_COLORS_KEY, JSON.stringify({
        id: cv.generatedDesignId || `template:${cv.template || 'aurora'}`,
        cvId: cv.id,
        ...cv.designColors
      }));
    }
    if (cv.styleSettings) workStorage().setItem(CV_STYLE_SETTINGS_KEY, JSON.stringify(cv.styleSettings));
  }
  cv.layout = normalizeFreeformLayout(cv.layout);
  cv.layoutMode = (cv.layoutMode === 'freeform' || cv.freeformLayoutDirty === true) ? 'freeform' : 'template';
  cv.lockLayoutSlots = isAdminStudio() && Boolean(cv.lockLayoutSlots || cv.freeformLayoutDirty);
  if (!pendingAdminCv && state.design && state.design !== 'generated') {
    cv.template = state.design;
    workStorage().setItem(TEMPLATE_KEY, state.design);
    workStorage().setItem(STORAGE_KEY, JSON.stringify(cv));
  }
  if (pendingAdminCv) {
    persistAdminSave(clone(cv)).then((saved) => {
      if (saved && activeCV?.id === saved.id && !workStorage().getItem(ADMIN_PENDING_SAVE_KEY)) activeCV = saved;
    }).catch((error) => console.warn('Unable to flush pending admin edit on reload', error));
  }
  const generatedId = state.generated || workStorage().getItem('cv_generated_design') || '';
  if (!isAdminStudio()) {
    const workingCv = clone(cv);
    const designName = generatedId ? designLabel(workingCv.template, generatedId) : tname(workingCv.template);
    const project = upsertWorkingProject(workingCv, {
      projectName: defaultProjectName(workingCv),
      designName,
      template: workingCv.template,
      generatedId
    });
    if (project) {
      activateProject(project);
      activateCvSession(workingCv);
      syncRoute(workingCv);
    }
    return workingCv;
  }
  return cv;
}

function linesToArray(value) {
  return String(value || '').split('\n').map((line) => line.trim()).filter(Boolean);
}

function commaToArray(value) {
  return String(value || '').split(',').map((line) => line.trim()).filter(Boolean);
}

function setStatus(message) {
  const status = el('editorStatus');
  if (status) status.textContent = message;
}

function setSaveState(state = 'session', message = '') {
  const target = el('saveState');
  if (!target) return;
  target.dataset.state = state;
  target.textContent = message || (isAdminStudio()
    ? 'Publishing to public examples...'
    : (isAuthenticated() && !editorStartupRoute.sessionDraft ? 'Saving to account...' : 'Saved in this browser session'));
}

function syncProjectNameField(cv, designName, generatedId = '') {
  const input = el('projectName');
  if (!input || !cv?.id) return '';
  if (isAdminStudio()) {
    input.placeholder = cv.title || cv.basics?.name || 'Public CV example';
    input.value = cv.title || cv.basics?.name || '';
    input.dataset.projectId = '';
    return input.value.trim();
  }
  const existing = getCurrentProject()?.cvId === cv.id ? getCurrentProject() : findProjectForCV(cv.id);
  const fallback = defaultProjectName(cv);
  input.placeholder = fallback;
  if (input.dataset.projectId !== (existing?.id || '')) {
    input.value = existing?.projectName || fallback;
    input.dataset.projectId = existing?.id || '';
  }
  return input.value.trim() || existing?.projectName || fallback;
}

function currentSessionDesignFingerprint(cv = activeCV) {
  const generated = getActiveGeneratedDesign();
  const styleSettings = getCurrentStyleSettings();
  const layout = normalizeFreeformLayout(cv?.layout);
  const items = Object.fromEntries(Object.keys(layout.items).sort().map((key) => [key, layout.items[key]]));
  const colors = styleSettings.variant === 'colored'
    ? normalizeProjectDesignColors(getCurrentDesignColors(cv, generated))
    : {};
  const project = typeof getCurrentProject === 'function' ? getCurrentProject() : null;
  return JSON.stringify({
    savedDesignId: project?.savedDesignId || workStorage().getItem('cv_saved_design') || '',
    generatedId: generated?.id || workStorage().getItem('cv_generated_design') || '',
    template: cv?.template || workStorage().getItem(TEMPLATE_KEY) || 'aurora',
    styleSettings,
    colors,
    layoutMode: cv?.layoutMode === 'freeform' ? 'freeform' : 'template',
    layout: {
      page: layout.page,
      pageCount: layout.pageCount,
      items,
      removedKeys: layout.removedKeys,
      manualPageCount: layout.manualPageCount,
      titleFontSize: layout.titleFontSize,
      subtitleFontSize: layout.subtitleFontSize,
      textFontSize: layout.textFontSize
    }
  });
}

function ensureSessionDesignBaseline(project, cv = activeCV) {
  if (!project || project.designBaseline || shouldShowSessionDraftNotice(project, '')) return project;
  return upsertWorkingProject(cv, {
    projectName: project.projectName,
    designName: project.design,
    template: project.template,
    generatedId: project.generatedId,
    savedDesignId: project.savedDesignId,
    savedDesignName: project.savedDesignName,
    savedDesignOwnerRole: project.savedDesignOwnerRole,
    designBaseline: currentSessionDesignFingerprint(cv),
    createdFromScratch: project.createdFromScratch,
    persistServer: false
  }) || project;
}

function saveProjectProgress(cv, designName, generatedId = '', persistServer = true) {
  if (!cv?.id) return;
  if (isAdminStudio()) return null;
  const current = getCurrentProject();
  const projectName = el('projectName')?.value.trim() || current?.projectName || defaultProjectName(cv);
  const generatedDesign = getActiveGeneratedDesign();
  let savedDesignMeta = {};
  try { savedDesignMeta = JSON.parse(workStorage().getItem('cv_saved_design_meta') || '{}'); } catch (_) { /* optional session metadata */ }
  const project = upsertWorkingProject(cv, {
    projectName,
    designName: designName || tname(cv.template),
    template: cv.template || 'aurora',
    generatedId: generatedId || '',
    savedDesignId: workStorage().getItem('cv_saved_design') || '',
    savedDesignName: savedDesignMeta.name || '',
    savedDesignOwnerRole: savedDesignMeta.ownerRole || '',
    designColors: getPersonalDesignColors(cv, generatedDesign),
    styleSettings: getCurrentStyleSettings(),
    persistServer
  });
  if (project && el('projectName')) el('projectName').dataset.projectId = project.id;
  return project;
}

function renderProjectProgress() {
  const root = el('projectProgressList');
  if (!root) return;
  if (isAdminStudio()) {
    root.innerHTML = '<p class="muted-line compact">Create public CV examples here. Publish a design for everyone from the Designs tab.</p>';
    return;
  }
  if (!isAuthenticated() || editorStartupRoute.sessionDraft) {
    const params = new URLSearchParams({ draftProject: getCurrentProjectId() });
    root.innerHTML = `<p class="draft-signin-hint">This draft is saved only in this tab. <a href="account.html?${escapeHtml(params.toString())}">Review import options</a>.</p>`;
    return;
  }
  const projects = loadProjects();
  if (!projects.length) {
    root.innerHTML = '<p class="muted-line compact">The active project will appear here.</p>';
    return;
  }
  root.innerHTML = projects.slice(0, 6).map((project) => {
    const when = project.updatedAt ? new Date(project.updatedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : 'Autosaved';
    const active = project.id === getCurrentProjectId() ? ' active' : '';
    const history = (project.designHistory || []).slice(0, 3).map((item) => item.design).join(', ');
    return `
      <button class="draft-project${active}" type="button" data-project-id="${escapeHtml(project.id)}">
        <strong>${escapeHtml(project.projectName || project.title)}</strong>
        <span>${escapeHtml(project.design || '')}</span>
        ${history ? `<span class="project-history">Tried: ${escapeHtml(history)}</span>` : ''}
        <small>${escapeHtml(when)}</small>
      </button>
    `;
  }).join('');
}

function applyAdminStudioMode() {
  const admin = isAdminStudio();
  document.body.classList.toggle('admin-studio', admin);
  document.querySelectorAll('.draft-projects').forEach((node) => {
    node.hidden = admin;
  });
  const contentHeading = document.querySelector('#studioTabContent .panel-heading h1');
  if (contentHeading) contentHeading.textContent = admin ? 'Public CV content' : 'CV content';
  const contentNote = document.querySelector('#studioTabContent .panel-heading .panel-note');
  if (contentNote) {
    contentNote.textContent = admin
      ? 'Edit this public example or its text here. Use Layers → Assets to add a CV section or choose its design.'
      : 'Edit fields or click text on the CV. Add entries here; use Layers → Assets to add a whole section or choose its design.';
  }
  const currentLabel = el('cvSelector')?.closest('label');
  if (currentLabel) currentLabel.childNodes[0].textContent = admin ? 'Public example ' : 'Current resume ';
  document.querySelectorAll('.studio-resume-menu button[data-studio-action="save"]').forEach((button) => {
    button.textContent = admin ? 'Publish example' : (button.classList.contains('full') ? 'Save changes' : 'Save');
  });
  const deleteButton = document.querySelector('#studioTabContent .editor-actions-row button[data-studio-action="delete-cv"]');
  if (deleteButton) deleteButton.textContent = admin ? 'Remove example' : 'Delete';
  document.querySelectorAll('[data-action="drop-project"]').forEach((button) => {
    button.hidden = admin;
  });
}

function initializeGuestDraftBanner() {
  const banner = el('guestDraftBanner');
  const signIn = el('guestDraftSignIn');
  if (!banner || !signIn) return;
  if (isAuthenticated() && !editorStartupRoute.sessionDraft) {
    banner.hidden = true;
    document.body.classList.remove('guest-draft-visible');
    return;
  }
  const project = typeof getSessionProjectById === 'function'
    ? getSessionProjectById(getCurrentProjectId())
    : getCurrentProject();
  if (!project?.cvData) {
    banner.hidden = true;
    document.body.classList.remove('guest-draft-visible');
    return;
  }
  const trackedProject = ensureSessionDesignBaseline(project, activeCV || project.cvData);
  const fingerprint = currentSessionDesignFingerprint(activeCV || project.cvData);
  if (!shouldShowSessionDraftNotice(trackedProject, fingerprint)) {
    banner.hidden = true;
    document.body.classList.remove('guest-draft-visible');
    return;
  }
  const session = typeof getSafeSessionStorage === 'function' ? getSafeSessionStorage() : sessionStorage;
  if (session.getItem(`cvbuildr_guest_draft_notice:${trackedProject.id}`) === '1') {
    banner.hidden = true;
    document.body.classList.remove('guest-draft-visible');
    return;
  }
  const params = new URLSearchParams({ draftProject: trackedProject.id });
  signIn.href = `account.html?${params.toString()}`;
  if (editorStartupRoute.sessionDraft) {
    const message = el('guestDraftMessage');
    const cta = el('guestDraftSignIn');
    if (message) message.innerHTML = '<strong>This CV remains only in this tab’s session.</strong> Keep editing here, or choose how to save it to your account.';
    if (cta) cta.textContent = isAdmin() ? 'Save this design' : 'Import session CV';
  }
  banner.hidden = false;
  document.body.classList.add('guest-draft-visible');
}

function isExactLockedDesign(cv = activeCV, generatedDesign = getActiveGeneratedDesign()) {
  return false;
}

function previewStyleClasses(cv = activeCV, generatedDesign = getActiveGeneratedDesign()) {
  if (isExactLockedDesign(cv, generatedDesign)) return 'cv-style-default';
  const settings = getCurrentStyleSettings();
  return settings.variant === 'colored' ? `cv-style-colored cv-font-${settings.font}` : 'cv-style-default';
}

function applyDesignPresentation(target, cv = activeCV, generatedDesign = getActiveGeneratedDesign()) {
  const colors = getCurrentDesignColors(cv, generatedDesign);
  const settings = isExactLockedDesign(cv, generatedDesign) ? DEFAULT_STYLE_SETTINGS : getCurrentStyleSettings();
  target.style.setProperty('--gd-primary', colors.primary);
  target.style.setProperty('--gd-secondary', colors.secondary);
  target.style.setProperty('--gd-dark', colors.dark);
  if (settings.variant === 'colored' && !isExactLockedDesign(cv, generatedDesign)) {
    target.style.setProperty('--cv-primary', colors.primary);
    target.style.setProperty('--cv-secondary', colors.secondary);
    target.style.setProperty('--cv-dark', colors.dark);
    target.style.setProperty('--cv-font-family', projectFontStack(settings.font));
  }
}

function previewStyleAttribute(cv = activeCV, generatedDesign = getActiveGeneratedDesign()) {
  const colors = getCurrentDesignColors(cv, generatedDesign);
  const settings = isExactLockedDesign(cv, generatedDesign) ? DEFAULT_STYLE_SETTINGS : getCurrentStyleSettings();
  const vars = [
    `--gd-primary:${escapeHtml(colors.primary)}`,
    `--gd-secondary:${escapeHtml(colors.secondary)}`,
    `--gd-dark:${escapeHtml(colors.dark)}`
  ];
  if (settings.variant === 'colored' && !isExactLockedDesign(cv, generatedDesign)) {
    vars.push(
      `--cv-primary:${escapeHtml(colors.primary)}`,
      `--cv-secondary:${escapeHtml(colors.secondary)}`,
      `--cv-dark:${escapeHtml(colors.dark)}`,
      `--cv-font-family:${escapeHtml(projectFontStack(settings.font))}`
    );
  }
  return ` style="${vars.join(';')}"`;
}

function makePreviewPaper(pageClass, generatedDesign, index, cv = activeCV) {
  const page = document.createElement('section');
  page.className = `paper editor-paper ${pageClass} ${previewStyleClasses(cv, generatedDesign)}`;
  page.setAttribute('aria-label', `CV page ${index + 1}`);
  applyDesignPresentation(page, cv, generatedDesign);
  page.innerHTML = `<div class="editor-page-label">Page ${index + 1}</div>`;
  return page;
}

function makePreviewCvRoot(templateId, generatedDesign, cv = activeCV) {
  const root = document.createElement('div');
  root.className = `cv cv-${generatedDesign ? 'generated' : templateId}`;
  applyDesignPresentation(root, cv, generatedDesign);
  return root;
}

function ensurePreviewCvRoot(page, templateId, generatedDesign, cv = activeCV) {
  let root = page.querySelector(':scope > .cv');
  if (!root) {
    root = makePreviewCvRoot(templateId, generatedDesign, cv);
    page.appendChild(root);
  }
  return root;
}

function buildPreviewAtoms(cv, templateId, generatedDesign) {
  const wrapper = document.createElement('div');
  wrapper.innerHTML = renderCV(cv, generatedDesign ? 'generated' : templateId);
  const cvRoot = wrapper.firstElementChild;
  if (!cvRoot) return [];

  return splitFlowBlocks([...cvRoot.children]);
}

function cloneWithOnly(block, child, childWrapper = null, includeTitle = true) {
  const shell = block.cloneNode(false);
  const title = block.querySelector(':scope > h2');
  if (!includeTitle) shell.classList.add('cv-section-continuation');
  if (title) {
    const titleNode = title.cloneNode(true);
    if (!includeTitle) titleNode.hidden = true;
    shell.appendChild(titleNode);
  }
  if (childWrapper) {
    const wrapper = childWrapper.cloneNode(false);
    wrapper.appendChild(child.cloneNode(true));
    shell.appendChild(wrapper);
  } else {
    shell.appendChild(child.cloneNode(true));
  }
  return shell;
}

function splitFlowBlock(block) {
  if (!block?.cloneNode) return [];
  const directItems = [...block.children].filter((child) => child.matches?.('.item, .skill-group'));
  if (directItems.length > 1) {
    return directItems.map((child, index) => cloneWithOnly(block, child, null, index === 0));
  }

  const title = block.querySelector(':scope > h2');
  const contentChildren = [...block.children].filter((child) => child !== title);
  if (contentChildren.length === 1) {
    const wrapper = contentChildren[0];
    const wrappedItems = [...wrapper.children].filter((child) => child.matches?.('.item, .skill-group'));
    if (wrappedItems.length > 1) {
      return wrappedItems.map((child, index) => cloneWithOnly(block, child, wrapper, index === 0));
    }
  }
  return [block.cloneNode(true)];
}

function revealFlowContinuationTitle(node) {
  if (!node?.classList?.contains('cv-section-continuation')) return;
  const title = node.querySelector(':scope > h2[hidden]');
  if (title) title.hidden = false;
}

function splitFlowBlocks(blocks = []) {
  const atoms = [];
  blocks.forEach((child) => splitFlowBlock(child).forEach((atom) => atoms.push(atom)));
  return atoms;
}

function previewPageOverflows(page, root, guardPx = 0) {
  const children = [...root.children];
  if (!children.length) return false;
  const pageRect = page.getBoundingClientRect();
  const contentBottom = Math.max(...children.map((child) => child.getBoundingClientRect().bottom));
  return contentBottom > pageRect.bottom - guardPx;
}

function previewColumnOverflows(page, column, guardPx = 0) {
  const children = [...column.children];
  if (!children.length) return false;
  const pageRect = page.getBoundingClientRect();
  const contentBottom = Math.max(...children.map((child) => child.getBoundingClientRect().bottom));
  return contentBottom > pageRect.bottom - guardPx;
}

function shouldUseColumnFlow(templateId, generatedDesign) {
  if (generatedDesign) return ['left-rail', 'right-rail'].includes(generatedDesign.layout);
  return templateId === 'legacy-sidebar';
}

function buildColumnFlowGroups(cv, templateId, generatedDesign) {
  const wrapper = document.createElement('div');
  wrapper.innerHTML = renderCV(cv, generatedDesign ? 'generated' : templateId);
  const cvRoot = wrapper.firstElementChild;
  if (!cvRoot) return { header: null, mainAtoms: [], railAtoms: [] };
  const header = cvRoot.querySelector(':scope > .cv-header')?.cloneNode(true) || null;

  if (!generatedDesign && templateId === 'legacy-sidebar') {
    const sidebar = [...(cvRoot.querySelector('.cv-sidebar')?.children || [])];
    const mainAtoms = splitFlowBlocks([...(cvRoot.querySelector('.cv-main')?.children || [])]);
    const continuationAtoms = splitFlowBlocks([...(cvRoot.querySelector('.cv-continuation')?.children || [])]);
    if (continuationAtoms[0]) continuationAtoms[0].dataset.forcePageBreak = 'true';
    return {
      header,
      mainAtoms: [...mainAtoms, ...continuationAtoms],
      railAtoms: splitFlowBlocks(sidebar)
    };
  }

  const mainBlocks = [];
  const railBlocks = [];
  [...cvRoot.children].forEach((child) => {
    if (child.classList?.contains('cv-header')) return;
    if (child.classList?.contains('cv-skills') || child.classList?.contains('cv-extras')) railBlocks.push(child);
    else mainBlocks.push(child);
  });
  return {
    header,
    mainAtoms: splitFlowBlocks(mainBlocks),
    railAtoms: splitFlowBlocks(railBlocks)
  };
}

function makeColumnFlowPage(pageClass, generatedDesign, index, cv, templateId, headerNode = null) {
  const isLegacySidebar = !generatedDesign && templateId === 'legacy-sidebar';
  const page = makePreviewPaper(pageClass, generatedDesign, index, cv);
  page.style.height = '297mm';
  page.style.minHeight = '297mm';
  page.style.overflow = 'hidden';
  const root = makePreviewCvRoot(templateId, generatedDesign, cv);
  root.classList.add('cv-paginated-flow');
  if (headerNode) root.appendChild(headerNode.cloneNode(true));

  const columns = document.createElement('div');
  const rail = document.createElement('aside');
  const main = document.createElement('main');
  columns.className = isLegacySidebar ? 'cv-layout cv-flow-columns' : 'cv-flow-columns';
  rail.className = isLegacySidebar ? 'cv-sidebar cv-flow-rail' : 'cv-flow-rail';
  main.className = isLegacySidebar ? 'cv-main cv-flow-main' : 'cv-flow-main';

  if (generatedDesign?.layout === 'right-rail') {
    columns.append(main, rail);
  } else {
    columns.append(rail, main);
  }
  root.appendChild(columns);
  page.appendChild(root);
  return { page, root, columns, rail, main };
}

function paginateColumnFlowPreviewPages(cv, templateId, generatedDesign, pageClass) {
  const host = document.createElement('div');
  host.className = 'editor-pagination-measure';
  document.body.appendChild(host);
  const groups = buildColumnFlowGroups(cv, templateId, generatedDesign);
  const pages = [];
  const guardPx = generatedDesign?.style === 'compact' ? 18 : 10;

  const ensurePage = (index) => {
    while (pages.length <= index) {
      const slots = makeColumnFlowPage(pageClass, generatedDesign, pages.length, cv, templateId, pages.length === 0 ? groups.header : null);
      host.appendChild(slots.page);
      pages.push(slots);
    }
    return pages[index];
  };

  const pack = (columnName, atoms) => {
    let pageIndex = 0;
    atoms.forEach((atom) => {
      let slots = ensurePage(pageIndex);
      let column = slots[columnName];
      const node = atom.cloneNode(true);
      if (node.dataset.forcePageBreak === 'true' && column.children.length) {
        pageIndex += 1;
        slots = ensurePage(pageIndex);
        column = slots[columnName];
        revealFlowContinuationTitle(node);
      }
      node.removeAttribute('data-force-page-break');
      column.appendChild(node);
      if (previewColumnOverflows(slots.page, column, guardPx) && column.children.length > 1) {
        column.removeChild(node);
        pageIndex += 1;
        slots = ensurePage(pageIndex);
        column = slots[columnName];
        revealFlowContinuationTitle(node);
        column.appendChild(node);
      }
    });
  };

  pack('main', groups.mainAtoms);
  pack('rail', groups.railAtoms);

  pages.forEach((slots) => {
    if (!generatedDesign && templateId === 'legacy-sidebar' && !slots.rail.children.length) {
      slots.columns.classList.add('cv-flow-no-rail');
    }
  });

  const html = pages.map((slots, index) => {
    slots.page.querySelector('.editor-page-label').textContent = `Page ${index + 1}`;
    return slots.page.outerHTML;
  }).join('');
  host.remove();
  return html;
}

function paginatePreviewPages(cv, templateId, generatedDesign) {
  const pageClass = generatedDesign
    ? `generated-template design-${generatedDesign.id} layout-${generatedDesign.layout} style-${generatedDesign.style} accent-${generatedDesign.accent}`
    : `template-${templateId}`;
  if (shouldUseColumnFlow(templateId, generatedDesign)) {
    return paginateColumnFlowPreviewPages(cv, templateId, generatedDesign, pageClass);
  }
  const host = document.createElement('div');
  host.className = 'editor-pagination-measure';
  document.body.appendChild(host);

  const pages = [];
  const newPage = () => {
    const page = makePreviewPaper(pageClass, generatedDesign, pages.length, cv);
    page.style.height = '297mm';
    page.style.minHeight = '297mm';
    page.style.overflow = 'hidden';
    host.appendChild(page);
    pages.push(page);
    ensurePreviewCvRoot(page, templateId, generatedDesign, cv);
    return page;
  };

  let page = newPage();
  const printGuardPx = generatedDesign?.style === 'compact' ? 18 : generatedDesign ? 12 : 10;
  buildPreviewAtoms(cv, templateId, generatedDesign).forEach((atom) => {
    let root = ensurePreviewCvRoot(page, templateId, generatedDesign, cv);
    const node = atom.cloneNode(true);
    root.appendChild(node);

    const nodeGuardPx = printGuardPx;
    if (previewPageOverflows(page, root, nodeGuardPx) && root.children.length > 1) {
      root.removeChild(node);
      page = newPage();
      root = ensurePreviewCvRoot(page, templateId, generatedDesign, cv);
      revealFlowContinuationTitle(node);
      root.appendChild(node);
    }
  });

  const html = pages.map((item, index) => {
    item.querySelector('.editor-page-label').textContent = `Page ${index + 1}`;
    return item.outerHTML;
  }).join('');
  host.remove();
  return html;
}

function scheduleAutosave(cv, designName, generatedId = '') {
  clearTimeout(autosaveTimer);
  const snapshot = clone(cv);
  const gen = markAdminEditPending(snapshot);
  autosaveTimer = setTimeout(async () => {
    try {
      const saved = await persistAdminSave(snapshot, { throwOnError: true, gen });
      if (!isAdminStudio() || gen === adminEditGeneration) activeCV = saved;
      if (!isAdminStudio()) saveProjectProgress(activeCV, designName, generatedId);
      renderProjectProgress();
      const selector = el('cvSelector');
      const option = selector ? [...selector.options].find((item) => item.value === activeCV.id) : null;
      if (option) option.textContent = activeCV.title || activeCV.basics?.name || activeCV.id;
      if (selector) selector.value = activeCV.id;
      const adminMessage = typeof isPrivatePersonalCv === 'function' && isPrivatePersonalCv(activeCV)
        ? `Saved personal CV "${activeCV.title}"`
        : `Published public example "${activeCV.title}"`;
      setStatus(isAdminStudio() ? adminMessage : `Autosaved "${activeCV.title}"`);
    } catch (error) {
      console.warn('Unable to autosave CV draft', error);
      const failMessage = typeof isPrivatePersonalCv === 'function' && isPrivatePersonalCv(snapshot)
        ? 'Personal CV save could not finish'
        : 'Public example publish could not finish';
      setStatus(isAdminStudio() ? failMessage : 'Autosave could not finish');
    }
  }, 700);
}

function persistStudioWorkingCopy(cv = activeCV) {
  if (!cv) return;
  try { workStorage().setItem(STORAGE_KEY, JSON.stringify(cv)); } catch (_) {}
  const generated = getActiveGeneratedDesign();
  scheduleAutosave(cv, generated?.name || tname(cv.template), generated?.id || '');
}

function renderPreviewPages(preview, cv, generatedDesign) {
  const isGenerated = Boolean(generatedDesign);
  const generatedClasses = isGenerated
    ? `generated-template design-${generatedDesign.id} layout-${generatedDesign.layout} style-${generatedDesign.style} accent-${generatedDesign.accent}`
    : '';
  const pageClass = isGenerated ? generatedClasses : `template-${cv.template || 'aurora'}`;
  const pageStyle = previewStyleAttribute(cv, generatedDesign);
  const styleClass = previewStyleClasses(cv, generatedDesign);
  const templateId = cv.template || 'aurora';
  const pages = isGenerated ? [] : renderCVPages(cv, templateId);
  preview.className = `editor-page-stack ${pageClass} ${styleClass}`;
  if (cv.layoutMode === 'freeform') {
    const freeformPages = renderCVPages(cv, isGenerated ? 'generated' : templateId);
    preview.innerHTML = freeformPages.map((pageHtml, index) => `
      <section class="paper editor-paper ${pageClass} ${styleClass}"${pageStyle} aria-label="CV page ${index + 1}">
        <div class="editor-page-label">Page ${index + 1}</div>
        ${pageHtml}
      </section>
    `).join('');
    markSelectedFreeformItem();
    window.syncStudioInspector?.();
    if (typeof renderItemManagerPanel === 'function' && document.getElementById('studioTabItems')?.classList.contains('active')) renderItemManagerPanel();
    return;
  }
  if (isGenerated || shouldUseColumnFlow(templateId, generatedDesign) || pages.length === 1) {
    preview.innerHTML = paginatePreviewPages(cv, templateId, generatedDesign);
    if (typeof renderItemManagerPanel === 'function' && document.getElementById('studioTabItems')?.classList.contains('active')) renderItemManagerPanel();
    return;
  }
  preview.innerHTML = pages.map((page, index) => `
    <section class="paper editor-paper ${pageClass} ${styleClass}"${pageStyle} aria-label="CV page ${index + 1}">
      <div class="editor-page-label">Page ${index + 1}</div>
      ${page}
    </section>
  `).join('');
  if (typeof renderItemManagerPanel === 'function' && document.getElementById('studioTabItems')?.classList.contains('active')) renderItemManagerPanel();
}

function focusEditorTarget(target, previewPart) {
  if (!target) return;
  const targetElement = el(target);
  const contentSlot = contentSlotForEditTarget(target) || targetElement?.closest('[data-content-form]')?.dataset.contentForm;
  if (contentSlot) showContentForm(contentSlot);
  const field = targetElement;
  const block = field || el(target.replace(/^#/, ''));
  const targetNode = block || document.querySelector(`[id="${target}"]`);
  if (!targetNode) return;

  setStudioTab('content');
  document.querySelectorAll('.editor-target-highlight, .cv-selected-part').forEach((node) => {
    node.classList.remove('editor-target-highlight', 'cv-selected-part');
  });

  const highlightNode = targetNode.closest('label, .editor-card, .editor-block') || targetNode;
  highlightNode.classList.add('editor-target-highlight');
  if (previewPart) previewPart.classList.add('cv-selected-part');

  highlightNode.scrollIntoView({ block: 'center', behavior: 'smooth' });
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(targetNode.tagName)) {
    targetNode.focus({ preventScroll: true });
  }

  clearTimeout(highlightTimer);
  highlightTimer = setTimeout(() => {
    highlightNode.classList.remove('editor-target-highlight');
    if (previewPart) previewPart.classList.remove('cv-selected-part');
  }, 2200);
}

function textInput(id, label, value = '', type = 'text', placeholder = '') {
  const placeholderAttr = placeholder ? ` placeholder="${escapeHtml(placeholder)}"` : '';
  return `<label>${label}<input id="${id}" type="${type}" value="${escapeHtml(value)}"${placeholderAttr}></label>`;
}

function numberInput(id, label, value = '', step = 1) {
  return `<label>${label}<input id="${id}" type="number" step="${step}" value="${escapeHtml(value)}"></label>`;
}

function textArea(id, label, value = '', rows = 4, placeholder = '') {
  const placeholderAttr = placeholder ? ` placeholder="${escapeHtml(placeholder)}"` : '';
  return `<label>${label}<textarea id="${id}" rows="${rows}"${placeholderAttr}>${escapeHtml(value)}</textarea></label>`;
}

function moveControls(collectionName, index, total) {
  return `
    <div class="move-controls" aria-label="Move ${escapeHtml(collectionLabel(collectionName))}">
      <button class="icon-btn" type="button" data-action="move-item" data-collection="${escapeHtml(collectionName)}" data-index="${index}" data-direction="-1" ${index <= 0 ? 'disabled' : ''} title="Move up" aria-label="Move up">^</button>
      <button class="icon-btn" type="button" data-action="move-item" data-collection="${escapeHtml(collectionName)}" data-index="${index}" data-direction="1" ${index >= total - 1 ? 'disabled' : ''} title="Move down" aria-label="Move down">v</button>
    </div>
  `;
}

function cardHeader(title, removeAction, index, collectionName = '', total = 1) {
  return `
    <div class="editor-card-head">
      <strong>${escapeHtml(title)}</strong>
      <div class="editor-card-tools">
        ${collectionName ? moveControls(collectionName, index, total) : ''}
        <button class="btn small danger" type="button" data-action="${removeAction}" data-index="${index}">Remove</button>
      </div>
    </div>
  `;
}

function editorSectionHeader(blockId, title, actionMarkup = '') {
  const contentId = `${blockId}Content`;
  return `
    <div class="editor-block-title">
      <h2><button class="editor-section-toggle" type="button" aria-controls="${contentId}" aria-expanded="false">${escapeHtml(title)}</button></h2>
      ${actionMarkup}
    </div>
    <div class="editor-block-content" id="${contentId}">
  `;
}

function editorSectionEnd() {
  return '</div>';
}

function isUploadedPhotoUrl(value) {
  const src = String(value || '').trim();
  return /^data:image\//i.test(src) || /^\/api\/photos\/[a-zA-Z0-9._-]+$/.test(src);
}

function renderBasics(cv) {
  const b = cv.basics || {};
  const uploadedPhoto = isUploadedPhotoUrl(b.image || '');
  return `
    <section class="editor-block content-editor-form" id="blockBasics" data-content-form="basics" hidden>
      ${contentFormBackButton()}
      ${editorSectionHeader('blockBasics', 'Personal details')}
      ${textInput('name', 'Name', b.name)}
      ${textInput('headline', 'Headline', b.headline, 'text', 'Example: Full Stack Developer | React | Spring Boot')}
      <div class="field-grid">
        ${textInput('email', 'Email', b.email, 'email')}
        ${textInput('phone', 'Phone', b.phone)}
      </div>
      ${textInput('address', 'Location', b.address)}
      ${textInput('photo', 'Photo URL', uploadedPhoto ? '' : (b.image || ''), 'url', 'Paste a profile photo URL')}
      <label class="photo-upload-control"><span>Upload a profile photo</span>
        <input id="photoUpload" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" aria-describedby="photoUploadHelp">
        <small id="photoUploadHelp">JPG, PNG or WebP · up to 4 MB. The image is resized for your CV.</small>
        <span class="photo-upload-preview"><img id="photoUploadPreview" src="${uploadedPhoto ? escapeHtml(b.image) : ''}" alt="Profile photo preview" ${uploadedPhoto ? '' : 'hidden'}><span id="photoUploadStatus" role="status">${uploadedPhoto ? 'Photo uploaded' : (b.image ? 'Photo URL added' : 'No photo selected')}</span><button class="btn small" type="button" data-action="remove-profile-photo" ${b.image ? '' : 'disabled'}>Remove photo</button></span>
      </label>
      ${textInput('imageAlt', 'Photo alt text', b.imageAlt || '')}
      ${textInput('github', 'GitHub', b.github, 'url')}
      ${textInput('linkedin', 'LinkedIn', b.linkedin, 'url')}
      ${textInput('portfolio', 'Portfolio', b.portfolio, 'url')}
      ${editorSectionEnd()}
    </section>
  `;
}

function renderProfile(cv) {
  return `
    <section class="editor-block content-editor-form" id="blockProfile" data-content-form="profile" hidden>
      ${contentFormBackButton()}
      ${editorSectionHeader('blockProfile', 'Profile')}
      ${textArea('profile', 'Professional profile', cv.profile, 8, 'Summarize your experience, strengths, and the work you want to do.')}
      ${editorSectionEnd()}
    </section>
  `;
}

async function persistCvPhotoChange() {
  const cv = collect();
  activeCV = cv;
  const generatedDesign = getActiveGeneratedDesign();
  const designName = generatedDesign ? generatedDesign.name : tname(cv.template);
  if (isAdminStudio()) {
    const gen = markAdminEditPending(cv);
    try {
      const saved = await persistAdminSave(clone(cv), { gen });
      if (saved && activeCV?.id === saved.id && !workStorage().getItem(ADMIN_PENDING_SAVE_KEY)) activeCV = saved;
    } catch (error) {
      setStatus(error?.message || 'Unable to save CV photo right now');
    }
    return;
  }
  if (typeof isAuthenticated === 'function' && isAuthenticated()) {
    saveProjectProgress(cv, designName, generatedDesign?.id || '', true);
  }
}

async function handleProfilePhotoUpload(input) {
  const file = input.files?.[0];
  const status = el('photoUploadStatus');
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size > 4 * 1024 * 1024) {
    if (status) status.textContent = 'Choose a JPG, PNG or WebP image under 4 MB.';
    input.value = '';
    return;
  }
  if (status) status.textContent = 'Preparing photo…';
  try {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    try {
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = objectUrl;
      });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
    const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.82));
    const photoBlob = blob || await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!photoBlob || photoBlob.size > 1_050_000) throw new Error('This image is too large after resizing. Try a smaller photo.');
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(photoBlob);
    });
    let nextImageUrl = dataUrl;
    const authenticated = typeof isAuthenticated === 'function' && isAuthenticated() && typeof apiJson === 'function';
    if (authenticated) {
      if (status) status.textContent = 'Saving photo to your account…';
      const currentProjectId = typeof getCurrentProjectId === 'function' ? getCurrentProjectId() : '';
      const uploaded = await apiJson('/api/me/photo', {
        method: 'POST',
        body: {
          dataUrl,
          cvId: activeCV?.id || '',
          projectId: currentProjectId || ''
        }
      });
      if (uploaded?.url) nextImageUrl = uploaded.url;
    }
    activeCV = collect();
    activeCV.basics.image = nextImageUrl;
    const photoUrl = el('photo');
    if (photoUrl) {
      photoUrl.value = '';
      photoUrl.dataset.photoCleared = 'false';
    }
    const preview = el('photoUploadPreview');
    if (preview) { preview.src = nextImageUrl; preview.hidden = false; }
    const removeButton = document.querySelector('[data-action="remove-profile-photo"]');
    if (removeButton) removeButton.disabled = false;
    if (status) status.textContent = authenticated ? 'Photo saved to your account and CV.' : 'Photo added to this CV.';
    input.value = '';
    refreshPreview();
    setTimeout(() => {
      if (typeof autoFitFreeformItemContent === 'function' && activeCV?.layout?.items?.basics) {
        autoFitFreeformItemContent('basics', { preserveWidth: true, shiftFlow: true, autosave: false });
      }
      persistCvPhotoChange();
    }, 0);
  } catch (error) {
    if (status) status.textContent = error.message || 'Could not use that image.';
    input.value = '';
  }
}

function removeProfilePhoto() {
  const previousImageUrl = activeCV?.basics?.image || '';
  activeCV = collect();
  activeCV.basics.image = '';
  const photoUrl = el('photo');
  if (photoUrl) {
    photoUrl.value = '';
    photoUrl.dataset.photoCleared = 'true';
  }
  const preview = el('photoUploadPreview');
  if (preview) { preview.removeAttribute('src'); preview.hidden = true; }
  const status = el('photoUploadStatus');
  if (status) status.textContent = 'No photo selected';
  const removeButton = document.querySelector('[data-action="remove-profile-photo"]');
  if (removeButton) removeButton.disabled = true;
  refreshPreview();
  persistCvPhotoChange().then(() => {
    if (typeof isAuthenticated === 'function' && isAuthenticated() && typeof apiJson === 'function' && /^\/api\/photos\//i.test(previousImageUrl)) {
      apiJson('/api/me/photo', { method: 'DELETE', body: { url: previousImageUrl } }).catch(() => {});
    }
  }).catch(() => {});
}

const COLLECTION_PICKER_EXAMPLES = {
  skills: [
    ['Skill group', 'Category title, then a concise comma-separated set of tools.'],
    ['Core strengths', 'Group related skills by area, such as Product, Data or Engineering.']
  ],
  experience: [
    ['Role with highlights', 'Role, company, dates, a short summary and result-focused bullets.'],
    ['Internship', 'Position, organization, location and a few practical contributions.'],
    ['Volunteer work', 'Organization, role and outcomes that support your application.']
  ],
  projects: [
    ['Project with stack', 'Project name, year, short description, technologies and a link.'],
    ['Research or coursework', 'A concise description of the problem, approach and result.']
  ],
  education: [
    ['Degree', 'Institution, degree, field of study, location and dates.'],
    ['Training', 'Course or training provider, subject and completion date.']
  ],
  certifications: [
    ['Certificate', 'Certification or credential name (e.g. AWS Cloud Practitioner).'],
    ['Course', 'Course or training name (e.g. Machine Learning with Python).']
  ],
  languages: [
    ['Language level', 'Language name and a clear level such as Native, B2 or Fluent.']
  ]
};

function openCollectionItemPicker(collection) {
  const dialog = el('collectionItemPickerDialog');
  const choices = el('collectionItemPickerChoices');
  if (!dialog || !choices) return mutateCollection(collection, 'add');
  const names = { skills: 'skill groups', experience: 'experience items', projects: 'projects', education: 'education entries', certifications: 'certifications', languages: 'languages' };
  const label = names[collection] || 'CV items';
  el('collectionItemPickerTitle').textContent = `Add ${label}`;
  const starters = COLLECTION_PICKER_EXAMPLES[collection] || [['Custom item', 'Add this item, then enter the details that fit your CV.']];
  choices.innerHTML = starters.map(([title, description], index) => `
    <button class="studio-picker-example" type="button" data-add-cv-item="${escapeHtml(collection)}" data-example-index="${index}">
      <span class="studio-picker-example-visual" aria-hidden="true">${collection === 'education' ? '▤' : collection === 'certifications' ? '✓' : collection === 'experience' ? '↗' : collection === 'projects' ? '◇' : collection === 'languages' ? '文' : '✦'}</span>
      <span class="studio-picker-example-copy"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(description)}</small></span>
    </button>
  `).join('');
  if (!dialog.open) dialog.showModal();
}

function renderSkills(cv) {
  const groups = cv.skills || [];
  return `
    <section class="editor-block content-editor-form" id="blockSkills" data-content-form="skills" hidden>
      ${contentFormBackButton()}
      ${editorSectionHeader('blockSkills', 'Skills', '<button class="btn small" type="button" data-action="add-skill">Add group</button>')}
      ${groups.map((group, index) => `
        <article class="editor-card skill-card" draggable="true" data-reorder-collection="skills" data-reorder-index="${index}" data-index="${index}">
          ${cardHeader(group.category || `Skill group ${index + 1}`, 'remove-skill', index, 'skills', groups.length)}
          ${textInput(`skillCategory${index}`, 'Category', group.category || '')}
          ${textArea(`skillItems${index}`, 'Items, separated by commas', (group.items || []).join(', '), 3, 'Example: React, Spring Boot, MySQL, REST APIs')}
        </article>
      `).join('')}
      ${editorSectionEnd()}
    </section>
  `;
}

function renderExperience(cv) {
  return `
    <section class="editor-block content-editor-form" id="blockExperience" data-content-form="experience" hidden>
      ${contentFormBackButton()}
      ${editorSectionHeader('blockExperience', 'Experience', '<button class="btn small" type="button" data-action="add-experience">Add experience</button>')}
      ${(cv.experience || []).map((item, index) => `
        <article class="editor-card experience-card" draggable="true" data-reorder-collection="experience" data-reorder-index="${index}" data-index="${index}">
          ${cardHeader(item.role || `Experience ${index + 1}`, 'remove-experience', index, 'experience', (cv.experience || []).length)}
          ${textInput(`expRole${index}`, 'Role', item.role)}
          ${textInput(`expCompany${index}`, 'Company', item.company)}
          ${textInput(`expLocation${index}`, 'Location', item.location)}
          <div class="field-grid">
            ${textInput(`expStart${index}`, 'Start', item.start)}
            ${textInput(`expEnd${index}`, 'End', item.end)}
          </div>
          ${textArea(`expSummary${index}`, 'Summary', item.summary, 3, 'Example: Built and maintained internal dashboards, API endpoints, and reusable UI components.')}
          ${textArea(`expBullets${index}`, 'Bullets, one per line', (item.bullets || []).join('\n'), 5, 'Example: Improved load time by 30%\nAutomated weekly reporting\nDelivered feature with a 4-person team')}
        </article>
      `).join('')}
      ${editorSectionEnd()}
    </section>
  `;
}

function renderProjects(cv) {
  return `
    <section class="editor-block content-editor-form" id="blockProjects" data-content-form="projects" hidden>
      ${contentFormBackButton()}
      ${editorSectionHeader('blockProjects', 'Projects', '<button class="btn small" type="button" data-action="add-project">Add project</button>')}
      ${(cv.projects || []).map((item, index) => `
        <article class="editor-card project-card" draggable="true" data-reorder-collection="projects" data-reorder-index="${index}" data-index="${index}">
          ${cardHeader(item.title || `Project ${index + 1}`, 'remove-project', index, 'projects', (cv.projects || []).length)}
          ${textInput(`projectTitle${index}`, 'Title', item.title)}
          ${textInput(`projectYear${index}`, 'Year', item.year)}
          ${textArea(`projectDescription${index}`, 'Description', item.description, 3, 'Example: Web app for student services with authentication, announcements, and profile management.')}
          ${textArea(`projectStack${index}`, 'Stack, separated by commas', (item.stack || []).join(', '), 3, 'Example: React, Node.js, PostgreSQL')}
          ${textInput(`projectLink${index}`, 'Link', item.link || item.url || '', 'url')}
        </article>
      `).join('')}
      ${editorSectionEnd()}
    </section>
  `;
}

function renderEducation(cv) {
  return `
    <section class="editor-block content-editor-form" id="blockEducation" data-content-form="education" hidden>
      ${contentFormBackButton()}
      ${editorSectionHeader('blockEducation', 'Education', '<button class="btn small" type="button" data-action="add-education">Add education</button>')}
      ${(cv.education || []).map((item, index) => `
        <article class="editor-card education-card" draggable="true" data-reorder-collection="education" data-reorder-index="${index}" data-index="${index}">
          ${cardHeader(item.institution || `Education ${index + 1}`, 'remove-education', index, 'education', (cv.education || []).length)}
          ${textInput(`educationInstitution${index}`, 'Institution', item.institution)}
          ${textInput(`educationDegree${index}`, 'Degree', item.degree)}
          ${textInput(`educationField${index}`, 'Field', item.field)}
          ${textInput(`educationLocation${index}`, 'Location', item.location)}
          ${textInput(`educationDate${index}`, 'Date', item.date)}
        </article>
      `).join('')}
      ${editorSectionEnd()}
    </section>
  `;
}

function renderExtras(cv) {
  return `
    <section class="editor-block content-editor-form" id="blockExtras" data-content-form="certifications" hidden>
      ${contentFormBackButton()}
      ${editorSectionHeader('blockExtras', 'Certifications', '<button class="btn small" type="button" data-action="add-certification">Add certification</button>')}
      ${(cv.certifications || []).map((item, index) => `
        <article class="editor-card certification-card" draggable="true" data-reorder-collection="certifications" data-reorder-index="${index}" data-index="${index}">
          ${cardHeader(item.title || `Certification ${index + 1}`, 'remove-certification', index, 'certifications', (cv.certifications || []).length)}
          ${textInput(`certificationTitle${index}`, 'Title', item.title)}
        </article>
      `).join('')}
      ${editorSectionEnd()}
    </section>
    <section class="editor-block content-editor-form" id="blockLanguages" data-content-form="languages" hidden>
      ${contentFormBackButton()}
      ${editorSectionHeader('blockLanguages', 'Languages', '<button class="btn small" type="button" data-action="add-language">Add language</button>')}
      ${(cv.languages || []).map((item, index) => `
        <article class="editor-card language-card" draggable="true" data-reorder-collection="languages" data-reorder-index="${index}" data-index="${index}">
          ${cardHeader(item.name || `Language ${index + 1}`, 'remove-language', index, 'languages', (cv.languages || []).length)}
          ${textInput(`languageName${index}`, 'Language', item.name)}
          ${textInput(`languageLevel${index}`, 'Level', item.level)}
        </article>
      `).join('')}
      ${editorSectionEnd()}
    </section>
    ${renderSidebarLists(cv)}
  `;
}

function renderSidebarLists(cv) {
  return `
    <section class="editor-block content-editor-form" id="blockInterests" data-content-form="interests" hidden>
      ${contentFormBackButton()}
      ${editorSectionHeader('blockInterests', 'Interests')}
      ${textArea('interests', 'Interests, one per line', (cv.interests || []).join('\n'), 4)}
      ${editorSectionEnd()}
    </section>
    <section class="editor-block content-editor-form" id="blockVolunteering" data-content-form="volunteering" hidden>
      ${contentFormBackButton()}
      ${editorSectionHeader('blockVolunteering', 'Volunteering')}
      ${textArea('volunteering', 'Volunteering, one per line', (cv.volunteering || []).join('\n'), 4)}
      ${editorSectionEnd()}
    </section>
    <section class="editor-block content-editor-form" id="blockLinks" data-content-form="links" hidden>
      ${contentFormBackButton()}
      ${editorSectionHeader('blockLinks', 'Additional links')}
      ${textArea('links', 'Links, one per line', (cv.links || []).join('\n'), 4)}
      ${editorSectionEnd()}
    </section>
  `;
}

function getFreeformLayout(cv = activeCV || {}) {
  return normalizeFreeformLayout(cv.layout);
}

function freeformDesignSignature(cv = activeCV || {}, generatedDesign = getActiveGeneratedDesign()) {
  const designKey = generatedDesign?.id ? `generated:${generatedDesign.id}` : `template:${cv.template || 'aurora'}`;
  return `${designKey}:${getCurrentStyleSettings().variant || 'default'}`;
}

function freeformNumberClose(a, b) {
  return Math.abs(Number(a) - Number(b)) < 0.05;
}

function isDefaultFreeformLayout(layout = {}) {
  const current = normalizeFreeformLayout(layout);
  const defaults = normalizeFreeformLayout(DEFAULT_FREEFORM_LAYOUT);
  const currentKeys = Object.keys(current.items).sort().join('|');
  const defaultKeys = Object.keys(defaults.items).sort().join('|');
  if (currentKeys !== defaultKeys || current.pageCount !== defaults.pageCount) return false;
  return Object.keys(defaults.items).every((key) => {
    const item = current.items[key];
    const fallback = defaults.items[key];
    return freeformNumberClose(item.x, fallback.x)
      && freeformNumberClose(item.y, fallback.y)
      && freeformNumberClose(item.width, fallback.width)
      && freeformNumberClose(item.height, fallback.height)
      && freeformNumberClose(item.fontSize, fallback.fontSize)
      && item.locked === fallback.locked;
  });
}

function rectToMm(rect, pageRect) {
  const pxPerMmX = pageRect.width / 210;
  const pxPerMmY = pageRect.height / 297;
  return {
    x: (rect.left - pageRect.left) / pxPerMmX,
    y: (rect.top - pageRect.top) / pxPerMmY,
    width: rect.width / pxPerMmX,
    height: rect.height / pxPerMmY
  };
}

function slugFreeformKey(value = 'item') {
  return String(value || 'item')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 36) || 'item';
}

function uniqueFreeformKey(items, base = 'item') {
  const root = slugFreeformKey(base);
  if (!items[root]) return root;
  let index = 2;
  while (items[`${root}-${index}`]) index += 1;
  return `${root}-${index}`;
}

function freeformNodeKind(node) {
  if (node.matches('.cv-header')) return 'basics';
  if (node.matches('.cv-profile')) return 'profile';
  if (node.matches('.cv-skills')) return 'skills';
  if (node.matches('.cv-experience')) return 'experience';
  if (node.matches('.cv-projects')) return 'projects';
  if (node.matches('.cv-education')) return 'education';
  if (node.matches('.cv-extras, .cv-certifications, .cv-languages, .cv-interests, .cv-volunteering, .cv-links')) return 'extras';
  if (node.matches('.two-cols')) return 'extras';
  if (node.matches('.cv-layout')) return 'layout';
  return node.dataset.editTarget || node.className || node.tagName.toLowerCase();
}

function freeformNodeLabel(node, fallback = 'Item') {
  const heading = node.querySelector('h2, h3, h1');
  const text = heading?.textContent || node.dataset.editTarget || fallback;
  return text.trim().replace(/\s+/g, ' ').slice(0, 48) || fallback;
}

function freeformNodeTarget(node) {
  return node.dataset.editTarget || node.querySelector('[data-edit-target]')?.dataset.editTarget || '';
}

const FREEFORM_SOURCE_SELECTOR = '.cv-header, .cv-section, .cv-extras, .cv-certifications, .cv-languages, .cv-interests, .cv-volunteering, .cv-links';

function isLayoutCandidate(node) {
  return node.matches(FREEFORM_SOURCE_SELECTOR);
}

function freeformSourceNodesForPage(page) {
  const all = [...page.querySelectorAll(FREEFORM_SOURCE_SELECTOR)]
    .filter((node) => !node.closest('.editor-pagination-measure, .cv-freeform-layout'));
  const visible = all.filter((node) => {
    const rect = node.getBoundingClientRect();
    return rect.width > 2 && rect.height > 2;
  });
  const sectionLevel = visible.filter((node) => {
    const parentCandidate = node.parentElement?.closest(FREEFORM_SOURCE_SELECTOR);
    return !parentCandidate || !isLayoutCandidate(parentCandidate);
  });
  if (sectionLevel.length) return sectionLevel;
  const cv = page.querySelector('.cv');
  return cv ? [...cv.children].filter((node) => {
    const rect = node.getBoundingClientRect();
    return rect.width > 2 && rect.height > 2;
  }) : [];
}

function deriveFreeformLayoutFromCurrentPreview(cv = activeCV || {}) {
  const pages = [...document.querySelectorAll('#livePreview .paper.editor-paper')];
  if (!pages.length) return null;
  const base = normalizeFreeformLayout({ ...(cv.layout || DEFAULT_FREEFORM_LAYOUT), items: {} });
  const items = {};
  pages.forEach((page, pageIndex) => {
    const pageRect = page.getBoundingClientRect();
    if (!pageRect.width || !pageRect.height) return;
    freeformSourceNodesForPage(page).forEach((node, nodeIndex) => {
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const measured = rectToMm(rect, pageRect);
      const kind = freeformNodeKind(node);
      const fallbackKey = kind === 'basics' ? 'basics' : `${kind}-${pageIndex + 1}-${nodeIndex + 1}`;
      const key = uniqueFreeformKey(items, fallbackKey);
      const fontSize = parseFloat(getComputedStyle(node).fontSize) || 9;
      items[key] = clampFreeformItem({
        ...measured,
        page: pageIndex + 1,
        fontSize,
        label: freeformNodeLabel(node, key),
        kind,
        target: freeformNodeTarget(node),
        html: node.outerHTML,
        locked: false
      }, base);
    });
  });
  if (!Object.keys(items).length) return null;
  return normalizeFreeformLayout({
    ...base,
    pageCount: Math.max(1, pages.length),
    items
  });
}

function shouldSeedFreeformFromDesign(cv = activeCV || {}) {
  if (cv.freeformLayoutDirty) return false;
  const signature = freeformDesignSignature(cv);
  return cv.freeformLayoutInitializedFor !== signature || isDefaultFreeformLayout(cv.layout);
}

function selectedFreeformItem(cv = activeCV || {}) {
  const layout = getFreeformLayout(cv);
  if (!layout.items[activeFreeformItem]) activeFreeformItem = firstFreeformItemKey(layout);
  return layout.items[activeFreeformItem] || layout.items[firstFreeformItemKey(layout)];
}

function freeformItemEntries(layout = getFreeformLayout()) {
  return Object.entries(layout.items || {});
}

function firstFreeformItemKey(layout = getFreeformLayout()) {
  return freeformItemEntries(layout)[0]?.[0] || 'basics';
}

function freeformItemLabel(key, item = {}) {
  const fromMap = FREEFORM_ITEM_LABELS[key];
  const fromItem = item.title || item.label || item.kind;
  const fallback = key.replace(/[-_]+/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
  const catalog = freeformItemCatalogIdentity(key, item);
  if ((fromMap === 'Extras' || /^extras?$/i.test(String(fromItem || ''))) && item.html) {
    const heading = item.html.match(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i)?.[1]
      ?.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/\s+/g, ' ').trim();
    if (heading) return heading;
    if (catalog.typeId !== 'extras') return catalog.typeName;
  }
  if (fromMap === 'Extras' && catalog.typeId !== 'extras') return catalog.typeName;
  return fromMap || fromItem || fallback;
}

function freeformItemCatalogIdentity(key, item = {}) {
  const typeId = inferFreeformCatalogTypeId(key, item);
  const group = ITEM_DESIGN_GROUPS.find((entry) => entry.id === typeId);
  const typeName = group?.name || FREEFORM_CATALOG_TYPE_LABELS[typeId] || 'CV section';
  const designId = item.catalogDesignId || 'original';
  const design = group?.designs.find((entry) => entry.id === designId);
  const designName = design?.name || 'Original CV design';
  const description = design?.description || `This ${typeName.toLocaleLowerCase()} section follows the original CV design.`;
  return { typeId, typeName, designId, designName, description, detail: `${typeName} · ${designName}. ${description}` };
}

function renderItemIdentitySummary(key, item = {}) {
  const identity = freeformItemCatalogIdentity(key, item);
  const group = ITEM_DESIGN_GROUPS.find((entry) => entry.id === identity.typeId);
  const designOptions = group?.designs.map((design) => `<option value="${escapeHtml(design.id)}" ${design.id === identity.designId ? 'selected' : ''}>${escapeHtml(design.name)}</option>`).join('');
  const designControl = designOptions
    ? `<label class="catalog-design-control">Design<select data-catalog-design-select data-freeform-key="${escapeHtml(key)}" data-catalog-type="${escapeHtml(identity.typeId)}">${designOptions}</select></label>`
    : `<span>Design <strong>${escapeHtml(identity.designName)}</strong></span>`;
  return `<div class="catalog-item-summary" title="${escapeHtml(identity.detail)}"><span>Type <strong>${escapeHtml(identity.typeName)}</strong></span>${designControl}<p>${escapeHtml(identity.description)}</p></div>`;
}

function structuredFields(item = {}) {
  return Array.isArray(item.fields)
    ? item.fields.map((field, index) => {
      const content = String(field?.content ?? field?.text ?? '');
      const itemId = String(item.itemId || item.id || 'item');
      return {
        ...field,
        id: field?.id || `${itemId}-f${index + 1}`,
        subtitle: field?.subtitle || '',
        content,
        text: content
      };
    })
    : [];
}

function structuredDefaults(type = {}) {
  return {
    structured: true,
    title: type.title || type.label || 'Item name',
    fields: clone(type.fields || [{ subtitle: 'Block title', text: 'Text' }]),
    html: ''
  };
}

function compactStructuredText(value = '') {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function structuredSourceElement(item = {}, key = activeFreeformItem) {
  const liveNode = selectedFreeformNode(key)?.querySelector('.freeform-item-content');
  if (liveNode) return liveNode;
  if (!item.html) return null;
  const wrapper = document.createElement('div');
  wrapper.innerHTML = typeof sanitizeCvMarkup === 'function' ? sanitizeCvMarkup(item.html) : '';
  return wrapper;
}

function structuredTitleFromSource(source, item = {}, key = activeFreeformItem) {
  const title = compactStructuredText(source?.querySelector?.('h1, h2, h3')?.textContent || '');
  return title || item.title || item.label || freeformItemLabel(key, item) || 'Item name';
}

function structuredComputedSizeSnapshot(source) {
  const sizeOf = (selector) => {
    const node = source?.querySelector?.(selector);
    const size = node ? parseFloat(getComputedStyle(node).fontSize) : 0;
    return Number.isFinite(size) && size > 0 ? size : '';
  };
  return {
    titleFontSize: sizeOf('h1, h2, .layout-added-heading, .cv-name, .legacy-name'),
    subtitleFontSize: sizeOf('h3, h4, h5, h6, dt, strong, b, .item-title, .job-title, .role-title'),
    textFontSize: sizeOf('p, li, dd, small, a, .tag, .skill-chip, .contact-line, .meta')
  };
}

function structuredContentRoot(source) {
  if (!source) return null;
  const cloneNode = source.cloneNode(true);
  if (typeof sanitizeCvMarkup === 'function') cloneNode.innerHTML = sanitizeCvMarkup(cloneNode.innerHTML);
  cloneNode.querySelectorAll?.('.freeform-drag-handle, .freeform-resize-handle, .smart-guide-layer, .structured-item-action').forEach((node) => node.remove());
  let root = cloneNode.matches?.('.freeform-item-content') ? cloneNode : cloneNode.querySelector?.('.freeform-item-content') || cloneNode;
  if (root.children?.length === 1 && root.firstElementChild?.matches?.('section, article, div')) root = root.firstElementChild;
  const firstHeading = root.querySelector?.('h1, h2');
  if (firstHeading) firstHeading.remove();
  return root;
}

function isSidebarFreeformItem(item = {}, key = '') {
  const liveNode = key ? document.querySelector(`#livePreview [data-freeform-item="${CSS.escape(key)}"]`) : null;
  if (liveNode?.closest('.cv-sidebar') || liveNode?.querySelector('.cv-skills, .cv-languages, .cv-interests, .cv-volunteering, .cv-certifications, .cv-links')) {
    return true;
  }
  const target = String(item.target || '').toLowerCase();
  const kind = String(item.kind || '').toLowerCase();
  const keyLower = String(key || '').toLowerCase();
  const title = String(item.title || item.label || '').toLowerCase();
  if (['blockskills', 'blockextras', 'blocklanguages', 'interests', 'volunteering', 'links'].includes(target)) return true;
  if (['skills', 'extras'].includes(kind) || /^(skills|extras)\b/.test(keyLower)) return true;
  if (/langue|language|intérêt|interet|interest|associat|volunt|certif|site|web|link|lien|compétence|competence|skill/.test(title)) return true;
  return Number(item.x) <= 40 && Number(item.width) > 0 && Number(item.width) <= 78;
}

function isPlainTextStructuredItem(item = {}, key = '') {
  if (isSidebarFreeformItem(item, key)) return true;
  const fields = Array.isArray(item.fields) ? item.fields : [];
  const target = String(item.target || '').toLowerCase();
  if (['profile', 'blockprofile'].includes(target)) return true;
  return fields.length > 0 && fields.every((field) => !hasContent(field?.subtitle));
}

function newStructuredFieldDefaults(item = {}, key = '') {
  if (key === 'basics') return { subtitle: '', text: '' };
  if (isPlainTextStructuredItem(item, key)) {
    const existingFields = Array.isArray(item.fields) ? item.fields : [];
    const hasBullets = existingFields.some((field) => /^\s*[•\-*]/.test(String(field?.text || '')));
    const prefix = isSidebarFreeformItem(item, key) || hasBullets ? '• ' : '';
    return { subtitle: '', text: `${prefix}Text` };
  }
  return { subtitle: 'Block title', text: 'Text' };
}

function structuredFieldFromNode(node) {
  const cloneNode = node.cloneNode(true);
  if (typeof sanitizeCvMarkup === 'function') cloneNode.innerHTML = sanitizeCvMarkup(cloneNode.innerHTML);
  const heading = cloneNode.querySelector('h1, h2, h3, h4');
  const subtitle = compactStructuredText(heading?.textContent || '');
  if (heading) heading.remove();
  cloneNode.querySelectorAll('button, .structured-item-action, .freeform-drag-handle, .freeform-resize-handle').forEach((control) => control.remove());
  const plainMarkup = cloneNode.innerHTML
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<(?:p|div|section|article|header|footer|blockquote|ul|ol|h[1-6]|tr|dt|dd)\b[^>]*>/gi, '\n')
    .replace(/<\/(?:p|div|section|article|header|footer|blockquote|ul|ol|h[1-6]|tr|dt|dd|li)>/gi, '\n')
    .replace(/<[^>]*>/g, ' ');
  const decoder = document.createElement('textarea');
  decoder.innerHTML = plainMarkup;
  let text = String(decoder.value || '').split(/\r?\n/).map((line) => line.replace(/[\t ]+/g, ' ').trim()).filter(Boolean).join('\n');
  if (node?.tagName === 'LI' && !subtitle && text && !/^[•\-*]/.test(text)) {
    text = `• ${text}`;
  }
  return subtitle || text ? { subtitle, content: text, text } : null;
}

function structuredFieldsFromSource(source, item = {}) {
  const root = structuredContentRoot(source);
  if (!root) return structuredFields(item);
  let blocks = [...root.querySelectorAll(':scope > article, :scope > .item, :scope > .skill-group, :scope > .legacy-skill-group, :scope > li')];
  if (!blocks.length) {
    blocks = [...root.querySelectorAll('article, .item, .skill-group, .legacy-skill-group')]
      .filter((node) => !node.parentElement?.closest('article, .item, .skill-group, .legacy-skill-group'));
  }
  if (!blocks.length) {
    const listItems = [...root.querySelectorAll(':scope > ul > li, :scope > ol > li')];
    if (listItems.length && !root.querySelector('h1, h2, h3, h4, h5, h6')) blocks = listItems;
  }
  if (!blocks.length) blocks = [...root.children].filter((node) => compactStructuredText(node.textContent || ''));
  const fields = blocks.map(structuredFieldFromNode).filter(Boolean);
  if (fields.length) return fields;
  const text = compactStructuredText(root.textContent || '');
  return text ? [{ subtitle: '', text }] : structuredFields(item);
}

function ensureStructuredLayoutItem(layout, key = activeFreeformItem) {
  const item = layout.items?.[key];
  if (!item) return null;
  if (item.structured) {
    item.fields = structuredFields(item);
    item.html = '';
    layout.items[key] = item;
    return item;
  }
  if (key === 'basics') {
    const converted = clampFreeformItem({
      ...item,
      structured: true,
      preserveTemplate: true,
      title: item.title || item.label || 'Basics',
      label: item.label || 'Basics',
      sourceFieldCount: 0,
      fields: [],
      html: '',
      custom: Boolean(item.custom),
      converted: true
    }, layout);
    layout.items[key] = converted;
    return converted;
  }
  const source = structuredSourceElement(item, key);
  const fields = structuredFieldsFromSource(source, item);
  const title = structuredTitleFromSource(source, item, key);
  const sizeSnapshot = structuredComputedSizeSnapshot(source);
  const fallbackField = newStructuredFieldDefaults({ ...item, title, label: title, fields }, key);
  const converted = clampFreeformItem({
    ...item,
    structured: true,
    preserveTemplate: true,
    title,
    label: title,
    titleFontSize: item.titleFontSize || sizeSnapshot.titleFontSize,
    subtitleFontSize: item.subtitleFontSize || sizeSnapshot.subtitleFontSize || sizeSnapshot.textFontSize,
    textFontSize: item.textFontSize || sizeSnapshot.textFontSize,
    fields: fields.length ? fields : [fallbackField],
    html: '',
    custom: Boolean(item.custom),
    converted: true
  }, layout);
  layout.items[key] = converted;
  return converted;
}

function renderStructuredItemControls(item = {}, key = activeFreeformItem) {
  const identitySummary = renderItemIdentitySummary(key, item);
  if (!item.structured) {
    return `
      <div class="structured-item-editor muted-structured-editor">
        ${identitySummary}
        <p>${key === 'basics' ? 'Add an optional header detail while keeping the current CV design.' : 'This item comes from the current design. Convert only this item into editable blocks to add or remove inner blocks without changing the other items.'}</p>
        <button class="btn small" type="button" data-action="${key === 'basics' ? 'add-structured-field' : 'make-structured-item'}">${key === 'basics' ? 'Add a detail' : 'Edit this item’s content'}</button>
      </div>
    `;
  }
  const fields = structuredFields(item);
  const plainTextMode = isPlainTextStructuredItem(item, key);
  return `
    <div class="structured-item-editor" id="structuredItemEditor">
      ${identitySummary}
      ${key === 'basics' ? '' : `<label>Item name
        <input id="structuredItemTitle" type="text" data-structured-size-role="title" value="${escapeHtml(item.title || item.label || 'Item name')}">
      </label>`}
      <p class="structured-item-note">${key === 'basics' ? 'Your existing name, photo, and contact details keep their template styling. Added details appear in the header.' : 'These blocks belong only to the selected item. Removing a block also removes its content.'}</p>
      <div class="structured-fields-head">
        <strong>${key === 'basics' ? 'Additional details' : 'Content blocks'}</strong>
        <button class="btn small" type="button" data-action="add-structured-field">${key === 'basics' ? '+ Add detail' : '+ Add block'}</button>
      </div>
      <div class="structured-field-list">
        ${fields.map((field, index) => `
          <article class="structured-field-row" data-structured-row="${index}">
            <div class="editor-block-title compact-title-row">
              <h3>Bloc ${index + 1}</h3>
              <button class="btn tiny danger" type="button" data-action="remove-structured-field" data-index="${index}" title="Remove this block and its content">Remove</button>
            </div>
            ${(!plainTextMode || hasContent(field.subtitle)) ? `<label>${key === 'basics' ? 'Label' : 'Block title'}
              <input class="structured-subtitle" type="text" data-structured-size-role="subtitle" value="${escapeHtml(field.subtitle || '')}" placeholder="${key === 'basics' ? 'Optional label' : 'Block title'}">
            </label>` : ''}
            <label>Content
            <textarea class="structured-text" rows="3" data-structured-size-role="text" placeholder="${key === 'basics' ? 'Additional contact detail' : 'Block text'}">${escapeHtml(field.content ?? field.text ?? '')}</textarea>
            </label>
          </article>
        `).join('') || '<p class="structured-empty-state">No blocks in this item yet. Add one to get started.</p>'}
      </div>
    </div>
  `;
}

function renderLayoutControls(cv) {
  const layout = getFreeformLayout(cv);
  const isFreeform = cv.layoutMode === 'freeform';
  const selected = selectedFreeformItem(cv);
  const selectedPage = Math.max(1, Math.min(Number(layout.pageCount) || 1, Number(activeFreeformPage) || selected?.page || 1));
  activeFreeformPage = selectedPage;
  const itemEntries = freeformItemEntries(layout);
  const options = itemEntries.map(([key, item]) => (
    `<option value="${escapeHtml(key)}" ${key === activeFreeformItem ? 'selected' : ''}>P${Number(item.page) || 1} - ${escapeHtml(freeformItemLabel(key, item))}</option>`
  )).join('');
  const pageOptions = Array.from({ length: Math.max(1, Number(layout.pageCount) || 1) }, (_, index) => {
    const pageNo = index + 1;
    return `<option value="${pageNo}" ${pageNo === activeFreeformPage ? 'selected' : ''}>Page ${pageNo}</option>`;
  }).join('');
  const libraryOptions = LAYOUT_ITEM_LIBRARY.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.typeName)} · ${escapeHtml(item.name)}</option>`).join('');
  const itemRows = itemEntries.map(([key, item]) => `
    <tr class="${key === activeFreeformItem ? 'active' : ''}">
      <td>${Number(item.page) || 1}</td>
      <td>${escapeHtml(freeformItemLabel(key, item))}<small class="catalog-table-meta">${escapeHtml(freeformItemCatalogIdentity(key, item).typeName)} · ${escapeHtml(freeformItemCatalogIdentity(key, item).designName)}</small></td>
      <td>${Math.round(Number(item.width) || 0)} x ${Math.round(Number(item.height) || 0)}</td>
      <td>
        <button class="btn tiny" type="button" data-freeform-select="${escapeHtml(key)}">Select</button>
        <button class="btn tiny danger" type="button" data-action="remove-layout-item" data-freeform-key="${escapeHtml(key)}">Remove</button>
      </td>
    </tr>
  `).join('');
  return `
    <section class="editor-block freeform-controls" id="blockLayout">
      <div class="editor-block-title">
        <h2>Layout controls</h2>
      </div>
      <p class="panel-note">Each CV block has a section type and a design. Choose the type and design when adding it; hover an existing block for its details.</p>
      <div class="freeform-fieldset" ${isFreeform ? '' : 'hidden'}>
        <label>Item
          <select id="freeformSection">${options}</select>
        </label>
        <div class="editor-actions-row">
          <label class="compact-label">Page
            <select id="freeformPage">${pageOptions}</select>
          </label>
          <button class="btn small" type="button" data-action="add-layout-page">Add page</button>
          <button class="btn small danger" type="button" data-action="remove-layout-page">Remove page</button>
        </div>
        <div class="field-grid freeform-grid">
          ${numberInput('freeformX', 'X mm', selected.x, 0.5)}
          ${numberInput('freeformY', 'Y mm', selected.y, 0.5)}
          ${numberInput('freeformWidth', 'Width mm', selected.width, 0.5)}
          ${numberInput('freeformHeight', 'Height mm', selected.height, 0.5)}
          ${numberInput('freeformFontSize', 'Font px', selected.fontSize, 0.1)}
          <label class="checkbox-row">Locked
            <input id="freeformLocked" type="checkbox" ${selected.locked ? 'checked' : ''}>
          </label>
        </div>
        <div class="communal-typography-group" aria-label="Global typography">
          <div class="communal-typography-row">
            <span>Section headings (all)</span>
            <div class="communal-input-wrap">
              <button class="btn tiny" type="button" data-action="communal-title-smaller">-</button>
              <input id="communalTitleSize" type="number" min="6" max="32" step="0.5" value="${layout.titleFontSize || 11}">
              <button class="btn tiny" type="button" data-action="communal-title-larger">+</button>
            </div>
          </div>
          <div class="communal-typography-row">
            <span>Subheadings (all)</span>
            <div class="communal-input-wrap">
              <button class="btn tiny" type="button" data-action="communal-subtitle-smaller">-</button>
              <input id="communalSubtitleSize" type="number" min="6" max="32" step="0.5" value="${layout.subtitleFontSize || 11}">
              <button class="btn tiny" type="button" data-action="communal-subtitle-larger">+</button>
            </div>
          </div>
          <div class="communal-typography-row">
            <span>Body text (all)</span>
            <div class="communal-input-wrap">
              <button class="btn tiny" type="button" data-action="communal-text-smaller">-</button>
              <input id="communalTextSize" type="number" min="6" max="32" step="0.5" value="${layout.textFontSize || 10.5}">
              <button class="btn tiny" type="button" data-action="communal-text-larger">+</button>
            </div>
          </div>
        </div>
        <div class="editor-actions-row">
          <button class="btn small" type="button" data-action="freeform-wider">Wider</button>
          <button class="btn small" type="button" data-action="freeform-shorter">Shorter</button>
          <button class="btn small" type="button" data-action="fit-freeform-text">Fit text</button>
        </div>
        <div class="editor-actions-row">
          <button class="btn small" type="button" data-action="reset-freeform-layout">Reset layout</button>
          <button class="btn small" type="button" data-action="fit-freeform-page">Fit page</button>
        </div>
        <div class="editor-actions-row">
          <label class="compact-label">Add an item
            <select id="layoutItemType">${libraryOptions}</select>
          </label>
          <button class="btn small" type="button" data-action="add-layout-item">Add</button>
        </div>
        <div class="layout-item-table-wrap">
          <table class="layout-item-table">
            <thead><tr><th>Page</th><th>Item</th><th>Size</th><th></th></tr></thead>
            <tbody>${itemRows}</tbody>
          </table>
        </div>
      </div>
    </section>
  `;
}

const CONTENT_ITEM_SLOTS = [
  { id: 'basics', label: 'Personal details', target: 'blockBasics', icon: 'ID' },
  { id: 'profile', label: 'Profile', target: 'blockProfile', icon: 'P' },
  { id: 'skills', label: 'Skills', target: 'blockSkills', icon: '✦' },
  { id: 'experience', label: 'Experience', target: 'blockExperience', icon: '↗' },
  { id: 'projects', label: 'Projects', target: 'blockProjects', icon: '◇' },
  { id: 'education', label: 'Education', target: 'blockEducation', icon: '▤' },
  { id: 'certifications', label: 'Certifications', target: 'blockExtras', icon: '✓' },
  { id: 'languages', label: 'Languages', target: 'blockLanguages', icon: '文' },
  { id: 'interests', label: 'Interests', target: 'blockInterests', icon: '☆' },
  { id: 'volunteering', label: 'Volunteering', target: 'blockVolunteering', icon: '♡' },
  { id: 'links', label: 'Additional links', target: 'blockLinks', icon: '↗' }
];

function contentFormBackButton() {
  return '<button class="content-form-back" type="button" data-content-back>← All CV items</button>';
}

function contentSlotSummary(cv = {}, slot = '') {
  const basics = cv.basics || {};
  const joined = (values) => values.filter(hasContent).join(' · ');
  const cleanList = (values = []) => (Array.isArray(values) ? values : []).map((value) => String(value || '').trim()).filter(Boolean);
  if (slot === 'basics') return joined([basics.name, basics.headline, basics.email || basics.phone || basics.address]);
  if (slot === 'profile') return String(cv.profile || '').trim().replace(/\s+/g, ' ').slice(0, 110);
  if (slot === 'skills') {
    const groups = (cv.skills || []).filter((group) => hasContent(group.category) || cleanList(group.items).length);
    const total = groups.reduce((sum, group) => sum + cleanList(group.items).length, 0);
    return `${groups.length} ${groups.length === 1 ? 'group' : 'groups'} · ${total} ${total === 1 ? 'skill' : 'skills'}${groups[0]?.category ? ` · ${groups[0].category}` : ''}`;
  }
  if (slot === 'experience') {
    const items = (cv.experience || []).filter((item) => hasContent(item.role) || hasContent(item.company) || hasContent(item.summary));
    const first = items[0] || {};
    return `${items.length} ${items.length === 1 ? 'role' : 'roles'}${first.role ? ` · ${first.role}` : ''}${first.company ? ` at ${first.company}` : ''}`;
  }
  if (slot === 'projects') {
    const items = (cv.projects || []).filter((item) => hasContent(item.title) || hasContent(item.description));
    return `${items.length} ${items.length === 1 ? 'project' : 'projects'}${items[0]?.title ? ` · ${items[0].title}` : ''}`;
  }
  if (slot === 'education') {
    const items = (cv.education || []).filter((item) => hasContent(item.institution) || hasContent(item.degree) || hasContent(item.field));
    const first = items[0] || {};
    return `${items.length} ${items.length === 1 ? 'entry' : 'entries'}${first.institution ? ` · ${first.institution}` : ''}${first.degree ? ` · ${first.degree}` : ''}`;
  }
  if (slot === 'certifications') {
    const items = (cv.certifications || []).filter((item) => hasContent(item.title));
    return `${items.length} ${items.length === 1 ? 'certification' : 'certifications'}${items[0]?.title ? ` · ${items[0].title}` : ''}`;
  }
  if (slot === 'languages') {
    const items = (cv.languages || []).filter((item) => hasContent(item.name) || hasContent(item.level));
    return items.map((item) => joined([item.name, item.level])).filter(Boolean).slice(0, 3).join(' · ');
  }
  const values = cleanList(cv[slot]);
  return `${values.length} ${values.length === 1 ? 'entry' : 'entries'} · ${values.slice(0, 2).join(' · ')}`;
}

function contentItemLayout(cv = {}, slot = '') {
  if (cv.layoutMode !== 'freeform') return null;
  return freeformItemEntries(getFreeformLayout(cv)).find(([, item]) => layoutSlotMatches(item, slot)) || null;
}

function freeformLayoutItemText(item = {}) {
  const fields = (Array.isArray(item.fields) ? item.fields : [])
    .map((field) => String(field?.content ?? field?.text ?? '').trim())
    .filter(Boolean);
  if (fields.length) return fields.join(' · ').replace(/\s+/g, ' ').slice(0, 110);
  const host = document.createElement('div');
  const safeHtml = typeof sanitizeCvMarkup === 'function' ? sanitizeCvMarkup(item.html || '') : String(item.html || '');
  host.innerHTML = safeHtml;
  host.querySelectorAll('.freeform-drag-handle, .freeform-resize-handle, .smart-guide-layer, .structured-item-action').forEach((node) => node.remove());
  const text = String(host.textContent || '').replace(/\s+/g, ' ').trim();
  return text.slice(0, 110);
}

function hasFreeformLayoutItemContent(item = {}) {
  if (Array.isArray(item.fields)) {
    const values = item.fields.map((field) => String(field?.content ?? field?.text ?? '').trim()).filter(Boolean);
    if (values.length) return values.some((value) => !/^(add\b|write\b|example\b|placeholder\b|skill 1\b|text\b)/i.test(value));
  }
  const text = freeformLayoutItemText(item).toLocaleLowerCase();
  if (!text) return false;
  const labelsOnly = text.replace(/\b(profile|experience|skills?|education|formation|contact|certifications?|languages?|interests?|volunteering|projects?|competences?|links?)\b/gi, '').replace(/[·•|:—–-]/g, ' ').trim();
  if (/^(add|write|example|placeholder|text)\b/i.test(labelsOnly)) return false;
  return labelsOnly.length > 2;
}

function hasContentItem(cv = {}, slot = '') {
  if (hasCvContentForSlot(cv, slot)) return true;
  if (cv.layoutMode !== 'freeform') return false;
  return freeformItemEntries(getFreeformLayout(cv)).some(([, item]) => layoutSlotMatches(item, slot) && hasFreeformLayoutItemContent(item));
}

function contentItemSummary(cv = {}, slot = '') {
  if (hasCvContentForSlot(cv, slot)) return contentSlotSummary(cv, slot);
  const entry = contentItemLayout(cv, slot);
  return entry ? (freeformLayoutItemText(entry[1]) || 'Content added to this design item') : 'Content added';
}

function buildContentSuggestions(cv = {}) {
  const basics = cv.basics || {};
  const suggestions = [];
  const hasContact = ['email', 'phone', 'address', 'github', 'linkedin', 'portfolio'].some((key) => hasContent(basics[key]));
  const layoutBasicsText = freeformLayoutItemText(contentItemLayout(cv, 'basics')?.[1] || {}).toLocaleLowerCase();
  const layoutHasNameAndContact = layoutBasicsText.length > 12 && /@|https?:|\+?\d[\d\s().-]{5,}|linkedin|github/.test(layoutBasicsText);
  if ((!hasContent(basics.name) || !hasContact) && !layoutHasNameAndContact) {
    suggestions.push({ slot: 'basics', title: 'Complete personal details', detail: 'Add your name and at least one way to reach you.', icon: 'ID', focus: !hasContent(basics.name) ? 'name' : 'email' });
  }
  if (!hasContentItem(cv, 'skills')) {
    suggestions.push({ slot: 'skills', title: 'Add skills', detail: 'List the tools, strengths, and methods relevant to your target role.', icon: '✦' });
  }
  if (!hasContentItem(cv, 'experience') && !hasContentItem(cv, 'projects')) {
    suggestions.push({ slot: 'experience', title: 'Add experience', detail: 'Add roles, internships, or volunteer work. If you have no work history yet, add a project instead.', icon: '↗' });
    suggestions.push({ slot: 'projects', title: 'Add a project instead', detail: 'Show a useful project, coursework, or research result.', icon: '◇', optional: true });
  }
  if (!hasContentItem(cv, 'education')) {
    suggestions.push({ slot: 'education', title: 'Add education', detail: 'Include your degree, institution, or relevant training.', icon: '▤' });
  }
  if (!hasContentItem(cv, 'profile')) {
    suggestions.push({ slot: 'profile', title: 'Add a short profile', detail: 'A concise summary can help employers understand your strengths quickly.', icon: 'P', optional: true });
  }
  return suggestions;
}

function renderContentOverviewMarkup(cv = {}) {
  const populated = CONTENT_ITEM_SLOTS.filter((slot) => hasContentItem(cv, slot.id));
  const used = populated.filter((slot) => layoutHasSlotForContent(cv, slot.id));
  const unplaced = populated.filter((slot) => !layoutHasSlotForContent(cv, slot.id));
  const suggestions = buildContentSuggestions(cv);
  const itemRows = used.map((slot) => {
    const layoutEntry = contentItemLayout(cv, slot.id);
    const relation = layoutEntry ? freeformItemCatalogIdentity(layoutEntry[0], layoutEntry[1]) : null;
    const detail = relation ? `${relation.detail} Page ${Number(layoutEntry[1].page) || 1}.` : '';
    const schemaContent = hasCvContentForSlot(cv, slot.id);
    return `
      <button class="content-item-row" type="button" data-content-item="${slot.id}"${layoutEntry && !schemaContent ? ` data-content-layout-key="${escapeHtml(layoutEntry[0])}"` : ''} title="${escapeHtml(detail || `Edit ${slot.label}`)}">
        <span class="content-item-icon" aria-hidden="true">${slot.icon}</span>
        <span class="content-item-copy"><strong>${escapeHtml(slot.label)}</strong><small>${escapeHtml(contentItemSummary(cv, slot.id) || 'Content added')}</small>${relation ? `<span class="content-item-relation" title="${escapeHtml(relation.detail)}">${escapeHtml(relation.typeName)} · ${escapeHtml(relation.designName)} · Page ${Number(layoutEntry[1].page) || 1}</span>` : ''}</span>
        <span class="content-item-chevron" aria-hidden="true">›</span>
      </button>
    `;
  }).join('');
  const placementCards = unplaced.map((slot) => `
    <button class="content-suggestion" type="button" data-content-place="${slot.id}">
      <strong>Place ${escapeHtml(slot.label.toLocaleLowerCase())} on this design</strong>
      <small>Your CV already has this information, but this design has no matching item for it.</small>
    </button>
  `).join('');
  const knownLayoutKeys = new Set(used.map((slot) => contentItemLayout(cv, slot.id)?.[0]).filter(Boolean));
  const layoutOnlyRows = cv.layoutMode === 'freeform'
    ? freeformItemEntries(getFreeformLayout(cv)).filter(([key, item]) => !knownLayoutKeys.has(key) && hasFreeformLayoutItemContent(item)).map(([key, item]) => {
      const relation = freeformItemCatalogIdentity(key, item);
      const label = freeformItemLabel(key, item);
      return `
        <button class="content-item-row" type="button" data-content-layout-item="${escapeHtml(key)}" title="${escapeHtml(relation.detail)}">
          <span class="content-item-icon" aria-hidden="true">${escapeHtml(relation.typeName.slice(0, 2).toLocaleUpperCase())}</span>
          <span class="content-item-copy"><strong>${escapeHtml(label)}</strong><small>${escapeHtml(freeformLayoutItemText(item) || 'Content added to this design item')}</small><span class="content-item-relation" title="${escapeHtml(relation.detail)}">${escapeHtml(relation.typeName)} · ${escapeHtml(relation.designName)} · Page ${Number(item.page) || 1}</span></span>
          <span class="content-item-chevron" aria-hidden="true">›</span>
        </button>
      `;
    }).join('')
    : '';
  const missingCards = suggestions.map((item) => `
    <button class="content-suggestion${item.optional ? ' is-optional' : ''}" type="button" data-content-suggestion="${item.slot}"${item.focus ? ` data-focus-field="${item.focus}"` : ''}>
      <span class="content-suggestion-icon" aria-hidden="true">${item.icon}</span>
      <span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.detail)}</small></span>
      <span class="content-item-chevron" aria-hidden="true">›</span>
    </button>
  `).join('');
  const suggestionCards = `${placementCards}${missingCards}`;
  return `
    <div class="content-overview">
      <section class="content-overview-section" aria-labelledby="contentItemsHeading">
        <div class="content-overview-heading"><h2 id="contentItemsHeading">Items on this CV</h2><span>${used.length + (layoutOnlyRows ? (layoutOnlyRows.match(/class="content-item-row"/g) || []).length : 0)}</span></div>
        <div class="content-item-list">${itemRows}${layoutOnlyRows}${!itemRows && !layoutOnlyRows ? '<p class="content-empty-state">No CV content has been added yet. Use the suggestions below to get started.</p>' : ''}</div>
      </section>
      <section class="content-overview-section content-suggestions-section" aria-labelledby="contentSuggestionsHeading">
        <div class="content-overview-heading"><h2 id="contentSuggestionsHeading">Suggested additions</h2></div>
        <div class="content-suggestions-list">${suggestionCards || '<p class="content-complete-state">Your main CV details are in place. You can add optional sections from the item catalog.</p>'}</div>
      </section>
    </div>
  `;
}

function contentBlockForSlot(slot = '') {
  return CONTENT_ITEM_SLOTS.find((item) => item.id === slot)?.target || '';
}

function contentSlotForEditTarget(target = '') {
  const value = String(target || '').replace(/^#/, '').toLowerCase();
  if (/^(blockbasics|basics|name|headline|email|phone|address|photo|imagealt|github|linkedin|portfolio)$/.test(value)) return 'basics';
  if (/^(blockprofile|profile|summary)$/.test(value)) return 'profile';
  if (/^(blockskills|skills|skill|skillcategory\d+|skillitems\d+)$/.test(value)) return 'skills';
  if (/^(blockexperience|experience|exp(role|company|location|start|end|summary|bullets)\d*)$/.test(value)) return 'experience';
  if (/^(blockprojects|projects|project(title|year|description|stack|link)\d*)$/.test(value)) return 'projects';
  if (/^(blockeducation|education|education(institution|degree|field|location|date)\d*)$/.test(value)) return 'education';
  if (/^(blockextras|certification(s|title\d*)?)$/.test(value)) return 'certifications';
  if (/^(blocklanguages|languages|language(name|level)\d*)$/.test(value)) return 'languages';
  if (/^(blockinterests|interests)$/.test(value)) return 'interests';
  if (/^(blockvolunteering|volunteering)$/.test(value)) return 'volunteering';
  if (/^(blocklinks|links)$/.test(value)) return 'links';
  return '';
}

function showContentForm(slot = '') {
  const root = el('dynamicEditor');
  const view = root?.querySelector('[data-content-overview]');
  if (!root || !view || !contentBlockForSlot(slot)) return;
  activeContentSection = slot;
  view.hidden = true;
  root.querySelectorAll('[data-content-form]').forEach((form) => { form.hidden = form.dataset.contentForm !== slot; });
  const block = el(contentBlockForSlot(slot));
  if (block && typeof window.cvbuildrOpenFormSection === 'function') window.cvbuildrOpenFormSection(block.id);
}

function showContentOverview(cv = null) {
  const root = el('dynamicEditor');
  const view = root?.querySelector('[data-content-overview]');
  if (!root || !view) return;
  const current = cv || collect();
  activeContentSection = '';
  view.innerHTML = renderContentOverviewMarkup(current);
  view.hidden = false;
  root.querySelectorAll('[data-content-form]').forEach((form) => { form.hidden = true; });
}

function renderDynamicEditor(cv) {
  const root = el('dynamicEditor');
  root.innerHTML = `
    <div class="content-overview-host" data-content-overview></div>
    ${renderBasics(cv)}
    ${renderProfile(cv)}
    ${renderSkills(cv)}
    ${renderExperience(cv)}
    ${renderProjects(cv)}
    ${renderEducation(cv)}
    ${renderExtras(cv)}
  `;
  const overview = root.querySelector('[data-content-overview]');
  overview.innerHTML = renderContentOverviewMarkup(cv);
  if (activeContentSection) showContentForm(activeContentSection);
  if (typeof renderItemManagerPanel === 'function') renderItemManagerPanel();
  if (typeof syncBottomUtility === 'function') syncBottomUtility();
}

async function renderCvSelector() {
  const cvs = await getAllCVs();
  const selector = el('cvSelector');
  selector.innerHTML = cvs.map((cv) => `<option value="${escapeHtml(cv.id)}">${escapeHtml(cv.title || cv.basics?.name || cv.id)}</option>`).join('');
  selector.value = activeCV?.id || getSelectedCvId();
  const titleInput = el('cvTitle');
  if (titleInput && document.activeElement !== titleInput) titleInput.value = activeCV?.title || activeCV?.basics?.name || '';
}

async function renderContentExampleSelector() {
  const selector = el('contentExample');
  if (!selector) return;
  const cvs = await getAllCVs();
  selector.innerHTML = cvs.map((cv) => `<option value="${escapeHtml(cv.id)}">${escapeHtml(cv.title || cv.basics?.name || cv.id)}</option>`).join('');
  selector.value = activeCV?.id || getSelectedCvId();
}

function collect() {
  const cv = clone(activeCV || {});
  cv.id = cv.id || uniqueId(el('cvTitle')?.value || 'cv', CV_LIBRARY_CACHE?.cvs || []);
  cv.title = el('cvTitle')?.value || cv.title || cv.basics?.name || 'Untitled CV';
  cv.template = getCurrentTemplateId(cv);
  cv.layoutMode = activeCV?.layoutMode === 'freeform' ? 'freeform' : 'template';
  cv.layout = normalizeFreeformLayout(activeCV?.layout || cv.layout);
  cv.basics = {
    name: el('name')?.value || '',
    headline: el('headline')?.value || '',
    email: el('email')?.value || '',
    phone: el('phone')?.value || '',
    address: el('address')?.value || '',
    image: el('photo')?.value || (el('photo')?.dataset.photoCleared === 'true' ? '' : (activeCV?.basics?.image || '')),
    imageAlt: el('imageAlt')?.value || '',
    github: el('github')?.value || '',
    linkedin: el('linkedin')?.value || '',
    portfolio: el('portfolio')?.value || ''
  };
  cv.profile = el('profile')?.value || '';

  cv.skills = [...document.querySelectorAll('.skill-card')].map((card) => {
    const index = card.dataset.index;
    return {
      category: el(`skillCategory${index}`)?.value || '',
      items: commaToArray(el(`skillItems${index}`)?.value)
    };
  }).filter((group) => group.category || group.items.length);

  cv.experience = [...document.querySelectorAll('.experience-card')].map((card) => {
    const index = card.dataset.index;
    return {
      role: el(`expRole${index}`)?.value || '',
      company: el(`expCompany${index}`)?.value || '',
      location: el(`expLocation${index}`)?.value || '',
      start: el(`expStart${index}`)?.value || '',
      end: el(`expEnd${index}`)?.value || '',
      summary: el(`expSummary${index}`)?.value || '',
      bullets: linesToArray(el(`expBullets${index}`)?.value)
    };
  }).filter((item) => item.role || item.company || item.summary || item.bullets.length);

  cv.projects = [...document.querySelectorAll('.project-card')].map((card) => {
    const index = card.dataset.index;
    return {
      title: el(`projectTitle${index}`)?.value || '',
      year: el(`projectYear${index}`)?.value || '',
      description: el(`projectDescription${index}`)?.value || '',
      stack: commaToArray(el(`projectStack${index}`)?.value),
      link: el(`projectLink${index}`)?.value || ''
    };
  }).filter((item) => item.title || item.description || item.stack.length);

  cv.education = [...document.querySelectorAll('.education-card')].map((card) => {
    const index = card.dataset.index;
    return {
      institution: el(`educationInstitution${index}`)?.value || '',
      degree: el(`educationDegree${index}`)?.value || '',
      field: el(`educationField${index}`)?.value || '',
      location: el(`educationLocation${index}`)?.value || '',
      date: el(`educationDate${index}`)?.value || ''
    };
  }).filter((item) => item.institution || item.degree || item.field);

  cv.certifications = [...document.querySelectorAll('.certification-card')].map((card) => {
    const index = card.dataset.index;
    return {
      title: el(`certificationTitle${index}`)?.value || ''
    };
  }).filter((item) => item.title);

  cv.languages = [...document.querySelectorAll('.language-card')].map((card) => {
    const index = card.dataset.index;
    return {
      name: el(`languageName${index}`)?.value || '',
      level: el(`languageLevel${index}`)?.value || ''
    };
  }).filter((item) => item.name || item.level);
  cv.interests = linesToArray(el('interests')?.value);
  cv.volunteering = linesToArray(el('volunteering')?.value);
  cv.links = linesToArray(el('links')?.value);

  return stampCvDesignMetadata(cv);
}

function boundedFontSize(value, fallback = '') {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(6, Math.min(24, number)) : fallback;
}

function clampFreeformItem(item, layout = getFreeformLayout()) {
  const page = layout.page;
  const maxX = Math.max(0, page.widthMm - item.width);
  const maxY = Math.max(0, page.heightMm - item.height);
  return {
    ...item,
    x: Math.max(0, Math.min(maxX, Number(item.x) || 0)),
    y: Math.max(0, Math.min(maxY, Number(item.y) || 0)),
    width: Math.max(12, Math.min(page.widthMm, Number(item.width) || 12)),
    height: Math.max(10, Math.min(page.heightMm, Number(item.height) || 10)),
    fontSize: boundedFontSize(item.fontSize, 9),
    titleFontSize: boundedFontSize(item.titleFontSize),
    subtitleFontSize: boundedFontSize(item.subtitleFontSize),
    textFontSize: boundedFontSize(item.textFontSize),
    locked: Boolean(item.locked)
  };
}

function setFreeformSection(key = 'profile') {
  const layout = getFreeformLayout(activeCV || {});
  if (!layout.items[key]) return;
  setFreeformSelection([key], key);
  activeStructuredSizeRole = 'item';
  activeTypographySampleNode = null;
  syncFreeformControls();
  syncLayoutToolbar(activeCV || {});
  if (document.getElementById('studioTabItems')?.classList.contains('active') && typeof renderItemManagerPanel === 'function') {
    renderItemManagerPanel();
  }
}

function freeformSelectionKeys(layout = getFreeformLayout(activeCV || {})) {
  return [...new Set(selectedFreeformItems)].filter((key) => layout.items?.[key]);
}

function setFreeformSelection(keys = [], activeKey = '') {
  const layout = getFreeformLayout(activeCV || {});
  let selected = [...new Set((Array.isArray(keys) ? keys : [keys]).map(String))]
    .filter((key) => layout.items?.[key] && !layout.items[key].hidden);
  if (selected.length) {
    const page = Number(layout.items[selected[0]].page) || 1;
    selected = selected.filter((key) => (Number(layout.items[key].page) || 1) === page);
    const includedGroups = new Set(selected.map((key) => layout.items[key].groupId).filter(Boolean));
    Object.entries(layout.items).forEach(([key, item]) => {
      if (!item.hidden && includedGroups.has(item.groupId) && (Number(item.page) || 1) === page && !selected.includes(key)) selected.push(key);
    });
  }
  selectedFreeformItems = selected;
  const nextActive = activeKey && selected.includes(activeKey) ? activeKey : (selected.at(-1) || '');
  if (nextActive) {
    activeFreeformItem = nextActive;
    activeFreeformPage = Number(layout.items[nextActive].page) || activeFreeformPage || 1;
  }
  freeformSelectionVisible = selected.length > 0;
  activeStructuredSizeRole = 'item';
  activeTypographySampleNode = null;
  markSelectedFreeformItem();
  syncFreeformControls();
  syncLayoutToolbar(activeCV || {});
  window.syncStudioInspector?.();
  if (document.getElementById('studioTabItems')?.classList.contains('active') && typeof renderItemManagerPanel === 'function') renderItemManagerPanel();
  return [...selected];
}

function markSelectedFreeformItem() {
  const selected = freeformSelectionKeys();
  document.querySelectorAll('#livePreview [data-freeform-item]').forEach((node) => {
    const isSelected = freeformSelectionVisible && selected.includes(node.dataset.freeformItem);
    node.classList.toggle('freeform-selected', isSelected && node.dataset.freeformItem === activeFreeformItem);
    node.classList.toggle('freeform-multi-selected', isSelected && node.dataset.freeformItem !== activeFreeformItem);
  });
  const preview = document.getElementById('livePreview');
  if (preview) preview.toggleAttribute('data-multi-selection', freeformSelectionVisible && selected.length > 1);
  markSelectedStructuredSizeRole();
}

function clearFreeformSelection() {
  selectedFreeformItems = [];
  freeformSelectionVisible = false;
  activeStructuredSizeRole = 'item';
  activeTypographySampleNode = null;
  document.querySelectorAll('#livePreview [data-freeform-item]').forEach((node) => {
    node.classList.remove('freeform-selected', 'freeform-multi-selected');
  });
  document.getElementById('livePreview')?.removeAttribute('data-multi-selection');
  document.querySelectorAll('#livePreview .structured-size-selected').forEach((node) => {
    node.classList.remove('structured-size-selected');
  });
  const toolbar = document.getElementById('canvasTypographyToolbar');
  if (toolbar) toolbar.classList.add('hidden');
  const empty = document.getElementById('inspectorTypographyEmpty');
  if (empty) empty.hidden = false;
  window.syncStudioInspector?.();
}

window.cvbuildrGetFreeformSelection = () => freeformSelectionKeys();
window.cvbuildrSetFreeformSelection = (keys, activeKey) => setFreeformSelection(keys, activeKey);

function structuredSizeRoleProp(role = activeStructuredSizeRole) {
  if (role === 'title') return 'titleFontSize';
  if (role === 'subtitle') return 'subtitleFontSize';
  if (role === 'text') return 'textFontSize';
  return 'fontSize';
}

function structuredSizeRoleLabel(role = activeStructuredSizeRole, item = {}) {
  if (role === 'item') return 'Item size';
  if (role === 'title') return 'Titles size (all)';
  if (role === 'subtitle') return 'Subtitles size (all)';
  if (role === 'text') return 'Text size (all)';
  return 'Item size';
}

function typographyRoleSelector(role = activeStructuredSizeRole) {
  if (role === 'title') {
    return '[data-structured-role="title"], .cv-section > h2, section > h2, h2:not(.cv-header h2), .layout-added-heading';
  }
  if (role === 'subtitle') {
    return '[data-structured-role="subtitle"], .cv-header h2, h3, h4, h5, h6, dt, b, strong, .item-title, .job-title, .role-title, .skill-group > h4, .legacy-skill-group > h3, .legacy-skill-group > h4, article > strong, article > b, .item > strong, .item > b';
  }
  if (role === 'text') {
    return '[data-structured-role="text"], p, li, dd, small, a, .tag, .skill-chip, .contact-line, .meta, span.inline-canvas-editable';
  }
  return '';
}

function typographyNodeFromTarget(target) {
  if (!target?.closest) return null;
  const structured = target.closest('#livePreview [data-structured-role]');
  if (structured) {
    if (!structured.closest('[data-freeform-item], [data-structured-item]')) return null;
    if (structured.closest('.structured-item-action, .freeform-resize-handle')) return null;
    return structured;
  }
  const candidate = target.closest('#livePreview h1, #livePreview h2, #livePreview h3, #livePreview h4, #livePreview h5, #livePreview h6, #livePreview p, #livePreview li, #livePreview dt, #livePreview dd, #livePreview small, #livePreview a, #livePreview strong, #livePreview b, #livePreview span');
  if (!candidate?.closest('[data-freeform-item], [data-structured-item]')) return null;
  if (candidate.closest('.structured-item-action, .freeform-resize-handle')) return null;
  return candidate;
}

function typographyRoleFromNode(node) {
  const structuredRole = node?.closest?.('[data-structured-role]')?.dataset.structuredRole;
  if (['title', 'subtitle', 'text'].includes(structuredRole)) return structuredRole;
  if (!node?.matches) return 'item';
  if (node.closest('.cv-header h2')) return 'subtitle';
  if (node.closest('h1, .cv-name, .legacy-name')) return 'item';
  if (node.closest('h2, .layout-added-heading')) return 'title';
  if (node.closest('h3, h4, h5, h6, dt, .item-title, .job-title, .role-title')) return 'subtitle';
  if (node.matches('h2, .layout-added-heading')) return 'title';
  if (node.matches('h3, h4, h5, h6, dt, strong, b, .item-title, .job-title, .role-title')) return 'subtitle';
  return 'text';
}

function computedTypographySize(node) {
  const value = parseFloat(getComputedStyle(node).fontSize);
  return Number.isFinite(value) ? value : 0;
}

function selectedTypographySample(role = activeStructuredSizeRole, key = activeFreeformItem) {
  const itemNode = selectedFreeformNode(key);
  if (!itemNode || role === 'item') return itemNode;
  if (
    activeTypographySampleNode?.isConnected
    && itemNode.contains(activeTypographySampleNode)
    && typographyRoleFromNode(activeTypographySampleNode) === role
  ) {
    return activeTypographySampleNode;
  }
  const selector = typographyRoleSelector(role);
  return selector ? itemNode.querySelector(selector) : itemNode;
}

function selectedTypographySize(item = {}) {
  const layout = getFreeformLayout(activeCV || {});
  const prop = structuredSizeRoleProp(activeStructuredSizeRole);
  if (['title', 'subtitle', 'text'].includes(activeStructuredSizeRole)) {
    if (layout?.[prop]) return Number(layout[prop]);
  }
  if (item?.[prop]) return Number(item[prop]);
  const sample = selectedTypographySample(activeStructuredSizeRole);
  const computed = sample ? computedTypographySize(sample) : 0;
  return Number(computed || item?.fontSize || 9);
}

function setActiveStructuredSizeRole(role = 'item', sampleNode = null) {
  activeStructuredSizeRole = ['item', 'title', 'subtitle', 'text'].includes(role) ? role : 'item';
  activeTypographySampleNode = sampleNode;
  syncSelectedItemTypographyControls();
}

function markSelectedStructuredSizeRole() {
  document.querySelectorAll('#livePreview .structured-size-selected').forEach((node) => {
    node.classList.remove('structured-size-selected');
  });
  if (!activeCV || !freeformSelectionVisible || activeStructuredSizeRole === 'item') return;
  const layout = getFreeformLayout(activeCV || {});
  const item = layout.items[activeFreeformItem];
  const node = selectedFreeformNode(activeFreeformItem);
  const selector = typographyRoleSelector(activeStructuredSizeRole);
  if (!item || !node || !selector) return;
  node.querySelectorAll(selector).forEach((part) => {
    part.classList.add('structured-size-selected');
  });
}

function ensureCanvasTypographyToolbar() {
  let toolbar = document.getElementById('canvasTypographyToolbar');
  if (toolbar) return toolbar;
  toolbar = document.createElement('div');
  toolbar.id = 'canvasTypographyToolbar';
  toolbar.className = 'canvas-typography-toolbar hidden';
  toolbar.innerHTML = `
    <span class="toolbar-badge" id="canvasToolbarBadge">All titles</span>
    <button class="toolbar-btn" type="button" data-toolbar-action="font-smaller" title="Decrease font size (-0.5px)">-</button>
    <input class="toolbar-input" id="canvasToolbarFontSize" type="number" min="6" max="32" step="0.5" aria-label="Font size">
    <span class="toolbar-unit">px</span>
    <button class="toolbar-btn" type="button" data-toolbar-action="font-larger" title="Increase font size (+0.5px)">+</button>
    <div class="toolbar-divider"></div>
    <select class="toolbar-select" id="canvasToolbarFontFamily" title="Font">
      <option value="">Template font</option>
      <option value="inter">Inter</option>
      <option value="segoe">Segoe UI</option>
      <option value="arial">Arial</option>
      <option value="georgia">Georgia</option>
    </select>
  `;
  const toolbarMount = document.getElementById('inspectorTypographyToolbarMount');
  (toolbarMount || document.body).appendChild(toolbar);

  toolbar.addEventListener('click', (e) => {
    e.stopPropagation();
    const btn = e.target.closest('[data-toolbar-action]');
    if (!btn) return;
    const action = btn.dataset.toolbarAction;
    if (action === 'font-smaller') changeSelectedItemFontSize(-0.5);
    if (action === 'font-larger') changeSelectedItemFontSize(0.5);
  });

  const sizeInput = toolbar.querySelector('#canvasToolbarFontSize');
  if (sizeInput) {
    sizeInput.addEventListener('input', (e) => {
      e.stopPropagation();
      const val = parseFloat(e.target.value);
      if (Number.isFinite(val)) {
        updateSelectedItemTypography({ fontSize: val });
      }
    });
    sizeInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'ArrowUp') { e.preventDefault(); changeSelectedItemFontSize(0.5); }
      if (e.key === 'ArrowDown') { e.preventDefault(); changeSelectedItemFontSize(-0.5); }
    });
  }

  const fontSelect = toolbar.querySelector('#canvasToolbarFontFamily');
  if (fontSelect) {
    fontSelect.addEventListener('change', (e) => {
      e.stopPropagation();
      updateSelectedItemTypography({ fontFamily: e.target.value });
    });
  }

  return toolbar;
}

function positionCanvasTypographyToolbar(targetNode = null) {
  const toolbar = ensureCanvasTypographyToolbar();
  const empty = document.getElementById('inspectorTypographyEmpty');
  if (!freeformSelectionVisible || !activeCV) {
    toolbar.classList.add('hidden');
    if (empty) empty.hidden = false;
    return;
  }
  if (empty) empty.hidden = true;
  const sample = targetNode || selectedTypographySample(activeStructuredSizeRole, activeFreeformItem) || selectedFreeformNode(activeFreeformItem);
  if (!sample || !sample.isConnected) {
    toolbar.classList.add('hidden');
    return;
  }
  // In the refreshed Studio, contextual typography controls live inside the
  // right inspector rather than floating over the CV paper. Keep this toolbar
  // in normal document flow on desktop and in the mobile properties drawer.
  if (toolbar.closest('#studioInspector')) {
    toolbar.classList.remove('hidden');
    toolbar.style.position = 'static';
    toolbar.style.left = 'auto';
    toolbar.style.right = 'auto';
    toolbar.style.top = 'auto';
    toolbar.style.bottom = 'auto';
    toolbar.style.transform = 'none';
    toolbar.style.width = '100%';
    toolbar.style.maxWidth = '100%';
    return;
  }
  const rect = sample.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    toolbar.classList.add('hidden');
    return;
  }

  toolbar.classList.remove('hidden');
  toolbar.style.left = '8px';
  toolbar.style.top = '8px';
  toolbar.style.transform = 'none';
  const toolbarRect = toolbar.getBoundingClientRect();
  const halfWidth = Math.max(120, toolbarRect.width / 2);
  const centerX = Math.max(halfWidth + 8, Math.min(window.innerWidth - halfWidth - 8, rect.left + rect.width / 2));
  const placeBelow = rect.top < toolbarRect.height + 76;
  const desiredTop = placeBelow ? rect.bottom + 10 : rect.top - toolbarRect.height - 10;
  const top = Math.max(70, Math.min(window.innerHeight - toolbarRect.height - 8, desiredTop));
  toolbar.style.left = `${centerX}px`;
  toolbar.style.top = `${top}px`;
  toolbar.style.transform = 'translateX(-50%)';
}

function updateCanvasTypographyToolbar(size, fontFamily) {
  const toolbar = ensureCanvasTypographyToolbar();
  const layout = getFreeformLayout(activeCV || {});
  const item = layout.items[activeFreeformItem] || {};

  const badge = toolbar.querySelector('#canvasToolbarBadge');
  if (badge) {
    badge.textContent = structuredSizeRoleLabel(activeStructuredSizeRole, item);
  }

  const sizeInput = toolbar.querySelector('#canvasToolbarFontSize');
  if (sizeInput && document.activeElement !== sizeInput) {
    sizeInput.value = Number(size || 11).toFixed(1).replace(/\.0$/, '');
  }

  const fontSelect = toolbar.querySelector('#canvasToolbarFontFamily');
  if (fontSelect && document.activeElement !== fontSelect) {
    fontSelect.value = fontFamily || item.fontFamily || '';
  }

  positionCanvasTypographyToolbar(activeTypographySampleNode);
}

function syncSelectedItemTypographyControls() {
  const layout = getFreeformLayout(activeCV || {});
  const item = layout.items[activeFreeformItem] || layout.items[firstFreeformItemKey(layout)] || {};
  const label = el('selectedItemSizeLabel');
  if (label) label.textContent = structuredSizeRoleLabel(activeStructuredSizeRole, item);
  const currentSize = selectedTypographySize(item);
  const sizeInput = el('selectedItemFontSize');
  if (sizeInput && document.activeElement !== sizeInput) {
    sizeInput.value = currentSize.toFixed(1).replace(/\.0$/, '');
    sizeInput.setAttribute('aria-label', structuredSizeRoleLabel(activeStructuredSizeRole, item));
  }
  const fontSelect = el('selectedItemFont');
  if (fontSelect && document.activeElement !== fontSelect) fontSelect.value = item.fontFamily || '';

  // Synchronize sidebar communal typography inputs if present
  document.querySelectorAll('.communal-title-size-input, [id="communalTitleSize"]').forEach((input) => {
    if (document.activeElement !== input) input.value = layout.titleFontSize || 11;
  });
  document.querySelectorAll('.communal-subtitle-size-input, [id="communalSubtitleSize"]').forEach((input) => {
    if (document.activeElement !== input) input.value = layout.subtitleFontSize || 11;
  });
  document.querySelectorAll('.communal-text-size-input, [id="communalTextSize"]').forEach((input) => {
    if (document.activeElement !== input) input.value = layout.textFontSize || 10.5;
  });

  markSelectedStructuredSizeRole();
  updateCanvasTypographyToolbar(currentSize, item.fontFamily);
}

function syncFreeformControls() {
  const layout = getFreeformLayout(activeCV || {});
  const item = layout.items[activeFreeformItem] || layout.items[firstFreeformItemKey(layout)];
  activeFreeformPage = Number(item?.page) || activeFreeformPage || 1;
  const section = el('freeformSection');
  if (section) section.value = activeFreeformItem;
  const pageSelect = el('freeformPage');
  if (pageSelect) pageSelect.value = String(activeFreeformPage);
  const fields = {
    freeformX: item.x,
    freeformY: item.y,
    freeformWidth: item.width,
    freeformHeight: item.height,
    freeformFontSize: selectedTypographySize(item).toFixed(1).replace(/\.0$/, '')
  };
  Object.entries(fields).forEach(([id, value]) => {
    const input = el(id);
    if (input && document.activeElement !== input) input.value = value;
  });
  const locked = el('freeformLocked');
  if (locked) locked.checked = Boolean(item.locked);
  syncSelectedItemTypographyControls();
}

function updateActiveFreeformItemFromControls() {
  if (!activeCV) return;
  const layout = getFreeformLayout(activeCV);
  if (!layout.items[activeFreeformItem]) activeFreeformItem = firstFreeformItemKey(layout);
  const current = layout.items[activeFreeformItem] || layout.items[firstFreeformItemKey(layout)];
  const inputFont = el('freeformFontSize')?.value;
  const parsedFont = inputFont !== undefined && inputFont !== '' ? parseFloat(inputFont) : NaN;

  layout.items[activeFreeformItem] = clampFreeformItem({
    ...current,
    x: el('freeformX')?.value,
    y: el('freeformY')?.value,
    width: el('freeformWidth')?.value,
    height: el('freeformHeight')?.value,
    fontSize: inputFont,
    page: Number(el('freeformPage')?.value) || current.page || activeFreeformPage || 1,
    locked: Boolean(el('freeformLocked')?.checked)
  }, layout);

  activeFreeformPage = layout.items[activeFreeformItem].page;
  layout.pageCount = Math.max(Number(layout.pageCount) || 1, activeFreeformPage);
  activeCV.layout = normalizeFreeformLayout(layout);
  activeCV.freeformLayoutDirty = true;

  if (Number.isFinite(parsedFont)) {
    updateSelectedItemTypography({ fontSize: parsedFont }, 'Font size updated');
  }
}

function updateSelectedItemTypography(patch = {}, message = 'Selected item text updated') {
  if (patch.communalRole) setActiveStructuredSizeRole(patch.communalRole);
  activeCV = activeCV || collect();
  activeCV.layoutMode = 'freeform';
  const layout = getFreeformLayout(activeCV);
  if (!layout.items[activeFreeformItem]) activeFreeformItem = firstFreeformItemKey(layout);
  const key = activeFreeformItem;
  const current = layout.items[key];
  if (!current) return;
  const sizeProp = structuredSizeRoleProp(activeStructuredSizeRole);
  const currentSize = selectedTypographySize(current);
  const fontSize = patch.fontSize !== undefined
    ? Math.max(6, Math.min(32, Number(patch.fontSize) || currentSize || 9))
    : current[sizeProp] || current.fontSize;
  const fontFamily = patch.fontFamily !== undefined ? patch.fontFamily : current.fontFamily;
  const isCommunalRole = ['title', 'subtitle', 'text'].includes(activeStructuredSizeRole);

  if (isCommunalRole && patch.fontSize !== undefined) {
    layout[sizeProp] = fontSize;
    const communalVar = activeStructuredSizeRole === 'title' ? '--ff-communal-title-font' : activeStructuredSizeRole === 'subtitle' ? '--ff-communal-subtitle-font' : '--ff-communal-text-font';
    const roleCssVar = activeStructuredSizeRole === 'title' ? '--ff-title-font' : activeStructuredSizeRole === 'subtitle' ? '--ff-subtitle-font' : '--ff-text-font';
    document.querySelectorAll('#livePreview .cv-freeform-layout, #livePreview').forEach((root) => {
      root.style.setProperty(communalVar, fontSize);
    });
    Object.keys(layout.items).forEach((itemKey) => {
      const it = layout.items[itemKey];
      if (it) {
        it[sizeProp] = fontSize;
        it.userSized = true;
        if (patch.fontFamily !== undefined) it.fontFamily = fontFamily;
        layout.items[itemKey] = clampFreeformItem(it, layout);
        applyFreeformItemToNode(itemKey, layout.items[itemKey]);
        const node = selectedFreeformNode(itemKey);
        if (node) node.style.setProperty(roleCssVar, fontSize);
      }
    });
  } else {
    const next = {
      ...current,
      fontFamily,
      userSized: true
    };
    if (patch.fontSize !== undefined) next[sizeProp] = fontSize;
    layout.items[key] = clampFreeformItem(next, layout);
    applyFreeformItemToNode(key, layout.items[key]);
  }

  activeCV.layout = normalizeFreeformLayout(layout);
  activeCV.freeformLayoutDirty = true;
  syncFreeformControls();
  workStorage().setItem(STORAGE_KEY, JSON.stringify(activeCV));
  persistAdminSave(activeCV).then((saved) => {
    if (saved && activeCV?.id === saved.id && !workStorage().getItem(ADMIN_PENDING_SAVE_KEY)) activeCV = saved;
  }).catch((error) => console.warn('Unable to autosave typography change', error));
  markSelectedFreeformItem();
  if (typeof renderItemManagerPanel === 'function') renderItemManagerPanel();
  setStatus(message);
}

function updateActiveStructuredItemFromControls() {
  const root = el('structuredItemEditor');
  if (!root || !activeCV) return;
  activeCV = collect();
  activeCV.layoutMode = 'freeform';
  const layout = getFreeformLayout(activeCV);
  const item = layout.items[activeFreeformItem];
  if (!item?.structured) return;
  if (activeFreeformItem !== 'basics') {
    item.title = el('structuredItemTitle')?.value || 'Item name';
    item.label = item.title;
  }
  item.html = '';
  const existingFields = structuredFields(item);
  item.fields = [...root.querySelectorAll('[data-structured-row]')].map((row, index) => {
    const content = row.querySelector('.structured-text')?.value || '';
    return {
      ...existingFields[index],
      id: existingFields[index]?.id || `${item.itemId || activeFreeformItem}-f${index + 1}`,
      subtitle: row.querySelector('.structured-subtitle')?.value || '',
      content,
      text: content
    };
  });
  layout.items[activeFreeformItem] = item;
  activeCV.layout = normalizeFreeformLayout(layout);
  activeCV.freeformLayoutDirty = true;
  workStorage().setItem(STORAGE_KEY, JSON.stringify(activeCV));
  const generated = getActiveGeneratedDesign();
  scheduleAutosave(activeCV, generated?.name || tname(activeCV.template), generated?.id || '');
}

function makeActiveItemStructured() {
  activeCV = collect();
  activeCV.layoutMode = 'freeform';
  const layout = getFreeformLayout(activeCV);
  if (!layout.items[activeFreeformItem]) activeFreeformItem = firstFreeformItemKey(layout);
  const key = activeFreeformItem;
  if (!ensureStructuredLayoutItem(layout, key)) return;
  activeCV.layout = normalizeFreeformLayout(layout);
  activeCV.freeformLayoutDirty = true;
  persistStudioWorkingCopy(activeCV);
  renderDynamicEditor(activeCV);
  refreshPreview();
  setStudioTab('items');
  setStatus('Item converted into editable blocks');
}

function addStructuredField(key = activeFreeformItem) {
  activeCV = collect();
  activeCV.layoutMode = 'freeform';
  const layout = getFreeformLayout(activeCV);
  if (!layout.items[key]) key = activeFreeformItem;
  const item = ensureStructuredLayoutItem(layout, key);
  if (!item?.structured) return;
  item.fields = structuredFields(item);
  item.fields.push(newStructuredFieldDefaults(item, key));
  item.html = '';
  layout.items[key] = item;
  activeFreeformItem = key;
  freeformSelectionVisible = true;
  activeCV.layout = normalizeFreeformLayout(layout);
  activeCV.freeformLayoutDirty = true;
  persistStudioWorkingCopy(activeCV);
  renderDynamicEditor(activeCV);
  refreshPreview();
  setTimeout(() => autoFitFreeformItemContent(key, { preserveWidth: true, shiftFlow: true }), 0);
  setStatus('Block added to item');
}

function removeStructuredField(index, key = activeFreeformItem) {
  activeCV = collect();
  activeCV.layoutMode = 'freeform';
  const layout = getFreeformLayout(activeCV);
  if (!layout.items[key]) key = activeFreeformItem;
  const item = layout.items[key];
  if (!item?.structured) return;
  item.fields = structuredFields(item).filter((_, fieldIndex) => fieldIndex !== Number(index));
  item.html = '';
  layout.items[key] = item;
  activeFreeformItem = key;
  freeformSelectionVisible = true;
  activeCV.layout = normalizeFreeformLayout(layout);
  activeCV.freeformLayoutDirty = true;
  persistStudioWorkingCopy(activeCV);
  renderDynamicEditor(activeCV);
  refreshPreview();
  setTimeout(() => autoFitFreeformItemContent(key, { preserveWidth: true, shiftFlow: true }), 0);
  setStatus('Block removed from item');
}

function setLayoutMode(mode) {
  const nextMode = mode === 'freeform' ? 'freeform' : 'template';
  const enteringEdit = nextMode === 'freeform' && activeCV?.layoutMode !== 'freeform';
  const measuredLayout = enteringEdit
    ? deriveFreeformLayoutFromCurrentPreview(activeCV)
    : null;
  activeCV = collect();
  activeCV.layoutMode = nextMode;
  if (measuredLayout) {
    activeCV.layout = measuredLayout;
    activeCV.freeformLayoutInitializedFor = freeformDesignSignature(activeCV);
    activeCV.freeformLayoutDirty = false;
  } else {
    activeCV.layout = normalizeFreeformLayout(activeCV.layout);
  }
  renderDynamicEditor(activeCV);
  refreshPreview();
  setStatus(activeCV.layoutMode === 'freeform' ? 'Edit layout mode enabled' : 'Template layout mode enabled');
}

function deriveFreeformLayoutFromTemplate(cv = activeCV || {}) {
  const preview = el('livePreview');
  if (!preview) return null;
  const originalHtml = preview.innerHTML;
  const originalClass = preview.className;
  const draft = clone(cv);
  draft.layoutMode = 'template';
  renderPreviewPages(preview, draft, getActiveGeneratedDesign());
  const measured = deriveFreeformLayoutFromCurrentPreview(draft);
  preview.innerHTML = originalHtml;
  preview.className = originalClass;
  return measured;
}

function refreshFreeformLayoutContent(cv = activeCV || {}) {
  if (cv.layoutMode !== 'freeform') return cv;
  const measured = deriveFreeformLayoutFromTemplate(cv);
  if (!measured) return cv;
  const current = getFreeformLayout(cv);
  const removedKeys = new Set(current.removedKeys || []);
  const lockSlots = Boolean(cv.lockLayoutSlots || (isAdminStudio() && cv.freeformLayoutDirty));
  /* A new design re-places every block the person has not moved, resized or added by hand. */
  const designSignature = freeformDesignSignature(cv);
  const designChanged = Boolean(cv.freeformLayoutInitializedFor) && cv.freeformLayoutInitializedFor !== designSignature;
  const handPlaced = (item) => Boolean(item && (item.userMoved || item.userSized || item.custom || item.locked));
  const nextItems = {};
  const usedCurrent = new Set();
  Object.entries(measured.items).forEach(([key, measuredItem]) => {
    if (removedKeys.has(key)) return;
    let existingKey = current.items[key] ? key : '';
    if (designChanged) {
      const sameTarget = Object.entries(current.items).find(([candidateKey, item]) => (
        !usedCurrent.has(candidateKey) && !item.custom && !removedKeys.has(candidateKey)
        && item.kind === measuredItem.kind && item.target === measuredItem.target
      ));
      if (sameTarget) existingKey = sameTarget[0];
    }
    if (existingKey && usedCurrent.has(existingKey)) existingKey = '';
    if (!existingKey) {
      const match = Object.entries(current.items).find(([candidateKey, item]) => (
        !usedCurrent.has(candidateKey)
        && !item.custom
        && !removedKeys.has(candidateKey)
        && item.kind === measuredItem.kind
        && item.target === measuredItem.target
      ));
      existingKey = match?.[0] || '';
    }
    const existing = existingKey ? current.items[existingKey] : null;
    if (!existing && lockSlots) return;
    const outputKey = existingKey || key;
    if (existingKey) usedCurrent.add(existingKey);
    const canAutoFit = existing && !existing.custom && !existing.userSized;
    // A page chosen by hand always stays; a page chosen by auto-arrange stays until the next design/content switch.
    const preserveUserPage = existing && (existing.custom || existing.userPaged || (existing.autoPaged && !designChanged));
    const followDesign = existing && designChanged && !handPlaced(existing);
    const geometry = followDesign ? {
      ...existing,
      x: measuredItem.x,
      y: measuredItem.y,
      width: measuredItem.width,
      height: measuredItem.height,
      page: preserveUserPage ? (Number(existing.page) || 1) : (Number(measuredItem.page) || 1),
      fontSize: measuredItem.fontSize
    } : existing ? {
      ...existing,
      width: canAutoFit ? Math.max(Number(existing.width) || 0, Number(measuredItem.width) || 0) : (Number(existing.width) || Number(measuredItem.width) || 0),
      height: canAutoFit ? (Number(measuredItem.height) || Number(existing.height) || 0) : existing?.custom ? (Number(existing.height) || Number(measuredItem.height) || 0) : Math.max(Number(existing.height) || 0, Number(measuredItem.height) || 0),
      page: preserveUserPage ? (Number(existing.page) || 1) : (Number(measuredItem.page) || Number(existing.page) || 1)
    } : measuredItem;
    nextItems[outputKey] = clampFreeformItem({
      ...geometry,
      label: (existing?.custom && existing?.label) ? existing.label : measuredItem.label,
      title: (existing?.custom && existing?.title) ? existing.title : (geometry.title || measuredItem.title),
      kind: (existing?.custom && existing?.kind) ? existing.kind : measuredItem.kind,
      target: (existing?.custom && existing?.target) ? existing.target : measuredItem.target,
      structured: existing ? Boolean(existing.structured) : Boolean(measuredItem.structured),
      fields: existing?.custom ? (existing.fields || []) : (geometry.fields || measuredItem.fields || []),
      html: (existing?.custom && existing?.html) ? existing.html : measuredItem.html,
      custom: Boolean(existing?.custom),
      userPaged: Boolean(existing?.userPaged),
      autoPaged: Boolean(existing?.autoPaged && !designChanged),
      userSized: Boolean(existing?.userSized),
      userMoved: Boolean(existing?.userMoved),
      fontSize: geometry.fontSize || measuredItem.fontSize,
      locked: Boolean(geometry.locked)
    }, current);
  });
  Object.entries(current.items).forEach(([key, item]) => {
    if (usedCurrent.has(key) || removedKeys.has(key)) return;
    if (item.custom || item.structured || lockSlots) {
      nextItems[key] = clampFreeformItem({
        ...item,
        html: lockSlots && !item.custom && !item.structured ? '' : item.html
      }, current);
    }
  });
  const maxPage = Math.max(1, ...Object.values(nextItems).map((item) => Number(item.page) || 1));
  cv.layout = normalizeFreeformLayout({
    ...current,
    pageCount: current.manualPageCount ? Math.max(Number(current.pageCount) || 1, maxPage) : maxPage,
    items: nextItems,
    removedKeys: [...removedKeys],
    manualPageCount: Boolean(current.manualPageCount)
  });
  cv.freeformLayoutInitializedFor = designSignature;
  if (!cv.layout.items[activeFreeformItem]) activeFreeformItem = firstFreeformItemKey(cv.layout);
  activeFreeformPage = Math.max(1, Math.min(Number(activeFreeformPage) || cv.layout.items[activeFreeformItem]?.page || 1, cv.layout.pageCount));
  return cv;
}

function resetFreeformLayout() {
  activeCV = collect();
  const measuredLayout = deriveFreeformLayoutFromTemplate(activeCV);
  activeCV.layout = measuredLayout || normalizeFreeformLayout(DEFAULT_FREEFORM_LAYOUT);
  activeCV.layout.removedKeys = [];
  activeCV.layoutMode = 'freeform';
  activeCV.freeformLayoutDirty = false;
  activeCV.freeformLayoutInitializedFor = freeformDesignSignature(activeCV);
  activeFreeformItem = firstFreeformItemKey(activeCV.layout);
  freeformSelectionVisible = true;
  activeFreeformPage = activeCV.layout.items[activeFreeformItem]?.page || 1;
  renderDynamicEditor(activeCV);
  refreshPreview();
  setStatus('Edit layout reset to the current design');
}

function fitFreeformPage() {
  activeCV = collect();
  const layout = getFreeformLayout(activeCV);
  Object.keys(layout.items).forEach((key) => {
    layout.items[key] = clampFreeformItem(layout.items[key], layout);
  });
  activeCV.layout = layout;
  renderDynamicEditor(activeCV);
  refreshPreview();
  setStatus('Freeform layout fitted to A4');
}

function changeLayoutPageCount(delta) {
  activeCV = collect();
  activeCV.layoutMode = 'freeform';
  const layout = getFreeformLayout(activeCV);
  const currentCount = Math.max(1, Number(layout.pageCount) || 1);
  if (delta > 0) {
    layout.pageCount = currentCount + 1;
    layout.manualPageCount = true;
    activeFreeformPage = layout.pageCount;
    activeCV.layout = layout;
    activeCV.freeformLayoutDirty = true;
    renderDynamicEditor(activeCV);
    refreshPreview();
    setStatus(`Added page ${layout.pageCount}`);
    return;
  }
  if (currentCount <= 1) {
    setStatus('The CV needs at least one page');
    return;
  }
  const removePage = activeFreeformPage || currentCount;
  Object.entries(layout.items).forEach(([key, item]) => {
    const itemPage = Number(item.page) || 1;
    if (itemPage === removePage) {
      if (!item.custom) layout.removedKeys = [...new Set([...(layout.removedKeys || []), key])];
      delete layout.items[key];
    }
    if (itemPage > removePage) layout.items[key].page = itemPage - 1;
  });
  layout.pageCount = currentCount - 1;
  layout.manualPageCount = true;
  activeFreeformItem = firstFreeformItemKey(layout);
  freeformSelectionVisible = true;
  activeFreeformPage = Math.min(removePage, layout.pageCount);
  activeCV.layout = normalizeFreeformLayout(layout);
  activeCV.freeformLayoutDirty = true;
  renderDynamicEditor(activeCV);
  refreshPreview();
  setStatus(`Removed page ${removePage}`);
}

function nextFreeformInsertPosition(layout, preferredPage, width, height) {
  const page = layout.page || { widthMm: 210, heightMm: 297, paddingMm: 12 };
  const pad = Number(page.paddingMm) || 12;
  const pageNo = Math.max(1, Number(preferredPage) || 1);
  const items = Object.values(layout.items || {}).filter((item) => (Number(item.page) || 1) === pageNo);
  const y = items.length
    ? Math.max(...items.map((item) => (Number(item.y) || 0) + (Number(item.height) || 0))) + 6
    : pad;
  if (y + height <= page.heightMm - pad) return { page: pageNo, x: pad, y };
  return null;
}

function addLayoutItem(typeId = '') {
  activeCV = collect();
  activeCV.layoutMode = 'freeform';
  const layout = getFreeformLayout(activeCV);
  const selectedTypeId = typeId || el('itemsPanelType')?.value || el('layoutItemType')?.value || LAYOUT_ITEM_LIBRARY[0].id;
  const itemType = LAYOUT_ITEM_LIBRARY.find((item) => item.id === selectedTypeId) || LAYOUT_ITEM_LIBRARY[0];
  let page = Math.max(1, Math.min(Number(layout.pageCount) || 1, activeFreeformPage || 1));
  let position = nextFreeformInsertPosition(layout, page, itemType.width, itemType.height);
  if (!position) {
    layout.pageCount = Math.max(Number(layout.pageCount) || 1, page) + 1;
    page = layout.pageCount;
    position = nextFreeformInsertPosition(layout, page, itemType.width, itemType.height) || { page, x: 12, y: 12 };
  }
  const key = uniqueFreeformKey(layout.items, itemType.id);
  layout.items[key] = clampFreeformItem({
    x: position.x,
    y: position.y,
    width: itemType.width,
    height: itemType.height,
    fontSize: 9,
    page,
    label: itemType.label,
    kind: itemType.id,
    catalogVersion: FREEFORM_CATALOG_METADATA_VERSION,
    catalogTypeId: itemType.typeId || inferFreeformCatalogTypeId(itemType.id, itemType),
    catalogDesignId: itemType.designId || 'original',
    target: '',
    ...(itemType.structured ? structuredDefaults(itemType) : { html: itemType.html || '' }),
    custom: true,
    locked: false
  }, layout);
  activeFreeformItem = key;
  freeformSelectionVisible = true;
  activeFreeformPage = page;
  activeCV.layout = normalizeFreeformLayout(layout);
  activeCV.freeformLayoutDirty = true;
  renderDynamicEditor(activeCV);
  refreshPreview();
  setStatus(`Added ${itemType.typeName} · ${itemType.name}`);
}

function removeLayoutItem(key = activeFreeformItem) {
  activeCV = collect();
  activeCV.layoutMode = 'freeform';
  const layout = getFreeformLayout(activeCV);
  if (!layout.items[key]) return;
  if (!layout.items[key].custom) layout.removedKeys = [...new Set([...(layout.removedKeys || []), key])];
  delete layout.items[key];
  if (!Object.keys(layout.items).length) {
    const fallback = LAYOUT_ITEM_LIBRARY[0];
    layout.items.text = clampFreeformItem({
      x: 12,
      y: 12,
      width: fallback.width,
      height: fallback.height,
      fontSize: 9,
      page: Math.max(1, activeFreeformPage || 1),
      label: fallback.label,
      kind: fallback.id,
      ...(fallback.structured ? structuredDefaults(fallback) : { html: fallback.html || '' }),
      custom: true,
      locked: false
    }, layout);
  }
  activeFreeformItem = firstFreeformItemKey(layout);
  activeFreeformPage = layout.items[activeFreeformItem]?.page || 1;
  activeCV.layout = normalizeFreeformLayout(layout);
  activeCV.freeformLayoutDirty = true;
  renderDynamicEditor(activeCV);
  refreshPreview();
  setStatus('Removed layout item');
}

function pageMmFromPointer(page, clientX, clientY) {
  const rect = page.getBoundingClientRect();
  return {
    x: ((clientX - rect.left) / rect.width) * 210,
    y: ((clientY - rect.top) / rect.height) * 297
  };
}

function rememberFreeformPastePoint(event) {
  const page = event.target.closest?.('#livePreview .paper.editor-paper');
  if (!page || activeCV?.layoutMode !== 'freeform') return;
  const pages = [...document.querySelectorAll('#livePreview .paper.editor-paper')];
  const pageNo = Math.max(1, pages.indexOf(page) + 1 || activeFreeformPage || 1);
  const point = pageMmFromPointer(page, event.clientX, event.clientY);
  lastFreeformPastePoint = {
    page: pageNo,
    x: point.x,
    y: point.y,
    at: Date.now()
  };
  activeFreeformPage = pageNo;
  if (typeof syncBottomUtility === 'function') syncBottomUtility();
}

function pastePositionFromLastClick(layout, width, height) {
  if (!lastFreeformPastePoint) return null;
  if (freeformClipboardItem?.copiedAt && Number(lastFreeformPastePoint.at) < Number(freeformClipboardItem.copiedAt)) return null;
  const page = layout.page || { widthMm: 210, heightMm: 297 };
  const maxX = Math.max(0, (Number(page.widthMm) || 210) - width);
  const maxY = Math.max(0, (Number(page.heightMm) || 297) - height);
  const totalPages = Math.max(1, Number(layout.pageCount) || 1);
  return {
    page: Math.max(1, Math.min(totalPages, Number(lastFreeformPastePoint.page) || 1)),
    x: Math.max(0, Math.min(maxX, Number(lastFreeformPastePoint.x) || 0)),
    y: Math.max(0, Math.min(maxY, Number(lastFreeformPastePoint.y) || 0))
  };
}

function applyFreeformItemToNode(key, item) {
  document.querySelectorAll(`#livePreview [data-freeform-item="${CSS.escape(key)}"]`).forEach((node) => {
    node.style.setProperty('--ff-x', item.x);
    node.style.setProperty('--ff-y', item.y);
    node.style.setProperty('--ff-w', item.width);
    node.style.setProperty('--ff-h', item.height);
    node.style.setProperty('--ff-font', item.fontSize);
    ['title', 'subtitle', 'text'].forEach((role) => {
      const prop = structuredSizeRoleProp(role);
      const cssName = role === 'title' ? '--ff-title-font' : role === 'subtitle' ? '--ff-subtitle-font' : '--ff-text-font';
      const hasRoleSize = Boolean(item[prop]);
      node.classList.toggle(`freeform-has-${role}-size`, hasRoleSize);
      if (hasRoleSize) node.style.setProperty(cssName, item[prop]);
      else node.style.removeProperty(cssName);
    });
    if (item.fontFamily) node.style.setProperty('--ff-family', projectFontStack(item.fontFamily));
    else node.style.removeProperty('--ff-family');
    node.style.setProperty('--ff-align', ['left', 'center', 'right'].includes(item.textAlign) ? item.textAlign : 'left');
    node.dataset.freeformPage = String(item.page || 1);
    node.dataset.freeformLocked = item.locked ? 'true' : 'false';
  });
}

function finishFreeformChange(message = 'Freeform layout updated') {
  activeCV = collect();
  activeCV.freeformLayoutDirty = true;
  workStorage().setItem(STORAGE_KEY, JSON.stringify(activeCV));
  refreshPreview();
  setStatus(message);
}

function selectedFreeformNode(key = activeFreeformItem) {
  try {
    return document.querySelector(`#livePreview [data-freeform-item="${CSS.escape(key)}"]`);
  } catch (error) {
    return null;
  }
}

function renderedContentHeightMm(key = activeFreeformItem) {
  const node = selectedFreeformNode(key);
  const page = node?.closest('.paper.editor-paper');
  const content = node?.querySelector('.freeform-item-content');
  if (!node || !page || !content) return 10;
  // page.clientHeight and content.scrollHeight/offsetHeight are both unzoomed CSS pixels;
  // getBoundingClientRect() is scaled by ancestor CSS zoom (--editor-zoom) and would inflate height at zoom < 1.
  const unzoomedPageH = page.clientHeight || page.offsetHeight;
  const pxPerMm = (unzoomedPageH > 0 ? unzoomedPageH : page.getBoundingClientRect().height) / 297;
  const contentPx = Math.max(content.scrollHeight || 0, content.offsetHeight || 0);
  const chromePx = 4;
  return Math.max(10, (contentPx + chromePx) / pxPerMm);
}

function updateFreeformItem(key, nextItem, message) {
  if (!activeCV) return;
  const layout = getFreeformLayout(activeCV);
  layout.items[key] = clampFreeformItem(nextItem, layout);
  layout.pageCount = Math.max(Number(layout.pageCount) || 1, Number(layout.items[key].page) || 1);
  activeCV.layoutMode = 'freeform';
  activeCV.layout = layout;
  applyFreeformItemToNode(key, layout.items[key]);
  syncFreeformControls();
  finishFreeformChange(message);
}

function adjustSelectedFreeformSize(action) {
  activeCV = collect();
  activeCV.layoutMode = 'freeform';
  const layout = getFreeformLayout(activeCV);
  const key = activeFreeformItem;
  const current = layout.items[key] || layout.items[firstFreeformItemKey(layout)];
  let next = { ...current };
  if (action === 'freeform-wider') {
    next.width = current.width + 16;
    next.userSized = true;
    layout.items[key] = clampFreeformItem(next, layout);
    activeCV.layout = layout;
    applyFreeformItemToNode(key, layout.items[key]);
    next = { ...layout.items[key], height: Math.max(10, renderedContentHeightMm(key)), userSized: true };
  } else if (action === 'freeform-shorter') {
    next.height = Math.max(renderedContentHeightMm(key), current.height - 8);
    next.userSized = true;
  } else if (action === 'fit-freeform-text') {
    next.height = renderedContentHeightMm(key);
    next.userSized = true;
  }
  updateFreeformItem(key, next, action === 'freeform-wider' ? 'Made selected section wider' : action === 'freeform-shorter' ? 'Reduced selected section height' : 'Fitted selected section to text');
}

function renderTemplateTiles() {
  const root = el('templateTiles');
  if (!root) return;
  root.hidden = true;
  root.innerHTML = '';
}

function generatedDesignUsageMap() {
  const counts = new Map();
  if (typeof loadProjects !== 'function') return counts;
  loadProjects().forEach((project) => {
    if (project.generatedId) counts.set(project.generatedId, (counts.get(project.generatedId) || 0) + 2);
    (project.designHistory || []).forEach((item) => {
      if (item.generatedId) counts.set(item.generatedId, (counts.get(item.generatedId) || 0) + 1);
    });
  });
  return counts;
}

function mostUsedGeneratedDesigns(cv = activeCV || {}) {
  const counts = generatedDesignUsageMap();
  return visibleGeneratedDesigns()
    .map((design, index) => ({
      design,
      index,
      used: counts.get(design.id) || 0,
      fit: rankDesignForCV(design, cv)
    }))
    .sort((a, b) => b.used - a.used || b.fit - a.fit || a.index - b.index)
    .slice(0, 18);
}

function renderDesignPickerPreview(design, cv = activeCV || {}) {
  return `
    <span class="design-picker-shot" aria-hidden="true">
      <span class="design-mini-preview">
        <span class="design-mini-scaler">
          <span class="paper editor-paper generated-template design-${escapeHtml(design.id)} layout-${escapeHtml(design.layout)} style-${escapeHtml(design.style)} accent-${escapeHtml(design.accent)}" style="--gd-primary:${escapeHtml(design.primary)};--gd-secondary:${escapeHtml(design.secondary)};--gd-dark:${escapeHtml(design.dark)}">
            ${previewSafeCVHtml(renderCV(cv, 'generated'))}
          </span>
        </span>
      </span>
    </span>
  `;
}

function renderGeneratedDesignTiles() {
  const root = el('generatedDesignTiles');
  if (!root) return;
  const currentGenerated = workStorage().getItem('cv_generated_design') || '';
  const cv = collect();
  root.innerHTML = mostUsedGeneratedDesigns(cv).map(({ design, used }) => {
    const usage = used ? `${used} project use${used === 1 ? '' : 's'}` : `${design.atsSafe ? 'ATS' : 'Visual'} design`;
    return `
    <button class="design-picker-tile ${design.id === currentGenerated ? 'active' : ''}" type="button" data-generated-design="${escapeHtml(design.id)}" aria-label="${escapeHtml(`${design.name}, ${usage}`)}" title="${escapeHtml(`${design.name}, ${usage}`)}">
      ${renderDesignPickerPreview(design, cv)}
    </button>
  `;
  }).join('');
}

function renderDesignColorControls(generatedDesign, cv = collect()) {
  const locked = isExactLockedDesign(cv, generatedDesign);
  const settings = locked ? DEFAULT_STYLE_SETTINGS : getCurrentStyleSettings();
  const personalized = settings.variant === 'colored' && !locked;
  document.querySelectorAll('[data-style-variant]').forEach((button) => {
    const active = button.dataset.styleVariant === settings.variant;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    button.disabled = locked;
  });
  const font = el('styleFont');
  if (font) {
    font.value = settings.font;
    font.disabled = !personalized;
  }
  document.querySelectorAll('[data-action="reset-design-colors"]').forEach((button) => {
    button.disabled = !personalized;
  });
  const colors = getCurrentDesignColors(cv, generatedDesign);
  const fields = {
    primary: el('stylePrimaryColor'),
    secondary: el('styleSecondaryColor'),
    dark: el('styleDarkColor')
  };
  Object.entries(fields).forEach(([key, input]) => {
    if (input && input.value !== colors[key]) input.value = colors[key];
    if (input) input.disabled = !personalized;
  });
  syncLayoutToolbar(cv);
}

function syncLayoutToolbar(cv = activeCV || {}) {
  const isFreeform = cv.layoutMode === 'freeform';
  document.querySelectorAll('[data-layout-mode]').forEach((button) => {
    const active = button.dataset.layoutMode === (isFreeform ? 'freeform' : 'template');
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function cvComplexity(cv = {}) {
  return {
    skills: (cv.skills || []).length,
    experience: (cv.experience || []).length,
    projects: (cv.projects || []).length,
    education: (cv.education || []).length,
    extras: (cv.certifications || []).length + (cv.languages || []).length + (cv.links || []).length
  };
}

function rankDesignForCV(design, cv = {}) {
  const count = cvComplexity(cv);
  let score = 0;
  if (count.projects >= 3 && ['portfolio-strip', 'cards', 'compact-grid'].includes(design.layout)) score += 5;
  if (count.skills >= 5 && ['compact-grid', 'left-rail', 'right-rail'].includes(design.layout)) score += 3;
  if (count.experience >= 3 && ['timeline', 'single-column', 'portfolio-strip'].includes(design.layout)) score += 3;
  if (count.extras >= 4 && ['left-rail', 'right-rail', 'compact-grid'].includes(design.layout)) score += 2;
  if (design.style === 'compact' || design.layout === 'compact-grid') score += count.experience + count.projects > 6 ? 4 : 1;
  if (design.style === 'technical' && JSON.stringify(cv).toLowerCase().match(/spring|react|flutter|python|docker|api/)) score += 3;
  if (design.style === 'product' && count.projects >= 2) score += 2;
  if (design.atsSafe && count.experience >= 3) score += 1;
  if (design.id === workStorage().getItem('cv_generated_design')) score -= 100;
  return score;
}

function designMatchScore(design, cv = {}) {
  const score = Math.max(0, rankDesignForCV(design, cv));
  return Math.max(62, Math.min(98, 68 + score * 5));
}

function designReasonForCV(design, cv = {}) {
  const count = cvComplexity(cv);
  const text = JSON.stringify(cv).toLowerCase();
  if (count.projects >= 3 && ['portfolio-strip', 'cards', 'compact-grid'].includes(design.layout)) {
    return 'Good fit: highlights several projects clearly.';
  }
  if (count.experience + count.projects > 6 && (design.style === 'compact' || design.layout === 'compact-grid')) {
    return 'Good fit: keeps a long CV dense and readable.';
  }
  if (design.atsSafe && count.experience >= 3) {
    return 'Good fit: simple structure for recruiter screening.';
  }
  if (design.style === 'technical' && /spring|react|flutter|python|docker|api/.test(text)) {
    return 'Good fit: supports technical skills and tools.';
  }
  if (design.style === 'product' && count.projects >= 2) {
    return 'Good fit: gives projects stronger visual priority.';
  }
  if (count.extras >= 4 && ['left-rail', 'right-rail', 'compact-grid'].includes(design.layout)) {
    return 'Good fit: organizes languages, links, and extras.';
  }
  return design.atsSafe ? 'Good fit: clean and easy to scan.' : 'Good fit: adds visual presence without changing content.';
}

function normalizeHexColor(value, fallback = '#111827') {
  const text = String(value || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(text)) return text;
  if (/^#[0-9a-f]{3}$/i.test(text)) {
    return `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`;
  }
  return fallback;
}

function hexToRgb(value) {
  const hex = normalizeHexColor(value).slice(1);
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16)
  };
}

function rgbToHex({ r, g, b }) {
  return `#${[r, g, b].map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0')).join('')}`;
}

function mixColor(color, target, weight = 0.5) {
  const a = hexToRgb(color);
  const b = hexToRgb(target);
  return rgbToHex({
    r: a.r * (1 - weight) + b.r * weight,
    g: a.g * (1 - weight) + b.g * weight,
    b: a.b * (1 - weight) + b.b * weight
  });
}

function suggestedColorThemes(generatedDesign = getActiveGeneratedDesign(), cv = collect()) {
  if (isExactLockedDesign(cv, generatedDesign)) return [];
  const base = defaultDesignColors(cv, generatedDesign);
  const primary = normalizeHexColor(base.primary, '#2563eb');
  const secondary = normalizeHexColor(base.secondary, '#dbeafe');
  const dark = normalizeHexColor(base.dark, '#111827');
  return [
    {
      id: 'design-default-grade',
      filter: 'best',
      name: 'Design default',
      reason: 'Uses the colors from the selected design.',
      colors: { primary, secondary, dark }
    },
    {
      id: 'calm-recruiter-grade',
      filter: 'soft',
      name: 'Calm recruiter',
      reason: 'Keeps the layout quiet with a softer background grade.',
      colors: {
        primary: mixColor(primary, '#1f2937', 0.12),
        secondary: mixColor(secondary, '#ffffff', 0.62),
        dark
      }
    },
    {
      id: 'focused-technical-grade',
      filter: 'best',
      name: 'Focused technical',
      reason: 'Adds a crisp accent while keeping body text readable.',
      colors: {
        primary: mixColor(primary, '#000000', 0.18),
        secondary: mixColor(primary, '#ffffff', 0.86),
        dark: mixColor(dark, '#000000', 0.08)
      }
    },
    {
      id: 'strong-profile-grade',
      filter: 'strong',
      name: 'Strong profile',
      reason: 'Makes headings and section anchors more confident.',
      colors: {
        primary: mixColor(primary, '#000000', 0.3),
        secondary: mixColor(primary, '#ffffff', 0.78),
        dark: mixColor(dark, '#000000', 0.18)
      }
    },
    {
      id: 'soft-portfolio-grade',
      filter: 'soft',
      name: 'Soft portfolio',
      reason: 'Good when projects need presence without heavy borders.',
      colors: {
        primary: mixColor(primary, '#334155', 0.04),
        secondary: mixColor(secondary, '#f8fafc', 0.72),
        dark: mixColor(dark, '#334155', 0.1)
      }
    },
    {
      id: 'neutral-ats-grade',
      filter: 'neutral',
      name: 'Neutral ATS',
      reason: 'Turns the palette nearly monochrome for conservative screening.',
      colors: {
        primary: '#111827',
        secondary: '#f3f4f6',
        dark: '#111827'
      }
    }
  ];
}

function filteredThemesForInspector(generatedDesign = getActiveGeneratedDesign(), cv = collect()) {
  const themes = suggestedColorThemes(generatedDesign, cv);
  if (designInspectorFilter === 'best') return themes.slice(0, 4);
  return themes.filter((theme) => theme.filter === designInspectorFilter || theme.filter === 'best').slice(0, 4);
}

function activeDesignSummary(generatedDesign, cv) {
  const project = getCurrentProject();
  const pageCount = document.querySelectorAll('#livePreview .editor-paper').length || 1;
  const designName = generatedDesign ? generatedDesign.name : tname(cv.template);
  const designMeta = generatedDesign
    ? `${generatedDesign.atsSafe ? 'ATS friendly' : 'Visual'} / ${generatedDesign.layout}`
    : 'Built-in template';
  const personalized = !isExactLockedDesign(cv, generatedDesign) && getCurrentStyleSettings().variant === 'colored';
  const palette = getCurrentDesignColors(cv, generatedDesign);
  const colors = personalized
    ? `
      <span style="background:${escapeHtml(palette.primary)}"></span>
      <span style="background:${escapeHtml(palette.secondary)}"></span>
      <span style="background:${escapeHtml(palette.dark)}"></span>
    `
    : '';
  return `
    <div class="design-active-card">
      <div>
        <strong>${escapeHtml(designName)}</strong>
        <small>${escapeHtml(designMeta)} / ${personalized ? 'My colors' : 'Default look'} / ${pageCount} page${pageCount === 1 ? '' : 's'}</small>
      </div>
      ${colors ? `<div class="design-color-dots" aria-hidden="true">${colors}</div>` : ''}
    </div>
    <div class="inspector-meta-grid">
      <span><b>${isAdminStudio() ? 'Mode' : 'Project'}</b>${escapeHtml(isAdminStudio() ? 'Public example' : (project?.projectName || 'Session draft'))}</span>
      <span><b>CV</b>${escapeHtml(cv.title || cv.basics?.name || 'Untitled CV')}</span>
      ${cv.contentSourceTitle ? `<span><b>Content source</b>${escapeHtml(cv.contentSourceTitle)}</span>` : ''}
    </div>
  `;
}

function renderDesignRecommendations(cv = collect()) {
  const root = el('designInspectorRecommendations');
  if (!root) return;
  const generatedDesign = getActiveGeneratedDesign();
  const recommendations = filteredThemesForInspector(generatedDesign, cv);
  if (!recommendations.length) {
    root.innerHTML = '<div class="inspector-empty">This design is locked to match the uploaded CV exactly, so color suggestions are disabled.</div>';
    return;
  }
  root.innerHTML = recommendations.map((theme) => {
    const colors = theme.colors;
    return `
    <button class="design-rec-card theme-rec-card" type="button" data-design-theme="${escapeHtml(theme.id)}" data-primary="${escapeHtml(colors.primary)}" data-secondary="${escapeHtml(colors.secondary)}" data-dark="${escapeHtml(colors.dark)}" title="Apply these colors without changing the current design">
      <span class="design-rec-preview theme-rec-preview" style="--gd-primary:${escapeHtml(colors.primary)};--gd-secondary:${escapeHtml(colors.secondary)};--gd-dark:${escapeHtml(colors.dark)}">
        <i></i><i></i><i></i>
      </span>
      <span class="design-rec-copy">
        <strong>${escapeHtml(theme.name)}</strong>
        <small><b class="match-score">Color grade</b> / keeps current design</small>
        <small class="design-rec-reason" data-design-reason="${escapeHtml(theme.reason)}">${escapeHtml(theme.reason)}</small>
      </span>
    </button>
  `;
  }).join('');
}

function renderDesignHistoryPanel() {
  const root = el('designHistoryPanel');
  if (!root) return;
  root.innerHTML = `
    <div class="inspector-empty">Templates and color controls change the whole CV. To choose a design for one section, open Layers → Assets and select a section type such as Experience or Education.</div>
  `;
}

function hasCvContentForSlot(cv = {}, slot = '') {
  const b = cv.basics || {};
  if (slot === 'basics') {
    return ['name', 'headline', 'email', 'phone', 'address', 'image', 'github', 'linkedin', 'portfolio'].some((key) => hasContent(b[key]));
  }
  if (slot === 'profile') return hasContent(cv.profile);
  if (slot === 'skills') return (cv.skills || []).some((group) => hasContent(group.category) || (group.items || []).some(hasContent));
  if (slot === 'experience') return (cv.experience || []).some((item) => hasContent(item.role) || hasContent(item.company) || hasContent(item.summary) || (item.bullets || []).some(hasContent));
  if (slot === 'projects') return (cv.projects || []).some((item) => hasContent(item.title) || hasContent(item.description) || (item.stack || []).some(hasContent));
  if (slot === 'education') return (cv.education || []).some((item) => hasContent(item.institution) || hasContent(item.degree) || hasContent(item.field));
  if (slot === 'certifications') return (cv.certifications || []).some((item) => hasContent(item.title));
  if (slot === 'languages') return (cv.languages || []).some((item) => hasContent(item.name) || hasContent(item.level));
  if (slot === 'interests') return (cv.interests || []).some(hasContent);
  if (slot === 'volunteering') return (cv.volunteering || []).some(hasContent);
  if (slot === 'links') return (cv.links || []).some(hasContent);
  if (slot === 'extras') {
    return ['certifications', 'languages'].some((key) => (cv[key] || []).length)
      || ['interests', 'volunteering', 'links'].some((key) => (cv[key] || []).some(hasContent));
  }
  return false;
}

function layoutSlotMatches(item = {}, slot = '') {
  const text = `${item.catalogTypeId || ''} ${item.kind || ''} ${item.target || ''} ${item.title || ''} ${item.label || ''}`.toLowerCase();
  const keywords = {
    basics: ['basics', 'blockbasics', 'header', 'contact', 'identity', 'identite', 'identity', 'name'],
    profile: ['profile', 'profil', 'summary'],
    skills: ['skills', 'skill', 'competence', 'skill', 'competences', 'skills'],
    experience: ['experience', 'experience', 'work', 'emploi', 'poste'],
    projects: ['projects', 'project', 'projet', 'projets', 'portfolio'],
    education: ['education', 'formation', 'etude', 'education', 'diplome', 'degree'],
    certifications: ['extras', 'certification', 'credentials'],
    languages: ['extras', 'language', 'langue'],
    interests: ['extras', 'interest', 'hobby', 'loisir'],
    volunteering: ['extras', 'volunteer', 'volunteering', 'associative', 'benevolat'],
    links: ['extras', 'links', 'link', 'lien', 'site', 'portfolio'],
    extras: ['extras', 'certification', 'language', 'langue', 'links', 'lien', 'site', 'interest', 'interest', 'associative']
  };
  return (keywords[slot] || [slot]).some((keyword) => text.includes(keyword));
}

function layoutHasSlotForContent(cv = {}, slot = '') {
  if (cv.layoutMode !== 'freeform') return true;
  const layout = getFreeformLayout(cv);
  return Object.values(layout.items || {}).some((item) => layoutSlotMatches(item, slot));
}

function unplacedContentWarnings(cv = collect()) {
  if (cv.layoutMode !== 'freeform') return [];
  const labels = {
    basics: 'Basics',
    profile: 'Profile',
    skills: 'Skills',
    experience: 'Experience',
    projects: 'Projects',
    education: 'Education',
    extras: 'Extras'
  };
  const targets = {
    basics: 'blockBasics',
    profile: 'profile',
    skills: 'blockSkills',
    experience: 'blockExperience',
    projects: 'blockProjects',
    education: 'blockEducation',
    extras: 'blockExtras'
  };
  return Object.keys(labels)
    .filter((slot) => hasCvContentForSlot(cv, slot) && !layoutHasSlotForContent(cv, slot))
    .map((slot) => ({
      target: targets[slot],
      label: labels[slot],
      fix: `${labels[slot]} content has no item slot in this design`
    }));
}

function renderAdminUnplacedWarnings(cv = collect()) {
  const root = el('adminUnplacedWarnings');
  if (!root) return;
  const warnings = (isAdminStudio() && cv.contentSourceId) ? unplacedContentWarnings(cv) : [];
  root.hidden = !warnings.length;
  if (!warnings.length) {
    root.innerHTML = '';
    return;
  }
  root.innerHTML = `
    <div class="admin-unplaced-head">
      <strong>Unplaced resume content</strong>
      <small>${escapeHtml(cv.contentSourceTitle || 'Selected resume example')}</small>
    </div>
    <p>This design has no item slot for the content below. Add a matching item from Items or rename an existing item so it maps to that section.</p>
    <div class="content-warning-list">
      ${warnings.map((item) => `<button type="button" data-focus-target="${escapeHtml(item.target)}">${escapeHtml(item.fix)}</button>`).join('')}
    </div>
  `;
}

function renderDataInspector(cv = collect(), generatedDesign = getActiveGeneratedDesign()) {
  const root = el('dataInspectorPanel');
  if (!root) return;
  const project = getCurrentProject();
  root.innerHTML = `
    <div class="inspector-meta-grid data-state-grid">
      <span><b>Storage</b>${isAdminStudio() ? 'Admin library' : (isAuthenticated() ? 'Account' : 'Session')}</span>
      <span><b>Project id</b>${escapeHtml(project?.id || 'Not saved')}</span>
      <span><b>CV id</b>${escapeHtml(cv.id || 'Not saved')}</span>
      <span><b>Design id</b>${escapeHtml(generatedDesign?.id || cv.template || 'None')}</span>
      <span><b>Updated</b>${project?.updatedAt ? escapeHtml(new Date(project.updatedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })) : 'Current session'}</span>
    </div>
    <div class="inspector-action-stack">
      <button class="btn full" type="button" data-studio-action="export-current-json">Copy current resume data</button>
      <button class="btn full" type="button" data-studio-action="download-backup">Download backup file</button>
    </div>
  `;
}

function renderInspectorPanels(cv = collect(), generatedDesign = getActiveGeneratedDesign()) {
  document.querySelectorAll('[data-theme-filter]').forEach((button) => {
    button.classList.toggle('active', button.dataset.themeFilter === designInspectorFilter);
  });
  const summary = el('designInspectorSummary');
  if (summary) summary.innerHTML = activeDesignSummary(generatedDesign, cv);
  renderDesignRecommendations(cv);
  renderDesignHistoryPanel();
  renderAdminUnplacedWarnings(cv);
  renderDataInspector(cv, generatedDesign);
}

function renderCanvasWarnings(cv = collect()) {
  document.querySelectorAll('.paper-warning-layer').forEach((node) => node.remove());
}

function refreshPreview(options = {}) {
  const cv = collect();
  refreshFreeformLayoutContent(cv);
  activeCV = cv;
  workStorage().setItem(TEMPLATE_KEY, cv.template);
  workStorage().setItem(STORAGE_KEY, JSON.stringify(cv));
  const preview = el('livePreview');
  preview.removeAttribute('style');
  const generatedDesign = getActiveGeneratedDesign();
  renderPreviewPages(preview, cv, generatedDesign);
  if (!activeContentSection) {
    const overview = el('dynamicEditor')?.querySelector('[data-content-overview]');
    if (overview && !overview.hidden) overview.innerHTML = renderContentOverviewMarkup(cv);
  }
  renderCanvasWarnings(cv);
  if (typeof enableInlineCanvasEditing === 'function') enableInlineCanvasEditing();
  const designName = generatedDesign ? generatedDesign.name : tname(cv.template);
  syncProjectNameField(cv, designName, generatedDesign?.id || '');
  const documentTitle = String(cv.title || cv.basics?.name || 'Untitled CV').trim();
  const pageCount = document.querySelectorAll('#livePreview .paper.editor-paper').length || 1;
  el('canvasStatus').textContent = documentTitle;
  el('canvasStatus').title = `${designName} · ${pageCount} A4 page${pageCount === 1 ? '' : 's'}`;
  if (!isAdminStudio()) saveProjectProgress(cv, designName, generatedDesign?.id || '', false);
  if (!isAuthenticated() || editorStartupRoute.sessionDraft) initializeGuestDraftBanner();
  renderProjectProgress();
  renderTemplateTiles();
  renderGeneratedDesignTiles();
  renderDesignColorControls(generatedDesign, cv);
  renderInspectorPanels(cv, generatedDesign);
  if (typeof window.syncStudioInspector === 'function') window.syncStudioInspector();
  syncBottomUtility();
  syncRoute(cv);
  if (options.autosave === false) {
    clearTimeout(autosaveTimer);
    autosaveTimer = 0;
  } else {
    scheduleAutosave(cv, designName, generatedDesign?.id || '');
  }
}

async function fillEditor(cv) {
  clearTimeout(autosaveTimer);
  activeContentSection = '';
  activeCV = applyAlwaysEditMode(clone(cv));
  renderDynamicEditor(activeCV);
  await renderCvSelector();
  await renderContentExampleSelector();
  refreshPreview({ autosave: false });
}

async function loadContentExample(cvId) {
  const current = collect();
  const generatedId = workStorage().getItem('cv_generated_design') || '';
  const template = getCurrentTemplateId(current);
  const styleSettings = getCurrentStyleSettings();
  const oldGeneratedDesign = getActiveGeneratedDesign();
  const colors = styleSettings.variant === 'colored' ? getCurrentDesignColors(current, oldGeneratedDesign) : {};
  const source = await getCVById(cvId);
  const next = mergeContentIntoCurrentDesign(source, current, {
    preserveIdentity: isAdminStudio(),
    lockLayoutSlots: isAdminStudio() || Boolean(current.lockLayoutSlots)
  });
  if (!isAdminStudio()) {
    next.id = source.id || next.id;
    next.title = source.title || source.basics?.name || next.title;
  }
  activeCV = next;
  workStorage().setItem(TEMPLATE_KEY, template);
  workStorage().setItem(STORAGE_KEY, JSON.stringify(next));
  if (generatedId) workStorage().setItem('cv_generated_design', generatedId);
  else workStorage().removeItem('cv_generated_design');

  setCurrentStyleSettings(styleSettings);
  if (styleSettings.variant === 'colored') {
    setCurrentDesignColors(colors, next, getActiveGeneratedDesign());
    setCurrentStyleSettings(styleSettings);
  }

  const designName = generatedId ? designLabel(template, generatedId) : tname(template);
  if (!isAdminStudio()) {
    upsertWorkingProject(next, {
      projectName: defaultProjectName(next),
      designName,
      template,
      generatedId,
      designColors: colors,
      styleSettings
    });
  }
  await fillEditor(next);
  setStatus(isAdminStudio()
    ? `Loaded "${source.title || source.basics?.name}" content into this public design`
    : `Loaded content example "${source.title || source.basics?.name}" and kept "${designName}"`);
}

async function saveFromEditor() {
  clearTimeout(autosaveTimer);
  autosaveTimer = 0;
  const snapshot = collect();
  try {
    activeCV = await persistAdminSave(snapshot, { throwOnError: true });
  } catch (error) {
    console.warn('Unable to save CV from editor', error);
    setStatus(`Could not save "${snapshot.title || 'this CV'}": ${error.message || 'Please try again.'}`);
    return;
  }
  if (!isAdminStudio()) {
    const generatedId = activeCV.generatedDesignId || workStorage().getItem('cv_generated_design') || '';
    const designName = generatedId ? designLabel(activeCV.template, generatedId) : tname(activeCV.template);
    const project = saveProjectProgress(activeCV, designName, generatedId, false);
    let accountSaveSucceeded = true;
    if (project && isAuthenticated()) accountSaveSucceeded = Boolean(await saveProjectToServer(project));
    renderProjectProgress();
    if (!accountSaveSucceeded) {
      await renderCvSelector();
      setStatus(`Saved locally, but account sync failed for "${activeCV.title}". Retry saving when your connection is restored.`);
      return;
    }
  }
  await renderCvSelector();
  const adminSavedMessage = typeof isPrivatePersonalCv === 'function' && isPrivatePersonalCv(activeCV)
    ? `Saved personal CV "${activeCV.title}"`
    : `Published public example "${activeCV.title}"`;
  setStatus(isAdminStudio() ? adminSavedMessage : `Saved "${activeCV.title}"`);
  refreshPreview({ autosave: false });
}

async function exportPdfFromEditor() {
  const preview = el('livePreview');
  if (!preview?.querySelector('.paper.editor-paper')) {
    setStatus('The CV preview is not ready to export yet');
    return;
  }
  setStatus('Preparing your CV PDF');
  clearFreeformSelection();
  document.activeElement?.blur?.();
  const body = document.body;
  const wasMobileEditMode = body.classList.contains('studio-mobile-edit-mode');
  const wasMobilePreviewMode = body.classList.contains('studio-mobile-preview-mode');
  body.classList.remove('studio-mobile-edit-mode', 'studio-mobile-preview-mode');
  const originalTitle = document.title;
  document.title = slugify(activeCV?.title || activeCV?.basics?.name || 'cv');
  body.classList.add('cv-print-export');
  let cleanupTimer = 0;
  const restoreAfterPrint = () => {
    if (cleanupTimer) clearTimeout(cleanupTimer);
    window.removeEventListener('afterprint', restoreAfterPrint);
    body.classList.remove('cv-print-export');
    if (wasMobileEditMode) body.classList.add('studio-mobile-edit-mode');
    if (wasMobilePreviewMode) body.classList.add('studio-mobile-preview-mode');
    document.title = originalTitle;
  };
  window.addEventListener('afterprint', restoreAfterPrint, { once: true });
  cleanupTimer = setTimeout(restoreAfterPrint, 300000);
  requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
}

async function newCVRecord() {
  setCurrentProjectId('');
  workStorage().removeItem('cv_generated_design');
  activeCV = await createBlankCV();
  if (!isAdminStudio()) {
    upsertWorkingProject(activeCV, {
      projectName: defaultProjectName(activeCV),
      designName: tname(activeCV.template),
      template: activeCV.template,
      generatedId: '',
      createdFromScratch: true
    });
  } else {
    activeCV = await persistAdminSave(stampCvDesignMetadata(activeCV)).catch(() => activeCV);
  }
  await fillEditor(activeCV);
  setStatus(isAdminStudio() ? 'Created a new public CV example' : 'Created a new resume');
}

async function duplicateCVRecord() {
  await saveFromEditor();
  setCurrentProjectId('');
  workStorage().removeItem('cv_generated_design');
  activeCV = await duplicateCurrentCV();
  if (!isAdminStudio()) {
    upsertWorkingProject(activeCV, {
      projectName: defaultProjectName(activeCV),
      designName: tname(activeCV.template),
      template: activeCV.template,
      generatedId: ''
    });
  } else {
    activeCV = await persistAdminSave(stampCvDesignMetadata(activeCV)).catch(() => activeCV);
  }
  await fillEditor(activeCV);
  setStatus(isAdminStudio() ? 'Duplicated as a public CV example' : 'Duplicated the current resume');
}

async function deleteCVRecord() {
  const current = collect();
  const ok = await uiConfirm(`“${current.title || current.basics?.name || 'Untitled resume'}” will be removed from your resume list.`, { title: 'Delete this resume?', okLabel: 'Delete resume' });
  if (!ok) return;
  try {
    activeCV = await deleteCurrentCV();
    await fillEditor(activeCV);
    setStatus(isAdminStudio() ? 'Removed that public CV example' : 'Deleted the previous resume');
  } catch (error) {
    setStatus(`Unable to delete this resume: ${error.message || 'Please try again.'}`);
  }
}

function removeCollectionItemFromFreeformLayout(cv, collectionName, index) {
  if (!cv?.layout?.items) return null;
  const parser = typeof DOMParser !== 'undefined' ? new DOMParser() : null;
  let affectedKey = null;
  index = Number(index);
  Object.keys(cv.layout.items).forEach((key) => {
    const item = cv.layout.items[key];
    if (!item?.html || !item.html.includes(`data-reorder-collection="${collectionName}"`)) return;
    if (parser) {
      const doc = parser.parseFromString(`<div>${item.html}</div>`, 'text/html');
      const container = doc.body.firstElementChild;
      if (!container) return;
      const targetNode = container.querySelector(`[data-reorder-collection="${collectionName}"][data-reorder-index="${index}"]`);
      if (targetNode) {
        affectedKey = key;
        const parentLi = targetNode.closest('li');
        if (parentLi && parentLi.parentElement?.children.length > 0 && parentLi.parentElement.contains(targetNode)) {
          parentLi.remove();
        } else {
          targetNode.remove();
        }
        const remaining = container.querySelectorAll(`[data-reorder-collection="${collectionName}"]`);
        remaining.forEach((node, newIdx) => {
          node.setAttribute('data-reorder-index', String(newIdx));
          const btn = node.querySelector('[data-action="remove-collection-item"]');
          if (btn) {
            btn.setAttribute('data-index', String(newIdx));
            btn.dataset.index = String(newIdx);
          }
        });
        item.html = container.innerHTML;
        cv.layout.items[key] = item;
        cv.freeformLayoutDirty = true;
      }
    }
  });
  return affectedKey;
}

function reorderCollectionItemInFreeformLayout(cv, collectionName, fromIndex, toIndex) {
  if (!cv?.layout?.items) return;
  const parser = typeof DOMParser !== 'undefined' ? new DOMParser() : null;
  if (!parser) return;
  fromIndex = Number(fromIndex);
  toIndex = Number(toIndex);
  Object.keys(cv.layout.items).forEach((key) => {
    const item = cv.layout.items[key];
    if (!item?.html || !item.html.includes(`data-reorder-collection="${collectionName}"`)) return;
    const doc = parser.parseFromString(`<div>${item.html}</div>`, 'text/html');
    const container = doc.body.firstElementChild;
    if (!container) return;
    const nodes = Array.from(container.querySelectorAll(`[data-reorder-collection="${collectionName}"]`));
    if (nodes.length <= 1 || fromIndex < 0 || fromIndex >= nodes.length) return;
    const targetNode = nodes[fromIndex];
    const moveItem = targetNode.closest('li') || targetNode;
    const parent = moveItem.parentNode;
    if (!parent) return;

    parent.removeChild(moveItem);
    const updatedNodes = Array.from(container.querySelectorAll(`[data-reorder-collection="${collectionName}"]`));
    const targetTo = Math.max(0, Math.min(toIndex, updatedNodes.length));
    const refNode = updatedNodes[targetTo] ? (updatedNodes[targetTo].closest('li') || updatedNodes[targetTo]) : null;
    if (refNode && refNode.parentNode === parent) {
      parent.insertBefore(moveItem, refNode);
    } else {
      parent.appendChild(moveItem);
    }

    const remaining = container.querySelectorAll(`[data-reorder-collection="${collectionName}"]`);
    remaining.forEach((node, newIdx) => {
      node.setAttribute('data-reorder-index', String(newIdx));
      const btn = node.querySelector('[data-action="remove-collection-item"]');
      if (btn) {
        btn.setAttribute('data-index', String(newIdx));
        btn.dataset.index = String(newIdx);
      }
    });
    item.html = container.innerHTML;
    cv.layout.items[key] = item;
    cv.freeformLayoutDirty = true;
  });
}

function removeCollectionItem(collectionName, index) {
  activeCV = collect();
  index = Number(index);
  pushStudioUndoSnapshot();
  if (Array.isArray(activeCV[collectionName]) && index >= 0 && index < activeCV[collectionName].length) {
    activeCV[collectionName].splice(index, 1);
  }
  const affectedKey = removeCollectionItemFromFreeformLayout(activeCV, collectionName, index);
  renderDynamicEditor(activeCV);
  refreshPreview({ autosave: false });
  if (affectedKey && typeof autoFitFreeformItemContent === 'function') {
    autoFitFreeformItemContent(affectedKey, { preserveWidth: true, autosave: false });
  }
  persistAdminSave(activeCV).then((saved) => {
    if (saved && activeCV?.id === saved.id && !workStorage().getItem(ADMIN_PENDING_SAVE_KEY)) activeCV = saved;
  }).catch((error) => console.warn('Autosave error', error));
  setStatus(`Removed ${collectionLabel(collectionName)}`);
  return true;
}

function mutateCollection(collectionName, action, index) {
  activeCV = collect();
  activeCV[collectionName] = activeCV[collectionName] || [];
  if (action === 'add') {
    pushStudioUndoSnapshot();
    const empty = {
      skills: { category: 'New group', items: [] },
      experience: { role: '', company: '', location: '', start: '', end: '', summary: '', bullets: [] },
      projects: { title: '', year: '', description: '', stack: [], link: '' },
      education: { institution: '', degree: '', field: '', location: '', date: '' },
      certifications: { title: '' },
      languages: { name: '', level: '' }
    }[collectionName];
    activeCV[collectionName].push(empty);
  } else {
    activeCV[collectionName].splice(index, 1);
    removeCollectionItemFromFreeformLayout(activeCV, collectionName, index);
  }
  renderDynamicEditor(activeCV);
  refreshPreview();
  if (action === 'add') {
    const blockId = collectionName === 'certifications'
      ? 'blockExtras'
      : `block${collectionName[0].toUpperCase()}${collectionName.slice(1)}`;
    window.cvbuildrOpenFormSection?.(blockId);
    const cardClasses = { skills: '.skill-card', experience: '.experience-card', projects: '.project-card', education: '.education-card', certifications: '.certification-card', languages: '.language-card' };
    setTimeout(() => {
      const block = el(blockId);
      const cardSelector = cardClasses[collectionName] || '.editor-card';
      const field = block?.querySelector(`${cardSelector}:last-of-type input:not([type="hidden"]), ${cardSelector}:last-of-type textarea`);
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 80);
  }
}

document.addEventListener('click', (event) => {
  const close = event.target.closest('[data-picker-close]');
  if (close) {
    close.closest('dialog')?.close();
    return;
  }
  const choice = event.target.closest('[data-add-cv-item]');
  if (choice) {
    el('collectionItemPickerDialog')?.close();
    mutateCollection(choice.dataset.addCvItem, 'add');
    return;
  }
  ['collectionItemPickerDialog', 'layoutItemPickerDialog'].forEach((id) => {
    const dialog = el(id);
    if (dialog && event.target === dialog) dialog.close();
  });
});

function collectionLabel(collectionName) {
  return ({
    skills: 'skill group',
    experience: 'experience item',
    projects: 'project',
    education: 'education item',
    certifications: 'certification',
    languages: 'language',
    interests: 'interest',
    volunteering: 'volunteering item',
    links: 'link'
  })[collectionName] || 'item';
}

function reorderCollection(collectionName, fromIndex, toIndex) {
  activeCV = collect();
  const items = activeCV[collectionName];
  if (!Array.isArray(items) || items.length < 2) return false;
  const from = Number(fromIndex);
  let to = Number(toIndex);
  if (!Number.isInteger(from) || !Number.isInteger(to)) return false;
  if (from < 0 || from >= items.length) return false;
  to = Math.max(0, Math.min(to, items.length - 1));
  if (from === to) return false;

  const [moved] = items.splice(from, 1);
  items.splice(to, 0, moved);
  reorderCollectionItemInFreeformLayout(activeCV, collectionName, from, to);
  renderDynamicEditor(activeCV);
  refreshPreview({ autosave: false });
  persistAdminSave(activeCV).then((saved) => {
    if (saved && activeCV?.id === saved.id && !workStorage().getItem(ADMIN_PENDING_SAVE_KEY)) activeCV = saved;
  }).catch((error) => console.warn('Unable to autosave reordered CV', error));
  setStatus(`Moved ${collectionLabel(collectionName)} to position ${to + 1}`);
  return true;
}

function getReorderTarget(node) {
  return node?.closest?.('[data-reorder-collection]');
}

function isReorderBlocked(node) {
  if (node?.closest?.('.freeform-drag-handle')) return false;
  return Boolean(
    node?.isContentEditable
    || node?.closest?.('input, textarea, select, button, a, [contenteditable], .inline-canvas-editable, #canvasTypographyToolbar, .canvas-typography-toolbar')
  );
}

function markReorderTarget(target, clientY) {
  const rect = target.getBoundingClientRect();
  const after = clientY > rect.top + rect.height / 2;
  document.querySelectorAll('.reorder-over, .reorder-after').forEach((node) => {
    if (node !== target) node.classList.remove('reorder-over', 'reorder-after');
  });
  target.classList.add('reorder-over');
  target.classList.toggle('reorder-after', after);
  return after;
}

function applyReorderDrop(collectionName, fromIndex, target, clientY) {
  const baseIndex = Number(target?.dataset?.reorderIndex);
  if (!Number.isInteger(baseIndex)) return false;
  const after = markReorderTarget(target, clientY);
  let toIndex = baseIndex + (after ? 1 : 0);
  if (fromIndex < toIndex) toIndex -= 1;
  return reorderCollection(collectionName, fromIndex, toIndex);
}

function clearReorderState() {
  const activePointer = pointerReorder;
  if (activePointer?.source?.releasePointerCapture && activePointer.pointerId != null) {
    try {
      activePointer.source.releasePointerCapture(activePointer.pointerId);
    } catch (error) {
      // Pointer capture can already be released by the browser at pointerup.
    }
  }
  document.querySelectorAll('.reorder-dragging, .reorder-over, .reorder-after').forEach((node) => {
    node.classList.remove('reorder-dragging', 'reorder-over', 'reorder-after');
  });
  dragState = null;
  pointerReorder = null;
}

function setTemplate(templateId) {
  workStorage().removeItem('cv_generated_design');
  activeCV = collect();
  activeCV.template = templateId;
  activeCV.layoutMode = 'freeform';
  activeCV.freeformLayoutDirty = activeCV.freeformLayoutDirty || false;
  activeCV.freeformLayoutInitializedFor = activeCV.freeformLayoutInitializedFor || '';
  workStorage().setItem(TEMPLATE_KEY, templateId);
  workStorage().setItem(STORAGE_KEY, JSON.stringify(activeCV));
  refreshPreview();
}

function setGeneratedDesign(designId) {
  workStorage().setItem('cv_generated_design', designId);
  activeCV = collect();
  activeCV.layoutMode = 'freeform';
  activeCV.freeformLayoutDirty = activeCV.freeformLayoutDirty || false;
  activeCV.freeformLayoutInitializedFor = activeCV.freeformLayoutInitializedFor || '';
  workStorage().setItem(STORAGE_KEY, JSON.stringify(activeCV));
  refreshPreview();
  const design = getActiveGeneratedDesign();
  setStatus(isAdminStudio()
    ? `Changed public example design to "${design?.name || designId}"`
    : `Changed current project to "${design?.name || designId}"`);
}

async function dropCurrentProject() {
  if (isAdminStudio()) {
    setStatus('Admin Studio publishes examples; there is no project to drop.');
    return;
  }
  const project = getCurrentProject();
  if (!project) {
    setStatus('No saved draft is selected');
    return;
  }
  const ok = await uiConfirm(`The resume stays in your list; only the saved draft “${project.projectName}” is removed.`, { title: 'Drop this draft?', okLabel: 'Drop draft' });
  if (!ok) return;
  try {
    await deleteProject(project.id);
    setStatus(`Dropped draft "${project.projectName}"`);
    location.href = 'projects.html';
  } catch (error) {
    setStatus(`Unable to drop draft: ${error.message || 'Please try again.'}`);
  }
}

function runJobMatch() {
  const panel = el('jobMatchPanel');
  const text = el('jobText');
  if (!panel || !text) {
    setStatus('AI job fit is planned for the next update');
    return;
  }
  panel.innerHTML = renderJobMatch(matchJob(collect(), text.value));
}

async function exportCurrentJSON() {
  el('jsonBox').value = JSON.stringify(collect(), null, 2);
  setStatus('Current resume data copied to the backup box');
}

async function exportAllJSON() {
  await saveFromEditor();
  el('jsonBox').value = await exportLibraryJSON();
  setStatus('All resume data copied to the backup box');
}

async function downloadAllJSON() {
  await saveFromEditor();
  downloadText('cv_library.updated.json', await exportLibraryJSON());
  setStatus('Downloaded the resume backup file');
}

async function importJSON() {
  const text = String(el('jsonBox')?.value || '').trim();
  if (!text) { setStatus('Paste a CV or library backup before importing.'); return false; }
  if (text.length > 5_000_000) { setStatus('Import failed: backup files are limited to 5 MB.'); return false; }
  try {
    let parsed;
    try { parsed = JSON.parse(text); } catch (_) { throw new Error('The backup is not valid JSON. Check the file and try again.'); }
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.cvs)) {
      activeCV = await importLibraryJSON(text);
    } else {
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !parsed.basics || typeof parsed.basics !== 'object' || !String(parsed.basics.name || '').trim()) {
        throw new Error('A single-CV backup must contain a basics section and candidate name.');
      }
      const imported = normalizeCV(parsed);
      const existing = await loadLibrary();
      imported.id = uniqueId(`${imported.id || imported.title}-import`, existing.cvs);
      imported.title = `${imported.title || imported.basics.name || 'Imported CV'} (Imported)`;
      Object.values(imported.layout?.items || {}).forEach((item) => {
        if (item && typeof item.html === 'string' && typeof sanitizeCvMarkup === 'function') item.html = sanitizeCvMarkup(item.html);
      });
      activeCV = await saveCurrentCV(imported);
    }
    await fillEditor(activeCV);
    if (!isAdminStudio()) await saveFromEditor();
    setStatus('Backup imported successfully. Review the CV before continuing.');
    return true;
  } catch (error) {
    setStatus(`Import failed: ${error.message || 'Unknown error.'}`);
    return false;
  }
}

async function reloadLibraryFile() {
  const ok = await uiConfirm('The example CVs saved in this browser will be replaced with the original versions. Your own resumes are kept separately.', { title: 'Restore the original examples?', okLabel: 'Restore examples' });
  if (!ok) return;
  activeCV = await resetLibraryFromFile();
  await fillEditor(activeCV);
  setStatus('Restored the bundled resume examples');
}

function setStudioTab(tab) {
  document.querySelectorAll('[data-studio-tab]').forEach((button) => {
    const active = button.dataset.studioTab === tab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  document.querySelectorAll('.studio-tab').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `studioTab${tab[0].toUpperCase()}${tab.slice(1)}`);
  });
  document.querySelectorAll('[data-inspector-panel]').forEach((panel) => {
    panel.classList.toggle('active', panel.dataset.inspectorPanel === tab);
  });
  renderInspectorPanels();
  if (tab === 'items' && typeof renderItemManagerPanel === 'function') renderItemManagerPanel();
}

function setZoom(value, options = {}) {
  const numeric = Math.max(30, Math.min(150, Number(value) || 100));
  if (!options.autoFit) studioZoomWasManuallySet = true;
  document.querySelector('.studio-canvas')?.style.setProperty('--editor-zoom', numeric / 100);
  document.querySelectorAll('[data-zoom]').forEach((button) => {
    button.classList.toggle('active', button.dataset.zoom === String(numeric));
  });
  const slider = document.getElementById('bottomZoomSlider');
  const label = document.getElementById('bottomZoomValue');
  if (slider && document.activeElement !== slider) slider.value = String(numeric);
  if (label) label.textContent = `${numeric}%`;
}

function fitCanvasToStage() {
  if (studioZoomWasManuallySet) return;
  const stage = document.querySelector('.canvas-stage');
  if (!stage) return;
  const styles = getComputedStyle(stage);
  const paddingX = (parseFloat(styles.paddingLeft) || 0) + (parseFloat(styles.paddingRight) || 0);
  const paddingY = (parseFloat(styles.paddingTop) || 0) + (parseFloat(styles.paddingBottom) || 0);
  const availableWidth = Math.max(220, stage.clientWidth - paddingX - 28);
  const availableHeight = Math.max(260, stage.clientHeight - paddingY - 34);
  const pageWidth = 210 * 96 / 25.4;
  const pageHeight = 297 * 96 / 25.4;
  // Fit the whole A4 sheet in both axes, as in the supplied desktop reference.
  // Users can still zoom manually from the dock after the initial fit.
  const scale = Math.min(availableWidth / pageWidth, availableHeight / pageHeight, 1);
  const percent = Math.max(30, Math.min(100, Math.floor((scale * 100) / 5) * 5));
  setZoom(percent, { autoFit: true });
}

document.addEventListener('input', (event) => {
  if (event.target.id === 'photo') event.target.dataset.photoCleared = 'false';
  if (event.target.id === 'cvTitle') {
    refreshPreview();
    return;
  }
  if (event.target.id === 'selectedItemFontSize') {
    const layout = getFreeformLayout(activeCV || {});
    const item = layout.items[activeFreeformItem] || {};
    updateSelectedItemTypography({ fontSize: event.target.value }, `${structuredSizeRoleLabel(activeStructuredSizeRole, item)} updated`);
    return;
  }
  if (event.target.matches?.('.communal-title-size-input, [id="communalTitleSize"]')) {
    setActiveStructuredSizeRole('title');
    updateSelectedItemTypography({ fontSize: event.target.value }, 'Titles size (all) updated');
    return;
  }
  if (event.target.matches?.('.communal-subtitle-size-input, [id="communalSubtitleSize"]')) {
    setActiveStructuredSizeRole('subtitle');
    updateSelectedItemTypography({ fontSize: event.target.value }, 'Subtitles size (all) updated');
    return;
  }
  if (event.target.matches?.('.communal-text-size-input, [id="communalTextSize"]')) {
    setActiveStructuredSizeRole('text');
    updateSelectedItemTypography({ fontSize: event.target.value }, 'Text size (all) updated');
    return;
  }
  if (event.target.matches('[data-style-color]')) {
    setCurrentDesignColors({
      primary: el('stylePrimaryColor')?.value,
      secondary: el('styleSecondaryColor')?.value,
      dark: el('styleDarkColor')?.value
    });
    refreshPreview();
    return;
  }
  if (event.target.closest('.structured-item-editor')) {
    updateActiveStructuredItemFromControls();
    refreshPreview();
    return;
  }
  if (event.target.closest('.freeform-controls')) {
    updateActiveFreeformItemFromControls();
    refreshPreview();
    return;
  }
  if (event.target.closest('.studio-panel')) {
    if (activeCV?.layoutMode === 'freeform') {
      const targetEl = event.target;
      const inBasics = Boolean(targetEl.closest('#blockBasics') && targetEl.id !== 'photoUpload' && targetEl.id !== 'photo' && targetEl.id !== 'profile');
      const isProfile = targetEl.id === 'profile';
      if (inBasics || isProfile) {
        const layout = getFreeformLayout(activeCV);
        Object.entries(layout.items || {}).forEach(([k, item]) => {
          if (!item || item.structured) return;
          if (isProfile && (k === 'profile' || k.startsWith('profile-'))) item.html = '';
          if (inBasics && (k === 'basics' || k.startsWith('basics-'))) item.html = '';
        });
        activeCV.layout = layout;
      }
    }
    refreshPreview();
  }
});

document.addEventListener('focusin', (event) => {
  const editable = event.target.closest?.('#livePreview .inline-canvas-editable, .studio-panel input, .studio-panel textarea, .studio-panel select, .studio-stylebar input, .studio-stylebar select');
  if (editable) pushStudioUndoBeforeEditing(editable);
  const liveTypography = typographyNodeFromTarget(event.target);
  if (liveTypography) {
    const itemNode = liveTypography.closest('[data-freeform-item], [data-structured-item]');
    if (itemNode?.dataset.freeformItem) setFreeformSelection([itemNode.dataset.freeformItem], itemNode.dataset.freeformItem);
    setActiveStructuredSizeRole(typographyRoleFromNode(liveTypography), liveTypography);
    markSelectedFreeformItem();
    window.syncStudioInspector?.();
    return;
  }
  const liveStructured = event.target.closest?.('#livePreview [data-structured-role]');
  if (liveStructured) {
    const itemNode = liveStructured.closest('[data-freeform-item], [data-structured-item]');
    if (itemNode?.dataset.freeformItem) setFreeformSelection([itemNode.dataset.freeformItem], itemNode.dataset.freeformItem);
    setActiveStructuredSizeRole(liveStructured.dataset.structuredRole);
    markSelectedFreeformItem();
    window.syncStudioInspector?.();
    return;
  }
  const roleControl = event.target.closest?.('[data-structured-size-role]');
  if (roleControl) setActiveStructuredSizeRole(roleControl.dataset.structuredSizeRole);
});

document.addEventListener('click', (event) => {
  if (suppressShiftSelectionClick && event.target.closest?.('#livePreview .paper.editor-paper')) {
    suppressShiftSelectionClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
    return;
  }
  if (suppressNextClick && event.target.closest?.('#livePreview .paper.editor-paper')) return;
  if (event.target.closest?.('#livePreview .structured-item-action')) return;
  if (event.target.closest?.('.block-toolbar, .block-menu')) return;
  if (event.target.closest?.('.studio-inspector, .studio-stylebar, #canvasTypographyToolbar, .canvas-typography-toolbar, .studio-panel, .communal-typography-group, .studio-bottom-utility')) return;
  const typographyNode = typographyNodeFromTarget(event.target);
  if (typographyNode) {
    const itemNode = typographyNode.closest('[data-freeform-item], [data-structured-item]');
    if (itemNode?.dataset.freeformItem) setFreeformSelection([itemNode.dataset.freeformItem], itemNode.dataset.freeformItem);
    setActiveStructuredSizeRole(typographyRoleFromNode(typographyNode), typographyNode);
    markSelectedFreeformItem();
    window.syncStudioInspector?.();
    return;
  }
  const structured = event.target.closest?.('#livePreview [data-structured-role]');
  if (structured) {
    const itemNode = structured.closest('[data-freeform-item], [data-structured-item]');
    if (itemNode?.dataset.freeformItem) setFreeformSelection([itemNode.dataset.freeformItem], itemNode.dataset.freeformItem);
    setActiveStructuredSizeRole(structured.dataset.structuredRole);
    markSelectedFreeformItem();
    window.syncStudioInspector?.();
    return;
  }
  const freeformItem = event.target.closest?.('#livePreview [data-freeform-item]');
  if (freeformItem) {
    if (freeformItem.dataset.freeformItem) {
      const key = freeformItem.dataset.freeformItem;
      const current = freeformSelectionKeys();
      setFreeformSelection(current.includes(key) ? current : [key], key);
    }
    setActiveStructuredSizeRole('item');
    markSelectedFreeformItem();
    window.syncStudioInspector?.();
    return;
  }
  clearFreeformSelection();
}, true);

document.addEventListener('change', async (event) => {
  if (event.target.id === 'photoUpload') {
    await handleProfilePhotoUpload(event.target);
    return;
  }
  if (event.target.id === 'cvSelector') {
    await loadContentExample(event.target.value);
    return;
  }
  if (event.target.id === 'contentExample') {
    await loadContentExample(event.target.value);
    return;
  }
  if (event.target.id === 'styleFont') {
    setCurrentStyleSettings({ font: event.target.value });
    refreshPreview();
  }
  if (event.target.id === 'selectedItemFont') {
    updateSelectedItemTypography({ fontFamily: event.target.value }, 'Selected item font updated');
    return;
  }
  if (event.target.id === 'freeformSection') {
    setFreeformSection(event.target.value);
    return;
  }
  if (event.target.id === 'freeformPage') {
    activeFreeformPage = Number(event.target.value) || 1;
    updateActiveFreeformItemFromControls();
    refreshPreview();
    return;
  }
});

document.addEventListener('dragstart', (event) => {
  if (isReorderBlocked(event.target)) return;
  const target = getReorderTarget(event.target);
  if (!target) return;
  pointerReorder = null;
  dragState = {
    collection: target.dataset.reorderCollection,
    fromIndex: Number(target.dataset.reorderIndex)
  };
  if (!Number.isInteger(dragState.fromIndex)) {
    dragState = null;
    return;
  }
  target.classList.add('reorder-dragging');
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', `${dragState.collection}:${dragState.fromIndex}`);
  }
});

document.addEventListener('dragover', (event) => {
  if (!dragState) return;
  const target = getReorderTarget(event.target);
  if (!target || target.dataset.reorderCollection !== dragState.collection) return;
  event.preventDefault();
  markReorderTarget(target, event.clientY);
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
});

document.addEventListener('dragleave', (event) => {
  const target = getReorderTarget(event.target);
  if (!target || target.contains(event.relatedTarget)) return;
  target.classList.remove('reorder-over', 'reorder-after');
});

document.addEventListener('drop', (event) => {
  if (!dragState) return;
  const target = getReorderTarget(event.target);
  if (!target || target.dataset.reorderCollection !== dragState.collection) {
    clearReorderState();
    return;
  }
  event.preventDefault();
  applyReorderDrop(dragState.collection, dragState.fromIndex, target, event.clientY);
  clearReorderState();
});

document.addEventListener('dragend', clearReorderState);

function updateFreeformMarquee(event, state = freeformMarquee) {
  if (!state) return;
  const rect = state.canvas.getBoundingClientRect();
  const endX = (event.clientX - rect.left) * (state.canvas.offsetWidth / Math.max(1, rect.width));
  const endY = (event.clientY - rect.top) * (state.canvas.offsetHeight / Math.max(1, rect.height));
  state.endX = endX;
  state.endY = endY;
  state.endClientX = event.clientX;
  state.endClientY = event.clientY;
  const left = Math.min(state.startX, endX);
  const top = Math.min(state.startY, endY);
  state.width = Math.abs(endX - state.startX);
  state.height = Math.abs(endY - state.startY);
  state.box.style.left = `${left}px`;
  state.box.style.top = `${top}px`;
  state.box.style.width = `${state.width}px`;
  state.box.style.height = `${state.height}px`;
}

function finishFreeformMarquee(state) {
  if (!state) return;
  const selectionRect = {
    left: Math.min(state.startClientX, state.endClientX),
    right: Math.max(state.startClientX, state.endClientX),
    top: Math.min(state.startClientY, state.endClientY),
    bottom: Math.max(state.startClientY, state.endClientY)
  };
  const intersectedKeys = [...state.canvas.querySelectorAll('[data-freeform-item]')].filter((node) => {
    const rect = node.getBoundingClientRect();
    return rect.width && rect.height && rect.right > selectionRect.left && rect.left < selectionRect.right
      && rect.bottom > selectionRect.top && rect.top < selectionRect.bottom;
  }).map((node) => node.dataset.freeformItem);
  const keys = state.additive ? [...state.originalSelection, ...intersectedKeys] : intersectedKeys;
  state.box.remove();
  setFreeformSelection(keys, intersectedKeys.at(-1) || state.originalSelection.at(-1) || '');
  if (keys.length > 1) setStatus(`${keys.length} selected. Drag any selected item to move them together; Shift-click to adjust the selection.`);
}

document.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  const dragHandle = event.target.closest('.freeform-drag-handle');
  const freeformItem = (dragHandle || event.target).closest('#livePreview [data-freeform-item]');
  const editingItemText = Boolean(freeformItem && (event.target.isContentEditable || event.target.closest?.('[contenteditable]')));
  if (isReorderBlocked(event.target) && !editingItemText) return;
  rememberFreeformPastePoint(event);
  if (event.target.closest('.structured-item-action, #canvasTypographyToolbar, .canvas-typography-toolbar') && !dragHandle) return;
  if (freeformItem && activeCV?.layoutMode === 'freeform') {
    const key = freeformItem.dataset.freeformItem;
    const layout = getFreeformLayout(activeCV);
    const item = layout.items[key];
    if (!item) return;
    const page = freeformItem.closest('.paper.editor-paper');
    if (!page) return;
    const current = freeformSelectionKeys(layout);
    if (event.shiftKey && !dragHandle) {
      const next = current.includes(key) ? current.filter((selectedKey) => selectedKey !== key) : [...current, key];
      setFreeformSelection(next, next.includes(key) ? key : next.at(-1) || '');
      if (next.length > 1) setStatus(`${next.length} selected. Drag any selected item to move them together; Shift-click to adjust the selection.`);
      suppressShiftSelectionClick = true;
      event.preventDefault();
      return;
    }
    // A text click selects its containing item and leaves the caret active.
    // Use the visible corner handle (or the item's blank padding) to start a move.
    if (editingItemText && !dragHandle) return;
    const keys = current.includes(key) && current.length > 1 ? current : [key];
    setFreeformSelection(keys, key);
    const selectedItems = freeformSelectionKeys(layout);
    if (item.locked && selectedItems.every((selectedKey) => layout.items[selectedKey]?.locked)) {
      setStatus('This selection is locked. Unlock it from the floating toolbar to move it.');
      return;
    }
    if (selectedItems.some((selectedKey) => (Number(layout.items[selectedKey]?.page) || 1) !== (Number(item.page) || 1))) return;
    const start = pageMmFromPointer(page, event.clientX, event.clientY);
    freeformItem.setPointerCapture?.(event.pointerId);
    const resizeHandle = event.target.closest('[data-freeform-resize]');
    freeformPointer = {
      key,
      keys: selectedItems,
      page,
      mode: resizeHandle && selectedItems.length === 1 ? 'resize' : 'move',
      edge: resizeHandle?.dataset.freeformResizeEdge || 'se',
      start,
      originals: Object.fromEntries(selectedItems.map((selectedKey) => [selectedKey, { ...layout.items[selectedKey] }])),
      moved: false,
      snapshotPushed: false,
      pointerId: event.pointerId
    };
    event.preventDefault();
    return;
  }
  const page = event.target.closest('#livePreview .paper.editor-paper');
  if (page && activeCV?.layoutMode === 'freeform'
    && !event.target.closest('[data-freeform-item],button,a,input,textarea,select,[contenteditable="true"],.editor-page-label,.paper-warning-layer,.structured-item-action')) {
    const canvas = page.querySelector('.cv-freeform-layout');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const box = document.createElement('div');
    box.className = 'freeform-marquee';
    canvas.appendChild(box);
    freeformMarquee = {
      canvas,
      box,
      startX: (event.clientX - rect.left) * (canvas.offsetWidth / Math.max(1, rect.width)),
      startY: (event.clientY - rect.top) * (canvas.offsetHeight / Math.max(1, rect.height)),
      endX: (event.clientX - rect.left) * (canvas.offsetWidth / Math.max(1, rect.width)),
      endY: (event.clientY - rect.top) * (canvas.offsetHeight / Math.max(1, rect.height)),
      startClientX: event.clientX,
      startClientY: event.clientY,
      endClientX: event.clientX,
      endClientY: event.clientY,
      width: 0,
      height: 0,
      moved: false,
      additive: event.shiftKey,
      originalSelection: freeformSelectionKeys()
    };
    document.body.classList.add('block-dragging');
    try { canvas.setPointerCapture?.(event.pointerId); } catch (_) { /* pointer capture is optional */ }
    event.preventDefault();
    return;
  }
  const target = getReorderTarget(event.target);
  if (!target) return;
  const fromIndex = Number(target.dataset.reorderIndex);
  if (!Number.isInteger(fromIndex)) return;
  target.setPointerCapture?.(event.pointerId);
  pointerReorder = {
    active: false,
    collection: target.dataset.reorderCollection,
    fromIndex,
    pointerId: event.pointerId,
    source: target,
    startX: event.clientX,
    startY: event.clientY,
    target: null,
    targetY: event.clientY
  };
});

document.addEventListener('pointermove', (event) => {
  if (freeformMarquee) {
    const state = freeformMarquee;
    const distance = Math.hypot(event.clientX - state.startClientX, event.clientY - state.startClientY);
    if (distance > 3) state.moved = true;
    updateFreeformMarquee(event, state);
    event.preventDefault();
    return;
  }
  if (freeformPointer) {
    const state = freeformPointer;
    const layout = getFreeformLayout(activeCV);
    const original = state.originals[state.key];
    const current = pageMmFromPointer(state.page, event.clientX, event.clientY);
    let dx = current.x - state.start.x;
    let dy = current.y - state.start.y;
    if (Math.hypot(dx, dy) > 0.1) {
      state.moved = true;
      if (!state.snapshotPushed) {
        pushStudioUndoSnapshot();
        state.snapshotPushed = true;
      }
    }
    // userMoved marks a block the person placed by hand, so automatic re-stacking never moves it.
    let next = { ...original, x: original.x + dx, y: original.y + dy, userMoved: true };
    if (state.mode === 'resize') {
      next = {
        ...original,
        width: state.edge.includes('e') ? original.width + dx : original.width,
        height: state.edge.includes('s') ? original.height + dy : original.height,
        userSized: true
      };
      if (typeof applyResizeSmartGuides === 'function') next = applyResizeSmartGuides(layout, state.key, next, state.page, state.edge);
    }
    if (state.mode === 'move' && state.keys.length === 1 && typeof applySmartGuides === 'function') {
      next = applySmartGuides(layout, state.key, next, state.page);
      dx = next.x - original.x;
      dy = next.y - original.y;
    } else if (state.mode === 'move' && state.keys.length > 1) {
      const originals = state.keys.map((key) => state.originals[key]).filter(Boolean);
      const left = Math.min(...originals.map((item) => Number(item.x) || 0));
      const top = Math.min(...originals.map((item) => Number(item.y) || 0));
      const right = Math.max(...originals.map((item) => (Number(item.x) || 0) + (Number(item.width) || 0)));
      const bottom = Math.max(...originals.map((item) => (Number(item.y) || 0) + (Number(item.height) || 0)));
      dx = Math.max(-left, Math.min((layout.page?.widthMm || 210) - right, dx));
      dy = Math.max(-top, Math.min((layout.page?.heightMm || 297) - bottom, dy));
    }
    if (state.mode === 'resize') {
      layout.items[state.key] = clampFreeformItem(next, layout);
      applyFreeformItemToNode(state.key, layout.items[state.key]);
    } else {
      state.keys.forEach((key) => {
        const originalItem = state.originals[key];
        if (!originalItem || originalItem.locked) return;
        layout.items[key] = clampFreeformItem({ ...originalItem, x: originalItem.x + dx, y: originalItem.y + dy, userMoved: true }, layout);
        applyFreeformItemToNode(key, layout.items[key]);
      });
    }
    activeCV.layout = layout;
    syncFreeformControls();
    if (typeof window.cvbuildrSyncBlockToolbar === 'function') window.cvbuildrSyncBlockToolbar();
    event.preventDefault();
    return;
  }
  if (!pointerReorder || dragState) return;
  const distance = Math.hypot(event.clientX - pointerReorder.startX, event.clientY - pointerReorder.startY);
  if (!pointerReorder.active && distance < 6) return;
  pointerReorder.active = true;
  pointerReorder.source.classList.add('reorder-dragging');
  event.preventDefault();

  const target = getReorderTarget(document.elementFromPoint(event.clientX, event.clientY));
  if (!target || target.dataset.reorderCollection !== pointerReorder.collection) return;
  pointerReorder.target = target;
  pointerReorder.targetY = event.clientY;
  markReorderTarget(target, event.clientY);
});

document.addEventListener('pointerup', (event) => {
  if (freeformMarquee) {
    const state = freeformMarquee;
    freeformMarquee = null;
    updateFreeformMarquee(event, state);
    finishFreeformMarquee(state);
    document.body.classList.remove('block-dragging');
    suppressNextClick = true;
    setTimeout(() => { suppressNextClick = false; }, 0);
    return;
  }
  if (freeformPointer) {
    const state = freeformPointer;
    freeformPointer = null;
    if (!state.moved && state.mode === 'move') return;
    suppressNextClick = true;
    setTimeout(() => {
      suppressNextClick = false;
    }, 0);
    if (state.mode === 'resize' && state.edge === 'e') autoFitFreeformItemContent(state.key, { preserveWidth: true, autosave: false });
    clearSmartGuides?.();
    markSelectedFreeformItem();
    finishFreeformChange(state.mode === 'resize' ? 'Resized CV section' : `Moved ${state.keys.length > 1 ? `${state.keys.length} items` : 'CV item'}`);
    return;
  }
  if (!pointerReorder) return;
  const state = pointerReorder;
  const target = state.target || getReorderTarget(document.elementFromPoint(event.clientX, event.clientY));
  if (state.active) suppressNextClick = true;
  if (state.active && target) {
    applyReorderDrop(state.collection, state.fromIndex, target, state.targetY || event.clientY);
  }
  clearReorderState();
  if (suppressNextClick) setTimeout(() => {
    suppressNextClick = false;
  }, 0);
});

document.addEventListener('pointercancel', () => {
  freeformPointer = null;
  suppressShiftSelectionClick = false;
  if (freeformMarquee) {
    freeformMarquee.box.remove();
    freeformMarquee = null;
  }
  document.body.classList.remove('block-dragging');
  clearReorderState();
});

document.addEventListener('click', async (event) => {
  if (suppressNextClick) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }

  const backToContentItems = event.target.closest('[data-content-back]');
  if (backToContentItems) {
    event.preventDefault();
    showContentOverview();
    return;
  }

  const contentItemButton = event.target.closest('[data-content-item]');
  if (contentItemButton) {
    event.preventDefault();
    const slot = contentItemButton.dataset.contentItem;
    if (contentItemButton.dataset.contentLayoutKey) {
      const key = contentItemButton.dataset.contentLayoutKey;
      activeFreeformItem = key;
      freeformSelectionVisible = true;
      setFreeformSelection([key], key);
      cvbuildrLayerPanelView = 'layers';
      setStudioTab('items');
      window.syncStudioInspector?.();
      return;
    }
    showContentForm(slot);
    setStudioTab('content');
    const slotTarget = CONTENT_ITEM_SLOTS.find((item) => item.id === slot)?.target || '';
    const previewPart = [...document.querySelectorAll('#livePreview [data-edit-target]')]
      .find((node) => contentSlotForEditTarget(node.dataset.editTarget) === slot) || null;
    const form = el(slotTarget);
    const firstField = form?.querySelector('input:not([type="file"]):not([type="hidden"]), textarea, select');
    if (firstField?.id) focusEditorTarget(firstField.id, previewPart);
    else if (form) {
      const addAction = form.querySelector('.editor-block-title button[data-action^="add-"]');
      (addAction || form).scrollIntoView({ block: 'center', behavior: 'smooth' });
      addAction?.focus({ preventScroll: true });
    }
    return;
  }

  const contentLayoutItemButton = event.target.closest('[data-content-layout-item]');
  if (contentLayoutItemButton) {
    event.preventDefault();
    const key = contentLayoutItemButton.dataset.contentLayoutItem;
    activeFreeformItem = key;
    freeformSelectionVisible = true;
    setFreeformSelection([key], key);
    cvbuildrLayerPanelView = 'layers';
    setStudioTab('items');
    window.syncStudioInspector?.();
    return;
  }

  const contentSuggestion = event.target.closest('[data-content-suggestion]');
  if (contentSuggestion) {
    event.preventDefault();
    const slot = contentSuggestion.dataset.contentSuggestion;
    showContentForm(slot);
    setStudioTab('content');
    const fieldId = contentSuggestion.dataset.focusField;
    const collectionForSlot = { skills: 'skills', experience: 'experience', projects: 'projects', education: 'education', certifications: 'certifications', languages: 'languages' };
    if (collectionForSlot[slot]) {
      openCollectionItemPicker(collectionForSlot[slot]);
      return;
    }
    const defaultTarget = fieldId || (slot === 'profile' ? 'profile' : 'name');
    focusEditorTarget(defaultTarget);
    return;
  }

  const contentPlacement = event.target.closest('[data-content-place]');
  if (contentPlacement) {
    event.preventDefault();
    const catalogType = { basics: 'contact', profile: 'profile', skills: 'skills', experience: 'experience', projects: 'projects', education: 'education', certifications: 'extras', languages: 'languages', interests: 'extras', volunteering: 'extras', links: 'extras' }[contentPlacement.dataset.contentPlace] || 'text';
    cvbuildrLayerPanelView = 'assets';
    cvbuildrCatalogTypeSelection = catalogType;
    setStudioTab('items');
    const catalogSelect = el('itemsPanel')?.querySelector('[data-item-catalog-type]');
    if (catalogSelect && catalogSelect.value !== catalogType) {
      catalogSelect.value = catalogType;
      catalogSelect.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return;
  }

  const focusButton = event.target.closest('[data-focus-target]');
  if (focusButton) {
    event.preventDefault();
    const target = focusButton.dataset.focusTarget;
    const previewPart = document.querySelector(`#livePreview [data-edit-target="${CSS.escape(target)}"]`);
    focusEditorTarget(target, previewPart);
    return;
  }

  const previewPart = event.target.closest('#livePreview [data-edit-target]');
  if (previewPart && !event.target.closest('[data-action]')) {
    event.preventDefault();
    focusEditorTarget(previewPart.dataset.editTarget, previewPart);
    return;
  }

  const layoutSelectButton = event.target.closest('[data-freeform-select]');
  if (layoutSelectButton) {
    event.preventDefault();
    setFreeformSection(layoutSelectButton.dataset.freeformSelect);
    return;
  }

  const projectButton = event.target.closest('[data-project-id]');
  if (projectButton) {
    const project = getProjectById(projectButton.dataset.projectId);
    if (!project) return;
    activateProject(project);
    activeCV = project.cvData ? activateCvSession(project.cvData) : await selectCV(project.cvId);
    if (project?.template && !project.generatedId) {
      activeCV.template = project.template;
      workStorage().setItem(TEMPLATE_KEY, activeCV.template);
      workStorage().setItem(STORAGE_KEY, JSON.stringify(activeCV));
    }
    await fillEditor(activeCV);
    setStatus(`Loaded "${project.projectName || activeCV.title}"`);
    return;
  }

  const tabButton = event.target.closest('[data-studio-tab]');
  if (tabButton) {
    setStudioTab(tabButton.dataset.studioTab);
    return;
  }

  const themeFilterButton = event.target.closest('[data-theme-filter]');
  if (themeFilterButton) {
    designInspectorFilter = themeFilterButton.dataset.themeFilter || 'best';
    document.querySelectorAll('[data-theme-filter]').forEach((button) => {
      button.classList.toggle('active', button === themeFilterButton);
    });
    renderInspectorPanels();
    return;
  }

  const styleVariantButton = event.target.closest('[data-style-variant]');
  if (styleVariantButton) {
    setCurrentStyleSettings({ variant: styleVariantButton.dataset.styleVariant || 'default' });
    refreshPreview();
    return;
  }

  const layoutModeButton = event.target.closest('[data-layout-mode]');
  if (layoutModeButton) {
    setLayoutMode(layoutModeButton.dataset.layoutMode);
    return;
  }

  const themeButton = event.target.closest('[data-design-theme]');
  if (themeButton) {
    setCurrentDesignColors({
      primary: themeButton.dataset.primary,
      secondary: themeButton.dataset.secondary,
      dark: themeButton.dataset.dark
    });
    refreshPreview();
    setStatus(`Applied "${themeButton.textContent.trim().split(/\s+/).slice(0, 3).join(' ')}" colors`);
    return;
  }

  const templateButton = event.target.closest('[data-template]');
  if (templateButton) setTemplate(templateButton.dataset.template);

  const generatedButton = event.target.closest('[data-generated-design]');
  if (generatedButton) setGeneratedDesign(generatedButton.dataset.generatedDesign);

  const zoomButton = event.target.closest('[data-zoom]');
  if (zoomButton) setZoom(zoomButton.dataset.zoom);

  const actionButton = event.target.closest('[data-action]');
  if (!actionButton) return;
  const action = actionButton.dataset.action;
  const index = Number(actionButton.dataset.index);
  if (action === 'reset-design-colors') {
    setCurrentDesignColors(defaultDesignColors(collect(), getActiveGeneratedDesign()));
    refreshPreview();
    return;
  }
  if (action === 'reset-freeform-layout') {
    resetFreeformLayout();
    return;
  }
  if (action === 'fit-freeform-page') {
    fitFreeformPage();
    return;
  }
  if (action === 'select-layout-page') {
    selectFreeformPage(Number(actionButton.dataset.page) || 1);
    return;
  }
  if (action === 'open-layout-item-picker') {
    const dialog = el('layoutItemPickerDialog');
    if (dialog && !dialog.open) dialog.showModal();
    return;
  }
  if (action === 'add-layout-page') {
    changeLayoutPageCount(1);
    return;
  }
  if (action === 'remove-layout-page') {
    changeLayoutPageCount(-1);
    return;
  }
  if (action === 'add-layout-item') {
    addLayoutItem();
    return;
  }
  if (action === 'make-structured-item') {
    makeActiveItemStructured();
    return;
  }
  if (action === 'add-structured-field') {
    addStructuredField(actionButton.dataset.freeformKey || activeFreeformItem);
    return;
  }
  if (action === 'remove-structured-field') {
    removeStructuredField(index, actionButton.dataset.freeformKey || activeFreeformItem);
    return;
  }
  if (action === 'remove-layout-item') {
    removeLayoutItem(actionButton.dataset.freeformKey);
    return;
  }
  if (action === 'remove-profile-photo') {
    removeProfilePhoto();
    return;
  }
  if (action === 'fit-layout-item') {
    const key = actionButton.dataset.freeformKey || activeFreeformItem;
    setFreeformSection(key);
    autoFitFreeformItemContent(key, { preserveWidth: true });
    return;
  }
  if (action === 'trim-all-freeform-items') {
    fitAllFreeformItemsToContent();
    return;
  }
  if (action === 'item-font-smaller') {
    changeSelectedItemFontSize(-0.5);
    return;
  }
  if (action === 'item-font-larger') {
    changeSelectedItemFontSize(0.5);
    return;
  }
  if (action === 'communal-title-smaller') {
    setActiveStructuredSizeRole('title');
    changeSelectedItemFontSize(-0.5);
    return;
  }
  if (action === 'communal-title-larger') {
    setActiveStructuredSizeRole('title');
    changeSelectedItemFontSize(0.5);
    return;
  }
  if (action === 'communal-subtitle-smaller') {
    setActiveStructuredSizeRole('subtitle');
    changeSelectedItemFontSize(-0.5);
    return;
  }
  if (action === 'communal-subtitle-larger') {
    setActiveStructuredSizeRole('subtitle');
    changeSelectedItemFontSize(0.5);
    return;
  }
  if (action === 'communal-text-smaller') {
    setActiveStructuredSizeRole('text');
    changeSelectedItemFontSize(-0.5);
    return;
  }
  if (action === 'communal-text-larger') {
    setActiveStructuredSizeRole('text');
    changeSelectedItemFontSize(0.5);
    return;
  }
  if (['freeform-wider', 'freeform-shorter', 'fit-freeform-text'].includes(action)) {
    adjustSelectedFreeformSize(action);
    return;
  }
  if (action === 'move-item') {
    const direction = Number(actionButton.dataset.direction);
    reorderCollection(actionButton.dataset.collection, index, index + direction);
    return;
  }
  if (action === 'remove-collection-item') {
    removeCollectionItem(actionButton.dataset.collection, actionButton.dataset.index);
    return;
  }
  if (action === 'add-skill') openCollectionItemPicker('skills');
  if (action === 'remove-skill') mutateCollection('skills', 'remove', index);
  if (action === 'add-experience') openCollectionItemPicker('experience');
  if (action === 'remove-experience') mutateCollection('experience', 'remove', index);
  if (action === 'add-project') openCollectionItemPicker('projects');
  if (action === 'remove-project') mutateCollection('projects', 'remove', index);
  if (action === 'add-education') openCollectionItemPicker('education');
  if (action === 'remove-education') mutateCollection('education', 'remove', index);
  if (action === 'add-certification') openCollectionItemPicker('certifications');
  if (action === 'remove-certification') mutateCollection('certifications', 'remove', index);
  if (action === 'add-language') openCollectionItemPicker('languages');
  if (action === 'remove-language') mutateCollection('languages', 'remove', index);
  if (action === 'export-pdf') exportPdfFromEditor();
  if (action === 'drop-project') dropCurrentProject();
});

// Guest work is stored in sessionStorage and must survive refreshes and navigation
// within the same tab. The browser clears sessionStorage when the tab/session ends.

document.addEventListener('DOMContentLoaded', async () => {
  const startupRoute = editorStartupRoute;
  await initializeAuth();
  applyAdminStudioMode();
  await loadAdminSettings();
  if (!isAuthenticated() && adminSettings.platform?.allowGuestSession === false) {
    window.location.replace('account.html?reason=guest-disabled');
    return;
  }
  if (isAuthenticated() && !isAdminStudio()) await hydrateProjectsFromServer().catch(() => {});
  activeCV = await loadInitialCVFromRoute();
  activeCV = applyAlwaysEditMode(activeCV);
  await fillEditor(activeCV);
  initializeGuestDraftBanner();
  if (window.cvbuildrSavedDesignsReady && typeof window.cvbuildrSavedDesignsReady.then === 'function') {
    await window.cvbuildrSavedDesignsReady.catch(() => {});
  }
  if (startupRoute.adminDesign) window.cvbuildrOpenAdminDesignFromRoute?.(startupRoute.adminDesign);
  else if (startupRoute.createDefaultDesign) window.cvbuildrOpenAdminDefaultDesignCreator?.();
  applyAdminStudioMode();
  clearFreeformSelection();
  setZoom(100, { autoFit: true });
  fitCanvasToStage();
  const stage = document.querySelector('.canvas-stage');
  if (stage && 'ResizeObserver' in window) {
    const observer = new ResizeObserver(() => fitCanvasToStage());
    observer.observe(stage);
  }
  window.addEventListener('resize', fitCanvasToStage, { passive: true });
  // Initial state must not claim a save is running: the first autosave may already have finished,
  // and nothing would then replace "Saving…".
  if (!el('saveState')?.dataset.state || el('saveState').dataset.state === 'saving') {
    const savedProject = typeof getCurrentProject === 'function' ? getCurrentProject() : null;
    if (isAdminStudio()) setSaveState('idle', 'Changes publish when you save');
    else if (!isAuthenticated() || editorStartupRoute.sessionDraft) setSaveState('session', 'Saved in this browser session');
    else setSaveState(savedProject?.updatedAt ? 'saved' : 'idle', savedProject?.updatedAt ? 'Saved to account' : 'Not saved yet');
  }
});

document.addEventListener('click', (event) => {
  if (!event.target.closest('#dismissGuestDraftBanner')) return;
  const project = getCurrentProject();
  if (project?.id) {
    const session = typeof getSafeSessionStorage === 'function' ? getSafeSessionStorage() : sessionStorage;
    session.setItem(`cvbuildr_guest_draft_notice:${project.id}`, '1');
  }
  const banner = el('guestDraftBanner');
  if (banner) banner.hidden = true;
  document.body.classList.remove('guest-draft-visible');
});

window.addEventListener('cvbuildr:project-save', (event) => {
  setSaveState(event.detail?.state, event.detail?.message);
  if (!isAuthenticated() || editorStartupRoute.sessionDraft) initializeGuestDraftBanner();
});

window.addEventListener('cvbuildr:admin-example-save', (event) => {
  setSaveState(event.detail?.state, event.detail?.message);
});

Object.assign(window, {
  saveFromEditor,
  newCVRecord,
  duplicateCVRecord,
  deleteCVRecord,
  runJobMatch,
  exportCurrentJSON,
  exportAllJSON,
  downloadAllJSON,
  importJSON,
  reloadLibraryFile,
  exportPdfFromEditor,
  dropCurrentProject
});





/* Final Studio UX: default edit, item preview cards, direct editing, smart guides, and resize-safe content fitting. */
function applyAlwaysEditMode(cv = activeCV || {}) {
  const next = cv || {};
  // Keep the selected template's measured geometry, but expose every CV item
  // to direct selection and movement as soon as the Studio opens.
  next.layoutMode = 'freeform';
  next.layout = normalizeFreeformLayout(next.layout || {});
  next.freeformLayoutDirty = Boolean(next.freeformLayoutDirty);
  next.freeformLayoutInitializedFor = next.freeformLayoutInitializedFor || freeformDesignSignature(next);
  return next;
}

const studioHistoryUndoStack=[]; const studioHistoryRedoStack=[];
function currentStudioSnapshot(){
  try{
    const cv=stampCvDesignMetadata(collect());
    const styleSettings=getCurrentStyleSettings();
    return JSON.stringify({
      version:2,
      cv,
      activeFreeformItem,
      selectedFreeformItems,
      activeFreeformPage,
      styleSettings,
      designColors:styleSettings.variant==='colored'?getCurrentDesignColors(cv,getActiveGeneratedDesign()):null
    });
  }catch(e){
    try{return JSON.stringify({version:2,cv:stampCvDesignMetadata(activeCV||{}),activeFreeformItem,selectedFreeformItems,activeFreeformPage,styleSettings:getCurrentStyleSettings()});}catch(error){return '';}
  }
}
function pushStudioUndoSnapshot(){const s=currentStudioSnapshot(); if(!s)return; if(studioHistoryUndoStack[studioHistoryUndoStack.length-1]!==s){studioHistoryUndoStack.push(s); if(studioHistoryUndoStack.length>80)studioHistoryUndoStack.shift();} studioHistoryRedoStack.length=0;}
function pushStudioUndoBeforeEditing(element){if(!element||activeEditUndoElement===element)return;pushStudioUndoSnapshot();activeEditUndoElement=element;}
async function restoreStudioSnapshot(s,label='Restored layout'){
  if(!s)return;
  const parsed=JSON.parse(s);
  const payload=parsed?.cv?parsed:{cv:parsed};
  activeCV=normalizeCV(payload.cv);
  if(payload.styleSettings)setCurrentStyleSettings(payload.styleSettings);
  if(payload.designColors)setCurrentDesignColors(payload.designColors,activeCV,getActiveGeneratedDesign());
  if(payload.styleSettings)setCurrentStyleSettings(payload.styleSettings);
  activeFreeformItem=payload.activeFreeformItem||firstFreeformItemKey(getFreeformLayout(activeCV));
  selectedFreeformItems=Array.isArray(payload.selectedFreeformItems)?payload.selectedFreeformItems:[activeFreeformItem];
  activeFreeformPage=Number(payload.activeFreeformPage)||getFreeformLayout(activeCV).items?.[activeFreeformItem]?.page||1;
  await saveCurrentCV(activeCV).catch(()=>activeCV);
  activeEditUndoElement=null;
  await fillEditor(activeCV);
  setFreeformSelection(selectedFreeformItems, activeFreeformItem);
  setStatus(label);
}
function undoLayoutChange(){const c=currentStudioSnapshot(),p=studioHistoryUndoStack.pop(); if(!p){setStatus('Nothing to undo');return;} if(c)studioHistoryRedoStack.push(c); restoreStudioSnapshot(p,'Undo applied');}
function redoLayoutChange(){const c=currentStudioSnapshot(),n=studioHistoryRedoStack.pop(); if(!n){setStatus('Nothing to redo');return;} if(c)studioHistoryUndoStack.push(c); restoreStudioSnapshot(n,'Redo applied');}
function studioGoBack(){ if(history.length>1) history.back(); else location.href='index.html'; }
function syncBottomUtility(zoomValue=null){const s=document.getElementById('bottomZoomSlider'),z=document.getElementById('bottomZoomValue'),c=document.getElementById('bottomPageCounter'); const v=zoomValue||document.querySelector('[data-zoom].active')?.dataset.zoom||'100'; if(s&&String(s.value)!==String(v))s.value=v; if(z)z.textContent=`${v}%`; if(c){const l=activeCV?getFreeformLayout(activeCV):null; const t=l?Math.max(1,Number(l.pageCount)||1):document.querySelectorAll('#livePreview .paper.editor-paper').length||1; const cur=Math.max(1,Math.min(t,Number(activeFreeformPage)||1)); c.textContent=`${cur} / ${t}`;}}
const originalSetZoomForBottomUtility=typeof setZoom==='function'?setZoom:null; if(originalSetZoomForBottomUtility&&!originalSetZoomForBottomUtility.__bottomUtilityWrapped){const w=function(v,options={}){originalSetZoomForBottomUtility(v,options);syncBottomUtility(v);}; w.__bottomUtilityWrapped=true; setZoom=w;}
function itemPreviewClass(item={}){return `item-preview-${String(item.id||'text').replace(/[^a-z0-9-]/gi,'-')}`;}
function renderItemPreviewCard(item={}) {
  const id = escapeHtml(item.id || 'text-paragraph');
  const typeName = escapeHtml(item.typeName || 'CV section');
  const designName = escapeHtml(item.name || item.label || 'Design');
  const description = escapeHtml(item.designDescription || item.description || 'A layout for this CV section.');
  const detail = escapeHtml(`${item.typeName || 'CV section'} · ${item.name || item.label || 'Design'}. ${item.designDescription || item.description || ''}`);
  return `<button class="item-picker-card" type="button" data-action="add-layout-item-from-panel" data-item-type="${id}" title="${detail}" aria-label="Add ${typeName}, ${designName}. ${description}"><span class="item-picker-thumb ${escapeHtml(itemPreviewClass(item))}" aria-hidden="true"><span class="thumb-line wide"></span><span class="thumb-line"></span><span class="thumb-line short"></span><span class="thumb-chip"></span><span class="thumb-chip small"></span></span><span class="item-picker-type">${typeName}</span><strong>${designName}</strong><small class="item-picker-description">${description}</small><span class="item-picker-hover-detail" role="tooltip">${detail}</span></button>`;
}

function renderItemCatalogMarkup(selectedTypeId = 'experience') {
  const selectedGroup = ITEM_DESIGN_GROUPS.find((group) => group.id === selectedTypeId) || ITEM_DESIGN_GROUPS.find((group) => group.id === 'experience') || ITEM_DESIGN_GROUPS[0];
  const options = ITEM_CATALOG_TYPE_GROUPS.map((group) => `<option value="${escapeHtml(group.id)}" ${group.id === selectedGroup.id ? 'selected' : ''}>${escapeHtml(group.name)}</option>`).join('');
  const cards = selectedGroup.designs.map((design) => renderItemPreviewCard({
    ...design,
    id: `${selectedGroup.id}-${design.id}`,
    typeId: selectedGroup.id,
    typeName: selectedGroup.name,
    label: selectedGroup.name,
    description: selectedGroup.description
  })).join('');
  return `<div class="item-catalog"><p class="item-catalog-intro">Choose a section type, then pick one of its designs. Hover or focus a design to see what changes.</p><label class="item-catalog-type-label">Section type<select data-item-catalog-type>${options}</select></label><div class="item-picker-grid item-catalog-designs" aria-label="${escapeHtml(selectedGroup.name)} designs">${cards}</div></div>`;
}

document.addEventListener('change', (event) => {
  const typeSelect = event.target.closest?.('[data-item-catalog-type]');
  if (typeSelect) {
    cvbuildrCatalogTypeSelection = typeSelect.value;
    const catalog = typeSelect.closest('.item-catalog');
    if (catalog) {
      const nextCatalog = document.createElement('template');
      nextCatalog.innerHTML = renderItemCatalogMarkup(typeSelect.value);
      const nextDesigns = nextCatalog.content.querySelector('.item-catalog-designs');
      const currentDesigns = catalog.querySelector('.item-catalog-designs');
      if (currentDesigns && nextDesigns) currentDesigns.replaceWith(nextDesigns);
    }
    return;
  }
  const designSelect = event.target.closest?.('[data-catalog-design-select]');
  if (!designSelect) return;
  const key = designSelect.dataset.freeformKey;
  const designId = designSelect.value;
  const design = ITEM_DESIGN_GROUPS.find((group) => group.id === designSelect.dataset.catalogType)?.designs.find((entry) => entry.id === designId);
  if (!key || !design) return;
  activeCV = collect();
  activeCV.layoutMode = 'freeform';
  const layout = getFreeformLayout(activeCV);
  if (!layout.items[key]) return;
  pushStudioUndoSnapshot();
  layout.items[key].catalogVersion = FREEFORM_CATALOG_METADATA_VERSION;
  layout.items[key].catalogTypeId = designSelect.dataset.catalogType;
  layout.items[key].catalogDesignId = designId;
  activeCV.layout = normalizeFreeformLayout(layout);
  activeCV.freeformLayoutDirty = true;
  renderDynamicEditor(activeCV);
  refreshPreview();
  renderItemManagerPanel();
  setStatus(`${freeformItemCatalogIdentity(key, layout.items[key]).typeName} design changed to ${design.name}`);
});

renderItemManagerPanel = function() {
  const root = el('itemsPanel');
  if (!root) return;
  const cv = activeCV || collect();
  const layout = getFreeformLayout(cv);
  const pageCount = Math.max(1, Number(layout.pageCount) || 1);
  const selectedKey = activeFreeformItem || firstFreeformItemKey(layout);
  const selectedItem = layout.items[selectedKey] || {};
  const selectedTypeId = freeformItemCatalogIdentity(selectedKey, selectedItem).typeId;
  const pageOptions = Array.from({ length: pageCount }, (_, index) => `<option value="${index + 1}" ${index + 1 === activeFreeformPage ? 'selected' : ''}>Page ${index + 1}</option>`).join('');
  const rows = freeformItemEntries(layout).map(([key, item]) => {
    const identity = freeformItemCatalogIdentity(key, item);
    const detail = escapeHtml(identity.detail);
    return `<tr class="${key === activeFreeformItem ? 'active' : ''}" title="${detail}"><td>P${Number(item.page) || 1}</td><td>${escapeHtml(freeformItemLabel(key, item))}</td><td>${escapeHtml(identity.typeName)}</td><td>${escapeHtml(identity.designName)}</td><td>${Math.round(Number(item.width) || 0)} × ${Math.round(Number(item.height) || 0)} mm</td><td class="item-table-actions"><button class="btn tiny" type="button" data-freeform-select="${escapeHtml(key)}">Select</button><button class="btn tiny" type="button" data-action="fit-layout-item" data-freeform-key="${escapeHtml(key)}">Fit</button><button class="btn tiny danger" type="button" data-action="remove-layout-item" data-freeform-key="${escapeHtml(key)}">Remove</button></td></tr>`;
  }).join('');
  root.innerHTML = `<section class="editor-block items-manager-card simple-items-card"><div class="editor-block-title compact-title-row"><h2>Section catalog</h2><span class="pill">${pageCount} page${pageCount > 1 ? 's' : ''}</span></div><div class="item-page-toolbar"><label class="compact-label">Page <select id="itemsPanelPage">${pageOptions}</select></label><button class="btn small" type="button" data-action="add-layout-page">Add page</button><button class="btn small danger" type="button" data-action="remove-layout-page">Remove page</button><button class="btn small" type="button" data-action="undo-layout-change">Undo</button><button class="btn small" type="button" data-action="redo-layout-change">Redo</button></div>${renderItemCatalogMarkup(selectedTypeId)}</section><section class="editor-block items-manager-card structured-editor-card"><div class="editor-block-title compact-title-row"><h2>Selected item blocks</h2></div>${renderStructuredItemControls(selectedItem, selectedKey)}</section><section class="editor-block items-manager-card"><div class="editor-block-title compact-title-row"><h2>Current CV items</h2><div class="editor-actions-row slim-actions"><button class="btn small danger" type="button" data-action="delete-selected-layout-item">Delete selection</button><button class="btn small" type="button" data-action="fit-selected-layout-item">Fit selection</button><button class="btn small" type="button" data-action="trim-all-freeform-items">Tighten spacing</button></div></div><div class="layout-item-table-wrap"><table class="layout-item-table"><thead><tr><th>Page</th><th>CV title</th><th>Type</th><th>Design</th><th>Size</th><th>Actions</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No items yet. Choose a section type and design above.</td></tr>'}</tbody></table></div></section>`;
};
const SMART_GUIDE_SNAP_MM=0.8, SMART_GUIDE_WARN_MM=3;
function ensureSmartGuideLayer(page){if(!page)return null;let layer=page.querySelector(':scope > .smart-guide-layer');if(!layer){layer=document.createElement('div');layer.className='smart-guide-layer';page.appendChild(layer);}return layer;}
function clearSmartGuides(){document.querySelectorAll('.smart-guide-layer').forEach(l=>l.replaceChildren());document.querySelectorAll('#livePreview [data-freeform-item]').forEach(n=>n.classList.remove('smart-guide-warning'));}
function smartGuideAddLine(layer,axis,valueMm,label,delta,strength='snap'){if(!layer)return;const line=document.createElement('div');line.className=`smart-guide-line smart-guide-${axis} smart-guide-${strength}`;if(axis==='x')line.style.left=`${valueMm/210*100}%`;else line.style.top=`${valueMm/297*100}%`;layer.appendChild(line);const badge=document.createElement('div');badge.className=`smart-guide-badge smart-guide-badge-${axis} smart-guide-${strength}`;const friendly={end:'end',start:'start',center:'center','same-width':'same width','same-height':'same height','page-edge':'page edge',page:'page'};badge.textContent=(label&&label!=='alignment'&&Math.abs(delta)<=SMART_GUIDE_SNAP_MM)?(friendly[label]||label):`${Math.abs(delta).toFixed(1)}`;if(axis==='x'){badge.style.left=`${valueMm/210*100}%`;badge.style.top='34%';}else{badge.style.left='51%';badge.style.top=`${valueMm/297*100}%`;}layer.appendChild(badge);}
function getSmartGuideCandidates(layout,key,item){const p=Number(item.page)||1;const vertical=[{value:12,align:'left'},{value:105,align:'center'},{value:198,align:'right'}],horizontal=[{value:12,align:'top'},{value:148.5,align:'middle'},{value:285,align:'bottom'}];Object.entries(layout.items||{}).forEach(([k,o])=>{if(k===key||Number(o.page)!==p)return;const x=Number(o.x)||0,y=Number(o.y)||0,w=Number(o.width)||0,h=Number(o.height)||0;vertical.push({value:x,align:'left'},{value:x+w/2,align:'center'},{value:x+w,align:'right'});horizontal.push({value:y,align:'top'},{value:y+h/2,align:'middle'},{value:y+h,align:'bottom'});});return{vertical,horizontal};}
function itemAnchorValue(item,align){const x=Number(item.x)||0,y=Number(item.y)||0,w=Number(item.width)||0,h=Number(item.height)||0;if(align==='left')return x;if(align==='center')return x+w/2;if(align==='right')return x+w;if(align==='top')return y;if(align==='middle')return y+h/2;if(align==='bottom')return y+h;return 0;}
function applyAnchorDelta(item,align,val){const n={...item};if(align==='left')n.x=val;if(align==='center')n.x=val-(Number(item.width)||0)/2;if(align==='right')n.x=val-(Number(item.width)||0);if(align==='top')n.y=val;if(align==='middle')n.y=val-(Number(item.height)||0)/2;if(align==='bottom')n.y=val-(Number(item.height)||0);return n;}
function nearestSmartGuide(candidates,item,axis){let best=null;candidates.forEach(c=>{const d=itemAnchorValue(item,c.align)-c.value,a=Math.abs(d);if(a<=SMART_GUIDE_WARN_MM&&(!best||a<best.abs))best={...c,delta:d,abs:a,axis};});return best;}
function renderSmartGuides(page,key,item,guides=[]){const layer=ensureSmartGuideLayer(page||selectedFreeformNode(key)?.closest('.paper.editor-paper'));if(!layer)return;layer.replaceChildren();guides.forEach(g=>{if(g)smartGuideAddLine(layer,g.axis,g.value,g.type||g.align||'alignment',g.delta,g.abs<=SMART_GUIDE_SNAP_MM?'snap':'warn');});}
function applySmartGuides(layout,key,item,page){const c=getSmartGuideCandidates(layout,key,item),x=nearestSmartGuide(c.vertical,item,'x'),y=nearestSmartGuide(c.horizontal,item,'y');let n={...item};if(x&&x.abs<=SMART_GUIDE_SNAP_MM)n=applyAnchorDelta(n,x.align,x.value);if(y&&y.abs<=SMART_GUIDE_SNAP_MM)n=applyAnchorDelta(n,y.align,y.value);renderSmartGuides(page,key,n,[x,y].filter(Boolean));const node=selectedFreeformNode(key);if(node)node.classList.toggle('smart-guide-warning',Boolean((x&&x.abs>SMART_GUIDE_SNAP_MM)||(y&&y.abs>SMART_GUIDE_SNAP_MM)));return n;}
function getResizeGuideCandidates(layout,key,item){const p=Number(item.page)||1,x=Number(item.x)||0,y=Number(item.y)||0;const page=layout.page||{widthMm:210,heightMm:297,paddingMm:12};const pad=Number(page.paddingMm)||12;const vertical=[{value:pad,type:'page'},{value:(Number(page.widthMm)||210)/2,type:'page'},{value:(Number(page.widthMm)||210)-pad,type:'page'},{value:Number(page.widthMm)||210,type:'page-edge'}];const horizontal=[{value:pad,type:'page'},{value:(Number(page.heightMm)||297)/2,type:'page'},{value:(Number(page.heightMm)||297)-pad,type:'page'},{value:Number(page.heightMm)||297,type:'page-edge'}];Object.entries(layout.items||{}).forEach(([otherKey,other])=>{if(otherKey===key||Number(other.page)!==p)return;const ox=Number(other.x)||0,oy=Number(other.y)||0,ow=Number(other.width)||0,oh=Number(other.height)||0;vertical.push({value:ox,type:'start'},{value:ox+ow/2,type:'center'},{value:ox+ow,type:'end'},{value:x+ow,type:'same-width'});horizontal.push({value:oy,type:'start'},{value:oy+oh/2,type:'center'},{value:oy+oh,type:'end'},{value:y+oh,type:'same-height'});});return{vertical,horizontal};}
function nearestResizeGuide(candidates,value,axis){let best=null;candidates.forEach(candidate=>{const delta=value-candidate.value,abs=Math.abs(delta);const priority=candidate.type?.startsWith('same')?2:candidate.type==='end'?1:0;if(abs<=SMART_GUIDE_WARN_MM&&(!best||abs<best.abs||(abs<=best.abs+0.15&&priority>(best.priority||0))))best={...candidate,axis,delta,abs,priority};});return best;}
function applyResizeSmartGuides(layout,key,item,page,edge='se'){const candidates=getResizeGuideCandidates(layout,key,item);let next={...item};const guides=[];if(edge.includes('e')){const right=(Number(next.x)||0)+(Number(next.width)||0);const xGuide=nearestResizeGuide(candidates.vertical,right,'x');if(xGuide){guides.push(xGuide);if(xGuide.abs<=SMART_GUIDE_SNAP_MM)next.width=Math.max(12,xGuide.value-(Number(next.x)||0));}}if(edge.includes('s')){const bottom=(Number(next.y)||0)+(Number(next.height)||0);const yGuide=nearestResizeGuide(candidates.horizontal,bottom,'y');if(yGuide){guides.push(yGuide);if(yGuide.abs<=SMART_GUIDE_SNAP_MM)next.height=Math.max(10,yGuide.value-(Number(next.y)||0));}}renderSmartGuides(page,key,next,guides);const node=selectedFreeformNode(key);if(node)node.classList.toggle('smart-guide-warning',guides.some(g=>g.abs>SMART_GUIDE_SNAP_MM));return next;}
function renderedContentWidthMm(key=activeFreeformItem){const node=selectedFreeformNode(key),page=node?.closest('.paper.editor-paper'),content=node?.querySelector('.freeform-item-content');if(!node||!page||!content)return 20;const unzoomedPageW=page.clientWidth||page.offsetWidth;const pxPerMm=(unzoomedPageW>0?unzoomedPageW:page.getBoundingClientRect().width)/210;const contentPx=Math.max(content.scrollWidth||0,content.offsetWidth||0);return Math.max(18,(contentPx+4)/pxPerMm);}
function autoFitFreeformItemContent(key=activeFreeformItem,{preserveWidth=false}={}){activeCV=collect();activeCV.layoutMode='freeform';const layout=getFreeformLayout(activeCV);if(!layout.items[key])return;activeFreeformItem=key;let item={...layout.items[key]};const h=renderedContentHeightMm(key);const w=preserveWidth?item.width:Math.min(item.width,renderedContentWidthMm(key));item={...item,width:w,height:Math.max(h,10)};layout.items[key]=clampFreeformItem(item,layout);activeCV.layout=layout;applyFreeformItemToNode(key,layout.items[key]);syncFreeformControls();renderItemManagerPanel();refreshPreview({autosave:false});}
function moveSelectedLayoutItem(dx,dy){activeCV=collect();activeCV.layoutMode='freeform';const layout=getFreeformLayout(activeCV),key=activeFreeformItem;if(!key||!layout.items[key])return;pushStudioUndoSnapshot();const item=layout.items[key],page=selectedFreeformNode(key)?.closest('.paper.editor-paper');const guided=applySmartGuides(layout,key,{...item,x:(Number(item.x)||0)+dx,y:(Number(item.y)||0)+dy},page);layout.items[key]=clampFreeformItem({...guided,userMoved:true},layout);activeCV.layout=layout;applyFreeformItemToNode(key,layout.items[key]);syncFreeformControls();finishFreeformChange('Moved selected item');syncBottomUtility();}
function inlineTargetNode(node, target) {
  if (!node || !target || target.startsWith('block') || target === 'photo') return null;
  if (target === 'profile') return node.querySelector('p') || node;
  if (target === 'address' && node.classList.contains('cv-contact')) return null;
  const containerSelector = '.cv-section, .cv-header, .cv-extras, .item, article, .skill-group, .legacy-skill-group, .two-cols, .freeform-item';
  if (node.dataset.editTarget === target && !node.matches(containerSelector)) return node;
  if (/^skillCategory\d+$/.test(target)) return node.querySelector('h4,h3') || node;
  if (/^(expRole|projectTitle|educationInstitution)\d+$/.test(target)) return node.querySelector('h3') || node;
  if (['name', 'headline', 'phone', 'email', 'address', 'github', 'linkedin', 'portfolio'].includes(target)) return node;
  if (node.matches(containerSelector)) return null;
  return node.dataset.editTarget === target ? node : null;
}

function syncInlineEditorField(id, value) {
  const field = el(id);
  if (field && document.activeElement !== field) field.value = value == null ? '' : String(value);
}

function ensureInlineItem(list, index, factory) {
  if (!Array.isArray(list)) list = [];
  while (list.length <= index) list.push(factory());
  return list;
}

function setIndexedTextarea(id, values = [], separator = '\n') {
  syncInlineEditorField(id, (values || []).join(separator));
}

function applyInlineCanvasValue(target, value) {
  if (!target) return;
  activeCV = activeCV || collect();
  const cv = activeCV;
  cv.basics = cv.basics || {};
  cv.skills = Array.isArray(cv.skills) ? cv.skills : [];
  cv.experience = Array.isArray(cv.experience) ? cv.experience : [];
  cv.projects = Array.isArray(cv.projects) ? cv.projects : [];
  cv.education = Array.isArray(cv.education) ? cv.education : [];
  cv.certifications = Array.isArray(cv.certifications) ? cv.certifications : [];
  cv.languages = Array.isArray(cv.languages) ? cv.languages : [];
  const text = String(value || '').replace(/\u00a0/g, ' ').trim();
  const clean = text.replace(/\s+/g, ' ');
  const basicsTargets = ['name', 'headline', 'phone', 'email', 'address', 'github', 'linkedin', 'portfolio'];

  if (basicsTargets.includes(target)) {
    cv.basics[target] = clean;
    syncInlineEditorField(target, clean);
  } else if (target === 'profile') {
    cv.profile = text;
    syncInlineEditorField('profile', text);
  } else {
    let match = target.match(/^skillCategory(\d+)$/);
    if (match) {
      const i = Number(match[1]);
      cv.skills = ensureInlineItem(cv.skills, i, () => ({ category: '', items: [] }));
      cv.skills[i].category = clean;
      syncInlineEditorField(`skillCategory${i}`, clean);
    }

    match = target.match(/^skillItem(\d+)-(\d+)$/);
    if (match) {
      const i = Number(match[1]);
      const j = Number(match[2]);
      cv.skills = ensureInlineItem(cv.skills, i, () => ({ category: '', items: [] }));
      cv.skills[i].items = Array.isArray(cv.skills[i].items) ? cv.skills[i].items : [];
      cv.skills[i].items[j] = clean;
      setIndexedTextarea(`skillItems${i}`, cv.skills[i].items.filter(Boolean), ', ');
    }

    match = target.match(/^exp(Role|Company|Location|Start|End|Summary)(\d+)$/);
    if (match) {
      const fieldMap = { Role: 'role', Company: 'company', Location: 'location', Start: 'start', End: 'end', Summary: 'summary' };
      const inputMap = { Role: 'expRole', Company: 'expCompany', Location: 'expLocation', Start: 'expStart', End: 'expEnd', Summary: 'expSummary' };
      const i = Number(match[2]);
      const field = fieldMap[match[1]];
      cv.experience = ensureInlineItem(cv.experience, i, () => ({ role: '', company: '', location: '', start: '', end: '', summary: '', bullets: [] }));
      cv.experience[i][field] = match[1] === 'Summary' ? text : clean;
      syncInlineEditorField(`${inputMap[match[1]]}${i}`, cv.experience[i][field]);
    }

    match = target.match(/^expBullet(\d+)-(\d+)$/);
    if (match) {
      const i = Number(match[1]);
      const j = Number(match[2]);
      cv.experience = ensureInlineItem(cv.experience, i, () => ({ role: '', company: '', location: '', start: '', end: '', summary: '', bullets: [] }));
      cv.experience[i].bullets = Array.isArray(cv.experience[i].bullets) ? cv.experience[i].bullets : [];
      cv.experience[i].bullets[j] = clean;
      setIndexedTextarea(`expBullets${i}`, cv.experience[i].bullets.filter(Boolean), '\n');
    }

    match = target.match(/^project(Title|Year|Description|Link)(\d+)$/);
    if (match) {
      const fieldMap = { Title: 'title', Year: 'year', Description: 'description', Link: 'link' };
      const inputMap = { Title: 'projectTitle', Year: 'projectYear', Description: 'projectDescription', Link: 'projectLink' };
      const i = Number(match[2]);
      const field = fieldMap[match[1]];
      cv.projects = ensureInlineItem(cv.projects, i, () => ({ title: '', year: '', description: '', stack: [], link: '' }));
      cv.projects[i][field] = match[1] === 'Description' ? text : clean;
      syncInlineEditorField(`${inputMap[match[1]]}${i}`, cv.projects[i][field]);
    }

    match = target.match(/^projectStackItem(\d+)-(\d+)$/);
    if (match) {
      const i = Number(match[1]);
      const j = Number(match[2]);
      cv.projects = ensureInlineItem(cv.projects, i, () => ({ title: '', year: '', description: '', stack: [], link: '' }));
      cv.projects[i].stack = Array.isArray(cv.projects[i].stack) ? cv.projects[i].stack : [];
      cv.projects[i].stack[j] = clean;
      setIndexedTextarea(`projectStack${i}`, cv.projects[i].stack.filter(Boolean), ', ');
    }

    match = target.match(/^education(Institution|Degree|Field|Location|Date)(\d+)$/);
    if (match) {
      const fieldMap = { Institution: 'institution', Degree: 'degree', Field: 'field', Location: 'location', Date: 'date' };
      const inputMap = { Institution: 'educationInstitution', Degree: 'educationDegree', Field: 'educationField', Location: 'educationLocation', Date: 'educationDate' };
      const i = Number(match[2]);
      cv.education = ensureInlineItem(cv.education, i, () => ({ institution: '', degree: '', field: '', location: '', date: '' }));
      cv.education[i][fieldMap[match[1]]] = clean;
      syncInlineEditorField(`${inputMap[match[1]]}${i}`, clean);
    }

    match = target.match(/^certificationTitle(\d+)$/);
    if (match) {
      const i = Number(match[1]);
      cv.certifications = ensureInlineItem(cv.certifications, i, () => ({ title: '' }));
      cv.certifications[i].title = clean;
      syncInlineEditorField(`certificationTitle${i}`, clean);
    }

    match = target.match(/^language(Name|Level)(\d+)$/);
    if (match) {
      const field = match[1] === 'Name' ? 'name' : 'level';
      const i = Number(match[2]);
      cv.languages = ensureInlineItem(cv.languages, i, () => ({ name: '', level: '' }));
      cv.languages[i][field] = clean;
      syncInlineEditorField(`${field === 'name' ? 'languageName' : 'languageLevel'}${i}`, clean);
    }

    match = target.match(/^interestItem(\d+)$/);
    if (match) {
      const i = Number(match[1]);
      cv.interests = Array.isArray(cv.interests) ? cv.interests : [];
      cv.interests[i] = clean;
      setIndexedTextarea('interests', cv.interests.filter(Boolean), '\n');
    }

    match = target.match(/^volunteeringItem(\d+)$/);
    if (match) {
      const i = Number(match[1]);
      cv.volunteering = Array.isArray(cv.volunteering) ? cv.volunteering : [];
      cv.volunteering[i] = clean;
      setIndexedTextarea('volunteering', cv.volunteering.filter(Boolean), '\n');
    }

    match = target.match(/^linkItem(\d+)$/);
    if (match) {
      const i = Number(match[1]);
      cv.links = Array.isArray(cv.links) ? cv.links : [];
      cv.links[i] = clean;
      setIndexedTextarea('links', cv.links.filter(Boolean), '\n');
    }
  }

  activeCV = cv;
  try { workStorage().setItem(STORAGE_KEY, JSON.stringify(cv)); } catch (e) {}
}
function syncFreeformItemContentHtml(itemNode, { persist = true } = {}) {
  if (!itemNode || !activeCV) return;
  const key = itemNode.dataset.freeformItem;
  if (!key) return;
  const layout = getFreeformLayout(activeCV);
  const item = layout.items[key];
  if (!item || item.structured) return;
  const content = itemNode.querySelector('.freeform-item-content');
  if (content) {
    const cloneNode = content.cloneNode(true);
    if (typeof sanitizeCvMarkup === 'function') cloneNode.innerHTML = sanitizeCvMarkup(cloneNode.innerHTML);
    cloneNode.querySelectorAll('.canvas-item-remove, .structured-item-action, .freeform-drag-handle, .freeform-resize-handle, #canvasTypographyToolbar, .canvas-typography-toolbar').forEach((el) => el.remove());
    cloneNode.querySelectorAll('[contenteditable]').forEach((el) => {
      el.removeAttribute('contenteditable');
      el.removeAttribute('spellcheck');
      el.removeAttribute('tabindex');
      el.classList.remove('inline-canvas-editable', 'structured-size-selected');
    });
    item.html = cloneNode.innerHTML.trim();
    item.custom = true;
    layout.items[key] = item;
    activeCV.layout = normalizeFreeformLayout(layout);
    activeCV.freeformLayoutDirty = true;
    try { workStorage().setItem(STORAGE_KEY, JSON.stringify(activeCV)); } catch (e) {}
    if (persist) {
      const generatedDesign = getActiveGeneratedDesign();
      const designName = generatedDesign ? generatedDesign.name : tname(activeCV.template);
      scheduleAutosave(activeCV, designName, generatedDesign?.id || '');
    }
  }
}

const INLINE_FONT_STACKS = {
  inter: 'Inter, Segoe UI, Arial, sans-serif',
  segoe: 'Segoe UI, Arial, sans-serif',
  arial: 'Arial, Helvetica Neue, sans-serif',
  georgia: 'Georgia, Times New Roman, serif',
  times: 'Times New Roman, Times, serif',
  courier: 'Courier New, Courier, monospace'
};
const INLINE_LINE_HEIGHT_OPTIONS = new Set(['1', '1.15', '1.5', '2']);
const INLINE_FONT_SIZE_OPTIONS = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32];
let savedInlineRange = null;
let savedInlineEditable = null;

function stripInlineRichTextToPlain(value = '') {
  const source = String(value || '');
  if (!source) return '';
  if (!/[<]/.test(source) || typeof document === 'undefined') return source.trim();
  const tpl = document.createElement('template');
  tpl.innerHTML = source.replace(/<br\s*\/?>/gi, '\n');
  return String(tpl.content.textContent || '').replace(/\u00a0/g, ' ').trim();
}

function extractEditableRichHtml(node) {
  if (!node) return '';
  const cloneNode = node.cloneNode(true);
  if (typeof sanitizeCvMarkup === 'function') cloneNode.innerHTML = sanitizeCvMarkup(cloneNode.innerHTML);
  cloneNode.querySelectorAll('.canvas-item-remove, .structured-item-action').forEach((el) => el.remove());

  const cleanInlineStyle = (raw) => String(raw || '').split(';').map((decl) => {
    const idx = decl.indexOf(':');
    if (idx < 1) return '';
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const val = decl.slice(idx + 1).trim();
    if (!['font-weight', 'font-family', 'font-style', 'text-decoration', 'line-height', 'font-size'].includes(prop) || !val || val.length > 140) return '';
    if (/url\s*\(|expression\s*\(|@import|javascript:|vbscript:|[<>]/i.test(val)) return '';
    if (prop === 'font-family' && !/^[a-z0-9 ,"'_-]{1,100}$/i.test(val)) return '';
    if (prop === 'font-weight' && !/^(?:normal|bold|bolder|lighter|[1-9]00)$/i.test(val)) return '';
    if (prop === 'line-height' && !/^(?:normal|\d+(?:\.\d+)?(?:px|pt|em|rem|%)?)$/i.test(val)) return '';
    if (prop === 'font-size' && !/^(?:normal|\d+(?:\.\d+)?(?:px|pt|em|rem|%)?)$/i.test(val)) return '';
    return `${prop}:${val}`;
  }).filter(Boolean).join(';');

  const allowed = new Set(['strong', 'b', 'em', 'i', 'u', 'span', 'br']);
  const normalizeNode = (parent) => {
    [...parent.childNodes].forEach((child) => {
      if (child.nodeType === Node.COMMENT_NODE) { child.remove(); return; }
      if (child.nodeType === Node.TEXT_NODE) {
        if (child.nodeValue && child.nodeValue.includes('\n')) {
          const frag = document.createDocumentFragment();
          const lines = child.nodeValue.split('\n');
          lines.forEach((line, idx) => {
            if (line) frag.appendChild(document.createTextNode(line.replace(/\u00a0/g, ' ')));
            if (idx < lines.length - 1) frag.appendChild(document.createElement('br'));
          });
          child.replaceWith(frag);
        } else {
          child.nodeValue = String(child.nodeValue || '').replace(/\u00a0/g, ' ');
        }
        return;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) return;
      let tag = child.tagName.toLowerCase();
      if (tag === 'div' || tag === 'p') {
        normalizeNode(child);
        const frag = document.createDocumentFragment();
        if (child.previousSibling) {
          frag.appendChild(document.createElement('br'));
        }
        while (child.firstChild) frag.appendChild(child.firstChild);
        child.replaceWith(frag);
        return;
      }
      if (!allowed.has(tag)) {
        normalizeNode(child);
        const frag = document.createDocumentFragment();
        while (child.firstChild) frag.appendChild(child.firstChild);
        child.replaceWith(frag);
        return;
      }
      if (tag === 'b') {
        const strong = document.createElement('strong');
        while (child.firstChild) strong.appendChild(child.firstChild);
        child.replaceWith(strong);
        normalizeNode(strong);
        return;
      }
      [...child.attributes].forEach((attr) => {
        if (attr.name.toLowerCase() !== 'style') child.removeAttribute(attr.name);
        else {
          const safe = cleanInlineStyle(attr.value);
          if (safe) child.setAttribute('style', safe);
          else child.removeAttribute('style');
        }
      });
      normalizeNode(child);
      if (tag === 'span' && !child.getAttribute('style')) {
        const frag = document.createDocumentFragment();
        while (child.firstChild) frag.appendChild(child.firstChild);
        child.replaceWith(frag);
      }
    });
  };
  normalizeNode(cloneNode);
  while (cloneNode.lastChild && cloneNode.lastChild.nodeName === 'BR') cloneNode.lastChild.remove();
  return cloneNode.innerHTML.replace(/(<br\s*\/?>)+$/gi, '').replace(/(<br\s*\/?>)+/gi, '<br>').trim();
}

function applyStructuredInlineValue(node, value, { persist = true } = {}) {
  const itemNode = node.closest('[data-freeform-item]');
  const key = itemNode?.dataset.freeformItem;
  const role = node.dataset.structuredRole;
  const index = Number(node.dataset.structuredField);
  if (!key || !role) return;
  activeCV = activeCV || collect();
  const layout = getFreeformLayout(activeCV);
  const item = layout.items[key];
  if (!item) return;
  const clean = String(value || '').trim();
  const plain = stripInlineRichTextToPlain(clean);
  if (role === 'title') {
    item.title = clean || item.title || item.label || 'Heading';
    item.label = plain || item.label || 'Heading';
  }
  if (item.structured) {
    if (role !== 'title') {
      item.fields = structuredFields(item);
      if (!item.fields[index]) {
        const plainMode = isPlainTextStructuredItem(item, key);
        item.fields[index] = { subtitle: '', text: plainMode ? (isSidebarFreeformItem(item, key) ? '• Text' : 'Text') : 'Text' };
      }
      if (role === 'subtitle') item.fields[index].subtitle = clean;
      if (role === 'text') {
        item.fields[index].content = clean || 'Text';
        item.fields[index].text = item.fields[index].content;
      }
    }
    item.html = '';
  } else {
    const content = itemNode.querySelector('.freeform-item-content');
    if (content) {
      const cloneNode = content.cloneNode(true);
      if (typeof sanitizeCvMarkup === 'function') cloneNode.innerHTML = sanitizeCvMarkup(cloneNode.innerHTML);
      cloneNode.querySelectorAll('.canvas-item-remove, .structured-item-action, .freeform-drag-handle, .freeform-resize-handle, #canvasTypographyToolbar, .canvas-typography-toolbar').forEach((el) => el.remove());
      cloneNode.querySelectorAll('[contenteditable]').forEach((el) => {
        el.removeAttribute('contenteditable');
        el.removeAttribute('spellcheck');
        el.removeAttribute('tabindex');
        el.classList.remove('inline-canvas-editable', 'structured-size-selected');
      });
      item.html = cloneNode.innerHTML.trim();
    }
  }
  layout.items[key] = item;
  activeCV.layout = normalizeFreeformLayout(layout);
  activeCV.freeformLayoutDirty = true;
  try { workStorage().setItem(STORAGE_KEY, JSON.stringify(activeCV)); } catch (e) {}
  if (persist) {
    const generatedDesign = getActiveGeneratedDesign();
    const designName = generatedDesign ? generatedDesign.name : tname(activeCV.template);
    scheduleAutosave(activeCV, designName, generatedDesign?.id || '');
  }
}

function ensureCanvasItemRemoveButtons() {
  const preview = el('livePreview');
  if (!preview) return;
  const nodes = preview.querySelectorAll('[data-reorder-collection]');
  nodes.forEach((node) => {
    if (node.querySelector('.canvas-item-remove')) return;
    const collection = node.dataset.reorderCollection;
    const index = node.dataset.reorderIndex;
    const btn = document.createElement('button');
    btn.className = 'canvas-item-remove structured-item-action structured-remove-block';
    btn.type = 'button';
    btn.dataset.action = 'remove-collection-item';
    btn.dataset.collection = collection;
    btn.dataset.index = index;
    btn.title = `Remove this ${collectionLabel(collection)}`;
    btn.setAttribute('aria-label', `Remove this ${collectionLabel(collection)}`);
    btn.innerHTML = '&times;';
    btn.contentEditable = 'false';
    node.appendChild(btn);
  });
}

function enableInlineCanvasEditing() {
  ensureCanvasItemRemoveButtons();
  ensureInlineTextFormatToolbar();
  document.querySelectorAll('#livePreview [data-edit-target]').forEach((node) => {
    const target = node.dataset.editTarget, editable = inlineTargetNode(node, target);
    if (!editable || editable.dataset.inlineCanvasEditable === 'true') return;
    editable.dataset.inlineCanvasEditable = 'true';
    editable.dataset.inlineTarget = target;
    editable.setAttribute('contenteditable', 'true');
    editable.setAttribute('spellcheck', 'false');
    editable.setAttribute('tabindex', '0');
    editable.classList.add('inline-canvas-editable');
  });
  document.querySelectorAll('#livePreview [data-structured-role]').forEach((node) => {
    if (node.dataset.inlineStructuredEditable === 'true') return;
    node.dataset.inlineStructuredEditable = 'true';
    node.setAttribute('contenteditable', 'true');
    node.setAttribute('spellcheck', 'false');
    node.setAttribute('tabindex', '0');
    node.classList.add('inline-canvas-editable');
  });
  document.querySelectorAll('#livePreview :is(.cv-section > h2, section > h2, h2:not(.cv-header h2), .layout-added-heading, [data-structured-role="title"])').forEach((h2) => {
    if (h2.dataset.inlineTitleEditable === 'true') return;
    h2.dataset.inlineTitleEditable = 'true';
    h2.dataset.structuredRole = 'title';
    h2.setAttribute('contenteditable', 'true');
    h2.setAttribute('spellcheck', 'false');
    h2.setAttribute('tabindex', '0');
    h2.classList.add('inline-canvas-editable');
  });
}

function inlineFormatAncestors(range, root) {
  const startEl = range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer : range.startContainer.parentElement;
  let bold = false;
  let fontKey = '';
  let lineHeight = '';
  let fontSize = '';
  let node = startEl;
  while (node && root && root.contains(node) && node !== root) {
    const tag = node.tagName ? node.tagName.toLowerCase() : '';
    const fw = node.style?.fontWeight || '';
    if (tag === 'strong' || tag === 'b' || fw === 'bold' || Number(fw) >= 600) bold = true;
    if (fw === 'normal' || fw === '400') bold = false;
    if (!fontKey && node.style?.fontFamily) {
      const fam = node.style.fontFamily.toLowerCase();
      const matched = Object.entries(INLINE_FONT_STACKS).find(([k, stack]) => fam.includes(k) || fam.includes(stack.split(',')[0].trim().toLowerCase()));
      if (matched) fontKey = matched[0];
    }
    if (!lineHeight && node.style?.lineHeight) {
      const lh = String(node.style.lineHeight).trim().toLowerCase();
      if (lh && lh !== 'normal') lineHeight = lh;
    }
    if (!fontSize && node.style?.fontSize) {
      const fs = String(node.style.fontSize).trim().toLowerCase();
      if (fs && /^\d+(?:\.\d+)?(?:px|pt|em|rem|%)?$/.test(fs)) fontSize = fs;
    }
    node = node.parentElement;
  }
  return { bold, fontKey, lineHeight, fontSize };
}

function positionInlineTextFormatToolbar(rect) {
  const toolbar = document.getElementById('inlineTextFormatToolbar');
  if (!toolbar || !rect || (rect.width === 0 && rect.height === 0)) return;
  toolbar.classList.remove('hidden');
  const tbRect = toolbar.getBoundingClientRect();
  const halfW = Math.max(95, tbRect.width / 2);
  const centerX = Math.max(halfW + 8, Math.min(window.innerWidth - halfW - 8, rect.left + rect.width / 2));
  const placeBelow = rect.top < tbRect.height + 16;
  const rawTop = placeBelow ? rect.bottom + 8 : rect.top - tbRect.height - 8;
  const top = Math.max(8, Math.min(window.innerHeight - tbRect.height - 8, rawTop));
  toolbar.style.left = `${Math.round(centerX)}px`;
  toolbar.style.top = `${Math.round(top)}px`;
  toolbar.style.transform = 'translateX(-50%)';
}

function hideInlineTextFormatToolbar(clearRange = false) {
  const toolbar = document.getElementById('inlineTextFormatToolbar');
  if (toolbar) toolbar.classList.add('hidden');
  if (clearRange) {
    savedInlineRange = null;
    savedInlineEditable = null;
  }
}

function updateInlineTextFormatToolbarFromSelection() {
  const active = document.activeElement;
  if (active?.closest?.('#inlineTextFormatToolbar')) return;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
    hideInlineTextFormatToolbar(true);
    return;
  }
  const range = sel.getRangeAt(0);
  const startNode = range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer : range.startContainer.parentElement;
  const endNode = range.endContainer.nodeType === Node.ELEMENT_NODE ? range.endContainer : range.endContainer.parentElement;
  const startEd = startNode?.closest?.('#livePreview .inline-canvas-editable');
  const endEd = endNode?.closest?.('#livePreview .inline-canvas-editable');
  if (!startEd || startEd !== endEd || !range.toString().trim()) {
    hideInlineTextFormatToolbar(true);
    return;
  }
  savedInlineRange = range.cloneRange();
  savedInlineEditable = startEd;
  const toolbar = ensureInlineTextFormatToolbar();
  const state = inlineFormatAncestors(range, startEd);
  const boldBtn = toolbar.querySelector('[data-inline-format="bold"]');
  if (boldBtn) {
    boldBtn.classList.toggle('active', state.bold);
    boldBtn.setAttribute('aria-pressed', String(state.bold));
  }
  const fontSelect = toolbar.querySelector('#inlineFormatFontSelect');
  if (fontSelect && document.activeElement !== fontSelect) {
    fontSelect.value = state.fontKey || '';
  }
  const lineHeightSelect = toolbar.querySelector('#inlineFormatLineHeightSelect');
  if (lineHeightSelect && document.activeElement !== lineHeightSelect) {
    lineHeightSelect.value = INLINE_LINE_HEIGHT_OPTIONS.has(state.lineHeight) ? state.lineHeight : '';
  }
  const fontSizeSelect = toolbar.querySelector('#inlineFormatFontSizeSelect');
  if (fontSizeSelect && document.activeElement !== fontSizeSelect) {
    const fsNum = parseFloat(state.fontSize) || 0;
    fontSizeSelect.value = INLINE_FONT_SIZE_OPTIONS.includes(fsNum) ? String(fsNum) : '';
  }
  const rect = range.getBoundingClientRect();
  positionInlineTextFormatToolbar(rect);
}

function flushInlineEditableSave(ed, { rerenderPanel = false } = {}) {
  if (!ed) return;
  if (ed.dataset.structuredRole) {
    applyStructuredInlineValue(ed, extractEditableRichHtml(ed), { persist: false });
  } else {
    applyInlineCanvasValue(ed.dataset.inlineTarget, ed.textContent || '');
    syncFreeformItemContentHtml(ed.closest('[data-freeform-item]'), { persist: false });
  }
  clearTimeout(autosaveTimer);
  autosaveTimer = 0;
  const snapshot = clone(activeCV);
  persistAdminSave(snapshot, { throwOnError: true }).then((saved) => {
    if (!isAdminStudio() || !workStorage().getItem(ADMIN_PENDING_SAVE_KEY)) activeCV = saved;
    if (!isAdminStudio()) {
      const generatedDesign = getActiveGeneratedDesign();
      saveProjectProgress(activeCV, generatedDesign ? generatedDesign.name : tname(activeCV.template), generatedDesign?.id || '');
    }
    const adminMsg = typeof isPrivatePersonalCv === 'function' && isPrivatePersonalCv(activeCV)
      ? `Saved personal CV "${activeCV.title}"`
      : `Published public example "${activeCV.title}"`;
    setStatus(isAdminStudio() ? adminMsg : `Autosaved "${activeCV.title}"`);
  }).catch((error) => console.warn('Unable to save inline edit', error));
  if (rerenderPanel) renderDynamicEditor(activeCV);
}

function normalizeBoldTagsInside(root) {
  if (!root) return;
  root.querySelectorAll('b').forEach((b) => {
    const strong = document.createElement('strong');
    while (b.firstChild) strong.appendChild(b.firstChild);
    b.replaceWith(strong);
  });
}

function applyInlineSelectionFormat({ bold = null, fontFamily = null, lineHeight = null, fontSize = null, clear = false } = {}) {
  if (!savedInlineEditable || !savedInlineEditable.isConnected || !savedInlineRange) return;
  const ed = savedInlineEditable;
  pushStudioUndoSnapshot();
  ed.focus({ preventScroll: true });
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(savedInlineRange);
  let range = sel.rangeCount ? sel.getRangeAt(0) : savedInlineRange;

  if (clear) {
    const frag = range.extractContents();
    const unwrapEl = (parent) => {
      [...parent.childNodes].forEach((child) => {
        if (child.nodeType !== Node.ELEMENT_NODE) return;
        const tag = child.tagName.toLowerCase();
        unwrapEl(child);
        if (tag !== 'br') {
          const inner = document.createDocumentFragment();
          while (child.firstChild) inner.appendChild(child.firstChild);
          child.replaceWith(inner);
        }
      });
    };
    unwrapEl(frag);
    const hasFormattedAncestor = inlineFormatAncestors(range, ed);
    let inserted;
    if (hasFormattedAncestor.bold || hasFormattedAncestor.fontKey || hasFormattedAncestor.lineHeight || hasFormattedAncestor.fontSize) {
      const resetSpan = document.createElement('span');
      const resets = [];
      if (hasFormattedAncestor.bold) resets.push('font-weight:normal');
      if (hasFormattedAncestor.fontKey) resets.push('font-family:inherit');
      if (hasFormattedAncestor.lineHeight) resets.push('line-height:normal');
      if (hasFormattedAncestor.fontSize) resets.push('font-size:inherit');
      resetSpan.setAttribute('style', resets.join(';'));
      resetSpan.appendChild(frag);
      range.insertNode(resetSpan);
      inserted = resetSpan;
    } else {
      const marker = document.createElement('span');
      marker.appendChild(frag);
      range.insertNode(marker);
      const newRange = document.createRange();
      newRange.selectNodeContents(marker);
      const inner = document.createDocumentFragment();
      while (marker.firstChild) inner.appendChild(marker.firstChild);
      marker.replaceWith(inner);
      sel.removeAllRanges();
      sel.addRange(newRange);
      savedInlineRange = newRange.cloneRange();
      flushInlineEditableSave(ed);
      updateInlineTextFormatToolbarFromSelection();
      return;
    }
    const newRange = document.createRange();
    newRange.selectNodeContents(inserted);
    sel.removeAllRanges();
    sel.addRange(newRange);
    savedInlineRange = newRange.cloneRange();
    flushInlineEditableSave(ed);
    updateInlineTextFormatToolbarFromSelection();
    return;
  }

  if (bold === 'toggle') {
    const beforeHtml = ed.innerHTML;
    try { document.execCommand('styleWithCSS', false, false); } catch (_) {}
    let applied = false;
    try { applied = document.execCommand('bold', false); } catch (_) { applied = false; }
    normalizeBoldTagsInside(ed);
    if (!applied || ed.innerHTML === beforeHtml) {
      const frag = range.extractContents();
      const strong = document.createElement('strong');
      strong.appendChild(frag);
      range.insertNode(strong);
      const newRange = document.createRange();
      newRange.selectNodeContents(strong);
      sel.removeAllRanges();
      sel.addRange(newRange);
    }
    if (sel.rangeCount) savedInlineRange = sel.getRangeAt(0).cloneRange();
    flushInlineEditableSave(ed);
    updateInlineTextFormatToolbarFromSelection();
    return;
  }

  if (lineHeight !== null) {
    const value = String(lineHeight || '').trim().toLowerCase();
    if (!/^(?:normal|\d+(?:\.\d+)?(?:px|pt|em|rem|%)?)$/i.test(value)) return;
    const frag = range.extractContents();
    const stripNestedLineHeight = (parent) => {
      [...parent.childNodes].forEach((child) => {
        if (child.nodeType !== Node.ELEMENT_NODE) return;
        stripNestedLineHeight(child);
        if (child.style?.lineHeight) {
          child.style.removeProperty('line-height');
          if (!child.getAttribute('style') || !child.getAttribute('style').trim()) {
            child.removeAttribute('style');
          }
          if (child.tagName.toLowerCase() === 'span' && child.attributes.length === 0) {
            const inner = document.createDocumentFragment();
            while (child.firstChild) inner.appendChild(child.firstChild);
            child.replaceWith(inner);
          }
        }
      });
    };
    stripNestedLineHeight(frag);
    const wantsClear = !value || value === 'normal';
    const ancestor = inlineFormatAncestors(range, ed);
    let inserted;
    if (wantsClear && ancestor.lineHeight) {
      const resetSpan = document.createElement('span');
      resetSpan.setAttribute('style', 'line-height:normal');
      resetSpan.appendChild(frag);
      range.insertNode(resetSpan);
      inserted = resetSpan;
    } else if (wantsClear) {
      const marker = document.createElement('span');
      marker.appendChild(frag);
      range.insertNode(marker);
      const newRange = document.createRange();
      newRange.selectNodeContents(marker);
      const first = marker.firstChild;
      const last = marker.lastChild;
      const inner = document.createDocumentFragment();
      while (marker.firstChild) inner.appendChild(marker.firstChild);
      marker.replaceWith(inner);
      if (first && last) {
        newRange.setStartBefore(first);
        newRange.setEndAfter(last);
      }
      sel.removeAllRanges();
      sel.addRange(newRange);
      savedInlineRange = newRange.cloneRange();
      flushInlineEditableSave(ed);
      updateInlineTextFormatToolbarFromSelection();
      return;
    } else {
      const wrapper = document.createElement('span');
      wrapper.style.lineHeight = value;
      wrapper.appendChild(frag);
      range.insertNode(wrapper);
      inserted = wrapper;
    }
    const newRange = document.createRange();
    newRange.selectNodeContents(inserted);
    sel.removeAllRanges();
    sel.addRange(newRange);
    savedInlineRange = newRange.cloneRange();
    flushInlineEditableSave(ed);
    updateInlineTextFormatToolbarFromSelection();
    return;
  }

  if (fontSize !== null) {
    const value = String(fontSize || '').trim().toLowerCase();
    if (!/^(?:normal|\d+(?:\.\d+)?(?:px|pt|em|rem|%)?)$/i.test(value)) return;
    const frag = range.extractContents();
    const stripNestedFontSize = (parent) => {
      [...parent.childNodes].forEach((child) => {
        if (child.nodeType !== Node.ELEMENT_NODE) return;
        stripNestedFontSize(child);
        if (child.style?.fontSize) {
          child.style.removeProperty('font-size');
          if (!child.getAttribute('style') || !child.getAttribute('style').trim()) {
            child.removeAttribute('style');
          }
          if (child.tagName.toLowerCase() === 'span' && child.attributes.length === 0) {
            const inner = document.createDocumentFragment();
            while (child.firstChild) inner.appendChild(child.firstChild);
            child.replaceWith(inner);
          }
        }
      });
    };
    stripNestedFontSize(frag);
    const wantsClear = !value || value === 'normal';
    const ancestor = inlineFormatAncestors(range, ed);
    let inserted;
    if (wantsClear && ancestor.fontSize) {
      const resetSpan = document.createElement('span');
      resetSpan.setAttribute('style', 'font-size:inherit');
      resetSpan.appendChild(frag);
      range.insertNode(resetSpan);
      inserted = resetSpan;
    } else if (wantsClear) {
      const marker = document.createElement('span');
      marker.appendChild(frag);
      range.insertNode(marker);
      const newRange = document.createRange();
      newRange.selectNodeContents(marker);
      const first = marker.firstChild;
      const last = marker.lastChild;
      const inner = document.createDocumentFragment();
      while (marker.firstChild) inner.appendChild(marker.firstChild);
      marker.replaceWith(inner);
      if (first && last) {
        newRange.setStartBefore(first);
        newRange.setEndAfter(last);
      }
      sel.removeAllRanges();
      sel.addRange(newRange);
      savedInlineRange = newRange.cloneRange();
      flushInlineEditableSave(ed);
      updateInlineTextFormatToolbarFromSelection();
      return;
    } else {
      const wrapper = document.createElement('span');
      wrapper.style.fontSize = value;
      wrapper.appendChild(frag);
      range.insertNode(wrapper);
      inserted = wrapper;
    }
    const newRange = document.createRange();
    newRange.selectNodeContents(inserted);
    sel.removeAllRanges();
    sel.addRange(newRange);
    savedInlineRange = newRange.cloneRange();
    flushInlineEditableSave(ed);
    updateInlineTextFormatToolbarFromSelection();
    return;
  }

  if (fontFamily !== null) {
    const frag = range.extractContents();
    const stripNestedFont = (parent) => {
      [...parent.childNodes].forEach((child) => {
        if (child.nodeType !== Node.ELEMENT_NODE) return;
        stripNestedFont(child);
        if (child.style?.fontFamily) {
          child.style.removeProperty('font-family');
          if (!child.getAttribute('style') || !child.getAttribute('style').trim()) {
            child.removeAttribute('style');
          }
          if (child.tagName.toLowerCase() === 'span' && child.attributes.length === 0) {
            const inner = document.createDocumentFragment();
            while (child.firstChild) inner.appendChild(child.firstChild);
            child.replaceWith(inner);
          }
        }
      });
    };
    stripNestedFont(frag);
    const stack = INLINE_FONT_STACKS[fontFamily] || '';
    const ancestor = inlineFormatAncestors(range, ed);
    if (!stack && !ancestor.fontKey) {
      const marker = document.createElement('span');
      marker.appendChild(frag);
      range.insertNode(marker);
      const nextRange = document.createRange();
      nextRange.selectNodeContents(marker);
      const first = marker.firstChild;
      const last = marker.lastChild;
      const inner = document.createDocumentFragment();
      while (marker.firstChild) inner.appendChild(marker.firstChild);
      marker.replaceWith(inner);
      if (first && last) {
        nextRange.setStartBefore(first);
        nextRange.setEndAfter(last);
      }
      sel.removeAllRanges();
      sel.addRange(nextRange);
      savedInlineRange = nextRange.cloneRange();
    } else {
      const wrapper = document.createElement('span');
      wrapper.style.fontFamily = stack || 'inherit';
      wrapper.appendChild(frag);
      range.insertNode(wrapper);
      const nextRange = document.createRange();
      nextRange.selectNodeContents(wrapper);
      sel.removeAllRanges();
      sel.addRange(nextRange);
      savedInlineRange = nextRange.cloneRange();
    }
    flushInlineEditableSave(ed);
    updateInlineTextFormatToolbarFromSelection();
  }
}

function ensureInlineTextFormatToolbar() {
  let toolbar = document.getElementById('inlineTextFormatToolbar');
  if (toolbar) return toolbar;
  toolbar = document.createElement('div');
  toolbar.id = 'inlineTextFormatToolbar';
  toolbar.className = 'inline-text-format-toolbar hidden';
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', 'Selected text formatting');
  toolbar.innerHTML = `
    <button type="button" class="inline-fmt-btn" data-inline-format="bold" title="Bold (Ctrl+B)" aria-pressed="false">B</button>
    <span class="inline-fmt-sep" aria-hidden="true"></span>
    <select id="inlineFormatFontSelect" class="inline-fmt-select" aria-label="Font for selected text" title="Font for selected text">
      <option value="">Default font</option>
      <option value="inter">Inter</option>
      <option value="segoe">Segoe UI</option>
      <option value="arial">Arial</option>
      <option value="georgia">Georgia</option>
      <option value="times">Times New Roman</option>
      <option value="courier">Courier New</option>
    </select>
    <span class="inline-fmt-sep" aria-hidden="true"></span>
    <select id="inlineFormatLineHeightSelect" class="inline-fmt-select" aria-label="Line spacing for selected text" title="Line spacing">
      <option value="">Spacing</option>
      <option value="1">Single</option>
      <option value="1.15">1.15</option>
      <option value="1.5">1.5</option>
      <option value="2">Double</option>
    </select>
    <span class="inline-fmt-sep" aria-hidden="true"></span>
    <select id="inlineFormatFontSizeSelect" class="inline-fmt-select" aria-label="Font size for selected text" title="Font size">
      <option value="">Size</option>
      <option value="8px">8px</option>
      <option value="9px">9px</option>
      <option value="10px">10px</option>
      <option value="11px">11px</option>
      <option value="12px">12px</option>
      <option value="14px">14px</option>
      <option value="16px">16px</option>
      <option value="18px">18px</option>
      <option value="20px">20px</option>
      <option value="24px">24px</option>
      <option value="28px">28px</option>
      <option value="32px">32px</option>
    </select>
    <button type="button" class="inline-fmt-btn" data-inline-format="clear" title="Clear text formatting">Tx</button>
  `;
  document.body.appendChild(toolbar);

  toolbar.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    if (e.target.closest('button[data-inline-format]')) {
      e.preventDefault();
    }
  });

  toolbar.addEventListener('click', (e) => {
    e.stopPropagation();
    const btn = e.target.closest('button[data-inline-format]');
    if (!btn) return;
    const mode = btn.dataset.inlineFormat;
    if (mode === 'bold') applyInlineSelectionFormat({ bold: 'toggle' });
    if (mode === 'clear') applyInlineSelectionFormat({ clear: true });
  });

  const fontSelect = toolbar.querySelector('#inlineFormatFontSelect');
  if (fontSelect) {
    fontSelect.addEventListener('change', (e) => {
      e.stopPropagation();
      applyInlineSelectionFormat({ fontFamily: e.target.value });
    });
  }

  const lineHeightSelect = toolbar.querySelector('#inlineFormatLineHeightSelect');
  if (lineHeightSelect) {
    lineHeightSelect.addEventListener('change', (e) => {
      e.stopPropagation();
      applyInlineSelectionFormat({ lineHeight: e.target.value || 'normal' });
    });
  }

  const fontSizeSelect = toolbar.querySelector('#inlineFormatFontSizeSelect');
  if (fontSizeSelect) {
    fontSizeSelect.addEventListener('change', (e) => {
      e.stopPropagation();
      applyInlineSelectionFormat({ fontSize: e.target.value || 'normal' });
    });
  }
  return toolbar;
}

document.addEventListener('selectionchange', () => {
  updateInlineTextFormatToolbarFromSelection();
});

document.addEventListener('pointerup', (e) => {
  if (e.target.closest?.('#livePreview .inline-canvas-editable')) {
    setTimeout(updateInlineTextFormatToolbarFromSelection, 0);
  }
}, true);

document.addEventListener('keyup', (e) => {
  if (e.target.closest?.('#livePreview .inline-canvas-editable')) {
    updateInlineTextFormatToolbarFromSelection();
  }
}, true);

document.addEventListener('keydown', (e) => {
  const ed = e.target.closest?.('#livePreview .inline-canvas-editable');
  if (!ed) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && !sel.isCollapsed) {
      e.preventDefault();
      e.stopPropagation();
      savedInlineEditable = ed;
      savedInlineRange = sel.getRangeAt(0).cloneRange();
      applyInlineSelectionFormat({ bold: 'toggle' });
    }
    return;
  }
  if (e.key === 'Enter') {
    const tag = ed.tagName.toLowerCase();
    const singleLine = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'span', 'a', 'li'].includes(tag) || ed.dataset.structuredRole === 'title' || ed.dataset.structuredRole === 'subtitle';
    if (singleLine) {
      e.preventDefault();
      ed.blur();
      return;
    }
    e.preventDefault();
    try { document.execCommand('insertLineBreak'); }
    catch (_) { document.execCommand('insertHTML', false, '<br>'); }
  }
}, true);

document.addEventListener('paste', (e) => {
  const ed = e.target.closest?.('#livePreview .inline-canvas-editable');
  if (!ed) return;
  const plain = e.clipboardData?.getData('text/plain');
  if (typeof plain !== 'string') return;
  e.preventDefault();
  try { document.execCommand('insertText', false, plain); }
  catch (_) {
    const sel = window.getSelection();
    if (sel?.rangeCount) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(document.createTextNode(plain));
      range.collapse(false);
    }
  }
}, true);

document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest?.('#livePreview .inline-canvas-editable, #inlineTextFormatToolbar')) {
    hideInlineTextFormatToolbar(true);
  }
  const ed = e.target.closest('#livePreview .inline-canvas-editable');
  if (ed) {
    pushStudioUndoBeforeEditing(ed);
    rememberFreeformPastePoint(e);
    e.stopPropagation();
  }
}, true);

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]');
  if (b) {
    const a = b.dataset.action;
    if (a === 'studio-go-back') { e.preventDefault(); e.stopPropagation(); studioGoBack(); return; }
    if (a === 'undo-layout-change') { e.preventDefault(); e.stopPropagation(); undoLayoutChange(); return; }
    if (a === 'redo-layout-change') { e.preventDefault(); e.stopPropagation(); redoLayoutChange(); return; }
    if (a === 'show-pages-panel') { e.preventDefault(); setStudioTab('items'); renderItemManagerPanel(); return; }
    if (a === 'add-layout-item-from-panel') {
      e.preventDefault();
      pushStudioUndoSnapshot();
      activeFreeformPage = Number(el('itemsPanelPage')?.value || el('layoutItemPickerDialog')?.dataset.targetPage) || activeFreeformPage || 1;
      const itemPickerDialog = el('layoutItemPickerDialog');
      if (itemPickerDialog?.open) itemPickerDialog.close();
      addLayoutItem(b.dataset.itemType || LAYOUT_ITEM_LIBRARY[0].id);
      setStudioTab('items');
      return;
    }
    if (a === 'fit-selected-layout-item') { e.preventDefault(); autoFitFreeformItemContent(activeFreeformItem); return; }
    if (a === 'delete-selected-layout-item') { e.preventDefault(); pushStudioUndoSnapshot(); removeLayoutItem(activeFreeformItem); setStudioTab('items'); return; }
    if (a === 'toggle-canvas-grid') { e.preventDefault(); document.querySelector('.studio-canvas')?.classList.toggle('canvas-grid-view'); return; }
    if (a === 'toggle-fullscreen-canvas') {
      e.preventDefault();
      const c = document.querySelector('.studio-canvas');
      if (c?.requestFullscreen && !document.fullscreenElement) c.requestFullscreen().catch(() => {});
      else if (document.exitFullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
      return;
    }
    if (a === 'remove-collection-item') { e.preventDefault(); e.stopPropagation(); removeCollectionItem(b.dataset.collection, b.dataset.index); return; }
    if (['add-layout-page', 'remove-layout-page', 'remove-layout-item', 'fit-layout-item', 'trim-all-freeform-items', 'fit-freeform-text', 'freeform-wider', 'freeform-shorter', 'reset-freeform-layout', 'fit-freeform-page', 'make-structured-item', 'add-structured-field', 'remove-structured-field', 'remove-collection-item'].includes(a)) pushStudioUndoSnapshot();
  }
  const ed = e.target.closest('#livePreview .inline-canvas-editable');
  if (ed) e.stopPropagation();
}, true);

document.addEventListener('input', (e) => {
  if (e.target.id === 'bottomZoomSlider') { setZoom(e.target.value); syncBottomUtility(e.target.value); return; }
  const ed = e.target.closest?.('#livePreview .inline-canvas-editable');
  if (!ed) return;
  if (ed.dataset.structuredRole) applyStructuredInlineValue(ed, extractEditableRichHtml(ed), { persist: true });
  else applyInlineCanvasValue(ed.dataset.inlineTarget, ed.textContent || '');
  syncFreeformItemContentHtml(ed.closest('[data-freeform-item]'), { persist: !ed.dataset.structuredRole });
  if (!ed.closest('[data-freeform-item]') || (!ed.dataset.structuredRole && activeCV)) {
    const generatedDesign = getActiveGeneratedDesign();
    const designName = generatedDesign ? generatedDesign.name : tname(activeCV?.template);
    scheduleAutosave(activeCV, designName, generatedDesign?.id || '');
  }
});

document.addEventListener('blur', (e) => {
  const ed = e.target.closest?.('#livePreview .inline-canvas-editable');
  if (!ed) return;
  if (e.relatedTarget && e.relatedTarget.closest?.('#inlineTextFormatToolbar')) return;
  setTimeout(() => {
    if (!document.activeElement?.closest?.('#inlineTextFormatToolbar, #livePreview .inline-canvas-editable')) {
      hideInlineTextFormatToolbar(true);
    }
  }, 0);
  if (activeEditUndoElement === ed) activeEditUndoElement = null;
  flushInlineEditableSave(ed, { rerenderPanel: true });
}, true);

window.addEventListener('scroll', () => {
  const toolbar = document.getElementById('canvasTypographyToolbar');
  if (toolbar && !toolbar.classList.contains('hidden')) {
    positionCanvasTypographyToolbar(activeTypographySampleNode);
  }
  if (savedInlineRange && savedInlineEditable?.isConnected) {
    const fmt = document.getElementById('inlineTextFormatToolbar');
    if (fmt && !fmt.classList.contains('hidden')) positionInlineTextFormatToolbar(savedInlineRange.getBoundingClientRect());
  }
}, { passive: true });

window.addEventListener('resize', () => {
  const toolbar = document.getElementById('canvasTypographyToolbar');
  if (toolbar && !toolbar.classList.contains('hidden')) {
    positionCanvasTypographyToolbar(activeTypographySampleNode);
  }
  if (savedInlineRange && savedInlineEditable?.isConnected) {
    const fmt = document.getElementById('inlineTextFormatToolbar');
    if (fmt && !fmt.classList.contains('hidden')) positionInlineTextFormatToolbar(savedInlineRange.getBoundingClientRect());
  }
}, { passive: true });

document.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => {
    syncBottomUtility();
    document.querySelector('.studio-canvas')?.addEventListener('scroll', () => {
      const toolbar = document.getElementById('canvasTypographyToolbar');
      if (toolbar && !toolbar.classList.contains('hidden')) {
        positionCanvasTypographyToolbar(activeTypographySampleNode);
      }
    }, { passive: true });
  }, 400);
});



function freeformLastUsedPage(layout = getFreeformLayout(activeCV || {})) {
  return Math.max(1, ...Object.values(layout.items || {}).map((item) => Number(item.page) || 1));
}

function freeformItemsOverlapHorizontally(a = {}, b = {}) {
  const left = Math.max(Number(a.x) || 0, Number(b.x) || 0);
  const right = Math.min((Number(a.x) || 0) + (Number(a.width) || 0), (Number(b.x) || 0) + (Number(b.width) || 0));
  return right - left > 4;
}

function shiftFlowItemsAfterResize(layout, key, oldItem, newItem) {
  const oldBottom = (Number(oldItem.y) || 0) + (Number(oldItem.height) || 0);
  const newBottom = (Number(newItem.y) || 0) + (Number(newItem.height) || 0);
  const delta = newBottom - oldBottom;
  if (Math.abs(delta) < 0.15) return layout;
  Object.entries(layout.items || {}).forEach(([otherKey, other]) => {
    if (otherKey === key || (Number(other.page) || 1) !== (Number(newItem.page) || 1)) return;
    if ((Number(other.y) || 0) < oldBottom - 0.5) return;
    if (!freeformItemsOverlapHorizontally(newItem, other)) return;
    layout.items[otherKey] = clampFreeformItem({
      ...other,
      y: (Number(other.y) || 0) + delta
    }, layout);
  });
  return layout;
}

autoFitFreeformItemContent = function(key = activeFreeformItem, { preserveWidth = true, shiftFlow = true, autosave = true } = {}) {
  activeCV = collect();
  activeCV.layoutMode = 'freeform';
  const layout = getFreeformLayout(activeCV);
  if (!layout.items[key]) return;
  activeFreeformItem = key;
  freeformSelectionVisible = true;
  const oldItem = { ...layout.items[key] };
  let item = { ...oldItem };
  const h = renderedContentHeightMm(key);
  const w = preserveWidth ? item.width : Math.min(item.width, renderedContentWidthMm(key));
  item = clampFreeformItem({ ...item, width: w, height: Math.max(h, 10), userSized: true }, layout);
  layout.items[key] = item;
  if (shiftFlow) shiftFlowItemsAfterResize(layout, key, oldItem, item);
  layout.pageCount = layout.manualPageCount ? Math.max(Number(layout.pageCount) || 1, freeformLastUsedPage(layout)) : freeformLastUsedPage(layout);
  activeCV.layout = normalizeFreeformLayout(layout);
  applyFreeformItemToNode(key, activeCV.layout.items[key]);
  syncFreeformControls();
  renderItemManagerPanel();
  refreshPreview(autosave === false ? { autosave: false } : {});
};

function fitAllFreeformItemsToContent() {
  activeCV = collect();
  activeCV.layoutMode = 'freeform';
  const layout = getFreeformLayout(activeCV);
  Object.keys(layout.items || {}).forEach((key) => {
    const node = selectedFreeformNode(key);
    if (!node) return;
    const item = layout.items[key];
    layout.items[key] = clampFreeformItem({
      ...item,
      height: Math.max(10, renderedContentHeightMm(key)),
      userSized: true
    }, layout);
  });
  layout.manualPageCount = false;
  layout.pageCount = freeformLastUsedPage(layout);
  activeCV.layout = normalizeFreeformLayout(layout);
  activeCV.freeformLayoutDirty = true;
  renderDynamicEditor(activeCV);
  refreshPreview();
  setStatus('Reduced empty item space');
}

function getStudioRenderedPages() {
  return Array.from(document.querySelectorAll('#livePreview .paper.editor-paper'));
}

function getStudioPageCount(layout = getFreeformLayout(activeCV || {})) {
  if (activeCV && activeCV.layoutMode !== 'freeform') {
    return Math.max(1, getStudioRenderedPages().length || 1);
  }
  return Math.max(1, Number(layout?.pageCount) || 1);
}

function getStudioLayerPage(key, item = {}) {
  if (!activeCV || activeCV.layoutMode === 'freeform') return Math.max(1, Number(item.page) || 1);
  const targetByKey = {
    basics: 'blockBasics', profile: 'profile', skills: 'blockSkills',
    experience: 'blockExperience', projects: 'blockProjects',
    education: 'blockEducation', extras: 'blockExtras',
    languages: 'blockLanguages', interests: 'blockSidebarLists',
    volunteering: 'blockSidebarLists', links: 'blockSidebarLists'
  };
  const target = targetByKey[key];
  if (!target) return 1;
  const selector = `[data-edit-target="${target}"]`;
  const pageIndex = getStudioRenderedPages().findIndex((page) => page.querySelector(selector));
  return pageIndex >= 0 ? pageIndex + 1 : 1;
}

function selectFreeformPage(pageNo = 1) {
  const layout = getFreeformLayout(activeCV || {});
  const total = getStudioPageCount(layout);
  activeFreeformPage = Math.max(1, Math.min(total, Number(pageNo) || 1));
  const selectedPage = activeFreeformPage;
  if (activeCV?.layoutMode === 'freeform') {
    const pageItem = Object.entries(layout.items || {}).find(([, item]) => (Number(item.page) || 1) === activeFreeformPage);
    if (pageItem) {
      activeFreeformItem = pageItem[0];
      freeformSelectionVisible = true;
    }
    markSelectedFreeformItem();
    syncFreeformControls();
    // Syncing the selected item's fields normally follows that item's page. Keep
    // the explicitly selected page when it is empty so new items can be added there.
    activeFreeformPage = selectedPage;
    const pageSelect = el('freeformPage');
    if (pageSelect) pageSelect.value = String(selectedPage);
  }
  syncBottomUtility();
  getStudioRenderedPages()[activeFreeformPage - 1]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (document.getElementById('studioTabItems')?.classList.contains('active')) renderItemManagerPanel();
}

function renderBottomPageStrip(layout = getFreeformLayout(activeCV || {})) {
  const strip = document.getElementById('bottomPageStrip');
  if (!strip) return;
  const total = getStudioPageCount(layout);
  strip.innerHTML = Array.from({ length: total }, (_, index) => {
    const pageNo = index + 1;
    return `<button class="bottom-page-thumb ${pageNo === activeFreeformPage ? 'active' : ''}" type="button" data-action="select-layout-page" data-page="${pageNo}" title="Page ${pageNo}">${pageNo}</button>`;
  }).join('');
}

syncBottomUtility = function(zoomValue = null) {
  const slider = document.getElementById('bottomZoomSlider');
  const zoom = document.getElementById('bottomZoomValue');
  const counter = document.getElementById('bottomPageCounter');
  const canvas = document.querySelector('.studio-canvas');
  const cssZoom = Number.parseFloat(canvas ? getComputedStyle(canvas).getPropertyValue('--editor-zoom') : '');
  const computedPercent = Number.isFinite(cssZoom) && cssZoom > 0 ? Math.round(cssZoom * 100) : (Number(slider?.value) || 100);
  const requestedPercent = zoomValue !== null && zoomValue !== undefined && Number.isFinite(Number(zoomValue))
    ? Math.round(Number(zoomValue)) : computedPercent;
  const value = Math.max(30, Math.min(150, requestedPercent));
  if (slider && String(slider.value) !== String(value)) slider.value = String(value);
  if (zoom) zoom.textContent = `${value}%`;
  const layout = activeCV ? getFreeformLayout(activeCV) : null;
  const total = getStudioPageCount(layout || {});
  activeFreeformPage = Math.max(1, Math.min(total, Number(activeFreeformPage) || 1));
  if (counter) counter.textContent = `${activeFreeformPage} / ${total}`;
  if (layout) renderBottomPageStrip(layout);
  syncSelectedItemTypographyControls();
};

function changeSelectedItemFontSize(delta) {
  const layout = getFreeformLayout(activeCV || {});
  const item = layout.items[activeFreeformItem] || layout.items[firstFreeformItemKey(layout)];
  if (!item) return;
  updateSelectedItemTypography({ fontSize: selectedTypographySize(item) + delta }, `${structuredSizeRoleLabel(activeStructuredSizeRole, item)} updated`);
}



/* Canva-like start-level movement guides: added on top of resize-content-fixed build. */
const CANVA_START_GUIDE_SNAP_MM = 0.8;
const CANVA_START_GUIDE_WARN_MM = 4;
function ensureCanvaStartGuideLayer(page) {
  if (!page) return null;
  let layer = page.querySelector(':scope > .canva-start-guide-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'canva-start-guide-layer';
    page.appendChild(layer);
  }
  return layer;
}
function clearCanvaStartGuides() {
  document.querySelectorAll('.canva-start-guide-layer').forEach((layer) => layer.replaceChildren());
  document.querySelectorAll('#livePreview [data-freeform-item]').forEach((node) => node.classList.remove('canva-start-crossing'));
}
function addCanvaStartGuideLine(layer, axis, valueMm, label, delta, strength = 'cross') {
  if (!layer) return;
  const line = document.createElement('div');
  line.className = `canva-start-guide-line canva-start-guide-${axis} canva-start-guide-${strength}`;
  if (axis === 'x') line.style.left = `${valueMm / 210 * 100}%`;
  else line.style.top = `${valueMm / 297 * 100}%`;
  layer.appendChild(line);
  const badge = document.createElement('div');
  badge.className = `canva-start-guide-badge canva-start-guide-badge-${axis} canva-start-guide-${strength}`;
  badge.textContent = `${Math.abs(delta).toFixed(1)}`;
  if (axis === 'x') {
    badge.style.left = `${valueMm / 210 * 100}%`;
    badge.style.top = '32%';
  } else {
    badge.style.left = '50%';
    badge.style.top = `${valueMm / 297 * 100}%`;
  }
  badge.title = `${label}: ${Math.abs(delta).toFixed(1)} mm`;
  layer.appendChild(badge);
}
function canvaStartAnchorValue(item, align) {
  const x = Number(item.x) || 0;
  const y = Number(item.y) || 0;
  const w = Number(item.width) || 0;
  const h = Number(item.height) || 0;
  if (align === 'left') return x;
  if (align === 'center') return x + w / 2;
  if (align === 'right') return x + w;
  if (align === 'top') return y;
  if (align === 'middle') return y + h / 2;
  if (align === 'bottom') return y + h;
  return 0;
}
function canvaStartApplyAnchor(item, align, value) {
  const next = { ...item };
  const w = Number(item.width) || 0;
  const h = Number(item.height) || 0;
  if (align === 'left') next.x = value;
  if (align === 'center') next.x = value - w / 2;
  if (align === 'right') next.x = value - w;
  if (align === 'top') next.y = value;
  if (align === 'middle') next.y = value - h / 2;
  if (align === 'bottom') next.y = value - h;
  return next;
}
function getCanvaStartCandidates(layout, key, movingItem) {
  const page = Number(movingItem.page) || 1;
  const vertical = [
    { value: 12, align: 'left', type: 'page', label: 'page-left' },
    { value: 105, align: 'center', type: 'page', label: 'page-center' },
    { value: 198, align: 'right', type: 'page', label: 'page-right' }
  ];
  const horizontal = [
    { value: 12, align: 'top', type: 'page', label: 'page-top' },
    { value: 148.5, align: 'middle', type: 'page', label: 'page-middle' },
    { value: 285, align: 'bottom', type: 'page', label: 'page-bottom' }
  ];
  Object.entries(layout.items || {}).forEach(([otherKey, other]) => {
    if (otherKey === key || Number(other.page) !== page) return;
    const x = Number(other.x) || 0;
    const y = Number(other.y) || 0;
    const w = Number(other.width) || 0;
    const h = Number(other.height) || 0;
    vertical.push(
      { value: x, align: 'left', type: 'start', label: 'start-x' },
      { value: x + w / 2, align: 'center', type: 'center', label: 'center-x' },
      { value: x + w, align: 'right', type: 'end', label: 'end-x' }
    );
    horizontal.push(
      { value: y, align: 'top', type: 'start', label: 'start-y' },
      { value: y + h / 2, align: 'middle', type: 'center', label: 'center-y' },
      { value: y + h, align: 'bottom', type: 'end', label: 'end-y' }
    );
  });
  return { vertical, horizontal };
}
function nearestCanvaStartGuide(candidates, item, axis) {
  let best = null;
  candidates.forEach((candidate) => {
    const delta = canvaStartAnchorValue(item, candidate.align) - candidate.value;
    const abs = Math.abs(delta);
    if (abs <= CANVA_START_GUIDE_WARN_MM && (!best || abs < best.abs || (candidate.type === 'start' && best.type !== 'start' && abs <= best.abs + 0.7))) {
      best = { ...candidate, delta, abs, axis };
    }
  });
  return best;
}
function applyCanvaStartGuides(layout, key, item, pageElement) {
  const candidates = getCanvaStartCandidates(layout, key, item);
  const xGuide = nearestCanvaStartGuide(candidates.vertical, item, 'x');
  const yGuide = nearestCanvaStartGuide(candidates.horizontal, item, 'y');
  let next = { ...item };
  const layer = ensureCanvaStartGuideLayer(pageElement || selectedFreeformNode(key)?.closest('.paper.editor-paper'));
  if (layer) layer.replaceChildren();
  [xGuide, yGuide].filter(Boolean).forEach((guide) => {
    const strength = guide.abs <= CANVA_START_GUIDE_SNAP_MM ? 'snap' : (guide.type === 'start' ? 'cross' : 'warn');
    addCanvaStartGuideLine(layer, guide.axis, guide.value, guide.label, guide.delta, strength);
  });
  if (xGuide && xGuide.abs <= CANVA_START_GUIDE_SNAP_MM) next = canvaStartApplyAnchor(next, xGuide.align, xGuide.value);
  if (yGuide && yGuide.abs <= CANVA_START_GUIDE_SNAP_MM) next = canvaStartApplyAnchor(next, yGuide.align, yGuide.value);
  const node = selectedFreeformNode(key);
  if (node) {
    node.classList.toggle('canva-start-crossing', Boolean((xGuide && xGuide.type === 'start' && xGuide.abs > CANVA_START_GUIDE_SNAP_MM) || (yGuide && yGuide.type === 'start' && yGuide.abs > CANVA_START_GUIDE_SNAP_MM)));
  }
  return next;
}
const originalApplySmartGuidesForCanvaStart = typeof applySmartGuides === 'function' ? applySmartGuides : null;
if (originalApplySmartGuidesForCanvaStart && !originalApplySmartGuidesForCanvaStart.__canvaStartWrapped) {
  applySmartGuides = function(layout, key, item, pageElement) {
    const base = originalApplySmartGuidesForCanvaStart(layout, key, item, pageElement);
    return applyCanvaStartGuides(layout, key, base, pageElement);
  };
  applySmartGuides.__canvaStartWrapped = true;
}
document.addEventListener('pointerup', clearCanvaStartGuides, true);
document.addEventListener('pointercancel', clearCanvaStartGuides, true);


function itemClipboardLabel(item = {}, key = activeFreeformItem) {
  return freeformItemLabel(key, item).replace(/\s+/g, ' ').trim() || 'Item';
}

function copyLayoutItem(key = activeFreeformItem) {
  activeCV = collect();
  activeCV.layoutMode = 'freeform';
  const layout = getFreeformLayout(activeCV);
  const item = layout.items[key];
  if (!item) {
    setStatus('Select an item before copying');
    return false;
  }
  const snapshot = clone(item);
  if (!snapshot.structured) {
    const content = selectedFreeformNode(key)?.querySelector('.freeform-item-content');
    if (content?.innerHTML) snapshot.html = typeof sanitizeCvMarkup === 'function' ? sanitizeCvMarkup(content.innerHTML) : content.innerHTML;
  }
  freeformClipboardItem = {
    sourceKey: key,
    item: snapshot,
    label: itemClipboardLabel(snapshot, key),
    copiedAt: Date.now()
  };
  renderItemManagerPanel();
  setStatus(`Copied ${freeformClipboardItem.label}`);
  return true;
}

function pasteLayoutItem(targetPage = activeFreeformPage || 1) {
  if (!freeformClipboardItem?.item) {
    setStatus('Copy an item first');
    return '';
  }
  activeCV = collect();
  activeCV.layoutMode = 'freeform';
  const layout = getFreeformLayout(activeCV);
  const source = clone(freeformClipboardItem.item);
  const page = Math.max(1, Number(targetPage) || activeFreeformPage || Number(source.page) || 1);
  layout.pageCount = Math.max(Number(layout.pageCount) || 1, page);
  layout.manualPageCount = true;
  const width = Number(source.width) || 70;
  const height = Number(source.height) || 28;
  const sourceX = Number(source.x) || 12;
  const sourceY = Number(source.y) || 12;
  let position = pastePositionFromLastClick(layout, width, height);
  const pastePage = position?.page || page;
  layout.pageCount = Math.max(Number(layout.pageCount) || 1, pastePage);
  const samePage = pastePage === (Number(source.page) || 1);
  if (!position) {
    position = samePage
      ? { page: pastePage, x: sourceX + 6, y: sourceY + 6 }
      : nextFreeformInsertPosition(layout, pastePage, width, height);
  }
  if (!position) position = { page, x: Math.min(sourceX + 6, 210 - width), y: Math.min(sourceY + 6, 297 - height) };
  const key = uniqueFreeformKey(layout.items, `${source.kind || source.label || 'item'}-copy`);
  const pastedSource = typeof rekeyFreeformItemCopy === 'function'
    ? rekeyFreeformItemCopy(source, key)
    : { ...source, itemId: key, id: key };
  const pasted = clampFreeformItem({
    ...pastedSource,
    x: position.x,
    y: position.y,
    page: position.page || pastePage,
    label: `${freeformClipboardItem.label} copy`,
    custom: true,
    locked: false
  }, layout);
  layout.items[key] = pasted;
  activeFreeformItem = key;
  freeformSelectionVisible = true;
  activeFreeformPage = Number(pasted.page) || position.page || pastePage;
  activeCV.layout = normalizeFreeformLayout(layout);
  activeCV.freeformLayoutDirty = true;
  renderDynamicEditor(activeCV);
  refreshPreview();
  setStudioTab('items');
  setStatus(`Pasted ${freeformClipboardItem.label}`);
  return key;
}

function duplicateLayoutItem(key = activeFreeformItem) {
  if (!copyLayoutItem(key)) return '';
  return pasteLayoutItem(activeFreeformPage || getFreeformLayout(activeCV || {}).items[key]?.page || 1);
}

function moveLayoutItemToPage(key = activeFreeformItem, pageNo = activeFreeformPage || 1) {
  activeCV = collect();
  activeCV.layoutMode = 'freeform';
  const layout = getFreeformLayout(activeCV);
  if (!layout.items[key]) {
    setStatus('Select an item before moving it');
    return;
  }
  const page = Math.max(1, Number(pageNo) || 1);
  layout.pageCount = Math.max(Number(layout.pageCount) || 1, page);
  layout.manualPageCount = true;
  layout.items[key] = clampFreeformItem({
    ...layout.items[key],
    page,
    custom: Boolean(layout.items[key].custom),
    userPaged: true
  }, layout);
  activeFreeformItem = key;
  freeformSelectionVisible = true;
  activeFreeformPage = page;
  activeCV.layout = normalizeFreeformLayout(layout);
  activeCV.freeformLayoutDirty = true;
  renderDynamicEditor(activeCV);
  refreshPreview();
  setStudioTab('items');
  setStatus(`Moved ${freeformItemLabel(key, layout.items[key])} to page ${page}`);
}

renderItemManagerPanel = function() {
  const root = el('itemsPanel');
  if (!root) return;
  const cv = activeCV || collect();
  const layout = getFreeformLayout(cv);
  const pc = Math.max(1, Number(layout.pageCount) || 1);
  const selectedKey = layout.items[activeFreeformItem] ? activeFreeformItem : firstFreeformItemKey(layout);
  const selectedItem = layout.items[selectedKey] || {};
  const selectedPage = Number(selectedItem.page) || activeFreeformPage || 1;
  const pageOptions = Array.from({ length: pc }, (_, i) => {
    const pageNo = i + 1;
    return `<option value="${pageNo}" ${pageNo === activeFreeformPage ? 'selected' : ''}>Page ${pageNo}</option>`;
  }).join('');
  const movePageOptions = Array.from({ length: pc }, (_, i) => {
    const pageNo = i + 1;
    return `<option value="${pageNo}" ${pageNo === selectedPage ? 'selected' : ''}>Page ${pageNo}</option>`;
  }).join('');
  const rows = freeformItemEntries(layout).map(([key, item]) => `
    <tr class="${key === activeFreeformItem ? 'active' : ''}">
      <td>P${Number(item.page) || 1}</td>
      <td>${escapeHtml(freeformItemLabel(key, item))}</td>
      <td>${Math.round(Number(item.width) || 0)} x ${Math.round(Number(item.height) || 0)}mm</td>
      <td class="item-table-actions">
        <button class="btn tiny" type="button" data-freeform-select="${escapeHtml(key)}">Select</button>
        <button class="btn tiny" type="button" data-action="duplicate-layout-item" data-freeform-key="${escapeHtml(key)}">Duplicate</button>
        <button class="btn tiny" type="button" data-action="fit-layout-item" data-freeform-key="${escapeHtml(key)}">Fit</button>
        <button class="btn tiny danger" type="button" data-action="remove-layout-item" data-freeform-key="${escapeHtml(key)}">Remove</button>
      </td>
    </tr>
  `).join('');
  root.innerHTML = `
    <section class="editor-block items-manager-card simple-items-card">
      <div class="editor-block-title compact-title-row">
        <h2>Items</h2>
        <span class="pill">${pc} page${pc > 1 ? 's' : ''}</span>
      </div>
      <div class="item-page-toolbar">
        <label class="compact-label">Page <select id="itemsPanelPage">${pageOptions}</select></label>
        <button class="btn small" type="button" data-action="add-layout-page">Add page</button>
        <button class="btn small danger" type="button" data-action="remove-layout-page">Remove page</button>
        <button class="btn small" type="button" data-action="copy-layout-item">Copy</button>
        <button class="btn small" type="button" data-action="paste-layout-item" ${freeformClipboardItem ? '' : 'disabled'}>Paste</button>
        <button class="btn small" type="button" data-action="duplicate-layout-item">Duplicate</button>
      </div>
      <div class="item-page-toolbar">
        <label class="compact-label">Move selected item to <select id="selectedItemMovePage">${movePageOptions}</select></label>
        <button class="btn small" type="button" data-action="move-selected-layout-item-page">Move</button>
        <span class="status-line compact">${freeformClipboardItem ? `Copied: ${escapeHtml(freeformClipboardItem.label)}` : 'Ctrl+C copies the selection; Ctrl+V pastes it.'}</span>
      </div>
      <p class="page-item-note">Choose a layout item. Each item you add contains editable content blocks.</p>
      <div class="item-picker-grid">${LAYOUT_ITEM_LIBRARY.map(renderItemPreviewCard).join('')}</div>
    </section>
    <section class="editor-block items-manager-card structured-editor-card">
      <div class="editor-block-title compact-title-row"><h2>Selected item blocks</h2></div>
      ${renderStructuredItemControls(selectedItem, selectedKey)}
    </section>
    <section class="editor-block items-manager-card">
      <div class="editor-block-title compact-title-row">
        <h2>Global typography (all items)</h2>
      </div>
      <div class="communal-typography-group" aria-label="Global typography">
        <div class="communal-typography-row">
          <span>Section headings (all)</span>
          <div class="communal-input-wrap">
            <button class="btn tiny" type="button" data-action="communal-title-smaller">-</button>
            <input id="communalTitleSize" type="number" min="6" max="32" step="0.5" value="${layout.titleFontSize || 11}">
            <button class="btn tiny" type="button" data-action="communal-title-larger">+</button>
          </div>
        </div>
        <div class="communal-typography-row">
          <span>Subheadings (all)</span>
          <div class="communal-input-wrap">
            <button class="btn tiny" type="button" data-action="communal-subtitle-smaller">-</button>
            <input id="communalSubtitleSize" type="number" min="6" max="32" step="0.5" value="${layout.subtitleFontSize || 11}">
            <button class="btn tiny" type="button" data-action="communal-subtitle-larger">+</button>
          </div>
        </div>
        <div class="communal-typography-row">
          <span>Body text (all)</span>
          <div class="communal-input-wrap">
            <button class="btn tiny" type="button" data-action="communal-text-smaller">-</button>
            <input id="communalTextSize" type="number" min="6" max="32" step="0.5" value="${layout.textFontSize || 10.5}">
            <button class="btn tiny" type="button" data-action="communal-text-larger">+</button>
          </div>
        </div>
      </div>
    </section>
    <section class="editor-block items-manager-card">
      <div class="editor-block-title compact-title-row">
        <h2>Current items</h2>
        <div class="editor-actions-row slim-actions">
          <button class="btn small danger" type="button" data-action="delete-selected-layout-item">Delete selection</button>
          <button class="btn small" type="button" data-action="fit-selected-layout-item">Fit selection</button>
          <button class="btn small" type="button" data-action="trim-all-freeform-items">Tighten spacing</button>
        </div>
      </div>
      <div class="layout-item-table-wrap">
        <table class="layout-item-table">
          <thead><tr><th>Page</th><th>Item</th><th>Size</th><th>Actions</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="4">No items yet. Choose a layout above.</td></tr>'}</tbody>
        </table>
      </div>
    </section>
  `;
};

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  if (action === 'copy-layout-item') {
    event.preventDefault();
    copyLayoutItem(button.dataset.freeformKey || activeFreeformItem);
    return;
  }
  if (action === 'paste-layout-item') {
    event.preventDefault();
    pushStudioUndoSnapshot();
    pasteLayoutItem(Number(el('itemsPanelPage')?.value) || activeFreeformPage || 1);
    return;
  }
  if (action === 'duplicate-layout-item') {
    event.preventDefault();
    pushStudioUndoSnapshot();
    duplicateLayoutItem(button.dataset.freeformKey || activeFreeformItem);
    return;
  }
  if (action === 'move-selected-layout-item-page') {
    event.preventDefault();
    pushStudioUndoSnapshot();
    moveLayoutItemToPage(activeFreeformItem, Number(el('selectedItemMovePage')?.value) || activeFreeformPage || 1);
  }
}, true);

document.addEventListener('change', (event) => {
  if (event.target.id === 'itemsPanelPage') {
    activeFreeformPage = Number(event.target.value) || activeFreeformPage || 1;
    if (typeof syncBottomUtility === 'function') syncBottomUtility();
  }
  if (event.target.id === 'selectedItemMovePage') {
    pushStudioUndoSnapshot();
    moveLayoutItemToPage(activeFreeformItem, Number(event.target.value) || activeFreeformPage || 1);
  }
}, true);

document.addEventListener('keydown', (event) => {
  const target = event.target;
  const editing = target && (target.matches?.('input, textarea, select') || target.isContentEditable);
  if (editing) return;
  const key = event.key.toLowerCase();
  const modifier = event.ctrlKey || event.metaKey;
  if (modifier && key === 'c') {
    event.preventDefault();
    copyLayoutItem(activeFreeformItem);
    return;
  }
  if (modifier && key === 'v') {
    event.preventDefault();
    pushStudioUndoSnapshot();
    pasteLayoutItem(activeFreeformPage || 1);
    return;
  }
  if (modifier && key === 'd') {
    event.preventDefault();
    pushStudioUndoSnapshot();
    duplicateLayoutItem(activeFreeformItem);
  }
}, true);


/* Studio 2.6.1 inspector: selected-item properties, bounded measurements, and a live quality snapshot. */
function syncStudioInspector() {
  const root = document.getElementById('studioInspector');
  if (!root || !activeCV) return;
  let layout;
  try { layout = getFreeformLayout(activeCV); } catch (_) { return; }
  const keys = Object.keys(layout.items || {});
  const key = layout.items?.[activeFreeformItem] ? activeFreeformItem : (keys[0] || '');
  const item = key ? layout.items[key] : null;
  const label = root.querySelector('#inspectorSelectionLabel');
  if (label) label.textContent = item ? (typeof freeformItemLabel === 'function' ? freeformItemLabel(key, item) : key) : 'CV document';
  root.querySelectorAll('[data-inspector-align]').forEach((button) => {
    const selected = Boolean(item && (item.textAlign || 'left') === button.dataset.inspectorAlign);
    button.setAttribute('aria-pressed', String(selected));
    button.disabled = !item || Boolean(item.locked) || activeCV.layoutMode !== 'freeform';
  });
  root.querySelectorAll('[data-inspector-dimension]').forEach((input) => {
    const prop = input.dataset.inspectorDimension;
    if (item && Object.prototype.hasOwnProperty.call(item, prop) && document.activeElement !== input) input.value = Number(item[prop]).toFixed(1).replace(/\.0$/, '');
    input.disabled = !item || Boolean(item.locked) || activeCV.layoutMode !== 'freeform';
  });
  const summary = root.querySelector('#studioQualitySummary');
  const suggestions = root.querySelector('#studioQualitySuggestions');
  if (summary && typeof analyzeCV === 'function') {
    const result = analyzeCV(activeCV);
    const passed = result.details.filter((detail) => detail.ok).length;
    const count = result.details.length || 1;
    summary.innerHTML = `<div class="studio-quality-meter"><span class="studio-quality-ring" style="--quality:${Math.round(passed / count * 100)}%"><strong>${Math.round(passed / count * 100)}%</strong></span><span class="studio-quality-copy"><strong>${passed} of ${count} checks complete</strong><small>CV checklist, not an ATS score</small></span></div>`;
  }
  if (suggestions && typeof improvementSuggestions === 'function') {
    suggestions.innerHTML = improvementSuggestions(activeCV).slice(0, 3).map((text) => `<div class="studio-quality-suggestion">${escapeHtml(text)}</div>`).join('');
  }
}
window.syncStudioInspector = syncStudioInspector;

document.addEventListener('click', (event) => {
  const alignment = event.target.closest?.('[data-inspector-align]');
  if (!alignment || !activeCV) return;
  event.preventDefault();
  const value = alignment.dataset.inspectorAlign;
  if (!['left', 'center', 'right'].includes(value)) return;
  activeCV = collect();
  const layout = getFreeformLayout(activeCV);
  const item = layout.items[activeFreeformItem];
  if (!item || item.locked || activeCV.layoutMode !== 'freeform') return;
  pushStudioUndoSnapshot();
  item.textAlign = value;
  layout.items[activeFreeformItem] = item;
  activeCV.layout = layout;
  applyFreeformItemToNode(activeFreeformItem, item);
  finishFreeformChange(`Aligned ${value}`);
  syncStudioInspector();
});

document.addEventListener('change', (event) => {
  const input = event.target.closest?.('[data-inspector-dimension]');
  if (!input || !activeCV) return;
  const prop = input.dataset.inspectorDimension;
  if (!['x', 'y', 'width', 'height'].includes(prop)) return;
  activeCV = collect();
  const layout = getFreeformLayout(activeCV);
  const item = layout.items[activeFreeformItem];
  if (!item || item.locked || activeCV.layoutMode !== 'freeform') { syncStudioInspector(); return; }
  const page = layout.page || { widthMm: 210, heightMm: 297 };
  const minimum = prop === 'width' ? 12 : prop === 'height' ? 10 : 0;
  const maximum = prop === 'x' || prop === 'width' ? page.widthMm : page.heightMm;
  const raw = Number(input.value);
  if (!Number.isFinite(raw)) { syncStudioInspector(); return; }
  pushStudioUndoSnapshot();
  const value = Math.max(minimum, Math.min(maximum, raw));
  item[prop] = value;
  item.x = Math.min(Math.max(0, item.x), Math.max(0, page.widthMm - item.width));
  item.y = Math.min(Math.max(0, item.y), Math.max(0, page.heightMm - item.height));
  item.width = Math.max(12, Math.min(item.width, page.widthMm - item.x));
  item.height = Math.max(10, Math.min(item.height, page.heightMm - item.y));
  layout.items[activeFreeformItem] = clampFreeformItem(item, layout);
  activeCV.layout = layout;
  applyFreeformItemToNode(activeFreeformItem, layout.items[activeFreeformItem]);
  finishFreeformChange('Updated item dimensions');
  syncStudioInspector();
});


/* Thumbnails live inside a <button>; nested interactive elements would make the
   HTML parser close the tile early and spill the CV into the panel. */
function previewSafeCVHtml(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html || '');
  tpl.content.querySelectorAll('button, input, select, textarea, script').forEach((node) => node.remove());
  tpl.content.querySelectorAll('a').forEach((link) => {
    const span = document.createElement('span');
    span.className = link.className;
    span.innerHTML = link.innerHTML;
    link.replaceWith(span);
  });
  tpl.content.querySelectorAll('[contenteditable], [tabindex], [id]').forEach((node) => {
    node.removeAttribute('contenteditable');
    node.removeAttribute('tabindex');
    node.removeAttribute('id');
  });
  return tpl.innerHTML;
}

/* CVBuildr 2.6: compact design picker rows with bounded A4 miniatures. */
renderDesignPickerPreview = function(design, cv = activeCV || {}) {
  return `
    <span class="design-picker-thumb" aria-hidden="true">
      <span class="design-picker-mini-page">
        <span class="paper editor-paper generated-template design-${escapeHtml(design.id)} layout-${escapeHtml(design.layout)} style-${escapeHtml(design.style)} accent-${escapeHtml(design.accent)}" style="--gd-primary:${escapeHtml(design.primary)};--gd-secondary:${escapeHtml(design.secondary)};--gd-dark:${escapeHtml(design.dark)}">
          ${previewSafeCVHtml(renderCV(cv, 'generated'))}
        </span>
      </span>
    </span>
  `;
};

renderGeneratedDesignTiles = function() {
  const root = el('generatedDesignTiles');
  if (!root) return;
  const currentGenerated = workStorage().getItem('cv_generated_design') || '';
  const cv = collect();
  const picks = mostUsedGeneratedDesigns(cv).slice(0, 6);
  root.innerHTML = picks.map(({ design, used }) => {
    const usage = used ? `${used} saved project${used === 1 ? '' : 's'}` : (design.atsSafe ? 'ATS-friendly' : 'Visual layout');
    const kind = design.atsSafe ? 'ATS' : 'Visual';
    return `
      <button class="design-picker-tile ${design.id === currentGenerated ? 'active' : ''}" type="button" data-generated-design="${escapeHtml(design.id)}" aria-label="Use ${escapeHtml(design.name)}, ${kind}, ${usage}" title="${escapeHtml(design.name)}">
        ${renderDesignPickerPreview(design, cv)}
        <span class="design-picker-copy">
          <strong>${escapeHtml(design.name)}</strong>
          <small>${escapeHtml(`${kind} · ${usage}`)}</small>
        </span>
        <span class="design-picker-arrow" aria-hidden="true">›</span>
      </button>
    `;
  }).join('');
};

/* The reference workspace's left panel is organized around Pages and Layers.
   Assets are a second view, not an oversized second template gallery. */
let cvbuildrLayerPanelView = 'layers';
renderItemManagerPanel = function() {
  const root = el('itemsPanel');
  if (!root) return;
  const cv = activeCV || collect();
  const layout = getFreeformLayout(cv);
  const templatePages = cv.layoutMode !== 'freeform' ? getStudioRenderedPages() : [];
  const pageCount = cv.layoutMode !== 'freeform'
    ? Math.max(1, templatePages.length || 1)
    : Math.max(1, Number(layout.pageCount) || 1);
  activeFreeformPage = Math.min(pageCount, Math.max(1, Number(activeFreeformPage) || 1));
  const selected = layout.items[activeFreeformItem] || layout.items[firstFreeformItemKey(layout)] || {};
  const selectedCatalogIdentity = freeformItemCatalogIdentity(activeFreeformItem, selected);
  const visibleCatalogType = root.querySelector('.studio-assets-pane [data-item-catalog-type]')?.value;
  const pageOptions = Array.from({ length: pageCount }, (_, index) => {
    const page = index + 1;
    return `<option value="${page}" ${page === activeFreeformPage ? 'selected' : ''}>Page ${page}</option>`;
  }).join('');
  const pageButtons = Array.from({ length: pageCount }, (_, index) => {
    const page = index + 1;
    const itemCount = freeformItemEntries(layout).filter(([key, item]) => getStudioLayerPage(key, item) === page && !item.hidden).length;
    return `
      <button type="button" class="studio-page-layer ${page === activeFreeformPage ? 'active' : ''}" data-action="select-layout-page" data-page="${page}" aria-current="${page === activeFreeformPage ? 'page' : 'false'}">
        <span class="studio-page-layer-icon" aria-hidden="true">▤</span>
        <span class="studio-page-layer-copy"><strong>Page ${page}</strong><small>${itemCount} visible layer${itemCount === 1 ? '' : 's'}</small></span>
        <span class="studio-page-layer-eye" aria-hidden="true">◉</span>
      </button>
    `;
  }).join('');
  const layerRows = freeformItemEntries(layout)
    .filter(([key, item]) => getStudioLayerPage(key, item) === activeFreeformPage)
    .sort((a, b) => (Number(a[1].y) || 0) - (Number(b[1].y) || 0))
    .map(([key, item]) => {
      const identity = freeformItemCatalogIdentity(key, item);
      return `
      <div class="studio-layer-row ${key === activeFreeformItem ? 'active' : ''} ${item.hidden ? 'is-hidden' : ''}" title="${escapeHtml(`${identity.typeName} · ${identity.designName}`)}">
        <button type="button" class="studio-layer-select" data-freeform-select="${escapeHtml(key)}" aria-pressed="${key === activeFreeformItem}" aria-label="${escapeHtml(freeformItemLabel(key, item))}: ${escapeHtml(identity.typeName)}, ${escapeHtml(identity.designName)}">
          <span class="studio-layer-grip" aria-hidden="true">⠿</span>
          <span class="studio-layer-copy"><span class="studio-layer-label">${escapeHtml(freeformItemLabel(key, item))}</span><small>${escapeHtml(identity.typeName)} · ${escapeHtml(identity.designName)}</small><span class="studio-layer-tooltip" role="tooltip">${escapeHtml(identity.detail)}</span></span>
          ${item.locked ? '<span class="studio-layer-lock" aria-label="Locked">⌑</span>' : ''}
        </button>
        <button type="button" class="studio-layer-visibility" data-action="toggle-layout-item-visibility" data-freeform-key="${escapeHtml(key)}" aria-label="${item.hidden ? 'Show' : 'Hide'} ${escapeHtml(freeformItemLabel(key, item))}" aria-pressed="${!item.hidden}" title="${item.hidden ? 'Show layer' : 'Hide layer'}">${item.hidden ? '◌' : '◉'}</button>
      </div>
    `;
    }).join('');
  if (ITEM_CATALOG_TYPE_GROUPS.some((group) => group.id === visibleCatalogType)) {
    cvbuildrCatalogTypeSelection = visibleCatalogType;
  }
  if (!ITEM_CATALOG_TYPE_GROUPS.some((group) => group.id === cvbuildrCatalogTypeSelection)) {
    cvbuildrCatalogTypeSelection = selectedCatalogIdentity.typeId;
  }
  const assetCards = renderItemCatalogMarkup(cvbuildrCatalogTypeSelection);
  const pickerChoices = el('layoutItemPickerChoices');
  if (pickerChoices) pickerChoices.innerHTML = assetCards;
  root.innerHTML = `
    <div class="studio-layer-workspace" data-active-view="${cvbuildrLayerPanelView}">
      <div class="studio-layer-view-tabs" role="tablist" aria-label="Layer and asset views">
        <button type="button" role="tab" data-layer-view="layers" aria-selected="${cvbuildrLayerPanelView === 'layers'}" class="${cvbuildrLayerPanelView === 'layers' ? 'active' : ''}">Layers</button>
        <button type="button" role="tab" data-layer-view="assets" aria-selected="${cvbuildrLayerPanelView === 'assets'}" class="${cvbuildrLayerPanelView === 'assets' ? 'active' : ''}">Assets</button>
      </div>
      <section class="studio-layer-pane" data-layer-pane="layers" ${cvbuildrLayerPanelView !== 'layers' ? 'hidden' : ''}>
        <div class="studio-layer-section-head"><strong>Pages</strong><button type="button" data-action="add-layout-page" aria-label="Add page" title="Add page">＋</button></div>
        <div class="studio-page-layer-list">${pageButtons}</div>
        <div class="studio-layer-section-head studio-layer-heading"><strong>Layer</strong><span>${pageCount} page${pageCount === 1 ? '' : 's'}</span></div>
        <div class="studio-layer-list">${layerRows || '<p class="studio-layer-empty">No layers on this page. Open Assets to add a section or block.</p>'}</div>
        <div class="studio-layer-footer" title="${escapeHtml(selectedCatalogIdentity.detail)}"><span>Selected · ${escapeHtml(selectedCatalogIdentity.typeName)}</span><strong>${escapeHtml(freeformItemLabel(activeFreeformItem, selected))} · ${escapeHtml(selectedCatalogIdentity.designName)}</strong></div>
      </section>
      <section class="studio-layer-pane studio-assets-pane" data-layer-pane="assets" ${cvbuildrLayerPanelView !== 'assets' ? 'hidden' : ''}>
        <div class="studio-layer-section-head"><strong>Insert into page</strong><span>Page ${activeFreeformPage}</span></div>
        <label class="studio-asset-page-select">Target page<select id="itemsPanelPage">${pageOptions}</select></label>
        <p class="studio-layer-empty">Choose a section type, then select a design. The Studio adds it to the next open space on this page.</p>
        ${assetCards}
      </section>
    </div>
  `;
};

document.addEventListener('click', (event) => {
  const view = event.target.closest('[data-layer-view]');
  if (view) {
    event.preventDefault();
    cvbuildrLayerPanelView = view.dataset.layerView === 'assets' ? 'assets' : 'layers';
    renderItemManagerPanel();
    return;
  }
  const visibility = event.target.closest('[data-action="toggle-layout-item-visibility"]');
  if (visibility) {
    event.preventDefault();
    event.stopPropagation();
    const key = visibility.dataset.freeformKey;
    activeCV = collect();
    activeCV.layoutMode = 'freeform';
    const layout = getFreeformLayout(activeCV);
    if (!layout.items[key]) return;
    const pageBeforeVisibilityToggle = Number(layout.items[key].page) || activeFreeformPage;
    pushStudioUndoSnapshot();
    layout.items[key].hidden = !layout.items[key].hidden;
    activeCV.layout = normalizeFreeformLayout(layout);
    activeCV.freeformLayoutDirty = true;
    renderDynamicEditor(activeCV);
    refreshPreview();
    activeFreeformPage = Math.max(1, Math.min(getStudioPageCount(getFreeformLayout(activeCV)), Number(pageBeforeVisibilityToggle) || 1));
    const freeformPageControl = document.getElementById('freeformPage');
    if (freeformPageControl) freeformPageControl.value = String(activeFreeformPage);
    syncBottomUtility();
    renderItemManagerPanel();
    setStatus(`${layout.items[key].hidden ? 'Hidden' : 'Shown'} ${freeformItemLabel(key, layout.items[key])}`);
    return;
  }
  const action = event.target.closest('[data-action="select-layout-page"]');
  if (action && document.getElementById('studioTabItems')?.classList.contains('active')) {
    requestAnimationFrame(() => renderItemManagerPanel());
  }
});
