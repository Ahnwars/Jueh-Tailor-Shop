# Jueh Tailoring — Manual GCash Test Staging Setup

## Purpose and safety boundary

This branch is a **mock-only test environment**. It does not connect to a GCash wallet, payment gateway, or real receiving account.

- No real GCash number is configured or displayed.
- No scannable payment QR exists. The QR panel is only a clearly marked, non-scannable placeholder.
- Test payment instructions remain hidden until the shop owner explicitly approves their display.
- Test receipt uploads are stored as pending test records in a private Drive folder.
- Test receipts cannot be recorded as real payments and cannot update Amount Paid or PaymentHistory.
- Never transfer money or upload a real payment receipt while testing this branch.

The mock-only behavior is intentional. Do not convert this staging branch into a live payment system by adding real GCash details.

## Staging URLs

- Customer staging site: https://jueh-tailoring-payment-staging.crissahnwarl.workers.dev/
- Health check: https://jueh-tailoring-payment-staging.crissahnwarl.workers.dev/api/health

## 1. Create an isolated staging spreadsheet

1. Make a copy of the shop's spreadsheet.
2. Name it `Jueh Tailoring - STAGING`.
3. Confirm the copied spreadsheet has a separate container-bound Apps Script project.
4. Confirm the staging spreadsheet and its Drive folders are not shared publicly.
5. Do not connect this staging Worker or Apps Script project to the production spreadsheet.

## 2. Install the staging Apps Script files

In the copied spreadsheet, open **Extensions → Apps Script**. Add or replace the matching files from this branch:

- `apps-script/Code.gs`
- `apps-script/Messaging.gs`
- `apps-script/EmailNotifications.gs`
- `apps-script/PaymentReceipts.gs`

Keep the files separate. Do not paste all source into one file.

## 3. Configure Script Properties

In **Apps Script → Project Settings → Script Properties**, set:

| Property | Value |
|---|---|
| `JUEH_ENVIRONMENT` | `STAGING` |
| `PORTAL_WORKER_SECRET` | The random staging-only value used by this staging project |
| `OWNER_PASSCODE` | The existing owner passcode |
| `ADMIN_PASSCODE` | The existing administrator passcode |
| `OWNER_NOTIFY_EMAIL` | Optional email address for test receipt-submission alerts |

Preserve the exact staging `PORTAL_WORKER_SECRET` already paired with the staging Worker. Never reuse a production secret.

Do not add `GCASH_NUMBER`, `GCASH_ACCOUNT_NAME`, `GCASH_QR_IMAGE_URL`, wallet passwords, MPINs, OTPs, or payment gateway credentials. This staging Worker ignores real payment configuration.

## 4. Initialize private test receipt storage

1. Select `initializeManualGcashReceipts` in the Apps Script editor.
2. Click **Run** and authorize the requested Sheets and Drive access.
3. Confirm the `PaymentSubmissions` tab exists.
4. Confirm the folder `Jueh Tailoring — Payment Receipts` exists and is private.

The initializer refuses to run unless `JUEH_ENVIRONMENT` is set to `STAGING`.

## 5. Deploy the staging Apps Script

Deploy the copied Apps Script project as a Web App:

- Execute as: **Me**
- Who has access: **Anyone**

Copy the deployed URL ending in `/exec`. The staging Worker must use this URL, not the production Apps Script URL. If the deployment URL changes, update only the staging Worker's `STAGING_APPS_SCRIPT_URL` binding.

After deploying, verify the Worker health endpoint reports:

- `environment: staging`
- `paymentMode: manual-gcash-test`
- `backendReachable: true`
- `stagingEnvironmentConfigured: true`
- `manualGcashReady: true`
- `receiptFolderPrivate: true`
- `mockPayments: true`
- `livePayments: false`
- `gcashQrConfigured: false`

Do not enable the customer display until these readiness checks pass.

## 6. Owner approval controls customer visibility

The display is hidden by default.

1. Open the staging spreadsheet using the shop owner's account.
2. Open the `Jueh Payments` spreadsheet menu.
3. Choose **Show customer test-payment display**.
4. Enter the `OWNER_PASSCODE` when prompted.
5. Confirm the health endpoint reports `gcashInstructionsApproved: true`.

Only an accepted order with a confirmed quotation and an outstanding balance can show the test panel. Customers see a fake test-only label and a non-scannable QR placeholder. They cannot obtain a real receiving number or QR from this branch.

To hide the test panel again, choose **Hide customer test-payment display** from the same menu and confirm with the owner passcode. Visibility defaults to hidden if the approval property is absent.

## 7. Test the customer receipt form

1. Use a test order in the staging spreadsheet.
2. Confirm the payment panel is hidden before owner approval.
3. Approve the test display and confirm the test panel appears only for an eligible order.
4. Submit a sample image, a test amount, and a clearly fake reference label.
5. Confirm the row is added to `PaymentSubmissions` with status `Pending Verification`.
6. Confirm the screenshot is stored in the private Drive folder.
7. Confirm the order balance, Amount Paid, and PaymentHistory do not change.
8. Confirm retrying the same request does not create duplicate rows or files.
9. Hide the test display and confirm it disappears for customers.

Do not use an actual GCash reference, actual payment screenshot, or real payment transaction during this test.

The staging Apps Script intentionally blocks the receipt-recording menu action. A pending test receipt must never be converted into a recorded payment.

## 8. Production boundary

- Do not deploy this branch to the production website.
- Do not connect the staging project to the production spreadsheet or Drive folder.
- Do not merge this mock-only payment code directly into `main`.
- Do not add real GCash details to the staging Worker.
- A future live-payment release requires a separate implementation, real details supplied and confirmed by the shop owner outside this staging code, owner sign-off, full end-to-end testing, and a documented rollback plan.
