# Apps Script update required for this branch

The frontend changes on `fix/apps-script-post-transport` use cross-origin POST requests with a `text/plain` JSON body. Your current backend already supports this: `mergedParams_(e)` parses JSON from `e.postData.contents`, and `doPost(e)` passes the parsed data to `handleRequest_(..., 'POST')`.

## 1. Add server-side admin verification

The updated `js/admin.js` no longer contains the demo strings `OWNER` and `ADMIN`. Owner access is checked by your existing `getOrders` action. The admin tab additionally calls a `verifyAdmin` action.

Inside `handleRequest_(p, method)`, add this block after the `if (method !== 'POST')` check and before the `getOrders` block:

```javascript
  if (action === 'verifyAdmin') {
    if (!isAdmin_(p.passcode)) return errorOut_('Invalid admin passcode.');
    return jsonOut_({ status: 'ok', role: 'admin' });
  }
```

This compares the supplied passcode against the server-side `ADMIN_PASSCODE` Script Property. Do not put that value in frontend JavaScript.

## 2. Confirm Script Properties

In Apps Script, open **Project Settings → Script Properties** and confirm these are configured:

- `OWNER_PASSCODE`: a unique, strong owner passcode.
- `ADMIN_PASSCODE`: a different, unique, strong admin passcode.
- `TEXTBEE_API_KEY` and `TEXTBEE_DEVICE_ID`: only if you use TextBee.

The frontend sends the entered passcode to the backend over POST. The browser no longer assumes fixed credentials.

## 3. Deploy the backend change

After adding `verifyAdmin`, use **Deploy → Manage deployments → Edit**, select **New version**, then deploy the web app. Keep the deployment configured to execute as the script owner and permit public access to the web app if customers need to place and track orders. The backend must continue to validate every protected operation itself.

## 4. Why the POST format is important

The frontend sends JSON in the POST body with the request content type set to `text/plain`. This is intentional: it avoids a browser CORS preflight, while the existing `mergedParams_(e)` parses the JSON body.

Google documents the Apps Script `doPost(e)` request body through `e.postData.contents` and documents the Content Service redirect behavior. The client follows redirects. A simple POST can still be blocked if the final response does not satisfy the browser's CORS checks; in that case a server-side proxy is required rather than changing protected operations back to GET.

## 5. Verify after deployment

1. Open the website and submit one test order without an attachment.
2. Confirm the order appears in the Orders sheet and the customer receives an Order ID.
3. Submit a second test with a JPG or PDF smaller than 5 MB.
4. Confirm the Drive file URL is written to the order row.
5. Test customer lookup, owner login, admin login, order update, and the site open/closed toggle.

Do not repeatedly resubmit after an uncertain timeout. Check the Orders sheet first to avoid duplicate customer records.
