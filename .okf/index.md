---
type: index
title: SAMADHAAN HHXR Knowledge Index
---

# SAMADHAAN HHXR — Program Knowledge Bundle

Progressive entry point for curated operational definitions, data sources, SLAs, policies, and field runbooks. Zero secrets, zero PII, and zero volatile patient counts live in this bundle.

## Topics
- [Active States & Facility Naming](scope/active-states.md) — Closed 8-state scope (`GA, GJ, JK, MP, MH, MN, MZ, UK`), inactive-state policy, and prison naming rules.
- [P&OCS_HHXR_P2 Google Sheets Schema](sources/pocs-hhxr-p2-sheets.md) — Role of Sheet A vs. Sheet B, 120-second read cache, and writable follow-up columns.
- [AKROSS & DAVO Vision Audit](sources/akross-davo-vision.md) — Scope boundary separating Vision DICOM/PDF audits from clinical TB/HIV cascade counts.
- [TB/HIV Clinical Cascade Definitions](metrics/tb-hiv-cascade.md) — Exact definitions of Screened, Suspected, Referred, Diagnosed, ATT, and ART linkage.
- [Overdue Thresholds, Missing Dates & Remarks](metrics/overdue-and-backlogs.md) — `>=3d` / `>=7d` SLAs, total pending vs. dated overdue, and non-PII `Remarks` buckets.
- [RBAC & Two-Step Write Safety Policy](policies/rbac-and-write-safety.md) — `PM` read-only rules, `SPM`/`ME` state locking, HITL `Confirm & Save`, and `dry-run` vs. `live` mode.
- [Field Follow-Up SOP & WhatsApp Commands](runbooks/field-followup-sop.md) — Clearing backlogs, Friday recap / Monday gap CC escalation, PC-vs-SPM reconciliation, and guided WhatsApp probing.
