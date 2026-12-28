/*
 * Anonymous first-party website visit counter.
 * One visit is recorded per browser-tab session. No names, contact details,
 * full referrer URLs, IP addresses, or device fingerprints are sent by this code.
 */
(function () {
  if (typeof window.callApi !== 'function') return;

  function createVisitorId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }

    var bytes = new Uint8Array(16);
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      window.crypto.getRandomValues(bytes);
    } else {
      for (var i = 0; i < bytes.length; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }

    return Array.prototype.map.call(bytes, function (value) {
      return ('0' + value.toString(16)).slice(-2);
    }).join('');
  }

  function getVisitorId() {
    var key = 'jt_anonymous_visit_session';
    try {
      var existing = window.sessionStorage.getItem(key);
      if (existing && /^[0-9a-f-]{32,40}$/i.test(existing)) return existing;

      var created = createVisitorId();
      window.sessionStorage.setItem(key, created);
      return created;
    } catch (error) {
      // Storage restrictions should never interfere with the customer website.
      return createVisitorId();
    }
  }

  function getEntryPage() {
    var path = String(window.location.pathname || '').toLowerCase();
    if (/\/lookup\.html$/.test(path)) return 'Order tracking';
    if (/\/policy\.html$/.test(path)) return 'Privacy & terms';
    return 'Home';
  }

  function getReferrerDomain() {
    try {
      if (!document.referrer) return '';
      return new URL(document.referrer).hostname.toLowerCase().replace(/^www\./, '').slice(0, 120);
    } catch (error) {
      return '';
    }
  }

  try {
    window.callApi('recordWebsiteVisit', {
      visitorId: getVisitorId(),
      page: getEntryPage(),
      referrer: getReferrerDomain()
    }, 10000).catch(function () {
      // Analytics is optional; a logging failure must not affect the website.
    });
  } catch (error) {
    // Do not block navigation if analytics cannot start.
  }
})();
