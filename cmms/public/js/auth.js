/**
 * auth.js — Login page module
 *
 * Renders the login form and handles authentication flow.
 * Session-based auth: no tokens stored client-side.
 */

import { api } from './api.js';
import { navigate } from './router.js';

/**
 * Render the login page into the given container element.
 *
 * @param {HTMLElement} container - The DOM element to render into.
 */
export default function render(container) {
  // The login page is rendered full-screen (topbar/sidebar already hidden by app.js).
  // Use a wrapper that fills the entire viewport independently.
  container.innerHTML = `
    <div class="fixed inset-0 flex items-center justify-center
                bg-neutral-50 dark:bg-surface px-4 py-12 overflow-y-auto">
      <div class="w-full max-w-md">

        <!-- Logo / branding -->
        <div class="text-center mb-8">
          <div class="inline-flex items-center justify-center w-14 h-14 rounded-full
                      bg-primary-100 dark:bg-primary-950 mb-4">
            <svg class="h-8 w-8 text-primary-600 dark:text-primary-400"
                 xmlns="http://www.w3.org/2000/svg" fill="none"
                 viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                    d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0
                       002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0
                       001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0
                       00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0
                       00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0
                       00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0
                       00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0
                       001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07
                       2.572-1.065z" />
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                    d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </div>
          <h1 class="text-3xl font-bold text-neutral-900 dark:text-neutral-100">CMMS</h1>
          <p class="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            Computerized Maintenance Management System
          </p>
        </div>

        <!-- Login card -->
        <div class="bg-white dark:bg-surface-raised shadow-md rounded-xl px-8 py-8
                    border border-neutral-200 dark:border-surface-border">
          <h2 class="text-xl font-semibold text-neutral-900 dark:text-neutral-100 mb-6">
            Sign in to your account
          </h2>

          <!-- Error banner -->
          <div id="login-error"
               role="alert"
               aria-live="polite"
               class="hidden mb-4 p-3 rounded-md
                      bg-danger-50 dark:bg-danger-900/30
                      border border-danger-200 dark:border-danger-700">
            <p id="login-error-text"
               class="text-sm text-danger-700 dark:text-danger-400"></p>
          </div>

          <!-- Login form -->
          <form id="login-form" novalidate>

            <!-- Email -->
            <div class="mb-4">
              <label for="login-email" class="form-label">Email address</label>
              <input type="email"
                     id="login-email"
                     name="email"
                     autocomplete="email"
                     required
                     aria-required="true"
                     aria-describedby="login-email-error"
                     class="form-input"
                     placeholder="you@example.com" />
              <p id="login-email-error"
                 class="hidden form-error"
                 role="alert"></p>
            </div>

            <!-- Password -->
            <div class="mb-6">
              <label for="login-password" class="form-label">Password</label>
              <input type="password"
                     id="login-password"
                     name="password"
                     autocomplete="current-password"
                     required
                     aria-required="true"
                     aria-describedby="login-password-error"
                     class="form-input"
                     placeholder="••••••••" />
              <p id="login-password-error"
                 class="hidden form-error"
                 role="alert"></p>
            </div>

            <!-- Submit -->
            <button type="submit"
                    id="login-submit"
                    class="btn-primary w-full justify-center">
              <span id="login-submit-text">Sign in</span>
              <svg id="login-spinner"
                   class="hidden animate-spin h-4 w-4 text-white"
                   xmlns="http://www.w3.org/2000/svg" fill="none"
                   viewBox="0 0 24 24" aria-hidden="true">
                <circle class="opacity-25" cx="12" cy="12" r="10"
                        stroke="currentColor" stroke-width="4"></circle>
                <path class="opacity-75" fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
              </svg>
            </button>

          </form>
        </div>

        <!-- Footer note -->
        <p class="mt-6 text-center text-xs text-neutral-400 dark:text-neutral-500">
          CMMS v1.0 &mdash; Computerized Maintenance Management System
        </p>
      </div>
    </div>
  `;

  // Wire up form submission
  const form       = document.getElementById('login-form');
  const submitBtn  = document.getElementById('login-submit');
  const spinner    = document.getElementById('login-spinner');
  const errorDiv   = document.getElementById('login-error');
  const errorText  = document.getElementById('login-error-text');
  const emailInput = document.getElementById('login-email');
  const passInput  = document.getElementById('login-password');

  /**
   * Show an inline error message in the error banner.
   * @param {string} message
   */
  function showError(message) {
    errorText.textContent = message;
    errorDiv.classList.remove('hidden');
    errorDiv.focus?.();
  }

  /**
   * Hide the error banner and clear field-level errors.
   */
  function clearErrors() {
    errorDiv.classList.add('hidden');
    errorText.textContent = '';

    document.getElementById('login-email-error').classList.add('hidden');
    document.getElementById('login-email-error').textContent = '';
    emailInput.removeAttribute('aria-invalid');

    document.getElementById('login-password-error').classList.add('hidden');
    document.getElementById('login-password-error').textContent = '';
    passInput.removeAttribute('aria-invalid');
  }

  /**
   * Set the loading state of the submit button.
   * @param {boolean} loading
   */
  function setLoading(loading) {
    submitBtn.disabled = loading;
    spinner.classList.toggle('hidden', !loading);
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors();

    const email    = emailInput.value.trim();
    const password = passInput.value;

    // Basic client-side validation
    let hasError = false;

    if (!email) {
      const emailErr = document.getElementById('login-email-error');
      emailErr.textContent = 'Email address is required.';
      emailErr.classList.remove('hidden');
      emailInput.setAttribute('aria-invalid', 'true');
      hasError = true;
    }

    if (!password) {
      const passErr = document.getElementById('login-password-error');
      passErr.textContent = 'Password is required.';
      passErr.classList.remove('hidden');
      passInput.setAttribute('aria-invalid', 'true');
      hasError = true;
    }

    if (hasError) return;

    setLoading(true);

    try {
      // api.js handles CSRF token automatically via X-XSRF-TOKEN header
      await api.post('/api/v1/auth/login', { email, password });

      // Session-based auth: nothing to store client-side
      // Navigate to dashboard and reload to re-initialise app state
      navigate('#/dashboard');
      window.location.reload();
    } catch (err) {
      setLoading(false);

      // Determine error type from the thrown Error message or status
      const message = err?.message ?? '';

      if (message.includes('429') || message.toLowerCase().includes('too many')) {
        showError('Too many login attempts. Please try again in 15 minutes.');
      } else if (
        message.includes('401') ||
        message.includes('422') ||
        message.toLowerCase().includes('credentials') ||
        message.toLowerCase().includes('incorrect') ||
        message.toLowerCase().includes('invalid')
      ) {
        showError('Invalid email or password.');
      } else if (message.toLowerCase().includes('deactivated')) {
        showError('Your account has been deactivated. Please contact an administrator.');
      } else {
        showError('An unexpected error occurred. Please try again.');
      }
    }
  });
}
