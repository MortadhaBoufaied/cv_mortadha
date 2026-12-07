const fs = require('fs');
const { readDb, writeDb, send, readBody, parseCookies, requireUser, requireAdmin, ENV } = require('../models/database');
const service = require('../services/resume.service');
const mailer = require('../services/mailer.service');
const personalCvService = require('../services/personal-cv.service');
const designService = require('../services/design.service');
const photoService = require('../services/photo.service');
const { enqueueMutation } = require('../utils/mutation-queue');

function decodePathSegment(value) {
  try { return decodeURIComponent(value); }
  catch (_) {
    const error = new Error('Invalid resource identifier.');
    error.statusCode = 400;
    throw error;
  }
}

async function handleApi(req, res, pathname, parsedBody) {
  const readRequestBody = async () => {
    const body = parsedBody === undefined ? await readBody(req) : parsedBody;
    return body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  };
  try {
    if (req.method === 'GET' && pathname === '/api/health') return send(res, 200, service.getHealth().body);
    const db = readDb();
    if (req.method === 'GET' && pathname === '/api/settings') return send(res, 200, service.getSettings(db).body);
    if (req.method === 'GET' && pathname === '/api/cv-library') return send(res, 200, service.getCvLibrary().body);

    if (req.method === 'POST' && pathname === '/api/auth/register') {
      const body = await readRequestBody();
      const result = service.registerUser(db, body);
      writeDb(db);
      return send(res, result.status, result.body, result.headers);
    }

    if (req.method === 'POST' && pathname === '/api/auth/login') {
      const body = await readRequestBody();
      const result = service.loginUser(db, body);
      writeDb(db);
      return send(res, result.status, result.body, result.headers);
    }

    if (req.method === 'POST' && pathname === '/api/auth/refresh') {
      const body = await readRequestBody();
      const refreshToken = body.refreshToken || parseCookies(req).refreshToken;
      const result = service.refreshAuth(db, refreshToken);
      writeDb(db);
      return send(res, result.status, result.body, result.headers);
    }

    if (req.method === 'POST' && pathname === '/api/auth/logout') {
      const refreshToken = parseCookies(req).refreshToken;
      const result = service.logoutUser(db, refreshToken);
      writeDb(db);
      return send(res, result.status, result.body, result.headers);
    }

    if (req.method === 'GET' && pathname === '/api/auth/me') {
      const user = requireUser(req, db);
      return send(res, 200, service.getAuthenticatedUser(user).body);
    }

    // Private owner CV: authenticated owner in every environment. For a local
    // single-user installation only, allow loopback guest access so the owner
    // sees their own starter CV before creating an account. Never expose this
    // route to LAN clients or production guests.
    if (req.method === 'GET' && pathname === '/api/me/personal-cv') {
      const remoteAddress = String(req.socket?.remoteAddress || '').toLowerCase();
      const isLoopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remoteAddress);
      const isProduction = String(ENV.NODE_ENV || 'development').toLowerCase() === 'production';
      const hasAuthorization = Boolean(req.headers.authorization);
      let cv = null;
      if (hasAuthorization) {
        const user = requireUser(req, db);
        cv = personalCvService.getPersonalCvForUser(user, ENV.PERSONAL_CV_OWNER_EMAIL, db);
      } else if (!isProduction && isLoopback) {
        cv = personalCvService.getStoredPersonalCv(db);
      } else {
        const error = new Error('Authentication required.');
        error.statusCode = 401;
        throw error;
      }
      if (!cv) return send(res, 404, { error: 'No private starter CV is configured for this account.' }, { 'Cache-Control': 'private, no-store' });
      return send(res, 200, { cv, visibility: 'private', source: db.personalCv ? 'personal-owner' : 'personal-starter' }, { 'Cache-Control': 'private, no-store', 'Vary': 'Authorization, Cookie' });
    }

    const photoMatch = pathname.match(/^\/api\/photos\/([^/]+)$/);
    if (photoMatch && (req.method === 'GET' || req.method === 'HEAD')) {
      const resolved = photoService.resolvePhoto(db, decodePathSegment(photoMatch[1]));
      if (!resolved) return send(res, 404, { error: 'Photo not found.' }, { 'Cache-Control': 'no-store' });
      const buf = fs.readFileSync(resolved.filePath);
      res.writeHead(200, {
        'Content-Type': resolved.contentType,
        'Content-Length': buf.length,
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Cache-Control': 'private, max-age=3600'
      });
      res.end(req.method === 'HEAD' ? undefined : buf);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/me/photo') {
      const user = requireUser(req, db);
      const body = await readRequestBody();
      const record = photoService.savePhotoFromDataUrl(db, user, body.dataUrl, {
        cvId: body.cvId,
        projectId: body.projectId
      });
      writeDb(db);
      return send(res, 201, {
        url: record.url,
        photo: {
          id: record.id,
          url: record.url,
          ownerId: record.ownerId,
          cvId: record.cvId,
          projectId: record.projectId
        }
      }, { 'Cache-Control': 'private, no-store' });
    }

    if (req.method === 'DELETE' && pathname === '/api/me/photo') {
      const user = requireUser(req, db);
      const body = await readRequestBody();
      const removed = photoService.deletePhotoForUser(db, user, {
        url: body.url,
        cvId: body.cvId,
        projectId: body.projectId
      });
      photoService.pruneUnusedPhotosForUser(db, user.id);
      writeDb(db);
      return send(res, 200, { removed });
    }

    if (req.method === 'PUT' && pathname === '/api/me/personal-cv') {
      const user = requireUser(req, db);
      const body = await readRequestBody();
      const incomingCv = body.cv || body;
      photoService.bindCvPhotoToUser(db, user, incomingCv, { cvId: incomingCv?.id || 'mortadha-fullstack' });
      const saved = personalCvService.savePersonalCvForUser(db, user, incomingCv, ENV.PERSONAL_CV_OWNER_EMAIL);
      photoService.pruneUnusedPhotosForUser(db, user.id);
      writeDb(db);
      return send(res, 200, { cv: saved, visibility: 'private', source: 'personal-owner' }, { 'Cache-Control': 'private, no-store', 'Vary': 'Authorization, Cookie' });
    }

    if (req.method === 'POST' && pathname === '/api/auth/forgot-password') {
      if (!mailer.isConfigured()) return send(res, 503, { error: 'Password recovery is temporarily unavailable. Please contact support.' });
      const body = await readRequestBody();
      const result = service.requestPasswordReset(db, body);
      writeDb(db);
      send(res, result.status, result.body, result.headers);
      if (result.mailDelivery) {
        const delivery = result.mailDelivery;
        setImmediate(() => {
          mailer.sendPasswordResetEmail({ to: delivery.to, code: delivery.code, expiresMinutes: 15 }).catch((error) => {
            console.error('[auth] password reset email delivery failed:', error.message);
            enqueueMutation(() => {
              const latest = readDb();
              const reset = latest.passwordResets.find((item) => item.id === delivery.resetId && !item.usedAt);
              if (reset) {
                reset.usedAt = new Date().toISOString();
                writeDb(latest);
              }
            }).catch((queueError) => console.error('[auth] failed to invalidate undelivered reset:', queueError.message));
          });
        });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/auth/verify-reset-code') {
      const body = await readRequestBody();
      const result = service.verifyResetCode(db, body);
      writeDb(db);
      return send(res, result.status, result.body, result.headers);
    }

    if (req.method === 'POST' && pathname === '/api/auth/reset-password') {
      const body = await readRequestBody();
      const result = service.resetPassword(db, body);
      writeDb(db);
      return send(res, result.status, result.body, result.headers);
    }

    // Saved designs: public admin designs for everyone, private designs for their owner.
    if (pathname === '/api/designs') {
      if (req.method === 'GET') {
        let user = null;
        if (req.headers.authorization) {
          try { user = requireUser(req, db); } catch (_) { user = null; }
        }
        const result = designService.listDesigns(db, user);
        return send(res, result.status, result.body, { 'Cache-Control': 'private, no-store', 'Vary': 'Authorization' });
      }
      if (req.method === 'POST') {
        const user = requireUser(req, db);
        const body = await readRequestBody();
        const result = designService.createDesign(db, user, body);
        if (result.status < 400) writeDb(db);
        return send(res, result.status, result.body);
      }
    }

    const designMatch = pathname.match(/^\/api\/designs\/([^/]+)$/);
    if (designMatch && req.method === 'PUT') {
      const user = requireUser(req, db);
      const body = await readRequestBody();
      const result = designService.updateDesign(db, user, decodePathSegment(designMatch[1]), body);
      if (result.status < 400) writeDb(db);
      return send(res, result.status, result.body);
    }
    if (designMatch && req.method === 'DELETE') {
      const user = requireUser(req, db);
      const result = designService.deleteDesign(db, user, decodePathSegment(designMatch[1]));
      if (result.status < 400) writeDb(db);
      return send(res, result.status, result.body);
    }

    if (req.method === 'POST' && pathname === '/api/projects/import') {
      const user = requireUser(req, db);
      if (user.role === 'ADMIN') return send(res, 403, { error: 'Admins manage public CV examples instead of personal projects.' });
      const body = await readRequestBody();
      const result = service.importProjects(db, user, body);
      if (result.status < 400) writeDb(db);
      return send(res, result.status, result.body, result.headers);
    }

    if (pathname === '/api/projects') {
      const user = requireUser(req, db);
      if (user.role === 'ADMIN') {
        if (req.method === 'GET') return send(res, 200, { projects: [] });
        if (req.method === 'POST') return send(res, 403, { error: 'Admins publish public CV examples instead of personal projects.' });
      }
      if (req.method === 'GET') return send(res, 200, service.listProjects(db, user).body);
      if (req.method === 'POST') {
        const body = await readRequestBody();
        const incomingProject = body.project || body;
        photoService.bindCvPhotoToUser(db, user, incomingProject?.cvData, {
          cvId: incomingProject?.cvId || incomingProject?.cvData?.id,
          projectId: incomingProject?.id
        });
        const result = service.saveProject(db, user, body);
        photoService.pruneUnusedPhotosForUser(db, user.id);
        writeDb(db);
        return send(res, result.status, result.body, result.headers);
      }
    }

    const projectMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
    if (projectMatch) {
      const user = requireUser(req, db);
      const projectId = decodePathSegment(projectMatch[1]);
      if (req.method === 'PUT') {
        const body = await readRequestBody();
        const incomingProject = body.project || body;
        photoService.bindCvPhotoToUser(db, user, incomingProject?.cvData, {
          cvId: incomingProject?.cvId || incomingProject?.cvData?.id,
          projectId
        });
        const result = service.updateProject(db, user, projectId, body);
        photoService.pruneUnusedPhotosForUser(db, user.id);
        writeDb(db);
        return send(res, result.status, result.body, result.headers);
      }
      if (req.method === 'DELETE') {
        const result = service.deleteProject(db, user, projectId);
        photoService.pruneUnusedPhotosForUser(db, user.id);
        writeDb(db);
        return send(res, result.status, result.body, result.headers);
      }
    }

    if (req.method === 'GET' && pathname === '/api/admin/summary') {
      requireAdmin(req, db);
      return send(res, 200, service.adminSummary(db).body);
    }

    if (req.method === 'GET' && pathname === '/api/admin/users') {
      requireAdmin(req, db);
      return send(res, 200, service.adminUsers(db).body);
    }

    if (req.method === 'GET' && pathname === '/api/admin/projects') {
      requireAdmin(req, db);
      return send(res, 200, service.adminProjects(db).body);
    }

    if (req.method === 'GET' && pathname === '/api/admin/settings') {
      requireAdmin(req, db);
      return send(res, 200, service.adminSettings(db).body);
    }

    if (req.method === 'PUT' && pathname === '/api/admin/settings') {
      requireAdmin(req, db);
      const body = await readRequestBody();
      const result = service.updateAdminSettings(db, body);
      writeDb(db);
      return send(res, result.status, result.body, result.headers);
    }

    if (req.method === 'GET' && pathname === '/api/admin/cv-library') {
      requireAdmin(req, db);
      return send(res, 200, service.adminCvLibrary().body);
    }

    if (req.method === 'PUT' && pathname === '/api/admin/cv-library') {
      requireAdmin(req, db);
      const body = await readRequestBody();
      const result = service.updateAdminCvLibrary(body);
      writeDb(db);
      return send(res, result.status, result.body, result.headers);
    }

    if (req.method === 'PUT' && pathname === '/api/admin/cv-library/cvs') {
      const admin = requireAdmin(req, db);
      const body = await readRequestBody();
      const incomingCv = body.cv || body;
      photoService.bindCvPhotoToUser(db, admin, incomingCv, { cvId: incomingCv?.id });
      const result = service.upsertAdminCvExample(body);
      photoService.pruneUnusedPhotosForUser(db, admin.id);
      writeDb(db);
      return send(res, result.status, result.body, result.headers);
    }

    const adminCvExampleMatch = pathname.match(/^\/api\/admin\/cv-library\/cvs\/([^/]+)$/);
    if (adminCvExampleMatch && req.method === 'DELETE') {
      requireAdmin(req, db);
      const result = service.removeAdminCvExample(decodePathSegment(adminCvExampleMatch[1]));
      writeDb(db);
      return send(res, result.status, result.body, result.headers);
    }

    const adminUserMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (adminUserMatch && req.method === 'PUT') {
      const admin = requireAdmin(req, db);
      const userId = decodePathSegment(adminUserMatch[1]);
      const body = await readRequestBody();
      const result = service.updateAdminUserRole(db, admin, userId, body);
      writeDb(db);
      return send(res, result.status, result.body, result.headers);
    }

    const adminProjectMatch = pathname.match(/^\/api\/admin\/projects\/([^/]+)$/);
    if (adminProjectMatch && req.method === 'DELETE') {
      requireAdmin(req, db);
      const result = service.deleteAdminProject(db, decodePathSegment(adminProjectMatch[1]));
      writeDb(db);
      return send(res, result.status, result.body, result.headers);
    }

    return send(res, 404, { error: 'Not found.' });
  } catch (error) {
    const status = Number(error.statusCode) || 500;
    if (status >= 500) {
      console.error('[api] request failed:', error.message);
      return send(res, status, { error: status === 503 ? error.message : 'The request could not be completed. Please try again.' });
    }
    return send(res, status, { error: error.message || 'Request failed.' });
  }
}

module.exports = { handleApi };
