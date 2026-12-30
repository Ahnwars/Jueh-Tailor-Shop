/**
 * Jueh Tailoring isolated payment-staging site.
 *
 * This Worker is deliberately separate from the production portal.
 * Required staging-only bindings:
 *   STAGING_APPS_SCRIPT_URL       public staging Apps Script /exec URL
 *   PORTAL_WORKER_SECRET          secret shared only with staging Apps Script
 *   PAYMONGO_TEST_WEBHOOK_SECRET  test-mode webhook signing secret
 *
 * Never bind the production Apps Script URL or production credentials here.
 */
const REPOSITORY_BASE =
  "https://raw.githubusercontent.com/Ahnwars/Jueh-Tailor-Shop/payment-staging/";

const PUBLIC_ASSETS = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/lookup.html", "lookup.html"],
  ["/policy.html", "policy.html"],
  ["/css/base.css", "css/base.css"],
  ["/css/panel.css", "css/panel.css"],
  ["/css/home.css", "css/home.css"],
  ["/css/chat.css", "css/chat.css"],
  ["/css/policy.css", "css/policy.css"],
  ["/js/common.js", "js/common.js"],
  ["/js/staging-config.js", "js/staging-config.js"],
  ["/js/visitor-tracker.js", "js/visitor-tracker.js"],
  ["/js/home.js", "js/home.js"],
  ["/js/chat-widget.js", "js/chat-widget.js"],
  ["/js/lookup.js", "js/lookup.js"],
  ["/FB_IMG_1797652748176.jpg", "FB_IMG_1797652748176.jpg"],
  ["/FB_IMG_1797652773745.jpg", "FB_IMG_1797652773745.jpg"],
  ["/FB_IMG_1797652789215.jpg", "FB_IMG_1797652789215.jpg"]
]);

const CONTENT_TYPES = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  jpg: "image/jpeg"
};

function json(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow"
    }
  });
}

function text(body, type, status) {
  return new Response(body, {
    status: status || 200,
    headers: {
      "Content-Type": type,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "DENY",
      "X-Robots-Tag": "noindex, nofollow"
    }
  });
}

function stagingAppsScriptUrl(env) {
  const raw = String(env.STAGING_APPS_SCRIPT_URL || "").trim();
  if (!raw) throw new Error("Staging Apps Script is not configured.");
  const url = new URL(raw);
  if (url.protocol !== "https:" ||
      url.hostname !== "script.google.com" ||
      !url.pathname.startsWith("/macros/s/") ||
      !url.pathname.endsWith("/exec")) {
    throw new Error("Invalid staging Apps Script URL.");
  }
  return url.toString();
}

async function callStagingAppsScript(env, payload) {
  const secret = String(env.PORTAL_WORKER_SECRET || "");
  if (secret.length < 24) throw new Error("Staging worker secret is not configured.");
  const body = new URLSearchParams();
  body.set("payload", JSON.stringify(Object.assign({}, payload, {
    portalWorkerSecret: secret
  })));
  const response = await fetch(stagingAppsScriptUrl(env), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: body.toString(),
    redirect: "follow"
  });
  const raw = await response.text();
  if (!response.ok) throw new Error("Staging Apps Script returned HTTP " + response.status + ".");
  let result;
  try { result = JSON.parse(raw); }
  catch (error) { throw new Error("Staging Apps Script did not return JSON."); }
  if (!result || typeof result !== "object") throw new Error("Invalid staging backend response.");
  return result;
}

async function stagingTestKeyReady(env) {
  try {
    const result = await callStagingAppsScript(env, { action: "getPayMongoTestConfig" });
    return Boolean(result && result.status === "ok" && result.testModeReady === true);
  } catch (error) {
    return false;
  }
}

async function readJson(request, maxBytes) {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > (maxBytes || 3000)) {
    throw new Error("Request is too large.");
  }
  const value = JSON.parse(raw || "{}");
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid request body.");
  }
  return value;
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

async function verifyTestWebhookSignature(rawBody, header, secret) {
  const parts = {};
  String(header || "").split(",").forEach((part) => {
    const index = part.indexOf("=");
    if (index > 0) parts[part.slice(0, index).trim()] = part.slice(index + 1).trim();
  });
  const timestamp = String(parts.t || "");
  const supplied = String(parts.te || "");
  if (!/^[0-9]{9,12}$/.test(timestamp) || !/^[0-9a-f]{64}$/i.test(supplied)) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(timestamp + "." + rawBody)
  );
  const expected = Array.from(new Uint8Array(signature))
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
  return constantTimeHexEquals(expected, supplied);
}

async function createTestCheckout(request, env) {
  const origin = request.headers.get("Origin") || "";
  if (origin !== new URL(request.url).origin) {
    return json({ status: "error", message: "Request origin rejected." }, 403);
  }
  if (!(request.headers.get("Content-Type") || "").toLowerCase().includes("application/json")) {
    return json({ status: "error", message: "Invalid payment request." }, 415);
  }
  let body;
  try { body = await readJson(request, 3000); }
  catch (error) { return json({ status: "error", message: "Invalid payment request." }, 400); }

  const orderId = String(body.orderId || "").trim();
  const contact = String(body.contact || "").trim();
  if (!orderId || orderId.length > 80 || !contact || contact.length > 150) {
    return json({ status: "error", message: "Enter the Order ID and original contact details." }, 400);
  }

  try {
    const result = await callStagingAppsScript(env, {
      action: "createOnlineCheckout",
      orderId: orderId,
      contact: contact
    });
    if (!result || result.status !== "ok") {
      return json({
        status: "error",
        message: String(result && result.message || "Staging checkout could not be started.")
      }, 400);
    }
    const checkout = new URL(String(result.checkoutUrl || ""));
    if (checkout.protocol !== "https:" || checkout.hostname !== "checkout.paymongo.com") {
      return json({ status: "error", message: "The payment provider returned an invalid checkout link." }, 502);
    }
    return json({
      status: "ok",
      checkoutUrl: checkout.toString(),
      amount: Number(result.amount) || 0,
      reused: Boolean(result.reused),
      mode: "test"
    }, 200);
  } catch (error) {
    return json({
      status: "error",
      message: "The isolated payment backend is not configured or is temporarily unavailable."
    }, 503);
  }
}

async function receiveTestWebhook(request, env) {
  let rawBody;
  try {
    rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 1000000) {
      return json({ status: "error", message: "Webhook payload is too large." }, 413);
    }
  } catch (error) {
    return json({ status: "error", message: "Invalid webhook payload." }, 400);
  }

  // Verify the exact raw request body before parsing or acting on the event.
  const secret = String(env.PAYMONGO_TEST_WEBHOOK_SECRET || "");
  if (secret.length < 20) {
    return json({ status: "error", message: "Test webhook verification is not configured." }, 503);
  }

  let verified = false;
  try {
    verified = await verifyTestWebhookSignature(
      rawBody,
      request.headers.get("Paymongo-Signature") || "",
      secret
    );
  } catch (error) {
    verified = false;
  }
  if (!verified) {
    return json({ status: "error", message: "Webhook signature verification failed." }, 401);
  }

  let event;
  try { event = JSON.parse(rawBody); }
  catch (error) { return json({ status: "error", message: "Invalid webhook payload." }, 400); }

  const root = event && event.data ? event.data : {};
  const attributes = root.attributes || {};
  const eventMode = root.livemode != null ? root.livemode :
    (attributes.livemode != null ? attributes.livemode : event.livemode);
  if (eventMode !== false && String(eventMode).toLowerCase() !== "false") {
    return json({ status: "error", message: "This staging endpoint accepts test-mode events only." }, 403);
  }

  const eventType = String(attributes.type || root.type || event.type || "");
  if (eventType !== "checkout_session.payment.paid") {
    return json({ status: "ok", ignored: true }, 200);
  }

  try {
    const result = await callStagingAppsScript(env, {
      action: "processPayMongoWebhook",
      event: event
    });
    if (!result || result.status !== "ok") {
      return json({ status: "error", message: "Test payment could not be reconciled." }, 500);
    }
    return json({
      status: "ok",
      processed: Boolean(result.recorded),
      duplicate: Boolean(result.duplicate),
      mode: "test"
    }, 200);
  } catch (error) {
    return json({ status: "error", message: "Test payment could not be reconciled." }, 500);
  }
}
async function serveAsset(path, env) {
  if (path === "/js/staging-config.js") {
    let publicUrl = "";
    try { publicUrl = stagingAppsScriptUrl(env); } catch (error) {}
    const backendReady = Boolean(publicUrl && String(env.PORTAL_WORKER_SECRET || "").length >= 24);
    const webhookReady = String(env.PAYMONGO_TEST_WEBHOOK_SECRET || "").length >= 20;
    const testKeyReady = backendReady && webhookReady && await stagingTestKeyReady(env);
    const config = "window.JT_STAGING_APPS_SCRIPT_URL = " + JSON.stringify(publicUrl) + ";\n" +
      "window.JT_PAYMENT_API_URL = new URL('/api/payments/create-checkout', window.location.origin).toString();\n" +
      "window.JT_ONLINE_PAYMENTS_ENABLED = " + JSON.stringify(testKeyReady) + ";\n";
    return text(config, CONTENT_TYPES.js);
  }

  const file = PUBLIC_ASSETS.get(path);
  if (!file) return text("Not found", "text/plain; charset=utf-8", 404);
  const upstream = await fetch(REPOSITORY_BASE + file, {
    headers: { "Accept": "text/plain" }
  });
  if (!upstream.ok) return text("Staging asset unavailable.", "text/plain; charset=utf-8", 502);
  const extension = file.split(".").pop().toLowerCase();
  const headers = new Headers({
    "Content-Type": CONTENT_TYPES[extension] || "application/octet-stream",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
    "X-Robots-Tag": "noindex, nofollow"
  });
  return new Response(upstream.body, { status: 200, headers: headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "GET" && path === "/api/health") {
      let backendConfigured = false;
      try { stagingAppsScriptUrl(env); backendConfigured = true; } catch (error) {}
      return json({
        status: "ok",
        environment: "staging",
        paymentMode: "test-only",
        backendConfigured: backendConfigured && String(env.PORTAL_WORKER_SECRET || "").length >= 24,
        webhookConfigured: String(env.PAYMONGO_TEST_WEBHOOK_SECRET || "").length >= 20,
        testKeyConfigured: backendConfigured &&
          String(env.PORTAL_WORKER_SECRET || "").length >= 24 &&
          String(env.PAYMONGO_TEST_WEBHOOK_SECRET || "").length >= 20
            ? await stagingTestKeyReady(env)
            : false,
        livePayments: false
      }, 200);
    }

    if (request.method === "OPTIONS" && path === "/api/payments/create-checkout") {
      return new Response(null, {
        status: 204,
        headers: {
          "Allow": "POST, OPTIONS",
          "Cache-Control": "no-store"
        }
      });
    }
    if (request.method === "POST" && path === "/api/payments/create-checkout") {
      return await createTestCheckout(request, env);
    }
    if (request.method === "POST" && path === "/api/payments/webhook") {
      return await receiveTestWebhook(request, env);
    }

    if (request.method === "GET") {
      return await serveAsset(path, env);
    }

    return json({ status: "error", message: "Method not allowed." }, 405);
  }
};
