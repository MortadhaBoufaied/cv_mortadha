/* CVBuildr Studio — working with a selected block on the page.
   - A toolbar on the selected block: edit, move to another page, duplicate, copy, cut, lock, remove.
   - The same actions (plus paste) on right-click.
   - Keyboard: Delete, Ctrl+C / Ctrl+X / Ctrl+V / Ctrl+D, Ctrl+Z / Ctrl+Y, arrows to nudge, Esc to deselect.
   - Clicking a block opens and highlights the matching section of the form in the side panel.
   Removing a CV section only hides it from the page; its content stays in the form and the
   Layers panel can show it again. Cut + paste moves the real section, so it stays linked to the form. */
(function () {
  'use strict';
  /* eslint-disable no-undef */
  const $ = (sel, root = document) => root.querySelector(sel);
  const ICONS = {
    edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
    page: 'M7 3h7l5 5v13H7zM14 3v5h5M10 14h6M13 11l3 3-3 3',
    duplicate: 'M8 8h11v11H8zM5 16V5h11',
    copy: 'M9 9h10v12H9zM5 15V3h10',
    cut: 'M6 7a2 2 0 1 0 0-.01M6 17a2 2 0 1 0 0 .01M8 8l12 10M8 16 20 6',
    lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
    unlock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 5.8-1',
    remove: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
    paste: 'M9 4h6v3H9zM7 5H5v16h14V5h-2',
    plus: 'M12 5v14M5 12h14'
  };
  const icon = (name) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

  /* ---------- State helpers ---------- */
  const isEditingText = (target) => Boolean(target && (target.matches?.('input, textarea, select') || target.isContentEditable));
  function layoutNow() { return getFreeformLayout(activeCV || {}); }
  function selectedKeys() {
    if (!freeformSelectionVisible || !activeCV || activeCV.layoutMode !== 'freeform') return [];
    const keys = window.cvbuildrGetFreeformSelection?.() || [activeFreeformItem];
    return keys.filter((key) => layoutNow().items[key] && document.querySelector(`#livePreview [data-freeform-item="${CSS.escape(key)}"]`));
  }
  function selectedKey() { return selectedKeys().includes(activeFreeformItem) ? activeFreeformItem : (selectedKeys().at(-1) || ''); }
  function label(key, item) { return typeof freeformItemLabel === 'function' ? freeformItemLabel(key, item) : key; }
  function pageCount() {
    const layout = layoutNow();
    return Math.max(1, Number(layout.pageCount) || 1, document.querySelectorAll('#livePreview .paper.editor-paper').length);
  }
  function commit(layout, message, key, keys = null) {
    activeCV.layout = normalizeFreeformLayout(layout);
    activeCV.layoutMode = 'freeform';
    activeCV.freeformLayoutDirty = true;
    if (key) { activeFreeformItem = key; freeformSelectionVisible = true; }
    if (Array.isArray(keys)) window.cvbuildrSetFreeformSelection?.(keys, key || keys.at(-1));
    else if (key) window.cvbuildrSetFreeformSelection?.([key], key);
    renderDynamicEditor(activeCV);
    refreshPreview();
    if (typeof renderItemManagerPanel === 'function') renderItemManagerPanel();
    if (message) setStatus(message);
    syncToolbar();
    if (typeof persistStudioWorkingCopy === 'function') {
      persistStudioWorkingCopy(activeCV);
    } else if (typeof scheduleAutosave === 'function') {
      const generated = typeof getActiveGeneratedDesign === 'function' ? getActiveGeneratedDesign() : null;
      const name = generated?.name || (typeof tname === 'function' ? tname(activeCV.template) : activeCV.template || 'CV');
      scheduleAutosave(activeCV, name, generated?.id || '');
    } else {
      try {
        if (typeof workStorage === 'function' && typeof STORAGE_KEY === 'string') {
          workStorage().setItem(STORAGE_KEY, JSON.stringify(activeCV));
        }
      } catch (_) {}
    }
  }
  function withoutTabSwitch(fn) {
    const original = setStudioTab;
    setStudioTab = function () {};
    try { return fn(); } finally { setStudioTab = original; }
  }
  function scrollToPage(page) {
    const node = document.querySelectorAll('#livePreview .paper.editor-paper')[page - 1];
    node?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function selectionRect(entries) {
    const items = entries.map(([, item]) => item);
    if (!items.length) return null;
    const left = Math.min(...items.map((item) => Number(item.x) || 0));
    const top = Math.min(...items.map((item) => Number(item.y) || 0));
    const right = Math.max(...items.map((item) => (Number(item.x) || 0) + (Number(item.width) || 0)));
    const bottom = Math.max(...items.map((item) => (Number(item.y) || 0) + (Number(item.height) || 0)));
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }
  function mergedSubitemMarkup(key, item, title, keepTitle) {
    const itemNode = document.querySelector(`#livePreview [data-freeform-item="${CSS.escape(key)}"]`);
    const contentNode = itemNode?.querySelector('.freeform-item-content');
    const root = document.createElement('div');
    if (contentNode) root.innerHTML = contentNode.innerHTML;
    else if (item.structured && typeof renderStructuredFreeformItem === 'function') root.innerHTML = renderStructuredFreeformItem(item, key);
    else root.innerHTML = typeof sanitizeCvMarkup === 'function' ? sanitizeCvMarkup(item.html || '') : String(item.html || '');

    if (typeof sanitizeCvMarkup === 'function') root.innerHTML = sanitizeCvMarkup(root.innerHTML);
    root.querySelectorAll('.structured-item-action, .freeform-drag-handle, .freeform-resize-handle, .canvas-item-remove, #canvasTypographyToolbar, .canvas-typography-toolbar')
      .forEach((control) => control.remove());
    const heading = [...root.querySelectorAll('h1, h2, h3, h4, h5, h6')]
      .find((node) => normalizedTitle(node.textContent) === normalizedTitle(title));
    if (heading && !keepTitle) heading.remove();
    if (keepTitle && !heading) {
      const titleNode = document.createElement('h2');
      titleNode.className = 'layout-added-heading';
      titleNode.dataset.structuredRole = 'title';
      titleNode.textContent = title;
      root.insertBefore(titleNode, root.firstChild);
    }

    const computed = itemNode ? getComputedStyle(itemNode) : null;
    const wrapper = document.createElement('div');
    wrapper.className = 'merged-subitem freeform-item-content';
    if (computed) {
      wrapper.style.fontFamily = computed.fontFamily;
      wrapper.style.fontSize = computed.fontSize;
      wrapper.style.lineHeight = computed.lineHeight;
      wrapper.style.textAlign = ['left', 'center', 'right'].includes(item.textAlign) ? item.textAlign : computed.textAlign;
    } else {
      wrapper.style.fontSize = `${Number(item.fontSize) || 9}px`;
      wrapper.style.textAlign = ['left', 'center', 'right'].includes(item.textAlign) ? item.textAlign : 'left';
    }
    wrapper.innerHTML = root.innerHTML;
    return wrapper.outerHTML;
  }
  function newGroupId() { return `grp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`.slice(0, 48); }
  function normalizedTitle(value) { return String(value || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase(); }
  function mergeIdentity(key, item) {
    const type = String(item.kind || item.type || item.target || '').trim().toLocaleLowerCase();
    const title = normalizedTitle(item.title || item.label || label(key, item));
    return { type, title };
  }
  function canMergeKeys(keys = selectedKeys(), layout = layoutNow()) {
    if (keys.length < 2) return false;
    const entries = keys.map((key) => [key, layout.items[key]]);
    if (entries.some(([, item]) => !item || item.hidden || item.locked)) return false;
    const page = Number(entries[0][1].page) || 1;
    if (entries.some(([, item]) => (Number(item.page) || 1) !== page)) return false;
    const first = mergeIdentity(entries[0][0], entries[0][1]);
    return Boolean(first.type && first.title && entries.every(([key, item]) => {
      const identity = mergeIdentity(key, item);
      return identity.type === first.type && identity.title === first.title;
    }));
  }
  function copySelectedItems(keys = selectedKeys()) {
    activeCV = collect();
    activeCV.layoutMode = 'freeform';
    const layout = getFreeformLayout(activeCV);
    const items = keys.map((key) => {
      const item = layout.items[key];
      if (!item) return null;
      const snapshot = clone(item);
      if (!snapshot.structured) {
        const content = document.querySelector(`#livePreview [data-freeform-item="${CSS.escape(key)}"] .freeform-item-content`);
        if (content?.innerHTML) snapshot.html = typeof sanitizeCvMarkup === 'function' ? sanitizeCvMarkup(content.innerHTML) : content.innerHTML;
      }
      return { sourceKey: key, item: snapshot };
    }).filter(Boolean);
    if (!items.length) return false;
    const names = items.map(({ sourceKey, item }) => itemClipboardLabel(item, sourceKey));
    freeformClipboardItem = {
      sourceKey: items[0].sourceKey,
      item: items[0].item,
      items,
      label: items.length > 1 ? `${items.length} items` : names[0],
      copiedAt: Date.now()
    };
    if (typeof renderItemManagerPanel === 'function') renderItemManagerPanel();
    setStatus(items.length > 1 ? `Copied ${items.length} items` : `Copied ${names[0]}`);
    return true;
  }
  function copySelection() {
    const keys = selectedKeys();
    return keys.length > 1 ? copySelectedItems(keys) : commands.copy(keys[0]);
  }
  function duplicateSelection() {
    const keys = selectedKeys();
    if (keys.length < 2) return commands.duplicate(keys[0]);
    activeCV = collect();
    activeCV.layoutMode = 'freeform';
    const layout = getFreeformLayout(activeCV);
    const entries = keys.map((key) => [key, layout.items[key]]).filter(([, item]) => item);
    if (entries.length < 2) return;
    const bounds = selectionRect(entries);
    const page = layout.page || { widthMm: 210, heightMm: 297 };
    const dx = Math.max(-bounds.left, Math.min(6, page.widthMm - bounds.right));
    const dy = Math.max(-bounds.top, Math.min(6, page.heightMm - bounds.bottom));
    const groupId = entries.length > 1 ? newGroupId() : '';
    pushStudioUndoSnapshot();
    const duplicates = entries.map(([key, item]) => {
      const copyKey = uniqueFreeformKey(layout.items, `${item.kind || item.label || key}-copy`);
      layout.items[copyKey] = clampFreeformItem({
        ...(typeof rekeyFreeformItemCopy === 'function' ? rekeyFreeformItemCopy(clone(item), copyKey) : { ...clone(item), itemId: copyKey, id: copyKey }),
        x: (Number(item.x) || 0) + dx, y: (Number(item.y) || 0) + dy,
        custom: true, locked: false, userMoved: true, groupId: groupId || item.groupId || ''
      }, layout);
      return copyKey;
    });
    commit(layout, `Duplicated ${duplicates.length} items`, duplicates.at(-1), duplicates);
  }
  function removeSelection(keys = selectedKeys(), { cut = false } = {}) {
    if (!keys.length) return;
    activeCV = collect();
    activeCV.layoutMode = 'freeform';
    const layout = getFreeformLayout(activeCV);
    const entries = keys.map((key) => [key, layout.items[key]]).filter(([, item]) => item);
    if (!entries.length) return;
    pushStudioUndoSnapshot();
    entries.forEach(([key, item]) => {
      if (cut) layout.items[key] = { ...item, hidden: true };
      else if (item.custom) delete layout.items[key];
      else {
        layout.items[key] = { ...item, hidden: true };
        layout.removedKeys = [...new Set([...(layout.removedKeys || []), key])];
      }
    });
    if (cut && freeformClipboardItem) freeformClipboardItem.cutKeys = entries.map(([key]) => key);
    const remaining = Object.keys(layout.items).filter((key) => !layout.items[key]?.hidden);
    const nextSelection = cut ? [] : remaining.slice(0, 1);
    const next = nextSelection[0] || '';
    commit(layout, cut ? `Cut ${entries.length} items. Click a page and press Ctrl+V to move them.` : `Removed ${entries.length} items. Press Ctrl+Z to undo.`, next, nextSelection);
  }
  function cutSelection() {
    const keys = selectedKeys();
    if (keys.length < 2) return commands.cut(keys[0]);
    if (!copySelectedItems(keys)) return;
    removeSelection(keys, { cut: true });
  }
  function pasteSelection(page = activeFreeformPage || 1) {
    const clip = freeformClipboardItem;
    if (!clip?.items?.length || clip.items.length < 2) return commands.paste(page);
    activeCV = collect();
    activeCV.layoutMode = 'freeform';
    const layout = getFreeformLayout(activeCV);
    const entries = clip.items.filter(({ sourceKey, item }) => item && (clip.cutKeys?.includes(sourceKey) || !clip.cutKeys));
    if (!entries.length) return setStatus('Copy a selection first');
    const sourceItems = entries.map(({ item }) => item);
    const bounds = selectionRect(sourceItems.map((item, index) => [String(index), item]));
    const targetPage = Math.max(1, Number(page) || activeFreeformPage || 1);
    const point = lastFreeformPastePoint && Date.now() - lastFreeformPastePoint.at < 120000 && lastFreeformPastePoint.page === targetPage
      ? lastFreeformPastePoint : null;
    let dx = point ? point.x - bounds.left : 6;
    let dy = point ? point.y - bounds.top : 6;
    const pageBounds = layout.page || { widthMm: 210, heightMm: 297 };
    dx = Math.max(-bounds.left, Math.min(pageBounds.widthMm - bounds.right, dx));
    dy = Math.max(-bounds.top, Math.min(pageBounds.heightMm - bounds.bottom, dy));
    pushStudioUndoSnapshot();
    const isCut = Array.isArray(clip.cutKeys) && clip.cutKeys.length > 1;
    const groupId = entries.length > 1 ? newGroupId() : '';
    const pastedKeys = entries.map(({ sourceKey, item }) => {
      const existingCut = isCut && layout.items[sourceKey];
      const key = existingCut ? sourceKey : uniqueFreeformKey(layout.items, `${item.kind || item.label || sourceKey}-copy`);
      const source = existingCut ? layout.items[sourceKey] : item;
      const copied = existingCut
        ? clone(source)
        : (typeof rekeyFreeformItemCopy === 'function' ? rekeyFreeformItemCopy(clone(source), key) : { ...clone(source), itemId: key, id: key });
      layout.items[key] = clampFreeformItem({
        ...copied, x: (Number(source.x) || 0) + dx, y: (Number(source.y) || 0) + dy,
        page: targetPage, hidden: false, custom: existingCut ? Boolean(source.custom) : true,
        locked: false, userMoved: true, userPaged: true, groupId: groupId || source.groupId || ''
      }, layout);
      return key;
    });
    layout.pageCount = Math.max(Number(layout.pageCount) || 1, targetPage);
    layout.manualPageCount = true;
    if (isCut) { delete clip.cutKeys; delete clip.cutKey; }
    commit(layout, `${isCut ? 'Moved' : 'Pasted'} ${pastedKeys.length} items to page ${targetPage}`, pastedKeys.at(-1), pastedKeys);
    scrollToPage(targetPage);
  }
  function moveSelectionToPage(targetPage) {
    const keys = selectedKeys();
    if (keys.length < 2) return commands.moveToPage(targetPage, keys[0]);
    activeCV = collect();
    activeCV.layoutMode = 'freeform';
    const layout = getFreeformLayout(activeCV);
    const page = targetPage === 'new' ? pageCount() + 1 : Math.max(1, Number(targetPage) || 1);
    if (keys.every((key) => (Number(layout.items[key]?.page) || 1) === page)) return;
    pushStudioUndoSnapshot();
    keys.forEach((key) => {
      const item = layout.items[key];
      if (item) layout.items[key] = clampFreeformItem({ ...item, page, userMoved: true, userPaged: true }, layout);
    });
    layout.pageCount = Math.max(Number(layout.pageCount) || 1, page);
    layout.manualPageCount = true;
    activeFreeformPage = page;
    commit(layout, `Moved ${keys.length} items to page ${page}`, keys.at(-1), keys);
    scrollToPage(page);
  }
  function toggleSelectionLock() {
    const keys = selectedKeys();
    if (keys.length < 2) return commands.toggleLock(keys[0]);
    activeCV = collect();
    const layout = getFreeformLayout(activeCV);
    const entries = keys.map((key) => [key, layout.items[key]]).filter(([, item]) => item);
    if (!entries.length) return;
    pushStudioUndoSnapshot();
    const lock = entries.some(([, item]) => !item.locked);
    entries.forEach(([key, item]) => { layout.items[key] = { ...item, locked: lock }; });
    commit(layout, `${lock ? 'Locked' : 'Unlocked'} ${entries.length} items`, keys.at(-1), keys);
  }
  function groupSelection() {
    const keys = selectedKeys();
    if (keys.length < 2) return;
    activeCV = collect();
    const layout = getFreeformLayout(activeCV);
    const items = keys.map((key) => layout.items[key]).filter(Boolean);
    const groupIds = [...new Set(items.map((item) => item.groupId).filter(Boolean))];
    const alreadyOneGroup = groupIds.length === 1 && items.every((item) => item.groupId === groupIds[0]);
    pushStudioUndoSnapshot();
    const groupId = alreadyOneGroup ? '' : newGroupId();
    items.forEach((item) => { item.groupId = groupId; });
    commit(layout, alreadyOneGroup ? 'Ungrouped items' : `Grouped ${items.length} items`, keys.at(-1), keys);
  }
  function alignSelection(mode) {
    const keys = selectedKeys();
    if (keys.length < 2) return;
    activeCV = collect();
    const layout = getFreeformLayout(activeCV);
    const entries = keys.map((key) => [key, layout.items[key]]).filter(([, item]) => item);
    if (entries.some(([, item]) => item.locked)) return setStatus('Unlock selected items before aligning them');
    const bounds = selectionRect(entries);
    pushStudioUndoSnapshot();
    if (mode === 'distribute-horizontal' || mode === 'distribute-vertical') {
      const axis = mode === 'distribute-horizontal' ? 'x' : 'y';
      const sizeKey = axis === 'x' ? 'width' : 'height';
      const start = axis === 'x' ? bounds.left : bounds.top;
      const end = axis === 'x' ? bounds.right : bounds.bottom;
      const ordered = [...entries].sort((a, b) => (Number(a[1][axis]) || 0) - (Number(b[1][axis]) || 0));
      const total = ordered.reduce((sum, [, item]) => sum + (Number(item[sizeKey]) || 0), 0);
      const gap = (end - start - total) / Math.max(1, ordered.length - 1);
      let cursor = start;
      ordered.forEach(([key, item]) => {
        item[axis] = cursor;
        cursor += (Number(item[sizeKey]) || 0) + gap;
        layout.items[key] = clampFreeformItem(item, layout);
      });
    } else {
      entries.forEach(([key, item]) => {
        if (mode === 'left') item.x = bounds.left;
        if (mode === 'center') item.x = bounds.left + (bounds.width - item.width) / 2;
        if (mode === 'right') item.x = bounds.right - item.width;
        if (mode === 'top') item.y = bounds.top;
        if (mode === 'middle') item.y = bounds.top + (bounds.height - item.height) / 2;
        if (mode === 'bottom') item.y = bounds.bottom - item.height;
        layout.items[key] = clampFreeformItem(item, layout);
      });
    }
    commit(layout, `Aligned ${keys.length} items`, keys.at(-1), keys);
  }
  function mergeSelection() {
    const keys = selectedKeys();
    if (!canMergeKeys(keys)) return setStatus('Select items with the same type and title to merge them');
    activeCV = collect();
    activeCV.layoutMode = 'freeform';
    const layout = getFreeformLayout(activeCV);
    const ordered = keys.map((key) => [key, layout.items[key]]).sort((a, b) => {
      const dy = (Number(a[1].y) || 0) - (Number(b[1].y) || 0);
      return Math.abs(dy) > 1 ? dy : (Number(a[1].x) || 0) - (Number(b[1].x) || 0);
    });
    const primaryKey = ordered[0][0];
    const bounds = selectionRect(ordered);
    const title = ordered[0][1].title || ordered[0][1].label || label(primaryKey, ordered[0][1]);
    pushStudioUndoSnapshot();
    const markup = ordered.map(([key, item], index) => mergedSubitemMarkup(key, item, title, index === 0)).join('');
    const primary = layout.items[primaryKey];
    const page = Number(primary.page) || 1;
    layout.items[primaryKey] = clampFreeformItem({
      ...primary, x: bounds.left, y: bounds.top,
      width: Math.max(...ordered.map(([, item]) => Number(item.width) || 0)), height: bounds.height,
      page, title, label: title, structured: false, fields: [],
      html: markup, custom: true, hidden: false, groupId: ''
    }, layout);
    const removedKeys = new Set(layout.removedKeys || []);
    ordered.slice(1).forEach(([key, item]) => {
      delete layout.items[key];
      if (!item.custom) removedKeys.add(key);
    });
    removedKeys.delete(primaryKey);
    layout.removedKeys = [...removedKeys];
    commit(layout, `Merged ${ordered.length} “${title}” items into one`, primaryKey, [primaryKey]);
    setTimeout(() => autoFitFreeformItemContent(primaryKey, { preserveWidth: true, shiftFlow: true }), 0);
  }
  function nudgeSelection(dx, dy) {
    const keys = selectedKeys();
    if (keys.length < 2) return commands.nudge(dx, dy, keys[0]);
    activeCV = collect();
    const layout = getFreeformLayout(activeCV);
    if (keys.some((key) => layout.items[key]?.locked)) return setStatus('Unlock selected items before moving them');
    const entries = keys.map((key) => [key, layout.items[key]]).filter(([, item]) => item);
    if (!entries.length) return;
    const bounds = selectionRect(entries);
    const nextDx = Math.max(-bounds.left, Math.min((layout.page?.widthMm || 210) - bounds.right, dx));
    const nextDy = Math.max(-bounds.top, Math.min((layout.page?.heightMm || 297) - bounds.bottom, dy));
    pushStudioUndoSnapshot();
    entries.forEach(([key, item]) => { layout.items[key] = clampFreeformItem({ ...item, x: item.x + nextDx, y: item.y + nextDy, userMoved: true }, layout); });
    commit(layout, `Moved ${keys.length} items`, keys.at(-1), keys);
  }

  /* ---------- Commands ---------- */
  const commands = {
    remove(key = selectedKey()) {
      if (selectedKeys().length > 1) return removeSelection();
      if (!key) return;
      activeCV = collect();
      activeCV.layoutMode = 'freeform';
      const layout = getFreeformLayout(activeCV);
      const item = layout.items[key];
      if (!item) return;
      pushStudioUndoSnapshot();
      const name = label(key, item);
      if (item.custom) {
        delete layout.items[key];
        commit(layout, `Removed “${name}”. Press Ctrl+Z to undo.`);
      } else {
        layout.items[key] = { ...item, hidden: true };
        commit(layout, `Removed “${name}” from the page. Its text stays in the form; show it again from Layers or press Ctrl+Z.`);
      }
      freeformSelectionVisible = false;
      if (typeof clearFreeformSelection === 'function') clearFreeformSelection();
      syncToolbar();
    },
    copy(key = selectedKey()) {
      if (selectedKeys().length > 1) return copySelectedItems();
      if (!key) return false;
      const ok = copyLayoutItem(key);
      if (ok && freeformClipboardItem) delete freeformClipboardItem.cutKey;
      return ok;
    },
    cut(key = selectedKey()) {
      if (selectedKeys().length > 1) return cutSelection();
      if (!key) return;
      if (!copyLayoutItem(key)) return;
      freeformClipboardItem.cutKey = key;
      activeCV = collect();
      const layout = getFreeformLayout(activeCV);
      pushStudioUndoSnapshot();
      layout.items[key] = { ...layout.items[key], hidden: true };
      freeformSelectionVisible = false;
      commit(layout, `Cut “${freeformClipboardItem.label}”. Click where it should go (any page) and press Ctrl+V.`);
    },
    paste(page) {
      const clip = freeformClipboardItem;
      if (!clip?.item) { setStatus('Copy or cut a block first'); return; }
      if (clip.items?.length > 1) return pasteSelection(page || activeFreeformPage || 1);
      activeCV = collect();
      activeCV.layoutMode = 'freeform';
      const layout = getFreeformLayout(activeCV);
      const targetPage = Math.max(1, Number(page) || lastFreeformPastePoint?.page || activeFreeformPage || 1);
      pushStudioUndoSnapshot();
      if (clip.cutKey && layout.items[clip.cutKey]) {
        // Cut + paste moves the original block, so it stays linked to the form.
        const item = layout.items[clip.cutKey];
        const width = Number(item.width) || 60;
        const height = Number(item.height) || 20;
        const point = lastFreeformPastePoint && Date.now() - lastFreeformPastePoint.at < 120000 && lastFreeformPastePoint.page === targetPage ? lastFreeformPastePoint : null;
        const position = point
          ? { page: targetPage, x: Math.min(Math.max(0, point.x), 210 - width), y: Math.min(Math.max(0, point.y), 297 - height) }
          : (nextFreeformInsertPosition(layout, targetPage, width, height) || { page: targetPage, x: Number(item.x) || 12, y: 12 });
        layout.pageCount = Math.max(Number(layout.pageCount) || 1, position.page || targetPage);
        if ((position.page || targetPage) > 1) layout.manualPageCount = true;
        layout.items[clip.cutKey] = clampFreeformItem({ ...item, hidden: false, page: position.page || targetPage, x: position.x, y: position.y, userMoved: true, userPaged: true }, layout);
        const key = clip.cutKey;
        freeformClipboardItem = null;
        commit(layout, `Moved “${label(key, layout.items[key])}” to page ${position.page || targetPage}`, key);
        scrollToPage(position.page || targetPage);
        return;
      }
      withoutTabSwitch(() => pasteLayoutItem(targetPage));
      syncToolbar();
    },
    duplicate(key = selectedKey()) {
      if (selectedKeys().length > 1) return duplicateSelection();
      if (!key) return;
      pushStudioUndoSnapshot();
      withoutTabSwitch(() => duplicateLayoutItem(key));
      if (freeformClipboardItem) delete freeformClipboardItem.cutKey;
      syncToolbar();
    },
    moveToPage(page, key = selectedKey()) {
      if (selectedKeys().length > 1) return moveSelectionToPage(page);
      if (!key) return;
      activeCV = collect();
      activeCV.layoutMode = 'freeform';
      const layout = getFreeformLayout(activeCV);
      const item = layout.items[key];
      if (!item) return;
      const target = page === 'new' ? pageCount() + 1 : Math.max(1, Number(page) || 1);
      if (target === (Number(item.page) || 1)) return;
      pushStudioUndoSnapshot();
      const width = Number(item.width) || 60;
      const height = Number(item.height) || 20;
      const position = nextFreeformInsertPosition(layout, target, width, height) || { page: target, x: Number(item.x) || 12, y: 12 };
      layout.pageCount = Math.max(Number(layout.pageCount) || 1, target);
      layout.manualPageCount = true;
      layout.items[key] = clampFreeformItem({ ...item, page: target, x: Number(item.x) || position.x, y: position.y, userMoved: true, userPaged: true }, layout);
      activeFreeformPage = target;
      commit(layout, `Moved “${label(key, item)}” to page ${target}`, key);
      scrollToPage(target);
    },
    toggleLock(key = selectedKey()) {
      if (selectedKeys().length > 1) return toggleSelectionLock();
      if (!key) return;
      activeCV = collect();
      const layout = getFreeformLayout(activeCV);
      const item = layout.items[key];
      if (!item) return;
      pushStudioUndoSnapshot();
      layout.items[key] = { ...item, locked: !item.locked };
      commit(layout, item.locked ? `Unlocked “${label(key, item)}”` : `Locked “${label(key, item)}”: it can’t be moved or resized until you unlock it`, key);
    },
    nudge(dx, dy, key = selectedKey()) {
      if (selectedKeys().length > 1) return nudgeSelection(dx, dy);
      if (!key) return;
      const item = layoutNow().items[key];
      if (!item || item.locked) { if (item?.locked) setStatus('This block is locked. Unlock it to move it.'); return; }
      moveSelectedLayoutItem(dx, dy);
      const layout = getFreeformLayout(activeCV);
      if (layout.items[key]) { layout.items[key].userMoved = true; activeCV.layout = layout; }
      syncToolbar();
    },
    edit(key = selectedKey(), focusField = true) {
      if (!key) return;
      openFormFor(document.querySelector(`#livePreview [data-freeform-item="${CSS.escape(key)}"]`), null, focusField);
    },
    merge() { return mergeSelection(); },
    group() { return groupSelection(); },
    align(mode) { return alignSelection(mode); }
  };
  window.cvbuildrBlockCommands = commands;

  /* ---------- Side panel sync: open the form section for the clicked block ---------- */
  function formSectionFor(target) {
    if (!target) return null;
    const direct = document.getElementById(target);
    if (direct?.classList.contains('editor-block')) return direct;
    return direct?.closest?.('#dynamicEditor > .editor-block') || null;
  }
  function openFormFor(itemNode, clicked, focusField) {
    if (!itemNode) return;
    const target = itemNode.dataset.editTarget;
    const section = formSectionFor(target) || formSectionFor({ profile: 'blockBasics' }[target]);
    if (!section) return;
    const layersOpen = document.querySelector('[data-studio-tab="items"].active, [data-studio-tab="items"][aria-pressed="true"]');
    if (layersOpen && !focusField) return; // Layers already highlights the selected block
    setStudioTab('content');
    window.cvbuildrOpenFormSection?.(section.id);
    document.querySelectorAll('#dynamicEditor .is-canvas-linked').forEach((node) => node.classList.remove('is-canvas-linked'));
    // Highlight the exact entry (e.g. the second experience) when one was clicked.
    const entry = clicked?.closest?.('[data-reorder-index]');
    const card = entry ? section.querySelector(`.editor-card[data-index="${CSS.escape(entry.dataset.reorderIndex)}"]`) : null;
    const focusTarget = card || (target === 'profile' ? document.getElementById('profile') : section);
    (card || section).classList.add('is-canvas-linked');
    setTimeout(() => {
      (card || (target === 'profile' ? document.getElementById('profile') : section))?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      if (focusField) (focusTarget?.matches?.('input, textarea') ? focusTarget : focusTarget?.querySelector('input, textarea'))?.focus({ preventScroll: true });
    }, 60);
  }
  let downAt = null;
  window.addEventListener('pointerdown', (event) => {
    downAt = event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
  }, true);
  // pointerup, not click: the Studio's own handlers stop some click events on the page.
  window.addEventListener('pointerup', (event) => {
    if (event.button !== 0 || !downAt) return;
    if (suppressShiftSelectionClick || event.shiftKey || selectedKeys().length > 1) return;
    if (event.target.isContentEditable || event.target.closest?.('[contenteditable="plaintext-only"], .inline-canvas-editable')) return;
    const itemNode = event.target.closest?.('#livePreview [data-freeform-item]');
    if (!itemNode || event.target.closest('button, a, .freeform-resize-handle')) return;
    if (Math.hypot(event.clientX - downAt.x, event.clientY - downAt.y) > 4) return; // that was a drag
    const target = event.target;
    setTimeout(() => openFormFor(itemNode.isConnected ? itemNode : document.querySelector(`#livePreview [data-freeform-item="${CSS.escape(itemNode.dataset.freeformItem)}"]`), target, false), 0);
  }, true);
  document.addEventListener('dblclick', (event) => {
    const itemNode = event.target.closest?.('#livePreview [data-freeform-item]');
    if (!itemNode || event.target.isContentEditable) return;
    openFormFor(itemNode, event.target, true);
  });

  /* ---------- Toolbar on the selected block ---------- */
  const toolbar = document.createElement('div');
  toolbar.className = 'block-toolbar';
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', 'Selected block');
  toolbar.hidden = true;
  toolbar.innerHTML = `
    <span class="block-toolbar-name" id="blockToolbarName"></span>
    <span class="block-toolbar-sep" aria-hidden="true"></span>
    <button type="button" data-block-cmd="page-menu" title="Move to another page" aria-haspopup="menu">${icon('page')}<span>Page</span></button>
    <button type="button" data-block-cmd="duplicate" title="Duplicate (Ctrl+D)" aria-label="Duplicate">${icon('duplicate')}</button>
    <button type="button" data-block-cmd="copy" title="Copy (Ctrl+C)" aria-label="Copy">${icon('copy')}</button>
    <button type="button" data-block-cmd="cut" title="Cut (Ctrl+X), then paste on any page" aria-label="Cut">${icon('cut')}</button>
    <button type="button" data-block-cmd="merge" hidden>Merge</button>
    <button type="button" data-block-cmd="group" hidden>Group</button>
    <button type="button" data-block-cmd="align-menu" hidden aria-haspopup="menu">Align</button>
    <button type="button" data-block-cmd="lock" title="Lock position" aria-label="Lock position">${icon('lock')}</button>
    <span class="block-toolbar-sep" aria-hidden="true"></span>
    <button type="button" data-block-cmd="remove" class="is-danger" title="Remove from the page (Delete)" aria-label="Remove from the page">${icon('remove')}</button>`;
  document.body.appendChild(toolbar);

  const menu = document.createElement('div');
  menu.className = 'block-menu';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  document.body.appendChild(menu);

  function syncToolbar() {
    const keys = selectedKeys();
    const key = selectedKey();
    const node = key && document.querySelector(`#livePreview [data-freeform-item="${CSS.escape(key)}"]`);
    const stage = $('.canvas-stage');
    const nodes = keys.map((selectedKey) => document.querySelector(`#livePreview [data-freeform-item="${CSS.escape(selectedKey)}"]`)).filter(Boolean);
    if (!node || !nodes.length || !stage || !node.offsetParent || document.body.classList.contains('block-dragging')) { toolbar.hidden = true; return; }
    const item = layoutNow().items[key];
    const multi = keys.length > 1;
    toolbar.querySelector('#blockToolbarName').textContent = multi ? `${keys.length} selected` : label(key, item);
    toolbar.querySelector('#blockToolbarName').title = multi ? 'Drag any selected item to move the selection. Shift-click to add or remove items.' : label(key, item);
    toolbar.setAttribute('aria-label', multi ? `${keys.length} items selected` : 'Selected block');
    const merge = toolbar.querySelector('[data-block-cmd="merge"]');
    merge.hidden = !canMergeKeys(keys);
    merge.title = merge.hidden ? '' : `Merge matching ${mergeIdentity(key, item).title} items into one`;
    merge.setAttribute('aria-label', merge.title || 'Merge matching items');
    const groupButton = toolbar.querySelector('[data-block-cmd="group"]');
    groupButton.hidden = !multi;
    const selectedItems = keys.map((selectedKey) => layoutNow().items[selectedKey]).filter(Boolean);
    const groupIds = [...new Set(selectedItems.map((selectedItem) => selectedItem.groupId).filter(Boolean))];
    const isGrouped = groupIds.length === 1 && selectedItems.every((selectedItem) => selectedItem.groupId === groupIds[0]);
    groupButton.textContent = isGrouped ? 'Ungroup' : 'Group';
    groupButton.title = isGrouped ? 'Ungroup items (Ctrl+G)' : 'Keep these items together (Ctrl+G)';
    toolbar.querySelector('[data-block-cmd="align-menu"]').hidden = !multi;
    const lock = toolbar.querySelector('[data-block-cmd="lock"]');
    const allLocked = selectedItems.length > 0 && selectedItems.every((selectedItem) => selectedItem.locked);
    lock.innerHTML = `${icon(allLocked ? 'unlock' : 'lock')}<span>${allLocked ? 'Unlock' : 'Lock'}</span>`;
    lock.title = allLocked ? 'Unlock position' : 'Lock position';
    lock.setAttribute('aria-label', lock.title);
    lock.setAttribute('aria-pressed', String(allLocked));
    const rects = nodes.map((selectedNode) => selectedNode.getBoundingClientRect());
    const rect = {
      left: Math.min(...rects.map((box) => box.left)),
      right: Math.max(...rects.map((box) => box.right)),
      top: Math.min(...rects.map((box) => box.top)),
      bottom: Math.max(...rects.map((box) => box.bottom))
    };
    const stageRect = stage.getBoundingClientRect();
    if (rect.bottom < stageRect.top + 8 || rect.top > stageRect.bottom - 8) { toolbar.hidden = true; return; }
    toolbar.hidden = false;
    const height = toolbar.offsetHeight || 36;
    const width = toolbar.offsetWidth || 320;
    let top = rect.top - height - 8;
    if (top < stageRect.top + 4) top = Math.min(rect.bottom + 8, stageRect.bottom - height - 4);
    const left = Math.max(stageRect.left + 6, Math.min(rect.left, stageRect.right - width - 6));
    toolbar.style.top = `${Math.round(top)}px`;
    toolbar.style.left = `${Math.round(left)}px`;
  }
  window.cvbuildrSyncBlockToolbar = syncToolbar;

  function closeMenu() { menu.hidden = true; menu.innerHTML = ''; }
  function openMenu(x, y, entries) {
    menu.innerHTML = entries.map((entry) => (entry === '-'
      ? '<div class="block-menu-sep" role="separator"></div>'
      : `<button type="button" role="menuitem" data-menu-cmd="${entry.cmd}" ${entry.arg != null ? `data-menu-arg="${entry.arg}"` : ''} ${entry.disabled ? 'disabled' : ''} class="${entry.danger ? 'is-danger' : ''}">${entry.icon ? icon(entry.icon) : '<span class="block-menu-pad"></span>'}<span>${entry.label}</span>${entry.key ? `<kbd>${entry.key}</kbd>` : ''}</button>`)).join('');
    menu.hidden = false;
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    menu.style.left = `${Math.max(6, Math.min(x, innerWidth - w - 6))}px`;
    menu.style.top = `${Math.max(6, Math.min(y, innerHeight - h - 6))}px`;
    menu.querySelector('button:not([disabled])')?.focus();
  }
  function pageEntries(key) {
    const keys = selectedKeys();
    const item = layoutNow().items[key];
    const current = Number(item?.page) || 1;
    const list = Array.from({ length: pageCount() }, (_, index) => index + 1)
      .map((page) => ({ cmd: 'move', arg: page, label: page === current ? `Page ${page} (current)` : `Move ${keys.length > 1 ? 'selection' : 'item'} to page ${page}`, disabled: page === current, icon: 'page' }));
    return [...list, { cmd: 'move', arg: 'new', label: `Move ${keys.length > 1 ? 'selection' : 'item'} to a new page`, icon: 'plus' }];
  }
  function alignEntries() {
    const canDistribute = selectedKeys().length > 2;
    return [
      { cmd: 'align-action', arg: 'left', label: 'Align left edges' },
      { cmd: 'align-action', arg: 'center', label: 'Align centers horizontally' },
      { cmd: 'align-action', arg: 'right', label: 'Align right edges' },
      '-',
      { cmd: 'align-action', arg: 'top', label: 'Align top edges' },
      { cmd: 'align-action', arg: 'middle', label: 'Align centers vertically' },
      { cmd: 'align-action', arg: 'bottom', label: 'Align bottom edges' },
      '-',
      { cmd: 'align-action', arg: 'distribute-horizontal', label: 'Distribute horizontally', disabled: !canDistribute },
      { cmd: 'align-action', arg: 'distribute-vertical', label: 'Distribute vertically', disabled: !canDistribute }
    ];
  }
  function blockMenuEntries(key) {
    const keys = selectedKeys();
    const item = layoutNow().items[key];
    const entries = [
      '-',
      { cmd: 'copy', label: 'Copy', key: 'Ctrl+C', icon: 'copy' },
      { cmd: 'cut', label: 'Cut', key: 'Ctrl+X', icon: 'cut' },
      { cmd: 'paste', label: 'Paste', key: 'Ctrl+V', icon: 'paste', disabled: !freeformClipboardItem?.item },
      { cmd: 'duplicate', label: 'Duplicate', key: 'Ctrl+D', icon: 'duplicate' },
    ];
    if (keys.length > 1) {
      entries.push('-', { cmd: 'group', label: 'Group / ungroup', icon: 'duplicate' }, ...alignEntries());
      if (canMergeKeys(keys)) entries.push({ cmd: 'merge', label: 'Merge matching items', icon: 'duplicate' });
    }
    entries.push('-', ...pageEntries(key), '-', { cmd: 'lock', label: keys.length > 1 ? 'Lock / unlock selection' : item?.locked ? 'Unlock position' : 'Lock position', icon: item?.locked ? 'unlock' : 'lock' }, { cmd: 'remove', label: keys.length > 1 ? `Remove ${keys.length} items` : 'Remove from the page', key: 'Delete', icon: 'remove', danger: true });
    return entries;
  }
  function runMenu(cmd, arg) {
    closeMenu();
    if (cmd === 'move') commands.moveToPage(arg === 'new' ? 'new' : Number(arg));
    else if (cmd === 'paste') commands.paste(Number(arg) || undefined);
    else if (cmd === 'align-action') commands.align(arg);
    else if (cmd === 'add-page') document.querySelector('[data-action="add-layout-page"], [data-bottom-action="add-page"]')?.click();
    else if (cmd === 'lock') commands.toggleLock();
    else commands[cmd]?.();
  }

  toolbar.addEventListener('pointerdown', (event) => event.stopPropagation());
  toolbar.addEventListener('click', (event) => {
    const button = event.target.closest('[data-block-cmd]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const cmd = button.dataset.blockCmd;
    if (cmd === 'page-menu') {
      const rect = button.getBoundingClientRect();
      openMenu(rect.left, rect.bottom + 4, pageEntries(selectedKey()));
      return;
    }
    if (cmd === 'align-menu') {
      const rect = button.getBoundingClientRect();
      openMenu(rect.left, rect.bottom + 4, alignEntries());
      return;
    }
    if (cmd === 'lock') commands.toggleLock();
    else commands[cmd]?.();
  });
  menu.addEventListener('pointerdown', (event) => event.stopPropagation());
  menu.addEventListener('click', (event) => {
    const button = event.target.closest('[data-menu-cmd]');
    if (!button || button.disabled) return;
    event.preventDefault();
    event.stopPropagation();
    runMenu(button.dataset.menuCmd, button.dataset.menuArg);
  });
  menu.addEventListener('keydown', (event) => {
    const items = [...menu.querySelectorAll('button:not([disabled])')];
    const index = items.indexOf(document.activeElement);
    if (event.key === 'ArrowDown') { event.preventDefault(); items[(index + 1) % items.length]?.focus(); }
    if (event.key === 'ArrowUp') { event.preventDefault(); items[(index - 1 + items.length) % items.length]?.focus(); }
    if (event.key === 'Escape') { event.preventDefault(); closeMenu(); }
  });
  document.addEventListener('pointerdown', (event) => { if (!menu.hidden && !menu.contains(event.target)) closeMenu(); });

  /* Right-click on the page */
  document.addEventListener('contextmenu', (event) => {
    const page = event.target.closest?.('#livePreview .paper.editor-paper');
    if (!page || !activeCV || activeCV.layoutMode !== 'freeform') return;
    // Highlighted text keeps the browser's own menu (copy / paste text).
    const textSelection = window.getSelection?.();
    if (textSelection && !textSelection.isCollapsed && page.contains(textSelection.anchorNode)) return;
    event.preventDefault();
    if (typeof rememberFreeformPastePoint === 'function') rememberFreeformPastePoint(event);
    const pages = [...document.querySelectorAll('#livePreview .paper.editor-paper')];
    const pageNo = pages.indexOf(page) + 1;
    const itemNode = event.target.closest('[data-freeform-item]');
    if (itemNode) {
      const key = itemNode.dataset.freeformItem;
      const keys = selectedKeys();
      window.cvbuildrSetFreeformSelection?.(keys.includes(key) ? keys : [key], key);
      syncToolbar();
      openMenu(event.clientX, event.clientY, blockMenuEntries(key));
      return;
    }
    openMenu(event.clientX, event.clientY, [
      { cmd: 'paste', arg: pageNo, label: freeformClipboardItem?.cutKey ? `Paste “${freeformClipboardItem.label}” here` : 'Paste here', key: 'Ctrl+V', icon: 'paste', disabled: !freeformClipboardItem?.item },
      { cmd: 'add-page', label: 'Add a page', icon: 'plus' }
    ]);
  });

  /* Keyboard. Registered on window so it runs before the older document-level shortcuts. */
  window.addEventListener('keydown', (event) => {
    if (!document.body.classList.contains('studio-body') || isEditingText(event.target)) return;
    if (event.target.closest?.('.ui-dialog, dialog[open]')) return;
    const key = event.key.toLowerCase();
    const mod = event.ctrlKey || event.metaKey;
    const hasSelection = Boolean(selectedKey());
    const stop = () => { event.preventDefault(); event.stopImmediatePropagation(); };
    if (mod && key === 'z' && !event.shiftKey) { stop(); undoLayoutChange(); return; }
    if (mod && (key === 'y' || (key === 'z' && event.shiftKey))) { stop(); redoLayoutChange(); return; }
    if (mod && key === 'v') { stop(); commands.paste(); return; }
    if (!hasSelection) return;
    if (mod && key === 'g') { stop(); commands.group(); return; }
    if (mod && key === 'c') { stop(); commands.copy(); return; }
    if (mod && key === 'x') { stop(); commands.cut(); return; }
    if (mod && key === 'd') { stop(); commands.duplicate(); return; }
    if (!mod && (key === 'delete' || key === 'backspace')) { stop(); commands.remove(); return; }
    if (!mod && key === 'escape') { stop(); closeMenu(); freeformSelectionVisible = false; clearFreeformSelection?.(); syncToolbar(); return; }
    if (!mod && key === 'enter') { stop(); commands.edit(undefined, true); return; }
    const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
    if (!mod && arrows[key]) {
      stop();
      const step = event.shiftKey ? 5 : 1;
      commands.nudge(arrows[key][0] * step, arrows[key][1] * step);
    }
  }, true);

  /* Keep the toolbar on the block while you scroll, zoom, drag or re-render. */
  let queued = false;
  const queueSync = () => { if (queued) return; queued = true; setTimeout(() => { queued = false; syncToolbar(); }, 30); };
  const preview = $('#livePreview');
  if (preview) new MutationObserver(queueSync).observe(preview, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
  $('.canvas-stage')?.addEventListener('scroll', queueSync, { passive: true });
  window.addEventListener('resize', queueSync);
  document.addEventListener('pointerdown', (event) => {
    if (event.target.closest?.('#livePreview [data-freeform-item]') && event.button === 0) {
      document.body.classList.add('block-dragging');
      toolbar.hidden = true;
    }
  }, true);
  document.addEventListener('pointerup', () => { document.body.classList.remove('block-dragging'); queueSync(); }, true);
  document.addEventListener('click', queueSync);
  /* eslint-enable no-undef */
})();

/* Pages: an empty page is marked on the canvas (with a one-click delete) and left out of the PDF;
   deleting a page that still has blocks asks first. */
(function () {
  'use strict';
  /* eslint-disable no-undef */
  function markEmptyPages() {
    if (!activeCV || activeCV.layoutMode !== 'freeform') return;
    const pages = [...document.querySelectorAll('#livePreview .paper.editor-paper')];
    pages.forEach((page, index) => {
      const empty = pages.length > 1 && !page.querySelector('.freeform-item');
      page.classList.toggle('is-empty-page', empty);
      const hint = page.querySelector(':scope > .empty-page-hint');
      if (empty && !hint) {
        page.insertAdjacentHTML('beforeend', `<div class="empty-page-hint" contenteditable="false"><strong>Page ${index + 1} is empty</strong><span>It won’t be included in the PDF. Paste or move a block here, or delete the page.</span><button type="button" class="btn small" data-delete-empty-page="${index + 1}">Delete page</button></div>`);
      } else if (!empty && hint) hint.remove();
    });
  }
  let queued = false;
  const preview = document.getElementById('livePreview');
  if (preview) {
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      setTimeout(() => { queued = false; markEmptyPages(); }, 50);
    }).observe(preview, { childList: true });
  }
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-delete-empty-page]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    pushStudioUndoSnapshot();
    activeFreeformPage = Number(button.dataset.deleteEmptyPage) || activeFreeformPage;
    baseChange(-1);
  }, true);

  const baseChange = changeLayoutPageCount;
  changeLayoutPageCount = async function (delta) {
    if (delta < 0 && activeCV) {
      const layout = getFreeformLayout(activeCV);
      const page = activeFreeformPage || Math.max(1, Number(layout.pageCount) || 1);
      const onPage = Object.entries(layout.items).filter(([, item]) => (Number(item.page) || 1) === page && !item.hidden);
      if (onPage.length && Math.max(1, Number(layout.pageCount) || 1) > 1) {
        const names = onPage.map(([key, item]) => freeformItemLabel(key, item)).slice(0, 4).join(', ');
        const ok = await uiConfirm(`Page ${page} still has ${onPage.length} block${onPage.length === 1 ? '' : 's'} (${names}). Deleting the page removes them from the CV layout; their text stays in the form. You can undo with Ctrl+Z.`, { title: `Delete page ${page}?`, okLabel: 'Delete page', danger: true });
        if (!ok) return;
      }
    }
    return baseChange(delta);
  };
  /* eslint-enable no-undef */
})();
