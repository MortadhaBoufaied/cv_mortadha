/* CVBuildr 2.7 — Studio components: top action bar, sidebar header, bottom zoom/page bar. */
(function () {
  'use strict';
  const $ = (sel, root = document) => root.querySelector(sel);

  /* ---------- Bottom bar: zoom −/+ and fit ---------- */
  function currentZoom() {
    const slider = $('#bottomZoomSlider');
    return Number(slider?.value) || 100;
  }
  function applyZoom(value) {
    const slider = $('#bottomZoomSlider');
    if (!slider) return;
    const next = Math.max(30, Math.min(150, Math.round(value / 5) * 5));
    slider.value = String(next);
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  }
  document.addEventListener('click', (event) => {
    const step = event.target.closest('[data-zoom-step]');
    if (step) {
      event.preventDefault();
      applyZoom(currentZoom() + Number(step.dataset.zoomStep || 0));
      return;
    }
    if (event.target.closest('[data-zoom-fit]')) {
      event.preventDefault();
      try {
        // Re-enable automatic fitting, then fit the A4 page to the visible stage.
        if (typeof studioZoomWasManuallySet !== 'undefined') studioZoomWasManuallySet = false; // eslint-disable-line no-undef
        if (typeof fitCanvasToStage === 'function') fitCanvasToStage(); // eslint-disable-line no-undef
        if (typeof syncBottomUtility === 'function') syncBottomUtility(); // eslint-disable-line no-undef
      } catch (_) { applyZoom(60); }
    }
  });

  /* ---------- Sidebar: panel header follows the selected rail section ---------- */
  const kicker = $('#studioPanelKicker');
  function syncKicker() {
    const active = document.querySelector('.rail-button[aria-pressed="true"] small');
    if (kicker && active) kicker.textContent = active.textContent.trim();
  }
  const rail = $('.studio-rail-nav');
  if (rail) {
    new MutationObserver(syncKicker).observe(rail, { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
  }

  /* ---------- Top bar: save state chip mirrors the draft status ---------- */
  const chip = $('#studioSaveChip');
  const saveState = $('#saveState');
  function syncChip() {
    if (!chip || !saveState) return;
    const text = saveState.textContent.trim();
    const saved = /saved|published/i.test(text) && !/not saved|unsaved/i.test(text);
    const session = /session|guest|temporary|browser/i.test(text);
    chip.textContent = saved && !session ? 'Saved' : session ? 'Guest draft' : (text || 'Not saved');
    chip.dataset.state = saved && !session ? 'saved' : session ? 'session' : 'idle';
    chip.title = text;
  }
  if (saveState) new MutationObserver(syncChip).observe(saveState, { childList: true, characterData: true, subtree: true });


  /* ---------- Layers panel: refresh when pagination changes the page count ---------- */
  const pageCounter = $('#bottomPageCounter');
  let lastTotal = '';
  if (pageCounter) {
    new MutationObserver(() => {
      const total = (pageCounter.textContent.split('/')[1] || '').trim();
      if (!total || total === lastTotal) return;
      lastTotal = total;
      const layersOpen = document.querySelector('.rail-button[data-studio-tab="items"][aria-pressed="true"]');
      try { if (layersOpen && typeof renderItemManagerPanel === 'function') renderItemManagerPanel(); } catch (_) { /* optional */ } // eslint-disable-line no-undef
    }).observe(pageCounter, { childList: true, characterData: true, subtree: true });
  }


  /* ---------- Canvas: prevent overlapping blocks in template layouts ----------
     Template layouts place blocks at fixed heights. When a design renders a block
     taller than planned (e.g. larger skill chips), the next block would overlap it.
     After each render we measure real heights and push overlapped blocks down.
     Hand-placed (free layout) pages are left untouched. */
  const PX_TO_MM = 25.4 / 96;
  // Blocks the person moved or resized by hand (or added themselves) are pinned: never moved automatically.
  function pinnedKeys() {
    try {
      const items = (getFreeformLayout(activeCV) || {}).items || {}; // eslint-disable-line no-undef
      return new Set(Object.entries(items).filter(([, it]) => it && (it.userMoved || it.userSized || it.custom || it.locked)).map(([k]) => k));
    } catch (_) { return new Set(); }
  }
  const BOTTOM_MARGIN_MM = 8;
  function stackColumns(items, gapFactor) {
    const sameColumn = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5;
    items.forEach((item, index) => {
      if (item.pinned) { item.newY = item.y; item.newH = item.h; return; }
      item.newH = Math.max(item.contentH, 4);
      const above = items.slice(0, index).filter((prev) => sameColumn(prev, item));
      item.newY = above.length
        ? Math.max(...above.map((prev) => {
          const designGap = Math.min(12, Math.max(2, item.y - (prev.y + prev.h)));
          return prev.newY + prev.newH + 2 + (designGap - 2) * gapFactor;
        }))
        : item.y;
    });
    return Math.max(...items.map((it) => it.newY + it.newH));
  }
  function flagOverflow(page, overflowing) {
    page.classList.toggle('page-overflows', Boolean(overflowing));
  }
  function syncOverflowChip() {
    const bar = $('.studio-bottom-utility');
    if (!bar) return;
    let chip = $('#pageOverflowChip');
    const pages = [...document.querySelectorAll('#livePreview .paper.editor-paper')];
    const bad = pages.map((p, i) => (p.classList.contains('page-overflows') ? i + 1 : 0)).filter(Boolean);
    if (!bad.length) { chip?.remove(); return; }
    if (!chip) {
      chip = document.createElement('span');
      chip.id = 'pageOverflowChip';
      chip.className = 'page-overflow-chip';
      chip.setAttribute('role', 'status');
      bar.prepend(chip);
    }
    chip.textContent = `Page ${bad.join(', ')} is too long`;
    chip.title = 'Text runs past the bottom of the page and would be cut off in the PDF. Shorten a section, hide one in Layers, or choose a more compact design.';
  }
  function repairOverlaps() {
    const pinned = pinnedKeys();
    document.querySelectorAll('#livePreview .paper.editor-paper').forEach((page) => {
      const pageHeightMm = page.offsetHeight * PX_TO_MM;
      const items = [...page.querySelectorAll(':scope .freeform-item')].map((node) => {
        const style = node.style;
        const content = node.querySelector('.freeform-item-content') || node;
        return {
          node,
          x: parseFloat(style.getPropertyValue('--ff-x')) || 0,
          y: parseFloat(style.getPropertyValue('--ff-y')) || 0,
          w: parseFloat(style.getPropertyValue('--ff-w')) || 0,
          h: parseFloat(style.getPropertyValue('--ff-h')) || 0,
          contentH: content.scrollHeight * PX_TO_MM,
          pinned: pinned.has(node.dataset.freeformItem)
        };
      }).filter((it) => it.w > 0 && it.h > 0).sort((a, b) => a.y - b.y);
      if (!items.length) return;
      const sameColumn = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5;
      const overlaps = items.some((a, i) => items.slice(i + 1).some((b) => sameColumn(a, b) && a.y + Math.max(a.h, a.contentH) > b.y + 0.5));
      const offPage = items.some((it) => it.y + it.contentH > pageHeightMm);
      if (!overlaps && !offPage) { flagOverflow(page, false); return; } // the design already fits
      // Keep the design's gaps if possible; otherwise tighten them (down to 2 mm) to fit the page.
      const limit = pageHeightMm - BOTTOM_MARGIN_MM;
      let factor = 1;
      while (factor > 0 && stackColumns(items, factor) > limit) factor = Math.round((factor - 0.1) * 10) / 10;
      const bottom = stackColumns(items, Math.max(0, factor));
      items.filter((item) => !item.pinned).forEach((item) => {
        item.node.style.setProperty('--ff-y', String(item.newY));
        item.node.style.setProperty('--ff-h', String(item.newH));
      });
      flagOverflow(page, bottom > pageHeightMm - 1);
    });
  }
  window.cvbuildrRepairLayout = () => { repairOverlaps(); syncOverflowChip(); };
  let repairQueued = false;
  const livePreview = $('#livePreview');
  if (livePreview) {
    new MutationObserver(() => {
      if (repairQueued) return;
      repairQueued = true;
      setTimeout(() => { repairQueued = false; try { repairOverlaps(); syncOverflowChip(); } catch (error) { console.warn('Layout repair failed', error); } }, 40);
    }).observe(livePreview, { childList: true, subtree: true });
  }

  function init() {
    // Open on the Content section: it is what people come to the Studio for.
    setTimeout(() => {
      try { if (typeof setStudioTab === 'function') setStudioTab('content'); } catch (_) { /* optional */ } // eslint-disable-line no-undef
      syncKicker();
      syncChip();
      repairOverlaps();
      syncOverflowChip();
    }, 0);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

/* ---------- Content panel: collapsible form sections ---------- */
(function () {
  'use strict';
  const editor = document.getElementById('dynamicEditor');
  if (!editor) return;
  const open = new Set(['blockBasics']);
  function apply() {
    editor.querySelectorAll(':scope > .editor-block').forEach((block) => {
      if (block.id === 'blockLayout') return;
      const toggle = block.querySelector(':scope > .editor-block-title > h2 > .editor-section-toggle');
      const content = block.querySelector(':scope > .editor-block-content');
      if (!toggle || !content) return;
      const isOpen = open.has(block.id);
      block.classList.toggle('is-collapsed', !isOpen);
      toggle.setAttribute('aria-expanded', String(isOpen));
      content.hidden = !isOpen;
    });
  }
  function toggle(block) {
    if (!block?.id) return;
    if (open.has(block.id)) open.delete(block.id); else open.add(block.id);
    apply();
  }
  editor.addEventListener('click', (event) => {
    const button = event.target.closest('.editor-section-toggle');
    if (!button || !editor.contains(button)) return;
    toggle(button.closest('.editor-block'));
  });
  // A link such as review.html → editor.html#blockExperience opens that section.
  const hash = (location.hash || '').replace('#', '');
  if (/^block[A-Z]/.test(hash)) open.add(hash);
  // The editor re-renders its sections often: keep the open/closed state.
  new MutationObserver(apply).observe(editor, { childList: true });
  // Lets the canvas open a section when you click a block on the page.
  window.cvbuildrOpenFormSection = (id) => {
    if (!id) return;
    const target = document.getElementById(id);
    const block = target?.closest('.editor-block');
    if (!block || !editor.contains(block)) return;
    open.add(block.id);
    apply();
  };
  apply();
})();

/* ---------- Canvas: fit the page to the available WIDTH (readable text), capped at 100% ---------- */
(function () {
  'use strict';
  if (typeof fitCanvasToStage !== 'function') return; // eslint-disable-line no-undef
  // eslint-disable-next-line no-global-assign, no-undef
  fitCanvasToStage = function () {
    try { if (studioZoomWasManuallySet) return; } catch (_) { /* optional */ } // eslint-disable-line no-undef
    const stage = document.querySelector('.canvas-stage');
    if (!stage) return;
    const styles = getComputedStyle(stage);
    const paddingX = (parseFloat(styles.paddingLeft) || 0) + (parseFloat(styles.paddingRight) || 0);
    const available = Math.max(220, stage.clientWidth - paddingX - 32);
    const pageWidth = 210 * 96 / 25.4;
    const percent = Math.max(30, Math.min(100, Math.floor((available / pageWidth) * 100 / 5) * 5));
    setZoom(percent, { autoFit: true }); // eslint-disable-line no-undef
  };
  window.addEventListener('load', () => setTimeout(() => { try { fitCanvasToStage(); syncBottomUtility(); } catch (_) { /* optional */ } }, 50)); // eslint-disable-line no-undef
})();

/* ---------- Form: after "Add …", move focus to the new entry's first empty field ---------- */
(function () {
  'use strict';
  const editor = document.getElementById('dynamicEditor');
  if (!editor) return;
  editor.addEventListener('click', (event) => {
    const add = event.target.closest('button[data-action^="add-"]');
    if (!add) return;
    const blockId = add.closest('.editor-block')?.id;
    setTimeout(() => {
      const block = blockId && document.getElementById(blockId);
      const fields = block ? [...block.querySelectorAll('input:not([type="hidden"]), textarea')].filter((f) => !f.value) : [];
      const target = fields[0];
      if (target) { target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    }, 350);
  });
})();

/* Design list: one stable list of every design, loaded in batches.
   Picking a design only moves the highlight; the list is never reordered or rebuilt. */
(function () {
  /* eslint-disable no-undef */
  const BATCH = 12;
  const PAGE_PX = 210 * 96 / 25.4;
  const state = { cvId: null, order: [], shown: BATCH, contentSig: '', thumbSig: new Map(), thumbTimer: 0, query: '', saved: [], sessionSaved: [], adminEditingId: '' };
  const SAVED_KEY = 'cv_saved_design';
  const SESSION_SAVED_KEY = 'cv_session_designs';
  const FEATURED_TEMPLATE = 'legacy-sidebar'; // the Mortadha Boufaied design, published by the admin
  const normalize = (value) => String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const visibleOrder = () => (state.query ? state.order.filter((entry) => normalize(`${entry.name} ${entry.meta}`).includes(state.query)) : state.order);
  const list = () => document.getElementById('generatedDesignTiles');
  const esc = (value) => (typeof escapeHtml === 'function' ? escapeHtml(String(value)) : String(value));
  const allSaved = () => [...state.saved, ...state.sessionSaved];

  function readSessionDesigns() {
    try {
      const storage = typeof getSafeSessionStorage === 'function' ? getSafeSessionStorage() : window.sessionStorage;
      const stored = JSON.parse(storage.getItem(SESSION_SAVED_KEY) || '[]');
      state.sessionSaved = Array.isArray(stored) ? stored.filter((design) => design && design.id && design.base?.kind && design.base?.id).map((design) => ({ ...design, owner: 'session', mine: true, canDelete: true, sessionOnly: true })) : [];
    } catch (_) { state.sessionSaved = []; }
  }

  function storeSessionDesigns() {
    const storage = typeof getSafeSessionStorage === 'function' ? getSafeSessionStorage() : window.sessionStorage;
    storage.setItem(SESSION_SAVED_KEY, JSON.stringify(state.sessionSaved));
  }

  function baseKey() {
    try {
      const generated = workStorage().getItem('cv_generated_design');
      if (generated && getActiveGeneratedDesign()) return `generated:${generated}`;
    } catch (_) { /* fall through */ }
    return `template:${(activeCV && activeCV.template) || 'aurora'}`;
  }

  /* A saved design stays "selected" while its base design is the one on the page. */
  function activeKey() {
    const base = baseKey();
    try {
      const savedId = workStorage().getItem(SAVED_KEY);
      const saved = savedId && allSaved().find((design) => design.id === savedId);
      if (saved && `${saved.base.kind}:${saved.base.id}` === base) return `saved:${saved.id}`;
    } catch (_) { /* fall through */ }
    return base;
  }

  function buildOrder(cv) {
    const generated = (typeof visibleGeneratedDesigns === 'function' ? visibleGeneratedDesigns(true) : (window.GENERATED_DESIGNS || []))
      .map((design, index) => ({ design, index, fit: typeof rankDesignForCV === 'function' ? rankDesignForCV(design, cv) : 0 }))
      .sort((a, b) => b.fit - a.fit || a.index - b.index)
      .map(({ design }) => ({
        key: `generated:${design.id}`, kind: 'generated', id: design.id, name: design.name,
        meta: 'Created by admin', design
      }));
    const retiredTemplates = window.RETIRED_TEMPLATE_IDS || new Set();
    const activeDesignKey = activeKey();
    const builtins = (typeof BUILTIN_TEMPLATES !== 'undefined' ? BUILTIN_TEMPLATES : [])
      .filter((template) => !retiredTemplates.has(template.id) || activeDesignKey === `template:${template.id}`)
      .map((template) => ({
      key: `template:${template.id}`, kind: 'template', id: template.id, name: template.name,
      meta: 'Created by admin', ownerRole: template.ownerRole
    }));
    const saved = allSaved().map((design) => ({
      key: `saved:${design.id}`, kind: 'saved', id: design.id, name: design.name,
      meta: design.sessionOnly ? 'This session only' : design.owner === 'admin' ? 'Created by admin' : (design.mine ? 'Your design' : 'Created by admin'), saved: design
    }));
    const featured = builtins.filter((entry) => entry.id === FEATURED_TEMPLATE);
    const otherBuiltins = builtins.filter((entry) => entry.id !== FEATURED_TEMPLATE);
    /* User-owned looks, then admin-owned defaults and published designs. */
    const all = [...saved.filter((entry) => entry.saved.mine), ...featured, ...saved.filter((entry) => !entry.saved.mine), ...generated, ...otherBuiltins];
    /* The design in use when the panel is first built leads the list, then it stays put. */
    const current = all.findIndex((entry) => entry.key === activeKey());
    if (current > 0) all.unshift(all.splice(current, 1)[0]);
    return all;
  }

  function contentSignature(cv) {
    return JSON.stringify(cv, (key, value) => (
      ['layout', 'layoutMode', 'template', 'freeformLayoutDirty', 'freeformLayoutInitializedFor', 'updatedAt', 'styleSettings', 'designColors'].includes(key) ? undefined : value
    ));
  }

  function savedThumbHtml(design, sample, safe) {
    const colored = design.styleSettings?.variant === 'colored';
    const colors = design.colors || {};
    const generated = design.base.kind === 'generated' ? (window.GENERATED_DESIGNS || []).find((item) => item.id === design.base.id) : null;
    const primary = colored && colors.primary ? colors.primary : (generated?.primary || '');
    const secondary = colored && colors.secondary ? colors.secondary : (generated?.secondary || '');
    const dark = colored && colors.dark ? colors.dark : (generated?.dark || '');
    const vars = [];
    if (primary) vars.push(`--gd-primary:${esc(primary)}`);
    if (secondary) vars.push(`--gd-secondary:${esc(secondary)}`);
    if (dark) vars.push(`--gd-dark:${esc(dark)}`);
    let styleClass = 'cv-style-default';
    if (colored) {
      styleClass = `cv-style-colored cv-font-${esc(design.styleSettings.font || 'inter')}`;
      if (colors.primary) vars.push(`--cv-primary:${esc(colors.primary)}`);
      if (colors.secondary) vars.push(`--cv-secondary:${esc(colors.secondary)}`);
      if (colors.dark) vars.push(`--cv-dark:${esc(colors.dark)}`);
      if (typeof projectFontStack === 'function') vars.push(`--cv-font-family:${esc(projectFontStack(design.styleSettings.font))}`);
    }
    const style = vars.length ? ` style="${vars.join(';')}"` : '';
    if (generated) {
      return `<span class="paper editor-paper generated-template design-${esc(generated.id)} layout-${esc(generated.layout)} style-${esc(generated.style)} accent-${esc(generated.accent)} ${styleClass}"${style}>${safe(renderCV(sample, 'generated'))}</span>`;
    }
    return `<span class="paper editor-paper template-${esc(design.base.id)} ${styleClass}"${style}>${safe(renderCV(sample, design.base.id))}</span>`;
  }

  function thumbHtml(entry, cv) {
    const sample = { ...cv, layoutMode: 'template' };
    delete sample.layout;
    const safe = (html) => (typeof previewSafeCVHtml === 'function' ? previewSafeCVHtml(html) : html);
    if (entry.kind === 'saved') return savedThumbHtml(entry.saved, sample, safe);
    if (entry.kind === 'generated') {
      const d = entry.design;
      return `<span class="paper editor-paper generated-template design-${esc(d.id)} layout-${esc(d.layout)} style-${esc(d.style)} accent-${esc(d.accent)}" style="--gd-primary:${esc(d.primary)};--gd-secondary:${esc(d.secondary)};--gd-dark:${esc(d.dark)}">${safe(renderCV(sample, 'generated'))}</span>`;
    }
    return `<span class="paper editor-paper template-${esc(entry.id)}">${safe(renderCV(sample, entry.id))}</span>`;
  }

  function cardHtml(entry, active) {
    const target = entry.kind === 'generated' ? `data-generated-design="${esc(entry.id)}"`
      : entry.kind === 'saved' ? `data-saved-design="${esc(entry.id)}"`
        : `data-template="${esc(entry.id)}"`;
    const mine = entry.kind === 'saved' && entry.saved.mine;
    const card = `
      <button class="design-card${active ? ' is-active' : ''}${mine ? ' is-mine' : ''}" type="button" data-design-key="${esc(entry.key)}" ${target}
        aria-pressed="${active}" aria-label="${esc(entry.name)}, ${esc(entry.meta)}">
        <span class="design-card-thumb" aria-hidden="true"><span class="design-card-page"></span></span>
        <span class="design-card-text">
          <strong>${esc(entry.name)}</strong>
          <small>${esc(entry.meta)}</small>
        </span>
        <span class="design-card-badge" aria-hidden="true">Selected</span>
      </button>`;
    if (entry.kind !== 'saved' || !entry.saved.canDelete) return card;
    return `<div class="design-card-wrap">${card}
      <button class="design-card-delete" type="button" data-delete-saved-design="${esc(entry.id)}" title="Delete design" aria-label="Delete design ${esc(entry.name)}"></button></div>`;
  }

  function syncScale() {
    const root = list();
    const thumb = root && root.querySelector('.design-card-thumb');
    if (thumb && thumb.clientWidth) root.style.setProperty('--design-thumb-scale', (thumb.clientWidth / PAGE_PX).toFixed(4));
  }

  function paintThumbs(force) {
    const root = list();
    if (!root) return;
    const cv = typeof collect === 'function' ? collect() : (activeCV || {});
    const queue = [...root.querySelectorAll('.design-card')].filter((card) => force || state.thumbSig.get(card.dataset.designKey) !== state.contentSig);
    const entries = new Map(state.order.map((entry) => [entry.key, entry]));
    const step = () => {
      const batch = queue.splice(0, 4);
      batch.forEach((card) => {
        const entry = entries.get(card.dataset.designKey);
        const page = card.querySelector('.design-card-page');
        if (!entry || !page) return;
        try { page.innerHTML = thumbHtml(entry, cv); } catch (error) { console.warn('Design preview failed', entry.key, error); }
        state.thumbSig.set(entry.key, state.contentSig);
      });
      if (queue.length) setTimeout(step, 16);
    };
    step();
  }

  function syncMore() {
    const more = document.getElementById('designLoadMore');
    const count = document.getElementById('designListCount');
    const total = visibleOrder().length;
    const shown = Math.min(state.shown, total);
    if (count) {
      count.textContent = !total
        ? (state.query ? 'No design matches that name.' : '')
        : `Showing ${shown} of ${total} design${total === 1 ? '' : 's'}`;
    }
    if (more) more.hidden = shown >= total;
  }

  function appendCards(from, to) {
    const root = list();
    const key = activeKey();
    root.insertAdjacentHTML('beforeend', visibleOrder().slice(from, to).map((entry) => cardHtml(entry, entry.key === key)).join(''));
    syncScale();
    paintThumbs(false);
    syncMore();
  }

  function build(cv) {
    const root = list();
    state.cvId = cv.id || '';
    state.order = buildOrder(cv);
    state.shown = BATCH;
    state.thumbSig.clear();
    root.innerHTML = '';
    appendCards(0, state.shown);
  }

  /* Make sure the selected design is in the loaded part of the list. */
  function revealActive() {
    if (state.query) return;
    const key = activeKey();
    const index = state.order.findIndex((entry) => entry.key === key);
    if (index >= state.shown) {
      const target = Math.ceil((index + 1) / BATCH) * BATCH;
      const from = state.shown;
      state.shown = target;
      appendCards(from, target);
    }
  }

  function syncActive() {
    const key = activeKey();
    document.querySelectorAll('#generatedDesignTiles .design-card').forEach((card) => {
      const active = card.dataset.designKey === key;
      card.classList.toggle('is-active', active);
      card.setAttribute('aria-pressed', String(active));
    });
  }

  function scrollActiveIntoView(behavior) {
    const card = document.querySelector('#generatedDesignTiles .design-card.is-active');
    if (card && card.offsetParent) card.scrollIntoView({ block: 'nearest', behavior: behavior || 'auto' });
  }

  function designTabVisible() {
    const tab = document.getElementById('studioTabDesign');
    return Boolean(tab && tab.classList.contains('active') && tab.offsetParent);
  }

  if (typeof renderGeneratedDesignTiles === 'function') {
    renderGeneratedDesignTiles = function () {
      const root = list();
      if (!root) return;
      const cv = typeof collect === 'function' ? collect() : (activeCV || {});
      const sig = contentSignature(cv);
      if (state.cvId === null || (cv.id || '') !== state.cvId || !root.querySelector('.design-card')) {
        state.contentSig = sig;
        build(cv);
      } else if (sig !== state.contentSig) {
        state.contentSig = sig;
        clearTimeout(state.thumbTimer);
        state.thumbTimer = setTimeout(() => { if (designTabVisible()) paintThumbs(false); }, 700);
      }
      revealActive();
      syncActive();
    };
  }

  if (typeof setStudioTab === 'function') {
    const baseSetStudioTab = setStudioTab;
    setStudioTab = function (tab) {
      baseSetStudioTab(tab);
      if (tab === 'design') {
        requestAnimationFrame(() => { syncScale(); paintThumbs(false); scrollActiveIntoView(); });
      }
    };
  }

  document.addEventListener('click', (event) => {
    if (event.target.closest('#designLoadMore')) {
      const from = state.shown;
      state.shown = Math.min(visibleOrder().length, state.shown + BATCH);
      appendCards(from, state.shown);
      const first = list().querySelectorAll('.design-card')[from];
      if (first) first.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    const remove = event.target.closest('#generatedDesignTiles [data-delete-saved-design]');
    if (remove) {
      event.stopImmediatePropagation();
      event.preventDefault();
      deleteSaved(remove.dataset.deleteSavedDesign);
      return;
    }
    const card = event.target.closest('#generatedDesignTiles .design-card');
    if (card && card.classList.contains('is-active')) {
      event.stopImmediatePropagation();
      event.preventDefault();
      return;
    }
    if (card && card.dataset.savedDesign) {
      const design = allSaved().find((item) => item.id === card.dataset.savedDesign);
      if (design) applySaved(design);
    } else if (card) {
      try {
        workStorage().removeItem(SAVED_KEY);
        workStorage().removeItem('cv_saved_design_meta');
      } catch (_) { /* optional */ }
    }
  }, true);

  document.addEventListener('click', (event) => {
    const card = event.target.closest('#generatedDesignTiles .design-card');
    if (!card) return;
    requestAnimationFrame(() => {
      syncActive();
      card.focus({ preventScroll: true });
      card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  });

  function rebuildList() {
    state.cvId = null;
    if (typeof renderGeneratedDesignTiles === 'function') renderGeneratedDesignTiles();
  }

  async function loadSaved() {
    readSessionDesigns();
    if (typeof apiJson !== 'function') {
      rebuildList();
      syncSaveUi();
      return;
    }
    try {
      if (typeof initializeAuth === 'function') await initializeAuth();
      const data = await apiJson('/api/designs');
      state.saved = Array.isArray(data.designs) ? data.designs : [];
    } catch (_) {
      state.saved = []; // static hosting without the API: catalog designs only
    }
    rebuildList();
    syncSaveUi();
  }

  function openAdminDesignFromRoute(designId = new URLSearchParams(location.search).get('adminDesign') || '') {
    if (!designId || typeof isAdmin !== 'function' || !isAdmin()) return false;
    const design = state.saved.find((item) => item.id === designId && item.owner === 'admin');
    if (!design) {
      if (typeof setStatus === 'function') setStatus('That published design could not be found. Return to Admin and try again.');
      return false;
    }
    state.adminEditingId = design.id;
    applySaved(design);
    const form = document.getElementById('designSaveForm');
    const input = document.getElementById('designSaveName');
    if (form) form.hidden = false;
    if (input) input.value = design.name;
    syncSaveUi();
    if (typeof setStudioTab === 'function') setStudioTab('design');
    input?.focus({ preventScroll: true });
    input?.select();
    return true;
  }

  function openAdminDefaultDesignCreator() {
    if (typeof isAdmin !== 'function' || !isAdmin()) return false;
    state.adminEditingId = '';
    const form = document.getElementById('designSaveForm');
    const input = document.getElementById('designSaveName');
    const current = state.order.find((entry) => entry.key === baseKey());
    if (form) form.hidden = false;
    if (input) input.value = current ? `${current.name} default` : 'New default design';
    syncSaveUi();
    if (typeof setStudioTab === 'function') setStudioTab('design');
    if (typeof setStatus === 'function') setStatus('Choose a layout and style, then publish the design for everyone.');
    input?.focus({ preventScroll: true });
    input?.select();
    return true;
  }

  window.cvbuildrOpenAdminDesignFromRoute = openAdminDesignFromRoute;
  window.cvbuildrOpenAdminDefaultDesignCreator = openAdminDefaultDesignCreator;

  function applySaved(design) {
    try {
      workStorage().setItem(SAVED_KEY, design.id);
      workStorage().setItem('cv_saved_design_meta', JSON.stringify({
        id: design.id,
        name: design.name || '',
        ownerRole: design.ownerRole || (design.owner === 'admin' ? 'ADMIN' : 'USER')
      }));
    } catch (_) { /* optional */ }
    if (design.base.kind === 'generated') setGeneratedDesign(design.base.id);
    else setTemplate(design.base.id);
    setCurrentStyleSettings({ variant: design.styleSettings?.variant === 'colored' ? 'colored' : 'default', font: design.styleSettings?.font || 'inter' });
    if (design.styleSettings?.variant === 'colored') setCurrentDesignColors(design.colors || {});
    refreshPreview();
    if (typeof setStatus === 'function') setStatus(`Applied the design “${design.name}”`);
  }

  async function deleteSaved(designId) {
    const design = allSaved().find((item) => item.id === designId);
    if (!design) return;
    if (design.sessionOnly) {
      state.sessionSaved = state.sessionSaved.filter((item) => item.id !== designId);
      try { storeSessionDesigns(); } catch (_) { /* session storage is optional */ }
      try { if (workStorage().getItem(SAVED_KEY) === designId) workStorage().removeItem(SAVED_KEY); } catch (_) { /* optional */ }
      rebuildList();
      if (typeof setStatus === 'function') setStatus(`Removed the temporary design “${design.name}”`);
      return;
    }
    const ok = await uiConfirm(design.mine
      ? `“${design.name}” will be removed from your designs. Resumes that use it keep their look.`
      : `“${design.name}” will be removed for every user. Resumes that use it keep their look.`,
    { title: 'Delete this design?', okLabel: 'Delete design', danger: true });
    if (!ok) return;
    try {
      await apiJson(`/api/designs/${encodeURIComponent(designId)}`, { method: 'DELETE' });
      try { if (workStorage().getItem(SAVED_KEY) === designId) workStorage().removeItem(SAVED_KEY); } catch (_) { /* optional */ }
      await loadSaved();
    } catch (error) {
      uiAlert(error.message || 'Please try again.', { title: 'Could not delete the design' });
    }
  }

  function syncSaveUi() {
    const box = document.getElementById('designSave');
    if (!box) return;
    const signedIn = typeof isAuthenticated === 'function' && isAuthenticated();
    const admin = typeof isAdmin === 'function' && isAdmin() && !(typeof isSessionDraftMode === 'function' && isSessionDraftMode());
    const sessionOnly = (typeof isSessionDraftMode === 'function' && isSessionDraftMode()) || !signedIn;
    const guest = box.querySelector('.design-save-guest');
    const form = box.querySelector('#designSaveForm');
    const open = box.querySelector('#designSaveOpen');
    const submit = box.querySelector('#designSaveSubmit');
    if (guest) {
      guest.hidden = !sessionOnly;
      if (signedIn && sessionOnly) guest.innerHTML = 'This session copy stays in this tab. <a href="account.html">Review the account save options</a> when you are ready.';
    }
    if (open) open.hidden = !form?.hidden;
    if (open) box.querySelector('#designSaveOpenLabel').textContent = sessionOnly
      ? 'Save this look for this session'
      : admin ? (state.adminEditingId ? 'Update published default' : 'Publish this look for all users')
        : 'Save this look as my design';
    if (submit) submit.textContent = sessionOnly ? 'Save for this session' : state.adminEditingId ? 'Update default design' : 'Save design';
    const note = box.querySelector('#designSaveNote');
    if (note) note.textContent = sessionOnly
      ? 'This design is available in this tab only and is cleared when the tab session ends.'
      : admin
        ? state.adminEditingId ? 'Your changes will update the published design for everyone.' : 'Every user will see this design in Studio.'
        : 'Only you will see this design. It keeps the current layout, colors and font.';
  }

  document.addEventListener('click', (event) => {
    const form = document.getElementById('designSaveForm');
    if (!form) return;
    if (event.target.closest('#designSaveOpen')) {
      form.hidden = false;
      syncSaveUi();
      const input = document.getElementById('designSaveName');
      const current = state.order.find((entry) => entry.key === baseKey());
      if (input && !input.value) input.value = current ? `${current.name} – my colors` : '';
      input?.focus();
      input?.select();
    }
    if (event.target.closest('#designSaveCancel')) {
      form.hidden = true;
      syncSaveUi();
    }
  });

  document.addEventListener('submit', async (event) => {
    if (event.target.id !== 'designSaveForm') return;
    event.preventDefault();
    const form = event.target;
    const input = document.getElementById('designSaveName');
    const submit = form.querySelector('[type="submit"]');
    const [kind, ...rest] = baseKey().split(':');
    const body = {
      name: input.value.trim(),
      base: { kind, id: rest.join(':') },
      colors: getCurrentDesignColors(),
      styleSettings: getCurrentStyleSettings()
    };
    if (!body.name) { input.focus(); return; }
    submit.disabled = true;
    try {
      const signedIn = typeof isAuthenticated === 'function' && isAuthenticated();
      const admin = typeof isAdmin === 'function' && isAdmin() && !(typeof isSessionDraftMode === 'function' && isSessionDraftMode());
      const sessionOnly = !signedIn || (typeof isSessionDraftMode === 'function' && isSessionDraftMode());
      if (sessionOnly) {
        const design = {
          id: `session-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
          ...body, owner: 'session', ownerRole: 'SESSION', createdBy: 'guest', mine: true, canDelete: true, sessionOnly: true
        };
        state.sessionSaved.unshift(design);
        storeSessionDesigns();
        workStorage().setItem(SAVED_KEY, design.id);
        form.hidden = true;
        input.value = '';
        state.adminEditingId = '';
        rebuildList();
        syncSaveUi();
        if (typeof setStatus === 'function') setStatus(`Saved “${design.name}” for this tab session only.`);
      } else {
        const updateId = admin ? state.adminEditingId : '';
        const data = await apiJson(updateId ? `/api/designs/${encodeURIComponent(updateId)}` : '/api/designs', { method: updateId ? 'PUT' : 'POST', body });
        try { workStorage().setItem(SAVED_KEY, data.design.id); } catch (_) { /* optional */ }
        form.hidden = true;
        input.value = data.design.name;
        await loadSaved();
        if (typeof setStatus === 'function') setStatus(updateId ? `Updated the default design “${data.design.name}” for everyone.` : admin ? `Published “${data.design.name}” for everyone.` : `Saved the design “${data.design.name}”`);
      }
    } catch (error) {
      uiAlert(error.message || 'Please try again.', { title: 'Could not save the design' });
    } finally {
      submit.disabled = false;
    }
  }, true);

  function initializeSavedDesigns() {
    window.cvbuildrSavedDesignsReady = loadSaved();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initializeSavedDesigns);
  else initializeSavedDesigns();

  let searchTimer = 0;
  document.addEventListener('input', (event) => {
    if (event.target.id !== 'designSearch') return;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.query = normalize(event.target.value.trim());
      state.shown = BATCH;
      const root = list();
      if (!root) return;
      root.innerHTML = '';
      appendCards(0, state.shown);
      syncActive();
    }, 120);
  });

  if (typeof ResizeObserver === 'function') {
    const observeWhenReady = () => {
      const root = list();
      if (!root) return;
      new ResizeObserver(() => syncScale()).observe(root);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', observeWhenReady);
    else observeWhenReady();
  }
  /* eslint-enable no-undef */
})();

/* Auto-arrange after a design or content switch.
   1. Blocks not placed by hand go back to where the new design puts them (re-seed).
   2. One pass per page, column by column: a block that overlaps the block above it
      moves down (keeping the design's spacing); hand-placed blocks keep their x and
      only move down when covered; a block that runs past the bottom of the page moves
      to the top of the next page, adding a page when needed. */
(function () {
  /* eslint-disable no-undef */
  const PX_TO_MM = 25.4 / 96;
  const GAP_MIN = 2;
  const GAP_MAX = 10;
  const BOTTOM_MARGIN = 8;
  let timer = 0;
  let busy = false;

  const pinned = (item) => Boolean(item.userMoved || item.userSized || item.custom || item.locked);
  const sameColumn = (a, b) => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function renderedHeights() {
    const heights = {};
    document.querySelectorAll('#livePreview .freeform-item').forEach((node) => {
      const content = node.querySelector('.freeform-item-content') || node;
      heights[node.dataset.freeformItem] = content.scrollHeight * PX_TO_MM;
    });
    return heights;
  }

  function arrange() {
    if (!activeCV || activeCV.layoutMode !== 'freeform' || !document.querySelector('#livePreview .freeform-item')) return 0;
    const layout = getFreeformLayout(activeCV);
    const pageHeight = Number(layout.page?.heightMm) || 297;
    const heights = renderedHeights();
    const items = Object.entries(layout.items).filter(([, original]) => !original.hidden).map(([key, original]) => ({
      key,
      original,
      it: { ...original },
      origY: Number(original.y) || 0,
      origH: Number(original.height) || 0,
      h: Math.max(4, heights[key] || Number(original.height) || 4)
    }));
    if (!items.length) return 0;
    const firstPage = items.filter((item) => item.it.page === 1);
    const top = clamp(Math.min(...(firstPage.length ? firstPage : items).map((item) => item.origY)), 4, 30);
    let page = 1;
    while (page <= Math.max(...items.map((item) => item.it.page || 1)) && page <= 50) {
      const onPage = items.filter((item) => (item.it.page || 1) === page).sort((a, b) => a.it.y - b.it.y || a.it.x - b.it.x);
      const placed = [];
      onPage.forEach((item) => {
        const above = placed.filter((other) => sameColumn(other.it, item.it));
        let y = item.it.y;
        if (above.length) {
          const nearest = above.reduce((low, other) => (other.it.y + other.h > low.it.y + low.h ? other : low));
          const bottom = nearest.it.y + nearest.h;
          if (pinned(item.original)) y = Math.max(y, bottom + GAP_MIN);
          else y = bottom + clamp(item.origY - (nearest.origY + nearest.origH), GAP_MIN, GAP_MAX);
        }
        const fitsOnAPage = item.h <= pageHeight - top - BOTTOM_MARGIN;
        if (y + item.h > pageHeight - BOTTOM_MARGIN && fitsOnAPage && y > top + 1) {
          item.it.page = page + 1;   // carried to the next page; placed in the next loop
          item.it.y = top;
          item.origY = top;
          item.origH = item.h;
          return;
        }
        item.it.y = y;
        placed.push(item);
      });
      page += 1;
    }
    let changed = 0;
    items.forEach((item) => {
      const pageChanged = (item.it.page || 1) !== (item.original.page || 1);
      const moved = Math.abs(item.it.y - (Number(item.original.y) || 0)) > 0.3;
      if (!pageChanged && !moved) return;
      changed += 1;
      layout.items[item.key] = clampFreeformItem({
        ...item.original,
        y: item.it.y,
        page: item.it.page,
        height: item.original.userSized ? item.original.height : Math.max(item.h, 10),
        autoPaged: pageChanged ? true : Boolean(item.original.autoPaged)
      }, layout);
    });
    if (!changed) return 0;
    const lastPage = Math.max(...Object.values(layout.items).map((item) => Number(item.page) || 1));
    layout.pageCount = Math.max(lastPage, layout.manualPageCount ? Number(layout.pageCount) || 1 : lastPage);
    if (typeof pushStudioUndoSnapshot === 'function') pushStudioUndoSnapshot();
    activeCV.layout = normalizeFreeformLayout(layout);
    refreshPreview();
    return changed;
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (busy) return;
      busy = true;
      try {
        const count = arrange();
        if (count && typeof setStatus === 'function') setStatus(`Re-arranged ${count} block${count === 1 ? '' : 's'} so nothing overlaps or runs off the page`);
      } catch (error) {
        console.warn('Auto-arrange failed', error);
      } finally {
        busy = false;
      }
    }, 160);
  }
  window.cvbuildrAutoArrange = () => arrange();

  if (typeof setTemplate === 'function') {
    const base = setTemplate;
    setTemplate = function (...args) { const result = base.apply(this, args); schedule(); return result; };
  }
  if (typeof setGeneratedDesign === 'function') {
    const base = setGeneratedDesign;
    setGeneratedDesign = function (...args) { const result = base.apply(this, args); schedule(); return result; };
  }
  if (typeof loadContentExample === 'function') {
    const base = loadContentExample;
    loadContentExample = async function (...args) {
      const result = await base.apply(this, args);
      if (activeCV && activeCV.layoutMode === 'freeform') {
        // New content: re-place the blocks not placed by hand, as a design switch does.
        activeCV.freeformLayoutInitializedFor = 'content-switch';
        refreshPreview();
      }
      schedule();
      return result;
    };
  }
  /* eslint-enable no-undef */
})();
