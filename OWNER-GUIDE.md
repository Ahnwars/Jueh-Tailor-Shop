# Jueh Tailoring — Owner Operations Guide

This guide describes the website workflow. It does not replace practical training from the shop owner or legal/accounting advice.

## Customer order requests
1. Review the request in the owner dashboard.
2. Confirm the design, spelling, sizes, quantity, price, payment terms and target date with the customer.
3. Treat the customer's **Requested by** date as a request, not a confirmed promise.
4. Set the shop-approved date in **Confirmed deadline** on the order card, then select **Confirm / update deadline**. This sends a customer email when an email address is saved.
5. Update the confirmed deadline and notify the customer promptly if the schedule changes.
6. A submitted form is an inquiry, not automatic acceptance of an order.
7. Keep the Order ID with the customer conversation.

## Review and update an order
1. Open `owner.html` and sign in with the owner passcode.
2. Search by Order ID, customer name or item.
3. Review contact details, quantity, requested date, design details and uploaded file.
4. Open the roster for team orders with player names, numbers and sizes.
5. Update status accurately: New = awaiting review; Ongoing = accepted and in production; Done = complete and ready for agreed handover.
6. Use customer notes for concise, non-sensitive updates.

## Owner and administrator access
- The owner passcode opens the owner dashboard for order handling and payment records.
- The separate admin passcode opens the admin dashboard and is required to change whether the public site accepts new orders.
- The site-availability restriction is enforced by the Apps Script backend, not only by hiding or disabling a control in the page.
- Do not share either passcode with customers. Give the admin passcode only to the person responsible for site availability and administration.

## Forgot Order ID requests
The public tracking page no longer reveals matching orders from a name and contact search. Customers can submit a private recovery request instead.

1. Open the **OrderRecoveryRequests** tab in the order spreadsheet.
2. Find the request using its reference number. The row includes the customer's name, original contact if remembered, reply contact, order description and approximate date.
3. Compare the details with the private **Orders** sheet. Treat the supplied details as clues, not proof of identity.
4. Where possible, verify the request using the original contact already saved on the order. If that is unavailable, ask for additional details or arrange verification directly with the customer before sharing an Order ID.
5. Send only the relevant Order ID to the verified customer. Do not disclose other orders, customer details or payment information.
6. Change the request's Status from **Pending** to **Resolved** after handling it.

An owner email alert is queued when `OWNER_NOTIFY_EMAIL` is configured. The request is saved in **OrderRecoveryRequests** even if the email alert cannot be queued, so check the sheet if an expected alert does not arrive. The alert depends on the email queue trigger being active.

## Customer messages
- Use the inbox attached to the relevant order.
- Never ask customers for passwords, payment PINs or one-time codes.
- Verify payments using the shop's own records.

## Customer-submitted GCash receipts

- Customers can see the shop's GCash number and/or QR code after the order is accepted and the quotation is saved.
- A customer may submit the amount, GCash reference number and a screenshot. These are stored in the private `PaymentSubmissions` sheet and the private `Jueh Tailoring — Payment Receipts` Drive folder.
- A submission marked `Pending Verification` is not a recorded payment. Do not change the order's paid amount based only on a screenshot or the customer's message.
- Open the private receipt file, then independently check that the matching funds arrived in the shop's GCash account. Verify the amount, reference and order.
- In the staging spreadsheet, select that row in `PaymentSubmissions` and use **Jueh Payments → Record selected verified GCash receipt**. This records the transaction in PaymentHistory, updates the order balance and sends the existing payment/verification notices.
- If the script reports that payment was recorded but verification needs attention, inspect Orders and PaymentHistory before attempting anything again. Never record the same receipt twice.

## Payment emails

- When a payment is recorded, an email customer receives a payment receipt update showing the latest amount, total paid, remaining balance and whether the order is partially paid or paid in full.
- A payment-recorded email is not the same as the separate **Mark payment as verified** action. Verify only after checking the real receipt or cash record and reconciling PaymentHistory.
- Saving a quotation without recording a payment does not send a payment email.

## Email queue
The email queue is separate from order submission. Pending and Retry are waiting; Sent means MailApp accepted the send request, not that the customer read it; Failed requires manual follow-up. Review the EmailQueue sheet regularly. Notices are deduplicated by event and throttled to no more than one email to the same recipient every two minutes and eight per rolling 24 hours. Excess messages stay queued; do not create manual duplicate rows.

## Customer email and SMS notifications
- Email orders submitted with an email address receive an HTML confirmation containing the Order ID, the email address used, and a tracking link that pre-fills both tracking fields.
- Email status updates use the same link and include the current status. The `EmailQueue` sheet adds an `HtmlBody` column automatically when the updated email script first accesses it; existing queued rows are preserved.
- Orders submitted with a Philippine mobile number use TextBee for receipt and status-update SMS messages. This works only when `TEXTBEE_API_KEY` is configured in Apps Script Script Properties. `TEXTBEE_DEVICE_ID` is optional when the TextBee account does not require it.
- The tracking link contains the Order ID and customer contact in its query parameters so the tracking page can prefill both fields. Treat the link as personal information and do not post or forward it publicly.
- An HTTP success from TextBee or a Sent state in EmailQueue means the provider accepted the send request; it does not prove that the customer read or received the message.

## Daily checklist
- Review new requests and unanswered messages.
- Confirm price, design, sizes, deadline and payment arrangements before production.
- Update order statuses promptly.
- Check failed email jobs.
- Restrict spreadsheet and Drive access to authorized staff.

## Install spreadsheet backups
The backup functions are included in `apps-script/Code.gs`, but are not active until installed:
1. Open the order Google Sheet, then Extensions → Apps Script.
2. Copy the updated `Code.gs` from this repository into the bound project and save.
3. Select and run `installDailyBackupTrigger` once.
4. Grant the requested Drive authorization.
5. Run `createDailySpreadsheetBackup` once manually.
6. Confirm a dated copy appears in the Drive folder **Jueh Tailoring Spreadsheet Backups**.
8. Check Apps Script Triggers for the daily schedule.
9. Restrict the backup folder to the owner and authorized staff.

A trigger is not proof of a usable backup. Periodically open a copy and test restoration without overwriting the live spreadsheet.

## Order activity history
After the updated backend is deployed, status and customer-note changes are recorded in the `OrderActivity` sheet. It records time, order ID, actor role and change type, not the full note text.

## Security
- Use unique, long owner and admin passcodes.
- Give admin access only to people who need website controls.
- Never share passcodes in group chats.
- Log out on shared devices.
- Restrict access to the Google account, spreadsheet and Drive folder.
- Browser inactivity logout is not server-enforced session expiration.

## Before public launch
Run a supervised test request and verify the Orders row, design upload, roster, tracking, status update, messaging, email queue, activity log and backup copy. Clearly label test records and remove them only after confirming they are not real customer orders.

## Owner confirmation required
The owner must confirm the business address, phone, email, Facebook page, products, turnaround times, minimum quantities, prices, payment methods, deposits, pickup/delivery arrangements, cancellation policy and authorized staff.
