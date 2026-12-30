---
type: policy
title: RBAC and Two-Step Write Safety Policy
keywords: rbac, policy, pm read-only, spm, me, canwritesheets, confirm and save, hitl, dry-run, live mode, security, pii, otp, permission
---

# RBAC & Two-Step Write Safety Policy

## Role Permissions
- **Program Manager (`PM`):** Strictly **read-only** across all 8 active states (`GA, GJ, JK, MP, MH, MN, MZ, UK`) plus the Vision missing-file summary (`canWriteSheets: false`). PM sessions can never stage or commit Google Sheet updates.
- **State Programme Manager (`SPM`) & M&E (`ME`):** Hard-locked server-side to their assigned state(s). Any cross-state read, lookup, or write is rejected with `403`. Only users with Editor access (`canWriteSheets: true`) may stage Sheet A updates; Viewer-tier users are read-only.

## Mandatory Two-Step Human-in-the-Loop (HITL) Writes
1. Automated models never write directly to Google Sheets and never claim a record was flagged, excluded, or saved.
2. When an authorized Editor requests an update (text, voice note, or coded slip photo), the backend stages a `Before -> After` preview card with a 5-minute expiry and optimistic row-hash check.
3. Only the **same authenticated user** tapping **Confirm & Save** executes the write.

## Dry-Run vs. Live Mode
- In **`dry-run`** mode (default during rollout), staging and confirmation run full RBAC, validation, row-hashing, and audit logging with **0** spreadsheet mutations.
- In **`live`** mode, **Confirm & Save** updates only whitelisted Sheet A columns and immediately clears the 120-second backend read cache.

## Zero-PII Rule
Never log, echo, or combine inmate full names with HIV/TB diagnoses in WhatsApp replies, email digests, or audit logs. Use coded Case/Serial IDs, facility names, counts, and overdue days only. Phone numbers are stored strictly as HMAC hashes.

Related: [P&OCS_HHXR_P2 Sheets Schema](../sources/pocs-hhxr-p2-sheets.md)
