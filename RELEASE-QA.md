# Jueh Tailoring — Release QA Checklist

## Automated/source checks
- [ ] All HTML pages parse without duplicate IDs.
- [ ] All local links and image references resolve on the deployed Pages site.
- [ ] All JavaScript files pass syntax checks.
- [ ] Apps Script files pass syntax checks in the Apps Script editor.
- [ ] Mobile layouts checked at 320, 360, 390, 768 and desktop widths.
- [ ] Keyboard-only navigation and screen-reader labels checked.
- [ ] Reduced-motion preference checked.
- [ ] Contrast checked for text, buttons, form errors and status badges.

## Customer workflow
- [ ] Submit a test request and confirm exactly one Orders row.
- [ ] Confirm invalid name, contact, item and quantity are rejected.
- [ ] Upload valid JPG, PNG, WEBP and PDF samples; reject unsupported and oversized files.
- [ ] Save and retrieve a test roster.
- [ ] Track using correct Order ID/contact; reject mismatched details.
- [ ] Recover Order ID with matching name/contact; test cooldown feedback.
- [ ] Confirm status descriptions for New, Ongoing and Done.
- [ ] Send and receive customer messages.
- [ ] Confirm status and note changes appear in OrderActivity.
- [ ] Confirm order email and status email queue behavior, including failed jobs.
- [ ] Confirm email copy and shop contact information.

## Owner workflow
- [ ] Owner can sign in, search, filter, inspect uploads, view rosters and update orders.
- [ ] Admin-only site availability control rejects owner-only access.
- [ ] Inactivity logout works on owner and admin pages.
- [ ] Owner can find the OrderActivity and EmailQueue sheets.
- [ ] Daily backup trigger installed and first backup verified.
- [ ] A backup copy can be opened and a restore test completed on a separate copy.

## Business/owner sign-off
- [ ] Confirm address, phone, email and Facebook page.
- [ ] Confirm the products actually offered and approve all photos.
- [ ] Confirm turnaround estimates and minimum quantities.
- [ ] Confirm prices, payment methods and deposit rules.
- [ ] Confirm pickup/delivery arrangements.
- [ ] Confirm cancellation, refund and alteration policies.
- [ ] Approve privacy notice, retention schedule and staff access list.
- [ ] Obtain owner approval before replacing test data with real customer use.

## Release blockers
- Apps Script changes in this repository must be copied into the bound Apps Script project and redeployed as a new web app version.
- Daily backup trigger must be installed manually and tested.
- Protected API calls still send a shared passcode from page memory. Browser storage persistence has been removed, but this is not equivalent to server-managed user sessions or Google-account authentication.
- Public order lookup and recovery now have per-input cooldowns. They are not IP-based rate limits and do not stop distributed guessing.
- No real browser/device end-to-end test has been performed as part of this source update.
- Business-specific commercial and legal details require owner confirmation; they must not be guessed by the developer.
