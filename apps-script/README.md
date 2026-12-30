# Jueh Tailoring — Apps Script backend

This folder contains the backend source used by the Jueh Tailoring website. It keeps the existing Google Sheets and Google Drive setup.

## Source files

- `Code.gs`: orders, validation, uploads, tracking, and the iframe response bridge.
- `Messaging.gs`: order chat, website chat, owner inbox, and roster handling.
- `EmailNotifications.gs`: queued email delivery, retries, and trigger setup.
- `PaymentReceipts.gs`: private GCash receipt submissions, validation and the spreadsheet review menu.
- [`INSTALL.txt`](INSTALL.txt): complete installation, authorization, deployment, and test instructions.

## Manual GCash payments

The customer tracking page can display the shop's GCash number and/or QR. Receipt screenshots are stored privately and remain pending until the shop verifies the actual incoming transfer. The `PaymentSubmissions` sheet and the **Jueh Payments** spreadsheet menu support owner review and ledger recording. See [cloudflare/STAGING_SETUP.md](../cloudflare/STAGING_SETUP.md).

## Email notifications

Email is queued after an order or message has been saved. A separate time-driven trigger sends the queue, avoiding MailApp delays during customer requests. It covers order confirmations, order status changes, owner alerts, and customer reply alerts. SMS remains disabled in these paths.

Queued means accepted into the spreadsheet queue, not delivered. Failed jobs and retries are recorded in the `EmailQueue` tab. The tab is hidden for convenience; spreadsheet access must still be limited to trusted staff.

## Deployment

This repository upload does not update the live Apps Script project. Follow [INSTALL.txt](INSTALL.txt), preserve existing Script Properties and sheet records, run the test-email helper, and deploy a new Web App version. Branch `b` already contains the matching frontend endpoint.
