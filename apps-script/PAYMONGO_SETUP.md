# Payment setup notice

The PayMongo Hosted Checkout plan has been replaced by the simpler manual GCash receipt-submission flow.

Do not follow the old PayMongo API-key, webhook-signing-secret, or checkout instructions in this file. No PayMongo account or API key is needed for the current staging payment process.

Use the current setup guide instead:

- `cloudflare/STAGING_SETUP.md`
- `apps-script/PaymentReceipts.gs`

Customer receipt screenshots are stored privately and remain **Pending Verification**. They do not update the order balance. The shop must confirm the actual incoming GCash transaction before recording and verifying payment.
