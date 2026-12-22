# Task Checklist & Change Log
## SAMADHAAN OS • HHXR — Multi-State Clinical Follow-Up & ART Linkage System

---

## Master Execution Checklist

### Group 1 — Repo Cleanup & Zero-DB Foundation
- [x] Strip binary bloat (`bin/gh.exe`, `gh.zip`, `gh-installer.msi`) and `public/models/` face-api shards (`67.92 MB` → `0.34 MB`).
- [x] Remove Prisma/PostgreSQL (`prisma/`, `lib/prisma.ts`, `.env.pooler`, `@prisma/client`).
- [x] Remove PC role (`app/dashboard/pc/*`), WebAuthn routes, and Kiosk components.
- [x] Configure `lib/env.ts` for `HHXR_STATES_ROOT_FOLDER_ID`, `SAMADHAAN_OS_BASE_URL`, `SAMADHAAN_HHXR_FOLDER_URL`, and `HHXR_SNAPSHOT_GCS_URI`.
- [x] Configure NextAuth RBAC strictly for `PM`, `SPM`, and `ME` roles.

### Group 2 — Google Sheets-Native Engine & Write-Back API
- [x] Implement dynamic state folder & twin-tracker discovery in `lib/driveDiscovery.ts` & `lib/sheetsEngine.ts`.
- [ ] Inspect live representative state Sheets (e.g., Madhya Pradesh) with GCP ADC to verify exact header aliases.
- [x] Build header-name column resolver and `Patient ID` join engine (`lib/clinicalMapper.ts`).
- [x] Build `DDMMYYYY` / `YYYY-MM-DD` / Excel serial parser and `Jan' 26` / `18th Feb'26` display formatters (`lib/dateUtils.ts`).
- [x] Implement in-memory rollup cache + gzipped GCS snapshot hydration.
- [x] Implement `PATCH /api/v1/linelist/follow-up` (`values.batchUpdate`, whitelisted columns, optimistic row check, IST audit stamp, zero deletions).
- [x] Implement read APIs (`/api/v1/pm/summary`, `/api/v1/states`, `/months`, `/calendar`, `/linelist`, `/inmate/[inmateId]`, `/imaging/resolve`, `/imaging/[inmateId]`, `/sync`, `/api/health`).

### Group 3 — 4-Tier MoHFW UI/UX & `vertex.tsx` Refactor
- [x] Build Level 0: PM Consolidated View (`/dashboard/pm`) with 5-card KPIs, state table, heatmap, and zero side drawer.
- [x] Build Level 1: State Month-Wise Summary Breakdown (`/dashboard/[state]`) with 12 month cards and state heatmap.
- [x] Build `components/hhxr/vertex.tsx` for Level 2 (`/dashboard/[state]/[month]`): expanded full-month calendar, tight header spacing, Vertex Trends sidebar, no linelist below.
- [x] Build Level 3: Daily Linelist (`/dashboard/[state]/[month]/[day]`) with ordinal date title (`18th Feb'26`), Day/Month KPI toggle, and Actions dropdown vertical clinical timeline (green `Done`, blue `Next Step`, SAMADHAAN `.dcm`/`.pdf` links, no "Mark Linkage Completed").
- [x] Build Level 4: Prefilled Contextual Update Form with inmate context banner, 4-step stepper, conditional HIV+ ART Linkage block, and `Save & Write-Back to Google Sheets`.

### Group 4 — Verification, QA Gates & Cloud Run Deployment
- [x] Add unit tests for header mapping, join logic, ordinal date formatting, and write-back guardrails (`tests/sheetsEngine.test.ts` — 6/6 passing).
- [x] Pass all 4 quality gates: `type-check`, `lint --quiet`, `test`, `build` (`EXIT 0`).
- [ ] Verify `medical-migration-sa` Sheet permissions (Viewer on PC Trackers, Editor on SPM & M&E Trackers).
- [ ] Deploy to Cloud Run (`--project=medical-migration --region=asia-south1 --no-use-http2 --no-cpu-throttling`, `cs-p3-production` untouched).
- [ ] Verify live PM view, MP month-wise breakdown, Vertex calendar, daily linelist, `.dcm`/`.pdf` links, and live Sheets write-back.

---

## Change Log
- **2026-12-22 18:10 IST** — Pass 7 UI polish & cascade sanity fix: redesigned `vertex.tsx` right sidebar as minimalist **`Trends ([MMM' YY])`** (2×2 soft-tinted cumulative totals + 4 clamped cascade conversion bars), kept button-free clickable 5-column month cards (no green active dot), implied `isTbDiagnosed = true` when ATT initiation is recorded (eliminating `>100%` linkage), and aligned `FollowUpFormClient.tsx` strictly to live `SPM Linelist` columns.
- **2026-12-22 17:06 IST** — Completed Passes 1–4 locally inside `HHXR/`: stripped repo bloat (`67.92 MB` → `0.34 MB`), removed Prisma/PC/WebAuthn/Face API, implemented Zero-DB Google Drive/Sheets engine + safe write-back APIs + route aliases (`/api/v1/pm/summary`, `/api/v1/imaging/[inmateId]`), built all 4-tier White MoHFW screens + `vertex.tsx` + conditional HIV+ ART form section, added `Dockerfile`/`.dockerignore`/`.env.example`, synced 5 root spec docs, and passed all 4 quality gates (`type-check`, `lint --quiet`, `test` 6/6, `build`).
- **2026-12-22 16:50 IST** — Finalized all 5 specification documents (`PRD`, `Architecture`, `Frontend UI/UX`, `Phased Plan`, `Task Checklist`) reflecting the 100% Google Sheets-native write-back architecture, removed PC role, 4-tier hierarchical navigation (PM → Month-Wise → Expanded `vertex.tsx` → Daily Linelist with Timeline Dropdown → Prefilled Write-Back Form), and `SAMADHAAN OS` imaging bridge.
