let resetToken = '';
let resetEmail = '';
let authView = 'login';
let pendingSessionDraft = null;
let pendingAdminDefaultDesign = null;

const SESSION_IMPORT_OFFER_KEY = 'cvbuildr_session_import_offer';

function sessionOfferKey(draftId) {
  const account = typeof getAccount === 'function' ? getAccount() : {};
  const identity = String(account.id || account.email || 'guest').toLowerCase();
  return `${SESSION_IMPORT_OFFER_KEY}:${encodeURIComponent(identity)}:${draftId}`;
}

function readSavedAdminDesignResult(draft) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(sessionOfferKey(draft.id)) || 'null');
    return saved?.id && saved.updatedAt === draft.updatedAt ? saved : null;
  } catch (_) {
    return null;
  }
}

function sessionDraftEditorHref(project) {
  const url = new URL(projectHref(project), window.location.href);
  url.searchParams.set('sessionDraft', '1');
  return `${url.pathname}${url.search}`;
}

function showSavedAdminDesignResult(result, draft) {
  pendingAdminDefaultDesign = null;
  setSessionDraftOffer(draft);
  const offer = document.getElementById('sessionDraftOffer');
  const name = document.getElementById('sessionDraftName');
  const action = document.getElementById('sessionDraftAction');
  const open = document.getElementById('openImportedDraft');
  if (name) name.textContent = result.replaced
    ? `Default design “${result.name}” was updated for everyone.`
    : `New default design “${result.name}” was saved for everyone.`;
  if (action) action.hidden = true;
  if (open) {
    open.hidden = false;
    open.textContent = 'Open saved design';
    open.href = `editor.html?adminDesign=${encodeURIComponent(result.id)}`;
  }
  const continueLink = document.getElementById('continueSessionDraft');
  if (continueLink && draft) {
    continueLink.hidden = false;
    continueLink.href = sessionDraftEditorHref(draft);
  }
  if (offer) offer.hidden = false;
}

async function presentSessionDraft(draft) {
  if (!draft) return;
  if (isAdmin()) {
    const saved = readSavedAdminDesignResult(draft);
    if (saved) {
      showSavedAdminDesignResult(saved, draft);
      return;
    }
  }
  setSessionDraftOffer(draft);
  if (sessionStorage.getItem(sessionOfferKey(draft.id)) !== 'deferred') await openSessionDraftDialog();
}

function findPendingSessionDraft() {
  const params = new URLSearchParams(window.location.search);
  const explicitId = params.get('draftProject') || '';
  const draft = getSessionProjectById(explicitId);
  if (draft?.cvData) return draft;
  if (explicitId) return null;
  const current = getSessionProjectById();
  return current?.cvData ? current : null;
}

function setSessionDraftOffer(project, importedProject = null) {
  const offer = document.getElementById('sessionDraftOffer');
  const name = document.getElementById('sessionDraftName');
  const action = document.getElementById('sessionDraftAction');
  const open = document.getElementById('openImportedDraft');
  const continueLink = document.getElementById('continueSessionDraft');
  if (!offer || !name || !action || !open) return;
  pendingSessionDraft = project || null;
  if (importedProject) {
    name.textContent = `${importedProject.projectName || importedProject.cvTitle || 'Your CV'} is saved to your account.`;
    action.hidden = true;
    open.hidden = false;
    const href = importedProject.href || projectHref(importedProject);
    const url = new URL(href, window.location.href);
    open.href = `${url.pathname}${url.search}`;
    if (continueLink) continueLink.hidden = true;
    offer.hidden = false;
    return;
  }
  if (!project) {
    offer.hidden = true;
    return;
  }
  name.textContent = isAdmin()
    ? `${project.projectName || project.cvTitle || 'Your design'} is ready to save as a default design.`
    : `${project.projectName || project.cvTitle || 'Your CV'} is still saved in this tab’s session.`;
  action.hidden = false;
  action.textContent = isAdmin() ? 'Save this design' : 'Import session CV';
  open.hidden = true;
  if (continueLink) {
    continueLink.hidden = false;
    continueLink.href = sessionDraftEditorHref(project);
    continueLink.textContent = 'Continue editing in this session';
  }
  offer.hidden = false;
}

async function adminDefaultForSessionDraft(project) {
  if (!isAdmin() || !project?.savedDesignId || String(project.savedDesignId).startsWith('session-')) return null;
  if (project.savedDesignOwnerRole !== 'ADMIN') return null;
  return { id: project.savedDesignId, name: project.savedDesignName || 'the selected default design' };
}

async function openSessionDraftDialog() {
  if (!pendingSessionDraft) return;
  const dialog = document.getElementById('sessionDraftDialog');
  const name = document.getElementById('sessionDraftDialogName');
  if (!dialog || !name) return;
  name.textContent = pendingSessionDraft.projectName || pendingSessionDraft.cvTitle || 'Untitled CV';
  const status = document.getElementById('sessionDraftImportStatus');
  if (status) status.textContent = '';
  const copy = document.getElementById('sessionDraftDialogCopy');
  const title = document.getElementById('sessionDraftDialogTitle');
  const adminNameField = document.getElementById('sessionAdminDesignNameField');
  const adminName = document.getElementById('sessionAdminDesignName');
  const importButton = document.getElementById('confirmSessionDraftImport');
  const replaceButton = document.getElementById('replaceAdminDefault');
  const newDesignButton = document.getElementById('saveAsNewAdminDesign');
  dialog.classList.toggle('admin-design-mode', isAdmin());
  if (isAdmin()) {
    pendingAdminDefaultDesign = await adminDefaultForSessionDraft(pendingSessionDraft);
    if (title) title.textContent = 'Save this session design?';
    if (copy) copy.textContent = pendingAdminDefaultDesign
      ? `This session design started from “${pendingAdminDefaultDesign.name}”. Replace that default for everyone, or save this look as a new default design.`
      : 'This design is saved only in this tab. You can save it as a new default design for everyone.';
    if (adminNameField) adminNameField.hidden = false;
    if (adminName) adminName.value = pendingAdminDefaultDesign
      ? pendingAdminDefaultDesign.name
      : `${(pendingSessionDraft.savedDesignName || pendingSessionDraft.design || pendingSessionDraft.projectName || 'New').slice(0, 50)} default`;
    if (importButton) importButton.hidden = true;
    if (replaceButton) replaceButton.hidden = !pendingAdminDefaultDesign;
    if (newDesignButton) newDesignButton.hidden = false;
  } else {
    pendingAdminDefaultDesign = null;
    if (title) title.textContent = 'Import your session CV?';
    if (copy) copy.textContent = 'This CV is saved only in this tab right now. Importing saves a private copy to your account, including your current content and design. The original admin design stays unchanged.';
    if (adminNameField) adminNameField.hidden = true;
    if (importButton) importButton.hidden = false;
    if (replaceButton) replaceButton.hidden = true;
    if (newDesignButton) newDesignButton.hidden = true;
  }
  if (!dialog.open) dialog.showModal();
}

function adminDesignPayload(project, name) {
  const generatedId = project.generatedId || project.cvData?.generatedDesignId || '';
  const template = project.template || project.cvData?.template || 'aurora';
  return {
    name,
    base: generatedId ? { kind: 'generated', id: generatedId } : { kind: 'template', id: template },
    colors: project.designColors || project.cvData?.designColors || {},
    styleSettings: project.styleSettings || project.cvData?.styleSettings || { variant: 'default', font: 'inter' }
  };
}

async function saveAdminSessionDesign(replaceDefault = false) {
  if (!pendingSessionDraft || !isAdmin()) return;
  if (replaceDefault && !pendingAdminDefaultDesign) return;
  const saveButton = document.getElementById(replaceDefault ? 'replaceAdminDefault' : 'saveAsNewAdminDesign');
  const status = document.getElementById('sessionDraftImportStatus');
  const name = String(document.getElementById('sessionAdminDesignName')?.value || '').trim();
  if (!name) {
    if (status) status.textContent = 'Enter a name for this design.';
    document.getElementById('sessionAdminDesignName')?.focus();
    return;
  }
  if (saveButton) {
    saveButton.disabled = true;
    saveButton.textContent = 'Saving…';
  }
  if (status) status.textContent = replaceDefault ? 'Updating the default design for everyone…' : 'Saving a new default design for everyone…';
  try {
    const draft = pendingSessionDraft;
    const designData = adminDesignPayload(draft, name);
    const result = await apiJson(replaceDefault
      ? `/api/designs/${encodeURIComponent(pendingAdminDefaultDesign.id)}`
      : '/api/designs', {
      method: replaceDefault ? 'PUT' : 'POST',
      body: designData
    });
    const design = result.design;
    const draftId = draft.id;
    sessionStorage.setItem(sessionOfferKey(draftId), JSON.stringify({ id: design.id, name: design.name, replaced: replaceDefault, updatedAt: draft.updatedAt }));
    pendingAdminDefaultDesign = null;
    pendingSessionDraft = null;
    document.getElementById('sessionDraftDialog')?.close();
    showSavedAdminDesignResult({ id: design.id, name: design.name, replaced: replaceDefault }, draft);
    setAccountStatus(replaceDefault ? 'The default design was updated for everyone.' : 'The new default design was saved for everyone.');
  } catch (error) {
    if (status) status.textContent = error.message || 'Could not save this design. Your session copy is still safe. Try again.';
  } finally {
    if (saveButton) {
      saveButton.disabled = false;
      saveButton.textContent = replaceDefault ? 'Replace default design' : 'Save as new design';
    }
  }
}

async function confirmSessionDraftImport() {
  if (!pendingSessionDraft) return;
  const saveButton = document.getElementById('confirmSessionDraftImport');
  const status = document.getElementById('sessionDraftImportStatus');
  if (saveButton) {
    saveButton.disabled = true;
    saveButton.textContent = 'Importing…';
  }
  if (status) status.textContent = 'Saving a private copy to your account…';
  try {
    const imported = await importSessionProjectToAccount(pendingSessionDraft);
    if (!imported) throw new Error('The session CV could not be prepared for import.');
    const importedName = imported.projectName || imported.cvTitle || 'Your CV';
    pendingSessionDraft = null;
    document.getElementById('sessionDraftDialog')?.close();
    setSessionDraftOffer(null, imported);
    setAccountStatus(`${importedName} was imported to your account. Your original design remains unchanged.`);
  } catch (error) {
    if (status) status.textContent = error.message || 'Import failed. Your session draft is still safe in this tab. Try again.';
  } finally {
    if (saveButton) {
      saveButton.disabled = false;
      saveButton.textContent = 'Import CV';
    }
  }
}

function setAccountStatus(message, isError = false) {
  const status = document.getElementById('accountStatus');
  if (!status) return;
  // Turn terse server errors into guidance people can act on.
  const friendly = {
    'Authentication failed.': 'That email and password don’t match. Check them and try again, or use “Forgot password?”.',
    'Invalid credentials.': 'That email and password don’t match. Check them and try again, or use “Forgot password?”.'
  };
  status.textContent = friendly[message] || message;
  status.classList.toggle('danger-text', isError);
  // Neutral default hints are noise next to the form; only show real feedback.
  status.dataset.tone = isError ? 'error' : (/^(signed in|account created|password (updated|changed)|check your email|code sent)/i.test(message) ? 'success' : 'info');
  status.hidden = !isError && /^(Sign in or create an account\.|Create an account to save your projects\.|Enter your email to reset your password\.)$/.test(message);
}

function initialsFromAccount(account) {
  const source = String(account.name || account.email || 'CV').trim();
  const parts = source.includes('@') ? source.split('@')[0].split(/[._-]+/) : source.split(/\s+/);
  return parts.filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'CV';
}

function setResetStep(step = 'request') {
  document.querySelectorAll('[data-reset-step]').forEach((panel) => {
    panel.hidden = panel.dataset.resetStep !== step;
  });
  document.querySelectorAll('[data-reset-dot]').forEach((dot) => {
    dot.classList.toggle('active', dot.dataset.resetDot === step);
  });
}

function setAuthView(view = 'login', message = '') {
  authView = view;
  document.querySelectorAll('[data-auth-view-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.authViewPanel !== view;
  });
  const authTabs = document.querySelector('.auth-tabs');
  if (authTabs) authTabs.hidden = view === 'forgot';
  document.querySelectorAll('.auth-tabs [data-auth-view]').forEach((button) => {
    const active = button.dataset.authView === view;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
  });
  if (view === 'forgot') setResetStep('request');
  const defaultMessages = {
    login: 'Sign in or create an account.',
    register: 'Create an account to save your projects.',
    forgot: 'Enter your email to reset your password.'
  };
  setAccountStatus(message || defaultMessages[view] || defaultMessages.login);
}


async function applyGuestSessionPolicy() {
  const guestLink = document.getElementById('continueAsGuest');
  const notice = document.getElementById('guestAccessNotice');
  let allowed = true;
  try {
    const response = await fetch('/api/settings', { cache: 'no-store' });
    if (response.ok) {
      const data = await response.json();
      allowed = data.settings?.platform?.allowGuestSession !== false;
    }
  } catch (_) { /* Keep the default guest behavior when settings cannot be reached. */ }
  if (guestLink) guestLink.hidden = !allowed;
  if (notice) notice.hidden = allowed;
  const reason = new URLSearchParams(location.search).get('reason');
  if (reason === 'guest-disabled' && !allowed) {
    setAccountStatus('Guest editing is disabled by the administrator. Sign in or create an account to continue.', true);
  }
}

function fillAccountState() {
  const account = getAccount();
  const signedIn = document.getElementById('signedInPanel');
  const guest = document.getElementById('guestAuthPanel');
  if (signedIn) signedIn.hidden = !account.signedIn;
  if (guest) guest.hidden = account.signedIn;

  const name = document.getElementById('accountNameDisplay');
  const email = document.getElementById('accountEmailDisplay');
  const role = document.getElementById('accountRoleDisplay');
  const initials = document.getElementById('accountInitials');
  if (name) name.textContent = account.name || 'Account';
  if (email) email.textContent = account.email || '';
  if (role) role.textContent = account.role || 'USER';
  if (initials) initials.textContent = initialsFromAccount(account);

  setAccountStatus(account.signedIn ? 'Signed in.' : 'Sign in or create an account.');
}

async function afterAuth(message) {
  await hydrateProjectsFromServer();
  fillAccountState();
  setAccountStatus(message);
  const draft = findPendingSessionDraft();
  await presentSessionDraft(draft);
}

function withSubmitState(form, isBusy) {
  const button = form.querySelector('button[type="submit"]');
  if (!button) return;
  if (!button.dataset.idleText) button.dataset.idleText = button.textContent;
  button.disabled = isBusy;
  button.textContent = isBusy ? 'Please wait...' : button.dataset.idleText;
}

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!form.matches('form[data-auth-form]')) return;
  event.preventDefault();

  const data = Object.fromEntries(new FormData(form).entries());
  const formType = form.dataset.authForm;
  withSubmitState(form, true);
  setAccountStatus('Working...');

  try {
    if (formType === 'login') {
      await loginAccount(String(data.email || '').trim(), data.password);
      form.reset();
      await afterAuth(isAdmin()
        ? 'Admin connected. Studio publishes public CV examples for users.'
        : 'Logged in. Your projects are connected to this account.');
    }

    if (formType === 'register') {
      await registerAccount(String(data.name || '').trim(), String(data.email || '').trim(), data.password);
      form.reset();
      await afterAuth('Account created. Your workspace is ready.');
    }

    if (formType === 'forgot') {
      resetEmail = String(data.email || '').trim();
      const result = await apiJson('/api/auth/forgot-password', { method: 'POST', body: { email: resetEmail } });
      const verifyEmail = document.getElementById('verifyResetEmail');
      const resetPasswordEmail = document.getElementById('resetPasswordEmail');
      const codeInput = document.getElementById('resetCode');
      if (verifyEmail) verifyEmail.value = resetEmail;
      if (resetPasswordEmail) resetPasswordEmail.value = resetEmail;
      if (codeInput) codeInput.value = '';
      setResetStep('verify');
      setAccountStatus(result.message || 'Check your inbox for an eight-digit verification code.');
    }

    if (formType === 'verify') {
      const email = String(data.email || resetEmail || '').trim();
      const result = await apiJson('/api/auth/verify-reset-code', {
        method: 'POST',
        body: { email, code: data.code }
      });
      resetToken = result.resetToken || '';
      const resetTokenInput = document.getElementById('resetToken');
      const resetPasswordEmail = document.getElementById('resetPasswordEmail');
      if (resetTokenInput) resetTokenInput.value = resetToken;
      if (resetPasswordEmail) resetPasswordEmail.value = email;
      setResetStep('reset');
      setAccountStatus(result.message || 'Code verified. Choose a new password.');
    }

    if (formType === 'reset') {
      const result = await apiJson('/api/auth/reset-password', {
        method: 'POST',
        body: {
          resetToken: data.resetToken || resetToken,
          newPassword: data.newPassword,
          confirmPassword: data.confirmPassword
        }
      });
      form.reset();
      setAuthView('login');
      setResetStep('request');
      const loginEmail = document.getElementById('loginEmail');
      if (loginEmail && resetEmail) loginEmail.value = resetEmail;
      setAccountStatus(result.message || 'Password updated. Sign in with the new password.');
    }
  } catch (error) {
    setAccountStatus(error.message, true);
  } finally {
    withSubmitState(form, false);
  }
});

document.addEventListener('keydown', (event) => {
  const tab = event.target.closest?.('.auth-tabs [role="tab"]');
  if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const tabs = [...document.querySelectorAll('.auth-tabs [role="tab"]')];
  const index = tabs.indexOf(tab);
  const nextIndex = event.key === 'Home' ? 0
    : event.key === 'End' ? tabs.length - 1
      : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  event.preventDefault();
  tabs[nextIndex]?.focus();
  if (tabs[nextIndex]) setAuthView(tabs[nextIndex].dataset.authView);
});

document.addEventListener('click', async (event) => {
  const viewButton = event.target.closest('[data-auth-view]');
  if (viewButton) {
    setAuthView(viewButton.dataset.authView);
    return;
  }

  if (event.target.closest('#sessionDraftAction')) {
    openSessionDraftDialog();
    return;
  }
  if (event.target.closest('#confirmSessionDraftImport')) {
    await confirmSessionDraftImport();
    return;
  }
  if (event.target.closest('#replaceAdminDefault')) {
    await saveAdminSessionDesign(true);
    return;
  }
  if (event.target.closest('#saveAsNewAdminDesign')) {
    await saveAdminSessionDesign(false);
    return;
  }
  if (event.target.closest('#deferSessionDraftImport, #closeSessionDraftDialog')) {
    document.getElementById('sessionDraftDialog')?.close();
    if (pendingSessionDraft) setSessionDraftOffer(pendingSessionDraft);
    return;
  }

  if (event.target.id !== 'signOutButton') return;
  await logoutAccount();
  fillAccountState();
  setAuthView('login');
  setAccountStatus('Logged out. New draft work stays temporary until sign in.');
});

document.addEventListener('DOMContentLoaded', async () => {
  setAuthView(authView);
  await initializeAuth();
  if (isAuthenticated()) await hydrateProjectsFromServer().catch(() => {});
  fillAccountState();
  await applyGuestSessionPolicy();
  const loginNotice = document.getElementById('sessionDraftLoginNotice');
  const loginNoticeName = document.getElementById('sessionDraftLoginName');
  const loginDraft = findPendingSessionDraft();
  if (loginNotice && loginDraft && !isAuthenticated()) {
    loginNotice.hidden = false;
    if (loginNoticeName) loginNoticeName.textContent = loginDraft.projectName || loginDraft.cvTitle || 'Your session CV';
  }
  if (isAuthenticated()) {
    const draft = findPendingSessionDraft();
    if (draft) await presentSessionDraft(draft);
  }
});

document.addEventListener('close', (event) => {
  if (event.target?.id === 'sessionDraftDialog' && pendingSessionDraft) {
    sessionStorage.setItem(sessionOfferKey(pendingSessionDraft.id), 'deferred');
    setSessionDraftOffer(pendingSessionDraft);
  }
}, true);
