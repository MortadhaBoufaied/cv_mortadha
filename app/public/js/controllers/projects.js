function projectPreview(cv, project) {
  const generated = designById(project.generatedId);
  if (generated) {
    return `
      <div class="design-mini-preview">
        <div class="design-mini-scaler">
          <section class="paper editor-paper generated-template design-${escapeHtml(generated.id)} layout-${escapeHtml(generated.layout)} style-${escapeHtml(generated.style)} accent-${escapeHtml(generated.accent)} ${projectCvStyleClass(project)}"${projectCvStyleAttribute(project, generated)}>
            ${renderCV(cv, 'generated')}
          </section>
        </div>
      </div>
    `;
  }
  const template = project.template || cv.template || 'aurora';
  return `
    <div class="design-mini-preview template-${escapeHtml(template)}">
      <div class="design-mini-scaler">
        <section class="paper editor-paper template-${escapeHtml(template)} ${projectCvStyleClass(project)}"${projectCvStyleAttribute(project)}>
          ${renderCV(cv, template)}
        </section>
      </div>
    </div>
  `;
}

const dashState = { searchIn: 'title', sort: 'updated', order: 'desc', query: '', items: [] };

function projectTitle(project, cv = {}) {
  return String(project.projectName || project.title || cv.title || 'Untitled draft');
}

function renderProject({ project, cv }) {
  const title = projectTitle(project, cv);
  const role = String(cv.basics?.headline || '').trim();
  const design = project.design || tname(project.template || cv.template || 'aurora');
  const score = Math.min(100, analyzeCV(cv).score || 0);
  return `
    <article class="dash-doc" aria-label="Resume: ${escapeHtml(title)}">
      <div class="dash-doc-thumb" data-open-project="${escapeHtml(project.id)}" aria-hidden="true">
        ${projectPreview(cv, project)}
      </div>
      <div class="dash-doc-meta">
        <strong title="${escapeHtml(title)}">${escapeHtml(title)}</strong>
        <small>${escapeHtml(role || design)}</small>
        <small class="dash-doc-sub">${escapeHtml(design)} · ${escapeHtml(formatEditedAgo(project.updatedAt))}</small>
        <div class="dash-doc-score" title="${score}% complete"><span style="width:${score}%"></span></div>
        ${draftCardActions(project, projectHref(project))}
      </div>
    </article>
  `;
}

function newResumeCard() {
  return `
    <a class="dash-doc dash-doc-new" href="editor.html?new=1">
      <span class="dash-doc-new-icon" aria-hidden="true"></span>
      <strong>New resume</strong>
      <small>Start from a blank page or an example</small>
    </a>
  `;
}

function sortedDashItems() {
  const query = dashState.query;
  const text = (item) => (dashState.searchIn === 'role'
    ? String(item.cv.basics?.headline || '')
    : projectTitle(item.project, item.cv)).toLowerCase();
  const filtered = query ? dashState.items.filter((item) => text(item).includes(query)) : [...dashState.items];
  const key = {
    updated: (item) => Date.parse(item.project.updatedAt) || 0,
    created: (item) => Date.parse(item.project.createdAt || item.project.updatedAt) || 0,
    title: (item) => projectTitle(item.project, item.cv).toLowerCase()
  }[dashState.sort];
  filtered.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    const cmp = typeof ka === 'string' ? ka.localeCompare(kb) : ka - kb;
    return dashState.order === 'asc' ? cmp : -cmp;
  });
  return filtered;
}

function renderDashCards() {
  const grid = document.getElementById('projectsGrid');
  if (!grid) return;
  const items = sortedDashItems();
  const count = document.getElementById('dashCount');
  if (count) count.textContent = String(items.length);
  if (!dashState.items.length) {
    grid.innerHTML = newResumeCard();
    return;
  }
  grid.innerHTML = items.length
    ? items.map(renderProject).join('') + (dashState.query ? '' : newResumeCard())
    : `<p class="dash-empty">No resume matches “${escapeHtml(dashState.query)}”.</p>`;
}

function renderDashSummary() {
  const items = dashState.items;
  const scores = items.map((item) => Math.min(100, analyzeCV(item.cv).score || 0));
  const average = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
  const designs = new Set();
  items.forEach(({ project }) => {
    designs.add(project.generatedId || project.template || '');
    (project.designHistory || []).forEach((entry) => designs.add(entry.generatedId || entry.template || entry.design || ''));
  });
  designs.delete('');
  const set = (id, value) => { const node = document.getElementById(id); if (node) node.textContent = value; };
  set('statResumes', String(items.length));
  set('statDesigns', String(designs.size));
  set('statComplete', `${average}%`);

  const latest = [...items].sort((a, b) => (Date.parse(b.project.updatedAt) || 0) - (Date.parse(a.project.updatedAt) || 0))[0];
  const latestResult = latest ? analyzeCV(latest.cv) : null;
  const latestScore = latestResult ? Math.min(100, latestResult.score) : 0;
  set('progressLatest', `${latestScore}%`);
  const bar = document.getElementById('progressLatestBar');
  if (bar) bar.style.width = `${latestScore}%`;
  const hint = document.getElementById('progressLatestHint');
  if (hint) {
    const missing = latestResult ? latestResult.details.filter((detail) => !detail.ok).map((detail) => detail.name.toLowerCase()) : [];
    hint.textContent = !latest
      ? 'Create your first resume to see what is missing.'
      : missing.length
        ? `Missing: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}.`
        : 'Every section is filled in.';
  }
  const withRole = items.filter(({ cv }) => String(cv.basics?.headline || '').trim()).length;
  const withResults = items.filter(({ cv }) => /\d+|%/.test(JSON.stringify([cv.experience || [], cv.projects || []]))).length;
  const steps = [
    ['Resumes created', items.length],
    ['Designs tried', designs.size],
    ['Resumes with a target role', withRole],
    ['Resumes with measurable results', withResults],
    ['Average completeness', `${average}%`]
  ];
  const list = document.getElementById('dashSteps');
  if (list) list.innerHTML = steps.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(String(value))}</dd></div>`).join('');
}

function setDashLocked(html) {
  const grid = document.getElementById('projectsGrid');
  document.getElementById('dashTools')?.setAttribute('hidden', '');
  document.querySelector('.dash-list-head')?.setAttribute('hidden', '');
  if (grid) grid.innerHTML = html;
}

async function renderProjectsPage() {
  await initializeAuth();
  const account = getAccount();
  const first = String(account.name || account.email.split('@')[0] || '').trim().split(/\s+/)[0];
  const greeting = document.getElementById('dashGreeting');
  if (greeting) greeting.textContent = account.signedIn && first ? `Hello, ${first}` : 'Your resumes';
  if (isAdmin()) {
    setDashLocked('<div class="empty-state"><span class="empty-state-icon" aria-hidden="true"></span><div><h3>Admin workspace</h3><p>Admin accounts do not have personal drafts. Use Studio to publish public CV examples.</p></div><div class="empty-state-actions"><a class="btn primary" href="editor.html">Open Studio</a></div></div>');
    return;
  }
  if (!isAuthenticated()) {
    setDashLocked('<div class="empty-state"><span class="empty-state-icon" aria-hidden="true"></span><div><h3>Sign in to see your drafts</h3><p>Drafts are saved to your account. Guest work only lasts until you close the browser.</p></div><div class="empty-state-actions"><a class="btn primary" href="account.html">Sign in</a><a class="btn" href="editor.html">Continue as guest</a></div></div>');
    renderDashSummary();
    return;
  }
  await hydrateProjectsFromServer().catch(() => {});
  const projects = loadProjects();
  const openStudio = document.getElementById('projectsOpenStudio');
  if (openStudio) {
    const last = getLastProject();
    openStudio.href = last ? projectHref(last) : 'editor.html';
    openStudio.hidden = !last;
  }
  dashState.items = await Promise.all(projects.map(async (project) => ({
    project,
    cv: project.cvData || await getCVById(project.cvId).catch(() => ({})) || {}
  })));
  renderDashSummary();
  renderDashCards();
}

document.addEventListener('click', (event) => {
  const seg = event.target.closest('[data-dash-in], [data-dash-sort], [data-dash-order]');
  if (!seg) return;
  const group = seg.parentElement;
  group.querySelectorAll('button').forEach((button) => button.setAttribute('aria-pressed', String(button === seg)));
  if (seg.dataset.dashIn) dashState.searchIn = seg.dataset.dashIn;
  if (seg.dataset.dashSort) {
    dashState.sort = seg.dataset.dashSort;
    // Titles read naturally A→Z; dates newest first.
    const order = dashState.sort === 'title' ? 'asc' : 'desc';
    dashState.order = order;
    document.querySelectorAll('[data-dash-order]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.dashOrder === order)));
  }
  if (seg.dataset.dashOrder) dashState.order = seg.dataset.dashOrder;
  renderDashCards();
});

document.addEventListener('input', (event) => {
  if (event.target.id !== 'dashSearch') return;
  dashState.query = event.target.value.trim().toLowerCase();
  renderDashCards();
});

document.addEventListener('click', async (event) => {
  const deleteButton = event.target.closest('[data-delete-project]');
  if (deleteButton) {
    event.preventDefault();
    event.stopPropagation();
    const project = getProjectById(deleteButton.dataset.deleteProject);
    if (!project) return;
    const ok = await uiConfirm(`“${project.projectName}” will be removed from your saved drafts.`, { title: 'Remove this draft?', okLabel: 'Remove draft' });
    if (!ok) return;
    try {
      await deleteProject(project.id);
      await renderProjectsPage();
    } catch (error) {
      uiAlert(error.message || 'Please try again.', { title: 'Could not delete the draft' });
    }
    return;
  }

  const card = event.target.closest('[data-open-project]');
  if (!card) return;
  event.preventDefault();
  const project = getProjectById(card.dataset.openProject);
  if (!project) return;
  activateProject(project);
  const cv = project.cvData ? await saveCurrentCV(project.cvData) : await selectCV(project.cvId);
  if (!project.generatedId && project.template) {
    cv.template = project.template;
    await saveCurrentCV(cv);
  }
  location.href = projectHref(project);
});

document.addEventListener('DOMContentLoaded', renderProjectsPage);
