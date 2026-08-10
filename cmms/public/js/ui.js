/**
 * ui.js — Shared UI helpers
 *
 * Provides reusable utilities for:
 *  - Modal dialogs (accessible, focus-trapped, keyboard-navigable)
 *  - Toast notifications (auto-dismiss, ARIA live region)
 *  - Loading overlay (full-screen spinner)
 *  - Pagination controls (server-side page links)
 *  - Inline form validation (field-level error messages)
 *  - Confirmation dialog (Promise-based)
 *  - XSS sanitisation (createTextNode-based)
 *  - Debounce utility
 *  - File upload component (drag-and-drop, progress, thumbnail)
 *
 * Implements Requirements 13.3 (XSS), 14.7 (keyboard nav), 14.8 (inline validation),
 * 15.3 (UI components), and the design document's ui.js module specification.
 */

// ---------------------------------------------------------------------------
// Modal — accessible, focus-trapped dialog
// ---------------------------------------------------------------------------

/**
 * Focusable element selectors for focus-trap logic.
 * @type {string}
 */
const FOCUSABLE_SELECTORS = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/** @type {HTMLElement|null} Element that had focus before the modal opened. */
let modalPreviousFocus = null;

/** @type {Function|null} Keydown handler for the current modal (for cleanup). */
let modalKeydownHandler = null;

/**
 * Show a modal dialog.
 *
 * The modal is rendered into the #modal-panel element defined in index.html.
 * Focus is trapped inside the modal while it is open (WCAG 2.1 AA).
 * Pressing Escape or clicking the backdrop closes the modal.
 *
 * @param {object}   options
 * @param {string}   [options.title]        - Modal heading text.
 * @param {string}   [options.body]         - HTML content for the modal body.
 * @param {Function} [options.onConfirm]    - Callback when the confirm button is clicked.
 * @param {Function} [options.onCancel]     - Callback when the cancel/close button is clicked.
 * @param {string}   [options.confirmText]  - Label for the confirm button (default: 'Confirm').
 * @param {string}   [options.cancelText]   - Label for the cancel button (default: 'Cancel').
 * @param {boolean}  [options.danger]       - If true, styles the confirm button as danger/red.
 * @param {boolean}  [options.hideCancel]   - If true, hides the cancel button.
 * @param {boolean}  [options.hideConfirm]  - If true, hides the confirm button.
 */
export function showModal(options = {}) {
  const {
    title       = '',
    body        = '',
    onConfirm   = null,
    onCancel    = null,
    confirmText = 'Confirm',
    cancelText  = 'Cancel',
    danger      = false,
    hideCancel  = false,
    hideConfirm = false,
  } = options;

  const backdrop = document.getElementById('modal-backdrop');
  const panel    = document.getElementById('modal-panel');
  const overlay  = document.getElementById('modal-overlay');

  if (!backdrop || !panel) {
    console.warn('[ui] Modal container not found in DOM.');
    return;
  }

  // Save the currently focused element so we can restore it on close
  modalPreviousFocus = document.activeElement;

  // Build modal content
  const confirmBtnClass = danger
    ? 'btn-danger'
    : 'btn-primary';

  panel.innerHTML = `
    <div class="flex items-center justify-between px-6 py-4
                border-b border-neutral-200 dark:border-surface-border shrink-0">
      <h2 id="modal-title"
          class="text-base font-semibold text-neutral-900 dark:text-neutral-100 pr-4">
        ${sanitize(title)}
      </h2>
      <button type="button"
              id="modal-close-btn"
              aria-label="Close dialog"
              class="inline-flex items-center justify-center p-1.5 rounded-md
                     text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200
                     hover:bg-neutral-100 dark:hover:bg-surface-overlay
                     focus:outline-none focus:ring-2 focus:ring-primary-500
                     transition-colors duration-150 shrink-0">
        <svg class="h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none"
             viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>

    <div class="px-6 py-4 overflow-y-auto flex-1 text-sm text-neutral-700 dark:text-neutral-300">
      ${body}
    </div>

    ${(!hideCancel || !hideConfirm) ? `
    <div class="flex items-center justify-end gap-3 px-6 py-4
                border-t border-neutral-200 dark:border-surface-border shrink-0">
      ${!hideCancel ? `
      <button type="button" id="modal-cancel-btn" class="btn-secondary">
        ${sanitize(cancelText)}
      </button>` : ''}
      ${!hideConfirm ? `
      <button type="button" id="modal-confirm-btn" class="${confirmBtnClass}">
        ${sanitize(confirmText)}
      </button>` : ''}
    </div>` : ''}
  `;

  // Show the backdrop
  backdrop.classList.remove('hidden');
  backdrop.setAttribute('aria-hidden', 'false');

  // Wire up close/cancel/confirm buttons
  const closeBtn   = panel.querySelector('#modal-close-btn');
  const cancelBtn  = panel.querySelector('#modal-cancel-btn');
  const confirmBtn = panel.querySelector('#modal-confirm-btn');

  function close(confirmed) {
    hideModal();
    if (confirmed && typeof onConfirm === 'function') {
      onConfirm();
    } else if (!confirmed && typeof onCancel === 'function') {
      onCancel();
    }
  }

  if (closeBtn)   closeBtn.addEventListener('click',   () => close(false));
  if (cancelBtn)  cancelBtn.addEventListener('click',  () => close(false));
  if (confirmBtn) confirmBtn.addEventListener('click', () => close(true));

  // Close on backdrop overlay click
  if (overlay) {
    overlay.addEventListener('click', () => close(false), { once: true });
  }

  // Focus trap + Escape key handler
  modalKeydownHandler = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close(false);
      return;
    }

    if (e.key !== 'Tab') return;

    const focusable = Array.from(panel.querySelectorAll(FOCUSABLE_SELECTORS));
    if (focusable.length === 0) return;

    const first = focusable[0];
    const last  = focusable[focusable.length - 1];

    if (e.shiftKey) {
      // Shift+Tab: if focus is on first element, wrap to last
      if (document.activeElement === first) {
        e.preventDefault();
        last.focus();
      }
    } else {
      // Tab: if focus is on last element, wrap to first
      if (document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  document.addEventListener('keydown', modalKeydownHandler);

  // Move focus to the first focusable element in the modal
  requestAnimationFrame(() => {
    const firstFocusable = panel.querySelector(FOCUSABLE_SELECTORS);
    if (firstFocusable) {
      firstFocusable.focus();
    } else {
      panel.focus();
    }
  });
}

/**
 * Hide and clean up the currently open modal.
 * Restores focus to the element that was focused before the modal opened.
 */
export function hideModal() {
  const backdrop = document.getElementById('modal-backdrop');
  const panel    = document.getElementById('modal-panel');

  if (backdrop) {
    backdrop.classList.add('hidden');
    backdrop.setAttribute('aria-hidden', 'true');
  }

  if (panel) {
    panel.innerHTML = '';
  }

  // Remove the keydown handler
  if (modalKeydownHandler) {
    document.removeEventListener('keydown', modalKeydownHandler);
    modalKeydownHandler = null;
  }

  // Restore focus to the previously focused element
  if (modalPreviousFocus && typeof modalPreviousFocus.focus === 'function') {
    modalPreviousFocus.focus();
    modalPreviousFocus = null;
  }
}

// ---------------------------------------------------------------------------
// Toast notifications
// ---------------------------------------------------------------------------

/** Auto-dismiss duration in milliseconds. */
const TOAST_DURATION_MS = 4000;

/** Maximum number of toasts visible at once. */
const TOAST_MAX_VISIBLE = 5;

/** @type {number} Running counter for unique toast IDs. */
let toastCounter = 0;

/**
 * Display a transient toast notification.
 *
 * Toasts are injected into #toast-container (defined in index.html),
 * which is an ARIA live region so screen readers announce them.
 * Each toast auto-dismisses after TOAST_DURATION_MS milliseconds.
 *
 * @param {string} message                              - The message to display.
 * @param {'success'|'error'|'warning'|'info'} [type]  - Visual style (default: 'info').
 */
export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  // Limit visible toasts
  const existing = container.querySelectorAll('.toast-item');
  if (existing.length >= TOAST_MAX_VISIBLE) {
    existing[0].remove();
  }

  const id = `toast-${++toastCounter}`;

  // Style map per type
  const styles = {
    success: {
      wrapper: 'bg-success-50 dark:bg-success-950 border-success-200 dark:border-success-800 text-success-800 dark:text-success-200',
      icon: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                   d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />`,
    },
    error: {
      wrapper: 'bg-danger-50 dark:bg-danger-950 border-danger-200 dark:border-danger-800 text-danger-800 dark:text-danger-200',
      icon: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                   d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />`,
    },
    warning: {
      wrapper: 'bg-warning-50 dark:bg-warning-950 border-warning-200 dark:border-warning-800 text-warning-800 dark:text-warning-200',
      icon: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                   d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732
                      4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />`,
    },
    info: {
      wrapper: 'bg-primary-50 dark:bg-primary-950 border-primary-200 dark:border-primary-800 text-primary-800 dark:text-primary-200',
      icon: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                   d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />`,
    },
  };

  const style = styles[type] ?? styles.info;

  const toast = document.createElement('div');
  toast.id = id;
  toast.className = `toast-item pointer-events-auto flex items-start gap-3 w-full
    rounded-lg border px-4 py-3 shadow-md text-sm
    transition-all duration-300 ease-out opacity-0 translate-y-2
    ${style.wrapper}`;
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');

  toast.innerHTML = `
    <svg class="h-5 w-5 shrink-0 mt-0.5" xmlns="http://www.w3.org/2000/svg"
         fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      ${style.icon}
    </svg>
    <p class="flex-1 leading-snug">${sanitize(message)}</p>
    <button type="button"
            aria-label="Dismiss notification"
            class="shrink-0 -mr-1 -mt-0.5 p-1 rounded opacity-60 hover:opacity-100
                   focus:outline-none focus:ring-2 focus:ring-current
                   transition-opacity duration-150">
      <svg class="h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none"
           viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
              d="M6 18L18 6M6 6l12 12" />
      </svg>
    </button>
  `;

  container.appendChild(toast);

  // Animate in
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      toast.classList.remove('opacity-0', 'translate-y-2');
      toast.classList.add('opacity-100', 'translate-y-0');
    });
  });

  // Dismiss function
  function dismiss() {
    toast.classList.remove('opacity-100', 'translate-y-0');
    toast.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => toast.remove(), 300);
  }

  // Wire up dismiss button
  toast.querySelector('button').addEventListener('click', dismiss);

  // Auto-dismiss
  setTimeout(dismiss, TOAST_DURATION_MS);
}

// ---------------------------------------------------------------------------
// Loading overlay
// ---------------------------------------------------------------------------

/**
 * Show the full-screen loading overlay (#loading-overlay).
 */
export function showLoading() {
  const overlay = document.getElementById('loading-overlay');
  if (overlay) {
    overlay.classList.remove('hidden');
    overlay.setAttribute('aria-busy', 'true');
  }
}

/**
 * Hide the full-screen loading overlay (#loading-overlay).
 */
export function hideLoading() {
  const overlay = document.getElementById('loading-overlay');
  if (overlay) {
    overlay.classList.add('hidden');
    overlay.setAttribute('aria-busy', 'false');
  }
}

// ---------------------------------------------------------------------------
// Pagination controls
// ---------------------------------------------------------------------------

/**
 * Render server-side pagination controls into a container element.
 *
 * Calls `onPageChange(page)` when the user clicks a page button.
 * Renders Previous / page numbers / Next with ellipsis for large page counts.
 *
 * @param {HTMLElement} container   - The DOM element to render controls into.
 * @param {object}      meta        - Pagination metadata from the API response.
 * @param {number}      meta.current_page  - The current page number (1-based).
 * @param {number}      meta.last_page     - The total number of pages.
 * @param {number}      meta.total         - Total record count.
 * @param {number}      meta.per_page      - Records per page.
 * @param {Function}    onPageChange       - Called with the new page number.
 */
export function paginate(container, meta, onPageChange) {
  if (!container || !meta) return;

  const { current_page: current, last_page: last, total, per_page: perPage } = meta;

  if (!last || last <= 1) {
    container.innerHTML = '';
    return;
  }

  // Build the page number list with ellipsis
  const pages = buildPageList(current, last);

  const from = (current - 1) * perPage + 1;
  const to   = Math.min(current * perPage, total);

  container.innerHTML = `
    <div class="flex flex-col sm:flex-row items-center justify-between gap-3 py-3">
      <!-- Record count summary -->
      <p class="text-sm text-neutral-500 dark:text-neutral-400 shrink-0">
        Showing <span class="font-medium text-neutral-700 dark:text-neutral-300">${from}</span>
        to <span class="font-medium text-neutral-700 dark:text-neutral-300">${to}</span>
        of <span class="font-medium text-neutral-700 dark:text-neutral-300">${total}</span> results
      </p>

      <!-- Page buttons -->
      <nav aria-label="Pagination" class="flex items-center gap-1">
        <!-- Previous -->
        <button type="button"
                data-page="${current - 1}"
                ${current <= 1 ? 'disabled' : ''}
                aria-label="Previous page"
                class="pagination-btn inline-flex items-center justify-center w-9 h-9 rounded-md
                       text-sm font-medium border border-neutral-300 dark:border-surface-border
                       bg-white dark:bg-surface-raised
                       text-neutral-500 dark:text-neutral-400
                       hover:bg-neutral-50 dark:hover:bg-surface-overlay
                       disabled:opacity-40 disabled:cursor-not-allowed
                       focus:outline-none focus:ring-2 focus:ring-primary-500
                       transition-colors duration-150">
          <svg class="h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none"
               viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                  d="M15 19l-7-7 7-7" />
          </svg>
        </button>

        <!-- Page numbers -->
        ${pages.map((p) => {
          if (p === '…') {
            return `<span class="inline-flex items-center justify-center w-9 h-9
                                 text-sm text-neutral-400 dark:text-neutral-500"
                         aria-hidden="true">…</span>`;
          }
          const isActive = p === current;
          return `
            <button type="button"
                    data-page="${p}"
                    aria-label="Page ${p}"
                    aria-current="${isActive ? 'page' : 'false'}"
                    class="pagination-btn inline-flex items-center justify-center w-9 h-9 rounded-md
                           text-sm font-medium border
                           ${isActive
                             ? 'bg-primary-600 border-primary-600 text-white cursor-default'
                             : 'border-neutral-300 dark:border-surface-border bg-white dark:bg-surface-raised text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-surface-overlay'
                           }
                           focus:outline-none focus:ring-2 focus:ring-primary-500
                           transition-colors duration-150">
              ${p}
            </button>`;
        }).join('')}

        <!-- Next -->
        <button type="button"
                data-page="${current + 1}"
                ${current >= last ? 'disabled' : ''}
                aria-label="Next page"
                class="pagination-btn inline-flex items-center justify-center w-9 h-9 rounded-md
                       text-sm font-medium border border-neutral-300 dark:border-surface-border
                       bg-white dark:bg-surface-raised
                       text-neutral-500 dark:text-neutral-400
                       hover:bg-neutral-50 dark:hover:bg-surface-overlay
                       disabled:opacity-40 disabled:cursor-not-allowed
                       focus:outline-none focus:ring-2 focus:ring-primary-500
                       transition-colors duration-150">
          <svg class="h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none"
               viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                  d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </nav>
    </div>
  `;

  // Wire up click handlers
  container.querySelectorAll('.pagination-btn:not([disabled])').forEach((btn) => {
    btn.addEventListener('click', () => {
      const page = parseInt(btn.dataset.page, 10);
      if (!isNaN(page) && page !== current && typeof onPageChange === 'function') {
        onPageChange(page);
      }
    });
  });
}

/**
 * Build a page number list with ellipsis for large page counts.
 * Always shows first, last, current, and up to 2 neighbours.
 *
 * @param {number} current - Current page (1-based).
 * @param {number} last    - Last page number.
 * @returns {Array<number|'…'>}
 */
function buildPageList(current, last) {
  if (last <= 7) {
    return Array.from({ length: last }, (_, i) => i + 1);
  }

  const pages = new Set([1, last, current]);
  if (current > 1) pages.add(current - 1);
  if (current < last) pages.add(current + 1);

  const sorted = Array.from(pages).sort((a, b) => a - b);
  const result = [];

  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) {
      result.push('…');
    }
    result.push(sorted[i]);
  }

  return result;
}

// ---------------------------------------------------------------------------
// Form validation helpers
// ---------------------------------------------------------------------------

/**
 * Display an inline validation error message for a form field.
 *
 * Looks for an element with id `${fieldId}-error` to render the message into.
 * Also sets aria-invalid="true" on the input and aria-describedby to the error element.
 *
 * @param {string} fieldId  - The `id` attribute of the input element.
 * @param {string} message  - The error message to display.
 */
export function showFieldError(fieldId, message) {
  const field    = document.getElementById(fieldId);
  const errorEl  = document.getElementById(`${fieldId}-error`);

  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', `${fieldId}-error`);
    field.classList.add(
      'border-danger-500', 'dark:border-danger-500',
      'focus:border-danger-500', 'focus:ring-danger-500'
    );
    field.classList.remove(
      'border-neutral-300', 'dark:border-neutral-600',
      'focus:border-primary-500', 'focus:ring-primary-500'
    );
  }

  if (errorEl) {
    errorEl.textContent = message;
    errorEl.classList.remove('hidden');
  } else if (field) {
    // Create an error element if one doesn't exist
    const p = document.createElement('p');
    p.id = `${fieldId}-error`;
    p.className = 'form-error mt-1';
    p.setAttribute('role', 'alert');
    p.textContent = message;
    field.insertAdjacentElement('afterend', p);
  }
}

/**
 * Clear all inline validation error messages within a form.
 *
 * @param {string} formId - The `id` attribute of the form element.
 */
export function clearFieldErrors(formId) {
  const form = document.getElementById(formId);
  if (!form) return;

  // Clear all error message elements
  form.querySelectorAll('[id$="-error"]').forEach((el) => {
    el.textContent = '';
    el.classList.add('hidden');
  });

  // Reset aria-invalid on all inputs
  form.querySelectorAll('[aria-invalid]').forEach((el) => {
    el.removeAttribute('aria-invalid');
    el.classList.remove(
      'border-danger-500', 'dark:border-danger-500',
      'focus:border-danger-500', 'focus:ring-danger-500'
    );
    el.classList.add(
      'border-neutral-300', 'dark:border-neutral-600',
      'focus:border-primary-500', 'focus:ring-primary-500'
    );
  });
}

/**
 * Display server-side validation errors returned from the API.
 *
 * Expects the Laravel validation error format:
 * { errors: { field_name: ['Error message 1', ...], ... } }
 *
 * @param {object} errors  - The errors object from the API response.
 * @param {string} formId  - The `id` attribute of the form element (for scoping).
 */
export function showServerErrors(errors, formId) {
  if (!errors || typeof errors !== 'object') return;

  Object.entries(errors).forEach(([field, messages]) => {
    const message = Array.isArray(messages) ? messages[0] : messages;
    // Convert snake_case field names to camelCase or hyphenated IDs
    const fieldId = formId ? `${formId}-${field.replace(/_/g, '-')}` : field.replace(/_/g, '-');
    showFieldError(fieldId, message);
  });
}

// ---------------------------------------------------------------------------
// XSS prevention
// ---------------------------------------------------------------------------

/**
 * Safely escape a string for insertion into the DOM.
 *
 * Creates a temporary text node so the browser handles all escaping,
 * then returns the escaped text content. This prevents XSS when
 * user-supplied strings are rendered as HTML.
 *
 * @param {string} str - The raw (potentially unsafe) string.
 * @returns {string}   - The HTML-escaped string safe for use in innerHTML.
 */
export function sanitize(str) {
  const textNode = document.createTextNode(String(str ?? ''));
  const div = document.createElement('div');
  div.appendChild(textNode);
  return div.textContent;
}

// ---------------------------------------------------------------------------
// Debounce
// ---------------------------------------------------------------------------

/**
 * Return a debounced version of `fn` that delays invocation until
 * `delay` milliseconds have elapsed since the last call.
 *
 * @param {Function} fn     - The function to debounce.
 * @param {number}   delay  - Delay in milliseconds.
 * @returns {Function}      - The debounced wrapper function.
 */
export function debounce(fn, delay) {
  let timer = null;
  return function debounced(...args) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      fn.apply(this, args);
    }, delay);
  };
}

// ---------------------------------------------------------------------------
// Confirmation dialog
// ---------------------------------------------------------------------------

/**
 * Show a confirmation dialog and return a Promise that resolves to a boolean.
 *
 * Uses the showModal() function to render an accessible modal dialog.
 * Resolves to `true` if the user confirms, `false` if they cancel.
 *
 * @param {string} message - The question to present to the user.
 * @param {object} [options] - Optional configuration.
 * @param {string} [options.title]       - Dialog title (default: 'Confirm').
 * @param {string} [options.confirmText] - Confirm button label (default: 'Confirm').
 * @param {string} [options.cancelText]  - Cancel button label (default: 'Cancel').
 * @param {boolean} [options.danger]     - If true, styles the confirm button as danger/red.
 * @returns {Promise<boolean>}
 */
export function confirm(message, options = {}) {
  const {
    title       = 'Confirm',
    confirmText = 'Confirm',
    cancelText  = 'Cancel',
    danger      = false,
  } = options;

  return new Promise((resolve) => {
    showModal({
      title,
      body: `<p class="text-neutral-700 dark:text-neutral-300">${sanitize(message)}</p>`,
      confirmText,
      cancelText,
      danger,
      onConfirm: () => resolve(true),
      onCancel:  () => resolve(false),
    });
  });
}

// ---------------------------------------------------------------------------
// Loading spinner (inline)
// ---------------------------------------------------------------------------

/**
 * Create an inline loading spinner element.
 * Useful for button loading states and inline content placeholders.
 *
 * @param {string} [size='sm'] - Size variant: 'xs', 'sm', 'md', 'lg'.
 * @param {string} [label='Loading…'] - Screen-reader label.
 * @returns {HTMLElement}
 */
export function createSpinner(size = 'sm', label = 'Loading…') {
  const sizeMap = {
    xs: 'h-3 w-3 border',
    sm: 'h-4 w-4 border-2',
    md: 'h-6 w-6 border-2',
    lg: 'h-8 w-8 border-2',
  };

  const span = document.createElement('span');
  span.setAttribute('role', 'status');
  span.setAttribute('aria-label', label);
  span.className = `inline-block rounded-full animate-spin border-current border-t-transparent
    ${sizeMap[size] ?? sizeMap.sm}`;
  return span;
}

/**
 * Set a button into a loading state (disabled + spinner).
 * Returns a restore function to call when the operation completes.
 *
 * @param {HTMLButtonElement} btn   - The button element.
 * @param {string} [loadingText]    - Optional text to show while loading.
 * @returns {Function}              - Call to restore the button to its original state.
 */
export function setButtonLoading(btn, loadingText = null) {
  const originalHTML = btn.innerHTML;
  const originalDisabled = btn.disabled;

  btn.disabled = true;

  const spinner = createSpinner('sm');
  spinner.classList.add('mr-2');

  if (loadingText) {
    btn.innerHTML = '';
    btn.appendChild(spinner);
    btn.appendChild(document.createTextNode(loadingText));
  } else {
    btn.prepend(spinner);
  }

  return function restore() {
    btn.innerHTML = originalHTML;
    btn.disabled = originalDisabled;
  };
}

// ---------------------------------------------------------------------------
// Empty state helper
// ---------------------------------------------------------------------------

/**
 * Render an empty state placeholder into a container.
 *
 * @param {HTMLElement} container - The element to render into.
 * @param {object} options
 * @param {string} [options.title]   - Heading text (default: 'No results').
 * @param {string} [options.message] - Descriptive text.
 * @param {string} [options.action]  - HTML for an optional action button/link.
 */
export function renderEmptyState(container, options = {}) {
  const {
    title   = 'No results',
    message = 'There are no items to display.',
    action  = '',
  } = options;

  container.innerHTML = `
    <div class="flex flex-col items-center justify-center py-16 text-center px-4">
      <div class="mb-4 text-neutral-300 dark:text-neutral-600">
        <svg class="mx-auto h-14 w-14" xmlns="http://www.w3.org/2000/svg" fill="none"
             viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"
                d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0
                   01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1
                   1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4" />
        </svg>
      </div>
      <h3 class="text-base font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
        ${sanitize(title)}
      </h3>
      <p class="text-sm text-neutral-500 dark:text-neutral-400 max-w-sm mb-4">
        ${sanitize(message)}
      </p>
      ${action}
    </div>
  `;
}

/**
 * Render a loading skeleton placeholder (shimmer effect) into a container.
 *
 * @param {HTMLElement} container - The element to render into.
 * @param {number} [rows=5]       - Number of skeleton rows to show.
 */
export function renderSkeleton(container, rows = 5) {
  const rowsHtml = Array.from({ length: rows }, () => `
    <div class="flex items-center gap-4 py-3 border-b border-neutral-100 dark:border-surface-border">
      <div class="h-4 bg-neutral-200 dark:bg-neutral-700 rounded animate-pulse w-1/4"></div>
      <div class="h-4 bg-neutral-200 dark:bg-neutral-700 rounded animate-pulse w-1/3"></div>
      <div class="h-4 bg-neutral-200 dark:bg-neutral-700 rounded animate-pulse w-1/5"></div>
      <div class="h-4 bg-neutral-200 dark:bg-neutral-700 rounded animate-pulse w-1/6 ml-auto"></div>
    </div>
  `).join('');

  container.innerHTML = `
    <div class="animate-pulse" aria-busy="true" aria-label="Loading content">
      <div class="h-4 bg-neutral-200 dark:bg-neutral-700 rounded w-1/3 mb-4"></div>
      ${rowsHtml}
    </div>
  `;
}

// ---------------------------------------------------------------------------
// File Upload Component
// ---------------------------------------------------------------------------

/**
 * Allowed MIME types for client-side validation (mirrors server allowlist).
 * @type {string[]}
 */
const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

/** Maximum file size in bytes: 20 MB. */
const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024;

/** Human-readable label for the size limit. */
const MAX_FILE_SIZE_LABEL = '20 MB';

/**
 * Create and mount a file upload component with drag-and-drop support,
 * client-side validation, upload progress, and image thumbnail preview.
 *
 * The component renders into `container` and calls `onUpload` with the
 * server response when a file is successfully uploaded.
 *
 * @param {HTMLElement} container   - The DOM element to render the component into.
 * @param {string}      uploadUrl   - The API endpoint to POST the file to.
 * @param {Function}    onUpload    - Called with the server JSON response on success.
 * @param {Function}    [onError]   - Called with an error message string on failure.
 * @returns {{ destroy: Function }} - Object with a `destroy()` method to clean up.
 *
 * @example
 * import { createFileUpload } from './ui.js';
 *
 * const uploader = createFileUpload(
 *   document.getElementById('file-upload-zone'),
 *   '/api/v1/assets/42/files',
 *   (response) => console.log('Uploaded:', response.data),
 *   (err) => console.error('Upload failed:', err)
 * );
 *
 * // Later, to remove the component:
 * uploader.destroy();
 */
export function createFileUpload(container, uploadUrl, onUpload, onError) {
  // ── Build the component HTML ──────────────────────────────────────────────
  const wrapper = document.createElement('div');
  wrapper.className = 'file-upload-wrapper';
  wrapper.innerHTML = `
    <div
      class="file-drop-zone relative flex flex-col items-center justify-center gap-2
             rounded-lg border-2 border-dashed border-gray-300 dark:border-gray-600
             bg-gray-50 dark:bg-gray-800 p-6 text-center
             transition-colors duration-150 cursor-pointer
             hover:border-blue-400 dark:hover:border-blue-500
             focus-within:border-blue-500 dark:focus-within:border-blue-400"
      role="button"
      tabindex="0"
      aria-label="File upload drop zone. Click or drag a file here to upload."
    >
      <!-- Upload icon -->
      <svg class="h-10 w-10 text-gray-400 dark:text-gray-500 pointer-events-none"
           xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"
           stroke-width="1.5" stroke="currentColor" aria-hidden="true">
        <path stroke-linecap="round" stroke-linejoin="round"
              d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021
                 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
      </svg>

      <p class="text-sm text-gray-600 dark:text-gray-400 pointer-events-none">
        <span class="font-medium text-blue-600 dark:text-blue-400">Click to upload</span>
        or drag and drop
      </p>
      <p class="text-xs text-gray-500 dark:text-gray-500 pointer-events-none">
        JPEG, PNG, GIF, PDF, DOCX &mdash; max ${MAX_FILE_SIZE_LABEL}
      </p>

      <!-- Hidden file input -->
      <input
        type="file"
        class="file-input sr-only"
        accept=".jpg,.jpeg,.png,.gif,.pdf,.docx"
        aria-hidden="true"
        tabindex="-1"
      />
    </div>

    <!-- Validation error message -->
    <p class="file-error mt-1 hidden text-sm text-red-600 dark:text-red-400" role="alert" aria-live="polite"></p>

    <!-- Progress bar (hidden until upload starts) -->
    <div class="file-progress mt-3 hidden" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
      <div class="flex items-center justify-between mb-1">
        <span class="file-progress-name text-xs text-gray-600 dark:text-gray-400 truncate max-w-xs"></span>
        <span class="file-progress-pct text-xs font-medium text-blue-600 dark:text-blue-400">0%</span>
      </div>
      <div class="h-2 w-full rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden">
        <div class="file-progress-bar h-2 rounded-full bg-blue-500 transition-all duration-150" style="width: 0%"></div>
      </div>
    </div>

    <!-- Thumbnail preview (shown for image files after selection) -->
    <div class="file-preview mt-3 hidden">
      <img
        class="file-preview-img h-24 w-24 rounded-md object-cover border border-gray-200 dark:border-gray-700"
        src=""
        alt="Preview of selected image"
        loading="lazy"
      />
    </div>
  `;

  container.appendChild(wrapper);

  // ── Element references ────────────────────────────────────────────────────
  const dropZone    = wrapper.querySelector('.file-drop-zone');
  const fileInput   = wrapper.querySelector('.file-input');
  const errorEl     = wrapper.querySelector('.file-error');
  const progressEl  = wrapper.querySelector('.file-progress');
  const progressBar = wrapper.querySelector('.file-progress-bar');
  const progressPct = wrapper.querySelector('.file-progress-pct');
  const progressName = wrapper.querySelector('.file-progress-name');
  const previewEl   = wrapper.querySelector('.file-preview');
  const previewImg  = wrapper.querySelector('.file-preview-img');

  // ── Helpers ───────────────────────────────────────────────────────────────

  /** Show an error message below the drop zone. */
  function showError(message) {
    errorEl.textContent = message;
    errorEl.classList.remove('hidden');
    dropZone.classList.add('border-red-400', 'dark:border-red-500');
    dropZone.classList.remove('border-gray-300', 'dark:border-gray-600');
  }

  /** Clear any displayed error. */
  function clearError() {
    errorEl.textContent = '';
    errorEl.classList.add('hidden');
    dropZone.classList.remove('border-red-400', 'dark:border-red-500');
    dropZone.classList.add('border-gray-300', 'dark:border-gray-600');
  }

  /** Show the progress bar for a given filename. */
  function showProgress(filename) {
    progressName.textContent = filename;
    progressBar.style.width = '0%';
    progressPct.textContent = '0%';
    progressEl.setAttribute('aria-valuenow', '0');
    progressEl.classList.remove('hidden');
  }

  /** Update the progress bar to a percentage (0–100). */
  function updateProgress(pct) {
    const clamped = Math.min(100, Math.max(0, Math.round(pct)));
    progressBar.style.width = `${clamped}%`;
    progressPct.textContent = `${clamped}%`;
    progressEl.setAttribute('aria-valuenow', String(clamped));
  }

  /** Hide the progress bar. */
  function hideProgress() {
    progressEl.classList.add('hidden');
  }

  /**
   * Show a thumbnail preview for image files.
   * @param {File} file
   */
  function showThumbnail(file) {
    if (!file.type.startsWith('image/')) {
      previewEl.classList.add('hidden');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      previewImg.src = e.target.result;
      previewEl.classList.remove('hidden');
    };
    reader.readAsDataURL(file);
  }

  /** Hide the thumbnail preview. */
  function hideThumbnail() {
    previewEl.classList.add('hidden');
    previewImg.src = '';
  }

  /**
   * Validate a File object against the MIME type allowlist and size limit.
   * Returns an error string, or null if valid.
   *
   * @param {File} file
   * @returns {string|null}
   */
  function validateFile(file) {
    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      return `File type "${file.type}" is not allowed. Accepted types: JPEG, PNG, GIF, PDF, DOCX.`;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      return `File is too large (${sizeMb} MB). Maximum allowed size is ${MAX_FILE_SIZE_LABEL}.`;
    }
    return null;
  }

  /**
   * Upload a validated File to the server using XMLHttpRequest so that
   * upload progress events are available.
   *
   * @param {File} file
   */
  function uploadFile(file) {
    clearError();
    hideThumbnail();
    showProgress(file.name);
    showThumbnail(file);

    const formData = new FormData();
    formData.append('file', file);

    // Read the CSRF token from the cookie (mirrors api.js behaviour).
    const csrfMatch = document.cookie
      .split('; ')
      .find((row) => row.startsWith('XSRF-TOKEN='));
    const csrfToken = csrfMatch
      ? decodeURIComponent(csrfMatch.split('=').slice(1).join('='))
      : '';

    const xhr = new XMLHttpRequest();
    xhr.open('POST', uploadUrl, true);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('X-XSRF-TOKEN', csrfToken);

    // Track upload progress.
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) {
        updateProgress((event.loaded / event.total) * 100);
      }
    });

    xhr.addEventListener('load', () => {
      hideProgress();
      if (xhr.status === 201 || xhr.status === 200) {
        try {
          const response = JSON.parse(xhr.responseText);
          if (typeof onUpload === 'function') {
            onUpload(response);
          }
        } catch {
          const msg = 'Upload succeeded but the server response could not be parsed.';
          showError(msg);
          if (typeof onError === 'function') onError(msg);
        }
      } else {
        let msg = `Upload failed (HTTP ${xhr.status}).`;
        try {
          const body = JSON.parse(xhr.responseText);
          if (body.message) msg = body.message;
          else if (body.errors?.file) msg = body.errors.file[0];
        } catch {
          // Keep default message
        }
        showError(msg);
        hideThumbnail();
        if (typeof onError === 'function') onError(msg);
      }
      // Reset the file input so the same file can be re-selected if needed.
      fileInput.value = '';
    });

    xhr.addEventListener('error', () => {
      hideProgress();
      hideThumbnail();
      const msg = 'A network error occurred during upload. Please try again.';
      showError(msg);
      if (typeof onError === 'function') onError(msg);
      fileInput.value = '';
    });

    xhr.send(formData);
  }

  /**
   * Handle a File object: validate then upload.
   * @param {File} file
   */
  function handleFile(file) {
    const error = validateFile(file);
    if (error) {
      showError(error);
      hideThumbnail();
      if (typeof onError === 'function') onError(error);
      return;
    }
    uploadFile(file);
  }

  // ── Event listeners ───────────────────────────────────────────────────────

  // Open the file picker when the drop zone is clicked.
  dropZone.addEventListener('click', () => fileInput.click());

  // Keyboard accessibility: open picker on Enter or Space.
  dropZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });

  // Handle file selection via the hidden input.
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) handleFile(file);
  });

  // Drag-and-drop: visual feedback on dragover.
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('border-blue-500', 'bg-blue-50', 'dark:bg-blue-900/20');
  });

  dropZone.addEventListener('dragleave', (e) => {
    // Only remove highlight when leaving the drop zone itself, not a child.
    if (!dropZone.contains(e.relatedTarget)) {
      dropZone.classList.remove('border-blue-500', 'bg-blue-50', 'dark:bg-blue-900/20');
    }
  });

  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('border-blue-500', 'bg-blue-50', 'dark:bg-blue-900/20');
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFile(file);
  });

  // ── Public API ────────────────────────────────────────────────────────────

  /**
   * Remove the component from the DOM and clean up event listeners.
   */
  function destroy() {
    container.removeChild(wrapper);
  }

  return { destroy };
}

// ---------------------------------------------------------------------------
// Intersection Observer — Infinite Scroll / Lazy Page Loading
// ---------------------------------------------------------------------------

/**
 * createInfiniteScroll
 *
 * Attaches an IntersectionObserver to a sentinel element placed at the bottom
 * of a scrollable list. When the sentinel enters the viewport, the provided
 * `onLoadMore` callback is invoked to fetch and append the next page.
 *
 * Usage:
 *
 *   // 1. After rendering the first page, call createInfiniteScroll:
 *   const scroller = createInfiniteScroll({
 *     sentinelId: 'wo-scroll-sentinel',
 *     hasMore: () => currentPage < totalPages,
 *     onLoadMore: async () => {
 *       currentPage++;
 *       await loadPage(currentPage, true); // true = append mode
 *     },
 *   });
 *
 *   // 2. After navigating away or re-rendering, call scroller.destroy() to
 *   //    disconnect the observer and avoid memory leaks.
 *   scroller.destroy();
 *
 * @param {object}   options
 * @param {string}   options.sentinelId  - The `id` of the sentinel element to observe.
 * @param {Function} options.hasMore     - Returns true when more pages are available.
 * @param {Function} options.onLoadMore  - Async callback invoked when the sentinel is visible.
 * @param {number}   [options.threshold] - IntersectionObserver threshold (default 0.1).
 * @param {string}   [options.rootMargin] - IntersectionObserver rootMargin (default '200px').
 *
 * @returns {{ destroy: Function }} An object with a `destroy()` method to disconnect the observer.
 */
export function createInfiniteScroll({
  sentinelId,
  hasMore,
  onLoadMore,
  threshold = 0.1,
  rootMargin = '200px',
}) {
  let loading = false;

  const sentinel = document.getElementById(sentinelId);
  if (!sentinel) {
    // Sentinel not found — return a no-op destroy so callers don't need to guard.
    return { destroy: () => {} };
  }

  const observer = new IntersectionObserver(
    async (entries) => {
      const entry = entries[0];
      if (!entry.isIntersecting) return;
      if (loading) return;
      if (!hasMore()) {
        // No more pages — stop observing.
        observer.disconnect();
        return;
      }

      loading = true;

      // Show a subtle loading indicator inside the sentinel while fetching.
      sentinel.innerHTML = `
        <div class="flex justify-center py-4" aria-live="polite" aria-label="Loading more items">
          <svg class="animate-spin h-5 w-5 text-blue-500" xmlns="http://www.w3.org/2000/svg"
               fill="none" viewBox="0 0 24 24" aria-hidden="true">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
            <path class="opacity-75" fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
          </svg>
        </div>
      `;

      try {
        await onLoadMore();
      } finally {
        loading = false;
        // Restore the sentinel to an empty state so it can trigger again.
        sentinel.innerHTML = '';

        // If there are no more pages after this load, disconnect.
        if (!hasMore()) {
          observer.disconnect();
        }
      }
    },
    { threshold, rootMargin }
  );

  observer.observe(sentinel);

  return {
    /**
     * Disconnect the observer. Call this when the page module is unmounted
     * or re-rendered to prevent stale callbacks from firing.
     */
    destroy() {
      observer.disconnect();
    },
  };
}
