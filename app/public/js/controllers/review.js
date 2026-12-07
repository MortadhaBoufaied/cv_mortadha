/* Honest CV quality checklist and exact skill-phrase overlap view. No generated ATS/AI claims. */
(function () {
  'use strict';
  let currentCv = null;
  let checks = [];
  let activeTab = 'foundation';
  const $ = (id) => document.getElementById(id);
  const text = (value) => String(value || '').trim();
  const flat = (list) => Array.isArray(list) ? list : [];
  const allText = (cv) => {
    const basics = cv.basics || {};
    return [basics.name, basics.headline, cv.profile,
      ...flat(cv.experience).flatMap((x) => [x.role, x.company, x.summary, ...flat(x.bullets)]),
      ...flat(cv.projects).flatMap((x) => [x.title, x.description, ...flat(x.stack)]),
      ...flat(cv.skills).flatMap((x) => [x.category, ...flat(x.items)])
    ].map(text).join(' ');
  };
  function add(group, title, detail, status, target, weight = 1) { checks.push({ group, title, detail, status, target, weight }); }
  function buildChecks(cv) {
    checks = [];
    const b = cv.basics || {};
    const experience = flat(cv.experience);
    const projects = flat(cv.projects);
    const skills = flat(cv.skills).flatMap((g) => flat(g.items));
    const education = flat(cv.education);
    const languages = flat(cv.languages);
    const bullets = experience.flatMap((x) => flat(x.bullets));
    const content = allText(cv);
    add('foundation', 'Full name is included', 'Use the professional name you want recruiters to see.', text(b.name).length > 2 ? 'pass' : 'danger', 'blockBasics', 2);
    add('foundation', 'Target role or headline is clear', 'Name the role or professional direction you are applying for.', text(b.headline).length > 3 ? 'pass' : 'warning', 'blockBasics', 2);
    add('foundation', 'At least one contact method', 'Add a working email address or phone number.', b.email || b.phone ? 'pass' : 'danger', 'blockBasics', 2);
    add('foundation', 'Professional summary has substance', 'A useful summary normally explains strengths, focus and value in a few concise sentences.', text(cv.profile).length >= 80 ? 'pass' : 'warning', 'profile', 2);
    add('foundation', 'Relevant experience or activities', 'Include employment, internships, volunteering or relevant practical experience.', experience.length || flat(cv.volunteering).length ? 'pass' : 'warning', 'blockExperience', 2);
    add('foundation', 'Education or training', 'Add relevant degrees, training or professional education.', education.length ? 'pass' : 'warning', 'blockEducation', 1.5);
    add('foundation', 'Skills are listed', 'Group skills into readable categories and keep them relevant to the role.', skills.length >= 3 ? 'pass' : 'warning', 'blockSkills', 1.5);
    add('foundation', 'Projects demonstrate practical work', 'Add selected projects when they strengthen your application, especially for early-career roles.', projects.length ? 'pass' : 'warning', 'blockProjects', 1);
    add('foundation', 'Language proficiency is described', 'List languages and use an accurate proficiency level.', languages.length ? 'pass' : 'warning', 'blockLanguages', 1);
    add('foundation', 'Useful professional links', 'Add a portfolio, LinkedIn or GitHub link only when it is relevant and up to date.', b.linkedin || b.github || b.portfolio || flat(cv.links).length ? 'pass' : 'warning', 'blockBasics', 1);

    const longBullets = bullets.filter((x) => text(x).length > 230).length;
    const firstPerson = /\b(i|my|me|we|our)\b/i.test([...experience.map((x) => x.summary), ...bullets].join(' '));
    const generic = /\b(hardworking|team player|self starter|highly motivated|dynamic individual)\b/i.test(content);
    const actionVerb = /\b(built|developed|designed|implemented|led|managed|improved|created|delivered|automated|analyzed|maintained|coordinated|optimized|reduced|increased|launched|integrated|refactored)\b/i.test(bullets.join(' '));
    add('language', 'Experience bullets are concise', longBullets ? `${longBullets} bullet(s) are longer than 230 characters. Consider shortening them.` : 'No unusually long experience bullets were detected.', longBullets ? 'warning' : 'pass', 'blockExperience', 1);
    add('language', 'Writing uses direct phrasing', firstPerson ? 'Some experience statements use first-person wording. Rewrite them as direct action statements.' : 'No first-person wording was found in experience summaries or bullets.', firstPerson ? 'warning' : 'pass', 'blockExperience', 1);
    add('language', 'Specific action verbs are present', actionVerb ? 'At least one action verb was detected in experience bullets.' : 'Try starting responsibility statements with precise action verbs.', actionVerb ? 'pass' : 'warning', 'blockExperience', 1);
    add('language', 'Generic self-descriptions are limited', generic ? 'Replace generic claims with a concrete example or evidence.' : 'No common generic self-description phrases were detected.', generic ? 'warning' : 'pass', 'profile', 1);
    const hasCoreNarrative = text(cv.profile).length >= 40 && experience.some((x) => text(x.summary) || flat(x.bullets).some((v) => text(v)));
    add('language', 'Summary and experience are not empty', hasCoreNarrative ? 'The core narrative sections contain written content.' : 'Add enough detail for readers to understand your responsibilities and strengths.', hasCoreNarrative ? 'pass' : 'warning', 'blockExperience', 1);

    const placeholders = /\b(lorem ipsum|your name|your@email|example\.com|insert here|replace me|company name|job title)\b/i.test(allText(cv));
    const missingRole = experience.filter((x) => !text(x.role) || !text(x.company)).length;
    const missingDates = experience.filter((x) => !text(x.start) && !text(x.end)).length;
    const invalidEmail = Boolean(b.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text(b.email)));
    add('redflags', 'No obvious placeholder text', placeholders ? 'Replace sample wording and placeholder values before sharing your CV.' : 'No common placeholder phrases were detected.', placeholders ? 'danger' : 'pass', 'blockBasics', 2);
    add('redflags', 'Experience entries identify role and organization', missingRole ? `${missingRole} experience item(s) lack a role or organization.` : 'Experience entries include both role and organization.', missingRole ? 'warning' : 'pass', 'blockExperience', 1.5);
    add('redflags', 'Experience dates are included where possible', missingDates ? `${missingDates} experience item(s) have no date range.` : 'Experience entries have date information.', missingDates ? 'warning' : 'pass', 'blockExperience', 1);
    add('redflags', 'Email format looks valid', invalidEmail ? 'The email field does not look like a valid address. Check it before exporting.' : 'The email field is either empty or has a basic valid format.', invalidEmail ? 'danger' : 'pass', 'blockBasics', 1.5);

    const quantified = /\b\d+(?:\.\d+)?\s*(%|percent|users|clients|projects|hours|days|weeks|months|years|€|\$|tn?d|items)\b/i.test(content);
    const outcomeWords = /\b(reduced|increased|improved|saved|accelerated|automated|delivered|grew|raised|cut|optimized)\b/i.test(content);
    const stackPresent = projects.some((x) => flat(x.stack).length > 0);
    const bulletsPresent = bullets.length >= 3;
    add('impact', 'Achievements include evidence where accurate', quantified ? 'At least one quantified result was detected. Verify that the figure is accurate and explain its context.' : 'Add measurable results only when you can support them; qualitative outcomes are also useful.', quantified ? 'pass' : 'warning', 'blockExperience', 1.5);
    add('impact', 'Results-focused language appears', outcomeWords ? 'Outcome-oriented verbs were detected.' : 'Describe what changed because of your work, not only what you were assigned.', outcomeWords ? 'pass' : 'warning', 'blockExperience', 1);
    add('impact', 'Project technologies or methods are shown', stackPresent ? 'At least one project includes a technology or method list.' : 'For relevant projects, identify the technologies, tools or methods you used.', stackPresent ? 'pass' : 'warning', 'blockProjects', 1);
    add('impact', 'Experience includes a useful set of detail points', bulletsPresent ? 'Three or more experience bullets were detected.' : 'Add concise bullets for key responsibilities or results when relevant.', bulletsPresent ? 'pass' : 'warning', 'blockExperience', 1);
    return checks;
  }
  function summary() {
    const totalWeight = checks.reduce((n, c) => n + c.weight, 0) || 1;
    const pass = checks.filter((c) => c.status === 'pass').length;
    const danger = checks.filter((c) => c.status === 'danger').length;
    const warning = checks.filter((c) => c.status === 'warning').length;
    const unclassified = checks.length - pass - danger - warning;
    const passedWeight = checks.filter((c) => c.status === 'pass').reduce((n, c) => n + c.weight, 0);
    const score = Math.round(passedWeight / totalWeight * 100);
    return { score, danger, warning: warning + unclassified, pass, unclassified };
  }
  function safeText(value) { return typeof escapeHtml === 'function' ? escapeHtml(value) : String(value).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function render() {
    const stats = summary();
    $('reviewScore').textContent = `${stats.score}%`;
    $('reviewScoreRing').style.setProperty('--score', `${stats.score}%`);
    $('reviewScoreTitle').textContent = stats.score >= 85 ? 'Strong checklist coverage' : stats.score >= 60 ? 'Good foundation to build on' : 'A few important areas need attention';
    $('reviewScoreDescription').textContent = `${stats.pass} of ${checks.length} individual checks passed. Review the suggestions before exporting.`;
    $('reviewAttentionCount').textContent = stats.danger;
    $('reviewImproveCount').textContent = stats.warning;
    $('reviewPassedCount').textContent = stats.pass;
    const visible = checks.filter((item) => item.group === activeTab);
    $('reviewChecks').innerHTML = visible.map((item) => {
      const icon = item.status === 'pass' ? '✓' : item.status === 'danger' ? '!' : '↗';
      const action = item.status === 'pass' ? 'View in Studio' : 'Improve';
      return `<article class="review-check-row ${item.status}"><span class="review-check-status" aria-hidden="true">${icon}</span><span class="review-check-copy"><strong>${safeText(item.title)}</strong><small>${safeText(item.detail)}</small></span><a class="review-check-action" href="editor.html?cv=${encodeURIComponent(currentCv.id || '')}#${encodeURIComponent(item.target)}">${action}</a></article>`;
    }).join('') || '<p class="review-empty">No checks in this category.</p>';
    const opportunities = checks.filter((item) => item.status !== 'pass').slice(0, 5);
    $('reviewOpportunities').innerHTML = opportunities.length ? opportunities.map((item, index) => `<article class="review-opportunity"><span class="review-opportunity-index">${index + 1}</span><div><strong>${safeText(item.title)}</strong><p>${safeText(item.detail)}</p></div></article>`).join('') : '<p class="review-empty">No outstanding checklist items. Review the CV for accuracy before sharing.</p>';
    $('reviewEditLink').href = `editor.html?cv=${encodeURIComponent(currentCv.id || '')}`;
  }
  function renderJobMatch() {
    const job = $('jobDescriptionInput').value;
    const result = matchJob(currentCv, job);
    $('jobMatchStatus').textContent = result.jobProvided ? `${result.present.length} of your ${result.trackedCount} skills appear in this job post` : 'Paste a job description first.';
    if (!result.jobProvided || !result.trackedCount) { $('jobMatchResults').innerHTML = '<p class="muted-line">Add a job description and CV skills to compare phrase overlap.</p>'; return; }
    const chips = (list, missing) => list.length ? list.map((item) => `<span class="job-match-chip ${missing ? 'missing' : ''}">${safeText(item)}</span>`).join('') : '<span class="muted-line">None detected.</span>';
    $('jobMatchResults').innerHTML = `<article class="job-match-result-card"><h3>In your CV and the job post (${result.present.length})</h3><div class="job-match-chips">${chips(result.present, false)}</div></article><article class="job-match-result-card"><h3>In your CV, not mentioned in the job post (${result.missing.length})</h3><div class="job-match-chips">${chips(result.missing, true)}</div></article>`;
  }
  async function loadReview() {
    const params = new URLSearchParams(location.search);
    const requested = params.get('cv');
    let library = { cvs: [] };
    try { library = await loadLibrary({ forceFile: false }); } catch (_) { /* fallback below */ }
    const cvs = flat(library.cvs);
    const projects = typeof loadProjects === 'function' ? loadProjects() : [];
    let cv = requested ? cvs.find((item) => item.id === requested) : null;
    if (!cv && requested && typeof selectCV === 'function') { try { cv = await selectCV(requested); } catch (_) {} }
    if (!cv) { try { cv = await getCurrentCV(); } catch (_) { cv = clone(window.DEFAULT_SAMPLE_CV || {}); } }
    currentCv = cv || clone(window.DEFAULT_SAMPLE_CV || {});
    const select = $('reviewCvSelect');
    const unique = new Map();
    [...cvs, ...projects.map((project) => project.cv).filter(Boolean), currentCv].forEach((item) => { if (item?.id) unique.set(item.id, item); });
    select.innerHTML = [...unique.values()].map((item) => `<option value="${safeText(item.id)}" ${item.id === currentCv.id ? 'selected' : ''}>${safeText(item.title || item.basics?.name || item.id)}</option>`).join('');
    select.disabled = select.options.length < 2;
    buildChecks(currentCv);
    render();
  }
  document.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-review-tab]');
    if (tab) {
      activeTab = tab.dataset.reviewTab;
      document.querySelectorAll('[data-review-tab]').forEach((button) => { const active = button === tab; button.classList.toggle('active', active); button.setAttribute('aria-selected', String(active)); });
      render();
    }
    if (event.target.closest('#reviewRefresh')) { buildChecks(currentCv); render(); }
    if (event.target.closest('#runJobMatch')) renderJobMatch();
  });
  $('reviewCvSelect').addEventListener('change', async (event) => {
    try { currentCv = await selectCV(event.target.value); buildChecks(currentCv); render(); $('jobMatchResults').innerHTML = '<p class="muted-line">Choose Compare skill phrases to run a new comparison.</p>'; }
    catch (error) { $('reviewScoreDescription').textContent = error.message; }
  });
  document.addEventListener('DOMContentLoaded', async () => {
    try { await initializeAuth(); await loadReview(); }
    catch (error) { $('reviewChecks').innerHTML = `<p class="review-empty">Unable to load the selected CV: ${safeText(error.message)}</p>`; }
  });
})();
