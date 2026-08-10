/**
 * app.js — Application entry point
 *
 * Responsibilities:
 *  - Dark mode initialisation (localStorage + prefers-color-scheme)
 *  - Auth state check on load (GET /api/v1/auth/me)
 *  - Topbar user display and role-gated nav items
 *  - Router initialisation for authenticated users
 *  - Session polling (every 5 minutes)
 *  - Event wiring: dark mode toggle, logout button, sidebar hamburger
 *  - RBAC helpers: getUser() and can(action)
 *
 * Implements Requirements 1 (Auth), 2 (RBAC), 13 (Security), 14 (UI/Dark Mode).
 */

import { api } from './api.js';
import { initRouter, navigate } from './router.js';
import { initNotifications, stopNotifications } from './notifications.js';

// ---------------------------------------------------------------------------
// Module-level auth state
// ---------------------------------------------------------------------------

/** @type {{ id: number, name: string, email: string, role: string }|null} */
let currentUser = null;

/**
 * Return the currently authenticated user object, or null if not logged in.
 * @returns {{ id: number, name: string, email: string, role: string }|null}
 */
export function getUser() {
  return currentUser;
}

/**
 * RBAC permission check.
 *
 * Maps abstract action names to the roles permitted to perform them.
 * This is a UX convenience — all real enforcement is server-side via
 * the CheckRole middleware (Requirement 2.6).
 *
 * @param {string} action - A permission key (e.g. 'create:work-order').
 * @returns {boolean}
 */
export function can(action) {
  if (!currentUser) return false;

  const { role } = currentUser;

  /** @type {Record<string, string[]>} */
  const permissions = {
    // Assets
    'create:asset':      ['supervisor', 'administrator'],
    'edit:asset':        ['supervisor', 'administrator'],
    'deactivate:asset':  ['supervisor', 'administrator'],

    // Work Orders
    'create:work-order':        ['supervisor', 'administrator'],
    'edit:work-order':          ['supervisor', 'administrator'],
    'update:work-order-status': ['technician', 'supervisor', 'administrator'],

    // PM Schedules
    'create:pm-schedule': ['supervisor', 'administrator'],
    'edit:pm-schedule':   ['supervisor', 'administrator'],

    // Inventory / Parts
    'create:part':  ['supervisor', 'administrator'],
    'edit:part':    ['supervisor', 'administrator'],
    'adjust:stock': ['supervisor', 'administrator'],

    // Reports
    'view:reports':   ['supervisor', 'administrator'],
    'export:reports': ['supervisor', 'administrator'],

    // User management
    'manage:users': ['administrator'],

    // Audit log
    'view:audit-log': ['administrator'],
  };

  const allowed = permissions[action];
  if (!allowed) return false;
  return allowed.includes(role);
}

// ---------------------------------------------------------------------------
// Dark mode
// ---------------------------------------------------------------------------

/**
 * Initialise dark mode from localStorage, falling back to the OS preference.
 * The inline <script> in index.html already applies the class before first
 * paint; this function syncs the toggle button state.
 */
function initDarkMode() {
  const stored = localStorage.getItem('darkMode');
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = stored !== null ? stored === 'true' : prefersDark;

  // Ensure the HTML class is correct (the inline script may have run before
  // this module loaded, but we re-apply to be safe).
  applyDarkMode(isDark);
}

/**
 * Apply or remove dark mode and update the toggle button state.
 * @param {boolean} enable
 */
function applyDarkMode(enable) {
  const html = document.documentElement;
  const toggleBtn = document.getElementById('dark-mode-toggle');
  const iconSun  = document.getElementById('icon-sun');
  const iconMoon = document.getElementById('icon-moon');

  if (enable) {
    html.classList.add('dark');
  } else {
    html.classList.remove('dark');
  }

  if (toggleBtn) {
    toggleBtn.setAttribute('aria-pressed', String(enable));
  }
  // Sun icon visible in dark mode (click to go light)
  if (iconSun)  iconSun.classList.toggle('hidden', !enable);
  // Moon icon visible in light mode (click to go dark)
  if (iconMoon) iconMoon.classList.toggle('hidden', enable);
}

/**
 * Toggle dark mode and persist the preference to localStorage.
 * Requirement 14.3 & 14.4.
 */
function toggleDarkMode() {
  const isDark = document.documentElement.classList.contains('dark');
  const next = !isDark;
  localStorage.setItem('darkMode', String(next));
  applyDarkMode(next);
}

// ---------------------------------------------------------------------------
// Topbar / nav helpers
// ---------------------------------------------------------------------------

/**
 * Populate the topbar user display name.
 * @param {string} name
 */
function updateTopbarUser(name) {
  const el = document.getElementById('user-display-name');
  if (el) {
    // Use textContent (not innerHTML) to prevent XSS — Requirement 13.3
    el.textContent = name;
  }
}

/**
 * Show nav items that are gated behind specific roles.
 *
 * Items use the `data-role-required` attribute on their <li> wrapper.
 * The attribute value is a comma-separated list of allowed roles,
 * e.g. data-role-required="supervisor,administrator".
 *
 * @param {string} role - The authenticated user's role.
 */
function showRoleGatedNavItems(role) {
  document.querySelectorAll('[data-role-required]').forEach((el) => {
    const required = el.dataset.roleRequired
      .split(',')
      .map((r) => r.trim());

    if (required.includes(role)) {
      el.classList.remove('hidden');
    }
  });
}

// ---------------------------------------------------------------------------
// Login page
// ---------------------------------------------------------------------------

/**
 * Show the login page by hiding the entire authenticated shell (topbar,
 * sidebar, main layout wrapper) and rendering the login form full-screen.
 * The router will lazy-load auth.js.
 */
async function showLoginPage() {
  // Hide every part of the authenticated shell
  const topbar         = document.getElementById('topbar');
  const sidebar        = document.getElementById('sidebar');
  const sidebarOverlay = document.getElementById('sidebar-overlay');
  const appLayout      = document.querySelector('.flex.flex-col.min-h-screen.pt-16');

  if (topbar)         topbar.classList.add('hidden');
  if (sidebar)        sidebar.classList.add('hidden');
  if (sidebarOverlay) sidebarOverlay.classList.add('hidden');

  // Remove the pt-16 / lg:pl-64 offset so the login form fills the viewport
  if (appLayout) {
    appLayout.classList.remove('pt-16', 'lg:pl-64');
  }

  // Initialise the router so the #/login route resolves
  initRouter();
  navigate('#/login');
}

// ---------------------------------------------------------------------------
// Session polling (Requirement 1.4 / 3.7)
// ---------------------------------------------------------------------------

/** @type {number|null} */
let sessionPollInterval = null;

/**
 * Start polling the auth endpoint every 5 minutes to detect session expiry.
 * On a 401 response, api.js dispatches 'auth:expired' which triggers logout.
 */
function startSessionPolling() {
  const FIVE_MINUTES = 5 * 60 * 1000;

  sessionPollInterval = window.setInterval(async () => {
    try {
      await api.get('/api/v1/auth/me');
    } catch {
      // api.js dispatches 'auth:expired' on 401; nothing more needed here.
    }
  }, FIVE_MINUTES);
}

// ---------------------------------------------------------------------------
// Logout
// ---------------------------------------------------------------------------

/**
 * Log the user out: POST to the logout endpoint, clear state, redirect.
 * Requirement 1.5.
 */
async function logout() {
  try {
    await api.post('/api/v1/auth/logout');
  } catch {
    // Proceed to login regardless of server response
  } finally {
    currentUser = null;

    if (sessionPollInterval !== null) {
      clearInterval(sessionPollInterval);
      sessionPollInterval = null;
    }

    stopNotifications();

    // Full page reload clears all in-memory state
    window.location.hash = '#/login';
    window.location.reload();
  }
}

// ---------------------------------------------------------------------------
// Sidebar toggle (mobile) — Requirement 14.1 / 14.2
// ---------------------------------------------------------------------------

/**
 * Wire up the hamburger button to show/hide the sidebar drawer on mobile.
 */
function initSidebarToggle() {
  const toggleBtn = document.getElementById('sidebar-toggle');
  const sidebar   = document.getElementById('sidebar');
  const overlay   = document.getElementById('sidebar-overlay');

  if (!toggleBtn || !sidebar) return;

  function openSidebar() {
    sidebar.classList.remove('-translate-x-full');
    sidebar.classList.add('translate-x-0');
    toggleBtn.setAttribute('aria-expanded', 'true');
    if (overlay) {
      overlay.classList.remove('hidden');
      overlay.setAttribute('aria-hidden', 'false');
    }
    // Move focus into the sidebar for keyboard users
    const firstLink = sidebar.querySelector('.nav-link');
    if (firstLink) firstLink.focus();
  }

  function closeSidebar() {
    sidebar.classList.add('-translate-x-full');
    sidebar.classList.remove('translate-x-0');
    toggleBtn.setAttribute('aria-expanded', 'false');
    if (overlay) {
      overlay.classList.add('hidden');
      overlay.setAttribute('aria-hidden', 'true');
    }
  }

  toggleBtn.addEventListener('click', () => {
    const isOpen = toggleBtn.getAttribute('aria-expanded') === 'true';
    if (isOpen) {
      closeSidebar();
    } else {
      openSidebar();
    }
  });

  // Close when the backdrop overlay is tapped/clicked
  if (overlay) {
    overlay.addEventListener('click', closeSidebar);
  }

  // Close on Escape key when sidebar is open
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && toggleBtn.getAttribute('aria-expanded') === 'true') {
      closeSidebar();
      toggleBtn.focus();
    }
  });
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

/**
 * Main initialisation — runs on DOMContentLoaded.
 */
async function init() {
  // 1. Apply dark mode before anything renders to avoid flash of wrong theme
  initDarkMode();

  // 2. Wire up dark mode toggle button
  const darkModeToggle = document.getElementById('dark-mode-toggle');
  if (darkModeToggle) {
    darkModeToggle.addEventListener('click', toggleDarkMode);
  }

  // 3. Wire up logout button
  const logoutBtn = document.getElementById('logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', logout);
  }

  // 4. Wire up sidebar hamburger
  initSidebarToggle();

  // 5. Listen for session expiry events dispatched by api.js (Requirement 1.4)
  window.addEventListener('auth:expired', () => {
    currentUser = null;
    if (sessionPollInterval !== null) {
      clearInterval(sessionPollInterval);
      sessionPollInterval = null;
    }
    stopNotifications();
    navigate('#/login');
  });

  // 6. Check authentication state
  try {
    const response = await api.get('/api/v1/auth/me');
    // Expected shape: { data: { id, name, email, role } }
    currentUser = response.data ?? response;

    // 7. Update topbar with authenticated user's name
    updateTopbarUser(currentUser.name);

    // 8. Reveal role-gated nav items
    showRoleGatedNavItems(currentUser.role);

    // 9. Ensure the sidebar and topbar controls are visible
    const sidebar     = document.getElementById('sidebar');
    const userDisplay = document.getElementById('user-display-name');
    const notifBtn    = document.getElementById('notif-btn');
    const logoutBtnEl = document.getElementById('logout-btn');

    if (sidebar)     sidebar.classList.remove('hidden');
    if (userDisplay) userDisplay.classList.remove('hidden');
    if (notifBtn)    notifBtn.classList.remove('hidden');
    if (logoutBtnEl) logoutBtnEl.classList.remove('hidden');

    // 10. Initialise the router (lazy-loads page modules on navigation)
    initRouter();

    // 11. Start session validity polling
    startSessionPolling();

    // 12. Initialise notification badge and panel
    initNotifications();
  } catch {
    // Not authenticated — show the login page
    await showLoginPage();
  }
}

document.addEventListener('DOMContentLoaded', init);
