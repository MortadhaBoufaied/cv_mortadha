'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { sanitizeHtmlFragment, sanitizeProject, sanitizeCv } = require('../../app/src/server/utils/sanitize');
const { hashPassword, verifyPassword, signJwt, verifyJwt, DUMMY_PASSWORD_HASH, issueTokens, validateCvExample } = require('../../app/src/server/models/database');
const { createRateLimiter } = require('../../app/src/server/utils/rate-limiter');
const { enqueueMutation, queueState } = require('../../app/src/server/utils/mutation-queue');

 test('server HTML sanitizer removes scripts, handlers, unsafe protocols and CSS URL payloads', () => {
  const result = sanitizeHtmlFragment('<section><h2>Safe</h2><script>alert(1)</script><img src=x onerror="alert(2)"><a href="javascript:alert(3)" onclick="alert(4)">open</a><p style="position:fixed;background-image:url(https://evil.test/x)">text</p></section>');
  assert.match(result, /<h2>Safe<\/h2>/);
  assert.doesNotMatch(result, /<script|onerror|onclick|javascript:|position:fixed|url\(/i);
  assert.match(result, /<p>text<\/p>/);
});

test('project sanitizer sanitizes embedded CV HTML and rejects unsafe links', () => {
  const safe = sanitizeProject({
    cvId: 'demo',
    cvData: {
      id: 'demo',
      basics: { github: 'javascript:alert(1)', email: 'demo@example.com' },
      layout: { items: { profile: { html: '<p onclick="x()">Profile<script>x()</script></p>' } } }
    }
  });
  assert.equal(safe.cvData.basics.github, '');
  assert.doesNotMatch(safe.cvData.layout.items.profile.html, /script|onclick/i);
  assert.match(safe.cvData.layout.items.profile.html, /Profile/);
});

test('password hashes use a versioned iteration count and verify legacy hashes', () => {
  const hash = hashPassword('A much stronger password! 2026');
  assert.match(hash, /^pbkdf2:310000:/);
  assert.equal(verifyPassword('A much stronger password! 2026', hash), true);
  assert.equal(verifyPassword('incorrect', hash), false);
  const salt = crypto.randomBytes(16).toString('hex');
  const legacy = crypto.pbkdf2Sync('old-password', salt, 210000, 32, 'sha256').toString('hex');
  assert.equal(verifyPassword('old-password', `pbkdf2:${salt}:${legacy}`), true);
});

test('JWT verifier rejects modified and malformed tokens', () => {
  const token = signJwt({ sub: 'test@example.com', userId: 'u1', ver: 0 });
  assert.equal(verifyJwt(token).userId, 'u1');
  assert.throws(() => verifyJwt(`${token.slice(0, -1)}x`));
  assert.throws(() => verifyJwt('not.a.jwt.token'));
});

test('rate limiter returns a bounded retry window', () => {
  const limit = createRateLimiter({ windowMs: 60_000, max: 2 });
  assert.equal(limit('ip').allowed, true);
  assert.equal(limit('ip').allowed, true);
  const blocked = limit('ip');
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0 && blocked.retryAfterSeconds <= 60);
});


test('login dummy hash matches the current PBKDF2 work factor', () => {
  assert.match(DUMMY_PASSWORD_HASH, /^pbkdf2:310000:/);
  assert.equal(verifyPassword('not-the-random-secret', DUMMY_PASSWORD_HASH), false);
});

test('refresh token collection prunes expired and old revoked entries', () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const old = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();
  const recent = new Date(Date.now() - 60_000).toISOString();
  const db = { refreshTokens: [
    { id: 'active', tokenHash: 'a', expiresAt: future, revokedAt: null },
    { id: 'expired', tokenHash: 'b', expiresAt: old, revokedAt: null },
    { id: 'old-revoked', tokenHash: 'c', expiresAt: future, revokedAt: old },
    { id: 'recent-revoked', tokenHash: 'd', expiresAt: future, revokedAt: recent }
  ] };
  issueTokens({ id: 'user-1', email: 'test@example.com', role: 'USER', tokenVersion: 0 }, db);
  const ids = db.refreshTokens.map((item) => item.id);
  assert.ok(ids.includes('active'));
  assert.ok(ids.includes('recent-revoked'));
  assert.ok(!ids.includes('expired'));
  assert.ok(!ids.includes('old-revoked'));
  assert.equal(db.refreshTokens.length, 3);
});

test('CV library validator normalizes optional sections and rejects malformed examples', () => {
  const cv = validateCvExample({ id: 'test-cv', title: 'Test CV', basics: { name: 'Example Person' }, skills: [{ category: 'Tools', items: ['Node.js'] }], links: ['https://example.com'] });
  assert.deepEqual(cv.experience, []);
  assert.deepEqual(cv.projects, []);
  assert.equal(cv.links[0], 'https://example.com/');
  assert.throws(() => validateCvExample({ id: 'bad', title: 'Bad CV', basics: { name: '' }, skills: 'not-an-array' }), /valid id, title, and candidate name|invalid skills/i);
});


test('CV sanitizer caps page count, layout item count and template identifiers', () => {
  const items = Object.fromEntries(Array.from({ length: 150 }, (_, index) => [`block-${index}`, { x: 99999, y: -99999, width: 9999, height: 9999, page: 9000, html: '<p>Text</p><script>bad()</script>' }]));
  items['block-0'].groupId = 'group-a';
  items['block-1'].groupId = 'invalid group';
  const cv = sanitizeCv({
    id: 'large-layout',
    template: '../unexpected-template',
    basics: { name: 'Example Candidate' },
    layout: { pageCount: 100000, items }
  });
  assert.equal(cv.template, 'aurora');
  assert.equal(cv.layout.pageCount, 50);
  assert.equal(Object.keys(cv.layout.items).length, 100);
  assert.ok(Object.values(cv.layout.items).every((item) => item.page <= 50 && item.width <= 420 && item.height <= 594));
  assert.ok(Object.values(cv.layout.items).every((item) => !/script/i.test(item.html)));
  assert.equal(cv.layout.items['block-0'].groupId, 'group-a');
  assert.equal(cv.layout.items['block-1'].groupId, '');
});


test('refresh-token rotation grace is encrypted and access tokens include session identity', () => {
  const db = { refreshTokens: [] };
  const user = { id: 'user-session', email: 'session@example.test', role: 'USER', tokenVersion: 0 };
  const first = issueTokens(user, db);
  const firstPayload = verifyJwt(first.accessToken);
  assert.ok(firstPayload.sid);
  assert.equal(db.refreshTokens[0].sessionId, firstPayload.sid);
  const { decryptRefreshToken } = require('../../app/src/server/models/database');
  const second = issueTokens(user, db, first.refreshToken, firstPayload.sid);
  const secondRecord = db.refreshTokens.find((entry) => entry.tokenHash === require('crypto').createHash('sha256').update(second.refreshToken).digest('hex'));
  assert.ok(secondRecord.rotationGraceUntil);
  assert.equal(decryptRefreshToken(secondRecord.rotatedRefreshTokenCipher), second.refreshToken);
  assert.equal(verifyJwt(second.accessToken).sid, firstPayload.sid);
});

test('mutation queue bounds pending work and continues after task failure', async () => {
  let release;
  const blocked = enqueueMutation(() => new Promise((resolve) => { release = resolve; }), 8_000_000);
  const state = queueState();
  assert.equal(state.pending, 1);
  assert.equal(state.pendingBytes, 8_000_000);
  const queued = enqueueMutation(() => Promise.resolve('queued'), 8_000_000);
  await assert.rejects(enqueueMutation(() => Promise.resolve(), 1), (error) => error.statusCode === 503);
  release();
  await blocked;
  assert.equal(await queued, 'queued');
  await assert.rejects(enqueueMutation(() => { throw new Error('expected failure'); }), /expected failure/);
  const following = await enqueueMutation(() => 'queue recovered');
  assert.equal(following, 'queue recovered');
  assert.equal(queueState().pending, 0);
});


test('account project quotas reject a 101st project and oversized aggregate storage', () => {
  const service = require('../../app/src/server/services/resume.service');
  const user = { id: 'quota-user', email: 'quota@example.test', role: 'USER' };
  const projects = Array.from({ length: 100 }, (_, index) => ({
    id: `existing-${index}`, userId: user.id, cvId: `cv-${index}`, projectName: `Draft ${index}`, cvData: { basics: { name: 'Example' } }
  }));
  const countDb = { users: [], refreshTokens: [], passwordResets: [], projects: projects.slice() };
  const countResult = service.saveProject(countDb, user, { project: { id: 'new-one', cvId: 'new-one', projectName: 'One more' } });
  assert.equal(countResult.status, 409);
  assert.equal(countDb.projects.length, 100);

  const sizeDb = { users: [], refreshTokens: [], passwordResets: [], projects: [{
    id: 'large-existing', userId: user.id, cvId: 'large', projectName: 'Large draft', data: 'x'.repeat(20_000_000)
  }] };
  const sizeResult = service.saveProject(sizeDb, user, { project: { id: 'new-small', cvId: 'small', projectName: 'Small draft' } });
  assert.equal(sizeResult.status, 413);
  assert.equal(sizeDb.projects.length, 1);
});

test("project save never reuses another account's project identifier", () => {
  const service = require('../../app/src/server/services/resume.service');
  const user = { id: 'user-b', role: 'USER' };
  const db = { projects: [{ id: 'same-id', userId: 'user-a', cvId: 'first', projectName: 'First' }] };
  const result = service.saveProject(db, user, { project: { id: 'same-id', cvId: 'second', projectName: 'Second' } });
  assert.equal(result.status, 201);
  assert.equal(db.projects.length, 2);
  assert.notEqual(result.body.project.id, 'same-id');
  assert.equal(db.projects.find((item) => item.userId === 'user-a').projectName, 'First');
});



test('sanitizer rejects SVG data URIs in embedded image elements', () => {
  const result = sanitizeHtmlFragment('<p>Example <img src="data:image/svg+xml;base64,PHN2Zy8+" alt="unsafe"></p>');
  assert.doesNotMatch(result, /data:image\/svg\+xml/i);
  assert.match(result, /Example/);
});

test('frontend CV normalization validates CSS colors, links, and malformed section collections', () => {
  const fs = require('fs');
  const vm = require('vm');
  const source = fs.readFileSync(require('path').resolve(__dirname, '../../app/public/js/services/cv_utils.js'), 'utf8');
  const sandbox = {
    window: {},
    location: { href: 'https://cvbuildr.example/editor.html' },
    URL,
    TextDecoder,
    console,
    Map,
    Set,
    Date
  };
  vm.createContext(sandbox);
  vm.runInContext(`${source}\nglobalThis.__normalizeCV = normalizeCV; globalThis.__sanitizeCvColor = sanitizeCvColor; globalThis.__sanitizeCvUrl = sanitizeCvUrl;`, sandbox);
  const normalized = sandbox.__normalizeCV({
    id: 'frontend-validation',
    title: 'Imported candidate',
    basics: 'not-an-object',
    designColors: {
      primary: '#abc',
      secondary: 'red; background-image:url(https://attacker.invalid/x)',
      dark: 'url(javascript:alert(1))'
    },
    links: ['javascript:alert(1)', 'https://portfolio.example', '//tracker.example/pixel'],
    skills: [{ category: 'Skills', items: 'not-an-array' }],
    experience: [{ role: 'Developer', bullets: 'not-an-array' }, 'bad-record'],
    projects: [{ title: 'Project', stack: 'not-an-array', link: 'javascript:alert(1)' }],
    languages: ['French'],
    layout: { items: { profile: { page: 1, html: '<p>Safe</p><script>bad()</script>' } } }
  });
  assert.deepEqual({ ...normalized.basics }, { image: '', github: '', linkedin: '', portfolio: '' });
  assert.deepEqual({ ...normalized.designColors }, { primary: '#abc' });
  assert.deepEqual(Array.from(normalized.links), ['https://portfolio.example']);
  assert.deepEqual(Array.from(normalized.skills[0].items), []);
  assert.deepEqual(Array.from(normalized.experience[0].bullets), []);
  assert.deepEqual(Array.from(normalized.projects[0].stack), []);
  assert.equal(normalized.projects[0].link, '');
  assert.deepEqual(Array.from(normalized.languages), []);
  assert.equal(sandbox.__sanitizeCvColor('red;position:fixed'), '');
  assert.equal(sandbox.__sanitizeCvUrl('javascript:alert(1)'), '');
});

test('freeform CV normalization preserves item hierarchy and repairs copied legacy identities', () => {
  const fs = require('fs');
  const vm = require('vm');
  const source = fs.readFileSync(require('path').resolve(__dirname, '../../app/public/js/services/cv_utils.js'), 'utf8');
  const sandbox = {
    window: {},
    location: { href: 'https://cvbuildr.example/editor.html' },
    URL,
    TextDecoder,
    console,
    Map,
    Set,
    Date
  };
  vm.createContext(sandbox);
  vm.runInContext(`${source}\nglobalThis.__normalizeCV = normalizeCV;`, sandbox);

  const normalized = sandbox.__normalizeCV({
    id: 'hierarchy-validation',
    basics: { name: 'Candidate' },
    layoutMode: 'freeform',
    layout: {
      items: {
        experience: {
          itemId: 'shared-item',
          catalogVersion: 2,
          catalogTypeId: 'experience',
          catalogDesignId: 'timeline',
          structured: true,
          title: 'Experience',
          fields: [
            { id: 'shared-field', subtitle: 'Senior Developer×', content: 'Built reliable services×' },
            { id: 'shared-field', subtitle: 'Developer', text: 'Maintained web apps' }
          ]
        },
        'experience-copy': {
          itemId: 'shared-item',
          catalogVersion: 2,
          catalogTypeId: 'experience',
          catalogDesignId: 'timeline',
          structured: true,
          title: 'Experience',
          fields: [{ id: 'shared-field', subtitle: 'Intern', content: 'Shipped features' }]
        }
      }
    },
    links: ['https://portfolio.example/profile%C3%97']
  });

  const items = normalized.layout.items;
  assert.notEqual(items.experience.itemId, items['experience-copy'].itemId);
  assert.equal(items.experience.catalogTypeId, 'experience');
  assert.equal(items.experience.catalogDesignId, 'timeline');
  assert.deepEqual(Array.from(items.experience.fields, (field) => [field.subtitle, field.content]), [
    ['Senior Developer', 'Built reliable services'],
    ['Developer', 'Maintained web apps']
  ]);
  assert.equal(new Set(Object.values(items).flatMap((item) => item.fields.map((field) => field.id))).size, 3);
  assert.deepEqual(Array.from(normalized.links), ['https://portfolio.example/profile']);
});

test('new logins keep the account session count bounded by revoking the oldest session', () => {
  const db = { refreshTokens: [] };
  const user = { id: 'limited-sessions', email: 'sessions@example.test', role: 'USER', tokenVersion: 0 };
  const issued = [];
  for (let index = 0; index < 11; index += 1) issued.push(issueTokens(user, db));
  const active = db.refreshTokens.filter((token) => token.userId === user.id && !token.revokedAt && Date.parse(token.expiresAt) > Date.now());
  const activeSessions = new Set(active.map((token) => token.sessionId));
  assert.equal(activeSessions.size, 10);
  const firstHash = crypto.createHash('sha256').update(issued[0].refreshToken).digest('hex');
  assert.ok(db.refreshTokens.find((token) => token.tokenHash === firstHash).revokedAt, 'The oldest session should be revoked when a new device signs in.');
});


test('sanitizeUrl rejects URLs containing embedded basic-auth credentials', () => {
  const safe = sanitizeProject({
    cvId: 'demo',
    cvData: {
      id: 'demo',
      basics: { github: 'https://user:secret@example.test/profile', portfolio: 'https://example.test/portfolio' },
      layout: { items: { profile: { html: '<p><a href="https://user:secret@example.test/">credential URL</a><a href="https://example.test/safe">safe URL</a></p>' } } }
    }
  });
  assert.equal(safe.cvData.basics.github, '');
  assert.equal(safe.cvData.basics.portfolio, 'https://example.test/portfolio');
  assert.doesNotMatch(safe.cvData.layout.items.profile.html, /user:secret@/i);
  assert.match(safe.cvData.layout.items.profile.html, /https:\/\/example.test\/safe/);
});
