/*
 * home.js
 * Behaviour for index.html: the consent popup, sticky header, mobile menu,
 * dark mode toggle, animated counters, FAQ accordion, and the order form.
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
    if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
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
    toggleBtn.textContent = saved === 'dark' ? '☀' : '🌙';
  }
  toggleBtn.addEventListener('click', function () {
    const goingDark = root.dataset.theme !== 'dark';
    root.dataset.theme = goingDark ? 'dark' : 'light';
    toggleBtn.textContent = goingDark ? '☀' : '🌙';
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

/* ---------- Animated stat counters ---------- */

function setupCounters() {
  const counters = document.querySelectorAll('[data-count-to]');
  const observer = new IntersectionObserver(
    function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        animateCounter(entry.target);
        observer.unobserve(entry.target);
      });
    },
    { threshold: 0.6 }
  );

  counters.forEach(function (el) {
    observer.observe(el);
  });
}

function animateCounter(el) {
  const target = Number(el.dataset.countTo);
  const duration = 1300;
  let start = null;

  function step(timestamp) {
    if (start === null) start = timestamp;
    const progress = Math.min((timestamp - start) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    el.textContent = Math.round(eased * target) + '+';
    if (progress < 1) requestAnimationFrame(step);
  }

  requestAnimationFrame(step);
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
      '<select class="r-size" aria-label="Size">' + sizeOptions() + '</select>' +
      '<button type="button" class="r-remove" aria-label="Remove player">✕</button>';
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
    const rows = read();
    if (!rows.length) { summaryEl.innerHTML = ''; return; }


    const seen = {};
    const dupes = [];
    rows.forEach(function (r) {
      if (!r.number) return;
      if (seen[r.number] && dupes.indexOf(r.number) === -1) dupes.push(r.number);
      seen[r.number] = true;
    });

    summaryEl.innerHTML = '<strong>' + rows.length + ' player' + (rows.length !== 1 ? 's' : '') + '</strong>' +
      (summaryText() ? ' · ' + escapeHtml(summaryText()) : '') +
      (dupes.length ? ' <span class="warn">⚠ Number ' + dupes.map(escapeHtml).join(', ') + ' is used more than once.</span>' : '');
  }

  rowsEl.addEventListener('input', refresh);
  rowsEl.addEventListener('change', refresh);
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
        r.el.querySelector('.r-size').classList.toggle('invalid', bad);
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

  // Check once on load so the banner shows immediately if orders are paused.
  callApi('getSiteStatus', {})
    .then(function (res) {
      if (res && res.status === 'ok' && res.open === false) {
        markClosed();
      }
    })
    .catch(function () {
      /* if the status check fails, just let people try to submit */
    });

  function markClosed() {
    siteOpen = false;
    closedBanner.classList.add('show');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Orders Paused';
  }

  function setFieldError(id, text) {
    const errorEl = document.getElementById(id + '-error');
    const inputEl = document.getElementById(id);
    if (errorEl) errorEl.textContent = text;
    if (inputEl) inputEl.classList.toggle('invalid', !!text);
  }

  function clearFieldErrors() {
    document.querySelectorAll('.field-error').forEach(function (el) {
      el.textContent = '';
    });
    document.querySelectorAll('.field input, .field select, .field textarea').forEach(function (el) {
      el.classList.remove('invalid');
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

  form.setAttribute('autocomplete', 'off');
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
      const errorEl = document.getElementById('designFile-error');
      if (errorEl) errorEl.textContent = designError;
      valid = false;
    }
    if (deadline && deadline < phToday()) { setFieldError('deadline', 'Cannot be in the past.'); valid = false; }

    const rosterResult = roster.collect();
    if (rosterResult.error) valid = false;

    if (!valid) return;

    if (!siteOpen) {
      message.className = 'form-message error show';
      message.textContent = 'Sorry, orders are currently paused. Please check back later.';
      return;
    }

    const payload = {
      name: name,
      contact: contact,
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
        if (statusRes && statusRes.status === 'ok' && statusRes.open === false) {
          submitting = false;
          submitBtn.disabled = false;
          submitBtn.textContent = 'Send Order Request';
          message.className = 'form-message error show';
          message.textContent = 'Ordering was just closed. Please try again later.';
          markClosed();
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
        message.textContent = '✅ Order received! Saving your details…';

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
                message.className = 'form-message success show';
                message.innerHTML = 'Order received and design file uploaded. Your Order ID is <strong>' +
                  escapeHtml(orderId) + '</strong>. Redirecting to tracking…';
                redirect(orderId, payload.contact, delay);
              })
              .catch(function (uploadError) {
                message.className = 'form-message error show';
                message.innerHTML = 'Your order was saved, but we could not confirm the design upload. Save this Order ID: <strong>' +
                  escapeHtml(orderId) + '</strong>. Please contact the shop and provide the file. ' +
                  escapeHtml(uploadError && uploadError.message ? uploadError.message : '');
                redirect(orderId, payload.contact, 7000);
              });
          }
          message.className = 'form-message ' + (rosterOk ? 'success' : 'error') + ' show';
          message.innerHTML = '✅ Order received! Your ID is <strong>' + escapeHtml(orderId) + '</strong> — redirecting…' + escapeHtml(note);
          redirect(orderId, payload.contact, delay);
        });

        form.reset();
        roster.reset();
        // Clear the file drop UI after reset
        var chosen = document.getElementById('file-chosen');
        var dropUi = document.getElementById('file-drop-ui');
        if (chosen) chosen.classList.add('hidden');
        if (dropUi) dropUi.style.display = '';
      })
      .catch(function () {
        submitting = false;
        submitBtn.disabled = false;
        submitBtn.textContent = 'Send Order Request';
        message.className = 'form-message error show';
        message.textContent = 'We could not confirm the order response. It may still have been received. Please check with the shop before submitting again.';
      });
  }

  function redirect(orderId, contact, delayMs) {
    setTimeout(function () {
      document.body.classList.add('leaving');
      setTimeout(function () {
        // Keep the contact out of the address bar, browser history, and copied URLs.
        try {
          sessionStorage.setItem('jt_pending_lookup', JSON.stringify({
            orderId: orderId,
            contact: contact
          }));
        } catch (storageError) {
          // The customer can still enter the Order ID and contact manually.
        }
        window.location.href = 'lookup.html';
      }, 300);
    }, delayMs || 1200);
  }
}
