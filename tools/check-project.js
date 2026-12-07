'use strict';

const fs = require('fs');
const RELEASE_VERSION = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'package.json'), 'utf8')).version;
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'app', 'public');
const failures = [];
const checkedScripts = [];
const checkedPages = [];
const checkedAssets = [];

function walk(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function read(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

function cssBracesBalanced(source) {
  let depth = 0;
  let quote = '';
  let escaped = false;
  let comment = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (comment) {
      if (ch === '*' && next === '/') { comment = false; i += 1; }
      continue;
    }
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '/' && next === '*') { comment = true; i += 1; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '{') depth += 1;
    if (ch === '}') { depth -= 1; if (depth < 0) return false; }
  }
  return depth === 0 && !quote && !comment;
}

function extractAttribute(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : '';
}

const htmlFiles = walk(PUBLIC).filter((item) => item.endsWith('.html'));
for (const absolute of htmlFiles) {
  const html = fs.readFileSync(absolute, 'utf8');
  const rel = path.relative(PUBLIC, absolute);
  checkedPages.push(rel);
  if ([...html.matchAll(/\?v=([0-9]+(?:\.[0-9]+)+)/g)].some((m) => m[1] !== RELEASE_VERSION)) failures.push(`${rel}: stale asset cache-busting version detected; update local assets to the current release.`);
  if (!/<html\s+lang="en"/i.test(html)) failures.push(`${rel}: document language must be declared as English.`);
  if (!/<title>\s*[^<]+\s*<\/title>/i.test(html)) failures.push(`${rel}: page title is missing.`);
  if (!/<meta\s+name="description"\s+content="[^"]+"/i.test(html)) failures.push(`${rel}: meta description is missing.`);
  if (!/<meta\s+name="theme-color"/i.test(html)) failures.push(`${rel}: theme color metadata is missing.`);
  if (!/href="\/site\.webmanifest"/.test(html)) failures.push(`${rel}: manifest route is incorrect.`);
  if (!/class="skip-link"/.test(html) || !/<main\b[^>]*id="mainContent"/.test(html)) failures.push(`${rel}: skip link or main landmark is missing.`);

  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  if (duplicates.length) failures.push(`${rel}: duplicate id(s): ${[...new Set(duplicates)].join(', ')}.`);

  const tags = [...html.matchAll(/<(?:script|link|img)\b[^>]*>/gi)].map((match) => match[0]);
  for (const tag of tags) {
    const ref = extractAttribute(tag, tag.startsWith('<link') ? 'href' : 'src');
    if (!ref || /^(?:https?:|data:|#|mailto:|tel:)/i.test(ref) || ref.startsWith('/')) continue;
    const resolved = path.resolve(path.dirname(absolute), ref.split('?')[0].split('#')[0]);
    if (!resolved.startsWith(`${PUBLIC}${path.sep}`) || !fs.existsSync(resolved)) {
      failures.push(`${rel}: missing or unsafe local resource reference ${ref}.`);
    } else {
      checkedAssets.push(path.relative(PUBLIC, resolved));
    }
  }
}

for (const file of walk(ROOT).filter((item) => item.endsWith('.js') && !item.includes(`${path.sep}node_modules${path.sep}`))) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    checkedScripts.push(path.relative(ROOT, file));
  } catch (error) {
    failures.push(`${path.relative(ROOT, file)}: ${error.stderr?.toString() || error.message}`);
  }
}

for (const file of walk(path.join(ROOT, 'app', 'public', 'css')).filter((item) => item.endsWith('.css'))) {
  const css = fs.readFileSync(file, 'utf8');
  if (!cssBracesBalanced(css)) failures.push(`${path.relative(ROOT, file)}: unbalanced CSS braces, quotes, or comments.`);
}

const library = JSON.parse(read('config/data/cv_library.json'));
JSON.parse(read('config/data/site.webmanifest'));
const privateOwnerCv = JSON.parse(read('config/private/mortadha-personal-cv.json'));
if (privateOwnerCv.id !== 'mortadha-fullstack' || privateOwnerCv.basics?.name !== 'MORTADHA BOUFAIED') failures.push('Private owner CV is missing or has an unexpected identity.');
if (library.cvs.some((cv) => cv.id === privateOwnerCv.id || String(cv.basics?.name || '').toUpperCase() === 'MORTADHA BOUFAIED')) failures.push('Private owner CV must not be bundled into the public sample library.');
const editor = read('app/public/editor.html');
const editorJs = read('app/public/js/controllers/editor.js');
const renderer = read('app/public/js/views/renderer.js');
const auth = read('app/public/js/services/account_utils.js');
const admin = read('app/public/admin.html');
const adminJs = read('app/public/js/controllers/admin.js');
const stitch = read('app/public/js/views/stitch-enhancements.js');
const stitchCss = read('app/public/css/stitch-enhancements.css');
const studioCss = read('app/public/css/studio-sidebar.css');
const packageJson = JSON.parse(read('package.json'));

if (!editor.includes('data-style-variant="default"') || /data-layout-mode/.test(editor)) failures.push('Studio: template style control is missing or the removed layout-mode toggle is still visible.');
if (/\.stylebar-(?:group|segmented)[^{]*\{[^}]*display\s*:\s*none/i.test(read('app/public/css/styles.css'))) failures.push('Studio: global CSS hides style toolbar controls.');
if (/renderDesignColorControls\s*=\s*function[^\n]*variant:\s*'colored'/.test(editorJs)) failures.push('Studio: an unconditional colored-mode override remains.');
if ((editor.match(/>Save changes<\/button>/g) || []).length > 1) failures.push('Studio: duplicate Save changes buttons were found.');
if (!/data-studio-tab="items"[\s\S]*?<small>Layers<\/small>/.test(editor)) failures.push('Studio: items tab must be presented as Layers.');
if (!/role="status"[^>]*aria-live="polite"[^>]*>/.test(editor)) failures.push('Studio: editor status is not announced to assistive technology.');
if (!/sanitizeCvMarkup\(item\.html\)/.test(renderer) || /return\s+item\.html\s*;/.test(renderer)) failures.push('Renderer: freeform HTML is not sanitized before rendering.');
if (/sessionStorage\.setItem\(ACCESS_TOKEN_KEY/.test(auth) || /localStorage\.setItem\(ACCESS_TOKEN_KEY/.test(auth)) failures.push('Authentication: access token is persisted in web storage instead of memory.');
if (!/let accessTokenMemory\s*=\s*''/.test(auth) || !/tokenRefreshPromise/.test(auth)) failures.push('Authentication: in-memory access token or single-flight refresh is missing.');
if (!/adminCvList/.test(admin) || !/adminCvQuickForm/.test(admin) || !/Advanced: edit the complete CV library JSON/.test(admin)) failures.push('Admin: visual CV library manager and advanced editor are missing.');
if (!/saveSelectedAdminCv/.test(adminJs) || !/apiJson\('\/api\/admin\/cv-library\/cvs'/.test(adminJs)) failures.push('Admin: individual CV example editing is not connected to the API.');
if (!/aria-modal="true"/.test(stitch) || !/overlay\.addEventListener\('keydown'/.test(stitch)) failures.push('Quick actions: accessible dialog semantics and keyboard focus management are missing.');
if (!/prefers-reduced-motion/.test(stitchCss) || !/\.inline-canvas-editable:focus-visible/.test(stitchCss)) failures.push('Accessibility: reduced-motion and visible canvas focus styling are required.');
if (!/grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important/.test(studioCss) || !/height:\s*56px\s*!important/.test(studioCss) || !/justify-content:\s*flex-start\s*!important/.test(studioCss) || !/padding-top:\s*92px/.test(studioCss)) failures.push('Studio responsive layout: mobile grid, non-overlapping desktop toolbar, and left-aligned scroll controls are required.');
if (!/\.topbar nav\s*\{[^}]*flex-wrap:\s*nowrap/i.test(studioCss) || !/stylebar-controls\s*\{[^}]*overflow-x:\s*auto/i.test(studioCss)) failures.push('Responsive navigation: mobile nav must stay on one scrollable row and Studio style controls must remain horizontally reachable.');
if (/Old CV (?:Left Sidebar|Section Lines)/.test(read('app/public/js/services/cv_utils.js') + read('app/public/js/controllers/admin.js'))) failures.push('Legacy template labels should use the updated Classic naming.');
if (library.defaultCvId !== 'sample-fullstack' || library.cvs.some((cv) => /mortadha|boufaiedmortadha7@gmail\.com|28388503|CODY|InfObjectif|Sodelectft|Solixy|TEK-UP|ISET SFAX|Metouia|Génie Logiciel et Systèmes d.?Information/i.test(JSON.stringify(cv)))) failures.push('Public sample CV data still contains owner-specific personal or career information.');
const defaultSample = read('app/public/js/services/data.js');
if (/Mortadha|Boufaied|CODY|InfObjectif|Sodelectft|Solixy|TEK-UP|ISET SFAX|Metouia/i.test(defaultSample)) failures.push('Bundled default CV still includes original owner career or education details.');
if (htmlFiles.some((file) => ['_debug.html', '_sidebar-test.html'].includes(path.basename(file)))) failures.push('Development test pages must not be publicly served.');
if (!fs.existsSync(path.join(PUBLIC, 'assets', 'undo.svg')) || !fs.existsSync(path.join(PUBLIC, 'assets', 'redo.svg'))) failures.push('Studio undo/redo icon assets are missing.');
if (!packageJson.scripts?.start || !packageJson.scripts?.test || !packageJson.scripts?.check || !packageJson.scripts?.score) failures.push('Package scripts are incomplete.');
if (!packageJson.dependencies?.nodemailer) failures.push('SMTP mail transport dependency is not declared.');
if (!packageJson.dependencies?.['sanitize-html']) failures.push('Production HTML parser sanitizer dependency is not declared.');
if (!/hasRobustHtmlSanitizer\(\)/.test(read('app/src/server/models/database.js'))) failures.push('Production startup does not require parser-based HTML sanitization.');
if (!fs.existsSync(path.join(ROOT, 'config', '.env.example'))) failures.push('Config-scoped environment template is missing.');
if (!/enqueueMutation/.test(read('config/server.js'))) failures.push('File-backed database mutations are not serialized.');
if (!/result\.mailDelivery/.test(read('app/src/server/controllers/api.controller.js')) || !/Perform comparable password-hash work/.test(read('app/src/server/services/resume.service.js'))) failures.push('Password-reset delivery is not decoupled from the generic response.');
if (!/X-Frame-Options/.test(read('config/server.js')) || !/Content-Security-Policy/.test(read('config/server.js'))) failures.push('HTTP security headers are missing.');
if (/script-src[^,]*unsafe-inline/.test(read('config/server.js')) || /<script>/.test(editor) || /\son[a-z]+\s*=/.test(htmlFiles.map((file) => fs.readFileSync(file, 'utf8')).join(' '))) failures.push('CSP: inline script blocks or inline event handlers remain.');
if (!editor.includes('js/views/studio-restore.js') || !editor.includes('js/views/studio-actions.js')) failures.push('Studio external action/restore scripts are not wired.');
if (!/data-studio-action=\"export-current-json\"/.test(editorJs) || !/data-studio-action=\"download-backup\"/.test(editorJs)) failures.push('CSP: dynamically generated data export buttons must use delegated data actions, not inline onclick handlers.');
if (/onclick\s*=/.test(editorJs)) failures.push('CSP: inline onclick handlers remain in active Studio JavaScript.');
if (/clearGuestSessionData|beforeunload/.test(editorJs)) failures.push('Guest drafts are still explicitly erased on refresh or navigation.');
if (!/button\.setAttribute\('aria-pressed', String\(active\)\)/.test(editorJs) || !/data-style-variant="default" aria-pressed="true"/.test(editor)) failures.push('Studio style controls do not expose their selected state accessibly.');
const projectUtils = read('app/public/js/services/project_utils.js');
if (!/details\.persistServer !== false/.test(projectUtils) || !/saveProjectBeforeNavigation/.test(projectUtils) || !/if \(!await saveProjectBeforeNavigation\(project\)\) return;/.test(read('app/public/js/controllers/design_gallery.js') + read('app/public/js/controllers/app.js'))) failures.push('Project navigation may occur before server persistence is acknowledged.');
if (!/saveProjectProgress\(cv, designName, generatedDesign\?\.id \|\| '', false\)/.test(editorJs)) failures.push('Canvas preview refresh is sending duplicate immediate project saves instead of using the autosave debounce.');
if (/cvbuildr_api_base_url/.test(auth) || /cvbuildr_api_base_url/.test(read('app/public/js/services/cv_utils.js'))) failures.push('Frontend can still send bearer tokens or data to a browser-storage-controlled API origin.');
if (!/getSafeSessionStorage/.test(auth) || !/getSafeLocalStorage/.test(read('app/public/js/services/cv_utils.js'))) failures.push('Storage-restricted browser fallback is missing.');
if (!/Cross-origin authentication requests are not allowed/.test(read('config/server.js')) || !/api\/auth\/reset-password/.test(read('config/server.js')) || !/api\/auth\/refresh/.test(read('config/server.js'))) failures.push('Cookie-authenticated routes are missing same-origin checks or rate limits.');
if (!/maxlength="254"/.test(read('app/public/account.html')) || !/maxlength="200"/.test(read('app/public/account.html')) || !/maxlength="100"/.test(read('app/public/account.html'))) failures.push('Account forms do not constrain input lengths to match server validation.');
if (!/storageAdapter/.test(read('app/public/js/services/cv_utils.js')) && !/getSafeStorage/.test(read('app/public/js/services/cv_utils.js'))) failures.push('Safe storage adapter implementation is missing.');
if (!/requireTLS: !config.secure/.test(read('app/src/server/services/mailer.service.js'))) failures.push('SMTP STARTTLS is not required when implicit TLS is not used.');
if (!/function sanitizeCvColor/.test(read('app/public/js/services/cv_utils.js')) || !/normalizeProjectDesignColors/.test(projectUtils) || !/sanitizeCvUrl/.test(read('app/public/js/services/cv_utils.js'))) failures.push('Client-side imported CV data does not validate CSS color values and URL protocols.');
const envTemplate = read('config/.env.example');
if (/^(?!#)\s*(?:SMTP_HOST|SMTP_USER|SMTP_PASSWORD|ADMIN_EMAIL|ADMIN_PASSWORD)=\S+/m.test(envTemplate)) failures.push('Config environment template must not activate SMTP or admin credentials by default.');
if (!/^JWT_SECRET=replace-with-a-random-secret-of-at-least-32-characters$/m.test(envTemplate)) failures.push('Config environment template must document a replaceable stable JWT secret.');
if (!/Copy this file to config\/\.env/.test(envTemplate)) failures.push('Config environment template must explain how to activate it.');
if (!fs.existsSync(path.join(ROOT, 'archive', 'legacy-frontend', 'README.md'))) failures.push('Inactive frontend modules are not archived with an explanation.');
if (!/normalizeCV\(getCV\(\) \|\| await getCurrentCV\(\)\)/.test(read('app/public/js/services/cv_utils.js'))) failures.push('Duplicate CV action does not use the active working copy.');
if (!/DUMMY_PASSWORD_HASH/.test(read('app/src/server/services/resume.service.js'))) failures.push('Login does not perform equivalent dummy password-hash work for unknown accounts.');
if (!/revokedRetentionMs/.test(read('app/src/server/models/database.js'))) failures.push('Refresh-token cleanup is missing.');
if (!/MAX_ACTIVE_SESSIONS_PER_USER/.test(read('app/src/server/models/database.js')) || !/ACCESS_TOKEN_TTL_SECONDS must be between/.test(read('app/src/server/models/database.js'))) failures.push('Account session limits or token TTL configuration validation is missing.');
if (!/if \(req\.method === 'HEAD'\) \{ res\.end\(\); return; \}/.test(read('config/server.js'))) failures.push('Static HEAD requests are not handled without a response body.');
if (!/validateCvExample/.test(read('app/src/server/models/database.js'))) failures.push('CV library writes do not validate the structure of example records.');
if (/<script>/.test(read('app/public/preview.html'))) failures.push('Preview redirect still uses an inline script blocked by CSP.');
if (!/preview-redirect.js/.test(read('app/public/preview.html'))) failures.push('Preview page does not use the CSP-compliant external redirect script.');
if (!/data-mobile-view=\"preview\"/.test(editor) || !/studio-mobile-preview-mode/.test(studioCss)) failures.push('Mobile Studio does not provide an explicit Edit/Preview workspace switch.');
if (!/allowGuestSession === false/.test(editorJs) || !/guest-disabled/.test(editorJs) || !/applyGuestSessionPolicy/.test(read('app/public/js/controllers/account.js')) || !/homeGuestSessionsAllowed/.test(read('app/public/js/controllers/app.js'))) failures.push('Admin guest-session setting is not enforced consistently by the Studio, account page and dashboard.');
if (/adminAiJobFitStatus|aiJobFitStatus/.test(read('app/public/js/controllers/admin.js')) || !/AI-powered job matching is not available/.test(read('app/public/js/controllers/admin.js'))) failures.push('Admin must not expose a nonfunctional AI job-fit status selector or imply that AI matching is active.');
if (!/next\.layoutMode = 'freeform'/.test(editorJs) || /data-layout-mode/.test(editor)) failures.push('Studio items are not directly editable by default without a layout-mode toggle.');
if (!/position:\s*relative\s*!important/.test(studioCss) || !/studio-canvas \{[\s\S]*grid-template-rows:\s*minmax\(0,\s*1fr\) auto/.test(studioCss)) failures.push('Studio page/zoom controls may still overlay the CV canvas.');
if (/score\s*=\s*present\.length \+ missing\.length[\s\S]*:\s*100/.test(read('app/public/js/services/job_matcher.js'))) failures.push('Job matching still returns a false 100% score when there are no comparable terms.');
if (!/not an ATS score/i.test(read('app/public/js/controllers/analyzer.js'))) failures.push('CV analyzer does not explain that its result is a completeness checklist rather than an ATS score.');
const studioReferenceCss = read('app/public/css/studio-reference-refresh.css');
const studioReferenceJs = read('app/public/js/views/studio-reference.js');
const galleryHtml = read('app/public/design-gallery.html');
const galleryCss = read('app/public/css/gallery-reference.css');
const galleryJs = read('app/public/js/controllers/design_gallery.js');
const reviewHtml = read('app/public/review.html');
const reviewCss = read('app/public/css/review-dashboard.css');
const reviewJs = read('app/public/js/controllers/review.js');
const adminCss = read('app/public/css/admin-reference.css');

if (!editor.includes('id="studioInspector"') || !editor.includes('data-inspector-align="center"') || !editor.includes('data-inspector-dimension="width"')) failures.push('Studio 2.6.1: right-side properties inspector is incomplete.');
if (!/grid-template-columns:\s*72px[^;]*var\(--studio-inspector-width\)/.test(studioReferenceCss)) failures.push('Studio 2.6.1: desktop left rail / content / canvas / inspector composition is missing.');
if (!/studio-mobile-preview-mode/.test(studioReferenceCss) || !/data-mobile-view="preview"/.test(editor) || !/studio-mobile-dock/.test(studioReferenceCss)) failures.push('Studio 2.6.1: mobile Edit/Preview mode and bottom action dock are missing.');
if (!/position:\s*static\s*!important/.test(studioReferenceCss) || !/\.studio-inspector\s+\.studio-stylebar/.test(studioReferenceCss)) failures.push('Studio 2.6.1: style controls must remain inside the right inspector, not float over the canvas.');
if (!studioReferenceCss.includes('body.studio-body.studio-mobile-edit-mode .studio-canvas') || !studioReferenceCss.includes('body.studio-body.studio-mobile-layers-open .studio-panel')) failures.push('Studio 2.6.1: mobile document-first editing or the on-demand Pages/Layers drawer is missing.');
if (!editor.includes('class=\"studio-mobile-panel-close\"') || !editor.includes('class=\"studio-layers-scrim\"') || !/data-action=\"show-pages-panel\"/.test(editor)) failures.push('Studio 2.6.1: mobile Pages/Layers drawer controls are incomplete.');
if (!/visualViewport/.test(studioReferenceJs) || !/data-inspector-open/.test(studioReferenceJs)) failures.push('Studio 2.6.1: mobile inspector and keyboard-aware toolbar behavior are incomplete.');
if (!/\.freeform-item:not\(\.freeform-selected\)[\s\S]*?pointer-events:\s*none/.test(studioReferenceCss)) failures.push('Studio 2.6.1: resize and block handles are not hidden until a document item is selected.');
if (!/studio-inspector/.test(editorJs.slice(editorJs.indexOf("document.addEventListener('click', (event) => {"), editorJs.indexOf("document.addEventListener('change', async")))) failures.push('Studio 2.6.1: clicks inside the inspector may clear the active canvas selection.');
if (!/designPreviewDialog/.test(galleryHtml) || !/data-gallery-preview/.test(galleryJs) || !/data-gallery-compare/.test(galleryJs) || !/showModal\(\)/.test(galleryJs) || !/gallery-compare-content/.test(galleryCss)) failures.push('Gallery 2.6.1: large preview and side-by-side comparison are incomplete.');
if (!/repeat\(4,minmax\(0,1fr\)\)/.test(galleryCss) || !/data-use-design/.test(galleryJs)) failures.push('Gallery 2.6.1: responsive four-column template catalogue or apply-design action is missing.');
if (!/reviewScoreRing/.test(reviewHtml) || !/Foundation/.test(reviewHtml) || !/Language/.test(reviewHtml) || !/Red flags/.test(reviewHtml) || !/Impact/.test(reviewHtml)) failures.push('Review 2.6.1: CV quality report sections and checklist summary are incomplete.');
if (!/not an ATS score|not a certified ATS score/i.test(reviewHtml) || !/Phrase overlap only/.test(reviewHtml) || !/exact normalized phrase matching/i.test(reviewHtml)) failures.push('Review 2.6.1: CV review and job matching limitations are not explained to users.');
if (!/review-check-row/.test(reviewCss) || !/review-count-card/.test(reviewCss) || !/reviewOpportunities/.test(reviewJs)) failures.push('Review 2.6.1: review dashboard score, issue counts, or improvement opportunities are missing.');
if (!/admin-sidebar/.test(admin) || !/adminUserSearch/.test(admin) || !/adminProjectSearch/.test(admin) || !/grid-template-columns:\s*230px/.test(adminCss)) failures.push('Admin 2.6.1: management navigation, table search and dashboard layout are incomplete.');
if (!fs.existsSync(path.join(ROOT, '.env.example')) || !fs.existsSync(path.join(ROOT, 'config', '.env.example'))) failures.push('Release packaging: both root and config environment template paths must exist.');
if (fs.existsSync(path.join(ROOT, 'package-lock.json'))) {
  try { const lock = JSON.parse(read('package-lock.json')); if (lock.lockfileVersion < 2) failures.push('Release packaging: npm lockfile version must be 2 or newer.'); }
  catch (_) { failures.push('Release packaging: package-lock.json is invalid JSON.'); }
}
if (htmlFiles.some((file) => /<script>/.test(fs.readFileSync(file, 'utf8')))) failures.push('CSP: an HTML page contains an inline script block.');

if (failures.length) {
  console.error(`Project checks failed (${failures.length} issue(s)).`);
  failures.forEach((failure) => console.error(` - ${failure}`));
  process.exitCode = 1;
} else {
  console.log(`Project checks passed: ${checkedScripts.length} JavaScript files, ${checkedPages.length} HTML pages, ${new Set(checkedAssets).size} local resources, and ${walk(path.join(ROOT, 'app', 'public', 'css')).filter((item) => item.endsWith('.css')).length} stylesheets.`);
}
