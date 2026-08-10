/**
 * auditLog.js — Audit Log viewer (Administrator only)
 *
 * Renders a searchable, filterable, cursor-paginated audit log table.
 * Each row shows: event type, acting user, timestamp, affected record,
 * and a collapsible before/after JSON diff panel.
 *
 * Access is restricted to users with the 'view:audit-log' permission.
 */

import { api } from './api.js';
import { can } from './app.js';
import { sanitize, debounce } from './ui.js';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/** @type {string|null} Cursor token for the next page. */
let nextCursor = null;

/** @type {string|null} Cursor token for the previous page. */
let prevCursor = null;

/** @type {HTMLElement|null} */
let rootContainer = null;

/** @type {object} Current filter values. */
let currentFilters = {
  user_id:        '',
  event_type:     '',
  date_from:      '',
  date_to:        '',
  auditable_type: '',
  auditable_id:   '',
};

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Render the audit log page into the given container.
 *
 * @param {HTMLElement} container
 */
export default function render(container) {
  rootContainer = container;

  // Guard: only administrators may access this page.
  if (!can('view:audit-log')) {
    container.innerHTML = `
      <div class="p-8 text-center">
        <p class="text-red-600 dark:text-red-400 font-medium">
          Access denied. Administrator role required.
        </p>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="p-4 sm:p-6 lg:p-8">

      <!-- Page header -->
      <div class="mb-6">
        <h1 class="text-2xl font-bold text-gray-900 dark:text-white">Audit Log</h1>
        <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Append-only record of all significant system events.
        </p>
      </div>

      <!-- Filter form -->
      <form id="audit-filter-form" novalidate
            class="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">

        <!-- Event type -->
        <div>
          <label for="filter-event-type"
                 class="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
            Event Type
          </label>
          <input
            type="text"
            id="filter-event-type"
            placeholder="e.g. work_order.created"
            class="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-md
                   bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                   focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            aria-label="Filter by event type"
          />
        </div>

        <!-- User ID -->
        <div>
          <label for="filter-user-id"
                 class="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
            User ID
          </label>
          <input
            type="number"
            id="filter-user-id"
            min="1"
            placeholder="e.g. 42"
            class="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-md
                   bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                   focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            aria-label="Filter by user ID"
          />
        </div>

        <!-- Date from -->
        <div>
          <label for="filter-date-from"
                 class="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
            Date From
          </label>
          <input
            type="date"
            id="filter-date-from"
            class="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-md
                   bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                   focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            aria-label="Filter from date"
          />
        </div>

        <!-- Date to -->
        <div>
          <label for="filter-date-to"
                 class="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
            Date To
          </label>
          <input
            type="date"
            id="filter-date-to"
            class="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-md
                   bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                   focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            aria-label="Filter to date"
          />
        </div>

        <!-- Auditable type -->
        <div>
          <label for="filter-auditable-type"
                 class="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
            Record Type
          </label>
          <select
            id="filter-auditable-type"
            class="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-md
                   bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                   focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            aria-label="Filter by record type"
          >
            <option value="">All types</option>
            <option value="WorkOrder">Work Order</option>
            <option value="Asset">Asset</option>
            <option value="Part">Part</option>
            <option value="User">User</option>
          </select>
        </div>

        <!-- Auditable ID -->
        <div>
          <label for="filter-auditable-id"
                 class="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
            Record ID
          </label>
          <input
            type="number"
            id="filter-auditable-id"
            min="1"
            placeholder="e.g. 7"
            class="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-md
                   bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                   focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            aria-label="Filter by record ID"
          />
        </div>

        <!-- Action buttons -->
        <div class="flex items-end gap-2 sm:col-span-2 lg:col-span-1 xl:col-span-2">
          <button
            type="submit"
            class="px-4 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white
                   rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500
                   transition-colors duration-150"
          >
            Search
          </button>
          <button
            type="button"
            id="btn-clear-filters"
            class="px-4 py-2 text-sm font-medium border border-gray-300 dark:border-gray-600
                   text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800
                   hover:bg-gray-50 dark:hover:bg-gray-700 rounded-md shadow-sm
                   focus:outline-none focus:ring-2 focus:ring-blue-500
                   transition-colors duration-150"
          >
            Clear
          </button>
        </div>
      </form>

      <!-- Results table -->
      <div class="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
        <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700"
               role="grid" aria-label="Audit log entries">
          <thead class="bg-gray-50 dark:bg-gray-800">
            <tr>
              <th scope="col"
                  class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Event
              </th>
              <th scope="col"
                  class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                User
              </th>
              <th scope="col"
                  class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Timestamp
              </th>
              <th scope="col"
                  class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Affected Record
              </th>
              <th scope="col"
                  class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Changes
              </th>
            </tr>
          </thead>
          <tbody id="audit-tbody"
                 class="bg-white dark:bg-gray-900 divide-y divide-gray-200 dark:divide-gray-700">
            <tr>
              <td colspan="5" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                Loading audit log…
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Cursor pagination controls -->
      <div class="mt-4 flex items-center justify-between" aria-label="Pagination">
        <p id="audit-pagination-info" class="text-sm text-gray-600 dark:text-gray-400"></p>
        <div class="flex gap-2">
          <button
            id="btn-prev-cursor"
            type="button"
            disabled
            class="px-3 py-1.5 text-sm font-medium rounded-md border border-gray-300 dark:border-gray-600
                   text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800
                   hover:bg-gray-50 dark:hover:bg-gray-700
                   disabled:opacity-40 disabled:cursor-not-allowed
                   focus:outline-none focus:ring-2 focus:ring-blue-500
                   transition-colors duration-150"
            aria-label="Previous page"
          >
            ← Previous
          </button>
          <button
            id="btn-next-cursor"
            type="button"
            disabled
            class="px-3 py-1.5 text-sm font-medium rounded-md border border-gray-300 dark:border-gray-600
                   text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800
                   hover:bg-gray-50 dark:hover:bg-gray-700
                   disabled:opacity-40 disabled:cursor-not-allowed
                   focus:outline-none focus:ring-2 focus:ring-blue-500
                   transition-colors duration-150"
            aria-label="Next page"
          >
            Next →
          </button>
        </div>
      </div>

    </div>
  `;

  // Wire up events.
  document.getElementById('audit-filter-form').addEventListener('submit', (e) => {
    e.preventDefault();
    applyFilters();
  });

  document.getElementById('btn-clear-filters').addEventListener('click', clearFilters);
  document.getElementById('btn-prev-cursor').addEventListener('click', () => loadPage(prevCursor));
  document.getElementById('btn-next-cursor').addEventListener('click', () => loadPage(nextCursor));

  // Debounced live search on event-type input (300ms per performance spec).
  const eventTypeInput = document.getElementById('filter-event-type');
  if (eventTypeInput) {
    eventTypeInput.addEventListener('input', debounce(applyFilters, 300));
  }

  // Initial load.
  loadPage(null);
}

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------

/**
 * Fetch audit log entries for the given cursor position and render the table.
 *
 * @param {string|null} cursor  Opaque cursor token, or null for the first page.
 */
async function loadPage(cursor) {
  const tbody = document.getElementById('audit-tbody');
  if (!tbody) return;

  tbody.innerHTML = `
    <tr>
      <td colspan="5" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
        Loading…
      </td>
    </tr>
  `;

  const params = buildParams(cursor);

  try {
    const response = await api.get('/api/v1/audit-logs', params);
    const entries = response.data ?? [];

    nextCursor = response.next_cursor ?? null;
    prevCursor = response.prev_cursor ?? null;

    renderTable(entries);
    renderPaginationControls(entries.length, response.per_page ?? 50);
  } catch (err) {
    tbody.innerHTML = `
      <tr>
        <td colspan="5" class="px-4 py-8 text-center text-red-600 dark:text-red-400">
          Failed to load audit log: ${sanitize(err.message)}
        </td>
      </tr>
    `;
  }
}

/**
 * Build the query-parameter object from current filters and cursor.
 *
 * @param {string|null} cursor
 * @returns {object}
 */
function buildParams(cursor) {
  const params = {};

  if (currentFilters.event_type)     params.event_type     = currentFilters.event_type;
  if (currentFilters.user_id)        params.user_id        = currentFilters.user_id;
  if (currentFilters.date_from)      params.date_from      = currentFilters.date_from;
  if (currentFilters.date_to)        params.date_to        = currentFilters.date_to;
  if (currentFilters.auditable_type) params.auditable_type = currentFilters.auditable_type;
  if (currentFilters.auditable_id)   params.auditable_id   = currentFilters.auditable_id;
  if (cursor)                        params.cursor         = cursor;

  return params;
}

// ---------------------------------------------------------------------------
// Filter helpers
// ---------------------------------------------------------------------------

/**
 * Read filter inputs and reload from the first page.
 */
function applyFilters() {
  currentFilters = {
    event_type:     document.getElementById('filter-event-type')?.value.trim() ?? '',
    user_id:        document.getElementById('filter-user-id')?.value.trim() ?? '',
    date_from:      document.getElementById('filter-date-from')?.value ?? '',
    date_to:        document.getElementById('filter-date-to')?.value ?? '',
    auditable_type: document.getElementById('filter-auditable-type')?.value ?? '',
    auditable_id:   document.getElementById('filter-auditable-id')?.value.trim() ?? '',
  };

  // Reset cursors when filters change.
  nextCursor = null;
  prevCursor = null;

  loadPage(null);
}

/**
 * Reset all filter inputs and reload.
 */
function clearFilters() {
  const form = document.getElementById('audit-filter-form');
  if (form) form.reset();

  currentFilters = {
    event_type: '', user_id: '', date_from: '',
    date_to: '', auditable_type: '', auditable_id: '',
  };

  nextCursor = null;
  prevCursor = null;

  loadPage(null);
}

// ---------------------------------------------------------------------------
// Table rendering
// ---------------------------------------------------------------------------

/**
 * Render audit log rows into the table body.
 *
 * @param {Array<object>} entries
 */
function renderTable(entries) {
  const tbody = document.getElementById('audit-tbody');
  if (!tbody) return;

  if (!entries.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="5" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
          No audit log entries found.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = entries.map((entry, idx) => {
    const rowId = `audit-row-${entry.id}`;
    const diffId = `audit-diff-${entry.id}`;
    const hasDiff = entry.old_values !== null || entry.new_values !== null;

    return `
      <tr id="${rowId}"
          class="hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors duration-100 align-top">

        <!-- Event type -->
        <td class="px-4 py-3 text-sm">
          <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium
                       ${eventTypeBadgeClass(entry.event_type)}">
            ${sanitize(entry.event_type)}
          </span>
        </td>

        <!-- User -->
        <td class="px-4 py-3 text-sm text-gray-700 dark:text-gray-300">
          ${entry.user
            ? `<span class="font-medium">${sanitize(entry.user.name)}</span>
               <br><span class="text-xs text-gray-500 dark:text-gray-400">${sanitize(entry.user.email)}</span>`
            : '<span class="text-gray-400 dark:text-gray-500 italic">System</span>'
          }
        </td>

        <!-- Timestamp -->
        <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-400 whitespace-nowrap">
          <time datetime="${sanitize(entry.created_at ?? '')}">
            ${formatTimestamp(entry.created_at)}
          </time>
        </td>

        <!-- Affected record -->
        <td class="px-4 py-3 text-sm text-gray-700 dark:text-gray-300">
          ${entry.auditable_type
            ? `<span class="font-medium">${sanitize(entry.auditable_type)}</span>
               ${entry.auditable_id
                 ? `<span class="text-gray-500 dark:text-gray-400"> #${sanitize(String(entry.auditable_id))}</span>`
                 : ''
               }`
            : '<span class="text-gray-400 dark:text-gray-500">—</span>'
          }
        </td>

        <!-- Before/after diff (collapsible) -->
        <td class="px-4 py-3 text-sm">
          ${hasDiff ? `
            <button
              type="button"
              class="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300
                     text-xs font-medium focus:outline-none focus:underline"
              aria-expanded="false"
              aria-controls="${diffId}"
              data-diff-toggle="${diffId}"
            >
              Show diff
            </button>
            <div id="${diffId}" class="hidden mt-2" role="region" aria-label="Change details">
              ${renderDiff(entry.old_values, entry.new_values)}
            </div>
          ` : '<span class="text-gray-400 dark:text-gray-500">—</span>'}
        </td>
      </tr>
    `;
  }).join('');

  // Wire up diff toggle buttons.
  tbody.querySelectorAll('[data-diff-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.diffToggle;
      const panel = document.getElementById(targetId);
      if (!panel) return;

      const isExpanded = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', String(!isExpanded));
      btn.textContent = isExpanded ? 'Show diff' : 'Hide diff';
      panel.classList.toggle('hidden', isExpanded);
    });
  });
}

// ---------------------------------------------------------------------------
// Diff rendering
// ---------------------------------------------------------------------------

/**
 * Render a side-by-side before/after JSON diff panel.
 *
 * @param {object|null} oldValues
 * @param {object|null} newValues
 * @returns {string} HTML string
 */
function renderDiff(oldValues, newValues) {
  const oldJson = oldValues !== null
    ? JSON.stringify(oldValues, null, 2)
    : null;
  const newJson = newValues !== null
    ? JSON.stringify(newValues, null, 2)
    : null;

  if (oldJson === null && newJson !== null) {
    // Creation event — only new values.
    return `
      <div class="rounded-md bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 p-3">
        <p class="text-xs font-semibold text-green-700 dark:text-green-400 mb-1">Created</p>
        <pre class="text-xs text-green-800 dark:text-green-300 overflow-x-auto whitespace-pre-wrap break-all">${sanitize(newJson)}</pre>
      </div>
    `;
  }

  if (oldJson !== null && newJson === null) {
    // Deletion event — only old values.
    return `
      <div class="rounded-md bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-3">
        <p class="text-xs font-semibold text-red-700 dark:text-red-400 mb-1">Before</p>
        <pre class="text-xs text-red-800 dark:text-red-300 overflow-x-auto whitespace-pre-wrap break-all">${sanitize(oldJson)}</pre>
      </div>
    `;
  }

  // Update event — show both columns.
  return `
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
      <div class="rounded-md bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-3">
        <p class="text-xs font-semibold text-red-700 dark:text-red-400 mb-1">Before</p>
        <pre class="text-xs text-red-800 dark:text-red-300 overflow-x-auto whitespace-pre-wrap break-all">${sanitize(oldJson ?? '{}')}</pre>
      </div>
      <div class="rounded-md bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 p-3">
        <p class="text-xs font-semibold text-green-700 dark:text-green-400 mb-1">After</p>
        <pre class="text-xs text-green-800 dark:text-green-300 overflow-x-auto whitespace-pre-wrap break-all">${sanitize(newJson ?? '{}')}</pre>
      </div>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Pagination controls
// ---------------------------------------------------------------------------

/**
 * Update the cursor pagination button states.
 *
 * @param {number} count     Number of entries on the current page.
 * @param {number} perPage   Page size.
 */
function renderPaginationControls(count, perPage) {
  const info    = document.getElementById('audit-pagination-info');
  const prevBtn = document.getElementById('btn-prev-cursor');
  const nextBtn = document.getElementById('btn-next-cursor');

  if (info) {
    info.textContent = count > 0
      ? `Showing ${count} entr${count === 1 ? 'y' : 'ies'} per page`
      : 'No entries found';
  }

  if (prevBtn) prevBtn.disabled = prevCursor === null;
  if (nextBtn) nextBtn.disabled = nextCursor === null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Format an ISO 8601 timestamp into a human-readable local date/time string.
 *
 * @param {string|null} iso
 * @returns {string}
 */
function formatTimestamp(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString(undefined, {
      year:   'numeric',
      month:  'short',
      day:    'numeric',
      hour:   '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

/**
 * Return a Tailwind badge class string for a given event type.
 *
 * Groups event types by domain prefix for consistent colour coding.
 *
 * @param {string} eventType
 * @returns {string}
 */
function eventTypeBadgeClass(eventType) {
  if (eventType.startsWith('user.login') || eventType.startsWith('user.logout')) {
    return 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300';
  }
  if (eventType.startsWith('user.')) {
    return 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-400';
  }
  if (eventType.startsWith('work_order.')) {
    return 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400';
  }
  if (eventType.startsWith('asset.')) {
    return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400';
  }
  if (eventType.startsWith('part.') || eventType.startsWith('inventory.')) {
    return 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400';
  }
  if (eventType.startsWith('file.')) {
    return 'bg-teal-100 text-teal-800 dark:bg-teal-900/30 dark:text-teal-400';
  }
  if (eventType.startsWith('pm.')) {
    return 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400';
  }
  return 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400';
}
