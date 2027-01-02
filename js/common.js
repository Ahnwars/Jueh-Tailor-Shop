/*
 * common.js
 * Shared helpers used on every page: talking to the Apps Script backend,
 * escaping text for safe HTML, formatting dates, and the page transition.
 */

const SHEETS_WEBAPP_URL =
  'https://script.google.com/macros/s/AKfycbywRaHZ6ad9LeO1Ql_tHPUOO2uaMfux8UsUaE4iQ3gGvL0CuA3vz-8-BXH-STmgGXM/exec';

// Also expose on window so other scripts (home.js uploadDesignFile) can reach it
window.SHEETS_WEBAPP_URL = SHEETS_WEBAPP_URL;

const REQUEST_TIMEOUT_MS = 30000;

const MANAGEMENT_PORTAL_ORIGIN =
  'https://jueh-tailoring-portal.crissahnwarl.workers.dev';

function isManagementPortal() {
  return window.location.origin === MANAGEMENT_PORTAL_ORIGIN;
}

/**
 * Management pages run on the Cloudflare Worker origin. Their requests use
 * the HttpOnly session cookie; no passcode or Worker secret is sent by the
 * browser. Public customer pages continue using the Apps Script transport.
 */
function callManagementApi_(action, params, timeoutMs) {
  const requestTimeout = Number(timeoutMs) > 0 ? Number(timeoutMs) : REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = window.setTimeout(function () { controller.abort(); }, requestTimeout);
  const safeParams = Object.assign({}, params || {});
  delete safeParams.passcode;
  delete safeParams.portalWorkerSecret;
  delete safeParams.portalRole;

  return fetch('/api/backend', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: action, params: safeParams }),
    signal: controller.signal
  }).then(function (response) {
    return response.json().catch(function () {
      return { status: 'error', message: 'The management service returned an unreadable response.' };
    }).then(function (data) {
      if (response.status === 401) {
        window.location.replace('/');
      }
      return data;
    });
  }).catch(function (error) {
    if (error && error.name === 'AbortError') throw new Error('Request timed out.');
    throw error;
  }).finally(function () {
    window.clearTimeout(timer);
  });
}

/**
 * Calls the Google Apps Script backend using JSONP (GitHub Pages is static,
 * so a normal fetch would get blocked by CORS). Resolves with whatever
 * object the script responds with, or rejects after a timeout / network error.
 */
function callApi(action, params, timeoutMs) {
  const requestTimeout = Number(timeoutMs) > 0 ? Number(timeoutMs) : REQUEST_TIMEOUT_MS;

  if (isManagementPortal()) {
    return callManagementApi_(action, params || {}, requestTimeout);
  }

  // Site status is the only endpoint intentionally exposed through GET/JSONP.
  if (action === 'getSiteStatus') {
    return new Promise(function (resolve, reject) {
      const callbackName = 'jt_cb_' + Date.now() + '_' + Math.random().toString(36).slice(2);
      const query = Object.assign({ action: action, callback: callbackName }, params || {});
      const queryString = Object.keys(query)
        .map(function (key) {
          return encodeURIComponent(key) + '=' + encodeURIComponent(query[key]);
        })
        .join('&');

      const script = document.createElement('script');
      const timer = setTimeout(function () {
        cleanup();
        reject(new Error('Request timed out.'));
      }, requestTimeout);

      function cleanup() {
        clearTimeout(timer);
        delete window[callbackName];
        if (script.parentNode) script.parentNode.removeChild(script);
      }

      window[callbackName] = function (data) {
        cleanup();
        resolve(data);
      };
      script.onerror = function () {
        cleanup();
        reject(new Error('Could not reach the Apps Script endpoint.'));
      };
      script.src = SHEETS_WEBAPP_URL + '?' + queryString;
      document.body.appendChild(script);
    });
  }

  // Apps Script may redirect POST responses to a Google-hosted URL. A normal
  // fetch cannot reliably read that cross-origin response, so submit through a
  // hidden iframe and receive the JSON result with postMessage.
  return postApiViaIframe_(action, params || {}, requestTimeout);
}

/**
 * Sends a POST request through a hidden form/iframe to avoid the Apps Script
 * cross-origin response restriction. The backend must return an HtmlOutput
 * containing a jt-api-result postMessage for responseMode=iframe.
 */
function postApiViaIframe_(action, params, timeoutMs) {
  return new Promise(function (resolve, reject) {
    const requestId = 'jt_api_' + (window.crypto && typeof window.crypto.randomUUID === 'function' ? window.crypto.randomUUID().replace(/-/g, '') : Date.now() + '_' + Math.random().toString(36).slice(2));
    const frameName = 'jt_api_frame_' + requestId;
    const iframe = document.createElement('iframe');
    const form = document.createElement('form');
    let settled = false;

    iframe.name = frameName;
    iframe.style.display = 'none';
    iframe.setAttribute('aria-hidden', 'true');

    form.method = 'POST';
    form.action = SHEETS_WEBAPP_URL;
    form.target = frameName;
    form.enctype = 'application/x-www-form-urlencoded';
    form.style.display = 'none';

    const fields = {
      responseMode: 'iframe',
      requestId: requestId,
      payload: JSON.stringify(Object.assign({}, params, { action: action }))
    };

    Object.keys(fields).forEach(function (key) {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = key;
      input.value = fields[key];
      form.appendChild(input);
    });

    function cleanup() {
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      if (form.parentNode) form.parentNode.removeChild(form);
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }

    function finish(callback, value) {
      if (settled) return;
      settled = true;
      cleanup();
      callback(value);
    }

    function isTrustedAppsScriptMessageOrigin_(origin) {
      try {
        const parsed = new URL(String(origin || ''));
        const hostname = parsed.hostname.toLowerCase();
        return parsed.protocol === 'https:' && (
          hostname === 'script.google.com' ||
          hostname === 'script.googleusercontent.com' ||
          hostname.endsWith('.script.googleusercontent.com')
        );
      } catch (error) {
        return false;
      }
    }

    function onMessage(event) {
      // Apps Script may redirect the response into a Google-hosted sandbox.
      // Accept only the documented Apps Script host family and this request's
      // unpredictable one-time ID; do not trust arbitrary window messages.
      if (!isTrustedAppsScriptMessageOrigin_(event.origin)) return;

      const data = event.data;
      if (
        !data ||
        typeof data !== 'object' ||
        Array.isArray(data) ||
        data.type !== 'jt-api-result' ||
        data.requestId !== requestId ||
        !Object.prototype.hasOwnProperty.call(data, 'result') ||
        !data.result ||
        typeof data.result !== 'object' ||
        Array.isArray(data.result)
      ) return;

      finish(resolve, data.result);
    }

    const timer = setTimeout(function () {
      finish(reject, new Error('Apps Script request timed out.'));
    }, timeoutMs);

    window.addEventListener('message', onMessage);
    document.body.appendChild(iframe);
    document.body.appendChild(form);

    try {
      form.submit();
    } catch (error) {
      finish(reject, error);
    }
  });
}

/** Escapes a value for safe insertion into innerHTML. */
function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Formats a timestamp the way customers in the Philippines expect to read it. */
function formatDate(value) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (isNaN(parsed)) return escapeHtml(value);
  return parsed.toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Shows "(3)" in the browser tab title when there are unread messages. */
var jtUnread = { orders: 0, chats: 0 };
var jtBaseTitle = document.title;
function jtSetUnread(kind, count) {
  jtUnread[kind] = count;
  const total = jtUnread.orders + jtUnread.chats;
  document.title = (total ? '(' + total + ') ' : '') + jtBaseTitle;
}

/** Sizes shared by the order form and the owner board (kids sizes are numbers). */
var ROSTER_KID_SIZES = ['4', '6', '8', '10', '12', '14'];
var ROSTER_ADULT_SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'];
var ROSTER_SIZE_ORDER = ROSTER_KID_SIZES.concat(ROSTER_ADULT_SIZES);

function sizeLabel(size) {
  return ROSTER_KID_SIZES.indexOf(size) !== -1 ? 'Kids ' + size : size;
}

/** "M ×5 · L ×4" from a {size: count} map, in a sensible size order. */
function sizeSummary(counts, separator) {
  return ROSTER_SIZE_ORDER.filter(function (s) { return counts[s]; })
    .map(function (s) { return sizeLabel(s) + '×' + counts[s]; }).join(separator || ', ');
}

/** Date only, in Philippine time. Returns plain text — callers escape it. */
function formatDay(value) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (isNaN(parsed)) return String(value);
  return parsed.toLocaleDateString('en-PH', { dateStyle: 'medium', timeZone: 'Asia/Manila' });
}

/** Chat bubbles shared by the customer page and the owner board. */
function renderThread(messages, mine) {
  if (!messages || !messages.length) {
    return '<div class="chat-empty">No messages yet.</div>';
  }
  return messages.map(function (m) {
    const isMine = m.sender === mine;
    const who = isMine ? 'You' : (m.sender === 'owner' ? 'Jueh Tailoring' : 'Customer');
    return '<div class="bubble-row ' + (isMine ? 'mine' : 'theirs') + '">' +
      '<div class="bubble">' + escapeHtml(m.text) + '</div>' +
      '<div class="bubble-time">' + who + ' · ' + formatDate(m.timestamp) + '</div>' +
    '</div>';
  }).join('');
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
