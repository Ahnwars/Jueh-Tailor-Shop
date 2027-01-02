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

const OWNER_ONLY_ACTIONS = new Set([
  "getOrders",
  "getWebsiteAnalytics"
]);

async function authRateLimitResponse(request, env, scope) {
  const limiter = env.PORTAL_AUTH_RATE_LIMITER;
  if (!limiter || typeof limiter.limit !== "function") {
    console.error(JSON.stringify({
      event: "portal_auth_rate_limit_unavailable",
      reason: "binding_missing"
    }));
    return jsonResponse(
      { status: "error", message: "The authentication service is temporarily unavailable. Try again later." },
      503
    );
  }

  const clientIp = request.headers.get("CF-Connecting-IP") || "";
  if (!clientIp) {
    console.error(JSON.stringify({
      event: "portal_auth_rate_limit_unavailable",
      reason: "client_ip_missing"
    }));
    return jsonResponse(
      { status: "error", message: "The authentication service is temporarily unavailable. Try again later." },
      503
    );
  }

  try {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(clientIp)
    );
    const key = scope + ":" + base64UrlEncode(new Uint8Array(digest));
    const decision = await limiter.limit({ key: key });
    if (!decision || decision.success !== true) {
      return jsonResponse(
        { status: "error", message: "Too many authentication attempts. Wait one minute and try again." },
        429,
        { "Retry-After": "60" }
      );
    }
    return null;
  } catch (error) {
    console.error(JSON.stringify({
      event: "portal_auth_rate_limit_unavailable",
      reason: "limiter_error"
    }));
    return jsonResponse(
      { status: "error", message: "The authentication service is temporarily unavailable. Try again later." },
      503
    );
  }
}

function portalAuthErrorCategory(error) {
  const message = String(error && error.message ? error.message : "");
  if (message.indexOf("APPS_SCRIPT_URL") !== -1) return "invalid_apps_script_url";
  if (message.indexOf("PORTAL_WORKER_SECRET") !== -1) return "worker_secret_missing";
  if (message.indexOf("returned HTTP") !== -1) return "apps_script_http_error";
  if (message.indexOf("did not return JSON") !== -1) return "apps_script_non_json_response";
  return "apps_script_unavailable";
}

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

async function requestLoginCode(request, env) {
  if (!sameOriginPost(request)) return jsonResponse({ status: "error", message: "Request rejected." }, 403);
  const rateLimitResponse = await authRateLimitResponse(request, env, "request-code");
  if (rateLimitResponse) return rateLimitResponse;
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
      const retryAfter = /sent recently/i.test(message) ? "120" : "600";
      return jsonResponse(
        { status: "error", message: message },
        429,
        { "Retry-After": retryAfter }
      );
    }
    const failureReason = /could not send a verification code/i.test(message)
      ? "email_delivery_failed"
      : /unauthorized portal service/i.test(message)
        ? "worker_secret_mismatch"
        : /unknown action/i.test(message)
          ? "portal_handler_missing_or_old_deployment"
          : "backend_rejected_login_request";
    console.error(JSON.stringify({
      event: "portal_login_code_request_failed",
      reason: failureReason
    }));
    throw new Error("Apps Script rejected the login-code request.");
  } catch (error) {
    console.error(JSON.stringify({
      event: "portal_login_code_request_unavailable",
      reason: portalAuthErrorCategory(error)
    }));
    return jsonResponse(
      { status: "error", message: "The authentication service is temporarily unavailable. Check the Apps Script deployment and try again." },
      503
    );
  }
}

async function verifyLoginCode(request, env) {
  if (!sameOriginPost(request)) return jsonResponse({ status: "error", message: "Request rejected." }, 403);
  const rateLimitResponse = await authRateLimitResponse(request, env, "verify-code");
  if (rateLimitResponse) return rateLimitResponse;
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
  if (OWNER_ONLY_ACTIONS.has(action) && session.role !== "owner") {
    return jsonResponse({ status: "error", message: "Owner access is required." }, 403);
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
  if (path === "owner.html" && session.role !== "owner") {
    return Response.redirect(new URL("/admin.html", request.url).toString(), 302);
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
