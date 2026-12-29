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
  var customerDesign = document.getElementById('customer-design');
  var customerDesignPreview = document.getElementById('customer-design-preview');
  var customerDesignObjectUrl = '';
  var noteBox      = document.getElementById('note-box');
  var noteText     = document.getElementById('note-text');
  var copyBtn      = document.getElementById('copy-btn');
  var onlinePaymentActions = document.getElementById('online-payment-actions');
  var payOnlineBtn = document.getElementById('pay-online-btn');
  var onlinePaymentFeedback = document.getElementById('online-payment-feedback');
  var paymentReturnStatus = document.getElementById('payment-return-status');
  var paymentReturnKind = '';

  var forgotToggle  = document.getElementById('forgot-toggle');
  var recoverCard   = document.getElementById('recover-card');
  var recoveryForm  = document.getElementById('recovery-form');
  var recoverName   = document.getElementById('recover-name');
  var recoverContact = document.getElementById('recover-contact');
  var recoverReplyContact = document.getElementById('recover-reply-contact');
  var recoverOrderDetails = document.getElementById('recover-order-details');
  var recoverApproxDate = document.getElementById('recover-approx-date');
  var recoverBtn    = document.getElementById('recover-btn');
  var recoverError  = document.getElementById('recover-error');
  var recoverFeedback = document.getElementById('recover-feedback');

  var lastOrderId = '';
  var lastContact = '';
  var currentPaymentOrder = null;
  var onlinePaymentAvailable = false;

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
        detailGrid.innerHTML =
          detailRow('Item', res.order['Item Type']) +
          detailRow('Quantity', String(res.order['Quantity'] || '—')) +
          detailRow('Ordered on', formatDate(res.order['Timestamp'])) +
          detailRow('Requested by', formatDay(res.order['Needed By'])) +
          detailRow('Confirmed deadline', res.order['Confirmed Deadline'] ? formatDay(res.order['Confirmed Deadline']) : 'Not yet confirmed');
        updateCustomerPayment(res.order);
        if (res.order['Owner Note']) {
          noteBox.classList.remove('hidden');
          noteText.textContent = res.order['Owner Note'];
        } else {
          noteBox.classList.add('hidden');
          noteText.textContent = '';
        }
        updateCustomerPayment(res.order);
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

  function resetCustomerDesignPreview() {
    if (customerDesignObjectUrl) {
      URL.revokeObjectURL(customerDesignObjectUrl);
      customerDesignObjectUrl = '';
    }
    if (customerDesignPreview) customerDesignPreview.textContent = '';
    if (customerDesign) customerDesign.classList.add('hidden');
  }

  function customerDesignBlobUrl(base64, mimeType) {
    var binary = atob(base64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
  }

  function loadCustomerDesign(orderId, contact) {
    if (!customerDesign || !customerDesignPreview) return;
    customerDesign.classList.remove('hidden');
    customerDesignPreview.textContent = 'Loading your submitted design…';

    callApi('getCustomerDesign', { orderId: orderId, contact: contact }, 60000)
      .then(function (res) {
        if (lastOrderId !== orderId) return;

        if (!res || res.status !== 'ok') {
          customerDesignPreview.textContent =
            (res && res.message) || 'The design preview could not be loaded. Refresh the page and try again.';
          return;
        }
        if (res.hasFile === false) {
          customerDesignPreview.textContent = 'No design file was attached to this order.';
          return;
        }

        var allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
        if (!res.data || allowedTypes.indexOf(res.mimeType) === -1) {
          customerDesignPreview.textContent = 'The attached file is not available for preview.';
          return;
        }

        customerDesignObjectUrl = customerDesignBlobUrl(res.data, res.mimeType);
        customerDesignPreview.textContent = '';

        if (res.mimeType.indexOf('image/') === 0) {
          var image = new Image();
          image.className = 'customer-design-image';
          image.alt = 'Design attached to your order';
          image.src = customerDesignObjectUrl;
          customerDesignPreview.appendChild(image);
        } else {
          var pdf = document.createElement('iframe');
          pdf.className = 'customer-design-pdf';
          pdf.title = 'PDF design attached to your order';
          pdf.src = customerDesignObjectUrl;
          customerDesignPreview.appendChild(pdf);
        }

        var actions = document.createElement('div');
        actions.className = 'customer-design-actions';
        var fileLink = document.createElement('a');
        fileLink.className = 'btn btn-line';
        fileLink.href = customerDesignObjectUrl;
        fileLink.textContent = res.mimeType === 'application/pdf' ? 'Open PDF' : 'Download design';
        if (res.mimeType === 'application/pdf') {
          fileLink.target = '_blank';
          fileLink.rel = 'noopener';
        } else {
          fileLink.download = res.name || 'customer-design';
        }
        actions.appendChild(fileLink);

        var fileName = document.createElement('span');
        fileName.className = 'customer-design-filename';
        fileName.textContent = res.name || 'Attached design';
        actions.appendChild(fileName);
        customerDesignPreview.appendChild(actions);
      })
      .catch(function () {
        if (lastOrderId === orderId) {
          customerDesignPreview.textContent = 'Could not reach the design service. Refresh the page and try again.';
        }
      });
  }

  function loadOnlinePaymentAvailability() {
    var apiBase = window.JT_PAYMENT_API_BASE || '';
    if (!apiBase) return Promise.resolve(false);
    return fetch(apiBase + '/api/payments/availability', {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      headers: { 'Accept': 'application/json' }
    }).then(function (response) {
      return response.json().catch(function () { return {}; });
    }).then(function (data) {
      onlinePaymentAvailable = !!(data && data.status === 'ok' && data.available === true &&
        Array.isArray(data.methods) && data.methods.indexOf('GCash') !== -1 && data.methods.indexOf('Maya') !== -1);
      if (currentPaymentOrder) updateCustomerPayment(currentPaymentOrder);
      return onlinePaymentAvailable;
    }).catch(function () {
      onlinePaymentAvailable = false;
      if (currentPaymentOrder) updateCustomerPayment(currentPaymentOrder);
      return false;
    });
  }

  function startOnlinePayment() {
    if (!payOnlineBtn || payOnlineBtn.disabled || !lastOrderId || !lastContact || !onlinePaymentAvailable) return;
    var apiBase = window.JT_PAYMENT_API_BASE || '';
    if (!apiBase) return;
    payOnlineBtn.disabled = true;
    payOnlineBtn.textContent = 'Preparing secure checkout…';
    if (onlinePaymentFeedback) onlinePaymentFeedback.textContent = '';

    fetch(apiBase + '/api/payments/checkout', {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ orderId: lastOrderId, contact: lastContact })
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        return { ok: response.ok, data: data };
      });
    }).then(function (result) {
      var data = result.data || {};
      var checkoutUrl = String(data.checkoutUrl || '');
      var parsed;
      try { parsed = new URL(checkoutUrl); } catch (ignore) { parsed = null; }
      if (!result.ok || data.status !== 'ok' || !parsed ||
          parsed.protocol !== 'https:' || parsed.hostname !== 'checkout.paymongo.com') {
        throw new Error(data.message || 'Secure checkout could not be created. No payment was taken.');
      }
      try {
        sessionStorage.setItem('jt_pending_payment_lookup', JSON.stringify({
          orderId: lastOrderId,
          contact: lastContact
        }));
      } catch (ignoreStorage) {}
      window.location.assign(checkoutUrl);
    }).catch(function (error) {
      payOnlineBtn.disabled = false;
      payOnlineBtn.textContent = 'Pay remaining balance with GCash or Maya';
      if (onlinePaymentFeedback) {
        onlinePaymentFeedback.textContent = (error && error.message) ||
          'Could not connect to secure checkout. No payment was confirmed.';
      }
    });
  }

  if (payOnlineBtn) payOnlineBtn.addEventListener('click', startOnlinePayment);
  loadOnlinePaymentAvailability();

  function updateCustomerPayment(order) {
    currentPaymentOrder = order;
    var stateBox = document.getElementById('payment-state');
    var stateTitle = document.getElementById('payment-state-title');
    var stateDetail = document.getElementById('payment-state-detail');
    var summary = document.getElementById('payment-summary-text');
    var verifiedBanner = document.getElementById('payment-verification-banner');
    var verifiedDetail = document.getElementById('payment-verification-detail');
    var totalCents = Math.max(0, Math.round((Number(order['Agreed Total']) || 0) * 100));
    var paidCents = Math.max(0, Math.round((Number(order['Amount Paid']) || 0) * 100));
    var balanceCents = Math.max(0, totalCents - paidCents);
    var total = totalCents / 100;
    var paid = paidCents / 100;
    var balance = balanceCents / 100;
    var status = String(order['Payment Status'] || 'Unpaid');
    var isPaymentVerified = order['Payment Verified'] === true ||
      String(order['Payment Verified'] || '').toLowerCase() === 'true';

    if (verifiedBanner) {
      if (isPaymentVerified) {
        verifiedBanner.classList.remove('hidden');
        if (verifiedDetail) {
          var verifiedAt = order['Payment Verified At']
            ? ' on ' + formatDate(order['Payment Verified At'])
            : '';
          verifiedDetail.textContent = 'Jueh Tailoring has reviewed and verified the recorded payment' +
            verifiedAt + '. This confirmation is separate from whether the order is paid in full.';
        }
      } else {
        verifiedBanner.classList.add('hidden');
        if (verifiedDetail) verifiedDetail.textContent = '';
      }
    }

    if (stateBox && stateTitle && stateDetail) {
      stateBox.classList.remove('hidden', 'is-paid', 'is-partial', 'is-pending');
      if (totalCents <= 0) {
        stateBox.classList.add('is-pending');
        stateTitle.textContent = 'Quotation pending';
        stateDetail.textContent = 'The shop has not entered a confirmed quotation yet.';
      } else if (balanceCents === 0 && paidCents >= totalCents) {
        stateBox.classList.add('is-paid');
        stateTitle.textContent = 'PAID IN FULL';
        stateDetail.textContent = 'Jueh Tailoring has recorded the full agreed amount as paid.';
      } else if (paidCents > 0) {
        stateBox.classList.add('is-partial');
        stateTitle.textContent = 'Partially paid';
        stateDetail.textContent = 'Recorded payment: ' + formatPaymentMoney(paid) +
          '. Remaining balance: ' + formatPaymentMoney(balance) + '.';
      } else {
        stateBox.classList.add('is-pending');
        stateTitle.textContent = 'Awaiting payment';
        stateDetail.textContent = 'No payment has been recorded yet. Contact the shop for payment instructions.';
      }
    }

    if (summary) {
      summary.textContent = totalCents > 0
        ? 'Agreed total: ' + formatPaymentMoney(total) +
          ' · Paid: ' + formatPaymentMoney(paid) +
          ' · Balance: ' + formatPaymentMoney(balance) +
          ' · Payment status: ' + status
        : 'The shop has not entered a confirmed quotation yet. No payment is due through this website.';
    }
    if (onlinePaymentActions) {
      var eligibleForOnlinePayment = onlinePaymentAvailable &&
        String(order['Status'] || '') === 'Ongoing' &&
        totalCents > 0 && balanceCents > 0;
      if (eligibleForOnlinePayment) {
        onlinePaymentActions.classList.remove('hidden');
        if (onlinePaymentFeedback && !onlinePaymentFeedback.textContent) {
          onlinePaymentFeedback.textContent = '';
        }
      } else {
        onlinePaymentActions.classList.add('hidden');
      }
    }
    if (paymentReturnStatus && paymentReturnKind === 'returned') {
      paymentReturnStatus.classList.remove('hidden');
      paymentReturnStatus.textContent = balanceCents === 0
        ? 'The order balance now shows zero. Check the payment summary and wait for the shop’s verification notice.'
        : 'You returned from checkout. Payment is not confirmed by this return page. The order will update only after PayMongo sends a verified payment notification. Check the balance before attempting another payment.';
    }
  }

  /* ── main lookup ── */

  function runLookup() {
    var orderId = orderIdInput.value.trim();
    var contact = contactInput.value.trim();

    resetCustomerDesignPreview();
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
          detailRow('Requested by', formatDay(order['Needed By'])) +
          detailRow('Confirmed deadline', order['Confirmed Deadline'] ? formatDay(order['Confirmed Deadline']) : 'Not yet confirmed');
        updateCustomerPayment(order);

        if (order['Owner Note']) {
          noteBox.classList.remove('hidden');
          noteText.textContent = order['Owner Note'];
        } else {
          noteBox.classList.add('hidden');
        }

        copyBtn.textContent = 'Copy Order ID';
        copyBtn.classList.remove('copied');
        result.classList.add('show');
        loadCustomerDesign(orderId, contactToSend);
        startChat();
      })
      .catch(function () {
        checkBtn.disabled = false;
        checkBtn.textContent = 'Check Status';
        errorEl.textContent = 'Could not reach the order system. Check your connection and try again.';
      });
  }


  function beginOnlinePayment() {
    if (!lastOrderId || !lastContact || !payOnlineBtn) return;
    if (payOnlineBtn.disabled) return;

    payOnlineBtn.disabled = true;
    payOnlineBtn.textContent = 'Preparing secure checkout…';
    if (onlinePaymentFeedback) onlinePaymentFeedback.textContent = '';

    try {
      sessionStorage.setItem('jt_pending_lookup', JSON.stringify({
        orderId: lastOrderId,
        contact: lastContact
      }));
    } catch (storageError) {}

    fetch('https://jueh-tailoring-portal.crissahnwarl.workers.dev/api/payments/create-checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: lastOrderId, contact: lastContact })
    })
      .then(function (response) {
        return response.json().catch(function () {
          return { status: 'error', message: 'The payment service returned an unreadable response.' };
        }).then(function (data) {
          return { ok: response.ok, data: data };
        });
      })
      .then(function (result) {
        var data = result.data || {};
        if (!result.ok || data.status !== 'ok' || !data.checkoutUrl) {
          throw new Error(data.message || 'Online checkout is not available right now.');
        }
        var checkoutUrl;
        try { checkoutUrl = new URL(data.checkoutUrl); }
        catch (urlError) { throw new Error('The payment provider returned an invalid checkout link.'); }
        if (checkoutUrl.protocol !== 'https:' || checkoutUrl.hostname !== 'checkout.paymongo.com') {
          throw new Error('The payment provider returned an unsafe checkout link.');
        }
        try {
          sessionStorage.setItem('jt_pending_lookup', JSON.stringify({
            orderId: lastOrderId,
            contact: lastContact
          }));
        } catch (storageError) {}
        window.location.assign(checkoutUrl.toString());
      })
      .catch(function (error) {
        payOnlineBtn.disabled = false;
        payOnlineBtn.textContent = 'Pay remaining balance with GCash or Maya';
        if (onlinePaymentFeedback) {
          onlinePaymentFeedback.textContent = error && error.message
            ? error.message
            : 'Could not start checkout. Please try again or contact the shop.';
        }
      });
  }

  if (payOnlineBtn) payOnlineBtn.addEventListener('click', beginOnlinePayment);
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

  /* ── Order ID recovery request ── */

  recoveryForm.addEventListener('submit', function (event) {
    event.preventDefault();
    recoverError.textContent = '';
    recoverFeedback.textContent = '';
    recoverFeedback.classList.remove('show');

    var name = recoverName.value.trim();
    var originalContact = recoverContact.value.trim();
    var replyContact = recoverReplyContact.value.trim();

    if (!name || !replyContact) {
      recoverError.textContent = 'Enter your name and a contact where the shop can reach you.';
      return;
    }

    recoverBtn.disabled = true;
    recoverBtn.textContent = 'Sending…';

    callApi('requestOrderRecovery', {
      name: name,
      originalContact: originalContact,
      replyContact: replyContact,
      orderDetails: recoverOrderDetails.value.trim(),
      approximateDate: recoverApproxDate.value.trim()
    })
      .then(function (res) {
        recoverBtn.disabled = false;
        recoverBtn.textContent = 'Send Recovery Request';

        if (!res || res.status !== 'ok') {
          recoverError.textContent = (res && res.message) || 'The request could not be submitted. Please try again later.';
          return;
        }

        recoverFeedback.textContent =
          'Your request has been submitted. Reference: ' + res.requestId +
          '. The shop will review the details and verify the request before sharing an Order ID.';
        recoverFeedback.classList.add('show');
        recoveryForm.reset();
      })
      .catch(function () {
        recoverBtn.disabled = false;
        recoverBtn.textContent = 'Send Recovery Request';
        recoverError.textContent =
          'We could not confirm whether the request was submitted. Contact the shop and mention your name before sending another request.';
      });
  });

  /* ── auto-fill from URL params (redirect after order) ── */

  var pendingLookup = null;
  var pendingPaymentLookup = null;
  try {
    var storedLookup = sessionStorage.getItem('jt_pending_lookup');
    if (storedLookup) {
      pendingLookup = JSON.parse(storedLookup);
      sessionStorage.removeItem('jt_pending_lookup');
    }
    var storedPaymentLookup = sessionStorage.getItem('jt_pending_payment_lookup');
    if (storedPaymentLookup) {
      pendingPaymentLookup = JSON.parse(storedPaymentLookup);
      sessionStorage.removeItem('jt_pending_payment_lookup');
    }
  } catch (ignore) {}

  // Support older links, then immediately remove contact details from the URL.
  var params = new URLSearchParams(window.location.search);
  paymentReturnKind = params.get('payment') || '';
  if (paymentReturnStatus && paymentReturnKind === 'returned') {
    paymentReturnStatus.classList.remove('hidden');
    paymentReturnStatus.textContent = 'Returned from secure checkout. Checking the order with Jueh Tailoring… A redirect alone does not confirm payment.';
  } else if (paymentReturnStatus && paymentReturnKind === 'cancelled') {
    paymentReturnStatus.classList.remove('hidden');
    paymentReturnStatus.textContent = 'Checkout was cancelled. No payment is confirmed by this cancellation.';
  }
  var prefilledId = (pendingPaymentLookup && pendingPaymentLookup.orderId) ||
    (pendingLookup && pendingLookup.orderId) || params.get('orderId');
  var prefilledContact = (pendingPaymentLookup && pendingPaymentLookup.contact) ||
    (pendingLookup && pendingLookup.contact) || params.get('contact');
  if (window.location.search) {
    window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
  }

  if (prefilledId) orderIdInput.value = prefilledId;
  if (prefilledContact) contactInput.value = prefilledContact;
  if (prefilledId && prefilledContact) setTimeout(runLookup, 300);

  window.addEventListener('pagehide', resetCustomerDesignPreview);
});
