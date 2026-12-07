from __future__ import annotations
import json, os, subprocess, tempfile, time, urllib.request, urllib.error, urllib.parse
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
BASE = 'http://127.0.0.1:18777'
TEMP = tempfile.mkdtemp(prefix='cvbuildr-26-browser-')
ENV = os.environ.copy()
ENV.update({
    'NODE_ENV': 'test', 'HOST': '127.0.0.1', 'PORT': '18777',
    'JWT_SECRET': 'cvbuildr-browser-test-secret-long-enough-2026',
    'PERSONAL_CV_OWNER_EMAIL': 'boufaiedmortadha7@gmail.com',
    'CVBUILDR_DATA_DIR': str(Path(TEMP) / 'db'),
    'CVBUILDR_TEST_MAIL_OUTBOX': str(Path(TEMP) / 'mail-outbox.jsonl'),
})
server = subprocess.Popen(['node', 'config/server.js'], cwd=ROOT, env=ENV, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
results = {'release': '2.6.1', 'mode': 'Chromium against real local HTTP server with loopback private-CV access', 'pages': {}, 'pageErrors': [], 'consoleErrors': [], 'assertions': []}

def check(name, condition, detail=None):
    results['assertions'].append({'name': name, 'passed': bool(condition), 'detail': detail})
    if not condition:
        raise AssertionError(f'{name} failed: {detail}')

def wait_server():
    start = time.time()
    while time.time() - start < 15:
        try:
            with urllib.request.urlopen(BASE + '/api/health', timeout=1) as response:
                if response.status == 200: return
        except Exception:
            time.sleep(.12)
    output = ''
    if server.stdout:
        try: output = server.stdout.read(2000)
        except Exception: pass
    raise RuntimeError('Server did not start: ' + output)

def proxy(route):
    req = route.request
    parsed = urllib.parse.urlsplit(req.url)
    url = BASE + (parsed.path or '/') + (('?' + parsed.query) if parsed.query else '')
    headers = {k: v for k, v in req.headers.items() if k.lower() not in ('host', 'content-length', 'accept-encoding', 'connection')}
    data = req.post_data_buffer if req.method not in ('GET', 'HEAD') else None
    request = urllib.request.Request(url, data=data, headers=headers, method=req.method)
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            body = response.read()
            response_headers = {k: v for k, v in response.headers.items() if k.lower() not in ('transfer-encoding', 'connection', 'content-encoding', 'date', 'server')}
            route.fulfill(status=response.status, headers=response_headers, body=body)
    except urllib.error.HTTPError as error:
        body = error.read()
        response_headers = {k: v for k, v in error.headers.items() if k.lower() not in ('transfer-encoding', 'connection', 'content-encoding', 'date', 'server')}
        route.fulfill(status=error.code, headers=response_headers, body=body)
    except Exception as error:
        results['consoleErrors'].append(f'proxy {req.method} {url}: {error}')
        route.fulfill(status=502, body=str(error))

try:
    wait_server()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, executable_path='/usr/bin/chromium', args=['--no-sandbox', '--disable-dev-shm-usage'])
        context = browser.new_context(viewport={'width': 1768, 'height': 1000}, device_scale_factor=1)
        page = context.new_page()
        page.route('**/*', proxy)
        page.on('pageerror', lambda error: results['pageErrors'].append(str(error)))
        page.on('console', lambda msg: results['consoleErrors'].append(msg.text) if msg.type == 'error' else None)
        page.goto(BASE + '/editor.html', wait_until='networkidle', timeout=30000)
        page.wait_for_function("document.querySelectorAll('#livePreview .paper.editor-paper').length > 0", timeout=20000)
        page.wait_for_timeout(600)

        desktop = page.evaluate('''() => {
          const stage=document.querySelector('.canvas-stage');
          const page=document.querySelector('#livePreview .paper.editor-paper');
          const wrap=document.querySelector('.canvas-page-wrap');
          const panel=document.querySelector('#studioPanel');
          const designTab=document.querySelector('#studioTabDesign');
          const itemTab=document.querySelector('#studioTabItems');
          const cards=[...document.querySelectorAll('#generatedDesignTiles .design-picker-tile')];
          const panelBox=panel.getBoundingClientRect();
          return {
            pageCount:document.querySelectorAll('#livePreview .paper.editor-paper').length,
            documentTitle:document.querySelector('#canvasStatus')?.textContent,
            selectorValue:document.querySelector('#cvSelector')?.value,
            selectedCvName:document.querySelector('#livePreview .cv-header h1')?.textContent || document.querySelector('#livePreview h1')?.textContent,
            activePanel:itemTab?.classList.contains('active')?'layers':designTab?.classList.contains('active')?'design':'other',
            layersRendered:!!document.querySelector('#itemsPanel .studio-layer-workspace'),
            layerRows:document.querySelectorAll('#itemsPanel .studio-layer-row').length,
            pageRows:document.querySelectorAll('#itemsPanel .studio-page-layer').length,
            gridColumns:getComputedStyle(document.querySelector('.studio-shell')).gridTemplateColumns,
            page:{width:Math.round(page.getBoundingClientRect().width),height:Math.round(page.getBoundingClientRect().height),right:Math.round(page.getBoundingClientRect().right),bottom:Math.round(page.getBoundingClientRect().bottom)},
            stage:{width:Math.round(stage.getBoundingClientRect().width),height:Math.round(stage.getBoundingClientRect().height),right:Math.round(stage.getBoundingClientRect().right),bottom:Math.round(stage.getBoundingClientRect().bottom)},
            zoom:getComputedStyle(document.querySelector('.studio-canvas')).getPropertyValue('--editor-zoom').trim(),
            designCardCount:cards.length,
            designCardsFit:cards.every(c=>c.getBoundingClientRect().right<=panelBox.right-2 && c.scrollWidth<=c.clientWidth+2),
            rightPanelVisible:document.querySelector('.studio-inspector').getBoundingClientRect().width>0,
            pageOverflow:document.documentElement.scrollWidth>document.documentElement.clientWidth
          };
        }''')
        results['pages']['studioDesktop'] = desktop
        check('Private owner CV loaded in local Studio', desktop['selectorValue'] == 'mortadha-fullstack' and 'MORTADHA' in (desktop['selectedCvName'] or '').upper(), desktop)
        check('Studio opens on Layers/Pages view', desktop['activePanel'] == 'layers' and desktop['layersRendered'] and desktop['layerRows'] >= 1, desktop)
        check('4-panel desktop workspace visible', desktop['rightPanelVisible'] and len(desktop['gridColumns'].split()) == 4, desktop['gridColumns'])
        check('A4 page fitted inside central canvas', desktop['page']['right'] <= desktop['stage']['right'] - 2 and desktop['page']['bottom'] <= desktop['stage']['bottom'] - 2, {'page':desktop['page'],'stage':desktop['stage'],'zoom':desktop['zoom']})
        check('Quick design cards are bounded', desktop['designCardsFit'], {'count':desktop['designCardCount']})
        check('No desktop horizontal overflow', not desktop['pageOverflow'], desktop)
        page.screenshot(path=str(ROOT / 'docs' / 'studio-desktop-2.6.1.png'), full_page=True)

        # Open Design to inspect compact rows and switch to Assets.
        page.locator('[data-studio-tab="design"]').click()
        page.wait_for_timeout(220)
        design_metrics = page.evaluate('''() => ({active:document.querySelector('#studioTabDesign').classList.contains('active'),cards:[...document.querySelectorAll('#generatedDesignTiles .design-picker-tile')].map(x=>({width:Math.round(x.getBoundingClientRect().width),height:Math.round(x.getBoundingClientRect().height),scrollWidth:x.scrollWidth,clientWidth:x.clientWidth,text:x.innerText.slice(0,70)})), panelWidth:Math.round(document.querySelector('.studio-panel').getBoundingClientRect().width),scrollWidth:document.documentElement.scrollWidth})''')
        results['pages']['studioDesignPicker'] = design_metrics
        check('Design picker renders named compact design rows', design_metrics['active'] and len(design_metrics['cards']) >= 1 and all(c['clientWidth'] >= c['scrollWidth']-2 for c in design_metrics['cards']), design_metrics)
        page.locator('[data-studio-tab="items"]').click()
        page.locator('[data-layer-view="assets"]').click()
        assets = page.evaluate("({active:document.querySelector('[data-layer-view=assets]').getAttribute('aria-selected'),cards:document.querySelectorAll('.studio-asset-card').length})")
        results['pages']['studioAssets'] = assets
        check('Assets tab opens and shows insertable blocks', assets['active'] == 'true' and assets['cards'] > 0, assets)
        page.locator('[data-layer-view="layers"]').click()

        # Selection and inspector alignment.
        first = page.locator('#livePreview [data-freeform-item]').first
        if first.count():
            first.click(position={'x': 20, 'y': 12}, force=True)
            page.wait_for_timeout(120)
        align_button = page.locator('[data-inspector-align="center"]')
        if align_button.count():
            align_button.click()
            page.wait_for_timeout(160)
        align = page.evaluate("({pressed:document.querySelector('[data-inspector-align=\"center\"]')?.getAttribute('aria-pressed'),selection:document.querySelector('#inspectorSelectionLabel')?.textContent})")
        results['pages']['inspector'] = align
        check('Inspector alignment control is interactive', align['pressed'] == 'true', align)

        # Mobile edit/preview. The same private CV must remain selected.
        mobile = context.new_page()
        mobile.set_viewport_size({'width':390,'height':844})
        mobile.route('**/*', proxy)
        mobile.on('pageerror', lambda error: results['pageErrors'].append(str(error)))
        mobile.on('console', lambda msg: results['consoleErrors'].append(msg.text) if msg.type == 'error' else None)
        mobile.goto(BASE + '/editor.html', wait_until='networkidle', timeout=30000)
        mobile.wait_for_function("document.querySelectorAll('#livePreview .paper.editor-paper').length > 0", timeout=20000)
        mobile.wait_for_timeout(350)
        edit = mobile.evaluate('''() => ({layoutMode:window.__activeCvMode || document.querySelector('#livePreview .paper.editor-paper')?.className, paperCount:document.querySelectorAll('#livePreview .paper.editor-paper').length, name:document.querySelector('#canvasStatus')?.textContent,editMode:document.body.classList.contains('studio-mobile-edit-mode'),panelVisible:getComputedStyle(document.querySelector('.studio-panel')).display!=='none',canvasHidden:getComputedStyle(document.querySelector('.studio-canvas')).display==='none',switchVisible:getComputedStyle(document.querySelector('.studio-mobile-switch')).display!=='none',overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth})''')
        results['pages']['mobileEdit'] = edit
        check('Mobile Edit view uses the owner CV and shows controls', 'Mortadha' in (edit['name'] or '') and edit['panelVisible'] and edit['canvasHidden'] and edit['switchVisible'] and edit['paperCount'] == desktop['pageCount'], edit)
        mobile.locator('[data-mobile-view="preview"]').click()
        mobile.wait_for_timeout(450)
        preview = mobile.evaluate('''() => {const p=document.querySelector('#livePreview .paper.editor-paper').getBoundingClientRect(),s=document.querySelector('.canvas-stage').getBoundingClientRect(),d=document.querySelector('.studio-bottom-utility').getBoundingClientRect();return {previewMode:document.body.classList.contains('studio-mobile-preview-mode'),paperCount:document.querySelectorAll('#livePreview .paper.editor-paper').length,pageCounter:document.getElementById('bottomPageCounter')?.textContent?.trim(),page:{width:Math.round(p.width),height:Math.round(p.height),left:Math.round(p.left),right:Math.round(p.right),top:Math.round(p.top),bottom:Math.round(p.bottom)},stage:{width:Math.round(s.width),height:Math.round(s.height),left:Math.round(s.left),right:Math.round(s.right),top:Math.round(s.top),bottom:Math.round(s.bottom)},dock:{top:Math.round(d.top),bottom:Math.round(d.bottom)},zoom:getComputedStyle(document.querySelector('.studio-canvas')).getPropertyValue('--editor-zoom').trim(),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth}}''')
        results['pages']['mobilePreview'] = preview
        check('Mobile Preview shows fitted A4 pages', preview['previewMode'] and preview['paperCount'] == desktop['pageCount'] and preview['pageCounter'] == f"1 / {preview['paperCount']}" and preview['page']['width'] <= preview['stage']['width']-8 and preview['page']['left']>=preview['stage']['left'] and preview['page']['right']<=preview['stage']['right'], preview)
        check('Mobile page and dock do not cause horizontal overflow', not preview['overflow'], preview)
        mobile.screenshot(path=str(ROOT / 'docs' / 'studio-mobile-2.6.1.png'), full_page=True)
        mobile.close()
        page.close()

        # Gallery, Review and Admin experiences in current release.
        gallery = context.new_page(); gallery.route('**/*', proxy)
        gallery.on('pageerror', lambda error: results['pageErrors'].append(str(error)))
        gallery.goto(BASE + '/design-gallery.html', wait_until='networkidle', timeout=30000); gallery.wait_for_timeout(250)
        gallery_data = gallery.evaluate("({cards:document.querySelectorAll('[data-gallery-preview]').length,compareControls:document.querySelectorAll('[data-gallery-compare]').length,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth})")
        results['pages']['gallery'] = gallery_data
        check('Gallery catalogue exposes previews and compare', gallery_data['cards'] > 0 and gallery_data['compareControls'] > 0 and not gallery_data['overflow'], gallery_data)
        gallery.screenshot(path=str(ROOT/'docs'/'gallery-desktop-2.6.1.png'), full_page=True); gallery.close()

        review = context.new_page(); review.route('**/*', proxy)
        review.on('pageerror', lambda error: results['pageErrors'].append(str(error)))
        review.goto(BASE + '/review.html', wait_until='networkidle', timeout=30000); review.wait_for_timeout(250)
        review_data = review.evaluate("({checkRows:document.querySelectorAll('.review-check-row').length,score:document.querySelector('#reviewScoreRing')?.innerText,disclaimer:document.body.innerText.includes('not a certified ATS score'),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth})")
        results['pages']['review'] = review_data
        check('Review page has checklist and honest scoring disclaimer', review_data['checkRows'] >= 10 and review_data['disclaimer'] and not review_data['overflow'], review_data)
        review.screenshot(path=str(ROOT/'docs'/'review-desktop-2.6.1.png'), full_page=True); review.close()

        admin = context.new_page(); admin.route('**/*', proxy)
        admin.add_init_script("sessionStorage.setItem('cvbuildr_access_token','qa'); sessionStorage.setItem('cvbuildr_auth_user',JSON.stringify({id:'qa-admin',name:'QA Admin',email:'qa-admin@example.test',role:'ADMIN'}));")
        admin.on('pageerror', lambda error: results['pageErrors'].append(str(error)))
        admin.goto(BASE + '/admin.html', wait_until='networkidle', timeout=30000); admin.wait_for_timeout(300)
        admin_data = admin.evaluate("({sidebar:!!document.querySelector('.admin-sidebar'),kpis:!!document.querySelector('#adminSummary'),cvList:!!document.querySelector('#adminCvList'),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth})")
        results['pages']['admin'] = admin_data
        check('Admin management dashboard has distinct navigation and CV list', admin_data['sidebar'] and admin_data['kpis'] and admin_data['cvList'] and not admin_data['overflow'], admin_data)
        admin.screenshot(path=str(ROOT/'docs'/'admin-desktop-2.6.1.png'), full_page=True); admin.close()

        browser.close()
finally:
    server.terminate()
    try: server.wait(timeout=4)
    except subprocess.TimeoutExpired: server.kill()
    try:
        if server.stdout: server.stdout.close()
    except Exception: pass

results['assertionsPassed'] = sum(1 for item in results['assertions'] if item['passed'])
results['assertionsTotal'] = len(results['assertions'])
results['status'] = 'PASS' if results['assertionsPassed']==results['assertionsTotal'] and not results['pageErrors'] and not results['consoleErrors'] else 'FAIL'
results['pageErrors'] = list(dict.fromkeys(results['pageErrors']))
results['consoleErrors'] = list(dict.fromkeys(results['consoleErrors']))
(ROOT/'docs'/'browser-acceptance-2.6.1.json').write_text(json.dumps(results,indent=2)+'\n',encoding='utf-8')
print(json.dumps(results,indent=2))
