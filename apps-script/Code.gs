/**
 * Jueh Tailoring — hardened Google Apps Script backend.
 * Configure Script Properties:
 *   OWNER_PASSCODE (unique, long password, 20+ chars)
 *   ADMIN_PASSCODE (different unique password, 20+ chars)
 *   TEXTBEE_API_KEY (optional)
 *   OWNER_NOTIFY_EMAIL (optional — where new-message alerts go)
 *   OWNER_PHONE (optional — gets a text via TextBee on new messages)
 *
 * Deploy as Web app, execute as Me, who has access Anyone. Public actions are
 * limited and validated; administrative operations require server-held secrets.
 *
 * This file also calls handleExtraAction_(), which lives in Messaging.gs
 * (messaging, website chat, and the team roster).
 */

var ORDERS_SHEET = 'Orders';
var SETTINGS_SHEET = 'Settings';
var DESIGN_FOLDER_NAME = 'Jueh Tailoring — Design Files';
var MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
var MAX_BASE64_LENGTH = 7000000;
var ORDER_HEADERS = [
  'OrderID', 'Timestamp', 'Name', 'Contact', 'Item Type', 'Quantity',
  'Sizes', 'Design Details', 'Needed By', 'Budget Range', 'Status', 'Owner Note',
  'Design File', 'Upload Token Hash', 'Agreed Total', 'Payment Method',
  'Amount Paid', 'Payment Status', 'Payment Verified', 'Payment Verified At',
  'Payment Verified By', 'Payment Notice Status', 'Payment Notice Channel',
  'Confirmed Deadline'
];
var PAYMENT_SHEET = 'PaymentHistory';
var PAYMENT_HEADERS = ['Timestamp', 'OrderID', 'Amount', 'Method', 'Reference', 'Recorded By'];
var ONLINE_PAYMENT_SHEET = 'OnlinePayments';
var ONLINE_PAYMENT_HEADERS = ['Created At', 'OrderID', 'Session ID', 'Reference Number', 'Amount Cents', 'Currency', 'Checkout URL', 'Status', 'Expires At', 'Payment Method', 'Payment ID', 'Event ID', 'Paid At'];
var ALLOWED_STATUSES = ['New', 'Ongoing', 'Done'];
var ALLOWED_MIME_TYPES = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf'
};

function getOrdersSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(ORDERS_SHEET);
  if (!sheet) sheet = ss.insertSheet(ORDERS_SHEET);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(ORDER_HEADERS);
    sheet.hideColumns(14);
    return sheet;
  }
  var lastColumn = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0];
  var requiredHeaders = ORDER_HEADERS;
  requiredHeaders.forEach(function (header) {
    if (headers.indexOf(header) === -1) {
      var nextColumn = sheet.getLastColumn() + 1;
      sheet.getRange(1, nextColumn).setValue(header);
      headers.push(header);
    }
  });
  sheet.hideColumns(14);
  return sheet;
}

function getSettingsSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SETTINGS_SHEET);
  if (!sheet) sheet = ss.insertSheet(SETTINGS_SHEET);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Key', 'Value']);
    sheet.appendRow(['SiteOpen', 'TRUE']);
  }
  return sheet;
}

// These return plain JS objects, not ContentService output — doGet/doPost
// decide how to wrap the result (JSONP, iframe postMessage, or plain JSON).
function jsonOut_(obj) {
  return obj;
}
function errorOut_(message) {
  return { status: 'error', message: message };
}
function getSecret_(key) {
  return String(PropertiesService.getScriptProperties().getProperty(key) || '').trim();
}
function constantTimeEquals_(candidate, expected) {
  candidate = String(candidate || '');
  expected = String(expected || '');
  if (!expected || candidate.length !== expected.length) return false;
  var mismatch = 0;
  for (var i = 0; i < expected.length; i++) {
    mismatch |= candidate.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return mismatch === 0;
}
function isOwnerOrAdmin_(passcode) {
  return constantTimeEquals_(passcode, getSecret_('OWNER_PASSCODE')) ||
    constantTimeEquals_(passcode, getSecret_('ADMIN_PASSCODE'));
}
function isAdmin_(passcode) {
  return constantTimeEquals_(passcode, getSecret_('ADMIN_PASSCODE'));
}
function makeOrderId_() {
  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Manila', 'yyMMdd');
  return 'JT-' + stamp + '-' + Utilities.getUuid().replace(/-/g, '').toUpperCase();
}
function makeUploadToken_() {
  return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
}
function hashToken_(token) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(token || ''), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + ((b & 255).toString(16))).slice(-2); }).join('');
}
function rowToOrder_(headers, row) {
  var order = {};
  for (var j = 0; j < headers.length; j++) {
    var value = row[j];
    order[headers[j]] = value instanceof Date ? value.toISOString() : value;
  }
  delete order['Upload Token Hash'];
  return order;
}
function safeText_(value, maxLength) {
  var s = String(value == null ? '' : value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim().slice(0, maxLength);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}
function normalizeContact_(raw) {
  var s = String(raw || '').trim();
  if (s.indexOf('@') !== -1) return s.toLowerCase();

  var digits = s.replace(/\D/g, '');

  // Canonical Philippine mobile format: 09XXXXXXXXX.
  // Accept 09..., +639..., 639..., and the 10-digit 9XXXXXXXX form.
  if (digits.length === 12 && digits.indexOf('639') === 0) {
    return '0' + digits.slice(2);
  }
  if (digits.length === 10 && digits.charAt(0) === '9') {
    return '0' + digits;
  }
  if (digits.length === 11 && digits.indexOf('09') === 0) {
    return digits;
  }

  // Keep non-Philippine numbers comparable after punctuation is removed.
  return digits;
}
function validContact_(raw) {
  var s = String(raw || '').trim();
  if (s.indexOf('@') !== -1) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 150;
  var digits = s.replace(/\D/g, '');
  return /^[+0-9\s().-]+$/.test(s) && digits.length >= 7 && digits.length <= 15;
}
function siteIsOpen_() {
  var data = getSettingsSheet_().getDataRange().getValues();
  var open = true;
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === 'SiteOpen') open = String(data[i][1]).toUpperCase() === 'TRUE';
  }
  return open;
}
function setSiteOpen_(open) {
  var sheet = getSettingsSheet_();
  var data = sheet.getDataRange().getValues();
  var found = false;
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === 'SiteOpen') {
      sheet.getRange(i + 1, 2).setValue(open ? 'TRUE' : 'FALSE');
      found = true;
    }
  }
  if (!found) sheet.appendRow(['SiteOpen', open ? 'TRUE' : 'FALSE']);
}
function isIsoDateString_(value) {
  var match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  var year = Number(match[1]);
  var month = Number(match[2]);
  var day = Number(match[3]);
  if (year < 2000 || year > 2100) return false;
  var date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}



function expirePayMongoCheckoutSession_(sessionId, secretKey) {
  if (!/^cs_[A-Za-z0-9_]+$/.test(String(sessionId || ''))) return false;
  var authHeader = 'Basic ' + Utilities.base64Encode(secretKey + ':');
  var expireUrl = 'https://api.paymongo.com/v1/checkout_sessions/' +
    encodeURIComponent(sessionId) + '/expire';
  try {
    var response = UrlFetchApp.fetch(expireUrl, {
      method: 'post',
      headers: { Authorization: authHeader },
      muteHttpExceptions: true
    });
    var code = response.getResponseCode();
    if (code >= 200 && code < 300) return true;

    // A 400 can mean the checkout already expired, is paid, or has a payment
    // still processing. Only proceed when retrieval confirms "expired".
    var retrieve = UrlFetchApp.fetch(
      'https://api.paymongo.com/v1/checkout_sessions/' + encodeURIComponent(sessionId),
      { method: 'get', headers: { Authorization: authHeader }, muteHttpExceptions: true }
    );
    if (retrieve.getResponseCode() < 200 || retrieve.getResponseCode() >= 300) return false;
    var resource = JSON.parse(retrieve.getContentText());
    var attributes = resource && resource.data && resource.data.attributes
      ? resource.data.attributes : {};
    return String(attributes.status || '').toLowerCase() === 'expired';
  } catch (err) {
    Logger.log('PayMongo checkout expiry could not be confirmed: ' + err.message);
    return false;
  }
}

function getOnlinePaymentsSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(ONLINE_PAYMENT_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(ONLINE_PAYMENT_SHEET);
    sheet.appendRow(ONLINE_PAYMENT_HEADERS);
    sheet.setFrozenRows(1);
    return sheet;
  }
  var lastColumn = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function (v) {
    return String(v || '').trim();
  });
  ONLINE_PAYMENT_HEADERS.forEach(function (header) {
    if (headers.indexOf(header) === -1) {
      var nextColumn = sheet.getLastColumn() + 1;
      sheet.getRange(1, nextColumn).setValue(header);
      headers.push(header);
    }
  });
  sheet.setFrozenRows(1);
  return sheet;
}

/**
 * Creates a PayMongo Hosted Checkout session using a server-side API key.
 * This action is called only by the trusted Cloudflare Worker.
 */
function createPayMongoCheckout_(p) {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    lock.waitLock(15000);
    locked = true;

    var orderId = String(p.orderId || '').trim();
    var contact = normalizeContact_(p.contact);
    if (!orderId || orderId.length > 80 || !contact || contact.length > 150) {
      return errorOut_('Enter a valid Order ID and the contact used for that order.');
    }

    var orderSheet = getOrdersSheet_();
    var orderData = orderSheet.getDataRange().getValues();
    var headers = (orderData[0] || []).map(function (v) { return String(v || '').trim(); });
    var idCol = headers.indexOf('OrderID');
    var contactCol = headers.indexOf('Contact');
    var itemCol = headers.indexOf('Item Type');
    var totalCol = headers.indexOf('Agreed Total');
    var paidCol = headers.indexOf('Amount Paid');
    if (idCol < 0 || contactCol < 0 || totalCol < 0 || paidCol < 0) {
      return errorOut_('The order payment details are temporarily unavailable.');
    }

    var matchedRow = -1;
    for (var i = 1; i < orderData.length; i++) {
      if (String(orderData[i][idCol] || '').trim() === orderId) {
        if (normalizeContact_(orderData[i][contactCol]) !== contact) {
          return errorOut_('No matching order was found. Check your Order ID and contact details.');
        }
        matchedRow = i;
        break;
      }
    }
    if (matchedRow < 0) return errorOut_('No matching order was found. Check your Order ID and contact details.');

    var totalCents = Math.round((Number(orderData[matchedRow][totalCol]) || 0) * 100);
    var paidCents = Math.round((Number(orderData[matchedRow][paidCol]) || 0) * 100);
    var balanceCents = Math.max(0, totalCents - paidCents);
    if (totalCents <= 0) return errorOut_('The shop has not confirmed a quotation for this order yet.');
    if (balanceCents < 100) return errorOut_('There is no outstanding balance to pay online.');
    if (balanceCents > 10000000) return errorOut_('The online GCash or Maya payment limit is PHP 100,000 per transaction. Contact the shop to arrange another payment method.');

    var secretKey = getSecret_('PAYMONGO_SECRET_KEY');
    if (!/^sk_(test|live)_[A-Za-z0-9_]+$/.test(secretKey)) {
      return errorOut_('Online checkout is not configured yet. Please contact the shop.');
    }
    if (secretKey.indexOf('sk_live_') === 0 &&
        getSecret_('PAYMONGO_LIVE_ENABLED').toUpperCase() !== 'TRUE') {
      return errorOut_('Live payments are disabled while the shop is testing online checkout.');
    }

    var onlineSheet = getOnlinePaymentsSheet_();
    var onlineData = onlineSheet.getDataRange().getValues();
    var onlineHeaders = (onlineData[0] || []).map(function (v) { return String(v || '').trim(); });
    var onlineColumns = {
      orderId: onlineHeaders.indexOf('OrderID'),
      sessionId: onlineHeaders.indexOf('Session ID'),
      reference: onlineHeaders.indexOf('Reference Number'),
      amount: onlineHeaders.indexOf('Amount Cents'),
      url: onlineHeaders.indexOf('Checkout URL'),
      status: onlineHeaders.indexOf('Status'),
      expires: onlineHeaders.indexOf('Expires At')
    };
    var now = new Date();
    for (var j = 1; j < onlineData.length; j++) {
      if (String(onlineData[j][onlineColumns.orderId] || '') !== orderId ||
          String(onlineData[j][onlineColumns.status] || '').toUpperCase() !== 'PENDING') continue;

      var existingAmount = Number(onlineData[j][onlineColumns.amount]);
      var existingUrl = String(onlineData[j][onlineColumns.url] || '');
      var existingSessionId = String(onlineData[j][onlineColumns.sessionId] || '');
      if (existingAmount === balanceCents &&
          existingUrl.indexOf('https://checkout.paymongo.com/') === 0 &&
          /^cs_[A-Za-z0-9_]+$/.test(existingSessionId)) {
        return jsonOut_({
          status: 'ok',
          checkoutUrl: existingUrl,
          sessionId: existingSessionId,
          amount: balanceCents / 100,
          reused: true
        });
      }

      // PayMongo Checkout Sessions stay active until explicitly expired.
      // Never create a second session for the order unless the old one is
      // confirmed expired; it may already be paid or still processing.
      if (!expirePayMongoCheckoutSession_(existingSessionId, secretKey)) {
        return errorOut_('A previous online checkout is still active or being processed. Please refresh the order status or contact the shop before trying again.');
      }
      onlineSheet.getRange(j + 1, onlineColumns.status + 1).setValue('EXPIRED');
    }

    var itemName = itemCol >= 0 ? String(orderData[matchedRow][itemCol] || 'Custom order') : 'Custom order';
    var referenceNumber = 'JT-' +
      Utilities.formatDate(now, 'Asia/Manila', 'yyMMdd') + '-' +
      Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase();
    var returnUrl = 'https://ahnwars.github.io/Jueh-Tailor-Shop/lookup.html';
    var requestBody = {
      data: {
        attributes: {
          line_items: [{
            name: 'Jueh Tailoring - ' + itemName + ' (' + orderId + ')',
            amount: balanceCents,
            currency: 'PHP',
            quantity: 1
          }],
          payment_method_types: ['gcash', 'paymaya'],
          success_url: returnUrl + '?payment=success',
          cancel_url: returnUrl + '?payment=cancelled',
          reference_number: referenceNumber,
          pass_on_fees: false,
          metadata: {
            order_id: orderId,
            integration: 'jueh-tailoring'
          }
        }
      }
    };

    var response = UrlFetchApp.fetch('https://api.paymongo.com/v2/checkout_sessions', {
      method: 'post',
      contentType: 'application/json',
      headers: {
        Authorization: 'Basic ' + Utilities.base64Encode(secretKey + ':'),
        'Idempotency-Key': referenceNumber
      },
      payload: JSON.stringify(requestBody),
      muteHttpExceptions: true
    });
    var httpStatus = response.getResponseCode();
    if (httpStatus < 200 || httpStatus >= 300) {
      Logger.log('PayMongo checkout creation failed with HTTP ' + httpStatus + '.');
      return errorOut_('The payment provider could not create a checkout session. Please contact the shop.');
    }

    var providerResult;
    try {
      providerResult = JSON.parse(response.getContentText());
    } catch (parseError) {
      return errorOut_('The payment provider returned an unreadable response. Please contact the shop.');
    }
    var session = providerResult && providerResult.data ? providerResult.data : null;
    var sessionAttributes = session && session.attributes ? session.attributes : {};
    var checkoutUrl = String(sessionAttributes.checkout_url || '');
    var sessionId = String(session && session.id || '');
    if (!sessionId || checkoutUrl.indexOf('https://checkout.paymongo.com/') !== 0) {
      Logger.log('PayMongo returned an incomplete checkout session.');
      return errorOut_('The payment provider returned an invalid checkout link. Please contact the shop.');
    }

    onlineSheet.appendRow([
      now, orderId, sessionId, referenceNumber, balanceCents, 'PHP',
      checkoutUrl, 'PENDING', '', '', '', '', ''
    ]);
    SpreadsheetApp.flush();

    return jsonOut_({
      status: 'ok',
      checkoutUrl: checkoutUrl,
      sessionId: sessionId,
      amount: balanceCents / 100,
      reused: false
    });
  } catch (err) {
    Logger.log('PayMongo checkout error: ' + (err && err.message ? err.message : err));
    return errorOut_('Online checkout could not be started. Please try again or contact the shop.');
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (ignoreLock) {}
    }
  }
}

/**
 * Applies a signed, trusted PayMongo checkout-paid event exactly once.
 * Signature validation is performed by Cloudflare before this action is called.
 */
function processPayMongoWebhook_(p) {
  var event = p.event || {};
  var root = event.data || {};
  var rootAttributes = root.attributes || {};
  var eventType = String(rootAttributes.type || root.type || event.type || '');
  if (eventType !== 'checkout_session.payment.paid') {
    return jsonOut_({ status: 'ok', ignored: true });
  }

  var session = rootAttributes.data || root.data || null;
  var sessionAttributes = session && session.attributes ? session.attributes : {};
  var sessionId = String(session && session.id || '');
  var referenceNumber = String(sessionAttributes.reference_number || '');
  if (!sessionId) return errorOut_('The payment event did not contain a checkout session ID.');

  var payments = Array.isArray(sessionAttributes.payments) ? sessionAttributes.payments : [];
  var paidPayment = null;
  for (var i = 0; i < payments.length; i++) {
    var paymentAttributes = payments[i] && payments[i].attributes ? payments[i].attributes : {};
    if (String(paymentAttributes.status || payments[i].status || '').toLowerCase() === 'paid') {
      paidPayment = payments[i];
      break;
    }
  }
  if (!paidPayment) return errorOut_('The paid checkout event did not include a paid payment record.');

  var paidAttributes = paidPayment.attributes || {};
  var amountCents = Math.round(Number(paidAttributes.amount));
  var currency = String(paidAttributes.currency || 'PHP').toUpperCase();
  if (!isFinite(amountCents) || amountCents <= 0 || currency !== 'PHP') {
    return errorOut_('The payment amount or currency is invalid.');
  }

  var eventId = String(root.id || event.id || ('checkout:' + sessionId));
  var liveMode = root.livemode;
  if (liveMode == null) liveMode = rootAttributes.livemode;
  var secretKey = getSecret_('PAYMONGO_SECRET_KEY');
  if (!secretKey) return errorOut_('The payment provider is not configured.');
  var keyIsLive = secretKey.indexOf('sk_live_') === 0;
  if (liveMode != null && Boolean(liveMode) !== keyIsLive) {
    return errorOut_('The payment event mode does not match the configured payment key.');
  }

  var source = paidAttributes.source || {};
  var sourceType = String(source.type || '').toLowerCase();
  var paymentMethod = sourceType === 'gcash' ? 'PayMongo GCash' :
    (sourceType === 'paymaya' || sourceType === 'maya') ? 'PayMongo Maya' : 'PayMongo';
  var paymentId = String(paidPayment.id || '');
  var lock = LockService.getScriptLock();
  var locked = false;
  var recordedPayment = null;

  try {
    lock.waitLock(15000);
    locked = true;

    var onlineSheet = getOnlinePaymentsSheet_();
    var onlineData = onlineSheet.getDataRange().getValues();
    var onlineHeaders = (onlineData[0] || []).map(function (v) { return String(v || '').trim(); });
    var c = {
      orderId: onlineHeaders.indexOf('OrderID'),
      sessionId: onlineHeaders.indexOf('Session ID'),
      reference: onlineHeaders.indexOf('Reference Number'),
      amount: onlineHeaders.indexOf('Amount Cents'),
      status: onlineHeaders.indexOf('Status'),
      method: onlineHeaders.indexOf('Payment Method'),
      paymentId: onlineHeaders.indexOf('Payment ID'),
      eventId: onlineHeaders.indexOf('Event ID'),
      paidAt: onlineHeaders.indexOf('Paid At')
    };
    var onlineRow = -1;
    for (var j = 1; j < onlineData.length; j++) {
      if (String(onlineData[j][c.eventId] || '') === eventId) {
        return jsonOut_({ status: 'ok', duplicate: true });
      }
      if (String(onlineData[j][c.sessionId] || '') === sessionId ||
          (referenceNumber && String(onlineData[j][c.reference] || '') === referenceNumber)) {
        onlineRow = j + 1;
      }
    }
    if (onlineRow < 0) {
      Logger.log('PayMongo paid event has no matching local checkout session: ' + sessionId);
      return errorOut_('The checkout session was not found in the Jueh Tailoring payment records.');
    }
    if (String(onlineSheet.getRange(onlineRow, c.status + 1).getValue() || '').toUpperCase() === 'PAID') {
      return jsonOut_({ status: 'ok', duplicate: true });
    }

    var orderId = String(onlineSheet.getRange(onlineRow, c.orderId + 1).getValue() || '');
    var expectedAmountCents = Number(onlineSheet.getRange(onlineRow, c.amount + 1).getValue());
    if (amountCents !== expectedAmountCents) {
      onlineSheet.getRange(onlineRow, c.status + 1).setValue('REVIEW');
      onlineSheet.getRange(onlineRow, c.paymentId + 1).setValue(paymentId);
      onlineSheet.getRange(onlineRow, c.eventId + 1).setValue(eventId);
      Logger.log('PayMongo amount mismatch requires manual review for order ' + orderId + '.');
      return jsonOut_({ status: 'ok', needsReview: true });
    }

    var orderSheet = getOrdersSheet_();
    var orderData = orderSheet.getDataRange().getValues();
    var orderHeaders = (orderData[0] || []).map(function (v) { return String(v || '').trim(); });
    var orderColumns = {
      orderId: orderHeaders.indexOf('OrderID'),
      name: orderHeaders.indexOf('Name'),
      contact: orderHeaders.indexOf('Contact'),
      total: orderHeaders.indexOf('Agreed Total') + 1,
      method: orderHeaders.indexOf('Payment Method') + 1,
      paid: orderHeaders.indexOf('Amount Paid') + 1,
      status: orderHeaders.indexOf('Payment Status') + 1,
      verified: orderHeaders.indexOf('Payment Verified') + 1,
      verifiedAt: orderHeaders.indexOf('Payment Verified At') + 1,
      verifiedBy: orderHeaders.indexOf('Payment Verified By') + 1,
      deadline: orderHeaders.indexOf('Confirmed Deadline')
    };
    var orderRow = -1;
    for (var k = 1; k < orderData.length; k++) {
      if (String(orderData[k][orderColumns.orderId]) === orderId) {
        orderRow = k + 1;
        break;
      }
    }
    if (orderRow < 0) {
      onlineSheet.getRange(onlineRow, c.status + 1).setValue('REVIEW');
      onlineSheet.getRange(onlineRow, c.eventId + 1).setValue(eventId);
      return jsonOut_({ status: 'ok', needsReview: true });
    }

    var currentTotalCents = Math.round((Number(orderData[orderRow - 1][orderColumns.total - 1]) || 0) * 100);
    var paidBeforeCents = Math.round((Number(orderData[orderRow - 1][orderColumns.paid - 1]) || 0) * 100);
    var balanceCents = Math.max(0, currentTotalCents - paidBeforeCents);
    if (balanceCents < amountCents) {
      onlineSheet.getRange(onlineRow, c.status + 1).setValue('REVIEW');
      onlineSheet.getRange(onlineRow, c.paymentId + 1).setValue(paymentId);
      onlineSheet.getRange(onlineRow, c.eventId + 1).setValue(eventId);
      Logger.log('PayMongo payment exceeds current balance and requires review for order ' + orderId + '.');
      return jsonOut_({ status: 'ok', needsReview: true });
    }

    var historySheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PAYMENT_SHEET);
    if (!historySheet) {
      historySheet = SpreadsheetApp.getActiveSpreadsheet().insertSheet(PAYMENT_SHEET);
      historySheet.appendRow(PAYMENT_HEADERS);
      historySheet.setFrozenRows(1);
    }
    var historyReference = 'PayMongo session ' + sessionId + (paymentId ? ' / payment ' + paymentId : '');
    historySheet.appendRow([
      new Date(), orderId, amountCents / 100, paymentMethod,
      safeText_(historyReference, 120), 'PayMongo webhook'
    ]);
    var historyRow = historySheet.getLastRow();

    var paidAfterCents = paidBeforeCents + amountCents;
    var paidAfter = paidAfterCents / 100;
    var currentTotal = currentTotalCents / 100;
    var balanceAfter = Math.max(0, currentTotalCents - paidAfterCents) / 100;
    var paymentStatus = balanceAfter <= 0 ? 'Paid' : 'Partially paid';
    orderSheet.getRange(orderRow, orderColumns.method).setValue(paymentMethod);
    orderSheet.getRange(orderRow, orderColumns.paid).setValue(paidAfter);
    orderSheet.getRange(orderRow, orderColumns.status).setValue(paymentStatus);
    orderSheet.getRange(orderRow, orderColumns.verified).setValue(true);
    orderSheet.getRange(orderRow, orderColumns.verifiedAt).setValue(new Date());
    orderSheet.getRange(orderRow, orderColumns.verifiedBy).setValue('PayMongo webhook');

    onlineSheet.getRange(onlineRow, c.status + 1).setValue('PAID');
    onlineSheet.getRange(onlineRow, c.method + 1).setValue(paymentMethod);
    onlineSheet.getRange(onlineRow, c.paymentId + 1).setValue(paymentId);
    onlineSheet.getRange(onlineRow, c.eventId + 1).setValue(eventId);
    onlineSheet.getRange(onlineRow, c.paidAt + 1).setValue(new Date());
    SpreadsheetApp.flush();

    recordedPayment = {
      orderId: orderId,
      name: orderColumns.name >= 0 ? String(orderData[orderRow - 1][orderColumns.name] || 'Customer') : 'Customer',
      contact: orderColumns.contact >= 0 ? String(orderData[orderRow - 1][orderColumns.contact] || '') : '',
      total: currentTotal,
      amount: amountCents / 100,
      paid: paidAfter,
      balance: balanceAfter,
      paymentStatus: paymentStatus,
      transactionRow: historyRow,
      confirmedDeadline: orderColumns.deadline >= 0 ? String(orderData[orderRow - 1][orderColumns.deadline] || '') : ''
    };
  } catch (err) {
    Logger.log('PayMongo webhook processing error: ' + (err && err.message ? err.message : err));
    return errorOut_('The payment could not be reconciled with the order.');
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (ignoreLock) {}
    }
  }

  if (recordedPayment) {
    try {
      queuePaymentRecordedEmail_(recordedPayment);
    } catch (emailError) {
      Logger.log('PayMongo payment email enqueue warning for ' + recordedPayment.orderId + ': ' + emailError.message);
    }
  }
  return jsonOut_({ status: 'ok', recorded: true });
}

function getDesignFolder_() {
  var folders = DriveApp.getFoldersByName(DESIGN_FOLDER_NAME);
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(DESIGN_FOLDER_NAME);
  folder.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.VIEW);
  return folder;
}

/** Extracts a Drive file ID from a Drive URL and returns a thumbnail URL, or '' if not possible. */
function driveThumbUrl_(driveUrl) {
  if (!driveUrl) return '';
  var match = String(driveUrl).match(/[-\w]{25,}/);
  return match ? 'https://drive.google.com/thumbnail?id=' + match[0] + '&sz=w300' : '';
}

/** Run once manually after deployment to privatize files uploaded before this patch. */
function lockDownDesignFiles() {
  var folders = DriveApp.getFoldersByName(DESIGN_FOLDER_NAME);
  if (!folders.hasNext()) return 'No design folder found.';
  var folder = folders.next();
  folder.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.VIEW);
  var files = folder.getFiles();
  var count = 0;
  while (files.hasNext()) {
    files.next().setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.VIEW);
    count++;
  }
  return 'Made the folder private and updated ' + count + ' files.';
}

function normalizeSmsPhone_(contact) {
  if (String(contact || '').indexOf('@') !== -1) return '';
  var digits = String(contact || '').replace(/\D/g, '');
  if (digits.indexOf('0') === 0 && digits.length === 11) {
    digits = '63' + digits.slice(1);
  } else if (digits.length === 10 && digits.charAt(0) === '9') {
    digits = '63' + digits;
  }
  return /^639\d{9}$/.test(digits) ? '+' + digits : '';
}

function sendDoneEmail_(contact, name, orderId) {
  return queueOrderStatusEmail_(contact, name, orderId, 'Done', '');
}

function sendTextBeeSms_(contact, message, orderId) {
  var apiKey = getSecret_('TEXTBEE_API_KEY');
  if (!apiKey) return { sent: false, reason: 'not_configured' };
  var phone = normalizeSmsPhone_(contact);
  if (!phone) return { sent: false, reason: 'invalid_phone' };
  try {
    var payload = { recipients: [phone], message: message };
    var deviceId = getSecret_('TEXTBEE_DEVICE_ID');
    if (deviceId) payload.deviceId = deviceId;
    var response = UrlFetchApp.fetch('https://api.textbee.dev/api/v1/gateway/send-sms', {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-api-key': apiKey },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    var code = response.getResponseCode();
    if (code < 200 || code >= 300) {
      Logger.log('TextBee SMS failed for order ' + orderId + '. HTTP ' + code);
      return { sent: false, reason: 'provider_error', httpStatus: code };
    }
    return { sent: true };
  } catch (err) {
    Logger.log('TextBee SMS failed for order ' + orderId + ': ' + err.message);
    return { sent: false, reason: 'request_failed' };
  }
}

function sendOrderReceivedSms_(contact, orderId) {
  var normalizedContact = normalizeContact_(contact);
  var trackUrl = buildCustomerTrackUrl_(orderId, normalizedContact);
  return sendTextBeeSms_(normalizedContact,
    'Jueh Tailoring: We received your order. Order ID: ' + orderId +
    '. Phone used: ' + normalizedContact +
    '. Track your order and message us: ' + trackUrl,
    orderId);
}

function sendOrderStatusSms_(contact, orderId, status) {
  var normalizedContact = normalizeContact_(contact);
  var label = String(status || '').trim();
  var detail = label === 'Ongoing'
    ? 'Your order is now in production.'
    : label === 'Done'
      ? 'Your order is complete. Contact the shop to arrange pickup.'
      : 'Your order status has been updated.';
  var trackUrl = buildCustomerTrackUrl_(orderId, normalizedContact);
  return sendTextBeeSms_(normalizedContact,
    'Jueh Tailoring: ' + detail +
    ' Order ID: ' + orderId +
    '. Phone used: ' + normalizedContact +
    '. Status: ' + label +
    '. Track and message us: ' + trackUrl,
    orderId);
}
function mimeMatchesBytes_(bytes, mimeType) {
  function b(i) { return bytes[i] & 255; }
  if (mimeType === 'application/pdf') return bytes.length >= 5 && b(0) === 37 && b(1) === 80 && b(2) === 68 && b(3) === 70 && b(4) === 45;
  if (mimeType === 'image/jpeg') return bytes.length >= 3 && b(0) === 255 && b(1) === 216 && b(2) === 255;
  if (mimeType === 'image/png') return bytes.length >= 8 && b(0) === 137 && b(1) === 80 && b(2) === 78 && b(3) === 71 && b(4) === 13 && b(5) === 10 && b(6) === 26 && b(7) === 10;
  if (mimeType === 'image/webp') return bytes.length >= 12 && b(0) === 82 && b(1) === 73 && b(2) === 70 && b(3) === 70 && b(8) === 87 && b(9) === 69 && b(10) === 66 && b(11) === 80;
  return false;
}

function processUpload_(p) {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    lock.waitLock(5000);
    locked = true;
    return processUploadLocked_(p);
  } catch (err) {
    Logger.log('Upload processing error: ' + err.message);
    return errorOut_('Upload failed. Please try again.');
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (ignore) {}
    }
  }
}
function processUploadLocked_(p) {
  var orderId = String(p.orderId || '').trim();
  var token = String(p.uploadToken || '').trim();
  var data64 = String(p.data || '').trim();
  var mimeType = String(p.mimeType || '').toLowerCase().trim();
  if (!orderId || !token || !data64) return errorOut_('Missing file, authorization token, or order ID.');
  if (data64.length > MAX_BASE64_LENGTH) return errorOut_('File is too large. Maximum size is 5 MB.');
  if (!Object.prototype.hasOwnProperty.call(ALLOWED_MIME_TYPES, mimeType)) {
    return errorOut_('File type not allowed. Upload a JPG, PNG, WEBP, or PDF.');
  }

  var sheet = getOrdersSheet_();
  var rows = sheet.getDataRange().getValues();
  var rowNumber = -1;
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === orderId) {
      rowNumber = i + 1;
      if (!rows[i][13] || !constantTimeEquals_(hashToken_(token), String(rows[i][13]))) {
        return errorOut_('Upload authorization failed.');
      }
      if (String(rows[i][12] || '').trim()) return errorOut_('A design file is already attached to this order.');
      break;
    }
  }
  if (rowNumber < 0) return errorOut_('Order not found.');

  var createdFile = null;
  try {
    var bytes = Utilities.base64Decode(data64);
    if (!bytes || bytes.length === 0) return errorOut_('The uploaded file is empty.');
    if (bytes.length > MAX_UPLOAD_BYTES) return errorOut_('File is too large. Maximum size is 5 MB.');
    if (!mimeMatchesBytes_(bytes, mimeType)) return errorOut_('File content does not match its declared type.');

    var baseName = String(p.filename || 'design').replace(/\.[^.]*$/, '');
    baseName = baseName.replace(/[^a-zA-Z0-9 _-]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'design';
    var filename = baseName + ALLOWED_MIME_TYPES[mimeType];
    createdFile = getDesignFolder_().createFile(Utilities.newBlob(bytes, mimeType, filename));
    createdFile.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.VIEW);
    sheet.getRange(rowNumber, 13).setValue(createdFile.getUrl());
    sheet.getRange(rowNumber, 14).clearContent();
    return jsonOut_({ status: 'ok' });
  } catch (err) {
    if (createdFile) {
      try { createdFile.setTrashed(true); } catch (ignore) {}
    }
    Logger.log('Upload save error: ' + err.message);
    return errorOut_('Could not save the file. Use a JPG, PNG, WEBP, or PDF under 5 MB.');
  }
}


/** Basic cooldown for repeated public lookup/recovery attempts using the same inputs.
 * This reduces accidental bursts and simple enumeration; it is not IP-based abuse
 * protection and must not be treated as a substitute for stronger authentication.
 */
function publicRequestCooldown_(prefix, value, seconds) {
  try {
    var key = prefix + '_' + hashToken_(String(value || '')).slice(0, 40);
    var cache = CacheService.getScriptCache();
    if (cache.get(key)) return false;
    cache.put(key, '1', seconds);
  } catch (err) {
    Logger.log('Public request cooldown unavailable: ' + err.message);
  }
  return true;
}

var ORDER_ACTIVITY_SHEET = 'OrderActivity';
var ORDER_ACTIVITY_HEADERS = ['Timestamp', 'OrderID', 'Actor', 'Previous Status', 'New Status', 'Change'];

function recordOrderActivity_(orderId, actor, previousStatus, newStatus, change) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(ORDER_ACTIVITY_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(ORDER_ACTIVITY_SHEET);
    sheet.appendRow(ORDER_ACTIVITY_HEADERS);
    sheet.setFrozenRows(1);
  }
  sheet.appendRow([new Date(), orderId, actor, previousStatus, newStatus, change]);
  return sheet.getLastRow();
}

/** Creates a dated copy of the active order spreadsheet in a restricted Drive folder. */
function createDailySpreadsheetBackup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('No active spreadsheet is available.');
  var folders = DriveApp.getFoldersByName('Jueh Tailoring Spreadsheet Backups');
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder('Jueh Tailoring Spreadsheet Backups');
  var tz = Session.getScriptTimeZone() || 'Asia/Manila';
  var stamp = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd_HHmm');
  var copy = DriveApp.getFileById(ss.getId()).makeCopy('Jueh Tailoring Backup ' + stamp, folder);
  Logger.log('Spreadsheet backup created: ' + copy.getId());
  return 'Backup created: ' + copy.getName();
}

/** Run once manually to authorize Drive and install one daily backup trigger. */
function installDailyBackupTrigger() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Open the bound spreadsheet project before installing backups.');
  var folderIterator = DriveApp.getFoldersByName('Jueh Tailoring Spreadsheet Backups');
  if (!folderIterator.hasNext()) DriveApp.createFolder('Jueh Tailoring Spreadsheet Backups');
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'createDailySpreadsheetBackup') {
      return 'A daily spreadsheet backup trigger already exists.';
    }
  }
  ScriptApp.newTrigger('createDailySpreadsheetBackup').timeBased().everyDays(1).atHour(2).create();
  return 'Daily backup trigger installed. Confirm the first backup appears in Drive.';
}


/* ---------- Private management portal authentication ---------- */
/*
 * Required Script Properties:
 *   PORTAL_WORKER_SECRET — shared only with the Cloudflare Worker
 *   PORTAL_OWNER_EMAIL   — approved owner identity
 *   PORTAL_ADMIN_EMAIL   — approved administrator identity
 *
 * The Worker calls the two portal login-code actions below. For all
 * management actions it injects portalWorkerSecret + portalRole on the
 * server side. Never expose PORTAL_WORKER_SECRET to browser JavaScript.
 */

function isTrustedPortalWorker_(p) {
  return constantTimeEquals_(
    String((p && p.portalWorkerSecret) || ''),
    getSecret_('PORTAL_WORKER_SECRET')
  );
}

function portalRoleForEmail_(email) {
  var normalized = String(email || '').trim().toLowerCase();
  if (!normalized) return '';
  var ownerEmail = getSecret_('PORTAL_OWNER_EMAIL').toLowerCase();
  var adminEmail = getSecret_('PORTAL_ADMIN_EMAIL').toLowerCase();

  // Admin is checked first in case the same address was accidentally entered
  // in both properties. The two roles should nevertheless use distinct emails.
  if (adminEmail && constantTimeEquals_(normalized, adminEmail)) return 'admin';
  if (ownerEmail && constantTimeEquals_(normalized, ownerEmail)) return 'owner';
  return '';
}

function portalOtpCacheKey_(prefix, email) {
  return 'jt_portal_' + prefix + '_' + hashToken_(String(email || '').toLowerCase()).slice(0, 40);
}

function requestPortalLoginCode_(p) {
  if (!isTrustedPortalWorker_(p)) return errorOut_('Unauthorized portal service.');

  var email = String(p.email || '').trim().toLowerCase();
  var role = portalRoleForEmail_(email);
  if (!role) return errorOut_('This email is not authorized for the management portal.');

  var cache = CacheService.getScriptCache();
  var otpKey = portalOtpCacheKey_('otp', email);
  var cooldownKey = portalOtpCacheKey_('cooldown', email);
  var rateKey = portalOtpCacheKey_('rate', email);
  var lock = LockService.getScriptLock();
  var locked = false;

  try {
    lock.waitLock(5000);
    locked = true;
    if (cache.get(cooldownKey)) {
      return errorOut_('A verification code was sent recently. Please wait two minutes.');
    }
    var recentRequests = Number(cache.get(rateKey) || 0);
    if (recentRequests >= 3) {
      return errorOut_('Too many verification requests. Try again in ten minutes.');
    }

    // Apps Script UUIDs are generated from a cryptographically strong source.
    var hex = Utilities.getUuid().replace(/-/g, '').substring(0, 8);
    var code = String((parseInt(hex, 16) % 900000) + 100000);
    var salt = Utilities.getUuid();
    var now = Date.now();
    var record = {
      hash: hashToken_(email + '|' + code + '|' + salt),
      salt: salt,
      role: role,
      expiresAt: now + (10 * 60 * 1000),
      attempts: 0
    };

    cache.put(otpKey, JSON.stringify(record), 600);
    cache.put(cooldownKey, '1', 120);
    cache.put(rateKey, String(recentRequests + 1), 600);

    // Send immediately: login codes must not sit behind ordinary transactional
    // email throttling. This action is callable only by the secret-bearing Worker.
    MailApp.sendEmail({
      to: email,
      subject: 'Your Jueh Tailoring portal verification code',
      body: 'Your Jueh Tailoring management portal verification code is: ' + code +
        '\n\nThis code expires in 10 minutes and can be used once. Do not share it.' +
        '\n\nIf you did not request this code, you can ignore this email.',
      name: 'Jueh Tailoring'
    });

    return jsonOut_({ status: 'ok', message: 'Verification code sent.' });
  } catch (err) {
    try { cache.remove(otpKey); } catch (ignoreCache) {}
    Logger.log('Portal verification email error: ' + (err && err.message ? err.message : err));
    return errorOut_('Could not send a verification code. Please try again later.');
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (ignoreLock) {}
    }
  }
}

function verifyPortalLoginCode_(p) {
  if (!isTrustedPortalWorker_(p)) return errorOut_('Unauthorized portal service.');

  var email = String(p.email || '').trim().toLowerCase();
  var code = String(p.code || '').trim();
  var currentRole = portalRoleForEmail_(email);
  if (!currentRole || !/^\d{6}$/.test(code)) {
    return errorOut_('The verification code is invalid or expired.');
  }

  var cache = CacheService.getScriptCache();
  var otpKey = portalOtpCacheKey_('otp', email);
  var lock = LockService.getScriptLock();
  var locked = false;

  try {
    lock.waitLock(5000);
    locked = true;
    var raw = cache.get(otpKey);
    if (!raw) return errorOut_('The verification code is invalid or expired.');

    var record;
    try { record = JSON.parse(raw); }
    catch (parseErr) {
      cache.remove(otpKey);
      return errorOut_('The verification code is invalid or expired.');
    }

    var remainingSeconds = Math.ceil((Number(record.expiresAt) - Date.now()) / 1000);
    if (remainingSeconds <= 0 || record.role !== currentRole) {
      cache.remove(otpKey);
      return errorOut_('The verification code is invalid or expired.');
    }
    if (Number(record.attempts || 0) >= 5) {
      cache.remove(otpKey);
      return errorOut_('Too many incorrect codes. Request a new verification code.');
    }

    var candidateHash = hashToken_(email + '|' + code + '|' + String(record.salt || ''));
    if (!constantTimeEquals_(candidateHash, String(record.hash || ''))) {
      record.attempts = Number(record.attempts || 0) + 1;
      cache.put(otpKey, JSON.stringify(record), Math.max(1, Math.min(600, remainingSeconds)));
      return errorOut_('The verification code is incorrect.');
    }

    // One-time use: remove the challenge before returning the verified role.
    cache.remove(otpKey);
    return jsonOut_({ status: 'ok', role: currentRole });
  } catch (err) {
    Logger.log('Portal verification check error: ' + (err && err.message ? err.message : err));
    return errorOut_('Could not verify the code. Please try again.');
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (ignoreLock) {}
    }
  }
}

function authorizePortalAction_(action, p) {
  var protectedActions = {
    getOrders: true,
    getAdminOrders: true,
    recordPayment: true,
    reconcilePaymentSummary: true,
    markPaymentVerified: true,
    getPaymentHistory: true,
    setOrderDeadline: true,
    updateOrder: true,
    setSiteStatus: true,
    ownerGetMessages: true,
    ownerSendMessage: true,
    getRoster: true,
    getInbox: true,
    getUnreadCounts: true,
    getWebsiteAnalytics: true,
    getDesignImage: true
  };

  if (!protectedActions[action]) return null;
  if (!isTrustedPortalWorker_(p)) {
    return errorOut_('Management access must go through the authenticated portal.');
  }

  var role = String(p.portalRole || '').trim().toLowerCase();
  if (role !== 'owner' && role !== 'admin') {
    return errorOut_('A valid portal session is required.');
  }
  if ((action === 'getAdminOrders' || action === 'setSiteStatus') && role !== 'admin') {
    return errorOut_('Administrator access is required for this action.');
  }

  // Existing business logic continues to use the established passcode helpers,
  // but the real passcodes are loaded server-side only after Worker validation.
  var serverPasscode = role === 'admin'
    ? getSecret_('ADMIN_PASSCODE')
    : getSecret_('OWNER_PASSCODE');
  if (!serverPasscode) return errorOut_('Portal credentials are not configured.');

  p.passcode = serverPasscode;
  return null;
}
/* ---------- End private management portal authentication ---------- */



function getWebsiteVisitsSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('WebsiteVisits');
  if (!sheet) sheet = ss.insertSheet('WebsiteVisits');
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Timestamp', 'Entry Page', 'Referrer Domain']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * Public, anonymous website-entry counter.
 * A random browser-tab token prevents duplicate counts during one tab session.
 * The token is hashed for cache lookup and is never written to the spreadsheet.
 */
function recordWebsiteVisit_(p) {
  var visitorId = String(p.visitorId || '').trim();
  if (!/^[0-9a-f-]{32,40}$/i.test(visitorId)) {
    return errorOut_('Invalid visitor session.');
  }

  var page = String(p.page || '').trim();
  var allowedPages = ['Home', 'Order tracking', 'Privacy & terms'];
  if (allowedPages.indexOf(page) === -1) return errorOut_('Invalid page.');

  var referrer = String(p.referrer || '').trim().toLowerCase();
  if (referrer.length > 120 || (referrer && !/^[a-z0-9.-]+$/.test(referrer))) {
    referrer = '';
  }

  var cache = CacheService.getScriptCache();
  var visitKey = 'jt_website_visit_' + hashToken_(visitorId).substring(0, 40);
  var rateKey = 'jt_website_visit_rate_' + Math.floor(Date.now() / 300000);
  var lock = LockService.getScriptLock();
  var locked = false;

  try {
    lock.waitLock(5000);
    locked = true;

    if (cache.get(visitKey)) {
      return jsonOut_({ status: 'ok', recorded: false, reason: 'already_counted' });
    }

    // Limit public writes to 50 new browser sessions per five-minute window.
    // This is intentionally generous for the shop while reducing log abuse.
    var rateCount = Number(cache.get(rateKey) || 0);
    if (rateCount >= 50) {
      return jsonOut_({ status: 'ok', recorded: false, reason: 'rate_limited' });
    }

    var sheet = getWebsiteVisitsSheet_();
    sheet.appendRow([new Date(), page, referrer || 'Direct']);
    cache.put(visitKey, '1', 21600);
    cache.put(rateKey, String(rateCount + 1), 600);

    return jsonOut_({ status: 'ok', recorded: true });
  } catch (err) {
    Logger.log('Website visit logging warning: ' + err.message);
    return errorOut_('Visit could not be recorded.');
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (ignoreVisitLock) {}
    }
  }
}

function getWebsiteAnalytics_() {
  var sheet = getWebsiteVisitsSheet_();
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return jsonOut_({
      status: 'ok',
      visitsToday: 0,
      visitsLast7Days: 0,
      visitsAllTime: 0,
      recentVisits: []
    });
  }

  // Read a bounded history window for dashboard speed. The all-time count
  // remains exact because each row represents one counted browser-tab session.
  var startRow = Math.max(2, lastRow - 4999);
  var rows = sheet.getRange(startRow, 1, lastRow - startRow + 1, 3).getValues();
  var now = new Date();
  var todayKey = Utilities.formatDate(now, 'Asia/Manila', 'yyyy-MM-dd');
  var weekCutoff = now.getTime() - (7 * 24 * 60 * 60 * 1000);
  var visitsToday = 0;
  var visitsLast7Days = 0;
  var recentVisits = [];

  rows.forEach(function (row) {
    var date = row[0] instanceof Date ? row[0] : new Date(row[0]);
    if (isNaN(date.getTime())) return;

    if (Utilities.formatDate(date, 'Asia/Manila', 'yyyy-MM-dd') === todayKey) {
      visitsToday++;
    }
    if (date.getTime() >= weekCutoff && date.getTime() <= now.getTime()) {
      visitsLast7Days++;
    }

    recentVisits.push({
      timestamp: date.toISOString(),
      page: String(row[1] || 'Website'),
      referrer: String(row[2] || 'Direct')
    });
  });

  recentVisits.sort(function (a, b) {
    return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
  });

  return jsonOut_({
    status: 'ok',
    visitsToday: visitsToday,
    visitsLast7Days: visitsLast7Days,
    visitsAllTime: lastRow - 1,
    recentVisits: recentVisits.slice(0, 12)
  });
}


/**
 * Returns an attached design file to an authenticated Owner/Admin portal.
 * Drive files remain private; the Apps Script service reads the bytes server-side.
 */
function getDesignImage_(p) {
  var orderId = String(p.orderId || '').trim();
  if (!orderId || orderId.length > 80) return errorOut_('Invalid order ID.');

  var sheet = getOrdersSheet_();
  var values = sheet.getDataRange().getValues();
  if (!values || values.length < 2) return errorOut_('No design file is attached to this order.');

  var headers = values[0].map(function (value) { return String(value || '').trim(); });
  var orderIdColumn = headers.indexOf('OrderID');
  if (orderIdColumn < 0) orderIdColumn = headers.indexOf('Order ID');
  var designColumn = headers.indexOf('Design File');
  if (orderIdColumn < 0 || designColumn < 0) {
    return errorOut_('The order sheet is missing its design-file columns.');
  }

  var driveUrl = '';
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][orderIdColumn] || '').trim() === orderId) {
      driveUrl = String(values[i][designColumn] || '').trim();
      break;
    }
  }
  if (!driveUrl) return errorOut_('No design file is attached to this order.');

  // Design File is written by this application from DriveApp.getUrl().
  // Accept only Google Drive file URLs and extract the file ID.
  if (!/^https:\/\/drive\.google\.com\//i.test(driveUrl)) {
    return errorOut_('The saved design-file reference is invalid.');
  }
  var idMatch = driveUrl.match(/\/file\/d\/([A-Za-z0-9_-]{25,})/) ||
    driveUrl.match(/[?&]id=([A-Za-z0-9_-]{25,})/);
  if (!idMatch) return errorOut_('The saved design-file reference is invalid.');

  try {
    var folderIterator = DriveApp.getFoldersByName(DESIGN_FOLDER_NAME);
    if (!folderIterator.hasNext()) return errorOut_('The design storage folder could not be found.');
    var designFolderIds = {};
    while (folderIterator.hasNext()) designFolderIds[folderIterator.next().getId()] = true;
    var file = DriveApp.getFileById(idMatch[1]);

    // Do not turn this endpoint into a general Drive-file reader. The file
    // must be inside one of the shop's specifically named private design folders.
    // Checking every exact-name folder also handles older duplicate folders.
    var parents = file.getParents();
    var belongsToDesignFolder = false;
    while (parents.hasNext()) {
      if (designFolderIds[parents.next().getId()]) {
        belongsToDesignFolder = true;
        break;
      }
    }
    if (!belongsToDesignFolder) return errorOut_('The design file is not in the shop design folder.');

    var mimeType = String(file.getMimeType() || '').toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(ALLOWED_MIME_TYPES, mimeType)) {
      return errorOut_('This design file type cannot be previewed.');
    }
    if (Number(file.getSize()) > MAX_UPLOAD_BYTES) {
      return errorOut_('This design file is larger than the supported 5 MB limit.');
    }

    // Drive thumbnails can be JPEGs even when the uploaded file is PNG or
    // WEBP. Always return a MIME type that matches the bytes sent to the browser.
    var blob = file.getBlob();
    var responseMimeType = mimeType;
    if (p.thumb && mimeType.indexOf('image/') === 0) {
      try {
        var thumbnail = file.getThumbnail();
        if (thumbnail) {
          var thumbnailMimeType = String(thumbnail.getContentType() || '').toLowerCase();
          var thumbnailBytes = thumbnail.getBytes();
          var supportedThumbnail = thumbnailMimeType === 'image/jpeg' ||
            thumbnailMimeType === 'image/png' || thumbnailMimeType === 'image/webp';
          if (supportedThumbnail && thumbnailBytes && thumbnailBytes.length > 0 &&
              thumbnailBytes.length <= MAX_UPLOAD_BYTES) {
            blob = thumbnail;
            responseMimeType = thumbnailMimeType;
          }
        }
      } catch (thumbnailError) {
        // Use the original file if Drive cannot produce a supported thumbnail.
      }
    }

    var bytes = blob.getBytes();
    if (!Object.prototype.hasOwnProperty.call(ALLOWED_MIME_TYPES, responseMimeType)) {
      blob = file.getBlob();
      bytes = blob.getBytes();
      responseMimeType = mimeType;
    }
    if (!bytes || !bytes.length || bytes.length > MAX_UPLOAD_BYTES) {
      return errorOut_('The design file could not be read or is too large.');
    }

    return jsonOut_({
      status: 'ok',
      name: file.getName(),
      mimeType: responseMimeType,
      size: bytes.length,
      data: Utilities.base64Encode(bytes)
    });
  } catch (err) {
    Logger.log('Design file retrieval failed for order ' + orderId + ': ' + (err && err.message ? err.message : err));
    return errorOut_('The design file could not be loaded. Check that it still exists in the shop Google Drive folder.');
  }
}

/**
 * Returns a customer's own attached design after matching the Order ID and
 * original contact. The Drive file remains private and is read server-side.
 */
function getCustomerDesign_(p) {
  var orderId = String(p.orderId || '').trim();
  var contact = normalizeContact_(p.contact);
  if (!orderId || orderId.length > 80 || !contact || contact.length > 150 || !validContact_(p.contact)) {
    return errorOut_('Enter the Order ID and the contact used for this order.');
  }
  if (!publicRequestCooldown_('customer_design', orderId + '|' + contact, 3)) {
    return errorOut_('Please wait a few seconds before checking this design again.');
  }

  var sheet = getOrdersSheet_();
  var values = sheet.getDataRange().getValues();
  if (!values || values.length < 2) return errorOut_('No matching order was found.');

  var headers = values[0].map(function (value) { return String(value || '').trim(); });
  var orderIdColumn = headers.indexOf('OrderID');
  if (orderIdColumn < 0) orderIdColumn = headers.indexOf('Order ID');
  var contactColumn = headers.indexOf('Contact');
  var designColumn = headers.indexOf('Design File');
  if (orderIdColumn < 0 || contactColumn < 0 || designColumn < 0) {
    return errorOut_('The order record is missing required fields.');
  }

  for (var i = 1; i < values.length; i++) {
    if (String(values[i][orderIdColumn] || '').trim() !== orderId) continue;
    if (normalizeContact_(values[i][contactColumn]) !== contact) {
      return errorOut_('No matching order was found. Check your Order ID and contact info.');
    }

    if (!String(values[i][designColumn] || '').trim()) {
      return jsonOut_({ status: 'ok', hasFile: false });
    }

    var result = getDesignImage_({ orderId: orderId, thumb: true });
    if (result && result.status === 'ok') result.hasFile = true;
    return result;
  }

  return errorOut_('No matching order was found. Check your Order ID and contact info.');
}

function handleRequest_(p, method) {
  var action = String(p.action || '').trim();
  method = String(method || 'GET').toUpperCase();

  if (action === 'getSiteStatus') return jsonOut_({ status: 'ok', open: siteIsOpen_() });
  if (method !== 'POST') return errorOut_('This action requires POST.');

  // Email-code login is available only to the trusted Cloudflare Worker.
  if (action === 'portalRequestLoginCode') return requestPortalLoginCode_(p);
  if (action === 'portalVerifyLoginCode') return verifyPortalLoginCode_(p);

  // Anonymous visitor counting is public; dashboard analytics remains protected.
  if (action === 'recordWebsiteVisit') return recordWebsiteVisit_(p);

  // These payment actions are server-to-server only; the Worker adds the shared secret.
  if (action === 'createOnlineCheckout') {
    if (!isTrustedPortalWorker_(p)) return errorOut_('Trusted payment service access is required.');
    return createPayMongoCheckout_(p);
  }
  if (action === 'processPayMongoWebhook') {
    if (!isTrustedPortalWorker_(p)) return errorOut_('Trusted payment service access is required.');
    return processPayMongoWebhook_(p);
  }

  // Every management operation must be forwarded by the authenticated Worker.
  // Public customer actions (newOrder, lookupOrder, chat, recovery, uploads and
  // customer messages) remain available through the existing public website.
  var portalAuthorizationError = authorizePortalAction_(action, p);
  if (portalAuthorizationError) return portalAuthorizationError;

  if (action === 'getWebsiteAnalytics') return getWebsiteAnalytics_();
  if (action === 'getDesignImage') return getDesignImage_(p);
  if (action === 'getCustomerDesign') return getCustomerDesign_(p);

  if (action === 'newOrder') {
    if (!siteIsOpen_()) return errorOut_('Orders are currently paused. Please check back later.');
    // Hidden honeypot field: ordinary customers leave it blank; many simple
    // form bots fill every input they can discover.
    if (String(p.website || '').trim()) {
      Logger.log('Rejected public order submission by honeypot.');
      return errorOut_('The order could not be submitted. Please refresh the page and try again.');
    }
    var name = String(p.name || '').trim();
    var contact = String(p.contact || '').trim();
    var itemType = String(p.itemType || '').trim();
    var quantity = Number(p.quantity);
    if (!name || name.length > 100) return errorOut_('Enter a name under 100 characters.');
    if (!validContact_(contact)) return errorOut_('Enter a valid phone number or email.');
    if (!itemType || itemType.length > 100) return errorOut_('Select a valid item type.');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) return errorOut_('Quantity must be between 1 and 1000.');
    var requestedDeadline = String(p.deadline || '').trim();
    if (requestedDeadline && !isIsoDateString_(requestedDeadline)) {
      return errorOut_('Choose a valid needed-by date.');
    }

    var cacheKey = 'new_order_' + hashToken_(normalizeContact_(contact)).slice(0, 40);
    var cache = null;
    try {
      cache = CacheService.getScriptCache();
      if (cache.get(cacheKey)) {
        return errorOut_('Please wait one minute before submitting another order with this contact.');
      }
    } catch (cacheReadErr) {
      // Cache is only a duplicate-submission guard; an outage must not block orders.
      Logger.log('Order cooldown cache read warning: ' + cacheReadErr.message);
      cache = null;
    }
    var lock = LockService.getScriptLock();
    var orderId = '';
    var uploadToken = '';
    try {
      lock.waitLock(5000);
      orderId = makeOrderId_();
      uploadToken = makeUploadToken_();
      var ordersSheet = getOrdersSheet_();
      var storedContact = normalizeContact_(contact);
      // Google Sheets otherwise interprets a phone number as a number and
      // silently drops its leading zero (for example, 09976661142).
      // Format the destination cell as plain text before writing the value.
      var contactCell = ordersSheet.getRange(ordersSheet.getLastRow() + 1, 4);
      contactCell.setNumberFormat('@');
      ordersSheet.appendRow([
        orderId, new Date(), safeText_(name, 100), storedContact,
        safeText_(itemType, 100), quantity, safeText_(p.sizes, 500),
        safeText_(p.details, 1500), requestedDeadline,
        safeText_(p.budget, 100), 'New', '', '', hashToken_(uploadToken)
      ]);
      // The cache is only a duplicate-submission guard. A cache outage must
      // not turn a successful Sheets append into a failed customer response.
      if (cache) {
        try { cache.put(cacheKey, '1', 60); }
        catch (cacheErr) { Logger.log('Order cooldown cache warning: ' + cacheErr.message); }
      }
    } catch (err) {
      Logger.log('Order creation error: ' + err.message);
      return errorOut_('The order could not be saved. Please try again.');
    } finally {
      try { lock.releaseLock(); } catch (ignore) {}
    }
    // Queue email only after the order row has been saved. This writes to the
    // EmailQueue sheet but never calls MailApp from the customer request.
    var emailNotifications = { customer: { queued: false }, owner: { queued: false } };
    try {
      emailNotifications = queueOrderCreatedEmails_({
        name: name, contact: contact, itemType: itemType,
        quantity: quantity, orderId: orderId, deadline: requestedDeadline
      });
    } catch (emailErr) {
      Logger.log('Order email enqueue warning for ' + orderId + ': ' + emailErr.message);
    }
    var smsNotification = { sent: false, reason: 'not_a_phone_contact' };
    if (!isEmailContact_(storedContact)) {
      try {
        smsNotification = sendOrderReceivedSms_(storedContact, orderId);
      } catch (smsErr) {
        Logger.log('Order SMS notification warning for ' + orderId + ': ' + smsErr.message);
        smsNotification = { sent: false, reason: 'request_failed' };
      }
    }
    return jsonOut_({
      status: 'ok', orderId: orderId, uploadToken: uploadToken,
      emailNotifications: emailNotifications,
      smsNotification: smsNotification
    });
  }

  if (action === 'lookupOrder') {
    var lookupId = String(p.orderId || '').trim();
    var lookupContact = normalizeContact_(p.contact);
    if (!lookupId || !lookupContact || lookupId.length > 80 || lookupContact.length > 150) {
      return errorOut_('Enter a valid Order ID and contact.');
    }
    if (!publicRequestCooldown_('lookup', lookupId + '|' + lookupContact, 3)) {
      return errorOut_('Please wait a few seconds before checking this order again.');
    }
    var lookupSheet = getOrdersSheet_();
    var data = lookupSheet.getDataRange().getValues();
    var lookupHeaders = (data[0] || []).map(function (header) { return String(header || '').trim(); });
    var lookupColumns = {
      orderId: lookupHeaders.indexOf('OrderID'),
      timestamp: lookupHeaders.indexOf('Timestamp'),
      contact: lookupHeaders.indexOf('Contact'),
      item: lookupHeaders.indexOf('Item Type'),
      quantity: lookupHeaders.indexOf('Quantity'),
      neededBy: lookupHeaders.indexOf('Needed By'),
      status: lookupHeaders.indexOf('Status'),
      ownerNote: lookupHeaders.indexOf('Owner Note'),
      total: lookupHeaders.indexOf('Agreed Total'),
      paid: lookupHeaders.indexOf('Amount Paid'),
      paymentStatus: lookupHeaders.indexOf('Payment Status'),
      paymentVerified: lookupHeaders.indexOf('Payment Verified'),
      paymentVerifiedAt: lookupHeaders.indexOf('Payment Verified At'),
      confirmedDeadline: lookupHeaders.indexOf('Confirmed Deadline')
    };
    if (lookupColumns.orderId < 0 || lookupColumns.contact < 0 ||
        lookupColumns.total < 0 || lookupColumns.paid < 0 || lookupColumns.paymentStatus < 0) {
      return errorOut_('Order lookup is temporarily unavailable because required order fields are missing.');
    }
    for (var r = 1; r < data.length; r++) {
      var row = data[r];
      if (String(row[lookupColumns.orderId]) === lookupId &&
          normalizeContact_(row[lookupColumns.contact]) === lookupContact) {
        var agreedTotal = Number(row[lookupColumns.total]) || 0;
        var amountPaid = Number(row[lookupColumns.paid]) || 0;
        var balance = Math.max(0, Math.round((agreedTotal - amountPaid) * 100) / 100);
        var derivedPaymentStatus = agreedTotal <= 0 ? 'Quotation pending' :
          balance <= 0 ? 'Paid' : amountPaid > 0 ? 'Partially paid' : 'Unpaid';
        return jsonOut_({
          status: 'ok',
          order: {
            'OrderID': String(row[lookupColumns.orderId] || ''),
            'Timestamp': row[lookupColumns.timestamp] instanceof Date ? row[lookupColumns.timestamp].toISOString() : row[lookupColumns.timestamp],
            'Item Type': row[lookupColumns.item] == null ? '' : row[lookupColumns.item],
            'Quantity': row[lookupColumns.quantity] == null ? '' : row[lookupColumns.quantity],
            'Needed By': row[lookupColumns.neededBy] == null ? '' : row[lookupColumns.neededBy],
            'Confirmed Deadline': lookupColumns.confirmedDeadline >= 0 ? (row[lookupColumns.confirmedDeadline] || '') : '',
            'Status': row[lookupColumns.status] || 'New',
            'Owner Note': row[lookupColumns.ownerNote] || '',
            'Agreed Total': agreedTotal,
            'Amount Paid': amountPaid,
            'Payment Status': derivedPaymentStatus,
            'Payment Verified': String(row[lookupColumns.paymentVerified] || '').toLowerCase() === 'true',
            'Payment Verified At': row[lookupColumns.paymentVerifiedAt] instanceof Date ? row[lookupColumns.paymentVerifiedAt].toISOString() : row[lookupColumns.paymentVerifiedAt] || ''
          }
        });
      }
    }
    return errorOut_('No matching order found. Check your Order ID and contact info.');
  }

  if (action === 'requestOrderRecovery') {
    var recoveryNameRaw = String(p.name || '').trim();
    var originalContactRaw = String(p.originalContact || '').trim();
    var replyContactRaw = String(p.replyContact || '').trim();
    if (!recoveryNameRaw || recoveryNameRaw.length > 100) {
      return errorOut_('Enter the name used when placing the order (maximum 100 characters).');
    }
    if (!replyContactRaw || !validContact_(replyContactRaw)) {
      return errorOut_('Enter a valid phone number or email where the shop can reach you.');
    }
    if (originalContactRaw && !validContact_(originalContactRaw)) {
      return errorOut_('The original phone number or email does not look valid. Leave it blank if you do not remember it.');
    }

    var recoveryName = safeText_(recoveryNameRaw, 100);
    var originalContact = originalContactRaw ? normalizeContact_(originalContactRaw) : '';
    var replyContact = normalizeContact_(replyContactRaw);
    var orderDetailsHint = safeText_(p.orderDetails, 250).replace(/[\r\n]+/g, ' ');
    var approximateDateHint = safeText_(p.approximateDate, 50).replace(/[\r\n]+/g, ' ');
    if (!publicRequestCooldown_('order_recovery_request', replyContact, 60)) {
      return errorOut_('A recovery request was submitted recently. Please wait a minute before trying again.');
    }

    var requestId = 'REC-' +
      Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Manila', 'yyMMdd') +
      '-' + Utilities.getUuid().replace(/-/g, '').substring(0, 8).toUpperCase();

    var recoverySaved = false;
    var recoveryLock = LockService.getScriptLock();
    var recoveryLocked = false;
    try {
      recoveryLock.waitLock(10000);
      recoveryLocked = true;
      var recoverySS = SpreadsheetApp.getActiveSpreadsheet();
      var recoverySheet = recoverySS.getSheetByName('OrderRecoveryRequests');
      var recoveryHeaders = [
        'Request ID', 'Submitted At', 'Customer Name', 'Original Contact',
        'Reply Contact', 'Order Details', 'Approximate Order Date', 'Status'
      ];
      if (!recoverySheet) {
        recoverySheet = recoverySS.insertSheet('OrderRecoveryRequests');
        recoverySheet.appendRow(recoveryHeaders);
        recoverySheet.setFrozenRows(1);
      } else if (recoverySheet.getLastRow() === 0) {
        recoverySheet.appendRow(recoveryHeaders);
        recoverySheet.setFrozenRows(1);
      } else {
        var existingRecoveryHeaders = recoverySheet.getRange(1, 1, 1, recoveryHeaders.length).getDisplayValues()[0];
        for (var rh = 0; rh < recoveryHeaders.length; rh++) {
          if (String(existingRecoveryHeaders[rh] || '').trim() !== recoveryHeaders[rh]) {
            throw new Error('OrderRecoveryRequests sheet has unexpected headers. Review it before accepting requests.');
          }
        }
      }
      var nextRecoveryRow = recoverySheet.getLastRow() + 1;
      recoverySheet.getRange(nextRecoveryRow, 4, 1, 2).setNumberFormat('@');
      recoverySheet.appendRow([
        requestId, new Date(), recoveryName, originalContact,
        replyContact, orderDetailsHint, approximateDateHint, 'Pending'
      ]);
      recoverySaved = true;
    } catch (recoveryErr) {
      Logger.log('Order recovery request save failed: ' + recoveryErr.message);
      return errorOut_('Your request could not be saved. Please contact the shop directly.');
    } finally {
      if (recoveryLocked) {
        try { recoveryLock.releaseLock(); } catch (ignoreRecoveryLock) {}
      }
    }

    // The private sheet is the system of record. Email is a best-effort alert
    // to the owner and must never undo a successfully saved recovery request.
    if (recoverySaved) {
      try {
        var recoveryOwnerEmail = getOwnerNotifyEmail_();
        if (recoveryOwnerEmail) {
          var recoveryBody =
            'A customer submitted an Order ID recovery request.\\n\\n' +
            'Reference: ' + requestId + '\\n' +
            'Name used when ordering: ' + recoveryName + '\\n' +
            'Original contact (if remembered): ' + (originalContact || 'Not provided') + '\\n' +
            'Reply contact: ' + replyContact + '\\n' +
            'Order details: ' + (orderDetailsHint || 'Not provided') + '\\n' +
            'Approximate order date: ' + (approximateDateHint || 'Not provided') + '\\n\\n' +
            'Review the OrderRecoveryRequests sheet and compare the information with the Orders sheet. ' +
            'Do not disclose an Order ID based only on this request. Verify through the original contact on the order or other reliable details first.';
          queueEmailBestEffort_(
            recoveryOwnerEmail,
            'Order ID recovery request: ' + requestId,
            recoveryBody,
            'order-recovery-request:' + requestId
          );
        }
      } catch (recoveryEmailErr) {
        Logger.log('Order recovery notification warning for ' + requestId + ': ' + recoveryEmailErr.message);
      }
    }

    return jsonOut_({
      status: 'ok',
      requestId: requestId,
      message: 'Your recovery request has been submitted for review.'
    });
  }

  if (action === 'getOrders' || action === 'getAdminOrders') {
    // Owner and admin dashboards can read orders, but the admin page must
    // authenticate with the distinct ADMIN_PASSCODE.
    if (action === 'getAdminOrders') {
      if (!isAdmin_(p.passcode)) return errorOut_('Invalid admin passcode.');
    } else if (!isOwnerOrAdmin_(p.passcode)) {
      return errorOut_('Invalid passcode.');
    }
    var orderSheet = getOrdersSheet_();
    var all = orderSheet.getDataRange().getValues();
    var headers = all[0] || ORDER_HEADERS;
    var orders = [];
    for (var k = 1; k < all.length; k++) {
      var ord = rowToOrder_(headers, all[k]);
      // Attach thumbnail URL so the owner board can show a preview image
      ord['Design Thumb'] = driveThumbUrl_(ord['Design File'] || '');
      orders.push(ord);
    }
    orders.reverse();
    return jsonOut_({ status: 'ok', orders: orders });
  }


  if (action === 'recordPayment') {
    if (!isOwnerOrAdmin_(p.passcode)) return errorOut_('Invalid passcode.');
    var targetId = String(p.orderId || '').trim();
    var total = Number(p.total);
    var amount = Number(p.amount);
    var method = String(p.method || '').trim();
    var gatewayPaymentId = String(p.gatewayPaymentId || '').trim();
    var gatewaySessionId = String(p.gatewaySessionId || '').trim();
    var gatewaySource = String(p.gatewaySource || '').trim();
    var reference = safeText_(p.reference, 120);
    if (!targetId || targetId.length > 80) return errorOut_('Invalid order ID.');
    if (!isFinite(total) || total < 0 || total > 10000000) return errorOut_('Enter a valid agreed total amount.');
    if (!isFinite(amount) || amount < 0 || amount > 10000000) return errorOut_('Enter a valid payment amount.');
    if (gatewayPaymentId) {
      if (!constantTimeEquals_(p.paymentWebhookToken, getSecret_('PAYMENT_WEBHOOK_TOKEN'))) {
        return errorOut_('Online payment records can only be created by the verified payment webhook.');
      }
      if (!/^[A-Za-z0-9_-]{5,160}$/.test(gatewayPaymentId) ||
          !/^[A-Za-z0-9_-]{1,160}$/.test(gatewaySessionId) ||
          gatewaySource !== 'paymongo' || amount <= 0) {
        return errorOut_('Invalid verified payment details.');
      }
      method = 'Online (PayMongo)';
      reference = safeText_('PayMongo:' + gatewayPaymentId + ':' + gatewaySource + ':' + gatewaySessionId, 120);
    } else {
      if (total <= 0) return errorOut_('Enter a valid agreed total amount.');
      if (amount > 0 && ['GCash', 'Cash'].indexOf(method) === -1) return errorOut_('Choose GCash or Cash for a received payment.');
      if (amount === 0 && !method) method = '';
    }

    var paymentLock = LockService.getScriptLock();
    var paymentLocked = false;
    var recordedPayment = null;
    try {
      paymentLock.waitLock(10000);
      paymentLocked = true;
      var orderSheet = getOrdersSheet_();
      var orderData = orderSheet.getDataRange().getValues();
      var orderRow = -1;
      var sheetHeaders = (orderData[0] || []).map(function (header) { return String(header || '').trim(); });
      var orderIdCol = sheetHeaders.indexOf('OrderID');
      var nameCol = sheetHeaders.indexOf('Name');
      var contactCol = sheetHeaders.indexOf('Contact');
      var totalCol = sheetHeaders.indexOf('Agreed Total') + 1;
      var methodCol = sheetHeaders.indexOf('Payment Method') + 1;
      var paidCol = sheetHeaders.indexOf('Amount Paid') + 1;
      var statusCol = sheetHeaders.indexOf('Payment Status') + 1;
      var deadlineCol = sheetHeaders.indexOf('Confirmed Deadline');
      if (orderIdCol < 0 || totalCol < 1 || methodCol < 1 || paidCol < 1 || statusCol < 1) {
        return errorOut_('Payment columns are missing from the Orders sheet. Refresh the sheet headers before recording a payment.');
      }
      for (var pi = 1; pi < orderData.length; pi++) {
        if (String(orderData[pi][orderIdCol]) === targetId) { orderRow = pi + 1; break; }
      }
      if (orderRow < 0) return errorOut_('Order not found.');

      var previousTotal = Number(orderData[orderRow - 1][totalCol - 1]) || 0;
      var paidBefore = Number(orderData[orderRow - 1][paidCol - 1]) || 0;
      var currentTotalCents = Math.round((total || previousTotal) * 100);
      var paidBeforeCents = Math.round(paidBefore * 100);
      var amountCents = Math.round(amount * 100);

      var paymentSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PAYMENT_SHEET);
      if (!paymentSheet) {
        paymentSheet = SpreadsheetApp.getActiveSpreadsheet().insertSheet(PAYMENT_SHEET);
        paymentSheet.appendRow(PAYMENT_HEADERS);
        paymentSheet.setFrozenRows(1);
      }
      if (gatewayPaymentId && paymentSheet.getLastRow() > 1) {
        var paymentHistoryData = paymentSheet.getDataRange().getValues();
        var paymentHistoryHeaders = (paymentHistoryData[0] || []).map(function (header) { return String(header || '').trim(); });
        var paymentReferenceCol = paymentHistoryHeaders.indexOf('Reference');
        if (paymentReferenceCol < 0) return errorOut_('The payment history is missing its Reference column.');
        var gatewayReferencePrefix = 'PayMongo:' + gatewayPaymentId + ':';
        for (var duplicateIndex = 1; duplicateIndex < paymentHistoryData.length; duplicateIndex++) {
          if (String(paymentHistoryData[duplicateIndex][paymentReferenceCol] || '').indexOf(gatewayReferencePrefix) === 0) {
            return jsonOut_({
              status: 'ok',
              duplicate: true,
              total: currentTotalCents / 100,
              paid: paidBeforeCents / 100,
              balance: Math.max(0, currentTotalCents - paidBeforeCents) / 100,
              paymentStatus: paidBeforeCents >= currentTotalCents ? 'Paid' : paidBeforeCents > 0 ? 'Partially paid' : 'Unpaid'
            });
          }
        }
      }

      if (currentTotalCents <= 0) return errorOut_('The shop must confirm the order quotation before payment can be recorded.');
      if (currentTotalCents < paidBeforeCents) {
        return errorOut_('The agreed total cannot be lower than the amount already paid (' +
          (paidBeforeCents / 100).toFixed(2) + ').');
      }
      if (paidBeforeCents + amountCents > currentTotalCents) {
        var remainingCents = Math.max(0, currentTotalCents - paidBeforeCents);
        return errorOut_('Payment exceeds the remaining balance. Remaining balance: PHP ' +
          (remainingCents / 100).toFixed(2) + '. Already recorded as paid: PHP ' +
          (paidBeforeCents / 100).toFixed(2) + '.');
      }

      var currentTotal = currentTotalCents / 100;
      var paymentHistoryRow = 0;
      if (amount > 0) {
        paymentSheet.appendRow([new Date(), targetId, amountCents / 100, method, reference, gatewayPaymentId ? 'PayMongo webhook' : (isAdmin_(p.passcode) ? 'Admin' : 'Owner')]);
        paymentHistoryRow = paymentSheet.getLastRow();
      }

      var paidAfterCents = paidBeforeCents + amountCents;
      var paidAfter = paidAfterCents / 100;
      var balance = Math.max(0, (currentTotalCents - paidAfterCents) / 100);
      var paymentStatus = balance <= 0 ? 'Paid' : paidAfter > 0 ? 'Partially paid' : 'Unpaid';
      orderSheet.getRange(orderRow, totalCol).setValue(currentTotal);
      if (amount > 0) orderSheet.getRange(orderRow, methodCol).setValue(method);
      orderSheet.getRange(orderRow, paidCol).setValue(paidAfter);
      orderSheet.getRange(orderRow, statusCol).setValue(paymentStatus);
      SpreadsheetApp.flush();

      recordedPayment = {
        orderId: targetId,
        name: nameCol >= 0 ? String(orderData[orderRow - 1][nameCol] || 'Customer') : 'Customer',
        contact: contactCol >= 0 ? String(orderData[orderRow - 1][contactCol] || '') : '',
        total: currentTotal,
        amount: amountCents / 100,
        paid: paidAfter,
        balance: balance,
        paymentStatus: paymentStatus,
        transactionRow: paymentHistoryRow,
        confirmedDeadline: deadlineCol >= 0 ? String(orderData[orderRow - 1][deadlineCol] || '') : ''
      };
    } catch (paymentErr) {
      Logger.log('Payment record error for ' + targetId + ': ' + paymentErr.message);
      return errorOut_('Payment could not be recorded. Check the payment history before trying again.');
    } finally {
      if (paymentLocked) { try { paymentLock.releaseLock(); } catch (ignorePaymentLock) {} }
    }

    if (!recordedPayment) return errorOut_('Payment could not be recorded.');
    var paymentEmailNotification = { queued: false, reason: amount > 0 ? 'not_queued' : 'quote_only' };
    if (amount > 0) {
      try {
        paymentEmailNotification = queuePaymentRecordedEmail_(recordedPayment);
      } catch (paymentEmailErr) {
        Logger.log('Payment email enqueue warning for ' + targetId + ': ' + paymentEmailErr.message);
        paymentEmailNotification = { queued: false, reason: 'queue_error' };
      }
    }
    return jsonOut_({
      status: 'ok',
      total: recordedPayment.total,
      paid: recordedPayment.paid,
      balance: recordedPayment.balance,
      paymentStatus: recordedPayment.paymentStatus,
      emailNotification: paymentEmailNotification
    });
  }

  if (action === 'reconcilePaymentSummary') {
    if (!isOwnerOrAdmin_(p.passcode)) return errorOut_('Invalid passcode.');
    var reconcileId = String(p.orderId || '').trim();
    if (!reconcileId || reconcileId.length > 80) return errorOut_('Invalid order ID.');
    var reconcileLock = LockService.getScriptLock();
    var reconcileLocked = false;
    try {
      reconcileLock.waitLock(10000);
      reconcileLocked = true;
      var reconcileSheet = getOrdersSheet_();
      var reconcileData = reconcileSheet.getDataRange().getValues();
      var reconcileHeaders = (reconcileData[0] || []).map(function (h) { return String(h || '').trim(); });
      var idCol = reconcileHeaders.indexOf('OrderID');
      var totalCol = reconcileHeaders.indexOf('Agreed Total') + 1;
      var methodCol = reconcileHeaders.indexOf('Payment Method') + 1;
      var paidCol = reconcileHeaders.indexOf('Amount Paid') + 1;
      var statusCol = reconcileHeaders.indexOf('Payment Status') + 1;
      if (idCol < 0 || totalCol < 1 || methodCol < 1 || paidCol < 1 || statusCol < 1) return errorOut_('Required payment columns are missing.');
      var targetRow = -1;
      for (var ri = 1; ri < reconcileData.length; ri++) {
        if (String(reconcileData[ri][idCol]) === reconcileId) { targetRow = ri + 1; break; }
      }
      if (targetRow < 0) return errorOut_('Order not found.');
      var historySheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PAYMENT_SHEET);
      if (!historySheet || historySheet.getLastRow() < 2) return errorOut_('No payment transactions are recorded for this order.');
      var historyRows = historySheet.getDataRange().getValues();
      var sumCents = 0;
      var methods = {};
      var count = 0;
      for (var hi = 1; hi < historyRows.length; hi++) {
        if (String(historyRows[hi][1]) !== reconcileId) continue;
        var cents = Math.round((Number(historyRows[hi][2]) || 0) * 100);
        if (cents < 0) return errorOut_('A transaction has an invalid negative amount.');
        sumCents += cents;
        var transactionMethod = String(historyRows[hi][3] || '').trim();
        if (transactionMethod) methods[transactionMethod] = true;
        count++;
      }
      if (!count) return errorOut_('No payment transactions are recorded for this order.');
      var totalCents = Math.round((Number(reconcileData[targetRow - 1][totalCol - 1]) || 0) * 100);
      if (totalCents <= 0) return errorOut_('Save the agreed total before reconciling payments.');
      if (sumCents > totalCents) return errorOut_('Recorded transactions exceed the agreed total. Review this order manually; no changes were made.');
      var paid = sumCents / 100;
      var balance = (totalCents - sumCents) / 100;
      var paymentStatus = balance === 0 ? 'Paid' : paid > 0 ? 'Partially paid' : 'Unpaid';
      var methodNames = Object.keys(methods);
      var method = methodNames.length === 1 ? methodNames[0] : methodNames.length > 1 ? 'Mixed' : '';
      reconcileSheet.getRange(targetRow, paidCol).setValue(paid);
      reconcileSheet.getRange(targetRow, statusCol).setValue(paymentStatus);
      if (method) reconcileSheet.getRange(targetRow, methodCol).setValue(method);
      SpreadsheetApp.flush();
      return jsonOut_({status:'ok', total:totalCents / 100, paid:paid, balance:balance, paymentStatus:paymentStatus, method:method, transactionCount:count});
    } catch (reconcileErr) {
      Logger.log('Payment reconciliation error for ' + reconcileId + ': ' + reconcileErr.message);
      return errorOut_('Could not reconcile this order. No further action should be taken until the order is checked.');
    } finally {
      if (reconcileLocked) { try { reconcileLock.releaseLock(); } catch (ignoreReconcileLock) {} }
    }
  }

  if (action === 'markPaymentVerified') {
    if (!isOwnerOrAdmin_(p.passcode)) return errorOut_('Invalid passcode.');
    var verifyOrderId = String(p.orderId || '').trim();
    if (!verifyOrderId || verifyOrderId.length > 80) return errorOut_('Invalid order ID.');

    var verifyLock = LockService.getScriptLock();
    var verifyLocked = false;
    var verifyOrder = null;
    var verifyExisting = false;
    try {
      verifyLock.waitLock(10000);
      verifyLocked = true;
      var verifySheet = getOrdersSheet_();
      var verifyData = verifySheet.getDataRange().getValues();
      var verifyHeaders = (verifyData[0] || []).map(function (h) { return String(h || '').trim(); });
      var verifyCols = {
        orderId: verifyHeaders.indexOf('OrderID'),
        name: verifyHeaders.indexOf('Name'),
        contact: verifyHeaders.indexOf('Contact'),
        total: verifyHeaders.indexOf('Agreed Total'),
        paid: verifyHeaders.indexOf('Amount Paid'),
        verified: verifyHeaders.indexOf('Payment Verified') + 1,
        verifiedAt: verifyHeaders.indexOf('Payment Verified At') + 1,
        verifiedBy: verifyHeaders.indexOf('Payment Verified By') + 1,
        noticeStatus: verifyHeaders.indexOf('Payment Notice Status') + 1,
        noticeChannel: verifyHeaders.indexOf('Payment Notice Channel') + 1
      };
      if (verifyCols.orderId < 0 || verifyCols.name < 0 || verifyCols.contact < 0 ||
          verifyCols.total < 0 || verifyCols.paid < 0 || verifyCols.verified < 1 ||
          verifyCols.verifiedAt < 1 || verifyCols.verifiedBy < 1 ||
          verifyCols.noticeStatus < 1 || verifyCols.noticeChannel < 1) {
        return errorOut_('Payment verification fields are unavailable. Refresh the order and try again.');
      }

      var verifyRowNumber = -1;
      for (var v = 1; v < verifyData.length; v++) {
        if (String(verifyData[v][verifyCols.orderId]) === verifyOrderId) {
          verifyRowNumber = v + 1;
          break;
        }
      }
      if (verifyRowNumber < 0) return errorOut_('Order not found.');

      var verifyRow = verifyData[verifyRowNumber - 1];
      var alreadyVerified = String(verifyRow[verifyCols.verified - 1]).toLowerCase() === 'true';
      if (alreadyVerified) {
        return jsonOut_({
          status: 'ok',
          alreadyVerified: true,
          verifiedAt: verifyRow[verifyCols.verifiedAt - 1] instanceof Date
            ? verifyRow[verifyCols.verifiedAt - 1].toISOString()
            : verifyRow[verifyCols.verifiedAt - 1] || '',
          notificationStatus: String(verifyRow[verifyCols.noticeStatus - 1] || 'Not recorded'),
          notificationChannel: String(verifyRow[verifyCols.noticeChannel - 1] || '')
        });
      }

      var totalCents = Math.round((Number(verifyRow[verifyCols.total]) || 0) * 100);
      var paidCents = Math.round((Number(verifyRow[verifyCols.paid]) || 0) * 100);
      if (totalCents <= 0) return errorOut_('Save the agreed order total before verifying a payment.');
      if (paidCents <= 0) return errorOut_('No payment has been recorded for this order yet.');
      if (paidCents > totalCents) return errorOut_('The recorded payment exceeds the agreed total. Review the order before verifying.');

      // Require the transaction ledger to agree with the order summary. The
      // owner should reconcile mismatches in the dashboard before verification.
      var verifyHistorySheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PAYMENT_SHEET);
      if (!verifyHistorySheet || verifyHistorySheet.getLastRow() < 2) {
        return errorOut_('No payment transactions were found. Record the payment in the owner dashboard before verifying.');
      }
      var verifyHistoryRows = verifyHistorySheet.getDataRange().getValues();
      var verifyHistoryCents = 0;
      var verifyHistoryCount = 0;
      for (var vh = 1; vh < verifyHistoryRows.length; vh++) {
        if (String(verifyHistoryRows[vh][1]) !== verifyOrderId) continue;
        verifyHistoryCents += Math.round((Number(verifyHistoryRows[vh][2]) || 0) * 100);
        verifyHistoryCount++;
      }
      if (!verifyHistoryCount || verifyHistoryCents !== paidCents) {
        return errorOut_('Payment records do not match the order summary. Select Verify payment records and reconcile the discrepancy first.');
      }

      var verifiedAt = new Date();
      var verifiedBy = isAdmin_(p.passcode) ? 'Admin' : 'Owner';
      verifySheet.getRange(verifyRowNumber, verifyCols.verified).setValue(true);
      verifySheet.getRange(verifyRowNumber, verifyCols.verifiedAt).setValue(verifiedAt);
      verifySheet.getRange(verifyRowNumber, verifyCols.verifiedBy).setValue(verifiedBy);
      verifySheet.getRange(verifyRowNumber, verifyCols.noticeStatus).setValue('Processing');
      verifySheet.getRange(verifyRowNumber, verifyCols.noticeChannel).setValue('');
      SpreadsheetApp.flush();

      verifyOrder = {
        orderId: verifyOrderId,
        name: String(verifyRow[verifyCols.name] || 'Customer'),
        contact: normalizeContact_(verifyRow[verifyCols.contact]),
        total: totalCents / 100,
        paid: paidCents / 100,
        balance: (totalCents - paidCents) / 100,
        paymentStatus: paidCents >= totalCents ? 'Paid in full' : 'Partially paid'
      };
    } catch (verifyErr) {
      Logger.log('Payment verification failed for ' + verifyOrderId + ': ' + verifyErr.message);
      return errorOut_('Payment verification could not be saved. Refresh the order and check its status before trying again.');
    } finally {
      if (verifyLocked) { try { verifyLock.releaseLock(); } catch (ignoreVerifyLock) {} }
    }

    // The verified flag is saved before contacting a provider. A repeated click
    // cannot send another notice. Email uses the durable queue; phone contacts
    // receive one TextBee attempt. Neither channel sends both messages.
    var noticeResult = {channel:'None', status:'Not sent', reason:'No usable customer contact.'};
    try {
      noticeResult = sendPaymentVerifiedNotification_(verifyOrder);
    } catch (noticeErr) {
      Logger.log('Payment verification notice failed for ' + verifyOrderId + ': ' + noticeErr.message);
      noticeResult = {channel:'None', status:'Failed', reason:'Notification service error.'};
    }

    var savedNoticeStatus = String(noticeResult.status || 'Not sent');
    var savedNoticeChannel = String(noticeResult.channel || 'None');
    var noticeLock = LockService.getScriptLock();
    var noticeLocked = false;
    try {
      noticeLock.waitLock(10000);
      noticeLocked = true;
      var noticeSheet = getOrdersSheet_();
      var noticeData = noticeSheet.getDataRange().getValues();
      var noticeHeaders = (noticeData[0] || []).map(function (h) { return String(h || '').trim(); });
      var noticeIdCol = noticeHeaders.indexOf('OrderID');
      var noticeStatusCol = noticeHeaders.indexOf('Payment Notice Status') + 1;
      var noticeChannelCol = noticeHeaders.indexOf('Payment Notice Channel') + 1;
      for (var ns = 1; ns < noticeData.length; ns++) {
        if (String(noticeData[ns][noticeIdCol]) !== verifyOrderId) continue;
        noticeSheet.getRange(ns + 1, noticeStatusCol).setValue(savedNoticeStatus);
        noticeSheet.getRange(ns + 1, noticeChannelCol).setValue(savedNoticeChannel);
        break;
      }
      SpreadsheetApp.flush();
    } catch (noticeSaveErr) {
      Logger.log('Could not save payment notification state for ' + verifyOrderId + ': ' + noticeSaveErr.message);
    } finally {
      if (noticeLocked) { try { noticeLock.releaseLock(); } catch (ignoreNoticeLock) {} }
    }

    return jsonOut_({
      status:'ok',
      alreadyVerified:false,
      verifiedAt: new Date().toISOString(),
      notificationStatus:savedNoticeStatus,
      notificationChannel:savedNoticeChannel,
      notificationMessage:String(noticeResult.message || '')
    });
  }

  if (action === 'getPaymentHistory') {
    if (!isOwnerOrAdmin_(p.passcode)) return errorOut_('Invalid passcode.');
    var historyId = String(p.orderId || '').trim();
    var historySheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PAYMENT_SHEET);
    var history = [];
    if (historySheet && historySheet.getLastRow() > 1) {
      var historyRows = historySheet.getDataRange().getValues();
      for (var hi = 1; hi < historyRows.length; hi++) {
        if (String(historyRows[hi][1]) === historyId) {
          history.push({timestamp: historyRows[hi][0] instanceof Date ? historyRows[hi][0].toISOString() : String(historyRows[hi][0]), amount:Number(historyRows[hi][2]) || 0, method:String(historyRows[hi][3] || ''), reference:String(historyRows[hi][4] || '')});
        }
      }
    }
    return jsonOut_({status:'ok', payments:history});
  }

  if (action === 'setOrderDeadline') {
    if (!isOwnerOrAdmin_(p.passcode)) return errorOut_('Invalid passcode.');
    var deadlineOrderId = String(p.orderId || '').trim();
    var confirmedDeadline = String(p.deadline || '').trim();
    if (!deadlineOrderId || deadlineOrderId.length > 80) return errorOut_('Invalid order ID.');
    if (!isIsoDateString_(confirmedDeadline)) return errorOut_('Choose a valid deadline in YYYY-MM-DD format.');

    var deadlineLock = LockService.getScriptLock();
    var deadlineLocked = false;
    var deadlineRecord = null;
    try {
      deadlineLock.waitLock(10000);
      deadlineLocked = true;
      var deadlineSheet = getOrdersSheet_();
      var deadlineData = deadlineSheet.getDataRange().getValues();
      var deadlineHeaders = (deadlineData[0] || []).map(function (h) { return String(h || '').trim(); });
      var deadlineIdCol = deadlineHeaders.indexOf('OrderID');
      var confirmedDeadlineCol = deadlineHeaders.indexOf('Confirmed Deadline');
      var deadlineNameCol = deadlineHeaders.indexOf('Name');
      var deadlineContactCol = deadlineHeaders.indexOf('Contact');
      var deadlineStatusCol = deadlineHeaders.indexOf('Status');
      if (deadlineIdCol < 0 || confirmedDeadlineCol < 0) {
        return errorOut_('Confirmed deadline fields are unavailable. Refresh the Orders sheet headers.');
      }

      var deadlineRowNumber = -1;
      for (var di = 1; di < deadlineData.length; di++) {
        if (String(deadlineData[di][deadlineIdCol]) === deadlineOrderId) {
          deadlineRowNumber = di + 1;
          break;
        }
      }
      if (deadlineRowNumber < 0) return errorOut_('Order not found.');

      var deadlineRow = deadlineData[deadlineRowNumber - 1];
      var previousConfirmedDeadline = String(deadlineRow[confirmedDeadlineCol] || '').trim();
      if (previousConfirmedDeadline === confirmedDeadline) {
        return jsonOut_({
          status: 'ok',
          alreadySet: true,
          deadline: confirmedDeadline,
          emailNotification: { queued: false, reason: 'unchanged' }
        });
      }

      deadlineSheet.getRange(deadlineRowNumber, confirmedDeadlineCol + 1).setValue(confirmedDeadline);
      SpreadsheetApp.flush();

      var deadlineActivityRow = 0;
      try {
        var deadlineStatus = deadlineStatusCol >= 0 ? String(deadlineRow[deadlineStatusCol] || 'New') : 'New';
        var deadlineActor = isAdmin_(p.passcode) ? 'Admin' : 'Owner';
        var deadlineChange = previousConfirmedDeadline
          ? 'Confirmed deadline changed from ' + previousConfirmedDeadline + ' to ' + confirmedDeadline
          : 'Confirmed deadline set to ' + confirmedDeadline;
        deadlineActivityRow = recordOrderActivity_(
          deadlineOrderId, deadlineActor, deadlineStatus, deadlineStatus, deadlineChange
        );
      } catch (deadlineActivityErr) {
        Logger.log('Deadline activity log warning for ' + deadlineOrderId + ': ' + deadlineActivityErr.message);
      }

      deadlineRecord = {
        orderId: deadlineOrderId,
        name: deadlineNameCol >= 0 ? String(deadlineRow[deadlineNameCol] || 'Customer') : 'Customer',
        contact: deadlineContactCol >= 0 ? String(deadlineRow[deadlineContactCol] || '') : '',
        deadline: confirmedDeadline,
        previousDeadline: previousConfirmedDeadline,
        eventKey: String(deadlineActivityRow || confirmedDeadline)
      };
    } catch (deadlineErr) {
      Logger.log('Deadline update error for ' + deadlineOrderId + ': ' + deadlineErr.message);
      return errorOut_('The confirmed deadline could not be saved. Refresh the order before retrying.');
    } finally {
      if (deadlineLocked) { try { deadlineLock.releaseLock(); } catch (ignoreDeadlineLock) {} }
    }

    if (!deadlineRecord) return errorOut_('The confirmed deadline could not be saved.');
    var deadlineEmailNotification = { queued: false, reason: 'not_queued' };
    try {
      deadlineEmailNotification = queueDeadlineConfirmedEmail_(deadlineRecord);
    } catch (deadlineEmailErr) {
      Logger.log('Deadline email enqueue warning for ' + deadlineOrderId + ': ' + deadlineEmailErr.message);
      deadlineEmailNotification = { queued: false, reason: 'queue_error' };
    }
    return jsonOut_({
      status: 'ok',
      deadline: deadlineRecord.deadline,
      emailNotification: deadlineEmailNotification
    });
  }

  if (action === 'updateOrder') {
    if (!isOwnerOrAdmin_(p.passcode)) return errorOut_('Invalid passcode.');
    var targetId = String(p.orderId || '').trim();
    if (!targetId || targetId.length > 80) return errorOut_('Invalid order ID.');
    var hasStatus = p.status !== undefined && p.status !== null;
    var hasNote = p.note !== undefined && p.note !== null;
    var nextStatus = hasStatus ? String(p.status) : '';
    if (hasStatus && ALLOWED_STATUSES.indexOf(nextStatus) === -1) return errorOut_('Invalid order status.');
    var note = hasNote ? safeText_(p.note, 1500) : '';

    var sh = getOrdersSheet_();
    var d = sh.getDataRange().getValues();
    for (var m = 1; m < d.length; m++) {
      if (String(d[m][0]) !== targetId) continue;
      var previousStatus = String(d[m][10] || 'New');
      var finalStatus = hasStatus ? nextStatus : previousStatus;
      if (hasStatus) sh.getRange(m + 1, 11).setValue(nextStatus);
      if (hasNote) sh.getRange(m + 1, 12).setValue(note);
      SpreadsheetApp.flush();
      var statusActivityRow = 0;
      try {
        var actor = isAdmin_(p.passcode) ? 'Admin' : 'Owner';
        var changeLabel = [];
        if (hasStatus && finalStatus !== previousStatus) changeLabel.push('Status changed');
        if (hasNote && note !== String(d[m][11] || '')) changeLabel.push('Customer note changed');
        if (changeLabel.length) {
          statusActivityRow = recordOrderActivity_(targetId, actor, previousStatus, finalStatus, changeLabel.join('; '));
        }
      } catch (activityErr) {
        Logger.log('Order activity log warning for ' + targetId + ': ' + activityErr.message);
      }
      // Queue an email only when the status actually changes. The queue worker
      // sends it separately so MailApp latency cannot affect this response.
      var emailNotification = { queued: false, reason: 'status_unchanged' };
      var smsNotification = { sent: false, reason: 'status_unchanged' };
      if (hasStatus && finalStatus !== previousStatus) {
        try {
          emailNotification = queueOrderStatusEmail_(
            d[m][3], d[m][2], targetId, finalStatus, hasNote ? note : d[m][11],
            String(statusActivityRow || '')
          );
        } catch (emailErr) {
          Logger.log('Status email enqueue warning for ' + targetId + ': ' + emailErr.message);
          emailNotification = { queued: false, reason: 'queue_error' };
        }
        if (!isEmailContact_(d[m][3])) {
          try {
            smsNotification = sendOrderStatusSms_(d[m][3], targetId, finalStatus);
          } catch (smsErr) {
            Logger.log('Status SMS notification warning for ' + targetId + ': ' + smsErr.message);
            smsNotification = { sent: false, reason: 'request_failed' };
          }
        }
      }
      return jsonOut_({
        status: 'ok',
        emailNotification: emailNotification,
        smsNotification: smsNotification
      });
    }
    return errorOut_('Order not found.');
  }

  if (action === 'uploadFile') return processUpload_(p);

  if (action === 'setSiteStatus') {
    // Only the administrator may change public order availability.
    if (!isAdmin_(p.passcode)) return errorOut_('Invalid admin passcode.');
    if (p.open !== true && p.open !== false && p.open !== 'true' && p.open !== 'false') {
      return errorOut_('Invalid site status.');
    }
    setSiteOpen_(p.open === true || p.open === 'true');
    return jsonOut_({ status: 'ok' });
  }

  // Messaging, website chat, and the team roster live in Messaging.gs.
  var extra = handleExtraAction_(action, p);
  if (extra) return extra;

  return errorOut_('Unknown action.');
}

function mergedParams_(e) {
  var params = {};
  var query = (e && e.parameter) || {};
  Object.keys(query).forEach(function (key) { params[key] = query[key]; });

  // Legacy plain-JSON POST body (kept for backward compatibility).
  if (e && e.postData && e.postData.contents) {
    try {
      var body = JSON.parse(e.postData.contents);
      if (body && typeof body === 'object' && !Array.isArray(body)) {
        Object.keys(body).forEach(function (key) { params[key] = body[key]; });
      }
    } catch (ignore) {}
  }

  // Current frontend transport: a hidden form posts responseMode, requestId,
  // and a JSON-encoded payload holding the real action + its parameters.
  if (params.payload) {
    try {
      var decoded = JSON.parse(params.payload);
      if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
        Object.keys(decoded).forEach(function (key) { params[key] = decoded[key]; });
      }
    } catch (ignore) {}
  }

  return params;
}

/**
 * Returns the POST result to the website's top-level page.
 * The request ID is unpredictable and checked by js/common.js before accepting
 * the response. Escaping "</" prevents data from closing the inline script.
 */
function iframeResponse_(requestId, result) {
  var resultJson = JSON.stringify(result).replace(/<\//g, '<\\/');
  var idJson = JSON.stringify(String(requestId || '')).replace(/<\//g, '<\\/');
  var html =
    '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><script>' +
    '(function(){' +
      'var message={type:"jt-api-result",requestId:' + idJson + ',result:' + resultJson + '};' +
      // Send to both levels: Apps Script may wrap HtmlService in an extra frame.
      'try{window.parent.postMessage(message,"*");}catch(parentError){}' +
      'try{if(window.top!==window.parent){window.top.postMessage(message,"*");}}catch(topError){}' +
    '})();' +
    '</script></body></html>';
  return HtmlOutput_(html);
}

function HtmlOutput_(html) {
  return HtmlService.createHtmlOutput(html)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doGet(e) {
  var params = {};
  var result;

  try {
    params = mergedParams_(e);

    // Only the public site-status action is supported over GET.
    // Return a TextOutput for all other GET requests too. Returning the plain
    // object from errorOut_() causes Apps Script's unsupported return-type error.
    if (String(params.action || '') !== 'getSiteStatus') {
      result = errorOut_('Only public site status is available over GET.');
    } else {
      result = handleRequest_(params, 'GET');
    }
  } catch (err) {
    Logger.log('Unhandled doGet error: ' + (err && err.stack ? err.stack : err));
    result = {
      status: 'error',
      message: 'The server encountered an error while processing this request.'
    };
  }

  var callback = String(params.callback || '');
  if (callback) {
    if (!/^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/.test(callback)) {
      return ContentService.createTextOutput('')
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
    return ContentService.createTextOutput(callback + '(' + JSON.stringify(result) + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }

  return ContentService.createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}
function doPost(e) {
  var params = {};
  var result;

  try {
    params = mergedParams_(e);
    result = handleRequest_(params, 'POST');
  } catch (err) {
    Logger.log('Unhandled doPost error: ' + (err && err.stack ? err.stack : err));
    result = {
      status: 'error',
      message: 'The server encountered an error while processing this request. Check the conversation or order before submitting again.'
    };
  }

  if (params.responseMode === 'iframe' && params.requestId) {
    return iframeResponse_(params.requestId, result);
  }
  // Back-compat: a direct POST with no responseMode gets plain JSON.
  return ContentService.createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}