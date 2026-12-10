# Apps Script update required for this branch

The frontend uses a traditional URL-encoded HTML form POST targeted at a hidden iframe. This avoids browser CORS restrictions on reading cross-origin `fetch()` responses. The current backend already reads form fields from `e.parameter` in `mergedParams_(e)`.

Two small backend changes are required before this branch can work fully: an iframe response bridge in `doPost`, and a server-side `verifyAdmin` action.

## 1. Add the iframe response helper

Add this helper anywhere at top level in the Apps Script project:

```javascript
function iframeResponse_(result, requestId) {
  var id = String(requestId || '');
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) {
    return HtmlService.createHtmlOutput('Invalid request identifier.')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }

  var payload;
  try {
    payload = JSON.parse(result.getContent());
  } catch (err) {
    payload = { status: 'error', message: 'The server returned an invalid response.' };
  }

  // Escape characters that could break out of the inline script if customer
  // data contains HTML/script-like text.
  var message = JSON.stringify({
    type: 'JT_API_RESPONSE',
    requestId: id,
    payload: payload
  }).replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\\u2028/g, '\\u2028')
    .replace(/\\u2029/g, '\\u2029');

  var html = '<!doctype html><html><head><meta charset="utf-8"></head><body>' +
    '<script>window.parent.postMessage(' + message + ', "*");<\\/script>' +
    '</body></html>';

  return HtmlService.createHtmlOutput(html)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
```

## 2. Replace doPost(e)

Replace the existing `doPost(e)` with:

```javascript
function doPost(e) {
  var params = mergedParams_(e);
  var result = handleRequest_(params, 'POST');

  if (String(params._transport || '') === 'iframe') {
    return iframeResponse_(result, params._requestId);
  }

  return result;
}
```

The parent page only accepts messages from the exact iframe created for that request and checks its unique request ID. The iframe response uses `postMessage` because the browser does not allow the parent page to read the iframe's cross-origin document directly.

## 3. Add server-side admin verification

Inside `handleRequest_(p, method)`, add this block after the `if (method !== 'POST')` check and before the `getOrders` block:

```javascript
  if (action === 'verifyAdmin') {
    if (!isAdmin_(p.passcode)) return errorOut_('Invalid admin passcode.');
    return jsonOut_({ status: 'ok', role: 'admin' });
  }
```

This checks the supplied passcode against the server-side `ADMIN_PASSCODE` Script Property. Do not put that value in frontend JavaScript.

## 4. Confirm Script Properties

In Apps Script, open **Project Settings → Script Properties** and confirm:

- `OWNER_PASSCODE`: a unique, strong owner passcode.
- `ADMIN_PASSCODE`: a different, unique, strong admin passcode.
- `TEXTBEE_API_KEY` and `TEXTBEE_DEVICE_ID`: only if you use TextBee.

Owner access is checked by the existing `getOrders` action. Admin access is checked by `verifyAdmin`; protected site-status changes still call `isAdmin_(p.passcode)` on the backend.

## 5. Deploy the backend

After making the changes, use **Deploy → Manage deployments → Edit**, select **New version**, and deploy the web app. Keep it configured to execute as the script owner and permit public access if customers need to place and track orders. The backend must continue validating every protected operation itself.

## 6. Verify after deployment

1. Open the website and submit one test order without an attachment.
2. Confirm the order appears in the Orders sheet and the customer receives an Order ID.
3. Submit a second test with a JPG or PDF smaller than 5 MB.
4. Confirm the Drive file URL is written to the order row.
5. Test customer lookup, owner login, admin login, order update, and the site open/closed toggle.

Do not repeatedly resubmit after an uncertain timeout. Check the Orders sheet first to avoid duplicate customer records.
