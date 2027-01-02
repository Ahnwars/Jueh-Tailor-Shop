/*
 * orders.js
 * The order list + edit board shared by owner.html and admin.html.
 * Each page creates one OrderBoard instance and tells it which passcode
 * to send with updateOrder calls.
 */

const ORDERS_PER_PAGE = 20;

function OrderBoard(options) {
  this.listEl = options.listEl;
  this.pagerEl = options.pagerEl;
  this.countEl = options.countEl;
  this.searchEl = options.searchEl;
  this.statusFilterEl = options.statusFilterEl;
  this.getPasscode = options.getPasscode; // function returning the current API passcode

  this.allOrders = [];
  this.filteredOrders = [];
  this.currentPage = 1;

  this.unread = {};          // orderId -> number of unread customer messages
  this.designCache = {};     // cached design image requests
  this.rosterCounts = {};    // orderId -> number of players on the roster
  this.rosters = {};         // orderId -> loaded roster
  this.pollTimer = null;
  this.lastOrderRefresh = 0;

  this.searchEl.addEventListener('input', this.applyFilters.bind(this));
  this.statusFilterEl.addEventListener('change', this.applyFilters.bind(this));
  this.listEl.addEventListener('change', function (event) {
    if (!event.target.matches('.status-select, .note-input')) return;
    const card = event.target.closest('.order');
    if (card) card.dataset.dirty = '1';
  });

  // One delegated listener handles every card, so re-rendering never loses it.
  const self = this;
  this.listEl.addEventListener('input', function (event) {
    if (!event.target.matches('.payment-total, .payment-amount')) return;
    const card = event.target.closest('.order');
    if (card) self.updatePaymentPreview(card);
  });
  this.listEl.addEventListener('click', function (event) {
    const btn = event.target.closest('[data-act]');
    const card = btn && btn.closest('.order');
    if (!card) return;
    if (btn.dataset.act === 'view-design') self.openDesign(card.dataset.orderId);
    else if (btn.dataset.act === 'toggle-chat') self.toggleChat(card);
    else if (btn.dataset.act === 'send-chat') self.sendChat(card);
    else if (btn.dataset.act === 'toggle-roster') self.toggleRoster(card);
    else if (btn.dataset.act === 'roster-csv') self.downloadRosterCsv(card);
    else if (btn.dataset.act === 'record-payment') self.recordPayment(card);
    else if (btn.dataset.act === 'verify-payment') self.loadPaymentHistory(card);
    else if (btn.dataset.act === 'reconcile-payment') self.reconcilePaymentSummary(card);
    else if (btn.dataset.act === 'mark-payment-verified') self.markPaymentVerified(card);
    else if (btn.dataset.act === 'save-deadline') self.saveDeadline(card);
  });
  this.listEl.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' && !event.shiftKey && event.target.classList.contains('chat-input')) {
      event.preventDefault();
      self.sendChat(event.target.closest('.order'));
    }
  });
}

function orderKey(order) {
  return order['OrderID'] || order['Order ID'] || '';
}

function formatMoney(value) {
  var amount = Number(value) || 0;
  return '₱' + amount.toLocaleString('en-PH', {minimumFractionDigits:2, maximumFractionDigits:2});
}


OrderBoard.prototype.setOrders = function (orders) {
  this.allOrders = orders || [];
  this.lastOrderRefresh = Date.now();
  if (typeof window.jtUpdateOwnerOverview === 'function') window.jtUpdateOwnerOverview(this.allOrders);
  this.applyFilters();
  this.refreshUnread();
  this.startPolling();

  // The "Website chats" panel starts together with the board (same passcode).
  const inboxEl = document.getElementById('inbox');
  if (inboxEl && typeof Inbox === 'function') {
    if (!this.inbox) this.inbox = new Inbox({ el: inboxEl, getPasscode: this.getPasscode });
    this.inbox.start();
  }
};

OrderBoard.prototype.applyFilters = function () {
  const query = this.searchEl.value.trim().toLowerCase();
  const status = this.statusFilterEl.value;
  const self = this;

  this.filteredOrders = this.allOrders.filter(function (order) {
    const matchesStatus = !status ||
      (status === '__unread' ? self.unreadFor(orderKey(order)) > 0 :
        order['Status'] === status || (!order['Status'] && status === 'New'));
    const matchesQuery = !query || JSON.stringify(order).toLowerCase().indexOf(query) !== -1;
    return matchesStatus && matchesQuery;
  });

  this.currentPage = 1;
  this.render();
};

OrderBoard.prototype.releaseThumbUrls = function () {
  this.listEl.querySelectorAll('.design-preview img[data-object-url]').forEach(function (image) {
    const objectUrl = image.dataset.objectUrl;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  });
};

OrderBoard.prototype.render = function () {
  this.releaseThumbUrls();
  const total = this.filteredOrders.length;
  const pageCount = Math.max(1, Math.ceil(total / ORDERS_PER_PAGE));
  this.currentPage = Math.min(this.currentPage, pageCount);

  const start = (this.currentPage - 1) * ORDERS_PER_PAGE;
  const pageItems = this.filteredOrders.slice(start, start + ORDERS_PER_PAGE);

  this.updateCount();

  if (!total) {
    this.listEl.innerHTML = '<div class="empty">No orders found.</div>';
    this.pagerEl.innerHTML = '';
    return;
  }

  const self = this;
  this.listEl.innerHTML = pageItems
    .map(function (order, i) {
      return self.renderCard(order, start + i);
    })
    .join('');

  this.renderPager(pageCount);
  this.attachSaveHandlers();
  this.loadThumbs();
};

OrderBoard.prototype.renderCard = function (order, index) {
  const status    = order['Status'] || 'New';
  const badgeClass = status === 'Ongoing' ? 'ongoing' : status === 'Done' ? 'done' : '';

  // The sheet column header is 'OrderID' (no space) — keep both spellings
  // in case an older sheet still uses 'Order ID'.
  const orderId = orderKey(order) || '—';
  const paymentVerified = String(order['Payment Verified'] || '').toLowerCase() === 'true';
  const paymentNoticeStatus = String(order['Payment Notice Status'] || '').trim();
  const paymentNoticeChannel = String(order['Payment Notice Channel'] || '').trim();
  const paymentVerifiedAt = order['Payment Verified At'] ? formatDate(order['Payment Verified At']) : '';
  const canVerifyPayment = (Number(order['Agreed Total']) || 0) > 0 && (Number(order['Amount Paid']) || 0) > 0;

  // Design file: the preview is fetched through the backend after the cards
  // render, so the owner never needs to be signed in to Google Drive.
  const hasDesignFile = String(order['Design File'] || '').trim() !== '';
  const fileHtml = hasDesignFile
    ? '<div class="order-file">' +
        '<div class="order-preview-group">' +
          '<span class="order-file-label">Customer design</span>' +
          '<button type="button" class="design-preview" data-act="view-design" data-order-id="' + escapeHtml(orderId) + '" aria-label="View customer design">Loading preview…</button>' +
        '</div>' +
        '<button type="button" class="file-link" data-act="view-design">View full design</button>' +
      '</div>'
    : '<div class="order-file order-file-missing"><span class="design-file-empty">No design file was attached to this order.</span></div>';
  const confirmedDeadline = String(order['Confirmed Deadline'] || '').trim();
  const deadlineHtml =
    '<section class="deadline-editor" aria-label="Confirmed order deadline">' +
      '<label for="confirmed-deadline-' + index + '">Confirmed deadline' +
        '<input id="confirmed-deadline-' + index + '" class="confirmed-deadline" type="date" value="' + escapeHtml(confirmedDeadline) + '">' +
      '</label>' +
      '<button type="button" class="btn-save deadline-save" data-act="save-deadline">Confirm / update deadline</button>' +
      '<p class="deadline-feedback" aria-live="polite">' +
        (confirmedDeadline ? 'Confirmed: ' + escapeHtml(formatDay(confirmedDeadline)) : 'No deadline has been confirmed yet.') +
      '</p>' +
    '</section>';

  const unread = this.unreadFor(orderId);
  const rosterCount = this.rosterCounts[orderId] || 0;
  const rosterHtml =
    '<div class="roster-box' + (rosterCount ? '' : ' hidden') + '">' +
      '<button type="button" class="chat-toggle roster-toggle" data-act="toggle-roster" aria-expanded="false">' +
        ' Team roster <span class="roster-badge">' + (rosterCount ? rosterCount + ' players' : '') + '</span>' +
      '</button>' +
      '<div class="roster-panel hidden"></div>' +
    '</div>';
  const chatHtml =
    '<div class="chat">' +
      '<button type="button" class="chat-toggle" data-act="toggle-chat" aria-expanded="false">' +
        ' Messages <span class="chat-badge' + (unread ? '' : ' hidden') + '">' + unread + ' new</span>' +
      '</button>' +
      '<div class="chat-panel hidden">' +
        '<div class="chat-thread" aria-live="polite"></div>' +
        '<div class="chat-compose">' +
          '<textarea class="chat-input" rows="2" maxlength="1000" aria-label="Reply to customer for order ' + escapeHtml(orderId) + '" placeholder="Write a reply to the customer…"></textarea>' +
          '<button type="button" class="btn-save chat-send" data-act="send-chat">Send</button>' +
        '</div>' +
        '<div class="chat-error error-text"></div>' +
      '</div>' +
    '</div>';

  // Extra details row — only shown if the customer filled them in
  const sizes   = order['Sizes']          || '';
  const details = order['Design Details'] || '';
  const budget  = order['Budget Range']   || '';

  const extraHtml =
    (sizes || details || budget)
      ? '<div class="order-extra">' +
          (sizes   ? '<div><span class="label">Sizes</span>'   + escapeHtml(sizes)   + '</div>' : '') +
          (details ? '<div><span class="label">Details</span>' + escapeHtml(details) + '</div>' : '') +
          (budget  ? '<div><span class="label">Budget</span>'  + escapeHtml(budget)  + '</div>' : '') +
        '</div>'
      : '';

  return (
    '<div class="order' + (unread ? ' has-unread' : '') + '" data-order-id="' + escapeHtml(orderId) + '">' +
      '<div class="order-head">' +
        '<span class="order-id">' + escapeHtml(orderId) + '</span>' +
        '<span class="badge ' + badgeClass + '">' + escapeHtml(status) + '</span>' +
        '<span class="unread-pill' + (unread ? '' : ' hidden') + '"> ' + unread + ' new</span>' +
        '<span class="order-time">' + formatDate(order['Timestamp']) + '</span>' +
      '</div>' +
      '<div class="order-info">' +
        '<div><span class="label">Name</span>'       + escapeHtml(order['Name']      || '—') + '</div>' +
        '<div><span class="label">Contact</span>'    + escapeHtml(order['Contact']   || '—') + '</div>' +
        '<div><span class="label">Item</span>'       + escapeHtml(order['Item Type'] || '—') + '</div>' +
        '<div><span class="label">Qty</span>'        + escapeHtml(order['Quantity']  || '—') + '</div>' +
        '<div><span class="label">Requested by</span>'  + escapeHtml(formatDay(order['Needed By'])) + '</div>' +
      '</div>' +
      deadlineHtml +
      extraHtml +
      fileHtml +
      rosterHtml +
      chatHtml +
      '<section class="payment-editor" aria-label="Payment tracking">' +
        '<h3>Payment tracking</h3>' +
        '<div class="payment-summary">' +
          '<span class="payment-total-summary">Total: ' + escapeHtml(formatMoney(order['Agreed Total'])) + '</span>' +
          '<span class="payment-paid-summary">Paid after save: ' + escapeHtml(formatMoney(order['Amount Paid'])) + '</span>' +
          '<span class="payment-balance-summary">Balance after save: ' + escapeHtml(formatMoney(Math.max(0, (Number(order['Agreed Total']) || 0) - (Number(order['Amount Paid']) || 0)))) + '</span>' +
          '<strong class="payment-status-summary">' + escapeHtml(order['Payment Status'] || 'Unpaid') + '</strong>' +
        '</div>' +
        '<div class="payment-verification-control">' +
          '<div class="payment-verification-state ' + (paymentVerified ? 'is-verified' : 'is-unverified') + '">' +
            (paymentVerified ? 'PAYMENT VERIFIED' : 'PAYMENT NOT VERIFIED') +
          '</div>' +
          (paymentVerified
            ? '<p class="payment-verification-feedback">Verified ' + escapeHtml(paymentVerifiedAt) +
              (paymentNoticeStatus ? '. Customer notice: ' + escapeHtml(paymentNoticeStatus) : '') +
              (paymentNoticeChannel ? ' (' + escapeHtml(paymentNoticeChannel) + ')' : '') + '.</p>'
            : '<p class="payment-verification-help">Confirm only after checking the payment receipt or cash record. One confirmation notice will be sent to the customer’s saved contact.</p>' +
              '<button type="button" class="btn-verify-payment" data-act="mark-payment-verified"' +
              (canVerifyPayment ? '' : ' disabled') + '>Mark payment as verified</button>' +
              '<p class="payment-verification-feedback" aria-live="polite">' +
              (canVerifyPayment ? '' : 'Record a payment and reconcile any transaction mismatch before verification.') +
              '</p>') +
        '</div>' +
        '<div class="payment-fields">' +
          '<label>Agreed total (PHP)<input class="payment-total" type="number" min="0.01" max="10000000" step="0.01" value="' + (Number(order['Agreed Total']) || '') + '" placeholder="e.g. 2500"></label>' +
          '<label>Payment received (PHP)<input class="payment-amount" type="number" min="0.01" max="10000000" step="0.01" placeholder="Amount received"></label>' +
          '<label>Method<select class="payment-method"><option value="GCash">GCash</option><option value="Cash">Cash</option></select></label>' +
          '<label>Reference / receipt note<input class="payment-reference" type="text" maxlength="120" placeholder="GCash reference (optional)"></label>' +
        '</div>' +
        '<button type="button" class="btn-save payment-save" data-act="record-payment">Save quote / record payment</button>' +
        '<button type="button" class="btn-verify-payment" data-act="verify-payment">Verify payment records</button>' +
        '<div class="payment-history" aria-live="polite">Select “Verify payment records” to compare recorded transactions with the order summary.</div>' +
        '<div class="payment-feedback" aria-live="polite"></div>' +
      '</section>' +
      '<div class="order-edit">' +
        '<div class="field">' +
          '<label for="order-status-' + index + '">Status</label>' +
          '<select id="order-status-' + index + '" class="status-select" data-idx="' + index + '" aria-label="Status for order ' + escapeHtml(orderId) + '">' +
            '<option' + (status === 'New'     ? ' selected' : '') + '>New</option>' +
            '<option' + (status === 'Ongoing' ? ' selected' : '') + '>Ongoing</option>' +
            '<option' + (status === 'Done'    ? ' selected' : '') + '>Done</option>' +
          '</select>' +
        '</div>' +
        '<div class="field">' +
          '<label for="order-note-' + index + '">Note to customer</label>' +
          '<textarea id="order-note-' + index + '" class="note-input" data-idx="' + index + '" aria-label="Note to customer for order ' + escapeHtml(orderId) + '" placeholder="Leave a note visible to the customer…">' +
            escapeHtml(order['Owner Note'] || '') +
          '</textarea>' +
        '</div>' +
        '<div class="order-actions">' +
          '<button class="btn-save" data-idx="' + index + '">Save</button>' +
        '</div>' +
      '</div>' +
    '</div>'
  );
};

OrderBoard.prototype.attachSaveHandlers = function () {
  const self = this;
  this.listEl.querySelectorAll('.order-actions .btn-save').forEach(function (button) {
    button.addEventListener('click', function () {
      self.saveOrder(button);
    });
  });
};

OrderBoard.prototype.saveDeadline = function (card) {
  if (!card) return;
  var self = this;
  var orderId = card.dataset.orderId;
  var order = this.allOrders.find(function (item) { return orderKey(item) === orderId; });
  var input = card.querySelector('.confirmed-deadline');
  var button = card.querySelector('.deadline-save');
  var feedback = card.querySelector('.deadline-feedback');
  var deadline = input ? String(input.value || '').trim() : '';
  var previous = String(order && order['Confirmed Deadline'] || '').trim();

  if (!deadline) {
    feedback.textContent = 'Choose the date the shop is confirming for this order.';
    if (input) input.focus();
    return;
  }
  if (deadline === previous) {
    feedback.textContent = 'This confirmed deadline is already saved. No email was sent.';
    return;
  }
  if (button.disabled) return;

  button.disabled = true;
  button.textContent = 'Saving deadline…';
  feedback.textContent = '';

  callApi('setOrderDeadline', {
    passcode: this.getPasscode(),
    orderId: orderId,
    deadline: deadline
  }).then(function (res) {
    button.disabled = false;
    button.textContent = 'Confirm / update deadline';
    if (!res || res.status !== 'ok') {
      feedback.textContent = (res && res.message) || 'The confirmed deadline could not be saved.';
      return;
    }

    if (order) order['Confirmed Deadline'] = res.deadline || deadline;
    var notice = res.emailNotification || {};
    if (res.alreadySet) {
      feedback.textContent = 'This deadline was already saved. No duplicate email was queued.';
    } else if (notice.status === 'Sent') {
      feedback.textContent = 'Deadline saved. The customer notice had already been sent.';
    } else if (notice.status === 'Failed') {
      feedback.textContent = 'Deadline saved, but the earlier email attempt failed. Review EmailQueue and contact the customer directly.';
    } else if (notice.queued) {
      feedback.textContent = 'Deadline saved. Customer email queued; delivery is still pending.';
    } else if (notice.reason === 'no_email') {
      feedback.textContent = 'Deadline saved. No customer email address is on this order.';
    } else {
      feedback.textContent = 'Deadline saved, but the customer email was not queued. Check EmailQueue.';
    }
  }).catch(function () {
    button.disabled = false;
    button.textContent = 'Confirm / update deadline';
    feedback.textContent = 'The server response was not received. Refresh this order before trying again.';
  });
};

OrderBoard.prototype.saveOrder = function (button) {
  if (button.disabled) return;

  const self = this;
  const index = parseInt(button.dataset.idx, 10);
  const card = button.closest('.order');
  const newStatus = card.querySelector('.status-select').value;
  const note = card.querySelector('.note-input').value.trim();
  const order = this.filteredOrders[index];
  const orderId = orderKey(order);
  const contact = order['Contact'] || '';
  const contactIsEmail = contact.indexOf('@') !== -1;
  const previousStatus = order['Status'] || 'New';
  const statusChanged = newStatus !== previousStatus;
  const shouldNotifyCustomer = statusChanged &&
    (newStatus === 'Ongoing' || newStatus === 'Done');

  button.disabled = true;
  button.textContent = 'Saving…';

  callApi('updateOrder', { passcode: this.getPasscode(), orderId: orderId, status: newStatus, note: note })
    .then(function (res) {
      button.disabled = false;

      if (res.status !== 'ok') {
        button.textContent = 'Save';
        alert(res.message || 'Save failed.');
        return;
      }

      order['Status'] = newStatus;
      order['Owner Note'] = note;
      delete card.dataset.dirty;

      const badge = card.querySelector('.order-head .badge');
      if (badge) {
        badge.className = 'badge ' + (newStatus === 'Ongoing' ? 'ongoing' : newStatus === 'Done' ? 'done' : '');
        badge.textContent = newStatus;
      }

      button.textContent = 'Saved';
      button.classList.add('saved');

      // The backend reports whether a customer email was queued for each
      // meaningful work status. Queued does not mean delivered.
      if (shouldNotifyCustomer) {
        self.showNotifyTag(card, contactIsEmail, !!contact, res.emailNotification, newStatus);
      }

      const activeStatus = self.statusFilterEl.value;
      if (activeStatus && activeStatus !== '__unread' && activeStatus !== newStatus) {
        self.applyFilters();
      }

      setTimeout(function () {
        button.textContent = 'Save';
        button.classList.remove('saved');
      }, 2000);
    })
    .catch(function () {
      button.disabled = false;
      button.textContent = 'Save';
      alert('The server response was not received. Refresh the order to verify whether the change was saved before trying again.');
    });
};

OrderBoard.prototype.updatePaymentPreview = function (card) {
  if (!card) return;
  var orderId = card.dataset.orderId;
  var order = this.allOrders.find(function (item) { return orderKey(item) === orderId; });
  var totalInput = card.querySelector('.payment-total');
  var amountInput = card.querySelector('.payment-amount');
  var totalLabel = card.querySelector('.payment-total-summary');
  var paidLabel = card.querySelector('.payment-paid-summary');
  var balanceLabel = card.querySelector('.payment-balance-summary');
  var statusLabel = card.querySelector('.payment-status-summary');
  if (!totalInput || !amountInput || !totalLabel || !paidLabel || !balanceLabel || !statusLabel) return;

  var total = Number(totalInput.value);
  var paidBefore = Number(order && order['Amount Paid']) || 0;
  var draftAmount = amountInput.value.trim() === '' ? 0 : Number(amountInput.value);
  if (!Number.isFinite(total) || total < 0) total = 0;
  if (!Number.isFinite(draftAmount) || draftAmount < 0) draftAmount = 0;

  var paidAfter = Math.round((paidBefore + draftAmount) * 100) / 100;
  var balance = Math.round((total - paidAfter) * 100) / 100;
  var overBy = Math.max(0, -balance);
  var state = total <= 0 ? 'No quote saved' :
    overBy > 0 ? 'Exceeds balance' :
      balance <= 0 ? 'Paid' : paidAfter > 0 ? 'Partially paid' : 'Unpaid';

  totalLabel.textContent = 'Total: ' + formatMoney(total);
  paidLabel.textContent = 'Paid after save: ' + formatMoney(paidAfter);
  balanceLabel.textContent = overBy > 0
    ? 'Over by: ' + formatMoney(overBy)
    : 'Balance after save: ' + formatMoney(balance);
  statusLabel.textContent = state;
};

OrderBoard.prototype.recordPayment = function (card) {
  var self = this;
  var orderId = card.dataset.orderId;
  var order = this.allOrders.find(function (item) { return orderKey(item) === orderId; });
  var totalInput = card.querySelector('.payment-total');
  var amountInput = card.querySelector('.payment-amount');
  var methodInput = card.querySelector('.payment-method');
  var referenceInput = card.querySelector('.payment-reference');
  var button = card.querySelector('.payment-save');
  var feedback = card.querySelector('.payment-feedback');
  var total = Number(totalInput.value);
  var amount = amountInput.value.trim() === '' ? 0 : Number(amountInput.value);
  var savedPaid = Number(order && order['Amount Paid']) || 0;
  if (!totalInput.value || !Number.isFinite(total) || total <= 0) { feedback.textContent = 'Enter the agreed total price first.'; totalInput.focus(); return; }
  if (!Number.isFinite(amount) || amount < 0) { feedback.textContent = 'Enter a valid payment amount, or leave it blank to save only the quotation.'; amountInput.focus(); return; }
  if (Math.round((savedPaid + amount) * 100) > Math.round(total * 100)) {
    feedback.textContent = 'Payment exceeds the remaining balance of ' + formatMoney(Math.max(0, total - savedPaid)) + '. Check the recorded payment total before saving.';
    amountInput.focus();
    this.updatePaymentPreview(card);
    return;
  }
  if (button.disabled) return;
  button.disabled = true;
  button.textContent = 'Recording…';
  feedback.textContent = '';
  callApi('recordPayment', {
    passcode: this.getPasscode(),
    orderId: orderId,
    total: String(total),
    amount: String(amount),
    method: methodInput.value,
    reference: referenceInput.value.trim()
  }).then(function (res) {
    button.disabled = false;
    button.textContent = 'Save quote / record payment';
    if (!res || res.status !== 'ok') {
      feedback.textContent = (res && res.message) || 'Payment was not recorded.';
      return;
    }
    if (order) {
      order['Agreed Total'] = res.total;
      order['Amount Paid'] = res.paid;
      order['Payment Status'] = res.paymentStatus;
      order['Payment Method'] = methodInput.value;
    }
    self.updatePaymentPreview(card);
    card.querySelector('.payment-summary').innerHTML =
      '<span class="payment-total-summary">Total: ' + escapeHtml(formatMoney(res.total)) + '</span>' +
      '<span class="payment-paid-summary">Paid after save: ' + escapeHtml(formatMoney(res.paid)) + '</span>' +
      '<span class="payment-balance-summary">Balance after save: ' + escapeHtml(formatMoney(res.balance)) + '</span>' +
      '<strong class="payment-status-summary">' + escapeHtml(res.paymentStatus) + '</strong>';
    amountInput.value = '';
    referenceInput.value = '';
    if (amount > 0) {
      var emailNotice = res.emailNotification || {};
      feedback.textContent = 'Payment recorded. The transaction is shown below under Verify payment records.' +
        (emailNotice.status === 'Sent'
          ? ' The customer payment update email had already been sent.'
          : emailNotice.status === 'Failed'
            ? ' The earlier email attempt failed. Review EmailQueue and contact the customer directly.'
            : emailNotice.queued
              ? ' Customer payment update email queued; delivery is pending.'
              : emailNotice.reason === 'no_email'
                ? ' No customer email address is saved for this order.'
                : ' Customer email was not queued. Check EmailQueue before retrying.');
    } else {
      feedback.textContent = 'Quotation saved. No payment has been recorded.';
    }
    if (typeof window.jtUpdateOwnerOverview === 'function') window.jtUpdateOwnerOverview(self.allOrders);
    self.loadPaymentHistory(card);
  }).catch(function () {
    button.disabled = false;
    button.textContent = 'Save quote / record payment';
    feedback.textContent = 'The response was not received. Select Verify payment records below before retrying to avoid a duplicate entry.';
  });
};

OrderBoard.prototype.loadPaymentHistory = function (card) {
  var target = card.querySelector('.payment-history');
  var orderId = card.dataset.orderId;
  var order = this.allOrders.find(function (item) { return orderKey(item) === orderId; });
  var verifyButton = card.querySelector('[data-act="verify-payment"]');
  if (!target) return;
  if (verifyButton) {
    verifyButton.disabled = true;
    verifyButton.textContent = 'Checking records…';
  }
  target.textContent = 'Loading payment records…';

  callApi('getPaymentHistory', {passcode:this.getPasscode(), orderId:orderId})
    .then(function (res) {
      if (verifyButton) {
        verifyButton.disabled = false;
        verifyButton.textContent = 'Verify payment records';
      }
      if (!res || res.status !== 'ok' || !Array.isArray(res.payments)) {
        target.textContent = 'Could not load payment records. No payment data was changed.';
        return;
      }

      var payments = res.payments;
      var historyCents = payments.reduce(function (sum, payment) {
        return sum + Math.round((Number(payment.amount) || 0) * 100);
      }, 0);
      var summaryCents = Math.round((Number(order && order['Amount Paid']) || 0) * 100);
      var totalCents = Math.round((Number(order && order['Agreed Total']) || 0) * 100);
      var balanceCents = Math.max(0, totalCents - summaryCents);
      var matches = historyCents === summaryCents;
      var statusClass = matches ? 'is-matched' : 'is-mismatch';
      var statusText = matches
        ? 'Payment records match the order summary.'
        : 'Mismatch found. Review before changing or recording any payment.';
      var listHtml = payments.length
        ? '<ul>' + payments.map(function (payment) {
            return '<li>' + escapeHtml(formatDate(payment.timestamp)) + ' · ' +
              escapeHtml(formatMoney(payment.amount)) + ' · ' + escapeHtml(payment.method) +
              (payment.reference ? ' · Ref: ' + escapeHtml(payment.reference) : '') + '</li>';
          }).join('') + '</ul>'
        : '<p class="payment-verification-empty">No individual payment transactions are recorded.</p>';

      var canReconcile = !matches && payments.length > 0 && totalCents > 0 && historyCents <= totalCents;
      var reconcileHtml = canReconcile
        ? '<button type="button" class="btn-verify-payment" data-act="reconcile-payment">Update order summary from these transactions</button>' +
          '<p class="payment-verification-empty">This changes only the order summary. It does not verify a bank or GCash receipt. Check the transaction details before confirming.</p>'
        : (!matches && historyCents > totalCents
          ? '<p class="payment-verification-empty">Transaction total exceeds the agreed order price. Resolve this manually before updating the summary.</p>' : '');
      target.innerHTML =
        '<div class="payment-verification ' + statusClass + '">' +
          '<strong>' + (matches ? 'Records match' : 'Needs review') + '</strong>' +
          '<p>' + statusText + '</p>' +
          '<div class="payment-verification-totals">' +
            '<span>Transaction history: <b>' + escapeHtml(formatMoney(historyCents / 100)) + '</b></span>' +
            '<span>Order summary says paid: <b>' + escapeHtml(formatMoney(summaryCents / 100)) + '</b></span>' +
            '<span>Agreed total: <b>' + escapeHtml(totalCents > 0 ? formatMoney(totalCents / 100) : 'Not set') + '</b></span>' +
            '<span>Balance from order summary: <b>' + escapeHtml(formatMoney(balanceCents / 100)) + '</b></span>' +
          '</div>' +
        '</div>' + reconcileHtml +
        '<strong class="payment-history-heading">Individual transactions</strong>' + listHtml;
    })
    .catch(function () {
      if (verifyButton) {
        verifyButton.disabled = false;
        verifyButton.textContent = 'Verify payment records';
      }
      target.textContent = 'Could not load payment records. No payment data was changed.';
    });
};

OrderBoard.prototype.markPaymentVerified = function (card) {
  var self = this;
  var orderId = card.dataset.orderId;
  var button = card.querySelector('[data-act="mark-payment-verified"]');
  var feedback = card.querySelector('.payment-verification-feedback');
  if (!button || button.disabled) return;

  if (!window.confirm(
    'Confirm that you checked the payment evidence for this order. The customer will see PAYMENT VERIFIED and receive one confirmation through the saved email or phone number. This notice will not be sent again for this order.'
  )) return;

  button.disabled = true;
  button.textContent = 'Verifying payment…';
  if (feedback) feedback.textContent = 'Saving verification and preparing the customer notice…';

  callApi('markPaymentVerified', {
    passcode: this.getPasscode(),
    orderId: orderId
  }).then(function (res) {
    if (!res || res.status !== 'ok') {
      button.disabled = false;
      button.textContent = 'Mark payment as verified';
      if (feedback) feedback.textContent = (res && res.message) || 'Payment could not be verified.';
      return;
    }

    var order = self.allOrders.find(function (item) { return orderKey(item) === orderId; });
    if (order) {
      order['Payment Verified'] = true;
      order['Payment Verified At'] = res.verifiedAt || new Date().toISOString();
      order['Payment Notice Status'] = res.notificationStatus || order['Payment Notice Status'] || '';
      order['Payment Notice Channel'] = res.notificationChannel || order['Payment Notice Channel'] || '';
    }

    var state = card.querySelector('.payment-verification-state');
    if (state) {
      state.className = 'payment-verification-state is-verified';
      state.textContent = 'PAYMENT VERIFIED';
    }

    button.textContent = res.alreadyVerified ? 'Already verified' : 'Payment verified';
    button.remove();
    var help = card.querySelector('.payment-verification-help');
    if (help) help.remove();

    if (feedback) {
      var noticeStatus = String(res.notificationStatus || 'Not sent');
      var noticeChannel = String(res.notificationChannel || 'None');
      var noticeMessage = res.notificationMessage || 'The customer can see the verification in order lookup.';
      feedback.textContent = 'Verified successfully. ' + noticeMessage +
        ' Notification status: ' + noticeStatus + ' (' + noticeChannel + ').';
    }
  }).catch(function () {
    button.disabled = false;
    button.textContent = 'Mark payment as verified';
    if (feedback) feedback.textContent = 'The response was not received. Refresh the order before trying again. The backend prevents repeat notices after a successful verification.';
  });
};

OrderBoard.prototype.reconcilePaymentSummary = function (card) {
  var self = this;
  var orderId = card.dataset.orderId;
  var button = card.querySelector('[data-act="reconcile-payment"]');
  var target = card.querySelector('.payment-history');
  if (!button || button.disabled) return;
  if (!window.confirm('Update this order’s Amount Paid and Payment Status using the sum of its recorded transactions? This will not add or delete transactions.')) return;
  button.disabled = true;
  button.textContent = 'Updating order summary…';
  callApi('reconcilePaymentSummary', {passcode:this.getPasscode(), orderId:orderId})
    .then(function (res) {
      if (!res || res.status !== 'ok') {
        button.disabled = false;
        button.textContent = 'Update order summary from these transactions';
        if (target) target.insertAdjacentHTML('afterbegin', '<p class="payment-verification-empty">' + escapeHtml((res && res.message) || 'Could not update the order summary.') + '</p>');
        return;
      }
      var order = self.allOrders.find(function (item) { return orderKey(item) === orderId; });
      if (order) {
        order['Amount Paid'] = res.paid;
        order['Payment Status'] = res.paymentStatus;
        order['Payment Method'] = res.method || order['Payment Method'] || '';
      }
      var paidLabel = card.querySelector('.payment-paid-summary');
      var balanceLabel = card.querySelector('.payment-balance-summary');
      var statusLabel = card.querySelector('.payment-status-summary');
      if (paidLabel) paidLabel.textContent = 'Paid after save: ' + formatMoney(res.paid);
      if (balanceLabel) balanceLabel.textContent = 'Balance after save: ' + formatMoney(res.balance);
      if (statusLabel) statusLabel.textContent = res.paymentStatus;
      if (typeof window.jtUpdateOwnerOverview === 'function') window.jtUpdateOwnerOverview(self.allOrders);
      self.loadPaymentHistory(card);
    })
    .catch(function () {
      button.disabled = false;
      button.textContent = 'Update order summary from these transactions';
      if (target) target.textContent = 'The server response was not received. Refresh and verify the order before retrying.';
    });
};

OrderBoard.prototype.showNotifyTag = function (card, isEmail, hasContact, notification, status) {
  const actionsRow = card.querySelector('.order-actions');
  const existing = actionsRow.querySelector('.notice-tag');
  if (existing) existing.remove();

  if (!hasContact) return;

  const result = notification || {};
  const statusLabel = status === 'Ongoing' ? 'Ongoing' : 'Done';
  const tag = document.createElement('span');
  tag.className = 'notice-tag' + (isEmail ? ' email' : '');

  if (!isEmail) {
    tag.textContent = 'Order marked ' + statusLabel + '. No email was queued because the contact is a phone number.';
  } else if (result.queued && result.alreadyQueued) {
    tag.textContent = statusLabel + ' notification was already queued or processed.';
  } else if (result.queued) {
    tag.textContent = statusLabel + ' notification queued. Delivery is not yet confirmed.';
  } else {
    tag.textContent = statusLabel + ' saved, but the email was not queued (' +
      String(result.reason || 'unknown reason') + '). Check EmailQueue.';
  }

  actionsRow.insertBefore(tag, actionsRow.firstChild);

  setTimeout(function () {
    if (tag.parentNode) tag.parentNode.removeChild(tag);
  }, 7000);
};

OrderBoard.prototype.renderPager = function (pageCount) {
  if (pageCount <= 1) {
    this.pagerEl.innerHTML = '';
    return;
  }

  const current = this.currentPage;
  let html = '<button' + (current === 1 ? ' disabled' : '') + ' data-page="' + (current - 1) + '">‹ Prev</button>';

  for (let page = 1; page <= pageCount; page++) {
    const farFromCurrent = pageCount > 7 && page > 2 && page < pageCount - 1 && Math.abs(page - current) > 1;
    if (farFromCurrent) {
      if (page === 3 || page === pageCount - 2) html += '<span>…</span>';
      continue;
    }
    html += '<button class="' + (page === current ? 'active' : '') + '" data-page="' + page + '">' + page + '</button>';
  }

  html += '<button' + (current === pageCount ? ' disabled' : '') + ' data-page="' + (current + 1) + '">Next ›</button>';
  this.pagerEl.innerHTML = html;

  const self = this;
  this.pagerEl.querySelectorAll('button[data-page]').forEach(function (button) {
    button.addEventListener('click', function () {
      self.currentPage = parseInt(button.dataset.page, 10);
      self.render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
};

/* ---------- Unread tracking ---------- */

OrderBoard.prototype.unreadFor = function (orderId) {
  return this.unread[orderId] || 0;
};

OrderBoard.prototype.updateCount = function () {
  const total = this.filteredOrders.length;
  const unreadTotal = Object.keys(this.unread).reduce(function (sum, id) { return sum + this.unread[id]; }.bind(this), 0);
  this.countEl.textContent = total + ' order' + (total !== 1 ? 's' : '') +
    (unreadTotal ? ' · ' + unreadTotal + ' unread messages' : '');
  jtSetUnread('orders', unreadTotal);
};

OrderBoard.prototype.updateBadges = function () {
  const self = this;
  this.listEl.querySelectorAll('.order').forEach(function (card) {
    const n = self.unreadFor(card.dataset.orderId);
    const badge = card.querySelector('.chat-badge');
    const pill = card.querySelector('.unread-pill');
    if (badge) { badge.textContent = n + ' new'; badge.classList.toggle('hidden', !n); }
    if (pill) { pill.textContent = ' ' + n + ' new'; pill.classList.toggle('hidden', !n); }
    card.classList.toggle('has-unread', n > 0);

    const players = self.rosterCounts[card.dataset.orderId] || 0;
    const box = card.querySelector('.roster-box');
    if (box) {
      box.classList.toggle('hidden', !players);
      box.querySelector('.roster-badge').textContent = players ? players + ' players' : '';
    }
  });
  this.updateCount();
};

OrderBoard.prototype.setUnread = function (orderId, n) {
  if (n) this.unread[orderId] = n; else delete this.unread[orderId];
  this.updateBadges();
};

OrderBoard.prototype.refreshUnread = function () {
  const self = this;
  return callApi('getUnreadCounts', { passcode: this.getPasscode() })
    .then(function (res) {
      if (!res || res.status !== 'ok') return false;
      const hadUnreadFilter = self.statusFilterEl.value === '__unread';
      self.unread = res.counts || {};
      self.rosterCounts = res.rosters || {};
      if (hadUnreadFilter) { self.applyFilters(); } else { self.updateBadges(); }
      // Keep any conversation the owner has open up to date.
      self.listEl.querySelectorAll('.chat-panel:not(.hidden)').forEach(function (panel) {
        const card = panel.closest('.order');
        if (card && self.unreadFor(card.dataset.orderId)) self.loadThread(card);
      });
      return true;
    })
    .catch(function () { return true; });
};

OrderBoard.prototype.refreshOrders = function () {
  const self = this;

  // Do not overwrite unsaved edits or collapse an open conversation.
  if (this.listEl.querySelector('.order[data-dirty="1"]')) return Promise.resolve(false);
  if (this.listEl.querySelector('.chat-panel:not(.hidden), .roster-panel:not(.hidden)')) return Promise.resolve(false);

  const page = this.currentPage;
  return callApi('getOrders', { passcode: this.getPasscode() })
    .then(function (res) {
      if (!res || res.status !== 'ok' || !Array.isArray(res.orders)) return false;
      self.allOrders = res.orders;
      self.lastOrderRefresh = Date.now();
      if (typeof window.jtUpdateOwnerOverview === 'function') window.jtUpdateOwnerOverview(self.allOrders);
      self.applyFilters();
      self.currentPage = Math.min(page, Math.max(1, Math.ceil(self.filteredOrders.length / ORDERS_PER_PAGE)));
      self.render();
      return true;
    })
    .catch(function () { return false; });
};

OrderBoard.prototype.startPolling = function () {
  const self = this;
  if (this.pollTimer) return;
  this.pollTimer = setInterval(function () {
    if (document.hidden) return;
    self.refreshUnread().then(function (ok) {
      if (ok === false) { clearInterval(self.pollTimer); self.pollTimer = null; return; }
      if (Date.now() - self.lastOrderRefresh >= 60000) self.refreshOrders();
    });
  }, 30000);
};

/* ---------- Messages ---------- */

OrderBoard.prototype.toggleChat = function (card) {
  const panel = card.querySelector('.chat-panel');
  const toggle = card.querySelector('.chat-toggle');
  const open = panel.classList.toggle('hidden') === false;
  toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) {
    this.loadThread(card);
    card.querySelector('.chat-input').focus();
  }
};

OrderBoard.prototype.loadThread = function (card) {
  const self = this;
  const orderId = card.dataset.orderId;
  const thread = card.querySelector('.chat-thread');
  if (!thread.dataset.loaded) thread.innerHTML = '<div class="chat-empty">Loading…</div>';

  return callApi('ownerGetMessages', { passcode: this.getPasscode(), orderId: orderId })
    .then(function (res) {
      if (!res || res.status !== 'ok') {
        thread.innerHTML = '<div class="chat-empty">' + escapeHtml((res && res.message) || 'Could not load messages.') + '</div>';
        return;
      }
      const atBottom = !thread.dataset.loaded ||
        thread.scrollHeight - thread.scrollTop - thread.clientHeight < 40;
      thread.innerHTML = renderThread(res.messages, 'owner');
      thread.dataset.loaded = '1';
      if (atBottom) thread.scrollTop = thread.scrollHeight;
      self.setUnread(orderId, 0);
    })
    .catch(function () {
      thread.innerHTML = '<div class="chat-empty">Connection error. Try again.</div>';
    });
};

OrderBoard.prototype.sendChat = function (card) {
  const self = this;
  const input = card.querySelector('.chat-input');
  const btn = card.querySelector('.chat-send');
  const errorEl = card.querySelector('.chat-error');
  const text = input.value.trim();

  errorEl.textContent = '';
  if (!text || btn.disabled) return;

  btn.disabled = true;
  btn.textContent = 'Sending…';

  callApi('ownerSendMessage', { passcode: this.getPasscode(), orderId: card.dataset.orderId, text: text })
    .then(function (res) {
      btn.disabled = false;
      btn.textContent = 'Send';
      if (!res || res.status !== 'ok') {
        errorEl.textContent = (res && res.message) || 'Could not send.';
        return;
      }
      input.value = '';
      self.loadThread(card);
    })
    .catch(function () {
      btn.disabled = false;
      btn.textContent = 'Send';
      errorEl.textContent = 'We could not confirm whether your message was sent. Refresh the conversation before sending it again.';
    });
};

/* ---------- Design previews ---------- */

OrderBoard.prototype.fetchDesign = function (orderId, thumb) {
  const self = this;
  const key = orderId + (thumb ? ':t' : ':f');
  if (!this.designCache[key]) {
    this.designCache[key] = callApi('getDesignImage',
      { passcode: this.getPasscode(), orderId: orderId, thumb: !!thumb }, 60000)
      .then(function (res) {
        if (!res || res.status !== 'ok') {
          delete self.designCache[key];
          return {
            status: 'error',
            message: (res && res.message) || 'The design service did not return a file.'
          };
        }

        const mimeType = String(res.mimeType || '').trim().toLowerCase();
        const data = typeof res.data === 'string' ? res.data.replace(/\s+/g, '') : '';
        const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
        if (allowedTypes.indexOf(mimeType) === -1 || (!data && !(thumb && mimeType === 'application/pdf'))) {
          delete self.designCache[key];
          return {
            status: 'error',
            message: 'The design service returned an incomplete or unsupported preview.'
          };
        }
        return Object.assign({}, res, { mimeType: mimeType, data: data });
      })
      .catch(function (error) {
        delete self.designCache[key];
        return {
          status: 'error',
          message: error && error.message ? error.message : 'Could not reach the design service.'
        };
      });
  }
  return this.designCache[key];
};

OrderBoard.prototype.loadThumbs = function () {
  const self = this;
  const queue = Array.prototype.slice.call(this.listEl.querySelectorAll('.design-preview'));

  function showUnavailable(el, message) {
    if (!el || !el.isConnected) return;
    const image = el.querySelector('img[data-object-url]');
    if (image && image.dataset.objectUrl) URL.revokeObjectURL(image.dataset.objectUrl);
    el.textContent = 'Preview unavailable';
    el.title = message || 'The design preview could not be loaded.';
    el.classList.add('design-preview-error');
  }

  function next() {
    const el = queue.shift();
    if (!el) return;
    const card = el.closest('.order');
    const orderId = el.dataset.orderId || (card && card.dataset.orderId) || '';
    if (!orderId) {
      showUnavailable(el, 'This order is missing its order ID.');
      next();
      return;
    }

    self.fetchDesign(orderId, true).then(function (res) {
      if (!el.isConnected) return;
      if (!res || res.status !== 'ok') {
        showUnavailable(el, (res && res.message) || 'The design preview could not be loaded.');
        return;
      }

      if (res.mimeType.indexOf('image/') === 0) {
        try {
          const objectUrl = base64ToBlobUrl(res.data, res.mimeType);
          const img = new Image();
          img.alt = 'Customer-submitted design';
          img.dataset.objectUrl = objectUrl;
          img.onerror = function () {
            URL.revokeObjectURL(objectUrl);
            showUnavailable(el, 'The file was retrieved, but the browser could not display this image.');
          };
          img.onload = function () {
            if (!el.isConnected) URL.revokeObjectURL(objectUrl);
            else {
              el.title = 'View the customer-submitted design';
              el.classList.remove('design-preview-error');
            }
          };
          el.textContent = '';
          el.appendChild(img);
          img.src = objectUrl;
        } catch (error) {
          showUnavailable(el, error && error.message ? error.message : 'The image data could not be displayed.');
        }
      } else if (res.mimeType === 'application/pdf') {
        el.textContent = 'Open PDF';
        el.title = 'Open the customer-submitted PDF design';
        el.classList.remove('design-preview-error');
      } else {
        showUnavailable(el, 'This design file type cannot be previewed.');
      }
    }).catch(function (error) {
      showUnavailable(el, error && error.message ? error.message : 'The design preview could not be loaded.');
    }).then(next, next);
  }

  next();
  next(); // Load at most two previews at a time.
};

function base64ToBlobUrl(base64, mimeType) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}

function releaseLightboxUrl(box) {
  if (!box || !box.currentObjectUrl) return;
  const objectUrl = box.currentObjectUrl;
  box.currentObjectUrl = '';
  // Keep the URL valid briefly so a just-opened PDF or download can finish.
  window.setTimeout(function () {
    URL.revokeObjectURL(objectUrl);
  }, 60000);
}

function getLightbox() {
  let box = document.getElementById('lightbox');
  if (box) return box;
  box = document.createElement('div');
  box.id = 'lightbox';
  box.className = 'lightbox hidden';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'lightbox-title');
  box.setAttribute('tabindex', '-1');
  box.innerHTML = '<div class="lightbox-inner">' +
    '<button type="button" class="lightbox-close" aria-label="Close design preview">Close</button>' +
    '<h2 id="lightbox-title" class="sr-only">Customer design preview</h2>' +
    '<div class="lightbox-body" aria-live="polite"></div></div>';
  document.body.appendChild(box);

  function closeLightbox() {
    releaseLightboxUrl(box);
    box.classList.add('hidden');
    const previous = box.returnFocus;
    if (previous && document.contains(previous) && typeof previous.focus === 'function') previous.focus();
  }
  box.closeLightbox = closeLightbox;
  box.addEventListener('click', function (event) {
    if (event.target === box || event.target.classList.contains('lightbox-close')) closeLightbox();
  });
  document.addEventListener('keydown', function (event) {
    if (box.classList.contains('hidden')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeLightbox();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.prototype.slice.call(
      box.querySelectorAll('button:not([disabled]), a[href], iframe, [tabindex]:not([tabindex="-1"])')
    ).filter(function (el) { return !el.closest('.hidden'); });
    if (!focusable.length) {
      event.preventDefault();
      box.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !box.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  return box;
}

OrderBoard.prototype.openDesign = function (orderId) {
  const box = getLightbox();
  releaseLightboxUrl(box);
  const body = box.querySelector('.lightbox-body');
  box.returnFocus = document.activeElement;
  body.textContent = 'Loading design…';
  box.classList.remove('hidden');
  box.querySelector('.lightbox-close').focus();

  this.fetchDesign(orderId, false).then(function (res) {
    if (!res || res.status !== 'ok') {
      body.textContent = (res && res.message) || 'Could not load the design file. Please try again.';
      return;
    }
    try {
      const url = base64ToBlobUrl(res.data, res.mimeType);
      box.currentObjectUrl = url;
      body.textContent = '';
      if (res.mimeType.indexOf('image/') === 0) {
        const img = new Image();
        img.alt = 'Customer-submitted design';
        img.src = url;
        body.appendChild(img);
      }
      const link = document.createElement('a');
      link.className = 'btn btn-outline';
      link.href = url;
      link.textContent = res.mimeType.indexOf('image/') === 0 ? 'Download image' : 'Open PDF';
      if (res.mimeType.indexOf('image/') === 0) link.download = res.name || 'design';
      else link.target = '_blank';
      link.rel = 'noopener';
      body.appendChild(link);
    } catch (error) {
      body.textContent = error && error.message ? error.message : 'The design file could not be opened.';
    }
  }).catch(function (error) {
    body.textContent = error && error.message ? error.message : 'Could not load the design file. Please try again.';
  });
};

/* ---------- Team roster ---------- */

function renderRosterTable(players) {
  const counts = {};
  players.forEach(function (p) { counts[p.size] = (counts[p.size] || 0) + 1; });

  const rows = players.map(function (p, i) {
    return '<tr><td>' + (i + 1) + '</td><td>' + escapeHtml(p.name || '—') + '</td>' +
      '<td>' + escapeHtml(p.number || '—') + '</td><td>' + escapeHtml(sizeLabel(p.size)) + '</td></tr>';
  }).join('');

  return '<div class="roster-summary-line"><strong>' + players.length + ' player' + (players.length !== 1 ? 's' : '') +
      '</strong> · ' + escapeHtml(sizeSummary(counts, ' · ')) + '</div>' +
    '<div class="table-wrap"><table class="roster-table"><thead><tr>' +
      '<th>#</th><th>Name</th><th>No.</th><th>Size</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
    '<button type="button" class="btn btn-outline btn-small" data-act="roster-csv">Download roster CSV</button>';
}

OrderBoard.prototype.toggleRoster = function (card) {
  const self = this;
  const orderId = card.dataset.orderId;
  const panel = card.querySelector('.roster-panel');
  const toggle = card.querySelector('.roster-toggle');
  const open = panel.classList.toggle('hidden') === false;
  toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (!open || panel.dataset.loaded) return;

  panel.textContent = 'Loading roster…';
  callApi('getRoster', { passcode: this.getPasscode(), orderId: orderId })
    .then(function (res) {
      if (!res || res.status !== 'ok') {
        panel.textContent = (res && res.message) || 'Could not load the roster.';
        return;
      }
      self.rosters[orderId] = res.players;
      panel.dataset.loaded = '1';
      panel.innerHTML = renderRosterTable(res.players);
    })
    .catch(function () { panel.textContent = 'Connection error. Try again.'; });
};

OrderBoard.prototype.downloadRosterCsv = function (card) {
  const orderId = card.dataset.orderId;
  const players = this.rosters[orderId] || [];

  function cell(value) {
    let text = String(value == null ? '' : value);
    if (/^[=+\-@]/.test(text)) text = "'" + text; // stop spreadsheet formulas
    return '"' + text.replace(/"/g, '""') + '"';
  }

  const lines = ['Player,Name,Number,Size'].concat(players.map(function (p, i) {
    return [i + 1, cell(p.name), cell(p.number), cell(p.size)].join(',');
  }));

  const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'roster-' + orderId + '.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
};
