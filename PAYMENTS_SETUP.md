# Online payments (PayMongo test mode)

This branch adds hosted online checkout for GCash and Maya through PayMongo. It is a **test-mode integration only**. It does not enable live charges and it does not replace the shop's existing cash or manually recorded GCash payments.

## Customer flow

1. The customer submits an order request as usual.
2. The shop reviews the request, accepts it by setting the order to `Ongoing`, and enters the agreed total.
3. The customer opens Order Tracking and checks the order using the Order ID and original contact.
4. When the outstanding balance is greater than zero and checkout is configured, the page displays **Pay remaining balance with GCash or Maya**.
5. The customer is redirected to PayMongo's hosted checkout. PayMongo collects the wallet authorization; this website never asks for a wallet PIN or OTP.
6. The order is updated only after the Worker verifies PayMongo's signed `checkout_session.payment.paid` webhook.
7. The payment is recorded in `PaymentHistory` as `Online (PayMongo)`. The shop's existing payment-verification step remains separate.

A return to the website is not proof of payment. The success URL only tells the customer to check the order again.

## Required account and credentials

The shop owner or the adult legally responsible for the business must own and manage the PayMongo merchant account and complete any required business/KYC checks. Do not create a merchant account in a student's name.

Use PayMongo **test-mode** credentials first. Never put any API key or webhook signing secret in GitHub, HTML, browser JavaScript, screenshots, or chat.

### Cloudflare Worker secrets

For a separate staging Worker, add these encrypted secrets:

- `PAYMONGO_SECRET_KEY`: PayMongo test secret key (must start with `sk_test_`).
- `PAYMONGO_WEBHOOK_SECRET`: signing secret generated for the PayMongo webhook.
- `PAYMENT_WEBHOOK_TOKEN`: a separate random secret with at least 32 characters. Store the exact same value in Apps Script Script Properties as described below.

Add these non-secret Worker variables:

- `PAYMONGO_ENABLED` = `true`
- `PAYMONGO_MODE` = `test`

The Worker deliberately reports checkout as unavailable unless all required test secrets are present and the explicit enable flag is true. This branch currently rejects live-mode keys.

Keep existing Worker bindings/secrets such as `APPS_SCRIPT_URL`, `PORTAL_WORKER_SECRET`, and `SESSION_SECRET` configured for the staging environment. Do not overwrite the production Worker configuration for this branch.

### Apps Script staging deployment

Deploy the Apps Script source from this branch as a **separate staging web app**. In that Apps Script project's Script Properties, add:

- `PAYMENT_WEBHOOK_TOKEN`: the same random value added as the Cloudflare Worker secret.

Keep the staging Apps Script project's existing `PORTAL_WORKER_SECRET`, owner/admin credentials, spreadsheet ID, and other required Script Properties isolated from production. Configure the staging Worker `APPS_SCRIPT_URL` to this staging deployment URL.

Do not edit or repoint the production Apps Script deployment just to test this branch.

### PayMongo webhook

In the PayMongo test environment, register a webhook pointing to the staging Worker:

```
https://<your-staging-worker-host>/api/payments/webhook
```

Subscribe to `checkout_session.payment.paid`. Copy the signing secret into the staging Worker as `PAYMONGO_WEBHOOK_SECRET`. Use the exact staging URL shown by Cloudflare; do not configure the production Worker until the release is approved.

## Before any live release

This branch is not production-ready until all of the following have been completed:

- The shop owner has approved the merchant account, fees, refund handling, cancellation policy, and customer-facing payment terms.
- A staging Apps Script deployment, staging Worker, and PayMongo test webhook have been configured.
- Test payments for both GCash and Maya have been exercised using the provider's test environment, with no real money involved.
- Duplicate webhook deliveries are tested and do not double-record a payment.
- Invalid signatures, old timestamps, mismatched order references, mismatched amounts, and non-PHP currency are rejected.
- The customer tracking page, payment history, balance, owner dashboard, admin dashboard, and notification flow are checked together.
- The live-mode release is reviewed and deliberately enabled by the shop owner with the appropriate merchant account and live credentials. This code currently blocks live mode; do not bypass that guard as a test shortcut.

## Implementation boundaries

- The customer browser sends only Order ID and contact to the Worker. It never receives the PayMongo secret key or webhook secret.
- The Worker re-reads the order from Apps Script and computes the outstanding balance server-side. It does not accept an amount from the browser.
- Online payment entries require both a valid PayMongo webhook signature and the separate `PAYMENT_WEBHOOK_TOKEN` known only to the staging Worker and Apps Script.
- PayMongo idempotency and the Apps Script payment-history check protect against retrying the same checkout/payment event twice.
- If the shop records another manual payment while a checkout is already in progress, stop and reconcile the order before asking the customer to retry. The outstanding balance may have changed after checkout was created.
