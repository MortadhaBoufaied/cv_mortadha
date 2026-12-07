'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class MemoryStorage {
  constructor() { this.values = new Map(); }
  getItem(key) { return this.values.has(key) ? this.values.get(key) : null; }
  setItem(key, value) { this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
  get length() { return this.values.size; }
  key(index) { return [...this.values.keys()][index] || null; }
}

test('guest edits to an admin example stay in session storage without publishing', async () => {
  const sessionStorage = new MemoryStorage();
  const localStorage = new MemoryStorage();
  let apiCalls = 0;
  const context = vm.createContext({
    window: { sessionStorage, localStorage, dispatchEvent() {} },
    isAuthenticated: () => false,
    isAdmin: () => false,
    apiJson: async () => { apiCalls += 1; throw new Error('Guest edit unexpectedly called the API'); },
    console,
    CustomEvent: class CustomEvent {}
  });
  const sourcePath = path.join(__dirname, '..', '..', 'app', 'public', 'js', 'services', 'cv_utils.js');
  new vm.Script(fs.readFileSync(sourcePath, 'utf8'), { filename: sourcePath }).runInContext(context);
  const saveCurrentCV = vm.runInContext('saveCurrentCV', context);
  const publishedOriginal = {
    id: 'admin-design-example',
    title: 'Published original',
    template: 'legacy-sidebar',
    basics: { name: 'Original name' },
    profile: 'Original profile'
  };

  const savedDraft = await saveCurrentCV({ ...publishedOriginal, title: 'Guest session copy', profile: 'Edited profile' });

  assert.equal(publishedOriginal.title, 'Published original');
  assert.equal(savedDraft.title, 'Guest session copy');
  assert.equal(JSON.parse(sessionStorage.getItem('cvbuildr_cv')).profile, 'Edited profile');
  assert.equal(sessionStorage.getItem('cvbuildr_library'), null, 'the canonical example library is untouched');
  assert.equal(localStorage.length, 0, 'guest edits are not written to persistent local storage');
  assert.equal(apiCalls, 0, 'guest edits are not sent to the server');
});

test('signing in does not silently migrate every session project', async () => {
  const sessionStorage = new MemoryStorage();
  const projects = [{ id: 'guest-project', cvId: 'guest-cv', cvData: { id: 'guest-cv' } }];
  sessionStorage.setItem('cvbuildr_session_projects', JSON.stringify(projects));
  let apiCalls = 0;
  const context = vm.createContext({
    window: { sessionStorage },
    isAuthenticated: () => true,
    isAdmin: () => false,
    apiJson: async () => { apiCalls += 1; return { projects: [] }; },
    console,
    Date,
    Math,
    URLSearchParams
  });
  const sourcePath = path.join(__dirname, '..', '..', 'app', 'public', 'js', 'services', 'project_utils.js');
  new vm.Script(fs.readFileSync(sourcePath, 'utf8'), { filename: sourcePath }).runInContext(context);

  const migrated = await vm.runInContext('migrateSessionProjectsToAccount()', context);

  assert.equal(migrated.length, 0);
  assert.equal(sessionStorage.getItem('cvbuildr_session_projects'), JSON.stringify(projects));
  assert.equal(apiCalls, 0, 'the account is contacted only after the user confirms a specific import');
});

test('an authenticated session-draft route keeps edits in tab storage', () => {
  const sessionStorage = new MemoryStorage();
  const localStorage = new MemoryStorage();
  const context = vm.createContext({
    window: { sessionStorage, localStorage, location: { search: '?sessionDraft=1' } },
    isAuthenticated: () => true,
    getAccount: () => ({ id: 'usr-account', email: 'owner@example.test' }),
    console,
    URLSearchParams,
    CustomEvent: class CustomEvent {}
  });
  const sourcePath = path.join(__dirname, '..', '..', 'app', 'public', 'js', 'services', 'cv_utils.js');
  new vm.Script(fs.readFileSync(sourcePath, 'utf8'), { filename: sourcePath }).runInContext(context);

  vm.runInContext("workStorage().setItem('cvbuildr_cv', '{\\\"title\\\":\\\"Session only\\\"}')", context);

  assert.match(sessionStorage.getItem('cvbuildr_cv'), /Session only/);
  assert.equal(localStorage.length, 0, 'session-only work is not copied into persistent account storage');
});

test('session draft notice is reserved for changed designs and blank CVs', () => {
  const context = vm.createContext({
    window: { sessionStorage: new MemoryStorage() },
    isAuthenticated: () => false,
    isAdmin: () => false,
    console,
    URLSearchParams
  });
  const sourcePath = path.join(__dirname, '..', '..', 'app', 'public', 'js', 'services', 'project_utils.js');
  new vm.Script(fs.readFileSync(sourcePath, 'utf8'), { filename: sourcePath }).runInContext(context);
  const shouldShowNotice = vm.runInContext('shouldShowSessionDraftNotice', context);

  assert.equal(shouldShowNotice({ designBaseline: 'default-design' }, 'default-design'), false);
  assert.equal(shouldShowNotice({ designBaseline: 'default-design' }, 'customized-design'), true);
  assert.equal(shouldShowNotice({ createdFromScratch: true }, 'default-design'), true);
  assert.equal(shouldShowNotice({ designHistory: [{ design: 'Aurora' }, { design: 'Blueprint' }] }, 'current'), true);
  assert.equal(shouldShowNotice({ designHistory: [{ design: 'Aurora' }] }, 'current'), false);
});

test('blank CV creation remains available from the dashboard and project list', () => {
  const appPath = path.join(__dirname, '..', '..', 'app', 'public', 'js', 'controllers', 'app.js');
  const projectsPath = path.join(__dirname, '..', '..', 'app', 'public', 'js', 'controllers', 'projects.js');
  const editorPath = path.join(__dirname, '..', '..', 'app', 'public', 'js', 'controllers', 'editor.js');
  assert.match(fs.readFileSync(appPath, 'utf8'), /editor\.html\?new=1/);
  assert.match(fs.readFileSync(projectsPath, 'utf8'), /editor\.html\?new=1/);
  assert.match(fs.readFileSync(editorPath, 'utf8'), /if \(state\.isNew\)/);
});

test('signed-in session alert spans the account panel and stacks on narrow screens', () => {
  const cssPath = path.join(__dirname, '..', '..', 'app', 'public', 'css', 'components.css');
  const css = fs.readFileSync(cssPath, 'utf8');
  assert.match(css, /\.session-draft-offer\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
  assert.match(css, /\.session-draft-offer\s*>\s*div\s*\{[^}]*min-width:\s*0/);
  assert.match(css, /@media\s*\(max-width:\s*760px\)[\s\S]*?\.session-draft-offer\s*\{[^}]*flex-direction:\s*column/);
  assert.match(css, /\.session-draft-offer\s*>\s*\[hidden\]\s*\{\s*display:\s*none\s*!important/);
});

test('admin session prompt offers replacement only for a draft based on an admin default', async () => {
  async function promptState(project) {
    const elements = new Map();
    const document = {
      addEventListener() {},
      getElementById(id) {
        if (!elements.has(id)) {
          elements.set(id, {
            hidden: false,
            value: '',
            textContent: '',
            open: false,
            classList: { toggle() {} },
            showModal() { this.open = true; },
            close() { this.open = false; }
          });
        }
        return elements.get(id);
      }
    };
    const context = vm.createContext({
      document,
      window: { location: { href: 'http://localhost/account.html', search: '' } },
      sessionStorage: new MemoryStorage(),
      isAdmin: () => true,
      URL,
      URLSearchParams,
      console
    });
    const sourcePath = path.join(__dirname, '..', '..', 'app', 'public', 'js', 'controllers', 'account.js');
    new vm.Script(fs.readFileSync(sourcePath, 'utf8'), { filename: sourcePath }).runInContext(context);
    vm.runInContext(`pendingSessionDraft = ${JSON.stringify(project)}`, context);
    await vm.runInContext('openSessionDraftDialog()', context);
    return {
      replaceHidden: elements.get('replaceAdminDefault').hidden,
      newDesignHidden: elements.get('saveAsNewAdminDesign').hidden,
      copy: elements.get('sessionDraftDialogCopy').textContent
    };
  }

  const basedOnAdminDefault = await promptState({
    id: 'draft-from-default',
    projectName: 'Aurora copy',
    savedDesignId: 'admin-default-1',
    savedDesignName: 'Aurora',
    savedDesignOwnerRole: 'ADMIN'
  });
  assert.equal(basedOnAdminDefault.replaceHidden, false);
  assert.equal(basedOnAdminDefault.newDesignHidden, false);
  assert.match(basedOnAdminDefault.copy, /Replace that default/);

  const newDesign = await promptState({ id: 'draft-from-scratch', projectName: 'Fresh design' });
  assert.equal(newDesign.replaceHidden, true);
  assert.equal(newDesign.newDesignHidden, false);
  assert.doesNotMatch(newDesign.copy, /Replace that default/);

  const basedOnUserDesign = await promptState({
    id: 'draft-from-user-design',
    savedDesignId: 'user-design-1',
    savedDesignName: 'Private look',
    savedDesignOwnerRole: 'USER'
  });
  assert.equal(basedOnUserDesign.replaceHidden, true);
  assert.equal(basedOnUserDesign.newDesignHidden, false);
});

test('admin personal CV saves privately via /api/me/personal-cv and persists on reload without leaking into public cache', async () => {
  const sessionStorage = new MemoryStorage();
  const localStorage = new MemoryStorage();
  let serverPersonalCv = {
    id: 'mortadha-fullstack',
    title: 'Mortadha Boufaied',
    template: 'legacy-sidebar',
    basics: { name: 'MORTADHA BOUFAIED', email: 'boufaiedmortadha7@gmail.com' },
    profile: 'Initial profile',
    certifications: [{ title: 'CDOSS' }]
  };
  const publicLibrary = {
    version: 8,
    defaultCvId: 'sample-fullstack',
    cvs: [{ id: 'sample-fullstack', title: 'Sample CV', template: 'aurora', basics: { name: 'Sample User' } }]
  };
  const apiCalls = [];
  const context = vm.createContext({
    window: { sessionStorage, localStorage, dispatchEvent() {} },
    isAuthenticated: () => true,
    isAdmin: () => true,
    getAccount: () => ({ id: 'usr-admin', email: 'boufaiedmortadha7@gmail.com', role: 'ADMIN' }),
    apiJson: async (url, options = {}) => {
      apiCalls.push({ url, method: options.method || 'GET' });
      if (url === '/api/me/personal-cv' && (!options.method || options.method === 'GET')) {
        return { cv: serverPersonalCv };
      }
      if (url === '/api/me/personal-cv' && options.method === 'PUT') {
        serverPersonalCv = options.body.cv;
        return { cv: serverPersonalCv };
      }
      if (url === '/api/admin/cv-library/cvs') {
        throw new Error('Private personal CV must not be published to public library');
      }
      return {};
    },
    fetch: async () => ({ ok: true, json: async () => ({ library: publicLibrary }) }),
    console,
    URLSearchParams,
    CustomEvent: class CustomEvent {}
  });
  const sourcePath = path.join(__dirname, '..', '..', 'app', 'public', 'js', 'services', 'cv_utils.js');
  new vm.Script(fs.readFileSync(sourcePath, 'utf8'), { filename: sourcePath }).runInContext(context);

  const saved = await vm.runInContext(`saveCurrentCV({
    id: 'mortadha-fullstack',
    title: 'Mortadha Boufaied',
    template: 'legacy-sidebar',
    basics: { name: 'MORTADHA BOUFAIED', email: 'boufaiedmortadha7@gmail.com' },
    profile: 'Updated profile as admin',
    certifications: [{ title: 'AWS Certified' }]
  })`, context);

  assert.equal(saved.profile, 'Updated profile as admin');
  assert.ok(apiCalls.some((call) => call.url === '/api/me/personal-cv' && call.method === 'PUT'));
  assert.equal(apiCalls.some((call) => call.url.includes('/api/admin/cv-library')), false);

  const accountLibKey = 'cvbuildr:account:usr-admin:cvbuildr_library';
  const storedPublic = JSON.parse(localStorage.getItem(accountLibKey) || 'null');
  if (storedPublic) {
    assert.equal(storedPublic.cvs.some((cv) => cv.id === 'mortadha-fullstack'), false);
  }

  vm.runInContext('CV_LIBRARY_CACHE = null; CV_LIBRARY_CACHE_SCOPE = "";', context);
  const reloaded = await vm.runInContext('selectCV("mortadha-fullstack")', context);
  assert.equal(reloaded.profile, 'Updated profile as admin');
  assert.deepEqual(Array.from(reloaded.certifications, (c) => c.title), ['AWS Certified']);
});
