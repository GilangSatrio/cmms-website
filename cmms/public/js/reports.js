/**
 * reports.js — Reporting and Analytics module
 *
 * Renders the reports page with:
 *  - Report type selector (5 report types)
 *  - Filter form: date range, asset selector, technician selector, WO type
 *  - Generate Report button
 *  - Results table with sortable columns
 *  - MTTR / MTBF metrics panel (for asset-related reports)
 *  - Export to PDF button
 *  - Loading, empty, and error states
 *
 * Role-gated: only Supervisor and Administrator can access.
 *
 * Imports:
 *   api      — from api.js
 *   can      — from app.js
 *   sanitize, showToast — from ui.js
 */

import { api } from './api.js';
import { can } from './app.js';
import { sanitize, showToast } from './ui.js';

// ---------------------------------------------------------------------------
// Report type definitions
// ---------------------------------------------------------------------------

/**
 * @typedef {{ key: string, label: string, endpoint: string, columns: ColumnDef[] }} ReportType
 * @typedef {{ key: string, label: string, sortable?: boolean }} ColumnDef
 */

/** @type {ReportType[]} */
const REPORT_TYPES = [
  {
    key: 'work-orders',
    label: 'Work Order Summary',
    endpoint: '/api/v1/reports/work-orders',
    columns: [
      { key: 'id',              label: 'ID',           sortable: true },
      { key: 'title',           label: 'Title',        sortable: true },
      { key: 'asset_name',      label: 'Asset',        sortable: true },
      { key: 'type',            label: 'Type',         sortable: true },
      { key: 'priority',        label: 'Priority',     sortable: true },
      { key: 'status',          label: 'Status',       sortable: true },
      { key: 'assigned_to',     label: 'Technician',   sortable: true },
      { key: 'due_date',        label: 'Due Date',     sortable: true },
      { key: 'completed_at',    label: 'Completed At', sortable: true },
      { key: 'labor_hours',     label: 'Labor Hours',  sortable: true },
    ],
    showMttrMtbf: false,
  },
  {
    key: 'asset-history',
    label: 'Asset Maintenance History',
    endpoint: '/api/v1/reports/asset-history',
    columns: [
      { key: 'asset_name',   label: 'Asset',        sortable: true },
      { key: 'asset_code',   label: 'Code',         sortable: true },
      { key: 'wo_count',     label: 'WO Count',     sortable: true },
      { key: 'total_hours',  label: 'Total Hours',  sortable: true },
      { key: 'mttr',         label: 'MTTR (hrs)',   sortable: true },
      { key: 'mtbf',         label: 'MTBF (days)',  sortable: true },
      { key: 'last_service', label: 'Last Service', sortable: true },
    ],
    showMttrMtbf: true,
  },
  {
    key: 'pm-compliance',
    label: 'PM Compliance Rate',
    endpoint: '/api/v1/reports/pm-compliance',
    columns: [
      { key: 'schedule_name',    label: 'Schedule',       sortable: true },
      { key: 'asset_name',       label: 'Asset',          sortable: true },
      { key: 'frequency',        label: 'Frequency',      sortable: true },
      { key: 'scheduled_count',  label: 'Scheduled',      sortable: true },
      { key: 'completed_count',  label: 'Completed',      sortable: true },
      { key: 'compliance_rate',  label: 'Compliance %',   sortable: true },
      { key: 'overdue_count',    label: 'Overdue',        sortable: true },
    ],
    showMttrMtbf: false,
  },
  {
    key: 'inventory',
    label: 'Inventory Consumption',
    endpoint: '/api/v1/reports/inventory',
    columns: [
      { key: 'part_name',       label: 'Part',           sortable: true },
      { key: 'part_number',     label: 'Part Number',    sortable: true },
      { key: 'total_issued',    label: 'Total Issued',   sortable: true },
      { key: 'total_received',  label: 'Total Received', sortable: true },
      { key: 'net_change',      label: 'Net Change',     sortable: true },
      { key: 'current_stock',   label: 'Current Stock',  sortable: true },
      { key: 'unit',            label: 'Unit',           sortable: false },
    ],
    showMttrMtbf: false,
  },
  {
    key: 'technician-performance',
    label: 'Technician Performance',
    endpoint: '/api/v1/reports/technician-performance',
    columns: [
      { key: 'technician_name', label: 'Technician',      sortable: true },
      { key: 'assigned_count',  label: 'Assigned',        sortable: true },
      { key: 'completed_count', label: 'Completed',       sortable: true },
      { key: 'overdue_count',   label: 'Overdue',         sortable: true },
      { key: 'avg_labor_hours', label: 'Avg Labor (hrs)', sortable: true },
      { key: 'completion_rate', label: 'Completion %',    sortable: true },
    ],
    showMttrMtbf: false,
  },
];

// ---------------------------------------------------------------------------
// Module-level state
// ---------------------------------------------------------------------------

/** @type {HTMLElement|null} Root container. */
let rootContainer = null;

/** @type {string} Currently selected report type key. */
let activeReportType = 'work-orders';

/** @type {any[]} Last fetched result rows (used for client-side sort). */
let reportData = [];

/** @type {string} Column key currently sorted on. */
let sortColumn = '';

/** @type {'asc'|'desc'} Current sort direction. */
let sortDirection = 'asc';

/** @type {boolean} Whether a fetch is in flight. */
let isLoading = false;

/** @type {{ assets: any[], technicians: any[] }} Dropdown option caches. */
const dropdownCache = { assets: [], technicians: [] };

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Render the reports page into the given container.
 * Exported as both `init` (named) and default for router compatibility.
 *
 * @param {HTMLElement} container
 * @param {Record<string, string>} [_params]
 */
export async function init(container, _params = {}) {
  const target = container
    ?? document.getElementById('main-content')
    ?? document.getElementById('app-content');

  if (!target) {
    console.error('[reports] No container element found');
    return;
  }

  // Role gate — only Supervisor / Administrator
  if (!can('view:reports')) {
    target.innerHTML = `
      <div class="flex flex-col items-center justify-center min-h-[40vh] text-center p-8">
        <svg class="w-16 h-16 text-gray-300 dark:text-gray-600 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"
                d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/>
        </svg>
        <h2 class="text-xl font-semibold text-gray-700 dark:text-gray-300 mb-2">Access Denied</h2>
        <p class="text-gray-500 dark:text-gray-400">You do not have permission to view reports.</p>
      </div>
    `;
    return;
  }

  rootContainer = target;

  // Reset state on each navigation
  reportData    = [];
  sortColumn    = '';
  sortDirection = 'asc';
  isLoading     = false;

  target.innerHTML = buildPageShell();

  // Populate dropdowns and wire events in parallel
  await Promise.all([
    populateAssetDropdown(),
    populateTechnicianDropdown(),
  ]);

  wireReportTypeSelector();
  wireFilterForm();
  wireExportButton();
}

export default init;

// ---------------------------------------------------------------------------
// Page shell HTML
// ---------------------------------------------------------------------------

function buildPageShell() {
  const typeOptions = REPORT_TYPES.map((rt) => `
    <option value="${sanitize(rt.key)}" ${rt.key === activeReportType ? 'selected' : ''}>
      ${sanitize(rt.label)}
    </option>
  `).join('');

  return `
    <div class="p-4 sm:p-6 lg:p-8">

      <!-- Page header -->
      <div class="mb-6">
        <h1 class="text-2xl font-bold text-gray-900 dark:text-white">Reports &amp; Analytics</h1>
        <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
          Generate maintenance reports and export to PDF.
        </p>
      </div>

      <!-- Report configuration card -->
      <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-6 mb-6">

        <!-- Report type selector -->
        <div class="mb-5">
          <label for="report-type-select"
                 class="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
            Report Type
          </label>
          <select
            id="report-type-select"
            class="w-full sm:w-auto min-w-[16rem] px-3 py-2 border border-gray-300 dark:border-gray-600
                   rounded-md shadow-sm text-sm bg-white dark:bg-gray-700
                   text-gray-900 dark:text-white
                   focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            aria-label="Select report type"
          >
            ${typeOptions}
          </select>
        </div>

        <!-- Filter form -->
        <form id="report-filter-form" novalidate>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">

            <!-- Date range: start -->
            <div>
              <label for="filter-date-from"
                     class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                From Date
              </label>
              <input
                type="date"
                id="filter-date-from"
                name="date_from"
                class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm
                       text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                       focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                aria-label="Start date"
              />
            </div>

            <!-- Date range: end -->
            <div>
              <label for="filter-date-to"
                     class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                To Date
              </label>
              <input
                type="date"
                id="filter-date-to"
                name="date_to"
                class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm
                       text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                       focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                aria-label="End date"
              />
            </div>

            <!-- Asset selector -->
            <div>
              <label for="filter-asset"
                     class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Asset
              </label>
              <select
                id="filter-asset"
                name="asset_id"
                class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm
                       text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                       focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                aria-label="Filter by asset"
              >
                <option value="">All assets</option>
                <!-- Populated by populateAssetDropdown() -->
              </select>
            </div>

            <!-- Technician selector -->
            <div>
              <label for="filter-technician"
                     class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Technician
              </label>
              <select
                id="filter-technician"
                name="technician_id"
                class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm
                       text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                       focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                aria-label="Filter by technician"
              >
                <option value="">All technicians</option>
                <!-- Populated by populateTechnicianDropdown() -->
              </select>
            </div>

            <!-- WO type selector -->
            <div>
              <label for="filter-wo-type"
                     class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Work Order Type
              </label>
              <select
                id="filter-wo-type"
                name="wo_type"
                class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm
                       text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                       focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                aria-label="Filter by work order type"
              >
                <option value="">All types</option>
                <option value="corrective">Corrective</option>
                <option value="preventive">Preventive</option>
                <option value="inspection">Inspection</option>
              </select>
            </div>

          </div>

          <!-- Action buttons -->
          <div class="flex flex-wrap items-center gap-3">
            <button
              id="btn-generate"
              type="submit"
              class="inline-flex items-center gap-2 px-5 py-2 bg-blue-600 hover:bg-blue-700
                     text-white text-sm font-medium rounded-md shadow-sm
                     focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
                     disabled:opacity-50 disabled:cursor-not-allowed
                     transition-colors duration-150"
              aria-label="Generate report"
            >
              <!-- Chart icon -->
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                      d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0
                         012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0
                         012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"/>
              </svg>
              Generate Report
            </button>

            <button
              id="btn-export-pdf"
              type="button"
              class="inline-flex items-center gap-2 px-5 py-2
                     border border-gray-300 dark:border-gray-600
                     text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800
                     hover:bg-gray-50 dark:hover:bg-gray-700
                     text-sm font-medium rounded-md shadow-sm
                     focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
                     disabled:opacity-50 disabled:cursor-not-allowed
                     transition-colors duration-150"
              disabled
              aria-label="Export report to PDF"
            >
              <!-- Download icon -->
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                      d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0
                         01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
              </svg>
              Export to PDF
            </button>
          </div>
        </form>
      </div>

      <!-- MTTR / MTBF metrics panel (shown only for asset-related reports) -->
      <div id="metrics-panel" class="hidden mb-6">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-5">
            <p class="text-sm font-medium text-gray-600 dark:text-gray-400">
              Mean Time To Repair (MTTR)
            </p>
            <p id="metric-mttr"
               class="mt-2 text-3xl font-bold text-blue-600 dark:text-blue-400">—</p>
            <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">Average hours to complete a repair</p>
          </div>
          <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-5">
            <p class="text-sm font-medium text-gray-600 dark:text-gray-400">
              Mean Time Between Failures (MTBF)
            </p>
            <p id="metric-mtbf"
               class="mt-2 text-3xl font-bold text-green-600 dark:text-green-400">—</p>
            <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">Average days between failure events</p>
          </div>
        </div>
      </div>

      <!-- Results area -->
      <div id="report-results">
        <!-- Populated by renderResults() -->
        <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-12 text-center">
          <svg class="mx-auto w-12 h-12 text-gray-300 dark:text-gray-600 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"
                  d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0
                     01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
          </svg>
          <p class="text-gray-500 dark:text-gray-400 text-sm">
            Select a report type and filters, then click <strong>Generate Report</strong>.
          </p>
        </div>
      </div>

    </div>
  `;
}

// ---------------------------------------------------------------------------
// Dropdown population
// ---------------------------------------------------------------------------

/**
 * Fetch assets from the API and populate the asset filter dropdown.
 */
async function populateAssetDropdown() {
  const select = document.getElementById('filter-asset');
  if (!select) return;

  try {
    // Use cached data if available
    if (dropdownCache.assets.length === 0) {
      const res = await api.get('/api/v1/assets', { per_page: 500 });
      dropdownCache.assets = res.data ?? res ?? [];
    }

    const options = dropdownCache.assets.map((asset) =>
      `<option value="${sanitize(String(asset.id))}">${sanitize(asset.name)} (${sanitize(asset.asset_code)})</option>`
    ).join('');

    select.innerHTML = `<option value="">All assets</option>${options}`;
  } catch (err) {
    console.warn('[reports] Failed to load assets for dropdown:', err.message);
    // Leave the "All assets" default option in place
  }
}

/**
 * Fetch users from the API and populate the technician filter dropdown.
 */
async function populateTechnicianDropdown() {
  const select = document.getElementById('filter-technician');
  if (!select) return;

  try {
    if (dropdownCache.technicians.length === 0) {
      const res = await api.get('/api/v1/users', { per_page: 500 });
      dropdownCache.technicians = (res.data ?? res ?? []).filter(
        (u) => u.role === 'technician' || u.role === 'supervisor'
      );
    }

    const options = dropdownCache.technicians.map((user) =>
      `<option value="${sanitize(String(user.id))}">${sanitize(user.name)}</option>`
    ).join('');

    select.innerHTML = `<option value="">All technicians</option>${options}`;
  } catch (err) {
    console.warn('[reports] Failed to load technicians for dropdown:', err.message);
  }
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------

/**
 * Wire the report type selector to update the active type and reset results.
 */
function wireReportTypeSelector() {
  const select = document.getElementById('report-type-select');
  if (!select) return;

  select.addEventListener('change', (e) => {
    activeReportType = e.target.value;
    reportData       = [];
    sortColumn       = '';
    sortDirection    = 'asc';

    // Reset results area to the initial prompt
    const resultsEl = document.getElementById('report-results');
    if (resultsEl) {
      resultsEl.innerHTML = `
        <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-12 text-center">
          <svg class="mx-auto w-12 h-12 text-gray-300 dark:text-gray-600 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"
                  d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0
                     01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
          </svg>
          <p class="text-gray-500 dark:text-gray-400 text-sm">
            Select a report type and filters, then click <strong>Generate Report</strong>.
          </p>
        </div>
      `;
    }

    // Hide metrics panel when switching types
    const metricsPanel = document.getElementById('metrics-panel');
    if (metricsPanel) metricsPanel.classList.add('hidden');

    // Disable export button until a new report is generated
    const exportBtn = document.getElementById('btn-export-pdf');
    if (exportBtn) exportBtn.disabled = true;
  });
}

/**
 * Wire the filter form submit to trigger report generation.
 */
function wireFilterForm() {
  const form = document.getElementById('report-filter-form');
  if (!form) return;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    generateReport();
  });
}

/**
 * Wire the Export to PDF button.
 */
function wireExportButton() {
  const btn = document.getElementById('btn-export-pdf');
  if (!btn) return;

  btn.addEventListener('click', exportToPdf);
}

// ---------------------------------------------------------------------------
// Filter helpers
// ---------------------------------------------------------------------------

/**
 * Read the current filter values from the form.
 * @returns {Record<string, string>}
 */
function getFilterParams() {
  const params = {};

  const dateFrom = document.getElementById('filter-date-from');
  const dateTo   = document.getElementById('filter-date-to');
  const asset    = document.getElementById('filter-asset');
  const tech     = document.getElementById('filter-technician');
  const woType   = document.getElementById('filter-wo-type');

  if (dateFrom?.value) params.date_from      = dateFrom.value;
  if (dateTo?.value)   params.date_to        = dateTo.value;
  if (asset?.value)    params.asset_id       = asset.value;
  if (tech?.value)     params.technician_id  = tech.value;
  if (woType?.value)   params.type           = woType.value;

  return params;
}

// ---------------------------------------------------------------------------
// Report generation
// ---------------------------------------------------------------------------

/**
 * Fetch report data from the API and render the results table.
 */
async function generateReport() {
  if (isLoading) return;

  const reportType = REPORT_TYPES.find((rt) => rt.key === activeReportType);
  if (!reportType) return;

  const generateBtn = document.getElementById('btn-generate');
  const exportBtn   = document.getElementById('btn-export-pdf');
  const resultsEl   = document.getElementById('report-results');

  // Set loading state
  isLoading = true;
  if (generateBtn) {
    generateBtn.disabled = true;
    generateBtn.innerHTML = `
      <svg class="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24" aria-hidden="true">
        <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
        <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
      </svg>
      Generating…
    `;
  }
  if (exportBtn) exportBtn.disabled = true;

  // Show loading state in results area
  if (resultsEl) {
    resultsEl.innerHTML = `
      <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-12 text-center">
        <svg class="animate-spin mx-auto w-10 h-10 text-blue-500 mb-4" fill="none" viewBox="0 0 24 24" aria-hidden="true">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
          <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
        </svg>
        <p class="text-gray-500 dark:text-gray-400 text-sm">Generating report…</p>
      </div>
    `;
  }

  try {
    const params   = getFilterParams();
    const response = await api.get(reportType.endpoint, params);

    // Normalise response — API may return { data: [...] } or a plain array
    const rows    = response.data ?? response ?? [];
    const metrics = response.metrics ?? null;

    reportData    = Array.isArray(rows) ? rows : [];
    sortColumn    = '';
    sortDirection = 'asc';

    renderResults(reportType, reportData);
    renderMetrics(reportType, metrics);

    // Enable export button now that we have data
    if (exportBtn) exportBtn.disabled = reportData.length === 0;

  } catch (err) {
    console.error('[reports] Failed to generate report:', err);
    reportData = [];

    if (resultsEl) {
      resultsEl.innerHTML = `
        <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-12 text-center">
          <svg class="mx-auto w-12 h-12 text-red-400 dark:text-red-500 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"
                  d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>
          </svg>
          <p class="text-red-600 dark:text-red-400 font-medium mb-1">Failed to generate report</p>
          <p class="text-gray-500 dark:text-gray-400 text-sm">${sanitize(err.message)}</p>
        </div>
      `;
    }

    showToast('Failed to generate report: ' + err.message, 'error');
  } finally {
    isLoading = false;

    if (generateBtn) {
      generateBtn.disabled = false;
      generateBtn.innerHTML = `
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0
                   012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0
                   012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"/>
        </svg>
        Generate Report
      `;
    }
  }
}

// ---------------------------------------------------------------------------
// Results rendering
// ---------------------------------------------------------------------------

/**
 * Render the results table into #report-results.
 *
 * @param {ReportType} reportType
 * @param {any[]} rows
 */
function renderResults(reportType, rows) {
  const resultsEl = document.getElementById('report-results');
  if (!resultsEl) return;

  if (!rows.length) {
    resultsEl.innerHTML = `
      <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-12 text-center">
        <svg class="mx-auto w-12 h-12 text-gray-300 dark:text-gray-600 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"
                d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0
                   01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
        </svg>
        <p class="text-gray-500 dark:text-gray-400 font-medium">No results found</p>
        <p class="text-gray-400 dark:text-gray-500 text-sm mt-1">
          Try adjusting your filters or date range.
        </p>
      </div>
    `;
    return;
  }

  const tableHtml = buildTable(reportType, rows);

  resultsEl.innerHTML = `
    <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
      <!-- Table header with row count -->
      <div class="px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
        <h2 class="text-base font-semibold text-gray-900 dark:text-white">
          ${sanitize(reportType.label)}
        </h2>
        <span class="text-sm text-gray-500 dark:text-gray-400">
          ${sanitize(String(rows.length))} record${rows.length !== 1 ? 's' : ''}
        </span>
      </div>
      <!-- Scrollable table -->
      <div class="overflow-x-auto">
        ${tableHtml}
      </div>
    </div>
  `;

  // Wire sortable column headers
  wireSortableHeaders(reportType);
}

/**
 * Build the HTML table for the given report type and rows.
 *
 * @param {ReportType} reportType
 * @param {any[]} rows
 * @returns {string}
 */
function buildTable(reportType, rows) {
  const headerCells = reportType.columns.map((col) => {
    if (!col.sortable) {
      return `
        <th scope="col"
            class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider whitespace-nowrap">
          ${sanitize(col.label)}
        </th>
      `;
    }

    const isActive = sortColumn === col.key;
    const arrowHtml = isActive
      ? (sortDirection === 'asc'
          ? `<svg class="inline w-3 h-3 ml-1" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7"/></svg>`
          : `<svg class="inline w-3 h-3 ml-1" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>`)
      : `<svg class="inline w-3 h-3 ml-1 opacity-30" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4"/></svg>`;

    return `
      <th scope="col"
          data-sort-col="${sanitize(col.key)}"
          class="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider whitespace-nowrap
                 cursor-pointer select-none
                 ${isActive
                   ? 'text-blue-600 dark:text-blue-400'
                   : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'}
                 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500"
          tabindex="0"
          role="columnheader"
          aria-sort="${isActive ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}"
          title="Sort by ${sanitize(col.label)}"
      >
        ${sanitize(col.label)}${arrowHtml}
      </th>
    `;
  }).join('');

  const bodyRows = rows.map((row) => {
    const cells = reportType.columns.map((col) => {
      const rawVal = row[col.key];
      const displayVal = formatCellValue(col.key, rawVal);
      return `<td class="px-4 py-3 text-sm text-gray-700 dark:text-gray-300 whitespace-nowrap">${displayVal}</td>`;
    }).join('');

    return `<tr class="hover:bg-gray-50 dark:hover:bg-gray-700/40 transition-colors duration-100">${cells}</tr>`;
  }).join('');

  return `
    <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700"
           role="grid"
           aria-label="${sanitize(reportType.label)} results">
      <thead class="bg-gray-50 dark:bg-gray-900">
        <tr>${headerCells}</tr>
      </thead>
      <tbody class="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
        ${bodyRows}
      </tbody>
    </table>
  `;
}

/**
 * Format a cell value for display.
 *
 * @param {string} colKey
 * @param {any} value
 * @returns {string} Safe HTML string.
 */
function formatCellValue(colKey, value) {
  if (value === null || value === undefined || value === '') return '<span class="text-gray-400 dark:text-gray-500">—</span>';

  // Percentage columns
  if (colKey === 'compliance_rate' || colKey === 'completion_rate') {
    const pct = parseFloat(value);
    const color = pct >= 90
      ? 'text-green-600 dark:text-green-400'
      : pct >= 70
        ? 'text-yellow-600 dark:text-yellow-400'
        : 'text-red-600 dark:text-red-400';
    return `<span class="${color} font-medium">${sanitize(String(Math.round(pct)))}%</span>`;
  }

  // Status badge
  if (colKey === 'status') {
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${statusBadgeClass(value)}">${sanitize(formatStatus(value))}</span>`;
  }

  // Priority badge
  if (colKey === 'priority') {
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${priorityBadgeClass(value)}">${sanitize(formatPriority(value))}</span>`;
  }

  // Type
  if (colKey === 'type' || colKey === 'frequency') {
    return sanitize(formatType(String(value)));
  }

  // Date/time columns
  if (colKey === 'completed_at' || colKey === 'last_service') {
    return sanitize(formatDateTime(String(value)));
  }

  // Numeric columns — round to 2 decimal places
  if (colKey === 'mttr' || colKey === 'mtbf' || colKey === 'avg_labor_hours' || colKey === 'total_hours') {
    const num = parseFloat(value);
    return isNaN(num) ? sanitize(String(value)) : sanitize(num.toFixed(2));
  }

  return sanitize(String(value));
}

// ---------------------------------------------------------------------------
// Sortable column headers
// ---------------------------------------------------------------------------

/**
 * Wire click and keyboard events on sortable column headers.
 * @param {ReportType} reportType
 */
function wireSortableHeaders(reportType) {
  const resultsEl = document.getElementById('report-results');
  if (!resultsEl) return;

  resultsEl.querySelectorAll('[data-sort-col]').forEach((th) => {
    const handleSort = () => {
      const col = th.dataset.sortCol;
      if (sortColumn === col) {
        sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
      } else {
        sortColumn    = col;
        sortDirection = 'asc';
      }
      sortAndRender(reportType);
    };

    th.addEventListener('click', handleSort);
    th.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleSort();
      }
    });
  });
}

/**
 * Sort the in-memory reportData and re-render the table (no API call).
 * @param {ReportType} reportType
 */
function sortAndRender(reportType) {
  if (!sortColumn) {
    renderResults(reportType, reportData);
    return;
  }

  const sorted = [...reportData].sort((a, b) => {
    let aVal = a[sortColumn];
    let bVal = b[sortColumn];

    // Numeric sort
    const aNum = parseFloat(aVal);
    const bNum = parseFloat(bVal);
    if (!isNaN(aNum) && !isNaN(bNum)) {
      return sortDirection === 'asc' ? aNum - bNum : bNum - aNum;
    }

    // String sort (case-insensitive)
    aVal = String(aVal ?? '').toLowerCase();
    bVal = String(bVal ?? '').toLowerCase();
    if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
    if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
    return 0;
  });

  renderResults(reportType, sorted);
}

// ---------------------------------------------------------------------------
// MTTR / MTBF metrics panel
// ---------------------------------------------------------------------------

/**
 * Show or hide the metrics panel and populate values.
 *
 * @param {ReportType} reportType
 * @param {{ mttr?: number|null, mtbf?: number|null }|null} metrics
 */
function renderMetrics(reportType, metrics) {
  const panel = document.getElementById('metrics-panel');
  if (!panel) return;

  if (!reportType.showMttrMtbf) {
    panel.classList.add('hidden');
    return;
  }

  panel.classList.remove('hidden');

  const mttrEl = document.getElementById('metric-mttr');
  const mtbfEl = document.getElementById('metric-mtbf');

  if (mttrEl) {
    const mttr = metrics?.mttr ?? null;
    mttrEl.textContent = mttr !== null && !isNaN(parseFloat(mttr))
      ? `${parseFloat(mttr).toFixed(2)} hrs`
      : '—';
  }

  if (mtbfEl) {
    const mtbf = metrics?.mtbf ?? null;
    mtbfEl.textContent = mtbf !== null && !isNaN(parseFloat(mtbf))
      ? `${parseFloat(mtbf).toFixed(2)} days`
      : '—';
  }
}

// ---------------------------------------------------------------------------
// PDF export
// ---------------------------------------------------------------------------

/**
 * POST to the export endpoint with current filters and trigger a file download.
 */
async function exportToPdf() {
  if (isLoading) return;
  if (!can('export:reports')) {
    showToast('You do not have permission to export reports.', 'error');
    return;
  }

  const exportBtn   = document.getElementById('btn-export-pdf');
  const generateBtn = document.getElementById('btn-generate');

  isLoading = true;
  if (exportBtn) {
    exportBtn.disabled = true;
    exportBtn.innerHTML = `
      <svg class="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24" aria-hidden="true">
        <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
        <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
      </svg>
      Exporting…
    `;
  }
  if (generateBtn) generateBtn.disabled = true;

  try {
    const params = getFilterParams();

    // The export endpoint returns a PDF blob, so we bypass the JSON api wrapper
    // and use fetch directly to handle the binary response.
    const { getCsrfToken } = await import('./api.js');

    const response = await fetch(
      `/api/v1/reports/${encodeURIComponent(activeReportType)}/export`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/pdf',
          'X-XSRF-TOKEN': getCsrfToken(),
        },
        credentials: 'same-origin',
        body: JSON.stringify(params),
      }
    );

    if (response.status === 401) {
      window.dispatchEvent(new CustomEvent('auth:expired'));
      throw new Error('Session expired. Please log in again.');
    }

    if (!response.ok) {
      let message = `Export failed with status ${response.status}.`;
      try {
        const errBody = await response.json();
        if (errBody.message) message = errBody.message;
      } catch { /* ignore */ }
      throw new Error(message);
    }

    // Trigger browser download
    const blob     = await response.blob();
    const url      = URL.createObjectURL(blob);
    const anchor   = document.createElement('a');
    const reportType = REPORT_TYPES.find((rt) => rt.key === activeReportType);
    const filename = `${reportType?.label ?? activeReportType}_${new Date().toISOString().slice(0, 10)}.pdf`;

    anchor.href     = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);

    // Release the object URL after a short delay
    setTimeout(() => URL.revokeObjectURL(url), 10000);

    showToast('Report exported successfully.', 'success');

  } catch (err) {
    console.error('[reports] PDF export failed:', err);
    showToast('Export failed: ' + err.message, 'error');
  } finally {
    isLoading = false;

    if (exportBtn) {
      exportBtn.disabled = reportData.length === 0;
      exportBtn.innerHTML = `
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0
                   01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
        </svg>
        Export to PDF
      `;
    }
    if (generateBtn) generateBtn.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

/**
 * @param {string} status
 * @returns {string}
 */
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

/**
 * @param {string} status
 * @returns {string} Tailwind class string
 */
function statusBadgeClass(status) {
  const map = {
    open:          'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400',
    in_progress:   'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-400',
    pending_parts: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-400',
    completed:     'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400',
    closed:        'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
  };
  return map[status] ?? 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300';
}

/**
 * @param {string} priority
 * @returns {string}
 */
function formatPriority(priority) {
  const map = {
    low:      'Low',
    medium:   'Medium',
    high:     'High',
    critical: 'Critical',
  };
  return map[priority] ?? priority;
}

/**
 * @param {string} priority
 * @returns {string} Tailwind class string
 */
function priorityBadgeClass(priority) {
  const map = {
    low:      'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
    medium:   'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400',
    high:     'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-400',
    critical: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400',
  };
  return map[priority] ?? 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300';
}

/**
 * @param {string} type
 * @returns {string}
 */
function formatType(type) {
  const map = {
    corrective:  'Corrective',
    preventive:  'Preventive',
    inspection:  'Inspection',
    daily:       'Daily',
    weekly:      'Weekly',
    monthly:     'Monthly',
    quarterly:   'Quarterly',
    annually:    'Annually',
    custom:      'Custom',
  };
  return map[type] ?? type;
}

/**
 * Format an ISO date-time string for display.
 * @param {string} dateTimeStr
 * @returns {string}
 */
function formatDateTime(dateTimeStr) {
  if (!dateTimeStr) return '—';
  try {
    const date = new Date(dateTimeStr);
    return date.toLocaleString('en-US', {
      year:   'numeric',
      month:  'short',
      day:    'numeric',
      hour:   '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dateTimeStr;
  }
}
