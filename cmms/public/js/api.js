/**
 * api.js — Centralized fetch wrapper
 *
 * Provides a unified `api` object for all HTTP communication with the
 * Laravel backend. Handles CSRF tokens, JSON encoding/decoding, and
 * consistent error handling including auth-expiry events.
 *
 * CSRF Protection (Requirement 13.1):
 *   Laravel sets an XSRF-TOKEN cookie on every response. This module reads
 *   that cookie and sends its value as the X-XSRF-TOKEN request header on
 *   all state-changing requests (POST, PUT, PATCH, DELETE). The backend's
 *   VerifyCsrfToken middleware validates this header and rejects requests
 *   with a missing or invalid token with HTTP 403.
 */

/**
 * Read the XSRF-TOKEN cookie set by Laravel's CSRF middleware.
 * @returns {string} The CSRF token value, or an empty string if not found.
 */
export function getCsrfToken() {
  const match = document.cookie
    .split('; ')
    .find((row) => row.startsWith('XSRF-TOKEN='));
  if (!match) return '';
  // Laravel URL-encodes the cookie value
  return decodeURIComponent(match.split('=').slice(1).join('='));
}

/**
 * Core fetch wrapper.
 *
 * @param {string} url        - Absolute or root-relative URL.
 * @param {string} method     - HTTP method (GET, POST, PUT, PATCH, DELETE).
 * @param {object|null} data  - Request body (serialised to JSON for non-GET).
 * @param {object} params     - Query-string parameters (for GET requests).
 * @returns {Promise<any>}    - Parsed JSON response body.
 * @throws {Error}            - On 403, 4xx, or 5xx responses.
 */
async function request(url, method, data = null, params = {}) {
  // Append query-string parameters for GET requests
  const fullUrl = new URL(url, window.location.origin);
  if (params && typeof params === 'object') {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        fullUrl.searchParams.set(key, value);
      }
    });
  }

  const isStateChanging = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(
    method.toUpperCase()
  );

  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  if (isStateChanging) {
    headers['X-XSRF-TOKEN'] = getCsrfToken();
  }

  const init = {
    method: method.toUpperCase(),
    headers,
    credentials: 'same-origin', // send session cookie
  };

  if (isStateChanging && data !== null) {
    init.body = JSON.stringify(data);
  }

  const response = await fetch(fullUrl.toString(), init);

  // Session expired — notify the app so it can redirect to login
  if (response.status === 401) {
    window.dispatchEvent(new CustomEvent('auth:expired'));
    throw new Error('Session expired. Please log in again.');
  }

  // Forbidden — throw with a clear message
  if (response.status === 403) {
    throw new Error('You do not have permission to perform this action.');
  }

  // Other error responses — extract server message when available
  if (!response.ok) {
    let message = `Request failed with status ${response.status}.`;
    try {
      const errorBody = await response.json();
      if (errorBody.message) {
        message = errorBody.message;
      } else if (errorBody.error) {
        message = errorBody.error;
      }
    } catch {
      // Response body was not JSON; keep the default message
    }
    throw new Error(message);
  }

  // 204 No Content — return null
  if (response.status === 204) {
    return null;
  }

  return response.json();
}

/**
 * Centralised API object.
 *
 * Usage:
 *   import { api } from './api.js';
 *   const user = await api.get('/api/v1/auth/me');
 *   await api.post('/api/v1/work-orders', { title: '...' });
 */
export const api = {
  /**
   * HTTP GET
   * @param {string} url
   * @param {object} [params] - Query-string key/value pairs.
   */
  get(url, params = {}) {
    return request(url, 'GET', null, params);
  },

  /**
   * HTTP POST
   * @param {string} url
   * @param {object} [data] - Request body.
   */
  post(url, data = null) {
    return request(url, 'POST', data);
  },

  /**
   * HTTP PUT
   * @param {string} url
   * @param {object} [data] - Request body.
   */
  put(url, data = null) {
    return request(url, 'PUT', data);
  },

  /**
   * HTTP PATCH
   * @param {string} url
   * @param {object} [data] - Request body.
   */
  patch(url, data = null) {
    return request(url, 'PATCH', data);
  },

  /**
   * HTTP DELETE
   * @param {string} url
   */
  del(url) {
    return request(url, 'DELETE');
  },
};
