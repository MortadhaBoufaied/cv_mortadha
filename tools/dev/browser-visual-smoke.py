"""In-memory Chromium UI smoke for CVBuildr 2.6.1.
Loads the shipped HTML/CSS/JS into Chromium and mocks only same-origin API responses.
Backend behavior is covered separately by the Node integration/security tests.
Requires Python Playwright and /usr/bin/chromium.
"""
from __future__ import annotations
import json
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / 'app' / 'public'
RELEASE_VERSION = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
LIBRARY = json.loads((ROOT / 'config/data/cv_library.json').read_text(encoding='utf-8'))
PERSONAL_CV = json.loads((ROOT / 'config/private/mortadha-personal-cv.json').read_text(encoding='utf-8'))
RESULT = {'release': RELEASE_VERSION, 'mode': 'real shipped HTML/CSS/JS with mocked same-origin API boundary', 'pages': {}, 'pageErrors': [], 'consoleErrors': []}
SCREENSHOT_DIR = ROOT / 'tmp' / 'browser-visual-smoke'
SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)


def build_html(name: str, user_role: str = 'USER') -> str:
    source = (PUBLIC / name).read_text(encoding='utf-8')
    css_files = []
    for match in re.finditer(r'<link\b([^>]*)>', source, re.I):
        attrs = match.group(1)
        if 'stylesheet' in attrs:
            url = re.search(r'\bhref=["\']([^"\']+)', attrs, re.I)
            if url:
                css_files.append(url.group(1).split('?')[0])
    scripts = []
    for match in re.finditer(r'<script\b([^>]*)>(.*?)</script>', source, re.I | re.S):
        url = re.search(r'\bsrc=["\']([^"\']+)', match.group(1), re.I)
        if url:
            scripts.append(url.group(1).split('?')[0])
    source = re.sub(r'<link\b[^>]*rel=["\']stylesheet["\'][^>]*>', '', source, flags=re.I)
    source = re.sub(r'<script\b[^>]*src=["\'][^"\']+["\'][^>]*>\s*</script>', '', source, flags=re.I)
    for asset in ('undo.svg', 'redo.svg'):
        asset_path = PUBLIC / 'assets' / asset
        if asset_path.exists():
            import base64
            data_uri = 'data:image/svg+xml;base64,' + base64.b64encode(asset_path.read_bytes()).decode('ascii')
            source = source.replace(f'src="assets/{asset}"', f'src="{data_uri}"')
    styles = '\n'.join((PUBLIC / path).read_text(encoding='utf-8') for path in css_files)
    script_text = '\n'.join((PUBLIC / path).read_text(encoding='utf-8') for path in scripts)
    user = {'id': 'qa-admin' if user_role == 'ADMIN' else 'qa-owner', 'name': 'QA Admin' if user_role == 'ADMIN' else 'Mortadha Boufaied', 'email': 'qa-admin@example.test' if user_role == 'ADMIN' else 'boufaiedmortadha7@gmail.com', 'role': user_role, 'signedIn': True}
    settings = {'templateColors': {}, 'platform': {'allowGuestSession': True}, 'designs': {'hiddenGeneratedDesignIds': []}}
    mock_template = r'''(() => {
      window.__fetchCalls = [];
      const user = __USER__;
      const library = __LIBRARY__;
      const settings = __SETTINGS__;
      const projects = [];
      const users = [user];
      const publishedDesigns = [{id: 'dsg_qa_default', name: 'Admin Product Lead', base: {kind: 'template', id: 'manuscript'}, colors: {primary: '#81425b', secondary: '#f5e8ed', dark: '#281923'}, styleSettings: {variant: 'colored', font: 'georgia'}, owner: 'admin', mine: user.role === 'ADMIN', canDelete: user.role === 'ADMIN'}];
      try { history.replaceState = () => {}; } catch (_) {}
      window.fetch = async (input, options = {}) => {
        const url = String(input), method = (options.method || 'GET').toUpperCase();
        window.__fetchCalls.push({url, method});
        let data = {}, status = 200;
        if (url.includes('/api/auth/refresh')) data = {user, accessToken: 'qa-access-token'};
        else if (url.includes('/api/auth/me')) data = {user};
        else if (url.includes('/api/me/personal-cv')) data = user.email === 'boufaiedmortadha7@gmail.com' ? {cv: __PERSONAL_CV__, visibility: 'private'} : (status = 404, data = {error: 'Not found.'});
        else if (url.includes('/api/settings')) data = {settings};
        else if (url.includes('/api/cv-library') || url.endsWith('/cv_library.json')) data = {library};
        else if (url.includes('/api/admin/summary')) data = {users: users.length, projects: projects.length, admins: 1, cvs: library.cvs.length, designs: (window.GENERATED_DESIGNS || []).length};
        else if (url.includes('/api/admin/users')) data = {users};
        else if (url.includes('/api/admin/settings')) data = {settings};
        else if (url.includes('/api/admin/cv-library')) data = {library};
        else if (url.includes('/api/admin/projects')) data = {projects};
        else if (url.includes('/api/projects')) data = {projects};
        else if (url.includes('/api/designs')) {
          if (method === 'GET') data = {designs: publishedDesigns};
          else if (method === 'POST') {
            const body = JSON.parse(options.body || '{}');
            const design = {id: 'dsg_qa_default', ...body, owner: 'admin', mine: true, canDelete: true, createdAt: new Date().toISOString()};
            publishedDesigns.unshift(design);
            data = {design}; status = 201;
          } else if (method === 'PUT') {
            const body = JSON.parse(options.body || '{}');
            Object.assign(publishedDesigns[0] || {}, body);
            data = {design: publishedDesigns[0] || {id: 'dsg_qa_default', ...body, owner: 'admin'}};
          } else if (method === 'DELETE') {
            publishedDesigns.splice(0, 1);
            data = {deleted: url.split('/').pop()};
          }
        }
        else if (url.includes('/api/auth/logout')) data = {ok: true};
        else if (url.includes('/api/')) data = {ok: true};
        return new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json'}});
      };
    })();'''
    mock = mock_template.replace('__USER__', json.dumps(user)).replace('__LIBRARY__', json.dumps(LIBRARY)).replace('__SETTINGS__', json.dumps(settings)).replace('__PERSONAL_CV__', json.dumps(PERSONAL_CV))
    csp = "default-src 'self'; script-src 'nonce-cvbuildr-test'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'"
    source = re.sub(r'<script(?![^>]*\bsrc=)([^>]*)>', r'<script nonce="cvbuildr-test"\1>', source, flags=re.I)
    source = source.replace('</head>', f'<meta http-equiv="Content-Security-Policy" content="{csp}"><style>{styles}</style></head>', 1)
    source = source.replace('</body>', f'<script nonce="cvbuildr-test">{mock}</script><script nonce="cvbuildr-test">{script_text}</script></body>', 1)
    return source


with sync_playwright() as p:
    browser_candidates = [
        Path('/usr/bin/chromium'),
        Path('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'),
        Path('C:/Program Files/Microsoft/Edge/Application/msedge.exe'),
        Path('C:/Program Files/Google/Chrome/Application/chrome.exe'),
    ]
    browser_executable = next((candidate for candidate in browser_candidates if candidate.exists()), None)
    browser = p.chromium.launch(headless=True, executable_path=str(browser_executable) if browser_executable else None, args=['--no-sandbox', '--disable-dev-shm-usage'])
    def open_page(name, width=1440, height=1000, role='USER'):
        page_context = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=1)
        page = page_context.new_page()
        page.set_default_timeout(12000)
        page.on('pageerror', lambda error: RESULT['pageErrors'].append(str(error)))
        page.on('console', lambda message: RESULT['consoleErrors'].append(message.text) if message.type == 'error' else None)
        page.set_content(build_html(name, role), wait_until='load')
        page.wait_for_timeout(900)
        return page

    # Desktop Studio: four-panel canvas, contextual controls in inspector, page fit.
    page = open_page('editor.html')
    page.wait_for_function("document.querySelectorAll('#livePreview .paper.editor-paper').length > 0")
    RESULT['pages']['studioDesktop'] = page.evaluate("""() => {
      const shell = document.querySelector('.studio-shell'), stage = document.querySelector('.canvas-stage');
      const inspector = document.querySelector('.studio-inspector'), bar = inspector.querySelector('.studio-stylebar');
      const ir = inspector.getBoundingClientRect(), br = bar.getBoundingClientRect();
      const sr = stage.getBoundingClientRect(), wr = document.querySelector('.canvas-page-wrap').getBoundingClientRect();
      const toolbar = document.querySelector('#canvasTypographyToolbar');
      const controls = bar.querySelector('.stylebar-controls');
      const controlsRect = controls.getBoundingClientRect();
      const nextRect = bar.nextElementSibling?.getBoundingClientRect();
      const contentFits = br.bottom >= controlsRect.bottom - 1 && (!nextRect || nextRect.top >= br.bottom - 1);
      return {layoutMode: activeCV?.layoutMode, papers: document.querySelectorAll('#livePreview .paper.editor-paper').length,
        grid: getComputedStyle(shell).gridTemplateColumns,
        inspectorVisible: ir.width > 0 && getComputedStyle(inspector).display !== 'none',
        stylebarPosition: getComputedStyle(bar).position,
        stylebarInsideInspector: br.left >= ir.left - 1 && br.right <= ir.right + 1,
        stylebarHeight: Math.round(br.height),
        controlsHeight: Math.round(controlsRect.height),
        stylebarContentFits: contentFits,
        contextualToolbarDocked: toolbar?.parentElement?.id === 'inspectorTypographyToolbarMount',
        selectionHiddenInitially: document.querySelectorAll('#livePreview .freeform-selected').length === 0,
        canvasFits: wr.right <= sr.right - 3 && wr.left >= sr.left + 3,
        zoom: getComputedStyle(document.querySelector('.studio-canvas')).getPropertyValue('--editor-zoom').trim(),
        zoomLabel: document.getElementById('bottomZoomValue')?.textContent?.trim(),
        pageCounter: document.getElementById('bottomPageCounter')?.textContent?.trim(),
        horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth};
    }""")
    initial_layers = page.evaluate("""() => ({selectedId:document.querySelector('#cvSelector')?.value, selectedName:document.querySelector('#livePreview h1')?.textContent?.trim(), layerWorkspace:!!document.querySelector('#itemsPanel .studio-layer-workspace'), layerRows:document.querySelectorAll('#itemsPanel .studio-layer-row').length, pages:document.querySelectorAll('#itemsPanel .studio-page-layer').length, designActive:document.querySelector('#studioTabDesign')?.classList.contains('active'), itemsActive:document.querySelector('#studioTabItems')?.classList.contains('active'), contentActive:document.querySelector('#studioTabContent')?.classList.contains('active')})""")
    owner_cv_id = initial_layers.pop('selectedId', '')
    owner_cv_name = initial_layers.pop('selectedName', '')
    initial_layers['privateStarterLoaded'] = owner_cv_id == 'mortadha-fullstack' and 'MORTADHA' in owner_cv_name.upper()
    RESULT['pages']['privatePersonalCv'] = initial_layers
    RESULT['pages']['studioDesktop']['editHelpVisible'] = page.locator('#studioTabContent .canvas-editing-hint').is_visible()
    RESULT['pages']['studioDesktop']['canvasHintVisible'] = page.locator('.studio-direct-edit-tip').is_visible()
    page.screenshot(path=str(SCREENSHOT_DIR / 'studio-desktop.png'), full_page=True)
    page.locator('[data-studio-tab="items"]').click()
    page.locator('#itemsPanel .studio-page-layer[data-page="1"]').wait_for(state='visible')
    RESULT['pages']['privatePersonalCv']['pages'] = page.locator('#itemsPanel .studio-page-layer').count()
    RESULT['pages']['privatePersonalCv']['layerRows'] = page.locator('#itemsPanel .studio-layer-row').count()
    page_two = page.locator('#itemsPanel .studio-page-layer[data-page="2"]')
    if page_two.count():
        page_two.click()
        page.wait_for_timeout(160)
    RESULT['pages']['templatePageTwo'] = page.evaluate("""() => ({counter:document.getElementById('bottomPageCounter')?.textContent?.trim(), activePage:document.querySelector('#itemsPanel .studio-page-layer.active strong')?.textContent?.trim(), layerLabels:[...document.querySelectorAll('#itemsPanel .studio-layer-row .studio-layer-label')].map(e=>e.textContent.trim()), pageButtons:document.querySelectorAll('#itemsPanel .studio-page-layer').length})""")
    page.locator('#itemsPanel .studio-page-layer[data-page="1"]').click()
    page.wait_for_timeout(120)
    RESULT['pages']['studioDesktop']['layoutToggleCount'] = page.locator('[data-layout-mode],#studioEditLayout,.mobile-dock-edit').count()
    item = page.locator('#livePreview [data-freeform-item]').first
    if item.count():
        box = item.bounding_box()
        item.click(position={'x': max(4, box['width'] - 5), 'y': max(4, box['height'] - 5)})
        selected_before = page.locator('#livePreview .freeform-selected').count()
        lock = page.locator('.block-toolbar [data-block-cmd="lock"]')
        page.wait_for_function("""() => {
          const toolbar = document.querySelector('.block-toolbar');
          const button = toolbar?.querySelector('[data-block-cmd="lock"]');
          return Boolean(toolbar && !toolbar.hidden && button && button.getBoundingClientRect().width > 0);
        }""")
        RESULT['pages']['studioDesktop']['lockActionVisible'] = lock.is_visible()
        RESULT['pages']['studioDesktop']['lockActionLabel'] = lock.inner_text().strip() if lock.is_visible() else ''
        RESULT['pages']['studioDesktop']['editActionAbsent'] = page.locator('.block-toolbar [data-block-cmd="edit"]').count() == 0
        if lock.is_visible():
            item_key = item.get_attribute('data-freeform-item')
            lock.click()
            page.wait_for_function("key => Boolean(activeCV.layout.items[key]?.locked)", arg=item_key)
            RESULT['pages']['studioDesktop']['lockWorks'] = page.evaluate("key => Boolean(activeCV.layout.items[key]?.locked)", item_key)
            page.locator('.block-toolbar [data-block-cmd="lock"]').click()
            page.wait_for_function("key => !activeCV.layout.items[key]?.locked", arg=item_key)
            RESULT['pages']['studioDesktop']['unlockWorks'] = page.evaluate("key => !activeCV.layout.items[key]?.locked", item_key)
        page.locator('[data-inspector-align="center"]').click()
        page.wait_for_timeout(160)
        RESULT['pages']['inspectorAlignment'] = {'selectedBefore': selected_before,
            'value': page.locator('#livePreview .freeform-selected').first.evaluate("el => el.style.getPropertyValue('--ff-align')") if page.locator('#livePreview .freeform-selected').count() else None,
            'buttonPressed': page.locator('[data-inspector-align="center"]').get_attribute('aria-pressed')}
        editable = page.locator('#livePreview [contenteditable="plaintext-only"]').first
        if editable.count():
            editable.click()
            page.wait_for_timeout(80)
            RESULT['pages']['studioDesktop']['directTextEditWorks'] = editable.evaluate("el => el === document.activeElement && el.isContentEditable")
    page.context.close()

    # Mobile: edit form and preview are separate views; properties open as a drawer.
    mobile = open_page('editor.html', 390, 844)
    mobile.wait_for_function("document.querySelector('#cvSelector')?.options.length > 0")
    RESULT['pages']['mobileEdit'] = mobile.evaluate("""() => ({layoutMode:activeCV?.layoutMode, privateStarterLoaded:activeCV?.id === 'mortadha-fullstack', editActive: document.body.classList.contains('studio-mobile-edit-mode'),
      panelVisible: getComputedStyle(document.querySelector('.studio-panel')).display !== 'none',
      canvasVisible: getComputedStyle(document.querySelector('.studio-canvas')).display !== 'none',
      inlineEditableCount: document.querySelectorAll('#livePreview [contenteditable="plaintext-only"]').length,
      switchVisible: getComputedStyle(document.querySelector('.studio-mobile-switch')).display !== 'none',
      switchLabels: [...document.querySelectorAll('.studio-mobile-switch button')].map(button => button.textContent.trim()),
      navWrap: getComputedStyle(document.querySelector('.studio-topbar nav')).flexWrap,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth})""")
    mobile.screenshot(path=str(SCREENSHOT_DIR / 'studio-mobile-edit.png'), full_page=True)
    mobile.locator('.studio-mobile-nav-toggle').click()
    mobile.wait_for_timeout(80)
    RESULT['pages']['mobileSiteNav'] = mobile.evaluate("""() => ({toggleVisible:getComputedStyle(document.querySelector('.studio-mobile-nav-toggle')).display !== 'none', expanded:document.querySelector('.studio-mobile-nav-toggle')?.getAttribute('aria-expanded'), menuVisible:getComputedStyle(document.getElementById('studioMainNav')).display !== 'none'})""")
    mobile.keyboard.press('Escape')
    RESULT['pages']['mobileSiteNav']['escapeCloses'] = mobile.locator('.studio-mobile-nav-toggle').get_attribute('aria-expanded') == 'false'
    mobile.locator('[data-action="show-pages-panel"]').click()
    mobile.wait_for_timeout(100)
    RESULT['pages']['mobileLayers'] = mobile.evaluate("""() => ({drawerOpen: document.body.classList.contains('studio-mobile-layers-open'),
      panelVisible: getComputedStyle(document.querySelector('.studio-panel')).display !== 'none',
      scrimVisible: !document.querySelector('.studio-layers-scrim').hidden})""")
    mobile.locator('.studio-mobile-panel-close').click()
    mobile.wait_for_timeout(100)
    RESULT['pages']['mobileLayers']['closeWorks'] = not mobile.evaluate("document.body.classList.contains('studio-mobile-layers-open')")
    mobile.locator('[data-mobile-view="preview"]').click()
    mobile.wait_for_timeout(160)
    RESULT['pages']['mobilePreview'] = mobile.evaluate("""() => ({previewActive: document.body.classList.contains('studio-mobile-preview-mode'),
      layoutMode: activeCV?.layoutMode, paperCount: document.querySelectorAll('#livePreview .paper.editor-paper').length,
      paperWidth: Math.round(document.querySelector('#livePreview .paper.editor-paper')?.getBoundingClientRect().width || 0),
      pageWrapWidth: Math.round(document.querySelector('.canvas-page-wrap')?.getBoundingClientRect().width || 0),
      stageWidth: Math.round(document.querySelector('.canvas-stage')?.getBoundingClientRect().width || 0),
      zoom: getComputedStyle(document.querySelector('.studio-canvas')).getPropertyValue('--editor-zoom').trim(),
      zoomLabel: document.getElementById('bottomZoomValue')?.textContent?.trim(),
      pageCounter: document.getElementById('bottomPageCounter')?.textContent?.trim(),
      pageLayerButtons: document.querySelectorAll('#itemsPanel .studio-page-layer').length,
      dockVisible: getComputedStyle(document.querySelector('.studio-mobile-dock')).display !== 'none',
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth})""")
    mobile.screenshot(path=str(SCREENSHOT_DIR / 'studio-mobile.png'), full_page=True)
    mobile.locator('.studio-mobile-dock [data-inspector-open]').click()
    mobile.wait_for_timeout(240)
    RESULT['pages']['mobileInspector'] = mobile.evaluate("""() => ({inspectorOpen: document.body.classList.contains('studio-inspector-open'),
      inspectorLeft: Math.round(document.querySelector('.studio-inspector').getBoundingClientRect().left),
      scrimVisible: !document.querySelector('.studio-inspector-scrim').hidden,
      dockVisible: getComputedStyle(document.querySelector('.studio-mobile-dock')).display !== 'none'})""")
    mobile.locator('.inspector-close-mobile').click()
    mobile.wait_for_timeout(120)
    RESULT['pages']['mobileInspector']['closeWorks'] = not mobile.evaluate("document.body.classList.contains('studio-inspector-open')")
    mobile.context.close()

    # Regular users can apply an admin-published default while keeping their CV content.
    public_preset = open_page('editor.html', role='USER')
    public_preset.locator('[data-studio-tab="design"]').click()
    public_preset.wait_for_selector('#generatedDesignTiles [data-saved-design="dsg_qa_default"]')
    original_name = public_preset.evaluate('activeCV.basics.name')
    public_preset.locator('#generatedDesignTiles [data-saved-design="dsg_qa_default"]').click()
    public_preset.wait_for_function("activeCV?.template === 'manuscript'")
    RESULT['pages']['publicAdminDesign'] = {
        'visibleToUser': public_preset.locator('#generatedDesignTiles [data-saved-design="dsg_qa_default"]').count() == 1,
        'appliesToCurrentCV': public_preset.evaluate("activeCV?.template === 'manuscript'"),
        'contentPreserved': public_preset.evaluate('activeCV.basics.name') == original_name
    }
    public_preset.context.close()

    # Gallery: unique tokens, preview dialog, and compare two different designs.
    gallery = open_page('design-gallery.html')
    gallery.locator('#generatedDesignGrid .generated-card').first.wait_for()
    tokens = gallery.locator('#generatedDesignGrid [data-gallery-compare]').evaluate_all('els => els.map(el => el.dataset.galleryCompare)')
    gallery.screenshot(path=str(SCREENSHOT_DIR / 'gallery-desktop.png'), full_page=True)
    gallery.locator('#generatedDesignGrid [data-gallery-preview]').first.click()
    preview_open = gallery.locator('#designPreviewDialog').evaluate('el => el.open')
    gallery.locator('[data-close-gallery-dialog]').first.click()
    compare = gallery.locator('#generatedDesignGrid [data-gallery-compare]')
    compare.nth(0).click()
    compare.nth(1).click()
    gallery.locator('#openGalleryCompare').click()
    RESULT['pages']['gallery'] = {'cards': gallery.locator('#generatedDesignGrid .generated-card').count(),
        'tokensUnique': len(tokens) == len(set(tokens)), 'previewOpens': preview_open,
        'adminOwnedCards': gallery.locator('#generatedDesignGrid .generated-card').evaluate_all('cards => cards.length > 0 && cards.every(card => card.innerText.toLowerCase().includes("created by admin"))'),
        'comparisonCards': gallery.locator('#designCompareContent .gallery-compare-item').count(),
        'duplicateFavoriteShelfRemoved': gallery.locator('#favoriteDesignGrid').count() == 0,
        'quickLauncherHidden': gallery.locator('.stitch-command-button').count() == 0 or not gallery.locator('.stitch-command-button').is_visible()}
    gallery.context.close()

    # Review: quality checklist, red-flag tab, and job phrase comparison.
    review = open_page('review.html')
    RESULT['pages']['review'] = review.evaluate(r"""() => {
      const description = document.getElementById('reviewScoreDescription').textContent;
      const match = description.match(/(\d+) of (\d+) individual checks passed/i);
      const passed = Number(document.getElementById('reviewPassedCount').textContent || 0);
      const attention = Number(document.getElementById('reviewAttentionCount').textContent || 0);
      const improve = Number(document.getElementById('reviewImproveCount').textContent || 0);
      return {visibleChecks: document.querySelectorAll('#reviewChecks .review-check-row').length,
        tabs: document.querySelectorAll('[data-review-tab]').length,
        disclaimer: document.querySelectorAll('.review-truth-note').length >= 1,
        score: document.getElementById('reviewScore').textContent,
        totalChecks: match ? Number(match[2]) : 0,
        passedChecks: passed, attentionChecks: attention, improveChecks: improve,
        countsConsistent: Boolean(match) && Number(match[2]) === passed + attention + improve};
    }""")
    review.screenshot(path=str(SCREENSHOT_DIR / 'review-desktop.png'), full_page=True)
    RESULT['pages']['review']['quickLauncherHidden'] = review.locator('.stitch-command-button').count() == 0 or not review.locator('.stitch-command-button').is_visible()
    review.locator('[data-review-tab="redflags"]').click()
    RESULT['pages']['review']['redFlagChecks'] = review.locator('#reviewChecks .review-check-row').count()
    review.locator('#jobDescriptionInput').fill('Java Spring Boot SQL Docker developer role')
    review.locator('#runJobMatch').click()
    RESULT['pages']['review']['phraseComparisonResponded'] = bool(review.locator('#jobMatchStatus').inner_text().strip())
    review.context.close()

    # Admin: independent admin fixture with user/project rows and visual CV management.
    admin = open_page('admin.html', role='ADMIN')
    admin.wait_for_function("document.querySelector('#adminUsers')?.children.length > 0")
    designCreateHref = admin.locator('#adminCreateDefaultDesign').get_attribute('href') or ''
    catalogueCount = admin.locator('#adminGeneratedDesignList .admin-design-row').count()
    ownershipLabel = admin.locator('#adminBuiltInDesignCount').inner_text()
    admin.locator('#adminPublishedDesignSearch').fill('Admin Product Lead')
    publishedRow = admin.locator('.admin-published-design-row').filter(has_text='Admin Product Lead')
    editHref = publishedRow.locator('a').get_attribute('href') or ''
    publishedSearchWorks = publishedRow.count() == 1
    admin.locator('#adminPublishedDesignSearch').fill('missing qa design')
    publishedSearchClears = admin.locator('.admin-published-design-row').count() == 0
    admin.locator('#adminPublishedDesignSearch').fill('')
    RESULT['pages']['admin'] = {'sidebarVisible': admin.locator('.admin-sidebar').is_visible(),
        'userSearch': admin.locator('#adminUserSearch').count() == 1, 'projectSearch': admin.locator('#adminProjectSearch').count() == 1,
        'cvManager': admin.locator('#adminCvList').count() == 1, 'kpiContainer': admin.locator('#adminSummary').count() == 1,
        'designBuilder': 'createDefaultDesign=1' in designCreateHref,
        'designOptions': catalogueCount,
        'createDesignInStudio': 'editor.html?' in designCreateHref and 'createDefaultDesign=1' in designCreateHref,
        'publishedSearchWorks': publishedSearchWorks and publishedSearchClears,
        'editPublishedDesignLink': 'adminDesign=dsg_qa_default' in editHref,
        'staticCatalogOwnership': ownershipLabel.startswith('59 catalogue designs · Created by admin')
            and admin.evaluate("window.GENERATED_DESIGNS.every(design => design.ownerRole === 'ADMIN' && design.createdBy === 'admin')")
            and catalogueCount == 50
            and all('Created by admin' in row.inner_text() for row in admin.locator('#adminGeneratedDesignList .admin-design-row').all()),
        'userRows': admin.locator('#adminUsers tr').count(),
        'quickLauncherHidden': admin.locator('.stitch-command-button').count() == 0 or not admin.locator('.stitch-command-button').is_visible()}
    admin.screenshot(path=str(SCREENSHOT_DIR / 'admin-desktop.png'), full_page=True)
    admin.context.close()

    # Responsive regression: gallery, review and admin at narrow phone widths; Studio at tablet width.
    responsive = {}
    for name in ('design-gallery.html', 'review.html', 'admin.html'):
        role = 'ADMIN' if name == 'admin.html' else 'USER'
        view = open_page(name, 390, 844, role)
        responsive[name] = view.evaluate("""() => ({width: innerWidth, documentWidth: document.documentElement.scrollWidth,
          noHorizontalOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          quickLauncherHidden: !document.querySelector('.stitch-command-button') || getComputedStyle(document.querySelector('.stitch-command-button')).display === 'none'})""")
        view.close()
    tablet = open_page('editor.html', 768, 1024)
    tablet.locator('[data-mobile-view="preview"]').click()
    tablet.wait_for_timeout(180)
    responsive['studio-768'] = tablet.evaluate("""() => ({width: innerWidth, noHorizontalOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      pageWrapWidth: Math.round(document.querySelector('.canvas-page-wrap').getBoundingClientRect().width),
      stageWidth: Math.round(document.querySelector('.canvas-stage').getBoundingClientRect().width),
      pageFits: document.querySelector('.canvas-page-wrap').getBoundingClientRect().width <= document.querySelector('.canvas-stage').getBoundingClientRect().width + 2})""")
    tablet.context.close()
    RESULT['pages']['responsive'] = responsive

    RESULT['pageErrors'] = list(dict.fromkeys(RESULT['pageErrors']))
    RESULT['consoleErrors'] = list(dict.fromkeys(RESULT['consoleErrors']))
    browser.close()

checks = [
    RESULT['pages'].get('privatePersonalCv', {}).get('privateStarterLoaded'),
    RESULT['pages'].get('privatePersonalCv', {}).get('layerWorkspace'),
    RESULT['pages'].get('privatePersonalCv', {}).get('layerRows', 0) > 0,
    RESULT['pages'].get('privatePersonalCv', {}).get('pages', 0) > 0,
    (RESULT['pages'].get('privatePersonalCv', {}).get('itemsActive') or RESULT['pages'].get('privatePersonalCv', {}).get('contentActive')) and not RESULT['pages'].get('privatePersonalCv', {}).get('designActive'),
    RESULT['pages'].get('studioDesktop', {}).get('inspectorVisible'),
    RESULT['pages'].get('studioDesktop', {}).get('stylebarPosition') == 'static',
    RESULT['pages'].get('studioDesktop', {}).get('stylebarInsideInspector'),
    RESULT['pages'].get('studioDesktop', {}).get('stylebarContentFits'),
    RESULT['pages'].get('studioDesktop', {}).get('contextualToolbarDocked'),
    RESULT['pages'].get('studioDesktop', {}).get('layoutMode') == 'freeform',
    RESULT['pages'].get('studioDesktop', {}).get('layoutToggleCount') == 0,
    RESULT['pages'].get('studioDesktop', {}).get('editHelpVisible'),
    RESULT['pages'].get('studioDesktop', {}).get('canvasHintVisible'),
    RESULT['pages'].get('studioDesktop', {}).get('selectionHiddenInitially'),
    RESULT['pages'].get('studioDesktop', {}).get('lockActionVisible'),
    RESULT['pages'].get('studioDesktop', {}).get('lockActionLabel') == 'Lock',
    RESULT['pages'].get('studioDesktop', {}).get('editActionAbsent'),
    RESULT['pages'].get('studioDesktop', {}).get('lockWorks'),
    RESULT['pages'].get('studioDesktop', {}).get('unlockWorks'),
    RESULT['pages'].get('studioDesktop', {}).get('directTextEditWorks'),
    RESULT['pages'].get('studioDesktop', {}).get('canvasFits'),
    RESULT['pages'].get('studioDesktop', {}).get('zoomLabel') == f"{round(float(RESULT['pages']['studioDesktop']['zoom']) * 100)}%",
    RESULT['pages'].get('publicAdminDesign', {}).get('visibleToUser'),
    RESULT['pages'].get('publicAdminDesign', {}).get('appliesToCurrentCV'),
    RESULT['pages'].get('publicAdminDesign', {}).get('contentPreserved'),
    RESULT['pages'].get('privatePersonalCv', {}).get('pages') == RESULT['pages'].get('studioDesktop', {}).get('papers'),
    RESULT['pages'].get('templatePageTwo', {}).get('counter') == '2 / 2' and RESULT['pages'].get('templatePageTwo', {}).get('activePage') == 'Page 2' and any(any(section in label for section in ('Education', 'Projects', 'Formation', 'Projets')) for label in RESULT['pages'].get('templatePageTwo', {}).get('layerLabels', [])),
    not RESULT['pages'].get('studioDesktop', {}).get('horizontalOverflow', True),
    RESULT['pages'].get('inspectorAlignment', {}).get('selectedBefore', 0) > 0,
    RESULT['pages'].get('inspectorAlignment', {}).get('value') == 'center',
    RESULT['pages'].get('mobileEdit', {}).get('canvasVisible'),
    RESULT['pages'].get('mobileEdit', {}).get('inlineEditableCount', 0) > 0,
    RESULT['pages'].get('mobileEdit', {}).get('switchVisible'),
    RESULT['pages'].get('mobileEdit', {}).get('switchLabels', [])[0] == 'Content',
    RESULT['pages'].get('mobileSiteNav', {}).get('toggleVisible'),
    RESULT['pages'].get('mobileSiteNav', {}).get('menuVisible'),
    RESULT['pages'].get('mobileSiteNav', {}).get('escapeCloses'),
    RESULT['pages'].get('mobileLayers', {}).get('drawerOpen'),
    RESULT['pages'].get('mobileLayers', {}).get('closeWorks'),
    RESULT['pages'].get('mobilePreview', {}).get('previewActive'),
    RESULT['pages'].get('mobilePreview', {}).get('paperCount', 0) > 0,
    RESULT['pages'].get('mobilePreview', {}).get('layoutMode') == 'freeform' and RESULT['pages'].get('mobilePreview', {}).get('paperCount') == RESULT['pages'].get('studioDesktop', {}).get('papers'),
    RESULT['pages'].get('mobilePreview', {}).get('paperCount') == RESULT['pages'].get('studioDesktop', {}).get('papers'),
    RESULT['pages'].get('mobilePreview', {}).get('pageCounter') == f"1 / {RESULT['pages']['mobilePreview']['paperCount']}",
    RESULT['pages'].get('mobilePreview', {}).get('pageWrapWidth', 9999) <= RESULT['pages'].get('mobilePreview', {}).get('stageWidth', 0) + 2,
    RESULT['pages'].get('mobileInspector', {}).get('inspectorOpen'),
    RESULT['pages'].get('mobileInspector', {}).get('closeWorks'),
    RESULT['pages'].get('gallery', {}).get('previewOpens'),
    RESULT['pages'].get('gallery', {}).get('tokensUnique'),
    RESULT['pages'].get('gallery', {}).get('adminOwnedCards'),
    RESULT['pages'].get('gallery', {}).get('comparisonCards') == 2,
    RESULT['pages'].get('gallery', {}).get('duplicateFavoriteShelfRemoved'),
    RESULT['pages'].get('gallery', {}).get('quickLauncherHidden'),
    RESULT['pages'].get('review', {}).get('visibleChecks', 0) > 0,
    RESULT['pages'].get('review', {}).get('phraseComparisonResponded'),
    RESULT['pages'].get('review', {}).get('quickLauncherHidden'),
    RESULT['pages'].get('review', {}).get('countsConsistent'),
    RESULT['pages'].get('admin', {}).get('sidebarVisible'),
    RESULT['pages'].get('admin', {}).get('userRows', 0) > 0,
    RESULT['pages'].get('admin', {}).get('designBuilder'),
    RESULT['pages'].get('admin', {}).get('designOptions', 0) == 50,
    RESULT['pages'].get('admin', {}).get('createDesignInStudio'),
    RESULT['pages'].get('admin', {}).get('publishedSearchWorks'),
    RESULT['pages'].get('admin', {}).get('editPublishedDesignLink'),
    RESULT['pages'].get('admin', {}).get('staticCatalogOwnership'),
    RESULT['pages'].get('admin', {}).get('quickLauncherHidden'),
    all(RESULT['pages'].get('responsive', {}).get(name, {}).get('noHorizontalOverflow', False) for name in ('design-gallery.html', 'review.html', 'admin.html')),
    RESULT['pages'].get('responsive', {}).get('studio-768', {}).get('pageFits'),
    not RESULT['pageErrors'],
    not RESULT['consoleErrors']
]
RESULT['assertionsPassed'] = sum(bool(check) for check in checks)
RESULT['assertionsTotal'] = len(checks)
RESULT['failedAssertionIndices'] = [index + 1 for index, check in enumerate(checks) if not check]
RESULT['status'] = 'PASS' if all(checks) else 'FAIL'
(ROOT / f'docs/browser-visual-smoke-{RELEASE_VERSION}.json').write_text(json.dumps(RESULT, indent=2) + '\n', encoding='utf-8')
print(json.dumps(RESULT, indent=2))
if RESULT['status'] != 'PASS':
    raise SystemExit(1)
