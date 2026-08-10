/**
 * router.js — Hash-based client-side router
 *
 * Maps URL hashes to page modules, lazy-loads them on demand, and
 * manages active nav-link highlighting and the topbar page title.
 *
 * Implements Requirement 14 (Responsive/Accessible UI) and the
 * frontend module structure defined in the design document.
 */

/** @type {string|null} */
let currentRoute = null;

/** @type {boolean} */
let routerInitialised = false;

/**
 * Route definitions.
 * Each key is a URL hash; the value is a function that returns a
 * dynamic import() promise resolving to the page module.
 *
 * Page modules must export a default `render(container, params)` function.
 */
const routes = {
  '#/dashboard':    () => import('./dashboard.js'),
  '#/work-orders':  () => import('./workOrders.js'),
  '#/assets':       () => import('./assets.js'),
  '#/pm-schedules': () => import('./pm.js'),
  '#/inventory':    () => import('./inventory.js'),
  '#/reports':      () => import('./reports.js'),
  '#/users':        () => import('./users.js'),
  '#/audit-log':    () => import('./auditLog.js'),
  '#/login':        () => import('./auth.js'),
};

/**
 * Human-readable titles for each route, shown in the topbar and browser tab.
 */
const routeTitles = {
  '#/dashboard':    'Dashboard',
  '#/work-orders':  'Work Orders',
  '#/assets':       'Assets',
  '#/pm-schedules': 'PM Schedules',
  '#/inventory':    'Inventory',
  '#/reports':      'Reports',
  '#/users':        'User Management',
  '#/audit-log':    'Audit Log',
  '#/login':        'Login',
};

// ---------------------------------------------------------------------------
// Nav-link active state
// ---------------------------------------------------------------------------

/**
 * Update the active state on sidebar nav links.
 * Uses aria-current="page" for accessibility and applies active CSS classes.
 *
 * @param {string} hash - The current route hash (without query string).
 */
function updateActiveNavLink(hash) {
  document.querySelectorAll('.nav-link[data-route]').forEach((link) => {
    const isActive = link.dataset.route === hash;
    link.setAttribute('aria-current', isActive ? 'page' : 'false');

    if (isActive) {
      link.classList.add(
        'bg-primary-50', 'dark:bg-primary-950',
        'text-primary-700', 'dark:text-primary-300'
      );
      link.classList.remove(
        'text-neutral-600', 'dark:text-neutral-400'
      );
    } else {
      link.classList.remove(
        'bg-primary-50', 'dark:bg-primary-950',
        'text-primary-700', 'dark:text-primary-300'
      );
      link.classList.add(
        'text-neutral-600', 'dark:text-neutral-400'
      );
    }
  });
}

// ---------------------------------------------------------------------------
// Page title
// ---------------------------------------------------------------------------

/**
 * Update the page title in the topbar and the browser tab.
 * @param {string} hash - The current route hash.
 */
function updatePageTitle(hash) {
  const title = routeTitles[hash] ?? 'CMMS';

  const titleEl = document.getElementById('page-title');
  if (titleEl) {
    titleEl.textContent = title;
  }

  document.title = `${title} — CMMS`;
}

// ---------------------------------------------------------------------------
// Loading state
// ---------------------------------------------------------------------------

/**
 * Show a lightweight inline loading indicator inside the content area.
 * Uses the shared loading overlay from index.html.
 */
function showPageLoading() {
  const overlay = document.getElementById('loading-overlay');
  if (overlay) {
    overlay.classList.remove('hidden');
    overlay.setAttribute('aria-busy', 'true');
  }
}

/**
 * Hide the loading indicator.
 */
function hidePageLoading() {
  const overlay = document.getElementById('loading-overlay');
  if (overlay) {
    overlay.classList.add('hidden');
    overlay.setAttribute('aria-busy', 'false');
  }
}

// ---------------------------------------------------------------------------
// 404 handler
// ---------------------------------------------------------------------------

/**
 * Render a "Page not found" message into the main content area.
 * @param {HTMLElement} container
 * @param {string} requestedRoute - The route that was not found.
 */
function renderNotFound(container, requestedRoute) {
  container.innerHTML = `
    <div class="flex flex-col items-center justify-center min-h-[50vh] text-center px-4">
      <div class="mb-6 text-neutral-300 dark:text-neutral-600">
        <svg class="mx-auto h-20 w-20" xmlns="http://www.w3.org/2000/svg" fill="none"
             viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"
                d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0
                   11-18 0 9 9 0 0118 0z" />
        </svg>
      </div>
      <h2 class="text-2xl font-bold text-neutral-700 dark:text-neutral-300 mb-2">
        Page not found
      </h2>
      <p class="text-neutral-500 dark:text-neutral-400 mb-2 max-w-sm">
        The page <code class="font-mono text-sm bg-neutral-100 dark:bg-neutral-800
        px-1.5 py-0.5 rounded">${sanitizeText(requestedRoute)}</code>
        does not exist.
      </p>
      <p class="text-neutral-500 dark:text-neutral-400 mb-8 max-w-sm">
        It may have been moved or the URL may be incorrect.
      </p>
      <a href="#/dashboard"
         class="btn-primary">
        Go to Dashboard
      </a>
    </div>
  `;
}

/**
 * Minimal text sanitiser for use before the full ui.js is loaded.
 * @param {string} str
 * @returns {string}
 */
function sanitizeText(str) {
  const div = document.createElement('div');
  div.appendChild(document.createTextNode(String(str ?? '')));
  return div.innerHTML;
}

// ---------------------------------------------------------------------------
// Hash parsing
// ---------------------------------------------------------------------------

/**
 * Parse a hash URL into a route key and query params object.
 *
 * Examples:
 *   '#/work-orders?status=open'  → { route: '#/work-orders', params: { status: 'open' } }
 *   '#/dashboard'                → { route: '#/dashboard',   params: {} }
 *
 * @param {string} hash - The raw window.location.hash value.
 * @returns {{ route: string, params: Record<string, string> }}
 */
function parseHash(hash) {
  const questionIdx = hash.indexOf('?');
  if (questionIdx === -1) {
    return { route: hash || '#/dashboard', params: {} };
  }

  const route = hash.slice(0, questionIdx);
  const queryString = hash.slice(questionIdx + 1);

  /** @type {Record<string, string>} */
  const params = {};
  if (queryString) {
    queryString.split('&').forEach((pair) => {
      const eqIdx = pair.indexOf('=');
      if (eqIdx === -1) {
        const key = decodeURIComponent(pair);
        if (key) params[key] = '';
      } else {
        const key = decodeURIComponent(pair.slice(0, eqIdx));
        const value = decodeURIComponent(pair.slice(eqIdx + 1));
        if (key) params[key] = value;
      }
    });
  }

  return { route: route || '#/dashboard', params };
}

// ---------------------------------------------------------------------------
// Mobile sidebar auto-close
// ---------------------------------------------------------------------------

/**
 * Close the mobile sidebar drawer after navigation.
 * Only acts on viewports narrower than the lg breakpoint (1024px).
 */
function closeMobileSidebar() {
  if (window.innerWidth >= 1024) return;

  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebar-overlay');
  const toggleBtn = document.getElementById('sidebar-toggle');

  if (sidebar) {
    sidebar.classList.add('-translate-x-full');
    sidebar.classList.remove('translate-x-0');
  }
  if (overlay) {
    overlay.classList.add('hidden');
    overlay.setAttribute('aria-hidden', 'true');
  }
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-expanded', 'false');
  }
}

// ---------------------------------------------------------------------------
// Core route handler
// ---------------------------------------------------------------------------

/**
 * Handle a route change: parse the hash, load the page module, and render it.
 * Shows a loading overlay while the module is being fetched.
 */
async function handleRoute() {
  const rawHash = window.location.hash || '#/dashboard';
  const { route, params } = parseHash(rawHash);

  currentRoute = route;

  const container = document.getElementById('app-content');
  if (!container) return;

  updateActiveNavLink(route);
  updatePageTitle(route);
  closeMobileSidebar();

  const loader = routes[route];

  if (!loader) {
    renderNotFound(container, route);
    container.focus();
    return;
  }

  showPageLoading();

  try {
    const module = await loader();

    // Support both `export default function render()` and `export function render()`
    const renderFn = module.default ?? module.render;

    if (typeof renderFn === 'function') {
      await renderFn(container, params);
    } else {
      console.warn(`[router] Module for "${route}" does not export a render function.`);
      container.innerHTML = `
        <div class="p-6 text-neutral-500 dark:text-neutral-400">
          <p>This page has no content yet.</p>
        </div>
      `;
    }

    // Move focus to the main content area for screen-reader accessibility
    container.focus();
  } catch (err) {
    console.error(`[router] Failed to load module for "${route}":`, err);
    container.innerHTML = `
      <div class="p-6 rounded-md bg-danger-50 dark:bg-danger-950 border border-danger-200
                  dark:border-danger-800 text-danger-700 dark:text-danger-300">
        <p class="font-semibold mb-1">Failed to load page</p>
        <p class="text-sm">${sanitizeText(err?.message ?? 'An unexpected error occurred.')}</p>
        <a href="#/dashboard" class="inline-block mt-4 text-sm underline hover:no-underline">
          Return to Dashboard
        </a>
      </div>
    `;
  } finally {
    hidePageLoading();
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Initialise the router by attaching event listeners.
 * Safe to call multiple times — subsequent calls are no-ops.
 */
export function initRouter() {
  if (routerInitialised) return;
  routerInitialised = true;

  window.addEventListener('hashchange', handleRoute);

  // Trigger immediately — DOMContentLoaded may have already fired
  handleRoute();
}

/**
 * Programmatically navigate to a route.
 *
 * @param {string} hash - e.g. '#/dashboard' or '#/work-orders?status=open'
 */
export function navigate(hash) {
  if (window.location.hash !== hash) {
    window.location.hash = hash;
  } else {
    // Same hash — force a re-render (e.g. after login)
    handleRoute();
  }
}

/**
 * Return the currently active route hash (without query string).
 * @returns {string|null}
 */
export function getCurrentRoute() {
  return currentRoute;
}

/**
 * Build a hash URL with query parameters.
 *
 * @param {string} route  - Base route, e.g. '#/work-orders'
 * @param {Record<string, string|number|boolean>} params - Query params to append.
 * @returns {string}      - e.g. '#/work-orders?status=open&priority=high'
 */
export function buildUrl(route, params = {}) {
  const entries = Object.entries(params).filter(
    ([, v]) => v !== undefined && v !== null && v !== ''
  );
  if (entries.length === 0) return route;

  const qs = entries
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

  return `${route}?${qs}`;
}
