# Jueh Tailoring — PayMongo Hosted Checkout Setup

This integration adds PayMongo-hosted checkout for GCash and Maya to the customer order-tracking page. Customers are redirected to PayMongo; the website never collects wallet PINs, OTPs, passwords, card details, or GCash/Maya login information.

**This is implementation and setup documentation, not proof that payments are active.** The integration remains disabled until the shop owner completes provider onboarding, configures secrets, deploys the backend changes, and passes test-mode checks.

## 1. Merchant account requirements

The shop owner or authorized adult business representative must own and manage the PayMongo merchant account, identity/business verification, payment-method requests, API keys, and live-mode activation.

PayMongo's current account-capability rules say GCash and Maya e-wallet acceptance require a registered business type (Sole Proprietor, Partnership, One Person Corporation, or Corporation). Individual accounts cannot request these e-wallet methods. Requests are subject to provider approval. See the official [PayMongo account capabilities guide](https://docs.paymongo.com/docs/account-settings-account-capabilities).

In the PayMongo dashboard, the account owner should complete required business verification and confirm that both GCash and Maya are active under **Settings → Payment Methods** before using them in production.

## 2. Apps Script properties

In the Google Apps Script project bound to the Jueh Tailoring spreadsheet:

1. Open **Project Settings**.
2. Find **Script Properties**.
3. Add these properties:

| Property | Initial value |
|---|---|
| `PAYMONGO_SECRET_KEY` | The shop owner's PayMongo **test** secret key (`sk_test_...`) |
| `PAYMONGO_LIVE_ENABLED` | `FALSE` |

Do not put API keys in GitHub, HTML, JavaScript, Sheets, email, or ChatGPT. The secret key is read only by Apps Script at the server side.

## 3. Cloudflare Worker secrets

In Cloudflare, open **Workers & Pages → jueh-tailoring-portal → Settings → Variables and Secrets**. Add these as **Secrets**, not plaintext variables:

| Secret name | Initial setup |
|---|---|
| `PAYMONGO_TEST_WEBHOOK_SECRET` | Test-mode webhook signing secret from PayMongo |
| `PAYMONGO_LIVE_WEBHOOK_SECRET` | Leave unset until an approved live integration is prepared |

Keep the existing `APPS_SCRIPT_URL`, `PORTAL_WORKER_SECRET`, and `SESSION_SECRET` bindings. Do not replace or disclose them.

## 4. Register the test webhook

In the PayMongo dashboard, switch to **Test Mode**, open **Settings → Webhooks**, and register this HTTPS endpoint:

```
https://jueh-tailoring-portal.crissahnwarl.workers.dev/api/payments/webhook
```

Subscribe to:

```
checkout_session.payment.paid
```

Copy the signing secret shown for that test webhook into Cloudflare as `PAYMONGO_TEST_WEBHOOK_SECRET`. Never put the signing secret in the repository or customer browser.

The Worker validates the PayMongo signature on the raw request body using the test-mode signature before forwarding the event to Apps Script. The live-mode secret is stored separately and is not needed to test.

## 5. Deploy the backend code

The code in this branch is not automatically deployed to the live customer website or the production Worker.

### Google Apps Script
Deploy the updated `apps-script/Code.gs` to the web app deployment used by the site. Keep the existing deployment URL where possible. If a new URL is generated, update both:
- `js/common.js` → `SHEETS_WEBAPP_URL`
- Cloudflare Worker setting `APPS_SCRIPT_URL`

### Cloudflare Worker
Deploy the updated `cloudflare/worker.js` to the `jueh-tailoring-portal` Worker only after the test webhook secret has been configured. Preserve all current Worker bindings and secrets.

## 6. Test the customer flow

Use a clearly labelled test order and a test email address. The order must have a confirmed quotation and an outstanding balance.

1. Open the order-tracking page and look up the test order using its Order ID and original contact.
2. The **Pay remaining balance with GCash or Maya** button should appear.
3. Select it. The browser should redirect to a PayMongo-hosted checkout URL.
4. Complete an e-wallet test using PayMongo's test page. PayMongo's test environment moves no real money and does not require a real GCash or Maya account; the test page lets you choose **Authorize** or **Fail**.
5. Wait for the `checkout_session.payment.paid` webhook.
6. Check the order in Owner and Admin portals and the Google Sheets `Orders`, `PaymentHistory`, and `OnlinePayments` tabs.

Expected successful result:
- The recorded payment matches the outstanding balance.
- The payment method is identified as PayMongo GCash or PayMongo Maya.
- `Payment Verified` is true and the verifier is `PayMongo webhook`.
- The remaining balance and customer payment status update.
- Duplicate delivery of the same event does not create a second payment.

Also test a failed/cancelled checkout, duplicate webhook delivery, wrong webhook signature, mismatched amount, and a changed order balance while an old checkout is active. Failed or mismatched events must not mark the order as paid.

Official test guide: https://docs.paymongo.com/docs/payment-acceptance-testing

## 7. Live launch checklist

Do not enable real payments until all test cases pass and the shop owner approves the release.

The shop owner / authorized adult representative must:
- Confirm PayMongo business verification is complete and GCash/Maya show **Active**.
- Replace `PAYMONGO_SECRET_KEY` with the approved live secret key.
- Set `PAYMONGO_LIVE_ENABLED` to `TRUE` only after approving the live launch.
- Register the live-mode webhook and store its signing secret as `PAYMONGO_LIVE_WEBHOOK_SECRET`.
- Verify a small real transaction and refund/reconciliation process under the shop's own payment-provider account before broader use.

Never ask customers for an MPIN, PIN, password, OTP, or wallet login. Payment status must be based on the verified provider webhook and server-side records, not a screenshot or a success redirect.

## Technical flow

```text
Customer order tracking page
        |
        | Order ID + original contact
        v
Cloudflare Worker /api/payments/create-checkout
        |
        | trusted server-to-server request
        v
Google Apps Script
        |
        | server-side secret key
        v
PayMongo Hosted Checkout (GCash / Maya)
        |
        | signed checkout_session.payment.paid webhook
        v
Cloudflare Worker /api/payments/webhook
        |
        | signature validation + trusted forwarding
        v
Google Apps Script
        |
        +--> Orders
        +--> PaymentHistory
        +--> OnlinePayments
```

PayMongo reference documentation:
- Hosted Checkout: https://docs.paymongo.com/docs/payment-channels-hosted-checkout
- Webhook security: https://docs.paymongo.com/docs/developer-tools-webhook-setup-management
- Account capabilities: https://docs.paymongo.com/docs/account-settings-account-capabilities
