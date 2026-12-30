---
type: metric-definition
title: Overdue Thresholds, Missing Dates and Remarks Taxonomy
keywords: overdue, sla, 3 days, 7 days, missing date, unparsed date, total pending, att overdue, referral overdue, result overdue, remarks, reasons, released, transferred, sputum pending
---

# Overdue Thresholds, Missing Dates & Remarks Taxonomy

## SLA Overdue Thresholds
- **Referral overdue:** `>= 3 days` from screening date without documented referral.
- **Test result overdue:** `>= 7 days` from referral date (fallback: screening date) without test result.
- **ATT / ART initiation overdue:** `>= 3 days` from diagnosis date (fallback: referral or screening date) without treatment initiation.

## Why Total Pending Differs from Dated Overdue
A row with an open pending status is **always counted in Total Pending** (for example, `TB+ not yet on ATT` or `Suspected not yet referred`). However, it is only counted as **Confirmed Overdue by date** if a valid parseable date exists and meets the `>= 3d` / `>= 7d` threshold.

Rows with **blank or unparsed dates** are counted separately under **Missing/unparsed dates**. This prevents understating real backlogs (for example, seeing only a few dated `ATT overdue` cases when more `TB+` patients are still awaiting treatment with missing diagnosis dates).

## Non-PII Remarks Reason Taxonomy
To protect privacy while explaining why follow-ups remain open, free-text sheet `remarks` are grouped into standardized non-PII operational buckets:
- `Released / On bail`
- `Transferred to another facility`
- `Patient declined / refused`
- `Deceased`
- `Sputum / lab test pending`
- `Escort / transport constraint`
- `Medical officer / clinic unavailable`
- `Clinical review / prior TB history`
- `Referral / linkage in progress`
- `Follow-up pending`
- `Other operational remark`
- `No remarks recorded`

Related: [Field Follow-Up SOP](../runbooks/field-followup-sop.md)
