# Jueh Tailoring — Release QA

## Automated checks

The `Release QA` GitHub Actions workflow runs on pushes to `main`, `b`, `augustus-octavian`, `payment-staging`, and `release/**`, and on pull requests targeting `main`.

It checks:
- JavaScript and Apps Script syntax with Node.js.
- Duplicate HTML IDs and missing local `href` / `src` targets.
- Presence of the configured Apps Script endpoint, customer GCash receipt-submission action, and payment-verification action in frontend and backend.
- Presence of the email-queue trigger installer and protection against the known subject-sanitizer regression.
- Payment-recording email wiring for partial payments and paid-in-full receipts.
- Owner-confirmed deadline handling, customer lookup display, and deadline email wiring.
- Per-recipient email cooldown and rolling daily notification limit.

These checks are source-level checks. They do not call the live Apps Script service, send an email, or exercise the website in a real browser. The stable release and maintenance rules are documented in `STABLE-RELEASE-POLICY.md`.

## Customer workflow — manual sign-off required

- [ ] Submit a test request and confirm exactly one Orders row.
- [ ] Confirm invalid name, contact, item and quantity are rejected.
- [ ] Confirm a filled hidden honeypot field is rejected and a normal customer submission with the field blank succeeds.
- [ ] Confirm the same contact cannot submit another request within the one-minute cooldown.
- [ ] Upload valid JPG, PNG, WEBP and PDF samples; reject unsupported and oversized files.
- [ ] Save and retrieve a test roster.
- [ ] Track using correct Order ID/contact; reject mismatched details.
- [ ] Recover Order ID with matching name/contact; test cooldown feedback.
- [ ] Confirm status descriptions for New, Ongoing and Done.
- [ ] Send and receive customer messages.
- [ ] Confirm status and note changes appear in OrderActivity.
- [ ] Confirm order email and status email queue behavior, including failed jobs.
- [ ] Confirm email Reply-To and shop contact information.
- [ ] Submit an order with a requested date; confirm the first email labels it as requested and pending shop confirmation.
- [ ] Set a confirmed deadline in the owner order card; confirm it appears in customer lookup and one deadline email is queued.
- [ ] Save the same confirmed deadline again; confirm no duplicate email is queued.
- [ ] Change the confirmed deadline; confirm one update email is queued.
- [ ] Record a partial payment, reconcile it against PaymentHistory, and confirm the customer receives a partial-payment email with the remaining balance.
- [ ] Record the remaining amount and confirm a paid-in-full receipt email is queued.
- [ ] Confirm quote-only saves (zero payment) do not send a payment email.
- [ ] Confirm repeated notification events are deduplicated and recipient throttling defers rather than discards excess emails.
- [ ] Verify the customer lookup shows PAYMENT VERIFIED separately from Paid / Partially Paid.
- [ ] Confirm only one customer payment-verification notice is queued/sent.

## Manual GCash test workflow checks

- [ ] Payment test display is hidden by default.
- [ ] The Apps Script project refuses receipt initialization/submission unless `JUEH_ENVIRONMENT=STAGING`.
- [ ] Before owner approval, the customer lookup shows no number and no QR placeholder.
- [ ] The owner can show the test display only after entering the correct `OWNER_PASSCODE` in the staging spreadsheet menu.
- [ ] After approval, only an accepted order with a confirmed quotation and remaining balance displays the fake test label and non-scannable QR placeholder.
- [ ] The screen explicitly says not to send money; no real GCash number, QR, wallet, or payment gateway is connected.
- [ ] A customer can upload a sample JPG/PNG/WEBP image with a test amount and fake reference label.
- [ ] Wrong Order ID/contact, unaccepted order, no quotation, over-balance amount, invalid reference, unsupported image type and oversized image are rejected.
- [ ] Test screenshots are saved in the private Drive folder; the PaymentSubmissions row starts as Pending Verification.
- [ ] Submitting a test screenshot does not update Amount Paid, Payment Status or PaymentHistory.
- [ ] Retrying the same request does not create a duplicate submission; reusing its request ID with changed amount/reference is rejected.
- [ ] The staging owner menu cannot record a test receipt as a real payment.
- [ ] The owner can hide the customer test display again; health/config status returns to not approved.
- [ ] The customer-facing panel is hidden again after owner approval is withdrawn.

This staging workflow is deliberately mock-only. It does not prove that a live GCash transaction can be received or verified. A live payment release requires a separate implementation and owner approval.

## Owner workflow — manual sign-off required

- [ ] An isolated staging management portal serves Owner and Admin pages from `payment-staging` and uses only the staging Apps Script URL and staging worker secret. Never use the production management portal to test staging data.
- [ ] Owner can sign in, search, filter, inspect uploads, view rosters and update orders.
- [ ] Admin-only site availability control rejects owner-only access.
- [ ] Inactivity logout works on owner and admin pages.
- [ ] Owner can find the OrderActivity and EmailQueue sheets.
- [ ] Email queue trigger installed and a real test email is received.
- [ ] Daily backup trigger installed and first backup verified.
- [ ] A backup copy can be opened and a restore test completed on a separate copy.

## Device, accessibility and security checks

- [ ] Mobile layouts checked at 320, 360, 390, 768 and desktop widths.
- [ ] Keyboard-only navigation and screen-reader labels checked.
- [ ] Reduced-motion preference checked.
- [ ] Contrast checked for text, buttons, form errors and status badges.
- [ ] Check owner/admin passcodes are unique, long, and only shared with authorized staff.
- [ ] Check spreadsheet and Drive permissions; hidden sheets are not access control.
- [ ] Review the privacy implications of Order ID/contact values in prefilled tracking links.
- [ ] Confirm public lookup and recovery cooldown behavior under repeated requests.

## Business/owner sign-off

- [ ] Confirm address, phone, email and Facebook page.
- [ ] Confirm the products actually offered and approve all photos.
- [ ] Confirm turnaround estimates and minimum quantities.
- [ ] Confirm prices, payment methods and deposit rules.
- [ ] Confirm pickup/delivery arrangements.
- [ ] Confirm cancellation, refund and alteration policies.
- [ ] Approve privacy notice, retention schedule and staff access list.
- [ ] Obtain owner approval before replacing test data with real customer use.

## Release gates

- The source QA workflow must pass on the exact pull-request head.
- The staging Apps Script project behind the configured Web App URL must contain the matching `Code.gs`, `Messaging.gs`, `EmailNotifications.gs`, and `PaymentReceipts.gs`, then be deployed as a new Web App version.
- The mock-only staging receipt flow, customer lookup, notifications and owner visibility controls must pass using isolated test data. Live GCash receiving and recording are excluded from this branch.
- The EmailQueue must show the test email as Sent; that status means MailApp accepted the send request, not that the customer read it or that it avoided spam filtering.
- SMS provider acceptance does not prove delivery to the customer's handset.
- A backup must be restored to a separate copy successfully.
- No repository-side check substitutes for a real browser/device test or owner approval.

## Known limitations

- Protected API calls still send a shared passcode from page memory. The inactivity logout is client-side and is not equivalent to server-managed sessions or Google-account authentication.
- Public order submissions reject a filled hidden honeypot field and apply a one-minute cooldown per normalized contact. Public lookup and recovery use per-input cooldowns. These are basic abuse controls, not IP-based rate limits, and do not stop distributed or human-driven abuse.
- The email queue applies deduplication and recipient-level delivery limits. These reduce notification floods but do not guarantee inbox placement.
- Prefilled tracking URLs contain the Order ID and customer contact in the query string. The lookup page removes those values from the visible URL after reading them, but the original link itself remains sensitive and must not be posted publicly.
- The email queue retries failed sends up to four attempts. A rare interruption after MailApp accepts a message but before the queue row is marked Sent can result in a duplicate retry.
- Customer and owner transactional email is deduplicated by event. The worker sends at most one email to the same recipient every two minutes and no more than eight in a rolling 24-hour window; excess jobs remain queued with a future NextAttemptAt rather than being discarded.
- These controls reduce accidental bursts but cannot guarantee inbox placement or prevent a recipient's mail provider from classifying messages as spam.
- Payment verification is separate from payment completion. The backend checks that the recorded payment summary matches the transaction ledger before marking it verified.


## Stable release requirements

- [ ] Freeze feature scope and record the exact candidate commit.
- [ ] Verify the deployed staging Worker version serves the candidate Worker source.
- [ ] Verify the staging Apps Script Web App is the matching deployment and points only to the staging spreadsheet.
- [ ] Verify test payment instructions remain hidden until the owner explicitly approves the test configuration.
- [ ] Verify all displayed test payment details are unmistakably fake and cannot transfer funds; do not use a real QR image in mock mode.
- [ ] Verify the mock workflow cannot be confused with a real customer payment or production payment record.
- [ ] Complete customer, owner, admin, file-preview, and payment flows in a real browser on desktop and mobile.
- [ ] Confirm the design/reference-file preview and full-file view/download work in both Owner and Admin portals.
- [ ] Confirm automatic backups run and restore successfully into a separate test copy.
- [ ] Record the frontend, Worker, and Apps Script deployment identifiers before owner sign-off.
- [ ] Confirm a rollback path for the frontend, Worker, Apps Script, and spreadsheet data.
- [ ] Obtain the shop owner's written approval before any production release.
