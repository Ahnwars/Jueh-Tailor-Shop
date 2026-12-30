# Jueh Tailoring — Manual GCash Staging Setup

This staging site uses a simple manual GCash process. Customers look up an accepted order, see the shop's GCash QR code or number, transfer using GCash, then submit the GCash reference and a receipt screenshot.

**A screenshot is not proof of payment.** Customer submissions are saved as pending. The order balance changes only after the shop independently checks the incoming GCash transaction and records it.

## Staging URLs

- Customer staging site: https://jueh-tailoring-payment-staging.crissahnwarl.workers.dev/
- Health check: https://jueh-tailoring-payment-staging.crissahnwarl.workers.dev/api/health

## 1. Use a separate staging spreadsheet

1. Make a copy of the entire Jueh Tailoring production spreadsheet.
2. Name it `Jueh Tailoring - STAGING`.
3. Open the copied spreadsheet and confirm it has a separate container-bound Apps Script project.
4. Do not connect this staging site to the production spreadsheet.

## 2. Update the staging Apps Script files

In the copied spreadsheet, open **Extensions → Apps Script**. Replace the corresponding files with the versions from this branch:

- `apps-script/Code.gs`
- `apps-script/Messaging.gs`
- `apps-script/EmailNotifications.gs`

Create a fourth Apps Script file named `PaymentReceipts.gs` and copy:

- `apps-script/PaymentReceipts.gs`

Keep the files separate. This payment update adds a `PaymentSubmissions` sheet automatically when the customer flow first uses it. Existing orders and payment history are not cleared.

After adding the files, select `initializeManualGcashReceipts` in the Apps Script editor and click **Run** once. Authorize the requested Google Drive and Sheets access. This creates the `PaymentSubmissions` tab and private receipt folder before customers submit screenshots.

## 3. Apps Script Script Properties

In **Project Settings → Script Properties**, keep or add:

| Property | Value |
|---|---|
| `PORTAL_WORKER_SECRET` | The random staging-only value previously generated and stored in this Apps Script project |
| `OWNER_PASSCODE` | Existing owner passcode |
| `ADMIN_PASSCODE` | Existing administrator passcode |
| `OWNER_NOTIFY_EMAIL` | Optional owner email for queued receipt-submission alerts |

The staging spreadsheet menu uses the server-side `PORTAL_WORKER_SECRET` property to invoke the protected payment-recording action. It is not placed in browser code or Sheets cells.

PayMongo is no longer part of this payment flow. A `PAYMONGO_SECRET_KEY` or `PAYMONGO_LIVE_ENABLED` property is not needed.

## 4. Deploy the staging Apps Script

Deploy the copied Apps Script project as a Web App:

- Execute as: **Me**
- Who has access: **Anyone**

Copy the deployed URL ending in `/exec`. The current staging Worker variable already contains the staging URL supplied for this project. If the deployment URL changes, update `STAGING_APPS_SCRIPT_URL` in Cloudflare.

## 5. Configure the shop's public GCash payment details

Open **Cloudflare → Workers & Pages → jueh-tailoring-payment-staging → Settings → Variables and Secrets → Runtime Variables**.

Add these plain-text runtime variables. These are public payment instructions, not passwords:

| Variable | Value |
|---|---|
| `GCASH_NUMBER` | The shop's correct GCash receiving number |
| `GCASH_ACCOUNT_NAME` | The recipient name shown to customers in GCash |
| `GCASH_QR_IMAGE_URL` | Optional HTTPS direct image URL for the shop's GCash QR code |

The customer page can display the number, the QR image, or both. Use only payment details confirmed by the shop owner. The customer must check that the recipient name in GCash matches the shop before sending.

Do not put bank or wallet passwords, MPINs, OTPs, or account login credentials in Cloudflare variables.

## 6. Customer receipt flow

1. The shop accepts an order and enters the agreed total.
2. The customer opens order tracking using the Order ID and original contact.
3. For an accepted order with a remaining balance, the page displays the configured GCash number and/or QR.
4. The customer transfers money in GCash and submits the amount, GCash reference number, and a JPG, PNG, or WEBP receipt screenshot (maximum 4 MB).
5. The backend saves the image in the private Drive folder `Jueh Tailoring — Payment Receipts` and adds a row to `PaymentSubmissions` with status `Pending Verification`.
6. The customer's `Orders` balance and `PaymentHistory` do not change just because a screenshot was uploaded.

## 7. Shop review and recording

Open the `PaymentSubmissions` tab in the staging spreadsheet. Select the customer's pending row and open the private receipt file URL in column K. Independently check the shop's actual GCash transaction history. Match the received amount and reference.

Only after the actual funds are confirmed:

1. In the spreadsheet menu, choose **Jueh Payments → Record selected verified GCash receipt**.
2. Confirm the receipt reference and amount.
3. The script records the payment in `PaymentHistory`, updates `Orders` paid amount and balance, changes the submission status to `Recorded`, and applies the existing payment-verification notice flow.
4. If the menu reports an error after a payment was recorded, inspect `PaymentHistory` and `Orders` before retrying. Do not record the same receipt twice.

The screenshot is supporting evidence only. Never record or verify a payment based only on the uploaded image.

## 8. Health check

Open:

https://jueh-tailoring-payment-staging.crissahnwarl.workers.dev/api/health

Expected fields after setup:

- `environment: staging`
- `paymentMode: manual-gcash`
- `backendReachable: true` when the supplied Apps Script URL responds
- `backendConfigured: true` only when the manual-GCash code is deployed
- `manualGcashCodeInstalled: true` when the new Apps Script files are deployed
- `receiptSheetReady: true` after the PaymentSubmissions sheet is initialized
- `receiptFolderPrivate: true` when the receipt folder exists and is not publicly shared
- `manualGcashReady: true` only when the code, sheet, and private folder are all ready
- `gcashConfigured: true` once a number or QR image URL is set
- `livePayments: false`

A reachable Apps Script URL alone is not enough. Do not test receipt uploads until
`manualGcashReady` is `true`.

## Production boundary

- Do not change the production Worker or production Apps Script deployment.
- Do not connect the staging website to the production spreadsheet.
- Do not merge `payment-staging` into `main` as part of this setup.
