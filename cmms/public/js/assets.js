/**
 * assets.js — Asset Management module
 *
 * Renders a paginated asset list with search/filter bar, a create/edit
 * slide-over form, a history tab showing work orders, and a file
 * attachment panel.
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
let activeFilters = { name: '', asset_code: '', category: '', location: '', status: '' };

/** @type {number|null} ID of the asset currently shown in the slide-over. */
let slideOverAssetId = null;

/** @type {'details'|'history'|'files'} Active tab in the slide-over. */
let activeTab = 'details';

/** @type {{ destroy: Function }|null} Active IntersectionObserver scroller instance. */
let infiniteScroller = null;

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Render the asset management page into the given container.
 *
 * @param {HTMLElement} container
 */
export default function render(container) {
  rootContainer = container;

  // Destroy any active infinite scroller from a previous render.
  if (infiniteScroller) {
    infiniteScroller.destroy();
    infiniteScroller = null;
  }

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
        <h1 class="text-2xl font-bold text-gray-900 dark:text-white">Assets</h1>
        ${can('create:asset') ? `
        <button
          id="btn-create-asset"
          type="button"
          class="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700
                 text-white text-sm font-medium rounded-md shadow-sm
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
                 transition-colors duration-150"
          aria-label="Create new asset"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/>
          </svg>
          New Asset
        </button>
        ` : ''}
      </div>

      <!-- Filter bar -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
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
          id="filter-code"
          type="search"
          placeholder="Search code…"
          value="${sanitize(activeFilters.asset_code)}"
          class="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          aria-label="Filter by asset code"
        />
        <input
          id="filter-category"
          type="search"
          placeholder="Category…"
          value="${sanitize(activeFilters.category)}"
          class="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          aria-label="Filter by category"
        />
        <input
          id="filter-location"
          type="search"
          placeholder="Location…"
          value="${sanitize(activeFilters.location)}"
          class="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          aria-label="Filter by location"
        />
        <select
          id="filter-status"
          class="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          aria-label="Filter by status"
        >
          <option value="">All statuses</option>
          <option value="active"            ${activeFilters.status === 'active'             ? 'selected' : ''}>Active</option>
          <option value="inactive"          ${activeFilters.status === 'inactive'           ? 'selected' : ''}>Inactive</option>
          <option value="under_maintenance" ${activeFilters.status === 'under_maintenance'  ? 'selected' : ''}>Under Maintenance</option>
        </select>
      </div>

      <!-- Asset table -->
      <div class="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
        <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700" role="grid" aria-label="Assets">
          <thead class="bg-gray-50 dark:bg-gray-800">
            <tr>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Name</th>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Code</th>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider hidden sm:table-cell">Category</th>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider hidden md:table-cell">Location</th>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Status</th>
              <th scope="col" class="px-4 py-3 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Actions</th>
            </tr>
          </thead>
          <tbody id="assets-tbody" class="bg-white dark:bg-gray-900 divide-y divide-gray-200 dark:divide-gray-700">
            <tr>
              <td colspan="6" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                Loading assets…
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Scroll sentinel: Intersection Observer triggers next-page load -->
      <div id="assets-scroll-sentinel" class="h-1" aria-hidden="true"></div>

      <!-- Pagination -->
      <div id="assets-pagination" class="mt-4 flex items-center justify-between" aria-label="Pagination">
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
      id="slideover-backdrop"
      class="hidden fixed inset-0 bg-black/40 z-30 transition-opacity duration-200"
      aria-hidden="true"
    ></div>

    <!-- Slide-over panel -->
    <aside
      id="asset-slideover"
      class="hidden fixed inset-y-0 right-0 w-full max-w-lg bg-white dark:bg-gray-900
             shadow-xl z-40 flex flex-col transform translate-x-full
             transition-transform duration-300 ease-in-out"
      role="dialog"
      aria-modal="true"
      aria-label="Asset details"
    >
      <!-- Slide-over header -->
      <div class="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700">
        <h2 id="slideover-title" class="text-lg font-semibold text-gray-900 dark:text-white">Asset</h2>
        <button
          id="btn-close-slideover"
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
      <div id="slideover-tabs" class="flex border-b border-gray-200 dark:border-gray-700 px-6">
        <button
          type="button"
          data-tab="details"
          class="tab-btn py-3 px-1 mr-6 text-sm font-medium border-b-2 border-blue-600 text-blue-600
                 dark:text-blue-400 dark:border-blue-400 focus:outline-none"
        >Details</button>
        <button
          type="button"
          data-tab="history"
          class="tab-btn py-3 px-1 mr-6 text-sm font-medium border-b-2 border-transparent
                 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200
                 focus:outline-none"
        >History</button>
        <button
          type="button"
          data-tab="files"
          class="tab-btn py-3 px-1 text-sm font-medium border-b-2 border-transparent
                 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200
                 focus:outline-none"
        >Files</button>
      </div>

      <!-- Slide-over body -->
      <div id="slideover-body" class="flex-1 overflow-y-auto px-6 py-4">
        <p class="text-gray-500 dark:text-gray-400 text-sm">Loading…</p>
      </div>

      <!-- Slide-over footer (action buttons) -->
      <div id="slideover-footer" class="px-6 py-4 border-t border-gray-200 dark:border-gray-700 flex gap-3 justify-end">
      </div>
    </aside>
  `;
}

// ---------------------------------------------------------------------------
// Filter bar wiring
// ---------------------------------------------------------------------------

function wireFilterBar() {
  const debouncedLoad = debounce(() => loadPage(1), 300);

  const nameInput     = document.getElementById('filter-name');
  const codeInput     = document.getElementById('filter-code');
  const categoryInput = document.getElementById('filter-category');
  const locationInput = document.getElementById('filter-location');
  const statusSelect  = document.getElementById('filter-status');

  if (nameInput) {
    nameInput.addEventListener('input', (e) => {
      activeFilters.name = e.target.value;
      debouncedLoad();
    });
  }

  if (codeInput) {
    codeInput.addEventListener('input', (e) => {
      activeFilters.asset_code = e.target.value;
      debouncedLoad();
    });
  }

  if (categoryInput) {
    categoryInput.addEventListener('input', (e) => {
      activeFilters.category = e.target.value;
      debouncedLoad();
    });
  }

  if (locationInput) {
    locationInput.addEventListener('input', (e) => {
      activeFilters.location = e.target.value;
      debouncedLoad();
    });
  }

  if (statusSelect) {
    statusSelect.addEventListener('change', (e) => {
      activeFilters.status = e.target.value;
      loadPage(1);
    });
  }
}

function wireCreateButton() {
  const btn = document.getElementById('btn-create-asset');
  if (btn) {
    btn.addEventListener('click', () => openSlideOver(null));
  }

  const prevBtn = document.getElementById('btn-prev-page');
  const nextBtn = document.getElementById('btn-next-page');

  if (prevBtn) prevBtn.addEventListener('click', () => loadPage(currentPage - 1));
  if (nextBtn) nextBtn.addEventListener('click', () => loadPage(currentPage + 1));
}

function wireSlideOverClose() {
  const closeBtn  = document.getElementById('btn-close-slideover');
  const backdrop  = document.getElementById('slideover-backdrop');

  if (closeBtn)  closeBtn.addEventListener('click', closeSlideOver);
  if (backdrop)  backdrop.addEventListener('click', closeSlideOver);

  // Tab switching
  document.getElementById('slideover-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    switchTab(btn.dataset.tab);
  });
}

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------

/**
 * Load a page of assets.
 *
 * @param {number}  page     - 1-indexed page number to fetch.
 * @param {boolean} [append] - When true, append rows instead of replacing them.
 */
async function loadPage(page, append = false) {
  currentPage = page;

  const tbody = document.getElementById('assets-tbody');
  if (!tbody) return;

  if (!append) {
    if (infiniteScroller) {
      infiniteScroller.destroy();
      infiniteScroller = null;
    }

    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">Loading…</td>
      </tr>
    `;
  }

  try {
    const params = { page, ...activeFilters };
    // Remove empty filter values
    Object.keys(params).forEach((k) => { if (!params[k]) delete params[k]; });

    const response = await api.get('/api/v1/assets', params);
    const assets   = response.data ?? [];
    totalPages     = response.last_page ?? 1;
    const total    = response.total ?? assets.length;
    const from     = response.from ?? 0;
    const to       = response.to ?? 0;

    if (append) {
      appendRows(assets);
    } else {
      renderTable(assets);
    }

    renderPagination(from, to, total);

    if (!append) {
      if (infiniteScroller) infiniteScroller.destroy();
      infiniteScroller = createInfiniteScroll({
        sentinelId: 'assets-scroll-sentinel',
        hasMore: () => currentPage < totalPages,
        onLoadMore: () => loadPage(currentPage + 1, true),
      });
    }
  } catch (err) {
    if (!append) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" class="px-4 py-8 text-center text-red-600 dark:text-red-400">
            Failed to load assets: ${sanitize(err.message)}
          </td>
        </tr>
      `;
    }
  }
}

// ---------------------------------------------------------------------------
// Table rendering
// ---------------------------------------------------------------------------

function renderTable(assets) {
  const tbody = document.getElementById('assets-tbody');
  if (!tbody) return;

  if (!assets.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
          No assets found.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = assets.map((asset) => `
    <tr class="hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors duration-100 cursor-pointer"
        data-action="view" data-asset-id="${sanitize(String(asset.id))}">
      <td class="px-4 py-3 text-sm text-gray-900 dark:text-white font-medium">
        ${sanitize(asset.name)}
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 font-mono">
        ${sanitize(asset.asset_code)}
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">
        ${sanitize(asset.category)}
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden md:table-cell">
        ${sanitize(asset.location)}
      </td>
      <td class="px-4 py-3 text-sm">
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${statusBadgeClass(asset.status)}">
          ${sanitize(formatStatus(asset.status))}
        </span>
      </td>
      <td class="px-4 py-3 text-sm text-right">
        <div class="flex items-center justify-end gap-2">
          <button
            type="button"
            class="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="view"
            data-asset-id="${sanitize(String(asset.id))}"
            aria-label="View ${sanitize(asset.name)}"
          >View</button>
          ${can('edit:asset') ? `
          <button
            type="button"
            class="text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="edit"
            data-asset-id="${sanitize(String(asset.id))}"
            aria-label="Edit ${sanitize(asset.name)}"
          >Edit</button>
          ` : ''}
          ${can('deactivate:asset') && asset.status !== 'inactive' ? `
          <button
            type="button"
            class="text-red-600 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="deactivate"
            data-asset-id="${sanitize(String(asset.id))}"
            data-asset-name="${sanitize(asset.name)}"
            aria-label="Deactivate ${sanitize(asset.name)}"
          >Deactivate</button>
          ` : ''}
        </div>
      </td>
    </tr>
  `).join('');

  // Wire row actions
  tbody.querySelectorAll('[data-action="view"]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = parseInt(el.dataset.assetId, 10);
      openSlideOver(id, 'details');
    });
  });

  tbody.querySelectorAll('[data-action="edit"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = parseInt(btn.dataset.assetId, 10);
      openSlideOver(id, 'details', true);
    });
  });

  tbody.querySelectorAll('[data-action="deactivate"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id   = parseInt(btn.dataset.assetId, 10);
      const name = btn.dataset.assetName;
      confirmDeactivate(id, name);
    });
  });
}

/**
 * Append additional asset rows to the existing table body.
 * Used by the Intersection Observer infinite scroll.
 *
 * @param {Array} assets
 */
function appendRows(assets) {
  const tbody = document.getElementById('assets-tbody');
  if (!tbody || !assets.length) return;

  const fragment = document.createDocumentFragment();

  assets.forEach((asset) => {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors duration-100 cursor-pointer';
    tr.dataset.action  = 'view';
    tr.dataset.assetId = String(asset.id);

    tr.innerHTML = `
      <td class="px-4 py-3 text-sm text-gray-900 dark:text-white font-medium">
        ${sanitize(asset.name)}
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 font-mono">
        ${sanitize(asset.asset_code)}
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">
        ${sanitize(asset.category)}
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 hidden md:table-cell">
        ${sanitize(asset.location)}
      </td>
      <td class="px-4 py-3 text-sm">
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${statusBadgeClass(asset.status)}">
          ${sanitize(formatStatus(asset.status))}
        </span>
      </td>
      <td class="px-4 py-3 text-sm text-right">
        <div class="flex items-center justify-end gap-2">
          <button type="button"
            class="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="view" data-asset-id="${sanitize(String(asset.id))}"
            aria-label="View ${sanitize(asset.name)}"
          >View</button>
          ${can('edit:asset') ? `
          <button type="button"
            class="text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="edit" data-asset-id="${sanitize(String(asset.id))}"
            aria-label="Edit ${sanitize(asset.name)}"
          >Edit</button>
          ` : ''}
          ${can('deactivate:asset') && asset.status !== 'inactive' ? `
          <button type="button"
            class="text-red-600 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="deactivate" data-asset-id="${sanitize(String(asset.id))}"
            data-asset-name="${sanitize(asset.name)}"
            aria-label="Deactivate ${sanitize(asset.name)}"
          >Deactivate</button>
          ` : ''}
        </div>
      </td>
    `;

    tr.addEventListener('click', (e) => {
      if (e.target.closest('[data-action="edit"]') || e.target.closest('[data-action="deactivate"]')) return;
      openSlideOver(asset.id, 'details');
    });

    const editBtn = tr.querySelector('[data-action="edit"]');
    if (editBtn) {
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openSlideOver(asset.id, 'details', true);
      });
    }

    const deactivateBtn = tr.querySelector('[data-action="deactivate"]');
    if (deactivateBtn) {
      deactivateBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        confirmDeactivate(asset.id, asset.name);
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
      ? `Showing ${from}–${to} of ${total} assets`
      : 'No assets found';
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
 * @param {number|null} assetId  null = create mode
 * @param {'details'|'history'|'files'} [tab]
 * @param {boolean} [editMode]
 */
async function openSlideOver(assetId, tab = 'details', editMode = false) {
  slideOverAssetId = assetId;
  activeTab        = tab;

  const panel    = document.getElementById('asset-slideover');
  const backdrop = document.getElementById('slideover-backdrop');
  const title    = document.getElementById('slideover-title');

  if (!panel) return;

  // Show panel
  panel.classList.remove('hidden');
  backdrop.classList.remove('hidden');
  requestAnimationFrame(() => {
    panel.classList.remove('translate-x-full');
    panel.classList.add('translate-x-0');
  });

  if (assetId === null) {
    // Create mode
    title.textContent = 'New Asset';
    document.getElementById('slideover-tabs').classList.add('hidden');
    renderDetailsForm(null, true);
    renderSlideOverFooter(null, true);
  } else {
    title.textContent = 'Asset';
    document.getElementById('slideover-tabs').classList.remove('hidden');
    updateTabHighlight(tab);

    if (editMode) {
      await loadAndRenderEdit(assetId);
    } else {
      await loadAndRenderTab(assetId, tab);
    }
  }
}

function closeSlideOver() {
  const panel    = document.getElementById('asset-slideover');
  const backdrop = document.getElementById('slideover-backdrop');

  if (!panel) return;

  panel.classList.add('translate-x-full');
  panel.classList.remove('translate-x-0');

  setTimeout(() => {
    panel.classList.add('hidden');
    backdrop.classList.add('hidden');
  }, 300);

  slideOverAssetId = null;
}

// ---------------------------------------------------------------------------
// Tab switching
// ---------------------------------------------------------------------------

function switchTab(tab) {
  activeTab = tab;
  updateTabHighlight(tab);

  if (slideOverAssetId !== null) {
    loadAndRenderTab(slideOverAssetId, tab);
  }
}

function updateTabHighlight(tab) {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const isActive = btn.dataset.tab === tab;
    btn.classList.toggle('border-blue-600',   isActive);
    btn.classList.toggle('text-blue-600',     isActive);
    btn.classList.toggle('dark:text-blue-400', isActive);
    btn.classList.toggle('dark:border-blue-400', isActive);
    btn.classList.toggle('border-transparent', !isActive);
    btn.classList.toggle('text-gray-500',     !isActive);
    btn.classList.toggle('dark:text-gray-400', !isActive);
  });
}

async function loadAndRenderTab(assetId, tab) {
  const body   = document.getElementById('slideover-body');
  const footer = document.getElementById('slideover-footer');
  if (!body) return;

  body.innerHTML = '<p class="text-sm text-gray-500 dark:text-gray-400">Loading…</p>';

  try {
    if (tab === 'details') {
      const res   = await api.get(`/api/v1/assets/${assetId}`);
      const asset = res.data ?? res;
      renderDetailsView(asset);
      renderSlideOverFooter(asset, false);
    } else if (tab === 'history') {
      const res     = await api.get(`/api/v1/assets/${assetId}/history`);
      const history = res.data ?? [];
      renderHistoryTab(history);
      if (footer) footer.innerHTML = '';
    } else if (tab === 'files') {
      const res   = await api.get(`/api/v1/assets/${assetId}`);
      const asset = res.data ?? res;
      renderFilesTab(asset.files ?? []);
      renderFilesFooter(assetId);
    }
  } catch (err) {
    body.innerHTML = `<p class="text-sm text-red-600 dark:text-red-400">Failed to load: ${sanitize(err.message)}</p>`;
  }
}

async function loadAndRenderEdit(assetId) {
  const body = document.getElementById('slideover-body');
  if (!body) return;

  body.innerHTML = '<p class="text-sm text-gray-500 dark:text-gray-400">Loading…</p>';

  try {
    const res   = await api.get(`/api/v1/assets/${assetId}`);
    const asset = res.data ?? res;
    renderDetailsForm(asset, false);
    renderSlideOverFooter(asset, false, true);
  } catch (err) {
    body.innerHTML = `<p class="text-sm text-red-600 dark:text-red-400">Failed to load: ${sanitize(err.message)}</p>`;
  }
}

// ---------------------------------------------------------------------------
// Details view (read-only)
// ---------------------------------------------------------------------------

function renderDetailsView(asset) {
  const body = document.getElementById('slideover-body');
  if (!body) return;

  body.innerHTML = `
    <dl class="space-y-4">
      ${detailRow('Name',        sanitize(asset.name))}
      ${detailRow('Asset Code',  `<span class="font-mono">${sanitize(asset.asset_code)}</span>`)}
      ${detailRow('Category',    sanitize(asset.category))}
      ${detailRow('Location',    sanitize(asset.location))}
      ${detailRow('Status',      `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${statusBadgeClass(asset.status)}">${sanitize(formatStatus(asset.status))}</span>`)}
      ${asset.description ? detailRow('Description', `<p class="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap">${sanitize(asset.description)}</p>`) : ''}
      ${asset.created_by ? detailRow('Created By', sanitize(asset.created_by?.name ?? String(asset.created_by))) : ''}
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
// Details form (create / edit)
// ---------------------------------------------------------------------------

function renderDetailsForm(asset, isCreate) {
  const body = document.getElementById('slideover-body');
  if (!body) return;

  body.innerHTML = `
    <form id="asset-form" novalidate class="space-y-4">
      <!-- Name -->
      <div>
        <label for="asset-name" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Name <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="text" id="asset-name" name="name" required aria-required="true"
          aria-describedby="asset-name-error"
          value="${sanitize(asset?.name ?? '')}"
          maxlength="255"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="e.g. Air Compressor Unit 1"
        />
        <p id="asset-name-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Asset Code -->
      <div>
        <label for="asset-code" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Asset Code <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="text" id="asset-code" name="asset_code" required aria-required="true"
          aria-describedby="asset-code-error"
          value="${sanitize(asset?.asset_code ?? '')}"
          maxlength="100"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white font-mono
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="e.g. AC-001"
        />
        <p id="asset-code-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Category -->
      <div>
        <label for="asset-category" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Category <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="text" id="asset-category" name="category" required aria-required="true"
          aria-describedby="asset-category-error"
          value="${sanitize(asset?.category ?? '')}"
          maxlength="100"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="e.g. HVAC, Electrical, Mechanical"
        />
        <p id="asset-category-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Location -->
      <div>
        <label for="asset-location" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Location <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="text" id="asset-location" name="location" required aria-required="true"
          aria-describedby="asset-location-error"
          value="${sanitize(asset?.location ?? '')}"
          maxlength="255"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="e.g. Building A, Floor 2"
        />
        <p id="asset-location-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Status -->
      <div>
        <label for="asset-status" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Status <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <select
          id="asset-status" name="status" required aria-required="true"
          aria-describedby="asset-status-error"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        >
          <option value="" disabled ${!asset ? 'selected' : ''}>Select status…</option>
          <option value="active"            ${asset?.status === 'active'             ? 'selected' : ''}>Active</option>
          <option value="inactive"          ${asset?.status === 'inactive'           ? 'selected' : ''}>Inactive</option>
          <option value="under_maintenance" ${asset?.status === 'under_maintenance'  ? 'selected' : ''}>Under Maintenance</option>
        </select>
        <p id="asset-status-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Description -->
      <div>
        <label for="asset-description" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Description
        </label>
        <textarea
          id="asset-description" name="description"
          rows="4"
          maxlength="5000"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm text-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 resize-y"
          placeholder="Optional description or notes…"
        >${sanitize(asset?.description ?? '')}</textarea>
      </div>
    </form>
  `;
}

// ---------------------------------------------------------------------------
// Slide-over footer buttons
// ---------------------------------------------------------------------------

function renderSlideOverFooter(asset, isCreate, isEdit = false) {
  const footer = document.getElementById('slideover-footer');
  if (!footer) return;

  if (isCreate || isEdit) {
    footer.innerHTML = `
      <button
        type="button"
        id="btn-cancel-form"
        class="px-4 py-2 text-sm font-medium rounded-md border border-gray-300 dark:border-gray-600
               text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800
               hover:bg-gray-50 dark:hover:bg-gray-700
               focus:outline-none focus:ring-2 focus:ring-blue-500
               transition-colors duration-150"
      >Cancel</button>
      <button
        type="button"
        id="btn-save-asset"
        class="px-4 py-2 text-sm font-medium rounded-md bg-blue-600 hover:bg-blue-700
               text-white shadow-sm
               focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
               transition-colors duration-150"
      >${isCreate ? 'Create Asset' : 'Save Changes'}</button>
    `;

    document.getElementById('btn-cancel-form')?.addEventListener('click', () => {
      if (isCreate) {
        closeSlideOver();
      } else {
        // Return to view mode
        loadAndRenderTab(asset.id, 'details');
        renderSlideOverFooter(asset, false, false);
      }
    });

    document.getElementById('btn-save-asset')?.addEventListener('click', () => {
      handleFormSubmit(asset?.id ?? null, isCreate);
    });
  } else {
    // View mode footer
    const editBtn = can('edit:asset') ? `
      <button
        type="button"
        id="btn-edit-asset"
        class="px-4 py-2 text-sm font-medium rounded-md bg-indigo-600 hover:bg-indigo-700
               text-white shadow-sm
               focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2
               transition-colors duration-150"
      >Edit</button>
    ` : '';

    const deactivateBtn = (can('deactivate:asset') && asset && asset.status !== 'inactive') ? `
      <button
        type="button"
        id="btn-deactivate-asset"
        class="px-4 py-2 text-sm font-medium rounded-md bg-red-600 hover:bg-red-700
               text-white shadow-sm
               focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2
               transition-colors duration-150"
      >Deactivate</button>
    ` : '';

    footer.innerHTML = editBtn + deactivateBtn;

    document.getElementById('btn-edit-asset')?.addEventListener('click', () => {
      loadAndRenderEdit(asset.id);
    });

    document.getElementById('btn-deactivate-asset')?.addEventListener('click', () => {
      confirmDeactivate(asset.id, asset.name);
    });
  }
}

// ---------------------------------------------------------------------------
// History tab
// ---------------------------------------------------------------------------

function renderHistoryTab(history) {
  const body = document.getElementById('slideover-body');
  if (!body) return;

  if (!history.length) {
    body.innerHTML = '<p class="text-sm text-gray-500 dark:text-gray-400">No work order history found.</p>';
    return;
  }

  body.innerHTML = `
    <ul class="space-y-3" role="list">
      ${history.map((wo) => `
        <li class="p-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="text-sm font-medium text-gray-900 dark:text-white truncate">${sanitize(wo.title)}</p>
              <p class="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                ${sanitize(formatWoType(wo.type))} &middot;
                Assigned to ${sanitize(wo.assigned_to?.name ?? 'Unassigned')}
              </p>
            </div>
            <div class="flex flex-col items-end gap-1 shrink-0">
              <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${woStatusBadgeClass(wo.status)}">
                ${sanitize(formatWoStatus(wo.status))}
              </span>
              <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${woPriorityBadgeClass(wo.priority)}">
                ${sanitize(formatPriority(wo.priority))}
              </span>
            </div>
          </div>
          <p class="text-xs text-gray-400 dark:text-gray-500 mt-1">
            ${sanitize(formatDate(wo.created_at))}
          </p>
        </li>
      `).join('')}
    </ul>
  `;
}

// ---------------------------------------------------------------------------
// Files tab
// ---------------------------------------------------------------------------

function renderFilesTab(files) {
  const body = document.getElementById('slideover-body');
  if (!body) return;

  if (!files.length) {
    body.innerHTML = '<p class="text-sm text-gray-500 dark:text-gray-400">No files attached.</p>';
    return;
  }

  body.innerHTML = `
    <ul class="space-y-2" role="list">
      ${files.map((file) => {
        const isImage = file.mime_type && file.mime_type.startsWith('image/');
        const downloadUrl = `/api/v1/files/${sanitize(String(file.id))}/download`;

        // For image files: render a lazy-loaded thumbnail with srcset for HiDPI displays.
        // srcset uses the same download URL at 1x and 2x descriptors; a future
        // image-resizing endpoint can replace these with properly sized variants.
        const thumbnailHtml = isImage ? `
          <img
            src="${downloadUrl}"
            srcset="${downloadUrl} 1x, ${downloadUrl} 2x"
            alt="${sanitize(file.original_name)}"
            loading="lazy"
            width="48"
            height="48"
            class="w-12 h-12 rounded object-cover border border-gray-200 dark:border-gray-700 shrink-0"
          />
        ` : `
          <svg class="w-5 h-5 text-gray-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
              d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"/>
          </svg>
        `;

        return `
          <li class="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-gray-700">
            <div class="flex items-center gap-3 min-w-0">
              ${thumbnailHtml}
              <div class="min-w-0">
                <p class="text-sm font-medium text-gray-900 dark:text-white truncate">${sanitize(file.original_name)}</p>
                <p class="text-xs text-gray-500 dark:text-gray-400">${sanitize(formatFileSize(file.size_bytes))}</p>
              </div>
            </div>
            <a
              href="${downloadUrl}"
              class="ml-3 shrink-0 text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300
                     text-xs font-medium focus:outline-none focus:underline"
              aria-label="Download ${sanitize(file.original_name)}"
            >Download</a>
          </li>
        `;
      }).join('')}
    </ul>
  `;
}

function renderFilesFooter(assetId) {
  const footer = document.getElementById('slideover-footer');
  if (!footer) return;

  if (!can('edit:asset')) {
    footer.innerHTML = '';
    return;
  }

  footer.innerHTML = `
    <label
      for="file-upload-input"
      class="cursor-pointer inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md
             bg-blue-600 hover:bg-blue-700 text-white shadow-sm
             focus-within:ring-2 focus-within:ring-blue-500 focus-within:ring-offset-2
             transition-colors duration-150"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
          d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/>
      </svg>
      Attach File
      <input
        id="file-upload-input"
        type="file"
        class="sr-only"
        accept=".jpg,.jpeg,.png,.gif,.pdf,.docx"
        aria-label="Attach file to asset"
      />
    </label>
  `;

  document.getElementById('file-upload-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('file', file);

    try {
      const response = await fetch(`/api/v1/assets/${assetId}/files`, {
        method: 'POST',
        headers: { 'X-XSRF-TOKEN': getCsrfToken() },
        credentials: 'same-origin',
        body: formData,
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.message ?? `Upload failed (${response.status})`);
      }

      showToast('File attached successfully.', 'success');
      // Reload files tab
      loadAndRenderTab(assetId, 'files');
    } catch (err) {
      showToast(`Upload failed: ${err.message}`, 'error');
    }

    // Reset input so the same file can be re-selected
    e.target.value = '';
  });
}

/** Read the XSRF-TOKEN cookie (mirrors api.js). */
function getCsrfToken() {
  const match = document.cookie.split('; ').find((r) => r.startsWith('XSRF-TOKEN='));
  if (!match) return '';
  return decodeURIComponent(match.split('=').slice(1).join('='));
}

// ---------------------------------------------------------------------------
// Form submission
// ---------------------------------------------------------------------------

async function handleFormSubmit(assetId, isCreate) {
  if (!validateAssetForm()) return;

  const payload = {
    name:        document.getElementById('asset-name')?.value.trim(),
    asset_code:  document.getElementById('asset-code')?.value.trim(),
    category:    document.getElementById('asset-category')?.value.trim(),
    location:    document.getElementById('asset-location')?.value.trim(),
    status:      document.getElementById('asset-status')?.value,
    description: document.getElementById('asset-description')?.value.trim() || null,
  };

  const saveBtn = document.getElementById('btn-save-asset');
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
  }

  try {
    if (isCreate) {
      await api.post('/api/v1/assets', payload);
      showToast('Asset created successfully.', 'success');
      closeSlideOver();
    } else {
      await api.put(`/api/v1/assets/${assetId}`, payload);
      showToast('Asset updated successfully.', 'success');
      // Return to view mode
      const res   = await api.get(`/api/v1/assets/${assetId}`);
      const asset = res.data ?? res;
      renderDetailsView(asset);
      renderSlideOverFooter(asset, false, false);
    }

    loadPage(currentPage);
  } catch (err) {
    showToast(`Failed to save asset: ${err.message}`, 'error');
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = isCreate ? 'Create Asset' : 'Save Changes';
    }
  }
}

// ---------------------------------------------------------------------------
// Form validation
// ---------------------------------------------------------------------------

function validateAssetForm() {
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

  const name     = document.getElementById('asset-name')?.value.trim()     ?? '';
  const code     = document.getElementById('asset-code')?.value.trim()     ?? '';
  const category = document.getElementById('asset-category')?.value.trim() ?? '';
  const location = document.getElementById('asset-location')?.value.trim() ?? '';
  const status   = document.getElementById('asset-status')?.value          ?? '';

  setError('asset-name',     'asset-name-error',     name     ? null : 'Name is required.');
  setError('asset-code',     'asset-code-error',     code     ? null : 'Asset code is required.');
  setError('asset-category', 'asset-category-error', category ? null : 'Category is required.');
  setError('asset-location', 'asset-location-error', location ? null : 'Location is required.');
  setError('asset-status',   'asset-status-error',   status   ? null : 'Status is required.');

  return valid;
}

// ---------------------------------------------------------------------------
// Deactivate confirmation
// ---------------------------------------------------------------------------

function confirmDeactivate(assetId, assetName) {
  // Use native confirm as showModal is a stub until task 15.4
  if (!window.confirm(`Deactivate asset "${assetName}"? This will set its status to inactive.`)) {
    return;
  }
  deactivateAsset(assetId, assetName);
}

async function deactivateAsset(assetId, assetName) {
  try {
    await api.patch(`/api/v1/assets/${assetId}/deactivate`);
    showToast(`${assetName} has been deactivated.`, 'success');
    closeSlideOver();
    loadPage(currentPage);
  } catch (err) {
    showToast(`Failed to deactivate: ${err.message}`, 'error');
  }
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function formatStatus(status) {
  const labels = {
    active:            'Active',
    inactive:          'Inactive',
    under_maintenance: 'Under Maintenance',
  };
  return labels[status] ?? status;
}

function statusBadgeClass(status) {
  switch (status) {
    case 'active':            return 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400';
    case 'inactive':          return 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400';
    case 'under_maintenance': return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400';
    default:                  return 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400';
  }
}

function formatWoStatus(status) {
  const labels = {
    open:          'Open',
    in_progress:   'In Progress',
    pending_parts: 'Pending Parts',
    completed:     'Completed',
    closed:        'Closed',
  };
  return labels[status] ?? status;
}

function woStatusBadgeClass(status) {
  switch (status) {
    case 'open':          return 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400';
    case 'in_progress':   return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400';
    case 'pending_parts': return 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400';
    case 'completed':     return 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400';
    case 'closed':        return 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400';
    default:              return 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400';
  }
}

function formatPriority(priority) {
  const labels = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' };
  return labels[priority] ?? priority;
}

function woPriorityBadgeClass(priority) {
  switch (priority) {
    case 'critical': return 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400';
    case 'high':     return 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400';
    case 'medium':   return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400';
    case 'low':      return 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400';
    default:         return 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400';
  }
}

function formatWoType(type) {
  const labels = { corrective: 'Corrective', preventive: 'Preventive', inspection: 'Inspection' };
  return labels[type] ?? type;
}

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

function formatFileSize(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit++;
  }
  return `${size.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}
