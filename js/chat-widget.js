/*
 * chat-widget.js
 * Floating "Chat with us" button for index.html. Anyone can message the shop,
 * with or without an order. The conversation is remembered in this browser, so
 * a visitor who comes back sees the reply.
 */
(function () {
  const STORE_KEY = 'jt_chat';
  const SEEN_KEY = 'jt_chat_seen';
  const OPEN_POLL_MS = 15000;
  const CLOSED_POLL_MS = 60000;

  function readJson(key) {
    try { return JSON.parse(localStorage.getItem(key)) || null; } catch (e) { return null; }
  }
  function writeValue(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    } catch (e) { /* storage blocked — chat still works until the page closes */ }
  }
  function readSeen() {
    try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch (e) { return 0; }
  }

  let state = readJson(STORE_KEY); // { chatId, chatToken, name } once a chat exists
  let isOpen = false;
  let timer = null;

  const root = document.createElement('div');
  root.className = 'cw';
  root.innerHTML =
    '<div class="cw-panel cw-hide" id="cw-panel" role="dialog" aria-labelledby="cw-title" tabindex="-1">' +
      '<div class="cw-head"><div><strong id="cw-title">Jueh Tailoring</strong><small>Chat with us</small></div>' +
        '<button type="button" class="cw-close" aria-label="Close chat">✕</button></div>' +
      '<div class="cw-view cw-start">' +
        '<p class="cw-intro">Hi! 👋 Ask us anything about custom jerseys and uniforms. We\'ll reply right here.</p>' +
        '<div><label for="cw-name">Your name</label><input type="text" id="cw-name" maxlength="60" autocomplete="name"></div>' +
        '<div><label for="cw-contact">Phone or email</label><input type="text" id="cw-contact" maxlength="150" autocomplete="tel" placeholder="So we can reach you"></div>' +
        '<div><label for="cw-first">Message</label><textarea id="cw-first" rows="3" maxlength="1000" placeholder="Type your question…"></textarea></div>' +
        '<button type="button" class="cw-btn cw-begin">Start chat</button>' +
        '<div class="cw-error cw-start-error" role="alert" aria-live="polite"></div>' +
        '<p class="cw-note">We use your contact only so we can reply to you.</p>' +
      '</div>' +
      '<div class="cw-view cw-convo cw-hide">' +
        '<div class="cw-thread" role="log" aria-label="Chat messages" aria-live="polite" aria-relevant="additions text"></div>' +
        '<div class="cw-compose"><textarea rows="2" maxlength="1000" placeholder="Type a message…" aria-label="Message"></textarea>' +
          '<button type="button" class="cw-btn cw-send">Send</button></div>' +
        '<div class="cw-error cw-convo-error" role="alert" aria-live="polite"></div>' +
      '</div>' +
    '</div>' +
    '<button type="button" class="cw-fab" aria-controls="cw-panel" aria-label="Open chat with Jueh Tailoring" aria-expanded="false">Chat with us<span class="cw-dot cw-hide" aria-hidden="true"></span></button>';
  document.body.appendChild(root);

  const $ = function (sel) { return root.querySelector(sel); };
  const panel = $('.cw-panel'), fab = $('.cw-fab'), dot = $('.cw-dot');
  const startView = $('.cw-start'), convoView = $('.cw-convo');
  const thread = $('.cw-thread'), input = $('.cw-compose textarea'), sendBtn = $('.cw-send');
  const beginBtn = $('.cw-begin'), startError = $('.cw-start-error'), convoError = $('.cw-convo-error');

  function validContact(value) {
    const looksLikePhone = /^[\d\-+()\s.]{7,20}$/.test(value) && value.replace(/\D/g, '').length >= 7;
    const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    return looksLikePhone || looksLikeEmail;
  }

  function showStart(message) {
    startView.classList.remove('cw-hide');
    convoView.classList.add('cw-hide');
    startError.textContent = message || '';
    if (state && state.name && !$('#cw-name').value) $('#cw-name').value = state.name;
  }

  function showConvo() {
    startView.classList.add('cw-hide');
    convoView.classList.remove('cw-hide');
  }

  function resetChat(message) {
    const name = state && state.name;
    state = name ? { name: name } : null;
    writeValue(STORE_KEY, state);
    writeValue(SEEN_KEY, '0');
    dot.classList.add('cw-hide');
    showStart(message);
  }

  function schedule() {
    clearInterval(timer);
    timer = null;
    if (!state || !state.chatId) return;
    timer = setInterval(function () {
      if (!document.hidden) fetchThread();
    }, isOpen ? OPEN_POLL_MS : CLOSED_POLL_MS);
  }

  function fetchThread() {
    if (!state || !state.chatId) return Promise.resolve();
    return callApi('chatGet', { chatId: state.chatId, chatToken: state.chatToken })
      .then(function (res) {
        if (!res || res.status !== 'ok') {
          if (res && res.message === 'Chat not found.') resetChat('Your earlier chat has expired. Start a new one below.');
          return;
        }
        const replies = res.messages.filter(function (m) { return m.sender === 'owner'; }).length;
        if (isOpen) {
          const atBottom = !thread.dataset.loaded ||
            thread.scrollHeight - thread.scrollTop - thread.clientHeight < 40;
          thread.innerHTML = renderThread(res.messages, 'customer');
          thread.dataset.loaded = '1';
          if (atBottom) thread.scrollTop = thread.scrollHeight;
          writeValue(SEEN_KEY, String(replies));
          dot.classList.add('cw-hide');
        } else if (replies > readSeen()) {
          dot.classList.remove('cw-hide');
        }
      })
      .catch(function () { /* offline — try again on the next tick */ });
  }

  function openPanel() {
    isOpen = true;
    panel.classList.remove('cw-hide');
    fab.setAttribute('aria-expanded', 'true');
    dot.classList.add('cw-hide');
    if (state && state.chatId) {
      showConvo();
      thread.innerHTML = '<div class="chat-empty">Loading…</div>';
      delete thread.dataset.loaded;
      fetchThread();
      input.focus();
    } else {
      showStart('');
      $('#cw-name').focus();
    }
    schedule();
  }

  function closePanel() {
    isOpen = false;
    panel.classList.add('cw-hide');
    fab.setAttribute('aria-expanded', 'false');
    fab.setAttribute('aria-label', 'Open chat with Jueh Tailoring');
    schedule();
    fab.focus();
  }

  function begin() {
    const name = $('#cw-name').value.trim();
    const contact = $('#cw-contact').value.trim();
    const text = $('#cw-first').value.trim();
    startError.textContent = '';
    if (!name) { startError.textContent = 'Please enter your name.'; return; }
    if (!validContact(contact)) { startError.textContent = 'Enter a valid phone number or email so we can reach you.'; return; }
    if (!text) { startError.textContent = 'Type your message first.'; return; }

    beginBtn.disabled = true;
    beginBtn.textContent = 'Starting…';
    callApi('chatStart', { name: name, contact: contact, text: text })
      .then(function (res) {
        beginBtn.disabled = false;
        beginBtn.textContent = 'Start chat';
        if (!res || res.status !== 'ok') {
          startError.textContent = (res && res.message) || 'Could not start the chat. Please try again.';
          return;
        }
        state = { chatId: res.chatId, chatToken: res.chatToken, name: name };
        writeValue(STORE_KEY, state);
        writeValue(SEEN_KEY, '0');
        $('#cw-first').value = '';
        showConvo();
        thread.innerHTML = '';
        delete thread.dataset.loaded;
        fetchThread();
        schedule();
      })
      .catch(function () {
        beginBtn.disabled = false;
        beginBtn.textContent = 'Start chat';
        startError.textContent = 'We could not confirm whether your chat started. Refresh and check before starting another chat.';
      });
  }

  function send() {
    const text = input.value.trim();
    convoError.textContent = '';
    if (!text || sendBtn.disabled) return;

    sendBtn.disabled = true;
    sendBtn.textContent = 'Sending…';
    callApi('chatSend', { chatId: state.chatId, chatToken: state.chatToken, text: text })
      .then(function (res) {
        sendBtn.disabled = false;
        sendBtn.textContent = 'Send';
        if (!res || res.status !== 'ok') {
          if (res && res.message === 'Chat not found.') {
            resetChat('Your earlier chat has expired. Start a new one below.');
          } else {
            convoError.textContent = (res && res.message) || 'Could not send your message.';
          }
          return;
        }
        input.value = '';
        fetchThread();
      })
      .catch(function () {
        sendBtn.disabled = false;
        sendBtn.textContent = 'Send';
        convoError.textContent = 'We could not confirm whether your message was sent. Check the conversation before sending it again.';
      });
  }

  fab.addEventListener('click', function () {
    if (isOpen) closePanel();
    else {
      fab.setAttribute('aria-label', 'Close chat with Jueh Tailoring');
      openPanel();
    }
  });
  $('.cw-close').addEventListener('click', closePanel);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && isOpen) closePanel(); });
  beginBtn.addEventListener('click', begin);
  sendBtn.addEventListener('click', send);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  });

  // Returning visitor: check quietly for a reply and show the dot if there is one.
  if (state && state.chatId) {
    fetchThread();
    schedule();
  }
})();
