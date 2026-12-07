let homeGuestSessionsAllowed = true;

function loadHomeProjects() {
  if (typeof isAdmin === 'function' && isAdmin()) return [];
  return loadProjects();
}

function findGeneratedDesign(id) {
  return designById(id);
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

function renderProjectPreview(cv, project) {
  const generated = findGeneratedDesign(project.generatedId);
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

function renderCvExamplePreview(cv) {
  const generated = findGeneratedDesign(cv.generatedDesignId || '');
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

async function renderProjectCard(project) {
  const cv = project.cvData || await getCVById(project.cvId);
  const href = projectHref(project);
  return `
    <article class="project-recent-card" aria-label="Draft: ${escapeHtml(project.projectName || project.title || cv.title || 'Untitled draft')}">
      ${renderProjectPreview(cv, project)}
      <div class="project-recent-meta">
        <strong>${escapeHtml(project.projectName || project.title || cv.title || 'Untitled draft')}</strong>
        <small>${escapeHtml(project.design || tname(project.template || cv.template || 'aurora'))}, ${escapeHtml(formatEditedAgo(project.updatedAt))}</small>
        ${draftCardActions(project, href)}
      </div>
    </article>
  `;
}

function renderCvCard(cv) {
  const generated = findGeneratedDesign(cv.generatedDesignId || '');
  return `
    <article class="template-card cv-library-card home-cv-card" aria-label="CV example: ${escapeHtml(cv.title || cv.basics?.name || 'Sample CV')}">
      ${renderCvExamplePreview(cv)}
      <div class="home-cv-meta">
        <strong>${escapeHtml(cv.title || cv.basics?.name)}</strong>
        <small>${escapeHtml(generated?.name || tname(cv.template || 'aurora'))}</small>
        <a class="btn small project-card-open" href="${!isAuthenticated() && !homeGuestSessionsAllowed ? 'account.html?reason=guest-disabled' : 'editor.html'}" data-select-cv="${escapeHtml(cv.id)}">Use this example</a>
      </div>
    </article>
  `;
}

async function renderDashboard() {
  await initializeAuth();
  try {
    const settingsResponse = await fetch('/api/settings', { cache: 'no-store' });
    if (settingsResponse.ok) {
      const settingsData = await settingsResponse.json();
      homeGuestSessionsAllowed = settingsData.settings?.platform?.allowGuestSession !== false;
    }
  } catch (_) { /* Preserve guest access if public settings are temporarily unavailable. */ }
  const admin = typeof isAdmin === 'function' && isAdmin();
  if (isAuthenticated() && !admin) await hydrateProjectsFromServer().catch(() => {});
  const grid = document.getElementById('templateGrid');
  if (!grid) return;
  await loadLibrary({ forceFile: true }).catch(() => {});
  const cvs = await getAllCVs();
  const count = document.getElementById('libraryCount');
  if (count) count.textContent = `${cvs.length} ready-to-edit examples. Pick one and replace the text with yours.`;
  // Two full rows on the home page; the gallery lists everything.
  grid.innerHTML = cvs.slice(0, 8).map(renderCvCard).join('');
  const heroPreview = document.getElementById('homeHeroPreview');
  if (heroPreview && cvs.length) {
    // Show a fictional sample in the hero, never a personal CV.
    const sample = cvs.find((cv) => /sample/i.test(`${cv.id} ${cv.title}`)) || cvs.find((cv) => !/personal|mortadha/i.test(cv.id)) || cvs[0];
    heroPreview.innerHTML = renderCvExamplePreview(sample);
  }

  const projectGrid = document.getElementById('projectGrid');
  if (projectGrid) {
    if (admin) {
      projectGrid.innerHTML = '<div class="empty-state"><span class="empty-state-icon" aria-hidden="true"></span><div><h3>Admin workspace</h3><p>Admin accounts publish the public CV examples. Personal drafts are turned off.</p></div><div class="empty-state-actions"><a class="btn primary" href="editor.html">Edit public examples</a></div></div>';
    } else if (!isAuthenticated()) {
      projectGrid.innerHTML = '<div class="empty-state"><span class="empty-state-icon" aria-hidden="true"></span><div><h3>Keep your work safe</h3><p>You can edit as a guest, but guest work is lost when you close the browser. Sign in to save drafts to your account.</p></div><div class="empty-state-actions"><a class="btn primary" href="account.html">Sign in to save drafts</a><a class="btn" href="editor.html">Try it as a guest</a></div></div>';
    } else {
      const projects = loadHomeProjects().slice(0, 8);
      projectGrid.innerHTML = projects.length
        ? (await Promise.all(projects.map(renderProjectCard))).join('')
        : '<div class="empty-state"><span class="empty-state-icon" aria-hidden="true"></span><div><h3>No drafts yet</h3><p>Start from an example below or a blank CV. Saved drafts will show up here.</p></div><div class="empty-state-actions"><a class="btn primary" href="editor.html?new=1">Start a new CV</a></div></div>';
    }
  }

  const openStudio = document.getElementById('homeOpenStudio');
  if (openStudio) {
    const last = admin ? null : getLastProject();
    openStudio.textContent = admin ? 'Edit public examples' : (last ? 'Continue your CV' : 'Start your CV');
    openStudio.href = !admin && !isAuthenticated() && !homeGuestSessionsAllowed
      ? 'account.html?reason=guest-disabled'
      : (last ? projectHref(last) : 'editor.html');
  }
  if (!admin && !isAuthenticated() && !homeGuestSessionsAllowed) {
    document.querySelectorAll('a[href^="editor.html"]').forEach((link) => {
      link.href = 'account.html?reason=guest-disabled';
    });
  }
}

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
      await renderDashboard();
    } catch (error) {
      uiAlert(error.message || 'Please try again.', { title: 'Could not delete the draft' });
    }
    return;
  }

  const edit = event.target.closest('[data-select-cv]');
  if (edit) {
    event.preventDefault();
    if (!isAuthenticated() && !homeGuestSessionsAllowed) {
      window.location.href = 'account.html?reason=guest-disabled';
      return;
    }
    setCurrentProjectId('');
    workStorage().removeItem('cv_generated_design');
    const cv = await selectCV(edit.dataset.selectCv);
    if (typeof isAdmin === 'function' && isAdmin()) {
      location.href = editorHrefForCvDesign
        ? editorHrefForCvDesign(cv, cv.template || 'aurora', cv.generatedDesignId || '')
        : `editor.html?cv=${encodeURIComponent(cv.id)}&design=${encodeURIComponent(cv.template || 'aurora')}`;
      return;
    }
    const project = upsertWorkingProject(cv, {
      projectName: defaultProjectName(cv),
      designName: cv.generatedDesignId ? designLabel(cv.template, cv.generatedDesignId) : tname(cv.template),
      template: cv.template,
      generatedId: cv.generatedDesignId || '',
      designColors: cv.designColors || {},
      styleSettings: cv.styleSettings || { variant: 'default', font: 'inter' },
      persistServer: false
    });
    if (!await saveProjectBeforeNavigation(project)) return;
    location.href = projectHref(project);
    return;
  }

  const projectCard = event.target.closest('[data-open-project]');
  if (projectCard) {
    event.preventDefault();
    const project = getProjectById(projectCard.dataset.openProject);
    if (!project) return;
    activateProject(project);
    const cv = project.cvData ? await saveCurrentCV(project.cvData) : await selectCV(project.cvId);
    if (!project.generatedId && project.template) {
      cv.template = project.template;
      await saveCurrentCV(cv);
    }
    location.href = projectHref(project);
  }
});

document.addEventListener('DOMContentLoaded', renderDashboard);
