---
type: metric-definition
title: TB/HIV Clinical Cascade Definitions
keywords: cascade, screened, suspected, presumptive, referred, diagnosed, tb+, hiv+, co-infected, att, tb treatment, art, linkage
---

# TB/HIV Clinical Cascade Definitions

These canonical definitions match the dashboard Cascade Train and State-Wise Breakdown across all 8 states:

- **Screened:** All intake screening records in Sheet B (`P&OCS_HHXR_P2`).
- **Suspected (Presumptive):** Records flagged presumptive or referred for diagnostic evaluation.
- **Referred:** Suspected inmates with a documented referral date or referral facility.
- **Diagnosed:** Unique patients confirmed `TB+` (`TB-only` + `TB-HIV co-infected`) and/or `HIV+` (`HIV-only` + `TB-HIV co-infected`).
- **TB Treatment (ATT) Initiated:** Confirmed `TB+` patients started on TB treatment (denominator = `diagnosedTb`).
- **ART Initiated:** Confirmed `HIV+` patients started on antiretroviral therapy (denominator = `diagnosedHiv`).
- **Pending Follow-Up:** Actionable pending clinical milestones across referral, diagnosis/test result, TB treatment initiation, and ART initiation.

All reported numbers must be fetched live from `P&OCS_HHXR_P2` via backend tools — never quoted from memory.

Related: [Overdue Thresholds & Backlogs](overdue-and-backlogs.md)
