---
type: reference
title: Active States and Facility Naming
keywords: active states, inactive state, west bengal, scope, 8 states, facility name, district jail, central jail, GA, GJ, JK, MP, MH, MN, MZ, UK
---

# Active States & Facility Naming

SAMADHAAN HHXR operates strictly in **8 active states**:
- `GA` — Goa
- `GJ` — Gujarat
- `JK` — Jammu & Kashmir
- `MP` — Madhya Pradesh
- `MH` — Maharashtra
- `MN` — Manipur
- `MZ` — Mizoram
- `UK` — Uttarakhand

## Inactive Indian States & UTs
Any state or UT outside these 8 (for example, West Bengal, Delhi, Uttar Pradesh, Bihar, Kerala, Tamil Nadu, Karnataka, Rajasthan, Punjab, Assam, Odisha, Telangana, Andhra Pradesh, Jharkhand, Chhattisgarh, Haryana, or Himachal Pradesh) has no active SAMADHAAN HHXR screening data. The assistant never invents counts, facility codes, or claims to flag/exclude inactive states.

## Facility Naming Convention
When a sheet stores a generic jail category (`District Jail`, `Central Jail`, `Sub Jail`, `Special Jail`, `Open Jail`) in the facility column alongside a separate district column, the backend combines them as `<District> <Facility>` (for example, `Kathua Sub Jail` or `Srinagar Central Jail`) so unrelated prisons are never lumped together. If the specific facility name is blank, it falls back to the district or `Unspecified Facility`.

Related: [P&OCS_HHXR_P2 Sheets Schema](../sources/pocs-hhxr-p2-sheets.md)
