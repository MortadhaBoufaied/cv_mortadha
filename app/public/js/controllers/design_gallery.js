const CURATED_DESIGN_LIMIT = 50;
const ARCHIVE_BATCH_SIZE = 50;
let visibleDesignLimit = CURATED_DESIGN_LIMIT;
let lastFilterKey = '';
let gallerySampleCV = null;
let galleryExamples = [];
let gallerySettings = { designs: { hiddenGeneratedDesignIds: [] } };

async function loadGallerySettings() {
  try {
    const baseUrl = getApiBaseUrl();
    const url = baseUrl ? `${baseUrl}/api/settings` : '/api/settings';
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) return gallerySettings;
    const data = await response.json();
    gallerySettings = data.settings || gallerySettings;
  } catch (error) {
    // Static file usage keeps every generated design visible.
  }
  return gallerySettings;
}

function visibleGeneratedDesigns() {
  const hidden = new Set(gallerySettings.designs?.hiddenGeneratedDesignIds || []);
  const retired = window.RETIRED_DESIGN_IDS || new Set();
  return (GENERATED_DESIGNS || []).filter((design) => !hidden.has(design.id) && !retired.has(design.id));
}

async function loadGallerySampleCV() {
  // Public template previews always use fictional sample content. The owner's
  // private CV stays inside their workspace and is never rendered in the public gallery.
  gallerySampleCV = clone(window.DEFAULT_SAMPLE_CV || {});
}

function optionize(id, values) {
  const select = document.getElementById(id);
  if (!select || select.dataset.done) return;
  values.forEach((value) => {
    const option = document.createElement('option');
    option.value = value;
    // Human-readable labels: "left-rail" -> "Left rail", "ats" -> "ATS-friendly".
    option.textContent = value === 'ats' ? 'ATS-friendly' : String(value).replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
    select.appendChild(option);
  });
  select.dataset.done = '1';
}

async function applyTemplateAndGo(templateId, url) {
  const cv = await getCurrentCV();
  cv.template = templateId;
  cv.generatedDesignId = '';
  await saveCurrentCV(cv);
  workStorage().removeItem('cv_generated_design');
  workStorage().setItem('cv_template', templateId);
  if (isAdmin()) {
    location.href = editorHrefForCvDesign(cv, templateId, '');
    return;
  }
  const project = upsertWorkingProject(cv, {
    projectName: getCurrentProject()?.projectName || defaultProjectName(cv),
    designName: tname(templateId),
    template: templateId,
    generatedId: '',
    designColors: {},
    styleSettings: { variant: 'default', font: 'inter' },
    persistServer: false
  });
  if (!await saveProjectBeforeNavigation(project)) return;
  location.href = projectHref(project);
}

async function useGeneratedDesign(id) {
  const cv = await getCurrentCV();
  const design = (GENERATED_DESIGNS || []).find((item) => item.id === id);
  cv.generatedDesignId = id;
  await saveCurrentCV(cv);
  workStorage().setItem('cv_generated_design', id);
  if (isAdmin()) {
    location.href = editorHrefForCvDesign(cv, cv.template || 'aurora', id);
    return;
  }
  const project = upsertWorkingProject(cv, {
    projectName: getCurrentProject()?.projectName || defaultProjectName(cv),
    designName: design?.name || id,
    template: cv.template || 'aurora',
    generatedId: id,
    designColors: {},
    styleSettings: { variant: 'default', font: 'inter' },
    persistServer: false
  });
  if (!await saveProjectBeforeNavigation(project)) return;
  location.href = projectHref(project);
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

function buildCuratedDesigns(designs) {
  const seen = new Set();
  const curated = [];
  designs.forEach((design) => {
    const palette = String(design.name || '').split(' ')[0] || design.primary;
    const key = `${palette}-${design.layout}-${design.style}-${design.accent}-${design.atsSafe ? 'ats' : 'visual'}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (curated.length < CURATED_DESIGN_LIMIT) curated.push(design);
  });
  return curated;
}

function getCollectionDesigns() {
  const designs = visibleGeneratedDesigns();
  const collection = document.getElementById('collectionFilter')?.value || 'curated';
  return collection === 'all' ? designs : buildCuratedDesigns(designs);
}

function getFilteredDesigns() {
  const designs = getCollectionDesigns();
  const q = (document.getElementById('designSearch').value || '').toLowerCase();
  const collection = document.getElementById('collectionFilter')?.value || 'curated';
  const layout = document.getElementById('layoutFilter').value;
  const style = document.getElementById('styleFilter').value;
  const mode = document.getElementById('atsFilter').value;
  const key = JSON.stringify({ q, collection, layout, style, mode });
  if (key !== lastFilterKey) {
    visibleDesignLimit = CURATED_DESIGN_LIMIT;
    lastFilterKey = key;
  }
  return designs.filter((design) =>
    (!q || JSON.stringify(design).toLowerCase().includes(q))
    && (!layout || design.layout === layout)
    && (!style || design.style === style)
    && (!mode || (mode === 'ats' ? design.atsSafe : !design.atsSafe))
  );
}

function updateCurrentProjectLink() {
  const link = document.getElementById('currentProjectLink');
  if (!link || !gallerySampleCV) return;
  const project = getCurrentProject() || findProjectForCV(gallerySampleCV.id);
  link.href = project ? projectHref(project) : 'editor.html';
}

function renderFavoriteCard(template) {
  return `
    <article class="generated-card favorite-design-card">
      ${renderTemplatePreview(template.id)}
      <div class="generated-card-body">
        <h3>${escapeHtml(template.name)}</h3>
        <p><small>${escapeHtml(template.tone)}</small></p>
        <div class="design-card-actions"><button class="btn small" type="button" data-gallery-preview="template:${escapeHtml(template.id)}">Preview</button><button class="btn small" type="button" data-gallery-compare="template:${escapeHtml(template.id)}">Compare</button><button class="btn small primary" type="button" data-use-template="${escapeHtml(template.id)}" data-target="editor.html">Use</button></div>
      </div>
    </article>
  `;
}

function renderTemplatePreview(templateId) {
  const cv = gallerySampleCV || window.DEFAULT_SAMPLE_CV || {};
  return `
    <div class="design-mini-preview template-${escapeHtml(templateId)}">
      <div class="design-mini-scaler">
        <section class="paper editor-paper template-${escapeHtml(templateId)}">
          ${renderCV(cv, templateId)}
        </section>
      </div>
    </div>
  `;
}

function renderGeneratedPreview(design) {
  const cv = gallerySampleCV || window.DEFAULT_SAMPLE_CV || {};
  return `
    <div class="design-mini-preview">
      <div class="design-mini-scaler">
        <section class="paper editor-paper generated-template design-${escapeHtml(design.id)} layout-${escapeHtml(design.layout)} style-${escapeHtml(design.style)} accent-${escapeHtml(design.accent)}" style="--gd-primary:${escapeHtml(design.primary)};--gd-secondary:${escapeHtml(design.secondary)};--gd-dark:${escapeHtml(design.dark)}">
          ${renderCV(cv, 'generated')}
        </section>
      </div>
    </div>
  `;
}

function renderExamplePreview(cv) {
  const generated = designById(cv.generatedDesignId || '');
  if (generated) {
    return `
      <div class="design-mini-preview">
        <div class="design-mini-scaler">
          <section class="paper editor-paper generated-template design-${escapeHtml(generated.id)} layout-${escapeHtml(generated.layout)} style-${escapeHtml(generated.style)} accent-${escapeHtml(generated.accent)} ${projectCvStyleClass(cv)}"${projectCvStyleAttribute(cv, generated)}>
            ${renderCV(cv, 'generated')}
          </section>
        </div>
      </div>
    `;
  }
  const template = cv.template || 'aurora';
  return `
    <div class="design-mini-preview template-${escapeHtml(template)}">
      <div class="design-mini-scaler">
        <section class="paper editor-paper template-${escapeHtml(template)} ${projectCvStyleClass(cv)}"${projectCvStyleAttribute(cv)}>
          ${renderCV(cv, template)}
        </section>
      </div>
    </div>
  `;
}

function renderExampleCard(cv) {
  const generated = designById(cv.generatedDesignId || '');
  return `
    <article class="generated-card">
      ${renderExamplePreview(cv)}
      <div class="generated-card-body">
        <h3>${escapeHtml(cv.title || cv.basics?.name || 'Public CV example')}</h3>
        <p><small>${escapeHtml(generated?.name || tname(cv.template || 'aurora'))}</small></p>
        <div class="design-card-actions"><button class="btn small" type="button" data-gallery-preview="example:${escapeHtml(cv.id)}">Preview</button><button class="btn small" type="button" data-gallery-compare="example:${escapeHtml(cv.id)}">Compare</button><button class="btn small primary" type="button" data-use-example-cv="${escapeHtml(cv.id)}">Use example</button></div>
      </div>
    </article>
  `;
}

function renderCard(design) {
  return `
    <article class="generated-card">
      ${renderGeneratedPreview(design)}
      <div class="generated-card-body">
        <h3>${escapeHtml(design.name)}</h3>
        <p><small>Created by admin · ${design.atsSafe ? 'ATS-safer' : 'Visual'} · ${escapeHtml(design.layout)} · ${escapeHtml(design.style)}</small></p>
        <div class="design-card-actions"><button class="btn small" type="button" data-gallery-preview="generated:${escapeHtml(design.id)}">Preview</button><button class="btn small" type="button" data-gallery-compare="generated:${escapeHtml(design.id)}">Compare</button><button class="btn small primary" type="button" data-use-design="${escapeHtml(design.id)}">Use design</button></div>
      </div>
    </article>
  `;
}

function renderGeneratedDesigns() {
  const designs = visibleGeneratedDesigns();
  optionize('layoutFilter', [...new Set(designs.map((design) => design.layout))]);
  optionize('styleFilter', [...new Set(designs.map((design) => design.style))]);

  const filtered = getFilteredDesigns();
  const shown = filtered.slice(0, visibleDesignLimit);
  const collection = document.getElementById('collectionFilter')?.value || 'curated';
  const suffix = collection === 'all' ? 'available designs' : 'curated designs';
  document.getElementById('designCount').textContent = `Showing ${shown.length} of ${filtered.length} ${suffix}`;
  document.getElementById('generatedDesignGrid').innerHTML = shown.map(renderCard).join('');

  const loadMore = document.getElementById('loadMoreDesigns');
  loadMore.hidden = shown.length >= filtered.length;
}

function renderExampleDesigns() {
  const grid = document.getElementById('exampleDesignGrid');
  if (!grid) return;
  grid.innerHTML = galleryExamples.map(renderExampleCard).join('');
}

function renderFavoriteDesigns() {
  const grid = document.getElementById('favoriteDesignGrid');
  if (!grid) return;
  grid.innerHTML = FAVORITE_TEMPLATES.map(renderFavoriteCard).join('');
}

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-use-design]');
  if (button) await useGeneratedDesign(button.dataset.useDesign);

  const templateButton = event.target.closest('[data-use-template]');
  if (templateButton) {
    await applyTemplateAndGo(templateButton.dataset.useTemplate, templateButton.dataset.target || 'editor.html');
  }

  const exampleButton = event.target.closest('[data-use-example-cv]');
  if (exampleButton) await useExampleCvAndGo(exampleButton.dataset.useExampleCv);

  if (event.target.closest('#loadMoreDesigns')) {
    visibleDesignLimit += ARCHIVE_BATCH_SIZE;
    renderGeneratedDesigns();
  }
});

document.addEventListener('input', (event) => {
  if (event.target.closest('.gallery-controls')) renderGeneratedDesigns();
});

document.addEventListener('change', (event) => {
  if (event.target.closest('.gallery-controls')) renderGeneratedDesigns();
});

document.addEventListener('DOMContentLoaded', async () => {
  await initializeAuth();
  await loadGallerySettings();
  if (isAuthenticated() && !isAdmin()) await hydrateProjectsFromServer().catch(() => {});
  galleryExamples = (await loadLibrary({ forceFile: true }).catch(() => ({ cvs: [] }))).cvs || [];
  await loadGallerySampleCV();
  updateCurrentProjectLink();
  renderExampleDesigns();
  renderFavoriteDesigns();
  renderGeneratedDesigns();
});


/* Gallery preview and comparison use different cards/data while retaining the CVBuildr palette. */
let galleryCompareSelection = [];
let galleryPreviewToken = '';
function galleryTokenInfo(token) {
  const [kind, id] = String(token || '').split(':', 2);
  if (kind === 'template') {
    const item = FAVORITE_TEMPLATES.find((entry) => entry.id === id);
    return item ? { kind, id, title: item.name, meta: item.tone || 'Template layout', html: renderTemplatePreview(id), ats: true } : null;
  }
  if (kind === 'generated') {
    const item = (GENERATED_DESIGNS || []).find((entry) => entry.id === id);
    return item ? { kind, id, title: item.name, meta: `${item.atsSafe ? 'ATS-safer structure' : 'Visual layout'} · ${item.layout} · ${item.style}`, html: renderGeneratedPreview(item), ats: item.atsSafe } : null;
  }
  if (kind === 'example') {
    const item = galleryExamples.find((entry) => entry.id === id);
    return item ? { kind, id, title: item.title || item.basics?.name || 'CV example', meta: `${tname(item.template || 'aurora')} · Complete sample CV`, html: renderExamplePreview(item), ats: false } : null;
  }
  return null;
}
function openGalleryPreview(token) {
  const info = galleryTokenInfo(token);
  const dialog = document.getElementById('designPreviewDialog');
  if (!info || !dialog) return;
  galleryPreviewToken = token;
  document.getElementById('designPreviewTitle').textContent = info.title;
  document.getElementById('designPreviewMeta').textContent = info.meta;
  document.getElementById('designPreviewContent').innerHTML = info.html;
  document.getElementById('usePreviewDesign').dataset.galleryUse = token;
  dialog.showModal();
}
async function useExampleCvAndGo(id) {
  const cv = await selectCV(id);
  const generatedId = cv.generatedDesignId || '';
  if (isAdmin()) { location.href = editorHrefForCvDesign(cv, cv.template || 'aurora', generatedId); return; }
  const project = upsertWorkingProject(cv, {
    projectName: defaultProjectName(cv),
    designName: generatedId ? designLabel(cv.template, generatedId) : tname(cv.template || 'aurora'),
    template: cv.template || 'aurora', generatedId,
    designColors: cv.designColors || {},
    styleSettings: cv.styleSettings || { variant: 'default', font: 'inter' },
    persistServer: false
  });
  if (!await saveProjectBeforeNavigation(project)) return;
  location.href = projectHref(project);
}
function updateCompareTray() {
  const tray = document.getElementById('galleryCompareTray');
  if (!tray) return;
  tray.hidden = galleryCompareSelection.length === 0;
  const names = galleryCompareSelection.map((token) => galleryTokenInfo(token)?.title || token);
  document.getElementById('galleryCompareCount').textContent = `${galleryCompareSelection.length} of 2 designs selected`;
  document.getElementById('galleryCompareNames').textContent = names.join('  ·  ') || 'Choose two cards to compare.';
  document.getElementById('openGalleryCompare').disabled = galleryCompareSelection.length !== 2;
  document.querySelectorAll('[data-gallery-compare]').forEach((button) => {
    const selected = galleryCompareSelection.includes(button.dataset.galleryCompare);
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
    button.textContent = selected ? 'Selected' : 'Compare';
  });
}
function renderComparison() {
  const entries = galleryCompareSelection.map(galleryTokenInfo).filter(Boolean);
  if (entries.length !== 2) return;
  document.getElementById('designCompareContent').innerHTML = entries.map((info) => `
    <article class="gallery-compare-item"><div class="gallery-compare-item-preview">${info.html}</div><h3>${escapeHtml(info.title)}</h3><p>${escapeHtml(info.meta)}</p><button class="btn primary" type="button" data-compare-use="${escapeHtml(`${info.kind}:${info.id}`)}">Use this option</button></article>
  `).join('');
  document.getElementById('designCompareDialog').showModal();
}
async function useGalleryToken(token) {
  const info = galleryTokenInfo(token);
  if (!info) return;
  if (info.kind === 'template') return applyTemplateAndGo(info.id, 'editor.html');
  if (info.kind === 'generated') return useGeneratedDesign(info.id);
  if (info.kind === 'example') return useExampleCvAndGo(info.id);
}
document.addEventListener('click', async (event) => {
  const preview = event.target.closest('[data-gallery-preview]');
  if (preview) { openGalleryPreview(preview.dataset.galleryPreview); return; }
  const compare = event.target.closest('[data-gallery-compare]');
  if (compare) {
    const token = compare.dataset.galleryCompare;
    galleryCompareSelection = galleryCompareSelection.includes(token)
      ? galleryCompareSelection.filter((entry) => entry !== token)
      : [...galleryCompareSelection, token].slice(-2);
    updateCompareTray(); return;
  }
  if (event.target.closest('#clearGalleryCompare')) { galleryCompareSelection = []; updateCompareTray(); return; }
  if (event.target.closest('#openGalleryCompare')) { renderComparison(); return; }
  if (event.target.closest('[data-close-gallery-dialog]')) { event.target.closest('dialog')?.close(); return; }
  const usePreview = event.target.closest('[data-gallery-use]');
  if (usePreview) { const token = usePreview.dataset.galleryUse; document.getElementById('designPreviewDialog')?.close(); await useGalleryToken(token); return; }
  const useCompare = event.target.closest('[data-compare-use]');
  if (useCompare) { const token = useCompare.dataset.compareUse; document.getElementById('designCompareDialog')?.close(); await useGalleryToken(token); }
});
document.querySelectorAll('.gallery-dialog').forEach((dialog) => {
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => { document.querySelector('[data-gallery-preview]')?.focus({ preventScroll: true }); });
});
