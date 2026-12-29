/*
 * Jueh Tailoring private management portal.
 *
 * Cloudflare Worker environment variables:
 *   APPS_SCRIPT_URL       Full Google Apps Script /exec URL
 *
 * Cloudflare Worker secrets:
 *   SESSION_SECRET        Random secret, at least 32 characters
 *   PORTAL_WORKER_SECRET  Same value as Apps Script Script Property
 *
 * This Worker uses a signed, HttpOnly, SameSite=Strict session cookie.
 * It does not require KV, D1, or Cloudflare Access.
 */

const SESSION_COOKIE = "__Host-jt_portal_session";
const SESSION_TTL_SECONDS = 15 * 60;
const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;
const REPOSITORY_RAW_BASE =
  "https://raw.githubusercontent.com/Ahnwars/Jueh-Tailor-Shop/b/";

const STATIC_FILES = new Set([
  "owner.html",
  "admin.html",
  "css/base.css",
  "css/panel.css",
  "js/common.js",
  "js/orders.js",
  "js/inbox.js",
  "js/owner.js",
  "js/admin.js"
]);

const MIME_TYPES = {
  "html": "text/html; charset=utf-8",
  "css": "text/css; charset=utf-8",
  "js": "text/javascript; charset=utf-8"
};

const MANAGEMENT_ACTIONS = new Set([
  "getSiteStatus",
  "getOrders",
  "getAdminOrders",
  "recordPayment",
  "reconcilePaymentSummary",
  "markPaymentVerified",
  "getPaymentHistory",
  "setOrderDeadline",
  "updateOrder",
  "setSiteStatus",
  "ownerGetMessages",
  "ownerSendMessage",
  "getRoster",
  "getInbox",
  "getUnreadCounts",
  "getWebsiteAnalytics",
  "getDesignImage"
]);

const ADMIN_ONLY_ACTIONS = new Set([
  "getAdminOrders",
  "setSiteStatus"
]);

const LOGIN_HTML = [
  "<!doctype html>",
  '<html lang="en">',
  "<head>",
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1">',
  "<title>Private Portal | Jueh Tailoring</title>",
  "<style>",
  "*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#f4f1eb;color:#242321;font-family:Arial,sans-serif}",
  ".card{width:min(100%,440px);padding:34px;background:#fff;border:1px solid #e8e3d9;border-radius:16px;box-shadow:0 18px 55px rgba(30,25,18,.08)}",
  ".eyebrow{font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#857a69;font-weight:700}",
  "h1{font-family:Georgia,serif;font-size:34px;font-weight:400;margin:10px 0 8px}",
  ".intro{color:#68645d;line-height:1.6;font-size:14px;margin:0 0 24px}",
  "label{display:block;font-size:12px;font-weight:700;margin:16px 0 7px}",
  "input{width:100%;padding:13px 14px;border:1px solid #d9d3c9;border-radius:8px;font-size:15px;background:#fff;color:#242321}",
  "button{width:100%;padding:13px 16px;margin-top:16px;border:0;border-radius:8px;background:#272622;color:#fff;font-weight:700;font-size:14px;cursor:pointer}",
  "button:disabled{opacity:.55;cursor:wait}",
  ".status{min-height:38px;margin-top:14px;font-size:13px;line-height:1.5;color:#6d675e}",
  ".small{font-size:11px;color:#8a847a;margin-top:20px;line-height:1.5}",
  "[hidden]{display:none!important}",
  "</style>",
  "</head>",
  "<body>",
  '<main class="card">',
  '<div class="eyebrow">Jueh Tailoring</div>',
  "<h1>Management Portal</h1>",
  '<p class="intro">Sign in with an approved email address. A one-time verification code will be sent to your inbox.</p>',
  '<section id="email-step">',
  '<label for="email">Approved email address</label>',
  '<input id="email" type="email" autocomplete="email" maxlength="150" placeholder="you@example.com" required>',
  '<button id="send-code" type="button">Send verification code</button>',
  "</section>",
  '<section id="code-step" hidden>',
  '<label for="code">Six-digit verification code</label>',
  '<input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="000000">',
  '<button id="verify-code" type="button">Verify and continue</button>',
  "</section>",
  '<div id="status" class="status" role="status" aria-live="polite"></div>',
  '<p class="small">Codes expire after 10 minutes and can be used once. Never share your code with anyone.</p>',
  "</main>",
  "<script>",
  "(function(){",
  "var email=document.getElementById('email');",
  "var code=document.getElementById('code');",
  "var send=document.getElementById('send-code');",
  "var verify=document.getElementById('verify-code');",
  "var status=document.getElementById('status');",
  "var emailStep=document.getElementById('email-step');",
  "var codeStep=document.getElementById('code-step');",
  "function showMessage(message){status.textContent=message||'';}",
  "async function post(path,payload){",
  "var response=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});",
  "var data=await response.json().catch(function(){return {status:'error',message:'The server returned an unreadable response.'};});",
  "return {ok:response.ok,data:data};",
  "}",
  "send.addEventListener('click',async function(){",
  "var address=email.value.trim().toLowerCase();",
  "if(!address||!email.checkValidity()){showMessage('Enter a valid email address.');return;}",
  "send.disabled=true;showMessage('Requesting a verification code…');",
  "try{",
  "var outcome=await post('/api/auth/request-code',{email:address});",
  "if(!outcome.ok){showMessage((outcome.data&&outcome.data.message)||'The authentication service is temporarily unavailable.');return;}",
  "emailStep.hidden=true;codeStep.hidden=false;code.focus();",
  "showMessage('If this address is authorized, a code has been sent. Check your inbox and spam folder.');",
  "}catch(error){showMessage('Could not request a code. Please try again later.');}",
  "finally{send.disabled=false;}",
  "});",
  "verify.addEventListener('click',async function(){",
  "var address=email.value.trim().toLowerCase();",
  "var digits=code.value.trim();",
  "if(!/^[0-9]{6}$/.test(digits)){showMessage('Enter the six-digit code from your email.');return;}",
  "verify.disabled=true;showMessage('Verifying…');",
  "try{",
  "var result=await post('/api/auth/verify-code',{email:address,code:digits});",
  "if(!result.ok||!result.data||result.data.status!=='ok'){showMessage((result.data&&result.data.message)||'The code is invalid or expired. Request a new code.');return;}",
  "showMessage('Verified. Opening your dashboard…');",
  "window.location.replace(result.data.role==='admin'?'/admin.html':'/owner.html');",
  "}catch(error){showMessage('Could not verify the code. Please try again.');}",
  "finally{verify.disabled=false;}",
  "});",
  "email.addEventListener('keydown',function(event){if(event.key==='Enter')send.click();});",
  "code.addEventListener('keydown',function(event){if(event.key==='Enter')verify.click();});",
  "})();",
  "</script>",
  "</body>",
  "</html>"
].join("");

function jsonResponse(data, status, extraHeaders) {
  const headers = new Headers(extraHeaders || {});
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  return new Response(JSON.stringify(data), { status: status || 200, headers: headers });
}

function htmlResponse(html) {
  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'"
    }
  });
}

function sameOriginPost(request) {
  const origin = request.headers.get("Origin");
  return origin === new URL(request.url).origin &&
    (request.headers.get("Content-Type") || "").toLowerCase().includes("application/json");
}

async function readJsonBody(request, maxBytes) {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > (maxBytes || 12000)) {
    throw new Error("Request is too large.");
  }
  const value = JSON.parse(raw || "{}");
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid request body.");
  }
  return value;
}

function getCookie(request, name) {
  const raw = request.headers.get("Cookie") || "";
  const parts = raw.split(";");
  for (const part of parts) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) {
      return part.slice(index + 1).trim();
    }
  }
  return "";
}

function base64UrlEncode(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(value) {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function sessionKey(env) {
  const secret = String(env.SESSION_SECRET || "");
  if (secret.length < 32) throw new Error("SESSION_SECRET is missing or too short.");
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

async function makeSessionToken(session, env) {
  const now = Date.now();
  const payload = {
    email: String(session.email || "").toLowerCase(),
    role: session.role,
    iat: now,
    exp: now + SESSION_TTL_MS
  };
  const encodedPayload = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await sessionKey(env);
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(encodedPayload)
  );
  return encodedPayload + "." + base64UrlEncode(new Uint8Array(signature));
}

async function readSession(request, env) {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  try {
    const key = await sessionKey(env);
    const verified = await crypto.subtle.verify(
      "HMAC",
      key,
      base64UrlDecode(parts[1]),
      new TextEncoder().encode(parts[0])
    );
    if (!verified) return null;

    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[0])));
    if (!payload || !["owner", "admin"].includes(payload.role)) return null;
    if (!payload.email || !Number.isFinite(payload.exp) || payload.exp <= Date.now()) return null;
    return { email: payload.email, role: payload.role };
  } catch (error) {
    return null;
  }
}

async function sessionCookie(session, env) {
  const token = await makeSessionToken(session, env);
  return SESSION_COOKIE + "=" + token +
    "; Path=/; Max-Age=" + SESSION_TTL_SECONDS +
    "; Secure; HttpOnly; SameSite=Strict";
}

function clearSessionCookie() {
  return SESSION_COOKIE + "=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict";
}

function appsScriptUrl(env) {
  const raw = String(env.APPS_SCRIPT_URL || "").trim();
  if (!raw) throw new Error("APPS_SCRIPT_URL is not configured.");
  const url = new URL(raw);
  if (url.protocol !== "https:" ||
      url.hostname !== "script.google.com" ||
      !url.pathname.startsWith("/macros/s/") ||
      !url.pathname.endsWith("/exec")) {
    throw new Error("APPS_SCRIPT_URL is not a valid Apps Script web app URL.");
  }
  return url.toString();
}

async function callAppsScript(env, payload) {
  const workerSecret = String(env.PORTAL_WORKER_SECRET || "");
  if (workerSecret.length < 24) throw new Error("PORTAL_WORKER_SECRET is missing or invalid.");

  const body = new URLSearchParams();
  body.set("payload", JSON.stringify(Object.assign({}, payload, {
    portalWorkerSecret: workerSecret
  })));

  const response = await fetch(appsScriptUrl(env), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: body.toString(),
    redirect: "follow"
  });

  const raw = await response.text();
  if (!response.ok) throw new Error("Apps Script returned HTTP " + response.status + ".");
  let data;
  try {
    data = JSON.parse(raw);
  } catch (error) {
    throw new Error("Apps Script did not return JSON. Check the deployed web app version.");
  }
  if (!data || typeof data !== "object") throw new Error("Invalid Apps Script response.");
  return data;
}


const PAYMENT_SITE_ORIGIN = "https://ahnwars.github.io";

function paymentCorsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin"
  };
}

async function createPublicPaymentCheckout(request, env) {
  const origin = request.headers.get("Origin") || "";
  if (origin !== PAYMENT_SITE_ORIGIN) {
    return jsonResponse({ status: "error", message: "This payment request is not allowed." }, 403);
  }
  const cors = paymentCorsHeaders(origin);
  if (!(request.headers.get("Content-Type") || "").toLowerCase().includes("application/json")) {
    return jsonResponse({ status: "error", message: "Invalid payment request." }, 415, cors);
  }

  let body;
  try { body = await readJsonBody(request, 3000); }
  catch (error) {
    return jsonResponse({ status: "error", message: "Invalid payment request." }, 400, cors);
  }

  const orderId = String(body.orderId || "").trim();
  const contact = String(body.contact || "").trim();
  if (!orderId || orderId.length > 80 || !contact || contact.length > 150) {
    return jsonResponse({ status: "error", message: "Enter your Order ID and original contact details." }, 400, cors);
  }

  try {
    const result = await callAppsScript(env, {
      action: "createOnlineCheckout",
      orderId: orderId,
      contact: contact
    });
    if (!result || result.status !== "ok") {
      const configured = /not configured|disabled|testing online checkout/i.test(String(result && result.message || ""));
      return jsonResponse({
        status: "error",
        message: String(result && result.message || "Online checkout could not be started.")
      }, configured ? 503 : 400, cors);
    }

    let checkout;
    try { checkout = new URL(String(result.checkoutUrl || "")); }
    catch (error) { return jsonResponse({ status: "error", message: "The checkout link is invalid." }, 502, cors); }
    if (checkout.protocol !== "https:" || checkout.hostname !== "checkout.paymongo.com") {
      return jsonResponse({ status: "error", message: "The checkout provider returned an unsafe link." }, 502, cors);
    }

    return jsonResponse({
      status: "ok",
      checkoutUrl: checkout.toString(),
      amount: Number(result.amount) || 0,
      reused: Boolean(result.reused)
    }, 200, cors);
  } catch (error) {
    return jsonResponse({ status: "error", message: "The online payment service is temporarily unavailable." }, 502, cors);
  }
}

function constantTimeHexEquals(left, right) {
  left = String(left || "").toLowerCase();
  right = String(right || "").toLowerCase();
  if (!left || left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i++) {
    mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return mismatch === 0;
}

async function verifyPayMongoWebhookSignature(rawBody, signatureHeader, secret, isLive) {
  const parts = {};
  String(signatureHeader || "").split(",").forEach((part) => {
    const index = part.indexOf("=");
    if (index <= 0) return;
    parts[part.slice(0, index).trim()] = part.slice(index + 1).trim();
  });
  const timestamp = String(parts.t || "");
  const supplied = isLive ? parts.li : parts.te;
  if (!/^[0-9]{9,12}$/.test(timestamp) || !supplied) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signedPayload = timestamp + "." + rawBody;
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(signedPayload)
  );
  const expected = Array.from(new Uint8Array(digest))
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
  return constantTimeHexEquals(expected, supplied);
}

async function receivePayMongoWebhook(request, env) {
  let rawBody;
  try {
    rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 1000000) {
      return jsonResponse({ status: "error", message: "Webhook payload is too large." }, 413);
    }
  } catch (error) {
    return jsonResponse({ status: "error", message: "Invalid webhook payload." }, 400);
  }

  let event;
  try { event = JSON.parse(rawBody); }
  catch (error) { return jsonResponse({ status: "error", message: "Invalid webhook payload." }, 400); }

  const root = event && event.data ? event.data : {};
  const attributes = root.attributes || {};
  const eventMode = root.livemode != null ? root.livemode :
    (attributes.livemode != null ? attributes.livemode : event.livemode);
  if (eventMode !== true && eventMode !== false &&
      String(eventMode).toLowerCase() !== "true" &&
      String(eventMode).toLowerCase() !== "false") {
    return jsonResponse({ status: "error", message: "Webhook payment mode is missing." }, 400);
  }
  const isLive = eventMode === true || String(eventMode).toLowerCase() === "true";
  const secret = String(isLive
    ? env.PAYMONGO_LIVE_WEBHOOK_SECRET
    : env.PAYMONGO_TEST_WEBHOOK_SECRET || "");
  if (secret.length < 20) {
    return jsonResponse({ status: "error", message: "Webhook verification is not configured for this mode." }, 503);
  }
  const signature = request.headers.get("Paymongo-Signature") || "";
  let verified = false;
  try {
    verified = await verifyPayMongoWebhookSignature(rawBody, signature, secret, isLive);
  } catch (error) {
    verified = false;
  }
  if (!verified) {
    return jsonResponse({ status: "error", message: "Webhook signature verification failed." }, 401);
  }

  const eventType = String(attributes.type || root.type || event.type || "");
  if (eventType !== "checkout_session.payment.paid") {
    return jsonResponse({ status: "ok", ignored: true }, 200);
  }

  try {
    const result = await callAppsScript(env, {
      action: "processPayMongoWebhook",
      event: event
    });
    if (!result || result.status !== "ok") {
      return jsonResponse({ status: "error", message: "The payment could not be reconciled." }, 500);
    }
    return jsonResponse({ status: "ok", processed: Boolean(result.recorded), duplicate: Boolean(result.duplicate) }, 200);
  } catch (error) {
    return jsonResponse({ status: "error", message: "The payment could not be reconciled." }, 500);
  }
}

async function requestLoginCode(request, env) {
  if (!sameOriginPost(request)) return jsonResponse({ status: "error", message: "Request rejected." }, 403);
  let body;
  try { body = await readJsonBody(request, 3000); }
  catch (error) { return jsonResponse({ status: "error", message: "Invalid request." }, 400); }

  const email = String(body.email || "").trim().toLowerCase();
  if (email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse({ status: "error", message: "Enter a valid email address." }, 400);
  }

  try {
    const result = await callAppsScript(env, {
      action: "portalRequestLoginCode",
      email: email
    });

    if (result.status === "ok") {
      return jsonResponse({
        status: "ok",
        message: "If this address is authorized, a verification code has been sent."
      });
    }

    const message = String(result.message || "");
    if (/not authorized/i.test(message)) {
      // Keep allowlisted email addresses indistinguishable from unknown ones.
      return jsonResponse({
        status: "ok",
        message: "If this address is authorized, a verification code has been sent."
      });
    }
    if (/sent recently|too many verification requests/i.test(message)) {
      return jsonResponse(
        { status: "error", message: message },
        429
      );
    }
    throw new Error("Apps Script rejected the login-code request.");
  } catch (error) {
    return jsonResponse(
      { status: "error", message: "The authentication service is temporarily unavailable. Check the Apps Script deployment and try again." },
      503
    );
  }
}

async function verifyLoginCode(request, env) {
  if (!sameOriginPost(request)) return jsonResponse({ status: "error", message: "Request rejected." }, 403);
  let body;
  try { body = await readJsonBody(request, 3000); }
  catch (error) { return jsonResponse({ status: "error", message: "Invalid request." }, 400); }

  const email = String(body.email || "").trim().toLowerCase();
  const code = String(body.code || "").trim();
  if (email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^[0-9]{6}$/.test(code)) {
    return jsonResponse({ status: "error", message: "The code is invalid or expired." }, 401);
  }

  try {
    const result = await callAppsScript(env, {
      action: "portalVerifyLoginCode",
      email: email,
      code: code
    });

    if (result.status !== "ok" || !["owner", "admin"].includes(result.role)) {
      return jsonResponse({ status: "error", message: "The code is invalid or expired. Request a new code." }, 401);
    }

    const session = { email: email, role: result.role };
    const cookie = await sessionCookie(session, env);
    return jsonResponse(
      { status: "ok", role: result.role },
      200,
      { "Set-Cookie": cookie }
    );
  } catch (error) {
    return jsonResponse({ status: "error", message: "Could not verify the code. Try again." }, 503);
  }
}

async function getSessionResponse(request, env) {
  const session = await readSession(request, env);
  if (!session) return jsonResponse({ status: "ok", authenticated: false }, 200);
  const cookie = await sessionCookie(session, env);
  return jsonResponse(
    { status: "ok", authenticated: true, role: session.role, email: session.email },
    200,
    { "Set-Cookie": cookie }
  );
}

async function logout(request) {
  if (!sameOriginPost(request)) return jsonResponse({ status: "error", message: "Request rejected." }, 403);
  return jsonResponse(
    { status: "ok" },
    200,
    { "Set-Cookie": clearSessionCookie() }
  );
}


const CUSTOMER_PAYMENT_ORIGIN = "https://ahnwars.github.io";
const CUSTOMER_PAYMENT_BASE = "https://ahnwars.github.io/Jueh-Tailor-Shop";

function paymentCorsHeaders(request) {
  if (request.headers.get("Origin") !== CUSTOMER_PAYMENT_ORIGIN) return null;
  return {
    "Access-Control-Allow-Origin": CUSTOMER_PAYMENT_ORIGIN,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin"
  };
}

function paymentJsonResponse(request, data, status) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer"
  });
  const cors = paymentCorsHeaders(request);
  if (cors) Object.keys(cors).forEach((key) => headers.set(key, cors[key]));
  return new Response(JSON.stringify(data), { status: status || 200, headers });
}

function paymongoConfiguration(env) {
  const secretKey = String(env.PAYMONGO_SECRET_KEY || "").trim();
  const webhookSecret = String(env.PAYMONGO_WEBHOOK_SECRET || "").trim();
  const webhookToken = String(env.PAYMENT_WEBHOOK_TOKEN || "").trim();
  const mode = String(env.PAYMONGO_MODE || "test").trim().toLowerCase();
  const enabled = String(env.PAYMONGO_ENABLED || "").trim().toLowerCase() === "true";
  const ready = enabled && mode === "test" &&
    secretKey.indexOf("sk_test_") === 0 &&
    webhookSecret.length >= 16 &&
    webhookToken.length >= 32;
  return { ready, secretKey, webhookSecret, webhookToken, mode };
}

async function readPaymentJson(request) {
  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (declaredLength > 8192) throw new Error("Request too large.");
  const raw = await request.text();
  if (!raw || raw.length > 8192) throw new Error("Invalid request.");
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid request.");
    return parsed;
  } catch (error) {
    throw new Error("Invalid request.");
  }
}

async function paymentAvailability(request, env) {
  if (!paymentCorsHeaders(request)) {
    return paymentJsonResponse(request, { status: "error", message: "Request origin is not allowed." }, 403);
  }
  const config = paymongoConfiguration(env);
  return paymentJsonResponse(request, {
    status: "ok",
    available: config.ready,
    mode: config.ready ? "test" : "unavailable",
    methods: config.ready ? ["GCash", "Maya"] : [],
    message: config.ready ? "" : "Online checkout is not configured yet."
  }, 200);
}

async function createCustomerCheckout(request, env) {
  if (!paymentCorsHeaders(request)) {
    return paymentJsonResponse(request, { status: "error", message: "Request origin is not allowed." }, 403);
  }
  const config = paymongoConfiguration(env);
  if (!config.ready) {
    return paymentJsonResponse(request, { status: "error", message: "Online checkout is not available yet." }, 503);
  }

  let input;
  try { input = await readPaymentJson(request); }
  catch (error) {
    return paymentJsonResponse(request, { status: "error", message: "Enter a valid order and contact." }, 400);
  }

  const orderId = String(input.orderId || "").trim();
  const contact = String(input.contact || "").trim();
  if (!orderId || orderId.length > 80 || !contact || contact.length > 150) {
    return paymentJsonResponse(request, { status: "error", message: "Enter a valid Order ID and contact." }, 400);
  }

  let lookup;
  try {
    lookup = await callAppsScript(env, { action: "lookupOrder", orderId, contact });
  } catch (error) {
    return paymentJsonResponse(request, { status: "error", message: "The order could not be verified. Please try again." }, 502);
  }
  if (!lookup || lookup.status !== "ok" || !lookup.order) {
    return paymentJsonResponse(request, { status: "error", message: "We could not verify that order. Check the Order ID and contact details." }, 404);
  }

  const order = lookup.order;
  if (String(order["Status"] || "") !== "Ongoing") {
    return paymentJsonResponse(request, { status: "error", message: "Online payment becomes available after the shop accepts the order and confirms its quotation." }, 409);
  }

  const totalCents = Math.round((Number(order["Agreed Total"]) || 0) * 100);
  const paidCents = Math.round((Number(order["Amount Paid"]) || 0) * 100);
  const balanceCents = totalCents - paidCents;
  if (!Number.isSafeInteger(totalCents) || !Number.isSafeInteger(paidCents) ||
      totalCents <= 0 || balanceCents <= 0 || balanceCents > 1000000000) {
    return paymentJsonResponse(request, { status: "error", message: "There is no outstanding balance available for online payment." }, 409);
  }

  const idempotencyMaterial = "jueh-tailoring|" + orderId + "|" + String(balanceCents);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(idempotencyMaterial));
  const digestHex = Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const idempotencyKey = "jt-" + digestHex;

  const checkoutPayload = {
    data: {
      attributes: {
        line_items: [{
          name: "Jueh Tailoring order " + orderId,
          amount: balanceCents,
          currency: "PHP",
          quantity: 1
        }],
        payment_method_types: ["gcash", "paymaya"],
        success_url: CUSTOMER_PAYMENT_BASE + "/lookup.html?payment=returned",
        cancel_url: CUSTOMER_PAYMENT_BASE + "/lookup.html?payment=cancelled",
        reference_number: orderId,
        metadata: {
          source: "jueh-tailoring",
          order_id: orderId,
          amount_minor: String(balanceCents)
        }
      }
    }
  };

  let providerResponse;
  let providerData;
  try {
    providerResponse = await fetch("https://api.paymongo.com/v2/checkout_sessions", {
      method: "POST",
      headers: {
        "Authorization": "Basic " + btoa(config.secretKey + ":"),
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Idempotency-Key": idempotencyKey
      },
      body: JSON.stringify(checkoutPayload)
    });
    providerData = await providerResponse.json();
  } catch (error) {
    return paymentJsonResponse(request, { status: "error", message: "The payment provider could not be reached. No payment was confirmed." }, 502);
  }

  if (!providerResponse.ok) {
    return paymentJsonResponse(request, { status: "error", message: "The payment provider could not create checkout. No payment was taken." }, 502);
  }

  const checkoutUrl = String(providerData && providerData.data &&
    providerData.data.attributes && providerData.data.attributes.checkout_url || "");
  let parsedCheckoutUrl;
  try { parsedCheckoutUrl = new URL(checkoutUrl); } catch (error) { parsedCheckoutUrl = null; }
  if (!parsedCheckoutUrl || parsedCheckoutUrl.protocol !== "https:" ||
      parsedCheckoutUrl.hostname !== "checkout.paymongo.com") {
    return paymentJsonResponse(request, { status: "error", message: "The payment provider returned an invalid checkout link." }, 502);
  }

  return paymentJsonResponse(request, {
    status: "ok",
    checkoutUrl,
    amount: balanceCents / 100,
    currency: "PHP",
    mode: "test"
  }, 200);
}

function safeConstantTimeEqualPayment(left, right) {
  left = String(left || "");
  right = String(right || "");
  if (!left || !right || left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index++) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return mismatch === 0;
}

async function verifyPaymongoWebhookSignature(rawBody, signatureHeader, config) {
  const parts = {};
  String(signatureHeader || "").split(",").forEach((part) => {
    const separator = part.indexOf("=");
    if (separator < 1) return;
    parts[part.slice(0, separator).trim()] = part.slice(separator + 1).trim();
  });
  const timestamp = String(parts.t || "");
  const signature = String(config.mode === "test" ? parts.te || "" : parts.li || "");
  if (!/^\d{9,12}$/.test(timestamp) || !signature) return false;

  const timestampSeconds = Number(timestamp);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(timestampSeconds) ||
      Math.abs(nowSeconds - timestampSeconds) > 300) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(config.webhookSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signed = new TextEncoder().encode(timestamp + "." + rawBody);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, signed));
  const expected = Array.from(digest).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return safeConstantTimeEqualPayment(expected.toLowerCase(), signature.toLowerCase());
}

function collectWebhookObjects(value, output, depth) {
  if (!value || typeof value !== "object" || depth > 8) return;
  output.push(value);
  if (Array.isArray(value)) {
    value.forEach((item) => collectWebhookObjects(item, output, depth + 1));
    return;
  }
  Object.keys(value).forEach((key) => collectWebhookObjects(value[key], output, depth + 1));
}

async function handlePaymongoWebhook(request, env) {
  const config = paymongoConfiguration(env);
  if (!config.ready) return jsonResponse({ status: "error", message: "Payment webhook is not configured." }, 503);

  let rawBody;
  try {
    rawBody = await request.text();
    if (!rawBody || rawBody.length > 1024 * 1024) {
      return jsonResponse({ status: "error", message: "Invalid webhook payload." }, 400);
    }
  } catch (error) {
    return jsonResponse({ status: "error", message: "Invalid webhook payload." }, 400);
  }

  let signatureValid = false;
  try {
    signatureValid = await verifyPaymongoWebhookSignature(
      rawBody,
      request.headers.get("Paymongo-Signature"),
      config
    );
  } catch (error) {
    signatureValid = false;
  }
  if (!signatureValid) return jsonResponse({ status: "error", message: "Invalid webhook signature." }, 400);

  let event;
  try { event = JSON.parse(rawBody); }
  catch (error) { return jsonResponse({ status: "error", message: "Invalid webhook JSON." }, 400); }

  const root = event && event.data;
  const eventAttributes = root && root.attributes || {};
  const eventType = String(
    eventAttributes.type || (root && root.type) || event.type || ""
  ).toLowerCase();
  if (eventType !== "checkout_session.payment.paid" && eventType !== "payment.paid") {
    return jsonResponse({ status: "ok", ignored: true }, 200);
  }

  const objects = [];
  collectWebhookObjects(event, objects, 0);
  const session = objects.find((item) =>
    item && typeof item === "object" &&
    (item.type === "checkout_session" ||
      (item.attributes && item.attributes.metadata &&
       (item.attributes.checkout_url || item.attributes.reference_number ||
        item.attributes.payments || item.attributes.line_items)))
  );
  if (!session || !session.attributes) {
    return jsonResponse({ status: "error", message: "The paid checkout session was missing from the webhook." }, 400);
  }

  const sessionAttributes = session.attributes;
  const metadata = sessionAttributes.metadata || {};
  const orderId = String(metadata.order_id || sessionAttributes.reference_number || "").trim();
  const metadataSource = String(metadata.source || "").trim().toLowerCase();
  const expectedAmountCents = Number(metadata.amount_minor);
  if (metadataSource !== "jueh-tailoring" || !orderId || orderId.length > 80 ||
      !Number.isSafeInteger(expectedAmountCents) || expectedAmountCents <= 0) {
    return jsonResponse({ status: "error", message: "The checkout metadata could not be verified." }, 400);
  }
  if (String(sessionAttributes.reference_number || orderId) !== orderId) {
    return jsonResponse({ status: "error", message: "The checkout reference does not match the order." }, 400);
  }

  const paymentCandidates = [];
  if (Array.isArray(sessionAttributes.payments)) {
    sessionAttributes.payments.forEach((payment) => paymentCandidates.push(payment));
  }
  objects.forEach((item) => {
    if (item && typeof item === "object" &&
        (item.type === "payment" || (item.attributes && item.attributes.status && item.attributes.amount != null))) {
      paymentCandidates.push(item);
    }
  });
  const paidPayment = paymentCandidates.find((payment) => {
    const attributes = payment && payment.attributes || payment || {};
    return String(attributes.status || "").toLowerCase() === "paid";
  });
  if (!paidPayment) {
    return jsonResponse({ status: "ok", ignored: true }, 200);
  }

  const paymentAttributes = paidPayment.attributes || paidPayment;
  const paymentId = String(paidPayment.id || paymentAttributes.id || "").trim();
  const paymentAmountCents = Number(paymentAttributes.amount);
  const currency = String(paymentAttributes.currency || sessionAttributes.currency || "").toUpperCase();
  const sessionAmountCents = Number(sessionAttributes.amount);
  const sessionId = String(session.id || "").trim();
  if (!paymentId || !sessionId || !Number.isSafeInteger(paymentAmountCents) ||
      paymentAmountCents !== expectedAmountCents || currency !== "PHP" ||
      (Number.isSafeInteger(sessionAmountCents) && sessionAmountCents !== expectedAmountCents)) {
    return jsonResponse({ status: "error", message: "The payment amount or currency does not match the checkout." }, 400);
  }

  let recorded;
  try {
    recorded = await callAppsScript(env, {
      action: "recordPayment",
      portalRole: "admin",
      paymentWebhookToken: config.webhookToken,
      orderId,
      total: 0,
      amount: paymentAmountCents / 100,
      method: "Online (PayMongo)",
      gatewayPaymentId: paymentId,
      gatewaySessionId: sessionId,
      gatewaySource: "paymongo"
    });
  } catch (error) {
    return jsonResponse({ status: "error", message: "The verified payment could not yet be recorded." }, 500);
  }

  if (!recorded || recorded.status !== "ok") {
    return jsonResponse({ status: "error", message: "The verified payment could not yet be recorded." }, 500);
  }
  return jsonResponse({ status: "ok", duplicate: recorded.duplicate === true }, 200);
}

async function backendAction(request, env) {
  if (!sameOriginPost(request)) return jsonResponse({ status: "error", message: "Request rejected." }, 403);

  const session = await readSession(request, env);
  if (!session) return jsonResponse({ status: "error", message: "Your session has expired. Sign in again." }, 401);

  let body;
  try { body = await readJsonBody(request, 12000); }
  catch (error) { return jsonResponse({ status: "error", message: "Invalid request." }, 400); }

  const action = String(body.action || "").trim();
  if (!MANAGEMENT_ACTIONS.has(action)) {
    return jsonResponse({ status: "error", message: "This management action is not allowed." }, 403);
  }
  if (ADMIN_ONLY_ACTIONS.has(action) && session.role !== "admin") {
    return jsonResponse({ status: "error", message: "Administrator access is required." }, 403);
  }

  const params = body.params && typeof body.params === "object" && !Array.isArray(body.params)
    ? Object.assign({}, body.params)
    : {};

  // Never trust role or credential fields supplied by the browser.
  delete params.passcode;
  delete params.portalWorkerSecret;
  delete params.portalRole;
  delete params.action;
  delete params.responseMode;
  delete params.requestId;

  try {
    const result = await callAppsScript(env, Object.assign({}, params, {
      action: action,
      portalRole: session.role
    }));
    const cookie = await sessionCookie(session, env);
    return jsonResponse(result, 200, { "Set-Cookie": cookie });
  } catch (error) {
    return jsonResponse(
      { status: "error", message: "The management service is temporarily unavailable." },
      502
    );
  }
}

async function servePortalAsset(pathname, request, env) {
  const path = pathname.replace(/^\/+/, "");
  if (!STATIC_FILES.has(path)) return new Response("Not found", { status: 404 });

  const session = await readSession(request, env);
  if (!session) return Response.redirect(new URL("/", request.url).toString(), 302);

  if (path === "admin.html" && session.role !== "admin") {
    return Response.redirect(new URL("/owner.html", request.url).toString(), 302);
  }

  const upstream = await fetch(REPOSITORY_RAW_BASE + path, {
    headers: { "Accept": "text/plain" }
  });
  if (!upstream.ok) return new Response("Portal asset unavailable.", { status: 502 });

  const extension = path.split(".").pop();
  const headers = new Headers();
  headers.set("Content-Type", MIME_TYPES[extension] || "application/octet-stream");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Frame-Options", "DENY");
  headers.set(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https:; connect-src 'self'; base-uri 'self'; frame-ancestors 'none'; object-src 'none'"
  );
  headers.append("Set-Cookie", await sessionCookie(session, env));
  return new Response(upstream.body, { status: 200, headers: headers });
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      const path = url.pathname;

      if (request.method === "OPTIONS" && path === "/api/payments/create-checkout") {
        const origin = request.headers.get("Origin") || "";
        if (origin !== PAYMENT_SITE_ORIGIN) return jsonResponse({ status: "error", message: "Request rejected." }, 403);
        return new Response(null, { status: 204, headers: paymentCorsHeaders(origin) });
      }
      if (request.method === "POST" && path === "/api/payments/create-checkout") {
        return await createPublicPaymentCheckout(request, env);
      }
      if (request.method === "POST" && path === "/api/payments/webhook") {
        return await receivePayMongoWebhook(request, env);
      }

      if (request.method === "GET" && path === "/") {
        const session = await readSession(request, env);
        if (session) {
          return Response.redirect(
            new URL(session.role === "admin" ? "/admin.html" : "/owner.html", request.url).toString(),
            302
          );
        }
        return htmlResponse(LOGIN_HTML);
      }

      if (request.method === "POST" && path === "/api/auth/request-code") {
        return await requestLoginCode(request, env);
      }
      if (request.method === "POST" && path === "/api/auth/verify-code") {
        return await verifyLoginCode(request, env);
      }
      if (request.method === "GET" && path === "/api/session") {
        return await getSessionResponse(request, env);
      }
      if (request.method === "POST" && path === "/api/logout") {
        return await logout(request);
      }
      if (request.method === "OPTIONS" && path === "/api/payments/checkout") {
        const cors = paymentCorsHeaders(request);
        if (!cors) return new Response(null, { status: 403 });
        return new Response(null, { status: 204, headers: cors });
      }
      if (request.method === "GET" && path === "/api/payments/availability") {
        return await paymentAvailability(request, env);
      }
      if (request.method === "POST" && path === "/api/payments/checkout") {
        return await createCustomerCheckout(request, env);
      }
      if (request.method === "POST" && path === "/api/payments/webhook") {
        return await handlePaymongoWebhook(request, env);
      }
      if (request.method === "POST" && path === "/api/backend") {
        return await backendAction(request, env);
      }

      if (request.method === "GET" && STATIC_FILES.has(path.replace(/^\/+/, ""))) {
        return await servePortalAsset(path, request, env);
      }

      return new Response("Not found", {
        status: 404,
        headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
      });
    } catch (error) {
      return jsonResponse(
        { status: "error", message: "The portal encountered a server error." },
        500
      );
    }
  }
};
