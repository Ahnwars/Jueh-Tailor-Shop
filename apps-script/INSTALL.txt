JUEH TAILORING — APPS SCRIPT BACKEND UPDATE

FILES
- Code.gs: core order backend, order validation, Drive uploads, status updates,
  phone normalization, and the iframe response bridge used by the frontend.
- Messaging.gs: customer/owner conversations, website chat, inbox, roster,
  message recovery, and safe message writes.
- EmailNotifications.gs: durable email queue, retry worker, trigger installer,
  and a queued test-email helper.

EMAIL NOTIFICATIONS
The queue sends email only; SMS remains disabled in this update.
- Customer: order-received confirmation and order-status updates.
- Shop owner: new-order and new-customer-message alerts.
- Customer: an email alert when the owner replies to an order or website chat.
- Notifications are queued after the underlying Sheets write. MailApp is called
  only by the separate time-driven worker, not during customer order/chat posts.
- The worker handles up to three emails per run and retries failures with
  backoff, up to four attempts. Review failed jobs in the EmailQueue sheet.
- EmailQueue is created and hidden automatically for convenience. Hidden is not
  access control: restrict spreadsheet editor access to trusted shop staff. Do not
  rename its headers, delete its rows, or expose the spreadsheet to customers.

INSTALL
1. Open the existing Apps Script project connected to the Jueh Tailoring sheet.
2. Back up the current Code.gs and Messaging.gs.
3. Replace the contents of Code.gs with the included Code.gs.
4. Replace the contents of Messaging.gs with the included Messaging.gs.
5. Create a new script file named EmailNotifications and paste EmailNotifications.gs.
   Keep all three files separate.
6. In Project Settings > Script Properties, add OWNER_NOTIFY_EMAIL with the
   shop owner's email address. If it is omitted, the script owner's effective
   email is used when Google makes it available.
7. Save, choose installEmailNotificationTrigger from the function selector,
   and click Run. Complete Google's authorization prompt. This creates the
   EmailQueue sheet and a one-minute time-driven trigger.
8. Choose queueTestEmailNotification and click Run. Check the configured owner
   inbox (including Spam) and the EmailQueue tab for a Sent row.
9. Deploy > Manage deployments > Edit the existing Web app > New version > Deploy.
   Keep the same deployment URL if possible; branch b already points to it.
10. Test one controlled order using a test email and a small JPG/PNG/WEBP/PDF.
    Confirm the order row, Drive file, tracking lookup, customer email, owner
    email, customer chat, and owner reply before reopening normal submissions.

PRESERVATION
- Keep existing Script Properties unchanged, especially OWNER_PASSCODE,
  ADMIN_PASSCODE, and any TextBee settings. Add OWNER_NOTIFY_EMAIL separately.
- Keep existing Orders, Settings, Messages, Chats, and Roster records.
- Do not run repairMessagingDatabaseSheets(); this package does not require
  database migration or sheet reorganization.
- No SMS is sent by these email notification paths.

LIMITATIONS
- This package is uploaded as source; it does not change the live Apps Script
  editor or deploy a new Web App version automatically.
- A queued email is not proof of delivery or inbox placement. MailApp errors
  and retries are recorded in EmailQueue, but Gmail may still filter messages.
- A rare script interruption after MailApp accepts an email but before the
  queue row is marked Sent can cause a retry and a duplicate email.
- Check the Apps Script execution log and EmailQueue after the controlled test.