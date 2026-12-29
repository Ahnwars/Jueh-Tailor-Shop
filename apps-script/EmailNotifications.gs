/**
 * Jueh Tailoring — durable email notification queue.
 *
 * Emails are written to an internal EmailQueue sheet after the business data
 * is saved. The sheet is hidden for convenience, not a substitute for spreadsheet
 * access controls. An installable time-driven trigger sends queued messages later,
 * keeping customer order/chat requests independent of MailApp latency.
 *
 * Run installEmailNotificationTrigger() once from the Apps Script editor and
 * authorize the requested MailApp/Sheets/trigger permissions.
 */

var EMAIL_QUEUE_SHEET = 'EmailQueue';
var EMAIL_QUEUE_HEADERS = [
  'QueueID', 'DedupeKey', 'CreatedAt', 'To', 'Subject', 'Body',
  'Status', 'Attempts', 'NextAttemptAt', 'LastError', 'LastAttemptAt', 'SentAt',
  'HtmlBody'
];
var EMAIL_QUEUE_MAX_ATTEMPTS = 4;
var EMAIL_QUEUE_STALE_MS = 20 * 60 * 1000;
var EMAIL_QUEUE_BATCH_SIZE = 3;
// Transactional notices are throttled per recipient so closely spaced events
// are queued rather than delivered as a burst.
var EMAIL_RECIPIENT_COOLDOWN_MS_ = 2 * 60 * 1000;
var EMAIL_RECIPIENT_DAILY_LIMIT_ = 8;
var EMAIL_RECIPIENT_WINDOW_MS_ = 24 * 60 * 60 * 1000;

function emailTrySetTextFormat_(sheet, rangeA1, label) {
  // Intentionally disabled: EmailQueue may use typed table columns.
  // Number formatting is optional and not required for queue processing.
  Logger.log('Skipped optional text formatting for EmailQueue ' + label + '.');
  return false;
}

// Public customer contact details already displayed on the Jueh Tailoring website.
var JT_PUBLIC_SITE_URL_ = 'https://ahnwars.github.io/Jueh-Tailor-Shop/';
var JT_TRACK_ORDER_URL_ = JT_PUBLIC_SITE_URL_ + 'lookup.html';
var JT_SHOP_PHONE_DISPLAY_ = '0917-103-3957';
var JT_SHOP_EMAIL_ = 'juehtailoring@gmail.com';
var JT_SHOP_FACEBOOK_URL_ = 'https://www.facebook.com/profile.php?id=100090775430928';
var JT_SHOP_ADDRESS_ = 'Purok-Centro, Tankulan, Manolo Fortich, Bukidnon';

function buildCustomerTrackUrl_(orderId, contact) {
  return JT_TRACK_ORDER_URL_ +
    '?orderId=' + encodeURIComponent(String(orderId || '')) +
    '&contact=' + encodeURIComponent(normalizeContact_(contact));
}

function emailHtmlEscape_(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function customerContactLabel_(contact) {
  return isEmailContact_(contact) ? 'Email used' : 'Phone used';
}

function customerEmailHtml_(name, sentence, orderId, contact, status, shopNote) {
  var safeName = emailHtmlEscape_(name || 'Customer');
  var safeOrderId = emailHtmlEscape_(orderId);
  var safeContact = emailHtmlEscape_(normalizeContact_(contact));
  var statusLine = status ? '<br><b>Status:</b> ' + emailHtmlEscape_(status) : '';
  var safeNote = String(shopNote || '').trim();
  var noteHtml = safeNote
    ? '<p><b>Note from Jueh Tailoring:</b><br>' + emailHtmlEscape_(safeNote).replace(/\n/g, '<br>') + '</p>'
    : '';
  var trackUrl = emailHtmlEscape_(buildCustomerTrackUrl_(orderId, contact));
  return '<div style="font-family:Arial,sans-serif;color:#242424;line-height:1.6;max-width:620px">' +
    '<p>Hello ' + safeName + ',</p>' +
    '<p>' + emailHtmlEscape_(sentence) + '</p>' +
    '<p><b>Order ID:</b> ' + safeOrderId +
    '<br><b>' + customerContactLabel_(contact) + ':</b> ' + safeContact +
    statusLine + '</p>' +
    noteHtml +
    '<p>You can check your order or message us using the link below. Your Order ID and contact are already filled in:</p>' +
    '<p><a href="' + trackUrl + '">Track My Order</a></p>' +
    '<p>You can use this page to:</p>' +
    '<ol><li>Check your order\'s current status</li>' +
    '<li>See any notes left by the shop</li>' +
    '<li>Send us a message and read replies</li></ol>' +
    '<p>If you need help, contact us at <b>' + JT_SHOP_PHONE_DISPLAY_ + '</b> or message us on <a href="' + JT_SHOP_FACEBOOK_URL_ + '">Facebook</a>.</p>' +
    '<p>Thank you for choosing Jueh Tailoring!<br>— Jueh Tailoring, Manolo Fortich, Bukidnon</p>' +
    '</div>';
}

function customerEmailText_(name, sentence, orderId, contact, status, shopNote) {
  var text = 'Hello ' + String(name || 'Customer') + '\n\n' +
    sentence + '\n\n' +
    'Order ID: ' + orderId + '\n' +
    customerContactLabel_(contact) + ': ' + normalizeContact_(contact) + '\n';
  if (status) text += 'Status: ' + status + '\n';
  if (shopNote) text += '\nNote from Jueh Tailoring: ' + shopNote + '\n';
  text += '\nYou can check your order or message us using the link below. Your Order ID and contact are already filled in:\n' +
    buildCustomerTrackUrl_(orderId, contact) + '\n\n' +
    'You can use this page to check your order status, see shop notes, and send or read messages.\n\n' +
    'If you need help, contact us at ' + JT_SHOP_PHONE_DISPLAY_ +
    ' or message us on Facebook: ' + JT_SHOP_FACEBOOK_URL_ + '\n\n' +
    'Thank you for choosing Jueh Tailoring!\n— Jueh Tailoring, Manolo Fortich, Bukidnon';
  return text;
}

function customerEmailFooter_(orderId) {
  var orderLine = orderId ? 'Order ID: ' + String(orderId) + '\n' : '';
  return '\n\n----------------------------------------\n' +
    'JUEH TAILORING | CUSTOMER INFORMATION\n' +
    orderLine +
    'Website: ' + JT_PUBLIC_SITE_URL_ + '\n' +
    'Track your order: ' + JT_TRACK_ORDER_URL_ + '\n' +
    'Call or text: ' + JT_SHOP_PHONE_DISPLAY_ + '\n' +
    'Email: ' + JT_SHOP_EMAIL_ + '\n' +
    'Facebook: ' + JT_SHOP_FACEBOOK_URL_ + '\n' +
    'Shop location: ' + JT_SHOP_ADDRESS_ + '\n\n' +
    'For order or website issues, contact the shop through these official channels and include your Order ID.';
}

function isEmailContact_(contact) {
  var value = String(contact || '').trim();
  return value.length <= 150 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function getOwnerNotifyEmail_() {
  var configured = '';
  var fallback = '';
  try { configured = getSecret_('OWNER_NOTIFY_EMAIL'); } catch (secretErr) {
    Logger.log('OWNER_NOTIFY_EMAIL lookup warning: ' + secretErr.message);
  }
  try { fallback = Session.getEffectiveUser().getEmail() || ''; } catch (ignore) {}
  var value = String(configured || fallback || '').trim();
  return isEmailContact_(value) ? value : '';
}

function getEmailQueueSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(EMAIL_QUEUE_SHEET);

  if (!sheet) {
    sheet = ss.insertSheet(EMAIL_QUEUE_SHEET);
    sheet.appendRow(EMAIL_QUEUE_HEADERS);
    sheet.setFrozenRows(1);
    emailTrySetTextFormat_(sheet, 'A:B', 'A:B');
    emailTrySetTextFormat_(sheet, 'D:F', 'D:F');
    try { sheet.hideSheet(); } catch (ignore) {}
    return sheet;
  }

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(EMAIL_QUEUE_HEADERS);
    sheet.setFrozenRows(1);
    emailTrySetTextFormat_(sheet, 'A:B', 'A:B');
    emailTrySetTextFormat_(sheet, 'D:F', 'D:F');
    try { sheet.hideSheet(); } catch (ignore) {}
    return sheet;
  }

  // Existing installations have the original 12-column queue. Add HtmlBody
  // at the end without changing or discarding any queued email rows.
  var width = sheet.getLastColumn();
  var headerWidth = Math.max(width, EMAIL_QUEUE_HEADERS.length);
  var header = sheet.getRange(1, 1, 1, headerWidth).getDisplayValues()[0];
  for (var i = 0; i < EMAIL_QUEUE_HEADERS.length - 1; i++) {
    if (String(header[i] || '').trim() !== EMAIL_QUEUE_HEADERS[i]) {
      throw new Error('EmailQueue sheet has an unexpected header at column ' + (i + 1) + '. Do not overwrite its data; review the sheet first.');
    }
  }
  var htmlHeader = String(header[EMAIL_QUEUE_HEADERS.length - 1] || '').trim();
  if (htmlHeader && htmlHeader !== 'HtmlBody') {
    throw new Error('EmailQueue column M is already in use. Review it before adding HtmlBody.');
  }
  if (htmlHeader !== 'HtmlBody') {
    sheet.getRange(1, EMAIL_QUEUE_HEADERS.length).setValue('HtmlBody');
  }
  return sheet;
}

/**
 * Adds one email to the queue. Dedupe keys prevent the same business event
 * from creating multiple queued emails. No MailApp call occurs here.
 */
function queueEmail_(to, subject, body, dedupeKey, htmlBody) {
  var recipient = String(to || '').trim();
  var key = String(dedupeKey || '').trim().slice(0, 180);
  var storedKey = safeText_(key, 180);
  if (!isEmailContact_(recipient)) return { queued: false, reason: 'invalid_email' };
  if (!key) return { queued: false, reason: 'missing_dedupe_key' };

  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    lock.waitLock(5000);
    locked = true;
    var sheet = getEmailQueueSheet_();
    var lastRow = sheet.getLastRow();
    if (lastRow >= 2) {
      var match = sheet.getRange(2, 2, lastRow - 1, 1)
        .createTextFinder(storedKey).matchEntireCell(true).findNext();
      if (match) {
        var existingRow = match.getRow();
        var existingStatus = String(sheet.getRange(existingRow, 7).getValue() || '');
        var isActiveQueueJob = ['Pending', 'Retry', 'Sending'].indexOf(existingStatus) !== -1;
        return {
          queued: isActiveQueueJob,
          alreadyQueued: true,
          status: existingStatus,
          reason: existingStatus === 'Failed' ? 'previous_attempt_failed' :
            existingStatus === 'Sent' ? 'already_sent' : ''
        };
      }
    }

    sheet.appendRow([
      Utilities.getUuid(), storedKey, new Date(), safeText_(recipient, 150),
      safeText_(String(subject || 'Jueh Tailoring update').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim(), 180),
      safeText_(body || '', 10000), 'Pending', 0, new Date(), '', '', '',
      String(htmlBody || '').slice(0, 20000)
    ]);
    return { queued: true, alreadyQueued: false, status: 'Pending' };
  } catch (err) {
    Logger.log('Email queue insert failed: ' + (err && err.message ? err.message : err));
    return { queued: false, reason: 'queue_error' };
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (ignore) {}
    }
  }
}

/** Queue failures are logged, never allowed to reverse an already-saved order/message. */
function queueEmailBestEffort_(to, subject, body, dedupeKey, htmlBody) {
  try { return queueEmail_(to, subject, body, dedupeKey, htmlBody); }
  catch (err) {
    Logger.log('Email enqueue warning: ' + (err && err.message ? err.message : err));
    return { queued: false, reason: 'queue_error' };
  }
}

function formatEmailDeadline_(value) {
  var raw = String(value || '').trim();
  var match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return raw;
  var year = Number(match[1]);
  var month = Number(match[2]);
  var day = Number(match[3]);
  var date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return raw;
  }
  return Utilities.formatDate(date, 'Asia/Manila', 'MMMM d, yyyy');
}

function queuePaymentRecordedEmail_(payment) {
  var contact = normalizeContact_(payment.contact);
  if (!isEmailContact_(contact)) return { queued: false, reason: 'no_email' };

  var orderId = String(payment.orderId || '').trim();
  var name = String(payment.name || 'Customer');
  var total = Number(payment.total) || 0;
  var amount = Number(payment.amount) || 0;
  var paid = Number(payment.paid) || 0;
  var balance = Math.max(0, Number(payment.balance) || 0);
  var paymentStatus = balance <= 0 ? 'Paid in full' : 'Partially paid';
  var sentence = balance <= 0
    ? 'We have recorded your latest payment. According to the shop records, your order is now paid in full.'
    : 'We have recorded your latest payment. Your order is partially paid, and the remaining balance is shown below.';
  var details = 'Latest payment recorded: ' + formatPaymentNoticeMoney_(amount) +
    '\nAgreed total: ' + formatPaymentNoticeMoney_(total) +
    '\nTotal paid to date: ' + formatPaymentNoticeMoney_(paid) +
    '\nRemaining balance: ' + formatPaymentNoticeMoney_(balance) +
    '\nPayment status: ' + paymentStatus +
    '\nThis message confirms the amount recorded by the shop. It is not a separate payment verification.';
  if (payment.confirmedDeadline) {
    details += '\nConfirmed deadline: ' + formatEmailDeadline_(payment.confirmedDeadline);
  }

  var result = queueEmailBestEffort_(
    contact,
    (balance <= 0 ? 'Payment recorded in full' : 'Partial payment recorded') + ' (' + orderId + ')',
    customerEmailText_(name, sentence, orderId, contact, paymentStatus, details),
    'payment-recorded:' + orderId + ':' + Math.round(paid * 100),
    customerEmailHtml_(name, sentence, orderId, contact, paymentStatus, details)
  );
  if (result.status === 'Failed') {
    return { channel: 'Email', queued: false, status: 'Failed', reason: 'previous_attempt_failed',
      message: 'The payment email previously failed. Review EmailQueue and contact the customer directly; automatic resend is blocked.' };
  }
  if (result.status === 'Sent') {
    return { channel: 'Email', queued: false, alreadySent: true, status: 'Sent',
      message: 'The payment update email was already sent.' };
  }
  return {
    channel: 'Email',
    queued: !!result.queued,
    alreadyQueued: !!result.alreadyQueued,
    status: result.status || (result.queued ? 'Queued' : 'Failed'),
    reason: result.reason || '',
    message: result.queued
      ? (result.alreadyQueued ? 'This payment update is already pending in the email queue.' : 'Payment update email queued; delivery is pending.')
      : 'Payment was recorded, but the customer email was not queued.'
  };
}

function queueDeadlineConfirmedEmail_(deadline) {
  var contact = normalizeContact_(deadline.contact);
  if (!isEmailContact_(contact)) return { queued: false, reason: 'no_email' };

  var orderId = String(deadline.orderId || '').trim();
  var name = String(deadline.name || 'Customer');
  var displayDeadline = formatEmailDeadline_(deadline.deadline);
  var previous = String(deadline.previousDeadline || '').trim();
  var sentence = previous
    ? 'The shop has updated the confirmed deadline for your order.'
    : 'The shop has confirmed the target deadline for your order.';
  var details = 'Confirmed deadline: ' + displayDeadline +
    (previous ? '\nPrevious confirmed deadline: ' + formatEmailDeadline_(previous) : '') +
    '\nPlease contact Jueh Tailoring as soon as possible if this date creates a scheduling issue.';
  var eventKey = String(deadline.eventKey || deadline.deadline || '').trim();

  var result = queueEmailBestEffort_(
    contact,
    (previous ? 'Your order deadline has been updated' : 'Your order deadline is confirmed') + ' (' + orderId + ')',
    customerEmailText_(name, sentence, orderId, contact, 'Deadline confirmed', details),
    'deadline-confirmed:' + orderId + ':' + eventKey,
    customerEmailHtml_(name, sentence, orderId, contact, 'Deadline confirmed', details)
  );
  if (result.status === 'Failed') {
    return { channel: 'Email', queued: false, status: 'Failed', reason: 'previous_attempt_failed',
      message: 'The deadline notice previously failed. Review EmailQueue and contact the customer directly; automatic resend is blocked.' };
  }
  if (result.status === 'Sent') {
    return { channel: 'Email', queued: false, alreadySent: true, status: 'Sent',
      message: 'The deadline notice was already sent.' };
  }
  return {
    channel: 'Email',
    queued: !!result.queued,
    alreadyQueued: !!result.alreadyQueued,
    status: result.status || (result.queued ? 'Queued' : 'Failed'),
    reason: result.reason || '',
    message: result.queued
      ? (result.alreadyQueued ? 'This deadline notice is already pending in the email queue.' : 'Deadline confirmation email queued; delivery is pending.')
      : 'The deadline was saved, but the customer email was not queued.'
  };
}

function queueOrderCreatedEmails_(order) {
  var name = String(order.name || 'Customer');
  var orderId = String(order.orderId || '');
  var itemType = String(order.itemType || 'custom order');
  var quantity = String(order.quantity || '');
  var contact = normalizeContact_(order.contact);
  var requestedDeadline = String(order.deadline || '').trim();
  var customer = { queued: false, reason: 'no_email' };
  var owner = { queued: false, reason: 'no_owner_email' };
  var sentence = 'We have received your order request for ' + itemType +
    ' (quantity: ' + quantity + '). Our team will review the details and contact you to confirm the design, pricing and production schedule.' +
    (requestedDeadline
      ? ' Your requested deadline is ' + formatEmailDeadline_(requestedDeadline) + '; this date is not confirmed until the shop approves it.'
      : ' You did not provide a requested deadline.');

  if (isEmailContact_(contact)) {
    customer = queueEmailBestEffort_(
      contact,
      'We received your Jueh Tailoring order (' + orderId + ')',
      customerEmailText_(name, sentence, orderId, contact, 'New', ''),
      'order-received:' + orderId,
      customerEmailHtml_(name, sentence, orderId, contact, 'New', '')
    );
  }

  var ownerEmail = getOwnerNotifyEmail_();
  if (ownerEmail) {
    owner = queueEmailBestEffort_(
      ownerEmail,
      'New Jueh Tailoring order: ' + orderId,
      'A new order was submitted.\n\n' +
        'Order ID: ' + orderId + '\n' +
        'Customer: ' + name + '\n' +
        'Contact: ' + contact + '\n' +
        'Item: ' + itemType + '\n' +
        'Quantity: ' + quantity + '\n' +
        'Requested deadline: ' + (requestedDeadline ? formatEmailDeadline_(requestedDeadline) + ' (pending shop confirmation)' : 'Not provided') + '\n\n' +
        'Open the owner/admin board to review the order.',
      'owner-new-order:' + orderId
    );
  }

  return { customer: customer, owner: owner };
}

function queueOrderStatusEmail_(contact, name, orderId, status, ownerNote, eventKey) {
  if (!isEmailContact_(contact)) return { queued: false, reason: 'no_email' };
  var label = String(status || '').trim();
  var order = String(orderId || '').trim();
  var displayName = String(name || 'Customer');
  var headline;
  var detail;

  if (label === 'Ongoing') {
    headline = 'Your order is now in progress';
    detail = 'Your order has been accepted and is now in production.';
  } else if (label === 'Done') {
    headline = 'Your order is ready for pickup';
    detail = 'Your order has been marked complete. Please contact the shop to arrange pickup or handover.';
  } else if (label === 'New') {
    headline = 'Your order status has been updated';
    detail = 'Your order is currently marked as New.';
  } else {
    return { queued: false, reason: 'unsupported_status' };
  }

  var note = String(ownerNote || '').trim();
  var normalizedContact = normalizeContact_(contact);
  var body = customerEmailText_(displayName, detail, order, normalizedContact, label, note);
  var htmlBody = customerEmailHtml_(displayName, detail, order, normalizedContact, label, note);

  return queueEmailBestEffort_(
    normalizedContact,
    headline + ' (' + order + ')',
    body,
    'order-status:' + order + ':' + (String(eventKey || '').trim() || (label + ':' + hashToken_(note).slice(0, 24))),
    htmlBody
  );
}

function formatPaymentNoticeMoney_(value) {
  return 'PHP ' + (Number(value) || 0).toLocaleString('en-PH', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });
}

/**
 * Sends one payment-verification notice through the customer's saved contact.
 * Email is queued with a stable per-order dedupe key; phone contacts receive
 * one TextBee attempt. Never sends email and SMS for the same verification.
 */
function sendPaymentVerifiedNotification_(order) {
  var contact = normalizeContact_(order.contact);
  var orderId = String(order.orderId || '').trim();
  var name = String(order.name || 'Customer');
  var total = Number(order.total) || 0;
  var paid = Number(order.paid) || 0;
  var balance = Math.max(0, Number(order.balance) || 0);
  var paymentStatus = balance <= 0 ? 'Paid in full' : 'Partially paid';
  var sentence = balance <= 0
    ? 'Jueh Tailoring has reviewed and verified your payment. Your order is paid in full.'
    : 'Jueh Tailoring has reviewed and verified your recorded payment. Your order is partially paid; the remaining balance is shown below.';
  var details = 'Agreed total: ' + formatPaymentNoticeMoney_(total) +
    '\nAmount recorded as paid: ' + formatPaymentNoticeMoney_(paid) +
    '\nRemaining balance: ' + formatPaymentNoticeMoney_(balance);

  if (isEmailContact_(contact)) {
    var body = customerEmailText_(name, sentence, orderId, contact, paymentStatus, details);
    var htmlBody = customerEmailHtml_(name, sentence, orderId, contact, paymentStatus, details);
    var emailResult = queueEmailBestEffort_(
      contact,
      'Payment confirmation for your Jueh Tailoring order (' + orderId + ')',
      body,
      'payment-verified:' + orderId,
      htmlBody
    );
    if (String(emailResult.status || '') === 'Failed') {
      return {
        channel: 'Email',
        status: 'Failed',
        reason: 'previous_attempt_failed',
        message: 'The payment confirmation email previously failed. Contact the customer directly; automatic resend is blocked to avoid duplicate emails.'
      };
    }
    if (String(emailResult.status || '') === 'Sent') {
      return {
        channel: 'Email',
        status: 'Sent',
        message: 'The payment confirmation email was already sent.'
      };
    }
    if (!emailResult.queued) {
      return {
        channel: 'Email',
        status: 'Failed',
        reason: String(emailResult.reason || 'email_queue_error'),
        message: 'Payment was verified, but the email could not be queued.'
      };
    }
    return {
      channel: 'Email',
      status: emailResult.alreadyQueued ? 'Already queued' : 'Queued',
      message: emailResult.alreadyQueued
        ? 'A payment confirmation email is already pending or being processed.'
        : 'Payment confirmation email queued. It will be sent by the notification service.'
    };
  }

  if (normalizeSmsPhone_(contact)) {
    var trackUrl = buildCustomerTrackUrl_(orderId, contact);
    var smsMessage = 'Jueh Tailoring: Your payment for order ' + orderId +
      ' has been reviewed and verified. Status: ' + paymentStatus +
      '. Paid: ' + formatPaymentNoticeMoney_(paid) +
      '. Balance: ' + formatPaymentNoticeMoney_(balance) +
      '. Track your order: ' + trackUrl;
    var smsResult = sendTextBeeSms_(contact, smsMessage, orderId);
    return {
      channel: 'SMS',
      status: smsResult.sent ? 'Accepted by SMS provider' : 'Failed',
      reason: smsResult.reason || '',
      message: smsResult.sent
        ? 'Payment confirmation was accepted by the SMS provider.'
        : 'Payment was verified, but the SMS could not be sent.'
    };
  }

  return {
    channel: 'None',
    status: 'Not sent',
    reason: 'No valid customer email or mobile number is saved.',
    message: 'Payment was verified, but no valid customer contact was available.'
  };
}

/**
 * Sends at most three emails per trigger execution. A row is claimed before
 * sending so overlapping triggers do not normally send the same row twice.
 * Failed sends are retried with backoff, then marked Failed for review.
 */
function processEmailQueue() {
  // Process SMS separately from the customer-facing order request so TextBee latency cannot delay order confirmation.
  try { processSmsQueue_(); }
  catch (smsQueueError) { Logger.log('SMS queue processor warning: ' + smsQueueError.message); }
  for (var sent = 0; sent < EMAIL_QUEUE_BATCH_SIZE; sent++) {
    var quota;
    try { quota = MailApp.getRemainingDailyQuota(); }
    catch (quotaErr) {
      Logger.log('Email queue cannot access MailApp. Run installEmailNotificationTrigger() and authorize it.');
      return;
    }
    if (quota < 1) {
      Logger.log('Email queue paused because the daily MailApp recipient quota is exhausted.');
      return;
    }

    var job = claimNextEmail_();
    if (!job) return;

    try {
      var emailOptions = {
        to: job.to,
        subject: job.subject,
        body: job.body,
        name: 'Jueh Tailoring',
        replyTo: JT_SHOP_EMAIL_
      };
      if (job.htmlBody) emailOptions.htmlBody = job.htmlBody;
      MailApp.sendEmail(emailOptions);
      finishEmailQueueJob_(job.rowNumber, 'Sent', '', new Date());
    } catch (err) {
      var message = String(err && err.message ? err.message : err).slice(0, 500);
      var terminal = job.attempts >= EMAIL_QUEUE_MAX_ATTEMPTS;
      var delayMinutes = job.attempts === 1 ? 2 : job.attempts === 2 ? 10 : 30;
      var next = terminal ? '' : new Date(Date.now() + delayMinutes * 60 * 1000);
      finishEmailQueueJob_(job.rowNumber, terminal ? 'Failed' : 'Retry', message, next);
      Logger.log('Email send failed for queue row ' + job.rowNumber + ': ' + message);
    }
  }
}

function claimNextEmail_() {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    lock.waitLock(5000);
    locked = true;
    var sheet = getEmailQueueSheet_();
    var last = sheet.getLastRow();
    if (last < 2) return null;

    var rows = sheet.getRange(2, 1, last - 1, EMAIL_QUEUE_HEADERS.length).getValues();
    var now = new Date();
    var recentSentByRecipient = {};
    var windowStart = now.getTime() - EMAIL_RECIPIENT_WINDOW_MS_;

    // Build a delivery history from the queue itself. This survives cache
    // eviction and lets the worker defer bursts without discarding notices.
    for (var historyIndex = 0; historyIndex < rows.length; historyIndex++) {
      var historyRow = rows[historyIndex];
      if (String(historyRow[6] || '') !== 'Sent') continue;
      var historyRecipient = String(historyRow[3] || '').trim().toLowerCase();
      var sentAt = historyRow[11] instanceof Date ? historyRow[11] :
        (historyRow[11] ? new Date(historyRow[11]) : null);
      if (!historyRecipient || !sentAt || isNaN(sentAt.getTime()) || sentAt.getTime() < windowStart) continue;
      if (!recentSentByRecipient[historyRecipient]) {
        recentSentByRecipient[historyRecipient] = { times: [], last: 0 };
      }
      recentSentByRecipient[historyRecipient].times.push(sentAt.getTime());
      recentSentByRecipient[historyRecipient].last = Math.max(
        recentSentByRecipient[historyRecipient].last, sentAt.getTime()
      );
    }

    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var status = String(row[6] || '');
      var attempts = Number(row[7] || 0);
      var nextAt = row[8] instanceof Date ? row[8] : (row[8] ? new Date(row[8]) : null);
      var lastAttempt = row[10] instanceof Date ? row[10] : (row[10] ? new Date(row[10]) : null);
      var ready = (status === 'Pending' || status === 'Retry') && (!nextAt || isNaN(nextAt.getTime()) || nextAt <= now);
      var stale = status === 'Sending' && lastAttempt && !isNaN(lastAttempt.getTime()) && (now.getTime() - lastAttempt.getTime() >= EMAIL_QUEUE_STALE_MS);
      if (!ready && !stale) continue;

      var recipientKey = String(row[3] || '').trim().toLowerCase();
      var recipientHistory = recentSentByRecipient[recipientKey];
      if (recipientHistory && recipientHistory.times.length) {
        var deferUntil = 0;
        if (recipientHistory.last && now.getTime() - recipientHistory.last < EMAIL_RECIPIENT_COOLDOWN_MS_) {
          deferUntil = recipientHistory.last + EMAIL_RECIPIENT_COOLDOWN_MS_;
        }
        if (recipientHistory.times.length >= EMAIL_RECIPIENT_DAILY_LIMIT_) {
          var oldestSent = Math.min.apply(null, recipientHistory.times);
          deferUntil = Math.max(deferUntil, oldestSent + EMAIL_RECIPIENT_WINDOW_MS_);
        }
        if (deferUntil > now.getTime()) {
          sheet.getRange(i + 2, 9).setValue(new Date(deferUntil));
          continue;
        }
      }

      if (attempts >= EMAIL_QUEUE_MAX_ATTEMPTS) {
        sheet.getRange(i + 2, 7).setValue('Failed');
        sheet.getRange(i + 2, 10).setValue('Maximum attempts reached. Review this email manually.');
        continue;
      }

      attempts++;
      sheet.getRange(i + 2, 7, 1, 5).setValues([[
        'Sending', attempts, '', stale ? 'Previous sending attempt became stale; retry may duplicate an email.' : '', now
      ]]);
      SpreadsheetApp.flush();
      return {
        rowNumber: i + 2,
        to: String(row[3] || ''),
        subject: String(row[4] || ''),
        body: String(row[5] || ''),
        htmlBody: String(row[12] || ''),
        attempts: attempts
      };
    }
    return null;
  } catch (err) {
    Logger.log('Email queue claim failed: ' + (err && err.message ? err.message : err));
    return null;
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (ignore) {}
    }
  }
}

function finishEmailQueueJob_(rowNumber, status, errorText, sentAtOrNextAttempt) {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    lock.waitLock(5000);
    locked = true;
    var sheet = getEmailQueueSheet_();
    sheet.getRange(rowNumber, 7).setValue(status);
    sheet.getRange(rowNumber, 9).setValue(status === 'Retry' ? sentAtOrNextAttempt : '');
    sheet.getRange(rowNumber, 10).setValue(String(errorText || ''));
    if (status === 'Sent') sheet.getRange(rowNumber, 12).setValue(sentAtOrNextAttempt || new Date());
    SpreadsheetApp.flush();
  } catch (err) {
    Logger.log('Email queue result update failed for row ' + rowNumber + ': ' + (err && err.message ? err.message : err));
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (ignore) {}
    }
  }
}

/** Run once manually from the editor to create the queue tab and trigger. */
function installEmailNotificationTrigger() {
  var sheet = getEmailQueueSheet_();
  var smsSheet = getSmsQueueSheet_();
  // Touch MailApp now so Google asks for mail authorization during setup.
  var quota = MailApp.getRemainingDailyQuota();
  var triggers = ScriptApp.getProjectTriggers();
  var found = false;
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'processEmailQueue') {
      found = true;
      break;
    }
  }
  if (!found) {
    ScriptApp.newTrigger('processEmailQueue').timeBased().everyMinutes(1).create();
  }
  return 'Email queue ready. Trigger ' + (found ? 'already exists' : 'created') + '. Remaining daily recipient quota: ' + quota + '. Queue tab: ' + sheet.getName() + '.';
}

/** Queue a single test email to OWNER_NOTIFY_EMAIL (or the script owner's account). */
function queueTestEmailNotification() {
  var recipient = getOwnerNotifyEmail_();
  if (!recipient) throw new Error('Set OWNER_NOTIFY_EMAIL in Project Settings > Script Properties first.');
  var result = queueEmailBestEffort_(
    recipient,
    'Jueh Tailoring email test',
    'This is a test of the Jueh Tailoring email notification queue.\n\nIf you received this message, the queue trigger and MailApp authorization are working.',
    'email-test:' + Utilities.getUuid()
  );
  if (!result.queued) throw new Error('Test email could not be queued: ' + result.reason);
  return 'Test email queued for ' + recipient + '. The time-driven trigger will send it.';
}


var SMS_QUEUE_HEADERS_ = [
  'QueueID', 'DedupeKey', 'CreatedAt', 'To', 'Message',
  'Status', 'Attempts', 'NextAttemptAt', 'LastError',
  'LastAttemptAt', 'SentAt', 'OrderID'
];
var SMS_QUEUE_BATCH_SIZE_ = 3;
var SMS_QUEUE_MAX_ATTEMPTS_ = 4;
var SMS_QUEUE_STALE_MS_ = 20 * 60 * 1000;

function getSmsQueueSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('SmsQueue');
  if (!sheet) sheet = ss.insertSheet('SmsQueue');
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(SMS_QUEUE_HEADERS_);
    sheet.setFrozenRows(1);
    return sheet;
  }
  var current = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0];
  SMS_QUEUE_HEADERS_.forEach(function (header) {
    if (current.indexOf(header) === -1) {
      sheet.getRange(1, sheet.getLastColumn() + 1).setValue(header);
      current.push(header);
    }
  });
  return sheet;
}

/** Save an order-created SMS for the existing one-minute queue trigger. */
function queueOrderReceivedSms_(contact, orderId) {
  var normalized = normalizeContact_(contact);
  var recipient = normalizeSmsPhone_(normalized);
  if (!recipient) return { queued: false, reason: 'invalid_phone' };

  var id = String(orderId || '').trim();
  if (!id) return { queued: false, reason: 'missing_order_id' };
  var dedupeKey = 'order-received:' + id;
  var trackUrl = buildCustomerTrackUrl_(id, normalized);
  var message = 'Jueh Tailoring: We received your order. Order ID: ' + id +
    '. Phone used: ' + normalized +
    '. Track your order and message us: ' + trackUrl;

  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    lock.waitLock(5000);
    locked = true;
    var sheet = getSmsQueueSheet_();
    var last = sheet.getLastRow();
    if (last >= 2) {
      var match = sheet.getRange(2, 2, last - 1, 1)
        .createTextFinder(dedupeKey).matchEntireCell(true).findNext();
      if (match) {
        var row = match.getRow();
        var status = String(sheet.getRange(row, 6).getValue() || '');
        return {
          queued: ['Pending', 'Retry', 'Sending', 'Sent'].indexOf(status) !== -1,
          alreadyQueued: true,
          status: status
        };
      }
    }
    sheet.appendRow([
      Utilities.getUuid(), dedupeKey, new Date(), recipient, message,
      'Pending', 0, new Date(), '', '', '', id
    ]);
    return { queued: true, status: 'Pending' };
  } catch (err) {
    Logger.log('Order SMS queue insert failed: ' + (err && err.message ? err.message : err));
    return { queued: false, reason: 'queue_error' };
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (ignore) {}
    }
  }
}

/** Called by the existing processEmailQueue time trigger. */
function processSmsQueue_() {
  for (var sent = 0; sent < SMS_QUEUE_BATCH_SIZE_; sent++) {
    var job = claimNextSms_();
    if (!job) return;

    var result;
    try {
      result = sendTextBeeSms_(job.to, job.message, job.orderId);
    } catch (err) {
      result = { sent: false, reason: 'request_failed', message: err.message };
    }

    if (result && result.sent) {
      finishSmsQueueJob_(job.rowNumber, 'Sent', '', new Date());
      continue;
    }

    var reason = String(result && result.reason || 'request_failed');
    var terminal = ['not_configured', 'invalid_phone'].indexOf(reason) !== -1 ||
      job.attempts >= SMS_QUEUE_MAX_ATTEMPTS_;
    var delayMinutes = job.attempts === 1 ? 2 : job.attempts === 2 ? 10 : 30;
    var next = terminal ? '' : new Date(Date.now() + delayMinutes * 60 * 1000);
    finishSmsQueueJob_(job.rowNumber, terminal ? 'Failed' : 'Retry', reason, next);
  }
}

function claimNextSms_() {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    lock.waitLock(5000);
    locked = true;
    var sheet = getSmsQueueSheet_();
    var last = sheet.getLastRow();
    if (last < 2) return null;
    var rows = sheet.getRange(2, 1, last - 1, SMS_QUEUE_HEADERS_.length).getValues();
    var now = Date.now();

    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var status = String(row[5] || '');
      var attempts = Number(row[6] || 0);
      var nextAt = row[7] instanceof Date ? row[7] : (row[7] ? new Date(row[7]) : null);
      var lastAttempt = row[9] instanceof Date ? row[9] : (row[9] ? new Date(row[9]) : null);

      if (status === 'Sending') {
        if (lastAttempt && now - lastAttempt.getTime() > SMS_QUEUE_STALE_MS_) {
          status = attempts >= SMS_QUEUE_MAX_ATTEMPTS_ ? 'Failed' : 'Retry';
          sheet.getRange(i + 2, 6).setValue(status);
          if (status === 'Failed') continue;
        } else {
          continue;
        }
      }
      if (status !== 'Pending' && status !== 'Retry') continue;
      if (nextAt && !isNaN(nextAt.getTime()) && nextAt.getTime() > now) continue;
      if (attempts >= SMS_QUEUE_MAX_ATTEMPTS_) {
        sheet.getRange(i + 2, 6).setValue('Failed');
        continue;
      }

      attempts++;
      sheet.getRange(i + 2, 6, 1, 1).setValue('Sending');
      sheet.getRange(i + 2, 7, 1, 1).setValue(attempts);
      sheet.getRange(i + 2, 10, 1, 1).setValue(new Date());
      SpreadsheetApp.flush();
      return {
        rowNumber: i + 2,
        to: String(row[3] || ''),
        message: String(row[4] || ''),
        attempts: attempts,
        orderId: String(row[11] || '')
      };
    }
    return null;
  } catch (err) {
    Logger.log('SMS queue claim failed: ' + (err && err.message ? err.message : err));
    return null;
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (ignore) {}
    }
  }
}

function finishSmsQueueJob_(rowNumber, status, errorText, sentAtOrNextAttempt) {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    lock.waitLock(5000);
    locked = true;
    var sheet = getSmsQueueSheet_();
    sheet.getRange(rowNumber, 6).setValue(status);
    sheet.getRange(rowNumber, 8).setValue(status === 'Retry' ? sentAtOrNextAttempt : '');
    sheet.getRange(rowNumber, 9).setValue(String(errorText || '').slice(0, 500));
    if (status === 'Sent') sheet.getRange(rowNumber, 11).setValue(sentAtOrNextAttempt || new Date());
    SpreadsheetApp.flush();
  } catch (err) {
    Logger.log('SMS queue result update failed for row ' + rowNumber + ': ' + (err && err.message ? err.message : err));
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (ignore) {}
    }
  }
}

