function analyzeCV(cv = {}) {
  const basics = cv.basics && typeof cv.basics === 'object' ? cv.basics : {};
  const sections = [
    ['Contact details', Boolean(basics.email || basics.phone), 12, 'blockBasics'],
    ['Target role', Boolean(String(basics.headline || '').trim()), 10, 'blockBasics'],
    ['Professional summary', String(cv.profile || '').trim().length >= 80, 12, 'profile'],
    ['Skills', (cv.skills || []).some((group) => Array.isArray(group.items) && group.items.length > 0), 12, 'blockSkills'],
    ['Experience or relevant activities', (cv.experience || []).length > 0 || (cv.volunteering || []).length > 0, 18, 'blockExperience'],
    ['Projects or portfolio work', (cv.projects || []).length > 0 || Boolean(basics.portfolio), 12, 'blockProjects'],
    ['Education or training', (cv.education || []).length > 0, 10, 'blockEducation'],
    ['Languages', (cv.languages || []).length > 0, 6, 'blockLanguages'],
    ['Useful links', Boolean(basics.linkedin || basics.github || basics.portfolio || (cv.links || []).length), 4, 'blockBasics'],
    ['Evidence and outcomes', /\d+|%/.test(JSON.stringify([cv.experience || [], cv.projects || []])), 4, 'blockExperience']
  ];
  let score = 0;
  const details = sections.map(([name, ok, points, target]) => {
    if (ok) score += points;
    return { name, ok, pts: points, target, fix: `Review ${name.toLowerCase()}` };
  });
  return { score, details, label: 'CV completeness checklist' };
}

function renderAnalysis(result) {
  return `
    <h2>${escapeHtml(result.label || 'CV completeness checklist')}</h2>
    <p class="muted-line">A practical section checklist, not an ATS score or a prediction of interview success.</p>
    <div class="analysis-progress" role="status" aria-label="CV completeness">${result.score}% of checklist points completed</div>
    <ul>
      ${result.details.map((detail) => `
        <li class="${detail.ok ? 'ok' : 'fix'}">
          <b>${detail.ok ? 'Done' : 'Review'}</b>
          <span class="analysis-copy">
            <span class="analysis-name">${escapeHtml(detail.name)}</span>
            <small>${detail.ok ? `+${detail.pts} checklist points` : escapeHtml(detail.fix)}</small>
          </span>
          <button class="analysis-action" type="button" data-focus-target="${escapeHtml(detail.target)}">${detail.ok ? 'View' : 'Edit'}</button>
        </li>
      `).join('')}
    </ul>
  `;
}

function improvementSuggestions(cv = {}) {
  const suggestions = [];
  if (!cv.basics?.email && !cv.basics?.phone) suggestions.push('Add at least one reliable contact method.');
  if (!String(cv.basics?.headline || '').trim()) suggestions.push('Add a clear target role or professional headline.');
  if (String(cv.profile || '').trim().length < 80) suggestions.push('Write a concise summary that explains your strengths and direction.');
  if (!(cv.experience || []).length && !(cv.projects || []).length) suggestions.push('Add relevant experience, projects, volunteering, or practical work.');
  if (!(cv.projects || []).length && !cv.basics?.portfolio) suggestions.push('Consider adding projects or a portfolio link to demonstrate your work.');
  if (!suggestions.length) suggestions.push('Review every statement for accuracy, clarity, and evidence before exporting.');
  return suggestions;
}
