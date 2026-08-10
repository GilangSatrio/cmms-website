/**
 * users.js — User Management module (Administrator only)
 *
 * Renders a paginated user list table with create/edit modal and
 * deactivate functionality. Only accessible to users with the
 * 'manage:users' permission.
 *
 * Imports:
 *   api, can  — from app.js
 *   showModal, showToast, sanitize — from ui.js
 */

import { api, can } from './app.js';
import { showModal, showToast, sanitize } from './ui.js';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/** @type {number} Current page number (1-indexed). */
let currentPage = 1;

/** @type {number} Total number of pages from the last API response. */
let totalPages = 1;

/** @type {HTMLElement|null} The container element passed to render(). */
let rootContainer = null;

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Render the user management page into the given container.
 *
 * @param {HTMLElement} container
 */
export default function render(container) {
  rootContainer = container;

  // Guard: only administrators may access this page
  if (!can('manage:users')) {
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
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <h1 class="text-2xl font-bold text-gray-900 dark:text-white">User Management</h1>
        <button
          id="btn-create-user"
          type="button"
          class="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700
                 text-white text-sm font-medium rounded-md shadow-sm
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
                 transition-colors duration-150"
          aria-label="Create new user"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/>
          </svg>
          New User
        </button>
      </div>

      <!-- User table -->
      <div class="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
        <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700" role="grid" aria-label="Users">
          <thead class="bg-gray-50 dark:bg-gray-800">
            <tr>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Name</th>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Email</th>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Role</th>
              <th scope="col" class="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Status</th>
              <th scope="col" class="px-4 py-3 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Actions</th>
            </tr>
          </thead>
          <tbody id="users-tbody" class="bg-white dark:bg-gray-900 divide-y divide-gray-200 dark:divide-gray-700">
            <tr>
              <td colspan="5" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                Loading users…
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Pagination controls -->
      <div id="users-pagination" class="mt-4 flex items-center justify-between" aria-label="Pagination">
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
          >
            Previous
          </button>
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
          >
            Next
          </button>
        </div>
      </div>
    </div>
  `;

  // Wire up events
  document.getElementById('btn-create-user').addEventListener('click', () => openUserModal(null));
  document.getElementById('btn-prev-page').addEventListener('click', () => loadPage(currentPage - 1));
  document.getElementById('btn-next-page').addEventListener('click', () => loadPage(currentPage + 1));

  // Initial data load
  loadPage(1);
}

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------

/**
 * Fetch users for the given page and re-render the table body.
 *
 * @param {number} page
 */
async function loadPage(page) {
  currentPage = page;

  const tbody = document.getElementById('users-tbody');
  if (!tbody) return;

  tbody.innerHTML = `
    <tr>
      <td colspan="5" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
        Loading…
      </td>
    </tr>
  `;

  try {
    const response = await api.get('/api/v1/users', { page });
    const users = response.data ?? [];
    totalPages = response.last_page ?? 1;
    const total = response.total ?? users.length;
    const from = response.from ?? 0;
    const to = response.to ?? 0;

    renderTable(users);
    renderPagination(from, to, total);
  } catch (err) {
    tbody.innerHTML = `
      <tr>
        <td colspan="5" class="px-4 py-8 text-center text-red-600 dark:text-red-400">
          Failed to load users: ${sanitize(err.message)}
        </td>
      </tr>
    `;
  }
}

// ---------------------------------------------------------------------------
// Table rendering
// ---------------------------------------------------------------------------

/**
 * Render user rows into the table body.
 *
 * @param {Array<object>} users
 */
function renderTable(users) {
  const tbody = document.getElementById('users-tbody');
  if (!tbody) return;

  if (!users.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="5" class="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
          No users found.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = users.map((user) => `
    <tr class="hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors duration-100">
      <td class="px-4 py-3 text-sm text-gray-900 dark:text-white font-medium">
        ${sanitize(user.name)}
      </td>
      <td class="px-4 py-3 text-sm text-gray-600 dark:text-gray-300">
        ${sanitize(user.email)}
      </td>
      <td class="px-4 py-3 text-sm">
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${roleBadgeClass(user.role)}">
          ${sanitize(formatRole(user.role))}
        </span>
      </td>
      <td class="px-4 py-3 text-sm">
        <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${user.is_active ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400' : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400'}">
          ${user.is_active ? 'Active' : 'Inactive'}
        </span>
      </td>
      <td class="px-4 py-3 text-sm text-right">
        <div class="flex items-center justify-end gap-2">
          <button
            type="button"
            class="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="edit"
            data-user-id="${sanitize(String(user.id))}"
            aria-label="Edit ${sanitize(user.name)}"
          >
            Edit
          </button>
          ${user.is_active ? `
          <button
            type="button"
            class="text-red-600 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300
                   text-xs font-medium focus:outline-none focus:underline"
            data-action="deactivate"
            data-user-id="${sanitize(String(user.id))}"
            data-user-name="${sanitize(user.name)}"
            aria-label="Deactivate ${sanitize(user.name)}"
          >
            Deactivate
          </button>
          ` : ''}
        </div>
      </td>
    </tr>
  `).join('');

  // Wire up row action buttons
  tbody.querySelectorAll('[data-action="edit"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const userId = parseInt(btn.dataset.userId, 10);
      openUserModal(userId);
    });
  });

  tbody.querySelectorAll('[data-action="deactivate"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const userId = parseInt(btn.dataset.userId, 10);
      const userName = btn.dataset.userName;
      confirmDeactivate(userId, userName);
    });
  });
}

// ---------------------------------------------------------------------------
// Pagination rendering
// ---------------------------------------------------------------------------

/**
 * Update pagination info text and button states.
 *
 * @param {number} from  First record index on this page.
 * @param {number} to    Last record index on this page.
 * @param {number} total Total record count.
 */
function renderPagination(from, to, total) {
  const info = document.getElementById('pagination-info');
  const prevBtn = document.getElementById('btn-prev-page');
  const nextBtn = document.getElementById('btn-next-page');

  if (info) {
    info.textContent = total > 0
      ? `Showing ${from}–${to} of ${total} users`
      : 'No users found';
  }

  if (prevBtn) {
    prevBtn.disabled = currentPage <= 1;
  }

  if (nextBtn) {
    nextBtn.disabled = currentPage >= totalPages;
  }
}

// ---------------------------------------------------------------------------
// Create / Edit modal
// ---------------------------------------------------------------------------

/**
 * Open the create or edit user modal.
 *
 * @param {number|null} userId  Pass null to open in create mode.
 */
async function openUserModal(userId) {
  const isEdit = userId !== null;
  let user = null;

  if (isEdit) {
    try {
      const response = await api.get(`/api/v1/users/${userId}`);
      user = response.data ?? response;
    } catch (err) {
      showToast(`Failed to load user: ${err.message}`, 'error');
      return;
    }
  }

  const modalBody = buildModalForm(user, isEdit);

  showModal({
    title: isEdit ? 'Edit User' : 'Create User',
    body: modalBody,
    confirmText: isEdit ? 'Save Changes' : 'Create User',
    cancelText: 'Cancel',
    onConfirm: () => handleModalSubmit(userId, isEdit),
  });
}

/**
 * Build the HTML string for the user create/edit form.
 *
 * @param {object|null} user   Existing user data (edit mode) or null (create mode).
 * @param {boolean}     isEdit
 * @returns {string}
 */
function buildModalForm(user, isEdit) {
  return `
    <form id="user-form" novalidate class="space-y-4">
      <!-- Name -->
      <div>
        <label for="user-name" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Full Name <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="text"
          id="user-name"
          name="name"
          required
          aria-required="true"
          aria-describedby="user-name-error"
          value="${sanitize(user?.name ?? '')}"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="Jane Smith"
        />
        <p id="user-name-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Email -->
      <div>
        <label for="user-email" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Email Address <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="email"
          id="user-email"
          name="email"
          required
          aria-required="true"
          aria-describedby="user-email-error"
          value="${sanitize(user?.email ?? '')}"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="jane@example.com"
          autocomplete="email"
        />
        <p id="user-email-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      <!-- Role -->
      <div>
        <label for="user-role" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Role <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <select
          id="user-role"
          name="role"
          required
          aria-required="true"
          aria-describedby="user-role-error"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        >
          <option value="" disabled ${!user ? 'selected' : ''}>Select a role…</option>
          <option value="technician"     ${user?.role === 'technician'     ? 'selected' : ''}>Technician</option>
          <option value="supervisor"     ${user?.role === 'supervisor'     ? 'selected' : ''}>Supervisor</option>
          <option value="administrator"  ${user?.role === 'administrator'  ? 'selected' : ''}>Administrator</option>
        </select>
        <p id="user-role-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>

      ${!isEdit ? `
      <!-- Password (create only) -->
      <div>
        <label for="user-password" class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Temporary Password <span class="text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          type="password"
          id="user-password"
          name="password"
          required
          aria-required="true"
          aria-describedby="user-password-error"
          minlength="8"
          class="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm
                 bg-white dark:bg-gray-700 text-gray-900 dark:text-white
                 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          placeholder="Minimum 8 characters"
          autocomplete="new-password"
        />
        <p id="user-password-error" class="hidden mt-1 text-xs text-red-600 dark:text-red-400" role="alert"></p>
      </div>
      ` : ''}
    </form>
  `;
}

// ---------------------------------------------------------------------------
// Modal form submission
// ---------------------------------------------------------------------------

/**
 * Validate and submit the user create/edit form.
 *
 * @param {number|null} userId
 * @param {boolean}     isEdit
 * @returns {boolean} Return false to keep the modal open on validation failure.
 */
async function handleModalSubmit(userId, isEdit) {
  if (!validateUserForm(isEdit)) {
    return false; // Keep modal open
  }

  const name     = document.getElementById('user-name')?.value.trim();
  const email    = document.getElementById('user-email')?.value.trim();
  const role     = document.getElementById('user-role')?.value;
  const password = document.getElementById('user-password')?.value;

  const payload = { name, email, role };
  if (!isEdit && password) {
    payload.password = password;
  }

  try {
    if (isEdit) {
      await api.put(`/api/v1/users/${userId}`, payload);
      showToast('User updated successfully.', 'success');
    } else {
      await api.post('/api/v1/users', payload);
      showToast('User created successfully.', 'success');
    }

    // Reload the current page to reflect changes
    loadPage(currentPage);
    return true; // Close modal
  } catch (err) {
    showToast(`Failed to save user: ${err.message}`, 'error');
    return false; // Keep modal open
  }
}

// ---------------------------------------------------------------------------
// Inline form validation
// ---------------------------------------------------------------------------

/**
 * Validate the user form fields and display inline error messages.
 *
 * @param {boolean} isEdit  True when editing (password field is absent).
 * @returns {boolean}       True if all fields are valid.
 */
function validateUserForm(isEdit) {
  let valid = true;

  // Helper: show or clear a field error
  function setError(fieldId, errorId, message) {
    const field = document.getElementById(fieldId);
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

  const name  = document.getElementById('user-name')?.value.trim() ?? '';
  const email = document.getElementById('user-email')?.value.trim() ?? '';
  const role  = document.getElementById('user-role')?.value ?? '';

  // Name
  setError('user-name', 'user-name-error', name ? null : 'Full name is required.');

  // Email — required + basic format check
  if (!email) {
    setError('user-email', 'user-email-error', 'Email address is required.');
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setError('user-email', 'user-email-error', 'Please enter a valid email address.');
  } else {
    setError('user-email', 'user-email-error', null);
  }

  // Role
  setError('user-role', 'user-role-error', role ? null : 'Please select a role.');

  // Password (create mode only)
  if (!isEdit) {
    const password = document.getElementById('user-password')?.value ?? '';
    if (!password) {
      setError('user-password', 'user-password-error', 'Password is required.');
    } else if (password.length < 8) {
      setError('user-password', 'user-password-error', 'Password must be at least 8 characters.');
    } else {
      setError('user-password', 'user-password-error', null);
    }
  }

  return valid;
}

// ---------------------------------------------------------------------------
// Deactivate confirmation
// ---------------------------------------------------------------------------

/**
 * Show a confirmation dialog before deactivating a user.
 *
 * @param {number} userId
 * @param {string} userName
 */
function confirmDeactivate(userId, userName) {
  showModal({
    title: 'Deactivate User',
    body: `
      <p class="text-sm text-gray-700 dark:text-gray-300">
        Are you sure you want to deactivate
        <strong class="font-semibold">${sanitize(userName)}</strong>?
        Their active sessions will be terminated immediately and they will no longer be able to log in.
      </p>
    `,
    confirmText: 'Deactivate',
    cancelText: 'Cancel',
    onConfirm: () => deactivateUser(userId, userName),
  });
}

/**
 * Call the deactivate API endpoint and reload the table.
 *
 * @param {number} userId
 * @param {string} userName
 */
async function deactivateUser(userId, userName) {
  try {
    await api.patch(`/api/v1/users/${userId}/deactivate`);
    showToast(`${userName} has been deactivated.`, 'success');
    loadPage(currentPage);
  } catch (err) {
    showToast(`Failed to deactivate user: ${err.message}`, 'error');
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Return a Tailwind badge class string for a given role.
 *
 * @param {string} role
 * @returns {string}
 */
function roleBadgeClass(role) {
  switch (role) {
    case 'administrator':
      return 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-400';
    case 'supervisor':
      return 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400';
    case 'technician':
    default:
      return 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300';
  }
}

/**
 * Format a role slug into a human-readable label.
 *
 * @param {string} role
 * @returns {string}
 */
function formatRole(role) {
  const labels = {
    technician:    'Technician',
    supervisor:    'Supervisor',
    administrator: 'Administrator',
  };
  return labels[role] ?? role;
}
