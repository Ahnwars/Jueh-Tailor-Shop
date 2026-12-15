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

  this.searchEl.addEventListener('input', this.applyFilters.bind(this));
  this.statusFilterEl.addEventListener('change', this.applyFilters.bind(this));
}

OrderBoard.prototype.setOrders = function (orders) {
  this.allOrders = orders || [];
  this.applyFilters();
};

OrderBoard.prototype.applyFilters = function () {
  const query = this.searchEl.value.trim().toLowerCase();
  const status = this.statusFilterEl.value;

  this.filteredOrders = this.allOrders.filter(function (order) {
    const matchesStatus = !status || order['Status'] === status || (!order['Status'] && status === 'New');
    const matchesQuery = !query || JSON.stringify(order).toLowerCase().indexOf(query) !== -1;
    return matchesStatus && matchesQuery;
  });

  this.currentPage = 1;
  this.render();
};

OrderBoard.prototype.render = function () {
  const total = this.filteredOrders.length;
  const pageCount = Math.max(1, Math.ceil(total / ORDERS_PER_PAGE));
  this.currentPage = Math.min(this.currentPage, pageCount);

  const start = (this.currentPage - 1) * ORDERS_PER_PAGE;
  const pageItems = this.filteredOrders.slice(start, start + ORDERS_PER_PAGE);

  this.countEl.textContent = total + ' order' + (total !== 1 ? 's' : '');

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
  this.attachDownloadHandlers();
  this.loadDesignPreviews();
};

OrderBoard.prototype.renderCard = function (order, index) {
  const status = order['Status'] || 'New';
  const badgeClass = status === 'Ongoing' ? 'ongoing' : status === 'Done' ? 'done' : '';
  const orderId = order['OrderID'] || order['Order ID'] || '—';

  const fileUrl = String(order['Design File'] || '');
  const isDriveUrl = /^https:\/\/drive\.google\.com\//i.test(fileUrl);
  const fileName = order['Design File Name'] || 'Customer attachment';
  const mimeType = order['Design MIME Type'] || 'File';
  const fileHtml = isDriveUrl
    ? '<section class="order-attachment" data-order-id="' + escapeHtml(orderId) + '">' +
        '<div class="attachment-heading">' +
          '<div class="attachment-meta">' +
            '<span class="label">Customer attachment</span>' +
            '<strong class="attachment-name">' + escapeHtml(fileName) + '</strong>' +
            '<span class="attachment-type">' + escapeHtml(mimeType) + '</span>' +
          '</div>' +
          '<button type="button" class="btn-download-design" data-order-id="' + escapeHtml(orderId) + '">Download original file</button>' +
        '</div>' +
        '<div class="design-preview-shell">' +
          '<div class="design-preview-placeholder" data-preview-placeholder>Loading private preview…</div>' +
          '<img class="design-thumb hidden" data-order-id="' + escapeHtml(orderId) + '" alt="Customer design preview" loading="lazy">' +
        '</div>' +
      '</section>'
    : '';

  const sizes = order['Sizes'] || '';
  const details = order['Design Details'] || '';
  const budget = order['Budget Range'] || '';
  const extraHtml =
    (sizes || details || budget)
      ? '<div class="order-extra">' +
          (sizes ? '<div><span class="label">Sizes</span>' + escapeHtml(sizes) + '</div>' : '') +
          (details ? '<div><span class="label">Details</span>' + escapeHtml(details) + '</div>' : '') +
          (budget ? '<div><span class="label">Budget</span>' + escapeHtml(budget) + '</div>' : '') +
        '</div>'
      : '';

  return (
    '<div class="order">' +
      '<div class="order-head">' +
        '<span class="order-id">' + escapeHtml(orderId) + '</span>' +
        '<span class="badge ' + badgeClass + '">' + escapeHtml(status) + '</span>' +
        '<span class="order-time">' + formatDate(order['Timestamp']) + '</span>' +
      '</div>' +
      '<div class="order-info">' +
        '<div><span class="label">Name</span>' + escapeHtml(order['Name'] || '—') + '</div>' +
        '<div><span class="label">Contact</span>' + escapeHtml(order['Contact'] || '—') + '</div>' +
        '<div><span class="label">Item</span>' + escapeHtml(order['Item Type'] || '—') + '</div>' +
        '<div><span class="label">Qty</span>' + escapeHtml(order['Quantity'] || '—') + '</div>' +
        '<div><span class="label">Needed by</span>' + escapeHtml(order['Needed By'] || '—') + '</div>' +
      '</div>' +
      extraHtml +
      fileHtml +
      '<div class="order-edit">' +
        '<div class="field">' +
          '<label>Status</label>' +
          '<select class="status-select" data-idx="' + index + '">' +
            '<option' + (status === 'New' ? ' selected' : '') + '>New</option>' +
            '<option' + (status === 'Ongoing' ? ' selected' : '') + '>Ongoing</option>' +
            '<option' + (status === 'Done' ? ' selected' : '') + '>Done</option>' +
          '</select>' +
        '</div>' +
        '<div class="field">' +
          '<label>Note to customer</label>' +
          '<textarea class="note-input" data-idx="' + index + '" placeholder="Leave a note visible to the customer…">' +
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
  this.listEl.querySelectorAll('.btn-save').forEach(function (button) {
    button.addEventListener('click', function () {
      self.saveOrder(button);
    });
  });
};

OrderBoard.prototype.attachDownloadHandlers = function () {
  const self = this;
  this.listEl.querySelectorAll('.btn-download-design').forEach(function (button) {
    button.addEventListener('click', function () {
      self.downloadDesignFile(button);
    });
  });
};

OrderBoard.prototype.downloadDesignFile = function (button) {
  if (button.disabled) return;

  const orderId = button.getAttribute('data-order-id');
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = 'Preparing download…';

  callApi('downloadDesignFile', {
    passcode: this.getPasscode(),
    orderId: orderId
  }).then(function (res) {
    if (!res || res.status !== 'ok' || !res.data) {
      throw new Error((res && res.message) || 'The file could not be downloaded.');
    }

    const binary = atob(res.data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    const blob = new Blob([bytes], { type: res.mimeType || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = String(res.filename || 'customer-design').replace(/[\\/:*?"<>|]/g, '_');
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.parentNode.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
    button.textContent = 'Download started';
  }).catch(function (error) {
    alert(error && error.message ? error.message : 'The file could not be downloaded.');
    button.textContent = originalText;
  }).finally(function () {
    button.disabled = false;
    if (button.textContent === 'Download started') {
      setTimeout(function () { button.textContent = originalText; }, 2500);
    }
  });
};

OrderBoard.prototype.openDesignPreview = function (src, filename) {
  let modal = document.getElementById('design-preview-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'design-preview-modal';
    modal.className = 'design-preview-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Customer design preview');

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'design-preview-close';
    close.textContent = 'Close';
    close.addEventListener('click', function () { modal.classList.remove('open'); });

    const heading = document.createElement('div');
    heading.className = 'design-preview-modal-title';

    const image = document.createElement('img');
    image.className = 'design-preview-modal-image';
    image.alt = 'Full-size customer design preview';

    modal.addEventListener('click', function (event) {
      if (event.target === modal) modal.classList.remove('open');
    });

    modal.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') modal.classList.remove('open');
    });

    modal.appendChild(close);
    modal.appendChild(heading);
    modal.appendChild(image);
    document.body.appendChild(modal);
  }

  modal.querySelector('.design-preview-modal-title').textContent = filename;
  modal.querySelector('.design-preview-modal-image').src = src;
  modal.classList.add('open');
  modal.querySelector('.design-preview-close').focus();
};

OrderBoard.prototype.loadDesignPreviews = function () {
  const self = this;
  const attachments = Array.prototype.slice.call(
    this.listEl.querySelectorAll('.order-attachment[data-order-id]')
  );
  const orderIds = attachments
    .map(function (element) { return element.getAttribute('data-order-id'); })
    .filter(function (orderId) { return !!orderId; });

  if (!orderIds.length) return;

  callApi('getDesignPreviews', {
    passcode: this.getPasscode(),
    orderIds: orderIds
  }).then(function (res) {
    const previews = res && res.status === 'ok' && Array.isArray(res.previews) ? res.previews : [];

    attachments.forEach(function (attachment) {
      const orderId = attachment.getAttribute('data-order-id');
      const image = attachment.querySelector('.design-thumb');
      const placeholder = attachment.querySelector('[data-preview-placeholder]');
      const preview = previews.find(function (item) { return item.orderId === orderId; });

      if (!preview || !preview.dataUrl) {
        if (placeholder) placeholder.textContent = 'Preview unavailable. Use “Download original file” to open it.';
        return;
      }

      image.onload = function () {
        image.classList.remove('hidden');
        image.setAttribute('role', 'button');
        image.setAttribute('tabindex', '0');
        image.setAttribute('aria-label', 'Enlarge customer design preview for order ' + orderId);
        image.addEventListener('click', function () { self.openDesignPreview(image.src, preview.filename || 'Customer design'); });
        image.addEventListener('keydown', function (event) {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            self.openDesignPreview(image.src, preview.filename || 'Customer design');
          }
        });
        if (placeholder) placeholder.classList.add('hidden');
      };
      image.onerror = function () {
        image.classList.add('hidden');
        if (placeholder) placeholder.textContent = 'Preview could not be displayed. Download the original file.';
      };
      image.src = preview.dataUrl;
    });
  }).catch(function () {
    attachments.forEach(function (attachment) {
      const placeholder = attachment.querySelector('[data-preview-placeholder]');
      if (placeholder) placeholder.textContent = 'Preview unavailable. Check the connection or open the original file.';
    });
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
  const orderId = order['OrderID'] || order['Order ID'];
  const contact = order['Contact'] || '';
  const contactIsEmail = contact.indexOf('@') !== -1;
  const wasAlreadyDone = order['Status'] === 'Done';
  const isNowDone = newStatus === 'Done';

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

      const original = self.allOrders.find(function (o) { return o['Order ID'] === orderId; });
      if (original) {
        original['Status'] = newStatus;
        original['Owner Note'] = note;
      }

      button.textContent = '✓ Saved';
      button.classList.add('saved');

      // Show a small confirmation if this save just marked the order Done —
      // the backend sends an email or SMS at that point, so let the owner know.
      if (isNowDone && !wasAlreadyDone) {
        self.showNotifyTag(card, contactIsEmail, !!contact);
      }

      setTimeout(function () {
        button.textContent = 'Save';
        button.classList.remove('saved');
      }, 2000);
    })
    .catch(function () {
      button.disabled = false;
      button.textContent = 'Save';
      alert('Connection error. Try again.');
    });
};

OrderBoard.prototype.showNotifyTag = function (card, isEmail, hasContact) {
  const actionsRow = card.querySelector('.order-actions');
  const existing = actionsRow.querySelector('.notice-tag');
  if (existing) existing.remove();

  if (!hasContact) return;

  const tag = document.createElement('span');
  tag.className = 'notice-tag ' + (isEmail ? 'email' : 'sms');
  tag.textContent = isEmail ? '📧 Email sent to customer' : '📱 SMS sent to customer';
  actionsRow.insertBefore(tag, actionsRow.firstChild);

  setTimeout(function () {
    if (tag.parentNode) tag.parentNode.removeChild(tag);
  }, 6000);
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
