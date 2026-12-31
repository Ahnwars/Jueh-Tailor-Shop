#!/usr/bin/env python3
"""Small dependency-free release checks for the static Jueh Tailoring site."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, unquote
import sys
import re

ROOT = Path(__file__).resolve().parents[2]
HTML_FILES = sorted(ROOT.glob("*.html"))
errors = []

class PageChecker(HTMLParser):
    def __init__(self, path):
        super().__init__(convert_charrefs=True)
        self.path = path
        self.ids = set()

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        element_id = values.get("id")
        if element_id:
            if element_id in self.ids:
                errors.append(f"{self.path}: duplicate id={element_id!r}")
            self.ids.add(element_id)

        for attr in ("src", "href"):
            value = values.get(attr)
            if not value:
                continue
            parsed = urlsplit(value.strip())
            if parsed.scheme or parsed.netloc or not parsed.path:
                continue
            local_path = unquote(parsed.path)
            candidate = (self.path.parent / local_path).resolve() if not local_path.startswith("/") else (ROOT / local_path.lstrip("/")).resolve()
            try:
                candidate.relative_to(ROOT)
            except ValueError:
                errors.append(f"{self.path}: {attr} escapes repository root: {value!r}")
                continue
            if candidate.is_dir():
                candidate = candidate / "index.html"
            if not candidate.exists():
                errors.append(f"{self.path}: missing local {attr} target {value!r}")

if not HTML_FILES:
    errors.append("No root HTML pages were found.")

# Apps Script files share one global project namespace. Duplicate top-level
# function declarations can silently replace one another at runtime.
apps_script_files = sorted((ROOT / "apps-script").glob("*.gs"))
global_functions = {}
for script_file in apps_script_files:
    script_text = script_file.read_text(encoding="utf-8")
    for match in re.finditer(r"^function\\s+([A-Za-z_$][\\w$]*)\\s*\\(", script_text, re.MULTILINE):
        function_name = match.group(1)
        global_functions.setdefault(function_name, []).append(script_file.name)

for function_name, filenames in global_functions.items():
    if len(filenames) > 1:
        errors.append(
            "Duplicate top-level Apps Script function "
            + function_name + " appears in: " + ", ".join(filenames)
        )

for page in HTML_FILES:
    parser = PageChecker(page)
    try:
        parser.feed(page.read_text(encoding="utf-8"))
        parser.close()
    except Exception as exc:
        errors.append(f"{page}: HTML parsing failed: {exc}")

common = ROOT / "js" / "common.js"
orders = ROOT / "js" / "orders.js"
backend = ROOT / "apps-script" / "Code.gs"
admin = ROOT / "js" / "admin.js"
lookup = ROOT / "js" / "lookup.js"
email = ROOT / "apps-script" / "EmailNotifications.gs"

for required in (common, orders, backend, email, lookup):
    if not required.exists():
        errors.append(f"Missing required release file: {required.relative_to(ROOT)}")

if common.exists():
    text = common.read_text(encoding="utf-8")
    if "const SHEETS_WEBAPP_URL" not in text or not ("https://script.google.com/macros/s/" in text or "window.JT_STAGING_APPS_SCRIPT_URL" in text):
        errors.append("js/common.js does not define a valid Apps Script Web App endpoint or staging configuration.")
    if "AKfycbYOUR" in text or "YOUR_DEPLOYMENT" in text:
        errors.append("js/common.js still contains a placeholder deployment ID.")

if orders.exists() and backend.exists():
    frontend = orders.read_text(encoding="utf-8")
    server = backend.read_text(encoding="utf-8")
    if "markPaymentVerified" not in frontend or "markPaymentVerified" not in server:
        errors.append("Payment verification action is not present in both frontend and backend.")

if admin.exists() and backend.exists():
    admin_frontend = admin.read_text(encoding="utf-8")
    server = backend.read_text(encoding="utf-8")
    if "callApi('getAdminOrders'" not in admin_frontend or "action === 'getAdminOrders'" not in server:
        errors.append("Admin dashboard does not use its dedicated admin-authenticated endpoint.")
    site_status_start = server.find("if (action === 'setSiteStatus')")
    site_status_end = server.find("// Messaging, website chat", site_status_start)
    site_status_block = server[site_status_start:site_status_end] if site_status_start >= 0 else ""
    if "isAdmin_(p.passcode)" not in site_status_block:
        errors.append("Site availability control is not enforced as admin-only on the backend.")

if email.exists():
    mail = email.read_text(encoding="utf-8")
    if r"replace(/[\\r\\n]+" in mail:
        errors.append("Email subject sanitizer contains the escaped-backslash regression.")
    if "function installEmailNotificationTrigger()" not in mail:
        errors.append("Email queue trigger installer is missing.")
    if "replyTo: JT_SHOP_EMAIL_" not in mail:
        errors.append("Customer emails are missing the shop Reply-To address.")
    if "function queuePaymentRecordedEmail_(payment)" not in mail:
        errors.append("Partial/full payment receipt email helper is missing.")
    if "EMAIL_RECIPIENT_COOLDOWN_MS_" not in mail or "EMAIL_RECIPIENT_DAILY_LIMIT_" not in mail:
        errors.append("Per-recipient email throttling is missing.")

if backend.exists() and email.exists():
    server = backend.read_text(encoding="utf-8")
    mail = email.read_text(encoding="utf-8")
    if "queuePaymentRecordedEmail_(recordedPayment)" not in server:
        errors.append("Payment recording is not connected to the customer payment email.")
    if "function queueDeadlineConfirmedEmail_(deadline)" not in mail:
        errors.append("Confirmed-deadline email helper is missing.")
    if "if (action === 'setOrderDeadline')" not in server:
        errors.append("Backend confirmed-deadline action is missing.")
    if "'Confirmed Deadline'" not in server:
        errors.append("Orders schema is missing the Confirmed Deadline field.")

if orders.exists():
    frontend_orders = orders.read_text(encoding="utf-8")
    if "callApi('setOrderDeadline'" not in frontend_orders or "confirmed-deadline" not in frontend_orders:
        errors.append("Owner order cards are missing the confirmed-deadline control.")

if lookup.exists():
    customer_lookup = lookup.read_text(encoding="utf-8")
    if "Confirmed deadline" not in customer_lookup:
        errors.append("Customer lookup does not display the confirmed deadline.")

if backend.exists() and (ROOT / "index.html").exists() and (ROOT / "js" / "home.js").exists():
    server = backend.read_text(encoding="utf-8")
    page = (ROOT / "index.html").read_text(encoding="utf-8")
    form_js = (ROOT / "js" / "home.js").read_text(encoding="utf-8")
    home_css = ROOT / "css" / "home.css"
    home_style = home_css.read_text(encoding="utf-8") if home_css.exists() else ""
    if 'id="website"' not in page or "website:" not in form_js or "p.website" not in server:
        errors.append("Public order form honeypot is not wired through to the backend.")
    if ".form-honeypot" not in home_style:
        errors.append("Public order form honeypot is not hidden by the homepage stylesheet.")

# Manual GCash TEST workflow invariants.
receipts = ROOT / "apps-script" / "PaymentReceipts.gs"
staging_worker = ROOT / "cloudflare" / "staging-worker.js"
staging_setup = ROOT / "cloudflare" / "STAGING_SETUP.md"

for required in (receipts, staging_worker, staging_setup):
    if not required.exists():
        errors.append(f"Missing manual GCash test file: {required.relative_to(ROOT)}")

if backend.exists() and receipts.exists() and lookup.exists():
    server = backend.read_text(encoding="utf-8")
    receipt_backend = receipts.read_text(encoding="utf-8")
    customer_lookup = lookup.read_text(encoding="utf-8")
    customer_page = ROOT / "lookup.html"
    customer_html = customer_page.read_text(encoding="utf-8") if customer_page.exists() else ""

    if "action === 'submitPaymentReceipt'" not in server or "function submitPaymentReceipt_(p)" not in receipt_backend:
        errors.append("Customer test receipt submission is not connected to Apps Script.")
    if "PaymentSubmissions" not in receipt_backend or "Pending Verification" not in receipt_backend:
        errors.append("Test receipts must be stored as pending submissions.")
    if "JUEH_ENVIRONMENT" not in receipt_backend or "=== 'STAGING'" not in receipt_backend:
        errors.append("Receipt uploads are not restricted to a staging Apps Script project.")
    if "function confirmPaymentDisplayOwner_()" not in receipt_backend or "OWNER_PASSCODE" not in receipt_backend:
        errors.append("Test payment visibility is missing owner-passcode confirmation.")
    if "function approveManualGcashTestDisplay_()" not in receipt_backend or "function hideManualGcashTestDisplay_()" not in receipt_backend:
        errors.append("Owner show/hide controls for the test payment panel are missing.")
    if "GCASH_TEST_INSTRUCTIONS_APPROVED" not in receipt_backend:
        errors.append("Test payment visibility does not use a persistent owner approval flag.")
    if "function getManualGcashStatus_()" not in receipt_backend or "action === 'getManualGcashStatus'" not in server:
        errors.append("Staging readiness probe is not connected to the test payment backend.")
    if "manual-gcash-test" not in receipt_backend or "mockPayments: true" not in receipt_backend or "livePayments: false" not in receipt_backend:
        errors.append("Apps Script must explicitly identify mock-only test mode.")
    if "Test mode — payment recording disabled" not in receipt_backend:
        errors.append("Staging test receipts are not prevented from being recorded as real payments.")
    if "PAYMENT_RECEIPTS_FOLDER_" not in receipt_backend or "DriveApp.Access.PRIVATE" not in receipt_backend:
        errors.append("Customer test screenshots are not stored in a private Drive folder.")
    if "PAYMENT_RECEIPT_MAX_BYTES_ = 4 * 1024 * 1024" not in receipt_backend:
        errors.append("Customer test screenshots must be limited to 4 MB.")
    if 'id="payment-receipt-form"' not in customer_html or 'id="payment-receipt-file"' not in customer_html:
        errors.append("Customer order tracking is missing the test receipt form.")
    if "JT_GCASH_INSTRUCTIONS_APPROVED" not in customer_lookup or "JT_GCASH_TEST_MODE" not in customer_lookup:
        errors.append("Customer tracking is not checking the owner-approved test-mode config.")
    if "gcash-test-qr-placeholder" not in customer_html or "Not scannable" not in customer_html:
        errors.append("The test QR display must be explicitly non-scannable.")
    if "Test receipt submitted" not in customer_lookup or "will not change the order balance" not in customer_lookup:
        errors.append("Customer messaging must explain that test receipts do not change balances.")
    if "PayMongo" in server or "PayMongo" in receipt_backend or "paymongo" in customer_lookup.lower():
        errors.append("The manual GCash branch still contains the retired PayMongo payment flow.")

if staging_worker.exists():
    staging_text = staging_worker.read_text(encoding="utf-8")
    for required in ("STAGING_APPS_SCRIPT_URL", "TEST-ONLY-NO-REAL-GCASH-NUMBER",
                     "manual-gcash-test", "checkAppsScriptBackend",
                     "getManualGcashStatus", "backendReachable", "manualGcashReady",
                     "gcashInstructionsApproved", "mockPayments: true",
                     "livePayments: false", "gcashQrConfigured: false"):
        if required not in staging_text:
            errors.append(f"Manual GCash test Worker is missing {required}.")
    if "env.GCASH_NUMBER" in staging_text or "env.GCASH_QR_IMAGE_URL" in staging_text:
        errors.append("Staging Worker must not read real GCash number or QR runtime variables.")
    if "backend.manualGcashReady && backend.gcashInstructionsApproved" not in staging_text:
        errors.append("Staging Worker is not gating customer test details on readiness and owner approval.")
    if "PAYMONGO" in staging_text or "paymongo" in staging_text.lower():
        errors.append("Manual GCash staging Worker must not retain PayMongo endpoints or configuration.")
    if "jueh-tailoring-portal.crissahnwarl.workers.dev" in staging_text or "ahnwars.github.io" in staging_text:
        errors.append("Staging Worker must not call or authorize the production site.")
    if '["/css/panel.css", "css/panel.css"]' not in staging_text:
        errors.append("Staging Worker is missing the customer panel stylesheet route.")

if staging_setup.exists():
    setup_text = staging_setup.read_text(encoding="utf-8")
    for required in ("PaymentReceipts.gs", "JUEH_ENVIRONMENT", "STAGING",
                     "Show customer test-payment display", "OWNER_PASSCODE",
                     "PaymentSubmissions", "Pending Verification",
                     "manualGcashReady", "receiptFolderPrivate",
                     "No scannable payment QR", "livePayments: false"):
        if required not in setup_text:
            errors.append(f"Manual GCash staging setup instructions are missing {required}.")

if errors:
    print("Release QA failed:")
    for error in errors:
        print(f" - {error}")
    sys.exit(1)

print(f"Release QA passed: {len(HTML_FILES)} HTML pages checked; IDs, local links/assets, and release invariants are valid.")
