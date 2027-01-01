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
  var gcashPanel = document.getElementById('gcash-payment-panel');
  var gcashPanelTitle = document.getElementById('gcash-panel-title');
  var paymentInstructions = document.getElementById('payment-instructions');
  var gcashQrWrap = document.getElementById('gcash-qr-wrap');
  var gcashQrImage = document.getElementById('gcash-qr-image');
  var gcashTestQrPlaceholder = document.getElementById('gcash-test-qr-placeholder');
  var gcashQrCaption = document.getElementById('gcash-qr-caption');
  var gcashNumberWrap = document.getElementById('gcash-number-wrap');
  var gcashNumber = document.getElementById('gcash-number');
  var gcashAccountName = document.getElementById('gcash-account-name');
  var gcashCopyButton = document.getElementById('copy-gcash-number');
  var gcashNumberLabel = document.getElementById('gcash-number-label');
  var gcashSafetyNote = document.getElementById('gcash-safety-note');
  var gcashTestNote = document.getElementById('gcash-test-note');
  var receiptAmountLabel = document.getElementById('payment-receipt-amount-label');
  var receiptReferenceLabel = document.getElementById('payment-receipt-reference-label');
  var receiptFileLabel = document.getElementById('payment-receipt-file-label');
  var gcashNotConfigured = document.getElementById('gcash-not-configured');
  var receiptForm = document.getElementById('payment-receipt-form');
  var receiptAmount = document.getElementById('payment-receipt-amount');
  var receiptReference = document.getElementById('payment-receipt-reference');
  var receiptFile = document.getElementById('payment-receipt-file');
  var receiptSubmitButton = document.getElementById('submit-payment-receipt');
  var receiptFeedback = document.getElementById('payment-receipt-feedback');
  var paymentSubmissionStatus = document.getElementById('payment-submission-status');
  var receiptRequestId = '';
  var latestBalanceCents = 0;
  var latestOrderAccepted = false;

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

  function renderPaymentSubmissionStatus(order) {
    if (!paymentSubmissionStatus) return;
    paymentSubmissionStatus.textContent = '';
    var submissions = Array.isArray(order['Payment Submissions'])
      ? order['Payment Submissions'] : [];
    if (!submissions.length) return;

    var latest = submissions[0];
    var wrapper = document.createElement('div');
    wrapper.className = 'payment-submission-item';
    var heading = document.createElement('strong');
    heading.textContent = latest.status === 'Pending Verification'
      ? 'Receipt received — awaiting shop verification'
      : latest.status === 'Recorded'
        ? 'Receipt reviewed and payment recorded'
        : 'Payment receipt update';
    var detail = document.createElement('p');
    detail.textContent = formatPaymentMoney(latest.amount) +
      (latest.reference ? ' · GCash reference: ' + latest.reference : '') +
      (latest.submittedAt ? ' · Submitted ' + formatDate(latest.submittedAt) : '');
    wrapper.appendChild(heading);
    wrapper.appendChild(detail);
    if (latest.status === 'Pending Verification') {
      var note = document.createElement('p');
      note.textContent = 'Your order balance will only change after the shop checks its GCash transaction history and records the payment.';
      wrapper.appendChild(note);
    }
    paymentSubmissionStatus.appendChild(wrapper);
  }

  function updateCustomerPayment(order) {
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
    latestBalanceCents = balanceCents;
    latestOrderAccepted = String(order['Status'] || '').trim() === 'Ongoing';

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

    renderPaymentSubmissionStatus(order);

    var hasBalanceToPay = latestOrderAccepted && totalCents > 0 && balanceCents > 0;
    var configuredNumber = String(window.JT_GCASH_NUMBER || '').trim();
    var configuredAccountName = String(window.JT_GCASH_ACCOUNT_NAME || '').trim();
    var configuredQrUrl = String(window.JT_GCASH_QR_IMAGE_URL || '').trim();
    var validQrUrl = '';
    try {
      var parsedQrUrl = new URL(configuredQrUrl, window.location.origin);
      if (parsedQrUrl.protocol === 'https:') validQrUrl = parsedQrUrl.toString();
    } catch (ignoreQr) {}

    var testMode = window.JT_GCASH_TEST_MODE === true;
    var ownerApproved = window.JT_GCASH_INSTRUCTIONS_APPROVED === true;
    var gcashConfigured = testMode
      ? Boolean(ownerApproved && configuredNumber)
      : Boolean(configuredNumber || validQrUrl);
    if (gcashPanel) {
      if (hasBalanceToPay && gcashConfigured) {
        gcashPanel.classList.remove('hidden');
        if (receiptForm) receiptForm.classList.remove('hidden');
      } else {
        gcashPanel.classList.add('hidden');
        if (receiptForm) receiptForm.classList.add('hidden');
      }
    }
    if (paymentInstructions && testMode) {
      paymentInstructions.textContent = 'This is a test-only payment display. No real transfer is possible. The panel appears only after the shop owner approves the test display.';
    }
    if (gcashPanelTitle && testMode) gcashPanelTitle.textContent = 'GCash test mode';
    if (gcashNotConfigured) {
      gcashNotConfigured.textContent = testMode
        ? 'The test payment display is hidden until the shop owner approves it. No money should be transferred from this test site.'
        : 'Payment instructions are not available yet. Contact the shop before transferring money.';
      gcashNotConfigured.classList.toggle('hidden', !hasBalanceToPay || gcashConfigured);
    }
    if (gcashNumberWrap && gcashNumber) {
      gcashNumber.textContent = configuredNumber;
      gcashNumberWrap.classList.toggle('hidden', !configuredNumber || (testMode && !ownerApproved));
    }
    if (gcashNumberLabel && testMode) gcashNumberLabel.textContent = 'Test-only placeholder (not a number)';
    if (gcashCopyButton) gcashCopyButton.classList.toggle('hidden', testMode);
    if (gcashQrWrap && gcashQrImage) {
      if (testMode && gcashConfigured) {
        gcashQrImage.removeAttribute('src');
        gcashQrImage.classList.add('hidden');
        if (gcashTestQrPlaceholder) gcashTestQrPlaceholder.classList.remove('hidden');
        if (gcashQrCaption) gcashQrCaption.textContent = 'This is a visual placeholder only. It cannot be scanned.';
        gcashQrWrap.classList.remove('hidden');
      } else if (validQrUrl && !testMode) {
        if (gcashQrImage.src !== validQrUrl) gcashQrImage.src = validQrUrl;
        gcashQrImage.classList.remove('hidden');
        if (gcashTestQrPlaceholder) gcashTestQrPlaceholder.classList.add('hidden');
        if (gcashQrCaption) gcashQrCaption.textContent = 'Scan this QR code in GCash.';
        gcashQrWrap.classList.remove('hidden');
      } else {
        gcashQrImage.removeAttribute('src');
        gcashQrImage.classList.add('hidden');
        if (gcashTestQrPlaceholder) gcashTestQrPlaceholder.classList.add('hidden');
        gcashQrWrap.classList.add('hidden');
      }
    }
    if (gcashAccountName) {
      gcashAccountName.textContent = configuredAccountName
        ? 'Account name: ' + configuredAccountName : '';
      gcashAccountName.classList.toggle('hidden', !configuredAccountName);
    }
    if (gcashSafetyNote && testMode) {
      gcashSafetyNote.textContent = 'TEST MODE ONLY. There is no real GCash receiving account or scannable QR here. Do not send money. Submitted screenshots are test records only and will not change the order balance.';
    }
    if (gcashTestNote) gcashTestNote.classList.toggle('hidden', !testMode);
    if (receiptAmountLabel && testMode) receiptAmountLabel.textContent = 'Test amount (PHP)';
    if (receiptReferenceLabel && testMode) receiptReferenceLabel.textContent = 'Test reference label';
    if (receiptFileLabel && testMode) receiptFileLabel.textContent = 'Sample test image';
    if (receiptForm && testMode) {
      var testTitle = receiptForm.querySelector('h4');
      if (testTitle) testTitle.textContent = 'Submit a test receipt image';
    }
    if (receiptAmount) {
      receiptAmount.max = (balanceCents / 100).toFixed(2);
      if (!receiptAmount.value || Number(receiptAmount.value) > balanceCents / 100) {
        receiptAmount.value = balanceCents > 0 ? (balanceCents / 100).toFixed(2) : '';
      }
    }
    if (receiptSubmitButton && !receiptSubmitButton.disabled) {
      receiptSubmitButton.textContent = testMode ? 'Submit test receipt' : 'Submit payment receipt';
    }
  }
  /* ── main lookup ── */

  function runLookup() {
    var orderId = orderIdInput.value.trim();
    var contact = contactInput.value.trim();

    resetCustomerDesignPreview();
    errorEl.textContent = '';
    orderIdInput.setAttribute('aria-invalid', 'false');
    contactInput.setAttribute('aria-invalid', 'false');
    result.classList.remove('show');

    if (!orderId || !contact) {
      errorEl.textContent = 'Enter both your Order ID and the phone number or email used when you ordered.';
      if (!orderId) orderIdInput.setAttribute('aria-invalid', 'true');
      if (!contact) contactInput.setAttribute('aria-invalid', 'true');
      (!orderId ? orderIdInput : contactInput).focus();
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
          errorEl.textContent = (res && res.message) || 'We could not find an order with those details. Check the Order ID and the contact used when ordering.';
          orderIdInput.setAttribute('aria-invalid', 'true');
          contactInput.setAttribute('aria-invalid', 'true');
          return;
        }
        try {
          var pending = JSON.parse(sessionStorage.getItem('jt_pending_lookup') || 'null');
          if (pending && pending.orderId === orderId) sessionStorage.removeItem('jt_pending_lookup');
        } catch (storageError) {}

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


  function makeReceiptRequestId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID().replace(/-/g, '');
    }
    return 'jt' + Date.now().toString(36) + Math.random().toString(36).slice(2) +
      Math.random().toString(36).slice(2);
  }

  function copyText(value, feedbackNode, successText) {
    if (!value) return;
    function succeeded() {
      if (feedbackNode) feedbackNode.textContent = successText || 'Copied.';
    }
    function fallback() {
      var field = document.createElement('textarea');
      field.value = value;
      field.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(field);
      field.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (ignore) {}
      document.body.removeChild(field);
      if (ok) succeeded();
      else if (feedbackNode) feedbackNode.textContent = 'Copy failed. Select the text manually.';
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(value).then(succeeded).catch(fallback);
    } else {
      fallback();
    }
  }

  if (gcashCopyButton) {
    gcashCopyButton.addEventListener('click', function () {
      if (!gcashNumber) return;
      copyText(gcashNumber.textContent.trim(), receiptFeedback, 'GCash number copied.');
    });
  }

  if (receiptForm) {
    receiptForm.addEventListener('submit', function (event) {
      event.preventDefault();
      if (!lastOrderId || !lastContact || !latestOrderAccepted) {
        if (receiptFeedback) receiptFeedback.textContent = 'Check your order status again before submitting a receipt.';
        return;
      }
      if (receiptSubmitButton && receiptSubmitButton.disabled) return;

      var amount = Number(receiptAmount && receiptAmount.value);
      var reference = String(receiptReference && receiptReference.value || '').trim();
      var file = receiptFile && receiptFile.files ? receiptFile.files[0] : null;

      if (!Number.isFinite(amount) || amount <= 0 ||
          Math.round(amount * 100) > latestBalanceCents) {
        if (receiptFeedback) receiptFeedback.textContent =
          'Enter an amount up to the remaining balance of ' + formatPaymentMoney(latestBalanceCents / 100) + '.';
        return;
      }
      if (reference.length < 4 || !/^[A-Za-z0-9 -]+$/.test(reference)) {
        if (receiptFeedback) receiptFeedback.textContent = 'Enter the GCash reference number from your transaction details.';
        if (receiptReference) receiptReference.focus();
        return;
      }
      if (!file) {
        if (receiptFeedback) receiptFeedback.textContent = 'Choose your GCash receipt screenshot.';
        if (receiptFile) receiptFile.focus();
        return;
      }
      var allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
      if (allowedTypes.indexOf(file.type) === -1) {
        if (receiptFeedback) receiptFeedback.textContent = 'Upload a JPG, PNG, or WEBP screenshot.';
        return;
      }
      if (file.size <= 0 || file.size > 4 * 1024 * 1024) {
        if (receiptFeedback) receiptFeedback.textContent = 'The screenshot must be 4 MB or smaller.';
        return;
      }

      if (!receiptRequestId) receiptRequestId = makeReceiptRequestId();
      if (receiptSubmitButton) {
        receiptSubmitButton.disabled = true;
        receiptSubmitButton.textContent = 'Uploading receipt…';
      }
      if (receiptFeedback) receiptFeedback.textContent = 'Uploading your screenshot securely…';

      var reader = new FileReader();
      reader.onerror = function () {
        if (receiptSubmitButton) {
          receiptSubmitButton.disabled = false;
          receiptSubmitButton.textContent = 'Submit payment receipt';
        }
        if (receiptFeedback) receiptFeedback.textContent = 'The screenshot could not be read. Choose it again.';
      };
      reader.onload = function () {
        var dataUrl = String(reader.result || '');
        var comma = dataUrl.indexOf(',');
        if (comma < 0) {
          if (receiptSubmitButton) {
            receiptSubmitButton.disabled = false;
            receiptSubmitButton.textContent = 'Submit payment receipt';
          }
          if (receiptFeedback) receiptFeedback.textContent = 'The screenshot could not be encoded. Choose it again.';
          return;
        }

        callApi('submitPaymentReceipt', {
          orderId: lastOrderId,
          contact: lastContact,
          requestId: receiptRequestId,
          amount: String(amount),
          reference: reference,
          filename: file.name,
          mimeType: file.type,
          data: dataUrl.slice(comma + 1)
        }, 120000).then(function (res) {
          if (receiptSubmitButton) {
            receiptSubmitButton.disabled = false;
            receiptSubmitButton.textContent = 'Submit payment receipt';
          }
          if (!res || res.status !== 'ok') {
            if (receiptFeedback) receiptFeedback.textContent =
              (res && res.message) || 'The receipt could not be submitted. Check the order before trying again.';
            return;
          }

          receiptRequestId = '';
          receiptForm.reset();
          if (receiptFeedback) {
            receiptFeedback.textContent = window.JT_GCASH_TEST_MODE === true
              ? 'Test receipt submitted. It remains pending in the staging test records. It cannot be recorded as a real payment and will not change the order balance.'
              : 'Receipt submitted successfully. It is pending shop verification. Your order balance will not change until the shop confirms the GCash transaction.';
          }
          refreshOrderStatus();
        }).catch(function () {
          if (receiptSubmitButton) {
            receiptSubmitButton.disabled = false;
            receiptSubmitButton.textContent = 'Retry receipt submission';
          }
          if (receiptFeedback) {
            receiptFeedback.textContent =
              'We could not confirm whether the screenshot was received. Retry with the same form; the system will prevent duplicate receipt records for this request.';
          }
        });
      };
      reader.readAsDataURL(file);
    });
  }
  checkBtn.addEventListener('click', runLookup);
  orderIdInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') runLookup(); });
  contactInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') runLookup(); });

  /* ── copy button ── */

  copyBtn.addEventListener('click', function () {
    if (!lastOrderId) return;
    var feedback = document.getElementById('copy-feedback');
    function showCopied() {
      copyBtn.textContent = 'Copied';
      copyBtn.classList.add('copied');
      if (feedback) feedback.textContent = 'Order ID copied to the clipboard.';
      window.setTimeout(function () {
        copyBtn.textContent = 'Copy Order ID';
        copyBtn.classList.remove('copied');
      }, 2200);
    }
    function fallbackCopy() {
      orderIdInput.focus();
      orderIdInput.select();
      var copied = false;
      try { copied = document.execCommand('copy'); } catch (ignore) {}
      if (copied) showCopied();
      else if (feedback) feedback.textContent = 'Automatic copying was blocked. Your Order ID is selected; press Ctrl+C or copy it manually on your phone.';
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(lastOrderId).then(showCopied).catch(fallbackCopy);
    } else {
      fallbackCopy();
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

  /* ── auto-fill from links, then remove contact details from the URL ── */

  var params = new URLSearchParams(window.location.search);
  var pendingLookup = null;
  try {
    pendingLookup = JSON.parse(sessionStorage.getItem('jt_pending_lookup') || 'null');
    if (!pendingLookup || !pendingLookup.orderId || !pendingLookup.contact ||
        !pendingLookup.savedAt || Date.now() - Number(pendingLookup.savedAt) > 2 * 60 * 60 * 1000) {
      sessionStorage.removeItem('jt_pending_lookup');
      pendingLookup = null;
    }
  } catch (storageError) { pendingLookup = null; }
  var prefilledId = params.get('orderId') || (pendingLookup && pendingLookup.orderId);
  var prefilledContact = params.get('contact') || (pendingLookup && pendingLookup.contact);
  if (window.location.search) {
    window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
  }

  if (prefilledId) orderIdInput.value = prefilledId;
  if (prefilledContact) contactInput.value = prefilledContact;
  if (prefilledId && prefilledContact) setTimeout(runLookup, 300);

  window.addEventListener('pagehide', resetCustomerDesignPreview);
});
