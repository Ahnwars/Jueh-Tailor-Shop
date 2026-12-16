/*
 * common.js
 * Shared helpers used on every page: talking to the Apps Script backend,
 * escaping text for safe HTML, formatting dates, and the page transition.
 */

const SHEETS_WEBAPP_URL =
  'https://script.google.com/macros/s/AKfycbw-v-GyQ100WTy1L36y4tRktdN326I-pF9kHnM2G2PU4lCGOaEaig8p6ICZrTlvVkPv/exec';

// Also expose on window so other scripts (home.js uploadDesignFile) can reach it
window.SHEETS_WEBAPP_URL = SHEETS_WEBAPP_URL;

const REQUEST_TIMEOUT_MS = 15000;

/**
 * Calls the Google Apps Script backend using JSONP (GitHub Pages is static,
 * so a normal fetch would get blocked by CORS). Resolves with whatever
 * object the script responds with, or rejects after a timeout / network error.
 */
function callApi(action, params, timeoutMs) {
  // getSiteStatus is the only action the backend allows over GET, so it's the
  // only one that still uses JSONP. Everything else (newOrder, lookupOrder,
  // getOrders, updateOrder, uploadFile, setSiteStatus, recoverOrderId) is
  // POST-only server-side, so sending those as GET/JSONP always failed with
  // a network error. Those now go through a real POST fetch instead.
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
        reject(new Error('timeout'));
      }, REQUEST_TIMEOUT_MS);

      function cleanup() {
        clearTimeout(timer);
        delete window[callbackName];
        if (script.parentNode) {
          script.parentNode.removeChild(script);
        }
      }

      window[callbackName] = function (data) {
        cleanup();
        resolve(data);
      };

      script.onerror = function () {
        cleanup();
        reject(new Error('network error'));
      };

      script.src = SHEETS_WEBAPP_URL + '?' + queryString;
      document.body.appendChild(script);
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, timeoutMs || REQUEST_TIMEOUT_MS);

  return fetch(SHEETS_WEBAPP_URL, {
    method: 'POST',
    // text/plain avoids a CORS preflight, which Apps Script doesn't handle.
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(Object.assign({ action: action }, params || {})),
    signal: controller.signal
  })
    .then(function (response) { return response.json(); })
    .finally(function () { clearTimeout(timer); });
}

/** Escapes a value for safe insertion into innerHTML. */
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
