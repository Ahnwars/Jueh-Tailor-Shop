# Jueh Tailoring — Isolated Payment Staging Setup

This environment is separate from the production customer website and production Worker. It accepts **test-mode payments only**. It must never be connected to the production spreadsheet or production Apps Script deployment.

## Staging URLs

- Customer staging site: https://jueh-tailoring-payment-staging.crissahnwarl.workers.dev/
- Health check: https://jueh-tailoring-payment-staging.crissahnwarl.workers.dev/api/health
- PayMongo test webhook: https://jueh-tailoring-payment-staging.crissahnwarl.workers.dev/api/payments/webhook

The staging Worker serves the customer pages from the `payment-staging` branch. Its backend and webhook are deliberately disabled until the shop owner configures a separate staging backend and test credentials.

## 1. Create an isolated spreadsheet and Apps Script deployment

The shop owner or authorized adult business representative should:

1. Make a **copy of the entire production Google spreadsheet**, not just individual tabs. Google copies the container-bound Apps Script project with the spreadsheet.
2. Name the copy clearly, for example `Jueh Tailoring - STAGING`.
3. Open the copied spreadsheet and verify that its Apps Script project is a separate copy.
4. In the copied script, confirm that the deployed source includes the current files from this branch: `Code.gs`, `Messaging.gs`, and `EmailNotifications.gs`.
5. In the copied Apps Script project, open **Project Settings → Script Properties** and configure:
   - `PORTAL_WORKER_SECRET`: a newly generated random secret of at least 32 characters. Do not reuse the production secret.
   - `PAYMONGO_SECRET_KEY`: the shop's PayMongo **test** secret key (`sk_test_...`).
   - `PAYMONGO_LIVE_ENABLED`: `FALSE`.
6. Do not copy production PayMongo keys or connect the staging script to the production spreadsheet.
7. Deploy the copied project as a **Web app**, executing as the owner, with access configured for the public customer site to call it.
8. Copy the new staging web-app URL ending in `/exec`.

The Apps Script project is owned and administered by the shop owner. Do not put its secrets in GitHub, browser code, Sheets cells, or ChatGPT.

## 2. Configure the staging Cloudflare Worker

Open **Cloudflare → Workers & Pages → jueh-tailoring-payment-staging → Settings → Variables and Secrets**.

Add this non-secret variable:

| Name | Value |
|---|---|
| `STAGING_APPS_SCRIPT_URL` | The new staging Apps Script `/exec` URL |

Add these as **Secrets**:

| Name | Value |
|---|---|
| `PORTAL_WORKER_SECRET` | The same newly generated staging-only secret stored in the staging Apps Script project |
| `PAYMONGO_TEST_WEBHOOK_SECRET` | The signing secret for the PayMongo test webhook |

Do not add production values to this Worker. Do not configure any live-mode secret here.

After saving the variables and secrets, deploy the Worker and open the health check. It should report:

- `environment: staging`
- `paymentMode: test-only`
- `backendConfigured: true`
- `webhookConfigured: true`
- `testKeyConfigured: true`
- `livePayments: false`

## 3. Register the PayMongo test webhook

The shop owner or authorized adult business representative must manage the PayMongo merchant account and its verification.

In the PayMongo dashboard's **Test Mode**, register the staging webhook URL above and subscribe to:

```
checkout_session.payment.paid
```

Copy that test webhook's signing secret into the Cloudflare Worker secret named `PAYMONGO_TEST_WEBHOOK_SECRET`.

The staging Worker rejects live-mode webhook events. It also checks the staging Apps Script privately before enabling the customer payment button; the check confirms that `PAYMONGO_SECRET_KEY` is a test key and live payments are disabled. The Apps Script test key must begin with `sk_test_`.

## 4. Test only with staging records

Create a clearly labelled dummy order in the staging spreadsheet. Confirm that the order is accepted and has a quotation before testing checkout.

Test these cases:

1. Order not accepted: checkout must be rejected.
2. No confirmed quotation or zero balance: checkout must be rejected.
3. Wrong Order ID or contact: checkout must be rejected.
4. Valid staging order: checkout should create a PayMongo test session.
5. Cancelled or failed checkout: the order must remain unpaid.
6. Verified test webhook: the payment ledger and order balance should update once.
7. Duplicate webhook: no duplicate payment record.
8. Live-mode webhook sent to staging: reject it.
9. Missing staging configuration: show a safe unavailable message, never fall back to production.

Do not test using real customer records, real wallet credentials, or a live payment. The customer page must show the order as paid only after the verified webhook is reconciled by the staging Apps Script.

## 5. Production boundary

- Do not change the production Worker `jueh-tailoring-portal`.
- Do not change the production Apps Script deployment or production spreadsheet.
- Do not merge `payment-staging` or `augustus-octavian` into `main` as part of staging setup.
- Do not enable live payments until the shop owner has reviewed the test results and explicitly approved a production release.
