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

  let savedPasscode = '';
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
    passcodeInput.value = '';
    gateError.textContent = message || '';
  }

  function showDashboard(orders) {
    gate.classList.add('hidden');
    dashboard.classList.remove('hidden');
    logoutBtn.classList.remove('hidden');
    board.setOrders(orders);
    resetInactivityTimer();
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
        sessionStorage.setItem('ownerPasscode', passcode);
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

  // Stay logged in across refreshes within the same tab session.
  const stored = sessionStorage.getItem('ownerPasscode');
  if (stored) {
    savedPasscode = stored;
    loginBtn.disabled = true;
    callApi('getOrders', { passcode: stored })
      .then(function (res) {
        loginBtn.disabled = false;
        if (res.status === 'ok') showDashboard(res.orders || []);
      })
      .catch(function () {
        loginBtn.disabled = false;
      });
  }
});
