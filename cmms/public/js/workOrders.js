/**
 * workOrders.js — Work Order Management module
 *
 * Renders a paginated work order list with a multi-filter bar, and a
 * detail slide-over with tabs: Details, Parts Used, Files, History.
 * Includes status transition buttons (role-gated) and a completion form
 * requiring actual_labor_hours and completion_note.
 *
 * Imports:
 *   api, can  — from app.js
 *   showToast, sanitize, debounce — from ui.js
 */

import { api, can } from './app.js';
import { showToast, sanitize, debounce, createInfiniteScroll } from './ui.js';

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
let activeFilters = {
  status: '',
  priority: '',
  type: '',
  assigned_to: '',
  asset_id: '',
  date_from: '',
  date_to: '',
  is_overdue: '',
};

/** @type {number|null} ID of the work order currently shown in the slide-over. */
let slideOverWorkOrderId = null;

/** @type {'details'|'parts'|'files'|'history'} Active tab in the slide-over. */
let activeTab = 'details';

/** @type {{ destroy: Function }|null} Active IntersectionObserver scroller instance. */
let infiniteScroller = null;

// ---------------------------------------------------------------------------
// Status transition map (mirrors server-side logic for UX gating)
// ---------------------------------------------------------------------------

const ALLOWED_TRANSITIONS = {
  open:          ['in_progress', 'pending_parts'],
  in_progress:   ['pending_parts', 'completed'],
  pending_parts: ['in_progress', 'completed'],
  completed:     ['closed'],
  closed:        [],
};

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Render the work order management page into the given container.
 *
 * @param {HTMLElement} container
 * @param {Record<string, string>} [params] - Optional pre-set filter params from the router
 *   (e.g. { status: 'open' } when navigating from a KPI card).
 */
export default function render(container, params = {}) {
  rootContainer = container;

  // Destroy any active infinite scroller from a previous render to prevent
  // stale IntersectionObserver callbacks from firing after navigation.
  if (infiniteScroller) {
    infiniteScroller.destroy();
    infiniteScroller = null;
  }

  // Reset filters to defaults on each render so stale state from a previous
  // visit doesn't bleed through, then apply any pre-set params from the router.
  activeFilters = {
    status: '',
    priority: '',
    type: '',
    assigned_to: '',
    asset_id: '',
    date_from: '',
    date_to: '',
    is_overdue: '',
  };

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
        <h1 class="text-2xl font-bold text-gray-900 dark:text-white">Work Orders</h1>
        ${can('create:work-order') ? `
        <button
          id="btn-create-wo"
          type="button"
          class="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700
                 text-white text-sm font-medium rounded-md shadow-sm
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
                 transition-colors duration-150"
          aria-label="Create new work order"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/>
          </svg>
          New Work Order
        </button>
        ` : ''}
      </div>

      <!-- Filter bar -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3 mb-6">
        <select
          id="filter-status"
          class="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          aria-label="Filter by status"
        >
          <option value="">All statuses</option>
          <option value="open"          ${activeFilters.status === 'open'          ? 'selected' : ''}>Open</option>
          <option value="in_progress"   ${activeFilters.status === 'in_progress'   ? 'selected' : ''}>In Progress</option>
          <option value="pending_parts" ${activeFilters.status === 'pending_parts' ? 'selected' : ''}>Pending Parts</option>
          <option value="completed"     ${activeFilters.status === 'completed'     ? 'selected' : ''}>Completed</option>
          <option value="closed"        ${activeFilters.status === 'closed'        ? 'selected' : ''}>Closed</option>
        </select>

        <select
          id="filter-priority"
          class="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          aria-label="Filter by priority"
        >
          <option value="">All priorities</option>
          <option value="low"      ${activeFilters.priority === 'low'      ? 'selected' : ''}>Low</option>
          <option value="medium"   ${activeFilters.priority === 'medium'   ? 'selected' : ''}>Medium</option>
          <option value="high"     ${activeFilters.priority === 'high'     ? 'selected' : ''}>High</option>
          <option value="critical" ${activeFilters.priority === 'critical' ? 'selected' : ''}>Critical</option>
        </select>

        <select
          id="filter-type"
          class="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          aria-label="Filter by type"
        >
          <option value="">All types</option>
          <option value="corrective"  ${activeFilters.type === 'corrective'  ? 'selected' : ''}>Corrective</option>
          <option value="preventive"  ${activeFilters.type === 'preventive'  ? 'selected' : ''}>Preventive</option>
          <option value="inspection"  ${activeFilters.type === 'inspection'  ? 'selected' : ''}>Inspection</option>
        </select>

        <input
          id="filter-assigned-to"
          type="search"
          placeholder="Assigned to…"
          value="${sanitize(activeFilters.assigned_to)}"
          class="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          aria-label="Filter by assigned user ID"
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

        <input
          id="filter-date-from"
          type="date"
          value="${sanitize(activeFilters.date_from)}"
          class="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          aria-label="Filter from date"
        />

        <input
          id="filter-date-to"
          type="date"
          value="${sanitize(activeFilters.date_to)}"
          class="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          aria-label="Filter to date"
        />
      </div>

      <!-- Work order table -->
      <div class="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
        <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700" role="grid" aria-label="Work Orders">
          <thead class="bg-gray-50 dark:bg-gray-800">
            <tr>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Title</th>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider hidden sm:table-cell">Asset</th>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Priority</th>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider hidden md:table-cell">Type</th>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Status</th>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider hidden lg:table-cell">Due Date</th>
              <th scope="col" class="px-4 py-3 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Actions</th>
            </tr>
          </thead>
          <tbody id="wo-tbody" class="bg-white dark:bg-gray-900 divide-y divide-gray-200 dark:divide-gray-700">
            <tr>
              <td colspan="7" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                Loading work orders…
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Scroll sentinel: Intersection Observer triggers next-page load -->
      <div id="wo-scroll-sentinel" class="h-1" aria-hidden="true"></div>

      <!-- Pagination (shown as fallback / page info) -->
      <div id="wo-pagination" class="mt-4 flex items-center justify-between" aria-label="Pagination">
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

    <!-- Slide-over backdrop -->
    <div
      id="wo-slideover-backdrop"
      class="hidden fixed inset-0 bg-black/40 z-30 transition-opacity duration-200"
      aria-hidden="true"
    ></div>

    <!-- Slide-over panel -->
    <aside
      id="wo-slideover"
      class="hidden fixed inset-y-0 right-0 w-full max-w-lg bg-white dark:bg-gray-900
             shadow-xl z-40 flex flex-col transform translate-x-full
             transition-transform duration-300 ease-in-out"
      role="dialog"
      aria-modal="true"
      aria-label="Work order details"
    >
      <!-- Slide-over header -->
      <div class="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700">
        <h2 id="wo-slideover-title" class="text-lg font-semibold text-gray-900 dark:text-white">Work Order</h2>
        <button
          id="btn-close-wo-slideover"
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
      <div id="wo-slideover-tabs" class="flex border-b border-gray-200 dark:border-gray-700 px-6 overflow-x-auto">
        <button type="button" data-tab="details"
          class="wo-tab-btn py-3 px-1 mr-6 text-sm font-medium border-b-2 border-blue-600 text-blue-600
                 dark:text-blue-400 dark:border-blue-400 focus:outline-none whitespace-nowrap"
        >Details</button>
        <button type="button" data-tab="parts"
          class="wo-tab-btn py-3 px-1 mr-6 text-sm font-medium border-b-2 border-transparent
                 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200
                 focus:outline-none whitespace-nowrap"
        >Parts Used</button>
        <button type="button" data-tab="files"
          class="wo-tab-btn py-3 px-1 mr-6 text-sm font-medium border-b-2 border-transparent
                 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200
                 focus:outline-none whitespace-nowrap"
        >Files</button>
        <button type="button" data-tab="history"
          class="wo-tab-btn py-3 px-1 text-sm font-medium border-b-2 border-transparent
                 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200
                 focus:outline-none whitespace-nowrap"
        >History</button>
      </div>

      <!-- Slide-over body -->
      <div id="wo-slideover-body" class="flex-1 overflow-y-auto px-6 py-4">
        <p class="text-gray-500 dark:text-gray-400 text-sm">Loading…</p>
      </div>

      <!-- Slide-over footer -->
      <div id="wo-slideover-footer" class="px-6 py-4 border-t border-gray-200 dark:border-gray-700 flex flex-wrap gap-3 justify-end">
      </div>
    </aside>
  `;
}

// ---------------------------------------------------------------------------
// Filter bar wiring
// ---------------------------------------------------------------------------

function wireFilterBar() {
  const debouncedLoad = debounce(() => loadPage(1), 300);

  const assignedInput = document.getElementById('filter-assigned-to');
  const assetInput    = document.getElementById('filter-asset');
  const dateFromInput = document.getElementById('filter-date-from');
  const dateToInput   = document.getElementById('filter-date-to');
  const statusSelect  = document.getElementById('filter-status');
  const prioritySelect = document.getElementById('filter-priority');
  const typeSelect    = document.getElementById('filter-type');

  if (assignedInput) {
    assignedInput.addEventListener('input', (e) => {
      activeFilters.assigned_to = e.target.value;
      debouncedLoad();
    });
  }

  if (assetInput) {
    assetInput.addEventListener('input', (e) => {
      activeFilters.asset_id = e.target.value;
      debouncedLoad();
    });
  }

  if (dateFromInput) {
    dateFromInput.addEventListener('input', (e) => {
      activeFilters.date_from = e.target.value;
      debouncedLoad();
    });
  }

  if (dateToInput) {
    dateToInput.addEventListener('input', (e) => {
      activeFilters.date_to = e.target.value;
      debouncedLoad();
    });
  }

  if (statusSelect) {
    statusSelect.addEventListener('change', (e) => {
      activeFilters.status = e.target.value;
      loadPage(1);
    });
  }

  if (prioritySelect) {
    prioritySelect.addEventListener('change', (e) => {
      activeFilters.priority = e.target.value;
      loadPage(1);
    });
  }

  if (typeSelect) {
    typeSelect.addEventListener('change', (e) => {
      activeFilters.type = e.target.value;
      loadPage(1);
    });
  }
}

function wireCreateButton() {
  const btn = document.getElementById('btn-create-wo');
  if (btn) {
    btn.addEventListener('click', () => openSlideOver(null));
  }

  const prevBtn = document.getElementById('btn-prev-page');
  const nextBtn = document.getElementById('btn-next-page');

  if (prevBtn) prevBtn.addEventListener('click', () => loadPage(currentPage - 1));
  if (nextBtn) nextBtn.addEventListener('click', () => loadPage(currentPage + 1));
}

function wireSlideOverClose() {
  const closeBtn  = document.getElementById('btn-close-wo-slideover');
  const backdrop  = document.getElementById('wo-slideover-backdrop');

  if (closeBtn)  closeBtn.addEventListener('click', closeSlideOver);
  if (backdrop)  backdrop.addEventListener('click', closeSlideOver);

  // Tab switching
  document.getElementById('wo-slideover-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    switchTab(btn.dataset.tab);
  });
}

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------

/**
 * Load a page of work orders.
 *
 * @param {number}  page        - 1-indexed page number to fetch.
 * @param {boolean} [append]    - When true, append rows to the existing table
 *                                instead of replacing them (used by infinite scroll).
 */
async function loadPage(page, append = false) {
  currentPage = page;

  const tbody = document.getElementById('wo-tbody');
  if (!tbody) return;

  if (!append) {
    // Full reload: destroy any existing scroller and show a loading row.
    if (infiniteScroller) {
      infiniteScroller.destroy();
      infiniteScroller = null;
    }

    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">Loading…</td>
      </tr>
    `;
  }

  try {
    const params = { page, ...activeFilters };
    // Remove empty filter values
    Object.keys(params).forEach((k) => { if (!params[k]) delete params[k]; });

    const response   = await api.get('/api/v1/work-orders', params);
    const workOrders = response.data ?? [];
    totalPages       = response.last_page ?? 1;
    const total      = response.total ?? workOrders.length;
    const from       = response.from ?? 0;
    const to         = response.to ?? 0;

    if (append) {
      appendRows(workOrders);
    } else {
      renderTable(workOrders);
    }

    renderPagination(from, to, total);

    // Set up (or re-set up) the Intersection Observer after the first page load.
    if (!append) {
      if (infiniteScroller) infiniteScroller.destroy();
      infiniteScroller = createInfiniteScroll({
        sentinelId: 'wo-scroll-sentinel',
        hasMore: () => currentPage < totalPages,
        onLoadMore: () => loadPage(currentPage + 1, true),
      });
    }
  } catch (err) {
    if (!append) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" class="px-4 py-8 text-center text-red-600 dark:text-red-400">
            Failed to load work orders: ${sanitize(err.message)}
          </td>
        </tr>
      `;
    }
  }
}

// ---------------------------------------------------------------------------
// Table rendering
// ---------------------------------------------------------------------------

function renderTable(workOrders) {
  const tbody = document.getElementById('wo-tbody');
  if (!tbody) return;

  if (!workOrders.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
          No work orders found.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = workOrders.map((wo) => `
    <tr class="hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors duration-100 cursor-pointer"
        data-action="view" data-wo-id="${sanitize(String(wo.id))}">
      <td class="px-4 py-3 text-sm text-gray-900 dark:text-white font-medium">
        ${sanitize(wo.title)}
        ${wo.is_overdue ? '<span class="ml-1 inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400">Overdue</span>' : ''}
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">
        ${sanitize(wo.asset?.name ?? String(wo.asset_id))}
      </td>
      <td class="px-4 py-3 text-sm">
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${priorityBadgeClass(wo.priority)}">
          ${sanitize(formatPriority(wo.priority))}
        </span>
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden md:table-cell">
        ${sanitize(formatType(wo.type))}
      </td>
      <td class="px-4 py-3 text-sm">
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${statusBadgeClass(wo.status)}">
          ${sanitize(formatStatus(wo.status))}
        </span>
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden lg:table-cell">
        ${sanitize(wo.due_date ?? '')}
      </td>
      <td class="px-4 py-3 text-sm text-right">
        <div class="flex items-center justify-end gap-2">
          <button
            type="button"
            class="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="view"
            data-wo-id="${sanitize(String(wo.id))}"
            aria-label="View ${sanitize(wo.title)}"
          >View</button>
          ${can('edit:work-order') ? `
          <button
            type="button"
            class="text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="edit"
            data-wo-id="${sanitize(String(wo.id))}"
            aria-label="Edit ${sanitize(wo.title)}"
          >Edit</button>
          ` : ''}
        </div>
      </td>
    </tr>
  `).join('');

  // Wire row actions
  tbody.querySelectorAll('[data-action="view"]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = parseInt(el.dataset.woId, 10);
      openSlideOver(id, 'details');
    });
  });

  tbody.querySelectorAll('[data-action="edit"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = parseInt(btn.dataset.woId, 10);
      openSlideOver(id, 'details', true);
    });
  });
}

/**
 * Append additional work order rows to the existing table body.
 * Used by the Intersection Observer infinite scroll to add the next page
 * without clearing the rows already visible.
 *
 * @param {Array} workOrders
 */
function appendRows(workOrders) {
  const tbody = document.getElementById('wo-tbody');
  if (!tbody || !workOrders.length) return;

  const fragment = document.createDocumentFragment();

  workOrders.forEach((wo) => {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors duration-100 cursor-pointer';
    tr.dataset.action = 'view';
    tr.dataset.woId   = String(wo.id);

    tr.innerHTML = `
      <td class="px-4 py-3 text-sm text-gray-900 dark:text-white font-medium">
        ${sanitize(wo.title)}
        ${wo.is_overdue ? '<span class="ml-1 inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400">Overdue</span>' : ''}
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">
        ${sanitize(wo.asset?.name ?? String(wo.asset_id))}
      </td>
      <td class="px-4 py-3 text-sm">
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${priorityBadgeClass(wo.priority)}">
          ${sanitize(formatPriority(wo.priority))}
        </span>
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden md:table-cell">
        ${sanitize(formatType(wo.type))}
      </td>
      <td class="px-4 py-3 text-sm">
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${statusBadgeClass(wo.status)}">
          ${sanitize(formatStatus(wo.status))}
        </span>
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden lg:table-cell">
        ${sanitize(wo.due_date ?? '')}
      </td>
      <td class="px-4 py-3 text-sm text-right">
        <div class="flex items-center justify-end gap-2">
          <button
            type="button"
            class="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="view"
            data-wo-id="${sanitize(String(wo.id))}"
            aria-label="View ${sanitize(wo.title)}"
          >View</button>
          ${can('edit:work-order') ? `
          <button
            type="button"
            class="text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="edit"
            data-wo-id="${sanitize(String(wo.id))}"
            aria-label="Edit ${sanitize(wo.title)}"
          >Edit</button>
          ` : ''}
        </div>
      </td>
    `;

    // Wire row-level click (view)
    tr.addEventListener('click', (e) => {
      if (e.target.closest('[data-action="edit"]')) return;
      openSlideOver(wo.id, 'details');
    });

    // Wire edit button
    const editBtn = tr.querySelector('[data-action="edit"]');
    if (editBtn) {
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openSlideOver(wo.id, 'details', true);
      });
    }

    fragment.appendChild(tr);
  });

  tbody.appendChild(fragment);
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
      ? `Showing ${from}–${to} of ${total} work orders`
      : 'No work orders found';
  }

  if (prevBtn) prevBtn.disabled = currentPage <= 1;
  if (nextBtn) nextBtn.disabled = currentPage >= totalPages;
}

// ---------------------------------------------------------------------------
// Slide-over open / close
// ---------------------------------------------------------------------------

/**
 * Open the slide-over panel.
 *
 * @param {number|null} workOrderId  null = create mode
 * @param {'details'|'parts'|'files'|'history'} [tab]
 * @param {boolean} [editMode]
 */
async function openSlideOver(workOrderId, tab = 'details', editMode = false) {
  slideOverWorkOrderId = workOrderId;
  activeTab            = tab;

  const panel    = document.getElementById('wo-slideover');
  const backdrop = document.getElementById('wo-slideover-backdrop');
  const title    = document.getElementById('wo-slideover-title');
  const tabs     = document.getElementById('wo-slideover-tabs');

  if (!panel) return;

  // Show panel
  panel.classList.remove('hidden');
  backdrop.classList.remove('hidden');
  requestAnimationFrame(() => {
    panel.classList.remove('translate-x-full');
    panel.classList.add('translate-x-0');
  });

  if (workOrderId === null) {
    // Create mode
    title.textContent = 'New Work Order';
    if (tabs) tabs.classList.add('hidden');
    renderCreateForm();
  } else {
    title.textContent = 'Work Order';
    if (tabs) tabs.classList.remove('hidden');
    updateTabHighlight(tab);

    if (editMode) {
      await loadAndRenderEdit(workOrderId);
    } else {
      await loadAndRenderTab(workOrderId, tab);
    }
  }
}

function closeSlideOver() {
  const panel    = document.getElementById('wo-slideover');
  const backdrop = document.getElementById('wo-slideover-backdrop');

  if (!panel) return;

  panel.classList.add('translate-x-full');
  panel.classList.remove('translate-x-0');

  setTimeout(() => {
    panel.classList.add('hidden');
    backdrop.classList.add('hidden');
  }, 300);

  slideOverWorkOrderId = null;
}

// ---------------------------------------------------------------------------
// Tab switching
// ---------------------------------------------------------------------------

function switchTab(tab) {
  activeTab = tab;
  updateTabHighlight(tab);

  if (slideOverWorkOrderId !== null) {
    loadAndRenderTab(slideOverWorkOrderId, tab);
  }
}

function updateTabHighlight(tab) {
  document.querySelectorAll('.wo-tab-btn').forEach((btn) => {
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

async function loadAndRenderTab(workOrderId, tab) {
  const body   = document.getElementById('wo-slideover-body');
  const footer = document.getElementById('wo-slideover-footer');
  if (!body) return;

  body.innerHTML = '<p class="text-sm text-gray-500 dark:text-gray-400">Loading…</p>';
  if (footer) footer.innerHTML = '';

  try {
    if (tab === 'details') {
      const res = await api.get(`/api/v1/work-orders/${workOrderId}`);
      const wo  = res.data ?? res;
      renderDetailsView(wo);
      renderSlideOverFooter(wo);
    } else if (tab === 'parts') {
      const res = await api.get(`/api/v1/work-orders/${workOrderId}`);
      const wo  = res.data ?? res;
      renderPartsTab(wo.inventory_transactions ?? []);
      renderPartsFooter(workOrderId, wo.status);
    } else if (tab === 'files') {
      const res = await api.get(`/api/v1/work-orders/${workOrderId}`);
      const wo  = res.data ?? res;
      renderFilesTab(wo.files ?? []);
      renderFilesFooter(workOrderId);
    } else if (tab === 'history') {
      const res     = await api.get(`/api/v1/work-orders/${workOrderId}/history`);
      const history = res.data ?? [];
      renderHistoryTab(history);
    }
  } catch (err) {
    body.innerHTML = `<p class="text-sm text-red-600 dark:text-red-400">Failed to load: ${sanitize(err.message)}</p>`;
  }
}

async function loadAndRenderEdit(workOrderId) {
  const body = document.getElementById('wo-slideover-body');
  if (!body) return;

  body.innerHTML = '<p class="text-sm text-gray-500 dark:text-gray-400">Loading…</p>';

  try {
    const res = await api.get(`/api/v1/work-orders/${workOrderId}`);
    const wo  = res.data ?? res;
    renderEditForm(wo);
  } catch (err) {
    body.innerHTML = `<p class="text-sm text-red-600 dark:text-red-400">Failed to load: ${sanitize(err.message)}</p>`;
  }
}

// ---------------------------------------------------------------------------
// Details view (read-only)
// ---------------------------------------------------------------------------

function renderDetailsView(wo) {
  const body = document.getElementById('wo-slideover-body');
  if (!body) return;

  body.innerHTML = `
    <dl class="space-y-4">
      ${detailRow('Title',       sanitize(wo.title))}
      ${detailRow('Asset',       sanitize(wo.asset?.name ?? String(wo.asset_id)))}
      ${detailRow('Priority',    `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${priorityBadgeClass(wo.priority)}">${sanitize(formatPriority(wo.priority))}</span>`)}
      ${detailRow('Type',        sanitize(formatType(wo.type)))}
      ${detailRow('Status',      `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${statusBadgeClass(wo.status)}">${sanitize(formatStatus(wo.status))}</span>`)}
      ${detailRow('Assigned To', sanitize(wo.assigned_to?.name ?? String(wo.assigned_to)))}
      ${detailRow('Due Date',    sanitize(wo.due_date ?? '—'))}
      ${wo.is_overdue ? detailRow('Overdue', '<span class="text-red-600 dark:text-red-400 font-medium">Yes</span>') : ''}
      ${wo.actual_labor_hours != null ? detailRow('Labor Hours', sanitize(String(wo.actual_labor_hours))) : ''}
      ${wo.completion_note ? detailRow('Completion Note', `<p class="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap">${sanitize(wo.completion_note)}</p>`) : ''}
      ${wo.completed_at ? detailRow('Completed At', sanitize(wo.completed_at)) : ''}
      ${wo.closed_at ? detailRow('Closed At', sanitize(wo.closed_at)) : ''}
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
// Slide-over footer — status transition buttons
// ---------------------------------------------------------------------------

function renderSlideOverFooter(wo) {
  const footer = document.getElementById('wo-slideover-footer');
  if (!footer) return;

  const allowed = ALLOWED_TRANSITIONS[wo.status] ?? [];

  if (!can('update:work-order-status') || allowed.length === 0) {
    footer.innerHTML = '';
    return;
  }

  footer.innerHTML = allowed.map((nextStatus) => `
    <button
      type="button"
      data-transition-to="${sanitize(nextStatus)}"
      class="px-4 py-2 text-sm font-medium rounded-md border
             ${transitionButtonClass(nextStatus)}
             focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500
             transition-colors duration-150"
    >
      ${sanitize(formatTransitionLabel(nextStatus))}
    </button>
  `).join('');

  footer.querySelectorAll('[data-transition-to]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextStatus = btn.dataset.transitionTo;
      if (nextStatus === 'completed') {
        renderCompletionForm(wo);
      } else {
        confirmStatusTransition(wo, nextStatus);
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Completion form (required for 'completed' transition)
// ---------------------------------------------------------------------------

function renderCompletionForm(wo) {
  const body   = document.getElementById('wo-slideover-body');
  const footer = document.getElementById('wo-slideover-footer');
  if (!body) return;

  body.innerHTML = `
    <form id="completion-form" novalidate class="space-y-4">
      <p class="text-sm text-gray-600 dark:text-gray-400">
        To mark this work order as <strong>Completed</strong>, please provide the following:
      </p>

      <!-- Actual labor hours -->
      <div>
        <label for="labor-hours" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Actual Labor Hours <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="number" id="labor-hours" name="actual_labor_hours"
          required aria-required="true" min="0" max="9999.99" step="0.01"
          aria-describedby="labor-hours-error"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="e.g. 2.5"
        />
        <p id="labor-hours-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Completion note -->
      <div>
        <label for="completion-note" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Completion Note <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <textarea
          id="completion-note" name="completion_note"
          required aria-required="true" rows="4" maxlength="5000"
          aria-describedby="completion-note-error"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="Describe the work performed…"
        ></textarea>
        <p id="completion-note-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Optional note -->
      <div>
        <label for="status-note" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Additional Note <span class="text-gray-400 text-xs">(optional)</span>
        </label>
        <textarea
          id="status-note" name="note"
          rows="2" maxlength="5000"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="Any additional notes…"
        ></textarea>
      </div>
    </form>
  `;

  if (footer) {
    footer.innerHTML = `
      <button
        type="button"
        id="btn-cancel-completion"
        class="px-4 py-2 text-sm font-medium rounded-md border border-gray-300 dark:border-gray-600
               text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800
               hover:bg-gray-50 dark:hover:bg-gray-700
               focus:outline-none focus:ring-2 focus:ring-blue-500
               transition-colors duration-150"
      >Cancel</button>
      <button
        type="button"
        id="btn-submit-completion"
        class="px-4 py-2 text-sm font-medium rounded-md
               bg-green-600 hover:bg-green-700 text-white
               focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-offset-2
               transition-colors duration-150"
      >Mark Completed</button>
    `;

    document.getElementById('btn-cancel-completion')?.addEventListener('click', () => {
      loadAndRenderTab(wo.id, 'details');
    });

    document.getElementById('btn-submit-completion')?.addEventListener('click', () => {
      submitCompletion(wo.id);
    });
  }
}

async function submitCompletion(workOrderId) {
  const laborHoursInput  = document.getElementById('labor-hours');
  const completionNote   = document.getElementById('completion-note');
  const statusNote       = document.getElementById('status-note');
  const submitBtn        = document.getElementById('btn-submit-completion');

  // Clear previous errors
  ['labor-hours-error', 'completion-note-error'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) { el.textContent = ''; el.classList.add('hidden'); }
  });

  let valid = true;

  if (!laborHoursInput?.value || parseFloat(laborHoursInput.value) < 0) {
    const err = document.getElementById('labor-hours-error');
    if (err) { err.textContent = 'Actual labor hours are required.'; err.classList.remove('hidden'); }
    valid = false;
  }

  if (!completionNote?.value?.trim()) {
    const err = document.getElementById('completion-note-error');
    if (err) { err.textContent = 'Completion note is required.'; err.classList.remove('hidden'); }
    valid = false;
  }

  if (!valid) return;

  if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Saving…'; }

  try {
    await api.patch(`/api/v1/work-orders/${workOrderId}/status`, {
      status:              'completed',
      actual_labor_hours:  parseFloat(laborHoursInput.value),
      completion_note:     completionNote.value.trim(),
      note:                statusNote?.value?.trim() || null,
    });

    showToast('Work order marked as completed.', 'success');
    closeSlideOver();
    loadPage(currentPage);
  } catch (err) {
    showToast(`Failed to update status: ${err.message}`, 'error');
    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Mark Completed'; }
  }
}

async function confirmStatusTransition(wo, nextStatus) {
  const label = formatStatus(nextStatus);
  // Use native confirm as a fallback (showModal is a stub until task 15.4)
  if (!window.confirm(`Transition work order to "${label}"?`)) return;

  try {
    await api.patch(`/api/v1/work-orders/${wo.id}/status`, { status: nextStatus });
    showToast(`Status updated to "${label}".`, 'success');
    closeSlideOver();
    loadPage(currentPage);
  } catch (err) {
    showToast(`Failed to update status: ${err.message}`, 'error');
  }
}

// ---------------------------------------------------------------------------
// Parts Used tab
// ---------------------------------------------------------------------------

function renderPartsTab(transactions) {
  const body = document.getElementById('wo-slideover-body');
  if (!body) return;

  if (!transactions.length) {
    body.innerHTML = '<p class="text-sm text-gray-500 dark:text-gray-400">No parts recorded for this work order.</p>';
    return;
  }

  body.innerHTML = `
    <div class="overflow-x-auto">
      <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700 text-sm">
        <thead class="bg-gray-50 dark:bg-gray-800">
          <tr>
            <th class="px-3 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Part</th>
            <th class="px-3 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Qty</th>
            <th class="px-3 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase hidden sm:table-cell">By</th>
            <th class="px-3 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase hidden sm:table-cell">Date</th>
          </tr>
        </thead>
        <tbody class="bg-white dark:bg-gray-900 divide-y divide-gray-200 dark:divide-gray-700">
          ${transactions.map((t) => `
            <tr>
              <td class="px-3 py-2 text-gray-900 dark:text-white">${sanitize(t.part?.name ?? String(t.part_id))}</td>
              <td class="px-3 py-2 text-gray-600 dark:text-gray-300">${sanitize(String(Math.abs(t.quantity)))}</td>
              <td class="px-3 py-2 text-gray-600 dark:text-gray-300 hidden sm:table-cell">${sanitize(t.performed_by?.name ?? String(t.performed_by))}</td>
              <td class="px-3 py-2 text-gray-600 dark:text-gray-300 hidden sm:table-cell">${sanitize(t.created_at ?? '')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderPartsFooter(workOrderId, status) {
  const footer = document.getElementById('wo-slideover-footer');
  if (!footer) return;

  // Only allow recording parts if WO is not closed/completed
  const canRecord = can('update:work-order-status') && !['closed'].includes(status);

  if (!canRecord) {
    footer.innerHTML = '';
    return;
  }

  footer.innerHTML = `
    <button
      type="button"
      id="btn-record-part"
      class="px-4 py-2 text-sm font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white
             focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
             transition-colors duration-150"
    >Record Part Usage</button>
  `;

  document.getElementById('btn-record-part')?.addEventListener('click', () => {
    renderRecordPartForm(workOrderId);
  });
}

function renderRecordPartForm(workOrderId) {
  const body   = document.getElementById('wo-slideover-body');
  const footer = document.getElementById('wo-slideover-footer');
  if (!body) return;

  body.innerHTML = `
    <form id="part-usage-form" novalidate class="space-y-4">
      <div>
        <label for="part-id" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Part ID <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="number" id="part-id" name="part_id" required aria-required="true" min="1"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="Enter part ID"
        />
        <p id="part-id-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>
      <div>
        <label for="part-quantity" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Quantity <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="number" id="part-quantity" name="quantity" required aria-required="true" min="1"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="e.g. 2"
        />
        <p id="part-quantity-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>
    </form>
  `;

  if (footer) {
    footer.innerHTML = `
      <button type="button" id="btn-cancel-part"
        class="px-4 py-2 text-sm font-medium rounded-md border border-gray-300 dark:border-gray-600
               text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800
               hover:bg-gray-50 dark:hover:bg-gray-700
               focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors duration-150"
      >Cancel</button>
      <button type="button" id="btn-submit-part"
        class="px-4 py-2 text-sm font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white
               focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
               transition-colors duration-150"
      >Record Usage</button>
    `;

    document.getElementById('btn-cancel-part')?.addEventListener('click', () => {
      loadAndRenderTab(workOrderId, 'parts');
    });

    document.getElementById('btn-submit-part')?.addEventListener('click', async () => {
      const partIdInput  = document.getElementById('part-id');
      const qtyInput     = document.getElementById('part-quantity');
      const submitBtn    = document.getElementById('btn-submit-part');

      ['part-id-error', 'part-quantity-error'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) { el.textContent = ''; el.classList.add('hidden'); }
      });

      let valid = true;
      if (!partIdInput?.value || parseInt(partIdInput.value, 10) < 1) {
        const err = document.getElementById('part-id-error');
        if (err) { err.textContent = 'A valid part ID is required.'; err.classList.remove('hidden'); }
        valid = false;
      }
      if (!qtyInput?.value || parseInt(qtyInput.value, 10) < 1) {
        const err = document.getElementById('part-quantity-error');
        if (err) { err.textContent = 'Quantity must be at least 1.'; err.classList.remove('hidden'); }
        valid = false;
      }
      if (!valid) return;

      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Saving…'; }

      try {
        await api.post(`/api/v1/work-orders/${workOrderId}/parts`, {
          part_id:  parseInt(partIdInput.value, 10),
          quantity: parseInt(qtyInput.value, 10),
        });
        showToast('Part usage recorded.', 'success');
        loadAndRenderTab(workOrderId, 'parts');
      } catch (err) {
        showToast(`Failed to record part usage: ${err.message}`, 'error');
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Record Usage'; }
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Files tab
// ---------------------------------------------------------------------------

function renderFilesTab(files) {
  const body = document.getElementById('wo-slideover-body');
  if (!body) return;

  if (!files.length) {
    body.innerHTML = '<p class="text-sm text-gray-500 dark:text-gray-400">No files attached to this work order.</p>';
    return;
  }

  body.innerHTML = `
    <ul class="space-y-2">
      ${files.map((f) => {
        const isImage = f.mime_type && f.mime_type.startsWith('image/');
        const downloadUrl = `/api/v1/files/${sanitize(String(f.id))}/download`;

        // For image files: render a lazy-loaded thumbnail with srcset for HiDPI displays.
        // The download endpoint serves the original file; srcset uses the same URL at
        // 1x and 2x descriptors so the browser can choose the appropriate resolution.
        // A future image-resizing endpoint can replace these URLs with sized variants.
        const thumbnailHtml = isImage ? `
          <img
            src="${downloadUrl}"
            srcset="${downloadUrl} 1x, ${downloadUrl} 2x"
            alt="${sanitize(f.original_name)}"
            loading="lazy"
            width="48"
            height="48"
            class="w-12 h-12 rounded object-cover border border-gray-200 dark:border-gray-700 flex-shrink-0"
          />
        ` : `
          <svg class="w-5 h-5 text-gray-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
          </svg>
        `;

        return `
          <li class="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-gray-700
                     bg-gray-50 dark:bg-gray-800">
            <div class="flex items-center gap-3 min-w-0">
              ${thumbnailHtml}
              <span class="text-sm text-gray-900 dark:text-white truncate">${sanitize(f.original_name)}</span>
            </div>
            <a
              href="${downloadUrl}"
              class="ml-3 text-xs text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300
                     font-medium focus:outline-none focus:underline flex-shrink-0"
              aria-label="Download ${sanitize(f.original_name)}"
            >Download</a>
          </li>
        `;
      }).join('')}
    </ul>
  `;
}

function renderFilesFooter(workOrderId) {
  const footer = document.getElementById('wo-slideover-footer');
  if (!footer) return;

  footer.innerHTML = `
    <label
      for="file-upload-input"
      class="cursor-pointer px-4 py-2 text-sm font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white
             focus-within:ring-2 focus-within:ring-blue-500 focus-within:ring-offset-2
             transition-colors duration-150"
    >
      <span>Attach File</span>
      <input
        id="file-upload-input"
        type="file"
        accept=".jpg,.jpeg,.png,.gif,.pdf,.docx"
        class="sr-only"
        aria-label="Attach file to work order"
      />
    </label>
  `;

  document.getElementById('file-upload-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('file', file);

    try {
      await api.postForm(`/api/v1/work-orders/${workOrderId}/files`, formData);
      showToast('File attached successfully.', 'success');
      loadAndRenderTab(workOrderId, 'files');
    } catch (err) {
      showToast(`Failed to attach file: ${err.message}`, 'error');
    }
  });
}

// ---------------------------------------------------------------------------
// History tab
// ---------------------------------------------------------------------------

function renderHistoryTab(history) {
  const body = document.getElementById('wo-slideover-body');
  if (!body) return;

  if (!history.length) {
    body.innerHTML = '<p class="text-sm text-gray-500 dark:text-gray-400">No status history recorded.</p>';
    return;
  }

  body.innerHTML = `
    <ol class="relative border-l border-gray-200 dark:border-gray-700 ml-3 space-y-4">
      ${history.map((entry) => `
        <li class="ml-6">
          <span class="absolute -left-3 flex items-center justify-center w-6 h-6 rounded-full
                       bg-blue-100 dark:bg-blue-900 ring-4 ring-white dark:ring-gray-900">
            <svg class="w-3 h-3 text-blue-600 dark:text-blue-400" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
              <path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z" clip-rule="evenodd"/>
            </svg>
          </span>
          <div class="p-3 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
            <div class="flex items-center justify-between mb-1">
              <span class="text-xs font-semibold text-gray-500 dark:text-gray-400">
                ${entry.old_status ? `${sanitize(formatStatus(entry.old_status))} → ` : ''}${sanitize(formatStatus(entry.new_status))}
              </span>
              <time class="text-xs text-gray-400 dark:text-gray-500">${sanitize(entry.created_at ?? '')}</time>
            </div>
            <p class="text-xs text-gray-600 dark:text-gray-300">
              By ${sanitize(entry.changed_by?.name ?? String(entry.changed_by))}
            </p>
            ${entry.note ? `<p class="mt-1 text-xs text-gray-500 dark:text-gray-400 italic">${sanitize(entry.note)}</p>` : ''}
          </div>
        </li>
      `).join('')}
    </ol>
  `;
}

// ---------------------------------------------------------------------------
// Create / Edit forms
// ---------------------------------------------------------------------------

function renderCreateForm() {
  const body   = document.getElementById('wo-slideover-body');
  const footer = document.getElementById('wo-slideover-footer');
  if (!body) return;

  body.innerHTML = `
    <form id="wo-form" novalidate class="space-y-4">
      <!-- Title -->
      <div>
        <label for="wo-title" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Title <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input type="text" id="wo-title" name="title" required aria-required="true" maxlength="255"
          aria-describedby="wo-title-error"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="e.g. Replace air filter on Unit 3"
        />
        <p id="wo-title-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Asset ID -->
      <div>
        <label for="wo-asset-id" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Asset ID <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input type="number" id="wo-asset-id" name="asset_id" required aria-required="true" min="1"
          aria-describedby="wo-asset-id-error"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="Enter asset ID"
        />
        <p id="wo-asset-id-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Priority -->
      <div>
        <label for="wo-priority" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Priority <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <select id="wo-priority" name="priority" required aria-required="true"
          aria-describedby="wo-priority-error"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        >
          <option value="">Select priority…</option>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
          <option value="critical">Critical</option>
        </select>
        <p id="wo-priority-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Type -->
      <div>
        <label for="wo-type" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Type <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <select id="wo-type" name="type" required aria-required="true"
          aria-describedby="wo-type-error"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        >
          <option value="">Select type…</option>
          <option value="corrective">Corrective</option>
          <option value="preventive">Preventive</option>
          <option value="inspection">Inspection</option>
        </select>
        <p id="wo-type-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Assigned To -->
      <div>
        <label for="wo-assigned-to" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Assigned To (User ID) <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input type="number" id="wo-assigned-to" name="assigned_to" required aria-required="true" min="1"
          aria-describedby="wo-assigned-to-error"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="Enter user ID"
        />
        <p id="wo-assigned-to-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Due Date -->
      <div>
        <label for="wo-due-date" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Due Date <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input type="date" id="wo-due-date" name="due_date" required aria-required="true"
          aria-describedby="wo-due-date-error"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        />
        <p id="wo-due-date-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>
    </form>
  `;

  if (footer) {
    footer.innerHTML = `
      <button type="button" id="btn-cancel-wo-create"
        class="px-4 py-2 text-sm font-medium rounded-md border border-gray-300 dark:border-gray-600
               text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800
               hover:bg-gray-50 dark:hover:bg-gray-700
               focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors duration-150"
      >Cancel</button>
      <button type="button" id="btn-submit-wo-create"
        class="px-4 py-2 text-sm font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white
               focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
               transition-colors duration-150"
      >Create Work Order</button>
    `;

    document.getElementById('btn-cancel-wo-create')?.addEventListener('click', closeSlideOver);
    document.getElementById('btn-submit-wo-create')?.addEventListener('click', submitCreateForm);
  }
}

async function submitCreateForm() {
  const fields = ['wo-title', 'wo-asset-id', 'wo-priority', 'wo-type', 'wo-assigned-to', 'wo-due-date'];
  const errorIds = {
    'wo-title':       'wo-title-error',
    'wo-asset-id':    'wo-asset-id-error',
    'wo-priority':    'wo-priority-error',
    'wo-type':        'wo-type-error',
    'wo-assigned-to': 'wo-assigned-to-error',
    'wo-due-date':    'wo-due-date-error',
  };

  // Clear errors
  Object.values(errorIds).forEach((id) => {
    const el = document.getElementById(id);
    if (el) { el.textContent = ''; el.classList.add('hidden'); }
  });

  let valid = true;
  const data = {};

  fields.forEach((fieldId) => {
    const input = document.getElementById(fieldId);
    const value = input?.value?.trim();
    const name  = input?.name;

    if (!value) {
      const err = document.getElementById(errorIds[fieldId]);
      if (err) { err.textContent = 'This field is required.'; err.classList.remove('hidden'); }
      valid = false;
    } else {
      data[name] = ['asset_id', 'assigned_to'].includes(name) ? parseInt(value, 10) : value;
    }
  });

  if (!valid) return;

  const submitBtn = document.getElementById('btn-submit-wo-create');
  if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Creating…'; }

  try {
    await api.post('/api/v1/work-orders', data);
    showToast('Work order created successfully.', 'success');
    closeSlideOver();
    loadPage(1);
  } catch (err) {
    showToast(`Failed to create work order: ${err.message}`, 'error');
    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Create Work Order'; }
  }
}

function renderEditForm(wo) {
  const body   = document.getElementById('wo-slideover-body');
  const footer = document.getElementById('wo-slideover-footer');
  if (!body) return;

  body.innerHTML = `
    <form id="wo-edit-form" novalidate class="space-y-4">
      <div>
        <label for="wo-edit-title" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Title <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input type="text" id="wo-edit-title" name="title" required maxlength="255"
          value="${sanitize(wo.title)}"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        />
      </div>
      <div>
        <label for="wo-edit-priority" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Priority</label>
        <select id="wo-edit-priority" name="priority"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        >
          <option value="low"      ${wo.priority === 'low'      ? 'selected' : ''}>Low</option>
          <option value="medium"   ${wo.priority === 'medium'   ? 'selected' : ''}>Medium</option>
          <option value="high"     ${wo.priority === 'high'     ? 'selected' : ''}>High</option>
          <option value="critical" ${wo.priority === 'critical' ? 'selected' : ''}>Critical</option>
        </select>
      </div>
      <div>
        <label for="wo-edit-assigned-to" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Assigned To (User ID)
        </label>
        <input type="number" id="wo-edit-assigned-to" name="assigned_to" min="1"
          value="${sanitize(String(wo.assigned_to?.id ?? wo.assigned_to ?? ''))}"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        />
      </div>
      <div>
        <label for="wo-edit-due-date" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Due Date</label>
        <input type="date" id="wo-edit-due-date" name="due_date"
          value="${sanitize(wo.due_date ?? '')}"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        />
      </div>
    </form>
  `;

  if (footer) {
    footer.innerHTML = `
      <button type="button" id="btn-cancel-wo-edit"
        class="px-4 py-2 text-sm font-medium rounded-md border border-gray-300 dark:border-gray-600
               text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800
               hover:bg-gray-50 dark:hover:bg-gray-700
               focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors duration-150"
      >Cancel</button>
      <button type="button" id="btn-submit-wo-edit"
        class="px-4 py-2 text-sm font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white
               focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
               transition-colors duration-150"
      >Save Changes</button>
    `;

    document.getElementById('btn-cancel-wo-edit')?.addEventListener('click', () => {
      loadAndRenderTab(wo.id, 'details');
    });

    document.getElementById('btn-submit-wo-edit')?.addEventListener('click', async () => {
      const submitBtn = document.getElementById('btn-submit-wo-edit');
      const titleInput      = document.getElementById('wo-edit-title');
      const prioritySelect  = document.getElementById('wo-edit-priority');
      const assignedInput   = document.getElementById('wo-edit-assigned-to');
      const dueDateInput    = document.getElementById('wo-edit-due-date');

      const data = {};
      if (titleInput?.value?.trim())    data.title       = titleInput.value.trim();
      if (prioritySelect?.value)        data.priority    = prioritySelect.value;
      if (assignedInput?.value)         data.assigned_to = parseInt(assignedInput.value, 10);
      if (dueDateInput?.value)          data.due_date    = dueDateInput.value;

      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Saving…'; }

      try {
        await api.put(`/api/v1/work-orders/${wo.id}`, data);
        showToast('Work order updated.', 'success');
        loadAndRenderTab(wo.id, 'details');
        loadPage(currentPage);
      } catch (err) {
        showToast(`Failed to update: ${err.message}`, 'error');
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Save Changes'; }
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function formatStatus(status) {
  const map = {
    open:          'Open',
    in_progress:   'In Progress',
    pending_parts: 'Pending Parts',
    completed:     'Completed',
    closed:        'Closed',
  };
  return map[status] ?? status;
}

function formatPriority(priority) {
  const map = {
    low:      'Low',
    medium:   'Medium',
    high:     'High',
    critical: 'Critical',
  };
  return map[priority] ?? priority;
}

function formatType(type) {
  const map = {
    corrective:  'Corrective',
    preventive:  'Preventive',
    inspection:  'Inspection',
  };
  return map[type] ?? type;
}

function formatTransitionLabel(status) {
  const map = {
    in_progress:   'Start (In Progress)',
    pending_parts: 'Pending Parts',
    completed:     'Mark Completed',
    closed:        'Close',
  };
  return map[status] ?? formatStatus(status);
}

// ---------------------------------------------------------------------------
// Badge CSS helpers
// ---------------------------------------------------------------------------

function statusBadgeClass(status) {
  const map = {
    open:          'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400',
    in_progress:   'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-400',
    pending_parts: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-400',
    completed:     'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400',
    closed:        'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400',
  };
  return map[status] ?? 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400';
}

function priorityBadgeClass(priority) {
  const map = {
    low:      'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400',
    medium:   'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400',
    high:     'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-400',
    critical: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400',
  };
  return map[priority] ?? 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400';
}

function transitionButtonClass(status) {
  const map = {
    in_progress:   'bg-yellow-50 border-yellow-300 text-yellow-700 hover:bg-yellow-100 dark:bg-yellow-900/20 dark:border-yellow-700 dark:text-yellow-400',
    pending_parts: 'bg-orange-50 border-orange-300 text-orange-700 hover:bg-orange-100 dark:bg-orange-900/20 dark:border-orange-700 dark:text-orange-400',
    completed:     'bg-green-50 border-green-300 text-green-700 hover:bg-green-100 dark:bg-green-900/20 dark:border-green-700 dark:text-green-400',
    closed:        'bg-gray-50 border-gray-300 text-gray-700 hover:bg-gray-100 dark:bg-gray-800 dark:border-gray-600 dark:text-gray-300',
  };
  return map[status] ?? 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50 dark:bg-gray-800 dark:border-gray-600 dark:text-gray-300';
}
