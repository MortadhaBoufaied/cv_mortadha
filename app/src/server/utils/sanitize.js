const ALLOWED_TAGS = new Set([
  'a', 'article', 'aside', 'b', 'blockquote', 'br', 'caption', 'code', 'div', 'em',
  'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header',
  'hr', 'i', 'img', 'li', 'main', 'ol', 'p', 'pre', 'section', 'small', 'span',
  'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul'
]);

const VOID_TAGS = new Set(['br', 'hr', 'img']);

const SUPPORTED_CV_TEMPLATES = new Set([
  'aurora', 'minimal', 'sapphire', 'emerald', 'noir', 'classic',
  'legacy-sectionline', 'legacy-sidebar', 'manuscript'
]);
const MAX_LAYOUT_PAGES = 50;
const MAX_LAYOUT_ITEMS = 100;

function boundedNumber(value, fallback, minimum, maximum, integer = false) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  const bounded = Math.max(minimum, Math.min(maximum, number));
  return integer ? Math.round(bounded) : bounded;
}

function sanitizeFreeformLayout(layout) {
  if (!layout || typeof layout !== 'object' || Array.isArray(layout)) return layout;
  const page = layout.page && typeof layout.page === 'object' && !Array.isArray(layout.page) ? layout.page : {};
  const sourceItems = layout.items && typeof layout.items === 'object' && !Array.isArray(layout.items) ? layout.items : {};
  const items = {};
  Object.entries(sourceItems).slice(0, MAX_LAYOUT_ITEMS).forEach(([key, raw]) => {
    if (!/^[a-zA-Z0-9_-]{1,48}$/.test(key) || !raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    const item = { ...raw };
    item.x = boundedNumber(item.x, 12, -1000, 1000);
    item.y = boundedNumber(item.y, 12, -1000, 1000);
    item.width = boundedNumber(item.width, 80, 12, 420);
    item.height = boundedNumber(item.height, 32, 10, 594);
    item.fontSize = boundedNumber(item.fontSize, 9, 6, 32);
    for (const keyName of ['titleFontSize', 'subtitleFontSize', 'textFontSize']) {
      if (item[keyName] !== undefined) item[keyName] = boundedNumber(item[keyName], 10, 6, 32);
    }
    item.page = boundedNumber(item.page, 1, 1, MAX_LAYOUT_PAGES, true);
    item.groupId = typeof item.groupId === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(item.groupId) ? item.groupId : '';
    item.locked = Boolean(item.locked);
    if (!['inter', 'segoe', 'arial', 'georgia'].includes(item.fontFamily)) delete item.fontFamily;
    if (Array.isArray(item.fields)) item.fields = item.fields.slice(0, 100).map((field) => field && typeof field === 'object' && !Array.isArray(field) ? field : {});
    if (typeof item.html === 'string') item.html = sanitizeHtmlFragment(item.html);
    items[key] = item;
  });
  const maxItemPage = Math.max(1, ...Object.values(items).map((item) => Number(item.page) || 1));
  const pageCount = Math.max(maxItemPage, boundedNumber(layout.pageCount, maxItemPage, 1, MAX_LAYOUT_PAGES, true));
  const output = {
    ...layout,
    page: {
      ...page,
      widthMm: boundedNumber(page.widthMm, 210, 100, 420),
      heightMm: boundedNumber(page.heightMm, 297, 140, 594),
      paddingMm: boundedNumber(page.paddingMm, 12, 0, 40)
    },
    items,
    pageCount,
    titleFontSize: boundedNumber(layout.titleFontSize, 11, 6, 32),
    subtitleFontSize: boundedNumber(layout.subtitleFontSize, 11, 6, 32),
    textFontSize: boundedNumber(layout.textFontSize, 10.5, 6, 32),
    removedKeys: Array.isArray(layout.removedKeys)
      ? [...new Set(layout.removedKeys.map(String).filter((key) => /^[a-zA-Z0-9_-]{1,48}$/.test(key)))].slice(0, MAX_LAYOUT_ITEMS)
      : []
  };
  return output;
}

// Use a real HTML parser in deployed environments. The small fallback below exists
// only so source-only checks can run before dependencies are installed.
let sanitizeHtmlParser = null;
try { sanitizeHtmlParser = require('sanitize-html'); } catch (_) { sanitizeHtmlParser = null; }

function sanitizeWithParser(source) {
  const allowedStyles = {
    '*': {
      color: [/^#[0-9a-f]{3,8}$/i, /^rgba?\([0-9.,%\s]+\)$/i, /^[a-z]{1,20}$/i],
      'background-color': [/^#[0-9a-f]{3,8}$/i, /^rgba?\([0-9.,%\s]+\)$/i, /^[a-z]{1,20}$/i],
      'font-size': [/^\d+(?:\.\d+)?(?:px|pt|em|rem|%)$/i],
      'font-weight': [/^(?:normal|bold|[1-9]00)$/i],
      'font-style': [/^(?:normal|italic|oblique)$/i],
      'font-family': [/^[a-z0-9 ,\"'_-]{1,100}$/i],
      'text-align': [/^(?:left|right|center|justify|start|end)$/i],
      'text-decoration': [/^(?:none|underline|line-through|overline)$/i],
      'text-transform': [/^(?:none|uppercase|lowercase|capitalize)$/i],
      'line-height': [/^(?:normal|\d+(?:\.\d+)?(?:px|pt|em|rem|%)?)$/i],
      'letter-spacing': [/^-?\d+(?:\.\d+)?(?:px|pt|em|rem)$/i],
      margin: [/^-?\d+(?:\.\d+)?(?:px|pt|em|rem|%)?(?:\s+-?\d+(?:\.\d+)?(?:px|pt|em|rem|%)?){0,3}$/i],
      'margin-top': [/^-?\d+(?:\.\d+)?(?:px|pt|em|rem|%)$/i],
      'margin-right': [/^-?\d+(?:\.\d+)?(?:px|pt|em|rem|%)$/i],
      'margin-bottom': [/^-?\d+(?:\.\d+)?(?:px|pt|em|rem|%)$/i],
      'margin-left': [/^-?\d+(?:\.\d+)?(?:px|pt|em|rem|%)$/i],
      padding: [/^\d+(?:\.\d+)?(?:px|pt|em|rem|%)?(?:\s+\d+(?:\.\d+)?(?:px|pt|em|rem|%)?){0,3}$/i],
      'padding-top': [/^\d+(?:\.\d+)?(?:px|pt|em|rem|%)$/i],
      'padding-right': [/^\d+(?:\.\d+)?(?:px|pt|em|rem|%)$/i],
      'padding-bottom': [/^\d+(?:\.\d+)?(?:px|pt|em|rem|%)$/i],
      'padding-left': [/^\d+(?:\.\d+)?(?:px|pt|em|rem|%)$/i],
      border: [/^\d+(?:\.\d+)?px\s+(?:solid|dashed|dotted|double)\s+(?:#[0-9a-f]{3,8}|[a-z]{1,20})$/i],
      'border-color': [/^#[0-9a-f]{3,8}$/i, /^[a-z]{1,20}$/i],
      'border-width': [/^\d+(?:\.\d+)?px$/i],
      'border-style': [/^(?:none|solid|dashed|dotted|double)$/i],
      'border-radius': [/^\d+(?:\.\d+)?(?:px|pt|em|rem|%)$/i],
      width: [/^(?:auto|\d+(?:\.\d+)?(?:px|pt|em|rem|%)?)$/i],
      'max-width': [/^(?:none|100%|\d+(?:\.\d+)?(?:px|pt|em|rem|%))$/i],
      'min-width': [/^\d+(?:\.\d+)?(?:px|pt|em|rem|%)$/i],
      height: [/^(?:auto|\d+(?:\.\d+)?(?:px|pt|em|rem|%)?)$/i],
      'max-height': [/^(?:none|\d+(?:\.\d+)?(?:px|pt|em|rem|%))$/i],
      'vertical-align': [/^(?:baseline|sub|super|top|text-top|middle|bottom|text-bottom)$/i],
      'white-space': [/^(?:normal|nowrap|pre|pre-wrap|pre-line|break-spaces)$/i],
      'list-style-type': [/^(?:none|disc|circle|square|decimal|lower-alpha|upper-alpha)$/i],
      display: [/^(?:block|inline|inline-block|flex|inline-flex|grid|none)$/i],
      gap: [/^\d+(?:\.\d+)?(?:px|pt|em|rem|%)$/i],
      'column-gap': [/^\d+(?:\.\d+)?(?:px|pt|em|rem|%)$/i],
      'row-gap': [/^\d+(?:\.\d+)?(?:px|pt|em|rem|%)$/i]
    }
  };
  return sanitizeHtmlParser(source, {
    allowedTags: [...ALLOWED_TAGS],
    allowedAttributes: {
      '*': ['class', 'aria-hidden', 'aria-label', 'aria-level', 'role', 'title', 'style', 'data-edit-target', 'data-freeform-item', 'data-freeform-page', 'data-reorder-collection', 'data-reorder-index', 'data-structured-field', 'data-structured-item', 'data-structured-role'],
      a: ['href', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan']
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['http', 'https'] },
    allowProtocolRelative: false,
    allowedStyles,
    disallowedTagsMode: 'discard',
    nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript', 'iframe', 'object', 'embed', 'template', 'svg', 'math'],
    nestingLimit: 24,
    transformTags: {
      a: (tagName, attributes) => {
        const href = sanitizeUrl(attributes.href || '');
        const attribs = { ...attributes };
        if (href) attribs.href = href; else delete attribs.href;
        if (attributes.target === '_blank') attribs.rel = 'noopener noreferrer';
        return { tagName, attribs };
      },
      img: (tagName, attributes) => {
        const src = sanitizeUrl(attributes.src || '', { image: true });
        const attribs = { ...attributes };
        if (src) attribs.src = src; else delete attribs.src;
        return { tagName, attribs };
      }
    }
  });
}

const BLOCKED_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'form',
  'input', 'button', 'textarea', 'select', 'option', 'svg', 'math', 'template', 'noscript'
]);

const ALLOWED_ATTRIBUTES = new Set([
  'alt', 'aria-hidden', 'aria-label', 'aria-level', 'class', 'colspan', 'data-edit-target',
  'data-freeform-item', 'data-freeform-page', 'data-reorder-collection', 'data-reorder-index',
  'data-structured-field', 'data-structured-item', 'data-structured-role', 'height', 'href',
  'rel', 'role', 'rowspan', 'src', 'style', 'target', 'title', 'width'
]);

function escapeAttribute(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sanitizeUrl(value, { image = false } = {}) {
  const text = String(value || '').trim();
  if (!text || text.length > 2048 || /[\u0000-\u001f\u007f]/.test(text)) return '';
  if (/^(javascript|vbscript|file):/i.test(text) || text.startsWith('//')) return '';
  if (image && /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(text) && text.length <= 1_500_000) return text;
  if (/^https?:\/\//i.test(text)) {
    try {
      const parsed = new URL(text);
      if (!parsed.hostname || parsed.username || parsed.password) return '';
      return parsed.href;
    } catch (_) { return ''; }
  }
  if (!image && /^(mailto|tel):/i.test(text)) return text;
  if (/^(?:\/|#|\.\.?\/)?[\w./% -]+$/.test(text)) return text;
  return '';
}

function sanitizeStyle(value) {
  const allowed = new Set([
    'color', 'background-color', 'font-size', 'font-weight', 'font-style', 'font-family',
    'text-align', 'text-decoration', 'text-transform', 'line-height', 'letter-spacing',
    'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'border', 'border-color', 'border-width', 'border-style', 'border-radius',
    'width', 'max-width', 'min-width', 'height', 'max-height', 'vertical-align',
    'white-space', 'list-style-type', 'display', 'gap', 'column-gap', 'row-gap'
  ]);
  return String(value || '').split(';').map((declaration) => {
    const separator = declaration.indexOf(':');
    if (separator < 1) return '';
    const property = declaration.slice(0, separator).trim().toLowerCase();
    const raw = declaration.slice(separator + 1).trim();
    if (!allowed.has(property) || !raw || raw.length > 180) return '';
    if (/url\s*\(|expression\s*\(|@import|behavior\s*:|javascript:|vbscript:|\\|[<>]/i.test(raw)) return '';
    if (/position|z-index|filter|content|cursor|transform|animation/i.test(property)) return '';
    return `${property}:${raw}`;
  }).filter(Boolean).join(';');
}

function sanitizeAttributes(rawAttributes) {
  const output = [];
  const attributePattern = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let match;
  while ((match = attributePattern.exec(rawAttributes))) {
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? '';
    if (name.startsWith('on')) continue;
    if (!ALLOWED_ATTRIBUTES.has(name)) continue;
    if (name === 'href' || name === 'src') {
      const safe = sanitizeUrl(value, { image: name === 'src' });
      if (!safe) continue;
      output.push(`${name}="${escapeAttribute(safe)}"`);
      continue;
    }
    if (name === 'style') {
      const safeStyle = sanitizeStyle(value);
      if (safeStyle) output.push(`style="${escapeAttribute(safeStyle)}"`);
      continue;
    }
    if (name === 'class' || name === 'id' || name.startsWith('data-') || name.startsWith('aria-')) {
      output.push(`${name}="${escapeAttribute(value)}"`);
      continue;
    }
    output.push(`${name}="${escapeAttribute(value)}"`);
  }
  return output.length ? ` ${output.join(' ')}` : '';
}

function sanitizeHtmlFragment(html) {
  let source = String(html == null ? '' : html);
  if (!source) return '';
  if (source.length > 200000) source = source.slice(0, 200000);

  if (sanitizeHtmlParser) return sanitizeWithParser(source);

  source = source.replace(/<!--[\s\S]*?-->/g, '');
  source = source.replace(/<\s*(script|style|iframe|object|embed|template|noscript|svg|math)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  source = source.replace(/<\s*(script|style|iframe|object|embed|template|noscript|svg|math)\b[^>]*\/?>/gi, '');

  const tagPattern = /<\s*(\/?)\s*([a-zA-Z0-9-]+)([^>]*)>/g;
  let output = '';
  let lastIndex = 0;
  let match;
  while ((match = tagPattern.exec(source))) {
    output += source.slice(lastIndex, match.index);
    lastIndex = tagPattern.lastIndex;
    const closing = match[1] === '/';
    const tag = match[2].toLowerCase();
    if (BLOCKED_TAGS.has(tag) || !ALLOWED_TAGS.has(tag)) continue;
    if (closing) {
      if (!VOID_TAGS.has(tag)) output += `</${tag}>`;
      continue;
    }
    output += `<${tag}${sanitizeAttributes(match[3] || '')}>`;
  }
  output += source.slice(lastIndex);
  output = output.replace(/&(?!(amp|lt|gt|quot|#39|nbsp|middot|eacute|egrave|agrave|ccedil|rsquo|ldquo|rdquo|ndash|mdash|bull);)/g, '&amp;');
  return output;
}

function sanitizeHexColor(value, fallback = '') {
  const text = String(value || '').trim();
  return /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(text) ? text : fallback;
}

function sanitizeCv(cv) {
  if (!cv || typeof cv !== 'object') return cv;
  const next = JSON.parse(JSON.stringify(cv));
  if (next.template && !SUPPORTED_CV_TEMPLATES.has(next.template)) next.template = 'aurora';
  else if (!next.template) next.template = 'aurora';
  if (next.layout && typeof next.layout === 'object' && !Array.isArray(next.layout)) next.layout = sanitizeFreeformLayout(next.layout);
  if (next.basics && typeof next.basics === 'object' && !Array.isArray(next.basics)) {
    if (next.basics.image) next.basics.image = sanitizeUrl(next.basics.image, { image: true });
    ['github', 'linkedin', 'portfolio'].forEach((key) => {
      if (next.basics[key]) next.basics[key] = sanitizeUrl(next.basics[key]);
    });
  }
  if (Array.isArray(next.links)) next.links = next.links.map((link) => sanitizeUrl(link)).filter(Boolean);
  if (next.designColors && typeof next.designColors === 'object') {
    next.designColors = {
      primary: sanitizeHexColor(next.designColors.primary),
      secondary: sanitizeHexColor(next.designColors.secondary),
      dark: sanitizeHexColor(next.designColors.dark)
    };
  }
  if (next.layout && next.layout.items && typeof next.layout.items === 'object') {
    Object.values(next.layout.items).forEach((item) => {
      if (item && typeof item === 'object' && typeof item.html === 'string') {
        item.html = sanitizeHtmlFragment(item.html);
      }
    });
  }
  if (Array.isArray(next.projects)) {
    next.projects.forEach((project) => {
      if (project && project.link) project.link = sanitizeUrl(project.link);
    });
  }
  if (Array.isArray(next.certifications)) {
    next.certifications.forEach((item) => {
      if (item && (item.url || item.link)) item.url = sanitizeUrl(item.url || item.link);
    });
  }
  return next;
}

function sanitizeProject(project) {
  if (!project || typeof project !== 'object') return project;
  const next = { ...project };
  if (next.cvData) next.cvData = sanitizeCv(next.cvData);
  if (next.cv) next.cv = sanitizeCv(next.cv);
  if (next.designColors && typeof next.designColors === 'object') {
    next.designColors = {
      primary: sanitizeHexColor(next.designColors.primary),
      secondary: sanitizeHexColor(next.designColors.secondary),
      dark: sanitizeHexColor(next.designColors.dark)
    };
  }
  return next;
}

module.exports = {
  sanitizeHtmlFragment,
  sanitizeUrl,
  sanitizeHexColor,
  sanitizeCv,
  sanitizeProject,
  sanitizeFreeformLayout,
  hasRobustHtmlSanitizer: () => Boolean(sanitizeHtmlParser)
};
