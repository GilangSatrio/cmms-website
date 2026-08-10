/**
 * dashboard.js — Dashboard module
 *
 * Renders the main dashboard page with:
 *  - 5 KPI cards (clickable, navigate to filtered lists)
 *  - Chart.js bar chart showing 30-day work order completion trend
 *  - Recent work orders table (top 10)
 *  - Upcoming PM tasks list (next 7 days)
 *
 * Imports:
 *   api — from api.js
 *   sanitize — from ui.js
 */

import { api } from './api.js';
import { sanitize } from './ui.js';

// ---------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------

/** @type {HTMLElement|null} Root container passed to render(). */
let rootContainer = null;

/** @type {any|null} Chart.js instance for the trend chart. */
let trendChart = null;

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Render the dashboard page into the given container.
 * Exported as both `init` (named export) and the default export for router compatibility.
 *
 * @param {HTMLElement} container
 * @param {Record<string, string>} [_params] - Unused; the dashboard has no filterable state,
 *   but the parameter is accepted for consistency with the router's calling convention.
 */
export async function init(container, _params = {}) {
  // If called without a container (e.g. from external code), use #main-content
  const target = container ?? document.getElementById('main-content') ?? document.getElementById('app-content');
  if (!target) {
    console.error('[dashboard] No container element found');
    return;
  }

  rootContainer = target;
  target.innerHTML = buildPageShell();

  // Load all dashboard data in parallel
  await Promise.all([
    loadKPIs(),
    loadTrendChart(),
    loadRecentWorkOrders(),
    loadUpcomingPM(),
  ]);
}

export default init;

// ---------------------------------------------------------------------------
// Page shell HTML
// ---------------------------------------------------------------------------

function buildPageShell() {
  return `
    <div class="p-4 sm:p-6 lg:p-8">
      <!-- Page header -->
      <div class="mb-6">
        <h1 class="text-2xl font-bold text-gray-900 dark:text-white">Dashboard</h1>
        <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
          Overview of maintenance operations and key metrics
        </p>
      </div>

      <!-- KPI Cards -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 mb-8">
        <div id="kpi-open-wo"
             class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-5
                    cursor-pointer hover:shadow-md hover:border-blue-300 dark:hover:border-blue-600
                    focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
                    transition-all duration-150"
             role="button" tabindex="0" aria-label="Open work orders — click to view filtered list">
          <div class="flex items-center justify-between">
            <div>
              <p class="text-sm font-medium text-gray-600 dark:text-gray-400">Open Work Orders</p>
              <p class="mt-2 text-3xl font-bold text-gray-900 dark:text-white">—</p>
            </div>
            <div class="p-3 bg-blue-100 dark:bg-blue-900/30 rounded-lg">
              <svg class="w-6 h-6 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/>
              </svg>
            </div>
          </div>
        </div>

        <div id="kpi-overdue-wo"
             class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-5
                    cursor-pointer hover:shadow-md hover:border-red-300 dark:hover:border-red-600
                    focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2
                    transition-all duration-150"
             role="button" tabindex="0" aria-label="Overdue work orders — click to view filtered list">
          <div class="flex items-center justify-between">
            <div>
              <p class="text-sm font-medium text-gray-600 dark:text-gray-400">Overdue Work Orders</p>
              <p class="mt-2 text-3xl font-bold text-red-600 dark:text-red-400">—</p>
            </div>
            <div class="p-3 bg-red-100 dark:bg-red-900/30 rounded-lg">
              <svg class="w-6 h-6 text-red-600 dark:text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>
              </svg>
            </div>
          </div>
        </div>

        <div id="kpi-completed-month"
             class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-5
                    cursor-pointer hover:shadow-md hover:border-green-300 dark:hover:border-green-600
                    focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-offset-2
                    transition-all duration-150"
             role="button" tabindex="0" aria-label="Completed this month — click to view filtered list">
          <div class="flex items-center justify-between">
            <div>
              <p class="text-sm font-medium text-gray-600 dark:text-gray-400">Completed This Month</p>
              <p class="mt-2 text-3xl font-bold text-green-600 dark:text-green-400">—</p>
            </div>
            <div class="p-3 bg-green-100 dark:bg-green-900/30 rounded-lg">
              <svg class="w-6 h-6 text-green-600 dark:text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/>
              </svg>
            </div>
          </div>
        </div>

        <div id="kpi-active-pm"
             class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-5
                    cursor-pointer hover:shadow-md hover:border-purple-300 dark:hover:border-purple-600
                    focus:outline-none focus:ring-2 focus:ring-purple-500 focus:ring-offset-2
                    transition-all duration-150"
             role="button" tabindex="0" aria-label="Active PM schedules — click to view filtered list">
          <div class="flex items-center justify-between">
            <div>
              <p class="text-sm font-medium text-gray-600 dark:text-gray-400">Active PM Schedules</p>
              <p class="mt-2 text-3xl font-bold text-purple-600 dark:text-purple-400">—</p>
            </div>
            <div class="p-3 bg-purple-100 dark:bg-purple-900/30 rounded-lg">
              <svg class="w-6 h-6 text-purple-600 dark:text-purple-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/>
              </svg>
            </div>
          </div>
        </div>

        <div id="kpi-low-stock"
             class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-5
                    cursor-pointer hover:shadow-md hover:border-orange-300 dark:hover:border-orange-600
                    focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-2
                    transition-all duration-150"
             role="button" tabindex="0" aria-label="Low stock parts — click to view filtered list">
          <div class="flex items-center justify-between">
            <div>
              <p class="text-sm font-medium text-gray-600 dark:text-gray-400">Low Stock Parts</p>
              <p class="mt-2 text-3xl font-bold text-orange-600 dark:text-orange-400">—</p>
            </div>
            <div class="p-3 bg-orange-100 dark:bg-orange-900/30 rounded-lg">
              <svg class="w-6 h-6 text-orange-600 dark:text-orange-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"/>
              </svg>
            </div>
          </div>
        </div>
      </div>

      <!-- Two-column layout for chart and tables -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        <!-- 30-day trend chart -->
        <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-6">
          <h2 class="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            30-Day Completion Trend
          </h2>
          <div class="relative" style="height: 300px;">
            <canvas id="trend-chart" aria-label="30-day work order completion trend chart"></canvas>
          </div>
        </div>

        <!-- Upcoming PM tasks -->
        <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm p-6">
          <h2 class="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            Upcoming PM Tasks (Next 7 Days)
          </h2>
          <div id="upcoming-pm-container" class="space-y-3">
            <p class="text-sm text-gray-500 dark:text-gray-400">Loading…</p>
          </div>
        </div>
      </div>

      <!-- Recent work orders table -->
      <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
        <div class="px-6 py-4 border-b border-gray-200 dark:border-gray-700">
          <h2 class="text-lg font-semibold text-gray-900 dark:text-white">
            Recent Work Orders (Top 10)
          </h2>
        </div>
        <div class="overflow-x-auto">
          <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700" role="grid" aria-label="Recent work orders">
            <thead class="bg-gray-50 dark:bg-gray-900">
              <tr>
                <th scope="col" class="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">ID</th>
                <th scope="col" class="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Title</th>
                <th scope="col" class="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider hidden sm:table-cell">Asset</th>
                <th scope="col" class="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Status</th>
                <th scope="col" class="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider hidden md:table-cell">Priority</th>
                <th scope="col" class="px-6 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider hidden lg:table-cell">Updated At</th>
              </tr>
            </thead>
            <tbody id="recent-wo-tbody" class="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
              <tr>
                <td colspan="6" class="px-6 py-8 text-center text-gray-500 dark:text-gray-400">
                  Loading recent work orders…
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// KPI Cards
// ---------------------------------------------------------------------------

async function loadKPIs() {
  try {
    const response = await api.get('/api/v1/dashboard/kpis');
    const kpis = response.data ?? response;

    // Update each KPI card
    updateKPICard('kpi-open-wo', kpis.open_work_orders ?? 0, '#/work-orders?status=open');
    updateKPICard('kpi-overdue-wo', kpis.overdue_work_orders ?? 0, '#/work-orders?is_overdue=1');
    updateKPICard('kpi-completed-month', kpis.completed_this_month ?? 0, '#/work-orders?status=completed');
    updateKPICard('kpi-active-pm', kpis.active_pm_schedules ?? 0, '#/pm-schedules?is_active=1');
    updateKPICard('kpi-low-stock', kpis.low_stock_parts ?? 0, '#/inventory?low_stock=1');
  } catch (err) {
    console.error('[dashboard] Failed to load KPIs:', err);
    // Leave cards showing "—" on error
  }
}

/**
 * Update a KPI card with the value and wire navigation.
 *
 * @param {string} cardId
 * @param {number} value
 * @param {string} targetHash
 */
function updateKPICard(cardId, value, targetHash) {
  const card = document.getElementById(cardId);
  if (!card) return;

  const valueEl = card.querySelector('.text-3xl');
  if (valueEl) {
    valueEl.textContent = String(value);
  }

  // Wire click and keyboard navigation
  const navigate = () => {
    window.location.hash = targetHash;
  };

  card.addEventListener('click', navigate);
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      navigate();
    }
  });
}

// ---------------------------------------------------------------------------
// 30-Day Trend Chart (Chart.js loaded on demand)
// ---------------------------------------------------------------------------

async function loadTrendChart() {
  try {
    const response = await api.get('/api/v1/dashboard/trends');
    const trends = response.data ?? response;

    // Dynamically import Chart.js from CDN
    const Chart = await loadChartJS();

    const canvas = document.getElementById('trend-chart');
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Destroy existing chart if any
    if (trendChart) {
      trendChart.destroy();
    }

    // Prepare data
    const labels = trends.map((t) => t.date);
    const data = trends.map((t) => t.count);

    // Detect dark mode
    const isDark = document.documentElement.classList.contains('dark');
    const textColor = isDark ? '#d1d5db' : '#374151';
    const gridColor = isDark ? '#374151' : '#e5e7eb';

    trendChart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Completed Work Orders',
            data,
            backgroundColor: isDark ? 'rgba(59, 130, 246, 0.6)' : 'rgba(37, 99, 235, 0.8)',
            borderColor: isDark ? 'rgba(59, 130, 246, 1)' : 'rgba(37, 99, 235, 1)',
            borderWidth: 1,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: false,
          },
          tooltip: {
            backgroundColor: isDark ? '#1f2937' : '#ffffff',
            titleColor: textColor,
            bodyColor: textColor,
            borderColor: gridColor,
            borderWidth: 1,
          },
        },
        scales: {
          x: {
            ticks: {
              color: textColor,
              maxRotation: 45,
              minRotation: 45,
            },
            grid: {
              color: gridColor,
            },
          },
          y: {
            beginAtZero: true,
            ticks: {
              color: textColor,
              precision: 0,
            },
            grid: {
              color: gridColor,
            },
          },
        },
      },
    });
  } catch (err) {
    console.error('[dashboard] Failed to load trend chart:', err);
    const canvas = document.getElementById('trend-chart');
    if (canvas) {
      const parent = canvas.parentElement;
      if (parent) {
        parent.innerHTML = `<p class="text-sm text-red-600 dark:text-red-400">Failed to load chart: ${sanitize(err.message)}</p>`;
      }
    }
  }
}

/**
 * Dynamically load Chart.js from CDN.
 * @returns {Promise<any>} The Chart.js module.
 */
async function loadChartJS() {
  // Check if Chart.js is already loaded
  if (window.Chart) {
    return window.Chart;
  }

  // Load Chart.js from CDN
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/chart.js';
    script.onload = () => {
      if (window.Chart) {
        resolve(window.Chart);
      } else {
        reject(new Error('Chart.js failed to load'));
      }
    };
    script.onerror = () => reject(new Error('Failed to load Chart.js from CDN'));
    document.head.appendChild(script);
  });
}

// ---------------------------------------------------------------------------
// Recent Work Orders Table
// ---------------------------------------------------------------------------

async function loadRecentWorkOrders() {
  const tbody = document.getElementById('recent-wo-tbody');
  if (!tbody) return;

  try {
    const response = await api.get('/api/v1/dashboard/recent-work-orders');
    const workOrders = response.data ?? response;

    if (!workOrders.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" class="px-6 py-8 text-center text-gray-500 dark:text-gray-400">
            No recent work orders found.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = workOrders.map((wo) => `
      <tr class="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors duration-100">
        <td class="px-6 py-4 text-sm font-medium text-gray-900 dark:text-white">
          ${sanitize(String(wo.id))}
        </td>
        <td class="px-6 py-4 text-sm text-gray-900 dark:text-white">
          <a href="#/work-orders?id=${sanitize(String(wo.id))}" class="hover:text-blue-600 dark:hover:text-blue-400 hover:underline">
            ${sanitize(wo.title)}
          </a>
        </td>
        <td class="px-6 py-4 text-sm text-gray-600 dark:text-gray-300 hidden sm:table-cell">
          ${sanitize(wo.asset?.name ?? String(wo.asset_id))}
        </td>
        <td class="px-6 py-4 text-sm">
          <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${statusBadgeClass(wo.status)}">
            ${sanitize(formatStatus(wo.status))}
          </span>
        </td>
        <td class="px-6 py-4 text-sm hidden md:table-cell">
          <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${priorityBadgeClass(wo.priority)}">
            ${sanitize(formatPriority(wo.priority))}
          </span>
        </td>
        <td class="px-6 py-4 text-sm text-gray-600 dark:text-gray-300 hidden lg:table-cell">
          ${sanitize(formatDateTime(wo.updated_at))}
        </td>
      </tr>
    `).join('');
  } catch (err) {
    console.error('[dashboard] Failed to load recent work orders:', err);
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="px-6 py-8 text-center text-red-600 dark:text-red-400">
          Failed to load recent work orders: ${sanitize(err.message)}
        </td>
      </tr>
    `;
  }
}

// ---------------------------------------------------------------------------
// Upcoming PM Tasks
// ---------------------------------------------------------------------------

async function loadUpcomingPM() {
  const container = document.getElementById('upcoming-pm-container');
  if (!container) return;

  try {
    const response = await api.get('/api/v1/dashboard/upcoming-pm');
    const pmTasks = response.data ?? response;

    if (!pmTasks.length) {
      container.innerHTML = `
        <p class="text-sm text-gray-500 dark:text-gray-400">
          No PM tasks due in the next 7 days.
        </p>
      `;
      return;
    }

    container.innerHTML = pmTasks.map((pm) => `
      <div class="flex items-start gap-3 p-3 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors duration-100">
        <div class="flex-shrink-0 p-2 bg-purple-100 dark:bg-purple-900/30 rounded-lg">
          <svg class="w-5 h-5 text-purple-600 dark:text-purple-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/>
          </svg>
        </div>
        <div class="flex-1 min-w-0">
          <p class="text-sm font-medium text-gray-900 dark:text-white truncate">
            ${sanitize(pm.name ?? pm.schedule_name ?? 'Unnamed PM')}
          </p>
          <p class="text-xs text-gray-600 dark:text-gray-400 mt-0.5">
            Asset: ${sanitize(pm.asset?.name ?? String(pm.asset_id))}
          </p>
          <div class="flex items-center gap-3 mt-1.5 text-xs text-gray-500 dark:text-gray-400">
            <span>Due: ${sanitize(pm.due_date ?? pm.next_due_date ?? '—')}</span>
            <span>•</span>
            <span>Assigned: ${sanitize(pm.assigned_to?.name ?? String(pm.assigned_to))}</span>
          </div>
        </div>
      </div>
    `).join('');
  } catch (err) {
    console.error('[dashboard] Failed to load upcoming PM tasks:', err);
    container.innerHTML = `
      <p class="text-sm text-red-600 dark:text-red-400">
        Failed to load PM tasks: ${sanitize(err.message)}
      </p>
    `;
  }
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function formatStatus(status) {
  const map = {
    open: 'Open',
    in_progress: 'In Progress',
    pending_parts: 'Pending Parts',
    completed: 'Completed',
    closed: 'Closed',
  };
  return map[status] ?? status;
}

function statusBadgeClass(status) {
  const map = {
    open: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400',
    in_progress: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-400',
    pending_parts: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-400',
    completed: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400',
    closed: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
  };
  return map[status] ?? 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300';
}

function formatPriority(priority) {
  const map = {
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    critical: 'Critical',
  };
  return map[priority] ?? priority;
}

function priorityBadgeClass(priority) {
  const map = {
    low: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
    medium: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400',
    high: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-400',
    critical: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400',
  };
  return map[priority] ?? 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300';
}

function formatDateTime(dateTimeStr) {
  if (!dateTimeStr) return '—';
  try {
    const date = new Date(dateTimeStr);
    return date.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dateTimeStr;
  }
}
