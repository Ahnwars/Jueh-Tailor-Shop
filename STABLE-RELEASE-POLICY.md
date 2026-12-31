# Jueh Tailoring — Stable Release and Maintenance Policy

## Purpose

The production website is a business tool, not a daily experiment. Changes are developed and tested away from production, grouped into planned releases, and deployed only when there is a verified business or security reason.

## Environments and branch rules

- `main`: production source of truth. Never use it for experiments or unreviewed changes.
- `payment-staging`: integration and acceptance-testing branch for the current manual-GCash release.
- `release/vX.Y.Z`: optional frozen release candidate created from a specific, tested commit.
- `vX.Y.Z` Git tag: immutable record of a released version.

Never deploy a staging branch directly to the production website. Keep staging Apps Script, spreadsheet, Drive folder, Worker configuration, and credentials separate from production.

Before production release, record the exact Git commit, Pages deployment, Cloudflare Worker version, and Apps Script deployment version. The deployed components must correspond to the same approved release notes.

## Release rules

1. Freeze feature scope before a release candidate. Only release-blocking fixes are allowed after the freeze.
2. Require the automated QA and CodeQL workflows to pass on the exact candidate commit.
3. Complete the manual acceptance checklist in `RELEASE-QA.md` using separate test data.
4. Have the shop owner approve customer-facing wording, payment instructions, business details, and operating procedures.
5. Deploy during an agreed maintenance window, verify the production smoke tests, and retain the previous known-good versions for rollback.
6. Do not release if a required external deployment, permission, backup, recovery, or browser test cannot be verified.

A passing static workflow is necessary but does not prove that Google Apps Script, Drive permissions, payment recording, notifications, or the customer journey work in production.

## Versioning

Use semantic version numbers:

- **Major**: a breaking data model, workflow, or integration change requiring a planned migration.
- **Minor**: a backward-compatible business capability.
- **Patch**: a backward-compatible bug fix or security correction.

A release tag is created only after acceptance. Do not label a development branch or an untested deployment as stable.

## Maintenance cadence

- **Daily**: automated backup and service monitoring should run without a person manually updating code.
- **Monthly**: review failed order/notification jobs, storage, account access, and service health. Do not deploy merely because a monthly review occurred.
- **Quarterly**: restore a backup into a separate test copy and review staff access, dependencies, and recovery instructions.
- **As needed**: release security fixes and serious production bug fixes promptly after testing.
- **Planned batches**: group ordinary improvements into a small maintenance release rather than deploying each request individually.

The business must nominate an account owner and at least one backup administrator. Developer access should be removable without losing the shop's domain, repository, spreadsheets, Drive files, or operational knowledge.

## Data protection and recovery

- Restrict the production spreadsheet and Drive folders to authorized shop accounts.
- Keep customer designs and payment evidence private; do not treat hidden sheets or obscured URLs as access control.
- Never commit API keys, passcodes, worker secrets, customer data, receipts, or production exports.
- Keep dated backups separate from the live spreadsheet and verify that a restore works.
- Record a recovery runbook that identifies the owner of each account, where backups are kept, how to restore, and how to verify restored orders and payment history.
- Do not delete or overwrite production data while testing.

## Rollback

If a release causes order intake, order lookup, payment records, authentication, or customer notifications to fail:

1. Pause new order intake if necessary while leaving existing-order tracking available.
2. Return the frontend, Worker, and Apps Script to the last known-good compatible versions.
3. Restore business data only from a verified backup and only after identifying the affected records.
4. Reconcile Orders against PaymentHistory and OrderActivity before reopening order intake.
5. Document the incident and add a regression test before attempting another release.

A code rollback does not automatically reverse spreadsheet writes, sent notifications, or uploaded files. Those require separate reconciliation.

## Current release status

The current `payment-staging` branch is **not yet Version 1.0**. It remains a test candidate until the staging Apps Script deployment, isolated spreadsheet and private Drive folder, owner-approved test-payment display, end-to-end customer and owner workflows, backup restore, and final production smoke tests are verified. The current staging Worker serves the customer storefront only; a separate authenticated staging Owner/Admin portal connected to the staging Apps Script project is still required before management workflows can be tested safely.
