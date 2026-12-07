# CVBuildr Pro 2.6.1

CVBuildr is a browser-based CV/resume builder with a structured editor, an A4 canvas, generated templates, personal drafts, authentication, an administration area, and a practical CV review workflow. This release introduces five distinct reference-inspired experiences while preserving the existing blue / violet / cyan brand theme.

The project is reconstructed from the supplied source-code export. The Windows executable and binary assets not represented in that text export could not be recovered; the Studio undo/redo icons were recreated as SVG files.

## What's new in 2.6.1

- **Desktop Studio:** a four-area workspace with dark tool rail, content controls, central A4 canvas, and a right-side properties inspector. Position, size, alignment, typography and style controls are kept in the inspector rather than over the document.
- **Mobile Studio:** Edit opens the A4 CV itself for inline text editing; Preview is read-only. Pages/Layers and Style open separate drawers, the site navigation collapses behind an accessible menu, with a compact bottom action dock and automatic A4 fit-to-width scaling. Contextual text controls are positioned above the virtual keyboard.
- **Template Gallery:** one searchable catalogue of 50 distinct generated designs, larger visual previews, a full preview dialog and side-by-side comparison. The duplicate favorites shelf has been removed so the same set of templates is not presented twice.
- **CV Review:** a transparent 23-check writing/completeness checklist and an exact normalized skill-phrase comparison against a pasted job description. It does not claim to provide a certified ATS score or semantic AI assessment.
- **Admin dashboard:** management sidebar, KPI cards, searchable user/project sections, and a visual CV-example manager with an advanced JSON editor retained for administrators.
- **Review calculation correction:** every checklist row is now classified as pass, needs attention or could improve; the counters are checked against the total.
- **Mobile/desktop visual corrections:** repaired inherited CSS that forced mobile previews to 480px at 100% zoom; hidden global quick actions where they covered Review/Admin/Gallery content; moved visual QA captures to untouched initial page states.

## Requirements

- Node.js 20 or newer
- Runtime dependencies: Nodemailer 10.6.1 and sanitize-html 2.18.2 (install from `package.json`; generate/commit a lockfile in a network-enabled environment).
- npm
- SMTP configuration for password recovery
- Python Playwright and Chromium only if you want to run the optional browser visual smoke test

## Install and run

```bash
npm install
cp config/.env.example config/.env
```

Edit `config/.env`, set a unique `JWT_SECRET` (at least 32 random characters), and configure the initial admin if required. Configure SMTP to enable password recovery. Then run:

```bash
npm start
```

Open `http://127.0.0.1:8765`. Do not open HTML files using `file://`: the CV library, authentication, personal projects and admin features require the Node server.

> **Dependency-lock note:** this reconstructed archive does not include `package-lock.json`. The build environment could not reach the npm registry, so it would be misleading to create or report a lockfile that was not generated from the declared packages. Run `npm install` in a network-enabled development environment, review the generated lockfile, commit it, and then use `npm ci` for repeatable CI/deployment installs.

## Environment configuration

The active server reads `config/.env`; process environment variables override file values. `.env.example` and `config/.env.example` contain placeholders only. Never put real credentials in either template or commit `config/.env`.

| Variable | Purpose |
|---|---|
| `NODE_ENV` | Use `production` behind HTTPS in production. |
| `HOST`, `PORT` | Bind address and port. |
| `JWT_SECRET` | Stable signing/encryption secret; production requires at least 32 characters. |
| `ACCESS_TOKEN_TTL_SECONDS` | Access-token lifetime, 300–3600 seconds. |
| `REFRESH_TOKEN_TTL_SECONDS` | Refresh-token lifetime, 3600–2,592,000 seconds. |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Optional first-admin bootstrap; set all three intentionally. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | SMTP transport for password recovery. Use implicit TLS on port 465 or STARTTLS on port 587. |

Password recovery returns HTTP 503 until SMTP is configured. Reset codes are hashed in storage and never returned in API responses. Failed delivery invalidates the reset request.

## Project layout

```text
app/
  public/                   Active browser application (8 HTML pages)
    assets/                 SVG undo/redo controls
    css/                    Shared, template, Studio, Gallery, Review and Admin styles
    js/controllers/         Page and editor controllers
    js/models/              Generated design definitions
    js/services/            CV, account, API, project and job-phrase services
    js/views/                Renderer and Studio/UI helpers
  src/server/               Active API and domain services
archive/                    Inactive legacy implementations, not served
config/
  data/                     Fictional CV examples and PWA manifest
  server.js                 Active HTTP/static server entry point
  .env.example              Safe environment template
docs/                       Release assessment, screenshots and QA reports
tools/
  tests/                    Node integration/security tests
  dev/browser-visual-smoke.py  Chromium UI smoke using a mocked same-origin API boundary
  check-project.js          Static/source/resource checks
  quality-gate.js           Combined QA gate and report generator
```

`config/server.js` is the active entry point used by `npm start`. The alternate server and unused frontend modules are archived outside the public static root.

## Features

- Fictional public sample CV library, 50 generated design definitions and visual design previews.
- Private owner starter CV restored at `config/private/mortadha-personal-cv.json`; it is not part of the public sample library or static web root. Local loopback development can load it before login; hosted deployments require the matching authenticated owner account. This archive contains your personal CV information, so keep the ZIP private and do not publish it as a public repository.
- Structured editing and direct editing on the A4 canvas.
- Template, font, color, alignment, page, position and size controls.
- Multi-page CV layout, undo/redo, zoom and browser print-to-PDF.
- Guest drafts (administrators can disable them) and account-backed personal projects.
- JSON backup import/export with structure validation, sanitization, limits and per-user storage boundaries.
- Registration, login, in-memory access tokens, HttpOnly refresh cookies, logout and SMTP password recovery.
- Admin settings, user/project management, generated-design visibility and individual public CV-example editing.
- CV review checklist and exact job-description phrase comparison; no claim of certified ATS or AI scoring.

## Quality checks

```bash
npm run check
npm test
npm run score
npm run validate
npm run manifest
```

Optional Chromium visual acceptance (requires Python Playwright and `/usr/bin/chromium`):

```bash
python tools/dev/browser-visual-smoke.py
```

The current source-driven Chromium run passed **51/51 assertions** at desktop, tablet and mobile widths. The 390px mobile test verifies that Edit opens the real CV page with inline-editable text, Pages/Layers opens and closes as a drawer, Preview is read-only, and the page is fitted to the viewport. It loads the shipped HTML/CSS/JavaScript and mocks same-origin API responses; the backend is covered separately by real HTTP integration/security tests. It is not a complete production end-to-end test.

The current automated suite includes **18/18 Node tests** and **51/51 Chromium UI assertions**. The project checker verifies JavaScript syntax, 8 HTML pages, local resources, stylesheets, CSP-sensitive markup and release invariants. The quality report distinguishes automated PASS from unrun real SMTP, PDF export, dependency audit, production database, assistive technology and independent security checks.

A passing automated gate is not a formal usability study, cross-browser acceptance test, penetration test, or production certification.

## Important production limitations

- The active store is single-process JSON persistence with in-process rate-limit/session coordination. Do not run multiple server instances against the same store. Migrate to a transactional database and shared sessions/rate limits for production scale.
- Dependencies are declared but could not be installed/audited in this offline build. Install them, generate a lockfile and run `npm audit` before production.
- Real SMTP delivery and PDF print regression need environment-specific tests.
- Every public page uses the current `?v=2.6.1` asset version so browsers do not keep using the older 2.5.0/2.3.0 styles and scripts after an update.
