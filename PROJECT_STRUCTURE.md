# CVBuildr Pro 2.6.1 – project structure

```text
CVBuildr/
├── app/
│   ├── public/                         # Only files served to the browser
│   │   ├── assets/                     # Studio SVG controls
│   │   ├── css/                        # Shared, template, Studio, Gallery, Review, Admin styles
│   │   ├── js/controllers/             # Page, editor and review controllers
│   │   ├── js/models/                  # Generated design definitions
│   │   ├── js/services/                # Auth, CV, data and project services
│   │   ├── js/views/                   # CV renderer and Studio/UI helpers
│   │   └── *.html                      # 8 public application pages
│   └── src/server/                     # Active Node API implementation
│       ├── controllers/
│       ├── models/
│       ├── services/
│       └── utils/
├── archive/                            # Inactive prior implementations; not served
├── config/
│   ├── data/                           # Fictional CV examples and web manifest
│   ├── .env.example                    # Safe environment template
│   └── server.js                       # Active HTTP server entry point
├── docs/                               # Audit, QA screenshots and release reports
├── tools/
│   ├── tests/                          # Node integration/security tests
│   ├── dev/browser-visual-smoke.py     # Source-driven Chromium UI smoke
│   ├── check-project.js
│   └── quality-gate.js
├── .env.example                        # Root configuration reference
├── package.json
├── README.md
└── SECURITY.md
```

## Active entry points

- Start server: `npm start` → `config/server.js`.
- Static client root: `app/public/`.
- Public pages: Home, Studio, Design Gallery, Review, Drafts, Account, Admin and Preview.
- Active API: `app/src/server/controllers/api.controller.js`.
- File-backed persistence/session model: `app/src/server/models/database.js`.
- CV domain/data validation: `app/src/server/services/resume.service.js` and `app/src/server/utils/sanitize.js`.
- Checks: `npm run check`, `npm test`, `npm run score`, and `npm run validate`.

The archived server and frontend files are retained for reference only. They are outside `app/public/` and are not imported by the active server.

## Runtime data and configuration

The server reads `config/.env` when present and then overlays process environment variables. Runtime JSON user data is stored under `tmp/` by default. The public CV library is `config/data/cv_library.json` and is writable only through authenticated administrator routes. Production requires a stable JWT secret and the `sanitize-html` parser dependency.

The current JSON persistence is single-process. Do not run multiple instances against the same data files; use a transactional database and shared session/rate-limit coordination for multi-instance deployment.
