/*
 * common.js
 * Shared helpers for the Jueh Tailoring frontend.
 *
 * Public read-only site status uses JSONP GET. All customer and
 * administrative operations use a form POST into a hidden iframe.
 * Apps Script returns an HTML bridge that posts the structured response
 * back with window.postMessage; no cross-origin fetch/CORS access is needed.
 */

const SHEETS_WEBAPP_URL =
  'https://script.google.com/macros/s/AKfycbxCI7z5Q4ouI3XZhbcV2V5nKGIYe0QlGiMQnoRLzF804Zm6xoxc4QjdXFZs2IlJY0aS/exec';

window.SHEETS_WEBAPP_URL = SHEETS_WEBAPP_URL;

const GET_TIMEOUT_MS = 15000;
const POST_TIMEOUT_MS = 45000;

function makeRequestId() {
  return 'jt_' + Date.now() + '_' + Math.random().toString(36).slice(2);
}

/**
 * JSONP is intentionally restricted to the public read-only site-status action.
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
 * Sends a traditional URL-encoded POST into a hidden iframe.
 *
 * Apps Script's doPost(e) receives the fields in e.parameter. The backend
 * must return an HtmlOutput bridge for _transport=iframe; that bridge sends
 * the JSON result to this page using postMessage. The source-window and
 * request ID checks prevent unrelated frames/messages from resolving a call.
 */
function postApi(action, params) {
  return new Promise(function (resolve, reject) {
    const requestId = makeRequestId();
    const frameName = 'jt_api_' + requestId;
    const iframe = document.createElement('iframe');
    const form = document.createElement('form');
    let settled = false;

    iframe.name = frameName;
    iframe.title = 'Jueh Tailoring request';
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText = 'position:absolute;width:0;height:0;border:0;left:-9999px;';
    form.method = 'POST';
    form.action = SHEETS_WEBAPP_URL;
    form.target = frameName;
    form.enctype = 'application/x-www-form-urlencoded';
    form.acceptCharset = 'UTF-8';
    form.style.display = 'none';

    const payload = Object.assign({}, params || {}, {
      action: action,
      _transport: 'iframe',
      _requestId: requestId
    });

    Object.keys(payload).forEach(function (key) {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = key;
      input.value = payload[key] === null || payload[key] === undefined
        ? ''
        : String(payload[key]);
      form.appendChild(input);
    });

    function cleanup() {
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      if (form.parentNode) form.parentNode.removeChild(form);
      // Remove the frame after the response has been processed.
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }

    function finish(error, data) {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve(data);
    }

    function onMessage(event) {
      if (event.source !== iframe.contentWindow) return;
      const message = event.data;
      if (!message || message.type !== 'JT_API_RESPONSE' || message.requestId !== requestId) return;
      if (!message.payload || typeof message.payload !== 'object') {
        finish(new Error('The order service returned an invalid response.'));
        return;
      }
      finish(null, message.payload);
    }

    const timer = setTimeout(function () {
      finish(new Error(
        'The server response could not be confirmed within 45 seconds. The request may still have been processed. Check the Orders sheet before trying again.'
      ));
    }, POST_TIMEOUT_MS);

    window.addEventListener('message', onMessage);
    document.body.appendChild(iframe);
    document.body.appendChild(form);

    try {
      form.submit();
    } catch (error) {
      finish(new Error('The browser could not submit the request to the order service.'));
    }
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

/** Makes every internal link do a short fade-out before navigating. */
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
