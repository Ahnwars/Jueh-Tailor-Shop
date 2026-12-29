/*
 * owner.js
 * Behaviour for owner.html — passcode gate, then hands off to OrderBoard.
 */

document.addEventListener('DOMContentLoaded', function () {
  const gate = document.getElementById('gate');
  const workerPortal = isManagementPortal();
  const dashboard = document.getElementById('dashboard');
  const passcodeInput = document.getElementById('passcode');
  const loginBtn = document.getElementById('login-btn');
  const gateError = document.getElementById('gate-error');
  const logoutBtn = document.getElementById('logout-btn');
  const siteControl = document.getElementById('site-control');
  const siteToggle = document.getElementById('site-toggle');
  const toggleLabel = document.getElementById('toggle-label');
  const siteStatusDesc = document.getElementById('site-status-desc');

  let savedPasscode = '';
  let siteOpen = true;
  let togglingSite = false;
  let inactivityTimer = null;
  const INACTIVITY_LIMIT_MS = 15 * 60 * 1000;
  let visitorRefreshTimer = null;
  let websiteAnalyticsLoading = false;

  const board = new OrderBoard({
    listEl: document.getElementById('order-list'),
    pagerEl: document.getElementById('pager'),
    countEl: document.getElementById('order-count'),
    searchEl: document.getElementById('search-box'),
    statusFilterEl: document.getElementById('status-filter'),
    getPasscode: function () { return savedPasscode; }
  });

  setupSiteToggle();
  window.jtUpdateOwnerOverview = renderOwnerOverview;
  setupRecentOrderActions();
  setupVisitorAnalyticsControls();

  function formatOwnerMoney(value) {
    return (Number(value) || 0).toLocaleString('en-PH', {
      style: 'currency', currency: 'PHP', maximumFractionDigits: 0
    });
  }

  function ownerDayKey(value) {
    const date = new Date(value);
    if (isNaN(date.getTime())) return '';
    const phDate = new Date(date.getTime() + 8 * 60 * 60 * 1000);
    return phDate.getUTCFullYear() + '-' +
      String(phDate.getUTCMonth() + 1).padStart(2, '0') + '-' +
      String(phDate.getUTCDate()).padStart(2, '0');
  }

  function renderOwnerOverview(orders) {
    const list = Array.isArray(orders) ? orders : [];
    const statusCounts = { New: 0, Ongoing: 0, Done: 0 };
    let collected = 0;
    let agreed = 0;
    let balance = 0;
    let quotedOrders = 0;

    list.forEach(function (order) {
      const status = String(order['Status'] || 'New');
      if (Object.prototype.hasOwnProperty.call(statusCounts, status)) statusCounts[status]++;
      collected += Math.max(0, Number(order['Amount Paid']) || 0);
      const total = Math.max(0, Number(order['Agreed Total']) || 0);
      if (total > 0) {
        quotedOrders++;
        agreed += total;
        balance += Math.max(0, total - (Number(order['Amount Paid']) || 0));
      }
    });

    document.getElementById('metric-total-orders').textContent = list.length.toLocaleString('en-PH');
    document.getElementById('metric-active-orders').textContent = (statusCounts.New + statusCounts.Ongoing).toLocaleString('en-PH');
    document.getElementById('metric-completed-orders').textContent = statusCounts.Done.toLocaleString('en-PH');
    document.getElementById('metric-collected').textContent = formatOwnerMoney(collected);
    document.getElementById('finance-agreed').textContent = formatOwnerMoney(agreed);
    document.getElementById('finance-balance').textContent = formatOwnerMoney(balance);
    document.getElementById('finance-note').textContent = quotedOrders
      ? 'Based on ' + quotedOrders.toLocaleString('en-PH') + ' orders with an agreed total. Payments are amounts manually recorded by the shop.'
      : 'No agreed order totals have been recorded yet.';

    renderOwnerTrend(list);
    renderOwnerStatus(statusCounts, list.length);
    renderRecentOrders(list);

    const updated = document.getElementById('overview-updated');
    updated.textContent = new Date().toLocaleTimeString('en-PH', {
      hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila'
    });
  }

  function renderOwnerTrend(orders) {
    const counts = {};
    const days = [];
    const todayBase = new Date(Date.now() + 8 * 60 * 60 * 1000);
    for (let offset = 6; offset >= 0; offset--) {
      const day = new Date(Date.UTC(
        todayBase.getUTCFullYear(), todayBase.getUTCMonth(), todayBase.getUTCDate() - offset
      ));
      const key = day.getUTCFullYear() + '-' +
        String(day.getUTCMonth() + 1).padStart(2, '0') + '-' +
        String(day.getUTCDate()).padStart(2, '0');
      days.push({
        key: key,
        label: new Date(day.getTime()).toLocaleDateString('en-PH', {
          weekday: 'short', timeZone: 'UTC'
        })
      });
      counts[key] = 0;
    }

    orders.forEach(function (order) {
      const key = ownerDayKey(order['Timestamp']);
      if (Object.prototype.hasOwnProperty.call(counts, key)) counts[key]++;
    });

    const max = Math.max(1, ...days.map(function (day) { return counts[day.key]; }));
    document.getElementById('orders-trend-chart').innerHTML = days.map(function (day) {
      const count = counts[day.key];
      const height = Math.max(4, Math.round((count / max) * 100));
      return '<div class="owner-bar-column" title="' + count + ' orders">' +
        '<div class="owner-bar-value">' + count + '</div>' +
        '<div class="owner-bar-track"><span style="height:' + height + '%"></span></div>' +
        '<div class="owner-bar-label">' + escapeHtml(day.label) + '</div>' +
      '</div>';
    }).join('');
  }

  function renderOwnerStatus(counts, total) {
    const rows = [
      { key: 'New', label: 'New requests', className: 'new' },
      { key: 'Ongoing', label: 'In production', className: 'ongoing' },
      { key: 'Done', label: 'Completed', className: 'done' }
    ];
    document.getElementById('status-breakdown').innerHTML = rows.map(function (row) {
      const value = counts[row.key] || 0;
      const percent = total ? Math.round(value / total * 100) : 0;
      return '<div class="owner-status-row">' +
        '<div class="owner-status-meta"><span><i class="owner-status-dot ' + row.className + '"></i>' +
          row.label + '</span><strong>' + value + '</strong></div>' +
        '<div class="owner-status-track"><span class="' + row.className + '" style="width:' + percent + '%"></span></div>' +
      '</div>';
    }).join('');
  }

  function renderRecentOrders(orders) {
    const recent = orders.slice().sort(function (a, b) {
      return new Date(b['Timestamp'] || 0).getTime() - new Date(a['Timestamp'] || 0).getTime();
    }).slice(0, 5);
    const target = document.getElementById('recent-orders');
    if (!recent.length) {
      target.innerHTML = '<p class="owner-empty">No orders have been recorded yet.</p>';
      return;
    }
    target.innerHTML = recent.map(function (order) {
      const id = order['OrderID'] || order['Order ID'] || '';
      const name = order['Name'] || 'Customer';
      const item = order['Item Type'] || 'Order';
      const status = order['Status'] || 'New';
      return '<button type="button" class="owner-recent-row" data-open-order="' +
        escapeHtml(id) + '">' +
        '<span class="owner-recent-main"><strong>' + escapeHtml(name) + '</strong>' +
        '<small>' + escapeHtml(item) + ' · ' + escapeHtml(id) + '</small></span>' +
        '<span class="owner-recent-side"><b class="owner-status-chip ' +
          (status === 'Done' ? 'done' : status === 'Ongoing' ? 'ongoing' : 'new') + '">' +
          escapeHtml(status) + '</b><small>' + escapeHtml(formatDay(order['Timestamp'])) + '</small></span>' +
      '</button>';
    }).join('');
  }

  function setupVisitorAnalyticsControls() {
    const refreshButton = document.getElementById('refresh-visits');
    if (refreshButton) {
      refreshButton.addEventListener('click', loadWebsiteAnalytics);
    }
  }

  function formatVisitTimestamp(value) {
    const date = new Date(value);
    if (isNaN(date.getTime())) return 'Time unavailable';
    return date.toLocaleString('en-PH', {
      day: '2-digit',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'Asia/Manila'
    });
  }

  function loadWebsiteAnalytics() {
    if (!workerPortal || websiteAnalyticsLoading) return;

    websiteAnalyticsLoading = true;
    const refreshButton = document.getElementById('refresh-visits');
    const recentTarget = document.getElementById('recent-visits');
    if (refreshButton) {
      refreshButton.disabled = true;
      refreshButton.textContent = 'Updating…';
    }

    callApi('getWebsiteAnalytics', {}, 20000)
      .then(function (res) {
        if (!res || res.status !== 'ok') {
          const detail = res && res.message
            ? String(res.message).slice(0, 220)
            : 'The analytics service returned no usable response.';
          recentTarget.textContent = '';
          const error = document.createElement('p');
          error.className = 'owner-empty';
          error.textContent = 'Visitor statistics are unavailable. ' + detail;
          recentTarget.appendChild(error);
          return;
        }

        document.getElementById('visits-today').textContent =
          (Number(res.visitsToday) || 0).toLocaleString('en-PH');
        document.getElementById('visits-week').textContent =
          (Number(res.visitsLast7Days) || 0).toLocaleString('en-PH');
        document.getElementById('visits-total').textContent =
          (Number(res.visitsAllTime) || 0).toLocaleString('en-PH');

        const visits = Array.isArray(res.recentVisits) ? res.recentVisits : [];
        if (!visits.length) {
          recentTarget.innerHTML = '<p class="owner-empty">No website visits have been recorded yet.</p>';
        } else {
          recentTarget.innerHTML = visits.map(function (visit) {
            const page = escapeHtml(visit.page || 'Website');
            const referrer = String(visit.referrer || 'Direct');
            const source = referrer.toLowerCase() === 'direct'
              ? 'Direct visit'
              : 'Referred by ' + referrer;
            return '<div class="owner-visit-row">' +
              '<div class="owner-visit-main"><strong>' + page + '</strong>' +
              '<small>' + escapeHtml(source) + '</small></div>' +
              '<time>' + escapeHtml(formatVisitTimestamp(visit.timestamp)) + '</time>' +
            '</div>';
          }).join('');
        }

        document.getElementById('visits-updated').textContent =
          'Last refreshed at ' + new Date().toLocaleTimeString('en-PH', {
            hour: 'numeric',
            minute: '2-digit',
            timeZone: 'Asia/Manila'
          }) + '. Anonymous browser-tab visits; repeat loads are deduplicated for up to six hours.';
      })
      .catch(function () {
        recentTarget.innerHTML = '<p class="owner-empty">Could not load visitor statistics. Check the connection and refresh.</p>';
      })
      .finally(function () {
        websiteAnalyticsLoading = false;
        if (refreshButton) {
          refreshButton.disabled = false;
          refreshButton.textContent = 'Refresh';
        }
      });
  }

  function setupRecentOrderActions() {
    document.getElementById('recent-orders').addEventListener('click', function (event) {
      const button = event.target.closest('[data-open-order]');
      if (!button) return;
      const search = document.getElementById('search-box');
      document.getElementById('status-filter').value = '';
      search.value = button.getAttribute('data-open-order') || '';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('orders-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function clearInactivityTimer() {
    if (inactivityTimer) window.clearTimeout(inactivityTimer);
    inactivityTimer = null;
  }

  function resetInactivityTimer() {
    clearInactivityTimer();
    if (!savedPasscode) return;
    inactivityTimer = window.setTimeout(function () {
      logout('You were logged out after 15 minutes of inactivity. Sign in again to protect customer information.');
    }, INACTIVITY_LIMIT_MS);
  }

  function logout(message) {
    if (visitorRefreshTimer) window.clearInterval(visitorRefreshTimer);
    visitorRefreshTimer = null;
    if (workerPortal) {
      fetch('/api/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      }).catch(function () {}).finally(function () {
        window.location.replace('/');
      });
      return;
    }
    clearInactivityTimer();
    sessionStorage.removeItem('ownerPasscode');
    savedPasscode = '';
    dashboard.classList.add('hidden');
    gate.classList.remove('hidden');
    logoutBtn.classList.add('hidden');
    siteControl.classList.add('hidden');
    siteToggle.disabled = true;
    passcodeInput.value = '';
    gateError.textContent = message || '';
  }

  function showDashboard(orders) {
    gate.classList.add('hidden');
    dashboard.classList.remove('hidden');
    logoutBtn.classList.remove('hidden');
    if (workerPortal) {
      // Site shutdown is reserved for the admin role.
      siteControl.classList.add('hidden');
      siteToggle.disabled = true;
    } else {
      siteControl.classList.remove('hidden');
      siteToggle.disabled = true;
      loadSiteStatus();
    }
    renderOwnerOverview(orders || []);
    board.setOrders(orders);
    resetInactivityTimer();
    if (workerPortal) {
      loadWebsiteAnalytics();
      if (visitorRefreshTimer) window.clearInterval(visitorRefreshTimer);
      visitorRefreshTimer = window.setInterval(loadWebsiteAnalytics, 60000);
    }
  }

  function setupSiteToggle() {
    siteToggle.addEventListener('change', function () {
      if (togglingSite) {
        siteToggle.checked = siteOpen;
        return;
      }

      const wantsOpen = siteToggle.checked;
      const confirmed = window.confirm(
        wantsOpen
          ? 'Resume accepting new orders?'
          : 'Pause new orders? Customers will still be able to track existing orders and send messages.'
      );
      if (!confirmed) {
        siteToggle.checked = siteOpen;
        return;
      }

      togglingSite = true;
      siteToggle.disabled = true;
      siteStatusDesc.textContent = 'Updating order availability…';

      callApi('setSiteStatus', {
        passcode: savedPasscode,
        open: wantsOpen ? 'true' : 'false'
      }).then(function (res) {
        togglingSite = false;
        if (res && res.status === 'ok') {
          siteOpen = wantsOpen;
          updateSiteStatusUI();
        } else {
          siteToggle.checked = siteOpen;
          siteToggle.disabled = false;
          siteStatusDesc.textContent = (res && res.message) || 'Could not update order availability.';
        }
      }).catch(function () {
        togglingSite = false;
        siteToggle.checked = siteOpen;
        siteToggle.disabled = false;
        siteStatusDesc.textContent = 'Connection error. Order availability was not changed.';
      });
    });
  }

  function loadSiteStatus() {
    siteStatusDesc.textContent = 'Checking order availability…';
    siteToggle.disabled = true;
    callApi('getSiteStatus', {}).then(function (res) {
      if (!res || res.status !== 'ok') {
        siteStatusDesc.textContent = 'Could not load order availability. Refresh and sign in again.';
        return;
      }
      siteOpen = res.open !== false;
      updateSiteStatusUI();
    }).catch(function () {
      siteStatusDesc.textContent = 'Could not reach the site-status service. Refresh and sign in again.';
    });
  }

  function updateSiteStatusUI() {
    siteToggle.checked = siteOpen;
    toggleLabel.textContent = siteOpen ? 'Open' : 'Paused';
    siteStatusDesc.textContent = siteOpen
      ? 'New order requests are being accepted.'
      : 'New orders are paused. Tracking and messages remain available.';
    siteToggle.disabled = false;
  }

  function login() {
    const passcode = passcodeInput.value.trim();
    if (!passcode) {
      gateError.textContent = 'Enter your passcode.';
      return;
    }

    loginBtn.disabled = true;
    loginBtn.textContent = 'Checking…';

    callApi('getOrders', { passcode: passcode })
      .then(function (res) {
        loginBtn.disabled = false;
        loginBtn.textContent = 'Enter';

        if (res.status !== 'ok') {
          gateError.textContent = res.message || 'Wrong passcode.';
          return;
        }

        savedPasscode = passcode;
        passcodeInput.value = '';
        showDashboard(res.orders || []);
      })
      .catch(function () {
        loginBtn.disabled = false;
        loginBtn.textContent = 'Enter';
        gateError.textContent = 'Connection error. Try again.';
      });
  }

  if (workerPortal) {
    gateError.textContent = 'Checking your secure session…';
    callApi('getOrders', {}).then(function (res) {
      if (!res || res.status !== 'ok') {
        window.location.replace('/');
        return;
      }
      savedPasscode = 'worker-session';
      showDashboard(res.orders || []);
    }).catch(function () {
      window.location.replace('/');
    });
  } else {
    loginBtn.addEventListener('click', login);
    passcodeInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') login();
    });
  }

  logoutBtn.addEventListener('click', function () { logout('You have been logged out.'); });

  ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach(function (eventName) {
    document.addEventListener(eventName, resetInactivityTimer, { passive: true });
  });
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      hiddenAt = Date.now();
      clearInactivityTimer();
    } else if (hiddenAt) {
      const awayFor = Date.now() - hiddenAt;
      hiddenAt = 0;
      if (awayFor >= INACTIVITY_LIMIT_MS) {
        logout('You were logged out after being away for 15 minutes. Sign in again to protect customer information.');
      } else {
        resetInactivityTimer();
      }
    }
  });

  // The Worker owns the authenticated session; no browser passcode is stored.
  if (!workerPortal) sessionStorage.removeItem('ownerPasscode');
});
