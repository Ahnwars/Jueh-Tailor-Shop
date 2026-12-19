function formatPaymentMoney(value) {
  return '₱' + (Number(value) || 0).toLocaleString('en-PH', {minimumFractionDigits:2, maximumFractionDigits:2});
}

/*
 * lookup.js
 * Behaviour for lookup.html — order status check + Order ID recovery.
 */

document.addEventListener('DOMContentLoaded', function () {
  var orderIdInput = document.getElementById('order-id');
  var contactInput = document.getElementById('contact');
  var checkBtn     = document.getElementById('check-btn');
  var errorEl      = document.getElementById('lookup-error');
  var result       = document.getElementById('result');
  var badgeWrap    = document.getElementById('badge-wrap');
  var detailGrid   = document.getElementById('detail-grid');
  var noteBox      = document.getElementById('note-box');
  var noteText     = document.getElementById('note-text');
  var copyBtn      = document.getElementById('copy-btn');

  var forgotToggle  = document.getElementById('forgot-toggle');
  var recoverCard   = document.getElementById('recover-card');
  var recoverName   = document.getElementById('recover-name');
  var recoverContact = document.getElementById('recover-contact');
  var recoverBtn    = document.getElementById('recover-btn');
  var recoverError  = document.getElementById('recover-error');
  var recoverResults = document.getElementById('recover-results');

  var lastOrderId = '';
  var lastContact = '';

  var chatThread = document.getElementById('chat-thread');
  var chatInput  = document.getElementById('chat-input');
  var chatSend   = document.getElementById('chat-send');
  var chatError  = document.getElementById('chat-error');
  var chatTimer  = null;
  var statusTimer = null;

  /* ── messaging ── */

  function loadChat() {
    if (!lastOrderId) return;
    callApi('customerGetMessages', { orderId: lastOrderId, contact: lastContact })
      .then(function (res) {
        if (!res || res.status !== 'ok') return;
        var atBottom = !chatThread.dataset.loaded ||
          chatThread.scrollHeight - chatThread.scrollTop - chatThread.clientHeight < 40;
        chatThread.innerHTML = renderThread(res.messages, 'customer');
        chatThread.dataset.loaded = '1';
        if (atBottom) chatThread.scrollTop = chatThread.scrollHeight;
      })
      .catch(function () {});
  }

  function startChat() {
    chatThread.innerHTML = '';
    delete chatThread.dataset.loaded;
    chatError.textContent = '';
    loadChat();
    clearInterval(chatTimer);
    chatTimer = setInterval(function () {
      if (!document.hidden) loadChat();
    }, 20000);
    clearInterval(statusTimer);
    statusTimer = setInterval(function () {
      if (!document.hidden) refreshOrderStatus();
    }, 30000);
  }

  function refreshOrderStatus() {
    if (!lastOrderId || !lastContact) return;
    callApi('lookupOrder', { orderId: lastOrderId, contact: lastContact })
      .then(function (res) {
        if (!res || res.status !== 'ok' || lastOrderId !== res.order['OrderID']) return;
        var status = res.order['Status'] || 'New';
        var badgeClass = status === 'Ongoing' ? 'ongoing' : status === 'Done' ? 'done' : '';
        badgeWrap.innerHTML = '<span class="badge ' + badgeClass + '">' + escapeHtml(status) + '</span>';
        var statusExplainer = document.getElementById('status-explainer');
        if (statusExplainer) statusExplainer.textContent = statusDescription(status);
        if (res.order['Owner Note']) {
          noteBox.classList.remove('hidden');
          noteText.textContent = res.order['Owner Note'];
        } else {
          noteBox.classList.add('hidden');
          noteText.textContent = '';
        }
        var paymentSummary = document.getElementById('payment-summary-text');
        if (paymentSummary) {
          var total = Number(res.order['Agreed Total']) || 0;
          var paid = Number(res.order['Amount Paid']) || 0;
          paymentSummary.textContent = total > 0
            ? 'Agreed total: ' + formatPaymentMoney(total) + ' · Paid: ' + formatPaymentMoney(paid) +
              ' · Balance: ' + formatPaymentMoney(Math.max(0, total - paid)) +
              ' · Payment status: ' + (res.order['Payment Status'] || 'Unpaid')
            : 'The shop has not entered a confirmed quotation yet. No payment is due through this website.';
        }
      })
      .catch(function () {});
  }

  function sendChat() {
    var text = chatInput.value.trim();
    chatError.textContent = '';
    if (!text || chatSend.disabled) return;

    chatSend.disabled = true;
    chatSend.textContent = 'Sending…';

    callApi('customerSendMessage', { orderId: lastOrderId, contact: lastContact, text: text })
      .then(function (res) {
        chatSend.disabled = false;
        chatSend.textContent = 'Send';
        if (!res || res.status !== 'ok') {
          chatError.textContent = (res && res.message) || 'Could not send your message.';
          return;
        }
        chatInput.value = '';
        loadChat();
      })
      .catch(function () {
        chatSend.disabled = false;
        chatSend.textContent = 'Send';
        chatError.textContent = 'We could not confirm whether your message was sent. Check the conversation before sending it again.';
      });
  }

  chatSend.addEventListener('click', sendChat);
  chatInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); }
  });

  /* ── helpers ── */

  function statusDescription(status) {
    if (status === 'New') return 'Your request has been received and is awaiting review or confirmation by the shop.';
    if (status === 'Ongoing') return 'Your order has been accepted and is being worked on.';
    if (status === 'Done') return 'The shop has marked this order complete. Contact the shop to arrange the agreed handover.';
    return 'The shop has not provided a status description for this order yet.';
  }

  function detailRow(label, value) {
    return '<div><dt class="label">' + escapeHtml(label) + '</dt>' +
           '<dd>' + escapeHtml(value || '—') + '</dd></div>';
  }

  /* ── main lookup ── */

  function runLookup() {
    var orderId = orderIdInput.value.trim();
    var contact = contactInput.value.trim();

    errorEl.textContent = '';
    result.classList.remove('show');

    if (!orderId || !contact) {
      errorEl.textContent = 'Please enter both fields.';
      return;
    }

    checkBtn.disabled = true;
    checkBtn.textContent = 'Checking…';

    var isEmail = contact.indexOf('@') !== -1;
    var contactToSend = isEmail ? contact : contact.replace(/[\s\-().]/g, '');

    callApi('lookupOrder', { orderId: orderId, contact: contactToSend })
      .then(function (res) {
        checkBtn.disabled = false;
        checkBtn.textContent = 'Check Status';

        if (!res || res.status !== 'ok') {
          errorEl.textContent = (res && res.message) || 'Order not found.';
          return;
        }

        var order = res.order;
        lastOrderId = orderId;
        lastContact = contactToSend;

        var status = order['Status'] || 'New';
        var badgeClass = status === 'Ongoing' ? 'ongoing' : status === 'Done' ? 'done' : '';
        badgeWrap.innerHTML = '<span class="badge ' + badgeClass + '">' + escapeHtml(status) + '</span>';
        var statusExplainer = document.getElementById('status-explainer');
        if (statusExplainer) statusExplainer.textContent = statusDescription(status);

        detailGrid.innerHTML =
          detailRow('Item',       order['Item Type']) +
          detailRow('Quantity',   String(order['Quantity'] || '—')) +
          detailRow('Ordered on', formatDate(order['Timestamp'])) +
          detailRow('Needed by',  formatDay(order['Needed By']));
        var paymentSummary = document.getElementById('payment-summary-text');
        if (paymentSummary) {
          var agreedTotal = Number(order['Agreed Total']) || 0;
          var amountPaid = Number(order['Amount Paid']) || 0;
          var balance = Math.max(0, agreedTotal - amountPaid);
          if (agreedTotal > 0) {
            paymentSummary.textContent = 'Agreed total: ' + formatPaymentMoney(agreedTotal) +
              ' · Paid: ' + formatPaymentMoney(amountPaid) +
              ' · Balance: ' + formatPaymentMoney(balance) +
              ' · Payment status: ' + (order['Payment Status'] || 'Unpaid');
          } else {
            paymentSummary.textContent = 'The shop has not entered a confirmed quotation yet. No payment is due through this website.';
          }
        }

        if (order['Owner Note']) {
          noteBox.classList.remove('hidden');
          noteText.textContent = order['Owner Note'];
        } else {
          noteBox.classList.add('hidden');
        }

        copyBtn.textContent = 'Copy Order ID';
        copyBtn.classList.remove('copied');
        result.classList.add('show');
        startChat();
      })
      .catch(function () {
        checkBtn.disabled = false;
        checkBtn.textContent = 'Check Status';
        errorEl.textContent = 'Could not reach the order system. Check your connection and try again.';
      });
  }

  checkBtn.addEventListener('click', runLookup);
  orderIdInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') runLookup(); });
  contactInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') runLookup(); });

  /* ── copy button ── */

  copyBtn.addEventListener('click', function () {
    if (!lastOrderId) return;

    function showCopied() {
      copyBtn.textContent = '✓ Copied!';
      copyBtn.classList.add('copied');
      setTimeout(function () {
        copyBtn.textContent = 'Copy Order ID';
        copyBtn.classList.remove('copied');
      }, 2000);
    }

    if (navigator.clipboard) {
      navigator.clipboard.writeText(lastOrderId).then(showCopied).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }

    function fallbackCopy() {
      var textarea = document.createElement('textarea');
      textarea.value = lastOrderId;
      textarea.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(textarea);
      textarea.select();
      var copied = false;
      try { copied = document.execCommand('copy'); } catch (ignore) {}
      document.body.removeChild(textarea);
      if (copied) showCopied();
      else copyBtn.textContent = 'Copy failed — select ID manually';
    }
  });

  /* ── forgot Order ID toggle ── */

  forgotToggle.addEventListener('click', function () {
    var hidden = recoverCard.classList.toggle('hidden');
    forgotToggle.textContent = hidden ? 'Forgot your Order ID?' : 'Hide recovery form';
    if (!hidden) recoverName.focus();
  });

  /* ── Order ID recovery ── */

  recoverBtn.addEventListener('click', function () {
    var name    = recoverName.value.trim();
    var contact = recoverContact.value.trim();

    recoverError.textContent = '';
    recoverResults.classList.add('hidden');
    recoverResults.innerHTML = '';

    var nameErr    = document.getElementById('recover-name-error');
    var contactErr = document.getElementById('recover-contact-error');
    if (nameErr)    nameErr.textContent = '';
    if (contactErr) contactErr.textContent = '';

    var valid = true;
    if (!name)    { if (nameErr)    nameErr.textContent    = 'Required.'; valid = false; }
    if (!contact) { if (contactErr) contactErr.textContent = 'Required.'; valid = false; }
    if (!valid) return;

    recoverBtn.disabled = true;
    recoverBtn.textContent = 'Searching…';

    var isEmail = contact.indexOf('@') !== -1;
    var contactToSend = isEmail ? contact : contact.replace(/[\s\-().]/g, '');

    callApi('recoverOrderId', { name: name, contact: contactToSend })
      .then(function (res) {
        recoverBtn.disabled = false;
        recoverBtn.textContent = 'Find My Orders';

        if (!res || res.status !== 'ok') {
          recoverError.textContent = (res && res.message) || 'No orders found.';
          return;
        }

        var orders = res.orders || [];
        if (!orders.length) {
          recoverError.textContent = 'No orders found for that name and contact.';
          return;
        }

        var html = '<p class="recover-hint">Click an order to fill in the form above:</p>';
        orders.forEach(function (o) {
          var statusClass = o.status === 'Ongoing' ? 'ongoing' : o.status === 'Done' ? 'done' : '';
          html +=
            '<div class="recover-row" role="button" tabindex="0" data-id="' + escapeHtml(o.orderId) + '" aria-label="Select order ' + escapeHtml(o.orderId) + '">' +
              '<span class="recover-id">'   + escapeHtml(o.orderId)  + '</span>' +
              '<span class="recover-item">' + escapeHtml(o.itemType) + '</span>' +
              '<span class="recover-date">' + escapeHtml(formatDate(o.timestamp)) + '</span>' +
              '<span class="badge ' + statusClass + '">' + escapeHtml(o.status) + '</span>' +
            '</div>';
        });

        recoverResults.innerHTML = html;
        recoverResults.classList.remove('hidden');

        recoverResults.querySelectorAll('.recover-row').forEach(function (row) {
          function selectRecoveredOrder() {
            orderIdInput.value = row.dataset.id;
            contactInput.value = contact;
            recoverCard.classList.add('hidden');
            forgotToggle.textContent = 'Forgot your Order ID?';
            window.scrollTo({ top: 0, behavior: 'smooth' });
            setTimeout(runLookup, 200);
          }
          row.addEventListener('click', selectRecoveredOrder);
          row.addEventListener('keydown', function (event) {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              selectRecoveredOrder();
            }
          });
        });
      })
      .catch(function () {
        recoverBtn.disabled = false;
        recoverBtn.textContent = 'Find My Orders';
        recoverError.textContent = 'Connection error. Try again.';
      });
  });

  recoverName.addEventListener('keydown',    function (e) { if (e.key === 'Enter') recoverBtn.click(); });
  recoverContact.addEventListener('keydown', function (e) { if (e.key === 'Enter') recoverBtn.click(); });

  /* ── auto-fill from URL params (redirect after order) ── */

  var pendingLookup = null;
  try {
    var storedLookup = sessionStorage.getItem('jt_pending_lookup');
    if (storedLookup) {
      pendingLookup = JSON.parse(storedLookup);
      sessionStorage.removeItem('jt_pending_lookup');
    }
  } catch (ignore) {}

  // Support older links, then immediately remove contact details from the URL.
  var params = new URLSearchParams(window.location.search);
  var prefilledId = (pendingLookup && pendingLookup.orderId) || params.get('orderId');
  var prefilledContact = (pendingLookup && pendingLookup.contact) || params.get('contact');
  if (window.location.search) {
    window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
  }

  if (prefilledId) orderIdInput.value = prefilledId;
  if (prefilledContact) contactInput.value = prefilledContact;
  if (prefilledId && prefilledContact) setTimeout(runLookup, 300);
});
