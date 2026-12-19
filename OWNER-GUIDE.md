# Jueh Tailoring — Owner Operations Guide

This guide describes the website workflow. It does not replace practical training from the shop owner or legal/accounting advice.

## Customer order requests
1. Review the request in the owner dashboard.
2. Confirm the design, spelling, sizes, quantity, price, payment terms and target date with the customer.
3. A submitted form is an inquiry, not automatic acceptance of an order.
4. Keep the Order ID with the customer conversation.

## Review and update an order
1. Open `owner.html` and sign in with the owner passcode.
2. Search by Order ID, customer name or item.
3. Review contact details, quantity, requested date, design details and uploaded file.
4. Open the roster for team orders with player names, numbers and sizes.
5. Update status accurately: New = awaiting review; Ongoing = accepted and in production; Done = complete and ready for agreed handover.
6. Use customer notes for concise, non-sensitive updates.

## Customer messages
- Use the inbox attached to the relevant order.
- Never ask customers for passwords, payment PINs or one-time codes.
- Verify payments using the shop's own records.

## Email queue
The email queue is separate from order submission. Pending and Retry are waiting; Sent means MailApp accepted the send request, not that the customer read it; Failed requires manual follow-up. Review the EmailQueue sheet regularly.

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
7. Check Apps Script Triggers for the daily schedule.
8. Restrict the backup folder to the owner and authorized staff.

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
