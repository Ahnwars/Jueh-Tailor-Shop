/**
 * Jueh Tailoring — manual GCash receipt submissions.
 *
 * Customers submit an image receipt after transferring to the shop's GCash
 * number/QR. The screenshot is evidence for review, NOT proof of payment.
 * No Order/PaymentHistory totals are changed until staff verify the actual
 * incoming transaction and record it through the payment editor.
 *
 * Receipts are saved in a private Drive folder. Metadata is stored in the
 * PaymentSubmissions sheet. Do not make the folder or files public.
 */

var PAYMENT_SUBMISSIONS_SHEET_ = 'PaymentSubmissions';
var PAYMENT_RECEIPTS_FOLDER_ = 'Jueh Tailoring — Payment Receipts';
var PAYMENT_SUBMISSION_HEADERS_ = [
  'Submission ID',
  'Client Request ID',
  'Submitted At',
  'OrderID',
  'Contact Hash',
  'Amount',
  'Method',
  'Reference',
  'Receipt File ID',
  'Receipt File Name',
  'Receipt File URL',
  'Status',
  'Recorded At',
  'Recorded By'
];
var PAYMENT_RECEIPT_MIME_TYPES_ = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp'
};
var PAYMENT_RECEIPT_MAX_BYTES_ = 4 * 1024 * 1024;
var PAYMENT_RECEIPT_MAX_BASE64_ = 5600000;

function getPaymentSubmissionsSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(PAYMENT_SUBMISSIONS_SHEET_);
  if (!sheet) {
    sheet = ss.insertSheet(PAYMENT_SUBMISSIONS_SHEET_);
    sheet.getRange(1, 1, 1, PAYMENT_SUBMISSION_HEADERS_.length)
      .setValues([PAYMENT_SUBMISSION_HEADERS_]);
    sheet.setFrozenRows(1);
    sheet.getRange('A:B').setNumberFormat('@');
    sheet.getRange('D:E').setNumberFormat('@');
    sheet.getRange('H:K').setNumberFormat('@');
    return sheet;
  }

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, PAYMENT_SUBMISSION_HEADERS_.length)
      .setValues([PAYMENT_SUBMISSION_HEADERS_]);
    sheet.setFrozenRows(1);
    return sheet;
  }

  var width = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, width).getDisplayValues()[0]
    .map(function (value) { return String(value || '').trim(); });
  PAYMENT_SUBMISSION_HEADERS_.forEach(function (header) {
    if (headers.indexOf(header) === -1) {
      var next = sheet.getLastColumn() + 1;
      sheet.getRange(1, next).setValue(header);
      headers.push(header);
    }
  });
  sheet.setFrozenRows(1);
  return sheet;
}

function getPaymentReceiptsFolder_() {
  var folders = DriveApp.getFoldersByName(PAYMENT_RECEIPTS_FOLDER_);
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(PAYMENT_RECEIPTS_FOLDER_);
  folder.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.VIEW);
  return folder;
}

function paymentSubmissionColumnMap_(headers) {
  var map = {};
  PAYMENT_SUBMISSION_HEADERS_.forEach(function (header) {
    map[header] = headers.indexOf(header);
  });
  return map;
}

function paymentSubmissionDate_(value) {
  if (value instanceof Date) return value.toISOString();
  var parsed = value ? new Date(value) : null;
  return parsed && !isNaN(parsed.getTime()) ? parsed.toISOString() : '';
}

/**
 * Returns only non-sensitive receipt metadata. Never return Drive file IDs,
 * contact hashes, or direct file URLs to the public customer lookup.
 */
function getPaymentSubmissionsForOrder_(orderId) {
  orderId = String(orderId || '').trim();
  if (!orderId) return [];

  var sheet = getPaymentSubmissionsSheet_();
  if (sheet.getLastRow() < 2) return [];

  var data = sheet.getDataRange().getValues();
  var headers = data[0].map(function (value) { return String(value || '').trim(); });
  var c = paymentSubmissionColumnMap_(headers);
  var result = [];

  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    if (String(row[c['OrderID']] || '').trim() !== orderId) continue;
    result.push({
      submissionId: String(row[c['Submission ID']] || ''),
      submittedAt: paymentSubmissionDate_(row[c['Submitted At']]),
      amount: Number(row[c['Amount']]) || 0,
      method: String(row[c['Method']] || 'GCash'),
      reference: String(row[c['Reference']] || ''),
      status: String(row[c['Status']] || 'Pending Verification'),
      receiptName: String(row[c['Receipt File Name']] || 'GCash receipt')
    });
  }

  result.sort(function (a, b) {
    return new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime();
  });
  return result;
}

/**
 * Customer action. Verifies Order ID + original contact, checks the quoted
 * outstanding balance, validates the image bytes and stores the file privately.
 * It deliberately does NOT write to Amount Paid or PaymentHistory.
 */
function submitPaymentReceipt_(p) {
  if (!isManualGcashStagingEnvironment_()) {
    return errorOut_('Test payment submissions are available only in the isolated staging spreadsheet.');
  }
  var orderId = String(p.orderId || '').trim();
  var contactRaw = String(p.contact || '').trim();
  var contact = normalizeContact_(contactRaw);
  var requestId = String(p.requestId || '').trim();
  var amount = Number(p.amount);
  var reference = safeText_(p.reference, 80);
  var mimeType = String(p.mimeType || '').toLowerCase().trim();
  var data64 = String(p.data || '').trim();

  if (!orderId || orderId.length > 80 || !contact || contact.length > 150 || !validContact_(contactRaw)) {
    return errorOut_('Enter the Order ID and the contact used for this order.');
  }
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(requestId)) {
    return errorOut_('The receipt request is invalid. Refresh the page and try again.');
  }
  if (!isFinite(amount) || amount <= 0 || amount > 10000000) {
    return errorOut_('Enter a valid amount paid.');
  }
  if (reference.length < 4 || !/^[A-Za-z0-9 -]+$/.test(reference)) {
    return errorOut_('Enter the GCash reference number shown in your transaction details.');
  }
  if (!Object.prototype.hasOwnProperty.call(PAYMENT_RECEIPT_MIME_TYPES_, mimeType)) {
    return errorOut_('Upload a JPG, PNG, or WEBP screenshot.');
  }
  if (!data64 || data64.length > PAYMENT_RECEIPT_MAX_BASE64_) {
    return errorOut_('The screenshot is too large. Maximum size is 4 MB.');
  }

  var lock = LockService.getScriptLock();
  var locked = false;
  var createdFile = null;
  try {
    lock.waitLock(15000);
    locked = true;

    var submissions = getPaymentSubmissionsSheet_();
    var rows = submissions.getDataRange().getValues();
    var headers = (rows[0] || []).map(function (value) { return String(value || '').trim(); });
    var c = paymentSubmissionColumnMap_(headers);
    var contactHash = hashToken_(contact);

    // Idempotency: retrying the same browser request cannot create a second
    // receipt row or a second Drive file.
    for (var si = 1; si < rows.length; si++) {
      if (String(rows[si][c['OrderID']] || '') === orderId &&
          String(rows[si][c['Contact Hash']] || '') === contactHash &&
          String(rows[si][c['Client Request ID']] || '') === requestId) {
        var sameAmount = Math.round((Number(rows[si][c['Amount']]) || 0) * 100) === Math.round(amount * 100);
        var sameReference = String(rows[si][c['Reference']] || '') === reference;
        if (!sameAmount || !sameReference) {
          return errorOut_('This receipt request was already used with different payment details. Refresh the order and submit a new receipt request.');
        }
        return jsonOut_({
          status: 'ok',
          alreadyReceived: true,
          submissionId: String(rows[si][c['Submission ID']] || ''),
          submissionStatus: String(rows[si][c['Status']] || 'Pending Verification')
        });
      }
    }

    var orderSheet = getOrdersSheet_();
    var orderData = orderSheet.getDataRange().getValues();
    var orderHeaders = (orderData[0] || []).map(function (value) { return String(value || '').trim(); });
    var orderCols = {
      id: orderHeaders.indexOf('OrderID'),
      contact: orderHeaders.indexOf('Contact'),
      status: orderHeaders.indexOf('Status'),
      total: orderHeaders.indexOf('Agreed Total'),
      paid: orderHeaders.indexOf('Amount Paid')
    };
    if (orderCols.id < 0 || orderCols.contact < 0 || orderCols.status < 0 ||
        orderCols.total < 0 || orderCols.paid < 0) {
      return errorOut_('The order payment details are temporarily unavailable.');
    }

    var orderRow = null;
    for (var oi = 1; oi < orderData.length; oi++) {
      if (String(orderData[oi][orderCols.id] || '').trim() !== orderId) continue;
      if (normalizeContact_(orderData[oi][orderCols.contact]) !== contact) {
        return errorOut_('No matching order was found. Check your Order ID and contact details.');
      }
      orderRow = orderData[oi];
      break;
    }
    if (!orderRow) return errorOut_('No matching order was found. Check your Order ID and contact details.');
    if (String(orderRow[orderCols.status] || '').trim() !== 'Ongoing') {
      return errorOut_('GCash payment is available after the shop accepts the order.');
    }

    var totalCents = Math.round((Number(orderRow[orderCols.total]) || 0) * 100);
    var paidCents = Math.round((Number(orderRow[orderCols.paid]) || 0) * 100);
    var amountCents = Math.round(amount * 100);
    var balanceCents = Math.max(0, totalCents - paidCents);
    if (totalCents <= 0) return errorOut_('The shop has not confirmed the quotation yet.');
    if (balanceCents <= 0) return errorOut_('This order has no remaining balance.');
    if (amountCents > balanceCents) {
      return errorOut_('The amount is higher than the remaining balance of PHP ' + (balanceCents / 100).toFixed(2) + '.');
    }

    // GCash reference numbers identify a transaction. Do not allow a reference
    // already submitted against another order to be reused.
    var pendingAmountCents = 0;
    for (var di = 1; di < rows.length; di++) {
      var existingStatus = String(rows[di][c['Status']] || '').toLowerCase();
      var existingReference = String(rows[di][c['Reference']] || '').trim().toLowerCase();
      var existingOrderId = String(rows[di][c['OrderID']] || '').trim();

      if (existingReference === reference.toLowerCase() && existingStatus !== 'rejected') {
        return errorOut_('That GCash reference has already been submitted. Check your transaction details or contact the shop.');
      }
      if (existingOrderId === orderId && existingStatus === 'pending verification') {
        pendingAmountCents += Math.round((Number(rows[di][c['Amount']]) || 0) * 100);
      }
    }
    if (pendingAmountCents + amountCents > balanceCents) {
      return errorOut_('This order already has pending receipts. The combined pending amounts cannot exceed the current remaining balance. Contact the shop if a correction is needed.');
    }

    if (!publicRequestCooldown_('payment_receipt_submission', orderId + '|' + contact, 30)) {
      return errorOut_('A receipt for this order was submitted recently. Refresh the order and check its receipt status before sending another.');
    }

    var bytes;
    try { bytes = Utilities.base64Decode(data64); }
    catch (decodeError) { return errorOut_('The screenshot could not be read. Choose the image again.'); }
    if (!bytes || !bytes.length) return errorOut_('The screenshot is empty.');
    if (bytes.length > PAYMENT_RECEIPT_MAX_BYTES_) {
      return errorOut_('The screenshot is too large. Maximum size is 4 MB.');
    }
    if (!mimeMatchesBytes_(bytes, mimeType)) {
      return errorOut_('The screenshot file does not match its declared image type.');
    }

    var rawName = String(p.filename || 'gcash-receipt').replace(/\.[^.]*$/, '');
    rawName = rawName.replace(/[^a-zA-Z0-9 _-]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 60) || 'gcash-receipt';
    var submissionId = 'GCR-' +
      Utilities.formatDate(new Date(), 'Asia/Manila', 'yyMMdd') + '-' +
      Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase();
    var filename = rawName + PAYMENT_RECEIPT_MIME_TYPES_[mimeType];

    createdFile = getPaymentReceiptsFolder_().createFile(
      Utilities.newBlob(bytes, mimeType, filename)
    );
    createdFile.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.VIEW);

    var now = new Date();
    submissions.appendRow([
      submissionId,
      requestId,
      now,
      orderId,
      contactHash,
      amountCents / 100,
      'GCash',
      reference,
      createdFile.getId(),
      filename,
      createdFile.getUrl(),
      'Pending Verification',
      '',
      ''
    ]);
    SpreadsheetApp.flush();

    var notice = { queued: false, reason: 'not_configured' };
    try {
      if (typeof queuePaymentReceiptSubmittedEmail_ === 'function') {
        notice = queuePaymentReceiptSubmittedEmail_({
          orderId: orderId,
          amount: amountCents / 100,
          reference: reference,
          submissionId: submissionId,
          receiptUrl: createdFile.getUrl()
        });
      }
    } catch (noticeError) {
      Logger.log('Payment receipt owner notice warning for ' + orderId + ': ' + noticeError.message);
    }

    return jsonOut_({
      status: 'ok',
      submissionId: submissionId,
      submissionStatus: 'Pending Verification',
      ownerNoticeQueued: Boolean(notice && notice.queued)
    });
  } catch (err) {
    if (createdFile) {
      try { createdFile.setTrashed(true); } catch (ignoreTrash) {}
    }
    Logger.log('Payment receipt submission error: ' + (err && err.message ? err.message : err));
    return errorOut_('The receipt could not be saved. Refresh the order before trying again.');
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (ignoreLock) {}
    }
  }
}

/**
 * Validates that an owner is recording the exact pending customer submission.
 * The owner must still verify the actual incoming GCash transaction outside
 * this system before pressing Save.
 */
function validatePaymentSubmissionForRecording_(submissionId, orderId, amountCents, method, reference) {
  if (method !== 'GCash') {
    return { ok: false, message: 'A submitted customer receipt must be recorded as GCash.' };
  }
  var sheet = getPaymentSubmissionsSheet_();
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return { ok: false, message: 'The submitted receipt could not be found.' };
  var headers = data[0].map(function (value) { return String(value || '').trim(); });
  var c = paymentSubmissionColumnMap_(headers);

  for (var i = 1; i < data.length; i++) {
    if (String(data[i][c['Submission ID']] || '') !== submissionId) continue;
    if (String(data[i][c['OrderID']] || '') !== orderId) {
      return { ok: false, message: 'The receipt belongs to a different order.' };
    }
    if (String(data[i][c['Status']] || '') !== 'Pending Verification') {
      return { ok: false, message: 'This customer receipt is no longer pending. Refresh the order before recording it.' };
    }

    // If a prior attempt wrote PaymentHistory but did not finish the order
    // update, stop instead of appending the same transaction a second time.
    var history = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PAYMENT_SHEET);
    if (history && history.getLastRow() >= 2) {
      var historyRows = history.getDataRange().getValues();
      for (var hi = 1; hi < historyRows.length; hi++) {
        var historyOrderId = String(historyRows[hi][1] || '').trim();
        var historyAmountCents = Math.round((Number(historyRows[hi][2]) || 0) * 100);
        var historyMethod = String(historyRows[hi][3] || '').trim();
        var historyReference = String(historyRows[hi][4] || '').trim();
        if (historyOrderId === orderId && historyAmountCents === amountCents &&
            historyMethod === method && historyReference === reference) {
          return {
            ok: false,
            message: 'A matching transaction already exists in PaymentHistory. Check Orders and PaymentHistory before retrying so the payment is not recorded twice.'
          };
        }
      }
    }

    if (Math.round((Number(data[i][c['Amount']]) || 0) * 100) !== amountCents) {
      return { ok: false, message: 'The amount does not match the customer-submitted receipt.' };
    }
    if (String(data[i][c['Method']] || '') !== method ||
        String(data[i][c['Reference']] || '') !== reference) {
      return { ok: false, message: 'The payment method or GCash reference does not match the submitted receipt.' };
    }
    return {
      ok: true,
      sheet: sheet,
      rowNumber: i + 1,
      columns: c
    };
  }
  return { ok: false, message: 'The customer receipt could not be found. Refresh the order before continuing.' };
}

function markPaymentSubmissionRecorded_(submissionRecord, recordedBy) {
  var sheet = submissionRecord.sheet;
  var row = submissionRecord.rowNumber;
  var c = submissionRecord.columns;
  sheet.getRange(row, c['Status'] + 1).setValue('Recorded');
  sheet.getRange(row, c['Recorded At'] + 1).setValue(new Date());
  sheet.getRange(row, c['Recorded By'] + 1).setValue(recordedBy);
}

/**
 * Private Owner/Admin receipt retrieval. The file must be in the dedicated
 * private receipts folder; arbitrary Drive file IDs are never accepted.
 */
function getPaymentReceipt_(p) {
  if (!isOwnerOrAdmin_(p.passcode)) return errorOut_('Invalid passcode.');

  var orderId = String(p.orderId || '').trim();
  var submissionId = String(p.submissionId || '').trim();
  if (!orderId || !submissionId) return errorOut_('Invalid receipt request.');

  var sheet = getPaymentSubmissionsSheet_();
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return errorOut_('No payment receipt was found.');
  var headers = data[0].map(function (value) { return String(value || '').trim(); });
  var c = paymentSubmissionColumnMap_(headers);
  var fileId = '';

  for (var i = 1; i < data.length; i++) {
    if (String(data[i][c['Submission ID']] || '') !== submissionId) continue;
    if (String(data[i][c['OrderID']] || '') !== orderId) return errorOut_('The receipt does not belong to this order.');
    fileId = String(data[i][c['Receipt File ID']] || '');
    break;
  }
  if (!fileId) return errorOut_('The receipt file could not be found.');

  try {
    var folderIterator = DriveApp.getFoldersByName(PAYMENT_RECEIPTS_FOLDER_);
    if (!folderIterator.hasNext()) return errorOut_('The receipt storage folder could not be found.');
    var folderIds = {};
    while (folderIterator.hasNext()) folderIds[folderIterator.next().getId()] = true;

    var file = DriveApp.getFileById(fileId);
    var parents = file.getParents();
    var belongsToReceiptFolder = false;
    while (parents.hasNext()) {
      if (folderIds[parents.next().getId()]) {
        belongsToReceiptFolder = true;
        break;
      }
    }
    if (!belongsToReceiptFolder) return errorOut_('The receipt is not in the private payment folder.');

    var mimeType = String(file.getMimeType() || '').toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(PAYMENT_RECEIPT_MIME_TYPES_, mimeType)) {
      return errorOut_('This receipt image type is not supported.');
    }
    if (Number(file.getSize()) > PAYMENT_RECEIPT_MAX_BYTES_) {
      return errorOut_('The receipt image is too large to preview.');
    }
    var bytes = file.getBlob().getBytes();
    if (!bytes || !bytes.length || bytes.length > PAYMENT_RECEIPT_MAX_BYTES_ ||
        !mimeMatchesBytes_(bytes, mimeType)) {
      return errorOut_('The receipt image could not be read.');
    }
    return jsonOut_({
      status: 'ok',
      name: file.getName(),
      mimeType: mimeType,
      data: Utilities.base64Encode(bytes)
    });
  } catch (err) {
    Logger.log('Payment receipt retrieval error: ' + err.message);
    return errorOut_('The receipt image could not be loaded.');
  }
}


/**
 * Queue an owner notice with a private Drive link. The link is not made public;
 * it is accessible only to accounts that already have permission to the file.
 */
function queuePaymentReceiptSubmittedEmail_(record) {
  var recipient = getOwnerNotifyEmail_();
  if (!recipient) return { queued: false, reason: 'no_owner_email' };

  var orderId = String(record.orderId || '');
  var amount = Number(record.amount) || 0;
  var reference = String(record.reference || '');
  var receiptUrl = String(record.receiptUrl || '');
  var submissionId = String(record.submissionId || '');
  if (!orderId || !submissionId || !/^https:\/\/drive\.google\.com\//i.test(receiptUrl)) {
    return { queued: false, reason: 'invalid_receipt_notice' };
  }

  var subject = 'GCash receipt submitted — ' + orderId;
  var body = 'A customer submitted a GCash payment receipt.\n\n' +
    'Order ID: ' + orderId + '\n' +
    'Amount claimed: PHP ' + amount.toFixed(2) + '\n' +
    'GCash reference: ' + reference + '\n' +
    'Submission: ' + submissionId + '\n\n' +
    'Private receipt file (sign in with an account that has access):\n' + receiptUrl + '\n\n' +
    'Important: A screenshot is not proof that funds were received. Check the actual GCash transaction history before recording or verifying the payment.';
  var html = '<div style="font-family:Arial,sans-serif;line-height:1.6;color:#242424">' +
    '<p>A customer submitted a GCash payment receipt.</p>' +
    '<p><b>Order ID:</b> ' + emailHtmlEscape_(orderId) +
    '<br><b>Amount claimed:</b> PHP ' + amount.toFixed(2) +
    '<br><b>GCash reference:</b> ' + emailHtmlEscape_(reference) +
    '<br><b>Submission:</b> ' + emailHtmlEscape_(submissionId) + '</p>' +
    '<p><a href="' + emailHtmlEscape_(receiptUrl) + '">Open private receipt file</a></p>' +
    '<p><b>Important:</b> A screenshot is not proof that funds were received. Check the actual GCash transaction history before recording or verifying the payment.</p>' +
    '</div>';

  return queueEmail_(
    recipient,
    subject,
    body,
    'payment-receipt-submitted:' + submissionId,
    html
  );
}


/**
 * Adds a simple spreadsheet workflow for the shop.
 *
 * Staff first open the receipt URL in the selected PaymentSubmissions row and
 * check the actual incoming GCash transaction in the shop's GCash account.
 * Only then should they choose this menu item.
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Jueh Payments')
    .addItem('Show customer test-payment display', 'approveManualGcashTestDisplay_')
    .addItem('Hide customer test-payment display', 'hideManualGcashTestDisplay_')
    .addToUi();
}

function isManualGcashStagingEnvironment_() {
  return String(PropertiesService.getScriptProperties().getProperty('JUEH_ENVIRONMENT') || '')
    .trim().toUpperCase() === 'STAGING';
}

function isManualGcashTestDisplayApproved_() {
  return isManualGcashStagingEnvironment_() &&
    PropertiesService.getScriptProperties().getProperty('GCASH_TEST_INSTRUCTIONS_APPROVED') === 'true';
}

function confirmPaymentDisplayOwner_() {
  var ui = SpreadsheetApp.getUi();
  var response = ui.prompt(
    'Owner confirmation required',
    'Enter the shop OWNER_PASSCODE to change customer test-payment visibility.',
    ui.ButtonSet.OK_CANCEL
  );
  if (response.getSelectedButton() !== ui.Button.OK) return false;

  var expected = String(getSecret_('OWNER_PASSCODE') || '');
  var supplied = String(response.getResponseText() || '');
  if (!expected || !constantTimeEquals_(expected, supplied)) {
    ui.alert('The owner passcode is incorrect. The customer display was not changed.');
    return false;
  }
  return true;
}

function approveManualGcashTestDisplay_() {
  var ui = SpreadsheetApp.getUi();
  if (!isManualGcashStagingEnvironment_()) {
    ui.alert('This spreadsheet is not marked as the isolated STAGING environment. Nothing was changed.');
    return;
  }
  if (!confirmPaymentDisplayOwner_()) return;

  PropertiesService.getScriptProperties().setProperty('GCASH_TEST_INSTRUCTIONS_APPROVED', 'true');
  ui.alert(
    'Test payment display enabled',
    'Customers with an accepted order and a remaining balance can now see the clearly marked test display. It contains no real GCash number and no scannable QR. Do not send money.',
    ui.ButtonSet.OK
  );
}

function hideManualGcashTestDisplay_() {
  var ui = SpreadsheetApp.getUi();
  if (!isManualGcashStagingEnvironment_()) {
    ui.alert('This spreadsheet is not marked as the isolated STAGING environment. Nothing was changed.');
    return;
  }
  if (!confirmPaymentDisplayOwner_()) return;

  PropertiesService.getScriptProperties().setProperty('GCASH_TEST_INSTRUCTIONS_APPROVED', 'false');
  ui.alert('Test payment display hidden. Customers will no longer see the test instructions.');
}

/**
 * Records one selected receipt through the existing payment ledger and then
 * runs the existing customer payment-verification notification flow.
 *
 * The screenshot alone is never treated as verification. The operator must
 * separately confirm the matching incoming transaction in GCash.
 */
function recordSelectedGcashReceipt_() {
  var ui = SpreadsheetApp.getUi();
  ui.alert(
    'Test mode — payment recording disabled',
    'This staging branch uses fake payment details. A test receipt cannot be recorded as money received, cannot update Amount Paid or PaymentHistory, and must remain pending. Use a separate production release after real payment details and owner verification are configured.',
    ui.ButtonSet.OK
  );
  return;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var activeSheet = ss.getActiveSheet();

  if (!activeSheet || activeSheet.getName() !== PAYMENT_SUBMISSIONS_SHEET_) {
    ui.alert('Open the PaymentSubmissions tab and select the receipt row first.');
    return;
  }

  var selectedRow = activeSheet.getActiveRange()
    ? activeSheet.getActiveRange().getRow() : 0;
  if (selectedRow < 2) {
    ui.alert('Select one customer receipt row, not the header.');
    return;
  }

  var data = activeSheet.getDataRange().getValues();
  var headers = (data[0] || []).map(function (value) { return String(value || '').trim(); });
  var c = paymentSubmissionColumnMap_(headers);
  var row = data[selectedRow - 1];
  var orderId = String(row[c['OrderID']] || '').trim();
  var submissionId = String(row[c['Submission ID']] || '').trim();
  var status = String(row[c['Status']] || '').trim();
  var amount = Number(row[c['Amount']]) || 0;
  var reference = String(row[c['Reference']] || '').trim();

  if (!orderId || !submissionId || amount <= 0 || !reference) {
    ui.alert('The selected row is missing required receipt details.');
    return;
  }
  if (status !== 'Pending Verification') {
    ui.alert('This receipt is not pending. Current status: ' + (status || 'Unknown') + '.');
    return;
  }

  var orderSheet = getOrdersSheet_();
  var orderData = orderSheet.getDataRange().getValues();
  var orderHeaders = (orderData[0] || []).map(function (value) { return String(value || '').trim(); });
  var idCol = orderHeaders.indexOf('OrderID');
  var totalCol = orderHeaders.indexOf('Agreed Total');
  var paidCol = orderHeaders.indexOf('Amount Paid');
  if (idCol < 0 || totalCol < 0 || paidCol < 0) {
    ui.alert('The Orders sheet is missing payment columns.');
    return;
  }

  var orderRow = null;
  for (var i = 1; i < orderData.length; i++) {
    if (String(orderData[i][idCol] || '').trim() === orderId) {
      orderRow = orderData[i];
      break;
    }
  }
  if (!orderRow) {
    ui.alert('The order linked to this receipt was not found.');
    return;
  }

  var total = Number(orderRow[totalCol]) || 0;
  var paid = Number(orderRow[paidCol]) || 0;
  var balanceCents = Math.max(0, Math.round((total - paid) * 100));
  var amountCents = Math.round(amount * 100);
  if (total <= 0 || amountCents <= 0 || amountCents > balanceCents) {
    ui.alert('The submitted amount no longer fits the order balance. Review the order manually.');
    return;
  }

  var choice = ui.alert(
    'Verify GCash transaction before recording',
    'Order: ' + orderId + '\n' +
    'Amount claimed: PHP ' + amount.toFixed(2) + '\n' +
    'GCash reference: ' + reference + '\n\n' +
    'Open the receipt file in this row and check the actual incoming transaction in the shop GCash account. A screenshot alone is not proof of payment.\n\n' +
    'Have you independently confirmed that the matching funds were received?',
    ui.ButtonSet.YES_NO
  );
  if (choice !== ui.Button.YES) return;

  var workerSecret = getSecret_('PORTAL_WORKER_SECRET');
  if (workerSecret.length < 24) {
    ui.alert('The staging PORTAL_WORKER_SECRET Script Property is missing. No payment was recorded.');
    return;
  }

  var trustedContext = {
    portalWorkerSecret: workerSecret,
    portalRole: 'owner'
  };
  var paymentResult = handleRequest_(Object.assign({}, trustedContext, {
    action: 'recordPayment',
    orderId: orderId,
    total: String(total),
    amount: String(amount),
    method: 'GCash',
    reference: reference,
    paymentSubmissionId: submissionId
  }), 'POST');

  if (!paymentResult || paymentResult.status !== 'ok') {
    ui.alert(
      'Payment was not recorded',
      String(paymentResult && paymentResult.message || 'The payment could not be recorded. Check the order and PaymentHistory before retrying.'),
      ui.ButtonSet.OK
    );
    return;
  }

  var verificationResult = handleRequest_(Object.assign({}, trustedContext, {
    action: 'markPaymentVerified',
    orderId: orderId
  }), 'POST');

  if (!verificationResult || verificationResult.status !== 'ok') {
    ui.alert(
      'Payment recorded; verification needs attention',
      'The GCash transaction was added to PaymentHistory and the order balance was updated. However, the customer verification/notice step did not complete: ' +
        String(verificationResult && verificationResult.message || 'Unknown verification error') +
        '. Do not record this receipt a second time. Review the order before proceeding.',
      ui.ButtonSet.OK
    );
    return;
  }

  ui.alert(
    'Payment recorded and verified',
    'Order: ' + orderId + '\n' +
    'Recorded: PHP ' + Number(paymentResult.paid || amount).toFixed(2) + '\n' +
    'Remaining balance: PHP ' + Number(paymentResult.balance || 0).toFixed(2) + '\n' +
    'Payment status: ' + String(paymentResult.paymentStatus || 'Updated') + '\n\n' +
    'The receipt submission is now marked Recorded.',
    ui.ButtonSet.OK
  );
}


/**
 * Public, read-only readiness probe for the staging Worker.
 * It never creates sheets/folders or exposes customer, receipt or Drive data.
 */
function getManualGcashStatus_() {
  try {
    var stagingEnvironment = isManualGcashStagingEnvironment_();
    var testDisplayApproved = isManualGcashTestDisplayApproved_();
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss ? ss.getSheetByName(PAYMENT_SUBMISSIONS_SHEET_) : null;
    var sheetReady = false;

    if (sheet && sheet.getLastRow() >= 1 && sheet.getLastColumn() >= 1) {
      var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn())
        .getDisplayValues()[0]
        .map(function (value) { return String(value || '').trim(); });
      sheetReady = PAYMENT_SUBMISSION_HEADERS_.every(function (header) {
        return headers.indexOf(header) !== -1;
      });
    }

    var folders = DriveApp.getFoldersByName(PAYMENT_RECEIPTS_FOLDER_);
    var folder = folders.hasNext() ? folders.next() : null;
    var folderReady = Boolean(folder);
    var folderPrivate = Boolean(
      folder && folder.getSharingAccess() === DriveApp.Access.PRIVATE
    );

    return jsonOut_({
      status: 'ok',
      environment: stagingEnvironment ? 'staging' : 'unconfigured',
      paymentMode: 'manual-gcash-test',
      mockPayments: true,
      livePayments: false,
      manualGcashCodeInstalled: true,
      stagingEnvironmentConfigured: stagingEnvironment,
      gcashInstructionsApproved: testDisplayApproved,
      receiptSheetReady: sheetReady,
      receiptFolderReady: folderReady,
      receiptFolderPrivate: folderPrivate,
      manualGcashReady: Boolean(stagingEnvironment && sheetReady && folderReady && folderPrivate)
    });
  } catch (err) {
    Logger.log('Manual GCash readiness check failed: ' + (err && err.message ? err.message : err));
    return errorOut_('Manual GCash receipt storage is not initialized.');
  }
}

/**
 * Run once from the Apps Script editor after adding PaymentReceipts.gs.
 * Creates the visible PaymentSubmissions tab and private receipt folder, and
 * prompts the project owner to authorize the Drive access used by customer uploads.
 */
function initializeManualGcashReceipts() {
  if (!isManualGcashStagingEnvironment_()) {
    throw new Error('Set the Script Property JUEH_ENVIRONMENT to STAGING in the isolated test project before initializing payment receipts.');
  }
  var sheet = getPaymentSubmissionsSheet_();
  var folder = getPaymentReceiptsFolder_();
  SpreadsheetApp.flush();
  Logger.log('Manual GCash receipt storage is ready.');
  Logger.log('Submission sheet: ' + sheet.getName());
  Logger.log('Private Drive folder: ' + folder.getName());
  return 'Manual GCash receipt storage initialized.';
}
