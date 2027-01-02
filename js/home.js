/*
 * home.js
 * Behaviour for index.html: consent, sticky navigation, campaign motion,
 * scroll reveals, FAQ accordion, and the order form.
 */

document.addEventListener('DOMContentLoaded', function () {
  setupConsent();
  setupHeader();
  setupTheme();
  setupScrollReveal();
  setupCampaignMotion();
  setupFaq();
  setupOrderForm();
});

/* ---------- Consent popup ---------- */

function setupConsent() {
  if (localStorage.getItem('jt_consent') === '1') return;

  const overlay = document.getElementById('consent');
  const checkbox = document.getElementById('consent-checkbox');
  const agreeBtn = document.getElementById('consent-agree');
  const leaveBtn = document.getElementById('consent-leave');

  const previousFocus = document.activeElement;
  overlay.classList.add('open');
  checkbox.focus();

  // Keep keyboard focus inside the required consent dialog.
  overlay.addEventListener('keydown', function (event) {
    if (event.key !== 'Tab') return;
    const focusable = Array.prototype.slice.call(
      overlay.querySelectorAll('a[href], input:not([disabled]), button:not([disabled])')
    );
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !overlay.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  checkbox.addEventListener('change', function () {
    agreeBtn.disabled = !checkbox.checked;
  });

  agreeBtn.addEventListener('click', function () {
    localStorage.setItem('jt_consent', '1');
    overlay.classList.remove('open');
    const returnTarget = previousFocus && previousFocus !== document.body &&
      document.contains(previousFocus) && typeof previousFocus.focus === 'function'
      ? previousFocus
      : document.getElementById('main-content');
    if (returnTarget && typeof returnTarget.focus === 'function') returnTarget.focus();
  });

  leaveBtn.addEventListener('click', function () {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.href = 'about:blank';
    }
  });
}

/* ---------- Header: scroll shadow + mobile menu ---------- */

function setupHeader() {
  const header = document.getElementById('site-header');
  const menuBtn = document.getElementById('menu-btn');

  window.addEventListener(
    'scroll',
    function () {
      header.classList.toggle('scrolled', window.scrollY > 20);
    },
    { passive: true }
  );

  menuBtn.addEventListener('click', function () {
    const open = header.classList.toggle('menu-open');
    menuBtn.textContent = open ? '−' : '+';
    menuBtn.setAttribute('aria-expanded', open);
    menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  });

  document.addEventListener('click', function (event) {
    if (header.classList.contains('menu-open') && !header.contains(event.target)) {
      closeMenu();
    }
  });

  document.querySelectorAll('.nav-links a').forEach(function (link) {
    link.addEventListener('click', closeMenu);
  });

  function closeMenu() {
    header.classList.remove('menu-open');
    menuBtn.textContent = '+';
    menuBtn.setAttribute('aria-label', 'Open menu');
    menuBtn.setAttribute('aria-expanded', 'false');
  }
}

/* ---------- Dark mode ---------- */

function setupTheme() {
  // The campaign header no longer exposes a theme switch.
  // Keep this guard so older cached markup cannot break page initialisation.
  const toggleBtn = document.getElementById('theme-btn');
  if (!toggleBtn) return;

  const root = document.documentElement;
  const saved = localStorage.getItem('jt_theme');
  if (saved) {
    root.dataset.theme = saved;
    toggleBtn.textContent = saved === 'dark' ? 'Light mode' : 'Dark mode';
  }
  toggleBtn.addEventListener('click', function () {
    const goingDark = root.dataset.theme !== 'dark';
    root.dataset.theme = goingDark ? 'dark' : 'light';
    toggleBtn.textContent = goingDark ? 'Light mode' : 'Dark mode';
    localStorage.setItem('jt_theme', root.dataset.theme);
  });
}

/* ---------- Fade-in-on-scroll ---------- */

function setupScrollReveal() {
  const items = document.querySelectorAll('.reveal');
  if (!items.length) return;

  if (!('IntersectionObserver' in window)) {
    items.forEach(function (item) { item.classList.add('visible'); });
    return;
  }

  document.body.classList.add('has-motion');
  const observer = new IntersectionObserver(
    function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12, rootMargin: '0px 0px -36px 0px' }
  );
  items.forEach(function (item) { observer.observe(item); });
}

function setupCampaignMotion() {
  const hero = document.querySelector('.hero');
  const photo = document.querySelector('.hero-photo');
  const progress = document.getElementById('scroll-progress');
  const reduceMotion = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduceMotion) return;

  let frame = null;
  function update() {
    if (frame) return;
    frame = window.requestAnimationFrame(function () {
      frame = null;
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      const pct = scrollable > 0 ? (window.scrollY / scrollable) * 100 : 0;
      if (progress) progress.style.width = pct.toFixed(2) + '%';

      if (hero && photo) {
        const rect = hero.getBoundingClientRect();
        if (rect.bottom > 0 && rect.top < window.innerHeight) {
          const shift = Math.max(-18, Math.min(18, -rect.top * 0.035));
          photo.style.setProperty('--hero-parallax', shift.toFixed(1) + 'px');
        }
      }
    });
  }
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  update();
}

/* ---------- FAQ accordion ---------- */

function setupFaq() {
  document.querySelectorAll('.faq-question').forEach(function (button) {
    button.addEventListener('click', function () {
      const item = button.closest('.faq-item');
      const answer = item.querySelector('.faq-answer');
      const wasOpen = item.classList.contains('open');

      document.querySelectorAll('.faq-item.open').forEach(function (openItem) {
        openItem.classList.remove('open');
        openItem.querySelector('.faq-answer').style.maxHeight = '';
        openItem.querySelector('.faq-question').setAttribute('aria-expanded', 'false');
      });

      if (!wasOpen) {
        item.classList.add('open');
        answer.style.maxHeight = answer.scrollHeight + 'px';
        button.setAttribute('aria-expanded', 'true');
      }
    });
  });
}

/* ---------- File drop zone ---------- */

function setupFileDrop() {
  const dropZone  = document.getElementById('file-drop');
  const fileInput = document.getElementById('design-file');
  const dropUi    = document.getElementById('file-drop-ui');
  const chosen    = document.getElementById('file-chosen');
  const chosenName = document.getElementById('file-chosen-name');
  const removeBtn = document.getElementById('file-remove');

  if (!dropZone) return;

  // Drag-over highlight
  dropZone.addEventListener('dragover', function (e) {
    e.preventDefault();
    dropZone.classList.add('dragover');
  });

  ['dragleave', 'drop'].forEach(function (evt) {
    dropZone.addEventListener(evt, function () {
      dropZone.classList.remove('dragover');
    });
  });

  fileInput.addEventListener('change', function () {
    showChosen(fileInput.files[0] || null);
  });

  removeBtn.addEventListener('click', function (e) {
    e.stopPropagation(); // don't reopen the file picker
    fileInput.value = '';
    showChosen(null);
  });

  function showChosen(file) {
    if (file) {
      chosenName.textContent = file.name;
      chosen.classList.remove('hidden');
      dropUi.style.display = 'none';
    } else {
      chosen.classList.add('hidden');
      dropUi.style.display = '';
    }
  }
}

/*
 * Uploads a design through Apps Script's hidden iframe response bridge.
 * The server must return a request-correlated jt-api-result postMessage.
 */
function uploadDesignFile(file, orderId, uploadToken) {
  return new Promise(function (resolve, reject) {
    var reader = new FileReader();
    var settled = false;
    var requestId = 'jt_upload_' +
      (window.crypto && typeof window.crypto.randomUUID === 'function'
        ? window.crypto.randomUUID().replace(/-/g, '')
        : Date.now() + '_' + Math.random().toString(36).slice(2));
    var frameName = 'jt_upload_frame_' + requestId;
    var iframe = document.createElement('iframe');
    var form = document.createElement('form');
    var timer;

    function cleanup() {
      window.removeEventListener('message', onMessage);
      if (timer) clearTimeout(timer);
      if (form.parentNode) form.parentNode.removeChild(form);
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }

    function finish(callback, value) {
      if (settled) return;
      settled = true;
      cleanup();
      callback(value);
    }

    function onMessage(event) {
      var data = event.data;
      if (!data || data.type !== 'jt-api-result' || data.requestId !== requestId) return;
      if (data.result && data.result.status === 'ok') finish(resolve, data.result);
      else finish(reject, new Error((data.result && data.result.message) || 'The server rejected the design file.'));
    }

    reader.onerror = function () {
      finish(reject, new Error('Your design file could not be read.'));
    };

    reader.onload = function (event) {
      var dataUrl = String(event.target.result || '');
      var comma = dataUrl.indexOf(',');
      if (comma < 0) {
        finish(reject, new Error('The design file could not be prepared.'));
        return;
      }

      iframe.name = frameName;
      iframe.style.display = 'none';
      iframe.setAttribute('aria-hidden', 'true');

      form.method = 'POST';
      form.action = window.SHEETS_WEBAPP_URL || '';
      form.target = frameName;
      form.enctype = 'application/x-www-form-urlencoded';
      form.style.display = 'none';

      var fields = {
        action: 'uploadFile',
        responseMode: 'iframe',
        requestId: requestId,
        orderId: orderId,
        uploadToken: uploadToken,
        filename: file.name,
        mimeType: file.type || uploadMimeFromName_(file.name),
        data: dataUrl.slice(comma + 1)
      };

      Object.keys(fields).forEach(function (key) {
        var input = document.createElement('input');
        input.type = 'hidden';
        input.name = key;
        input.value = fields[key];
        form.appendChild(input);
      });

      window.addEventListener('message', onMessage);
      timer = setTimeout(function () {
        finish(reject, new Error('The design upload timed out. Your order may still be saved.'));
      }, 60000);

      document.body.appendChild(iframe);
      document.body.appendChild(form);

      try {
        form.submit();
      } catch (error) {
        finish(reject, error);
      }
    };

    reader.readAsDataURL(file);
  });
}

function uploadMimeFromName_(filename) {
  var ext = String(filename || '').toLowerCase().split('.').pop();
  var types = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    pdf: 'application/pdf'
  };
  return types[ext] || '';
}

function validateDesignFile_(file) {
  if (!file) return '';
  var mime = file.type || uploadMimeFromName_(file.name);
  var allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  if (allowed.indexOf(mime) === -1) return 'Use a JPG, PNG, WEBP, or PDF file.';
  if (file.size > 5 * 1024 * 1024) return 'The file must be 5 MB or smaller.';
  if (file.size <= 0) return 'The selected file is empty.';
  return '';
}

/* ---------- Team roster ---------- */

function setupRoster() {
  const rowsEl = document.getElementById('roster-rows');
  const headEl = document.getElementById('roster-head');
  const summaryEl = document.getElementById('roster-summary');
  const errorEl = document.getElementById('roster-error');
  const quantityEl = document.getElementById('quantity');
  const sizeBreakdownEl = document.getElementById('sizes');

  function sizeOptions() {
    function opts(list) {
      return list.map(function (v) { return '<option value="' + v + '">' + sizeLabel(v) + '</option>'; }).join('');
    }
    return '<option value="">Size</option>' +
      '<optgroup label="Kids">' + opts(ROSTER_KID_SIZES) + '</optgroup>' +
      '<optgroup label="Adult">' + opts(ROSTER_ADULT_SIZES) + '</optgroup>';
  }

  function addRow(focus) {
    const row = document.createElement('div');
    row.className = 'roster-row';
    row.innerHTML =
      '<input type="text" class="r-name" maxlength="40" placeholder="Name" autocomplete="off" aria-label="Name on jersey">' +
      '<input type="text" class="r-num" maxlength="3" inputmode="numeric" placeholder="No." autocomplete="off" aria-label="Jersey number">' +
      '<select class="r-size" aria-label="Size" aria-describedby="roster-error" aria-invalid="false">' + sizeOptions() + '</select>' +
      '<button type="button" class="r-remove" aria-label="Remove player">Remove</button>';
    rowsEl.appendChild(row);
    if (focus) row.querySelector('.r-name').focus();
  }

  /** Rows the customer actually filled in (completely empty rows are ignored). */
  function read() {
    return Array.prototype.map.call(rowsEl.querySelectorAll('.roster-row'), function (row) {
      return {
        el: row,
        name: row.querySelector('.r-name').value.trim(),
        number: row.querySelector('.r-num').value.trim(),
        size: row.querySelector('.r-size').value
      };
    }).filter(function (r) { return r.name || r.number || r.size; });
  }

  function summaryText() {
    const counts = {};
    read().forEach(function (r) { if (r.size) counts[r.size] = (counts[r.size] || 0) + 1; });
    return sizeSummary(counts, ', ');
  }

  function refresh() {
    headEl.classList.toggle('hidden', !rowsEl.children.length);
    Array.prototype.forEach.call(rowsEl.querySelectorAll('.roster-row'), function (row, index) {
      const player = index + 1;
      row.querySelector('.r-name').setAttribute('aria-label', 'Player ' + player + ' name on jersey');
      row.querySelector('.r-num').setAttribute('aria-label', 'Player ' + player + ' jersey number');
      row.querySelector('.r-size').setAttribute('aria-label', 'Player ' + player + ' size');
      row.querySelector('.r-remove').setAttribute('aria-label', 'Remove player ' + player);
    });
    const rows = read();
    if (!rows.length) { summaryEl.textContent = ''; errorEl.textContent = ''; return; }
    rows.forEach(function (r) {
      const sizeInput = r.el.querySelector('.r-size');
      if (r.size) {
        sizeInput.classList.remove('invalid');
        sizeInput.setAttribute('aria-invalid', 'false');
      }
    });
    if (rows.every(function (r) { return Boolean(r.size); })) errorEl.textContent = '';


    const seen = {};
    const dupes = [];
    rows.forEach(function (r) {
      if (!r.number) return;
      if (seen[r.number] && dupes.indexOf(r.number) === -1) dupes.push(r.number);
      seen[r.number] = true;
    });

    const warnings = [];
    if (dupes.length) warnings.push('Jersey number ' + dupes.join(', ') + ' is used more than once.');
    const requestedQuantity = Number(quantityEl.value);
    if (Number.isInteger(requestedQuantity) && requestedQuantity > 0 && rows.length !== requestedQuantity) {
      warnings.push('The order quantity is ' + requestedQuantity + ', but the roster lists ' + rows.length + ' players. Check whether extra pieces are needed.');
    }
    if (sizeBreakdownEl && sizeBreakdownEl.value.trim()) {
      warnings.push('You entered both a size breakdown and a player roster. Check that the two sets of sizes agree.');
    }
    summaryEl.innerHTML = '<strong>' + rows.length + ' player' + (rows.length !== 1 ? 's' : '') + '</strong>' +
      (summaryText() ? ' · ' + escapeHtml(summaryText()) : '') +
      warnings.map(function (warning) {
        return ' <span class="warn">' + escapeHtml(warning) + '</span>';
      }).join('');
  }

  rowsEl.addEventListener('input', refresh);
  rowsEl.addEventListener('change', refresh);
  quantityEl.addEventListener('input', refresh);
  sizeBreakdownEl.addEventListener('input', refresh);
  rowsEl.addEventListener('click', function (event) {
    const remove = event.target.closest('.r-remove');
    if (!remove) return;
    remove.closest('.roster-row').remove();
    refresh();
  });
  document.getElementById('roster-add').addEventListener('click', function () { addRow(true); refresh(); });
  document.getElementById('roster-add5').addEventListener('click', function () {
    for (let i = 0; i < 5; i++) addRow(i === 0);
    refresh();
  });

  return {
    summaryText: summaryText,
    /** Returns { rows: [{name, number, size}], error } and marks bad rows. */
    collect: function () {
      errorEl.textContent = '';
      const rows = read();
      let missingSize = false;
      rows.forEach(function (r) {
        const bad = !r.size;
        const sizeInput = r.el.querySelector('.r-size');
        sizeInput.classList.toggle('invalid', bad);
        sizeInput.setAttribute('aria-invalid', bad ? 'true' : 'false');
        if (bad) missingSize = true;
      });
      if (missingSize) {
        errorEl.textContent = 'Choose a size for every player you listed.';
        return { rows: [], error: errorEl.textContent };
      }
      return {
        rows: rows.map(function (r) { return { name: r.name, number: r.number, size: r.size }; }),
        error: ''
      };
    },
    reset: function () {
      rowsEl.innerHTML = '';
      errorEl.textContent = '';
      refresh();
    }
  };
}

/* ---------- Order form ---------- */

function setupOrderForm() {
  const form = document.getElementById('order-form');
  const submitBtn = document.getElementById('submit-btn');
  const message = document.getElementById('form-message');
  const closedBanner = document.getElementById('closed-banner');

  setupFileDrop();
  const roster = setupRoster();

  let siteOpen = true;
  let submitting = false;

  // Load availability immediately, then refresh while the page remains open.
  refreshSiteStatus();
  const siteStatusPoll = window.setInterval(refreshSiteStatus, 30000);

  function refreshSiteStatus() {
    return callApi('getSiteStatus', {})
      .then(function (res) {
        if (res && res.status === 'ok') applySiteStatus(res.open !== false);
      })
      .catch(function () {
        // The new-order endpoint enforces the setting server-side as well.
      });
  }

  function applySiteStatus(isOpen) {
    siteOpen = isOpen !== false;
    closedBanner.classList.toggle('show', !siteOpen);
    if (!submitting) {
      submitBtn.disabled = !siteOpen;
      submitBtn.textContent = siteOpen ? 'Send Order Request' : 'Orders Paused';
    }
  }

  function markClosed() {
    applySiteStatus(false);
  }

  function setFieldError(id, text) {
    const errorEl = document.getElementById(id + '-error');
    const inputEl = document.getElementById(id === 'designFile' ? 'design-file' : id);
    if (errorEl) errorEl.textContent = text;
    if (inputEl) {
      inputEl.classList.toggle('invalid', !!text);
      inputEl.setAttribute('aria-invalid', text ? 'true' : 'false');
    }
  }

  function clearFieldErrors() {
    document.querySelectorAll('.field-error').forEach(function (el) {
      el.textContent = '';
    });
    document.querySelectorAll('.field input, .field select, .field textarea').forEach(function (el) {
      el.classList.remove('invalid');
      el.setAttribute('aria-invalid', 'false');
    });
  }

  // Clear unfinished order details whenever the homepage is first shown or
  // restored after refresh/back navigation. Submitted orders remain in Sheets.
  function clearUnsubmittedOrderForm() {
    window.setTimeout(function () {
      form.reset();
      roster.reset();
      clearFieldErrors();

      if (message) {
        message.textContent = '';
        message.className = 'form-message';
      }

      var fileInput = document.getElementById('design-file');
      var chosen = document.getElementById('file-chosen');
      var chosenName = document.getElementById('file-chosen-name');
      var dropUi = document.getElementById('file-drop-ui');
      if (fileInput) fileInput.value = '';
      if (chosen) chosen.classList.add('hidden');
      if (chosenName) chosenName.textContent = '';
      if (dropUi) dropUi.style.display = '';

      submitting = false;
      if (siteOpen) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Send Order Request';
      } else {
        markClosed();
      }
    }, 0);
  }

  form.setAttribute('autocomplete', 'on');
  clearUnsubmittedOrderForm();
  window.addEventListener('pageshow', function (event) {
    // Preserve an unfinished form when the browser restores this page from BFCache.
    if (!event.persisted) clearUnsubmittedOrderForm();
  });

  function isValidContact(value) {
    const digitsOnly = value.replace(/\s/g, '');
    const looksLikePhone = /^[\d\-+()]{7,15}$/.test(digitsOnly);
    const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    return looksLikePhone || looksLikeEmail;
  }

  // Validate on blur for quick feedback.
  ['name', 'contact', 'itemType', 'quantity'].forEach(function (id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('blur', function () {
      const value = el.value.trim();
      if (!value) {
        setFieldError(id, 'Required.');
      } else if (id === 'contact' && !isValidContact(value)) {
        setFieldError(id, 'Enter a valid phone or email.');
      } else if (id === 'quantity' && (!Number.isInteger(Number(value)) || Number(value) < 1 || Number(value) > 1000)) {
        setFieldError(id, 'Enter a whole number from 1 to 1000.');
      } else {
        setFieldError(id, '');
      }
    });
  });

  document.getElementById('deadline').min = phToday();

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (submitting) return;

    clearFieldErrors();
    message.className = 'form-message';

    const name = document.getElementById('name').value.trim();
    const contact = document.getElementById('contact').value.trim();
    const itemType = document.getElementById('itemType').value;
    const quantity = document.getElementById('quantity').value.trim();
    const deadline = document.getElementById('deadline').value;

    let valid = true;
    if (!name) { setFieldError('name', 'Required.'); valid = false; }
    if (!contact) {
      setFieldError('contact', 'Required.'); valid = false;
    } else if (!isValidContact(contact)) {
      setFieldError('contact', 'Enter a valid phone or email.'); valid = false;
    }
    if (!itemType) { setFieldError('itemType', 'Required.'); valid = false; }
    if (!quantity || !Number.isInteger(Number(quantity)) || Number(quantity) < 1 || Number(quantity) > 1000) {
      setFieldError('quantity', 'Enter a whole number from 1 to 1000.'); valid = false;
    }
    const designInput = document.getElementById('design-file');
    const selectedDesign = designInput && designInput.files && designInput.files[0];
    const designError = validateDesignFile_(selectedDesign);
    if (designError) {
      setFieldError('designFile', designError);
      valid = false;
    }
    if (deadline && deadline < phToday()) { setFieldError('deadline', 'Cannot be in the past.'); valid = false; }

    const rosterResult = roster.collect();
    if (rosterResult.error) valid = false;

    if (!valid) {
      const firstInvalid = form.querySelector('[aria-invalid="true"]');
      if (firstInvalid) firstInvalid.focus();
      return;
    }

    if (!siteOpen) {
      message.className = 'form-message error show';
      message.textContent = 'Sorry, orders are currently paused. Please check back later.';
      return;
    }

    const payload = {
      name: name,
      contact: contact,
      website: document.getElementById('website').value.trim(),
      itemType: itemType,
      quantity: quantity,
      sizes: document.getElementById('sizes').value.trim() || roster.summaryText(),
      details: document.getElementById('details').value.trim(),
      deadline: deadline,
      budget: document.getElementById('budget').value
    };

    submitting = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Sending…';

    // Re-check the site status right before sending, in case it changed
    // while the customer was filling out the form.
    callApi('getSiteStatus', {})
      .then(function (statusRes) {
        if (statusRes && statusRes.status === 'ok') {
          applySiteStatus(statusRes.open !== false);
        }
        if (!siteOpen) {
          submitting = false;
          applySiteStatus(false);
          message.className = 'form-message error show';
          message.textContent = 'Ordering is currently paused. Please try again later.';
          return;
        }
        submitOrder(payload, rosterResult.rows);
      })
      .catch(function () {
        submitOrder(payload, rosterResult.rows);
      });
  });

  function submitOrder(payload, rosterRows) {
    callApi('newOrder', payload)
      .then(function (res) {
        if (!res || res.status !== 'ok') {
          submitting = false;
          submitBtn.disabled = false;
          submitBtn.textContent = 'Send Order Request';
          message.className = 'form-message error show';
          message.textContent = (res && res.message) || 'Something went wrong. Please try again.';
          return;
        }

        const orderId = res.orderId;
        // Keep the form locked until roster/file handling is complete. The order
        // is already saved, so another submit here could create a duplicate.
        submitBtn.disabled = true;
        submitBtn.textContent = 'Finishing…';

        // Capture what we still need, then clear the form straight away.
        const fileInput = document.getElementById('design-file');
        const chosenFile = fileInput && fileInput.files && fileInput.files[0];

        message.className = 'form-message uploading show';
        message.textContent = 'Order received. Saving your details…';

        // 1) team roster (needs the one-time upload token), 2) design file,
        // 3) redirect. The roster goes first because the file upload uses up the token.
        const rosterStep = rosterRows && rosterRows.length
          ? callApi('saveRoster', { orderId: orderId, uploadToken: res.uploadToken, roster: rosterRows }, 30000)
              .then(function (r) { return !!(r && r.status === 'ok'); })
              .catch(function () { return false; })
          : Promise.resolve(true);

        rosterStep.then(function (rosterOk) {
          const note = rosterOk ? '' : ' Your player list could not be saved — please send it to us as a message on the next page.';
          const delay = rosterOk ? 1200 : 5000;

          if (chosenFile) {
            message.textContent = 'Order received. Uploading your design file…' + note;
            return uploadDesignFile(chosenFile, orderId, res.uploadToken)
              .then(function () {
                redirect(orderId, payload.contact, note);
              })
              .catch(function (uploadError) {
                const uploadWarning = 'Your order was saved, but the design file upload could not be confirmed. Please contact the shop and provide the file if it is missing.';
                const detail = uploadError && uploadError.message ? ' Upload detail: ' + uploadError.message : '';
                redirect(orderId, payload.contact, [note, uploadWarning + detail].filter(Boolean).join(' '));
              });
          }
          redirect(orderId, payload.contact, note);
        });

        form.reset();
        roster.reset();
        // Clear the file drop UI after reset
        var chosen = document.getElementById('file-chosen');
        var dropUi = document.getElementById('file-drop-ui');
        if (chosen) chosen.classList.add('hidden');
        if (dropUi) dropUi.style.display = '';
      })
      .catch(function (requestError) {
        // A lost response does not prove the order failed. Keep the form locked
        // so a second click cannot create a duplicate order.
        submitting = true;
        submitBtn.disabled = true;
        submitBtn.textContent = 'Confirmation pending';
        message.className = 'form-message error show';
        message.textContent = 'We could not confirm the order response. It may still have been received. Do not submit again yet. Please check with the shop first. ' +
          (requestError && requestError.message ? 'Connection detail: ' + requestError.message : '');
      });
  }

  function redirect(orderId, contact, note) {
    // Keep contact details out of the URL. The tracking page consumes this once
    // it has successfully verified the matching order.
    let trackingDetailsSaved = false;
    try {
      sessionStorage.setItem('jt_pending_lookup', JSON.stringify({
        orderId: orderId,
        contact: contact,
        savedAt: Date.now()
      }));
      trackingDetailsSaved = true;
    } catch (storageError) {}

    message.className = 'form-message success show';
    message.textContent = '';
    const confirmation = document.createElement('div');
    confirmation.className = 'order-confirmation';

    const heading = document.createElement('h3');
    heading.textContent = 'Your order request has been received';
    heading.tabIndex = -1;
    confirmation.appendChild(heading);

    const intro = document.createElement('p');
    intro.textContent = 'Keep this Order ID so you can return to your order at any time.';
    confirmation.appendChild(intro);

    const idLabel = document.createElement('span');
    idLabel.className = 'order-confirmation-label';
    idLabel.textContent = 'YOUR ORDER ID';
    confirmation.appendChild(idLabel);

    const idValue = document.createElement('code');
    idValue.className = 'order-confirmation-id';
    idValue.textContent = orderId;
    idValue.tabIndex = 0;
    idValue.setAttribute('aria-label', 'Order ID ' + orderId);
    confirmation.appendChild(idValue);

    const actions = document.createElement('div');
    actions.className = 'order-confirmation-actions';
    const copyButton = document.createElement('button');
    copyButton.type = 'button';
    copyButton.className = 'btn btn-line';
    copyButton.textContent = 'Copy Order ID';
    actions.appendChild(copyButton);
    const trackLink = document.createElement('a');
    trackLink.className = 'btn btn-primary';
    trackLink.href = 'lookup.html';
    trackLink.textContent = 'Track My Order';
    actions.appendChild(trackLink);
    confirmation.appendChild(actions);

    const copyFeedback = document.createElement('p');
    copyFeedback.className = 'order-confirmation-feedback';
    copyFeedback.setAttribute('role', 'status');
    copyFeedback.setAttribute('aria-live', 'polite');
    copyButton.addEventListener('click', function () {
      function copied() {
        copyButton.textContent = 'Copied';
        copyFeedback.textContent = 'Order ID copied. Keep it until your order is complete.';
      }
      function fallback() {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(idValue);
        selection.removeAllRanges();
        selection.addRange(range);
        let success = false;
        try { success = document.execCommand('copy'); } catch (copyError) {}
        if (success) {
          selection.removeAllRanges();
          copied();
        } else {
          copyFeedback.textContent = 'Automatic copying was blocked. Your Order ID is selected; press Ctrl+C or copy it manually on your phone.';
        }
      }
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(orderId).then(copied).catch(fallback);
      } else {
        fallback();
      }
    });
    confirmation.appendChild(copyFeedback);

    if (!trackingDetailsSaved) {
      const storageNote = document.createElement('p');
      storageNote.className = 'order-confirmation-note';
      storageNote.textContent = 'Your browser could not save the tracking details. Enter this Order ID and the same phone number or email manually on the tracking page.';
      confirmation.appendChild(storageNote);
    }
    if (note) {
      const noteText = document.createElement('p');
      noteText.className = 'order-confirmation-note';
      noteText.textContent = note;
      confirmation.appendChild(noteText);
    }
    message.appendChild(confirmation);
    heading.focus();
  }
}
