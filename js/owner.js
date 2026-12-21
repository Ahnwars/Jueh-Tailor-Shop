/*
 * owner.js
 * Behaviour for owner.html — passcode gate, then hands off to OrderBoard.
 */

document.addEventListener('DOMContentLoaded', function () {
  const gate = document.getElementById('gate');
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

  const board = new OrderBoard({
    listEl: document.getElementById('order-list'),
    pagerEl: document.getElementById('pager'),
    countEl: document.getElementById('order-count'),
    searchEl: document.getElementById('search-box'),
    statusFilterEl: document.getElementById('status-filter'),
    getPasscode: function () { return savedPasscode; }
  });

  setupSiteToggle();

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
    siteControl.classList.remove('hidden');
    siteToggle.disabled = true;
    loadSiteStatus();
    board.setOrders(orders);
    resetInactivityTimer();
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
        showDashboard(res.orders || []);
      })
      .catch(function () {
        loginBtn.disabled = false;
        loginBtn.textContent = 'Enter';
        gateError.textContent = 'Connection error. Try again.';
      });
  }

  loginBtn.addEventListener('click', login);
  passcodeInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') login();
  });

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

  // Require a fresh passcode after every page load.
  sessionStorage.removeItem('ownerPasscode');
});
