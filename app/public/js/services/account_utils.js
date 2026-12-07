const ACCESS_TOKEN_KEY = 'cvbuildr_access_token';
const AUTH_USER_KEY = 'cvbuildr_auth_user';
let accessTokenMemory = '';
let tokenRefreshPromise = null;
let authInitializationPromise = null;

// The frontend and API are served from one origin. Never forward a bearer
// token to a URL supplied by browser storage or query parameters.
function getApiBaseUrl() { return ''; }

function authStorage() {
  return typeof getSafeSessionStorage === 'function' ? getSafeSessionStorage() : window.sessionStorage;
}

function getAccessToken() {
  return accessTokenMemory;
}

function getAccount() {
  try {
    const user = JSON.parse(authStorage().getItem(AUTH_USER_KEY) || 'null');
    if (user?.email) return { ...user, signedIn: true };
  } catch (error) {
    console.warn('Ignoring invalid auth user data', error);
  }
  return { name: 'Guest', email: '', role: 'GUEST', signedIn: false };
}

function isAuthenticated() {
  return Boolean(getAccessToken() && getAccount().signedIn);
}

function isAdmin() {
  return getAccount().role === 'ADMIN';
}

function setAuthSession(data = {}) {
  const previous = getAccount();
  if (data.accessToken) accessTokenMemory = data.accessToken;
  if (data.user) {
    const previousIdentity = String(previous.id || previous.email || '').trim().toLowerCase();
    const nextIdentity = String(data.user.id || data.user.email || '').trim().toLowerCase();
    // Project cache keys are tab-scoped; discard them when accounts switch so a
    // second user cannot briefly see another account's cached project list.
    if (nextIdentity && previousIdentity && nextIdentity !== previousIdentity) {
      authStorage().removeItem('cvbuildr_server_projects');
      authStorage().removeItem('cvbuildr_current_project_id');
    }
    authStorage().setItem(AUTH_USER_KEY, JSON.stringify(data.user));
  }
  renderAccountNav();
  return getAccount();
}

function clearAuthSession() {
  accessTokenMemory = '';
  authStorage().removeItem(ACCESS_TOKEN_KEY);
  authStorage().removeItem(AUTH_USER_KEY);
  // Never leave an authenticated account's project cache visible after auth is lost.
  authStorage().removeItem('cvbuildr_server_projects');
  authStorage().removeItem('cvbuildr_current_project_id');
  renderAccountNav();
}

async function refreshAccessToken() {
  if (tokenRefreshPromise) return tokenRefreshPromise;
  tokenRefreshPromise = (async () => {
    try {
      const baseUrl = getApiBaseUrl();
      const url = baseUrl ? `${baseUrl}/api/auth/refresh` : '/api/auth/refresh';
      const response = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      });
      if (!response.ok) {
        clearAuthSession();
        return null;
      }
      const data = await response.json();
      if (!data.accessToken || !data.user) {
        clearAuthSession();
        return null;
      }
      return setAuthSession(data);
    } catch (error) {
      clearAuthSession();
      return null;
    }
  })().finally(() => { tokenRefreshPromise = null; });
  return tokenRefreshPromise;
}

async function apiFetch(path, options = {}, retry = true) {
  const headers = { ...(options.headers || {}) };
  const hasBody = options.body !== undefined;
  if (hasBody && !(options.body instanceof FormData)) headers['Content-Type'] = headers['Content-Type'] || 'application/json';
  const token = getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const baseUrl = getApiBaseUrl();
  const url = baseUrl ? `${baseUrl}${path}` : path;
  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'same-origin',
    body: hasBody && typeof options.body !== 'string' && !(options.body instanceof FormData)
      ? JSON.stringify(options.body)
      : options.body
  });
  if (response.status === 401 && retry) {
    const refreshed = await refreshAccessToken();
    if (refreshed?.signedIn) return apiFetch(path, options, false);
  }
  return response;
}

async function apiJson(path, options = {}) {
  const response = await apiFetch(path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || data.message || `Request failed (${response.status})`);
  return data;
}

async function loginAccount(email, password) {
  const data = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { email, password }
  });
  return setAuthSession(data);
}

async function registerAccount(name, email, password) {
  const data = await apiJson('/api/auth/register', {
    method: 'POST',
    body: { name, email, password }
  });
  return setAuthSession(data);
}

async function logoutAccount() {
  const account = getAccount();
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' }, false);
  } finally {
    // Remove this account's local workspace on explicit sign-out. The server-side
    // saved projects remain available when the same account signs in again.
    if (typeof clearAccountWorkspace === 'function') clearAccountWorkspace(account.id || account.email);
    clearAuthSession();
    authStorage().removeItem('cvbuildr_server_projects');
    authStorage().removeItem('cvbuildr_current_project_id');
  }
}

async function initializeAuth() {
  if (authInitializationPromise) return authInitializationPromise;
  authInitializationPromise = (async () => {
    if (getAccessToken()) {
      try {
        const data = await apiJson('/api/auth/me');
        setAuthSession(data);
      } catch (error) {
        await refreshAccessToken();
      }
    } else {
      await refreshAccessToken();
    }
    renderAccountNav();
    return getAccount();
  })().finally(() => { authInitializationPromise = null; });
  return authInitializationPromise;
}

function accountLabel() {
  const account = getAccount();
  if (!account.signedIn) return 'Sign in';
  return account.name || account.email || 'Account';
}

function renderAccountNav() {
  const account = getAccount();
  const link = document.getElementById('accountNav');
  if (link) link.textContent = accountLabel();
  document.querySelectorAll('[data-auth-only], a[href="projects.html"]').forEach((node) => {
    node.hidden = !account.signedIn || account.role === 'ADMIN';
  });
  document.querySelectorAll('[data-guest-only]').forEach((node) => {
    node.hidden = account.signedIn;
  });
  document.querySelectorAll('[data-admin-only], a[href="admin.html"]').forEach((node) => {
    node.hidden = account.role !== 'ADMIN';
  });
}

document.addEventListener('DOMContentLoaded', () => {
  renderAccountNav();
  initializeAuth().catch(() => renderAccountNav());
});





function authServerHint(error) {
  const message = String(error?.message || error || '');
  if (location.protocol === 'file:') return 'Authentication needs the Node server. Run `npm install` then `npm start`, and open http://127.0.0.1:8765/account.html.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(message)) return 'Authentication server is not reachable. Start the app with `npm start` and open the local server URL, not the raw HTML file.';
  return message;
}
