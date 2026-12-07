const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { sanitizeCv, sanitizeHexColor, hasRobustHtmlSanitizer } = require('../utils/sanitize');
const { readPersonalCv } = require('../services/personal-cv.service');

const ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const DATA_DIR = path.resolve(process.env.CVBUILDR_DATA_DIR || path.join(ROOT, 'tmp'));
const DB_PATH = path.join(DATA_DIR, 'cvbuildr-db.json');
const CV_LIBRARY_PATH = path.resolve(process.env.CVBUILDR_CV_LIBRARY_PATH || path.join(ROOT, 'config', 'data', 'cv_library.json'));

function loadEnv() {
  const file = path.join(ROOT, 'config', '.env');
  if (!fs.existsSync(file)) return {};
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).reduce((env, line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return env;
    const index = trimmed.indexOf('=');
    if (index < 0) return env;
    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    env[key] = value;
    return env;
  }, {});
}

const ENV = { ...loadEnv(), ...process.env };
const PORT = Number(ENV.PORT || 8765);
const ACCESS_TTL = Number(ENV.ACCESS_TOKEN_TTL_SECONDS || 900);
const REFRESH_TTL = Number(ENV.REFRESH_TOKEN_TTL_SECONDS || 604800);
const MAX_ACTIVE_SESSIONS_PER_USER = 10;
const JWT_SECRET = ENV.JWT_SECRET || crypto.randomBytes(48).toString('base64url');

const SUPPORTED_TEMPLATES = new Set(['aurora', 'minimal', 'sapphire', 'emerald', 'noir', 'classic', 'legacy-sectionline', 'legacy-sidebar', 'manuscript']);

const DEFAULT_SETTINGS = {
  templateColors: {
    aurora: { primary: '#111827', secondary: '#eef2ff', dark: '#111827' },
    minimal: { primary: '#111111', secondary: '#f4f4f5', dark: '#18181b' },
    sapphire: { primary: '#0f4c81', secondary: '#dbeafe', dark: '#0f172a' },
    emerald: { primary: '#087f5b', secondary: '#d1fae5', dark: '#064e3b' },
    noir: { primary: '#f7f7fb', secondary: '#272b35', dark: '#f7f7fb' },
    classic: { primary: '#111111', secondary: '#f5f5f4', dark: '#111111' },
    'legacy-sectionline': { primary: '#5f7280', secondary: '#f2f5f7', dark: '#151515' },
    manuscript: { primary: '#222222', secondary: '#eeeeee', dark: '#111111' },
    'legacy-sidebar': { primary: '#5f7280', secondary: '#f2f5f7', dark: '#151515' }
  },
  platform: {
    defaultLayoutMode: 'template',
    allowGuestSession: true
  },
  designs: {
    hiddenGeneratedDesignIds: []
  },
  updatedAt: ''
};

function now() {
  return new Date().toISOString();
}

function id(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const iterations = 310000;
  const hash = crypto.pbkdf2Sync(String(password || ''), salt, iterations, 32, 'sha256').toString('hex');
  return `pbkdf2:${iterations}:${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split(':');
  const iterations = parts.length === 4 && /^\d+$/.test(parts[1]) ? Number(parts[1]) : 210000;
  const salt = parts.length === 4 ? parts[2] : parts[1];
  const expected = parts.length === 4 ? parts[3] : parts[2];
  if (!salt || !Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000 || !/^[a-f0-9]{64}$/i.test(expected || '')) return false;
  const actual = crypto.pbkdf2Sync(String(password || ''), salt, iterations, 32, 'sha256').toString('hex');
  const actualBuffer = Buffer.from(actual, 'hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  return actualBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

const DUMMY_PASSWORD_HASH = hashPassword(crypto.randomBytes(32).toString('hex'));

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

function signJwt(payload, ttlSeconds = ACCESS_TTL) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const body = {
    ...payload,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds
  };
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(body))}`;
  const signature = crypto.createHmac('sha256', JWT_SECRET).update(unsigned).digest('base64url');
  return `${unsigned}.${signature}`;
}

function verifyJwt(token) {
  const [header, body, signature, extra] = String(token || '').split('.');
  if (!header || !body || !signature || extra) throw new Error('Invalid token');
  const parsedHeader = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
  if (parsedHeader.alg !== 'HS256' || parsedHeader.typ !== 'JWT') throw new Error('Invalid token');
  const expected = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(actualBuffer, expectedBuffer)) throw new Error('Invalid token');
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) throw new Error('Token expired');
  return payload;
}

function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email, role: user.role || 'USER', createdAt: user.createdAt };
}

function refreshCipherKey() {
  return crypto.createHash('sha256').update(`cvbuildr-refresh-rotation:${JWT_SECRET}`).digest();
}

function encryptRefreshToken(token) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', refreshCipherKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(token), 'utf8'), cipher.final()]);
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
}

function decryptRefreshToken(value) {
  const [ivPart, tagPart, encryptedPart, extra] = String(value || '').split('.');
  if (!ivPart || !tagPart || !encryptedPart || extra) throw new Error('Invalid encrypted refresh token.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', refreshCipherKey(), Buffer.from(ivPart, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(encryptedPart, 'base64url')), decipher.final()]).toString('utf8');
}

function issueAccessToken(user, sessionId) {
  return signJwt({ sub: user.email, userId: user.id, role: user.role || 'USER', ver: Number(user.tokenVersion || 0), sid: String(sessionId || '') });
}

function issueTokens(user, db, oldRefreshToken = '', existingSessionId = '') {
  const timestamp = Date.now();
  const sessionId = String(existingSessionId || id('ses'));
  const revokedRetentionMs = 30 * 24 * 60 * 60 * 1000;
  // Keep active, unexpired sessions; retain recently revoked hashes briefly for
  // replay investigation, but do not let expired/revoked tokens grow forever.
  db.refreshTokens = (Array.isArray(db.refreshTokens) ? db.refreshTokens : []).filter((token) => {
    const expiresAt = Date.parse(token.expiresAt || '');
    const revokedAt = token.revokedAt ? Date.parse(token.revokedAt) : NaN;
    if (!token.revokedAt) return Number.isFinite(expiresAt) && expiresAt > timestamp;
    return Number.isFinite(revokedAt) && revokedAt > timestamp - revokedRetentionMs;
  });
  let replacedTokenHash = '';
  // Expired concurrent-tab recovery material must be pruned on every token issue,
  // not only during refresh rotation (new logins also trigger this cleanup).
  db.refreshTokens.forEach((token) => {
    if (token.rotationGraceUntil && Date.parse(token.rotationGraceUntil) <= timestamp) {
      delete token.rotationGraceUntil;
      delete token.rotatedFromHash;
      delete token.rotatedRefreshTokenCipher;
    }
  });
  // Bound active refresh-token state per account. Refreshing an existing
  // session does not consume another slot; a new login replaces the oldest
  // active session once the configured device/session limit is reached.
  const activeSessions = new Map();
  db.refreshTokens.forEach((token) => {
    if (token.userId !== user.id || token.revokedAt || Date.parse(token.expiresAt || '') <= timestamp) return;
    const tokenSessionId = String(token.sessionId || token.id || '');
    if (!tokenSessionId) return;
    const createdAt = Date.parse(token.createdAt || '') || timestamp;
    if (!activeSessions.has(tokenSessionId) || createdAt < activeSessions.get(tokenSessionId)) activeSessions.set(tokenSessionId, createdAt);
  });
  if (!existingSessionId || !activeSessions.has(String(existingSessionId))) {
    while (activeSessions.size >= MAX_ACTIVE_SESSIONS_PER_USER) {
      const oldestSessionId = [...activeSessions.entries()].sort((a, b) => a[1] - b[1])[0]?.[0];
      if (!oldestSessionId) break;
      db.refreshTokens.forEach((token) => {
        if (token.userId === user.id && String(token.sessionId || token.id || '') === oldestSessionId && !token.revokedAt) token.revokedAt = now();
      });
      activeSessions.delete(oldestSessionId);
    }
  }
  if (oldRefreshToken) {
    replacedTokenHash = sha256(oldRefreshToken);
    db.refreshTokens.forEach((token) => {
      if (token.tokenHash === replacedTokenHash) token.revokedAt = now();
    });
  }
  const refreshToken = `${id('rt')}.${crypto.randomBytes(36).toString('base64url')}`;
  const refreshRecord = {
    id: id('rts'),
    userId: user.id,
    sessionId,
    tokenHash: sha256(refreshToken),
    expiresAt: new Date(Date.now() + REFRESH_TTL * 1000).toISOString(),
    createdAt: now(),
    revokedAt: null
  };
  if (replacedTokenHash) {
    refreshRecord.rotatedFromHash = replacedTokenHash;
    refreshRecord.rotationGraceUntil = new Date(Date.now() + 12_000).toISOString();
    refreshRecord.rotatedRefreshTokenCipher = encryptRefreshToken(refreshToken);
  }
  db.refreshTokens.push(refreshRecord);
  return { accessToken: issueAccessToken(user, sessionId), refreshToken };
}

function refreshCookie(token = '', maxAge = REFRESH_TTL) {
  const encoded = encodeURIComponent(token);
  const secure = String(ENV.NODE_ENV || process.env.NODE_ENV || '').toLowerCase() === 'production' ? '; Secure' : '';
  return `refreshToken=${encoded}; HttpOnly; SameSite=Strict; Path=/api/auth; Max-Age=${maxAge}${secure}`;
}

function parseCookies(req) {
  return Object.fromEntries(String(req.headers.cookie || '').split(';').map((part) => {
    const [key, ...rest] = part.trim().split('=');
    const rawValue = rest.join('=') || '';
    let value = rawValue;
    try { value = decodeURIComponent(rawValue); } catch (_) { /* Ignore malformed escapes without crashing auth routes. */ }
    return [key, value];
  }).filter(([key]) => key));
}

function send(res, status, data, headers = {}) {
  if (res.writableEnded) return;
  const body = JSON.stringify(data == null ? {} : data);
  const securityHeaders = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'"
    ].join('; '),
    ...(String(ENV.NODE_ENV || '').toLowerCase() === 'production' ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  };
  res.writeHead(status, { ...securityHeaders, ...headers });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 8_000_000) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      if (!tooLarge) chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        const error = new Error('Request body is too large.');
        error.statusCode = 413;
        return reject(error);
      }
      if (size === 0) return resolve({});
      try {
        const body = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(body));
      } catch (_) {
        const error = new Error('Invalid JSON body.');
        error.statusCode = 400;
        reject(error);
      }
    });
    req.on('error', reject);
    req.on('aborted', () => {
      const error = new Error('The request was interrupted before it could be read.');
      error.statusCode = 400;
      reject(error);
    });
  });
}

function getBearer(req) {
  const auth = req.headers.authorization || '';
  return auth.startsWith('Bearer ') ? auth.slice(7) : '';
}

function readDb() {
  try {
    return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  } catch (cause) {
    const error = new Error('Application data store could not be read.');
    error.statusCode = 500;
    error.cause = cause;
    throw error;
  }
}

function atomicWriteJson(filePath, value) {
  const directory = path.dirname(filePath);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const temporaryPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(temporaryPath, JSON.stringify(value, null, 2), { mode: 0o600, flag: 'wx' });
    fs.renameSync(temporaryPath, filePath);
  } catch (error) {
    try { fs.rmSync(temporaryPath, { force: true }); } catch (_) { /* best effort */ }
    throw error;
  }
}

function writeDb(db) {
  atomicWriteJson(DB_PATH, db);
}

function normalizeSettings(settings = {}) {
  const source = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
  const templateColors = { ...DEFAULT_SETTINGS.templateColors };
  const incomingColors = source.templateColors && typeof source.templateColors === 'object' && !Array.isArray(source.templateColors)
    ? source.templateColors : {};
  Object.entries(incomingColors).forEach(([key, colors]) => {
    if (!SUPPORTED_TEMPLATES.has(key) || !colors || typeof colors !== 'object' || Array.isArray(colors)) return;
    templateColors[key] = {
      primary: sanitizeHexColor(colors.primary, templateColors[key]?.primary || '#2563eb'),
      secondary: sanitizeHexColor(colors.secondary, templateColors[key]?.secondary || '#dbeafe'),
      dark: sanitizeHexColor(colors.dark, templateColors[key]?.dark || '#111827')
    };
  });
  const incomingPlatform = source.platform && typeof source.platform === 'object' && !Array.isArray(source.platform) ? source.platform : {};
  const incomingDesigns = source.designs && typeof source.designs === 'object' && !Array.isArray(source.designs) ? source.designs : {};
  return {
    templateColors,
    platform: {
      defaultLayoutMode: incomingPlatform.defaultLayoutMode === 'freeform' ? 'freeform' : 'template',
      allowGuestSession: incomingPlatform.allowGuestSession !== false
    },
    designs: {
      hiddenGeneratedDesignIds: [...new Set(Array.isArray(incomingDesigns.hiddenGeneratedDesignIds) ? incomingDesigns.hiddenGeneratedDesignIds : [])]
        .slice(0, 500)
        .map((value) => String(value || '').trim().slice(0, 160))
        .filter(Boolean)
    },
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt.slice(0, 40) : ''
  };
}

function readCvLibrary() {
  return JSON.parse(fs.readFileSync(CV_LIBRARY_PATH, 'utf8'));
}

function validateCvExample(input, index = 0) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    const error = new Error(`CV example ${index + 1} must be an object.`);
    error.statusCode = 400;
    throw error;
  }
  const cv = sanitizeCv(input);
  if (!cv.basics || typeof cv.basics !== 'object' || Array.isArray(cv.basics)) {
    const error = new Error(`CV example ${index + 1} must contain a basics object.`);
    error.statusCode = 400;
    throw error;
  }
  cv.id = String(cv.id || '').trim();
  cv.title = String(cv.title || '').trim();
  cv.basics.name = String(cv.basics.name || '').trim();
  const privatePersonalCv = readPersonalCv();
  if (cv.id === privatePersonalCv.id || normalizeEmail(cv.basics.email) === normalizeEmail(privatePersonalCv.basics.email)) {
    const error = new Error('The private personal CV cannot be published as a public example.');
    error.statusCode = 400;
    throw error;
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}$/.test(cv.id) || !cv.title || cv.title.length > 180 || !cv.basics.name || cv.basics.name.length > 120) {
    const error = new Error(`CV example ${index + 1} needs a valid id, title, and candidate name.`);
    error.statusCode = 400;
    throw error;
  }
  cv.template = SUPPORTED_TEMPLATES.has(cv.template) ? cv.template : 'aurora';
  cv.layoutMode = cv.layoutMode === 'freeform' ? 'freeform' : 'template';
  if (cv.generatedDesignId !== undefined) cv.generatedDesignId = String(cv.generatedDesignId || '').slice(0, 160);
  for (const key of ['skills', 'experience', 'projects', 'education', 'certifications', 'languages', 'interests', 'volunteering', 'links']) {
    if (cv[key] === undefined) cv[key] = [];
    if (!Array.isArray(cv[key]) || cv[key].length > 100) {
      const error = new Error(`CV example ${index + 1} has an invalid ${key} section.`);
      error.statusCode = 400;
      throw error;
    }
    const stringsOnly = ['links', 'interests', 'volunteering'].includes(key);
    if (cv[key].some((item) => stringsOnly
      ? typeof item !== 'string'
      : (!item || typeof item !== 'object' || Array.isArray(item)))) {
      const error = new Error(`CV example ${index + 1} contains an invalid item in ${key}.`);
      error.statusCode = 400;
      throw error;
    }
  }
  for (const [skillIndex, group] of cv.skills.entries()) {
    if (group.items === undefined) group.items = [];
    if (!Array.isArray(group.items) || group.items.length > 100 || group.items.some((item) => typeof item !== 'string')) {
      const error = new Error(`CV example ${index + 1} has an invalid skills group at position ${skillIndex + 1}.`);
      error.statusCode = 400;
      throw error;
    }
  }
  const serialized = JSON.stringify(cv);
  if (serialized.length > 1_000_000) {
    const error = new Error(`CV example ${index + 1} is too large.`);
    error.statusCode = 413;
    throw error;
  }
  return cv;
}

function writeCvLibrary(library) {
  if (!library || !Array.isArray(library.cvs) || library.cvs.length === 0) { const error = new Error('CV library must contain at least one CV example.'); error.statusCode = 400; throw error; }
  if (library.cvs.length > 100) { const error = new Error('The CV library cannot contain more than 100 examples.'); error.statusCode = 400; throw error; }
  const seenIds = new Set();
  const cvs = library.cvs.map((cv, index) => {
    const normalized = validateCvExample(cv, index);
    if (seenIds.has(normalized.id)) { const error = new Error(`Duplicate CV example id: ${normalized.id}`); error.statusCode = 400; throw error; }
    seenIds.add(normalized.id);
    return normalized;
  });
  const sanitized = { ...library, cvs, defaultCvId: cvs.some((cv) => cv.id === library.defaultCvId) ? library.defaultCvId : (cvs[0]?.id || ''), updatedAt: now() };
  atomicWriteJson(CV_LIBRARY_PATH, sanitized);
  return sanitized;
}

function publicCvLibrary() {
  const library = readCvLibrary();
  return { ...library, cvs: (Array.isArray(library.cvs) ? library.cvs : []).map((cv) => sanitizeCv(cv)).filter(Boolean) };
}

function saveCvExampleToLibrary(cv) {
  const incoming = cv && typeof cv === 'object' && !Array.isArray(cv) ? cv : null;
  if (!incoming) { const error = new Error('CV example is required.'); error.statusCode = 400; throw error; }
  const library = publicCvLibrary();
  library.cvs = Array.isArray(library.cvs) ? library.cvs : [];
  const cvId = String(incoming.id || '').trim();
  const safeIncoming = validateCvExample({ ...incoming, id: cvId }, library.cvs.length);
  const nextCv = {
    ...safeIncoming,
    id: cvId,
    updatedAt: now(),
    source: incoming.source || 'admin-studio'
  };
  const index = library.cvs.findIndex((item) => item.id === cvId);
  if (index >= 0) library.cvs[index] = nextCv;
  else library.cvs.unshift(nextCv);
  if (!library.defaultCvId) library.defaultCvId = nextCv.id;
  library.version = Number(library.version || 0) + 1;
  library.updatedAt = now();
  writeCvLibrary(library);
  return { library, cv: nextCv };
}

function deleteCvExampleFromLibrary(cvId) {
  const library = publicCvLibrary();
  library.cvs = Array.isArray(library.cvs) ? library.cvs : [];
  const before = library.cvs.length;
  library.cvs = library.cvs.filter((item) => item.id !== cvId);
  if (library.cvs.length === before) {
    const error = new Error('CV example not found.');
    error.statusCode = 404;
    throw error;
  }
  library.defaultCvId = library.cvs.find((item) => item.id === library.defaultCvId)?.id || library.cvs[0]?.id || '';
  library.version = Number(library.version || 0) + 1;
  library.updatedAt = now();
  writeCvLibrary(library);
  return library;
}

function requireUser(req, db) {
  let payload;
  try { payload = verifyJwt(getBearer(req)); } catch (_) { const error = new Error('Authentication required.'); error.statusCode = 401; throw error; }
  const user = db.users.find((item) => item.id === payload.userId);
  const timestamp = Date.now();
  const hasActiveSession = Boolean(payload.sid) && Array.isArray(db.refreshTokens) && db.refreshTokens.some((token) =>
    token.userId === payload.userId && token.sessionId === payload.sid && !token.revokedAt && Date.parse(token.expiresAt || '') > timestamp
  );
  if (!user || Number(payload.ver || 0) !== Number(user.tokenVersion || 0) || !hasActiveSession) { const error = new Error('Authentication required.'); error.statusCode = 401; throw error; }
  return user;
}

function requireAdmin(req, db) {
  const user = requireUser(req, db);
  if (user.role !== 'ADMIN') { const error = new Error('Admin access required.'); error.statusCode = 403; throw error; }
  return user;
}

function projectForResponse(project) {
  const { userId, ...publicProject } = project;
  return publicProject;
}

function validatePassword(password) {
  const value = String(password || '');
  if (value.length < 12) {
    const error = new Error('Password must contain at least 12 characters.');
    error.statusCode = 400;
    throw error;
  }
  if (value.length > 200) {
    const error = new Error('Password must contain no more than 200 characters.');
    error.statusCode = 400;
    throw error;
  }
}

function ensureDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const production = String(ENV.NODE_ENV || process.env.NODE_ENV || '').toLowerCase() === 'production';
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('PORT must be an integer between 1 and 65535.');
  if (!Number.isInteger(ACCESS_TTL) || ACCESS_TTL < 300 || ACCESS_TTL > 3600) throw new Error('ACCESS_TOKEN_TTL_SECONDS must be between 300 and 3600.');
  if (!Number.isInteger(REFRESH_TTL) || REFRESH_TTL < 3600 || REFRESH_TTL > 2592000) throw new Error('REFRESH_TOKEN_TTL_SECONDS must be between 3600 and 2592000.');
  if (production && !hasRobustHtmlSanitizer()) {
    throw new Error('Production startup blocked: install the required sanitize-html dependency before serving user-provided CV markup.');
  }
  if (production && (!ENV.JWT_SECRET || String(ENV.JWT_SECRET).length < 32)) {
    throw new Error('Production startup blocked: set a stable JWT_SECRET of at least 32 characters.');
  }
  if (!fs.existsSync(DB_PATH)) {
    atomicWriteJson(DB_PATH, { users: [], refreshTokens: [], passwordResets: [], projects: [], settings: DEFAULT_SETTINGS });
  }
  const db = readDb();
  db.settings = normalizeSettings(db.settings);
  const email = normalizeEmail(ENV.ADMIN_EMAIL);
  if (email && !ENV.ADMIN_PASSWORD) {
    throw new Error('ADMIN_EMAIL is set but ADMIN_PASSWORD is missing. Refusing to create an insecure default admin account.');
  }
  if (email && String(ENV.ADMIN_PASSWORD).length < 12) {
    throw new Error('ADMIN_PASSWORD must contain at least 12 characters.');
  }
  if (email && !db.users.some((user) => normalizeEmail(user.email) === email)) {
    db.users.push({
      id: id('usr'),
      name: ENV.ADMIN_NAME || 'Admin',
      email,
      role: 'ADMIN',
      passwordHash: hashPassword(ENV.ADMIN_PASSWORD),
      createdAt: now(),
      updatedAt: now()
    });
    console.log(`[seed] Admin account created for ${email}`);
  }
  writeDb(db);
}

module.exports = {
  ROOT,
  SUPPORTED_TEMPLATES,
  DATA_DIR,
  DB_PATH,
  CV_LIBRARY_PATH,
  ENV,
  PORT,
  ACCESS_TTL,
  REFRESH_TTL,
  JWT_SECRET,
  DEFAULT_SETTINGS,
  ensureDb,
  readDb,
  writeDb,
  readCvLibrary,
  writeCvLibrary,
  publicCvLibrary,
  saveCvExampleToLibrary,
  deleteCvExampleFromLibrary,
  normalizeSettings,
  now,
  id,
  normalizeEmail,
  hashPassword,
  verifyPassword,
  DUMMY_PASSWORD_HASH,
  sha256,
  b64url,
  signJwt,
  verifyJwt,
  publicUser,
  issueTokens,
  issueAccessToken,
  encryptRefreshToken,
  decryptRefreshToken,
  refreshCookie,
  parseCookies,
  send,
  readBody,
  getBearer,
  requireUser,
  requireAdmin,
  projectForResponse,
  validatePassword,
  validateCvExample
};
