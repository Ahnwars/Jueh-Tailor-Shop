# Cloudflare management portal

This Worker provides the private owner/admin portal for Jueh Tailoring. The
customer website remains on GitHub Pages and continues to use the public
customer actions in Google Apps Script.

## 1. Cloudflare configuration

Open **Workers & Pages → jueh-tailoring-portal → Settings → Variables and
Secrets**.

Add this ordinary text variable:

- `APPS_SCRIPT_URL`: the active Apps Script Web App URL ending in `/exec`.

Add or confirm these two secrets:

- `SESSION_SECRET`: a random secret with at least 32 characters.
- `PORTAL_WORKER_SECRET`: the same value as the Apps Script Script Property
  named `PORTAL_WORKER_SECRET`.

Do not put either secret in source code, GitHub, or browser JavaScript.

The currently deployed Worker binding was checked on 2027-01-02 and points
to an Apps Script deployment ending in `GXM/exec`. The source previously
documented a different deployment ending in `VCRv/exec`. These URLs must not
be treated as interchangeable. Keep the currently configured Worker value
until the Apps Script deployment behind it has been verified.

The Cloudflare setting confirms only which URL the Worker calls. It does not
prove that the Apps Script deployment is running the latest source. The active
deployment must contain the latest `apps-script/Code.gs` with
`portalRequestLoginCode`, `portalVerifyLoginCode`, and
`authorizePortalAction_`.

## 2. Deploy the Worker

1. Open the file `cloudflare/worker.js` on branch `b`.
2. Copy the complete file.
3. In the Cloudflare Worker editor for `jueh-tailoring-portal`, replace the
   default Hello World script with this file.
4. Save and deploy.

The deployed Worker also requires a Cloudflare Rate Limiting binding named
`PORTAL_AUTH_RATE_LIMITER`, configured for 8 requests per 60 seconds per
client IP. The Worker fails closed with HTTP 503 if this binding is missing.
Preserve the `PORTAL_WORKER_SECRET` and `SESSION_SECRET` bindings when
re-deploying.

The Worker serves the dashboard HTML, CSS, and JavaScript from the public
GitHub branch `b`. Keep that branch available while this Worker uses it.

## 3. Apps Script requirements

The active Apps Script deployment must contain the latest versions of
`apps-script/Code.gs` and its supporting files. In Script Properties, confirm:

- `PORTAL_WORKER_SECRET`
- `PORTAL_OWNER_EMAIL`
- `PORTAL_ADMIN_EMAIL`
- `OWNER_PASSCODE`
- `ADMIN_PASSCODE`

Owner and admin email addresses must be the approved sign-in addresses. Keep
the owner and admin passcodes different. The browser no longer receives either
passcode.

Deploy the updated Apps Script project as a Web App, executing as the script
owner and allowing access to anyone. The Worker is the gate for management
actions; the Apps Script authorization helper rejects direct browser attempts
to use protected actions.

## 4. Initial checks

After deployment:

1. Open the Worker URL. It should show the email-code login page.
2. Request a code using an approved address and verify that it arrives.
3. Verify the code. Owner should be sent to `/owner.html`; admin should be
   sent to `/admin.html`.
4. Confirm an owner cannot open `/admin.html` or use the site shutdown toggle.
5. Confirm admin can open the admin dashboard and use the site shutdown toggle.
6. Confirm owner/admin dashboards can load orders, payment history, design
   previews, rosters, and messages.
7. Confirm the public customer site can still create and look up orders.

## Security notes

- The session uses an HMAC-signed, HttpOnly, Secure, SameSite=Strict cookie.
  It expires after 15 minutes without portal requests; dashboard inactivity
  handling also logs the user out.
- Email codes expire after 10 minutes, are single-use, and are limited to
  three requests per email in ten minutes. A successful send starts the
  two-minute resend cooldown. Five incorrect codes trigger a ten-minute
  lockout for that email.
- The Worker separately rate-limits both code requests and code verification
  to 8 attempts per minute per client IP.
- The Worker allowlists management actions and injects the role and shared
  secret server-side. It discards passcodes and security fields supplied by
  the browser.
- The GitHub repository is public, so portal source files can still be read
  directly from GitHub. No credentials or customer records are stored there.
  This is not equivalent to keeping the source repository private.
- This is a custom application authentication layer, not Cloudflare Access.
  Complete the tests above before using it for live customer records.
