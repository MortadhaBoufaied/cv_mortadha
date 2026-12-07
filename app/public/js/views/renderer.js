function safeUrl(value = '') {
  const text = String(value || '').trim();
  if (!text) return '';
  try {
    const candidate = /^[a-z][a-z\d+.-]*:/i.test(text)
      ? text
      : text.startsWith('//')
        ? `https:${text}`
        : /^[\w.-]+\.[a-z]{2,}(?:[/:?#]|$)/i.test(text)
          ? `https://${text}`
          : text;
    const url = new URL(candidate);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : '';
  } catch (error) {
    return '';
  }
}

function safeLink(value = '', label = value) {
  const href = safeUrl(value);
  return href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label || href)}</a>` : '';
}

function renderContactLinks(basics = {}, cvLinks = []) {
  const fromLinks = (target) => {
    const host = target === 'github' ? 'github.com' : target === 'linkedin' ? 'linkedin.com' : '';
    if (!host) return '';
    return (cvLinks || []).map((value) => safeUrl(value)).find((href) => {
      if (!href) return false;
      const hostname = new URL(href).hostname.toLowerCase();
      return hostname === host || hostname.endsWith(`.${host}`);
    }) || '';
  };
  const fullUrlLink = (target, value) => {
    const href = safeUrl(value) || fromLinks(target);
    return href ? `<span${editAttr(target)}>${safeLink(href, href)}</span>` : '';
  };
  const links = [
    fullUrlLink('github', basics.github),
    fullUrlLink('linkedin', basics.linkedin),
    fullUrlLink('portfolio', basics.portfolio)
  ].filter(Boolean);
  return links.filter((item) => /<a\b/i.test(item));
}

function hasContent(value) {
  return String(value || '').trim().length > 0;
}

function joinParts(parts, separator = ' - ') {
  return parts.filter(hasContent).map(escapeHtml).join(separator);
}

function renderBulletList(items = [], formatter = (item) => escapeHtml(item)) {
  const values = (items || []).map(formatter).filter(hasContent);
  return values.length ? `<ul>${values.map((item) => `<li>${item}</li>`).join('')}</ul>` : '';
}

function editAttr(target) {
  return target ? ` data-edit-target="${escapeHtml(target)}"` : '';
}

function editableText(target, value = '', tag = 'span', className = '') {
  const classAttr = className ? ` class="${escapeHtml(className)}"` : '';
  return `<${tag}${classAttr}${editAttr(target)}>${escapeHtml(value || '')}</${tag}>`;
}

function editablePill(value = '', target = '') {
  return `<span class="pill"${editAttr(target)}>${escapeHtml(value || '')}</span>`;
}

function editableLink(target, value = '', label = value) {
  const link = safeLink(value, label);
  return `<span${editAttr(target)}>${link || escapeHtml(value || '')}</span>`;
}

function editableInlineParts(parts = [], separator = ' - ') {
  return parts
    .filter((part) => hasContent(part.value))
    .map((part) => editableText(part.target, part.value))
    .join(separator);
}

function renderEditableBulletList(items = [], targetForIndex = () => '') {
  const values = (items || []).filter(hasContent);
  return values.length
    ? `<ul>${values.map((item, index) => `<li${editAttr(targetForIndex(index))}>${escapeHtml(item)}</li>`).join('')}</ul>`
    : '';
}

function dragAttr(collection, index) {
  return collection ? ` data-reorder-collection="${escapeHtml(collection)}" data-reorder-index="${Number(index)}" title="Drag to reorder"` : '';
}

function itemRemoveButton(collection, index) {
  return collection ? `<button class="canvas-item-remove structured-item-action structured-remove-block" type="button" data-action="remove-collection-item" data-collection="${escapeHtml(collection)}" data-index="${Number(index)}" title="Remove this item" aria-label="Remove this item">&times;</button>` : '';
}

function renderCvSection(title, body, className = '', editTarget = '') {
  return hasContent(body) ? `<section class="cv-section ${className}"${editAttr(editTarget)}><h2>${title}</h2>${body}</section>` : '';
}

function renderCertificationText(item, index = null) {
  const target = index === null ? '' : `certificationTitle${index}`;
  return editableText(target, item.title || '', 'span');
}

function renderLinksList(cv) {
  const links = (cv.links || []).filter(hasContent);
  return [...new Set(links)];
}

function renderLegacySkills(groups = []) {
  return (groups || []).map((group, index) => {
    const items = renderBulletList(group.items || [], (item, itemIndex) => `<span${editAttr(`skillItem${index}-${itemIndex}`)}>${escapeHtml(item)}</span>`);
    if (!hasContent(group.category) && !items) return '';
    return `
      <div class="legacy-skill-group"${editAttr(`skillCategory${index}`)}${dragAttr('skills', index)}>
        ${itemRemoveButton('skills', index)}
        ${hasContent(group.category) ? `<h3${editAttr(`skillCategory${index}`)}>${escapeHtml(group.category)}</h3>` : ''}
        ${items}
      </div>
    `;
  }).filter(hasContent).join('');
}

function renderLegacyExperience(items = []) {
  return (items || []).map((item, index) => `
    <article class="item legacy-entry"${editAttr(`expRole${index}`)}${dragAttr('experience', index)}>
      ${itemRemoveButton('experience', index)}
      <div class="item-head">
        <div>
          <h3${editAttr(`expRole${index}`)}>${escapeHtml(item.role || '')}</h3>
          ${hasContent(item.company) ? editableText(`expCompany${index}`, item.company, 'p', 'legacy-company') : ''}
          ${hasContent(item.location) ? editableText(`expLocation${index}`, item.location, 'p') : ''}
        </div>
        <span>${editableInlineParts([
          { target: `expStart${index}`, value: item.start },
          { target: `expEnd${index}`, value: item.end }
        ])}</span>
      </div>
      ${hasContent(item.summary) ? editableText(`expSummary${index}`, item.summary, 'p') : ''}
      ${renderEditableBulletList(item.bullets || [], (bulletIndex) => `expBullet${index}-${bulletIndex}`)}
    </article>
  `).filter(hasContent).join('');
}

function renderLegacyEducation(items = []) {
  return (items || []).map((item, index) => `
    <article class="item legacy-entry compact"${editAttr(`educationInstitution${index}`)}${dragAttr('education', index)}>
      ${itemRemoveButton('education', index)}
      <div class="item-head">
        <div>
          <h3${editAttr(`educationInstitution${index}`)}>${escapeHtml(item.institution || '')}</h3>
          ${hasContent(item.location) ? editableText(`educationLocation${index}`, item.location, 'p') : ''}
        </div>
        <span${editAttr(`educationDate${index}`)}>${escapeHtml(item.date || '')}</span>
      </div>
      ${hasContent(item.degree) || hasContent(item.field) ? `<p>${editableText(`educationDegree${index}`, item.degree, 'b')}${item.degree && item.field ? ' - ' : ''}${editableText(`educationField${index}`, item.field)}</p>` : ''}
    </article>
  `).filter(hasContent).join('');
}

function renderLegacyProjects(items = []) {
  return (items || []).map((item, index) => {
    const link = item.link || item.url || '';
    return `
      <article class="item legacy-entry compact"${editAttr(`projectTitle${index}`)}${dragAttr('projects', index)}>
        ${itemRemoveButton('projects', index)}
        <div class="item-head">
          <h3${editAttr(`projectTitle${index}`)}>${escapeHtml(item.title || '')}</h3>
          <span${editAttr(`projectYear${index}`)}>${escapeHtml(item.year || '')}</span>
        </div>
        ${hasContent(item.description) ? editableText(`projectDescription${index}`, item.description, 'p') : ''}
        ${(item.stack || []).length ? `<p>${(item.stack || []).map((stackItem, stackIndex) => editableText(`projectStackItem${index}-${stackIndex}`, stackItem)).join(' / ')}</p>` : ''}
        ${hasContent(link) ? `<p class="project-link">${editableLink(`projectLink${index}`, link)}</p>` : ''}
      </article>
    `;
  }).filter(hasContent).join('');
}

function buildLegacySidebarParts(cv, b, sections) {
  const contact = [
    b.address ? `<li class="contact-location"${editAttr('address')}>${escapeHtml(b.address)}</li>` : '',
    b.phone ? `<li class="contact-phone"${editAttr('phone')}>${escapeHtml(b.phone)}</li>` : '',
    b.email ? `<li class="contact-email"${editAttr('email')}>${safeLink(`mailto:${b.email}`, b.email) || escapeHtml(b.email)}</li>` : '',
    ...renderContactLinks(b, cv.links).map((link) => {
      const type = link.includes('data-edit-target="github"') ? 'github' : link.includes('data-edit-target="linkedin"') ? 'linkedin' : 'portfolio';
      return `<li class="contact-${type}">${link}</li>`;
    })
  ].filter(Boolean).join('');

  const header = `
    <header class="cv-header"${editAttr('blockBasics')}>
      <div class="legacy-photo-slot"${editAttr('photo')}>
        ${b.image ? `<img class="legacy-photo" src="${escapeHtml(b.image)}" alt="${escapeHtml(b.imageAlt || b.name || 'Profile photo')}">` : ''}
      </div>
      <div class="legacy-identity">
        <h1${editAttr('name')}>${escapeHtml(b.name)}</h1>
        ${b.headline ? `<h2${editAttr('headline')}>${escapeHtml(b.headline)}</h2>` : ''}
        ${contact ? `<ul class="legacy-contact">${contact}</ul>` : ''}
      </div>
    </header>
  `;

  const sidebarSections = [
    renderCvSection('Comp&eacute;tences', renderLegacySkills(cv.skills || []), 'cv-skills', 'blockSkills'),
    renderCvSection('Langues', renderBulletList(cv.languages || [], (item, index) => `<span${dragAttr('languages', index)}><b${editAttr(`languageName${index}`)}>${escapeHtml(item.name || '')}</b>${item.level ? ` - <span${editAttr(`languageLevel${index}`)}>${escapeHtml(item.level)}</span>` : ''}${itemRemoveButton('languages', index)}</span>`), 'cv-languages', 'blockLanguages'),
    renderCvSection('Centres d&rsquo;int&eacute;r&ecirc;t', renderBulletList(cv.interests || [], (item, index) => `<span${editAttr(`interestItem${index}`)}${dragAttr('interests', index)}>${escapeHtml(item)}${itemRemoveButton('interests', index)}</span>`), 'cv-interests', 'interests'),
    renderCvSection('Vie associative', renderBulletList(cv.volunteering || [], (item, index) => `<span${editAttr(`volunteeringItem${index}`)}${dragAttr('volunteering', index)}>${escapeHtml(item)}${itemRemoveButton('volunteering', index)}</span>`), 'cv-volunteering', 'volunteering')
  ].filter(hasContent).join('');

  const educationSection = renderCvSection('Formation', renderLegacyEducation(cv.education || []), 'cv-education', 'blockEducation');
  const mainSections = [
    renderCvSection('Profil', sections.profile, 'cv-profile', 'profile'),
    renderCvSection('Exp&eacute;rience', renderLegacyExperience(cv.experience || []), 'cv-experience', 'blockExperience')
  ].filter(hasContent).join('');

  const links = renderLinksList(cv);
  const continuationSections = [
    educationSection,
    renderCvSection('Certifications', renderBulletList(cv.certifications || [], (item, index) => `<span${dragAttr('certifications', index)}>${renderCertificationText(item, index)}${itemRemoveButton('certifications', index)}</span>`), 'cv-certifications', 'blockExtras'),
    renderCvSection('Projets', renderLegacyProjects(cv.projects || []), 'cv-projects', 'blockProjects'),
    renderCvSection('Sites web, portfolios, profils', renderBulletList(links, (item, index) => `<span${editAttr(`linkItem${index}`)}${dragAttr('links', index)}>${safeLink(item) || escapeHtml(item)}${itemRemoveButton('links', index)}</span>`), 'cv-links', 'links')
  ].filter(hasContent).join('');

  return { header, sidebarSections, mainSections, continuationSections };
}

function renderLegacySidebarCV(cv, b, sections) {
  const { header, sidebarSections, mainSections, continuationSections } = buildLegacySidebarParts(cv, b, sections);

  return `
    <div class="cv cv-legacy-sidebar">
      ${header}
      <div class="cv-layout">
        <aside class="cv-sidebar">${sidebarSections}</aside>
        <main class="cv-main">${mainSections}</main>
      </div>
      ${continuationSections ? `<div class="cv-continuation">${continuationSections}</div>` : ''}
    </div>
  `;
}

function renderLegacySidebarCVPages(cv, b, sections) {
  const { header, sidebarSections, mainSections, continuationSections } = buildLegacySidebarParts(cv, b, sections);
  const pages = [`
    <div class="cv cv-legacy-sidebar">
      ${header}
      <div class="cv-layout">
        <aside class="cv-sidebar">${sidebarSections}</aside>
        <main class="cv-main">${mainSections}</main>
      </div>
    </div>
  `];

  if (continuationSections) {
    pages.push(`
      <div class="cv cv-legacy-sidebar cv-legacy-sidebar-continuation">
        <div class="cv-continuation">${continuationSections}</div>
      </div>
    `);
  }

  return pages;
}

function freeformStyle(item) {
  const fontFamilies = {
    inter: 'Inter, Segoe UI, Arial, sans-serif',
    segoe: 'Segoe UI, Arial, sans-serif',
    arial: 'Arial, Helvetica Neue, sans-serif',
    georgia: 'Georgia, Times New Roman, serif'
  };
  const styles = [
    `--ff-x:${item.x}`,
    `--ff-y:${item.y}`,
    `--ff-w:${item.width}`,
    `--ff-h:${item.height}`,
    `--ff-font:${item.fontSize}`
  ];
  const titleFontSize = Number(item.titleFontSize);
  const subtitleFontSize = Number(item.subtitleFontSize);
  const textFontSize = Number(item.textFontSize);
  if (titleFontSize) styles.push(`--ff-title-font:${titleFontSize}`);
  if (subtitleFontSize) styles.push(`--ff-subtitle-font:${subtitleFontSize}`);
  if (textFontSize) styles.push(`--ff-text-font:${textFontSize}`);
  if (fontFamilies[item.fontFamily]) styles.push(`--ff-family:${fontFamilies[item.fontFamily]}`);
  styles.push(`--ff-align:${['left', 'center', 'right'].includes(item.textAlign) ? item.textAlign : 'left'}`);
  return styles.join(';');
}

function sanitizeInlineRichText(value = '') {
  const source = String(value || '').slice(0, 40000);
  if (!source) return '';
  if (!/[<]/.test(source) || typeof document === 'undefined') {
    return escapeHtml(source).replace(/\n/g, '<br>');
  }
  const template = document.createElement('template');
  template.innerHTML = source;
  const allowedTags = new Set(['strong', 'b', 'em', 'i', 'u', 'span', 'br']);
  const blockedTags = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template', 'noscript']);
  const allowedStyles = new Set(['font-weight', 'font-family', 'font-style', 'text-decoration', 'line-height', 'font-size']);
  const cleanInlineStyle = (raw) => String(raw || '').split(';').map((decl) => {
    const idx = decl.indexOf(':');
    if (idx < 1) return '';
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const val = decl.slice(idx + 1).trim();
    if (!allowedStyles.has(prop) || !val || val.length > 140) return '';
    if (/url\s*\(|expression\s*\(|@import|javascript:|vbscript:|[<>]/i.test(val)) return '';
    if (prop === 'font-family' && !/^[a-z0-9 ,"'_-]{1,100}$/i.test(val)) return '';
    if (prop === 'font-weight' && !/^(?:normal|bold|bolder|lighter|[1-9]00)$/i.test(val)) return '';
    if (prop === 'line-height' && !/^(?:normal|\d+(?:\.\d+)?(?:px|pt|em|rem|%)?)$/i.test(val)) return '';
    if (prop === 'font-size' && !/^(?:normal|\d+(?:\.\d+)?(?:px|pt|em|rem|%)?)$/i.test(val)) return '';
    return `${prop}:${val}`;
  }).filter(Boolean).join(';');

  const walk = (node) => {
    [...node.childNodes].forEach((child) => {
      if (child.nodeType === Node.COMMENT_NODE) { child.remove(); return; }
      if (child.nodeType === Node.TEXT_NODE) {
        if (child.nodeValue && child.nodeValue.includes('\n')) {
          const frag = document.createDocumentFragment();
          const lines = child.nodeValue.split('\n');
          lines.forEach((line, idx) => {
            if (line) frag.appendChild(document.createTextNode(line));
            if (idx < lines.length - 1) frag.appendChild(document.createElement('br'));
          });
          child.replaceWith(frag);
        }
        return;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) return;
      const tag = child.tagName.toLowerCase();
      if (blockedTags.has(tag)) { child.remove(); return; }
      if (!allowedTags.has(tag)) {
        const frag = document.createDocumentFragment();
        while (child.firstChild) frag.appendChild(child.firstChild);
        walk(frag);
        child.replaceWith(frag);
        return;
      }
      [...child.attributes].forEach((attr) => {
        if (attr.name.toLowerCase() !== 'style') {
          child.removeAttribute(attr.name);
          return;
        }
        const safe = cleanInlineStyle(attr.value);
        if (safe) child.setAttribute('style', safe);
        else child.removeAttribute('style');
      });
      walk(child);
    });
  };
  walk(template.content);
  return template.innerHTML.replace(/(<br\s*\/?>)+/gi, '<br>');
}

function renderStructuredText(value = '') {
  return sanitizeInlineRichText(value);
}

function normalizedMarkupText(markup = '') {
  let text = String(markup || '');
  if (typeof document !== 'undefined') {
    const template = document.createElement('template');
    template.innerHTML = text;
    text = template.content.textContent || '';
  } else {
    text = text
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;|&#160;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'");
  }
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function renderStructuredBasicsItem(item = {}, header = '') {
  if (!hasContent(header)) return '';
  const sourceFieldCount = Number.isInteger(item.sourceFieldCount) ? item.sourceFieldCount : 0;
  const existingHeaderText = normalizedMarkupText(header);
  const fields = (Array.isArray(item.fields) ? item.fields : [])
    .slice(sourceFieldCount)
    .filter((field) => {
      const content = String(field.content ?? field.text ?? '').trim();
      if (!hasContent(field.subtitle) && !hasContent(content)) return false;
      const normalizedContent = normalizedMarkupText(content);
      return !normalizedContent || !existingHeaderText.includes(normalizedContent);
    });
  if (!fields.length) return header;

  const legacyHeader = header.includes('legacy-identity');
  const rows = fields.map((field) => {
    const subtitle = hasContent(field.subtitle) ? `<strong>${renderStructuredText(field.subtitle)}</strong>${hasContent(field.content ?? field.text) ? ': ' : ''}` : '';
    const content = hasContent(field.content ?? field.text) ? renderStructuredText(field.content ?? field.text) : '';
    return legacyHeader
      ? `<li class="contact-extra">• ${subtitle}${content}</li>`
      : `<span class="cv-contact-row cv-contact-extra">${subtitle}${content}</span>`;
  }).join('');

  if (legacyHeader) {
    const legacyContactPattern = /(<ul\b[^>]*class="[^"]*\blegacy-contact\b[^"]*"[^>]*>[\s\S]*?)(<\/ul>)/i;
    if (legacyContactPattern.test(header)) {
      return header.replace(legacyContactPattern, (_match, open, close) => `${open}${rows}${close}`);
    }
    return header.replace(/(<div\b[^>]*class="[^"]*\blegacy-identity\b[^"]*"[^>]*>[\s\S]*?)(<\/div>)/i, (_match, open, close) => `${open}<ul class="legacy-contact">${rows}</ul>${close}`);
  }

  const contactPattern = /(<p\b[^>]*class="[^"]*\bcv-contact\b[^"]*"[^>]*>[\s\S]*?)(<\/p>)/i;
  if (contactPattern.test(header)) {
    return header.replace(contactPattern, (_match, open, close) => `${open}${rows}${close}`);
  }
  return header.replace(/<\/header>/i, `<p class="cv-contact">${rows}</p></header>`);
}

function renderStructuredFreeformItem(item = {}, key = '', sections = {}) {
  if (key === 'basics') return renderStructuredBasicsItem(item, sections.basics || '');
  const title = item.title || item.label || 'Item name';
  const fields = Array.isArray(item.fields) ? item.fields : [];
  const skillChipDesign = item.catalogTypeId === 'skills' && item.catalogDesignId === 'chips';
  const preserveClass = (item.preserveTemplate || item.converted) ? ' layout-structured-preserve' : '';
  const plainListClass = (fields.length > 0 && fields.every((field) => !hasContent(field.subtitle))) || /certif/i.test(`${title} ${item.label || ''}`)
    ? ' layout-structured-plain'
    : '';
  return `
    <section class="cv-section layout-added-item layout-structured-item${preserveClass}${plainListClass}" data-structured-item="true">
      <h2 data-structured-role="title" data-structured-field="-1">${sanitizeInlineRichText(title)}</h2>
      ${fields.map((field, index) => `
        <article class="item layout-structured-field" data-structured-field="${index}">
          <button class="structured-item-action structured-remove-block" type="button" data-action="remove-structured-field" data-freeform-key="${escapeHtml(key)}" data-index="${index}" title="Remove this block and its content" aria-label="Remove this block and its content">-</button>
          ${hasContent(field.subtitle) ? `<h3 data-structured-role="subtitle" data-structured-field="${index}">${sanitizeInlineRichText(field.subtitle)}</h3>` : ''}
          ${hasContent(field.content ?? field.text) ? `<p data-structured-role="text" data-structured-field="${index}"${skillChipDesign ? ' class="skill-design-chip-list"' : ''}>${skillChipDesign ? String(field.content ?? field.text).split(/[\n,;]+/).map((skill) => skill.trim()).filter(Boolean).map((skill) => `<span class="skill-design-chip">${renderStructuredText(skill)}</span>`).join('') : renderStructuredText(field.content ?? field.text)}</p>` : ''}
        </article>
      `).join('')}
      <button class="structured-item-action structured-add-block structured-add-block-bottom" type="button" data-action="add-structured-field" data-freeform-key="${escapeHtml(key)}" title="Add a block" aria-label="Add a block">+</button>
    </section>
  `;
}

function sanitizeCvMarkup(markup = '') {
  const source = String(markup || '').slice(0, 200000);
  if (!source || typeof document === 'undefined') return '';
  const template = document.createElement('template');
  template.innerHTML = source;
  const blockedTags = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template', 'noscript']);
  const allowedTags = new Set(['a','article','aside','b','blockquote','br','caption','code','div','em','figcaption','figure','footer','h1','h2','h3','h4','h5','h6','header','hr','i','img','li','main','ol','p','pre','section','small','span','strong','sub','sup','table','tbody','td','tfoot','th','thead','tr','u','ul']);
  const allowedAttributes = new Set(['alt','aria-hidden','aria-label','aria-level','class','colspan','data-edit-target','data-freeform-item','data-freeform-page','data-reorder-collection','data-reorder-index','data-structured-field','data-structured-item','data-structured-role','height','href','rel','role','rowspan','src','style','target','title','width']);
  const safeStyleProperties = new Set(['color','background-color','font-size','font-weight','font-style','font-family','text-align','text-decoration','text-transform','line-height','letter-spacing','margin','margin-top','margin-right','margin-bottom','margin-left','padding','padding-top','padding-right','padding-bottom','padding-left','border','border-color','border-width','border-style','border-radius','width','max-width','min-width','height','max-height','vertical-align','white-space','list-style-type','display','gap','column-gap','row-gap']);
  const safeUrl = (value, image = false) => {
    const text = String(value || '').trim().replace(/(?:×|✕|✖|%c3%97|%e2%9c%95|%e2%9c%96|&times;|&#215;|&#x0*d7;)$/i, '');
    if (!text || text.length > 2048 || text.startsWith('//') || /[\u0000-\u001f\u007f]/.test(text)) return '';
    if (image && /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(text) && text.length <= 1500000) return text;
    if (image && /^\/api\/photos\/[a-zA-Z0-9._-]+$/.test(text)) return text;
    try {
      const url = new URL(text, window.location.href);
      if (url.username || url.password) return '';
      if (image) return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
      return ['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol) ? url.href : '';
    } catch (_) { return ''; }
  };
  const cleanStyle = (value) => String(value || '').split(';').map((declaration) => {
    const index = declaration.indexOf(':');
    if (index < 1) return '';
    const property = declaration.slice(0, index).trim().toLowerCase();
    const content = declaration.slice(index + 1).trim();
    if (!safeStyleProperties.has(property) || !content || content.length > 180) return '';
    if (/url\s*\(|expression\s*\(|@import|behavior\s*:|javascript:|vbscript:|[<>]/i.test(content)) return '';
    return `${property}:${content}`;
  }).filter(Boolean).join(';');
  const removeControlSelector = '.canvas-item-remove, .structured-remove-block, [data-action="remove-collection-item"], [data-action="remove-structured-field"]';
  const lastTextNode = (node) => {
    if (!node) return null;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let last = null;
    while (walker.nextNode()) last = walker.currentNode;
    return last;
  };
  const stripLeakedRemoveGlyph = (control) => {
    let previous = control?.previousSibling;
    while (previous?.nodeType === Node.TEXT_NODE && !previous.textContent.trim()) previous = previous.previousSibling;
    const text = previous?.nodeType === Node.TEXT_NODE ? previous : lastTextNode(previous);
    if (!text) return;
    text.textContent = text.textContent.replace(/[\t \u00a0]*[×✕✖]\s*$/u, '');
    if (!text.textContent && text.parentNode) text.remove();
  };
  const stripTrailingGlyphFromEntry = (entry) => {
    const last = lastTextNode(entry);
    if (!last) return;
    last.textContent = last.textContent.replace(/[\t \u00a0]*[×✕✖]\s*$/u, '');
  };
  const walk = (node) => {
    [...node.childNodes].forEach((child) => {
      if (child.nodeType === Node.COMMENT_NODE) { child.remove(); return; }
      if (child.nodeType !== Node.ELEMENT_NODE) return;
      const tag = child.tagName.toLowerCase();
      if (child.matches?.(removeControlSelector)) {
        stripLeakedRemoveGlyph(child);
        child.remove();
        return;
      }
      if (blockedTags.has(tag)) { child.remove(); return; }
      if (!allowedTags.has(tag)) { child.remove(); return; }
      [...child.attributes].forEach((attribute) => {
        const name = attribute.name.toLowerCase();
        if (!allowedAttributes.has(name) || name.startsWith('on') || name === 'id') { child.removeAttribute(attribute.name); return; }
        if (name === 'href' || name === 'src') {
          const safe = safeUrl(attribute.value, name === 'src');
          if (safe) child.setAttribute(name, safe); else child.removeAttribute(name);
          return;
        }
        if (name === 'style') {
          const safe = cleanStyle(attribute.value);
          if (safe) child.setAttribute('style', safe); else child.removeAttribute('style');
        }
        if (name === 'target' && attribute.value !== '_blank') child.removeAttribute('target');
      });
      if (tag === 'a' && child.getAttribute('target') === '_blank') child.setAttribute('rel', 'noopener noreferrer');
      walk(child);
    });
  };
  walk(template.content);
  template.content.querySelectorAll('[data-reorder-collection]').forEach((entry) => {
    stripTrailingGlyphFromEntry(entry);
    entry.querySelectorAll('a[href]').forEach((link) => {
      const href = link.getAttribute('href') || '';
      const cleaned = href.replace(/(?:×|✕|✖|%c3%97|%e2%9c%95|%e2%9c%96|&times;|&#215;|&#x0*d7;)$/i, '');
      if (cleaned !== href) link.setAttribute('href', cleaned);
    });
  });
  return template.innerHTML.replace(/(<br\s*\/?>)+/gi, '<br>');
}

function syncBasicsPhotoSlotMarkup(html, liveBasicsSection) {
  if (!hasContent(liveBasicsSection) || typeof document === 'undefined') return html;
  const liveTpl = document.createElement('template');
  liveTpl.innerHTML = liveBasicsSection;
  const htmlTpl = document.createElement('template');
  htmlTpl.innerHTML = html;
  const liveLegacySlot = liveTpl.content.querySelector('.legacy-photo-slot');
  const htmlLegacySlot = htmlTpl.content.querySelector('.legacy-photo-slot');
  if (liveLegacySlot && htmlLegacySlot) {
    htmlLegacySlot.innerHTML = liveLegacySlot.innerHTML;
    return htmlTpl.innerHTML;
  }
  const livePhotoFrame = liveTpl.content.querySelector('.cv-photo-frame');
  const htmlPhotoFrame = htmlTpl.content.querySelector('.cv-photo-frame');
  if (livePhotoFrame && htmlPhotoFrame) {
    htmlPhotoFrame.replaceWith(livePhotoFrame.cloneNode(true));
    return htmlTpl.innerHTML;
  }
  if (livePhotoFrame && !htmlPhotoFrame) {
    const header = htmlTpl.content.querySelector('.cv-header');
    if (header) {
      header.insertBefore(livePhotoFrame.cloneNode(true), header.firstChild);
      return htmlTpl.innerHTML;
    }
  }
  if (!livePhotoFrame && htmlPhotoFrame) {
    htmlPhotoFrame.remove();
    return htmlTpl.innerHTML;
  }
  return html;
}

function syncBasicsContactLinksMarkup(html, liveBasicsSection) {
  if (!hasContent(liveBasicsSection) || typeof document === 'undefined') return html;
  const liveTpl = document.createElement('template');
  liveTpl.innerHTML = liveBasicsSection;
  const htmlTpl = document.createElement('template');
  htmlTpl.innerHTML = html;

  ['github', 'linkedin', 'portfolio'].forEach((target) => {
    const liveTarget = liveTpl.content.querySelector(`[data-edit-target="${target}"]`);
    const currentTarget = htmlTpl.content.querySelector(`[data-edit-target="${target}"]`);
    if (!liveTarget) {
      if (currentTarget) {
        const legacyRow = currentTarget.closest(`li.contact-${target}`);
        if (legacyRow) legacyRow.remove();
        else {
          const contactRow = currentTarget.closest('.cv-contact-row');
          currentTarget.remove();
          if (contactRow && !contactRow.textContent.trim()) contactRow.remove();
        }
      }
      return;
    }

    const liveLegacyRow = liveTarget.closest(`li.contact-${target}`);
    const currentLegacyRow = currentTarget?.closest(`li.contact-${target}`);
    if (liveLegacyRow && currentLegacyRow) {
      currentLegacyRow.replaceWith(liveLegacyRow.cloneNode(true));
      return;
    }
    if (currentTarget) {
      currentTarget.replaceWith(liveTarget.cloneNode(true));
      return;
    }

    if (liveLegacyRow) {
      let contactList = htmlTpl.content.querySelector('.legacy-contact');
      if (!contactList) {
        const identity = htmlTpl.content.querySelector('.legacy-identity');
        const liveList = liveTpl.content.querySelector('.legacy-contact');
        if (identity && liveList) {
          contactList = liveList.cloneNode(false);
          identity.appendChild(contactList);
        }
      }
      contactList?.appendChild(liveLegacyRow.cloneNode(true));
      return;
    }
    const liveContactRow = liveTarget.closest('.cv-contact-row');
    if (liveContactRow) {
      let contactBlock = htmlTpl.content.querySelector('.cv-contact');
      if (!contactBlock) {
        const header = htmlTpl.content.querySelector('.cv-header');
        const liveBlock = liveTpl.content.querySelector('.cv-contact');
        if (header && liveBlock) {
          contactBlock = liveBlock.cloneNode(false);
          header.appendChild(contactBlock);
        }
      }
      contactBlock?.appendChild(liveContactRow.cloneNode(true));
    }
  });
  return htmlTpl.innerHTML;
}

function freeformItemBody(key, item = {}, sections = {}) {
  if (item.structured) return renderStructuredFreeformItem(item, key, sections);
  if (key === 'basics') {
    if (hasContent(item.html)) {
      const liveHeader = sections[key] || '';
      const contactSynced = syncBasicsContactLinksMarkup(sanitizeCvMarkup(item.html), liveHeader);
      return syncBasicsPhotoSlotMarkup(contactSynced, liveHeader);
    }
    return sections[key] || '';
  }
  if (hasContent(item.html)) return sanitizeCvMarkup(item.html);
  return sections[key] || '';
}

function renderFreeformItem(key, item, sections = {}, pageNo = 1) {
  if ((Number(item.page) || 1) !== pageNo) return '';
  if (item.hidden) return ''; // removed from the page (restorable from Layers)
  const body = freeformItemBody(key, item, sections);
  if (!hasContent(body)) return '';
  const typographyClasses = [
    item.titleFontSize ? 'freeform-has-title-size' : '',
    item.subtitleFontSize ? 'freeform-has-subtitle-size' : '',
    item.textFontSize ? 'freeform-has-text-size' : ''
  ].filter(Boolean).join(' ');
  const targetMap = {
    basics: 'blockBasics',
    profile: 'profile',
    skills: 'blockSkills',
    experience: 'blockExperience',
    projects: 'blockProjects',
    education: 'blockEducation',
    extras: 'blockExtras'
  };
  const target = item.target || targetMap[key] || key;
  const catalog = typeof freeformItemCatalogIdentity === 'function'
    ? freeformItemCatalogIdentity(key, item)
    : { typeId: item.catalogTypeId || 'text', typeName: 'CV section', designId: item.catalogDesignId || 'original', designName: 'Original CV design', description: 'This section follows the original CV design.', detail: 'CV section · Original CV design' };
  const catalogDetail = escapeHtml(catalog.detail || `${catalog.typeName} · ${catalog.designName}`);
  return `
    <section class="freeform-item freeform-${escapeHtml(key)} freeform-type-${escapeHtml(catalog.typeId)} freeform-design-${escapeHtml(catalog.designId)} ${typographyClasses}" data-freeform-item="${escapeHtml(key)}" data-freeform-page="${Number(item.page) || 1}" data-freeform-locked="${item.locked ? 'true' : 'false'}" data-catalog-type="${escapeHtml(catalog.typeId)}" data-catalog-design="${escapeHtml(catalog.designId)}" data-edit-target="${escapeHtml(target)}" aria-label="${catalogDetail}" title="${escapeHtml(`${catalog.typeName} · ${catalog.designName}`)}" style="${freeformStyle(item)}">
      <button class="freeform-drag-handle" type="button" aria-label="Move ${escapeHtml(item.title || item.label || key)}" title="Drag to move this item" draggable="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h7m4 0h7M3 12l4-4m-4 4 4 4m13-8-4 4 4 4M12 6v12"/></svg></button>
      <button class="structured-item-action structured-add-block structured-add-block-top" type="button" data-action="add-structured-field" data-freeform-key="${escapeHtml(key)}" title="Add a block" aria-label="Add a block">+</button>
      <div class="freeform-item-content">${body}</div>
      <span class="freeform-resize-handle freeform-resize-e" data-freeform-resize="${escapeHtml(key)}" data-freeform-resize-edge="e" title="Resize width" aria-hidden="true"></span>
      <span class="freeform-resize-handle freeform-resize-s" data-freeform-resize="${escapeHtml(key)}" data-freeform-resize-edge="s" title="Resize height" aria-hidden="true"></span>
      <span class="freeform-resize-handle freeform-resize-se" data-freeform-resize="${escapeHtml(key)}" data-freeform-resize-edge="se" title="Resize width and height" aria-hidden="true"></span>
    </section>
  `;
}

function renderFreeformCV(cv, t, sections = {}, pageNo = 1) {
  const layout = normalizeFreeformLayout(cv.layout);
  const page = layout.page;
  const titleSize = layout.titleFontSize || 11;
  const subtitleSize = layout.subtitleFontSize || 11;
  const textSize = layout.textFontSize || 10.5;
  const communalVars = [
    `--ff-communal-title-font:${titleSize}`,
    `--ff-communal-subtitle-font:${subtitleSize}`,
    `--ff-communal-text-font:${textSize}`
  ].join(';');
  const styleStr = `--ff-page-w:${page.widthMm};--ff-page-h:${page.heightMm};--ff-pad:${page.paddingMm};${communalVars}`;
  return `
    <div class="cv cv-${escapeHtml(t)} cv-freeform-layout" data-freeform-page="${pageNo}" style="${styleStr}">
      ${Object.entries(layout.items).map(([key, item]) => renderFreeformItem(key, item, sections, pageNo)).join('')}
    </div>
  `;
}

function renderFreeformCVPages(cv, t, sections = {}) {
  const layout = normalizeFreeformLayout(cv.layout);
  const lastUsedPage = Math.max(1, ...Object.values(layout.items || {}).map((item) => Number(item.page) || 1));
  const pageCount = Math.max(1, layout.manualPageCount ? (Number(layout.pageCount) || 1) : lastUsedPage);
  return Array.from({ length: pageCount }, (_, index) => renderFreeformCV(cv, t, sections, index + 1));
}

function buildStandardCVSections(cv) {
  const b = cv.basics || {};
  const skills = (cv.skills || []).map((group, index) => `
    <div class="skill-group"${editAttr(`skillCategory${index}`)}${dragAttr('skills', index)}>
      ${itemRemoveButton('skills', index)}
      <h4${editAttr(`skillCategory${index}`)}>${escapeHtml(group.category)}</h4>
      <div>${(group.items || []).map((item, itemIndex) => editablePill(item, `skillItem${index}-${itemIndex}`)).join('')}</div>
    </div>
  `).join('');

  const exp = (cv.experience || []).map((item, index) => `
    <article class="item"${editAttr(`expRole${index}`)}${dragAttr('experience', index)}>
      ${itemRemoveButton('experience', index)}
      <div class="item-head">
        <div>
          <h3${editAttr(`expRole${index}`)}>${escapeHtml(item.role)}</h3>
          <p>${editableInlineParts([
            { target: `expCompany${index}`, value: item.company },
            { target: `expLocation${index}`, value: item.location }
          ])}</p>
        </div>
        <span>${editableInlineParts([
          { target: `expStart${index}`, value: item.start },
          { target: `expEnd${index}`, value: item.end }
        ])}</span>
      </div>
      ${item.summary ? editableText(`expSummary${index}`, item.summary, 'p') : ''}
      ${renderEditableBulletList(item.bullets || [], (bulletIndex) => `expBullet${index}-${bulletIndex}`)}
    </article>
  `).join('');

  const projects = (cv.projects || []).map((project, index) => {
    const link = project.link || project.url || '';
    return `
      <article class="item compact"${editAttr(`projectTitle${index}`)}${dragAttr('projects', index)}>
        ${itemRemoveButton('projects', index)}
        <h3><span${editAttr(`projectTitle${index}`)}>${escapeHtml(project.title)}</span> ${project.year ? `<span${editAttr(`projectYear${index}`)}>${escapeHtml(project.year)}</span>` : ''}</h3>
        ${project.description ? editableText(`projectDescription${index}`, project.description, 'p') : ''}
        ${project.stack?.length ? `<div>${(project.stack || []).map((stackItem, stackIndex) => editablePill(stackItem, `projectStackItem${index}-${stackIndex}`)).join('')}</div>` : ''}
        ${link ? `<div class="project-link">${editableLink(`projectLink${index}`, link)}</div>` : ''}
      </article>
    `;
  }).join('');

  const education = (cv.education || []).map((item, index) => {
    const details = editableInlineParts([
      { target: `educationDegree${index}`, value: item.degree },
      { target: `educationField${index}`, value: item.field },
      { target: `educationLocation${index}`, value: item.location },
      { target: `educationDate${index}`, value: item.date }
    ], ' &middot; ');
    return `
      <article class="item compact"${editAttr(`educationInstitution${index}`)}${dragAttr('education', index)}>
        ${itemRemoveButton('education', index)}
        <h3${editAttr(`educationInstitution${index}`)}>${escapeHtml(item.institution)}</h3>
        ${details ? `<p>${details}</p>` : ''}
      </article>
    `;
  }).join('');

  const cert = (cv.certifications || []).map((item, index) => `<li${dragAttr('certifications', index)}>${renderCertificationText(item, index)}${itemRemoveButton('certifications', index)}</li>`).join('');
  const lang = (cv.languages || []).map((item, index) => `<li${dragAttr('languages', index)}><span${editAttr(`languageName${index}`)}>${escapeHtml(item.name)}</span>: <span${editAttr(`languageLevel${index}`)}>${escapeHtml(item.level)}</span>${itemRemoveButton('languages', index)}</li>`).join('');
  const email = b.email ? safeLink(`mailto:${b.email}`, b.email) || escapeHtml(b.email) : '';
  const photo = b.image ? `
    <div class="cv-photo-frame"${editAttr('photo')}>
      <img src="${escapeHtml(b.image)}" alt="${escapeHtml(b.imageAlt || b.name || 'Profile photo')}">
    </div>
  ` : '';
  const contactRows = [
    b.address ? `<span class="cv-contact-row"${editAttr('address')}>${escapeHtml(b.address)}</span>` : '',
    b.phone || email ? `<span class="cv-contact-row"><span${editAttr('phone')}>${escapeHtml(b.phone)}</span>${b.phone && email ? ' &middot; ' : ''}<span${editAttr('email')}>${email}</span></span>` : '',
    ...renderContactLinks(b, cv.links).map((link) => `<span class="cv-contact-row">${link}</span>`)
  ].filter(Boolean);
  const header = `
    <header class="cv-header"${editAttr('blockBasics')}>
      ${photo}
      <div class="cv-title-block">
        <h1${editAttr('name')}>${escapeHtml(b.name)}</h1>
        ${b.headline ? `<h2${editAttr('headline')}>${escapeHtml(b.headline)}</h2>` : ''}
      </div>
      ${contactRows.length ? `<p class="cv-contact"${editAttr('address')}>${contactRows.join('')}</p>` : ''}
    </header>
  `;
  const profileSection = cv.profile ? `<section class="cv-section cv-profile"${editAttr('profile')}><h2>Profil</h2><p>${escapeHtml(cv.profile)}</p></section>` : '';
  const skillsSection = skills ? `<section class="cv-section cv-skills"${editAttr('blockSkills')}><h2>Comp&eacute;tences</h2><div class="skills">${skills}</div></section>` : '';
  const freeformSkillsSection = (cv.skills || []).map((group, index) => {
    if (!hasContent(group.category) && !(group.items || []).length) return '';
    return `
      <section class="cv-section cv-skills"${editAttr('blockSkills')}>
        <h2>Comp&eacute;tences</h2>
        <div class="skills">
          <div class="skill-group"${editAttr(`skillCategory${index}`)}${dragAttr('skills', index)}>
            ${itemRemoveButton('skills', index)}
            <h4${editAttr(`skillCategory${index}`)}>${escapeHtml(group.category)}</h4>
            <div>${(group.items || []).map((item, itemIndex) => editablePill(item, `skillItem${index}-${itemIndex}`)).join('')}</div>
          </div>
        </div>
      </section>
    `;
  }).filter(hasContent).join('');
  const expSection = exp ? `<section class="cv-section cv-experience"${editAttr('blockExperience')}><h2>Exp&eacute;rience</h2>${exp}</section>` : '';
  const projectsSection = projects ? `<section class="cv-section cv-projects"${editAttr('blockProjects')}><h2>Projets</h2>${projects}</section>` : '';
  const educationSection = education ? `<section class="cv-section cv-education"${editAttr('blockEducation')}><h2>Formation</h2>${education}</section>` : '';
  const extrasSection = (cert || lang) ? `
    <div class="two-cols cv-extras"${editAttr('blockExtras')}>
      ${cert ? `<section${editAttr('blockExtras')}><h2>Certifications</h2><ul>${cert}</ul></section>` : ''}
      ${lang ? `<section${editAttr('blockExtras')}><h2>Langues</h2><ul>${lang}</ul></section>` : ''}
    </div>
  ` : '';

  return {
    b,
    header,
    profileSection,
    skillsSection,
    freeformSkillsSection,
    expSection,
    projectsSection,
    educationSection,
    extrasSection
  };
}

function renderCV(cv, t = 'aurora') {
  const {
    b,
    header,
    profileSection,
    skillsSection,
    freeformSkillsSection,
    expSection,
    projectsSection,
    educationSection,
    extrasSection
  } = buildStandardCVSections(cv);

  if (cv.layoutMode === 'freeform') {
    const freeformBasicsHeader = t === 'legacy-sidebar'
      ? buildLegacySidebarParts(cv, b, {}).header
      : header;
    return renderFreeformCV(cv, t, {
      basics: freeformBasicsHeader,
      profile: profileSection,
      skills: freeformSkillsSection || skillsSection,
      experience: expSection,
      projects: projectsSection,
      education: educationSection,
      extras: extrasSection
    });
  }

  if (t === 'legacy-sidebar') {
    return renderLegacySidebarCV(cv, b, { profile: cv.profile ? `<p>${escapeHtml(cv.profile)}</p>` : '' });
  }

  return `
    <div class="cv cv-${escapeHtml(t)}">
      ${header}
      ${profileSection}
      ${skillsSection}
      ${expSection}
      ${projectsSection}
      ${educationSection}
      ${extrasSection}
    </div>
  `;
}

function renderCVPages(cv, t = 'aurora') {
  const { b, header, profileSection, skillsSection, freeformSkillsSection, expSection, projectsSection, educationSection, extrasSection } = buildStandardCVSections(cv);
  if (cv.layoutMode === 'freeform') {
    const freeformBasicsHeader = t === 'legacy-sidebar'
      ? buildLegacySidebarParts(cv, b, {}).header
      : header;
    return renderFreeformCVPages(cv, t, {
      basics: freeformBasicsHeader,
      profile: profileSection,
      skills: freeformSkillsSection || skillsSection,
      experience: expSection,
      projects: projectsSection,
      education: educationSection,
      extras: extrasSection
    });
  }
  if (t === 'legacy-sidebar') {
    return renderLegacySidebarCVPages(cv, b, { profile: cv.profile ? `<p>${escapeHtml(cv.profile)}</p>` : '' });
  }
  return [renderCV(cv, t)];
}
