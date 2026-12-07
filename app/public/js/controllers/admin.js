const ADMIN_TEMPLATE_SETTINGS = [
  ['aurora', 'Aurora Tech'],
  ['minimal', 'Minimal Executive'],
  ['sapphire', 'Sapphire Sidebar'],
  ['emerald', 'Emerald Developer'],
  ['noir', 'Luxury Noir'],
  ['classic', 'ATS Classic'],
  ['legacy-sectionline', 'Classic Section Lines'],
  ['legacy-sidebar', 'Mortadha Boufaied'],
  ['manuscript', 'Manuscript Editorial']
];

let currentAdminSettings = {};
let currentAdminLibrary = { cvs: [] };
let currentAdminPublishedDesigns = [];
let selectedAdminCvId = '';

function cell(value) {
  return `<td>${escapeHtml(value || '')}</td>`;
}

function colorInput(templateId, key, value) {
  return `
    <label class="admin-color-cell">
      <input type="color" data-template-color="${escapeHtml(templateId)}" data-color-key="${escapeHtml(key)}" value="${escapeHtml(value || '#111827')}">
    </label>
  `;
}

function renderAdminSettings(settings = {}) {
  currentAdminSettings = settings;
  const colors = settings.templateColors || {};
  const platform = settings.platform || {};
  const rows = ADMIN_TEMPLATE_SETTINGS.map(([id, name]) => {
    const item = colors[id] || {};
    return `
      <tr>
        <td><b>${escapeHtml(name)}</b><br><small>Created by admin · ${escapeHtml(id)}</small></td>
        <td>${colorInput(id, 'primary', item.primary)}</td>
        <td>${colorInput(id, 'secondary', item.secondary)}</td>
        <td>${colorInput(id, 'dark', item.dark)}</td>
      </tr>
    `;
  });
  const visibleRows = rows.slice(0, 4).join('');
  const additionalRows = rows.slice(4).join('');
  document.getElementById('adminSettings').innerHTML = `
    <div class="admin-settings-grid">
      <div class="admin-setting-note" role="note">
        <b>AI job matching</b>
        <p>AI-powered job matching is not available in this release. No semantic or AI match score is generated.</p>
      </div>
      <label class="checkbox-row">Guest session drafts
        <input id="adminAllowGuestSession" type="checkbox" ${platform.allowGuestSession === false ? '' : 'checked'}>
      </label>
    </div>
    <div class="table-panel admin-color-table">
      <table>
        <thead><tr><th>Template</th><th>Primary</th><th>Soft</th><th>Text</th></tr></thead>
        <tbody>${visibleRows}</tbody>
      </table>
    </div>
    ${additionalRows ? `<details class="admin-more-colors"><summary>Show ${rows.length - 4} more template defaults</summary><div class="table-panel admin-color-table"><table><thead><tr><th>Template</th><th>Primary</th><th>Soft</th><th>Text</th></tr></thead><tbody>${additionalRows}</tbody></table></div></details>` : ''}
    <div class="editor-actions-row">
      <button class="btn primary" type="submit">Save admin settings</button>
      <span class="status-line" id="adminSettingsStatus">${settings.updatedAt ? `Updated ${escapeHtml(new Date(settings.updatedAt).toLocaleString())}` : ''}</span>
    </div>
  `;
}

function collectAdminSettings() {
  const templateColors = {};
  document.querySelectorAll('[data-template-color]').forEach((input) => {
    const id = input.dataset.templateColor;
    const key = input.dataset.colorKey;
    templateColors[id] = templateColors[id] || {};
    templateColors[id][key] = input.value;
  });
  return {
    templateColors,
    platform: {
      allowGuestSession: Boolean(document.getElementById('adminAllowGuestSession')?.checked)
    },
    designs: {
      hiddenGeneratedDesignIds: currentAdminSettings.designs?.hiddenGeneratedDesignIds || []
    }
  };
}

function hiddenGeneratedDesignIds(settings = currentAdminSettings) {
  return new Set(settings.designs?.hiddenGeneratedDesignIds || []);
}

function renderAdminDesignVisibility(settings = currentAdminSettings) {
  currentAdminSettings = settings || currentAdminSettings;
  const root = document.getElementById('adminGeneratedDesignList');
  const status = document.getElementById('adminDesignStatus');
  if (!root) return;
  const designs = window.GENERATED_DESIGNS || [];
  const hidden = hiddenGeneratedDesignIds();
  const query = String(document.getElementById('adminDesignSearch')?.value || '').trim().toLowerCase();
  const filtered = designs.filter((design) => {
    const haystack = `${design.id} ${design.name} ${design.layout} ${design.style} ${design.accent}`.toLowerCase();
    return !query || haystack.includes(query);
  });
  if (status) status.textContent = `${hidden.size} removed / ${designs.length} generated designs`;
  root.innerHTML = filtered.map((design) => {
    const removed = hidden.has(design.id);
    return `
      <article class="admin-design-row ${removed ? 'removed' : ''}">
        <span class="admin-design-swatch" style="--swatch:${escapeHtml(design.primary || '#2563eb')}"></span>
        <div>
          <strong>${escapeHtml(design.name || design.id)}</strong>
          <small>Created by admin · ${escapeHtml(design.id)} / ${escapeHtml(design.layout)} / ${escapeHtml(design.style)}</small>
        </div>
        <button class="btn small ${removed ? '' : 'danger'}" type="button" data-toggle-generated-design="${escapeHtml(design.id)}">
          ${removed ? 'Restore' : 'Remove from list'}
        </button>
      </article>
    `;
  }).join('') || '<p class="muted-line compact">No matching generated designs.</p>';
}

function renderAdminPublishedDesigns(designs = currentAdminPublishedDesigns) {
  currentAdminPublishedDesigns = Array.isArray(designs) ? designs.filter((design) => design.owner === 'admin') : [];
  const root = document.getElementById('adminPublishedDesignList');
  if (!root) return;
  const count = document.getElementById('adminPublishedDesignCount');
  const query = String(document.getElementById('adminPublishedDesignSearch')?.value || '').trim().toLowerCase();
  const visible = currentAdminPublishedDesigns.filter((design) => !query || `${design.name} ${design.base?.id}`.toLowerCase().includes(query));
  if (count) count.textContent = `${currentAdminPublishedDesigns.length} published`;
  root.innerHTML = visible.map((design) => {
    const base = design.base?.id || 'template';
    const color = design.styleSettings?.variant === 'colored' ? design.colors?.primary : '#64748b';
    const palette = design.styleSettings?.variant === 'colored' ? 'Custom palette' : 'Original colors';
    const editorUrl = `editor.html?adminDesign=${encodeURIComponent(design.id)}`;
    return `
      <article class="admin-published-design-row">
        <span class="admin-design-swatch" style="--swatch:${escapeHtml(color)}" aria-hidden="true"></span>
        <div class="admin-published-design-copy"><strong>${escapeHtml(design.name)}</strong><small>Created by admin · ${escapeHtml(base)} · ${palette}${design.styleSettings?.variant === 'colored' ? ` · ${escapeHtml(design.styleSettings.font || 'inter')}` : ''}</small></div>
        <div class="admin-published-design-actions"><a class="btn small" href="${escapeHtml(editorUrl)}">Edit in Studio</a><button class="btn small danger" type="button" data-delete-admin-design="${escapeHtml(design.id)}">Delete</button></div>
      </article>
    `;
  }).join('') || `<div class="admin-design-empty"><strong>${query ? 'No matching published designs' : 'No default designs yet'}</strong><p>${query ? 'Try a different search.' : 'Create a design in Studio and publish it for everyone.'}</p></div>`;
}

async function deleteAdminPublishedDesign(designId) {
  const design = currentAdminPublishedDesigns.find((item) => item.id === designId);
  if (!design || !(await uiConfirm(`“${design.name}” will be removed from the Studio design list for every user. Existing CVs keep their saved look.`, { title: 'Delete this published design?', okLabel: 'Delete design', danger: true }))) return;
  try {
    await apiJson(`/api/designs/${encodeURIComponent(designId)}`, { method: 'DELETE' });
    const data = await apiJson('/api/designs');
    renderAdminPublishedDesigns(data.designs);
  } catch (error) {
    uiAlert(error.message || 'Could not delete this design.', { title: 'Unable to delete design' });
  }
}

function renderAdminLibrary(library = {}) {
  currentAdminLibrary = library && Array.isArray(library.cvs) ? library : { cvs: [] };
  const textarea = document.getElementById('adminCvLibraryJson');
  if (textarea) textarea.value = JSON.stringify(currentAdminLibrary, null, 2);
  const count = document.getElementById('adminCvCount');
  if (count) count.textContent = `${currentAdminLibrary.cvs.length} total`;
  if (!currentAdminLibrary.cvs.some((cv) => cv.id === selectedAdminCvId)) {
    selectedAdminCvId = currentAdminLibrary.defaultCvId || currentAdminLibrary.cvs[0]?.id || '';
  }
  renderAdminCvList();
  renderSelectedAdminCv();
  const status = document.getElementById('adminCvLibraryStatus');
  if (status) status.textContent = currentAdminLibrary.cvs.length ? `${currentAdminLibrary.cvs.length} examples loaded` : 'No CV examples yet';
}

function renderAdminCvList() {
  const root = document.getElementById('adminCvList');
  if (!root) return;
  const query = String(document.getElementById('adminCvSearch')?.value || '').trim().toLowerCase();
  const examples = currentAdminLibrary.cvs.filter((cv) => {
    const basics = cv.basics || {};
    return `${cv.title || ''} ${cv.id || ''} ${basics.name || ''} ${basics.headline || ''}`.toLowerCase().includes(query);
  });
  root.innerHTML = examples.map((cv) => {
    const basics = cv.basics || {};
    const isDefault = cv.id === currentAdminLibrary.defaultCvId;
    return `
      <button class="admin-cv-list-item ${cv.id === selectedAdminCvId ? 'selected' : ''}" type="button" data-admin-cv-select="${escapeHtml(cv.id)}" aria-pressed="${cv.id === selectedAdminCvId}">
        <span class="admin-cv-list-title">${escapeHtml(cv.title || 'Untitled CV')}</span>
        <span class="admin-cv-list-subtitle">${escapeHtml(basics.name || 'Candidate name')} · ${escapeHtml(basics.headline || 'No role added')}</span>
        <span class="admin-cv-list-meta">${isDefault ? '<span class="admin-cv-default">Default example</span>' : ''}<span>${escapeHtml(cv.id || '')}</span></span>
      </button>
    `;
  }).join('') || '<p class="muted-line compact">No CV examples match your search.</p>';
}

function renderSelectedAdminCv() {
  const form = document.getElementById('adminCvQuickForm');
  const deleteButton = document.getElementById('adminDeleteCvExample');
  if (!form) return;
  const cv = currentAdminLibrary.cvs.find((item) => item.id === selectedAdminCvId);
  if (!cv) {
    form.innerHTML = '<div class="admin-cv-empty"><h3>No example selected</h3><p>Add a CV example to start building the public library.</p></div>';
    if (deleteButton) deleteButton.disabled = true;
    return;
  }
  const basics = cv.basics || {};
  form.innerHTML = `
    <div class="admin-cv-editor-heading"><div><p class="eyebrow">Selected example</p><h3>${escapeHtml(cv.title || 'Untitled CV')}</h3></div><span class="pill">${escapeHtml(cv.template || 'Aurora')}</span></div>
    <input type="hidden" name="id" value="${escapeHtml(cv.id)}">
    <label>CV display name<input name="title" maxlength="120" value="${escapeHtml(cv.title || '')}" required></label>
    <div class="admin-cv-form-grid">
      <label>Candidate name<input name="candidateName" maxlength="100" value="${escapeHtml(basics.name || '')}" required></label>
      <label>Professional headline<input name="headline" maxlength="160" value="${escapeHtml(basics.headline || '')}" required></label>
      <label>Email<input name="email" type="email" maxlength="254" value="${escapeHtml(basics.email || '')}"></label>
      <label>Phone<input name="phone" maxlength="40" value="${escapeHtml(basics.phone || '')}"></label>
    </div>
    <p class="muted-line compact">Edit the main identity fields here. Use the advanced JSON editor for experience, projects, education, and detailed layout data.</p>
  `;
  if (deleteButton) deleteButton.disabled = false;
}

function selectAdminCvExample(cvId) {
  selectedAdminCvId = cvId;
  renderAdminCvList();
  renderSelectedAdminCv();
}

async function addAdminCvExample() {
  const id = `sample-${Date.now().toString(36)}`;
  const cv = {
    id,
    title: 'New CV example',
    template: 'aurora',
    basics: { name: 'Candidate name', headline: 'Professional title', email: '', phone: '' },
    profile: '', skills: [], experience: [], projects: [], education: [], certifications: [], languages: [], interests: [], links: [],
    source: 'admin-studio'
  };
  const data = await apiJson('/api/admin/cv-library/cvs', { method: 'PUT', body: { cv } });
  renderAdminLibrary(data.library);
  selectAdminCvExample(id);
  const status = document.getElementById('adminCvQuickStatus');
  if (status) status.textContent = 'Example created. Complete its content in the advanced editor.';
}

async function saveSelectedAdminCv(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const previous = currentAdminLibrary.cvs.find((item) => item.id === selectedAdminCvId);
  if (!previous) return;
  const values = new FormData(form);
  const cv = {
    ...previous,
    title: String(values.get('title') || '').trim(),
    basics: {
      ...(previous.basics || {}),
      name: String(values.get('candidateName') || '').trim(),
      headline: String(values.get('headline') || '').trim(),
      email: String(values.get('email') || '').trim(),
      phone: String(values.get('phone') || '').trim()
    }
  };
  const status = document.getElementById('adminCvQuickStatus');
  try {
    if (!cv.title || !cv.basics.name || !cv.basics.headline) throw new Error('CV name, candidate name, and headline are required.');
    const data = await apiJson('/api/admin/cv-library/cvs', { method: 'PUT', body: { cv } });
    renderAdminLibrary(data.library);
    selectAdminCvExample(cv.id);
    if (status) status.textContent = 'Example saved successfully.';
  } catch (error) {
    if (status) status.textContent = error.message;
  }
}

async function deleteSelectedAdminCv() {
  const cv = currentAdminLibrary.cvs.find((item) => item.id === selectedAdminCvId);
  if (!cv || !(await uiConfirm(`“${cv.title || cv.id}” will be removed from the public CV examples.`, { title: 'Delete this example?', okLabel: 'Delete example' }))) return;
  const data = await apiJson(`/api/admin/cv-library/cvs/${encodeURIComponent(cv.id)}`, { method: 'DELETE' });
  selectedAdminCvId = data.library.defaultCvId || data.library.cvs[0]?.id || '';
  renderAdminLibrary(data.library);
  const status = document.getElementById('adminCvQuickStatus');
  if (status) status.textContent = 'Example deleted.';
}

async function saveAdminSettings(event) {
  event.preventDefault();
  const data = await apiJson('/api/admin/settings', {
    method: 'PUT',
    body: { settings: collectAdminSettings() }
  });
  renderAdminSettings(data.settings);
  renderAdminDesignVisibility(data.settings);
  document.getElementById('adminSettingsStatus').textContent = 'Saved';
}

async function saveHiddenGeneratedDesigns(hiddenIds) {
  const settings = {
    ...collectAdminSettings(),
    designs: {
      hiddenGeneratedDesignIds: [...new Set(hiddenIds)].filter(Boolean)
    }
  };
  const data = await apiJson('/api/admin/settings', {
    method: 'PUT',
    body: { settings }
  });
  renderAdminSettings(data.settings);
  renderAdminDesignVisibility(data.settings);
}

async function toggleGeneratedDesignVisibility(designId) {
  const hidden = hiddenGeneratedDesignIds();
  if (hidden.has(designId)) hidden.delete(designId);
  else hidden.add(designId);
  await saveHiddenGeneratedDesigns([...hidden]);
}

async function loadAdminLibrary() {
  const data = await apiJson('/api/admin/cv-library');
  renderAdminLibrary(data.library);
}

async function saveAdminLibrary(event) {
  event.preventDefault();
  const textarea = document.getElementById('adminCvLibraryJson');
  const status = document.getElementById('adminCvLibraryStatus');
  try {
    const library = JSON.parse(textarea?.value || '{}');
    if (!Array.isArray(library.cvs)) throw new Error('The JSON must include a cvs array.');
    const data = await apiJson('/api/admin/cv-library', {
      method: 'PUT',
      body: { library }
    });
    renderAdminLibrary(data.library);
    if (status) status.textContent = 'CV library saved successfully.';
  } catch (error) {
    if (status) status.textContent = error.message;
  }
}

async function updateUserRole(userId, role) {
  await apiJson(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PUT',
    body: { role }
  });
  await renderAdmin();
}

async function deleteAdminProject(projectId) {
  const ok = await uiConfirm('This permanently removes the draft from its owner’s account.', { title: 'Delete this draft?', okLabel: 'Delete draft' });
  if (!ok) return;
  await apiJson(`/api/admin/projects/${encodeURIComponent(projectId)}`, { method: 'DELETE' });
  await renderAdmin();
}

async function renderAdmin() {
  await initializeAuth();
  if (!isAdmin()) {
    document.getElementById('adminSummary').innerHTML = '<div class="empty-state"><span class="empty-state-icon" aria-hidden="true"></span><div><h3>Admin sign-in required</h3><p>Sign in with the administrator account to manage examples, designs and users.</p></div><div class="empty-state-actions"><a class="btn primary" href="account.html">Sign in</a></div></div>';
    // Nothing below is usable without an admin session: hide the empty sections and the section menu.
    document.querySelectorAll('#adminSettingsSection, #adminDesignStudioSection, #adminLibrarySection, #adminDesignsSection, #adminUsersSection, #adminProjectsSection, .admin-sidebar').forEach((node) => { node.hidden = true; });
    document.body.classList.add('admin-locked');
    return;
  }
  const [summary, users, projects, settings, library, publishedDesigns] = await Promise.all([
    apiJson('/api/admin/summary'),
    apiJson('/api/admin/users'),
    apiJson('/api/admin/projects'),
    apiJson('/api/admin/settings'),
    apiJson('/api/admin/cv-library'),
    apiJson('/api/designs')
  ]);
  document.getElementById('adminSummary').innerHTML = `
    <article class="workflow-card"><span class="workflow-index">${summary.users}</span><h2>Users</h2><p>Total registered accounts</p></article>
    <article class="workflow-card"><span class="workflow-index">${summary.projects}</span><h2>Projects</h2><p>Saved CV projects</p></article>
    <article class="workflow-card"><span class="workflow-index">${summary.admins}</span><h2>Admins</h2><p>Seeded and promoted admins</p></article>
  `;
  renderAdminSettings(settings.settings);
  renderAdminDesignVisibility(settings.settings);
  renderAdminPublishedDesigns(publishedDesigns.designs);
  document.getElementById('adminBuiltInDesignCount').textContent = `${ADMIN_TEMPLATE_SETTINGS.length + (window.GENERATED_DESIGNS || []).length} catalogue designs · Created by admin`;
  renderAdminLibrary(library.library);
  document.getElementById('adminUsers').innerHTML = (users.users || []).map((user) => `
    <tr data-admin-user-row="${escapeHtml(`${user.name || ''} ${user.email || ''}`.toLowerCase())}">
      ${cell(user.name)}${cell(user.email)}
      <td><span class="admin-role-pill ${user.role === 'ADMIN' ? 'admin' : ''}">${escapeHtml(user.role || 'USER')}</span><select data-admin-user-role="${escapeHtml(user.id)}" aria-label="Change role for ${escapeHtml(user.name || user.email)}" ${user.id === getAccount().id ? 'disabled' : ''}>
          <option value="USER" ${user.role === 'ADMIN' ? '' : 'selected'}>USER</option><option value="ADMIN" ${user.role === 'ADMIN' ? 'selected' : ''}>ADMIN</option>
        </select></td>
      <td><button class="btn small" type="button" data-save-user-role="${escapeHtml(user.id)}">Save role</button></td>
    </tr>
  `).join('');
  document.getElementById('adminProjects').innerHTML = (projects.projects || []).map((project) => `
    <tr data-admin-project-row="${escapeHtml(`${project.projectName || ''} ${project.cvTitle || ''} ${project.cvId || ''} ${project.design || ''}`.toLowerCase())}">
      ${cell(project.projectName)}${cell(project.cvTitle || project.cvId)}${cell(project.design)}${cell(project.updatedAt)}
      <td><button class="btn small danger" type="button" data-delete-admin-project="${escapeHtml(project.id)}">Delete</button></td>
    </tr>
  `).join('');
}

document.addEventListener('submit', (event) => {
  if (event.target.id === 'adminCvQuickForm') saveSelectedAdminCv(event);
  if (event.target.id === 'adminSettings') saveAdminSettings(event).catch((error) => {
    document.getElementById('adminSettingsStatus').textContent = error.message;
  });
  if (event.target.id === 'adminCvLibrary') saveAdminLibrary(event);
});

document.addEventListener('click', (event) => {
  const mobileNavToggle = event.target.closest('.admin-mobile-nav-toggle');
  if (mobileNavToggle) {
    const sidebar = mobileNavToggle.closest('.admin-sidebar');
    const expanded = sidebar?.classList.toggle('is-open') || false;
    mobileNavToggle.setAttribute('aria-expanded', String(expanded));
    return;
  }
  const mobileNavLink = event.target.closest('#adminSectionNavigation a');
  if (mobileNavLink && window.matchMedia('(max-width: 950px)').matches) {
    const sidebar = mobileNavLink.closest('.admin-sidebar');
    sidebar?.classList.remove('is-open');
    sidebar?.querySelector('.admin-mobile-nav-toggle')?.setAttribute('aria-expanded', 'false');
  }
  const deleteDesignButton = event.target.closest('[data-delete-admin-design]');
  if (deleteDesignButton) { deleteAdminPublishedDesign(deleteDesignButton.dataset.deleteAdminDesign); return; }
  const cvSelectButton = event.target.closest('[data-admin-cv-select]');
  if (cvSelectButton) { selectAdminCvExample(cvSelectButton.dataset.adminCvSelect); return; }
  if (event.target.id === 'adminAddCvExample') { addAdminCvExample().catch((error) => { document.getElementById('adminCvQuickStatus').textContent = error.message; }); return; }
  if (event.target.id === 'adminDeleteCvExample') { deleteSelectedAdminCv().catch((error) => { document.getElementById('adminCvQuickStatus').textContent = error.message; }); return; }
  const toggleDesignButton = event.target.closest('[data-toggle-generated-design]');
  if (toggleDesignButton) {
    toggleGeneratedDesignVisibility(toggleDesignButton.dataset.toggleGeneratedDesign).catch((error) => {
      document.getElementById('adminDesignStatus').textContent = error.message;
    });
    return;
  }
  if (event.target.id === 'adminReloadLibrary') {
    loadAdminLibrary().catch((error) => {
      document.getElementById('adminCvLibraryStatus').textContent = error.message;
    });
    return;
  }
  const roleButton = event.target.closest('[data-save-user-role]');
  if (roleButton) {
    const select = document.querySelector(`[data-admin-user-role="${CSS.escape(roleButton.dataset.saveUserRole)}"]`);
    updateUserRole(roleButton.dataset.saveUserRole, select?.value || 'USER').catch((error) => uiAlert(error.message));
    return;
  }
  const deleteButton = event.target.closest('[data-delete-admin-project]');
  if (deleteButton) deleteAdminProject(deleteButton.dataset.deleteAdminProject).catch((error) => uiAlert(error.message));
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'adminDesignSearch') renderAdminDesignVisibility();
  if (event.target.id === 'adminPublishedDesignSearch') renderAdminPublishedDesigns();
  if (event.target.id === 'adminCvSearch') renderAdminCvList();
});

document.addEventListener('DOMContentLoaded', () => {
  renderAdmin().catch((error) => {
    document.getElementById('adminSummary').innerHTML = `<article class="workflow-card"><h2>Admin unavailable</h2><p>${escapeHtml(error.message)}</p></article>`;
  });
});


function filterAdminTable(inputId, rowSelector, countId, noun) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const query = String(input.value || '').trim().toLowerCase();
  const rows = [...document.querySelectorAll(rowSelector)];
  let shown = 0;
  rows.forEach((row) => {
    const visible = !query || String(row.dataset.adminUserRow || row.dataset.adminProjectRow || '').includes(query);
    row.hidden = !visible;
    if (visible) shown += 1;
  });
  const count = document.getElementById(countId);
  if (count) count.textContent = `${shown} of ${rows.length} ${noun}`;
}
document.addEventListener('input', (event) => {
  if (event.target.id === 'adminUserSearch') filterAdminTable('adminUserSearch', '[data-admin-user-row]', 'adminUserCount', 'users');
  if (event.target.id === 'adminProjectSearch') filterAdminTable('adminProjectSearch', '[data-admin-project-row]', 'adminProjectCount', 'projects');
});
