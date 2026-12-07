# CVBuildr Pro 2.6.1 – release checklist

## Verified in the current packaged source tree

- [x] Root `.env.example` and `config/.env.example` exist and contain placeholders only.
- [x] `npm run check` passes from the project root.
- [x] `npm test` passes all 18 integration/security tests.
- [x] Chromium browser smoke passes 51/51 assertions from the current source.
- [x] `npm run score` passes and writes the current-release quality report.
- [x] `npm run validate` completes the source, Node and browser-report quality gates.
- [x] Desktop Studio inspector contains all six formatting groups without flex-shrink overlap.
- [x] Phone Studio Edit is a direct-edit A4 canvas; Preview is read-only; Pages/Layers and Style drawers work; global navigation collapses into an accessible menu.
- [x] Tablet Studio canvas fits the stage without page-level horizontal overflow.
- [x] Gallery preview/compare, Review counts/job phrase interaction and Admin layout pass browser smoke.
- [x] Current release screenshots and reports are stored under `docs/`.
- [x] All public HTML pages use the 2.6.1 cache-busting version for local CSS/JavaScript assets.
- [x] Private Mortadha CV is restored, separately stored and excluded from the public sample library.
- [x] `docs/package-manifest.json` inventories packaged files with SHA-256 checksums (excluding the manifest itself and the generated-on-run quality report).
- [ ] Generate and commit `package-lock.json` in a network-enabled environment; no lockfile was fabricated in this offline build.
- [ ] Install dependencies and complete `npm audit` (pending network-enabled environment).
- [ ] Verify real SMTP delivery and password recovery using a real mailbox.
- [ ] Run PDF print regression in Chrome/Edge across representative one- and multi-page CVs and all template families.
- [ ] Complete actual-server browser acceptance for guest, registered-user and admin roles.
- [ ] Complete 320px, landscape, cross-browser and virtual-keyboard checks.
- [ ] Complete keyboard-only, screen-reader and contrast verification.
- [ ] Complete independent security review.

## Required before deployment

- [ ] In a network-enabled controlled environment run `npm install`, inspect and commit `package-lock.json`, then run `npm ci` and `npm audit`; resolve or document advisories.
- [ ] Copy `config/.env.example` to `config/.env`.
- [ ] Set `NODE_ENV=production` and a stable random `JWT_SECRET` of at least 32 characters.
- [ ] Configure unique administrator bootstrap credentials if needed.
- [ ] Configure SMTP and verify reset delivery, expiry, rate limits, resend and delivery-failure invalidation.
- [ ] Deploy behind HTTPS and verify secure cookies, host/origin preservation, and HSTS at the reverse proxy.
- [ ] Run live browser journeys for all account roles and error/recovery cases.
- [ ] Validate PDF pagination, fonts, images, hyperlinks and output clipping.
- [ ] Verify backup/restore and interrupted-write recovery.

## Production architecture gate

- [ ] Do not run multiple app instances against the single-process JSON store.
- [ ] For multi-instance/commercial deployment, migrate users/projects/sessions to transactional/shared infrastructure and use shared rate limiting.
- [ ] Configure structured logs, monitoring, alerts, backup retention and incident recovery.
