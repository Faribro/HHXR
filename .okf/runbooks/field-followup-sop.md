---
type: runbook
title: Field Follow-Up SOP and WhatsApp Commands
keywords: sop, runbook, field followup, commands, start, menu, reset, new chat, logout, unlink, backlog, sputum, referral
---

# Field Follow-Up SOP & WhatsApp Commands

## Clearing Referral & Treatment Backlogs
1. Check overdue buckets (`Referral >= 3d`, `Test result >= 7d`, `ATT >= 3d`) and separate **missing-date** rows that need date cleanup on Sheet A.
2. Review top non-PII `Remarks` reasons first (for example, `Released / On bail` or `Transferred to another facility`) so staff focus field effort on active inmates still in custody.
3. Prioritize facilities with the highest confirmed open count by specific `<District> <Facility>` name.
4. For each completed referral, lab result, or ATT/ART initiation, record the exact event date (`YYYY-MM-DD`) so overdue tracking stays accurate.

## WhatsApp Commands
- **`START` / registered email:** Begin 6-digit Email OTP verification linked to your HHXR Google Sheet permissions.
- **`menu` / `help`:** Open interactive role-specific quick actions.
- **`summary` / `states` / `pending` / `missing`:** Fast deterministic snapshots (zero AI latency).
- **`reset` / `new chat`:** Clear the rolling 6-turn conversation context (also expires automatically after 30 minutes).
- **`LOGOUT` / `UNLINK`:** Immediately unlink your WhatsApp session and wipe conversation context.
- **Natural language / Voice / Coded Slip Photo:** Ask questions in English or Hinglish; authorized Editors can request a staged `Before -> After` confirmation card for Sheet A follow-up fields.

## Weekly Compliance Cadence & PC-vs-SPM Reconciliation
- **Friday Recap (4:30 PM IST):** Gentle, supportive state summary listing screening dates logged in the PC Sheet, screened/suspected counts, and any suspected cases missing from or stale in the SPM Tracker. Zero leadership CC.
- **Monday Gap Audit (9:30 AM IST):** Audits the completed Mon–Sun week (`Asia/Kolkata`). Adds leadership/M&E CC (`WEEKLY_GAP_CC_EMAILS`) ONLY when `hasActionableGap` is true (missing weekly PC dates, suspected cases missing in SPM Tracker, or SLA-overdue rows).
- **Join Key Rules:** Exact normalized Case ID first; fallback composite key of normalized `district + facility + screeningDate` (hyphen/whitespace insensitive, e.g., `Gir-Somnath` == `Gir Somnath`).
- **Guided WhatsApp Probing:** Authorized `SPM`/`ME` users can ask to *"walk through my pending cases"* to triage up to 5 de-identified cases one at a time via HITL `Confirm & Save` cards (`PM` stays read-only).

Related: [Overdue Thresholds & Backlogs](../metrics/overdue-and-backlogs.md) | [RBAC & Write Safety Policy](../policies/rbac-and-write-safety.md)
