# CVBuildr Pro 2.6.1 – reorganization and UX notes

The project has one active runtime and keeps legacy alternatives outside the public serving tree. Version 2.6.1 adds differentiated user experiences inspired by the supplied visual references while preserving the established blue/violet/cyan brand palette.

## Active architecture

- `config/server.js` is the only server entry point used by `npm start`.
- `app/public/` contains 8 browser pages, 8 stylesheets, assets and frontend JavaScript.
- `app/src/server/` contains the active API controller, JSON persistence/session model, CV service, mailer and security utilities.
- `config/data/` contains the public fictional CV library and PWA manifest.
- `tools/` contains static checks, integration/security tests and source-driven Chromium smoke tests.
- `docs/` contains current-release screenshots, audit reports and release limitations.

## Distinct 2.6.1 user experiences

1. **Studio desktop:** dark left rail, content workspace, central A4 page and right properties inspector. Position, dimensions, alignment and style controls are anchored in the inspector.
2. **Studio mobile:** Edit opens an inline-editable A4 CV; Preview is read-only; Pages/Layers and Style open separate drawers with a bottom action dock.
3. **Design Gallery:** one visual template catalogue with 50 distinct designs, explicit preview and side-by-side comparison. The redundant second shelf of the same designs is removed.
4. **Review:** a weighted 23-item checklist with explicit pass/attention/improvement counts and exact skill-phrase overlap; it does not present itself as a certified ATS or AI evaluator.
5. **Admin:** management sidebar, dashboard KPIs, visual CV-example editing, design visibility and searchable user/project sections.

## Legacy code

Previous alternate server/frontend modules are under `archive/`. They are retained for traceability but are not served by the active HTTP server. Reintroduce them only after checking storage, authentication, CSP and persistence behavior against the active implementation.

## Remaining structural debt

The Studio controller remains large and the CSS cascade still contains legacy overrides. Consolidate/refactor only after preserving the current desktop/tablet/mobile browser baselines. The data store is JSON-backed and single-process; use a transactional database and shared session/rate-limit services for multi-instance production deployments.
