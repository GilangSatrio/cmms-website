/**
 * pm.js — Preventive Maintenance Scheduling module
 *
 * Renders a paginated PM schedule list with search/filter, a create/edit
 * slide-over form with frequency selector and checklist editor, and a
 * 30-day calendar view showing upcoming PM tasks.
 *
 * Imports:
 *   api, can  — from app.js
 *   showToast, sanitize, debounce — from ui.js
 */

import { api, can } from './app.js';
import { showToast, sanitize, debounce } from './ui.js';

// ---------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------

/** @type {number} Current page (1-indexed). */
let currentPage = 1;

/** @type {number} Total pages from last API response. */
let totalPages = 1;

/** @type {HTMLElement|null} Root container passed to render(). */
let rootContainer = null;

/** @type {object} Active filter values. */
let activeFilters = { name: '', asset_id: '', is_active: '' };

/** @type {number|null} ID of the PM schedule currently shown in the slide-over. */
let slideOverScheduleId = null;

/** @type {'details'|'checklist'} Active tab in the slide-over. */
let activeTab = 'details';

/** @type {'list'|'calendar'} Current view mode. */
let viewMode = 'list';

/** @type {Array} Checklist items being edited in the form. */
let editingChecklist = [];

/** @type {Array} Cached assets for the asset selector. */
let cachedAssets = [];

/** @type {Array} Cached technician users for the assigned_to selector. */
let cachedTechnicians = [];

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Render the PM schedules page into the given container.
 *
 * @param {HTMLElement} container
 * @param {Record<string, string>} [params] - Optional pre-set filter params from the router
 *   (e.g. { is_active: '1' } when navigating from a KPI card).
 */
export default async function render(container, params = {}) {
  rootContainer = container;

  // Reset filters to defaults on each render, then apply any pre-set params.
  activeFilters = { name: '', asset_id: '', is_active: '' };

  const validFilterKeys = Object.keys(activeFilters);
  validFilterKeys.forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(params, key) && params[key] !== undefined) {
      activeFilters[key] = params[key];
    }
  });
  container.innerHTML = buildPageShell();

  wireFilterBar();
  wireCreateButton();
  wireSlideOverClose();
  wireViewToggle();

  // Pre-fetch assets and users for form selectors (non-blocking)
  loadSelectData();

  loadPage(1);
}

// ---------------------------------------------------------------------------
// Page shell HTML
// ---------------------------------------------------------------------------

function buildPageShell() {
  return `
    <div class="p-4 sm:p-6 lg:p-8">
      <!-- Page header -->
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <h1 class="text-2xl font-bold text-gray-900 dark:text-white">PM Schedules</h1>
        <div class="flex items-center gap-3">
          <!-- View toggle -->
          <div class="inline-flex rounded-md shadow-sm" role="group" aria-label="View mode">
            <button
              id="btn-view-list"
              type="button"
              class="px-3 py-2 text-sm font-medium rounded-l-md border border-gray-300 dark:border-gray-600
                     bg-blue-600 text-white
                     focus:outline-none focus:ring-2 focus:ring-blue-500 focus:z-10
                     transition-colors duration-150"
              aria-pressed="true"
              aria-label="List view"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                  d="M4 6h16M4 10h16M4 14h16M4 18h16"/>
              </svg>
            </button>
            <button
              id="btn-view-calendar"
              type="button"
              class="px-3 py-2 text-sm font-medium rounded-r-md border border-l-0 border-gray-300 dark:border-gray-600
                     bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300
                     hover:bg-gray-50 dark:hover:bg-gray-700
                     focus:outline-none focus:ring-2 focus:ring-blue-500 focus:z-10
                     transition-colors duration-150"
              aria-pressed="false"
              aria-label="Calendar view"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                  d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/>
              </svg>
            </button>
          </div>

          ${can('create:pm-schedule') ? `
          <button
            id="btn-create-pm"
            type="button"
            class="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700
                   text-white text-sm font-medium rounded-md shadow-sm
                   focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
                   transition-colors duration-150"
            aria-label="Create new PM schedule"
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/>
            </svg>
            New Schedule
          </button>
          ` : ''}
        </div>
      </div>

      <!-- Filter bar (list view only) -->
      <div id="pm-filter-bar" class="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
        <input
          id="filter-name"
          type="search"
          placeholder="Search name…"
          value="${sanitize(activeFilters.name)}"
          class="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          aria-label="Filter by name"
        />
        <input
          id="filter-asset"
          type="search"
          placeholder="Asset ID…"
          value="${sanitize(activeFilters.asset_id)}"
          class="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          aria-label="Filter by asset ID"
        />
        <select
          id="filter-active"
          class="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          aria-label="Filter by active status"
        >
          <option value="">All schedules</option>
          <option value="1" ${activeFilters.is_active === '1' ? 'selected' : ''}>Active only</option>
          <option value="0" ${activeFilters.is_active === '0' ? 'selected' : ''}>Inactive only</option>
        </select>
      </div>

      <!-- List view -->
      <div id="pm-list-view">
        <div class="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
          <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700" role="grid" aria-label="PM Schedules">
            <thead class="bg-gray-50 dark:bg-gray-800">
              <tr>
                <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Name</th>
                <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider hidden sm:table-cell">Asset</th>
                <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider hidden md:table-cell">Frequency</th>
                <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider hidden lg:table-cell">Next Due</th>
                <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Status</th>
                <th scope="col" class="px-4 py-3 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody id="pm-tbody" class="bg-white dark:bg-gray-900 divide-y divide-gray-200 dark:divide-gray-700">
              <tr>
                <td colspan="6" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                  Loading PM schedules…
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Pagination -->
        <div id="pm-pagination" class="mt-4 flex items-center justify-between" aria-label="Pagination">
          <p id="pagination-info" class="text-sm text-gray-600 dark:text-gray-400"></p>
          <div class="flex gap-2">
            <button
              id="btn-prev-page"
              type="button"
              disabled
              class="px-3 py-1.5 text-sm font-medium rounded-md border border-gray-300 dark:border-gray-600
                     text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800
                     hover:bg-gray-50 dark:hover:bg-gray-700
                     disabled:opacity-40 disabled:cursor-not-allowed
                     focus:outline-none focus:ring-2 focus:ring-blue-500
                     transition-colors duration-150"
              aria-label="Previous page"
            >Previous</button>
            <button
              id="btn-next-page"
              type="button"
              disabled
              class="px-3 py-1.5 text-sm font-medium rounded-md border border-gray-300 dark:border-gray-600
                     text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800
                     hover:bg-gray-50 dark:hover:bg-gray-700
                     disabled:opacity-40 disabled:cursor-not-allowed
                     focus:outline-none focus:ring-2 focus:ring-blue-500
                     transition-colors duration-150"
              aria-label="Next page"
            >Next</button>
          </div>
        </div>
      </div>

      <!-- Calendar view (hidden by default) -->
      <div id="pm-calendar-view" class="hidden">
        <div id="pm-calendar-content">
          <p class="text-sm text-gray-500 dark:text-gray-400">Loading calendar…</p>
        </div>
      </div>
    </div>

    <!-- Slide-over backdrop -->
    <div
      id="pm-slideover-backdrop"
      class="hidden fixed inset-0 bg-black/40 z-30 transition-opacity duration-200"
      aria-hidden="true"
    ></div>

    <!-- Slide-over panel -->
    <aside
      id="pm-slideover"
      class="hidden fixed inset-y-0 right-0 w-full max-w-lg bg-white dark:bg-gray-900
             shadow-xl z-40 flex flex-col transform translate-x-full
             transition-transform duration-300 ease-in-out"
      role="dialog"
      aria-modal="true"
      aria-label="PM schedule details"
    >
      <!-- Slide-over header -->
      <div class="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700">
        <h2 id="pm-slideover-title" class="text-lg font-semibold text-gray-900 dark:text-white">PM Schedule</h2>
        <button
          id="btn-close-pm-slideover"
          type="button"
          class="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200
                 focus:outline-none focus:ring-2 focus:ring-blue-500"
          aria-label="Close panel"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
          </svg>
        </button>
      </div>

      <!-- Tab bar -->
      <div id="pm-slideover-tabs" class="flex border-b border-gray-200 dark:border-gray-700 px-6">
        <button
          type="button"
          data-tab="details"
          class="pm-tab-btn py-3 px-1 mr-6 text-sm font-medium border-b-2 border-blue-600 text-blue-600
                 dark:text-blue-400 dark:border-blue-400 focus:outline-none"
        >Details</button>
        <button
          type="button"
          data-tab="checklist"
          class="pm-tab-btn py-3 px-1 text-sm font-medium border-b-2 border-transparent
                 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200
                 focus:outline-none"
        >Checklist</button>
      </div>

      <!-- Slide-over body -->
      <div id="pm-slideover-body" class="flex-1 overflow-y-auto px-6 py-4">
        <p class="text-gray-500 dark:text-gray-400 text-sm">Loading…</p>
      </div>

      <!-- Slide-over footer -->
      <div id="pm-slideover-footer" class="px-6 py-4 border-t border-gray-200 dark:border-gray-700 flex gap-3 justify-end">
      </div>
    </aside>
  `;
}

// ---------------------------------------------------------------------------
// Filter bar wiring
// ---------------------------------------------------------------------------

function wireFilterBar() {
  const debouncedLoad = debounce(() => loadPage(1), 300);

  const nameInput   = document.getElementById('filter-name');
  const assetInput  = document.getElementById('filter-asset');
  const activeSelect = document.getElementById('filter-active');

  if (nameInput) {
    nameInput.addEventListener('input', (e) => {
      activeFilters.name = e.target.value;
      debouncedLoad();
    });
  }

  if (assetInput) {
    assetInput.addEventListener('input', (e) => {
      activeFilters.asset_id = e.target.value;
      debouncedLoad();
    });
  }

  if (activeSelect) {
    activeSelect.addEventListener('change', (e) => {
      activeFilters.is_active = e.target.value;
      loadPage(1);
    });
  }
}

function wireCreateButton() {
  const btn = document.getElementById('btn-create-pm');
  if (btn) {
    btn.addEventListener('click', () => openSlideOver(null));
  }

  const prevBtn = document.getElementById('btn-prev-page');
  const nextBtn = document.getElementById('btn-next-page');

  if (prevBtn) prevBtn.addEventListener('click', () => loadPage(currentPage - 1));
  if (nextBtn) nextBtn.addEventListener('click', () => loadPage(currentPage + 1));
}

function wireSlideOverClose() {
  const closeBtn = document.getElementById('btn-close-pm-slideover');
  const backdrop = document.getElementById('pm-slideover-backdrop');

  if (closeBtn) closeBtn.addEventListener('click', closeSlideOver);
  if (backdrop) backdrop.addEventListener('click', closeSlideOver);

  // Tab switching
  document.getElementById('pm-slideover-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    switchTab(btn.dataset.tab);
  });
}

function wireViewToggle() {
  const listBtn     = document.getElementById('btn-view-list');
  const calendarBtn = document.getElementById('btn-view-calendar');

  if (listBtn) {
    listBtn.addEventListener('click', () => switchViewMode('list'));
  }
  if (calendarBtn) {
    calendarBtn.addEventListener('click', () => switchViewMode('calendar'));
  }
}

function switchViewMode(mode) {
  viewMode = mode;

  const listView     = document.getElementById('pm-list-view');
  const calendarView = document.getElementById('pm-calendar-view');
  const filterBar    = document.getElementById('pm-filter-bar');
  const listBtn      = document.getElementById('btn-view-list');
  const calendarBtn  = document.getElementById('btn-view-calendar');

  const activeClasses   = ['bg-blue-600', 'text-white'];
  const inactiveClasses = ['bg-white', 'dark:bg-gray-800', 'text-gray-700', 'dark:text-gray-300'];

  if (mode === 'list') {
    listView?.classList.remove('hidden');
    calendarView?.classList.add('hidden');
    filterBar?.classList.remove('hidden');

    listBtn?.classList.add(...activeClasses);
    listBtn?.classList.remove(...inactiveClasses);
    listBtn?.setAttribute('aria-pressed', 'true');

    calendarBtn?.classList.remove(...activeClasses);
    calendarBtn?.classList.add(...inactiveClasses);
    calendarBtn?.setAttribute('aria-pressed', 'false');
  } else {
    listView?.classList.add('hidden');
    calendarView?.classList.remove('hidden');
    filterBar?.classList.add('hidden');

    calendarBtn?.classList.add(...activeClasses);
    calendarBtn?.classList.remove(...inactiveClasses);
    calendarBtn?.setAttribute('aria-pressed', 'true');

    listBtn?.classList.remove(...activeClasses);
    listBtn?.classList.add(...inactiveClasses);
    listBtn?.setAttribute('aria-pressed', 'false');

    loadCalendar();
  }
}

// ---------------------------------------------------------------------------
// Select data (assets + technicians for form dropdowns)
// ---------------------------------------------------------------------------

async function loadSelectData() {
  try {
    const [assetsRes, usersRes] = await Promise.all([
      api.get('/api/v1/assets', { per_page: 200, status: 'active' }),
      api.get('/api/v1/users', { per_page: 200 }),
    ]);
    cachedAssets      = assetsRes.data ?? [];
    cachedTechnicians = (usersRes.data ?? []).filter(
      (u) => u.role === 'technician' || u.role === 'supervisor' || u.role === 'administrator'
    );
  } catch {
    // Non-fatal — selectors will fall back to empty options
  }
}

// ---------------------------------------------------------------------------
// Data loading — list
// ---------------------------------------------------------------------------

async function loadPage(page) {
  currentPage = page;

  const tbody = document.getElementById('pm-tbody');
  if (!tbody) return;

  tbody.innerHTML = `
    <tr>
      <td colspan="6" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">Loading…</td>
    </tr>
  `;

  try {
    const params = { page, ...activeFilters };
    Object.keys(params).forEach((k) => { if (params[k] === '' || params[k] == null) delete params[k]; });

    const response  = await api.get('/api/v1/pm-schedules', params);
    const schedules = response.data ?? [];
    totalPages      = response.last_page ?? 1;
    const total     = response.total ?? schedules.length;
    const from      = response.from ?? 0;
    const to        = response.to ?? 0;

    renderTable(schedules);
    renderPagination(from, to, total);
  } catch (err) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="px-4 py-8 text-center text-red-600 dark:text-red-400">
          Failed to load PM schedules: ${sanitize(err.message)}
        </td>
      </tr>
    `;
  }
}

// ---------------------------------------------------------------------------
// Table rendering
// ---------------------------------------------------------------------------

function renderTable(schedules) {
  const tbody = document.getElementById('pm-tbody');
  if (!tbody) return;

  if (!schedules.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
          No PM schedules found.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = schedules.map((s) => `
    <tr class="hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors duration-100 cursor-pointer">
      <td class="px-4 py-3 text-sm text-gray-900 dark:text-white font-medium">
        ${sanitize(s.name)}
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">
        ${sanitize(s.asset?.name ?? String(s.asset_id))}
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden md:table-cell">
        ${sanitize(formatFrequency(s.frequency_type, s.frequency_days))}
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden lg:table-cell">
        ${sanitize(s.next_due_date ?? '—')}
      </td>
      <td class="px-4 py-3 text-sm">
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium
                     ${s.is_active
                       ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400'
                       : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400'}">
          ${s.is_active ? 'Active' : 'Inactive'}
        </span>
      </td>
      <td class="px-4 py-3 text-sm text-right">
        <div class="flex items-center justify-end gap-2">
          <button
            type="button"
            class="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="view"
            data-pm-id="${sanitize(String(s.id))}"
            aria-label="View ${sanitize(s.name)}"
          >View</button>
          ${can('edit:pm-schedule') ? `
          <button
            type="button"
            class="text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="edit"
            data-pm-id="${sanitize(String(s.id))}"
            aria-label="Edit ${sanitize(s.name)}"
          >Edit</button>
          ` : ''}
          ${can('edit:pm-schedule') && s.is_active ? `
          <button
            type="button"
            class="text-red-600 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="deactivate"
            data-pm-id="${sanitize(String(s.id))}"
            data-pm-name="${sanitize(s.name)}"
            aria-label="Deactivate ${sanitize(s.name)}"
          >Deactivate</button>
          ` : ''}
        </div>
      </td>
    </tr>
  `).join('');

  // Wire row actions
  tbody.querySelectorAll('[data-action="view"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openSlideOver(parseInt(btn.dataset.pmId, 10), 'details');
    });
  });

  tbody.querySelectorAll('[data-action="edit"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openSlideOver(parseInt(btn.dataset.pmId, 10), 'details', true);
    });
  });

  tbody.querySelectorAll('[data-action="deactivate"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      confirmDeactivate(parseInt(btn.dataset.pmId, 10), btn.dataset.pmName);
    });
  });
}

// ---------------------------------------------------------------------------
// Pagination rendering
// ---------------------------------------------------------------------------

function renderPagination(from, to, total) {
  const info    = document.getElementById('pagination-info');
  const prevBtn = document.getElementById('btn-prev-page');
  const nextBtn = document.getElementById('btn-next-page');

  if (info) {
    info.textContent = total > 0
      ? `Showing ${from}–${to} of ${total} schedules`
      : 'No PM schedules found';
  }

  if (prevBtn) prevBtn.disabled = currentPage <= 1;
  if (nextBtn) nextBtn.disabled = currentPage >= totalPages;
}

// ---------------------------------------------------------------------------
// Calendar view
// ---------------------------------------------------------------------------

async function loadCalendar() {
  const calendarContent = document.getElementById('pm-calendar-content');
  if (!calendarContent) return;

  calendarContent.innerHTML = '<p class="text-sm text-gray-500 dark:text-gray-400">Loading calendar…</p>';

  try {
    const response = await api.get('/api/v1/pm-schedules/calendar');
    const tasks    = response.data ?? response ?? [];
    renderCalendar(tasks);
  } catch (err) {
    calendarContent.innerHTML = `
      <p class="text-sm text-red-600 dark:text-red-400">
        Failed to load calendar: ${sanitize(err.message)}
      </p>
    `;
  }
}

/**
 * Render a 30-day calendar grid with PM tasks grouped by date.
 * @param {Array} tasks - Array of upcoming PM task objects from the API.
 */
function renderCalendar(tasks) {
  const calendarContent = document.getElementById('pm-calendar-content');
  if (!calendarContent) return;

  // Build a map of date string → tasks[]
  /** @type {Map<string, Array>} */
  const tasksByDate = new Map();
  tasks.forEach((task) => {
    const dateKey = task.next_due_date ?? task.due_date ?? '';
    if (!dateKey) return;
    if (!tasksByDate.has(dateKey)) tasksByDate.set(dateKey, []);
    tasksByDate.get(dateKey).push(task);
  });

  // Generate the next 30 days
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = [];
  for (let i = 0; i < 30; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    days.push(d);
  }

  // Group days into weeks (rows of 7)
  const weeks = [];
  for (let i = 0; i < days.length; i += 7) {
    weeks.push(days.slice(i, i + 7));
  }

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const totalTasks = tasks.length;
  const daysWithTasks = tasksByDate.size;

  calendarContent.innerHTML = `
    <div class="mb-4 flex items-center justify-between">
      <p class="text-sm text-gray-600 dark:text-gray-400">
        Next 30 days &mdash;
        <span class="font-medium text-gray-900 dark:text-white">${totalTasks}</span>
        upcoming task${totalTasks !== 1 ? 's' : ''} across
        <span class="font-medium text-gray-900 dark:text-white">${daysWithTasks}</span>
        day${daysWithTasks !== 1 ? 's' : ''}
      </p>
    </div>

    <!-- Day-of-week header -->
    <div class="grid grid-cols-7 gap-px mb-px">
      ${dayNames.map((d) => `
        <div class="py-2 text-center text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
          ${d}
        </div>
      `).join('')}
    </div>

    <!-- Calendar grid -->
    <div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
      ${weeks.map((week) => `
        <div class="grid grid-cols-7 divide-x divide-gray-200 dark:divide-gray-700
                    ${weeks.indexOf(week) > 0 ? 'border-t border-gray-200 dark:border-gray-700' : ''}">
          ${week.map((day) => {
            const dateKey  = formatDateKey(day);
            const dayTasks = tasksByDate.get(dateKey) ?? [];
            const isToday  = dateKey === formatDateKey(today);
            const isPast   = day < today;

            return `
              <div class="min-h-[80px] p-1.5 ${isPast ? 'bg-gray-50 dark:bg-gray-800/50' : 'bg-white dark:bg-gray-900'}
                          ${isToday ? 'ring-2 ring-inset ring-blue-500' : ''}">
                <p class="text-xs font-medium mb-1 ${isToday
                  ? 'text-blue-600 dark:text-blue-400'
                  : isPast
                    ? 'text-gray-400 dark:text-gray-600'
                    : 'text-gray-700 dark:text-gray-300'}">
                  ${day.getDate()}
                </p>
                ${dayTasks.slice(0, 3).map((task) => `
                  <button
                    type="button"
                    class="w-full text-left mb-0.5 px-1 py-0.5 rounded text-xs truncate
                           bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300
                           hover:bg-blue-200 dark:hover:bg-blue-900/60
                           focus:outline-none focus:ring-1 focus:ring-blue-500"
                    data-action="view-calendar-task"
                    data-pm-id="${sanitize(String(task.id))}"
                    title="${sanitize(task.name)}"
                    aria-label="View PM schedule: ${sanitize(task.name)}"
                  >${sanitize(task.name)}</button>
                `).join('')}
                ${dayTasks.length > 3 ? `
                  <p class="text-xs text-gray-500 dark:text-gray-400 px-1">
                    +${dayTasks.length - 3} more
                  </p>
                ` : ''}
              </div>
            `;
          }).join('')}
        </div>
      `).join('')}
    </div>

    <!-- Legend -->
    <div class="mt-4 flex items-center gap-4 text-xs text-gray-500 dark:text-gray-400">
      <span class="flex items-center gap-1.5">
        <span class="inline-block w-3 h-3 rounded bg-blue-100 dark:bg-blue-900/40"></span>
        PM task due
      </span>
      <span class="flex items-center gap-1.5">
        <span class="inline-block w-3 h-3 rounded ring-2 ring-blue-500"></span>
        Today
      </span>
    </div>
  `;

  // Wire calendar task buttons
  calendarContent.querySelectorAll('[data-action="view-calendar-task"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openSlideOver(parseInt(btn.dataset.pmId, 10), 'details');
    });
  });
}

/**
 * Format a Date object as YYYY-MM-DD for use as a map key.
 * @param {Date} date
 * @returns {string}
 */
function formatDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// ---------------------------------------------------------------------------
// Slide-over open / close
// ---------------------------------------------------------------------------

/**
 * Open the slide-over panel.
 *
 * @param {number|null} scheduleId  null = create mode
 * @param {'details'|'checklist'} [tab]
 * @param {boolean} [editMode]
 */
async function openSlideOver(scheduleId, tab = 'details', editMode = false) {
  slideOverScheduleId = scheduleId;
  activeTab           = tab;

  const panel    = document.getElementById('pm-slideover');
  const backdrop = document.getElementById('pm-slideover-backdrop');
  const title    = document.getElementById('pm-slideover-title');
  const tabs     = document.getElementById('pm-slideover-tabs');

  if (!panel) return;

  panel.classList.remove('hidden');
  backdrop.classList.remove('hidden');
  requestAnimationFrame(() => {
    panel.classList.remove('translate-x-full');
    panel.classList.add('translate-x-0');
  });

  if (scheduleId === null) {
    // Create mode
    title.textContent = 'New PM Schedule';
    if (tabs) tabs.classList.add('hidden');
    editingChecklist = [];
    renderScheduleForm(null, true);
    renderSlideOverFooter(null, true);
  } else {
    title.textContent = 'PM Schedule';
    if (tabs) tabs.classList.remove('hidden');
    updateTabHighlight(tab);

    if (editMode) {
      await loadAndRenderEdit(scheduleId);
    } else {
      await loadAndRenderTab(scheduleId, tab);
    }
  }
}

function closeSlideOver() {
  const panel    = document.getElementById('pm-slideover');
  const backdrop = document.getElementById('pm-slideover-backdrop');

  if (!panel) return;

  panel.classList.add('translate-x-full');
  panel.classList.remove('translate-x-0');

  setTimeout(() => {
    panel.classList.add('hidden');
    backdrop.classList.add('hidden');
  }, 300);

  slideOverScheduleId = null;
  editingChecklist    = [];
}

// ---------------------------------------------------------------------------
// Tab switching
// ---------------------------------------------------------------------------

function switchTab(tab) {
  activeTab = tab;
  updateTabHighlight(tab);

  if (slideOverScheduleId !== null) {
    loadAndRenderTab(slideOverScheduleId, tab);
  }
}

function updateTabHighlight(tab) {
  document.querySelectorAll('.pm-tab-btn').forEach((btn) => {
    const isActive = btn.dataset.tab === tab;
    btn.classList.toggle('border-blue-600',      isActive);
    btn.classList.toggle('text-blue-600',        isActive);
    btn.classList.toggle('dark:text-blue-400',   isActive);
    btn.classList.toggle('dark:border-blue-400', isActive);
    btn.classList.toggle('border-transparent',   !isActive);
    btn.classList.toggle('text-gray-500',        !isActive);
    btn.classList.toggle('dark:text-gray-400',   !isActive);
  });
}

async function loadAndRenderTab(scheduleId, tab) {
  const body   = document.getElementById('pm-slideover-body');
  const footer = document.getElementById('pm-slideover-footer');
  if (!body) return;

  body.innerHTML = '<p class="text-sm text-gray-500 dark:text-gray-400">Loading…</p>';
  if (footer) footer.innerHTML = '';

  try {
    const res      = await api.get(`/api/v1/pm-schedules/${scheduleId}`);
    const schedule = res.data ?? res;

    if (tab === 'details') {
      renderDetailsView(schedule);
      renderSlideOverFooter(schedule, false);
    } else if (tab === 'checklist') {
      renderChecklistView(schedule.checklist_items ?? []);
      if (footer) footer.innerHTML = '';
    }
  } catch (err) {
    body.innerHTML = `<p class="text-sm text-red-600 dark:text-red-400">Failed to load: ${sanitize(err.message)}</p>`;
  }
}

async function loadAndRenderEdit(scheduleId) {
  const body = document.getElementById('pm-slideover-body');
  if (!body) return;

  body.innerHTML = '<p class="text-sm text-gray-500 dark:text-gray-400">Loading…</p>';

  try {
    const res      = await api.get(`/api/v1/pm-schedules/${scheduleId}`);
    const schedule = res.data ?? res;
    editingChecklist = (schedule.checklist_items ?? []).map((item) => ({ ...item }));
    renderScheduleForm(schedule, false);
    renderSlideOverFooter(schedule, false, true);
  } catch (err) {
    body.innerHTML = `<p class="text-sm text-red-600 dark:text-red-400">Failed to load: ${sanitize(err.message)}</p>`;
  }
}

// ---------------------------------------------------------------------------
// Details view (read-only)
// ---------------------------------------------------------------------------

function renderDetailsView(schedule) {
  const body = document.getElementById('pm-slideover-body');
  if (!body) return;

  body.innerHTML = `
    <dl class="space-y-4">
      ${detailRow('Name',             sanitize(schedule.name))}
      ${detailRow('Asset',            sanitize(schedule.asset?.name ?? String(schedule.asset_id)))}
      ${detailRow('Frequency',        sanitize(formatFrequency(schedule.frequency_type, schedule.frequency_days)))}
      ${detailRow('Task Description', `<p class="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap">${sanitize(schedule.task_description)}</p>`)}
      ${detailRow('Assigned To',      sanitize(schedule.assigned_to?.name ?? String(schedule.assigned_to)))}
      ${detailRow('Next Due Date',    sanitize(schedule.next_due_date ?? '—'))}
      ${schedule.last_generated_at
        ? detailRow('Last Generated', sanitize(formatDate(schedule.last_generated_at)))
        : ''}
      ${detailRow('Status',
        `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium
                      ${schedule.is_active
                        ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400'
                        : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400'}">
          ${schedule.is_active ? 'Active' : 'Inactive'}
        </span>`
      )}
      ${schedule.checklist_items?.length
        ? detailRow('Checklist Items', sanitize(String(schedule.checklist_items.length)) + ' item(s)')
        : ''}
    </dl>
  `;
}

function detailRow(label, valueHtml) {
  return `
    <div>
      <dt class="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">${label}</dt>
      <dd class="text-sm text-gray-900 dark:text-white">${valueHtml}</dd>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Checklist view (read-only)
// ---------------------------------------------------------------------------

function renderChecklistView(items) {
  const body = document.getElementById('pm-slideover-body');
  if (!body) return;

  if (!items.length) {
    body.innerHTML = '<p class="text-sm text-gray-500 dark:text-gray-400">No checklist items defined for this schedule.</p>';
    return;
  }

  body.innerHTML = `
    <ol class="space-y-2" role="list">
      ${items
        .slice()
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map((item, idx) => `
          <li class="flex items-start gap-3 p-3 rounded-lg border border-gray-200 dark:border-gray-700
                     bg-gray-50 dark:bg-gray-800">
            <span class="shrink-0 w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-900/40
                         text-blue-700 dark:text-blue-300 text-xs font-semibold
                         flex items-center justify-center" aria-hidden="true">
              ${idx + 1}
            </span>
            <p class="text-sm text-gray-900 dark:text-white">${sanitize(item.description)}</p>
          </li>
        `).join('')}
    </ol>
  `;
}

// ---------------------------------------------------------------------------
// Schedule form (create / edit) with frequency selector + checklist editor
// ---------------------------------------------------------------------------

function renderScheduleForm(schedule, isCreate) {
  const body = document.getElementById('pm-slideover-body');
  if (!body) return;

  const freqType = schedule?.frequency_type ?? 'weekly';
  const isCustom = freqType === 'custom';

  // Build asset options
  const assetOptions = cachedAssets.map((a) => `
    <option value="${sanitize(String(a.id))}"
      ${schedule?.asset_id === a.id ? 'selected' : ''}>
      ${sanitize(a.name)} (${sanitize(a.asset_code)})
    </option>
  `).join('');

  // Build technician options
  const techOptions = cachedTechnicians.map((u) => `
    <option value="${sanitize(String(u.id))}"
      ${schedule?.assigned_to === u.id || schedule?.assigned_to?.id === u.id ? 'selected' : ''}>
      ${sanitize(u.name)}
    </option>
  `).join('');

  body.innerHTML = `
    <form id="pm-form" novalidate class="space-y-4">

      <!-- Name -->
      <div>
        <label for="pm-name" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Schedule Name <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="text" id="pm-name" name="name" required aria-required="true"
          aria-describedby="pm-name-error"
          value="${sanitize(schedule?.name ?? '')}"
          maxlength="255"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="e.g. Monthly HVAC Filter Replacement"
        />
        <p id="pm-name-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Asset -->
      <div>
        <label for="pm-asset" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Asset <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <select
          id="pm-asset" name="asset_id" required aria-required="true"
          aria-describedby="pm-asset-error"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        >
          <option value="" disabled ${!schedule ? 'selected' : ''}>Select asset…</option>
          ${assetOptions}
        </select>
        <p id="pm-asset-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Frequency type -->
      <div>
        <label for="pm-frequency-type" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Frequency <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <select
          id="pm-frequency-type" name="frequency_type" required aria-required="true"
          aria-describedby="pm-frequency-type-error"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        >
          <option value="daily"     ${freqType === 'daily'     ? 'selected' : ''}>Daily</option>
          <option value="weekly"    ${freqType === 'weekly'    ? 'selected' : ''}>Weekly</option>
          <option value="monthly"   ${freqType === 'monthly'   ? 'selected' : ''}>Monthly</option>
          <option value="quarterly" ${freqType === 'quarterly' ? 'selected' : ''}>Quarterly</option>
          <option value="annually"  ${freqType === 'annually'  ? 'selected' : ''}>Annually</option>
          <option value="custom"    ${freqType === 'custom'    ? 'selected' : ''}>Custom interval</option>
        </select>
        <p id="pm-frequency-type-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Custom frequency days (shown only when frequency_type = custom) -->
      <div id="pm-custom-days-wrapper" class="${isCustom ? '' : 'hidden'}">
        <label for="pm-frequency-days" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Interval (days) <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="number" id="pm-frequency-days" name="frequency_days"
          min="1" max="3650"
          aria-describedby="pm-frequency-days-error"
          value="${sanitize(String(schedule?.frequency_days ?? ''))}"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="e.g. 45"
        />
        <p id="pm-frequency-days-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Task description -->
      <div>
        <label for="pm-task-description" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Task Description <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <textarea
          id="pm-task-description" name="task_description" required aria-required="true"
          rows="3"
          maxlength="5000"
          aria-describedby="pm-task-description-error"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 resize-y"
          placeholder="Describe the maintenance tasks to be performed…"
        >${sanitize(schedule?.task_description ?? '')}</textarea>
        <p id="pm-task-description-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Assigned to -->
      <div>
        <label for="pm-assigned-to" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Assigned To <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <select
          id="pm-assigned-to" name="assigned_to" required aria-required="true"
          aria-describedby="pm-assigned-to-error"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        >
          <option value="" disabled ${!schedule ? 'selected' : ''}>Select technician…</option>
          ${techOptions}
        </select>
        <p id="pm-assigned-to-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Next due date -->
      <div>
        <label for="pm-next-due-date" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Next Due Date <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="date" id="pm-next-due-date" name="next_due_date" required aria-required="true"
          aria-describedby="pm-next-due-date-error"
          value="${sanitize(schedule?.next_due_date ?? '')}"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        />
        <p id="pm-next-due-date-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Checklist editor -->
      <div>
        <div class="flex items-center justify-between mb-2">
          <label class="block text-sm font-medium text-gray-700 dark:text-gray-300">
            Checklist Items
          </label>
          <button
            type="button"
            id="btn-add-checklist-item"
            class="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800
                   dark:text-blue-400 dark:hover:text-blue-300 focus:outline-none focus:underline"
            aria-label="Add checklist item"
          >
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/>
            </svg>
            Add item
          </button>
        </div>
        <ul id="checklist-editor-list" class="space-y-2" role="list" aria-label="Checklist items">
          <!-- Items rendered by renderChecklistEditor() -->
        </ul>
        <p id="checklist-empty-hint" class="text-xs text-gray-400 dark:text-gray-500 mt-1
           ${editingChecklist.length ? 'hidden' : ''}">
          No checklist items yet. Click "Add item" to add tasks.
        </p>
      </div>

    </form>
  `;

  // Wire frequency type toggle
  const freqSelect = document.getElementById('pm-frequency-type');
  if (freqSelect) {
    freqSelect.addEventListener('change', (e) => {
      const wrapper = document.getElementById('pm-custom-days-wrapper');
      if (wrapper) {
        wrapper.classList.toggle('hidden', e.target.value !== 'custom');
      }
      // Clear custom days error when switching away
      if (e.target.value !== 'custom') {
        const daysInput = document.getElementById('pm-frequency-days');
        const daysError = document.getElementById('pm-frequency-days-error');
        if (daysInput) daysInput.removeAttribute('aria-invalid');
        if (daysError) { daysError.textContent = ''; daysError.classList.add('hidden'); }
      }
    });
  }

  // Wire add checklist item button
  document.getElementById('btn-add-checklist-item')?.addEventListener('click', () => {
    editingChecklist.push({ description: '', sort_order: editingChecklist.length });
    renderChecklistEditor();
  });

  // Render initial checklist
  renderChecklistEditor();
}

// ---------------------------------------------------------------------------
// Checklist editor (within the form)
// ---------------------------------------------------------------------------

function renderChecklistEditor() {
  const list      = document.getElementById('checklist-editor-list');
  const emptyHint = document.getElementById('checklist-empty-hint');
  if (!list) return;

  if (emptyHint) {
    emptyHint.classList.toggle('hidden', editingChecklist.length > 0);
  }

  if (!editingChecklist.length) {
    list.innerHTML = '';
    return;
  }

  list.innerHTML = editingChecklist.map((item, idx) => `
    <li class="flex items-center gap-2" data-checklist-index="${idx}">
      <!-- Drag handle (visual only) -->
      <span class="shrink-0 text-gray-300 dark:text-gray-600 cursor-grab" aria-hidden="true">
        <svg class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
          <path d="M8 6a2 2 0 110-4 2 2 0 010 4zm0 8a2 2 0 110-4 2 2 0 010 4zm0 8a2 2 0 110-4 2 2 0 010 4zm8-16a2 2 0 110-4 2 2 0 010 4zm0 8a2 2 0 110-4 2 2 0 010 4zm0 8a2 2 0 110-4 2 2 0 010 4z"/>
        </svg>
      </span>
      <!-- Item number -->
      <span class="shrink-0 w-5 text-xs text-gray-400 dark:text-gray-500 text-right">${idx + 1}.</span>
      <!-- Description input -->
      <input
        type="text"
        class="checklist-item-input flex-1 px-2 py-1.5 border border-gray-300 dark:border-gray-600
               rounded-md text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white
               focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        value="${sanitize(item.description)}"
        placeholder="Describe this task step…"
        maxlength="500"
        aria-label="Checklist item ${idx + 1}"
        data-checklist-index="${idx}"
      />
      <!-- Move up -->
      <button
        type="button"
        class="shrink-0 p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200
               focus:outline-none focus:ring-1 focus:ring-blue-500 rounded
               ${idx === 0 ? 'opacity-30 cursor-not-allowed' : ''}"
        data-action="move-up"
        data-checklist-index="${idx}"
        aria-label="Move item ${idx + 1} up"
        ${idx === 0 ? 'disabled' : ''}
      >
        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7"/>
        </svg>
      </button>
      <!-- Move down -->
      <button
        type="button"
        class="shrink-0 p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200
               focus:outline-none focus:ring-1 focus:ring-blue-500 rounded
               ${idx === editingChecklist.length - 1 ? 'opacity-30 cursor-not-allowed' : ''}"
        data-action="move-down"
        data-checklist-index="${idx}"
        aria-label="Move item ${idx + 1} down"
        ${idx === editingChecklist.length - 1 ? 'disabled' : ''}
      >
        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/>
        </svg>
      </button>
      <!-- Remove -->
      <button
        type="button"
        class="shrink-0 p-1 text-red-400 hover:text-red-600 dark:hover:text-red-300
               focus:outline-none focus:ring-1 focus:ring-red-500 rounded"
        data-action="remove-item"
        data-checklist-index="${idx}"
        aria-label="Remove checklist item ${idx + 1}"
      >
        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
        </svg>
      </button>
    </li>
  `).join('');

  // Wire input changes — sync to editingChecklist array
  list.querySelectorAll('.checklist-item-input').forEach((input) => {
    input.addEventListener('input', (e) => {
      const idx = parseInt(e.target.dataset.checklistIndex, 10);
      if (editingChecklist[idx] !== undefined) {
        editingChecklist[idx].description = e.target.value;
      }
    });
  });

  // Wire move-up buttons
  list.querySelectorAll('[data-action="move-up"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.checklistIndex, 10);
      if (idx > 0) {
        // Sync current input values before reordering
        syncChecklistInputs();
        [editingChecklist[idx - 1], editingChecklist[idx]] =
          [editingChecklist[idx], editingChecklist[idx - 1]];
        updateSortOrders();
        renderChecklistEditor();
      }
    });
  });

  // Wire move-down buttons
  list.querySelectorAll('[data-action="move-down"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.checklistIndex, 10);
      if (idx < editingChecklist.length - 1) {
        syncChecklistInputs();
        [editingChecklist[idx], editingChecklist[idx + 1]] =
          [editingChecklist[idx + 1], editingChecklist[idx]];
        updateSortOrders();
        renderChecklistEditor();
      }
    });
  });

  // Wire remove buttons
  list.querySelectorAll('[data-action="remove-item"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.checklistIndex, 10);
      syncChecklistInputs();
      editingChecklist.splice(idx, 1);
      updateSortOrders();
      renderChecklistEditor();
    });
  });
}

/**
 * Sync the current DOM input values back into editingChecklist
 * before any reorder/remove operation.
 */
function syncChecklistInputs() {
  const list = document.getElementById('checklist-editor-list');
  if (!list) return;
  list.querySelectorAll('.checklist-item-input').forEach((input) => {
    const idx = parseInt(input.dataset.checklistIndex, 10);
    if (editingChecklist[idx] !== undefined) {
      editingChecklist[idx].description = input.value;
    }
  });
}

/**
 * Reassign sort_order values to match current array positions.
 */
function updateSortOrders() {
  editingChecklist.forEach((item, idx) => {
    item.sort_order = idx;
  });
}

// ---------------------------------------------------------------------------
// Slide-over footer buttons
// ---------------------------------------------------------------------------

function renderSlideOverFooter(schedule, isCreate, isEdit = false) {
  const footer = document.getElementById('pm-slideover-footer');
  if (!footer) return;

  if (isCreate || isEdit) {
    footer.innerHTML = `
      <button
        type="button"
        id="btn-cancel-pm-form"
        class="px-4 py-2 text-sm font-medium rounded-md border border-gray-300 dark:border-gray-600
               text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800
               hover:bg-gray-50 dark:hover:bg-gray-700
               focus:outline-none focus:ring-2 focus:ring-blue-500
               transition-colors duration-150"
      >Cancel</button>
      <button
        type="button"
        id="btn-save-pm"
        class="px-4 py-2 text-sm font-medium rounded-md bg-blue-600 hover:bg-blue-700
               text-white shadow-sm
               focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
               transition-colors duration-150"
      >${isCreate ? 'Create Schedule' : 'Save Changes'}</button>
    `;

    document.getElementById('btn-cancel-pm-form')?.addEventListener('click', () => {
      if (isCreate) {
        closeSlideOver();
      } else {
        // Return to view mode
        loadAndRenderTab(schedule.id, 'details');
        renderSlideOverFooter(schedule, false, false);
        document.getElementById('pm-slideover-tabs')?.classList.remove('hidden');
      }
    });

    document.getElementById('btn-save-pm')?.addEventListener('click', () => {
      handleFormSubmit(schedule?.id ?? null, isCreate);
    });
  } else {
    // View mode footer
    const editBtn = can('edit:pm-schedule') ? `
      <button
        type="button"
        id="btn-edit-pm"
        class="px-4 py-2 text-sm font-medium rounded-md bg-indigo-600 hover:bg-indigo-700
               text-white shadow-sm
               focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2
               transition-colors duration-150"
      >Edit</button>
    ` : '';

    const deactivateBtn = (can('edit:pm-schedule') && schedule && schedule.is_active) ? `
      <button
        type="button"
        id="btn-deactivate-pm"
        class="px-4 py-2 text-sm font-medium rounded-md bg-red-600 hover:bg-red-700
               text-white shadow-sm
               focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2
               transition-colors duration-150"
      >Deactivate</button>
    ` : '';

    footer.innerHTML = editBtn + deactivateBtn;

    document.getElementById('btn-edit-pm')?.addEventListener('click', () => {
      loadAndRenderEdit(schedule.id);
      document.getElementById('pm-slideover-tabs')?.classList.add('hidden');
    });

    document.getElementById('btn-deactivate-pm')?.addEventListener('click', () => {
      confirmDeactivate(schedule.id, schedule.name);
    });
  }
}

// ---------------------------------------------------------------------------
// Form submission
// ---------------------------------------------------------------------------

async function handleFormSubmit(scheduleId, isCreate) {
  // Sync checklist inputs before validation
  syncChecklistInputs();

  if (!validateScheduleForm()) return;

  const freqType = document.getElementById('pm-frequency-type')?.value;

  const payload = {
    name:             document.getElementById('pm-name')?.value.trim(),
    asset_id:         parseInt(document.getElementById('pm-asset')?.value, 10),
    frequency_type:   freqType,
    frequency_days:   freqType === 'custom'
                        ? parseInt(document.getElementById('pm-frequency-days')?.value, 10)
                        : null,
    task_description: document.getElementById('pm-task-description')?.value.trim(),
    assigned_to:      parseInt(document.getElementById('pm-assigned-to')?.value, 10),
    next_due_date:    document.getElementById('pm-next-due-date')?.value,
    checklist_items:  editingChecklist
                        .filter((item) => item.description.trim())
                        .map((item, idx) => ({
                          description: item.description.trim(),
                          sort_order:  idx,
                        })),
  };

  const saveBtn = document.getElementById('btn-save-pm');
  if (saveBtn) {
    saveBtn.disabled    = true;
    saveBtn.textContent = 'Saving…';
  }

  try {
    if (isCreate) {
      await api.post('/api/v1/pm-schedules', payload);
      showToast('PM schedule created successfully.', 'success');
      closeSlideOver();
    } else {
      await api.put(`/api/v1/pm-schedules/${scheduleId}`, payload);
      showToast('PM schedule updated successfully.', 'success');
      // Return to view mode
      const res      = await api.get(`/api/v1/pm-schedules/${scheduleId}`);
      const schedule = res.data ?? res;
      renderDetailsView(schedule);
      renderSlideOverFooter(schedule, false, false);
      document.getElementById('pm-slideover-tabs')?.classList.remove('hidden');
      updateTabHighlight('details');
    }

    loadPage(currentPage);
  } catch (err) {
    showToast(`Failed to save schedule: ${err.message}`, 'error');
  } finally {
    if (saveBtn) {
      saveBtn.disabled    = false;
      saveBtn.textContent = isCreate ? 'Create Schedule' : 'Save Changes';
    }
  }
}

// ---------------------------------------------------------------------------
// Form validation
// ---------------------------------------------------------------------------

function validateScheduleForm() {
  let valid = true;

  function setError(fieldId, errorId, message) {
    const field   = document.getElementById(fieldId);
    const errorEl = document.getElementById(errorId);
    if (!field || !errorEl) return;

    if (message) {
      errorEl.textContent = message;
      errorEl.classList.remove('hidden');
      field.setAttribute('aria-invalid', 'true');
      valid = false;
    } else {
      errorEl.textContent = '';
      errorEl.classList.add('hidden');
      field.removeAttribute('aria-invalid');
    }
  }

  const name        = document.getElementById('pm-name')?.value.trim()             ?? '';
  const assetId     = document.getElementById('pm-asset')?.value                   ?? '';
  const freqType    = document.getElementById('pm-frequency-type')?.value          ?? '';
  const freqDays    = document.getElementById('pm-frequency-days')?.value          ?? '';
  const taskDesc    = document.getElementById('pm-task-description')?.value.trim() ?? '';
  const assignedTo  = document.getElementById('pm-assigned-to')?.value             ?? '';
  const nextDueDate = document.getElementById('pm-next-due-date')?.value           ?? '';

  setError('pm-name',             'pm-name-error',             name        ? null : 'Schedule name is required.');
  setError('pm-asset',            'pm-asset-error',            assetId     ? null : 'Asset is required.');
  setError('pm-frequency-type',   'pm-frequency-type-error',   freqType    ? null : 'Frequency is required.');
  setError('pm-task-description', 'pm-task-description-error', taskDesc    ? null : 'Task description is required.');
  setError('pm-assigned-to',      'pm-assigned-to-error',      assignedTo  ? null : 'Assigned technician is required.');
  setError('pm-next-due-date',    'pm-next-due-date-error',    nextDueDate ? null : 'Next due date is required.');

  if (freqType === 'custom') {
    const days = parseInt(freqDays, 10);
    if (!freqDays || isNaN(days) || days < 1) {
      setError('pm-frequency-days', 'pm-frequency-days-error', 'Enter a valid interval of at least 1 day.');
    } else {
      setError('pm-frequency-days', 'pm-frequency-days-error', null);
    }
  }

  // Focus the first invalid field
  if (!valid) {
    const firstInvalid = document.querySelector('[aria-invalid="true"]');
    firstInvalid?.focus();
  }

  return valid;
}

// ---------------------------------------------------------------------------
// Deactivate confirmation
// ---------------------------------------------------------------------------

function confirmDeactivate(scheduleId, scheduleName) {
  if (!window.confirm(`Deactivate PM schedule "${scheduleName}"? No new work orders will be generated.`)) {
    return;
  }
  deactivateSchedule(scheduleId, scheduleName);
}

async function deactivateSchedule(scheduleId, scheduleName) {
  try {
    await api.patch(`/api/v1/pm-schedules/${scheduleId}/deactivate`);
    showToast(`"${scheduleName}" has been deactivated.`, 'success');
    closeSlideOver();
    loadPage(currentPage);
  } catch (err) {
    showToast(`Failed to deactivate: ${err.message}`, 'error');
  }
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

/**
 * Format a frequency type + optional days into a human-readable string.
 * @param {string} type
 * @param {number|null} days
 * @returns {string}
 */
function formatFrequency(type, days) {
  const labels = {
    daily:     'Daily',
    weekly:    'Weekly',
    monthly:   'Monthly',
    quarterly: 'Quarterly',
    annually:  'Annually',
  };
  if (type === 'custom') {
    return days ? `Every ${days} day${days !== 1 ? 's' : ''}` : 'Custom';
  }
  return labels[type] ?? type;
}

/**
 * Format an ISO date string or timestamp into a localised date string.
 * @param {string} dateStr
 * @returns {string}
 */
function formatDate(dateStr) {
  if (!dateStr) return '—';
  try {
    return new Date(dateStr).toLocaleDateString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric',
    });
  } catch {
    return dateStr;
  }
}
