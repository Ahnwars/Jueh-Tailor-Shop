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
  'Status', 'Attempts', 'NextAttemptAt', 'LastError', 'LastAttemptAt', 'SentAt'
];
var EMAIL_QUEUE_MAX_ATTEMPTS = 4;
var EMAIL_QUEUE_STALE_MS = 20 * 60 * 1000;
var EMAIL_QUEUE_BATCH_SIZE = 3;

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

  var width = sheet.getLastColumn();
  if (width < EMAIL_QUEUE_HEADERS.length) {
    throw new Error('EmailQueue sheet is missing required columns.');
  }
  var header = sheet.getRange(1, 1, 1, EMAIL_QUEUE_HEADERS.length).getDisplayValues()[0];
  for (var i = 0; i < EMAIL_QUEUE_HEADERS.length; i++) {
    if (String(header[i] || '').trim() !== EMAIL_QUEUE_HEADERS[i]) {
      throw new Error('EmailQueue sheet has an unexpected header at column ' + (i + 1) + '. Do not overwrite its data; review the sheet first.');
    }
  }
  return sheet;
}

/**
 * Adds one email to the queue. Dedupe keys prevent the same business event
 * from creating multiple queued emails. No MailApp call occurs here.
 */
function queueEmail_(to, subject, body, dedupeKey) {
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
        return { queued: true, alreadyQueued: true, status: existingStatus };
      }
    }

    sheet.appendRow([
      Utilities.getUuid(), storedKey, new Date(), safeText_(recipient, 150),
      safeText_(String(subject || 'Jueh Tailoring update').replace(/[\r\n]+/g, ' '), 180),
      safeText_(body || '', 10000), 'Pending', 0, new Date(), '', '', ''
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
function queueEmailBestEffort_(to, subject, body, dedupeKey) {
  try { return queueEmail_(to, subject, body, dedupeKey); }
  catch (err) {
    Logger.log('Email enqueue warning: ' + (err && err.message ? err.message : err));
    return { queued: false, reason: 'queue_error' };
  }
}

function queueOrderCreatedEmails_(order) {
  var name = String(order.name || 'Customer');
  var orderId = String(order.orderId || '');
  var itemType = String(order.itemType || 'custom order');
  var quantity = String(order.quantity || '');
  var customer = { queued: false, reason: 'no_email' };
  var owner = { queued: false, reason: 'no_owner_email' };

  if (isEmailContact_(order.contact)) {
    customer = queueEmailBestEffort_(
      order.contact,
      'We received your Jueh Tailoring order (' + orderId + ')',
      'Hi ' + name + ',\n\n' +
        'We have received your order request for ' + itemType + ' (quantity: ' + quantity + ').\n\n' +
        'Your Order ID is ' + orderId + '. Keep this ID and use the Track Order link below to check updates. Our team will contact you if we need more details.' +
        customerEmailFooter_(orderId),
      'order-received:' + orderId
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
        'Contact: ' + String(order.contact || '') + '\n' +
        'Item: ' + itemType + '\n' +
        'Quantity: ' + quantity + '\n\n' +
        'Open the owner/admin board to review the order.',
      'owner-new-order:' + orderId
    );
  }

  return { customer: customer, owner: owner };
}

function queueOrderStatusEmail_(contact, name, orderId, status, ownerNote) {
  if (!isEmailContact_(contact)) return { queued: false, reason: 'no_email' };
  var label = String(status || '').trim();
  var order = String(orderId || '').trim();
  var displayName = String(name || 'Customer');
  var headline;
  var detail;

  if (label === 'Ongoing') {
    headline = 'Your order is now in progress';
    detail = 'Our team has started working on your order.';
  } else if (label === 'Done') {
    headline = 'Your order is ready for pickup';
    detail = 'Your Jueh Tailoring order is complete. Please contact the shop to arrange pickup.';
  } else if (label === 'New') {
    headline = 'Your order status has been updated';
    detail = 'Your order is currently marked as New.';
  } else {
    return { queued: false, reason: 'unsupported_status' };
  }

  var note = String(ownerNote || '').trim();
  var body = 'Hi ' + displayName + ',\n\n' + detail + '\n\n' +
    'Order ID: ' + order + '\n' +
    'Current status: ' + label + '\n' +
    (note ? '\nShop note: ' + note + '\n' : '') +
    customerEmailFooter_(order);

  return queueEmailBestEffort_(
    contact,
    headline + ' (' + order + ')',
    body,
    'order-status:' + order + ':' + label + ':' + Utilities.getUuid()
  );
}

/**
 * Sends at most three emails per trigger execution. A row is claimed before
 * sending so overlapping triggers do not normally send the same row twice.
 * Failed sends are retried with backoff, then marked Failed for review.
 */
function processEmailQueue() {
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
      MailApp.sendEmail({
        to: job.to,
        subject: job.subject,
        body: job.body,
        name: 'Jueh Tailoring'
      });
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
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var status = String(row[6] || '');
      var attempts = Number(row[7] || 0);
      var nextAt = row[8] instanceof Date ? row[8] : (row[8] ? new Date(row[8]) : null);
      var lastAttempt = row[10] instanceof Date ? row[10] : (row[10] ? new Date(row[10]) : null);
      var ready = (status === 'Pending' || status === 'Retry') && (!nextAt || isNaN(nextAt.getTime()) || nextAt <= now);
      var stale = status === 'Sending' && lastAttempt && !isNaN(lastAttempt.getTime()) && (now.getTime() - lastAttempt.getTime() >= EMAIL_QUEUE_STALE_MS);
      if (!ready && !stale) continue;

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