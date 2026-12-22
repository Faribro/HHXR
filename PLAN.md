# Phased Implementation Plan
## SAMADHAAN OS • HHXR — Transition to 100% Google Sheets-Native Architecture

---

## Phase 1: Repository Diet & Foundation (Sprint 1)
**Goal**: Strip `faribro/hhxr` of binary bloat, PostgreSQL/Prisma, WebAuthn, Face API, and the PC role; establish clean Next.js + TypeScript + MoHFW design tokens.
- Delete `bin/gh.exe`, `gh.zip`, `gh-installer.msi`, `public/models/`, `prisma/`, `app/dashboard/pc/`, `app/kiosk/`, `app/api/auth/webauthn/`, and legacy VM/Vercel deployment files.
- Prune `package.json` and install `google-auth-library`.
- Implement `lib/env.ts` with URL-aware parsing for Drive root IDs, `SAMADHAAN_OS_BASE_URL`, `SAMADHAAN_HHXR_FOLDER_URL`, and `HHXR_SNAPSHOT_GCS_URI`.
- Configure NextAuth role guard supporting `PM`, `SPM`, and `M&E` only.
- **Exit Gate**: `npm run type-check` and `npm run build` pass with zero Prisma/PostgreSQL references.

---

## Phase 2: Multi-State Sheets-Native Engine & Write-Back API (Sprint 2)
**Goal**: Build the dynamic Drive state discovery, header-mapped Sheets joiner, in-memory rollup cache, GCS snapshot hydrator, and safe write-back endpoint.
- Implement `lib/sheetsEngine.ts`:
  - Dynamic state folder discovery under `HHXR_STATES_ROOT_FOLDER_ID`.
  - Twin-tracker classification (`PC Tracker` read-only vs. `SPM & M&E Tracker` read/write).
  - Header-name column resolution and `Patient ID` joiner.
  - `DDMMYYYY` / `YYYY-MM-DD` normalizer + ordinal date formatter (`18th Feb'26`, `Jan' 26`).
  - Pre-aggregated `StateRollup`, `MonthRollup`, `DayRollup`, and `HeatmapBuckets` in memory + GCS gzipped snapshot persistence.
- Implement `PATCH /api/v1/linelist/follow-up` using `spreadsheets.values.batchUpdate` with whitelisted follow-up columns, row/ID verification, and IST audit stamping.
- Implement all read APIs (`/api/v1/states`, `/months`, `/calendar`, `/linelist`, `/imaging/resolve`, `/sync`).
- **Exit Gate**: Unit tests verify header mapping, join accuracy, zero-destruction write-back guardrails, and `<50ms` cached reads.

---

## Phase 3: 4-Tier MoHFW UI/UX & Refactored `vertex.tsx` (Sprint 3)
**Goal**: Implement the finalized 4-level hierarchical interface matching the approved mockups.
- **Level 0 (`/dashboard/pm`)**: PM Consolidated Dashboard (5-card KPIs, state filters, consolidated table with Tracker/Linelist actions, full-width heatmap, no side drawer).
- **Level 1 (`/dashboard/[state]`)**: State Month-Wise Summary Breakdown (12 month cards `Jan' 26`–`Dec' 26` + state heatmap).
- **Level 2 (`/dashboard/[state]/[month]`)**: Expanded `vertex.tsx` Milestone Calendar (tight spacing, no linelist below, Vertex Trends sidebar, date-click navigation).
- **Level 3 (`/dashboard/[state]/[month]/[day]`)**: Daily Linelist (`18th Feb'26` heading, Day/Month KPI toggle, Actions dropdown with vertical clinical progress timeline & SAMADHAAN OS archive links, no "Mark Linkage Completed").
- **Level 4 (`/dashboard/[state]/[month]/[day]/[inmateId]/update`)**: Prefilled contextual update form with 4-step stepper, `.dcm`/`.pdf` archive links, and live Sheets write-back.
- **Exit Gate**: Visual parity check against all 4 approved mockups; responsive layout verified.

---

## Phase 4: Integration, Quality Gates & Cloud Run Cutover (Sprint 4)
**Goal**: Verify end-to-end write-back against live state Sheets (starting with Madhya Pradesh), validate `SAMADHAAN OS` imaging links, and deploy to Cloud Run.
- Verify `medical-migration-sa@medical-migration.iam.gserviceaccount.com` has **Viewer** access on PC Trackers and **Editor** access on SPM & M&E Trackers.
- Run all 4 local quality gates: `npm run type-check`, `npm run lint -- --quiet`, `npm test`, `npm run build`.
- Deploy to Google Cloud Run (`--project=medical-migration --region=asia-south1 --no-use-http2 --no-cpu-throttling`), leaving `cs-p3-production` untouched.
- Verify live endpoints, cold-start GCS snapshot hydration, and end-to-end SPM write-back on a test row.