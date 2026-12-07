# CVBuildr Pro 2.6.1 – UX implementation and QA

## Brand and reference direction

The existing blue / violet / cyan brand palette is retained. The supplied references informed the information architecture and interaction patterns; the implementation is not a literal copy of third-party visual assets.

### Studio desktop

- Four-column workspace: dark tools rail, content panel, A4 canvas, and right properties inspector.
- Alignment, position, width/height, design version, layout mode, palette and typography controls live in the inspector.
- Floating selection handles are hidden until a canvas item is selected.
- The inspector scrolls as one vertical panel. A regression check ensures the stylebar retains its full intrinsic height and the next section starts after it; this fixed a desktop flex-shrink overlap found during screenshot inspection.
- Canvas and page controls stay outside the document's printable content.

### Studio mobile

- Edit opens the A4 CV itself as an inline-editable document, matching the text-first mobile editing reference rather than opening on a layers list.
- Preview shows the same A4 pages in a read-only view; both states fit the available stage width and allow zoom-in for legibility.
- Pages/Layers opens on demand as a slide-in drawer; Style opens the separate properties/formatting drawer. Global site links collapse into an accessible mobile menu instead of crowding the document header.
- A compact bottom action dock exposes undo, redo, Style and Save; contextual text controls dock above the virtual keyboard using `visualViewport` measurements.
- Phone and tablet layouts were checked for page-level horizontal overflow, and drawer open/close behavior is covered by browser assertions.

### Template Gallery

- One visual catalogue for the 50 generated template designs.
- Each design has a visual CV thumbnail, preview action and compare selection; users can compare two designs.
- Removed the extra favorites shelf that repeated the same generated template set.
- Completed sample CVs remain in a separate examples library because they are full content examples, not an additional template collection.

### CV Review

- 23 visible checks covering structure, language, writing clarity, evidence/impact and potential red flags.
- Every check is classified as passed, needs attention or could improve; summary counts are tested against the total.
- Job comparison reports exact normalized phrase overlap only. It explicitly does not claim semantic AI matching, a certified ATS score or a hiring prediction.

### Admin

- Management sidebar and KPI overview.
- Searchable settings/design/user/project areas.
- Visual CV-example list and focused edit form; advanced JSON editing remains available for administrators.

## Additional source fixes retained from prior releases

- Removed inline event handlers incompatible with the self-only script CSP and delegated editor actions through `data-action`.
- Preserved guest drafts across ordinary refresh/navigation and made duplication use the edited working CV.
- Namespaced workspace storage per user and invalidated account-scoped caches when switching accounts.
- Made authenticated design/example navigation wait for project-save acknowledgement.
- Sanitized freeform markup and normalized imported sections, layout bounds, colors and external links.
- Improved refresh-token concurrency/logout behavior, origin checks, login dummy-hash work and token/session cleanup.
- Added project quotas, bounded write queues and non-truncating backup-import behavior.
- Kept personal backup imports separate from the public CV example library.
- Removed unavailable AI job-fit claims; admin and Review copy state the actual limits of the phrase matcher.

## Current release test evidence

Run:

```bash
npm run check
npm test
python tools/dev/browser-visual-smoke.py
npm run score
npm run validate
```

The current release run passed:

- 63 JavaScript files syntax checked.
- 8 HTML pages, 32 local resource references and 8 stylesheets inspected.
- 18/18 Node integration/security tests.
- 51/51 Chromium visual/interaction assertions at desktop (1440px), tablet (768px) and phone (390px) sizes, including Studio inspector containment, direct alignment interaction, mobile modes/drawer/navigation menu, Gallery preview/compare, Review summary/job comparison, Admin rendering and horizontal-overflow checks.
- No page errors or console errors were recorded by the browser smoke.

The browser smoke loads the actual shipped HTML/CSS/JS while mocking only the same-origin API boundary. Node tests separately start the real local server and exercise API behavior. Screenshots in this directory were captured from the current 2.6.1 source tree, including a separate mobile Edit-state capture.

## Not tested / external release requirements

- PDF visual regression in Chrome and Edge.
- Actual SMTP mail delivery and real mailbox recovery flows.
- Network-enabled dependency install, lockfile generation and `npm audit`.
- Live browser sessions against the actual HTTP server for all user roles.
- 320px, landscape, virtual-keyboard and cross-browser coverage.
- Screen reader / assistive technology acceptance and independent security review.
- Production database failover, multi-instance coordination and backup/restore.

The build environment could not reach the npm registry, so no `package-lock.json` was fabricated. The package declares runtime dependencies in `package.json`; install them in a network-enabled environment, inspect/commit the generated lockfile, then use `npm ci` for repeatable builds.
