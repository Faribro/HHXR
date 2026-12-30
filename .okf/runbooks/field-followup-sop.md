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

## On-Demand Excel Exports (Zero-PII)
- Request compiled `.xlsx` workbooks directly in WhatsApp (e.g., *"Send me the MP pending Excel"*, *"Export P&OCS 5-tab sheet"*).
- `hhxr_cascade` generates 4 formula-driven tabs (`Executive Summary`, `State Cascade`, `Facility Backlog`, `PC vs SPM Gaps`); `pocs_compilation` generates 5 tabs (`Combined`, `Prison`, `OCS`, `JH_CCI`, `DRC`).
- All totals use live Excel `=SUM(...)` formulas; every workbook passes `assertZeroPiiExport` (strictly aggregated counts, zero inmate names, Aadhaar numbers, or phones).
- `PM` can export National or any of the 8 active states; `SPM`/`ME` are locked to their assigned states (`403` otherwise).
- Emailing an `.xlsx` ALWAYS requires tapping a 2-button `Confirm & Send` / `Cancel` approval card (15-min TTL, atomic duplicate guard).

## On-Demand Executive Deck Exports (PPTX / PDF)
- Ask directly in WhatsApp (e.g., *"Make the monthly HH X-Ray PPT"*, *"Create an MP review deck and send it here"*).
- Hydrates the configured Master Google Slides template (`HHXR_SLIDES_TEMPLATE_ID`) automatically when bound, or builds a 6-slide widescreen `pptxgenjs` executive deck in memory with native bar charts and live tables.
- Every deck passes `assertZeroPiiDeck` (zero inmate names, Aadhaar numbers, or phones) and uses exact deterministic numbers matching Pass 59 Excel exports.
- Emailing a `.pptx`/`.pdf` deck requires tapping the 2-button `Confirm & Send` / `Cancel` HITL card guarded by atomic `wa_email_ledger`.

## Guided Meeting TA & Stationery Finance Claims
- Say *"create meeting bills"* or *"finance voucher"* to start an isolated draft claim (`wa_finance_claims`, 2-hour TTL, max 15 receipts).
- Provide *Meeting Name, Dates, and City*, upload receipt photos/PDFs (or type manual lines like *"Auto fare ₹350 today"*), then type `DONE`.
- Unreadable/blurry receipts (`confidence < 0.75`) are flagged `NEEDS_USER_AMOUNT` instead of guessing; edit any line with *"fix bill 2 to 640"* or *"remove bill 3"*.
- Tapping **Generate Bills** builds a print-ready A4 PDF (voucher + stitched receipt annexures) and formula-backed `.xlsx` directly in chat; emailing Finance requires a 2-button `Confirm & Send` card.
- Finance data stays strictly isolated from clinical `P&OCS_HHXR_P2` patient records.

Related: [Overdue Thresholds & Backlogs](../metrics/overdue-and-backlogs.md) | [RBAC & Write Safety Policy](../policies/rbac-and-write-safety.md)

## Longitudinal TB Follow-Up Lifecycle (Dual-Sheet)
- **PC Sheet (`Patient_Linelist_TB_*`)** is the monthly intake register (Normal + Suspected TB cases).
- **SPM Linelist** is the longitudinal follow-up ledger tracking Referral -> Diagnosis -> ATT -> Completion/Outcome.
- Computed stages: `NOT_REFERRED`, `REFERRED_AWAITING_DIAGNOSIS`, `TB_NEGATIVE_CLOSED`, `TB_POSITIVE_AWAITING_ATT`, `ATT_INITIATED_ONGOING`, `TREATMENT_COMPLETED`, `OUTCOME_RECORDED`.
- Updating PC-only suspected cases promotes them safely server-side into `SPM Linelist` (immutable demographics never touch LLM/WhatsApp) behind 1 combined `Confirm & Save` card, logging zero-PII transitions to append-only `wa_followup_events`.
