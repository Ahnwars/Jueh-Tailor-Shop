/*
 * admin.js
 * Owner/admin sign-in and site controls.
 *
 * Credentials are checked by Apps Script, never by browser-side constants.
 * The passcode stays in memory only and is revalidated by the backend for
 * every protected operation.
 */

document.addEventListener('DOMContentLoaded', function () {
  const gate = document.getElementById('gate');
  const dashboard = document.getElementById('dashboard');
  const gateError = document.getElementById('gate-error');
  const logoutBtn = document.getElementById('logout-btn');
  const siteControl = document.getElementById('site-control');

  let isAdmin = false;
  let apiPasscode = '';
  let siteOpen = true;
  let toggling = false;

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

  function setupTabs() {
    document.querySelectorAll('.tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        document.querySelectorAll('.tab').forEach(function (item) { item.classList.remove('active'); });
        document.querySelectorAll('.tab-pane').forEach(function (pane) { pane.classList.remove('active'); });
        tab.classList.add('active');
        document.getElementById('tab-' + tab.dataset.tab).classList.add('active');
        gateError.textContent = '';
      });
    });
  }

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

    ownerInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') ownerBtn.click();
    });
    adminInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') adminBtn.click();
    });
  }

  function setButtonBusy(button, busy, label) {
    button.disabled = busy;
    button.textContent = busy ? 'Checking…' : label;
  }

  function enterDashboard(orders) {
    gate.classList.add('hidden');
    dashboard.classList.remove('hidden');
    logoutBtn.classList.remove('hidden');

    if (isAdmin) {
      siteControl.classList.remove('hidden');
      loadSiteStatus();
    } else {
      siteControl.classList.add('hidden');
    }

    board.setOrders(orders || []);
  }

  function loginAsOwner(passcode, button) {
    if (!passcode) {
      gateError.textContent = 'Enter your passcode.';
      return;
    }

    gateError.textContent = '';
    setButtonBusy(button, true, 'Enter as Owner');

    postApi('getOrders', { passcode: passcode })
      .then(function (response) {
        if (!response || response.status !== 'ok') {
          gateError.textContent = (response && response.message) || 'Owner access was denied.';
          return;
        }

        isAdmin = false;
        apiPasscode = passcode;
        enterDashboard(response.orders);
      })
      .catch(function (error) {
        gateError.textContent = (error && error.message) || 'Could not reach the order service.';
      })
      .finally(function () {
        setButtonBusy(button, false, 'Enter as Owner');
      });
  }

  function loginAsAdmin(passcode, button) {
    if (!passcode) {
      gateError.textContent = 'Enter your passcode.';
      return;
    }

    gateError.textContent = '';
    setButtonBusy(button, true, 'Enter as Admin');

    // verifyAdmin is a small server-side action added by the companion
    // Apps Script patch. It checks the Script Property, not this browser.
    postApi('verifyAdmin', { passcode: passcode })
      .then(function (auth) {
        if (!auth || auth.status !== 'ok') {
          throw new Error((auth && auth.message) || 'Admin access was denied.');
        }
        return postApi('getOrders', { passcode: passcode });
      })
      .then(function (response) {
        if (!response || response.status !== 'ok') {
          throw new Error((response && response.message) || 'Could not load orders.');
        }

        isAdmin = true;
        apiPasscode = passcode;
        enterDashboard(response.orders);
      })
      .catch(function (error) {
        gateError.textContent = (error && error.message) || 'Could not reach the order service.';
      })
      .finally(function () {
        setButtonBusy(button, false, 'Enter as Admin');
      });
  }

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

      postApi('setSiteStatus', {
        passcode: apiPasscode,
        open: wantsOpen ? 'true' : 'false'
      })
        .then(function (response) {
          if (!response || response.status !== 'ok') {
            throw new Error((response && response.message) || 'Site status update failed.');
          }
          siteOpen = wantsOpen;
          updateToggleUI();
        })
        .catch(function (error) {
          toggle.checked = siteOpen;
          document.getElementById('site-status-desc').textContent =
            (error && error.message) || 'Could not update site status.';
        })
        .finally(function () {
          toggling = false;
        });
    });
  }

  function loadSiteStatus() {
    document.getElementById('site-status-desc').textContent = 'Loading…';
    callApi('getSiteStatus', {})
      .then(function (response) {
        if (!response || response.status !== 'ok') {
          throw new Error('The site status response was invalid.');
        }
        siteOpen = response.open !== false;
        updateToggleUI();
      })
      .catch(function (error) {
        document.getElementById('site-status-desc').textContent =
          (error && error.message) || 'Could not load site status.';
      });
  }

  function updateToggleUI() {
    document.getElementById('site-toggle').checked = siteOpen;
    document.getElementById('toggle-label').textContent = siteOpen ? 'Open' : 'Closed';
    document.getElementById('site-status-desc').textContent = siteOpen
      ? 'Accepting new orders.'
      : 'Orders are paused — customers see a closed banner.';
  }

  function setupLogout() {
    logoutBtn.addEventListener('click', function () {
      isAdmin = false;
      apiPasscode = '';
      dashboard.classList.add('hidden');
      gate.classList.remove('hidden');
      logoutBtn.classList.add('hidden');
      siteControl.classList.add('hidden');
      document.getElementById('owner-passcode').value = '';
      document.getElementById('admin-passcode').value = '';
      gateError.textContent = '';
    });
  }
});
