/*
 * common.js
 * Shared helpers for the Jueh Tailoring frontend.
 *
 * Public, read-only site status uses JSONP GET. Every action carrying
 * customer or administrative data uses a simple POST with a text/plain
 * JSON body, which Apps Script parses from e.postData.contents.
 */

const SHEETS_WEBAPP_URL =
  'https://script.google.com/macros/s/AKfycbxCI7z5Q4ouI3XZhbcV2V5nKGIYe0QlGiMQnoRLzF804Zm6xoxc4QjdXFZs2IlJY0aS/exec';

window.SHEETS_WEBAPP_URL = SHEETS_WEBAPP_URL;

const GET_TIMEOUT_MS = 15000;
const POST_TIMEOUT_MS = 30000;

/**
 * JSONP is intentionally restricted to the public read-only site-status action.
 * Do not use JSONP for customer information or administrative operations.
 */
function callApi(action, params) {
  if (action !== 'getSiteStatus') {
    return Promise.reject(new Error('This action must use the POST API.'));
  }

  return new Promise(function (resolve, reject) {
    const callbackName = 'jt_cb_' + Date.now() + '_' + Math.random().toString(36).slice(2);
    const query = Object.assign({}, params || {}, {
      action: action,
      callback: callbackName
    });

    const queryString = Object.keys(query)
      .map(function (key) {
        return encodeURIComponent(key) + '=' + encodeURIComponent(query[key]);
      })
      .join('&');

    const script = document.createElement('script');
    let settled = false;

    const timer = setTimeout(function () {
      finish();
      reject(new Error('The site-status service did not respond. Please refresh and try again.'));
    }, GET_TIMEOUT_MS);

    function finish() {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      delete window[callbackName];
      if (script.parentNode) script.parentNode.removeChild(script);
    }

    window[callbackName] = function (data) {
      finish();
      resolve(data);
    };

    script.onerror = function () {
      finish();
      reject(new Error('Could not load the site-status service. Check the Apps Script deployment.'));
    };

    script.src = SHEETS_WEBAPP_URL + '?' + queryString;
    document.body.appendChild(script);
  });
}

/**
 * Sends a simple cross-origin POST to Apps Script.
 *
 * The body is JSON, but the content type is text/plain so the browser does
 * not send a CORS preflight. Apps Script's mergedParams_() already parses
 * JSON from e.postData.contents. Fetch follows the Content Service redirect.
 */
function postApi(action, params) {
  const payload = Object.assign({}, params || {}, { action: action });
  const controller = new AbortController();
  const timer = setTimeout(function () {
    controller.abort();
  }, POST_TIMEOUT_MS);

  return fetch(SHEETS_WEBAPP_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain'
    },
    body: JSON.stringify(payload),
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'follow',
    signal: controller.signal
  })
    .then(function (response) {
      if (!response.ok) {
        throw new Error('The order service returned HTTP ' + response.status + '.');
      }
      return response.text();
    })
    .then(function (text) {
      let data;
      try {
        data = JSON.parse(text);
      } catch (err) {
        throw new Error(
          'The order service returned an unreadable response. Check the Apps Script deployment and browser console.'
        );
      }
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('The order service returned an invalid response.');
      }
      return data;
    })
    .catch(function (err) {
      if (err && err.name === 'AbortError') {
        throw new Error(
          'The server did not respond within 30 seconds. The request may still have been processed, so check your orders before submitting again.'
        );
      }
      if (err instanceof TypeError) {
        throw new Error(
          'The browser could not read the Google Apps Script response. This may be a CORS or deployment issue, not an internet connection problem.'
        );
      }
      throw err;
    })
    .finally(function () {
      clearTimeout(timer);
    });
}

/** Escapes text for insertion into HTML text nodes. */
function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Formats a timestamp the way customers in the Philippines expect to read it. */
function formatDate(value) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (isNaN(parsed)) return escapeHtml(value);
  return parsed.toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Today's date in the Philippines (UTC+8), as an ISO string like a date input expects. */
function phToday() {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().split('T')[0];
}

/**
 * Makes every internal link do a short fade-out before navigating, so page
 * changes don't feel like a jump cut. External links and #anchors are left alone.
 */
function enablePageTransitions() {
  document.querySelectorAll('a[href]').forEach(function (link) {
    const href = link.getAttribute('href');
    if (!href || href.charAt(0) === '#' || href.indexOf('http') === 0) return;

    link.addEventListener('click', function (event) {
      event.preventDefault();
      document.body.classList.add('leaving');
      setTimeout(function () {
        window.location.href = href;
      }, 300);
    });
  });
}

document.addEventListener('DOMContentLoaded', enablePageTransitions);
