const crypto = require('crypto');
const mailer = require('./mailer.service');
const { sanitizeProject } = require('../utils/sanitize');
const {
  now,
  id,
  normalizeEmail,
  hashPassword,
  verifyPassword,
  DUMMY_PASSWORD_HASH,
  sha256,
  issueTokens,
  issueAccessToken,
  decryptRefreshToken,
  publicUser,
  refreshCookie,
  publicCvLibrary,
  saveCvExampleToLibrary,
  deleteCvExampleFromLibrary,
  normalizeSettings,
  projectForResponse,
  validatePassword,
  writeCvLibrary
} = require('../models/database');

function response(status, body, headers = {}) {
  return { status, body, headers };
}

const MAX_PROJECTS_PER_ACCOUNT = 100;
const MAX_PROJECT_BYTES = 6_000_000;
const MAX_ACCOUNT_PROJECT_BYTES = 20_000_000;

function accountProjects(db, userId) {
  return (Array.isArray(db.projects) ? db.projects : []).filter((project) => project.userId === userId);
}

function accountBytes(db, userId, excludedId = '') {
  return accountProjects(db, userId)
    .filter((project) => project.id !== excludedId)
    .reduce((total, project) => total + Buffer.byteLength(JSON.stringify(project)), 0);
}

function projectQuotaError(db, user, candidate, replacingId = '') {
  const projects = accountProjects(db, user.id);
  if (!replacingId && projects.length >= MAX_PROJECTS_PER_ACCOUNT) {
    return response(409, { error: `Your account can contain up to ${MAX_PROJECTS_PER_ACCOUNT} saved CV projects. Delete an old draft before adding another.` });
  }
  const size = Buffer.byteLength(JSON.stringify(candidate));
  if (size > MAX_PROJECT_BYTES) return response(413, { error: 'A single CV project cannot exceed 6 MB.' });
  if (accountBytes(db, user.id, replacingId) + size > MAX_ACCOUNT_PROJECT_BYTES) {
    return response(413, { error: 'Your saved CV projects have reached the 20 MB account storage limit. Export a backup or remove older drafts.' });
  }
  return null;
}

function getHealth() {
  return response(200, { ok: true });
}

function getSettings(db) {
  return response(200, { settings: normalizeSettings(db.settings) });
}

function getCvLibrary() {
  return response(200, { library: publicCvLibrary() });
}

function registerUser(db, body) {
  const email = normalizeEmail(body.email);
  const name = String(body.name || '').trim();
  validatePassword(body.password);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return response(400, { error: 'A valid email address is required.' });
  if (!name || name.length > 100) return response(400, { error: 'Name is required and must be 100 characters or fewer.' });
  if (db.users.some((user) => normalizeEmail(user.email) === email)) return response(409, { error: 'Email already exists.' });
  const user = {
    id: id('usr'),
    name,
    email,
    role: 'USER',
    tokenVersion: 0,
    passwordHash: hashPassword(body.password),
    createdAt: now(),
    updatedAt: now()
  };
  db.users.push(user);
  const tokens = issueTokens(user, db);
  return response(201, { accessToken: tokens.accessToken, user: publicUser(user) }, { 'Set-Cookie': refreshCookie(tokens.refreshToken) });
}

function loginUser(db, body) {
  const email = normalizeEmail(body.email);
  const user = db.users.find((item) => normalizeEmail(item.email) === email);
  const candidatePassword = String(body.password || '');
  // Reject oversized credentials before PBKDF2 to avoid attacker-controlled CPU
  // work. The same generic response is used regardless of whether the email exists.
  if (candidatePassword.length > 200) return response(401, { error: 'Authentication failed.' });
  // Match expensive PBKDF2 work for unknown accounts to reduce timing-based
  // account enumeration. The dummy hash uses the same iteration policy.
  const passwordValid = verifyPassword(candidatePassword, user ? user.passwordHash : DUMMY_PASSWORD_HASH);
  if (!user || !passwordValid) return response(401, { error: 'Authentication failed.' });
  const tokens = issueTokens(user, db);
  user.lastLoginAt = now();
  return response(200, { accessToken: tokens.accessToken, user: publicUser(user) }, { 'Set-Cookie': refreshCookie(tokens.refreshToken) });
}

function refreshAuth(db, refreshToken) {
  if (!refreshToken) return response(200, { user: null, accessToken: '' }, { 'Set-Cookie': refreshCookie('', 0) });
  const tokenHash = sha256(refreshToken || '');
  let stored = db.refreshTokens.find((item) => item.tokenHash === tokenHash && !item.revokedAt);
  if (!stored) {
    // Two browser tabs can submit the same HttpOnly refresh cookie concurrently.
    // During a short grace window, return the already-rotated token instead of
    // clearing the cookie issued to the first request.
    const rotated = db.refreshTokens.find((item) => item.rotatedFromHash === tokenHash
      && Date.parse(item.rotationGraceUntil || '') > Date.now()
      && !item.revokedAt
      && Date.parse(item.expiresAt || '') > Date.now());
    if (rotated) {
      try {
        const currentRefreshToken = decryptRefreshToken(rotated.rotatedRefreshTokenCipher);
        const currentRecord = db.refreshTokens.find((item) => item.tokenHash === sha256(currentRefreshToken) && !item.revokedAt && Date.parse(item.expiresAt || '') > Date.now());
        const user = db.users.find((item) => item.id === rotated.userId);
        if (currentRecord && user) {
          return response(200, { accessToken: issueAccessToken(user, rotated.sessionId || rotated.id), user: publicUser(user) }, { 'Set-Cookie': refreshCookie(currentRefreshToken) });
        }
      } catch (_) { /* Invalid grace material falls through to normal rejection. */ }
    }
    return response(401, { error: 'Invalid refresh token.' }, { 'Set-Cookie': refreshCookie('', 0) });
  }
  if (!Number.isFinite(Date.parse(stored.expiresAt || '')) || Date.parse(stored.expiresAt) <= Date.now()) {
    return response(401, { error: 'Invalid refresh token.' }, { 'Set-Cookie': refreshCookie('', 0) });
  }
  const user = db.users.find((item) => item.id === stored.userId);
  if (!user) return response(401, { error: 'Invalid refresh token.' }, { 'Set-Cookie': refreshCookie('', 0) });
  const tokens = issueTokens(user, db, refreshToken, stored.sessionId || stored.id);
  return response(200, { accessToken: tokens.accessToken, user: publicUser(user) }, { 'Set-Cookie': refreshCookie(tokens.refreshToken) });
}

function logoutUser(db, refreshToken) {
  const hash = sha256(refreshToken || '');
  const session = db.refreshTokens.find((item) => item.tokenHash === hash);
  const sessionId = session?.sessionId || '';
  db.refreshTokens.forEach((item) => {
    // Revoke the entire rotation family. A logout arriving with a stale cookie
    // during the multi-tab grace window must not leave the newly rotated cookie
    // usable in another tab.
    if (item.tokenHash === hash || (sessionId && item.sessionId === sessionId)) item.revokedAt = now();
  });
  return response(200, { message: 'Logged out successfully.' }, { 'Set-Cookie': refreshCookie('', 0) });
}

function getAuthenticatedUser(user) {
  return response(200, { user: publicUser(user) });
}

function requestPasswordReset(db, body) {
  const email = normalizeEmail(body.email);
  const message = 'If this email belongs to an account, a reset code will be sent.';
  const user = db.users.find((item) => normalizeEmail(item.email) === email);
  // Perform comparable password-hash work even for unknown addresses so account
  // existence is not exposed by the response timing.
  const code = String(crypto.randomInt(0, 100000000)).padStart(8, '0');
  const codeHash = hashPassword(code);
  if (!user) return response(200, { message });
  const recent = db.passwordResets.filter((item) => item.email === email && new Date(item.createdAt) > new Date(Date.now() - 15 * 60 * 1000));
  if (recent.length >= 3) return response(200, { message });

  db.passwordResets.forEach((item) => { if (item.userId === user.id && !item.usedAt) item.usedAt = now(); });
  db.passwordResets = db.passwordResets.filter((item) => new Date(item.createdAt) > new Date(Date.now() - 30 * 24 * 60 * 60 * 1000));
  const resetId = id('rst');
  db.passwordResets.push({
    id: resetId,
    userId: user.id,
    email,
    codeHash,
    expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    attemptCount: 0,
    resetTokenHash: '',
    resetTokenExpiresAt: '',
    usedAt: null,
    createdAt: now()
  });
  const result = response(200, { message });
  // The API sends the same generic response before attempting email delivery.
  // The controller owns the post-response delivery callback.
  result.mailDelivery = { resetId, to: email, code };
  return result;
}

function verifyResetCode(db, body) {
  const email = normalizeEmail(body.email);
  if (!/^\d{8}$/.test(String(body.code || ''))) return response(400, { error: 'Enter the eight-digit reset code.' });
  const reset = db.passwordResets.filter((item) => item.email === email && !item.usedAt).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
  if (!reset || new Date(reset.expiresAt) < new Date()) return response(400, { error: 'Invalid or expired reset code.' });
  if (reset.attemptCount >= 5) return response(400, { error: 'Too many verification attempts. Please request a new code.' });
  reset.attemptCount += 1;
  if (!verifyPassword(body.code, reset.codeHash)) return response(400, { error: 'Invalid reset code.' });
  const resetToken = crypto.randomUUID();
  reset.resetTokenHash = sha256(resetToken);
  reset.resetTokenExpiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  return response(200, { resetToken, message: 'Code verified successfully.' });
}

function resetPassword(db, body) {
  validatePassword(body.newPassword);
  if (body.newPassword !== body.confirmPassword) return response(400, { error: 'Passwords must match.' });
  const reset = db.passwordResets.find((item) => item.resetTokenHash === sha256(body.resetToken || '') && !item.usedAt);
  if (!reset || !reset.resetTokenExpiresAt || new Date(reset.resetTokenExpiresAt) < new Date()) return response(400, { error: 'Invalid or expired reset token.' });
  const user = db.users.find((item) => item.id === reset.userId);
  if (!user) return response(400, { error: 'User not found.' });
  user.passwordHash = hashPassword(body.newPassword);
  user.tokenVersion = Number(user.tokenVersion || 0) + 1;
  user.updatedAt = now();
  db.refreshTokens.forEach((token) => { if (token.userId === user.id && !token.revokedAt) token.revokedAt = now(); });
  reset.usedAt = now();
  return response(200, { message: 'Password updated successfully.' });
}

function listProjects(db, user) {
  return response(200, {
    projects: db.projects.filter((project) => project.userId === user.id).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)).map(projectForResponse)
  });
}

function validateProjectInput(incoming) {
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return 'A valid project is required.';
  if (typeof incoming.cvId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}$/.test(incoming.cvId)) return 'A valid CV identifier is required.';
  if (incoming.projectName !== undefined && (typeof incoming.projectName !== 'string' || incoming.projectName.length > 180)) return 'Project name must be 180 characters or fewer.';
  if (incoming.cvData !== undefined && (!incoming.cvData || typeof incoming.cvData !== 'object' || Array.isArray(incoming.cvData))) return 'CV data must be an object.';
  if (incoming.cv && (!incoming.cv || typeof incoming.cv !== 'object' || Array.isArray(incoming.cv))) return 'CV data must be an object.';
  if (incoming.template !== undefined && (typeof incoming.template !== 'string' || incoming.template.length > 80)) return 'Template identifier is invalid.';
  if (incoming.generatedId !== undefined && (typeof incoming.generatedId !== 'string' || incoming.generatedId.length > 160)) return 'Generated design identifier is invalid.';
  return '';
}

function saveProject(db, user, body) {
  const incomingRaw = body.project || body;
  const incoming = sanitizeProject(incomingRaw);
  const validationError = validateProjectInput(incoming);
  if (validationError) return response(400, { error: validationError });
  let projectId = String(incoming.id || id('prj')).slice(0, 160);
  const existingIndex = db.projects.findIndex((project) => project.id === projectId && project.userId === user.id);
  const foreignCollision = db.projects.some((project) => project.id === projectId && project.userId !== user.id);
  if (foreignCollision && existingIndex < 0) projectId = `${projectId.slice(0, 140)}-${crypto.randomBytes(6).toString('hex')}`;
  const project = {
    ...incoming,
    id: projectId,
    userId: user.id,
    updatedAt: now(),
    createdAt: existingIndex >= 0 ? db.projects[existingIndex].createdAt : (incoming.createdAt || now())
  };
  const quotaError = projectQuotaError(db, user, project, existingIndex >= 0 ? projectId : '');
  if (quotaError) return quotaError;
  if (existingIndex >= 0) db.projects[existingIndex] = project;
  else db.projects.unshift(project);
  return response(existingIndex >= 0 ? 200 : 201, { project: projectForResponse(project) });
}

function updateProject(db, user, projectId, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return response(400, { error: 'A valid project update is required.' });
  if (body.project !== undefined && (!body.project || typeof body.project !== 'object' || Array.isArray(body.project))) return response(400, { error: 'Project data must be an object.' });
  const index = db.projects.findIndex((project) => project.id === projectId && project.userId === user.id);
  if (index < 0) return response(404, { error: 'Project not found.' });
  const incoming = sanitizeProject(body.project || body);
  const validationError = validateProjectInput({ ...db.projects[index], ...incoming });
  if (validationError) return response(400, { error: validationError });
  const updatedProject = { ...db.projects[index], ...incoming, id: projectId, userId: user.id, updatedAt: now() };
  const quotaError = projectQuotaError(db, user, updatedProject, projectId);
  if (quotaError) return quotaError;
  db.projects[index] = updatedProject;
  return response(200, { project: projectForResponse(db.projects[index]) });
}

function deleteProject(db, user, projectId) {
  const index = db.projects.findIndex((project) => project.id === projectId && project.userId === user.id);
  if (index < 0) return response(404, { error: 'Project not found.' });
  db.projects.splice(index, 1);
  return response(200, { message: 'Project deleted.' });
}

function importProjects(db, user, body) {
  const incomingProjects = body && Array.isArray(body.projects) ? body.projects : null;
  if (!incomingProjects || incomingProjects.length < 1 || incomingProjects.length > 40) {
    return response(400, { error: 'Import must contain between 1 and 40 CV projects.' });
  }
  const existingAccountProjects = accountProjects(db, user.id);
  if (existingAccountProjects.length + incomingProjects.length > MAX_PROJECTS_PER_ACCOUNT) {
    return response(409, { error: `This import would exceed the ${MAX_PROJECTS_PER_ACCOUNT}-project account limit. Delete older drafts or import fewer CVs.` });
  }
  const prepared = [];
  const usedIds = new Set(db.projects.map((project) => project.id));
  let totalBytes = accountBytes(db, user.id);
  for (const raw of incomingProjects) {
    const incoming = sanitizeProject(raw);
    const validationError = validateProjectInput(incoming);
    if (validationError) return response(400, { error: validationError });
    totalBytes += Buffer.byteLength(JSON.stringify(incoming));
    if (Buffer.byteLength(JSON.stringify(incoming)) > MAX_PROJECT_BYTES) return response(413, { error: 'A single imported CV project cannot exceed 6 MB.' });
    if (totalBytes > MAX_ACCOUNT_PROJECT_BYTES) return response(413, { error: 'This import would exceed the 20 MB account storage limit. Import fewer CVs or remove older drafts.' });
    let projectId = String(incoming.id || id('prj')).slice(0, 160);
    while (usedIds.has(projectId)) projectId = `${projectId.slice(0, 140)}-${crypto.randomBytes(4).toString('hex')}`;
    usedIds.add(projectId);
    const timestamp = now();
    prepared.push({
      ...incoming,
      id: projectId,
      userId: user.id,
      projectName: String(incoming.projectName || incoming.title || incoming.cvData?.title || 'Imported CV').trim().slice(0, 180),
      createdAt: timestamp,
      updatedAt: timestamp
    });
  }
  db.projects.unshift(...prepared);
  return response(201, { importedCount: prepared.length, projects: prepared.map(projectForResponse) });
}

function adminSummary(db) {
  return response(200, { users: db.users.length, projects: db.projects.length, admins: db.users.filter((user) => user.role === 'ADMIN').length });
}

function adminUsers(db) {
  return response(200, { users: db.users.map(publicUser) });
}

function adminProjects(db) {
  return response(200, { projects: db.projects.map(projectForResponse) });
}

function adminSettings(db) {
  return response(200, { settings: normalizeSettings(db.settings) });
}

function updateAdminSettings(db, body) {
  db.settings = normalizeSettings(body.settings || body);
  db.settings.updatedAt = now();
  return response(200, { settings: db.settings });
}

function adminCvLibrary() {
  return response(200, { library: publicCvLibrary() });
}

function updateAdminCvLibrary(body) {
  const library = body.library || body;
  if (!library || !Array.isArray(library.cvs)) return response(400, { error: 'CV library must contain a cvs array.' });
  if (library.cvs.length > 100) return response(400, { error: 'The CV library cannot contain more than 100 examples.' });
  const nextLibrary = { ...library, version: Number(library.version || 0) + 1, updatedAt: now() };
  const savedLibrary = writeCvLibrary(nextLibrary);
  return response(200, { library: savedLibrary });
}

function upsertAdminCvExample(body) {
  return response(200, saveCvExampleToLibrary(body.cv || body));
}

function removeAdminCvExample(cvId) {
  const library = publicCvLibrary();
  if ((library.cvs || []).length <= 1) return response(409, { error: 'Keep at least one public CV example in the library.' });
  return response(200, { library: deleteCvExampleFromLibrary(cvId) });
}

function updateAdminUserRole(db, admin, userId, body) {
  const user = db.users.find((item) => item.id === userId);
  if (!user) return response(404, { error: 'User not found.' });
  if (!['ADMIN', 'USER'].includes(body.role)) return response(400, { error: 'Role must be ADMIN or USER.' });
  const role = body.role;
  if (user.id === admin.id && role !== 'ADMIN') return response(400, { error: 'You cannot remove your own admin access.' });
  if (user.role === 'ADMIN' && role !== 'ADMIN' && db.users.filter((item) => item.role === 'ADMIN').length <= 1) {
    return response(409, { error: 'Promote another administrator before removing the last admin account.' });
  }
  user.role = role;
  user.updatedAt = now();
  return response(200, { user: publicUser(user) });
}

function deleteAdminProject(db, projectId) {
  const index = db.projects.findIndex((project) => project.id === projectId);
  if (index < 0) return response(404, { error: 'Project not found.' });
  db.projects.splice(index, 1);
  return response(200, { message: 'Project deleted.' });
}

module.exports = {
  getHealth,
  getSettings,
  getCvLibrary,
  registerUser,
  loginUser,
  refreshAuth,
  logoutUser,
  getAuthenticatedUser,
  requestPasswordReset,
  verifyResetCode,
  resetPassword,
  listProjects,
  saveProject,
  updateProject,
  deleteProject,
  importProjects,
  adminSummary,
  adminUsers,
  adminProjects,
  adminSettings,
  updateAdminSettings,
  adminCvLibrary,
  updateAdminCvLibrary,
  upsertAdminCvExample,
  removeAdminCvExample,
  updateAdminUserRole,
  deleteAdminProject
};
