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

Related: [Overdue Thresholds & Backlogs](../metrics/overdue-and-backlogs.md) | [RBAC & Write Safety Policy](../policies/rbac-and-write-safety.md)
