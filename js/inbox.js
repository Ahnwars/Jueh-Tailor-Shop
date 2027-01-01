/*
 * inbox.js
 * "Website chats" panel for owner.html and admin.html: conversations from
 * visitors who messaged the shop from the site (with or without an order).
 * Started by OrderBoard.setOrders after login; stops by itself on logout.
 */

function contactLink(contact) {
  const text = String(contact || '');
  if (text.indexOf('@') !== -1) {
    return '<a href="mailto:' + escapeHtml(text) + '">' + escapeHtml(text) + '</a>';
  }
  const digits = text.replace(/[^\d+]/g, '');
  return digits ? '<a href="tel:' + escapeHtml(digits) + '">' + escapeHtml(text) + '</a>' : escapeHtml(text);
}

function Inbox(options) {
  const self = this;
  this.el = options.el;
  this.getPasscode = options.getPasscode;
  this.chats = [];
  this.openId = null;
  this.timer = null;
  this.built = false;

  this.el.addEventListener('click', function (event) {
    const btn = event.target.closest('[data-act]');
    if (!btn) return;
    if (btn.dataset.act === 'inbox-toggle') self.toggle();
    else if (btn.dataset.act === 'inbox-open') self.openChat(btn.dataset.chatId);
    else if (btn.dataset.act === 'inbox-back') self.closeChat();
    else if (btn.dataset.act === 'inbox-send') self.send();
  });
  this.el.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' && !event.shiftKey && event.target.classList.contains('chat-input')) {
      event.preventDefault();
      self.send();
    }
  });
}

Inbox.prototype.build = function () {
  this.el.innerHTML =
    '<div class="inbox">' +
      '<button type="button" class="chat-toggle inbox-toggle" data-act="inbox-toggle" aria-expanded="false" aria-controls="inbox-panel">' +
        'Website chats <span class="chat-badge hidden" aria-live="polite" aria-atomic="true"></span></button>' +
      '<div class="inbox-panel hidden" id="inbox-panel">' +
        '<div class="inbox-list"></div>' +
        '<div class="inbox-chat hidden">' +
          '<div class="inbox-chat-head">' +
            '<button type="button" class="file-link" data-act="inbox-back">← All chats</button>' +
            '<div class="inbox-who"></div></div>' +
          '<div class="chat-thread" role="log" aria-label="Customer chat messages" aria-live="polite" aria-relevant="additions text"></div>' +
          '<div class="chat-compose">' +
            '<textarea class="chat-input" rows="2" maxlength="1000" aria-label="Reply to this customer" placeholder="Write a reply…"></textarea>' +
            '<button type="button" class="btn-save chat-send" data-act="inbox-send">Send</button></div>' +
          '<div class="chat-error error-text" role="alert" aria-live="polite"></div>' +
        '</div>' +
      '</div>' +
    '</div>';
  this.built = true;
};

Inbox.prototype.start = function () {
  const self = this;
  if (!this.built) this.build();
  this.refresh();
  clearInterval(this.timer);
  this.timer = setInterval(function () {
    if (!document.hidden) self.refresh();
  }, 30000);
};

Inbox.prototype.stop = function () {
  clearInterval(this.timer);
  this.timer = null;
  jtSetUnread('chats', 0);
};

Inbox.prototype.toggle = function () {
  const panel = this.el.querySelector('.inbox-panel');
  const open = panel.classList.toggle('hidden') === false;
  this.el.querySelector('.inbox-toggle').setAttribute('aria-expanded', open ? 'true' : 'false');
};

Inbox.prototype.refresh = function () {
  const self = this;
  return callApi('getInbox', { passcode: this.getPasscode() })
    .then(function (res) {
      if (!res || res.status !== 'ok') { self.stop(); return false; }
      self.chats = res.chats || [];
      self.renderList();
      self.updateBadge();
      const open = self.openId && self.chats.filter(function (c) { return c.chatId === self.openId; })[0];
      if (open && open.unread) self.loadThread();
      return true;
    })
    .catch(function () { return true; });
};

Inbox.prototype.updateBadge = function () {
  const total = this.chats.reduce(function (sum, c) { return sum + c.unread; }, 0);
  const badge = this.el.querySelector('.inbox-toggle .chat-badge');
  badge.textContent = total + ' new';
  badge.classList.toggle('hidden', !total);
  jtSetUnread('chats', total);
};

Inbox.prototype.renderList = function () {
  const list = this.el.querySelector('.inbox-list');
  if (!this.chats.length) {
    list.innerHTML = '<div class="inbox-empty">No website chats yet. When a visitor messages you from the site, it shows up here.</div>';
    return;
  }
  list.innerHTML = this.chats.map(function (c) {
    return '<button type="button" class="inbox-row' + (c.unread ? ' unread' : '') + '" data-act="inbox-open" data-chat-id="' + escapeHtml(c.chatId) + '">' +
      '<span class="inbox-name">' + escapeHtml(c.name) +
        (c.unread ? ' <span class="chat-badge">' + c.unread + ' new</span>' : '') + '</span>' +
      '<span class="inbox-time">' + formatDate(c.lastTime) + '</span>' +
      '<span class="inbox-preview">' + (c.lastSender === 'owner' ? 'You: ' : '') + escapeHtml(c.lastText) + '</span>' +
    '</button>';
  }).join('');
};

Inbox.prototype.openChat = function (chatId) {
  const chat = this.chats.filter(function (c) { return c.chatId === chatId; })[0];
  if (!chat) return;
  this.openId = chatId;
  this.el.querySelector('.inbox-list').classList.add('hidden');
  this.el.querySelector('.inbox-chat').classList.remove('hidden');
  this.el.querySelector('.inbox-who').innerHTML = '<strong>' + escapeHtml(chat.name) + '</strong> · ' + contactLink(chat.contact);
  const thread = this.el.querySelector('.chat-thread');
  thread.innerHTML = '';
  delete thread.dataset.loaded;
  this.el.querySelector('.chat-error').textContent = '';
  this.loadThread();
  this.el.querySelector('.chat-input').focus();
};

Inbox.prototype.closeChat = function () {
  this.openId = null;
  this.el.querySelector('.inbox-chat').classList.add('hidden');
  this.el.querySelector('.inbox-list').classList.remove('hidden');
};

Inbox.prototype.loadThread = function () {
  const self = this;
  const id = this.openId;
  const thread = this.el.querySelector('.chat-thread');
  if (!id) return Promise.resolve();
  if (!thread.dataset.loaded) thread.innerHTML = '<div class="chat-empty">Loading…</div>';

  return callApi('ownerGetMessages', { passcode: this.getPasscode(), orderId: id })
    .then(function (res) {
      if (self.openId !== id) return;
      if (!res || res.status !== 'ok') {
        thread.innerHTML = '<div class="chat-empty">' + escapeHtml((res && res.message) || 'Could not load messages.') + '</div>';
        return;
      }
      const atBottom = !thread.dataset.loaded ||
        thread.scrollHeight - thread.scrollTop - thread.clientHeight < 40;
      thread.innerHTML = renderThread(res.messages, 'owner');
      thread.dataset.loaded = '1';
      if (atBottom) thread.scrollTop = thread.scrollHeight;
      self.chats.forEach(function (c) { if (c.chatId === id) c.unread = 0; });
      self.renderList();
      self.updateBadge();
    })
    .catch(function () {
      thread.innerHTML = '<div class="chat-empty">Connection error. Try again.</div>';
    });
};

Inbox.prototype.send = function () {
  const self = this;
  const input = this.el.querySelector('.chat-input');
  const btn = this.el.querySelector('.chat-send');
  const errorEl = this.el.querySelector('.chat-error');
  const text = input.value.trim();

  errorEl.textContent = '';
  if (!text || !this.openId || btn.disabled) return;

  btn.disabled = true;
  btn.textContent = 'Sending…';
  callApi('ownerSendMessage', { passcode: this.getPasscode(), orderId: this.openId, text: text })
    .then(function (res) {
      btn.disabled = false;
      btn.textContent = 'Send';
      if (!res || res.status !== 'ok') {
        errorEl.textContent = (res && res.message) || 'Could not send.';
        return;
      }
      input.value = '';
      self.loadThread();
      self.refresh();
    })
    .catch(function () {
      btn.disabled = false;
      btn.textContent = 'Send';
      errorEl.textContent = 'We could not confirm whether your message was sent. Refresh the conversation before sending it again.';
    });
};
