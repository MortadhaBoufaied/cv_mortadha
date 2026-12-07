const STORAGE_KEY = 'cvbuildr_cv';
const LIBRARY_STORAGE_KEY = 'cvbuildr_library';
const SELECTED_CV_KEY = 'cvbuildr_selected_cv_id';
const TEMPLATE_KEY = 'cv_template';
const LIBRARY_DATA_VERSION = 8;
const SUPPORTED_CV_TEMPLATES = new Set(['aurora', 'minimal', 'sapphire', 'emerald', 'noir', 'classic', 'legacy-sectionline', 'legacy-sidebar', 'manuscript']);
const MAX_CV_PAGES = 50;
const MAX_CV_LAYOUT_ITEMS = 100;

// The application is same-origin. Do not accept a user-editable API base URL:
// forwarding bearer tokens to a URL stored in web storage would create an avoidable
// token-exfiltration path. These adapters keep guest editing usable when browser
// storage is disabled or quota-limited (the fallback lasts for the current page).
const memoryStorageMaps = { sessionStorage: new Map(), localStorage: new Map() };
const guardedStorageAdapters = new Map();

function getSafeStorage(storageName = 'sessionStorage') {
  if (!['sessionStorage', 'localStorage'].includes(storageName)) throw new Error('Unsupported browser storage.');
  if (guardedStorageAdapters.has(storageName)) return guardedStorageAdapters.get(storageName);
  const memory = memoryStorageMaps[storageName];
  const adapter = {
    getItem(key) {
      const normalized = String(key);
      try {
        const value = window[storageName].getItem(normalized);
        if (value !== null) { memory.set(normalized, value); return value; }
      } catch (_) { /* Fall back to page-memory storage. */ }
      return memory.has(normalized) ? memory.get(normalized) : null;
    },
    setItem(key, value) {
      const normalized = String(key);
      const stored = String(value);
      memory.set(normalized, stored);
      try { window[storageName].setItem(normalized, stored); } catch (_) { /* Page-memory fallback remains available. */ }
    },
    removeItem(key) {
      const normalized = String(key);
      memory.delete(normalized);
      try { window[storageName].removeItem(normalized); } catch (_) { /* Ignore unavailable storage. */ }
    },
    key(index) {
      const keys = new Set(memory.keys());
      try {
        const storage = window[storageName];
        for (let i = 0; i < storage.length; i += 1) {
          const key = storage.key(i);
          if (key !== null) keys.add(key);
        }
      } catch (_) { /* Memory-only mode. */ }
      return [...keys][index] ?? null;
    },
    get length() {
      const keys = new Set(memory.keys());
      try {
        const storage = window[storageName];
        for (let i = 0; i < storage.length; i += 1) {
          const key = storage.key(i);
          if (key !== null) keys.add(key);
        }
      } catch (_) { /* Memory-only mode. */ }
      return keys.size;
    }
  };
  guardedStorageAdapters.set(storageName, adapter);
  return adapter;
}

function getSafeSessionStorage() { return getSafeStorage('sessionStorage'); }
function getSafeLocalStorage() { return getSafeStorage('localStorage'); }

// All API traffic is same-origin; deployment behind a reverse proxy should
// preserve that origin rather than injecting an arbitrary browser-side endpoint.
function getApiBaseUrl() { return ''; }

let CV_LIBRARY_CACHE = null;
let CV_LIBRARY_CACHE_SCOPE = '';

function currentLibraryCacheScope() {
  if (typeof isAdmin === 'function' && isAdmin()) {
    const account = typeof getAccount === 'function' ? getAccount() : {};
    return `admin:${String(account.id || account.email || 'unknown').toLowerCase()}`;
  }
  if (typeof isAuthenticated === 'function' && isAuthenticated()) {
    const account = typeof getAccount === 'function' ? getAccount() : {};
    return `user:${String(account.id || account.email || 'unknown').toLowerCase()}`;
  }
  return 'public-guest';
}

function refreshLibraryCacheScope() {
  const scope = currentLibraryCacheScope();
  if (scope !== CV_LIBRARY_CACHE_SCOPE) {
    CV_LIBRARY_CACHE = null;
    CV_LIBRARY_CACHE_SCOPE = scope;
  }
  return scope;
}

const DEFAULT_FREEFORM_LAYOUT = {
  version: 1,
  page: {
    widthMm: 210,
    heightMm: 297,
    paddingMm: 12
  },
  items: {
    basics: { x: 12, y: 12, width: 186, height: 34, fontSize: 10, locked: false },
    profile: { x: 12, y: 52, width: 186, height: 28, fontSize: 9, locked: false },
    skills: { x: 12, y: 88, width: 58, height: 80, fontSize: 8.5, locked: false },
    experience: { x: 78, y: 88, width: 120, height: 120, fontSize: 8.5, locked: false },
    projects: { x: 78, y: 214, width: 120, height: 48, fontSize: 8.5, locked: false },
    education: { x: 12, y: 174, width: 58, height: 55, fontSize: 8.5, locked: false },
    extras: { x: 12, y: 234, width: 58, height: 44, fontSize: 8, locked: false }
  },
  titleFontSize: 11,
  subtitleFontSize: 11,
  textFontSize: 10.5
};

const FREEFORM_ITEM_LABELS = {
  basics: 'Basics',
  profile: 'Profile',
  skills: 'Skills',
  experience: 'Experience',
  projects: 'Projects',
  education: 'Education',
  extras: 'Extras'
};

const FREEFORM_CATALOG_TYPE_LABELS = {
  contact: 'Contact',
  profile: 'Profile',
  skills: 'Skills',
  experience: 'Experience',
  education: 'Education',
  projects: 'Projects',
  certifications: 'Certifications',
  languages: 'Languages',
  interests: 'Interests',
  volunteering: 'Volunteering',
  links: 'Links & portfolio',
  extras: 'Additional section',
  heading: 'Heading',
  text: 'Text block',
  divider: 'Divider',
  spacer: 'Spacer'
};
const FREEFORM_CATALOG_METADATA_VERSION = 2;

function inferFreeformCatalogTypeId(key = '', item = {}) {
  const validTypes = new Set(Object.keys(FREEFORM_CATALOG_TYPE_LABELS));
  if (Number(item.catalogVersion) === FREEFORM_CATALOG_METADATA_VERSION && validTypes.has(String(item.catalogTypeId || ''))) return String(item.catalogTypeId);
  const keyText = String(key || '').toLocaleLowerCase();
  const headingMarkup = String(item.html || '').match(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i)?.[1] || '';
  const heading = headingMarkup.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&');
  const content = [keyText, item.title, item.label, item.kind, item.target, heading]
    .filter(Boolean).join(' ').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
  if (keyText === 'basics' || /\b(contact|coordonnees|personal details)\b/.test(content)) return 'contact';
  if (/\b(skill|skills|competence|competences)\b/.test(content)) return 'skills';
  if (/\b(language|languages|langue|langues)\b/.test(content)) return 'languages';
  if (/\b(links?|website|websites|sites? web|portfolio|portfolios)\b/.test(content)) return 'links';
  if (/\b(profile|profil|summary|resume|about)\b/.test(content)) return 'profile';
  if (/\b(experience|experiences|emploi|professional history)\b/.test(content)) return 'experience';
  if (/\b(education|formation|academic|etudes)\b/.test(content)) return 'education';
  if (/\b(project|projects|projet|projets)\b/.test(content)) return 'projects';
  if (/\b(certification|certifications|credential)\b/.test(content)) return 'certifications';
  if (/\b(interest|interests|hobby|hobbies|centres? d.interet)\b/.test(content)) return 'interests';
  if (/\b(volunteer|volunteering|association|associative|benevolat)\b/.test(content)) return 'volunteering';
  if (/\b(heading|titre)\b/.test(content) || keyText.startsWith('heading')) return 'heading';
  if (/\b(divider|separator)\b/.test(content) || keyText.startsWith('divider')) return 'divider';
  if (/\b(spacer|spacing)\b/.test(content) || keyText.startsWith('spacer')) return 'spacer';
  if (/\b(extras|additional)\b/.test(content)) return 'extras';
  return 'text';
}

const accountStorageAdapters = new Map();

function isSessionDraftMode() {
  try {
    return new URLSearchParams(window.location.search).get('sessionDraft') === '1';
  } catch (_) {
    return false;
  }
}

function workStorage() {
  const authenticated = typeof isAuthenticated === 'function' && isAuthenticated();
  if (!authenticated || isSessionDraftMode()) return getSafeSessionStorage();
  const account = typeof getAccount === 'function' ? getAccount() : {};
  const identity = String(account.id || account.email || 'unknown').trim().toLowerCase();
  const prefix = `cvbuildr:account:${encodeURIComponent(identity)}:`;
  if (accountStorageAdapters.has(prefix)) return accountStorageAdapters.get(prefix);
  const storage = getSafeLocalStorage();
  const adapter = Object.freeze({
    getItem(key) { return storage.getItem(prefix + String(key)); },
    setItem(key, value) { storage.setItem(prefix + String(key), String(value)); },
    removeItem(key) { storage.removeItem(prefix + String(key)); }
  });
  accountStorageAdapters.set(prefix, adapter);
  return adapter;
}

function clearAccountWorkspace(identity) {
  const normalized = String(identity || '').trim().toLowerCase();
  if (!normalized || typeof window === 'undefined') return;
  const prefix = `cvbuildr:account:${encodeURIComponent(normalized)}:`;
  try {
    const keys = [];
    const storage = getSafeLocalStorage();
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key && key.startsWith(prefix)) keys.push(key);
    }
    keys.forEach((key) => storage.removeItem(key));
    accountStorageAdapters.delete(prefix);
  } catch (error) {
    console.warn('Could not clear this account workspace from local storage', error);
  }
}

const FAVORITE_TEMPLATES = [
  {
    id: 'legacy-sectionline',
    name: 'Classic Section Lines',
    tone: 'Favorite section-line layout',
    origin: 'Pinned design'
  },
  {
    id: 'legacy-sidebar',
    name: 'Mortadha Boufaied',
    tone: 'Two-column CV with a left sidebar',
    origin: 'Published by admin'
  },
  {
    id: 'manuscript',
    name: 'Manuscript Editorial',
    tone: 'Favorite editorial layout',
    origin: 'Pinned design'
  }
];

const CORE_TEMPLATES = [
  { id: 'aurora', name: 'Aurora Tech', tone: 'Split modern' },
  { id: 'minimal', name: 'Minimal Executive', tone: 'Clean ATS' },
  { id: 'sapphire', name: 'Sapphire Sidebar', tone: 'Structured' },
  { id: 'emerald', name: 'Emerald Developer', tone: 'Fresh accent' },
  { id: 'noir', name: 'Luxury Noir', tone: 'Dark visual' },
  { id: 'classic', name: 'ATS Classic', tone: 'Traditional' }
];

function getTemplateCatalog() {
  return [...FAVORITE_TEMPLATES, ...CORE_TEMPLATES].map((template) => ({
    ...template,
    ownerRole: 'ADMIN',
    createdBy: 'admin'
  }));
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function toFiniteNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

const CP1252_ENCODE_MAP = {
  0x20AC: 0x80,
  0x201A: 0x82,
  0x0192: 0x83,
  0x201E: 0x84,
  0x2026: 0x85,
  0x2020: 0x86,
  0x2021: 0x87,
  0x02C6: 0x88,
  0x2030: 0x89,
  0x0160: 0x8A,
  0x2039: 0x8B,
  0x0152: 0x8C,
  0x017D: 0x8E,
  0x2018: 0x91,
  0x2019: 0x92,
  0x201C: 0x93,
  0x201D: 0x94,
  0x2022: 0x95,
  0x2013: 0x96,
  0x2014: 0x97,
  0x02DC: 0x98,
  0x2122: 0x99,
  0x0161: 0x9A,
  0x203A: 0x9B,
  0x0153: 0x9C,
  0x017E: 0x9E,
  0x0178: 0x9F
};

const UTF8_DECODER = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: false }) : null;

function encodeWindows1252(text = '') {
  const bytes = [];
  for (const char of String(text)) {
    const code = char.codePointAt(0);
    if (CP1252_ENCODE_MAP[code] !== undefined) bytes.push(CP1252_ENCODE_MAP[code]);
    else if (code <= 0xFF) bytes.push(code);
    else return null;
  }
  return new Uint8Array(bytes);
}

function mojibakeScore(text = '') {
  const value = String(text);
  const markers = value.match(/Ã|Â|â€|â‚|â„|â€“|â€”|â€¢|ƒ|�/g);
  return (markers || []).length * 2 + (value.includes('�') ? 20 : 0);
}

function decodeMojibakeOnce(text = '') {
  if (!UTF8_DECODER) return String(text);
  const bytes = encodeWindows1252(text);
  return bytes ? UTF8_DECODER.decode(bytes) : String(text);
}

const LITERAL_MOJIBAKE_REPLACEMENTS = [
  ['\u00c3\u0192\u00c2\u00a9', 'é'],
  ['\u00c3\u0192\u00c2\u00a8', 'è'],
  ['\u00c3\u0192\u00c2\u00aa', 'ê'],
  ['\u00c3\u0192\u00c2\u00ab', 'ë'],
  ['\u00c3\u0192\u00c2\u00a0', 'à'],
  ['\u00c3\u0192\u00c2\u00a2', 'â'],
  ['\u00c3\u0192\u00c2\u00a7', 'ç'],
  ['\u00c3\u0192\u00c2\u00ae', 'î'],
  ['\u00c3\u0192\u00c2\u00af', 'ï'],
  ['\u00c3\u0192\u00c2\u00b4', 'ô'],
  ['\u00c3\u0192\u00c2\u00bb', 'û'],
  ['\u00c3\u0192\u00c2\u00b9', 'ù'],
  ['\u00c3\u0192\u00c2\u2030', 'É'],
  ['\u00c3\u0192\u00c2\u02c6', 'È'],
  ['\u00c3\u0192\u00c2\u20ac', 'À'],
  ['\u00c3\u0192\u00c2\u2021', 'Ç'],
  ['\u00c3\u0192\u00e2\u20ac\u00b0', 'É'],
  ['\u00c3\u0192\u00e2\u20ac\u02dc', 'È'],
  ['\u00c3\u0192\u00e2\u20ac\u00a1', 'Ç'],
  ['\u00c3\u00a2\u00e2\u201a\u00ac\u00e2\u201e\u00a2', '’'],
  ['\u00c3\u00a2\u00e2\u201a\u00ac\u00c5\u201c', '“'],
  ['\u00c3\u00a2\u00e2\u201a\u00ac\u00ef\u00bf\u00bd', '”'],
  ['\u00c3\u00a2\u00e2\u201a\u00ac\u00e2\u20ac\u0153', '–'],
  ['\u00c3\u00a2\u00e2\u201a\u00ac\u00e2\u20ac\u009d', '—'],
  ['\u00c3\u00a2\u00e2\u201a\u00ac\u00c2\u00a2', '•'],
  ['\u00c3\u201a\u00c2\u0092', '’'],
  ['\u00c3\u201a\u00c2\u0096', '–'],
  ['\u00c3\u201a\u00c2\u2013', '–'],
  ['\u00c2\u0092', '’'],
  ['\u00c2\u0096', '–']
];

function applyLiteralMojibakeReplacements(text = '') {
  let next = String(text);
  LITERAL_MOJIBAKE_REPLACEMENTS.forEach(([bad, good]) => {
    next = next.split(bad).join(good);
  });
  return next;
}

function replaceCommonMojibake(text = '') {
  return applyLiteralMojibakeReplacements(applyLiteralMojibakeReplacements(String(text))
    .replace(/ââ‚¬â„¢/g, "'")
    .replace(/ÂÂ‚¬Â„¢/g, "'")
    .replace(/ÂÂ‚¬â„¢/g, "'")
    .replace(/ââ‚¬â€œ/g, '-')
    .replace(/ââ‚¬“/g, '-')
    .replace(/ÂÂ‚¬“/g, '-')
    .replace(/ÂÂ‚¬â€œ/g, '-')
    .replace(/Ã©/g, 'é')
    .replace(/Ã¨/g, 'è')
    .replace(/Ãª/g, 'ê')
    .replace(/Ã«/g, 'ë')
    .replace(/Ã /g, 'à')
    .replace(/Ã¢/g, 'â')
    .replace(/Ã§/g, 'ç')
    .replace(/Ã®/g, 'î')
    .replace(/Ã¯/g, 'ï')
    .replace(/Ã´/g, 'ô')
    .replace(/Ã»/g, 'û')
    .replace(/Ã¹/g, 'ù')
    .replace(/Ã‰/g, 'É')
    .replace(/Ã€/g, 'À')
    .replace(/Ã‡/g, 'Ç')
    .replace(/â€™/g, '’')
    .replace(/â€œ/g, '“')
    .replace(/â€�/g, '”')
    .replace(/â€“/g, '–')
    .replace(/â€”/g, '—')
    .replace(/â€¢/g, '•')
    .replace(/Ê¼/g, '’'));
}

function repairMojibakeText(value = '') {
  let current = replaceCommonMojibake(value);
  let currentScore = mojibakeScore(current);
  if (!currentScore) return current;
  for (let index = 0; index < 3; index += 1) {
    const next = replaceCommonMojibake(decodeMojibakeOnce(current));
    const nextScore = mojibakeScore(next);
    if (next.includes('�') || nextScore >= currentScore) break;
    current = next;
    currentScore = nextScore;
    if (!currentScore) break;
  }
  return current;
}

function repairTextTree(value) {
  if (typeof value === 'string') return repairMojibakeText(value);
  if (Array.isArray(value)) return value.map(repairTextTree);
  if (value && typeof value === 'object') {
    Object.keys(value).forEach((key) => {
      value[key] = repairTextTree(value[key]);
    });
  }
  return value;
}

function migrateSampleFrenchLabels(cv = {}) {
  if (cv.id !== 'sample-fullstack') return cv;
  if (cv.basics?.address === 'Gabes, Tunisia') cv.basics.address = 'Gabès, Tunisie';
  (cv.education || []).forEach((item) => {
    if (item.date === '2025 - Present') item.date = '2025 - Présent';
    if (item.institution === 'INSTITUT SUPÉRIEUR DES ETUDES DE TECHNOLOGIES DE SFAX') {
      item.institution = 'INSTITUT SUPÉRIEUR DES ÉTUDES DE TECHNOLOGIES DE SFAX';
    }
  });
  return cv;
}

function stripLeakedRemoveControlMarkup(markup = '') {
  return String(markup || '')
    .replace(/(?:&times;|&#215;|&#x0*d7;|[×✕✖])(?=\s*<button\b(?=[^>]*(?:canvas-item-remove|structured-remove-block|data-action\s*=\s*["']remove-))[^>]*>)/gi, '')
    .replace(/<button\b(?=[^>]*(?:canvas-item-remove|structured-remove-block|data-action\s*=\s*["']remove-))[^>]*>[\s\S]*?<\/button\s*>/gi, '');
}

function normalizeFreeformMarkup(markup = '') {
  const cleaned = stripLeakedRemoveControlMarkup(markup);
  return typeof sanitizeCvMarkup === 'function' ? sanitizeCvMarkup(cleaned) : cleaned;
}

function stripLeakedRemoveGlyphText(value = '') {
  return String(value ?? '').replace(/[\s\u00a0]*(?:[×✕✖]|%c3%97|%e2%9c%95|%e2%9c%96|&times;|&#215;|&#x0*d7;)\s*$/iu, '').trimEnd();
}

function rekeyFreeformItemCopy(item = {}, itemId = '') {
  const nextId = /^[a-zA-Z0-9_-]{1,48}$/.test(String(itemId || '')) ? String(itemId) : String(item.itemId || 'item');
  return {
    ...item,
    itemId: nextId,
    id: nextId,
    fields: Array.isArray(item.fields) ? item.fields.map((field, index) => ({
      ...field,
      id: `${nextId}-f${index + 1}`
    })) : []
  };
}

function normalizeFreeformItem(item = {}, fallback = {}, key = '') {
  const hasCurrentCatalogMetadata = Number(item.catalogVersion) === FREEFORM_CATALOG_METADATA_VERSION;
  const fontFamily = ['inter', 'segoe', 'arial', 'georgia'].includes(item.fontFamily)
    ? item.fontFamily
    : (['inter', 'segoe', 'arial', 'georgia'].includes(fallback.fontFamily) ? fallback.fontFamily : '');
  const roleFontSize = (value) => {
    const number = toFiniteNumber(value, NaN);
    return Number.isFinite(number) ? Math.max(6, Math.min(32, number)) : undefined;
  };
  const itemId = /^[a-zA-Z0-9_-]{1,48}$/.test(String(item.itemId || item.id || ''))
    ? String(item.itemId || item.id)
    : (String(key || '').slice(0, 48) || 'item');
  const catalogTypeId = inferFreeformCatalogTypeId(key, item);
  const catalogDesignId = hasCurrentCatalogMetadata && /^[a-zA-Z0-9_-]{1,48}$/.test(String(item.catalogDesignId || item.designId || ''))
    ? String(item.catalogDesignId || item.designId)
    : 'original';
  const usedFieldIds = new Set();
  const fields = Array.isArray(item.fields) ? item.fields.slice(0, 200).map((field, index) => {
    const content = stripLeakedRemoveGlyphText(field?.content ?? field?.text ?? '').slice(0, 12000);
    const candidateId = String(field?.id || '');
    let fieldId = /^[a-zA-Z0-9_-]{1,64}$/.test(candidateId) && candidateId.startsWith(`${itemId}-`)
      ? candidateId
      : `${itemId}-f${index + 1}`;
    if (usedFieldIds.has(fieldId)) fieldId = `${itemId}-f${index + 1}`;
    let suffix = 2;
    while (usedFieldIds.has(fieldId)) fieldId = `${itemId}-f${index + 1}-${suffix++}`.slice(0, 64);
    usedFieldIds.add(fieldId);
    return { ...field, id: fieldId, subtitle: stripLeakedRemoveGlyphText(field?.subtitle || '').slice(0, 12000), content, text: content };
  }) : [];
  return {
    ...item,
    ...(typeof item.html === 'string' ? { html: normalizeFreeformMarkup(item.html) } : {}),
    contentSchemaVersion: 2,
    itemId,
    id: itemId,
    typeId: catalogTypeId,
    designId: catalogDesignId,
    fields,
    x: Math.max(-1000, Math.min(1000, toFiniteNumber(item.x, fallback.x))),
    y: Math.max(-1000, Math.min(1000, toFiniteNumber(item.y, fallback.y))),
    width: Math.max(12, Math.min(420, toFiniteNumber(item.width, fallback.width))),
    height: Math.max(10, Math.min(594, toFiniteNumber(item.height, fallback.height))),
    fontSize: Math.max(6, Math.min(32, toFiniteNumber(item.fontSize, fallback.fontSize))),
    titleFontSize: roleFontSize(item.titleFontSize),
    subtitleFontSize: roleFontSize(item.subtitleFontSize),
    textFontSize: roleFontSize(item.textFontSize),
    fontFamily,
    textAlign: ['left', 'center', 'right'].includes(item.textAlign) ? item.textAlign : 'left',
    page: Math.max(1, Math.min(MAX_CV_PAGES, Math.round(toFiniteNumber(item.page, fallback.page || 1)))),
    groupId: typeof item.groupId === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(item.groupId) ? item.groupId : '',
    catalogVersion: FREEFORM_CATALOG_METADATA_VERSION,
    catalogTypeId,
    catalogDesignId,
    locked: Boolean(item.locked)
  };
}

function normalizeFreeformLayout(layout = {}) {
  layout = layout && typeof layout === 'object' && !Array.isArray(layout) ? layout : {};
  const defaults = clone(DEFAULT_FREEFORM_LAYOUT);
  const page = {
    widthMm: Math.max(100, Math.min(420, toFiniteNumber(layout.page?.widthMm, defaults.page.widthMm))),
    heightMm: Math.max(140, Math.min(594, toFiniteNumber(layout.page?.heightMm, defaults.page.heightMm))),
    paddingMm: Math.max(0, Math.min(40, toFiniteNumber(layout.page?.paddingMm, defaults.page.paddingMm)))
  };
  const sourceItems = layout.items && typeof layout.items === 'object' && !Array.isArray(layout.items) && Object.keys(layout.items).length ? layout.items : defaults.items;
  const items = {};
  Object.entries(sourceItems).slice(0, MAX_CV_LAYOUT_ITEMS).forEach(([key, item]) => {
    if (!/^[a-zA-Z0-9_-]{1,48}$/.test(key) || !item || typeof item !== 'object' || Array.isArray(item)) return;
    const fallback = defaults.items[key] || { x: 12, y: 12, width: 80, height: 32, fontSize: 9, locked: false, page: 1 };
    items[key] = normalizeFreeformItem(item, fallback, key);
  });
  const usedItemIds = new Set();
  Object.entries(items).forEach(([key, item]) => {
    let itemId = item.itemId;
    if (usedItemIds.has(itemId)) itemId = key;
    let suffix = 2;
    while (usedItemIds.has(itemId)) itemId = `${key}-${suffix++}`.slice(0, 48);
    usedItemIds.add(itemId);
    if (itemId !== item.itemId) items[key] = normalizeFreeformItem({ ...item, itemId, id: itemId }, defaults.items[key] || {}, key);
  });
  const maxItemPage = Math.max(1, ...Object.values(items).map((item) => item.page || 1));
  const pageCount = Math.max(maxItemPage, Math.min(MAX_CV_PAGES, Math.round(toFiniteNumber(layout.pageCount, maxItemPage))));
  const removedKeys = Array.isArray(layout.removedKeys)
    ? [...new Set(layout.removedKeys.map(String).filter((key) => /^[a-zA-Z0-9_-]{1,48}$/.test(key)))].slice(0, MAX_CV_LAYOUT_ITEMS)
    : [];
  const titleFontSize = toFiniteNumber(layout.titleFontSize, defaults.titleFontSize || 11);
  const subtitleFontSize = toFiniteNumber(layout.subtitleFontSize, defaults.subtitleFontSize || 11);
  const textFontSize = toFiniteNumber(layout.textFontSize, defaults.textFontSize || 10.5);

  return {
    version: 2,
    page,
    pageCount,
    items,
    removedKeys,
    manualPageCount: Boolean(layout.manualPageCount),
    titleFontSize: Math.max(6, Math.min(32, titleFontSize)),
    subtitleFontSize: Math.max(6, Math.min(32, subtitleFontSize)),
    textFontSize: Math.max(6, Math.min(32, textFontSize))
  };
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
}

function slugify(value = 'cv') {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 42) || 'cv';
}

function uniqueId(base, cvs) {
  const root = slugify(base);
  const existing = new Set((cvs || []).map((item) => item.id));
  if (!existing.has(root)) return root;
  let index = 2;
  while (existing.has(`${root}-${index}`)) index += 1;
  return `${root}-${index}`;
}

function fallbackLibrary() {
  const cv = clone(window.DEFAULT_SAMPLE_CV || {});
  cv.id = cv.id || 'sample-fullstack';
  cv.title = cv.title || 'Sample Full Stack Developer';
  cv.template = cv.template || 'aurora';
  return { version: 1, defaultCvId: cv.id, cvs: [cv] };
}

function sanitizeCvColor(value, fallback = '') {
  const color = String(value || '').trim();
  return /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(color) ? color.toLowerCase() : fallback;
}

function sanitizeCvUrl(value, { image = false } = {}) {
  const raw = String(value || '').trim().replace(/(?:×|✕|✖|%c3%97|%e2%9c%95|%e2%9c%96|&times;|&#215;|&#x0*d7;)$/i, '');
  if (!raw) return '';
  if (image && /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(raw) && raw.length <= 1_500_000) return raw;
  if (raw.length > 2048 || /[\u0000-\u001f\u007f]/.test(raw) || raw.startsWith('//') || raw.includes('\\')) return '';
  if (/^(?:javascript|vbscript|file|data):/i.test(raw)) return '';
  try {
    if (image && /^\/api\/photos\/[a-zA-Z0-9._-]+$/.test(raw)) return raw;
    const url = new URL(raw, typeof location !== 'undefined' ? location.href : 'https://cvbuildr.invalid/');
    if (url.username || url.password) return '';
    if (image) return ['http:', 'https:'].includes(url.protocol) ? raw : '';
    if (['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol)) return raw;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(raw) && /^(?:\/?|\.\.?\/)[\w./% -]+(?:[?#][^\s]*)?$/.test(raw)) return raw;
    return '';
  } catch (_) {
    return '';
  }
}

function normalizeCV(cv, index = 0) {
  const item = repairTextTree(clone(cv || {}));
  item.id = item.id || uniqueId(item.title || item.basics?.name || `cv-${index + 1}`, []);
  item.title = item.title || item.basics?.name || `CV ${index + 1}`;
  item.template = SUPPORTED_CV_TEMPLATES.has(item.template) ? item.template : 'aurora';
  item.tags = Array.isArray(item.tags) ? item.tags : [];
  const textValue = (value) => (typeof value === 'string' || typeof value === 'number')
    ? stripLeakedRemoveGlyphText(value).slice(0, 12000)
    : '';
  const objectList = (value) => Array.isArray(value) ? value.slice(0, 100).filter((entry) => entry && typeof entry === 'object' && !Array.isArray(entry)) : [];
  const textList = (value) => Array.isArray(value) ? value.slice(0, 100).map(textValue).filter(Boolean) : [];
  item.basics = item.basics && typeof item.basics === 'object' && !Array.isArray(item.basics) ? item.basics : {};
  item.profile = textValue(item.profile);
  item.skills = objectList(item.skills).map((group) => ({
    ...group,
    category: textValue(group.category),
    items: textList(group.items)
  }));
  item.experience = objectList(item.experience).map((entry) => ({
    ...entry,
    role: textValue(entry.role), company: textValue(entry.company), location: textValue(entry.location),
    start: textValue(entry.start), end: textValue(entry.end), summary: textValue(entry.summary),
    bullets: textList(entry.bullets)
  }));
  item.projects = objectList(item.projects).map((project) => ({
    ...project,
    title: textValue(project.title), year: textValue(project.year), description: textValue(project.description),
    stack: textList(project.stack), link: textValue(project.link), url: textValue(project.url)
  }));
  item.education = objectList(item.education).map((entry) => ({
    ...entry,
    institution: textValue(entry.institution), degree: textValue(entry.degree), field: textValue(entry.field),
    location: textValue(entry.location), date: textValue(entry.date)
  }));
  item.certifications = objectList(item.certifications).map((entry) => ({
    ...entry, title: textValue(entry.title)
  }));
  item.languages = objectList(item.languages).map((entry) => ({ ...entry, name: textValue(entry.name), level: textValue(entry.level) }));
  item.interests = textList(item.interests);
  item.volunteering = textList(item.volunteering);
  item.links = Array.isArray(item.links) ? item.links.slice(0, 100).map((value) => sanitizeCvUrl(value)).filter(Boolean) : [];
  item.basics.image = sanitizeCvUrl(item.basics.image, { image: true });
  for (const key of ['github', 'linkedin', 'portfolio']) item.basics[key] = sanitizeCvUrl(item.basics[key]);
  item.projects.forEach((project) => {
    if (project && typeof project === 'object') {
      if (project.link) project.link = sanitizeCvUrl(project.link);
      if (project.url) project.url = sanitizeCvUrl(project.url);
    }
  });
  if (item.designColors && typeof item.designColors === 'object' && !Array.isArray(item.designColors)) {
    const colors = Object.fromEntries(['primary', 'secondary', 'dark']
      .map((key) => [key, sanitizeCvColor(item.designColors[key])])
      .filter(([, value]) => Boolean(value)));
    if (Object.keys(colors).length) item.designColors = colors;
    else delete item.designColors;
  } else if (item.designColors !== undefined) delete item.designColors;
  migrateSampleFrenchLabels(item);
  item.layoutMode = item.layoutMode === 'freeform' ? 'freeform' : 'template';
  item.layout = normalizeFreeformLayout(item.layout);
  return item;
}

function normalizeLibrary(library) {
  const source = library && Array.isArray(library.cvs) && library.cvs.length ? library : fallbackLibrary();
  const sourceVersion = Number(source.version) || 1;
  const seen = new Set();
  const cvs = [];
  source.cvs.slice(0, 100).forEach((raw, index) => {
    const cv = normalizeCV(raw, index);
    if (!cv.id || seen.has(cv.id)) cv.id = uniqueId(cv.title || `cv-${index + 1}`, cvs);
    seen.add(cv.id);
    cvs.push(cv);
  });
  const normalized = {
    version: Math.max(sourceVersion, LIBRARY_DATA_VERSION),
    defaultCvId: cvs.some((cv) => cv.id === source.defaultCvId) ? source.defaultCvId : (cvs[0]?.id || 'sample-fullstack'),
    cvs
  };
  if (sourceVersion < 2) migrateFavoriteTemplates(normalized);
  return normalized;
}

function stripPrivatePersonalFromLibrary(library) {
  const normalized = normalizeLibrary(library);
  const publicCvs = normalized.cvs.filter((cv) => !isPrivatePersonalCv(cv));
  if (!publicCvs.length) return normalized;
  return {
    ...normalized,
    defaultCvId: publicCvs.some((cv) => cv.id === normalized.defaultCvId) ? normalized.defaultCvId : publicCvs[0].id,
    cvs: publicCvs
  };
}

function mergeLibraryExamples(storedLibrary, fileLibrary) {
  const stored = stripPrivatePersonalFromLibrary(storedLibrary);
  const file = stripPrivatePersonalFromLibrary(fileLibrary);
  if ((Number(file.version) || 1) > (Number(stored.version) || 1)) {
    const fileIds = new Set(file.cvs.map((cv) => cv.id));
    const customCvs = stored.cvs.filter((cv) => !fileIds.has(cv.id) && !isPrivatePersonalCv(cv));
    return normalizeLibrary({
      version: file.version,
      defaultCvId: file.defaultCvId || stored.defaultCvId,
      cvs: [...file.cvs, ...customCvs]
    });
  }
  const storedIds = new Set(stored.cvs.map((cv) => cv.id));
  const missingExamples = file.cvs.filter((cv) => !storedIds.has(cv.id));
  if (!missingExamples.length) return stored;
  return normalizeLibrary({
    version: Math.max(stored.version || 1, file.version || 1, LIBRARY_DATA_VERSION),
    defaultCvId: stored.defaultCvId || file.defaultCvId,
    cvs: [...stored.cvs, ...missingExamples]
  });
}

function migrateFavoriteTemplates(library) {
  const sample = library.cvs.find((cv) => cv.id === 'sample-fullstack');
  if (sample && (!sample.template || sample.template === 'aurora')) {
    sample.template = 'legacy-sectionline';
    sample.tags = Array.from(new Set(['favorite-design', ...(sample.tags || [])]));
  }
  return library;
}

async function fetchJsonLibrary() {
  try {
    const baseUrl = getApiBaseUrl();
    const url = baseUrl ? `${baseUrl}/api/cv-library` : '/api/cv-library';
    const response = await fetch(url, { cache: 'no-store' });
    if (response.ok) {
      const data = await response.json();
      if (data.library?.cvs) return data.library;
    }
  } catch (error) {
    // Static file usage falls back to cv_library.json.
  }
  const response = await fetch('/cv_library.json', { cache: 'no-store' });
  if (!response.ok) throw new Error(`Unable to load cv_library.json (${response.status})`);
  return response.json();
}

function isPrivateCvLocalInstallation() {
  const host = String(typeof location !== 'undefined' ? location.hostname : '').toLowerCase();
  return ['localhost', '127.0.0.1', '::1'].includes(host);
}

async function includePrivatePersonalCv(library) {
  const authenticated = typeof isAuthenticated === 'function' && isAuthenticated();
  // Guest access is restricted server-side to loopback development installs.
  // Hosted installations only receive the private CV after owner authentication.
  if ((!authenticated && !isPrivateCvLocalInstallation()) || typeof apiJson !== 'function') return library;
  try {
    const response = await apiJson('/api/me/personal-cv');
    if (!response?.cv) return library;
    const personal = normalizeCV({ ...response.cv, tags: [...new Set([...(response.cv.tags || []), 'private-personal'])] });
    const existing = library.cvs.filter((item) => item.id !== personal.id);
    const selected = workStorage().getItem(SELECTED_CV_KEY);
    // Upgrade existing 2.5 installations that had Riley Jordan selected by
    // default. Preserve any other CV the user has deliberately selected.
    const shouldSelectPersonal = !selected || selected === 'sample-fullstack' || !library.cvs.some((item) => item.id === selected);
    if (shouldSelectPersonal) workStorage().setItem(SELECTED_CV_KEY, personal.id);
    return normalizeLibrary({
      version: Math.max(library.version || 1, LIBRARY_DATA_VERSION),
      defaultCvId: shouldSelectPersonal ? personal.id : selected,
      cvs: [personal, ...existing]
    });
  } catch (error) {
    // Non-owner accounts correctly receive 404; they continue with public examples.
    if (!/404|private starter CV|authentication required/i.test(String(error.message || ''))) console.warn('Private starter CV is unavailable:', error.message);
    return library;
  }
}

async function loadLibrary(options = {}) {
  refreshLibraryCacheScope();
  if (CV_LIBRARY_CACHE && !options.forceFile) return CV_LIBRARY_CACHE;

  if (!options.forceFile && typeof isAdmin === 'function' && isAdmin()) {
    const stored = workStorage().getItem(LIBRARY_STORAGE_KEY);
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if ((Number(parsed.version) || 1) >= LIBRARY_DATA_VERSION) {
          const publicLibrary = stripPrivatePersonalFromLibrary(parsed);
          try {
            const fileLibrary = await fetchJsonLibrary();
            const merged = mergeLibraryExamples(publicLibrary, fileLibrary);
            workStorage().setItem(LIBRARY_STORAGE_KEY, JSON.stringify(stripPrivatePersonalFromLibrary(merged)));
            CV_LIBRARY_CACHE = await includePrivatePersonalCv(merged);
          } catch (error) {
            console.warn('Unable to merge bundled CV examples', error);
            CV_LIBRARY_CACHE = await includePrivatePersonalCv(publicLibrary);
          }
          return CV_LIBRARY_CACHE;
        }
        workStorage().removeItem(LIBRARY_STORAGE_KEY);
      } catch (error) {
        console.warn('Ignoring invalid stored CV library', error);
      }
    }
  }

  let publicLibrary;
  try {
    publicLibrary = stripPrivatePersonalFromLibrary(await fetchJsonLibrary());
  } catch (error) {
    console.warn(error.message);
    publicLibrary = normalizeLibrary(fallbackLibrary());
  }

  // Admin-published examples remain public-only in the admin cache. The private
  // owner CV is appended to the active workspace in memory and never written to
  // the public cv_library.json or admin publication cache.
  if (typeof isAdmin === 'function' && isAdmin()) {
    workStorage().setItem(LIBRARY_STORAGE_KEY, JSON.stringify(stripPrivatePersonalFromLibrary(publicLibrary)));
  }
  CV_LIBRARY_CACHE = await includePrivatePersonalCv(publicLibrary);
  return CV_LIBRARY_CACHE;
}

function persistLibrary(library) {
  CV_LIBRARY_CACHE_SCOPE = currentLibraryCacheScope();
  const normalized = normalizeLibrary(library);
  const existingPersonal = CV_LIBRARY_CACHE?.cvs?.find(isPrivatePersonalCv);
  const incomingPersonal = normalized.cvs.find(isPrivatePersonalCv);
  const publicLibrary = stripPrivatePersonalFromLibrary(normalized);
  if (typeof isAdmin === 'function' && isAdmin()) {
    workStorage().setItem(LIBRARY_STORAGE_KEY, JSON.stringify(publicLibrary));
  }
  const personal = incomingPersonal || existingPersonal;
  if (personal && !publicLibrary.cvs.some((cv) => cv.id === personal.id)) {
    CV_LIBRARY_CACHE = normalizeLibrary({
      ...publicLibrary,
      cvs: [personal, ...publicLibrary.cvs]
    });
  } else {
    CV_LIBRARY_CACHE = normalized;
  }
  return CV_LIBRARY_CACHE;
}

function canPublishAdminExamples() {
  return typeof isAdmin === 'function' && isAdmin() && !isSessionDraftMode() && typeof apiJson === 'function';
}

async function savePrivatePersonalCv(cv) {
  if (typeof isAuthenticated !== 'function' || !isAuthenticated() || isSessionDraftMode() || typeof apiJson !== 'function') {
    return clone(cv);
  }
  const item = normalizeCV(cv);
  window.dispatchEvent?.(new CustomEvent('cvbuildr:admin-example-save', {
    detail: { state: 'saving', message: 'Saving personal CV...' }
  }));
  const data = await apiJson('/api/me/personal-cv', {
    method: 'PUT',
    body: { cv: item }
  });
  const saved = normalizeCV({
    ...(data.cv || item),
    tags: [...new Set([...((data.cv || item).tags || []), 'private-personal'])]
  });
  if (CV_LIBRARY_CACHE?.cvs) {
    const remaining = CV_LIBRARY_CACHE.cvs.filter((entry) => entry.id !== saved.id);
    CV_LIBRARY_CACHE = normalizeLibrary({ ...CV_LIBRARY_CACHE, cvs: [saved, ...remaining] });
  }
  window.dispatchEvent?.(new CustomEvent('cvbuildr:admin-example-save', {
    detail: { state: 'saved', message: 'Saved personal CV' }
  }));
  return clone(saved);
}

async function publishAdminCvExample(cv) {
  if (!canPublishAdminExamples()) return clone(cv);
  const item = normalizeCV(cv);
  window.dispatchEvent?.(new CustomEvent('cvbuildr:admin-example-save', {
    detail: { state: 'saving', message: 'Publishing public example...' }
  }));
  const data = await apiJson('/api/admin/cv-library/cvs', {
    method: 'PUT',
    body: { cv: item }
  });
  if (data.library?.cvs) persistLibrary(data.library);
  window.dispatchEvent?.(new CustomEvent('cvbuildr:admin-example-save', {
    detail: { state: 'saved', message: 'Published to public examples' }
  }));
  return normalizeCV(data.cv || item);
}

async function deleteAdminCvExample(id) {
  if (!canPublishAdminExamples() || !id) return null;
  const data = await apiJson(`/api/admin/cv-library/cvs/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (data.library?.cvs) persistLibrary(data.library);
  window.dispatchEvent?.(new CustomEvent('cvbuildr:admin-example-save', {
    detail: { state: 'saved', message: 'Removed from public examples' }
  }));
  return data.library || null;
}

function getSelectedCvId(library = CV_LIBRARY_CACHE) {
  return workStorage().getItem(SELECTED_CV_KEY) || library?.defaultCvId || library?.cvs?.[0]?.id;
}

async function getAllCVs() {
  const library = await loadLibrary();
  return library.cvs;
}

async function getCVById(id) {
  const library = await loadLibrary();
  return clone(library.cvs.find((cv) => cv.id === id) || library.cvs[0]);
}

async function getCurrentCV() {
  const library = await loadLibrary();
  const id = getSelectedCvId(library);
  return clone(library.cvs.find((cv) => cv.id === id) || library.cvs[0]);
}

function getCV() {
  refreshLibraryCacheScope();
  const stored = workStorage().getItem(STORAGE_KEY);
  if (stored) {
    try {
      return normalizeCV(JSON.parse(stored));
    } catch (error) {
      console.warn('Ignoring invalid current CV cache', error);
    }
  }
  if (CV_LIBRARY_CACHE?.cvs?.length) return clone(CV_LIBRARY_CACHE.cvs[0]);
  return clone(window.DEFAULT_SAMPLE_CV || {});
}

async function selectCV(id) {
  const library = await loadLibrary();
  const cv = library.cvs.find((item) => item.id === id) || library.cvs[0];
  workStorage().setItem(SELECTED_CV_KEY, cv.id);
  workStorage().setItem(STORAGE_KEY, JSON.stringify(cv));
  workStorage().setItem(TEMPLATE_KEY, cv.template || 'aurora');
  if (cv.generatedDesignId) workStorage().setItem('cv_generated_design', cv.generatedDesignId);
  else workStorage().removeItem('cv_generated_design');
  if (cv.designColors) {
    workStorage().setItem('cvbuildr_design_colors', JSON.stringify({
      id: cv.generatedDesignId || `template:${cv.template || 'aurora'}`,
      cvId: cv.id,
      ...cv.designColors
    }));
  }
  if (cv.styleSettings) workStorage().setItem('cvbuildr_style_settings', JSON.stringify(cv.styleSettings));
  return clone(cv);
}

async function saveCurrentCV(cv, options = {}) {
  const item = normalizeCV(cv);
  if (canPublishAdminExamples()) {
    if (isPrivatePersonalCv(item)) {
      workStorage().setItem(SELECTED_CV_KEY, item.id);
      if (!options.preserveNewerStorage) workStorage().setItem(STORAGE_KEY, JSON.stringify(item));
      workStorage().setItem(TEMPLATE_KEY, item.template || 'aurora');
      try {
        const saved = await savePrivatePersonalCv(item);
        if (!options.preserveNewerStorage) workStorage().setItem(STORAGE_KEY, JSON.stringify(saved));
        return clone(saved);
      } catch (error) {
        console.warn('Unable to save personal CV', error);
        window.dispatchEvent?.(new CustomEvent('cvbuildr:admin-example-save', {
          detail: { state: 'failed', message: error.message || 'Personal CV save failed' }
        }));
        if (options.throwOnError) throw error;
      }
      return clone(item);
    }

    const library = await loadLibrary();
    const id = item.id || getSelectedCvId(library);
    item.id = id;
    const index = library.cvs.findIndex((existing) => existing.id === id);
    if (index >= 0) library.cvs[index] = item;
    else library.cvs.unshift(item);
    workStorage().setItem(SELECTED_CV_KEY, item.id);
    if (!options.preserveNewerStorage) workStorage().setItem(STORAGE_KEY, JSON.stringify(item));
    workStorage().setItem(TEMPLATE_KEY, item.template || 'aurora');
    persistLibrary(library);
    try {
      const published = await publishAdminCvExample(item);
      if (!options.preserveNewerStorage) workStorage().setItem(STORAGE_KEY, JSON.stringify(published));
      return clone(published);
    } catch (error) {
      console.warn('Unable to publish admin CV example', error);
      window.dispatchEvent?.(new CustomEvent('cvbuildr:admin-example-save', {
        detail: { state: 'failed', message: error.message || 'Example publish failed' }
      }));
      if (options.throwOnError) throw error;
    }
    return clone(item);
  }

  // For non-admin users (connected users and guests):
  // NEVER mutate the canonical library or persistLibrary.
  // Only update the active working copy in workStorage.
  const id = item.id || getSelectedCvId();
  item.id = id;
  workStorage().setItem(SELECTED_CV_KEY, item.id);
  workStorage().setItem(STORAGE_KEY, JSON.stringify(item));
  workStorage().setItem(TEMPLATE_KEY, item.template || 'aurora');
  return clone(item);
}

async function createBlankCV() {
  const library = await loadLibrary();
  const cv = normalizeCV({
    id: uniqueId('new-cv', library.cvs),
    title: 'New CV',
    template: workStorage().getItem(TEMPLATE_KEY) || 'aurora',
    basics: { name: 'Your Name', headline: 'Target Role', address: '', phone: '', email: '', github: '', linkedin: '', portfolio: '' },
    profile: '',
    skills: [{ category: 'Core Skills', items: [] }],
    experience: [],
    projects: [],
    education: [],
    certifications: [],
    languages: [],
    interests: [],
    volunteering: [],
    links: []
  });
  library.cvs.unshift(cv);
  persistLibrary(library);
  return selectCV(cv.id);
}

async function duplicateCurrentCV() {
  const library = await loadLibrary();
  // Duplicate exactly what the user is editing, including unsaved current-session changes.
  const current = normalizeCV(getCV() || await getCurrentCV());
  const copy = clone(current);
  copy.id = uniqueId(`${current.id}-copy`, library.cvs);
  copy.title = `${current.title || current.basics?.name || 'CV'} Copy`;
  copy.tags = (Array.isArray(copy.tags) ? copy.tags : []).filter((tag) => tag !== 'private-personal');
  library.cvs.unshift(copy);
  persistLibrary(library);
  return selectCV(copy.id);
}

async function deleteCurrentCV() {
  const library = await loadLibrary();
  if (library.cvs.length <= 1) return getCurrentCV();
  const selected = getSelectedCvId(library);
  if (canPublishAdminExamples() && isPrivatePersonalCv({ id: selected })) {
    throw new Error('Your private starter CV cannot be deleted from public examples.');
  }
  const remaining = library.cvs.filter((cv) => cv.id !== selected);
  const nextDefault = remaining[0]?.id;
  if (!nextDefault) throw new Error('Keep at least one CV in your library.');
  if (canPublishAdminExamples()) {
    // The server is authoritative for public examples. Do not remove locally if
    // the server rejects the deletion (for example, when it is the final item).
    await deleteAdminCvExample(selected);
    CV_LIBRARY_CACHE = await includePrivatePersonalCv(stripPrivatePersonalFromLibrary(await fetchJsonLibrary()));
  } else {
    library.cvs = remaining;
    library.defaultCvId = nextDefault;
    persistLibrary(library);
  }
  return selectCV(nextDefault);
}

async function resetLibraryFromFile() {
  workStorage().removeItem(LIBRARY_STORAGE_KEY);
  CV_LIBRARY_CACHE = null;
  const library = await loadLibrary({ forceFile: true });
  return selectCV(library.defaultCvId);
}

function validateImportedLibrary(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.cvs)) {
    throw new Error('The backup must be a CV library object containing a cvs array.');
  }
  if (!parsed.cvs.length) throw new Error('The backup contains no CVs. Nothing was imported.');
  if (parsed.cvs.length > 100) throw new Error('A backup can contain at most 100 CV examples.');
  const seen = new Set();
  const cvs = parsed.cvs.map((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !raw.basics || typeof raw.basics !== 'object' || Array.isArray(raw.basics)) {
      throw new Error(`CV ${index + 1} must contain a valid basics section.`);
    }
    const cv = normalizeCV(raw, index);
    if (!String(cv.basics.name || '').trim()) throw new Error(`CV ${index + 1} needs a candidate name.`);
    if (!cv.id || seen.has(cv.id)) throw new Error(`CV ${index + 1} has a missing or duplicate identifier.`);
    if (JSON.stringify(cv).length > 1_000_000) throw new Error(`CV ${index + 1} is too large (1 MB maximum).`);
    seen.add(cv.id);
    Object.values(cv.layout?.items || {}).forEach((item) => {
      if (item && typeof item.html === 'string' && typeof sanitizeCvMarkup === 'function') item.html = sanitizeCvMarkup(item.html);
    });
    return cv;
  });
  const defaultCvId = cvs.some((cv) => cv.id === parsed.defaultCvId) ? parsed.defaultCvId : cvs[0].id;
  return { version: LIBRARY_DATA_VERSION, defaultCvId, cvs };
}

function isPrivatePersonalCv(cv) {
  return cv?.id === 'mortadha-fullstack' || (Array.isArray(cv?.tags) && cv.tags.includes('private-personal'));
}

async function importLibraryJSON(text) {
  if (String(text || '').length > 5_000_000) throw new Error('The backup file exceeds the 5 MB import limit.');
  let parsed;
  try { parsed = JSON.parse(text); } catch (_) { throw new Error('The backup is not valid JSON. Check the file and try again.'); }
  const library = validateImportedLibrary(parsed);
  let finalLibrary = library;
  if (canPublishAdminExamples()) {
    // The active workspace can include the admin's private starter CV. It is
    // an account CV, never a public example, so strip it before publishing a
    // backup as the public catalogue.
    const publicCvs = library.cvs.filter((cv) => !isPrivatePersonalCv(cv));
    if (!publicCvs.length) {
      finalLibrary = await loadLibrary();
    } else {
      const publicLibrary = {
        ...library,
        cvs: publicCvs,
        defaultCvId: publicCvs.some((cv) => cv.id === library.defaultCvId) ? library.defaultCvId : publicCvs[0].id
      };
      const data = await apiJson('/api/admin/cv-library', { method: 'PUT', body: { library: publicLibrary } });
      finalLibrary = data.library;
      persistLibrary(finalLibrary);
      CV_LIBRARY_CACHE = await includePrivatePersonalCv(finalLibrary);
    }
  } else {
    // A personal backup is a collection of projects, not a replacement for the
    // public example library. Import the records atomically on the server or into
    // this guest tab's session list so they survive navigation/reload.
    if (typeof projectIdFromName !== 'function' || typeof normalizeProject !== 'function' || typeof loadProjects !== 'function' || typeof saveProjects !== 'function') {
      throw new Error('Project storage is unavailable. Reload the Studio and try again.');
    }
    const existingProjects = loadProjects();
    if (finalLibrary.cvs.length > 40) throw new Error('A personal backup can contain at most 40 CVs per import. Split the backup and import it in smaller parts.');
    if (existingProjects.length + finalLibrary.cvs.length > 100) throw new Error('This import would exceed the 100 saved-project limit. Delete older drafts or import fewer CVs.');
    if (!isAuthenticated() && existingProjects.length + finalLibrary.cvs.length > 40) {
      throw new Error('This import would exceed the 40 guest-draft limit for this browser session. Delete older drafts or import fewer CVs.');
    }
    const importedProjects = finalLibrary.cvs.map((cv) => normalizeProject({
      id: projectIdFromName(`import-${cv.id}`),
      cvId: cv.id,
      cvData: cv,
      cvTitle: cv.title || cv.basics?.name || 'Imported CV',
      projectName: cv.title || cv.basics?.name || 'Imported CV',
      template: cv.template || 'aurora',
      generatedId: cv.generatedDesignId || '',
      designColors: cv.designColors || {},
      styleSettings: cv.styleSettings || {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }));
    if (isAuthenticated()) {
      const result = await apiJson('/api/projects/import', { method: 'POST', body: { projects: importedProjects } });
      saveProjects([...result.projects, ...existingProjects]);
    } else {
      saveProjects([...importedProjects, ...existingProjects]);
    }
  }
  return selectCV(finalLibrary.defaultCvId);
}

async function exportLibraryJSON() {
  const library = await loadLibrary();
  const cvs = library.cvs.filter((cv) => !isPrivatePersonalCv(cv));
  const defaultCvId = cvs.some((cv) => cv.id === library.defaultCvId) ? library.defaultCvId : cvs[0]?.id;
  return JSON.stringify({ ...library, cvs, defaultCvId }, null, 2);
}

function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

async function selectCvAndGo(id, url) {
  await selectCV(id);
  location.href = url;
}

function seedSample() {
  selectCV('sample-fullstack').then(() => {
    location.href = 'editor.html';
  });
}

function pill(text) {
  return `<span class="pill">${escapeHtml(text)}</span>`;
}

function tname(id) {
  return getTemplateCatalog().find((item) => item.id === id)?.name || id;
}
