'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const reportPath = path.join(ROOT, 'docs', 'automated-quality-report.json');
const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const browserReportPath = path.join(ROOT, 'docs', `browser-visual-smoke-${packageJson.version}.json`);
const run = (args) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });

function walk(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(target) : [target];
  });
}

function get(object, dottedPath) {
  return dottedPath.split('.').reduce((value, key) => value == null ? undefined : value[key], object);
}

const staticCheck = run(['tools/check-project.js']);
if (staticCheck.status !== 0) {
  process.stderr.write(staticCheck.stdout || '');
  process.stderr.write(staticCheck.stderr || '');
  process.exit(staticCheck.status || 1);
}

const testFiles = fs.readdirSync(path.join(ROOT, 'tools', 'tests'))
  .filter((name) => name.endsWith('.test.js'))
  .sort()
  .map((name) => path.join('tools', 'tests', name));
const tests = run(['--test', ...testFiles]);
process.stdout.write(staticCheck.stdout || '');
process.stdout.write(tests.stdout || '');
if (tests.stderr) process.stderr.write(tests.stderr);

const testOutput = `${tests.stdout || ''}\n${tests.stderr || ''}`;
const testCount = Number(testOutput.match(/^# tests (\d+)$/m)?.[1] || 0);
const passedCount = Number(testOutput.match(/^# pass (\d+)$/m)?.[1] || 0);
const failedCount = Number(testOutput.match(/^# fail (\d+)$/m)?.[1] || 0);
const publicFiles = walk(path.join(ROOT, 'app', 'public'));
const activeServerFiles = walk(path.join(ROOT, 'app', 'src', 'server')).concat([path.join(ROOT, 'config', 'server.js')]);
const javascriptFiles = walk(ROOT).filter((file) => file.endsWith('.js') && !file.includes(`${path.sep}node_modules${path.sep}`));
const htmlPages = publicFiles.filter((file) => file.endsWith('.html'));
const stylesheets = publicFiles.filter((file) => file.endsWith('.css'));

let browserReport = null;
try { browserReport = JSON.parse(fs.readFileSync(browserReportPath, 'utf8')); } catch (_) { browserReport = null; }
const browserReportMatches = Boolean(browserReport
  && browserReport.release === packageJson.version
  && browserReport.status === 'PASS'
  && browserReport.assertionsPassed === browserReport.assertionsTotal
  && Array.isArray(browserReport.pageErrors) && browserReport.pageErrors.length === 0
  && Array.isArray(browserReport.consoleErrors) && browserReport.consoleErrors.length === 0);

const desktop = browserReport?.pages?.studioDesktop;
const personal = browserReport?.pages?.privatePersonalCv;
const pageTwo = browserReport?.pages?.templatePageTwo;
const mobile = browserReport?.pages?.mobilePreview;
const mobileInspector = browserReport?.pages?.mobileInspector;
const gallery = browserReport?.pages?.gallery;
const review = browserReport?.pages?.review;
const admin = browserReport?.pages?.admin;
const publicAdminDesign = browserReport?.pages?.publicAdminDesign;
const responsive = browserReport?.pages?.responsive;

const studioBrowserPassed = browserReportMatches && Boolean(
  desktop?.layoutMode === 'template'
  && desktop?.inspectorVisible
  && desktop?.stylebarContentFits
  && desktop?.canvasFits
  && desktop?.horizontalOverflow === false
  && desktop?.zoomLabel === `${Math.round(Number(desktop.zoom) * 100)}%`
  && personal?.privateStarterLoaded
  && personal?.layerWorkspace
  && (personal?.itemsActive || personal?.contentActive)
  && Number(personal.pages) === Number(desktop.papers)
  && pageTwo?.counter === `2 / ${desktop.papers}`
  && pageTwo?.activePage === 'Page 2'
  && Array.isArray(pageTwo.layerLabels)
  && pageTwo.layerLabels.includes('Education')
  && pageTwo.layerLabels.includes('Projects')
  && browserReport.pages?.mobileEdit?.canvasVisible
  && Number(browserReport.pages?.mobileEdit?.inlineEditableCount) > 0
  && browserReport.pages?.mobileLayers?.drawerOpen
  && browserReport.pages?.mobileLayers?.closeWorks
  && mobile?.layoutMode === 'template'
  && mobile?.previewActive
  && Number(mobile.paperCount) === Number(desktop.papers)
  && Number(mobile.pageWrapWidth) <= Number(mobile.stageWidth) + 2
  && mobile?.zoomLabel === `${Math.round(Number(mobile.zoom) * 100)}%`
  && mobile?.pageCounter === `1 / ${mobile.paperCount}`
  && mobile?.overflow === false
  && mobileInspector?.inspectorOpen
  && mobileInspector?.closeWorks
  && publicAdminDesign?.visibleToUser
  && publicAdminDesign?.appliesToCurrentCV
  && publicAdminDesign?.contentPreserved
);

const productBrowserPassed = browserReportMatches && Boolean(
  Number(gallery?.cards) >= 10
  && gallery?.tokensUnique
  && gallery?.adminOwnedCards
  && gallery?.previewOpens
  && Number(gallery?.comparisonCards) === 2
  && gallery?.duplicateFavoriteShelfRemoved
  && Number(review?.totalChecks) === 23
  && review?.countsConsistent
  && review?.disclaimer
  && review?.phraseComparisonResponded
  && admin?.sidebarVisible
  && admin?.userSearch
  && admin?.projectSearch
  && admin?.cvManager
  && admin?.designBuilder
  && Number(admin?.designOptions) === 50
  && admin?.createDesignInStudio
  && admin?.publishedSearchWorks
  && admin?.editPublishedDesignLink
  && admin?.staticCatalogOwnership
  && publicAdminDesign?.visibleToUser
  && publicAdminDesign?.appliesToCurrentCV
  && publicAdminDesign?.contentPreserved
);

const responsiveBrowserPassed = browserReportMatches && Boolean(
  responsive?.['studio-768']?.pageFits
  && responsive?.['design-gallery.html']?.noHorizontalOverflow
  && responsive?.['review.html']?.noHorizontalOverflow
  && responsive?.['admin.html']?.noHorizontalOverflow
);
const browserGatePassed = studioBrowserPassed && productBrowserPassed && responsiveBrowserPassed;

const dependencyLock = fs.existsSync(path.join(ROOT, 'package-lock.json'));
const report = {
  release: packageJson.version,
  generatedAt: new Date().toISOString(),
  status: staticCheck.status === 0 && tests.status === 0 && browserGatePassed ? 'PASS' : 'FAIL',
  productionCertification: 'NOT_CERTIFIED',
  staticChecks: staticCheck.status === 0 ? 'PASS' : 'FAIL',
  integrationAndSecurityTests: {
    status: tests.status === 0 && testCount > 0 && passedCount === testCount && failedCount === 0 ? 'PASS' : 'FAIL',
    testFiles: testFiles.map((file) => path.relative(ROOT, file).split(path.sep).join('/')),
    total: testCount,
    passed: passedCount,
    failed: failedCount
  },
  sourceInventory: {
    javascriptSyntaxChecked: javascriptFiles.length,
    activeServerFiles: activeServerFiles.map((file) => path.relative(ROOT, file).split(path.sep).join('/')),
    publicHtmlPages: htmlPages.length,
    publicStylesheets: stylesheets.length,
    publicResources: publicFiles.filter((file) => !file.endsWith('.html') && !file.endsWith('.css') && !file.endsWith('.js')).length
  },
  browserVisualQA: {
    status: browserReportMatches ? 'PASS' : 'NOT_RUN_OR_STALE',
    mode: browserReport?.mode || 'No current-version browser report found.',
    assertionsPassed: browserReport?.assertionsPassed ?? 0,
    assertionsTotal: browserReport?.assertionsTotal ?? 0,
    pageErrors: browserReport?.pageErrors ?? [],
    consoleErrors: browserReport?.consoleErrors ?? [],
    pages: browserReport?.pages ? Object.keys(browserReport.pages) : [],
    limitation: 'Chromium uses the shipped HTML/CSS/JavaScript while mocking the same-origin API boundary. It is not full browser E2E against a live authenticated server.'
  },
  dynamicStudioSmoke: {
    status: studioBrowserPassed ? 'PASS' : 'NOT_RUN_OR_INCOMPLETE',
    verified: ['private owner CV selected', 'template mode preserved', 'real rendered page/layer mapping', 'inspector containment', 'desktop and mobile A4 fit', 'mobile inspector drawer']
  },
  productExperienceQA: {
    status: productBrowserPassed ? 'PASS' : 'NOT_RUN_OR_INCOMPLETE',
    verified: ['Visible design cards identify admin ownership', 'large preview', 'two-template comparison', '23-point CV review checklist', 'job phrase comparison disclaimer', 'All built-in defaults linked to the admin role', 'Admin design creation and published design editing in Studio', 'User application of an admin-published design with CV content preserved', 'Admin management workspace']
  },
  responsiveQA: {
    status: responsiveBrowserPassed ? 'PASS' : 'NOT_RUN_OR_INCOMPLETE',
    testedViewports: [390, 768, 1440],
    limitation: '320px, 430px, landscape phones and device-specific virtual keyboards still require additional testing.'
  },
  pdfRegression: {
    status: 'NOT_RUN',
    requiredFollowUp: 'Print representative single-page and multi-page CVs from each layout family in Chrome and Edge; inspect page breaks, overflow, images and fonts.'
  },
  productionEmailQA: {
    status: 'NOT_RUN',
    reason: 'No production SMTP credentials or recipient mailbox were supplied.'
  },
  dependencyAudit: {
    status: dependencyLock ? 'LOCKFILE_PRESENT_AUDIT_NOT_RUN' : 'NOT_RUN',
    reason: dependencyLock ? 'Lockfile is included but npm audit was not run.' : 'No package lockfile is included; registry access was unavailable during this build.'
  },
  productionDatabaseQA: {
    status: 'NOT_RUN',
    reason: 'The active store remains single-process JSON persistence; no staging database or multi-instance environment is included.'
  },
  independentSecurityReview: 'NOT_RUN: automated tests do not replace independent penetration testing or an operational security review.'
};

fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(`\nAutomated release gate (static + Node + current Chromium): ${report.status}`);
console.log(`Production certification: ${report.productionCertification}`);
console.log(`Integration/security tests: ${passedCount}/${testCount} passed`);
console.log(`Chromium assertions: ${browserReport?.assertionsPassed ?? 0}/${browserReport?.assertionsTotal ?? 0}`);
console.log(`JavaScript syntax files: ${javascriptFiles.length}`);
console.log(`Report: ${path.relative(ROOT, reportPath)}`);
if (tests.status !== 0 || !browserGatePassed) process.exit(tests.status || 1);
