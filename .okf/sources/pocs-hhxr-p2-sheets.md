---
type: schema
title: P&OCS_HHXR_P2 Google Sheets Schema
keywords: pocs_hhxr_p2, google sheets, sheet a, sheet b, spm tracker, pc linelist, patient_linelist_tb, cache, 120s, 2 minute, write columns
---

# P&OCS_HHXR_P2 Google Sheets Schema

All live clinical screening, suspected, referral, diagnosis, TB/ART treatment, and pending/overdue metrics come from the state Google Sheets inside the `P&OCS_HHXR_P2` Drive folder.

## Dual-Sheet Architecture (Per Active State)
- **Sheet A (State SPM & M&E Tracker):** Follow-up and clinical outcome tracker. This is the ONLY sheet eligible for approved human-confirmed write-backs.
- **Sheet B (`Patient_Linelist_TB_*` — PC Screening Linelist):** Read-only baseline intake screening register. Never modified by WhatsApp or follow-up workflows.

## Read Cache Behavior
Aggregate read-only queries (`National KPI`, `8-State Rank`, and Vision missing-file totals) use a **120-second (2-minute)** in-memory read cache inside the backend so multi-turn WhatsApp follow-ups stay fast without re-fetching Google Sheets. Any live confirmed write immediately clears the cache.

## Writable Follow-Up Fields on Sheet A
Only approved clinical follow-up columns can be staged for update via WhatsApp:
`referralStatus`, `referralDate`, `referralFacility`, `testResult`, `tbDiagnosed`, `diagnosisDate`, `tbTreatmentStatus`, `tbTreatmentDate`, `artStatus`, `artDate`, and `remarks`.

Protected fields (never editable): registration/inmate IDs, patient names, age, sex, prison facility, intake screening date, screening result, and spreadsheet formulas.

Related: [RBAC & Write Safety Policy](../policies/rbac-and-write-safety.md) | [AKROSS & DAVO Vision Audit](akross-davo-vision.md)
