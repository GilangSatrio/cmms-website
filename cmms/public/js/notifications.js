/**
 * notifications.js — Frontend notification module
 *
 * Responsibilities:
 *  - Poll the unread-count endpoint every 30 seconds and update the badge
 *  - Toggle the notification panel open/closed on bell-button click
 *  - Fetch and render the notification list when the panel opens
 *  - Mark individual notifications as read on click and navigate to the
 *    related record
 *  - Mark all notifications as read via the "Mark all as read" button
 *  - Close the panel on outside click or Escape key
 *
 * Exports:
 *  - initNotifications()  — call once after login (from app.js)
 *  - stopNotifications()  — call on logout to clear the poll interval
 */

import { api } from './api.js';
import { sanitize } from './ui.js';

// ---------------------------------------------------------------------------
// Module-level state
// ---------------------------------------------------------------------------

/** @type {number|null} setInterval handle for the unread-count poll. */
let pollIntervalId = null;

/** @type {boolean} Whether the notification panel is currently open. */
let panelOpen = false;

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Initialise the notification module.
 *
 * - Immediately fetches the unread count and updates the badge.
 * - Starts a 30-second polling loop.
 * - Wires the bell button, outside-click, and Escape-key listeners.
 *
 * Call this once after the user has authenticated.
 */
export function initNotifications() {
  // Fetch immediately, then start polling
  fetchUnreadCount();
  pollIntervalId = window.setInterval(fetchUnreadCount, 30_000);

  // Wire the bell button
  const notifBtn = document.getElementById('notif-btn');
  if (notifBtn) {
    notifBtn.addEventListener('click', handleBellClick);
  }

  // Close panel on outside click
  document.addEventListener('click', handleDocumentClick);

  // Close panel on Escape key
  document.addEventListener('keydown', handleKeyDown);
}

/**
 * Stop the unread-count polling loop.
 *
 * Call this when the user logs out to prevent stale requests.
 */
export function stopNotifications() {
  if (pollIntervalId !== null) {
    clearInterval(pollIntervalId);
    pollIntervalId = null;
  }
}

// ---------------------------------------------------------------------------
// Unread badge polling
// ---------------------------------------------------------------------------

/**
 * Fetch the unread notification count and update the badge element.
 */
async function fetchUnreadCount() {
  try {
    const response = await api.get('/api/v1/notifications/unread-count');
    const count = response.unread_count ?? response.data?.unread_count ?? 0;
    updateBadge(count);
  } catch (err) {
    console.error('[notifications] Failed to fetch unread count:', err);
  }
}

/**
 * Update the #notif-badge element to reflect the given unread count.
 *
 * @param {number} count - The number of unread notifications.
 */
function updateBadge(count) {
  const badge = document.getElementById('notif-badge');
  if (!badge) return;

  if (count > 0) {
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.classList.remove('hidden');
  } else {
    badge.textContent = '0';
    badge.classList.add('hidden');
  }
}

// ---------------------------------------------------------------------------
// Panel toggle
// ---------------------------------------------------------------------------

/**
 * Handle a click on the bell button — toggle the panel open or closed.
 *
 * @param {MouseEvent} event
 */
function handleBellClick(event) {
  // Prevent the document click handler from immediately closing the panel
  event.stopPropagation();

  if (panelOpen) {
    closePanel();
  } else {
    openPanel();
  }
}

/**
 * Open the notification panel and load the notification list.
 */
async function openPanel() {
  const panel = document.getElementById('notif-panel');
  const btn = document.getElementById('notif-btn');

  if (!panel) return;

  panel.classList.remove('hidden');
  panel.setAttribute('aria-hidden', 'false');
  if (btn) btn.setAttribute('aria-expanded', 'true');

  panelOpen = true;

  await renderNotificationList(panel);
}

/**
 * Close the notification panel.
 */
function closePanel() {
  const panel = document.getElementById('notif-panel');
  const btn = document.getElementById('notif-btn');

  if (!panel) return;

  panel.classList.add('hidden');
  panel.setAttribute('aria-hidden', 'true');
  if (btn) btn.setAttribute('aria-expanded', 'false');

  panelOpen = false;
}

/**
 * Close the panel when the user clicks outside of it.
 *
 * @param {MouseEvent} event
 */
function handleDocumentClick(event) {
  if (!panelOpen) return;

  const panel = document.getElementById('notif-panel');
  const btn = document.getElementById('notif-btn');

  // If the click target is inside the panel or the bell button, do nothing
  if (
    (panel && panel.contains(/** @type {Node} */ (event.target))) ||
    (btn && btn.contains(/** @type {Node} */ (event.target)))
  ) {
    return;
  }

  closePanel();
}

/**
 * Close the panel when the Escape key is pressed.
 *
 * @param {KeyboardEvent} event
 */
function handleKeyDown(event) {
  if (event.key === 'Escape' && panelOpen) {
    closePanel();
    // Return focus to the bell button for accessibility
    const btn = document.getElementById('notif-btn');
    if (btn) btn.focus();
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

/**
 * Fetch the notification list from the API and render it into the panel.
 *
 * @param {HTMLElement} panel - The #notif-panel element.
 */
async function renderNotificationList(panel) {
  // Show a loading state while fetching
  panel.innerHTML = `
    <div class="px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
      Loading…
    </div>
  `;

  try {
    const response = await api.get('/api/v1/notifications');
    const notifications = response.data ?? response;

    panel.innerHTML = buildPanelHTML(Array.isArray(notifications) ? notifications : []);

    // Wire the "Mark all as read" button
    const markAllBtn = document.getElementById('notif-mark-all-btn');
    if (markAllBtn) {
      markAllBtn.addEventListener('click', handleMarkAllRead);
    }

    // Wire individual notification item clicks
    const list = document.getElementById('notif-list');
    if (list) {
      list.querySelectorAll('li[data-notif-id]').forEach((item) => {
        item.addEventListener('click', () => handleNotifClick(item));
        // Keyboard accessibility
        item.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleNotifClick(item);
          }
        });
      });
    }
  } catch (err) {
    console.error('[notifications] Failed to load notifications:', err);
    panel.innerHTML = `
      <div class="px-4 py-8 text-center text-sm text-red-600 dark:text-red-400">
        Failed to load notifications: ${sanitize(err.message)}
      </div>
    `;
  }
}

/**
 * Build the full panel HTML string from a list of notification objects.
 *
 * @param {Array<object>} notifications
 * @returns {string}
 */
function buildPanelHTML(notifications) {
  return `
    <div class="flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-gray-700">
      <h2 class="text-sm font-semibold text-gray-900 dark:text-white">Notifications</h2>
      <button id="notif-mark-all-btn"
              class="text-xs text-blue-600 dark:text-blue-400 hover:underline focus:outline-none focus:ring-1 focus:ring-blue-500 rounded"
              type="button">
        Mark all as read
      </button>
    </div>
    <ul id="notif-list" role="list" class="divide-y divide-gray-200 dark:divide-gray-700">
      ${notifications.length === 0 ? buildEmptyItem() : notifications.map(buildNotifItem).join('')}
    </ul>
  `;
}

/**
 * Build the HTML for the empty-state list item.
 *
 * @returns {string}
 */
function buildEmptyItem() {
  return `
    <li class="px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
      No notifications yet.
    </li>
  `;
}

/**
 * Build the HTML for a single notification list item.
 *
 * @param {object} notif - A notification object from the API.
 * @param {number|string} notif.id
 * @param {string}        notif.title
 * @param {string}        notif.message
 * @param {boolean}       notif.is_read
 * @param {string}        notif.created_at
 * @param {string}        [notif.related_type]
 * @param {number|string} [notif.related_id]
 * @returns {string}
 */
function buildNotifItem(notif) {
  const isUnread = !notif.is_read;
  const unreadBg = isUnread ? 'bg-blue-50 dark:bg-blue-900/20' : '';
  const unreadDot = isUnread
    ? `<span class="flex-shrink-0 w-2 h-2 mt-1.5 bg-blue-500 rounded-full" aria-label="unread"></span>`
    : '';

  return `
    <li class="px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer transition-colors duration-100 ${unreadBg}"
        data-notif-id="${sanitize(String(notif.id))}"
        data-related-type="${sanitize(notif.related_type ?? '')}"
        data-related-id="${sanitize(String(notif.related_id ?? ''))}"
        role="button"
        tabindex="0"
        aria-label="${sanitize(notif.title)}">
      <div class="flex items-start gap-3">
        <div class="flex-1 min-w-0">
          <p class="text-sm font-medium text-gray-900 dark:text-white truncate">${sanitize(notif.title)}</p>
          <p class="text-xs text-gray-600 dark:text-gray-400 mt-0.5 line-clamp-2">${sanitize(notif.message)}</p>
          <p class="text-xs text-gray-400 dark:text-gray-500 mt-1">${sanitize(formatRelativeTime(notif.created_at))}</p>
        </div>
        ${unreadDot}
      </div>
    </li>
  `;
}

// ---------------------------------------------------------------------------
// Interaction handlers
// ---------------------------------------------------------------------------

/**
 * Handle a click on a notification item.
 *
 * 1. Marks the notification as read via PATCH.
 * 2. Navigates to the related record (if applicable).
 * 3. Closes the panel.
 * 4. Refreshes the unread badge.
 *
 * @param {HTMLElement} item - The <li> element that was clicked.
 */
async function handleNotifClick(item) {
  const id = item.dataset.notifId;
  const relatedType = item.dataset.relatedType;
  const relatedId = item.dataset.relatedId;

  // Mark as read (fire-and-forget; don't block navigation)
  try {
    await api.patch(`/api/v1/notifications/${id}/read`);
  } catch (err) {
    console.error('[notifications] Failed to mark notification as read:', err);
  }

  // Navigate to the related record
  const targetHash = resolveNavigationHash(relatedType, relatedId);
  if (targetHash) {
    window.location.hash = targetHash;
  }

  // Close the panel and refresh the badge
  closePanel();
  fetchUnreadCount();
}

/**
 * Handle a click on the "Mark all as read" button.
 */
async function handleMarkAllRead() {
  try {
    await api.patch('/api/v1/notifications/read-all');
  } catch (err) {
    console.error('[notifications] Failed to mark all as read:', err);
    return;
  }

  // Re-render the list and refresh the badge
  const panel = document.getElementById('notif-panel');
  if (panel) {
    await renderNotificationList(panel);
  }
  fetchUnreadCount();
}

/**
 * Resolve the hash URL to navigate to based on the related entity type.
 *
 * @param {string} relatedType - e.g. 'WorkOrder', 'Part', 'Asset'
 * @param {string} relatedId   - The related entity's ID.
 * @returns {string|null}      - A hash URL, or null if no navigation applies.
 */
function resolveNavigationHash(relatedType, relatedId) {
  if (!relatedType || !relatedId) return null;

  switch (relatedType) {
    case 'WorkOrder':
      return `#/work-orders?id=${encodeURIComponent(relatedId)}`;
    case 'Part':
      return `#/inventory?id=${encodeURIComponent(relatedId)}`;
    case 'Asset':
      return `#/assets?id=${encodeURIComponent(relatedId)}`;
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Relative time helper
// ---------------------------------------------------------------------------

/**
 * Format a date string as a human-readable relative time.
 *
 * Rules:
 *  - < 1 minute  → "just now"
 *  - < 60 minutes → "X minutes ago"
 *  - < 24 hours  → "X hours ago"
 *  - Otherwise   → formatted date string (e.g. "May 12, 2026")
 *
 * @param {string} dateStr - An ISO 8601 date string.
 * @returns {string}
 */
export function formatRelativeTime(dateStr) {
  if (!dateStr) return '';

  let date;
  try {
    date = new Date(dateStr);
    // Guard against invalid dates
    if (isNaN(date.getTime())) return dateStr;
  } catch {
    return dateStr;
  }

  const now = new Date();
  const diffMs = now - date;
  const diffSeconds = Math.floor(diffMs / 1000);
  const diffMinutes = Math.floor(diffSeconds / 60);
  const diffHours = Math.floor(diffMinutes / 60);

  if (diffSeconds < 60) {
    return 'just now';
  }

  if (diffMinutes < 60) {
    return `${diffMinutes} ${diffMinutes === 1 ? 'minute' : 'minutes'} ago`;
  }

  if (diffHours < 24) {
    return `${diffHours} ${diffHours === 1 ? 'hour' : 'hours'} ago`;
  }

  // Older than 24 hours — show a formatted date
  try {
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return dateStr;
  }
}
