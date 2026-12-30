#!/usr/bin/env python3
"""Small dependency-free release checks for the static Jueh Tailoring site."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, unquote
import sys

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

# Manual GCash receipt workflow invariants.
receipts = ROOT / "apps-script" / "PaymentReceipts.gs"
staging_worker = ROOT / "cloudflare" / "staging-worker.js"
staging_setup = ROOT / "cloudflare" / "STAGING_SETUP.md"

for required in (receipts, staging_worker, staging_setup):
    if not required.exists():
        errors.append(f"Missing manual GCash release file: {required.relative_to(ROOT)}")

if backend.exists() and receipts.exists() and lookup.exists():
    server = backend.read_text(encoding="utf-8")
    receipt_backend = receipts.read_text(encoding="utf-8")
    customer_lookup = lookup.read_text(encoding="utf-8")
    customer_page = ROOT / "lookup.html"
    customer_html = customer_page.read_text(encoding="utf-8") if customer_page.exists() else ""

    if "action === 'submitPaymentReceipt'" not in server or "function submitPaymentReceipt_(p)" not in receipt_backend:
        errors.append("Customer GCash receipt submission is not connected to Apps Script.")
    if "PaymentSubmissions" not in receipt_backend or "Pending Verification" not in receipt_backend:
        errors.append("Customer receipts must be stored as pending submissions.")
    if "function validatePaymentSubmissionForRecording_" not in receipt_backend or "paymentSubmissionId" not in server:
        errors.append("Owner recording is not linked to the exact customer receipt submission.")
    if "function recordSelectedGcashReceipt_" not in receipt_backend or "function onOpen()" not in receipt_backend:
        errors.append("The Jueh Payments spreadsheet review menu is missing.")
    if "function getPaymentSubmissionsForOrder_" not in receipt_backend or "'Payment Submissions': getPaymentSubmissionsForOrder_(lookupId)" not in server:
        errors.append("Customer lookup is not returning sanitized receipt-submission status.")
    if "PAYMENT_RECEIPTS_FOLDER_" not in receipt_backend or "DriveApp.Access.PRIVATE" not in receipt_backend:
        errors.append("Customer payment screenshots are not stored in a private Drive folder.")
    if "PAYMENT_RECEIPT_MAX_BYTES_ = 4 * 1024 * 1024" not in receipt_backend:
        errors.append("Customer payment screenshots must be limited to 4 MB.")
    if "function getManualGcashStatus_()" not in receipt_backend or "action === 'getManualGcashStatus'" not in server:
        errors.append("Staging health probe is not connected to the manual-GCash backend.")
    if 'id="payment-receipt-form"' not in customer_html or 'id="payment-receipt-file"' not in customer_html:
        errors.append("Customer order tracking is missing the GCash screenshot submission form.")
    if "submitPaymentReceipt" not in customer_lookup or "JT_GCASH_NUMBER" not in customer_lookup or "JT_GCASH_QR_IMAGE_URL" not in customer_lookup:
        errors.append("Customer tracking is not connected to the runtime GCash instructions and receipt API.")
    if "Pending Verification" not in customer_lookup or "balance will not change" not in customer_lookup:
        errors.append("Customer messaging must distinguish pending receipt upload from a recorded payment.")
    if "PayMongo" in server or "PayMongo" in receipt_backend or "paymongo" in customer_lookup.lower():
        errors.append("The manual GCash branch still contains the retired PayMongo payment flow.")

if staging_worker.exists():
    staging_text = staging_worker.read_text(encoding="utf-8")
    for required in ("STAGING_APPS_SCRIPT_URL", "GCASH_NUMBER", "GCASH_ACCOUNT_NAME",
                     "GCASH_QR_IMAGE_URL", "manual-gcash", "checkAppsScriptBackend",
                     "getManualGcashStatus", "backendReachable", "manualGcashReady",
                     "receiptFolderPrivate", "livePayments: false"):
        if required not in staging_text:
            errors.append(f"Manual GCash staging Worker is missing {required}.")
    if "PAYMONGO" in staging_text or "paymongo" in staging_text.lower():
        errors.append("Manual GCash staging Worker must not retain PayMongo endpoints or configuration.")
    if "jueh-tailoring-portal.crissahnwarl.workers.dev" in staging_text or "ahnwars.github.io" in staging_text:
        errors.append("Staging Worker must not call or authorize the production site.")
    if '["/css/panel.css", "css/panel.css"]' not in staging_text:
        errors.append("Staging Worker is missing the customer panel stylesheet route.")

if staging_setup.exists():
    setup_text = staging_setup.read_text(encoding="utf-8")
    for required in ("PaymentReceipts.gs", "GCASH_NUMBER", "GCASH_QR_IMAGE_URL",
                     "PaymentSubmissions", "Pending Verification",
                     "manualGcashReady", "receiptFolderPrivate",
                     "screenshot is not proof"):
        if required not in setup_text:
            errors.append(f"Manual GCash staging setup instructions are missing {required}.")

if errors:
    print("Release QA failed:")
    for error in errors:
        print(f" - {error}")
    sys.exit(1)

print(f"Release QA passed: {len(HTML_FILES)} HTML pages checked; IDs, local links/assets, and release invariants are valid.")
