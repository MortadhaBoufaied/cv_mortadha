'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const PORT = 18765 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cvbuildr-test-'));
const DB_DIR = path.join(TEMP, 'db');
const CV_LIBRARY = path.join(TEMP, 'cv_library.json');
const MAIL_OUTBOX = path.join(TEMP, 'mail-outbox.jsonl');
fs.copyFileSync(path.join(ROOT, 'config', 'data', 'cv_library.json'), CV_LIBRARY);

let server;
let serverOutput = '';

async function waitForServer() {
  const started = Date.now();
  while (Date.now() - started < 15000) {
    try {
      const response = await fetch(`${BASE}/api/health`);
      if (response.ok) return;
    } catch (_) { /* server is starting */ }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Server did not start. Output: ${serverOutput}`);
}

async function request(pathname, options = {}) {
  const response = await fetch(`${BASE}${pathname}`, {
    ...options,
    headers: { ...(options.headers || {}), ...(options.body && typeof options.body !== 'string' ? { 'Content-Type': 'application/json' } : {}) },
    body: options.body && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body
  });
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch (_) { data = { text }; }
  return { response, data };
}

test('active HTTP server, auth, project persistence, admin library and static paths', async (t) => {
  server = spawn(process.execPath, ['config/server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: String(PORT),
      JWT_SECRET: 'integration-test-secret-with-more-than-32-characters',
      ADMIN_NAME: 'QA Admin',
      ADMIN_EMAIL: 'qa-admin@example.test',
      ADMIN_PASSWORD: 'QA-admin-password-2026!',
      PERSONAL_CV_OWNER_EMAIL: 'boufaiedmortadha7@gmail.com',
      CVBUILDR_DATA_DIR: DB_DIR,
      CVBUILDR_CV_LIBRARY_PATH: CV_LIBRARY,
      CVBUILDR_TEST_MAIL_OUTBOX: MAIL_OUTBOX
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  server.stdout.on('data', (chunk) => { serverOutput += chunk.toString(); });
  server.stderr.on('data', (chunk) => { serverOutput += chunk.toString(); });

  t.after(async () => {
    if (server && !server.killed) {
      server.kill('SIGTERM');
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 3000);
        server.once('exit', () => { clearTimeout(timer); resolve(); });
      });
    }
    fs.rmSync(TEMP, { recursive: true, force: true });
  });

  await waitForServer();

  const health = await request('/api/health');
  assert.equal(health.response.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.response.headers.get('x-content-type-options'), 'nosniff');
  assert.match(health.response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(health.response.headers.get('content-security-policy'), /script-src 'self'/);
  assert.doesNotMatch(health.response.headers.get('content-security-policy'), /script-src[^;]*unsafe-inline/);
  const editorPage = await request('/editor.html');
  assert.equal(editorPage.response.status, 200);
  assert.doesNotMatch(editorPage.data.text || '', /<script>\s*\(/i);
  const headEditor = await fetch(`${BASE}/editor.html`, { method: 'HEAD' });
  assert.equal(headEditor.status, 200);
  assert.equal(await headEditor.text(), '', 'HEAD responses must not contain the HTML body.');
  assert.equal(headEditor.headers.get('content-length'), String(Buffer.byteLength(editorPage.data.text || '')));
  assert.equal(health.response.headers.get('cross-origin-resource-policy'), 'same-origin');

  // The personal starter CV is private: available to the owner, and to the
  // single-user loopback development install before login only.
  const localPersonalCv = await request('/api/me/personal-cv');
  assert.equal(localPersonalCv.response.status, 200);
  assert.equal(localPersonalCv.data.cv.id, 'mortadha-fullstack');
  assert.equal(localPersonalCv.data.cv.basics.name, 'MORTADHA BOUFAIED');
  assert.equal(localPersonalCv.data.visibility, 'private');
  assert.match(localPersonalCv.response.headers.get('cache-control'), /private.*no-store/i);
  const publicExamplesBefore = await request('/api/cv-library');
  assert.equal(publicExamplesBefore.response.status, 200);
  assert.equal(publicExamplesBefore.data.library.cvs.some((cv) => cv.id === 'mortadha-fullstack'), false,
    'The owner CV must never be inserted into the public example library.');
  assert.equal((await request('/config/private/mortadha-personal-cv.json')).response.status, 404,
    'Private CV JSON must not be served as a static resource.');

  const manifest = await request('/site.webmanifest');
  assert.equal(manifest.response.status, 200);
  assert.match(manifest.response.headers.get('content-type'), /manifest\+json/);
  assert.equal((await request('/config/data/site.webmanifest')).response.status, 404);
  assert.equal((await request('/.env')).response.status, 404);
  assert.notEqual((await request('/%2e%2e%2fconfig%2f.env')).response.status, 200);

  const noMail = await request('/api/auth/forgot-password', { method: 'POST', body: { email: 'someone@example.test' } });
  assert.equal(noMail.response.status, 200);
  assert.equal('resetCode' in noMail.data, false);
  assert.equal(fs.existsSync(MAIL_OUTBOX), false, 'Unknown emails must not generate a recovery message.');

  const weakPassword = await request('/api/auth/register', {
    method: 'POST', body: { name: 'Weak User', email: 'weak@example.test', password: 'short' }
  });
  assert.equal(weakPassword.response.status, 400, 'Password policy failures must be user-input errors, not server errors.');

  const register = await request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Mortadha Boufaied', email: 'boufaiedmortadha7@gmail.com', password: 'Strong-test-password-2026!' }
  });
  assert.equal(register.response.status, 201);
  assert.ok(register.data.accessToken);
  const cookie = register.response.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  const crossOriginRefresh = await request('/api/auth/refresh', {
    method: 'POST', headers: { Cookie: cookie.split(';')[0], Origin: 'https://attacker.invalid' }, body: {}
  });
  assert.equal(crossOriginRefresh.response.status, 403, 'Cookie-authenticated refresh must reject cross-origin POSTs.');
  const refreshed = await request('/api/auth/refresh', { method: 'POST', headers: { Cookie: cookie.split(';')[0], Origin: BASE }, body: {} });
  assert.equal(refreshed.response.status, 200);
  assert.ok(refreshed.data.accessToken);
  assert.match(refreshed.response.headers.get('set-cookie'), /HttpOnly/);
  const replayedRefresh = await request('/api/auth/refresh', { method: 'POST', headers: { Cookie: cookie.split(';')[0] }, body: {} });
  assert.equal(replayedRefresh.response.status, 200, 'Concurrent tabs reusing the just-rotated cookie should receive the same refreshed session.');
  assert.equal(replayedRefresh.response.headers.get('set-cookie'), refreshed.response.headers.get('set-cookie'));
  const token = replayedRefresh.data.accessToken;

  const forgot = await request('/api/auth/forgot-password', { method: 'POST', body: { email: 'boufaiedmortadha7@gmail.com' } });
  assert.equal(forgot.response.status, 200);
  assert.equal('resetCode' in forgot.data, false);
  const mailStarted = Date.now();
  while (!fs.existsSync(MAIL_OUTBOX) && Date.now() - mailStarted < 3000) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(fs.existsSync(MAIL_OUTBOX), true, 'Reset email should be queued after the generic response.');
  const sentMail = JSON.parse(fs.readFileSync(MAIL_OUTBOX, 'utf8').trim().split('\n').at(-1));
  assert.equal(sentMail.to, 'boufaiedmortadha7@gmail.com');
  assert.match(sentMail.code, /^\d{8}$/);
  const verifyReset = await request('/api/auth/verify-reset-code', { method: 'POST', body: { email: sentMail.to, code: sentMail.code } });
  assert.equal(verifyReset.response.status, 200);
  assert.ok(verifyReset.data.resetToken);
  const reset = await request('/api/auth/reset-password', { method: 'POST', body: { resetToken: verifyReset.data.resetToken, newPassword: 'New-strong-password-2026!', confirmPassword: 'New-strong-password-2026!' } });
  assert.equal(reset.response.status, 200);
  const oldToken = await request('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(oldToken.response.status, 401);
  const newLogin = await request('/api/auth/login', { method: 'POST', body: { email: 'boufaiedmortadha7@gmail.com', password: 'New-strong-password-2026!' } });
  assert.equal(newLogin.response.status, 200);
  const userToken = newLogin.data.accessToken;
  const userCookie = newLogin.response.headers.get('set-cookie');
  const ownerPersonalCv = await request('/api/me/personal-cv', { headers: { Authorization: `Bearer ${userToken}` } });
  assert.equal(ownerPersonalCv.response.status, 200);
  assert.equal(ownerPersonalCv.data.cv.basics.name, 'MORTADHA BOUFAIED');
  const unauthPersonalSave = await request('/api/me/personal-cv', {
    method: 'PUT',
    body: { cv: { ...ownerPersonalCv.data.cv, profile: 'Guest overwrite attempt' } }
  });
  assert.equal(unauthPersonalSave.response.status, 401, 'Unauthenticated requests must never overwrite the personal CV.');
  const updatedPersonalCv = await request('/api/me/personal-cv', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${userToken}` },
    body: { cv: { ...ownerPersonalCv.data.cv, profile: 'Updated owner profile saved on server', certifications: [{ title: 'Cloud Architect' }] } }
  });
  assert.equal(updatedPersonalCv.response.status, 200);
  assert.equal(updatedPersonalCv.data.cv.profile, 'Updated owner profile saved on server');
  const reloadedPersonalCv = await request('/api/me/personal-cv', { headers: { Authorization: `Bearer ${userToken}` } });
  assert.equal(reloadedPersonalCv.response.status, 200);
  assert.equal(reloadedPersonalCv.data.cv.profile, 'Updated owner profile saved on server');
  assert.deepEqual(reloadedPersonalCv.data.cv.certifications, [{ title: 'Cloud Architect' }]);
  const publicAfterPersonalSave = await request('/api/cv-library');
  assert.equal(publicAfterPersonalSave.data.library.cvs.some((cv) => cv.id === 'mortadha-fullstack'), false,
    'Saving owner CV updates must never leak into the public example library.');
  assert.ok(userCookie && /HttpOnly/.test(userCookie));
  assert.equal((await request('/api/auth/me', { headers: { Authorization: `Bearer ${userToken}` } })).response.status, 200);

  const projects = await request('/api/projects', { headers: { Authorization: `Bearer ${userToken}` } });
  assert.equal(projects.response.status, 200);
  assert.deepEqual(projects.data.projects, []);

  const save = await request('/api/projects', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: {
      project: {
        id: 'qa-project', cvId: 'sample-fullstack', projectName: 'QA resume',
        cvData: { id: 'sample-fullstack', layout: { items: { profile: { html: '<p>Safe text</p><script>alert(1)</script><img src=x onerror="alert(2)"></p>' } } } }
      }
    }
  });
  assert.equal(save.response.status, 201);
  const storedHtml = save.data.project.cvData.layout.items.profile.html;
  assert.doesNotMatch(storedHtml, /script|onerror/i);
  assert.match(storedHtml, /Safe text/);

  const bulkImport = await request('/api/projects/import', {
    method: 'POST', headers: { Authorization: `Bearer ${userToken}` },
    body: { projects: [
      { id: 'imported-one', cvId: 'imported-one', projectName: 'Imported One', cvData: { id: 'imported-one', basics: { name: 'Candidate One' }, layout: { pageCount: 9999, items: { profile: { page: 9999, html: '<p>Imported</p><script>bad()</script>' } } } } },
      { id: 'imported-two', cvId: 'imported-two', projectName: 'Imported Two', cvData: { id: 'imported-two', basics: { name: 'Candidate Two' } } }
    ] }
  });
  assert.equal(bulkImport.response.status, 201);
  assert.equal(bulkImport.data.importedCount, 2);
  assert.equal(bulkImport.data.projects.length, 2);
  assert.equal(bulkImport.data.projects[0].cvData.layout.pageCount, 50, 'Imported layouts must enforce the page limit.');
  assert.doesNotMatch(bulkImport.data.projects[0].cvData.layout.items.profile.html, /script/i);
  const duplicateImport = await request('/api/projects/import', {
    method: 'POST', headers: { Authorization: `Bearer ${userToken}` },
    body: { projects: [{ id: 'imported-one', cvId: 'imported-one-copy', projectName: 'Duplicate ID', cvData: { id: 'imported-one-copy', basics: { name: 'Candidate Three' } } }] }
  });
  assert.equal(duplicateImport.response.status, 201);
  assert.notEqual(duplicateImport.data.projects[0].id, 'imported-one', 'Bulk import must not overwrite an existing project identifier.');

  // Logging out from a tab holding the stale pre-refresh cookie must revoke
  // the entire session family, including the token created by another tab.
  const concurrentSession = await request('/api/auth/login', {
    method: 'POST', body: { email: 'boufaiedmortadha7@gmail.com', password: 'New-strong-password-2026!' }
  });
  const staleCookie = concurrentSession.response.headers.get('set-cookie').split(';')[0];
  const rotatedSession = await request('/api/auth/refresh', { method: 'POST', headers: { Cookie: staleCookie }, body: {} });
  assert.equal(rotatedSession.response.status, 200);
  const rotatedAccess = rotatedSession.data.accessToken;
  const staleTabLogout = await request('/api/auth/logout', { method: 'POST', headers: { Cookie: staleCookie }, body: {} });
  assert.equal(staleTabLogout.response.status, 200);
  const rotatedTokenAfterLogout = await request('/api/auth/me', { headers: { Authorization: `Bearer ${rotatedAccess}` } });
  assert.equal(rotatedTokenAfterLogout.response.status, 401, 'Logout with an old concurrent-tab cookie must revoke every token in the session family.');

  const malformedProjectId = await request('/api/projects/%E0%A4%A', { headers: { Authorization: `Bearer ${userToken}` } });
  assert.equal(malformedProjectId.response.status, 400, 'Malformed percent-encoded resource identifiers must be validation errors.');

  const crossOriginLogout = await request('/api/auth/logout', {
    method: 'POST', headers: { Cookie: userCookie.split(';')[0], Origin: 'https://attacker.invalid' }, body: {}
  });
  assert.equal(crossOriginLogout.response.status, 403, 'Cookie-authenticated logout must reject cross-origin POSTs.');
  const logout = await request('/api/auth/logout', { method: 'POST', headers: { Cookie: userCookie.split(';')[0], Origin: BASE }, body: {} });
  assert.equal(logout.response.status, 200);
  const tokenAfterLogout = await request('/api/auth/me', { headers: { Authorization: `Bearer ${userToken}` } });
  assert.equal(tokenAfterLogout.response.status, 401, 'Logout must invalidate the access token immediately, not only its refresh token.');

  const unauthorized = await request('/api/admin/summary');
  assert.equal(unauthorized.response.status, 401);

  const adminLogin = await request('/api/auth/login', {
    method: 'POST', body: { email: 'qa-admin@example.test', password: 'QA-admin-password-2026!' }
  });
  assert.equal(adminLogin.response.status, 200);
  const adminToken = adminLogin.data.accessToken;
  const nonOwnerPersonalCv = await request('/api/me/personal-cv', { headers: { Authorization: `Bearer ${adminToken}` } });
  assert.equal(nonOwnerPersonalCv.response.status, 404, 'A different authenticated user must not read the owner CV.');
  const nonOwnerPersonalSave = await request('/api/me/personal-cv', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { cv: { id: 'mortadha-fullstack', basics: { name: 'Attacker' } } }
  });
  assert.equal(nonOwnerPersonalSave.response.status, 404, 'A different authenticated user must not overwrite the owner CV.');
  const adminMe = await request('/api/auth/me', { headers: { Authorization: `Bearer ${adminToken}` } });
  assert.equal(adminMe.response.status, 200);
  const selfDemotion = await request(`/api/admin/users/${adminMe.data.user.id}`, {
    method: 'PUT', headers: { Authorization: `Bearer ${adminToken}` }, body: { role: 'USER' }
  });
  assert.equal(selfDemotion.response.status, 400, 'An admin must not be able to demote their own active account.');
  const concurrentRegistrations = await Promise.all([1, 2, 3].map((number) => request('/api/auth/register', {
    method: 'POST',
    body: { name: `Concurrent ${number}`, email: `concurrent${number}@example.test`, password: 'Concurrent-strong-password-2026!' }
  })));
  assert.ok(concurrentRegistrations.every((item) => item.response.status === 201));
  const regularUserToken = concurrentRegistrations[0].data.accessToken;
  const summary = await request('/api/admin/summary', { headers: { Authorization: `Bearer ${adminToken}` } });
  assert.equal(summary.response.status, 200);
  assert.equal(summary.data.users, 5, 'Concurrent registrations must not overwrite one another.');

  const settings = await request('/api/admin/settings', {
    method: 'PUT', headers: { Authorization: `Bearer ${adminToken}` },
    body: { settings: {
      templateColors: { aurora: { primary: 'red; background:url(javascript:alert(1))', secondary: '#123456', dark: '#abcdef' } },
      platform: { defaultLayoutMode: 'freeform', allowGuestSession: false }
    } }
  });
  assert.equal(settings.response.status, 200);
  assert.match(settings.data.settings.templateColors.aurora.primary, /^#[0-9a-f]{3,6}$/i);
  assert.equal(settings.data.settings.platform.allowGuestSession, false, 'The admin guest-session setting must persist.');
  assert.equal(settings.data.settings.platform.defaultLayoutMode, 'freeform', 'The default layout mode must persist.');
  assert.equal(Object.hasOwn(settings.data.settings.platform, 'aiJobFitStatus'), false, 'The unavailable AI matching status must not be stored as an active feature setting.');
  const publicSettings = await request('/api/settings');
  assert.equal(publicSettings.response.status, 200);
  assert.equal(publicSettings.data.settings.platform.allowGuestSession, false, 'The public settings endpoint must expose the persisted guest policy.');
  assert.equal(publicSettings.data.settings.platform.defaultLayoutMode, 'freeform');

  const publishedDesignBody = {
    name: 'Editorial Product Lead',
    base: { kind: 'template', id: 'manuscript' },
    colors: { primary: '#81425b', secondary: '#f5e8ed', dark: '#281923' },
    styleSettings: { variant: 'colored', font: 'georgia' }
  };
  const publishedDesign = await request('/api/designs', {
    method: 'POST', headers: { Authorization: `Bearer ${adminToken}` }, body: publishedDesignBody
  });
  assert.equal(publishedDesign.response.status, 201);
  const anonymousDesigns = await request('/api/designs');
  assert.equal(anonymousDesigns.response.status, 200);
  assert.ok(anonymousDesigns.data.designs.some((design) => design.id === publishedDesign.data.design.id), 'Admin-published designs must be available to every user.');
  const userDesigns = await request('/api/designs', { headers: { Authorization: `Bearer ${regularUserToken}` } });
  const adminDesignForUser = userDesigns.data.designs.find((design) => design.id === publishedDesign.data.design.id);
  assert.equal(adminDesignForUser?.ownerRole, 'ADMIN');
  assert.equal(adminDesignForUser?.createdBy, 'admin');
  const forbiddenDesignEdit = await request(`/api/designs/${publishedDesign.data.design.id}`, {
    method: 'PUT', headers: { Authorization: `Bearer ${regularUserToken}` }, body: { ...publishedDesignBody, name: 'Changed by user' }
  });
  assert.equal(forbiddenDesignEdit.response.status, 404, 'Regular users must not edit an admin default design.');
  const updatePublishedDesign = await request(`/api/designs/${publishedDesign.data.design.id}`, {
    method: 'PUT', headers: { Authorization: `Bearer ${adminToken}` }, body: { ...publishedDesignBody, name: 'Editorial Product Lead — v2' }
  });
  assert.equal(updatePublishedDesign.response.status, 200);
  assert.equal(updatePublishedDesign.data.design.name, 'Editorial Product Lead — v2');
  const invalidPublishedDesign = await request(`/api/designs/${publishedDesign.data.design.id}`, {
    method: 'PUT', headers: { Authorization: `Bearer ${adminToken}` }, body: { ...publishedDesignBody, base: { kind: 'template', id: 'unknown' } }
  });
  assert.equal(invalidPublishedDesign.response.status, 400, 'Published design updates must retain the same layout validation as creation.');
  const deletePublishedDesign = await request(`/api/designs/${publishedDesign.data.design.id}`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(deletePublishedDesign.response.status, 200);

  const invalidLibrary = await request('/api/admin/cv-library', {
    method: 'PUT', headers: { Authorization: `Bearer ${adminToken}` },
    body: { library: { version: 1, cvs: ['not-a-cv-object'] } }
  });
  assert.equal(invalidLibrary.response.status, 400, 'Malformed CV examples must be rejected.');

  const library = {
    version: 4,
    defaultCvId: 'integration-sample',
    cvs: [{ id: 'integration-sample', title: 'Integration Sample', basics: { name: 'Demo Candidate' }, layout: { items: { profile: { html: '<p>Stored</p><script>bad()</script>' } } } }]
  };
  const updateLibrary = await request('/api/admin/cv-library', {
    method: 'PUT', headers: { Authorization: `Bearer ${adminToken}` }, body: { library }
  });
  assert.equal(updateLibrary.response.status, 200);
  assert.equal(updateLibrary.data.library.cvs[0].id, 'integration-sample');
  const publicLibrary = await request('/api/cv-library');
  assert.equal(publicLibrary.response.status, 200);
  assert.equal(publicLibrary.data.library.cvs[0].id, 'integration-sample');
  assert.doesNotMatch(publicLibrary.data.library.cvs[0].layout.items.profile.html, /script/i);
  const privatePersonalCv = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'private', 'mortadha-personal-cv.json'), 'utf8'));
  const publishPrivatePersonalCv = await request('/api/admin/cv-library', {
    method: 'PUT', headers: { Authorization: `Bearer ${adminToken}` },
    body: { library: { version: 1, defaultCvId: privatePersonalCv.id, cvs: [privatePersonalCv] } }
  });
  assert.equal(publishPrivatePersonalCv.response.status, 400, 'The owner personal CV must never be publishable as a public example.');
  assert.equal((await request('/api/cv-library')).data.library.cvs[0].id, 'integration-sample', 'A rejected private CV import leaves public examples unchanged.');
  const removeLastExample = await request('/api/admin/cv-library/cvs/integration-sample', {
    method: 'DELETE', headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(removeLastExample.response.status, 409, 'The admin library must retain at least one public CV example.');

  // User-uploaded photos bind to the uploading account & CV and are rejected when reused by another user.
  const validPngBuf = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex'
  );
  const validPngDataUrl = `data:image/png;base64,${validPngBuf.toString('base64')}`;

  const unauthPhotoUpload = await request('/api/me/photo', {
    method: 'POST', body: { dataUrl: validPngDataUrl, cvId: 'cv-unauth' }
  });
  assert.equal(unauthPhotoUpload.response.status, 401);

  const userPhotoUpload = await request('/api/me/photo', {
    method: 'POST',
    headers: { Authorization: `Bearer ${regularUserToken}` },
    body: { dataUrl: validPngDataUrl, cvId: 'cv-user-1' }
  });
  assert.equal(userPhotoUpload.response.status, 201);
  assert.match(userPhotoUpload.data.url, /^\/api\/photos\/[a-zA-Z0-9_-]+\.png$/);
  assert.equal(userPhotoUpload.data.photo.cvId, 'cv-user-1');

  const fetchedPhoto = await fetch(`${BASE}${userPhotoUpload.data.url}`);
  assert.equal(fetchedPhoto.status, 200);
  assert.equal(fetchedPhoto.headers.get('content-type'), 'image/png');
  assert.equal(fetchedPhoto.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(Buffer.compare(Buffer.from(await fetchedPhoto.arrayBuffer()), validPngBuf), 0);

  const foreignPhotoUse = await request('/api/admin/cv-library/cvs', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      cv: {
        id: 'foreign-photo-test',
        title: 'Foreign Photo Test',
        basics: { name: 'Other Candidate', image: userPhotoUpload.data.url }
      }
    }
  });
  assert.equal(foreignPhotoUse.response.status, 403, 'Another user must not attach a photo uploaded by someone else.');

  const userProjectWithPhoto = await request('/api/projects', {
    method: 'POST',
    headers: { Authorization: `Bearer ${regularUserToken}` },
    body: {
      id: 'prj-photo-user-1',
      cvId: 'cv-user-1',
      projectName: 'User CV With Photo',
      template: 'legacy-sidebar',
      cvData: {
        id: 'cv-user-1',
        title: 'User CV With Photo',
        template: 'legacy-sidebar',
        basics: { name: 'Regular User', image: userPhotoUpload.data.url }
      }
    }
  });
  assert.equal(userProjectWithPhoto.response.status, 201);
  assert.equal(userProjectWithPhoto.data.project.cvData.basics.image, userPhotoUpload.data.url);

  const adminPhotoUpload = await request('/api/me/photo', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { dataUrl: validPngDataUrl, cvId: 'integration-photo-example' }
  });
  assert.equal(adminPhotoUpload.response.status, 201);
  const savedLibraryWithPhoto = await request('/api/admin/cv-library/cvs', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      cv: {
        id: 'integration-photo-example',
        title: 'Admin Example With Photo',
        basics: { name: 'Example Candidate', image: adminPhotoUpload.data.url }
      }
    }
  });
  assert.equal(savedLibraryWithPhoto.response.status, 200);
  assert.equal(savedLibraryWithPhoto.data.cv.basics.image, adminPhotoUpload.data.url);

  const deleteUserProject = await request('/api/projects/prj-photo-user-1', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${regularUserToken}` }
  });
  assert.equal(deleteUserProject.response.status, 200);
  const deletedPhoto = await request('/api/me/photo', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${regularUserToken}` },
    body: { url: userPhotoUpload.data.url }
  });
  assert.equal(deletedPhoto.response.status, 200);
  assert.equal((await fetch(`${BASE}${userPhotoUpload.data.url}`)).status, 404);

  // Authentication routes are throttled by client IP after repeated attempts.
  let finalLogin;
  for (let i = 0; i < 11; i += 1) {
    finalLogin = await request('/api/auth/login', { method: 'POST', body: { email: 'nope@example.test', password: 'not-the-password' } });
  }
  assert.equal(finalLogin.response.status, 429);

  let finalReset;
  for (let i = 0; i < 5; i += 1) {
    finalReset = await request('/api/auth/reset-password', {
      method: 'POST', body: { resetToken: 'invalid-reset-token', newPassword: 'Still-a-strong-password-2026!', confirmPassword: 'Still-a-strong-password-2026!' }
    });
  }
  assert.equal(finalReset.response.status, 429, 'Password reset completion attempts must be throttled.');

  let finalRefresh;
  for (let i = 0; i < 61; i += 1) finalRefresh = await request('/api/auth/refresh', { method: 'POST', body: {} });
  assert.equal(finalRefresh.response.status, 429, 'Cookie refresh attempts must be throttled.');
});
