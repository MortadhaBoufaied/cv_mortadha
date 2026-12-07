'use strict';

const fs = require('fs');
const path = require('path');
const { sanitizeCv } = require('../utils/sanitize');

const PROJECT_ROOT = path.resolve(__dirname, '../../../..');
const PERSONAL_CV_PATH = path.join(PROJECT_ROOT, 'config', 'private', 'mortadha-personal-cv.json');
let cachedCv = null;
let cachedMtime = 0;

const MAX_PERSONAL_CV_BYTES = 2_000_000;
const COLLECTION_KEYS = ['skills', 'experience', 'projects', 'education', 'certifications', 'languages', 'interests', 'volunteering', 'links'];

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function readPersonalCv() {
  const stats = fs.statSync(PERSONAL_CV_PATH);
  if (cachedCv && cachedMtime === stats.mtimeMs) return JSON.parse(JSON.stringify(cachedCv));
  const parsed = JSON.parse(fs.readFileSync(PERSONAL_CV_PATH, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !parsed.basics?.email || !parsed.id) {
    throw new Error('The private personal CV seed is malformed.');
  }
  cachedCv = sanitizeCv(parsed);
  cachedMtime = stats.mtimeMs;
  return JSON.parse(JSON.stringify(cachedCv));
}

function resolveOwnerEmail(configuredOwnerEmail = '') {
  const seed = readPersonalCv();
  return normalizeEmail(configuredOwnerEmail || seed.basics.email);
}

function canAccessPersonalCv(user, configuredOwnerEmail = '') {
  if (!user || !user.email) return false;
  const ownerEmail = resolveOwnerEmail(configuredOwnerEmail);
  return Boolean(ownerEmail && normalizeEmail(user.email) === ownerEmail);
}

function getStoredPersonalCv(db = null) {
  if (db?.personalCv && typeof db.personalCv === 'object' && !Array.isArray(db.personalCv)) {
    return sanitizeCv(JSON.parse(JSON.stringify(db.personalCv)));
  }
  return readPersonalCv();
}

function getPersonalCvForUser(user, configuredOwnerEmail = '', db = null) {
  if (!canAccessPersonalCv(user, configuredOwnerEmail)) return null;
  return getStoredPersonalCv(db);
}

function validatePersonalCvInput(input, seedId) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    const error = new Error('A valid CV object is required.');
    error.statusCode = 400;
    throw error;
  }
  const cv = sanitizeCv(input);
  if (!cv.basics || typeof cv.basics !== 'object' || Array.isArray(cv.basics)) {
    const error = new Error('The personal CV must include a valid basics section.');
    error.statusCode = 400;
    throw error;
  }
  cv.id = seedId;
  cv.title = String(cv.title || cv.basics.name || 'Personal CV').trim().slice(0, 180) || 'Personal CV';
  cv.basics.name = String(cv.basics.name || '').trim().slice(0, 120);
  if (!cv.basics.name) {
    const error = new Error('The personal CV must include a candidate name.');
    error.statusCode = 400;
    throw error;
  }
  cv.tags = Array.isArray(cv.tags) ? [...new Set([...cv.tags.map(String), 'private-personal'])].slice(0, 30) : ['private-personal'];
  cv.layoutMode = cv.layoutMode === 'freeform' ? 'freeform' : 'template';
  for (const key of COLLECTION_KEYS) {
    if (cv[key] === undefined) cv[key] = [];
    if (!Array.isArray(cv[key]) || cv[key].length > 100) {
      const error = new Error(`Invalid ${key} section in personal CV.`);
      error.statusCode = 400;
      throw error;
    }
    const stringsOnly = ['links', 'interests', 'volunteering'].includes(key);
    if (cv[key].some((item) => (stringsOnly ? typeof item !== 'string' : (!item || typeof item !== 'object' || Array.isArray(item))))) {
      const error = new Error(`Invalid item in ${key} section of personal CV.`);
      error.statusCode = 400;
      throw error;
    }
  }
  if (Buffer.byteLength(JSON.stringify(cv), 'utf8') > MAX_PERSONAL_CV_BYTES) {
    const error = new Error('The personal CV exceeds the 2 MB storage limit.');
    error.statusCode = 413;
    throw error;
  }
  cv.updatedAt = new Date().toISOString();
  return cv;
}

function savePersonalCvForUser(db, user, input, configuredOwnerEmail = '') {
  if (!canAccessPersonalCv(user, configuredOwnerEmail)) {
    const error = new Error('No private starter CV is configured for this account.');
    error.statusCode = 404;
    throw error;
  }
  const seed = readPersonalCv();
  const nextCv = validatePersonalCvInput(input, seed.id);
  db.personalCv = nextCv;
  return JSON.parse(JSON.stringify(nextCv));
}

module.exports = {
  readPersonalCv,
  canAccessPersonalCv,
  getStoredPersonalCv,
  getPersonalCvForUser,
  savePersonalCvForUser
};
