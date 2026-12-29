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

# PayMongo hosted checkout invariants. These checks intentionally run on
# the isolated payment-development branch as well as the normal release branches.
worker = ROOT / "cloudflare" / "worker.js"
payment_setup = ROOT / "apps-script" / "PAYMONGO_SETUP.md"

if worker.exists() and backend.exists() and lookup.exists():
    worker_text = worker.read_text(encoding="utf-8")
    backend_text = backend.read_text(encoding="utf-8")
    customer_lookup = lookup.read_text(encoding="utf-8")
    customer_page = ROOT / "lookup.html"
    customer_html = customer_page.read_text(encoding="utf-8") if customer_page.exists() else ""

    if worker_text.count("async function createPublicPaymentCheckout(") != 1:
        errors.append("PayMongo checkout must have exactly one public Worker handler.")
    if worker_text.count("async function receivePayMongoWebhook(") != 1:
        errors.append("PayMongo webhook must have exactly one Worker verifier.")
    if "/api/payments/create-checkout" not in worker_text or "/api/payments/webhook" not in worker_text:
        errors.append("PayMongo checkout or webhook route is missing.")
    if "verifyPayMongoWebhookSignature" not in worker_text:
        errors.append("PayMongo webhook signature verification is missing.")
    if "PAYMONGO_TEST_WEBHOOK_SECRET" not in worker_text or "PAYMONGO_LIVE_WEBHOOK_SECRET" not in worker_text:
        errors.append("PayMongo test and live webhook secrets must be separate.")
    if "/api/payments/checkout" in worker_text or "/api/payments/availability" in worker_text:
        errors.append("An obsolete duplicate PayMongo payment route is present.")

    if "createOnlineCheckout" not in backend_text or "createPayMongoCheckout_(p)" not in backend_text:
        errors.append("The trusted PayMongo checkout action is not connected to Apps Script.")
    if "processPayMongoWebhook" not in backend_text or "processPayMongoWebhook_(p)" not in backend_text:
        errors.append("The trusted PayMongo webhook reconciliation action is missing.")
    if "ONLINE_PAYMENT_SHEET" not in backend_text or "Payment ID" not in backend_text:
        errors.append("PayMongo checkout and webhook audit fields are missing.")
    if "String(orderData[matchedRow][statusCol] || '').trim() !== 'Ongoing'" not in backend_text:
        errors.append("The backend must reject checkout for orders not accepted by the shop.")

    if 'id="pay-online-btn"' not in customer_html or "beginOnlinePayment" not in customer_lookup:
        errors.append("Customer order tracking is missing the hosted payment action.")
    if "orderAccepted" not in customer_lookup:
        errors.append("Customer checkout must be hidden until the shop accepts the order.")
    if "api/payments/create-checkout" not in customer_lookup:
        errors.append("Customer checkout is not connected to the single PayMongo route.")

    browser_sources = customer_lookup + (common.read_text(encoding="utf-8") if common.exists() else "")
    if "PAYMONGO_SECRET_KEY" in browser_sources or "sk_test_" in browser_sources or "sk_live_" in browser_sources:
        errors.append("A PayMongo secret key appears in browser-delivered JavaScript.")

if payment_setup.exists():
    setup_text = payment_setup.read_text(encoding="utf-8")
    for required in ("PAYMONGO_SECRET_KEY", "PAYMONGO_TEST_WEBHOOK_SECRET",
                     "PAYMONGO_LIVE_WEBHOOK_SECRET", "checkout_session.payment.paid"):
        if required not in setup_text:
            errors.append(f"PayMongo setup instructions are missing {required}.")


staging_worker = ROOT / "cloudflare" / "staging-worker.js"
if staging_worker.exists():
    staging_text = staging_worker.read_text(encoding="utf-8")
    for required in ("STAGING_APPS_SCRIPT_URL", "PAYMONGO_TEST_WEBHOOK_SECRET",
                     "/api/payments/create-checkout", "/api/payments/webhook",
                     "This staging endpoint accepts test-mode events only"):
        if required not in staging_text:
            errors.append(f"Isolated staging Worker is missing {required}.")
    if "jueh-tailoring-portal.crissahnwarl.workers.dev" in staging_text or "ahnwars.github.io" in staging_text:
        errors.append("Staging Worker must not call or authorize the production site.")
    if "livePayments: false" not in staging_text:
        errors.append("Staging Worker must explicitly report that live payments are disabled.")

if errors:
    print("Release QA failed:")
    for error in errors:
        print(f" - {error}")
    sys.exit(1)

print(f"Release QA passed: {len(HTML_FILES)} HTML pages checked; IDs, local links/assets, and release invariants are valid.")
