/**
 * inventory.js — Inventory & Parts Management module
 *
 * Renders a paginated parts list with search/filter bar, a create/edit
 * slide-over form, a stock adjustment modal (requires reason_code), a
 * transaction history table, and a low-stock visual indicator.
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
let activeFilters = { name: '', part_number: '', stock_status: '' };

/** @type {number|null} ID of the part currently shown in the slide-over. */
let slideOverPartId = null;

/** @type {'details'|'transactions'} Active tab in the slide-over. */
let activeTab = 'details';

/** @type {{ destroy: Function }|null} Active IntersectionObserver scroller instance. */
let infiniteScroller = null;

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Render the inventory management page into the given container.
 *
 * @param {HTMLElement} container
 * @param {Record<string, string>} [params] - Optional pre-set filter params from the router
 *   (e.g. { low_stock: '1' } when navigating from a KPI card).
 */
export default function render(container, params = {}) {
  rootContainer = container;

  // Destroy any active infinite scroller from a previous render.
  if (infiniteScroller) {
    infiniteScroller.destroy();
    infiniteScroller = null;
  }

  // Reset filters to defaults on each render, then apply any pre-set params.
  activeFilters = { name: '', part_number: '', stock_status: '' };

  // Map the 'low_stock' convenience param (used by the KPI card) to stock_status='low_stock'
  // so the filter dropdown reflects the active filter visually.
  if (params.low_stock === '1') {
    activeFilters.stock_status = 'low_stock';
  }

  // Apply any remaining valid filter keys directly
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
        <h1 class="text-2xl font-bold text-gray-900 dark:text-white">Inventory &amp; Parts</h1>
        ${can('create:part') ? `
        <button
          id="btn-create-part"
          type="button"
          class="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700
                 text-white text-sm font-medium rounded-md shadow-sm
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
                 transition-colors duration-150"
          aria-label="Create new part"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/>
          </svg>
          New Part
        </button>
        ` : ''}
      </div>

      <!-- Filter bar -->
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
        <input
          id="filter-name"
          type="search"
          placeholder="Search name…"
          value="${sanitize(activeFilters.name)}"
          class="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          aria-label="Filter by part name"
        />
        <input
          id="filter-part-number"
          type="search"
          placeholder="Search part number…"
          value="${sanitize(activeFilters.part_number)}"
          class="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          aria-label="Filter by part number"
        />
        <select
          id="filter-stock-status"
          class="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          aria-label="Filter by stock status"
        >
          <option value="">All stock levels</option>
          <option value="low_stock"  ${activeFilters.stock_status === 'low_stock'  ? 'selected' : ''}>Low Stock</option>
          <option value="in_stock"   ${activeFilters.stock_status === 'in_stock'   ? 'selected' : ''}>In Stock</option>
        </select>
      </div>

      <!-- Parts table -->
      <div class="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
        <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700" role="grid" aria-label="Parts">
          <thead class="bg-gray-50 dark:bg-gray-800">
            <tr>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Name</th>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider hidden sm:table-cell">Part Number</th>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider hidden md:table-cell">Unit</th>
              <th scope="col" class="px-4 py-3 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider hidden lg:table-cell">Min Stock</th>
              <th scope="col" class="px-4 py-3 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Current Stock</th>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider hidden sm:table-cell">Status</th>
              <th scope="col" class="px-4 py-3 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Actions</th>
            </tr>
          </thead>
          <tbody id="parts-tbody" class="bg-white dark:bg-gray-900 divide-y divide-gray-200 dark:divide-gray-700">
            <tr>
              <td colspan="7" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                Loading parts…
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Scroll sentinel: Intersection Observer triggers next-page load -->
      <div id="parts-scroll-sentinel" class="h-1" aria-hidden="true"></div>

      <!-- Pagination -->
      <div id="parts-pagination" class="mt-4 flex items-center justify-between" aria-label="Pagination">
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
      id="inv-slideover-backdrop"
      class="hidden fixed inset-0 bg-black/40 z-30 transition-opacity duration-200"
      aria-hidden="true"
    ></div>

    <!-- Slide-over panel -->
    <aside
      id="inv-slideover"
      class="hidden fixed inset-y-0 right-0 w-full max-w-lg bg-white dark:bg-gray-900
             shadow-xl z-40 flex flex-col transform translate-x-full
             transition-transform duration-300 ease-in-out"
      role="dialog"
      aria-modal="true"
      aria-label="Part details"
    >
      <!-- Slide-over header -->
      <div class="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700">
        <h2 id="inv-slideover-title" class="text-lg font-semibold text-gray-900 dark:text-white">Part</h2>
        <button
          id="btn-close-inv-slideover"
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
      <div id="inv-slideover-tabs" class="flex border-b border-gray-200 dark:border-gray-700 px-6">
        <button
          type="button"
          data-tab="details"
          class="inv-tab-btn py-3 px-1 mr-6 text-sm font-medium border-b-2 border-blue-600 text-blue-600
                 dark:text-blue-400 dark:border-blue-400 focus:outline-none"
        >Details</button>
        <button
          type="button"
          data-tab="transactions"
          class="inv-tab-btn py-3 px-1 text-sm font-medium border-b-2 border-transparent
                 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200
                 focus:outline-none"
        >Transactions</button>
      </div>

      <!-- Slide-over body -->
      <div id="inv-slideover-body" class="flex-1 overflow-y-auto px-6 py-4">
        <p class="text-gray-500 dark:text-gray-400 text-sm">Loading…</p>
      </div>

      <!-- Slide-over footer -->
      <div id="inv-slideover-footer" class="px-6 py-4 border-t border-gray-200 dark:border-gray-700 flex flex-wrap gap-3 justify-end">
      </div>
    </aside>

    <!-- Stock Adjustment Modal -->
    <div
      id="adjust-modal-backdrop"
      class="hidden fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adjust-modal-title"
    >
      <div class="bg-white dark:bg-gray-900 rounded-lg shadow-xl w-full max-w-md">
        <div class="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700">
          <h3 id="adjust-modal-title" class="text-lg font-semibold text-gray-900 dark:text-white">Adjust Stock</h3>
          <button
            id="btn-close-adjust-modal"
            type="button"
            class="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200
                   focus:outline-none focus:ring-2 focus:ring-blue-500"
            aria-label="Close adjustment modal"
          >
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
            </svg>
          </button>
        </div>
        <form id="adjust-stock-form" novalidate class="px-6 py-4 space-y-4">
          <p id="adjust-modal-part-name" class="text-sm text-gray-600 dark:text-gray-400"></p>

          <!-- Quantity -->
          <div>
            <label for="adjust-quantity" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Quantity <span class="text-red-500" aria-hidden="true">*</span>
            </label>
            <p class="text-xs text-gray-500 dark:text-gray-400 mb-1">
              Use a positive number to add stock (receipt), negative to deduct (issue).
            </p>
            <input
              type="number"
              id="adjust-quantity"
              name="quantity"
              required
              aria-required="true"
              aria-describedby="adjust-quantity-error"
              step="1"
              class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                     bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                     focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              placeholder="e.g. 10 or -5"
            />
            <p id="adjust-quantity-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
          </div>

          <!-- Reason Code -->
          <div>
            <label for="adjust-reason" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Reason Code <span class="text-red-500" aria-hidden="true">*</span>
            </label>
            <input
              type="text"
              id="adjust-reason"
              name="reason_code"
              required
              aria-required="true"
              aria-describedby="adjust-reason-error"
              maxlength="100"
              class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                     bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                     focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              placeholder="e.g. CYCLE_COUNT, DAMAGED, RECEIVED_PO-123"
            />
            <p id="adjust-reason-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
          </div>
        </form>
        <div class="px-6 py-4 border-t border-gray-200 dark:border-gray-700 flex justify-end gap-3">
          <button
            id="btn-cancel-adjust"
            type="button"
            class="px-4 py-2 text-sm font-medium rounded-md border border-gray-300 dark:border-gray-600
                   text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800
                   hover:bg-gray-50 dark:hover:bg-gray-700
                   focus:outline-none focus:ring-2 focus:ring-blue-500
                   transition-colors duration-150"
          >Cancel</button>
          <button
            id="btn-submit-adjust"
            type="submit"
            form="adjust-stock-form"
            class="px-4 py-2 text-sm font-medium rounded-md
                   bg-blue-600 hover:bg-blue-700 text-white
                   focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
                   disabled:opacity-50 disabled:cursor-not-allowed
                   transition-colors duration-150"
          >Save Adjustment</button>
        </div>
      </div>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Filter bar wiring
// ---------------------------------------------------------------------------

function wireFilterBar() {
  const debouncedLoad = debounce(() => loadPage(1), 300);

  const nameInput        = document.getElementById('filter-name');
  const partNumberInput  = document.getElementById('filter-part-number');
  const stockStatusSelect = document.getElementById('filter-stock-status');

  if (nameInput) {
    nameInput.addEventListener('input', (e) => {
      activeFilters.name = e.target.value;
      debouncedLoad();
    });
  }

  if (partNumberInput) {
    partNumberInput.addEventListener('input', (e) => {
      activeFilters.part_number = e.target.value;
      debouncedLoad();
    });
  }

  if (stockStatusSelect) {
    stockStatusSelect.addEventListener('change', (e) => {
      activeFilters.stock_status = e.target.value;
      loadPage(1);
    });
  }
}

function wireCreateButton() {
  const btn = document.getElementById('btn-create-part');
  if (btn) {
    btn.addEventListener('click', () => openSlideOver(null));
  }

  const prevBtn = document.getElementById('btn-prev-page');
  const nextBtn = document.getElementById('btn-next-page');

  if (prevBtn) prevBtn.addEventListener('click', () => loadPage(currentPage - 1));
  if (nextBtn) nextBtn.addEventListener('click', () => loadPage(currentPage + 1));
}

function wireSlideOverClose() {
  const closeBtn  = document.getElementById('btn-close-inv-slideover');
  const backdrop  = document.getElementById('inv-slideover-backdrop');

  if (closeBtn)  closeBtn.addEventListener('click', closeSlideOver);
  if (backdrop)  backdrop.addEventListener('click', closeSlideOver);

  // Tab switching
  document.getElementById('inv-slideover-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    switchTab(btn.dataset.tab);
  });

  // Adjust modal close buttons
  const closeAdjustBtn   = document.getElementById('btn-close-adjust-modal');
  const cancelAdjustBtn  = document.getElementById('btn-cancel-adjust');
  const adjustBackdrop   = document.getElementById('adjust-modal-backdrop');

  if (closeAdjustBtn)  closeAdjustBtn.addEventListener('click', closeAdjustModal);
  if (cancelAdjustBtn) cancelAdjustBtn.addEventListener('click', closeAdjustModal);

  // Close modal when clicking outside the dialog box
  if (adjustBackdrop) {
    adjustBackdrop.addEventListener('click', (e) => {
      if (e.target === adjustBackdrop) closeAdjustModal();
    });
  }

  // Adjust stock form submission
  const adjustForm = document.getElementById('adjust-stock-form');
  if (adjustForm) {
    adjustForm.addEventListener('submit', (e) => {
      e.preventDefault();
      submitAdjustment();
    });
  }

  // Also wire the submit button explicitly (for browsers that don't propagate form submit)
  const submitAdjustBtn = document.getElementById('btn-submit-adjust');
  if (submitAdjustBtn) {
    submitAdjustBtn.addEventListener('click', (e) => {
      e.preventDefault();
      submitAdjustment();
    });
  }
}

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------

/**
 * Load a page of parts.
 *
 * @param {number}  page     - 1-indexed page number to fetch.
 * @param {boolean} [append] - When true, append rows instead of replacing them.
 */
async function loadPage(page, append = false) {
  currentPage = page;

  const tbody = document.getElementById('parts-tbody');
  if (!tbody) return;

  if (!append) {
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

    // Translate the frontend stock_status filter to the API's low_stock param.
    // The backend accepts 'low_stock' (truthy) rather than a stock_status string.
    if (params.stock_status === 'low_stock') {
      params.low_stock = '1';
    }
    delete params.stock_status;

    const response = await api.get('/api/v1/parts', params);
    const parts    = response.data ?? [];
    totalPages     = response.last_page ?? 1;
    const total    = response.total ?? parts.length;
    const from     = response.from ?? 0;
    const to       = response.to ?? 0;

    if (append) {
      appendRows(parts);
    } else {
      renderTable(parts);
    }

    renderPagination(from, to, total);

    if (!append) {
      if (infiniteScroller) infiniteScroller.destroy();
      infiniteScroller = createInfiniteScroll({
        sentinelId: 'parts-scroll-sentinel',
        hasMore: () => currentPage < totalPages,
        onLoadMore: () => loadPage(currentPage + 1, true),
      });
    }
  } catch (err) {
    if (!append) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" class="px-4 py-8 text-center text-red-600 dark:text-red-400">
            Failed to load parts: ${sanitize(err.message)}
          </td>
        </tr>
      `;
    }
  }
}

// ---------------------------------------------------------------------------
// Table rendering
// ---------------------------------------------------------------------------

function renderTable(parts) {
  const tbody = document.getElementById('parts-tbody');
  if (!tbody) return;

  if (!parts.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
          No parts found.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = parts.map((part) => {
    const isLowStock = part.current_stock <= part.minimum_stock_level;

    return `
      <tr class="hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors duration-100 cursor-pointer"
          data-action="view" data-part-id="${sanitize(String(part.id))}">
        <td class="px-4 py-3 text-sm text-gray-900 dark:text-white font-medium">
          ${sanitize(part.name)}
          ${isLowStock ? `
          <span class="ml-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-xs font-medium
                        bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400"
                title="Stock at or below minimum level">
            <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                    d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
            </svg>
            Low
          </span>
          ` : ''}
        </td>
        <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 font-mono hidden sm:table-cell">
          ${sanitize(part.part_number)}
        </td>
        <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden md:table-cell">
          ${sanitize(part.unit_of_measure)}
        </td>
        <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 text-right hidden lg:table-cell">
          ${sanitize(String(part.minimum_stock_level))}
        </td>
        <td class="px-4 py-3 text-sm text-right font-semibold ${isLowStock ? 'text-amber-600 dark:text-amber-400' : 'text-gray-900 dark:text-white'}">
          ${sanitize(String(part.current_stock))}
        </td>
        <td class="px-4 py-3 text-sm hidden sm:table-cell">
          <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${part.is_active ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400' : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400'}">
            ${part.is_active ? 'Active' : 'Inactive'}
          </span>
        </td>
        <td class="px-4 py-3 text-sm text-right">
          <div class="flex items-center justify-end gap-2">
            <button
              type="button"
              class="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300
                     text-xs font-medium focus:outline-none focus:underline"
              data-action="view"
              data-part-id="${sanitize(String(part.id))}"
              aria-label="View ${sanitize(part.name)}"
            >View</button>
            ${can('edit:part') ? `
            <button
              type="button"
              class="text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300
                     text-xs font-medium focus:outline-none focus:underline"
              data-action="edit"
              data-part-id="${sanitize(String(part.id))}"
              aria-label="Edit ${sanitize(part.name)}"
            >Edit</button>
            ` : ''}
            ${can('edit:part') && part.is_active ? `
            <button
              type="button"
              class="text-red-600 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300
                     text-xs font-medium focus:outline-none focus:underline"
              data-action="deactivate"
              data-part-id="${sanitize(String(part.id))}"
              data-part-name="${sanitize(part.name)}"
              aria-label="Deactivate ${sanitize(part.name)}"
            >Deactivate</button>
            ` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');

  // Wire row actions
  tbody.querySelectorAll('[data-action="view"]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = parseInt(el.dataset.partId, 10);
      openSlideOver(id, 'details');
    });
  });

  tbody.querySelectorAll('[data-action="edit"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = parseInt(btn.dataset.partId, 10);
      openSlideOver(id, 'details', true);
    });
  });

  tbody.querySelectorAll('[data-action="deactivate"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id   = parseInt(btn.dataset.partId, 10);
      const name = btn.dataset.partName;
      confirmDeactivate(id, name);
    });
  });
}

/**
 * Append additional part rows to the existing table body.
 * Used by the Intersection Observer infinite scroll.
 *
 * @param {Array} parts
 */
function appendRows(parts) {
  const tbody = document.getElementById('parts-tbody');
  if (!tbody || !parts.length) return;

  const fragment = document.createDocumentFragment();

  parts.forEach((part) => {
    const isLowStock = part.current_stock <= part.minimum_stock_level;

    const tr = document.createElement('tr');
    tr.className = 'hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors duration-100 cursor-pointer';
    tr.dataset.action = 'view';
    tr.dataset.partId = String(part.id);

    tr.innerHTML = `
      <td class="px-4 py-3 text-sm text-gray-900 dark:text-white font-medium">
        ${sanitize(part.name)}
        ${isLowStock ? `
        <span class="ml-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-xs font-medium
                      bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400"
              title="Stock at or below minimum level">
          <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                  d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
          </svg>
          Low
        </span>
        ` : ''}
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 font-mono hidden sm:table-cell">
        ${sanitize(part.part_number)}
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden md:table-cell">
        ${sanitize(part.unit_of_measure)}
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 text-right hidden lg:table-cell">
        ${sanitize(String(part.minimum_stock_level))}
      </td>
      <td class="px-4 py-3 text-sm text-right font-semibold ${isLowStock ? 'text-amber-600 dark:text-amber-400' : 'text-gray-900 dark:text-white'}">
        ${sanitize(String(part.current_stock))}
      </td>
      <td class="px-4 py-3 text-sm hidden sm:table-cell">
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium
                     ${part.is_active ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400' : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400'}">
          ${part.is_active ? 'Active' : 'Inactive'}
        </span>
      </td>
      <td class="px-4 py-3 text-sm text-right">
        <div class="flex items-center justify-end gap-2">
          <button type="button"
            class="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="view" data-part-id="${sanitize(String(part.id))}"
            aria-label="View ${sanitize(part.name)}"
          >View</button>
          ${can('edit:part') ? `
          <button type="button"
            class="text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="edit" data-part-id="${sanitize(String(part.id))}"
            aria-label="Edit ${sanitize(part.name)}"
          >Edit</button>
          ` : ''}
          ${can('edit:part') && part.is_active ? `
          <button type="button"
            class="text-red-600 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="deactivate" data-part-id="${sanitize(String(part.id))}"
            data-part-name="${sanitize(part.name)}"
            aria-label="Deactivate ${sanitize(part.name)}"
          >Deactivate</button>
          ` : ''}
        </div>
      </td>
    `;

    tr.addEventListener('click', (e) => {
      if (e.target.closest('[data-action="edit"]') || e.target.closest('[data-action="deactivate"]')) return;
      openSlideOver(part.id, 'details');
    });

    const editBtn = tr.querySelector('[data-action="edit"]');
    if (editBtn) {
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openSlideOver(part.id, 'details', true);
      });
    }

    const deactivateBtn = tr.querySelector('[data-action="deactivate"]');
    if (deactivateBtn) {
      deactivateBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        confirmDeactivate(part.id, part.name);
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
      ? `Showing ${from}–${to} of ${total} parts`
      : 'No parts found';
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
 * @param {number|null} partId  null = create mode
 * @param {'details'|'transactions'} [tab]
 * @param {boolean} [editMode]
 */
async function openSlideOver(partId, tab = 'details', editMode = false) {
  slideOverPartId = partId;
  activeTab       = tab;

  const panel    = document.getElementById('inv-slideover');
  const backdrop = document.getElementById('inv-slideover-backdrop');
  const title    = document.getElementById('inv-slideover-title');
  const tabs     = document.getElementById('inv-slideover-tabs');

  if (!panel) return;

  // Show panel
  panel.classList.remove('hidden');
  backdrop.classList.remove('hidden');
  requestAnimationFrame(() => {
    panel.classList.remove('translate-x-full');
    panel.classList.add('translate-x-0');
  });

  if (partId === null) {
    // Create mode
    title.textContent = 'New Part';
    if (tabs) tabs.classList.add('hidden');
    renderPartForm(null, true);
    renderSlideOverFooter(null, true);
  } else {
    title.textContent = 'Part';
    if (tabs) tabs.classList.remove('hidden');
    updateTabHighlight(tab);

    if (editMode) {
      await loadAndRenderEdit(partId);
    } else {
      await loadAndRenderTab(partId, tab);
    }
  }
}

function closeSlideOver() {
  const panel    = document.getElementById('inv-slideover');
  const backdrop = document.getElementById('inv-slideover-backdrop');

  if (!panel) return;

  panel.classList.add('translate-x-full');
  panel.classList.remove('translate-x-0');

  setTimeout(() => {
    panel.classList.add('hidden');
    backdrop.classList.add('hidden');
  }, 300);

  slideOverPartId = null;
}

// ---------------------------------------------------------------------------
// Tab switching
// ---------------------------------------------------------------------------

function switchTab(tab) {
  activeTab = tab;
  updateTabHighlight(tab);

  if (slideOverPartId !== null) {
    loadAndRenderTab(slideOverPartId, tab);
  }
}

function updateTabHighlight(tab) {
  document.querySelectorAll('.inv-tab-btn').forEach((btn) => {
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

async function loadAndRenderTab(partId, tab) {
  const body   = document.getElementById('inv-slideover-body');
  const footer = document.getElementById('inv-slideover-footer');
  if (!body) return;

  body.innerHTML = '<p class="text-sm text-gray-500 dark:text-gray-400">Loading…</p>';
  if (footer) footer.innerHTML = '';

  try {
    if (tab === 'details') {
      const res  = await api.get(`/api/v1/parts/${partId}`);
      const part = res.data ?? res;
      renderDetailsView(part);
      renderSlideOverFooter(part, false);
    } else if (tab === 'transactions') {
      const res          = await api.get(`/api/v1/parts/${partId}/transactions`);
      const transactions = res.data ?? [];
      renderTransactionsTab(transactions);
      if (footer) footer.innerHTML = '';
    }
  } catch (err) {
    body.innerHTML = `<p class="text-sm text-red-600 dark:text-red-400">Failed to load: ${sanitize(err.message)}</p>`;
  }
}

async function loadAndRenderEdit(partId) {
  const body = document.getElementById('inv-slideover-body');
  if (!body) return;

  body.innerHTML = '<p class="text-sm text-gray-500 dark:text-gray-400">Loading…</p>';

  try {
    const res  = await api.get(`/api/v1/parts/${partId}`);
    const part = res.data ?? res;
    renderPartForm(part, false);
    renderSlideOverFooter(part, false, true);
  } catch (err) {
    body.innerHTML = `<p class="text-sm text-red-600 dark:text-red-400">Failed to load: ${sanitize(err.message)}</p>`;
  }
}

// ---------------------------------------------------------------------------
// Details view (read-only)
// ---------------------------------------------------------------------------

function renderDetailsView(part) {
  const body = document.getElementById('inv-slideover-body');
  if (!body) return;

  const isLowStock = part.current_stock <= part.minimum_stock_level;

  body.innerHTML = `
    <dl class="space-y-4">
      ${detailRow('Name', sanitize(part.name))}
      ${detailRow('Part Number', `<span class="font-mono">${sanitize(part.part_number)}</span>`)}
      ${detailRow('Unit of Measure', sanitize(part.unit_of_measure))}
      ${detailRow('Minimum Stock Level', sanitize(String(part.minimum_stock_level)))}
      ${detailRow('Current Stock', `
        <span class="${isLowStock ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-gray-900 dark:text-white'}">
          ${sanitize(String(part.current_stock))}
          ${isLowStock ? `
          <span class="ml-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-xs font-medium
                        bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400">
            <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                    d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
            </svg>
            Low Stock
          </span>
          ` : ''}
        </span>
      `)}
      ${detailRow('Status', `
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium
                     ${part.is_active ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400' : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400'}">
          ${part.is_active ? 'Active' : 'Inactive'}
        </span>
      `)}
      ${part.created_by ? detailRow('Created By', sanitize(part.created_by?.name ?? String(part.created_by))) : ''}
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
// Transactions tab
// ---------------------------------------------------------------------------

function renderTransactionsTab(transactions) {
  const body = document.getElementById('inv-slideover-body');
  if (!body) return;

  if (!transactions.length) {
    body.innerHTML = `
      <p class="text-sm text-gray-500 dark:text-gray-400 text-center py-8">
        No transactions recorded yet.
      </p>
    `;
    return;
  }

  body.innerHTML = `
    <div class="overflow-x-auto -mx-6">
      <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700" aria-label="Transaction history">
        <thead class="bg-gray-50 dark:bg-gray-800">
          <tr>
            <th scope="col" class="px-4 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Type</th>
            <th scope="col" class="px-4 py-2 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Qty</th>
            <th scope="col" class="px-4 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Reason</th>
            <th scope="col" class="px-4 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider hidden sm:table-cell">By</th>
            <th scope="col" class="px-4 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Date</th>
          </tr>
        </thead>
        <tbody class="bg-white dark:bg-gray-900 divide-y divide-gray-200 dark:divide-gray-700">
          ${transactions.map((tx) => `
            <tr class="hover:bg-gray-50 dark:hover:bg-gray-800/50">
              <td class="px-4 py-2 text-xs">
                <span class="inline-flex items-center px-2 py-0.5 rounded-full font-medium ${txTypeBadgeClass(tx.transaction_type)}">
                  ${sanitize(formatTxType(tx.transaction_type))}
                </span>
              </td>
              <td class="px-4 py-2 text-sm text-right font-mono font-semibold ${tx.quantity >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}">
                ${tx.quantity >= 0 ? '+' : ''}${sanitize(String(tx.quantity))}
              </td>
              <td class="px-4 py-2 text-xs text-gray-600 dark:text-gray-300 max-w-[120px] truncate" title="${sanitize(tx.reason_code ?? '')}">
                ${sanitize(tx.reason_code ?? '—')}
              </td>
              <td class="px-4 py-2 text-xs text-gray-600 dark:text-gray-300 hidden sm:table-cell">
                ${sanitize(tx.performed_by?.name ?? String(tx.performed_by ?? '—'))}
              </td>
              <td class="px-4 py-2 text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap">
                ${sanitize(formatDate(tx.created_at))}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Slide-over footer (action buttons)
// ---------------------------------------------------------------------------

/**
 * Render footer buttons for the slide-over.
 *
 * @param {object|null} part
 * @param {boolean} isCreate
 * @param {boolean} [isEditMode]
 */
function renderSlideOverFooter(part, isCreate, isEditMode = false) {
  const footer = document.getElementById('inv-slideover-footer');
  if (!footer) return;

  if (isCreate || isEditMode) {
    // Form mode — Save / Cancel
    footer.innerHTML = `
      <button
        id="btn-cancel-part-form"
        type="button"
        class="px-4 py-2 text-sm font-medium rounded-md border border-gray-300 dark:border-gray-600
               text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800
               hover:bg-gray-50 dark:hover:bg-gray-700
               focus:outline-none focus:ring-2 focus:ring-blue-500
               transition-colors duration-150"
      >Cancel</button>
      <button
        id="btn-save-part"
        type="submit"
        form="part-form"
        class="px-4 py-2 text-sm font-medium rounded-md
               bg-blue-600 hover:bg-blue-700 text-white
               focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
               disabled:opacity-50 disabled:cursor-not-allowed
               transition-colors duration-150"
      >${isCreate ? 'Create Part' : 'Save Changes'}</button>
    `;

    document.getElementById('btn-cancel-part-form')?.addEventListener('click', () => {
      if (isCreate) {
        closeSlideOver();
      } else {
        // Return to view mode
        loadAndRenderTab(slideOverPartId, 'details');
        document.getElementById('inv-slideover-tabs')?.classList.remove('hidden');
      }
    });

    document.getElementById('btn-save-part')?.addEventListener('click', (e) => {
      e.preventDefault();
      submitPartForm(isCreate);
    });

    return;
  }

  // View mode
  let html = '';

  if (can('adjust:stock') && part?.is_active) {
    html += `
      <button
        id="btn-open-adjust"
        type="button"
        class="px-4 py-2 text-sm font-medium rounded-md
               bg-amber-500 hover:bg-amber-600 text-white
               focus:outline-none focus:ring-2 focus:ring-amber-400 focus:ring-offset-2
               transition-colors duration-150"
        aria-label="Adjust stock for ${sanitize(part?.name ?? 'this part')}"
      >Adjust Stock</button>
    `;
  }

  if (can('edit:part')) {
    html += `
      <button
        id="btn-edit-part"
        type="button"
        class="px-4 py-2 text-sm font-medium rounded-md border border-gray-300 dark:border-gray-600
               text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800
               hover:bg-gray-50 dark:hover:bg-gray-700
               focus:outline-none focus:ring-2 focus:ring-blue-500
               transition-colors duration-150"
        aria-label="Edit ${sanitize(part?.name ?? 'this part')}"
      >Edit</button>
    `;
  }

  if (can('edit:part') && part?.is_active) {
    html += `
      <button
        id="btn-deactivate-part"
        type="button"
        class="px-4 py-2 text-sm font-medium rounded-md
               bg-red-600 hover:bg-red-700 text-white
               focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2
               transition-colors duration-150"
        aria-label="Deactivate ${sanitize(part?.name ?? 'this part')}"
      >Deactivate</button>
    `;
  }

  footer.innerHTML = html;

  document.getElementById('btn-open-adjust')?.addEventListener('click', () => {
    openAdjustModal(part);
  });

  document.getElementById('btn-edit-part')?.addEventListener('click', () => {
    document.getElementById('inv-slideover-tabs')?.classList.add('hidden');
    renderPartForm(part, false);
    renderSlideOverFooter(part, false, true);
  });

  document.getElementById('btn-deactivate-part')?.addEventListener('click', () => {
    confirmDeactivate(part.id, part.name);
  });
}

// ---------------------------------------------------------------------------
// Part create / edit form
// ---------------------------------------------------------------------------

/**
 * Render the create or edit form into the slide-over body.
 *
 * @param {object|null} part  null = create mode
 * @param {boolean} isCreate
 */
function renderPartForm(part, isCreate) {
  const body = document.getElementById('inv-slideover-body');
  if (!body) return;

  body.innerHTML = `
    <form id="part-form" novalidate class="space-y-4">

      <!-- Name -->
      <div>
        <label for="part-name" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Name <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="text" id="part-name" name="name" required aria-required="true"
          aria-describedby="part-name-error"
          value="${sanitize(part?.name ?? '')}"
          maxlength="255"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="e.g. Hydraulic Filter"
        />
        <p id="part-name-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Part Number -->
      <div>
        <label for="part-number" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Part Number <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="text" id="part-number" name="part_number" required aria-required="true"
          aria-describedby="part-number-error"
          value="${sanitize(part?.part_number ?? '')}"
          maxlength="100"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white font-mono
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="e.g. HF-4521-A"
        />
        <p id="part-number-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Unit of Measure -->
      <div>
        <label for="part-uom" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Unit of Measure <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="text" id="part-uom" name="unit_of_measure" required aria-required="true"
          aria-describedby="part-uom-error"
          value="${sanitize(part?.unit_of_measure ?? '')}"
          maxlength="50"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="e.g. Each, Litre, Metre"
        />
        <p id="part-uom-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Minimum Stock Level -->
      <div>
        <label for="part-min-stock" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Minimum Stock Level <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="number" id="part-min-stock" name="minimum_stock_level" required aria-required="true"
          aria-describedby="part-min-stock-error"
          value="${sanitize(String(part?.minimum_stock_level ?? 0))}"
          min="0" step="1"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="0"
        />
        <p id="part-min-stock-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      ${isCreate ? `
      <!-- Current Stock (create only) -->
      <div>
        <label for="part-current-stock" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Initial Stock Quantity <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="number" id="part-current-stock" name="current_stock" required aria-required="true"
          aria-describedby="part-current-stock-error"
          value="0"
          min="0" step="1"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="0"
        />
        <p id="part-current-stock-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>
      ` : `
      <!-- is_active toggle (edit only) -->
      <div class="flex items-center gap-3">
        <input
          type="checkbox" id="part-is-active" name="is_active"
          ${part?.is_active ? 'checked' : ''}
          class="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
          aria-label="Part is active"
        />
        <label for="part-is-active" class="text-sm font-medium text-gray-700 dark:text-gray-300">
          Active
        </label>
      </div>
      `}

    </form>
  `;
}

// ---------------------------------------------------------------------------
// Form submission (create / edit)
// ---------------------------------------------------------------------------

async function submitPartForm(isCreate) {
  // Clear previous errors
  clearFormErrors();

  const nameInput       = document.getElementById('part-name');
  const partNumInput    = document.getElementById('part-number');
  const uomInput        = document.getElementById('part-uom');
  const minStockInput   = document.getElementById('part-min-stock');
  const currStockInput  = document.getElementById('part-current-stock');
  const isActiveInput   = document.getElementById('part-is-active');

  let valid = true;

  if (!nameInput?.value.trim()) {
    showFormError('part-name-error', 'Name is required.');
    valid = false;
  }

  if (!partNumInput?.value.trim()) {
    showFormError('part-number-error', 'Part number is required.');
    valid = false;
  }

  if (!uomInput?.value.trim()) {
    showFormError('part-uom-error', 'Unit of measure is required.');
    valid = false;
  }

  const minStock = parseInt(minStockInput?.value ?? '', 10);
  if (isNaN(minStock) || minStock < 0) {
    showFormError('part-min-stock-error', 'Minimum stock level must be 0 or greater.');
    valid = false;
  }

  let currStock;
  if (isCreate) {
    currStock = parseInt(currStockInput?.value ?? '', 10);
    if (isNaN(currStock) || currStock < 0) {
      showFormError('part-current-stock-error', 'Initial stock quantity must be 0 or greater.');
      valid = false;
    }
  }

  if (!valid) return;

  const payload = {
    name:                 nameInput.value.trim(),
    part_number:          partNumInput.value.trim(),
    unit_of_measure:      uomInput.value.trim(),
    minimum_stock_level:  minStock,
  };

  if (isCreate) {
    payload.current_stock = currStock;
  } else {
    payload.is_active = isActiveInput ? isActiveInput.checked : true;
  }

  const saveBtn = document.getElementById('btn-save-part');
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
  }

  try {
    if (isCreate) {
      await api.post('/api/v1/parts', payload);
      showToast('Part created successfully.', 'success');
      closeSlideOver();
      loadPage(currentPage);
    } else {
      await api.put(`/api/v1/parts/${slideOverPartId}`, payload);
      showToast('Part updated successfully.', 'success');
      // Return to view mode
      document.getElementById('inv-slideover-tabs')?.classList.remove('hidden');
      await loadAndRenderTab(slideOverPartId, 'details');
      loadPage(currentPage);
    }
  } catch (err) {
    showToast(err.message ?? 'Failed to save part.', 'error');
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = isCreate ? 'Create Part' : 'Save Changes';
    }
  }
}

// ---------------------------------------------------------------------------
// Deactivate
// ---------------------------------------------------------------------------

async function confirmDeactivate(partId, partName) {
  const confirmed = window.confirm(
    `Deactivate "${partName}"?\n\nThe part will be marked inactive. All historical records will be retained.`
  );
  if (!confirmed) return;

  try {
    await api.patch(`/api/v1/parts/${partId}/deactivate`);
    showToast(`"${partName}" has been deactivated.`, 'success');
    closeSlideOver();
    loadPage(currentPage);
  } catch (err) {
    showToast(err.message ?? 'Failed to deactivate part.', 'error');
  }
}

// ---------------------------------------------------------------------------
// Stock Adjustment Modal
// ---------------------------------------------------------------------------

/** @type {object|null} Part currently being adjusted. */
let adjustingPart = null;

function openAdjustModal(part) {
  adjustingPart = part;

  const backdrop   = document.getElementById('adjust-modal-backdrop');
  const partLabel  = document.getElementById('adjust-modal-part-name');
  const qtyInput   = document.getElementById('adjust-quantity');
  const reasonInput = document.getElementById('adjust-reason');

  if (!backdrop) return;

  // Reset form
  if (qtyInput)    qtyInput.value   = '';
  if (reasonInput) reasonInput.value = '';
  clearAdjustErrors();

  if (partLabel) {
    partLabel.textContent = `Adjusting stock for: ${part?.name ?? ''}`;
  }

  backdrop.classList.remove('hidden');

  // Focus the quantity input for accessibility
  setTimeout(() => qtyInput?.focus(), 50);
}

function closeAdjustModal() {
  const backdrop = document.getElementById('adjust-modal-backdrop');
  if (backdrop) backdrop.classList.add('hidden');
  adjustingPart = null;
}

async function submitAdjustment() {
  clearAdjustErrors();

  const qtyInput    = document.getElementById('adjust-quantity');
  const reasonInput = document.getElementById('adjust-reason');

  let valid = true;

  const quantity = parseInt(qtyInput?.value ?? '', 10);
  if (isNaN(quantity) || quantity === 0) {
    showAdjustError('adjust-quantity-error', 'Quantity is required and must not be zero.');
    valid = false;
  }

  const reasonCode = reasonInput?.value.trim() ?? '';
  if (!reasonCode) {
    showAdjustError('adjust-reason-error', 'Reason code is required.');
    valid = false;
  }

  if (!valid) return;

  const submitBtn = document.getElementById('btn-submit-adjust');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Saving…';
  }

  try {
    await api.post(`/api/v1/parts/${adjustingPart.id}/adjust`, {
      quantity,
      reason_code: reasonCode,
    });

    showToast('Stock adjustment saved.', 'success');
    closeAdjustModal();

    // Reload the slide-over to reflect new stock level
    if (slideOverPartId !== null) {
      await loadAndRenderTab(slideOverPartId, 'details');
    }

    // Reload the list
    loadPage(currentPage);
  } catch (err) {
    showToast(err.message ?? 'Failed to save adjustment.', 'error');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Save Adjustment';
    }
  }
}

// ---------------------------------------------------------------------------
// Inline validation helpers
// ---------------------------------------------------------------------------

function showFormError(errorId, message) {
  const el = document.getElementById(errorId);
  if (el) {
    el.textContent = message;
    el.classList.remove('hidden');
  }
}

function clearFormErrors() {
  ['part-name-error', 'part-number-error', 'part-uom-error',
   'part-min-stock-error', 'part-current-stock-error'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = '';
      el.classList.add('hidden');
    }
  });
}

function showAdjustError(errorId, message) {
  const el = document.getElementById(errorId);
  if (el) {
    el.textContent = message;
    el.classList.remove('hidden');
  }
}

function clearAdjustErrors() {
  ['adjust-quantity-error', 'adjust-reason-error'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = '';
      el.classList.add('hidden');
    }
  });
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

/**
 * Format a transaction type enum value for display.
 * @param {string} type
 * @returns {string}
 */
function formatTxType(type) {
  const map = {
    receipt:    'Receipt',
    issue:      'Issue',
    adjustment: 'Adjustment',
  };
  return map[type] ?? type;
}

/**
 * Return Tailwind badge classes for a transaction type.
 * @param {string} type
 * @returns {string}
 */
function txTypeBadgeClass(type) {
  switch (type) {
    case 'receipt':    return 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400';
    case 'issue':      return 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400';
    case 'adjustment': return 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400';
    default:           return 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400';
  }
}

/**
 * Format an ISO date string to a human-readable local date/time.
 * @param {string|null} dateStr
 * @returns {string}
 */
function formatDate(dateStr) {
  if (!dateStr) return '—';
  try {
    return new Date(dateStr).toLocaleString(undefined, {
      year:   'numeric',
      month:  'short',
      day:    'numeric',
      hour:   '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dateStr;
  }
}
