/**
 * Jueh Tailoring isolated manual-GCash staging site.
 *
 * Public payment details are runtime variables:
 *   STAGING_APPS_SCRIPT_URL
 *   GCASH_NUMBER
 *   GCASH_ACCOUNT_NAME
 *   GCASH_QR_IMAGE_URL
 *
 * Never bind the production Apps Script URL or production payment details here.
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

function gcashSettings(ownerApproved) {
  const approved = ownerApproved === true;
  return {
    number: approved ? "TEST-ONLY-NO-REAL-GCASH-NUMBER" : "",
    accountName: approved ? "TEST MODE — NO REAL ACCOUNT" : "",
    qrImageUrl: "",
    testMode: true,
    ownerApproved: approved
  };
}

async function checkAppsScriptBackend(env) {
  const unavailable = {
    reachable: false,
    codeInstalled: false,
    stagingEnvironmentConfigured: false,
    receiptSheetReady: false,
    receiptFolderReady: false,
    receiptFolderPrivate: false,
    manualGcashReady: false,
    gcashInstructionsApproved: false,
    diagnostic: { stage: "configuration", reason: "unavailable" }
  };

  let endpoint;
  try {
    endpoint = stagingAppsScriptUrl(env);
  } catch (error) {
    return {
      ...unavailable,
      diagnostic: { stage: "configuration", reason: "missing-or-invalid-staging-url" }
    };
  }

  let response;
  try {
    const statusUrl = new URL(endpoint);
    statusUrl.searchParams.set("action", "getManualGcashStatus");
    response = await fetch(statusUrl.toString(), {
      method: "GET",
      headers: { "Accept": "application/json" },
      redirect: "follow"
    });
  } catch (error) {
    return {
      ...unavailable,
      diagnostic: {
        stage: "fetch",
        reason: "request-failed",
        errorName: String(error && error.name || "Error").slice(0, 40)
      }
    };
  }

  const contentType = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  let finalHost = "unknown";
  let finalPath = "unknown";
  try {
    const finalUrl = new URL(response.url || endpoint);
    finalHost = finalUrl.hostname;
    finalPath = finalUrl.pathname;
  } catch (error) {}
  const responseMeta = {
    method: "GET",
    httpStatus: response.status,
    contentType: contentType || "unknown",
    redirected: response.redirected,
    finalHost: finalHost,
    finalPath: finalPath
  };

  if (!response.ok) {
    return {
      ...unavailable,
      diagnostic: { stage: "http-response", reason: "non-success-status", ...responseMeta }
    };
  }

  let result;
  let responseText = "";
  try {
    responseText = await response.text();
    result = JSON.parse(responseText);
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      return {
        ...unavailable,
        diagnostic: { stage: "response-format", reason: "json-is-not-an-object", ...responseMeta }
      };
    }
  } catch (error) {
    const titleMatch = responseText.match(/<title[^>]*>([\\s\\S]{0,200}?)<\\/title>/i);
    const htmlTitle = titleMatch
      ? titleMatch[1].replace(/<[^>]*>/g, " ").replace(/\\s+/g, " ").trim().slice(0, 100)
      : "";
    const authLike = /accounts\\.google\\.com|servicelogin|sign in|authorization required|request access|you need access/i.test(
      finalHost + " " + finalPath + " " + responseText.slice(0, 5000)
    );
    return {
      ...unavailable,
      diagnostic: {
        stage: "response-format",
        reason: "response-is-not-valid-json",
        errorName: String(error && error.name || "Error").slice(0, 40),
        bodyKind: contentType.indexOf("html") !== -1 ? "html" :
          (contentType.indexOf("json") !== -1 ? "json-like" : "non-json"),
        pageClassification: authLike ? "google-sign-in-or-access-page" : "html-response",
        htmlTitle: htmlTitle || "not-provided",
        ...responseMeta
      }
    };
  }

  const stagingEnvironmentConfigured = result.stagingEnvironmentConfigured === true &&
    result.environment === "staging";
  const codeInstalled = result.status === "ok" &&
    result.manualGcashCodeInstalled === true &&
    result.paymentMode === "manual-gcash-test" &&
    result.mockPayments === true &&
    result.livePayments === false &&
    stagingEnvironmentConfigured;
  const receiptSheetReady = result.receiptSheetReady === true;
  const receiptFolderReady = result.receiptFolderReady === true;
  const receiptFolderPrivate = result.receiptFolderPrivate === true;
  const manualGcashReady = Boolean(
    codeInstalled && receiptSheetReady && receiptFolderReady && receiptFolderPrivate &&
    result.manualGcashReady === true
  );

  return {
    reachable: true,
    codeInstalled: codeInstalled,
    stagingEnvironmentConfigured: stagingEnvironmentConfigured,
    receiptSheetReady: receiptSheetReady,
    receiptFolderReady: receiptFolderReady,
    receiptFolderPrivate: receiptFolderPrivate,
    manualGcashReady: manualGcashReady,
    gcashInstructionsApproved: Boolean(manualGcashReady && result.gcashInstructionsApproved === true),
    diagnostic: {
      stage: "parsed-json",
      reason: result.status === "ok" ? "valid-backend-status" : "backend-returned-error",
      ...responseMeta
    }
  };
}

async function serveAsset(path, env) {
  if (path === "/js/staging-config.js") {
    let publicUrl = "";
    try { publicUrl = stagingAppsScriptUrl(env); } catch (error) {}
    const backend = await checkAppsScriptBackend(env);
    const payment = gcashSettings(backend.manualGcashReady && backend.gcashInstructionsApproved);
    const config = "window.JT_STAGING_APPS_SCRIPT_URL = " + JSON.stringify(publicUrl) + ";\n" +
      "window.JT_GCASH_NUMBER = " + JSON.stringify(payment.number) + ";\n" +
      "window.JT_GCASH_ACCOUNT_NAME = " + JSON.stringify(payment.accountName) + ";\n" +
      "window.JT_GCASH_QR_IMAGE_URL = \"\";\n" +
      "window.JT_GCASH_TEST_MODE = true;\n" +
      "window.JT_GCASH_INSTRUCTIONS_APPROVED = " + JSON.stringify(payment.ownerApproved) + ";\n" +
      "window.JT_GCASH_CONFIGURED = " + JSON.stringify(payment.ownerApproved) + ";\n";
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
      const backend = await checkAppsScriptBackend(env);
      const payment = gcashSettings(backend.manualGcashReady && backend.gcashInstructionsApproved);
      return json({
        status: "ok",
        environment: "staging",
        paymentMode: "manual-gcash-test",
        backendReachable: backend.reachable,
        backendConfigured: Boolean(backend.reachable && backend.codeInstalled),
        manualGcashCodeInstalled: backend.codeInstalled,
        stagingEnvironmentConfigured: backend.stagingEnvironmentConfigured,
        receiptSheetReady: backend.receiptSheetReady,
        receiptFolderReady: backend.receiptFolderReady,
        receiptFolderPrivate: backend.receiptFolderPrivate,
        manualGcashReady: backend.manualGcashReady,
        gcashInstructionsApproved: backend.gcashInstructionsApproved,
        gcashConfigured: payment.ownerApproved,
        gcashNumberConfigured: Boolean(payment.number),
        gcashQrConfigured: false,
        mockPayments: true,
        livePayments: false,
        backendDiagnostic: backend.diagnostic
      }, 200);
    }
    if (request.method === "GET") {
      return await serveAsset(path, env);
    }

    return json({ status: "error", message: "Method not allowed." }, 405);
  }
};
