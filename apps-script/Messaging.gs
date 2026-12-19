/**
 * Jueh Tailoring — messaging + design preview add-on.
 * Add this as a NEW script file (Files "+" > Script) named Messaging.
 * It reuses helpers from Code.gs and is reached through one line added to
 * handleRequest_ (see the install steps).
 */

var MESSAGES_SHEET = 'Messages';
var MESSAGE_HEADERS = ['MessageID', 'OrderID', 'Timestamp', 'Sender', 'Text', 'ReadByOwner', 'ReadByCustomer'];
var MAX_MESSAGE_CHARS = 1000;
var MAX_MESSAGES_PER_ORDER = 300;
var ROSTER_SHEET = 'Roster';
var ROSTER_HEADERS = ['OrderID', 'Player #', 'Name', 'Number', 'Size'];
var CHATS_SHEET = 'Chats';
var CHAT_HEADERS = ['ChatID', 'Created', 'Name', 'Contact', 'TokenHash', 'LastActivity'];
var CHAT_PREFIX = 'CHAT-';
var MAX_CHATS_PER_10_MIN = 40;
var MAX_ROSTER_PLAYERS = 100;
var ROSTER_SIZES = ['4', '6', '8', '10', '12', '14', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'];

function getMessagesSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(MESSAGES_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(MESSAGES_SHEET);
    sheet.appendRow(MESSAGE_HEADERS);
    try { jtTrySetTextFormat_(sheet, 'E', 'Messages'); } catch (ignore) {}
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function cleanMessage_(value) {
  return String(value == null ? '' : value)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim().slice(0, MAX_MESSAGE_CHARS);
}

/** Returns the order's row only if the contact matches (same check as order lookup). */
function findCustomerOrder_(orderId, contact) {
  var id = String(orderId || '').trim();
  var c = normalizeContact_(contact);
  if (!id || !c || id.length > 80 || c.length > 150) return null;
  var data = getOrdersSheet_().getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === id && normalizeContact_(data[i][3]) === c) return data[i];
  }
  return null;
}

function findOrderById_(orderId) {
  var id = String(orderId || '').trim();
  if (!id || id.length > 80) return null;
  var data = getOrdersSheet_().getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === id) return data[i];
  }
  return null;
}

/** Returns the thread for one order and marks the other side's messages as read. */
function readThread_(orderId, viewer) {
  var sheet = getMessagesSheet_();
  var last = sheet.getLastRow();
  var out = [];
  if (last < 2) return out;
  var rows = sheet.getRange(2, 1, last - 1, 7).getValues();
  var readCol = viewer === 'owner' ? 6 : 7;
  var other = viewer === 'owner' ? 'customer' : 'owner';
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][1]) !== orderId) continue;
    var ts = rows[i][2];
    out.push({
      sender: String(rows[i][3]),
      text: String(rows[i][4]),
      timestamp: ts instanceof Date ? ts.toISOString() : String(ts)
    });
    if (String(rows[i][3]) === other && String(rows[i][readCol - 1]).toUpperCase() !== 'TRUE') {
      sheet.getRange(i + 2, readCol).setValue(true);
    }
  }
  return out;
}

function countMessages_(orderId) {
  var sheet = getMessagesSheet_();
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var ids = sheet.getRange(2, 2, last - 1, 1).getValues();
  var n = 0;
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === orderId) n++;
  return n;
}

function unreadCounts_() {
  var sheet = getMessagesSheet_();
  var last = sheet.getLastRow();
  var counts = {};
  if (last < 2) return counts;
  var rows = sheet.getRange(2, 1, last - 1, 7).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][3]) === 'customer' && String(rows[i][5]).toUpperCase() !== 'TRUE') {
      var id = String(rows[i][1]);
      if (id.indexOf(CHAT_PREFIX) === 0) continue;
      counts[id] = (counts[id] || 0) + 1;
    }
  }
  return counts;
}

function appendMessage_(orderId, sender, text) {
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  var messageId = Utilities.getUuid();
  try {
    getMessagesSheet_().appendRow([
      messageId, orderId, new Date(), sender, text,
      sender === 'owner', sender === 'customer'
    ]);
    return messageId;
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}


/* ---------- Team roster (jersey number + size per player) ---------- */

function getRosterSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(ROSTER_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(ROSTER_SHEET);
    ['A', 'B', 'C', 'D', 'E'].forEach(function (column) {
      try { jtTrySetTextFormat_(sheet, column, 'Roster'); } catch (ignore) {}
    });
    sheet.appendRow(ROSTER_HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function rosterCounts_() {
  var sheet = getRosterSheet_();
  var last = sheet.getLastRow();
  var counts = {};
  if (last < 2) return counts;
  var ids = sheet.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    var id = String(ids[i][0]);
    counts[id] = (counts[id] || 0) + 1;
  }
  return counts;
}

/** Returns an array of [name, number, size] rows, or an error string. */
function parseRoster_(raw) {
  if (!Array.isArray(raw)) return 'Invalid roster.';
  var rows = [];
  for (var i = 0; i < raw.length; i++) {
    var item = raw[i] || {};
    var name = String(item.name == null ? '' : item.name)
      .replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    var number = String(item.number == null ? '' : item.number).trim().toUpperCase();
    var size = String(item.size == null ? '' : item.size).trim().toUpperCase();
    if (!name && !number && !size) continue;
    if (!/^[0-9A-Z]{0,3}$/.test(number)) return 'Jersey numbers can be up to 3 letters or digits (player ' + (rows.length + 1) + ').';
    if (ROSTER_SIZES.indexOf(size) === -1) return 'Choose a valid size for player ' + (rows.length + 1) + '.';
    rows.push([name, number, size]);
    if (rows.length > MAX_ROSTER_PLAYERS) return 'A roster can have up to ' + MAX_ROSTER_PLAYERS + ' players.';
  }
  return rows;
}

/* ---------- Website chats (visitors who haven't ordered) ---------- */

function getChatsSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(CHATS_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(CHATS_SHEET);
    try { jtTrySetTextFormat_(sheet, 'A', 'Chats'); } catch (ignore) {}
    ['C', 'D', 'E'].forEach(function (column) {
      try { jtTrySetTextFormat_(sheet, column, 'Chats'); } catch (ignore) {}
    });
    sheet.appendRow(CHAT_HEADERS);
    sheet.setFrozenRows(1);
    try { sheet.hideColumns(5); } catch (ignore) {}
  }
  return sheet;
}

function cleanLine_(value, max) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function findChatById_(chatId) {
  var id = String(chatId || '').trim();
  if (id.indexOf(CHAT_PREFIX) !== 0 || id.length > 40) return null;
  var data = getChatsSheet_().getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === id) return data[i];
  }
  return null;
}

/** The visitor proves it's their chat with the secret token kept in their browser. */
function authChat_(chatId, token) {
  var row = findChatById_(chatId);
  var t = String(token || '').trim();
  if (!row || !t || !constantTimeEquals_(hashToken_(t), String(row[4]))) return null;
  return row;
}

function touchChat_(chatId) {
  var sheet = getChatsSheet_();
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === chatId) { sheet.getRange(i + 1, 6).setValue(new Date()); return; }
  }
}

/** All website chats, newest activity first, with unread counts for the owner. */
function inboxList_() {
  var cSheet = getChatsSheet_();
  var cLast = cSheet.getLastRow();
  if (cLast < 2) return [];
  var chats = cSheet.getRange(2, 1, cLast - 1, 6).getValues();
  var info = {};
  var mSheet = getMessagesSheet_();
  var mLast = mSheet.getLastRow();
  if (mLast >= 2) {
    var msgs = mSheet.getRange(2, 1, mLast - 1, 7).getValues();
    for (var i = 0; i < msgs.length; i++) {
      var id = String(msgs[i][1]);
      if (id.indexOf(CHAT_PREFIX) !== 0) continue;
      var o = info[id] || (info[id] = { count: 0, unread: 0, lastText: '', lastSender: '', lastTime: null });
      o.count++;
      if (String(msgs[i][3]) === 'customer' && String(msgs[i][5]).toUpperCase() !== 'TRUE') o.unread++;
      o.lastText = String(msgs[i][4]);
      o.lastSender = String(msgs[i][3]);
      o.lastTime = msgs[i][2];
    }
  }
  var out = chats.map(function (c) {
    var cid = String(c[0]);
    var o = info[cid] || { count: 0, unread: 0, lastText: '', lastSender: '', lastTime: null };
    var when = o.lastTime || c[5] || c[1];
    return {
      chatId: cid, name: String(c[2]), contact: String(c[3]),
      count: o.count, unread: o.unread,
      lastText: o.lastText.slice(0, 120), lastSender: o.lastSender,
      lastTime: when instanceof Date ? when.toISOString() : String(when)
    };
  });
  out.sort(function (a, b) { return a.lastTime < b.lastTime ? 1 : -1; });
  return out.slice(0, 100);
}

/** Queue an owner email about a new customer message; never send synchronously. */
function notifyOwnerOfMessage_(label, id, name, text, messageId) {
  try {
    var to = getOwnerNotifyEmail_();
    if (!to) return { queued: false, reason: 'no_owner_email' };
    var cache = CacheService.getScriptCache();
    var throttleKey = 'ownernotify_' + hashToken_(id).slice(0, 40);
    if (messagingCacheGet_(cache, throttleKey)) return { queued: false, reason: 'throttled' };

    var result = queueEmailBestEffort_(
      to,
      'New message on Jueh Tailoring (' + label + ')',
      String(name || 'A customer') + ' wrote:\n\n' + String(text || '').slice(0, 300) +
        '\n\nOpen your owner or admin board to read and reply.',
      'owner-message:' + String(messageId || Utilities.getUuid())
    );
    if (result.queued) messagingCachePut_(cache, throttleKey, '1', 600);
    return result;
  } catch (err) {
    Logger.log('Owner message notification warning: ' + err.message);
    return { queued: false, reason: 'queue_error' };
  }
}

/** Queue a customer email about an owner reply, but only for email contacts. */
function notifyCustomerOfReply_(contact, name, orderId, messageId) {
  try {
    if (!isEmailContact_(contact)) return { queued: false, reason: 'no_email' };
    var cache = CacheService.getScriptCache();
    var throttleKey = 'customernotify_' + hashToken_(orderId).slice(0, 40);
    if (messagingCacheGet_(cache, throttleKey)) return { queued: false, reason: 'throttled' };

    var chat = String(orderId).indexOf(CHAT_PREFIX) === 0;
    var text = chat
      ? 'Jueh Tailoring has replied to your website chat. Open the website in the same browser and tap the chat button to read and reply.'
      : 'Jueh Tailoring has replied to your message about order ' + orderId + '. Open Track Order on our website and enter your Order ID to read and reply.';
    var result = queueEmailBestEffort_(
      contact,
      'New message from Jueh Tailoring',
      'Hi ' + String(name || 'Customer') + ',\n\n' + text +
        customerEmailFooter_(String(orderId).indexOf(CHAT_PREFIX) === 0 ? '' : orderId),
      'customer-reply:' + String(messageId || Utilities.getUuid())
    );
    if (result.queued) messagingCachePut_(cache, throttleKey, '1', 600);
    return result;
  } catch (err) {
    Logger.log('Customer reply notification warning: ' + err.message);
    return { queued: false, reason: 'queue_error' };
  }
}

/** Cache is only an anti-spam optimization; database writes must not depend on it. */
function messagingCacheGet_(cache, key) {
  try { return cache.get(key); }
  catch (err) {
    Logger.log('Messaging cache read warning: ' + err.message);
    return null;
  }
}
function messagingCachePut_(cache, key, value, seconds) {
  try { cache.put(key, value, seconds); }
  catch (err) { Logger.log('Messaging cache write warning: ' + err.message); }
}

/** Called from handleRequest_ for actions Code.gs doesn't know. Returns null if not ours. */
function handleExtraAction_(action, p) {
  var cache = CacheService.getScriptCache();

  if (action === 'customerGetMessages') {
    var order = findCustomerOrder_(p.orderId, p.contact);
    if (!order) return errorOut_('Order not found.');
    return jsonOut_({ status: 'ok', messages: readThread_(String(order[0]), 'customer') });
  }

  if (action === 'customerSendMessage') {
    var cOrder = findCustomerOrder_(p.orderId, p.contact);
    if (!cOrder) return errorOut_('Order not found.');
    var cText = cleanMessage_(p.text);
    if (!cText) return errorOut_('Type a message first.');
    var cId = String(cOrder[0]);
    var cKey = 'msg_' + hashToken_(cId).slice(0, 40);
    if (messagingCacheGet_(cache, cKey)) return errorOut_('Please wait a few seconds before sending another message.');
    if (countMessages_(cId) >= MAX_MESSAGES_PER_ORDER) {
      return errorOut_('This conversation is full. Please message the shop on Facebook.');
    }
    var customerMessageId = '';
    try {
      customerMessageId = appendMessage_(cId, 'customer', cText);
      messagingCachePut_(cache, cKey, '1', 3);
    } catch (err) {
      Logger.log('Customer message error: ' + err.message);
      return errorOut_('Could not send your message. Please try again.');
    }
    notifyOwnerOfMessage_('order ' + cId, cId, String(cOrder[2] || 'A customer'), cText, customerMessageId);
    return jsonOut_({ status: 'ok' });
  }

  if (action === 'ownerGetMessages') {
    if (!isOwnerOrAdmin_(p.passcode)) return errorOut_('Invalid passcode.');
    var oId = String(p.orderId || '').trim();
    if (!oId || oId.length > 80) return errorOut_('Invalid order ID.');
    return jsonOut_({ status: 'ok', messages: readThread_(oId, 'owner') });
  }

  if (action === 'ownerSendMessage') {
    if (!isOwnerOrAdmin_(p.passcode)) return errorOut_('Invalid passcode.');
    var sendId = String(p.orderId || '').trim();
    var target = sendId.indexOf(CHAT_PREFIX) === 0 ? findChatById_(sendId) : findOrderById_(sendId);
    if (!target) return errorOut_('Conversation not found.');
    var oText = cleanMessage_(p.text);
    if (!oText) return errorOut_('Type a message first.');
    var tId = String(target[0]);
    if (countMessages_(tId) >= MAX_MESSAGES_PER_ORDER) return errorOut_('This conversation is full.');
    var ownerMessageId = '';
    try {
      ownerMessageId = appendMessage_(tId, 'owner', oText);
    } catch (err) {
      Logger.log('Owner message error: ' + err.message);
      return errorOut_('Could not send. Please try again.');
    }
    if (sendId.indexOf(CHAT_PREFIX) === 0) touchChat_(tId);
    notifyCustomerOfReply_(target[3], target[2], tId, ownerMessageId);
    return jsonOut_({ status: 'ok' });
  }

  if (action === 'saveRoster') {
    var rOrder = findOrderById_(p.orderId);
    if (!rOrder) return errorOut_('Order not found.');
    var rToken = String(p.uploadToken || '').trim();
    if (!rOrder[13] || !rToken || !constantTimeEquals_(hashToken_(rToken), String(rOrder[13]))) {
      return errorOut_('Roster authorization failed.');
    }
    var players = parseRoster_(p.roster);
    if (typeof players === 'string') return errorOut_(players);
    if (!players.length) return errorOut_('Add at least one player.');
    var rId = String(rOrder[0]);
    var rLock = LockService.getScriptLock();
    try {
      rLock.waitLock(5000);
      if (rosterCounts_()[rId]) return errorOut_('A roster is already saved for this order.');
      var rSheet = getRosterSheet_();
      var out = players.map(function (pl, idx) { return [rId, String(idx + 1), pl[0], pl[1], pl[2]]; });
      rSheet.getRange(rSheet.getLastRow() + 1, 1, out.length, 5).setValues(out);
    } catch (err) {
      Logger.log('Roster save error: ' + err.message);
      return errorOut_('Could not save the roster. Please try again.');
    } finally {
      try { rLock.releaseLock(); } catch (ignore) {}
    }
    return jsonOut_({ status: 'ok', players: players.length });
  }

  if (action === 'getRoster') {
    if (!isOwnerOrAdmin_(p.passcode)) return errorOut_('Invalid passcode.');
    var gId = String(p.orderId || '').trim();
    if (!gId || gId.length > 80) return errorOut_('Invalid order ID.');
    var gSheet = getRosterSheet_();
    var gLast = gSheet.getLastRow();
    var list = [];
    if (gLast >= 2) {
      var gRows = gSheet.getRange(2, 1, gLast - 1, 5).getValues();
      for (var g = 0; g < gRows.length; g++) {
        if (String(gRows[g][0]) === gId) {
          list.push({ name: String(gRows[g][2]), number: String(gRows[g][3]), size: String(gRows[g][4]) });
        }
      }
    }
    return jsonOut_({ status: 'ok', players: list });
  }

  if (action === 'chatStart') {
    var sName = cleanLine_(p.name, 60);
    var sContact = cleanLine_(p.contact, 150);
    var sText = cleanMessage_(p.text);
    if (!sName) return errorOut_('Please enter your name.');
    if (!validContact_(sContact)) return errorOut_('Enter a valid phone number or email so we can reach you.');
    if (!sText) return errorOut_('Type your message first.');
    var startKey = 'chatstart_' + hashToken_(normalizeContact_(sContact)).slice(0, 40);
    if (messagingCacheGet_(cache, startKey)) return errorOut_('Please wait a moment before starting another chat.');
    var busy = Number(messagingCacheGet_(cache, 'chatstart_all') || 0);
    if (busy >= MAX_CHATS_PER_10_MIN) return errorOut_('Chat is very busy right now. Please message us on Facebook instead.');

    var newId = CHAT_PREFIX + Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase();
    var newToken = makeUploadToken_();
    var cLock = LockService.getScriptLock();
    try {
      cLock.waitLock(5000);
      getChatsSheet_().appendRow([newId, new Date(), sName, sContact, hashToken_(newToken), new Date()]);
    } catch (err) {
      Logger.log('Chat start error: ' + err.message);
      return errorOut_('Could not start the chat. Please try again.');
    } finally {
      try { cLock.releaseLock(); } catch (ignore) {}
    }
    var firstMessageId = '';
    try {
      firstMessageId = appendMessage_(newId, 'customer', sText);
    } catch (err2) {
      Logger.log('Chat first message error: ' + err2.message);
      return errorOut_('Could not send your message. Please try again.');
    }
    // Best-effort anti-spam cache only. The chat and first message are already
    // saved; cache or outbound notification failures must not hide the token
    // from the customer after a successful database write.
    try {
      messagingCachePut_(cache, startKey, '1', 30);
      messagingCachePut_(cache, 'chatstart_all', String(busy + 1), 600);
    } catch (cacheErr) {
      Logger.log('Chat start cache warning: ' + cacheErr.message);
    }
    notifyOwnerOfMessage_('website chat', newId, sName, sText, firstMessageId);
    return jsonOut_({ status: 'ok', chatId: newId, chatToken: newToken });
  }

  if (action === 'chatGet') {
    var gChat = authChat_(p.chatId, p.chatToken);
    if (!gChat) return errorOut_('Chat not found.');
    return jsonOut_({ status: 'ok', messages: readThread_(String(gChat[0]), 'customer') });
  }

  if (action === 'chatSend') {
    var sChat = authChat_(p.chatId, p.chatToken);
    if (!sChat) return errorOut_('Chat not found.');
    var chText = cleanMessage_(p.text);
    if (!chText) return errorOut_('Type a message first.');
    var chId = String(sChat[0]);
    var chKey = 'msg_' + hashToken_(chId).slice(0, 40);
    if (messagingCacheGet_(cache, chKey)) return errorOut_('Please wait a few seconds before sending another message.');
    if (countMessages_(chId) >= MAX_MESSAGES_PER_ORDER) {
      return errorOut_('This conversation is full. Please message the shop on Facebook.');
    }
    var chatMessageId = '';
    try {
      chatMessageId = appendMessage_(chId, 'customer', chText);
      messagingCachePut_(cache, chKey, '1', 3);
    } catch (err3) {
      Logger.log('Chat send error: ' + err3.message);
      return errorOut_('Could not send your message. Please try again.');
    }
    notifyOwnerOfMessage_('website chat', chId, String(sChat[2] || 'A visitor'), chText, chatMessageId);
    return jsonOut_({ status: 'ok' });
  }

  if (action === 'getInbox') {
    if (!isOwnerOrAdmin_(p.passcode)) return errorOut_('Invalid passcode.');
    return jsonOut_({ status: 'ok', chats: inboxList_() });
  }

  if (action === 'getUnreadCounts') {
    if (!isOwnerOrAdmin_(p.passcode)) return errorOut_('Invalid passcode.');
    return jsonOut_({ status: 'ok', counts: unreadCounts_(), rosters: rosterCounts_() });
  }

  if (action === 'getDesignImage') {
    if (!isOwnerOrAdmin_(p.passcode)) return errorOut_('Invalid passcode.');
    var dOrder = findOrderById_(p.orderId);
    if (!dOrder) return errorOut_('Order not found.');
    var match = String(dOrder[12] || '').match(/[-\w]{25,}/);
    if (!match) return errorOut_('No design file for this order.');
    try {
      var file = DriveApp.getFileById(match[0]);
      var wantThumb = p.thumb === true || p.thumb === 'true';
      var blob = wantThumb ? file.getThumbnail() : file.getBlob();
      if (!blob) return errorOut_('No preview available.');
      return jsonOut_({
        status: 'ok',
        name: file.getName(),
        mimeType: blob.getContentType(),
        data: Utilities.base64Encode(blob.getBytes())
      });
    } catch (err) {
      Logger.log('Design image error: ' + err.message);
      return errorOut_('Could not open the design file.');
    }
  }

  return null;
}
/* ============================================================
   JUEH TAILORING — SAFE MESSAGING DATABASE REPAIR

   Run repairMessagingDatabaseSheets() manually from the Apps
   Script editor. This repairs only Messages, Chats, and Roster.
   It backs up every existing sheet that needs reorganization
   before changing any of them.
   ============================================================ */

function jtSchemaKey_(value) {
  return String(value == null ? '' : value)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function jtPrepareSheetMigration_(ss, sheetName, expectedHeaders) {
  var sheet = ss.getSheetByName(sheetName);

  if (!sheet) {
    return {
      sheetName: sheetName,
      sheet: null,
      create: true,
      changed: true,
      output: [expectedHeaders.slice()],
      records: 0,
      backup: null
    };
  }

  var lastRow = sheet.getLastRow();
  var lastColumn = sheet.getLastColumn();

  if (lastRow === 0 || lastColumn === 0) {
    return {
      sheetName: sheetName,
      sheet: sheet,
      create: false,
      changed: true,
      output: [expectedHeaders.slice()],
      records: 0,
      backup: null
    };
  }

  var values = sheet.getRange(1, 1, lastRow, lastColumn).getValues();
  var oldHeaders = values[0];
  var hasHeaders = oldHeaders.some(function (value) {
    return String(value == null ? '' : value).trim() !== '';
  });

  if (!hasHeaders) {
    if (lastRow > 1) {
      throw new Error(
        sheetName + ' contains data but has no recognizable header row. ' +
        'No sheets have been reorganized. Review this tab manually.'
      );
    }

    return {
      sheetName: sheetName,
      sheet: sheet,
      create: false,
      changed: true,
      output: [expectedHeaders.slice()],
      records: 0,
      backup: null
    };
  }

  var sourceColumns = {};
  var seenHeaders = {};
  var extraColumns = [];
  var expectedKeys = {};

  expectedHeaders.forEach(function (header) {
    expectedKeys[jtSchemaKey_(header)] = true;
  });

  for (var c = 0; c < lastColumn; c++) {
    var heading = String(oldHeaders[c] == null ? '' : oldHeaders[c]).trim();

    if (!heading) {
      var columnHasData = false;

      for (var r = 1; r < lastRow; r++) {
        if (values[r][c] !== '' && values[r][c] !== null && values[r][c] !== undefined) {
          columnHasData = true;
          break;
        }
      }

      if (!columnHasData) continue;
      heading = 'LegacyColumn' + (c + 1);
    }

    var key = jtSchemaKey_(heading);
    if (!key) continue;

    if (seenHeaders[key]) {
      throw new Error(
        sheetName + ' has duplicate column headers after normalization: "' + heading + '". ' +
        'No sheets have been reorganized. Rename the duplicate columns first.'
      );
    }

    seenHeaders[key] = true;
    sourceColumns[key] = c;

    if (!expectedKeys[key]) {
      extraColumns.push({ name: heading, sourceIndex: c });
    }
  }

  var targetHeaders = expectedHeaders.concat(extraColumns.map(function (column) {
    return column.name;
  }));

  var output = [targetHeaders];

  for (var row = 1; row < lastRow; row++) {
    var newRow = [];

    expectedHeaders.forEach(function (header) {
      var sourceIndex = sourceColumns[jtSchemaKey_(header)];
      newRow.push(sourceIndex === undefined ? '' : values[row][sourceIndex]);
    });

    extraColumns.forEach(function (column) {
      newRow.push(values[row][column.sourceIndex]);
    });

    output.push(newRow);
  }

  var changed = targetHeaders.length !== lastColumn;

  if (!changed) {
    for (var h = 0; h < targetHeaders.length; h++) {
      if (String(oldHeaders[h] == null ? '' : oldHeaders[h]).trim() !== targetHeaders[h]) {
        changed = true;
        break;
      }
    }
  }

  return {
    sheetName: sheetName,
    sheet: sheet,
    create: false,
    changed: changed,
    output: output,
    records: Math.max(0, lastRow - 1),
    backup: null
  };
}

function jtBackupSheet_(ss, sheetName) {
  var stamp = Utilities.formatDate(
    new Date(),
    ss.getSpreadsheetTimeZone(),
    'yyyyMMdd_HHmmss'
  );

  var baseName = 'Backup_' + sheetName + '_' + stamp;
  var backupName = baseName;
  var suffix = 2;

  while (ss.getSheetByName(backupName)) {
    backupName = baseName + '_' + suffix;
    suffix++;
  }

  var original = ss.getSheetByName(sheetName);
  if (!original) return null;

  original.copyTo(ss).setName(backupName);
  return backupName;
}

/**
 * Applies optional display formatting without breaking Google Sheets tables.
 * Typed table columns may reject setNumberFormat(); those columns already
 * enforce their own types, so log the warning and continue the repair.
 */
function jtTrySetTextFormat_(sheet, columnLetter, sheetName) {
  try {
    sheet.getRange(columnLetter + ':' + columnLetter).setNumberFormat('@');
  } catch (err) {
    Logger.log(
      'Skipped text formatting for ' + sheetName + ' column ' + columnLetter +
      ' because the column may be typed: ' + (err && err.message ? err.message : err)
    );
  }
}

function jtFormatRepairedSheet_(sheet, sheetName) {
  // Do not set number formats during migration. Google Sheets typed table
  // columns reject setNumberFormat(), and formatting is not required for the
  // data migration itself. Existing values are preserved as written.
  if (sheetName === 'Chats') {
    try { sheet.hideColumns(5); } catch (ignore) {}
  }

  try { sheet.setFrozenRows(1); }
  catch (err) {
    Logger.log('Could not freeze header row for ' + sheetName + ': ' +
      (err && err.message ? err.message : err));
  }
}

/**
 * Reorganizes the three messaging-related sheets without deleting records.
 * Existing sheets that need changes are copied to Backup_* tabs first.
 */
function repairMessagingDatabaseSheets() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var plans = [
      jtPrepareSheetMigration_(ss, 'Messages', MESSAGE_HEADERS),
      jtPrepareSheetMigration_(ss, 'Chats', CHAT_HEADERS),
      jtPrepareSheetMigration_(ss, 'Roster', ROSTER_HEADERS)
    ];

    // Create every required backup before modifying any existing sheet.
    plans.forEach(function (plan) {
      if (plan.changed && plan.sheet) {
        plan.backup = jtBackupSheet_(ss, plan.sheetName);
        if (!plan.backup) {
          throw new Error('Could not create a backup for ' + plan.sheetName + '.');
        }
      }
    });

    // Apply the prepared layouts only after all needed backups exist.
    plans.forEach(function (plan) {
      var sheet = plan.sheet;

      if (plan.create) {
        sheet = ss.insertSheet(plan.sheetName);
      }

      if (plan.changed) {
        sheet.clearContents();
        sheet.getRange(
          1,
          1,
          plan.output.length,
          plan.output[0].length
        ).setValues(plan.output);
      }

      jtFormatRepairedSheet_(sheet, plan.sheetName);
    });

    SpreadsheetApp.flush();

    var report = plans.map(function (plan) {
      return plan.sheetName + ': ' +
        (plan.create ? 'created' : (plan.changed ? 'reorganized' : 'already correct')) +
        '; records=' + plan.records +
        '; backup=' + (plan.backup || 'not needed');
    }).join('\n');

    Logger.log(report);
    return report;
  } finally {
    lock.releaseLock();
  }
}