'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { ensureDb, PORT, send, ENV, readBody } = require('../app/src/server/models/database');
const { handleApi } = require('../app/src/server/controllers/api.controller');
const { createRateLimiter } = require('../app/src/server/utils/rate-limiter');
const { enqueueMutation } = require('../app/src/server/utils/mutation-queue');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC_ROOT = path.join(ROOT, 'app', 'public');
const DATA_ROOT = path.join(ROOT, 'config', 'data');
const HOST = ENV.HOST || '127.0.0.1';
const DATA_FILES = new Set(['cv_library.json', 'site.webmanifest']);

const authLimits = {
  '/api/auth/login': createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10 }),
  '/api/auth/register': createRateLimiter({ windowMs: 60 * 60 * 1000, max: 5 }),
  '/api/auth/forgot-password': createRateLimiter({ windowMs: 15 * 60 * 1000, max: 4 }),
  '/api/auth/verify-reset-code': createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10 }),
  '/api/auth/reset-password': createRateLimiter({ windowMs: 15 * 60 * 1000, max: 5 }),
  '/api/auth/refresh': createRateLimiter({ windowMs: 15 * 60 * 1000, max: 60 })
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  ...(String(ENV.NODE_ENV || '').toLowerCase() === 'production' ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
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
  ].join('; ')
};

function isInside(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function resolvePublicFile(root, pathname) {
  const candidate = path.resolve(root, `.${pathname}`);
  return isInside(root, candidate) ? candidate : null;
}

function serveStatic(req, res, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname || '/');
  } catch (_) {
    res.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad request');
    return;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) {
    res.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad request');
    return;
  }

  const requested = decoded === '/' ? '/index.html' : decoded;
  let filePath = resolvePublicFile(PUBLIC_ROOT, requested);
  let root = PUBLIC_ROOT;
  if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    const dataName = requested.replace(/^\/+/, '');
    if (!DATA_FILES.has(dataName)) {
      res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('Not found');
      return;
    }
    filePath = path.join(DATA_ROOT, dataName);
    root = DATA_ROOT;
  }

  if (!isInside(root, filePath) || path.basename(filePath).startsWith('.')) {
    res.writeHead(403, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  try {
    const canonicalRoot = fs.realpathSync(root);
    const canonicalFile = fs.realpathSync(filePath);
    if (!isInside(canonicalRoot, canonicalFile)) {
      res.writeHead(403, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    filePath = canonicalFile;
  } catch (_) {
    res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('Not found');
    return;
  }

  fs.stat(filePath, (error, stats) => {
    if (error || !stats.isFile()) {
      res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const type = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.mjs': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.svg': 'image/svg+xml',
      '.ico': 'image/x-icon',
      '.woff': 'font/woff',
      '.woff2': 'font/woff2',
      '.ttf': 'font/ttf',
      '.webmanifest': 'application/manifest+json'
    }[ext] || 'application/octet-stream';
    const cache = ['.html', '.json', '.webmanifest'].includes(ext) ? 'no-store' : 'public, max-age=900';
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': type, 'Content-Length': stats.size, 'Cache-Control': cache });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(filePath).on('error', () => {
      if (!res.headersSent) res.writeHead(500, SECURITY_HEADERS);
      res.end();
    }).pipe(res);
  });
}

function handleRequest(req, res) {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch (_) {
    res.writeHead(400, SECURITY_HEADERS);
    res.end('Bad request');
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    // Refresh and logout authenticate with an HttpOnly cookie. Reject requests
    // initiated by another origin to add CSRF protection beyond SameSite=Strict.
    if (req.method === 'POST' && ['/api/auth/refresh', '/api/auth/logout'].includes(url.pathname)) {
      const origin = req.headers.origin;
      const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
      let crossOrigin = fetchSite === 'cross-site';
      if (origin) {
        try { crossOrigin = crossOrigin || new URL(origin).host !== String(req.headers.host || '').toLowerCase(); }
        catch (_) { crossOrigin = true; }
      }
      if (crossOrigin) {
        req.resume();
        return send(res, 403, { error: 'Cross-origin authentication requests are not allowed.' });
      }
    }
    const limiter = authLimits[url.pathname];
    if (limiter) {
      const ip = req.socket.remoteAddress || 'unknown';
      const result = limiter(`${url.pathname}:${ip}`);
      if (!result.allowed) {
        res.setHeader('Retry-After', String(result.retryAfterSeconds));
        return send(res, 429, { error: 'Too many attempts. Please try again later.' });
      }
    }
    const run = (body) => handleApi(req, res, url.pathname, body).catch((error) => {
      console.error('[server] unhandled API error:', error.message);
      if (!res.writableEnded && !res.destroyed) send(res, 500, { error: 'Internal server error.' });
    });
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      // Consume and validate the request stream before entering the write queue.
      // A slow client must not hold the database mutation lock while uploading.
      readBody(req).then((body) => enqueueMutation(() => run(body), Buffer.byteLength(JSON.stringify(body || {})))).catch((error) => {
        if (!res.writableEnded && !res.destroyed) send(res, Number(error.statusCode) || 400, { error: error.message || 'Invalid request.' });
      });
    } else {
      run(undefined);
    }
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { ...SECURITY_HEADERS, Allow: 'GET, HEAD' });
    res.end();
    return;
  }
  serveStatic(req, res, url.pathname);
}

ensureDb();
const server = http.createServer(handleRequest);
server.headersTimeout = 15000;
server.requestTimeout = 30000;
server.keepAliveTimeout = 5000;
server.maxRequestsPerSocket = 100;
server.listen(PORT, HOST, () => {
  console.log(`CVBuildr server running at http://${HOST}:${PORT}`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
