function normalizeMatchText(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9+#.\s/-]/g, ' ').replace(/\s+/g, ' ').trim();
}

function collectCvSkillTerms(cv = {}) {
  const terms = [];
  (Array.isArray(cv.skills) ? cv.skills : []).forEach((group) => {
    if (!group || typeof group !== 'object') return;
    (Array.isArray(group.items) ? group.items : []).forEach((item) => {
      const term = String(item || '').trim();
      if (term.length >= 2 && term.length <= 80) terms.push(term);
    });
    const category = String(group.category || '').trim();
    if (category.length >= 3 && category.length <= 80) terms.push(category);
  });
  return [...new Map(terms.map((term) => [normalizeMatchText(term), term])).values()]
    .filter((term) => normalizeMatchText(term));
}

function matchJob(cv, job = '') {
  const jobText = normalizeMatchText(job);
  const tracked = collectCvSkillTerms(cv);
  const present = tracked.filter((term) => jobText.includes(normalizeMatchText(term)));
  const missing = tracked.filter((term) => !jobText.includes(normalizeMatchText(term)));
  const score = !jobText || !tracked.length ? null : Math.round((present.length / tracked.length) * 100);
  return { score, present, missing, trackedCount: tracked.length, jobProvided: Boolean(jobText) };
}

function renderJobMatch(result) {
  const scoreLabel = Number.isFinite(result.score) ? `${result.score}% keyword overlap` : 'Not enough information';
  const explanation = !result.jobProvided
    ? 'Paste a job description to compare its wording with the skills listed in your CV.'
    : !result.trackedCount
      ? 'Add skills to your CV before comparing it with a job description.'
      : 'This is a basic phrase-overlap aid, not an ATS score, semantic assessment, or prediction of hiring success.';
  return `
    <div class="job-match-summary">
      <h2>Tracked skill overlap</h2>
      <span class="score-pill">${escapeHtml(scoreLabel)}</span>
    </div>
    <p class="muted-line">${escapeHtml(explanation)}</p>
    <h3>Skills mentioned in the job description</h3>
    <div>${result.present.map(pill).join('') || '<p class="muted-line compact">No matching CV skill phrases found.</p>'}</div>
    <h3>CV skills not found in the description</h3>
    <div>${result.missing.map((item) => `<span class="pill missing">${escapeHtml(item)}</span>`).join('') || '<p class="muted-line compact">No unmatched CV skill phrases.</p>'}</div>
  `;
}
