/*
 * admin.js
 * Behaviour for admin.html — two-tab passcode gate (owner vs. admin),
 * the open/closed site toggle, and the OrderBoard.
 *
 * The Apps Script backend has two separate passcodes: OWNER_PASSCODE for
 * reading/updating orders, and ADMIN_PASSCODE for the site on/off switch.
 * An admin logs in with the admin passcode here, but order calls still go
 * out with the owner passcode, since that's what the backend expects.
 */

document.addEventListener('DOMContentLoaded', function () {
  const gate = document.getElementById('gate');
  const workerPortal = isManagementPortal();
  const dashboard = document.getElementById('dashboard');
  const gateError = document.getElementById('gate-error');
  const logoutBtn = document.getElementById('logout-btn');
  const siteControl = document.getElementById('site-control');

  let isAdmin = false;
  let apiPasscode = ''; // passcode sent with getOrders / updateOrder
  let siteOpen = true;
  let toggling = false;
  let inactivityTimer = null;
  const INACTIVITY_LIMIT_MS = 15 * 60 * 1000;

  const board = new OrderBoard({
    listEl: document.getElementById('order-list'),
    pagerEl: document.getElementById('pager'),
    countEl: document.getElementById('order-count'),
    searchEl: document.getElementById('search-box'),
    statusFilterEl: document.getElementById('status-filter'),
    getPasscode: function () { return apiPasscode; }
  });

  setupTabs();
  setupLogins();
  setupSiteToggle();
  setupLogout();

  /* ---------- Tabs ---------- */

  function setupTabs() {
    document.querySelectorAll('.tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        document.querySelectorAll('.tab').forEach(function (t) { t.classList.remove('active'); });
        document.querySelectorAll('.tab-pane').forEach(function (p) { p.classList.remove('active'); });
        tab.classList.add('active');
        document.getElementById('tab-' + tab.dataset.tab).classList.add('active');
        gateError.textContent = '';
      });
    });
  }

  /* ---------- Login ---------- */

  function setupLogins() {
    const ownerInput = document.getElementById('owner-passcode');
    const ownerBtn = document.getElementById('owner-login-btn');
    const adminInput = document.getElementById('admin-passcode');
    const adminBtn = document.getElementById('admin-login-btn');

    ownerBtn.addEventListener('click', function () {
      loginAsOwner(ownerInput.value.trim(), ownerBtn);
    });
    adminBtn.addEventListener('click', function () {
      loginAsAdmin(adminInput.value.trim(), adminBtn);
    });

    ownerInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') ownerBtn.click(); });
    adminInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') adminBtn.click(); });
  }

  function loginAsOwner(passcode, button) {
    if (!passcode) {
      gateError.textContent = 'Enter your passcode.';
      return;
    }

    button.disabled = true;
    button.textContent = 'Checking…';

    callApi('getOrders', { passcode: passcode })
      .then(function (res) {
        button.disabled = false;
        button.textContent = 'Enter as Owner';

        if (res.status !== 'ok') {
          gateError.textContent = res.message || 'Wrong passcode.';
          return;
        }

        isAdmin = false;
        apiPasscode = passcode;
        document.getElementById('owner-passcode').value = '';
        enterDashboard(res.orders || []);
      })
      .catch(function () {
        button.disabled = false;
        button.textContent = 'Enter as Owner';
        gateError.textContent = 'Connection error. Try again.';
      });
  }

  function loginAsAdmin(passcode, button) {
    if (!passcode) {
      gateError.textContent = 'Enter your passcode.';
      return;
    }

    button.disabled = true;
    button.textContent = 'Checking…';

    // This endpoint requires ADMIN_PASSCODE. An owner passcode cannot
    // open the admin dashboard or change public order availability.
    callApi('getAdminOrders', { passcode: passcode })
      .then(function (res) {
        button.disabled = false;
        button.textContent = 'Enter as Admin';

        if (res.status !== 'ok') {
          gateError.textContent = res.message || 'Invalid passcode.';
          return;
        }

        isAdmin = true;
        apiPasscode = passcode;
        document.getElementById('admin-passcode').value = '';
        enterDashboard(res.orders || []);
      })
      .catch(function () {
        button.disabled = false;
        button.textContent = 'Enter as Admin';
        gateError.textContent = 'Connection error. Try again.';
      });
  }

  function clearInactivityTimer() {
    if (inactivityTimer) window.clearTimeout(inactivityTimer);
    inactivityTimer = null;
  }

  function resetInactivityTimer() {
    clearInactivityTimer();
    if (!apiPasscode) return;
    inactivityTimer = window.setTimeout(function () {
      logout('You were logged out after 15 minutes of inactivity. Sign in again to protect customer information.');
    }, INACTIVITY_LIMIT_MS);
  }

  function logout(message) {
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
    sessionStorage.removeItem('adminGatePasscode');
    sessionStorage.removeItem('adminGateRole');
    isAdmin = false;
    apiPasscode = '';
    dashboard.classList.add('hidden');
    gate.classList.remove('hidden');
    logoutBtn.classList.add('hidden');
    siteControl.classList.add('hidden');
    document.getElementById('owner-passcode').value = '';
    document.getElementById('admin-passcode').value = '';
    gateError.textContent = message || '';
  }

  function enterDashboard(orders) {
    gate.classList.add('hidden');
    dashboard.classList.remove('hidden');
    logoutBtn.classList.remove('hidden');

    if (isAdmin) {
      siteControl.classList.remove('hidden');
      loadSiteStatus();
    }

    board.setOrders(orders);
    resetInactivityTimer();
  }

  /* ---------- Site open/closed toggle ---------- */

  function setupSiteToggle() {
    const toggle = document.getElementById('site-toggle');
    toggle.addEventListener('change', function () {
      if (toggling) {
        toggle.checked = siteOpen;
        return;
      }

      const wantsOpen = toggle.checked;
      const confirmed = window.confirm(
        wantsOpen ? 'Open the site to orders?' : 'Close the site? Customers will see a "closed" message.'
      );
      if (!confirmed) {
        toggle.checked = siteOpen;
        return;
      }

      toggling = true;
      document.getElementById('site-status-desc').textContent = 'Updating…';

      callApi('setSiteStatus', { passcode: apiPasscode, open: wantsOpen ? 'true' : 'false' })
        .then(function (res) {
          toggling = false;
          if (res && res.status === 'ok') {
            siteOpen = wantsOpen;
            updateToggleUI();
          } else {
            toggle.checked = siteOpen;
            document.getElementById('site-status-desc').textContent = 'Update failed.';
          }
        })
        .catch(function () {
          toggling = false;
          toggle.checked = siteOpen;
          document.getElementById('site-status-desc').textContent = 'Connection error.';
        });
    });
  }

  function loadSiteStatus() {
    document.getElementById('site-status-desc').textContent = 'Loading…';
    callApi('getSiteStatus', {})
      .then(function (res) {
        if (res && res.status === 'ok') {
          siteOpen = res.open !== false;
          updateToggleUI();
        }
      })
      .catch(function () {
        document.getElementById('site-status-desc').textContent = 'Could not load status.';
      });
  }

  function updateToggleUI() {
    document.getElementById('site-toggle').checked = siteOpen;
    document.getElementById('toggle-label').textContent = siteOpen ? 'Open' : 'Closed';
    document.getElementById('site-status-desc').textContent = siteOpen
      ? 'Accepting new orders.'
      : 'Orders are paused — customers see a closed banner.';
  }

  /* ---------- Logout + session restore ---------- */

  function setupLogout() {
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
  }

  if (workerPortal) {
    gateError.textContent = 'Checking your secure session…';
    callApi('getAdminOrders', {}).then(function (res) {
      if (!res || res.status !== 'ok') {
        window.location.replace('/');
        return;
      }
      isAdmin = true;
      apiPasscode = 'worker-session';
      enterDashboard(res.orders || []);
    }).catch(function () {
      window.location.replace('/');
    });
  } else {
    // Legacy passcode flow is retained only for non-Worker development pages.
    sessionStorage.removeItem('adminGatePasscode');
    sessionStorage.removeItem('adminGateRole');
  }
});
