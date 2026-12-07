'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR, readCvLibrary } = require('../models/database');

const PHOTOS_DIR = path.join(DATA_DIR, 'photos');
const MAX_PHOTO_BYTES = 1_200_000;
const ALLOWED_TYPES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp']
]);
const SAFE_PHOTO_URL_RE = /^\/api\/photos\/([a-zA-Z0-9._-]+)$/;

function ensurePhotosDir() {
  fs.mkdirSync(PHOTOS_DIR, { recursive: true, mode: 0o700 });
}

function safeUserPrefix(userId) {
  return String(userId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'user';
}

function ensurePhotoIndex(db) {
  if (!Array.isArray(db.photos)) db.photos = [];
  return db.photos;
}

function extractPhotoFilename(url) {
  const match = String(url || '').trim().match(SAFE_PHOTO_URL_RE);
  return match ? match[1] : '';
}

function parseDataUrl(dataUrl) {
  const match = String(dataUrl || '').trim().match(/^data:(image\/(?:jpeg|png|webp));base64,([a-z0-9+/=]+)$/i);
  if (!match) {
    const error = new Error('Unsupported image format. Use JPEG, PNG, or WebP.');
    error.statusCode = 415;
    throw error;
  }
  return {
    contentType: match[1].toLowerCase(),
    buffer: Buffer.from(match[2], 'base64')
  };
}

function validateImageBuffer(buf, contentType) {
  if (!Buffer.isBuffer(buf) || buf.length < 64) {
    const error = new Error('No valid image data received.');
    error.statusCode = 400;
    throw error;
  }
  if (buf.length > MAX_PHOTO_BYTES) {
    const error = new Error(`Photo must be under ${Math.round(MAX_PHOTO_BYTES / 1024)} KB.`);
    error.statusCode = 413;
    throw error;
  }
  const ext = ALLOWED_TYPES.get(String(contentType || '').toLowerCase());
  if (!ext) {
    const error = new Error('Unsupported image format. Use JPEG, PNG, or WebP.');
    error.statusCode = 415;
    throw error;
  }
  const h = buf.subarray(0, 16);
  const isJpeg = h[0] === 0xFF && h[1] === 0xD8 && h[2] === 0xFF;
  const isPng = h[0] === 0x89 && h[1] === 0x50 && h[2] === 0x4E && h[3] === 0x47;
  const isWebp = h.length >= 12 && h.subarray(0, 4).toString('ascii') === 'RIFF' && h.subarray(8, 12).toString('ascii') === 'WEBP';
  if (!isJpeg && !isPng && !isWebp) {
    const error = new Error('File content does not match a supported image format.');
    error.statusCode = 415;
    throw error;
  }
  return ext;
}

function collectReferencedPhotoUrls(db) {
  const refs = new Set();
  const addRef = (url) => {
    const fn = extractPhotoFilename(url);
    if (fn) refs.add(`/api/photos/${fn}`);
  };
  if (db.personalCv?.basics?.image) addRef(db.personalCv.basics.image);
  if (Array.isArray(db.projects)) {
    db.projects.forEach((project) => addRef(project?.cvData?.basics?.image));
  }
  try {
    const lib = readCvLibrary();
    (lib?.cvs || []).forEach((cv) => addRef(cv?.basics?.image));
  } catch (_) { /* optional */ }
  return refs;
}

function removePhotoFile(filename) {
  if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..') || filename.includes('\0')) return;
  try {
    const filePath = path.join(PHOTOS_DIR, filename);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (_) { /* ignore */ }
}

/**
 * Saves an uploaded profile photo on disk and registers it to the uploading user & CV.
 */
function savePhoto(db, user, buf, contentType, { cvId = '', projectId = '' } = {}) {
  if (!user || !user.id) {
    const error = new Error('Authentication required.');
    error.statusCode = 401;
    throw error;
  }
  const ext = validateImageBuffer(buf, contentType);
  ensurePhotosDir();
  const photos = ensurePhotoIndex(db);
  const token = crypto.randomBytes(12).toString('hex');
  const filename = `${safeUserPrefix(user.id)}-${token}${ext}`;
  const filePath = path.join(PHOTOS_DIR, filename);
  fs.writeFileSync(filePath, buf, { mode: 0o600 });

  const record = {
    id: `pht-${crypto.randomBytes(8).toString('hex')}`,
    filename,
    url: `/api/photos/${filename}`,
    ownerId: user.id,
    ownerEmail: String(user.email || '').trim().toLowerCase(),
    cvId: String(cvId || '').trim().slice(0, 120),
    projectId: String(projectId || '').trim().slice(0, 160),
    contentType: String(contentType || '').toLowerCase(),
    size: buf.length,
    createdAt: new Date().toISOString()
  };
  photos.unshift(record);
  if (photos.length > 2000) photos.length = 2000;
  return { ...record };
}

function savePhotoFromDataUrl(db, user, dataUrl, meta = {}) {
  const { contentType, buffer } = parseDataUrl(dataUrl);
  return savePhoto(db, user, buffer, contentType, meta);
}

/**
 * Verifies a /api/photos/... reference in a saved CV belongs to the saving user,
 * and promotes uploaded data:image/... photos into user-owned server photo records.
 */
function bindCvPhotoToUser(db, user, cv, { cvId = '', projectId = '' } = {}) {
  if (!cv?.basics?.image || !user?.id) return cv;
  const raw = String(cv.basics.image).trim();
  const filename = extractPhotoFilename(raw);
  if (filename) {
    const photos = ensurePhotoIndex(db);
    const existing = photos.find((entry) => entry.filename === filename);
    if (!existing || existing.ownerId !== user.id) {
      const error = new Error('You cannot attach a photo uploaded by another user.');
      error.statusCode = 403;
      throw error;
    }
    if (cvId && !existing.cvId) existing.cvId = String(cvId).slice(0, 120);
    if (projectId && !existing.projectId) existing.projectId = String(projectId).slice(0, 160);
    return cv;
  }
  if (/^data:image\/(?:jpeg|png|webp);base64,/i.test(raw)) {
    const saved = savePhotoFromDataUrl(db, user, raw, { cvId: cvId || cv.id || '', projectId });
    cv.basics.image = saved.url;
  }
  return cv;
}

function deletePhotoForUser(db, user, { url = '', cvId = '', projectId = '' } = {}) {
  if (!user || !user.id) return false;
  const photos = ensurePhotoIndex(db);
  const targetFilename = extractPhotoFilename(url);
  const referenced = collectReferencedPhotoUrls(db);
  let removed = false;
  for (let i = photos.length - 1; i >= 0; i -= 1) {
    const item = photos[i];
    if (item.ownerId !== user.id) continue;
    if (referenced.has(item.url)) continue;
    const matchByUrl = targetFilename && item.filename === targetFilename;
    const matchByCv = !targetFilename && cvId && item.cvId === cvId;
    const matchByProject = !targetFilename && projectId && item.projectId === projectId;
    if (matchByUrl || matchByCv || matchByProject) {
      removePhotoFile(item.filename);
      photos.splice(i, 1);
      removed = true;
    }
  }
  return removed;
}

function pruneUnusedPhotosForUser(db, userId) {
  if (!userId) return;
  const photos = ensurePhotoIndex(db);
  const referenced = collectReferencedPhotoUrls(db);
  for (let i = photos.length - 1; i >= 0; i -= 1) {
    const item = photos[i];
    if (item.ownerId !== userId) continue;
    if (!referenced.has(item.url)) {
      removePhotoFile(item.filename);
      photos.splice(i, 1);
    }
  }
}

function resolvePhoto(db, filename) {
  if (!filename || typeof filename !== 'string') return null;
  if (filename.includes('/') || filename.includes('\\') || filename.includes('..') || filename.includes('\0')) return null;
  const ext = path.extname(filename).toLowerCase();
  const type = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[ext];
  if (!type) return null;
  const filePath = path.join(PHOTOS_DIR, filename);
  if (!fs.existsSync(filePath)) return null;
  try {
    const canonical = fs.realpathSync(filePath);
    const canonicalDir = fs.realpathSync(PHOTOS_DIR);
    const relative = path.relative(canonicalDir, canonical);
    if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  } catch (_) {
    return null;
  }
  const photos = Array.isArray(db?.photos) ? db.photos : [];
  const record = photos.find((entry) => entry.filename === filename) || null;
  return { filePath, contentType: type, record };
}

module.exports = {
  PHOTOS_DIR,
  ensurePhotosDir,
  savePhoto,
  savePhotoFromDataUrl,
  bindCvPhotoToUser,
  deletePhotoForUser,
  pruneUnusedPhotosForUser,
  resolvePhoto
};
